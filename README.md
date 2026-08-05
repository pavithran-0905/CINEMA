# AETHER — cinematic product landing page

A single-page marketing site for **AETHER ONE**, a fictional ambient spatial
computer. Hand-built with HTML5, CSS3, vanilla JavaScript, GSAP + ScrollTrigger,
Lenis and SplitType. No framework, no build step, no CSS toolkit.

Open `index.html` and it runs. Every dependency and every asset is local, so it
works with the network switched off.

---

## Running it

```bash
# Anything that serves static files will do:
npx serve .
# or
python -m http.server 8080
```

Opening `index.html` straight off the filesystem works too. A server is only
needed if you want HTTP range requests for video seeking.

---

## Structure

```
index.html            One page, JSON-LD + OpenGraph + Twitter
css/style.css         Design system and every section, in one documented file
js/app.js             Behaviour: loader, Lenis, nav, menu, lazy media, cursor
js/particles.js       Hero particle field (hand-written canvas, ~4 kB)
js/animations.js      Choreography: one GSAP timeline per section
js/vendor/            GSAP 3.12.5, ScrollTrigger, Lenis 1.1.14, SplitType 0.3.4
assets/fonts/         Inter (variable) + Instrument Serif, latin subsets, woff2
assets/images/        Section plates and video posters, WebP + JPEG
assets/videos/        6 seamless H.264 loops, landscape + portrait
tools/                The generator that produced every image and video
```

### Section → asset map

Six sections carry a full-bleed loop. Each one has a landscape master, a
portrait cut for phones, and a poster rendered from its own frame 0.

| Section | Clip | Poster |
|---|---|---|
| Hero | `hero-ambient` | `hero-ambient-poster` |
| Brand story (pinned) | `story-field` | `story-field-poster` |
| Experience panel 1 | `xp-01` | `xp-01-poster` |
| Experience panel 2 | `xp-02` | `xp-02-poster` |
| Experience panel 3 | `xp-03` | `xp-03-poster` |
| Film showcase | `showcase-film` | `showcase-film-poster` |

### The two-file JS split

`app.js` owns anything the page needs in order to *work*; `animations.js` owns
anything that makes it *move*. They talk through a small `window.AETHER`
namespace (`onReady`, `scrollTo`, `countTo`, `reduced`, `coarse`, `lenis`).
`app.js` is loaded first — both are `defer`, so order is guaranteed.

The split matters because of the failure modes: if `animations.js` never runs,
the page is still a complete, readable site. Nothing is hidden by CSS waiting
for JavaScript to reveal it — every entrance is a GSAP `from()`, so the markup
ships in its final state and the hidden start is supplied at runtime.

---

## Artwork

**Nothing here is stock.** There is no Unsplash, no Pexels, no third-party
footage. Every image and both video loops are rendered procedurally by the
scripts in `tools/`, which have no dependencies beyond Node's standard library
(plus `ffmpeg` for transcoding).

```bash
node tools/generate-images.js         # section plates → WebP + JPEG  (~90 s)
node tools/generate-video.js          # 6 loops × 2 orientations      (~34 min)
node tools/generate-video.js xp-02    # …or just one, by name filter
```

Set `FFMPEG_PATH` if `ffmpeg` is not on your `PATH`. Without it,
`generate-images.js` still runs and leaves PNG masters in place.

| File | Role |
|---|---|
| `tools/gfx.js` | PNG encoder (zlib), value noise / fBm / domain warping, a linear-light `Surface` with box-blur bloom and an ACES-style filmic tonemap |
| `tools/scenes.js` | Eight parametric scenes — `aurora`, `contour`, `lattice`, `halo`, `monolith`, `caustics`, `constellation`, `prism` |
| `tools/generate-images.js` | The artwork manifest: which scene, at what size, with which grade |
| `tools/generate-video.js` | The clip manifest. Renders frames straight into `ffmpeg`'s stdin as rawvideo, in both orientations, and emits each poster from frame 0 of its own clip |

Every scene takes a `t` in `[0,1)` and is built from `sin`/`cos` of `t·2π`, so
the same code produces both a still and a **seamless** loop. Frames are rendered
at 640×360 and upscaled with lanczos — both clips are volumetric light, which
survives upscaling cleanly, and it turns an hour of rendering into minutes.

To change the look, edit the manifest in `generate-images.js` (seeds, sizes,
`exposure`, `vignette`) or the palette in `gfx.js`. Re-run and everything
regenerates consistently.

---

## Swapping a video, editing copy

**To swap a loop**, drop two files into `assets/videos/` and one poster into
`assets/images/`, then point the section's `<video>` at them. Nothing else
changes — no build, no manifest, no JS:

```html
<video class="section-bg__video"
       data-src="assets/videos/YOUR-CLIP.mp4"
       data-src-mobile="assets/videos/YOUR-CLIP-mobile.mp4"
       poster="assets/images/YOUR-POSTER.webp"
       muted loop playsinline preload="none"></video>
```

`data-src` is deliberately not `src`: the browser must not start fetching until
`app.js` decides the section is close enough. `data-src-mobile` is optional —
without it, phones get the landscape file center-cropped.

**To edit copy**, edit the text in `index.html`. Every headline is real markup;
nothing is injected from JavaScript. Headlines wrapped in
`<span class="line"><span class="line__in">…</span></span>` reveal line by line —
add another pair to add another line. A word inside `<em>` picks up the serif
italic accent.

## Measured

Chrome headless, CDP throttling, gzip on (as any static host does). "Slow 4G"
is Lighthouse's mobile default — 1.6 Mbps, 150 ms RTT, 4× CPU — which is a
deliberately punitive profile, not a typical 4G connection.

| | Slow 4G + 4× CPU | Regular 4G + 4× CPU | Desktop |
|---|---|---|---|
| First contentful paint | 3.1 s | 2.3 s | 0.7 s |
| DOMContentLoaded | 0.94 s | 0.39 s | 0.35 s |
| Hero visible (filmstrip) | ~3.0 s | — | — |
| `aether:ready` event | 5.0 s | 4.3 s | 2.4 s |
| Bytes to first render | 182 kB | 182 kB | 182 kB |

Two caveats worth stating plainly. First, headless Chrome does not drive a
display, so paint timings there are pessimistic relative to a real device;
the filmstrip and the reported FCP disagree by about a second and the truth is
somewhere between. Second, `aether:ready` is a JavaScript event and lags what
the visitor actually sees — the loading screen's exit is a CSS animation on
`transform` and `opacity`, so the compositor completes the wipe even while the
main thread is still busy.

The remaining gap on the punitive profile is the animation bundle itself:
GSAP + ScrollTrigger + Lenis is ~137 kB of vendor code that costs roughly 1.5 s
of execution on a 4×-throttled CPU, and it is a fixed cost of that stack. What
was fixed here was everything around it — see below.

## Performance notes

- **Local everything.** No CDN, no external font request, no third-party
  connection. One HTML, one CSS, six JS, and the media the viewport needs.
- **Transform and opacity only.** Layout-triggering properties are never
  animated. `will-change` is set on the handful of elements that genuinely need
  a layer, not sprinkled around.
- **Video is opt-in.** Every `<video>` ships with `preload="none"` and no `src`;
  `app.js` attaches the source through an `IntersectionObserver` 200 px before
  the element arrives, pauses it on exit, and pauses everything when the tab is
  hidden. Phones get the portrait cut (~200–350 kB each) instead of the
  landscape master.
- **Concurrent decodes are capped.** The three experience panels are stacked
  stickies, so all three are technically on screen at once and a plain observer
  would keep all three decoding — which mobile Safari will not do. A
  ScrollTrigger allows only the panel in view plus the one sliding in behind it
  (`animations.js`, `experienceTimelines`).
- **The loading screen is not tied to `window.load`.** The hero video starts
  streaming as soon as it is observed, so on a throttled connection `load` can
  be many seconds out. The reveal waits on webfonts settling instead, with a
  1.6 s floor and a 3 s hard ceiling.
- **The particle field sleeps** whenever the hero is scrolled away or the tab is
  backgrounded, and thins itself out on coarse pointers.
- **Video posters are lazy too.** `<video poster>` has no lazy equivalent, so
  five below-the-fold posters were arriving as ~150 kB of competition for the
  stylesheet. They ship as `data-poster` and are attached with their source.
- **The animation bundle is fetched early and executed late.** With plain
  `defer`, Chrome went straight from finishing the parse into a ~2 s script
  task and painted only afterwards. The scripts are now preloaded, then
  injected after two animation frames — one guaranteed paint — with
  `async = false` to preserve execution order.
- **Below-the-fold choreography is deferred.** Forty ScrollTriggers, several
  SplitType passes and a full refresh is ~2.5 s of layout-forcing work on a
  throttled phone. Only the hero entrance is armed up front; the rest waits for
  the handover and then an idle slot. Even the hero's own scroll parallax
  waits, because creating a ScrollTrigger measures the whole 17,000 px document.
- **Neither `window.load` nor `document.fonts.ready` gates anything.** Both
  resolve far later than they sound like they should — `fonts.ready` waits for
  the document to reach a stable font state and was landing three seconds after
  the font files had arrived. `document.fonts.load()` per face is the fast,
  correct signal.
- **Images are sized.** Every `<img>` carries `width`/`height` so nothing shifts,
  and serves WebP with a JPEG fallback through `<picture>`.
- **Scroll handlers are passive** and coalesced into `requestAnimationFrame`.
- **Coarse pointers shed work**: the fixed grain layer and the ghost-button
  backdrop filters — the two most expensive composites — are dropped under
  `@media (hover: none)`, and the custom cursor is removed from the DOM entirely.

## Accessibility notes

- Skip link, one `<h1>`, ordered heading levels, `lang`, landmarks throughout.
- Split headlines get an `aria-label` carrying the original sentence *before*
  SplitType shreds them into per-word spans, so assistive tech reads prose.
- The mobile menu is `inert` when closed, traps focus when open, closes on
  `Escape`, and returns focus to the button that opened it.
- The film has a real play/pause control with `aria-pressed`, and autoplay
  rejection is caught and reflected in that control's state.
- `prefers-reduced-motion: reduce` is a genuine alternate layout, not just
  disabled tweens: pinning is removed, the story becomes a plain article, the
  sticky panels become stacked full-bleed sections, the gallery becomes
  horizontally scrollable, Lenis never initialises, and counters jump straight
  to their final values.
- Focus is never suppressed — `:focus-visible` draws a 2 px accent ring.

## Browser support

Evergreen Chrome, Edge, Firefox and Safari. Uses `clip-path`, `aspect-ratio`,
`backdrop-filter`, `svh` units, `:focus-visible` and `inert`.

---

## The brand

AETHER Systems is invented, and so are its people, statistics, testimonials and
the IEC citation in the footer. Nothing on this page describes a real product or
a real person.
