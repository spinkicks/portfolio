"use client";

import { useEffect, useRef } from "react";
import {
  featuredWorks,
  identity,
  protoAwards,
  protoExperiences,
} from "../../studio/studioData";

/* ============================================================================
   TYPOGRAPHY & SHIN-HANGA KŌZO PALETTE TOKENS
   Harmonized directly with David's Fukibokashi Cloud Canyon Footer
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

/* ============================================================================
   DETERMINISTIC PRNG & PROCEDURAL WASHI / WOODBLOCK SPRITE BAKERS
   All offscreen textures are pre-baked ONCE on mount for locked 120 FPS.
   ============================================================================ */

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

  const rand = createSeededRandom(0x6b6f7a6f);
  ctx.clearRect(0, 0, size, size);

  // 1. Soft organic handmade paper pulp density mottling (wrapped across tile)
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
      // Silky bright pale mulberry strand catching oblique daylight
      ctx.strokeStyle = `rgba(255, 253, 248, ${(0.34 + rand() * 0.28).toFixed(3)})`;
    } else if (tone < 0.84) {
      // Soft warm ecru-linen fiber
      ctx.strokeStyle = `rgba(166, 149, 120, ${(0.065 + rand() * 0.065).toFixed(3)})`;
    } else {
      // Occasional delicate inner-bark fiber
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
   SUYARI-GASUMI WOODBLOCK MIST RIBBON SPRITES
   Pre-baked 2x offscreen canvases with layered warm cream -> pale cerulean-slate
   fills and ultra-delicate Prussian-slate woodblock hairline contours.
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
  /** Document Y position as fraction of total section height (0..1) */
  docYFrac: number;
  /** Initial X position as fraction of viewport width */
  startXFrac: number;
  /** Scale multiplier */
  scale: number;
  /** Horizontal glide velocity in CSS px/sec (imperceptibly slow) */
  vx: number;
  /** Subtle vertical scroll parallax factor */
  parallax: number;
  /** Base opacity */
  alpha: number;
  /** Mirror horizontally */
  flipX: boolean;
}

interface RibbonGeometry {
  logicalW: number;
  logicalH: number;
  /** Main closed woodblock mist ribbon silhouette in logical coordinates */
  outlinePath: string;
  /** Delicate internal atmospheric crease / mist vein */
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
    veinPath:
      "M 56 39 C 172 41, 304 43, 422 45",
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
    return { canvas, logicalW: geom.logicalW + pad * 2, logicalH: geom.logicalH + pad * 2 };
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
    fillGrad.addColorStop(0.8, "rgba(211, 224, 231, 0.78)");
    fillGrad.addColorStop(1.0, "rgba(176, 199, 213, 0.62)");
  } else {
    fillGrad.addColorStop(0.0, "rgba(251, 248, 239, 0.90)");
    fillGrad.addColorStop(0.45, "rgba(234, 238, 233, 0.84)");
    fillGrad.addColorStop(0.78, "rgba(189, 210, 223, 0.78)");
    fillGrad.addColorStop(1.0, "rgba(142, 174, 196, 0.64)");
  }

  ctx.fillStyle = fillGrad;
  ctx.fill(outline);
  ctx.restore();

  // Ultra-delicate hairline woodblock contour in muted Prussian-slate ink
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle =
    palette === "warm"
      ? "rgba(32, 58, 82, 0.21)"
      : "rgba(24, 50, 76, 0.27)";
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
      ? "rgba(110, 140, 160, 0.25)"
      : "rgba(74, 110, 138, 0.30)";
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
 * 10 calm, deliberately composed *suyari-gasumi* ribbons across outer margins,
 * inter-section breathing seams, and the lower Prussian-indigo horizon.
 */
const RIBBON_INSTANCES: readonly RibbonInstance[] = [
  // Projects outer margins (visible at scrollY = 0)
  {
    variant: "longStepped",
    palette: "warm",
    docYFrac: 0.042,
    startXFrac: -0.24,
    scale: 0.92,
    vx: 3.6,
    parallax: 0.1,
    alpha: 0.88,
    flipX: false,
  },
  {
    variant: "doubleTier",
    palette: "warm",
    docYFrac: 0.105,
    startXFrac: 0.79,
    scale: 0.88,
    vx: -3.2,
    parallax: 0.13,
    alpha: 0.9,
    flipX: false,
  },
  {
    variant: "slenderSpear",
    palette: "warm",
    docYFrac: 0.268,
    startXFrac: -0.29,
    scale: 0.88,
    vx: 2.9,
    parallax: 0.09,
    alpha: 0.84,
    flipX: true,
  },
  // Projects <-> Experience seam (glides cleanly below Subwoofer Central caption at scrollY = 0)
  {
    variant: "slenderSpear",
    palette: "warm",
    docYFrac: 0.402,
    startXFrac: 0.58,
    scale: 0.96,
    vx: -4.1,
    parallax: 0.14,
    alpha: 0.9,
    flipX: false,
  },
  // Experience outer margins (visible upper half of scrollY = 920)
  {
    variant: "longStepped",
    palette: "warm",
    docYFrac: 0.482,
    startXFrac: -0.24,
    scale: 0.9,
    vx: 3.4,
    parallax: 0.12,
    alpha: 0.84,
    flipX: false,
  },
  {
    variant: "doubleTier",
    palette: "cool",
    docYFrac: 0.556,
    startXFrac: 0.79,
    scale: 0.9,
    vx: -3.7,
    parallax: 0.15,
    alpha: 0.88,
    flipX: false,
  },
  // Experience <-> Recognition seam (clean misty corridor at scrollY = 920)
  {
    variant: "slenderSpear",
    palette: "cool",
    docYFrac: 0.618,
    startXFrac: -0.04,
    scale: 1.02,
    vx: 4.3,
    parallax: 0.15,
    alpha: 0.92,
    flipX: false,
  },
  // Recognition lower outer margins over pale Prussian-indigo preview wash (scrollY = 920)
  {
    variant: "doubleTier",
    palette: "cool",
    docYFrac: 0.728,
    startXFrac: 0.75,
    scale: 0.96,
    vx: -4.4,
    parallax: 0.17,
    alpha: 0.92,
    flipX: false,
  },
  {
    variant: "horizonVeil",
    palette: "cool",
    docYFrac: 0.815,
    startXFrac: -0.14,
    scale: 0.96,
    vx: 3.8,
    parallax: 0.14,
    alpha: 0.94,
    flipX: false,
  },
  // Deep bottom horizon veil foreshadowing the Fukibokashi Cloud Canyon Footer
  {
    variant: "horizonVeil",
    palette: "cool",
    docYFrac: 0.932,
    startXFrac: 0.44,
    scale: 1.05,
    vx: -4.0,
    parallax: 0.11,
    alpha: 0.95,
    flipX: true,
  },
];

/* ============================================================================
   SUNLIT GOLDEN POLLEN MOTES (22 SPARSE MOTES) & 2 TINY DISTANT INK SWALLOWS
   ============================================================================ */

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

function createPollenMotes(): PollenMote[] {
  const rand = createSeededRandom(0x504f4c4c);
  const count = 22;
  const motes: PollenMote[] = [];

  for (let i = 0; i < count; i++) {
    // Stratify vertically so every viewport band enjoys sparse balanced motes
    const stratum = (i + 0.25 + rand() * 0.5) / count;
    // Gently favor outer sunlit margins while letting a few drift across open seams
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
      docYFrac: 0.03 + stratum * 0.92,
      diameter: 7.5 + rand() * 8.0,
      vx: (rand() > 0.35 ? 1 : -1) * (2.4 + rand() * 4.4),
      bobAmp: 5 + rand() * 11,
      bobFreq: 0.24 + rand() * 0.32,
      shimmerFreq: 0.52 + rand() * 0.68,
      phase: rand() * Math.PI * 2,
      parallax: 0.14 + rand() * 0.24,
      baseAlpha: 0.58 + rand() * 0.32,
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
    grad.addColorStop(0.0, "rgba(198, 138, 34, 0.98)");
    grad.addColorStop(0.26, "rgba(222, 168, 62, 0.78)");
    grad.addColorStop(0.56, "rgba(238, 198, 102, 0.30)");
    grad.addColorStop(1.0, "rgba(238, 198, 102, 0)");
  } else {
    grad.addColorStop(0.0, "rgba(182, 128, 38, 0.95)");
    grad.addColorStop(0.28, "rgba(216, 166, 70, 0.72)");
    grad.addColorStop(0.58, "rgba(235, 198, 114, 0.26)");
    grad.addColorStop(1.0, "rgba(235, 198, 114, 0)");
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

interface DistantSwallowSpec {
  /** Facing direction: -1 glides left-upward, +1 glides right-upward */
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
  pitchDeg: number;
}

const DISTANT_SWALLOWS: readonly DistantSwallowSpec[] = [
  // Swallow 1: quiet upper-right margin in Projects band (visible at scrollY = 0)
  {
    dirX: -1,
    startXFrac: 0.885,
    docYFrac: 0.088,
    widthPx: 34,
    speedPx: 13.5,
    bobAmp: 3.6,
    bobFreq: 0.95,
    phase: 0.4,
    parallax: 0.18,
    alpha: 0.68,
    pitchDeg: 9,
  },
  // Swallow 2: quiet lower-left margin in Recognition / Fukibokashi wash (visible at scrollY = 920)
  {
    dirX: 1,
    startXFrac: 0.095,
    docYFrac: 0.665,
    widthPx: 30,
    speedPx: 11.8,
    bobAmp: 3.1,
    bobFreq: 1.08,
    phase: 2.3,
    parallax: 0.2,
    alpha: 0.74,
    pitchDeg: -10,
  },
];

/**
 * Pre-bakes a delicate Japanese woodblock *tsubame* (barn swallow) silhouette
 * facing RIGHT in distant Prussian-indigo sumi ink, echoing FukibokashiVectors.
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

  // Far upper wing (swept sickle profile)
  const farWing = new Path2D(
    "M 8 -5 C -3 -20, -22 -34, -44 -40 C -34 -24, -22 -12, -11 -3 C -18 -5, -24 -9, -26 -13 C -18 -3, -9 2, 2 4 Z",
  );
  ctx.fillStyle = "#1E3A56";
  ctx.fill(farWing);

  // Tapered body + classic forked swallow tail + tiny beak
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

function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/* ============================================================================
   MAIN COMPONENT: Linked Natural Background Prototype B6
   ============================================================================ */

export default function BgP6MistPetals() {
  const rootRef = useRef<HTMLElement | null>(null);
  const paperTileRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const rootEl = rootRef.current;
    const canvas = canvasRef.current;
    if (!rootEl || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    // Bake seamless *kōzo* mulberry paper tile once -> CSS background (0ms/frame)
    if (paperTileRef.current) {
      const tileUrl = createKozoPaperTileDataUrl();
      if (tileUrl) {
        paperTileRef.current.style.backgroundImage = `url("${tileUrl}")`;
      }
    }

    // Pre-bake 2x woodblock *suyari-gasumi* ribbon sprites once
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
    let inView = true;
    let rafId = 0;
    let oneShotRafId = 0;
    let lastFrameMs = 0;
    let elapsedSec = 0;

    // Cached layout metrics (measured only on mount + ResizeObserver -> 0 DOM reads in RAF)
    const metrics = {
      vw: 1440,
      vh: 900,
      dpr: 1,
      sectionTop: 0,
      sectionHeight: 2160,
    };

    const measure = () => {
      const rect = rootEl.getBoundingClientRect();
      metrics.vw = Math.max(1, window.innerWidth);
      metrics.vh = Math.max(1, window.innerHeight);
      metrics.dpr = Math.min(window.devicePixelRatio || 1, 2);
      metrics.sectionTop = rect.top + window.scrollY;
      metrics.sectionHeight = Math.max(metrics.vh * 2.4, rootEl.offsetHeight);

      const targetW = Math.round(metrics.vw * metrics.dpr);
      const targetH = Math.round(metrics.vh * metrics.dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    const renderFrame = (timeSec: number) => {
      const { vw, vh, dpr, sectionTop, sectionHeight } = metrics;
      const localScroll = Math.max(
        0,
        Math.min(sectionHeight - vh, window.scrollY - sectionTop),
      );
      const scrollNorm = localScroll / Math.max(1, sectionHeight - vh);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);

      // 1. Subtle scroll-reactive pale Prussian-indigo *fukibokashi* horizon breath
      // Enhances the static document wash gently as the viewer nears Recognition
      if (scrollNorm > 0.34) {
        const strength = Math.min(1, (scrollNorm - 0.34) / 0.66);
        const eased = strength * strength * (3 - 2 * strength);
        const breath = reducedMotion
          ? 0
          : Math.sin(timeSec * 0.28) * 0.015;
        const gradTop = vh * (0.42 - eased * 0.16);
        const atmosGrad = ctx.createLinearGradient(0, gradTop, 0, vh);
        atmosGrad.addColorStop(0, "rgba(155, 185, 204, 0)");
        atmosGrad.addColorStop(
          0.55,
          `rgba(148, 180, 200, ${(eased * (0.11 + breath)).toFixed(4)})`,
        );
        atmosGrad.addColorStop(
          1,
          `rgba(72, 118, 152, ${(eased * (0.21 + breath)).toFixed(4)})`,
        );
        ctx.fillStyle = atmosGrad;
        ctx.fillRect(0, gradTop, vw, vh - gradTop);
      }

      // 2. Elongated translucent *suyari-gasumi* horizontal mist ribbons
      const viewportScale = Math.min(1.08, Math.max(0.68, vw / 1440));
      for (let i = 0; i < RIBBON_INSTANCES.length; i++) {
        const rib = RIBBON_INSTANCES[i];
        const sprite = ribbonSprites[`${rib.variant}:${rib.palette}`];
        const drawW = sprite.logicalW * rib.scale * viewportScale;
        const drawH = sprite.logicalH * rib.scale * viewportScale;

        // Document-anchored Y with gentle parallax offset
        const baseDocY = rib.docYFrac * sectionHeight;
        const screenY =
          baseDocY - localScroll * (1 - rib.parallax) - drawH * 0.5;
        if (screenY + drawH < -40 || screenY > vh + 40) continue;

        // Imperceptibly slow continuous horizontal glide with seamless wrap
        const wrapMargin = 140;
        const wrapSpan = vw + drawW + wrapMargin * 2;
        const startX = rib.startXFrac * vw;
        const rawX = startX + (reducedMotion ? 0 : timeSec * rib.vx);
        const screenX =
          positiveMod(rawX + drawW + wrapMargin, wrapSpan) -
          drawW -
          wrapMargin;

        ctx.save();
        ctx.globalAlpha = rib.alpha;
        if (rib.flipX) {
          ctx.translate(screenX + drawW, screenY);
          ctx.scale(-1, 1);
          ctx.drawImage(sprite.canvas, 0, 0, drawW, drawH);
        } else {
          ctx.drawImage(sprite.canvas, screenX, screenY, drawW, drawH);
        }
        ctx.restore();
      }

      // 3. 2 Tiny Distant Ink Swallows (*tsubame*) soaring gently along their beaks
      for (let i = 0; i < DISTANT_SWALLOWS.length; i++) {
        const sw = DISTANT_SWALLOWS[i];
        const swW = sw.widthPx * viewportScale;
        const swH = swW * (swallowSprite.height / swallowSprite.width);

        const baseDocY = sw.docYFrac * sectionHeight;
        const glideT = reducedMotion ? 0 : timeSec;
        const wrapSpan = vw + 220;
        const rawX = sw.startXFrac * vw + sw.dirX * glideT * sw.speedPx;
        const screenX = positiveMod(rawX + 110, wrapSpan) - 110;

        // Gentle thermal soar wave + subtle vertical wing-glide oscillation
        const thermalWave = reducedMotion
          ? 0
          : -Math.sin(glideT * 0.14 + sw.phase) * 14 +
            Math.sin(glideT * sw.bobFreq + sw.phase) * sw.bobAmp;
        const screenY =
          baseDocY - localScroll * (1 - sw.parallax) + thermalWave;

        if (screenY + swH < -30 || screenY - swH > vh + 30) continue;

        const wingFlex = reducedMotion
          ? 1
          : 1 + Math.sin(glideT * 2.1 + sw.phase) * 0.055;
        const pitchRad =
          ((sw.pitchDeg +
            (reducedMotion
              ? 0
              : Math.cos(glideT * sw.bobFreq + sw.phase) * 2.2)) *
            Math.PI) /
          180;

        ctx.save();
        ctx.globalAlpha = sw.alpha;
        ctx.translate(screenX, screenY);
        ctx.rotate(pitchRad);
        ctx.scale(sw.dirX, wingFlex);
        ctx.drawImage(swallowSprite, -swW * 0.5, -swH * 0.5, swW, swH);
        ctx.restore();
      }

      // 4. ~22 Sparse sunlit golden pollen motes with vertical scroll parallax
      for (let i = 0; i < pollenMotes.length; i++) {
        const m = pollenMotes[i];
        const baseDocY = m.docYFrac * sectionHeight;
        const driftT = reducedMotion ? 0 : timeSec;
        const bobY = Math.sin(driftT * m.bobFreq + m.phase) * m.bobAmp;
        const screenY = baseDocY - localScroll * (1 - m.parallax) + bobY;

        if (screenY < -24 || screenY > vh + 24) continue;

        const wrapSpan = vw + 48;
        const rawX = m.xFrac * vw + driftT * m.vx;
        const screenX = positiveMod(rawX + 24, wrapSpan) - 24;

        const shimmer = reducedMotion
          ? 0.88
          : 0.68 + 0.32 * Math.sin(driftT * m.shimmerFreq + m.phase);
        const alpha = m.baseAlpha * shimmer;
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
      if (!inView || document.hidden || reducedMotion) {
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
      if (!inView || document.hidden) return;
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
      if (!inView || rafId || oneShotRafId) return;
      oneShotRafId = window.requestAnimationFrame(() => {
        oneShotRafId = 0;
        renderFrame(elapsedSec);
      });
    };

    const onScroll = () => {
      // Live RAF already reads window.scrollY every frame; reduced-motion repaints on scroll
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
      if (document.hidden) {
        stopLoop();
      } else if (inView) {
        startLoop();
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        stopLoop();
        renderFrame(elapsedSec);
      } else if (inView && !document.hidden) {
        startLoop();
      }
    };

    measure();
    renderFrame(0);
    startLoop();

    const ro = new ResizeObserver(() => {
      measure();
      if (reducedMotion) renderFrame(elapsedSec);
    });
    ro.observe(rootEl);

    const io = new IntersectionObserver(
      (entries) => {
        const nextInView = Boolean(entries[0]?.isIntersecting);
        inView = nextInView;
        if (nextInView && !document.hidden) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0 },
    );
    io.observe(rootEl);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      stopLoop();
      if (oneShotRafId) window.cancelAnimationFrame(oneShotRafId);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  return (
    <section
      ref={rootRef}
      aria-label="B6 — Kōzo Washi, Suyari-Gasumi Mist & Golden Pollen Linked Background Showcase"
      className="relative min-h-[240vh] w-full bg-[#F7F4EC] text-[#142232] selection:bg-[#1C3854] selection:text-[#FAF7EE]"
    >
      {/* ====================================================================
          LINKED BACKGROUND SYSTEM (pointer-events-none)
          Layer A: Warm handmade *kōzo* mulberry paper + fibers
          Layer B: Subtle pale Prussian-indigo *fukibokashi* atmospheric wash
          Layer C: Sticky 120 FPS Canvas2D (suyari-gasumi ribbons, 22 pollen
                   motes, 2 distant ink swallows)
         ==================================================================== */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-x-clip"
      >
        {/* Warm sunlit paper daylight variation */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(64% 34% at 80% 7%, rgba(255, 253, 246, 0.78) 0%, rgba(255, 253, 246, 0) 100%), radial-gradient(54% 30% at 16% 36%, rgba(240, 232, 214, 0.44) 0%, rgba(240, 232, 214, 0) 100%)",
          }}
        />

        {/* Seamless pre-baked *kōzo* mulberry paper fiber texture */}
        <div
          ref={paperTileRef}
          className="absolute inset-0 opacity-95"
          style={{
            backgroundRepeat: "repeat",
            backgroundSize: "384px 384px",
          }}
        />

        {/* Pale Prussian-indigo *fukibokashi* atmospheric wash emerging softly near Recognition */}
        <div
          className="absolute inset-0"
          style={{
            background: [
              "radial-gradient(58% 36% at 10% 95%, rgba(36, 78, 114, 0.24) 0%, rgba(36, 78, 114, 0) 74%)",
              "radial-gradient(60% 38% at 90% 93%, rgba(30, 70, 108, 0.26) 0%, rgba(30, 70, 108, 0) 76%)",
              "linear-gradient(180deg, rgba(247, 244, 236, 0) 0%, rgba(247, 244, 236, 0) 52%, rgba(212, 225, 231, 0.26) 62%, rgba(176, 201, 216, 0.44) 72%, rgba(132, 168, 192, 0.54) 83%, rgba(82, 126, 158, 0.62) 93%, rgba(44, 86, 122, 0.70) 100%)",
            ].join(", "),
          }}
        />

        {/* Whisper-faint hand-rubbed *baren* horizontal woodblock striations in lower bokashi wash */}
        <div
          className="absolute inset-x-0 bottom-0 h-[42%]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(180deg, rgba(28, 58, 86, 0.022) 0px, rgba(28, 58, 86, 0.022) 1px, transparent 1px, transparent 5px)",
            maskImage:
              "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,0.9) 100%)",
            WebkitMaskImage:
              "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,0.9) 100%)",
          }}
        />

        {/* Sticky viewport-pinned single Canvas2D atmospheric layer (0% CPU offscreen) */}
        <div className="sticky top-0 h-dvh w-full overflow-hidden">
          <canvas
            ref={canvasRef}
            className="block h-full w-full"
          />
        </div>
      </div>

      {/* ====================================================================
          FOREGROUND 3-BAND EDITORIAL SHOWCASE
          Clean gallery layout floating over the continuous *kōzo* washi paper
         ==================================================================== */}
      <div className="relative z-10 mx-auto flex min-h-[240vh] w-full max-w-[1040px] flex-col justify-between px-6 sm:px-10">
        <div>
          {/* ----------------------------------------------------------------
              BAND 01: PROJECTS
             ---------------------------------------------------------------- */}
          <section
            aria-label="Projects"
            className="pt-12 pb-14 sm:pt-14 sm:pb-16"
          >
            <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-[#182E46]/12 pb-4">
              <div>
                <p
                  className="text-[10.5px] tracking-[0.22em] text-[#5B6876] uppercase"
                  style={{ fontFamily: FONT_MONO }}
                >
                  01 · Selected Works
                </p>
                <h2
                  className="mt-1.5 text-[clamp(2.2rem,4vw,3.35rem)] leading-[0.96] tracking-[-0.024em] text-[#132233]"
                  style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
                >
                  Projects
                </h2>
              </div>
              <p
                className="text-[11px] tracking-[0.18em] text-[#5B6876] uppercase tabular-nums"
                style={{ fontFamily: FONT_MONO }}
              >
                04 Plates · 2026
              </p>
            </header>

            <div className="grid grid-cols-1 gap-x-9 gap-y-7 md:grid-cols-2">
              {featuredWorks.map((project, idx) => (
                <a
                  key={project.name}
                  href={project.href}
                  target="_blank"
                  rel="noreferrer"
                  className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#18324C]"
                >
                  <div className="relative aspect-[19/10] w-full overflow-hidden rounded-[3px] border border-[#182E46]/14 bg-[#EFECE2]/80 shadow-[0_6px_22px_rgba(18,34,51,0.05)] transition-[border-color,box-shadow] duration-500 group-hover:border-[#182E46]/32 group-hover:shadow-[0_14px_34px_rgba(18,34,51,0.10)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={project.image}
                      alt={project.name}
                      draggable={false}
                      loading={idx < 2 ? "eager" : "lazy"}
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.025]"
                      style={{
                        objectPosition: project.objectPosition ?? "center",
                      }}
                    />
                  </div>

                  <div className="mt-3 flex items-baseline justify-between gap-3">
                    <h3
                      className="text-[21px] leading-[1.1] tracking-[-0.014em] text-[#132233] transition-colors group-hover:text-[#1D4266]"
                      style={{ fontFamily: FONT_SERIF, fontWeight: 600 }}
                    >
                      {project.name}
                    </h3>
                    <span
                      className="shrink-0 text-[10.5px] tracking-[0.1em] text-[#5A6877] uppercase tabular-nums"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      {project.discipline}
                    </span>
                  </div>
                  <p
                    className="mt-1 text-[12.5px] leading-relaxed text-[#485564]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {project.line}
                  </p>
                </a>
              ))}
            </div>
          </section>

          {/* ----------------------------------------------------------------
              BAND 02: EXPERIENCE
             ---------------------------------------------------------------- */}
          <section
            aria-label="Experience"
            className="pt-10 pb-14 sm:pt-12 sm:pb-16"
          >
            <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#182E46]/12 pb-4">
              <div>
                <p
                  className="text-[10.5px] tracking-[0.22em] text-[#5B6876] uppercase"
                  style={{ fontFamily: FONT_MONO }}
                >
                  02 · Practice &amp; Research
                </p>
                <h2
                  className="mt-1.5 text-[clamp(2.2rem,4vw,3.35rem)] leading-[0.96] tracking-[-0.024em] text-[#132233]"
                  style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
                >
                  Experience
                </h2>
              </div>
              <p
                className="text-[11px] tracking-[0.18em] text-[#5B6876] uppercase tabular-nums"
                style={{ fontFamily: FONT_MONO }}
              >
                2022 — Present
              </p>
            </header>

            <div className="divide-y divide-[#182E46]/11 border-b border-[#182E46]/11">
              {protoExperiences.map((exp) => {
                const rowContent = (
                  <div className="grid grid-cols-1 items-baseline gap-x-6 gap-y-1 py-3.5 transition-colors duration-300 group-hover:bg-[#FAF8F1]/55 md:grid-cols-12 md:px-2">
                    <div className="md:col-span-4">
                      <span
                        className="text-[20px] leading-tight tracking-[-0.012em] text-[#132233]"
                        style={{ fontFamily: FONT_SERIF, fontWeight: 600 }}
                      >
                        {exp.company}
                      </span>
                      <span
                        className="ml-2.5 text-[12.5px] text-[#4C5B6B]"
                        style={{ fontFamily: FONT_SANS }}
                      >
                        {exp.role}
                      </span>
                    </div>

                    <p
                      className="text-[13px] leading-snug text-[#394858] md:col-span-6"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {exp.line}
                    </p>

                    <div className="flex items-center justify-start gap-2 md:col-span-2 md:justify-end">
                      <span
                        className="text-[11px] tracking-[0.06em] text-[#566677] tabular-nums"
                        style={{ fontFamily: FONT_MONO }}
                      >
                        {exp.period}
                      </span>
                      {exp.href && (
                        <span
                          aria-hidden="true"
                          className="text-[11px] text-[#4A6580] transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                        >
                          ↗
                        </span>
                      )}
                    </div>
                  </div>
                );

                return exp.href ? (
                  <a
                    key={`${exp.company}-${exp.period}`}
                    href={exp.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18324C]"
                  >
                    {rowContent}
                  </a>
                ) : (
                  <div
                    key={`${exp.company}-${exp.period}`}
                    className="group"
                  >
                    {rowContent}
                  </div>
                );
              })}
            </div>
          </section>

          {/* ----------------------------------------------------------------
              BAND 03: RECOGNITION
              Floating gracefully over the emerging pale Prussian-indigo
              *fukibokashi* atmospheric tint foreshadowing the Cloud Canyon Footer
             ---------------------------------------------------------------- */}
          <section
            aria-label="Recognition"
            className="pt-12 pb-16 sm:pt-14 sm:pb-20"
          >
            <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-[#18324C]/15 pb-4">
              <div>
                <p
                  className="text-[10.5px] tracking-[0.22em] text-[#435B73] uppercase"
                  style={{ fontFamily: FONT_MONO }}
                >
                  03 · Honors
                </p>
                <h2
                  className="mt-1.5 text-[clamp(2.2rem,4vw,3.35rem)] leading-[0.96] tracking-[-0.024em] text-[#102235]"
                  style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
                >
                  Recognition
                </h2>
              </div>
              <p
                className="text-[11px] tracking-[0.18em] text-[#435B73] uppercase tabular-nums"
                style={{ fontFamily: FONT_MONO }}
              >
                04 Distinctions
              </p>
            </header>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {protoAwards.map((award) => (
                <article
                  key={award.title}
                  className="relative flex min-h-[126px] flex-col justify-between overflow-hidden rounded-[3px] border border-[#1B3956]/16 bg-[#FAF8F2]/64 px-5 py-4 shadow-[0_8px_24px_rgba(16,34,53,0.045)] transition-[border-color,background-color] duration-400 hover:border-[#1B3956]/30 hover:bg-[#FAF8F2]/80"
                >
                  {/* Subtle top hairline woodblock impression */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#1F4162]/24 to-transparent"
                  />

                  <div className="flex items-center justify-between gap-3">
                    <span
                      className="text-[10.5px] tracking-[0.2em] text-[#3F5B76] uppercase tabular-nums"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      {award.year}
                    </span>
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 bg-[#204263]/65"
                    />
                  </div>

                  <div className="mt-4">
                    <h3
                      className="text-[22px] leading-[1.1] tracking-[-0.015em] text-[#102236]"
                      style={{ fontFamily: FONT_SERIF, fontWeight: 600 }}
                    >
                      {award.title}
                    </h3>
                    <p
                      className="mt-1 text-[12.5px] tracking-[0.02em] text-[#3A5168]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {award.issuer}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>

        {/* ------------------------------------------------------------------
            FUKIBOKASHI HORIZON BRIDGE
            Open atmospheric seam foreshadowing the Shin-Hanga Cloud Canyon Footer
           ------------------------------------------------------------------ */}
        <footer
          aria-label="Fukibokashi atmosphere bridge"
          className="mt-auto border-t border-[#183450]/16 pt-6 pb-12"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p
              className="text-[11px] tracking-[0.18em] text-[#19334D]/82 uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              {identity.name} · {identity.location}
            </p>
            <p
              className="text-[11px] tracking-[0.18em] text-[#19334D]/82 uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              Kōzo Washi → Fukibokashi Cloud Canyon ↓
            </p>
          </div>
        </footer>
      </div>
    </section>
  );
}
