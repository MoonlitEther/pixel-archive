/* PIXEL ARCHIVE v1.23 — play-threads: DOS · PSP player.
   Runs as its own top-level page so coi-serviceworker can hand it COOP/COEP and
   SharedArrayBuffer becomes available: dosbox_pure and ppsspp are thread-only
   cores and cannot start inside the normal home page (GitHub Pages sends no
   headers). The rom never leaves the browser; 06 PLAY passes it over through
   the shared IndexedDB database of this origin.

   v1.21 — one television, two pages:
   1) The page wears the home room photograph, the Trinitron glass rect, its
      curvature, the scanline sheet, the glass reflection, the Korean bar and the
      portrait touch pad — the same PHOTO coordinates as crt-play-v121.js, so a
      rom handed over from 06 PLAY looks like it started in the set that was
      already on screen. The drawn green monitor (.pt-case) is gone.
   2) DOS zips are inspected and normalised before DOSBox Pure sees them. Two
      things used to send the core to a bare `Z:\>` prompt instead of the game:
      a Windows DOSBox pack's `DosBox/autoexec.conf` (DOSBox Pure reads a .conf
      inside the content as its own config, and "PLAY_HAN" is not one), and a
      zip whose first entry is not an executable. The fix is what the core
      documents: drop the launcher folder and stray conf, unpack a single
      wrapper folder, keep names DOS can read, and lead with a file that starts
      the game — the core runs that instead of showing its menu.
   3) v1.23 — the first entry is `DOSBOX.CONF`, not `DOSBOX.BAT`. Handing the
      core a .bat makes it take its "game drive" path, and that path kills the
      wasm core on some protected-mode (DOS/4GW) games: 《어쩐지 좋은일이 생길
      것 같은 저녁》 died there with "Failed to start game" while the very same
      files ran fine from a plain drive. The .conf content mounts the archive as
      a normal drive (`mount c /`) and runs the game from `[autoexec]`, which is
      the path that works. The .bat route stays as a one-time automatic fallback
      when the core reports a start error, and such an error now stops the boot
      spinner instead of spinning forever.
*/
(function () {
  'use strict';

  var CDN = 'https://cdn.emulatorjs.org/stable/data/';
  var ACCENT = '#d0f58b';
  var DB_NAME = 'pixel-archive-play';
  var V = 3;
  var HAS_DECOMP = (typeof DecompressionStream === 'function');
  var SYS = {
    dos: { id: 'dos', core: 'dosbox_pure', ko: '도스', en: 'MS-DOS', threads: true,
           exts: ['zip', 'dosz', 'conf', 'exe', 'com', 'bat'], hint: '.zip(게임 폴더) · .exe · .com' },
    psp: { id: 'psp', core: 'ppsspp', ko: 'PSP', en: 'PLAYSTATION PORTABLE', threads: true,
           exts: ['iso', 'cso', 'pbp', 'elf', 'prx'], hint: '.iso · .cso · .pbp' }
  };
  var MAP = { B: 0, Y: 1, SELECT: 2, START: 3, UP: 4, DOWN: 5, LEFT: 6, RIGHT: 7, A: 8, X: 9, L: 10, R: 11, L2: 12, R2: 13, L3: 14, R3: 15 };

  /* the room photograph, measured exactly as 06 PLAY does (crt-play-v121.js) */
  var PHOTO = {
    room: {
      w: 1439, h: 810,
      scr:  [0.3822099, 0.2185185, 0.2640723, 0.3086420],
      body: [0.3360000, 0.1280000, 0.3660000, 0.4870000]
    },
    tall: {
      w: 1024, h: 1536,
      scr:  [0.2860000, 0.3345000, 0.4320000, 0.2180000],
      body: [0.2380000, 0.2850000, 0.5300000, 0.3400000]
    }
  };
  var TALL_Q = '(orientation: portrait) and (max-width: 900px)';

  var st = {
    sys: 'dos', rom: null, running: false, started: false, bootTimer: 0, osdTimer: 0,
    emu: null, db: null, paused: false, lib: [], padHidden: false, launchSeq: 0,
    src: null, dosMode: 'conf', altTried: false
  };

  function id(x) { return document.getElementById(x); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ext(n) { var m = /\.([a-z0-9]{1,5})$/i.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; }
  function base(n) { return String(n || 'game').replace(/\.[a-z0-9]{1,5}$/i, '') || 'game'; }
  function fmt(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function sysOf(k) { return SYS[k] || SYS.dos; }
  function sysFor(name) {
    var e = ext(name), k;
    for (k in SYS) if (SYS[k].exts.indexOf(e) >= 0) return k;
    return null;
  }

  /* ---------------- IndexedDB ---------------- */
  function openDb() {
    if (st.db) return Promise.resolve(st.db);
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, V);
      r.onupgradeneeded = function () {
        var db = r.result;
        ['roms', 'states', 'bios', 'handoff'].forEach(function (s) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        });
      };
      r.onsuccess = function () { st.db = r.result; res(st.db); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function dbGet(store, key) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var q = db.transaction(store, 'readonly').objectStore(store).get(key);
        q.onsuccess = function () { res(q.result || null); };
        q.onerror = function () { rej(q.error); };
      });
    });
  }
  function dbPut(store, rec) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(store, 'readwrite');
        t.objectStore(store).put(rec);
        t.oncomplete = function () { res(); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }
  function dbDel(store, key) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(store, 'readwrite');
        t.objectStore(store).delete(key);
        t.oncomplete = function () { res(); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }

  /* ---------------- tiny UI helpers ---------------- */
  function osd(text, sticky) {
    var el = id('pt-osd');
    if (!el) return;
    clearTimeout(st.osdTimer);
    if (!text) { el.classList.remove('show'); el.textContent = ''; return; }
    el.textContent = text;
    el.classList.add('show');
    if (!sticky) st.osdTimer = setTimeout(function () { el.classList.remove('show'); }, 5000);
  }
  function bootShow(h, t) {
    var b = id('pt-boot');
    b.hidden = false; b.classList.remove('fail');
    id('pt-boot-h').textContent = h || '롬 불러오는 중…';
    id('pt-boot-t').textContent = t || '';
    id('pt-boot-a').hidden = true;
  }
  function bootStep(t) { var b = id('pt-boot'); if (b && !b.hidden && !b.classList.contains('fail')) id('pt-boot-t').textContent = t || ''; }
  function bootFail(h, t) {
    clearTimeout(st.bootTimer);
    var b = id('pt-boot');
    b.hidden = false; b.classList.add('fail');
    id('pt-boot-h').textContent = h || '실행하지 못했습니다';
    id('pt-boot-t').textContent = t || '';
    id('pt-boot-a').hidden = false;
  }
  function bootHide() { var b = id('pt-boot'); if (b) { b.hidden = true; b.classList.remove('fail'); } }

  /* =====================================================================
     the room photograph on this page
     ===================================================================== */
  function photoUrl(tall) {
    var el = id('pt-probe');
    if (!el) return '';
    var bg = '';
    try {
      var cs = getComputedStyle(el);
      if (tall) bg = (cs.getPropertyValue('--portrait-room-image') || '').trim();
      else bg = cs.backgroundImage || '';
    } catch (e) { bg = ''; }
    return /^url\(/i.test(bg) ? bg : '';
  }

  function isTall() {
    try { return window.matchMedia(TALL_Q).matches; } catch (e) { return false; }
  }

  /* the same layout crt-play-v121.js runs in 06 PLAY fullscreen */
  function layout() {
    var screen = id('pt-screen'), main = id('pt-main'), box = id('pt-box');
    if (!screen || !main || !box) return;
    var tall = isTall();
    var P = tall ? PHOTO.tall : PHOTO.room;
    var sr = screen.getBoundingClientRect(), mr = main.getBoundingClientRect();
    if (!sr.width || !mr.width) return;
    var pad = tall ? 1.10 : 0.96;
    var barH = tall ? 38 : 52;
    var stageW = mr.width, stageH = Math.max(120, mr.height - barH);
    var ox = mr.left - sr.left, oy = mr.top - sr.top;
    var k = Math.min(stageW * pad / (P.w * P.body[2]), stageH * pad / (P.h * P.body[3]));
    var iw = P.w * k, ih = P.h * k;
    var x0 = ox + stageW / 2 - (P.body[0] + P.body[2] / 2) * iw;
    var y0 = oy + stageH / 2 - (P.body[1] + P.body[3] / 2) * ih;
    var url = photoUrl(tall);
    if (url) screen.style.backgroundImage = url;
    screen.style.backgroundColor = '#06080b';
    screen.style.backgroundSize = iw.toFixed(1) + 'px ' + ih.toFixed(1) + 'px';
    screen.style.backgroundPosition = x0.toFixed(1) + 'px ' + y0.toFixed(1) + 'px';
    screen.style.backgroundRepeat = 'no-repeat';

    var gx = x0 + P.scr[0] * iw, gy = y0 + P.scr[1] * ih;
    var gw = P.scr[2] * iw, gh = P.scr[3] * ih;
    var plate = [id('pt-tube'), id('pt-scan'), id('pt-glare')], q;
    for (q = 0; q < plate.length; q++) {
      if (!plate[q]) continue;
      plate[q].style.left = gx.toFixed(1) + 'px';
      plate[q].style.top = gy.toFixed(1) + 'px';
      plate[q].style.width = Math.round(gw) + 'px';
      plate[q].style.height = Math.round(gh) + 'px';
    }
    var bw = gw, bh = gw * 0.75;
    if (bh > gh) { bh = gh; bw = gh * 4 / 3; }
    box.style.left = (gx + (gw - bw) / 2).toFixed(1) + 'px';
    box.style.top = (gy + (gh - bh) / 2).toFixed(1) + 'px';
    box.style.width = Math.round(bw) + 'px';
    box.style.height = Math.round(bh) + 'px';
  }

  function layoutSoon() { requestAnimationFrame(function () { layout(); }); }

  /* =====================================================================
     zip tools — read a dos zip, normalise it, write it back (stored)
     ===================================================================== */
  var CRC = (function () {
    var t = new Uint32Array(256), c, n, k;
    for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function latin1Str(u8) {
    var s = '', i;
    for (i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return s;
  }
  function latin1Bytes(s) {
    var u = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255;
    return u;
  }
  function asciiOnly(s) { return /^[\x20-\x7e]*$/.test(s); }

  function decodeName(bytes, utf8Flag) {
    if (utf8Flag) {
      try { return new TextDecoder('utf-8').decode(bytes); } catch (e) {}
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) {}
    var k = ['euc-kr', 'windows-949', 'windows-1252'];
    for (var i = 0; i < k.length; i++) {
      try { return new TextDecoder(k[i]).decode(bytes); } catch (e2) {}
    }
    return latin1Str(bytes);
  }

  function inflateRaw(u8) {
    if (!HAS_DECOMP) return Promise.reject(new Error('no DecompressionStream'));
    var stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  function readZip(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf), i, eocd = -1;
    var min = Math.max(0, u8.length - 66000);
    for (i = u8.length - 22; i >= min; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('ZIP 형식이 아닙니다'));
    var count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
    if (cdOff === 0xffffffff || count === 0xffff) return Promise.reject(new Error('ZIP64'));
    var entries = [], p = cdOff;
    while (p + 46 <= u8.length && dv.getUint32(p, true) === 0x02014b50 && entries.length < 4000) {
      var flag = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
      var nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      var lho = dv.getUint32(p + 42, true);
      entries.push({
        name: decodeName(u8.subarray(p + 46, p + 46 + nl), !!(flag & 0x0800)),
        method: method, csize: csize, usize: usize, lho: lho
      });
      p += 46 + nl + el + cl;
    }
    if (!entries.length) return Promise.reject(new Error('빈 ZIP'));
    var total = 0;
    entries.forEach(function (e) { total += e.usize; });
    if (total > 320 * 1024 * 1024) return Promise.reject(new Error('너무 큰 압축'));

    return Promise.all(entries.map(function (e) {
      if (e.name.slice(-1) === '/') { e.data = new Uint8Array(0); return e; }
      var lp = e.lho;
      if (dv.getUint32(lp, true) !== 0x04034b50) throw new Error('잘못된 ZIP 헤더');
      var nl2 = dv.getUint16(lp + 26, true), el2 = dv.getUint16(lp + 28, true);
      var start = lp + 30 + nl2 + el2;
      var raw = u8.subarray(start, start + e.csize);
      if (e.method === 0) { e.data = raw; return e; }
      if (e.method === 8) return inflateRaw(raw).then(function (d) { e.data = d; return e; });
      throw new Error('지원하지 않는 압축 방식 (' + e.method + ')');
    }));
  }

  function buildZip(files) {
    var parts = [], central = [], offset = 0, enc = new TextEncoder();
    files.forEach(function (e) {
      var nm = enc.encode(e.name);
      var data = e.data || new Uint8Array(0);
      var crc = crc32(data);
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), nm, data);
      var cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
      cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
      cd.setUint16(28, nm.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), nm);
      offset += 30 + nm.length + data.length;
    });
    var cdSize = central.reduce(function (a, p) { return a + p.length; }, 0);
    var eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(8, files.length, true); eocd.setUint16(10, files.length, true);
    eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(eocd.buffer)]), { type: 'application/zip' });
  }

  /* multi-file picks: bundle into one zip the core can open */
  function zipFiles(files, name) {
    return Promise.all(files.map(function (f) {
      return f.arrayBuffer().then(function (b) { return { name: f.name, data: new Uint8Array(b) }; });
    })).then(function (entries) {
      var blob = buildZip(entries);
      return new File([blob], name, { type: 'application/zip' });
    });
  }

  /* ---------- normalise a DOS archive ----------
     Returns { files, changed, note }. Everything here is about what DOSBox Pure
     can actually mount: it reads a .conf inside the content as its own config,
     it shows its start menu (sometimes empty) when the archive does not lead
     with an executable, and DOS itself only sees 8.3 names. */
  function normalizeDos(entries, mode) {
    var changed = false, notes = [], list = [], i, e;

    for (i = 0; i < entries.length; i++) {
      e = entries[i];
      var n = e.name.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/');
      if (!n || n.slice(-1) === '/') { changed = true; continue; }         /* no dir entries */
      if (/(^|\/)\.\.?(\/|$)/.test(n)) { changed = true; continue; }
      if (/^(__MACOSX\/|\._)/i.test(n)) { changed = true; continue; }
      if (/\.(url|lnk|ico)$/i.test(n)) { changed = true; continue; }
      list.push({ name: n, data: e.data });
    }

    /* a Windows DOSBox pack keeps its launcher bits in DosBox/ — including the
       autoexec.conf that DOSBox Pure mistakes for its own config */
    var hint = '';
    for (i = 0; i < list.length; i++) {
      if (/^dosbox\//i.test(list[i].name)) {
        changed = true;
        if (/autoexec\.conf$/i.test(list[i].name)) hint = latin1Str(list[i].data);
      }
    }
    if (changed) list = list.filter(function (f) { return !/^dosbox\//i.test(f.name); });

    /* stray config leftovers: kept only when they look like a real ini */
    var kept = [];
    for (i = 0; i < list.length; i++) {
      var f = list[i];
      if (/\.conf$/i.test(f.name)) {
        var t = latin1Str(f.data);
        var ini = /\[[A-Za-z0-9 _-]+\]/.test(t);
        var launcher = /^(dosbox|autoexec)\.conf$/i.test(f.name) && f.name.indexOf('/') < 0;
        if (launcher && !ini) { changed = true; continue; }
      }
      kept.push(f);
    }
    list = kept;

    /* one wrapper folder (often a Korean folder name) around the whole game */
    var tops = {};
    list.forEach(function (f) { tops[f.name.split('/')[0]] = 1; });
    var keys = Object.keys(tops);
    if (keys.length === 1 && list.length) {
      var pre = keys[0] + '/';
      var wrapped = list.every(function (f) { return f.name.indexOf(pre) === 0; });
      if (wrapped) {
        list.forEach(function (f) { f.name = f.name.slice(pre.length); });
        changed = true;
        notes.push('폴더 한 겹 풀기');
      }
    }

    /* names DOS can read: non-ascii names get an ascii alias, and text files
       that point at them are rewritten when the bytes allow it */
    var alias = [], seq = 0;
    list.forEach(function (f) {
      if (asciiOnly(f.name)) return;
      var parts = f.name.split('/'), out = [];
      parts.forEach(function (p, idx) {
        if (asciiOnly(p)) { out.push(p); return; }
        seq += 1;
        if (idx === parts.length - 1) {
          var m = /\.([A-Za-z0-9]{1,5})$/.exec(p);
          out.push('F' + (seq < 10 ? '0' + seq : seq) + '.' + (m ? m[1].toUpperCase() : 'BIN'));
        } else {
          out.push('D' + (seq < 10 ? '0' + seq : seq));
        }
      });
      var nn = out.join('/');
      alias.push([f.name, nn]);
      f.name = nn;
      changed = true;
    });
    if (alias.length) notes.push('한글 파일명 ' + alias.length + '개 정리');

    if (alias.length) {
      var asciiPairs = alias.filter(function (p) { return asciiOnly(p[0]); });
      if (asciiPairs.length) {
        list.forEach(function (f) {
          if (!/\.(bat|cmd|ini|conf)$/i.test(f.name)) return;
          var s = latin1Str(f.data), did = false;
          asciiPairs.forEach(function (p) {
            var oldBase = p[0].split('/').pop(), newBase = p[1].split('/').pop();
            var re = new RegExp(oldBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            if (re.test(s)) { s = s.replace(re, newBase); did = true; }
          });
          if (did) f.data = latin1Bytes(s);
        });
      }
    }

    /* which file starts the game */
    var rootBats = [], rootExes = [], rootComs = [];
    list.forEach(function (f) {
      if (f.name.indexOf('/') >= 0) return;
      var x = ext(f.name);
      if (x === 'bat' || x === 'cmd') rootBats.push(f.name);
      else if (x === 'exe') rootExes.push(f.name);
      else if (x === 'com') rootComs.push(f.name);
    });

    function resolve(cmd) {
      var c = String(cmd || '').replace(/^["']|["']$/g, '').trim();
      if (!c) return '';
      var q = c.split(/\s+/)[0].replace(/\\/g, '/');
      var b = q.split('/').pop().toLowerCase();
      /* a launcher may start an extensionless command (e.g. `PLAY_HAN`, a .bat
         without the extension) — match that name first */
      for (var z = 0; z < list.length; z++) {
        if (list[z].name.toLowerCase().split('/').pop() === b) return list[z].name.replace(/\//g, '\\');
      }
      var cands = /\./.test(b) ? [b] : [b + '.bat', b + '.exe', b + '.com'];
      for (var a = 0; a < cands.length; a++) {
        for (var j = 0; j < list.length; j++) {
          if (list[j].name.toLowerCase().split('/').pop() === cands[a]) return list[j].name.replace(/\//g, '\\');
        }
      }
      return '';
    }

    var start = '';
    var lines = hint.split(/\r?\n/).map(function (s) { return s.trim(); })
      .filter(function (s) { return s && s.charAt(0) !== '@' && !/^rem\b/i.test(s); });
    if (lines.length) start = resolve(lines[0]);

    if (!start) {
      var pref = /^(play|start|game|run|go|launch|exec|boot)/i;
      var skip = /^(setup|install|config|sound|set|uninst|readme|dos4gw)/i;
      var bats = rootBats.slice().sort(function (a, b) {
        var pa = pref.test(a) ? 0 : 1, pb = pref.test(b) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        var sa = skip.test(a) ? 1 : 0, sb = skip.test(b) ? 1 : 0;
        if (sa !== sb) return sa - sb;
        return a.length - b.length;
      });
      if (bats.length) start = bats[0];
      else if (rootExes.length === 1) start = rootExes[0];
      else if (rootExes.length) {
        var good = rootExes.filter(function (n) { return !skip.test(n); });
        start = good[0] || rootExes[0];
      } else if (rootComs.length === 1) start = rootComs[0];
    }

    /* DOSBOX.CONF — the content file of the archive, and the first entry.
       With a .bat here the core mounts the archive through its own game-drive
       path; that path aborts the wasm core on protected-mode games (DOS/4GW),
       which is why a .conf that mounts the archive as a plain drive and runs
       the game from [autoexec] is used instead. v1.23 keeps the .bat only as
       the one-shot fallback (mode 'bat') for a core that refuses the conf. */
    var want = mode === 'bat' ? 'dosbox.bat' : 'dosbox.conf';
    var idx = -1;
    for (i = 0; i < list.length; i++) {
      if (list[i].name.indexOf('/') < 0 && list[i].name.toLowerCase() === want) { idx = i; break; }
    }
    var files = list;

    if (start) {
      var body, conf = want === 'dosbox.conf';
      body = conf
        ? '[autoexec]\r\n@echo off\r\nmount c /\r\nc:\r\ncd \\\r\ncls\r\n' + start + '\r\n'
        : '@echo off\r\ncd \\\r\n' + start + '\r\n';
      var bytes = new TextEncoder().encode(body);
      if (idx >= 0) {
        var same = latin1Str(list[idx].data) === body;
        if (idx > 0) { files = [list.splice(idx, 1)[0]].concat(list); }
        if (!same) { files[0].data = bytes; changed = true; }
        if (idx > 0) changed = true;
      } else {
        files = [{ name: conf ? 'DOSBOX.CONF' : 'DOSBOX.BAT', data: bytes }].concat(list);
        changed = true;
      }
      notes.push('시작 파일 ' + start);
    } else {
      for (i = 0; i < list.length; i++) if (list[i].name.toLowerCase() === want) { idx = i; break; }
      if (idx > 0) {
        var mv = list.splice(idx, 1)[0];
        files = [mv].concat(list);
        changed = true;
      }
    }

    if (!files.length) return { files: [], changed: false, note: '' };
    return { files: files, changed: changed, note: notes.join(' · ') };
  }

  function prepDos(rom, mode) {
    if (!rom || rom.sys !== 'dos') return Promise.resolve(rom);
    if (!HAS_DECOMP) return Promise.resolve(rom);
    if ((rom.size || 0) > 300 * 1024 * 1024) return Promise.resolve(rom);
    var single = !/\.(zip|dosz)$/i.test(rom.name || '');
    if (single && !/\.(exe|com|bat)$/i.test(rom.name || '')) return Promise.resolve(rom);
    bootStep('도스 롬 살피는 중…');
    /* a loose .exe/.com gets the same treatment: it is packed with the same
       start-up file, so it also boots from a plain drive (v1.23) */
    var load = single
      ? rom.blob.arrayBuffer().then(function (b) { return [{ name: rom.name, data: new Uint8Array(b) }]; })
      : rom.blob.arrayBuffer().then(readZip);
    return load.then(function (entries) {
      var res = normalizeDos(entries, mode);
      if (!res.changed || !res.files.length) return rom;
      var blob = buildZip(res.files);
      var nm = single ? base(rom.name) + '.zip' : rom.name;
      var f = new File([blob], nm, { type: 'application/zip' });
      bootStep(res.note ? '도스 롬 정리 · ' + res.note : '도스 롬 정리 완료');
      return { sys: rom.sys, name: rom.name, blob: f, size: f.size };
    }).catch(function () { return rom; });
  }

  /* ---------------- emulator ---------------- */
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.crossOrigin = 'anonymous';
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('스크립트를 받지 못했습니다: ' + src)); };
      document.body.appendChild(s);
    });
  }

  function launch(rom, alt) {
    if (!rom) return;
    closeQuick(true);
    var sy = sysOf(rom.sys);
    st.rom = rom; st.sys = sy.id;
    st.running = false; st.started = false; st.paused = false;
    /* the rom as the user gave it stays here: a retry must start from it again,
       not from the archive this page already rewrote */
    st.src = (alt && st.src) ? st.src : { sys: rom.sys, name: rom.name, blob: rom.blob, size: rom.size };
    st.dosMode = alt ? 'bat' : 'conf';
    st.altTried = !!alt;
    id('pt-sys').value = sy.id;
    id('pt-idle').hidden = true;
    id('pt-stage').hidden = false;
    renderCtrl();
    layoutSoon();

    var game = id('pt-game');
    game.innerHTML = '';
    bootShow('롬 불러오는 중…', rom.name + ' · ' + sy.ko + ' / ' + sy.core);

    var seq = ++st.launchSeq;
    var fileName = rom.name || 'game';

    bootStep(window.crossOriginIsolated ? '에뮬레이터 코어 로딩 중… (스레드 사용 가능)' : '에뮬레이터 코어 로딩 중…');
    prepDos(st.src, st.dosMode).then(function (ready) {
      if (seq !== st.launchSeq) return;
      startEmu(ready, fileName, sy, seq);
    });
  }

  function startEmu(rom, fileName, sy, seq) {
    st.rom = rom;
    st.running = true;

    window.EJS_player = '#pt-game';
    window.EJS_core = sy.core;
    window.EJS_gameUrl = new File([rom.blob], fileName);
    window.EJS_gameName = fileName;
    window.EJS_pathtodata = CDN;
    window.EJS_startOnLoaded = true;
    window.EJS_threads = !!(sy.threads && window.crossOriginIsolated);
    window.EJS_color = ACCENT;
    window.EJS_volume = 0.6;
    window.EJS_defaultOptions = { 'virtual-gamepad': 'disabled' };
    window.EJS_onGameStart = function () { onStarted(); };
    window.EJS_onSaveState = function () {};
    window.EJS_emulator = null;

    clearTimeout(st.bootTimer);
    st.bootTimer = setTimeout(function () {
      if (!st.started && st.running) {
        bootFail('게임 화면이 뜨지 않았습니다',
          '코어 로딩이 70초를 넘었습니다. 네트워크가 느리거나 이 기기에서 코어가 실행되지 않을 수 있습니다.');
      }
    }, 70000);

    loadScript(CDN + 'loader.js').then(function () {
      watchCanvas(0);
      watchEmuError(seq);
    }).catch(function (e) {
      bootFail('에뮬레이터를 불러오지 못했습니다', (e && e.message) || '네트워크를 확인해 주세요');
    });
  }

  /* the core writes its own failure into .ejs_error_text and leaves the page
     as it is — without this the spinner under the television keeps turning
     forever and never says why (v1.23) */
  function watchEmuError(seq) {
    if (seq !== st.launchSeq || st.started || !st.running) return;
    var el = document.querySelector('#pt-game .ejs_error_text');
    var txt = el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (txt) { onEmuError(txt); return; }
    setTimeout(function () { watchEmuError(seq); }, 350);
  }

  function onEmuError(txt) {
    if (st.started) return;
    clearTimeout(st.bootTimer);
    var dos = st.rom && st.rom.sys === 'dos';
    if (dos && !st.altTried && st.src) {
      /* DOSBox Pure gave up on the archive as it was opened; try the other way
         of starting it once before telling the player it failed */
      osd('이 방식으로는 실행되지 않아 한 번 더 시도합니다…', true);
      setTimeout(function () { launch(st.src, true); }, 150);
      return;
    }
    st.running = false;
    bootFail('이 게임을 실행하지 못했습니다',
      '에뮬레이터가 게임을 시작하지 못했습니다 (' + txt + '). 다른 zip으로 시도해 보시고, 계속되면 알려 주세요.');
  }

  function watchCanvas(n) {
    var c = document.querySelector('#pt-game canvas');
    if (c && c.width > 0 && !st.started) { onStarted(); return; }
    if (n > 400) return;
    setTimeout(function () { watchCanvas(n + 1); }, 250);
  }

  function onStarted() {
    if (st.started) return;
    st.started = true;
    clearTimeout(st.bootTimer);
    st.emu = window.EJS_emulator || null;
    try { if (st.emu) st.emu.toggleVirtualGamepad(false); } catch (e) {}
    setTimeout(bootHide, 220);
    osd('실행 중 · ' + (st.rom ? st.rom.name : 'ROM') + ' · [메뉴]에서 세이브와 설정', false);
    id('pt-idle').hidden = true;
    id('pt-stage').hidden = false;
    renderCtrl();
    layoutSoon();
  }

  function startWith(files) {
    if (!files || !files.length) return;
    if (files.length === 1) {
      var f = files[0];
      var sid = sysFor(f.name) || st.sys;
      st.sys = sid;
      launch({ sys: sid, name: f.name, blob: f, size: f.size });
      return;
    }
    var name = base(files[0].name) + '.zip';
    bootShow('파일 묶는 중…', files.length + '개 파일을 하나로 묶습니다');
    zipFiles(files, name).then(function (zip) {
      launch({ sys: st.sys, name: name, blob: zip, size: zip.size });
    }).catch(function () {
      launch({ sys: st.sys, name: files[0].name, blob: files[0], size: files[0].size });
    });
  }

  function eject() {
    st.launchSeq += 1;
    st.running = false; st.started = false;
    st.src = null; st.altTried = false;
    clearTimeout(st.bootTimer);
    bootHide(); closeQuick(true);
    try { if (st.emu && st.emu.destroy) st.emu.destroy(); } catch (e) {}
    st.emu = null;
    id('pt-game').innerHTML = '';
    id('pt-stage').hidden = true;
    id('pt-idle').hidden = false;
    osd('');
    renderCtrl();
    refreshLib();
  }

  /* ---------------- handoff from 06 PLAY ---------------- */
  function takeHandoff() {
    return dbGet('handoff', 'handoff').then(function (rec) {
      if (!rec || !rec.blob) return null;
      return dbDel('handoff', 'handoff').then(function () { return rec; });
    }).catch(function () { return null; });
  }

  /* ---------------- recent roms ----------------
     The 06 PLAY shelf and this player share one IndexedDB store ('roms'), so only
     the two thread systems show up here. */
  function renderLib() {
    var box = id('pt-lib');
    if (!box) return;
    var mine = st.lib.filter(function (r) { return r.sys === 'dos' || r.sys === 'psp'; });
    if (!mine.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="pt-note">최근에 연 롬</div>' + mine.slice(0, 4).map(function (r) {
      return '<div class="pt-librow"><button type="button" class="pt-btn" data-lib="' + esc(r.id) + '">▶ ' + esc(r.name) +
        '</button><span class="pt-note">' + esc(sysOf(r.sys).ko) + '</span></div>';
    }).join('');
  }
  function refreshLib() {
    return openDb().then(function (db) {
      return new Promise(function (res) {
        var q = db.transaction('roms', 'readonly').objectStore('roms').getAll();
        q.onsuccess = function () {
          st.lib = (q.result || [])
            .filter(function (r) { return r && SYS[r.sys]; })
            .sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
          renderLib(); res();
        };
        q.onerror = function () { res(); };
      });
    }).catch(function () {});
  }
  function remember(rom) {
    if (!rom || !rom.blob) return;
    if (rom.size > 96 * 1024 * 1024) return;
    dbPut('roms', { id: 'r' + Date.now().toString(36), name: rom.name, sys: rom.sys, size: rom.size, added: Date.now(), blob: rom.blob })
      .then(refreshLib).catch(function () {});
  }

  /* ---------------- input ---------------- */
  function key(b, on) {
    var e = st.emu;
    if (!e || !e.gameManager) return;
    var i = MAP[b];
    if (i == null) return;
    try { e.gameManager.simulateInput(0, i, on ? 1 : 0); } catch (err) {}
  }
  function bindPad() {
    var pad = id('pt-pad');
    var held = {}, downAt = {};
    function press(b, on) {
      if (held[b] === on) return;
      held[b] = on;
      pad.querySelectorAll('[data-btn="' + b + '"]').forEach(function (el) { el.setAttribute('data-on', on ? '1' : '0'); });
      if (on) { downAt[b] = performance.now(); key(b, 1); }
      else {
        var left = 110 - (performance.now() - (downAt[b] || 0));
        if (left > 0) setTimeout(function () { key(b, 0); }, left); else key(b, 0);
      }
    }
    pad.addEventListener('pointerdown', function (ev) {
      var el = ev.target.closest('[data-btn]'); if (!el) return;
      ev.preventDefault();
      try { el.setPointerCapture(ev.pointerId); } catch (e) {}
      press(el.getAttribute('data-btn'), true);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
      pad.addEventListener(t, function (ev) {
        var el = ev.target.closest('[data-btn]'); if (!el) return;
        press(el.getAttribute('data-btn'), false);
      });
    });
    pad.addEventListener('pointerleave', function (ev) {
      var el = ev.target.closest('[data-btn]'); if (el) press(el.getAttribute('data-btn'), false);
    }, true);
    pad.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  }

  /* portrait: the pad lives under the set (crt-play-v121.css decides), landscape:
     hidden unless the screen is touched */
  function setPad(hidden) {
    st.padHidden = !!hidden;
    var pad = id('pt-pad');
    if (pad) pad.hidden = !!hidden;
    layoutSoon();
  }
  function syncPad() { setPad(st.padHidden); }

  /* ---------------- fullscreen ---------------- */
  function fullEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
  function toggleFull() {
    if (fullEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    var el = id('pt-screen');
    var r = el.requestFullscreen || el.webkitRequestFullscreen;
    if (r) { try { r.call(el); } catch (e) {} }
    syncFull();
  }
  function syncFull() {
    var on = !!fullEl();
    var ex = id('pt-exit'), fu = id('pt-full');
    if (ex) ex.hidden = !on;
    if (fu) fu.hidden = on;
    layoutSoon();
  }

  function renderCtrl() {
    var running = st.running && !st.started ? false : st.running;
    var me = id('pt-menu');
    if (me) me.hidden = !running;
  }

  /* ---------------- quick menu ---------------- */
  function openQuick() {
    if (!st.running) return;
    id('pt-quick').hidden = false;
    if (!st.paused) { st.paused = true; try { st.emu && st.emu.pause(); } catch (e) {} }
  }
  function closeQuick(silent) {
    id('pt-quick').hidden = true;
    document.body.classList.remove('pt-adv');
    if (!silent && st.paused) { st.paused = false; try { st.emu && st.emu.play(); } catch (e) {} }
  }
  function quickAction(q) {
    if (q === 'resume') { closeQuick(); return; }
    if (q === 'restart') { try { st.emu.gameManager.restart(); } catch (e) {} closeQuick(); return; }
    if (q === 'save') { saveState(); closeQuick(); return; }
    if (q === 'load') { loadState(); closeQuick(); return; }
    if (q === 'pad') { setPad(!st.padHidden); closeQuick(); return; }
    if (q === 'eject') { closeQuick(true); pick(); return; }
    if (q === 'adv') {
      closeQuick(true);
      document.body.classList.add('pt-adv');
      try { st.emu.menu.open(true); } catch (e) {}
      osd('고급 설정 · 원본 메뉴를 열었습니다', false);
      return;
    }
  }
  function stateKey() { return 'st:' + (st.rom ? (st.rom.name + '|' + sysOf(st.rom.sys).core) : 'rom'); }
  function saveState() {
    var data = null;
    try { data = st.emu.gameManager.getState(); } catch (e) {}
    if (!data || !data.length) { osd('세이브를 만들지 못했습니다', false); return; }
    dbPut('states', { id: stateKey(), name: (st.rom && st.rom.name) || 'game', added: Date.now(), data: data })
      .then(function () { osd('세이브 저장됨 · [메뉴] → [세이브 불러오기]', true); })
      .catch(function () { osd('세이브를 저장하지 못했습니다', false); });
  }
  function loadState() {
    dbGet('states', stateKey()).then(function (rec) {
      if (!rec) { osd('저장된 세이브가 없습니다', false); return; }
      try { st.emu.gameManager.loadState(new Uint8Array(rec.data)); osd('세이브를 불러왔습니다', false); }
      catch (e) { osd('세이브를 불러오지 못했습니다', false); }
    }).catch(function () { osd('세이브를 불러오지 못했습니다', false); });
  }

  /* ---------------- file picking ---------------- */
  function pick() { id('pt-file').click(); }

  /* ---------------- wiring ---------------- */
  function bind() {
    id('pt-pick').addEventListener('click', function (e) { e.stopPropagation(); pick(); });
    id('pt-idle-pick').addEventListener('click', function (e) { e.stopPropagation(); pick(); });
    id('pt-file').addEventListener('change', function () {
      var fs = this.files ? Array.prototype.slice.call(this.files) : [];
      this.value = '';
      startWith(fs);
    });
    id('pt-sys').addEventListener('change', function () {
      st.sys = SYS[this.value] ? this.value : 'dos';
      try { localStorage.setItem('pt.system', st.sys); } catch (e) {}
    });
    id('pt-menu').addEventListener('click', function (e) { e.stopPropagation(); openQuick(); });
    id('pt-pad-menu').addEventListener('click', function (e) { e.stopPropagation(); openQuick(); });
    id('pt-q-x').addEventListener('click', function (e) { e.stopPropagation(); closeQuick(); });
    id('pt-quick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]');
      if (b) { e.stopPropagation(); quickAction(b.getAttribute('data-q')); }
      else if (e.target === id('pt-quick')) closeQuick();
    });
    id('pt-full').addEventListener('click', function (e) { e.stopPropagation(); toggleFull(); });
    id('pt-exit').addEventListener('click', function (e) { e.stopPropagation(); toggleFull(); });
    id('pt-retry').addEventListener('click', function (e) { e.stopPropagation(); if (st.src) launch(st.src); else if (st.rom) launch(st.rom); });
    id('pt-boot-x').addEventListener('click', function (e) { e.stopPropagation(); bootHide(); });
    id('pt-lib').addEventListener('click', function (e) {
      var b = e.target.closest('[data-lib]');
      if (!b) return;
      var rid = b.getAttribute('data-lib');
      for (var i = 0; i < st.lib.length; i++) {
        if (st.lib[i].id === rid) { launch({ sys: st.lib[i].sys, name: st.lib[i].name, blob: st.lib[i].blob, size: st.lib[i].size }); return; }
      }
    });
    document.addEventListener('fullscreenchange', syncFull);
    document.addEventListener('webkitfullscreenchange', syncFull);
    window.addEventListener('resize', function () { layoutSoon(); });
    window.addEventListener('orientationchange', function () { setTimeout(layoutSoon, 220); });
    document.addEventListener('click', function () {
      /* the emulator needs focus for DOS keyboard input */
      if (st.started && st.rom && sysOf(st.rom.sys).id === 'dos') {
        try { id('pt-game').focus(); } catch (e) {}
      }
    });
    bindPad();
    /* the stage changes size when the pad appears or the phone turns */
    try {
      if (window.ResizeObserver) {
        var ro = new ResizeObserver(function () { layoutSoon(); });
        ro.observe(id('pt-main'));
      }
    } catch (e) {}
    window.addEventListener('load', layoutSoon);
  }

  /* ---------------- boot ---------------- */
  function isolationNotice() {
    var iso = !!window.crossOriginIsolated;
    if (iso) return true;
    if (!('serviceWorker' in navigator)) {
      bootFail('이 브라우저에서는 스레드 플레이어를 쓸 수 없습니다',
        '도스·PSP 코어는 SharedArrayBuffer가 필요합니다. 데스크톱 크롬·엣지나 안드로이드 크롬에서 열어 주세요.');
      return false;
    }
    bootShow('브라우저 준비 중…', '스레드 실행을 위해 설정을 적용하고 한 번 새로고침합니다.');
    setTimeout(function () {
      if (!window.crossOriginIsolated) {
        bootStep('아직 준비 중입니다 · 잠시만 기다려 주세요 (자동 새로고침)');
      }
    }, 1500);
    return false;
  }

  function boot() {
    bind();
    layoutSoon();
    try { st.sys = localStorage.getItem('pt.system') || 'dos'; } catch (e) {}
    if (!SYS[st.sys]) st.sys = 'dos';
    id('pt-sys').value = st.sys;

    var q = new URLSearchParams(location.search);
    var want = q.get('sys');
    if (want && SYS[want]) { st.sys = want; id('pt-sys').value = want; }

    var iso = isolationNotice();
    refreshLib();
    renderCtrl();
    syncFull();

    if (!iso) return;   /* the service worker reloads the page once */

    var name = q.get('name') || '';
    if (name) id('pt-idle-h').textContent = name;

    takeHandoff().then(function (rec) {
      if (rec && rec.blob) {
        bootShow('06 PLAY에서 넘어온 롬을 여는 중…', rec.name || 'game');
        if (rec.sys && SYS[rec.sys]) { st.sys = rec.sys; id('pt-sys').value = rec.sys; }
        setTimeout(function () { launch({ sys: rec.sys || st.sys, name: rec.name, blob: rec.blob, size: rec.size }); }, 60);
      } else {
        id('pt-idle').hidden = false;
      }
    }).catch(function () { id('pt-idle').hidden = false; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.PT = {
    state: function () {
      return {
        iso: !!window.crossOriginIsolated, sab: typeof SharedArrayBuffer,
        sys: st.sys, running: st.running, started: st.started,
        rom: st.rom ? { name: st.rom.name, sys: st.rom.sys, size: st.rom.size } : null,
        canvas: (function () { var c = document.querySelector('#pt-game canvas'); return c ? [c.width, c.height] : null; })(),
        pad: !id('pt-pad').hidden, lib: st.lib.length,
        box: (function () { var b = id('pt-box'); if (!b) return null; var r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
        bg: (function () { var s = id('pt-screen'); return s ? s.style.backgroundSize + ' @ ' + s.style.backgroundPosition : ''; })()
      };
    },
    launch: launch,
    eject: eject,
    layout: layout,
    normalize: function (entries, mode) { return normalizeDos(entries, mode); },
    readZip: readZip
  };
})();
