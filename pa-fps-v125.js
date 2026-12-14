/* PIXEL ARCHIVE v1.25 — the live FPS meter behind the little badge on the glass.

   What it measures: the frames the GAME actually paints. The meter wraps the
   canvas drawing entry points of the window it is armed in —
   WebGLRenderingContext/WebGL2RenderingContext drawArrays · drawElements ·
   drawArraysInstanced · drawElementsInstanced · drawRangeElements · clear, and
   CanvasRenderingContext2D drawImage · putImageData · fillRect · clearRect —
   and then, once per requestAnimationFrame tick, counts that tick as one frame
   when any of those calls happened since the previous tick. EmulatorJS cores
   draw through those calls (RetroArch's Emscripten main loop runs on rAF), so
   the number falls when the core skips frames and stops when it stops drawing.

   If nothing of the kind is ever drawn (an unusual core, or a canvas painted
   some other way), it falls back to the plain requestAnimationFrame rate and
   reports mode 'raf' so the badge can mark the number as approximate.

   Usage (both pages use it):
     var m = PA_FPS.meter(win, function (fps, mode) { ... });   // arm + start
     m.stop();  m.value();  m.mode();

   The separate window matters: 06 PLAY runs the emulator inside its own
   iframe, so the meter is armed inside that frame and posts the number out.
*/
(function () {
  'use strict';

  function wrapAll(proto, names, flag) {
    if (!proto) return;
    names.forEach(function (n) {
      var orig = proto[n];
      if (typeof orig !== 'function' || orig.__paFps) return;
      var f = function () { flag.hit = true; return orig.apply(this, arguments); };
      f.__paFps = 1;
      try { proto[n] = f; } catch (e) {}
    });
  }

  function patch(win) {
    var st = win.__paFpsPaint;
    if (st) return st;
    st = win.__paFpsPaint = { hit: false };
    var W = win.WebGLRenderingContext, W2 = win.WebGL2RenderingContext;
    var draw = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced',
                'drawRangeElements', 'clear'];
    if (W) wrapAll(W.prototype, draw, st);
    if (W2) wrapAll(W2.prototype, draw, st);
    if (win.CanvasRenderingContext2D) {
      wrapAll(win.CanvasRenderingContext2D.prototype,
        ['drawImage', 'putImageData', 'fillRect', 'clearRect'], st);
    }
    return st;
  }

  /* one meter per window: two would double the rAF load for the same number */
  function meter(win, onTick) {
    win = win || window;
    var paint = patch(win);
    var old = win.__paFpsMeter;
    if (old && old.stop) old.stop();
    var S = { frames: 0, raf: 0, last: 0, fps: 0, mode: 'canvas', run: true, handle: 0, on: 1, low: 0 };

    function tick(ts) {
      if (!S.run) return;
      if (!S.last) { S.last = ts; paint.hit = false; S.handle = win.requestAnimationFrame(tick); return; }
      S.raf += 1;
      if (paint.hit) { S.frames += 1; paint.hit = false; }
      var dt = ts - S.last;
      if (dt >= 500) {
        var drawing = S.frames > 0;
        S.mode = drawing ? 'canvas' : 'raf';
        var n = drawing ? S.frames : S.raf;
        S.fps = Math.round(n * 1000 / dt);
        S.low = S.fps < 45 ? 1 : 0;
        S.frames = 0; S.raf = 0; S.last = ts;
        if (onTick) { try { onTick(S.fps, S.mode, S.low); } catch (e) {} }
      }
      S.handle = win.requestAnimationFrame(tick);
    }
    S.handle = win.requestAnimationFrame(tick);

    var api = {
      stop: function () {
        S.run = false;
        try { win.cancelAnimationFrame(S.handle); } catch (e) {}
        if (win.__paFpsMeter === api) win.__paFpsMeter = null;
      },
      value: function () { return S.fps; },
      mode: function () { return S.mode; },
      low: function () { return S.low; }
    };
    win.__paFpsMeter = api;
    return api;
  }

  window.PA_FPS = { meter: meter, patch: patch };
})();
