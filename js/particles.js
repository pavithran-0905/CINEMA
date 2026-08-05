/* ==========================================================================
   AETHER — particles.js
   --------------------------------------------------------------------------
   The interactive layer over the hero video: a drifting field of emitter
   points that scatters away from the pointer and links to it.

   Written by hand rather than pulled from tsParticles/particles.js because
   the page has a hard "interactive under 3s on 4G" budget, and this is ~4 kB
   against their ~120 kB. It also keeps the site free of CDN dependencies.

   Everything expensive is done once:
     • the glow is a pre-rendered sprite, blitted with drawImage — building a
       radial gradient per particle per frame is what makes naive canvas
       particle fields stutter;
     • the field sleeps whenever the hero is off-screen or the tab is hidden;
     • density is derived from viewport area and hard-capped.
   ========================================================================== */

(function () {
  'use strict';

  var AETHER = window.AETHER || {};
  var canvas = document.getElementById('heroParticles');
  if (!canvas) return;

  // Reduced motion gets no drifting field at all — the hero still has its
  // poster and its headline, which is the whole message.
  if (AETHER.reduced) { canvas.remove(); return; }

  var ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) { canvas.remove(); return; }

  /* ---------------------------------------------------------------- *
   * Tunables
   * ---------------------------------------------------------------- */

  var ACCENT = [255, 178, 92];
  var DENSITY = 15000;      // one particle per N css pixels of viewport
  var MAX_PARTICLES = 110;
  var MIN_PARTICLES = 34;
  var LINK_DIST = 132;      // particle-to-particle link range, css px
  var POINTER_DIST = 190;   // pointer influence + link range, css px
  var PUSH = 46;            // how hard the pointer scatters the field

  // Touch devices get a sparser, shorter-linked field: the link pass is the
  // O(n²) part, and there is no cursor to justify the density.
  if (AETHER.coarse) {
    DENSITY = 26000;
    MAX_PARTICLES = 52;
    LINK_DIST = 104;
  }

  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var w = 0, h = 0;
  var particles = [];
  var glow = null;
  var running = false;
  var visible = true;
  var rafId = 0;

  var pointer = { x: -9999, y: -9999, active: false };

  /* ---------------------------------------------------------------- *
   * Setup
   * ---------------------------------------------------------------- */

  /** Pre-render the particle glow once, at the largest size we ever draw. */
  function buildGlow() {
    var size = 64;
    var off = document.createElement('canvas');
    off.width = off.height = size;
    var g = off.getContext('2d');
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.00, 'rgba(255,236,208,0.95)');
    grad.addColorStop(0.18, 'rgba(' + ACCENT.join(',') + ',0.55)');
    grad.addColorStop(0.55, 'rgba(' + ACCENT.join(',') + ',0.10)');
    grad.addColorStop(1.00, 'rgba(' + ACCENT.join(',') + ',0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return off;
  }

  function seed() {
    var target = Math.round((w * h) / DENSITY);
    var count = Math.max(MIN_PARTICLES, Math.min(MAX_PARTICLES, target));

    particles.length = 0;
    for (var i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        // Slow, mostly-lateral drift so the field reads as suspended dust.
        vx: (Math.random() - 0.5) * 0.16,
        vy: (Math.random() - 0.5) * 0.11,
        // Offset from the drift position, decayed each frame. Keeps the
        // pointer push springy instead of permanently displacing the field.
        ox: 0,
        oy: 0,
        r: 0.9 + Math.random() * 1.9,
        a: 0.30 + Math.random() * 0.55,
      });
    }
  }

  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
  }

  /* ---------------------------------------------------------------- *
   * Frame
   * ---------------------------------------------------------------- */

  function frame() {
    rafId = 0;
    if (!running) return;

    ctx.clearRect(0, 0, w, h);

    var i, j, p, q, dx, dy, d2, d, t;
    var pr2 = POINTER_DIST * POINTER_DIST;
    var lr2 = LINK_DIST * LINK_DIST;

    // --- integrate -------------------------------------------------
    for (i = 0; i < particles.length; i++) {
      p = particles[i];
      p.x += p.vx;
      p.y += p.vy;

      // Wrap rather than bounce; a bounce reads as an edge, a wrap reads as
      // a field that continues past the frame.
      if (p.x < -20) p.x = w + 20; else if (p.x > w + 20) p.x = -20;
      if (p.y < -20) p.y = h + 20; else if (p.y > h + 20) p.y = -20;

      if (pointer.active) {
        dx = p.x + p.ox - pointer.x;
        dy = p.y + p.oy - pointer.y;
        d2 = dx * dx + dy * dy;
        if (d2 < pr2 && d2 > 0.01) {
          d = Math.sqrt(d2);
          t = (1 - d / POINTER_DIST);
          // Squared falloff: a firm shove up close, nothing at the edge.
          p.ox += (dx / d) * t * t * PUSH * 0.06;
          p.oy += (dy / d) * t * t * PUSH * 0.06;
        }
      }

      // Spring the displacement back toward zero.
      p.ox *= 0.94;
      p.oy *= 0.94;
      p.px = p.x + p.ox;
      p.py = p.y + p.oy;
    }

    // --- links between particles -----------------------------------
    ctx.lineWidth = 1;
    for (i = 0; i < particles.length; i++) {
      p = particles[i];
      for (j = i + 1; j < particles.length; j++) {
        q = particles[j];
        dx = p.px - q.px;
        dy = p.py - q.py;
        d2 = dx * dx + dy * dy;
        if (d2 > lr2) continue;
        t = 1 - Math.sqrt(d2) / LINK_DIST;
        ctx.strokeStyle = 'rgba(214,222,240,' + (t * 0.13).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(q.px, q.py);
        ctx.stroke();
      }
    }

    // --- links to the pointer --------------------------------------
    if (pointer.active) {
      for (i = 0; i < particles.length; i++) {
        p = particles[i];
        dx = p.px - pointer.x;
        dy = p.py - pointer.y;
        d2 = dx * dx + dy * dy;
        if (d2 > pr2) continue;
        t = 1 - Math.sqrt(d2) / POINTER_DIST;
        ctx.strokeStyle = 'rgba(' + ACCENT.join(',') + ',' + (t * 0.34).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(pointer.x, pointer.y);
        ctx.stroke();
      }
    }

    // --- the particles themselves ----------------------------------
    for (i = 0; i < particles.length; i++) {
      p = particles[i];
      var size = p.r * 11;
      ctx.globalAlpha = p.a;
      ctx.drawImage(glow, p.px - size / 2, p.py - size / 2, size, size);
    }
    ctx.globalAlpha = 1;

    rafId = requestAnimationFrame(frame);
  }

  function start() {
    if (running || !visible) return;
    running = true;
    if (!rafId) rafId = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  /* ---------------------------------------------------------------- *
   * Wiring
   * ---------------------------------------------------------------- */

  glow = buildGlow();
  resize();

  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 180);
  }, { passive: true });

  // Pointer tracking is mouse-only. On touch the field still drifts, but
  // chasing taps around would just look like a glitch.
  if (!AETHER.coarse) {
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
    }, { passive: true });

    document.documentElement.addEventListener('pointerleave', function () {
      pointer.active = false;
    });
  }

  // Sleep whenever the hero is scrolled away or the tab is backgrounded.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      visible ? start() : stop();
    }, { threshold: 0 }).observe(canvas);
  } else {
    start();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else if (visible) start();
  });

  start();
})();
