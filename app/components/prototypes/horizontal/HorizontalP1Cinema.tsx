"use client";

import React, { useEffect, useRef } from "react";
import { featuredWorks } from "../../studio/studioData";

const FONT_HEADING =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_TITLE =
  "var(--font-cormorant), var(--font-harvey), Georgia, serif";

/** Maximum opposing inner-image shift (% of frame width) safely inside scale(1.09) 4.5% bleed */
const MAX_PARALLAX_SHIFT_PCT = 4.1;
const INNER_IMAGE_SCALE = 1.09;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

interface RunwayMetrics {
  isDesktop: boolean;
  vw: number;
  vh: number;
  sectionTop: number;
  maxStickyScroll: number;
  maxDx: number;
  plateCenters: number[];
}

export default function HorizontalP1Cinema() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const parallaxRefs = useRef<(HTMLDivElement | null)[]>([]);

  const metricsRef = useRef<RunwayMetrics>({
    isDesktop: true,
    vw: 1440,
    vh: 900,
    sectionTop: 0,
    maxStickyScroll: 1,
    maxDx: 0,
    plateCenters: [],
  });

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const viewportEl = viewportRef.current;
    const trackEl = trackRef.current;
    if (!sectionEl || !viewportEl || !trackEl) return;

    const metrics = metricsRef.current;
    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isNearViewport = true;
    let rafId = 0;

    const applyFrame = () => {
      rafId = 0;

      if (!metrics.isDesktop) {
        trackEl.style.transform = "";
        for (let i = 0; i < featuredWorks.length; i++) {
          const cardEl = cardRefs.current[i];
          if (cardEl) {
            cardEl.style.opacity = "";
            cardEl.style.transform = "";
          }
          const parallaxEl = parallaxRefs.current[i];
          if (parallaxEl) {
            parallaxEl.style.transform = "";
          }
        }
        return;
      }

      const scrolled = window.scrollY - metrics.sectionTop;
      const progress = clamp(scrolled / metrics.maxStickyScroll, 0, 1);
      const dx = progress * metrics.maxDx;

      trackEl.style.transform =
        dx <= 0.01
          ? "translate3d(0, 0, 0)"
          : `translate3d(${(-dx).toFixed(2)}px, 0, 0)`;

      if (prefersReducedMotion) {
        for (let i = 0; i < featuredWorks.length; i++) {
          const cardEl = cardRefs.current[i];
          if (cardEl) {
            cardEl.style.opacity = "1";
            cardEl.style.transform = "scale(1)";
          }
          const parallaxEl = parallaxRefs.current[i];
          if (parallaxEl) {
            parallaxEl.style.transform = "translate3d(0, 0, 0) scale(1)";
          }
        }
        return;
      }

      const halfVw = metrics.vw * 0.5;
      const invVw = 1 / metrics.vw;
      const parallaxSpan = metrics.vw * 0.85;

      for (let i = 0; i < featuredWorks.length; i++) {
        const liveCenter = (metrics.plateCenters[i] ?? 0) - dx;
        const signedOffset = liveCenter - halfVw;

        // Subtle focus curve: centered active plate stays crisp at 1.00; off-center plates soften to 0.78
        const distNorm = Math.abs(signedOffset) * invVw;
        const u = clamp((distNorm - 0.14) / 0.64, 0, 1);
        const ease = u * u * (3 - 2 * u);
        const opacity = 1 - 0.22 * ease;
        const frameScale = 1 - 0.02 * ease;

        const cardEl = cardRefs.current[i];
        if (cardEl) {
          cardEl.style.opacity = opacity.toFixed(3);
          cardEl.style.transform =
            frameScale >= 0.9995
              ? "scale(1)"
              : `scale(${frameScale.toFixed(4)})`;
        }

        // Opposing inner-image parallax: plate glides left while inner image counter-drifts right
        const parallaxNorm = clamp(signedOffset / parallaxSpan, -1, 1);
        const txPct = -parallaxNorm * MAX_PARALLAX_SHIFT_PCT;

        const parallaxEl = parallaxRefs.current[i];
        if (parallaxEl) {
          parallaxEl.style.transform = `translate3d(${txPct.toFixed(
            3
          )}%, 0, 0) scale(${INNER_IMAGE_SCALE})`;
        }
      }
    };

    const measure = () => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      metrics.isDesktop = vw >= 768;
      metrics.vw = vw;
      metrics.vh = vh;

      const sectionRect = sectionEl.getBoundingClientRect();
      metrics.sectionTop = sectionRect.top + window.scrollY;
      metrics.maxStickyScroll = Math.max(1, sectionEl.offsetHeight - vh);
      metrics.maxDx = Math.max(0, trackEl.scrollWidth - viewportEl.clientWidth);

      const centers: number[] = [];
      for (let i = 0; i < featuredWorks.length; i++) {
        const cardEl = cardRefs.current[i];
        centers.push(
          cardEl ? cardEl.offsetLeft + cardEl.offsetWidth * 0.5 : 0
        );
      }
      metrics.plateCenters = centers;

      applyFrame();
    };

    const scheduleFrame = () => {
      if (!isNearViewport) return;
      if (!rafId) {
        rafId = requestAnimationFrame(applyFrame);
      }
    };

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      applyFrame();
    };

    measure();

    // Eagerly decode all 4 gallery frames into GPU textures so fast horizontal scrubs never show blank frames
    const imgs = sectionEl.querySelectorAll("img");
    imgs.forEach((img) => {
      if (typeof img.decode === "function") {
        img.decode().catch(() => {});
      }
    });

    const ro = new ResizeObserver(measure);
    ro.observe(sectionEl);
    ro.observe(viewportEl);
    ro.observe(trackEl);

    const io = new IntersectionObserver(
      (entries) => {
        const intersecting = Boolean(entries[0]?.isIntersecting);
        const wasNear = isNearViewport;
        isNearViewport = intersecting;
        if (intersecting) {
          measure();
        } else if (wasNear) {
          applyFrame();
        }
      },
      { rootMargin: "240px 0px" }
    );
    io.observe(sectionEl);

    window.addEventListener("scroll", scheduleFrame, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("scroll", scheduleFrame);
      window.removeEventListener("resize", measure);
      reducedMotionQuery.removeEventListener(
        "change",
        handleReducedMotionChange
      );
    };
  }, []);

  const handleCardFocus = (
    index: number,
    event: React.FocusEvent<HTMLAnchorElement>
  ) => {
    const m = metricsRef.current;
    if (!m.isDesktop || m.maxDx <= 0) return;
    if (!event.currentTarget.matches(":focus-visible")) return;

    const plateCenter = m.plateCenters[index];
    if (plateCenter === undefined) return;
    const dxTarget = clamp(plateCenter - m.vw * 0.5, 0, m.maxDx);
    const targetScrollY =
      m.sectionTop + (dxTarget / m.maxDx) * m.maxStickyScroll;
    window.scrollTo({ top: targetScrollY, behavior: "smooth" });
  };

  return (
    <section
      ref={sectionRef}
      aria-label="Projects"
      className="relative w-full bg-[#F8F7F4] text-[#111215] md:min-h-[420vh]"
    >
      <div
        ref={viewportRef}
        className="flex min-h-dvh w-full flex-col justify-center py-20 md:sticky md:top-0 md:h-dvh md:overflow-hidden md:pt-10 md:pb-5"
      >
        {/* Whisper-clean upright serif heading aligned flush with opening cinema plate */}
        <div className="mb-5 w-full px-[clamp(1.5rem,6vw,6rem)] md:mb-6">
          <h2
            className="text-[clamp(1.95rem,2.7vw,2.65rem)] leading-none tracking-[-0.022em] text-[#111215]"
            style={{ fontFamily: FONT_HEADING, fontWeight: 400 }}
          >
            Projects
          </h2>
        </div>

        {/* Horizontal cinema runway: native touch snap on mobile, sticky GPU scroll on desktop */}
        <div className="w-full overflow-x-auto snap-x snap-mandatory md:overflow-visible md:snap-none">
          <div
            ref={trackRef}
            className="relative flex w-max items-start gap-6 px-[clamp(1.5rem,6vw,6rem)] will-change-transform md:gap-[clamp(2.25rem,4vw,4rem)]"
          >
            {featuredWorks.map((project, idx) => (
              <a
                key={project.name}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                href={project.href}
                target="_blank"
                rel="noreferrer"
                onFocus={(e) => handleCardFocus(idx, e)}
                className="group block w-[86vw] shrink-0 snap-center origin-center will-change-[transform,opacity] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[#111215] md:w-[min(74vw,1080px)]"
                style={{
                  opacity: idx === 0 ? 1 : 0.78,
                }}
              >
                {/* Monumental architectural frame with opposing inner-image parallax */}
                <div className="relative h-[54vw] min-h-[240px] max-h-[420px] w-full overflow-hidden rounded-[4px] border border-black/10 bg-[#EFEDE8] shadow-[0_1px_2px_rgba(17,18,21,0.04),0_22px_58px_-18px_rgba(17,18,21,0.12)] transition-[border-color,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:border-black/22 group-hover:shadow-[0_2px_6px_rgba(17,18,21,0.05),0_30px_76px_-16px_rgba(17,18,21,0.17)] md:h-[min(70vh,620px)] md:max-h-none">
                  <div
                    ref={(el) => {
                      parallaxRefs.current[idx] = el;
                    }}
                    className="h-full w-full origin-top will-change-transform"
                    style={{
                      transform: `translate3d(0%, 0, 0) scale(${INNER_IMAGE_SCALE})`,
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={project.image}
                      alt={project.name}
                      draggable={false}
                      loading="eager"
                      decoding="sync"
                      className="h-full w-full origin-top object-cover object-top transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.018]"
                    />
                  </div>
                </div>

                {/* Radical minimalism: upright serif project name + minimal hairline arrow only */}
                <div className="mt-4 flex items-center justify-between gap-6 md:mt-[18px]">
                  <h3
                    className="text-[clamp(1.55rem,2.15vw,2.15rem)] leading-[1.06] tracking-[-0.018em] text-[#111215] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[3px]"
                    style={{ fontFamily: FONT_TITLE, fontWeight: 500 }}
                  >
                    {project.name}
                  </h3>

                  <span
                    aria-hidden="true"
                    className="inline-flex shrink-0 items-center justify-center text-[#111215]/60 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[3px] group-hover:-translate-y-[3px] group-hover:text-[#111215]"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 20 20"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-[19px] w-[19px] md:h-[21px] md:w-[21px]"
                    >
                      <path
                        d="M5.5 14.5L14.5 5.5M7.25 5.5H14.5V12.75"
                        stroke="currentColor"
                        strokeWidth="1.25"
                        strokeLinecap="square"
                        strokeLinejoin="miter"
                      />
                    </svg>
                  </span>
                </div>
              </a>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
