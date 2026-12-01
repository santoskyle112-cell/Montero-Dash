package com.kylesantos.monterodash

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.view.KeyEvent
import android.graphics.Color
import android.media.AudioAttributes
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

class MainActivity : Activity(), TextToSpeech.OnInitListener {

    private lateinit var web: WebView
    private lateinit var obd: ObdLink
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        WebView.setWebContentsDebuggingEnabled(true)
        web = WebView(this)
        web.setBackgroundColor(Color.BLACK)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.webChromeClient = WebChromeClient()
        web.webViewClient = WebViewClient()
        web.addJavascriptInterface(Bridge(), "Android")
        setContentView(web)
        hideSystemUi()

        obd = ObdLink(applicationContext, object : ObdLink.Listener {
            override fun onStatus(state: String, detail: String) {
                js("window.onObdStatus && window.onObdStatus(" + q(state) + "," + q(detail) + ")")
            }

            override fun onResponse(cmd: String, resp: String) {
                js("window.onObdRaw && window.onObdRaw(" + q(cmd) + "," + q(resp) + ")")
            }
        })

        tts = TextToSpeech(this, this)
        ensureBtPermission()
        web.loadUrl("file:///android_asset/www/index.html")
    }

    override fun onInit(status: Int) {
        val engine = tts ?: return
        if (status == TextToSpeech.SUCCESS) {
            engine.setLanguage(Locale.US)
            engine.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            ttsReady = true
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    @Suppress("DEPRECATION")
    private fun hideSystemUi() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_FULLSCREEN
            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
    }

    private fun hasBtPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= 31) {
            checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun ensureBtPermission() {
        if (Build.VERSION.SDK_INT >= 31 && !hasBtPermission()) {
            requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), 7)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 7) {
            js("window.onBtPermission && window.onBtPermission(" + hasBtPermission() + ")")
        }
    }

    private fun js(code: String) {
        runOnUiThread {
            if (!isFinishing) web.evaluateJavascript(code, null)
        }
    }

    private fun q(s: String): String = JSONObject.quote(s)

    override fun onDestroy() {
        obd.stop()
        tts?.shutdown()
        web.destroy()
        super.onDestroy()
    }

    /** Methods the dashboard (JavaScript) can call as window.Android.xxx(). */
    inner class Bridge {

        @JavascriptInterface
        fun appVersion(): String {
            return try {
                packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0"
            } catch (e: Exception) {
                "1.0"
            }
        }

        @JavascriptInterface
        fun hasBluetoothPermission(): Boolean = hasBtPermission()

        @JavascriptInterface
        fun requestBluetoothPermission() {
            runOnUiThread { ensureBtPermission() }
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun pairedDevices(): String {
            val arr = JSONArray()
            if (!hasBtPermission()) return arr.toString()
            try {
                @Suppress("DEPRECATION")
                val adapter = BluetoothAdapter.getDefaultAdapter() ?: return arr.toString()
                for (d in adapter.bondedDevices) {
                    val o = JSONObject()
                    o.put("name", d.name ?: d.address)
                    o.put("address", d.address)
                    arr.put(o)
                }
            } catch (e: Exception) {
                // permission or adapter problem: return what we have
            }
            return arr.toString()
        }

        @JavascriptInterface
        fun connect(target: String) {
            obd.start(target)
        }

        @JavascriptInterface
        fun disconnect() {
            obd.stop()
        }

        @JavascriptInterface
        fun setPollList(json: String) {
            try {
                val arr = JSONArray(json)
                val list = ArrayList<String>()
                for (i in 0 until arr.length()) list.add(arr.getString(i))
                obd.setPollList(list)
            } catch (e: Exception) {
                // ignore malformed lists
            }
        }

        @JavascriptInterface
        fun send(cmd: String) {
            obd.sendOnce(cmd)
        }

        /** Opens another app (Waze, Google Maps, Spotify...) if it is installed. */
        @JavascriptInterface
        fun openApp(pkg: String): Boolean {
            val intent: Intent = packageManager.getLaunchIntentForPackage(pkg) ?: return false
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return try {
                runOnUiThread { startActivity(intent) }
                true
            } catch (e: Exception) {
                false
            }
        }

        /** Play/pause/next/previous for whatever music app is playing. */
        @JavascriptInterface
        fun mediaKey(which: String) {
            val code = when (which) {
                "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
                "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
                else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            }
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
            am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        }

        @JavascriptInterface
        fun isAppInstalled(pkg: String): Boolean {
            return packageManager.getLaunchIntentForPackage(pkg) != null
        }

        @JavascriptInterface
        fun speak(text: String) {
            if (ttsReady) tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "alert")
        }
    }
}
