"use client";

import React, { useEffect, useRef, useState } from "react";
import { featuredWorks } from "../../studio/studioData";

const FONT_HARVEY = "var(--font-harvey), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

interface CardPose {
  tx: number;
  tz: number;
  ry: number;
  scale: number;
  opacity: number;
  shadowOpacity: number;
  zIndex: number;
  visible: boolean;
}

function computeCardPose(
  d: number,
  stepX: number,
  reducedMotion: boolean,
): CardPose {
  const absD = Math.abs(d);
  const visible = absD < 2.35;

  if (reducedMotion) {
    const t = smoothstep01(absD);
    const opacity =
      absD <= 1 ? 1 - 0.42 * t : Math.max(0, 0.58 * (1 - (absD - 1) / 1.25));
    return {
      tx: d * stepX,
      tz: 0,
      ry: 0,
      scale: 1,
      opacity,
      shadowOpacity: 1 - smoothstep01(absD / 0.8),
      zIndex: Math.round(40 - Math.min(30, absD * 10)),
      visible,
    };
  }

  const sign = d < 0 ? -1 : 1;
  const t = smoothstep01(absD);

  // Dead-flat lock at center (d = 0); ±16deg convex receding arc at flanking slots (|d| = 1)
  const ryMag =
    absD <= 1
      ? 16 * (absD * (0.68 + 0.32 * absD * absD))
      : 16 + Math.min(8, (absD - 1) * 7);
  const ry = sign * ryMag;

  // Depth recession: 0px at center, -90px at flanking slots
  const tz = absD <= 1 ? -90 * t : -90 - Math.min(110, (absD - 1) * 85);

  // Monumental scale: 1.00 at center, 0.90 at flanking slots
  const scale =
    absD <= 1 ? 1 - 0.1 * t : Math.max(0.82, 0.9 - (absD - 1) * 0.06);

  // Focal opacity: 1.00 at center, exact 0.58 at flanking slots
  const opacity =
    absD <= 1 ? 1 - 0.42 * t : Math.max(0, 0.58 * (1 - (absD - 1) / 1.25));

  // GPU-composited focal elevation shadow (opacity-only, zero box-shadow repaint)
  const shadowOpacity = 1 - smoothstep01(absD / 0.8);

  // Slight horizontal arc tightening past flanking slots
  const tx =
    absD <= 1 ? d * stepX : sign * (stepX + (absD - 1) * stepX * 0.92);

  const zIndex = Math.round(40 - Math.min(30, absD * 10));

  return {
    tx,
    tz,
    ry,
    scale,
    opacity,
    shadowOpacity,
    zIndex,
    visible,
  };
}

export default function HorizontalP3DepthArc() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const shadowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const metricsRef = useRef({
    sectionTop: 0,
    maxStickyScroll: 1,
    cardW: 940,
    stepX: 932,
    isDesktop: true,
  });

  const activeIdxRef = useRef(0);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const stageEl = stageRef.current;
    if (!sectionEl || !stageEl) return;

    const count = featuredWorks.length;
    const maxSlot = Math.max(1, count - 1);

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isNearViewport = true;
    let rafId = 0;

    // Cache last committed state per card to minimize redundant style writes
    const lastZ = new Array<number>(count).fill(-1);
    const lastVis = new Array<boolean | null>(count).fill(null);

    const applyProgress = () => {
      rafId = 0;
      const m = metricsRef.current;
      if (!m.isDesktop) return;

      const scrolled = window.scrollY - m.sectionTop;
      const p = clamp(scrolled / m.maxStickyScroll, 0, 1);
      const u = p * maxSlot;

      const nearest = clamp(Math.round(u), 0, maxSlot);
      if (nearest !== activeIdxRef.current) {
        activeIdxRef.current = nearest;
        setActiveIndex(nearest);
      }

      for (let i = 0; i < count; i++) {
        const cardEl = cardRefs.current[i];
        if (!cardEl) continue;

        const d = i - u;
        const pose = computeCardPose(d, m.stepX, prefersReducedMotion);

        if (pose.visible !== lastVis[i]) {
          lastVis[i] = pose.visible;
          cardEl.style.visibility = pose.visible ? "visible" : "hidden";
          cardEl.style.pointerEvents = pose.visible ? "auto" : "none";
        }

        if (pose.zIndex !== lastZ[i]) {
          lastZ[i] = pose.zIndex;
          cardEl.style.zIndex = String(pose.zIndex);
        }

        if (!pose.visible) continue;

        cardEl.style.transform = `translate3d(${pose.tx.toFixed(2)}px, 0px, ${pose.tz.toFixed(2)}px) rotateY(${pose.ry.toFixed(3)}deg) scale(${pose.scale.toFixed(4)})`;
        cardEl.style.opacity = pose.opacity.toFixed(3);

        const shadowEl = shadowRefs.current[i];
        if (shadowEl) {
          shadowEl.style.opacity = pose.shadowOpacity.toFixed(3);
        }
      }
    };

    const measure = () => {
      const m = metricsRef.current;
      m.isDesktop = window.innerWidth >= 768;

      const vh = Math.max(1, window.innerHeight);
      const rect = sectionEl.getBoundingClientRect();
      m.sectionTop = rect.top + window.scrollY;
      m.maxStickyScroll = Math.max(1, sectionEl.offsetHeight - vh);

      const firstCard = cardRefs.current[0];
      if (firstCard && firstCard.offsetWidth > 0) {
        m.cardW = firstCard.offsetWidth;
        // Crisp ~64px gallery channel between centered plate and angled flank
        m.stepX = m.cardW * 0.992;
      }

      applyProgress();
    };

    const scheduleUpdate = () => {
      if (!isNearViewport || !metricsRef.current.isDesktop) return;
      if (!rafId) {
        rafId = requestAnimationFrame(applyProgress);
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      applyProgress();
    };

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(sectionEl);
    ro.observe(stageEl);

    const io = new IntersectionObserver(
      (entries) => {
        const intersecting = Boolean(entries[0]?.isIntersecting);
        const wasNear = isNearViewport;
        isNearViewport = intersecting;
        if (intersecting) {
          measure();
        } else if (wasNear) {
          applyProgress();
        }
      },
      { rootMargin: "240px 0px" },
    );
    io.observe(sectionEl);

    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", measure);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  const handleCardClick = (
    idx: number,
    e: React.MouseEvent<HTMLAnchorElement>,
  ) => {
    // Active centered plate opens project.href directly
    if (idx === activeIdxRef.current) return;

    // Allow Cmd/Ctrl/Shift/middle-click to open directly in a new tab
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }

    // Clicking an off-center flanking plate smoothly centers it on the arc
    e.preventDefault();
    const m = metricsRef.current;
    const maxSlot = Math.max(1, featuredWorks.length - 1);
    const targetScrollY = m.sectionTop + (idx / maxSlot) * m.maxStickyScroll;
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    window.scrollTo({
      top: targetScrollY,
      behavior: prefersReduced ? "auto" : "smooth",
    });
  };

  return (
    <section
      ref={sectionRef}
      aria-label="Projects"
      className="relative w-full bg-white text-[#111215] md:min-h-[440vh]"
      style={
        {
          // Exact min(66vw, 940px) at 1440×900; gracefully protects shorter viewports
          "--plate-w": "min(66vw, 940px, calc((100dvh - 235px) * 1.6))",
        } as React.CSSProperties
      }
    >
      {/* Desktop Sticky 3D Perspective Depth Arc Stage */}
      <div className="sticky top-0 hidden h-dvh w-full flex-col items-center justify-center overflow-hidden bg-white md:flex">
        {/* Top-left upright Harvey serif header — radical word minimalism */}
        <div className="pointer-events-none absolute left-10 top-[clamp(2rem,4.6vh,3rem)] z-40 lg:left-14">
          <h2
            className="text-[clamp(2.25rem,3.8vw,3.5rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
            style={{
              fontFamily: FONT_HARVEY,
              fontWeight: 400,
              fontStyle: "normal",
            }}
          >
            Projects
          </h2>
        </div>

        {/* Centered Gallery Stage + Active Caption Column */}
        <div className="flex w-full flex-col items-center justify-center pt-10">
          {/* 3D Perspective Runway Stage */}
          <div
            ref={stageRef}
            className="relative w-full select-none"
            style={{
              height: "calc(var(--plate-w) * 0.625)",
              perspective: "1800px",
              perspectiveOrigin: "50% 50%",
            }}
          >
            {featuredWorks.map((project, idx) => {
              const isActive = idx === activeIndex;
              const initialPose = computeCardPose(idx, 932, false);

              return (
                <a
                  key={project.name}
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  href={project.href}
                  target="_blank"
                  rel="noreferrer"
                  tabIndex={isActive ? 0 : -1}
                  aria-label={
                    isActive
                      ? `Visit ${project.name}`
                      : `Focus ${project.name}`
                  }
                  onClick={(e) => handleCardClick(idx, e)}
                  className="group absolute left-1/2 top-1/2 block aspect-[16/10] will-change-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[#111215]"
                  style={{
                    width: "var(--plate-w)",
                    marginLeft: "calc(var(--plate-w) * -0.5)",
                    marginTop: "calc(var(--plate-w) * -0.3125)",
                    backfaceVisibility: "hidden",
                    transform: `translate3d(${initialPose.tx.toFixed(2)}px, 0px, ${initialPose.tz.toFixed(2)}px) rotateY(${initialPose.ry.toFixed(3)}deg) scale(${initialPose.scale.toFixed(4)})`,
                    opacity: initialPose.opacity,
                    zIndex: initialPose.zIndex,
                    visibility: initialPose.visible ? "visible" : "hidden",
                    pointerEvents: initialPose.visible ? "auto" : "none",
                  }}
                >
                  {/* GPU-composited focal elevation shadow (opacity-only updates, zero repaint) */}
                  <div
                    ref={(el) => {
                      shadowRefs.current[idx] = el;
                    }}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[6px] shadow-[0_34px_76px_-22px_rgba(17,18,21,0.22),0_12px_28px_-12px_rgba(17,18,21,0.10)]"
                    style={{ opacity: initialPose.shadowOpacity }}
                  />

                  {/* Crisp Archival Gallery-Matted 16:10 Plate (100% Uncropped Print) */}
                  <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[6px] border border-[#111215]/[0.10] bg-[#F5F4F0] p-[clamp(18px,2.5vw,34px)] shadow-[0_10px_28px_-14px_rgba(17,18,21,0.08)] transition-[border-color] duration-500 group-hover:border-[#111215]/25">
                    <div className="relative w-full overflow-hidden rounded-[3px] shadow-[0_6px_22px_-10px_rgba(17,18,21,0.16)] ring-1 ring-[#111215]/[0.08]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={project.image}
                        alt={project.name}
                        draggable={false}
                        loading="eager"
                        decoding="async"
                        className="block h-auto w-full transition-transform duration-700 ease-out group-hover:scale-[1.015]"
                      />
                    </div>
                  </div>
                </a>
              );
            })}
          </div>

          {/* Single Centered Crossfading Project Title + Minimal Visit ↗ Hairline Link */}
          <div className="relative z-30 mt-7 grid w-full max-w-[940px] place-items-center px-6 lg:mt-8">
            {featuredWorks.map((project, idx) => {
              const isCurrent = idx === activeIndex;
              return (
                <div
                  key={project.name}
                  aria-hidden={!isCurrent}
                  className={`col-start-1 row-start-1 flex items-baseline justify-center gap-6 transition-[opacity,transform] duration-300 ease-out sm:gap-7 ${
                    isCurrent
                      ? "pointer-events-auto translate-y-0 opacity-100"
                      : "pointer-events-none translate-y-1.5 opacity-0"
                  }`}
                >
                  <h3
                    className="text-[clamp(1.5rem,2.1vw,2rem)] leading-[1.08] tracking-[-0.02em] text-[#111215]"
                    style={{
                      fontFamily: FONT_HARVEY,
                      fontWeight: 400,
                      fontStyle: "normal",
                    }}
                  >
                    {project.name}
                  </h3>

                  {project.href && (
                    <a
                      href={project.href}
                      target="_blank"
                      rel="noreferrer"
                      tabIndex={isCurrent ? 0 : -1}
                      className="group inline-flex items-center gap-1 border-b border-[#111215]/30 pb-[2px] text-[13.5px] font-normal tracking-[0.015em] text-[#111215]/75 transition-colors duration-200 hover:border-[#111215] hover:text-[#111215] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      <span>Visit</span>
                      <span
                        aria-hidden="true"
                        className="inline-block text-[13px] leading-none transition-transform duration-200 group-hover:translate-x-[2px] group-hover:-translate-y-[2px]"
                      >
                        ↗
                      </span>
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile Gallery Fallback (< 768px) */}
      <div className="flex min-h-dvh w-full flex-col justify-center bg-white px-5 py-14 md:hidden">
        <h2
          className="mb-8 text-[2.25rem] leading-[0.95] tracking-[-0.025em] text-[#111215]"
          style={{
            fontFamily: FONT_HARVEY,
            fontWeight: 400,
            fontStyle: "normal",
          }}
        >
          Projects
        </h2>

        <div className="flex snap-x snap-mandatory gap-5 overflow-x-auto pb-2">
          {featuredWorks.map((project) => (
            <div key={project.name} className="w-[86vw] shrink-0 snap-center">
              <a
                href={project.href}
                target="_blank"
                rel="noreferrer"
                className="flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[6px] border border-[#111215]/[0.10] bg-[#F5F4F0] p-3.5 shadow-[0_14px_34px_-14px_rgba(17,18,21,0.14)]"
              >
                <div className="w-full overflow-hidden rounded-[3px] ring-1 ring-[#111215]/[0.08]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={project.image}
                    alt={project.name}
                    draggable={false}
                    loading="lazy"
                    decoding="async"
                    className="block h-auto w-full"
                  />
                </div>
              </a>

              <div className="mt-4 flex items-baseline justify-center gap-5">
                <h3
                  className="text-[1.45rem] leading-[1.1] tracking-[-0.02em] text-[#111215]"
                  style={{
                    fontFamily: FONT_HARVEY,
                    fontWeight: 400,
                    fontStyle: "normal",
                  }}
                >
                  {project.name}
                </h3>
                {project.href && (
                  <a
                    href={project.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 border-b border-[#111215]/30 pb-[2px] text-[13px] text-[#111215]/75"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    <span>Visit</span>
                    <span aria-hidden="true" className="text-[12px] leading-none">
                      ↗
                    </span>
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
