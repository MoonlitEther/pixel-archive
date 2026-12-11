/* PIXEL ARCHIVE v1.09 — 06 PLAY: one CRT in the game room, many systems.
   Replaces v1.08's separate #play tab: the emulator now lives in channel 006 of
   the home television. Self-contained module — remove the <link>/<script> tags
   (or `git revert` its commit) and the site is back to the plain home CRT.
   EmulatorJS comes from the official CDN; rom files never leave the browser. */
(function () {
  'use strict';

  var CDN = 'https://cdn.emulatorjs.org/stable/data/';
  var ACCENT = '#d0f58b';
  var LS_SYS = 'pa9.system';
  var DB_NAME = 'pixel-archive-play';
  var DB_STORE = 'roms';
  var THREADS_OK = (typeof SharedArrayBuffer === 'function');

  /* Core names verified against https://cdn.emulatorjs.org/stable/data/cores/ */
  var SYSTEMS = [
    { id: 'arcade', core: 'fbneo',            ko: '아케이드',        en: 'ARCADE / FBNeo',      exts: ['zip', '7z'],                        hint: 'FBNeo · 게임별 .zip 세트' },
    { id: 'mame',   core: 'mame2003_plus',    ko: '아케이드 MAME',   en: 'MAME 2003 PLUS',      exts: ['zip'],                              hint: 'MAME 2003+ · 구형 세트' },
    { id: 'neogeo', core: 'fbneo',            ko: '네오지오',        en: 'NEO GEO AES / MVS',   exts: ['zip'],                              hint: 'AES·MVS · 게임별 .zip' },
    { id: 'nes',    core: 'fceumm',           ko: '패미컴',          en: 'FAMICOM / NES',       exts: ['nes', 'fds', 'unf', 'unif'],        hint: '.nes · .fds' },
    { id: 'snes',   core: 'snes9x',           ko: '슈퍼 패미컴',     en: 'SUPER FAMICOM',       exts: ['sfc', 'smc', 'swc', 'fig'],         hint: '.sfc · .smc' },
    { id: 'md',     core: 'genesis_plus_gx',  ko: '메가 드라이브',   en: 'MEGA DRIVE',          exts: ['md', 'gen', 'smd', 'bin'],          hint: '.md · .gen · .bin' },
    { id: 'sms',    core: 'genesis_plus_gx',  ko: '마스터 시스템',   en: 'MASTER SYSTEM / GG',  exts: ['sms', 'gg'],                        hint: '.sms · .gg (게임기어)' },
    { id: 'gb',     core: 'gambatte',         ko: '게임보이',        en: 'GAME BOY / COLOR',    exts: ['gb', 'gbc', 'sgb'],                 hint: '.gb · .gbc' },
    { id: 'gba',    core: 'mgba',             ko: '게임보이 어드밴스', en: 'GAME BOY ADVANCE',  exts: ['gba'],                              hint: '.gba' },
    { id: 'ngp',    core: 'mednafen_ngp',     ko: '네오지오 포켓',   en: 'NEO GEO POCKET / C',  exts: ['ngp', 'ngc'],                       hint: '.ngp · .ngc' },
    { id: 'ws',     core: 'mednafen_wswan',   ko: '원더스완',        en: 'WONDER SWAN / COLOR', exts: ['ws', 'wsc'],                        hint: '.ws · .wsc' },
    { id: 'pce',    core: 'mednafen_pce',     ko: 'PC 엔진',         en: 'PC ENGINE',           exts: ['pce', 'sgx'],                       hint: '.pce · .sgx' },
    { id: 'n64',    core: 'mupen64plus_next', ko: '닌텐도 64',       en: 'NINTENDO 64',         exts: ['z64', 'n64', 'v64'],                hint: '.z64 · .n64 (용량 큼)' },
    { id: 'psx',    core: 'pcsx_rearmed',     ko: '플레이스테이션',  en: 'PLAYSTATION',         exts: ['chd', 'pbp', 'cue', 'iso', 'img'],  hint: '.chd · .pbp · .cue', bios: true },
    { id: 'dos',    core: 'dosbox_pure',      ko: '도스',            en: 'MS-DOS',              exts: ['dosz', 'exe', 'com', 'zip'],        hint: '.zip · .dosz · .exe', threads: true },
    { id: 'psp',    core: 'ppsspp',           ko: 'PSP',             en: 'PLAYSTATION PORTABLE', exts: ['iso', 'cso', 'pbp'],               hint: '.iso · .cso · .pbp', threads: true }
  ];

  var SAMPLES = [
    { sys: 'gb',  name: 'PETRIS',      by: 'bbbbbr · GBC 홈브류', url: 'https://cdn.jsdelivr.net/gh/bbbbbr/petris@master/rom/Petris.gbc' },
    { sys: 'nes', name: 'HELLO WORLD', by: 'nesdoug · NES 홈브류', url: 'https://cdn.jsdelivr.net/gh/nesdoug/01_Hello@master/BUILD/hello.nes' },
    { sys: 'gb',  name: 'CPU TEST',    by: 'blargg · GB 테스트',  url: 'https://cdn.jsdelivr.net/gh/retrio/gb-test-roms@master/cpu_instrs/cpu_instrs.gb' }
  ];

  var S = {
    panel: null, screen: null, booted: false, open: false, sys: 'nes', rom: null,
    frame: null, objUrl: null, running: false, paused: false, handed: false,
    db: null, lib: null, osdTimer: 0, tick: 0, fsWait: 0, runnerTip: null, lastKey: ''
  };

  /* ---------------- tiny helpers ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function id(x) { return document.getElementById(x); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function js(v) { return JSON.stringify(String(v)); }
  function sysOf(i) { for (var k = 0; k < SYSTEMS.length; k++) if (SYSTEMS[k].id === i) return SYSTEMS[k]; return SYSTEMS[3]; }
  function extOf(n) { var m = /\.([a-z0-9]{1,5})$/i.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; }
  function baseName(n) { return String(n || 'rom').replace(/\.[a-z0-9]{1,5}$/i, '') || 'rom'; }
  function fmtSize(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function byExt(ext) { return SYSTEMS.filter(function (s) { return s.exts.indexOf(ext) >= 0; }); }

  /* ---------------- watch the home screen ---------------- */
  function boot() {
    if (S.booted) return;
    S.booted = true;
    var mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    window.addEventListener('resize', function () { sizeUp(); });
    window.addEventListener('message', onMessage);
    schedule();
  }
  function schedule() {
    if (S.tick) return;
    S.tick = requestAnimationFrame(function () { S.tick = 0; sweep(); });
  }
  function sweep() {
    var screen = id('screen');
    if (!screen) {
      if (S.open) closePanel(true);
      S.screen = null; S.lastKey = '';
      destroyFrame();
      return;
    }
    var chEl = id('channel');
    var key = (chEl ? chEl.textContent : '') + '|' + screen.className;
    if (screen === S.screen && key === S.lastKey) return;   // nothing we care about changed
    S.screen = screen;
    S.lastKey = key;
    wrapChannel();
    if (isCh6()) sync(); else if (S.open) closePanel();
    sizeUp();
  }

  /* Channel 006 = the old "PLAY" key. The inline CRT code keeps running for
     channels 001–005, so only the switch itself is wrapped. */
  function wrapChannel() {
    if (!window.channel || window.channel.__pa9) return;
    var orig = window.channel;
    var wrapped = function () {
      var out = orig.apply(this, arguments);
      try { sweep(); } catch (e) {}
      return out;
    };
    wrapped.__pa9 = true;
    window.channel = wrapped;
  }
  function isCh6() { var c = id('channel'); return !!c && /006/.test(c.textContent || ''); }

  /* ---------------- open / close inside the CRT ---------------- */
  function sync() {
    var screen = id('screen');
    if (!screen) return;
    var powered = !screen.classList.contains('powered-off');
    if (isCh6() && powered && !S.handed) openPanel();
    else closePanel();
  }

  function openPanel() {
    var screen = id('screen');
    if (!screen) return;
    if (!S.panel) build();
    if (S.open && S.panel && !S.panel.hidden) { sizeUp(); return; }
    S.open = true;
    S.panel.hidden = false;
    screen.classList.add('pa9-on');
    var c = id('arcade'); if (c) c.hidden = true;
    var v = id('preview'); if (v) { try { v.pause(); } catch (e) {} v.hidden = true; }
    var ns = id('no-signal'); if (ns) ns.hidden = true;
    // the video remote keys belong to channels 001–005
    var st = id('start'); if (st) st.disabled = true;
    var so = id('sound'); if (so) so.disabled = true;
    var vo = id('volume'); if (vo) vo.disabled = true;
    info();
    sizeUp();
    if (S.running) resumeFrame();
  }

  /* the “NOW PLAYING” card beside the TV follows channel 006 too */
  function info() {
    var lab = id('broadcast-label'), tit = id('broadcast-title'), desc = id('broadcast-desc');
    if (lab) lab.textContent = 'PLAY / MULTI EMULATOR';
    var sy = S.rom ? sysOf(S.rom.sys) : null;
    if (tit) tit.textContent = S.running && S.rom ? S.rom.name : 'MULTI EMULATOR';
    if (desc) desc.textContent = S.running && sy ? sy.ko + ' · ' + sy.core : '롬을 넣으면 이 브라운관에서 바로 실행됩니다';
  }

  function closePanel(silent) {
    if (!S.open) return;
    S.open = false;
    if (S.panel) S.panel.hidden = true;
    var screen = id('screen'); if (screen) screen.classList.remove('pa9-on');
    if (S.running) pauseFrame();
    if (isFull()) exitFull();
    if (S.handed) { S.handed = false; if (S.runnerTip) { S.runnerTip.remove(); S.runnerTip = null; } }
    if (!silent) status('');
  }

  function build() {
    var screen = id('screen');
    var wrap = document.createElement('div');
    wrap.className = 'pa9';
    wrap.id = 'pa9';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', '06 PLAY 멀티 에뮬레이터');
    wrap.innerHTML = markup();
    screen.insertBefore(wrap, screen.querySelector('.crt-glass') || null);
    S.panel = wrap;
    bind(wrap);
    renderSys();
    renderSamples();
    renderLib();
    status('', false);
  }

  function sysOptions() {
    return SYSTEMS.map(function (s) {
      return '<option value="' + s.id + '">' + esc(s.ko) + ' · ' + esc(s.en) + '</option>';
    }).join('');
  }

  function markup() {
    return '' +
    '<div class="pa9-main">' +
      '<div class="pa9-box" id="pa9-box">' +
        '<div class="pa9-idle" id="pa9-idle">' +
          '<div class="pa9-k"><i></i><span>CH 006 · MULTI EMULATOR</span></div>' +
          '<div class="pa9-h">롬을 넣어 주세요<small>확장자를 읽어 기종을 알아서 맞춥니다</small></div>' +
          '<div class="pa9-drop" id="pa9-drop">' +
            '<button type="button" class="pa9-btn go" id="pa9-pick">롬 파일 선택</button>' +
            '<span class="pa9-drop-t">여기로 끌어다 놓기</span>' +
          '</div>' +
          '<div class="pa9-row">' +
            '<label class="pa9-syswrap">기종 <select class="pa9-sel" id="pa9-sys">' + sysOptions() + '</select></label>' +
            '<button type="button" class="pa9-btn" id="pa9-runner">PIXEL RUNNER</button>' +
            '<a class="pa9-btn ps2" href="./ps2/" target="_blank" rel="noopener">PS2 · 전용 실행</a>' +
          '</div>' +
          '<div class="pa9-samples" id="pa9-samples"></div>' +
          '<div class="pa9-note">롬은 서버로 올라가지 않고 이 브라우저 안에서만 열립니다 · <b>16기종</b></div>' +
        '</div>' +
        '<div class="pa9-stage" id="pa9-stage" hidden></div>' +
        '<div class="pa9-caution" id="pa9-caution" hidden>' +
          '<div class="pa9-k"><i></i><span>THREAD CORE</span></div>' +
          '<div class="pa9-h" id="pa9-caution-t">이 코어는 실행할 수 없습니다</div>' +
          '<p class="pa9-note" id="pa9-caution-b"></p>' +
          '<div class="pa9-row"><button type="button" class="pa9-btn" id="pa9-caution-try">그래도 시도</button>' +
          '<button type="button" class="pa9-btn go" id="pa9-caution-close">닫기</button></div>' +
        '</div>' +
        '<div class="pa9-osd" id="pa9-osd" role="status" aria-live="polite"></div>' +
      '</div>' +
      '<div class="pa9-corners">' +
        '<button type="button" class="pa9-icon" id="pa9-save" title="이 브라우저에 저장" aria-label="보관함에 저장" hidden>💾</button>' +
        '<button type="button" class="pa9-icon" id="pa9-eject" title="롬 빼기" aria-label="롬 빼기" hidden>⏏</button>' +
        '<button type="button" class="pa9-icon" id="pa9-full" title="전체 보기" aria-label="전체 보기">⛶</button>' +
        '<button type="button" class="pa9-icon" id="pa9-exit" title="나가기" aria-label="전체 보기 나가기" hidden>✕</button>' +
      '</div>' +
    '</div>' +
    '<div class="pa9-pad" id="pa9-pad">' +
      '<div class="pa9-pad-head">' +
        '<button type="button" class="pa9-sh" data-btn="L">L</button>' +
        '<div class="pa9-pad-mid">' +
          '<button type="button" class="pa9-sh" data-btn="SELECT">SELECT</button>' +
          '<button type="button" class="pa9-sh" data-btn="START">START</button>' +
          '<button type="button" class="pa9-sh menu" id="pa9-menu">MENU</button>' +
        '</div>' +
        '<button type="button" class="pa9-sh" data-btn="R">R</button>' +
      '</div>' +
      '<div class="pa9-pad-body">' +
        '<div class="pa9-dpad">' +
          '<button type="button" class="pa9-d up" data-btn="UP" aria-label="위">▲</button>' +
          '<button type="button" class="pa9-d left" data-btn="LEFT" aria-label="왼쪽">◀</button>' +
          '<span class="pa9-d hub"></span>' +
          '<button type="button" class="pa9-d right" data-btn="RIGHT" aria-label="오른쪽">▶</button>' +
          '<button type="button" class="pa9-d down" data-btn="DOWN" aria-label="아래">▼</button>' +
        '</div>' +
        '<div class="pa9-face">' +
          '<button type="button" class="pa9-f x" data-btn="X">X</button>' +
          '<button type="button" class="pa9-f y" data-btn="Y">Y</button>' +
          '<button type="button" class="pa9-f a" data-btn="A">A</button>' +
          '<button type="button" class="pa9-f b" data-btn="B">B</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="pa9-tools" id="pa9-tools">' +
      '<div class="pa9-t-head"><b>기종 · 보관함</b><span class="pa9-note" id="pa9-t-sys">기종을 고르세요</span></div>' +
      '<div class="pa9-grid" id="pa9-grid"></div>' +
      '<div class="pa9-row2"><a class="pa9-btn ps2" href="./ps2/" target="_blank" rel="noopener">PS2 · 전용 실행 (Play!)</a><span class="pa9-note">PS2는 별도 페이지에서 실행됩니다</span></div>' +
      '<div class="pa9-row2"><span class="pa9-note">롬 URL</span></div>' +
      '<div class="pa9-url-row"><input type="url" id="pa9-url" placeholder="https://…/game.nes" spellcheck="false" inputmode="url"><button type="button" class="pa9-btn" id="pa9-url-go">실행</button></div>' +
      '<div class="pa9-note" id="pa9-t-samples">무료 테스트 롬</div>' +
      '<div class="pa9-samples" id="pa9-t-samples-list"></div>' +
      '<div class="pa9-note">내 롬 보관함 · 이 브라우저(IndexedDB)에만</div>' +
      '<div class="pa9-lib" id="pa9-lib"></div>' +
      '<div class="pa9-help"><b>PS1</b> 은 BIOS가 필요합니다(에뮬레이터 메뉴 → Settings → BIOS). <b>DOS·PSP</b> 는 스레드 전용 코어라 이 페이지에서는 실행되지 않습니다. <b>전체 보기</b>에서 세로 화면이면 위쪽에 4:3 화면, 아래쪽에 전용 터치 패드가 놓입니다.</div>' +
    '</div>' +
    '<input type="file" id="pa9-file" accept=".nes,.fds,.unf,.unif,.sfc,.smc,.swc,.fig,.md,.gen,.smd,.bin,.sms,.gg,.gb,.gbc,.sgb,.gba,.ngp,.ngc,.ws,.wsc,.pce,.sgx,.z64,.n64,.v64,.chd,.pbp,.cue,.iso,.img,.cso,.exe,.com,.dosz,.zip,.7z" hidden>';
  }

  /* ---------------- wiring ---------------- */
  function bind(wrap) {
    var file = id('pa9-file');
    id('pa9-pick').addEventListener('click', function (e) { e.stopPropagation(); file.click(); });
    file.addEventListener('change', function () { if (file.files && file.files[0]) handleFile(file.files[0]); file.value = ''; });
    id('pa9-sys').addEventListener('change', function () { setSys(this.value, true); });
    id('pa9-runner').addEventListener('click', function (e) { e.stopPropagation(); handRunner(); });
    id('pa9-full').addEventListener('click', function (e) { e.stopPropagation(); toggleFull(); });
    id('pa9-exit').addEventListener('click', function (e) { e.stopPropagation(); exitFull(); });
    id('pa9-eject').addEventListener('click', function (e) { e.stopPropagation(); eject(); });
    id('pa9-save').addEventListener('click', function (e) { e.stopPropagation(); saveCurrent(); });
    id('pa9-menu').addEventListener('click', function (e) { e.stopPropagation(); cmd('menu'); });
    id('pa9-caution-close').addEventListener('click', function (e) {
      e.stopPropagation();
      id('pa9-caution').hidden = true;
      var il = id('pa9-idle'); if (il && !S.running) il.hidden = false;
    });
    id('pa9-caution-try').addEventListener('click', function (e) {
      e.stopPropagation();
      id('pa9-caution').hidden = true;
      var sy = sysOf(S.sys);
      if (S.rom) launch(S.rom, true);
      else launch({ sys: sy.id, name: sy.en + ' 테스트', url: SAMPLES[0].url }, true);
    });
    id('pa9-url-go').addEventListener('click', launchFromUrl);

    // drag & drop straight onto the television
    ['dragenter', 'dragover'].forEach(function (t) {
      wrap.addEventListener(t, function (e) { e.preventDefault(); e.stopPropagation(); var d = id('pa9-drop'); if (d) d.classList.add('over'); });
    });
    wrap.addEventListener('dragleave', function (e) { var d = id('pa9-drop'); if (d && !wrap.contains(e.relatedTarget)) d.classList.remove('over'); });
    wrap.addEventListener('drop', function (e) {
      e.preventDefault(); e.stopPropagation();
      var d = id('pa9-drop'); if (d) d.classList.remove('over');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });

    // the room's own TV click opens the remote; inside our channel it must not
    wrap.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!isFull() && !S.running && !e.target.closest('button,select,input,label,a')) toggleFull();
    });

    id('pa9-samples').addEventListener('click', onSampleClick);
    id('pa9-t-samples-list').addEventListener('click', onSampleClick);
    id('pa9-grid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sys]'); if (!b) return;
      setSys(b.getAttribute('data-sys'), true);
    });
    id('pa9-lib').addEventListener('click', function (e) {
      var p = e.target.closest('[data-lib-play]'), d = e.target.closest('[data-lib-del]');
      if (p) { var rec = findLib(p.getAttribute('data-lib-play')); if (rec) launch({ sys: rec.sys, name: rec.name, blob: rec.blob, size: rec.size, id: rec.id }); }
      else if (d) { delRom(d.getAttribute('data-lib-del')); }
    });
    bindPad(wrap);
  }

  function onSampleClick(e) {
    var b = e.target.closest('[data-sample]'); if (!b) return;
    e.stopPropagation();
    var s = SAMPLES[Number(b.getAttribute('data-sample'))]; if (!s) return;
    launch({ sys: s.sys, name: s.name, url: s.url, by: s.by });
  }

  function bindPad(wrap) {
    var pad = id('pa9-pad');
    if (!pad) return;
    var held = {}, downAt = {};
    function press(b, on) {
      if (held[b] === on) return;
      held[b] = on;
      pad.querySelectorAll('[data-btn="' + b + '"]').forEach(function (el) { el.setAttribute('data-on', on ? '1' : '0'); });
      if (on) {
        downAt[b] = performance.now();
        cmd('input', { b: b, d: 1 });
      } else {
        // a quick tap can fall between two emulator frames: hold it ~2 frames
        var left = 110 - (performance.now() - (downAt[b] || 0));
        if (left > 0) setTimeout(function () { cmd('input', { b: b, d: 0 }); }, left);
        else cmd('input', { b: b, d: 0 });
      }
    }
    pad.addEventListener('pointerdown', function (e) {
      var el = e.target.closest('[data-btn]'); if (!el) return;
      e.preventDefault(); e.stopPropagation();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      press(el.getAttribute('data-btn'), true);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
      pad.addEventListener(t, function (e) {
        var el = e.target.closest('[data-btn]'); if (!el) return;
        press(el.getAttribute('data-btn'), false);
      });
    });
    pad.addEventListener('pointerleave', function (e) {
      var el = e.target.closest('[data-btn]'); if (el) press(el.getAttribute('data-btn'), false);
    }, true);
    pad.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  /* ---------------- systems ---------------- */
  function setSys(sid, relaunch) {
    if (!sysOf(sid)) return;
    S.sys = sid;
    try { localStorage.setItem(LS_SYS, sid); } catch (e) {}
    renderSys();
    if (relaunch && S.rom && S.rom.sys !== sid) launch({ sys: sid, name: S.rom.name, blob: S.rom.blob, url: S.rom.url, size: S.rom.size }, true);
  }

  function renderSys() {
    var sel = id('pa9-sys');
    if (sel) sel.value = S.sys;
    var grid = id('pa9-grid');
    if (grid) {
      grid.innerHTML = SYSTEMS.map(function (s) {
        return '<button type="button" class="pa9-gsys" data-sys="' + s.id + '" aria-pressed="' + (s.id === S.sys) + '">' +
          esc(s.ko) + '<small>' + esc(s.en) + (s.threads ? ' · THREADS' : '') + '</small></button>';
      }).join('');
    }
    var lab = id('pa9-t-sys');
    if (lab) lab.textContent = sysOf(S.sys).ko + ' · ' + sysOf(S.sys).core;
  }

  function renderSamples() {
    var html = SAMPLES.map(function (s, i) {
      return '<button type="button" class="pa9-chip" data-sample="' + i + '">' + esc(s.name) + ' · ' + esc(sysOf(s.sys).ko) + '</button>';
    }).join('');
    var a = id('pa9-samples'); if (a) a.innerHTML = html;
    var b = id('pa9-t-samples-list'); if (b) b.innerHTML = html;
  }

  /* ---------------- rom input ---------------- */
  function handleFile(f) {
    var name = f.name || 'rom';
    var ext = extOf(name);
    if (ext === 'zip' || ext === '7z') {
      var cur = sysOf(S.sys);
      if (cur.id === 'arcade' || cur.id === 'mame' || cur.id === 'neogeo' || cur.id === 'dos') { run(f, cur.id); return; }
      peekZip(f).then(function (inner) {
        var cands = byExt(extOf(inner));
        if (cands.length) run(f, cands.some(function (c) { return c.id === S.sys; }) ? S.sys : cands[0].id);
        else run(f, S.sys, '압축 안의 파일을 알아보지 못해 ' + sysOf(S.sys).ko + ' 코어로 실행합니다.');
      });
      return;
    }
    var cands = byExt(ext);
    if (cands.length) run(f, cands.some(function (c) { return c.id === S.sys; }) ? S.sys : cands[0].id);
    else run(f, S.sys, '확장자 .' + ext + ' 를 알아보지 못해 ' + sysOf(S.sys).ko + ' 코어로 실행합니다.');
  }

  function run(file, sid, note) {
    launch({ sys: sid, name: baseName(file.name), blob: file, size: file.size });
    if (note) status(note, false);
  }

  function peekZip(file) {
    if (!file.slice) return Promise.resolve('');
    return file.slice(0, 400).arrayBuffer().then(function (buf) {
      var u = new Uint8Array(buf);
      if (!(u[0] === 0x50 && u[1] === 0x4b && u[2] === 0x03 && u[3] === 0x04)) return '';
      var n = u[26] | (u[27] << 8);
      if (!n || n > 300) return '';
      try { return new TextDecoder().decode(u.subarray(30, 30 + n)); } catch (e) { return ''; }
    }).catch(function () { return ''; });
  }

  function launchFromUrl() {
    var inp = id('pa9-url'); if (!inp) return;
    var url = (inp.value || '').trim();
    if (!url) { status('롬 URL을 입력해 주세요', false); return; }
    if (!/^https?:\/\//i.test(url)) { status('http(s) 주소만 실행할 수 있습니다', false); return; }
    var ext = extOf(url.split('?')[0]);
    var cands = byExt(ext);
    var sid = cands.length ? (cands.some(function (c) { return c.id === S.sys; }) ? S.sys : cands[0].id) : S.sys;
    launch({ sys: sid, name: baseName(url.split('?')[0].split('/').pop() || 'remote-rom'), url: url, remote: true });
  }

  /* ---------------- emulator ---------------- */
  function launch(rom, force) {
    if (!rom) return;
    var sys = sysOf(rom.sys);
    if (sys.threads && !THREADS_OK && !force) { caution(sys); return; }
    destroyFrame();
    S.rom = rom; S.sys = sys.id; S.running = true; S.paused = false;
    try { localStorage.setItem(LS_SYS, sys.id); } catch (e) {}
    renderSys();

    var url = rom.url || '';
    if (rom.blob) { S.objUrl = URL.createObjectURL(rom.blob); url = S.objUrl; }

    var frame = document.createElement('iframe');
    frame.className = 'pa9-frame';
    frame.title = sys.ko + ' — ' + rom.name;
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('allow', 'autoplay; fullscreen; gamepad; encrypted-media; screen-wake-lock');
    frame.srcdoc = frameDoc(sys, url, rom.name);
    var stage = id('pa9-stage');
    stage.innerHTML = '';
    stage.appendChild(frame);
    stage.hidden = false;
    var idle = id('pa9-idle'); if (idle) idle.hidden = true;
    var cautionBox = id('pa9-caution'); if (cautionBox) cautionBox.hidden = true;
    S.frame = frame;
    if (S.screen) S.screen.classList.add('pa9-play');
    var ej = id('pa9-eject'); if (ej) ej.hidden = false;
    var sv = id('pa9-save'); if (sv) sv.hidden = !rom.blob || !!rom.id;
    info();
    sizeUp();
    status(sys.threads && !THREADS_OK
      ? sys.ko + ' · ' + sys.core + ' 코어는 SharedArrayBuffer(스레드) 없이는 실행되지 않습니다'
      : sys.ko + ' · ' + sys.core + ' 코어 부팅 중…', sys.threads && !THREADS_OK ? false : true);
    if (isFull()) syncFs();
  }

  function frameDoc(sys, romUrl, name) {
    var threads = !!(sys.threads && THREADS_OK);
    var hand = ['gb', 'gba', 'ngp', 'ws', 'psp'].indexOf(sys.id) >= 0;
    return '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">' +
      '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}' +
      '#game{width:100%;height:100%}#game>div{height:100%!important}' +
      (hand ? '#game canvas{object-fit:contain}' : '') +
      '.ejs_virtualGamepad_parent{display:none!important}</style></head><body><div id="game"></div>' +
      '<script>(function(){' +
      'var post=function(t,d){try{parent.postMessage({pa9:t,detail:d||""},"*")}catch(e){}};' +
      'var MAP={B:0,Y:1,SELECT:2,START:3,UP:4,DOWN:5,LEFT:6,RIGHT:7,A:8,X:9,L:10,R:11,L2:12,R2:13,L3:14,R3:15};' +
      'window.EJS_player="#game";' +
      'window.EJS_core=' + js(sys.core) + ';' +
      'window.EJS_gameUrl=' + js(romUrl) + ';' +
      'window.EJS_pathtodata=' + js(CDN) + ';' +
      'window.EJS_startOnLoaded=true;' +
      'window.EJS_threads=' + (threads ? 'true' : 'false') + ';' +
      'window.EJS_color=' + js(ACCENT) + ';' +
      'window.EJS_volume=0.6;' +
      'window.EJS_gameName=' + js(name) + ';' +
      'window.EJS_defaultOptions={"virtual-gamepad":"disabled"};' +
      'var put=function(b,d){var e=window.EJS_emulator;if(!e||!e.gameManager)return false;var i=MAP[b];' +
      'if(i==null)return false;try{e.gameManager.simulateInput(0,i,d?1:0);return true}catch(err){return false}};' +
      'window.addEventListener("message",function(ev){var d=ev.data||{};if(!d||d.pa9t!=="cmd")return;' +
      'if(d.cmd==="input"){put(d.b,!!d.d)}' +
      'else if(d.cmd==="pause"){try{window.EJS_emulator.pause()}catch(e){}}' +
      'else if(d.cmd==="resume"){try{window.EJS_emulator.play()}catch(e){}}' +
      'else if(d.cmd==="menu"){try{if(window.EJS_emulator.toggleMenu)window.EJS_emulator.toggleMenu();else if(window.EJS_emulator.elements&&window.EJS_emulator.elements.menuToggle)window.EJS_emulator.elements.menuToggle.click()}catch(e){}}' +
      'else if(d.cmd==="restart"){try{window.EJS_emulator.gameManager.restart()}catch(e){}}' +
      'else if(d.cmd==="pad"){try{window.EJS_emulator.toggleVirtualGamepad(!!d.on)}catch(e){}}' +
      '});' +
      'window.addEventListener("error",function(e){post("error",(e&&e.message)||"script error")},true);' +
      'window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason,m=(r&&(r.message||r.name))||String(r||"");' +
      'if(String(m).toLowerCase().indexOf("wake lock")>=0||String(m).toLowerCase().indexOf("wakelock")>=0){e.preventDefault();}});' +
      'var n=0,t=setInterval(function(){var c=document.querySelector("#game canvas");' +
      'if(window.EJS_emulator&&c&&c.width>0){clearInterval(t);' +
      'try{window.EJS_emulator.toggleVirtualGamepad(false)}catch(e){}' +
      'post("boot",c.width+"x"+c.height);}' +
      'if(++n>260){clearInterval(t);post("timeout","");}},200);' +
      '})();<\/script>' +
      '<script src="' + CDN + 'loader.js"><\/script></body></html>';
  }

  function cmd(c, data) {
    if (!S.frame || !S.frame.contentWindow) return;
    var m = { pa9t: 'cmd', cmd: c };
    if (data) { for (var k in data) m[k] = data[k]; }
    try { S.frame.contentWindow.postMessage(m, '*'); } catch (e) {}
  }
  function pauseFrame() { if (S.paused) return; S.paused = true; cmd('pause'); }
  function resumeFrame() { if (!S.paused) return; S.paused = false; cmd('resume'); }

  function onMessage(e) {
    if (!S.frame || e.source !== S.frame.contentWindow) return;
    var d = e.data || {};
    if (!d.pa9) return;
    if (d.pa9 === 'boot') { status('실행 중 · ' + d.detail + (isFull() ? ' · 화면을 누르면 소리가 켜집니다' : ' · ⛶ 전체 보기로 크게 플레이'), false); }
    else if (d.pa9 === 'timeout') { status('코어를 불러오는 중입니다… 연결이 느리면 조금 더 걸립니다', false); }
    else if (d.pa9 === 'error') { status('에뮬레이터 오류: ' + (d.detail || '알 수 없는 오류'), false); }
  }

  function destroyFrame() {
    if (S.frame) {
      try { S.frame.srcdoc = ''; } catch (e) {}
      if (S.frame.parentNode) S.frame.parentNode.removeChild(S.frame);
      S.frame = null;
    }
    if (S.objUrl) { try { URL.revokeObjectURL(S.objUrl); } catch (e) {} S.objUrl = null; }
    S.running = false;
    var stage = id('pa9-stage'); if (stage) { stage.innerHTML = ''; stage.hidden = true; }
    var idle = id('pa9-idle'); if (idle) idle.hidden = false;
    var ej = id('pa9-eject'); if (ej) ej.hidden = true;
    var sv = id('pa9-save'); if (sv) sv.hidden = true;
    var cn = id('pa9-caution'); if (cn) cn.hidden = true;
    if (S.screen) S.screen.classList.remove('pa9-play');
  }

  function eject() {
    destroyFrame();
    S.rom = null;
    info();
    status('롬을 뺐습니다', false);
    sizeUp();
    if (isFull() && !S.running) syncFs();
  }

  function caution(sys) {
    var box = id('pa9-caution'); if (!box) return;
    var t = id('pa9-caution-t'), b = id('pa9-caution-b');
    box.hidden = false;
    var idle = id('pa9-idle'); if (idle) idle.hidden = true;
    if (t) t.textContent = sys.ko + '는 이 페이지에서 실행되지 않습니다';
    if (b) b.innerHTML = 'EmulatorJS에서 <b>' + esc(sys.core) + '</b> 는 스레드(SharedArrayBuffer) 전용 코어입니다. ' +
      '이 사이트는 COOP/COEP 헤더가 없는 GitHub Pages라서 브라우저가 스레드를 열어 주지 않습니다. ' +
      '다른 ' + (SYSTEMS.length - 2) + '기종은 정상 동작합니다.';
    status(sys.ko + ' · 스레드 코어(실행 불가)', false);
  }

  function status(text, sticky) {
    var osd = id('pa9-osd'); if (!osd) return;
    clearTimeout(S.osdTimer);
    if (!text) { osd.classList.remove('show'); osd.textContent = ''; return; }
    osd.textContent = text;
    osd.classList.add('show');
    if (!sticky) S.osdTimer = setTimeout(function () { if (osd) osd.classList.remove('show'); }, 6000);
  }

  /* ---------------- the original PIXEL RUNNER, handed back to the CRT ---------------- */
  function handRunner() {
    S.handed = true;
    if (S.panel) S.panel.hidden = true;
    var c = id('arcade'); if (c) c.hidden = false;
    var ns = id('no-signal'); if (ns) ns.hidden = true;
    var st = id('start'); if (st) { st.disabled = false; st.click(); }
    var screen = id('screen');
    if (screen && !S.runnerTip) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pa9-icon pa9-runner-back';
      b.textContent = '⏏ ROM';
      b.title = '롬 넣기로 돌아가기';
      b.style.cssText = 'position:absolute;right:4px;bottom:4px;z-index:6;';
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        S.handed = false;
        if (S.runnerTip) { S.runnerTip.remove(); S.runnerTip = null; }
        var cc = id('arcade'); if (cc) cc.hidden = true;
        var st2 = id('start'); if (st2) st2.textContent = '▶ 게임 시작';
        sync();
      });
      screen.appendChild(b);
      S.runnerTip = b;
    }
    status('PIXEL RUNNER · 화면을 누르거나 스페이스로 점프', false);
  }

  /* ---------------- fullscreen: 4:3 picture, pad below ---------------- */
  function isFull() {
    var s = id('screen');
    return (!!s && (document.fullscreenElement === s || document.webkitFullscreenElement === s)) || (!!s && s.classList.contains('pa9-faux'));
  }
  function toggleFull() {
    var s = id('screen'); if (!s) return;
    if (isFull()) { exitFull(); return; }
    var req = s.requestFullscreen || s.webkitRequestFullscreen;
    if (req) {
      var p = req.call(s);
      if (p && p.catch) p.catch(function () { faux(true); });
    } else faux(true);
    clearTimeout(S.fsWait);
    S.fsWait = setTimeout(syncFs, 120);
  }
  function exitFull() {
    var s = id('screen');
    if (s && s.classList.contains('pa9-faux')) { faux(false); return; }
    var fs = document.exitFullscreen || document.webkitExitFullscreen;
    if (document.fullscreenElement || document.webkitFullscreenElement) { try { fs.call(document); } catch (e) {} }
  }
  function faux(on) {
    var s = id('screen'); if (!s) return;
    s.classList.toggle('pa9-faux', !!on);
    document.body.classList.toggle('pa9-lock', !!on);
    syncFs();
  }
  function syncFs() {
    var s = id('screen'); if (!s) return;
    var on = isFull();
    s.classList.toggle('pa9-fs', on);
    document.body.classList.toggle('pa9-lock', on);
    var ex = id('pa9-exit'); if (ex) ex.hidden = !on;
    sizeUp();
  }

  function sizeUp() {
    var wrap = id('pa9'); if (!wrap) return;
    var box = id('pa9-box');
    var w = (box || wrap).getBoundingClientRect().width || 0;
    wrap.setAttribute('data-size', w && w < 250 ? 's' : (w && w < 430 ? 'm' : 'l'));
  }

  /* ---------------- browser-local rom shelf (IndexedDB) ---------------- */
  function openDb() {
    if (S.db) return Promise.resolve(S.db);
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      r.onsuccess = function () { S.db = r.result; res(S.db); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function libAll() {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var r = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }
  function libPut(rec) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(DB_STORE, 'readwrite');
        t.objectStore(DB_STORE).put(rec);
        t.oncomplete = function () { res(); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }
  function libDel(rid) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(DB_STORE, 'readwrite');
        t.objectStore(DB_STORE).delete(rid);
        t.oncomplete = function () { res(); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }
  function findLib(rid) {
    if (!S.lib) return null;
    for (var i = 0; i < S.lib.length; i++) if (S.lib[i].id === rid) return S.lib[i];
    return null;
  }
  function renderLib() {
    var box = id('pa9-lib'); if (!box) return;
    box.innerHTML = '<div class="pa9-note">불러오는 중…</div>';
    libAll().then(function (list) {
      list.sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
      S.lib = list;
      if (!list.length) { box.innerHTML = '<div class="pa9-note">아직 저장한 롬이 없습니다. 롬을 실행한 뒤 위쪽 💾 버튼을 누르면 이 브라우저에 남습니다.</div>'; return; }
      box.innerHTML = list.map(function (r) {
        return '<div class="pa9-librow"><b>' + esc(r.name) + '</b><span class="pa9-note">' + esc(sysOf(r.sys).ko) + ' · ' + fmtSize(r.size) + '</span>' +
          '<button type="button" class="pa9-chip" data-lib-play="' + esc(r.id) + '">실행</button>' +
          '<button type="button" class="pa9-chip" data-lib-del="' + esc(r.id) + '">삭제</button></div>';
      }).join('');
    }).catch(function () {
      box.innerHTML = '<div class="pa9-note">이 브라우저에서는 보관함을 쓸 수 없습니다.</div>';
    });
  }
  function saveRom(rom) {
    if (!rom || !rom.blob) return;
    if (!rom.id) rom.id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    var rec = { id: rom.id, name: rom.name, sys: rom.sys, size: rom.size || rom.blob.size || 0, added: Date.now(), blob: rom.blob };
    libPut(rec).then(function () {
      renderLib();
      var sv = id('pa9-save'); if (sv) sv.hidden = true;
      status('보관함에 저장했습니다 · 이 브라우저에만 남습니다', false);
    }).catch(function (err) {
      status('보관함 저장 실패: ' + ((err && err.message) || '저장 공간이 부족합니다'), false);
    });
  }
  function saveCurrent() { if (S.rom) saveRom(S.rom); }

  function delRom(rid) {
    if (!rid) return;
    if (!window.confirm('이 보관함에서 롬을 삭제할까요? (기기의 원본 파일은 그대로 남습니다)')) return;
    libDel(rid).then(function () { renderLib(); status('보관함에서 삭제했습니다', false); }).catch(function () { status('삭제하지 못했습니다', false); });
  }

  /* ---------------- boot ---------------- */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.PA9 = {
    version: 'v1.09',
    open: openPanel,
    sys: function () { return S.sys; },
    frame: function () { return S.frame; },
    state: function () { return { open: S.open, running: S.running, sys: S.sys, full: isFull(), threads: THREADS_OK, handed: S.handed }; },
    launch: launch,
    systems: SYSTEMS
  };
})();
