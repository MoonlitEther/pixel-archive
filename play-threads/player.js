/* PIXEL ARCHIVE v1.13 — play-threads: DOS · PSP player.
   Runs as its own top-level page so coi-serviceworker can hand it COOP/COEP and
   SharedArrayBuffer becomes available: dosbox_pure and ppsspp are thread-only
   cores and cannot start inside the normal home page (GitHub Pages sends no
   headers). The rom never leaves the browser; 06 PLAY passes it over through
   the shared IndexedDB database of this origin. */
(function () {
  'use strict';

  var CDN = 'https://cdn.emulatorjs.org/stable/data/';
  var ACCENT = '#d0f58b';
  var DB_NAME = 'pixel-archive-play';
  var V = 3;
  var SYS = {
    dos: { id: 'dos', core: 'dosbox_pure', ko: '도스', en: 'MS-DOS', threads: true,
           exts: ['zip', 'dosz', 'conf', 'exe', 'com'], hint: '.zip(게임 폴더) · .exe · .com' },
    psp: { id: 'psp', core: 'ppsspp', ko: 'PSP', en: 'PLAYSTATION PORTABLE', threads: true,
           exts: ['iso', 'cso', 'pbp', 'elf', 'prx'], hint: '.iso · .cso · .pbp' }
  };
  var MAP = { B: 0, Y: 1, SELECT: 2, START: 3, UP: 4, DOWN: 5, LEFT: 6, RIGHT: 7, A: 8, X: 9, L: 10, R: 11, L2: 12, R2: 13, L3: 14, R3: 15 };

  var st = {
    sys: 'dos', rom: null, running: false, started: false, bootTimer: 0, osdTimer: 0,
    emu: null, db: null, paused: false, lib: [], padShown: false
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
  function led(on) { var l = id('pt-led'); if (l) l.classList.toggle('on', !!on); }

  /* ---------------- zip builder for multi-file picks (store only) ---------------- */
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
  function zipFiles(files, name) {
    return Promise.all(files.map(function (f) {
      return f.arrayBuffer().then(function (b) { return { name: f.name, data: new Uint8Array(b), crc: crc32(new Uint8Array(b)) }; });
    })).then(function (entries) {
      var parts = [], central = [], offset = 0, enc = new TextEncoder();
      entries.forEach(function (e) {
        var nm = enc.encode(e.name);
        var lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
        lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0, true);
        lh.setUint32(14, e.crc, true); lh.setUint32(18, e.data.length, true); lh.setUint32(22, e.data.length, true);
        lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
        parts.push(new Uint8Array(lh.buffer), nm, e.data);
        var cd = new DataView(new ArrayBuffer(46));
        cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
        cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
        cd.setUint32(16, e.crc, true); cd.setUint32(20, e.data.length, true); cd.setUint32(24, e.data.length, true);
        cd.setUint16(28, nm.length, true);
        cd.setUint32(42, offset, true);
        central.push(new Uint8Array(cd.buffer), nm);
        offset += 30 + nm.length + e.data.length;
      });
      var cdSize = central.reduce(function (a, p) { return a + p.length; }, 0);
      var eocd = new DataView(new ArrayBuffer(22));
      eocd.setUint32(0, 0x06054b50, true);
      eocd.setUint16(8, entries.length, true); eocd.setUint16(10, entries.length, true);
      eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
      var blob = new Blob(parts.concat(central, [new Uint8Array(eocd.buffer)]), { type: 'application/zip' });
      return new File([blob], name, { type: 'application/zip' });
    });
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

  function launch(rom) {
    if (!rom) return;
    closeQuick(true);
    var sy = sysOf(rom.sys);
    st.rom = rom; st.sys = sy.id;
    st.running = true; st.started = false; st.paused = false;
    id('pt-sys').value = sy.id;
    id('pt-idle').hidden = true;
    id('pt-menu').hidden = false;
    id('pt-case').scrollIntoView({ block: 'nearest' });
    led(true);
    showPadIfPortrait();

    var game = id('pt-game');
    game.innerHTML = '';
    bootShow('롬 불러오는 중…', rom.name + ' · ' + sy.ko + ' / ' + sy.core);

    var fileName = rom.name || 'game';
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

    bootStep(window.crossOriginIsolated ? '에뮬레이터 코어 로딩 중… (스레드 사용 가능)' : '에뮬레이터 코어 로딩 중…');
    loadScript(CDN + 'loader.js').then(function () {
      watchCanvas(0);
    }).catch(function (e) {
      bootFail('에뮬레이터를 불러오지 못했습니다', (e && e.message) || '네트워크를 확인해 주세요');
    });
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
    id('pt-menu').hidden = false;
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
    /* several files: one DOS folder or a cue+bin set -> bundle them into a zip
       the core can unpack itself */
    var name = base(files[0].name) + '.zip';
    bootShow('파일 묶는 중…', files.length + '개 파일을 하나로 묶습니다');
    zipFiles(files, name).then(function (zip) {
      launch({ sys: st.sys, name: name, blob: zip, size: zip.size });
    }).catch(function () {
      launch({ sys: st.sys, name: files[0].name, blob: files[0], size: files[0].size });
    });
  }

  /* ---------------- handoff from 06 PLAY ---------------- */
  function takeHandoff() {
    return dbGet('handoff', 'handoff').then(function (rec) {
      if (!rec || !rec.blob) return null;
      return dbDel('handoff', 'handoff').then(function () { return rec; });
    }).catch(function () { return null; });
  }

  /* ---------------- recent roms ----------------
     The 06 PLAY shelf and this player share one IndexedDB store ('roms'), so only the
     two thread systems may show up here — a Game Boy rom saved on the home CRT used
     to be listed and then fed to DOSBox. */
  function renderLib() {
    var box = id('pt-lib');
    if (!box) return;
    var mine = st.lib.filter(function (r) { return r.sys === 'dos' || r.sys === 'psp'; });
    if (!mine.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="pt-note">최근에 연 롬 (도스·PSP) · 이 브라우저에만</div>' + mine.slice(0, 6).map(function (r) {
      return '<div class="pt-librow"><button type="button" class="pt-btn" data-lib="' + esc(r.id) + '">▶ ' + esc(r.name) +
        '</button><span class="pt-note">' + esc(sysOf(r.sys).ko) + ' · ' + fmt(r.size) + '</span></div>';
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
    if (rom.size > 96 * 1024 * 1024) return;         /* keep the shelf small */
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

  function showPadIfPortrait() {
    var portrait = window.matchMedia('(orientation: portrait)').matches && window.innerWidth < 900;
    setPad(portrait);
  }
  function setPad(on) {
    st.padShown = !!on;
    var pad = id('pt-pad');
    if (pad) pad.hidden = !on;
  }

  /* ---------------- fullscreen ---------------- */
  function fullEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
  function toggleFull() {
    if (fullEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    var el = id('pt-stage');
    var r = el.requestFullscreen || el.webkitRequestFullscreen;
    if (r) { try { r.call(el); } catch (e) {} }
    syncFull();
  }
  function syncFull() {
    var on = !!fullEl();
    id('pt-exit').hidden = !on;
    id('pt-full').hidden = on;
    setTimeout(function () { showPadIfPortrait(); }, 120);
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
    if (q === 'pad') { setPad(!st.padShown); closeQuick(); return; }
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
    id('pt-retry').addEventListener('click', function (e) { e.stopPropagation(); if (st.rom) launch(st.rom); });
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
    window.addEventListener('resize', function () { showPadIfPortrait(); });
    window.addEventListener('orientationchange', function () { setTimeout(showPadIfPortrait, 200); });
    document.addEventListener('click', function () {
      /* the emulator needs focus for DOS keyboard input */
      if (st.started && st.rom && sysOf(st.rom.sys).id === 'dos') {
        try { id('pt-game').focus(); } catch (e) {}
      }
    });
    bindPad();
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
    try { st.sys = localStorage.getItem('pt.system') || 'dos'; } catch (e) {}
    if (!SYS[st.sys]) st.sys = 'dos';
    id('pt-sys').value = st.sys;

    var q = new URLSearchParams(location.search);
    var want = q.get('sys');
    if (want && SYS[want]) { st.sys = want; id('pt-sys').value = want; }

    var iso = isolationNotice();
    refreshLib();

    if (!iso) return;   /* the service worker reloads the page once */

    var name = q.get('name') || '';
    id('pt-idle-sub').textContent = '도스·PSP 코어는 브라우저 스레드(SharedArrayBuffer)가 필요해 이 전용 화면에서 실행됩니다.';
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
        pad: !id('pt-pad').hidden, lib: st.lib.length
      };
    },
    launch: launch
  };
})();
