/* ============================================================================
   DETERMINISTIC MATH, PRNG & NOISE HELPERS
   ============================================================================ */

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash1D(n: number, seed: number): number {
  let x = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function smoothNoise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = hash1D(i, seed);
  const b = hash1D(i + 1, seed);
  return a + (b - a) * u;
}

export function fbm1D(x: number, seed: number, octaves = 4): number {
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
export function sampleAnchors(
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
   PART 1: SEAMLESS 256x256 HANDMADE KŌZO MULBERRY WASHI PAPER TILE (0ms/frame)
   ============================================================================ */

/**
 * Generates a seamless 256x256 tile of tactile handmade *kōzo* mulberry washi
 * paper (whisper-faint silk fibers, subtle laid screen lines, and organic
 * mulberry bark flecks) applied lazily via CSS background-image (0ms/frame).
 */
export function createKozoPaperTileDataUrl(): string | null {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = createRng(0x6b6f7a6f);
  ctx.clearRect(0, 0, size, size);

  // 1. Soft organic handmade paper pulp density mottling (wrapped seamlessly across tile)
  for (let i = 0; i < 18; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 26 + rand() * 50;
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
  for (let i = 0; i < 80; i++) {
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

/* ============================================================================
   PART 2: UPPER SKY ZONE (B6) — 6 SUYARI-GASUMI RIBBONS, 18 POLLEN MOTES,
           AND 2 PRUSSIAN-INDIGO SWALLOWS (PRE-BAKED SPRITES, 60 HZ)
   ============================================================================ */

export type RibbonVariant =
  | "longStepped"
  | "slenderSpear"
  | "doubleTier"
  | "horizonVeil";
export type RibbonPalette = "warm" | "cool";
export type RibbonSpriteKey = `${RibbonVariant}:${RibbonPalette}`;

export interface RibbonSprite {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
}

export interface RibbonInstance {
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

export function bakeSuyariRibbonSprite(
  variant: RibbonVariant,
  palette: RibbonPalette,
): RibbonSprite {
  const geom = RIBBON_GEOMETRIES[variant];
  // 1:1 sprite resolution matches DPR=1.0 Sky2D canvas cleanly (4x faster bake, zero downsampling blur)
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
export const RIBBON_INSTANCES: readonly RibbonInstance[] = [
  {
    variant: "longStepped",
    palette: "warm",
    docYFrac: 0.044,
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
    docYFrac: 0.088,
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
    docYFrac: 0.142,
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
    docYFrac: 0.186,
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
    docYFrac: 0.232,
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
    docYFrac: 0.272,
    startXFrac: 0.56,
    scale: 0.96,
    vx: -3.9,
    parallax: 0.15,
    alpha: 0.86,
    flipX: false,
  },
];

export interface PollenMote {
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
export function createPollenMotes(): PollenMote[] {
  const rand = createRng(0x504f4c4c);
  const count = 18;
  const motes: PollenMote[] = [];

  for (let i = 0; i < count; i++) {
    const stratum = (i + 0.25 + rand() * 0.5) / count;
    // Concentrate 14 motes across the 0%->26% sky zone and 4 softly trailing into the upper pass
    const docYFrac = 0.022 + stratum * 0.34;
    const valleyTailFade = 1 - smoothstep(0.25, 0.37, docYFrac) * 0.55;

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

export interface DistantSwallowSpec {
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

export const DISTANT_SWALLOWS: readonly DistantSwallowSpec[] = [
  // Swallow 1: upper-right sky margin soaring gently leftward along its beak
  {
    dirX: -1,
    startXFrac: 0.865,
    docYFrac: 0.074,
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
    docYFrac: 0.158,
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
export function bakeDistantSwallowSprite(): HTMLCanvasElement {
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
   FRAME-CHUNKED PAINT QUEUE & SKY2D SPRITE BANK / FRAME RENDERER
   Defers all 20 backdrop canvases until within 1000px and paints <= 2 per RAF
   ============================================================================ */

interface PaintTask {
  cancelled: boolean;
  run: () => void;
}

export interface PaintQueue {
  enqueue: (fn: () => void, highPriority?: boolean) => () => void;
  clear: () => void;
}

export const MAX_CANVAS_PAINTS_PER_FRAME = 2;
export const SKY_MIN_INTERVAL_MS = 15.5;

export function createFramePaintQueue(): PaintQueue {
  const priorityQueue: PaintTask[] = [];
  const normalQueue: PaintTask[] = [];
  let rafId = 0;

  const flush = () => {
    rafId = 0;
    let painted = 0;
    while (
      painted < MAX_CANVAS_PAINTS_PER_FRAME &&
      (priorityQueue.length > 0 || normalQueue.length > 0)
    ) {
      const task =
        priorityQueue.length > 0 ? priorityQueue.shift()! : normalQueue.shift()!;
      if (task.cancelled) continue;
      task.run();
      painted++;
    }
    if (priorityQueue.length > 0 || normalQueue.length > 0) {
      rafId = window.requestAnimationFrame(flush);
    }
  };

  const schedule = () => {
    if (rafId || (priorityQueue.length === 0 && normalQueue.length === 0)) {
      return;
    }
    rafId = window.requestAnimationFrame(flush);
  };

  return {
    enqueue(fn: () => void, highPriority = false) {
      const task: PaintTask = { cancelled: false, run: fn };
      if (highPriority) {
        priorityQueue.push(task);
      } else {
        normalQueue.push(task);
      }
      schedule();
      return () => {
        task.cancelled = true;
      };
    },
    clear() {
      for (let i = 0; i < priorityQueue.length; i++) {
        priorityQueue[i].cancelled = true;
      }
      for (let i = 0; i < normalQueue.length; i++) {
        normalQueue[i].cancelled = true;
      }
      priorityQueue.length = 0;
      normalQueue.length = 0;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
  };
}

export interface SkySpriteBank {
  ribbonSprites: Partial<Record<RibbonSpriteKey, RibbonSprite>>;
  pollenSprites: readonly [HTMLCanvasElement, HTMLCanvasElement] | null;
  pollenMotes: PollenMote[];
  swallowSprite: HTMLCanvasElement | null;
  ready: boolean;
}

export interface SkyFrameMetrics {
  vw: number;
  vh: number;
  dpr: number;
  containerTop: number;
  containerHeight: number;
  skyZoneHeight: number;
}

export function createSkySpriteBank(): SkySpriteBank {
  return {
    ribbonSprites: {},
    pollenSprites: null,
    pollenMotes: createPollenMotes(),
    swallowSprite: null,
    ready: false,
  };
}

/**
 * Enqueues the 256x256 *kōzo* tile and only the referenced Sky2D sprites across
 * prioritized RAF slots so initial paint stays smooth with zero main-thread spikes.
 */
export function enqueueKozoAndSkySprites(opts: {
  paintQueue: PaintQueue;
  getPaperTileEl: () => HTMLDivElement | null;
  bank: SkySpriteBank;
  isDisposed: () => boolean;
  onSpritesReady: () => void;
}): () => void {
  const { paintQueue, getPaperTileEl, bank, isDisposed, onSpritesReady } = opts;

  const cancelKozo = paintQueue.enqueue(() => {
    const paperEl = getPaperTileEl();
    if (isDisposed() || !paperEl) return;
    if (paperEl.style.backgroundImage) return;
    const tileUrl = createKozoPaperTileDataUrl();
    if (tileUrl) {
      paperEl.style.backgroundImage = `url("${tileUrl}")`;
    }
  }, true);

  const uniqueRibbonPairs: Array<readonly [RibbonVariant, RibbonPalette]> = [];
  const seenKeys = new Set<RibbonSpriteKey>();
  for (let i = 0; i < RIBBON_INSTANCES.length; i++) {
    const rib = RIBBON_INSTANCES[i];
    const key: RibbonSpriteKey = `${rib.variant}:${rib.palette}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueRibbonPairs.push([rib.variant, rib.palette]);
    }
  }
  const splitIdx = Math.ceil(uniqueRibbonPairs.length / 2);

  const cancelSprites1 = paintQueue.enqueue(() => {
    if (isDisposed()) return;
    for (let i = 0; i < splitIdx; i++) {
      const [variant, palette] = uniqueRibbonPairs[i];
      bank.ribbonSprites[`${variant}:${palette}`] = bakeSuyariRibbonSprite(
        variant,
        palette,
      );
    }
  }, true);

  const cancelSprites2 = paintQueue.enqueue(() => {
    if (isDisposed()) return;
    for (let i = splitIdx; i < uniqueRibbonPairs.length; i++) {
      const [variant, palette] = uniqueRibbonPairs[i];
      bank.ribbonSprites[`${variant}:${palette}`] = bakeSuyariRibbonSprite(
        variant,
        palette,
      );
    }
    bank.pollenSprites = [bakePollenSprite(true), bakePollenSprite(false)];
    bank.swallowSprite = bakeDistantSwallowSprite();
    bank.ready = true;
    onSpritesReady();
  }, true);

  return () => {
    cancelKozo();
    cancelSprites1();
    cancelSprites2();
  };
}

/**
 * Draws one frame of the sticky upper Sky2D canvas:
 * 6 *suyari-gasumi* ribbons, 2 Prussian-indigo swallows flying along their beaks,
 * and 18 sunlit golden pollen motes with vertical scroll parallax.
 */
export function renderSkyFrame(
  ctx: CanvasRenderingContext2D,
  bank: SkySpriteBank,
  metrics: SkyFrameMetrics,
  scrollY: number,
  timeSec: number,
  reducedMotion: boolean,
): void {
  if (!bank.ready || !bank.pollenSprites || !bank.swallowSprite) return;

  const { vw, vh, dpr, containerTop, containerHeight, skyZoneHeight } = metrics;
  const rawScroll = scrollY - containerTop;
  // Sticky sky canvas travels from 0 to (skyZoneHeight - vh) inside its upper-zone box
  const localScroll = clamp(rawScroll, 0, Math.max(0, skyZoneHeight - vh));
  const viewTopFrac =
    clamp(rawScroll, 0, containerHeight) / Math.max(1, containerHeight);
  const viewportScale = Math.min(1.08, Math.max(0.68, vw / 1440));
  const animT = reducedMotion ? 0 : timeSec;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  // Protect exact #F7F4EC top seam when viewer is near y=0 of backdrop
  const nearTopSeam = localScroll < 72;

  // 1. 6 pre-baked translucent *suyari-gasumi* horizontal mist ribbons
  for (let i = 0; i < RIBBON_INSTANCES.length; i++) {
    const rib = RIBBON_INSTANCES[i];
    const sprite = bank.ribbonSprites[`${rib.variant}:${rib.palette}`];
    if (!sprite) continue;
    const drawW = sprite.logicalW * rib.scale * viewportScale;
    const drawH = sprite.logicalH * rib.scale * viewportScale;

    const baseDocY = rib.docYFrac * containerHeight;
    const rawScreenY = baseDocY - localScroll;
    const centerY = rawScreenY * (1 - rib.parallax) + vh * 0.5 * rib.parallax;
    const screenY = centerY - drawH * 0.5;
    if (screenY + drawH < -40 || screenY > vh + 40) continue;

    const wrapMargin = 140;
    const wrapSpan = vw + drawW + wrapMargin * 2;
    const rawX = rib.startXFrac * vw + animT * rib.vx;
    const screenX =
      positiveMod(rawX + drawW + wrapMargin, wrapSpan) - drawW - wrapMargin;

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
  const swallowZoneFade = 1 - smoothstep(0.12, 0.3, viewTopFrac);
  if (swallowZoneFade > 0.005) {
    const swallowSprite = bank.swallowSprite;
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

      const baseDocY = sw.docYFrac * containerHeight;
      const rawScreenY = baseDocY - localScroll;
      const screenY =
        rawScreenY * (1 - sw.parallax) + vh * 0.5 * sw.parallax + thermalWave;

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
  const pollenMotes = bank.pollenMotes;
  const pollenSprites = bank.pollenSprites;
  for (let i = 0; i < pollenMotes.length; i++) {
    const m = pollenMotes[i];
    const baseDocY = m.docYFrac * containerHeight;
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
}

export interface SkyCanvasController {
  setSkyInView: (nextInView: boolean) => void;
  setBackdropInView: (nextBackdropInView: boolean) => void;
  dispose: () => void;
}

/**
 * Owns the DPR=1.0, 60 Hz Sky2D canvas backing store, ResizeObserver layout cache,
 * frame-chunked kōzo/sprite baking, visibility & prefers-reduced-motion lifecycle.
 * The React shell drives `setSkyInView` / `setBackdropInView` from its IntersectionObservers.
 */
export function createSkyCanvasController(opts: {
  rootEl: HTMLDivElement;
  backdropEl: HTMLDivElement | null;
  skySentinelEl: HTMLDivElement | null;
  canvas: HTMLCanvasElement;
  getPaperTileEl: () => HTMLDivElement | null;
  paintQueue: PaintQueue;
}): SkyCanvasController | null {
  const { rootEl, backdropEl, skySentinelEl, canvas, getPaperTileEl, paintQueue } = opts;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return null;

  const bank = createSkySpriteBank();
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedMotionQuery.matches;
  let disposed = false;
  let skyInView = false;
  let backdropInView = false;
  let rafId = 0;
  let oneShotRafId = 0;
  let lastFrameMs = 0;
  let elapsedSec = 0;

  // Cached layout metrics (measured only on mount, resize, & observer wake -> 0 DOM reads in RAF/scroll)
  const metrics: SkyFrameMetrics = {
    vw: 1440,
    vh: 900,
    dpr: 1,
    containerTop: 0,
    containerHeight: 1600,
    skyZoneHeight: 900,
  };

  const syncFogPauseState = () => {
    backdropEl?.classList.toggle("sgb-paused", document.hidden || !backdropInView);
  };

  const measure = () => {
    const scrollY = window.scrollY;
    const rect = rootEl.getBoundingClientRect();
    metrics.vw = Math.max(1, window.innerWidth);
    metrics.vh = Math.max(1, window.innerHeight);
    // Cap Sky2D backing store at DPR 1.0 (4x fewer Retina pixels)
    metrics.dpr = 1;
    metrics.containerTop = rect.top + scrollY;
    metrics.containerHeight = Math.max(metrics.vh * 1.15, rect.height || rootEl.offsetHeight);

    let skyRect = rect;
    if (skySentinelEl) {
      skyRect = skySentinelEl.getBoundingClientRect();
      metrics.skyZoneHeight = Math.max(metrics.vh, skyRect.height || skySentinelEl.offsetHeight);
    } else {
      metrics.skyZoneHeight = metrics.containerHeight;
    }

    const targetW = Math.round(metrics.vw * metrics.dpr);
    const targetH = Math.round(metrics.vh * metrics.dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return { rootRect: rect, skyRect };
  };

  const paintCurrentFrame = () => {
    renderSkyFrame(ctx, bank, metrics, window.scrollY, elapsedSec, reducedMotion);
  };

  const clearCanvas = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (oneShotRafId) {
      window.cancelAnimationFrame(oneShotRafId);
      oneShotRafId = 0;
    }
    lastFrameMs = 0;
  };

  const tick = (now: number) => {
    rafId = 0;
    if (!skyInView || !backdropInView || !bank.ready || document.hidden || reducedMotion) {
      lastFrameMs = 0;
      return;
    }
    // Throttle slow atmospheric sky drift to 60 Hz (cuts 120Hz drawImage rate in half)
    if (lastFrameMs > 0) {
      const deltaMs = now - lastFrameMs;
      if (deltaMs < SKY_MIN_INTERVAL_MS) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      elapsedSec += Math.min(0.05, deltaMs * 0.001);
    } else {
      elapsedSec += 1 / 60;
    }
    lastFrameMs = now;

    paintCurrentFrame();
    rafId = window.requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (!skyInView || !backdropInView || !bank.ready || document.hidden) return;
    if (reducedMotion) {
      paintCurrentFrame();
      return;
    }
    if (!rafId) {
      lastFrameMs = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const scheduleOneShotPaint = () => {
    if (!skyInView || !backdropInView || !bank.ready || document.hidden || rafId || oneShotRafId) {
      return;
    }
    oneShotRafId = window.requestAnimationFrame(() => {
      oneShotRafId = 0;
      if (skyInView && backdropInView && bank.ready && !document.hidden) {
        paintCurrentFrame();
      }
    });
  };

  const cancelAssets = enqueueKozoAndSkySprites({
    paintQueue,
    getPaperTileEl,
    bank,
    isDisposed: () => disposed,
    onSpritesReady: () => {
      if (skyInView && backdropInView && !document.hidden) {
        measure();
        paintCurrentFrame();
        startLoop();
      }
    },
  });

  const onScroll = () => {
    if (reducedMotion && skyInView && backdropInView && !document.hidden) {
      scheduleOneShotPaint();
    }
  };

  const handleMeasureAndRepaint = () => {
    measure();
    if (skyInView && backdropInView && bank.ready && !document.hidden && (reducedMotion || !rafId)) {
      paintCurrentFrame();
    }
  };

  const onVisibilityChange = () => {
    syncFogPauseState();
    if (document.hidden) {
      stopLoop();
    } else if (skyInView && backdropInView) {
      measure();
      startLoop();
    }
  };

  const onReducedMotionChange = (e: MediaQueryListEvent) => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      stopLoop();
      if (skyInView && backdropInView && bank.ready && !document.hidden) {
        paintCurrentFrame();
      }
    } else if (skyInView && backdropInView && !document.hidden) {
      startLoop();
    }
  };

  const initialRects = measure();
  backdropInView =
    initialRects.rootRect.bottom >= -180 && initialRects.rootRect.top <= metrics.vh + 180;
  skyInView =
    backdropInView &&
    initialRects.skyRect.bottom >= 0 &&
    initialRects.skyRect.top <= metrics.vh + 120;
  syncFogPauseState();

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(handleMeasureAndRepaint);
    ro.observe(rootEl);
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", handleMeasureAndRepaint, { passive: true });
  document.addEventListener("visibilitychange", onVisibilityChange);
  reducedMotionQuery.addEventListener("change", onReducedMotionChange);

  return {
    setSkyInView(nextInView: boolean) {
      skyInView = nextInView;
      if (skyInView && backdropInView && !document.hidden) {
        measure();
        startLoop();
      } else {
        stopLoop();
        clearCanvas();
      }
    },
    setBackdropInView(nextBackdropInView: boolean) {
      backdropInView = nextBackdropInView;
      syncFogPauseState();
      if (backdropInView) {
        measure();
        if (skyInView && !document.hidden) startLoop();
      } else {
        stopLoop();
        clearCanvas();
      }
    },
    dispose() {
      disposed = true;
      cancelAssets();
      stopLoop();
      ro?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", handleMeasureAndRepaint);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    },
  };
}
