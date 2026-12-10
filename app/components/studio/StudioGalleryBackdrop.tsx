"use client";

import React, { useEffect, useRef } from "react";

/* ============================================================================
   DETERMINISTIC MATH, PRNG & NOISE HELPERS
   ============================================================================ */

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash1D(n: number, seed: number): number {
  let x = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = hash1D(i, seed);
  const b = hash1D(i + 1, seed);
  return a + (b - a) * u;
}

function fbm1D(x: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * (smoothNoise1D(x * freq + o * 17.31, seed + o * 97) - 0.5);
    norm += amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return sum / norm;
}

/** Cosine-interpolated silhouette anchor envelope so ridges feel sculpted, never synthetic. */
function sampleAnchors(
  u: number,
  anchors: readonly (readonly [number, number])[],
): number {
  if (u <= anchors[0][0]) return anchors[0][1];
  const last = anchors[anchors.length - 1];
  if (u >= last[0]) return last[1];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [x0, y0] = anchors[i];
    const [x1, y1] = anchors[i + 1];
    if (u >= x0 && u <= x1) {
      const t = (u - x0) / Math.max(1e-5, x1 - x0);
      const eased = (1 - Math.cos(t * Math.PI)) * 0.5;
      return y0 + (y1 - y0) * eased;
    }
  }
  return last[1];
}

/* ============================================================================
   PART 1: SEAMLESS 384x384 HANDMADE KŌZO MULBERRY WASHI PAPER TILE (0ms/frame)
   ============================================================================ */

/**
 * Generates a seamless 384x384 tile of tactile handmade *kōzo* mulberry washi
 * paper (whisper-faint silk fibers, subtle laid screen lines, and organic
 * mulberry bark flecks) applied once via CSS background-image (0ms/frame).
 */
function createKozoPaperTileDataUrl(): string | null {
  const size = 384;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = createRng(0x6b6f7a6f);
  ctx.clearRect(0, 0, size, size);

  // 1. Soft organic handmade paper pulp density mottling (wrapped seamlessly across tile)
  for (let i = 0; i < 34; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 36 + rand() * 72;
    const warmHighlight = rand() > 0.45;
    const color = warmHighlight
      ? `rgba(255, 253, 246, ${(0.18 + rand() * 0.16).toFixed(3)})`
      : `rgba(218, 206, 184, ${(0.08 + rand() * 0.08).toFixed(3)})`;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        if (
          cx + ox + r < 0 ||
          cx + ox - r > size ||
          cy + oy + r < 0 ||
          cy + oy - r > size
        ) {
          continue;
        }
        const grad = ctx.createRadialGradient(
          cx + ox,
          cy + oy,
          0,
          cx + ox,
          cy + oy,
          r,
        );
        grad.addColorStop(0, color);
        grad.addColorStop(1, "rgba(247, 244, 236, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
      }
    }
  }

  // 2. Whisper-faint horizontal *sugeta* bamboo-mold laid screen striations
  ctx.lineWidth = 0.6;
  for (let y = 3; y < size; y += 6) {
    const alpha = 0.018 + rand() * 0.016;
    ctx.strokeStyle = `rgba(148, 134, 108, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(size, y + 0.5 + (rand() - 0.5) * 0.8);
    ctx.stroke();
  }

  // 3. Long silky *kōzo* mulberry fibers (wrapped seamlessly across tile edges)
  ctx.lineCap = "round";
  for (let i = 0; i < 175; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 11 + rand() * 30;
    const baseAngle = rand() > 0.72 ? Math.PI * 0.5 : 0;
    const angle = baseAngle + (rand() - 0.5) * 1.15;
    const bend = (rand() - 0.5) * 9;
    const mx = x + Math.cos(angle) * len * 0.5 - Math.sin(angle) * bend;
    const my = y + Math.sin(angle) * len * 0.5 + Math.cos(angle) * bend;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;

    const tone = rand();
    if (tone < 0.44) {
      ctx.strokeStyle = `rgba(255, 253, 248, ${(0.34 + rand() * 0.28).toFixed(3)})`;
    } else if (tone < 0.84) {
      ctx.strokeStyle = `rgba(166, 149, 120, ${(0.065 + rand() * 0.065).toFixed(3)})`;
    } else {
      ctx.strokeStyle = `rgba(128, 110, 84, ${(0.085 + rand() * 0.075).toFixed(3)})`;
    }
    ctx.lineWidth = 0.4 + rand() * 0.65;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        if (
          x + ox < -42 ||
          x + ox > size + 42 ||
          y + oy < -42 ||
          y + oy > size + 42
        ) {
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(mx + ox, my + oy, ex + ox, ey + oy);
        ctx.stroke();
      }
    }
  }

  // 4. Sparse tiny organic *chiri* bark flecks
  for (let i = 0; i < 18; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 0.7 + rand() * 1.3;
    const ry = 0.4 + rand() * 0.7;
    const rot = rand() * Math.PI;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = `rgba(124, 106, 80, ${(0.09 + rand() * 0.08).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return canvas.toDataURL("image/png");
}

/* ============================================================================
   PART 2: UPPER SKY ZONE (B6) — 6 SUYARI-GASUMI RIBBONS, 18 POLLEN MOTES,
           AND 2 PRUSSIAN-INDIGO SWALLOWS (PRE-BAKED 2x SPRITES, 120 FPS)
   ============================================================================ */

type RibbonVariant = "longStepped" | "slenderSpear" | "doubleTier" | "horizonVeil";
type RibbonPalette = "warm" | "cool";

interface RibbonSprite {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
}

interface RibbonInstance {
  variant: RibbonVariant;
  palette: RibbonPalette;
  /** Document Y position as fraction of total backdrop height (0..1) */
  docYFrac: number;
  /** Initial X position as fraction of viewport width */
  startXFrac: number;
  scale: number;
  /** Imperceptibly slow horizontal glide velocity in CSS px/sec */
  vx: number;
  /** Subtle vertical scroll parallax factor */
  parallax: number;
  alpha: number;
  flipX: boolean;
}

interface RibbonGeometry {
  logicalW: number;
  logicalH: number;
  outlinePath: string;
  veinPath: string;
}

const RIBBON_GEOMETRIES: Record<RibbonVariant, RibbonGeometry> = {
  longStepped: {
    logicalW: 640,
    logicalH: 92,
    outlinePath:
      "M 26 26 C 118 22, 244 21, 366 23 C 448 25, 510 28, 524 32 C 531 34, 514 38, 464 39 C 420 40, 388 40, 378 42 C 374 44, 404 45, 442 47 C 470 48, 476 51, 460 53 C 426 56, 352 57, 294 56 C 266 56, 260 58, 278 60 C 310 62, 352 64, 348 67 C 342 70, 246 72, 134 70 C 76 69, 38 66, 22 63 C 10 59, 8 48, 11 39 C 14 31, 18 27, 26 26 Z",
    veinPath:
      "M 48 56 C 146 58, 242 59, 326 62 M 392 36 C 434 36, 474 35, 504 33",
  },
  slenderSpear: {
    logicalW: 620,
    logicalH: 64,
    outlinePath:
      "M 24 27 C 96 23, 214 21, 352 22 C 456 23, 544 26, 594 31 C 604 33, 598 37, 566 38 C 516 40, 456 40, 434 42 C 428 43, 456 44, 488 46 C 504 47, 500 50, 476 51 C 398 53, 268 53, 152 49 C 82 47, 36 43, 20 39 C 12 36, 14 29, 24 27 Z",
    veinPath: "M 56 39 C 172 41, 304 43, 422 45",
  },
  doubleTier: {
    logicalW: 680,
    logicalH: 98,
    outlinePath:
      "M 118 28 C 194 24, 316 22, 444 23 C 542 24, 622 27, 654 32 C 668 35, 668 45, 656 52 C 642 58, 580 61, 494 61 C 430 61, 384 58, 344 56 C 296 54, 232 55, 184 56 C 150 57, 138 54, 154 52 C 172 50, 200 50, 212 48 C 166 47, 108 48, 56 47 C 22 46, 12 42, 22 39 C 42 35, 76 31, 118 28 Z",
    veinPath:
      "M 64 43 C 174 44, 310 47, 452 51 C 534 53, 602 53, 642 49",
  },
  horizonVeil: {
    logicalW: 820,
    logicalH: 90,
    outlinePath:
      "M 28 36 C 124 29, 272 25, 436 26 C 578 27, 710 31, 788 38 C 804 41, 804 51, 786 56 C 742 62, 636 65, 514 64 C 446 63, 404 61, 388 63 C 382 65, 418 67, 456 69 C 474 71, 466 75, 430 76 C 324 78, 184 75, 86 68 C 40 64, 18 57, 16 49 C 15 42, 18 38, 28 36 Z",
    veinPath:
      "M 68 55 C 216 58, 396 59, 578 58 C 668 57, 738 55, 774 51",
  },
};

function bakeSuyariRibbonSprite(
  variant: RibbonVariant,
  palette: RibbonPalette,
): RibbonSprite {
  const geom = RIBBON_GEOMETRIES[variant];
  const scale = 2;
  const pad = 16;
  const canvas = document.createElement("canvas");
  canvas.width = (geom.logicalW + pad * 2) * scale;
  canvas.height = (geom.logicalH + pad * 2) * scale;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return {
      canvas,
      logicalW: geom.logicalW + pad * 2,
      logicalH: geom.logicalH + pad * 2,
    };
  }

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(pad, pad);

  const outline = new Path2D(geom.outlinePath);
  const vein = new Path2D(geom.veinPath);

  // Subtle sunlit paper lift halo baked once (zero runtime shadow blur)
  ctx.save();
  ctx.shadowColor =
    palette === "warm"
      ? "rgba(255, 252, 244, 0.72)"
      : "rgba(232, 240, 245, 0.56)";
  ctx.shadowBlur = 11;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;

  const fillGrad = ctx.createLinearGradient(0, 18, 0, geom.logicalH - 12);
  if (palette === "warm") {
    fillGrad.addColorStop(0.0, "rgba(253, 250, 242, 0.94)");
    fillGrad.addColorStop(0.5, "rgba(243, 237, 223, 0.86)");
    fillGrad.addColorStop(0.8, "rgba(211, 224, 231, 0.76)");
    fillGrad.addColorStop(1.0, "rgba(176, 199, 213, 0.58)");
  } else {
    fillGrad.addColorStop(0.0, "rgba(251, 248, 239, 0.90)");
    fillGrad.addColorStop(0.45, "rgba(234, 238, 233, 0.82)");
    fillGrad.addColorStop(0.78, "rgba(189, 210, 223, 0.74)");
    fillGrad.addColorStop(1.0, "rgba(142, 174, 196, 0.58)");
  }

  ctx.fillStyle = fillGrad;
  ctx.fill(outline);
  ctx.restore();

  // Ultra-delicate hairline woodblock contour in muted Prussian-slate ink
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle =
    palette === "warm"
      ? "rgba(32, 58, 82, 0.20)"
      : "rgba(24, 50, 76, 0.25)";
  ctx.lineWidth = 0.95;
  ctx.stroke(outline);

  // Subtle top highlight rim along upper cloud crest
  ctx.save();
  ctx.clip(outline);
  ctx.strokeStyle = "rgba(255, 253, 248, 0.65)";
  ctx.lineWidth = 1.6;
  ctx.translate(0, 1.1);
  ctx.stroke(outline);
  ctx.restore();

  // Delicate internal atmospheric woodblock mist vein
  ctx.strokeStyle =
    palette === "warm"
      ? "rgba(110, 140, 160, 0.24)"
      : "rgba(74, 110, 138, 0.28)";
  ctx.lineWidth = 0.9;
  ctx.stroke(vein);

  ctx.restore();

  return {
    canvas,
    logicalW: geom.logicalW + pad * 2,
    logicalH: geom.logicalH + pad * 2,
  };
}

/**
 * 6 calm, deliberately composed *suyari-gasumi* horizontal mist ribbons
 * gliding across outer upper margins and the upper-to-mountain horizon transition.
 */
const RIBBON_INSTANCES: readonly RibbonInstance[] = [
  {
    variant: "longStepped",
    palette: "warm",
    docYFrac: 0.048,
    startXFrac: -0.24,
    scale: 0.9,
    vx: 3.4,
    parallax: 0.1,
    alpha: 0.84,
    flipX: false,
  },
  {
    variant: "doubleTier",
    palette: "cool",
    docYFrac: 0.096,
    startXFrac: 0.78,
    scale: 0.86,
    vx: -3.1,
    parallax: 0.13,
    alpha: 0.85,
    flipX: false,
  },
  {
    variant: "slenderSpear",
    palette: "warm",
    docYFrac: 0.162,
    startXFrac: -0.28,
    scale: 0.88,
    vx: 2.8,
    parallax: 0.09,
    alpha: 0.8,
    flipX: true,
  },
  {
    variant: "doubleTier",
    palette: "warm",
    docYFrac: 0.214,
    startXFrac: 0.76,
    scale: 0.86,
    vx: -3.4,
    parallax: 0.14,
    alpha: 0.82,
    flipX: true,
  },
  {
    variant: "horizonVeil",
    palette: "cool",
    docYFrac: 0.272,
    startXFrac: -0.1,
    scale: 0.94,
    vx: 3.6,
    parallax: 0.12,
    alpha: 0.84,
    flipX: false,
  },
  {
    variant: "slenderSpear",
    palette: "cool",
    docYFrac: 0.312,
    startXFrac: 0.56,
    scale: 0.96,
    vx: -3.9,
    parallax: 0.15,
    alpha: 0.86,
    flipX: false,
  },
];

interface PollenMote {
  xFrac: number;
  docYFrac: number;
  diameter: number;
  vx: number;
  bobAmp: number;
  bobFreq: number;
  shimmerFreq: number;
  phase: number;
  parallax: number;
  baseAlpha: number;
  spriteIdx: 0 | 1;
}

/** 18 subtle warm golden sunlit pollen motes across the upper sunlit sky & valley edge. */
function createPollenMotes(): PollenMote[] {
  const rand = createRng(0x504f4c4c);
  const count = 18;
  const motes: PollenMote[] = [];

  for (let i = 0; i < count; i++) {
    const stratum = (i + 0.25 + rand() * 0.5) / count;
    // Concentrate 14 motes across the 0%->32% sky zone and 4 softly trailing into the upper pass
    const docYFrac = 0.025 + stratum * 0.395;
    const valleyTailFade = 1 - smoothstep(0.3, 0.43, docYFrac) * 0.55;

    let xFrac: number;
    const lane = i % 5;
    if (lane === 0 || lane === 1) {
      xFrac = 0.03 + rand() * 0.16;
    } else if (lane === 2 || lane === 3) {
      xFrac = 0.81 + rand() * 0.16;
    } else {
      xFrac = 0.22 + rand() * 0.56;
    }

    motes.push({
      xFrac,
      docYFrac,
      diameter: 6.5 + rand() * 7.2,
      vx: (rand() > 0.35 ? 1 : -1) * (2.2 + rand() * 4.0),
      bobAmp: 4.5 + rand() * 9.5,
      bobFreq: 0.24 + rand() * 0.32,
      shimmerFreq: 0.52 + rand() * 0.66,
      phase: rand() * Math.PI * 2,
      parallax: 0.14 + rand() * 0.2,
      baseAlpha: (0.48 + rand() * 0.32) * valleyTailFade,
      spriteIdx: rand() > 0.45 ? 0 : 1,
    });
  }

  return motes;
}

function bakePollenSprite(warmAmber: boolean): HTMLCanvasElement {
  const size = 32;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  if (warmAmber) {
    grad.addColorStop(0.0, "rgba(198, 138, 34, 0.96)");
    grad.addColorStop(0.26, "rgba(222, 168, 62, 0.76)");
    grad.addColorStop(0.56, "rgba(238, 198, 102, 0.28)");
    grad.addColorStop(1.0, "rgba(238, 198, 102, 0)");
  } else {
    grad.addColorStop(0.0, "rgba(182, 128, 38, 0.94)");
    grad.addColorStop(0.28, "rgba(216, 166, 70, 0.70)");
    grad.addColorStop(0.58, "rgba(235, 198, 114, 0.24)");
    grad.addColorStop(1.0, "rgba(235, 198, 114, 0)");
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

interface DistantSwallowSpec {
  /** Travel direction along beak: -1 glides left, +1 glides right */
  dirX: -1 | 1;
  startXFrac: number;
  docYFrac: number;
  widthPx: number;
  speedPx: number;
  bobAmp: number;
  bobFreq: number;
  phase: number;
  parallax: number;
  alpha: number;
}

const DISTANT_SWALLOWS: readonly DistantSwallowSpec[] = [
  // Swallow 1: upper-right sky margin soaring gently leftward along its beak
  {
    dirX: -1,
    startXFrac: 0.865,
    docYFrac: 0.082,
    widthPx: 34,
    speedPx: 13.8,
    bobAmp: 3.2,
    bobFreq: 0.92,
    phase: 0.45,
    parallax: 0.16,
    alpha: 0.7,
  },
  // Swallow 2: upper-left sky margin soaring gently rightward along its beak
  {
    dirX: 1,
    startXFrac: 0.11,
    docYFrac: 0.184,
    widthPx: 29,
    speedPx: 11.8,
    bobAmp: 2.8,
    bobFreq: 1.06,
    phase: 2.35,
    parallax: 0.19,
    alpha: 0.64,
  },
];

/**
 * Pre-bakes a delicate Japanese woodblock *tsubame* (barn swallow) silhouette
 * facing RIGHT (+X) in distant Prussian-indigo sumi ink.
 */
function bakeDistantSwallowSprite(): HTMLCanvasElement {
  const w = 160;
  const h = 120;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  ctx.save();
  ctx.translate(w * 0.56, h * 0.5);
  ctx.scale(0.95, 0.95);
  // Align beak-to-tail axis dead-level along +X so velocity-tangent rotation tracks the beak exactly
  ctx.rotate(0.044);

  // Far upper wing (swept sickle profile)
  const farWing = new Path2D(
    "M 8 -5 C -3 -20, -22 -34, -44 -40 C -34 -24, -22 -12, -11 -3 C -18 -5, -24 -9, -26 -13 C -18 -3, -9 2, 2 4 Z",
  );
  ctx.fillStyle = "#1E3A56";
  ctx.fill(farWing);

  // Tapered body + classic forked swallow tail + forward beak (+X)
  const body = new Path2D(
    "M 38 -3 L 45 -5 L 38 -8 C 33 -14, 23 -15, 13 -11 C 1 -7, -12 -5, -28 -5 C -46 -5, -64 -8, -81 -13 C -67 -4, -51 0, -37 2 C -51 5, -67 9, -79 14 C -59 11, -39 8, -21 6 C -3 9, 14 9, 26 4 C 33 1, 37 -1, 38 -3 Z",
  );
  ctx.fillStyle = "#132940";
  ctx.fill(body);

  // Near sweeping primary wing
  const nearWing = new Path2D(
    "M 18 1 C 10 18, -4 37, -24 52 C -32 58, -38 61, -43 63 C -37 54, -31 46, -27 40 C -31 43, -33 44, -33 43 C -23 33, -15 23, -11 15 C -15 18, -17 19, -17 18 C -9 11, -2 6, 4 1 Z",
  );
  ctx.fillStyle = "#0F2237";
  ctx.fill(nearWing);

  // Whisper-pale warm *kōzo* throat highlight
  const throat = new Path2D(
    "M 34 -4 C 31 1, 23 5, 16 5 C 21 2, 26 -1, 34 -4 Z",
  );
  ctx.fillStyle = "rgba(238, 233, 218, 0.85)";
  ctx.fill(throat);

  ctx.restore();
  return c;
}

/* ============================================================================
   PART 3: WATERCOLOR ALPINE RIDGES, SUMI-E PINES & SEAMLESS VALLEY FOG (B3)
   Painted once on mount/resize; GPU-composited via translate3d only on scroll.
   ============================================================================ */

interface WatercolorRidgeOptions {
  anchors: readonly (readonly [number, number])[];
  rgb: readonly [number, number, number];
  /** Target peak opacity (strictly 0.13 - 0.20 watercolor wash) */
  peakAlpha: number;
  noiseAmp: number;
  noiseFreq: number;
  seed: number;
  dissolveSpan?: number;
  lateralMask?: (u: number) => number;
  crestRim?: boolean;
}

/**
 * Paints a soft, multi-glaze translucent mineral-watercolor mountain ridge.
 * Uses 3 organically jittered glaze passes + vertical pigment-to-fog dissolution
 * + subtle valley mist hollows so edges read like wet-on-wet watercolor paper.
 */
function paintWatercolorRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: WatercolorRidgeOptions,
): (x: number) => number {
  const {
    anchors,
    rgb: [r, g, b],
    peakAlpha,
    noiseAmp,
    noiseFreq,
    seed,
    dissolveSpan = 0.56,
    lateralMask,
    crestRim = true,
  } = opts;

  const crestYAt = (x: number): number => {
    const u = clamp(x / Math.max(w, 1), 0, 1);
    const base = sampleAnchors(u, anchors);
    const undulation = fbm1D(u * noiseFreq, seed, 4) * noiseAmp;
    return clamp(base + undulation, 0.04, 0.96) * h;
  };

  const scratch = document.createElement("canvas");
  scratch.width = ctx.canvas.width;
  scratch.height = ctx.canvas.height;
  const sctx = scratch.getContext("2d");
  if (!sctx) return crestYAt;

  const dprX = ctx.canvas.width / Math.max(w, 1);
  const dprY = ctx.canvas.height / Math.max(h, 1);
  sctx.setTransform(dprX, 0, 0, dprY, 0, 0);

  let minY = h;
  const steps = Math.max(120, Math.round(w / 5));
  for (let i = 0; i <= steps; i++) {
    const y = crestYAt((i / steps) * w);
    if (y < minY) minY = y;
  }
  const gradBottom = Math.min(h, minY + h * dissolveSpan);

  // 3 soft overlapping watercolor glaze passes (wet-on-wet feathering)
  const glazes = [
    { dy: -2.4, phase: 0.0, weight: 0.34, ampScale: 1.08 },
    { dy: 0.4, phase: 1.7, weight: 0.42, ampScale: 1.0 },
    { dy: 3.2, phase: 3.9, weight: 0.28, ampScale: 0.92 },
  ] as const;

  for (let gi = 0; gi < glazes.length; gi++) {
    const glz = glazes[gi];
    sctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * w;
      const u = i / steps;
      const micro =
        fbm1D(u * (noiseFreq * 2.1) + glz.phase, seed + 313 + gi * 41, 3) *
        (noiseAmp * 0.22 * glz.ampScale) *
        h;
      const y = crestYAt(x) + glz.dy + micro;
      if (i === 0) sctx.moveTo(x, y);
      else sctx.lineTo(x, y);
    }
    sctx.lineTo(w + 4, h + 4);
    sctx.lineTo(-4, h + 4);
    sctx.closePath();

    const grad = sctx.createLinearGradient(0, minY, 0, gradBottom);
    const a0 = peakAlpha * glz.weight;
    grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${(a0 * 1.08).toFixed(4)})`);
    grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, ${(a0 * 0.88).toFixed(4)})`);
    grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, ${(a0 * 0.42).toFixed(4)})`);
    grad.addColorStop(0.9, `rgba(${r}, ${g}, ${b}, ${(a0 * 0.1).toFixed(4)})`);
    grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
    sctx.fillStyle = grad;
    sctx.fill();
  }

  // Delicate capillary watercolor pigment pooling right along the ridge silhouette
  if (crestRim) {
    sctx.save();
    sctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * w;
      const y = crestYAt(x) + 1.2;
      if (i === 0) sctx.moveTo(x, y);
      else sctx.lineTo(x, y);
    }
    sctx.strokeStyle = `rgba(${Math.max(0, r - 18)}, ${Math.max(0, g - 16)}, ${Math.max(0, b - 14)}, ${(peakAlpha * 0.26).toFixed(4)})`;
    sctx.lineWidth = 2.4;
    sctx.lineCap = "round";
    sctx.lineJoin = "round";
    sctx.stroke();
    sctx.restore();
  }

  // Soft watercolor paper granulation / wet-in-wet tonal blooms inside the ridge wash
  const rng = createRng(seed + 7919);
  sctx.save();
  sctx.globalCompositeOperation = "source-atop";
  for (let i = 0; i < 16; i++) {
    const cx = rng() * w;
    const cy = crestYAt(cx) + (0.06 + rng() * 0.34) * h;
    const rx = w * (0.06 + rng() * 0.12);
    const ry = h * (0.08 + rng() * 0.16);
    const lighten = rng() > 0.45;
    sctx.save();
    sctx.translate(cx, cy);
    sctx.scale(1, ry / Math.max(1, rx));
    const bloom = sctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    if (lighten) {
      bloom.addColorStop(0, "rgba(250, 248, 242, 0.26)");
      bloom.addColorStop(1, "rgba(250, 248, 242, 0)");
    } else {
      bloom.addColorStop(
        0,
        `rgba(${Math.max(0, r - 14)}, ${Math.max(0, g - 12)}, ${Math.max(0, b - 10)}, ${(peakAlpha * 0.32).toFixed(4)})`,
      );
      bloom.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    }
    sctx.fillStyle = bloom;
    sctx.beginPath();
    sctx.arc(0, 0, rx, 0, Math.PI * 2);
    sctx.fill();
    sctx.restore();
  }
  sctx.restore();

  // Optional lateral feathering for outer-margin hillside spurs
  if (lateralMask) {
    sctx.save();
    sctx.globalCompositeOperation = "destination-in";
    const maskGrad = sctx.createLinearGradient(0, 0, w, 0);
    const stops = 32;
    for (let i = 0; i <= stops; i++) {
      const u = i / stops;
      const m = clamp(lateralMask(u), 0, 1);
      maskGrad.addColorStop(u, `rgba(0, 0, 0, ${m.toFixed(4)})`);
    }
    sctx.fillStyle = maskGrad;
    sctx.fillRect(0, 0, w, h);
    sctx.restore();
  }

  // Softly carve misty valley hollows near the lower base so fog breathes through
  sctx.save();
  sctx.globalCompositeOperation = "destination-out";
  const mistLift = sctx.createLinearGradient(0, h * 0.56, 0, h);
  mistLift.addColorStop(0, "rgba(0, 0, 0, 0)");
  mistLift.addColorStop(0.68, "rgba(0, 0, 0, 0.45)");
  mistLift.addColorStop(1, "rgba(0, 0, 0, 1)");
  sctx.fillStyle = mistLift;
  sctx.fillRect(0, h * 0.55, w, h * 0.46);
  sctx.restore();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();

  return crestYAt;
}

/**
 * Paints an authentic organic sumi-e / watercolor alpine pine silhouette.
 * Built from asymmetrical tiered bough brushstrokes and airy needle pads,
 * dissolving softly at the root into valley mist.
 */
function drawSumiPine(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  height: number,
  spread: number,
  rgb: readonly [number, number, number],
  opacity: number,
  seed: number,
): void {
  const rng = createRng(seed);
  const [r, g, b] = rgb;
  const lean = (rng() - 0.5) * height * 0.055;
  const tipX = baseX + lean;
  const tipY = baseY - height;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 1. Subtle tapered trunk fading gently into valley mist at the base
  const trunkGrad = ctx.createLinearGradient(tipX, tipY, baseX, baseY);
  trunkGrad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${(opacity * 0.42).toFixed(4)})`);
  trunkGrad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(opacity * 0.62).toFixed(4)})`);
  trunkGrad.addColorStop(0.82, `rgba(${r}, ${g}, ${b}, ${(opacity * 0.24).toFixed(4)})`);
  trunkGrad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.strokeStyle = trunkGrad;
  ctx.lineWidth = Math.max(0.75, height * 0.018);
  ctx.beginPath();
  ctx.moveTo(tipX, tipY + height * 0.05);
  ctx.quadraticCurveTo(
    baseX + lean * 0.45 + (rng() - 0.5) * 1.6,
    baseY - height * 0.48,
    baseX,
    baseY,
  );
  ctx.stroke();

  // 2. Delicate soft-brushed apical crown spire
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(opacity * 0.68).toFixed(4)})`;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY - height * 0.025);
  ctx.quadraticCurveTo(
    tipX - spread * 0.14,
    tipY + height * 0.08,
    tipX,
    tipY + height * 0.13,
  );
  ctx.quadraticCurveTo(
    tipX + spread * 0.15,
    tipY + height * 0.08,
    tipX,
    tipY - height * 0.025,
  );
  ctx.fill();

  // 3. Organic asymmetrical tiered alpine pine boughs (sumi-e needle clusters)
  const tiers = Math.max(8, Math.min(16, Math.round(height / 6.2)));
  for (let i = 0; i < tiers; i++) {
    const t = (i + 0.4 + (rng() - 0.5) * 0.22) / (tiers + 0.25);
    const yRatio = 0.06 + clamp(t, 0, 1) * 0.78;
    const cy = tipY + yRatio * height;
    const spineX = tipX + (baseX - tipX) * yRatio;

    const envelope =
      Math.pow(clamp(t, 0.05, 1), 0.72) *
      (0.88 + 0.3 * Math.sin(t * Math.PI * 1.12));
    const mistFade = 1 - Math.pow(clamp((t - 0.6) / 0.42, 0, 1), 1.6) * 0.74;

    for (const side of [-1, 1] as const) {
      const asym = 0.62 + rng() * 0.68;
      const boughLen = spread * envelope * asym;
      if (boughLen < 1.6) continue;

      const droop = height * (0.016 + t * 0.054) * (0.7 + rng() * 0.52);
      const endX = spineX + side * boughLen;
      const endY = cy + droop;
      const midX = spineX + side * boughLen * 0.54;
      const midY = cy + droop * 0.24 - height * 0.014 * (1 - t);

      const padCount = boughLen > 14 ? 5 : boughLen > 7 ? 4 : 3;
      for (let p = 0; p < padCount; p++) {
        const pt = (p + 0.28 + (rng() - 0.5) * 0.14) / padCount;
        const clPt = clamp(pt, 0.05, 1);
        const px =
          (1 - clPt) * (1 - clPt) * spineX +
          2 * (1 - clPt) * clPt * midX +
          clPt * clPt * endX;
        const py =
          (1 - clPt) * (1 - clPt) * cy +
          2 * (1 - clPt) * clPt * midY +
          clPt * clPt * endY +
          (rng() - 0.35) * 2.4;

        const rx = Math.max(1.8, (boughLen / padCount) * (0.94 + rng() * 0.42));
        const ry = Math.max(
          1.35,
          height * (0.025 + (1 - clPt) * 0.022) * (0.82 + rng() * 0.42),
        );
        const tilt = side * (0.12 + clPt * 0.32 + (rng() - 0.5) * 0.18);

        const padAlpha =
          opacity *
          mistFade *
          (0.46 + (1 - clPt) * 0.38) *
          (0.84 + rng() * 0.3);

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(tilt);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${padAlpha.toFixed(4)})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        if (boughLen > 5.5) {
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(padAlpha * 0.72).toFixed(4)})`;
          ctx.beginPath();
          ctx.ellipse(
            side * rx * 0.26,
            ry * 0.55,
            rx * 0.62,
            ry * 0.78,
            side * 0.32,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
        ctx.restore();
      }
    }

    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(opacity * mistFade * 0.62).toFixed(4)})`;
    ctx.beginPath();
    ctx.ellipse(
      spineX + (rng() - 0.5) * 1.8,
      cy + 1.2,
      Math.max(1.8, spread * envelope * 0.38),
      Math.max(1.6, height * 0.032),
      (rng() - 0.5) * 0.22,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  ctx.restore();
}

interface PineGroveSpec {
  uStart: number;
  uEnd: number;
  count: number;
  minH: number;
  maxH: number;
  sinkPx?: number;
}

function paintPineGroves(
  ctx: CanvasRenderingContext2D,
  w: number,
  crestYAt: (x: number) => number,
  groves: readonly PineGroveSpec[],
  rgb: readonly [number, number, number],
  baseOpacity: number,
  seed: number,
  lateralMask?: (u: number) => number,
): void {
  const rng = createRng(seed);

  for (let gi = 0; gi < groves.length; gi++) {
    const grove = groves[gi];
    const span = Math.max(0.01, grove.uEnd - grove.uStart);
    const sink = grove.sinkPx ?? 4;

    for (let i = 0; i < grove.count; i++) {
      const baseT = (i + 0.5) / grove.count;
      const jitter = (rng() - 0.5) * (0.85 / grove.count);
      const u = clamp(grove.uStart + (baseT + jitter) * span, 0.004, 0.996);

      const lat = lateralMask ? clamp(lateralMask(u), 0, 1) : 1;
      if (lat < 0.08) continue;

      const x = u * w;
      const clusterBell = 0.55 + 0.45 * Math.sin(clamp(baseT, 0, 1) * Math.PI);
      const hRand = rng();
      const height =
        grove.minH +
        (grove.maxH - grove.minH) * (0.35 * clusterBell + 0.65 * hRand);
      const spread = height * (0.23 + rng() * 0.09);
      const y = crestYAt(x) + sink + rng() * 5;
      const alpha = baseOpacity * lat * (0.78 + rng() * 0.34);

      drawSumiPine(
        ctx,
        x,
        y,
        height,
        spread,
        rgb,
        alpha,
        seed + gi * 997 + i * 37,
      );
    }
  }
}

/**
 * Paints a mathematically seamless horizontally-tileable alpine valley fog canvas
 * (2 identical tiles side-by-side) so pure CSS translate3d(-50%) glides smoothly
 * at 0% main-thread JS CPU.
 */
function paintSeamlessFogStrip(
  canvas: HTMLCanvasElement,
  seed: number,
  density: number,
  tint: readonly [number, number, number],
): void {
  const tileW = 960;
  const tileH = 180;
  canvas.width = tileW * 2;
  canvas.height = tileH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const tile = document.createElement("canvas");
  tile.width = tileW;
  tile.height = tileH;
  const tctx = tile.getContext("2d");
  if (!tctx) return;

  const rng = createRng(seed);
  const [r, g, b] = tint;

  const puffCount = 26;
  for (let i = 0; i < puffCount; i++) {
    const cx = rng() * tileW;
    const cy = tileH * (0.24 + rng() * 0.54);
    const rx = tileW * (0.14 + rng() * 0.22);
    const ry = tileH * (0.13 + rng() * 0.22);
    const alpha = density * (0.24 + rng() * 0.36);

    for (const offsetX of [-tileW, 0, tileW]) {
      const x = cx + offsetX;
      if (x + rx < -10 || x - rx > tileW + 10) continue;
      tctx.save();
      tctx.translate(x, cy);
      tctx.scale(1, ry / Math.max(1, rx));
      const grad = tctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`);
      grad.addColorStop(
        0.45,
        `rgba(${r}, ${g}, ${b}, ${(alpha * 0.58).toFixed(4)})`,
      );
      grad.addColorStop(
        0.8,
        `rgba(${r}, ${g}, ${b}, ${(alpha * 0.16).toFixed(4)})`,
      );
      grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
      tctx.fillStyle = grad;
      tctx.beginPath();
      tctx.arc(0, 0, rx, 0, Math.PI * 2);
      tctx.fill();
      tctx.restore();
    }
  }

  // Feather top & bottom borders smoothly to zero so zero horizontal seam exists
  tctx.save();
  tctx.globalCompositeOperation = "destination-in";
  const vMask = tctx.createLinearGradient(0, 0, 0, tileH);
  vMask.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  vMask.addColorStop(0.24, "rgba(0, 0, 0, 0.92)");
  vMask.addColorStop(0.76, "rgba(0, 0, 0, 0.96)");
  vMask.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  tctx.fillStyle = vMask;
  tctx.fillRect(0, 0, tileW, tileH);
  tctx.restore();

  ctx.drawImage(tile, 0, 0);
  ctx.drawImage(tile, tileW, 0);
}

/* ============================================================================
   WATERCOLOR HORIZON PAINT DEFINITIONS (13%–20% TRANSLUCENT WASHES)
   ============================================================================ */

/** Seam 1 (~30%): Far panoramic D02-echoing alpine blue-slate ridge */
function paintSeam1FarRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.42],
      [0.14, 0.29],
      [0.26, 0.2],
      [0.39, 0.33],
      [0.54, 0.45],
      [0.69, 0.32],
      [0.82, 0.25],
      [0.93, 0.34],
      [1.0, 0.41],
    ],
    rgb: [96, 132, 154],
    peakAlpha: 0.145,
    noiseAmp: 0.055,
    noiseFreq: 5.5,
    seed: 1031,
    dissolveSpan: 0.62,
    crestRim: true,
  });
}

/** Seam 1 (~30%): Mid mineral-sage ridge with soft feathery distant pines */
function paintSeam1MidRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.54],
      [0.12, 0.41],
      [0.24, 0.49],
      [0.4, 0.6],
      [0.56, 0.53],
      [0.71, 0.4],
      [0.86, 0.46],
      [1.0, 0.54],
    ],
    rgb: [74, 114, 102],
    peakAlpha: 0.165,
    noiseAmp: 0.048,
    noiseFreq: 6.4,
    seed: 2087,
    dissolveSpan: 0.52,
    crestRim: true,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.02, uEnd: 0.22, count: 16, minH: 14, maxH: 30, sinkPx: 4 },
      { uStart: 0.28, uEnd: 0.44, count: 9, minH: 10, maxH: 20, sinkPx: 4 },
      { uStart: 0.58, uEnd: 0.78, count: 16, minH: 13, maxH: 29, sinkPx: 4 },
      { uStart: 0.82, uEnd: 0.98, count: 12, minH: 15, maxH: 31, sinkPx: 4 },
    ],
    [62, 98, 89],
    0.155,
    2411,
  );
}

/** Seam 1 (~30%): Closer outer-flank sumi-e pine spurs opening a luminous center pass */
function paintSeam1NearFlanks(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const flankMask = (u: number) => {
    const left = clamp(1 - (u - 0.1) / 0.18, 0, 1);
    const right = clamp((u - 0.72) / 0.18, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.54],
      [0.11, 0.61],
      [0.24, 0.73],
      [0.5, 0.84],
      [0.76, 0.71],
      [0.89, 0.59],
      [1.0, 0.52],
    ],
    rgb: [58, 92, 84],
    peakAlpha: 0.175,
    noiseAmp: 0.036,
    noiseFreq: 5.0,
    seed: 3119,
    dissolveSpan: 0.42,
    lateralMask: flankMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.2, count: 12, minH: 28, maxH: 66, sinkPx: 5 },
      { uStart: 0.8, uEnd: 0.99, count: 13, minH: 30, maxH: 70, sinkPx: 5 },
    ],
    [52, 84, 77],
    0.185,
    3499,
    flankMask,
  );
}

/**
 * Experience outer-flank far plane (~45%–72%):
 * Strictly tucked inside the outer left/right 16% margins so centered text stays 100% open.
 */
function paintExperienceMarginFar(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.03) / 0.13, 0, 1);
    const right = clamp((u - 0.84) / 0.13, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.44],
      [0.09, 0.56],
      [0.18, 0.73],
      [0.5, 0.86],
      [0.82, 0.71],
      [0.91, 0.54],
      [1.0, 0.42],
    ],
    rgb: [88, 122, 130],
    peakAlpha: 0.135,
    noiseAmp: 0.04,
    noiseFreq: 4.8,
    seed: 4073,
    dissolveSpan: 0.44,
    lateralMask: outerMarginMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.006, uEnd: 0.145, count: 9, minH: 36, maxH: 84, sinkPx: 6 },
      { uStart: 0.855, uEnd: 0.994, count: 10, minH: 38, maxH: 88, sinkPx: 6 },
    ],
    [72, 106, 104],
    0.148,
    4391,
    outerMarginMask,
  );
}

/**
 * Experience outer-flank near plane (~45%–72%):
 * Delicate feathered sumi-e pine silhouettes strictly within outer 15% margins.
 */
function paintExperienceMarginNear(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.02) / 0.13, 0, 1);
    const right = clamp((u - 0.85) / 0.13, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.56],
      [0.08, 0.65],
      [0.17, 0.8],
      [0.5, 0.89],
      [0.83, 0.78],
      [0.92, 0.63],
      [1.0, 0.54],
    ],
    rgb: [60, 94, 86],
    peakAlpha: 0.155,
    noiseAmp: 0.032,
    noiseFreq: 4.5,
    seed: 5113,
    dissolveSpan: 0.34,
    lateralMask: outerMarginMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.005, uEnd: 0.132, count: 8, minH: 50, maxH: 112, sinkPx: 7 },
      { uStart: 0.868, uEnd: 0.995, count: 8, minH: 52, maxH: 116, sinkPx: 7 },
    ],
    [52, 84, 77],
    0.185,
    5477,
    outerMarginMask,
  );
}

/** Lower Mountain Horizon (~74%–95%): Far Prussian-slate alpine ridge */
function paintBottomFarRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.33],
      [0.16, 0.22],
      [0.32, 0.37],
      [0.48, 0.47],
      [0.64, 0.35],
      [0.8, 0.24],
      [0.92, 0.3],
      [1.0, 0.37],
    ],
    rgb: [76, 110, 134],
    peakAlpha: 0.145,
    noiseAmp: 0.052,
    noiseFreq: 5.2,
    seed: 6197,
    dissolveSpan: 0.64,
    crestRim: true,
  });
}

/** Lower Mountain Horizon (~74%–95%): Mid mineral-sage pine-crested ridge */
function paintBottomMidRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.47],
      [0.14, 0.39],
      [0.3, 0.53],
      [0.5, 0.59],
      [0.7, 0.51],
      [0.86, 0.4],
      [1.0, 0.48],
    ],
    rgb: [66, 102, 96],
    peakAlpha: 0.168,
    noiseAmp: 0.045,
    noiseFreq: 6.0,
    seed: 7211,
    dissolveSpan: 0.52,
    crestRim: true,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.24, count: 18, minH: 20, maxH: 46, sinkPx: 5 },
      { uStart: 0.28, uEnd: 0.45, count: 11, minH: 13, maxH: 28, sinkPx: 5 },
      { uStart: 0.55, uEnd: 0.72, count: 11, minH: 13, maxH: 29, sinkPx: 5 },
      { uStart: 0.76, uEnd: 0.99, count: 18, minH: 20, maxH: 48, sinkPx: 5 },
    ],
    [56, 88, 84],
    0.165,
    7561,
  );
}

/** Lower Mountain Horizon (~74%–95%): Near outer-margin sumi-e pine silhouettes */
function paintBottomNearPines(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const widePassMask = (u: number) => {
    const left = clamp(1 - (u - 0.14) / 0.22, 0, 1);
    const right = clamp((u - 0.64) / 0.22, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.57],
      [0.15, 0.65],
      [0.32, 0.77],
      [0.5, 0.84],
      [0.68, 0.75],
      [0.85, 0.63],
      [1.0, 0.55],
    ],
    rgb: [52, 82, 82],
    peakAlpha: 0.18,
    noiseAmp: 0.036,
    noiseFreq: 4.8,
    seed: 8317,
    dissolveSpan: 0.42,
    lateralMask: widePassMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.008, uEnd: 0.27, count: 15, minH: 36, maxH: 92, sinkPx: 6 },
      { uStart: 0.73, uEnd: 0.992, count: 15, minH: 38, maxH: 96, sinkPx: 6 },
    ],
    [46, 74, 75],
    0.195,
    8629,
    widePassMask,
  );
}

/* ============================================================================
   STATIC HIDPI WATERCOLOR CANVAS & COMPOSITOR-THREAD FOG STRIP SUBCOMPONENTS
   ============================================================================ */

interface StaticWatercolorCanvasProps {
  className?: string;
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

function StaticWatercolorCanvas({
  className,
  paint,
}: StaticWatercolorCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let lastW = 0;
    let lastH = 0;
    let timerId = 0;

    const renderNow = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const cssW = Math.max(320, Math.round(rect.width));
      const cssH = Math.max(120, Math.round(rect.height));
      if (Math.abs(cssW - lastW) < 4 && Math.abs(cssH - lastH) < 4) return;
      lastW = cssW;
      lastH = cssH;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      paint(ctx, cssW, cssH);
    };

    renderNow();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (timerId) window.clearTimeout(timerId);
        timerId = window.setTimeout(renderNow, 120);
      });
      ro.observe(canvas);
    }

    return () => {
      if (timerId) window.clearTimeout(timerId);
      ro?.disconnect();
    };
  }, [paint]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className ?? "block h-full w-full"}
    />
  );
}

type FogTone = "kozo" | "mist" | "white";

const FOG_TONE_PALETTES: Record<
  FogTone,
  {
    broad: readonly [number, number, number];
    wisp: readonly [number, number, number];
  }
> = {
  kozo: { broad: [255, 255, 253], wisp: [249, 247, 241] },
  mist: { broad: [255, 255, 255], wisp: [252, 251, 248] },
  white: { broad: [255, 255, 255], wisp: [255, 255, 255] },
};

interface DriftingFogBandProps {
  className?: string;
  style?: React.CSSProperties;
  seed: number;
  density?: number;
  reverse?: boolean;
  tone?: FogTone;
}

function DriftingFogBand({
  className,
  style,
  seed,
  density = 0.85,
  reverse = false,
  tone = "kozo",
}: DriftingFogBandProps) {
  const broadRef = useRef<HTMLCanvasElement | null>(null);
  const wispRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const palette = FOG_TONE_PALETTES[tone];
    if (broadRef.current) {
      paintSeamlessFogStrip(broadRef.current, seed, density, palette.broad);
    }
    if (wispRef.current) {
      paintSeamlessFogStrip(
        wispRef.current,
        seed + 421,
        density * 0.72,
        palette.wisp,
      );
    }
  }, [seed, density, tone]);

  return (
    <div
      aria-hidden="true"
      style={style}
      className={`pointer-events-none absolute inset-x-0 overflow-hidden select-none ${className ?? ""}`}
    >
      <canvas
        ref={broadRef}
        className={`absolute inset-y-0 left-0 h-full w-[200%] max-w-none will-change-transform ${
          reverse ? "sgb-fog-drift-rev" : "sgb-fog-drift-a"
        }`}
      />
      <canvas
        ref={wispRef}
        className="sgb-fog-drift-b absolute inset-y-0 left-0 h-full w-[200%] max-w-none opacity-85 will-change-transform"
      />
    </div>
  );
}

/* ============================================================================
   MAIN COMPONENT: StudioGalleryBackdrop
   Linked Natural Gallery Backdrop:
   Top #F7F4EC Kōzo Washi -> B6 Sky (Suyari-Gasumi + Pollen + Swallows)
   -> B3 Distant Watercolor Alpine Ridges, Outer-Flank Pines & Valley Fog
   -> Bottom Pure #FFFFFF Morning Valley Fog Handoff
   ============================================================================ */

interface ParallaxSlot {
  anchor: HTMLDivElement | null;
  layer: HTMLDivElement | null;
  /** Maximum vertical parallax displacement in px at +/-1 viewport from center */
  travelPx: number;
}

export default function StudioGalleryBackdrop({
  children,
}: {
  children: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const paperTileRef = useRef<HTMLDivElement | null>(null);
  const skySentinelRef = useRef<HTMLDivElement | null>(null);
  const skyCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // B3 vertical-parallax anchors & depth plane refs
  const seam1AnchorRef = useRef<HTMLDivElement | null>(null);
  const seam1FarRef = useRef<HTMLDivElement | null>(null);
  const seam1MidRef = useRef<HTMLDivElement | null>(null);
  const seam1NearRef = useRef<HTMLDivElement | null>(null);

  const expAnchorRef = useRef<HTMLDivElement | null>(null);
  const expFarRef = useRef<HTMLDivElement | null>(null);
  const expNearRef = useRef<HTMLDivElement | null>(null);

  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const bottomFarRef = useRef<HTMLDivElement | null>(null);
  const bottomMidRef = useRef<HTMLDivElement | null>(null);
  const bottomNearRef = useRef<HTMLDivElement | null>(null);

  // Effect 1: Pre-baked kōzo paper tile + 120 FPS Sticky Sky Canvas2D (0% GPU offscreen)
  useEffect(() => {
    const rootEl = rootRef.current;
    const backdropEl = backdropRef.current;
    const skySentinelEl = skySentinelRef.current;
    const canvas = skyCanvasRef.current;
    if (!rootEl || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    // Bake seamless 384x384 *kōzo* mulberry paper tile once -> CSS background (0ms/frame)
    if (paperTileRef.current) {
      const tileUrl = createKozoPaperTileDataUrl();
      if (tileUrl) {
        paperTileRef.current.style.backgroundImage = `url("${tileUrl}")`;
      }
    }

    // Pre-bake 2x *suyari-gasumi* ribbon sprites once (only variants actually referenced)
    const ribbonSprites: Record<
      `${RibbonVariant}:${RibbonPalette}`,
      RibbonSprite
    > = {
      "longStepped:warm": bakeSuyariRibbonSprite("longStepped", "warm"),
      "longStepped:cool": bakeSuyariRibbonSprite("longStepped", "cool"),
      "slenderSpear:warm": bakeSuyariRibbonSprite("slenderSpear", "warm"),
      "slenderSpear:cool": bakeSuyariRibbonSprite("slenderSpear", "cool"),
      "doubleTier:warm": bakeSuyariRibbonSprite("doubleTier", "warm"),
      "doubleTier:cool": bakeSuyariRibbonSprite("doubleTier", "cool"),
      "horizonVeil:warm": bakeSuyariRibbonSprite("horizonVeil", "warm"),
      "horizonVeil:cool": bakeSuyariRibbonSprite("horizonVeil", "cool"),
    };

    const pollenSprites: readonly [HTMLCanvasElement, HTMLCanvasElement] = [
      bakePollenSprite(true),
      bakePollenSprite(false),
    ];
    const pollenMotes = createPollenMotes();
    const swallowSprite = bakeDistantSwallowSprite();

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let reducedMotion = reducedMotionQuery.matches;
    let skyInView = true;
    let backdropInView = true;
    let rafId = 0;
    let oneShotRafId = 0;
    let lastFrameMs = 0;
    let elapsedSec = 0;

    // Cached layout metrics (measured only on mount, resize, & observer wake -> 0 DOM reads in RAF)
    const metrics = {
      vw: 1440,
      vh: 900,
      dpr: 1,
      sectionTop: 0,
      sectionHeight: 2400,
      skyZoneHeight: 1488,
    };

    const syncFogPauseState = () => {
      if (!backdropEl) return;
      backdropEl.classList.toggle("sgb-paused", document.hidden || !backdropInView);
    };

    const measure = () => {
      const rect = rootEl.getBoundingClientRect();
      metrics.vw = Math.max(1, window.innerWidth);
      metrics.vh = Math.max(1, window.innerHeight);
      metrics.dpr = Math.min(window.devicePixelRatio || 1, 2);
      metrics.sectionTop = rect.top + window.scrollY;
      metrics.sectionHeight = Math.max(metrics.vh * 1.4, rootEl.offsetHeight);
      metrics.skyZoneHeight = skySentinelEl
        ? Math.max(metrics.vh, skySentinelEl.offsetHeight)
        : metrics.sectionHeight;

      const targetW = Math.round(metrics.vw * metrics.dpr);
      const targetH = Math.round(metrics.vh * metrics.dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    const renderFrame = (timeSec: number) => {
      const { vw, vh, dpr, sectionTop, sectionHeight, skyZoneHeight } = metrics;
      const rawScroll = window.scrollY - sectionTop;
      // Sticky sky canvas travels from 0 to (skyZoneHeight - vh) inside its 62% upper-zone box
      const localScroll = clamp(rawScroll, 0, Math.max(0, skyZoneHeight - vh));
      const viewTopFrac = clamp(rawScroll, 0, sectionHeight) / Math.max(1, sectionHeight);
      const viewportScale = Math.min(1.08, Math.max(0.68, vw / 1440));
      const animT = reducedMotion ? 0 : timeSec;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);

      // Protect exact #F7F4EC top seam when viewer is near y=0 of backdrop
      const nearTopSeam = localScroll < 72;

      // 1. 6 pre-baked 2x translucent *suyari-gasumi* horizontal mist ribbons
      for (let i = 0; i < RIBBON_INSTANCES.length; i++) {
        const rib = RIBBON_INSTANCES[i];
        const sprite = ribbonSprites[`${rib.variant}:${rib.palette}`];
        const drawW = sprite.logicalW * rib.scale * viewportScale;
        const drawH = sprite.logicalH * rib.scale * viewportScale;

        const baseDocY = rib.docYFrac * sectionHeight;
        const rawScreenY = baseDocY - localScroll;
        const centerY = rawScreenY * (1 - rib.parallax) + vh * 0.5 * rib.parallax;
        const screenY = centerY - drawH * 0.5;
        if (screenY + drawH < -40 || screenY > vh + 40) continue;

        const wrapMargin = 140;
        const wrapSpan = vw + drawW + wrapMargin * 2;
        const rawX = rib.startXFrac * vw + animT * rib.vx;
        const screenX =
          positiveMod(rawX + drawW + wrapMargin, wrapSpan) -
          drawW -
          wrapMargin;

        const topFeather = nearTopSeam ? clamp(centerY / 56, 0, 1) : 1;
        const alpha = rib.alpha * topFeather;
        if (alpha <= 0.005) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        if (rib.flipX) {
          ctx.translate(screenX + drawW, screenY);
          ctx.scale(-1, 1);
          ctx.drawImage(sprite.canvas, 0, 0, drawW, drawH);
        } else {
          ctx.drawImage(sprite.canvas, screenX, screenY, drawW, drawH);
        }
        ctx.restore();
      }

      // 2. 2 delicate Prussian-indigo ink swallows (*tsubame*) flying strictly forward
      // along their beaks, gently fading out as the viewer descends past the sky zone
      const swallowZoneFade = 1 - smoothstep(0.15, 0.35, viewTopFrac);
      if (swallowZoneFade > 0.005) {
        for (let i = 0; i < DISTANT_SWALLOWS.length; i++) {
          const sw = DISTANT_SWALLOWS[i];
          const swW = sw.widthPx * viewportScale;
          const swH = swW * (swallowSprite.height / swallowSprite.width);

          const wrapSpan = vw + 220;
          const rawX = sw.startXFrac * vw + sw.dirX * animT * sw.speedPx;
          const screenX = positiveMod(rawX + 110, wrapSpan) - 110;

          const thermalWave = reducedMotion
            ? 0
            : -Math.sin(animT * 0.14 + sw.phase) * 11 +
              Math.sin(animT * sw.bobFreq + sw.phase) * sw.bobAmp;
          const vy = reducedMotion
            ? 0
            : -Math.cos(animT * 0.14 + sw.phase) * 11 * 0.14 +
              Math.cos(animT * sw.bobFreq + sw.phase) * sw.bobAmp * sw.bobFreq;

          const baseDocY = sw.docYFrac * sectionHeight;
          const rawScreenY = baseDocY - localScroll;
          const screenY =
            rawScreenY * (1 - sw.parallax) +
            vh * 0.5 * sw.parallax +
            thermalWave;

          if (screenY + swH < -30 || screenY - swH > vh + 30) continue;

          const wingFlex = reducedMotion
            ? 1
            : 1 + Math.sin(animT * 2.05 + sw.phase) * 0.055;
          // Exact tangent angle in unflipped forward (+X) flight coordinates:
          // Applying scale(dirX, 1) before rotate(flightPitchRad) guarantees the beak
          // always aligns strictly with (dirX * speedPx, vy) in both flight directions.
          const flightPitchRad = reducedMotion
            ? -0.09
            : clamp(Math.atan2(vy, sw.speedPx), -0.24, 0.24);

          const topFeather = nearTopSeam ? clamp(screenY / 48, 0, 1) : 1;
          const alpha = sw.alpha * swallowZoneFade * topFeather;
          if (alpha <= 0.005) continue;

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(screenX, screenY);
          ctx.scale(sw.dirX, 1);
          ctx.rotate(flightPitchRad);
          ctx.scale(1, wingFlex);
          ctx.drawImage(swallowSprite, -swW * 0.5, -swH * 0.5, swW, swH);
          ctx.restore();
        }
      }

      // 3. 18 subtle warm golden sunlit pollen motes with vertical scroll parallax
      for (let i = 0; i < pollenMotes.length; i++) {
        const m = pollenMotes[i];
        const baseDocY = m.docYFrac * sectionHeight;
        const bobY = Math.sin(animT * m.bobFreq + m.phase) * m.bobAmp;
        const rawScreenY = baseDocY - localScroll;
        const screenY =
          rawScreenY * (1 - m.parallax) + vh * 0.5 * m.parallax + bobY;

        if (screenY < -24 || screenY > vh + 24) continue;

        const wrapSpan = vw + 48;
        const rawX = m.xFrac * vw + animT * m.vx;
        const screenX = positiveMod(rawX + 24, wrapSpan) - 24;

        const shimmer = reducedMotion
          ? 0.88
          : 0.68 + 0.32 * Math.sin(animT * m.shimmerFreq + m.phase);
        const topFeather = nearTopSeam ? clamp(screenY / 40, 0, 1) : 1;
        const alpha = m.baseAlpha * shimmer * topFeather;
        if (alpha <= 0.005) continue;

        const d = m.diameter;
        ctx.globalAlpha = alpha;
        ctx.drawImage(
          pollenSprites[m.spriteIdx],
          screenX - d * 0.5,
          screenY - d * 0.5,
          d,
          d,
        );
      }
      ctx.globalAlpha = 1;
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastFrameMs = 0;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!skyInView || document.hidden || reducedMotion) {
        lastFrameMs = 0;
        return;
      }
      const dt = lastFrameMs
        ? Math.min(0.05, (now - lastFrameMs) * 0.001)
        : 1 / 60;
      lastFrameMs = now;
      elapsedSec += dt;

      renderFrame(elapsedSec);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (!skyInView || document.hidden) return;
      if (reducedMotion) {
        renderFrame(elapsedSec);
        return;
      }
      if (!rafId) {
        lastFrameMs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const scheduleOneShotPaint = () => {
      if (!skyInView || rafId || oneShotRafId) return;
      oneShotRafId = window.requestAnimationFrame(() => {
        oneShotRafId = 0;
        renderFrame(elapsedSec);
      });
    };

    const onScroll = () => {
      if (reducedMotion) {
        scheduleOneShotPaint();
      }
    };

    const onResize = () => {
      measure();
      if (reducedMotion || !rafId) {
        renderFrame(elapsedSec);
      }
    };

    const onVisibilityChange = () => {
      syncFogPauseState();
      if (document.hidden) {
        stopLoop();
      } else if (skyInView) {
        measure();
        startLoop();
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        stopLoop();
        renderFrame(elapsedSec);
      } else if (skyInView && !document.hidden) {
        startLoop();
      }
    };

    measure();
    renderFrame(0);
    syncFogPauseState();
    startLoop();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        measure();
        if (reducedMotion || !rafId) {
          renderFrame(elapsedSec);
        }
      });
      ro.observe(rootEl);
    }

    let skyIo: IntersectionObserver | null = null;
    let rootIo: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      skyIo = new IntersectionObserver(
        (entries) => {
          const nextInView = Boolean(entries[0]?.isIntersecting);
          skyInView = nextInView;
          if (nextInView && !document.hidden) {
            measure();
            startLoop();
          } else {
            stopLoop();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }
        },
        { rootMargin: "150px 0px 150px 0px", threshold: 0 },
      );
      skyIo.observe(skySentinelEl ?? rootEl);

      rootIo = new IntersectionObserver(
        (entries) => {
          backdropInView = Boolean(entries[0]?.isIntersecting);
          syncFogPauseState();
        },
        { rootMargin: "180px 0px 180px 0px", threshold: 0 },
      );
      rootIo.observe(rootEl);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      stopLoop();
      if (oneShotRafId) window.cancelAnimationFrame(oneShotRafId);
      ro?.disconnect();
      skyIo?.disconnect();
      rootIo?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  // Effect 2: Self-sleeping GPU vertical scroll parallax for mountain & pine strata (0% CPU settled)
  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    let inView = true;

    const slots: ParallaxSlot[] = [
      // Seam 1 (~30%): distant alpine ridge recedes gently while nearer pine flanks glide down
      { anchor: seam1AnchorRef.current, layer: seam1FarRef.current, travelPx: -26 },
      { anchor: seam1AnchorRef.current, layer: seam1MidRef.current, travelPx: 14 },
      { anchor: seam1AnchorRef.current, layer: seam1NearRef.current, travelPx: 38 },
      // Experience outer-flank misty pine margins (~45%–72%)
      { anchor: expAnchorRef.current, layer: expFarRef.current, travelPx: -20 },
      { anchor: expAnchorRef.current, layer: expNearRef.current, travelPx: 32 },
      // Lower Mountain Horizon (~74%–95%) cradling Recognition medallions
      { anchor: bottomAnchorRef.current, layer: bottomFarRef.current, travelPx: -28 },
      { anchor: bottomAnchorRef.current, layer: bottomMidRef.current, travelPx: 14 },
      { anchor: bottomAnchorRef.current, layer: bottomNearRef.current, travelPx: 42 },
    ];

    const currentY = new Float32Array(slots.length);
    const targetY = new Float32Array(slots.length);
    let rafId = 0;
    let lastTime = 0;

    const commitAll = () => {
      for (let i = 0; i < slots.length; i++) {
        const el = slots[i].layer;
        if (!el) continue;
        const y = reducedMotion ? 0 : currentY[i];
        el.style.transform = `translate3d(0px, ${y.toFixed(2)}px, 0)`;
      }
    };

    const computeTargets = (snap = false) => {
      const vh = Math.max(window.innerHeight || 900, 1);
      for (let i = 0; i < slots.length; i++) {
        const anchor = slots[i].anchor;
        if (!anchor || reducedMotion) {
          targetY[i] = 0;
          if (snap) currentY[i] = 0;
          continue;
        }
        const rect = anchor.getBoundingClientRect();
        const centerOffset = rect.top + rect.height * 0.5 - vh * 0.5;
        const norm = clamp(centerOffset / vh, -1.25, 1.25);
        const desired = norm * slots[i].travelPx;
        targetY[i] = desired;
        if (snap) currentY[i] = desired;
      }
      if (snap) commitAll();
    };

    const stopParallax = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (reducedMotion || !inView || document.hidden) {
        lastTime = 0;
        return;
      }

      const dt =
        lastTime > 0 ? Math.min((now - lastTime) * 0.001, 0.05) : 0.016;
      lastTime = now;
      const alpha = 1 - Math.exp(-dt * 10.5);

      let maxDelta = 0;
      for (let i = 0; i < slots.length; i++) {
        const delta = targetY[i] - currentY[i];
        currentY[i] += delta * alpha;
        const absD = Math.abs(targetY[i] - currentY[i]);
        if (absD > maxDelta) maxDelta = absD;
      }

      if (maxDelta < 0.06) {
        for (let i = 0; i < slots.length; i++) {
          currentY[i] = targetY[i];
        }
        commitAll();
        lastTime = 0;
        return; // Sleep at 0% CPU once scroll parallax settles
      }

      commitAll();
      rafId = window.requestAnimationFrame(tick);
    };

    const wake = () => {
      if (reducedMotion || !inView || document.hidden) return;
      if (!rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onScroll = () => {
      if (reducedMotion || !inView || document.hidden) return;
      computeTargets(false);
      wake();
    };

    const onResize = () => {
      computeTargets(true);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopParallax();
      } else if (inView && !reducedMotion) {
        computeTargets(true);
      }
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        stopParallax();
      }
      computeTargets(true);
    };

    computeTargets(true);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const nextInView = Boolean(entries[0]?.isIntersecting);
          inView = nextInView;
          if (!nextInView) {
            stopParallax();
          } else if (!reducedMotion && !document.hidden) {
            computeTargets(true);
          }
        },
        { rootMargin: "220px 0px 220px 0px", threshold: 0 },
      );
      io.observe(rootEl);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      stopParallax();
      io?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="pointer-events-auto relative w-full overflow-x-clip bg-[#F7F4EC]"
    >
      {/* Scoped GPU compositor-thread valley fog keyframes (0ms JS idle, honors reduced-motion & offscreen pause) */}
      <style>{`
        @keyframes sgbFogDriftA {
          0% { transform: translate3d(0%, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes sgbFogDriftB {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0%, 0, 0); }
        }
        .sgb-fog-drift-a {
          animation: sgbFogDriftA 68s linear infinite;
        }
        .sgb-fog-drift-b {
          animation: sgbFogDriftB 96s linear infinite;
        }
        .sgb-fog-drift-rev {
          animation: sgbFogDriftB 78s linear infinite;
        }
        .sgb-paused .sgb-fog-drift-a,
        .sgb-paused .sgb-fog-drift-b,
        .sgb-paused .sgb-fog-drift-rev {
          animation-play-state: paused !important;
        }
        @media (prefers-reduced-motion: reduce) {
          .sgb-fog-drift-a,
          .sgb-fog-drift-b,
          .sgb-fog-drift-rev {
            animation: none !important;
            transform: translate3d(0%, 0, 0) !important;
          }
        }
      `}</style>

      {/* ====================================================================
          CONTINUOUS MULTI-ZONE NATURAL ATMOSPHERE BACKDROP (pointer-events-none)
          ==================================================================== */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-x-clip select-none"
      >
        {/* ------------------------------------------------------------------
            ZONE 1 & 2 GROUND: Exact #F7F4EC Top Handoff -> Sunlit Kōzo Sky
            Ambiance & Whisper-Light Pale Cerulean Outer Top Edges
           ------------------------------------------------------------------ */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background: [
              // Whisper-light pale cerulean sky tint along outer upper edges
              "radial-gradient(36% 18% at 0% 9%, rgba(176, 208, 226, 0.22) 0%, rgba(176, 208, 226, 0) 100%)",
              "radial-gradient(38% 18% at 100% 10%, rgba(172, 205, 224, 0.24) 0%, rgba(172, 205, 224, 0) 100%)",
              // Airy sunlit *kōzo* daylight warmth behind More Projects
              "radial-gradient(62% 24% at 78% 7%, rgba(255, 253, 246, 0.72) 0%, rgba(255, 253, 246, 0) 100%)",
              "radial-gradient(50% 20% at 18% 21%, rgba(242, 235, 219, 0.36) 0%, rgba(242, 235, 219, 0) 100%)",
              // Subtle atmospheric alpine valley brightening toward lower pure-white morning fog
              "linear-gradient(180deg, rgba(247, 244, 236, 0) 0%, rgba(247, 244, 236, 0) 64%, rgba(250, 249, 245, 0.45) 82%, rgba(255, 255, 255, 0.85) 94%, #FFFFFF 100%)",
            ].join(", "),
            // Feather top 48px to 0 so y=0 is mathematically exact #F7F4EC (zero seam from StudioFeaturedH2)
            maskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0px, rgba(0,0,0,0.55) 28px, rgba(0,0,0,1) 64px, rgba(0,0,0,1) 100%)",
            WebkitMaskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0px, rgba(0,0,0,0.55) 28px, rgba(0,0,0,1) 64px, rgba(0,0,0,1) 100%)",
          }}
        />

        {/* Pre-baked seamless 384x384 *kōzo* mulberry washi paper fiber tile (0ms/frame, matches StudioFeaturedH2 opacity) */}
        <div
          ref={paperTileRef}
          className="absolute inset-0 z-0 opacity-[0.84]"
          style={{
            backgroundRepeat: "repeat",
            backgroundSize: "384px 384px",
            maskImage:
              "linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 88%, rgba(0,0,0,0) 97%)",
            WebkitMaskImage:
              "linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 88%, rgba(0,0,0,0) 97%)",
          }}
        />

        {/* ------------------------------------------------------------------
            ZONE 3A: DISTANT WATERCOLOR MOUNTAIN HORIZON SEAM (~30% DOWN)
            Panoramic layered misty alpine peaks + drifting white valley fog
            right between More Projects and Experience
           ------------------------------------------------------------------ */}
        <div
          ref={seam1AnchorRef}
          className="pointer-events-none absolute inset-x-0 top-[30%] z-[1] h-[330px] -translate-y-1/2 overflow-hidden sm:h-[385px]"
          style={{
            maskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 6%, rgba(0,0,0,1) 82%, rgba(0,0,0,0) 100%)",
            WebkitMaskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 6%, rgba(0,0,0,1) 82%, rgba(0,0,0,0) 100%)",
          }}
        >
          {/* Depth Plane 1 (Far): D02-echoing alpine blue-slate ridge */}
          <div
            ref={seam1FarRef}
            className="absolute inset-x-0 top-0 h-[355px] will-change-transform sm:h-[395px]"
          >
            <StaticWatercolorCanvas paint={paintSeam1FarRidge} />
          </div>

          {/* Inter-ridge drifting white valley mist curling between alpine range & forested mid-ridge */}
          <DriftingFogBand
            seed={8893}
            density={0.86}
            reverse
            tone="kozo"
            className="top-[96px] h-[165px]"
          />

          {/* Depth Plane 2 (Mid): Mineral-sage ridge with soft feathery distant pines */}
          <div
            ref={seam1MidRef}
            className="absolute inset-x-0 top-4 h-[335px] will-change-transform sm:h-[370px]"
          >
            <StaticWatercolorCanvas paint={paintSeam1MidRidge} />
          </div>

          {/* Depth Plane 3 (Near Flanks): Outer-flank sumi-e pine spurs opening a luminous center pass */}
          <div
            ref={seam1NearRef}
            className="absolute inset-x-0 top-8 h-[315px] will-change-transform sm:h-[345px]"
          >
            <StaticWatercolorCanvas paint={paintSeam1NearFlanks} />
          </div>

          {/* Foreground silky seamless CSS-composited white valley fog across the valley floor */}
          <DriftingFogBand
            seed={9011}
            density={0.94}
            tone="kozo"
            className="bottom-2 h-[195px]"
          />
        </div>

        {/* ------------------------------------------------------------------
            ZONE 3B: OUTER FLANK MISTY PINE MARGINS (~45%–72%, BESIDE EXPERIENCE)
            Delicate feathered sumi-e pine silhouettes & watercolor spurs
            strictly tucked into the outer left/right 16% margins
           ------------------------------------------------------------------ */}
        <div
          ref={expAnchorRef}
          className="pointer-events-none absolute inset-x-0 top-[44%] z-[1] hidden h-[28%] min-h-[420px] max-h-[820px] overflow-hidden lg:block"
          style={{
            maskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 12%, rgba(0,0,0,1) 84%, rgba(0,0,0,0) 100%)",
            WebkitMaskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 12%, rgba(0,0,0,1) 84%, rgba(0,0,0,0) 100%)",
          }}
        >
          <div
            ref={expFarRef}
            className="absolute inset-x-0 top-4 h-[72%] min-h-[380px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintExperienceMarginFar} />
          </div>

          <div
            ref={expNearRef}
            className="absolute inset-x-0 bottom-2 h-[64%] min-h-[340px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintExperienceMarginNear} />
          </div>

          <DriftingFogBand
            seed={9241}
            density={0.68}
            reverse
            tone="kozo"
            className="bottom-2 h-[155px]"
            style={{
              maskImage:
                "linear-gradient(90deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.7) 14%, rgba(0,0,0,0.12) 28%, rgba(0,0,0,0.12) 72%, rgba(0,0,0,0.7) 86%, rgba(0,0,0,0.95) 100%)",
              WebkitMaskImage:
                "linear-gradient(90deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.7) 14%, rgba(0,0,0,0.12) 28%, rgba(0,0,0,0.12) 72%, rgba(0,0,0,0.7) 86%, rgba(0,0,0,0.95) 100%)",
            }}
          />
        </div>

        {/* ------------------------------------------------------------------
            ZONE 3C: LOWER MOUNTAIN HORIZON (~74%–95%, CRADLING RECOGNITION)
            3-layer vertical-parallax misty alpine & pine ridge horizon rising
            gently behind the floating 3D medallions with drifting low mist
           ------------------------------------------------------------------ */}
        <div
          ref={bottomAnchorRef}
          className="pointer-events-none absolute inset-x-0 bottom-[4%] z-[1] h-[22%] min-h-[420px] max-h-[600px] overflow-hidden"
          style={{
            maskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 12%, rgba(0,0,0,1) 88%, rgba(0,0,0,0) 100%)",
            WebkitMaskImage:
              "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 12%, rgba(0,0,0,1) 88%, rgba(0,0,0,0) 100%)",
          }}
        >
          {/* Depth Plane 1 (Far): Prussian-slate distant alpine silhouette */}
          <div
            ref={bottomFarRef}
            className="absolute inset-x-0 top-4 h-[88%] min-h-[370px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintBottomFarRidge} />
          </div>

          {/* Inter-ridge valley vapor drifting softly between far slate peaks & mid pine ridge */}
          <DriftingFogBand
            seed={9377}
            density={0.86}
            reverse
            tone="mist"
            className="top-[128px] h-[165px]"
          />

          {/* Depth Plane 2 (Mid): Mineral-sage pine-crowned mountain ridge */}
          <div
            ref={bottomMidRef}
            className="absolute inset-x-0 top-12 h-[82%] min-h-[350px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintBottomMidRidge} />
          </div>

          {/* Depth Plane 3 (Near): Delicate outer-margin sumi-e pine silhouettes */}
          <div
            ref={bottomNearRef}
            className="absolute inset-x-0 top-20 h-[76%] min-h-[330px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintBottomNearPines} />
          </div>

          {/* Drifting horizontal low valley mist gliding through the lower pine pass */}
          <DriftingFogBand
            seed={9511}
            density={0.94}
            tone="mist"
            className="bottom-6 h-[215px]"
          />
        </div>

        {/* ------------------------------------------------------------------
            ZONE 2 ANIMATED LAYER: Sticky 120 FPS Upper Sky Canvas2D
            Pinned across the upper 62% sky/valley span; automatically unsticks
            and pauses at 0% GPU offscreen (static under prefers-reduced-motion)
           ------------------------------------------------------------------ */}
        <div
          ref={skySentinelRef}
          className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-[62%] overflow-x-clip"
        >
          <div className="sticky top-0 h-dvh w-full overflow-hidden">
            <canvas ref={skyCanvasRef} className="block h-full w-full" />
          </div>
        </div>

        {/* ------------------------------------------------------------------
            ZONE 4: BOTTOM HANDOFF INTO CONWEST EDITORIAL SECTION (92% -> 100%)
            Luminous white morning valley fog rises smoothly across the final
            ~120px–180px dissolving cleanly into pure #FFFFFF (ZERO hard seam)
           ------------------------------------------------------------------ */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-[180px] sm:h-[210px]">
          <DriftingFogBand
            seed={9733}
            density={0.82}
            tone="white"
            className="bottom-[42px] h-[145px] opacity-85"
          />
          <div
            className="absolute inset-x-0 bottom-0 h-[150px] sm:h-[180px]"
            style={{
              background:
                "linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.24) 28%, rgba(255, 255, 255, 0.68) 58%, rgba(255, 255, 255, 0.94) 84%, #FFFFFF 95%, #FFFFFF 100%)",
            }}
          />
        </div>
      </div>

      {/* ====================================================================
          FOREGROUND GALLERY CONTENT ({children})
          Cleanly layered above the continuous multi-zone atmosphere
          ==================================================================== */}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
