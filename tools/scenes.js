/**
 * scenes.js — the eight procedural "cameras" that produce every visual on the
 * AETHER site. Each scene writes linear-light values into a Surface; grading,
 * bloom and grain happen afterwards in gfx.js.
 *
 * Every scene accepts a `t` parameter in [0,1) so it can also be driven as a
 * seamless video loop (see generate-video.js).
 */

'use strict';

const {
  Surface, clamp, lerp, smoothstep, fract, hash2, fbm, warpedFbm,
  PALETTE, mul, add, mix,
} = require('./gfx');

const TAU = Math.PI * 2;

/* ---------------------------------------------------------------- *
 * 1. Aurora — volumetric light haze. The signature AETHER texture.
 * ---------------------------------------------------------------- */
function aurora(surf, { seed = 1, t = 0, warm = 1, cool = 0.55, tilt = 0.35 } = {}) {
  const ct = Math.cos(t * TAU), st = Math.sin(t * TAU);
  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect;
    const y = v - 0.5;

    // Two counter-drifting noise fields keep the motion from reading as a pan.
    const n1 = warpedFbm(x * 1.9 + ct * 0.35, y * 2.6 + st * 0.35 + tilt * x, seed, 1.9);
    const n2 = warpedFbm(x * 3.4 - st * 0.28, y * 1.4 + ct * 0.28, seed + 31.7, 1.2);

    // Ribbon bands: sharpened so light gathers into filaments rather than fog.
    const band = Math.pow(smoothstep(0.34, 0.86, n1 * 0.72 + n2 * 0.38), 2.4);
    const spine = Math.pow(smoothstep(0.55, 0.99, n1), 6.0);

    // Warm core sits low, cool rim sits high — a single accent plus its shadow.
    const height = smoothstep(0.95, -0.15, y);
    const warmth = mul(PALETTE.amber, band * 0.95 * warm * height);
    const chill = mul(PALETTE.ice, band * 0.30 * cool * (1 - height));
    const core = mul(PALETTE.pearl, spine * 0.85);

    const falloff = smoothstep(1.05, 0.05, Math.abs(y) * 1.7 + Math.abs(x) * 0.28);
    const base = mul(PALETTE.deep, 1 + n2 * 0.9);

    const lit = mul(add(add(warmth, chill), core), falloff);
    return add(base, lit);
  });
}

/* ---------------------------------------------------------------- *
 * 2. Contour — topographic isolines. Reads as instrumentation.
 * ---------------------------------------------------------------- */
function contour(surf, { seed = 2, t = 0, lines = 17, color = PALETTE.amber } = {}) {
  const drift = Math.sin(t * TAU) * 0.18;
  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect;
    const y = v - 0.5;
    const r = Math.sqrt(x * x + y * y);

    const n = fbm(x * 2.6 + drift, y * 2.6 - drift * 0.6, seed, 6) - r * 0.42;

    // Screen-space derivative keeps every isoline exactly one hairline wide.
    const e = 0.0016;
    const nx = fbm((x + e) * 2.6 + drift, y * 2.6 - drift * 0.6, seed, 6) - Math.sqrt((x + e) ** 2 + y * y) * 0.42;
    const ny = fbm(x * 2.6 + drift, (y + e) * 2.6 - drift * 0.6, seed, 6) - Math.sqrt(x * x + (y + e) ** 2) * 0.42;
    const grad = Math.max(Math.hypot(nx - n, ny - n) / e, 1e-3);

    const band = Math.abs(fract(n * lines + t) - 0.5) / (lines * grad) * 260;
    const line = 1 - smoothstep(0.0, 1.0, band);

    const depth = smoothstep(0.95, 0.05, r * 1.25);
    const glow = Math.pow(smoothstep(0.8, 0.0, r), 3) * 0.14;

    return add(
      mul(PALETTE.deep, 1.5),
      add(mul(color, line * 0.80 * depth), mul(color, glow))
    );
  });
}

/* ---------------------------------------------------------------- *
 * 3. Lattice — a perspective ground plane dissolving into fog.
 * ---------------------------------------------------------------- */
function lattice(surf, { seed = 3, t = 0, spacing = 1.0, horizon = 0.52 } = {}) {
  const travel = t * spacing;
  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect;
    const y = v - horizon;

    // A single glow term evaluated on |y| straddles the horizon continuously,
    // so the sky and the plane meet without a visible seam.
    const haze = warpedFbm(x * 1.4, y * 3.0 + 2.0, seed, 1.0);
    const horizonGlow = Math.exp(-Math.abs(y) * 16.0) * (0.55 + haze * 0.35);
    const sky = mix(PALETTE.deep, mul(PALETTE.amber, 0.05), smoothstep(-0.55, 0.0, y));

    let col = add(
      mul(sky, 1.3 + haze * 0.5),
      add(mul(PALETTE.amber, horizonGlow * 0.34), mul(PALETTE.ice, haze * 0.035))
    );

    if (y <= 0.0) return col;

    // Project the pixel onto a plane one unit below the camera.
    const z = 1.0 / y;
    const wx = x * z + Math.sin(t * TAU) * 0.35;
    const wz = z - travel * 4.0;

    const gx = Math.abs(fract(wx / spacing) - 0.5);
    const gz = Math.abs(fract(wz / spacing) - 0.5);
    // Line width shrinks with distance, so density stays perceptually even.
    const wLine = clamp(0.006 * z, 0.004, 0.16);
    const grid = Math.max(
      1 - smoothstep(0, wLine, gx),
      1 - smoothstep(0, wLine * 0.9, gz)
    );

    const fog = Math.exp(-z * 0.10);
    // Fade the grid in from zero at the horizon rather than switching it on.
    const near = smoothstep(0.0, 0.13, y);

    const tone = mix(PALETTE.ice, PALETTE.amber, smoothstep(0.0, 0.35, y));
    return add(col, mul(tone, grid * fog * near * 1.25));
  });
}

/* ---------------------------------------------------------------- *
 * 4. Halo — the AETHER Band itself: an anodised ring under studio light.
 * ---------------------------------------------------------------- */
function halo(surf, { seed = 4, t = 0, radius = 0.30, thickness = 0.055 } = {}) {
  const spin = t * TAU;
  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect;
    const y = (v - 0.5) * 1.0;
    const r = Math.hypot(x, y * 1.06);
    const a = Math.atan2(y, x);

    // Environment: a soft studio falloff with a single warm key light.
    const key = Math.pow(smoothstep(1.1, 0.0, Math.hypot(x + 0.34, y + 0.30)), 2.6);
    let col = add(mul(PALETTE.deep, 1.5), mul(PALETTE.amber, key * 0.16));

    // Ring body — signed distance to the annulus.
    const d = Math.abs(r - radius) - thickness * 0.5;
    const body = 1 - smoothstep(0, 0.006, d);

    if (body > 0) {
      // Anisotropic brushed-metal response around the circumference.
      const brush = fbm(a * 26.0, r * 180.0, seed, 3);
      const facing = Math.cos(a - spin - 0.9) * 0.5 + 0.5;
      const spec = Math.pow(facing, 9.0);
      const rim = 1 - smoothstep(0, thickness * 0.5, Math.abs(r - radius));
      const metal = mix(mul(PALETTE.deep, 3.0), PALETTE.amber, 0.35 + brush * 0.25);
      col = mix(col, add(mul(metal, 0.55 + brush * 0.35), mul(PALETTE.pearl, spec * 1.25 * rim)), body);
    }

    // Emissive light escaping the ring's inner edge.
    const emit = Math.exp(-Math.abs(r - radius) * 26.0) * (0.55 + 0.45 * Math.cos(a * 2 - spin));
    col = add(col, mul(PALETTE.amber, emit * 0.60));

    // Inner volume: the interface plane suspended in the ring.
    const inner = smoothstep(radius - thickness, radius - thickness - 0.16, r);
    const field = warpedFbm(x * 4.5 + Math.cos(spin) * 0.3, y * 4.5 + Math.sin(spin) * 0.3, seed + 9, 1.4);
    col = add(col, mul(mix(PALETTE.ice, PALETTE.amber, field), inner * field * 0.30));

    return col;
  });
}

/* ---------------------------------------------------------------- *
 * 5. Monolith — an edge-lit slab on a reflective floor.
 * ---------------------------------------------------------------- */
function monolith(surf, { seed = 5, t = 0, halfW = 0.115, halfH = 0.30 } = {}) {
  const sweep = Math.sin(t * TAU) * 0.5 + 0.5;
  // The contact line is derived from the slab, so object and reflection always
  // meet exactly — no floating gap, no overlap.
  const floorY = 0.46 + halfH;

  const slab = (px, py) => {
    // Rounded rectangle SDF.
    const qx = Math.abs(px) - halfW;
    const qy = Math.abs(py) - halfH;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - 0.02;
  };

  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect;
    const y = v - 0.46;

    const atmos = warpedFbm(x * 1.6, y * 1.6 + 3.0, seed, 1.3);
    let col = add(mul(PALETTE.deep, 1.3 + atmos * 1.5), mul(PALETTE.amber, Math.pow(smoothstep(0.9, 0.0, Math.hypot(x, y + 0.1)), 3) * 0.14));

    // Mirrored reflection below the contact line, compressed and dimmed. The
    // reflection fades out with distance so the floor never ends in a hard cut.
    const below = v - floorY;
    const isFloor = below > 0;
    const sy = isFloor ? (floorY - 0.46) - below * 1.65 : y;
    const refl = isFloor ? Math.exp(-below * 7.5) : 1;
    const d = slab(x, sy);

    const face = 1 - smoothstep(0, 0.0035, d);
    if (face > 0) {
      const grad = smoothstep(halfH, -halfH, sy);
      const sheen = Math.pow(smoothstep(0.14, 0.0, Math.abs(x - (sweep - 0.5) * 0.22)), 2.2);
      const surface = mix(mul(PALETTE.deep, 2.2), mul(PALETTE.pearl, 0.14), grad * 0.6);
      const lit = add(surface, mul(PALETTE.amber, sheen * 0.55 * grad));
      col = mix(col, mul(lit, isFloor ? 0.34 * refl : 1.0), face * (isFloor ? 0.7 * refl : 1.0));
    }

    // Emissive edge running up the right-hand side.
    const edge = Math.exp(-Math.abs(d) * 300.0) * smoothstep(-halfH, halfH * 0.4, sy);
    col = add(col, mul(PALETTE.amber, edge * 0.9 * (isFloor ? 0.3 * refl : 1.0)));

    // Contact shadow, ramped through the contact line instead of switched at
    // it, so the floor edge reads as a soft horizon rather than a seam.
    const shadow = lerp(1.0, 0.5, smoothstep(-0.05, 0.06, below));
    const recover = lerp(1.0, 1.25, smoothstep(0.06, 0.42, below));
    return mul(col, shadow * recover);
  });
}

/* ---------------------------------------------------------------- *
 * 6. Caustics — wave interference; the "signal" motif.
 * ---------------------------------------------------------------- */
function caustics(surf, { seed = 6, t = 0, sources = 5 } = {}) {
  const pts = [];
  for (let i = 0; i < sources; i++) {
    pts.push([
      (hash2(i * 3.1, 1.7, seed) - 0.5) * 1.5,
      (hash2(i * 7.3, 5.1, seed) - 0.5) * 1.0,
      26 + hash2(i * 2.9, 9.4, seed) * 44,
    ]);
  }
  const phase = t * TAU;

  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect;
    const y = v - 0.5;

    let wave = 0;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(x - pts[i][0], y - pts[i][1]);
      // Integer harmonics only. A fractional multiplier here (1 + i * 0.15)
      // gives each source a period that does not divide the loop, so frame N
      // never matches frame 0 and the clip visibly jumps on repeat.
      wave += Math.sin(d * pts[i][2] - phase * (1 + i)) / (1 + d * 2.2);
    }
    wave /= pts.length;

    // Interference crests are thin: raising the field to a high power keeps
    // only the ridge tops, which is what makes them read as caustic filaments
    // rather than as soft blobs.
    const ridge = 1 - clamp(Math.abs(wave) * 3.4, 0, 1);
    const caus = Math.pow(ridge, 9.0);
    const veil = warpedFbm(x * 2.2, y * 2.2, seed + 4, 1.1);

    const tone = mix(PALETTE.amber, PALETTE.ice, clamp(wave * 0.5 + 0.5, 0, 1) * 0.5);
    const falloff = smoothstep(1.15, 0.1, Math.hypot(x, y) * 1.2);

    return add(mul(PALETTE.deep, 1.25 + veil * 0.7), mul(tone, caus * 1.9 * falloff));
  });
}

/* ---------------------------------------------------------------- *
 * 7. Constellation — splatted point field with filament links.
 * Splatting beats per-pixel iteration: cost scales with points, not area.
 * ---------------------------------------------------------------- */
function constellation(surf, { seed = 7, t = 0, count = 130 } = {}) {
  const { width: w, height: h, data } = surf;

  // Base atmosphere.
  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect, y = v - 0.5;
    const n = warpedFbm(x * 1.8, y * 1.8, seed, 1.5);
    const glow = Math.pow(smoothstep(0.85, 0.0, Math.hypot(x, y * 1.1)), 3.2);
    // Kept deliberately dim: the nodes below supply the contrast, and a bright
    // atmosphere here flattens the whole plate into haze.
    return add(mul(PALETTE.deep, 1.0 + n * 0.45), mul(PALETTE.amber, glow * 0.05 + n * 0.012));
  });

  const splat = (cx, cy, radius, col, gain) => {
    const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(w - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(h - 1, Math.ceil(cy + radius));
    const inv = 1 / (radius * radius);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (d2 > radius * radius) continue;
        const f = Math.pow(1 - d2 * inv, 3) * gain;
        const i = (y * w + x) * 3;
        data[i] += col[0] * f;
        data[i + 1] += col[1] * f;
        data[i + 2] += col[2] * f;
      }
    }
  };

  const nodes = [];
  for (let i = 0; i < count; i++) {
    const bx = hash2(i * 1.3, 2.7, seed);
    const by = hash2(i * 5.9, 8.1, seed);
    const orbit = 0.012 + hash2(i * 4.4, 3.3, seed) * 0.026;
    const ph = hash2(i * 6.1, 1.1, seed) * TAU;
    nodes.push({
      x: (bx + Math.cos(t * TAU + ph) * orbit) * w,
      y: (by + Math.sin(t * TAU + ph) * orbit) * h,
      s: 0.35 + hash2(i * 9.7, 4.9, seed) * 0.65,
    });
  }

  // Filaments first so nodes sit on top of them.
  const linkDist = Math.min(w, h) * 0.13;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const dx = nodes[j].x - nodes[i].x, dy = nodes[j].y - nodes[i].y;
      const d = Math.hypot(dx, dy);
      if (d > linkDist) continue;
      const strength = (1 - d / linkDist) * 0.055;
      const steps = Math.ceil(d / 2);
      for (let k = 0; k <= steps; k++) {
        const f = k / steps;
        splat(nodes[i].x + dx * f, nodes[i].y + dy * f, 2.2, PALETTE.ice, strength);
      }
    }
  }

  for (const n of nodes) {
    splat(n.x, n.y, 2.5 + n.s * 3.5, PALETTE.pearl, 0.70 * n.s);
    splat(n.x, n.y, 10 + n.s * 22, PALETTE.amber, 0.030 * n.s);
  }
}

/* ---------------------------------------------------------------- *
 * 8. Prism — a beam bending through a lens edge.
 * ---------------------------------------------------------------- */
function prism(surf, { seed = 8, t = 0, angle = -0.42 } = {}) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const drift = Math.sin(t * TAU) * 0.09;

  surf.shade((u, v, aspect) => {
    const x = (u - 0.5) * aspect;
    const y = v - 0.5 + drift;

    // Rotate into beam space.
    const bx = x * ca - y * sa;
    const by = x * sa + y * ca;

    const veil = warpedFbm(x * 2.0, y * 2.0, seed, 1.4);
    let col = mul(PALETTE.deep, 1.35 + veil * 1.3);

    // Incoming beam: tight before the interface, fanned after it.
    const spread = lerp(0.012, 0.20, smoothstep(-0.05, 0.55, bx));
    const core = Math.exp(-((by / spread) ** 2) * 2.2);
    const beam = core * lerp(1.0, 0.35, smoothstep(-0.05, 0.6, bx));

    // Restrained dispersion: warm on one side, cool on the other, no rainbow.
    const disp = clamp(by / (spread * 2.2), -1, 1);
    const tone = mix(PALETTE.amber, PALETTE.ice, smoothstep(-0.7, 0.9, disp));
    col = add(col, mul(tone, beam * 1.5));
    col = add(col, mul(PALETTE.pearl, Math.exp(-((by / (spread * 0.34)) ** 2) * 3.0) * 0.9));

    // The interface itself — a compact flare at the entry point. Kept short:
    // extending it along `by` produces a second beam and reads as a cross.
    const iface = Math.exp(-((bx / 0.010) ** 2) * 1.2) * Math.exp(-((by / 0.045) ** 2));
    col = add(col, mul(PALETTE.pearl, iface * 0.55));

    const falloff = smoothstep(1.3, 0.15, Math.hypot(x, y) * 1.05);
    return mul(col, lerp(0.55, 1.0, falloff));
  });
}

const SCENES = { aurora, contour, lattice, halo, monolith, caustics, constellation, prism };

module.exports = { SCENES, ...SCENES };
