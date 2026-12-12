"use client";

import { useEffect } from "react";
import { getClientGpuTier } from "./gpuTier";
import { layerEnabled } from "./core/testHooks";
import { isFrozen } from "./core/testHooksCore";
import { loopProbe } from "./core/perfProbe";
import {
  publishScrollOffset,
  refreshScrollOffset,
  setFrameStepper,
} from "./core/scrollOffset";
import {
  parseScrollMode,
  visibleStep,
  WheelClassifier,
  WheelSmoother,
  WHEEL_SCALE,
} from "./scrollDamperCore";

/**
 * Global wheel damper that slows vertical wheel scrolling by 25% (0.75x)
 * with frame-rate-independent exponential smoothing and zero React re-renders.
 * The stepping maths lives in `scrollDamperCore.ts` (unit-tested at 60, 120 and
 * 240 Hz); this file is the DOM glue.
 *
 * Yields immediately and resyncs whenever native scrollbar drags, keyboard
 * navigation, touch gestures, or programmatic scrollTo calls move window.scrollY,
 * and sleeps once the remaining distance is under one device pixel.
 *
 * Performance architecture:
 * - Zero layout reads in the wheel handler and the frame loop. `maxScroll` and
 *   the device pixel ratio are cached and refreshed only in
 *   ResizeObserver(html, body) and window.resize. The one `window.scrollY` read
 *   per frame (external-scroll detection) is the only read left; there is no
 *   read-back after the write.
 * - Scrollable-ancestor checks never read geometry for an unknown element: the
 *   element is handed to a ResizeObserver, which classifies it after layout
 *   (observer callbacks are where geometry reads belong) and caches the answer.
 * - `?scroll=native` (damper off) and `?scroll=wheel` (only mouse-wheel notches
 *   are smoothed, touchpad streams stay native) are test switches for feeling
 *   alternatives; with no parameter nothing differs.
 */
const EXTERNAL_SCROLL_EPSILON = 1;
const LINE_HEIGHT_PX = 16;
const LAST_TARGET_CACHE_TTL_MS = 15000;
const NODE_SCROLLABLE_CACHE_TTL_MS = 15000;

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "Space",
  " ",
]);

// Elements that can never themselves be vertical scroll containers (includes lowercase SVG tags)
const NON_SCROLLABLE_TAGS = new Set([
  "CANVAS",
  "IMG",
  "SVG",
  "svg",
  "PATH",
  "path",
  "LINE",
  "line",
  "CIRCLE",
  "circle",
  "RECT",
  "rect",
  "POLYGON",
  "polygon",
  "POLYLINE",
  "polyline",
  "G",
  "g",
  "DEFS",
  "defs",
  "USE",
  "use",
  "VIDEO",
  "PICTURE",
  "SOURCE",
  "BR",
  "HR",
]);

interface NodeScrollableEntry {
  scrollable: boolean;
  ts: number;
}

let nodeScrollableCache = new WeakMap<Element, NodeScrollableEntry>();
const ancestorPath: Element[] = [];

function isExplicitScrollableNode(el: Element): boolean {
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") {
    return true;
  }
  if (el.getAttribute("contenteditable") === "true") {
    return true;
  }
  return el instanceof HTMLElement && el.dataset.scrollable === "true";
}

function canElementScrollInDirection(node: Element, deltaY: number): boolean {
  if (deltaY < 0) {
    return node.scrollTop > 0;
  }
  return node.scrollTop + node.clientHeight < node.scrollHeight - 1;
}

/**
 * Whether `node` is a vertical scroll container, from the cache only. An
 * unknown node is reported as not scrollable and handed to `onMiss`, which
 * classifies it later from an observer callback (no geometry or style read
 * on the wheel path).
 */
function isScrollableContainer(
  node: Element,
  now: number,
  onMiss: (node: Element) => void
): boolean {
  if (NON_SCROLLABLE_TAGS.has(node.tagName)) {
    return false;
  }

  const cached = nodeScrollableCache.get(node);
  if (cached && now - cached.ts < NODE_SCROLLABLE_CACHE_TTL_MS) {
    return cached.scrollable;
  }

  onMiss(node);
  return false;
}

/** Geometry and style read; call only from an observer callback. */
function measureScrollableContainer(node: Element): boolean {
  // Fast geometric check before touching getComputedStyle (avoids RecalcStyle on non-overflowing nodes)
  if (node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 1) {
    const overflowY = window.getComputedStyle(node).overflowY;
    return (
      overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay"
    );
  }
  return false;
}

export default function SmoothScrollDamper() {
  useEffect(() => {
    // 100% bypass on touch-only / coarse-pointer mobile devices OR software WebGL PCs
    // so native compositor inertial scroll runs smoothly on its own thread.
    const finePointerQuery = window.matchMedia("(any-pointer: fine)");
    if (!finePointerQuery.matches || getClientGpuTier() === "software") {
      return;
    }
    // `?without=damper` (P0-05): native scrolling, no listener or loop.
    if (!layerEnabled("damper")) return;
    // `?scroll=native`: the same, to feel native scrolling next to the damper.
    const scrollMode = parseScrollMode(window.location.search);
    if (scrollMode === "native") return;
    // `?scroll=wheel`: classify each gesture; touchpad streams pass through.
    const classifier = scrollMode === "wheel" ? new WheelClassifier() : null;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;

    let rafId = 0;
    const smoother = new WheelSmoother();
    smoother.sync(refreshScrollOffset());

    // Cached geometry, refreshed only in ResizeObserver / resize.
    let cachedInnerHeight = window.innerHeight;
    let cachedMaxScroll = 0;
    // One device pixel in CSS px: the smallest visible step and the settle distance.
    let devicePx = visibleStep(window.devicePixelRatio);
    let cachedDpr = window.devicePixelRatio || 1;

    // Level-1 fast cache for consecutive wheel events sharing the same target
    let lastWheelTarget: EventTarget | null = null;
    let lastWheelDir = 0;
    let lastWheelScrollableNode: Element | null = null;
    let lastWheelCheckMs = 0;

    const measureMaxScroll = () => {
      cachedInnerHeight = window.innerHeight;
      cachedDpr = window.devicePixelRatio || 1;
      devicePx = visibleStep(cachedDpr);
      cachedMaxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - cachedInnerHeight
      );
    };

    // Unknown ancestors are classified here, after layout, then dropped from
    // the observer; the answer is cached for NODE_SCROLLABLE_CACHE_TTL_MS.
    const pendingNodes = new Set<Element>();
    const classifyObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            const now = performance.now();
            for (const entry of entries) {
              const el = entry.target;
              classifyObserver?.unobserve(el);
              pendingNodes.delete(el);
              const scrollable = measureScrollableContainer(el);
              nodeScrollableCache.set(el, { scrollable, ts: now });
              if (scrollable) lastWheelTarget = null;
            }
          })
        : null;
    const queueClassify = (node: Element) => {
      if (!classifyObserver || pendingNodes.has(node)) return;
      pendingNodes.add(node);
      classifyObserver.observe(node);
    };

    const hasScrollableAncestor = (
      target: EventTarget | null,
      deltaY: number,
      now: number
    ): boolean => {
      const dir = deltaY < 0 ? -1 : 1;

      // Fast path: 99% of consecutive wheel events share the exact same target
      if (
        target === lastWheelTarget &&
        now - lastWheelCheckMs < LAST_TARGET_CACHE_TTL_MS
      ) {
        if (lastWheelScrollableNode === null) {
          // Confirmed no scrollable ancestor can scroll in this direction
          if (dir === lastWheelDir) {
            return false;
          }
        } else if (
          lastWheelScrollableNode.isConnected &&
          canElementScrollInDirection(lastWheelScrollableNode, deltaY)
        ) {
          return true;
        }
      }

      let node: Element | null = target instanceof Element ? target : null;
      let noNestedScrollIdx = -1;
      ancestorPath.length = 0;

      while (
        node &&
        node !== document.body &&
        node !== document.documentElement
      ) {
        const idx = ancestorPath.length;
        ancestorPath.push(node);
        if (
          node instanceof HTMLElement &&
          node.dataset.noNestedScroll === "true"
        ) {
          noNestedScrollIdx = idx;
        }
        node = node.parentElement;
      }

      let foundScrollableNode: Element | null = null;
      for (let i = 0; i < ancestorPath.length; i++) {
        const cur = ancestorPath[i];
        if (i <= noNestedScrollIdx && !isExplicitScrollableNode(cur)) {
          continue;
        }
        // Geometry is read only for a node already classified as a scroll
        // container (none in the production Studio DOM).
        if (
          isScrollableContainer(cur, now, queueClassify) &&
          canElementScrollInDirection(cur, deltaY)
        ) {
          foundScrollableNode = cur;
          break;
        }
      }
      ancestorPath.length = 0;

      lastWheelTarget = target;
      lastWheelDir = dir;
      lastWheelScrollableNode = foundScrollableNode;
      lastWheelCheckMs = now;

      return foundScrollableNode !== null;
    };

    measureMaxScroll();

    const origScrollTo = window.scrollTo;
    let isDamperWrite = false;

    // One write per frame, and no read-back: `scrollTo` already brings layout
    // up to date to clamp the offset, and the next frame's single `scrollY`
    // read (external-scroll detection) tolerates the browser snapping the value
    // to a device pixel (EXTERNAL_SCROLL_EPSILON).
    const writeScrollY = (y: number) => {
      isDamperWrite = true;
      try {
        Reflect.apply(origScrollTo, window, [
          { top: y, behavior: "instant" as ScrollBehavior },
        ]);
      } finally {
        isDamperWrite = false;
      }
      // The scroll event for this write is dispatched at the start of the NEXT frame, so the
      // frame loops that run after this tick would otherwise draw one frame behind the page.
      // Hand them the offset the browser keeps: the write snapped to a device pixel. No read-back.
      publishScrollOffset(Math.round(y * cachedDpr) / cachedDpr);
    };

    const tickProbe = loopProbe({ id: "damper:tick", layer: "damper" });
    const stopAndSync = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      tickProbe.setActive(false);
      smoother.sync(window.scrollY);
    };

    // Yield immediately before external programmatic window.scrollTo calls (including smooth scrollTo(0, 0))
    const patchedScrollTo: typeof window.scrollTo = function (
      ...args: unknown[]
    ) {
      if (!isDamperWrite && smoother.active) {
        stopAndSync();
      }
      Reflect.apply(origScrollTo, window, args);
      // scrollTo has just brought layout up to date, so this read is free; it keeps a
      // programmatic jump visible to the frame loops in the same frame.
      if (!isDamperWrite) refreshScrollOffset();
    };
    window.scrollTo = patchedScrollTo;

    // The frame (requestAnimationFrame timestamp) the step last ran for, and whether the loop
    // goes on after it. A frame loop that runs before this tick in the same frame asks for the
    // offset with its own timestamp (`scrollOffsetAt`), which runs the step first; the tick then
    // finds it done and only re-registers.
    let steppedFor = -1;
    let stepContinues = false;

    const runStep = (now: number) => {
      const t0 = tickProbe.begin();
      steppedFor = now;
      stepContinues = false;
      if (!smoother.active || reduceMotion) {
        stopAndSync();
        tickProbe.end(t0, false);
        return;
      }

      // Immediately yield if scrollbar drag, keyboard, touch, or programmatic scrollTo moved the page
      if (Math.abs(window.scrollY - smoother.written) > EXTERNAL_SCROLL_EPSILON) {
        stopAndSync();
        tickProbe.end(t0, false);
        return;
      }

      // Uses cached maxScroll — no document.documentElement.scrollHeight read inside RAF
      smoother.clamp(cachedMaxScroll);

      // `?freeze` (P0-05): snap to the target (kinematics only).
      const r = smoother.step(now, devicePx, isFrozen());
      if (r.write) writeScrollY(r.y);
      if (r.done) {
        tickProbe.setActive(false);
        tickProbe.end(t0, true);
        return;
      }
      stepContinues = true;
      tickProbe.end(t0, true);
    };

    const tick = (now: number) => {
      rafId = 0;
      if (steppedFor !== now) runStep(now);
      if (stepContinues) rafId = requestAnimationFrame(tick);
    };

    // Called by a frame loop that runs before this tick in the same frame. Only a pending tick
    // (rafId set) means a step is due for this frame; a timestamp already stepped is skipped.
    const stepForFrame = (frameTime: number) => {
      if (rafId === 0 || frameTime === steppedFor) return;
      runStep(frameTime);
    };
    setFrameStepper(stepForFrame);

    const onWheel = (e: WheelEvent) => {
      if (reduceMotion) return;
      // Preserve pinch-to-zoom, browser zoom, and horizontal scrolling
      if (e.ctrlKey || e.metaKey) return;
      if (e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      const now = performance.now();
      // `?scroll=wheel`: a touchpad stream is left to the browser (no
      // preventDefault); a running damper yields to it.
      if (
        classifier !== null &&
        classifier.classify(e.deltaMode, e.deltaY, cachedDpr, now) === "touchpad"
      ) {
        if (smoother.active) stopAndSync();
        return;
      }
      if (hasScrollableAncestor(e.target, e.deltaY, now)) return;

      // maxScroll comes from the cache (ResizeObserver / resize), never a read here
      if (cachedMaxScroll <= 0) return;

      let deltaY = e.deltaY;
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        deltaY *= LINE_HEIGHT_PX;
      } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        deltaY *= cachedInnerHeight;
      }

      e.preventDefault();

      // The event's own timestamp (same clock as the rAF timestamps), so the
      // first step of a gesture measures the real time since the input. A
      // missing or implausible stamp falls back to now.
      const stamp = e.timeStamp;
      const eventMs = stamp <= now && stamp > now - 250 ? stamp : now;
      if (
        smoother.push(deltaY * WHEEL_SCALE, cachedMaxScroll, devicePx, eventMs)
      ) {
        rafId = requestAnimationFrame(tick);
        tickProbe.setActive(true);
      }
    };

    // Idle only: the position moved without us (keyboard, scrollbar, anchor,
    // restored scroll), so re-anchor the idle state. While the loop runs, the
    // tick already detects external scrolls, so this reads nothing.
    const onScroll = () => {
      if (
        !smoother.active &&
        Math.abs(window.scrollY - smoother.written) > EXTERNAL_SCROLL_EPSILON
      ) {
        smoother.sync(window.scrollY);
      }
    };

    const resetScrollableCache = () => {
      lastWheelTarget = null;
      lastWheelScrollableNode = null;
      lastWheelCheckMs = 0;
      nodeScrollableCache = new WeakMap<Element, NodeScrollableEntry>();
    };

    const onResize = () => {
      measureMaxScroll();
      resetScrollableCache();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (smoother.active && SCROLL_KEYS.has(e.key)) {
        stopAndSync();
      }
    };

    const onPointerDown = () => {
      if (smoother.active) stopAndSync();
    };

    const onTouchStart = () => {
      if (smoother.active) stopAndSync();
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      if (reduceMotion) stopAndSync();
    };

    let docResizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      docResizeObserver = new ResizeObserver(() => {
        measureMaxScroll();
      });
      docResizeObserver.observe(document.documentElement);
      if (document.body) {
        docResizeObserver.observe(document.body);
      }
    }

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("keydown", onKeyDown, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      setFrameStepper(null);
      if (rafId) cancelAnimationFrame(rafId);
      tickProbe.setActive(false);
      docResizeObserver?.disconnect();
      classifyObserver?.disconnect();
      pendingNodes.clear();
      resetScrollableCache();
      ancestorPath.length = 0;
      if (window.scrollTo === patchedScrollTo) {
        window.scrollTo = origScrollTo;
      }
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("touchstart", onTouchStart);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return null;
}
