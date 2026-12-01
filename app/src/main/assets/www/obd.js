/* OBD-II decoding — pure functions, no DOM. Read-only: nothing here ever asks the car to change anything. */
(function (root) {
  'use strict';

  // Standard Mode 01 PIDs the dashboard knows how to show.
  var PIDS = {
    '04': { key: 'load', name: 'Engine load', unit: '%', decode: function (b) { return b[0] * 100 / 255; } },
    '05': { key: 'coolant', name: 'Coolant temp', unit: '°C', decode: function (b) { return b[0] - 40; } },
    '0B': { key: 'map', name: 'Intake pressure', unit: 'kPa', decode: function (b) { return b[0]; } },
    '0C': { key: 'rpm', name: 'Engine speed', unit: 'rpm', decode: function (b) { return (b[0] * 256 + b[1]) / 4; } },
    '0D': { key: 'speed', name: 'Vehicle speed', unit: 'km/h', decode: function (b) { return b[0]; } },
    '0F': { key: 'iat', name: 'Intake air temp', unit: '°C', decode: function (b) { return b[0] - 40; } },
    '10': { key: 'maf', name: 'Air flow (MAF)', unit: 'g/s', decode: function (b) { return (b[0] * 256 + b[1]) / 100; } },
    '11': { key: 'throttle', name: 'Throttle position', unit: '%', decode: function (b) { return b[0] * 100 / 255; } },
    '01': { key: 'monitor', name: 'Check-engine light status', unit: '', decode: function (b) { return b[0]; } },
    '1F': { key: 'runtime', name: 'Run time since start', unit: 's', decode: function (b) { return b[0] * 256 + b[1]; } },
    '23': { key: 'rail', name: 'Fuel rail pressure', unit: 'bar', decode: function (b) { return (b[0] * 256 + b[1]) * 10 / 100; } },
    '21': { key: 'distMil', name: 'Distance with check-engine light on', unit: 'km', decode: function (b) { return b[0] * 256 + b[1]; } },
    '2F': { key: 'fuel', name: 'Fuel level', unit: '%', decode: function (b) { return b[0] * 100 / 255; } },
    '30': { key: 'warmups', name: 'Warm-ups since codes cleared', unit: '', decode: function (b) { return b[0]; } },
    '31': { key: 'distClear', name: 'Distance since codes cleared', unit: 'km', decode: function (b) { return b[0] * 256 + b[1]; } },
    '33': { key: 'baro', name: 'Barometric pressure', unit: 'kPa', decode: function (b) { return b[0]; } },
    '42': { key: 'volt', name: 'Module voltage', unit: 'V', decode: function (b) { return (b[0] * 256 + b[1]) / 1000; } },
    '45': { key: 'throttleRel', name: 'Relative throttle position', unit: '%', decode: function (b) { return b[0] * 100 / 255; } },
    '46': { key: 'ambient', name: 'Outside air temp', unit: '°C', decode: function (b) { return b[0] - 40; } },
    '49': { key: 'pedal', name: 'Accelerator pedal', unit: '%', decode: function (b) { return b[0] * 100 / 255; } },
    '5C': { key: 'oil', name: 'Engine oil temp', unit: '°C', decode: function (b) { return b[0] - 40; } }
  };

  function clean(resp) {
    return String(resp || '').toUpperCase().replace(/SEARCHING\.\.\./g, '').replace(/BUS INIT:?\s*(OK|\.\.\.)?/g, '');
  }

  function isNoData(resp) {
    var r = clean(resp);
    return /NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS ERROR|STOPPED|ERROR|\?|TIMEOUT|BLOCKED/.test(r) && !/41[0-9A-F]{2}/.test(r.replace(/\s/g, ''));
  }

  /** Data bytes that follow "41 PID" in a Mode 01 reply (first ECU that answered). */
  function mode01Bytes(resp, pid) {
    var lines = clean(resp).split(/[\r\n]+/);
    for (var i = 0; i < lines.length; i++) {
      var hex = lines[i].replace(/[^0-9A-F]/g, '');
      var at = hex.indexOf('41' + pid);
      if (at === -1) continue;
      var data = hex.substr(at + 4);
      var bytes = [];
      for (var j = 0; j + 1 < data.length; j += 2) bytes.push(parseInt(data.substr(j, 2), 16));
      if (bytes.length) return bytes;
    }
    return null;
  }

  /** Decode a Mode 01 reply into {key, value} or null. */
  function decode(cmd, resp) {
    var c = String(cmd).replace(/\s/g, '').toUpperCase();
    if (c === 'ATRV') {
      var m = clean(resp).match(/(\d+(?:\.\d+)?)\s*V/);
      return m ? { key: 'volt', value: parseFloat(m[1]) } : null;
    }
    if (c.length !== 4 || c.substr(0, 2) !== '01') return null;
    var pid = c.substr(2, 2);
    var def = PIDS[pid];
    if (!def) return null;
    var b = mode01Bytes(resp, pid);
    if (!b) return null;
    var v = def.decode(b);
    if (typeof v !== 'number' || isNaN(v)) return null;
    return { key: def.key, value: v };
  }

  /** Supported-PID bitmap from 0100 / 0120 / 0140 / 0160 replies -> list of PID hex strings. */
  function supportedFrom(cmd, resp) {
    var base = parseInt(String(cmd).substr(2, 2), 16);
    var b = mode01Bytes(resp, String(cmd).substr(2, 2).toUpperCase());
    var out = [];
    if (!b || b.length < 4) return out;
    for (var i = 0; i < 32; i++) {
      var byte = b[Math.floor(i / 8)];
      if (byte & (0x80 >> (i % 8))) {
        var pid = (base + i + 1).toString(16).toUpperCase();
        if (pid.length < 2) pid = '0' + pid;
        out.push(pid);
      }
    }
    return out;
  }

  /**
   * Trouble codes from a Mode 03 / 07 / 0A reply.
   * isCan: true for CAN cars (ATDPN 6-9), where each answer starts with a "number of codes" byte.
   */
  function parseDtcs(resp, service, isCan) {
    var head = service === '07' ? '47' : (service === '0A' ? '4A' : '43');
    if (isCan === undefined) isCan = true;
    var lines = clean(resp).split(/[\r\n]+/);
    var answers = [];
    var cur = null;
    for (var i = 0; i < lines.length; i++) {
      var compact = lines[i].replace(/\s/g, '');
      if (!compact) continue;
      if (/^[0-9A-F]{3}$/.test(compact)) { cur = null; continue; }      // multi-frame length line, e.g. "00A"
      var m = compact.match(/^([0-9A-F]):([0-9A-F]*)$/);                // multi-frame piece "0:" "1:" ...
      if (m) {
        if (m[1] === '0' || !cur) { cur = { hex: '' }; answers.push(cur); }
        cur.hex += m[2];
        continue;
      }
      cur = null;
      answers.push({ hex: compact.replace(/[^0-9A-F]/g, '') });
    }
    var codes = [];
    for (var a = 0; a < answers.length; a++) {
      var hex = answers[a].hex;
      var at = hex.indexOf(head);
      while (at !== -1 && at % 2 === 1) at = hex.indexOf(head, at + 1);
      if (at === -1) continue;
      var data = hex.substr(at + 2);
      var bytes = [];
      for (var j = 0; j + 1 < data.length; j += 2) bytes.push(parseInt(data.substr(j, 2), 16));
      var start = 0;
      var limit = Infinity;
      if (isCan && bytes.length % 2 === 1) { limit = bytes[0]; start = 1; }
      else if (isCan && bytes.length > 0 && bytes[0] * 2 + 1 <= bytes.length) { limit = bytes[0]; start = 1; }
      var found = 0;
      for (var k = start; k + 1 < bytes.length && found < limit; k += 2) {
        var code = dtcString(bytes[k], bytes[k + 1]);
        if (!code) continue;
        found++;
        if (codes.indexOf(code) === -1) codes.push(code);
      }
    }
    return codes;
  }

  function dtcString(a, b) {
    if (a === 0 && b === 0) return null;
    var letter = 'PCBU'.charAt((a & 0xC0) >> 6);
    var d1 = (a & 0x30) >> 4;
    var hx = function (n) { return n.toString(16).toUpperCase(); };
    return letter + d1 + hx(a & 0x0F) + hx((b & 0xF0) >> 4) + hx(b & 0x0F);
  }

  /** VIN from a 0902 reply. */
  function parseVin(resp) {
    var lines = clean(resp).split(/[\r\n]+/);
    var hex = '';
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (/^[0-9A-F]{3}$/.test(l.replace(/\s/g, ''))) continue;
      hex += l.replace(/^[0-9A-F]:\s*/, '').replace(/[^0-9A-F]/g, '');
    }
    var at = hex.indexOf('4902');
    if (at === -1) return '';
    hex = hex.substr(at + 4);
    var s = '';
    for (var j = 0; j + 1 < hex.length; j += 2) {
      var ch = parseInt(hex.substr(j, 2), 16);
      if (ch >= 48 && ch <= 90) s += String.fromCharCode(ch);
    }
    return s.length > 17 ? s.substr(s.length - 17) : s;
  }

  // Plain-English meanings for common codes (generic + common on common-rail diesels).
  var DTC_TEXT = {
    P0087: 'Fuel rail pressure too low', P0088: 'Fuel rail pressure too high', P0089: 'Fuel pressure regulator performance',
    P0093: 'Fuel system leak detected', P0100: 'Air flow (MAF) sensor circuit', P0101: 'Air flow (MAF) sensor range/performance',
    P0102: 'Air flow (MAF) sensor signal low', P0103: 'Air flow (MAF) sensor signal high', P0105: 'Intake pressure (MAP) sensor circuit',
    P0106: 'Intake pressure (MAP) sensor range/performance', P0107: 'Intake pressure (MAP) sensor signal low', P0108: 'Intake pressure (MAP) sensor signal high',
    P0112: 'Intake air temp sensor signal low', P0113: 'Intake air temp sensor signal high', P0115: 'Coolant temp sensor circuit',
    P0116: 'Coolant temp sensor range/performance', P0117: 'Coolant temp sensor signal low', P0118: 'Coolant temp sensor signal high',
    P0128: 'Engine not reaching normal temperature (thermostat)', P0180: 'Fuel temp sensor circuit', P0182: 'Fuel temp sensor signal low',
    P0190: 'Fuel rail pressure sensor circuit', P0191: 'Fuel rail pressure sensor range/performance', P0192: 'Fuel rail pressure sensor signal low',
    P0193: 'Fuel rail pressure sensor signal high', P0200: 'Injector circuit', P0201: 'Injector 1 circuit', P0202: 'Injector 2 circuit',
    P0203: 'Injector 3 circuit', P0204: 'Injector 4 circuit', P0234: 'Turbo overboost', P0235: 'Boost pressure sensor circuit',
    P0236: 'Boost pressure sensor range/performance', P0237: 'Boost pressure sensor signal low', P0238: 'Boost pressure sensor signal high',
    P0299: 'Turbo underboost (low boost)', P0335: 'Crankshaft position sensor circuit', P0336: 'Crankshaft position sensor range/performance',
    P0340: 'Camshaft position sensor circuit', P0380: 'Glow plug circuit', P0381: 'Glow plug indicator circuit', P0400: 'EGR flow problem',
    P0401: 'EGR flow too low', P0402: 'EGR flow too high', P0403: 'EGR control circuit', P0404: 'EGR range/performance',
    P0405: 'EGR position sensor signal low', P0406: 'EGR position sensor signal high', P0420: 'Catalyst efficiency below threshold',
    P0500: 'Vehicle speed sensor', P0560: 'System voltage problem', P0562: 'System voltage low', P0563: 'System voltage high',
    P0600: 'ECU communication problem', P0601: 'ECU memory checksum error', P0606: 'ECU processor fault', P0627: 'Fuel pump control circuit',
    P0700: 'Transmission control system fault (check transmission codes)', P0705: 'Gear selector (range) sensor circuit',
    P0715: 'Transmission input speed sensor', P0720: 'Transmission output speed sensor', P0741: 'Torque converter clutch stuck off',
    P2002: 'Particulate filter efficiency below threshold', P2146: 'Injector power supply group A', P2147: 'Injector power supply low',
    P2148: 'Injector power supply high', P2228: 'Barometric pressure sensor signal low', P2229: 'Barometric pressure sensor signal high',
    P2263: 'Turbo boost system performance', P2413: 'EGR system performance', U0001: 'CAN communication bus problem',
    U0073: 'Control module communication bus off', U0100: 'Lost communication with engine ECU', U0101: 'Lost communication with transmission ECU',
    U0121: 'Lost communication with ABS module', U0155: 'Lost communication with instrument cluster'
  };

  function dtcMeaning(code) {
    if (DTC_TEXT[code]) return DTC_TEXT[code];
    var sys = { P: 'Engine / transmission', C: 'Chassis (brakes, steering, suspension)', B: 'Body (airbags, lights, comfort)', U: 'Network communication' }[code.charAt(0)] || 'Vehicle';
    var kind = code.charAt(1) === '0' ? 'generic code' : 'manufacturer-specific code';
    return sys + ' — ' + kind + '. Look it up or ask your mechanic.';
  }

  function dtcSeverity(code) {
    if (/^P0(087|088|093|116|117|118|128|234|299|335|340|562|563|601|606)$/.test(code)) return 'check soon';
    if (/^P0(1|2|3|4)/.test(code)) return 'check soon';
    return 'info';
  }

  var api = {
    PIDS: PIDS, decode: decode, supportedFrom: supportedFrom, parseDtcs: parseDtcs, parseVin: parseVin,
    dtcMeaning: dtcMeaning, dtcSeverity: dtcSeverity, isNoData: isNoData
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OBD = api;
})(typeof window !== 'undefined' ? window : this);
