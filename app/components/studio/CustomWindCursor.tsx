"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { getClientGpuTier, type GpuTier } from "./gpuTier";
import type {
  WindFluidEngine,
  WindWorkerInMessage,
  WindWorkerOutMessage,
} from "./windFluidWorker";
import { attachWorker, loopProbe, PERF } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";
import { frameDt, hooksField } from "./core/testHooksCore";
import { isWarmMessage, type WarmResult } from "./core/warmMessage";
import { noParallelCompileRequested } from "./core/noParallelCompile";
import { clearPipelineWarm, reportPipelineWarm } from "./loader/items";

/* ============================================================================
   C01 NineOneLabs OffscreenCanvas WebGL2 Navier-Stokes Wind Fluid Overlay
   + C04 Sumi-e Architectural Hairline Crosshair (+) & Corner Brackets Pointer
   ============================================================================ */

// Main-thread fallback pacing constants (mirrors windFluidWorker.ts without bundling it eagerly)
const FALLBACK_IDLE_SLEEP_MS = 1800;
const FALLBACK_MIN_STEP_INTERVAL_MS = 13.5;
const FALLBACK_MAX_DT = 0.02;

// C04 Architectural Pointer Constants
const INTERACTIVE_SELECTOR =
  'a[href], button, [role="button"], [data-cursor]';
const NON_BURST_SELECTOR =
  'a[href], button, [role="button"], [data-cursor], input, textarea, select, label';
const COMPACT_MAX_WIDTH = 220;
const COMPACT_MAX_HEIGHT = 80;
const COMPACT_PAD = 6;
const LARGE_RETICLE_SIZE = 44;

const DEFERRED_INIT_IDLE_TIMEOUT_MS = 5500;
const SCROLL_SETTLE_HIT_TEST_MS = 140;

const EASE_MORPH = "cubic-bezier(0.22, 1, 0.36, 1)";
const TRANSITION_SNAP = `transform 220ms ${EASE_MORPH}, width 220ms ${EASE_MORPH}, height 220ms ${EASE_MORPH}, opacity 220ms ${EASE_MORPH}`;
const TRANSITION_FOLLOW = `width 220ms ${EASE_MORPH}, height 220ms ${EASE_MORPH}, opacity 220ms ${EASE_MORPH}`;

/* ============================================================================
   StrictMode-Safe OffscreenCanvas Worker Bridge Registry
   ============================================================================ */

interface WindWorkerBridge {
  worker: Worker;
  disposeTimer: ReturnType<typeof setTimeout> | null;
  ready: boolean;
  failed: boolean;
  /** The worker's warm report (once it has come): see `core/warmMessage.ts`. */
  warm: WarmResult | null;
  onMessage: ((msg: WindWorkerOutMessage) => void) | null;
  onError: (() => void) | null;
}

const windWorkerBridges = new WeakMap<HTMLCanvasElement, WindWorkerBridge>();

function getOrCreateWindWorkerBridge(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  gpuTier: GpuTier
): WindWorkerBridge | null {
  if (gpuTier === "software") return null;
  const existing = windWorkerBridges.get(canvas);
  if (existing) {
    if (existing.disposeTimer !== null) {
      clearTimeout(existing.disposeTimer);
      existing.disposeTimer = null;
    }
    if (existing.failed) return null;
    existing.worker.postMessage({
      type: "resize",
      width,
      height,
    } satisfies WindWorkerInMessage);
    existing.worker.postMessage({
      type: "visibility",
      hidden: document.hidden,
    } satisfies WindWorkerInMessage);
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
      new URL("./windFluidWorker.ts", import.meta.url),
      { type: "module" }
    );
    attachWorker(worker, "wind", "wind");

    const bridge: WindWorkerBridge = {
      worker,
      disposeTimer: null,
      ready: false,
      failed: false,
      warm: null,
      onMessage: null,
      onError: null,
    };

    worker.onmessage = (event: MessageEvent<WindWorkerOutMessage>) => {
      const msg = event.data;
      if (!msg) return;
      if (isWarmMessage(msg, "wind")) {
        // The loader's readiness item "wind": programs linked, textures allocated, a first step drawn.
        bridge.warm = msg.ok ? { ok: true } : { ok: false, reason: msg.reason };
        reportPipelineWarm("wind", bridge.warm);
        return;
      }
      if (msg.type === "ready") {
        bridge.ready = true;
      } else if (msg.type === "error") {
        bridge.failed = true;
      }
      bridge.onMessage?.(msg);
    };

    worker.onerror = (event: ErrorEvent) => {
      bridge.failed = true;
      if (!bridge.warm) {
        bridge.warm = { ok: false, reason: `wind worker error: ${event.message || "unknown"}` };
        reportPipelineWarm("wind", bridge.warm);
      }
      bridge.onError?.();
    };

    const initMsg: WindWorkerInMessage = {
      type: "init",
      canvas: offscreen,
      width,
      height,
      gpuTier,
      ...(noParallelCompileRequested() ? { noParallelCompile: true } : null),
      ...(PERF ? { perf: true } : null),
      ...hooksField(),
    };
    worker.postMessage(initMsg, [offscreen]);

    windWorkerBridges.set(canvas, bridge);
    return bridge;
  } catch {
    return null;
  }
}

/* ============================================================================
   Dual-Stroke SVG Corner Bracket Component (Razor-Sharp on White & Dark)
   ============================================================================ */

function CornerBracket({
  position,
  accentDot = false,
}: {
  position: "tl" | "tr" | "bl" | "br";
  accentDot?: boolean;
}) {
  const posClass =
    position === "tl"
      ? "left-0 top-0"
      : position === "tr"
        ? "right-0 top-0"
        : position === "bl"
          ? "bottom-0 left-0"
          : "bottom-0 right-0";

  const path =
    position === "tl"
      ? "M 1.5 9.5 V 1.5 H 9.5"
      : position === "tr"
        ? "M 0.5 1.5 H 8.5 V 9.5"
        : position === "bl"
          ? "M 1.5 0.5 V 8.5 H 9.5"
          : "M 0.5 8.5 H 8.5 V 0.5";

  return (
    <span
      className={`pointer-events-none absolute h-[10px] w-[10px] ${posClass}`}
    >
      <svg
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
        className="block overflow-visible"
        aria-hidden="true"
      >
        <path
          d={path}
          stroke="rgba(248, 246, 240, 0.92)"
          strokeWidth="3.1"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        <path
          d={path}
          stroke="#0D0F14"
          strokeWidth="1.35"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      </svg>
      {accentDot ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-[3px] -top-[3px] block h-[4.5px] w-[4.5px] rounded-full bg-[#E04E39]"
          style={{
            boxShadow:
              "0 0 0 1px rgba(248, 246, 240, 0.82), 0 0 6px rgba(224, 78, 57, 0.5)",
          }}
        />
      ) : null}
    </span>
  );
}

/* ============================================================================
   Main Component
   ============================================================================ */

function subscribeFinePointer(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const fineMq = window.matchMedia("(any-pointer: fine)");
  const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
  fineMq.addEventListener("change", cb);
  motionMq.addEventListener("change", cb);
  return () => {
    fineMq.removeEventListener("change", cb);
    motionMq.removeEventListener("change", cb);
  };
}

function getFinePointerSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(any-pointer: fine)").matches &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function getFinePointerServerSnapshot(): boolean {
  return false;
}

const OK_WARM: WarmResult = { ok: true };

export default function CustomWindCursor({ loaderUp = false }: { loaderUp?: boolean } = {}) {
  const isEnabled = useSyncExternalStore(
    subscribeFinePointer,
    getFinePointerSnapshot,
    getFinePointerServerSnapshot
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const crosshairPosRef = useRef<HTMLDivElement | null>(null);
  const crosshairPressRef = useRef<HTMLDivElement | null>(null);
  const crosshairArmsRef = useRef<SVGSVGElement | null>(null);
  const centerDotRef = useRef<HTMLSpanElement | null>(null);
  const bracketsPosRef = useRef<HTMLDivElement | null>(null);
  const bracketsPressRef = useRef<HTMLDivElement | null>(null);
  const bracketsScaleRef = useRef<HTMLDivElement | null>(null);

  // Loader readiness item "wind" (loader/items.ts). Where there is no fluid overlay to warm (no
  // fine pointer, reduced motion, `?without=wind`, the software tier) it is done at once. Read
  // from the browser, not from `isEnabled`: that is still the server value while hydrating.
  useEffect(() => {
    if (
      !layerEnabled("wind") ||
      !getFinePointerSnapshot() ||
      getClientGpuTier() === "software"
    ) {
      reportPipelineWarm("wind", OK_WARM);
    }
    return () => clearPipelineWarm("wind");
  }, []);

  // The loading screen is up (and not skipped): the worker starts now, links its programs and does
  // one real step while the loader counts, instead of on the first pointer move or after 5.5 s.
  const loaderUpRef = useRef(loaderUp);
  useEffect(() => {
    loaderUpRef.current = loaderUp;
  }, [loaderUp]);

  useEffect(() => {
    if (!isEnabled || !layerEnabled("wind")) return;
    const canvas = canvasRef.current;
    const crosshairPos = crosshairPosRef.current;
    const crosshairPress = crosshairPressRef.current;
    const crosshairArms = crosshairArmsRef.current;
    const centerDot = centerDotRef.current;
    const bracketsPos = bracketsPosRef.current;
    const bracketsPress = bracketsPressRef.current;
    const bracketsScale = bracketsScaleRef.current;

    if (
      !canvas ||
      !crosshairPos ||
      !crosshairPress ||
      !crosshairArms ||
      !centerDot ||
      !bracketsPos ||
      !bracketsPress ||
      !bracketsScale
    ) {
      return;
    }

    const finePointerQuery = window.matchMedia("(any-pointer: fine)");
    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    if (!finePointerQuery.matches || reducedMotionQuery.matches) {
      canvas.style.display = "none";
      crosshairPos.style.display = "none";
      bracketsPos.style.display = "none";
      return;
    }

    let disposed = false;
    let reducedMotionDisabled = false;

    // Cached viewport CSS dimensions (updated only on resize — zero layout reads during pointermove/RAF)
    let viewportWidth = Math.max(1, window.innerWidth);
    let viewportHeight = Math.max(1, window.innerHeight);
    const gpuTier = getClientGpuTier();

    /* ------------------------------------------------------------------------
       Deferred Fluid Backend (OffscreenCanvas Web Worker + Main-Thread Fallback)
       Zero shader compile cost at t=0: initializes on first pointermove or idle.
       ------------------------------------------------------------------------ */
    let backendInitAttempted = false;
    let workerBridge: WindWorkerBridge | null = null;
    let fallbackEngine: WindFluidEngine | null = null;
    let fallbackLoading = false;
    let fallbackRafId = 0;
    let fallbackLastStepMs = 0;
    let fallbackLastActivityMs = 0;
    let fallbackContextListenersBound = false;

    let idleHandle: number | null = null;

    const cancelDeferredInit = () => {
      if (idleHandle === null) return;
      window.clearTimeout(idleHandle);
      idleHandle = null;
    };

    const fallbackProbe = loopProbe({ id: "wind:tick", layer: "wind" });
    const stopFallbackLoop = (clearCanvas: boolean) => {
      if (fallbackRafId) {
        window.cancelAnimationFrame(fallbackRafId);
        fallbackRafId = 0;
      }
      fallbackProbe.setActive(false);
      fallbackLastStepMs = 0;
      if (clearCanvas && fallbackEngine) {
        fallbackEngine.clearScreen();
      }
      canvas.dataset.fluidActive = "false";
    };

    const tickFallback = (now: number) => {
      const t0 = fallbackProbe.begin();
      fallbackRafId = 0;
      if (disposed || !fallbackEngine || document.hidden || reducedMotionDisabled) {
        stopFallbackLoop(false);
        fallbackProbe.end(t0, false);
        return;
      }
      if (now - fallbackLastActivityMs >= FALLBACK_IDLE_SLEEP_MS) {
        stopFallbackLoop(true);
        fallbackProbe.end(t0, true);
        return;
      }
      const minStepMs = gpuTier === "low" ? 32 : FALLBACK_MIN_STEP_INTERVAL_MS;
      if (
        fallbackLastStepMs !== 0 &&
        now - fallbackLastStepMs < minStepMs
      ) {
        fallbackRafId = window.requestAnimationFrame(tickFallback);
        fallbackProbe.end(t0, false);
        return;
      }

      const stepDtMs =
        fallbackLastStepMs !== 0 ? Math.max(1, now - fallbackLastStepMs) : 16.67;
      const dt = frameDt(Math.min(FALLBACK_MAX_DT, Math.max(0.004, stepDtMs * 0.001)));
      fallbackLastStepMs = now;

      fallbackEngine.stepAndRender(dt);
      fallbackRafId = window.requestAnimationFrame(tickFallback);
      fallbackProbe.end(t0, true);
    };

    const wakeFallbackLoop = () => {
      if (disposed || !fallbackEngine || document.hidden || reducedMotionDisabled) {
        return;
      }
      fallbackLastActivityMs = performance.now();
      if (!fallbackRafId) {
        fallbackLastStepMs = 0;
        canvas.dataset.fluidActive = "true";
        fallbackRafId = window.requestAnimationFrame(tickFallback);
        fallbackProbe.setActive(true);
      }
    };

    const onFallbackContextLost = (e: Event) => {
      e.preventDefault();
      stopFallbackLoop(false);
    };

    const onFallbackContextRestored = () => {
      if (disposed || reducedMotionDisabled) return;
      void import("./windFluidWorker").then(({ createWindFluidEngine }) => {
        if (disposed || reducedMotionDisabled) return;
        fallbackEngine?.dispose();
        fallbackEngine = createWindFluidEngine(
          canvas,
          viewportWidth,
          viewportHeight,
          gpuTier
        );
        if (!fallbackEngine) {
          canvas.style.display = "none";
        }
      });
    };

    const initMainThreadFallback = () => {
      if (fallbackLoading || fallbackEngine || disposed || reducedMotionDisabled) {
        return;
      }
      fallbackLoading = true;
      void import("./windFluidWorker")
        .then(({ createWindFluidEngine }) => {
          fallbackLoading = false;
          if (disposed || reducedMotionDisabled) return;
          const engine = createWindFluidEngine(
            canvas,
            viewportWidth,
            viewportHeight,
            gpuTier
          );
          if (!engine) {
            canvas.style.display = "none";
            canvas.dataset.fluidActive = "false";
            return;
          }
          fallbackEngine = engine;
          canvas.style.display = "block";
          canvas.dataset.fluidActive = "false";
          if (!fallbackContextListenersBound) {
            fallbackContextListenersBound = true;
            canvas.addEventListener("webglcontextlost", onFallbackContextLost);
            canvas.addEventListener(
              "webglcontextrestored",
              onFallbackContextRestored
            );
          }
        })
        .catch(() => {
          fallbackLoading = false;
          canvas.style.display = "none";
          canvas.dataset.fluidActive = "false";
        });
    };

    const ensureFluidInitialized = () => {
      if (backendInitAttempted || disposed || reducedMotionDisabled) return;
      backendInitAttempted = true;
      cancelDeferredInit();

      if (gpuTier === "software") {
        canvas.style.display = "none";
        canvas.dataset.fluidActive = "false";
        return;
      }

      const bridge = getOrCreateWindWorkerBridge(
        canvas,
        viewportWidth,
        viewportHeight,
        gpuTier
      );
      if (bridge) {
        workerBridge = bridge;
        canvas.style.display = "block";
        canvas.dataset.fluidActive = "false";
        bridge.onMessage = (msg) => {
          if (disposed) return;
          if (msg.type === "active") {
            canvas.dataset.fluidActive = msg.active ? "true" : "false";
          } else if (msg.type === "error") {
            canvas.style.display = "none";
            canvas.dataset.fluidActive = "false";
          }
        };
        bridge.onError = () => {
          if (disposed) return;
          canvas.style.display = "none";
          canvas.dataset.fluidActive = "false";
        };
        return;
      }

      // Fallback only if canvas was never transferred to OffscreenCanvas
      if (!windWorkerBridges.has(canvas)) {
        initMainThreadFallback();
      } else {
        canvas.style.display = "none";
        canvas.dataset.fluidActive = "false";
      }
    };

    const hasActiveFluidBackend = () =>
      (workerBridge !== null && !workerBridge.failed) || fallbackEngine !== null;

    // Under the loader the worker is created now (invisible: the canvas stays `display: none`, nothing
    // ticks) so its one-time GPU work is done before the page is shown. Its normal activation
    // (first pointer move, or the timer below) then only attaches to the finished worker.
    if (
      loaderUpRef.current &&
      gpuTier !== "software" &&
      !windWorkerBridges.has(canvas) &&
      !getOrCreateWindWorkerBridge(canvas, viewportWidth, viewportHeight, gpuTier)
    ) {
      // No Worker or OffscreenCanvas here: the engine is created on the main thread, on first use.
      reportPipelineWarm("wind", OK_WARM);
    }

    // If canvas already owns a live worker bridge (e.g. StrictMode remount), reconnect immediately;
    // otherwise wait past the Hero morph window (still wakes instantaneously on first pointermove/down).
    if (windWorkerBridges.has(canvas) && !loaderUpRef.current) {
      ensureFluidInitialized();
    } else {
      idleHandle = window.setTimeout(() => {
        idleHandle = null;
        ensureFluidInitialized();
      }, DEFERRED_INIT_IDLE_TIMEOUT_MS);
    }

    /* ------------------------------------------------------------------------
       Coalesced Pointer Splat Batching (<= 1 postMessage per animation frame)
       ------------------------------------------------------------------------ */
    let splatFlushRaf = 0;
    let lastSplatFlushMs = 0;
    let hasPendingSplat = false;
    let pendingStartX = 0;
    let pendingStartY = 0;
    let pendingEndX = 0;
    let pendingEndY = 0;
    let pendingPathDist = 0;

    const resetPendingSplat = () => {
      hasPendingSplat = false;
      pendingPathDist = 0;
    };

    const splatProbe = loopProbe({ id: "wind:splat-flush", layer: "wind" });
    const cancelSplatFlush = () => {
      if (splatFlushRaf) {
        window.cancelAnimationFrame(splatFlushRaf);
        splatFlushRaf = 0;
      }
      splatProbe.setActive(false);
      resetPendingSplat();
    };

    const dispatchSplat = (
      x: number,
      y: number,
      dx: number,
      dy: number,
      speed: number,
      dtMs: number
    ) => {
      if (workerBridge && !workerBridge.failed) {
        workerBridge.worker.postMessage({
          type: "splat",
          x,
          y,
          dx,
          dy,
          speed,
          dtMs,
          viewportWidth,
          viewportHeight,
        } satisfies WindWorkerInMessage);
      } else if (fallbackEngine) {
        fallbackEngine.splatSegment(
          x,
          y,
          dx,
          dy,
          speed,
          dtMs,
          viewportWidth,
          viewportHeight
        );
        wakeFallbackLoop();
      }
    };

    const dispatchBurst = (x: number, y: number) => {
      if (workerBridge && !workerBridge.failed) {
        workerBridge.worker.postMessage({
          type: "burst",
          x,
          y,
          viewportWidth,
          viewportHeight,
        } satisfies WindWorkerInMessage);
      } else if (fallbackEngine) {
        fallbackEngine.splatClickBurst(x, y, viewportWidth, viewportHeight);
        wakeFallbackLoop();
      }
    };

    const flushPendingSplat = (now: number) => {
      const t0 = splatProbe.begin();
      splatFlushRaf = 0;
      splatProbe.setActive(false);
      if (!hasPendingSplat || document.hidden || reducedMotionDisabled) {
        resetPendingSplat();
        splatProbe.end(t0, false);
        return;
      }

      const dx = pendingEndX - pendingStartX;
      const dy = pendingEndY - pendingStartY;
      const endX = pendingEndX;
      const endY = pendingEndY;
      const pathDist = pendingPathDist;
      resetPendingSplat();

      const chordDist = Math.hypot(dx, dy);
      const effectiveDist = Math.max(chordDist, pathDist);
      if (effectiveDist < 0.25 || effectiveDist > 600) {
        splatProbe.end(t0, false);
        return;
      }

      const splatDtMs =
        lastSplatFlushMs > 0 && now - lastSplatFlushMs <= 60
          ? Math.max(4, now - lastSplatFlushMs)
          : 16.67;
      lastSplatFlushMs = now;
      const speed = effectiveDist * (16.67 / splatDtMs);

      dispatchSplat(endX, endY, dx, dy, speed, splatDtMs);
      splatProbe.end(t0, true);
    };

    const scheduleSplatFlush = () => {
      if (
        splatFlushRaf ||
        document.hidden ||
        reducedMotionDisabled ||
        !hasActiveFluidBackend()
      ) {
        return;
      }
      splatFlushRaf = window.requestAnimationFrame(flushPendingSplat);
      splatProbe.setActive(true);
    };

    /* ------------------------------------------------------------------------
       C04 Sumi-e Architectural Crosshair (+) & Corner Brackets State (120Hz)
       ------------------------------------------------------------------------ */
    let pointerActive = false;
    let pointerVisible = false;
    let hasPrevPos = false;
    let pointerX = -100;
    let pointerY = -100;

    type HoverMode = "rest" | "compact" | "large";
    let hoverMode: HoverMode = "rest";
    let hoveredCompactEl: Element | null = null;
    let lastRawTarget: EventTarget | null = null;
    let lastHoverEl: Element | null = null;
    let isPressed = false;

    // Double-RAF compact snap state (replaces synchronous offsetWidth reflow)
    let snapRaf1 = 0;
    let snapRaf2 = 0;

    // Debounced post-scroll hit-test state (eliminates 120Hz elementFromPoint during scroll)
    let isScrolling = false;
    let scrollSettleTimer: ReturnType<typeof setTimeout> | null = null;

    const cancelPendingSnap = () => {
      if (snapRaf1) {
        window.cancelAnimationFrame(snapRaf1);
        snapRaf1 = 0;
      }
      if (snapRaf2) {
        window.cancelAnimationFrame(snapRaf2);
        snapRaf2 = 0;
      }
    };

    const clearScrollSettleTimer = () => {
      if (scrollSettleTimer !== null) {
        clearTimeout(scrollSettleTimer);
        scrollSettleTimer = null;
      }
    };

    const setPressedVisual = (pressed: boolean) => {
      if (isPressed === pressed) return;
      isPressed = pressed;
      const scaleTransform = pressed ? "scale(0.86)" : "scale(1)";
      crosshairPress.style.transform = scaleTransform;
      bracketsPress.style.transform = scaleTransform;
    };

    const setCursorVisible = (visible: boolean) => {
      if (pointerVisible === visible) return;
      pointerVisible = visible;
      crosshairPos.style.opacity = visible ? "1" : "0";
      if (!visible) {
        cancelPendingSnap();
        bracketsPos.style.opacity = "0";
      } else if (hoverMode !== "rest") {
        bracketsPos.style.opacity = "1";
      }
    };

    const applyCompactRect = (rect: DOMRect, animateTransform: boolean) => {
      const bx = rect.left - COMPACT_PAD;
      const by = rect.top - COMPACT_PAD;
      const bw = rect.width + COMPACT_PAD * 2;
      const bh = rect.height + COMPACT_PAD * 2;
      bracketsPos.style.transition = animateTransform
        ? TRANSITION_SNAP
        : TRANSITION_FOLLOW;
      bracketsPos.style.width = `${bw.toFixed(1)}px`;
      bracketsPos.style.height = `${bh.toFixed(1)}px`;
      bracketsPos.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0)`;
    };

    const syncCompactBounds = (el: Element, animateTransform: boolean) => {
      applyCompactRect(el.getBoundingClientRect(), animateTransform);
    };

    const resetToRestHover = () => {
      cancelPendingSnap();
      lastRawTarget = null;
      lastHoverEl = null;
      if (hoverMode !== "rest") {
        hoverMode = "rest";
        hoveredCompactEl = null;
        crosshairArms.style.opacity = "1";
        crosshairArms.style.transform = "scale(1)";
        centerDot.style.opacity = "0";
        bracketsPos.style.transition = TRANSITION_FOLLOW;
        bracketsPos.style.opacity = "0";
        bracketsScale.style.transform = "scale(0.76)";
      }
    };

    const updateHoverState = (target: EventTarget | null) => {
      // Fast O(1) skip when moving inside the exact same DOM node
      if (target === lastRawTarget) {
        return;
      }
      lastRawTarget = target;

      const el =
        target instanceof Element
          ? target.closest(INTERACTIVE_SELECTOR)
          : null;

      const isDisabled =
        el !== null &&
        ((el instanceof HTMLButtonElement && el.disabled) ||
          el.getAttribute("aria-disabled") === "true");

      const resolvedEl = !el || isDisabled ? null : el;

      // Fast skip when moving between child spans/icons inside the exact same interactive control
      if (resolvedEl === lastHoverEl) {
        return;
      }
      lastHoverEl = resolvedEl;

      if (!resolvedEl) {
        cancelPendingSnap();
        if (hoverMode !== "rest") {
          hoverMode = "rest";
          hoveredCompactEl = null;
          crosshairArms.style.opacity = "1";
          crosshairArms.style.transform = "scale(1)";
          centerDot.style.opacity = "0";
          bracketsPos.style.transition = TRANSITION_FOLLOW;
          bracketsPos.style.opacity = "0";
          bracketsScale.style.transform = "scale(0.76)";
        }
        return;
      }

      const rect = resolvedEl.getBoundingClientRect();
      const isCompact =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.width <= COMPACT_MAX_WIDTH &&
        rect.height <= COMPACT_MAX_HEIGHT;

      if (isCompact) {
        cancelPendingSnap();
        const wasResting = hoverMode === "rest";
        hoverMode = "compact";
        hoveredCompactEl = resolvedEl;
        crosshairArms.style.opacity = "0";
        crosshairArms.style.transform = "scale(0.28)";
        centerDot.style.opacity = "0";

        if (wasResting) {
          // Anchor at cursor first without synchronous forced reflow, then expand via double-RAF
          bracketsPos.style.transition = "none";
          bracketsPos.style.width = `${LARGE_RETICLE_SIZE}px`;
          bracketsPos.style.height = `${LARGE_RETICLE_SIZE}px`;
          bracketsPos.style.transform = `translate3d(${(pointerX - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, ${(pointerY - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, 0)`;
          bracketsPos.style.opacity = "0";
          bracketsScale.style.transform = "scale(0.76)";

          const snapTarget = resolvedEl;
          snapRaf1 = window.requestAnimationFrame(() => {
            snapRaf1 = 0;
            snapRaf2 = window.requestAnimationFrame(() => {
              snapRaf2 = 0;
              if (
                disposed ||
                isScrolling ||
                hoverMode !== "compact" ||
                hoveredCompactEl !== snapTarget
              ) {
                return;
              }
              applyCompactRect(snapTarget.getBoundingClientRect(), true);
              bracketsPos.style.opacity = pointerVisible ? "1" : "0";
              bracketsScale.style.transform = "scale(1)";
            });
          });
        } else {
          applyCompactRect(rect, true);
          bracketsPos.style.opacity = pointerVisible ? "1" : "0";
          bracketsScale.style.transform = "scale(1)";
        }
      } else {
        cancelPendingSnap();
        hoverMode = "large";
        hoveredCompactEl = null;
        crosshairArms.style.opacity = "0";
        crosshairArms.style.transform = "scale(0.28)";
        centerDot.style.opacity = "1";
        bracketsPos.style.transition = TRANSITION_FOLLOW;
        bracketsPos.style.width = `${LARGE_RETICLE_SIZE}px`;
        bracketsPos.style.height = `${LARGE_RETICLE_SIZE}px`;
        bracketsPos.style.transform = `translate3d(${(pointerX - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, ${(pointerY - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, 0)`;
        bracketsPos.style.opacity = pointerVisible ? "1" : "0";
        bracketsScale.style.transform = "scale(1)";
      }
    };

    const activateCursor = () => {
      if (pointerActive) return;
      pointerActive = true;
      document.documentElement.classList.add("studio-custom-cursor");
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      activateCursor();

      const x = e.clientX;
      const y = e.clientY;

      // Cancel post-scroll debounce immediately on real pointer movement
      if (isScrolling || scrollSettleTimer !== null) {
        clearScrollSettleTimer();
        isScrolling = false;
      }

      // Deferred worker/WebGL2 initialization on first real pointer movement
      ensureFluidInitialized();

      if (hasPrevPos) {
        const segDist = Math.hypot(x - pointerX, y - pointerY);
        if (segDist > 300) {
          resetPendingSplat();
        } else if (segDist >= 0.25) {
          if (!hasPendingSplat) {
            pendingStartX = pointerX;
            pendingStartY = pointerY;
            pendingPathDist = 0;
            hasPendingSplat = true;
          }
          pendingEndX = x;
          pendingEndY = y;
          pendingPathDist += segDist;
          scheduleSplatFlush();
        }
      }

      pointerX = x;
      pointerY = y;
      hasPrevPos = true;

      // Read hover target geometry (on target change only) before writing cursor transforms
      setCursorVisible(true);
      updateHoverState(e.target);

      // Zero-lag 120Hz direct transform for the crosshair (+)
      crosshairPos.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;

      // Follow cursor with zero lag when hovering a large interactive card
      if (hoverMode === "large") {
        bracketsPos.style.transform = `translate3d(${(x - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, ${(y - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, 0)`;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      activateCursor();
      cancelSplatFlush();
      pointerX = e.clientX;
      pointerY = e.clientY;
      hasPrevPos = true;
      crosshairPos.style.transform = `translate3d(${pointerX.toFixed(1)}px, ${pointerY.toFixed(1)}px, 0)`;
      setCursorVisible(true);
      setPressedVisual(true);

      // Gentle wind burst on non-interactive primary clicks
      if (e.button === 0) {
        const isInteractive =
          e.target instanceof Element &&
          e.target.closest(NON_BURST_SELECTOR) !== null;
        if (!isInteractive) {
          ensureFluidInitialized();
          dispatchBurst(pointerX, pointerY);
        }
      }
    };

    const onPointerUp = () => {
      setPressedVisual(false);
    };

    const onPointerLeaveWindow = (e: MouseEvent) => {
      if (e.relatedTarget === null) {
        setCursorVisible(false);
        setPressedVisual(false);
        resetToRestHover();
        hasPrevPos = false;
        lastSplatFlushMs = 0;
        cancelSplatFlush();
      }
    };

    const onWindowBlur = () => {
      setCursorVisible(false);
      setPressedVisual(false);
      resetToRestHover();
      hasPrevPos = false;
      lastSplatFlushMs = 0;
      cancelSplatFlush();
    };

    // ZERO elementFromPoint() calls during active scrolling:
    // gently unsnap any compact bracket on scroll start and run ONE hit-test 140ms after scroll settles.
    const onScroll = () => {
      if (!pointerVisible) return;

      if (!isScrolling) {
        isScrolling = true;
        lastRawTarget = null;
        lastHoverEl = null;
        if (hoverMode === "compact" || hoveredCompactEl !== null) {
          resetToRestHover();
        }
      }

      clearScrollSettleTimer();
      scrollSettleTimer = setTimeout(() => {
        scrollSettleTimer = null;
        isScrolling = false;
        if (disposed || !pointerVisible) return;
        const under = document.elementFromPoint(pointerX, pointerY);
        updateHoverState(under);
      }, SCROLL_SETTLE_HIT_TEST_MS);
    };

    const onResize = () => {
      viewportWidth = Math.max(1, window.innerWidth);
      viewportHeight = Math.max(1, window.innerHeight);
      if (workerBridge && !workerBridge.failed) {
        workerBridge.worker.postMessage({
          type: "resize",
          width: viewportWidth,
          height: viewportHeight,
        } satisfies WindWorkerInMessage);
      } else if (fallbackEngine) {
        fallbackEngine.resize(viewportWidth, viewportHeight);
      }
      if (hoveredCompactEl && hoverMode === "compact" && !isScrolling) {
        syncCompactBounds(hoveredCompactEl, false);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelSplatFlush();
        stopFallbackLoop(false);
      }
      if (workerBridge && !workerBridge.failed) {
        workerBridge.worker.postMessage({
          type: "visibility",
          hidden: document.hidden,
        } satisfies WindWorkerInMessage);
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        reducedMotionDisabled = true;
        cancelDeferredInit();
        cancelSplatFlush();
        cancelPendingSnap();
        clearScrollSettleTimer();
        stopFallbackLoop(true);
        if (workerBridge && !workerBridge.failed) {
          workerBridge.worker.postMessage({
            type: "clear",
          } satisfies WindWorkerInMessage);
          workerBridge.worker.postMessage({
            type: "visibility",
            hidden: true,
          } satisfies WindWorkerInMessage);
        }
        document.documentElement.classList.remove("studio-custom-cursor");
        canvas.style.display = "none";
        crosshairPos.style.display = "none";
        bracketsPos.style.display = "none";
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    window.addEventListener("mouseout", onPointerLeaveWindow, {
      passive: true,
    });
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      disposed = true;
      cancelDeferredInit();
      cancelSplatFlush();
      cancelPendingSnap();
      clearScrollSettleTimer();
      stopFallbackLoop(false);

      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("mouseout", onPointerLeaveWindow);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      document.documentElement.classList.remove("studio-custom-cursor");

      if (fallbackContextListenersBound) {
        canvas.removeEventListener("webglcontextlost", onFallbackContextLost);
        canvas.removeEventListener(
          "webglcontextrestored",
          onFallbackContextRestored
        );
      }
      fallbackEngine?.dispose();
      fallbackEngine = null;

      if (workerBridge) {
        const bridge = workerBridge;
        workerBridge = null;
        bridge.onMessage = null;
        bridge.onError = null;
        if (!bridge.failed) {
          bridge.worker.postMessage({
            type: "visibility",
            hidden: true,
          } satisfies WindWorkerInMessage);
        }
        bridge.disposeTimer = setTimeout(() => {
          if (!canvas.isConnected) {
            bridge.worker.postMessage({
              type: "dispose",
            } satisfies WindWorkerInMessage);
            bridge.worker.terminate();
            windWorkerBridges.delete(canvas);
          }
        }, 50);
      }
    };
  }, [isEnabled]);

  // `?without=wind` (P0-05): no canvas, worker, loop or listener.
  if (!isEnabled || !layerEnabled("wind")) {
    return null;
  }

  return (
    <>
      {/* Part A: OffscreenCanvas WebGL2 Navier-Stokes Wind Fluid Overlay */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[9998] h-full w-full"
        style={{ display: "none", opacity: 0.76 }}
      />

      {/* Part B1: C04 Sumi-e Architectural Hairline Crosshair (+) — Zero-Lag Position */}
      <div
        ref={crosshairPosRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[9999] will-change-transform"
        style={{
          opacity: 0,
          transform: "translate3d(-100px, -100px, 0)",
          transition: "opacity 160ms ease-out",
        }}
      >
        <div className="-translate-x-1/2 -translate-y-1/2">
          <div
            ref={crosshairPressRef}
            className="relative"
            style={{
              transform: "scale(1)",
              transition: `transform 110ms ${EASE_MORPH}`,
            }}
          >
            {/* 18x18 precision hairline (+) with clean 4px open center aperture */}
            <svg
              ref={crosshairArmsRef}
              width="20"
              height="20"
              viewBox="-1 -1 20 20"
              fill="none"
              className="block overflow-visible"
              style={{
                opacity: 1,
                transform: "scale(1)",
                transition: `transform 220ms ${EASE_MORPH}, opacity 220ms ${EASE_MORPH}`,
              }}
            >
              {/* Warm-ivory optical under-stroke for razor visibility on dark Koi Pond & clouds */}
              <g
                stroke="rgba(248, 246, 240, 0.92)"
                strokeWidth="3.1"
                strokeLinecap="square"
              >
                <line x1="9" y1="0" x2="9" y2="7" />
                <line x1="9" y1="11" x2="9" y2="18" />
                <line x1="0" y1="9" x2="7" y2="9" />
                <line x1="11" y1="9" x2="18" y2="9" />
              </g>
              {/* Deep sumi-e obsidian ink core hairline */}
              <g stroke="#0D0F14" strokeWidth="1.35" strokeLinecap="square">
                <line x1="9" y1="0" x2="9" y2="7" />
                <line x1="9" y1="11" x2="9" y2="18" />
                <line x1="0" y1="9" x2="7" y2="9" />
                <line x1="11" y1="9" x2="18" y2="9" />
              </g>
            </svg>

            {/* Whisper pinpoint shown only inside large 44x44 card reticles */}
            <span
              ref={centerDotRef}
              className="pointer-events-none absolute left-1/2 top-1/2 block h-[2.5px] w-[2.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#0D0F14]"
              style={{
                opacity: 0,
                boxShadow: "0 0 0 1px rgba(248, 246, 240, 0.9)",
                transition: `opacity 180ms ${EASE_MORPH}`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Part B2: C04 Architectural 4-Corner Brackets (Smart Compact Snap / 44x44 Large Reticle) */}
      <div
        ref={bracketsPosRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[9999] will-change-transform"
        style={{
          opacity: 0,
          width: `${LARGE_RETICLE_SIZE}px`,
          height: `${LARGE_RETICLE_SIZE}px`,
          transform: "translate3d(-100px, -100px, 0)",
          transition: TRANSITION_FOLLOW,
        }}
      >
        <div
          ref={bracketsPressRef}
          className="h-full w-full"
          style={{
            transform: "scale(1)",
            transition: `transform 110ms ${EASE_MORPH}`,
          }}
        >
          <div
            ref={bracketsScaleRef}
            className="relative h-full w-full"
            style={{
              transform: "scale(0.76)",
              transition: `transform 220ms ${EASE_MORPH}`,
            }}
          >
            <CornerBracket position="tl" />
            <CornerBracket position="tr" accentDot />
            <CornerBracket position="bl" />
            <CornerBracket position="br" />
          </div>
        </div>
      </div>
    </>
  );
}
