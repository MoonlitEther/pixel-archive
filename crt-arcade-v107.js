/*!
 * crt-arcade-v107.js — PIXEL ARCHIVE CRT ARCADE (v1.07)
 * CH 007 BRICK BREAKER · CH 008 STAR DEFENDER · 오락실 하이스코어 보드
 *
 * index.html은 채널 목록(007·008)과 CRT 루프 연결만 담당하고,
 * 게임 로직·도트 렌더링·Web Audio 8비트 효과음·하이스코어(localStorage + 레트로 시드)는
 * 전부 이 파일 안에 캡슐화되어 있다.
 *
 * 노출 API (index.html에서 호출):
 *   CRTArcade107.sync(mode, powered)  채널/전원 변경 시
 *   CRTArcade107.step()               CRT 루프의 고정 스텝(1/60s)
 *   CRTArcade107.draw()               CRT 루프의 프레임 드로우
 *   CRTArcade107.runnerOver(score)    CH 006 PIXEL RUNNER 게임오버 점수 전달
 *   CRTArcade107.detach()             홈 화면 해제 시
 */
(function () {
  'use strict';
  if (window.CRTArcade107) return;

  /* =========================================================
   * 0. 기본 상수 / 유틸
   * =======================================================*/
  const W = 320, H = 240, HUD = 16;
  const HI_KEY = 'pa107.hiscores.v1';
  const NAME_KEY = 'pa107.name';
  const MUTE_KEY = 'pa107.muted';

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const pad = (n, len) => String(Math.max(0, Math.floor(n))).padStart(len || 6, '0');
  const rnd = n => Math.floor(Math.random() * n);
  const pick = a => a[rnd(a.length)];

  const GAME_META = {
    brick: { id: 'brick', ch: '007', title: 'BRICK BREAKER', sub: '네온 픽셀 벽돌깨기' },
    star: { id: 'star', ch: '008', title: 'STAR DEFENDER', sub: '레트로 우주 슈팅' },
    runner: { id: 'runner', ch: '006', title: 'PIXEL RUNNER', sub: '엔들리스 점프' }
  };

  /* 기본 레트로 시드 랭킹 — localStorage 기록과 합쳐 TOP 5를 만든다 */
  const SEED = {
    brick: [['PXL', 24800], ['ACE', 19600], ['KNG', 15400], ['NEON', 11200], ['ZAP', 7300]],
    star: [['ACE', 32400], ['PXL', 26100], ['KNG', 18700], ['NEON', 12900], ['ZAP', 8100]],
    runner: [['ACE', 1840], ['PXL', 1420], ['KNG', 1080], ['NEON', 760], ['ZAP', 470]]
  };

  /* =========================================================
   * 1. 하이스코어 저장소
   * =======================================================*/
  const store = { brick: [], star: [], runner: [] };
  let hiCache = {};

  function loadStore() {
    try {
      const raw = localStorage.getItem(HI_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      for (const k in store) {
        if (Array.isArray(d[k])) {
          store[k] = d[k]
            .filter(e => e && typeof e.n === 'string' && isFinite(e.s))
            .map(e => ({ n: String(e.n).slice(0, 8).toUpperCase(), s: Math.floor(e.s), d: e.d }))
            .slice(0, 12);
        }
      }
    } catch (e) { /* 저장소를 못 쓰면 시드만 쓴다 */ }
  }
  function saveStore() {
    try { localStorage.setItem(HI_KEY, JSON.stringify(store)); } catch (e) { }
    hiCache = {};
  }
  function board(id) {
    const rows = (SEED[id] || []).map(([n, s]) => ({ n, s, seed: true }))
      .concat((store[id] || []).map(e => ({ n: e.n, s: e.s })));
    rows.sort((a, b) => b.s - a.s || String(a.n).localeCompare(String(b.n)));
    const out = [], seen = new Set();
    for (const r of rows) {
      const k = r.n + '|' + r.s;
      if (seen.has(k)) continue;
      seen.add(k); out.push(r);
      if (out.length >= 5) break;
    }
    return out;
  }
  function hiScore(id) {
    if (hiCache[id] != null) return hiCache[id];
    const b = board(id);
    const v = b.length ? b[0].s : 0;
    hiCache[id] = v;
    return v;
  }
  function qualifies(id, score) {
    if (!(score > 0)) return false;
    const b = board(id);
    return b.length < 5 || score > b[b.length - 1].s;
  }
  function submitScore(id, name, score) {
    const n = String(name || '').toUpperCase().replace(/[^0-9A-Z ㄱ-ㅎ가-힣]/g, '').trim().slice(0, 8);
    if (!n || !(score > 0)) return null;
    store[id] = (store[id] || []).concat([{ n, s: Math.floor(score), d: new Date().toISOString().slice(0, 10) }]);
    store[id].sort((a, b) => b.s - a.s);
    store[id] = store[id].slice(0, 12);
    saveStore();
    try { localStorage.setItem(NAME_KEY, n); } catch (e) { }
    return n;
  }
  function lastName() {
    try { return (localStorage.getItem(NAME_KEY) || '').slice(0, 8); } catch (e) { return ''; }
  }

  /* =========================================================
   * 2. 8비트 효과음 (Web Audio 합성, 파일 없음)
   * =======================================================*/
  let AC = null, NOISE = null;
  function actx() {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    if (!AC) { try { AC = new C(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') { try { AC.resume(); } catch (e) { } }
    return AC;
  }
  function tone(f1, f2, dur, type, vol) {
    if (S.muted) return;
    const a = actx(); if (!a) return;
    try {
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
      o.type = type || 'square';
      o.frequency.setValueAtTime(Math.max(20, f1), t);
      if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      g.gain.setValueAtTime(vol == null ? 0.055 : vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { }
  }
  function noiseBurst(dur, vol, cut) {
    if (S.muted) return;
    const a = actx(); if (!a) return;
    try {
      if (!NOISE) {
        const len = Math.floor(a.sampleRate * 0.4);
        NOISE = a.createBuffer(1, len, a.sampleRate);
        const d = NOISE.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const src = a.createBufferSource(); src.buffer = NOISE;
      const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut || 1600;
      const g = a.createGain(); const t = a.currentTime;
      g.gain.setValueAtTime(vol == null ? 0.06 : vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(a.destination);
      src.start(t); src.stop(t + dur + 0.02);
    } catch (e) { }
  }
  function arp(notes, step, dur, type, vol) {
    notes.forEach((f, i) => setTimeout(() => tone(f, f, dur, type, vol), i * step));
  }
  const sfx = {
    wall: () => tone(660, 520, 0.03, 'square', 0.025),
    paddle: () => tone(300, 540, 0.05, 'square', 0.05),
    brick: row => tone(820 - row * 55, 1000 - row * 55, 0.05, 'square', 0.05),
    cracked: () => tone(430, 300, 0.05, 'square', 0.04),
    power: () => arp([520, 680, 900], 60, 0.07, 'square', 0.05),
    lose: () => tone(320, 90, 0.34, 'sawtooth', 0.055),
    launch: () => tone(520, 900, 0.08, 'square', 0.05),
    clear: () => arp([523, 659, 784, 1046], 90, 0.1, 'square', 0.05),
    shoot: () => tone(1240, 820, 0.035, 'square', 0.022),
    boom: () => { noiseBurst(0.22, 0.07, 1400); tone(180, 60, 0.2, 'sawtooth', 0.045); },
    hitE: () => tone(940, 560, 0.04, 'square', 0.032),
    bossHit: () => tone(230, 165, 0.05, 'square', 0.04),
    gameOver: () => arp([392, 330, 262, 196], 160, 0.22, 'triangle', 0.055),
    start: () => arp([392, 523, 659], 70, 0.07, 'square', 0.05)
  };

  /* =========================================================
   * 3. 모듈 상태
   * =======================================================*/
  const S = {
    mode: -1, power: false, state: 'attract', time: 0,
    canvas: null, screen: null, wrap: null, panelEl: null, ctx: null,
    game: null, keys: { left: false, right: false, fire: false },
    pointer: { x: null, y: null, active: false, down: false, moved: 0 },
    muted: false, rankOpen: false, entry: null, score: 0, fresh: null,
    runnerHi: 0, label: '', ro: null
  };
  try { S.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { }
  loadStore();

  const $ = s => document.querySelector(s);

  /* =========================================================
   * 4. 도트 스프라이트 / 공용 드로잉
   * =======================================================*/
  function px(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, w, h); }
  function text(ctx, str, x, y, size, color, align) {
    ctx.font = 'bold ' + (size || 9) + 'px ui-monospace,monospace';
    ctx.textAlign = align || 'left';
    ctx.fillStyle = color || '#c8ffe0';
    ctx.fillText(str, x | 0, y | 0);
    ctx.textAlign = 'left';
  }
  function hudBar(ctx, left, mid, right) {
    px(ctx, 0, 0, W, HUD, '#040d09');
    px(ctx, 0, HUD - 1, W, 1, '#16402f');
    text(ctx, left, 5, 11, 9, '#9dffc4');
    if (mid) text(ctx, mid, W / 2, 11, 9, '#8fd8b3', 'center');
    if (right) text(ctx, right, W - 5, 11, 9, '#ffe36e', 'right');
  }

  /* =========================================================
   * 5. CH 007 — BRICK BREAKER
   * =======================================================*/
  const brick = {
    id: 'brick', ch: '007', title: 'BRICK BREAKER', sub: '네온 픽셀 벽돌깨기',
    state: 'attract',
    score: 0, lives: 3, stage: 1,
    px: 138, pw: 44, ph: 6, py: 212,
    balls: [], rows: [], drops: [], parts: [],
    combo: 0, comboT: 0, wideT: 0, slowT: 0, msg: '', msgT: 0, clearT: 0, flashT: 0,

    reset() {
      this.score = 0; this.lives = 3; this.stage = 1; this.state = 'attract';
      this.px = 138; this.pw = 44; this.balls = []; this.drops = []; this.parts = [];
      this.combo = 0; this.comboT = 0; this.wideT = 0; this.slowT = 0;
      this.msg = ''; this.msgT = 0; this.clearT = 0;
      this.build();
      this.newBall();
    },
    build() {
      this.rows = [];
      const cols = 8, bw = 34, bh = 10, ox = 16, oy = 34, gx = 2, gy = 2;
      const pal = ['#ff6ec7', '#b48cff', '#7af0ff', '#9dff6e', '#ffe36e'];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < cols; c++) {
          const hp = (this.stage >= 2 && r < 2) ? 2 : 1;
          this.rows.push({
            x: ox + c * (bw + gx), y: oy + r * (bh + gy),
            w: bw, h: bh, hp: hp, max: hp, color: pal[r], alive: true, row: r
          });
        }
      }
    },
    newBall() {
      this.balls = [{ x: this.px + this.pw / 2, y: this.py - 6, vx: 0, vy: 0, r: 3, stuck: true }];
    },
    ballSpeed() {
      const s = 2.45 + (this.stage - 1) * 0.16;
      return Math.min(4.4, s) * (this.slowT > 0 ? 0.74 : 1);
    },
    launch() {
      const b = this.balls[0];
      if (!b || !b.stuck) return false;
      const sp = this.ballSpeed();
      b.stuck = false;
      b.vx = (Math.random() < 0.5 ? -1 : 1) * sp * 0.34;
      b.vy = -Math.sqrt(Math.max(1.2, sp * sp - b.vx * b.vx));
      sfx.launch();
      return true;
    },
    burst(x, y, color) {
      for (let i = 0; i < 7; i++) {
        this.parts.push({ x: x, y: y, vx: (Math.random() - 0.5) * 2.6, vy: (Math.random() - 0.5) * 2.6 - 0.4, life: 22, max: 22, color: color });
      }
    },
    drop(br) {
      if (this.drops.length >= 2) return;
      const type = pick(['M', 'M', 'W', 'S', 'S']);
      this.drops.push({ x: br.x + br.w / 2 - 6, y: br.y, w: 12, h: 8, vy: 1.25, type: type });
    },
    collect(d) {
      this.score += 50;
      sfx.power();
      if (d.type === 'M') {
        const src = this.balls.filter(b => !b.stuck).slice(0, 2);
        for (const b of src) {
          if (this.balls.length >= 4) break;
          this.balls.push({ x: b.x, y: b.y, vx: -b.vx * 0.9, vy: b.vy, r: 3, stuck: false });
        }
        this.msg = 'MULTI BALL'; this.msgT = 60;
      } else if (d.type === 'W') {
        this.wideT = 600; this.msg = 'WIDE PADDLE'; this.msgT = 60;
      } else {
        this.slowT = 420; this.msg = 'SLOW BALL'; this.msgT = 60;
      }
    },
    hitBrick(br) {
      br.hp--;
      this.combo++; this.comboT = 100;
      this.score += 10 * this.stage + 5 * Math.min(this.combo - 1, 9);
      if (br.hp <= 0) {
        br.alive = false;
        this.burst(br.x + br.w / 2, br.y + br.h / 2, br.color);
        if (Math.random() < 0.15) this.drop(br);
        sfx.brick(br.row);
      } else {
        this.flashT = 4;
        sfx.cracked();
      }
      if (this.rows.every(r => !r.alive)) {
        this.state = 'clear';
        this.clearT = 80;
        this.msg = 'STAGE CLEAR'; this.msgT = 80;
        sfx.clear();
      }
    },
    idle() {
      for (let i = this.parts.length - 1; i >= 0; i--) {
        const p = this.parts[i];
        p.x += p.vx; p.y += p.vy; p.vy += 0.08; p.life--;
        if (p.life <= 0) this.parts.splice(i, 1);
      }
    },
    step() {
      this.idle();
      if (S.keys.left) this.px -= 3.8;
      if (S.keys.right) this.px += 3.8;
      if (S.pointer.active && S.pointer.x != null) {
        const t = S.pointer.x - this.pw / 2;
        this.px += (t - this.px) * 0.55;
      }
      this.px = clamp(this.px, 2, W - this.pw - 2);
      if (this.msgT > 0) this.msgT--;
      if (this.flashT > 0) this.flashT--;
      if (this.comboT > 0) { this.comboT--; if (this.comboT === 0) this.combo = 0; }
      if (this.wideT > 0) { this.wideT--; this.pw = 64; } else this.pw = 44;
      if (this.slowT > 0) this.slowT--;

      if (this.state === 'clear') {
        this.clearT--;
        if (this.clearT <= 0) {
          this.stage++; this.build(); this.newBall();
          this.state = 'playing';
          this.msg = 'STAGE ' + this.stage; this.msgT = 70;
        }
        return;
      }
      if (this.state !== 'playing') return;

      const speed = this.ballSpeed();
      for (let i = this.balls.length - 1; i >= 0; i--) {
        const b = this.balls[i];
        if (b.stuck) { b.x = this.px + this.pw / 2; b.y = this.py - 6; continue; }
        const cur = Math.hypot(b.vx, b.vy) || 1;
        const k = speed / cur; b.vx *= k; b.vy *= k;
        const sub = Math.max(1, Math.ceil(speed / 1.8));
        for (let s = 0; s < sub; s++) {
          b.x += b.vx / sub; b.y += b.vy / sub;
          if (b.x - b.r < 1) { b.x = 1 + b.r; b.vx = Math.abs(b.vx); sfx.wall(); }
          if (b.x + b.r > W - 1) { b.x = W - 1 - b.r; b.vx = -Math.abs(b.vx); sfx.wall(); }
          if (b.y - b.r < HUD) { b.y = HUD + b.r; b.vy = Math.abs(b.vy); sfx.wall(); }
          if (b.vy > 0 && b.y + b.r >= this.py && b.y - b.r <= this.py + this.ph &&
            b.x >= this.px - 2 && b.x <= this.px + this.pw + 2) {
            b.y = this.py - b.r - 0.2;
            const t = clamp((b.x - (this.px + this.pw / 2)) / (this.pw / 2), -1, 1);
            const ang = t * 1.02;
            b.vx = speed * Math.sin(ang);
            b.vy = -Math.abs(speed * Math.cos(ang));
            this.combo = 0; this.comboT = 0;
            sfx.paddle();
          }
          let hit = null;
          for (const br of this.rows) {
            if (!br.alive) continue;
            if (b.x + b.r > br.x && b.x - b.r < br.x + br.w && b.y + b.r > br.y && b.y - b.r < br.y + br.h) { hit = br; break; }
          }
          if (hit) {
            const d1 = (b.x + b.r) - hit.x, d2 = (hit.x + hit.w) - (b.x - b.r);
            const d3 = (b.y + b.r) - hit.y, d4 = (hit.y + hit.h) - (b.y - b.r);
            const m = Math.min(d1, d2, d3, d4);
            if (m === d1) { b.x = hit.x - b.r; b.vx = -Math.abs(b.vx); }
            else if (m === d2) { b.x = hit.x + hit.w + b.r; b.vx = Math.abs(b.vx); }
            else if (m === d3) { b.y = hit.y - b.r; b.vy = -Math.abs(b.vy); }
            else { b.y = hit.y + hit.h + b.r; b.vy = Math.abs(b.vy); }
            this.hitBrick(hit);
          }
        }
        if (b.y - b.r > H) { this.balls.splice(i, 1); sfx.lose(); }
      }

      for (let i = this.drops.length - 1; i >= 0; i--) {
        const d = this.drops[i];
        d.y += d.vy;
        if (d.y + d.h >= this.py && d.y <= this.py + this.ph && d.x + d.w > this.px && d.x < this.px + this.pw) {
          this.collect(d); this.drops.splice(i, 1); continue;
        }
        if (d.y > H) this.drops.splice(i, 1);
      }

      if (this.balls.length === 0 && this.state === 'playing') {
        this.lives--;
        if (this.lives <= 0) { finish(this); return; }
        this.newBall();
        this.msg = 'READY'; this.msgT = 55;
      }
    },
    draw(ctx) {
      /* 배경 */
      px(ctx, 0, 0, W, H, '#071019');
      ctx.fillStyle = '#0a1622';
      for (let y = HUD + 10; y < H; y += 18) ctx.fillRect(0, y, W, 1);
      for (let x = 0; x < W; x += 18) ctx.fillRect(x, HUD, 1, H - HUD);
      px(ctx, 0, H - 12, W, 12, '#050c12');

      const attract = this.state === 'attract';
      const t = S.time;

      /* 벽돌 */
      for (const br of this.rows) {
        if (!br.alive) continue;
        px(ctx, br.x, br.y, br.w, br.h, br.color);
        px(ctx, br.x, br.y, br.w, 2, 'rgba(255,255,255,.42)');
        px(ctx, br.x, br.y + br.h - 2, br.w, 2, 'rgba(0,0,0,.42)');
        if (br.hp > 1) px(ctx, br.x + br.w / 2 - 3, br.y + br.h / 2 - 1, 6, 2, '#0b1a26');
      }

      /* 패들 */
      let pxx = this.px;
      if (attract) { pxx = 160 + Math.sin(t * 0.021) * 92; pxx = clamp(pxx, 2, W - this.pw - 2); }
      px(ctx, pxx, this.py, this.pw, this.ph, this.wideT > 0 ? '#b6ffd5' : '#8ef0ff');
      px(ctx, pxx + 3, this.py + this.ph, this.pw - 6, 2, '#2b6d85');

      /* 볼 */
      if (attract) {
        const bx = 160 + Math.sin(t * 0.052) * 128;
        const by = 150 + Math.cos(t * 0.037) * 52;
        px(ctx, bx - 3, by - 3, 6, 6, '#fff6cf');
        px(ctx, bx - 2, by - 2, 4, 4, '#ffe36e');
      } else {
        for (const b of this.balls) {
          px(ctx, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2, '#fff6cf');
          px(ctx, b.x - b.r + 1, b.y - b.r + 1, b.r * 2 - 2, b.r * 2 - 2, '#ffe36e');
        }
      }

      /* 아이템 */
      for (const d of this.drops) {
        const col = d.type === 'M' ? '#7af0ff' : d.type === 'W' ? '#9dff6e' : '#ffe36e';
        px(ctx, d.x, d.y, d.w, d.h, col);
        px(ctx, d.x + 1, d.y + 1, d.w - 2, d.h - 2, '#04120e');
        text(ctx, d.type, d.x + d.w / 2, d.y + d.h - 1, 7, col, 'center');
      }

      /* 파티클 */
      for (const p of this.parts) {
        ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
        px(ctx, p.x, p.y, 2, 2, p.color);
      }
      ctx.globalAlpha = 1;

      /* HUD */
      hudBar(ctx, 'SCORE ' + pad(this.score, 6), 'ST ' + this.stage, 'HI ' + pad(hiScore('brick'), 6));
      for (let i = 0; i < this.lives; i++) px(ctx, 76 + i * 11, 6, 8, 4, '#8ef0ff');

      if (this.msgT > 0 && this.msg) {
        const a = this.msgT > 10 ? 1 : this.msgT / 10;
        ctx.globalAlpha = a;
        text(ctx, this.msg, W / 2, 128, 13, '#ffe79a', 'center');
        ctx.globalAlpha = 1;
      }
      if (this.combo > 1) text(ctx, 'COMBO x' + this.combo, W - 6, H - 5, 8, '#7af0ff', 'right');
      if (this.wideT > 0) text(ctx, 'WIDE', 58, H - 5, 7, '#9dff6e');
      if (this.slowT > 0) text(ctx, 'SLOW', 92, H - 5, 7, '#ffe36e');
      if (this.state === 'over') {
        ctx.fillStyle = 'rgba(2,8,6,.55)'; ctx.fillRect(0, HUD, W, H - HUD);
        text(ctx, 'GAME OVER', W / 2, 110, 18, '#ff8fae', 'center');
        text(ctx, 'SCORE ' + pad(this.score, 6), W / 2, 132, 10, '#c8ffe0', 'center');
      }
    }
  };

  /* =========================================================
   * 6. CH 008 — STAR DEFENDER
   * =======================================================*/
  const star = {
    id: 'star', ch: '008', title: 'STAR DEFENDER', sub: '레트로 우주 슈팅',
    state: 'attract',
    score: 0, lives: 3, wave: 1,
    sx: 160, sy: 206,
    bullets: [], foes: [], shots: [], parts: [], boss: null, stars: [],
    formX: 0, formY: 0, dir: 1, tick: 0, stepEvery: 16, fireT: 0, shotT: 0,
    inv: 0, msg: '', msgT: 0, clearT: 0,

    reset() {
      this.score = 0; this.lives = 3; this.wave = 1; this.state = 'attract';
      this.bullets = []; this.shots = []; this.parts = []; this.boss = null;
      this.sx = 160; this.inv = 0; this.msg = ''; this.msgT = 0; this.clearT = 0;
      this.stars = [];
      for (let i = 0; i < 30; i++) {
        this.stars.push({ x: Math.random() * W, y: HUD + Math.random() * (H - HUD), s: 0.25 + Math.random() * 0.85, c: Math.random() < 0.3 ? '#9df' : '#5a7' });
      }
      this.form();
    },
    form() {
      this.foes = []; this.bullets = []; this.shots = []; this.boss = null;
      this.formX = 0; this.formY = 0; this.dir = 1; this.tick = 0; this.fireT = 0; this.shotT = 0;
      this.stepEvery = Math.max(4, 17 - this.wave * 2);
      if (this.wave % 3 === 0) {
        const hp = 34 + this.wave * 12;
        this.boss = { x: 124, y: 42, w: 72, h: 32, hp: hp, max: hp, dir: 1, fireT: 0, hitT: 0 };
        return;
      }
      const cols = 7, rows = 4, dx = 40, ox = 24, dy = 20, oy = 36;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          this.foes.push({ x: ox + c * dx, y: oy + r * dy, w: 14, h: 10, alive: true, row: r });
        }
      }
    },
    burst(x, y, color, n) {
      for (let i = 0; i < (n || 7); i++) {
        this.parts.push({
          x: x, y: y, vx: (Math.random() - 0.5) * 3.2, vy: (Math.random() - 0.5) * 3.2,
          life: 20, max: 20, color: color || '#ffd76b'
        });
      }
    },
    idle() {
      for (const s of this.stars) {
        s.y += s.s;
        if (s.y > H) { s.y = HUD; s.x = Math.random() * W; }
      }
      for (let i = this.parts.length - 1; i >= 0; i--) {
        const p = this.parts[i];
        p.x += p.vx; p.y += p.vy; p.life--;
        if (p.life <= 0) this.parts.splice(i, 1);
      }
      if (this.msgT > 0) this.msgT--;
      if (this.inv > 0) this.inv--;
    },
    step() {
      this.idle();
      if (this.state === 'clear') {
        this.clearT--;
        if (this.clearT <= 0) {
          this.wave++; this.form(); this.state = 'playing';
          this.msg = 'WAVE ' + this.wave; this.msgT = 70;
        }
        return;
      }
      if (this.state !== 'playing') return;

      if (S.keys.left) this.sx -= 3.4;
      if (S.keys.right) this.sx += 3.4;
      if (S.pointer.active && S.pointer.x != null) this.sx += (S.pointer.x - this.sx) * 0.5;
      this.sx = clamp(this.sx, 8, W - 8);

      this.fireT++;
      if (this.fireT >= 10) {
        this.fireT = 0;
        this.bullets.push({ x: this.sx, y: this.sy - 9, vy: -5.4 });
        sfx.shoot();
      }

      for (let i = this.bullets.length - 1; i >= 0; i--) {
        const b = this.bullets[i];
        b.y += b.vy;
        if (b.y < HUD) { this.bullets.splice(i, 1); continue; }
        let done = false;
        for (const f of this.foes) {
          if (!f.alive) continue;
          const fx = f.x + this.formX, fy = f.y + this.formY;
          if (b.x > fx && b.x < fx + f.w && b.y > fy && b.y < fy + f.h) {
            f.alive = false;
            this.score += 10 + f.row * 10 + this.wave * 5;
            this.burst(b.x, b.y, '#ffd76b', 6);
            sfx.hitE();
            done = true;
            break;
          }
        }
        if (done) { this.bullets.splice(i, 1); continue; }
        if (this.boss) {
          const bs = this.boss;
          if (b.x > bs.x && b.x < bs.x + bs.w && b.y > bs.y && b.y < bs.y + bs.h) {
            bs.hp--; bs.hitT = 4; this.score += 5;
            this.burst(b.x, b.y, '#ff9ad5', 4);
            sfx.bossHit();
            this.bullets.splice(i, 1);
            if (bs.hp <= 0) {
              this.score += 500 + this.wave * 60;
              this.burst(bs.x + bs.w / 2, bs.y + bs.h / 2, '#ffd76b', 24);
              sfx.boom();
              this.boss = null;
              this.state = 'clear'; this.clearT = 90;
              this.msg = 'BOSS DOWN'; this.msgT = 90;
            }
          }
        }
      }

      const alive = this.foes.filter(f => f.alive);
      if (alive.length) {
        if (this.tick % this.stepEvery === 0) {
          let minx = 999, maxx = -999;
          for (const f of alive) { minx = Math.min(minx, f.x + this.formX); maxx = Math.max(maxx, f.x + this.formX + f.w); }
          const nx = 4;
          if (maxx + this.dir * nx > W - 4 || minx + this.dir * nx < 4) { this.dir *= -1; this.formY += 7; }
          else this.formX += this.dir * nx;
        }
        const every = Math.max(20, 58 - this.wave * 5);
        this.shotT++;
        if (this.shotT >= every) {
          this.shotT = 0;
          const f = pick(alive);
          this.shots.push({ x: f.x + this.formX + f.w / 2, y: f.y + this.formY + f.h, vy: 1.9 + this.wave * 0.12, vx: 0 });
        }
      }
      this.tick++;

      if (this.boss) {
        const bs = this.boss;
        bs.x += bs.dir * 1.25 * (1 + this.wave * 0.03);
        if (bs.x < 8 || bs.x + bs.w > W - 8) bs.dir *= -1;
        if (bs.hitT > 0) bs.hitT--;
        bs.fireT++;
        if (bs.fireT % 44 === 0) {
          for (const a of [-0.55, 0, 0.55]) {
            this.shots.push({ x: bs.x + bs.w / 2, y: bs.y + bs.h, vy: 2.2, vx: Math.sin(a) * 1.9 });
          }
        }
      }

      for (let i = this.shots.length - 1; i >= 0; i--) {
        const s = this.shots[i];
        s.x += s.vx || 0; s.y += s.vy;
        if (s.y > H + 6 || s.x < -6 || s.x > W + 6) { this.shots.splice(i, 1); continue; }
        if (this.inv <= 0 && Math.abs(s.x - this.sx) < 8 && s.y > this.sy - 7 && s.y < this.sy + 6) {
          this.shots.splice(i, 1);
          this.hitShip();
          if (this.state !== 'playing') return;
        }
      }

      for (const f of alive) {
        if (f.y + this.formY + f.h >= this.sy - 2) { finish(this); return; }
      }

      if (!this.foes.some(f => f.alive) && !this.boss) {
        this.state = 'clear'; this.clearT = 80;
        this.msg = 'WAVE CLEAR'; this.msgT = 80;
        sfx.clear();
      }
    },
    hitShip() {
      this.lives--;
      this.burst(this.sx, this.sy, '#8ef0ff', 18);
      sfx.boom();
      if (this.lives <= 0) { finish(this); return; }
      this.inv = 100;
      this.sx = 160;
      this.msg = 'SHIELD'; this.msgT = 60;
    },
    drawShip(ctx, x, y, blink) {
      if (blink) return;
      px(ctx, x - 1, y - 8, 3, 6, '#bff7ff');
      px(ctx, x - 6, y - 2, 13, 4, '#8ef0ff');
      px(ctx, x - 4, y + 2, 9, 3, '#5fc9e6');
      px(ctx, x - 3, y - 1, 6, 3, '#2b6d85');
      px(ctx, x - 2, y + 5, 4, 2 + (S.time % 6 < 3 ? 2 : 0), '#ffd76b');
    },
    drawFoe(ctx, x, y, row) {
      const col = ['#ff8fae', '#ffd76b', '#9dff6e', '#7af0ff'][row % 4];
      px(ctx, x + 3, y, 8, 2, col);
      px(ctx, x + 1, y + 2, 12, 3, col);
      px(ctx, x, y + 5, 14, 3, col);
      px(ctx, x + 2, y + 8, 3, 2, col);
      px(ctx, x + 9, y + 8, 3, 2, col);
      px(ctx, x + 2, y + 3, 3, 2, '#0a1622');
      px(ctx, x + 9, y + 3, 3, 2, '#0a1622');
    },
    draw(ctx) {
      px(ctx, 0, 0, W, H, '#05080f');
      for (const s of this.stars) px(ctx, s.x, s.y, s.s > 0.8 ? 2 : 1, s.s > 0.8 ? 2 : 1, s.c);

      const attract = this.state === 'attract';
      if (attract) {
        const t = S.time;
        for (let i = 0; i < 3; i++) {
          const x = 40 + i * 90 + Math.sin(t * 0.02 + i) * 20;
          this.drawFoe(ctx, x, 60 + i * 8, i);
        }
        this.drawShip(ctx, 160 + Math.sin(t * 0.03) * 90, 200, false);
        hudBar(ctx, 'SCORE 000000', 'WAVE 1', 'HI ' + pad(hiScore('star'), 6));
        return;
      }

      for (const f of this.foes) {
        if (!f.alive) continue;
        this.drawFoe(ctx, f.x + this.formX, f.y + this.formY, f.row);
      }
      if (this.boss) {
        const b = this.boss;
        const flash = b.hitT > 0;
        px(ctx, b.x + 6, b.y, b.w - 12, 6, flash ? '#ffffff' : '#ff8fae');
        px(ctx, b.x, b.y + 6, b.w, 12, flash ? '#ffd0e0' : '#d95c8a');
        px(ctx, b.x + 8, b.y + 18, b.w - 16, 8, flash ? '#ffffff' : '#ff8fae');
        px(ctx, b.x + 4, b.y + 12, 8, 5, '#0a1622');
        px(ctx, b.x + b.w - 12, b.y + 12, 8, 5, '#0a1622');
        px(ctx, b.x + 12, b.y + 12, 4, 4, '#ffe36e');
        px(ctx, b.x + b.w - 16, b.y + 12, 4, 4, '#ffe36e');
        /* HP 바 */
        px(ctx, b.x, b.y - 5, b.w, 3, '#231018');
        px(ctx, b.x, b.y - 5, Math.round(b.w * clamp(b.hp / b.max, 0, 1)), 3, '#ff6ec7');
      }
      for (const bl of this.bullets) { px(ctx, bl.x - 1, bl.y, 2, 5, '#bff7ff'); }
      for (const s of this.shots) { px(ctx, s.x - 1, s.y, 2, 4, '#ff9ad5'); }
      this.drawShip(ctx, this.sx, this.sy, this.inv > 0 && (S.time % 8 < 4));

      for (const p of this.parts) {
        ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
        px(ctx, p.x, p.y, 2, 2, p.color);
      }
      ctx.globalAlpha = 1;

      hudBar(ctx, 'SCORE ' + pad(this.score, 6), 'WAVE ' + this.wave, 'HI ' + pad(hiScore('star'), 6));
      for (let i = 0; i < this.lives; i++) px(ctx, 76 + i * 12, 5, 9, 5, '#8ef0ff');

      if (this.msgT > 0 && this.msg) {
        ctx.globalAlpha = this.msgT > 10 ? 1 : this.msgT / 10;
        text(ctx, this.msg, W / 2, 128, 13, '#ffe79a', 'center');
        ctx.globalAlpha = 1;
      }
      if (this.state === 'over') {
        ctx.fillStyle = 'rgba(2,6,12,.55)'; ctx.fillRect(0, HUD, W, H - HUD);
        text(ctx, 'GAME OVER', W / 2, 110, 18, '#ff8fae', 'center');
        text(ctx, 'SCORE ' + pad(this.score, 6), W / 2, 132, 10, '#c8ffe0', 'center');
      }
    }
  };

  /* =========================================================
   * 7. 게임 흐름 / 오버레이 UI
   * =======================================================*/
  function startGame() {
    const g = S.game;
    if (!g) return;
    g.reset();
    g.state = 'playing';
    S.state = 'playing';
    S.rankOpen = false; S.entry = null; S.score = 0;
    if (g.id === 'brick') { g.msg = 'STAGE 1'; g.msgT = 70; }
    else { g.msg = 'WAVE 1'; g.msgT = 70; }
    sfx.start();
    paint(); label();
  }
  function pauseGame() {
    if (S.state !== 'playing') return;
    const g = S.game; if (!g) return;
    g.state = 'paused'; S.state = 'paused'; paint(); label();
  }
  function resumeGame() {
    const g = S.game; if (!g) return;
    if (S.state !== 'paused') return;
    g.state = 'playing'; S.state = 'playing'; S.rankOpen = false; paint(); label();
  }
  function finish(g) {
    g.state = 'over';
    S.state = 'over';
    S.score = g.score;
    sfx.gameOver();
    const q = qualifies(g.id, g.score);
    if (q) {
      S.entry = { id: g.id, score: Math.floor(g.score) };
      S.panel = 'entry';
    } else {
      S.entry = null;
      S.panel = 'over';
    }
    paint(); label();
  }
  function togglePlay() {
    if (S.state === 'attract' || S.state === 'over') { startGame(); return; }
    if (S.state === 'playing') {
      const g = S.game;
      if (g && g.id === 'brick' && g.balls.some(b => b.stuck)) { g.launch(); return; }
      pauseGame(); return;
    }
    if (S.state === 'paused') resumeGame();
  }
  function doTap() {
    if (S.mode < 6) return;
    if (S.state === 'attract' || S.state === 'over') { startGame(); return; }
    if (S.state === 'paused') { resumeGame(); return; }
    const g = S.game;
    if (g && g.id === 'brick' && g.balls.some(b => b.stuck)) g.launch();
  }
  function toggleRank() {
    if (S.rankOpen) { S.rankOpen = false; paint(); return; }
    S.rankOpen = true;
    if (S.state === 'playing') pauseGame();
    paint();
  }
  function toggleMute() {
    S.muted = !S.muted;
    try { localStorage.setItem(MUTE_KEY, S.muted ? '1' : '0'); } catch (e) { }
    if (!S.muted) tone(660, 880, 0.06, 'square', 0.05);
    paint();
  }

  /* ---- 오버레이 DOM ---- */
  function sizeUnits() {
    const sc = S.screen || document.getElementById('screen');
    if (!S.wrap || !sc) return;
    const r = sc.getBoundingClientRect();
    if (!r.width) return;
    S.wrap.style.setProperty('--u', (r.width / 100) + 'px');
    /* CRT 화면 폭에 맞춘 도트 스케일 글자 (작은 화면은 6.4px 바닥) */
    const fs = clamp(r.width * 0.0225, 6.4, 11);
    S.wrap.style.fontSize = fs.toFixed(2) + 'px';
    S.wrap.classList.toggle('p107-tiny', r.width < 258 || r.height < 176);
  }
  function ensureWrap() {
    const sc = document.getElementById('screen');
    if (!sc) return null;
    if (S.wrap && S.wrap.isConnected && S.wrap.parentElement === sc) { sizeUnits(); return S.wrap; }
    if (S.wrap && S.wrap.parentElement) S.wrap.remove();
    const el = document.createElement('div');
    el.className = 'crt107';
    el.id = 'crt107';
    el.innerHTML =
      '<div class="crt107-chips">' +
      '<button type="button" class="crt107-chip" data-role="rank" aria-pressed="false" title="하이스코어 보드 (H)">HI</button>' +
      '<button type="button" class="crt107-chip" data-role="mute" aria-pressed="false" title="게임 소리 (M)">♪</button>' +
      '<button type="button" class="crt107-chip" data-role="full" title="CRT 전체 화면">⛶</button>' +
      '</div>' +
      '<div class="crt107-panel" data-role="panel" hidden></div>';
    sc.appendChild(el);
    el.addEventListener('click', onWrapClick);
    el.addEventListener('submit', onWrapSubmit);
    S.wrap = el;
    S.panelEl = el.querySelector('[data-role="panel"]');
    S.screen = sc;
    sizeUnits();
    if (S.ro) { try { S.ro.disconnect(); } catch (e) { } }
    if (window.ResizeObserver) {
      S.ro = new ResizeObserver(sizeUnits);
      S.ro.observe(sc);
    } else {
      window.addEventListener('resize', sizeUnits);
    }
    return el;
  }
  function boardTable(id, highlight, limit) {
    const rows = board(id).slice(0, limit || 5);
    if (!rows.length) return '<table class="p107-board"><tbody><tr><td class="p107-n">아직 기록이 없습니다</td></tr></tbody></table>';
    let h = '<table class="p107-board"><thead><tr><th class="p107-r">#</th><th>NAME</th><th>SCORE</th></tr></thead><tbody>';
    rows.forEach((r, i) => {
      const fresh = highlight && highlight.n === r.n && highlight.s === r.s;
      h += '<tr' + (fresh ? ' class="p107-fresh"' : '') + '><td class="p107-r">' + (i + 1) + '</td><td class="p107-n">' + esc(r.n) + '</td><td>' + pad(r.s, 6) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function hintFor(id) {
    if (id === 'brick') return '<b>← →</b> 패들 · <b>SPACE</b> 발사 · <b>드래그</b> 조작 · <b>H</b> 랭킹';
    if (id === 'star') return '<b>← →</b> 기체 · <b>드래그</b> 조작 · 자동 연사 · <b>H</b> 랭킹';
    return '<b>SPACE</b> 점프 · <b>H</b> 랭킹';
  }
  function attractHTML(g) {
    const m = GAME_META[g.id];
    return '<div class="p107-kicker">CRT CH ' + m.ch + ' · ORIGINAL</div>' +
      '<h3 class="p107-title">' + m.title + '</h3>' +
      '<p class="p107-sub">' + m.sub + '</p>' +
      boardTable(g.id) +
      '<div class="p107-press">PRESS START / 터치</div>' +
      '<p class="p107-hint">' + hintFor(g.id) + '</p>';
  }
  function overHTML(g) {
    const m = GAME_META[g.id];
    const best = hiScore(g.id);
    return '<div class="p107-kicker">' + m.title + ' · CH ' + m.ch + '</div>' +
      '<div class="p107-score">' + pad(g.score, 6) + '</div>' +
      '<div class="p107-best">BEST ' + pad(best, 6) + '</div>' +
      boardTable(g.id, S.fresh) +
      '<div class="p107-btns">' +
      '<button type="button" class="p107-btn p107-primary" data-act="restart">다시 시작</button>' +
      '<button type="button" class="p107-btn" data-act="rank">랭킹 보기</button>' +
      '</div>';
  }
  function entryHTML() {
    const e = S.entry;
    const m = GAME_META[e.id];
    return '<div class="p107-kicker">' + m.title + ' · CH ' + m.ch + '</div>' +
      '<div class="p107-title" style="font-size:1.15em;margin-top:.25em">NEW HIGH SCORE!</div>' +
      '<div class="p107-score">' + pad(e.score, 6) + '</div>' +
      '<form class="p107-form" data-role="entry" autocomplete="off">' +
      '<label for="crt107-name">이니셜 / 닉네임 (3~8자)</label>' +
      '<input id="crt107-name" name="n" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" value="' + esc(lastName()) + '" aria-label="이니셜 또는 닉네임">' +
      '<div class="p107-btns">' +
      '<button type="submit" class="p107-btn p107-primary">등록</button>' +
      '<button type="button" class="p107-btn" data-act="skip">건너뛰기</button>' +
      '</div></form>' +
      '<p class="p107-note">등록하면 이 브라우저의 HIGH SCORE 보드에 남습니다.</p>';
  }
  function rankHTML(tiny) {
    const n = tiny ? 3 : 5;
    if (tiny) {
      const rb = board('runner')[0];
      return '<div class="p107-kicker">HIGH SCORES</div>' +
        '<div class="p107-cols"><div><h4>007 BRICK</h4>' + boardTable('brick') + '</div>' +
        '<div><h4>008 STAR</h4>' + boardTable('star') + '</div></div>' +
        (rb ? '<div class="p107-mini">006 RUNNER · ' + esc(rb.n) + ' ' + pad(rb.s, 6) + '</div>' : '') +
        '<div class="p107-btns"><button type="button" class="p107-btn" data-act="close">닫기</button></div>';
    }
    return '<div class="p107-kicker">ARCADE · HIGH SCORES</div>' +
      '<h3 class="p107-title" style="font-size:1.25em">HALL OF FAME</h3>' +
      '<div class="p107-cols p107-cols3"><div><h4>007 BRICK</h4>' + boardTable('brick') + '</div>' +
      '<div><h4>008 STAR</h4>' + boardTable('star') + '</div>' +
      '<div><h4>006 RUNNER</h4>' + boardTable('runner') + '</div></div>' +
      '<div class="p107-btns"><button type="button" class="p107-btn" data-act="close">닫기</button></div>' +
      '<p class="p107-note">PXL · ACE · KNG · NEON · ZAP = 기본 시드</p>';
  }
  function pauseHTML(g) {
    return '<div class="p107-kicker">' + GAME_META[g.id].title + '</div>' +
      '<div class="p107-title">PAUSED</div>' +
      '<div class="p107-btns">' +
      '<button type="button" class="p107-btn p107-primary" data-act="resume">계속하기</button>' +
      '<button type="button" class="p107-btn" data-act="rank">랭킹</button>' +
      '</div>';
  }
  function runnerEntryHTML() {
    const e = S.entry;
    return '<div class="p107-kicker">PIXEL RUNNER · NEW HIGH SCORE!</div>' +
      '<div class="p107-score" style="font-size:1.5em">' + pad(e.score, 6) + '</div>' +
      '<form class="p107-form" data-role="entry" autocomplete="off">' +
      '<input id="crt107-name" name="n" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" value="' + esc(lastName()) + '" aria-label="이니셜 또는 닉네임">' +
      '<div class="p107-btns">' +
      '<button type="submit" class="p107-btn p107-primary">등록</button>' +
      '<button type="button" class="p107-btn" data-act="runner-restart">다시 시작</button>' +
      '</div></form>';
  }

  function paint() {
    if (!S.wrap) return;
    const g = S.game;
    const chips = S.wrap.querySelector('.crt107-chips');
    const rankBtn = S.wrap.querySelector('[data-role="rank"]');
    const muteBtn = S.wrap.querySelector('[data-role="mute"]');
    const panel = S.panelEl;
    const showChips = S.power && S.mode >= 5;
    let html = '';
    let runnerStyle = false;

    if (showChips) {
      chips.hidden = false;
      rankBtn.setAttribute('aria-pressed', S.rankOpen ? 'true' : 'false');
      muteBtn.setAttribute('aria-pressed', S.muted ? 'true' : 'false');
      muteBtn.textContent = S.muted ? '✕' : '♪';
    } else {
      chips.hidden = true;
    }

    if (!showChips) { panel.hidden = true; panel.className = 'crt107-panel'; return; }

    if (S.entry) {
      if (S.entry.id === 'runner') { html = runnerEntryHTML(); runnerStyle = true; }
      else html = entryHTML();
    } else if (S.rankOpen) {
      html = rankHTML(S.wrap.classList.contains('p107-tiny'));
    } else if (S.mode === 5) {
      html = '';
    } else if (S.state === 'over' && g) {
      html = overHTML(g);
    } else if (S.state === 'paused' && g) {
      html = pauseHTML(g);
    } else if (S.state === 'attract' && g) {
      html = attractHTML(g);
    }

    panel.className = 'crt107-panel' + (runnerStyle ? ' p107-runner' : '');
    panel.innerHTML = html;
    panel.hidden = !html;
    /* 대기 화면은 캔버스 터치를 막지 않는다 (버튼·입력이 있는 패널만 클릭 받음) */
    const interactive = !!(html && (S.entry || S.rankOpen || S.state === 'over' || S.state === 'paused'));
    if (interactive) panel.setAttribute('data-interactive', '1'); else panel.removeAttribute('data-interactive');

    if (html && S.entry && !matchMedia('(pointer:coarse)').matches) {
      const inp = panel.querySelector('#crt107-name');
      if (inp) { try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) { } }
    }
  }

  function onWrapClick(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    actx();
    const role = btn.dataset.role, act = btn.dataset.act;
    if (role === 'rank') { toggleRank(); return; }
    if (role === 'mute') { toggleMute(); return; }
    if (role === 'full') {
      const fb = document.getElementById('full');
      if (fb) fb.click();
      return;
    }
    if (act === 'restart' || act === 'start') { startGame(); return; }
    if (act === 'resume') { resumeGame(); return; }
    if (act === 'rank') { toggleRank(); return; }
    if (act === 'close') { S.rankOpen = false; paint(); return; }
    if (act === 'skip') {
      const id = S.entry ? S.entry.id : (S.game ? S.game.id : null);
      S.entry = null;
      S.panel = id === 'runner' ? null : 'over';
      S.fresh = null;
      paint(); label();
      return;
    }
    if (act === 'runner-restart') {
      S.entry = null; S.fresh = null; paint();
      const st = document.getElementById('start');
      if (st) st.click();
      return;
    }
  }
  function onWrapSubmit(e) {
    const form = e.target.closest('form[data-role="entry"]');
    if (!form) return;
    e.preventDefault();
    const inp = form.querySelector('input[name="n"]');
    const raw = inp ? inp.value : '';
    const e2 = S.entry;
    if (!e2) return;
    let name = String(raw || '').toUpperCase().replace(/[^0-9A-Z가-힣ㄱ-ㅎㅏ-ㅣ ]/g, '').trim().slice(0, 8);
    if (!name) name = 'YOU';
    const saved = submitScore(e2.id, name, e2.score);
    S.fresh = saved ? { n: saved, s: Math.floor(e2.score) } : null;
    S.entry = null;
    S.panel = e2.id === 'runner' ? null : 'over';
    paint();
  }

  /* ---- 입력 ---- */
  function canvasPos(e) {
    const c = S.canvas;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const sc = Math.min(r.width / W, r.height / H);
    if (!sc) return null;
    const dw = W * sc, dh = H * sc;
    const ox = (r.width - dw) / 2, oy = (r.height - dh) / 2;
    return { x: clamp((e.clientX - r.left - ox) / sc, 0, W), y: clamp((e.clientY - r.top - oy) / sc, 0, H) };
  }
  function onPointerDown(e) {
    if (!S.power || S.mode < 6) return;
    if (S.entry) return;
    actx();
    const p = canvasPos(e);
    if (!p) return;
    S.pointer.down = true; S.pointer.active = true;
    S.pointer.x = p.x; S.pointer.y = p.y; S.pointer.moved = 0;
    try { S.canvas.setPointerCapture(e.pointerId); } catch (err) { }
    if (S.state === 'attract') startGame();
  }
  function onPointerMove(e) {
    if (!S.pointer.down) return;
    const p = canvasPos(e);
    if (!p) return;
    S.pointer.moved += Math.abs(p.x - (S.pointer.x == null ? p.x : S.pointer.x));
    S.pointer.x = p.x; S.pointer.y = p.y;
  }
  function onPointerUp(e) {
    if (!S.pointer.down) return;
    S.pointer.down = false;
    const p = canvasPos(e);
    if (p) S.pointer.x = p.x;
    S.pointer.active = false;
    if (S.pointer.moved < 8) doTap();
  }
  function bindCanvas(c) {
    if (!c || c.dataset.crt107Bound) return;
    c.dataset.crt107Bound = '1';
    c.addEventListener('pointerdown', onPointerDown);
    c.addEventListener('pointermove', onPointerMove);
    c.addEventListener('pointerup', onPointerUp);
    c.addEventListener('pointercancel', onPointerUp);
    c.addEventListener('contextmenu', e => e.preventDefault());
  }
  function bindStartBtn() {
    const b = document.getElementById('start');
    if (!b || b.dataset.crt107Bound) return;
    b.dataset.crt107Bound = '1';
    b.addEventListener('click', () => { if (S.mode >= 6) { actx(); togglePlay(); } });
  }

  const GAME_KEYS = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right'
  };
  function onKeyDown(e) {
    if (S.mode < 6 || !S.power) return;
    const t = e.target;
    if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
    if (GAME_KEYS[e.code]) {
      S.keys[GAME_KEYS[e.code]] = true;
      if (S.state === 'playing') e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (t && t.tagName === 'BUTTON') return;
      e.preventDefault(); actx(); togglePlay(); return;
    }
    if (e.code === 'KeyH') { e.preventDefault(); toggleRank(); return; }
    if (e.code === 'KeyM') { e.preventDefault(); toggleMute(); return; }
    if (e.code === 'Escape' && S.rankOpen) { e.preventDefault(); S.rankOpen = false; paint(); }
  }
  function onKeyUp(e) {
    if (GAME_KEYS[e.code]) S.keys[GAME_KEYS[e.code]] = false;
  }
  function onBlur() { S.keys.left = S.keys.right = false; S.pointer.down = false; S.pointer.active = false; }

  /* ---- 시작 라벨 ---- */
  function label() {
    const b = document.getElementById('start');
    if (!b || S.mode < 6) return;
    const txt = S.state === 'playing' ? '일시정지'
      : S.state === 'paused' ? '▶ 계속'
        : S.state === 'over' ? '↻ 다시 시작' : '▶ 게임 시작';
    if (b.textContent !== txt) b.textContent = txt;
  }

  /* =========================================================
   * 8. 공개 API
   * =======================================================*/
  const api = {
    sync(mode, powered) {
      S.power = !!powered;
      const prev = S.mode;
      S.mode = mode;
      const c = document.getElementById('arcade');
      if (c && c !== S.canvas) {
        S.canvas = c;
        S.ctx = null;
        S.pointer = { x: null, y: null, active: false, down: false, moved: 0 };
        bindCanvas(c);
      }
      bindStartBtn();
      if (prev !== mode) {
        S.keys.left = S.keys.right = false;
        S.pointer.active = false; S.pointer.down = false; S.pointer.x = null;
        S.rankOpen = false;
        S.entry = null;
        S.fresh = null;
      }
      if (!S.power || mode < 5) {
        if (S.wrap) { S.wrap.hidden = true; }
        if (mode < 5 && S.game) { /* 비게임 채널: 상태 보존 */ }
        if (mode < 5) { S.state = S.game ? 'paused' : 'attract'; }
        if (S.power && mode < 5) { if (S.game) S.game.state = 'paused'; }
        return;
      }
      ensureWrap();
      if (S.wrap) S.wrap.hidden = false;
      if (mode === 5) {
        S.game = null;
        S.state = 'over';
        S.runnerHi = hiScore('runner');
        paint();
        return;
      }
      const g = mode === 6 ? brick : star;
      if (S.game !== g) {
        S.game = g;
        if (g.state === 'playing' || g.state === 'paused') { g.state = 'paused'; S.state = 'paused'; }
        else { g.reset(); g.state = 'attract'; S.state = 'attract'; }
      } else if (g.state === 'playing') {
        g.state = 'paused'; S.state = 'paused';
      }
      if (!S.rankOpen) S.rankOpen = false;
      paint();
      label();
    },
    step() {
      if (!S.power || S.mode < 6 || !S.canvas || !S.canvas.isConnected) return;
      S.time++;
      const g = S.game;
      if (!g) return;
      if (S.state === 'playing') g.step();
      else {
        if (g.idle) g.idle();
        if (g.id === 'brick' && S.state === 'attract') {
          g.px = clamp(160 + Math.sin(S.time * 0.021) * 92 - g.pw / 2, 2, W - g.pw - 2);
        }
      }
    },
    draw() {
      if (!S.power || S.mode < 5) return;
      const c = S.canvas;
      if (!c || !c.isConnected) return;
      if (!S.ctx) { S.ctx = c.getContext('2d'); if (S.ctx) S.ctx.imageSmoothingEnabled = false; }
      const ctx = S.ctx;
      if (!ctx) return;
      if (S.mode === 5) return; /* PIXEL RUNNER는 index.html 인라인 렌더러가 그린다 */
      const g = S.game;
      if (!g) return;
      g.draw(ctx);
      if (S.state === 'paused') {
        ctx.fillStyle = 'rgba(2,10,8,.35)'; ctx.fillRect(0, HUD, W, H - HUD);
      }
    },
    runnerOver(score) {
      const sc = Math.floor(score || 0);
      S.runnerHi = Math.max(hiScore('runner'), sc);
      if (S.mode === 5) { ensureWrap(); }
      if (qualifies('runner', sc)) {
        S.entry = { id: 'runner', score: sc };
        ensureWrap(); paint();
      }
    },
    detach() {
      if (S.ro) { try { S.ro.disconnect(); } catch (e) { } S.ro = null; }
      window.removeEventListener('resize', sizeUnits);
      if (S.wrap && S.wrap.parentElement) S.wrap.remove();
      S.wrap = null; S.panelEl = null; S.screen = null;
      S.canvas = null; S.ctx = null;
      S.pointer.down = false; S.pointer.active = false;
      S.keys.left = S.keys.right = false;
    },
    /* 테스트/디버그용 */
    _debug() { return { S: S, brick: brick, star: star, board: board, store: store, qualifies: qualifies }; }
  };

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', () => { if (document.hidden) onBlur(); });

  window.CRTArcade107 = api;
})();
