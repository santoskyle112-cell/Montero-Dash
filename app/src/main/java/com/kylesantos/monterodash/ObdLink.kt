package com.kylesantos.monterodash

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Talks to an ELM327-compatible adapter (vLinker MC+) over Bluetooth Classic (SPP) or Wi-Fi (TCP).
 *
 * READ-ONLY by design: this class only ever sends AT setup commands and the read requests the
 * dashboard asks for. Commands that would change anything in the car (Mode 04 "clear codes",
 * Mode 08, Mode 2E/2F/31 writes, ECU programming) are refused in [isAllowed].
 *
 * All decoding of the replies happens in the dashboard's JavaScript.
 */
class ObdLink(private val context: Context, private val listener: Listener) {

    interface Listener {
        fun onStatus(state: String, detail: String)
        fun onResponse(cmd: String, resp: String)
    }

    companion object {
        private val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

        /** Only AT commands and read-type OBD service requests are allowed. */
        fun isAllowed(cmd: String): Boolean {
            val c = cmd.trim().uppercase()
            if (c.isEmpty()) return false
            if (c.startsWith("AT")) {
                // Block AT commands that could store settings permanently or send raw frames.
                val blocked = listOf("ATPP", "ATSD", "ATMA", "ATBD")
                return blocked.none { c.startsWith(it) }
            }
            if (c.startsWith("ST")) return c == "STI" || c == "STDI"
            if (!c.all { it.isDigit() || it in 'A'..'F' || it == ' ' }) return false
            val service = c.replace(" ", "").take(2)
            // 01 live data, 02 freeze frame, 03 stored codes, 06 test results,
            // 07 pending codes, 09 vehicle info, 0A permanent codes. Nothing that writes or clears.
            return service in setOf("01", "02", "03", "06", "07", "09", "0A")
        }
    }

    @Volatile private var running = false
    @Volatile private var target: String = ""
    private var worker: Thread? = null
    private val pollList = CopyOnWriteArrayList<String>()
    private val oneShot = ConcurrentLinkedQueue<String>()

    private var input: InputStream? = null
    private var output: OutputStream? = null
    private var closer: Closeable? = null
    private var timeouts = 0

    fun setPollList(cmds: List<String>) {
        val safe = cmds.filter { isAllowed(it) }
        pollList.clear()
        pollList.addAll(safe)
    }

    fun sendOnce(cmd: String) {
        if (isAllowed(cmd)) {
            oneShot.add(cmd.trim().uppercase())
        } else {
            listener.onResponse(cmd, "BLOCKED")
        }
    }

    fun start(newTarget: String) {
        stop()
        target = newTarget
        running = true
        val t = Thread({ runLoop() }, "obd-link")
        t.isDaemon = true
        worker = t
        t.start()
    }

    fun stop() {
        running = false
        closeQuietly()
        worker?.interrupt()
        worker = null
    }

    private fun runLoop() {
        var backoff = 2000L
        while (running) {
            try {
                listener.onStatus("connecting", target)
                open()
                initElm()
                listener.onStatus("connected", target)
                backoff = 2000L
                timeouts = 0
                while (running) {
                    val once = oneShot.poll()
                    if (once != null) {
                        send(once)
                        continue
                    }
                    val list = pollList.toList()
                    if (list.isEmpty()) {
                        Thread.sleep(200)
                        continue
                    }
                    for (c in list) {
                        if (!running) break
                        val urgent = oneShot.poll()
                        if (urgent != null) send(urgent)
                        send(c)
                    }
                }
            } catch (e: InterruptedException) {
                break
            } catch (e: Exception) {
                listener.onStatus("error", e.message ?: e.javaClass.simpleName)
            }
            closeQuietly()
            if (!running) break
            try {
                Thread.sleep(backoff)
            } catch (e: InterruptedException) {
                break
            }
            backoff = (backoff * 2).coerceAtMost(15000L)
        }
        listener.onStatus("disconnected", "")
    }

    @SuppressLint("MissingPermission")
    private fun open() {
        if (target.startsWith("wifi:")) {
            val hp = target.removePrefix("wifi:")
            val idx = hp.lastIndexOf(':')
            val host = if (idx > 0) hp.substring(0, idx) else hp
            val port = if (idx > 0) hp.substring(idx + 1).toIntOrNull() ?: 35000 else 35000
            val socket = wifiSocket()
            socket.connect(InetSocketAddress(host, port), 6000)
            input = socket.getInputStream()
            output = socket.getOutputStream()
            closer = socket
        } else {
            val addr = target.removePrefix("bt:")
            @Suppress("DEPRECATION")
            val adapter = BluetoothAdapter.getDefaultAdapter()
                ?: throw IOException("This device has no Bluetooth")
            if (!adapter.isEnabled) throw IOException("Bluetooth is turned off")
            val device = adapter.getRemoteDevice(addr)
            var sock: BluetoothSocket = device.createRfcommSocketToServiceRecord(SPP)
            try {
                sock.connect()
            } catch (first: IOException) {
                try { sock.close() } catch (ignored: Exception) { }
                sock = device.createInsecureRfcommSocketToServiceRecord(SPP)
                sock.connect()
            }
            input = sock.inputStream
            output = sock.outputStream
            closer = sock
        }
    }

    /** Wi-Fi OBD adapters have no internet, so make sure the socket goes over Wi-Fi, not mobile data. */
    private fun wifiSocket(): Socket {
        try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            @Suppress("DEPRECATION")
            for (net in cm.allNetworks) {
                val caps = cm.getNetworkCapabilities(net) ?: continue
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                    return net.socketFactory.createSocket()
                }
            }
        } catch (ignored: Exception) { }
        return Socket()
    }

    private fun initElm() {
        send("ATZ", 4000)
        Thread.sleep(600)
        drain()
        for (c in listOf("ATE0", "ATL0", "ATS0", "ATH0", "ATAT1", "ATSP0")) send(c, 3000)
        send("ATI", 3000)
        // The first request makes the adapter search for the car's protocol, which can take a while.
        send("0100", 12000)
        send("ATDPN", 3000)
        send("0120", 4000)
        send("0140", 4000)
        send("0160", 4000)
        send("0902", 6000)
    }

    private fun send(cmd: String, timeoutMs: Long = 2500): String {
        val resp = command(cmd, timeoutMs)
        listener.onResponse(cmd, resp)
        return resp
    }

    private fun drain() {
        val inp = input ?: return
        try {
            while (inp.available() > 0) inp.read()
        } catch (ignored: Exception) { }
    }

    private fun command(cmd: String, timeoutMs: Long): String {
        val out = output ?: throw IOException("Not connected")
        val inp = input ?: throw IOException("Not connected")
        drain()
        out.write((cmd + "\r").toByteArray(Charsets.US_ASCII))
        out.flush()
        val sb = StringBuilder()
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (inp.available() > 0) {
                val b = inp.read()
                if (b < 0) throw IOException("Adapter closed the connection")
                val ch = b.toChar()
                if (ch == '>') {
                    timeouts = 0
                    return sb.toString().replace("\r", "\n").trim()
                }
                sb.append(ch)
            } else {
                Thread.sleep(4)
            }
        }
        timeouts++
        if (timeouts >= 4) throw IOException("Adapter stopped answering")
        return "TIMEOUT"
    }

    private fun closeQuietly() {
        try { closer?.close() } catch (ignored: Exception) { }
        closer = null
        input = null
        output = null
    }
}
