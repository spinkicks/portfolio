"use client";

import React, { useCallback, useEffect, useRef } from "react";
import FukibokashiCanvas, {
  type FukibokashiCompositorHandle,
} from "./FukibokashiBackdropCanvas";
import { identity } from "../../studioData";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Matches sxlvx.de's exact scroll-progress easing:
 * gentle acceleration out of the bottom anchor, sweeping bloom through mid-scroll,
 * and smooth full-viewport settle at scroll = 100%.
 */
function revealEase(p: number): number {
  const c = clamp(p, 0, 1);
  // Subtle deadzone (first ~4% of final viewport) then smooth cubic bloom
  const u = clamp((c - 0.04) / 0.96, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/**
 * Living Fukibokashi Cloud Canyon Footer with exact sxlvx.de sticky radial-ellipse
 * circle-open reveal (`clip-path: ellipse(rx ry at 50% 95%)`, rx / ry = 1.06):
 * - Hidden (`visibility: hidden`) and completely paused (0 RAF ticks, 0% GPU)
 *   whenever `rawP <= 0.002` or the tab is backgrounded.
 * - Continuously alive at full display refresh rate whenever visible: drifting
 *   woodblock clouds, opposing horizontal *suyari-gasumi* wind ribbons, pulsing
 *   vermilion spire beacon, swaying pampas reeds, and swallows gliding forward in
 *   BOTH opposing directions along their exact beak headings.
 * - Ultra-clean minimal bar anchored at the bottom edge so 92%+ of the woodblock
 *   canyon breathes completely unobstructed.
 */
export default function SxlvxRevealFooter() {
  const footerRef = useRef<HTMLElement | null>(null);
  const chromeRef = useRef<HTMLDivElement | null>(null);
  const compositorRef = useRef<FukibokashiCompositorHandle | null>(null);
  const repaintFnRef = useRef<(() => void) | null>(null);

  const handleReadyForPaint = useCallback(() => {
    repaintFnRef.current?.();
  }, []);

  useEffect(() => {
    const footerEl = footerRef.current;
    const chromeEl = chromeRef.current;
    if (!footerEl || !chromeEl) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let maxScroll = 1;
    let vh = 900;
    let vw = 1440;
    let tallFallback = false;

    let scrollRafId = 0;
    let animRafId = 0;
    let lastScrollY = Number.NaN;
    let isVisible = false;

    let targetReveal = 0;
    let currentReveal = 0;
    let targetPx = 0;
    let targetPy = 0;
    let currentPx = 0;
    let currentPy = 0;

    let elapsedSec = 0;
    let lastFrameMs = 0;

    const paintNow = () => {
      compositorRef.current?.render({
        scroll: currentReveal,
        pointerX: currentPx,
        pointerY: currentPy,
        elapsed: elapsedSec,
        reducedMotion,
      });
    };

    const stopAnimLoop = () => {
      if (animRafId) {
        window.cancelAnimationFrame(animRafId);
        animRafId = 0;
      }
      lastFrameMs = 0;
    };

    const tickAnim = (now: number) => {
      animRafId = 0;
      if (!isVisible || document.hidden) {
        lastFrameMs = 0;
        return;
      }

      const dt = lastFrameMs
        ? Math.min(0.05, (now - lastFrameMs) * 0.001)
        : 1 / 60;
      lastFrameMs = now;

      if (!reducedMotion) {
        elapsedSec += dt;
      }

      const revealAlpha = 1 - Math.exp(-dt * 14.0);
      const pointerAlpha = 1 - Math.exp(-dt * 7.5);
      currentReveal += (targetReveal - currentReveal) * revealAlpha;
      currentPx += (targetPx - currentPx) * pointerAlpha;
      currentPy += (targetPy - currentPy) * pointerAlpha;

      paintNow();

      if (!reducedMotion) {
        animRafId = window.requestAnimationFrame(tickAnim);
      }
    };

    const startAnimLoop = () => {
      if (!isVisible || document.hidden) return;
      if (reducedMotion) {
        currentReveal = targetReveal;
        currentPx = 0;
        currentPy = 0;
        paintNow();
        return;
      }
      if (!animRafId) {
        lastFrameMs = 0;
        animRafId = window.requestAnimationFrame(tickAnim);
      }
    };

    const measure = () => {
      vw = Math.max(window.innerWidth, 1);
      vh = Math.max(window.innerHeight, 1);
      const docH = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight
      );
      maxScroll = Math.max(1, docH - vh);
      tallFallback = vh < 640;
      lastScrollY = Number.NaN;
      compositorRef.current?.resize(vw, vh);
    };

    const syncReveal = (force = false) => {
      scrollRafId = 0;

      if (reducedMotion || tallFallback) {
        footerEl.style.visibility = "visible";
        footerEl.style.pointerEvents = "auto";
        footerEl.style.clipPath = "none";
        chromeEl.style.transform = "translate3d(0, 0, 0)";
        chromeEl.style.opacity = "1";
        targetReveal = 1;
        currentReveal = 1;
        if (!isVisible) {
          isVisible = true;
          startAnimLoop();
        } else {
          paintNow();
        }
        return;
      }

      const sy = window.scrollY;
      if (!force && sy === lastScrollY) return;
      lastScrollY = sy;

      const revealStart = maxScroll - vh;
      const rawP = clamp((sy - revealStart) / Math.max(vh, 1), 0, 1);

      if (rawP <= 0.002) {
        footerEl.style.visibility = "hidden";
        footerEl.style.pointerEvents = "none";
        footerEl.style.clipPath = "circle(0px at 50% 95%)";
        chromeEl.style.transform = "translate3d(0, 4vh, 0)";
        chromeEl.style.opacity = "0";
        targetReveal = 0;
        if (isVisible) {
          isVisible = false;
          stopAnimLoop();
        }
        return;
      }

      footerEl.style.visibility = "visible";
      footerEl.style.pointerEvents = rawP > 0.55 ? "auto" : "none";

      const e = rawP >= 0.996 ? 1 : revealEase(rawP);
      targetReveal = e;

      if (rawP >= 0.996) {
        footerEl.style.clipPath = "none";
        chromeEl.style.transform = "translate3d(0, 0, 0)";
        chromeEl.style.opacity = "1";
      } else {
        // Max radius required from anchor (50%, 95%) to clear both upper corners cleanly
        const maxRy = Math.hypot(vw * 0.5, vh * 0.96) * 1.06;
        const ry = Math.max(0.2, maxRy * e);
        const rx = ry * 1.06;

        footerEl.style.clipPath = `ellipse(${rx.toFixed(1)}px ${ry.toFixed(1)}px at 50% 95%)`;
        const liftVh = (1 - e) * 4;
        const opacity = clamp((e - 0.15) / 0.85, 0, 1);
        chromeEl.style.transform = `translate3d(0, ${liftVh.toFixed(3)}vh, 0)`;
        chromeEl.style.opacity = opacity.toFixed(4);
      }

      if (!isVisible) {
        isVisible = true;
        currentReveal = e;
        paintNow();
        startAnimLoop();
      }
    };

    const scheduleScrollSync = () => {
      if (!scrollRafId) {
        scrollRafId = window.requestAnimationFrame(() => syncReveal(false));
      }
    };

    const onResize = () => {
      measure();
      syncReveal(true);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isVisible || reducedMotion || vw <= 0 || vh <= 0) return;
      targetPx = clamp((e.clientX / vw - 0.5) * 2, -1, 1);
      targetPy = clamp((e.clientY / vh - 0.5) * 2, -1, 1);
    };

    const onPointerLeave = () => {
      targetPx = 0;
      targetPy = 0;
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopAnimLoop();
      } else if (isVisible) {
        startAnimLoop();
      }
    };

    repaintFnRef.current = () => {
      if (isVisible) {
        paintNow();
      }
    };

    measure();
    syncReveal(true);

    const ro = new ResizeObserver(() => {
      measure();
      syncReveal(true);
    });
    ro.observe(document.documentElement);
    ro.observe(footerEl);

    window.addEventListener("scroll", scheduleScrollSync, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    footerEl.addEventListener("pointermove", onPointerMove, { passive: true });
    footerEl.addEventListener("pointerleave", onPointerLeave, { passive: true });

    return () => {
      repaintFnRef.current = null;
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      stopAnimLoop();
      ro.disconnect();
      window.removeEventListener("scroll", scheduleScrollSync);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      footerEl.removeEventListener("pointermove", onPointerMove);
      footerEl.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer
      ref={footerRef}
      aria-label="Fukibokashi Cloud Canyon footer"
      className="sticky bottom-0 z-30 h-dvh w-full overflow-hidden bg-[#0F233C] text-[#F6F1E0] selection:bg-[#F6F1E0] selection:text-[#0D1E32]"
      style={{
        clipPath: "circle(0px at 50% 95%)",
        visibility: "hidden",
        pointerEvents: "none",
      }}
    >
      {/* Full-bleed living WebGL2 Fukibokashi Cloud Canyon */}
      <div className="absolute inset-0 z-0">
        <FukibokashiCanvas
          ref={compositorRef}
          onReadyForPaint={handleReadyForPaint}
        />
      </div>

      {/* Whisper-clean bottom-edge editorial bar (92%+ of woodblock sky completely unobstructed) */}
      <div
        ref={chromeRef}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-8 pb-7 pt-16 will-change-[transform,opacity] sm:px-14 sm:pb-8"
        style={{
          background:
            "linear-gradient(to top, rgba(9, 22, 38, 0.78) 0%, rgba(9, 22, 38, 0.42) 52%, rgba(9, 22, 38, 0) 100%)",
          transform: "translate3d(0, 4vh, 0)",
          opacity: 0,
        }}
      >
        <div
          className="pointer-events-auto mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-x-6 gap-y-2.5 text-[13.5px] tracking-[0.01em] text-[#F6F1E0]/92"
          style={{ fontFamily: "var(--font-geist-sans), system-ui, sans-serif" }}
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <a
              href={`mailto:${identity.email}`}
              className="border-b border-transparent pb-px font-medium text-[#FAF6E8]/90 transition-colors hover:border-[#FAF6E8]/70 hover:text-white"
            >
              {identity.email}
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <nav
              aria-label="External profiles"
              className="flex flex-wrap items-center gap-x-5 gap-y-1"
            >
              {identity.links.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#F6F1E0]/82 transition-colors hover:text-white"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <span
              aria-hidden="true"
              className="hidden h-3 w-px bg-[#F6F1E0]/25 sm:inline-block"
            />

            <button
              type="button"
              onClick={scrollToTop}
              className="inline-flex cursor-pointer items-center gap-1.5 text-[#F6F1E0]/82 transition-colors hover:text-white"
            >
              <span>Back to top</span>
              <span aria-hidden="true">↑</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
