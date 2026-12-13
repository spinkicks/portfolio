import { getSharedKozoTileUrlAsync } from "../featuredH2/skyAtmosphere";
import { getClientGpuTier } from "../gpuTier";
import { refreshScrollOffset, scrollOffsetAt } from "../core/scrollOffset";
import { loopProbe, PERF, task as perfTask } from "../core/perfProbe";
import { layerEnabled, nullDraw } from "../core/testHooks";
import { frameDt, layerNull, seedMix } from "../core/testHooksCore";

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
  let s = seedMix(seed) >>> 0;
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
   PART 1: UPPER SKY ZONE (B6) — 3 SLIM SUYARI-GASUMI MIST BANDS, 18 POLLEN
           MOTES & 2 PRUSSIAN-INDIGO SWALLOWS (PRE-BAKED SPRITES, 60 HZ)
   (Shared kōzo washi paper tile lives in ../featuredH2/skyAtmosphere.ts)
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
  /** Document Y position as fraction of total backdrop height (strictly upper sky 0.015..0.095) */
  docYFrac: number;
  /** Initial X position as fraction of viewport width */
  startXFrac: number;
  scale: number;
  /** Vertical thickness multiplier so ribbons stay whisper-thin and never bloaty */
  hScale: number;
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
    logicalH: 54,
    outlinePath:
      "M 20 22 C 118 17, 256 16, 386 18 C 468 20, 524 22, 540 25 C 546 27, 524 29, 472 30 C 424 31, 388 31, 378 32 C 374 34, 412 35, 452 36 C 476 37, 478 39, 456 41 C 414 43, 338 43, 278 42 C 254 42, 250 43, 266 45 C 296 46, 336 47, 328 49 C 312 51, 218 51, 118 48 C 66 46, 32 42, 16 37 C 8 34, 10 25, 20 22 Z",
    veinPath:
      "M 56 37 C 154 38, 252 39, 338 41 M 396 27 C 442 27, 482 26, 514 24",
  },
  slenderSpear: {
    logicalW: 620,
    logicalH: 40,
    outlinePath:
      "M 18 18 C 102 14, 224 12, 364 13 C 468 14, 554 17, 602 21 C 610 22, 600 25, 566 26 C 514 27, 454 27, 430 28 C 424 29, 454 30, 486 31 C 498 32, 492 34, 466 34 C 386 36, 258 35, 144 32 C 78 30, 34 27, 16 24 C 9 22, 10 19, 18 18 Z",
    veinPath: "M 64 25 C 182 26, 314 27, 430 28",
  },
  doubleTier: {
    logicalW: 680,
    logicalH: 56,
    outlinePath:
      "M 112 18 C 194 15, 322 14, 452 15 C 548 16, 626 19, 658 23 C 668 25, 666 31, 652 35 C 632 39, 568 41, 484 41 C 422 41, 378 39, 338 38 C 292 37, 232 37, 186 38 C 154 39, 142 37, 158 35 C 176 34, 204 34, 214 32 C 166 32, 108 32, 54 31 C 22 30, 14 27, 24 25 C 44 22, 76 20, 112 18 Z",
    veinPath:
      "M 68 28 C 180 29, 316 31, 456 34 C 538 35, 604 35, 642 32",
  },
  horizonVeil: {
    logicalW: 820,
    logicalH: 50,
    outlinePath:
      "M 24 21 C 124 16, 276 14, 442 15 C 584 16, 714 19, 792 24 C 806 26, 804 32, 784 35 C 736 39, 630 41, 510 40 C 442 39, 402 38, 386 39 C 380 41, 416 42, 454 43 C 470 44, 462 46, 426 47 C 320 48, 182 46, 84 41 C 38 38, 18 33, 15 28 C 14 24, 17 22, 24 21 Z",
    veinPath:
      "M 76 32 C 224 34, 404 35, 584 34 C 674 33, 742 32, 776 29",
  },
};

export function bakeSuyariRibbonSprite(
  variant: RibbonVariant,
  palette: RibbonPalette,
): RibbonSprite {
  const geom = RIBBON_GEOMETRIES[variant];
  // 1:1 sprite resolution matches DPR=1.0 Sky2D canvas cleanly (4x faster bake, zero downsampling blur)
  const scale = 1;
  const pad = 14;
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
      ? "rgba(255, 253, 246, 0.46)"
      : "rgba(236, 242, 246, 0.36)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1.5;

  const fillGrad = ctx.createLinearGradient(0, 10, 0, geom.logicalH - 6);
  if (palette === "warm") {
    fillGrad.addColorStop(0.0, "rgba(255, 253, 247, 0.84)");
    fillGrad.addColorStop(0.46, "rgba(246, 242, 231, 0.70)");
    fillGrad.addColorStop(0.78, "rgba(212, 226, 235, 0.52)");
    fillGrad.addColorStop(1.0, "rgba(182, 204, 218, 0.32)");
  } else {
    fillGrad.addColorStop(0.0, "rgba(253, 251, 245, 0.82)");
    fillGrad.addColorStop(0.45, "rgba(235, 241, 238, 0.68)");
    fillGrad.addColorStop(0.78, "rgba(192, 213, 226, 0.52)");
    fillGrad.addColorStop(1.0, "rgba(162, 190, 208, 0.34)");
  }

  ctx.fillStyle = fillGrad;
  ctx.fill(outline);
  ctx.restore();

  // Whisper-faint woodblock contour so ribbons feel atmospheric rather than pill-outlined
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle =
    palette === "warm"
      ? "rgba(38, 64, 86, 0.11)"
      : "rgba(30, 56, 80, 0.13)";
  ctx.lineWidth = 0.75;
  ctx.stroke(outline);

  // Subtle top highlight rim along upper mist crest
  ctx.save();
  ctx.clip(outline);
  ctx.strokeStyle = "rgba(255, 253, 248, 0.52)";
  ctx.lineWidth = 1.1;
  ctx.translate(0, 0.85);
  ctx.stroke(outline);
  ctx.restore();

  // Delicate internal atmospheric woodblock mist vein
  ctx.strokeStyle =
    palette === "warm"
      ? "rgba(110, 140, 160, 0.16)"
      : "rgba(78, 114, 140, 0.19)";
  ctx.lineWidth = 0.75;
  ctx.stroke(vein);

  // Softly taper horizontal tips so mist dissolves organically into the open sky
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "destination-in";
  const tipMask = ctx.createLinearGradient(0, 0, canvas.width, 0);
  tipMask.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  tipMask.addColorStop(0.11, "rgba(0, 0, 0, 1)");
  tipMask.addColorStop(0.89, "rgba(0, 0, 0, 1)");
  tipMask.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = tipMask;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  ctx.restore();

  return {
    canvas,
    logicalW: geom.logicalW + pad * 2,
    logicalH: geom.logicalH + pad * 2,
  };
}

/**
 * 3 sparse, whisper-thin *suyari-gasumi* high-altitude mist bands gliding strictly
 * in the upper open sky above the seam1 alpine mountain crests & pine groves.
 */
export const RIBBON_INSTANCES: readonly RibbonInstance[] = [
  {
    variant: "slenderSpear",
    palette: "warm",
    docYFrac: 0.038,
    startXFrac: 0.1,
    scale: 0.8,
    hScale: 0.88,
    vx: 2.8,
    parallax: 0.08,
    alpha: 0.64,
    flipX: false,
  },
  {
    variant: "slenderSpear",
    palette: "cool",
    docYFrac: 0.082,
    startXFrac: -0.1,
    scale: 0.78,
    hScale: 0.86,
    vx: 2.4,
    parallax: 0.1,
    alpha: 0.62,
    flipX: true,
  },
  {
    variant: "longStepped",
    palette: "cool",
    docYFrac: 0.095,
    startXFrac: 0.62,
    scale: 0.78,
    hScale: 0.86,
    vx: -2.6,
    parallax: 0.1,
    alpha: 0.64,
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
    // Concentrate motes cleanly in the sunlit upper sky & ridge crest above Experience
    const docYFrac = 0.02 + stratum * 0.19;
    const valleyTailFade = 1 - smoothstep(0.15, 0.22, docYFrac) * 0.65;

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
  // Swallow 1: upper-right open sky margin soaring gently leftward well above the right ridge
  {
    dirX: -1,
    startXFrac: 0.87,
    docYFrac: 0.092,
    widthPx: 31,
    speedPx: 13.4,
    bobAmp: 2.6,
    bobFreq: 0.92,
    phase: 0.45,
    parallax: 0.12,
    alpha: 0.64,
  },
  // Swallow 2: high upper-left open sky margin soaring gently rightward well above Speedrun & the left ridge
  {
    dirX: 1,
    startXFrac: 0.055,
    docYFrac: 0.052,
    widthPx: 27,
    speedPx: 11.4,
    bobAmp: 2.4,
    bobFreq: 1.06,
    phase: 2.35,
    parallax: 0.14,
    alpha: 0.58,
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
   TIME-BUDGETED PAINT QUEUE & SKY2D SPRITE BANK / FRAME RENDERER
   Runs paint steps for at most FRAME_BUDGET_MS per frame (at least one step) and
   yields during scroll bursts. A job is a plain function (one step) or returns a
   generator that yields between brush strokes (one step per `next()`), so a
   45 ms pine bake is many sub-millisecond steps. During the warm-up the warm-up
   scheduler drives the queue step by step (`setDriven`, `runStep`).
   ============================================================================ */

/** A paint job: one synchronous step, or a generator whose every `next()` is one step. */
export type PaintJob = () => void | Iterator<void, void, void>;

interface PaintTask {
  cancelled: boolean;
  run: PaintJob;
  /** Layer ID of the job's registry task (`?perf` only); absent means `gallery-mountains`. */
  layer?: string;
}

export interface PaintQueue {
  enqueue: (fn: PaintJob, highPriority?: boolean, layer?: string) => () => void;
  deferFor: (ms: number, maxCapMs?: number) => void;
  hasPending: () => boolean;
  clear: () => void;
  /**
   * While driven, the queue never flushes on its own: the caller (the warm-up)
   * calls `runStep()` between its own yield points. Un-driving re-arms the flush.
   */
  setDriven: (driven: boolean) => void;
  /** Runs one step of the head job. Returns true when more work is pending. */
  runStep: () => boolean;
}

/** Main-thread time one frame may spend on paint steps (one step always runs). */
export const FRAME_BUDGET_MS = 3;
export const SKY_MIN_INTERVAL_MS = 15.5;

export function createFramePaintQueue(options?: {
  shouldDefer?: () => boolean;
}): PaintQueue {
  const priorityQueue: PaintTask[] = [];
  const normalQueue: PaintTask[] = [];
  let rafId = 0;
  let delayTimerId = 0;
  let pauseUntilMs = 0;
  let deferStartMs = 0;
  const flushProbe = loopProbe({ id: "gallery-mountains:paint-queue", layer: "gallery-mountains" });
  let paintJobIndex = 0;
  let driven = false;
  /** The job being run step by step; stays the head until it finishes or is cancelled. */
  let current: {
    task: PaintTask;
    iter: Iterator<void, void, void> | null;
    started: boolean;
    ms: number;
  } | null = null;

  const hasLiveQueueItems = () =>
    priorityQueue.length > 0 ||
    normalQueue.length > 0 ||
    (current !== null && !current.task.cancelled);

  /** Runs one step of the head job (starting the next job when there is none). */
  const stepOnce = (): boolean => {
    if (current && current.task.cancelled) current = null;
    if (!current) {
      const next = popNextLiveTask();
      if (!next) return false;
      current = { task: next, iter: null, started: false, ms: 0 };
    }
    const c = current;
    const stepT0 = PERF ? performance.now() : 0;
    let finished = false;
    let failure: unknown = null;
    let failed = false;
    try {
      if (!c.started) {
        c.started = true;
        const result = c.task.run();
        if (result && typeof (result as Iterator<void>).next === "function") {
          c.iter = result as Iterator<void, void, void>;
        } else {
          finished = true;
        }
      }
      if (c.iter) {
        finished = c.iter.next().done === true;
      }
    } catch (error) {
      failed = true;
      failure = error;
      finished = true;
    }
    if (PERF) c.ms += performance.now() - stepT0;
    if (finished) {
      if (PERF) perfTask(`${c.task.layer ?? "gallery-mountains"}:paint:${paintJobIndex++}`, c.ms);
      current = null;
    }
    // A throwing job is dropped (as before, the page still reports the error).
    if (failed) queueMicrotask(() => { throw failure; });
    return true;
  };

  const popNextLiveTask = (): PaintTask | null => {
    while (priorityQueue.length > 0) {
      const task = priorityQueue.shift()!;
      if (!task.cancelled) return task;
    }
    while (normalQueue.length > 0) {
      const task = normalQueue.shift()!;
      if (!task.cancelled) return task;
    }
    return null;
  };

  const scheduleDelayed = (waitMs: number) => {
    if (delayTimerId || !hasLiveQueueItems()) return;
    delayTimerId = window.setTimeout(() => {
      delayTimerId = 0;
      schedule();
    }, Math.max(16, Math.ceil(waitMs)));
  };

  const flush = () => {
    const t0 = flushProbe.begin();
    rafId = 0;
    flushProbe.setActive(false);
    if (!hasLiveQueueItems()) {
      flushProbe.end(t0, false);
      return;
    }

    const now = performance.now();
    if (now < pauseUntilMs) {
      scheduleDelayed(pauseUntilMs - now);
      flushProbe.end(t0, false);
      return;
    }
    if (typeof document !== "undefined" && document.hidden) {
      scheduleDelayed(120);
      flushProbe.end(t0, false);
      return;
    }
    if (options?.shouldDefer?.()) {
      scheduleDelayed(90);
      flushProbe.end(t0, false);
      return;
    }

    // Paint steps for at most FRAME_BUDGET_MS (one step always runs).
    let ranStep = false;
    const frameT0 = performance.now();
    do {
      if (!stepOnce()) break;
      ranStep = true;
      deferStartMs = 0;
    } while (hasLiveQueueItems() && performance.now() - frameT0 < FRAME_BUDGET_MS);

    if (hasLiveQueueItems()) {
      schedule();
    }
    flushProbe.end(t0, ranStep);
  };

  const schedule = () => {
    if (driven || rafId || delayTimerId || !hasLiveQueueItems()) {
      return;
    }
    const remaining = pauseUntilMs - performance.now();
    if (remaining > 0) {
      scheduleDelayed(remaining);
      return;
    }
    rafId = window.requestAnimationFrame(flush);
    flushProbe.setActive(true);
  };

  return {
    enqueue(fn: PaintJob, highPriority = false, layer?: string) {
      const task: PaintTask = { cancelled: false, run: fn };
      if (layer) task.layer = layer;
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
    deferFor(ms: number, maxCapMs?: number) {
      if (!hasLiveQueueItems()) return;
      const now = performance.now();
      if (deferStartMs === 0) {
        deferStartMs = now;
      }
      if (maxCapMs !== undefined && now - deferStartMs >= maxCapMs) {
        return;
      }
      const nextUntil = now + ms;
      if (nextUntil > pauseUntilMs) {
        pauseUntilMs = nextUntil;
      }
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      flushProbe.setActive(false);
      if (!delayTimerId) {
        scheduleDelayed(pauseUntilMs - now);
      }
    },
    hasPending() {
      return hasLiveQueueItems();
    },
    setDriven(next: boolean) {
      driven = next;
      if (driven) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
          flushProbe.setActive(false);
        }
        if (delayTimerId) {
          window.clearTimeout(delayTimerId);
          delayTimerId = 0;
        }
      } else {
        schedule();
      }
    },
    runStep() {
      stepOnce();
      return hasLiveQueueItems();
    },
    clear() {
      if (current) current.task.cancelled = true;
      current = null;
      for (let i = 0; i < priorityQueue.length; i++) {
        priorityQueue[i].cancelled = true;
      }
      for (let i = 0; i < normalQueue.length; i++) {
        normalQueue[i].cancelled = true;
      }
      priorityQueue.length = 0;
      normalQueue.length = 0;
      pauseUntilMs = 0;
      deferStartMs = 0;
      if (delayTimerId) {
        window.clearTimeout(delayTimerId);
        delayTimerId = 0;
      }
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      flushProbe.setActive(false);
    },
  };
}

/**
 * Under `?perf`, a view of `queue` whose jobs are reported as
 * `<layer>:paint:<n>` (the job index `n` stays shared with every other job of
 * the queue). Without `?perf` it is `queue` itself.
 */
export function paintQueueForLayer(queue: PaintQueue, layer: string): PaintQueue {
  if (!PERF) return queue;
  return { ...queue, enqueue: (fn, highPriority) => queue.enqueue(fn, highPriority, layer) };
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
  /** The sky box's own height and the sky canvas's CSS height, both in CSS px (for the box's fade). */
  skyBoxHeight: number;
  canvasCssHeight: number;
}

/** Custom property on the backdrop root that carries the baked paper tile, for every element showing it. */
export const PAPER_TILE_VAR = "--sgb-paper";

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
 * Enqueues the shared async 256x256 *kōzo* tile and Sky2D sprites across
 * strictly 1-sprite-per-RAF slots so initial paint stays smooth with zero main-thread spikes.
 */
export function enqueueKozoAndSkySprites(opts: {
  paintQueue: PaintQueue;
  getPaperHostEl: () => HTMLDivElement | null;
  bank: SkySpriteBank;
  isDisposed: () => boolean;
  onSpritesReady: () => void;
}): () => void {
  const { paintQueue, getPaperHostEl, bank, isDisposed, onSpritesReady } = opts;

  // The paper tile is the gallery ground seen under the sky, the mountains
  // and the fog bands, so it is baked only when one of those layers is on
  // (P0-05; always without a switch).
  const paperUsed =
    layerEnabled("gallery-sky") || layerEnabled("gallery-mountains") || layerEnabled("gallery-fog");
  const cancelKozo = paperUsed
    ? paintQueue.enqueue(() => {
        if (isDisposed()) return;
        const hostEl = getPaperHostEl();
        if (!hostEl || hostEl.style.getPropertyValue(PAPER_TILE_VAR)) return;
        void getSharedKozoTileUrlAsync().then((tileUrl) => {
          if (isDisposed()) return;
          const el = getPaperHostEl();
          if (tileUrl && el && !el.style.getPropertyValue(PAPER_TILE_VAR)) {
            el.style.setProperty(PAPER_TILE_VAR, `url("${tileUrl}")`);
          }
        });
      }, true)
    : () => {};
  // `?without=gallery-sky` (P0-05): at most the paper tile; no sky sprite bakes.
  if (!layerEnabled("gallery-sky")) return cancelKozo;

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

  const cancels: Array<() => void> = [cancelKozo];
  for (let i = 0; i < uniqueRibbonPairs.length; i++) {
    const [variant, palette] = uniqueRibbonPairs[i];
    cancels.push(
      paintQueue.enqueue(() => {
        if (isDisposed()) return;
        bank.ribbonSprites[`${variant}:${palette}`] = bakeSuyariRibbonSprite(
          variant,
          palette,
        );
      }, true),
    );
  }

  cancels.push(
    paintQueue.enqueue(() => {
      if (isDisposed()) return;
      bank.pollenSprites = [bakePollenSprite(true), bakePollenSprite(false)];
      bank.swallowSprite = bakeDistantSwallowSprite();
      bank.ready = true;
      onSpritesReady();
    }, true),
  );

  return () => {
    for (let i = 0; i < cancels.length; i++) {
      cancels[i]();
    }
  };
}

/**
 * Draws one frame of the sticky upper Sky2D canvas:
 * 3 slim high-altitude *suyari-gasumi* mist bands, 2 Prussian-indigo swallows
 * gliding calmly in the upper sky, and 18 sunlit golden pollen motes.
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

  // 1. 3 sparse, whisper-thin *suyari-gasumi* high-altitude mist bands strictly above the hills
  for (let i = 0; i < RIBBON_INSTANCES.length; i++) {
    const rib = RIBBON_INSTANCES[i];
    const sprite = bank.ribbonSprites[`${rib.variant}:${rib.palette}`];
    if (!sprite) continue;
    const drawW = sprite.logicalW * rib.scale * viewportScale;
    const drawH = sprite.logicalH * rib.scale * rib.hScale * viewportScale;

    const baseDocY = rib.docYFrac * containerHeight;
    // Bounded scroll lag centered on upper sky so clouds never drift down onto the hills
    const scrollDeltaFrac = clamp(
      (rawScroll - baseDocY + vh * 0.16) / Math.max(vh, 1),
      -1,
      1,
    );
    const effectiveDocY = baseDocY + scrollDeltaFrac * rib.parallax * 56;
    const centerY = effectiveDocY - localScroll;
    const screenY = centerY - drawH * 0.5;
    if (screenY + drawH < -40 || screenY > vh + 40) continue;

    // Strict upper-sky ceiling fade so no ribbon can ever descend onto seam1 mountain crests
    const ribbonBottomFrac =
      (effectiveDocY + drawH * 0.5) / Math.max(1, containerHeight);
    const ridgeClearanceFade = 1 - smoothstep(0.112, 0.148, ribbonBottomFrac);
    if (ridgeClearanceFade <= 0.005) continue;

    const wrapMargin = 140;
    const wrapSpan = vw + drawW + wrapMargin * 2;
    const rawX = rib.startXFrac * vw + animT * rib.vx;
    const screenX =
      positiveMod(rawX + drawW + wrapMargin, wrapSpan) - drawW - wrapMargin;

    const topFeather = nearTopSeam ? clamp(centerY / 44, 0, 1) : 1;
    const alpha = rib.alpha * topFeather * ridgeClearanceFade;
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
  // along their beaks in the open upper sky above the pine hills
  const swallowZoneFade = 1 - smoothstep(0.1, 0.24, viewTopFrac);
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
        : -Math.sin(animT * 0.14 + sw.phase) * 9 +
          Math.sin(animT * sw.bobFreq + sw.phase) * sw.bobAmp;
      const vy = reducedMotion
        ? 0
        : -Math.cos(animT * 0.14 + sw.phase) * 9 * 0.14 +
          Math.cos(animT * sw.bobFreq + sw.phase) * sw.bobAmp * sw.bobFreq;

      const baseDocY = sw.docYFrac * containerHeight;
      const scrollDeltaFrac = clamp(
        (rawScroll - baseDocY + vh * 0.16) / Math.max(vh, 1),
        -1,
        1,
      );
      const effectiveDocY = baseDocY + scrollDeltaFrac * sw.parallax * 64;
      const screenY = effectiveDocY - localScroll + thermalWave;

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

      const topFeather = nearTopSeam ? clamp(screenY / 40, 0, 1) : 1;
      const ridgeFade =
        1 - smoothstep(0.115, 0.155, (effectiveDocY + thermalWave) / Math.max(1, containerHeight));
      const alpha = sw.alpha * swallowZoneFade * topFeather * ridgeFade;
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
    const scrollDeltaFrac = clamp(
      (rawScroll - baseDocY + vh * 0.18) / Math.max(vh, 1),
      -1,
      1,
    );
    const effectiveDocY = baseDocY + scrollDeltaFrac * m.parallax * 76;
    const screenY = effectiveDocY - localScroll + bobY;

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

  // The sky box's fade, drawn here so the box needs no CSS mask (see SKY_ZONE_CLIP in
  // StudioGalleryBackdrop.tsx): in over the top 6% of the box, out between 36% and 56%, nothing
  // below. `stick` is how far down the box the sticky canvas sits.
  const { skyBoxHeight, canvasCssHeight } = metrics;
  if (skyBoxHeight > 0) {
    const perCssPx = vh / Math.max(1, canvasCssHeight);
    const stick = clamp(rawScroll, 0, Math.max(0, skyBoxHeight - canvasCssHeight));
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = skyFadeGradient(ctx, -stick * perCssPx, (SKY_FADE_END * skyBoxHeight - stick) * perCssPx);
    ctx.fillRect(0, 0, vw, vh);
    ctx.globalCompositeOperation = "source-over";
  }
}

const SKY_FADE_END = 0.56;
const skyFadeCache = new WeakMap<CanvasRenderingContext2D, { y0: number; y1: number; gradient: CanvasGradient }>();

/** The sky box's fade as a canvas gradient from the box's top (y0) to 56% of its height (y1); rebuilt only when they move. */
function skyFadeGradient(ctx: CanvasRenderingContext2D, y0: number, y1: number): CanvasGradient {
  let entry = skyFadeCache.get(ctx);
  if (!entry || entry.y0 !== y0 || entry.y1 !== y1) {
    const gradient = ctx.createLinearGradient(0, y0, 0, y1);
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(0.06 / SKY_FADE_END, "#000");
    gradient.addColorStop(0.36 / SKY_FADE_END, "#000");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    entry = { y0, y1, gradient };
    skyFadeCache.set(ctx, entry);
  }
  return entry.gradient;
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
  getPaperHostEl: () => HTMLDivElement | null;
  paintQueue: PaintQueue;
}): SkyCanvasController | null {
  const { rootEl, backdropEl, skySentinelEl, canvas, getPaperHostEl, paintQueue } = opts;
  // `?without=gallery-sky` (P0-05): no context and no sky loop; the fog pause
  // toggling and the paper tile below still run.
  const skyEnabled = layerEnabled("gallery-sky");
  const nullSky = layerNull("gallery-sky");
  const ctx = skyEnabled ? canvas.getContext("2d", { alpha: true }) : null;
  if (skyEnabled && !ctx) return null;

  const bank = createSkySpriteBank();
  const isSoftware = getClientGpuTier() === "software";
  const minIntervalMs = isSoftware ? 66 : SKY_MIN_INTERVAL_MS;
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedMotionQuery.matches;
  let disposed = false;
  let skyInView = false;
  let backdropInView = false;
  let rafId = 0;
  let oneShotRafId = 0;
  let lastFrameMs = 0;
  const tickProbe = loopProbe({ id: "gallery-sky:tick", layer: "gallery-sky" });
  let elapsedSec = 0;
  // The canvas's CSS height (`h-lvh`), reported by the ResizeObserver below; 0 until its first report.
  let canvasCssHeight = 0;

  // Cached layout metrics (measured only on mount, resize, & observer wake -> 0 DOM reads in RAF/scroll)
  const metrics: SkyFrameMetrics = {
    vw: 1440,
    vh: 900,
    dpr: 1,
    containerTop: 0,
    containerHeight: 1600,
    skyZoneHeight: 900,
    skyBoxHeight: 0,
    canvasCssHeight: 900,
  };

  const syncFogPauseState = () => {
    backdropEl?.classList.toggle(
      "sgb-paused",
      isSoftware || document.hidden || !backdropInView,
    );
  };

  const measure = () => {
    const scrollY = refreshScrollOffset();
    const rect = rootEl.getBoundingClientRect();
    metrics.vw = Math.max(1, window.innerWidth);
    metrics.vh = Math.max(1, window.innerHeight);
    // Cap Sky2D backing store at DPR 1.0 (0.5 on software tier for 4x lighter Canvas2D composite)
    metrics.dpr = isSoftware ? 0.5 : 1;
    metrics.containerTop = rect.top + scrollY;
    metrics.containerHeight = Math.max(metrics.vh * 1.15, rect.height || rootEl.offsetHeight);

    let skyRect = rect;
    if (skySentinelEl) {
      skyRect = skySentinelEl.getBoundingClientRect();
      metrics.skyZoneHeight = Math.max(metrics.vh, skyRect.height || skySentinelEl.offsetHeight);
      metrics.skyBoxHeight = skyRect.height;
    } else {
      metrics.skyZoneHeight = metrics.containerHeight;
      metrics.skyBoxHeight = 0;
    }
    metrics.canvasCssHeight = canvasCssHeight || metrics.vh;

    const targetW = Math.round(metrics.vw * metrics.dpr);
    const targetH = Math.round(metrics.vh * metrics.dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return { rootRect: rect, skyRect };
  };

  // `frameTime`: the requestAnimationFrame timestamp, passed only from the frame callback.
  const paintCurrentFrame = (frameTime?: number) => {
    if (!ctx) return;
    if (nullSky) {
      nullDraw(ctx);
      return;
    }
    renderSkyFrame(ctx, bank, metrics, scrollOffsetAt(frameTime), elapsedSec, reducedMotion);
  };

  const clearCanvas = () => {
    if (!ctx) return;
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
    tickProbe.setActive(false);
  };

  const tick = (now: number) => {
    const t0 = tickProbe.begin();
    rafId = 0;
    if (!skyInView || !backdropInView || !bank.ready || document.hidden || reducedMotion) {
      lastFrameMs = 0;
      tickProbe.setActive(false);
      tickProbe.end(t0, false);
      return;
    }
    // Throttle slow atmospheric sky drift to 60 Hz (cuts 120Hz drawImage rate in half)
    if (lastFrameMs > 0) {
      const deltaMs = now - lastFrameMs;
      if (deltaMs < minIntervalMs) {
        rafId = window.requestAnimationFrame(tick);
        tickProbe.end(t0, false);
        return;
      }
      elapsedSec += frameDt(Math.min(0.05, deltaMs * 0.001));
    } else {
      elapsedSec += frameDt(1 / 60);
    }
    lastFrameMs = now;

    paintCurrentFrame(now);
    rafId = window.requestAnimationFrame(tick);
    tickProbe.end(t0, true);
  };

  const startLoop = () => {
    if (!ctx) return;
    if (!skyInView || !backdropInView || !bank.ready || document.hidden) return;
    if (reducedMotion) {
      paintCurrentFrame();
      return;
    }
    if (!rafId) {
      lastFrameMs = 0;
      rafId = window.requestAnimationFrame(tick);
      tickProbe.setActive(true);
    }
  };

  const scheduleOneShotPaint = () => {
    if (!ctx || !skyInView || !backdropInView || !bank.ready || document.hidden || rafId || oneShotRafId) {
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
    getPaperHostEl,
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
    initialRects.rootRect.bottom >= 0 && initialRects.rootRect.top <= metrics.vh;
  skyInView =
    backdropInView &&
    initialRects.skyRect.bottom >= 0 &&
    initialRects.skyRect.top <= metrics.vh + 120;
  syncFogPauseState();

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === canvas) canvasCssHeight = entry.contentRect.height;
      }
      handleMeasureAndRepaint();
    });
    ro.observe(rootEl);
    ro.observe(canvas);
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
