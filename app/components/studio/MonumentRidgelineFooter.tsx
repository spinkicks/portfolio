"use client";

import React, { useEffect, useRef, useState } from "react";
import RidgelineDitherFooter from "./RidgelineDitherFooter";

/**
 * Scroll runway (in dvh) across which the 1:1 monument.tv polygonal mountain
 * mask wipes open over the pinned final frame of ConwestEditorialSection.
 */
export const MONUMENT_FOOTER_RUNWAY_DVH = 135;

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
 * minimal evergreen RidgelineDitherFooter.
 *
 * Overlaps the pinned tail of ConwestEditorialSection (`-mt-[235dvh] h-[235dvh]`)
 * so Conwest's final portrait frame stays rock-solid behind the rising mountain
 * mask across the entire 135dvh reveal runway with zero blank voids.
 */
export default function MonumentRidgelineFooter() {
  const spacerRef = useRef<HTMLDivElement | null>(null);
  const veilRef = useRef<HTMLDivElement | null>(null);
  const clipRef = useRef<HTMLDivElement | null>(null);
  const parallaxRef = useRef<HTMLDivElement | null>(null);

  const [revealActive, setRevealActive] = useState(false);

  useEffect(() => {
    const spacerEl = spacerRef.current;
    const veilEl = veilRef.current;
    const clipEl = clipRef.current;
    const parallaxEl = parallaxRef.current;
    if (!spacerEl || !veilEl || !clipEl || !parallaxEl) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    let vh = Math.max(window.innerHeight, 1);
    let tallFallback = vh < 640;

    let rafId = 0;
    let lastScrollY = Number.NaN;
    let activeFlag = false;

    const setActive = (next: boolean) => {
      if (next !== activeFlag) {
        activeFlag = next;
        setRevealActive(next);
      }
    };

    const syncReveal = (force = false) => {
      rafId = 0;

      const sy = window.scrollY;
      if (!force && sy === lastScrollY) return;
      lastScrollY = sy;

      vh = Math.max(window.innerHeight, 1);
      tallFallback = vh < 640;

      const rect = spacerEl.getBoundingClientRect();

      if (reducedMotion || tallFallback) {
        veilEl.style.visibility = "hidden";
        veilEl.style.opacity = "0";
        clipEl.style.visibility = "visible";
        clipEl.style.pointerEvents = "auto";
        clipEl.style.clipPath = "none";
        parallaxEl.style.transform = "none";
        setActive(rect.top < vh * 1.15 && rect.bottom > -vh * 0.15);
        return;
      }

      const runway = Math.max(rect.height - vh, 1);
      const m = clamp(-rect.top / runway, 0, 1);

      if (m <= 0.002) {
        veilEl.style.visibility = "hidden";
        veilEl.style.opacity = "0";
        clipEl.style.visibility = "hidden";
        clipEl.style.pointerEvents = "none";
        clipEl.style.clipPath = INITIAL_POLYGON;
        parallaxEl.style.transform = "translate3d(0, 5%, 0)";
        setActive(false);
        return;
      }

      clipEl.style.visibility = "visible";
      clipEl.style.pointerEvents = m > 0.55 ? "auto" : "none";

      if (m > 0.02) {
        setActive(true);
      }

      const docMaxScroll = Math.max(
        1,
        Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight
        ) - vh
      );

      if (m >= 0.995 || sy >= docMaxScroll - 2) {
        veilEl.style.visibility = "hidden";
        veilEl.style.opacity = "0";
        clipEl.style.clipPath = "none";
        parallaxEl.style.transform = "none";
        return;
      }

      // Monument-style dusk-dimming veil directly behind the clipped polygon so
      // the crisp #f3f8f5 mountain silhouette cuts cleanly over Conwest's bright
      // white surround while remaining calm and airy (max 0.24).
      const veilAlpha = 0.08 * quadInOut(m) + 0.16 * quartInOut(m);
      veilEl.style.visibility = "visible";
      veilEl.style.opacity = veilAlpha.toFixed(4);

      clipEl.style.clipPath = computeMonumentPolygon(m);

      const shiftPct = (1 - quartInOut(m)) * 5;
      parallaxEl.style.transform = `translate3d(0, ${shiftPct.toFixed(3)}%, 0)`;
    };

    const scheduleSync = (force = false) => {
      if (force) lastScrollY = Number.NaN;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => syncReveal(force));
    };

    const onScroll = () => scheduleSync(false);
    const onResize = () => scheduleSync(true);
    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      scheduleSync(true);
    };

    const ro = new ResizeObserver(() => scheduleSync(true));
    ro.observe(spacerEl);

    syncReveal(true);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("orientationchange", onResize, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <div
      ref={spacerRef}
      className="pointer-events-none relative z-30 -mt-[235dvh] h-[235dvh] w-full"
    >
      <div className="sticky top-0 h-dvh w-full overflow-hidden">
        {/* Outgoing Monument-style dusk-dimming veil behind the clipped mountain ridge */}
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

        {/* 1:1 monument.tv 6-vertex mountain-ridge polygonal reveal */}
        <div
          ref={clipRef}
          className="absolute inset-0 z-10 h-full w-full bg-[#f3f8f5] will-change-[clip-path]"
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
              height="100dvh"
              sceneMinHeight="400px"
              revealActive={revealActive}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
