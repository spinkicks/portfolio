"use client";

import React, { startTransition, useEffect, useRef, useState } from "react";
import {
  clamp,
  createFramePaintQueue,
  createSkyCanvasController,
  PAPER_TILE_VAR,
  paintQueueForLayer,
  type PaintQueue,
} from "./galleryBackdrop/kozoAndSkySprites";
import {
  FOG_KEYFRAMES_CSS,
  mountDriftingFogBand,
  mountStaticWatercolorCanvas,
  paintBottomFarRidge,
  paintBottomMidRidge,
  paintBottomNearPines,
  paintExperienceMarginFar,
  paintExperienceMarginNear,
  paintSeam1FarRidge,
  paintSeam1MidRidge,
  paintSeam1NearFlanks,
  type FogTone,
  type WatercolorCanvasPainter,
} from "./galleryBackdrop/watercolorMountains";
import {
  canUseGalleryPaintPool,
  hasGalleryPoolPending,
  whenGalleryPoolIdle,
} from "./galleryBackdrop/galleryPaintPool";
import { getClientGpuTier } from "./gpuTier";
import { loopProbe } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";
import { isFrozen } from "./core/testHooksCore";
import { isWarmupFullSpeed, registerWarmup } from "./core/warmup";

/** Warm-up order (the order the visitor reaches the pipelines): the backdrop bake is at about y 6500. */
const GALLERY_BACKDROP_WARMUP_ORDER = 30;

/* ============================================================================
   LAZY WATERCOLOR RIDGE & SEAMLESS DRIFTING VALLEY FOG SUBCOMPONENTS
   ============================================================================ */

function StaticWatercolorCanvas({
  className,
  paint,
  enabled,
  paintQueue,
}: {
  className?: string;
  paint: WatercolorCanvasPainter;
  enabled: boolean;
  paintQueue: PaintQueue;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!enabled || !layerEnabled("gallery-mountains") || !canvasRef.current) return;
    return mountStaticWatercolorCanvas(canvasRef.current, paint, paintQueue);
  }, [paint, enabled, paintQueue]);

  return (
    <canvas
      ref={canvasRef}
      width={1}
      height={1}
      aria-hidden="true"
      className={className ?? "block h-full w-full"}
    />
  );
}

function DriftingFogBand({
  className,
  style,
  seed,
  density = 0.85,
  reverse = false,
  tone = "kozo",
  enabled,
  paintQueue,
}: {
  className?: string;
  style?: React.CSSProperties;
  seed: number;
  density?: number;
  reverse?: boolean;
  tone?: FogTone;
  enabled: boolean;
  paintQueue: PaintQueue;
}) {
  const broadRef = useRef<HTMLCanvasElement | null>(null);
  const wispRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled || !layerEnabled("gallery-fog")) return;
    return mountDriftingFogBand(
      broadRef.current,
      wispRef.current,
      seed,
      density,
      tone,
      // Under `?perf` its jobs are reported as `gallery-fog:paint:<n>`.
      paintQueueForLayer(paintQueue, "gallery-fog"),
    );
  }, [seed, density, tone, enabled, paintQueue]);

  return (
    <div
      aria-hidden="true"
      data-perf-layer="gallery-fog"
      data-perf-null="gallery-fog"
      style={style}
      className={`pointer-events-none absolute inset-x-0 overflow-hidden select-none ${className ?? ""}`}
    >
      <canvas
        ref={broadRef}
        width={1}
        height={1}
        className={`absolute inset-y-0 left-0 h-full w-[200%] max-w-none ${
          reverse ? "sgb-fog-drift-rev" : "sgb-fog-drift-a"
        }`}
      />
      <canvas
        ref={wispRef}
        width={1}
        height={1}
        className="sgb-fog-drift-b absolute inset-y-0 left-0 h-full w-[200%] max-w-none opacity-85"
      />
    </div>
  );
}

function maskGradientStyle(gradient: string): React.CSSProperties {
  return { maskImage: gradient, WebkitMaskImage: gradient };
}

const GROUND_BACKGROUND = [
  // Whisper-light pale cerulean sky tint along outer upper edges
  "radial-gradient(36% 18% at 0% 9%, rgba(176, 208, 226, 0.22) 0%, rgba(176, 208, 226, 0) 100%)",
  "radial-gradient(38% 18% at 100% 10%, rgba(172, 205, 224, 0.24) 0%, rgba(172, 205, 224, 0) 100%)",
  // Airy sunlit *kōzo* daylight warmth behind More Projects
  "radial-gradient(62% 24% at 78% 7%, rgba(255, 253, 246, 0.72) 0%, rgba(255, 253, 246, 0) 100%)",
  "radial-gradient(50% 20% at 18% 21%, rgba(242, 235, 219, 0.36) 0%, rgba(242, 235, 219, 0) 100%)",
  // Subtle atmospheric alpine valley brightening toward lower pure-white morning fog
  "linear-gradient(180deg, rgba(247, 244, 236, 0) 0%, rgba(247, 244, 236, 0) 64%, rgba(250, 249, 245, 0.45) 82%, rgba(255, 255, 255, 0.85) 94%, #FFFFFF 100%)",
].join(", ");

const TOP_SEAM_MASK =
  "linear-gradient(180deg, rgba(0,0,0,0) 0px, rgba(0,0,0,0.55) 28px, rgba(0,0,0,1) 64px, rgba(0,0,0,1) 100%)";
const PAPER_TILE_MASK =
  "linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 88%, rgba(0,0,0,0) 97%)";
const PAPER_TILE_STYLE: React.CSSProperties = {
  // The baked tile's URL, set on the backdrop root by enqueueKozoAndSkySprites.
  backgroundImage: `var(${PAPER_TILE_VAR})`,
  backgroundRepeat: "repeat",
  backgroundSize: "256px 256px",
  ...maskGradientStyle(PAPER_TILE_MASK),
};

// A CSS mask over canvases costs the GPU an offscreen pass every frame, and with the sky and the
// three ridge bands all masked the Gallery missed frames at 120 Hz. None of the four is masked now.
//
// Sky: the box's fade (in over its top 6%, out between 36% and 56%, confining the atmosphere to
// the open sky above the seam1 hills) is drawn into the sky canvas by renderSkyFrame. The clip
// keeps the rest of the canvas, which is fully transparent, off the GPU.
const SKY_ZONE_CLIP = "inset(0 0 44% 0)";

// Ridge bands (seam1, Experience margins, lower horizon): each used to fade in over its top
// 14-15% and out over its bottom 18-20%.
//   - Nothing is ever painted in a top fade: measured at seven window sizes over the whole parallax
//     range, every ridge and fog band starts below it (closest: the Experience margins, fade over
//     at 87 px, near ridge from 97 px). So that half had no effect.
//   - The bottom fade is drawn by a BandFadeCover right after the band: a still copy of what lies
//     under the band there (page colour, ground, paper) with alpha 1 - fade. Over an opaque still
//     background that gives the same picture, and it is rastered once.
// --f0 / --f1: where a band's bottom fade starts and ends, measured from the backdrop's top
// (they restate the band's own top, height and breakpoints below; change them together).
const BAND_COVER_CSS = `
.sgb-cover{position:absolute;inset:0;z-index:2;background:#F7F4EC;clip-path:inset(var(--f0) 0 calc(100% - var(--f1)) 0)}
.sgb-cover-seam1{--f0:calc(24% + 150px);--f1:calc(24% + 250px)}
.sgb-cover-exp{display:none;--f0:calc(25% + clamp(580px,36%,780px)*.82);--f1:calc(25% + clamp(580px,36%,780px))}
.sgb-cover-bottom{--f0:calc(98% - clamp(580px,38%,700px)*.18);--f1:98%}
@media (min-width:40rem){.sgb-cover-seam1{--f0:calc(24% + 174px);--f1:calc(24% + 290px)}}
@media (min-width:64rem){.sgb-cover-exp{display:block}}
`;
const BAND_COVER_FADE = "linear-gradient(180deg, rgba(0,0,0,0) var(--f0), rgba(0,0,0,1) var(--f1))";

function BandFadeCover({ band }: { band: "seam1" | "exp" | "bottom" }) {
  return (
    <div className={`sgb-cover sgb-cover-${band}`} style={maskGradientStyle(BAND_COVER_FADE)}>
      <div className="absolute inset-0" style={{ background: GROUND_BACKGROUND }} />
      <div className="absolute inset-0 opacity-[0.84]" style={PAPER_TILE_STYLE} />
    </div>
  );
}

const EXP_FOG_LATERAL_MASK =
  "linear-gradient(90deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.7) 14%, rgba(0,0,0,0.12) 28%, rgba(0,0,0,0.12) 72%, rgba(0,0,0,0.7) 86%, rgba(0,0,0,0.95) 100%)";
const BOTTOM_WHITE_HANDOFF_BG =
  "linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.24) 28%, rgba(255, 255, 255, 0.68) 58%, rgba(255, 255, 255, 0.94) 84%, #FFFFFF 95%, #FFFFFF 100%)";

/* ============================================================================
   MAIN COMPONENT: StudioGalleryBackdrop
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

  const [paintQueue] = useState<PaintQueue>(() => createFramePaintQueue());
  const [assetsReady, setAssetsReady] = useState(false);
  const backdropInViewRef = useRef(false);
  const lastWheelAtRef = useRef(0);
  /** True once the visitor is near enough that the queue must run on its own (not paced by the warm-up). */
  const approachedRef = useRef(false);

  // Cancel any remaining queued paints on unmount
  useEffect(() => () => paintQueue.clear(), [paintQueue]);

  // Effect 0: Defer kōzo paper tile + all 20 backdrop canvases until within 120px of viewport
  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;
    if (typeof IntersectionObserver === "undefined") {
      const id = window.requestAnimationFrame(() => setAssetsReady(true));
      return () => window.cancelAnimationFrame(id);
    }
    const approachIo = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          approachedRef.current = true;
          // The visitor is here: stop pacing the bake with the warm-up and let the queue run itself.
          paintQueue.setDriven(false);
          setAssetsReady(true);
          approachIo.disconnect();
        }
      },
      { rootMargin: "420px 0px", threshold: 0 },
    );
    approachIo.observe(rootEl);
    return () => approachIo.disconnect();
  }, [paintQueue]);

  // Warm-up: mount and bake the whole backdrop (20 canvases, paper tile, sky sprites) in idle
  // slices long before the visitor scrolls here, so the entry costs no bake. The queue is
  // driven step by step from the scheduler's slices; if the visitor arrives first, the
  // approach observer above hands the queue back to its own frame loop.
  useEffect(() => {
    if (!layerEnabled("gallery-mountains") && !layerEnabled("gallery-fog") && !layerEnabled("gallery-sky")) {
      return;
    }
    return registerWarmup(
      "gallery-backdrop",
      async (ctx) => {
        const offThread = getClientGpuTier() !== "software" && canUseGalleryPaintPool();
        if (!approachedRef.current) paintQueue.setDriven(true);
        // Under the loader, mount immediately without transition deferral; during live browsing keep interruptible transition.
        if (isWarmupFullSpeed()) {
          setAssetsReady(true);
        } else {
          startTransition(() => setAssetsReady(true));
        }
        // On GPU tiers, the 20 mountain/fog canvases paint in parallel OffscreenCanvas workers,
        // so hand off immediately instead of blocking downstream warm-ups.
        if (offThread) ctx.handoff();
        // React commits the state and the effects enqueue the worker / sky-sprite bake jobs.
        for (let i = 0; i < 40 && !paintQueue.hasPending() && !hasGalleryPoolPending(); i++) {
          if (!offThread) await ctx.checkpoint();
          await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
        }
        const poolDone = offThread ? whenGalleryPoolIdle() : Promise.resolve();
        while (paintQueue.hasPending() && !approachedRef.current) {
          await ctx.checkpoint();
          if (approachedRef.current) break;
          paintQueue.runStep();
        }
        if (!approachedRef.current) paintQueue.setDriven(false);
        // Arrived mid-bake: the queue now runs itself; wait for both sky queue and worker pool.
        while (paintQueue.hasPending()) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
        }
        await poolDone;
      },
      GALLERY_BACKDROP_WARMUP_ORDER
    );
  }, [paintQueue]);

  // Pause queued backdrop canvas flushes briefly (~95ms) during active wheel bursts
  // so Zone 4 (StudioFeaturedH2 horizontal runway) sees zero mid-scroll flush LoAFs.
  useEffect(() => {
    const onWheel = () => {
      lastWheelAtRef.current = performance.now();
      if (!paintQueue.hasPending()) return;
      paintQueue.deferFor(95, backdropInViewRef.current ? 240 : undefined);
    };
    const onScroll = () => {
      if (!paintQueue.hasPending()) return;
      if (!backdropInViewRef.current) {
        paintQueue.deferFor(95);
      }
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
    };
  }, [paintQueue]);

  // If approach triggered mid-wheel burst, immediately yield the first flush by 95ms
  useEffect(() => {
    if (!assetsReady || !paintQueue.hasPending()) return;
    if (performance.now() - lastWheelAtRef.current < 95) {
      paintQueue.deferFor(95, backdropInViewRef.current ? 240 : undefined);
    }
  }, [assetsReady, paintQueue]);

  // Effect 1: Lazy-baked 256x256 kōzo tile + 60 Hz DPR=1.0 Sticky Sky Canvas2D + IntersectionObservers
  useEffect(() => {
    if (!assetsReady) return;
    const rootEl = rootRef.current;
    const canvas = skyCanvasRef.current;
    if (!rootEl || !canvas) return;

    const skySentinelEl = skySentinelRef.current;
    const controller = createSkyCanvasController({
      rootEl,
      backdropEl: backdropRef.current,
      skySentinelEl,
      canvas,
      getPaperHostEl: () => backdropRef.current,
      paintQueue,
    });
    if (!controller) return;

    let skyIo: IntersectionObserver | null = null;
    let rootIo: IntersectionObserver | null = null;
    // Nothing of the sky shows below 56% of its box (SKY_ZONE_CLIP), so the sky loop only needs to
    // run while that upper part is on screen. A marker spanning it is observed instead of the box.
    let skyMarker: HTMLDivElement | null = null;
    if (skySentinelEl) {
      skyMarker = document.createElement("div");
      skyMarker.setAttribute("aria-hidden", "true");
      skyMarker.style.cssText =
        "position:absolute;left:0;top:0;width:1px;height:56%;pointer-events:none;visibility:hidden";
      skySentinelEl.appendChild(skyMarker);
    }
    if (typeof IntersectionObserver !== "undefined") {
      skyIo = new IntersectionObserver(
        (entries) => controller.setSkyInView(Boolean(entries[0]?.isIntersecting)),
        // Zero top rootMargin ensures Sky2D pauses immediately before Recognition enters
        { rootMargin: "0px 0px 120px 0px", threshold: 0 },
      );
      skyIo.observe(skyMarker ?? skySentinelEl ?? rootEl);

      rootIo = new IntersectionObserver(
        (entries) => {
          const nextInView = Boolean(entries[0]?.isIntersecting);
          backdropInViewRef.current = nextInView;
          controller.setBackdropInView(nextInView);
        },
        // Strict 0px margin ensures sgb-paused pauses all CSS fog animations when offscreen above OR below
        { rootMargin: "0px", threshold: 0 },
      );
      rootIo.observe(rootEl);
    }

    return () => {
      backdropInViewRef.current = false;
      skyMarker?.remove();
      skyIo?.disconnect();
      rootIo?.disconnect();
      controller.dispose();
    };
  }, [assetsReady, paintQueue]);

  // Effect 2: Zero-layout-thrash, self-sleeping GPU vertical scroll parallax for mountain & pine strata
  useEffect(() => {
    if (!assetsReady || !layerEnabled("gallery-mountains")) return;
    const rootEl = rootRef.current;
    if (!rootEl) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    let inView = false;

    // Pronounced ~2.5x–3.2x differential depth separation across far/mid/near mountain & pine strata
    const slots: ParallaxSlot[] = [
      { anchor: seam1AnchorRef.current, layer: seam1FarRef.current, travelPx: -28 },
      { anchor: seam1AnchorRef.current, layer: seam1MidRef.current, travelPx: 68 },
      { anchor: seam1AnchorRef.current, layer: seam1NearRef.current, travelPx: 126 },
      { anchor: expAnchorRef.current, layer: expFarRef.current, travelPx: -36 },
      { anchor: expAnchorRef.current, layer: expNearRef.current, travelPx: 118 },
      { anchor: bottomAnchorRef.current, layer: bottomFarRef.current, travelPx: -30 },
      { anchor: bottomAnchorRef.current, layer: bottomMidRef.current, travelPx: 70 },
      { anchor: bottomAnchorRef.current, layer: bottomNearRef.current, travelPx: 132 },
    ];

    const currentY = new Float32Array(slots.length);
    const targetY = new Float32Array(slots.length);
    const slotRelCenterY = new Float64Array(slots.length);
    const slotActive = new Uint8Array(slots.length);
    let rafId = 0;
    let lastTime = 0;

    // Cached document-space geometry: updated ONLY on mount, ResizeObserver, resize, and IO wake
    const layout = { vh: 900, containerTop: 0, containerHeight: 1600 };

    const measureLayout = () => {
      const scrollY = window.scrollY;
      const vh = Math.max(window.innerHeight || 900, 1);
      const rootRect = rootEl.getBoundingClientRect();
      layout.vh = vh;
      layout.containerTop = rootRect.top + scrollY;
      layout.containerHeight = Math.max(rootRect.height, rootEl.offsetHeight);

      const anchorOffsets = new Map<HTMLDivElement, { relCenterY: number; active: boolean }>();
      for (let i = 0; i < slots.length; i++) {
        const anchor = slots[i].anchor;
        if (!anchor) {
          slotRelCenterY[i] = 0;
          slotActive[i] = 0;
          continue;
        }
        let cached = anchorOffsets.get(anchor);
        if (!cached) {
          const rect = anchor.getBoundingClientRect();
          cached = {
            relCenterY: rect.top - rootRect.top + rect.height * 0.5,
            active: rect.height > 0,
          };
          anchorOffsets.set(anchor, cached);
        }
        slotRelCenterY[i] = cached.relCenterY;
        slotActive[i] = cached.active ? 1 : 0;
      }
      return rootRect;
    };

    // Acceleration off: the strata move as plain painted content of their group (a 2D transform
    // keeps each out of its own compositor layer, which the CPU compositor would blend per frame),
    // and only the groups near the viewport are written.
    const softwareTier = getClientGpuTier() === "software";
    const commitAll = () => {
      const nearTop = window.scrollY - layout.containerTop - layout.vh * 1.5;
      const nearBottom = window.scrollY - layout.containerTop + layout.vh * 2.5;
      for (let i = 0; i < slots.length; i++) {
        const el = slots[i].layer;
        if (!el || (!slotActive[i] && !reducedMotion)) continue;
        if (softwareTier && (slotRelCenterY[i] < nearTop || slotRelCenterY[i] > nearBottom)) continue;
        const y = reducedMotion ? 0 : currentY[i];
        el.style.transform = softwareTier
          ? `translate(0px, ${y.toFixed(2)}px)`
          : `translate3d(0px, ${y.toFixed(2)}px, 0)`;
      }
    };

    // Pure window.scrollY arithmetic against cached containerTop/containerHeight -> ZERO forced layouts
    const computeTargets = (snap = false) => {
      if (layout.containerHeight <= 0) return;
      const localScroll = window.scrollY - layout.containerTop;
      const halfVh = layout.vh * 0.5;
      const normSpan = Math.max(layout.vh * 0.85, 1);

      for (let i = 0; i < slots.length; i++) {
        if (!slotActive[i] || reducedMotion) {
          targetY[i] = 0;
          if (snap) currentY[i] = 0;
          continue;
        }
        const desired = clamp((slotRelCenterY[i] - localScroll - halfVh) / normSpan, -1, 1) * slots[i].travelPx;
        targetY[i] = desired;
        if (snap) currentY[i] = desired;
      }
      if (snap) commitAll();
    };

    const tickProbe = loopProbe({ id: "gallery-mountains:parallax", layer: "gallery-mountains" });
    const stopParallax = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
      tickProbe.setActive(false);
    };

    const tick = (now: number) => {
      const t0 = tickProbe.begin();
      rafId = 0;
      if (reducedMotion || !inView || document.hidden) {
        lastTime = 0;
        tickProbe.setActive(false);
        tickProbe.end(t0, false);
        return;
      }
      const dt = lastTime > 0 ? Math.min((now - lastTime) * 0.001, 0.05) : 0.016;
      lastTime = now;
      // `?freeze` (P0-05): the parallax spring snaps to its target.
      const alpha = isFrozen() ? 1 : 1 - Math.exp(-dt * 11.5);

      let maxDelta = 0;
      for (let i = 0; i < slots.length; i++) {
        if (!slotActive[i]) continue;
        currentY[i] += (targetY[i] - currentY[i]) * alpha;
        const absD = Math.abs(targetY[i] - currentY[i]);
        if (absD > maxDelta) maxDelta = absD;
      }
      if (maxDelta < 0.06) {
        for (let i = 0; i < slots.length; i++) currentY[i] = targetY[i];
        commitAll();
        lastTime = 0;
        tickProbe.setActive(false);
        tickProbe.end(t0, true);
        return; // Sleep at 0% CPU once scroll parallax settles
      }
      commitAll();
      rafId = window.requestAnimationFrame(tick);
      tickProbe.end(t0, true);
    };

    const onScroll = () => {
      if (reducedMotion || !inView || document.hidden) return;
      computeTargets(false);
      if (!rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(tick);
        tickProbe.setActive(true);
      }
    };

    const handleRelayout = () => {
      measureLayout();
      if (inView || reducedMotion) computeTargets(true);
    };

    const onVisibilityChange = () => {
      if (document.hidden) stopParallax();
      else if (inView && !reducedMotion) {
        measureLayout();
        computeTargets(true);
      }
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) stopParallax();
      computeTargets(true);
    };

    const initialRootRect = measureLayout();
    inView = initialRootRect.bottom >= -220 && initialRootRect.top <= layout.vh + 220;
    if (inView || reducedMotion) computeTargets(true);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(handleRelayout);
      ro.observe(rootEl);
    }

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          if (!inView) stopParallax();
          else if (!reducedMotion && !document.hidden) {
            measureLayout();
            computeTargets(true);
          }
        },
        { rootMargin: "220px 0px 220px 0px", threshold: 0 },
      );
      io.observe(rootEl);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", handleRelayout, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      stopParallax();
      ro?.disconnect();
      io?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", handleRelayout);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, [assetsReady]);

  return (
    <div
      ref={rootRef}
      data-zone="gallery"
      data-no-nested-scroll="true"
      className="pointer-events-auto relative z-[1] w-full overflow-x-clip bg-[#F7F4EC]"
    >
      <style>{FOG_KEYFRAMES_CSS + BAND_COVER_CSS}</style>

      {/* Continuous multi-zone natural atmosphere backdrop (pointer-events-none) */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        className="sgb-root sgb-paused pointer-events-none absolute inset-0 z-0 overflow-x-clip select-none"
      >
        {/* Zone 1 & 2 Ground: Exact #F7F4EC top handoff -> sunlit kōzo sky -> #FFFFFF bottom */}
        <div
          className="absolute inset-0 z-0"
          style={{ background: GROUND_BACKGROUND, ...maskGradientStyle(TOP_SEAM_MASK) }}
        />

        {/* Lazy-baked seamless 256x256 *kōzo* mulberry washi paper fiber tile (0ms/frame) */}
        <div className="absolute inset-0 z-0 opacity-[0.84]" style={PAPER_TILE_STYLE} />

        {/* Zone 2 Animated Layer: Sticky 60 Hz DPR=1.0 Upper Sky Canvas2D (strictly behind hills, pauses before Recognition) */}
        <div
          ref={skySentinelRef}
          className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[38%] overflow-x-clip"
          style={{ clipPath: SKY_ZONE_CLIP }}
        >
          <div className="sticky top-0 h-lvh w-full overflow-hidden">
            <canvas ref={skyCanvasRef} width={1} height={1} className="block h-full w-full" />
          </div>
        </div>

        {/* Zone 3A: Distant watercolor mountain horizon seam (~24% down, layered in front of upper sky) */}
        <div
          ref={seam1AnchorRef}
          className="pointer-events-none absolute inset-x-0 top-[24%] z-[2] h-[500px] -translate-y-1/2 overflow-hidden sm:h-[580px]"
        >
          <div ref={seam1FarRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[56px] h-[440px] sm:h-[480px]">
            <StaticWatercolorCanvas paint={paintSeam1FarRidge} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <DriftingFogBand seed={8893} density={0.86} reverse tone="kozo" enabled={assetsReady} paintQueue={paintQueue} className="top-[205px] h-[175px]" />
          <div ref={seam1MidRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[74px] h-[430px] sm:h-[470px]">
            <StaticWatercolorCanvas paint={paintSeam1MidRidge} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <div ref={seam1NearRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[90px] h-[420px] sm:h-[460px]">
            <StaticWatercolorCanvas paint={paintSeam1NearFlanks} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <DriftingFogBand seed={9011} density={0.94} tone="kozo" enabled={assetsReady} paintQueue={paintQueue} className="bottom-[44px] h-[205px]" />
        </div>
        <BandFadeCover band="seam1" />

        {/* Zone 3B: Outer-flank misty pine margins (~25%–61%, beside Experience) */}
        <div
          ref={expAnchorRef}
          className="pointer-events-none absolute inset-x-0 top-[25%] z-[2] hidden h-[36%] min-h-[580px] max-h-[780px] overflow-hidden lg:block"
        >
          <div ref={expFarRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[48px] h-[76%] min-h-[430px]">
            <StaticWatercolorCanvas paint={paintExperienceMarginFar} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <div ref={expNearRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[104px] h-[72%] min-h-[410px]">
            <StaticWatercolorCanvas paint={paintExperienceMarginNear} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <DriftingFogBand
            seed={9241}
            density={0.68}
            reverse
            tone="kozo"
            enabled={assetsReady}
            paintQueue={paintQueue}
            className="bottom-[34px] h-[175px]"
            style={maskGradientStyle(EXP_FOG_LATERAL_MASK)}
          />
        </div>
        <BandFadeCover band="exp" />

        {/* Zone 3C: Lower mountain horizon (~60%–98%, cradling Recognition) */}
        <div
          ref={bottomAnchorRef}
          className="pointer-events-none absolute inset-x-0 bottom-[2%] z-[2] h-[38%] min-h-[580px] max-h-[700px] overflow-hidden"
        >
          <div ref={bottomFarRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[60px] h-[78%] min-h-[460px]">
            <StaticWatercolorCanvas paint={paintBottomFarRidge} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <DriftingFogBand seed={9377} density={0.86} reverse tone="mist" enabled={assetsReady} paintQueue={paintQueue} className="top-[215px] h-[175px]" />
          <div ref={bottomMidRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[84px] h-[76%] min-h-[450px]">
            <StaticWatercolorCanvas paint={paintBottomMidRidge} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <div ref={bottomNearRef} data-perf-null="gallery-mountains" className="sgb-parallax-layer absolute inset-x-0 top-[104px] h-[74%] min-h-[440px]">
            <StaticWatercolorCanvas paint={paintBottomNearPines} enabled={assetsReady} paintQueue={paintQueue} />
          </div>
          <DriftingFogBand seed={9511} density={0.94} tone="mist" enabled={assetsReady} paintQueue={paintQueue} className="bottom-[26px] h-[220px]" />
        </div>
        <BandFadeCover band="bottom" />

        {/* Zone 4: Bottom handoff into editorial section (92% -> 100%, pure #FFFFFF seam) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-[180px] sm:h-[210px]">
          <DriftingFogBand
            seed={9733}
            density={0.82}
            tone="white"
            enabled={assetsReady}
            paintQueue={paintQueue}
            className="bottom-[42px] h-[145px] opacity-85"
          />
          <div
            className="absolute inset-x-0 bottom-0 h-[150px] sm:h-[180px]"
            style={{ background: BOTTOM_WHITE_HANDOFF_BG }}
          />
        </div>
      </div>

      {/* Foreground gallery content layered cleanly above multi-zone atmosphere */}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
