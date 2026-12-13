/* Montero Dash — dashboard logic. Native side (window.Android) handles Bluetooth/Wi-Fi; everything else is here. */
(function () {
  'use strict';

  var A = window.Android || null; // missing when opened in a normal browser
  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------------ settings
  var DEFAULTS = {
    conn: 'demo', btAddress: '', btName: '', wifi: '192.168.0.10:35000',
    theme: 'dark', accent: '#3BE0FF', body: '#70767D',
    coolantMax: 105, voltMin: 12.0, overspeed: 0, voice: true,
    show3d: true, dog: true, view: 'ring', tilt: true,
    carName: 'MONTERO SPORT', carSub: '2.4 DI-D · 2016',
    oilInterval: 5000, oilLeft: 5000,
    level: { roll: 0, pitch: 0, set: false }
  };
  var ACCENTS = ['#3BE0FF', '#8B7BFF', '#3DDC84', '#FF9F43'];
  var BODIES = ['#70767D', '#B8BEC4', '#F2F3F5', '#1E2226', '#7A1E22'];

  function load(key, def) {
    try {
      var v = localStorage.getItem(key);
      return v ? JSON.parse(v) : def;
    } catch (e) { return def; }
  }
  function save(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* storage unavailable */ }
  }

  var S = Object.assign({}, DEFAULTS, load('md.settings', {}));
  var trip = Object.assign({ km: 0, sec: 0, top: 0 }, load('md.trip', {}));

  // ------------------------------------------------------------------ live data
  var live = {};          // latest decoded values (key -> number)
  var shown = { speed: 0, rpm: 0 };  // smoothed values for display
  var supported = {};     // PID hex -> true
  var supportKnown = false;
  var isCan = true;
  var conn = { state: 'idle', detail: '' };
  var codes = { stored: [], pending: [], scanned: false, lastScan: 0 };
  var vin = '';
  var adapterName = '';
  var motion = { roll: 0, pitch: 0, gLat: 0, gLong: 0, rawRoll: 0, rawPitch: 0, has: false };
  var speedHist = [];
  var brake = 0;
  var demo = { on: false, t: 0, script: 0 };

  // ------------------------------------------------------------------ themes
  function rgb(hex) {
    var h = String(hex || '#3BE0FF').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) { var c = rgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function darken(hex, amt) {
    return '#' + rgb(hex).map(function (v) { return Math.round(v * (1 - amt)).toString(16).padStart(2, '0'); }).join('');
  }
  function themeMode() {
    if (S.theme === 'auto') { var h = new Date().getHours(); return (h >= 6 && h < 18) ? 'light' : 'dark'; }
    return S.theme;
  }
  function palette(mode, accent) {
    if (mode === 'light') {
      var a = darken(accent, 0.3), at = darken(accent, 0.48);
      return {
        bg: '#EDF2F6', bgSolid: '#F7FAFC', grid: 'rgba(0,110,150,0.07)', panel: 'rgba(255,255,255,0.94)', panelShadow: '0 1px 2px rgba(16,40,60,0.06), 0 4px 14px rgba(16,40,60,0.05)',
        border: '#D5DFE8', borderStrong: '#C2D0DC', text: '#0B1620', muted: '#556575', sub: '#1F3344',
        hud: rgba(a, 0.85), unlit: '#DCE4EC', unlitRed: '#F6D5D2', ring: '#CBD8E3',
        accent: a, accentText: at, accentSoft: rgba(a, 0.12), halo: 'radial-gradient(circle, ' + rgba(a, 0.10) + ' 0%, transparent 70%)',
        speedShadow: 'none', buttonGlow: 'none', segGlow: false,
        warn: '#D98500', warnText: '#8F5500', danger: '#D93025', dangerText: '#B3261E', ok: '#1FA75A', okText: '#0B7A3B', okGlow: 'none',
        alertBg: '#FDECEA', alertText: '#7A1712', alertSub: '#8F2A23', alertShadow: '0 4px 16px rgba(217,48,37,0.18)',
        chipBg: '#FFFFFF', chipBorder: '#D5DFE8', violet: '#6A55F0', tick: '#556575', tickRed: '#B3261E'
      };
    }
    return {
      bg: '#04070B', bgSolid: '#0A1118', grid: 'rgba(59,224,255,0.035)', panel: 'rgba(9,15,22,0.85)', panelShadow: 'none',
      border: '#142433', borderStrong: '#1E3346', text: '#E6F1FA', muted: '#7F93A6', sub: '#CFE6F5',
      hud: rgba(accent, 0.75), unlit: '#11202E', unlitRed: '#3A1512', ring: '#12283A',
      accent: accent, accentText: accent, accentSoft: rgba(accent, 0.12), halo: 'radial-gradient(circle, ' + rgba(accent, 0.10) + ' 0%, ' + rgba(accent, 0.02) + ' 55%, transparent 72%)',
      speedShadow: '0 0 28px ' + rgba(accent, 0.45), buttonGlow: '0 0 14px ' + rgba(accent, 0.45), segGlow: true,
      warn: '#F5A524', warnText: '#F5B84A', danger: '#FF5A4F', dangerText: '#FF7A70', ok: '#3DDC84', okText: '#3DDC84', okGlow: '0 0 8px #3DDC84',
      alertBg: 'rgba(60,12,10,0.95)', alertText: '#FFD9D6', alertSub: '#F2B8B3', alertShadow: '0 0 24px rgba(255,90,79,0.35)',
      chipBg: 'rgba(10,20,30,0.8)', chipBorder: '#16324A', violet: '#8B7BFF', tick: '#7F93A6', tickRed: '#FF7A70'
    };
  }
  var P = palette('dark', S.accent);
  var currentMode = '';
  function applyTheme(force) {
    var mode = themeMode();
    if (!force && mode === currentMode) return;
    currentMode = mode;
    P = palette(mode, S.accent);
    var root = document.documentElement.style;
    Object.keys(P).forEach(function (k) { if (typeof P[k] === 'string') root.setProperty('--' + k, P[k]); });
    $('btnTheme').textContent = S.theme === 'auto' ? 'AUTO' : (mode === 'dark' ? 'DARK' : 'LIGHT');
    segCache = {};
  }

  // ------------------------------------------------------------------ build repeated UI pieces
  // Readings that can fill the four side pods, in order of preference. Only ones your car reports are shown.
  var POD_CANDIDATES = [
    { id: 'coolant', pid: ['05'], label: 'COOLANT', unit: '°C', min: 40, max: 120, fmt: 0, get: function () { return has('coolant') ? live.coolant : null; } },
    { id: 'volt', pid: ['42', 'ATRV'], label: 'BATTERY', unit: 'V', min: 11, max: 15, fmt: 1, get: function () { return has('volt') ? live.volt : null; } },
    { id: 'iat', pid: ['0F'], label: 'INTAKE AIR', unit: '°C', min: 0, max: 80, fmt: 0, get: function () { return has('iat') ? live.iat : null; } },
    { id: 'load', pid: ['04'], label: 'ENGINE LOAD', unit: '%', min: 0, max: 100, fmt: 0, get: function () { return has('load') ? live.load : null; } },
    { id: 'fuel', pid: ['2F'], label: 'FUEL LEVEL', unit: '%', min: 0, max: 100, fmt: 0, get: function () { return has('fuel') ? live.fuel : null; } },
    { id: 'oil', pid: ['5C'], label: 'OIL TEMP', unit: '°C', min: 40, max: 140, fmt: 0, get: function () { return has('oil') ? live.oil : null; } },
    { id: 'ambient', pid: ['46'], label: 'OUTSIDE', unit: '°C', min: 10, max: 45, fmt: 0, get: function () { return has('ambient') ? live.ambient : null; } },
    { id: 'gas', pid: ['49', '11', '45'], label: 'THROTTLE', unit: '%', min: 0, max: 100, fmt: 0, get: function () { return gasPct(); } },
    { id: 'runtime', pid: ['1F'], label: 'ENGINE RUN TIME', unit: 'min', min: 0, max: 120, fmt: 0, get: function () { return has('runtime') ? live.runtime / 60 : null; } }
  ];
  var DEFAULT_PODS = ['coolant', 'volt', 'iat', 'load'];
  function candidateAvailable(c) {
    if (demo.on || !supportKnown) return DEFAULT_PODS.indexOf(c.id) !== -1 || c.get() !== null;
    if (c.get() !== null) return true;
    return c.pid.some(function (p) { return p === 'ATRV' || supported[p]; });
  }
  function pickPods() {
    var list = POD_CANDIDATES.filter(candidateAvailable);
    if (demo.on || !supportKnown) list = POD_CANDIDATES.filter(function (c) { return DEFAULT_PODS.indexOf(c.id) !== -1; });
    return list.slice(0, 4);
  }
  var POD_DEFS = [];
  function segRow(n, cls) {
    var html = '<div class="segs ' + (cls || '') + '">';
    for (var i = 0; i < n; i++) html += '<span></span>';
    return html + '</div>';
  }
  var podSig = '';
  function buildPods() {
    POD_DEFS = pickPods();
    podSig = POD_DEFS.map(function (d) { return d.id; }).join(',');
    var html = '';
    POD_DEFS.forEach(function (d) {
      html += '<div class="card hud pod" id="pod-' + d.id + '">' +
        '<div class="card-head"><span class="label">' + d.label + '</span><span class="status" id="st-' + d.id + '"></span></div>' +
        '<div class="value" id="v-' + d.id + '">—<span class="unit"> ' + d.unit + '</span></div>' +
        segRow(20) + '</div>';
    });
    $('leftPods').innerHTML = html;
    segCache = {};
  }
  var meterSig = '';
  function meterDefs() {
    var car = S.view === 'car';
    var boostOk = demo.on || !supportKnown || supported['0B'] || has('map');
    var defs = [];
    if (boostOk) defs.push({ id: 'boost', label: car ? 'BOOST' : 'TURBO BOOST', unit: 'bar' });
    defs.push({ id: 'gas', label: car ? 'GAS' : (has('pedal') || supported['49'] ? 'PEDAL' : 'THROTTLE'), unit: '%' });
    if (car) defs.push({ id: 'brake', label: 'BRAKE · EST.', unit: '' });
    return defs;
  }
  function buildMeters() {
    var defs = meterDefs();
    meterSig = S.view + '|' + defs.map(function (d) { return d.id + d.label; }).join(',');
    var html = '';
    defs.forEach(function (d) {
      html += '<div class="card hud meter"><div class="meter-head"><span class="label">' + d.label + '</span>' +
        '<span class="value" id="m-' + d.id + '">—<span class="unit-s"> ' + d.unit + '</span></span></div>' +
        segRow(defs.length === 3 ? 16 : (defs.length === 1 ? 40 : 24)) + '</div>';
    });
    $('meters').innerHTML = html;
    $('meters').style.gridTemplateColumns = 'repeat(' + defs.length + ', minmax(0, 1fr))';
    segCache = {};
  }
  function buildRing() {
    var segs = '', ticks = '';
    for (var i = 0; i < 48; i++) {
      var deg = -135 + i * (270 / 47);
      segs += '<span class="seg" style="transform: rotate(' + deg.toFixed(2) + 'deg)"></span>';
    }
    for (var v = 0; v <= 5; v++) {
      var a = (-135 + v * 54) * Math.PI / 180;
      ticks += '<span class="tick' + (v === 5 ? ' red' : '') + '" style="left:' + (235 + 182 * Math.sin(a)).toFixed(1) + 'px;top:' + (235 - 182 * Math.cos(a)).toFixed(1) + 'px">' + v + '</span>';
    }
    $('ringSegs').innerHTML = segs;
    $('ringTicks').innerHTML = ticks;
    var bar = '';
    for (var j = 0; j < 50; j++) bar += '<span style="height:' + Math.round(10 + j * 0.4) + 'px"></span>';
    $('rpmBar').innerHTML = bar;
    var cbar = '';
    for (var k = 0; k < 30; k++) cbar += '<span></span>';
    $('cRpmBar').innerHTML = cbar;
  }
  var C_CANDIDATES = [
    { id: 'coolant', label: 'COOLANT', unit: '°C', fmt: 0, get: function () { return has('coolant') ? live.coolant : null; } },
    { id: 'boost', label: 'BOOST', unit: 'bar', fmt: 1, get: function () { return boostBar(); } },
    { id: 'volt', label: 'BATTERY', unit: 'V', fmt: 1, get: function () { return has('volt') ? live.volt : null; } },
    { id: 'iat', label: 'INTAKE AIR', unit: '°C', fmt: 0, get: function () { return has('iat') ? live.iat : null; } },
    { id: 'load', label: 'LOAD', unit: '%', fmt: 0, get: function () { return has('load') ? live.load : null; } },
    { id: 'gas', label: 'THROTTLE', unit: '%', fmt: 0, get: function () { return gasPct(); } },
    { id: 'fuel', label: 'FUEL', unit: '%', fmt: 0, get: function () { return has('fuel') ? live.fuel : null; } },
    { id: 'runtime', label: 'RUN TIME', unit: 'min', fmt: 0, get: function () { return has('runtime') ? live.runtime / 60 : null; } }
  ];
  var C_DEFS = [];
  var cSig = '';
  function buildCompact() {
    var avail = C_CANDIDATES.filter(function (d) { return d.get() !== null; });
    if (avail.length < 4) avail = C_CANDIDATES.slice(0, 6);
    C_DEFS = avail.slice(0, 6);
    cSig = C_DEFS.map(function (d) { return d.id; }).join(',');
    var html = '';
    C_DEFS.forEach(function (d) {
      html += '<div class="card hud"><span class="label">' + d.label + '</span><span class="value" id="c-' + d.id + '">—</span><span class="label-xs">' + d.unit + '</span></div>';
    });
    $('cGrid').innerHTML = html;
  }

  // Light up segments (only touch the DOM when something changed).
  var segCache = {};
  function lightSegs(container, count, colorAt) {
    if (!container) return;
    var spans = container.children;
    var key = container.id || container.parentNode.id || '';
    var sig = count + '|' + currentMode + '|' + colorAt(0) + colorAt(spans.length - 1);
    if (key && segCache[key] === sig) return;
    if (key) segCache[key] = sig;
    for (var i = 0; i < spans.length; i++) {
      var on = i < count;
      var c = colorAt(i);
      spans[i].style.background = on ? c.on : c.off;
      spans[i].style.boxShadow = on && P.segGlow ? '0 0 8px ' + rgba(c.on, 0.6) : 'none';
    }
  }
  function flatColor(color) { return function () { return { on: color, off: P.unlit }; }; }
  function podSegs(id, frac, color) {
    var pod = $('pod-' + id);
    if (!pod) return;
    var row = pod.querySelector('.segs');
    row.id = row.id || ('segs-' + id);
    lightSegs(row, Math.round(Math.max(0, Math.min(1, frac)) * row.children.length), flatColor(color));
  }
  function meterSegs(id, frac, color) {
    var el = $('m-' + id);
    if (!el) return;
    var row = el.parentNode.parentNode.querySelector('.segs');
    row.id = row.id || ('msegs-' + id);
    lightSegs(row, Math.round(Math.max(0, Math.min(1, frac)) * row.children.length), flatColor(color));
  }
  function rpmColorAt(n) {
    return function (i) {
      var red = i >= Math.round(0.9 * n), warn = i >= Math.round(0.76 * n);
      return { on: red ? P.danger : (warn ? P.warn : P.accent), off: red ? P.unlitRed : P.unlit };
    };
  }

  // ------------------------------------------------------------------ helpers
  function has(k) { return typeof live[k] === 'number' && !isNaN(live[k]); }
  function fmt(v, d) { return v.toFixed(d); }
  function setText(id, txt) { var el = $(id); if (el && el.textContent !== txt) el.textContent = txt; }
  function setValue(id, val, unit) {
    var el = $(id);
    if (!el) return;
    var html = val + '<span class="unit"> ' + unit + '</span>';
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.classList.add('hidden'); }, ms || 3500);
  }
  function boostBar() {
    if (!has('map')) return null;
    var baro = has('baro') ? live.baro : 101;
    return Math.max(0, (live.map - baro) / 100);
  }
  function gasPct() { return has('pedal') ? live.pedal : (has('throttle') ? live.throttle : (has('throttleRel') ? live.throttleRel : null)); }

  // ------------------------------------------------------------------ OBD wiring
  var FAST = ['010D', '010C'];
  var SLOW_ALL = ['0105', '0142', '011F', '0101', '010F', '0104', '0133', '0123', '0146', '015C', '012F', '0110', '0131'];
  function buildPollList() {
    var fast = FAST.slice();
    if (!supportKnown || supported['0B']) fast.push('010B');
    if (supported['49']) fast.push('0149');
    else if (supported['11'] || !supportKnown) fast.push('0111');
    else if (supported['45']) fast.push('0145');
    var slow = SLOW_ALL.filter(function (c) {
      return supportKnown ? !!supported[c.substr(2)] : ['0105', '010F', '0104', '0133', '011F'].indexOf(c) !== -1;
    });
    if (!supportKnown || !supported['42']) slow.push('ATRV');
    var list = [];
    slow.forEach(function (x) { list = list.concat(fast); list.push(x); });
    if (!list.length) list = fast.slice();
    if (A) A.setPollList(JSON.stringify(list));
  }

  // Let the vLinker sleep: stop retrying after a few failures, and hang up when the car is switched off.
  var sleep = { errors: 0, paused: false, reason: '', lastEcuOk: 0 };
  function pauseConnection(reason) {
    if (!A || sleep.paused) return;
    sleep.paused = true;
    sleep.reason = reason;
    try { A.setPollList('[]'); } catch (e) { /* ignore */ }
    try { A.send('ATLP'); } catch (e) { /* ignore */ }      // ask the adapter to go to low-power mode
    setTimeout(function () { if (sleep.paused) A.disconnect(); }, 1500);
    conn.state = 'paused';
    updateConnUi();
  }
  function resumeConnection() {
    if (!sleep.paused) return;
    sleep.paused = false;
    sleep.errors = 0;
    startConnection();
  }
  setInterval(function () {
    if (demo.on || sleep.paused || conn.state !== 'connected') return;
    if (sleep.lastEcuOk && Date.now() - sleep.lastEcuOk > 45000) {
      pauseConnection('car-off');
      toast('Car is off, so the adapter can sleep now. Tap the status chip to reconnect.', 6000);
    }
  }, 5000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && sleep.paused) resumeConnection();
  });

  window.onObdStatus = function (state, detail) {
    if (sleep.paused && state !== 'connected') { updateConnUi(); return; }
    conn.state = state;
    conn.detail = detail || '';
    if (state === 'error') {
      sleep.errors++;
      if (sleep.errors >= 5) { pauseConnection('no-adapter'); return; }
    }
    if (state === 'connected') {
      sleep.errors = 0;
      sleep.lastEcuOk = Date.now();
      buildPollList();
      scanCodes();
      toast('Connected to your car' + (adapterName ? ' (' + adapterName + ')' : ''));
    } else if (state === 'error') {
      var msg = detail || 'Connection problem';
      if (/closed|refused|timeout|failed|read failed/i.test(msg)) msg = 'Could not reach the adapter. Is the car on and the adapter plugged in?';
      setText('connInfo', msg);
    }
    updateConnUi();
  };

  window.onObdRaw = function (cmd, resp) {
    cmd = String(cmd).toUpperCase();
    if (cmd === 'ATI') { adapterName = String(resp).split(/[\r\n]/).pop().trim(); return; }
    if (cmd === 'ATDPN') {
      var p = String(resp).replace(/[^0-9A-F]/gi, '').slice(-1).toUpperCase();
      isCan = /[6-9AB]/.test(p);
      return;
    }
    if (/^01[0246]0$/.test(cmd)) {
      var list = OBD.supportedFrom(cmd, resp);
      if (cmd === '0100' && !list.length && OBD.isNoData(resp)) {
        setText('connInfo', 'Adapter found, but the car did not answer. Turn the ignition ON or start the engine.');
      }
      if (list.length) supportKnown = true;
      list.forEach(function (pid) { supported[pid] = true; });
      return;
    }
    if (cmd === '0902') { vin = OBD.parseVin(resp); return; }
    if (cmd === '03' || cmd === '07') {
      var found = OBD.parseDtcs(resp, cmd, isCan);
      var before = codes.stored.concat(codes.pending);
      if (cmd === '03') codes.stored = found; else codes.pending = found;
      codes.scanned = true;
      codes.lastScan = Date.now();
      found.forEach(function (c) {
        if (before.indexOf(c) === -1 && codes.announced.indexOf(c) === -1) {
          codes.announced.push(c);
          raiseAlert('dtc-' + c, 'warn', 'New check-engine code: ' + c, OBD.dtcMeaning(c), 'New check engine code ' + c.split('').join(' '));
        }
      });
      renderCodes();
      return;
    }
    var d = OBD.decode(cmd, resp);
    if (d) {
      setLive(d.key, d.value);
      if (cmd !== 'ATRV') sleep.lastEcuOk = Date.now();
    }
  };
  codes.announced = [];

  window.onBtPermission = function (ok) {
    if (!ok) toast('Bluetooth permission is needed to talk to your adapter. Allow it in Android Settings › Apps › Montero Dash.', 6000);
    refreshDevices();
    if (ok && S.conn === 'bt' && S.btAddress) startConnection();
  };

  function setLive(key, value) {
    if (key === 'monitor' && live.monitor !== value) setTimeout(renderCodes, 0);
    live[key] = value;
    live[key + '_t'] = Date.now();
    if (key === 'speed') onSpeed(value);
  }

  function scanCodes() {
    if (demo.on) { codes.scanned = true; codes.lastScan = Date.now(); renderCodes(); return; }
    if (!A || conn.state !== 'connected') { toast('Connect to the car first.'); return; }
    A.send('03');
    A.send('07');
  }

  function startConnection() {
    sleep.paused = false;
    sleep.errors = 0;
    sleep.lastEcuOk = 0;
    demo.on = S.conn === 'demo';
    $('chipDemo').classList.toggle('hidden', !demo.on);
    $('btnDogDemo').classList.toggle('hidden', !demo.on);
    live = {};
    supported = {};
    supportKnown = false;
    if (!A) { demo.on = true; updateConnUi(); return; }
    A.disconnect();
    if (demo.on) { conn.state = 'demo'; updateConnUi(); return; }
    if (S.conn === 'bt') {
      if (!A.hasBluetoothPermission()) { A.requestBluetoothPermission(); return; }
      if (!S.btAddress) { openSettings(); toast('Pick your vLinker from the Bluetooth list.'); return; }
      A.connect('bt:' + S.btAddress);
    } else if (S.conn === 'wifi') {
      A.connect('wifi:' + (S.wifi || '192.168.0.10:35000'));
    }
    conn.state = 'connecting';
    updateConnUi();
  }

  function updateConnUi() {
    var dotCls = 'dot', txt = 'NOT CONNECTED';
    if (demo.on) { dotCls += ' busy'; txt = 'DEMO DATA'; }
    else if (conn.state === 'connected') { dotCls += ' ok'; txt = 'OBD LINKED'; }
    else if (conn.state === 'connecting') { dotCls += ' busy'; txt = 'CONNECTING…'; }
    else if (sleep.paused) { txt = sleep.reason === 'car-off' ? 'CAR OFF · TAP TO CONNECT' : 'TAP TO CONNECT'; }
    else if (conn.state === 'error') { dotCls += ' bad'; txt = 'RETRYING… (' + sleep.errors + '/5)'; }
    $('obdDot').className = dotCls; $('cObdDot').className = dotCls;
    setText('obdText', txt); setText('cObdText', txt);
  }

  // ------------------------------------------------------------------ trip + oil
  var lastSpeedT = 0;
  function onSpeed(v) {
    var now = Date.now();
    if (lastSpeedT) {
      var dt = Math.min(2, (now - lastSpeedT) / 1000);
      var km = v * dt / 3600;
      trip.km += km;
      if (v > 1) trip.sec += dt;
      S.oilLeft = Math.max(-9999, S.oilLeft - km);
    }
    lastSpeedT = now;
    if (v > trip.top) trip.top = v;
    speedHist.push({ t: now, v: v });
    while (speedHist.length && now - speedHist[0].t > 700) speedHist.shift();
    if (speedHist.length > 1) {
      var first = speedHist[0];
      var dts = (now - first.t) / 1000;
      var decel = dts > 0.15 ? (first.v - v) / dts : 0;      // km/h per second
      var target = Math.max(0, Math.min(1, (decel - 2) / 14));
      brake += (target - brake) * 0.5;
    }
  }
  setInterval(function () { save('md.trip', trip); save('md.settings', S); }, 10000);

  // ------------------------------------------------------------------ alerts
  var alerts = {};        // id -> {level, title, sub, since}
  var dismissed = {};     // id -> until
  var spoken = {};        // id -> last time spoken
  function raiseAlert(id, level, title, sub, speech) {
    if (!alerts[id]) alerts[id] = { level: level, title: title, sub: sub, since: Date.now() };
    alerts[id].title = title;
    alerts[id].sub = sub;
    var now = Date.now();
    if (S.voice && A && speech && (!spoken[id] || now - spoken[id] > 90000) && !(dismissed[id] > now)) {
      spoken[id] = now;
      A.speak(speech);
    }
  }
  function clearAlert(id) { delete alerts[id]; }
  function checkAlerts() {
    if (has('coolant') && live.coolant >= S.coolantMax) {
      raiseAlert('coolant', 'danger', 'Engine temperature high — ' + Math.round(live.coolant) + ' °C', 'Pull over safely and let the engine idle. Do not open the radiator cap while hot.', 'Warning. Engine temperature is high.');
    } else if (!has('coolant') || live.coolant < S.coolantMax - 3) clearAlert('coolant');

    var running = has('rpm') && live.rpm > 500;
    if (running && has('volt') && live.volt < S.voltMin) {
      checkAlerts.lowSince = checkAlerts.lowSince || Date.now();
      if (Date.now() - checkAlerts.lowSince > 15000) {
        raiseAlert('volt', 'warn', 'Battery voltage low — ' + live.volt.toFixed(1) + ' V', 'The charging system may have a problem. Have the alternator and battery checked.', 'Warning. Battery voltage is low.');
      }
    } else { checkAlerts.lowSince = 0; if (!has('volt') || live.volt > S.voltMin + 0.3) clearAlert('volt'); }
    if (running && has('volt') && live.volt > 15.3) {
      raiseAlert('volthi', 'warn', 'Charging voltage high — ' + live.volt.toFixed(1) + ' V', 'Have the charging system checked soon.', 'Warning. Charging voltage is high.');
    } else clearAlert('volthi');

    if (S.overspeed > 0 && has('speed') && live.speed > S.overspeed) {
      raiseAlert('speed', 'warn', 'Over ' + S.overspeed + ' km/h', 'Ease off a little.', 'Speed limit.');
    } else if (!has('speed') || live.speed < S.overspeed - 3) clearAlert('speed');

    Object.keys(alerts).forEach(function (id) {
      if (id.indexOf('dtc-') === 0 && Date.now() - alerts[id].since > 20000) delete alerts[id];
    });
    renderAlert();
  }
  var shownAlertId = null;
  function renderAlert() {
    var now = Date.now();
    var ids = Object.keys(alerts).filter(function (id) { return !(dismissed[id] > now); });
    ids.sort(function (a, b) { return (alerts[a].level === 'danger' ? 0 : 1) - (alerts[b].level === 'danger' ? 0 : 1); });
    var box = $('alertBox'), cbox = $('cAlert');
    if (!ids.length) { box.classList.add('hidden'); cbox.classList.add('hidden'); shownAlertId = null; return; }
    var al = alerts[ids[0]];
    shownAlertId = ids[0];
    box.classList.remove('hidden'); cbox.classList.remove('hidden');
    box.classList.toggle('warn', al.level !== 'danger');
    setText('alertTitle', al.title); setText('alertSub', al.sub); setText('cAlertTitle', al.title);
    var pod = $('pod-coolant');
    if (pod) pod.classList.toggle('alarm', !!alerts.coolant);
  }

  // ------------------------------------------------------------------ fault codes UI
  function renderCodes() {
    var all = codes.stored.map(function (c) { return { c: c, kind: 'Stored' }; })
      .concat(codes.pending.filter(function (c) { return codes.stored.indexOf(c) === -1; }).map(function (c) { return { c: c, kind: 'Pending' }; }));
    var txt, chipCls = 'chip';
    var milOn = has('monitor') && (live.monitor & 0x80);
    if (!codes.scanned && milOn) { txt = 'CHECK ENGINE ON'; chipCls += ' bad'; }
    else if (!codes.scanned) txt = 'CODES —';
    else if (!all.length) txt = 'NO FAULT CODES';
    else { txt = all.length + ' FAULT CODE' + (all.length > 1 ? 'S' : ''); chipCls += ' bad'; }
    setText('codesText', txt); setText('cCodesText', txt);
    $('chipCodes').className = chipCls; $('cChipCodes').className = chipCls + ' c-codes';
    $('codesIcon').style.color = all.length ? P.dangerText : P.okText;
    var list = $('codesList');
    if (!codes.scanned) { list.innerHTML = '<div class="muted">Not scanned yet. Connect to the car and tap Scan again.</div>'; return; }
    if (!all.length) { list.innerHTML = '<div class="code-row"><div class="code-id" style="color:var(--okText)">OK</div><div><div>No fault codes stored or pending.</div><div class="code-tag">Last scan ' + new Date(codes.lastScan).toLocaleTimeString() + '</div></div></div>'; return; }
    list.innerHTML = all.map(function (x) {
      return '<div class="code-row"><div class="code-id">' + x.c + '</div><div><div>' + OBD.dtcMeaning(x.c) + '</div>' +
        '<div class="code-tag">' + x.kind.toUpperCase() + ' · ' + OBD.dtcSeverity(x.c).toUpperCase() + '</div></div></div>';
    }).join('');
  }
  setInterval(function () { if (!demo.on && conn.state === 'connected') scanCodes(); }, 5 * 60 * 1000);

  // ------------------------------------------------------------------ demo data
  function scriptSpeed(sec) {
    if (sec < 3) return sec / 3 * 45;
    if (sec < 5) return 45;
    if (sec < 6.5) return 45 - (sec - 5) / 1.5 * 33;
    if (sec < 9) return 12 + (sec - 6.5) / 2.5 * 28;
    if (sec < 12) return 40 - (sec - 9) / 3 * 40;
    return 0;
  }
  function demoTick() {
    if (!demo.on) return;
    demo.t += 1;
    var t = demo.t;
    var sp;
    if (demo.script) {
      var sec = (Date.now() - demo.script) / 1000;
      if (sec > 17) { demo.script = 0; $('btnDogDemo').textContent = 'DOG DEMO'; }
      sp = scriptSpeed(sec);
    } else {
      sp = Math.max(0, 55 + 35 * Math.sin(t / 45) + 8 * Math.sin(t / 11));
    }
    var rpm = Math.min(4600, Math.max(750, 800 + sp * 24 + 250 * Math.sin(t / 7)));
    var gas = Math.round(15 + 40 * (Math.sin(t / 9) + 1) / 2);
    setLive('speed', sp);
    setLive('rpm', rpm);
    setLive('map', 101 + Math.max(0, (rpm - 1400) / 2600 * 160));
    setLive('baro', 101);
    setLive('pedal', brake > 0.05 ? 0 : gas);
    setLive('load', Math.min(100, gas * 0.8 + 12));
    setLive('coolant', 88);
    setLive('iat', 34);
    setLive('volt', 14.1 + 0.08 * Math.sin(t / 13));
    setLive('rail', 450 + rpm / 8);
    setLive('ambient', 31);
    if (!motion.has) {
      motion.roll = 2.4 * Math.sin(t / 30);
      motion.pitch = 1.6 * Math.sin(t / 23);
      motion.gLat = 0.18 * Math.sin(t / 17);
    }
  }
  setInterval(demoTick, 120);

  // ------------------------------------------------------------------ tilt + G from the tablet's sensors
  var grav = null;
  function wrapAngle(a) {
    while (a > 180) a -= 360;
    while (a < -180) a += 360;
    return a;
  }
  window.addEventListener('devicemotion', function (e) {
    var g = e.accelerationIncludingGravity;
    if (!g || g.x === null) return;
    var ang = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
    var r = ang * Math.PI / 180;
    var sx = g.x * Math.cos(r) + g.y * Math.sin(r);
    var sy = -g.x * Math.sin(r) + g.y * Math.cos(r);
    var sz = g.z;
    if (!grav) grav = { x: sx, y: sy, z: sz };
    grav.x += (sx - grav.x) * 0.08; grav.y += (sy - grav.y) * 0.08; grav.z += (sz - grav.z) * 0.08;
    motion.rawRoll = Math.atan2(grav.x, grav.y) * 180 / Math.PI;
    motion.rawPitch = Math.atan2(grav.z, grav.y) * 180 / Math.PI;
    motion.samples = (motion.samples || 0) + 1;
    // First time: treat however the tablet is mounted as "level" (fixes the 180° reading).
    if (!S.level.set && motion.samples === 60) {
      S.level = { roll: motion.rawRoll, pitch: motion.rawPitch, set: true };
      save('md.settings', S);
    }
    if (!demo.on) {
      motion.has = true;
      var lv = S.level.set ? S.level : { roll: motion.rawRoll, pitch: motion.rawPitch };
      // Mounted upside-down relative to the screen (level near 180°): left/right and up/down swap.
      motion.roll = wrapAngle(motion.rawRoll - lv.roll) * (Math.abs(lv.roll) > 90 ? -1 : 1);
      motion.pitch = wrapAngle(motion.rawPitch - lv.pitch) * (Math.abs(lv.pitch) > 90 ? -1 : 1);
      var lin = e.acceleration;
      if (lin && lin.x !== null) {
        var lx = lin.x * Math.cos(r) + lin.y * Math.sin(r);
        motion.gLat += (lx / 9.81 - motion.gLat) * 0.15;
        motion.gLong += (-lin.z / 9.81 - motion.gLong) * 0.15;
      }
    }
  });

  // ------------------------------------------------------------------ render loop
  function render() {
    applyTheme(false);
    var sp = has('speed') ? live.speed : 0;
    var rp = has('rpm') ? live.rpm : 0;
    shown.speed += (sp - shown.speed) * 0.35;
    shown.rpm += (rp - shown.rpm) * 0.35;
    var speedTxt = String(Math.round(shown.speed));
    var rpmTxt = Math.round(shown.rpm / 10) * 10;
    rpmTxt = rpmTxt.toLocaleString('en-US');
    var rpmCol = shown.rpm >= 4500 ? P.danger : (shown.rpm >= 3800 ? P.warn : P.accentText);

    // gauge view
    setText('speed', speedTxt); setText('speed2', speedTxt); setText('cSpeed', speedTxt);
    setText('rpm', rpmTxt); setText('rpm2', rpmTxt); setText('cRpm', rpmTxt);
    $('rpm').style.color = rpmCol; $('rpm2').style.color = rpmCol;
    var frac = Math.min(1, shown.rpm / 5000);
    lightSegs($('ringSegs'), Math.round(frac * 48), rpmColorAt(48));
    lightSegs($('rpmBar'), Math.round(frac * 50), rpmColorAt(50));
    lightSegs($('cRpmBar'), Math.round(frac * 30), rpmColorAt(30));

    // rebuild layouts if the set of readings this car offers has changed
    if (pickPods().map(function (d) { return d.id; }).join(',') !== podSig) buildPods();
    var md = meterDefs();
    if (S.view + '|' + md.map(function (d) { return d.id + d.label; }).join(',') !== meterSig) buildMeters();
    if (!(frameCount % 60)) { var prevC = cSig; buildCompactIfChanged(prevC); }

    // pods
    POD_DEFS.forEach(function (d) {
      var v = d.get();
      if (v === null) { setValue('v-' + d.id, '—', d.unit); setText('st-' + d.id, ''); podSegs(d.id, 0, P.accent); return; }
      var hot = (d.id === 'coolant' && v >= S.coolantMax) || (d.id === 'volt' && rp > 500 && v < S.voltMin);
      setValue('v-' + d.id, fmt(v, d.fmt), d.unit);
      $('v-' + d.id).classList.toggle('hot', hot);
      var st = '', stCls = 'status';
      if (d.id === 'coolant') { st = hot ? 'HIGH' : (v < 70 ? 'WARMING UP' : 'NORMAL'); if (hot) stCls += ' hot'; else if (v < 70) stCls += ' mid'; }
      if (d.id === 'volt') { st = rp > 500 ? (v < S.voltMin ? 'LOW' : (v > 13.2 ? 'CHARGING' : 'NOT CHARGING')) : 'ENGINE OFF'; if (st === 'LOW' || st === 'NOT CHARGING') stCls += ' mid'; }
      if (d.id === 'iat') st = v > 60 ? 'HOT AIR' : 'NORMAL';
      setText('st-' + d.id, st);
      $('st-' + d.id).className = stCls;
      podSegs(d.id, (v - d.min) / (d.max - d.min), hot ? P.danger : (d.id === 'volt' ? P.ok : P.accent));
    });

    // meters
    var boost = boostBar(), gas = gasPct();
    var mb = $('m-boost');
    if (mb) mb.innerHTML = (boost === null ? '—' : boost.toFixed(1)) + '<span class="unit-s"> bar</span>';
    meterSegs('boost', boost === null ? 0 : boost / 2, P.violet);
    var mg = $('m-gas');
    if (mg) mg.innerHTML = (gas === null ? '—' : Math.round(gas)) + '<span class="unit-s"> %</span>';
    meterSegs('gas', gas === null ? 0 : gas / 100, S.view === 'car' ? P.ok : P.violet);
    var mk = $('m-brake');
    if (mk) mk.textContent = brake > 0.66 ? 'HARD' : (brake > 0.33 ? 'MEDIUM' : (brake > 0.06 ? 'LIGHT' : '—'));
    meterSegs('brake', brake, P.danger);

    // compact
    C_DEFS.forEach(function (d) {
      var v = d.get();
      setText('c-' + d.id, v === null ? '—' : fmt(v, d.fmt));
    });

    // trip
    setText('tripKm', trip.km.toFixed(1));
    var h = Math.floor(trip.sec / 3600), m = Math.floor((trip.sec % 3600) / 60);
    setText('tripTime', h + ':' + String(m).padStart(2, '0'));
    setText('tripAvg', trip.sec > 30 ? String(Math.round(trip.km / (trip.sec / 3600))) : '0');
    setText('tripTop', String(Math.round(trip.top)));

    // extras
    var ex = [];
    if (has('rail')) ex.push(['FUEL RAIL', Math.round(live.rail), 'bar']);
    if (has('ambient')) ex.push(['OUTSIDE', Math.round(live.ambient), '°C']);
    if (has('oil')) ex.push(['OIL TEMP', Math.round(live.oil), '°C']);
    if (has('fuel')) ex.push(['FUEL LEVEL', Math.round(live.fuel), '%']);
    if (has('maf')) ex.push(['AIR FLOW', live.maf.toFixed(1), 'g/s']);
    if (has('distClear')) ex.push(['SINCE CODES CLEARED', Math.round(live.distClear).toLocaleString('en-US'), 'km']);
    if (has('warmups')) ex.push(['WARM-UPS', Math.round(live.warmups), '']);
    if (has('runtime')) ex.push(['RUN TIME', Math.floor(live.runtime / 60) + ':' + String(Math.floor(live.runtime % 60)).padStart(2, '0'), '']);
    var exHtml = ex.length ? ex.slice(0, 3).map(function (r) {
      return '<div class="extra"><span class="label-xs">' + r[0] + '</span><span class="mid-v">' + r[1] + '<span class="unit-s"> ' + r[2] + '</span></span></div>';
    }).join('') : '<div class="muted">' + (supportKnown ? 'Your car does not report extra readings.' : 'Waiting for data…') + '</div>';
    var exEl = $('extras');
    if (exEl.innerHTML !== exHtml) exEl.innerHTML = exHtml;

    // oil
    var left = Math.round(S.oilLeft);
    setText('oilLeft', left.toLocaleString('en-US'));
    var of = Math.max(0, Math.min(1, S.oilLeft / S.oilInterval));
    $('oilBar').style.width = (of * 100).toFixed(0) + '%';
    var oilSt = left <= 0 ? 'DUE NOW' : (left < 500 ? 'DUE SOON' : 'OK');
    setText('oilStatus', oilSt);
    $('oilStatus').className = 'status' + (left <= 0 ? ' hot' : (left < 500 ? ' mid' : ''));

    // car view extras + 3D
    if (S.view === 'car') {
      setText('driveState', brake > 0.06 ? 'BRAKING' : (sp < 1 ? 'PARKED' : ((gas || 0) > 45 ? 'ACCELERATING' : 'CRUISING')));
      setText('sceneCoolant', has('coolant') ? Math.round(live.coolant) + ' °C' : '— °C');
      $('miniRoll').classList.toggle('hidden', !S.tilt);
      $('miniPitch').classList.toggle('hidden', !S.tilt);
      setText('sceneRoll', (motion.roll >= 0 ? 'R ' : 'L ') + Math.abs(motion.roll).toFixed(1) + '°');
      setText('scenePitch', (motion.pitch >= 0 ? 'UP ' : 'DN ') + Math.abs(motion.pitch).toFixed(1) + '°');
      var gLong = demo.on ? (brake > 0.05 ? -0.35 * brake : 0.12 * ((gas || 0) / 55)) : motion.gLong;
      $('gDot').style.left = (42 + Math.max(-1, Math.min(1, motion.gLat / 0.5)) * 38).toFixed(1) + 'px';
      $('gDot').style.top = (42 - Math.max(-1, Math.min(1, gLong / 0.5)) * 38).toFixed(1) + 'px';
      setText('gText', Math.sqrt(motion.gLat * motion.gLat + gLong * gLong).toFixed(2) + ' g');
      if (window.Car3D && window.Car3D.started()) {
        window.Car3D.update({
          speed: S.dog ? shown.speed : Math.max(shown.speed, 0), brake: brake, gas: gas || 0,
          roll: S.tilt ? motion.roll : 0, pitch: S.tilt ? motion.pitch : 0, gLat: motion.gLat,
          mode: currentMode, accent: S.accent, body: S.body, bg: P.bg, dog: S.dog
        });
      }
    }

    // clock
    var now = new Date();
    var clock = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    setText('clock', clock); setText('cClock', clock);
    var days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    var months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    setText('date', days[now.getDay()] + ' · ' + now.getDate() + ' ' + months[now.getMonth()]);
  }
  var frameCount = 0;
  function loop() {
    requestAnimationFrame(loop);
    frameCount++;
    if (frameCount % 2) return; // ~30 fps is plenty for gauges
    try { render(); } catch (e) { console.error(e); }
  }
  setInterval(checkAlerts, 500);

  // ------------------------------------------------------------------ layout scaling
  function fit() {
    var w = window.innerWidth, h = window.innerHeight;
    var compact = w / h < 1.05;
    $('stage').classList.toggle('hidden', compact);
    $('compact').classList.toggle('hidden', !compact);
    var el = compact ? $('compact') : $('stage');
    var bw = compact ? 430 : 1280, bh = 800;
    var s = Math.min(w / bw, h / bh);
    el.style.transform = 'translate(' + ((w - bw * s) / 2).toFixed(1) + 'px,' + ((h - bh * s) / 2).toFixed(1) + 'px) scale(' + s.toFixed(4) + ')';
  }
  window.addEventListener('resize', fit);

  // ------------------------------------------------------------------ view switching
  function setView(v) {
    S.view = v;
    $('ringView').classList.toggle('hidden', v !== 'ring');
    $('carView').classList.toggle('hidden', v !== 'car');
    $('btnView').textContent = v === 'car' ? 'GAUGES' : 'CAR VIEW';
    buildMeters();
    if (v === 'car') {
      var ok = S.show3d && window.Car3D && window.Car3D.init($('car3d'));
      $('no3d').classList.toggle('hidden', !!ok);
    }
    save('md.settings', S);
  }

  // ------------------------------------------------------------------ settings sheet
  function refreshDevices() {
    var sel = $('btDevice');
    var list = [];
    try { list = A ? JSON.parse(A.pairedDevices()) : []; } catch (e) { list = []; }
    if (!list.length) {
      sel.innerHTML = '<option value="">' + (A && !A.hasBluetoothPermission() ? 'Allow Bluetooth permission first' : 'No paired devices — pair the vLinker in Android Bluetooth settings') + '</option>';
      return;
    }
    list.sort(function (a, b) { return (/vlink|obd|elm/i.test(b.name) ? 1 : 0) - (/vlink|obd|elm/i.test(a.name) ? 1 : 0); });
    sel.innerHTML = list.map(function (d) {
      return '<option value="' + d.address + '"' + (d.address === S.btAddress ? ' selected' : '') + '>' + d.name.replace(/</g, '') + ' (' + d.address + ')</option>';
    }).join('');
  }
  function swatchRow(el, colors, current, onPick) {
    el.innerHTML = colors.map(function (c) {
      return '<button type="button" class="swatch' + (c.toLowerCase() === String(current).toLowerCase() ? ' on' : '') + '" style="background:' + c + '" data-c="' + c + '" aria-label="Color ' + c + '"></button>';
    }).join('');
    Array.prototype.forEach.call(el.children, function (b) {
      b.onclick = function () { onPick(b.getAttribute('data-c')); swatchRow(el, colors, b.getAttribute('data-c'), onPick); };
    });
  }
  var draft = null;
  function openSettings() {
    draft = JSON.parse(JSON.stringify(S));
    Array.prototype.forEach.call(document.querySelectorAll('input[name=conn]'), function (r) { r.checked = r.value === S.conn; });
    if (A && !A.hasBluetoothPermission()) A.requestBluetoothPermission();
    refreshDevices();
    $('wifiHost').value = S.wifi;
    $('setCoolant').value = S.coolantMax;
    $('setVolt').value = S.voltMin;
    $('setOverspeed').value = S.overspeed;
    $('setVoice').checked = S.voice;
    $('setTheme').value = S.theme;
    $('set3d').checked = S.show3d;
    $('setDog').checked = S.dog;
    $('setTilt').checked = S.tilt !== false;
    $('setCarName').value = S.carName;
    $('setCarSub').value = S.carSub;
    $('setOilInterval').value = S.oilInterval;
    swatchRow($('accentSwatches'), ACCENTS, S.accent, function (c) { draft.accent = c; });
    swatchRow($('bodySwatches'), BODIES, S.body, function (c) { draft.body = c; });
    var info = [];
    if (conn.state === 'connected') info.push('Connected' + (adapterName ? ' to ' + adapterName : ''));
    if (vin) info.push('VIN ' + vin);
    if (supportKnown) info.push(Object.keys(supported).length + ' readings supported by your car');
    if (conn.detail && conn.state === 'error') info.push(conn.detail);
    setText('connInfo', info.join(' · '));
    setText('aboutText', 'Montero Dash ' + (A ? A.appVersion() : 'preview') + ' · read-only: never clears codes or changes car settings.');
    $('settingsOverlay').classList.remove('hidden');
  }
  function saveSettings() {
    var picked = document.querySelector('input[name=conn]:checked');
    var oldConn = S.conn + '|' + S.btAddress + '|' + S.wifi;
    S.conn = picked ? picked.value : 'demo';
    var sel = $('btDevice');
    if (sel.value) { S.btAddress = sel.value; S.btName = sel.options[sel.selectedIndex].text; }
    S.wifi = $('wifiHost').value.trim() || '192.168.0.10:35000';
    S.coolantMax = Math.max(90, Math.min(125, parseFloat($('setCoolant').value) || 105));
    S.voltMin = Math.max(10, Math.min(13, parseFloat($('setVolt').value) || 12));
    S.overspeed = Math.max(0, Math.min(250, parseInt($('setOverspeed').value, 10) || 0));
    S.voice = $('setVoice').checked;
    S.theme = $('setTheme').value;
    S.show3d = $('set3d').checked;
    S.dog = $('setDog').checked;
    S.tilt = $('setTilt').checked;
    S.carName = $('setCarName').value.trim() || DEFAULTS.carName;
    S.carSub = $('setCarSub').value.trim();
    var iv = parseInt($('setOilInterval').value, 10) || 5000;
    if (iv !== S.oilInterval) { S.oilLeft = Math.min(S.oilLeft, iv); S.oilInterval = iv; }
    S.accent = draft.accent;
    S.body = draft.body;
    save('md.settings', S);
    applyBrand();
    applyTheme(true);
    setView(S.view);
    $('settingsOverlay').classList.add('hidden');
    if (oldConn !== S.conn + '|' + S.btAddress + '|' + S.wifi || conn.state !== 'connected') startConnection();
  }
  function applyBrand() { setText('carName', S.carName.toUpperCase()); setText('carSub', S.carSub); }

  // ------------------------------------------------------------------ wire up buttons
  function buildCompactIfChanged(prev) {
    var avail = C_CANDIDATES.filter(function (d) { return d.get() !== null; });
    if (avail.length < 4) avail = C_CANDIDATES.slice(0, 6);
    var sig = avail.slice(0, 6).map(function (d) { return d.id; }).join(',');
    if (sig !== prev) buildCompact();
  }
  function on(id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); }
  function wire() {
    on('btnSettings', openSettings);
    on('chipObd', function () { if (sleep.paused) { resumeConnection(); toast('Reconnecting…'); } else openSettings(); });
    on('cChipObd', function () { if (sleep.paused) { resumeConnection(); toast('Reconnecting…'); } else openSettings(); });
    on('saveSettings', saveSettings);
    on('btRefresh', refreshDevices);
    on('chipCodes', function () { renderCodes(); $('codesOverlay').classList.remove('hidden'); });
    on('cChipCodes', function () { renderCodes(); $('codesOverlay').classList.remove('hidden'); });
    on('codesScan', function () { scanCodes(); toast('Scanning for codes…'); });
    on('btnView', function () { setView(S.view === 'car' ? 'ring' : 'car'); });
    on('btnTheme', function () {
      var order = ['dark', 'light', 'auto'];
      S.theme = order[(order.indexOf(S.theme) + 1) % order.length];
      save('md.settings', S);
      applyTheme(true);
    });
    on('btnReplay', function () { if (window.Car3D) window.Car3D.replay(); });
    on('btnDogDemo', function () { demo.script = Date.now(); $('btnDogDemo').textContent = 'DOG DEMO…'; });
    on('tripReset', function () { trip = { km: 0, sec: 0, top: 0 }; save('md.trip', trip); toast('Trip A reset'); });
    on('alertDismiss', function () { if (shownAlertId) dismissed[shownAlertId] = Date.now() + 5 * 60 * 1000; renderAlert(); });
    on('oilResetBtn', function () { S.oilLeft = parseInt($('setOilInterval').value, 10) || S.oilInterval; save('md.settings', S); toast('Oil change counter reset'); });
    on('levelBtn', function () {
      S.level = { roll: motion.rawRoll, pitch: motion.rawPitch, set: true };
      save('md.settings', S);
      toast('Level set. Roll and pitch now read 0° here.');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
      b.addEventListener('click', function () { $(b.getAttribute('data-close')).classList.add('hidden'); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-media]'), function (b) {
      b.addEventListener('click', function () { if (A) A.mediaKey(b.getAttribute('data-media')); else toast('Music controls work inside the app.'); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-app]'), function (b) {
      b.addEventListener('click', function () {
        var pkg = b.getAttribute('data-app');
        if (!A || !A.openApp(pkg)) toast('That app is not installed on this device.');
      });
    });
  }

  // ------------------------------------------------------------------ start
  var started = false;
  function init() {
    if (started) return;
    started = true;
    buildPods();
    buildRing();
    buildCompact();
    applyBrand();
    applyTheme(true);
    wire();
    setView(S.view);
    fit();
    renderCodes();
    startConnection();
    requestAnimationFrame(loop);
    if (!A) toast('Preview mode: showing demo data.');
    else if (S.conn === 'demo' && !load('md.welcomed', false)) {
      save('md.welcomed', true);
      setTimeout(function () { toast('Showing demo data. Tap the status chip (top left) to connect your vLinker.', 7000); }, 800);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  // Exposed for testing.
  window.__md = { live: live, S: S, codes: codes, get supported() { return supported; }, render: render, checkAlerts: checkAlerts, onSpeed: onSpeed, get brake() { return brake; } };
})();
