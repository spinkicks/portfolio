"use client";

import { useEffect, useRef } from "react";
import {
  FaceParticleEngine,
  parsePointCloud,
  type PointCloudData,
} from "./particleEngine";
import type { StudioWorkerInMessage, StudioWorkerOutMessage } from "./worker";

type WorkerBridge = {
  worker: Worker;
  disposeTimer: ReturnType<typeof setTimeout> | null;
  ready: boolean;
  settled: boolean;
  fontsNotified: boolean;
  lastWidth: number;
  lastHeight: number;
  lastDpr: number;
  onMessage: ((msg: StudioWorkerOutMessage) => void) | null;
};

const canvasWorkerBridges = new WeakMap<HTMLCanvasElement, WorkerBridge>();
let cachedCloudPromise: Promise<PointCloudData> | null = null;

function loadFacePointCloud(): Promise<PointCloudData> {
  if (!cachedCloudPromise) {
    cachedCloudPromise = fetch("/scenes/face-particles.bin")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(parsePointCloud)
      .catch((err) => {
        cachedCloudPromise = null;
        throw err;
      });
  }
  return cachedCloudPromise;
}

function getOrCreateWorkerBridge(
  canvas: HTMLCanvasElement,
  reduceMotion: boolean,
  maxCount: number
): WorkerBridge | null {
  const existing = canvasWorkerBridges.get(canvas);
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
    const worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });

    const cssWidth = canvas.clientWidth || window.innerWidth;
    const cssHeight = canvas.clientHeight || window.innerHeight;
    const dpr = window.devicePixelRatio || 1;

    const bridge: WorkerBridge = {
      worker,
      disposeTimer: null,
      ready: false,
      settled: false,
      fontsNotified: false,
      lastWidth: cssWidth,
      lastHeight: cssHeight,
      lastDpr: dpr,
      onMessage: null,
    };

    worker.onmessage = (event: MessageEvent<StudioWorkerOutMessage>) => {
      if (event.data.type === "ready") bridge.ready = true;
      if (event.data.type === "settled") bridge.settled = true;
      bridge.onMessage?.(event.data);
    };

    const initMsg: StudioWorkerInMessage = {
      type: "init",
      canvas: offscreen,
      origin: window.location.origin,
      cssWidth,
      cssHeight,
      dpr,
      reduceMotion,
      maxCount,
    };
    worker.postMessage(initMsg, [offscreen]);

    canvasWorkerBridges.set(canvas, bridge);
    return bridge;
  } catch {
    return null;
  }
}

export default function FaceParticleStage({
  onReady,
  onSettled,
  visibilityTargetRef,
}: {
  onReady?: () => void;
  onSettled?: () => void;
  visibilityTargetRef?: React.RefObject<HTMLElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readyCbRef = useRef(onReady);
  const settledCbRef = useRef(onSettled);
  useEffect(() => {
    readyCbRef.current = onReady;
  }, [onReady]);
  useEffect(() => {
    settledCbRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;
    const maxCount = window.innerWidth < 768 ? 52000 : 90000;

    // Preferred path: dedicated OffscreenCanvas Web Worker (100% immune to main-thread React/Next jank)
    const bridge = getOrCreateWorkerBridge(canvas, reduceMotion, maxCount);
    if (bridge) {
      const post = (msg: StudioWorkerInMessage) => bridge.worker.postMessage(msg);

      if (bridge.ready) readyCbRef.current?.();
      if (bridge.settled) settledCbRef.current?.();
      bridge.onMessage = (msg) => {
        if (msg.type === "ready") readyCbRef.current?.();
        if (msg.type === "settled") settledCbRef.current?.();
      };

      // Let Cormorant Garamond load and pre-rasterize its GPU layer BEFORE
      // releasing the worker's morph clock so zero font/Skia stalls overlap the intro.
      let fontsCancelled = false;
      if (!bridge.fontsNotified) {
        const notifyFontsReady = () => {
          if (fontsCancelled || bridge.fontsNotified) return;
          requestAnimationFrame(() => {
            if (fontsCancelled || bridge.fontsNotified) return;
            requestAnimationFrame(() => {
              if (fontsCancelled || bridge.fontsNotified) return;
              bridge.fontsNotified = true;
              post({ type: "fontsReady" });
            });
          });
        };
        if (document.fonts?.ready) {
          document.fonts.ready.then(notifyFontsReady, notifyFontsReady);
        } else {
          notifyFontsReady();
        }
      }

      let cachedLeft = 0;
      let cachedTop = 0;
      let cachedW = canvas.clientWidth || window.innerWidth;
      let cachedH = canvas.clientHeight || window.innerHeight;

      const sendResize = () => {
        const rect = canvas.getBoundingClientRect();
        cachedLeft = rect.left;
        cachedTop = rect.top;
        cachedW = rect.width || window.innerWidth;
        cachedH = rect.height || window.innerHeight;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        const d = window.devicePixelRatio || 1;
        if (w <= 0 || h <= 0) return;
        if (w === bridge.lastWidth && h === bridge.lastHeight && d === bridge.lastDpr) {
          return;
        }
        bridge.lastWidth = w;
        bridge.lastHeight = h;
        bridge.lastDpr = d;
        post({ type: "resize", cssWidth: w, cssHeight: h, dpr: d });
      };

      let heroVisible = true;
      const syncVisibility = () =>
        post({ type: "visibility", hidden: document.hidden || !heroVisible });

      const sendPointer = (e: PointerEvent) => {
        if (!heroVisible || cachedW <= 0 || cachedH <= 0) return;
        const u = (e.clientX - cachedLeft) / cachedW;
        const v = (e.clientY - cachedTop) / cachedH;
        const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
        post({ type: "pointer", ndcX: u * 2 - 1, ndcY: 1 - v * 2, active: inside });
      };

      const onPointerDown = (e: PointerEvent) => {
        if (!heroVisible || e.button !== 0) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest("a, button")) return;
        if (
          e.clientX < cachedLeft ||
          e.clientX > cachedLeft + cachedW ||
          e.clientY < cachedTop ||
          e.clientY > cachedTop + cachedH
        ) {
          return;
        }
        sendPointer(e);
        post({ type: "held", held: true });
      };

      const onPointerUp = () => post({ type: "held", held: false });
      const onPointerLeave = () =>
        post({ type: "pointer", ndcX: 0, ndcY: 0, active: false });
      const onVisibility = () => syncVisibility();
      const onMotionChange = (e: MediaQueryListEvent) =>
        post({ type: "reduceMotion", reduceMotion: e.matches });

      sendResize();

      const observer = new ResizeObserver(sendResize);
      observer.observe(canvas);
      const visibilityObserver = new IntersectionObserver(
        (entries) => {
          heroVisible = Boolean(entries[0]?.isIntersecting);
          if (!heroVisible) {
            post({ type: "held", held: false });
            post({ type: "pointer", ndcX: 0, ndcY: 0, active: false });
          }
          syncVisibility();
        },
        { threshold: 0 }
      );
      visibilityObserver.observe(visibilityTargetRef?.current ?? canvas);
      window.addEventListener("pointermove", sendPointer, { passive: true });
      window.addEventListener("pointerdown", onPointerDown, { passive: true });
      window.addEventListener("pointerup", onPointerUp, { passive: true });
      window.addEventListener("pointercancel", onPointerUp, { passive: true });
      window.addEventListener("blur", onPointerUp);
      document.addEventListener("pointerleave", onPointerLeave);
      document.addEventListener("visibilitychange", onVisibility);
      motionQuery.addEventListener("change", onMotionChange);

      return () => {
        fontsCancelled = true;
        bridge.onMessage = null;
        observer.disconnect();
        visibilityObserver.disconnect();
        window.removeEventListener("pointermove", sendPointer);
        window.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
        window.removeEventListener("blur", onPointerUp);
        document.removeEventListener("pointerleave", onPointerLeave);
        document.removeEventListener("visibilitychange", onVisibility);
        motionQuery.removeEventListener("change", onMotionChange);

        bridge.disposeTimer = setTimeout(() => {
          if (!canvas.isConnected) {
            post({ type: "dispose" });
            bridge.worker.terminate();
            canvasWorkerBridges.delete(canvas);
          }
        }, 50);
      };
    }

    // Main-thread fallback when OffscreenCanvas is unavailable
    let disposed = false;
    let engine: FaceParticleEngine | null = null;
    let rafId = 0;
    let lastTime = 0;
    let cloudData: PointCloudData | null = null;

    const applyResize = () => {
      if (!engine) return;
      engine.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1);
      if (reduceMotion) engine.step(0.016);
    };

    let settledCalled = false;
    let morphOriginMs: number | null = null;
    const tick = (now: number) => {
      if (disposed || !engine) return;
      if (document.hidden) {
        lastTime = 0;
        rafId = 0;
        return;
      }
      if (morphOriginMs === null) morphOriginMs = now;
      const dt = lastTime === 0 ? 0.016 : (now - lastTime) * 0.001;
      lastTime = now;
      engine.step(dt, (now - morphOriginMs) * 0.001);
      if (!settledCalled && engine.isMorphComplete) {
        settledCalled = true;
        settledCbRef.current?.();
      }
      if (!reduceMotion) rafId = requestAnimationFrame(tick);
      else rafId = 0;
    };

    const startLoop = () => {
      if (disposed || !engine || document.hidden || rafId) return;
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
    };

    const initEngine = (data: PointCloudData) => {
      if (disposed) return;
      try {
        engine = new FaceParticleEngine(canvas, data, { reduceMotion, maxCount });
        applyResize();
        engine.prewarmGpu();
        readyCbRef.current?.();
        morphOriginMs = null;
        if (!settledCalled && engine.isMorphComplete) {
          settledCalled = true;
          settledCbRef.current?.();
        }
        startLoop();
      } catch {
        // WebGL2 fallback failed silently
      }
    };

    loadFacePointCloud()
      .then((data) => {
        cloudData = data;
        initEngine(data);
      })
      .catch(() => {});

    const updatePointer = (e: PointerEvent) => {
      if (!engine) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const u = (e.clientX - rect.left) / rect.width;
      const v = (e.clientY - rect.top) / rect.height;
      const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      engine.setPointerNdc(u * 2 - 1, 1 - v * 2, inside);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!engine || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("a, button")) return;
      updatePointer(e);
      engine.setPointerHeld(true);
    };

    const onPointerUp = () => engine?.setPointerHeld(false);
    const onPointerLeave = () => engine?.setPointerNdc(0, 0, false);
    const onVisibility = () => {
      if (document.hidden) {
        engine?.setPointerHeld(false);
        stopLoop();
      } else {
        startLoop();
      }
    };
    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      engine?.setReduceMotion(reduceMotion);
      if (reduceMotion) {
        stopLoop();
        engine?.step(0.016);
      } else {
        startLoop();
      }
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      stopLoop();
      engine?.dispose();
      engine = null;
    };
    const onContextRestored = () => {
      if (cloudData && !disposed) initEngine(cloudData);
    };

    const observer = new ResizeObserver(applyResize);
    observer.observe(canvas);
    window.addEventListener("pointermove", updatePointer, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    window.addEventListener("blur", onPointerUp);
    document.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotionChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      disposed = true;
      stopLoop();
      observer.disconnect();
      window.removeEventListener("pointermove", updatePointer);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("blur", onPointerUp);
      document.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery.removeEventListener("change", onMotionChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      engine?.dispose();
    };
  }, [visibilityTargetRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Interactive 90,000-particle portrait"
      className="absolute inset-0 z-10 block h-full w-full select-none bg-transparent"
    />
  );
}
