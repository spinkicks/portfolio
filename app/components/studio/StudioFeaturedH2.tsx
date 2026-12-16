"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getClientGpuTier } from "./gpuTier";
import { lazySoftwareBitmap } from "./softwareCanvasBitmapLazy";
import { loopProbe } from "./core/perfProbe";
import { refreshScrollOffset, scrollOffsetAt } from "./core/scrollOffset";
import { layerEnabled, nullDraw } from "./core/testHooks";
import { frameDt, layerNull } from "./core/testHooksCore";
import { declareWarmup } from "./core/warmup";
import {
  ATMOS_MIN_INTERVAL_MS,
  ATMOS_RENDER_SCALE,
  KOZO_TILE_SIZE,
  SKY_RIBBONS,
  SKY_SWALLOWS,
  bakeNextAtmosphereStep,
  clamp,
  getCachedAtmosphereAssets,
  getCachedKozoTileUrl,
  getSharedKozoTileUrlAsync,
  positiveMod,
  type AtmosphereAssets,
} from "./featuredH2/skyAtmosphere";
import type { SheetVisibilityStore } from "./featuredH2/DitherHelixCarousel";
import { carouselWorks, gridWorks, type ProtoProject } from "./studioData";

const DitherHelixCarousel = dynamic(
  () => import("./featuredH2/DitherHelixCarousel"),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden="true"
        className="h-[60vh] min-h-[430px] max-h-[760px] w-full md:h-[min(74vh,760px)]"
      />
    ),
  },
);

const ProjectZoomShowcase = dynamic(
  () => import("./featuredH2/ProjectZoomShowcase"),
  { ssr: false },
);

const subscribeNoop = () => () => {};
const getSheetEnabled = () => layerEnabled("projects-sheet");
const getServerTrue = () => true;

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

function createSheetVisibilityStore(): SheetVisibilityStore & {
  set: (next: boolean) => void;
} {
  let value = false;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    set: (next) => {
      if (next === value) return;
      value = next;
      for (const cb of subs) cb();
    },
  };
}

/**
 * Revamped Projects section: keeps the slanted +15deg B6 Dawn Sky -> Kozo Washi
 * sheet entrance & swallows atmosphere, splits into the 3D DitherHelixCarousel
 * (left) for image-backed projects + a minimal 2-column hairline grid (right)
 * for text-only works, and launches a full-screen showcase on click.
 */
export default function StudioFeaturedH2() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const paperTileRef = useRef<HTMLDivElement | null>(null);
  const atmosCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const sheetVisibility = useMemo(() => createSheetVisibilityStore(), []);
  const sheetLocked = useMemo(() => createSheetVisibilityStore(), []);
  const sheetEnabled = useSyncExternalStore(
    subscribeNoop,
    getSheetEnabled,
    getServerTrue,
  );
  const [zoomState, setZoomState] = useState<{
    project: ProtoProject;
    sourceRect: DOMRect | null;
  } | null>(null);

  const handleOpenProject = useCallback(
    (project: ProtoProject, sourceRect: DOMRect | null) => {
      setZoomState({ project, sourceRect });
    },
    [],
  );

  const handleCloseProject = useCallback(() => {
    setZoomState(null);
  }, []);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const viewportEl = viewportRef.current;
    const sheetEl = sheetRef.current;
    const atmosCanvas = atmosCanvasRef.current;
    const sheetOn = layerEnabled("projects-sheet");
    const skyOn = layerEnabled("projects-sky");
    if (!sectionEl || !viewportEl || !sheetEl || !atmosCanvas || !(sheetOn || skyOn)) {
      return;
    }
    const isSoftware = getClientGpuTier() === "software";
    if (sheetOn && (!isSoftware || layerNull("projects-sheet"))) {
      declareWarmup("projects-helix");
    }

    const atmosCtx = skyOn ? atmosCanvas.getContext("2d", { alpha: true }) : null;
    const nullSky = layerNull("projects-sky");
    const atmosScale = isSoftware ? 0.5 : ATMOS_RENDER_SCALE;
    const atmosBitmap = skyOn ? lazySoftwareBitmap(atmosCanvas) : null;

    let assets: AtmosphereAssets | null = getCachedAtmosphereAssets();
    let kozoTileRequested = false;
    let kozoTileApplied = false;
    let disposed = false;
    let chunkIdleId = 0;
    let chunkRafId = 0;

    const metrics = {
      isDesktop: false,
      vw: 1440,
      vh: 900,
      sheetH: 900,
      sectionTop: 0,
      sectionHeight: 1,
    };

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    let prefersReducedMotion = reducedMotionQuery.matches;
    let lastMeasuredVw = window.innerWidth || 0;
    let stableVh = Math.max(1, window.innerHeight);

    let isNearViewport = false;
    let isInViewport = false;
    let sheetVisible = false;
    let lastPIn = 0;
    let lastScrolledPastTop = -9999;
    let lastSheetVisible: boolean | null = null;
    let lastSheetTransform = "INIT";
    let lastSheetWillChange = false;

    let scrollRafId = 0;
    let atmosRafId = 0;
    let lastAtmosMs = 0;
    let atmosElapsedSec = 0;
    let atmosHasPainted = false;

    const cancelPendingAssetBake = () => {
      if (chunkIdleId && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(chunkIdleId);
        chunkIdleId = 0;
      }
      if (chunkRafId) {
        window.cancelAnimationFrame(chunkRafId);
        chunkRafId = 0;
      }
    };

    const syncAtmosCanvasSize = () => {
      const canvasH = metrics.isDesktop ? metrics.vh : metrics.sheetH;
      const targetW = Math.max(1, Math.round(metrics.vw * atmosScale));
      const targetH = Math.max(1, Math.round(canvasH * atmosScale));
      if (atmosCanvas.width !== targetW || atmosCanvas.height !== targetH) {
        atmosCanvas.width = targetW;
        atmosCanvas.height = targetH;
        atmosHasPainted = false;
      }
    };

    const syncSectionBoundsFromRect = (rect: DOMRectReadOnly) => {
      metrics.sectionTop = rect.top + window.scrollY;
      metrics.sectionHeight = Math.max(1, rect.height);
    };

    const getScrollKinematics = (frameTime?: number) => {
      const scrolledPastTop = scrollOffsetAt(frameTime) - metrics.sectionTop;
      const enterSpan = metrics.vh / 1.12;
      const pIn = clamp(scrolledPastTop / enterSpan, 0, 1);
      return { scrolledPastTop, pIn };
    };

    const renderAtmosphereFrame = (timeSec: number) => {
      if (!atmosCtx || !assets) return;

      const { vw, vh, isDesktop } = metrics;
      const canvasH = isDesktop ? vh : metrics.sheetH;
      const expectedW = Math.max(1, Math.round(vw * atmosScale));
      const expectedH = Math.max(1, Math.round(canvasH * atmosScale));
      if (atmosCanvas.width !== expectedW || atmosCanvas.height !== expectedH) {
        syncAtmosCanvasSize();
      }
      const scaleX = atmosCanvas.width / Math.max(1, vw);
      const scaleY = atmosCanvas.height / Math.max(1, canvasH);
      atmosCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      atmosCtx.clearRect(0, 0, vw, canvasH);
      if (nullSky) {
        nullDraw(atmosCtx);
        atmosHasPainted = true;
        return;
      }

      const viewportScale = clamp(vw / 1440, 0.68, 1.08);
      const animT = prefersReducedMotion ? 0 : timeSec;

      for (let i = 0; i < SKY_RIBBONS.length; i++) {
        const rib = SKY_RIBBONS[i];
        const sprite = assets.ribbonSprites[`${rib.variant}:${rib.palette}`];
        if (!sprite) continue;
        const drawW = sprite.logicalW * rib.scale * viewportScale;
        const drawH = sprite.logicalH * rib.scale * viewportScale;
        const screenY = rib.yFrac * canvasH - drawH * 0.5;
        const wrapMargin = 140;
        const wrapSpan = vw + drawW + wrapMargin * 2;
        const rawX = rib.startXFrac * vw + animT * rib.vx;
        const screenX =
          positiveMod(rawX + drawW + wrapMargin, wrapSpan) - drawW - wrapMargin;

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

      const skyTop = isDesktop ? 18 : 14;
      const skyBottom = isDesktop ? Math.max(64, vh * 0.19) : 64;
      const skySpan = Math.max(22, skyBottom - skyTop);

      for (let i = 0; i < SKY_SWALLOWS.length; i++) {
        const sw = SKY_SWALLOWS[i];
        const sprite = assets.swallowSprites[sw.pose];
        const swW = sw.widthPx * viewportScale;
        const swH = swW * (sprite.height / sprite.width);

        const wrapPad = 90;
        const wrapSpan = vw + wrapPad * 2;
        const rawX = sw.startXFrac * vw + sw.dirX * animT * sw.speedPx;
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

        const vx = sw.dirX * sw.speedPx;
        const vy = prefersReducedMotion
          ? 0
          : Math.cos(animT * sw.waveFreq + sw.phase) * maxSafeAmp * sw.waveFreq +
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

      const motes = assets.pollenMotes;
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        const wrapPad = 24;
        const wrapSpan = vw + wrapPad * 2;
        const rawX = m.xFrac * vw + animT * m.vx;
        const screenX = positiveMod(rawX + wrapPad, wrapSpan) - wrapPad;
        const screenY =
          m.yFrac * canvasH +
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
      atmosBitmap?.update({ onlyIfResized: true });
    };

    const isAtmosAllowed = () =>
      isInViewport &&
      sheetVisible &&
      !document.hidden &&
      scrollRafId === 0 &&
      (prefersReducedMotion || lastPIn > 0.0005);

    const atmosProbe = loopProbe({ id: "projects-sky:atmos", layer: "projects-sky" });
    const stopAtmosLoop = () => {
      if (atmosRafId) {
        window.cancelAnimationFrame(atmosRafId);
        atmosRafId = 0;
      }
      lastAtmosMs = 0;
      atmosProbe.setActive(false);
    };

    const atmosTick = (now: number) => {
      const t0 = atmosProbe.begin();
      atmosRafId = 0;
      if (
        disposed ||
        !isInViewport ||
        !sheetVisible ||
        scrollRafId !== 0 ||
        lastPIn <= 0.0005 ||
        document.hidden ||
        prefersReducedMotion ||
        !assets
      ) {
        lastAtmosMs = 0;
        atmosProbe.setActive(false);
        atmosProbe.end(t0, false);
        return;
      }

      if (lastAtmosMs > 0) {
        const elapsedMs = now - lastAtmosMs;
        if (elapsedMs < ATMOS_MIN_INTERVAL_MS) {
          atmosRafId = window.requestAnimationFrame(atmosTick);
          atmosProbe.end(t0, false);
          return;
        }
        const dt = frameDt(Math.min(0.06, elapsedMs * 0.001));
        lastAtmosMs = now;
        atmosElapsedSec += dt;
      } else {
        lastAtmosMs = now;
        atmosElapsedSec += frameDt(1 / 30);
      }

      renderAtmosphereFrame(atmosElapsedSec);
      atmosRafId = window.requestAnimationFrame(atmosTick);
      atmosProbe.end(t0, true);
    };

    let syncAtmosLoop = () => {
      if (disposed || !isAtmosAllowed()) {
        stopAtmosLoop();
        return;
      }
      if (!assets) {
        scheduleAssetBake(true);
        return;
      }
      if (prefersReducedMotion || isSoftware) {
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
        atmosProbe.setActive(true);
      }
    };

    let applyKozoPaperTile = () => {
      if (kozoTileApplied || !paperTileRef.current) return;
      const cachedUrl = getCachedKozoTileUrl();
      if (cachedUrl) {
        paperTileRef.current.style.backgroundImage = `url("${cachedUrl}")`;
        kozoTileApplied = true;
        return;
      }
      if (kozoTileRequested) return;
      kozoTileRequested = true;
      void getSharedKozoTileUrlAsync().then((tileUrl) => {
        if (disposed || kozoTileApplied || !paperTileRef.current || !tileUrl) {
          return;
        }
        paperTileRef.current.style.backgroundImage = `url("${tileUrl}")`;
        kozoTileApplied = true;
      });
    };

    let scheduleAssetBake = (urgent = false) => {
      if (disposed) return;
      applyKozoPaperTile();

      if (assets && atmosHasPainted) return;

      if (urgent && chunkIdleId && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(chunkIdleId);
        chunkIdleId = 0;
      }
      if (chunkRafId || (!urgent && chunkIdleId)) return;

      const scheduleNext = () => {
        if (disposed) return;
        if (!urgent && typeof window.requestIdleCallback === "function") {
          chunkIdleId = window.requestIdleCallback(() => runNextChunk(), {
            timeout: 250,
          });
        } else {
          chunkRafId = window.requestAnimationFrame(() => runNextChunk());
        }
      };

      const runNextChunk = () => {
        chunkIdleId = 0;
        chunkRafId = 0;
        if (disposed) return;
        applyKozoPaperTile();
        if (!assets) {
          const moreSteps = bakeNextAtmosphereStep();
          assets = getCachedAtmosphereAssets();
          if (moreSteps || !assets) {
            scheduleNext();
            return;
          }
        }
        syncAtmosCanvasSize();
        if (!atmosHasPainted) {
          renderAtmosphereFrame(atmosElapsedSec);
        }
        syncAtmosLoop();
      };

      scheduleNext();
    };

    const isLockedState = () =>
      sheetOn &&
      isInViewport &&
      sheetVisible &&
      (prefersReducedMotion ||
        (lastPIn >= 0.995 &&
          (!metrics.isDesktop ||
            lastScrolledPastTop <= metrics.sectionHeight - metrics.vh * 0.45)));

    const syncHelixVisibility = () => {
      sheetVisibility.set(sheetOn && isInViewport && sheetVisible);
      sheetLocked.set(isLockedState());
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
        syncHelixVisibility();
        if (visible && (!assets || !kozoTileApplied || !atmosHasPainted)) {
          scheduleAssetBake(true);
        } else {
          syncAtmosLoop();
        }
      }
      if (transform !== lastSheetTransform) {
        lastSheetTransform = transform;
        sheetEl.style.transform = transform;
      }
    };

    let applySheetTilt = (scrolledPastTop: number, pIn: number) => {
      const prevWasActive = lastPIn > 0.0005;
      lastPIn = pIn;
      lastScrolledPastTop = scrolledPastTop;

      if (prefersReducedMotion) {
        setSheetState(scrolledPastTop >= -2, "", false);
        sheetLocked.set(isLockedState());
        return;
      }

      if (pIn <= 0.0005) {
        setSheetState(false, "translate3d(15%, 110lvh, 0) rotate(15deg)", false);
      } else if (pIn >= 0.9995) {
        setSheetState(true, "", false);
      } else {
        const rem = 1 - pIn;
        const tx = 15 * rem;
        const tyPx = 1.1 * metrics.vh * rem;
        const deg = 15 * rem;
        setSheetState(
          true,
          `translate3d(${tx.toFixed(3)}%, ${tyPx.toFixed(2)}px, 0) rotate(${deg.toFixed(3)}deg)`,
          true,
        );
      }

      sheetLocked.set(isLockedState());
      if (prevWasActive !== (pIn > 0.0005)) {
        syncAtmosLoop();
      }
    };

    const scrollProbe = loopProbe({ id: "projects-sheet:scroll", layer: "projects-sheet" });
    const scrollTick = (now: number) => {
      const t0 = scrollProbe.begin();
      scrollRafId = 0;
      scrollProbe.setActive(false);

      const { scrolledPastTop, pIn } = getScrollKinematics(now);
      applySheetTilt(scrolledPastTop, pIn);
      syncAtmosLoop();
      scrollProbe.end(t0, true);
    };

    let wakeScrollLoop = () => {
      if (!isNearViewport) return;
      if (!scrollRafId) {
        stopAtmosLoop();
        scrollRafId = window.requestAnimationFrame(scrollTick);
        scrollProbe.setActive(true);
      }
    };

    const syncScrollStateFromCachedMetrics = () => {
      const { scrolledPastTop, pIn } = getScrollKinematics();
      applySheetTilt(scrolledPastTop, pIn);
    };

    const measure = () => {
      const nextVw = Math.max(1, viewportEl.clientWidth || window.innerWidth);
      const nextIsDesktop = nextVw >= 768;
      const nextVh = nextIsDesktop
        ? Math.max(1, viewportEl.clientHeight || window.innerHeight)
        : Math.max(1, window.innerHeight);
      if (
        !coarsePointer ||
        nextVw !== lastMeasuredVw ||
        Math.abs(nextVh - stableVh) >= 150
      ) {
        lastMeasuredVw = nextVw;
        stableVh = nextVh;
      }
      metrics.isDesktop = nextIsDesktop;
      metrics.vw = nextVw;
      metrics.vh = stableVh;
      metrics.sheetH = Math.max(1, sheetEl.clientHeight || nextVh);

      if (assets) {
        syncAtmosCanvasSize();
      }

      syncSectionBoundsFromRect(sectionEl.getBoundingClientRect());
      const scrollY = refreshScrollOffset();
      isNearViewport =
        scrollY + metrics.vh + 280 >= metrics.sectionTop &&
        scrollY - 280 <= metrics.sectionTop + metrics.sectionHeight;
      isInViewport =
        scrollY + metrics.vh >= metrics.sectionTop &&
        scrollY <= metrics.sectionTop + metrics.sectionHeight;

      syncScrollStateFromCachedMetrics();
      syncHelixVisibility();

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

    if (!skyOn) {
      syncAtmosLoop = () => {};
      scheduleAssetBake = () => {
        if (!disposed) applyKozoPaperTile();
      };
    }

    if (!sheetOn) {
      applyKozoPaperTile = () => {};
      wakeScrollLoop = () => {};
      applySheetTilt = () => {
        lastPIn = 1;
        setSheetState(isNearViewport, "", false);
      };
      sheetEl.style.height = "100lvh";
    }

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(sectionEl);
    ro.observe(sheetEl);

    const preloadObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        syncSectionBoundsFromRect(entry.boundingClientRect);
        if (entry.isIntersecting) {
          scheduleAssetBake(false);
        }
      },
      { rootMargin: "1200px 0px" },
    );
    preloadObserver.observe(sectionEl);

    const nearObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        syncSectionBoundsFromRect(entry.boundingClientRect);
        const intersecting = Boolean(entry.isIntersecting);
        isNearViewport = intersecting;
        if (intersecting) {
          if (!assets || !kozoTileApplied || !atmosHasPainted) {
            scheduleAssetBake(true);
          }
          syncScrollStateFromCachedMetrics();
        }
      },
      { rootMargin: "280px 0px" },
    );
    nearObserver.observe(sectionEl);

    const viewObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        syncSectionBoundsFromRect(entry.boundingClientRect);
        isInViewport = Boolean(entry.isIntersecting);
        syncHelixVisibility();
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
      sheetVisibility.set(false);
      sheetLocked.set(false);
      cancelPendingAssetBake();
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      scrollProbe.setActive(false);
      stopAtmosLoop();
      atmosBitmap?.dispose();
      ro.disconnect();
      preloadObserver.disconnect();
      nearObserver.disconnect();
      viewObserver.disconnect();
      window.removeEventListener("scroll", wakeScrollLoop);
      window.removeEventListener("resize", measure);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, [sheetVisibility, sheetLocked]);

  return (
    <section
      ref={sectionRef}
      data-no-nested-scroll="true"
      data-zone="featured"
      data-perf-layer="projects-sheet projects-sky"
      aria-label="Projects"
      className="pointer-events-none relative z-0 min-h-[max(195lvh,calc(95lvh+840px))] w-full bg-transparent text-[#13202E] md:min-h-[205lvh]"
    >
      <div
        ref={viewportRef}
        style={{ contain: "layout style" }}
        className="pointer-events-none sticky top-0 h-auto w-full overflow-x-clip md:h-lvh md:overflow-hidden [isolation:isolate]"
      >
        {/* Slanted +15deg Dawn Sky -> Kozo Washi paper sheet rising OVER the pinned Koi Pond */}
        <div
          ref={sheetRef}
          data-perf-null="projects-sheet"
          className="relative flex h-auto w-full origin-top-left flex-col justify-start md:h-full md:justify-center"
          style={{
            transform: "translate3d(15%, 110lvh, 0) rotate(15deg)",
            visibility: "hidden",
            pointerEvents: "none",
          }}
        >
          {/* Crisp rectangular B6 Dawn Sky -> Warm Kozo Washi surface (grad-h gradient ends at #F7F4EC for ZERO seam below) */}
          <div
            aria-hidden="true"
            data-perf-layer="projects-sheet"
            className="pointer-events-none absolute left-0 top-0 z-0 h-[135lvh] w-[116vw] border-l border-t border-black/[0.08] shadow-[0_-18px_48px_rgba(0,0,0,0.28)] [--h2-grad-h:440px] md:h-auto md:-bottom-[32vh] md:[--h2-grad-h:100lvh]"
            style={{
              contain: "strict",
              backgroundColor: "#F7F4EC",
              backgroundImage:
                "radial-gradient(66% 36% at 18% 4%, rgba(255, 255, 255, 0.56) 0%, rgba(235, 242, 247, 0) 74%), linear-gradient(180deg, #EBF2F7 0%, #F3F6F6 48%, #F7F4EC 100%)",
              backgroundSize: "100% var(--h2-grad-h), 100% var(--h2-grad-h)",
              backgroundRepeat: "no-repeat, no-repeat",
              backgroundPosition: "0 0, 0 0",
            }}
          >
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
            data-perf-layer="projects-sky"
            style={{ contain: "strict" }}
            className="pointer-events-none absolute inset-0 z-[1] block h-full w-full"
          />

          {/* Unified Projects Split: Left DitherHelixCarousel (9 image works) + Right hairline grid (text-only works) */}
          <div
            data-perf-layer="projects-sheet"
            className="relative z-[2] mx-auto flex h-auto w-full max-w-[1320px] flex-col justify-center px-6 pt-[64px] pb-10 sm:px-10 md:h-full md:px-14 md:py-4"
          >
            <h2
              className="mb-3 text-[clamp(2.25rem,8vw,2.85rem)] leading-[0.95] tracking-[-0.025em] text-[#13202E] md:mb-3 md:text-[clamp(2.1rem,3.4vw,3rem)]"
              style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
            >
              Projects
            </h2>

            <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] md:gap-12 lg:gap-16">
              {/* Left: 3D Dither Helix Carousel for image-backed projects */}
              <div className="min-w-0">
                {sheetEnabled ? (
                  <DitherHelixCarousel
                    items={carouselWorks}
                    sheetVisibility={sheetVisibility}
                    sheetLocked={sheetLocked}
                    zoomedOpen={zoomState !== null}
                    onOpenProject={handleOpenProject}
                  />
                ) : null}
              </div>

              {/* Right: Clean 2-column hairline directory grid for text-only projects */}
              <div className="min-w-0">
                <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                  {gridWorks.map((project, index) => {
                    const topRuleClass =
                      index === 0
                        ? "border-t border-black/10"
                        : index === 1
                          ? "sm:border-t sm:border-black/10"
                          : "";
                    const cellClasses = `group relative block w-full border-b border-black/10 px-1 py-4 sm:py-5 ${topRuleClass}`;

                    const body = (
                      <>
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 -bottom-px z-10 h-px origin-left scale-x-0 bg-[#13202E] transition-transform duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-x-100 group-focus-visible:scale-x-100"
                        />
                        <div className="flex items-baseline justify-between gap-3">
                          <h3
                            className="min-w-0 truncate text-[21px] leading-[1.15] tracking-[-0.015em] text-[#13202E] transition-transform duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[3px] sm:text-[23px]"
                            style={{
                              fontFamily: FONT_SERIF,
                              fontWeight: 500,
                              fontStyle: "normal",
                            }}
                          >
                            {project.name}
                          </h3>
                          {project.href ? (
                            <span
                              aria-hidden="true"
                              className="shrink-0 text-[15px] leading-none text-[#13202E]/40 transition-all duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[1.5px] group-hover:-translate-y-[1.5px] group-hover:text-[#13202E]"
                            >
                              ↗
                            </span>
                          ) : null}
                        </div>
                        <p
                          className="mt-1.5 text-[13.5px] leading-[1.48] text-[#4B5560] transition-colors duration-[260ms] group-hover:text-[#13202E]"
                          style={{ fontFamily: FONT_SANS }}
                        >
                          {project.line}
                        </p>
                      </>
                    );

                    if (project.href) {
                      return (
                        <a
                          key={project.name}
                          href={project.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-directory-item={project.name}
                          className={`${cellClasses} focus-visible:outline-none`}
                        >
                          {body}
                        </a>
                      );
                    }

                    return (
                      <div
                        key={project.name}
                        data-directory-item={project.name}
                        className={cellClasses}
                      >
                        {body}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-screen editorial project showcase on front card click */}
      {zoomState ? (
        <ProjectZoomShowcase
          project={zoomState.project}
          sourceRect={zoomState.sourceRect}
          onClose={handleCloseProject}
        />
      ) : null}
    </section>
  );
}
