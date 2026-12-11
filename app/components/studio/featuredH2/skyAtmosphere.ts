import { seedMix } from "../core/testHooksCore";

/* ============================================================================
   B6 UPPER SKY ATMOSPHERE — SHARED KOZO WASHI TILE, PRE-BAKED SPRITES & TYPES
   Shared async non-blocking Kozo paper tile (baked once per session via toBlob
   + URL.createObjectURL) plus 1-sprite-per-idle-frame baking for StudioFeaturedH2.
   ============================================================================ */

export type RibbonVariant =
  | "longStepped"
  | "slenderSpear"
  | "doubleTier"
  | "horizonVeil";
export type RibbonPalette = "cool" | "warm";
export type RibbonSpriteKey = `${RibbonVariant}:${RibbonPalette}`;

export const ATMOS_MIN_INTERVAL_MS = 32;
export const ATMOS_RENDER_SCALE = 0.75;
export const KOZO_TILE_SIZE = 256;

export interface RibbonSprite {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
}

export interface RibbonGeometry {
  logicalW: number;
  logicalH: number;
  outlinePath: string;
  veinPath: string;
}

export interface SkyRibbonSpec {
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

export interface SkySwallowSpec {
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

export interface UpperPollenMote {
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

export interface AtmosphereAssets {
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

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function createSeededRandom(seed: number): () => number {
  let s = seedMix(seed) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const RIBBON_GEOMETRIES: Record<RibbonVariant, RibbonGeometry> = {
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
export const SKY_RIBBONS: readonly SkyRibbonSpec[] = [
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
export const SKY_SWALLOWS: readonly SkySwallowSpec[] = [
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

let sharedKozoTileUrl: string | null = null;
let sharedKozoTilePromise: Promise<string | null> | null = null;

function paintKozoPaperCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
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

  return canvas;
}

/**
 * Generates and caches a single seamless 256x256 handmade *kōzo* washi tile
 * asynchronously via off-main-thread `canvas.toBlob` + `URL.createObjectURL`
 * so the entire portfolio encodes the PNG at most once with zero main-thread stall.
 */
export function getSharedKozoTileUrlAsync(): Promise<string | null> {
  if (sharedKozoTileUrl !== null) {
    return Promise.resolve(sharedKozoTileUrl);
  }
  if (sharedKozoTilePromise) {
    return sharedKozoTilePromise;
  }

  const canvas = paintKozoPaperCanvas();
  if (!canvas) {
    return Promise.resolve(null);
  }

  sharedKozoTilePromise = new Promise<string | null>((resolve) => {
    if (typeof canvas.toBlob === "function") {
      canvas.toBlob((blob) => {
        if (blob) {
          const url = URL.createObjectURL(blob);
          sharedKozoTileUrl = url;
          resolve(url);
          return;
        }
        try {
          const fallback = canvas.toDataURL("image/png");
          sharedKozoTileUrl = fallback;
          resolve(fallback);
        } catch {
          resolve(null);
        }
      }, "image/png");
      return;
    }

    try {
      const fallback = canvas.toDataURL("image/png");
      sharedKozoTileUrl = fallback;
      resolve(fallback);
    } catch {
      resolve(null);
    }
  });

  return sharedKozoTilePromise;
}

export function getCachedKozoTileUrl(): string | null {
  return sharedKozoTileUrl;
}

export function bakeSuyariRibbonSprite(
  variant: RibbonVariant,
  palette: RibbonPalette,
): RibbonSprite {
  const geom = RIBBON_GEOMETRIES[variant];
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
 * aligned strictly horizontally along +X (tail along -X, beak pointing +X).
 */
export function bakeSwallowPose(pose: 0 | 1 | 2): HTMLCanvasElement {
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

export function bakePollenSprite(warmAmber: boolean): HTMLCanvasElement {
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

export function createUpperPollenMotes(): UpperPollenMote[] {
  const rand = createSeededRandom(0x4236534b);
  const count = 12;
  const motes: UpperPollenMote[] = [];

  for (let i = 0; i < count; i++) {
    const stratum = (i + 0.25 + rand() * 0.5) / count;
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

const UNIQUE_RIBBON_ENTRIES: readonly (readonly [
  RibbonSpriteKey,
  RibbonVariant,
  RibbonPalette,
])[] = (() => {
  const seen = new Set<RibbonSpriteKey>();
  const list: Array<readonly [RibbonSpriteKey, RibbonVariant, RibbonPalette]> =
    [];
  for (let i = 0; i < SKY_RIBBONS.length; i++) {
    const rib = SKY_RIBBONS[i];
    const key: RibbonSpriteKey = `${rib.variant}:${rib.palette}`;
    if (!seen.has(key)) {
      seen.add(key);
      list.push([key, rib.variant, rib.palette]);
    }
  }
  return list;
})();

let cachedAssets: AtmosphereAssets | null = null;
const cachedRibbonSprites: Partial<Record<RibbonSpriteKey, RibbonSprite>> = {};
const cachedSwallowSprites: Array<HTMLCanvasElement | undefined> = [
  undefined,
  undefined,
  undefined,
];

export function getCachedAtmosphereAssets(): AtmosphereAssets | null {
  return cachedAssets;
}

/**
 * Incrementally bakes strictly ONE sprite per call (<2ms per micro-chunk):
 * - 1 ribbon sprite per step, or
 * - 1 swallow pose per step, or
 * - final pollen sprites + motes assembly.
 * Returns `true` if more steps remain, or `false` once `cachedAssets` is ready.
 */
export function bakeNextAtmosphereStep(): boolean {
  if (cachedAssets) return false;

  for (let i = 0; i < UNIQUE_RIBBON_ENTRIES.length; i++) {
    const [key, variant, palette] = UNIQUE_RIBBON_ENTRIES[i];
    if (!cachedRibbonSprites[key]) {
      cachedRibbonSprites[key] = bakeSuyariRibbonSprite(variant, palette);
      return true;
    }
  }

  for (let pose = 0 as 0 | 1 | 2; pose < 3; pose = (pose + 1) as 0 | 1 | 2) {
    if (!cachedSwallowSprites[pose]) {
      cachedSwallowSprites[pose] = bakeSwallowPose(pose);
      return true;
    }
  }

  cachedAssets = {
    kozoTileUrl: sharedKozoTileUrl,
    ribbonSprites: cachedRibbonSprites,
    swallowSprites: [
      cachedSwallowSprites[0]!,
      cachedSwallowSprites[1]!,
      cachedSwallowSprites[2]!,
    ],
    pollenSprites: [bakePollenSprite(true), bakePollenSprite(false)],
    pollenMotes: createUpperPollenMotes(),
  };

  return false;
}
