import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seedMix } from "../../core/testHooksCore";

export type DioramasHandle = {
  /** Called each frame inside the Web Worker for subtle living motion (gentle foliage breeze, spinning gyroscope rings, star glint) */
  update: (tSec: number, dt: number) => void;
  dispose: () => void;
};

// ============================================================================
// Exact Spatial Contract (shared with vitrineChassis.ts)
// - Visible window: X in [-0.77, +0.77], Y in [-1.38, +1.38]
// - Front glass at z = +0.93 -> keep ALL diorama geometry at z <= +0.88
// - Back curved sky cyclorama at z = +0.36 -> keep ALL geometry at z >= +0.40
// - 45-deg diagonal side constraint: at any z in [0.40, 0.88], |x| <= z - 0.055
// ============================================================================
export const Z_MIN = 0.405;
export const Z_MAX = 0.876;
export const Y_MIN = -1.375;
export const Y_MAX = 1.375;
export const X_WINDOW_MAX = 0.764;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function maxHalfWidthAtZ(z: number, margin = 0.058): number {
  return Math.max(0.04, Math.min(X_WINDOW_MAX, z - margin));
}

/** Deterministic PRNG (Mulberry32) so every leaf, rock stratum, and stone course is repeatable. */
export function mulberry32(seed: number): () => number {
  let a = seedMix(seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fast deterministic 2D tileable hash for seamless procedural FBM textures. */
export function hash2Tile(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2Tile(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const a = hash2Tile(ix, iy, period, seed);
  const b = hash2Tile(ix + 1, iy, period, seed);
  const c = hash2Tile(ix, iy + 1, period, seed);
  const d = hash2Tile(ix + 1, iy + 1, period, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

export function fbmTile(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2Tile(u, v, p, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

// ============================================================================
// Worker-Safe Procedural 256x256 Photorealistic DataTextures (Zero DOM)
// ============================================================================

/**
 * 1. Ultra-Lush 128x128 RGBA Alpha-Cutout Botanical Leaf-Sprig Cluster.
 * Paints 108 tightly layered miniature oak/laurel leaves forming a plush, velvety
 * domed cluster core with softly feathered individual leaf edges (zero scratchy holes!).
 */
function createBotanicalLeafSpriteTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const rng = mulberry32(88429);

  const blendPixel = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    if (x < 0 || x >= size || y < 0 || y >= size || a <= 0) return;
    const idx = (y * size + x) * 4;
    const dstA = data[idx + 3] / 255;
    const outA = a + dstA * (1 - a);
    if (outA <= 1e-4) return;
    data[idx] = Math.round((r * a + data[idx] * dstA * (1 - a)) / outA);
    data[idx + 1] = Math.round((g * a + data[idx + 1] * dstA * (1 - a)) / outA);
    data[idx + 2] = Math.round((b * a + data[idx + 2] * dstA * (1 - a)) / outA);
    data[idx + 3] = Math.min(255, Math.round(outA * 255));
  };

  const paintLeaf = (
    cx: number,
    cy: number,
    len: number,
    wid: number,
    angle: number,
    baseR: number,
    baseG: number,
    baseB: number,
    tipR: number,
    tipG: number,
    tipB: number,
    lobeFreq: number
  ) => {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const pad = Math.ceil(Math.max(len, wid) + 2);
    const minX = Math.max(0, Math.floor(cx - pad));
    const maxX = Math.min(size - 1, Math.ceil(cx + pad));
    const minY = Math.max(0, Math.floor(cy - pad));
    const maxY = Math.min(size - 1, Math.ceil(cy + pad));

    for (let py = minY; py <= maxY; py++) {
      const dy = py - cy;
      for (let px = minX; px <= maxX; px++) {
        const dx = px - cx;
        const u = (dx * cosA + dy * sinA) / len;
        const v = (-dx * sinA + dy * cosA) / wid;
        if (Math.abs(u) > 1.02) continue;

        const profile = Math.sin(clamp((u + 1) * 0.5, 0, 1) * Math.PI);
        const lobe = 1 + 0.13 * Math.sin((u + 0.3) * lobeFreq);
        const halfW = Math.pow(profile, 0.68) * lobe;
        const dist = Math.abs(v) - halfW;
        if (dist > 0.14) continue;

        const alpha = smoothstep(0.14, -0.16, dist);
        const tTip = clamp((u + 1) * 0.5, 0, 1);
        const fold = v > 0 ? 1.06 : 0.93;
        const vein = Math.exp(-v * v * 46) * 0.12 * (1 - tTip * 0.35);
        const edgeAO = smoothstep(0.0, -0.32, dist) * 0.10 + 0.90;

        const r = clamp(lerp(baseR, tipR, tTip) * fold * edgeAO + vein * 185, 0, 255);
        const g = clamp(lerp(baseG, tipG, tTip) * fold * edgeAO + vein * 208, 0, 255);
        const b = clamp(lerp(baseB, tipB, tTip) * fold * edgeAO + vein * 88, 0, 255);
        blendPixel(px, py, r, g, b, alpha);
      }
    }
  };

  // Layer 0: Lush deep-forest inner core leaves so canopies look billowing & plush (no sparse pinholes!)
  for (let i = 0; i < 32; i++) {
    const ang = (i / 32) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    const rad = rng() * 26;
    const cx = 64 + Math.cos(ang) * rad;
    const cy = 66 + Math.sin(ang) * rad * 0.92;
    paintLeaf(
      cx,
      cy,
      10 + rng() * 5.5,
      5.5 + rng() * 2.5,
      ang + (rng() - 0.5) * 0.8,
      26,
      50,
      18,
      44,
      78,
      26,
      5.2
    );
  }

  // Layer 1: Rich mid-canopy warm Texas live-oak leaves extending into a soft feathery silhouette
  for (let i = 0; i < 42; i++) {
    const ang = (i / 42) * Math.PI * 2 + (rng() - 0.5) * 0.28;
    const rad = 8 + rng() * 36;
    const cx = 64 + Math.cos(ang) * rad;
    const cy = 63 + Math.sin(ang) * rad * 0.92;
    paintLeaf(
      cx,
      cy,
      8 + rng() * 4.75,
      4.25 + rng() * 2.1,
      ang + (rng() - 0.5) * 0.65,
      56,
      96,
      28,
      104,
      148,
      44,
      6.0
    );
  }

  // Layer 2: Warm sunlit olive-gold crown leaves catching top-left afternoon sunlight (Concept F glow!)
  for (let i = 0; i < 34; i++) {
    const ang = (i / 34) * Math.PI * 2 + rng() * 0.35;
    const rad = 5 + rng() * 38;
    const cx = 61 + Math.cos(ang) * rad;
    const cy = 58 + Math.sin(ang) * rad * 0.88;
    const sunBoost = cy < 67 ? 1.07 : 0.92;
    paintLeaf(
      cx,
      cy,
      6.75 + rng() * 4,
      3.5 + rng() * 1.7,
      ang + (rng() - 0.5) * 0.75,
      104 * sunBoost,
      142 * sunBoost,
      42 * sunBoost,
      178 * sunBoost,
      204 * sunBoost,
      78 * sunBoost,
      6.6
    );
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 2. Photorealistic 128x128 RGBA Alpha-Cutout Alpine Conifer Pine-Needle Bough Spray.
 * Paints lush feathery spruce needle sprays radiating from dark conifer twigs for Chamber 3!
 */
function createPineBoughTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const rng = mulberry32(31919);

  const drawStroke = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w: number,
    r0: number,
    g0: number,
    b0: number,
    r1: number,
    g1: number,
    b1: number
  ) => {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(4, Math.ceil(dist * 1.4));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = lerp(x0, x1, t);
      const cy = lerp(y0, y1, t);
      const rad = lerp(w, w * 0.42, t);
      const r = lerp(r0, r1, t);
      const g = lerp(g0, g1, t);
      const b = lerp(b0, b1, t);
      const minX = Math.max(0, Math.floor(cx - rad - 1));
      const maxX = Math.min(size - 1, Math.ceil(cx + rad + 1));
      const minY = Math.max(0, Math.floor(cy - rad - 1));
      const maxY = Math.min(size - 1, Math.ceil(cy + rad + 1));
      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const d = Math.hypot(px - cx, py - cy);
          if (d > rad + 0.7) continue;
          const a = smoothstep(rad + 0.7, rad - 0.5, d);
          const idx = (py * size + px) * 4;
          const dstA = data[idx + 3] / 255;
          const outA = a + dstA * (1 - a);
          if (outA <= 1e-4) continue;
          data[idx] = Math.round((r * a + data[idx] * dstA * (1 - a)) / outA);
          data[idx + 1] = Math.round((g * a + data[idx + 1] * dstA * (1 - a)) / outA);
          data[idx + 2] = Math.round((b * a + data[idx + 2] * dstA * (1 - a)) / outA);
          data[idx + 3] = Math.min(255, Math.round(outA * 255));
        }
      }
    }
  };

  // Upward-swept feathery evergreen spruce boughs radiating around center
  const branches: [number, number, number, number][] = [
    [64, 69, 64, 11],
    [64, 68, 24, 28],
    [64, 68, 104, 28],
    [64, 69, 14, 64],
    [64, 69, 114, 64],
    [64, 70, 26, 99],
    [64, 70, 102, 99],
    [64, 71, 64, 109],
  ];

  for (const [x0, y0, x1, y1] of branches) {
    drawStroke(x0, y0, x1, y1, 1.4, 52, 36, 22, 38, 28, 18);
  }

  for (let pass = 0; pass < 2; pass++) {
    const isSunlit = pass === 1;
    for (const [x0, y0, x1, y1] of branches) {
      const bAng = Math.atan2(y1 - y0, x1 - x0);
      const count = isSunlit ? 22 : 30;
      for (let i = 0; i < count; i++) {
        const t = 0.05 + (i / count) * 0.93;
        const ox = lerp(x0, x1, t) + (rng() - 0.5) * 2.25;
        const oy = lerp(y0, y1, t) + (rng() - 0.5) * 2.25;
        for (const side of [-1, 1]) {
          const spread = (0.36 + rng() * 0.58) * side;
          const nLen = (9.5 + (1 - t * 0.35) * 10.5) * (0.78 + rng() * 0.44);
          const nx = ox + Math.cos(bAng + spread) * nLen;
          const ny = oy + Math.sin(bAng + spread) * nLen;
          if (isSunlit) {
            drawStroke(ox, oy, nx, ny, 1.05, 46, 94, 44, 130, 176, 80);
          } else {
            drawStroke(ox, oy, nx, ny, 1.45, 16, 46, 22, 34, 78, 38);
          }
        }
      }
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3. Procedural 128x128 seamless velvety moss/turf Albedo + Bump DataTextures.
 */
function createMossTurfTextures(): { albedo: THREE.DataTexture; bump: THREE.DataTexture } {
  const size = 128;
  const albedoData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const clumps = fbmTile(u, v, 6, 4, 101);
      const tufts = fbmTile(u, v, 20, 3, 211);
      const grain = valueNoise2Tile(u, v, 64, 307);
      const speck = valueNoise2Tile(u, v, 128, 409);

      const h = clamp(clumps * 0.48 + tufts * 0.32 + grain * 0.14 + speck * 0.06, 0, 1);

      let r = lerp(74, 182, h);
      let g = lerp(114, 212, h);
      let b = lerp(44, 96, h);

      if (clumps < 0.34 && grain < 0.45) {
        r *= 0.62;
        g *= 0.66;
        b *= 0.6;
      }
      if (tufts > 0.68 && speck > 0.58) {
        r = Math.min(242, r * 1.18);
        g = Math.min(246, g * 1.13);
      }

      const idx = (y * size + x) * 4;
      albedoData[idx] = Math.round(clamp(r, 0, 255));
      albedoData[idx + 1] = Math.round(clamp(g, 0, 255));
      albedoData[idx + 2] = Math.round(clamp(b, 0, 255));
      albedoData[idx + 3] = 255;

      const bv = Math.round(clamp(h * 255, 0, 255));
      bumpData[idx] = bv;
      bumpData[idx + 1] = bv;
      bumpData[idx + 2] = bv;
      bumpData[idx + 3] = 255;
    }
  }

  const albedo = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.generateMipmaps = true;
  albedo.minFilter = THREE.LinearMipmapLinearFilter;
  albedo.magFilter = THREE.LinearFilter;
  albedo.needsUpdate = true;

  const bump = new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.generateMipmaps = true;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.magFilter = THREE.LinearFilter;
  bump.needsUpdate = true;

  return { albedo, bump };
}

/**
 * 4. Procedural 128x128 Finely Dressed Warm Texas Coursed Ashlar Limestone Albedo + Bump.
 */
function createLimestoneMasonryTextures(): { albedo: THREE.DataTexture; bump: THREE.DataTexture } {
  const size = 128;
  const albedoData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);

  const rows = 14;
  const cols = 6;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowF = v * rows;
    const rowIdx = Math.floor(rowF);
    const rowLocal = rowF - rowIdx;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const stagger = (rowIdx % 2) * 0.5;
      const colF = u * cols + stagger;
      const colIdx = Math.floor(colF);
      const colLocal = colF - colIdx;

      const blockHash = hash2Tile(colIdx, rowIdx, cols * 2, 701);
      const blockWarmth = (blockHash - 0.5) * 20;

      const macroWeather = fbmTile(u, v, 4, 3, 733);
      const poreGrain = fbmTile(u, v, 24, 3, 769);
      const fineDust = valueNoise2Tile(u, v, 96, 809);

      const hEdge = Math.min(rowLocal, 1 - rowLocal);
      const vEdge = Math.min(colLocal, 1 - colLocal);
      const hMortar = smoothstep(0.022, 0.068, hEdge);
      const vMortar = smoothstep(0.014, 0.044, vEdge);
      const mortarFactor = Math.min(hMortar, vMortar * 0.65 + 0.35);

      const courseBevel = lerp(0.97, 1.03, smoothstep(0.06, 0.28, rowLocal));
      const stoneBase = (0.89 + macroWeather * 0.14 + (poreGrain - 0.5) * 0.08) * courseBevel;
      let r = (208 + blockWarmth * 0.72) * stoneBase;
      let g = (186 + blockWarmth * 0.62) * stoneBase;
      let b = (152 + blockWarmth * 0.46) * stoneBase;

      const grooveTint = lerp(0.80, 1.0, mortarFactor);
      r *= grooveTint;
      g *= grooveTint * 0.988;
      b *= grooveTint * 0.965;

      const pore = fineDust < 0.16 ? 0.93 : 1.0;
      r *= pore;
      g *= pore;
      b *= pore;

      const idx = (y * size + x) * 4;
      albedoData[idx] = Math.round(clamp(r, 0, 255));
      albedoData[idx + 1] = Math.round(clamp(g, 0, 255));
      albedoData[idx + 2] = Math.round(clamp(b, 0, 255));
      albedoData[idx + 3] = 255;

      const bumpH = clamp(
        mortarFactor * 0.72 + poreGrain * 0.22 + (fineDust < 0.16 ? -0.14 : 0.04),
        0,
        1
      );
      const bv = Math.round(bumpH * 255);
      bumpData[idx] = bv;
      bumpData[idx + 1] = bv;
      bumpData[idx + 2] = bv;
      bumpData[idx + 3] = 255;
    }
  }

  const albedo = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.generateMipmaps = true;
  albedo.minFilter = THREE.LinearMipmapLinearFilter;
  albedo.magFilter = THREE.LinearFilter;
  albedo.needsUpdate = true;

  const bump = new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.generateMipmaps = true;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.magFilter = THREE.LinearFilter;
  bump.needsUpdate = true;

  return { albedo, bump };
}

/**
 * 5. Procedural 128x128 Rough-Hewn Alpine Granite Crag Albedo + Bump DataTextures.
 */
function createAlpineGraniteTextures(): { albedo: THREE.DataTexture; bump: THREE.DataTexture } {
  const size = 128;
  const albedoData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = fbmTile(u, v, 5, 3, 911) * 0.18;
      const strata = Math.abs(fbmTile(u + warp, v * 1.4 - warp * 0.7, 6, 4, 947) * 2 - 1);
      const ridge = 1 - strata;
      const fractures = 1 - Math.abs(fbmTile(u, v, 14, 3, 977) * 2 - 1);
      const grit = valueNoise2Tile(u, v, 64, 991);

      const rockH = clamp(ridge * 0.56 + fractures * 0.28 + grit * 0.16, 0, 1);

      let r = lerp(84, 212, rockH);
      let g = lerp(80, 204, rockH);
      let b = lerp(76, 188, rockH);

      if (rockH < 0.34 && grit > 0.42) {
        r = lerp(r, 64, 0.45);
        g = lerp(g, 92, 0.45);
        b = lerp(b, 50, 0.45);
      }

      const idx = (y * size + x) * 4;
      albedoData[idx] = Math.round(clamp(r, 0, 255));
      albedoData[idx + 1] = Math.round(clamp(g, 0, 255));
      albedoData[idx + 2] = Math.round(clamp(b, 0, 255));
      albedoData[idx + 3] = 255;

      const bv = Math.round(clamp(rockH * 255, 0, 255));
      bumpData[idx] = bv;
      bumpData[idx + 1] = bv;
      bumpData[idx + 2] = bv;
      bumpData[idx + 3] = 255;
    }
  }

  const albedo = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.generateMipmaps = true;
  albedo.minFilter = THREE.LinearMipmapLinearFilter;
  albedo.magFilter = THREE.LinearFilter;
  albedo.needsUpdate = true;

  const bump = new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.generateMipmaps = true;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.magFilter = THREE.LinearFilter;
  bump.needsUpdate = true;

  return { albedo, bump };
}

/**
 * 6. Procedural 128x128 Veined Warm Carrara/Travertine Museum Marble Albedo + Bump + Roughness.
 * Generates honed ivory-cream marble interlaced with domain-warped taupe & honey-gold mineral veins.
 */
function createCarraraMarbleTextures(): {
  albedo: THREE.DataTexture;
  bump: THREE.DataTexture;
  roughness: THREE.DataTexture;
} {
  const size = 128;
  const albedoData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Multi-scale domain warp for organic diagonal Carrara mineral veining
      const warpA = fbmTile(u, v, 3, 4, 1103) * 0.28;
      const warpB = fbmTile(u + 0.37, v + 0.61, 5, 3, 1151) * 0.14;
      const diag = u * 1.15 + v * 0.72 + warpA + warpB;

      // Primary soft warm-taupe marble veins
      const veinWave1 = Math.abs(Math.sin(diag * Math.PI * 2.0));
      const primaryVein = Math.pow(1 - veinWave1, 7.5);
      const primaryHalo = Math.pow(1 - veinWave1, 2.2) * 0.28;

      // Secondary delicate honey-ochre calcite veins running crosswise
      const diag2 = u * 0.68 - v * 1.05 + warpA * 0.8 - warpB;
      const veinWave2 = Math.abs(Math.sin(diag2 * Math.PI * 3.0 + 1.2));
      const warmVein = Math.pow(1 - veinWave2, 10.0) * 0.62;

      // Subtle cloud mottling & crystalline limestone micro-pores
      const cloud = fbmTile(u, v, 4, 3, 1217);
      const microGrain = fbmTile(u, v, 24, 3, 1277);
      const speck = valueNoise2Tile(u, v, 96, 1301);

      // Honed warm ivory-cream base (aristocratic museum Carrara/Travertine warmth)
      let r = lerp(230, 248, cloud) + (microGrain - 0.5) * 8;
      let g = lerp(220, 240, cloud) + (microGrain - 0.5) * 7;
      let b = lerp(203, 224, cloud) + (microGrain - 0.5) * 6;

      // Blend delicate primary taupe-grey mineral veins (airy & refined, never noisy!)
      const v1Mix = clamp(primaryVein * 0.44 + primaryHalo * 0.22, 0, 0.56);
      r = lerp(r, 166, v1Mix);
      g = lerp(g, 154, v1Mix);
      b = lerp(b, 138, v1Mix);

      // Blend subtle warm honey-gold calcite veins
      const v2Mix = clamp(warmVein * 0.65, 0, 0.36);
      r = lerp(r, 196, v2Mix);
      g = lerp(g, 174, v2Mix);
      b = lerp(b, 140, v2Mix);

      // Subtle honed travertine micro-pores
      const pore = speck < 0.11 ? 0.94 : 1.0;
      r *= pore;
      g *= pore;
      b *= pore;

      const idx = (y * size + x) * 4;
      albedoData[idx] = Math.round(clamp(r, 0, 255));
      albedoData[idx + 1] = Math.round(clamp(g, 0, 255));
      albedoData[idx + 2] = Math.round(clamp(b, 0, 255));
      albedoData[idx + 3] = 255;

      const bumpH = clamp(
        0.58 + (microGrain - 0.5) * 0.24 - primaryVein * 0.18 - (speck < 0.11 ? 0.16 : 0),
        0,
        1
      );
      const bv = Math.round(bumpH * 255);
      bumpData[idx] = bv;
      bumpData[idx + 1] = bv;
      bumpData[idx + 2] = bv;
      bumpData[idx + 3] = 255;

      // Veins & pores slightly more matte; honed stone faces silky satin
      const roughV = Math.round(
        clamp((0.40 + primaryVein * 0.22 + (1 - cloud) * 0.10 + (speck < 0.11 ? 0.16 : 0)) * 255, 0, 255)
      );
      roughData[idx] = roughV;
      roughData[idx + 1] = roughV;
      roughData[idx + 2] = roughV;
      roughData[idx + 3] = 255;
    }
  }

  const makeTex = (buf: Uint8Array, isColor: boolean) => {
    const tex = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedo: makeTex(albedoData, true),
    bump: makeTex(bumpData, false),
    roughness: makeTex(roughData, false),
  };
}

/**
 * 7. Procedural 128x128 Anisotropic Chiseled 24k Museum Gold Leaf Albedo + Bump + Roughness.
 * Creates fine longitudinal chased/burnished gold micro-grain with rich warm gilded patina.
 */
function createChiseledGoldTextures(): {
  albedo: THREE.DataTexture;
  bump: THREE.DataTexture;
  roughness: THREE.DataTexture;
} {
  const size = 128;
  const albedoData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Anisotropic longitudinal brushed/chased gold streaks + subtle hammered patina
      const brush = fbmTile(u * 3.5, v * 0.5, 16, 3, 1409);
      const hammered = fbmTile(u, v, 8, 4, 1453);
      const fineSheen = valueNoise2Tile(u * 4.0, v * 0.5, 64, 1487);

      // Subtle botanical midrib & edge burnish modulation aligned with leaf UV (u=0.5 center)
      const distMid = Math.abs(u - 0.5) * 2.0;
      const midribHighlight = Math.exp(-distMid * distMid * 18.0) * 0.14;
      const edgeBurnish = smoothstep(0.74, 1.0, distMid) * 0.10;

      const sheen = clamp(
        0.52 + (brush - 0.5) * 0.28 + (hammered - 0.5) * 0.22 + (fineSheen - 0.5) * 0.10 + midribHighlight - edgeBurnish,
        0,
        1
      );

      // Refined aristocratic 24k champagne-museum gold gradient (#8F6B24 recessed -> #F5E09A sunlit)
      const r = lerp(172, 246, sheen);
      const g = lerp(136, 224, sheen);
      const b = lerp(64, 144, sheen);

      const idx = (y * size + x) * 4;
      albedoData[idx] = Math.round(clamp(r, 0, 255));
      albedoData[idx + 1] = Math.round(clamp(g, 0, 255));
      albedoData[idx + 2] = Math.round(clamp(b, 0, 255));
      albedoData[idx + 3] = 255;

      const bv = Math.round(clamp((0.5 + (brush - 0.5) * 0.42 + (hammered - 0.5) * 0.35 + midribHighlight) * 255, 0, 255));
      bumpData[idx] = bv;
      bumpData[idx + 1] = bv;
      bumpData[idx + 2] = bv;
      bumpData[idx + 3] = 255;

      // Crisp metallic roughness variation (0.16 mirror highlights -> 0.34 chased satin crevices)
      const roughV = Math.round(clamp((0.30 - sheen * 0.14 + edgeBurnish * 0.12) * 255, 0, 255));
      roughData[idx] = roughV;
      roughData[idx + 1] = roughV;
      roughData[idx + 2] = roughV;
      roughData[idx + 3] = 255;
    }
  }

  const makeTex = (buf: Uint8Array, isColor: boolean) => {
    const tex = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedo: makeTex(albedoData, true),
    bump: makeTex(bumpData, false),
    roughness: makeTex(roughData, false),
  };
}

// ============================================================================
// High-Precision Geometry Utilities
// ============================================================================

export function clampGeometryToAlcove(geo: THREE.BufferGeometry, margin = 0.058): void {
  const pos = geo.getAttribute("position");
  if (!pos) return;
  for (let i = 0; i < pos.count; i++) {
    const z = clamp(pos.getZ(i), Z_MIN, Z_MAX);
    const maxX = maxHalfWidthAtZ(z, margin);
    const x = clamp(pos.getX(i), -maxX, maxX);
    const y = clamp(pos.getY(i), Y_MIN, Y_MAX);
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
}

/** World-space triplanar/box-projected UVs so stone courses align horizontally everywhere. */
export function applyBoxUVs(geo: THREE.BufferGeometry, uvScale: number): void {
  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const uvs = new Float32Array(pos.count * 2);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    if (ny >= nx && ny >= nz) {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = z * uvScale;
    } else if (nx >= nz) {
      uvs[i * 2] = z * uvScale;
      uvs[i * 2 + 1] = y * uvScale;
    } else {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = y * uvScale;
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

/**
 * Builds a smooth tapered organic spline branch (CatmullRomCurve3) for gnarled
 * coastal live-oaks and sculptural miniature trees.
 */
export function addCurvedLimb(
  parts: THREE.BufferGeometry[],
  pts: [number, number, number][],
  rStart: number,
  rEnd: number,
  tubularSegs = 12,
  radialSegs = 8
): void {
  if (pts.length < 2) return;
  const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs);
  const frames = curve.computeFrenetFrames(tubularSegs, false);

  const ringStride = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const offset = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const gnarl = 1 + Math.sin(t * Math.PI * 3.0) * 0.06;
    const rad = lerp(rStart, rEnd, Math.pow(t, 0.85)) * gnarl;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const ang = u * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      offset
        .set(0, 0, 0)
        .addScaledVector(N, cosA * rad)
        .addScaledVector(B, sinA * rad);
      positions.push(p.x + offset.x, p.y + offset.y, p.z + offset.z);
      uvs.push(u, t * 2.5);
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  parts.push(geo);
}

export function mergeAndDispose(
  parts: THREE.BufferGeometry[],
  opts: { keepColor?: boolean; boxUvScale?: number } = {}
): THREE.BufferGeometry {
  const { keepColor = false, boxUvScale } = opts;
  const normalized: THREE.BufferGeometry[] = [];

  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute("normal")) {
      g.computeVertexNormals();
    }
    for (const key of Object.keys(g.attributes)) {
      if (key === "position" || key === "normal") continue;
      if (keepColor && key === "color") continue;
      if (!boxUvScale && key === "uv") continue;
      g.deleteAttribute(key);
    }
    if (keepColor && !g.getAttribute("color")) {
      const count = g.getAttribute("position").count;
      const colors = new Float32Array(count * 3);
      colors.fill(1);
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    if (!boxUvScale && !g.getAttribute("uv")) {
      const count = g.getAttribute("position").count;
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    normalized.push(g);
    raw.dispose();
  }

  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) {
    g.dispose();
  }
  if (!merged) {
    throw new Error("Failed to merge diorama BufferGeometries");
  }
  if (boxUvScale) {
    applyBoxUVs(merged, boxUvScale);
  }
  return merged;
}

export function addBoxPart(
  parts: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  g.translate(x, y, z);
  parts.push(g);
}

export function addCylPart(
  parts: THREE.BufferGeometry[],
  rt: number,
  rb: number,
  h: number,
  radialSegs: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, radialSegs, 1);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  g.translate(x, y, z);
  parts.push(g);
}

export function addLimb(
  parts: THREE.BufferGeometry[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  rBottom: number,
  rTop: number,
  radialSegs = 8
): void {
  const start = new THREE.Vector3(ax, ay, az);
  const end = new THREE.Vector3(bx, by, bz);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  if (len < 1e-4) return;
  const g = new THREE.CylinderGeometry(rTop, rBottom, len, radialSegs, 1);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
  g.applyMatrix4(new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1)));
  parts.push(g);
}

/**
 * Plush 3-Plane Star Botanical Foliage Cluster (6 tris: 0°, 60°, 120° with gentle organic pitch).
 * Soft spherical/upward normals yield rich velvety sunlit canopy volume from every viewing angle!
 */
export function createTriCardGeometry(): THREE.BufferGeometry {
  const q1 = new THREE.PlaneGeometry(1, 1);
  const q2 = new THREE.PlaneGeometry(1, 1);
  q2.rotateY(Math.PI / 3);
  q2.rotateZ(0.14);
  const q3 = new THREE.PlaneGeometry(1, 1);
  q3.rotateY((Math.PI * 2) / 3);
  q3.rotateZ(-0.14);

  const merged = mergeGeometries([q1, q2, q3], false);
  q1.dispose();
  q2.dispose();
  q3.dispose();
  if (!merged) throw new Error("Failed to create tri-card foliage geometry");

  const pos = merged.getAttribute("position");
  const norm = merged.getAttribute("normal");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i) * 0.72, pos.getY(i) * 0.62 + 0.58, pos.getZ(i) * 0.72 + 0.34).normalize();
    norm.setXYZ(i, v.x, v.y, v.z);
  }
  norm.needsUpdate = true;
  return merged;
}

/**
 * High-resolution 32x22 silky-smooth trapezoidal rolling velvety moss terrarium hill mesh
 * with grounded cutaway front skirt flush to y = -1.375.
 */
export function buildTerrariumTerrain(
  heightFn: (x: number, z: number) => number,
  colorFn: (x: number, y: number, z: number, tx: number, tz: number) => number,
  segX = 32,
  segZ = 22
): THREE.BufferGeometry {
  const zBack = 0.412;
  const zFront = 0.872;
  const yFloor = -1.375;

  const cols = segX + 1;
  const rows = segZ + 2;
  const vertCount = rows * cols;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];
  const tmpCol = new THREE.Color();

  for (let iz = 0; iz <= segZ; iz++) {
    const tz = iz / segZ;
    const z = zBack + (zFront - zBack) * tz;
    const halfW = maxHalfWidthAtZ(z, 0.058);
    for (let ix = 0; ix <= segX; ix++) {
      const tx = (ix / segX) * 2 - 1;
      const x = tx * halfW;
      const y = clamp(heightFn(x, z), yFloor + 0.02, Y_MAX);
      const vIdx = iz * cols + ix;
      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = z;
      uvs[vIdx * 2] = x * 2.6 + 1.5;
      uvs[vIdx * 2 + 1] = z * 2.6;

      tmpCol.setHex(colorFn(x, y, z, tx, tz));
      colors[vIdx * 3] = tmpCol.r;
      colors[vIdx * 3 + 1] = tmpCol.g;
      colors[vIdx * 3 + 2] = tmpCol.b;
    }
  }

  const frontHalfW = maxHalfWidthAtZ(zFront, 0.058);
  for (let ix = 0; ix <= segX; ix++) {
    const tx = (ix / segX) * 2 - 1;
    const x = tx * frontHalfW;
    const vIdx = (segZ + 1) * cols + ix;
    positions[vIdx * 3] = x;
    positions[vIdx * 3 + 1] = yFloor;
    positions[vIdx * 3 + 2] = zFront;
    uvs[vIdx * 2] = x * 2.6 + 1.5;
    uvs[vIdx * 2 + 1] = (zFront + 0.25) * 2.6;

    tmpCol.setHex(0x1f3619);
    colors[vIdx * 3] = tmpCol.r;
    colors[vIdx * 3 + 1] = tmpCol.g;
    colors[vIdx * 3 + 2] = tmpCol.b;
  }

  for (let iz = 0; iz <= segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = (iz + 1) * cols + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// Botanical Foliage Card Instancer (Strict Alcove Containment)
// ============================================================================

export type FoliageCardSpec = {
  x: number;
  y: number;
  z: number;
  scale: number;
  scaleY?: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  tintHex: number;
};

export function createFoliageCardsMesh(
  cardGeo: THREE.BufferGeometry,
  mat: THREE.Material,
  cards: FoliageCardSpec[],
  pivotOffsetY = 0
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(cardGeo, mat, cards.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const sy = c.scale * (c.scaleY ?? 1.0);
    const rMax = Math.max(c.scale, sy) * 0.73;
    const z = clamp(c.z, Z_MIN + rMax + 0.01, Z_MAX - rMax - 0.012);
    const diagClearance = rMax * 1.44 + 0.014;
    const maxX = Math.max(0.01, Math.min(X_WINDOW_MAX - rMax - 0.012, z - 0.056 - diagClearance));
    const x = clamp(c.x, -maxX, maxX);
    const y = clamp(c.y, Y_MIN + sy * 0.72, Y_MAX - sy * 0.72);

    dummy.position.set(x, y - pivotOffsetY, z);
    dummy.rotation.set(
      c.rotX ?? ((i * 1.13) % 0.6) - 0.3,
      c.rotY ?? (i * 2.39996) % (Math.PI * 2),
      c.rotZ ?? ((i * 0.77) % 0.5) - 0.25
    );
    dummy.scale.set(c.scale, sy, c.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    col.setHex(c.tintHex);
    mesh.setColorAt(i, col);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

export function foliageCardTint(
  dx: number,
  dy: number,
  palette: readonly [number, number, number, number]
): number {
  const score = dy * 0.85 - dx * 0.52;
  if (score > 0.44) return palette[3];
  if (score > 0.06) return palette[2];
  if (score > -0.34) return palette[1];
  return palette[0];
}

// ============================================================================
// Shared PBR Materials & Procedural Texture Registry (Core + Lazy Chambers 1-3)
// ============================================================================

export type CoreSharedResources = {
  limestone: THREE.MeshStandardMaterial;
  limestoneTrim: THREE.MeshStandardMaterial;
  limestoneShadow: THREE.MeshStandardMaterial;
  bronzeWindow: THREE.MeshStandardMaterial;
  belfryShadow: THREE.MeshStandardMaterial;
  clockFace: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  mossTerrain: THREE.MeshStandardMaterial;
  leafCards: THREE.MeshStandardMaterial;
  materials: THREE.Material[];
  textures: THREE.Texture[];
};

export type SharedResources = CoreSharedResources & {
  antiqueBronze: THREE.MeshStandardMaterial;
  darkTimber: THREE.MeshStandardMaterial;
  lanternGlass: THREE.MeshStandardMaterial;
  beaconCore: THREE.MeshStandardMaterial;
  beaconHalo: THREE.MeshStandardMaterial;
  carraraMarble: THREE.MeshStandardMaterial;
  carraraMarbleShadow: THREE.MeshStandardMaterial;
  chiseledGold: THREE.MeshStandardMaterial;
  goldRecess: THREE.MeshStandardMaterial;
  alpineGranite: THREE.MeshStandardMaterial;
  pineCards: THREE.MeshStandardMaterial;
};

export function createCoreResources(): CoreSharedResources {
  const leafTex = createBotanicalLeafSpriteTexture();
  const mossTex = createMossTurfTextures();
  const stoneTex = createLimestoneMasonryTextures();

  const limestone = new THREE.MeshStandardMaterial({
    color: 0xf4e8d2,
    map: stoneTex.albedo,
    bumpMap: stoneTex.bump,
    bumpScale: 0.022,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.62,
  });

  const limestoneTrim = new THREE.MeshStandardMaterial({
    color: 0xfff6e6,
    map: stoneTex.albedo,
    bumpMap: stoneTex.bump,
    bumpScale: 0.015,
    roughness: 0.71,
    metalness: 0.03,
    envMapIntensity: 0.68,
  });

  const limestoneShadow = new THREE.MeshStandardMaterial({
    color: 0xcab696,
    map: stoneTex.albedo,
    bumpMap: stoneTex.bump,
    bumpScale: 0.024,
    roughness: 0.85,
    metalness: 0.02,
    envMapIntensity: 0.48,
  });

  const bronzeWindow = new THREE.MeshStandardMaterial({
    color: 0x33271c,
    roughness: 0.34,
    metalness: 0.38,
    envMapIntensity: 0.88,
  });

  const belfryShadow = new THREE.MeshStandardMaterial({
    color: 0x453422,
    roughness: 0.88,
    metalness: 0.05,
    envMapIntensity: 0.32,
  });

  const clockFace = new THREE.MeshStandardMaterial({
    color: 0xf8ecd4,
    emissive: 0x423219,
    emissiveIntensity: 0.16,
    roughness: 0.44,
    metalness: 0.04,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: 0xd5ad5f,
    roughness: 0.22,
    metalness: 0.90,
    envMapIntensity: 1.35,
  });

  const bark = new THREE.MeshStandardMaterial({
    color: 0x463222,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.32,
  });

  const mossTerrain = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mossTex.albedo,
    bumpMap: mossTex.bump,
    bumpScale: 0.038,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.42,
  });

  const leafCards = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafTex,
    alphaTest: 0.40,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  return {
    limestone,
    limestoneTrim,
    limestoneShadow,
    bronzeWindow,
    belfryShadow,
    clockFace,
    brass,
    bark,
    mossTerrain,
    leafCards,
    materials: [
      limestone,
      limestoneTrim,
      limestoneShadow,
      bronzeWindow,
      belfryShadow,
      clockFace,
      brass,
      bark,
      mossTerrain,
      leafCards,
    ],
    textures: [
      leafTex,
      mossTex.albedo,
      mossTex.bump,
      stoneTex.albedo,
      stoneTex.bump,
    ],
  };
}

export function extendSharedResources(core: CoreSharedResources): SharedResources {
  const pineTex = createPineBoughTexture();
  const graniteTex = createAlpineGraniteTextures();
  const marbleTex = createCarraraMarbleTextures();
  const goldTex = createChiseledGoldTextures();

  const antiqueBronze = new THREE.MeshStandardMaterial({
    color: 0x6f5327,
    roughness: 0.31,
    metalness: 0.87,
    envMapIntensity: 1.24,
  });

  const darkTimber = new THREE.MeshStandardMaterial({
    color: 0x5c3e26,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.36,
  });

  const lanternGlass = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    transparent: true,
    opacity: 0.22,
    roughness: 0.08,
    metalness: 0.14,
    envMapIntensity: 1.4,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const beaconCore = new THREE.MeshStandardMaterial({
    color: 0xfffdf2,
    emissive: 0xffdf88,
    emissiveIntensity: 2.25,
    roughness: 0.12,
    metalness: 0.04,
    envMapIntensity: 1.1,
  });

  const beaconHalo = new THREE.MeshStandardMaterial({
    color: 0xffe8aa,
    emissive: 0xffd268,
    emissiveIntensity: 1.55,
    transparent: true,
    opacity: 0.28,
    roughness: 0.2,
    metalness: 0.0,
    depthWrite: false,
  });

  const carraraMarble = new THREE.MeshStandardMaterial({
    color: 0xfbf0df,
    map: marbleTex.albedo,
    bumpMap: marbleTex.bump,
    bumpScale: 0.015,
    roughnessMap: marbleTex.roughness,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
    envMapIntensity: 0.76,
  });

  const carraraMarbleShadow = new THREE.MeshStandardMaterial({
    color: 0xcab89d,
    map: marbleTex.albedo,
    bumpMap: marbleTex.bump,
    bumpScale: 0.019,
    roughnessMap: marbleTex.roughness,
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.50,
  });

  const chiseledGold = new THREE.MeshStandardMaterial({
    color: 0xf7e19c,
    map: goldTex.albedo,
    bumpMap: goldTex.bump,
    bumpScale: 0.015,
    roughnessMap: goldTex.roughness,
    roughness: 0.82,
    metalness: 0.94,
    emissive: 0x2e2006,
    emissiveIntensity: 0.06,
    envMapIntensity: 1.55,
  });

  const goldRecess = new THREE.MeshStandardMaterial({
    color: 0xa67e32,
    map: goldTex.albedo,
    bumpMap: goldTex.bump,
    bumpScale: 0.018,
    roughnessMap: goldTex.roughness,
    roughness: 0.96,
    metalness: 0.90,
    envMapIntensity: 1.18,
  });

  const alpineGranite = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: graniteTex.albedo,
    bumpMap: graniteTex.bump,
    bumpScale: 0.055,
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.03,
    envMapIntensity: 0.56,
  });

  const pineCards = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pineTex,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.80,
    metalness: 0.0,
    envMapIntensity: 0.42,
  });

  return {
    ...core,
    antiqueBronze,
    darkTimber,
    lanternGlass,
    beaconCore,
    beaconHalo,
    carraraMarble,
    carraraMarbleShadow,
    chiseledGold,
    goldRecess,
    alpineGranite,
    pineCards,
    materials: [
      ...core.materials,
      antiqueBronze,
      darkTimber,
      lanternGlass,
      beaconCore,
      beaconHalo,
      carraraMarble,
      carraraMarbleShadow,
      chiseledGold,
      goldRecess,
      alpineGranite,
      pineCards,
    ],
    textures: [
      ...core.textures,
      pineTex,
      graniteTex.albedo,
      graniteTex.bump,
      marbleTex.albedo,
      marbleTex.bump,
      marbleTex.roughness,
      goldTex.albedo,
      goldTex.bump,
      goldTex.roughness,
    ],
  };
}

export function createSharedResources(): SharedResources {
  return extendSharedResources(createCoreResources());
}
