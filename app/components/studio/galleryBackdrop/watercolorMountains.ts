import {
  clamp,
  createRng,
  fbm1D,
  sampleAnchors,
  type PaintQueue,
} from "./kozoAndSkySprites";
import { lazySoftwareBitmap } from "../softwareCanvasBitmapLazy";

/* ============================================================================
   PART 3: WATERCOLOR ALPINE RIDGES, SUMI-E PINES & SEAMLESS VALLEY FOG (B3)
   Painted once on mount/resize; GPU-composited via translate3d only on scroll.
   ============================================================================ */

/**
 * A painter draws one canvas. It may be a generator that yields between brush
 * strokes: the paint queue runs every `next()` as one step inside a time budget,
 * so the whole bake never lands as one long task. Yielding changes no draw call
 * or draw order, so the pixels are the same as running it straight through.
 */
export type WatercolorCanvasPainter = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void | Generator<void, void, void>;

/** Runs a stepped painter to completion (used where a synchronous paint is wanted). */
export function runToEnd<T>(gen: Generator<void, T, void>): T {
  for (;;) {
    const n = gen.next();
    if (n.done) return n.value;
  }
}

export interface WatercolorRidgeOptions {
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

const STATIC_WATERCOLOR_MAX_WIDTH = 960;
const FOG_BAND_MAX_WIDTH = 768;
const FOG_BAND_MAX_HEIGHT = 96;

let ridgeScratchCanvas: HTMLCanvasElement | null = null;
let fogTileScratchCanvas: HTMLCanvasElement | null = null;

function acquireScratchCanvas(
  existing: HTMLCanvasElement | null,
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  const canvas = existing ?? document.createElement("canvas");
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const sctx = canvas.getContext("2d");
  if (!sctx) return null;
  sctx.globalCompositeOperation = "source-over";
  sctx.globalAlpha = 1;
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, width, height);
  return { canvas, ctx: sctx };
}

/**
 * Paints a soft, multi-glaze translucent mineral-watercolor mountain ridge.
 * Uses 3 organically jittered glaze passes + vertical pigment-to-fog dissolution
 * + subtle valley mist hollows so edges read like wet-on-wet watercolor paper.
 */
export function paintWatercolorRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: WatercolorRidgeOptions,
): (x: number) => number {
  return runToEnd(paintWatercolorRidgeSteps(ctx, w, h, opts));
}

/** `paintWatercolorRidge` as a generator: a yield after every glaze and bloom pass. */
export function* paintWatercolorRidgeSteps(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: WatercolorRidgeOptions,
): Generator<void, (x: number) => number, void> {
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

  const scratchBundle = acquireScratchCanvas(
    ridgeScratchCanvas,
    ctx.canvas.width,
    ctx.canvas.height,
  );
  if (!scratchBundle) return crestYAt;
  ridgeScratchCanvas = scratchBundle.canvas;
  const scratch = scratchBundle.canvas;
  const sctx = scratchBundle.ctx;

  const dprX = ctx.canvas.width / Math.max(w, 1);
  const dprY = ctx.canvas.height / Math.max(h, 1);
  sctx.setTransform(dprX, 0, 0, dprY, 0, 0);

  let minY = h;
  const steps = Math.max(120, Math.round(Math.min(w, STATIC_WATERCOLOR_MAX_WIDTH) / 5));
  for (let i = 0; i <= steps; i++) {
    const y = crestYAt((i / steps) * w);
    if (y < minY) minY = y;
  }
  const gradBottom = Math.min(h, minY + h * dissolveSpan);
  yield;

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
    yield;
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
    yield;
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
    if (i % 4 === 3) yield;
  }
  sctx.restore();
  yield;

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
  yield;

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
export function drawSumiPine(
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

export interface PineGroveSpec {
  uStart: number;
  uEnd: number;
  count: number;
  minH: number;
  maxH: number;
  sinkPx?: number;
}

export function paintPineGroves(
  ctx: CanvasRenderingContext2D,
  w: number,
  crestYAt: (x: number) => number,
  groves: readonly PineGroveSpec[],
  rgb: readonly [number, number, number],
  baseOpacity: number,
  seed: number,
  lateralMask?: (u: number) => number,
): void {
  runToEnd(
    paintPineGrovesSteps(ctx, w, crestYAt, groves, rgb, baseOpacity, seed, lateralMask),
  );
}

/** `paintPineGroves` as a generator: one yield after every pine. */
export function* paintPineGrovesSteps(
  ctx: CanvasRenderingContext2D,
  w: number,
  crestYAt: (x: number) => number,
  groves: readonly PineGroveSpec[],
  rgb: readonly [number, number, number],
  baseOpacity: number,
  seed: number,
  lateralMask?: (u: number) => number,
): Generator<void, void, void> {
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
      yield;
    }
  }
}

/**
 * Soft `destination-out` bottom-edge mist feather guaranteeing zero hard clipped
 * ridge or pine bases even at extreme vertical parallax shifts.
 */
export function applyBottomMistFeather(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  const bottomFeather = ctx.createLinearGradient(0, cssH * 0.74, 0, cssH);
  bottomFeather.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  bottomFeather.addColorStop(0.42, "rgba(0, 0, 0, 0.28)");
  bottomFeather.addColorStop(0.8, "rgba(0, 0, 0, 0.84)");
  bottomFeather.addColorStop(0.98, "rgba(0, 0, 0, 1)");
  bottomFeather.addColorStop(1.0, "rgba(0, 0, 0, 1)");
  ctx.fillStyle = bottomFeather;
  ctx.fillRect(0, cssH * 0.73, cssW, cssH * 0.28);
  ctx.restore();
}

/**
 * Mounts frame-chunked ResizeObserver-backed rendering for a static watercolor ridge/pine canvas,
 * automatically applying the `destination-out` bottom mist feather after each paint.
 */
export function mountStaticWatercolorCanvas(
  canvas: HTMLCanvasElement,
  paint: WatercolorCanvasPainter,
  paintQueue: PaintQueue,
): () => void {
  let lastW = 0;
  let lastH = 0;
  let timerId = 0;
  let cancelQueued: (() => void) | null = null;
  // Acceleration off: a painted ridge is shown as a bitmap in the layer's tiles instead of as its
  // own compositor layer (null on the other tiers).
  const bitmap = lazySoftwareBitmap(canvas);

  /** One paint of the canvas as paint-queue steps (see `WatercolorCanvasPainter`). */
  const renderSteps = function* (): Generator<void, void, void> {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const cssW = Math.max(320, Math.round(rect.width));
    const cssH = Math.max(120, Math.round(rect.height));
    if (Math.abs(cssW - lastW) < 4 && Math.abs(cssH - lastH) < 4) return;
    lastW = cssW;
    lastH = cssH;

    // Strictly cap backing dimensions to dpr=1.0 and maxWidth=1280 (soft washes upscale cleanly)
    const scale =
      cssW > STATIC_WATERCOLOR_MAX_WIDTH
        ? STATIC_WATERCOLOR_MAX_WIDTH / cssW
        : 1;
    const backingW = Math.max(1, Math.round(cssW * scale));
    const backingH = Math.max(1, Math.round(cssH * scale));
    canvas.width = backingW;
    canvas.height = backingH;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(backingW / cssW, 0, 0, backingH / cssH, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    yield;
    const painted = paint(ctx, cssW, cssH);
    if (painted) yield* painted;
    applyBottomMistFeather(ctx, cssW, cssH);
    bitmap?.update();
  };

  const schedulePaint = () => {
    cancelQueued?.();
    cancelQueued = paintQueue.enqueue(() => {
      cancelQueued = null;
      return renderSteps();
    });
  };

  schedulePaint();

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(schedulePaint, 120);
    });
    ro.observe(canvas);
  }

  return () => {
    cancelQueued?.();
    cancelQueued = null;
    if (timerId) window.clearTimeout(timerId);
    ro?.disconnect();
    bitmap?.dispose();
  };
}

export type FogTone = "kozo" | "mist" | "white";

export const FOG_TONE_PALETTES: Record<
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

/**
 * Scoped GPU compositor-thread valley fog keyframes matching `paintSeamlessFogStrip`'s
 * 2x horizontal tile width (0ms JS idle, honors reduced-motion & offscreen pause).
 */
export const FOG_KEYFRAMES_CSS = `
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
  .sgb-parallax-layer {
    contain: layout style paint;
  }
  .sgb-root:not(.sgb-paused) .sgb-fog-drift-a,
  .sgb-root:not(.sgb-paused) .sgb-fog-drift-b,
  .sgb-root:not(.sgb-paused) .sgb-fog-drift-rev,
  .sgb-root:not(.sgb-paused) .sgb-parallax-layer {
    will-change: transform;
  }
  .sgb-paused .sgb-fog-drift-a,
  .sgb-paused .sgb-fog-drift-b,
  .sgb-paused .sgb-fog-drift-rev {
    animation-play-state: paused !important;
    will-change: auto;
  }
  .sgb-paused .sgb-parallax-layer {
    will-change: auto;
  }
  @media (prefers-reduced-motion: reduce) {
    .sgb-fog-drift-a,
    .sgb-fog-drift-b,
    .sgb-fog-drift-rev {
      animation: none !important;
      transform: translate3d(0%, 0, 0) !important;
      will-change: auto !important;
    }
    .sgb-parallax-layer {
      will-change: auto !important;
    }
  }
`;

/**
 * Paints a mathematically seamless horizontally-tileable alpine valley fog canvas
 * (2 identical tiles side-by-side) so pure CSS translate3d(-50%) glides smoothly
 * at 0% main-thread JS CPU.
 */
export function paintSeamlessFogStrip(
  canvas: HTMLCanvasElement,
  seed: number,
  density: number,
  tint: readonly [number, number, number],
  tileW = FOG_BAND_MAX_WIDTH / 2,
  tileH = FOG_BAND_MAX_HEIGHT,
): void {
  runToEnd(paintSeamlessFogStripSteps(canvas, seed, density, tint, tileW, tileH));
}

/** `paintSeamlessFogStrip` as a generator: a yield after every 9 puffs. */
export function* paintSeamlessFogStripSteps(
  canvas: HTMLCanvasElement,
  seed: number,
  density: number,
  tint: readonly [number, number, number],
  tileW = FOG_BAND_MAX_WIDTH / 2,
  tileH = FOG_BAND_MAX_HEIGHT,
): Generator<void, void, void> {
  const clampedTileW = Math.min(
    Math.floor(FOG_BAND_MAX_WIDTH / 2),
    Math.max(120, Math.round(tileW)),
  );
  const clampedTileH = Math.min(
    FOG_BAND_MAX_HEIGHT,
    Math.max(48, Math.round(tileH)),
  );
  canvas.width = clampedTileW * 2;
  canvas.height = clampedTileH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const scratchBundle = acquireScratchCanvas(
    fogTileScratchCanvas,
    clampedTileW,
    clampedTileH,
  );
  if (!scratchBundle) return;
  fogTileScratchCanvas = scratchBundle.canvas;
  const tile = scratchBundle.canvas;
  const tctx = scratchBundle.ctx;

  const rng = createRng(seed);
  const [r, g, b] = tint;

  const puffCount = 26;
  for (let i = 0; i < puffCount; i++) {
    const cx = rng() * clampedTileW;
    const cy = clampedTileH * (0.24 + rng() * 0.54);
    const rx = clampedTileW * (0.14 + rng() * 0.22);
    const ry = clampedTileH * (0.13 + rng() * 0.22);
    const alpha = density * (0.24 + rng() * 0.36);

    for (const offsetX of [-clampedTileW, 0, clampedTileW]) {
      const x = cx + offsetX;
      if (x + rx < -10 || x - rx > clampedTileW + 10) continue;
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
    if (i % 9 === 8) yield;
  }

  // Feather top & bottom borders smoothly to zero so zero horizontal seam exists
  tctx.save();
  tctx.globalCompositeOperation = "destination-in";
  const vMask = tctx.createLinearGradient(0, 0, 0, clampedTileH);
  vMask.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  vMask.addColorStop(0.24, "rgba(0, 0, 0, 0.92)");
  vMask.addColorStop(0.76, "rgba(0, 0, 0, 0.96)");
  vMask.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  tctx.fillStyle = vMask;
  tctx.fillRect(0, 0, clampedTileW, clampedTileH);
  tctx.restore();

  ctx.drawImage(tile, 0, 0);
  ctx.drawImage(tile, clampedTileW, 0);
}

function measureFogTileTarget(
  canvas: HTMLCanvasElement,
): { tileW: number; tileH: number } | null {
  const cssTotalW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (cssTotalW < 4 || cssH < 4) return null;
  const backingTotalW = Math.min(
    FOG_BAND_MAX_WIDTH,
    Math.max(240, Math.round(cssTotalW * 0.5)),
  );
  const tileW = Math.floor(backingTotalW / 2);
  const tileH = Math.min(
    FOG_BAND_MAX_HEIGHT,
    Math.max(48, Math.round(cssH * 0.5)),
  );
  return { tileW, tileH };
}

/**
 * Enqueues painting both seamless fog canvas strips (broad + wisp) on the shared
 * frame-chunked paint queue (strictly capped to 0.5x CSS scale and 1024x128)
 * and returns a cancellation cleanup function.
 */
export function mountDriftingFogBand(
  broadCanvas: HTMLCanvasElement | null,
  wispCanvas: HTMLCanvasElement | null,
  seed: number,
  density: number,
  tone: FogTone,
  paintQueue: PaintQueue,
): () => void {
  const palette = FOG_TONE_PALETTES[tone];
  let lastBroadW = 0;
  let lastBroadH = 0;
  let lastWispW = 0;
  let lastWispH = 0;
  let timerId = 0;
  let cancelBroad: (() => void) | null = null;
  let cancelWisp: (() => void) | null = null;
  // Acceleration off: the drift is paused for good on this tier, so each strip is shown as a static
  // bitmap at the position its animation holds (null on the other tiers).
  const bitmapOf = (canvas: HTMLCanvasElement | null) =>
    canvas
      ? lazySoftwareBitmap(canvas, {
          fill: false,
          dropClass: /sgb-fog-drift-(a|b|rev)/g,
          transform:
            /sgb-fog-drift-(b|rev)/.test(canvas.className) &&
            !window.matchMedia("(prefers-reduced-motion: reduce)").matches
              ? "translate(-50%, 0)"
              : "none",
        })
      : null;
  const broadBitmap = bitmapOf(broadCanvas);
  const wispBitmap = bitmapOf(wispCanvas);
  const thenUpdate = function* (
    steps: Generator<void, void, void>,
    bitmap: ReturnType<typeof bitmapOf>,
  ): Generator<void, void, void> {
    yield* steps;
    bitmap?.update();
  };

  const schedulePaint = () => {
    cancelBroad?.();
    cancelWisp?.();
    cancelBroad = broadCanvas
      ? paintQueue.enqueue(() => {
          cancelBroad = null;
          const dims = measureFogTileTarget(broadCanvas);
          if (!dims) return;
          if (
            Math.abs(dims.tileW - lastBroadW) < 8 &&
            Math.abs(dims.tileH - lastBroadH) < 4
          ) {
            return;
          }
          lastBroadW = dims.tileW;
          lastBroadH = dims.tileH;
          return thenUpdate(
            paintSeamlessFogStripSteps(
              broadCanvas,
              seed,
              density,
              palette.broad,
              dims.tileW,
              dims.tileH,
            ),
            broadBitmap,
          );
        })
      : null;

    cancelWisp = wispCanvas
      ? paintQueue.enqueue(() => {
          cancelWisp = null;
          const dims = measureFogTileTarget(wispCanvas);
          if (!dims) return;
          if (
            Math.abs(dims.tileW - lastWispW) < 8 &&
            Math.abs(dims.tileH - lastWispH) < 4
          ) {
            return;
          }
          lastWispW = dims.tileW;
          lastWispH = dims.tileH;
          return thenUpdate(
            paintSeamlessFogStripSteps(
              wispCanvas,
              seed + 421,
              density * 0.72,
              palette.wisp,
              dims.tileW,
              dims.tileH,
            ),
            wispBitmap,
          );
        })
      : null;
  };

  schedulePaint();

  let ro: ResizeObserver | null = null;
  const observeEl = broadCanvas ?? wispCanvas;
  if (observeEl && typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(schedulePaint, 120);
    });
    ro.observe(observeEl);
  }

  return () => {
    cancelBroad?.();
    cancelWisp?.();
    cancelBroad = null;
    cancelWisp = null;
    if (timerId) window.clearTimeout(timerId);
    ro?.disconnect();
    broadBitmap?.dispose();
    wispBitmap?.dispose();
  };
}

/* ============================================================================
   WATERCOLOR HORIZON PAINT DEFINITIONS (13%–20% TRANSLUCENT WASHES)
   ============================================================================ */

/** Seam 1 (~24%): Far panoramic D02-echoing alpine blue-slate ridge */
export function* paintSeam1FarRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.39],
      [0.14, 0.27],
      [0.26, 0.19],
      [0.39, 0.31],
      [0.54, 0.41],
      [0.69, 0.3],
      [0.82, 0.23],
      [0.93, 0.32],
      [1.0, 0.38],
    ],
    rgb: [96, 132, 154],
    peakAlpha: 0.145,
    noiseAmp: 0.052,
    noiseFreq: 5.5,
    seed: 1031,
    dissolveSpan: 0.66,
    crestRim: true,
  });
}

/** Seam 1 (~24%): Mid mineral-sage ridge with soft feathery distant pines */
export function* paintSeam1MidRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.49],
      [0.12, 0.37],
      [0.24, 0.45],
      [0.4, 0.54],
      [0.56, 0.48],
      [0.71, 0.36],
      [0.86, 0.42],
      [1.0, 0.49],
    ],
    rgb: [74, 114, 102],
    peakAlpha: 0.168,
    noiseAmp: 0.045,
    noiseFreq: 6.4,
    seed: 2087,
    dissolveSpan: 0.56,
    crestRim: true,
  });

  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.02, uEnd: 0.22, count: 16, minH: 17, maxH: 36, sinkPx: 4 },
      { uStart: 0.28, uEnd: 0.44, count: 9, minH: 12, maxH: 24, sinkPx: 4 },
      { uStart: 0.58, uEnd: 0.78, count: 16, minH: 16, maxH: 34, sinkPx: 4 },
      { uStart: 0.82, uEnd: 0.98, count: 12, minH: 18, maxH: 37, sinkPx: 4 },
    ],
    [62, 98, 89],
    0.16,
    2411,
  );
}

/** Seam 1 (~24%): Closer outer-flank sumi-e pine spurs opening a luminous center pass */
export function* paintSeam1NearFlanks(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  const flankMask = (u: number) => {
    const left = clamp(1 - (u - 0.1) / 0.18, 0, 1);
    const right = clamp((u - 0.72) / 0.18, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.5],
      [0.11, 0.57],
      [0.24, 0.67],
      [0.5, 0.78],
      [0.76, 0.66],
      [0.89, 0.55],
      [1.0, 0.48],
    ],
    rgb: [58, 92, 84],
    peakAlpha: 0.18,
    noiseAmp: 0.034,
    noiseFreq: 5.0,
    seed: 3119,
    dissolveSpan: 0.46,
    lateralMask: flankMask,
    crestRim: false,
  });

  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.2, count: 12, minH: 34, maxH: 76, sinkPx: 5 },
      { uStart: 0.8, uEnd: 0.99, count: 13, minH: 36, maxH: 80, sinkPx: 5 },
    ],
    [52, 84, 77],
    0.19,
    3499,
    flankMask,
  );
}

/**
 * Experience outer-flank far plane (~25%–61%):
 * Strictly tucked inside the outer left/right 16% margins so centered text stays 100% open.
 */
export function* paintExperienceMarginFar(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.03) / 0.13, 0, 1);
    const right = clamp((u - 0.84) / 0.13, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.42],
      [0.09, 0.53],
      [0.18, 0.68],
      [0.5, 0.8],
      [0.82, 0.67],
      [0.91, 0.51],
      [1.0, 0.4],
    ],
    rgb: [88, 122, 130],
    peakAlpha: 0.138,
    noiseAmp: 0.038,
    noiseFreq: 4.8,
    seed: 4073,
    dissolveSpan: 0.48,
    lateralMask: outerMarginMask,
    crestRim: false,
  });

  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.006, uEnd: 0.145, count: 9, minH: 38, maxH: 90, sinkPx: 6 },
      { uStart: 0.855, uEnd: 0.994, count: 10, minH: 40, maxH: 94, sinkPx: 6 },
    ],
    [72, 106, 104],
    0.152,
    4391,
    outerMarginMask,
  );
}

/**
 * Experience outer-flank near plane (~25%–61%):
 * Delicate feathered sumi-e pine silhouettes strictly within outer 15% margins.
 */
export function* paintExperienceMarginNear(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.02) / 0.13, 0, 1);
    const right = clamp((u - 0.85) / 0.13, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.52],
      [0.08, 0.61],
      [0.17, 0.74],
      [0.5, 0.83],
      [0.83, 0.72],
      [0.92, 0.59],
      [1.0, 0.5],
    ],
    rgb: [60, 94, 86],
    peakAlpha: 0.16,
    noiseAmp: 0.03,
    noiseFreq: 4.5,
    seed: 5113,
    dissolveSpan: 0.4,
    lateralMask: outerMarginMask,
    crestRim: false,
  });

  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.005, uEnd: 0.132, count: 8, minH: 54, maxH: 120, sinkPx: 7 },
      { uStart: 0.868, uEnd: 0.995, count: 8, minH: 56, maxH: 124, sinkPx: 7 },
    ],
    [52, 84, 77],
    0.19,
    5477,
    outerMarginMask,
  );
}

/** Lower Mountain Horizon (~60%–98%): Far Prussian-slate alpine ridge */
export function* paintBottomFarRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.31],
      [0.16, 0.21],
      [0.32, 0.35],
      [0.48, 0.44],
      [0.64, 0.33],
      [0.8, 0.23],
      [0.92, 0.29],
      [1.0, 0.35],
    ],
    rgb: [76, 110, 134],
    peakAlpha: 0.148,
    noiseAmp: 0.05,
    noiseFreq: 5.2,
    seed: 6197,
    dissolveSpan: 0.66,
    crestRim: true,
  });
}

/** Lower Mountain Horizon (~60%–98%): Mid mineral-sage pine-crested ridge */
export function* paintBottomMidRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.44],
      [0.14, 0.36],
      [0.3, 0.49],
      [0.5, 0.55],
      [0.7, 0.47],
      [0.86, 0.37],
      [1.0, 0.45],
    ],
    rgb: [66, 102, 96],
    peakAlpha: 0.172,
    noiseAmp: 0.043,
    noiseFreq: 6.0,
    seed: 7211,
    dissolveSpan: 0.56,
    crestRim: true,
  });

  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.24, count: 18, minH: 23, maxH: 52, sinkPx: 5 },
      { uStart: 0.28, uEnd: 0.45, count: 11, minH: 15, maxH: 32, sinkPx: 5 },
      { uStart: 0.55, uEnd: 0.72, count: 11, minH: 15, maxH: 33, sinkPx: 5 },
      { uStart: 0.76, uEnd: 0.99, count: 18, minH: 23, maxH: 54, sinkPx: 5 },
    ],
    [56, 88, 84],
    0.17,
    7561,
  );
}

/** Lower Mountain Horizon (~60%–98%): Near outer-margin sumi-e pine silhouettes */
export function* paintBottomNearPines(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Generator<void, void, void> {
  const widePassMask = (u: number) => {
    const left = clamp(1 - (u - 0.14) / 0.22, 0, 1);
    const right = clamp((u - 0.64) / 0.22, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.53],
      [0.15, 0.61],
      [0.32, 0.71],
      [0.5, 0.78],
      [0.68, 0.7],
      [0.85, 0.59],
      [1.0, 0.51],
    ],
    rgb: [52, 82, 82],
    peakAlpha: 0.185,
    noiseAmp: 0.034,
    noiseFreq: 4.8,
    seed: 8317,
    dissolveSpan: 0.46,
    lateralMask: widePassMask,
    crestRim: false,
  });

  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.008, uEnd: 0.27, count: 15, minH: 40, maxH: 102, sinkPx: 6 },
      { uStart: 0.73, uEnd: 0.992, count: 15, minH: 42, maxH: 106, sinkPx: 6 },
    ],
    [46, 74, 75],
    0.2,
    8629,
    widePassMask,
  );
}
