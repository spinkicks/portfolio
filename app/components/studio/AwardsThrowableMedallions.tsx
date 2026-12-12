"use client";

import React, { useEffect, useRef, useState } from "react";
import { getClientGpuTier, type GpuTier } from "./gpuTier";
import { protoAwards } from "./studioData";
import type {
  ArenaSurfaceSource,
  AwardsArenaEngine,
  AwardsArenaWorkerIn,
  AwardsArenaWorkerOut,
  CursorMode,
  MineralPalette,
} from "./awards/arenaTypes";
import { MINERAL_PALETTES } from "./awards/mineralPalettes";
import {
  drawStoneFrontFaceSteps,
  drawStoneRearAlbedoOverlaySteps,
  drawStoneRearBumpOverlaySteps,
  resolveLoadedFonts,
} from "./awards/medallionTextures";
import type {
  AwardsMineralWorkerIn,
  AwardsMineralWorkerOut,
  MineralWorkerSpec,
} from "./awardsMineralWorker";
import { attachWorker, loopProbe, PERF, task } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";
import { noParallelCompileRequested } from "./core/noParallelCompile";
import { hooksField } from "./core/testHooksCore";
import { isWarmupFullSpeed, registerWarmup, type WarmupContext } from "./core/warmup";
import type { WarmResult } from "./core/warmMessage";
import {
  armPipelineGuard,
  clearPipelineWarm,
  reportPipelineProgress,
  reportPipelineWarm,
} from "./loader/items";

/** Warm-up order: the arena is reached at about y 6560, right after the gallery backdrop bake. */
const AWARDS_WARMUP_ORDER = 40;
/**
 * Under the loading screen the arena goes first: its workers take the longest (environment,
 * programs, synthesis), so they start before the other warm-ups use the main thread.
 */
const AWARDS_LOADER_WARMUP_ORDER = 0;

const WARM_OK: WarmResult = { ok: true };

/**
 * How `streamEngravedInlays` waits between its steps. Reaching the section by
 * scrolling paces it by animation frames (one canvas per frame, as always); the
 * warm-up paces it with the scheduler's idle slices and also yields inside every
 * canvas draw, so the main thread is never held for more than about 4 ms.
 */
type StreamPace = {
  /** Between two canvases. */
  frame: () => Promise<void>;
  /** Between the layers of one canvas. */
  slice: () => Promise<void>;
};
const RAF_PACE: StreamPace = {
  frame: () => nextAnimationFrame(),
  slice: () => Promise.resolve(),
};

const FONT_HARVEY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";

const MAX_RENDER_DPR = 1.5;
const PREWARM_MARGIN_PX = 700;
const VIEWPORT_MARGIN_PX = 40;
const PREWARM_ROOT_MARGIN = `${PREWARM_MARGIN_PX}px 0px ${PREWARM_MARGIN_PX}px 0px`;
const VIEWPORT_ROOT_MARGIN = `${VIEWPORT_MARGIN_PX}px 0px ${VIEWPORT_MARGIN_PX}px 0px`;

const STONE_PALETTES: MineralPalette[] = protoAwards.map(
  (_, idx) => MINERAL_PALETTES[idx % MINERAL_PALETTES.length]
);

const STONE_MINERAL_SPECS: MineralWorkerSpec[] = STONE_PALETTES.map(
  (palette, idx) => ({
    index: idx,
    pattern: palette.pattern,
    seed: palette.seed,
    stoneBase: palette.stoneBase,
    stoneDeep: palette.stoneDeep,
    stoneVein: palette.stoneVein,
    stoneHighlight: palette.stoneHighlight,
  })
);

type ArenaWorkerBridge = {
  worker: Worker;
  mineralWorker: Worker | null;
  /** A second synthesis worker for the last stones: the five stones take ~3.5 s on one thread. */
  mineralWorkerB: Worker | null;
  terminated: boolean;
  disposeTimer: ReturnType<typeof setTimeout> | null;
  sentFrontMask: number;
  sentRearMask: number;
  /** The worker reported "warm" (see `AwardsArenaWorkerOut`). */
  warm: boolean;
  lastW: number;
  lastH: number;
  lastDpr: number;
};

// WeakMap keyed by HTMLCanvasElement guarantees React StrictMode double-mount safety
// since transferControlToOffscreen() can only be invoked once per canvas element.
const arenaBridges = new WeakMap<HTMLCanvasElement, ArenaWorkerBridge>();

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = src.width;
  copy.height = src.height;
  const ctx = copy.getContext("2d");
  ctx?.drawImage(src, 0, 0);
  return copy;
}

function closeMineralWorkers(bridge: ArenaWorkerBridge): void {
  for (const key of ["mineralWorker", "mineralWorkerB"] as const) {
    const w = bridge[key];
    if (!w) continue;
    w.onmessage = null;
    w.onerror = null;
    w.terminate();
    bridge[key] = null;
  }
}

function terminateArenaBridge(
  canvas: HTMLCanvasElement,
  bridge: ArenaWorkerBridge,
  sendDispose: boolean
): void {
  if (bridge.terminated) return;
  bridge.terminated = true;
  if (bridge.disposeTimer !== null) {
    clearTimeout(bridge.disposeTimer);
    bridge.disposeTimer = null;
  }
  closeMineralWorkers(bridge);
  bridge.worker.onmessage = null;
  bridge.worker.onerror = null;
  if (sendDispose) {
    try {
      bridge.worker.postMessage({
        type: "dispose",
      } satisfies AwardsArenaWorkerIn);
    } catch {
      // Worker may already be terminating
    }
  }
  bridge.worker.terminate();
  if (arenaBridges.get(canvas) === bridge) {
    arenaBridges.delete(canvas);
  }
}

function getOrCreateArenaWorker(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
  reducedMotion: boolean,
  visible: boolean,
  gpuTier: GpuTier
): { bridge: ArenaWorkerBridge; reused: boolean } | null {
  const existing = arenaBridges.get(canvas);
  if (existing && !existing.terminated) {
    if (existing.disposeTimer !== null) {
      clearTimeout(existing.disposeTimer);
      existing.disposeTimer = null;
    }
    return { bridge: existing, reused: true };
  }

  if (
    typeof Worker === "undefined" ||
    typeof canvas.transferControlToOffscreen !== "function" ||
    typeof createImageBitmap !== "function"
  ) {
    return null;
  }

  try {
    const offscreen = canvas.transferControlToOffscreen();
    const worker = new Worker(
      new URL("./awardsArenaWorker.ts", import.meta.url),
      { type: "module" }
    );
    attachWorker(worker, "arena", "awards-arena");

    // Spawn dedicated zero-dependency mineral PBR synthesis worker in parallel so
    // awardsArenaWorker stays 100% free for instant raycasting, physics, and 120Hz WebGL.
    let mineralWorker: Worker | null = null;
    try {
      mineralWorker = new Worker(
        new URL("./awardsMineralWorker.ts", import.meta.url),
        { type: "module" }
      );
      attachWorker(mineralWorker, "mineral", "awards-arena");
    } catch {
      mineralWorker = null;
    }

    // Stones 0..2 (and the grain) on the first worker, the rest on a second one. Each stone is
    // synthesized from its own seed, so the bytes are the same however they are split.
    let mineralWorkerB: Worker | null = null;
    if (mineralWorker) {
      try {
        mineralWorkerB = new Worker(
          new URL("./awardsMineralWorker.ts", import.meta.url),
          { type: "module" }
        );
        // Not attached to the frame registry: it keeps one entry per thread name, and this worker
        // only computes (its tasks are not reported; it is sent no `perf` flag below).
      } catch {
        mineralWorkerB = null;
      }
    }
    const splitAt = mineralWorkerB ? Math.ceil(STONE_MINERAL_SPECS.length * 0.6) : STONE_MINERAL_SPECS.length;

    const bridge: ArenaWorkerBridge = {
      worker,
      mineralWorker,
      mineralWorkerB,
      terminated: false,
      disposeTimer: null,
      sentFrontMask: 0,
      sentRearMask: 0,
      warm: false,
      lastW: width,
      lastH: height,
      lastDpr: dpr,
    };

    // `hooks` (P0-05) is sent only when a test parameter is set.
    const initMsg: AwardsArenaWorkerIn = {
      ...hooksField(),
      type: "init",
      canvas: offscreen,
      width,
      height,
      dpr,
      reducedMotion,
      visible,
      palettes: STONE_PALETTES,
      useExternalMineralWorker: mineralWorker !== null,
      gpuTier,
      ...(noParallelCompileRequested() ? { noParallelCompile: true } : null),
      ...(PERF ? { perf: true } : null),
    };
    worker.postMessage(initMsg, [offscreen]);

    if (mineralWorker) {
      let mineralPending = mineralWorkerB ? 2 : 1;
      const onMineralMessage = (event: MessageEvent<AwardsMineralWorkerOut>) => {
        if (bridge.terminated) return;
        const msg = event.data;
        if (!msg) return;
        if (msg.type === "limestoneGrain") {
          const out: AwardsArenaWorkerIn = {
            type: "limestoneGrain",
            width: msg.width,
            height: msg.height,
            data: msg.data,
          };
          bridge.worker.postMessage(out, [msg.data]);
        } else if (msg.type === "stone") {
          performance.mark(`awards-arena:mineral-stone-${msg.index}`);
          const out: AwardsArenaWorkerIn = {
            type: "stoneMineral",
            index: msg.index,
            stoneWidth: msg.stoneWidth,
            stoneHeight: msg.stoneHeight,
            albedo: msg.albedo,
            normal: msg.normal,
            roughness: msg.roughness,
            rearSize: msg.rearSize,
            rearBase: msg.rearBase,
            rearBumpBase: msg.rearBumpBase,
          };
          bridge.worker.postMessage(out, [
            msg.albedo,
            msg.normal,
            msg.roughness,
            msg.rearBase,
            msg.rearBumpBase,
          ]);
        } else if (msg.type === "done") {
          mineralPending -= 1;
          if (mineralPending > 0) return;
          performance.mark("awards-arena:mineral-done");
          bridge.worker.postMessage({
            type: "mineralDone",
          } satisfies AwardsArenaWorkerIn);
          closeMineralWorkers(bridge);
        }
      };
      const onMineralError = () => {
        closeMineralWorkers(bridge);
        if (!bridge.terminated) {
          bridge.worker.postMessage({
            type: "fallbackMineralSynthesis",
          } satisfies AwardsArenaWorkerIn);
        }
      };
      mineralWorker.onmessage = onMineralMessage;
      mineralWorker.onerror = onMineralError;
      if (mineralWorkerB) {
        mineralWorkerB.onmessage = onMineralMessage;
        mineralWorkerB.onerror = onMineralError;
      }

      const synthMsg: AwardsMineralWorkerIn = {
        type: "synthesize",
        specs: STONE_MINERAL_SPECS.slice(0, splitAt),
        stoneWidth: 1024,
        stoneHeight: 384,
        rearSize: 512,
        grainSize: 512,
        ...(PERF ? { perf: true } : null),
        ...hooksField(),
      };
      mineralWorker.postMessage(synthMsg);
      if (mineralWorkerB) {
        mineralWorkerB.postMessage({
          type: "synthesize",
          specs: STONE_MINERAL_SPECS.slice(splitAt),
          stoneWidth: 1024,
          stoneHeight: 384,
          rearSize: 512,
          grainSize: 512,
          skipGrain: true,
          ...hooksField(),
        } satisfies AwardsMineralWorkerIn);
      }
    }

    arenaBridges.set(canvas, bridge);
    return { bridge, reused: false };
  } catch {
    return null;
  }
}

export default function AwardsThrowableMedallions() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [cursorMode, setCursorMode] = useState<CursorMode>("default");

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const stageEl = stageRef.current;
    const initialCanvas = canvasRef.current;
    if (!sectionEl || !stageEl || !initialCanvas) return;

    // Loader readiness item "awards-arena" (loader/items.ts): done when the arena worker reports
    // warm (see `AwardsArenaWorkerOut`). Where there is no worker arena to warm ahead of time
    // (layer off, no Worker support) it is done at once. The software tier's main-thread arena is
    // built and its inlays drawn under the loader (the warm-up below) and reports when that is done.
    if (!layerEnabled("awards-arena")) reportPipelineWarm("awards-arena", WARM_OK);

    let disposed = false;
    let initialized = false;
    let isInViewport = false;
    let isTabVisible = !document.hidden;
    let lastVisibleSent: boolean | null = null;

    let activeBridge: ArenaWorkerBridge | null = null;
    let fallbackEngine: AwardsArenaEngine | null = null;
    let fallbackCanvas: HTMLCanvasElement | null = null;
    let fallbackFrontMask = 0;
    let fallbackRearMask = 0;

    let currentCursor: CursorMode = "default";
    let lastReportedActive: number | null = null;
    let isGrabbing = false;
    let downPointerId: number | null = null;
    let activePointerId: number | null = null;
    let lastNdcX = Number.NaN;
    let lastNdcY = Number.NaN;
    let fallbackStarted = false;

    // Warm-up bookkeeping. `warmPromise` resolves when the arena worker reports
    // "warm" (everything applied and drawn once off screen), or when the arena
    // turned out to run on the main thread (which is not warmed ahead of time).
    let streamPace: StreamPace = RAF_PACE;
    let streamDone: Promise<void> | null = null;
    let markWarm: () => void = () => {};
    const warmPromise = new Promise<void>((resolve) => {
      markWarm = resolve;
    });

    const measureSectionInRange = (marginPx: number): boolean => {
      const rect = sectionEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const vh = window.innerHeight || 900;
      return rect.bottom >= -marginPx && rect.top <= vh + marginPx;
    };

    isInViewport = measureSectionInRange(VIEWPORT_MARGIN_PX);

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    const postToWorker = (
      msg: AwardsArenaWorkerIn,
      transfer?: Transferable[]
    ) => {
      if (!activeBridge) return;
      if (transfer) {
        activeBridge.worker.postMessage(msg, transfer);
      } else {
        activeBridge.worker.postMessage(msg);
      }
    };

    const applyInteractiveState = (
      nextActive: number | null,
      nextCursor: CursorMode
    ) => {
      if (disposed) return;
      if (nextActive !== lastReportedActive) {
        lastReportedActive = nextActive;
        setActiveIndex(nextActive);
      }
      if (nextCursor !== currentCursor) {
        currentCursor = nextCursor;
        setCursorMode(nextCursor);
      }
    };

    const applyGrabState = (grabbing: boolean, pointerId: number) => {
      if (disposed) return;
      if (grabbing) {
        if (downPointerId !== pointerId) return;
        isGrabbing = true;
        activePointerId = pointerId;
        try {
          if (!stageEl.hasPointerCapture(pointerId)) {
            stageEl.setPointerCapture(pointerId);
          }
        } catch {
          // Pointer may already have ended before worker round-trip completed
        }
      } else {
        isGrabbing = false;
        if (activePointerId === pointerId) {
          try {
            if (stageEl.hasPointerCapture(pointerId)) {
              stageEl.releasePointerCapture(pointerId);
            }
          } catch {
            // Ignore already-released capture
          }
          activePointerId = null;
        }
      }
    };

    const getStageDimensions = () => {
      const rect = stageEl.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width || 960));
      const height = Math.max(1, Math.floor(rect.height || 340));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_RENDER_DPR);
      return { width, height, dpr };
    };

    const clientToNdc = (
      clientX: number,
      clientY: number
    ): { nx: number; ny: number } | null => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        nx: ((clientX - rect.left) / rect.width) * 2 - 1,
        ny: -((clientY - rect.top) / rect.height) * 2 + 1,
      };
    };

    const syncVisibility = () => {
      const nextVisible = isInViewport && isTabVisible;
      if (nextVisible === lastVisibleSent) return;
      lastVisibleSent = nextVisible;
      if (activeBridge) {
        postToWorker({ type: "setVisible", visible: nextVisible });
      } else if (fallbackEngine) {
        fallbackEngine.setVisible(nextVisible);
      }
    };

    const syncResize = () => {
      const { width, height, dpr } = getStageDimensions();
      if (activeBridge) {
        if (
          width !== activeBridge.lastW ||
          height !== activeBridge.lastH ||
          dpr !== activeBridge.lastDpr
        ) {
          activeBridge.lastW = width;
          activeBridge.lastH = height;
          activeBridge.lastDpr = dpr;
          postToWorker({ type: "resize", width, height, dpr });
        }
      } else if (fallbackEngine) {
        fallbackEngine.resize(width, height, dpr);
      }
    };

    /** Loader counter: the inlays sent so far (front and rear of each stone), at most 90% until the worker is warm. */
    const reportArenaProgress = () => {
      if (!activeBridge) return;
      const popcount = (m: number) => {
        let n = 0;
        for (let b = m; b > 0; b >>= 1) n += b & 1;
        return n;
      };
      const sent = popcount(activeBridge.sentFrontMask) + popcount(activeBridge.sentRearMask);
      reportPipelineProgress("awards-arena", (0.9 * sent) / (2 * protoAwards.length));
    };

    /**
     * Chunked 1-canvas-per-RAF typography & botanical engraving pipeline (~2-3ms/frame).
     * Runs after `document.fonts.ready` so Cormorant Garamond & Geist render razor-sharp
     * and transfers zero-copy ImageBitmaps to the OffscreenCanvas 3D worker (0ms scroll hitch).
     */
    const streamEngravedInlays = async (
      mode: "worker" | "fallback",
      pace: StreamPace = RAF_PACE
    ) => {
      if (document.fonts?.ready) {
        try {
          await document.fonts.ready;
        } catch {
          // Proceed with fallback fonts if FontFaceSet rejects
        }
      }
      if (disposed) return;

      const fonts = resolveLoadedFonts();
      // The faces the canvases draw with, in the weights they use: a canvas silently draws with the
      // fallback font for a face that has not loaded yet, and the page may not have asked for them
      // (this runs under the loader, before the sections below the Hero have been laid out).
      if (document.fonts?.load) {
        const sample = "Aa0 \u00b7 \u2014";
        await Promise.all([
          `700 20px ${fonts.cormorant}`,
          `600 20px ${fonts.cormorant}`,
          `700 20px ${fonts.sans}`,
          `700 20px ${fonts.mono}`,
        ].map((face) => document.fonts.load(face, sample).catch(() => []))).catch(() => undefined);
        if (disposed) return;
      }
      // The network steps are over: from here the arena's own 30 s guard runs (`armPipelineGuard`).
      if (mode === "worker") armPipelineGuard("awards-arena");
      const gpuTier = getClientGpuTier();
      const isSoftware = gpuTier === "software";
      const faceSize = 1024;

      const faceCanvas = document.createElement("canvas");
      faceCanvas.width = faceSize;
      faceCanvas.height = faceSize;

      const bumpCanvas = document.createElement("canvas");
      bumpCanvas.width = isSoftware ? 1 : 512;
      bumpCanvas.height = isSoftware ? 1 : 512;

      const canBitmap = typeof createImageBitmap === "function";
      const bitmapOrient: ImageOrientation = isSoftware ? "none" : "flipY";
      const isModeAlive = () =>
        !disposed &&
        (mode === "worker" ? activeBridge !== null : fallbackEngine !== null);
      /** Runs a stepped draw, waiting `pace.slice()` between its steps. */
      const runDraw = async (
        steps: Generator<void, void, void>,
        target: HTMLCanvasElement
      ) => {
        for (;;) {
          if (steps.next().done) return;
          if (pace !== RAF_PACE) {
            // Make the browser rasterize what this step recorded now (a 1 px snapshot
            // needs the canvas up to date), so the raster work is spread over the steps
            // instead of landing in whichever call reads the canvas at the end.
            createImageBitmap(target, 0, 0, 1, 1).then(
              (bitmap) => bitmap.close(),
              () => {}
            );
          }
          await pace.slice();
          if (!isModeAlive()) return;
        }
      };

      try {
        // Phase 1: Front faces (1 canvas per RAF frame — immediately crisp & visible)
        for (let i = 0; i < protoAwards.length; i++) {
          const bit = 1 << i;
          const alreadySent =
            mode === "worker"
              ? Boolean(activeBridge && (activeBridge.sentFrontMask & bit))
              : Boolean(fallbackFrontMask & bit);
          if (alreadySent) continue;

          await pace.frame();
          if (!isModeAlive()) return;

          await runDraw(
            drawStoneFrontFaceSteps(
              faceCanvas,
              protoAwards[i],
              i,
              STONE_PALETTES[i],
              fonts
            ),
            faceCanvas
          );
          if (!isModeAlive()) return;

          if (mode === "worker") {
            const bitmap = await createImageBitmap(faceCanvas, {
              imageOrientation: bitmapOrient,
            });
            if (!isModeAlive() || !activeBridge) {
              bitmap.close();
              return;
            }
            activeBridge.sentFrontMask |= bit;
            postToWorker({ type: "frontInlay", index: i, bitmap }, [bitmap]);
            reportArenaProgress();
          } else if (fallbackEngine) {
            const source: ArenaSurfaceSource = canBitmap
              ? await createImageBitmap(faceCanvas, {
                  imageOrientation: bitmapOrient,
                })
              : cloneCanvas(faceCanvas);
            if (!isModeAlive() || !fallbackEngine) {
              if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
                source.close();
              }
              return;
            }
            fallbackFrontMask |= bit;
            fallbackEngine.applyFrontInlay(i, source);
          }
        }

        // Phase 2: Rear carved `D · O` botanical overlays + relief bump overlays (1 canvas per RAF frame)
        for (let i = 0; i < protoAwards.length; i++) {
          const bit = 1 << i;
          const alreadySent =
            mode === "worker"
              ? Boolean(activeBridge && (activeBridge.sentRearMask & bit))
              : Boolean(fallbackRearMask & bit);
          if (alreadySent) continue;

          await pace.frame();
          if (!isModeAlive()) return;

          await runDraw(
            drawStoneRearAlbedoOverlaySteps(
              faceCanvas,
              protoAwards[i],
              i,
              protoAwards.length,
              STONE_PALETTES[i],
              fonts
            ),
            faceCanvas
          );
          if (!isModeAlive()) return;

          const albedoSource: ArenaSurfaceSource =
            mode === "worker" || canBitmap
              ? await createImageBitmap(faceCanvas)
              : cloneCanvas(faceCanvas);

          if (!isModeAlive()) {
            if (
              typeof ImageBitmap !== "undefined" &&
              albedoSource instanceof ImageBitmap
            ) {
              albedoSource.close();
            }
            return;
          }

          let bumpSource: ArenaSurfaceSource;
          if (isSoftware) {
            bumpSource = cloneCanvas(bumpCanvas);
          } else {
            await pace.frame();
            if (!isModeAlive()) {
              if (
                typeof ImageBitmap !== "undefined" &&
                albedoSource instanceof ImageBitmap
              ) {
                albedoSource.close();
              }
              return;
            }

            await runDraw(
              drawStoneRearBumpOverlaySteps(
                bumpCanvas,
                protoAwards[i],
                i,
                protoAwards.length,
                fonts
              ),
              bumpCanvas
            );

            bumpSource =
              mode === "worker" || canBitmap
                ? await createImageBitmap(bumpCanvas)
                : cloneCanvas(bumpCanvas);
          }

          if (!isModeAlive()) {
            if (
              typeof ImageBitmap !== "undefined" &&
              albedoSource instanceof ImageBitmap
            ) {
              albedoSource.close();
            }
            if (
              typeof ImageBitmap !== "undefined" &&
              bumpSource instanceof ImageBitmap
            ) {
              bumpSource.close();
            }
            return;
          }

          if (mode === "worker" && activeBridge) {
            const albedoBmp = albedoSource as ImageBitmap;
            const bumpBmp = bumpSource as ImageBitmap;
            activeBridge.sentRearMask |= bit;
            reportArenaProgress();
            postToWorker(
              {
                type: "rearOverlay",
                index: i,
                albedoOverlay: albedoBmp,
                bumpOverlay: bumpBmp,
              },
              [albedoBmp, bumpBmp]
            );
          } else if (fallbackEngine) {
            fallbackRearMask |= bit;
            fallbackEngine.applyRearOverlay(i, albedoSource, bumpSource);
          }
        }
      } finally {
        // Release temporary 2D canvas backing stores promptly
        faceCanvas.width = 0;
        faceCanvas.height = 0;
        bumpCanvas.width = 0;
        bumpCanvas.height = 0;
      }
    };

    let fallbackStart: Promise<void> | null = null;
    const startFallbackArena = async (needsReplacementCanvas: boolean) => {
      if (disposed || fallbackStarted) return;
      fallbackStarted = true;
      markWarm();

      let targetCanvas: HTMLCanvasElement = initialCanvas;
      if (needsReplacementCanvas) {
        initialCanvas.style.display = "none";
        const replacement = document.createElement("canvas");
        replacement.setAttribute("aria-hidden", "true");
        replacement.className = "block h-full w-full";
        stageEl.appendChild(replacement);
        fallbackCanvas = replacement;
        targetCanvas = replacement;
      }

      try {
        const gpuTier = getClientGpuTier();
        const { width, height, dpr } = getStageDimensions();
        const visible = isInViewport && isTabVisible;
        const opts = {
          mode: "main" as const,
          canvas: targetCanvas,
          width,
          height,
          dpr: gpuTier === "software" ? 1 : dpr,
          reducedMotion: reducedMotionQuery.matches,
          visible,
          palettes: STONE_PALETTES,
          gpuTier,
          onInteractiveState: applyInteractiveState,
          onGrabState: applyGrabState,
          isCancelled: () => disposed,
        };

        const engine =
          gpuTier === "software"
            ? (await import("./awards/softwareMineralArena")).createSoftwareMineralArena(
                opts
              )
            : await (
                await import("./awardsArenaWorker")
              ).createAwardsArenaEngine(
                PERF
                  ? {
                      ...opts,
                      loopProbe,
                      task,
                      perf: true,
                      attachMineralWorker: (w: Worker) =>
                        attachWorker(w, "mineral", "awards-arena"),
                    }
                  : opts
              );

        if (!engine || disposed) {
          engine?.dispose();
          return;
        }

        fallbackEngine = engine;
        lastVisibleSent = visible;
        syncResize();
        syncVisibility();
        streamDone = streamEngravedInlays("fallback", streamPace);
        await streamDone;
      } catch {
        // Gracefully leave screen-reader recognition list accessible if canvas is unavailable
      }
    };

    const ro = new ResizeObserver(() => {
      if (initialized) {
        syncResize();
      }
    });

    const initArena = () => {
      if (disposed || initialized) return;
      // `?without=awards-arena` (P0-05): no context, worker or loop.
      if (!layerEnabled("awards-arena")) return;
      initialized = true;

      if (!isInViewport) {
        isInViewport = measureSectionInRange(VIEWPORT_MARGIN_PX);
      }
      const gpuTier = getClientGpuTier();
      if (gpuTier === "software") {
        fallbackStart = startFallbackArena(false);
        ro.observe(stageEl);
        return;
      }

      const { width, height, dpr } = getStageDimensions();
      const visible = isInViewport && isTabVisible;
      const workerResult = getOrCreateArenaWorker(
        initialCanvas,
        width,
        height,
        dpr,
        reducedMotionQuery.matches,
        visible,
        gpuTier
      );

      if (workerResult) {
        const { bridge, reused } = workerResult;
        activeBridge = bridge;
        lastVisibleSent = visible;

        bridge.worker.onmessage = (
          event: MessageEvent<AwardsArenaWorkerOut>
        ) => {
          if (disposed) return;
          const msg = event.data;
          if (!msg) return;
          if (msg.type === "interactiveState") {
            applyInteractiveState(msg.activeIndex, msg.cursorMode);
          } else if (msg.type === "grabState") {
            applyGrabState(msg.grabbing, msg.pointerId);
          } else if (msg.type === "warm") {
            bridge.warm = true;
            markWarm();
            performance.mark("awards-arena:warm");
            reportPipelineWarm("awards-arena", WARM_OK);
          } else if (msg.type === "initError") {
            reportPipelineWarm("awards-arena", { ok: false, reason: "arena worker could not start" });
            terminateArenaBridge(initialCanvas, bridge, false);
            activeBridge = null;
            void startFallbackArena(true);
          }
        };

        bridge.worker.onerror = (event: ErrorEvent) => {
          if (disposed || !activeBridge) return;
          reportPipelineWarm("awards-arena", {
            ok: false,
            reason: `arena worker error: ${event.message || "unknown"}`,
          });
          terminateArenaBridge(initialCanvas, bridge, false);
          activeBridge = null;
          void startFallbackArena(true);
        };

        if (reused) {
          syncResize();
          postToWorker({
            type: "setReducedMotion",
            reducedMotion: reducedMotionQuery.matches,
          });
          postToWorker({ type: "setVisible", visible });
          if (bridge.warm) {
            markWarm();
            reportPipelineWarm("awards-arena", WARM_OK);
          }
        }

        performance.mark("awards-arena:worker-created");
        streamDone = streamEngravedInlays("worker", streamPace).then(() => {
          performance.mark("awards-arena:inlays-sent");
        });
      } else {
        // No Worker or OffscreenCanvas: the arena runs on the main thread and is not warmed ahead.
        reportPipelineWarm("awards-arena", WARM_OK);
        void startFallbackArena(false);
      }

      ro.observe(stageEl);
    };

    let prewarmObserver: IntersectionObserver | null = null;

    const ensureInteractiveVisibility = () => {
      if (disposed) return;
      if (!initialized) {
        isInViewport = true;
        prewarmObserver?.disconnect();
        initArena();
      }
      if (!isInViewport && !document.hidden) {
        isInViewport = true;
      }
      syncVisibility();
    };

    // Lightweight DOM pointer & lifecycle forwarding (0ms 3D work on main thread)
    const onPointerEnter = (e: PointerEvent) => {
      ensureInteractiveVisibility();
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;
      const timeMs = performance.now();
      if (activeBridge) {
        postToWorker({
          type: "pointerenter",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerEnter(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          timeMs
        );
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      // On touch, only forward moves while actively grabbing a stone so page scrolling
      // never triggers hover raycasts or stone nudges.
      if (e.pointerType === "touch" && downPointerId === null && !isGrabbing) {
        return;
      }
      ensureInteractiveVisibility();
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      if (
        !isGrabbing &&
        downPointerId === null &&
        Math.abs(ndc.nx - lastNdcX) < 1e-5 &&
        Math.abs(ndc.ny - lastNdcY) < 1e-5
      ) {
        return;
      }
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;

      const timeMs = performance.now();

      if (activeBridge) {
        postToWorker({
          type: "pointermove",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerMove(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          timeMs
        );
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      ensureInteractiveVisibility();
      downPointerId = e.pointerId;
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;

      // Capture synchronously when hovering a stone on non-touch pointers for zero-latency dragging;
      // on touch, let touch-pan-y handle vertical scroll cancellation naturally.
      if (e.pointerType !== "touch" && currentCursor === "grab") {
        try {
          stageEl.setPointerCapture(e.pointerId);
          activePointerId = e.pointerId;
        } catch {
          // Ignore if capture is rejected
        }
      }

      const timeMs = performance.now();
      if (activeBridge) {
        postToWorker({
          type: "pointerdown",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerDown(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          e.pointerId,
          timeMs
        );
      }
    };

    const finishPointer = (e: PointerEvent, allowClick: boolean) => {
      if (
        downPointerId !== e.pointerId &&
        activePointerId !== e.pointerId &&
        !isGrabbing
      ) {
        return;
      }
      if (downPointerId === e.pointerId) {
        downPointerId = null;
      }
      isGrabbing = false;
      try {
        if (stageEl.hasPointerCapture(e.pointerId)) {
          stageEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore already-released capture
      }
      if (activePointerId === e.pointerId) {
        activePointerId = null;
      }

      const ndc = clientToNdc(e.clientX, e.clientY) ?? { nx: 99, ny: 99 };
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;
      const timeMs = performance.now();

      if (activeBridge) {
        postToWorker({
          type: "pointerup",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          allowClick,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerUp(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          allowClick,
          timeMs
        );
      }
    };

    const onWindowPointerUp = (e: PointerEvent) => finishPointer(e, true);
    const onWindowPointerCancel = (e: PointerEvent) => finishPointer(e, false);
    const onLostPointerCapture = (e: PointerEvent) => {
      if (activePointerId === e.pointerId || isGrabbing) {
        finishPointer(e, false);
      }
    };
    const onWindowBlur = () => {
      if (downPointerId === null && activePointerId === null && !isGrabbing) {
        return;
      }
      const captureId = activePointerId ?? downPointerId;
      downPointerId = null;
      activePointerId = null;
      isGrabbing = false;
      if (captureId !== null) {
        try {
          if (stageEl.hasPointerCapture(captureId)) {
            stageEl.releasePointerCapture(captureId);
          }
        } catch {
          // Ignore already-released capture
        }
      }
      const timeMs = performance.now();
      if (activeBridge) {
        postToWorker({
          type: "pointerup",
          nx: 99,
          ny: 99,
          clientX: 0,
          clientY: 0,
          allowClick: false,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerUp(99, 99, 0, 0, false, timeMs);
      }
    };

    const onPointerLeave = () => {
      lastNdcX = Number.NaN;
      lastNdcY = Number.NaN;
      if (activeBridge) {
        postToWorker({ type: "pointerleave" });
      } else {
        fallbackEngine?.onPointerLeave();
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      ensureInteractiveVisibility();
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      if (activeBridge) {
        postToWorker({ type: "dblclick", nx: ndc.nx, ny: ndc.ny });
      } else {
        fallbackEngine?.onDoubleClick(ndc.nx, ndc.ny);
      }
    };

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible) {
        isInViewport = measureSectionInRange(VIEWPORT_MARGIN_PX);
      }
      syncVisibility();
    };

    const onWindowResize = () => {
      if (initialized) {
        syncResize();
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      if (activeBridge) {
        postToWorker({ type: "setReducedMotion", reducedMotion: e.matches });
      } else {
        fallbackEngine?.setReducedMotion(e.matches);
      }
    };

    // Always bind lightweight pointer & lifecycle listeners on mount so even
    // instant jumps or clicks before IntersectionObserver delivers are never missed.
    stageEl.addEventListener("pointerenter", onPointerEnter);
    stageEl.addEventListener("pointermove", onPointerMove);
    stageEl.addEventListener("pointerdown", onPointerDown);
    stageEl.addEventListener("pointerleave", onPointerLeave);
    stageEl.addEventListener("lostpointercapture", onLostPointerCapture);
    stageEl.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("resize", onWindowResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    // Warm-up: build the arena (workers, shaders, synthesis, inlays, first off-screen
    // draw) in idle time long before it scrolls into view, so showing it costs nothing.
    // Scrolling here first still works as before: `initArena` is idempotent and the
    // scroll-driven triggers below stay in place. The software tier runs the arena on
    // the main thread and is left to the scroll-driven path.
    // Under the loading screen (the scheduler runs at full speed for it) the arena starts first and
    // lets the other warm-ups go while its inlays stream; after it, the order is the visitor's.
    const underLoader = isWarmupFullSpeed();
    const unregisterWarmup = registerWarmup(
      "awards-arena",
      async (ctx: WarmupContext) => {
        if (disposed || !layerEnabled("awards-arena")) return;
        const software = getClientGpuTier() === "software";
        // The software tier's arena is main-thread work: warmed only while the loader waits for it
        // (it used to be built when the visitor scrolled in), never in idle time afterwards.
        if (software && !underLoader) return;
        if (!initialized) {
          // The main-thread part (the engraved inlays) runs in the scheduler's slices.
          streamPace = {
            frame: () => ctx.checkpoint(),
            slice: () => ctx.checkpoint(),
          };
          initArena();
        }
        if (software) {
          // Built and drawn (hidden) on the main thread, in the scheduler's slices.
          await fallbackStart;
          await streamDone;
          reportPipelineWarm("awards-arena", WARM_OK);
          return;
        }
        if (!activeBridge) return; // main-thread fallback: nothing to wait for
        if (underLoader) ctx.handoff();
        await streamDone;
        // From here on the work is in the arena and mineral workers and the GPU process.
        ctx.handoff();
        await warmPromise;
      },
      underLoader ? AWARDS_LOADER_WARMUP_ORDER : AWARDS_WARMUP_ORDER
    );

    // Reuse an already-transferred worker canvas immediately on StrictMode remount,
    // or initialize immediately if already within the prewarm/viewport range on mount.
    if (
      arenaBridges.has(initialCanvas) ||
      isInViewport ||
      measureSectionInRange(PREWARM_MARGIN_PX)
    ) {
      initArena();
    }

    // 1. Pre-warm OffscreenCanvas WebGL worker ~2400px before scrolling into Recognition (0ms main-thread hitch)
    prewarmObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          prewarmObserver?.disconnect();
          initArena();
        }
      },
      { rootMargin: PREWARM_ROOT_MARGIN, threshold: 0 }
    );
    if (!initialized) {
      prewarmObserver.observe(sectionEl);
    }

    // 2. Hard offscreen RAF pause (0% GPU/CPU whenever outside viewport or tab hidden).
    // Always read the LATEST entry (`entries[entries.length - 1]`) so batched scroll
    // transitions like `[false, true]` never leave `isInViewport` stuck at stale `false`.
    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (!latest) return;
        const nextInView = latest.isIntersecting;
        isInViewport = nextInView;
        if (nextInView) {
          prewarmObserver?.disconnect();
          initArena();
        }
        syncVisibility();
      },
      { rootMargin: VIEWPORT_ROOT_MARGIN, threshold: 0.01 }
    );
    visibilityObserver.observe(sectionEl);

    return () => {
      disposed = true;
      unregisterWarmup();
      markWarm();
      clearPipelineWarm("awards-arena");
      prewarmObserver?.disconnect();
      visibilityObserver.disconnect();
      ro.disconnect();

      stageEl.removeEventListener("pointerenter", onPointerEnter);
      stageEl.removeEventListener("pointermove", onPointerMove);
      stageEl.removeEventListener("pointerdown", onPointerDown);
      stageEl.removeEventListener("pointerleave", onPointerLeave);
      stageEl.removeEventListener("lostpointercapture", onLostPointerCapture);
      stageEl.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("pointerup", onWindowPointerUp);
      window.removeEventListener("pointercancel", onWindowPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("resize", onWindowResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);

      if (activeBridge) {
        const bridge = activeBridge;
        activeBridge = null;
        bridge.worker.onmessage = null;
        bridge.worker.onerror = null;
        bridge.worker.postMessage({
          type: "setVisible",
          visible: false,
        } satisfies AwardsArenaWorkerIn);

        bridge.disposeTimer = setTimeout(() => {
          if (!initialCanvas.isConnected) {
            terminateArenaBridge(initialCanvas, bridge, true);
          }
        }, 60);
      }

      if (fallbackEngine) {
        fallbackEngine.dispose();
        fallbackEngine = null;
      }
      if (fallbackCanvas && fallbackCanvas.parentElement === stageEl) {
        stageEl.removeChild(fallbackCanvas);
        fallbackCanvas = null;
        initialCanvas.style.display = "";
      }
    };
  }, []);

  const activeAward = activeIndex !== null ? protoAwards[activeIndex] : null;

  return (
    <section
      ref={sectionRef}
      aria-label="Recognition — Alpine Mineral & Botanical Stone Talismans"
      className="pointer-events-auto relative w-full bg-transparent text-[#111215]"
    >
      <div className="w-full pt-10 pb-12 md:pt-8 md:pb-12">
        {/* Clean upright Harvey serif heading aligned with Experience above */}
        <div className="mx-auto mb-2 w-full max-w-[1280px] px-6 sm:px-10 md:px-14">
          <h2
            className="text-[clamp(2.2rem,3.9vw,3.35rem)] leading-[0.98] tracking-[-0.025em] text-[#111215]"
            style={{ fontFamily: FONT_HARVEY, fontWeight: 400 }}
          >
            Recognition
          </h2>
        </div>

        {/* 100% open & borderless transparent OffscreenCanvas Three.js arena floating over misty alpine pines */}
        <div className="relative mx-auto h-[500px] w-full max-w-[1320px] md:h-[340px]">
          <div
            ref={stageRef}
            role="region"
            aria-label="Awards & Recognition — grab, throw, or click any botanical mineral stone to flip"
            className={`absolute inset-0 select-none touch-pan-y ${
              cursorMode === "grabbing"
                ? "cursor-grabbing"
                : cursorMode === "grab"
                  ? "cursor-grab"
                  : "cursor-default"
            }`}
          >
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="block h-full w-full"
            />
          </div>
        </div>

        {/* Invisible screen-reader-only recognition list (zero visible text below the stones) */}
        <ul className="sr-only" aria-label="Recognition index">
          {protoAwards.map((award) => (
            <li key={award.title}>
              {award.year} · {award.title} · {award.issuer}
            </li>
          ))}
        </ul>

        {/* Live polite caption readout for screen readers */}
        <p className="sr-only" aria-live="polite">
          {activeAward
            ? `${activeAward.year} · ${activeAward.title} · ${activeAward.issuer}`
            : "Five throwable alpine mineral recognition stones."}
        </p>
      </div>
    </section>
  );
}
