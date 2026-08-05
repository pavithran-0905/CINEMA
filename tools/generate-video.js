/**
 * generate-video.js — renders every cinematic loop the site plays, in both
 * orientations, plus a matching poster frame for each.
 *
 *   node tools/generate-video.js              # everything
 *   node tools/generate-video.js xp hero      # name filters
 *
 * For each clip this writes:
 *   assets/videos/<name>.mp4           1280x720  landscape
 *   assets/videos/<name>-mobile.mp4     720x1280 portrait
 *   assets/images/<name>-poster.webp|jpg         landscape poster
 *   assets/images/<name>-poster-m.webp|jpg       portrait poster
 *
 * The poster is frame 0 of the same scene at the same grade, so the still the
 * browser paints before playback is literally the frame the video opens on —
 * there is no visible swap when the loop starts.
 *
 * Frames are rendered small and upscaled by ffmpeg with lanczos. That is
 * deliberate: these are volumetric light fields, which survive upscaling
 * cleanly, and it turns an hour of rendering into a few minutes.
 *
 * Every scene is a function of t in [0,1) built from sin/cos of t*2PI, so the
 * last frame flows back into the first with no seam.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { Surface } = require('./gfx');
const { SCENES } = require('./scenes');

const VIDEO_OUT = path.join(__dirname, '..', 'assets', 'videos');
const IMAGE_OUT = path.join(__dirname, '..', 'assets', 'images');
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

/* ------------------------------------------------------------------ *
 * Output formats
 * ------------------------------------------------------------------ */

const LANDSCAPE = {
  suffix: '',
  render: { w: 640, h: 360 },
  output: { w: 1280, h: 720 },
  poster: { w: 1600, h: 900 },
  posterSuffix: '-poster',
  fps: 24,
  crf: 27,
  preset: 'slower',
};

// Portrait cuts for phones. Shorter loop and a tighter bitrate: a mobile
// visitor is on a metered connection and a 6 s loop reads as continuous.
// No portrait poster: `<video poster>` takes a single URL with no media
// negotiation, so the landscape still is what ships and it center-crops on
// phones — which is exactly the fallback the design calls for anyway.
const PORTRAIT = {
  suffix: '-mobile',
  render: { w: 360, h: 640 },
  output: { w: 720, h: 1280 },
  fps: 24,
  frames: 120,
  crf: 30,
  preset: 'medium',
};

/* ------------------------------------------------------------------ *
 * Clip manifest — six loops, one per full-bleed section
 * ------------------------------------------------------------------ */

const CLIPS = [
  {
    name: 'hero-ambient',
    scene: 'aurora',
    opts: { seed: 11, cool: 0.6 },
    frames: 240,
    grade: { exposure: 0.66, vignette: 0.78, grain: 0.010 },
    // Held darker than the clip: the h1 sits directly on this poster, and it
    // is a preloaded critical resource so its grain is dialled right down.
    posterGrade: { exposure: 0.60, vignette: 0.82, grain: 0.004 },
  },
  {
    name: 'story-field',
    scene: 'constellation',
    opts: { seed: 22, count: 150 },
    frames: 216,
    grade: { exposure: 0.92, vignette: 0.76, grain: 0.010 },
    posterGrade: { exposure: 0.90, vignette: 0.78, grain: 0.005 },
  },
  {
    name: 'xp-01',
    scene: 'halo',
    opts: { seed: 41, radius: 0.31, thickness: 0.055 },
    frames: 216,
    grade: { exposure: 1.04, vignette: 0.72, grain: 0.010 },
    posterGrade: { exposure: 1.02, vignette: 0.74, grain: 0.005 },
  },
  {
    name: 'xp-02',
    scene: 'caustics',
    opts: { seed: 42, sources: 5 },
    frames: 216,
    grade: { exposure: 0.98, vignette: 0.74, grain: 0.010 },
    posterGrade: { exposure: 0.96, vignette: 0.76, grain: 0.005 },
    // Caustics are dense high-frequency detail — the worst case for H.264.
    // At the shared CRF this clip came out 2.5x the size of its neighbours,
    // so it gets its own quantiser. It sits behind a heavy scrim; nobody is
    // going to count the filaments.
    crf: 32,
    crfMobile: 34,
  },
  {
    name: 'xp-03',
    scene: 'lattice',
    opts: { seed: 43, spacing: 0.8 },
    frames: 216,
    grade: { exposure: 1.06, vignette: 0.70, grain: 0.010 },
    posterGrade: { exposure: 1.04, vignette: 0.72, grain: 0.005 },
  },
  {
    name: 'showcase-film',
    scene: 'halo',
    opts: { seed: 61, radius: 0.30, thickness: 0.05 },
    frames: 216,
    grade: { exposure: 1.05, vignette: 0.70, grain: 0.010 },
    posterGrade: { exposure: 1.03, vignette: 0.72, grain: 0.005 },
  },
];

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/**
 * Write to a stream, awaiting 'drain' so memory stays flat under backpressure.
 * Both listeners are torn down on settle — leaving them attached across a few
 * hundred frames trips Node's MaxListeners warning and leaks closures.
 */
function write(stream, buf) {
  return new Promise((resolve, reject) => {
    if (stream.write(buf)) return resolve();
    const onDrain = () => { stream.removeListener('error', onError); resolve(); };
    const onError = (err) => { stream.removeListener('drain', onDrain); reject(err); };
    stream.once('drain', onDrain);
    stream.once('error', onError);
  });
}

function shade(clip, format, w, h, t) {
  const surf = new Surface(w, h);
  SCENES[clip.scene](surf, Object.assign({}, clip.opts, { t: t }));
  surf.bloom(0.5, Math.max(2, Math.round(w / 150)), 0.45);
  return surf;
}

function transcodePoster(pngPath, base) {
  const run = (args) => execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { stdio: 'pipe' });
  run(['-i', pngPath, '-c:v', 'libwebp', '-quality', '80', '-compression_level', '6',
       path.join(IMAGE_OUT, `${base}.webp`)]);
  run(['-i', pngPath, '-q:v', '5', '-pix_fmt', 'yuvj420p', path.join(IMAGE_OUT, `${base}.jpg`)]);
  fs.unlinkSync(pngPath);
}

/** Render frame 0 at full still resolution and write it as the poster. */
function renderPoster(clip, format) {
  const { w, h } = format.poster;
  const surf = shade(clip, format, w, h, 0);
  const base = clip.name + format.posterSuffix;
  const pngPath = path.join(IMAGE_OUT, `${base}.png`);
  fs.writeFileSync(pngPath, surf.toPNG(Object.assign({ seed: 1 }, clip.posterGrade || clip.grade)));
  transcodePoster(pngPath, base);
  return base;
}

async function renderClip(clip, format) {
  const { w, h } = format.render;
  const frames = format.frames || clip.frames;
  const fps = format.fps;
  const label = clip.name + format.suffix;
  const dest = path.join(VIDEO_OUT, `${label}.mp4`);

  const ff = spawn(FFMPEG, [
    '-y', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24',
    '-s', `${w}x${h}`, '-r', String(fps),
    '-i', 'pipe:0',
    '-an',
    '-vf', `scale=${format.output.w}:${format.output.h}:flags=lanczos`,
    '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-crf', String((format.suffix ? clip.crfMobile : clip.crf) || format.crf),
    '-preset', format.preset,
    '-g', String(fps * 2),
    '-movflags', '+faststart',
    dest,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  const done = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
  });

  const started = Date.now();
  for (let f = 0; f < frames; f++) {
    const surf = shade(clip, format, w, h, f / frames);
    // Animate the grain seed so film grain shimmers instead of sitting static.
    await write(ff.stdin, Buffer.from(surf.toBytes(Object.assign({}, clip.grade, { seed: f * 7 + 1 }))));

    if (f % 40 === 0) {
      process.stdout.write(`\r  ${label}: ${String(Math.round((f / frames) * 100)).padStart(3)}%`);
    }
  }
  ff.stdin.end();
  await done;

  const kb = Math.round(fs.statSync(dest).size / 1024);
  process.stdout.write(`\r  ✓ ${label.padEnd(22)} ${format.output.w}x${format.output.h} ` +
    `${(frames / fps).toFixed(1)}s  ${kb}kb  (${((Date.now() - started) / 1000).toFixed(0)}s)\n`);
}

/* ------------------------------------------------------------------ *
 * Run
 * ------------------------------------------------------------------ */

(async () => {
  fs.mkdirSync(VIDEO_OUT, { recursive: true });
  fs.mkdirSync(IMAGE_OUT, { recursive: true });

  const filters = process.argv.slice(2);
  const queue = filters.length
    ? CLIPS.filter((c) => filters.some((f) => c.name.includes(f)))
    : CLIPS;

  const started = Date.now();
  for (const clip of queue) {
    for (const format of [LANDSCAPE, PORTRAIT]) {
      if (format.posterSuffix) console.log(`  · ${renderPoster(clip, format)}`);
      await renderClip(clip, format);
    }
  }
  console.log(`\nDone — ${queue.length} clips (both orientations) in ` +
    `${((Date.now() - started) / 60000).toFixed(1)} min`);
})().catch((err) => { console.error(err); process.exit(1); });
