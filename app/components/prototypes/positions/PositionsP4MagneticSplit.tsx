"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { protoExperiences } from "../../studio/studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

const MAX_MAGNETIC_PX = 10;
const SPRING_STIFFNESS = 220;
const SPRING_DAMPING = 24;
const POS_EPSILON = 0.04;
const VEL_EPSILON = 0.5;

interface MagneticSpring {
  current: number;
  velocity: number;
  target: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export default function PositionsP4MagneticSplit() {
  const baseId = useId();
  const titleRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const springsRef = useRef<MagneticSpring[]>(
    protoExperiences.map(() => ({ current: 0, velocity: 0, target: 0 })),
  );
  const rafRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const reducedMotionRef = useRef<boolean>(false);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null);

  const activeIndex = hoveredIndex ?? focusedIndex ?? pinnedIndex;

  // Respect prefers-reduced-motion dynamically
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;

    const handleChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
      if (event.matches) {
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
          lastTimeRef.current = 0;
        }
        springsRef.current.forEach((spring, idx) => {
          spring.current = 0;
          spring.velocity = 0;
          spring.target = 0;
          const el = titleRefs.current[idx];
          if (el) el.style.transform = "";
        });
      }
    };

    mq.addEventListener("change", handleChange);
    return () => {
      mq.removeEventListener("change", handleChange);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, []);

  // Self-sleeping damped spring loop (0% CPU at rest, GPU transform-only)
  const wakeSprings = useCallback(() => {
    if (reducedMotionRef.current || rafRef.current) return;

    const step = (now: number) => {
      const dt = lastTimeRef.current
        ? Math.min((now - lastTimeRef.current) / 1000, 0.032)
        : 1 / 60;
      lastTimeRef.current = now;

      let anyMoving = false;
      const springs = springsRef.current;

      for (let i = 0; i < springs.length; i++) {
        const s = springs[i];
        const disp = s.target - s.current;

        if (
          Math.abs(disp) < POS_EPSILON &&
          Math.abs(s.velocity) < VEL_EPSILON
        ) {
          if (s.current !== s.target || s.velocity !== 0) {
            s.current = s.target;
            s.velocity = 0;
            const el = titleRefs.current[i];
            if (el) {
              el.style.transform =
                s.current === 0
                  ? ""
                  : `translate3d(${s.current.toFixed(2)}px, 0, 0)`;
            }
          }
          continue;
        }

        const acc = SPRING_STIFFNESS * disp - SPRING_DAMPING * s.velocity;
        s.velocity += acc * dt;
        s.current += s.velocity * dt;

        const el = titleRefs.current[i];
        if (el) {
          el.style.transform = `translate3d(${s.current.toFixed(2)}px, 0, 0)`;
        }
        anyMoving = true;
      }

      if (anyMoving) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = 0;
        lastTimeRef.current = 0;
      }
    };

    rafRef.current = requestAnimationFrame(step);
  }, []);

  const updateMagneticTarget = useCallback(
    (index: number, clientX: number, rect: DOMRect) => {
      if (reducedMotionRef.current) return;

      const normalized = clamp(
        (clientX - rect.left) / Math.max(rect.width, 1),
        0,
        1,
      );
      const targetX = clamp(
        (normalized - 0.5) * 2 * MAX_MAGNETIC_PX,
        -MAX_MAGNETIC_PX,
        MAX_MAGNETIC_PX,
      );

      const springs = springsRef.current;
      for (let i = 0; i < springs.length; i++) {
        springs[i].target = i === index ? targetX : 0;
      }
      wakeSprings();
    },
    [wakeSprings],
  );

  const resetAllSprings = useCallback(() => {
    const springs = springsRef.current;
    for (let i = 0; i < springs.length; i++) {
      springs[i].target = 0;
    }
    wakeSprings();
  }, [wakeSprings]);

  const handleRowPointerEnter = (
    index: number,
    event: React.PointerEvent<HTMLLIElement>,
  ) => {
    if (event.pointerType === "touch") return;
    const prev = lastPointerRef.current;
    if (
      hoveredIndex !== null &&
      hoveredIndex !== index &&
      prev &&
      Math.abs(event.clientX - prev.x) < 0.5 &&
      Math.abs(event.clientY - prev.y) < 0.5
    ) {
      return;
    }
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    setHoveredIndex(index);
    updateMagneticTarget(
      index,
      event.clientX,
      event.currentTarget.getBoundingClientRect(),
    );
  };

  const handleRowPointerMove = (
    index: number,
    event: React.PointerEvent<HTMLLIElement>,
  ) => {
    if (event.pointerType === "touch") return;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    if (hoveredIndex !== index) {
      setHoveredIndex(index);
    }
    updateMagneticTarget(
      index,
      event.clientX,
      event.currentTarget.getBoundingClientRect(),
    );
  };

  const handleListPointerLeave = (event: React.PointerEvent<HTMLUListElement>) => {
    if (event.pointerType === "touch") return;
    lastPointerRef.current = null;
    setHoveredIndex(null);
    resetAllSprings();
  };

  const handleRowClick = (
    index: number,
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    if (pinnedIndex === index) {
      setPinnedIndex(null);
      setHoveredIndex(null);
      setFocusedIndex(null);
      resetAllSprings();
      event.currentTarget.blur();
      return;
    }
    setPinnedIndex(index);
  };

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLLIElement>) => {
    if (event.key === "Escape") {
      setPinnedIndex(null);
      setHoveredIndex(null);
      setFocusedIndex(null);
      resetAllSprings();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
  };

  const handleRowFocusCapture = (index: number) => {
    setFocusedIndex(index);
  };

  const handleRowBlurCapture = (
    index: number,
    event: React.FocusEvent<HTMLLIElement>,
  ) => {
    const nextFocused = event.relatedTarget as Node | null;
    if (!nextFocused || !event.currentTarget.contains(nextFocused)) {
      setFocusedIndex((prev) => (prev === index ? null : prev));
    }
  };

  return (
    <section
      aria-labelledby={`${baseId}-heading`}
      className="min-h-screen w-full bg-white text-[#111215] selection:bg-[#111215] selection:text-white"
    >
      <div className="mx-auto max-w-[1220px] px-6 py-24 md:px-14">
        {/* Swiss Editorial Header */}
        <header className="mb-12 flex items-end justify-between gap-6 md:mb-14">
          <h2
            id={`${baseId}-heading`}
            className="text-[clamp(2.75rem,5vw,4.35rem)] leading-[0.94] tracking-[-0.025em] text-[#111215]"
            style={{
              fontFamily: FONT_DISPLAY,
              fontWeight: 400,
              fontStyle: "normal",
            }}
          >
            Experience
          </h2>
          <span
            className="pb-1 text-[11px] tracking-[0.2em] text-[#111215]/42 uppercase tabular-nums"
            style={{ fontFamily: FONT_MONO }}
          >
            2022 — Present
          </span>
        </header>

        {/* Full-Width Hairline Index */}
        <ul
          onPointerLeave={handleListPointerLeave}
          className="border-t border-black/10"
        >
          {protoExperiences.map((exp, index) => {
            const isActive = activeIndex === index;
            const isDimmed = activeIndex !== null && !isActive;
            const panelId = `${baseId}-panel-${index}`;

            return (
              <li
                key={exp.company}
                data-company={exp.company}
                data-active={isActive ? "true" : "false"}
                onPointerEnter={(e) => handleRowPointerEnter(index, e)}
                onPointerMove={(e) => handleRowPointerMove(index, e)}
                onKeyDown={handleRowKeyDown}
                onFocusCapture={() => handleRowFocusCapture(index)}
                onBlurCapture={(e) => handleRowBlurCapture(index, e)}
                className="relative border-b border-black/10"
              >
                <div
                  className={`transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isDimmed ? "opacity-[0.28]" : "opacity-100"
                  }`}
                >
                  {/* Ultra-Minimal Resting Row Trigger */}
                  <button
                    type="button"
                    aria-expanded={isActive}
                    aria-controls={panelId}
                    onClick={(e) => handleRowClick(index, e)}
                    className="block w-full pt-[22px] pb-[18px] text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#111215]"
                  >
                    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1.5 md:grid-cols-12 md:gap-x-6">
                      {/* Left: Bold Upright Cormorant Company with Magnetic Spring */}
                      <span className="order-1 block overflow-visible md:col-span-6">
                        <span
                          ref={(el) => {
                            titleRefs.current[index] = el;
                          }}
                          className="inline-block text-[clamp(1.65rem,2.45vw,2.25rem)] leading-[1.06] tracking-[-0.02em] text-[#111215] will-change-transform"
                          style={{
                            fontFamily: FONT_SERIF,
                            fontWeight: 600,
                            fontStyle: "normal",
                          }}
                        >
                          {exp.company}
                        </span>
                      </span>

                      {/* Center-Right: Understated Role */}
                      <span
                        className={`order-3 col-span-2 text-[14px] leading-snug tracking-[-0.006em] transition-colors duration-300 md:order-2 md:col-span-4 md:text-[15px] ${
                          isActive ? "text-[#111215]" : "text-[#55575F]"
                        }`}
                        style={{ fontFamily: FONT_SANS, fontWeight: 400 }}
                      >
                        {exp.role}
                      </span>

                      {/* Far-Right: Muted Mono Period */}
                      <span
                        className={`order-2 text-right text-[11.5px] tracking-[0.06em] tabular-nums transition-colors duration-300 md:order-3 md:col-span-2 md:text-[12px] ${
                          isActive ? "text-[#111215]/82" : "text-[#111215]/48"
                        }`}
                        style={{ fontFamily: FONT_MONO }}
                      >
                        {exp.period}
                      </span>
                    </div>
                  </button>

                  {/* Smooth Hairline Reveal Drawer (grid-template-rows: 0fr -> 1fr, 280ms) */}
                  <div
                    id={panelId}
                    aria-hidden={!isActive}
                    className="grid transition-[grid-template-rows] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      gridTemplateRows: isActive ? "1fr" : "0fr",
                    }}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div
                        className={`flex flex-col gap-2.5 pt-[2px] pb-[20px] transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:min-h-[44px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-8 ${
                          isActive
                            ? "translate-y-0 opacity-100"
                            : "-translate-y-1 opacity-0"
                        }`}
                      >
                        <p
                          className="text-[14px] leading-[1.48] tracking-[-0.005em] text-[#55575F] md:text-[14.5px]"
                          style={{ fontFamily: FONT_SANS }}
                        >
                          {exp.line}
                        </p>

                        {exp.href && (
                          <a
                            href={exp.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            tabIndex={isActive ? 0 : -1}
                            onClick={(e) => e.stopPropagation()}
                            className="group/visit inline-flex shrink-0 items-center gap-1.5 self-start border-b border-black/22 text-[12px] leading-none tracking-[0.04em] text-[#111215] transition-colors duration-200 hover:border-[#111215] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215] sm:self-auto"
                            style={{ fontFamily: FONT_MONO }}
                          >
                            <span>Visit</span>
                            <span
                              aria-hidden="true"
                              className="inline-block text-[11.5px] leading-none transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/visit:translate-x-[2px] group-hover/visit:-translate-y-[2px]"
                            >
                              ↗
                            </span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Crisp 1px Dark Ink Underline Tracing Left-to-Right */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 -bottom-px h-px origin-left bg-[#111215] transition-transform duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
                  style={{
                    transform: isActive ? "scaleX(1)" : "scaleX(0)",
                  }}
                />
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
