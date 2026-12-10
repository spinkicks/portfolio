"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  protoExperiences,
  type ProtoExperience,
} from "../../studio/studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const CURTAIN_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const CURTAIN_MS = 320;
const CURTAIN_TRANSITION = `transform ${CURTAIN_MS}ms ${CURTAIN_EASE}`;
const MARQUEE_COPIES_PER_HALF = [0, 1, 2] as const;

type Edge = "top" | "bottom";

function distMetric(x: number, y: number, x2: number, y2: number): number {
  const xDiff = x - x2;
  const yDiff = y - y2;
  return xDiff * xDiff + yDiff * yDiff;
}

function findClosestEdge(
  mouseX: number,
  mouseY: number,
  width: number,
  height: number,
): Edge {
  const topEdgeDist = distMetric(mouseX, mouseY, width / 2, 0);
  const bottomEdgeDist = distMetric(mouseX, mouseY, width / 2, height);
  return topEdgeDist < bottomEdgeDist ? "top" : "bottom";
}

function getMarqueeDurationSec(exp: ProtoExperience): number {
  const chars = exp.company.length + exp.role.length + exp.line.length;
  return Math.round(Math.max(38, Math.min(54, chars * 0.43)));
}

const FLOWING_MENU_CSS = `
@keyframes p1-ink-marquee {
  0% {
    transform: translate3d(0, 0, 0);
  }
  100% {
    transform: translate3d(-50%, 0, 0);
  }
}

.p1-ink-marquee-track {
  display: flex;
  width: max-content;
  align-items: center;
  animation-name: p1-ink-marquee;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  animation-play-state: paused;
}

.p1-ink-marquee-track[data-running="true"] {
  will-change: transform;
  animation-play-state: running;
}

@media (prefers-reduced-motion: reduce) {
  .p1-ink-marquee-track {
    animation: none !important;
  }
}
`;

function MarqueeHalf({ experience }: { experience: ProtoExperience }) {
  const hasHref = Boolean(experience.href);

  return (
    <div className="flex shrink-0 items-center">
      {MARQUEE_COPIES_PER_HALF.map((copyIdx) => (
        <span
          key={copyIdx}
          className="inline-flex shrink-0 items-center whitespace-nowrap pl-14"
        >
          <span
            className="text-[26px] leading-none tracking-[-0.015em] text-[#F6F4EE] md:text-[32px]"
            style={{
              fontFamily: FONT_SERIF,
              fontWeight: 500,
              fontStyle: "normal",
            }}
          >
            {experience.company}
          </span>

          <span
            aria-hidden="true"
            className="mx-5 inline-block h-[4px] w-[4px] shrink-0 rounded-full bg-[#D8C3A0]/85"
          />

          <span
            className="text-[13px] leading-none tracking-[0.01em] text-[#DDD0BA] md:text-[14px]"
            style={{ fontFamily: FONT_SANS }}
          >
            {experience.role}
          </span>

          <span
            aria-hidden="true"
            className="mx-5 inline-block h-[4px] w-[4px] shrink-0 rounded-full bg-[#D8C3A0]/85"
          />

          <span
            className="text-[14.5px] leading-none tracking-[-0.005em] text-[#F6F4EE]/92 md:text-[16px]"
            style={{ fontFamily: FONT_SANS }}
          >
            {experience.line}
          </span>

          {hasHref && (
            <span
              aria-hidden="true"
              className="ml-3 text-[13px] leading-none text-[#D8C3A0]"
            >
              ↗
            </span>
          )}

          <span
            aria-hidden="true"
            className="ml-14 inline-block h-[5px] w-[5px] shrink-0 rounded-full bg-[#DE5438]"
          />
        </span>
      ))}
    </div>
  );
}

interface ExperienceRibbonRowProps {
  experience: ProtoExperience;
  reducedMotionRef: React.RefObject<boolean>;
}

function ExperienceRibbonRow({
  experience,
  reducedMotionRef,
}: ExperienceRibbonRowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const curtainRef = useRef<HTMLDivElement | null>(null);
  const curtainInnerRef = useRef<HTMLDivElement | null>(null);
  const parkedEdgeRef = useRef<Edge>("top");
  const isActiveRef = useRef(false);
  const pauseTimerRef = useRef<number | null>(null);

  const [isMarqueeRunning, setIsMarqueeRunning] = useState(false);

  const hasHref = Boolean(experience.href);
  const marqueeDurationSec = getMarqueeDurationSec(experience);

  useEffect(() => {
    return () => {
      if (pauseTimerRef.current !== null) {
        window.clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }
    };
  }, []);

  const clearPauseTimer = () => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  };

  const openFromEdge = (edge: Edge) => {
    const curtain = curtainRef.current;
    const inner = curtainInnerRef.current;
    if (!curtain || !inner || isActiveRef.current) return;

    clearPauseTimer();
    isActiveRef.current = true;
    setIsMarqueeRunning(true);

    if (reducedMotionRef.current) {
      curtain.style.transition = "none";
      inner.style.transition = "none";
      curtain.style.transform = "translate3d(0, 0%, 0)";
      inner.style.transform = "translate3d(0, 0%, 0)";
      parkedEdgeRef.current = edge;
      return;
    }

    const fromY = edge === "top" ? -101 : 101;

    // Position curtain synchronously on the entering edge before sweeping in
    if (parkedEdgeRef.current !== edge) {
      curtain.style.transition = "none";
      inner.style.transition = "none";
      curtain.style.transform = `translate3d(0, ${fromY}%, 0)`;
      inner.style.transform = `translate3d(0, ${-fromY}%, 0)`;
      // Synchronous reflow commits the starting edge before the sweep transition
      void curtain.offsetHeight;
    }

    parkedEdgeRef.current = edge;
    curtain.style.transition = CURTAIN_TRANSITION;
    inner.style.transition = CURTAIN_TRANSITION;
    curtain.style.transform = "translate3d(0, 0%, 0)";
    inner.style.transform = "translate3d(0, 0%, 0)";
  };

  const closeToEdge = (edge: Edge) => {
    const curtain = curtainRef.current;
    const inner = curtainInnerRef.current;
    if (!curtain || !inner) return;

    clearPauseTimer();
    isActiveRef.current = false;
    parkedEdgeRef.current = edge;

    const toY = edge === "top" ? -101 : 101;

    if (reducedMotionRef.current) {
      curtain.style.transition = "none";
      inner.style.transition = "none";
      curtain.style.transform = `translate3d(0, ${toY}%, 0)`;
      inner.style.transform = `translate3d(0, ${-toY}%, 0)`;
      setIsMarqueeRunning(false);
      return;
    }

    curtain.style.transition = CURTAIN_TRANSITION;
    inner.style.transition = CURTAIN_TRANSITION;
    curtain.style.transform = `translate3d(0, ${toY}%, 0)`;
    inner.style.transform = `translate3d(0, ${-toY}%, 0)`;

    // Pause CSS marquee right after the curtain exits so idle CPU is 0%
    pauseTimerRef.current = window.setTimeout(() => {
      pauseTimerRef.current = null;
      if (!isActiveRef.current) {
        setIsMarqueeRunning(false);
      }
    }, CURTAIN_MS + 24);
  };

  const computeEdge = (clientX: number, clientY: number): Edge => {
    const el = rowRef.current;
    if (!el) return "top";
    const rect = el.getBoundingClientRect();
    return findClosestEdge(
      clientX - rect.left,
      clientY - rect.top,
      rect.width,
      rect.height,
    );
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch") return;
    openFromEdge(computeEdge(e.clientX, e.clientY));
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch") return;
    closeToEdge(computeEdge(e.clientX, e.clientY));
  };

  const handlePointerCancel = () => {
    if (isActiveRef.current) {
      closeToEdge("bottom");
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLElement>) => {
    if (!isActiveRef.current && e.currentTarget.matches(":focus-visible")) {
      openFromEdge("top");
    }
  };

  const handleBlur = () => {
    if (isActiveRef.current) {
      closeToEdge("bottom");
    }
  };

  const rowInner = (
    <div
      ref={rowRef}
      className="relative h-[84px] w-full overflow-hidden md:h-[88px]"
    >
      {/* Resting gallery row: minimal upright serif Company + understated Role · Period */}
      <div className="mx-auto flex h-full w-full max-w-[1380px] flex-col justify-center gap-1.5 px-6 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-10 md:px-12">
        <span
          className="truncate text-[28px] leading-[1.04] tracking-[-0.02em] text-[#111215] md:text-[36px]"
          style={{
            fontFamily: FONT_SERIF,
            fontWeight: 500,
            fontStyle: "normal",
          }}
        >
          {experience.company}
        </span>

        <span className="sr-only"> — {experience.line}</span>

        <div className="flex shrink-0 items-center gap-2.5 text-left sm:text-right">
          <span
            className="text-[12.5px] leading-none tracking-[-0.005em] text-black/48 sm:text-[13px]"
            style={{ fontFamily: FONT_SANS }}
          >
            <span>{experience.role}</span>
            <span aria-hidden="true" className="mx-2 text-black/26">
              ·
            </span>
            <span className="tabular-nums">{experience.period}</span>
          </span>

          {hasHref ? (
            <span
              aria-hidden="true"
              className="inline-flex w-4 shrink-0 items-center justify-end text-[12.5px] leading-none text-black/40"
            >
              ↗
            </span>
          ) : (
            <span
              aria-hidden="true"
              className="hidden w-4 shrink-0 sm:inline-block"
            />
          )}
        </div>
      </div>

      {/* Directional obsidian ink curtain with counter-translated masked marquee */}
      <div
        ref={curtainRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 overflow-hidden bg-[#111318] text-[#F6F4EE]"
        style={{ transform: "translate3d(0, -101%, 0)" }}
      >
        <div
          ref={curtainInnerRef}
          className="flex h-full w-full items-center"
          style={{ transform: "translate3d(0, 101%, 0)" }}
        >
          <div
            className="p1-ink-marquee-track"
            data-running={isMarqueeRunning ? "true" : "false"}
            style={{ animationDuration: `${marqueeDurationSec}s` }}
          >
            <MarqueeHalf experience={experience} />
            <MarqueeHalf experience={experience} />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <li className="w-full border-t border-black/10">
      {experience.href ? (
        <a
          href={experience.href}
          target="_blank"
          rel="noopener noreferrer"
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onPointerCancel={handlePointerCancel}
          onFocus={handleFocus}
          onBlur={handleBlur}
          className="block w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#111215]"
        >
          {rowInner}
        </a>
      ) : (
        <div
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onPointerCancel={handlePointerCancel}
          className="block w-full"
        >
          {rowInner}
        </div>
      )}
    </li>
  );
}

export default function PositionsP1FlowingMenu() {
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const handleChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  return (
    <section
      aria-label="Experience"
      className="relative flex min-h-screen w-full flex-col justify-center bg-[#FDFCF9] text-[#111215]"
    >
      <style>{FLOWING_MENU_CSS}</style>

      <div className="w-full pb-16 pt-20">
        {/* Minimal upright Harvey serif heading at top-left */}
        <div className="mx-auto mb-8 w-full max-w-[1380px] px-6 sm:px-10 md:mb-10 md:px-12">
          <h2
            className="text-[clamp(2.4rem,4.4vw,3.85rem)] leading-[0.96] tracking-[-0.025em] text-[#111215]"
            style={{
              fontFamily: FONT_DISPLAY,
              fontWeight: 400,
              fontStyle: "normal",
            }}
          >
            Experience
          </h2>
        </div>

        {/* 7 razor-clean full-width hairline rows */}
        <ul className="w-full border-b border-black/10">
          {protoExperiences.map((experience) => (
            <ExperienceRibbonRow
              key={experience.company}
              experience={experience}
              reducedMotionRef={reducedMotionRef}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}
