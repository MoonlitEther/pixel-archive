/* =====================================================================================
   PIXEL ARCHIVE — room-interactive v1.06
   A. 방 안 이스터에그 5종 (물음표블록 · 슬라임 · 별 · 종이 랜턴 · 머그잔)
   B. 방 분위기 프리셋 3종 (🌙 비 오는 밤 / ☀️ 맑은 오후 / 🕹️ 네온 오락실)
   + 작은 레트로 HUD (🪙 코인 카운터 · 🔊 음소거)

   Self-contained: index.html only gains a <link>, a <script> and the footer version.
   The default mood adds nothing visible — the v1.00 room renders exactly as before.
   Hotspots are placed from the actual rendered photograph rectangle, so they follow the
   desktop photo (1439×810), the portrait photo (1024×1536) and the cropped tablet layout.
   ===================================================================================== */
(function () {
  'use strict';
  if (window.__paRoomV106) return;
  window.__paRoomV106 = true;

  var ART = '.arcade-entrance .cabinet.room-art';
  var PHOTO = { landscape: [1439, 810], portrait: [1024, 1536] };

  /* photo-space percentages, measured on the two photographs (centre x/y + box w/h) */
  var SPOTS = {
    landscape: [
      { id: 'qblock',  kind: 'coin',  x: 28.0, y: 25.9, w: 4.9, h: 8.4, label: '물음표 블록 — 코인' },
      { id: 'slime',   kind: 'slime', x: 75.7, y: 95.0, w: 6.6, h: 7.8, label: '슬라임 — 통통' },
      { id: 'star',    kind: 'star',  x: 79.9, y: 56.2, w: 5.6, h: 8.4, label: '별 — 반짝' },
      { id: 'lantern', kind: 'lamp',  x: 18.3, y: 83.2, w: 7.6, h: 14.0, label: '종이 랜턴 — 불빛' },
      { id: 'mug',     kind: 'steam', x: 69.3, y: 86.2, w: 7.0, h: 11.0, label: '머그잔 — 김' }
    ],
    portrait: [
      { id: 'qblock',  kind: 'coin',  x: 7.8,  y: 63.3, w: 7.8, h: 5.8, label: '물음표 블록 — 코인' },
      { id: 'star',    kind: 'star',  x: 13.7, y: 68.6, w: 5.4, h: 4.0, label: '별 — 반짝' },
      { id: 'slime',   kind: 'slime', x: 86.1, y: 68.8, w: 6.8, h: 5.0, label: '슬라임 — 통통' },
      { id: 'lantern', kind: 'lamp',  x: 88.4, y: 25.1, w: 5.4, h: 5.8, label: '종이 랜턴 — 불빛' },
      { id: 'mug',     kind: 'steam', x: 68.4, y: 78.0, w: 7.8, h: 6.4, label: '머그잔 — 김' }
    ]
  };

  var FX = {
    coin:  '<span class="ri-fx ri-fx-coin" aria-hidden="true"><i class="ri-coin"></i><i class="ri-spark"></i><i class="ri-spark"></i><i class="ri-spark"></i><i class="ri-spark"></i></span>',
    slime: '<span class="ri-fx ri-fx-slime" aria-hidden="true"><i class="ri-blob"></i><i class="ri-ring"></i></span>',
    star:  '<span class="ri-fx ri-fx-star" aria-hidden="true"><i class="ri-glowdisc"></i><i class="ri-starconf"></i><i class="ri-spark"></i><i class="ri-spark"></i><i class="ri-spark"></i><i class="ri-spark"></i><i class="ri-spark"></i><i class="ri-spark"></i></span>',
    lamp:  '<span class="ri-fx ri-fx-lamp" aria-hidden="true"><i class="ri-bright"></i><i class="ri-halo"></i><i class="ri-glow"></i></span>',
    steam: '<span class="ri-fx ri-fx-steam" aria-hidden="true"><b class="ri-mouth"></b><i></i><i></i><i></i><i></i></span>'
  };

  var MOODS = [
    { id: 'night', icon: '🌙', label: '비 오는 밤', title: '비 오는 밤 (기본)' },
    { id: 'noon',  icon: '☀️', label: '맑은 오후', title: '맑은 오후 — 창밖 비를 멈추고 오후 햇살' },
    { id: 'neon',  icon: '🕹️', label: '네온 오락실', title: '네온 오락실 — 시안·마젠타 네온 조명' }
  ];

  var state = { mood: 'night', coins: 0, muted: false };
  var built = new WeakSet();
  var art = null, layer = null, hud = null, coinBox = null, coinNum = null, soundBtn = null;
  var moodBtns = {};

  /* ---------- helpers ---------- */
  function isPortrait(el) {
    var cs = getComputedStyle(el);
    var bg = (cs.backgroundImage || '').replace(/\s/g, '');
    var pv = (cs.getPropertyValue('--portrait-room-image') || '').replace(/\s/g, '');
    return pv ? bg === pv : bg.length > 320000;
  }

  function reduced() {
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  /* the rectangle the photograph really occupies inside the art box (background-size /
     background-position aware), so percentage coordinates stay true in every layout */
  function photoBox(el) {
    var cs = getComputedStyle(el), B = el.getBoundingClientRect();
    var dims = isPortrait(el) ? PHOTO.portrait : PHOTO.landscape;
    var PW = dims[0], PH = dims[1];
    var size = (cs.backgroundSize || 'auto auto').trim().split(/\s+/);
    var len = function (v, base) {
      if (!v || v === 'auto') return null;
      if (/%$/.test(v)) return parseFloat(v) / 100 * base;
      return parseFloat(v);
    };
    var sw, sh, t0 = size[0], t1 = size[1];
    if (t0 === 'cover' || t0 === 'contain') {
      var k = t0 === 'cover' ? Math.max(B.width / PW, B.height / PH) : Math.min(B.width / PW, B.height / PH);
      sw = PW * k; sh = PH * k;
    } else {
      sw = len(t0, B.width); sh = len(t1, B.height);
      if (sw == null && sh == null) { sw = PW; sh = PH; }
      else if (sw == null) sw = sh * PW / PH;
      else if (sh == null) sh = sw * PH / PW;
    }
    var pos = (cs.backgroundPosition || '0% 0%').trim().split(/\s+/);
    var frac = function (v, def) {
      if (!v) return def;
      if (v === 'center') return 0.5;
      if (v === 'left' || v === 'top') return 0;
      if (v === 'right' || v === 'bottom') return 1;
      if (/%$/.test(v)) return parseFloat(v) / 100;
      return def;
    };
    var fx = 0.5, fy = 0.5;
    if (pos.length === 1) {
      if (pos[0] === 'top' || pos[0] === 'bottom') fy = frac(pos[0], 0.5);
      else fx = frac(pos[0], 0.5);
    } else {
      fx = frac(pos[0], 0.5); fy = frac(pos[1], 0.5);
    }
    return { ox: (B.width - sw) * fx, oy: (B.height - sh) * fy, sw: sw, sh: sh, w: B.width, h: B.height };
  }

  /* ---------- sound (Web Audio, no files) ---------- */
  var ac = null;
  function audio() {
    if (!ac) {
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
    }
    if (ac && ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
    return ac;
  }
  function tone(freq, dur, o) {
    o = o || {};
    if (state.muted) return;
    var a = audio(); if (!a) return;
    var t = a.currentTime + (o.delay || 0);
    var osc = a.createOscillator(), g = a.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(freq, t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.gain || 0.07, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(a.destination);
    osc.start(t); osc.stop(t + dur + 0.03);
  }
  function air(dur, gain) {
    if (state.muted) return;
    var a = audio(); if (!a) return;
    var n = Math.floor(a.sampleRate * dur);
    var buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) * (1 - i / n);
    var src = a.createBufferSource(); src.buffer = buf;
    var bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.8;
    var g = a.createGain(); g.gain.value = gain || 0.05;
    src.connect(bp); bp.connect(g); g.connect(a.destination);
    src.start();
  }
  var SFX = {
    coin: function () { tone(988, 0.075, { type: 'square', gain: 0.06 }); tone(1319, 0.34, { type: 'square', gain: 0.055, delay: 0.07 }); },
    slime: function () { tone(430, 0.16, { type: 'triangle', gain: 0.09, slide: 132 }); tone(196, 0.14, { type: 'sine', gain: 0.07, delay: 0.05, slide: 92 }); },
    star: function () { [880, 1175, 1568, 2093].forEach(function (f, i) { tone(f, 0.12, { type: 'triangle', gain: 0.045, delay: i * 0.055 }); }); },
    lamp: function () { tone(160, 0.09, { type: 'sine', gain: 0.05 }); tone(392, 0.22, { type: 'sine', gain: 0.04, delay: 0.02, slide: 523 }); },
    steam: function () { air(0.55, 0.035); tone(520, 0.2, { type: 'sine', gain: 0.018, slide: 700 }); }
  };

  /* ---------- mood overlays ---------- */
  function buildMoods(el) {
    ['noon', 'neon'].forEach(function (m) {
      var d = document.createElement('div');
      d.className = 'ri-mood ri-mood-' + m;
      d.setAttribute('aria-hidden', 'true');
      el.appendChild(d);
    });
  }

  /* ---------- hotspots ---------- */
  function buildLayer(el) {
    var port = isPortrait(el);
    var layerEl = document.createElement('div');
    layerEl.className = 'ri-layer';
    var spots = SPOTS[port ? 'portrait' : 'landscape'];
    for (var i = 0; i < spots.length; i++) {
      var s = spots[i];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ri-hit';
      b.setAttribute('data-ri-id', s.id);
      b.setAttribute('data-ri-kind', s.kind);
      b.setAttribute('aria-label', s.label);
      b.innerHTML = FX[s.kind] || '';
      layerEl.appendChild(b);
    }
    el.appendChild(layerEl);
    layer = layerEl;
  }

  function placeSpots() {
    if (!art || !layer) return;
    var g = photoBox(art);
    var hits = layer.querySelectorAll('.ri-hit');
    for (var i = 0; i < hits.length; i++) {
      var s = SPOTS[isPortrait(art) ? 'portrait' : 'landscape'][i];
      if (!s) continue;
      var left = g.ox + g.sw * (s.x - s.w / 2) / 100;
      var top = g.oy + g.sh * (s.y - s.h / 2) / 100;
      hits[i].style.left = left.toFixed(2) + 'px';
      hits[i].style.top = top.toFixed(2) + 'px';
      hits[i].style.width = (g.sw * s.w / 100).toFixed(2) + 'px';
      hits[i].style.height = (g.sh * s.h / 100).toFixed(2) + 'px';
    }
  }

  /* ---------- HUD ---------- */
  function buildHud(el) {
    var box = document.createElement('div');
    box.className = 'ri-hud';
    var moods = document.createElement('div');
    moods.className = 'ri-moods';
    moods.setAttribute('role', 'group');
    moods.setAttribute('aria-label', '방 분위기');
    MOODS.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-ri-mood-set', m.id);
      b.setAttribute('title', m.title);
      b.setAttribute('aria-pressed', String(state.mood === m.id));
      b.setAttribute('aria-label', m.title);
      b.innerHTML = '<span aria-hidden="true">' + m.icon + '</span><b>' + m.label + '</b>';
      moods.appendChild(b);
      moodBtns[m.id] = b;
    });
    box.appendChild(moods);
    var sep = document.createElement('div'); sep.className = 'ri-mood-sep'; box.appendChild(sep);
    var coins = document.createElement('div'); coins.className = 'ri-coins';
    coins.setAttribute('aria-live', 'polite');
    coins.setAttribute('title', '코인');
    coins.innerHTML = '<i aria-hidden="true">🪙</i><span aria-hidden="true">x</span><b>0</b>';
    box.appendChild(coins);
    var snd = document.createElement('button');
    snd.type = 'button'; snd.className = 'ri-sound';
    snd.setAttribute('aria-pressed', String(state.muted));
    box.appendChild(snd);
    el.appendChild(box);

    hud = box; coinBox = coins; coinNum = coins.querySelector('b'); soundBtn = snd;
    paintCoins(); paintSound(); paintMood();
  }

  function paintCoins() { if (coinNum) coinNum.textContent = String(state.coins); }
  function paintSound() {
    if (!soundBtn) return;
    soundBtn.textContent = state.muted ? '🔇' : '🔊';
    soundBtn.setAttribute('aria-pressed', String(state.muted));
    soundBtn.setAttribute('aria-label', state.muted ? '효과음 켜기' : '효과음 끄기');
    soundBtn.setAttribute('title', state.muted ? '효과음 켜기' : '효과음 끄기');
  }
  function paintMood() {
    Object.keys(moodBtns).forEach(function (id) {
      moodBtns[id].setAttribute('aria-pressed', String(state.mood === id));
    });
    if (art) {
      if (state.mood === 'night') art.removeAttribute('data-ri-mood');
      else art.setAttribute('data-ri-mood', state.mood);
    }
  }

  /* ---------- firing ---------- */
  function fire(hit) {
    var kind = hit.getAttribute('data-ri-kind');
    hit.classList.remove('ri-firing');
    /* a little variety: steam wisps drift the other way, sparks scatter differently */
    var sx = (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 14);
    hit.style.setProperty('--sx', sx.toFixed(1) + '%');
    void hit.offsetWidth;
    hit.classList.add('ri-firing');
    var still = reduced();
    clearTimeout(hit.__riT);
    hit.__riT = setTimeout(function () { hit.classList.remove('ri-firing'); }, still ? 900 : 1150);

    if (kind === 'coin') {
      state.coins += 1;
      paintCoins();
      if (coinBox) {
        coinBox.classList.remove('pop');
        void coinBox.offsetWidth;
        coinBox.classList.add('pop');
        setTimeout(function () { coinBox.classList.remove('pop'); }, 400);
      }
    }
    if (SFX[kind]) SFX[kind]();
    if (navigator.vibrate && !state.muted) { try { navigator.vibrate(8); } catch (e) {} }
  }

  /* ---------- init / re-init ---------- */
  function init() {
    var el = document.querySelector(ART);
    if (!el) return;
    art = el;
    if (built.has(el)) { paintMood(); return; }
    built.add(el);
    el.classList.add('ri-ready');
    buildMoods(el);
    buildLayer(el);
    buildHud(el);
    placeSpots();

    layer.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('.ri-hit') : null;
      if (!hit) return;
      e.preventDefault();
      e.stopPropagation();
      fire(hit);
    });
    hud.addEventListener('click', function (e) {
      var mb = e.target.closest ? e.target.closest('[data-ri-mood-set]') : null;
      if (mb) {
        state.mood = mb.getAttribute('data-ri-mood-set');
        paintMood();
        tone(660, 0.07, { type: 'square', gain: 0.035 });
        return;
      }
      if (e.target.closest && e.target.closest('.ri-sound')) {
        state.muted = !state.muted;
        paintSound();
        if (!state.muted) tone(880, 0.08, { type: 'square', gain: 0.05 });
      }
    });

    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () { placeSpots(); });
      ro.observe(el);
    }
    window.addEventListener('resize', placeSpots);
    window.addEventListener('orientationchange', function () { setTimeout(placeSpots, 220); });
    paintMood();
  }

  function boot() {
    init();
    var host = document.getElementById('app') || document.body;
    var pending = 0;
    var mo = new MutationObserver(function () {
      if (pending) return;
      pending = requestAnimationFrame(function () { pending = 0; init(); });
    });
    try { mo.observe(host, { childList: true, subtree: true }); } catch (e) {}
    window.addEventListener('hashchange', function () { setTimeout(init, 60); });
    window.addEventListener('load', function () { setTimeout(init, 60); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
