/* PIXEL ARCHIVE v1.34b — play-threads: DOS · PSP player.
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
   4) v1.25 — the big DOS archive planner. A 640MB pack keeps its play file and
      CD image inside folders, and until v1.24 only root-level names were read,
      so the archive got a DOSBOX.CONF with no command and the core fell back to
      its own prompt. The planner now strips wrapper folders, finds the start
      file and the CD image at any depth, resolves the launcher's own
      autoexec.conf through the DOS alias table, cds into the game's folder
      first, mounts a CD image as D: when there is one, and leaves a visible
      `dir` (with the reason on screen) when there is nothing to run. The zip is
      still copied as raw slices — nothing is inflated on the device.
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

  /* v1.29 — landscape, touch screen: the handheld geometry, the same numbers
     crt-play-v125.js uses on the home page. The glass is fitted to the centre
     column first and the two grips are made out of exactly the pixels that are
     left, so no controller can ever be drawn over the tube.
     v1.30 — the query matches crt-play-v125.css exactly (`any-pointer` and a
     540px-tall viewport as alternatives to `pointer: coarse`): a few Android
     browsers answer the pointer query with false on a touch phone and the pad
     never came up. A touch screen that is not short and reports a fine pointer
     is the one case CSS cannot express, so it stays out — a desktop window at
     1280×900 matches neither clause and still gets no touch pad. */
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
    var s = id('pt-screen');
    if (!s || !s.classList.contains('pa9-play')) return 0;
    var pad = id('pt-pad');
    return (pad && pad.hasAttribute('hidden')) ? 2 : 1;
  }
  function lapGeom(sr, P, mode) {
    var W = sr.width, H = sr.height;
    if (!W || !H) return null;
    var caspect = (P.scr[2] * P.w) / (P.scr[3] * P.h);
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
    var t = Math.round(Math.max(22, Math.min(34, H * 0.085)));
    var b = Math.round(Math.max(22, Math.min(32, H * 0.075)));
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

  var st = {
    sys: 'dos', rom: null, running: false, started: false, bootTimer: 0, osdTimer: 0,
    emu: null, db: null, paused: false, lib: [], padHidden: false, launchSeq: 0,
    src: null, dosMode: 'conf', altTried: false, kbmap: null, touchMouse: true, pad: null, startedAt: 0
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
  /* a load that cannot go on is told as a failure, never left as a spinner */
  function loadFail(h, t) { if (!st.started) bootFail(h, t); }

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
    /* v1.24: a very tall phone gave the centred photograph room above the set, so the
       shelf of figures over the television came into view. Keep the set's top edge at
       or above the stage top — the wall above is cropped, the glass stays whole. */
    var yTop = oy - P.body[1] * ih;
    if (y0 > yTop) y0 = yTop;
    /* v1.29 — held sideways, the set sits between two grips: fit the glass to the
       centre column first, blow the room photograph up around it, and let what is
       left on each side become the controller. */
    var lm = lapMode();
    var L = lm ? lapGeom(sr, P, lm) : null;
    lapVars(id('pt'), L);
    if (L) {
      var k2 = L.gw / (P.scr[2] * P.w);
      iw = P.w * k2; ih = P.h * k2;
      x0 = L.gx - P.scr[0] * iw;
      y0 = L.gy - P.scr[1] * ih;
    }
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
    /* v1.27 — the picture area is the glass rectangle itself, exactly as on the
       home page (see crt-play-v125.css / .js). The 4:3 box inside the glass left
       a dark ring, and the bright game's own rounded corner inside that ring read
       as a second glass edge; now the tube, the box, the emulator picture, the
       scanline sheet and the reflection share one rectangle and one corner. */
    box.style.left = gx.toFixed(1) + 'px';
    box.style.top = gy.toFixed(1) + 'px';
    box.style.width = Math.round(gw) + 'px';
    box.style.height = Math.round(gh) + 'px';
    var wrapEl = id('pt');
    if (wrapEl) {
      wrapEl.style.setProperty('--pa9-rx', Math.max(2, gw * 0.12).toFixed(1) + 'px');
      wrapEl.style.setProperty('--pa9-ry', Math.max(2, gh * 0.15).toFixed(1) + 'px');
    }
    var stage = id('pt-stage');
    if (stage) { stage.style.webkitClipPath = ''; stage.style.clipPath = ''; }
    fitPicture();
  }

  function layoutSoon() { requestAnimationFrame(function () { layout(); }); }

  /* =====================================================================
     v1.28 — the picture fills the glass
     Up to v1.27 the emulated picture kept its own aspect ratio inside the glass
     rectangle, so a 16:10 DOS screen on a 1.32 glass left a 23px black band at
     the top and bottom and a 4:3 console left ~55px pillars at the sides — and
     on the phone the bands did not even look symmetric (a bar only at the top).

     The core draws into the whole canvas buffer at its own aspect, so the bars
     are part of the frame, not something CSS can stretch away. Instead we give
     the canvas a box with exactly the picture's aspect (the core's own
     getVideoDimensions('aspect'), which is what it letterboxes to), then stretch
     that box onto the glass with a transform: the picture is drawn edge to edge
     and the transform only widens or lengthens it, so all four sides reach the
     glass and the five glass layers keep their one shared corner. */
  /* -------- v1.30 — the band the CORE draws inside its own frame ----------
     《노노무라 병원 사람들》 runs in a 640×480 mode whose picture is 640×400:
     dosbox_pure hands out a 640×480 frame with 40 black rows at the top and 40 at
     the bottom, and those rows belong to the frame, so v1.28's "fill the glass"
     (which stretches the whole frame onto the glass) could not reach them —
     measured on the live page, the title picture started 22px below the glass.
     Nothing the core reports says how tall that band is, so the only honest way
     is to look at the frame: once per frame size the player asks EJS for a
     screenshot of it and measures the black rows/columns along the edges. Only
     a band between 2% and 15% counts, and the SMALLER of the two sides is used,
     so a game that paints its own black border (this title screen has one under
     the art) is not cropped deeper than the core's letterbox. With the band, the
     canvas is drawn a little larger than the glass and shifted by the band, which
     leaves the emulated screen — not the frame — edge to edge in the glass. */
  var bandCache = { key: '', tries: 0, x: 0, y: 0, busy: false, done: false };
  function measureBand(fw, fh) {
    if (!fw || !fh || bandCache.busy) return;
    var key = fw + 'x' + fh;
    if (bandCache.key !== key) {
      bandCache.key = key; bandCache.tries = 0; bandCache.x = 0; bandCache.y = 0; bandCache.done = false;
    }
    if (bandCache.done || bandCache.tries >= 6) return;
    /* the first frames of a DOS boot are black: wait until the game has had time
       to draw something, otherwise the measurement reads a dark screen */
    if (st.startedAt && Date.now() - st.startedAt < 2000) return;
    var e = st.emu || window.EJS_emulator, gm = e && e.gameManager;
    if (!gm || !gm.screenshot || !window.createImageBitmap) return;
    bandCache.busy = true;
    bandCache.tries++;
    var keepKey = key;
    function settle() { bandCache.busy = false; }
    Promise.resolve()
      .then(function () { return gm.screenshot(); })
      .then(function (bytes) {
        if (!bytes || !bytes.length) return null;
        return createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      })
      .then(function (bmp) {
        if (!bmp) { settle(); return; }
        var cv = document.createElement('canvas');
        cv.width = bmp.width; cv.height = bmp.height;
        var cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(bmp, 0, 0);
        var d = cx.getImageData(0, 0, bmp.width, bmp.height).data;
        function lit(px, py) {
          var i = (py * bmp.width + px) * 4;
          return (d[i] + d[i + 1] + d[i + 2]) > 24;
        }
        function rowLit(y) { for (var x = 0; x < bmp.width; x += 2) if (lit(x, y)) return true; return false; }
        function colLit(x) { for (var y = 0; y < bmp.height; y += 2) if (lit(x, y)) return true; return false; }
        var top = 0, bottom = 0, left = 0, right = 0;
        while (top < bmp.height && !rowLit(top)) top++;
        while (bottom < bmp.height && !rowLit(bmp.height - 1 - bottom)) bottom++;
        while (left < bmp.width && !colLit(left)) left++;
        while (right < bmp.width && !colLit(bmp.width - 1 - right)) right++;
        function frac(a, b, full) {
          var v = Math.min(a, b) / full;
          return (v >= 0.02 && v <= 0.15) ? v : 0;   /* a fully dark frame reads 0 */
        }
        var empty = top >= bmp.height || bottom >= bmp.height;
        var bx = frac(left, right, bmp.width), by = frac(top, bottom, bmp.height);
        bmp.close && bmp.close();
        if (bandCache.key !== keepKey) { settle(); return; }
        if (empty) { settle(); return; }       /* boot / fade: the next fit tries again */
        bandCache.x = bx; bandCache.y = by;
        bandCache.done = true;                 /* measured once for this frame size */
        fitKey = '';
        fitPicture();
        settle();
      })
      .catch(function () { settle(); });
  }

  var fitKey = '';
  function fitPicture() {
    if (!st.started) return;
    var host = id('pt-game'), stage = id('pt-stage');
    if (!host || !stage || stage.hidden) return;
    var c = host.querySelector('canvas');
    if (!c) return;
    var r = host.getBoundingClientRect();
    var W = r.width, H = r.height;
    if (!W || !H) return;
    var A = 0, fw = 0, fh = 0;
    try {
      var gm = st.emu && st.emu.gameManager;
      if (gm) {
        A = gm.getVideoDimensions('aspect');
        fw = gm.getVideoDimensions('width');
        fh = gm.getVideoDimensions('height');
      }
    } catch (e) { A = 0; }
    var ok = A && isFinite(A) && A > 0.2 && A < 5;
    if (st.rom && st.rom.sys === 'dos' && fw && fh) measureBand(fw, fh);
    var bx = bandCache.x, by = bandCache.y;
    var cw = W, ch = H;
    if (ok) { if (W / H > A) cw = H * A; else ch = W / A; }
    /* the emulated screen is the frame minus the core's band on each side: fit
       THAT rectangle to the glass (1 - 2b) / 1 larger and shifted by the band */
    var sx = W / (cw * (1 - 2 * bx)), sy = H / (ch * (1 - 2 * by));
    var tx = -bx * cw * sx, ty = -by * ch * sy;
    var key = [Math.round(W), Math.round(H), ok ? A.toFixed(4) : 'x', cw.toFixed(2), ch.toFixed(2),
               bx.toFixed(4), by.toFixed(4)].join('|');
    if (key === fitKey) return;
    fitKey = key;
    var s = c.style;
    s.setProperty('position', 'absolute', 'important');
    s.setProperty('left', '0', 'important');
    s.setProperty('top', '0', 'important');
    s.setProperty('margin', '0', 'important');
    s.setProperty('width', cw.toFixed(2) + 'px', 'important');
    s.setProperty('height', ch.toFixed(2) + 'px', 'important');
    s.setProperty('max-width', 'none', 'important');
    s.setProperty('max-height', 'none', 'important');
    s.setProperty('object-fit', 'fill', 'important');
    s.setProperty('object-position', '0 0', 'important');
    s.setProperty('transform-origin', '0 0', 'important');
    s.setProperty('transform', (bx || by)
      ? 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + sx.toFixed(5) + ',' + sy.toFixed(5) + ')'
      : 'scale(' + sx.toFixed(5) + ',' + sy.toFixed(5) + ')', 'important');
    if (host.style.overflow !== 'hidden') host.style.overflow = 'hidden';
  }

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

  /* ---------------- v1.29 — the big archive is unpacked here, not in a worker ----------
     EmulatorJS sends every game archive to a Web Worker to unzip it: the whole
     file is structured-cloned into the worker first, then every entry is posted
     back. That clone is one more copy of the file the page has to hold while the
     heap is already full, and past a few hundred megabytes the browser refuses it
     (“Data cannot be cloned, out of memory”) — which is what a 700MB DOS pack did
     while the screen still said 롬 불러오는 중 (measured on a 470MB pack: 953MB
     above an idle page, then that postMessage never returns). Past UNZIP_LOCAL a
     zip is unpacked in this thread instead: a stored entry is a view of the bytes
     already read, a deflated one is inflated one at a time, and the core sees
     exactly the same files it did before. */
  var UNZIP_LOCAL = 64 * 1024 * 1024;
  /* v1.34 — an entry bigger than this is not kept in the object decompress()
     returns when the caller already writes the files itself (fileCb) */
  var OUT_KEEP = 24 * 1024 * 1024;
  var WRITE_CHUNK = 8 * 1024 * 1024;

  /* a big entry is written into the core's filesystem piece by piece, handing the
     thread back between pieces, so the boot line can say how far the copy is */
  function writeBigEntry(FS, name, bytes, fileCb, textCb) {
    if (!FS || !bytes || bytes.length < WRITE_CHUNK) return null;
    var path = '/' + name, stream = null;
    try {
      var parts = String(name).split('/'), cp = '', i;
      for (i = 0; i < parts.length - 1; i++) {
        if (!parts[i]) continue;
        cp += '/' + parts[i];
        if (!FS.analyzePath(cp).exists) FS.mkdir(cp);
      }
      fileCb(name, new Uint8Array(0));   /* the name itself has to reach EmulatorJS */
      stream = FS.open(path, 'w');
    } catch (e) { return null; }
    var pos = 0;
    function step() {
      if (pos >= bytes.length) {
        try { FS.close(stream); } catch (e) {}
        return Promise.resolve();
      }
      var end = Math.min(pos + WRITE_CHUNK, bytes.length);
      try { FS.write(stream, bytes, pos, end - pos, pos); } catch (e) {
        try { FS.close(stream); } catch (x) {}
        return Promise.reject(e);
      }
      pos = end;
      if (textCb) textCb(' ' + Math.min(99, Math.round(100 * pos / bytes.length)) + '%');
      return new Promise(function (r) { setTimeout(r, 0); }).then(step);
    }
    return step();
  }

  function unzipInPage(u8, fileCb, textCb, FS) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var eocd = -1, i;
    for (i = u8.length - 22; i >= 0 && i >= u8.length - 66000; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('ZIP 형식이 아닙니다'));
    var count = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true);
    var out = {}, jobs = [], k;
    for (k = 0; k < count; k++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      var flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      var lho = dv.getUint32(p + 42, true);
      var name = decodeName(u8.subarray(p + 46, p + 46 + nl), !!(flags & 0x0800));
      p += 46 + nl + el + cl;
      jobs.push(makeJob(name, method, csize, lho));
    }
    function makeJob(name, method, csize, lho) {
      return { size: csize, run: function () {
        if (name.slice(-1) === '/') { out[name] = new Uint8Array(0); return Promise.resolve(); }
        if (lho + 30 > u8.length || dv.getUint32(lho, true) !== 0x04034b50) return Promise.resolve();
        var start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
        if (start + csize > u8.length) return Promise.resolve();
        var raw = u8.subarray(start, start + csize);
        if (!method) {
          if (keepInOut(csize)) out[name] = raw;
          if (fileCb) {
            /* v1.34 — one FS.writeFile of a 470MB disc freezes the page for the
               whole copy (measured 16s on a desktop, far longer on a phone) and
               the boot line stays where it was. Written in 8MB pieces, each piece
               hands the thread back so the percentage can be painted. */
            var big = writeBigEntry(FS, name, raw, fileCb, textCb);
            if (big) return big.catch(function () { try { fileCb(name, raw); } catch (e) {} });
            fileCb(name, raw);
          }
          return Promise.resolve();
        }
        if (method !== 8) return Promise.resolve();
        return inflateRaw(raw).then(function (bytes) {
          if (keepInOut(bytes.length)) out[name] = bytes;
          if (fileCb) {
            var big2 = writeBigEntry(FS, name, bytes, fileCb, textCb);
            if (big2) return big2.catch(function () { try { fileCb(name, bytes); } catch (e) {} });
            fileCb(name, bytes);
          }
        }).catch(function () {});
      } };
    }
    /* v1.34 — progress by bytes, not by entries: a pack of 15 files is a 0%, 7%,
       93%, 100% crawl otherwise, and the screen has to show the big wait.
       (EmulatorJS's own downloadRom ignores what decompress() returns and writes
       every file through fileCb, so the bytes of a very large entry do not have to
       be kept a second time in `out`; only the BIOS/parent path, which passes no
       fileCb, reads `out` and always gets every entry.) */
    var total = 0, seen = 0, lastPct = -1;
    jobs.forEach(function (j) { total += j.size || 0; });
    var keepInOut = function (size) { return !fileCb || size <= OUT_KEEP; };
    return jobs.reduce(function (pr, job) {
      return pr.then(job.run).then(function () {
        seen += job.size || 0;
        if (!textCb) return;
        var pct = total ? Math.min(99, Math.floor(100 * seen / total)) : 0;
        if (pct !== lastPct) { lastPct = pct; textCb(' ' + pct + '%'); }
      });
    }, Promise.resolve()).then(function () { return out; });
  }

  /* checkCompression builds `new EJS_COMPRESSION(ejs)` and calls decompress(); the
     wrapper answers a big zip itself and leaves everything else — cores, assets,
     small roms — to the class the runtime shipped.
     v1.34 — EmulatorJS keeps its own progress text inside the hidden emulator box,
     so on a phone a 700MB pack looked frozen at "롬 불러오는 중" while it was in
     fact unpacking for a minute or two. The percentage is put on the boot line
     instead; a run that stops moving for LOAD_STALL says so, and a buffer past
     WORKER_MAX is never handed to the runtime's worker to be cloned (measured:
     that clone is what fails with "Data cannot be cloned, out of memory" and then
     waits for a promise that never settles). */
  var LOAD_STALL = 60 * 1000;
  var WORKER_MAX = 160 * 1024 * 1024;

  function unzipBigInPage(limit, tries) {
    var Real = window.EJS_COMPRESSION;
    if (Real && Real.__paLocal) return true;
    if (!Real) {
      if ((tries || 0) < 100) setTimeout(function () { unzipBigInPage(limit, (tries || 0) + 1); }, 250);
      return false;
    }
    function Patched(ejs) { this._real = new Real(ejs); this._ejs = ejs; }
    Patched.prototype.isCompressed = function (b) { return this._real.isCompressed(b); };
    Patched.prototype.decompress = function (data, textCb, fileCb) {
      var kind = null;
      try { kind = this._real.isCompressed(data.subarray ? data.subarray(0, 10) : data.slice(0, 10)); } catch (e) { kind = null; }
      if (!kind || !data || !data.length || data.length <= limit) return this._real.decompress(data, textCb, fileCb);
      var self = this, big = data.length, mb = Math.max(1, Math.round(big / 1048576));
      var last = Date.now(), done = false, stalled = false;
      bootStep('롬 압축을 푸는 중… 0% · ' + mb + 'MB');
      function note(m) {
        if (done) return;
        last = Date.now();
        var pct = String(m || '').replace(/[^0-9]/g, '');
        bootStep('롬 압축을 푸는 중… ' + (pct ? pct + '%' : '…') + ' · ' + mb + 'MB');
        if (textCb) { try { textCb(m, true); } catch (e) {} }
      }
      var watch = setInterval(function () {
        if (done || Date.now() - last < LOAD_STALL) return;
        done = true; stalled = true;
        clearInterval(watch);
        loadFail('롬을 코어에 넣지 못했습니다',
          mb + 'MB 압축을 푸는 중 ' + Math.round(LOAD_STALL / 1000) + '초 넘게 진행이 없었습니다. ' +
          '이 기기의 메모리가 모자랄 수 있습니다. 한 번 더 시도하거나, CD 이미지를 빼고 실행 파일만 담은 작은 팩으로 올려 주세요.');
      }, 2000);
      function end() { done = true; clearInterval(watch); }
      return unzipInPage(data, fileCb, note, this._ejs && this._ejs.Module && this._ejs.Module.FS).then(function (out) {
        end();
        if (!st.started) bootStep('롬을 코어에 넣었습니다 · 코어 부팅 중…');
        return out;
      }, function (e) {
        end();
        if (stalled) return Promise.reject(e || new Error('압축 해제 중단'));
        if (big > WORKER_MAX) {
          loadFail('롬을 코어에 넣지 못했습니다',
            mb + 'MB 압축을 푸는 중 오류가 났습니다 (' + ((e && e.message) || e) + '). ' +
            '이 기기의 메모리가 모자랄 수 있습니다 — 한 번 더 시도하거나 더 작은 팩으로 올려 주세요.');
          return Promise.reject(e || new Error('압축 해제 실패'));
        }
        return self._real.decompress(data, textCb, fileCb);
      });
    };
    Patched.__paLocal = true;
    Patched.__paReal = Real;
    window.EJS_COMPRESSION = Patched;
    return true;
  }

  /* v1.34b — on the live site a 470MB pack still went to the runtime's worker and
     died with "Data cannot be cloned, out of memory": the wrapper above was
     installed by polling for EJS_COMPRESSION, and on a cold load the runtime's
     script can finish later than that poll (it gave up after 5s). So the hook is
     also put on the instance's own checkCompression, which runs immediately
     before the class is used — the wrapper is then certain to be in place. */
  function hookCompression(limit, tries) {
    var emu = null;
    try { emu = window.EJS_emulator; } catch (e) { emu = null; }
    if (emu && typeof emu.checkCompression === 'function' && !emu.__paHook) {
      var orig = emu.checkCompression;
      emu.checkCompression = function (data, msg, cb) {
        try { unzipBigInPage(limit); } catch (e) {}
        return orig.call(emu, data, msg, cb);
      };
      emu.__paHook = true;
    }
    if (unzipBigInPage(limit)) return true;
    if ((tries || 0) < 240) setTimeout(function () { hookCompression(limit, (tries || 0) + 1); }, 250);
    return false;
  }

  /* v1.29 — a CRC taken in 8MB pieces, so a 700MB file never has to sit in the
     page's heap just to be packed: one slice is read at a time and thrown away. */
  var PACK_CHUNK = 8 * 1024 * 1024;
  function crcBlob(blob) {
    var c = 0xFFFFFFFF, pos = 0;
    function step() {
      if (pos >= blob.size) return Promise.resolve((c ^ 0xFFFFFFFF) >>> 0);
      var end = Math.min(pos + PACK_CHUNK, blob.size);
      return blob.slice(pos, end).arrayBuffer().then(function (buf) {
        var u8 = new Uint8Array(buf);
        for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
        pos = end;
        return step();
      });
    }
    return step();
  }

  /* the same zip buildZip() writes, but each entry's bytes stay where they are:
     the part handed to the Blob is a slice of the original file */
  function buildZipBlobs(items) {
    var parts = [], central = [], offset = 0, enc = new TextEncoder();
    return items.reduce(function (p, it) {
      return p.then(function () {
        var size = it.blob.size;
        return (it.crc != null ? Promise.resolve(it.crc) : crcBlob(it.blob)).then(function (crc) {
          var nm = enc.encode(it.name);
          var lh = new DataView(new ArrayBuffer(30));
          lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
          lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0, true);
          lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
          lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
          parts.push(new Uint8Array(lh.buffer), nm, it.blob);
          var cd = new DataView(new ArrayBuffer(46));
          cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
          cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
          cd.setUint32(16, crc, true); cd.setUint32(20, size, true); cd.setUint32(24, size, true);
          cd.setUint16(28, nm.length, true);
          cd.setUint32(42, offset, true);
          central.push(new Uint8Array(cd.buffer), nm);
          offset += 30 + nm.length + size;
        });
      });
    }, Promise.resolve()).then(function () {
      var cdSize = central.reduce(function (a, x) { return a + x.length; }, 0);
      var eocd = new DataView(new ArrayBuffer(22));
      eocd.setUint32(0, 0x06054b50, true);
      eocd.setUint16(8, items.length, true); eocd.setUint16(10, items.length, true);
      eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
      return new Blob(parts.concat(central, [new Uint8Array(eocd.buffer)]), { type: 'application/zip' });
    });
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

  /* ---------- rewriting a Korean name inside a DOS text file ----------
     v1.37c — a launcher is written in the DOS code page (cp949/euc-kr), not in
     the encoding the zip gave its file names, so matching the character string
     `게임.EXE` against the file never found it: the bytes were there, the
     characters were mojibake, and DOS went on reading a name that no longer
     existed (Bad command or file name → the core's own prompt).
     So the name is turned into bytes in every code page a pack may use and the
     look-up runs on the file's own bytes. TextEncoder only speaks UTF-8, so the
     cp949 side is a table built once from TextDecoder's own mapping (WHATWG
     'euc-kr' is the Unified Hangul Code, i.e. cp949). The alias it is replaced
     with is plain ASCII, so the same bytes fit every code page. */
  var EUC_MAP = null;
  function eucMap() {
    if (EUC_MAP) return EUC_MAP;
    var m = Object.create(null), seq = [], i, lead, trail;
    try {
      for (lead = 0x81; lead <= 0xFE; lead++) {
        for (i = 0; i < 3; i++) {
          var lo = i === 0 ? 0x41 : (i === 1 ? 0x61 : 0x81);
          var hi = i === 0 ? 0x5A : (i === 1 ? 0x7A : 0xFE);
          for (trail = lo; trail <= hi; trail++) seq.push(lead, trail, 0);
        }
      }
      var dec = new TextDecoder('euc-kr');
      var chars = dec.decode(new Uint8Array(seq)).split('\u0000');
      for (i = 0; i < chars.length; i++) {
        var ch = chars[i];
        if (!ch || ch === '\ufffd' || m[ch]) continue;
        m[ch] = [seq[i * 3], seq[i * 3 + 1]];
      }
    } catch (e) {}
    EUC_MAP = m;
    return m;
  }
  function eucBytes(str) {
    var m = eucMap(), out = [], i, c, code, b;
    for (i = 0; i < str.length; i++) {
      code = str.charCodeAt(i);
      if (code < 0x80) { out.push(code); continue; }
      b = m[str.charAt(i)];
      if (!b) return null;
      out.push(b[0], b[1]);
    }
    return out;
  }
  /* every way this name can be sitting in the file, as a latin1 string (one
     character per byte, so a replacement never touches the rest of the bytes) */
  function nameForms(name) {
    var forms = [], seen = Object.create(null), i;
    function add(bytes) {
      if (!bytes) return;
      var s = '';
      for (var k = 0; k < bytes.length; k++) s += String.fromCharCode(bytes[k] & 255);
      if (!s || seen[s]) return;
      seen[s] = 1; forms.push(s);
    }
    try { add(Array.prototype.slice.call(new TextEncoder().encode(name))); } catch (e) {}
    add(eucBytes(name));
    if (/^[\x00-\xff]*$/.test(name)) add(name.split('').map(function (c) { return c.charCodeAt(0); }));
    return forms;
  }
  function replaceAll(s, find, rep) {
    if (!find || !s) return { s: s, n: 0 };
    var n = 0;
    if (asciiOnly(find)) {
      var re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      s = s.replace(re, function () { n++; return rep; });
      return { s: s, n: n };
    }
    var out = '', idx = 0, k;
    for (;;) {
      k = s.indexOf(find, idx);
      if (k < 0) { out += s.slice(idx); break; }
      out += s.slice(idx, k) + rep;
      idx = k + find.length;
      n++;
    }
    return { s: out, n: n };
  }
  /* bytes of a DOS text file, with every aliased name written as its alias */
  function rewriteAliases(bytes, pairs) {
    if (!bytes || !pairs || !pairs.length) return null;
    var s = latin1Str(bytes), hits = 0;
    pairs.forEach(function (p) {
      nameForms(p[0]).forEach(function (form) {
        var r = replaceAll(s, form, p[1]);
        if (r.n) { s = r.s; hits += r.n; }
      });
    });
    return hits ? { data: latin1Bytes(s), hits: hits } : null;
  }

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
    var total = 0;
    files.forEach(function (f) { total += f.size || 0; });
    /* a whole DOS folder dropped at once (exe + data + CD image): past 64MB the
       bundle is built from the files themselves instead of from one array per
       file, which used to hold every byte of the pick in the heap at once */
    if (total > LARGE_ZIP) {
      return buildZipBlobs(files.map(function (f) { return { name: f.name, blob: f }; }))
        .then(function (blob) { return new File([blob], name, { type: 'application/zip' }); });
    }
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
      list.push({ name: n, data: e.data, usize: e.usize || (e.data ? e.data.length : 0) });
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
    var alias = [], table = aliasTable();
    list.forEach(function (f) {
      if (asciiOnly(f.name)) return;
      var a = table(f.name);
      alias.push([f.name, a.name]);
      f.name = a.name;
      changed = true;
    });
    if (alias.length) notes.push('한글 파일명 ' + alias.length + '개 정리');

    if (alias.length) {
      var asciiPairs = pathPairs(alias);
      if (asciiPairs.length) {
        list.forEach(function (f) {
          if (!/\.(bat|cmd|ini|conf)$/i.test(f.name)) return;
          var r = rewriteAliases(f.data, asciiPairs);
          if (r) f.data = r.data;
        });
      }
    }

    /* which file starts the game — the same depth-aware planner the big
       archives use (v1.25). Up to v1.24 only root-level names were read here
       too, so a game that lives in `GAME/` or `게임/` never started. */
    /* the list's names are final here (normalizeDos has already unwrapped one
       wrapper and renamed), so the planner must not unwrap a second time */
    /* v1.30 — a launcher (.bat/.conf) that mounts a CD image by name makes a small
       .img a disc; only the mount lines are looked at, never the start command */
    var mountText = '';
    for (i = 0; i < list.length; i++) {
      if (!/\.(bat|cmd|conf)$/i.test(list[i].name)) continue;
      var mt = latin1Str(list[i].data);
      if (/imgmount/i.test(mt)) mountText += mt + '\n';
    }
    var plan = planDos(list, hint, true, mountText);
    /* v1.26: a .cue names its track file by name — when that name was aliased
       (캠퍼스.BIN → F02.BIN) the cue still points at the old one and dosbox_pure
       mounts an empty drive. Write the name that is actually in the archive. */
    if (plan.cd && plan.cd.ext === 'cue') {
      var track = cueTrack(plan.keep, plan.cd);
      var cueFile = null;
      for (i = 0; i < list.length; i++) if (list[i].name === plan.cd.out) { cueFile = list[i]; break; }
      if (track && cueFile) {
        var ctext = latin1Str(cueFile.data);
        var ref = cueRef(ctext);
        if (!ref || !cueHas(list, ref)) {
          var fixed = cuePatch(ctext, plan.keep, plan.cd);
          if (fixed.changed) {
            cueFile.data = latin1Bytes(fixed.text);
            changed = true;
            notes.push('cue 트랙 이름 수정 → ' + track.base);
          }
        }
      }
    }
    var want = mode === 'bat' ? 'dosbox.bat' : 'dosbox.conf';
    var idx = -1;
    for (i = 0; i < list.length; i++) {
      if (list[i].name.indexOf('/') < 0 && list[i].name.toLowerCase() === want) { idx = i; break; }
    }
    var files = list;
    var body = dosConf(plan, mode);
    var bytes = new TextEncoder().encode(body);
    if (idx >= 0) {
      var same = latin1Str(list[idx].data) === body;
      if (idx > 0) { files = [list.splice(idx, 1)[0]].concat(list); }
      if (!same) { files[0].data = bytes; changed = true; }
      if (idx > 0) changed = true;
    } else {
      files = [{ name: mode === 'bat' ? 'DOSBOX.BAT' : 'DOSBOX.CONF', data: bytes }].concat(list);
      changed = true;
    }
    if (plan.start) notes.push('시작 파일 ' + (plan.start.dir ? plan.start.dir + '/' : '') + plan.start.base);
    else if (plan.cd) notes.push('CD 이미지 ' + plan.cd.out);
    else notes.push('시작 파일 없음 · dir만');

    if (!files.length) return { files: [], changed: false, note: '' };
    return { files: files, changed: changed, note: notes.join(' · ') };
  }

  /* ---------- large archives: patch the zip without unzipping it ----------
     A 640MB Korean DOS pack (《캠퍼스 러브 스토리》 and friends) cannot be
     inflated inside a phone browser: readZip used to give up past 320MB and the
     raw zip reached DOSBox Pure, which answered with its own `Z:\>` shell
     instead of the game. The light path reads only the tail (central directory)
     and the few small text files, then builds a new zip whose entries carry
     their ORIGINAL compressed bytes as Blob slices — no inflate, no copy — with
     a fresh DOSBOX.CONF in front. Memory stays flat whatever the archive size. */
  var LARGE_ZIP = 64 * 1024 * 1024;
  /* v1.30 — the point where the light path is worth it is much lower than where
     the browser refuses the clone. 《어쩐지 좋은일이 생길 것 같은 저녁》 is a 20MB
     zip that holds 51MB (NIGHT.RES alone is 50MB), and the small path inflated
     every entry and then wrote a new 51MB zip in this thread: two extra copies of
     the whole game plus a JavaScript inflate, which on a phone is tens of seconds
     of “롬 불러오는 중…” and enough memory to kill the tab. Past this size the
     archive is planned from its central directory instead (no inflate, entries
     keep their own compressed bytes), so even a mid-sized pack loads flat. */
  var HEAVY_ZIP = 24 * 1024 * 1024;

  function sliceBuf(blob, a, b) { return blob.slice(a, Math.min(b, blob.size)).arrayBuffer(); }

  function readCd(blob, off, len) {
    if (!(off >= 0) || off >= blob.size) return Promise.reject(new Error('중앙 디렉터리 위치가 잘못되었습니다'));
    if (!(len > 0)) return Promise.reject(new Error('중앙 디렉터리 길이가 0입니다'));
    if (len > 64 * 1024 * 1024) return Promise.reject(new Error('중앙 디렉터리가 너무 큽니다'));
    return sliceBuf(blob, off, off + len).then(function (buf) {
      var dv = new DataView(buf), p = 0, out = [];
      while (p + 46 <= buf.byteLength && dv.getUint32(p, true) === 0x02014b50 && out.length < 50000) {
        var flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
        var crc = dv.getUint32(p + 16, true);
        var csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
        var nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
        var lho = dv.getUint32(p + 42, true);
        if (el && p + 46 + nl + el <= buf.byteLength) {
          var ex = new DataView(buf, p + 46 + nl, el), q = 0;
          while (q + 4 <= el) {
            var hid = ex.getUint16(q, true), hsz = ex.getUint16(q + 2, true);
            if (hid === 0x0001) {
              var r = q + 4, end = q + 4 + hsz;
              if (usize === 0xffffffff && r + 8 <= end) { usize = Number(ex.getBigUint64(r, true)); r += 8; }
              if (csize === 0xffffffff && r + 8 <= end) { csize = Number(ex.getBigUint64(r, true)); r += 8; }
              if (lho === 0xffffffff && r + 8 <= end) { lho = Number(ex.getBigUint64(r, true)); r += 8; }
              break;
            }
            q += 4 + hsz;
          }
        }
        out.push({ name: decodeName(new Uint8Array(buf, p + 46, nl), !!(flags & 0x0800)),
                   method: method, crc: crc, csize: csize, usize: usize, lho: lho, flags: flags });
        p += 46 + nl + el + cl;
      }
      if (!out.length) throw new Error('빈 ZIP');
      /* a file long enough to hit the cap is not a DOS pack: say so, so the planner
         does not take the cut for the whole archive (v1.25) */
      if (out.length >= 50000) out.truncated = true;
      return out;
    });
  }

  /* the central directory only — a 640MB archive costs a few KB of reads */
  function readZipIndex(blob) {
    var tailLen = Math.min(blob.size, 68000);
    return sliceBuf(blob, blob.size - tailLen, blob.size).then(function (buf) {
      var u8 = new Uint8Array(buf), dv = new DataView(buf), eocd = -1, i;
      /* an EOCD whose comment ends exactly at the end of the file wins; a random
         signature inside a long comment must not be taken for it */
      for (i = u8.length - 22; i >= 0; i--) {
        if (dv.getUint32(i, true) !== 0x06054b50) continue;
        if (i + 22 + dv.getUint16(i + 20, true) === u8.length) { eocd = i; break; }
        if (eocd < 0) eocd = i;
      }
      if (eocd < 0) throw new Error('ZIP 형식이 아닙니다');
      var count = dv.getUint16(eocd + 10, true);
      var cdOff = dv.getUint32(eocd + 16, true), cdSize = dv.getUint32(eocd + 12, true);
      /* a self-extractor (or an installer wrapper) in front of the zip leaves the
         central directory that far into the file, so keep that shift handy */
      var shift = (blob.size - tailLen + eocd) - (cdOff + cdSize);
      function open(off, size) {
        return readCd(blob, off, size).catch(function (e) {
          if (shift > 0 && shift < 8 * 1024 * 1024) return readCd(blob, off + shift, size).then(function(list){list.forEach(function(e){e.lho+=shift;});return list;});
          throw e;
        });
      }
      if (cdOff !== 0xffffffff && cdSize !== 0xffffffff) return open(cdOff, cdSize);
      /* zip64: the locator sits just before the classic EOCD */
      var loc = eocd - 20;
      if (loc < 0 || dv.getUint32(loc, true) !== 0x07064b50) {
        if (cdOff !== 0xffffffff && cdSize) return open(cdOff, cdSize);
        throw new Error('ZIP64 위치를 찾지 못했습니다');
      }
      var z64 = Number(dv.getBigUint64(loc + 8, true));
      return sliceBuf(blob, z64, z64 + 56).then(function (b2) {
        var d2 = new DataView(b2);
        if (d2.getUint32(0, true) !== 0x06064b50) throw new Error('ZIP64 헤더 오류');
        var zSize = Number(d2.getBigUint64(40, true)), zOff = Number(d2.getBigUint64(48, true));
        if (!zSize) throw new Error('ZIP64 중앙 디렉터리가 비었습니다');
        return open(zOff, zSize);
      });
    });
  }

  // Coalesce neighboring local headers, retaining at most 12 MiB of small
  // compressed payloads. Never read through a large CD to reach its neighbor.
  async function localOffsets(blob, entries) {
    var groups=[],group;
    entries.slice().sort(function(a,b){return a.lho-b.lho;}).forEach(function(e){
      if (e.dataOff!=null) return;
      var end=Math.min(blob.size,e.lho+30+(e.csize<=65536 ? e.csize+512 : 0));
      if (!group || e.lho>group.end+1024 || end-group.start>524288) {
        group={start:e.lho,end:end,items:[]};groups.push(group);
      }
      group.items.push(e);group.end=Math.max(group.end,end);
    });
    var i=0,budget=12*1048576;
    async function lane(){
      while (i<groups.length) {
        var g=groups[i++], dv=new DataView(await sliceBuf(blob,g.start,g.end));
        var retain=budget>=dv.byteLength;
        if (retain) budget-=dv.byteLength;
        g.items.forEach(function(e){
          var p=e.lho-g.start;
          if (p<0 || p+30>dv.byteLength || dv.getUint32(p,true)!==0x04034b50) throw Error('ZIP 헤더 손상');
          var off=e.lho+30+dv.getUint16(p+26,true)+dv.getUint16(p+28,true);
          if (off+e.csize>blob.size || e.flags&1 || (e.method===0 && e.csize!==e.usize))
            throw Error('암호화 또는 손상된 ZIP');
          e.dataOff=off;
          if(retain && off+e.csize<=g.end && e.csize<=65536) e.packed=new Uint8Array(dv.buffer,off-g.start,e.csize);
        });
      }
    }
    await Promise.all(Array.from({length:Math.min(6,groups.length)},lane));
    return entries;
  }

  function readEntryText(blob, e, max) {
    if (!e || e.usize > (max || 1048576)) return Promise.resolve(null);
    if (e.dataOff==null || e.csize>2*(max||1048576)) return Promise.resolve(null);
    if (e.packed && e.method===0) return Promise.resolve(e.packed);
    if (e.packed && e.method===8) return inflateRaw(e.packed).catch(function(){return null;});
    if (e.method === 0) return sliceBuf(blob, e.dataOff, e.dataOff + e.csize).then(function (b) { return new Uint8Array(b); });
    if (e.method !== 8) return Promise.resolve(null);
    return sliceBuf(blob, e.dataOff, e.dataOff + e.csize)
      .then(function (b) { return inflateRaw(new Uint8Array(b)); })
      .catch(function () { return null; });
  }

  /* a zip whose old entries are copied as raw compressed blobs */
  function buildZipRaw(items) {
    var parts = [], central = [], offset = 0, enc = new TextEncoder();
    items.forEach(function (it) {
      var nm = enc.encode(it.name);
      var method = it.method || 0;
      var csize = it.csize || 0, usize = it.usize || 0, crc = it.crc || 0;
      var data = it.data;
      if (data instanceof Uint8Array) {
        csize = usize = data.length;
        crc = crc32(data);
        method = 0;
      }
      var lh = new Uint8Array(30 + nm.length);
      var d = new DataView(lh.buffer);
      d.setUint32(0, 0x04034b50, true); d.setUint16(4, 20, true); d.setUint16(6, 0x0800, true);
      d.setUint16(8, method, true);
      d.setUint32(14, crc, true); d.setUint32(18, csize, true); d.setUint32(22, usize, true);
      d.setUint16(26, nm.length, true); d.setUint16(28, 0, true);
      lh.set(nm, 30);
      parts.push(lh, data);
      var cd = new Uint8Array(46 + nm.length);
      var c = new DataView(cd.buffer);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true); c.setUint16(10, method, true);
      c.setUint32(16, crc, true); c.setUint32(20, csize, true); c.setUint32(24, usize, true);
      c.setUint16(28, nm.length, true); c.setUint32(42, offset, true);
      cd.set(nm, 46);
      central.push(cd);
      offset += 30 + nm.length + csize;
    });
    var cdSize = central.reduce(function (a, p) { return a + p.length; }, 0);
    var eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(8, items.length, true); eocd.setUint16(10, items.length, true);
    eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(eocd.buffer)]), { type: 'application/zip' });
  }

  /* one alias table for a whole archive. Up to v1.24 each file got its own
     numbers, so a Korean folder '게임' came out as D01 for one file, D02 for the
     next … and a game's data ended up in three folders it could not find
     (《어쩐지 좋은일이 생길 것 같은 저녁》 in a `게임/` folder died with "play file
     no directory"). The same original folder now always gets the same name. */
  function aliasTable(seed) {
    var dirs = Object.create(null), files = Object.create(null), seq = seed || 0;
    return function (name) {
      var parts = String(name).split('/'), out = [], changed = false;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i], last = i === parts.length - 1, key = parts.slice(0, i + 1).join('/');
        if (!p || asciiOnly(p)) { out.push(p); continue; }
        var m = (last ? files : dirs)[key];
        if (!m) {
          seq += 1;
          var num = seq < 10 ? '0' + seq : String(seq);
          m = last ? ('F' + num + '.' + ((ext(p) || 'bin').toUpperCase())) : ('D' + num);
          (last ? files : dirs)[key] = m;
        }
        changed = true;
        out.push(m);
      }
      return { name: out.join('/'), changed: changed };
    };
  }
  /* kept for callers that only need one name */
  function asciiAlias(name, seq) {
    if (asciiOnly(name)) return { name: name, changed: false };
    var table = aliasTable(seq && seq.n ? seq.n : 0);
    var r = table(name);
    if (seq) seq.n += 1;
    return r;
  }

  /* ---------- plan a DOS archive from its index alone ----------
     v1.25. A big Korean pack keeps the game inside folders — 《캠퍼스 러브 스토리》
     is a 640MB zip whose play file and CD image sit under wrapper folders. The
     planner up to v1.24 only read the root (`if (e.out.indexOf('/') >= 0) return`),
     so such an archive got a DOSBOX.CONF with `mount c /` + `cd \` and no command
     at all, and DOSBox Pure answered with its own prompt instead of the game.
     Everything here is depth-aware:
       · wrapper folders are taken off (up to four levels),
       · the start file and the CD image are looked for at any depth,
       · a launcher's own autoexec.conf is resolved through the DOS alias table,
         so a Korean name inside it still finds its file,
       · the conf cds into the game's own folder before it runs the game,
       · and it never comes out empty: with no start file at all it still leaves
         a visible `dir` and the reason travels back to the screen. */

  var DOS_EXEC = { bat: 1, cmd: 1, exe: 1, com: 1 };
  var DOS_CD_EXT = { cue: 0, iso: 1, img: 2, mdf: 3 };
  /* v1.30 — an .img is not always a disc.
     《노노무라 병원 사람들》 keeps its graphics in SAGWA.IMG (478KB) next to
     SAGWA.DAT/SAGWA.FNT, and the planner mounted that data file as a CD:
     `imgmount d "$C:\SAGWA.IMG" -t iso` answered "Could not load image file"
     and the red banner sat over a game that was running fine. A real CD image
     is at least a few megabytes, so a small .img/.mdf only counts when
       · a .cue/.ccd of the same name sits beside it, or
     · a launcher (.bat/.conf) mounts it by name with `-t iso`.
     An .iso is a disc by definition and a .cue is only as good as its track. */
  var CD_MIN_IMG = 5 * 1024 * 1024;
  var DOS_PREF = /^(play|start|game|run|go|launch|exec|boot|autoexec)/i;
  var DOS_SKIP = /^(setup|install|config|sound|uninst|readme|dos4gw|lh|ctmouse|mouse|keyb|choose)/i;
  var DOS_DIRNOISE = /(^|\/)(cd|cdrom|music|sound|sfx|movie|video|drivers?|utils?|temp|tmp|save|saves|backup|readme|docs?)$/i;
  var DOS_83 = /^[A-Za-z0-9_$#@!%&'()\-{}\[\]~`+]{1,8}$/;

  // Parse only launcher hints. Do not run the Windows host command line.
  function splitLauncher(line) {
    return (line.match(/(?:[^\s"]+|"[^"]*")+/g)||[]).map(function(s){return s.replace(/"/g,'');});
  }
  function inspectBatch(e, text) {
    var missingEnd=/\bgoto\s+:?end\s*$/im.test(text) && !/^\s*:end\b/im.test(text);
    var lines=text.split(/\r?\n/).map(function(s){return s.trim().replace(/^@\s*/,'');});
    var launch=[], windows=false;
    lines.forEach(function(line) {
      if (!line || /^(?:rem\b|::)/i.test(line)) return;
      var start=/^(?:if\s+.+?\s+)?start\s+/i.test(line);
      if (!start && !/(?:^|[\\/\s"])dosbox(?:-x|-staging)?(?:\.exe)?(?=["\s]|$)/i.test(line)) return;
      var words=splitLauncher(line.replace(/^(?:if\s+.+?\s+)?start\s+/i,'').replace(/%~dp0/ig,''));
      var host=words.findIndex(function(w){return /(?:^|[\\/])dosbox(?:-x|-staging)?(?:\.exe)?$/i.test(w);});
      if (host>=0) {
        windows=true;
        for(var k=host+1;k<words.length;k++) {
          if (/^-c$/i.test(words[k]) && words[k+1]) launch.push(words[++k]);
          else if (/^-conf$/i.test(words[k]) && words[k+1]) {
            (e.configs || (e.configs=[])).push(words[++k].replace(/\\/g,'/').split('/').pop().toLowerCase());
          } else if (/\.(bat|com|exe)$/i.test(words[k])) launch.push('"'+words[k]+'"');
        }
      } else if(start) {
        windows=true;
        var i=0;
        while (i<words.length && (!words[i] || /^\//.test(words[i]))) i++;
        if (words[i+1] && /\.(bat|exe|com)$/i.test(words[i+1]) && !/\.(bat|exe|com)$/i.test(words[i])) i++;
        if (words[i]) launch.push('"'+words[i]+'" '+words.slice(i+1).join(' '));
      }
    });
    if (windows || missingEnd) e.hostLauncher=true;
    return launch.join('\n');
  }

  async function launchHints(blob, entries) {
    var configs=[], batches=[], other=[], named=new Set();
    entries.forEach(function(e){
      var file=e.name.replace(/\\/g,'/').split('/').pop();
      if (/^(dosbox(?:-x|-staging)?|unins\d*)\.exe$/i.test(file)) e.hostLauncher=true;
      if (e.usize>65536) return;
      if (/\.conf$/i.test(file)) {
        if (/^(autoexec|dosbox)\.conf$/i.test(file)) configs.push(e);
        else other.push(e);
      } else if (/\.(bat|cmd)$/i.test(file)) batches.push(e);
    });
    batches.sort(function(a,b){return a.name.split(/[\\/]/).length-b.name.split(/[\\/]/).length;});
    var hints=[], mounts=[];
    async function read(e) {
      var b=await readEntryText(blob,e,65536);
      return b ? decodeName(b,false).replace(/^\uFEFF/,'') : '';
    }
    for(var e of batches.slice(0,96)) {
      var text=await read(e);
      if (/imgmount/i.test(text)) mounts.push(text);
      var commands=inspectBatch(e,text);
      if (commands) hints.push(commands);
      (e.configs||[]).forEach(function(n){named.add(n);});
    }
    function priority(e) {
      if (named.has(e.name.toLowerCase().split(/[\\/]/).pop())) return 0;
      return /autoexec\.conf$/i.test(e.name) ? 1 : 2;
    }
    configs=configs.concat(other.filter(function(e){return priority(e)===0;}));
    configs.sort(function(a,b){return priority(a)-priority(b);});
    var sections=[];
    for(var conf of configs.slice(0,16)){
      var ini=await read(conf), section=/^\s*\[autoexec\]\s*$/im.exec(ini);
      if (section) ini=ini.slice(section.index+section[0].length).split(/^\s*\[/m)[0];
      else if (/^\s*\[/m.test(ini)) continue;
      if (ini) sections.push(ini);
    }
    return [sections.concat(hints).join('\ncd \\\n'),mounts.join('\n')];
  }

  function planDos(names, hintText, keepTree, mountText, selection) {
    var keep = [], dropped = 0, notes = [];

    names.forEach(function (e) {
      var n = String(e.name || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/');
      if (!n || n.slice(-1) === '/') { dropped++; return; }
      if (/(^|\/)\.\.?(\/|$)/.test(n)) { dropped++; return; }
      if (/^(__MACOSX\/|\._)/i.test(n) || /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(n)) { dropped++; return; }
      if (/\.(url|lnk|ico)$/i.test(n)) { dropped++; return; }
      if (/^dosbox\//i.test(n)) { dropped++; return; }
      if (/(^|\/)(dosbox|autoexec)\.conf$/i.test(n)) { dropped++; return; }
      e.short = n;
      keep.push(e);
    });
    if (dropped) notes.push('런처·군더더기 ' + dropped + '개 제외');

    /* wrapper folders: while every file sits under one folder, take it off.
       (《캠퍼스 러브 스토리》 style packs nest up to `게임\캠퍼스\…`) */
    var wraps = 0;
    while (keep.length && wraps < 4 && !names.truncated && !keepTree) {
      var tops = {};
      keep.forEach(function (e) { tops[e.short.split('/')[0]] = 1; });
      var keys = Object.keys(tops);
      if (keys.length !== 1) break;
      var pre = keys[0] + '/';
      if (!keep.every(function (e) { return e.short.indexOf(pre) === 0; })) break;
      keep.forEach(function (e) { e.short = e.short.slice(pre.length); });
      wraps++;
    }
    if (wraps) notes.push('폴더 ' + wraps + '겹 풀기');
    if (names.truncated) notes.push('파일이 너무 많아 앞부분만 읽음');

    /* names DOS can read, and the folder each file ends up in */
    var table = aliasTable(), aliased = 0;
    keep.forEach(function (e) {
      var a = table(e.short);
      if (a.changed) aliased++;
      e.out = a.name;
      var bits = e.out.split('/');
      e.base = bits.pop();
      e.dir = bits.join('/');
      e.depth = bits.length;
      e.ext = ext(e.base);
    });
    if (aliased) notes.push('한글 파일명 ' + aliased + '개 정리');

    /* what the launcher's own autoexec.conf asks for: the folder it cds into,
       the CD image it mounts and the command it runs */
    // Keep command lines from [autoexec], never [sdl]/[dosbox] settings.
    // Try every actual command in order; setup lines need not be the game.
    var commands = [], wantCd = '', wantDir = '';
    String(hintText || '').split(/\r?\n/).forEach(function (line) {
      var ln = line.trim().replace(/^@\s*/, ''), m;
      if (!ln || /^[;#:\[]/.test(ln) || /^[a-z]:[\\\/]?$/i.test(ln)) return;
      if ((m = /^(?:cd|chdir)\s+(?:\/d\s+)?(.+)$/i.exec(ln))) {
        var dir=m[1].replace(/^["']|["']$/g,'').replace(/\\/g,'/').trim();
        if (/^(?:[a-z]:|\/)/i.test(dir)) wantDir='';
        dir=dir.replace(/^[a-z]:/i,'').replace(/^\/+|\/+$/g,'');
        wantDir=[wantDir,dir].filter(Boolean).join('/');
        return;
      }
      if ((m=/^imgmount\s+[a-z]:?\s+(?:"([^"]+)"|(\S+))/i.exec(ln))) {
        if (!wantCd) wantCd = m[1] || m[2];
        return;
      }
      if (/^(mount|imgmount|cls|set|setver|keyb|lh|loadfix|mixer|echo|path|prompt|break|ver|if|goto|rem|exit|pause|choice)\b/i.test(ln)) return;
      commands.push({line:ln.replace(/^call\s+/i,''),dir:wantDir});
    });

    function baseNoExt(v) { return String(v).toLowerCase().replace(/\.[a-z0-9]{1,5}$/, ''); }

    /* a name from the launcher → the entry it means. The name may be the original
       (Korean) one, its DOS alias, or the same name without an extension. */
    function find(tok, onlyDir) {
      var t=String(tok || '').trim(), parts=/^(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+(.*))?$/.exec(t);
      if (!parts) return null;
      var path=(parts[1] || parts[2] || parts[3]).replace(/\\/g,'/').replace(/^[a-z]:/i,'');
      var seg=path.split('/'), b=seg.pop().toLowerCase();
      if (!b) return null;
      var sub=(seg.join('/') || onlyDir || '').toLowerCase().replace(/^\.?\/*/, '').replace(/\/+$/, '');
      var hits = keep.filter(function (e) {
        if (e.hostLauncher) return false;
        var ob = e.short.split('/').pop().toLowerCase(), ab = e.base.toLowerCase();
        if (b !== ob && b !== ab && !(b.indexOf('.') < 0 && (b === baseNoExt(ob) || b === baseNoExt(ab)))) return false;
        if (!sub) return true;
        var sh = e.short.toLowerCase(), ou = e.out.toLowerCase();
        return sh.indexOf(sub+'/') === 0 || ou.indexOf(sub+'/') === 0 ||
               (e.dir && (e.dir.toLowerCase() === sub || e.dir.toLowerCase().slice(-sub.length) === sub));
      });
      if (!hits.length && sub) {
        hits = keep.filter(function (e) {
          if (e.hostLauncher) return false;
        var ob = e.short.split('/').pop().toLowerCase(), ab = e.base.toLowerCase();
          return b === ob || b === ab || (b.indexOf('.') < 0 && (b === baseNoExt(ob) || b === baseNoExt(ab)));
        });
      }
      if (!hits.length) return null;
      hits.sort(function (x, y) { return x.depth - y.depth; });
      return { e: hits[0], args: parts[4] || '' };
    }

    /* the most plausible thing to run: a launcher first, root before sub-folders */
    function pickBest(list) {
      var best = null, bestScore = 1e9;
      list.forEach(function (e) {
        if (e.hostLauncher) return;
        var s = e.depth * 10;
        if (e.ext === 'bat' || e.ext === 'cmd') s -= 26;
        else if (e.ext === 'exe') s -= 12;
        else if (e.ext === 'com') s -= 8;
        if (DOS_PREF.test(e.base)) s -= 9;
        if (DOS_SKIP.test(e.base)) s += 45;
        if (e.dir && DOS_DIRNOISE.test(e.dir)) s += 8;
        if (s < bestScore) { bestScore = s; best = e; }
      });
      return best;
    }

    var startE = null, startArgs = '';
    commands.some(function(cmd){
      var hit = find(cmd.line, cmd.dir);
      if (!hit || !DOS_EXEC[hit.e.ext]) return false;
      startE=hit.e; startArgs=hit.args; return true;
    });
    /* a launcher that only says `cd GAME`: take the best executable in there */
    if (!startE && wantDir) {
      var dHit = find(wantDir, '');
      var folder = dHit ? dHit.e.dir : wantDir.replace(/\\/g, '/').replace(/^\.?\/*/, '').replace(/\/+$/, '');
      var inDir = keep.filter(function (e) {
        if (!DOS_EXEC[e.ext] || !e.dir) return false;
        var d = e.dir.toLowerCase(), f = String(folder).toLowerCase();
        return d === f || d.indexOf(f + '/') === 0 || d.slice(-f.length - 1) === '/' + f;
      });
      startE = pickBest(inDir);
    }
    if (!startE) startE = pickBest(keep.filter(function (e) { return DOS_EXEC[e.ext]; }));

    var needsChoice=false;
    if (keep.some(function(e){return e.hostLauncher;}) && !startArgs && !commands.some(function(cmd){
      var hit=find(cmd.line,cmd.dir);return hit && hit.e===startE;
    })) {
      var plausible=keep.filter(function(e){return DOS_EXEC[e.ext] && !e.hostLauncher && !DOS_SKIP.test(e.base);});
      if(plausible.length===1) startE=plausible[0];
      else if(plausible.length>1 || !startE || DOS_SKIP.test(startE.base)) needsChoice=true;
    }
    if (selection && selection.run && keep.includes(selection.run) && selection.run!==startE) {
      startE=selection.run;
      startArgs='';
    }
    /* v1.26: dosbox_pure cannot exec a name that is not plain 8.3 — measured, a
       9-character .COM answers "Illegal command", and a name with a space is cut
       at the space. The CD image may keep its long name (imgmount resolves it),
       but the start file gets a short name of its own. */
    if (startE) {
      var stem = String(startE.base || '').replace(/\.[a-z0-9]{1,5}$/i, '');
      if (!DOS_83.test(stem)) {
        var taken = Object.create(null);
        keep.forEach(function (e) {
          if ((e.dir || '') === (startE.dir || '')) taken[String(e.base || '').toLowerCase()] = 1;
        });
        var ex = (startE.ext || 'exe').toUpperCase().slice(0, 3);
        var head = (stem.replace(/[^A-Za-z0-9_$#@!%&'()\-{}\[\]~`+]/g, '').slice(0, 6) || 'GAME').toUpperCase();
        var nm = null;
        for (var n8 = 1; n8 < 100 && !nm; n8++) {
          var cand = head + '~' + n8 + '.' + ex;
          if (!taken[cand.toLowerCase()]) nm = cand;
        }
        if (!nm) nm = 'GAME~1.' + ex;
        var full = (startE.dir ? startE.dir + '/' : '') + nm;
        notes.push('시작 파일 이름 줄임 ' + startE.base + ' → ' + nm);
        startE.base = nm;
        startE.out = full;
        if (startE.data) startE.name = full;
      }
    }

    /* the CD image, from the launcher if it names one, else the likeliest one.
       v1.26: a .cue whose track file is not in the archive cannot be mounted at
       all, so it is only taken when nothing else is on offer.
       v1.30: a small .img/.mdf is a data file unless something names it as a
       disc (see CD_MIN_IMG at DOS_CD_EXT). */
    /* a mount line inside a .bat/.conf names the disc even when the launcher's
       own autoexec.conf does not (v1.30 — only used to allow the image, never
       to choose what starts) */
    if (!wantCd && mountText) {
      String(mountText).split(/\r?\n/).forEach(function (ln) {
        var t = ln.trim();
        if (wantCd || !/^imgmount\b/i.test(t) || !/(cdrom|\-t\s*iso)/i.test(t)) return;
        var q = /"([^"]+)"/.exec(t);
        if (q) wantCd = q[1].replace(/^[A-Za-z]:/, '').replace(/\\/g, '/');
      });
    }

    function cdSize(e) { return e.usize || (e.data ? e.data.length : 0); }
    /* a small .img/.mdf with no .cue/.ccd beside it is a data file, not a disc
       (v1.30). .iso and .cue keep their old handling: a cue without its track is
       still offered last, because the banner then says why it cannot be used. */
    function cdReal(e) {
      if (!e || DOS_CD_EXT[e.ext] == null) return false;
      if (e.ext !== 'img' && e.ext !== 'mdf') return true;
      if (cdSize(e) >= CD_MIN_IMG) return true;
      var stem = String(e.base || '').replace(/\.[a-z0-9]{1,5}$/i, '').toLowerCase();
      return keep.some(function (o) {
        if (o === e || (o.dir || '') !== (e.dir || '') || (o.ext !== 'cue' && o.ext !== 'ccd')) return false;
        return String(o.base || '').replace(/\.[a-z0-9]{1,5}$/i, '').toLowerCase() === stem;
      });
    }

    var cdE = null;
    if (wantCd) {
      var cHit = find('"'+wantCd+'"', '');
      /* named by the launcher's own mount line: that one is a disc whatever it
         weighs; anything found only by extension still has to pass cdReal */
      if (cHit && DOS_CD_EXT[cHit.e.ext] != null &&
          !(cHit.e.ext === 'cue' && !cueTrack(keep, cHit.e))) cdE = cHit.e;
    }
    if (!cdE) {
      var cds = keep.filter(cdReal);
      cds.forEach(function (e) { if (e.ext === 'cue' && !cueTrack(keep, e)) e.noTrack = true; });
      cds.sort(function (x, y) {
        return ((x.noTrack ? 9 : 0) - (y.noTrack ? 9 : 0)) ||
               (DOS_CD_EXT[x.ext] - DOS_CD_EXT[y.ext]) || (x.depth - y.depth);
      });
      cdE = cds[0] || null;
      if (cdE && cdE.noTrack) notes.push('cue의 트랙 파일 없음 · ' + cdE.base);
    }

    if (selection && selection.cd && keep.includes(selection.cd)) cdE=selection.cd;
    return { keep: keep, needsChoice:needsChoice, start: startE, args: startArgs, cd: cdE, notes: notes, hint: !!hintText };
  }

  /* ---------- the CD image a .cue names in its own text (v1.26) --------------
     A .cue does not carry the disc: it points at the track file by name
     (`FILE "캠퍼스.BIN" BINARY`). When the archive's Korean names are aliased
     (캠퍼스.BIN → F02.BIN) the cue still says the old name, and dosbox_pure
     mounts a drive that has nothing on it — measured: it prints "Could not load
     image file" and "Drive D is mounted", and `dir d:\` answers `Illegal Path.`
     The game then asks for its CD forever, which is exactly what 《캠퍼스 러브
     스토리》 did. So: find the track file that is really in the archive, write its
     name into the cue, and if there is no track file at all let another image
     (.iso / .bin / .img / .mdf) take the mount instead. */
  var CUE_TRACK = { bin: 1, img: 1, iso: 1, mdf: 1 };

  function cueTrack(keep, cue) {
    if (!cue) return null;
    var dir = cue.dir || '';
    var cb = String(cue.base || '').replace(/\.[a-z0-9]{1,5}$/i, '').toLowerCase();
    /* the track a .cue carries is a raw container (.bin/.img/.mdf); a cooked
       .iso next to it is a different disc, so it only comes last */
    function pick(list, preferBase) {
      if (!list.length) return null;
      var best = list[0];
      if (!preferBase) return best;
      list.forEach(function (e) {
        var eb = String(e.base || '').replace(/\.[a-z0-9]{1,5}$/i, '').toLowerCase();
        var ob = String((e.short || e.out || '').split('/').pop()).replace(/\.[a-z0-9]{1,5}$/i, '').toLowerCase();
        if (eb === cb || ob === cb) best = e;
      });
      return best;
    }
    function inDir(exts) {
      return keep.filter(function (e) {
        return e !== cue && exts[e.ext] && (e.dir || '') === dir;
      });
    }
    var raw = pick(inDir({ bin: 1, img: 1, mdf: 1 }), true) || pick(inDir({ iso: 1 }), false);
    if (raw) return raw;
    return pick(keep.filter(function (e) { return e !== cue && CUE_TRACK[e.ext]; }), true);
  }

  /* the track file name a .cue points at, and whether it is really in the archive */
  function cueRef(text) {
    var m = /FILE\s+("[^"\r\n]*"|\S+)/i.exec(String(text));
    if (!m) return '';
    var r = m[1];
    return (r.charAt(0) === '"' ? r.slice(1, -1) : r).trim();
  }
  function cueHas(keep, ref) {
    var b = String(ref || '').split(/[\\/]/).pop().toLowerCase();
    if (!b) return false;
    return keep.some(function (e) {
      return String(e.base || '').toLowerCase() === b ||
             String((e.short || '').split('/').pop()).toLowerCase() === b ||
             String((e.out || '').split('/').pop()).toLowerCase() === b;
    });
  }

  /* every FILE line a .cue carries, in order — a disc can have more than one track */
  function cueFiles(text) {
    var out = [], re = /FILE\s+("[^"\r\n]*"|\S+)/gi, m;
    while ((m = re.exec(String(text || '')))) {
      if (out.length > 32) break;
      var r = m[1];
      out.push((r.charAt(0) === '"' ? r.slice(1, -1) : r).trim());
    }
    return out;
  }

  /* the cue is handled as bytes (cp949 cues are common), so a name inside it is
     decoded only to be compared: the Korean name in the archive is real UTF-8 and
     never equals the raw bytes */
  function cueName(s) {
    var b = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xFF;
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) {}
    try { return new TextDecoder('euc-kr').decode(b); } catch (e) {}
    return s;
  }
  // Resolve relative to this particular cue. Multi-disc games can have
  // identically named tracks. Never silently take another disc's track.
  function cueEntry(keep, ref, cue) {
    var path=cueName(String(ref||'')).replace(/\\/g,'/').toLowerCase();
    var name=path.split('/').pop();
    if (!name) return null;
    var candidates=(keep||[]).filter(function(e){
      return [e.short,e.out,e.base].some(function(p){
        return p && p.split('/').pop().toLowerCase()===name;
      });
    });
    if (!cue || candidates.length<2) return candidates[0]||null;
    var dir=cue.short.split('/').slice(0,-1);
    path.split('/').forEach(function(p){
      if (p==='..') dir.pop();
      else if (p && p!=='.') dir.push(p);
    });
    return candidates.find(function(e){return e.short.toLowerCase()===dir.join('/').toLowerCase();}) ||
      candidates.find(function(e){return inDirOf(e,cue);}) || null;
  }

  /* put the real track file's name into the cue's FILE lines, keeping every other
     byte (these cues are often cp949, so the text is handled as bytes).
     v1.34 — every FILE line, not only the first: measured on the core, a cue with
     a second track file (`FILE "캠퍼스02.BIN"`, aliased to F02.BIN in the archive)
     made dosbox_pure answer "Could not load image file" and mount an empty drive,
     which is exactly the screen where the game asks for its CD. */
  function cuePatch(text, keep, cue) {
    var changed = 0;
    var out = String(text).replace(/(FILE\s+)("[^"\r\n]*"|\S+)/gi, function (m, head, ref) {
      var q = ref.charAt(0) === '"';
      var cur = q ? ref.slice(1, -1) : ref;
      var hit = cueEntry(keep, cur, cue);
      if (!hit) return m;
      var from=cue && cue.dir ? cue.dir.split('/') : [];
      var to=(hit.out || hit.base).split('/');
      while (from.length && from[0]===to[0]) {from.shift();to.shift();}
      var target=from.map(function(){return '..';}).concat(to).join('/');
      if (target===cur) return m;
      changed++;
      return head + (q || /\s/.test(target) ? '"'+target+'"' : target);
    });
    return { text: out, changed: changed };
  }

  /* ---- v1.34 — which file in the archive really is the disc's data track -----
     Measured on the core: `-t iso` mounts a cooked .iso and a 2352-byte raw
     .bin/.img alike (it detects the sector size by itself), but a .cue whose
     first track is an audio track — or whose FILE line names something that is
     not in the archive — mounts with nothing on it: the log says `MSCDEX
     installed` and no error, `dir d:` fails, and the game asks for a CD that is
     already there. So the first 40KB of each candidate image is read once and
     searched for an ISO9660 descriptor ("CD001"); the image that has one is what
     gets mounted — the .cue first, because a cue keeps the disc's audio tracks,
     and the bare image when the cue would present no filesystem. */
  var DOS_IMG = { iso: 1, img: 1, mdf: 1, bin: 1 };
  var ISO_PVD = 40000;

  function hasFs(blob, e) {
    if (!e || e.dataOff == null || !e.csize) return Promise.resolve(null);
    if (e.method===8) {
      // Only inflate the descriptor prefix, even for a 700 MB track.
      var input=blob.slice(e.dataOff,e.dataOff+e.csize).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      var data=new Uint8Array(Math.min(ISO_PVD,e.usize)), used=0;
      function more(){return input.read().then(function(r){
        if (!r.done) {
          var chunk=r.value.subarray(0,data.length-used);
          data.set(chunk,used); used+=chunk.length;
          if (used<data.length) return more();
          input.cancel().catch(function(){});
        }
        return hasFs(new Blob([data]),{method:0,dataOff:0,csize:used});
      });}
      return more().catch(function(){return null;});
    }
    if (e.method) return Promise.resolve(null);
    var len = Math.min(e.csize, ISO_PVD);
    return blob.slice(e.dataOff, e.dataOff + len).arrayBuffer().then(function (b) {
      var u8 = new Uint8Array(b);
      for (var i = 0; i + 5 <= u8.length; i++) {
        if (u8[i] !== 0x43 || u8[i + 1] !== 0x44) continue;     /* C D */
        if (u8[i + 2] === 0x30 && u8[i + 3] === 0x30 && u8[i + 4] === 0x31) return true;
      }
      return false;
    }).catch(function () { return null; });
  }

  function inDirOf(e, cue) { return (e.dir || '') === ((cue && cue.dir) || ''); }

  function chooseDisc(blob, plan, ctext) {
    if (!plan.cd) return Promise.resolve(null);
    var cue = plan.cd.ext === 'cue' ? plan.cd : null;
    var refs = cue ? cueFiles(ctext) : [];
    var track = null, missing = false, i;
    if (cue) {
      /* the track the cue's own first FILE line names is the one the core reads
         as track 1; a FILE that names nothing in the archive makes the whole cue
         unmountable, so the image is then mounted on its own */
      if (refs.length) track = cueEntry(plan.keep, refs[0], cue);
      for (i = 0; i < refs.length; i++) if (!cueEntry(plan.keep, refs[i], cue)) missing = true;
      if (!track) track = cueTrack(plan.keep, cue);
    }
    var raws = [];
    if (track) raws.push(track);
    if (!cue) raws.push(plan.cd);
    plan.keep.forEach(function (e) {
      if (e === cue || raws.indexOf(e) >= 0) return;
      if (!DOS_IMG[e.ext] || (e.usize || 0) < CD_MIN_IMG) return;
      if ((e.dir || '') && cue && !inDirOf(e, cue)) return;
      raws.push(e);
    });
    function probe(k) {
      if (k >= raws.length) return Promise.resolve(null);
      return hasFs(blob, raws[k]).then(function (ok) { return ok ? raws[k] : probe(k + 1); });
    }
    var cueOk = (cue && track && !missing)
      ? hasFs(blob, track).then(function (ok) { return !!ok; })
      : Promise.resolve(false);
    return cueOk.then(function (ok) {
      if (ok) return { kind: 'cue', e: track };
      return probe(0).then(function (hit) { return { kind: 'raw', e: hit || raws[0] || null }; });
    }).then(function (pick) {
      if (!pick || !pick.e) return null;
      var m = { kind: pick.kind, path: pick.kind === 'cue' ? cue.out : pick.e.out, altPath: null };
      /* the other way to mount the same disc, tried once in the conf before the
         player gives up on D: */
      if (pick.kind === 'cue') m.altPath = track ? track.out : null;
      else if (cue) m.altPath = cue.out;
      return m;
    }).catch(function () { return null; });
  }

  /* the archive's own DOSBOX.CONF — mount the archive as C:, mount the CD as D:
     when it has one, step into the game's folder and start it. Never empty: with
     nothing to run it still lists the drive so the screen says what happened. */
  function dosConf(plan, mode) {
    var bat = mode === 'bat';
    var L = [];
    if (!bat) L.push('[autoexec]');
    L.push('@echo off');
    if (!bat) { L.push('mount c /'+(plan.root||'')); L.push('c:'); }
    L.push('cd \\');
    if (!bat) L.push('cls');
    if (plan.cd) {
      /* v1.26 — measured against the real dosbox_pure core:
           · `-t iso` and `-t cdrom` are the same code path (the core rewrites
             cdrom → iso), so the type never was the problem;
           · a DOSBOX.CONF session mounts nothing by itself — if this line fails
             there is no D: at all, the game just says "insert the CD";
           · a mount that fails still answers "Drive D is mounted", so the only
             honest test is whether the drive can be read.
         So drop a drive left over from an earlier run, mount ours, and leave the
         result in PA_CD.LOG where the player reads it back after boot. */
      /* v1.34 — the plan says what to mount (the cue, or the data image on its
         own when the cue would present no filesystem) and, when there is another
         way to mount the same disc, that one is tried once before giving up.
         The readability test is done once at the end, so the log carries exactly
         one verdict: an error line from the first attempt that the second one
         repaired must not be read back as a failure (that was the v1.27 banner
         over a running game). */
      var tgt = (plan.mount && plan.mount.path) || plan.cd.out;
      var alt = (plan.mount && plan.mount.altPath) || '';
      L.push('imgmount -u d > nul');
      L.push('imgmount d "' + tgt + '" -t iso > c:\\PA_CD.LOG');
      if (alt && alt !== tgt) {
        L.push('if not exist d:\\*.* imgmount -u d >> c:\\PA_CD.LOG');
        L.push('if not exist d:\\*.* imgmount d "' + alt + '" -t iso >> c:\\PA_CD.LOG');
      }
      L.push('if exist d:\\*.* echo PA-CD-OK >> c:\\PA_CD.LOG');
      L.push('if not exist d:\\*.* echo PA-CD-FAIL >> c:\\PA_CD.LOG');
    }
    if (plan.start) {
      if (plan.start.dir) {
        plan.start.dir.split('/').forEach(function (d) {
          L.push('cd ' + (DOS_83.test(d) ? d : '"' + d + '"'));
        });
      }
      L.push((/\s/.test(plan.start.base) ? '"' + plan.start.base + '"' : plan.start.base) +
             (plan.args ? ' ' + plan.args : ''));
    } else if (plan.cd) {
      L.push('d:');
      L.push('dir /p');
    } else {
      L.push('dir /p');
    }
    return L.join('\r\n') + '\r\n';
  }

  /* v1.37c — the light path renames Korean or over-long entries to DOS aliases
     (게임.EXE → F01.EXE) exactly as normalizeDos does, but it used to copy every
     entry back as its original compressed bytes. A launcher still said
     `게임.EXE`, DOS answered "Bad command or file name" and the screen fell to
     its own prompt. The small text files are now inflated, rewritten and stored
     fresh; big binaries keep their raw slice so memory stays flat. */
  var DOS_TEXT_MAX = 65536, DOS_TEXT_CAP = 24;
  /* old name → alias, for every differing segment of a renamed path: the file's
     own name and the folder it sits in (`cd \\게임` in a launcher has to become
     `cd \\D01` as well, or the batch file starts in a folder that is not there).
     Longer names first so a folder name never eats the start of a file name. */
  function pathPairs(list) {
    var out = [], seen = Object.create(null);
    (list || []).forEach(function (p) {
      var a = String(p[0] || '').split('/'), b = String(p[1] || '').split('/');
      if (!a.length || a.length !== b.length) return;
      for (var i = 0; i < a.length; i++) {
        if (!a[i] || !b[i] || a[i] === b[i]) continue;
        if (a[i].toLowerCase() === b[i].toLowerCase()) continue;
        var k = a[i] + '\u0000' + b[i];
        if (seen[k]) continue;
        seen[k] = 1;
        out.push([a[i], b[i]]);
      }
    });
    out.sort(function (x, y) { return y[0].length - x[0].length; });
    return out;
  }
  function aliasPairsOf(plan) {
    var list = [];
    ((plan && plan.keep) || []).forEach(function (e) {
      var a = String(e.short || ''), b = String(e.out || '');
      if (a && b && a !== b) list.push([a, b]);
    });
    return pathPairs(list);
  }
  function patchDosText(blob, plan, pairs) {
    var jobs = [];
    ((plan && plan.keep) || []).forEach(function (e) {
      if (jobs.length >= DOS_TEXT_CAP) return;
      if (!/\.(bat|cmd|ini|conf)$/i.test(String(e.out || ''))) return;
      if (e.dataOff == null) return;
      if (!(e.usize > 0) || e.usize > DOS_TEXT_MAX) return;
      if (plan.cd && e === plan.cd) return;   /* the cue has its own repair */
      jobs.push(e);
    });
    if (!jobs.length) return Promise.resolve(null);
    return Promise.all(jobs.map(function (e) {
      return readEntryText(blob, e, DOS_TEXT_MAX).then(function (bytes) {
        var r = rewriteAliases(bytes, pairs);
        return r ? { name: e.out, data: r.data, hits: r.hits } : null;
      }).catch(function () { return null; });
    })).then(function (res) {
      var map = Object.create(null), hits = 0, files = 0;
      res.forEach(function (r) { if (!r) return; map[r.name] = r.data; hits += r.hits; files++; });
      return hits ? { map: map, hits: hits, files: files } : null;
    });
  }

  // Selection is confined to entries in this archive. Keep names as text.
  function selectDos(entries,plan,rom) {
    if ((!id('pt-manual').checked && !plan.needsChoice) || rom.choice) return Promise.resolve(rom.choice);
    var dialog=id('pt-chooser');
    if (!dialog.showModal) return Promise.resolve(null);
    id('pt-why').hidden=!plan.needsChoice;
    function choices(box,items,chosen){
      box.replaceChildren(new Option('자동 선택'+(chosen?' · '+chosen.short:''),''));
      items.forEach(function(e){box.add(new Option(e.short,String(entries.indexOf(e))));});
      box.disabled=!items.length;
      box.value='';
    }
    choices(id('pt-runfile'),plan.keep.filter(function(e){return DOS_EXEC[e.ext] && !e.hostLauncher;}),plan.start);
    if (plan.needsChoice && id('pt-runfile').disabled) {
      throw Error('윈도우 실행 파일만 발견했습니다. 도스용 EXE·COM·BAT가 포함된 ZIP을 선택하세요.');
    }
    choices(id('pt-image'),plan.keep.filter(function(e){
      return DOS_CD_EXT[e.ext]!=null || (e.ext==='bin' && e.usize>=CD_MIN_IMG);
    }),plan.cd);
    return new Promise(function(resolve){
      dialog.returnValue='';
      dialog.onclose=function(){
        dialog.onclose=null;
        if(dialog.returnValue!=='run'){resolve(false);return;}
        rom.choice={run:id('pt-runfile').value,cd:id('pt-image').value};
        resolve(rom.choice);
      };
      dialog.showModal();
    });
  }

  function lightPatch(rom, mode, index) {
    var blob = rom.blob;
    bootStep('큰 도스 롬 살피는 중… (압축을 풀지 않고 목록만 읽습니다)');
    return (index ? Promise.resolve(index) : readZipIndex(blob)).then(function (entries) {
      return localOffsets(blob,entries).then(function(){return launchHints(blob,entries);}).then(async function (read) {
        var hintBytes = read[0], mountText = read[1];
        var plan = planDos(entries, hintBytes || '', false, mountText);
        var selected=await selectDos(entries,plan,rom);
        if (selected===false) return {cancelled:true};
        if (selected && (selected.run || selected.cd)) {
          plan=planDos(entries,hintBytes || '',false,mountText,{run:entries[selected.run],cd:entries[selected.cd]});
        }
        // Standalone raw BIN data tracks are not always shipped with a CUE.
        // Do not mistake an ordinary game resource for a CD.
        if (!plan.cd) {
          var bins=plan.keep.filter(function(e){return e.ext==='bin' && e.usize>=CD_MIN_IMG;});
          for (var bin of bins.sort(function(a,b){return b.usize-a.usize;}).slice(0,8)) {
            if (await hasFs(blob,bin)) {plan.cd=bin;break;}
          }
        }
        if (!plan.keep.length) return { blob: null, reason: '압축 안에 쓸 수 있는 파일이 없습니다' };

        return Promise.resolve().then(function () {
          /* v1.26: a .cue names its track file in its own text, so the aliased name
             has to be written into it. The cue is small, so it is inflated, fixed
             and put back as a stored entry in place of the original.
             v1.34: the cue is read even when it looks right, because which track
             is track 1 decides whether the drive has a filesystem at all. */
          var isCue = !!(plan.cd && plan.cd.ext === 'cue');
          var cP = isCue
            ? readEntryText(blob, plan.cd, 65536).then(function (cp) { return cp ? latin1Str(cp) : ''; })
                .catch(function () { return ''; })
            : Promise.resolve('');
          return cP.then(function (ctext) {
            return chooseDisc(blob, plan, ctext).then(function (mount) {
              if (mount && st.compat && mount.kind==='cue' && mount.altPath) {
                mount={kind:'raw',path:mount.altPath,altPath:mount.path};
              }
              if (mount) plan.mount = mount;
              if (!isCue || !ctext) return null;
              var fixed = cuePatch(ctext, plan.keep);
              if (!fixed.changed) return null;
              plan.notes.push('cue 트랙 이름 수정 ' + fixed.changed + '건');
              return latin1Bytes(fixed.text);
            });
          });
        }).then(function (cueText) {
          var pairs = aliasPairsOf(plan);
          return (pairs.length
            ? patchDosText(blob, plan, pairs).catch(function () { return null; })
            : Promise.resolve(null)
          ).then(function (patched) {
            var conf = mode !== 'bat';
            // /data, /dev etc. are Emscripten directories. DOS searches case
            // insensitively, so a pack with DATA/ would enter the wrong folder.
            if (conf && (plan.cd || st.compat || plan.keep.some(function(e){return /^(data|home|proc|dev|tmp|shader)(\/|$)/i.test(e.out);})))
              plan.root='PAGAME';
            var text = dosConf(plan, mode);
            var items = [{ name: conf ? 'DOSBOX.CONF' : 'DOSBOX.BAT', data: new TextEncoder().encode(text) }];
            if (patched) plan.notes.push('런처 안 파일명 ' + patched.hits + '건 치환');
            plan.keep.forEach(function (e) {
              if (e.dataOff == null) return;   /* local header unreadable: leave it out */
              if (cueText && e === plan.cd) {
                items.push({ name: e.out, data: cueText });
                return;
              }
              if (patched && patched.map[e.out]) {
                items.push({ name: e.out, data: patched.map[e.out] });
                return;
              }
              items.push({
                name: e.out, method: e.method, crc: e.crc, csize: e.csize, usize: e.usize,
                dataOff:e.dataOff,packed:e.packed
              });
            });
            if(plan.root) items.slice(1).forEach(function(e){e.name=plan.root+'/'+e.name;});
            var direct=!STREAM_OFF && window.PA_STREAM?.version==='140' &&
              items.every(function(e){return e.data || e.method===0 || e.method===8;});
            var out=blob;
            if (!direct) {
              items.forEach(function(e){if(!e.data)e.data=blob.slice(e.dataOff,e.dataOff+e.csize);});
              out=buildZipRaw(items);
            }
            var note = plan.notes.slice();
            if (plan.start) note.push('시작 파일 ' + (plan.start.dir ? plan.start.dir + '/' : '') + plan.start.base);
            if (plan.cd) note.push('CD 이미지 ' + ((plan.mount && plan.mount.path) || plan.cd.out) +
                                   (plan.mount && plan.mount.kind === 'raw' ? ' (트랙 파일 직접)' : ''));
            var bare = !plan.start && !plan.cd;
            if (!plan.start) note.push(bare ? '시작 파일 없음 · dir만' : 'CD만 찾음 · d: 에서 dir');
            /* the conf is short and is the only way to see what the core was told */
            try { console.info('[PA] DOS plan', text.replace(/\r\n/g, ' | '), note.join(' · ')); } catch (e) {}
            bootStep('큰 도스 롬 정리 · ' + note.join(' · '));
            return { blob: out, items:direct?items:null, note: note.join(' · '), bare: bare };
          });
        });
      });
    }).then(function (res) {
      if (res && res.cancelled) return null;
      if (!res || !res.blob) return rom;
      if(res.items)return {sys:rom.sys,name:rom.name,blob:blob,size:blob.size,items:res.items,note:res.note,bare:res.bare};
      var f = new File([res.blob], rom.name, { type: 'application/zip' });
      return { sys: rom.sys, name: rom.name, blob: f, size: f.size, note: res.note, bare: res.bare };
    });
  }

  function prepDos(rom, mode) {
    if (!rom || rom.sys !== 'dos') return Promise.resolve(rom);
    if (!HAS_DECOMP) return Promise.resolve(rom);
    if (!rom.blob) return Promise.resolve(rom);
    /* v1.29 — past 64MB nothing of this file is read into the page: a loose
       .exe/.com is packed from a Blob slice, and a loose .iso/.bin is handed
       straight to the core.
       v1.32 — this branch must not catch a .zip/.dosz. It did: `return rom`
       stood under the size test alone, so every dos archive past 64MB skipped
       the whole planner and the core got the raw pack — no DOSBOX.CONF, no CD
       mount, dosbox_pure's own shell (Z:\>) instead of the game. 《캠퍼스 러브
       스토리》(640MB) and 《창세기전 2》(~700MB) both came back to that prompt
       from v1.29 on, while v1.27c planned them. An archive always goes on to
       lightPatch() below; only a loose file is handed over as it is. */
    if (rom.blob.size > LARGE_ZIP) {
      if (/\.(exe|com|bat)$/i.test(rom.name || '')) return bigSingleDos(rom, mode);
      if (!/\.(zip|dosz)$/i.test(rom.name || '')) return Promise.resolve(rom);
    }
    /* anything past 64MB — by compressed size OR by what it holds — is patched
       from the central directory instead of being inflated: a 640MB pack would
       otherwise be dropped back to DOSBox Pure's own Z:\> shell, and a 70MB
       game compressed into a few KB would be inflated in full (v1.24) */
    if (/\.(zip|dosz)$/i.test(rom.name || '')) {
      return readZipIndex(rom.blob).then(function(list){
        var total=list.reduce(function(sum,e){return sum+e.usize;},0);
        if (list.truncated) throw Error('ZIP에 파일이 너무 많습니다.');
        if (id('pt-manual').checked || total>HEAVY_ZIP || rom.blob.size>LARGE_ZIP ||
            list.some(function(e){return /\.(bat|cmd|conf|cue|iso|mdf)$/i.test(e.name);}))
          return lightPatch(rom,mode,list);
        return smallDos(rom,mode);
      });
    }
    return smallDos(rom, mode);
  }

  /* v1.29 — one big .exe/.com: the same start-up file smallDos writes, but the
     program's own bytes are referenced instead of read. */
  function bigSingleDos(rom, mode) {
    var full = String(rom.name || 'game');
    var alias = asciiAlias(full, { n: 0 }).name || 'GAME.EXE';
    var text = dosConf({ start: { dir: '', base: alias }, cd: null, keep: [] }, mode);
    return buildZipBlobs([
      { name: mode === 'bat' ? 'DOSBOX.BAT' : 'DOSBOX.CONF',
        blob: new Blob([new TextEncoder().encode(text)]) },
      { name: alias, blob: rom.blob }
    ]).then(function (blob) {
      var f = new File([blob], base(full) + '.zip', { type: 'application/zip' });
      bootStep('큰 도스 롬 정리 · 시작 파일 ' + alias);
      return { sys: rom.sys, name: rom.name, blob: f, size: f.size };
    });
  }

  function smallDos(rom, mode) {
    if (!rom.blob) return Promise.resolve(rom);
    var single = !/\.(zip|dosz)$/i.test(rom.name || '');
    if (single && !/\.(exe|com|bat)$/i.test(rom.name || '')) return Promise.resolve(rom);
    bootStep('도스 롬 살피는 중…');
    /* a loose .exe/.com gets the same treatment: it is packed with the same
       start-up file, so it also boots from a plain drive (v1.23) */
    var load = single
      ? rom.blob.arrayBuffer().then(function (b) {
          var u8 = new Uint8Array(b);
          return [{ name: rom.name, data: u8, usize: u8.length }];
        })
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

  /* ---------------- v1.35 — stream the rom straight into the core ----------------
     The archive is never read into an ArrayBuffer: pa-stream-v135.js reads it off
     the disk the browser already keeps it on, inflates one entry at a time and
     writes the bytes into the core's filesystem in 4MB pieces. That is the whole
     fix for the 600~700MB packs, which used to sit in memory twice (archive +
     unpacked tree) and then a third time while being cloned into a worker.
     downloadRom is wrapped on the class before the first instance finishes
     loading, so EmulatorJS never reaches its own fetch/unzip path. If pa-stream
     cannot read an archive (7z, zip64, damaged header) it says so and hands the
     job back to EJS unchanged. */
  var STREAM_OFF = /[?&]pa=off\b/.test(location.search);
  function hookStream(h) {
    if (STREAM_OFF) return;
    window.PA_HOOK = h;
    var tries = 0;
    (function look() {
      var emu = window.EJS_emulator;
      if (!emu) { if (++tries < 3000) setTimeout(look, 10); return; }
      var P = emu.constructor && emu.constructor.prototype;
      if (!P || P.__paStream) return;
      P.__paStream = true;
      var orig = P.downloadRom;
      P.downloadRom = function () {
        var self = this, cur = window.PA_HOOK;
        if (!cur || cur.used || !cur.blob || !window.PA_STREAM || !self.gameManager || !self.gameManager.FS) {
          return orig.call(self);
        }
        cur.used = true;
        if (self.getCore()==='dosbox_pure') st.phase='ZIP 읽기';
        return window.PA_STREAM.mount(self, cur.blob, {
          name: cur.name, items:cur.items,
          onStage: function (t) { if (cur.onStage) cur.onStage(t); },
          onProgress: function (n, tot) { if (cur.onProgress) cur.onProgress(n, tot); }
        }).then(function (r) {
          if (r && r.fallback) {
            console.info('[PA] stream → EJS (' + r.fallback + ')');
            cur.blob = null;
            return orig.call(self);
          }
          self.fileName = r.fileName;
          if (self.getCore()==='dosbox_pure') {
            st.phase='게임 시작';
            // EJS swallows exceptions from callMain and shows a generic error.
            var main=self.Module.callMain;
            var fail=self.startGameError, event=self.callEvent;
            // The stock failure menu and exit event both call WASM exports.
            // They cannot safely run when callMain itself failed to initialize.
            self.startGameError=function(message){
              if (!self.paInitFailed) return fail.apply(self,arguments);
              self.failedToStart=true;
              if (window.EJS_emulator===self && st.running) onEmuError(message);
            };
            self.callEvent=function(name){
              if (!(self.paInitFailed && name==='exit')) return event.apply(self,arguments);
            };
            self.Module.callMain=function(){
              st.phase='도스 코어 실행';
              try {
                var result=main.apply(this,arguments);
                st.phase='화면·소리 초기화';
                return result;
              } catch(err) {
                self.paInitFailed=true;
                st.detail=String(err?.message||err).slice(0,96);
                throw err;
              }
            };
          }
          try { self.config.gameUrl = 'game'; } catch (e) {}
          bootStep('롬을 코어에 넣었습니다 · 코어 부팅 중…');
          return null;
        }).catch(function (err) {
          if (cur.blob && (cur.items || cur.blob.size>67108864 || err.invalidArchive)) {
            clearTimeout(st.bootTimer);
            bootFail('디스크를 읽지 못했습니다',err.message || '파일 상태와 남은 저장 공간을 확인하세요.');
            cur.blob=null;
            return new Promise(function(){}); // EJS must not start a partial filesystem.
          }
          console.info('[PA] stream 실패 → EJS', (err && err.message) || err);
          cur.blob = null;
          return orig.call(self);
        });
      };
    })();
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
    stopFps();
    /* the rom as the user gave it stays here: a retry must start from it again,
       not from the archive this page already rewrote */
    st.src={sys:rom.sys,name:rom.name,blob:rom.blob,size:rom.size,choice:rom.choice};
    st.compat=sy.id==='dos' && (!!alt || new URLSearchParams(location.search).get('mode')==='compat');
    st.phase='코어 준비'; st.detail=''; st.cdStatus='';
    st.dosMode='conf';
    st.altTried = !!alt;
    id('pt-sys').value = sy.id;
    id('pt-idle').hidden = true;
    id('pt-stage').hidden = false;
    st.kbmap = kbMapFor();
    closeKb();
    syncKbBtn();
    syncMouse();
    renderCtrl();
    layoutSoon();

    var game = id('pt-game');
    game.innerHTML = '';
    bootShow('롬 불러오는 중…', rom.name + ' · ' + sy.ko + ' / ' + sy.core +
      (rom.size > 64 * 1024 * 1024 ? ' · 큰 롬이라 준비에 시간이 걸릴 수 있습니다' : ''));

    var seq = ++st.launchSeq;
    var fileName = rom.name || 'game';

    bootStep(window.crossOriginIsolated ? '에뮬레이터 코어 로딩 중… (스레드 사용 가능)' : '에뮬레이터 코어 로딩 중…');
    prepDos(st.src, st.dosMode).then(function (ready) {
      if (seq !== st.launchSeq) return;
      if (!ready) { eject(); return; }
      startEmu(ready, ready.items ? fileName : ready.blob.name || fileName, sy, seq);
    }).catch(function(err){
      if (seq===st.launchSeq) bootFail('도스 파일 확인 실패',err.message || 'ZIP을 확인하세요.');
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
    window.EJS_disableLocalStorage=!!st.compat;
    if (st.compat) {
      window.EJS_defaultOptions.dosbox_pure_cycles='13400';
      window.EJS_defaultOptions.dosbox_pure_memory_size='32';
    }
    window.EJS_onGameStart = function () { if (seq===st.launchSeq && st.running) onStarted(); };
    window.EJS_onSaveState = function () {};
    window.EJS_emulator = null;

    /* a 600MB DOS pack is copied into the core's memory before its first frame:
       give the really big ones minutes, not 70 seconds */
    var wait = 70000;
    if (rom.size > 64 * 1024 * 1024) wait = 150000;
    if (rom.size > 300 * 1024 * 1024) wait = 330000;
    clearTimeout(st.bootTimer);
    st.bootTimer = setTimeout(function () {
      if (!st.started && st.running) {
        bootFail('게임 화면이 뜨지 않았습니다',
          '코어 로딩이 ' + Math.round(wait / 1000) + '초를 넘었습니다. 큰 롬은 준비에 오래 걸리거나 이 기기의 메모리가 모자랄 수 있습니다. 한 번 더 시도해 보세요.');
      }
    }, wait);

    if (rom.items) window.PA_STREAM.prepareDisc(rom.blob,rom.items,st.altTried);
    hookStream({
      blob: rom.blob, name: fileName, items:rom.items,
      onStage: function (t) { bootStep(t); },
      onProgress: function (n, tot) { if (tot > 8 * 1048576) bootStep('롬 압축을 푸는 중… ' + Math.min(99, Math.round(100 * n / tot)) + '% · ' + Math.round(tot / 1048576) + 'MB'); }
    });
    loadScript(CDN + 'loader.js').then(function () {
      hookCompression(UNZIP_LOCAL);
      watchCanvas(0,seq);
      watchEmuError(seq);
      if (rom.size > 64 * 1024 * 1024) {
        bootStep('롬 데이터 준비 중… ' + Math.round(rom.size / 1048576) + 'MB · 코어 준비 중');
      }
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

  // A failed threaded core can retain the heap and workers. Pass the
  // original File once through IndexedDB, then start in a fresh document.
  async function freshDos(alt) {
    var key='retry-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),function(n){return n.toString(16).padStart(2,'0');}).join(''), seq=++st.launchSeq;
    st.running=false;
    clearTimeout(st.bootTimer);
    bootShow(alt?'호환 모드로 다시 시작합니다':'다시 시작합니다','도스 코어 초기화 중…');
    try {
      await dbPut('handoff',Object.assign({},st.src,{id:key,retry:alt}));
      if (seq!==st.launchSeq) {await dbDel('handoff',key);return;}
      var dest=new URL(location.href);
      dest.searchParams.set('retry',key);
      location.replace(dest.href);
    } catch (_) {
      if (seq===st.launchSeq) bootFail('다시 시작할 공간이 부족합니다', '창을 닫고 호환 모드에서 ZIP을 다시 선택하세요. '+st.phase+' · '+st.detail);
    }
  }

  function onEmuError(txt) {
    if (st.started) return;
    clearTimeout(st.bootTimer);
    var dos = st.rom && st.rom.sys === 'dos';
    if (dos && !st.compat && st.src && (st.detail || /Failed to start game|시작.*실패/i.test(txt))) {
      freshDos(true);
      return;
    }
    st.running = false;
    var detail=(st.compat?'호환 모드 · ':'')+st.phase+' · '+(st.detail||txt);
    var file=(st.rom?.note||'').split(' · ').filter(function(n){return /^(시작 파일|CD 이미지)/.test(n);});
    bootFail('이 게임을 실행하지 못했습니다',dos ? [detail].concat(file).join(' · '):txt);
  }

  function watchCanvas(n,seq) {
    if (seq!==st.launchSeq || !st.running || st.started) return;
    var c = document.querySelector('#pt-game canvas');
    if (c && c.width>0 && window.EJS_emulator?.started) { onStarted(); return; }
    if (n < 400) setTimeout(function () { watchCanvas(n+1,seq); },250);
  }

  /* v1.26 — the conf leaves the CD mount's own output in PA_CD.LOG. Read it back
     once the picture is up and say plainly when the CD did not come up, instead
     of leaving the game to ask for a disc the player cannot see.
     v1.27 — only a log that names the failure is a failure. 《캠퍼스 러브 스토리》
     was mounted and running while the banner said otherwise: the conf's own
     `if exist d:\*.*` probe answered "nothing there" even though the disc was
     up (the log said `MSCDEX installed.`, no error), and the old test took the
     missing PA-CD-OK line as a failure. A mount that reports MSCDEX installed or
     `Drive D is mounted` and names no error is success — silence instead of a
     warning. The probe is still read, but the error lines are what decide, and a
     failed read is looked at once more a few seconds later in case the mount or
     the retry only lands afterwards. */
  var CD_ERR = /(?:Could not load image file|Image file not found|Invalid file format|Unable to (?:open|load|mount|read))[^\r\n]*/i;
  function cdCheck(tries,seq) {
    if (seq!==st.launchSeq || !st.started) return;
    var M = null;
    try { M = window.EJS_emulator && window.EJS_emulator.Module; } catch (e) { M = null; }
    if (!M || !M.FS) return;
    var txt = '';
    try { txt = new TextDecoder('latin1').decode(M.FS.readFile(M.FS.analyzePath('/PAGAME/PA_CD.LOG').exists?'/PAGAME/PA_CD.LOG':'/PA_CD.LOG')); } catch (e) {}
    if (!txt) {
      if ((tries||0)<3 && st.started) setTimeout(function(){cdCheck((tries||0)+1,seq);},2000);
      return;
    }
    /* the log's own verdict decides, not an error line left by a first attempt
       that the second mount repaired (v1.34 — the readability test runs once,
       after every attempt, so exactly one PA-CD-OK or PA-CD-FAIL is in there) */
    var ok = /PA-CD-OK/i.test(txt);
    var bad = CD_ERR.exec(txt) || /PA-CD-FAIL/i.exec(txt);
    st.cdStatus=ok?'D 드라이브 정상':bad?'D 드라이브 오류':'CD 확인 중';
    if (ok) {
      try { console.info('[PA] CD 마운트 OK · 로그', txt.replace(/\r\n/g, ' | ').slice(0, 200)); } catch (e) {}
      return;
    }
    if (bad) {
      if ((tries || 0) < 1) { setTimeout(function () { cdCheck((tries || 0) + 1,seq); }, 3500); return; }
      try { console.warn('[PA] CD 마운트 실패', txt.replace(/\r\n/g, ' | ')); } catch (e) {}
      osd('CD 이미지를 D:로 걸지 못했습니다 · ' + bad[0] +
          ' · 게임이 CD를 찾고 있다면 CD 이미지가 들어 있는 zip으로 다시 시도해 주세요', true);
      return;
    }
    /* no error named and no verdict line: say what the log has, without calling
       it a failure (a mount that only says MSCDEX installed is not evidence) */
    try { console.info('[PA] CD 마운트 확인 불가 · 로그',
                       txt.replace(/\r\n/g, ' | ').slice(0, 200)); } catch (e) {}
  }

  function onStarted() {
    if (st.started) return;
    st.started = true;
    st.startedAt = Date.now();
    clearTimeout(st.bootTimer);
    st.emu = window.EJS_emulator || null;
    try { if (st.emu) st.emu.toggleVirtualGamepad(false); } catch (e) {}
    setTimeout(bootHide, 220);
    startFps();
    osd('실행 중 · ' + (st.rom ? st.rom.name : 'ROM') + ' · [메뉴]에서 세이브와 설정', false);
    if (st.rom && st.rom.bare) {
      setTimeout(function () {
        osd('도스 롬에서 시작 파일을 찾지 못했습니다 · 화면의 프롬프트에 dir 을 쳐 보세요', true);
      }, 2600);
    } else if (st.rom && st.rom.sys === 'dos') {
      setTimeout(cdCheck, 2400,0,st.launchSeq);
    }
    id('pt-idle').hidden = true;
    id('pt-stage').hidden = false;
    st.kbmap = kbMapFor();
    renderCtrl();
    syncKbBtn();
    syncMouse();
    fitKey = '';
    layoutSoon();
    fitPicture();
    setTimeout(fitPicture, 250);
    setTimeout(fitPicture, 1200);
  }

  function startWith(files) {
    if (!files || !files.length) return;
    if (files.length === 1) {
      var f = files[0];
      var sid = st.sys==='psp' && /\.zip$/i.test(f.name) ? 'psp' : sysFor(f.name) || st.sys;
      st.sys = sid;
      launch({ sys: sid, name: f.name, blob: f, size: f.size });
      return;
    }
    var name = base(files[0].name) + '.zip';
    bootShow('파일 묶는 중…', files.length + '개 파일을 하나로 묶습니다');
    zipFiles(files, name).then(function (zip) {
      launch({ sys: st.sys, name: name, blob: zip, size: zip.size });
    }).catch(function () {
      bootFail('파일 묶기 실패','모든 파일이 필요합니다. ZIP으로 묶어 다시 선택하세요.');
    });
  }

  function eject() {
    st.launchSeq += 1;
    st.running = false; st.started = false;
    st.src = null; st.altTried = false;
    stopFps();
    clearTimeout(st.bootTimer);
    bootHide(); closeQuick(true);
    try { if (st.emu && st.emu.destroy) st.emu.destroy(); } catch (e) {}
    st.emu = null;
    id('pt-game').innerHTML = '';
    id('pt-stage').hidden = true;
    id('pt-idle').hidden = false;
    osd('');
    closeKb();
    syncKbBtn();
    syncMouse();
    renderCtrl();
    refreshLib();
  }

  /* ---------------- handoff from 06 PLAY ---------------- */
  function takeHandoff(key) {
    key=key||'handoff';
    return dbGet('handoff', key).then(function (rec) {
      if (!rec || !rec.blob) return null;
      return dbDel('handoff', key).then(function () { return rec; });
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

  /* ---------------- input ----------------
     v1.24: the touch pad is the shared one (pa-pad-v124.js). On a console core
     its buttons are RetroArch pad buttons; on DOS the very same buttons are
     keyboard keys, and the round ⌨ tool under the ⓘ corner maps them. Every
     finger keeps its own pointerId, so the D-pad and a face button can be held
     together. */

  var KEYDEF = {
    ArrowUp:    { key: 'ArrowUp',    code: 'ArrowUp',     kc: 38, label: '↑' },
    ArrowDown:  { key: 'ArrowDown',  code: 'ArrowDown',   kc: 40, label: '↓' },
    ArrowLeft:  { key: 'ArrowLeft',  code: 'ArrowLeft',   kc: 37, label: '←' },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight',  kc: 39, label: '→' },
    Enter:      { key: 'Enter',      code: 'Enter',       kc: 13, label: 'Enter' },
    Space:      { key: ' ',          code: 'Space',       kc: 32, label: 'Space' },
    Escape:     { key: 'Escape',     code: 'Escape',      kc: 27, label: 'Esc' },
    Tab:        { key: 'Tab',        code: 'Tab',         kc: 9,  label: 'Tab' },
    Backspace:  { key: 'Backspace',  code: 'Backspace',   kc: 8,  label: 'Back' },
    Shift:      { key: 'Shift',      code: 'ShiftLeft',   kc: 16, label: 'Shift', mod: 'shift' },
    Ctrl:       { key: 'Control',    code: 'ControlLeft', kc: 17, label: 'Ctrl',  mod: 'ctrl' },
    Alt:        { key: 'Alt',        code: 'AltLeft',     kc: 18, label: 'Alt',   mod: 'alt' },
    Y:  { key: 'y', code: 'KeyY', kc: 89, label: 'Y' },
    N:  { key: 'n', code: 'KeyN', kc: 78, label: 'N' },
    Z:  { key: 'z', code: 'KeyZ', kc: 90, label: 'Z' },
    X:  { key: 'x', code: 'KeyX', kc: 88, label: 'X' },
    C:  { key: 'c', code: 'KeyC', kc: 67, label: 'C' },
    W:  { key: 'w', code: 'KeyW', kc: 87, label: 'W' },
    A:  { key: 'a', code: 'KeyA', kc: 65, label: 'A' },
    S:  { key: 's', code: 'KeyS', kc: 83, label: 'S' },
    D:  { key: 'd', code: 'KeyD', kc: 68, label: 'D' },
    '1': { key: '1', code: 'Digit1', kc: 49, label: '1' },
    '2': { key: '2', code: 'Digit2', kc: 50, label: '2' },
    '3': { key: '3', code: 'Digit3', kc: 51, label: '3' },
    '4': { key: '4', code: 'Digit4', kc: 52, label: '4' },
    F1: { key: 'F1', code: 'F1', kc: 112, label: 'F1' },
    F2: { key: 'F2', code: 'F2', kc: 113, label: 'F2' },
    F3: { key: 'F3', code: 'F3', kc: 114, label: 'F3' },
    F4: { key: 'F4', code: 'F4', kc: 115, label: 'F4' },
    /* v1.28 — pseudo keys: a pad button can be the DOS mouse instead of a key,
       and the left stick can walk the pointer. They carry no key event at all;
       dosPress()/dosAxis() see the id and send mouse events to the canvas. */
    ML: { key: '', code: '', kc: 0, label: '마우스 좌클릭', mouse: 'left' },
    MR: { key: '', code: '', kc: 0, label: '마우스 우클릭', mouse: 'right' },
    MM: { key: '', code: '', kc: 0, label: '마우스 이동', mouse: 'move' },
    ARR: { key: '', code: '', kc: 0, label: '방향키(십자)', dirs: true }
  };
  var KBPAL = ['ML', 'MR', 'MM', 'ARR',
               'Enter', 'Space', 'Escape', 'Tab', 'Shift', 'Ctrl', 'Alt', 'Backspace',
               'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
               'Y', 'N', 'Z', 'X', 'C', 'W', 'A', 'S', 'D', '1', '2', '3', '4', 'F1', 'F2', 'F3', 'F4'];
  /* v1.28 — the DOS defaults are the ones a Korean dos game on a phone needs:
     A=Enter, B=Esc, X=마우스 우클릭, Y=마우스 좌클릭, left stick=마우스 이동. */
  var KBDEF = { LSTICK: 'MM',
                UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight',
                A: 'Enter', B: 'Escape', X: 'MR', Y: 'ML',
                START: 'Enter', SELECT: 'Tab', L: 'Shift', R: 'Ctrl', L2: 'F1', R2: 'F2' };
  var KBCTL = [
    ['LSTICK', 'L스틱'],
    ['UP', '십자 ↑'], ['DOWN', '십자 ↓'], ['LEFT', '십자 ←'], ['RIGHT', '십자 →'],
    ['A', 'A 버튼'], ['B', 'B 버튼'], ['X', 'X 버튼'], ['Y', 'Y 버튼'],
    ['START', 'START'], ['SELECT', 'SELECT'], ['L', 'L1'], ['R', 'R1'],
    ['L2', 'L2'], ['R2', 'R2']
  ];
  var KB_LS = 'pa.doskeys.v1';
  var KB_VER = 2;
  /* the v1 defaults (A=Enter, B=Space, X=Esc, Y=Alt) — a stored map that still
     holds one of these on B/X/Y was never touched by the player, so v1.28 drops
     it and the new default shows. Anything else is a real customisation. */
  var KB_OLD = { B: 'Space', X: 'Escape', Y: 'Alt' };

  function kbPrune(m) {
    var hit = false;
    if (!m || typeof m !== 'object') return false;
    Object.keys(KB_OLD).forEach(function (ctl) {
      if (m[ctl] === KB_OLD[ctl]) { delete m[ctl]; hit = true; }
    });
    return hit;
  }
  function kbMigrate(o) {
    if (kbPrune(o.g)) { /* o.g is {컨트롤: 키} */ }
    if (o.r && typeof o.r === 'object') {
      Object.keys(o.r).forEach(function (k) { kbPrune(o.r[k]); });
    }
    o.v = KB_VER;
    kbStore(o);
    return o;
  }

  function kbLoad() {
    try {
      var o = JSON.parse(localStorage.getItem(KB_LS) || '{}');
      if (!o || typeof o !== 'object') return {};
      if (o.v !== KB_VER) o = kbMigrate(o);
      return o;
    } catch (e) { return {}; }
  }
  function kbStore(o) { try { localStorage.setItem(KB_LS, JSON.stringify(o)); } catch (e) {} }
  function romKey() {
    var n = (st.src && st.src.name) || (st.rom && st.rom.name) || 'dos';
    return base(n).toLowerCase().replace(/[^a-z0-9가-힣._-]+/g, '_').slice(0, 60) || 'dos';
  }
  function kbMapFor() {
    var o = kbLoad(), m = {}, k;
    for (k in KBDEF) m[k] = KBDEF[k];
    var g = o.g || {}, r = (o.r || {})[romKey()] || {};
    for (k in g) if (k in m) m[k] = g[k];
    for (k in r) if (k in m) m[k] = r[k];
    return m;
  }
  function kbSet(scope, ctl, val) {
    var o = kbLoad();
    if (scope === 'all') { o.g = o.g || {}; o.g[ctl] = val; }
    else { o.r = o.r || {}; var rk = romKey(); o.r[rk] = o.r[rk] || {}; o.r[rk][ctl] = val; }
    kbStore(o);
    st.kbmap = kbMapFor();
    renderKb();
  }
  function kbReset(scope) {
    var o = kbLoad();
    if (scope === 'all') { delete o.g; delete o.r; }
    else { o.r = o.r || {}; delete o.r[romKey()]; }
    kbStore(o);
    st.kbmap = kbMapFor();
    renderKb();
  }
  function kbDesc(id) {
    if (!id) return null;
    if (typeof id === 'string') return KEYDEF[id] || null;
    return id;   /* a key typed in by hand */
  }
  function kbLabel(id) {
    var d = kbDesc(id);
    return d ? (d.label || d.key || '?') : '—';
  }

  function isDos() { return !!(st.rom && sysOf(st.rom.sys).id === 'dos'); }

  /* a key into the core: the same DOM event a real keyboard would send */
  function kbSend(type, id) {
    var d = kbDesc(id);
    if (!d) return;
    var tgt = document.querySelector('#pt-game canvas') || document.body;
    var o = {
      key: d.key, code: d.code, keyCode: d.kc, which: d.kc,
      bubbles: true, cancelable: true, composed: true, view: window,
      shiftKey: d.mod === 'shift', ctrlKey: d.mod === 'ctrl', altKey: d.mod === 'alt'
    };
    try { tgt.dispatchEvent(new KeyboardEvent(type, o)); } catch (e) {}
  }

  var kbdHeld = {}, kbdAt = {};
  function kbHold(id, on) {
    if (!id) return;
    var n = kbdHeld[id] || 0;
    if (on) {
      kbdHeld[id] = n + 1;
      if (n === 0) { kbdAt[id] = performance.now(); kbSend('keydown', id); }
    } else if (n > 0) {
      kbdHeld[id] = n - 1;
      if (kbdHeld[id] === 0) {
        /* a very quick tap can land between two emulated frames: hold it ~3 frames */
        var left = 90 - (performance.now() - (kbdAt[id] || 0));
        if (left > 0) setTimeout(function () { kbSend('keyup', id); }, left);
        else kbSend('keyup', id);
      }
    }
  }

  /* the pad's buttons, as RetroArch pad buttons */
  function key(b, on) {
    var e = st.emu;
    if (!e || !e.gameManager) return;
    var i = MAP[b];
    if (i == null) return;
    try { e.gameManager.simulateInput(0, i, on ? 1 : 0); } catch (err) {}
  }
  /* the pad's buttons, as DOS keys — or, when the mapping says so, as the
     emulated mouse (v1.28: Y=좌클릭, X=우클릭 by default) */
  function dosPress(b, on) {
    var id = st.kbmap[b], d = kbDesc(id);
    if (d && d.mouse === 'left') { mouseBtn(0, on); return; }
    if (d && d.mouse === 'right') { mouseBtn(2, on); return; }
    kbHold(id, on);
  }
  /* sticks → analog axes (RetroArch indices 16..23, +-32767) */
  function padAxis(name, x, y) {
    var e = st.emu;
    if (!e || !e.gameManager) return;
    var A = (name === 'R') ? [20, 21, 22, 23] : [16, 17, 18, 19];
    try {
      e.gameManager.simulateInput(0, A[0], x > 0 ? Math.round(32767 * x) : 0);
      e.gameManager.simulateInput(0, A[1], x < 0 ? Math.round(-32767 * x) : 0);
      e.gameManager.simulateInput(0, A[2], y > 0 ? Math.round(32767 * y) : 0);
      e.gameManager.simulateInput(0, A[3], y < 0 ? Math.round(-32767 * y) : 0);
    } catch (err) {}
  }
  /* in DOS a stick walks with the arrow keys (hold past 34% of the travel),
     unless its mapping says 마우스 이동 — then it drives the emulated pointer */
  var stickDirs = { L: {}, R: {} };
  function dosAxis(name, x, y) {
    if (name === 'L') {
      var lid = st.kbmap.LSTICK || 'MM', ld = kbDesc(lid);
      if (!ld || ld.mouse === 'move') { mouseStick(x, y); return; }
    }
    var t = 0.34, want = {
      LEFT: x < -t, RIGHT: x > t, UP: y < -t, DOWN: y > t
    };
    var cur = stickDirs[name] || (stickDirs[name] = {});
    ['UP', 'DOWN', 'LEFT', 'RIGHT'].forEach(function (d) {
      var on = !!want[d];
      if (!!cur[d] === on) return;
      cur[d] = on;
      dosPress(d, on);
    });
  }

  /* ---------------- the left stick as the DOS mouse ----------------
     A finger on the stick tilts it; every frame the pointer travels a little in
     that direction, so a small tilt creeps and a full tilt crosses the glass in
     about a second. The events go to the emulator's canvas as real mouse events
     (clientX/clientY and movementX/Y), which is what the core's own mouse
     callback in Emscripten reads. */
  var mStick = { x: 0, y: 0, raf: 0, at: 0, pos: null, btn: 0 };
  var lastMouse = null;      /* where the pointer last went (stick or finger) */

  function glassOnce() {
    var g = id('pt-box');
    if (!g) return null;
    var r = g.getBoundingClientRect();
    return (r.width && r.height) ? r : null;
  }
  function mouseStick(x, y) {
    mStick.x = x || 0; mStick.y = y || 0;
    if (Math.abs(mStick.x) < 0.02 && Math.abs(mStick.y) < 0.02) { mStick.x = mStick.y = 0; return; }
    if (!mStick.raf) { mStick.at = performance.now(); mStick.raf = requestAnimationFrame(mStickTick); }
  }
  function mStickTick(now) {
    mStick.raf = 0;
    var dt = Math.min(64, Math.max(0, now - mStick.at));
    mStick.at = now;
    var x = mStick.x, y = mStick.y;
    if (!x && !y) return;
    var g = glassOnce();
    if (!g) return;
    if (!mStick.pos) mStick.pos = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
    var D = 0.10;                       /* dead zone */
    var sx = Math.abs(x) <= D ? 0 : (x - (x > 0 ? D : -D)) / (1 - D);
    var sy = Math.abs(y) <= D ? 0 : (y - (y > 0 ? D : -D)) / (1 - D);
    /* full tilt = 0.9 glass widths (or heights) per second */
    var dx = sx * g.width * 0.9 * dt / 1000;
    var dy = sy * g.height * 0.9 * dt / 1000;
    mStick.pos.x = Math.max(g.x + 1, Math.min(g.x + g.width - 1, mStick.pos.x + dx));
    mStick.pos.y = Math.max(g.y + 1, Math.min(g.y + g.height - 1, mStick.pos.y + dy));
    mouseTo('mousemove', mStick.pos.x, mStick.pos.y, mStick.btn, 0, dx, dy);
    if (sx || sy) mStick.raf = requestAnimationFrame(mStickTick);
  }
  function mouseBtn(button, on) {
    var pos = lastMouse || mStick.pos;
    if (!pos) { var g = glassOnce(); if (g) pos = { x: g.x + g.width / 2, y: g.y + g.height / 2 }; }
    if (!pos) return;
    if (!mStick.pos) mStick.pos = { x: pos.x, y: pos.y };
    mStick.btn = on ? (button === 2 ? 2 : 1) : 0;
    var mask = 0;
    if (mStick.btn === 1) mask = 1;
    else if (mStick.btn === 2) mask = 2;
    mouseTo(on ? 'mousedown' : 'mouseup', pos.x, pos.y, mask, button || 0, 0, 0);
    if (!on) mStick.btn = 0;
  }

  function mountPad() {
    var pad = id('pt-pad');
    if (!pad || !window.PA_PAD) return;
    st.pad = window.PA_PAD.mount(pad, {
      press: function (b, on) { if (isDos()) dosPress(b, on); else key(b, on); },
      axis: function (s, x, y) { if (isDos()) dosAxis(s, x, y); else padAxis(s, x, y); }
    }, {
      menu: function () { openQuick(); }
    });
  }

  /* =====================================================================
     DOS touch keyboard: the round ⌨ chip in the corner of the glass, and the
     mapping panel it opens. The pad's buttons are keys; this is where they are
     changed (per game or for every DOS game), kept in localStorage.
     ===================================================================== */
  var kbUi = { open: false, view: 'list', sel: null, scope: 'game', listen: false };

  function renderKb() {
    if (!kbUi.open) return;
    var p = id('pt-kb-panel');
    if (!p) return;
    var sc = kbUi.scope;
    var o = kbLoad();
    var per = (o.r || {})[romKey()] || {};
    var hasPer = Object.keys(per).length > 0;
    var head = '<div class="pt-kbp-h">' +
      '<b>도스 키 매핑</b>' +
      '<span class="pt-kbp-sc"><button type="button" data-scope="game" class="' + (sc === 'game' ? 'on' : '') + '">이 게임</button>' +
      '<button type="button" data-scope="all" class="' + (sc === 'all' ? 'on' : '') + '">전체</button></span>' +
      '<button type="button" class="pt-kbp-x" data-kbx="1" aria-label="닫기">✕</button></div>';

    if (kbUi.view === 'pick') {
      var ctl = kbUi.sel, cur = st.kbmap[ctl];
      var keys = KBPAL.map(function (id) {
        return '<button type="button" class="pt-kbp-key' + (cur === id ? ' on' : '') + '" data-k="' + esc(id) + '">' + esc(kbLabel(id)) + '</button>';
      }).join('');
      p.innerHTML = '<div class="pt-kbp-h"><button type="button" class="pt-kbp-back" data-act="back">←</button>' +
        '<b>' + esc(ctlLabel(ctl)) + '</b><span class="pt-kbp-now">지금 ' + esc(kbLabel(cur)) + '</span>' +
        '<button type="button" class="pt-kbp-x" data-kbx="1" aria-label="닫기">✕</button></div>' +
        '<div class="pt-kbp-keys">' + keys + '</div>' +
        '<div class="pt-kbp-f"><button type="button" class="pt-kbp-btn" data-act="listen">' +
        (kbUi.listen ? '키보드를 누르세요…' : '키보드로 직접 입력') + '</button>' +
        '<button type="button" class="pt-kbp-btn" data-act="list">목록으로</button></div>';
      return;
    }

    var rows = KBCTL.map(function (c) {
      return '<button type="button" class="pt-kbp-row" data-c="' + c[0] + '"><span class="k">' + esc(c[1]) +
        '</span><span class="v">' + esc(kbLabel(st.kbmap[c[0]])) + '</span></button>';
    }).join('');
    p.innerHTML = head +
      '<div class="pt-kbp-list">' + rows + '</div>' +
      '<div class="pt-kbp-mouse"><label><input type="checkbox" id="pt-kbp-mouse"' +
      (st.touchMouse ? ' checked' : '') + '> 화면 터치 = 도스 마우스</label>' +
      '<span class="pt-kbp-tag">' + (hasPer ? '이 게임 전용 키 있음' : '기본값 사용 중') + '</span></div>' +
      '<div class="pt-kbp-f"><button type="button" class="pt-kbp-btn" data-act="reset">' +
      (sc === 'all' ? '전체 기본값' : '이 게임 기본값') + '</button>' +
      '<span class="pt-kbp-note">L스틱 = 마우스 이동 · 십자 = 방향키<br>패널 밖을 누르면 닫힙니다</span></div>';
  }
  function ctlLabel(c) {
    for (var i = 0; i < KBCTL.length; i++) if (KBCTL[i][0] === c) return KBCTL[i][1];
    return c;
  }

  function openKb() {
    if (!isDos() || !st.started) return;
    kbUi.open = true; kbUi.view = 'list'; kbUi.sel = null;
    id('pt-kb-panel').hidden = false;
    id('pt-kb-btn').setAttribute('data-on', '1');
    st.kbmap = st.kbmap || kbMapFor();
    renderKb();
  }
  function closeKb() {
    kbUi.open = false; kbUi.listen = false;
    var p = id('pt-kb-panel'); if (p) p.hidden = true;
    var b = id('pt-kb-btn'); if (b) b.setAttribute('data-on', '0');
  }
  function toggleKb() { if (kbUi.open) closeKb(); else openKb(); }

  function bindDosTool() {
    var btn = id('pt-kb-btn');
    if (btn) btn.addEventListener('click', function (e) { e.stopPropagation(); toggleKb(); });
    var btn2 = id('pt-kb2');
    if (btn2) btn2.addEventListener('click', function (e) { e.stopPropagation(); toggleKb(); });
    var panel = id('pt-kb-panel');
    if (panel) panel.addEventListener('click', function (e) {
      e.stopPropagation();
      var t = e.target;
      if (t.closest('[data-kbx]')) { closeKb(); return; }
      var sc = t.closest('[data-scope]');
      if (sc) { kbUi.scope = sc.getAttribute('data-scope'); renderKb(); return; }
      var row = t.closest('[data-c]');
      if (row) { kbUi.sel = row.getAttribute('data-c'); kbUi.view = 'pick'; kbUi.listen = false; renderKb(); return; }
      var k = t.closest('[data-k]');
      if (k && kbUi.sel) { kbSet(kbUi.scope, kbUi.sel, k.getAttribute('data-k')); kbUi.view = 'list'; kbUi.sel = null; renderKb(); return; }
      var act = t.closest('[data-act]');
      if (act) {
        var a = act.getAttribute('data-act');
        if (a === 'back' || a === 'list') { kbUi.view = 'list'; kbUi.sel = null; kbUi.listen = false; renderKb(); }
        else if (a === 'reset') { kbReset(kbUi.scope); }
        else if (a === 'listen') { kbUi.listen = true; renderKb(); }
        return;
      }
      if (t.id === 'pt-kbp-mouse') { st.touchMouse = !!t.checked; syncMouse(); }
    });
    /* a real keyboard key, captured for the selected control */
    window.addEventListener('keydown', function (e) {
      if (!kbUi.open || !kbUi.listen || !kbUi.sel) return;
      e.preventDefault(); e.stopPropagation();
      var d = { key: e.key, code: e.code || ('Key' + String(e.key).toUpperCase()), kc: e.keyCode || e.which || 0, label: keyName(e) };
      kbUi.listen = false;
      kbSet(kbUi.scope, kbUi.sel, d);
      kbUi.view = 'list'; kbUi.sel = null; renderKb();
    }, true);
  }
  function keyName(e) {
    var k = e.key;
    if (!k) return '?';
    if (k === ' ') return 'Space';
    if (k.length === 1) return k.toUpperCase();
    return k.length > 8 ? k.slice(0, 8) : k;
  }

  function syncKbBtn() {
    var wrap = id('pt-kbwrap');
    if (!wrap) return;
    var on = !!(st.started && isDos());
    wrap.hidden = !on;
    /* v1.29 — held sideways there is no room for the round chip on the glass:
       the same tool waits in the top band of the handheld layout instead. */
    var tb = id('pt-kb2');
    if (tb) tb.hidden = !(on && lapOn());
    if (!on) closeKb();
  }

  /* ---------------- DOS touch mouse ----------------
     A finger on the glass is the DOS mouse: drag to move, tap to click. */
  function syncMouse() {
    var layer = id('pt-mouse');
    if (!layer) return;
    layer.hidden = !(st.started && isDos() && st.touchMouse !== false);
  }
  function mouseTo(type, x, y, buttons, button, mx, my) {
    var c = document.querySelector('#pt-game canvas');
    if (!c) return;
    lastMouse = { x: x, y: y };
    var o = { clientX: x, clientY: y, screenX: x, screenY: y,
              button: button || 0, buttons: buttons || 0,
              movementX: mx || 0, movementY: my || 0,
              bubbles: true, cancelable: true, view: window };
    try { c.dispatchEvent(new MouseEvent(type, o)); } catch (e) {}
  }
  function bindMouse() {
    var layer = id('pt-mouse');
    if (!layer) return;
    var down = false;
    layer.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation();
      down = true;
      try { layer.setPointerCapture(e.pointerId); } catch (er) {}
      mouseTo('mousemove', e.clientX, e.clientY, 0);
      mouseTo('mousedown', e.clientX, e.clientY, 1);
    }, { passive: false });
    layer.addEventListener('pointermove', function (e) {
      if (!down) return;
      e.preventDefault();
      mouseTo('mousemove', e.clientX, e.clientY, 1);
    }, { passive: false });
    function end(e) {
      if (!down) return;
      down = false;
      try { layer.releasePointerCapture(e.pointerId); } catch (er) {}
      mouseTo('mouseup', e.clientX, e.clientY, 0);
    }
    layer.addEventListener('pointerup', end, { passive: false });
    layer.addEventListener('pointercancel', end, { passive: false });
    layer.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    /* v1.28 — X is the DOS right click now, so the browser menu must never open
       over the glass (a long press or a right click on the canvas) */
    document.addEventListener('contextmenu', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#pt-game') || t.closest('#pt-mouse')) e.preventDefault();
    }, true);
  }

  /* portrait: the pad lives under the set (crt-play-v121.css decides), landscape:
     hidden unless the screen is touched */
  function setPad(hidden) {
    st.padHidden = !!hidden;
    var pad = id('pt-pad');
    if (pad) {
      pad.hidden = !!hidden;
      pad.classList.toggle('pa9-pad-off', !!hidden);
    }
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
  /* ---------------- live FPS badge ----------------
     The same meter the home CRT uses (pa-fps-v125.js): it counts the frames the
     core actually paints on #pt-game's canvas, not the screen refresh. A tap
     hides it, 메뉴 › 프레임 수치 brings it back, the choice is remembered. */
  var LS_FPS = 'pa.fps';
  var fpsMeter = null;
  function fpsWanted() { try { return localStorage.getItem(LS_FPS) !== '0'; } catch (e) { return true; } }
  function renderFps() {
    var b = id('pt-fps');
    if (!b) return;
    b.setAttribute('data-on', (fpsWanted() && st.started && !st.paused) ? '1' : '0');
    var q = id('pt-q-fps');
    if (q) q.textContent = fpsWanted() ? '📺 프레임 수치 숨기기' : '📺 프레임 수치 표시';
  }
  function showFps(v, mode, low) {
    var b = id('pt-fps');
    if (!b) return;
    var n = b.querySelector('b');
    if (n) n.textContent = Number(v) > 0 ? String(v) : '--';
    b.setAttribute('data-mode', mode === 'raf' ? 'raf' : 'canvas');
    b.setAttribute('data-low', low ? '1' : '0');
    b.title = (mode === 'raf' ? '화면 주사율(rAF) 근사값' : '게임 캔버스 프레임 기준') +
      ' · 누르면 숨김 (메뉴에서 다시 켜기)';
  }
  function toggleFps() {
    var want = !fpsWanted();
    try { localStorage.setItem(LS_FPS, want ? '1' : '0'); } catch (e) {}
    renderFps();
    osd(want ? '프레임 수치를 표시합니다' : '프레임 수치를 숨겼습니다 · 메뉴에서 다시 켤 수 있어요', false);
  }
  function startFps() {
    stopFps();
    try {
      if (window.PA_FPS) fpsMeter = window.PA_FPS.meter(window, showFps);
    } catch (e) { fpsMeter = null; }
    renderFps();
  }
  function stopFps() {
    if (fpsMeter) { try { fpsMeter.stop(); } catch (e) {} fpsMeter = null; }
    var b = id('pt-fps');
    if (b) b.setAttribute('data-on', '0');
  }

  function openQuick() {
    if (!st.running) return;
    id('pt-speed').hidden=!isDos();
    if (isDos()) {
      var stats=window.PA_STREAM?.stats();
      var media=stats?.ramBytes?'CD 메모리':stats?.discBytes?'CD 부분 읽기':'';
      var cycles=st.emu?.allSettings?.dosbox_pure_cycles || 'auto';
      id('pt-speed').textContent=['도스 속도 전환',cycles==='auto'?'자동':cycles,media,st.cdStatus].filter(Boolean).join(' · ');
    }
    id('pt-quick').hidden = false;
    renderFps();
    if (!st.paused) { st.paused = true; try { st.emu && st.emu.pause(); } catch (e) {} }
  }
  function closeQuick(silent) {
    id('pt-quick').hidden = true;
    document.body.classList.remove('pt-adv');
    if (!silent && st.paused) { st.paused = false; try { st.emu && st.emu.play(); } catch (e) {} }
    renderFps();
  }
  function quickAction(q) {
    if (q==='speed' && isDos()) {
      var e=st.emu, key='dosbox_pure_cycles', old=e.allSettings[key]||'auto';
      var next=old==='auto'?'13400':old==='13400'?'26800':'auto';
      try {
        e.changeSettingOption(key,next,true);
        e.gameManager.setVariable(key,next);
        osd('도스 속도 · '+(next==='auto'?'자동':next+' 사이클')+' · 이번 실행에만 적용',false);
      } catch (_) { osd('고급 설정에서 도스 속도를 변경하세요.',false); }
      closeQuick();return;
    }
    if (q === 'resume') { closeQuick(); return; }
    if (q === 'restart') { try { st.emu.gameManager.restart(); } catch (e) {} closeQuick(); return; }
    if (q === 'save') { saveState(); closeQuick(); return; }
    if (q === 'load') { loadState(); closeQuick(); return; }
    if (q === 'pad') { setPad(!st.padHidden); closeQuick(); return; }
    if (q === 'fps') { toggleFps(); closeQuick(); return; }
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
    id('pt-fps').addEventListener('click', function (e) { e.stopPropagation(); toggleFps(); });
    id('pt-q-x').addEventListener('click', function (e) { e.stopPropagation(); closeQuick(); });
    id('pt-quick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]');
      if (b) { e.stopPropagation(); quickAction(b.getAttribute('data-q')); }
      else if (e.target === id('pt-quick')) closeQuick();
    });
    id('pt-full').addEventListener('click', function (e) { e.stopPropagation(); toggleFull(); });
    id('pt-exit').addEventListener('click', function (e) { e.stopPropagation(); toggleFull(); });
    id('pt-retry').addEventListener('click', function (e) { e.stopPropagation(); if (st.src && st.src.sys==='dos' && window.EJS_emulator) freshDos(false); else if (st.src) launch(st.src); else if (st.rom) launch(st.rom); });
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
    /* a DOS game changes video mode (320x200 → 640x480, text → graphics) and a
       console swaps between 240p and 480i, so the picture's aspect can change
       while it runs: look every two seconds and re-fit only when it did */
    setInterval(fitPicture, 2000);
    document.addEventListener('click', function () {
      /* the emulator needs focus for DOS keyboard input */
      if (st.started && st.rom && sysOf(st.rom.sys).id === 'dos') {
        try { id('pt-game').focus(); } catch (e) {}
      }
    });
    mountPad();
    bindDosTool();
    bindMouse();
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
    id('pt-manual').checked = q.get('boot')==='pick';
    var want = q.get('sys');
    if (want && SYS[want]) { st.sys = want; id('pt-sys').value = want; }

    st.kbmap = kbMapFor();
    var iso = isolationNotice();
    refreshLib();
    renderCtrl();
    syncFull();

    if (!iso) return;   /* the service worker reloads the page once */

    var name = q.get('name') || '';
    if (name) id('pt-idle-h').textContent = name;

    var retry=q.get('retry');
    if (retry && !/^retry-[a-f0-9]{32}$/.test(retry)) retry=null;
    if (retry) {
      var clean=new URL(location.href);
      clean.searchParams.delete('retry');
      history.replaceState(null,'',clean.href);
    }
    takeHandoff(retry).then(function (rec) {
      if (rec && rec.blob) {
        bootShow('06 PLAY에서 넘어온 롬을 여는 중…', rec.name || 'game');
        if (rec.sys && SYS[rec.sys]) { st.sys = rec.sys; id('pt-sys').value = rec.sys; }
        setTimeout(function () { launch({ sys: rec.sys || st.sys, name: rec.name, blob: rec.blob, size: rec.size,choice:rec.choice },!!rec.retry); }, 60);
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
    band: function () { return bandCache; },
    normalize: function (entries, mode) { return normalizeDos(entries, mode); },
    plan: function (entries, hint, mount) { return planDos(entries, hint || '', false, mount || ''); },
    conf: function (planObj, mode) { return dosConf(planObj, mode || 'conf'); },
    readZip: readZip,
    readZipIndex: readZipIndex,
    light: function (rom, mode) { return lightPatch(rom, mode || 'conf'); },
    kb: function () { return { map: st.kbmap, store: kbLoad(), rom: romKey() }; },
    setKb: function (scope, c, v) { kbSet(scope, c, v); return st.kbmap; }
  };
})();
