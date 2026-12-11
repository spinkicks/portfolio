"use client";

import React, { useEffect, useRef } from "react";
import { getClientGpuTier, type GpuTier } from "./gpuTier";
import {
  createSoftwareKoiPond,
  type SoftwareKoiPondHandle,
} from "./softwareKoiPond";
import type {
  AsciiKoiPondEngine,
  KoiPondWorkerIn,
  KoiRevealPx,
} from "./asciiKoiPondWorker";
import { attachWorker, loopProbe, PERF, task } from "./core/perfProbe";
import { hooksField } from "./core/testHooksCore";
import { isWarmMessage, type WarmResult } from "./core/warmMessage";
import { noParallelCompileRequested } from "./core/noParallelCompile";

const MAX_DPR = 1.5;
const POINTER_THROTTLE_MS = 8;

type KoiPondBridge = {
  worker: Worker;
  disposeTimer: ReturnType<typeof setTimeout> | null;
  lastWidth: number;
  lastHeight: number;
  lastDpr: number;
  lastActive: boolean;
  /** The worker's warm report (once it has come) and who wants it. */
  warm: WarmResult | null;
  onWarm: ((result: WarmResult) => void) | null;
};

const koiPondBridges = new WeakMap<HTMLCanvasElement, KoiPondBridge>();

/** `?scissorProbe=1`: unrevealed rows are painted magenta (see CONVENTIONS.md). */
function scissorProbeRequested(): boolean {
  return new URLSearchParams(window.location.search).get("scissorProbe") === "1";
}

function measureCanvasMetrics(canvas: HTMLCanvasElement) {
  // Use clientWidth/clientHeight (immune to parent rotate(15deg) CSS transform)
  const cssWidth = Math.max(
    1,
    Math.round(canvas.clientWidth || window.innerWidth || 1)
  );
  const cssHeight = Math.max(
    1,
    Math.round(canvas.clientHeight || window.innerHeight || 1)
  );
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  return { cssWidth, cssHeight, dpr };
}

function getOrCreateKoiPondWorker(
  canvas: HTMLCanvasElement,
  initialActive: boolean,
  gpuTier: GpuTier,
  initialReveal: KoiRevealPx
): KoiPondBridge | null {
  const existing = koiPondBridges.get(canvas);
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
    const worker = new Worker(
      new URL("./asciiKoiPondWorker.ts", import.meta.url),
      { type: "module" }
    );
    attachWorker(worker, "koi", "koi");
    const { cssWidth, cssHeight, dpr } = measureCanvasMetrics(canvas);

    const bridge: KoiPondBridge = {
      worker,
      disposeTimer: null,
      lastWidth: cssWidth,
      lastHeight: cssHeight,
      lastDpr: dpr,
      lastActive: initialActive,
      warm: null,
      onWarm: null,
    };
    worker.addEventListener("message", (event: MessageEvent) => {
      if (!isWarmMessage(event.data, "koi")) return;
      bridge.warm = event.data.ok ? { ok: true } : { ok: false, reason: event.data.reason };
      bridge.onWarm?.(bridge.warm);
    });
    worker.addEventListener("error", (event: ErrorEvent) => {
      // The worker script failed to load or threw: nothing will ever warm.
      if (bridge.warm) return;
      bridge.warm = { ok: false, reason: `koi worker error: ${event.message || "unknown"}` };
      bridge.onWarm?.(bridge.warm);
    });

    const initMsg: KoiPondWorkerIn = {
      type: "init",
      canvas: offscreen,
      origin: window.location.origin,
      cssWidth,
      cssHeight,
      dpr,
      active: initialActive,
      gpuTier,
      revealPx: initialReveal,
      ...(scissorProbeRequested() ? { scissorProbe: true } : null),
      ...(noParallelCompileRequested() ? { noParallelCompile: true } : null),
      ...(PERF ? { perf: true } : null),
      ...hooksField(),
    };
    worker.postMessage(initMsg, [offscreen]);
    koiPondBridges.set(canvas, bridge);
    return bridge;
  } catch {
    return null;
  }
}

export type KoiRevealSetter = (revealPx: KoiRevealPx) => void;

export default function AsciiKoiPondCanvas({
  active = true,
  ready = true,
  className = "pointer-events-none absolute inset-0 h-full w-full select-none",
  revealRef,
  onWarm,
}: {
  active?: boolean;
  ready?: boolean;
  className?: string;
  /**
   * Hardware tiers: called when the pond's one-time GPU work is finished (shaders
   * linked, textures uploaded, a real draw forced to completion), or has failed. The
   * pond warms while hidden, before the first visible row. Not called on the software tier.
   */
  onWarm?: (result: WarmResult) => void;
  /**
   * Hardware tiers: when given, the pond draws only the rows the owner reveals through
   * the setter (CSS px from the canvas bottom, 0 = none, "all"), starting with none.
   * Ignored on the software tier (it has its own cheap pond). Without it every row draws.
   */
  revealRef?: React.MutableRefObject<KoiRevealSetter | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(active);
  const syncActiveRef = useRef<(() => void) | null>(null);
  const onWarmRef = useRef(onWarm);
  useEffect(() => {
    onWarmRef.current = onWarm;
  }, [onWarm]);

  // Immediately forward `active` prop changes to the offscreen worker (0ms pause latency)
  useEffect(() => {
    activeRef.current = active;
    syncActiveRef.current?.();
  }, [active]);

  useEffect(() => {
    if (!ready) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let pointerListening = false;
    let lastPointerSentMs = 0;

    const gpuTier = getClientGpuTier();
    const initialEffectiveActive = activeRef.current && !document.hidden;

    if (gpuTier === "software") {
      const { cssWidth, cssHeight, dpr } = measureCanvasMetrics(canvas);
      const swPond: SoftwareKoiPondHandle = createSoftwareKoiPond(canvas, {
        origin: window.location.origin,
        cssWidth,
        cssHeight,
        active: initialEffectiveActive,
      });

      let swPointerListening = false;
      let swLastPointerSentMs = 0;
      const onSwPointerMove = (e: PointerEvent) => {
        const now = performance.now();
        if (now - swLastPointerSentMs < 24) return;
        swLastPointerSentMs = now;
        const w = Math.max(window.innerWidth, 1);
        const h = Math.max(window.innerHeight, 1);
        swPond.setPointer(e.clientX / w, 1.0 - e.clientY / h);
      };
      const syncSwPointerListener = (shouldListen: boolean) => {
        if (shouldListen && !swPointerListening) {
          window.addEventListener("pointermove", onSwPointerMove, { passive: true });
          swPointerListening = true;
        } else if (!shouldListen && swPointerListening) {
          window.removeEventListener("pointermove", onSwPointerMove);
          swPointerListening = false;
        }
      };
      const syncSwActive = () => {
        if (disposed) return;
        const eff = activeRef.current && !document.hidden;
        syncSwPointerListener(eff);
        swPond.setActive(eff);
      };
      const syncSwSize = () => {
        if (disposed) return;
        const metrics = measureCanvasMetrics(canvas);
        swPond.resize(metrics.cssWidth, metrics.cssHeight, metrics.dpr);
      };

      void dpr;
      syncActiveRef.current = syncSwActive;
      syncSwPointerListener(initialEffectiveActive);
      const roSw = new ResizeObserver(syncSwSize);
      roSw.observe(canvas);
      document.addEventListener("visibilitychange", syncSwActive);

      return () => {
        disposed = true;
        if (syncActiveRef.current === syncSwActive) {
          syncActiveRef.current = null;
        }
        roSw.disconnect();
        document.removeEventListener("visibilitychange", syncSwActive);
        syncSwPointerListener(false);
        swPond.dispose();
      };
    }

    // The owner pushes the reveal through `revealRef`; until it does, nothing is revealed.
    let revealPx: KoiRevealPx = revealRef ? 0 : "all";
    const bridge = getOrCreateKoiPondWorker(
      canvas,
      initialEffectiveActive,
      gpuTier,
      revealPx
    );
    let fallbackEngine: AsciiKoiPondEngine | null = null;
    let fallbackLastActive = initialEffectiveActive;

    const deliverWarm = (result: WarmResult) => onWarmRef.current?.(result);
    if (bridge) {
      bridge.onWarm = deliverWarm;
      // A reused bridge (StrictMode remount) may be warm already.
      if (bridge.warm) deliverWarm(bridge.warm);
    } else if (typeof Worker !== "undefined" && typeof canvas.transferControlToOffscreen === "function") {
      // The worker could not be created at all: nothing will ever warm.
      deliverWarm({ ok: false, reason: "koi worker could not be created" });
    }

    const setReveal: KoiRevealSetter = (next) => {
      if (disposed || next === revealPx) return;
      revealPx = next;
      if (bridge) {
        const msg: KoiPondWorkerIn = { type: "reveal", revealPx: next };
        bridge.worker.postMessage(msg);
      } else {
        fallbackEngine?.setReveal(next);
      }
    };
    if (revealRef) {
      revealRef.current = setReveal;
      // A reused bridge (StrictMode remount) may hold the previous mount's reveal.
      if (bridge) {
        const msg: KoiPondWorkerIn = { type: "reveal", revealPx };
        bridge.worker.postMessage(msg);
      }
    }

    const sendPointer = (x: number, y: number) => {
      if (bridge) {
        const msg: KoiPondWorkerIn = { type: "pointer", x, y };
        bridge.worker.postMessage(msg);
      } else {
        fallbackEngine?.setPointer(x, y);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastPointerSentMs < POINTER_THROTTLE_MS) return;
      lastPointerSentMs = now;
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      sendPointer(e.clientX / w, 1.0 - e.clientY / h);
    };

    const syncPointerListener = (shouldListen: boolean) => {
      if (shouldListen && !pointerListening) {
        window.addEventListener("pointermove", onPointerMove, { passive: true });
        pointerListening = true;
      } else if (!shouldListen && pointerListening) {
        window.removeEventListener("pointermove", onPointerMove);
        pointerListening = false;
      }
    };

    const syncActive = () => {
      if (disposed) return;
      const effectiveActive = activeRef.current && !document.hidden;
      syncPointerListener(effectiveActive);

      if (bridge) {
        if (effectiveActive !== bridge.lastActive) {
          bridge.lastActive = effectiveActive;
          const msg: KoiPondWorkerIn = {
            type: "setActive",
            active: effectiveActive,
          };
          bridge.worker.postMessage(msg);
        }
      } else if (fallbackEngine && effectiveActive !== fallbackLastActive) {
        fallbackLastActive = effectiveActive;
        fallbackEngine.setActive(effectiveActive);
      }
    };

    const syncSize = () => {
      if (disposed) return;
      const { cssWidth, cssHeight, dpr } = measureCanvasMetrics(canvas);
      if (bridge) {
        if (
          cssWidth !== bridge.lastWidth ||
          cssHeight !== bridge.lastHeight ||
          dpr !== bridge.lastDpr
        ) {
          bridge.lastWidth = cssWidth;
          bridge.lastHeight = cssHeight;
          bridge.lastDpr = dpr;
          const msg: KoiPondWorkerIn = {
            type: "resize",
            cssWidth,
            cssHeight,
            dpr,
          };
          bridge.worker.postMessage(msg);
        }
      } else {
        fallbackEngine?.resize(cssWidth, cssHeight, dpr);
      }
    };

    // Main-thread fallback only when OffscreenCanvas/Worker is unsupported
    if (!bridge) {
      import("./asciiKoiPondWorker")
        .then(({ AsciiKoiPondEngine: EngineCtor }) => {
          if (disposed) return;
          const { cssWidth, cssHeight, dpr } = measureCanvasMetrics(canvas);
          const effectiveActive = activeRef.current && !document.hidden;
          fallbackLastActive = effectiveActive;
          fallbackEngine = new EngineCtor(canvas, {
            origin: window.location.origin,
            cssWidth,
            cssHeight,
            dpr,
            active: effectiveActive,
            gpuTier,
            revealPx,
            scissorProbe: scissorProbeRequested(),
            noParallelCompile: noParallelCompileRequested(),
            onWarm: deliverWarm,
            ...(PERF ? { loopProbe, task } : null),
          });
          syncPointerListener(effectiveActive);
        })
        .catch(() => {
          // Graceful no-op; deep-pond CSS backdrop remains visible
          deliverWarm({ ok: false, reason: "koi engine failed to load" });
        });
    }

    syncActiveRef.current = syncActive;
    syncSize();
    syncActive();

    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);

    const onVisibilityChange = () => {
      syncActive();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      if (revealRef && revealRef.current === setReveal) {
        revealRef.current = null;
      }
      if (syncActiveRef.current === syncActive) {
        syncActiveRef.current = null;
      }
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      syncPointerListener(false);

      if (bridge) {
        if (bridge.onWarm === deliverWarm) bridge.onWarm = null;
        if (bridge.lastActive) {
          bridge.lastActive = false;
          const pauseMsg: KoiPondWorkerIn = { type: "setActive", active: false };
          bridge.worker.postMessage(pauseMsg);
        }
        bridge.disposeTimer = setTimeout(() => {
          if (!canvas.isConnected) {
            const disposeMsg: KoiPondWorkerIn = { type: "dispose" };
            bridge.worker.postMessage(disposeMsg);
            bridge.worker.terminate();
            koiPondBridges.delete(canvas);
          }
        }, 60);
      } else if (fallbackEngine) {
        fallbackEngine.dispose();
        fallbackEngine = null;
      }
    };
  }, [ready, revealRef]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
