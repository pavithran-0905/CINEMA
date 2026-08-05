/**
 * generate-images.js — renders every still image the site ships.
 *
 *   node tools/generate-images.js
 *
 * Writes PNG masters, then (if ffmpeg is reachable) transcodes each to WebP +
 * JPEG and discards the master. Run it again any time to regenerate artwork.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { Surface } = require('./gfx');
const { SCENES } = require('./scenes');

const OUT = path.join(__dirname, '..', 'assets', 'images');
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

/**
 * The full artwork manifest. `grade` values are tuned per image so the set
 * reads as one photographic series rather than eight unrelated experiments.
 */
const MANIFEST = [
  // Hero / social
  // Social card. Video posters are NOT built here — generate-video.js emits
  // each one from frame 0 of its own clip so the still and the loop match.
  { name: 'og-cover',         scene: 'aurora',        w: 1200, h: 630,  opts: { seed: 11, t: 0.12, tilt: 0.2 },   grade: { exposure: 0.72, vignette: 0.72, grain: 0.006 } },

  // Brand story — three chapters, increasingly resolved
  { name: 'story-01',         scene: 'caustics',      w: 1200, h: 1500, opts: { seed: 21, t: 0.30, sources: 4 },  grade: { exposure: 1.05, vignette: 0.72 } },
  { name: 'story-02',         scene: 'constellation', w: 1200, h: 1500, opts: { seed: 22, t: 0.10, count: 150 },  grade: { exposure: 1.10, vignette: 0.70 } },
  { name: 'story-03',         scene: 'halo',          w: 1200, h: 1500, opts: { seed: 23, t: 0.62, radius: 0.26 },grade: { exposure: 1.12, vignette: 0.66 } },

  // Feature showcase — alternating layout, landscape crops
  { name: 'feature-01',       scene: 'contour',       w: 1400, h: 900,  opts: { seed: 31, t: 0.20, lines: 19 },   grade: { exposure: 1.08, vignette: 0.62 } },
  { name: 'feature-02',       scene: 'prism',         w: 1400, h: 900,  opts: { seed: 32, t: 0.44 },              grade: { exposure: 1.02, vignette: 0.66 } },
  { name: 'feature-03',       scene: 'lattice',       w: 1400, h: 900,  opts: { seed: 33, t: 0.35 },              grade: { exposure: 1.10, vignette: 0.64 } },
  { name: 'feature-04',       scene: 'monolith',      w: 1400, h: 900,  opts: { seed: 34, t: 0.28 },              grade: { exposure: 1.14, vignette: 0.60 } },

  // Horizontal gallery — six portrait plates
  { name: 'gallery-01',       scene: 'aurora',        w: 900,  h: 1200, opts: { seed: 51, t: 0.66, cool: 0.9 },   grade: { exposure: 1.10, vignette: 0.66 } },
  { name: 'gallery-02',       scene: 'monolith',      w: 900,  h: 1200, opts: { seed: 52, t: 0.80, halfH: 0.34 }, grade: { exposure: 1.16, vignette: 0.60 } },
  { name: 'gallery-03',       scene: 'contour',       w: 900,  h: 1200, opts: { seed: 53, t: 0.41, lines: 23 },   grade: { exposure: 1.04, vignette: 0.68 } },
  { name: 'gallery-04',       scene: 'constellation', w: 900,  h: 1200, opts: { seed: 54, t: 0.55, count: 110 },  grade: { exposure: 1.12, vignette: 0.66 } },
  { name: 'gallery-05',       scene: 'prism',         w: 900,  h: 1200, opts: { seed: 55, t: 0.18, angle: -0.9 }, grade: { exposure: 1.05, vignette: 0.64 } },
  { name: 'gallery-06',       scene: 'halo',          w: 900,  h: 1200, opts: { seed: 56, t: 0.33, radius: 0.24 },grade: { exposure: 1.14, vignette: 0.62 } },
];

function render(entry) {
  const surf = new Surface(entry.w, entry.h);
  SCENES[entry.scene](surf, entry.opts);

  // Bloom radius tracks resolution so every plate has the same optical feel.
  // Kept tight — a wide radius smears fine detail (contours, caustics, grids)
  // into haze and costs the images their sense of resolution.
  const radius = Math.max(3, Math.round(entry.w / 190));
  surf.bloom(0.5, radius, 0.45);

  return surf.toPNG({ grain: 0.016, seed: entry.opts.seed || 1, ...entry.grade });
}

let ffmpegOk = true;
function transcode(pngPath, base) {
  if (!ffmpegOk) return;
  const run = (args) => execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { stdio: 'pipe' });
  try {
    run(['-i', pngPath, '-c:v', 'libwebp', '-quality', '80', '-compression_level', '6', path.join(OUT, `${base}.webp`)]);
    run(['-i', pngPath, '-q:v', '5', '-pix_fmt', 'yuvj420p', path.join(OUT, `${base}.jpg`)]);
    fs.unlinkSync(pngPath);
  } catch (err) {
    ffmpegOk = false;
    console.warn(`  ! ffmpeg unavailable (${err.message.split('\n')[0]}) — keeping PNG masters`);
  }
}

fs.mkdirSync(OUT, { recursive: true });

// Optional name filters: `node tools/generate-images.js gallery hero-poster`
const filters = process.argv.slice(2);
const queue = filters.length
  ? MANIFEST.filter((e) => filters.some((f) => e.name.includes(f)))
  : MANIFEST;

const started = Date.now();
for (const entry of queue) {
  const t0 = Date.now();
  const png = render(entry);
  const pngPath = path.join(OUT, `${entry.name}.png`);
  fs.writeFileSync(pngPath, png);
  transcode(pngPath, entry.name);

  const written = ['webp', 'jpg', 'png']
    .map((ext) => path.join(OUT, `${entry.name}.${ext}`))
    .filter(fs.existsSync)
    .map((p) => `${path.extname(p).slice(1)}:${Math.round(fs.statSync(p).size / 1024)}kb`)
    .join(' ');

  console.log(`  ✓ ${entry.name.padEnd(18)} ${entry.scene.padEnd(14)} ${String(Date.now() - t0).padStart(5)}ms  ${written}`);
}
console.log(`\nDone — ${queue.length} plates in ${((Date.now() - started) / 1000).toFixed(1)}s`);
