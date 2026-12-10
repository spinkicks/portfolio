"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { featuredWorks } from "../../studio/studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const MAX_SKEW_DEG = 5.5;
const SKEW_GAIN = 0.0022;
const GLIDE_LAMBDA = 12.0;
const VEL_LAMBDA = 16.5;
const SPRING_STIFFNESS = 175;
const SPRING_DAMPING = 25.4;
const MAX_SCALE_TENSION = 0.026;
const MAX_IMAGE_LAG_PX = 8;
const MAX_IMAGE_BLEED_SCALE = 0.024;
const CAPTION_LAG_FACTOR = 1.6;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export default function HorizontalP2VelocitySkew() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const plateRefs = useRef<(HTMLDivElement | null)[]>([]);
  const imgLayerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const captionRefs = useRef<(HTMLDivElement | null)[]>([]);
  const whisperRefs = useRef<(HTMLParagraphElement | null)[]>([]);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const stageEl = stageRef.current;
    const trackEl = trackRef.current;
    if (!sectionEl || !stageEl || !trackEl) return;

    const metrics = {
      isDesktop: false,
      vw: 1,
      vh: 1,
      sectionTop: 0,
      maxStickyScroll: 1,
      maxDx: 0,
      cardCenters: [] as number[],
    };

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;

    let rafId = 0;
    let lastTime = 0;
    let lastClampedScroll = 0;
    let targetX = 0;
    let currentX = 0;
    let filteredVel = 0;
    let skewDeg = 0;
    let skewVelocity = 0;
    let hasInitialized = false;

    const getClampedScroll = () =>
      clamp(window.scrollY - metrics.sectionTop, 0, metrics.maxStickyScroll);

    const clearDynamicStyles = () => {
      trackEl.style.transform = "";
      for (let i = 0; i < featuredWorks.length; i++) {
        const plateEl = plateRefs.current[i];
        const imgLayerEl = imgLayerRefs.current[i];
        const captionEl = captionRefs.current[i];
        const whisperEl = whisperRefs.current[i];
        if (plateEl) plateEl.style.transform = "";
        if (imgLayerEl) imgLayerEl.style.transform = "";
        if (captionEl) captionEl.style.transform = "";
        if (whisperEl) {
          whisperEl.style.opacity = "1";
          whisperEl.style.transform = "";
        }
      }
    };

    const applyFrame = (x: number, skew: number) => {
      if (!metrics.isDesktop || metrics.maxDx <= 0) {
        clearDynamicStyles();
        return;
      }

      trackEl.style.transform =
        x <= 0.01 ? "" : `translate3d(${(-x).toFixed(2)}px, 0, 0)`;

      const absSkew = Math.abs(skew);
      const isFlat = absSkew < 0.005;
      const skewNorm = absSkew / MAX_SKEW_DEG;
      const scaleY = 1 - skewNorm * MAX_SCALE_TENSION;
      const plateTransform = isFlat
        ? ""
        : `skewX(${skew.toFixed(3)}deg) scaleY(${scaleY.toFixed(4)})`;

      const imgLagPx = isFlat ? 0 : (-skew / MAX_SKEW_DEG) * MAX_IMAGE_LAG_PX;
      const imgBleedScale = 1 + skewNorm * MAX_IMAGE_BLEED_SCALE;
      const imgTransform = isFlat
        ? ""
        : `translate3d(${imgLagPx.toFixed(2)}px, 0, 0) scale(${imgBleedScale.toFixed(4)})`;

      const captionLagPx = isFlat ? 0 : -skew * CAPTION_LAG_FACTOR;
      const captionTransform = isFlat
        ? ""
        : `translate3d(${captionLagPx.toFixed(2)}px, 0, 0)`;

      const viewportCenter = metrics.vw * 0.5;
      const focusInner = metrics.vw * 0.24;
      const focusOuter = metrics.vw * 0.56;
      const focusRange = Math.max(1, focusOuter - focusInner);

      for (let i = 0; i < featuredWorks.length; i++) {
        const plateEl = plateRefs.current[i];
        if (plateEl && plateEl.style.transform !== plateTransform) {
          plateEl.style.transform = plateTransform;
        }

        const imgLayerEl = imgLayerRefs.current[i];
        if (imgLayerEl && imgLayerEl.style.transform !== imgTransform) {
          imgLayerEl.style.transform = imgTransform;
        }

        const captionEl = captionRefs.current[i];
        if (captionEl && captionEl.style.transform !== captionTransform) {
          captionEl.style.transform = captionTransform;
        }

        const whisperEl = whisperRefs.current[i];
        if (whisperEl) {
          if (prefersReducedMotion) {
            whisperEl.style.opacity = "1";
            whisperEl.style.transform = "";
          } else {
            const cardCenter = (metrics.cardCenters[i] ?? 0) - x;
            const dist = Math.abs(cardCenter - viewportCenter);
            const t = clamp(1 - (dist - focusInner) / focusRange, 0, 1);
            const focus = t * t * (3 - 2 * t);
            whisperEl.style.opacity = focus.toFixed(3);
            const liftY = (1 - focus) * 6;
            whisperEl.style.transform =
              liftY < 0.05 ? "" : `translate3d(0, ${liftY.toFixed(2)}px, 0)`;
          }
        }
      }
    };

    const tick = (now: number) => {
      if (!metrics.isDesktop || metrics.maxDx <= 0) {
        rafId = 0;
        clearDynamicStyles();
        return;
      }

      const rawDt = (now - lastTime) / 1000;
      const dt = clamp(rawDt, 1 / 240, 0.033);
      lastTime = now;

      const clampedScroll = getClampedScroll();
      const deltaScroll = clampedScroll - lastClampedScroll;
      lastClampedScroll = clampedScroll;

      const progress = clampedScroll / metrics.maxStickyScroll;
      targetX = progress * metrics.maxDx;

      if (prefersReducedMotion) {
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyFrame(currentX, 0);
        rafId = 0;
        return;
      }

      // Exponential damped glide toward target horizontal offset
      const prevX = currentX;
      const glideAlpha = 1 - Math.exp(-GLIDE_LAMBDA * dt);
      currentX += (targetX - currentX) * glideAlpha;

      // Instantaneous scroll velocity (deltaScroll / dt) smoothed for 60/120Hz cadence
      const instantVel = clamp(deltaScroll / dt, -9000, 9000);
      const velAlpha = 1 - Math.exp(-VEL_LAMBDA * dt);
      filteredVel += (instantVel - filteredVel) * velAlpha;

      // Couple with physical track glide momentum so wheel notches & flicks lean seamlessly
      const trackVel = (currentX - prevX) / dt;
      const kineticVel =
        Math.abs(filteredVel) >= Math.abs(trackVel) ? filteredVel : trackVel;

      // Target skew: skewX(clamp(-5.5deg, -vel * k, 5.5deg))
      const targetSkew = clamp(
        -kineticVel * SKEW_GAIN,
        -MAX_SKEW_DEG,
        MAX_SKEW_DEG
      );

      // Silky near-critically damped spring integration
      const springAccel =
        SPRING_STIFFNESS * (targetSkew - skewDeg) -
        SPRING_DAMPING * skewVelocity;
      skewVelocity += springAccel * dt;
      skewDeg = clamp(skewDeg + skewVelocity * dt, -MAX_SKEW_DEG, MAX_SKEW_DEG);

      const settled =
        Math.abs(targetX - currentX) < 0.08 &&
        Math.abs(filteredVel) < 0.5 &&
        Math.abs(skewDeg) < 0.008 &&
        Math.abs(skewVelocity) < 0.02;

      if (settled) {
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyFrame(currentX, 0);
        rafId = 0;
        return;
      }

      applyFrame(currentX, skewDeg);
      rafId = requestAnimationFrame(tick);
    };

    const wakeLoop = () => {
      if (!metrics.isDesktop || metrics.maxDx <= 0) return;
      if (!rafId) {
        lastTime = performance.now() - 16.67;
        rafId = requestAnimationFrame(tick);
      }
    };

    const measure = () => {
      metrics.isDesktop = window.innerWidth >= 768;
      metrics.vw = Math.max(1, window.innerWidth);
      metrics.vh = Math.max(1, window.innerHeight);

      const sectionRect = sectionEl.getBoundingClientRect();
      metrics.sectionTop = sectionRect.top + window.scrollY;
      metrics.maxStickyScroll = Math.max(
        1,
        sectionEl.offsetHeight - metrics.vh
      );
      metrics.maxDx = Math.max(0, trackEl.scrollWidth - stageEl.clientWidth);
      metrics.cardCenters = cardRefs.current.map((card) =>
        card ? card.offsetLeft + card.offsetWidth * 0.5 : 0
      );

      const clampedScroll = getClampedScroll();
      lastClampedScroll = clampedScroll;
      targetX = (clampedScroll / metrics.maxStickyScroll) * metrics.maxDx;

      if (!hasInitialized || prefersReducedMotion || !metrics.isDesktop) {
        hasInitialized = true;
        currentX = targetX;
        filteredVel = 0;
        skewDeg = 0;
        skewVelocity = 0;
        applyFrame(currentX, 0);
      } else {
        currentX = clamp(currentX, 0, metrics.maxDx);
        applyFrame(currentX, skewDeg);
        if (Math.abs(targetX - currentX) >= 0.08 || Math.abs(skewDeg) >= 0.008) {
          wakeLoop();
        }
      }
    };

    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      measure();
    };

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(sectionEl);
    ro.observe(trackEl);

    window.addEventListener("scroll", wakeLoop, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("scroll", wakeLoop);
      window.removeEventListener("resize", measure);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label="Projects"
      className="relative min-h-dvh w-full bg-[#FDFCF9] text-[#141413] md:min-h-[420vh]"
    >
      <div
        ref={stageRef}
        className="sticky top-0 flex min-h-dvh w-full flex-col justify-center overflow-hidden bg-[#FDFCF9] py-20 md:h-dvh md:py-0"
      >
        {/* Barely-there sunlit gallery plaster wash */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            background:
              "radial-gradient(85% 65% at 15% 6%, rgba(255, 255, 255, 0.92) 0%, rgba(253, 252, 249, 0) 72%)",
          }}
        />

        {/* Radical minimal top-left gallery title */}
        <div className="pointer-events-none relative z-20 mb-10 px-[clamp(1.5rem,6.5vw,6.5rem)] md:absolute md:inset-x-0 md:top-[clamp(2.75rem,6.2vh,4rem)] md:mb-0">
          <h2
            className="text-[clamp(2rem,3.15vw,2.85rem)] leading-[0.95] tracking-[-0.025em] text-[#141413]"
            style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
          >
            Projects
          </h2>
        </div>

        {/* Horizontal Editorial Runway */}
        <div className="relative z-10 w-full overflow-x-auto snap-x snap-mandatory md:overflow-visible md:pt-[52px] md:snap-none">
          <div
            ref={trackRef}
            className="relative flex w-max items-center gap-[7vw] px-[clamp(1.5rem,6.5vw,6.5rem)] will-change-transform"
          >
            {featuredWorks.map((project, index) => {
              const isElevated = index % 2 === 0;
              return (
                <a
                  key={project.name}
                  ref={(el) => {
                    cardRefs.current[index] = el;
                  }}
                  href={project.href ?? "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`group block w-[84vw] shrink-0 snap-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[#141413] md:w-[min(62vw,880px,calc((100dvh-250px)*1.6))] ${
                    isElevated ? "md:-translate-y-[26px]" : "md:translate-y-[26px]"
                  }`}
                >
                  {/* Velocity-skewed architectural artwork plate */}
                  <div
                    ref={(el) => {
                      plateRefs.current[index] = el;
                    }}
                    className="relative aspect-[16/10] w-full overflow-hidden rounded-[3px] bg-[#F2EFE8] ring-1 ring-[#141413]/[0.09] shadow-[0_22px_50px_-26px_rgba(20,18,14,0.16),0_4px_14px_-4px_rgba(20,18,14,0.06)] transition-shadow duration-500 ease-out will-change-transform group-hover:ring-[#141413]/[0.18] group-hover:shadow-[0_32px_68px_-24px_rgba(20,18,14,0.22),0_8px_22px_-6px_rgba(20,18,14,0.09)]"
                  >
                    <div
                      ref={(el) => {
                        imgLayerRefs.current[index] = el;
                      }}
                      className="relative h-full w-full will-change-transform"
                    >
                      {project.image && (
                        <Image
                          src={project.image}
                          alt={project.name}
                          fill
                          quality={90}
                          loading="eager"
                          sizes="(max-width: 767px) 84vw, 880px"
                          draggable={false}
                          className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                          style={{
                            objectPosition: project.objectPosition ?? "center",
                          }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Minimal Editorial Caption: Crisp Upright Serif + Subtle Arrow + Understated Whisper */}
                  <div
                    ref={(el) => {
                      captionRefs.current[index] = el;
                    }}
                    className="mt-[18px] will-change-transform"
                  >
                    <div className="flex items-baseline gap-2.5">
                      <h3
                        className="text-[clamp(1.55rem,2.1vw,2rem)] leading-[1.06] tracking-[-0.02em] text-[#141413] transition-transform duration-300 ease-out group-hover:translate-x-0.5"
                        style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
                      >
                        {project.name}
                      </h3>
                      <span
                        aria-hidden="true"
                        className="inline-block text-[16px] leading-none text-[#141413]/45 transition-all duration-300 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#141413]"
                      >
                        ↗
                      </span>
                    </div>
                    <p
                      ref={(el) => {
                        whisperRefs.current[index] = el;
                      }}
                      className="mt-1.5 truncate text-[13.5px] leading-snug tracking-[0.005em] text-[#5E5C55] will-change-[transform,opacity]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {project.line}
                    </p>
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
