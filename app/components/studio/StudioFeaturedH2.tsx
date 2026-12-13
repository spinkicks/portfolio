"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { getClientGpuTier } from "./gpuTier";
import { lazySoftwareBitmap } from "./softwareCanvasBitmapLazy";
import { loopProbe } from "./core/perfProbe";
import { refreshScrollOffset, scrollOffsetAt } from "./core/scrollOffset";
import { layerEnabled, nullDraw } from "./core/testHooks";
import { frameDt, isFrozen, layerNull } from "./core/testHooksCore";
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
import { featuredWorks } from "./studioData";

/* ============================================================================
   TYPOGRAPHY & H2 KINETIC VELOCITY-SKEW CONSTANTS
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const MAX_SKEW_DEG = 5.0;
const SKEW_GAIN = 0.0022;
const GLIDE_LAMBDA = 26.0;
const VEL_LAMBDA = 16.5;
const SPRING_STIFFNESS = 175;
const SPRING_DAMPING = 25.4;
const MAX_SCALE_TENSION = 0.026;
const MAX_IMAGE_LAG_PX = 8;
const MAX_IMAGE_BLEED_SCALE = 0.024;
const CAPTION_LAG_FACTOR = 1.6;

// Each plate skews with scroll speed and clips an image that is a layer of its
// own. Chrome clips a layer inside a skewed box through an offscreen buffer, and
// with no effect on the plate that buffer gets a new id on every frame the skew
// changes: about 1,500 buffers made and freed on one trip down this section,
// and a 25 to 42 ms frame in every traced pass on a 120 Hz display. A filter
// that changes no pixel gives the plate one buffer that is kept between frames.
// Set only while the card layers are warm, so the software tier and phones
// never draw through it.
const PLATE_SURFACE_FILTER = "brightness(1)";

function quantizeStep(v: number, step: number): number {
  return Math.round(v / step) * step;
}

/* ============================================================================
   PRODUCTION COMPONENT: StudioFeaturedH2
   1:1 thelinestudio.com +15deg Slanted B6 Dawn Sky -> Kozo Washi Sheet
   + B6 Upper Sky Atmosphere + H2 Kinetic Velocity-Skew Horizontal Runway
   ============================================================================ */

export default function StudioFeaturedH2() {
  const [warmImages, setWarmImages] = useState(false);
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
    // `?without=projects-sheet` (P0-05): no image warm-up; the sheet's own
    // content is hidden by the hooks style after hydration.
    if (warmImages || !layerEnabled("projects-sheet")) return;
    let warmRaf = 0;
    if (typeof window !== "undefined" && window.scrollY > 400) {
      warmRaf = window.requestAnimationFrame(() => setWarmImages(true));
    }
    const warmTimer = window.setTimeout(() => setWarmImages(true), 2200);
    return () => {
      if (warmRaf) window.cancelAnimationFrame(warmRaf);
      window.clearTimeout(warmTimer);
    };
  }, [warmImages]);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const viewportEl = viewportRef.current;
    const sheetEl = sheetRef.current;
    const atmosCanvas = atmosCanvasRef.current;
    const trackEl = trackRef.current;
    // P0-05 layer switches; both are true without a switch. The sky can run
    // without the sheet (see the "sky alone" block below) and the sheet
    // without the sky.
    const sheetOn = layerEnabled("projects-sheet");
    const skyOn = layerEnabled("projects-sky");
    if (
      !sectionEl ||
      !viewportEl ||
      !sheetEl ||
      !atmosCanvas ||
      !trackEl ||
      !(sheetOn || skyOn)
    ) {
      return;
    }

    // `?without=projects-sky` (P0-05): no context and no sky loop.
    const atmosCtx = skyOn ? atmosCanvas.getContext("2d", { alpha: true }) : null;
    const nullSky = layerNull("projects-sky");
    const isSoftware = getClientGpuTier() === "software";
    const atmosScale = isSoftware ? 0.5 : ATMOS_RENDER_SCALE;
    // Acceleration off: the sky is painted once, so it is shown as a bitmap in the sheet
    // (null on the other tiers).
    const atmosBitmap = skyOn ? lazySoftwareBitmap(atmosCanvas) : null;
    // Chunked 1-sprite-per-idle-frame atmosphere & async kozo tile bake (zero Hero/scroll cost)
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
      maxStickyScroll: 1,
      maxDx: 0,
      cardLefts: [] as number[],
      cardWidths: [] as number[],
      cardCenters: [] as number[],
    };

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    let prefersReducedMotion = reducedMotionQuery.matches;
    let lastMeasuredVw = window.innerWidth || 0;
    let stableVh = Math.max(1, window.innerHeight);

    // Visibility, compositor layer, & pause gates
    let isNearViewport = false;
    let isInViewport = false;
    let sheetVisible = false;
    let lastPIn = 0;
    let lastSheetVisible: boolean | null = null;
    let lastSheetTransform = "INIT";
    let lastSheetWillChange = false;
    let lastTrackWarmed = false;
    let lastCardLayersWarmed = false;

    // Cached per-card inline styles to avoid redundant style writes / RecalcStyle
    let lastTrackTransform = "INIT";
    const lastPlateTransforms: string[] = new Array(featuredWorks.length).fill("INIT");
    const lastImgTransforms: string[] = new Array(featuredWorks.length).fill("INIT");
    const lastCaptionTransforms: string[] = new Array(featuredWorks.length).fill("INIT");
    const lastWhisperOpacities: string[] = new Array(featuredWorks.length).fill("INIT");
    const lastWhisperTransforms: string[] = new Array(featuredWorks.length).fill("INIT");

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

    // B6 upper-sky atmosphere loop state (throttled to 30 Hz at 0.75x scale; pauses during active wheel scroll)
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
      // Render soft sky mist/swallows at 0.75x CSS resolution (0.5x on software tier)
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
      metrics.maxStickyScroll = Math.max(
        1,
        metrics.sectionHeight - metrics.vh,
      );
    };

    let syncCardLayersWarmState = () => {
      const shouldWarmTrack =
        (isInViewport || isNearViewport) && metrics.isDesktop && !prefersReducedMotion;
      if (shouldWarmTrack !== lastTrackWarmed) {
        lastTrackWarmed = shouldWarmTrack;
        trackEl.style.willChange = shouldWarmTrack ? "transform" : "";
      }

      const shouldWarm =
        !isSoftware && isInViewport && metrics.isDesktop && !prefersReducedMotion;
      if (shouldWarm === lastCardLayersWarmed) return;
      lastCardLayersWarmed = shouldWarm;
      const wc = shouldWarm ? "transform" : "";
      const whisperWc = shouldWarm ? "transform, opacity" : "";
      for (let i = 0; i < featuredWorks.length; i++) {
        const plateEl = plateRefs.current[i];
        const imgLayerEl = imgLayerRefs.current[i];
        const captionEl = captionRefs.current[i];
        const whisperEl = whisperRefs.current[i];
        if (plateEl) {
          plateEl.style.willChange = wc;
          plateEl.style.filter = shouldWarm ? PLATE_SURFACE_FILTER : "";
        }
        if (imgLayerEl) imgLayerEl.style.willChange = wc;
        if (captionEl) captionEl.style.willChange = wc;
        if (whisperEl) whisperEl.style.willChange = whisperWc;
      }
    };

    // `frameTime`: the requestAnimationFrame timestamp, passed only from the frame callback.
    const getScrollKinematics = (frameTime?: number) => {
      // Zero getBoundingClientRect() on scroll: uses cached sectionTop & maxStickyScroll
      const scrolledPastTop = scrollOffsetAt(frameTime) - metrics.sectionTop;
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

      // 1. 4 whisper-soft elongated translucent *suyari-gasumi* mist bands
      for (let i = 0; i < SKY_RIBBONS.length; i++) {
        const rib = SKY_RIBBONS[i];
        const sprite = assets.ribbonSprites[`${rib.variant}:${rib.palette}`];
        if (!sprite) continue;
        const drawW = sprite.logicalW * rib.scale * viewportScale;
        const drawH = sprite.logicalH * rib.scale * viewportScale;
        const screenY = rib.yFrac * canvasH - drawH * 0.5;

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

      const skyTop = isDesktop ? 18 : 14;
      const skyBottom = isDesktop
        ? Math.max(48, Math.min(elevatedPlateTopY - 24, vh * 0.18))
        : 62;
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

      // Throttle slow sky mist/swallows/pollen to 30 Hz (ATMOS_MIN_INTERVAL_MS = 32ms)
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

    // `let`: replaced once below when a P0-05 switch turns the sky or the sheet off.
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

      if (assets && atmosHasPainted) {
        return;
      }

      if (urgent && chunkIdleId && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(chunkIdleId);
        chunkIdleId = 0;
      }

      if (chunkRafId || (!urgent && chunkIdleId)) {
        return;
      }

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

    const clearDynamicStyles = () => {
      if (lastTrackTransform !== "") {
        lastTrackTransform = "";
        trackEl.style.transform = "";
      }
      for (let i = 0; i < featuredWorks.length; i++) {
        const plateEl = plateRefs.current[i];
        const imgLayerEl = imgLayerRefs.current[i];
        const captionEl = captionRefs.current[i];
        const whisperEl = whisperRefs.current[i];
        if (plateEl && lastPlateTransforms[i] !== "") {
          lastPlateTransforms[i] = "";
          plateEl.style.transform = "";
        }
        if (imgLayerEl && lastImgTransforms[i] !== "") {
          lastImgTransforms[i] = "";
          imgLayerEl.style.transform = "";
        }
        if (captionEl && lastCaptionTransforms[i] !== "") {
          lastCaptionTransforms[i] = "";
          captionEl.style.transform = "";
        }
        if (whisperEl) {
          if (lastWhisperOpacities[i] !== "1") {
            lastWhisperOpacities[i] = "1";
            whisperEl.style.opacity = "1";
          }
          if (lastWhisperTransforms[i] !== "") {
            lastWhisperTransforms[i] = "";
            whisperEl.style.transform = "";
          }
        }
      }
    };

    let applyHorizontalFrame = (x: number, skew: number) => {
      if (!metrics.isDesktop || metrics.maxDx <= 0) {
        clearDynamicStyles();
        return;
      }

      const qx = quantizeStep(x, 0.25);
      const nextTrackTransform =
        qx <= 0 ? "translate3d(0, 0, 0)" : `translate3d(${(-qx).toFixed(2)}px, 0, 0)`;
      if (lastTrackTransform !== nextTrackTransform) {
        lastTrackTransform = nextTrackTransform;
        trackEl.style.transform = nextTrackTransform;
      }

      const effectiveSkew = isSoftware ? 0 : skew;
      const absSkew = Math.abs(effectiveSkew);
      const isFlat = absSkew < 0.06;
      const qSkew = isFlat ? 0 : quantizeStep(effectiveSkew, 0.03);
      const skewNorm = absSkew / MAX_SKEW_DEG;
      const qScaleY = isFlat ? 1 : quantizeStep(1 - skewNorm * MAX_SCALE_TENSION, 0.001);
      const plateTransform = isFlat
        ? "translate3d(0, 0, 0)"
        : `skewX(${qSkew.toFixed(2)}deg) scaleY(${qScaleY.toFixed(3)})`;

      const qImgLag = isFlat
        ? 0
        : quantizeStep((-effectiveSkew / MAX_SKEW_DEG) * MAX_IMAGE_LAG_PX, 0.25);
      const qImgScale = isFlat
        ? 1
        : quantizeStep(1 + skewNorm * MAX_IMAGE_BLEED_SCALE, 0.001);
      const imgTransform =
        isFlat || (qImgLag === 0 && qImgScale === 1)
          ? "translate3d(0, 0, 0)"
          : `translate3d(${qImgLag.toFixed(2)}px, 0, 0) scale(${qImgScale.toFixed(3)})`;

      const qCaptionLag = isFlat
        ? 0
        : quantizeStep(-effectiveSkew * CAPTION_LAG_FACTOR, 0.25);
      const captionTransform =
        isFlat || qCaptionLag === 0
          ? "translate3d(0, 0, 0)"
          : `translate3d(${qCaptionLag.toFixed(2)}px, 0, 0)`;

      const viewportCenter = metrics.vw * 0.5;
      const focusInner = metrics.vw * 0.24;
      const focusOuter = metrics.vw * 0.56;
      const focusRange = Math.max(1, focusOuter - focusInner);

      for (let i = 0; i < featuredWorks.length; i++) {
        const cardLeft = metrics.cardLefts[i] ?? 0;
        const cardWidth = metrics.cardWidths[i] ?? 0;
        const cardRight = cardLeft + cardWidth;
        if (cardRight < x - 120 || cardLeft > x + metrics.vw + 120) {
          continue;
        }

        const plateEl = plateRefs.current[i];
        if (plateEl && lastPlateTransforms[i] !== plateTransform) {
          lastPlateTransforms[i] = plateTransform;
          plateEl.style.transform = plateTransform;
        }

        const imgLayerEl = imgLayerRefs.current[i];
        if (imgLayerEl && lastImgTransforms[i] !== imgTransform) {
          lastImgTransforms[i] = imgTransform;
          imgLayerEl.style.transform = imgTransform;
        }

        const captionEl = captionRefs.current[i];
        if (captionEl && lastCaptionTransforms[i] !== captionTransform) {
          lastCaptionTransforms[i] = captionTransform;
          captionEl.style.transform = captionTransform;
        }

        const whisperEl = whisperRefs.current[i];
        if (whisperEl) {
          if (prefersReducedMotion) {
            if (lastWhisperOpacities[i] !== "1") {
              lastWhisperOpacities[i] = "1";
              whisperEl.style.opacity = "1";
            }
            if (lastWhisperTransforms[i] !== "") {
              lastWhisperTransforms[i] = "";
              whisperEl.style.transform = "";
            }
          } else {
            const cardCenter = (metrics.cardCenters[i] ?? 0) - x;
            const dist = Math.abs(cardCenter - viewportCenter);
            const t = clamp(1 - (dist - focusInner) / focusRange, 0, 1);
            const focus = t * t * (3 - 2 * t);
            const qFocus = quantizeStep(focus, 0.01);
            const nextOpacity =
              qFocus >= 1 ? "1" : qFocus <= 0 ? "0" : qFocus.toFixed(2);
            if (lastWhisperOpacities[i] !== nextOpacity) {
              lastWhisperOpacities[i] = nextOpacity;
              whisperEl.style.opacity = nextOpacity;
            }
            const qLiftY = quantizeStep((1 - focus) * 6, 0.25);
            const nextTransform =
              qLiftY <= 0
                ? "translate3d(0, 0, 0)"
                : `translate3d(0, ${qLiftY.toFixed(2)}px, 0)`;
            if (lastWhisperTransforms[i] !== nextTransform) {
              lastWhisperTransforms[i] = nextTransform;
              whisperEl.style.transform = nextTransform;
            }
          }
        }
      }
    };

    let applySheetTilt = (scrolledPastTop: number, pIn: number) => {
      const prevWasActive = lastPIn > 0.0005;
      lastPIn = pIn;

      if (prefersReducedMotion) {
        setSheetState(scrolledPastTop >= -2, "", false);
        return;
      }

      // 1:1 thelinestudio.com linear corner tilt: (15% X, 110% Y, +15deg) -> (0, 0, 0deg) over vh / 1.12
      // Keep will-change: transform ONLY during active tilt (0 < pIn < 1), cleared when hidden or flat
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

      if (prevWasActive !== (pIn > 0.0005)) {
        syncAtmosLoop();
      }
    };

    const scrollProbe = loopProbe({ id: "projects-sheet:scroll", layer: "projects-sheet" });
    const scrollTick = (now: number) => {
      const t0 = scrollProbe.begin();
      scrollRafId = 0;
      scrollProbe.setActive(false);

      const rawDt = (now - lastScrollTime) / 1000;
      const dt = clamp(rawDt, 1 / 240, 0.033);
      lastScrollTime = now;

      const { scrolledPastTop, pIn, horizSpan, horizScroll } =
        getScrollKinematics(now);
      applySheetTilt(scrolledPastTop, pIn);

      if (!metrics.isDesktop || metrics.maxDx <= 0) {
        currentX = 0;
        targetX = 0;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        lastHorizScroll = horizScroll;
        clearDynamicStyles();
        scrollProbe.end(t0, true);
        return;
      }

      const deltaScroll = horizScroll - lastHorizScroll;
      lastHorizScroll = horizScroll;

      const pHoriz = horizScroll / horizSpan;
      targetX = pHoriz * metrics.maxDx;

      // `?freeze` (P0-05) takes the same snap for the glide and skew
      // (kinematics only; the sheet tilt above is unchanged).
      if (prefersReducedMotion || isFrozen()) {
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyHorizontalFrame(currentX, 0);
        scrollProbe.end(t0, true);
        return;
      }

      // While sheet is hidden above the section, snap cleanly to rest at 0% CPU
      if (pIn <= 0.0005) {
        currentX = 0;
        targetX = 0;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyHorizontalFrame(0, 0);
        syncAtmosLoop();
        scrollProbe.end(t0, true);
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

      // Target skew: skewX(clamp(-5.0deg, -vel * k, 5.0deg))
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
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyHorizontalFrame(currentX, 0);
        syncAtmosLoop();
        scrollProbe.end(t0, true);
        return;
      }

      applyHorizontalFrame(currentX, skewDeg);
      scrollRafId = window.requestAnimationFrame(scrollTick);
      scrollProbe.setActive(true);
      scrollProbe.end(t0, true);
    };

    let wakeScrollLoop = () => {
      if (!isNearViewport) return;
      if (!scrollRafId) {
        stopAtmosLoop();
        lastScrollTime = performance.now() - 16.67;
        scrollRafId = window.requestAnimationFrame(scrollTick);
        scrollProbe.setActive(true);
      }
    };

    const syncScrollStateFromCachedMetrics = () => {
      const { scrolledPastTop, pIn, horizSpan, horizScroll } =
        getScrollKinematics();
      applySheetTilt(scrolledPastTop, pIn);

      lastHorizScroll = horizScroll;
      targetX = (horizScroll / horizSpan) * metrics.maxDx;

      if (!hasInitialized || prefersReducedMotion || !metrics.isDesktop || isFrozen()) {
        hasInitialized = true;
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
        }
      }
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
      metrics.maxDx = Math.max(0, trackEl.scrollWidth - viewportEl.clientWidth);
      metrics.cardLefts = cardRefs.current.map((card) => (card ? card.offsetLeft : 0));
      metrics.cardWidths = cardRefs.current.map((card) => (card ? card.offsetWidth : 0));
      metrics.cardCenters = cardRefs.current.map((card) =>
        card ? card.offsetLeft + card.offsetWidth * 0.5 : 0,
      );

      // Initialize proximity gate accurately on mount/resize without waiting for first IO callback
      const scrollY = refreshScrollOffset();
      isNearViewport =
        scrollY + metrics.vh + 280 >= metrics.sectionTop &&
        scrollY - 280 <= metrics.sectionTop + metrics.sectionHeight;
      isInViewport =
        scrollY + metrics.vh >= metrics.sectionTop &&
        scrollY <= metrics.sectionTop + metrics.sectionHeight;
      syncCardLayersWarmState();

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
      syncCardLayersWarmState();
      measure();
      syncAtmosLoop();
    };

    if (!skyOn) {
      // `?without=projects-sky` (P0-05): the sheet without the sky. No sky
      // loop and no sky sprite bakes; the sheet's own paper tile is still
      // applied when the bake would have run.
      syncAtmosLoop = () => {};
      scheduleAssetBake = () => {
        if (!disposed) applyKozoPaperTile();
      };
    }

    if (!sheetOn) {
      // "Sky alone" (`?only=projects-sky`, `?without=projects-sheet`, P0-05).
      // The sky canvas lives inside the sheet and its loop is gated on the
      // sheet's state, so the sheet becomes a static container: flat, visible
      // while near and one viewport tall, with no tilt, glide, skew, card layers, card
      // transforms, image warm-up, paper tile or scroll loop (its own content
      // is hidden by the hooks style). The sky keeps its canvas, its bakes and
      // its loop, which runs while the section is in the viewport; its
      // parallax offset stays 0.
      const off = () => {};
      applyKozoPaperTile = off;
      syncCardLayersWarmState = off;
      applyHorizontalFrame = off;
      wakeScrollLoop = off;
      applySheetTilt = () => {
        lastPIn = 1;
        // Shown (and the sky bakes started) when the section comes near, as the tilt would.
        setSheetState(isNearViewport, "", false);
      };
      sheetEl.style.height = "100lvh";
    }

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(sectionEl);
    ro.observe(sheetEl);
    ro.observe(trackEl);

    // Defer kozo paper & sky sprite baking in 1-sprite-per-idle-frame chunks (never overlaps Hero->Wave at y=392)
    const preloadObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        syncSectionBoundsFromRect(entry.boundingClientRect);
        if (entry.isIntersecting) {
          if (sheetOn) setWarmImages(true);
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
        const wasNear = isNearViewport;
        isNearViewport = intersecting;
        syncCardLayersWarmState();
        if (intersecting) {
          if (sheetOn) setWarmImages(true);
          if (!assets || !kozoTileApplied || !atmosHasPainted) {
            scheduleAssetBake(true);
          }
          syncScrollStateFromCachedMetrics();
        } else if (wasNear) {
          if (scrollRafId) {
            window.cancelAnimationFrame(scrollRafId);
            scrollRafId = 0;
          }
          scrollProbe.setActive(false);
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
          applyHorizontalFrame(currentX, 0);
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
        syncCardLayersWarmState();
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
  }, []);

  return (
    <section
      ref={sectionRef}
      data-no-nested-scroll="true"
      data-zone="featured"
      data-perf-layer="projects-sheet projects-sky"
      aria-label="Projects"
      className="pointer-events-none relative z-0 min-h-[max(190lvh,calc(92lvh+480px))] w-full bg-transparent text-[#13202E] md:min-h-[480lvh]"
    >
      <div
        ref={viewportRef}
        style={{ contain: "layout style" }}
        className="pointer-events-none sticky top-0 h-auto w-full overflow-x-clip md:h-lvh md:overflow-hidden [isolation:isolate]"
      >
        {/* 1:1 thelinestudio.com +15deg slanted Dawn Sky -> Kozo Washi paper sheet rising OVER the pinned Koi Pond */}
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
            data-perf-layer="projects-sky"
            style={{ contain: "strict" }}
            className="pointer-events-none absolute inset-0 z-[1] block h-full w-full"
          />

          {/* H2 Kinetic Velocity-Skew Staggered Horizontal Runway */}
          <div data-perf-layer="projects-sheet" className="relative z-[2] flex h-auto w-full flex-col justify-start pt-[72px] pb-6 md:h-full md:justify-center md:py-0">
            {/* Radical minimal top-left upright Harvey serif title */}
            <div className="pointer-events-none relative z-20 mb-4 px-[clamp(1.5rem,6.5vw,6.5rem)] md:absolute md:inset-x-0 md:top-[clamp(2.5rem,5.8vh,3.75rem)] md:mb-0">
              <h2
                className="text-[clamp(2.25rem,8vw,2.85rem)] leading-[0.95] tracking-[-0.025em] text-[#13202E] md:text-[clamp(2rem,3.15vw,2.85rem)]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Projects
              </h2>
            </div>

            {/* Horizontal Editorial Track (native touch swipe on < 768px, kinetic velocity-skew runway on desktop) */}
            <div className="relative z-10 w-full overflow-x-auto overflow-y-hidden overscroll-x-contain snap-x snap-mandatory touch-auto py-1 -my-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:overflow-visible md:overscroll-auto md:py-0 md:my-0 md:pt-[52px] md:snap-none">
              <div
                ref={trackRef}
                className="relative flex w-max items-center gap-5 px-[clamp(1.5rem,6.5vw,6.5rem)] md:gap-[7vw]"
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
                      className={`group block w-[82vw] shrink-0 snap-center [contain:layout_style] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[#13202E] md:w-[min(62vw,880px,calc((100dvh-250px)*1.6))] ${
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
                        className="relative aspect-[16/10] w-full overflow-hidden rounded-[3px] bg-[#EFECE3] ring-1 ring-[#13202E]/[0.10] shadow-[0_14px_30px_-18px_rgba(16,28,42,0.18)] transition-shadow duration-500 ease-out group-hover:ring-[#13202E]/[0.20] group-hover:shadow-[0_24px_48px_-18px_rgba(16,28,42,0.22)]"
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
                              loading={warmImages ? "eager" : "lazy"}
                              decoding="async"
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
                          className="mt-1.5 line-clamp-2 text-[13.5px] leading-snug tracking-[0.005em] text-[#4B5560] md:line-clamp-none md:truncate"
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
