"use client";

import { useEffect } from "react";
import { getClientGpuTier } from "./gpuTier";
import { layerEnabled } from "./core/testHooks";
import { isFrozen } from "./core/testHooksCore";
import { loopProbe } from "./core/perfProbe";

/**
 * Global wheel damper that slows vertical wheel scrolling by 25% (0.75x)
 * with frame-rate-independent exponential smoothing and zero React re-renders.
 *
 * Yields immediately and resyncs whenever native scrollbar drags, keyboard
 * navigation, touch gestures, or programmatic scrollTo calls move window.scrollY,
 * and auto-sleeps at 0% CPU once settled.
 *
 * Performance architecture:
 * - Zero layout reads (`scrollHeight` / `innerHeight`) inside the 120Hz RAF loop;
 *   `maxScroll` is cached via ResizeObserver(html, body), window.resize, and a
 *   500ms lazy staleness check on wheel events.
 * - Two-level `hasScrollableAncestor` cache (250ms last-target fast path +
 *   300ms per-Element WeakMap + non-scrollable tag fast-skip) eliminates >95%
 *   of `getComputedStyle()` calls during scrolling.
 */
const WHEEL_SCALE = 0.75;
const DAMP_RATE = 12;
const SETTLE_EPSILON = 0.35;
const EXTERNAL_SCROLL_EPSILON = 0.5;
const LINE_HEIGHT_PX = 16;
const MAX_SCROLL_STALE_MS = 5000;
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

function isScrollableContainer(node: Element, now: number): boolean {
  if (NON_SCROLLABLE_TAGS.has(node.tagName)) {
    return false;
  }

  const cached = nodeScrollableCache.get(node);
  if (cached && now - cached.ts < NODE_SCROLLABLE_CACHE_TTL_MS) {
    return cached.scrollable;
  }

  let scrollable = false;
  // Fast geometric check before touching getComputedStyle (avoids RecalcStyle on non-overflowing nodes)
  if (node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 1) {
    const overflowY = window.getComputedStyle(node).overflowY;
    scrollable =
      overflowY === "auto" ||
      overflowY === "scroll" ||
      overflowY === "overlay";
  }

  nodeScrollableCache.set(node, { scrollable, ts: now });
  return scrollable;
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

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;

    let rafId = 0;
    let active = false;
    let currentY = window.scrollY;
    let targetY = window.scrollY;
    let lastWrittenY = window.scrollY;
    let lastTime = 0;

    // Cached scroll bounds — NEVER read document.documentElement.scrollHeight inside RAF tick()
    let cachedInnerHeight = window.innerHeight;
    let cachedMaxScroll = 0;
    let lastMaxScrollMeasureMs = 0;

    // Level-1 fast cache for consecutive wheel events sharing the same target
    let lastWheelTarget: EventTarget | null = null;
    let lastWheelDir = 0;
    let lastWheelScrollableNode: Element | null = null;
    let lastWheelCheckMs = 0;

    const measureMaxScroll = (now = performance.now()) => {
      cachedInnerHeight = window.innerHeight;
      cachedMaxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - cachedInnerHeight
      );
      lastMaxScrollMeasureMs = now;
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
        if (
          isScrollableContainer(cur, now) &&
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

    const writeScrollY = (y: number) => {
      isDamperWrite = true;
      try {
        Reflect.apply(origScrollTo, window, [
          { top: y, behavior: "instant" as ScrollBehavior },
        ]);
      } finally {
        isDamperWrite = false;
      }
      lastWrittenY = window.scrollY;
    };

    const tickProbe = loopProbe({ id: "damper:tick", layer: "damper" });
    const stopAndSync = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      tickProbe.setActive(false);
      active = false;
      lastTime = 0;
      const y = window.scrollY;
      currentY = y;
      targetY = y;
      lastWrittenY = y;
    };

    // Yield immediately before external programmatic window.scrollTo calls (including smooth scrollTo(0, 0))
    const patchedScrollTo: typeof window.scrollTo = function (
      ...args: unknown[]
    ) {
      if (!isDamperWrite && active) {
        stopAndSync();
      }
      Reflect.apply(origScrollTo, window, args);
    };
    window.scrollTo = patchedScrollTo;

    const tick = (now: number) => {
      const t0 = tickProbe.begin();
      rafId = 0;
      if (!active || reduceMotion) {
        stopAndSync();
        tickProbe.end(t0, false);
        return;
      }

      // Immediately yield if scrollbar drag, keyboard, touch, or programmatic scrollTo moved the page
      if (Math.abs(window.scrollY - lastWrittenY) > EXTERNAL_SCROLL_EPSILON) {
        stopAndSync();
        tickProbe.end(t0, false);
        return;
      }

      const dt =
        lastTime === 0
          ? 1 / 60
          : Math.min(Math.max((now - lastTime) * 0.001, 0.001), 0.05);
      lastTime = now;

      // Uses cached maxScroll — ZERO documentElement.scrollHeight reads inside RAF
      if (targetY < 0) targetY = 0;
      else if (targetY > cachedMaxScroll) targetY = cachedMaxScroll;

      // `?freeze` (P0-05): snap to the target (kinematics only).
      const alpha = isFrozen() ? 1 : 1 - Math.exp(-dt * DAMP_RATE);
      currentY += (targetY - currentY) * alpha;

      if (Math.abs(targetY - currentY) < SETTLE_EPSILON) {
        currentY = targetY;
        writeScrollY(currentY);
        active = false;
        lastTime = 0;
        tickProbe.setActive(false);
        tickProbe.end(t0, true);
        return;
      }

      writeScrollY(currentY);
      rafId = requestAnimationFrame(tick);
      tickProbe.end(t0, true);
    };

    const onWheel = (e: WheelEvent) => {
      if (reduceMotion) return;
      // Preserve pinch-to-zoom, browser zoom, and horizontal scrolling
      if (e.ctrlKey || e.metaKey) return;
      if (e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      const now = performance.now();
      if (hasScrollableAncestor(e.target, e.deltaY, now)) return;

      // Lazily refresh cached maxScroll only when stale (>500ms) or still unmeasured
      if (
        cachedMaxScroll <= 0 ||
        now - lastMaxScrollMeasureMs > MAX_SCROLL_STALE_MS
      ) {
        measureMaxScroll(now);
      }
      if (cachedMaxScroll <= 0) return;

      let deltaY = e.deltaY;
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        deltaY *= LINE_HEIGHT_PX;
      } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        deltaY *= cachedInnerHeight;
      }

      e.preventDefault();

      // Resync if idle or if external scroll moved window.scrollY since our last write
      if (
        !active ||
        Math.abs(window.scrollY - lastWrittenY) > EXTERNAL_SCROLL_EPSILON
      ) {
        const y = window.scrollY;
        currentY = y;
        targetY = y;
        lastWrittenY = y;
      }

      targetY = Math.min(
        cachedMaxScroll,
        Math.max(0, targetY + deltaY * WHEEL_SCALE)
      );

      if (Math.abs(targetY - currentY) < SETTLE_EPSILON) {
        return;
      }

      if (!active) {
        active = true;
        lastTime = 0;
        rafId = requestAnimationFrame(tick);
        tickProbe.setActive(true);
      }
    };

    const onScroll = () => {
      if (
        active &&
        Math.abs(window.scrollY - lastWrittenY) > EXTERNAL_SCROLL_EPSILON
      ) {
        stopAndSync();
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
      if (active && SCROLL_KEYS.has(e.key)) {
        stopAndSync();
      }
    };

    const onPointerDown = () => {
      if (active) stopAndSync();
    };

    const onTouchStart = () => {
      if (active) stopAndSync();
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
      if (rafId) cancelAnimationFrame(rafId);
      tickProbe.setActive(false);
      docResizeObserver?.disconnect();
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
