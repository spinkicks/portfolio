"use client";

import React, { useEffect, useRef, useState } from "react";
import RidgelineDitherFooter from "./RidgelineDitherFooter";
import { loopProbe } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";

/**
 * Scroll runway (in dvh) across which the 1:1 monument.tv polygonal mountain
 * mask wipes open across the bottom half of ConwestEditorialSection.
 */
export const MONUMENT_FOOTER_RUNWAY_DVH = 85;
const TOTAL_SPACER_DVH = 100 + MONUMENT_FOOTER_RUNWAY_DVH;
const MAX_VEIL_ALPHA = 0.18;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function quadInOut(u: number): number {
  return u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
}

function quartInOut(u: number): number {
  const inv = 1 - u;
  return u < 0.5 ? 8 * u * u * u * u : 1 - 8 * inv * inv * inv * inv;
}

function seg(T: number, delay: number, dur: number): number {
  const u = (T - delay) / dur;
  return u <= 0 ? 0 : u >= 1 ? 1 : u;
}

/**
 * Exact 1:1 monument.tv `.about` 6-vertex mountain-ridge polygonal mask.
 * As normalized progress `m` runs from 0 -> 1 (`T = m * 2.0`), the sharp
 * right-of-center mountain apex `(x3, y3)` rises first, followed by the right
 * flank `y4`, the left knee `(x2, y2)`, and finally the far-left edge `y1`
 * sweeping upward to flatten into the full viewport.
 */
export function computeMonumentPolygon(m: number): string {
  const T = clamp(m, 0, 1) * 2.0;
  const y1 = 100 * (1 - quartInOut(seg(T, 0.9, 1.1)));
  const x2 = 27.7 + (10.0 - 27.7) * quadInOut(seg(T, 0.0, 2.0));
  const y2 = 100 * (1 - quartInOut(seg(T, 0.65, 1.35)));
  const x3 = 92.7 + (75.0 - 92.7) * quartInOut(seg(T, 0.0, 2.0));
  const y3 = 100 * (1 - quadInOut(seg(T, 0.0, 2.0)));
  const y4 = 100 * (1 - quadInOut(seg(T, 0.25, 1.75)));
  return `polygon(0% ${y1.toFixed(3)}%, ${x2.toFixed(3)}% ${y2.toFixed(3)}%, ${x3.toFixed(3)}% ${y3.toFixed(3)}%, 100% ${y4.toFixed(3)}%, 100% 100%, 0% 100%)`;
}

const INITIAL_POLYGON =
  "polygon(0% 100%, 27.7% 100%, 92.7% 100%, 100% 100%, 100% 100%, 0% 100%)";

/**
 * Monument-style polygonal mountain-ridge sticky reveal wrapper around the
 * minimal evergreen RidgelineDitherFooter, anchored to the bottom half of the
 * viewport (`50dvh`, `min-h-[360px] max-h-[520px]`).
 *
 * Overlaps the pinned tail of ConwestEditorialSection (`-185dvh` / `185dvh`)
 * so Conwest's 3 portraits stay rock-solid behind the rising mountain mask
 * across the entire 85dvh reveal runway with 0px drift and zero blank voids,
 * leaving the upper half of Conwest's portraits calmly framed above the
 * settled half-screen footer.
 */
export default function MonumentRidgelineFooter() {
  const spacerRef = useRef<HTMLDivElement | null>(null);
  const stickyRef = useRef<HTMLDivElement | null>(null);
  const veilRef = useRef<HTMLDivElement | null>(null);
  const clipRef = useRef<HTMLDivElement | null>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);

  const [revealActive, setRevealActive] = useState(false);

  useEffect(() => {
    const spacerEl = spacerRef.current;
    const stickyEl = stickyRef.current;
    const veilEl = veilRef.current;
    const clipEl = clipRef.current;
    const parallaxEl = parallaxRef.current;
    if (!spacerEl || !stickyEl || !veilEl || !clipEl || !parallaxEl) return;
    // `?without=footer-ridgeline` (P0-05): no wipe effect; `revealActive` stays false.
    if (!layerEnabled("footer-ridgeline")) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    let reducedMotion = motionQuery.matches;
    let lastVw = window.innerWidth || 0;

    const metrics = {
      vh: Math.max(window.innerHeight, 1),
      tallFallback: Math.max(window.innerHeight, 1) < 400,
      spacerTop: 0,
      spacerHeight: 1,
      stageH: Math.max(window.innerHeight, 1),
      runway: 1,
      docMaxScroll: 1,
    };

    let isNearViewport = false;
    let rafId = 0;
    let forceNextFrame = false;
    let lastScrollY = Number.NaN;
    // Scroll offset for the wipe frame: refreshed by the scroll listener, by forced schedules and
    // by `measureMetrics()` (all outside the rAF), so the frame never reads `window.scrollY`.
    let latestScrollY = window.scrollY;
    let lastM = -1;
    let activeFlag = false;

    const setActive = (next: boolean) => {
      if (next !== activeFlag) {
        activeFlag = next;
        setRevealActive(next);
      }
    };

    const measureMetrics = (spacerRect?: DOMRectReadOnly) => {
      const sy = window.scrollY;
      latestScrollY = sy;
      const rawVw = window.innerWidth || 0;
      const rawVh = Math.max(window.innerHeight, 1);
      const vh =
        !coarsePointer ||
        rawVw !== lastVw ||
        Math.abs(rawVh - metrics.vh) >= 150
          ? rawVh
          : metrics.vh;
      lastVw = rawVw;
      const rect = spacerRect ?? spacerEl.getBoundingClientRect();
      const stageH =
        spacerRect && metrics.stageH > 1
          ? metrics.stageH
          : Math.max(stickyEl.getBoundingClientRect().height, 1);

      metrics.vh = vh;
      metrics.tallFallback = vh < 400;
      metrics.spacerTop = rect.top + sy;
      metrics.spacerHeight = Math.max(rect.height, 1);
      metrics.stageH = stageH;
      metrics.runway = Math.max(metrics.spacerHeight - stageH, 1);
      metrics.docMaxScroll = Math.max(
        1,
        Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight
        ) - rawVh
      );
      return rect;
    };

    const syncReveal = (force = false) => {
      rafId = 0;

      const sy = latestScrollY;
      if (!force && sy === lastScrollY) return;
      lastScrollY = sy;

      const { vh, tallFallback, spacerTop, spacerHeight, runway, docMaxScroll } =
        metrics;
      const top = spacerTop - sy;
      const bottom = top + spacerHeight;
      const m = clamp(-top / runway, 0, 1);

      if (reducedMotion || tallFallback) {
        const veilAlpha = MAX_VEIL_ALPHA * m;
        veilEl.style.visibility = veilAlpha > 0.002 ? "visible" : "hidden";
        veilEl.style.opacity = veilAlpha.toFixed(4);
        clipEl.style.visibility = "visible";
        clipEl.style.pointerEvents = "auto";
        clipEl.style.clipPath = "none";
        parallaxEl.style.transform = "none";
        setActive(top < vh * 1.15 && bottom > -vh * 0.15);
        lastM = m;
        return;
      }

      if (m <= 0.002) {
        if (!force && lastM === 0 && !activeFlag) return;
        veilEl.style.visibility = "hidden";
        veilEl.style.opacity = "0";
        clipEl.style.visibility = "hidden";
        clipEl.style.pointerEvents = "none";
        clipEl.style.clipPath = INITIAL_POLYGON;
        parallaxEl.style.transform = "translate3d(0, 5%, 0)";
        setActive(false);
        lastM = 0;
        return;
      }

      if (m >= 0.995 || sy >= docMaxScroll - 2) {
        if (!force && lastM === 1 && activeFlag) return;
        // Keep the subtle 0.18 veil calmly settled over the upper half of
        // Conwest's 3 portraits so there is zero flash at full settle.
        clipEl.style.visibility = "visible";
        veilEl.style.visibility = "visible";
        veilEl.style.opacity = MAX_VEIL_ALPHA.toFixed(2);
        clipEl.style.pointerEvents = "auto";
        clipEl.style.clipPath = "none";
        parallaxEl.style.transform = "none";
        setActive(true);
        lastM = 1;
        return;
      }

      clipEl.style.visibility = "visible";
      clipEl.style.pointerEvents = m > 0.45 ? "auto" : "none";

      if (m > 0.02) {
        setActive(true);
      }

      // Soft outgoing dim veil (max 0.18) behind the clipped half-screen sheet
      // so the #f3f8f5 mountain silhouette cuts cleanly over Conwest's portraits.
      const veilAlpha = 0.06 * quadInOut(m) + 0.12 * quartInOut(m);
      veilEl.style.visibility = "visible";
      veilEl.style.opacity = veilAlpha.toFixed(4);

      clipEl.style.clipPath = computeMonumentPolygon(m);

      const shiftPct = (1 - quartInOut(m)) * 5;
      parallaxEl.style.transform = `translate3d(0, ${shiftPct.toFixed(3)}%, 0)`;
      lastM = m;
    };

    const wipeProbe = loopProbe({ id: "footer-ridgeline:wipe", layer: "footer-ridgeline" });
    const scheduleSync = (force = false) => {
      if (force) {
        forceNextFrame = true;
        lastScrollY = Number.NaN;
        latestScrollY = window.scrollY;
      }
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        const t0 = wipeProbe.begin();
        const prevScrollY = lastScrollY;
        const shouldForce = forceNextFrame;
        forceNextFrame = false;
        syncReveal(shouldForce);
        wipeProbe.setActive(false);
        // drew: forced, or a new scroll position was applied (syncReveal writes only then).
        wipeProbe.end(t0, shouldForce || !Object.is(prevScrollY, lastScrollY));
      });
      wipeProbe.setActive(true);
    };

    const onScroll = () => {
      const sy = window.scrollY;
      latestScrollY = sy;
      // Fast offscreen gate: 0 RAFs & 0 DOM reads across Zones A-F when hidden
      if (
        !isNearViewport &&
        sy + metrics.stageH < metrics.spacerTop - 300 &&
        lastM === 0 &&
        !activeFlag
      ) {
        return;
      }

      // Pure cached-metric early return when clamped at 0 or fully settled at 1
      if (!reducedMotion && !metrics.tallFallback) {
        const nextM = clamp((sy - metrics.spacerTop) / metrics.runway, 0, 1);
        if (nextM <= 0.002 && lastM === 0 && !activeFlag) {
          return;
        }
        if (
          (nextM >= 0.995 || sy >= metrics.docMaxScroll - 2) &&
          lastM === 1 &&
          activeFlag
        ) {
          return;
        }
      }

      scheduleSync(false);
    };

    const onResize = () => {
      measureMetrics();
      if (
        isNearViewport ||
        lastM !== 0 ||
        activeFlag ||
        reducedMotion ||
        metrics.tallFallback
      ) {
        scheduleSync(true);
      }
    };

    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      measureMetrics();
      scheduleSync(true);
    };

    const initialRect = measureMetrics();
    isNearViewport =
      initialRect.top <= metrics.vh + 350 && initialRect.bottom >= -350;
    syncReveal(true);

    const ro = new ResizeObserver(() => {
      measureMetrics();
      if (
        isNearViewport ||
        lastM !== 0 ||
        activeFlag ||
        reducedMotion ||
        metrics.tallFallback
      ) {
        scheduleSync(true);
      }
    });
    ro.observe(spacerEl);
    ro.observe(stickyEl);
    ro.observe(document.body);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          const wasNear = isNearViewport;
          isNearViewport = entry.isIntersecting;
          measureMetrics(entry.boundingClientRect);
          if (isNearViewport || wasNear || lastM !== 0 || activeFlag) {
            scheduleSync(true);
          }
        },
        { rootMargin: "350px 0px", threshold: 0 }
      );
      io.observe(spacerEl);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("orientationchange", onResize, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      io?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <div
      ref={spacerRef}
      data-zone="footer"
      className="pointer-events-none relative z-30 w-full"
      style={{
        marginTop: `-${TOTAL_SPACER_DVH}lvh`,
        height: `${TOTAL_SPACER_DVH}lvh`,
      }}
    >
      <div
        ref={stickyRef}
        className="sticky top-0 h-lvh w-full overflow-hidden"
      >
        {/* Soft outgoing dim veil (max 0.18) over Conwest's upper-half portraits */}
        <div
          ref={veilRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 will-change-[opacity]"
          style={{
            backgroundColor: "rgb(14, 24, 19)",
            opacity: 0,
            visibility: "hidden",
          }}
        />

        {/* 1:1 monument.tv 6-vertex mountain-ridge polygonal reveal anchored to bottom half */}
        <div
          ref={clipRef}
          className="absolute inset-x-0 bottom-0 z-10 h-[50lvh] min-h-[360px] max-h-[520px] w-full border-t border-[#14211a]/10 bg-[#f3f8f5] will-change-[clip-path]"
          style={{
            clipPath: INITIAL_POLYGON,
            visibility: "hidden",
            pointerEvents: "none",
          }}
        >
          {/* Subtle Monument-style upward parallax settle during wipe */}
          <div
            ref={parallaxRef}
            className="h-full w-full will-change-transform"
            style={{
              transform: "translate3d(0, 5%, 0)",
            }}
          >
            <RidgelineDitherFooter
              preset="evergreen"
              height="100%"
              maxWidth="100%"
              sceneMinHeight="240px"
              revealActive={revealActive}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
