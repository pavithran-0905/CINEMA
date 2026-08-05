/**
 * gfx.js — dependency-free rendering toolkit for AETHER's original artwork.
 *
 * Everything the site ships is generated here: no stock photography, no third
 * party footage. Images are rendered into a linear-light Float32 buffer, graded
 * with a filmic tonemap, then encoded to PNG with Node's built-in zlib.
 */

'use strict';

const zlib = require('zlib');

/* ------------------------------------------------------------------ *
 * PNG encoding (spec-compliant, filter type 0, 8-bit truecolour)
 * ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** Encode a w*h*3 Uint8Array of sRGB bytes into a PNG buffer. */
function encodePNG(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // colour type: truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------ *
 * Math helpers
 * ------------------------------------------------------------------ */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const fract = (x) => x - Math.floor(x);

/** Deterministic 2D value hash in [0,1). */
function hash2(x, y, seed) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return fract(s);
}

/** Value noise with quintic interpolation — smooth enough for large gradients. */
function noise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Fractal Brownian motion — the backbone of every organic texture here. */
function fbm(x, y, seed, octaves = 5, lacunarity = 2.03, gain = 0.5) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x, y, seed + i * 19.3);
    norm += amp;
    x *= lacunarity;
    y *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

/** Domain-warped fbm: gives the smoky, volumetric quality. */
function warpedFbm(x, y, seed, strength = 1.6) {
  const qx = fbm(x, y, seed, 4);
  const qy = fbm(x + 5.2, y + 1.3, seed, 4);
  return fbm(x + strength * qx, y + strength * qy, seed + 7.7, 5);
}

/* ------------------------------------------------------------------ *
 * Canvas: linear-light float RGB buffer with a filmic export
 * ------------------------------------------------------------------ */

class Surface {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Float32Array(width * height * 3);
  }

  /** Run a per-pixel shader. cb(u, v, x, y) returns [r, g, b] in linear light. */
  shade(cb) {
    const { width: w, height: h, data } = this;
    const aspect = w / h;
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const c = cb(u, v, aspect, x, y);
        const i = (y * w + x) * 3;
        data[i] += c[0];
        data[i + 1] += c[1];
        data[i + 2] += c[2];
      }
    }
    return this;
  }

  /** Separable box blur, iterated to approximate a gaussian bloom. */
  blur(radius, passes = 3) {
    const { width: w, height: h } = this;
    let src = this.data;
    let dst = new Float32Array(src.length);
    for (let p = 0; p < passes; p++) {
      // horizontal
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let r = 0, g = 0, b = 0, n = 0;
          for (let k = -radius; k <= radius; k++) {
            const sx = clamp(x + k, 0, w - 1);
            const i = (y * w + sx) * 3;
            r += src[i]; g += src[i + 1]; b += src[i + 2]; n++;
          }
          const o = (y * w + x) * 3;
          dst[o] = r / n; dst[o + 1] = g / n; dst[o + 2] = b / n;
        }
      }
      [src, dst] = [dst, src];
      // vertical
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let r = 0, g = 0, b = 0, n = 0;
          for (let k = -radius; k <= radius; k++) {
            const sy = clamp(y + k, 0, h - 1);
            const i = (sy * w + x) * 3;
            r += src[i]; g += src[i + 1]; b += src[i + 2]; n++;
          }
          const o = (y * w + x) * 3;
          dst[o] = r / n; dst[o + 1] = g / n; dst[o + 2] = b / n;
        }
      }
      [src, dst] = [dst, src];
    }
    this.data = src;
    return this;
  }

  /** Additively composite a blurred copy of the bright areas back in. */
  bloom(threshold = 0.55, radius = 14, intensity = 0.5) {
    const bright = new Surface(this.width, this.height);
    for (let i = 0; i < this.data.length; i += 3) {
      const lum = this.data[i] * 0.2126 + this.data[i + 1] * 0.7152 + this.data[i + 2] * 0.0722;
      const k = Math.max(0, lum - threshold) / Math.max(lum, 1e-4);
      bright.data[i] = this.data[i] * k;
      bright.data[i + 1] = this.data[i + 1] * k;
      bright.data[i + 2] = this.data[i + 2] * k;
    }
    bright.blur(radius, 3);
    for (let i = 0; i < this.data.length; i++) this.data[i] += bright.data[i] * intensity;
    return this;
  }

  /**
   * Grade and encode. ACES-ish filmic tonemap + vignette + film grain +
   * a touch of chromatic separation at the frame edges.
   */
  toPNG(opts = {}) {
    return encodePNG(this.width, this.height, this.toBytes(opts));
  }

  toBytes(opts = {}) {
    const {
      exposure = 1.0,
      vignette = 0.55,
      grain = 0.014,
      lift = 0.006,
      seed = 1,
    } = opts;
    const { width: w, height: h, data } = this;
    const out = new Uint8Array(w * h * 3);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        const dx = (x / w - 0.5) * 2;
        const dy = (y / h - 0.5) * 2;
        const d = Math.sqrt(dx * dx + dy * dy);
        const vig = 1 - vignette * smoothstep(0.35, 1.45, d);
        const g = (hash2(x * 1.7, y * 2.3, seed) - 0.5) * grain;

        for (let c = 0; c < 3; c++) {
          let v = data[i + c] * exposure * vig;
          // ACES filmic approximation
          v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
          v = clamp(v + lift + g, 0, 1);
          // linear -> sRGB
          v = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
          out[i + c] = Math.round(clamp(v, 0, 1) * 255);
        }
      }
    }
    return out;
  }
}

/* ------------------------------------------------------------------ *
 * Brand palette in linear light
 * ------------------------------------------------------------------ */

const PALETTE = {
  amber: [1.0, 0.58, 0.24],
  ember: [1.0, 0.36, 0.12],
  ice: [0.42, 0.60, 0.92],
  pearl: [0.86, 0.90, 1.0],
  deep: [0.018, 0.020, 0.026],
};

const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

module.exports = {
  Surface, encodePNG,
  clamp, lerp, smoothstep, fract, hash2, noise2, fbm, warpedFbm,
  PALETTE, mul, add, mix,
};
