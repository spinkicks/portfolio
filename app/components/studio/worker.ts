/**
 * Dedicated OffscreenCanvas Web Worker for the 90,000-particle WebGL2 engine.
 *
 * Keeps binary decoding, "Hi." target generation, shader compilation, GPU
 * pre-warming, and the VSync-aligned Transform Feedback loop completely
 * isolated from React hydration, Next.js scheduler tasks, font swaps, and
 * main-thread GC.
 */

import type { GpuTier } from "./gpuTier";
import {
  FaceParticleEngine,
  parsePointCloud,
  type PointCloudData,
} from "./particleEngine";
import { NOOP_PROBE, type LoopProbe } from "./core/perfCore";
import { createWorkerPerf, type WorkerPerf } from "./core/perfWorker";
import { isFrozen, type TestHooks } from "./core/testHooksCore";
import { holdForHooks } from "./core/testHooksWorker";

/** `?freeze` (P0-05): the morph is run to this time (complete at 1.40 s, idle check at 1.55 s). */
const FREEZE_SETTLE_SEC = 1.6;

export type StudioWorkerInMessage =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      origin: string;
      cssWidth: number;
      cssHeight: number;
      dpr: number;
      reduceMotion: boolean;
      maxCount: number;
      gpuTier: GpuTier;
      /** When true, prewarm GPU and report ready, then pause on "Hi." until `releaseMorph`. */
      morphHeld?: boolean;
      /** Present (true) only under `?perf`. */
      perf?: boolean;
      /** Present only when a P0-05 test parameter is set. */
      hooks?: TestHooks;
    }
  | { type: "resize"; cssWidth: number; cssHeight: number; dpr: number }
  | { type: "fontsReady" }
  | { type: "releaseMorph" }
  | { type: "pointer"; ndcX: number; ndcY: number; active: boolean }
  | { type: "held"; held: boolean }
  | { type: "visibility"; hidden: boolean }
  | { type: "reduceMotion"; reduceMotion: boolean }
  | { type: "dispose" };

export type StudioWorkerOutMessage =
  | { type: "ready" }
  | { type: "settled" }
  | { type: "error" };

let engine: FaceParticleEngine | null = null;
let canvasRef: OffscreenCanvas | null = null;
let cloudData: PointCloudData | null = null;
let rafId = 0;
let lastTime = 0;
let lastDrawMs = 0;
let morphOriginMs: number | null = null;
let pausedMorphSec = 0;
let fontsReady = false;
let morphHeld = false;
let readyPosted = false;
let engineReady = false;
let loopStarted = false;
let fontFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let hidden = false;
let reduceMotion = false;
let settledPosted = false;
let maxCount = 90000;
let gpuTier: GpuTier = "high";
let cssWidth = 1;
let cssHeight = 1;
let dpr = 1;
let disposed = false;
let perf: WorkerPerf | null = null;
let tickProbe: LoopProbe = NOOP_PROBE;
let warmProbe: LoopProbe = NOOP_PROBE;

const post =(msg: StudioWorkerOutMessage) => {
  (self as unknown as { postMessage: (m: StudioWorkerOutMessage) => void }).postMessage(
    msg
  );
};

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (engine && morphOriginMs !== null) {
    pausedMorphSec = engine.currentMorphTime;
  }
  lastTime = 0;
  lastDrawMs = 0;
  tickProbe.setActive(false);
}

function tick(now: number) {
  const t0 = tickProbe.begin();
  rafId = 0;
  if (disposed || !engine) {
    tickProbe.setActive(false);
    tickProbe.end(t0, false);
    return;
  }
  if (hidden) {
    stopLoop();
    tickProbe.end(t0, false);
    return;
  }
  if (morphOriginMs === null) {
    morphOriginMs = now - pausedMorphSec * 1000;
  }

  const tier = engine.tier;
  const idle = engine.isIdle;

  if (tier === "software" && idle && !reduceMotion) {
    stopLoop();
    tickProbe.end(t0, false);
    return;
  }

  const minIntervalMs =
    tier === "software"
      ? 40
      : tier === "low"
        ? idle
          ? 40
          : 16
        : idle
          ? 32
          : 0;

  if (minIntervalMs > 0 && lastDrawMs > 0 && now - lastDrawMs < minIntervalMs) {
    rafId = requestAnimationFrame(tick);
    tickProbe.end(t0, false);
    return;
  }

  const dt = lastTime === 0 ? 0.016 : (now - lastTime) * 0.001;
  lastTime = now;
  lastDrawMs = now;
  const wallMorphSec = (now - morphOriginMs) * 0.001;

  engine.step(dt, wallMorphSec);

  if (!settledPosted && engine.isMorphComplete) {
    settledPosted = true;
    post({ type: "settled" });
  }

  if (!reduceMotion && !(tier === "software" && engine.isIdle)) {
    rafId = requestAnimationFrame(tick);
  } else {
    tickProbe.setActive(false);
  }
  tickProbe.end(t0, true);
}

function startLoop() {
  if (disposed || !engine || hidden || rafId || reduceMotion || morphHeld) return;
  lastTime = 0;
  lastDrawMs = 0;
  morphOriginMs = null;
  rafId = requestAnimationFrame(tick);
  tickProbe.setActive(true);
}

/**
 * Waits until BOTH the GPU prewarm AND main-thread font/backdrop rasterization
 * have completed, then measures 3 clean VSync ticks to auto-detect the monitor
 * refresh interval (60/120/144/240Hz) and prime the OffscreenCanvas swapchain
 * before anchoring the monotonic wall-clock morph origin.
 */
function maybeBeginAlignedMorph() {
  if (disposed || !engine || !engineReady || loopStarted) return;

  if (isFrozen() && !reduceMotion) {
    loopStarted = true;
    if (!readyPosted) {
      readyPosted = true;
      post({ type: "ready" });
    }
    engine.freezeSettle(FREEZE_SETTLE_SEC);
    if (!settledPosted) {
      settledPosted = true;
      post({ type: "settled" });
    }
    startLoop();
    return;
  }

  if (reduceMotion) {
    loopStarted = true;
    if (!readyPosted) {
      readyPosted = true;
      post({ type: "ready" });
    }
    engine.step(0.016);
    if (!settledPosted && engine.isMorphComplete) {
      settledPosted = true;
      post({ type: "settled" });
    }
    return;
  }

  // While the opaque loader covers the Hero: prewarm is already done, paint 1 static "Hi."
  // frame, report ready immediately (no waiting on main-thread rAFs), and stay at 0% GPU
  // until `releaseMorph` arrives as the loader opens.
  if (morphHeld) {
    engine.renderStaticFrame();
    if (!readyPosted) {
      readyPosted = true;
      post({ type: "ready" });
    }
    return;
  }

  if (!fontsReady) return;
  loopStarted = true;
  if (fontFallbackTimer !== null) {
    clearTimeout(fontFallbackTimer);
    fontFallbackTimer = null;
  }

  if (!readyPosted) {
    readyPosted = true;
    post({ type: "ready" });
  }

  let warmCount = 0;
  let prevWarm = 0;
  const intervals: number[] = [];

  const warmTick = (now: number) => {
    const t0 = warmProbe.begin();
    if (disposed || !engine) {
      warmProbe.setActive(false);
      warmProbe.end(t0, false);
      return;
    }
    if (prevWarm > 0) {
      intervals.push((now - prevWarm) * 0.001);
    }
    prevWarm = now;
    warmCount++;

    engine.renderStaticFrame();

    if (warmCount < 4) {
      rafId = requestAnimationFrame(warmTick);
      warmProbe.end(t0, true);
      return;
    }

    if (intervals.length > 0) {
      intervals.sort((a, b) => a - b);
      engine.initFrameInterval(intervals[Math.floor(intervals.length / 2)]);
    }
    lastTime = now;
    lastDrawMs = now;
    morphOriginMs = now;
    pausedMorphSec = 0;
    rafId = requestAnimationFrame(tick);
    warmProbe.setActive(false);
    tickProbe.setActive(true);
    warmProbe.end(t0, true);
  };

  rafId = requestAnimationFrame(warmTick);
  warmProbe.setActive(true);
}

function buildEngine() {
  if (!canvasRef || !cloudData || disposed) return;
  try {
    engine?.dispose();
    engine = new FaceParticleEngine(canvasRef, cloudData, {
      reduceMotion,
      maxCount,
      gpuTier,
    });
    engine.resize(cssWidth, cssHeight, dpr);
    engine.prewarmGpu();
    settledPosted = false;
    engineReady = true;
    loopStarted = false;

    if (!fontsReady && fontFallbackTimer === null) {
      fontFallbackTimer = setTimeout(() => {
        fontFallbackTimer = null;
        fontsReady = true;
        maybeBeginAlignedMorph();
      }, 600);
    }
    maybeBeginAlignedMorph();
  } catch {
    post({ type: "error" });
  }
}

const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isDedicatedWorker) {
  self.onmessage = (event: MessageEvent<StudioWorkerInMessage>) => {
    const msg = event.data;
    if (perf && perf.handle(msg)) return;
    if (msg.type === "init") {
      if (holdForHooks(msg.hooks, event)) return;
      if (msg.perf && !perf) {
        perf = createWorkerPerf("face", (m) => self.postMessage(m));
        tickProbe = perf.loopProbe({ id: "hero-particles:tick", layer: "hero-particles" });
        warmProbe = perf.loopProbe({ id: "hero-particles:warm", layer: "hero-particles" });
        perf.setDescribe(() => ({
          active: rafId !== 0,
          tier: engine?.tier ?? gpuTier,
          canvas: canvasRef ? { w: canvasRef.width, h: canvasRef.height } : null,
          cssWidth,
          cssHeight,
          dpr,
          idle: engine?.isIdle ?? null,
          hidden,
          loopStarted,
        }));
      }
      canvasRef = msg.canvas;
      cssWidth = msg.cssWidth;
      cssHeight = msg.cssHeight;
      dpr = msg.dpr;
      reduceMotion = msg.reduceMotion;
      maxCount = msg.maxCount;
      gpuTier = msg.gpuTier;
      morphHeld = msg.morphHeld === true && !isFrozen();
      readyPosted = false;
      disposed = false;

      canvasRef.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        stopLoop();
        engine?.dispose();
        engine = null;
      });
      canvasRef.addEventListener("webglcontextrestored", () => {
        if (!disposed) buildEngine();
      });

      fetch(`${msg.origin}/scenes/face-particles.bin`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((buf) => {
          if (disposed) return;
          cloudData = parsePointCloud(buf);
          buildEngine();
        })
        .catch(() => {
          if (!disposed) post({ type: "error" });
        });
    } else if (msg.type === "resize") {
      cssWidth = msg.cssWidth;
      cssHeight = msg.cssHeight;
      dpr = msg.dpr;
      if (engine) {
        engine.resize(cssWidth, cssHeight, dpr);
        if (reduceMotion) engine.step(0.016);
        else if (loopStarted && !rafId && !hidden) startLoop();
      }
    } else if (msg.type === "fontsReady") {
      fontsReady = true;
      maybeBeginAlignedMorph();
    } else if (msg.type === "releaseMorph") {
      if (!morphHeld) return;
      morphHeld = false;
      fontsReady = true;
      maybeBeginAlignedMorph();
    } else if (msg.type === "pointer") {
      engine?.setPointerNdc(msg.ndcX, msg.ndcY, msg.active);
      if (msg.active && loopStarted && !rafId && !hidden && !reduceMotion) {
        startLoop();
      }
    } else if (msg.type === "held") {
      engine?.setPointerHeld(msg.held);
      if (msg.held && loopStarted && !rafId && !hidden && !reduceMotion) {
        startLoop();
      }
    } else if (msg.type === "visibility") {
      hidden = msg.hidden;
      if (hidden) {
        engine?.setPointerHeld(false);
        stopLoop();
      } else {
        startLoop();
      }
    } else if (msg.type === "reduceMotion") {
      reduceMotion = msg.reduceMotion;
      engine?.setReduceMotion(reduceMotion);
      if (reduceMotion) {
        stopLoop();
        engine?.step(0.016);
        if (!settledPosted && engine?.isMorphComplete) {
          settledPosted = true;
          post({ type: "settled" });
        }
      } else {
        startLoop();
      }
    } else if (msg.type === "dispose") {
      disposed = true;
      if (fontFallbackTimer !== null) {
        clearTimeout(fontFallbackTimer);
        fontFallbackTimer = null;
      }
      stopLoop();
      engine?.dispose();
      engine = null;
      cloudData = null;
      canvasRef = null;
    }
  };
}
