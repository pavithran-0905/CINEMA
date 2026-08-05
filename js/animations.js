/* ==========================================================================
   AETHER — animations.js
   --------------------------------------------------------------------------
   Every section owns exactly one entry point below, and every entry point
   builds its own GSAP timeline. Nothing here touches behaviour — that lives
   in app.js — and nothing here is required for the page to be readable.

   Conventions
   -----------
   • Only `transform`, `opacity` and `clip-path` are animated. They are the
     properties the compositor can handle without a layout pass.
   • Scrubbed timelines use `ease: 'none'`; entrance timelines use eased
     curves. Mixing the two makes scrubbing feel rubbery.
   • Anything that reveals content is additive: the markup ships visible, and
     GSAP's `from()` supplies the hidden start state. If this file never runs,
     the page still reads correctly.
   ========================================================================== */

(function () {
  'use strict';

  var AETHER = window.AETHER || {};
  var gsap = window.gsap;
  var ScrollTrigger = window.ScrollTrigger;

  if (!gsap || !ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);

  var reduced = AETHER.reduced;
  var q = function (sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  };

  /* ======================================================================
     Shared helpers
     ====================================================================== */

  /**
   * Split a heading into lines and words for staggered reveals.
   * The full string is pinned to `aria-label` first so assistive tech reads
   * the sentence, not a pile of fragments.
   */
  function splitWords(el) {
    if (!window.SplitType || !el) return null;
    if (!el.getAttribute('aria-label')) {
      el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    }
    var instance = new window.SplitType(el, {
      types: 'lines,words',
      lineClass: 'sp-line',
      wordClass: 'sp-word',
    });
    return instance.words;
  }

  /** Standard mask reveal for `.line > .line__in` headline scaffolding. */
  function revealLines(scope, trigger, delay) {
    var lines = q('.line__in', scope);
    if (!lines.length) return null;
    return gsap.from(lines, {
      yPercent: 116,
      duration: 1.15,
      ease: 'power4.out',
      stagger: 0.09,
      delay: delay || 0,
      scrollTrigger: trigger ? {
        trigger: trigger,
        start: 'top 78%',
        once: true,
      } : undefined,
    });
  }

  /* ======================================================================
     1. Hero — a single sequential timeline, held until the loader lifts
     ====================================================================== */

  /**
   * Entrance only — a plain timeline with no ScrollTrigger, so it costs
   * nothing to arm. The scroll-linked half lives in `heroScroll()` and is
   * built later with everything else: creating a ScrollTrigger forces a
   * measurement of the whole 17,000px document, which is not something to do
   * while the visitor is waiting for the first paint.
   */
  function heroTimeline() {
    var hero = document.querySelector('.hero');
    if (!hero) return;

    AETHER.onReady(function () {
      var tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      tl.from('.hero .eyebrow', { opacity: 0, y: 18, duration: 0.8 }, 0)
        .from(q('.hero__title .line__in'), {
          yPercent: 118, duration: 1.35, ease: 'power4.out', stagger: 0.11,
        }, 0.12)
        .from('.hero__lede', { opacity: 0, y: 26, duration: 1.0 }, 0.75)
        .from(q('.hero__cta .btn'), {
          opacity: 0, y: 22, duration: 0.85, stagger: 0.09,
        }, 0.92)
        .from(q('.hero__spec > div'), {
          opacity: 0, y: 20, duration: 0.85, stagger: 0.08,
        }, 1.05)
        .from('.hero__spec', { scaleX: 0, transformOrigin: '0 50%', duration: 1.1 }, 1.0)
        .from('.scroll-cue', { opacity: 0, duration: 0.9 }, 1.35)
        .from('.nav__inner', { opacity: 0, y: -14, duration: 0.9 }, 0.35);
    });
  }

  /* --- Hero parallax + exit, deferred with the below-the-fold work ------ */

  function heroScroll() {
    var hero = document.querySelector('.hero');
    if (!hero || reduced) return;

    var video = document.getElementById('heroVideo');
    gsap.timeline({
      scrollTrigger: {
        trigger: hero,
        start: 'top top',
        end: 'bottom top',
        scrub: true,
      },
    })
      .to('.hero__content', {
        y: -90, opacity: 0, filter: 'blur(9px)', ease: 'none',
      }, 0)
      .to('.scroll-cue', { opacity: 0, ease: 'none', duration: 0.3 }, 0);

    if (video) {
      gsap.to(video, {
        yPercent: 12,
        scale: 1.16,
        ease: 'none',
        scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true },
      });
    }
  }

  /* ======================================================================
     2. Generic section furniture — headlines and `.js-fade` elements
     ====================================================================== */

  function sectionFurniture() {
    // Headline mask reveals, one trigger per section head.
    q('.section-title').forEach(function (title) {
      revealLines(title, title.closest('.section-head') || title);
    });

    // Everything tagged `.js-fade` outside the hero, batched so a long page
    // creates a handful of triggers instead of dozens.
    var fades = q('.js-fade').filter(function (el) { return !el.closest('.hero'); });
    if (!fades.length) return;

    ScrollTrigger.batch(fades, {
      start: 'top 88%',
      once: true,
      onEnter: function (batch) {
        gsap.from(batch, {
          opacity: 0, y: 28, duration: 1.0, ease: 'power3.out', stagger: 0.08,
        });
      },
    });
  }

  /* ======================================================================
     3. Brand story — pinned by CSS sticky, chaptered by ScrollTrigger
     ====================================================================== */

  function storyTimeline() {
    var story = document.querySelector('.story');
    if (!story) return;

    var chapters = q('.story__chapter', story);
    var plates = q('.story__plate', story);
    var ticks = q('.story__ticks li', story);
    var railFill = document.getElementById('storyProgress');
    if (!chapters.length) return;

    // Pre-split every chapter heading once, so switching is a pure transform.
    var headWords = chapters.map(function (ch) {
      return splitWords(ch.querySelector('.story__head'));
    });

    if (reduced) {
      chapters.forEach(function (c) { c.classList.add('is-active'); });
      return;
    }

    // Slow drift on the pinned background, so a section that holds the
    // viewport for three screens of scrolling never sits completely still.
    var bg = story.querySelector('.section-bg__video');
    if (bg) {
      gsap.fromTo(bg,
        { scale: 1.14, yPercent: -3 },
        {
          scale: 1.0, yPercent: 3, ease: 'none',
          scrollTrigger: { trigger: story, start: 'top top', end: 'bottom bottom', scrub: true },
        });
    }

    var current = -1;

    function show(index) {
      if (index === current) return;
      var previous = current;
      current = index;

      ticks.forEach(function (t, i) { t.classList.toggle('is-active', i === index); });

      // --- Copy ---------------------------------------------------------
      if (previous > -1) {
        gsap.to(chapters[previous], {
          opacity: 0, y: -26, duration: 0.45, ease: 'power2.in',
          onComplete: function () { chapters[previous].classList.remove('is-active'); },
        });
      }

      var incoming = chapters[index];
      incoming.classList.add('is-active');

      var tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.fromTo(incoming, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.7 }, 0)
        .from(incoming.querySelector('.story__num'), { opacity: 0, x: -14, duration: 0.55 }, 0.05);

      if (headWords[index] && headWords[index].length) {
        tl.from(headWords[index], {
          yPercent: 105, opacity: 0, duration: 0.75, stagger: 0.035,
        }, 0.1);
      }
      tl.from(incoming.querySelector('.story__body'), { opacity: 0, y: 18, duration: 0.7 }, 0.22);

      // --- Plate --------------------------------------------------------
      if (!plates.length) return;
      plates.forEach(function (p, i) {
        if (i === index) return;
        gsap.to(p, {
          opacity: 0, duration: 0.5, ease: 'power2.inOut',
          onComplete: function () { p.classList.remove('is-active'); },
        });
      });

      var plate = plates[index];
      plate.classList.add('is-active');
      gsap.timeline()
        .fromTo(plate,
          { opacity: 1, clipPath: 'inset(0% 0% 100% 0%)' },
          { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.0, ease: 'power3.inOut' }, 0)
        .fromTo(plate.querySelector('img'),
          { scale: 1.22 },
          { scale: 1, duration: 1.4, ease: 'power3.out' }, 0);
    }

    ScrollTrigger.create({
      trigger: story,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: function (self) {
        if (railFill) railFill.style.transform = 'scaleY(' + self.progress + ')';
        // Three equal chapters across the pinned scroll distance.
        show(Math.min(chapters.length - 1, Math.floor(self.progress * chapters.length)));
      },
      onRefresh: function (self) {
        show(Math.min(chapters.length - 1, Math.floor(self.progress * chapters.length)));
      },
    });

    show(0);
  }

  /* ======================================================================
     4. Feature showcase — clip reveal, image scale, copy stagger, parallax
     ====================================================================== */

  function featureTimelines() {
    q('[data-feature]').forEach(function (feature) {
      var frame = feature.querySelector('.feature__frame');
      var image = feature.querySelector('.feature__frame img');
      var copy = [
        feature.querySelector('.feature__icon'),
        feature.querySelector('.feature__title'),
        feature.querySelector('.feature__body'),
      ].filter(Boolean).concat(q('.feature__specs li', feature));

      var tl = gsap.timeline({
        defaults: { ease: 'power3.out' },
        scrollTrigger: { trigger: feature, start: 'top 74%', once: true },
      });

      // The plate wipes open from the side the layout puts it on.
      var flipped = feature.classList.contains('feature--flip');
      tl.from(frame, {
        clipPath: flipped ? 'inset(0% 0% 0% 100%)' : 'inset(0% 100% 0% 0%)',
        duration: 1.25,
        ease: 'power4.inOut',
      }, 0)
        .from(image, { scale: 1.3, duration: 1.6, ease: 'power3.out' }, 0)
        .from(feature.querySelector('.feature__index'), {
          opacity: 0, y: 24, duration: 0.9,
        }, 0.25)
        .from(copy, { opacity: 0, y: 30, duration: 0.9, stagger: 0.07 }, 0.3);

      if (reduced || !image) return;

      // Slow counter-drift keeps the plates alive as they pass the viewport.
      gsap.fromTo(image,
        { yPercent: -6 },
        {
          yPercent: 6,
          ease: 'none',
          scrollTrigger: { trigger: feature, start: 'top bottom', end: 'bottom top', scrub: true },
        });
    });
  }

  /* ======================================================================
     5. Product experience — stacked sticky panels
     ====================================================================== */

  function experienceTimelines() {
    var panels = q('[data-xp]');
    if (!panels.length || reduced) return;

    panels.forEach(function (panel, i) {
      var media = panel.querySelector('[data-xp-media]');
      var copy = panel.querySelector('.xp__copy');
      var isLast = i === panels.length - 1;

      // A sticky panel's natural box spans one viewport, so `top bottom` to
      // `bottom top` is exactly the window in which it is on screen. Within
      // that window, progress 0.5 is the moment the panel fully covers the
      // viewport: before it, the panel is sliding up over its predecessor;
      // after it, the next panel is sliding up over this one.
      var st = { trigger: panel, start: 'top bottom', end: 'bottom top', scrub: true };

      if (media) {
        gsap.fromTo(media,
          { scale: 1.24, yPercent: -7 },
          { scale: 1.0, yPercent: 7, ease: 'none', scrollTrigger: st });
      }

      if (!copy) return;

      // Timing is derived from where the incoming panel's edge is:
      //   p < 0.5   this panel is sliding up; its copy crosses the lower
      //             third of the viewport somewhere around p = 0.26–0.48.
      //   p > 0.5   the next panel is climbing over it. Its top edge reaches
      //             the copy at roughly p = 0.69, so the copy has to be gone
      //             by then or the headline is sliced through the middle.
      // The last panel is never covered — it simply scrolls away with the
      // section — so it holds on considerably longer.
      var exitAt = isLast ? 0.70 : 0.54;
      var exitFor = isLast ? 0.14 : 0.12;

      var tl = gsap.timeline({ scrollTrigger: st });
      // An empty tween fixes the timeline's length at 1, so the positions
      // below read directly as fractions of the scroll window.
      tl.to({}, { duration: 1 }, 0)
        .fromTo(copy,
          { opacity: 0, y: 70, scale: 0.97 },
          { opacity: 1, y: 0, scale: 1, ease: 'power2.out', duration: 0.20 }, 0.26)
        .to(copy,
          { opacity: 0, y: -46, scale: 0.985, ease: 'power2.in', duration: exitFor }, exitAt);
    });

    // --- decode budget -------------------------------------------------
    // The panels are stacked stickies, so all three are technically in the
    // viewport at once and a plain IntersectionObserver would keep all three
    // decoding. Mobile Safari caps concurrent hardware decodes, so only the
    // panel in view and the one sliding in behind it are allowed to run.
    var xp = panels[0].closest('.xp') || panels[0].parentNode;
    var clips = panels.map(function (p) { return p.querySelector('video'); });

    var lastActive = -1;
    function budget(active) {
      if (active === lastActive) return;
      lastActive = active;
      clips.forEach(function (video, i) {
        if (!video || !video.dataset.loaded) return;
        var wanted = i === active || i === active + 1;
        if (wanted && video.paused) { var a = video.play(); if (a && a.catch) a.catch(function () {}); }
        else if (!wanted && !video.paused) video.pause();
      });
    }

    ScrollTrigger.create({
      trigger: xp,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: function (self) {
        budget(Math.min(panels.length - 1, Math.floor(self.progress * panels.length)));
      },
      onLeave: function () { budget(-1); },
      onLeaveBack: function () { budget(-1); },
    });

    // Per-panel headline reveal, fired once as each panel first arrives.
    q('[data-xp-line]').forEach(function (line) {
      var words = splitWords(line);
      if (!words) return;
      gsap.from(words, {
        yPercent: 108,
        opacity: 0,
        duration: 1.0,
        ease: 'power4.out',
        stagger: 0.035,
        scrollTrigger: { trigger: line.closest('[data-xp]'), start: 'top 55%', once: true },
      });
    });
  }

  /* ======================================================================
     6. Horizontal gallery — pinned, scrubbed on the x axis
     ====================================================================== */

  function galleryTimeline() {
    var gallery = document.querySelector('.gallery');
    var track = document.getElementById('galleryTrack');
    if (!gallery || !track || reduced) return;

    // Recomputed on every refresh so resizing never strands the track.
    var distance = function () {
      return Math.max(0, track.scrollWidth - window.innerWidth);
    };

    gsap.to(track, {
      x: function () { return -distance(); },
      ease: 'none',
      scrollTrigger: {
        trigger: gallery,
        start: 'top top',
        end: function () { return '+=' + distance(); },
        pin: true,
        scrub: 0.6,
        anticipatePin: 1,
        invalidateOnRefresh: true,
      },
    });

    // Cards enter once, as the section takes the viewport.
    gsap.from(q('.card', track), {
      opacity: 0,
      y: 60,
      duration: 1.0,
      ease: 'power3.out',
      stagger: 0.08,
      scrollTrigger: { trigger: gallery, start: 'top 60%', once: true },
    });

    gsap.from(track.querySelector('.gallery__intro'), {
      opacity: 0,
      x: -40,
      duration: 1.1,
      ease: 'power3.out',
      scrollTrigger: { trigger: gallery, start: 'top 70%', once: true },
    });

    gsap.to('.gallery__hint', {
      opacity: 0,
      ease: 'none',
      scrollTrigger: { trigger: gallery, start: 'top top', end: '+=40%', scrub: true },
    });
  }

  /* ======================================================================
     7. Video showcase — clip reveal
     ====================================================================== */

  function filmTimeline() {
    var frame = document.getElementById('filmFrame');
    if (!frame) return;

    var radius = getComputedStyle(frame).borderRadius;
    var video = frame.querySelector('video');

    gsap.timeline({
      scrollTrigger: { trigger: frame, start: 'top 82%', once: true },
    })
      .from(frame, {
        clipPath: 'inset(50% 0% 50% 0% round ' + radius + ')',
        duration: 1.35,
        ease: 'power4.inOut',
      }, 0)
      .from(video, { scale: 1.22, duration: 1.7, ease: 'power3.out' }, 0)
      .from([frame.querySelector('.film__caption'), frame.querySelector('.film__toggle')], {
        opacity: 0, y: 16, duration: 0.8, ease: 'power3.out', stagger: 0.08,
      }, 0.75);

    if (reduced) return;

    gsap.to(video, {
      yPercent: 6,
      ease: 'none',
      scrollTrigger: { trigger: frame, start: 'top bottom', end: 'bottom top', scrub: true },
    });
  }

  /* ======================================================================
     8. Statistics — counters, meters, radial dial
     ====================================================================== */

  function numbersTimeline() {
    var section = document.querySelector('.numbers');
    if (!section) return;

    ScrollTrigger.create({
      trigger: '.numbers__grid',
      start: 'top 80%',
      once: true,
      onEnter: function () {
        gsap.from(q('.stat', section), {
          opacity: 0, y: 34, duration: 1.0, ease: 'power3.out', stagger: 0.09,
        });
        q('.numbers__grid [data-count]', section).forEach(function (el) {
          AETHER.countTo(el);
        });
      },
    });

    ScrollTrigger.create({
      trigger: '.numbers__charts',
      start: 'top 82%',
      once: true,
      onEnter: function () {
        q('.meter', section).forEach(function (meter, i) {
          var value = parseFloat(meter.getAttribute('data-meter')) || 0;
          gsap.to(meter.querySelector('.meter__track i'), {
            scaleX: value / 100,
            duration: 1.5,
            ease: 'power3.out',
            delay: i * 0.12,
          });
        });

        var dial = section.querySelector('.dial');
        if (dial) {
          var value = parseFloat(dial.getAttribute('data-dial')) || 0;
          gsap.to(dial.querySelector('.dial__fg'), {
            strokeDashoffset: 100 - value,
            duration: 1.8,
            ease: 'power3.inOut',
          });
        }

        q('.numbers__charts [data-count]', section).forEach(function (el) {
          AETHER.countTo(el);
        });
      },
    });
  }

  /* ======================================================================
     9. Testimonials — staggered fade + scale
     ====================================================================== */

  function voicesTimeline() {
    var quotes = q('[data-quote]');
    if (!quotes.length) return;

    gsap.from(quotes, {
      opacity: 0,
      y: 48,
      scale: 0.965,
      duration: 1.1,
      ease: 'power3.out',
      stagger: 0.1,
      scrollTrigger: { trigger: '.voices__grid', start: 'top 80%', once: true },
    });
  }

  /* ======================================================================
     10. Final CTA — headline reveal over a drifting light source
     ====================================================================== */

  function reserveTimeline() {
    var reserve = document.querySelector('.reserve');
    if (!reserve) return;

    var title = reserve.querySelector('.reserve__title');
    revealLines(title, reserve);

    if (reduced) return;

    var aura = reserve.querySelector('.reserve__aura');
    if (!aura) return;

    // A slow breath, plus a scrubbed drift so the light tracks the scroll.
    gsap.to(aura, {
      scale: 1.18,
      duration: 7,
      ease: 'sine.inOut',
      repeat: -1,
      yoyo: true,
    });

    gsap.fromTo(aura,
      { yPercent: 12 },
      {
        yPercent: -12,
        ease: 'none',
        scrollTrigger: { trigger: reserve, start: 'top bottom', end: 'bottom top', scrub: true },
      });
  }

  /* ======================================================================
     11. Footer
     ====================================================================== */

  function footerTimeline() {
    var foot = document.querySelector('.foot');
    if (!foot) return;

    gsap.from([
      foot.querySelector('.foot__brand'),
    ].concat(q('.foot__cols > div', foot)).concat([foot.querySelector('.foot__social')]).filter(Boolean), {
      opacity: 0,
      y: 26,
      duration: 0.9,
      ease: 'power3.out',
      stagger: 0.07,
      scrollTrigger: { trigger: foot, start: 'top 88%', once: true },
    });
  }

  /* ======================================================================
     Boot
     ====================================================================== */

  /**
   * Everything below the fold. Roughly forty ScrollTriggers, several SplitType
   * passes and a full refresh — around 2.5 s of main-thread work on a
   * throttled mid-range phone, all of it measurement that forces layout.
   */
  function buildBelowTheFold() {
    heroScroll();
    sectionFurniture();
    storyTimeline();
    featureTimelines();
    experienceTimelines();
    galleryTimeline();
    filmTimeline();
    numbersTimeline();
    voicesTimeline();
    reserveTimeline();
    footerTimeline();

    ScrollTrigger.refresh();
  }

  /**
   * Resolve once the two faces used in split headlines are usable.
   *
   * Deliberately not `document.fonts.ready`: that waits for the document to
   * reach a stable font state overall and was resolving three seconds after
   * the font files had actually arrived. `fonts.load()` resolves per face.
   */
  function whenFontsReady(fn) {
    if (!document.fonts || !document.fonts.load) { fn(); return; }
    var done = false;
    var go = function () { if (!done) { done = true; fn(); } };
    Promise.all([
      document.fonts.load('500 1rem Inter'),
      document.fonts.load('italic 1rem "Instrument Serif"'),
    ]).then(go, go);
    setTimeout(go, 1800);
  }

  // The hero entrance is armed immediately. It animates markup-based line
  // masks rather than SplitType output, so it needs no font metrics, and it
  // has to be ready before the loading screen steps aside.
  heroTimeline();

  // The rest waits for two things: font metrics, so line splitting measures
  // the real typeface, and the handover, so its construction cost never sits
  // between the visitor and a usable page. An idle slot after that keeps it
  // off the critical path entirely.
  whenFontsReady(function () {
    AETHER.onReady(function () {
      if (window.requestIdleCallback) window.requestIdleCallback(buildBelowTheFold, { timeout: 800 });
      else setTimeout(buildBelowTheFold, 80);
    });
  });

  // Re-measure after late-arriving media (posters, video metadata) settle.
  window.addEventListener('load', function () { ScrollTrigger.refresh(); });
})();
