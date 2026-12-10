"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { featuredWorks } from "./studioData";

/* ============================================================================
   TYPOGRAPHY & H2 KINETIC VELOCITY-SKEW CONSTANTS
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const MAX_SKEW_DEG = 5.5;
const SKEW_GAIN = 0.0022;
const GLIDE_LAMBDA = 12.0;
const VEL_LAMBDA = 16.5;
const SPRING_STIFFNESS = 175;
const SPRING_DAMPING = 25.4;
const MAX_SCALE_TENSION = 0.026;
const MAX_IMAGE_LAG_PX = 8;
const MAX_IMAGE_BLEED_SCALE = 0.024;
const CAPTION_LAG_FACTOR = 1.6;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================================================================
   B6 UPPER SKY ATMOSPHERE — PRE-BAKED SPRITES & KOZO WASHI FIBER TILE
   All offscreen textures are lazily baked on approach (cached across remounts)
   for zero Hero boot cost, locked 60 Hz sky canvas at DPR=1.0 while visible,
   and 0% GPU/CPU whenever pIn <= 0.0005, offscreen, or hidden.
   ============================================================================ */

type RibbonVariant = "longStepped" | "slenderSpear" | "doubleTier" | "horizonVeil";
type RibbonPalette = "cool" | "warm";
type RibbonSpriteKey = `${RibbonVariant}:${RibbonPalette}`;

const ATMOS_MIN_INTERVAL_MS = 15.5;
const KOZO_TILE_SIZE = 256;

interface RibbonSprite {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
}

interface RibbonGeometry {
  logicalW: number;
  logicalH: number;
  outlinePath: string;
  veinPath: string;
}

interface SkyRibbonSpec {
  variant: RibbonVariant;
  palette: RibbonPalette;
  yFrac: number;
  startXFrac: number;
  scale: number;
  vx: number;
  alpha: number;
  flipX: boolean;
  parallaxFactor: number;
}

interface SkySwallowSpec {
  pose: 0 | 1 | 2;
  /** Flight direction: -1 glides left, +1 glides right (beak strictly tangent to velocity) */
  dirX: -1 | 1;
  startXFrac: number;
  /** Fraction inside the safe upper sky band strictly above the project screenshots */
  skyBandFrac: number;
  widthPx: number;
  speedPx: number;
  bobAmp: number;
  waveFreq: number;
  bobFreq: number;
  flapFreq: number;
  phase: number;
  alpha: number;
}

interface UpperPollenMote {
  xFrac: number;
  yFrac: number;
  diameter: number;
  vx: number;
  bobAmp: number;
  bobFreq: number;
  shimmerFreq: number;
  phase: number;
  baseAlpha: number;
  spriteIdx: 0 | 1;
}

interface AtmosphereAssets {
  kozoTileUrl: string | null;
  ribbonSprites: Partial<Record<RibbonSpriteKey, RibbonSprite>>;
  swallowSprites: readonly [
    HTMLCanvasElement,
    HTMLCanvasElement,
    HTMLCanvasElement,
  ];
  pollenSprites: readonly [HTMLCanvasElement, HTMLCanvasElement];
  pollenMotes: readonly UpperPollenMote[];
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

/**
 * 4 whisper-soft elongated translucent *suyari-gasumi* cream/pale-cerulean mist bands
 * gliding slowly horizontally across the upper & lower sky margins.
 */
const SKY_RIBBONS: readonly SkyRibbonSpec[] = [
  {
    variant: "longStepped",
    palette: "cool",
    yFrac: 0.082,
    startXFrac: -0.05,
    scale: 0.86,
    vx: 3.4,
    alpha: 0.56,
    flipX: false,
    parallaxFactor: 0.022,
  },
  {
    variant: "slenderSpear",
    palette: "cool",
    yFrac: 0.132,
    startXFrac: 0.62,
    scale: 0.84,
    vx: -3.0,
    alpha: 0.52,
    flipX: false,
    parallaxFactor: 0.018,
  },
  {
    variant: "doubleTier",
    palette: "warm",
    yFrac: 0.875,
    startXFrac: -0.04,
    scale: 0.86,
    vx: 2.8,
    alpha: 0.54,
    flipX: false,
    parallaxFactor: 0.025,
  },
  {
    variant: "horizonVeil",
    palette: "warm",
    yFrac: 0.928,
    startXFrac: 0.54,
    scale: 0.82,
    vx: -3.5,
    alpha: 0.48,
    flipX: true,
    parallaxFactor: 0.02,
  },
];

/**
 * 3 graceful tiny Prussian-indigo barn swallows (*tsubame*) soaring calmly across
 * the upper Dawn Sky band strictly above the project screenshots.
 */
const SKY_SWALLOWS: readonly SkySwallowSpec[] = [
  // Primary upper-right glider moving calmly left across the dawn sky
  {
    pose: 0,
    dirX: -1,
    startXFrac: 0.72,
    skyBandFrac: 0.42,
    widthPx: 30,
    speedPx: 14.8,
    bobAmp: 5.5,
    waveFreq: 0.28,
    bobFreq: 0.95,
    flapFreq: 2.05,
    phase: 0.4,
    alpha: 0.62,
  },
  // Smaller companion swallow gliding in loose echelon behind Swallow 1
  {
    pose: 1,
    dirX: -1,
    startXFrac: 0.84,
    skyBandFrac: 0.72,
    widthPx: 22,
    speedPx: 12.2,
    bobAmp: 4.2,
    waveFreq: 0.34,
    bobFreq: 1.08,
    flapFreq: 2.25,
    phase: 2.1,
    alpha: 0.48,
  },
  // High distant counter-glider soaring smoothly rightward above the header corridor
  {
    pose: 2,
    dirX: 1,
    startXFrac: 0.34,
    skyBandFrac: 0.26,
    widthPx: 25,
    speedPx: 13.4,
    bobAmp: 4.5,
    waveFreq: 0.3,
    bobFreq: 1.02,
    flapFreq: 2.15,
    phase: 3.8,
    alpha: 0.54,
  },
];

function createKozoPaperTileDataUrl(): string | null {
  const size = KOZO_TILE_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = createSeededRandom(0x6b6f7a6f);
  ctx.clearRect(0, 0, size, size);

  // Soft organic handmade paper pulp density mottling (wrapped seamlessly across 256x256 tile)
  for (let i = 0; i < 16; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 24 + rand() * 48;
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

  // Whisper-faint horizontal *sugeta* bamboo-mold laid screen striations
  ctx.lineWidth = 0.6;
  for (let y = 3; y < size; y += 6) {
    const alpha = 0.018 + rand() * 0.016;
    ctx.strokeStyle = `rgba(148, 134, 108, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(size, y + 0.5 + (rand() - 0.5) * 0.8);
    ctx.stroke();
  }

  // Long silky *kōzo* mulberry fibers (wrapped seamlessly across tile edges)
  ctx.lineCap = "round";
  for (let i = 0; i < 78; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 10 + rand() * 26;
    const baseAngle = rand() > 0.72 ? Math.PI * 0.5 : 0;
    const angle = baseAngle + (rand() - 0.5) * 1.15;
    const bend = (rand() - 0.5) * 8;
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
          x + ox < -38 ||
          x + ox > size + 38 ||
          y + oy < -38 ||
          y + oy > size + 38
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

  // Sparse tiny organic *chiri* bark flecks
  for (let i = 0; i < 8; i++) {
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

function bakeSuyariRibbonSprite(
  variant: RibbonVariant,
  palette: RibbonPalette,
): RibbonSprite {
  const geom = RIBBON_GEOMETRIES[variant];
  // Matched to DPR=1.0 sky canvas (every ribbon draws at <= 0.93x logicalW -> zero upscaling, 4x lighter bake)
  const scale = 1;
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

  ctx.save();
  ctx.shadowColor =
    palette === "warm"
      ? "rgba(255, 252, 244, 0.72)"
      : "rgba(235, 244, 250, 0.65)";
  ctx.shadowBlur = 11;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;

  const fillGrad = ctx.createLinearGradient(0, 18, 0, geom.logicalH - 12);
  if (palette === "warm") {
    fillGrad.addColorStop(0.0, "rgba(253, 250, 242, 0.90)");
    fillGrad.addColorStop(0.5, "rgba(244, 239, 226, 0.80)");
    fillGrad.addColorStop(0.82, "rgba(216, 227, 233, 0.70)");
    fillGrad.addColorStop(1.0, "rgba(182, 204, 218, 0.54)");
  } else {
    fillGrad.addColorStop(0.0, "rgba(252, 250, 244, 0.88)");
    fillGrad.addColorStop(0.46, "rgba(236, 242, 245, 0.82)");
    fillGrad.addColorStop(0.78, "rgba(198, 217, 230, 0.74)");
    fillGrad.addColorStop(1.0, "rgba(156, 188, 210, 0.56)");
  }

  ctx.fillStyle = fillGrad;
  ctx.fill(outline);
  ctx.restore();

  // Whisper-delicate woodblock contour in muted Prussian-slate ink
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle =
    palette === "warm"
      ? "rgba(32, 58, 82, 0.16)"
      : "rgba(24, 52, 78, 0.21)";
  ctx.lineWidth = 0.9;
  ctx.stroke(outline);

  // Subtle top highlight rim along upper cloud crest
  ctx.save();
  ctx.clip(outline);
  ctx.strokeStyle = "rgba(255, 253, 248, 0.68)";
  ctx.lineWidth = 1.5;
  ctx.translate(0, 1.1);
  ctx.stroke(outline);
  ctx.restore();

  // Delicate internal atmospheric mist vein
  ctx.strokeStyle =
    palette === "warm"
      ? "rgba(110, 140, 160, 0.20)"
      : "rgba(74, 112, 142, 0.24)";
  ctx.lineWidth = 0.85;
  ctx.stroke(vein);

  ctx.restore();

  return {
    canvas,
    logicalW: geom.logicalW + pad * 2,
    logicalH: geom.logicalH + pad * 2,
  };
}

/**
 * Pre-bakes a delicate Japanese woodblock *tsubame* (barn swallow) silhouette
 * aligned strictly horizontally along +X (tail along -X, beak pointing +X) so
 * analytical velocity-tangent rotation always keeps every swallow flying
 * 100% forward along its beak.
 */
function bakeSwallowPose(pose: 0 | 1 | 2): HTMLCanvasElement {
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

  if (pose === 0) {
    // Pose 0: Classic swept sickle-wing barn swallow glide (aligned strictly +X)
    ctx.rotate(0.044);
    const farWing = new Path2D(
      "M 8 -5 C -3 -20, -22 -34, -44 -40 C -34 -24, -22 -12, -11 -3 C -18 -5, -24 -9, -26 -13 C -18 -3, -9 2, 2 4 Z",
    );
    ctx.fillStyle = "#1D3A57";
    ctx.fill(farWing);

    const body = new Path2D(
      "M 38 -3 L 45 -5 L 38 -8 C 33 -14, 23 -15, 13 -11 C 1 -7, -12 -5, -28 -5 C -46 -5, -64 -8, -81 -13 C -67 -4, -51 0, -37 2 C -51 5, -67 9, -79 14 C -59 11, -39 8, -21 6 C -3 9, 14 9, 26 4 C 33 1, 37 -1, 38 -3 Z",
    );
    ctx.fillStyle = "#11263D";
    ctx.fill(body);

    const nearWing = new Path2D(
      "M 18 1 C 10 18, -4 37, -24 52 C -32 58, -38 61, -43 63 C -37 54, -31 46, -27 40 C -31 43, -33 44, -33 43 C -23 33, -15 23, -11 15 C -15 18, -17 19, -17 18 C -9 11, -2 6, 4 1 Z",
    );
    ctx.fillStyle = "#0D2034";
    ctx.fill(nearWing);

    const featherHighlight = new Path2D("M 11 4 C 2 18, -10 33, -25 47");
    ctx.strokeStyle = "rgba(62, 98, 128, 0.65)";
    ctx.lineWidth = 1.4;
    ctx.lineCap = "round";
    ctx.stroke(featherHighlight);

    const throat = new Path2D(
      "M 34 -4 C 31 1, 23 5, 16 5 C 21 2, 26 -1, 34 -4 Z",
    );
    ctx.fillStyle = "rgba(241, 237, 224, 0.88)";
    ctx.fill(throat);
  } else if (pose === 1) {
    // Pose 1: High-banked distant thermal companion (slender swept wings, aligned +X)
    const farWing = new Path2D(
      "M 10 -4 C -2 -18, -20 -31, -42 -36 C -31 -22, -19 -11, -7 -2 Z",
    );
    ctx.fillStyle = "#203E5B";
    ctx.fill(farWing);

    const body = new Path2D(
      "M 39 0 L 46 -1 L 39 -5 C 34 -11, 24 -12, 14 -9 C 2 -6, -12 -4, -29 -5 C -47 -6, -66 -10, -84 -15 C -69 -5, -53 -1, -38 1 C -53 4, -70 7, -84 11 C -64 10, -43 7, -23 5 C -4 8, 15 8, 28 3 C 34 2, 37 1, 39 0 Z",
    );
    ctx.fillStyle = "#142B44";
    ctx.fill(body);

    const nearWing = new Path2D(
      "M 17 2 C 8 17, -8 34, -29 47 C -36 51, -42 54, -46 55 C -38 45, -31 36, -26 29 C -20 22, -14 15, -9 9 C -3 6, 4 3, 10 1 Z",
    );
    ctx.fillStyle = "#0F243A";
    ctx.fill(nearWing);

    const throat = new Path2D(
      "M 35 -1 C 31 4, 22 7, 14 6 C 19 3, 27 0, 35 -1 Z",
    );
    ctx.fillStyle = "rgba(241, 237, 224, 0.85)";
    ctx.fill(throat);
  } else {
    // Pose 2: Poised crescent glider (lifted upper sickle wing, aligned +X)
    ctx.rotate(0.032);
    const farWing = new Path2D(
      "M 6 -5 C -6 -24, -24 -40, -48 -46 C -37 -29, -25 -15, -12 -3 C -18 -5, -24 -8, -26 -11 C -17 -2, -8 2, 2 3 Z",
    );
    ctx.fillStyle = "#1B3753";
    ctx.fill(farWing);

    const body = new Path2D(
      "M 38 -2 L 45 -4 L 38 -7 C 32 -13, 22 -14, 12 -10 C 0 -6, -14 -4, -30 -5 C -47 -6, -65 -8, -81 -11 C -67 -3, -51 1, -37 2 C -51 6, -65 10, -77 16 C -57 12, -37 9, -20 6 C -2 9, 15 8, 27 4 C 33 1, 36 0, 38 -2 Z",
    );
    ctx.fillStyle = "#122840";
    ctx.fill(body);

    const nearWing = new Path2D(
      "M 16 2 C 10 18, -3 35, -21 49 C -27 54, -33 57, -37 59 C -31 49, -25 40, -21 33 C -15 24, -9 16, -5 10 C 1 7, 7 4, 12 1 Z",
    );
    ctx.fillStyle = "#0E2136";
    ctx.fill(nearWing);

    const featherHighlight = new Path2D("M 10 5 C 3 19, -8 33, -21 45");
    ctx.strokeStyle = "rgba(58, 94, 124, 0.62)";
    ctx.lineWidth = 1.35;
    ctx.lineCap = "round";
    ctx.stroke(featherHighlight);

    const throat = new Path2D(
      "M 34 -3 C 30 2, 23 5, 15 5 C 20 2, 26 -1, 34 -3 Z",
    );
    ctx.fillStyle = "rgba(241, 237, 224, 0.86)";
    ctx.fill(throat);
  }

  ctx.restore();
  return c;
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
    grad.addColorStop(0.0, "rgba(202, 146, 42, 0.94)");
    grad.addColorStop(0.28, "rgba(226, 178, 76, 0.72)");
    grad.addColorStop(0.58, "rgba(240, 206, 122, 0.26)");
    grad.addColorStop(1.0, "rgba(240, 206, 122, 0)");
  } else {
    grad.addColorStop(0.0, "rgba(188, 138, 48, 0.90)");
    grad.addColorStop(0.3, "rgba(220, 176, 84, 0.66)");
    grad.addColorStop(0.6, "rgba(238, 208, 132, 0.22)");
    grad.addColorStop(1.0, "rgba(238, 208, 132, 0)");
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function createUpperPollenMotes(): UpperPollenMote[] {
  const rand = createSeededRandom(0x4236534b);
  const count = 12;
  const motes: UpperPollenMote[] = [];

  for (let i = 0; i < count; i++) {
    const stratum = (i + 0.25 + rand() * 0.5) / count;
    // Concentrate gracefully in the upper sunlit dawn air and airy side margins
    const inUpperSky = i < 9;
    const xFrac = inUpperSky
      ? 0.05 + stratum * 0.9
      : i % 2 === 0
        ? 0.02 + rand() * 0.07
        : 0.91 + rand() * 0.07;
    const yFrac = inUpperSky
      ? 0.035 + rand() * 0.165
      : 0.24 + rand() * 0.58;

    motes.push({
      xFrac,
      yFrac,
      diameter: 6.5 + rand() * 6.5,
      vx: (rand() > 0.35 ? 1 : -1) * (2.2 + rand() * 3.8),
      bobAmp: 4 + rand() * 8,
      bobFreq: 0.26 + rand() * 0.32,
      shimmerFreq: 0.5 + rand() * 0.65,
      phase: rand() * Math.PI * 2,
      baseAlpha: 0.38 + rand() * 0.3,
      spriteIdx: rand() > 0.45 ? 0 : 1,
    });
  }

  return motes;
}

let cachedAssets: AtmosphereAssets | null = null;

function getAtmosphereAssets(): AtmosphereAssets {
  if (cachedAssets) return cachedAssets;

  // Bake only the distinct variant:palette ribbons actually rendered in SKY_RIBBONS
  const ribbonSprites: Partial<Record<RibbonSpriteKey, RibbonSprite>> = {};
  for (let i = 0; i < SKY_RIBBONS.length; i++) {
    const rib = SKY_RIBBONS[i];
    const key: RibbonSpriteKey = `${rib.variant}:${rib.palette}`;
    if (!ribbonSprites[key]) {
      ribbonSprites[key] = bakeSuyariRibbonSprite(rib.variant, rib.palette);
    }
  }

  cachedAssets = {
    kozoTileUrl: createKozoPaperTileDataUrl(),
    ribbonSprites,
    swallowSprites: [
      bakeSwallowPose(0),
      bakeSwallowPose(1),
      bakeSwallowPose(2),
    ],
    pollenSprites: [bakePollenSprite(true), bakePollenSprite(false)],
    pollenMotes: createUpperPollenMotes(),
  };

  return cachedAssets;
}

/* ============================================================================
   PRODUCTION COMPONENT: StudioFeaturedH2
   1:1 thelinestudio.com +15deg Slanted B6 Dawn Sky -> Kozo Washi Sheet
   + B6 Upper Sky Atmosphere + H2 Kinetic Velocity-Skew Horizontal Runway
   ============================================================================ */

export default function StudioFeaturedH2() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const paperTileRef = useRef<HTMLDivElement | null>(null);
  const atmosCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const plateRefs = useRef<(HTMLDivElement | null)[]>([]);
  const imgLayerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const captionRefs = useRef<(HTMLDivElement | null)[]>([]);
  const whisperRefs = useRef<(HTMLParagraphElement | null)[]>([]);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const viewportEl = viewportRef.current;
    const sheetEl = sheetRef.current;
    const atmosCanvas = atmosCanvasRef.current;
    const trackEl = trackRef.current;
    if (!sectionEl || !viewportEl || !sheetEl || !atmosCanvas || !trackEl) {
      return;
    }

    const atmosCtx = atmosCanvas.getContext("2d", { alpha: true });
    // Deferred atmosphere & kozo tile bake (zero synchronous boot cost at scrollY = 0)
    let assets: AtmosphereAssets | null = cachedAssets;
    let kozoTileApplied = false;
    let disposed = false;
    let idleBakeKind: "idle" | "timeout" | null = null;
    let idleBakeId = 0;

    const metrics = {
      isDesktop: false,
      vw: 1440,
      vh: 900,
      sectionTop: 0,
      sectionHeight: 1,
      maxStickyScroll: 1,
      maxDx: 0,
      cardCenters: [] as number[],
    };

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let prefersReducedMotion = reducedMotionQuery.matches;

    // Visibility, compositor layer, & pause gates
    let isNearViewport = false;
    let isInViewport = false;
    let sheetVisible = false;
    let lastPIn = 0;
    let lastSheetVisible: boolean | null = null;
    let lastSheetTransform = "INIT";
    let lastSheetWillChange = false;
    let lastTrackWillChange = false;

    // Scroll + H2 velocity-skew physics state (locked at native 120 Hz)
    let scrollRafId = 0;
    let lastScrollTime = 0;
    let lastHorizScroll = 0;
    let targetX = 0;
    let currentX = 0;
    let filteredVel = 0;
    let skewDeg = 0;
    let skewVelocity = 0;
    let hasInitialized = false;

    // B6 upper-sky atmosphere loop state (throttled to 60 Hz at DPR=1.0; 0% when hidden/offscreen/pIn<=0.0005)
    let atmosRafId = 0;
    let lastAtmosMs = 0;
    let atmosElapsedSec = 0;
    let atmosHasPainted = false;

    const cancelPendingAssetBake = () => {
      if (!idleBakeKind) return;
      if (
        idleBakeKind === "idle" &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleBakeId);
      } else {
        window.clearTimeout(idleBakeId);
      }
      idleBakeKind = null;
      idleBakeId = 0;
    };

    const syncAtmosCanvasSize = () => {
      // Cap sky canvas DPR to 1.0: 4x fewer Retina pixels with identical soft mist/swallow quality
      const targetW = Math.max(1, Math.round(metrics.vw));
      const targetH = Math.max(1, Math.round(metrics.vh));
      if (atmosCanvas.width !== targetW || atmosCanvas.height !== targetH) {
        atmosCanvas.width = targetW;
        atmosCanvas.height = targetH;
        atmosHasPainted = false;
      }
    };

    const syncSectionBoundsFromRect = (rect: DOMRectReadOnly) => {
      metrics.sectionTop = rect.top + window.scrollY;
      metrics.sectionHeight = Math.max(1, rect.height);
      metrics.maxStickyScroll = Math.max(
        1,
        metrics.sectionHeight - metrics.vh,
      );
    };

    const setTrackWillChange = (active: boolean) => {
      if (active === lastTrackWillChange) return;
      lastTrackWillChange = active;
      trackEl.style.willChange = active ? "transform" : "";
    };

    const getScrollKinematics = () => {
      // Zero getBoundingClientRect() on scroll: uses cached sectionTop & maxStickyScroll
      const scrolledPastTop = window.scrollY - metrics.sectionTop;
      const enterSpan = metrics.vh / 1.12;
      const pIn = clamp(scrolledPastTop / enterSpan, 0, 1);
      const horizStart = enterSpan * 0.92;
      const horizSpan = Math.max(1, metrics.maxStickyScroll - horizStart);
      const horizScroll = clamp(scrolledPastTop - horizStart, 0, horizSpan);
      return { scrolledPastTop, enterSpan, pIn, horizStart, horizSpan, horizScroll };
    };

    const renderAtmosphereFrame = (timeSec: number) => {
      if (!atmosCtx || !assets) return;

      const { vw, vh, isDesktop } = metrics;
      if (atmosCanvas.width !== Math.round(vw) || atmosCanvas.height !== Math.round(vh)) {
        syncAtmosCanvasSize();
      }
      atmosCtx.setTransform(1, 0, 0, 1, 0, 0);
      atmosCtx.clearRect(0, 0, vw, vh);

      const viewportScale = clamp(vw / 1440, 0.68, 1.08);
      const animT = prefersReducedMotion ? 0 : timeSec;

      // 1. 4 whisper-soft elongated translucent *suyari-gasumi* mist bands
      for (let i = 0; i < SKY_RIBBONS.length; i++) {
        const rib = SKY_RIBBONS[i];
        const sprite = assets.ribbonSprites[`${rib.variant}:${rib.palette}`];
        if (!sprite) continue;
        const drawW = sprite.logicalW * rib.scale * viewportScale;
        const drawH = sprite.logicalH * rib.scale * viewportScale;
        const screenY = rib.yFrac * vh - drawH * 0.5;

        const wrapMargin = 140;
        const wrapSpan = vw + drawW + wrapMargin * 2;
        const parallaxX = isDesktop ? -currentX * rib.parallaxFactor : 0;
        const rawX = rib.startXFrac * vw + animT * rib.vx + parallaxX;
        const screenX =
          positiveMod(rawX + drawW + wrapMargin, wrapSpan) -
          drawW -
          wrapMargin;

        atmosCtx.save();
        atmosCtx.globalAlpha = rib.alpha;
        if (rib.flipX) {
          atmosCtx.translate(screenX + drawW, screenY);
          atmosCtx.scale(-1, 1);
          atmosCtx.drawImage(sprite.canvas, 0, 0, drawW, drawH);
        } else {
          atmosCtx.drawImage(sprite.canvas, screenX, screenY, drawW, drawH);
        }
        atmosCtx.restore();
      }

      // 2. Compute safe upper Dawn Sky ceiling strictly above all project screenshots
      const cardW = isDesktop
        ? Math.min(vw * 0.62, 880, Math.max(240, (vh - 250) * 1.6))
        : vw * 0.84;
      const plateH = cardW / 1.6;
      const cardH = plateH + 78;
      const elevatedPlateTopY = isDesktop
        ? vh * 0.5 - cardH * 0.5
        : (vh - cardH + 72) * 0.5;

      const skyTop = 18;
      const skyBottom = Math.max(
        48,
        Math.min(elevatedPlateTopY - 24, vh * 0.18),
      );
      const skySpan = Math.max(22, skyBottom - skyTop);

      // 3. 3 graceful tiny Prussian-indigo swallows (*tsubame*) flying strictly forward along beaks
      for (let i = 0; i < SKY_SWALLOWS.length; i++) {
        const sw = SKY_SWALLOWS[i];
        const sprite = assets.swallowSprites[sw.pose];
        const swW = sw.widthPx * viewportScale;
        const swH = swW * (sprite.height / sprite.width);

        const wrapPad = 90;
        const wrapSpan = vw + wrapPad * 2;
        const parallaxX = isDesktop ? -currentX * 0.012 : 0;
        const rawX =
          sw.startXFrac * vw + sw.dirX * animT * sw.speedPx + parallaxX;
        const screenX = positiveMod(rawX + wrapPad, wrapSpan) - wrapPad;

        const baseY = skyTop + sw.skyBandFrac * skySpan;
        const maxSafeAmp = Math.min(
          sw.bobAmp,
          Math.max(1.8, (skyBottom - baseY) * 0.42),
          Math.max(1.8, (baseY - skyTop) * 0.42),
        );

        const waveOffset = prefersReducedMotion
          ? 0
          : Math.sin(animT * sw.waveFreq + sw.phase) * maxSafeAmp +
            Math.sin(animT * sw.bobFreq + sw.phase * 1.7) * (maxSafeAmp * 0.34);
        const screenY = baseY + waveOffset;

        // Exact analytical tangent velocity (vx, vy) locks each beak strictly to flight heading
        const vx = sw.dirX * sw.speedPx;
        const vy = prefersReducedMotion
          ? 0
          : Math.cos(animT * sw.waveFreq + sw.phase) *
              maxSafeAmp *
              sw.waveFreq +
            Math.cos(animT * sw.bobFreq + sw.phase * 1.7) *
              (maxSafeAmp * 0.34) *
              sw.bobFreq;

        const rotRad =
          sw.dirX === 1 ? Math.atan2(vy, vx) : Math.atan2(-vy, -vx);
        const wingFlex = prefersReducedMotion
          ? 1
          : 1 + Math.sin(animT * sw.flapFreq + sw.phase) * 0.055;

        atmosCtx.save();
        atmosCtx.globalAlpha = sw.alpha;
        atmosCtx.translate(screenX, screenY);
        atmosCtx.rotate(rotRad);
        atmosCtx.scale(sw.dirX, wingFlex);
        atmosCtx.drawImage(sprite, -swW * 0.5, -swH * 0.5, swW, swH);
        atmosCtx.restore();
      }

      // 4. ~12 subtle warm sunlit pollen motes drifting softly in the upper air
      const motes = assets.pollenMotes;
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        const wrapPad = 24;
        const wrapSpan = vw + wrapPad * 2;
        const rawX = m.xFrac * vw + animT * m.vx;
        const screenX = positiveMod(rawX + wrapPad, wrapSpan) - wrapPad;
        const screenY =
          m.yFrac * vh +
          (prefersReducedMotion
            ? 0
            : Math.sin(animT * m.bobFreq + m.phase) * m.bobAmp);

        const shimmer = prefersReducedMotion
          ? 0.85
          : 0.66 + 0.34 * Math.sin(animT * m.shimmerFreq + m.phase);
        const d = m.diameter;

        atmosCtx.globalAlpha = m.baseAlpha * shimmer;
        atmosCtx.drawImage(
          assets.pollenSprites[m.spriteIdx],
          screenX - d * 0.5,
          screenY - d * 0.5,
          d,
          d,
        );
      }

      atmosCtx.globalAlpha = 1;
      atmosHasPainted = true;
    };

    const isAtmosAllowed = () =>
      isInViewport &&
      sheetVisible &&
      !document.hidden &&
      (prefersReducedMotion || lastPIn > 0.0005);

    const stopAtmosLoop = () => {
      if (atmosRafId) {
        window.cancelAnimationFrame(atmosRafId);
        atmosRafId = 0;
      }
      lastAtmosMs = 0;
    };

    const atmosTick = (now: number) => {
      atmosRafId = 0;
      if (
        disposed ||
        !isInViewport ||
        !sheetVisible ||
        lastPIn <= 0.0005 ||
        document.hidden ||
        prefersReducedMotion ||
        !assets
      ) {
        lastAtmosMs = 0;
        return;
      }

      // Throttle slow sky mist/swallows/pollen to 60 Hz (minIntervalMs = 15.5ms)
      if (lastAtmosMs > 0) {
        const elapsedMs = now - lastAtmosMs;
        if (elapsedMs < ATMOS_MIN_INTERVAL_MS) {
          atmosRafId = window.requestAnimationFrame(atmosTick);
          return;
        }
        const dt = Math.min(0.05, elapsedMs * 0.001);
        lastAtmosMs = now;
        atmosElapsedSec += dt;
      } else {
        lastAtmosMs = now;
        atmosElapsedSec += 1 / 60;
      }

      renderAtmosphereFrame(atmosElapsedSec);
      atmosRafId = window.requestAnimationFrame(atmosTick);
    };

    const syncAtmosLoop = () => {
      if (disposed || !isAtmosAllowed()) {
        stopAtmosLoop();
        return;
      }
      if (!assets) {
        ensureAtmosphereAssets();
        return;
      }
      if (prefersReducedMotion) {
        stopAtmosLoop();
        renderAtmosphereFrame(atmosElapsedSec);
        return;
      }
      if (!atmosRafId) {
        if (!atmosHasPainted) {
          renderAtmosphereFrame(atmosElapsedSec);
        }
        lastAtmosMs = 0;
        atmosRafId = window.requestAnimationFrame(atmosTick);
      }
    };

    const ensureAtmosphereAssets = () => {
      if (disposed) return;
      cancelPendingAssetBake();

      if (!assets) {
        assets = getAtmosphereAssets();
      }
      if (!kozoTileApplied && paperTileRef.current && assets.kozoTileUrl) {
        paperTileRef.current.style.backgroundImage = `url("${assets.kozoTileUrl}")`;
        kozoTileApplied = true;
      }

      syncAtmosCanvasSize();

      // Paint initial sky frame once on approach so the sheet never flashes empty on first tilt
      if (!atmosHasPainted) {
        renderAtmosphereFrame(atmosElapsedSec);
      }
      syncAtmosLoop();
    };

    const scheduleAssetBake = () => {
      if (disposed || (assets && kozoTileApplied && atmosHasPainted) || idleBakeKind) {
        return;
      }
      if (typeof window.requestIdleCallback === "function") {
        idleBakeKind = "idle";
        idleBakeId = window.requestIdleCallback(
          () => {
            idleBakeKind = null;
            idleBakeId = 0;
            ensureAtmosphereAssets();
          },
          { timeout: 250 },
        );
      } else {
        idleBakeKind = "timeout";
        idleBakeId = window.setTimeout(() => {
          idleBakeKind = null;
          idleBakeId = 0;
          ensureAtmosphereAssets();
        }, 16);
      }
    };

    const setSheetState = (
      visible: boolean,
      transform: string,
      activeTilt: boolean,
    ) => {
      if (activeTilt !== lastSheetWillChange) {
        lastSheetWillChange = activeTilt;
        sheetEl.style.willChange = activeTilt ? "transform" : "";
      }
      if (visible !== lastSheetVisible) {
        lastSheetVisible = visible;
        sheetVisible = visible;
        sheetEl.style.visibility = visible ? "visible" : "hidden";
        sheetEl.style.pointerEvents = visible ? "auto" : "none";
        if (visible && (!assets || !kozoTileApplied || !atmosHasPainted)) {
          ensureAtmosphereAssets();
        } else {
          syncAtmosLoop();
        }
      }
      if (transform !== lastSheetTransform) {
        lastSheetTransform = transform;
        sheetEl.style.transform = transform;
      }
    };

    const clearDynamicStyles = () => {
      setTrackWillChange(false);
      trackEl.style.transform = "";
      for (let i = 0; i < featuredWorks.length; i++) {
        const plateEl = plateRefs.current[i];
        const imgLayerEl = imgLayerRefs.current[i];
        const captionEl = captionRefs.current[i];
        const whisperEl = whisperRefs.current[i];
        if (plateEl) plateEl.style.transform = "";
        if (imgLayerEl) imgLayerEl.style.transform = "";
        if (captionEl) captionEl.style.transform = "";
        if (whisperEl) {
          whisperEl.style.opacity = "1";
          whisperEl.style.transform = "";
        }
      }
    };

    const applyHorizontalFrame = (x: number, skew: number) => {
      if (!metrics.isDesktop || metrics.maxDx <= 0) {
        clearDynamicStyles();
        return;
      }

      trackEl.style.transform =
        x <= 0.01 ? "" : `translate3d(${(-x).toFixed(2)}px, 0, 0)`;

      const absSkew = Math.abs(skew);
      const isFlat = absSkew < 0.005;
      const skewNorm = absSkew / MAX_SKEW_DEG;
      const scaleY = 1 - skewNorm * MAX_SCALE_TENSION;
      const plateTransform = isFlat
        ? ""
        : `skewX(${skew.toFixed(3)}deg) scaleY(${scaleY.toFixed(4)})`;

      const imgLagPx = isFlat ? 0 : (-skew / MAX_SKEW_DEG) * MAX_IMAGE_LAG_PX;
      const imgBleedScale = 1 + skewNorm * MAX_IMAGE_BLEED_SCALE;
      const imgTransform = isFlat
        ? ""
        : `translate3d(${imgLagPx.toFixed(2)}px, 0, 0) scale(${imgBleedScale.toFixed(4)})`;

      const captionLagPx = isFlat ? 0 : -skew * CAPTION_LAG_FACTOR;
      const captionTransform = isFlat
        ? ""
        : `translate3d(${captionLagPx.toFixed(2)}px, 0, 0)`;

      const viewportCenter = metrics.vw * 0.5;
      const focusInner = metrics.vw * 0.24;
      const focusOuter = metrics.vw * 0.56;
      const focusRange = Math.max(1, focusOuter - focusInner);

      for (let i = 0; i < featuredWorks.length; i++) {
        const plateEl = plateRefs.current[i];
        if (plateEl && plateEl.style.transform !== plateTransform) {
          plateEl.style.transform = plateTransform;
        }

        const imgLayerEl = imgLayerRefs.current[i];
        if (imgLayerEl && imgLayerEl.style.transform !== imgTransform) {
          imgLayerEl.style.transform = imgTransform;
        }

        const captionEl = captionRefs.current[i];
        if (captionEl && captionEl.style.transform !== captionTransform) {
          captionEl.style.transform = captionTransform;
        }

        const whisperEl = whisperRefs.current[i];
        if (whisperEl) {
          if (prefersReducedMotion) {
            whisperEl.style.opacity = "1";
            whisperEl.style.transform = "";
          } else {
            const cardCenter = (metrics.cardCenters[i] ?? 0) - x;
            const dist = Math.abs(cardCenter - viewportCenter);
            const t = clamp(1 - (dist - focusInner) / focusRange, 0, 1);
            const focus = t * t * (3 - 2 * t);
            whisperEl.style.opacity = focus.toFixed(3);
            const liftY = (1 - focus) * 6;
            whisperEl.style.transform =
              liftY < 0.05 ? "" : `translate3d(0, ${liftY.toFixed(2)}px, 0)`;
          }
        }
      }
    };

    const applySheetTilt = (scrolledPastTop: number, pIn: number) => {
      const prevWasActive = lastPIn > 0.0005;
      lastPIn = pIn;

      if (prefersReducedMotion) {
        setSheetState(scrolledPastTop >= -2, "", false);
        return;
      }

      // 1:1 thelinestudio.com linear corner tilt: (15% X, 110% Y, +15deg) -> (0, 0, 0deg) over vh / 1.12
      // Keep will-change: transform ONLY during active tilt (0 < pIn < 1), cleared when hidden or flat
      if (pIn <= 0.0005) {
        setSheetState(false, "translate3d(15%, 110%, 0) rotate(15deg)", false);
      } else if (pIn >= 0.9995) {
        setSheetState(true, "", false);
      } else {
        const rem = 1 - pIn;
        const tx = 15 * rem;
        const ty = 110 * rem;
        const deg = 15 * rem;
        setSheetState(
          true,
          `translate3d(${tx.toFixed(3)}%, ${ty.toFixed(3)}%, 0) rotate(${deg.toFixed(3)}deg)`,
          true,
        );
      }

      if (prevWasActive !== (pIn > 0.0005)) {
        syncAtmosLoop();
      }
    };

    const scrollTick = (now: number) => {
      scrollRafId = 0;

      const rawDt = (now - lastScrollTime) / 1000;
      const dt = clamp(rawDt, 1 / 240, 0.033);
      lastScrollTime = now;

      const { scrolledPastTop, pIn, horizSpan, horizScroll } =
        getScrollKinematics();
      applySheetTilt(scrolledPastTop, pIn);

      if (!metrics.isDesktop || metrics.maxDx <= 0) {
        currentX = 0;
        targetX = 0;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        lastHorizScroll = horizScroll;
        clearDynamicStyles();
        return;
      }

      const deltaScroll = horizScroll - lastHorizScroll;
      lastHorizScroll = horizScroll;

      const pHoriz = horizScroll / horizSpan;
      targetX = pHoriz * metrics.maxDx;

      if (prefersReducedMotion) {
        setTrackWillChange(false);
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyHorizontalFrame(currentX, 0);
        return;
      }

      // While sheet is hidden above the section, snap cleanly to rest at 0% CPU
      if (pIn <= 0.0005) {
        setTrackWillChange(false);
        currentX = 0;
        targetX = 0;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyHorizontalFrame(0, 0);
        return;
      }

      // Exponential damped glide toward target horizontal offset
      const prevX = currentX;
      const glideAlpha = 1 - Math.exp(-GLIDE_LAMBDA * dt);
      currentX += (targetX - currentX) * glideAlpha;

      // Instantaneous horizontal scroll velocity smoothed for 60/120Hz cadence
      const instantVel = clamp(deltaScroll / dt, -9000, 9000);
      const velAlpha = 1 - Math.exp(-VEL_LAMBDA * dt);
      filteredVel += (instantVel - filteredVel) * velAlpha;

      // Couple with physical track glide momentum so wheel notches & flicks lean seamlessly
      const trackVel = (currentX - prevX) / dt;
      const kineticVel =
        Math.abs(filteredVel) >= Math.abs(trackVel) ? filteredVel : trackVel;

      // Target skew: skewX(clamp(-5.5deg, -vel * k, 5.5deg))
      const targetSkew = clamp(
        -kineticVel * SKEW_GAIN,
        -MAX_SKEW_DEG,
        MAX_SKEW_DEG,
      );

      // Silky near-critically damped spring integration
      const springAccel =
        SPRING_STIFFNESS * (targetSkew - skewDeg) -
        SPRING_DAMPING * skewVelocity;
      skewVelocity += springAccel * dt;
      skewDeg = clamp(skewDeg + skewVelocity * dt, -MAX_SKEW_DEG, MAX_SKEW_DEG);

      const settled =
        Math.abs(targetX - currentX) < 0.08 &&
        Math.abs(filteredVel) < 0.5 &&
        Math.abs(skewDeg) < 0.008 &&
        Math.abs(skewVelocity) < 0.02;

      if (settled) {
        setTrackWillChange(false);
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyHorizontalFrame(currentX, 0);
        return;
      }

      setTrackWillChange(true);
      applyHorizontalFrame(currentX, skewDeg);
      scrollRafId = window.requestAnimationFrame(scrollTick);
    };

    const wakeScrollLoop = () => {
      if (!isNearViewport) return;
      if (!scrollRafId) {
        lastScrollTime = performance.now() - 16.67;
        scrollRafId = window.requestAnimationFrame(scrollTick);
      }
    };

    const syncScrollStateFromCachedMetrics = () => {
      const { scrolledPastTop, pIn, horizSpan, horizScroll } =
        getScrollKinematics();
      applySheetTilt(scrolledPastTop, pIn);

      lastHorizScroll = horizScroll;
      targetX = (horizScroll / horizSpan) * metrics.maxDx;

      if (!hasInitialized || prefersReducedMotion || !metrics.isDesktop) {
        hasInitialized = true;
        setTrackWillChange(false);
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyHorizontalFrame(currentX, 0);
      } else {
        currentX = clamp(currentX, 0, metrics.maxDx);
        applyHorizontalFrame(currentX, skewDeg);
        if (Math.abs(targetX - currentX) >= 0.08 || Math.abs(skewDeg) >= 0.008) {
          wakeScrollLoop();
        } else {
          setTrackWillChange(false);
        }
      }
    };

    const measure = () => {
      metrics.isDesktop = window.innerWidth >= 768;
      metrics.vw = Math.max(1, window.innerWidth);
      metrics.vh = Math.max(1, window.innerHeight);

      if (assets) {
        syncAtmosCanvasSize();
      }

      syncSectionBoundsFromRect(sectionEl.getBoundingClientRect());
      metrics.maxDx = Math.max(0, trackEl.scrollWidth - viewportEl.clientWidth);
      metrics.cardCenters = cardRefs.current.map((card) =>
        card ? card.offsetLeft + card.offsetWidth * 0.5 : 0,
      );

      // Initialize proximity gate accurately on mount/resize without waiting for first IO callback
      const scrollY = window.scrollY;
      isNearViewport =
        scrollY + metrics.vh + 280 >= metrics.sectionTop &&
        scrollY - 280 <= metrics.sectionTop + metrics.sectionHeight;

      syncScrollStateFromCachedMetrics();

      if (assets && isAtmosAllowed()) {
        renderAtmosphereFrame(atmosElapsedSec);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopAtmosLoop();
      } else {
        syncAtmosLoop();
      }
    };

    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      measure();
      syncAtmosLoop();
    };

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(sectionEl);
    ro.observe(trackEl);

    // Defer kozo paper & sky sprite baking until user approaches within 1000px of Projects
    const preloadObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        syncSectionBoundsFromRect(entry.boundingClientRect);
        if (entry.isIntersecting) {
          scheduleAssetBake();
        }
      },
      { rootMargin: "1000px 0px" },
    );
    preloadObserver.observe(sectionEl);

    const nearObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        syncSectionBoundsFromRect(entry.boundingClientRect);
        const intersecting = Boolean(entry.isIntersecting);
        const wasNear = isNearViewport;
        isNearViewport = intersecting;
        if (intersecting) {
          if (!assets || !kozoTileApplied || !atmosHasPainted) {
            ensureAtmosphereAssets();
          }
          syncScrollStateFromCachedMetrics();
        } else if (wasNear) {
          if (scrollRafId) {
            window.cancelAnimationFrame(scrollRafId);
            scrollRafId = 0;
          }
          // Commit exact clamped boundary frame cleanly when leaving viewport
          const { scrolledPastTop, pIn, horizSpan, horizScroll } =
            getScrollKinematics();
          applySheetTilt(scrolledPastTop, pIn);
          lastHorizScroll = horizScroll;
          targetX = (horizScroll / horizSpan) * metrics.maxDx;
          currentX = targetX;
          filteredVel = 0;
          skewDeg = 0;
          skewVelocity = 0;
          setTrackWillChange(false);
          applyHorizontalFrame(currentX, 0);
        }
      },
      { rootMargin: "280px 0px" },
    );
    nearObserver.observe(sectionEl);

    const viewObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        syncSectionBoundsFromRect(entry.boundingClientRect);
        isInViewport = Boolean(entry.isIntersecting);
        syncAtmosLoop();
      },
      { threshold: 0 },
    );
    viewObserver.observe(sectionEl);

    window.addEventListener("scroll", wakeScrollLoop, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      disposed = true;
      cancelPendingAssetBake();
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      stopAtmosLoop();
      ro.disconnect();
      preloadObserver.disconnect();
      nearObserver.disconnect();
      viewObserver.disconnect();
      window.removeEventListener("scroll", wakeScrollLoop);
      window.removeEventListener("resize", measure);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label="Projects"
      className="pointer-events-none relative min-h-[210vh] w-full bg-transparent text-[#13202E] md:min-h-[480vh]"
    >
      <div
        ref={viewportRef}
        className="pointer-events-none sticky top-0 h-dvh w-full overflow-hidden [isolation:isolate]"
      >
        {/* 1:1 thelinestudio.com +15deg slanted Dawn Sky -> Kozo Washi paper sheet rising OVER the pinned Koi Pond */}
        <div
          ref={sheetRef}
          className="relative flex h-full w-full origin-top-left flex-col justify-center"
          style={{
            transform: "translate3d(15%, 110%, 0) rotate(15deg)",
            visibility: "hidden",
            pointerEvents: "none",
          }}
        >
          {/* Crisp rectangular B6 Dawn Sky -> Warm Kozo Washi surface (100dvh gradient ends at #F7F4EC for ZERO seam below) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 -bottom-[32vh] z-0 w-[116vw] border-l border-t border-black/[0.08] shadow-[0_-18px_48px_rgba(0,0,0,0.28)]"
            style={{
              backgroundColor: "#F7F4EC",
              backgroundImage:
                "radial-gradient(66% 36% at 18% 4%, rgba(255, 255, 255, 0.56) 0%, rgba(235, 242, 247, 0) 74%), linear-gradient(180deg, #EBF2F7 0%, #F3F6F6 48%, #F7F4EC 100%)",
              backgroundSize: "100% 100dvh, 100% 100dvh",
              backgroundRepeat: "no-repeat, no-repeat",
              backgroundPosition: "0 0, 0 0",
            }}
          >
            {/* Subtle lazily pre-baked seamless 256x256 handmade *kōzo* mulberry paper fiber texture (0ms/frame) */}
            <div
              ref={paperTileRef}
              className="absolute inset-0 opacity-[0.82]"
              style={{
                backgroundRepeat: "repeat",
                backgroundSize: `${KOZO_TILE_SIZE}px ${KOZO_TILE_SIZE}px`,
              }}
            />
          </div>

          {/* B6 Upper Sky Atmosphere Canvas: 4 suyari-gasumi mist bands, 3 Prussian-indigo swallows, 12 pollen motes */}
          <canvas
            ref={atmosCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] block h-full w-full"
          />

          {/* H2 Kinetic Velocity-Skew Staggered Horizontal Runway */}
          <div className="relative z-[2] flex h-full w-full flex-col justify-center py-14 md:py-0">
            {/* Radical minimal top-left upright Harvey serif title */}
            <div className="pointer-events-none relative z-20 mb-8 px-[clamp(1.5rem,6.5vw,6.5rem)] md:absolute md:inset-x-0 md:top-[clamp(2.5rem,5.8vh,3.75rem)] md:mb-0">
              <h2
                className="text-[clamp(2rem,3.15vw,2.85rem)] leading-[0.95] tracking-[-0.025em] text-[#13202E]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Projects
              </h2>
            </div>

            {/* Horizontal Editorial Track (native touch swipe on < 768px, kinetic velocity-skew runway on desktop) */}
            <div className="relative z-10 w-full overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:overflow-visible md:pt-[52px] md:snap-none">
              <div
                ref={trackRef}
                className="relative flex w-max items-center gap-[7vw] px-[clamp(1.5rem,6.5vw,6.5rem)]"
              >
                {featuredWorks.map((project, index) => {
                  const isElevated = index % 2 === 0;
                  return (
                    <a
                      key={project.name}
                      ref={(el) => {
                        cardRefs.current[index] = el;
                      }}
                      href={project.href ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`group block w-[84vw] shrink-0 snap-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[#13202E] md:w-[min(62vw,880px,calc((100dvh-250px)*1.6))] ${
                        isElevated
                          ? "md:-translate-y-[26px]"
                          : "md:translate-y-[26px]"
                      }`}
                    >
                      {/* Velocity-skewed 16:10 architectural artwork plate */}
                      <div
                        ref={(el) => {
                          plateRefs.current[index] = el;
                        }}
                        className="relative aspect-[16/10] w-full overflow-hidden rounded-[3px] bg-[#EFECE3] ring-1 ring-[#13202E]/[0.10] shadow-[0_22px_50px_-26px_rgba(16,28,42,0.18),0_4px_14px_-4px_rgba(16,28,42,0.07)] transition-shadow duration-500 ease-out group-hover:ring-[#13202E]/[0.20] group-hover:shadow-[0_32px_68px_-24px_rgba(16,28,42,0.24),0_8px_22px_-6px_rgba(16,28,42,0.10)]"
                      >
                        <div
                          ref={(el) => {
                            imgLayerRefs.current[index] = el;
                          }}
                          className="relative h-full w-full"
                        >
                          {project.image && (
                            <Image
                              src={project.image}
                              alt={project.name}
                              fill
                              quality={90}
                              priority={false}
                              loading="lazy"
                              sizes="(max-width: 767px) 84vw, 880px"
                              draggable={false}
                              className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                              style={{
                                objectPosition:
                                  project.objectPosition ?? "center",
                              }}
                            />
                          )}
                        </div>
                      </div>

                      {/* Minimal Editorial Caption: Upright Serif + Subtle Arrow + Whisper 1-Line Description */}
                      <div
                        ref={(el) => {
                          captionRefs.current[index] = el;
                        }}
                        className="mt-[18px]"
                      >
                        <div className="flex items-baseline gap-2.5">
                          <h3
                            className="text-[clamp(1.55rem,2.1vw,2rem)] leading-[1.06] tracking-[-0.02em] text-[#13202E] transition-transform duration-300 ease-out group-hover:translate-x-0.5"
                            style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
                          >
                            {project.name}
                          </h3>
                          <span
                            aria-hidden="true"
                            className="inline-block text-[16px] leading-none text-[#13202E]/45 transition-all duration-300 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#13202E]"
                          >
                            ↗
                          </span>
                        </div>
                        <p
                          ref={(el) => {
                            whisperRefs.current[index] = el;
                          }}
                          className="mt-1.5 truncate text-[13.5px] leading-snug tracking-[0.005em] text-[#4B5560]"
                          style={{ fontFamily: FONT_SANS }}
                        >
                          {project.line}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
