/* ==========================================================================
   AETHER — app.js
   --------------------------------------------------------------------------
   Everything that is behaviour rather than choreography: the loading screen,
   smooth scrolling, navigation, the menu, lazy media, the cursor, and the
   shared helpers that animations.js builds its timelines on top of.

   Loads before animations.js (both `defer`, so order is guaranteed) and
   publishes a small namespace on `window.AETHER`.
   ========================================================================== */

(function () {
  'use strict';

  var root = document.documentElement;
  var hasGSAP = typeof window.gsap !== 'undefined';

  /* ----------------------------------------------------------------------
     Environment
     ---------------------------------------------------------------------- */

  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var coarseQuery = window.matchMedia('(hover: none), (pointer: coarse)');

  var AETHER = window.AETHER = {
    /** True when the visitor has asked for reduced motion, or GSAP is absent. */
    reduced: motionQuery.matches || !hasGSAP,
    /** True on touch/coarse-pointer devices — used to shed expensive effects. */
    coarse: coarseQuery.matches,
    /** Lenis instance, or null when smooth scrolling is disabled. */
    lenis: null,
    /** True once the loading screen has handed the viewport over. */
    ready: !!window.__aetherRevealed,
    _readyQueue: [],

    /** Run `fn` when the site is revealed (immediately if that already happened). */
    onReady: function (fn) {
      if (this.ready) fn();
      else this._readyQueue.push(fn);
    },

    /** Scroll to an element or offset, through Lenis when it is running. */
    scrollTo: function (target, offset) {
      offset = offset || 0;
      if (this.lenis) {
        this.lenis.scrollTo(target, { offset: offset, duration: 1.4 });
        return;
      }
      var el = typeof target === 'string' ? document.querySelector(target) : target;
      if (!el) return;
      var top = el.getBoundingClientRect().top + window.pageYOffset + offset;
      window.scrollTo({ top: top, behavior: this.reduced ? 'auto' : 'smooth' });
    },

    /**
     * Tween a numeric element from 0 to its `data-count` value.
     * Honours `data-decimals` and leaves the final value in the DOM.
     */
    countTo: function (el) {
      var end = parseFloat(el.getAttribute('data-count'));
      var decimals = parseInt(el.getAttribute('data-decimals') || '0', 10);
      if (isNaN(end)) return;

      var format = function (v) {
        return decimals > 0
          ? v.toFixed(decimals)
          : Math.round(v).toLocaleString('en-US');
      };

      if (this.reduced || !hasGSAP) { el.textContent = format(end); return; }

      var proxy = { v: 0 };
      window.gsap.to(proxy, {
        v: end,
        duration: 2.1,
        ease: 'power2.out',
        onUpdate: function () { el.textContent = format(proxy.v); },
        onComplete: function () { el.textContent = format(end); },
      });
    },
  };

  /**
   * The loading screen lives in an inline script in index.html so it can run
   * without waiting for this file or GSAP. It signals the handover by setting
   * `window.__aetherRevealed` and dispatching `aether:ready`. Either may have
   * happened before this bundle finished parsing, so check the flag as well as
   * subscribing to the event.
   */
  function markReady() {
    if (AETHER.ready) return;
    AETHER.ready = true;
    AETHER._readyQueue.forEach(function (fn) { fn(); });
    AETHER._readyQueue.length = 0;
  }
  document.addEventListener('aether:ready', markReady);

  /* ----------------------------------------------------------------------
     Smooth scrolling (Lenis)
     ---------------------------------------------------------------------- */

  function initSmoothScroll() {
    if (AETHER.reduced || typeof window.Lenis === 'undefined') return;

    var lenis = new window.Lenis({
      duration: 1.15,
      // Exponential ease-out: fast pickup, long quiet settle.
      easing: function (t) { return Math.min(1, 1.001 - Math.pow(2, -10 * t)); },
      smoothWheel: true,
      touchMultiplier: 1.7,
    });
    AETHER.lenis = lenis;

    if (window.ScrollTrigger) {
      lenis.on('scroll', window.ScrollTrigger.update);
      window.gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
      window.gsap.ticker.lagSmoothing(0);
    } else {
      var raf = function (time) { lenis.raf(time); requestAnimationFrame(raf); };
      requestAnimationFrame(raf);
    }
  }

  /* ----------------------------------------------------------------------
     1. Navigation
     ---------------------------------------------------------------------- */

  function initNav() {
    var nav = document.getElementById('nav');
    var progress = document.getElementById('navProgress');
    if (!nav) return;

    var lastY = window.pageYOffset;
    var ticking = false;

    function update() {
      var y = window.pageYOffset;
      var max = document.documentElement.scrollHeight - window.innerHeight;

      nav.classList.toggle('is-stuck', y > 40);

      // Hide on the way down, reveal on the way up — but never over the hero,
      // and never while the menu is open.
      var menuOpen = document.getElementById('menu').classList.contains('is-open');
      var hide = !menuOpen && y > window.innerHeight * 0.6 && y > lastY + 4;
      if (y < lastY - 4 || y < 200) hide = false;
      nav.classList.toggle('is-hidden', hide);

      if (progress) {
        progress.style.transform = 'scaleX(' + (max > 0 ? Math.min(y / max, 1) : 0) + ')';
      }

      lastY = y;
      ticking = false;
    }

    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });

    update();
  }

  /* ----------------------------------------------------------------------
     3. Full-screen menu
     ---------------------------------------------------------------------- */

  function initMenu() {
    var toggle = document.getElementById('navToggle');
    var menu = document.getElementById('menu');
    if (!toggle || !menu) return;

    var links = Array.prototype.slice.call(menu.querySelectorAll('a'));
    var lastFocused = null;

    function setOpen(open) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      menu.classList.toggle('is-open', open);
      if (open) menu.removeAttribute('inert');
      else menu.setAttribute('inert', '');

      if (AETHER.lenis) { open ? AETHER.lenis.stop() : AETHER.lenis.start(); }
      document.body.style.overflow = open ? 'hidden' : '';

      // Stagger the links in; CSS holds the closed state so this is additive.
      if (window.gsap && !AETHER.reduced) {
        window.gsap.killTweensOf(links);
        if (open) {
          window.gsap.fromTo(links,
            { opacity: 0, y: 28 },
            { opacity: 1, y: 0, duration: 0.7, ease: 'power3.out', stagger: 0.055, delay: 0.18 });
        } else {
          window.gsap.set(links, { clearProps: 'opacity,transform' });
        }
      }

      if (open) { lastFocused = document.activeElement; links[0].focus(); }
      else if (lastFocused) { lastFocused.focus(); }
    }

    toggle.addEventListener('click', function () {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });

    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) setOpen(false);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !menu.classList.contains('is-open')) return;
      setOpen(false);
    });

    // Focus trap: Tab cycles inside the open menu, plus the toggle itself.
    menu.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var focusables = links.concat([toggle]);
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* ----------------------------------------------------------------------
     4. Anchor scrolling + scroll spy
     ---------------------------------------------------------------------- */

  function initAnchors() {
    document.addEventListener('click', function (e) {
      var link = e.target.closest('a[href^="#"]');
      if (!link) return;

      var id = link.getAttribute('href');
      if (id === '#' || id.length < 2) return;
      var target = document.querySelector(id);
      if (!target) return;

      e.preventDefault();
      // Offset by the nav bar so headings never hide behind it.
      AETHER.scrollTo(target, -Math.round(parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 72));

      if (history.replaceState) history.replaceState(null, '', id);
    });

    // Scroll spy — cheap, and IntersectionObserver keeps it off the main thread.
    var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav__links a'));
    if (!navLinks.length || !('IntersectionObserver' in window)) return;

    var sections = navLinks
      .map(function (a) { return document.querySelector(a.getAttribute('href')); })
      .filter(Boolean);

    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        navLinks.forEach(function (a) {
          a.classList.toggle('is-current', a.getAttribute('href') === '#' + entry.target.id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });

    sections.forEach(function (s) { spy.observe(s); });
  }

  /* ----------------------------------------------------------------------
     5. Lazy video
     ---------------------------------------------------------------------- */

  /**
   * Picks the portrait cut on narrow viewports, falling back to the landscape
   * master when a section has no mobile version. Read once per load rather
   * than per resize: swapping a playing video's source mid-session costs a
   * re-buffer and a visible flash for no benefit.
   */
  var wantsPortrait = window.matchMedia('(max-width: 860px)').matches;

  AETHER.videoSource = function (video) {
    return (wantsPortrait && video.dataset.srcMobile) || video.dataset.src;
  };

  /**
   * Attaches the source only when the element approaches the viewport, then
   * plays/pauses with visibility so an off-screen clip never burns a decode
   * budget. Falls back to the poster image if playback is refused.
   */
  function initLazyVideo() {
    var videos = Array.prototype.slice.call(document.querySelectorAll('video[data-src]'));
    if (!videos.length) return;

    /** Run `fn(el)` once per element, when it first comes within 200px of view. */
    function observe(els, fn) {
      if (!('IntersectionObserver' in window)) { els.forEach(fn); return; }
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          fn(entry.target);
          io.unobserve(entry.target);
        });
      }, { rootMargin: '200px 0px' });
      els.forEach(function (el) { io.observe(el); });
    }

    // `<video poster>` has no lazy equivalent — the browser fetches it during
    // the initial parse, so five below-the-fold posters were arriving as ~150 kB
    // of competition for the stylesheet. They carry `data-poster` instead and
    // are attached alongside the source, when the section is actually near.
    function attachPoster(video) {
      if (video.dataset.poster) {
        video.poster = video.dataset.poster;
        delete video.dataset.poster;
      }
    }

    // Reduced motion: a poster is attached but no source ever is, so every
    // section renders a still. That is the static-image fallback — not a
    // paused video, which would still cost the download and the decode.
    if (AETHER.reduced) {
      videos.forEach(function (v) { v.removeAttribute('autoplay'); });
      observe(videos, attachPoster);
      return;
    }

    function load(video) {
      if (video.dataset.loaded) return Promise.resolve();
      attachPoster(video);
      video.dataset.loaded = '1';
      video.src = AETHER.videoSource(video);
      video.load();
      return Promise.resolve();
    }

    function play(video) {
      var attempt = video.play();
      if (attempt && attempt.catch) {
        attempt.catch(function () {
          // Autoplay blocked — the poster stands in, and the film's own
          // toggle button reflects the paused state.
          video.dataset.blocked = '1';
          var toggle = document.getElementById('filmToggle');
          if (toggle && video.id === 'filmVideo') toggle.setAttribute('aria-pressed', 'false');
        });
      }
    }

    if (!('IntersectionObserver' in window)) {
      videos.forEach(function (v) { load(v).then(function () { play(v); }); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var video = entry.target;
        if (entry.isIntersecting) {
          load(video).then(function () {
            if (!video.dataset.userPaused) play(video);
          });
        } else if (!video.paused) {
          video.pause();
        }
      });
    }, { rootMargin: '200px 0px' });

    videos.forEach(function (v) { io.observe(v); });

    // Never keep decoding while the tab is in the background.
    document.addEventListener('visibilitychange', function () {
      videos.forEach(function (v) {
        if (document.hidden) v.pause();
        else if (!v.dataset.userPaused && v.dataset.loaded && isInView(v)) play(v);
      });
    });

    function isInView(el) {
      var r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    }
  }

  /* ----------------------------------------------------------------------
     6. Film play / pause control
     ---------------------------------------------------------------------- */

  function initFilmToggle() {
    var video = document.getElementById('filmVideo');
    var toggle = document.getElementById('filmToggle');
    if (!video || !toggle) return;

    function sync() {
      var playing = !video.paused;
      toggle.setAttribute('aria-pressed', String(playing));
      toggle.setAttribute('aria-label', playing ? 'Pause film' : 'Play film');
    }

    toggle.addEventListener('click', function () {
      if (video.paused) {
        delete video.dataset.userPaused;
        // Also the reduced-motion path: nothing autoplays there, but an
        // explicit press is an explicit request, so honour it.
        if (!video.dataset.loaded) {
          video.dataset.loaded = '1';
          video.src = AETHER.videoSource(video);
        }
        video.play().then(sync).catch(sync);
      } else {
        video.dataset.userPaused = '1';
        video.pause();
        sync();
      }
    });

    video.addEventListener('play', sync);
    video.addEventListener('pause', sync);
    sync();
  }

  /* ----------------------------------------------------------------------
     7. Custom cursor
     ---------------------------------------------------------------------- */

  function initCursor() {
    var cursor = document.getElementById('cursor');
    if (!cursor || AETHER.coarse || AETHER.reduced) { if (cursor) cursor.remove(); return; }

    var dot = cursor.querySelector('.cursor__dot');
    var ring = cursor.querySelector('.cursor__ring');
    var target = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    var eased = { x: target.x, y: target.y };
    var running = false;

    function frame() {
      // The dot tracks exactly; the ring trails on an exponential ease.
      eased.x += (target.x - eased.x) * 0.16;
      eased.y += (target.y - eased.y) * 0.16;
      dot.style.transform = 'translate(-50%, -50%) translate3d(' + target.x + 'px,' + target.y + 'px,0)';
      ring.style.transform = 'translate(-50%, -50%) translate3d(' + eased.x + 'px,' + eased.y + 'px,0)';
      if (running) requestAnimationFrame(frame);
    }

    window.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      target.x = e.clientX;
      target.y = e.clientY;
      if (!running) { running = true; cursor.classList.add('is-live'); requestAnimationFrame(frame); }
    }, { passive: true });

    document.addEventListener('pointerover', function (e) {
      if (!e.target.closest) return;
      cursor.classList.toggle('is-hot', !!e.target.closest('a, button, .card, .quote'));
    }, { passive: true });

    root.addEventListener('pointerleave', function () { cursor.classList.remove('is-live'); });
    window.addEventListener('blur', function () { cursor.classList.remove('is-live'); });
  }

  /* ----------------------------------------------------------------------
     Boot
     ---------------------------------------------------------------------- */

  function boot() {
    initSmoothScroll();
    initNav();
    initMenu();
    initAnchors();
    initLazyVideo();
    initFilmToggle();
    initCursor();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
