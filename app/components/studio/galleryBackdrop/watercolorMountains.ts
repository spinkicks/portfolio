import { type PaintQueue } from "./kozoAndSkySprites";
import {
  applyBottomMistFeather,
  FOG_BAND_MAX_HEIGHT,
  FOG_BAND_MAX_WIDTH,
  PAINTER_TO_RIDGE_ID,
  paintBottomFarRidge,
  paintBottomMidRidge,
  paintBottomNearPines,
  paintExperienceMarginFar,
  paintExperienceMarginNear,
  paintPineGroves,
  paintPineGrovesSteps,
  paintSeam1FarRidge,
  paintSeam1MidRidge,
  paintSeam1NearFlanks,
  paintSeamlessFogStrip,
  paintSeamlessFogStripSteps,
  paintWatercolorRidge,
  paintWatercolorRidgeSteps,
  runToEnd,
  setGallerySeedHash,
  STATIC_WATERCOLOR_MAX_WIDTH,
  drawSumiPine,
  type PineGroveSpec,
  type WatercolorCanvasPainter,
  type WatercolorRidgeOptions,
} from "./galleryPaintCore";
import {
  canUseGalleryPaintPool,
  submitGalleryPaintJob,
} from "./galleryPaintPool";
import { seedMix } from "../core/testHooksCore";
import { getClientGpuTier } from "../gpuTier";
import { lazySoftwareBitmap } from "../softwareCanvasBitmapLazy";

export {
  applyBottomMistFeather,
  drawSumiPine,
  paintBottomFarRidge,
  paintBottomMidRidge,
  paintBottomNearPines,
  paintExperienceMarginFar,
  paintExperienceMarginNear,
  paintPineGroves,
  paintPineGrovesSteps,
  paintSeam1FarRidge,
  paintSeam1MidRidge,
  paintSeam1NearFlanks,
  paintSeamlessFogStrip,
  paintSeamlessFogStripSteps,
  paintWatercolorRidge,
  paintWatercolorRidgeSteps,
  runToEnd,
  type PineGroveSpec,
  type WatercolorCanvasPainter,
  type WatercolorRidgeOptions,
};

/* ============================================================================
   PART 3: WATERCOLOR ALPINE RIDGES, SUMI-E PINES & SEAMLESS VALLEY FOG (B3)
   Painted in parallel OffscreenCanvas workers on GPU tiers (zero main-thread
   bake cost, responsive exact backing dimensions) and via frame-chunked main
   queue on software tier. GPU-composited via translate3d only on scroll.
   ============================================================================ */

function drawBitmapToCanvas(canvas: HTMLCanvasElement, bitmap: ImageBitmap): void {
  if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
  }
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
  }
  bitmap.close();
}

/**
 * Mounts ResizeObserver-backed rendering for a static watercolor ridge/pine canvas,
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
  let disposed = false;
  let gen = 0;

  // Acceleration off: a painted ridge is shown as a bitmap in the layer's tiles instead of as its
  // own compositor layer (null on the other tiers).
  const isSoftware = getClientGpuTier() === "software";
  const bitmap = lazySoftwareBitmap(canvas);
  const ridgeId = PAINTER_TO_RIDGE_ID.get(paint);

  const renderMainSteps = function* (
    cssW: number,
    cssH: number,
    backingW: number,
    backingH: number,
  ): Generator<void, void, void> {
    setGallerySeedHash(seedMix(0) >>> 0);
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
    cancelQueued = null;
    if (disposed) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const cssW = Math.max(320, Math.round(rect.width));
    const cssH = Math.max(120, Math.round(rect.height));
    if (Math.abs(cssW - lastW) < 4 && Math.abs(cssH - lastH) < 4) return;
    lastW = cssW;
    lastH = cssH;

    // Strictly cap backing dimensions to dpr=1.0 and maxWidth=960 (soft washes upscale cleanly)
    const scale =
      cssW > STATIC_WATERCOLOR_MAX_WIDTH
        ? STATIC_WATERCOLOR_MAX_WIDTH / cssW
        : 1;
    const backingW = Math.max(1, Math.round(cssW * scale));
    const backingH = Math.max(1, Math.round(cssH * scale));

    if (!isSoftware && ridgeId && canUseGalleryPaintPool()) {
      const myGen = ++gen;
      void submitGalleryPaintJob({
        type: "paintRidge",
        ridgeId,
        cssW,
        cssH,
        backingW,
        backingH,
        seedHash: seedMix(0) >>> 0,
      }).then((bmp) => {
        if (disposed || myGen !== gen) {
          bmp?.close();
          return;
        }
        if (bmp) {
          drawBitmapToCanvas(canvas, bmp);
          bitmap?.update();
        } else {
          cancelQueued = paintQueue.enqueue(() => {
            cancelQueued = null;
            return renderMainSteps(cssW, cssH, backingW, backingH);
          });
        }
      });
      return;
    }

    cancelQueued = paintQueue.enqueue(() => {
      cancelQueued = null;
      return renderMainSteps(cssW, cssH, backingW, backingH);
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
    disposed = true;
    gen++;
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
 * Mounts ResizeObserver-backed seamless fog canvas strips (broad + wisp),
 * offloading to `galleryPaintPool` on GPU tiers and using `paintQueue` on software tier.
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
  const isSoftware = getClientGpuTier() === "software";
  let lastBroadW = 0;
  let lastBroadH = 0;
  let lastWispW = 0;
  let lastWispH = 0;
  let timerId = 0;
  let cancelBroad: (() => void) | null = null;
  let cancelWisp: (() => void) | null = null;
  let disposed = false;
  let gen = 0;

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
    setGallerySeedHash(seedMix(0) >>> 0);
    yield* steps;
    bitmap?.update();
  };

  const paintStrip = (
    canvas: HTMLCanvasElement,
    stripSeed: number,
    stripDensity: number,
    tint: readonly [number, number, number],
    tileW: number,
    tileH: number,
    bitmap: ReturnType<typeof bitmapOf>,
    myGen: number,
    setCancel: (fn: (() => void) | null) => void,
  ) => {
    if (!isSoftware && canUseGalleryPaintPool()) {
      void submitGalleryPaintJob({
        type: "paintFog",
        seed: stripSeed,
        density: stripDensity,
        tint,
        tileW,
        tileH,
        seedHash: seedMix(0) >>> 0,
      }).then((bmp) => {
        if (disposed || myGen !== gen) {
          bmp?.close();
          return;
        }
        if (bmp) {
          drawBitmapToCanvas(canvas, bmp);
          bitmap?.update();
        } else {
          setCancel(
            paintQueue.enqueue(() => {
              setCancel(null);
              return thenUpdate(
                paintSeamlessFogStripSteps(canvas, stripSeed, stripDensity, tint, tileW, tileH),
                bitmap,
              );
            }),
          );
        }
      });
      return;
    }

    setCancel(
      paintQueue.enqueue(() => {
        setCancel(null);
        return thenUpdate(
          paintSeamlessFogStripSteps(canvas, stripSeed, stripDensity, tint, tileW, tileH),
          bitmap,
        );
      }),
    );
  };

  const schedulePaint = () => {
    cancelBroad?.();
    cancelWisp?.();
    cancelBroad = null;
    cancelWisp = null;
    if (disposed) return;
    const myGen = ++gen;

    if (broadCanvas) {
      const dims = measureFogTileTarget(broadCanvas);
      if (
        dims &&
        (Math.abs(dims.tileW - lastBroadW) >= 8 || Math.abs(dims.tileH - lastBroadH) >= 4)
      ) {
        lastBroadW = dims.tileW;
        lastBroadH = dims.tileH;
        paintStrip(
          broadCanvas,
          seed,
          density,
          palette.broad,
          dims.tileW,
          dims.tileH,
          broadBitmap,
          myGen,
          (fn) => {
            cancelBroad = fn;
          },
        );
      }
    }

    if (wispCanvas) {
      const dims = measureFogTileTarget(wispCanvas);
      if (
        dims &&
        (Math.abs(dims.tileW - lastWispW) >= 8 || Math.abs(dims.tileH - lastWispH) >= 4)
      ) {
        lastWispW = dims.tileW;
        lastWispH = dims.tileH;
        paintStrip(
          wispCanvas,
          seed + 419,
          density * 0.72,
          palette.wisp,
          dims.tileW,
          dims.tileH,
          wispBitmap,
          myGen,
          (fn) => {
            cancelWisp = fn;
          },
        );
      }
    }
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
    disposed = true;
    gen++;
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
