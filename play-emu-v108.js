/* PIXEL ARCHIVE v1.08 — PLAY tab: one CRT screen, many systems.
   Self-contained module (EmulatorJS from the official CDN).
   Public API: window.PA108.page()  — called by the router for #play.
   Remove the <script> tag + this file to drop the feature. */
(function () {
  'use strict';

  var CDN = 'https://cdn.emulatorjs.org/stable/data/';
  var ACCENT = '#d0f58b';
  var LS_SYS = 'pa108.system';
  var DB_NAME = 'pixel-archive-play';
  var DB_STORE = 'roms';

  var SYSTEMS = [
    { id: 'arcade', core: 'fbneo',            ko: '아케이드',        en: 'ARCADE',       exts: ['zip', '7z'],              hint: 'FBNeo · 게임별 .zip 세트' },
    { id: 'nes',    core: 'fceumm',           ko: '패미컴',          en: 'NES / FAMICOM', exts: ['nes', 'fds', 'unf', 'unif'], hint: '.nes · .fds' },
    { id: 'snes',   core: 'snes9x',           ko: '슈퍼 패미컴',     en: 'SUPER FAMICOM', exts: ['sfc', 'smc', 'swc', 'fig'], hint: '.sfc · .smc' },
    { id: 'segaMD', core: 'genesis_plus_gx',  ko: '메가 드라이브',   en: 'MEGA DRIVE',   exts: ['md', 'gen', 'smd', 'bin'], hint: '.md · .gen · .bin' },
    { id: 'gb',     core: 'gambatte',         ko: '게임보이',        en: 'GAME BOY',     exts: ['gb', 'gbc', 'sgb'],       hint: '.gb · .gbc' },
    { id: 'gba',    core: 'mgba',             ko: '게임보이 어드밴스', en: 'GAME BOY ADVANCE', exts: ['gba'],               hint: '.gba' },
    { id: 'n64',    core: 'mupen64plus_next', ko: '닌텐도 64',       en: 'NINTENDO 64',  exts: ['z64', 'n64', 'v64'],      hint: '.z64 · .n64 (용량 큼)' },
    { id: 'pce',    core: 'mednafen_pce',     ko: 'PC 엔진',         en: 'PC ENGINE',    exts: ['pce', 'sgx'],             hint: '.pce · .sgx' },
    { id: 'psx',    core: 'pcsx_rearmed',     ko: '플레이스테이션',  en: 'PLAYSTATION',  exts: ['chd', 'pbp', 'cue', 'iso', 'img'], hint: '.chd · .pbp · .cue', bios: true }
  ];

  var SAMPLES = [
    { sys: 'nes', name: 'HELLO WORLD', by: 'nesdoug homebrew', url: 'https://cdn.jsdelivr.net/gh/nesdoug/01_Hello@master/BUILD/hello.nes' },
    { sys: 'gb',  name: 'CPU INSTRUCTION TEST', by: 'blargg / gb-test-roms', url: 'https://cdn.jsdelivr.net/gh/retrio/gb-test-roms@master/cpu_instrs/cpu_instrs.gb' }
  ];

  var S = { sys: 'nes', rom: null, autosave: false, db: null, lib: null, frame: null, objUrl: null, mounted: false, osdTimer: 0, code: 0 };

  /* ---------- tiny helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function js(v) { return JSON.stringify(String(v)); }
  function sysOf(id) { for (var i = 0; i < SYSTEMS.length; i++) if (SYSTEMS[i].id === id) return SYSTEMS[i]; return SYSTEMS[1]; }
  function extOf(name) { var m = /\.([a-z0-9]{1,5})$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }
  function baseName(name) { return String(name || 'rom').replace(/\.[a-z0-9]{1,5}$/i, '') || 'rom'; }
  function fmtSize(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function byExt(ext) { return SYSTEMS.filter(function (s) { return s.exts.indexOf(ext) >= 0; }); }

  /* ---------- page ---------- */
  function page() {
    var app = $('#app');
    if (!app) return;
    if ($('#pa-tv')) { S.mounted = true; return; }   // already on screen (e.g. posts re-render)
    stop(true);
    S.sys = restoreSys();
    app.innerHTML = markup();
    S.mounted = true;
    bind();
    renderSystems();
    renderLib();
    updateNow();
  }

  function restoreSys() {
    try { var v = localStorage.getItem(LS_SYS); if (v && SYSTEMS.some(function (s) { return s.id === v; })) return v; } catch (e) {}
    return 'nes';
  }

  function markup() {
    var sys = sysOf(S.sys);
    return '' +
    '<section class="pa-page">' +
      '<div class="pa-hero">' +
        '<div>' +
          '<div class="kicker">PLAY / MULTI EMULATOR</div>' +
          '<h1>브라운관에 롬을 넣어 주세요</h1>' +
          '<p class="pa-lead">패미컴부터 플레이스테이션까지 <b>아홉 기종</b>의 에뮬레이터가 이 한 화면에서 구동됩니다. 기기에 있는 <b>롬 파일</b>을 끌어다 놓거나 골라 주세요. 확장자를 읽어 기종을 알아서 맞추고, 바로 브라운관 TV에서 시작합니다.</p>' +
        '</div>' +
        '<div class="pa-hero-note">' +
          '<span class="pa-chip">EMULATORJS</span><span class="pa-chip">9 SYSTEMS</span><span class="pa-chip warm">NO INSTALL</span>' +
          '<button type="button" class="pa-btn go" data-pa-full>전체 보기 ⛶</button>' +
          '<p>롬 파일은 어디로도 업로드되지 않습니다. 이 브라우저 안에서만 열립니다.</p>' +
        '</div>' +
      '</div>' +

      '<div class="pa-layout">' +
        '<div class="pa-stage-col">' +
          '<div class="pa-tv" id="pa-tv">' +
            '<div class="pa-tv-top"><span class="pa-brand">PIXEL<b>TV</b></span><span class="pa-model">MODEL 108 · MULTI SYSTEM</span><span class="pa-led" aria-hidden="true"></span></div>' +
            '<div class="pa-bezel"><div class="pa-glass">' +
              '<div class="pa-screen" id="pa-screen">' + idle() + '</div>' +
              '<div class="pa-scan" aria-hidden="true"></div><div class="pa-glare" aria-hidden="true"></div><div class="pa-vig" aria-hidden="true"></div>' +
              '<div class="pa-osd" id="pa-osd" role="status" aria-live="polite"></div>' +
            '</div>' +
            '<button type="button" class="pa-btn pa-fs-exit" id="pa-fs-exit">나가기 ✕</button>' +
            '</div>' +
            '<div class="pa-tv-foot">' +
              '<div class="pa-now" id="pa-now">ROM 없음 · <span>' + esc(sys.ko) + ' / ' + esc(sys.en) + '</span></div>' +
              '<div class="pa-tv-btns">' +
                '<button type="button" class="pa-btn" id="pa-save" hidden>보관함에 저장</button>' +
                '<button type="button" class="pa-btn" id="pa-eject" disabled>롬 빼기</button>' +
                '<button type="button" class="pa-btn go" id="pa-full" data-pa-full>전체 보기 ⛶</button>' +
              '</div>' +
              '<div class="pa-kbd"><kbd>←→↑↓</kbd> 이동 · <kbd>Z</kbd><kbd>X</kbd> 버튼 · <kbd>Enter</kbd> START · <kbd>Shift</kbd> SELECT — 게임 화면을 한 번 클릭하면 키보드가 연결됩니다</div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<aside class="pa-side">' +
          '<section class="pa-card">' +
            '<h2><i>01</i> 롬 넣기</h2>' +
            '<a class="pa-btn go" style="display:block;margin:8px 0;text-align:center" href="./ps2/">PLAYSTATION 2 · PS2 전용 실행</a>' +
            '<div class="pa-drop" id="pa-drop">' +
              '<p><strong>롬 파일을 여기로 끌어다 놓으세요</strong>또는 기기에서 파일을 고르세요.</p>' +
              '<button type="button" class="pa-btn go" id="pa-pick">파일 선택</button>' +
              '<input type="file" id="pa-file" accept=".nes,.fds,.unf,.unif,.sfc,.smc,.swc,.fig,.md,.gen,.smd,.bin,.gb,.gbc,.sgb,.gba,.z64,.n64,.v64,.pce,.sgx,.chd,.pbp,.cue,.iso,.img,.zip,.7z" hidden>' +
            '</div>' +
            '<label class="pa-check"><input type="checkbox" id="pa-autosave"> 실행할 때 이 브라우저에 저장</label>' +
            '<details class="pa-url"><summary>URL로 실행 / 원격 롬</summary>' +
              '<div class="pa-url-row"><input type="url" id="pa-url" placeholder="https://…/game.nes" spellcheck="false"><button type="button" class="pa-btn" id="pa-url-go">실행</button></div>' +
            '</details>' +
          '</section>' +

          '<section class="pa-card">' +
            '<h2><i>02</i> 기종 선택</h2>' +
            '<p class="pa-note">확장자로 자동 판별합니다. 다르면 직접 골라 주세요.</p>' +
            '<div class="pa-sys-grid" id="pa-sys-grid"></div>' +
            '<p class="pa-sys-hint" id="pa-sys-hint"></p>' +
          '</section>' +

          '<section class="pa-card">' +
            '<h2><i>03</i> 무료 테스트 롬</h2>' +
            '<p class="pa-note">롬이 없어도 지금 바로 구동을 확인할 수 있습니다. 저작권 걱정 없는 공개 홈브류입니다.</p>' +
            '<div class="pa-list" id="pa-samples"></div>' +
          '</section>' +

          '<section class="pa-card">' +
            '<h2><i>04</i> 내 롬 보관함</h2>' +
            '<p class="pa-note">등록한 롬은 이 브라우저(IndexedDB)에만 저장됩니다. 다른 방문자·다른 기기와는 공유되지 않고, 브라우저 데이터를 지우면 함께 사라집니다.</p>' +
            '<div class="pa-list" id="pa-lib"></div>' +
            '<div class="pa-lib-size" id="pa-lib-size"></div>' +
          '</section>' +

          '<section class="pa-card pa-help">' +
            '<h2><i>05</i> 알아두기</h2>' +
            '<ul>' +
              '<li>상용 게임 <b>롬은 보관소에 올리지 않습니다</b>. 각자 기기에 있는 파일을 여는 방식입니다.</li>' +
              '<li>플레이스테이션은 <b class="warn">BIOS가 필요</b>합니다. EmulatorJS 메뉴 → <b>Settings → BIOS</b>에서 넣어 주세요.</li>' +
              '<li>닌텐도 64는 코어가 무겁습니다. 처음 실행은 잠시 기다려 주세요.</li>' +
              '<li>모바일은 <b>가상 패드</b>가 자동으로 뜹니다. <b>가로</b>로 돌리면 화면이 더 넓어집니다.</li>' +
              '<li>전체 보기는 <b>4:3</b>으로 화면을 꽉 채웁니다. <kbd>Esc</kbd>로 돌아옵니다.</li>' +
            '</ul>' +
          '</section>' +
        '</aside>' +
      '</div>' +
    '</section>';
  }

  function idle() {
    return '<div class="pa-idle" id="pa-idle">' +
      '<div class="pa-idle-logo">PIXEL<b>TV</b></div>' +
      '<div class="pa-idle-sub">CH PLAY · MULTI SYSTEM</div>' +
      '<p class="pa-idle-line">기기에 있는 <b>롬 파일</b>을 끌어다 놓거나<br>파일 선택으로 불러오세요<span class="pa-cursor"></span></p>' +
      '<div class="pa-idle-hint">FBNeo · FCEUmm · Snes9x · Genesis Plus GX · Gambatte · mGBA · Mupen64+ · Beetle PCE · PCSX</div>' +
    '</div>';
  }

  /* ---------- bind ---------- */
  function bind() {
    var tv = $('#pa-tv');
    var file = $('#pa-file');
    var drop = $('#pa-drop');

    $('#pa-pick').addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () { if (file.files && file.files[0]) handleFile(file.files[0]); file.value = ''; });

    ['dragenter', 'dragover'].forEach(function (t) {
      [drop, tv].forEach(function (zone) {
        zone.addEventListener(t, function (e) { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); });
      });
    });
    ['dragleave', 'dragend'].forEach(function (t) {
      [drop, tv].forEach(function (zone) {
        zone.addEventListener(t, function (e) { e.preventDefault(); if (!zone.contains(e.relatedTarget)) drop.classList.remove('over'); });
      });
    });
    ['drop'].forEach(function (t) {
      [drop, tv].forEach(function (zone) {
        zone.addEventListener(t, function (e) {
          e.preventDefault(); e.stopPropagation(); drop.classList.remove('over');
          var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) handleFile(f);
        });
      });
    });

    $('#pa-autosave').addEventListener('change', function () { S.autosave = this.checked; });

    $('#pa-eject').addEventListener('click', function () { eject(); });
    $('#pa-save').addEventListener('click', function () { saveCurrent(); });
    document.querySelectorAll('[data-pa-full]').forEach(function (b) { b.addEventListener('click', toggleFull); });
    $('#pa-fs-exit').addEventListener('click', exitFull);
    document.addEventListener('fullscreenchange', syncFullLabel);
    document.addEventListener('webkitfullscreenchange', syncFullLabel);

    $('#pa-url-go').addEventListener('click', launchFromUrl);
    $('#pa-url').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); launchFromUrl(); } });

    $('#pa-samples').innerHTML = SAMPLES.map(function (s, i) {
      var sy = sysOf(s.sys);
      return '<div class="pa-row"><div class="pa-row-main"><b>' + esc(s.name) + '</b><span>' + esc(sy.ko) + ' · ' + esc(s.by) + '</span></div>' +
        '<button type="button" class="pa-btn go" data-sample="' + i + '">실행</button></div>';
    }).join('');
    $('#pa-samples').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sample]'); if (!b) return;
      var s = SAMPLES[Number(b.getAttribute('data-sample'))]; if (!s) return;
      launch({ sys: s.sys, name: s.name, url: s.url, by: s.by });
    });

    $('#pa-sys-grid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sys]'); if (!b) return;
      pickSystem(b.getAttribute('data-sys'), true);
    });

    $('#pa-lib').addEventListener('click', function (e) {
      var play = e.target.closest('[data-lib-play]');
      var del = e.target.closest('[data-lib-del]');
      if (play) {
        var rec = findLib(play.getAttribute('data-lib-play'));
        if (rec) launch({ sys: rec.sys, name: rec.name, blob: rec.blob, size: rec.size, id: rec.id });
      } else if (del) {
        deleteRom(del.getAttribute('data-lib-del'));
      }
    });

    window.addEventListener('message', onFrameMessage);
    window.addEventListener('hashchange', onHashChange);
    document.addEventListener('keydown', onKey);
  }

  function onKey(e) {
    if (e.key === 'Escape' && $('#pa-tv') && $('#pa-tv').classList.contains('pa-faux')) fauxFull(false);
  }

  function onHashChange() {
    if (!String(location.hash || '').startsWith('#play')) { S.mounted = false; stop(true); }
  }

  /* ---------- systems ---------- */
  function renderSystems() {
    var grid = $('#pa-sys-grid'); if (!grid) return;
    grid.innerHTML = SYSTEMS.map(function (s) {
      return '<button type="button" class="pa-sys" data-sys="' + s.id + '" aria-pressed="' + (s.id === S.sys) + '">' +
        '<b>' + esc(s.ko) + '</b><span>' + esc(s.en) + '</span>' + (s.bios ? '<em>BIOS</em>' : '') + '</button>';
    }).join('');
    updateSysHint();
  }

  function updateSysHint() {
    var s = sysOf(S.sys);
    var h = $('#pa-sys-hint'); if (!h) return;
    h.innerHTML = '<b>' + esc(s.ko) + '</b> · ' + esc(s.core) + ' 코어 · ' + esc(s.hint);
  }

  function pickSystem(id, relaunch) {
    if (!sysOf(id) || id === S.sys) { S.sys = id; renderSystems(); return; }
    S.sys = id;
    try { localStorage.setItem(LS_SYS, id); } catch (e) {}
    renderSystems();
    if (relaunch && S.rom) launch(S.rom, true);
    else if ($('#pa-now')) updateNow();
  }

  /* ---------- rom input ---------- */
  function handleFile(f) {
    var name = f.name || 'rom';
    var ext = extOf(name);
    if (ext === 'zip' || ext === '7z') {
      if (S.sys === 'arcade') { run(f, 'arcade'); return; }
      parseZipName(f).then(function (inner) {
        var cands = byExt(extOf(inner));
        if (cands.length) run(f, cands.some(function (c) { return c.id === S.sys; }) ? S.sys : cands[0].id);
        else run(f, S.sys, '압축 안의 파일을 알아보지 못해 ' + sysOf(S.sys).ko + ' 코어로 실행합니다.');
      });
      return;
    }
    var cands = byExt(ext);
    if (cands.length) {
      run(f, cands.some(function (c) { return c.id === S.sys; }) ? S.sys : cands[0].id);
    } else {
      run(f, S.sys, '확장자 .' + ext + ' 를 알아보지 못해 ' + sysOf(S.sys).ko + ' 코어로 실행합니다.');
    }
  }

  function run(file, sysId, note) {
    var rom = { sys: sysId, name: baseName(file.name), blob: file, size: file.size };
    launch(rom);
    if (note) status(note, false);
    if (S.autosave) saveRom(rom);
  }

  function parseZipName(file) {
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
    var inp = $('#pa-url'); if (!inp) return;
    var url = (inp.value || '').trim();
    if (!url) { status('롬 URL을 입력해 주세요', false); return; }
    if (!/^https?:\/\//i.test(url)) { status('http(s) 주소만 실행할 수 있습니다', false); return; }
    var name = baseName(url.split('?')[0].split('/').pop() || 'remote-rom');
    var ext = extOf(url.split('?')[0]);
    var cands = byExt(ext);
    var sysId = cands.length ? (cands.some(function (c) { return c.id === S.sys; }) ? S.sys : cands[0].id) : S.sys;
    launch({ sys: sysId, name: name, url: url, remote: true });
  }

  /* ---------- emulator ---------- */
  function launch(rom, relaunch) {
    if (!rom) return;
    var sys = sysOf(rom.sys);
    if (S.rom && relaunch !== true && S.rom.blob === rom.blob && S.rom.url === rom.url && S.rom.sys === rom.sys) {
      // same rom requested again -> restart it
    }
    teardownScreen();
    S.rom = rom;
    S.sys = sys.id;
    try { localStorage.setItem(LS_SYS, sys.id); } catch (e) {}
    renderSystems();

    var url = rom.url || '';
    if (rom.blob) { S.objUrl = URL.createObjectURL(rom.blob); url = S.objUrl; }

    var frame = document.createElement('iframe');
    frame.className = 'pa-frame';
    frame.title = sys.ko + ' — ' + rom.name;
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('allow', 'autoplay; fullscreen; gamepad; encrypted-media; screen-wake-lock');
    frame.srcdoc = frameDoc(sys, url, rom.name);

    var screen = $('#pa-screen');
    screen.innerHTML = '';
    screen.appendChild(frame);
    S.frame = frame;
    S.code++;

    var tv = $('#pa-tv');
    if (tv) { tv.classList.add('on', 'busy'); }
    status(sys.ko + ' · ' + sys.core + ' 코어 부팅 중…', true);
    updateNow();
    var ej = $('#pa-eject'); if (ej) ej.disabled = false;
    var sv = $('#pa-save'); if (sv) sv.hidden = !rom.blob || !!rom.id;
  }

  function frameDoc(sys, romUrl, name) {
    return '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<style>html,body{margin:0;height:100%;background:#05080a;overflow:hidden}' +
      '#game{width:100%;height:100%}#game>div{height:100%!important}</style></head><body><div id="game"></div>' +
      '<script>(function(){' +
      'var post=function(t,d){try{parent.postMessage({pa108:t,detail:d||""},"*")}catch(e){}};' +
      'window.EJS_player="#game";' +
      'window.EJS_core=' + js(sys.core) + ';' +
      'window.EJS_gameUrl=' + js(romUrl) + ';' +
      'window.EJS_pathtodata=' + js(CDN) + ';' +
      'window.EJS_startOnLoaded=true;' +
      'window.EJS_threads=false;' +
      'window.EJS_color=' + js(ACCENT) + ';' +
      'window.EJS_volume=0.6;' +
      'window.EJS_gameName=' + js(name) + ';' +
      'window.addEventListener("error",function(e){post("error",(e&&e.message)||"script error")},true);' +
      'window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason,m=(r&&(r.message||r.name))||String(r||"");' +
      "if(String(m).toLowerCase().indexOf('wake lock')>=0||String(m).toLowerCase().indexOf('wakelock')>=0){e.preventDefault();}});" +
      'var n=0,t=setInterval(function(){var c=document.querySelector("#game canvas");' +
      'if(window.EJS_emulator&&c&&c.width>0){clearInterval(t);post("boot",c.width+"x"+c.height);' +
      'if(navigator.maxTouchPoints>0&&window.matchMedia&&matchMedia("(pointer:coarse)").matches){var k=0,p=setInterval(function(){try{var e=window.EJS_emulator;' +
      'if(e&&e.virtualGamepad&&e.virtualGamepad.style.display==="none"){e.touch=true;e.virtualGamepad.style.display="";}' +
      '}catch(err){}if(++k>24)clearInterval(p);},250);}}' +
      'if(++n>200){clearInterval(t);post("timeout","");}},200);' +
      '})();<\/script>' +
      '<script src="' + CDN + 'loader.js"><\/script></body></html>';
  }

  function onFrameMessage(e) {
    if (!S.frame || e.source !== S.frame.contentWindow) return;
    var d = e.data || {};
    if (d.pa108 !== 'boot' && d.pa108 !== 'error' && d.pa108 !== 'timeout') return;
    var tv = $('#pa-tv');
    if (d.pa108 === 'boot') {
      if (tv) tv.classList.remove('busy');
      status('실행 중 · ' + d.detail + ' · 화면을 한 번 누르면 소리와 조작이 연결됩니다', false);
    } else if (d.pa108 === 'timeout') {
      if (tv) tv.classList.remove('busy');
      status('코어를 불러오는 중입니다… 연결이 느리면 조금 더 걸릴 수 있습니다', false);
    } else {
      if (tv) tv.classList.remove('busy');
      status('에뮬레이터 오류: ' + (d.detail || '알 수 없는 오류'), false);
    }
  }

  function teardownScreen() {
    if (S.frame) {
      try { S.frame.srcdoc = ''; } catch (e) {}
      if (S.frame.parentNode) S.frame.parentNode.removeChild(S.frame);
      S.frame = null;
    }
    if (S.objUrl) { try { URL.revokeObjectURL(S.objUrl); } catch (e) {} S.objUrl = null; }
    var screen = $('#pa-screen');
    if (screen) { screen.innerHTML = ''; screen.insertAdjacentHTML('beforeend', idle()); }
    var tv = $('#pa-tv');
    if (tv) { tv.classList.remove('busy'); }
    status('', false);
  }

  function eject() {
    stop(false);
  }

  function stop(silent) {
    teardownScreen();
    S.rom = null;
    if (!silent) {
      var tv = $('#pa-tv');
      if (tv) tv.classList.remove('on');
      updateNow();
      status('롬을 뺐습니다', false);
    }
    var ej = $('#pa-eject'); if (ej) ej.disabled = true;
    var sv = $('#pa-save'); if (sv) sv.hidden = true;
  }

  function updateNow() {
    var box = $('#pa-now'); if (!box) return;
    var sys = sysOf(S.sys);
    if (!S.rom) { box.innerHTML = 'ROM 없음 · <span>' + esc(sys.ko) + ' / ' + esc(sys.en) + '</span>'; return; }
    var sy = sysOf(S.rom.sys);
    var meta = [sy.ko, sy.core];
    if (S.rom.size) meta.push(fmtSize(S.rom.size));
    if (S.rom.remote) meta.push('REMOTE');
    box.innerHTML = '<b>' + esc(S.rom.name) + '</b> <span>' + esc(meta.join(' · ')) + '</span>';
  }

  function status(text, sticky) {
    var osd = $('#pa-osd'); if (!osd) return;
    clearTimeout(S.osdTimer);
    if (!text) { osd.classList.remove('show'); osd.textContent = ''; return; }
    osd.textContent = text;
    osd.classList.add('show');
    if (!sticky) S.osdTimer = setTimeout(function () { if (osd) osd.classList.remove('show'); }, 6000);
  }

  /* ---------- fullscreen: exactly 4:3 ---------- */
  function toggleFull() {
    var tv = $('#pa-tv'); if (!tv) return;
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
      return;
    }
    if (tv.classList.contains('pa-faux')) { fauxFull(false); return; }
    var req = tv.requestFullscreen || tv.webkitRequestFullscreen;
    if (req) {
      var p = req.call(tv);
      if (p && p.catch) p.catch(function () { fauxFull(true); });
    } else {
      fauxFull(true);
    }
  }

  function exitFull() {
    var tv = $('#pa-tv');
    if (tv && tv.classList.contains('pa-faux')) { fauxFull(false); return; }
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
  }

  function fauxFull(on) {
    var tv = $('#pa-tv'); if (!tv) return;
    tv.classList.toggle('pa-faux', !!on);
    document.body.classList.toggle('pa-lock', !!on);
    syncFullLabel();
    if (S.frame && S.frame.contentWindow) {
      try { S.frame.contentWindow.dispatchEvent(new Event('resize')); } catch (e) {}
    }
  }

  function isFull() {
    var tv = $('#pa-tv');
    return !!(document.fullscreenElement || document.webkitFullscreenElement) || !!(tv && tv.classList.contains('pa-faux'));
  }

  function syncFullLabel() {
    var on = isFull();
    document.querySelectorAll('[data-pa-full]').forEach(function (b) { b.textContent = on ? '원래 크기 ⤢' : '전체 보기 ⛶'; });
    window.dispatchEvent(new Event('resize'));
  }

  /* ---------- library (IndexedDB) ---------- */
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

  function libDel(id) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(DB_STORE, 'readwrite');
        t.objectStore(DB_STORE).delete(id);
        t.oncomplete = function () { res(); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }

  function findLib(id) {
    if (!S.lib) return null;
    for (var i = 0; i < S.lib.length; i++) if (S.lib[i].id === id) return S.lib[i];
    return null;
  }

  function renderLib() {
    var box = $('#pa-lib'); if (!box) return;
    box.innerHTML = '<div class="pa-empty">불러오는 중…</div>';
    libAll().then(function (list) {
      list.sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
      S.lib = list;
      if (!list.length) {
        box.innerHTML = '<div class="pa-empty">아직 저장한 롬이 없습니다.<br>롬을 실행한 뒤 <b>보관함에 저장</b>을 누르면 여기에 쌓입니다.</div>';
        setLibSize(0, 0);
        return;
      }
      box.innerHTML = list.map(function (r) {
        var sy = sysOf(r.sys);
        return '<div class="pa-row"><div class="pa-row-main"><b>' + esc(r.name) + '</b><span>' + esc(sy.ko) + ' · ' + esc(sy.core) + ' · ' + fmtSize(r.size) + '</span></div>' +
          '<button type="button" class="pa-btn go" data-lib-play="' + esc(r.id) + '">실행</button>' +
          '<button type="button" class="pa-btn pa-del" data-lib-del="' + esc(r.id) + '">삭제</button></div>';
      }).join('');
      var bytes = list.reduce(function (a, r) { return a + (r.size || 0); }, 0);
      setLibSize(list.length, bytes);
    }).catch(function () {
      box.innerHTML = '<div class="pa-empty">이 브라우저에서는 보관함을 쓸 수 없습니다.<br>(시크릿 모드이거나 저장이 막혀 있습니다)</div>';
      setLibSize(0, 0);
    });
  }

  function setLibSize(n, bytes) {
    var el = $('#pa-lib-size'); if (!el) return;
    el.textContent = n ? '저장 ' + n + '개 · ' + fmtSize(bytes) + ' / 이 브라우저에만' : '저장 0개 / 이 브라우저에만';
  }

  function saveRom(rom) {
    if (!rom || !rom.blob) return;
    if (!rom.id) rom.id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    var rec = { id: rom.id, name: rom.name, sys: rom.sys, size: rom.size || rom.blob.size || 0, added: Date.now(), blob: rom.blob };
    libPut(rec).then(function () {
      renderLib();
      status('보관함에 저장했습니다 · 이 브라우저에만 남습니다', false);
    }).catch(function (err) {
      status('보관함 저장 실패: ' + ((err && err.message) || '저장 공간이 부족합니다'), false);
    });
  }

  function saveCurrent() {
    if (S.rom) saveRom(S.rom);
  }

  function deleteRom(id) {
    if (!id) return;
    if (!window.confirm('이 보관함에서 롬을 삭제할까요? (기기의 원본 파일은 그대로 남습니다)')) return;
    libDel(id).then(function () { renderLib(); status('보관함에서 삭제했습니다', false); })
      .catch(function () { status('삭제하지 못했습니다', false); });
  }

  /* ---------- boot ---------- */
  window.addEventListener('dragover', function (e) { if (String(location.hash).indexOf('#play') === 0) e.preventDefault(); });
  window.addEventListener('drop', function (e) { if (String(location.hash).indexOf('#play') === 0) e.preventDefault(); });

  window.PA108 = { page: page, version: 'v1.08' };
})();
