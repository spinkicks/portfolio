import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createBsaEmblem3D } from "./bsaEmblem3D";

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
const Z_MIN = 0.405;
const Z_MAX = 0.876;
const Y_MIN = -1.375;
const Y_MAX = 1.375;
const X_WINDOW_MAX = 0.764;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function maxHalfWidthAtZ(z: number, margin = 0.058): number {
  return Math.max(0.04, Math.min(X_WINDOW_MAX, z - margin));
}

/** Deterministic PRNG (Mulberry32) so every leaf, rock stratum, and stone course is repeatable. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fast deterministic 2D tileable hash for seamless procedural FBM textures. */
function hash2Tile(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2Tile(u: number, v: number, period: number, seed: number): number {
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

function fbmTile(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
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
 * 1. Ultra-Lush 256x256 RGBA Alpha-Cutout Botanical Leaf-Sprig Cluster.
 * Paints 108 tightly layered miniature oak/laurel leaves forming a plush, velvety
 * domed cluster core with softly feathered individual leaf edges (zero scratchy holes!).
 */
function createBotanicalLeafSpriteTexture(): THREE.DataTexture {
  const size = 256;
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
    const pad = Math.ceil(Math.max(len, wid) + 3);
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
    const rad = rng() * 52;
    const cx = 128 + Math.cos(ang) * rad;
    const cy = 132 + Math.sin(ang) * rad * 0.92;
    paintLeaf(
      cx,
      cy,
      20 + rng() * 11,
      11 + rng() * 5,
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
    const rad = 16 + rng() * 72;
    const cx = 128 + Math.cos(ang) * rad;
    const cy = 126 + Math.sin(ang) * rad * 0.92;
    paintLeaf(
      cx,
      cy,
      16 + rng() * 9.5,
      8.5 + rng() * 4.2,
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
    const rad = 10 + rng() * 76;
    const cx = 122 + Math.cos(ang) * rad;
    const cy = 116 + Math.sin(ang) * rad * 0.88;
    const sunBoost = cy < 134 ? 1.07 : 0.92;
    paintLeaf(
      cx,
      cy,
      13.5 + rng() * 8,
      7 + rng() * 3.4,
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
 * 2. Photorealistic 256x256 RGBA Alpha-Cutout Alpine Conifer Pine-Needle Bough Spray.
 * Paints lush feathery spruce needle sprays radiating from dark conifer twigs for Chamber 3!
 */
function createPineBoughTexture(): THREE.DataTexture {
  const size = 256;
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
    [128, 138, 128, 22],
    [128, 136, 48, 56],
    [128, 136, 208, 56],
    [128, 138, 28, 128],
    [128, 138, 228, 128],
    [128, 140, 52, 198],
    [128, 140, 204, 198],
    [128, 142, 128, 218],
  ];

  for (const [x0, y0, x1, y1] of branches) {
    drawStroke(x0, y0, x1, y1, 2.8, 52, 36, 22, 38, 28, 18);
  }

  for (let pass = 0; pass < 2; pass++) {
    const isSunlit = pass === 1;
    for (const [x0, y0, x1, y1] of branches) {
      const bAng = Math.atan2(y1 - y0, x1 - x0);
      const count = isSunlit ? 22 : 30;
      for (let i = 0; i < count; i++) {
        const t = 0.05 + (i / count) * 0.93;
        const ox = lerp(x0, x1, t) + (rng() - 0.5) * 4.5;
        const oy = lerp(y0, y1, t) + (rng() - 0.5) * 4.5;
        for (const side of [-1, 1]) {
          const spread = (0.36 + rng() * 0.58) * side;
          const nLen = (19 + (1 - t * 0.35) * 21) * (0.78 + rng() * 0.44);
          const nx = ox + Math.cos(bAng + spread) * nLen;
          const ny = oy + Math.sin(bAng + spread) * nLen;
          if (isSunlit) {
            drawStroke(ox, oy, nx, ny, 2.1, 46, 94, 44, 130, 176, 80);
          } else {
            drawStroke(ox, oy, nx, ny, 2.9, 16, 46, 22, 34, 78, 38);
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
 * 3. Procedural 256x256 seamless velvety moss/turf Albedo + Bump DataTextures.
 */
function createMossTurfTextures(): { albedo: THREE.DataTexture; bump: THREE.DataTexture } {
  const size = 256;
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
 * 4. Procedural 256x256 Finely Dressed Warm Texas Coursed Ashlar Limestone Albedo + Bump.
 */
function createLimestoneMasonryTextures(): { albedo: THREE.DataTexture; bump: THREE.DataTexture } {
  const size = 256;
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
 * 5. Procedural 256x256 Rough-Hewn Alpine Granite Crag Albedo + Bump DataTextures.
 */
function createAlpineGraniteTextures(): { albedo: THREE.DataTexture; bump: THREE.DataTexture } {
  const size = 256;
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
 * 6. Procedural 256x256 Veined Warm Carrara/Travertine Museum Marble Albedo + Bump + Roughness.
 * Generates honed ivory-cream marble interlaced with domain-warped taupe & honey-gold mineral veins.
 */
function createCarraraMarbleTextures(): {
  albedo: THREE.DataTexture;
  bump: THREE.DataTexture;
  roughness: THREE.DataTexture;
} {
  const size = 256;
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
 * 7. Procedural 256x256 Anisotropic Chiseled 24k Museum Gold Leaf Albedo + Bump + Roughness.
 * Creates fine longitudinal chased/burnished gold micro-grain with rich warm gilded patina.
 */
function createChiseledGoldTextures(): {
  albedo: THREE.DataTexture;
  bump: THREE.DataTexture;
  roughness: THREE.DataTexture;
} {
  const size = 256;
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

function clampGeometryToAlcove(geo: THREE.BufferGeometry, margin = 0.058): void {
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
function applyBoxUVs(geo: THREE.BufferGeometry, uvScale: number): void {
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
 * Cylindrical UV projection for circular ashlar towers (e.g. Coastal Lighthouse)
 * so horizontal limestone courses wrap seamlessly around the tapered drum.
 */
function applyCylindricalUVs(
  geo: THREE.BufferGeometry,
  centerX: number,
  centerZ: number,
  repeatU: number,
  scaleV: number
): void {
  const pos = geo.getAttribute("position");
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - centerX;
    const dy = pos.getY(i);
    const dz = pos.getZ(i) - centerZ;
    const theta = Math.atan2(dx, dz); // [-PI, PI]
    uvs[i * 2] = (theta / (Math.PI * 2) + 0.5) * repeatU;
    uvs[i * 2 + 1] = dy * scaleV;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

/**
 * Builds a smooth tapered organic spline branch (CatmullRomCurve3) for gnarled
 * coastal live-oaks and sculptural miniature trees.
 */
function addCurvedLimb(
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

function mergeAndDispose(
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

function addBoxPart(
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

function addCylPart(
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

function addLimb(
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
 * Builds a true 3D classical limestone facade wall punched with semicircular arched bays
 * (used for the UT Austin Main Building colonnade portico & the open-arch Carillon Belfry!).
 */
function createArchedWallGeometry(
  width: number,
  height: number,
  depth: number,
  archCount: number,
  archW: number,
  archSpringY: number,
  archBaseY: number
): THREE.BufferGeometry {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, -halfH);
  shape.lineTo(halfW, -halfH);
  shape.lineTo(halfW, halfH);
  shape.lineTo(-halfW, halfH);
  shape.closePath();

  const totalSpan = width * 0.84;
  const pitch = totalSpan / archCount;
  const startX = -totalSpan * 0.5 + pitch * 0.5;
  const r = archW * 0.5;

  for (let i = 0; i < archCount; i++) {
    const cx = startX + i * pitch;
    const hole = new THREE.Path();
    hole.moveTo(cx - r, archBaseY);
    hole.lineTo(cx - r, archSpringY);
    hole.absarc(cx, archSpringY, r, Math.PI, 0, true);
    hole.lineTo(cx + r, archBaseY);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Plush 3-Plane Star Botanical Foliage Cluster (6 tris: 0°, 60°, 120° with gentle organic pitch).
 * Soft spherical/upward normals yield rich velvety sunlit canopy volume from every viewing angle!
 */
function createTriCardGeometry(): THREE.BufferGeometry {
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
 * True Carved 16-Flute Classical Marble Column Drum (concave semicircular vertical flutes
 * separated by crisp fillets, terminating cleanly in rounded apophyge hollows at top & bottom,
 * with subtle carved-flute ambient occlusion baked into vertex colors!).
 */
function createFlutedColumnGeometry(
  rOuter: number,
  height: number,
  fluteCount = 16,
  segsPerFlute = 10,
  heightSegs = 12,
  fluteDepth = 0.021
): THREE.BufferGeometry {
  const radialSegs = fluteCount * segsPerFlute;
  const cols = radialSegs + 1;
  const rows = heightSegs + 1;
  const positions = new Float32Array(rows * cols * 3);
  const colors = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const ty = iy / heightSegs;
    const y = (ty - 0.5) * height;
    // Rounded Greek/Roman flute terminations (apophyge) at top & bottom 8% of shaft
    const vMask = smoothstep(0.025, 0.10, ty) * smoothstep(0.975, 0.90, ty);
    // Subtle classical entasis taper
    const entasis = 1.0 + Math.sin(ty * Math.PI) * 0.012 - ty * 0.022;
    // Gentle capital/base overhang shadow at very top and bottom of shaft
    const endAO = 0.88 + 0.12 * smoothstep(0.0, 0.12, ty) * smoothstep(1.0, 0.88, ty);

    for (let ix = 0; ix <= radialSegs; ix++) {
      const ang = (ix / radialSegs) * Math.PI * 2;
      const fLocal = (ix % segsPerFlute) / segsPerFlute;
      let channel = 0;
      if (fLocal > 0.13 && fLocal < 0.87) {
        const s = (fLocal - 0.13) / 0.74;
        channel = Math.sin(s * Math.PI);
      }
      const depthHere = channel * vMask;
      const r = rOuter * entasis - fluteDepth * depthHere;
      const vIdx = iy * cols + ix;
      positions[vIdx * 3] = Math.sin(ang) * r;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = Math.cos(ang) * r;
      uvs[vIdx * 2] = (ix / radialSegs) * 2.0;
      uvs[vIdx * 2 + 1] = ty * 1.3;

      // Carved flute ambient occlusion: deep concave channel softly shaded, crisp arris bright!
      const fluteAO = lerp(1.02, 0.76, Math.pow(depthHere, 1.15)) * endAO;
      colors[vIdx * 3] = fluteAO;
      colors[vIdx * 3 + 1] = fluteAO * 0.992;
      colors[vIdx * 3 + 2] = fluteAO * 0.978;
    }
  }

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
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

/**
 * Jewelry-Grade Sculpted 3D Double-Curved Veined Bay-Laurel Leaf Geometry.
 * Solid front & back surfaces with raised central midrib ridge, gentle transverse cupping,
 * graceful longitudinal arch, subtle chevron lateral veins, and razor-crisp gilded edges!
 */
function createSculptedLaurelLeafGeometry(
  length: number,
  width: number,
  arch = 0.024,
  cupDepth = 0.011
): THREE.BufferGeometry {
  const nLen = 8;
  const nCross = 4; // 5 cross-section verts: s in [-1, -0.5, 0, +0.5, +1]
  const cols = nCross + 1;
  const rows = nLen + 1;
  const faceVerts = rows * cols;
  const totalVerts = faceVerts * 2;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices: number[] = [];

  for (let iy = 0; iy <= nLen; iy++) {
    const u = iy / nLen;
    // Classical lanceolate bay-laurel outline (narrow petiole, full mid-blade, acuminate point)
    const widthEnv = Math.pow(Math.sin(Math.pow(u, 0.76) * Math.PI), 0.86);
    const halfW = width * 0.5 * widthEnv;
    const y = u * length;
    // Graceful longitudinal arch (rises forward slightly near base, curls smoothly back at tip)
    const zArch = arch * (u * 0.32 - u * u * 1.05);
    const lenSin = Math.sin(u * Math.PI);

    for (let ix = 0; ix <= nCross; ix++) {
      const s = (ix / nCross) * 2 - 1; // [-1, +1]
      const x = s * halfW;
      const absS = Math.abs(s);
      const bladeMask = Math.max(0, 1 - s * s);

      // Transverse blade cupping + raised central midrib ridge + delicate lateral vein ripples
      const cup = cupDepth * (bladeMask - 0.35) * lenSin;
      const midrib = Math.exp(-s * s * 22) * (width * 0.11) * (1 - u * 0.55) * Math.pow(lenSin, 0.45);
      const vein =
        Math.sin((u * 5.8 - absS * 1.9) * Math.PI) *
        (width * 0.026) *
        bladeMask *
        lenSin;
      // Solid gilded thickness tapering smoothly to crisp edges (zero paper-thin artifacts!)
      const halfThick = width * 0.068 * Math.pow(bladeMask, 0.55) * Math.pow(lenSin, 0.5);

      const zTop = zArch + cup + midrib + vein + halfThick;
      const zBot = zArch + cup - halfThick * 0.85;

      const uvX = 0.5 + s * 0.46;
      const uvY = u;

      // Top face vertex
      const topIdx = iy * cols + ix;
      positions[topIdx * 3] = x;
      positions[topIdx * 3 + 1] = y;
      positions[topIdx * 3 + 2] = zTop;
      uvs[topIdx * 2] = uvX;
      uvs[topIdx * 2 + 1] = uvY;

      // Bottom face vertex
      const botIdx = faceVerts + topIdx;
      positions[botIdx * 3] = x;
      positions[botIdx * 3 + 1] = y;
      positions[botIdx * 3 + 2] = zBot;
      uvs[botIdx * 2] = uvX;
      uvs[botIdx * 2 + 1] = uvY;
    }
  }

  for (let iy = 0; iy < nLen; iy++) {
    for (let ix = 0; ix < nCross; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + (ix + 1);
      const d = (iy + 1) * cols + ix;
      // Top surface (+Z outward)
      indices.push(a, b, c, a, c, d);
      // Bottom surface (-Z outward)
      const ba = faceVerts + a;
      const bb = faceVerts + b;
      const bc = faceVerts + c;
      const bd = faceVerts + d;
      indices.push(ba, bc, bb, ba, bd, bc);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lofts a solid beveled 3D gold ribbon strip along a 3D CatmullRom spline with stable
 * camera-facing normal orientation (zero twist glitches!) and optional swallowtail V-notch tip.
 */
function addSculptedRibbonStrip(
  parts: THREE.BufferGeometry[],
  pts: [number, number, number][],
  widthFn: (t: number) => number,
  thickness: number,
  segs = 22,
  swallowtail = false
): void {
  const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs);

  // 8-point rounded-bevel ribbon cross-section in local (widthDir, normalDir)
  const profile: [number, number][] = [
    [-1.0, 0.0],
    [-0.86, 0.88],
    [0.0, 1.0],
    [0.86, 0.88],
    [1.0, 0.0],
    [0.86, -0.88],
    [0.0, -1.0],
    [-0.86, -0.88],
  ];
  const ringCount = profile.length;
  const ringStride = ringCount + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const p = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const prevNormal = new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3();
  const norm = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tang).normalize();

    // Parallel-transport stable ribbon normal seeded along +Z
    norm.copy(prevNormal).addScaledVector(tang, -prevNormal.dot(tang));
    if (norm.lengthSq() < 1e-5) {
      norm.set(0, 1, 0).addScaledVector(tang, -tang.y);
    }
    norm.normalize();
    prevNormal.copy(norm);
    side.crossVectors(tang, norm).normalize();

    const halfW = widthFn(t) * 0.5;
    const halfT = thickness * 0.5;

    for (let j = 0; j <= ringCount; j++) {
      const [px, pz] = profile[j % ringCount];
      // Optional crisp classical swallowtail V-cut notch at the ribbon tip
      let tipPull = 0;
      if (swallowtail && t > 0.78) {
        const notchFactor = (t - 0.78) / 0.22;
        const centerProx = Math.max(0, 1 - Math.abs(px));
        tipPull = -notchFactor * centerProx * halfW * 1.45;
      }

      const vx = p.x + side.x * (px * halfW) + norm.x * (pz * halfT) + tang.x * tipPull;
      const vy = p.y + side.y * (px * halfW) + norm.y * (pz * halfT) + tang.y * tipPull;
      const vz = p.z + side.z * (px * halfW) + norm.z * (pz * halfT) + tang.z * tipPull;
      positions.push(vx, vy, vz);
      uvs.push(j / ringCount, t * 3.0);
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < ringCount; j++) {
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

/**
 * High-resolution 32x22 silky-smooth trapezoidal rolling velvety moss terrarium hill mesh
 * with grounded cutaway front skirt flush to y = -1.375.
 */
function buildTerrariumTerrain(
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

type FoliageCardSpec = {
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

function createFoliageCardsMesh(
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

function foliageCardTint(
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
// Shared PBR Materials & Procedural Texture Registry
// ============================================================================

type SharedResources = {
  limestone: THREE.MeshStandardMaterial;
  limestoneTrim: THREE.MeshStandardMaterial;
  limestoneShadow: THREE.MeshStandardMaterial;
  bronzeWindow: THREE.MeshStandardMaterial;
  belfryShadow: THREE.MeshStandardMaterial;
  clockFace: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  antiqueBronze: THREE.MeshStandardMaterial;
  darkTimber: THREE.MeshStandardMaterial;
  lanternGlass: THREE.MeshStandardMaterial;
  beaconCore: THREE.MeshStandardMaterial;
  beaconHalo: THREE.MeshStandardMaterial;
  carraraMarble: THREE.MeshStandardMaterial;
  carraraMarbleShadow: THREE.MeshStandardMaterial;
  chiseledGold: THREE.MeshStandardMaterial;
  goldRecess: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  mossTerrain: THREE.MeshStandardMaterial;
  alpineGranite: THREE.MeshStandardMaterial;
  leafCards: THREE.MeshStandardMaterial;
  pineCards: THREE.MeshStandardMaterial;
  materials: THREE.Material[];
  textures: THREE.Texture[];
};

function createSharedResources(): SharedResources {
  const leafTex = createBotanicalLeafSpriteTexture();
  const pineTex = createPineBoughTexture();
  const mossTex = createMossTurfTextures();
  const stoneTex = createLimestoneMasonryTextures();
  const graniteTex = createAlpineGraniteTextures();
  const marbleTex = createCarraraMarbleTextures();
  const goldTex = createChiseledGoldTextures();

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

  const antiqueBronze = new THREE.MeshStandardMaterial({
    color: 0x6f5327,
    roughness: 0.31,
    metalness: 0.87,
    envMapIntensity: 1.24,
  });

  const darkTimber = new THREE.MeshStandardMaterial({
    color: 0x5c3e26,
    bumpMap: graniteTex.bump,
    bumpScale: 0.016,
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

  const bark = new THREE.MeshStandardMaterial({
    color: 0x463222,
    bumpMap: graniteTex.bump,
    bumpScale: 0.025,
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

  const leafCards = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafTex,
    alphaTest: 0.40,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.45,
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
    limestone,
    limestoneTrim,
    limestoneShadow,
    bronzeWindow,
    belfryShadow,
    clockFace,
    brass,
    antiqueBronze,
    darkTimber,
    lanternGlass,
    beaconCore,
    beaconHalo,
    carraraMarble,
    carraraMarbleShadow,
    chiseledGold,
    goldRecess,
    bark,
    mossTerrain,
    alpineGranite,
    leafCards,
    pineCards,
    materials: [
      limestone,
      limestoneTrim,
      limestoneShadow,
      bronzeWindow,
      belfryShadow,
      clockFace,
      brass,
      antiqueBronze,
      darkTimber,
      lanternGlass,
      beaconCore,
      beaconHalo,
      carraraMarble,
      carraraMarbleShadow,
      chiseledGold,
      goldRecess,
      bark,
      mossTerrain,
      alpineGranite,
      leafCards,
      pineCards,
    ],
    textures: [
      leafTex,
      pineTex,
      mossTex.albedo,
      mossTex.bump,
      stoneTex.albedo,
      stoneTex.bump,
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

// ============================================================================
// Chamber 0 — Museum-Grade 1:1 UT Austin Tower & Live-Oak Terrarium (Concept F)
// ============================================================================

function buildChamber0UTAustin(
  root: THREE.Group,
  res: SharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[]
): { oakSwayGroup: THREE.Group } {
  const tz = 0.61;

  // 1. Silky High-Res 32x22 Velvety Moss Rolling Hills with Winding Sunlit Stone-Moss Trail
  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const baseSlope = -1.19 + distFront * 0.44;
    const sideHills = Math.pow(Math.abs(x), 1.38) * 0.38 * (0.55 + 0.45 * distFront);
    const pathX = Math.sin((z - 0.68) * 6.2) * 0.10 - 0.04;
    const pathDist = Math.abs(x - pathX);
    const pathGroove = Math.exp(-pathDist * pathDist * 28) * 0.036 * (1 - distFront * 0.4);
    const bumps =
      Math.sin(x * 7.5 + 0.4) * Math.cos(z * 8.6) * 0.032 +
      Math.sin(x * 13.0 - z * 11.0) * 0.015;
    return baseSlope + sideHills - pathGroove + bumps;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, z, _tx, tzNorm) => {
    const pathX = Math.sin((z - 0.68) * 6.2) * 0.10 - 0.04;
    const pathDist = Math.abs(x - pathX);
    if (pathDist < 0.084 && z > 0.70) {
      return tzNorm > 0.82 ? 0x8b8e50 : 0xc0ae6d;
    }
    if (tzNorm > 0.76) {
      return x < -0.15 ? 0x4f7632 : 0x3b5c26;
    }
    if (y > -0.82 && x < 0.24) return 0xc4da72;
    if (y > -0.96) return 0x8ab046;
    if (Math.abs(x) > 0.42) return 0x588032;
    return 0x6d963a;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Museum-Grade Architectural UT Austin Tower & Arched Main Building (y = -0.84 to +1.14)
  const stoneParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];
  const shadowStoneParts: THREE.BufferGeometry[] = [];
  const brassParts: THREE.BufferGeometry[] = [];
  const clockFaceParts: THREE.BufferGeometry[] = [];
  const belfryCoreParts: THREE.BufferGeometry[] = [];

  // Ceremonial multi-tier front limestone staircase with side cheek-walls descending onto the mossy trail
  addBoxPart(shadowStoneParts, 0.50, 0.042, 0.16, 0, -0.842, tz + 0.125);
  addBoxPart(stoneParts, 0.42, 0.038, 0.135, 0, -0.806, tz + 0.112);
  addBoxPart(trimParts, 0.34, 0.034, 0.11, 0, -0.772, tz + 0.098);
  addBoxPart(trimParts, 0.28, 0.028, 0.085, 0, -0.744, tz + 0.088);
  // Stairway cheek walls
  for (const s of [-1, 1]) {
    addBoxPart(trimParts, 0.028, 0.095, 0.11, s * 0.165, -0.785, tz + 0.125);
  }

  // Main Building Classical Base + Flanking Wing Pavilions (w = 0.68, d = 0.23, y = -0.79 to -0.43)
  addBoxPart(stoneParts, 0.66, 0.35, 0.22, 0, -0.615, tz);
  addBoxPart(shadowStoneParts, 0.69, 0.055, 0.245, 0, -0.768, tz); // grounded ashlar water-table base
  addBoxPart(trimParts, 0.70, 0.036, 0.258, 0, -0.432, tz); // projecting classical cornice
  addBoxPart(shadowStoneParts, 0.68, 0.018, 0.242, 0, -0.455, tz); // cornice bed molding

  // Main Building Wing Rooftop Balustraded Parapets (real individual carved stone balusters!)
  addBoxPart(trimParts, 0.67, 0.014, 0.23, 0, -0.376, tz); // parapet coping handrail
  for (const bx of [-0.31, -0.26, -0.21, 0.21, 0.26, 0.31]) {
    addBoxPart(trimParts, 0.012, 0.042, 0.014, bx, -0.402, tz + 0.106);
  }
  for (const px of [-0.33, -0.175, 0.175, 0.33]) {
    addBoxPart(trimParts, 0.03, 0.055, 0.03, px, -0.398, tz + 0.105);
  }

  // REAL 3D Semicircular Arched Main Building Central Portico Colonnade (3 grand arched openings!)
  const porticoW = 0.28;
  const porticoH = 0.27;
  const porticoArchedWall = createArchedWallGeometry(
    porticoW,
    porticoH,
    0.036,
    3,
    0.056,
    0.012,
    -0.135
  );
  porticoArchedWall.translate(0, -0.60, tz + 0.128);
  trimParts.push(porticoArchedWall);
  // Deep shaded arched portico loggia backing
  addBoxPart(belfryCoreParts, 0.24, 0.22, 0.025, 0, -0.62, tz + 0.102);
  // Portico classical entablature & triangular/stepped pediment crown
  addBoxPart(trimParts, 0.315, 0.03, 0.072, 0, -0.455, tz + 0.125);
  addBoxPart(stoneParts, 0.26, 0.024, 0.058, 0, -0.428, tz + 0.122);
  // 4 fluted classical portico pilasters with molded bases & capitals
  for (const cx of [-0.118, -0.042, 0.042, 0.118]) {
    addCylPart(trimParts, 0.011, 0.0125, 0.24, 10, cx, -0.60, tz + 0.148);
    addBoxPart(trimParts, 0.024, 0.016, 0.024, cx, -0.722, tz + 0.148); // column base
    addBoxPart(trimParts, 0.024, 0.016, 0.024, cx, -0.478, tz + 0.148); // column capital
  }

  // Main Building Wing Window Reveals with Protruding Carved Sills & Lintels!
  for (const wx of [-0.26, -0.195, 0.195, 0.26]) {
    for (const wy of [-0.555, -0.675]) {
      addBoxPart(trimParts, 0.046, 0.011, 0.018, wx, wy - 0.042, tz + 0.115); // protruding sill
      addBoxPart(trimParts, 0.046, 0.011, 0.016, wx, wy + 0.042, tz + 0.114); // carved lintel
      addBoxPart(trimParts, 0.006, 0.078, 0.012, wx, wy, tz + 0.113); // slender vertical center mullion
    }
  }

  // Stepped Beaux-Arts Transition Pedestal beneath Tower Shaft (y = -0.39 to -0.26)
  addBoxPart(stoneParts, 0.45, 0.135, 0.26, 0, -0.325, tz);
  addBoxPart(trimParts, 0.485, 0.032, 0.285, 0, -0.256, tz);
  addBoxPart(shadowStoneParts, 0.465, 0.016, 0.27, 0, -0.278, tz);

  // Monumental UT Austin Tower Shaft (y = -0.24 to +0.55, w = 0.39, d = 0.245)
  const shaftW = 0.39;
  const shaftD = 0.245;
  const shaftH = 0.795;
  const shaftY = 0.155;
  // Recessed inner core wall so window bays have REAL 3D depth (0.026 deep!)
  addBoxPart(stoneParts, shaftW - 0.022, shaftH, shaftD - 0.022, 0, shaftY, tz);

  // Prominent Fluted Corner Piers & Intermediate Vertical Limestone Pilasters (front +Z)
  const frontPiers: [number, number][] = [
    [-0.174, 0.056],
    [-0.090, 0.024],
    [0.0, 0.024],
    [0.090, 0.024],
    [0.174, 0.056],
  ];
  for (const [px, pw] of frontPiers) {
    addBoxPart(trimParts, pw, shaftH, 0.032, px, shaftY, tz + shaftD * 0.5 + 0.002);
    // Subtle outer vertical fluting rib down the center of each pilaster
    addBoxPart(stoneParts, pw * 0.38, shaftH, 0.008, px, shaftY, tz + shaftD * 0.5 + 0.019);
  }
  // Fine vertical stone center mullions dividing all 4 front window channels into paired Beaux-Arts lancets!
  const frontBays = [-0.131, -0.045, 0.045, 0.131];
  for (const bx of frontBays) {
    addBoxPart(trimParts, 0.006, shaftH - 0.04, 0.012, bx, shaftY, tz + shaftD * 0.5 - 0.001);
  }
  // Sculpted horizontal stone spandrel panels & projecting window sills across all 10 floors (front + sides)
  for (let row = 0; row < 10; row++) {
    const sy = -0.172 + row * 0.072;
    addBoxPart(shadowStoneParts, shaftW - 0.04, 0.018, 0.022, 0, sy, tz + shaftD * 0.5 - 0.001);
    addBoxPart(trimParts, shaftW - 0.05, 0.007, 0.026, 0, sy + 0.01, tz + shaftD * 0.5 + 0.002); // sill lip
  }

  // Side Vertical Stone Piers, Flutes & Spandrels (+-X)
  const sidePiers: [number, number][] = [
    [-0.106, 0.048],
    [-0.036, 0.02],
    [0.036, 0.02],
    [0.106, 0.048],
  ];
  const sideBays = [-0.071, 0.0, 0.071];
  for (const side of [-1, 1]) {
    for (const [pzOff, pd] of sidePiers) {
      addBoxPart(trimParts, 0.028, shaftH, pd, side * (shaftW * 0.5 + 0.001), shaftY, tz + pzOff);
    }
    for (const bz of sideBays) {
      addBoxPart(trimParts, 0.012, shaftH - 0.04, 0.006, side * (shaftW * 0.5 - 0.001), shaftY, tz + bz);
    }
    for (let row = 0; row < 9; row++) {
      const sy = -0.165 + row * 0.076;
      addBoxPart(shadowStoneParts, 0.02, 0.016, shaftD - 0.04, side * (shaftW * 0.5 - 0.001), sy, tz);
    }
  }

  // Horizontal Limestone Belt Courses framing shaft base & top
  addBoxPart(trimParts, shaftW + 0.032, 0.026, shaftD + 0.032, 0, -0.212, tz);
  addBoxPart(trimParts, shaftW + 0.032, 0.026, shaftD + 0.032, 0, 0.516, tz);

  // Observation Deck Overhanging Cornice with Carved 3D Dentil Blocks & Open Stone Balustrade (y = +0.55..+0.66)
  addBoxPart(trimParts, 0.455, 0.034, 0.305, 0, 0.568, tz); // crowning deck cornice slab
  addBoxPart(shadowStoneParts, 0.42, 0.02, 0.278, 0, 0.542, tz); // cornice bed shadow
  // Individual carved 3D dentil blocks under the observation deck cornice (front + sides!)
  for (let d = -6; d <= 6; d++) {
    addBoxPart(trimParts, 0.014, 0.016, 0.018, d * 0.032, 0.544, tz + 0.142);
  }
  for (const s of [-1, 1]) {
    for (let d = -3; d <= 3; d++) {
      addBoxPart(trimParts, 0.018, 0.016, 0.014, s * 0.215, 0.544, tz + d * 0.036);
    }
  }
  // Open Observation Deck Balustrade Railing (top rail + base curb + individual balusters!)
  addBoxPart(trimParts, 0.43, 0.014, 0.285, 0, 0.635, tz); // balustrade handrail
  addBoxPart(stoneParts, 0.42, 0.018, 0.275, 0, 0.592, tz); // base plinth
  for (let b = -5; b <= 5; b++) {
    addCylPart(trimParts, 0.0055, 0.0065, 0.036, 6, b * 0.034, 0.614, tz + 0.132);
  }
  // 4 Sculpted Corner Observation-Deck Turret Piers with Turned Stone Urn Finials
  for (const fx of [-0.205, 0.205]) {
    for (const fz of [-0.132, 0.132]) {
      addBoxPart(trimParts, 0.042, 0.088, 0.042, fx, 0.625, tz + fz);
      addCylPart(trimParts, 0.016, 0.02, 0.024, 10, fx, 0.68, tz + fz);
      const urnBall = new THREE.SphereGeometry(0.014, 10, 8);
      urnBall.translate(fx, 0.698, tz + fz);
      trimParts.push(urnBall);
    }
  }

  // Ornate Clock Attic Tier (y = +0.63 to +0.84, w = 0.31, d = 0.22)
  addBoxPart(stoneParts, 0.31, 0.205, 0.22, 0, 0.735, tz);
  for (const cx of [-0.145, 0.145]) {
    for (const cz of [-0.10, 0.10]) {
      addBoxPart(trimParts, 0.044, 0.22, 0.044, cx, 0.74, tz + cz);
      const capPyr = new THREE.ConeGeometry(0.026, 0.034, 4);
      capPyr.rotateY(Math.PI * 0.25);
      capPyr.translate(cx, 0.867, tz + cz);
      trimParts.push(capPyr);
    }
  }
  addBoxPart(trimParts, 0.345, 0.03, 0.252, 0, 0.842, tz);

  // Museum-Grade Ornate Circular Clock Medallion (48-seg CNC gilded bezel + 12 radial hour ticks!)
  const clockY = 0.746;
  const frontClockZ = tz + 0.116;
  const stoneFrame = new THREE.CylinderGeometry(0.075, 0.079, 0.018, 32);
  stoneFrame.rotateX(Math.PI * 0.5);
  stoneFrame.translate(0, clockY, frontClockZ - 0.004);
  trimParts.push(stoneFrame);

  const frontBezel = new THREE.TorusGeometry(0.064, 0.01, 14, 44);
  frontBezel.translate(0, clockY, frontClockZ + 0.007);
  brassParts.push(frontBezel);

  const innerGoldRim = new THREE.TorusGeometry(0.055, 0.0035, 10, 36);
  innerGoldRim.translate(0, clockY, frontClockZ + 0.008);
  brassParts.push(innerGoldRim);

  const frontDial = new THREE.CylinderGeometry(0.058, 0.058, 0.01, 32);
  frontDial.rotateX(Math.PI * 0.5);
  frontDial.translate(0, clockY, frontClockZ + 0.002);
  clockFaceParts.push(frontDial);

  // 12 precision gilded hour markers around the clock dial
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    const isCard = h % 3 === 0;
    addBoxPart(
      brassParts,
      isCard ? 0.0045 : 0.003,
      isCard ? 0.011 : 0.0075,
      0.005,
      Math.cos(a) * 0.044,
      clockY + Math.sin(a) * 0.044,
      frontClockZ + 0.009,
      0,
      0,
      a - Math.PI * 0.5
    );
  }
  addCylPart(brassParts, 0.0075, 0.0075, 0.014, 12, 0, clockY, frontClockZ + 0.01, Math.PI * 0.5);
  // Carved limestone scroll pediment ornament crowning the clock medallion
  addBoxPart(trimParts, 0.064, 0.02, 0.02, 0, clockY + 0.076, frontClockZ - 0.002);

  // Side Clock Medallions (+-X)
  for (const s of [-1, 1]) {
    const sBezel = new THREE.TorusGeometry(0.05, 0.008, 12, 32);
    sBezel.rotateY(Math.PI * 0.5);
    sBezel.translate(s * 0.16, clockY, tz);
    brassParts.push(sBezel);
    const sDial = new THREE.CylinderGeometry(0.046, 0.046, 0.008, 24);
    sDial.rotateZ(Math.PI * 0.5);
    sDial.translate(s * 0.157, clockY, tz);
    clockFaceParts.push(sDial);
  }

  // Tall Open-Arch Carillon Belfry Colonnade (y = +0.85 to +1.09) with Hanging Golden Carillon Bell!
  addBoxPart(belfryCoreParts, 0.135, 0.20, 0.105, 0, 0.96, tz);
  // True semicircular arched belfry facades on front (+Z), back (-Z), and both sides (+-X)!
  const belfryFrontArch = createArchedWallGeometry(0.22, 0.205, 0.026, 3, 0.042, 0.048, -0.095);
  belfryFrontArch.translate(0, 0.96, tz + 0.074);
  trimParts.push(belfryFrontArch);

  const belfryBackArch = createArchedWallGeometry(0.22, 0.205, 0.026, 3, 0.042, 0.048, -0.095);
  belfryBackArch.translate(0, 0.96, tz - 0.074);
  trimParts.push(belfryBackArch);

  for (const s of [-1, 1]) {
    const sideArch = createArchedWallGeometry(0.175, 0.205, 0.024, 2, 0.046, 0.048, -0.095);
    sideArch.rotateY(Math.PI * 0.5);
    sideArch.translate(s * 0.098, 0.96, tz);
    trimParts.push(sideArch);
  }
  // Slender fluted belfry columns accentuating the arch piers
  for (const bx of [-0.098, -0.032, 0.032, 0.098]) {
    addCylPart(trimParts, 0.01, 0.011, 0.195, 10, bx, 0.958, tz + 0.088);
  }
  // Miniature golden carillon bell gleaming subtly inside the center belfry arch!
  const bellProfile = [
    new THREE.Vector2(0.001, 0.055),
    new THREE.Vector2(0.012, 0.052),
    new THREE.Vector2(0.016, 0.028),
    new THREE.Vector2(0.026, 0.006),
    new THREE.Vector2(0.03, 0.0),
    new THREE.Vector2(0.024, 0.0),
  ];
  const bellGeo = new THREE.LatheGeometry(bellProfile, 16);
  bellGeo.translate(0, 0.93, tz + 0.058);
  brassParts.push(bellGeo);

  // Finely Stepped Beaux-Arts Crowning Cornice & Attic Cap (y = +1.06 to +1.14)
  addBoxPart(trimParts, 0.26, 0.032, 0.205, 0, 1.076, tz);
  addBoxPart(shadowStoneParts, 0.238, 0.016, 0.186, 0, 1.054, tz);
  addBoxPart(stoneParts, 0.205, 0.038, 0.16, 0, 1.106, tz);
  addBoxPart(trimParts, 0.145, 0.022, 0.115, 0, 1.132, tz);

  // Merge stone groups with refined horizontal ashlar masonry box-UVs
  const stoneGeo = mergeAndDispose(stoneParts, { boxUvScale: 3.25 });
  const trimGeo = mergeAndDispose(trimParts, { boxUvScale: 3.25 });
  const shadowStoneGeo = mergeAndDispose(shadowStoneParts, { boxUvScale: 3.25 });
  const brassGeo = mergeAndDispose(brassParts);
  const clockGeo = mergeAndDispose(clockFaceParts);
  const belfryCoreGeo = mergeAndDispose(belfryCoreParts);
  disposables.push(stoneGeo, trimGeo, shadowStoneGeo, brassGeo, clockGeo, belfryCoreGeo);

  root.add(new THREE.Mesh(stoneGeo, res.limestone));
  root.add(new THREE.Mesh(trimGeo, res.limestoneTrim));
  root.add(new THREE.Mesh(shadowStoneGeo, res.limestoneShadow));
  root.add(new THREE.Mesh(brassGeo, res.brass));
  root.add(new THREE.Mesh(clockGeo, res.clockFace));
  root.add(new THREE.Mesh(belfryCoreGeo, res.belfryShadow));

  // 3. Recessed Architectural Bronze Window Panes & Clock Hands (1 InstancedMesh)
  type WinSpec = {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    rotY: number;
    rotZ?: number;
  };
  const winSpecs: WinSpec[] = [];

  for (let r = 0; r < 10; r++) {
    const wy = -0.136 + r * 0.072;
    for (const bx of frontBays) {
      winSpecs.push({ x: bx, y: wy, z: tz + shaftD * 0.5 - 0.008, w: 0.044, h: 0.052, rotY: 0 });
    }
  }
  for (const s of [-1, 1]) {
    for (let r = 0; r < 9; r++) {
      const wy = -0.13 + r * 0.076;
      for (const bz of sideBays) {
        winSpecs.push({
          x: s * (shaftW * 0.5 - 0.008),
          y: wy,
          z: tz + bz,
          w: 0.036,
          h: 0.052,
          rotY: s * Math.PI * 0.5,
        });
      }
    }
  }
  for (const mbx of [-0.26, -0.195, 0.195, 0.26]) {
    winSpecs.push({ x: mbx, y: -0.555, z: tz + 0.111, w: 0.038, h: 0.078, rotY: 0 });
    winSpecs.push({ x: mbx, y: -0.675, z: tz + 0.111, w: 0.038, h: 0.072, rotY: 0 });
  }
  // Fine sculpted clock hands (10:10)
  winSpecs.push({
    x: -0.012,
    y: clockY + 0.011,
    z: frontClockZ + 0.012,
    w: 0.006,
    h: 0.036,
    rotY: 0,
    rotZ: 0.82,
  });
  winSpecs.push({
    x: 0.016,
    y: clockY + 0.014,
    z: frontClockZ + 0.012,
    w: 0.005,
    h: 0.048,
    rotY: 0,
    rotZ: -0.8,
  });

  const winPlaneGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(winPlaneGeo);
  const winInst = new THREE.InstancedMesh(winPlaneGeo, res.bronzeWindow, winSpecs.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < winSpecs.length; i++) {
    const w = winSpecs[i];
    dummy.position.set(w.x, w.y, w.z);
    dummy.rotation.set(0, w.rotY, w.rotZ ?? 0);
    dummy.scale.set(w.w, w.h, 1);
    dummy.updateMatrix();
    winInst.setMatrixAt(i, dummy.matrix);
  }
  winInst.instanceMatrix.needsUpdate = true;
  root.add(winInst);

  // 4. Sculpted Gnarled Live-Oak Trunks & Multi-Forking Limbs
  const barkParts: THREE.BufferGeometry[] = [];
  addLimb(barkParts, 0.44, -1.04, 0.75, 0.41, -0.62, 0.74, 0.048, 0.028, 8);
  addLimb(barkParts, 0.41, -0.66, 0.74, 0.56, -0.44, 0.78, 0.026, 0.012, 7);
  addLimb(barkParts, 0.41, -0.64, 0.74, 0.27, -0.46, 0.73, 0.024, 0.011, 7);
  addLimb(barkParts, 0.41, -0.63, 0.74, 0.45, -0.34, 0.73, 0.023, 0.01, 7);
  addLimb(barkParts, 0.45, -0.42, 0.73, 0.56, -0.26, 0.76, 0.014, 0.007, 6);
  addLimb(barkParts, 0.45, -0.42, 0.73, 0.35, -0.24, 0.71, 0.014, 0.007, 6);

  addLimb(barkParts, -0.45, -1.04, 0.76, -0.43, -0.68, 0.75, 0.044, 0.026, 8);
  addLimb(barkParts, -0.43, -0.71, 0.75, -0.58, -0.52, 0.79, 0.024, 0.011, 7);
  addLimb(barkParts, -0.43, -0.70, 0.75, -0.29, -0.54, 0.73, 0.022, 0.01, 7);
  addLimb(barkParts, -0.43, -0.69, 0.75, -0.46, -0.44, 0.74, 0.021, 0.01, 7);

  addLimb(barkParts, -0.34, -0.86, 0.56, -0.35, -0.48, 0.55, 0.028, 0.014, 7);
  addLimb(barkParts, -0.35, -0.54, 0.55, -0.26, -0.36, 0.54, 0.015, 0.007, 6);

  const barkGeo = mergeAndDispose(barkParts, { boxUvScale: 4.0 });
  clampGeometryToAlcove(barkGeo, 0.062);
  disposables.push(barkGeo);
  root.add(new THREE.Mesh(barkGeo, res.bark));

  // 5. Ultra-Lush Billowing Live-Oak Foliage Canopies (~720 Tri-Plane Cards -> Plush Concept F Crowns!)
  const oakTintPalette = [0x3c5a2c, 0x6f9844, 0xb0cf64, 0xe8f098] as const;
  const rng = mulberry32(188304);
  const cards: FoliageCardSpec[] = [];

  const addOakLobe = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    count: number,
    sizeMin: number,
    sizeMax: number
  ) => {
    for (let i = 0; i < count; i++) {
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const rDist = Math.pow(rng(), 0.52);
      const dx = Math.sin(phi) * Math.cos(theta) * rDist;
      const dy = Math.cos(phi) * rDist;
      const dz = Math.sin(phi) * Math.sin(theta) * rDist;

      const tintHex = rDist < 0.45 ? 0x2f4b23 : foliageCardTint(dx, dy, oakTintPalette);
      cards.push({
        x: cx + dx * rx,
        y: cy + dy * ry,
        z: cz + dz * rz,
        scale: lerp(sizeMin, sizeMax, rng()),
        scaleY: 0.85 + rng() * 0.24,
        tintHex,
      });
    }
  };

  // Right Grand Texas Live Oak (multi-lobe billowing sunlit umbrella crown!)
  addOakLobe(0.49, -0.44, 0.79, 0.24, 0.22, 0.08, 120, 0.11, 0.175);
  addOakLobe(0.36, -0.32, 0.76, 0.18, 0.17, 0.07, 68, 0.10, 0.155);
  addOakLobe(0.58, -0.54, 0.81, 0.18, 0.18, 0.06, 62, 0.095, 0.145);

  // Left Grand Live Oak (multi-lobe billowing umbrella crown!)
  addOakLobe(-0.49, -0.52, 0.79, 0.25, 0.20, 0.08, 118, 0.11, 0.17);
  addOakLobe(-0.37, -0.44, 0.76, 0.18, 0.16, 0.07, 62, 0.10, 0.15);
  addOakLobe(-0.60, -0.64, 0.81, 0.18, 0.18, 0.06, 56, 0.095, 0.14);

  // Mid-back live-oak cushions embracing left & right flanks behind the Main Building
  addOakLobe(-0.31, -0.33, 0.56, 0.17, 0.17, 0.06, 58, 0.10, 0.15);
  addOakLobe(0.32, -0.35, 0.56, 0.16, 0.16, 0.06, 46, 0.10, 0.15);

  // Plush lower-left & lower-right botanical hedges packing right up to the champagne-bronze vitrine rails!
  addOakLobe(-0.65, -0.86, 0.82, 0.22, 0.28, 0.045, 76, 0.08, 0.125);
  addOakLobe(0.65, -0.84, 0.82, 0.22, 0.28, 0.045, 76, 0.08, 0.125);

  // 140 velvety sunlit moss & fern micro-tufts carpeting the rolling hills & winding trail borders!
  for (let i = 0; i < 140; i++) {
    const z = lerp(0.57, 0.835, rng());
    const halfW = maxHalfWidthAtZ(z, 0.072);
    const x = (rng() * 2 - 1) * halfW;
    const pathX = Math.sin((z - 0.68) * 6.2) * 0.10 - 0.04;
    if (Math.abs(x - pathX) < 0.056 && z > 0.72) continue;
    const hy = hillHeight(x, z);
    const isForeground = z > 0.77;
    cards.push({
      x,
      y: hy + 0.026,
      z,
      scale: lerp(0.07, 0.118, rng()),
      scaleY: 0.65 + rng() * 0.22,
      tintHex: isForeground
        ? rng() > 0.42
          ? 0x568034
          : 0x729c40
        : x < 0.16
          ? 0xc2dc72
          : 0x86ad46,
    });
  }

  const oakSwayGroup = new THREE.Group();
  oakSwayGroup.position.set(0, -1.24, 0);
  oakSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.leafCards, cards, -1.24));
  root.add(oakSwayGroup);

  return { oakSwayGroup };
}

// ============================================================================
// Chamber 1 — Sunlit Coastal Limestone & Brass Lighthouse (Option A1, 1:1)
// ============================================================================

function buildChamber1Lighthouse(
  root: THREE.Group,
  res: SharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[]
): {
  coastalSwayGroup: THREE.Group;
  beaconRotor: THREE.Group;
} {
  const lz = 0.64;

  // 1. High-Res 32x22 Velvety Moss Coastal Hillock with Winding Sandy-Stone Path
  const pathCenterX = (z: number) => Math.sin((z - 0.72) * 7.2) * 0.085 - 0.055 * smoothstep(0.75, 0.87, z);

  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const baseSlope = -1.23 + distFront * 0.50;
    // Gentle rounded coastal promontory rising smoothly under the lighthouse
    const headland = Math.exp(-(x * x * 4.2 + (z - lz) ** 2 * 14.0)) * 0.135;
    // Slight terrace dip directly in front of the entrance steps so all 3 steps read cleanly
    const stepClear = Math.exp(-(x * x * 28.0 + (z - 0.84) ** 2 * 90.0)) * 0.055;
    // Lush flanking coastal knolls hugging the left and right vitrine edges
    const knollL = Math.exp(-((x + 0.54) ** 2 * 4.4 + (z - 0.77) ** 2 * 12)) * 0.19;
    const knollR = Math.exp(-((x - 0.54) ** 2 * 4.2 + (z - 0.77) ** 2 * 12)) * 0.20;
    // Recessed winding coastal footpath climbing from bottom-left-center up to the entrance steps
    const pDist = Math.abs(x - pathCenterX(z));
    const pathGroove =
      Math.exp(-pDist * pDist * 40) * 0.030 * smoothstep(0.70, 0.80, z);
    const microRelief =
      Math.sin(x * 8.2 + 0.6) * Math.cos(z * 9.0) * 0.022 +
      Math.sin(x * 14.0 - z * 12.0) * 0.010;
    return baseSlope + headland - stepClear + knollL + knollR - pathGroove + microRelief;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, z, _tx, tzNorm) => {
    const pDist = Math.abs(x - pathCenterX(z));
    // Sunlit sandy-stone winding trail leading up to the lighthouse doorway
    if (pDist < 0.072 && z > 0.72) {
      return tzNorm > 0.82 ? 0x928955 : 0xc0b072;
    }
    // Deep rich emerald moss in the lower foreground behind "Zero to One / Developer with Agency"
    if (tzNorm > 0.74) {
      return x < -0.06 ? 0x456d30 : 0x375926;
    }
    // Warm golden-olive sunlight kissing the upper hillcrest
    if (y > -0.78 && x < 0.22) return 0xc2da6e;
    if (y > -0.94) return 0x86ad46;
    return 0x588134;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Tapered Circular Coursed Limestone Ashlar Lighthouse Shaft (cylindrical UVs!)
  const shaftParts: THREE.BufferGeometry[] = [];
  const rBase = 0.216;
  const rTop = 0.146;
  const shaftBotY = -0.66;
  const shaftTopY = 0.475;
  const shaftH = shaftTopY - shaftBotY;

  // Slightly flared battered ashlar stone foundation skirt grounded deep into the coastal hillock
  const foundationProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.226, -0.76),
    new THREE.Vector2(0.222, -0.65),
    new THREE.Vector2(rBase, -0.585),
    new THREE.Vector2(rTop, shaftTopY),
    new THREE.Vector2(rTop - 0.004, shaftTopY + 0.012),
  ];
  const shaftLathe = new THREE.LatheGeometry(foundationProfile, 44);
  shaftLathe.translate(0, 0, lz);
  applyCylindricalUVs(shaftLathe, 0, lz, 2.85, 1.62);
  shaftParts.push(shaftLathe);

  const shaftGeo = mergeAndDispose(shaftParts);
  disposables.push(shaftGeo);
  root.add(new THREE.Mesh(shaftGeo, res.limestone));

  // 3. Carved Limestone Architectural Trim, Corbelled Gallery Deck, Door Portico & Window Surrounds
  const trimParts: THREE.BufferGeometry[] = [];
  const shadowStoneParts: THREE.BufferGeometry[] = [];
  const timberParts: THREE.BufferGeometry[] = [];
  const windowGlassParts: THREE.BufferGeometry[] = [];

  // Helper: shaft outer radius at any elevation y
  const shaftRadiusAtY = (y: number) => {
    const t = clamp((y - shaftBotY) / shaftH, 0, 1);
    return lerp(rBase, rTop, t);
  };

  // Subtle classical horizontal ashlar belt / necking rings
  const neckRing = new THREE.TorusGeometry(rTop + 0.004, 0.0085, 12, 40);
  neckRing.rotateX(Math.PI * 0.5);
  neckRing.translate(0, shaftTopY - 0.008, lz);
  trimParts.push(neckRing);

  const basePlinthRing = new THREE.TorusGeometry(rBase + 0.006, 0.01, 10, 40);
  basePlinthRing.rotateX(Math.PI * 0.5);
  basePlinthRing.translate(0, -0.605, lz);
  shadowStoneParts.push(basePlinthRing);

  // Flared Stone Corbel Throat & Overhanging Circular Gallery Deck (y = +0.475 to +0.602)
  const corbelThroatProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.468),
    new THREE.Vector2(rTop, 0.468),
    new THREE.Vector2(rTop + 0.012, 0.495),
    new THREE.Vector2(rTop + 0.032, 0.528),
    new THREE.Vector2(rTop + 0.056, 0.562),
    new THREE.Vector2(0.204, 0.574),
    new THREE.Vector2(0.212, 0.584),
    new THREE.Vector2(0.212, 0.602),
    new THREE.Vector2(0.198, 0.606),
    new THREE.Vector2(0.001, 0.606),
  ];
  const corbelThroat = new THREE.LatheGeometry(corbelThroatProfile, 44);
  corbelThroat.translate(0, 0, lz);
  trimParts.push(corbelThroat);

  // Recessed shadow frieze band behind the radial stone corbel brackets
  addCylPart(shadowStoneParts, 0.178, 0.146, 0.088, 36, 0, 0.525, lz);

  // 18 Individually Carved 3D Stone Corbel Brackets supporting the overhanging gallery slab!
  const corbelCount = 18;
  for (let i = 0; i < corbelCount; i++) {
    const ang = (i / corbelCount) * Math.PI * 2;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    // Lower corbel toe & upper projecting bracket head
    addBoxPart(
      trimParts,
      0.017,
      0.072,
      0.038,
      sinA * 0.168,
      0.528,
      lz + cosA * 0.168,
      0,
      ang,
      0
    );
    addBoxPart(
      trimParts,
      0.021,
      0.032,
      0.044,
      sinA * 0.184,
      0.558,
      lz + cosA * 0.184,
      0,
      ang,
      0
    );
  }

  // Classical Limestone Entrance Portico, Stone Steps & Paneled Timber Door (+Z front at base)
  const doorZ = lz + rBase - 0.004;
  // 3 stepped cream-limestone entrance treads descending onto the mossy trail
  addBoxPart(shadowStoneParts, 0.196, 0.028, 0.068, 0, -0.635, doorZ + 0.042);
  addBoxPart(trimParts, 0.172, 0.026, 0.056, 0, -0.610, doorZ + 0.034);
  addBoxPart(trimParts, 0.150, 0.022, 0.044, 0, -0.586, doorZ + 0.025);

  // Projecting stone doorway surround box & pilasters (y = -0.58 to -0.355)
  addBoxPart(trimParts, 0.132, 0.228, 0.044, 0, -0.468, doorZ - 0.004);
  // Left & right carved stone door jamb pilasters
  for (const s of [-1, 1]) {
    addBoxPart(trimParts, 0.022, 0.214, 0.024, s * 0.052, -0.474, doorZ + 0.018);
    addBoxPart(shadowStoneParts, 0.026, 0.016, 0.028, s * 0.052, -0.576, doorZ + 0.020);
  }
  // Classical overhanging doorway entablature lintel & triangular pediment hood!
  addBoxPart(trimParts, 0.166, 0.022, 0.056, 0, -0.352, doorZ + 0.018);
  addBoxPart(shadowStoneParts, 0.152, 0.011, 0.048, 0, -0.368, doorZ + 0.016);
  // Crisp projecting classical triangular pediment cap crowning the entrance
  const pedShape = new THREE.Shape();
  pedShape.moveTo(-0.086, 0);
  pedShape.lineTo(0.086, 0);
  pedShape.lineTo(0, 0.042);
  pedShape.closePath();
  const pedGeo = new THREE.ExtrudeGeometry(pedShape, {
    depth: 0.048,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  pedGeo.translate(0, -0.341, doorZ - 0.002);
  trimParts.push(pedGeo);

  // Recessed dark-walnut paneled timber lighthouse door with carved stiles, rails & inset panels
  addBoxPart(timberParts, 0.082, 0.196, 0.014, 0, -0.476, doorZ + 0.012);
  // Vertical center stile & horizontal rails giving crisp relief shadow
  addBoxPart(timberParts, 0.011, 0.194, 0.020, 0, -0.476, doorZ + 0.016);
  addBoxPart(timberParts, 0.082, 0.014, 0.020, 0, -0.388, doorZ + 0.016);
  addBoxPart(timberParts, 0.082, 0.014, 0.020, 0, -0.472, doorZ + 0.016);
  addBoxPart(timberParts, 0.082, 0.016, 0.020, 0, -0.562, doorZ + 0.016);
  // Dark recessed shadow border inside door frame
  addBoxPart(windowGlassParts, 0.086, 0.200, 0.008, 0, -0.476, doorZ + 0.009);

  // Helper: Recessed Architectural Lighthouse Window with Carved Limestone Surround, Sill & Mullions
  const addLighthouseWindow = (wy: number, yawAngle: number, winW: number, winH: number) => {
    const r = shaftRadiusAtY(wy);
    const sinA = Math.sin(yawAngle);
    const cosA = Math.cos(yawAngle);
    const wx = sinA * (r + 0.002);
    const wz = lz + cosA * (r + 0.002);

    // Outer carved stone jambs, lintel, and protruding stone sill
    const addLocal = (
      target: THREE.BufferGeometry[],
      bw: number,
      bh: number,
      bd: number,
      lx: number,
      ly: number,
      ld: number
    ) => {
      const ox = wx + cosA * lx + sinA * ld;
      const oz = wz - sinA * lx + cosA * ld;
      addBoxPart(target, bw, bh, bd, ox, wy + ly, oz, 0, yawAngle, 0);
    };

    // Protruding carved stone sill & lintel
    addLocal(trimParts, winW + 0.032, 0.016, 0.034, 0, -winH * 0.5 - 0.008, 0.004);
    addLocal(trimParts, winW + 0.028, 0.016, 0.030, 0, winH * 0.5 + 0.008, 0.002);
    // Left & right carved stone quoin jambs
    addLocal(trimParts, 0.014, winH + 0.004, 0.026, -(winW * 0.5 + 0.007), 0, 0.001);
    addLocal(trimParts, 0.014, winH + 0.004, 0.026, winW * 0.5 + 0.007, 0, 0.001);
    // Deep recessed bronze-dark glass reveal
    addLocal(windowGlassParts, winW, winH, 0.012, 0, 0, -0.003);
    // Slender interior timber/stone cross-mullion bars
    addLocal(shadowStoneParts, 0.0055, winH, 0.014, 0, 0, 0.002);
    addLocal(shadowStoneParts, winW, 0.0055, 0.014, 0, 0.008, 0.002);
  };

  // Front face (+Z) twin vertically stacked windows + side windows matching reference 1:1
  addLighthouseWindow(-0.045, 0, 0.056, 0.112);
  addLighthouseWindow(0.245, 0, 0.054, 0.108);
  addLighthouseWindow(0.245, Math.PI * 0.44, 0.050, 0.102); // visible right-flank window!
  addLighthouseWindow(-0.045, -Math.PI * 0.44, 0.050, 0.102); // balanced left-flank window!

  const trimGeo = mergeAndDispose(trimParts, { boxUvScale: 3.1 });
  const shadowStoneGeo = mergeAndDispose(shadowStoneParts, { boxUvScale: 3.1 });
  const timberGeo = mergeAndDispose(timberParts, { boxUvScale: 4.0 });
  const windowGlassGeo = mergeAndDispose(windowGlassParts);
  disposables.push(trimGeo, shadowStoneGeo, timberGeo, windowGlassGeo);

  root.add(new THREE.Mesh(trimGeo, res.limestoneTrim));
  root.add(new THREE.Mesh(shadowStoneGeo, res.limestoneShadow));
  root.add(new THREE.Mesh(timberGeo, res.darkTimber));
  root.add(new THREE.Mesh(windowGlassGeo, res.bronzeWindow));

  // 4. Brushed-Brass Gallery Balustrade, Watchroom Drum, Glazed Lantern Astragals & Ribbed Cupola
  const brassParts: THREE.BufferGeometry[] = [];
  const bronzeAccentParts: THREE.BufferGeometry[] = [];

  // Tiny gleaming brass doorknob on the timber entrance door
  const knob = new THREE.SphereGeometry(0.0055, 10, 8);
  knob.translate(0.024, -0.482, doorZ + 0.028);
  brassParts.push(knob);

  // Lower Gallery Deck Balustrade Railing (r = 0.200, y = 0.602 to 0.694)
  const railR = 0.200;
  const lowerTopRail = new THREE.TorusGeometry(railR, 0.0058, 12, 48);
  lowerTopRail.rotateX(Math.PI * 0.5);
  lowerTopRail.translate(0, 0.692, lz);
  brassParts.push(lowerTopRail);

  const lowerMidRail = new THREE.TorusGeometry(railR, 0.0036, 10, 44);
  lowerMidRail.rotateX(Math.PI * 0.5);
  lowerMidRail.translate(0, 0.646, lz);
  bronzeAccentParts.push(lowerMidRail);

  const lowerCurbRing = new THREE.TorusGeometry(railR, 0.0052, 10, 44);
  lowerCurbRing.rotateX(Math.PI * 0.5);
  lowerCurbRing.translate(0, 0.606, lz);
  bronzeAccentParts.push(lowerCurbRing);

  const stanchionCount = 24;
  for (let i = 0; i < stanchionCount; i++) {
    const ang = (i / stanchionCount) * Math.PI * 2;
    const isPost = i % 3 === 0;
    addCylPart(
      isPost ? brassParts : bronzeAccentParts,
      isPost ? 0.0046 : 0.0028,
      isPost ? 0.0052 : 0.0030,
      0.088,
      8,
      Math.sin(ang) * railR,
      0.648,
      lz + Math.cos(ang) * railR
    );
    if (isPost) {
      const postCap = new THREE.SphereGeometry(0.0064, 8, 6);
      postCap.translate(Math.sin(ang) * railR, 0.696, lz + Math.cos(ang) * railR);
      brassParts.push(postCap);
    }
  }

  // Brushed-Brass Cylindrical Watchroom Drum (y = 0.602 to 0.742) with horizontal turned moldings
  const watchroomProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.156, 0.602),
    new THREE.Vector2(0.152, 0.618),
    new THREE.Vector2(0.145, 0.625),
    new THREE.Vector2(0.145, 0.726),
    new THREE.Vector2(0.158, 0.735),
    new THREE.Vector2(0.163, 0.744), // upper lantern gallery catwalk ledge!
    new THREE.Vector2(0.156, 0.752),
    new THREE.Vector2(0.132, 0.754),
  ];
  const watchroomLathe = new THREE.LatheGeometry(watchroomProfile, 40);
  watchroomLathe.translate(0, 0, lz);
  bronzeAccentParts.push(watchroomLathe);

  // Turned brushed-brass decorative molding rings & vertical standing-seam panel ribs on watchroom
  for (const ry of [0.626, 0.678, 0.738]) {
    const ring = new THREE.TorusGeometry(ry > 0.72 ? 0.161 : 0.148, 0.005, 10, 44);
    ring.rotateX(Math.PI * 0.5);
    ring.translate(0, ry, lz);
    brassParts.push(ring);
  }
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    addBoxPart(
      brassParts,
      0.005,
      0.106,
      0.007,
      Math.sin(ang) * 0.146,
      0.676,
      lz + Math.cos(ang) * 0.146,
      0,
      ang,
      0
    );
  }

  // Secondary Upper Brass Lantern Guardrail (r = 0.156, y = 0.748 to 0.795)
  const upperRailR = 0.156;
  const upperRail = new THREE.TorusGeometry(upperRailR, 0.0038, 10, 40);
  upperRail.rotateX(Math.PI * 0.5);
  upperRail.translate(0, 0.794, lz);
  brassParts.push(upperRail);
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    addCylPart(
      brassParts,
      0.0024,
      0.0026,
      0.048,
      6,
      Math.sin(ang) * upperRailR,
      0.770,
      lz + Math.cos(ang) * upperRailR
    );
  }

  // Glazed Lantern Room Brass Astragal Mullions & Glazing Transoms (y = 0.752 to 0.952)
  const lanternR = 0.128;
  const lanternBotY = 0.752;
  const lanternTopY = 0.952;
  const lanternH = lanternTopY - lanternBotY;
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    addCylPart(
      brassParts,
      0.0038,
      0.0040,
      lanternH,
      8,
      Math.sin(ang) * lanternR,
      (lanternBotY + lanternTopY) * 0.5,
      lz + Math.cos(ang) * lanternR
    );
  }
  for (const ty of [0.818, 0.886, lanternTopY]) {
    const ring = new THREE.TorusGeometry(
      ty === lanternTopY ? 0.136 : lanternR + 0.001,
      ty === lanternTopY ? 0.0065 : 0.0032,
      10,
      40
    );
    ring.rotateX(Math.PI * 0.5);
    ring.translate(0, ty, lz);
    brassParts.push(ring);
  }

  // Ribbed Brushed-Brass Cupola Dome, Cornice Eaves, Ventilator Ball & Lightning Finial (y = 0.952 to 1.158)
  const cupolaProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.146, 0.950), // projecting brass eaves drip edge
    new THREE.Vector2(0.142, 0.962),
    new THREE.Vector2(0.132, 0.974),
    new THREE.Vector2(0.118, 0.996),
    new THREE.Vector2(0.095, 1.020),
    new THREE.Vector2(0.064, 1.040),
    new THREE.Vector2(0.032, 1.052),
    new THREE.Vector2(0.022, 1.058),
    new THREE.Vector2(0.001, 1.060),
  ];
  const cupolaLathe = new THREE.LatheGeometry(cupolaProfile, 40);
  cupolaLathe.translate(0, 0, lz);
  bronzeAccentParts.push(cupolaLathe);

  // 12 Graceful Curved Standing-Seam Dome Ribs sweeping up the cupola!
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    const ribPts: [number, number, number][] = [
      [sinA * 0.136, 0.962, lz + cosA * 0.136],
      [sinA * 0.118, 0.996, lz + cosA * 0.118],
      [sinA * 0.088, 1.026, lz + cosA * 0.088],
      [sinA * 0.048, 1.046, lz + cosA * 0.048],
      [sinA * 0.018, 1.057, lz + cosA * 0.018],
    ];
    addCurvedLimb(brassParts, ribPts, 0.0038, 0.0026, 8, 6);
  }

  // Turned cupola finial neck, spherical copper-brass ventilator ball, and lightning spire!
  addCylPart(brassParts, 0.014, 0.022, 0.018, 16, 0, 1.064, lz);
  const ventBall = new THREE.SphereGeometry(0.021, 18, 14);
  ventBall.translate(0, 1.086, lz);
  brassParts.push(ventBall);
  const ventCollar = new THREE.TorusGeometry(0.0215, 0.003, 8, 24);
  ventCollar.rotateX(Math.PI * 0.5);
  ventCollar.translate(0, 1.086, lz);
  brassParts.push(ventCollar);
  const spire = new THREE.ConeGeometry(0.0065, 0.062, 12);
  spire.translate(0, 1.132, lz);
  brassParts.push(spire);

  // 5. Miniature Antique Brass Pocket Compass nestled naturally into the mossy right coastal cliff!
  // Tucked cleanly on the right rocky mossy ledge so it feels discovered & authentic (never billboard-like!)
  const compX = 0.54;
  const compY = -0.94;
  const compZ = 0.785;
  const compMat = new THREE.Matrix4().compose(
    new THREE.Vector3(compX, compY, compZ),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.34, 0.56, -0.22)),
    new THREE.Vector3(1, 1, 1)
  );
  const pushCompassPart = (target: THREE.BufferGeometry[], g: THREE.BufferGeometry) => {
    g.applyMatrix4(compMat);
    target.push(g);
  };

  // Brass pocket compass case back, beveled rim, winding crown & hanging bow ring
  const compCase = new THREE.CylinderGeometry(0.062, 0.059, 0.021, 28);
  compCase.rotateX(Math.PI * 0.5);
  pushCompassPart(brassParts, compCase);

  const compBezel = new THREE.TorusGeometry(0.060, 0.0072, 12, 32);
  compBezel.translate(0, 0, 0.010);
  pushCompassPart(brassParts, compBezel);

  const compNeck = new THREE.CylinderGeometry(0.0095, 0.012, 0.019, 12);
  compNeck.translate(0, 0.069, 0);
  pushCompassPart(brassParts, compNeck);

  const compBow = new THREE.TorusGeometry(0.021, 0.0042, 10, 24);
  compBow.translate(0, 0.088, 0);
  pushCompassPart(brassParts, compBow);

  // Parchment compass dial face & sculpted dark-bronze 8-point compass rose
  const compDialParts: THREE.BufferGeometry[] = [];
  const compDial = new THREE.CylinderGeometry(0.053, 0.053, 0.006, 28);
  compDial.rotateX(Math.PI * 0.5);
  compDial.translate(0, 0, 0.010);
  pushCompassPart(compDialParts, compDial);

  const compRoseParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const isCard = i % 2 === 0;
    const ang = (i / 8) * Math.PI * 2;
    const pointer = new THREE.ConeGeometry(isCard ? 0.0085 : 0.005, isCard ? 0.041 : 0.026, 4);
    pointer.translate(0, isCard ? 0.0205 : 0.013, 0);
    pointer.rotateZ(ang);
    pointer.translate(0, 0, 0.015);
    pushCompassPart(compRoseParts, pointer);
  }
  const compPin = new THREE.SphereGeometry(0.0066, 10, 8);
  compPin.translate(0, 0, 0.017);
  pushCompassPart(brassParts, compPin);

  const brassGeo = mergeAndDispose(brassParts);
  const bronzeAccentGeo = mergeAndDispose(bronzeAccentParts);
  const compDialGeo = mergeAndDispose(compDialParts);
  const compRoseGeo = mergeAndDispose(compRoseParts);
  clampGeometryToAlcove(brassGeo, 0.06);
  clampGeometryToAlcove(bronzeAccentGeo, 0.06);
  clampGeometryToAlcove(compDialGeo, 0.06);
  clampGeometryToAlcove(compRoseGeo, 0.06);
  disposables.push(brassGeo, bronzeAccentGeo, compDialGeo, compRoseGeo);

  root.add(new THREE.Mesh(brassGeo, res.brass));
  root.add(new THREE.Mesh(bronzeAccentGeo, res.antiqueBronze));
  root.add(new THREE.Mesh(compDialGeo, res.clockFace));
  root.add(new THREE.Mesh(compRoseGeo, res.bronzeWindow));

  // 6. Translucent Glazed Lantern Cylinder & Rotating Glowing Fresnel Lens Beacon!
  const lanternGlassGeo = new THREE.CylinderGeometry(0.123, 0.123, lanternH - 0.006, 32, 1, true);
  lanternGlassGeo.translate(0, (lanternBotY + lanternTopY) * 0.5, lz);
  disposables.push(lanternGlassGeo);
  root.add(new THREE.Mesh(lanternGlassGeo, res.lanternGlass));

  const beaconRotor = new THREE.Group();
  beaconRotor.position.set(0, 0.850, lz);
  root.add(beaconRotor);

  // Concentric ribbed catadioptric Fresnel lens glass profile
  const fresnelProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.068),
    new THREE.Vector2(0.044, -0.068),
    new THREE.Vector2(0.056, -0.048),
    new THREE.Vector2(0.050, -0.036),
    new THREE.Vector2(0.062, -0.016),
    new THREE.Vector2(0.066, 0.0), // central Fresnel bullseye equator
    new THREE.Vector2(0.062, 0.016),
    new THREE.Vector2(0.050, 0.036),
    new THREE.Vector2(0.056, 0.048),
    new THREE.Vector2(0.044, 0.068),
    new THREE.Vector2(0.001, 0.068),
  ];
  const fresnelGeo = new THREE.LatheGeometry(fresnelProfile, 28);
  disposables.push(fresnelGeo);
  beaconRotor.add(new THREE.Mesh(fresnelGeo, res.beaconCore));

  // Brass Fresnel lens optic cage rings (rotates gently with the lens!)
  const cageParts: THREE.BufferGeometry[] = [];
  for (const cy of [-0.066, 0.066]) {
    const r = new THREE.TorusGeometry(0.046, 0.0045, 8, 24);
    r.rotateX(Math.PI * 0.5);
    r.translate(0, cy, 0);
    cageParts.push(r);
  }
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    const bullseye = new THREE.TorusGeometry(0.028, 0.0035, 8, 20);
    bullseye.rotateY(ang);
    bullseye.translate(Math.sin(ang) * 0.062, 0, Math.cos(ang) * 0.062);
    cageParts.push(bullseye);
  }
  const cageGeo = mergeAndDispose(cageParts);
  disposables.push(cageGeo);
  beaconRotor.add(new THREE.Mesh(cageGeo, res.brass));

  // Soft warm golden beacon halo sphere bathing the inside of the lantern glass
  const haloGeo = new THREE.SphereGeometry(0.098, 20, 16);
  disposables.push(haloGeo);
  beaconRotor.add(new THREE.Mesh(haloGeo, res.beaconHalo));

  // 7. Sculpted Moss-Kissed Coastal Granite Boulders & Sunlit Winding Stepping Stones
  const rockParts: THREE.BufferGeometry[] = [];
  const rockSpecs: [number, number, number, number, number, number, number, number][] = [
    [-0.41, -1.11, 0.832, 0.135, 0.076, 0.064, 0.35, 19], // prominent sunlit left coastal boulder framing text
    [0.34, -1.14, 0.832, 0.138, 0.070, 0.062, -0.45, 31], // prominent sunlit right coastal boulder framing text
    [-0.25, -0.77, 0.69, 0.092, 0.052, 0.062, 0.8, 47],
    [0.52, -1.03, 0.785, 0.118, 0.068, 0.065, -0.3, 61], // mossy pedestal boulder cleanly cradling the compass
    [0.31, -0.79, 0.68, 0.085, 0.048, 0.058, 1.1, 73],
    // Flat weathered stepping stones hugging the winding footpath up to the doorway
    [-0.12, -1.23, 0.848, 0.082, 0.019, 0.035, 0.18, 83],
    [-0.04, -1.14, 0.832, 0.078, 0.019, 0.033, -0.14, 89],
    [0.02, -1.03, 0.812, 0.074, 0.019, 0.032, 0.22, 97],
    [-0.02, -0.92, 0.792, 0.074, 0.019, 0.032, -0.18, 103],
    [0.01, -0.80, 0.772, 0.076, 0.019, 0.033, 0.10, 109],
  ];
  const colTmp = new THREE.Color();
  for (const [rx, ry, rzPos, sx, sy, sz, rotY, seed] of rockSpecs) {
    const rock = new THREE.IcosahedronGeometry(1, 2);
    const pos = rock.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n1 = fbmTile(vx * 0.5 + 0.5, vy * 0.5 + vz * 0.3 + 0.5, 4, 3, seed);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      const disp = 0.80 + ridge * 0.30;
      const flatBot = vy < -0.35 ? -0.35 + (vy + 0.35) * 0.35 : vy;
      pos.setXYZ(i, vx * sx * disp, flatBot * sy * disp, vz * sz * disp);

      if (vy < -0.22) {
        colTmp.setHex(0x567140); // mossy underside
      } else if (vy > 0.18 && vx < 0.32) {
        colTmp.setHex(0xf0e4cc); // crisp warm sunlit sandstone/granite top
      } else {
        colTmp.setHex(0xbaa98e);
      }
      colors[i * 3] = colTmp.r;
      colors[i * 3 + 1] = colTmp.g;
      colors[i * 3 + 2] = colTmp.b;
    }
    rock.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    rock.rotateY(rotY);
    rock.translate(rx, ry, rzPos);
    clampGeometryToAlcove(rock, 0.06);
    rock.computeVertexNormals();
    rockParts.push(rock);
  }
  const rockGeo = mergeAndDispose(rockParts, { keepColor: true, boxUvScale: 3.2 });
  disposables.push(rockGeo);
  root.add(new THREE.Mesh(rockGeo, res.alpineGranite));

  // 8. Sculpted Gnarled Coastal Live-Oak Trunks & Sinuous Branches (Visible Trunks Framing Typography!)
  const barkParts: THREE.BufferGeometry[] = [];

  // Foreground-Left Coastal Live Oak (gnarled visible trunk rising beside "Zero to One / Developer")
  addCurvedLimb(
    barkParts,
    [
      [-0.51, -1.18, 0.79],
      [-0.49, -1.02, 0.78],
      [-0.46, -0.86, 0.77],
      [-0.47, -0.71, 0.76],
    ],
    0.042,
    0.017,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.47, -0.89, 0.77],
      [-0.56, -0.79, 0.79],
      [-0.62, -0.69, 0.80],
    ],
    0.020,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.46, -0.84, 0.77],
      [-0.38, -0.75, 0.75],
      [-0.31, -0.66, 0.74],
    ],
    0.019,
    0.007,
    8,
    6
  );

  // Foreground-Right Coastal Live Oak (tall graceful visible trunk rising beside "with Agency", leaning inward!)
  addCurvedLimb(
    barkParts,
    [
      [0.45, -1.18, 0.80],
      [0.48, -0.98, 0.79],
      [0.45, -0.78, 0.77],
      [0.39, -0.58, 0.75],
    ],
    0.044,
    0.016,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [0.46, -0.82, 0.78],
      [0.55, -0.70, 0.79],
      [0.62, -0.58, 0.80],
    ],
    0.021,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [0.43, -0.72, 0.76],
      [0.33, -0.60, 0.74],
      [0.26, -0.49, 0.73],
    ],
    0.019,
    0.007,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [0.40, -0.62, 0.75],
      [0.44, -0.50, 0.75],
      [0.48, -0.41, 0.76],
    ],
    0.014,
    0.006,
    7,
    6
  );

  // Mid-Left Background Sunlit Coastal Oak behind left flank of lighthouse (taller & lush like reference!)
  addCurvedLimb(
    barkParts,
    [
      [-0.35, -0.78, 0.56],
      [-0.37, -0.60, 0.55],
      [-0.34, -0.42, 0.55],
    ],
    0.028,
    0.012,
    10,
    7
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.36, -0.55, 0.55],
      [-0.27, -0.43, 0.54],
      [-0.20, -0.34, 0.54],
    ],
    0.015,
    0.006,
    7,
    6
  );

  // Mid-Right Background Shrub Trunk tucking behind right base
  addCurvedLimb(
    barkParts,
    [
      [0.34, -0.76, 0.56],
      [0.36, -0.61, 0.56],
      [0.33, -0.47, 0.55],
    ],
    0.022,
    0.009,
    8,
    6
  );

  const barkGeo = mergeAndDispose(barkParts, { boxUvScale: 4.0 });
  clampGeometryToAlcove(barkGeo, 0.062);
  disposables.push(barkGeo);
  root.add(new THREE.Mesh(barkGeo, res.bark));

  // 9. Ultra-Lush Coastal Live-Oak Canopies & Mossy Hillside Tufts (~700 Tri-Plane Cards!)
  const coastalPalette = [0x38582a, 0x679140, 0xa8c860, 0xe4ed94] as const;
  const rng = mulberry32(190428);
  const cards: FoliageCardSpec[] = [];

  const addCanopyLobe = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    count: number,
    sizeMin: number,
    sizeMax: number
  ) => {
    for (let i = 0; i < count; i++) {
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const rDist = Math.pow(rng(), 0.52);
      const dx = Math.sin(phi) * Math.cos(theta) * rDist;
      const dy = Math.cos(phi) * rDist;
      const dz = Math.sin(phi) * Math.sin(theta) * rDist;
      cards.push({
        x: cx + dx * rx,
        y: cy + dy * ry,
        z: cz + dz * rz,
        scale: lerp(sizeMin, sizeMax, rng()),
        scaleY: 0.84 + rng() * 0.24,
        tintHex: rDist < 0.44 ? 0x2b4720 : foliageCardTint(dx, dy, coastalPalette),
      });
    }
  };

  // Foreground-Left Coastal Live-Oak Umbrella Crown (plush & wide, hugging the left vitrine rail!)
  addCanopyLobe(-0.50, -0.68, 0.78, 0.27, 0.20, 0.075, 132, 0.10, 0.165);
  addCanopyLobe(-0.34, -0.64, 0.75, 0.16, 0.14, 0.06, 58, 0.09, 0.145);
  addCanopyLobe(-0.62, -0.84, 0.81, 0.20, 0.22, 0.055, 72, 0.088, 0.138);

  // Foreground-Right Coastal Live-Oak Tall Umbrella Crown (framing right flank, visible trunk below!)
  addCanopyLobe(0.44, -0.52, 0.77, 0.27, 0.22, 0.075, 136, 0.10, 0.165);
  addCanopyLobe(0.28, -0.47, 0.74, 0.16, 0.14, 0.06, 58, 0.09, 0.145);
  addCanopyLobe(0.59, -0.64, 0.80, 0.18, 0.18, 0.055, 64, 0.088, 0.138);

  // Mid-Left Sunlit Background Live Oak behind left shoulder of lighthouse (signature higher silhouette!)
  addCanopyLobe(-0.34, -0.38, 0.56, 0.21, 0.19, 0.065, 92, 0.098, 0.155);

  // Mid-Right Coastal Shrub/Tree behind right shoulder of lighthouse
  addCanopyLobe(0.34, -0.46, 0.56, 0.16, 0.15, 0.055, 54, 0.09, 0.14);

  // Plush lower-left & lower-right mossy fern cushions hugging vitrine corners (keeping compass clear!)
  addCanopyLobe(-0.66, -1.04, 0.83, 0.20, 0.22, 0.045, 64, 0.078, 0.122);
  addCanopyLobe(0.66, -1.14, 0.83, 0.18, 0.16, 0.045, 44, 0.074, 0.114);

  // 145 velvety moss & coastal heather micro-tufts carpeting the hillock & path edges
  for (let i = 0; i < 145; i++) {
    const z = lerp(0.56, 0.84, rng());
    const halfW = maxHalfWidthAtZ(z, 0.072);
    const x = (rng() * 2 - 1) * halfW;
    // Keep winding path, lighthouse base, and antique pocket compass clearly visible!
    if (Math.abs(x - pathCenterX(z)) < 0.066 && z > 0.73) continue;
    if (Math.hypot(x, z - lz) < 0.24) continue;
    if (Math.hypot(x - compX, z - compZ) < 0.12) continue;
    const hy = hillHeight(x, z);
    const isForeground = z > 0.76;
    cards.push({
      x,
      y: hy + 0.024,
      z,
      scale: lerp(0.068, 0.116, rng()),
      scaleY: 0.65 + rng() * 0.22,
      tintHex: isForeground
        ? rng() > 0.45
          ? 0x4b7432
          : 0x628c3c
        : x < 0.14
          ? 0xbcd66c
          : 0x80a644,
    });
  }

  const coastalSwayGroup = new THREE.Group();
  coastalSwayGroup.position.set(0, -1.24, 0);
  coastalSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.leafCards, cards, -1.24));
  root.add(coastalSwayGroup);

  return { coastalSwayGroup, beaconRotor };
}

// ============================================================================
// Chamber 2 — Sculpted 24k Gold Laurel Crown Monument & Fluted Marble Pedestal (Option W2, 1:1)
// ============================================================================

function buildChamber2LaurelMonument(
  root: THREE.Group,
  res: SharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[]
): {
  laurelSwayGroup: THREE.Group;
  wreathGroup: THREE.Group;
} {
  const mz = 0.64;

  // 1. High-Res 32x22 Velvety Emerald Moss Hillock with Winding Sunlit Footpath
  const pathCenterX = (z: number) =>
    Math.sin((z - 0.72) * 6.8) * 0.082 - 0.06 * smoothstep(0.76, 0.87, z);

  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const baseSlope = -1.23 + distFront * 0.49;
    // Rounded classical monument knoll supporting the stepped marble stairs
    const mound = Math.exp(-(x * x * 3.8 + (z - mz) ** 2 * 13.5)) * 0.14;
    // Gentle clearings directly in front of the marble steps so all 4 marble stairs read crisply
    const stairPocket = Math.exp(-(x * x * 14.0 + (z - 0.81) ** 2 * 65.0)) * 0.055;
    // Lush flanking mossy hillocks framing the left and right edges
    const bankL = Math.exp(-((x + 0.54) ** 2 * 4.2 + (z - 0.78) ** 2 * 12)) * 0.21;
    const bankR = Math.exp(-((x - 0.54) ** 2 * 4.2 + (z - 0.78) ** 2 * 12)) * 0.21;
    // Winding sunlit mossy-dirt garden path leading from bottom-left-center up to the marble stairs
    const pDist = Math.abs(x - pathCenterX(z));
    const pathGroove = Math.exp(-pDist * pDist * 40) * 0.028 * smoothstep(0.71, 0.81, z);
    const microRelief =
      Math.sin(x * 7.6 + 0.4) * Math.cos(z * 8.8) * 0.024 +
      Math.sin(x * 13.5 - z * 11.5) * 0.011;
    return baseSlope + mound - stairPocket + bankL + bankR - pathGroove + microRelief;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, z, _tx, tzNorm) => {
    const pDist = Math.abs(x - pathCenterX(z));
    if (pDist < 0.068 && z > 0.74) {
      return tzNorm > 0.83 ? 0x8d8552 : 0xbba96e;
    }
    // Deep rich velvet emerald moss at bottom foreground for razor-sharp "Hackathon Wins / 5×" legibility
    if (tzNorm > 0.74) {
      return x < -0.05 ? 0x42682e : 0x355724;
    }
    if (y > -0.78 && x < 0.22) return 0xc0d86c;
    if (y > -0.94) return 0x84ab44;
    return 0x567e32;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Veined Carrara Marble Stepped Stairs, Attic Base, 16-Flute Column & Molded Abacus Capital
  const marbleParts: THREE.BufferGeometry[] = [];
  const marbleShadowParts: THREE.BufferGeometry[] = [];

  // 4 Crisp Ascending Wide Marble Stairs (y = -0.78 to -0.585) with crisp shadow reveals under each nosing!
  const stairSpecs: [number, number, number, number, number][] = [
    // [w, d, yCenter, zCenter, h]
    [0.57, 0.37, -0.752, mz + 0.016, 0.048],
    [0.515, 0.33, -0.708, mz + 0.009, 0.042],
    [0.46, 0.29, -0.666, mz + 0.003, 0.042],
    [0.41, 0.255, -0.624, mz - 0.002, 0.042],
  ];
  for (const [sw, sd, sy, sz, sh] of stairSpecs) {
    addBoxPart(marbleParts, sw - 0.008, sh - 0.014, sd - 0.008, 0, sy - 0.005, sz); // sunlit stair riser
    addBoxPart(marbleShadowParts, sw - 0.003, 0.007, sd - 0.003, 0, sy + sh * 0.5 - 0.014, sz); // crisp shadow groove under tread!
    addBoxPart(marbleParts, sw + 0.009, 0.013, sd + 0.009, 0, sy + sh * 0.5 - 0.005, sz); // overhanging marble tread nosing
  }

  // Molded Square Plinth Sub-Base resting on top stair (y = -0.602 to -0.552)
  addBoxPart(marbleParts, 0.39, 0.036, 0.315, 0, -0.584, mz);
  addBoxPart(marbleShadowParts, 0.372, 0.014, 0.300, 0, -0.561, mz);

  // Turned Attic Column Base (Torus - Scotia - Fillet - Torus - Astragal, 48-seg Lathe!)
  const atticBaseProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.558),
    new THREE.Vector2(0.198, -0.558),
    new THREE.Vector2(0.206, -0.544), // lower bold torus
    new THREE.Vector2(0.198, -0.528),
    new THREE.Vector2(0.185, -0.520),
    new THREE.Vector2(0.172, -0.506), // concave scotia cove
    new THREE.Vector2(0.184, -0.492), // crisp fillet
    new THREE.Vector2(0.188, -0.480), // upper torus
    new THREE.Vector2(0.178, -0.468),
    new THREE.Vector2(0.168, -0.462),
    new THREE.Vector2(0.164, -0.454),
    new THREE.Vector2(0.001, -0.454),
  ];
  const atticLathe = new THREE.LatheGeometry(atticBaseProfile, 48);
  atticLathe.translate(0, 0, mz);
  marbleParts.push(atticLathe);

  // TRUE 16-Flute Carved Classical Marble Column Drum (y = -0.456 to -0.104) with carved flute AO!
  const flutedDrumGeo = createFlutedColumnGeometry(0.166, 0.354, 16, 10, 12, 0.0215);
  flutedDrumGeo.translate(0, -0.280, mz);
  disposables.push(flutedDrumGeo);
  root.add(new THREE.Mesh(flutedDrumGeo, res.carraraMarble));

  // Turned Classical Capital Necking, Astragal & Flaring Ovolo Echinus (y = -0.106 to -0.044)
  const capitalProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.108),
    new THREE.Vector2(0.163, -0.108),
    new THREE.Vector2(0.175, -0.099), // carved astragal necking ring
    new THREE.Vector2(0.165, -0.090),
    new THREE.Vector2(0.172, -0.082),
    new THREE.Vector2(0.190, -0.066), // flaring ovolo echinus
    new THREE.Vector2(0.202, -0.052),
    new THREE.Vector2(0.198, -0.044),
    new THREE.Vector2(0.001, -0.044),
  ];
  const capLathe = new THREE.LatheGeometry(capitalProfile, 48);
  capLathe.translate(0, 0, mz);
  marbleParts.push(capLathe);

  // Overhanging Stepped Classical Square Abacus Entablature (y = -0.048 to +0.028)
  addBoxPart(marbleShadowParts, 0.380, 0.018, 0.310, 0, -0.039, mz); // crisp bed-molding shadow reveal
  addBoxPart(marbleParts, 0.418, 0.017, 0.338, 0, -0.023, mz); // lower corona fillet
  addBoxPart(marbleShadowParts, 0.414, 0.007, 0.334, 0, -0.012, mz); // sharp shadow soffit under abacus overhang
  addBoxPart(marbleParts, 0.458, 0.029, 0.364, 0, 0.003, mz); // grand overhanging square abacus cap
  addBoxPart(marbleShadowParts, 0.388, 0.010, 0.312, 0, 0.020, mz);
  addBoxPart(marbleParts, 0.282, 0.018, 0.242, 0, 0.029, mz);

  const marbleGeo = mergeAndDispose(marbleParts, { keepColor: true, boxUvScale: 2.35 });
  const marbleShadowGeo = mergeAndDispose(marbleShadowParts, { boxUvScale: 2.35 });
  clampGeometryToAlcove(marbleGeo, 0.06);
  clampGeometryToAlcove(marbleShadowGeo, 0.06);
  disposables.push(marbleGeo, marbleShadowGeo);
  root.add(new THREE.Mesh(marbleGeo, res.carraraMarble));
  root.add(new THREE.Mesh(marbleShadowGeo, res.carraraMarbleShadow));

  // 3. Turned 24k Gold Chalice Pedestal Foot clearly visible beneath the Ribbon Bow (y = +0.037 to +0.162)!
  const footParts: THREE.BufferGeometry[] = [];
  const footProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.037),
    new THREE.Vector2(0.116, 0.037),
    new THREE.Vector2(0.120, 0.048), // crisp beaded gold base rim
    new THREE.Vector2(0.108, 0.058),
    new THREE.Vector2(0.088, 0.072),
    new THREE.Vector2(0.066, 0.090), // sweeping concave bell foot
    new THREE.Vector2(0.046, 0.114),
    new THREE.Vector2(0.036, 0.138), // graceful slender stem neck clearly visible below the bow!
    new THREE.Vector2(0.046, 0.150), // upper gold torus collar cradling the bow knot
    new THREE.Vector2(0.038, 0.160),
    new THREE.Vector2(0.001, 0.160),
  ];
  const footLathe = new THREE.LatheGeometry(footProfile, 48);
  footLathe.translate(0, 0, mz);
  footParts.push(footLathe);

  const footGeo = mergeAndDispose(footParts);
  disposables.push(footGeo);
  root.add(new THREE.Mesh(footGeo, res.chiseledGold));

  // 4. Museum-Grade Sculpted 24k Gold Laurel Wreath, 94 3D Veined Leaves, Berries & Open-Eye Bow!
  const wreathGroup = new THREE.Group();
  wreathGroup.position.set(0, 0.558, mz);
  root.add(wreathGroup);

  const goldMainParts: THREE.BufferGeometry[] = [];
  const goldRecessParts: THREE.BufferGeometry[] = [];

  // Broad regal neoclassical oval wreath matching hackathons_win2_laurel_monument_1796876400361.jpg 1:1!
  // Base knot at y = -0.392 (world +0.166, perched cleanly atop chalice neck!),
  // Crown open V-gap at top (world +0.925, gap ~0.16 wide!)
  const rx = 0.342;
  const ry = 0.376;
  const stemPoint = (side: -1 | 1, t: number): THREE.Vector3 => {
    // theta sweeps from bottom (-PI/2 + 0.06) up around the broad flanks to (+PI/2 - 0.32) for a regal open top gap!
    const theta = lerp(-Math.PI * 0.5 + 0.06, Math.PI * 0.5 - 0.32, t);
    const sx = side * Math.cos(theta) * rx;
    const sy = Math.sin(theta) * ry;
    const sz = Math.sin(t * Math.PI) * 0.014 - 0.005 * Math.cos(t * Math.PI * 2);
    return new THREE.Vector3(sx, sy, sz);
  };

  // Pre-build 3 sleeker, chiseled classical bay-laurel leaf templates with pronounced midrib & graceful arch
  const leafFull = createSculptedLaurelLeafGeometry(0.146, 0.049, 0.025, 0.0115);
  const leafMid = createSculptedLaurelLeafGeometry(0.132, 0.045, 0.022, 0.0105);
  const leafTip = createSculptedLaurelLeafGeometry(0.114, 0.039, 0.019, 0.009);

  const upVec = new THREE.Vector3(0, 1, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const leafMatrix = new THREE.Matrix4();
  const leafQuat = new THREE.Quaternion();
  const basisMat = new THREE.Matrix4();
  const tmpScale = new THREE.Vector3();

  const stampLeaf = (
    target: THREE.BufferGeometry[],
    template: THREE.BufferGeometry,
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    outwardHint: THREE.Vector3,
    scaleL: number,
    scaleW: number,
    rollRad: number
  ) => {
    const yAx = dir.clone().normalize();
    const zAx = outwardHint.clone().addScaledVector(yAx, -outwardHint.dot(yAx));
    if (zAx.lengthSq() < 1e-5) zAx.set(0, 0, 1);
    zAx.normalize();
    const xAx = new THREE.Vector3().crossVectors(yAx, zAx).normalize();
    zAx.crossVectors(xAx, yAx).normalize();

    basisMat.makeBasis(xAx, yAx, zAx);
    leafQuat.setFromRotationMatrix(basisMat);
    if (Math.abs(rollRad) > 1e-4) {
      leafQuat.multiply(new THREE.Quaternion().setFromAxisAngle(upVec, rollRad));
    }
    tmpScale.set(scaleW, scaleL, scaleW);
    leafMatrix.compose(pos, leafQuat, tmpScale);

    const g = template.clone();
    g.applyMatrix4(leafMatrix);
    target.push(g);
  };

  for (const side of [-1, 1] as const) {
    // 4a. Tapered Curved Golden Main Stem (CatmullRom spline tube)
    const stemPts: [number, number, number][] = [];
    for (let s = 0; s <= 18; s++) {
      const pt = stemPoint(side, s / 18);
      stemPts.push([pt.x, pt.y, pt.z]);
    }
    addCurvedLimb(goldRecessParts, stemPts, 0.0135, 0.0052, 26, 10);

    // 4b. 17 Rich Overlapping Classical Triple-Leaf Stations + Apical Crown Tip Leaf per Side (104 leaves total!)
    const stations = 17;
    for (let i = 0; i < stations; i++) {
      const t = lerp(0.055, 0.975, i / (stations - 1));
      const p0 = stemPoint(side, t);
      const pAhead = stemPoint(side, Math.min(1, t + 0.015));
      const pBehind = stemPoint(side, Math.max(0, t - 0.015));
      const tang = new THREE.Vector3().subVectors(pAhead, pBehind).normalize();

      const radOut = new THREE.Vector3(p0.x / rx, p0.y / ry, 0).normalize();
      const radIn = radOut.clone().negate();

      // Generous classical sizing so the upper crown leaves stay regal, dense & sculptural!
      const sizeProfile = lerp(1.06, 0.84, Math.pow(t, 1.35)) * (i === 0 ? 0.88 : 1.0);
      const tmpl = t < 0.44 ? leafFull : t < 0.80 ? leafMid : leafTip;
      const alt = i % 2 === 0 ? 1 : -1;

      // 1) Outer sweeping leaf
      const outerDir = tang
        .clone()
        .multiplyScalar(0.76)
        .addScaledVector(radOut, 0.61)
        .addScaledVector(zAxis, 0.16 * alt)
        .normalize();
      const outerAnchor = p0
        .clone()
        .addScaledVector(radOut, 0.006)
        .addScaledVector(zAxis, -0.005 * alt);
      const outerHint = zAxis
        .clone()
        .multiplyScalar(0.86)
        .addScaledVector(radOut, 0.36)
        .normalize();
      stampLeaf(
        goldMainParts,
        tmpl,
        outerAnchor,
        outerDir,
        outerHint,
        sizeProfile * 1.04,
        sizeProfile * 1.02,
        side * -0.24 + alt * 0.08
      );

      // 2) Inner sweeping leaf
      const innerDir = tang
        .clone()
        .multiplyScalar(0.79)
        .addScaledVector(radIn, 0.57)
        .addScaledVector(zAxis, -0.14 * alt)
        .normalize();
      const innerAnchor = p0
        .clone()
        .addScaledVector(radIn, 0.005)
        .addScaledVector(zAxis, 0.004 * alt);
      const innerHint = zAxis
        .clone()
        .multiplyScalar(0.86)
        .addScaledVector(radIn, 0.32)
        .normalize();
      stampLeaf(
        goldMainParts,
        tmpl,
        innerAnchor,
        innerDir,
        innerHint,
        sizeProfile * 0.98,
        sizeProfile * 0.96,
        side * 0.25 - alt * 0.08
      );

      // 3) Front overlapping relief leaf hugging the stem (all the way up to station 15!)
      if (i >= 1 && i <= stations - 2) {
        const midDir = tang
          .clone()
          .multiplyScalar(0.92)
          .addScaledVector(radOut, 0.15 * alt)
          .addScaledVector(zAxis, 0.26)
          .normalize();
        const midAnchor = p0
          .clone()
          .addScaledVector(tang, -0.011)
          .addScaledVector(zAxis, 0.010);
        const midHint = zAxis
          .clone()
          .multiplyScalar(0.94)
          .addScaledVector(radOut, 0.18 * alt)
          .normalize();
        stampLeaf(
          goldMainParts,
          leafMid,
          midAnchor,
          midDir,
          midHint,
          sizeProfile * 0.85,
          sizeProfile * 0.86,
          0.16 * alt
        );
      }

      // 4c. Gleaming 24k Gold Laurel Berries tucked organically between leaf pairs
      if (i >= 1 && i <= stations - 3 && i % 2 === 1) {
        const berryOffset = i % 4 === 1 ? radOut : radIn;
        const bPos = p0
          .clone()
          .addScaledVector(berryOffset, 0.025)
          .addScaledVector(tang, 0.013)
          .addScaledVector(zAxis, 0.014);
        const berry = new THREE.SphereGeometry(0.0105, 10, 8);
        berry.scale(0.9, 1.15, 0.9);
        berry.translate(bPos.x, bPos.y, bPos.z);
        goldRecessParts.push(berry);

        const bPos2 = p0
          .clone()
          .addScaledVector(berryOffset, 0.018)
          .addScaledVector(tang, 0.026)
          .addScaledVector(zAxis, 0.018);
        const berry2 = new THREE.SphereGeometry(0.009, 10, 8);
        berry2.scale(0.9, 1.15, 0.9);
        berry2.translate(bPos2.x, bPos2.y, bPos2.z);
        goldMainParts.push(berry2);
      }
    }

    // 4d. Graceful Apical Crown Tip Leaf curving serenely inward across the open royal crown gap!
    const tipP = stemPoint(side, 1.0);
    const tipPrev = stemPoint(side, 0.95);
    const tipTang = new THREE.Vector3().subVectors(tipP, tipPrev).normalize();
    const crownInward = new THREE.Vector3(-side * 0.25, 0.13, 0.06);
    const tipDir = tipTang.clone().add(crownInward).normalize();
    stampLeaf(goldMainParts, leafTip, tipP, tipDir, zAxis, 0.95, 0.92, side * 0.16);
  }

  leafFull.dispose();
  leafMid.dispose();
  leafTip.dispose();

  // 5. Sculpted 24k Gold Classical Ribbon Bow with Graceful Loops & Broad S-Curved Swallowtail Tails!
  const knotY = -0.394; // world +0.164 — perched cleanly above the slender chalice neck!
  const knotZ = 0.028;

  // Plump sculpted center ribbon knot
  const knotCore = new THREE.SphereGeometry(0.029, 18, 14);
  knotCore.scale(1.12, 0.92, 0.86);
  knotCore.translate(0, knotY, knotZ);
  goldMainParts.push(knotCore);

  const knotBand = new THREE.TorusGeometry(0.025, 0.0078, 10, 24);
  knotBand.rotateY(Math.PI * 0.5);
  knotBand.scale(1.0, 1.12, 1.0);
  knotBand.translate(0, knotY, knotZ + 0.003);
  goldRecessParts.push(knotBand);

  // Symmetrical broad silk-gold bow loops + sweeping S-curved swallowtail tails!
  for (const side of [-1, 1] as const) {
    // Graceful broad arched bow loop with crisp open eye (matching reference silhouette!)
    addSculptedRibbonStrip(
      goldMainParts,
      [
        [side * 0.012, knotY + 0.008, knotZ + 0.004],
        [side * 0.056, knotY + 0.066, knotZ + 0.024],
        [side * 0.116, knotY + 0.064, knotZ + 0.018],
        [side * 0.114, knotY + 0.014, knotZ + 0.008],
        [side * 0.058, knotY - 0.008, knotZ + 0.002],
        [side * 0.010, knotY - 0.004, knotZ + 0.002],
      ],
      (t) => lerp(0.022, 0.038, Math.sin(t * Math.PI)),
      0.009,
      26,
      false
    );

    // Subtle shaded interior bow rim accent (keeps the open eye crisp!)
    addSculptedRibbonStrip(
      goldRecessParts,
      [
        [side * 0.016, knotY + 0.006, knotZ - 0.003],
        [side * 0.062, knotY + 0.054, knotZ - 0.004],
        [side * 0.104, knotY + 0.052, knotZ - 0.004],
        [side * 0.100, knotY + 0.012, knotZ - 0.003],
        [side * 0.018, knotY - 0.004, knotZ - 0.003],
      ],
      (t) => lerp(0.014, 0.022, Math.sin(t * Math.PI)),
      0.006,
      18,
      false
    );

    // Lush S-curved flowing swallowtail ribbon tail sweeping gracefully outward beside the chalice foot!
    addSculptedRibbonStrip(
      goldMainParts,
      [
        [side * 0.014, knotY - 0.006, knotZ + 0.008],
        [side * 0.064, knotY - 0.026, knotZ + 0.028],
        [side * 0.124, knotY - 0.064, knotZ + 0.026],
        [side * 0.172, knotY - 0.096, knotZ + 0.030],
        [side * 0.214, knotY - 0.108, knotZ + 0.034],
      ],
      (t) => lerp(0.028, 0.050, Math.pow(t, 0.68)),
      0.008,
      26,
      true
    );
  }

  const goldMainGeo = mergeAndDispose(goldMainParts);
  const goldRecessGeo = mergeAndDispose(goldRecessParts);
  disposables.push(goldMainGeo, goldRecessGeo);
  wreathGroup.add(new THREE.Mesh(goldMainGeo, res.chiseledGold));
  wreathGroup.add(new THREE.Mesh(goldRecessGeo, res.goldRecess));

  // 6. Moss-Draped Garden Stones tucked subtly into the hillside foliage
  const rockParts: THREE.BufferGeometry[] = [];
  const rockSpecs: [number, number, number, number, number, number, number, number][] = [
    [-0.36, -0.86, 0.74, 0.088, 0.044, 0.054, 0.7, 239],
    [0.37, -0.87, 0.74, 0.086, 0.042, 0.052, -0.9, 251],
    [-0.48, -1.08, 0.81, 0.082, 0.040, 0.050, 0.4, 211],
    [0.48, -1.10, 0.81, 0.080, 0.038, 0.048, -0.5, 223],
  ];
  const colTmp = new THREE.Color();
  for (const [rxp, ryp, rzp, sx, sy, sz, rotY, seed] of rockSpecs) {
    const rock = new THREE.IcosahedronGeometry(1, 2);
    const pos = rock.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n1 = fbmTile(vx * 0.5 + 0.5, vy * 0.5 + vz * 0.3 + 0.5, 4, 3, seed);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      const disp = 0.80 + ridge * 0.28;
      const flatBot = vy < -0.35 ? -0.35 + (vy + 0.35) * 0.35 : vy;
      pos.setXYZ(i, vx * sx * disp, flatBot * sy * disp, vz * sz * disp);

      if (vy < -0.05) {
        colTmp.setHex(0x476535);
      } else if (vy > 0.25 && vx < 0.25) {
        colTmp.setHex(0xb8b290);
      } else {
        colTmp.setHex(0x7e8564);
      }
      colors[i * 3] = colTmp.r;
      colors[i * 3 + 1] = colTmp.g;
      colors[i * 3 + 2] = colTmp.b;
    }
    rock.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    rock.rotateY(rotY);
    rock.translate(rxp, ryp, rzp);
    clampGeometryToAlcove(rock, 0.06);
    rock.computeVertexNormals();
    rockParts.push(rock);
  }
  const rockGeo = mergeAndDispose(rockParts, { keepColor: true, boxUvScale: 3.2 });
  disposables.push(rockGeo);
  root.add(new THREE.Mesh(rockGeo, res.alpineGranite));

  // 7. 4 Gnarled Classical Olive / Live-Oak Trees framing the Marble Pedestal (visible dark trunks!)
  const barkParts: THREE.BufferGeometry[] = [];

  // Foreground-Left Gnarled Oak rising visibly beside "Hackathon Wins"
  addCurvedLimb(
    barkParts,
    [
      [-0.49, -1.19, 0.80],
      [-0.47, -1.00, 0.79],
      [-0.45, -0.82, 0.78],
      [-0.46, -0.66, 0.77],
    ],
    0.042,
    0.016,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.46, -0.85, 0.78],
      [-0.55, -0.75, 0.79],
      [-0.62, -0.65, 0.80],
    ],
    0.020,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.45, -0.80, 0.78],
      [-0.36, -0.70, 0.76],
      [-0.29, -0.61, 0.75],
    ],
    0.018,
    0.007,
    8,
    6
  );

  // Foreground-Right Tall Graceful Oak rising visibly beside "5×"
  addCurvedLimb(
    barkParts,
    [
      [0.44, -1.19, 0.80],
      [0.47, -0.96, 0.79],
      [0.45, -0.75, 0.78],
      [0.40, -0.55, 0.76],
    ],
    0.044,
    0.016,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [0.46, -0.79, 0.78],
      [0.55, -0.67, 0.79],
      [0.62, -0.56, 0.80],
    ],
    0.020,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [0.43, -0.69, 0.77],
      [0.34, -0.58, 0.75],
      [0.27, -0.48, 0.74],
    ],
    0.018,
    0.007,
    8,
    6
  );

  // Mid-Left Sunlit Background Oak peeking directly behind left corner of the marble stairs!
  addCurvedLimb(
    barkParts,
    [
      [-0.36, -0.82, 0.56],
      [-0.38, -0.63, 0.55],
      [-0.35, -0.44, 0.55],
    ],
    0.028,
    0.012,
    10,
    7
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.37, -0.58, 0.55],
      [-0.28, -0.46, 0.54],
      [-0.22, -0.37, 0.54],
    ],
    0.015,
    0.006,
    7,
    6
  );

  // Mid-Right Background Shrub-Tree tucking behind right edge of pedestal
  addCurvedLimb(
    barkParts,
    [
      [0.36, -0.80, 0.56],
      [0.38, -0.64, 0.56],
      [0.35, -0.50, 0.55],
    ],
    0.022,
    0.009,
    8,
    6
  );

  const barkGeo = mergeAndDispose(barkParts, { boxUvScale: 4.0 });
  clampGeometryToAlcove(barkGeo, 0.062);
  disposables.push(barkGeo);
  root.add(new THREE.Mesh(barkGeo, res.bark));

  // 8. Ultra-Lush Mediterranean Olive & Live-Oak Canopies + Foreground Moss Shrubs (~810 Tri-Plane Cards!)
  const gardenPalette = [0x37572a, 0x659040, 0xa8c860, 0xe4ee96] as const;
  const rng = mulberry32(550524);
  const cards: FoliageCardSpec[] = [];

  const addCanopyLobe = (
    cx: number,
    cy: number,
    czPos: number,
    rxL: number,
    ryL: number,
    rzL: number,
    count: number,
    sizeMin: number,
    sizeMax: number
  ) => {
    for (let i = 0; i < count; i++) {
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const rDist = Math.pow(rng(), 0.52);
      const dx = Math.sin(phi) * Math.cos(theta) * rDist;
      const dy = Math.cos(phi) * rDist;
      const dz = Math.sin(phi) * Math.sin(theta) * rDist;
      cards.push({
        x: cx + dx * rxL,
        y: cy + dy * ryL,
        z: czPos + dz * rzL,
        scale: lerp(sizeMin, sizeMax, rng()),
        scaleY: 0.84 + rng() * 0.24,
        tintHex: rDist < 0.44 ? 0x2b4720 : foliageCardTint(dx, dy, gardenPalette),
      });
    }
  };

  // Foreground-Left Gnarled Oak Crown (lifted slightly so gnarled trunk shows cleanly underneath!)
  addCanopyLobe(-0.50, -0.64, 0.78, 0.26, 0.19, 0.075, 134, 0.10, 0.16);
  addCanopyLobe(-0.34, -0.61, 0.75, 0.16, 0.13, 0.06, 56, 0.09, 0.145);
  addCanopyLobe(-0.62, -0.78, 0.81, 0.19, 0.18, 0.055, 64, 0.088, 0.138);

  // Foreground-Right Tall Graceful Oak Crown (visible trunk framing "5×" below!)
  addCanopyLobe(0.45, -0.50, 0.77, 0.27, 0.21, 0.075, 138, 0.10, 0.165);
  addCanopyLobe(0.29, -0.46, 0.74, 0.16, 0.14, 0.06, 56, 0.09, 0.145);
  addCanopyLobe(0.60, -0.62, 0.80, 0.18, 0.17, 0.055, 62, 0.088, 0.138);

  // Mid-Left Sunlit Background Oak peeking behind the marble stairs (signature silhouette!)
  addCanopyLobe(-0.35, -0.39, 0.56, 0.22, 0.19, 0.065, 98, 0.098, 0.155);

  // Mid-Right Background Shrub-Tree behind right side of pedestal
  addCanopyLobe(0.36, -0.47, 0.56, 0.16, 0.15, 0.055, 52, 0.09, 0.14);

  // Compact emerald moss shrubs hugging the lower foreground hills (matching reference!)
  addCanopyLobe(-0.64, -1.04, 0.83, 0.20, 0.20, 0.045, 56, 0.078, 0.12);
  addCanopyLobe(0.64, -1.06, 0.83, 0.20, 0.19, 0.045, 54, 0.076, 0.118);
  addCanopyLobe(-0.42, -1.16, 0.835, 0.11, 0.075, 0.035, 22, 0.062, 0.095);
  addCanopyLobe(0.28, -1.17, 0.835, 0.12, 0.075, 0.035, 24, 0.062, 0.095);

  // 135 velvety moss & compact emerald shrub tufts carpeting the rolling hills & path borders
  for (let i = 0; i < 135; i++) {
    const z = lerp(0.56, 0.84, rng());
    const halfW = maxHalfWidthAtZ(z, 0.072);
    const x = (rng() * 2 - 1) * halfW;
    if (Math.abs(x - pathCenterX(z)) < 0.065 && z > 0.73) continue;
    if (Math.abs(x) < 0.29 && z < 0.79 && z > 0.48) continue; // keep marble stairs crisp!
    const hy = hillHeight(x, z);
    const isForeground = z > 0.76;
    cards.push({
      x,
      y: hy + 0.024,
      z,
      scale: lerp(0.066, 0.116, rng()),
      scaleY: 0.65 + rng() * 0.22,
      tintHex: isForeground
        ? rng() > 0.45
          ? 0x456b2e
          : 0x5c8438
        : x < 0.14
          ? 0xb8d46a
          : 0x7da442,
    });
  }

  const laurelSwayGroup = new THREE.Group();
  laurelSwayGroup.position.set(0, -1.24, 0);
  laurelSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.leafCards, cards, -1.24));
  root.add(laurelSwayGroup);

  return { laurelSwayGroup, wreathGroup };
}

// ============================================================================
// Chamber 3 — Real 1:1 3D BSA Logo Emblem, Alpine Granite Crag & Pine Forest
// ============================================================================

function buildChamber3EagleScout(
  root: THREE.Group,
  res: SharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[],
  extraDisposers: (() => void)[]
): {
  pineSwayGroup: THREE.Group;
  emblemGroup: THREE.Group;
  emblemBaseY: number;
} {
  const ez = 0.65;

  // 1. High-Res 32x22 Velvety Alpine Moss & Mountain Heather Hillside
  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const base = -1.20 + distFront * 0.48;
    const peakRise = Math.exp(-(x * x * 4.2 + (z - 0.61) ** 2 * 13)) * 0.26;
    const sideHills = Math.pow(Math.abs(x), 1.38) * 0.35 * (0.52 + 0.48 * distFront);
    const rough = Math.sin(x * 8.6) * Math.cos(z * 9.4) * 0.026;
    return base + peakRise + sideHills + rough;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, _z, _tx, tzNorm) => {
    if (tzNorm > 0.74) return 0x2c4d28;
    if (y > -0.74) return 0x6f9450;
    if (x < -0.1) return 0x4e7639;
    return 0x3c6231;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Sculpted Multi-Layered Rough-Hewn Alpine Granite Crag + Honored Stone Monument Pedestal
  const cragParts: THREE.BufferGeometry[] = [];
  const cragSpecs: [number, number, number, number, number, number, number, number][] = [
    [0.0, -0.44, ez - 0.02, 0.28, 0.25, 0.14, 0.25, 11],
    [-0.23, -0.60, ez - 0.03, 0.26, 0.23, 0.13, 0.9, 23],
    [0.24, -0.62, ez - 0.03, 0.25, 0.22, 0.13, -0.7, 37],
    [-0.08, -0.76, ez + 0.04, 0.27, 0.20, 0.12, 0.4, 53],
    [0.16, -0.78, ez + 0.03, 0.24, 0.18, 0.11, -1.0, 67],
  ];

  const colTmp = new THREE.Color();
  for (const [cx, cy, czPos, sx, sy, sz, rotY, seed] of cragSpecs) {
    const rock = new THREE.IcosahedronGeometry(1, 2);
    const pos = rock.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n1 = fbmTile(vx * 0.5 + 0.5, vy * 0.5 + vz * 0.3 + 0.5, 4, 3, seed);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      const peakTaper = lerp(1.22, 0.62, clamp((vy + 1) * 0.5, 0, 1));
      const disp = 0.76 + ridge * 0.38;
      const flatTop = vy > 0.6 ? 0.6 + (vy - 0.6) * 0.3 : vy;

      const fx = vx * sx * disp * peakTaper;
      const fy = flatTop * sy * disp;
      const fz = vz * sz * disp * peakTaper;
      pos.setXYZ(i, fx, fy, fz);

      const worldY = cy + fy;
      if (worldY < -0.76) {
        colTmp.setHex(0x637e50);
      } else if (vy > 0.3 && vx < 0.28) {
        colTmp.setHex(0xf3ebdc);
      } else if (vx > 0.22) {
        colTmp.setHex(0x9a9389);
      } else {
        colTmp.setHex(0xd4cab7);
      }
      colors[i * 3] = colTmp.r;
      colors[i * 3 + 1] = colTmp.g;
      colors[i * 3 + 2] = colTmp.b;
    }

    rock.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    rock.rotateY(rotY);
    rock.translate(cx, cy, czPos);
    clampGeometryToAlcove(rock, 0.06);
    rock.computeVertexNormals();
    cragParts.push(rock);
  }

  const cragGeo = mergeAndDispose(cragParts, { keepColor: true, boxUvScale: 2.8 });
  disposables.push(cragGeo);
  root.add(new THREE.Mesh(cragGeo, res.alpineGranite));

  // Carved Honored Limestone & Antique-Brass Display Plinth crowning the Granite Summit (y = -0.26..-0.18)
  const plinthParts: THREE.BufferGeometry[] = [];
  addCylPart(plinthParts, 0.165, 0.19, 0.048, 36, 0, -0.235, ez);
  addCylPart(plinthParts, 0.135, 0.155, 0.036, 36, 0, -0.196, ez);
  const plinthGeo = mergeAndDispose(plinthParts, { boxUvScale: 2.8 });
  disposables.push(plinthGeo);
  root.add(new THREE.Mesh(plinthGeo, res.limestoneTrim));

  const collarParts: THREE.BufferGeometry[] = [];
  const collarRing = new THREE.TorusGeometry(0.136, 0.011, 14, 40);
  collarRing.rotateX(Math.PI * 0.5);
  collarRing.translate(0, -0.178, ez);
  collarParts.push(collarRing);
  // Sculpted museum brass cradle stem seating the bottom fleur-de-lis spear cleanly into the granite plinth!
  addCylPart(collarParts, 0.036, 0.068, 0.036, 24, 0, -0.168, ez);
  addCylPart(collarParts, 0.022, 0.034, 0.026, 20, 0, -0.146, ez);
  const collarGeo = mergeAndDispose(collarParts);
  disposables.push(collarGeo);
  root.add(new THREE.Mesh(collarGeo, res.brass));

  // 3. Lush Multi-Layered Alpha-Cutout Alpine Conifer Pine Forest (18 Pointed Mountain Spruces!)
  const pineSpecs: [number, number, number, number][] = [
    [-0.62, -0.90, 0.80, 1.42],
    [-0.50, -0.82, 0.77, 1.52],
    [-0.38, -0.74, 0.62, 1.28],
    [-0.58, -1.04, 0.82, 1.18],
    [-0.43, -1.02, 0.81, 1.18],
    [-0.27, -1.06, 0.81, 1.02],
    [-0.13, -1.12, 0.82, 0.88],
    [-0.26, -0.68, 0.54, 1.10],
    [-0.46, -0.68, 0.58, 1.24],
    [0.62, -0.90, 0.80, 1.44],
    [0.50, -0.82, 0.77, 1.48],
    [0.38, -0.74, 0.62, 1.30],
    [0.58, -1.04, 0.82, 1.18],
    [0.43, -1.02, 0.81, 1.16],
    [0.27, -1.06, 0.81, 1.02],
    [0.13, -1.12, 0.82, 0.88],
    [0.26, -0.68, 0.54, 1.08],
    [0.46, -0.68, 0.58, 1.22],
  ];

  const pineTrunkParts: THREE.BufferGeometry[] = [];
  const pineCards: FoliageCardSpec[] = [];
  const pineRng = mulberry32(733104);

  for (const [pxRaw, pyBase, pzRaw, sc] of pineSpecs) {
    const maxCardHalf = 0.115 * sc;
    const pz = clamp(pzRaw, Z_MIN + maxCardHalf + 0.015, Z_MAX - maxCardHalf - 0.015);
    const maxX = Math.max(
      0.02,
      Math.min(
        X_WINDOW_MAX - maxCardHalf - 0.012,
        pz - 0.056 - maxCardHalf * 1.45 - 0.012
      )
    );
    const px = clamp(pxRaw, -maxX, maxX);

    const treeH = 0.54 * sc;
    addCylPart(pineTrunkParts, 0.004 * sc, 0.018 * sc, treeH * 0.9, 6, px, pyBase + treeH * 0.44, pz);

    // 6 tapering feathery evergreen spruce whorls (NO geometric cones!)
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const frac = t / (tiers - 1);
      const ty = pyBase + treeH * (0.18 + frac * 0.82);
      const tierRadius = 0.054 * (1 - frac * 0.9) * sc;
      const cardScale = (0.162 - frac * 0.106) * sc;
      const clustersInTier = t >= tiers - 2 ? 1 : t === 0 ? 4 : 3;

      for (let k = 0; k < clustersInTier; k++) {
        const ang = (k / clustersInTier) * Math.PI * 2 + t * 1.15 + pineRng() * 0.35;
        const ox = clustersInTier === 1 ? 0 : Math.cos(ang) * tierRadius;
        const oz = clustersInTier === 1 ? 0 : Math.sin(ang) * tierRadius * 0.55;
        let tintHex: number;
        if (pz > 0.79 && t < 2) {
          tintHex = 0x385e3e;
        } else if (frac > 0.72 && px < 0.25) {
          tintHex = 0xcbe692;
        } else if (frac > 0.36) {
          tintHex = 0x86b560;
        } else {
          tintHex = 0x507c49;
        }
        pineCards.push({
          x: px + ox,
          y: ty + (pineRng() - 0.5) * 0.014,
          z: pz + oz,
          scale: cardScale * (0.92 + pineRng() * 0.16),
          scaleY: 0.96 + frac * 0.58,
          tintHex,
        });
      }
    }
  }

  const pineTrunkGeo = mergeAndDispose(pineTrunkParts, { boxUvScale: 4.0 });
  disposables.push(pineTrunkGeo);
  root.add(new THREE.Mesh(pineTrunkGeo, res.bark));

  const pineSwayGroup = new THREE.Group();
  pineSwayGroup.position.set(0, -1.22, 0);
  pineSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.pineCards, pineCards, -1.22));
  root.add(pineSwayGroup);

  // 115 velvety alpine moss & heather tufts carpeting the mountain slope & rock ledges
  const alpineTufts: FoliageCardSpec[] = [];
  for (let i = 0; i < 115; i++) {
    const z = lerp(0.55, 0.835, pineRng());
    const halfW = maxHalfWidthAtZ(z, 0.075);
    const x = (pineRng() * 2 - 1) * halfW;
    const hy = hillHeight(x, z);
    alpineTufts.push({
      x,
      y: hy + 0.025,
      z,
      scale: lerp(0.075, 0.135, pineRng()),
      scaleY: 0.65 + pineRng() * 0.24,
      tintHex: z > 0.75 ? 0x385c30 : x < 0.1 ? 0x82ab52 : 0x547e3c,
    });
  }
  root.add(createFoliageCardsMesh(triCardGeo, res.leafCards, alpineTufts));

  // 4. REAL 1:1 3D BSA Logo Emblem (Fleur-de-lis + Eagle + Stars-and-Stripes Shield)
  const bsa = createBsaEmblem3D("terrarium");
  extraDisposers.push(() => bsa.dispose());

  // Auto-normalize emblem height & center cleanly atop the alpine granite monument plinth (y = -0.16..+0.96)
  bsa.group.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(bsa.group);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const maxDim = Math.max(rawSize.x, rawSize.y, 0.001);
  // Keep width strictly inside <= 0.96 (|x| <= 0.48 at z = 0.65 -> huge margin from 45-deg wall!)
  const targetH = 1.06;
  const targetW = 0.96;
  const emblemScale = Math.min(targetH / Math.max(rawSize.y, 0.001), targetW / Math.max(rawSize.x, 0.001), 1.15 / maxDim);

  bsa.group.scale.setScalar(emblemScale);
  bsa.group.position.set(
    -rawCenter.x * emblemScale,
    -rawBox.min.y * emblemScale,
    -rawCenter.z * emblemScale
  );

  const emblemBaseY = -0.148;
  const emblemGroup = new THREE.Group();
  emblemGroup.position.set(0, emblemBaseY, ez);
  emblemGroup.add(bsa.group);
  root.add(emblemGroup);

  return { pineSwayGroup, emblemGroup, emblemBaseY };
}

// ============================================================================
// Public Entry Point
// ============================================================================

/**
 * Populates the 4 alcoveRoots with museum-grade high-detail procedural botanical & architectural dioramas:
 * - 0: UT Austin Tower (real semicircular arches, recessed windows/mullions, dentil cornices, 48-seg gilded clock) & Live-Oak Terrarium
 * - 1: Sunlit Coastal Limestone & Brushed-Brass Lighthouse with Fresnel Beacon, Live-Oak Hillock & Pocket Compass
 * - 2: Sculpted 24k Gold Laurel Crown Monument (94 3D veined leaves, bow & berries) atop a 16-Flute Carrara Marble Pedestal
 * - 3: Real 1:1 3D BSA Logo Emblem atop a Jagged Alpine Granite Crag & 18-Tree Conifer Pine Forest
 */
export function populateBotanicalDioramas(alcoveRoots: THREE.Group[]): DioramasHandle {
  const res = createSharedResources();
  const disposables: THREE.BufferGeometry[] = [];
  const extraDisposers: (() => void)[] = [];

  const triCardGeo = createTriCardGeometry();
  disposables.push(triCardGeo);

  const c0 = alcoveRoots[0]
    ? buildChamber0UTAustin(alcoveRoots[0], res, triCardGeo, disposables)
    : null;
  const c1 = alcoveRoots[1]
    ? buildChamber1Lighthouse(alcoveRoots[1], res, triCardGeo, disposables)
    : null;
  const c2 = alcoveRoots[2]
    ? buildChamber2LaurelMonument(alcoveRoots[2], res, triCardGeo, disposables)
    : null;
  const c3 = alcoveRoots[3]
    ? buildChamber3EagleScout(alcoveRoots[3], res, triCardGeo, disposables, extraDisposers)
    : null;

  const update = (tSec: number, _dt: number) => {
    void _dt;

    if (c0) {
      c0.oakSwayGroup.rotation.z = Math.sin(tSec * 1.1) * 0.007;
      c0.oakSwayGroup.rotation.x = Math.cos(tSec * 0.8) * 0.0038;
    }

    if (c1) {
      c1.coastalSwayGroup.rotation.z = Math.sin(tSec * 1.05 + 0.8) * 0.0068;
      c1.coastalSwayGroup.rotation.x = Math.cos(tSec * 0.78 + 0.4) * 0.0035;
      c1.beaconRotor.rotation.y = tSec * 0.82;
      const beaconPulse = 0.5 + 0.5 * Math.sin(tSec * 2.1);
      res.beaconCore.emissiveIntensity = 1.65 + beaconPulse * 0.55;
      res.beaconHalo.opacity = 0.19 + beaconPulse * 0.11;
    }

    if (c2) {
      c2.laurelSwayGroup.rotation.z = Math.sin(tSec * 0.98 + 1.4) * 0.0065;
      c2.laurelSwayGroup.rotation.x = Math.cos(tSec * 0.76 + 0.9) * 0.0034;
      // Subtle majestic museum sun-glint breathing across the 24k gold laurel leaves
      c2.wreathGroup.rotation.y = Math.sin(tSec * 0.55) * 0.018;
      res.chiseledGold.emissiveIntensity = 0.065 + 0.045 * (0.5 + 0.5 * Math.sin(tSec * 1.4));
    }

    if (c3) {
      c3.pineSwayGroup.rotation.z = Math.sin(tSec * 1.3 + 2.2) * 0.006;
      // Subtle dignified museum gleam motion on the 3D BSA emblem
      c3.emblemGroup.position.y = c3.emblemBaseY + Math.sin(tSec * 1.1) * 0.005;
      c3.emblemGroup.rotation.y = Math.sin(tSec * 0.65) * 0.07;
    }
  };

  const dispose = () => {
    for (const fn of extraDisposers) {
      fn();
    }
    for (const geo of disposables) {
      geo.dispose();
    }
    for (const mat of res.materials) {
      mat.dispose();
    }
    for (const tex of res.textures) {
      tex.dispose();
    }
  };

  return { update, dispose };
}
