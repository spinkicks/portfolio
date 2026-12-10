"use client";

import { useEffect } from "react";

/**
 * Global wheel damper that slows vertical wheel scrolling by 25% (0.75x)
 * with frame-rate-independent exponential smoothing and zero React re-renders.
 *
 * Yields immediately and resyncs whenever native scrollbar drags, keyboard
 * navigation, touch gestures, or programmatic scrollTo calls move window.scrollY,
 * and auto-sleeps at 0% CPU once settled.
 */
const WHEEL_SCALE = 0.75;
const DAMP_RATE = 12;
const SETTLE_EPSILON = 0.35;
const EXTERNAL_SCROLL_EPSILON = 0.5;
const LINE_HEIGHT_PX = 16;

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

function hasScrollableAncestor(target: EventTarget | null, deltaY: number): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      const canScrollUp = deltaY < 0 && node.scrollTop > 0;
      const canScrollDown =
        deltaY > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1;
      if (canScrollUp || canScrollDown) {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

export default function SmoothScrollDamper() {
  useEffect(() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;

    let rafId = 0;
    let active = false;
    let currentY = window.scrollY;
    let targetY = window.scrollY;
    let lastWrittenY = window.scrollY;
    let lastTime = 0;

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

    const getMaxScroll = () =>
      Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

    const stopAndSync = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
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
      rafId = 0;
      if (!active || reduceMotion) {
        stopAndSync();
        return;
      }

      // Immediately yield if scrollbar drag, keyboard, touch, or programmatic scrollTo moved the page
      if (Math.abs(window.scrollY - lastWrittenY) > EXTERNAL_SCROLL_EPSILON) {
        stopAndSync();
        return;
      }

      const dt =
        lastTime === 0
          ? 1 / 60
          : Math.min(Math.max((now - lastTime) * 0.001, 0.001), 0.05);
      lastTime = now;

      const maxScroll = getMaxScroll();
      if (targetY < 0) targetY = 0;
      else if (targetY > maxScroll) targetY = maxScroll;

      const alpha = 1 - Math.exp(-dt * DAMP_RATE);
      currentY += (targetY - currentY) * alpha;

      if (Math.abs(targetY - currentY) < SETTLE_EPSILON) {
        currentY = targetY;
        writeScrollY(currentY);
        active = false;
        lastTime = 0;
        return;
      }

      writeScrollY(currentY);
      rafId = requestAnimationFrame(tick);
    };

    const onWheel = (e: WheelEvent) => {
      if (reduceMotion) return;
      // Preserve pinch-to-zoom, browser zoom, and horizontal scrolling
      if (e.ctrlKey || e.metaKey) return;
      if (e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (hasScrollableAncestor(e.target, e.deltaY)) return;

      let deltaY = e.deltaY;
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        deltaY *= LINE_HEIGHT_PX;
      } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        deltaY *= window.innerHeight;
      }

      const maxScroll = getMaxScroll();
      if (maxScroll <= 0) return;

      e.preventDefault();

      // Resync if idle or if external scroll moved window.scrollY since our last write
      if (!active || Math.abs(window.scrollY - lastWrittenY) > EXTERNAL_SCROLL_EPSILON) {
        const y = window.scrollY;
        currentY = y;
        targetY = y;
        lastWrittenY = y;
      }

      targetY = Math.min(maxScroll, Math.max(0, targetY + deltaY * WHEEL_SCALE));

      if (Math.abs(targetY - currentY) < SETTLE_EPSILON) {
        return;
      }

      if (!active) {
        active = true;
        lastTime = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    const onScroll = () => {
      if (active && Math.abs(window.scrollY - lastWrittenY) > EXTERNAL_SCROLL_EPSILON) {
        stopAndSync();
      }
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

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (window.scrollTo === patchedScrollTo) {
        window.scrollTo = origScrollTo;
      }
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("touchstart", onTouchStart);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return null;
}
