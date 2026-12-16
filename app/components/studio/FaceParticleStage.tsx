"use client";

import { useEffect, useRef } from "react";
import { getClientGpuTier, type GpuTier } from "./gpuTier";
import {
  FaceParticleEngine,
  parsePointCloud,
  type PointCloudData,
} from "./particleEngine";
import type { StudioWorkerInMessage, StudioWorkerOutMessage } from "./worker";
import { attachWorker, loopProbe, PERF } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";
import { hooksField, isFrozen } from "./core/testHooksCore";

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
  maxCount: number,
  gpuTier: GpuTier,
  morphHeld: boolean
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
    const worker =
      gpuTier === "software"
        ? new Worker(new URL("./softwareFaceWorker.ts", import.meta.url), {
            type: "module",
          })
        : new Worker(new URL("./worker.ts", import.meta.url), {
            type: "module",
          });
    attachWorker(worker, gpuTier === "software" ? "face-sw" : "face", "hero-particles");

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
      if (event.data.type === "ready") {
        bridge.ready = true;
      } else if (event.data.type === "settled") {
        bridge.settled = true;
      } else if (event.data.type === "error") {
        bridge.ready = true;
        bridge.settled = true;
        bridge.onMessage?.({ type: "ready" });
        bridge.onMessage?.({ type: "settled" });
        return;
      }
      bridge.onMessage?.(event.data);
    };

    worker.onerror = () => {
      if (bridge.ready && bridge.settled) return;
      bridge.ready = true;
      bridge.settled = true;
      bridge.onMessage?.({ type: "ready" });
      bridge.onMessage?.({ type: "settled" });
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
      gpuTier,
      ...(morphHeld && !isFrozen() ? { morphHeld: true } : null),
      ...(PERF ? { perf: true } : null),
      ...hooksField(),
    };
    worker.postMessage(initMsg, [offscreen]);

    canvasWorkerBridges.set(canvas, bridge);
    return bridge;
  } catch {
    return null;
  }
}

type HeroBounds = { left: number; top: number; w: number; h: number };

function attachHeroTouchControls(
  canvas: HTMLCanvasElement,
  getBounds: () => HeroBounds,
  isHeroActive: () => boolean,
  onPointer: (ndcX: number, ndcY: number, active: boolean) => void,
  onHeld: (held: boolean) => void
): () => void {
  let active = false;
  let touchId = -1;
  let startX = 0;
  let startY = 0;
  let intent: "none" | "interact" | "scroll" = "none";
  let holdTimer: ReturnType<typeof setTimeout> | null = null;

  const clearHoldTimer = () => {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  };

  const findTrackedTouch = (touches: TouchList): Touch | null => {
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === touchId) return touches[i];
    }
    return null;
  };

  const sendTouchNdc = (clientX: number, clientY: number) => {
    const { left, top, w, h } = getBounds();
    if (w <= 0 || h <= 0) return;
    const u = (clientX - left) / w;
    const v = (clientY - top) / h;
    const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
    onPointer(u * 2 - 1, 1 - v * 2, inside);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1 || !isHeroActive()) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("a, button")) return;

    const t = e.touches[0];
    clearHoldTimer();
    active = true;
    touchId = t.identifier;
    startX = t.clientX;
    startY = t.clientY;
    intent = "none";
    sendTouchNdc(t.clientX, t.clientY);

    if (window.scrollY < Math.max(48, getBounds().h * 0.15)) {
      holdTimer = setTimeout(() => {
        holdTimer = null;
        if (active && intent === "none" && isHeroActive()) {
          intent = "interact";
          onHeld(true);
        }
      }, 150);
    }
  };

  const onTouchMove = (e: TouchEvent) => {
    if (!active) return;
    const t = findTrackedTouch(e.touches);
    if (!t) return;

    const dx = t.clientX - startX;
    const dy = t.clientY - startY;

    if (intent === "none" && Math.hypot(dx, dy) >= 7) {
      clearHoldTimer();
      if (
        Math.abs(dy) > Math.abs(dx) * 1.15 ||
        window.scrollY >= Math.max(48, getBounds().h * 0.15)
      ) {
        intent = "scroll";
      } else {
        intent = "interact";
        if (e.cancelable) e.preventDefault();
      }
    } else if (intent === "interact") {
      if (e.cancelable) e.preventDefault();
    }

    sendTouchNdc(t.clientX, t.clientY);
  };

  const onTouchEndOrCancel = (e: TouchEvent) => {
    if (!active) return;
    const t = findTrackedTouch(e.changedTouches);
    if (!t) return;

    clearHoldTimer();
    active = false;
    touchId = -1;
    intent = "none";
    onHeld(false);
    onPointer(0, 0, false);
  };

  canvas.addEventListener("touchstart", onTouchStart, { passive: true });
  canvas.addEventListener("touchmove", onTouchMove, { passive: false });
  canvas.addEventListener("touchend", onTouchEndOrCancel, { passive: true });
  canvas.addEventListener("touchcancel", onTouchEndOrCancel, { passive: true });

  return () => {
    clearHoldTimer();
    canvas.removeEventListener("touchstart", onTouchStart);
    canvas.removeEventListener("touchmove", onTouchMove);
    canvas.removeEventListener("touchend", onTouchEndOrCancel);
    canvas.removeEventListener("touchcancel", onTouchEndOrCancel);
  };
}

export default function FaceParticleStage({
  onReady,
  onSettled,
  visibilityTargetRef,
  morphHeld = false,
}: {
  onReady?: () => void;
  onSettled?: () => void;
  visibilityTargetRef?: React.RefObject<HTMLElement | null>;
  /** Hold the "Hi." -> portrait morph while the opaque loader covers the Hero. */
  morphHeld?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bridgeRef = useRef<WorkerBridge | null>(null);
  const morphHeldRef = useRef(morphHeld);
  const readyCbRef = useRef(onReady);
  const settledCbRef = useRef(onSettled);
  useEffect(() => {
    morphHeldRef.current = morphHeld;
    if (!morphHeld && bridgeRef.current) {
      bridgeRef.current.worker.postMessage({ type: "releaseMorph" } satisfies StudioWorkerInMessage);
    }
  }, [morphHeld]);
  useEffect(() => {
    readyCbRef.current = onReady;
  }, [onReady]);
  useEffect(() => {
    settledCbRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // `?without=hero-particles` (P0-05): no worker or loop, but ready and
    // settled still fire (they gate the curtain, the backdrop, the fog
    // presence and the monolith's init).
    if (!layerEnabled("hero-particles")) {
      readyCbRef.current?.();
      settledCbRef.current?.();
      return;
    }

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;
    const maxCount = window.innerWidth < 768 ? 52000 : 90000;
    const gpuTier = getClientGpuTier();

    if (gpuTier === "software") {
      canvas.style.left = "50%";
      canvas.style.right = "auto";
      canvas.style.width = "min(100%, 960px)";
      canvas.style.transform = "translateX(-50%)";
    }

    // Preferred path: dedicated OffscreenCanvas Web Worker (100% immune to main-thread React/Next jank)
    const bridge = getOrCreateWorkerBridge(canvas, reduceMotion, maxCount, gpuTier, morphHeldRef.current);
    bridgeRef.current = bridge;
    if (bridge) {
      const post = (msg: StudioWorkerInMessage) => bridge.worker.postMessage(msg);
      if (!morphHeldRef.current) {
        post({ type: "releaseMorph" });
      }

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
        if (e.pointerType === "touch") return;
        if (!heroVisible || cachedW <= 0 || cachedH <= 0) return;
        const u = (e.clientX - cachedLeft) / cachedW;
        const v = (e.clientY - cachedTop) / cachedH;
        const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
        post({ type: "pointer", ndcX: u * 2 - 1, ndcY: 1 - v * 2, active: inside });
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.pointerType === "touch") return;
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

      const onPointerUp = (e: PointerEvent) => {
        if (e.pointerType === "touch") return;
        post({ type: "held", held: false });
      };
      const onWindowBlur = () => post({ type: "held", held: false });
      const onPointerLeave = () =>
        post({ type: "pointer", ndcX: 0, ndcY: 0, active: false });
      const onVisibility = () => syncVisibility();
      const onMotionChange = (e: MediaQueryListEvent) =>
        post({ type: "reduceMotion", reduceMotion: e.matches });

      sendResize();

      const detachTouch = attachHeroTouchControls(
        canvas,
        () => ({ left: cachedLeft, top: cachedTop, w: cachedW, h: cachedH }),
        () => heroVisible && !document.hidden,
        (ndcX, ndcY, active) => post({ type: "pointer", ndcX, ndcY, active }),
        (held) => post({ type: "held", held })
      );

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
      window.addEventListener("blur", onWindowBlur);
      document.addEventListener("pointerleave", onPointerLeave);
      document.addEventListener("visibilitychange", onVisibility);
      motionQuery.addEventListener("change", onMotionChange);

      return () => {
        fontsCancelled = true;
        bridge.onMessage = null;
        detachTouch();
        observer.disconnect();
        visibilityObserver.disconnect();
        window.removeEventListener("pointermove", sendPointer);
        window.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
        window.removeEventListener("blur", onWindowBlur);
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

    let cachedLeft = 0;
    let cachedTop = 0;
    let cachedW = canvas.clientWidth || window.innerWidth;
    let cachedH = canvas.clientHeight || window.innerHeight;

    const applyResize = () => {
      const rect = canvas.getBoundingClientRect();
      cachedLeft = rect.left;
      cachedTop = rect.top;
      cachedW = rect.width || window.innerWidth;
      cachedH = rect.height || window.innerHeight;
      if (!engine) return;
      engine.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1);
      if (reduceMotion) engine.step(0.016);
    };

    let settledCalled = false;
    let morphOriginMs: number | null = null;
    let lastDrawMs = 0;
    const tickProbe = loopProbe({ id: "hero-particles:tick", layer: "hero-particles" });
    const tick = (now: number) => {
      const t0 = tickProbe.begin();
      rafId = 0;
      if (disposed || !engine) {
        tickProbe.setActive(false);
        tickProbe.end(t0, false);
        return;
      }
      if (document.hidden) {
        lastTime = 0;
        lastDrawMs = 0;
        tickProbe.setActive(false);
        tickProbe.end(t0, false);
        return;
      }
      if (morphOriginMs === null) morphOriginMs = now;

      const tier = engine.tier;
      const idle = engine.isIdle;
      if (tier === "software" && idle && !reduceMotion) {
        lastTime = 0;
        lastDrawMs = 0;
        tickProbe.setActive(false);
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
      engine.step(dt, (now - morphOriginMs) * 0.001);
      if (!settledCalled && engine.isMorphComplete) {
        settledCalled = true;
        settledCbRef.current?.();
      }
      if (!reduceMotion && !(tier === "software" && engine.isIdle)) {
        rafId = requestAnimationFrame(tick);
      } else {
        tickProbe.setActive(false);
      }
      tickProbe.end(t0, true);
    };

    const startLoop = () => {
      if (disposed || !engine || document.hidden || rafId || reduceMotion) return;
      lastTime = 0;
      lastDrawMs = 0;
      rafId = requestAnimationFrame(tick);
      tickProbe.setActive(true);
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
      lastDrawMs = 0;
      tickProbe.setActive(false);
    };

    const initEngine = (data: PointCloudData) => {
      if (disposed) return;
      try {
        engine = new FaceParticleEngine(canvas, data, {
          reduceMotion,
          maxCount,
          gpuTier,
        });
        applyResize();
        engine.prewarmGpu();
        if (isFrozen()) engine.freezeSettle(1.6);
        readyCbRef.current?.();
        morphOriginMs = null;
        if (!settledCalled && engine.isMorphComplete) {
          settledCalled = true;
          settledCbRef.current?.();
        }
        startLoop();
      } catch {
        // WebGL2 unavailable on main-thread fallback: still settle readiness so the loader never hangs.
        readyCbRef.current?.();
        if (!settledCalled) {
          settledCalled = true;
          settledCbRef.current?.();
        }
      }
    };

    loadFacePointCloud()
      .then((data) => {
        cloudData = data;
        initEngine(data);
      })
      .catch(() => {
        if (disposed) return;
        readyCbRef.current?.();
        if (!settledCalled) {
          settledCalled = true;
          settledCbRef.current?.();
        }
      });

    const updatePointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (!engine || cachedW <= 0 || cachedH <= 0) return;
      const u = (e.clientX - cachedLeft) / cachedW;
      const v = (e.clientY - cachedTop) / cachedH;
      const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      engine.setPointerNdc(u * 2 - 1, 1 - v * 2, inside);
      if (inside) startLoop();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (!engine || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("a, button")) return;
      updatePointer(e);
      engine.setPointerHeld(true);
      startLoop();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      engine?.setPointerHeld(false);
    };
    const onWindowBlur = () => engine?.setPointerHeld(false);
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

    const detachTouch = attachHeroTouchControls(
      canvas,
      () => ({ left: cachedLeft, top: cachedTop, w: cachedW, h: cachedH }),
      () => Boolean(engine) && !document.hidden,
      (ndcX, ndcY, active) => {
        engine?.setPointerNdc(ndcX, ndcY, active);
        if (active) startLoop();
      },
      (held) => {
        engine?.setPointerHeld(held);
        if (held) startLoop();
      }
    );

    const observer = new ResizeObserver(applyResize);
    observer.observe(canvas);
    window.addEventListener("pointermove", updatePointer, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotionChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      disposed = true;
      detachTouch();
      stopLoop();
      observer.disconnect();
      window.removeEventListener("pointermove", updatePointer);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("blur", onWindowBlur);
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
      data-hero-layer=""
      data-loader-withhold=""
      className="absolute inset-0 z-10 block h-full w-full touch-pan-y select-none bg-transparent"
    />
  );
}
