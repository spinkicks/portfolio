"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import AsciiKoiPondCanvas, { type KoiRevealSetter } from "./AsciiKoiPondCanvas";
import SoftwareVitrine3D, {
  type SoftwareVitrineController,
} from "./SoftwareVitrine3D";
import { getClientGpuTier, type GpuTier } from "./gpuTier";
import NovapharmWaveOverlay, {
  NOVAPHARM_WAVE_SPAN_VH,
  novapharmWaveRevealTopNorm,
} from "./NovapharmWaveOverlay";
import type { MonolithWorkerIn } from "./monolithWorker";
import { attachWorker, PERF } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";
import { hooksField } from "./core/testHooksCore";
import { isWarmMessage, type WarmResult } from "./core/warmMessage";
import { noParallelCompileRequested } from "./core/noParallelCompile";
import { clearPipelineWarm, reportPipelineWarm } from "./loader/items";

type FaceTextSpec = {
  id: number;
  lines: string[];
  fontSize: number;
  lineHeight: number;
  bottomY: number;
};

const TERRARIUM_W = 640;
const TERRARIUM_H = 1140;
const TEXT_SAFE_MARGIN_X = 46;

const CLOUD_TEXTURE_URLS = [
  "/monolith/cloud-puff-a.webp",
  "/monolith/cloud-puff-b.webp",
  "/monolith/cloud-wisp-c.webp",
] as const;

const FACE_TEXTS: FaceTextSpec[] = [
  {
    id: 0,
    lines: ["UT Austin", "CS '28"],
    fontSize: 96,
    lineHeight: 92,
    bottomY: 1064,
  },
  {
    id: 1,
    lines: ["Developer", "with Agency"],
    fontSize: 88,
    lineHeight: 86,
    bottomY: 1060,
  },
  {
    id: 2,
    lines: ["5× Hackathon", "Wins"],
    fontSize: 84,
    lineHeight: 86,
    bottomY: 1064,
  },
  {
    id: 3,
    lines: ["Eagle", "Scout"],
    fontSize: 108,
    lineHeight: 96,
    bottomY: 1068,
  },
];

type MonolithBridge = {
  worker: Worker;
  disposeTimer: ReturnType<typeof setTimeout> | null;
  texturesSent: boolean;
  cloudsSent: boolean;
  lastW: number;
  lastH: number;
  lastDpr: number;
  /** The worker's warm report (once it has come) and who wants it. */
  warm: WarmResult | null;
  onWarm: ((result: WarmResult) => void) | null;
};

const monolithBridges = new WeakMap<HTMLCanvasElement, MonolithBridge>();

function getOrCreateMonolithWorker(
  canvas: HTMLCanvasElement,
  gpuTier: GpuTier
): MonolithBridge | null {
  const existing = monolithBridges.get(canvas);
  if (existing) {
    if (existing.disposeTimer !== null) {
      clearTimeout(existing.disposeTimer);
      existing.disposeTimer = null;
    }
    return existing;
  }

  if (
    typeof Worker === "undefined" ||
    typeof canvas.transferControlToOffscreen !== "function"
  ) {
    return null;
  }

  try {
    const offscreen = canvas.transferControlToOffscreen();
    const worker = new Worker(new URL("./monolithWorker.ts", import.meta.url), {
      type: "module",
    });
    attachWorker(worker, "monolith", "terrarium");
    worker.onerror = () => {
      monolithBridges.delete(canvas);
    };
    const width = Math.max(1, Math.round(canvas.clientWidth || 640));
    const height = Math.max(1, Math.round(canvas.clientHeight || 640));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);

    const bridge: MonolithBridge = {
      worker,
      disposeTimer: null,
      texturesSent: false,
      cloudsSent: false,
      lastW: width,
      lastH: height,
      lastDpr: dpr,
      warm: null,
      onWarm: null,
    };
    worker.addEventListener("message", (event: MessageEvent) => {
      if (!isWarmMessage(event.data, "terrarium")) return;
      bridge.warm = event.data.ok ? { ok: true } : { ok: false, reason: event.data.reason };
      bridge.onWarm?.(bridge.warm);
    });
    worker.addEventListener("error", (event: ErrorEvent) => {
      // The worker script failed to load or threw: nothing will ever warm.
      if (bridge.warm) return;
      bridge.warm = { ok: false, reason: `terrarium worker error: ${event.message || "unknown"}` };
      bridge.onWarm?.(bridge.warm);
    });

    const initMsg: MonolithWorkerIn = {
      type: "init",
      canvas: offscreen,
      origin: window.location.origin,
      width,
      height,
      dpr,
      gpuTier,
      ...(noParallelCompileRequested() ? { noParallelCompile: true } : null),
      ...(PERF ? { perf: true } : null),
      ...hooksField(),
    };
    worker.postMessage(initMsg, [offscreen]);
    bridge.cloudsSent = true;
    monolithBridges.set(canvas, bridge);
    return bridge;
  } catch {
    return null;
  }
}

function yieldAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

/**
 * Renders 4 unified, high-contrast upright Harvey serif title ImageBitmaps
 * framed cleanly in the lower dark-moss foreground of each crystal vitrine window.
 *
 * Yields real `requestAnimationFrame` frames between drawing each face and
 * snapshotting its ImageBitmap so every main-thread frame stays < 6ms.
 */
async function buildTransferableTextBitmaps(
  isCancelled: () => boolean,
  fastMode = false
): Promise<ImageBitmap[]> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }
  if (isCancelled()) return [];

  if (!fastMode) {
    await yieldAnimationFrame();
    if (isCancelled()) return [];
  }

  const computed = window.getComputedStyle(document.body);
  const serif =
    computed.getPropertyValue("--font-harvey").trim() ||
    'Georgia, "Times New Roman", serif';

  const w = TERRARIUM_W;
  const h = TERRARIUM_H;
  const maxTextWidth = w - TEXT_SAFE_MARGIN_X * 2;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];

  // Pre-build contrast vignette gradient once for all 4 faces
  const veilTop = h * 0.58;
  const veil = ctx.createLinearGradient(0, veilTop, 0, h);
  veil.addColorStop(0, "rgba(4, 14, 7, 0)");
  veil.addColorStop(0.42, "rgba(4, 14, 7, 0.44)");
  veil.addColorStop(0.76, "rgba(4, 14, 7, 0.68)");
  veil.addColorStop(1, "rgba(4, 14, 7, 0.78)");

  const bitmaps: ImageBitmap[] = [];

  for (let i = 0; i < FACE_TEXTS.length; i++) {
    if (!fastMode) {
      await yieldAnimationFrame();
      if (isCancelled()) {
        for (const b of bitmaps) b.close();
        return [];
      }
    }

    const spec = FACE_TEXTS[i];

    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";

    // Rich soft dark-emerald bottom contrast vignette for razor legibility over sunlit moss
    ctx.fillStyle = veil;
    ctx.fillRect(0, veilTop, w, h - veilTop);

    // Auto-fit font size with guaranteed >= 46px horizontal safety margin per side
    let fittedFontSize = spec.fontSize;
    ctx.font = `400 ${fittedFontSize}px ${serif}`;
    let widest = 0;
    for (const line of spec.lines) {
      const m = ctx.measureText(line).width;
      if (m > widest) widest = m;
    }
    if (widest > maxTextWidth && widest > 0) {
      fittedFontSize = Math.floor(fittedFontSize * (maxTextWidth / widest));
    }
    const fittedLineHeight = Math.round(
      spec.lineHeight * (fittedFontSize / spec.fontSize)
    );

    ctx.font = `400 ${fittedFontSize}px ${serif}`;
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;

    const lineCount = spec.lines.length;

    // Pass 1: crisp dark drop shadow + subtle hairline outline for razor edge separation
    ctx.shadowColor = "rgba(2, 10, 5, 0.94)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;
    ctx.strokeStyle = "rgba(4, 14, 7, 0.72)";
    ctx.lineWidth = 3.2;

    spec.lines.forEach((line, lineIdx) => {
      const y = spec.bottomY - (lineCount - 1 - lineIdx) * fittedLineHeight;
      ctx.strokeText(line, w * 0.5, y);
    });

    // Pass 2: pure bright white fill with soft depth shadow
    ctx.fillStyle = "#FFFFFF";
    ctx.shadowColor = "rgba(3, 12, 6, 0.85)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 2;

    spec.lines.forEach((line, lineIdx) => {
      const y = spec.bottomY - (lineCount - 1 - lineIdx) * fittedLineHeight;
      ctx.fillText(line, w * 0.5, y);
    });

    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Let Skia commit & rasterize this face before snapshotting to ImageBitmap
    if (!fastMode) {
      await yieldAnimationFrame();
      if (isCancelled()) {
        for (const b of bitmaps) b.close();
        return [];
      }
    }

    const bmp = await createImageBitmap(canvas, { imageOrientation: "flipY" });
    if (isCancelled()) {
      bmp.close();
      for (const b of bitmaps) b.close();
      return [];
    }
    bitmaps.push(bmp);
  }

  return bitmaps;
}

/**
 * Fetches & decodes the 3 sunlit cumulus cloud cutout WebPs into transferable ImageBitmaps
 * for the curved atmospheric sky layers inside all 4 crystal vitrine chambers.
 */
async function buildTransferableCloudBitmaps(): Promise<ImageBitmap[]> {
  return Promise.all(
    CLOUD_TEXTURE_URLS.map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch cloud cutout ${url}: ${res.status}`);
      }
      const blob = await res.blob();
      return createImageBitmap(blob, {
        imageOrientation: "flipY",
        premultiplyAlpha: "none",
      });
    })
  );
}

/**
 * Smooth detent curve across 4 faces (0 -> 3):
 * Each chamber lingers gently before turning cleanly 90°.
 */
function scrollToFaceProgress(p: number): number {
  const clamped = Math.max(0, Math.min(1, p));
  const scaled = clamped * 3;
  const seg = Math.min(2, Math.floor(scaled));
  const local = scaled - seg;
  const s =
    local < 0.15
      ? 0
      : local > 0.85
        ? 1
        : (() => {
            const u = (local - 0.15) / 0.7;
            return u * u * u * (u * (u * 6 - 15) + 10);
          })();
  return seg + s;
}

/**
 * Rows the wave has revealed are the only ones koi and terrarium draw. The reveal is
 * extended ahead of the scroll so the workers (one message and one frame behind) are
 * never late: a base lead plus a few frames of the current scroll speed, in wave progress.
 */
const REVEAL_LEAD = 0.03;
const REVEAL_LEAD_FRAMES = 4;
const REVEAL_LEAD_SAMPLES = 8;
/** Edge antialiasing and the bilinear upscale of the canvases (backing DPR <= 1.5 over a 2x screen). */
const REVEAL_MARGIN_PX = 6;
/** Messages are sent only when the revealed row count changes by a step. */
const REVEAL_STEP_PX = 4;

/** A jump larger than this (wave progress) re-evaluates once more after REVEAL_RELAX_MS, so the extra lead does not stay at rest. */
const REVEAL_RELAX_DP = 0.004;
const REVEAL_RELAX_MS = 140;

const quantizeReveal = (px: number) =>
  Math.ceil(px / REVEAL_STEP_PX) * REVEAL_STEP_PX;

const noopSubscribe = () => () => {};
const getIsSoftwareClient = () => getClientGpuTier() === "software";
const getIsSoftwareServer = () => false;

const OK: WarmResult = { ok: true };

export default function ScrollMonolithSection({
  heroSettled = true,
  loaderUp = false,
}: {
  heroSettled?: boolean;
  /**
   * The loading screen is up (and not skipped). On the hardware tiers the koi pond and the
   * terrarium then start at mount, so their one-time GPU work (shader compile and link,
   * texture upload, first draw) is done before the loader lets go, not during the reveal.
   * Without it they start as before: after the Hero intro, on the first scroll, or after 2.6 s.
   */
  loaderUp?: boolean;
}) {
  const runwayRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const occluderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isSoftware = useSyncExternalStore(
    noopSubscribe,
    getIsSoftwareClient,
    getIsSoftwareServer
  );
  const [pondActive, setPondActive] = useState(false);
  const [earlyScrolled, setEarlyScrolled] = useState(false);
  const swVitrineRef = useRef<SoftwareVitrineController | null>(null);
  const koiRevealRef = useRef<KoiRevealSetter | null>(null);
  const [startedUnderLoader, setStartedUnderLoader] = useState(
    () => Boolean(loaderUp && typeof window !== "undefined" && getClientGpuTier() !== "software")
  );
  const fastAssetsRef = useRef(Boolean(loaderUp || startedUnderLoader));
  useEffect(() => {
    fastAssetsRef.current = Boolean(loaderUp || startedUnderLoader);
  }, [loaderUp, startedUnderLoader]);

  // Latched: the loader going away must not tear the pipelines down again. The software tier
  // (main-thread canvas and CSS, no GPU one-time work) keeps its start on real scroll.
  if (loaderUp && !startedUnderLoader && getClientGpuTier() !== "software") {
    setStartedUnderLoader(true);
  }

  // Loader readiness items "koi" and "terrarium" (loader/items.ts). A pipeline reports when its
  // one-time GPU work is finished; these cases have nothing to warm and report at once.
  useEffect(() => {
    if (getClientGpuTier() === "software") {
      // Canvas 2D pond and CSS 3D vitrine: no shader compile or texture upload to wait for, and
      // they start on real scroll, which the loader locks. Nothing to wait for.
      reportPipelineWarm("koi", OK);
      reportPipelineWarm("terrarium", OK);
    } else {
      // `?without=koi` / `?without=terrarium`: no worker, no context, nothing to warm.
      if (!layerEnabled("koi")) reportPipelineWarm("koi", OK);
      if (!layerEnabled("terrarium")) reportPipelineWarm("terrarium", OK);
    }
    return () => {
      clearPipelineWarm("koi");
      clearPipelineWarm("terrarium");
    };
  }, []);

  const handleKoiWarm = useCallback((result: WarmResult) => reportPipelineWarm("koi", result), []);

  const canInit = isSoftware ? earlyScrolled : heroSettled || earlyScrolled || startedUnderLoader;

  useEffect(() => {
    if (canInit) return;
    const sw = isSoftware || getClientGpuTier() === "software";
    let initRaf = 0;
    if (typeof window !== "undefined" && window.scrollY >= (sw ? 4 : 1)) {
      initRaf = window.requestAnimationFrame(() => setEarlyScrolled(true));
    }
    const onEarlyScroll = () => {
      if (window.scrollY >= (sw ? 4 : 1)) {
        setEarlyScrolled(true);
      }
    };
    const onEarlyWheel = (e: WheelEvent) => {
      if (e.deltaY > 0) {
        setEarlyScrolled(true);
      }
    };
    const onEarlyTouchMove = () => {
      setEarlyScrolled(true);
    };
    // Software tier waits for real scroll so Hero startup & idle stay 100% uncontested;
    // Hardware/low tier uses a 2600ms safety ceiling after the 1.40s Hero morph settles.
    const timer = sw
      ? null
      : window.setTimeout(() => setEarlyScrolled(true), 2600);
    window.addEventListener("scroll", onEarlyScroll, { passive: true });
    window.addEventListener("wheel", onEarlyWheel, { passive: true });
    window.addEventListener("touchmove", onEarlyTouchMove, { passive: true });
    return () => {
      if (initRaf) window.cancelAnimationFrame(initRaf);
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("scroll", onEarlyScroll);
      window.removeEventListener("wheel", onEarlyWheel);
      window.removeEventListener("touchmove", onEarlyTouchMove);
    };
  }, [canInit, isSoftware]);

  // Unified scroll/drag controller: OffscreenCanvas Three.js Worker on HW GPU, CSS 3D Vitrine on software tier
  useEffect(() => {
    if (!canInit) return;
    const runway = runwayRef.current;
    const stage = stageRef.current;
    const sheet = sheetRef.current;
    const canvas = canvasRef.current;
    const gpuTier = getClientGpuTier();
    const useSoftware = isSoftware || gpuTier === "software";
    if (!runway || !stage || !sheet || (!useSoftware && !canvas)) return;

    let cancelled = false;
    let bridge: MonolithBridge | null = null;
    let removeWarmListener: (() => void) | null = null;
    let idleTextHandle: number | null = null;
    let idleTextTimer: number | null = null;
    let assetRafHandle = 0;

    const sendToWorker = (
      msg: MonolithWorkerIn,
      transfer?: Transferable[]
    ) => {
      if (!bridge) return;
      if (transfer) bridge.worker.postMessage(msg, transfer);
      else bridge.worker.postMessage(msg);
    };

    const startDeferredAssets = (targetBridge: MonolithBridge, fastMode: boolean) => {
      if (cancelled) return;
      const settled: Promise<unknown>[] = [];

      if (!targetBridge.texturesSent) {
        const texts = buildTransferableTextBitmaps(() => cancelled, fastMode)
          .then((bitmaps) => {
            if (cancelled) {
              for (const b of bitmaps) b.close();
              return;
            }
            if (bitmaps.length > 0) {
              targetBridge.texturesSent = true;
              sendToWorker({ type: "textures", bitmaps }, bitmaps);
            }
          })
          .catch(() => {});
        settled.push(texts);
      }

      if (!targetBridge.cloudsSent) {
        const clouds = buildTransferableCloudBitmaps()
          .then((cloudBitmaps) => {
            if (cancelled) {
              for (const b of cloudBitmaps) b.close();
              return;
            }
            if (cloudBitmaps.length > 0) {
              targetBridge.cloudsSent = true;
              sendToWorker(
                { type: "cloudTextures", bitmaps: cloudBitmaps },
                cloudBitmaps
              );
            }
          })
          .catch(() => {});
        settled.push(clouds);
      }

      // Everything the worker will be sent has been sent (or given up on): it can report warm.
      void Promise.all(settled).then(() => {
        if (!cancelled) sendToWorker({ type: "assetsSettled" });
      });
    };

    const initHardwareWorker = () => {
      if (cancelled || useSoftware || !canvas || bridge) return;
      // `?without=terrarium` (P0-05): no worker, context or loop.
      if (!layerEnabled("terrarium")) return;
      const b = getOrCreateMonolithWorker(canvas, gpuTier);
      if (!b) {
        // No Worker or OffscreenCanvas on this device: there is no terrarium to warm.
        reportPipelineWarm("terrarium", OK);
        return;
      }
      bridge = b;
      const deliver = (result: WarmResult) => reportPipelineWarm("terrarium", result);
      b.onWarm = deliver;
      removeWarmListener = () => {
        if (b.onWarm === deliver) b.onWarm = null;
      };
      // A reused bridge (a remount) may be warm already.
      if (b.warm) deliver(b.warm);

      if (!b.texturesSent || !b.cloudsSent) {
        if (fastAssetsRef.current) {
          startDeferredAssets(b, true);
        } else if (window.scrollY >= 1) {
          assetRafHandle = window.requestAnimationFrame(() => {
            assetRafHandle = 0;
            startDeferredAssets(b, false);
          });
        } else if (typeof window.requestIdleCallback === "function") {
          idleTextHandle = window.requestIdleCallback(
            () => {
              idleTextHandle = null;
              startDeferredAssets(b, false);
            },
            { timeout: 600 }
          );
        } else {
          idleTextTimer = window.setTimeout(() => {
            idleTextTimer = null;
            startDeferredAssets(b, false);
          }, 120);
        }
      } else {
        sendToWorker({ type: "assetsSettled" });
      }
    };

    // Cached layout offsets updated ONLY inside ResizeObserver / resize (0 reflows in scroll!)
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    let lastVw = window.innerWidth || 0;
    let stableVh = Math.max(window.innerHeight, 1);
    let heroRevealStart = 4;
    let spinStart = stableVh;
    let spinRange = Math.max(1, runway.offsetHeight - stableVh * 3.1);
    let featuredCoverY = runway.offsetHeight;
    let runwayIntersecting = true;
    let inView = false;
    let dragging = false;
    let touchDragCandidate = false;
    let touchStartX = 0;
    let touchStartY = 0;
    let lastDragX = 0;

    let lastAngleSent = Number.POSITIVE_INFINITY;
    let lastVisibleSent: boolean | null = null;

    // Reveal state (hardware tiers): cached geometry is refreshed in measure() only.
    const waveEnabled = layerEnabled("wave");
    let stageH = Math.max(window.innerHeight, 1);
    let terrariumTop = 0;
    let terrariumH = 0;
    let lastRevealP = 0;
    let relaxTimer: ReturnType<typeof setTimeout> | null = null;
    let lastKoiReveal: number | "all" | null = null;
    let lastTerrariumReveal: number | "all" | null = null;

    const emitVisibility = (visible: boolean) => {
      if (useSoftware) {
        swVitrineRef.current?.setVisibility(visible);
      } else {
        sendToWorker({ type: "visibility", inView: visible });
      }
    };

    const emitAngle = (targetAngleY: number) => {
      if (useSoftware) {
        swVitrineRef.current?.setTargetAngle(targetAngleY);
      } else {
        sendToWorker({ type: "scroll", targetAngleY });
      }
    };

    const emitPointer = (nx: number, ny: number) => {
      if (useSoftware) {
        swVitrineRef.current?.setPointer(nx, ny);
      } else {
        sendToWorker({ type: "pointer", nx, ny });
      }
    };

    const emitDrag = (isDragging: boolean, deltaX?: number) => {
      if (useSoftware) {
        swVitrineRef.current?.setDrag(isDragging, deltaX);
      } else {
        sendToWorker({ type: "drag", dragging: isDragging, deltaX });
      }
    };

    /**
     * Rows of koi and terrarium the wave clip can show right now, plus a lead (see
     * REVEAL_LEAD). Reads only `scrollY` and cached geometry.
     */
    const updateReveal = (sy: number, visible: boolean) => {
      let koiPx: number | "all" = 0;
      let terrariumPx: number | "all" = 0;
      if (visible) {
        const p = Math.max(
          0,
          Math.min(1, sy / (stageH * NOVAPHARM_WAVE_SPAN_VH))
        );
        const dp = Math.abs(p - lastRevealP);
        lastRevealP = p;
        if (dp > REVEAL_RELAX_DP && relaxTimer === null) {
          relaxTimer = setTimeout(() => {
            relaxTimer = null;
            updateScroll();
          }, REVEAL_RELAX_MS);
        }
        // Without the wave layer the sheet is shown unclipped; past the sweep nothing is clipped.
        let top = 1;
        if (!waveEnabled || p >= 0.999) {
          top = -1;
        } else {
          const lead = REVEAL_LEAD + dp * REVEAL_LEAD_FRAMES;
          for (let k = 0; k <= REVEAL_LEAD_SAMPLES; k++) {
            const pk = Math.min(1, p + (lead * k) / REVEAL_LEAD_SAMPLES);
            const b = novapharmWaveRevealTopNorm(pk);
            if (b < top) top = b;
          }
        }
        if (top <= 0) {
          koiPx = "all";
          terrariumPx = "all";
        } else if (top < 1) {
          const koiRows = quantizeReveal((1 - top) * stageH + REVEAL_MARGIN_PX);
          koiPx = koiRows >= stageH ? "all" : koiRows;
          const terrariumRows = quantizeReveal(
            terrariumTop + terrariumH - top * stageH + REVEAL_MARGIN_PX
          );
          terrariumPx =
            terrariumRows <= 0
              ? 0
              : terrariumRows >= terrariumH
                ? "all"
                : terrariumRows;
        }
      }
      if (koiPx !== lastKoiReveal) {
        // The pond sets its handle when it mounts; remember a value only once it was delivered.
        const setKoiReveal = koiRevealRef.current;
        if (setKoiReveal) {
          setKoiReveal(koiPx);
          lastKoiReveal = koiPx;
        }
      }
      if (terrariumPx !== lastTerrariumReveal && bridge) {
        lastTerrariumReveal = terrariumPx;
        sendToWorker({ type: "reveal", revealPx: terrariumPx });
      }
    };

    const setVisible = (visible: boolean, pondAnimActive: boolean) => {
      if (visible !== lastVisibleSent) {
        lastVisibleSent = visible;
        inView = visible;
        emitVisibility(visible);
      }
      setPondActive(pondAnimActive);
    };

    const updateScroll = () => {
      const sy = window.scrollY;
      // Hard-pause both AsciiKoiPondCanvas and 3D Vitrine whenever hidden,
      // above hero reveal threshold, or completely occluded by StudioFeaturedH2
      const visible =
        !document.hidden &&
        runwayIntersecting &&
        sy >= heroRevealStart &&
        sy < featuredCoverY + 2;
      const pondAnimActive =
        visible && (!useSoftware || sy >= heroRevealStart + stableVh * 0.85);
      setVisible(visible, pondAnimActive);
      if (!useSoftware) updateReveal(sy, visible);
      if (!visible) return;

      const p = Math.max(0, Math.min(1, (sy - spinStart) / spinRange));
      const faceProg = scrollToFaceProgress(p);
      const targetAngleY = -0.28 - faceProg * (Math.PI * 0.5);
      if (Math.abs(targetAngleY - lastAngleSent) > 0.0005) {
        lastAngleSent = targetAngleY;
        emitAngle(targetAngleY);
      }
    };

    const measure = () => {
      const nextVw = window.innerWidth || 0;
      const nextVh = Math.max(window.innerHeight, 1);
      // Lock scroll runway VH on mobile against < 150px URL-bar expand/collapse when width is unchanged
      if (
        !coarsePointer ||
        nextVw !== lastVw ||
        Math.abs(nextVh - stableVh) >= 150
      ) {
        lastVw = nextVw;
        stableVh = nextVh;
      }
      if (!useSoftware && bridge && canvas) {
        const w = Math.max(1, Math.round(canvas.clientWidth || 640));
        const h = Math.max(1, Math.round(canvas.clientHeight || 640));
        terrariumH = h;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
        if (w !== bridge.lastW || h !== bridge.lastH || dpr !== bridge.lastDpr) {
          bridge.lastW = w;
          bridge.lastH = h;
          bridge.lastDpr = dpr;
          sendToWorker({ type: "resize", width: w, height: h, dpr });
        }
      }
      const runwayRect = runway.getBoundingClientRect();
      const runwayTop = runwayRect.top + window.scrollY;
      runwayIntersecting = runwayRect.bottom > 0 && runwayRect.top < nextVh;
      // Runway is h-[580lvh]; derive exact CSS 100lvh in px so overlap & spin stay synced with -mt-[200lvh]
      const lvh = Math.max(runway.offsetHeight / 5.8, stableVh, 1);
      // The stage is h-lvh and the wave canvas fills it; the terrarium is centred in it.
      stageH = lvh;
      terrariumTop = (stageH - terrariumH) / 2;
      heroRevealStart = runwayTop + 4;
      // StudioFeaturedH2 overlaps the final 200vh of this runway so this stage stays pinned while it tilts flat
      const featuredTop = runwayTop + runway.offsetHeight - lvh * 2;
      spinStart = runwayTop + lvh;
      // All 4 faces finish spinning cleanly BEFORE StudioFeaturedH2's +15deg sheet starts sweeping up
      spinRange = Math.max(1, featuredTop - spinStart - lvh * 0.1);
      // Pause Koi Pond + 3D worker to 0% GPU the instant StudioFeaturedH2 sweeps in
      // (even earlier on software WebGL so double-section overlap stays silky smooth)
      featuredCoverY =
        featuredTop + (gpuTier === "software" ? stableVh * 0.45 : stableVh / 1.12);
      updateScroll();
    };

    if (!useSoftware) {
      initHardwareWorker();
    }

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    ro.observe(runway);

    window.addEventListener("scroll", updateScroll, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    document.addEventListener("visibilitychange", updateScroll);

    const onPointerMove = (e: PointerEvent) => {
      if (!inView) return;
      if (e.pointerType === "touch") {
        if (touchDragCandidate && !dragging) {
          const dx = e.clientX - touchStartX;
          const dy = e.clientY - touchStartY;
          if (Math.hypot(dx, dy) > 6) {
            if (Math.abs(dx) > Math.abs(dy) * 1.15) {
              dragging = true;
              touchDragCandidate = false;
              lastDragX = e.clientX;
              emitDrag(true);
            } else {
              // Vertical scroll intent — yield cleanly to native pan-y
              touchDragCandidate = false;
            }
          }
          return;
        }
        if (!dragging) return;
        const dx = e.clientX - lastDragX;
        lastDragX = e.clientX;
        emitDrag(true, dx);
        return;
      }
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      emitPointer(nx, ny);
      if (dragging) {
        const dx = e.clientX - lastDragX;
        lastDragX = e.clientX;
        emitDrag(true, dx);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, a")) return;
      if (e.pointerType === "touch") {
        touchDragCandidate = true;
        touchStartX = e.clientX;
        touchStartY = e.clientY;
        lastDragX = e.clientX;
        return;
      }
      dragging = true;
      lastDragX = e.clientX;
      emitDrag(true);
    };

    const onPointerUp = () => {
      touchDragCandidate = false;
      if (!dragging) return;
      dragging = false;
      emitDrag(false);
    };

    sheet.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });

    const io = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        runwayIntersecting = Boolean(latest?.isIntersecting);
        updateScroll();
      },
      { rootMargin: "0px", threshold: 0 }
    );
    io.observe(runway);

    return () => {
      cancelled = true;
      removeWarmListener?.();
      if (relaxTimer !== null) {
        clearTimeout(relaxTimer);
        relaxTimer = null;
      }
      if (assetRafHandle) {
        window.cancelAnimationFrame(assetRafHandle);
        assetRafHandle = 0;
      }
      if (
        idleTextHandle !== null &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleTextHandle);
        idleTextHandle = null;
      }
      if (idleTextTimer !== null) {
        window.clearTimeout(idleTextTimer);
        idleTextTimer = null;
      }
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("scroll", updateScroll);
      window.removeEventListener("resize", measure);
      document.removeEventListener("visibilitychange", updateScroll);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      sheet.removeEventListener("pointerdown", onPointerDown);
      emitVisibility(false);
      setPondActive(false);

      if (bridge && canvas) {
        const activeBridge = bridge;
        activeBridge.disposeTimer = setTimeout(() => {
          if (!canvas.isConnected) {
            activeBridge.worker.postMessage({ type: "dispose" } satisfies MonolithWorkerIn);
            activeBridge.worker.terminate();
            monolithBridges.delete(canvas);
          }
        }, 60);
      }
    };
  }, [canInit, isSoftware]);

  return (
    <section
      ref={runwayRef}
      data-zone="monolith"
      aria-label="Highlights 3D Monolith"
      className="pointer-events-none relative z-10 h-[580lvh] w-full bg-transparent text-white"
    >
      <div
        ref={stageRef}
        className="pointer-events-none sticky top-0 h-lvh w-full overflow-hidden"
      >
        {/* Opaque block in the backing colour, always behind an opaque part of the sheet (NovapharmWaveOverlay places it):
            no pixel changes, and the compositor skips the Hero layers under it. */}
        {!isSoftware && (
          <div
            ref={occluderRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#041315]"
            style={{ visibility: "hidden", transform: "translate3d(0,100%,0)" }}
          />
        )}
        {/* Flush Koi Pond + 3D Crystal Terrarium stage clipped dynamically along the rising Novapharm liquid wave */}
        <div
          ref={sheetRef}
          className="pointer-events-auto relative flex h-full w-full touch-pan-y cursor-grab items-center justify-center active:cursor-grabbing"
          style={{
            visibility: "hidden",
            clipPath: "polygon(0% 100%, 100% 100%, 100% 100%, 0% 100%)",
          }}
        >
          {/* Flush deep-pond backing */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 bg-[#041315]"
          />

          {/* Living 1-draw-call WebGL2 ASCII koi pond strictly behind the 3D monolith (0% GPU offscreen) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none"
            style={{ contain: "layout style paint" }}
          >
            <AsciiKoiPondCanvas
              active={pondActive}
              ready={canInit && layerEnabled("koi")}
              revealRef={koiRevealRef}
              onWarm={handleKoiWarm}
              className="pointer-events-none absolute inset-0 h-full w-full select-none"
            />
          </div>

          {/* Dedicated OffscreenCanvas Web Worker — Optical Crystal Botanical Terrarium (or CSS 3D Vitrine on software tier) */}
          {isSoftware ? (
            layerEnabled("terrarium") && <SoftwareVitrine3D controllerRef={swVitrineRef} />
          ) : (
            <canvas
              ref={canvasRef}
              aria-label="Interactive spinning 3D optical crystal botanical terrarium"
              className="relative z-20 block h-[min(86svh,780px)] w-[min(94vw,780px)] select-none"
            />
          )}
        </div>

        {/* 1:1 Novapharm luminous cyan-white liquid meniscus crest locked pixel-for-pixel to the clipped pond wave */}
        <NovapharmWaveOverlay clipTargetRef={sheetRef} occluderRef={occluderRef} />
      </div>
    </section>
  );
}
