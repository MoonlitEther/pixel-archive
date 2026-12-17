/* PIXEL ARCHIVE v1.35 — 06 PLAY: one CRT in the game room, many systems.
   v1.35: the rom is streamed into the core off the browser's own disk instead of
   being read into memory as a whole (pa-stream-v135.js). The archive is read in
   4MB slices, each entry is inflated as a stream and written into the core's
   filesystem in 4MB pieces, so a 470MB DOS pack no longer sits in the page three
   times over; on the same pack that is ~400MB less and about twice as fast to the
   first frame (measured, see the v1.35 report). EmulatorJS's own fetch/unzip path
   is used unchanged whenever pa-stream cannot read an archive (7z, zip64).
   v1.25: a live FPS badge sits in the top-left corner of the glass while a game
   runs (counted from the frames the core actually paints, see pa-fps-v125.js),
   tapping it hides it and 메뉴 brings it back; the shared touch pad is pa-pad-v125.
   v1.21: on a portrait phone the fullscreen set is drawn 1.10x so the shelf above the
   television stays out of the picture (only bezel, glass, SONY logo and speaker show),
   and the scanline sheet is lighter (#00000020) so the game reads clearer. The portrait
   glass rect and its curvature are unchanged from v1.20. Also, the DOS/PSP thread
   player at /play-threads/ now wears this same room photograph, glass and pad.
   v1.20 fixes the fullscreen picture on the real photograph: the portrait glass
   rect is the untouched 1024x1536 photo again (the home 1.10x cut-out coordinates
   had pushed the game up over the top and side bezels), both photos are measured
   around the whole set so the top of the television is no longer shaved off, and
   the glass is clipped to its rounded corners (crt-play-v120.css).
   v1.14 is the fix pass from the full emulator audit. The rom keeps its real file
   name all the way into the core (SMS/Mega Drive/Game Gear/PS1/Saturn single files
   used to arrive without an extension and boot to a black screen), stored (unpacked)
   zip roms get their data offset from the local header instead of ending up empty,
   a file whose extension belongs to another system asks before it switches (no more
   PS1 + .bin quietly turning into Mega Drive), and "실행 중" now waits for the core's
   first real frame, with a Korean retry card when the content itself fails to load.
   The DOS/PSP thread player only lists its own roms, the phone portrait picker no
   longer clips its buttons, and landscape fullscreen keeps a touch pad on the sides.
   v1.13's Sega Saturn, MAME switch, multi-file roms, and v1.12's real-tube fullscreen
   with scanlines and glass are untouched. Self-contained: remove the <link>/<script>
   tags (or `git revert`) and the site is back to the plain home CRT. Roms stay in
   the browser. */
(function () {
  'use strict';

  var CDN = 'https://cdn.emulatorjs.org/stable/data/';
  var ACCENT = '#d0f58b';
  var VERSION = 'v1.35';
  /* 06 PLAY 코어: 에뮬레이터 본체(EmulatorJS)는 CDN 그대로 쓰고, 사이트에 직접
     빌드해 올린 코어만 EJS_paths 로 파일 단위 교체한다. 값은 cores/ 아래 파일의
     접두어. 목록에 없는 코어는 CDN 코어를 그대로 내려받는다. */
  var HOSTED = { bluemsx: 'cores/bluemsx', mame2003_plus: 'cores/mame2003_plus', fbneo: 'cores/fbneo' };
  var LS_SYS = 'pa9.system';
  var DB_NAME = 'pixel-archive-play';
  var DB_STORE = 'roms';
  var DB_STATES = 'states';
  var DB_BIOS = 'bios';
  var DB_HANDOFF = 'handoff';
  var THREADS_OK = (typeof SharedArrayBuffer === 'function');
  var HAS_DECOMP = (typeof DecompressionStream === 'function');

  /* Core names verified against https://cdn.emulatorjs.org/stable/data/cores/ */
  var SYSTEMS = [
    { id: 'arcade', core: 'fbneo',            ko: '아케이드',        en: 'ARCADE / FBNeo',      exts: ['zip', '7z'],                        hint: 'FBNeo · 게임별 .zip 세트', bios: true },
    { id: 'mame',   core: 'mame2003_plus',    ko: '아케이드 MAME',   en: 'MAME 2003 PLUS',      exts: ['zip'],                              hint: 'MAME 2003+ · 구형 세트' },
    { id: 'neogeo', core: 'fbneo',            ko: '네오지오',        en: 'NEO GEO AES / MVS',   exts: ['zip'],                              hint: 'AES·MVS · 게임별 .zip', bios: true },
    { id: 'nes',    core: 'fceumm',           ko: '패미컴',          en: 'FAMICOM / NES',       exts: ['nes', 'fds', 'unf', 'unif'],        hint: '.nes · .fds' },
    { id: 'snes',   core: 'snes9x',           ko: '슈퍼 패미컴',     en: 'SUPER FAMICOM',       exts: ['sfc', 'smc', 'swc', 'fig'],         hint: '.sfc · .smc' },
    { id: 'md',     core: 'genesis_plus_gx',  ko: '메가 드라이브',   en: 'MEGA DRIVE',          exts: ['md', 'gen', 'smd', 'bin'],          hint: '.md · .gen · .bin' },
    { id: 'sms',    core: 'genesis_plus_gx',  ko: '마스터 시스템',   en: 'MASTER SYSTEM / GG',  exts: ['sms', 'gg'],                        hint: '.sms · .gg (게임기어)' },
    { id: 'gb',     core: 'gambatte',         ko: '게임보이',        en: 'GAME BOY / COLOR',    exts: ['gb', 'gbc', 'sgb'],                 hint: '.gb · .gbc' },
    { id: 'gba',    core: 'mgba',             ko: '게임보이 어드밴스', en: 'GAME BOY ADVANCE',  exts: ['gba'],                              hint: '.gba' },
    { id: 'ngp',    core: 'mednafen_ngp',     ko: '네오지오 포켓',   en: 'NEO GEO POCKET / C',  exts: ['ngp', 'ngc'],                       hint: '.ngp · .ngc' },
    { id: 'ws',     core: 'mednafen_wswan',   ko: '원더스완',        en: 'WONDER SWAN / COLOR', exts: ['ws', 'wsc'],                        hint: '.ws · .wsc' },
    { id: 'pce',    core: 'mednafen_pce',     ko: 'PC 엔진',         en: 'PC ENGINE',           exts: ['pce', 'sgx'],                       hint: '.pce · .sgx' },
    { id: 'msx',    core: 'bluemsx',         ko: 'MSX',             en: 'MSX / MSX2',          exts: ['rom', 'mx1', 'mx2', 'dsk', 'cas', 'm3u', 'zip', 'sg', 'sc', 'col'], hint: '.rom · .dsk · .cas', bios: true },
    { id: 'n64',    core: 'mupen64plus_next', ko: '닌텐도 64',       en: 'NINTENDO 64',         exts: ['z64', 'n64', 'v64'],                hint: '.z64 · .n64 (용량 큼)' },
    { id: 'psx',    core: 'pcsx_rearmed',     ko: '플레이스테이션',  en: 'PLAYSTATION',         exts: ['chd', 'pbp', 'cue', 'iso', 'img'],  hint: '.chd · .pbp · .cue', bios: true },
    { id: 'saturn', core: 'yabause',          ko: '세가 새턴',       en: 'SEGA SATURN',         exts: ['cue', 'iso', 'chd', 'mds', 'ccd', 'zip'], hint: '.chd · .cue · .iso', bios: true },
    { id: 'dos',    core: 'dosbox_pure',      ko: '도스',            en: 'MS-DOS',              exts: ['dosz', 'exe', 'com', 'zip'],        hint: '.zip · .dosz · .exe', threads: true },
    { id: 'psp',    core: 'ppsspp',           ko: 'PSP',             en: 'PLAYSTATION PORTABLE', exts: ['iso', 'cso', 'pbp'],               hint: '.iso · .cso · .pbp', threads: true }
  ];

  var SAMPLES = [
    { sys: 'gb',  name: 'PETRIS',      by: 'bbbbbr · GBC 홈브류', url: 'https://cdn.jsdelivr.net/gh/bbbbbr/petris@master/rom/Petris.gbc' },
    { sys: 'nes', name: 'HELLO WORLD', by: 'nesdoug · NES 홈브류', url: 'https://cdn.jsdelivr.net/gh/nesdoug/01_Hello@master/BUILD/hello.nes' },
    { sys: 'gb',  name: 'CPU TEST',    by: 'blargg · GB 테스트',  url: 'https://cdn.jsdelivr.net/gh/retrio/gb-test-roms@master/cpu_instrs/cpu_instrs.gbc' }
  ];

  var COPY = {
    save: '이 기기 브라우저 보관함에 저장됨 · ‘내 보관함’에서 바로 실행 가능',
    none: '아직 저장한 세이브가 없습니다 · 먼저 [세이브 저장]을 눌러 주세요'
  };

  var S = {
    panel: null, screen: null, booted: false, open: false, sys: 'nes', rom: null,
    frame: null, running: false, paused: false, handed: false,
    db: null, lib: null, osdTimer: 0, tick: 0, fsWait: 0, runnerTip: null, lastKey: '',
    tok: 0, bootTimer: 0, soundOn: true, quick: false, savedState: null, pending: null, wasFull: false
  };

  /* ---------------- tiny helpers ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function id(x) { return document.getElementById(x); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function js(v) { return JSON.stringify(String(v)); }
  function sysOf(i) { for (var k = 0; k < SYSTEMS.length; k++) if (SYSTEMS[k].id === i) return SYSTEMS[k]; return SYSTEMS[3]; }
  function extOf(n) { var m = /\.([a-z0-9]{1,5})$/i.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; }
  function baseName(n) { return String(n || 'rom').replace(/\.[a-z0-9]{1,5}$/i, '') || 'rom'; }
  /* the name the core must see: extension kept (genesis_plus_gx and pcsx/yabause
     pick the content type from the file name). The screen only ever shows baseName. */
  function fullNameOf(rom) {
    if (!rom) return 'rom';
    return rom.fileName || (rom.blob && rom.blob.name) || rom.name || 'rom';
  }
  /* A file that arrives without any extension (downloaded roms often lose it) gets the
     extension of the system it is about to boot, otherwise the core cannot tell what
     kind of content it is. Disc systems take .iso, DOS takes .exe. */
  var NOEXT = { psx: 'iso', saturn: 'iso', psp: 'iso', dos: 'exe' };
  function sysExtName(full, sid) {
    if (extOf(full)) return full;
    var sy = sysOf(sid);
    var e = NOEXT[sy.id] || (sy.exts && sy.exts[0]) || '';
    return e ? (String(full || 'rom') + '.' + e) : full;
  }
  function fmtSize(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function byExt(ext) { return SYSTEMS.filter(function (s) { return s.exts.indexOf(ext) >= 0; }); }
  function clamp(a, b, c) { return Math.min(Math.max(a, b), c); }
  /* '로' / '으로' after a Korean word — 플레이스테이션으로, 메가 드라이브로 */
  function withRo(s) {
    var t = String(s || ''), c = t.charCodeAt(t.length - 1);
    if (!(c >= 0xac00 && c <= 0xd7a3)) return t + '로';
    return t + (((c - 0xac00) % 28) ? '으로' : '로');
  }
  function isZipName(n) { var e = extOf(n); return e === 'zip' || e === '7z'; }
  /* 사이트에 직접 올린 코어 파일 경로 (없으면 null → CDN 코어)
     코어를 새로 빌드해 교체하면 그 기종의 CORE_VER 를 반드시 올린다. EmulatorJS 는
     내려받은 코어를 IndexedDB('EmulatorJS-core')에 '파일 이름 그대로' 저장하고, 옆에
     적어 둔 buildStart 가 cores/<core>.json 과 같으면 다시 내려받지 않는다. 그래서
     URL 에 버전을 붙여(HTTP 캐시 회피) + cores/<core>.json 의 buildStart 를 새 값으로
     올려야(IndexedDB 캐시 회피) 기존 방문자도 새 코어를 받는다. 둘 다 필요하다. */
  var CORE_VER = { fbneo: '119', mame2003_plus: '116', bluemsx: '116' };
  function corePaths(core) {
    var base = HOSTED[core]; if (!base) return null;
    var p = {}, pre = location.href.replace(/[^/]*$/, ''), q = '?v=' + (CORE_VER[core] || '1');
    p[core + '-wasm.data'] = pre + base + '-wasm.data' + q;
    p[core + '-legacy-wasm.data'] = pre + base + '-legacy-wasm.data' + q;
    p[core + '.json'] = pre + base + '.json' + q;
    return p;
  }
  /* MSX 기종 선택 (블루MSX 코어 옵션 bluemsx_msxtype) */
  var MSX_TYPES = ['Auto', 'MSX', 'MSX2', 'MSX2+', 'MSXturboR'];
  function msxType() {
    var v = '';
    try { v = localStorage.getItem('pa9.msx') || ''; } catch (e) {}
    return MSX_TYPES.indexOf(v) >= 0 ? v : 'Auto';
  }
  function msxOptions() {
    var cur = msxType();
    return MSX_TYPES.map(function (t) {
      return '<option value="' + t + '"' + (t === cur ? ' selected' : '') + '>' + t + '</option>';
    }).join('');
  }

  /* ---------------- watch the home screen ---------------- */
  function boot() {
    if (S.booted) return;
    S.booted = true;
    var mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    window.addEventListener('resize', function () { fsLayout(); });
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
    closeQuick(true);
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
    renderBios();
    status('', false);
    fsLayout();
  }

  function sysOptions() {
    return SYSTEMS.map(function (s) {
      return '<option value="' + s.id + '">' + esc(s.ko) + ' · ' + esc(s.en) + '</option>';
    }).join('');
  }

  function markup() {
    return '' +
    '<div class="pa9-shroud" aria-hidden="true"></div>' +
    '<div class="pa9-main">' +
      '<div class="pa9-tv" id="pa9-tv">' +
          '<div class="pa9-tube" id="pa9-tube" aria-hidden="true"></div>' +
          '<div class="pa9-box" id="pa9-box">' +
            '<div class="pa9-idle" id="pa9-idle">' +
              '<div class="pa9-k"><i></i><span>CH 006 · MULTI EMULATOR</span></div>' +
              '<div class="pa9-h">롬을 넣어 주세요<small>확장자를 읽어 기종을 알아서 맞춥니다 · .zip 압축 롬 OK</small></div>' +
              '<div class="pa9-drop" id="pa9-drop">' +
                '<button type="button" class="pa9-btn go" id="pa9-pick">롬 파일 선택</button>' +
                '<span class="pa9-drop-t">여기로 끌어다 놓기</span>' +
              '</div>' +
              '<div class="pa9-row">' +
                '<a class="pa9-btn ps2" href="./ps2/" target="_blank" rel="noopener">PS2 · Play!</a><a class="pa9-btn ps2" href="./ps2-recomp/" target="_blank" rel="noopener" title="ISO 또는 DVD CHD로 바로 실행">갓 오브 워 2 · 웹 실행</a>' +
                '<button type="button" class="pa9-btn lib" id="pa9-lib-toggle">💾 내 보관함 (<b id="pa9-lib-n">0</b>)</button>' +
                '<label class="pa9-syswrap">기종 <select class="pa9-sel" id="pa9-sys">' + sysOptions() + '</select></label>' +
                '<button type="button" class="pa9-btn" id="pa9-runner">PIXEL RUNNER</button>' +
                '<a class="pa9-btn ps2" id="pa9-thread-link" href="./play-threads/">도스·PSP 전용</a>' +
              '</div>' +
              '<div class="pa9-ilist" id="pa9-ilist" hidden></div>' +
              '<div class="pa9-samples" id="pa9-samples"></div>' +
              '<div class="pa9-arcadenote" id="pa9-arcade-note" hidden>한글 패치·클론 롬은 파일 체크섬이 원본과 달라 FBNeo가 그냥은 거부합니다. ' +
                '실행에 실패하면 안내창의 <b>[한글 패치 롬으로 실행]</b>을 눌러 주세요 — 같은 롬을 패치 폴더에 넣어 체크섬을 무시하고 엽니다. ' +
                '<b>부모 롬(ddonpach.zip 등)을 함께 선택</b>하거나 <b>[MAME로 실행]</b>으로 바꿔 볼 수도 있습니다.</div>' +
              '<div class="pa9-note">롬은 서버로 올라가지 않고 이 브라우저 안에서만 열립니다 · <b>' + SYSTEMS.length + '기종</b> · 한글 메뉴</div>' +
            '</div>' +
            '<div class="pa9-stage" id="pa9-stage" hidden></div>' +
            '<div class="pa9-boot" id="pa9-boot" hidden>' +
              '<div class="pa9-boot-in">' +
                '<div class="pa9-spin" aria-hidden="true"></div>' +
                '<div class="pa9-boot-h" id="pa9-boot-h">롬 불러오는 중…</div>' +
                '<div class="pa9-boot-t" id="pa9-boot-t"></div>' +
                '<div class="pa9-boot-a" id="pa9-boot-a" hidden>' +
                  '<button type="button" class="pa9-btn go" id="pa9-retry">다시 시도</button>' +
                  '<button type="button" class="pa9-btn" id="pa9-other">다른 기종으로 실행</button>' +
                  '<button type="button" class="pa9-btn" id="pa9-boot-mame" hidden>MAME로 실행</button>' +
                  '<button type="button" class="pa9-btn" id="pa9-boot-patch" hidden>한글 패치 롬으로 실행</button>' +
                '</div>' +
                '<button type="button" class="pa9-boot-x" id="pa9-boot-x" hidden>닫기</button>' +
              '</div>' +
            '</div>' +
            '<div class="pa9-quick" id="pa9-quick" hidden><div class="pa9-q-body">' +
              '<div class="pa9-q-h"><span>메뉴</span><button type="button" class="pa9-q-x" id="pa9-q-x" aria-label="메뉴 닫기">✕</button></div>' +
              '<button type="button" class="pa9-qi" data-q="resume">▶ 게임 계속하기</button>' +
              '<button type="button" class="pa9-qi" data-q="restart">🔄 처음부터 다시 시작</button>' +
              '<button type="button" class="pa9-qi" data-q="other">🎛 다른 기종으로 실행</button>' +
              '<button type="button" class="pa9-qi" data-q="save">💾 세이브 저장 <small>Save State</small></button>' +
              '<button type="button" class="pa9-qi" data-q="load">📂 세이브 불러오기 <small>Load State</small></button>' +
              '<button type="button" class="pa9-qi" data-q="sound" id="pa9-q-sound">🔊 소리 켜기 / 끄기</button>' +
              '<button type="button" class="pa9-qi" data-q="fps" id="pa9-q-fps">📺 프레임 수치 표시 / 숨기기</button>' +
              '<button type="button" class="pa9-qi" data-q="mame" id="pa9-q-mame" hidden>🎛 코어 전환 · MAME 2003 PLUS로 다시 실행</button>' +
              '<button type="button" class="pa9-qi" data-q="eject">⏏ 다른 롬 고르기</button>' +
              '<div class="pa9-q-note" id="pa9-q-note" hidden>한글 패치·클론 롬은 체크섬이 달라 FBNeo가 거부할 수 있습니다 → 위 <b>코어 전환 · MAME</b>을 눌러 보세요.</div>' +
              '<button type="button" class="pa9-qa" data-q="adv">고급 에뮬 설정 (원본 메뉴) 열기</button>' +
            '</div></div>' +
            '<div class="pa9-syspick" id="pa9-syspick" hidden><div class="pa9-q-body sp">' +
              '<div class="pa9-sp-h">다른 기종으로 실행<span>이 롬을 다른 코어로 실행합니다</span></div>' +
              '<div class="pa9-sp-grid" id="pa9-sp-grid"></div>' +
              '<button type="button" class="pa9-btn" id="pa9-sp-x">닫기</button>' +
            '</div></div>' +
            '<div class="pa9-guess" id="pa9-guess" hidden><div class="pa9-q-body sp">' +
              '<div class="pa9-sp-h">기종 확인<span>확장자가 지금 고른 기종과 달라요</span></div>' +
              '<p class="pa9-note" id="pa9-guess-t"></p>' +
              '<div class="pa9-row"><button type="button" class="pa9-btn go" id="pa9-guess-go"></button>' +
              '<button type="button" class="pa9-btn" id="pa9-guess-cur"></button>' +
              '<button type="button" class="pa9-btn" id="pa9-guess-x">닫기</button></div>' +
            '</div></div>' +
            '<div class="pa9-caution" id="pa9-caution" hidden>' +
              '<div class="pa9-k"><i></i><span>THREAD CORE</span></div>' +
              '<div class="pa9-h" id="pa9-caution-t">이 코어는 실행할 수 없습니다</div>' +
              '<p class="pa9-note" id="pa9-caution-b"></p>' +
              '<div class="pa9-row"><button type="button" class="pa9-btn" id="pa9-caution-try">그래도 시도</button>' +
              '<button type="button" class="pa9-btn go" id="pa9-caution-close">닫기</button></div>' +
            '</div>' +
            '<div class="pa9-osd" id="pa9-osd" role="status" aria-live="polite"></div>' +
            '<button type="button" class="pa9-fps" id="pa9-fps" data-on="0" title="초당 프레임 · 누르면 숨김 (메뉴에서 다시 켜기)" aria-label="초당 프레임"><b>--</b> <i>FPS</i></button>' +
          '</div>' +
          '<div class="crt-scanlines pa9-scan" aria-hidden="true"></div>' +
          '<div class="crt-glass pa9-glare" aria-hidden="true"></div>' +
        '<div class="pa9-ctrls" id="pa9-ctrls">' +
          '<button type="button" class="pa9-tb" id="pa9-save" hidden>보관함 저장</button>' +
          '<button type="button" class="pa9-tb" id="pa9-eject" hidden>롬 바꾸기</button>' +
          '<button type="button" class="pa9-tb" id="pa9-menu" hidden>메뉴</button>' +
          '<button type="button" class="pa9-tb" id="pa9-core" hidden>MAME로 실행</button>' +
          '<button type="button" class="pa9-tb" id="pa9-full">전체화면</button>' +
          '<button type="button" class="pa9-tb" id="pa9-exit" hidden>나가기</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="pa9-pad" id="pa9-pad"></div>' +
    '<div class="pa9-tools" id="pa9-tools">' +
      '<div class="pa9-t-head"><b>기종 · 고급</b><span class="pa9-note" id="pa9-t-sys">기종을 고르세요</span></div>' +
      '<div class="pa9-grid" id="pa9-grid"></div>' +
      '<div class="pa9-row2"><a class="pa9-btn ps2" href="./ps2/" target="_blank" rel="noopener">PS2 · 전용 실행 (Play!)</a><a class="pa9-btn ps2" href="./ps2-recomp/" target="_blank" rel="noopener" title="ISO 또는 DVD CHD로 바로 실행">갓 오브 워 2 · 웹 실행</a></div>' +
      '<div class="pa9-row2"><span class="pa9-note">롬 URL</span></div>' +
      '<div class="pa9-url-row"><input type="url" id="pa9-url" placeholder="https://…/game.nes" spellcheck="false" inputmode="url"><button type="button" class="pa9-btn" id="pa9-url-go">실행</button></div>' +
      '<div class="pa9-note" id="pa9-t-samples">무료 테스트 롬</div>' +
      '<div class="pa9-samples" id="pa9-t-samples-list"></div>' +
      '<div class="pa9-note">BIOS · 부모 롬 (선택) · <b id="pa9-bios-n">없음</b></div>' +
      '<div class="pa9-row2"><button type="button" class="pa9-btn" id="pa9-bios-pick">BIOS 파일 넣기</button>' +
      '<button type="button" class="pa9-btn" id="pa9-bios-del">BIOS 지우기</button>' +
      '<span class="pa9-note">세가 새턴 sega_101.bin · PS1 scph5501.bin · MSX MSX.ROM/MSX2.ROM · 네오지오 neogeo.zip</span></div>' +
      '<div class="pa9-row2" id="pa9-msx-row" hidden><label class="pa9-syswrap">MSX 기종 <select class="pa9-sel" id="pa9-msx">' + msxOptions() + '</select></label>' +
      '<span class="pa9-note">MSX2+ 로 두면 대부분의 .rom · .dsk 가 실행됩니다 (BIOS 없으면 C-BIOS)</span></div>' +
      '<div class="pa9-note">내 롬 보관함 (<b id="pa9-t-lib-n">0</b>) · 이 브라우저(IndexedDB)에만</div>' +
      '<div class="pa9-lib" id="pa9-lib"></div>' +
      '<div class="pa9-help"><b>세가 새턴</b>은 BIOS(sega_101.bin)를 넣으면 게임이 켜집니다 · <b>PS1</b> 은 BIOS가 필요합니다(아래 고급 에뮬 설정 → Settings → BIOS). ' +
      '<b>도스·PSP</b> 는 스레드 전용 코어라 <b>도스·PSP 전용</b> 플레이어에서 실행됩니다. ' +
      '<b>아케이드</b>는 롬셋이 맞지 않거나 한글 패치 롬이면 [MAME로 실행]을 눌러 주세요(부모 롬은 여러 파일로 함께 선택). 여러 파일을 한 번에 고르면 부모 롬·BIOS·디스크 세트로 묶어 실행합니다. ' +
      '<b>전체화면</b>에서는 브라운관 TV 본체가 크게 뜨고, 세로 화면이면 아래쪽에 전용 터치 패드가 놓입니다.</div>' +
    '</div>' +
    '<input type="file" id="pa9-file" multiple hidden>' +
    '<input type="file" id="pa9-bios-file" hidden>';
  }

  /* ---------------- wiring ---------------- */
  function bind(wrap) {
    var file = id('pa9-file');
    id('pa9-pick').addEventListener('click', function (e) { e.stopPropagation(); file.click(); });
    file.addEventListener('change', function () {
      var list = file.files ? Array.prototype.slice.call(file.files) : [];
      file.value = '';
      if (list.length) handleFiles(list);
    });
    id('pa9-bios-pick').addEventListener('click', function (e) { e.stopPropagation(); id('pa9-bios-file').click(); });
    var msxSel = id('pa9-msx');
    if (msxSel) msxSel.addEventListener('change', function (e) {
      e.stopPropagation();
      try { localStorage.setItem('pa9.msx', this.value); } catch (err) {}
      status('MSX 기종 · ' + this.value + ' (다음 실행부터 적용)', false);
    });
    id('pa9-boot-patch').addEventListener('click', function (e) {
      e.stopPropagation();
      S.patch = true;
      bootHide();
      if (S.rom) launch(S.rom, true);
    });
    id('pa9-bios-file').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (f) saveBios(f);
    });
    id('pa9-bios-del').addEventListener('click', function (e) { e.stopPropagation(); clearBios(); });
    id('pa9-core').addEventListener('click', function (e) { e.stopPropagation(); switchToMame(); });
    id('pa9-boot-mame').addEventListener('click', function (e) { e.stopPropagation(); switchToMame(); });
    id('pa9-sys').addEventListener('change', function () { setSys(this.value, true); });
    id('pa9-runner').addEventListener('click', function (e) { e.stopPropagation(); handRunner(); });
    id('pa9-full').addEventListener('click', function (e) { e.stopPropagation(); toggleFull(); });
    id('pa9-exit').addEventListener('click', function (e) { e.stopPropagation(); exitFull(); });
    id('pa9-eject').addEventListener('click', function (e) { e.stopPropagation(); eject(); });
    id('pa9-save').addEventListener('click', function (e) { e.stopPropagation(); saveCurrent(); });
    id('pa9-menu').addEventListener('click', function (e) { e.stopPropagation(); openQuick(); });
    id('pa9-fps').addEventListener('click', function (e) { e.stopPropagation(); toggleFps(); });
    id('pa9-q-x').addEventListener('click', function (e) { e.stopPropagation(); closeQuick(); });
    id('pa9-quick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]');
      if (b) { e.stopPropagation(); quickAction(b.getAttribute('data-q')); }
      else if (e.target === id('pa9-quick')) closeQuick();
    });
    id('pa9-lib-toggle').addEventListener('click', function (e) {
      e.stopPropagation();
      var box = id('pa9-ilist');
      if (box && !box.hidden) closeLib(); else openLib();
    });
    id('pa9-retry').addEventListener('click', function (e) { e.stopPropagation(); if (S.rom) launch(S.rom, true); });
    id('pa9-other').addEventListener('click', function (e) { e.stopPropagation(); openSysPick(); });
    id('pa9-boot-x').addEventListener('click', function (e) { e.stopPropagation(); bootHide(); });
    id('pa9-sp-x').addEventListener('click', function (e) { e.stopPropagation(); id('pa9-syspick').hidden = true; });
    id('pa9-sp-grid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sp]'); if (!b) return;
      e.stopPropagation();
      var sid = b.getAttribute('data-sp');
      id('pa9-syspick').hidden = true;
      S.sys = sid;
      if (S.rom) launch({ sys: sid, name: S.rom.name, fileName: fullNameOf(S.rom), blob: S.rom.blob, url: S.rom.url, size: S.rom.size }, true);
      else launch({ sys: sid, name: sysOf(sid).en + ' 테스트', url: SAMPLES[0].url }, true);
    });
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
    id('pa9-lib').addEventListener('click', onLibClick);
    id('pa9-ilist').addEventListener('click', onLibClick);
    bindPad(wrap);
  }

  function onLibClick(e) {
    var p = e.target.closest('[data-lib-play]'), d = e.target.closest('[data-lib-del]');
    if (e.target.closest('#pa9-il-back')) { e.stopPropagation(); closeLib(); return; }
    if (p) {
      e.stopPropagation();
      var rec = findLib(p.getAttribute('data-lib-play'));
      if (rec) { closeLib(); launch({ sys: rec.sys, name: rec.name, fileName: rec.full || (rec.blob && rec.blob.name) || rec.name, blob: rec.blob, size: rec.size, id: rec.id }); }
    } else if (d) {
      e.stopPropagation();
      delRom(d.getAttribute('data-lib-del'));
    }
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
    if (!window.PA_PAD) return;
    /* v1.24: the same integral D-pad, sticks and shoulder bar as /play-threads/ —
       every finger is tracked by pointerId, so two controls can be held at once.
       The buttons still travel to the emulator inside the iframe as pa9t commands. */
    S.pad = window.PA_PAD.mount(pad, {
      press: function (b, on) { cmd('input', { b: b, d: on ? 1 : 0 }); },
      axis: function (stick, x, y) { cmd('axis', { s: stick, x: x, y: y }); }
    }, {
      menu: function () { openQuick(); }
    });
  }

  /* ---------------- systems ---------------- */
  function setSys(sid, relaunch) {
    if (!sysOf(sid)) return;
    S.sys = sid;
    try { localStorage.setItem(LS_SYS, sid); } catch (e) {}
    renderSys();
    renderBios();
    if (relaunch && S.rom && S.rom.sys !== sid) launch({ sys: sid, name: S.rom.name, fileName: fullNameOf(S.rom), blob: S.rom.blob, url: S.rom.url, size: S.rom.size }, true);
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
    var sp = id('pa9-sp-grid');
    if (sp) {
      sp.innerHTML = SYSTEMS.map(function (s) {
        return '<button type="button" class="pa9-gsys" data-sp="' + s.id + '">' + esc(s.ko) + '<small>' + esc(s.core) + '</small></button>';
      }).join('');
    }
    var lab = id('pa9-t-sys');
    if (lab) lab.textContent = sysOf(S.sys).ko + ' · ' + sysOf(S.sys).core;
    var note = id('pa9-arcade-note');
    if (note) note.hidden = !(S.sys === 'arcade' || S.sys === 'neogeo');
    var msxRow = id('pa9-msx-row');
    if (msxRow) msxRow.hidden = (S.sys !== 'msx');
  }

  function renderSamples() {
    var html = SAMPLES.map(function (s, i) {
      return '<button type="button" class="pa9-chip" data-sample="' + i + '">' + esc(s.name) + ' · ' + esc(sysOf(s.sys).ko) + '</button>';
    }).join('');
    var a = id('pa9-samples'); if (a) a.innerHTML = html;
    var b = id('pa9-t-samples-list'); if (b) b.innerHTML = html;
  }

  /* ---------------- rom input ---------------- */
  /* 여러 파일: 아케이드면 두 번째 zip 을 부모 롬으로, 그 밖에는 하나의 zip 으로 묶는다 */
  var CRC = (function () {
    var t = new Uint32Array(256), c, n, k;
    for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  // Keep original File objects as ZIP parts. Hash one slice at a time,
  // including when the first selected file is a large Saturn data track.
  function zipFiles(files, name) {
    var entries = [];
    return files.reduce(function(prev,f){
      return prev.then(function(){
        var c=0xFFFFFFFF,pos=0;
        function step(){
          if (pos===f.size) {
            entries.push({name:f.name,data:f,crc:(c^0xFFFFFFFF)>>>0});
            return;
          }
          return f.slice(pos,pos+4194304).arrayBuffer().then(function(buf){
            var bytes=new Uint8Array(buf);
            if(!bytes.length)throw Error('파일을 읽지 못했습니다');
            for(var i=0;i<bytes.length;i++)c=CRC[(c^bytes[i])&255]^(c>>>8);
            pos+=bytes.length;
            return step();
          });
        }
        return step();
      });
    },Promise.resolve()).then(function(){
      var parts = [], central = [], offset = 0, enc = new TextEncoder();
      entries.forEach(function (e) {
        var nm = enc.encode(e.name);
        var lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
        lh.setUint16(8, 0, true); lh.setUint32(14, e.crc, true);
        lh.setUint32(18, e.data.size, true); lh.setUint32(22, e.data.size, true);
        lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
        parts.push(new Uint8Array(lh.buffer), nm, e.data);
        var cd = new DataView(new ArrayBuffer(46));
        cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
        cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
        cd.setUint32(16, e.crc, true); cd.setUint32(20, e.data.size, true); cd.setUint32(24, e.data.size, true);
        cd.setUint16(28, nm.length, true);

        cd.setUint32(42, offset, true);
        central.push(new Uint8Array(cd.buffer), nm);
        offset += 30 + nm.length + e.data.size;
      });
      var cdSize = central.reduce(function (a, x) { return a + x.length; }, 0);
      var eocd = new DataView(new ArrayBuffer(22));
      eocd.setUint32(0, 0x06054b50, true);
      eocd.setUint16(8, entries.length, true); eocd.setUint16(10, entries.length, true);
      eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
      var blob = new Blob(parts.concat(central, [new Uint8Array(eocd.buffer)]), { type: 'application/zip' });
      return new File([blob], name, { type: 'application/zip' });
    });
  }

  function handleFiles(list) {
    var files = (list || []).filter(Boolean);
    if (!files.length) return;
    if (files.length === 1) { handleFile(files[0]); return; }
    multiFiles(files, sysOf(S.sys));
  }

  function multiFiles(files, cur) {
    if (cur.id === 'arcade' || cur.id === 'neogeo' || cur.id === 'mame') {
      var zips = files.filter(function (f) { var e = extOf(f.name); return e === 'zip' || e === '7z'; });
      if (zips.length >= 2) {
        var main = zips[0], parent = zips[1];
        status('부모 롬 ' + parent.name + ' 을(를) 함께 넣고 ' + main.name + ' 을 실행합니다 · 롬셋이 맞지 않으면 [MAME로 실행]', true);
        launch({ sys: cur.id, name: baseName(main.name), fileName: main.name, blob: main, size: main.size, zipped: true,
                 parent: parent, parentName: parent.name });
        return;
      }
    }
    var name = baseName(files[0].name) + '.zip';
    var sid = S.sys;
    var cands = byExt(extOf(files[0].name));
    var bundle = (cur.id==='saturn' && files.some(function(f){return /\.(cue|ccd|mds)$/i.test(f.name);})) ||
      (cur.id==='dos' && files.some(function(f){return /\.(exe|com|bat|conf)$/i.test(f.name);}));
    if (!bundle && cands.length && !cands.some(function (c) { return c.id === S.sys; })) sid = cands[0].id;
    status('파일 ' + files.length + '개를 하나로 묶어 ' + sysOf(sid).ko + ' 코어로 실행합니다', true);
    zipFiles(files, name).then(function (zip) {
      launch({ sys: sid, name: baseName(name), fileName: zip.name || name, blob: zip, size: zip.size });
    }).catch(function (err) {
      status('파일을 묶지 못했습니다 · ' + ((err && err.message) || '다시 시도해 주세요'), true);
    });
  }

  function handleFile(f) {
    var name = f.name || 'rom';
    var ext = extOf(name);
    var cur = sysOf(S.sys);

    if (ext === '7z') {
      if (cur.id === 'arcade' || cur.id === 'mame' || cur.id === 'neogeo') runAsIs(f, cur.id);
      else runAsIs(f, S.sys, '7z는 이 브라우저에서 풀지 못해 압축 그대로 코어에 넘깁니다');
      return;
    }
    if (ext === 'zip') {
      if (cur.id === 'arcade' || cur.id === 'mame' || cur.id === 'neogeo' || cur.id === 'dos' || cur.id === 'saturn' || cur.id === 'psp') { runAsIs(f, cur.id); return; }
      status('압축 안의 롬 파일을 확인하는 중…', false);
      inspectZip(f).then(function (z) {
        if (!z.ok) { status('ZIP을 읽지 못했습니다 · ' + z.reason + ' · 압축을 풀거나 다시 압축해 주세요', true); return; }
        var cands = z.cands;
        if (cands.length === 1) {
          var e = cands[0];
          var innerExt = extOf(e.name);
          var innerName = baseName(e.name) + '.' + innerExt;
          resolveSys(byExt(innerExt), innerExt, function (sid) {
            var note = '압축 안의 ' + innerName + ' 을(를) 풀어서 ' + sysOf(sid).ko + ' 코어로 실행합니다';
            if (e.method === 0) {
              entryDataStart(f, e).then(function (start) {
                run(new Blob([f.slice(start, start + e.compSize)]), sid, note, innerName);
              }).catch(function () { runAsIs(f, sid, '압축 위치를 읽지 못해 ZIP 그대로 실행합니다'); });
            } else {
              inflateEntry(f, e).then(function (blob) {
                if (blob) run(blob, sid, note, innerName);
                else runAsIs(f, sid, '브라우저가 압축 해제를 지원하지 않아 ZIP 그대로 실행합니다');
              }).catch(function () { runAsIs(f, sid, '압축을 풀지 못해 ZIP 그대로 실행합니다'); });
            }
          });
        } else if (cands.length > 1) {
          runAsIs(f, S.sys, '파일 ' + cands.length + '개가 든 ZIP이라 압축 그대로 코어에 넘깁니다 (아케이드 세트용)');
        } else {
          status('압축 안에서 롬 파일을 찾지 못했습니다 · 기종을 직접 골라 보세요', true);
        }
      }).catch(function () { runAsIs(f, S.sys, 'ZIP을 읽지 못해 압축 그대로 실행합니다'); });
      return;
    }

    var cands = byExt(ext);
    if (!cands.length) { run(f, S.sys, '확장자 .' + ext + ' 를 알아보지 못해 ' + sysOf(S.sys).ko + ' 코어로 실행합니다'); return; }
    resolveSys(cands, ext, function (sid) { run(f, sid); });
  }

  /* The extension decides which system a rom belongs to. When that is not the system
     the person picked, do not silently switch cores (PS1 + .bin used to become Mega
     Drive, PS-EXE used to become DOS): ask, and keep both exits one tap away. */
  function resolveSys(cands, ext, onPick) {
    var cur = sysOf(S.sys);
    if (!cands || !cands.length) { onPick(cur.id); return; }
    for (var i = 0; i < cands.length; i++) if (cands[i].id === cur.id) { onPick(cur.id); return; }
    askSys(ext, cands[0], cur, function (sid) { onPick(sid); });
  }

  function askSys(ext, guess, cur, done) {
    var box = id('pa9-guess');
    if (!box) { done(guess.id); return; }
    var t = id('pa9-guess-t'), g = id('pa9-guess-go'), c = id('pa9-guess-cur'), x = id('pa9-guess-x');
    if (t) t.innerHTML = '이 파일은 <b>.' + esc(ext) + '</b> 확장자라 <b>' + esc(guess.ko) + '</b> 기종으로 보여요.<br>' +
      '지금 고른 기종은 <b>' + esc(cur.ko) + '</b>입니다. 어느 기종으로 실행할까요?';
    if (g) g.textContent = withRo(guess.ko) + ' 실행';
    if (c) c.textContent = withRo(cur.ko) + ' 실행';
    box.hidden = false;
    var onG = function (ev) { ev.stopPropagation(); close(guess.id); };
    var onC = function (ev) { ev.stopPropagation(); close(cur.id); };
    var onX = function (ev) { ev.stopPropagation(); close(null); };
    function close(sid) {
      box.hidden = true;
      if (g) g.removeEventListener('click', onG);
      if (c) c.removeEventListener('click', onC);
      if (x) x.removeEventListener('click', onX);
      if (sid) done(sid);
    }
    if (g) g.addEventListener('click', onG);
    if (c) c.addEventListener('click', onC);
    if (x) x.addEventListener('click', onX);
    status('기종 확인이 필요합니다 · ' + guess.ko + ' / ' + cur.ko, false);
  }

  function runAsIs(file, sid, note) {
    var full = sysExtName(file.name || 'rom', sid);
    launch({ sys: sid, name: baseName(full), fileName: full, blob: file, size: file.size, zipped: true });
    if (note) status(note, false);
  }
  function run(blob, sid, note, name) {
    var full = sysExtName(name || blob.name || 'rom', sid);
    launch({ sys: sid, name: baseName(full), fileName: full, blob: blob, size: blob.size, unzipped: true });
    if (note) status(note, false);
  }

  /* ZIP: read the central directory, list entries, mark rom candidates */
  function inspectZip(file) {
    var size = file.size;
    if (size < 22) return Promise.resolve({ ok: false, reason: '파일이 너무 작습니다' });
    var tailLen = Math.min(size, 66000);
    return file.slice(size - tailLen, size).arrayBuffer().then(function (tbuf) {
      var u = new Uint8Array(tbuf), eocd = -1, i;
      for (i = u.length - 22; i >= 0; i--) {
        if (u[i] === 0x50 && u[i + 1] === 0x4b && u[i + 2] === 0x05 && u[i + 3] === 0x06) { eocd = i; break; }
      }
      if (eocd < 0) return { ok: false, reason: 'ZIP 중앙 디렉터리를 찾지 못했습니다' };
      var dv = new DataView(tbuf, tbuf.byteOffset || 0);
      var count = dv.getUint16(eocd + 10, true);
      var cdSize = dv.getUint32(eocd + 12, true);
      var cdOff = dv.getUint32(eocd + 16, true);
      if (count === 0xffff || cdOff === 0xffffffff) return { ok: false, reason: 'ZIP64 형식은 지원하지 않습니다' };
      if (!count) return { ok: false, reason: '비어 있는 ZIP입니다' };
      return file.slice(cdOff, cdOff + cdSize).arrayBuffer().then(function (cbuf) {
        var cd = new Uint8Array(cbuf), p = 0, entries = [];
        while (p + 46 <= cd.length) {
          if (!(cd[p] === 0x50 && cd[p + 1] === 0x4b && cd[p + 2] === 0x01 && cd[p + 3] === 0x02)) break;
          var edv = new DataView(cbuf, cbuf.byteOffset || 0);
          var method = edv.getUint16(p + 10, true);
          var compSize = edv.getUint32(p + 20, true);
          var uncSize = edv.getUint32(p + 24, true);
          var nlen = edv.getUint16(p + 28, true);
          var xlen = edv.getUint16(p + 30, true);
          var clen = edv.getUint16(p + 32, true);
          var lo = edv.getUint32(p + 42, true);
          var name = '';
          try { name = new TextDecoder('utf-8').decode(cd.subarray(p + 46, p + 46 + nlen)); } catch (e) { name = ''; }
          entries.push({ name: name, method: method, compSize: compSize, uncSize: uncSize, localOff: lo });
          p += 46 + nlen + xlen + clen;
        }
        var cands = [];
        for (var k = 0; k < entries.length; k++) {
          var en = entries[k];
          var nm = en.name || '';
          if (!nm || /\/$/.test(nm)) continue;
          if (/^__MACOSX\//i.test(nm)) continue;
          var bn = nm.split('/').pop();
          if (bn.charAt(0) === '.') continue;
          var ex = extOf(bn);
          if (!ex) continue;
          if (!byExt(ex).length) continue;
          en.base = bn;
          cands.push(en);
        }
        return { ok: true, entries: entries, cands: cands };
      });
    }).catch(function (e) { return { ok: false, reason: (e && e.message) || 'ZIP 읽기 오류' }; });
  }

  /* local header → data start, then deflate-raw inflate in the browser */
  function entryDataStart(file, e) {
    return file.slice(e.localOff, e.localOff + 30).arrayBuffer().then(function (hb) {
      var h = new Uint8Array(hb);
      if (!(h[0] === 0x50 && h[1] === 0x4b && h[2] === 0x03 && h[3] === 0x04)) throw new Error('지역 헤더 오류');
      var nlen = h[26] | (h[27] << 8);
      var xlen = h[28] | (h[29] << 8);
      var start = e.localOff + 30 + nlen + xlen;
      e.dataStart = start;
      return start;
    });
  }
  function inflateEntry(file, e) {
    if (!HAS_DECOMP) return Promise.resolve(null);
    return entryDataStart(file, e).then(function (start) {
      var comp = file.slice(start, start + e.compSize);
      if (e.method === 0) return new Blob([comp]);
      if (e.method !== 8) throw new Error('지원하지 않는 압축 방식(' + e.method + ')');
      var ds = new DecompressionStream('deflate-raw');
      return new Response(comp.stream().pipeThrough(ds)).blob();
    });
  }

  function launchFromUrl() {
    var inp = id('pa9-url'); if (!inp) return;
    var url = (inp.value || '').trim();
    if (!url) { status('롬 URL을 입력해 주세요', false); return; }
    if (!/^https?:\/\//i.test(url)) { status('http(s) 주소만 실행할 수 있습니다', false); return; }
    var fn = url.split('?')[0].split('/').pop() || 'remote-rom';
    var ext = extOf(fn);
    var cands = byExt(ext);
    var sid = cands.length ? (cands.some(function (c) { return c.id === S.sys; }) ? S.sys : cands[0].id) : S.sys;
    launch({ sys: sid, name: baseName(fn), fileName: sysExtName(fn, sid), url: url, remote: true });
  }

  /* ---------------- emulator ---------------- */
  function launch(rom, force) {
    if (!rom) return;
    if (!force) S.patch = false;
    var sys = sysOf(rom.sys);
    if (sys.threads && !THREADS_OK && !force) { handoff(sys, rom); return; }
    if (!sys.bios) { launchNow(rom, sys, null); return; }
    /* PS1 · 세가 새턴: 이 기종에 저장해 둔 BIOS 가 있으면 함께 넘긴다 */
    dbGet(DB_BIOS, 'bios:' + sys.id).then(function (rec) {
      launchNow(rom, sys, rec && rec.blob ? { blob: rec.blob, name: rec.name } : null);
    }).catch(function () { launchNow(rom, sys, null); });
  }

  function launchNow(rom, sys, bios) {
    destroyFrame();
    closeQuick(true);
    S.rom = rom; S.sys = sys.id; S.running = true; S.paused = false; S.fpsLive = false;
    renderFps();
    try { localStorage.setItem(LS_SYS, sys.id); } catch (e) {}
    renderSys();
    renderCtrl();
    fsLayoutLater();

    var frame = document.createElement('iframe');
    frame.className = 'pa9-frame';
    frame.title = sys.ko + ' — ' + rom.name;
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('allow', 'autoplay; fullscreen; gamepad; encrypted-media; screen-wake-lock');
    frame.srcdoc = frameDoc();
    var stage = id('pa9-stage');
    stage.innerHTML = '';
    stage.appendChild(frame);
    stage.hidden = false;
    var idle = id('pa9-idle'); if (idle) idle.hidden = true;
    var cautionBox = id('pa9-caution'); if (cautionBox) cautionBox.hidden = true;
    S.frame = frame;
    if (S.screen) S.screen.classList.add('pa9-play');
    info();
    sizeUp();
    bootShow('롬 불러오는 중…', rom.name + ' · ' + sys.ko + ' / ' + sys.core);
    if (isFull()) syncFs();

    var token = ++S.tok;
    var payload = { pa9t: 'rom', name: rom.name, fileName: fullNameOf(rom), core: sys.core, threads: !!(sys.threads && THREADS_OK), url: rom.url || '' };
    var paths = corePaths(sys.core); if (paths) payload.paths = paths;
    if (sys.id === 'msx') {
      payload.opt = { 'bluemsx_msxtype': msxType() };
      /* blueMSX 는 Machines/Databases 폴더가 있어야 부팅된다. EmulatorJS 4.2.3 은
         코어 .data 안의 폴더를 풀지 않으므로 zip 두 개를 따로 내려받아 시스템 폴더에 푼다. */
      var pre = location.href.replace(/[^/]*$/, '');
      payload.assets = {
        'Machines/': pre + 'cores/bluemsx-Machines.zip',
        'Databases/': pre + 'cores/bluemsx-Databases.zip'
      };
      /* EJS 가 .rom/.dsk 를 디스크로 오인해 .cue 를 만들어 넘기지 않도록 */
      payload.noCue = true;
    }
    /* 한글 패치 아케이드 롬: 같은 파일을 system/fbneo/patched 폴더에도 넣어
       FBNeo가 체크섬을 무시하고 열도록 한다 (S.patch 는 실패 뒤 다시 시도할 때만) */
    if (S.patch && (sys.id === 'arcade' || sys.id === 'neogeo') && rom.blob) {
      payload.patch = rom.blob; payload.patchName = fullNameOf(rom);
    }
    if (bios && bios.blob) { payload.bios = bios.blob; payload.biosName = bios.name || 'bios.bin'; }
    if (rom.parent) { payload.parent = rom.parent; payload.parentName = rom.parentName || 'parent.zip'; }
    var ready;
    if (rom.blob) { payload.blob = rom.blob; ready = Promise.resolve(payload); }
    else if (rom.url) { ready = Promise.resolve(payload); }
    else { ready = Promise.reject(new Error('롬 데이터가 없습니다')); }

    frame.addEventListener('load', function () {
      if (token === S.tok && S.pending && frame === S.frame) postToFrame(S.pending);
    });
    ready.then(function (msg) {
      if (token !== S.tok || !S.frame) return;
      bootStep('에뮬레이터 코어 로딩 중…');
      S.pending = msg;
      postToFrame(msg);
    }).catch(function (err) {
      bootFail('롬을 열지 못했습니다', (err && err.message) || '알 수 없는 오류');
    });

    clearTimeout(S.bootTimer);
    S.bootTimer = setTimeout(function () {
      if (token === S.tok && S.running && id('pa9-boot') && !id('pa9-boot').hidden) {
        bootFail('게임 화면이 뜨지 않았습니다', '코어 로딩이 55초를 넘었습니다. 네트워크가 느리거나 이 기종의 코어가 실행되지 않을 수 있습니다.');
      }
    }, 55000);

    if (sys.threads && !THREADS_OK) status(sys.ko + ' · 스레드 코어라 이 페이지에서는 실행되지 않습니다', false);
  }

  function frameDoc() {
    return '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">' +
      '<style>' +
      'html,body{margin:0;height:100%;background:#000;overflow:hidden;' +
      'font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#cfe9d5}' +
      '#game{width:100%;height:100%;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden}' +
      '#game>div{height:100%!important;width:100%!important}' +
      /* v1.28 — the picture is stretched onto the glass, never letterboxed */
      '#game canvas{width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;object-fit:fill;object-position:0 0}' +
      '.ejs_menu_bar,.ejs_virtualGamepad_open,.ejs_virtualGamepad_parent,.ejs_menu_button{display:none!important}' +
      'body.pa9-adv .ejs_menu_bar{display:flex!important}' +
      '</style><script src="pa-fps-v125.js?v=125"><\/script>' +
      '<script src="pa-stream-v135.js?v=138"><\/script></head><body><div id="game"></div><script>(function(){' +
      'var post=function(t,d){try{parent.postMessage({pa9:t,detail:d||""},"*")}catch(e){}};' +
      'var MAP={B:0,Y:1,SELECT:2,START:3,UP:4,DOWN:5,LEFT:6,RIGHT:7,A:8,X:9,L:10,R:11,L2:12,R2:13,L3:14,R3:15};' +
      'var put=function(b,d){var e=window.EJS_emulator;if(!e||!e.gameManager)return false;var i=MAP[b];' +
      'if(i==null)return false;try{e.gameManager.simulateInput(0,i,d?1:0);return true}catch(err){return false}};' +
      'var AXL={L:[16,17,18,19],R:[20,21,22,23]};' +
      'var axis=function(s,x,y){var e=window.EJS_emulator;if(!e||!e.gameManager)return;var a=AXL[s]||AXL.L;'
      +'try{var v=Math.max(-1,Math.min(1,x||0)),w=Math.max(-1,Math.min(1,y||0));'
      +'e.gameManager.simulateInput(0,a[0],v>0?Math.round(32767*v):0);'
      +'e.gameManager.simulateInput(0,a[1],v<0?Math.round(-32767*v):0);'
      +'e.gameManager.simulateInput(0,a[2],w>0?Math.round(32767*w):0);'
      +'e.gameManager.simulateInput(0,a[3],w<0?Math.round(-32767*w):0);}catch(err){}};' +
      'var started=false,objUrl="",booted=false,contentBad=0;' +
      // 코어가 컨텐츠를 못 열었는지 알아보는 문구 — 브라운관에 RetroArch 메뉴만 뜨는 경우
      'var badRe=/failed to load content|content load failed|failed to open content|romset is unknown|unknown romset|failed to load game|not a valid (rom|iso|cd|disc|image)|invalid (rom|iso|cd|disc|image)|failed to start/i;' +
      '["log","warn","error"].forEach(function(k){var o=console[k];console[k]=function(){try{var m=Array.prototype.join.call(arguments," ");if(badRe.test(m))contentBad=1}catch(e){}return o.apply(console,arguments)}});' +
      'function begin(o){if(booted)return;booted=true;' +
      'if(objUrl){try{URL.revokeObjectURL(objUrl)}catch(e){}objUrl=""}' +
      'var src=o.url||"";' +
      'if(o.blob){try{objUrl=URL.createObjectURL(o.blob);src=objUrl}catch(e){post("error","롬 파일을 열지 못했습니다: "+((e&&e.message)||e));return}}' +
      'if(!src){post("error","롬 데이터가 비어 있습니다");return}' +
      // BIOS·부모 롬은 '이름을 그대로' 시스템 폴더에 먼저 넣는다 (EJS_biosUrl 은 File 을 받으면 멈춘다)
      'try{var EF={};if(o.bios){EF[o.biosName||"bios.bin"]=URL.createObjectURL(new Blob([o.bios]))}' +
      'if(o.parent){EF[o.parentName||"parent.zip"]=URL.createObjectURL(new Blob([o.parent]))}' +
      'if(o.patch){EF["fbneo/patched/"+(o.patchName||"rom.zip")]=URL.createObjectURL(new Blob([o.patch]))}' +
      'if(o.assets){for(var ak in o.assets)EF[ak]=o.assets[ak]}' +
      'if(Object.keys(EF).length)window.EJS_externalFiles=EF}catch(e){}' +
      'if(o.paths)try{window.EJS_paths=o.paths}catch(e){}' +
      'if(o.noCue)window.EJS_disableCue=true;' +
      /* v1.35 — the archive is on the disk already; the core gets it pushed in
         from there. downloadRom is wrapped as soon as the EJS instance exists,
         which is before its core has finished loading. */
      'window.PA_HOOK={blob:o.blob||null,name:o.fileName||o.name||"ROM",used:false,onStage:function(t){post("stage",t)}};' +
      'var PAOFF="";try{PAOFF=(window.parent&&window.parent.location.search)||""}catch(e){}' +
      'if(window.PA_STREAM&&o.blob&&!/[?&]pa=off/.test(PAOFF)){var n=0;(function look(){var e=window.EJS_emulator;' +
      'if(!e){if(++n<4000)setTimeout(look,10);return;}' +
      'var P=e.constructor&&e.constructor.prototype;if(!P||P.__paStream)return;P.__paStream=true;' +
      'var orig=P.downloadRom;' +
      'P.downloadRom=function(){var self=this,cur=window.PA_HOOK;' +
      'if(!cur||cur.used||!cur.blob||!self.gameManager||!self.gameManager.FS){return orig.call(self)}' +
      'cur.used=true;' +
      'return window.PA_STREAM.mount(self,cur.blob,{name:cur.name,onStage:cur.onStage})' +
      '.then(function(r){if(r&&r.fallback){cur.blob=null;return orig.call(self)}' +
      'self.fileName=r.fileName;try{self.config.gameUrl="game"}catch(e){}' +
      'post("stage","롬을 코어에 넣었습니다 · 코어 부팅 중…");return null})' +
      '.catch(function(err){if(cur.blob&&cur.blob.size>67108864&&o.core==="yabause"){post("error",err.message||"디스크 읽기 실패");return new Promise(function(){})}cur.blob=null;return orig.call(self)})};})();}' +
      'window.EJS_player="#game";window.EJS_core=o.core;window.EJS_gameUrl=src;' +
      'window.EJS_pathtodata="' + CDN + '";window.EJS_startOnLoaded=true;' +
      'window.EJS_threads=!!o.threads;window.EJS_color="' + ACCENT + '";' +
      'window.EJS_volume=0.6;window.EJS_gameName=o.fileName||o.name||"ROM";' +
      'var OPT={"virtual-gamepad":"disabled"};if(o.opt){for(var ok in o.opt)OPT[ok]=o.opt[ok]}' +
      'window.EJS_defaultOptions=OPT;' +
      'post("stage","에뮬레이터 코어 로딩 중…");' +
      'var s=document.createElement("script");s.src="' + CDN + 'loader.js";' +
      's.onload=function(){post("stage","에뮬레이터 시작 중…");watch()};' +
      's.onerror=function(){post("error","EmulatorJS 로더를 내려받지 못했습니다 (네트워크 확인)");};' +
      'document.body.appendChild(s);' +
      '}' +
      /* v1.28 — the picture fills the glass.
         The core draws into the whole canvas buffer at the game's own aspect, so
         the black bands are part of the frame and CSS cannot stretch them away.
         Give the canvas a box with exactly that aspect (the core's own
         getVideoDimensions("aspect")), then scale the box onto the glass: the
         frame is drawn edge to edge and the transform only widens or lengthens
         it, so all four sides reach the glass and the five glass layers keep
         their one shared corner. */
      /* v1.30 — the band the CORE draws inside its own frame (DOS only).
         《노노무라 병원 사람들》 is a 640×480 mode whose picture is 640×400, so
         dosbox_pure hands out a frame with 40 black rows at the top and 40 at the
         bottom and v1.28's stretch could not reach them (the live page showed the
         title starting 22px below the glass). Nothing the core reports says how
         tall that band is, so the frame is looked at once: an EJS screenshot, the
         black rows/columns along its edges, the smaller of the two sides, and
         only between 2% and 15%. The canvas is then drawn 1/(1-2b) larger than the
         glass and shifted by the band, which leaves the emulated screen — not the
         frame — edge to edge. */
      'window.PA_BAND=window.PA_BAND||{key:"",tries:0,x:0,y:0,busy:false,done:false,last:0};' +
      'function band(fw,fh,gm){var B=window.PA_BAND,k=fw+"x"+fh;' +
      'if(!fw||!fh||B.busy)return;' +
      'if(B.key!==k){B.key=k;B.tries=0;B.x=0;B.y=0;B.done=false;}' +
      'if(B.done||B.tries>=6)return;' +
      'if(Date.now()-B.last<2500)return;B.last=Date.now();B.tries++;B.busy=true;' +
      'if(!gm.screenshot||!window.createImageBitmap){B.busy=false;return;}' +
      'function settle(){B.busy=false;}' +
      'Promise.resolve().then(function(){return gm.screenshot()}).then(function(b){' +
      'if(!b||!b.length)return null;return createImageBitmap(new Blob([new Uint8Array(b)],{type:"image/png"}))})' +
      '.then(function(bm){if(!bm){settle();return}var cv=document.createElement("canvas");' +
      'cv.width=bm.width;cv.height=bm.height;var cx=cv.getContext("2d",{willReadFrequently:true});' +
      'cx.drawImage(bm,0,0);var d=cx.getImageData(0,0,bm.width,bm.height).data;' +
      'function lit(x,y){var i=(y*bm.width+x)*4;return (d[i]+d[i+1]+d[i+2])>24}' +
      'function rl(y){for(var x=0;x<bm.width;x+=2)if(lit(x,y))return true;return false}' +
      'function cl(x){for(var y=0;y<bm.height;y+=2)if(lit(x,y))return true;return false}' +
      'var t=0,bo=0,l=0,r=0;' +
      'while(t<bm.height&&!rl(t))t++;while(bo<bm.height&&!rl(bm.height-1-bo))bo++;' +
      'while(l<bm.width&&!cl(l))l++;while(r<bm.width&&!cl(bm.width-1-r))r++;' +
      'function fr(a,b,full){var v=Math.min(a,b)/full;return (v>=0.02&&v<=0.15)?v:0}' +
      'var empty=(t>=bm.height||bo>=bm.height),bx=fr(l,r,bm.width),by=fr(t,bo,bm.height);' +
      'bm.close&&bm.close();if(B.key!==k){settle();return}if(empty){settle();return}' +
      'B.x=bx;B.y=by;B.done=true;window.PA_FIT_KEY="";fit();settle()})' +
      '.catch(function(){settle()});}' +
      'function fit(){var e=window.EJS_emulator,c=document.querySelector("#game canvas");if(!e||!c)return;' +
      'var W=document.documentElement.clientWidth||document.body.clientWidth,H=document.documentElement.clientHeight||document.body.clientHeight;' +
      'if(!W||!H)return;var A=0,fw=0,fh=0,gm=e.gameManager;' +
      'try{A=gm.getVideoDimensions("aspect");fw=gm.getVideoDimensions("width");fh=gm.getVideoDimensions("height")}catch(err){}' +
      'if(fw&&fh&&/dos/i.test(String(window.EJS_core||"")))band(fw,fh,gm);' +
      'var bx=window.PA_BAND.x,by=window.PA_BAND.y;' +
      'var ok=A&&isFinite(A)&&A>0.2&&A<5,cw=W,ch=H;if(ok){if(W/H>A)cw=H*A;else ch=W/A;}' +
      'var sx=W/(cw*(1-2*bx)),sy=H/(ch*(1-2*by)),tx=-bx*cw*sx,ty=-by*ch*sy;' +
      'var key=[Math.round(W),Math.round(H),ok?A.toFixed(4):"x",cw.toFixed(2),ch.toFixed(2),bx.toFixed(4),by.toFixed(4)].join("|");' +
      'if(key===window.PA_FIT_KEY)return;window.PA_FIT_KEY=key;var s=c.style;' +
      's.setProperty("position","absolute","important");s.setProperty("left","0","important");s.setProperty("top","0","important");' +
      's.setProperty("margin","0","important");' +
      's.setProperty("width",cw.toFixed(2)+"px","important");s.setProperty("height",ch.toFixed(2)+"px","important");' +
      's.setProperty("max-width","none","important");s.setProperty("max-height","none","important");' +
      's.setProperty("object-fit","fill","important");s.setProperty("object-position","0 0","important");' +
      's.setProperty("transform-origin","0 0","important");' +
      's.setProperty("transform",(bx||by)?"translate("+tx.toFixed(2)+"px,"+ty.toFixed(2)+"px) scale("+sx.toFixed(5)+","+sy.toFixed(5)+")":"scale("+sx.toFixed(5)+","+sy.toFixed(5)+")","important");}' +
      'window.addEventListener("resize",function(){setTimeout(fit,60)});' +
      'setInterval(function(){if(started)fit()},2000);' +
      'function watch(){var n=0;var t=setInterval(function(){' +
      'var e=window.EJS_emulator,c=document.querySelector("#game canvas");' +
      'if(e&&e.failedToStart&&!started){started=true;clearInterval(t);' +
      'post("failed","코어가 게임을 시작하지 못했습니다");return}' +
      // e.started 는 코어가 첫 프레임을 실제로 그렸을 때만 true — 캔버스 크기만 보지 않는다
      'if(e&&e.started&&c&&c.width>0&&!started){started=true;clearInterval(t);try{e.toggleVirtualGamepad(false)}catch(err){}' +
      'fit();setTimeout(fit,250);setTimeout(fit,1200);' +
      /* the FPS badge: count the frames this canvas really paints, report twice a second */
      'try{window.PA_FPS.meter(window,function(v,m,low){post("fps",{v:v,m:m,low:low})})}catch(err){}' +
      'var dims=c.width+"x"+c.height;if(contentBad){post("failed","코어는 켜졌지만 게임 콘텐츠를 열지 못했습니다");return}' +
      // 프레임이 그려졌어도 RetroArch 메뉴만 뜨는 경우가 있다: 저장 상태 크기가 0이면 콘텐츠가 없다
      'setTimeout(function(){var ok=1;try{var si=String(e.gameManager.functions.saveStateInfo()).split("|");ok=(si[2]==="1")?1:0}catch(err){ok=1}' +
      'post(ok?"started":"nofeed",ok?dims:"게임 콘텐츠가 로드되지 않았습니다");},1300);return}' +
      'if(++n>1200){clearInterval(t);if(!started)post("failed","코어가 제한 시간 안에 시작되지 않았습니다")}' +
      '},250)}' +
      'window.addEventListener("message",function(ev){var d=ev.data||{};' +
      'if(d.pa9t==="rom"){begin(d);return}' +
      'if(d.pa9t!=="cmd")return;' +
      'if(d.cmd==="input"){put(d.b,!!d.d);return}' +
      'if(d.cmd==="axis"){axis(d.s,d.x,d.y);return}' +
      'var e=window.EJS_emulator;if(!e)return;' +
      'if(d.cmd==="pause"){try{e.pause()}catch(err){}}' +
      'else if(d.cmd==="resume"){try{e.play()}catch(err){}}' +
      'else if(d.cmd==="restart"){try{e.gameManager.restart();post("restarted","")}catch(err){}}' +
      'else if(d.cmd==="savestate"){var st=null;try{st=e.gameManager.getState()}catch(err){}' +
      'if(st&&st.length)post("state",{data:st,name:d.name||""});else post("state-none","")}' +
      'else if(d.cmd==="loadstate"){try{e.gameManager.loadState(new Uint8Array(d.data));post("state-loaded","")}catch(err){post("state-none","")}}' +
      'else if(d.cmd==="sound"){try{var off=!!(e.muted||e.volume===0);' +
      'if(off){if(!e.volume)e.volume=0.6;e.setVolume(e.volume||0.6)}else{e.setVolume(0)}' +
      'post("sound",off?"on":"off")}catch(err){}}' +
      'else if(d.cmd==="adv"){document.body.classList.add("pa9-adv");try{e.menu.open(true)}catch(err){}}' +
      'else if(d.cmd==="advoff"){document.body.classList.remove("pa9-adv");try{e.menu.close()}catch(err){}}' +
      '});' +
      'post("hello","");' +
      'window.addEventListener("error",function(e){post("error",(e&&e.message)||"script error")},true);' +
      'window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason,m=(r&&(r.message||r.name))||String(r||"");' +
      'if(String(m).toLowerCase().indexOf("wake lock")>=0||String(m).toLowerCase().indexOf("wakelock")>=0){e.preventDefault();}});' +
      '})();<\/script></body></html>';
  }

  function postToFrame(m) {
    if (!S.frame || !S.frame.contentWindow) return;
    try { S.frame.contentWindow.postMessage(m, '*'); } catch (e) {}
  }
  function cmd(c, data) {
    var m = { pa9t: 'cmd', cmd: c };
    if (data) { for (var k in data) m[k] = data[k]; }
    postToFrame(m);
  }
  function pauseFrame() { if (S.paused) return; S.paused = true; cmd('pause'); renderFps(); }
  function resumeFrame() { if (!S.paused) return; S.paused = false; cmd('resume'); renderFps(); }

  function onMessage(e) {
    if (!S.frame || e.source !== S.frame.contentWindow) return;
    var d = e.data || {};
    if (!d.pa9) return;
    var det = d.detail;
    if (d.pa9 === 'hello') { if (S.pending) { postToFrame(S.pending); } return; }
    if (d.pa9 === 'fps') { var fd = det || {}; showFps(fd.v, fd.m, fd.low); return; }
    if (d.pa9 === 'stage') { bootStep(String(det || '')); status(String(det || ''), false); }
    else if (d.pa9 === 'started') { bootDone(det); }
    else if (d.pa9 === 'nofeed') {
      bootCheck('게임 화면을 확인해 주세요', '코어는 실행됐지만 게임 콘텐츠를 열지 못한 것 같습니다 · 화면에 RetroArch 메뉴가 보이면 파일·기종·BIOS를 확인해 주세요. [다시 시도]를 누르거나 [다른 기종으로 실행]으로 바꿔 보세요. [닫기]를 누르면 화면을 그대로 볼 수 있습니다.');
    }
    else if (d.pa9 === 'failed') {
      bootFail('게임 화면이 뜨지 않았습니다', (String(det || '코어가 게임을 시작하지 못했습니다')) +
        ' · [다시 시도]를 누르거나 [다른 기종으로 실행]으로 바꿔 보세요. 롬셋·BIOS·디스크 형식을 확인해 주세요.');
    }
    else if (d.pa9 === 'error') {
      if (id('pa9-boot') && !id('pa9-boot').hidden) bootFail('게임을 실행하지 못했습니다', String(det || '알 수 없는 오류'));
      else status('에뮬레이터 오류: ' + (det || '알 수 없는 오류'), false);
    }
    else if (d.pa9 === 'state') { saveStateToDb(det); }
    else if (d.pa9 === 'state-none') { status(COPY.none, false); }
    else if (d.pa9 === 'state-loaded') { status('세이브를 불러왔습니다', false); }
    else if (d.pa9 === 'restarted') { status('처음부터 다시 시작했습니다', false); }
    else if (d.pa9 === 'sound') { S.soundOn = (det === 'on'); renderSound(); status(S.soundOn ? '소리를 켰습니다' : '소리를 껐습니다', false); }
  }

  function destroyFrame() {
    S.tok++;
    S.pending = null;
    clearTimeout(S.bootTimer);
    if (S.frame) {
      try { S.frame.srcdoc = ''; } catch (e) {}
      if (S.frame.parentNode) S.frame.parentNode.removeChild(S.frame);
      S.frame = null;
    }
    S.running = false;
    S.fpsLive = false;
    renderFps();
    var stage = id('pa9-stage'); if (stage) { stage.innerHTML = ''; stage.hidden = true; }
    var idle = id('pa9-idle'); if (idle) idle.hidden = false;
    var cn = id('pa9-caution'); if (cn) cn.hidden = true;
    closeLib();
    bootHide();
    if (S.screen) S.screen.classList.remove('pa9-play');
    renderCtrl();
    fsLayoutLater();
  }

  function eject() {
    closeQuick(true);
    destroyFrame();
    S.rom = null;
    info();
    status('롬을 뺐습니다 · 새 롬을 넣어 주세요', false);
    sizeUp();
    if (isFull() && !S.running) syncFs();
  }

  function caution(sys, msg) {
    var box = id('pa9-caution'); if (!box) return;
    var t = id('pa9-caution-t'), b = id('pa9-caution-b');
    box.hidden = false;
    var idle = id('pa9-idle'); if (idle) idle.hidden = true;
    var tryBtn = id('pa9-caution-try'); if (tryBtn) tryBtn.hidden = true;
    if (t) t.textContent = sys.ko + ' · 안내';
    if (b) b.innerHTML = msg || '이 기종을 실행하려면 <b>도스·PSP 전용</b> 플레이어를 열어 주세요.';
    status(sys.ko + ' · 안내를 확인해 주세요', false);
  }

  /* ---------------- DOS · PSP → play-threads (needs COOP/COEP) ---------------- */
  function saveHandoff(rom, sys, name) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(DB_HANDOFF, 'readwrite');
        t.objectStore(DB_HANDOFF).put({
          id: 'handoff', sys: sys.id, name: name || rom.name || 'game',
          size: rom.size || (rom.blob && rom.blob.size) || 0, added: Date.now(), blob: rom.blob
        });
        t.oncomplete = function () { res(); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }
  function handoff(sys, rom) {
    if (!rom || !rom.blob) {
      status(sys.ko + ' · 롬 파일을 직접 골라 주세요', false);
      caution(sys, '<b>' + esc(sys.ko) + '</b>는 스레드 전용 코어라 <b>도스·PSP 전용 플레이어</b>에서 실행됩니다. ' +
        '아래 [도스·PSP 전용]을 누르면 전용 화면이 열리고 거기서 롬을 고를 수 있습니다.');
      return;
    }
    S.rom = rom; S.sys = sys.id;
    renderSys();
    /* 확장자를 살려서 넘긴다 — 도스 코어는 .exe/.com 을 알아봐야 실행한다 */
    var fullName = fullNameOf(rom);
    status(sys.ko + ' · 전용 스레드 플레이어로 엽니다…', true);
    bootShow('전용 플레이어로 이동합니다', sys.ko + ' 코어는 브라우저 스레드(SharedArrayBuffer)가 필요해 전용 화면에서 실행합니다');
    saveHandoff(rom, sys, fullName).then(function () {
      location.href = './play-threads/?sys=' + encodeURIComponent(sys.id) +
        '&name=' + encodeURIComponent(fullName) + '&go=1';
    }).catch(function () {
      bootHide();
      caution(sys, '롬을 넘기지 못했습니다(브라우저 저장 공간 문제일 수 있습니다). ' +
        '<b>[도스·PSP 전용]</b>을 눌러 전용 화면에서 파일을 직접 골라 주세요.');
    });
  }
  function switchToMame() {
    var rom = S.rom;
    if (!rom) return;
    closeQuick(true);
    status('MAME 2003 PLUS 코어로 다시 실행합니다', true);
    launch({ sys: 'mame', name: rom.name, fileName: fullNameOf(rom), blob: rom.blob, url: rom.url, size: rom.size, id: rom.id }, true);
  }

  function status(text, sticky) {
    var osd = id('pa9-osd'); if (!osd) return;
    clearTimeout(S.osdTimer);
    if (!text) { osd.classList.remove('show'); osd.textContent = ''; return; }
    osd.textContent = text;
    osd.classList.add('show');
    if (!sticky) S.osdTimer = setTimeout(function () { if (osd) osd.classList.remove('show'); }, 6000);
  }

  /* ---------------- boot progress on the tube ---------------- */
  function bootShow(title, sub) {
    var b = id('pa9-boot'); if (!b) return;
    b.hidden = false;
    b.classList.remove('fail');
    var h = id('pa9-boot-h'), t = id('pa9-boot-t'), a = id('pa9-boot-a'), x = id('pa9-boot-x');
    if (h) h.textContent = title || '롬 불러오는 중…';
    if (t) t.textContent = sub || '';
    if (a) a.hidden = true;
    if (x) x.hidden = true;
  }
  function bootStep(text) {
    var b = id('pa9-boot');
    if (!b || b.hidden || b.classList.contains('fail')) return;
    var t = id('pa9-boot-t');
    var h = id('pa9-boot-h'); if (h) h.textContent = '롬을 실행하고 있습니다';
    if (t) t.textContent = text || '';
  }
  /* ---------------- live FPS badge ----------------
     The number comes from inside the frame (pa-fps-v125.js counts the frames the
     core paints on the canvas); this side only shows it in the corner of the
     glass. A tap hides it, 메뉴 › 프레임 수치 brings it back, and the choice is
     remembered per browser. */
  var LS_FPS = 'pa9.fps';
  function fpsWanted() { try { return localStorage.getItem(LS_FPS) !== '0'; } catch (e) { return true; } }
  function renderFps() {
    var b = id('pa9-fps');
    if (!b) return;
    b.setAttribute('data-on', (fpsWanted() && S.running && S.fpsLive && !S.paused) ? '1' : '0');
  }
  function toggleFps() {
    var want = !fpsWanted();
    try { localStorage.setItem(LS_FPS, want ? '1' : '0'); } catch (e) {}
    var q = id('pa9-q-fps');
    if (q) q.textContent = (want ? '📺 프레임 수치 숨기기' : '📺 프레임 수치 표시');
    renderFps();
    status(want ? '프레임 수치를 표시합니다' : '프레임 수치를 숨겼습니다 · 메뉴에서 다시 켤 수 있어요', false);
  }
  function showFps(fps, mode, low) {
    var b = id('pa9-fps');
    if (!b) return;
    var n = b.querySelector('b');
    if (n) n.textContent = Number(fps) > 0 ? String(fps) : '--';
    b.setAttribute('data-mode', mode === 'raf' ? 'raf' : 'canvas');
    b.setAttribute('data-low', low ? '1' : '0');
    b.title = (mode === 'raf' ? '화면 주사율(rAF) 근사값' : '게임 캔버스 프레임 기준') +
      ' · 누르면 숨김 (메뉴에서 다시 켜기)';
  }

  function bootDone(det) {
    clearTimeout(S.bootTimer);
    var b = id('pa9-boot'); if (!b) return;
    hideSoon(b, 260);
    S.fpsLive = true;
    renderFps();
    var sy = S.rom ? sysOf(S.rom.sys) : null;
    status('실행 중 · ' + (S.rom ? S.rom.name : 'ROM') + (sy ? ' / ' + sy.ko : '') +
      (isFull() ? ' · 아래 터치 패드로 조작하세요' : ' · [전체화면]으로 크게 플레이'), false);
    renderCtrl();
    if (sy && (sy.id === 'arcade' || sy.id === 'neogeo')) {
      setTimeout(function () {
        status('롬셋·한글 패치 롬에서 오류가 뜨면 위쪽 [MAME로 실행]을 눌러 주세요', false);
      }, 2600);
    }
    fsLayoutLater();
  }
  function hideSoon(el, ms) {
    setTimeout(function () { if (el) el.hidden = true; }, ms);
  }
  function bootFail(title, reason) {
    clearTimeout(S.bootTimer);
    var b = id('pa9-boot'); if (!b) return;
    b.hidden = false;
    b.classList.add('fail');
    var h = id('pa9-boot-h'), t = id('pa9-boot-t'), a = id('pa9-boot-a'), x = id('pa9-boot-x');
    if (h) h.textContent = title || '게임을 실행하지 못했습니다';
    if (t) t.textContent = reason || '';
    if (a) a.hidden = false;
    if (x) x.hidden = false;
    var pb = id('pa9-boot-patch');
    if (pb) pb.hidden = !(S.rom && (S.rom.sys === 'arcade' || S.rom.sys === 'neogeo') && !!S.rom.blob && !S.patch);
    status((title || '실행 실패') + ' · ' + (reason || ''), false);
    renderCtrl();
  }
  function bootHide() {
    clearTimeout(S.bootTimer);
    var b = id('pa9-boot'); if (b) { b.hidden = true; b.classList.remove('fail'); }
  }
  /* 첫 프레임은 나왔는데 콘텐츠가 없다고 판단된 경우 — "실행 중" 대신 확인 안내 */
  function bootCheck(title, reason) {
    bootFail(title, reason);
    status('게임 화면을 확인해 주세요 · RetroArch 메뉴가 보이면 [다른 기종으로 실행]을 눌러 보세요', false);
  }

  function openSysPick() {
    var p = id('pa9-syspick'); if (!p) return;
    renderSys();
    p.hidden = false;
  }

  /* ---------------- Korean quick menu ---------------- */
  function openQuick() {
    var q = id('pa9-quick'); if (!q || !S.running) return;
    var m = id('pa9-q-mame');
    var arc = !!(S.rom && (S.rom.sys === 'arcade' || S.rom.sys === 'neogeo'));
    if (m) m.hidden = !arc;
    var qn = id('pa9-q-note'); if (qn) qn.hidden = !arc;
    S.quick = true;
    q.hidden = false;
    renderSound();
    var fq = id('pa9-q-fps');
    if (fq) fq.textContent = fpsWanted() ? '📺 프레임 수치 숨기기' : '📺 프레임 수치 표시';
    if (S.paused === false) { S.paused = true; cmd('pause'); }
  }
  function closeQuick(silent) {
    var q = id('pa9-quick');
    if (q) q.hidden = true;
    var was = S.quick;
    S.quick = false;
    if (!silent && was && S.running && S.paused) { S.paused = false; cmd('resume'); }
    cmd('advoff');
  }
  function renderSound() {
    var b = id('pa9-q-sound');
    if (b) b.innerHTML = S.soundOn ? '🔊 소리 끄기' : '🔇 소리 켜기';
  }
  function quickAction(q) {
    if (q === 'resume') { closeQuick(); return; }
    if (q === 'restart') { cmd('restart'); closeQuick(); return; }
    if (q === 'other') { closeQuick(true); openSysPick(); return; }
    if (q === 'save') { cmd('savestate', { name: (S.rom && S.rom.name) || 'rom' }); closeQuick(); return; }
    if (q === 'load') { loadStateFromDb(); closeQuick(); return; }
    if (q === 'sound') { cmd('sound'); renderSound(); return; }
    if (q === 'fps') { toggleFps(); closeQuick(); return; }
    if (q === 'eject') { closeQuick(true); eject(); return; }
    if (q === 'mame') { closeQuick(true); switchToMame(); return; }
    if (q === 'adv') { closeQuick(true); cmd('adv'); status('고급 에뮬 설정 · 원본 메뉴를 열었습니다', false); return; }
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

  /* ---------------- fullscreen: the whole television set ---------------- */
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
    if (on && !S.wasFull) status('');
    S.wasFull = on;
    s.classList.toggle('pa9-fs', on);
    document.body.classList.toggle('pa9-lock', on);
    renderCtrl();
    sizeUp();
    fsLayout();
  }

  /* ---------------- fullscreen geometry: the real tube in the room photo ----------------
     The room background is a photograph; everything in it is addressed as a fraction of
     that photo. scr is the tube's screen, body the whole Sony set around it (measured on
     the file). In fullscreen the photo is blown up on #screen itself, so the set fills the
     stage, and the live glass is pinned exactly on scr — the picture stays 4:3 inside it. */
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

  function roomPhotoUrl(el) {
    var art = el && el.parentElement, n = 0;
    while (art && n++ < 6) {
      if ((' ' + (art.className || '') + ' ').indexOf(' room-art ') >= 0) break;
      art = art.parentElement;
    }
    if (!art) return '';
    var bg = '';
    try { bg = getComputedStyle(art).backgroundImage || ''; } catch (e) { bg = ''; }
    return /^url\(/i.test(bg) ? bg : '';
  }

  /* v1.29 — landscape, touch screen: the handheld geometry.
     The glass is fitted to the centre column FIRST and the two grips are made
     out of exactly the pixels that are left, so a controller can never be drawn
     over the tube. Returns null whenever the old (portrait / desktop) layout has
     to run, which is every case but a phone held sideways with a game running. */
  var LAP_Q = '(orientation: landscape) and (any-pointer: coarse), (orientation: landscape) and (max-height: 540px)';
  function lapOn() {
    var m = false;
    try { m = window.matchMedia(LAP_Q).matches; } catch (e) { m = false; }
    if (m) return true;
    try {
      return window.matchMedia('(orientation: landscape)').matches &&
             navigator.maxTouchPoints > 0 && window.innerHeight <= 540;
    } catch (e) { return false; }
  }
  /* 0 = not this layout, 1 = handheld with two grips, 2 = pad hidden (the tube
     takes the whole screen: hiding the pad must never make the picture smaller) */
  function lapMode() {
    if (!lapOn()) return 0;
    var s = id('screen');
    if (!s || !s.classList.contains('pa9-play')) return 0;
    var pad = id('pa9-pad');
    return (pad && pad.hasAttribute('hidden')) ? 2 : 1;
  }
  function lapGeom(sr, P, mode) {
    var W = sr.width, H = sr.height;
    if (!W || !H) return null;
    var caspect = (P.scr[2] * P.w) / (P.scr[3] * P.h);   /* the tube's own shape */
    if (mode === 2) {
      /* the pad is hidden: the tube gets everything but the tools strip at the
         top, which has to stay above the picture (and clickable) */
      var tb = Math.round(Math.max(24, Math.min(34, H * 0.085)));
      var g0 = Math.min(W - 12, (H - tb - 12) * caspect);
      if (!(g0 > 200)) return null;
      var g0h = g0 / caspect;
      return { gx: (W - g0) / 2, gy: tb + (H - tb - g0h) / 2, gw: g0, gh: g0h,
               l: 0, r: 0, t: tb, b: 0 };
    }
    var t = Math.round(Math.max(22, Math.min(34, H * 0.085)));   /* tools band   */
    var b = Math.round(Math.max(22, Math.min(32, H * 0.075)));   /* SELECT/START */
    var side0 = Math.round(Math.min(196, Math.max(96, W * 0.19)));
    var ch = H - t - b;
    var gw = Math.min(W - 2 * side0 - 12, (ch - 12) * caspect);
    if (!(gw > 200)) return null;
    var gh = gw / caspect;
    var side = (W - gw) / 2;
    if (side < 84) return null;
    return { gx: side, gy: t + (ch - gh) / 2, gw: gw, gh: gh, l: side, r: side, t: t, b: b };
  }
  function lapVars(wrap, L) {
    if (!wrap) return;
    if (!L) {
      wrap.style.removeProperty('--lap-l');
      wrap.style.removeProperty('--lap-r');
      wrap.style.removeProperty('--lap-t');
      wrap.style.removeProperty('--lap-b');
      wrap.removeAttribute('data-lap');
      return;
    }
    wrap.style.setProperty('--lap-l', L.l.toFixed(1) + 'px');
    wrap.style.setProperty('--lap-r', L.r.toFixed(1) + 'px');
    wrap.style.setProperty('--lap-t', L.t.toFixed(1) + 'px');
    wrap.style.setProperty('--lap-b', L.b.toFixed(1) + 'px');
    wrap.setAttribute('data-lap', '1');
  }

  function fsLayoutLater() { requestAnimationFrame(function () { fsLayout(); }); }
  function fsLayout() {
    var wrap = id('pa9'), s = id('screen'), box = id('pa9-box');
    if (!wrap || !s || !box) return;
    var plate = [id('pa9-tube'), $('.pa9-scan', wrap), $('.pa9-glare', wrap)], q;
    if (!isFull()) {
      s.style.backgroundImage = '';
      s.style.backgroundSize = '';
      s.style.backgroundPosition = '';
      s.style.backgroundRepeat = '';
      s.style.backgroundColor = '';
      box.style.left = box.style.top = box.style.width = box.style.height = '';
      box.style.clipPath = box.style.webkitClipPath = '';
      wrap.style.removeProperty('--pa9-rx');
      wrap.style.removeProperty('--pa9-ry');
      lapVars(wrap, null);
      var st = id('pa9-stage');
      if (st) { st.style.clipPath = st.style.webkitClipPath = ''; }
      for (q = 0; q < plate.length; q++) {
        if (plate[q]) plate[q].style.left = plate[q].style.top = plate[q].style.width = plate[q].style.height = '';
      }
      sizeUp();
      return;
    }
    var main = $('.pa9-main', wrap);
    if (!main) return;
    var tall = false;
    try { tall = window.matchMedia(TALL_Q).matches; } catch (e) { tall = false; }
    var P = tall ? PHOTO.tall : PHOTO.room;
    var sr = s.getBoundingClientRect(), mr = main.getBoundingClientRect();
    if (!sr.width || !mr.width) return;
    var barH = tall ? 38 : 52;
    var stageW = mr.width, stageH = Math.max(120, mr.height - barH);
    var ox = mr.left - sr.left, oy = mr.top - sr.top;
    /* the set itself has to fit the stage, with a little wall left around it so the
       top of the bevel never runs into the edge of the screen (v1.20).
       v1.21 portrait: the phone is much taller than the 4:3 glass, so fitting the whole
       set left the shelf of figures above the television in view. The set is drawn a
       little larger than the stage now (1.10), which crops the wall above and below —
       only the Trinitron bezel, glass, SONY logo and speaker stay on screen — while the
       glass (PHOTO.tall.scr, untouched) still fits the width. */
    var pad = tall ? 1.10 : 0.96;
    var k = Math.min(stageW * pad / (P.w * P.body[2]), stageH * pad / (P.h * P.body[3]));
    var iw = P.w * k, ih = P.h * k;
    var x0 = ox + stageW / 2 - (P.body[0] + P.body[2] / 2) * iw;
    var y0 = oy + stageH / 2 - (P.body[1] + P.body[3] / 2) * ih;
    /* v1.24: a very tall phone gave the centred photograph room above the set, so the
       shelf of figures over the television came into view. Keep the set's top edge at
       or above the stage top — the wall above is cropped, the glass stays whole. */
    var yTop = oy - P.body[1] * ih;
    if (y0 > yTop) y0 = yTop;
    /* v1.29 — a phone held sideways gets the handheld: the glass is fitted to the
       centre column first (fit-the-glass, not fit-the-set), then the room
       photograph is blown up around it so the real bezel still frames the
       picture, and whatever is left on each side becomes a grip. */
    var lm = lapMode();
    var L = lm ? lapGeom(sr, P, lm) : null;
    lapVars(wrap, L);
    if (L) {
      var k2 = L.gw / (P.scr[2] * P.w);
      iw = P.w * k2; ih = P.h * k2;
      x0 = L.gx - P.scr[0] * iw;
      y0 = L.gy - P.scr[1] * ih;
    }
    var url = roomPhotoUrl(s);
    if (url) s.style.backgroundImage = url;
    s.style.backgroundColor = '#06080b';
    s.style.backgroundSize = iw.toFixed(1) + 'px ' + ih.toFixed(1) + 'px';
    s.style.backgroundPosition = x0.toFixed(1) + 'px ' + y0.toFixed(1) + 'px';
    s.style.backgroundRepeat = 'no-repeat';
    var gx = x0 + P.scr[0] * iw, gy = y0 + P.scr[1] * ih;
    var gw = P.scr[2] * iw, gh = P.scr[3] * ih;
    for (q = 0; q < plate.length; q++) {
      if (!plate[q]) continue;
      plate[q].style.left = gx.toFixed(1) + 'px';
      plate[q].style.top = gy.toFixed(1) + 'px';
      plate[q].style.width = Math.round(gw) + 'px';
      plate[q].style.height = Math.round(gh) + 'px';
    }
    /* v1.27 — the picture area is the glass rectangle itself. Up to v1.26 it was
       the largest 4:3 box inside the glass, so on a wide photo glass the picture
       sat in a dark ring and its own rounded corner drew a second curve inside
       the glass's; on a bright screen the two edges read as one picture poking
       out of another. The tube, the box, the picture, the scanlines and the
       reflection now share this one rectangle and one corner, written as pixels
       so every layer carries exactly the same curve. */
    box.style.left = gx.toFixed(1) + 'px';
    box.style.top = gy.toFixed(1) + 'px';
    box.style.width = Math.round(gw) + 'px';
    box.style.height = Math.round(gh) + 'px';
    var rx = Math.max(2, gw * 0.12), ry = Math.max(2, gh * 0.15);
    wrap.style.setProperty('--pa9-rx', rx.toFixed(1) + 'px');
    wrap.style.setProperty('--pa9-ry', ry.toFixed(1) + 'px');
    var stage = id('pa9-stage');
    if (stage) { stage.style.clipPath = stage.style.webkitClipPath = ''; }
    sizeUp();
  }

  function sizeUp() {
    var wrap = id('pa9'); if (!wrap) return;
    var box = id('pa9-box');
    var r = (box || wrap).getBoundingClientRect();
    var w = r.width || 0, h = r.height || 0;
    var full = isFull();
    var size = (w && w < 260) || (h && h < 200) || (full && h && h < 250)
      ? 's'
      : ((w && w < 460) || (h && h < 340) ? 'm' : 'l');
    wrap.setAttribute('data-size', size);
  }

  function renderCtrl() {
    var running = S.running && !S.handed;
    var save = id('pa9-save'), ej = id('pa9-eject'), me = id('pa9-menu'), ex = id('pa9-exit'), fu = id('pa9-full');
    var coreBtn = id('pa9-core');
    var arcadeOn = !!(running && S.rom && (S.rom.sys === 'arcade' || S.rom.sys === 'neogeo'));
    if (coreBtn) coreBtn.hidden = !arcadeOn;
    if (save) save.hidden = !(running && S.rom && S.rom.blob && !S.rom.id);
    if (ej) ej.hidden = !running;
    if (me) me.hidden = !running;
    if (ex) ex.hidden = !isFull();
    if (fu) fu.hidden = isFull();
  }

  /* ---------------- browser-local rom shelf (IndexedDB) ---------------- */
  function openDb() {
    if (S.db) return Promise.resolve(S.db);
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, 3);
      r.onupgradeneeded = function () {
        var db = r.result;
        [DB_STORE, DB_STATES, DB_BIOS, DB_HANDOFF].forEach(function (n) {
          if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' });
        });
      };
      r.onsuccess = function () { S.db = r.result; res(S.db); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function dbAll(store) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var r = db.transaction(store, 'readonly').objectStore(store).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { rej(r.error); };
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
  function dbGet(store, key) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var r = db.transaction(store, 'readonly').objectStore(store).get(key);
        r.onsuccess = function () { res(r.result || null); };
        r.onerror = function () { rej(r.error); };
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
  function libAll() { return dbAll(DB_STORE); }
  function findLib(rid) {
    if (!S.lib) return null;
    for (var i = 0; i < S.lib.length; i++) if (S.lib[i].id === rid) return S.lib[i];
    return null;
  }

  function renderLib() {
    var tools = id('pa9-lib'), inline = id('pa9-ilist'), n1 = id('pa9-lib-n'), n2 = id('pa9-t-lib-n');
    if (tools) tools.innerHTML = '<div class="pa9-note">불러오는 중…</div>';
    libAll().then(function (list) {
      list.sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
      S.lib = list;
      if (n1) n1.textContent = list.length;
      if (n2) n2.textContent = list.length;
      if (tools) {
        tools.innerHTML = list.length ? list.map(function (r) {
          return '<div class="pa9-librow"><b>' + esc(r.name) + '</b><span class="pa9-note">' + esc(sysOf(r.sys).ko) + ' · ' + fmtSize(r.size) + '</span>' +
            '<button type="button" class="pa9-chip" data-lib-play="' + esc(r.id) + '">실행</button>' +
            '<button type="button" class="pa9-chip" data-lib-del="' + esc(r.id) + '">삭제</button></div>';
        }).join('') : '<div class="pa9-note">아직 저장한 롬이 없습니다.</div>';
      }
      renderIdleLib();
    }).catch(function () {
      if (tools) tools.innerHTML = '<div class="pa9-note">이 브라우저에서는 보관함을 쓸 수 없습니다.</div>';
      var inline2 = id('pa9-ilist');
      if (inline2) inline2.innerHTML = '<div class="pa9-note">이 브라우저에서는 보관함을 쓸 수 없습니다.</div>';
    });
  }
  function renderIdleLib() {
    var inline = id('pa9-ilist'); if (!inline) return;
    var list = S.lib || [];
    var head = '<div class="pa9-il-top"><span class="pa9-il-h">내 보관함 (' + list.length + ') · 이 브라우저에만</span>' +
      '<button type="button" class="pa9-chip" id="pa9-il-back">← 돌아가기</button></div>';
    if (!list.length) {
      inline.innerHTML = head + '<div class="pa9-note">아직 저장한 롬이 없습니다 · 롬을 실행한 뒤 위쪽 [보관함 저장]을 누르면 여기에 남습니다.</div>';
      return;
    }
    inline.innerHTML = head + list.map(function (r) {
      return '<div class="pa9-librow"><b>' + esc(r.name) + '</b><span class="pa9-note">' + esc(sysOf(r.sys).ko) + ' · ' + fmtSize(r.size) + '</span>' +
        '<button type="button" class="pa9-chip go" data-lib-play="' + esc(r.id) + '">▶ 실행</button>' +
        '<button type="button" class="pa9-chip" data-lib-del="' + esc(r.id) + '">삭제</button></div>';
    }).join('');
  }
  function openLib() {
    var il = id('pa9-ilist'), idle = id('pa9-idle');
    if (!il || !idle) return;
    renderIdleLib();
    il.hidden = false;
    idle.classList.add('lib-open');
  }
  function closeLib() {
    var il = id('pa9-ilist'), idle = id('pa9-idle');
    if (il) il.hidden = true;
    if (idle) idle.classList.remove('lib-open');
  }

  function saveRom(rom) {
    if (!rom || !rom.blob) return;
    if (!rom.id) rom.id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    var rec = { id: rom.id, name: rom.name, full: fullNameOf(rom), sys: rom.sys, size: rom.size || rom.blob.size || 0, added: Date.now(), blob: rom.blob };
    dbPut(DB_STORE, rec).then(function () {
      renderLib();
      renderCtrl();
      status(COPY.save, true);
      openLib();
    }).catch(function (err) {
      status('보관함 저장 실패: ' + ((err && err.message) || '저장 공간이 부족합니다'), false);
    });
  }
  function saveCurrent() { if (S.rom) saveRom(S.rom); }

  /* ---------------- per-system BIOS (IndexedDB) ---------------- */
  function saveBios(f) {
    var sys = sysOf(S.sys);
    dbPut(DB_BIOS, { id: 'bios:' + sys.id, name: f.name, sys: sys.id, added: Date.now(), blob: f }).then(function () {
      renderBios();
      status(sys.ko + ' BIOS · ' + f.name + ' 저장됨', false);
    }).catch(function () { status('BIOS를 저장하지 못했습니다 · 저장 공간을 확인해 주세요', false); });
  }
  function clearBios() {
    var sys = sysOf(S.sys);
    dbDel(DB_BIOS, 'bios:' + sys.id).then(function () {
      renderBios();
      status(sys.ko + ' BIOS를 지웠습니다', false);
    }).catch(function () { status('BIOS를 지우지 못했습니다', false); });
  }
  function renderBios() {
    var n = id('pa9-bios-n'); if (!n) return;
    var sys = sysOf(S.sys);
    if (!sys.bios) { n.textContent = '이 기종은 필요 없음'; return; }
    dbGet(DB_BIOS, 'bios:' + sys.id).then(function (rec) {
      n.textContent = rec && rec.blob ? (rec.name + ' · ' + fmtSize(rec.blob.size)) : '없음';
    }).catch(function () { n.textContent = '없음'; });
  }

  function stateKey() {
    var r = S.rom;
    return 'st:' + (r ? (r.name + '|' + sysOf(r.sys).core) : 'rom');
  }
  function saveStateToDb(det) {
    if (!det || !det.data) return;
    var data = det.data;
    dbPut(DB_STATES, { id: stateKey(), name: (S.rom && S.rom.name) || 'rom', added: Date.now(), data: data }).then(function () {
      status('세이브 저장됨 · [메뉴] → [세이브 불러오기]로 복원할 수 있습니다', true);
    }).catch(function () { status('세이브를 저장하지 못했습니다', false); });
  }
  function loadStateFromDb() {
    dbGet(DB_STATES, stateKey()).then(function (rec) {
      if (!rec) { status(COPY.none, false); return; }
      cmd('loadstate', { data: rec.data });
      S.paused = false;
    }).catch(function () { status('세이브를 불러오지 못했습니다', false); });
  }

  function delRom(rid) {
    if (!rid) return;
    if (!window.confirm('이 보관함에서 롬을 삭제할까요? (기기의 원본 파일은 그대로 남습니다)')) return;
    dbDel(DB_STORE, rid).then(function () { renderLib(); status('보관함에서 삭제했습니다', false); }).catch(function () { status('삭제하지 못했습니다', false); });
  }

  /* ---------------- boot ---------------- */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.PA9 = {
    version: VERSION,
    open: openPanel,
    sys: function () { return S.sys; },
    frame: function () { return S.frame; },
    state: function () {
      var b = id('pa9-box'), tv = id('pa9-tv');
      return {
        open: S.open, running: S.running, sys: S.sys, full: isFull(), threads: THREADS_OK, handed: S.handed,
        rom: S.rom ? { name: S.rom.name, sys: S.rom.sys, size: S.rom.size || 0, id: S.rom.id || null } : null,
        libCount: (S.lib || []).length,
        boot: id('pa9-boot') ? !id('pa9-boot').hidden : false,
        quick: id('pa9-quick') ? !id('pa9-quick').hidden : false,
        box: b ? { w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) } : null,
        tv: tv ? { w: Math.round(tv.getBoundingClientRect().width), h: Math.round(tv.getBoundingClientRect().height) } : null
      };
    },
    launch: launch,
    eject: eject,
    full: toggleFull,
    systems: SYSTEMS
  };
})();
