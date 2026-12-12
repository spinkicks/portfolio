"use client";

import Image from "next/image";
import React, { useEffect, useRef } from "react";
import { loopProbe } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";
import { registerWarmup } from "./core/warmup";
import { getClientGpuTier } from "./gpuTier";

/** Warm-up order: the three film stills are decoded when the section is 800 px away, at about y 7600. */
const EDITORIAL_IMAGES_WARMUP_ORDER = 50;

const HEADLINE_WORDS = [
  "Real",
  "Code.",
  "Real",
  "Craft.",
  "Real",
  "Impact.",
] as const;

const EDITORIAL_CARDS = [
  {
    src: "/editorial/mepose1-film.jpg",
    alt: "David Ordonez photographed in monochrome under an overhead spotlight with rising smoke",
    objectPosition: "object-[50%_46%]",
    // Pure vertical upward window parallax (% of card height), zero zoom in/out.
    // 22.0% travel; zero-gap bound |y| <= 50*(1.28 - 1) = 14.0% holds across [0, 1].
    parallaxStartY: 13.5,
    parallaxEndY: -8.5,
    parallaxScale: 1.28,
    parallaxTailStart: 0.36,
  },
  {
    src: "/editorial/mepose2-film.jpg",
    alt: "David Ordonez seated in warm tungsten light holding a cut-crystal glass",
    objectPosition: "object-[50%_42%]",
    // Pure vertical 17.0% upward travel; preserves face, hair & crystal glass cleanly.
    parallaxStartY: 13.5,
    parallaxEndY: -3.5,
    parallaxScale: 1.28,
    parallaxTailStart: 0.42,
  },
  {
    src: "/editorial/mepose3-film.jpg",
    alt: "David Ordonez sitting on a snow-dusted park bench in a black wool overcoat",
    objectPosition: "object-[50%_40%]",
    // Pure vertical 25.0% upward travel; |y| <= 15.0% holds cleanly above 50svh footer.
    parallaxStartY: 14.2,
    parallaxEndY: -10.8,
    parallaxScale: 1.3,
    parallaxTailStart: 0.48,
  },
] as const;

const MOBILE_CARD_POS = [
  "absolute top-[5lvh] left-[4.5vw] z-[2] w-[min(65vw,272px)]",
  "absolute top-[22lvh] right-[4.5vw] z-[3] w-[min(65vw,272px)]",
  "absolute top-[39lvh] inset-x-0 mx-auto z-[4] w-[min(65vw,272px)]",
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smootherstep(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

export default function ConwestEditorialSection({
  tailHoldVh = 0,
}: {
  tailHoldVh?: number;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const headlineRef = useRef<HTMLHeadingElement | null>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const imgParallaxRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Warm-up: fetch and decode the three film stills (1.6 MP each, about 120 to 160 ms
  // of image decode apiece) ahead of the scroll, instead of while the section
  // approaches the viewport. `decode()` on the page's own <img> puts the decoded
  // image where the compositor will look for it when it paints the card.
  useEffect(() => {
    const rowEl = rowRef.current;
    if (!rowEl || !layerEnabled("editorial")) return;
    // Software tier: a decode kept at full size rasterizes downscaled stills with slightly
    // different resampling than the lazily decoded ones, so it is left as it was.
    if (getClientGpuTier() === "software") return;
    return registerWarmup(
      "editorial-images",
      async (ctx) => {
        const imgs = Array.from(rowEl.querySelectorAll("img"));
        for (const img of imgs) {
          await ctx.checkpoint();
          if (img.loading === "lazy") img.loading = "eager";
          ctx.handoff();
          try {
            await img.decode();
          } catch {
            // A failed decode only means the browser decodes it later, as before.
          }
        }
      },
      EDITORIAL_IMAGES_WARMUP_ORDER
    );
  }, []);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const rowEl = rowRef.current;
    if (!sectionEl || !rowEl) return;
    // `?without=editorial` (P0-05): no scroll render; the DOM keeps its height.
    if (!layerEnabled("editorial")) return;

    const metrics = {
      sectionTop: 0,
      sectionH: 1,
      vw: Math.max(window.innerWidth, 1),
      vh: Math.max(window.innerHeight, 1),
    };
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    let lastVw = window.innerWidth || 0;
    // Scroll offset for the frame render: refreshed by the scroll listener and by forced
    // schedules (both outside the rAF), so the frame itself never reads `window.scrollY`.
    let latestScrollY = window.scrollY;

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isNearViewport = false;
    let rafId: number | null = null;
    let forceNextFrame = false;
    let lastG = Number.NaN;

    const updateMetricsFromRect = (rect: DOMRectReadOnly): boolean => {
      const nextTop = rect.top + window.scrollY;
      const nextH = Math.max(rect.height, 1);
      const rawVw = Math.max(window.innerWidth || 0, 1);
      const rawVh = Math.max(window.innerHeight, 1);
      const nextVh =
        !coarsePointer ||
        rawVw !== lastVw ||
        Math.abs(rawVh - metrics.vh) >= 150
          ? rawVh
          : metrics.vh;
      lastVw = rawVw;
      const changed =
        Math.abs(nextTop - metrics.sectionTop) > 0.5 ||
        Math.abs(nextH - metrics.sectionH) > 0.5 ||
        Math.abs(rawVw - metrics.vw) > 0.5 ||
        nextVh !== metrics.vh;
      metrics.sectionTop = nextTop;
      metrics.sectionH = nextH;
      metrics.vw = rawVw;
      metrics.vh = nextVh;
      return changed;
    };

    const measureMetrics = () => {
      const rect = sectionEl.getBoundingClientRect();
      updateMetricsFromRect(rect);
      lastG = Number.NaN;
      return rect;
    };

    const computeProgress = (scrollY: number): number => {
      const { sectionTop, sectionH, vh } = metrics;
      const scrolledPastTop = scrollY - sectionTop;

      // Start smoothly right as the section enters the viewport (zero blank white top wait)
      const entryLead = vh * 0.45;
      const tailHoldPx = vh * (tailHoldVh / 100);
      const maxStickyScroll = Math.max(sectionH - vh - tailHoldPx, 1);
      const contentEnd = Math.max(
        1,
        maxStickyScroll - Math.min(vh * 0.25, maxStickyScroll * 0.1)
      );
      return clamp(
        (scrolledPastTop + entryLead) / (contentEnd + entryLead),
        0,
        1
      );
    };

    const applyReducedMotionState = () => {
      const headlineEl = headlineRef.current;
      const isMobile = metrics.vw < 640;

      if (headlineEl) {
        headlineEl.style.opacity = "0";
      }
      for (let i = 0; i < HEADLINE_WORDS.length; i++) {
        const wordEl = wordRefs.current[i];
        if (wordEl) {
          wordEl.style.opacity = "0";
          wordEl.style.transform = "translate3d(0, 0px, 0)";
        }
      }
      rowEl.style.transform = isMobile ? "" : "translate3d(-50%, -50%, 0)";
      for (let dn = 0; dn < EDITORIAL_CARDS.length; dn++) {
        const cardEl = cardRefs.current[dn];
        if (cardEl) {
          cardEl.style.opacity = "1";
          cardEl.style.transform = "translate3d(0, 0px, 0) scale(1)";
        }
        const parallaxEl = imgParallaxRefs.current[dn];
        if (parallaxEl) {
          parallaxEl.style.transform = "translate3d(0, 0, 0)";
        }
      }
    };

    const renderFrame = (force = false) => {
      rafId = null;

      if (prefersReducedMotion) {
        applyReducedMotionState();
        lastG = 1;
        return;
      }

      const G = computeProgress(latestScrollY);
      if (!force && G === lastG) return;
      lastG = G;

      const { vh, vw } = metrics;
      const isMobile = vw < 640;

      // Background editorial headline: 6 staggered words + unified fade-out
      const z = 0.045;
      const k = 0.14;
      let maxWordOpacity = 0;
      for (let i = 0; i < HEADLINE_WORDS.length; i++) {
        const wordEl = wordRefs.current[i];
        const pn = smootherstep(clamp((G - i * z) / k, 0, 1));
        if (pn > maxWordOpacity) maxWordOpacity = pn;
        if (wordEl) {
          wordEl.style.opacity = pn.toFixed(4);
          wordEl.style.transform = `translate3d(0, ${lerp(34, 0, pn).toFixed(2)}px, 0)`;
        }
      }

      const fadeStart = isMobile ? 0.5 : 0.84;
      const fadeSpan = isMobile ? 0.16 : 0.1;
      const N = smootherstep(clamp((G - fadeStart) / fadeSpan, 0, 1));
      const headlineEl = headlineRef.current;
      if (headlineEl) {
        headlineEl.style.opacity = (maxWordOpacity * (1 - N)).toFixed(4);
      }

      // Per-card staggered rise, opacity, scale-in, and within-frame window parallax
      for (let dn = 0; dn < EDITORIAL_CARDS.length; dn++) {
        const card = EDITORIAL_CARDS[dn];
        const cardEl = cardRefs.current[dn];
        const riseStart = isMobile ? 0.14 + dn * 0.15 : 0.16 + dn * 0.08;
        const riseDur = isMobile ? 0.44 : 0.56;
        const pn = easeInOutSine(clamp((G - riseStart) / riseDur, 0, 1));
        if (cardEl) {
          const startY = vh * (1.02 + dn * 0.075);
          const cardY = lerp(startY, 0, pn);
          const cardOpacity = smootherstep(clamp(pn * 1.12, 0, 1));
          const cardScale = lerp(0.982, 1, pn);

          cardEl.style.opacity = cardOpacity.toFixed(4);
          cardEl.style.transform = `translate3d(0, ${cardY.toFixed(2)}px, 0) scale(${cardScale.toFixed(5)})`;
        }

        const parallaxEl = imgParallaxRefs.current[dn];
        if (parallaxEl) {
          // Pure vertical upward window parallax (constant scale, zero zoom):
          // 75% of the upward slide happens late so it glides noticeably as cards settle.
          const tailStart = isMobile ? 0.28 + dn * 0.1 : card.parallaxTailStart;
          const tailP = easeInOutSine(
            clamp((G - tailStart) / (1 - tailStart), 0, 1)
          );
          const parallaxP = pn * 0.25 + tailP * 0.75;
          const innerY = lerp(
            card.parallaxStartY,
            card.parallaxEndY,
            parallaxP
          );
          parallaxEl.style.transform = `translate3d(0, ${innerY.toFixed(3)}%, 0) scale(${card.parallaxScale})`;
        }
      }

      // Subtle whole-row vertical settle (no post-lock empty lift screen)
      const S = easeInOutSine(clamp((G - 0.18) / 0.65, 0, 1));
      const rowY = (G * 2 - 1) * -14 * (1 - S);
      rowEl.style.transform = isMobile
        ? `translate3d(0, ${(rowY * 0.5).toFixed(2)}px, 0)`
        : `translate3d(-50%, calc(-50% + ${rowY.toFixed(2)}px), 0)`;
    };

    const renderProbe = loopProbe({ id: "editorial:scroll", layer: "editorial" });
    const scheduleRender = (force = false) => {
      if (force) {
        forceNextFrame = true;
        lastG = Number.NaN;
        latestScrollY = window.scrollY;
      }
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        const t0 = renderProbe.begin();
        const prevG = lastG;
        const shouldForce = forceNextFrame;
        forceNextFrame = false;
        renderFrame(shouldForce);
        renderProbe.setActive(false);
        // drew: forced, or the progress value changed (renderFrame writes only then).
        renderProbe.end(t0, shouldForce || !Object.is(prevG, lastG));
      });
      renderProbe.setActive(true);
    };

    const onScroll = () => {
      if (!isNearViewport || prefersReducedMotion) return;
      // Early-return with 0 RAFs & 0 DOM writes when settled at G===0 or G===1 (Zone G footer)
      latestScrollY = window.scrollY;
      const nextG = computeProgress(latestScrollY);
      if (nextG === lastG) return;
      scheduleRender(false);
    };

    const onResize = () => {
      measureMetrics();
      if (isNearViewport || prefersReducedMotion) {
        scheduleRender(true);
      }
    };

    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      measureMetrics();
      scheduleRender(true);
    };

    const resizeObserver = new ResizeObserver(() => {
      measureMetrics();
      if (isNearViewport || prefersReducedMotion) {
        scheduleRender(true);
      }
    });
    resizeObserver.observe(sectionEl);
    resizeObserver.observe(rowEl);
    resizeObserver.observe(document.body);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const wasNear = isNearViewport;
        isNearViewport = entry.isIntersecting;
        const changed = updateMetricsFromRect(entry.boundingClientRect);
        if (isNearViewport) {
          const nextG = computeProgress(window.scrollY);
          if (changed || nextG !== lastG) {
            scheduleRender(true);
          }
        } else if (wasNear) {
          // Commit the final clamped boundary frame only if progress has not already settled
          const nextG = computeProgress(window.scrollY);
          if (changed || nextG !== lastG) {
            scheduleRender(true);
          }
        }
      },
      { rootMargin: "200px 0px" }
    );
    intersectionObserver.observe(sectionEl);

    const initialRect = measureMetrics();
    isNearViewport =
      initialRect.top <= metrics.vh + 200 && initialRect.bottom >= -200;
    renderFrame(true);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("orientationchange", onResize, { passive: true });
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
    };
  }, [tailHoldVh]);

  return (
    <section
      ref={sectionRef}
      data-zone="editorial"
      aria-label="Editorial photography and engineering ethos"
      className="pointer-events-auto relative min-h-[calc(380lvh+var(--conwest-tail,0px))] w-full overflow-x-clip bg-white text-[#1D1D1D] md:min-h-[calc(460lvh+var(--conwest-tail,0px))]"
      style={
        tailHoldVh > 0
          ? ({ "--conwest-tail": `${tailHoldVh}lvh` } as React.CSSProperties)
          : undefined
      }
    >
      <div
        data-perf-null="editorial"
        className="sticky top-0 grid h-lvh w-full place-items-center overflow-hidden bg-white [isolation:isolate]"
      >
        {/* Background Editorial Headline (z-1) */}
        <h2
          ref={headlineRef}
          className="pointer-events-none absolute top-1/2 left-1/2 z-[1] flex w-[min(calc(100vw-40px),12em)] flex-wrap justify-center gap-x-[0.2em] gap-y-[0.04em] text-center text-[clamp(2.35rem,10.5vw,9.2rem)] font-medium text-[#1D1D1D] will-change-[opacity] sm:w-[min(calc(100vw-48px),12em)] sm:text-[clamp(3.2rem,7.6vw,9.2rem)]"
          style={{
            fontFamily: "var(--font-geist-sans), system-ui, sans-serif",
            fontWeight: 500,
            lineHeight: 0.94,
            letterSpacing: "-0.035em",
            transform: "translate3d(-50%, -50%, 0)",
            opacity: 0,
          }}
        >
          {HEADLINE_WORDS.map((word, index) => (
            <span
              key={`${word}-${index}`}
              ref={(el) => {
                wordRefs.current[index] = el;
              }}
              className="inline-block will-change-[transform,opacity]"
              style={{
                opacity: 0,
                transform: "translate3d(0, 34px, 0)",
              }}
            >
              {word}
            </span>
          ))}
        </h2>

        {/* 3-Card Staggered Cascade (mobile) / 3-Card Media Row (sm+, z-2) */}
        <div
          ref={rowRef}
          className="absolute inset-0 z-[2] will-change-transform sm:inset-auto sm:top-[50svh] sm:left-1/2 sm:grid sm:w-[min(calc(100vw-clamp(36px,4vw,76px)),1560px)] sm:grid-cols-3 sm:gap-[clamp(12px,1.2vw,18px)]"
        >
          {EDITORIAL_CARDS.map((card, dn) => (
            <figure
              key={card.src}
              ref={(el) => {
                cardRefs.current[dn] = el;
              }}
              className={`${MOBILE_CARD_POS[dn]} m-0 aspect-[2/3] overflow-hidden rounded-[9px] bg-[#E5E3DC] shadow-[0_18px_42px_rgba(0,0,0,0.16)] will-change-[transform,opacity] sm:relative sm:inset-auto sm:top-auto sm:left-auto sm:right-auto sm:z-auto sm:mx-0 sm:w-auto sm:rounded-[8px] sm:shadow-none`}
              style={{
                opacity: 0,
                transform: "translate3d(0, 100vh, 0) scale(0.982)",
              }}
            >
              <div
                ref={(el) => {
                  imgParallaxRefs.current[dn] = el;
                }}
                data-conwest-parallax={dn}
                className="pointer-events-none absolute inset-0 will-change-transform"
                style={{
                  transform: `translate3d(0, ${card.parallaxStartY}%, 0) scale(${card.parallaxScale})`,
                }}
              >
                <Image
                  src={card.src}
                  alt={card.alt}
                  fill
                  quality={90}
                  sizes="(max-width: 639px) 70vw, (max-width: 1640px) 38vw, 600px"
                  className={`h-full w-full object-cover ${card.objectPosition}`}
                  draggable={false}
                />
              </div>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
