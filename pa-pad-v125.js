/* PIXEL ARCHIVE v1.25 — the shared touch pad (home 06 PLAY and /play-threads/).
   One integral 8-way D-pad, an analog stick on each side, a diamond face, a
   shoulder bar. Every finger keeps its own pointerId, so the D-pad (or a stick)
   can be held with one thumb while an action button is pressed with the other.

   v1.25 — the D-pad is tuned for fighting-game input:
     · dead zone 0.20 → 0.11 of the plate, and the vector is measured against a
       0.94 plate so a thumb near the rim reads a full direction;
     · the 30° "groove" (hysteresis) is gone; only a 6° guard stays, so a slide
       across a boundary changes direction at once instead of waiting for 30°;
     · every coalesced pointer sample is replayed (`getCoalescedEvents`), so a
       fast ↓↘→ sweep still emits DOWN, DOWN+RIGHT, RIGHT in that order even
       when the browser would have collapsed the moves into one;
     · a finger that lands just outside the plate (or the stick) still grabs it,
       with ~18% of the plate as a forgiving apron around the rim.

   The host page hands in a sink:
     press(name, on)   name = UP DOWN LEFT RIGHT A B X Y L R L2 R2 START SELECT
     axis(stick, x, y) stick = 'L' | 'R', x/y = -1..1 (0,0 when let go)
   and options:
     menu   — called when the 메뉴 chip is tapped
     onFirstTouch — optional, called once on the first pointerdown
*/
(function () {
  'use strict';

  var DIRS = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
  /* octant of the thumb's angle (0 = right, 90 = up) → the directions it means.
     A diagonal is simply both of its sides held at once. */
  var OCT = { 0: ['RIGHT'], 1: ['UP', 'RIGHT'], 2: ['UP'], 3: ['UP', 'LEFT'],
              4: ['LEFT'], 5: ['DOWN', 'LEFT'], 6: ['DOWN'], 7: ['DOWN', 'RIGHT'] };

  var DEAD = 0.11;        /* inside this much of the plate nothing is pressed  */
  var GROOVE = 6;         /* degrees a thumb may wobble before changing octant */
  var APRON = 1.18;       /* the plate answers this far outside its own rim    */

  var HEAD =
    '<div class="pa9-pad-head">' +
      '<div class="pa9-head-grp l">' +
        '<button type="button" class="pa9-sh sm" data-btn="L2">L2</button>' +
        '<button type="button" class="pa9-sh" data-btn="L">L</button>' +
      '</div>' +
      '<div class="pa9-pad-mid">' +
        '<button type="button" class="pa9-sh sel" data-btn="SELECT">SELECT</button>' +
        '<button type="button" class="pa9-sh sta" data-btn="START">START</button>' +
        '<button type="button" class="pa9-sh menu" data-menu="1">메뉴</button>' +
      '</div>' +
      '<div class="pa9-head-grp r">' +
        '<button type="button" class="pa9-sh" data-btn="R">R</button>' +
        '<button type="button" class="pa9-sh sm" data-btn="R2">R2</button>' +
      '</div>' +
    '</div>';

  var BODY =
    '<div class="pa9-pad-body">' +
      '<div class="pa9-side l">' +
        '<div class="pa9-dp" data-dpad="1" role="group" aria-label="십자키">' +
          '<span class="pa9-dir u"></span>' +
          '<span class="pa9-dir r"></span>' +
          '<span class="pa9-dir d"></span>' +
          '<span class="pa9-dir l"></span>' +
          '<span class="pa9-hub"></span>' +
        '</div>' +
        '<div class="pa9-st" data-stick="L" aria-label="왼쪽 아날로그 스틱">' +
          '<span class="pa9-st-ring"></span>' +
          '<span class="pa9-knob"></span>' +
          '<span class="pa9-st-tag">L</span>' +
        '</div>' +
      '</div>' +
      '<div class="pa9-side r">' +
        '<div class="pa9-face">' +
          '<button type="button" class="pa9-fb x" data-btn="X">X</button>' +
          '<button type="button" class="pa9-fb y" data-btn="Y">Y</button>' +
          '<button type="button" class="pa9-fb a" data-btn="A">A</button>' +
          '<button type="button" class="pa9-fb b" data-btn="B">B</button>' +
        '</div>' +
        '<div class="pa9-st" data-stick="R" aria-label="오른쪽 아날로그 스틱">' +
          '<span class="pa9-st-ring"></span>' +
          '<span class="pa9-knob"></span>' +
          '<span class="pa9-st-tag">R</span>' +
        '</div>' +
      '</div>' +
    '</div>';

  function mount(root, sink, opt) {
    if (!root || root.getAttribute('data-pad-ready') === '1') return null;
    opt = opt || {};
    sink = sink || {};
    root.setAttribute('data-pad-ready', '1');
    root.classList.add('pa9-pad');
    root.innerHTML = HEAD + BODY;

    var held = Object.create(null);   /* button name → how many fingers hold it */
    var ptr = Object.create(null);    /* pointerId → what that finger is doing  */
    var touched = false;

    function press(name, on) {
      if (!name) return;
      var n = held[name] || 0;
      if (on) {
        held[name] = n + 1;
        if (n === 0) {
          root.querySelectorAll('[data-btn="' + name + '"]').forEach(function (b) { b.setAttribute('data-on', '1'); });
          try { sink.press(name, true); } catch (e) {}
        }
      } else {
        if (n === 0) return;
        held[name] = n - 1;
        if (held[name] === 0) {
          root.querySelectorAll('[data-btn="' + name + '"]').forEach(function (b) { b.setAttribute('data-on', '0'); });
          try { sink.press(name, false); } catch (e) {}
        }
      }
    }

    function dirVis(d, on) {
      var map = { UP: 'u', DOWN: 'd', LEFT: 'l', RIGHT: 'r' };
      var e = root.querySelector('.pa9-dir.' + map[d]);
      if (e) e.setAttribute('data-on', on ? '1' : '0');
    }

    function setDirs(s, next) {
      DIRS.forEach(function (d) {
        var on = !!next[d];
        if (!!s.dirs[d] === on) return;
        s.dirs[d] = on;
        dirVis(d, on);
        press(d, on);
      });
      var any = DIRS.some(function (d) { return s.dirs[d]; });
      var dp = s.el;
      if (dp) dp.setAttribute('data-on', any ? '1' : '0');
    }

    /* the thumb's position → the directions it means. The plate is measured at
       94% of its radius so the outer ring still reads as a full push, and the
       octant changes as soon as the thumb crosses a 45° line (6° of slack only
       so a thumb resting exactly on a line does not chatter). */
    function dpadMove(s, cx, cy) {
      var r = (s.r || 1) * 0.94;
      var nx = (cx - s.cx) / r, ny = (cy - s.cy) / r;
      var mag = Math.sqrt(nx * nx + ny * ny);
      if (mag < DEAD) { setDirs(s, {}); s.oct = null; return; }
      var a = Math.atan2(-ny, nx) * 180 / Math.PI;
      if (a < 0) a += 360;
      var oct = Math.round(a / 45) % 8;
      if (s.oct !== null && s.oct !== undefined && s.oct !== oct) {
        var d = Math.abs(((a - s.oct * 45 + 540) % 360) - 180);
        if (d < GROOVE) oct = s.oct;   /* still inside the old groove: keep it */
      }
      if (s.oct === oct && s.once) return;
      s.oct = oct; s.once = true;
      var want = {};
      OCT[oct].forEach(function (d2) { want[d2] = 1; });
      setDirs(s, want);
    }

    function axis(s, cx, cy) {
      var r = s.r || 1, dead = 0.14;
      var x = (cx - s.cx) / r, y = (cy - s.cy) / r;
      var mag = Math.sqrt(x * x + y * y);
      if (mag < dead) { x = 0; y = 0; }
      else {
        if (mag > 1) { x /= mag; y /= mag; mag = 1; }
        var t = (mag - dead) / (1 - dead);
        x = (x / mag) * t; y = (y / mag) * t;
      }
      var k = s.knob;
      if (k) {
        var km = s.km || 0;
        k.style.transform = 'translate(' + (x * km).toFixed(1) + 'px,' + (y * km).toFixed(1) + 'px)';
      }
      if (s.el) s.el.setAttribute('data-on', (x || y) ? '1' : '0');
      if (Math.abs((s.lx || 0) - x) < 0.03 && Math.abs((s.ly || 0) - y) < 0.03) return;
      s.lx = x; s.ly = y;
      try { sink.axis(s.name, +x.toFixed(3), +y.toFixed(3)); } catch (e) {}
    }

    function measure(s) {
      var r = s.el.getBoundingClientRect();
      s.cx = r.left + r.width / 2;
      s.cy = r.top + r.height / 2;
      s.r = r.width / 2;
      if (s.kind === 'stick') {
        s.km = Math.max(0, r.width / 2 - (s.knob ? s.knob.getBoundingClientRect().width / 2 : 0) - 3);
      }
    }

    /* the finger that lands in the apron around a plate still grabs it */
    function near(sel, x, y, apron) {
      var els = root.querySelectorAll(sel);
      for (var i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        if (!r.width) continue;
        var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        var rad = (r.width / 2) * (apron || APRON);
        var dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= rad * rad) return els[i];
      }
      return null;
    }

    function release(s) {
      if (!s) return;
      if (s.kind === 'btn') press(s.name, false);
      else if (s.kind === 'dpad') { setDirs(s, {}); s.oct = null; }
      else if (s.kind === 'stick') {
        s.lx = 0; s.ly = 0;
        if (s.knob) s.knob.style.transform = '';
        if (s.el) s.el.setAttribute('data-on', '0');
        try { sink.axis(s.name, 0, 0); } catch (e) {}
      }
      delete ptr[s.id];
    }

    function down(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (ptr[e.pointerId]) return;
      var t = e.target;
      var menu = t.closest ? t.closest('[data-menu]') : null;
      if (menu) {
        e.preventDefault(); e.stopPropagation();
        if (!touched) { touched = true; if (opt.onFirstTouch) try { opt.onFirstTouch(); } catch (er) {} }
        if (opt.menu) try { opt.menu(); } catch (er) {}
        return;
      }
      var bar = t.closest ? t.closest('[data-btn]') : null;
      if (bar) {
        e.preventDefault(); e.stopPropagation();
        var name = bar.getAttribute('data-btn');
        try { root.setPointerCapture(e.pointerId); } catch (er) {}
        var sb = { id: e.pointerId, kind: 'btn', name: name };
        ptr[e.pointerId] = sb;
        press(name, true);
        return;
      }
      var dp = (t.closest ? t.closest('[data-dpad]') : null) || near('[data-dpad]', e.clientX, e.clientY);
      if (dp) {
        e.preventDefault(); e.stopPropagation();
        try { root.setPointerCapture(e.pointerId); } catch (er) {}
        var sd = { id: e.pointerId, kind: 'dpad', el: dp, dirs: {}, oct: null };
        measure(sd);
        ptr[e.pointerId] = sd;
        dpadMove(sd, e.clientX, e.clientY);
        return;
      }
      var st = (t.closest ? t.closest('[data-stick]') : null) || near('[data-stick]', e.clientX, e.clientY, 1.12);
      if (st) {
        e.preventDefault(); e.stopPropagation();
        try { root.setPointerCapture(e.pointerId); } catch (er) {}
        var ss = { id: e.pointerId, kind: 'stick', name: st.getAttribute('data-stick'), el: st,
                   knob: st.querySelector('.pa9-knob'), lx: 0, ly: 0 };
        measure(ss);
        ptr[e.pointerId] = ss;
        axis(ss, e.clientX, e.clientY);
      }
    }

    function move(e) {
      var s = ptr[e.pointerId];
      if (!s) return;
      e.preventDefault();
      if (s.kind === 'dpad') {
        /* replay every sample of a fast sweep so 236/623/214 keep their corners */
        var evs = null;
        try { if (e.getCoalescedEvents) evs = e.getCoalescedEvents(); } catch (er) { evs = null; }
        var used = 0;
        if (evs && evs.length) {
          for (var i = 0; i < evs.length; i++) {
            var q = evs[i];
            /* some engines hand back samples without coordinates: skip those,
               never let a (0,0) sample yank the thumb to the top-left corner */
            if (!q || (!q.clientX && !q.clientY)) continue;
            dpadMove(s, q.clientX, q.clientY);
            used++;
          }
        }
        if (!used) dpadMove(s, e.clientX, e.clientY);
      }
      else if (s.kind === 'stick') axis(s, e.clientX, e.clientY);
    }

    function up(e) {
      var s = ptr[e.pointerId];
      if (!s) return;
      e.preventDefault();
      release(s);
    }

    root.addEventListener('pointerdown', down, { passive: false });
    root.addEventListener('pointermove', move, { passive: false });
    root.addEventListener('pointerup', up, { passive: false });
    root.addEventListener('pointercancel', up, { passive: false });
    root.addEventListener('lostpointercapture', up, { passive: false });
    root.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    /* a phone may rotate or resize under a held thumb: re-measure so the centre stays right */
    window.addEventListener('resize', function () {
      Object.keys(ptr).forEach(function (id) {
        var s = ptr[id];
        if (s.kind !== 'btn') measure(s);
      });
    });

    return {
      press: press,
      releaseAll: function () { Object.keys(ptr).forEach(function (id) { release(ptr[id]); }); },
      refresh: function () { Object.keys(ptr).forEach(function (id) { if (ptr[id].kind !== 'btn') measure(ptr[id]); }); }
    };
  }

  window.PA_PAD = { mount: mount };
})();
