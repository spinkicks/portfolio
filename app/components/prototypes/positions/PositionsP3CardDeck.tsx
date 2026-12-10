"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  protoExperiences,
  type ProtoExperience,
} from "../../studio/studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const SPRING_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const TUCK_EXIT_MS = 210;

interface StackSlot {
  tx: number;
  ty: number;
  tz: number;
  rotate: number;
  scale: number;
  opacity: number;
  contentOpacity: number;
  surface: string;
  shadow: string;
}

const STACK_SLOTS: readonly StackSlot[] = [
  {
    tx: 0,
    ty: 0,
    tz: 0,
    rotate: 0,
    scale: 1,
    opacity: 1,
    contentOpacity: 1,
    surface: "#FFFFFF",
    shadow: "0 20px 50px rgba(0,0,0,0.07), 0 2px 10px rgba(0,0,0,0.025)",
  },
  {
    tx: 34,
    ty: -28,
    tz: -28,
    rotate: 2.2,
    scale: 0.95,
    opacity: 1,
    contentOpacity: 0.72,
    surface: "#FDFCF9",
    shadow: "0 18px 42px rgba(0,0,0,0.055), 0 1px 6px rgba(0,0,0,0.02)",
  },
  {
    tx: 68,
    ty: -56,
    tz: -56,
    rotate: -2.1,
    scale: 0.9,
    opacity: 0.98,
    contentOpacity: 0.44,
    surface: "#FAF8F3",
    shadow: "0 14px 34px rgba(0,0,0,0.045)",
  },
  {
    tx: 102,
    ty: -84,
    tz: -84,
    rotate: 2.2,
    scale: 0.85,
    opacity: 0.94,
    contentOpacity: 0.24,
    surface: "#F7F5EE",
    shadow: "0 10px 26px rgba(0,0,0,0.035)",
  },
  {
    tx: 134,
    ty: -110,
    tz: -112,
    rotate: -1.9,
    scale: 0.8,
    opacity: 0.86,
    contentOpacity: 0.14,
    surface: "#F4F1E9",
    shadow: "0 8px 20px rgba(0,0,0,0.025)",
  },
  {
    tx: 164,
    ty: -134,
    tz: -140,
    rotate: 1.6,
    scale: 0.75,
    opacity: 0.7,
    contentOpacity: 0.08,
    surface: "#F1EEE5",
    shadow: "0 6px 14px rgba(0,0,0,0.018)",
  },
  {
    tx: 184,
    ty: -148,
    tz: -168,
    rotate: -1.2,
    scale: 0.71,
    opacity: 0,
    contentOpacity: 0,
    surface: "#EFECE2",
    shadow: "none",
  },
] as const;

interface TuckState {
  cardIdx: number;
  exitX: number;
  exitY: number;
  exitRot: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function buildCyclicOrder(startIdx: number, count: number): number[] {
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    result.push((startIdx + i) % count);
  }
  return result;
}

function getSlotForDepth(depth: number): StackSlot {
  const clamped = clamp(depth, 0, STACK_SLOTS.length - 1);
  return STACK_SLOTS[clamped];
}

function getRestingTransform(depth: number, isHovered: boolean): string {
  const slot = getSlotForDepth(depth);
  if (depth === 0) {
    if (isHovered) {
      return "translate3d(0px, -4px, 8px) rotate(0deg) scale(1.004)";
    }
    return "translate3d(0px, 0px, 0px) rotate(0deg) scale(1)";
  }
  return `translate3d(calc(${slot.tx}px * var(--fan-scale, 1)), calc(${slot.ty}px * var(--fan-scale, 1)), ${slot.tz}px) rotate(${slot.rotate}deg) scale(${slot.scale})`;
}

interface DossierCardBodyProps {
  exp: ProtoExperience;
  isFront: boolean;
  contentOpacity: number;
}

function DossierCardBody({
  exp,
  isFront,
  contentOpacity,
}: DossierCardBodyProps) {
  return (
    <div
      className="flex h-full w-full flex-col justify-between transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{ opacity: contentOpacity }}
    >
      {/* Top Row: Period top-left, subtle external arrow top-right (if href) */}
      <div className="flex min-h-[32px] items-center justify-between gap-4">
        <span
          className="text-[12.5px] leading-none tracking-[0.04em] text-[#666871] tabular-nums"
          style={{ fontFamily: FONT_SANS }}
        >
          {exp.period}
        </span>

        {exp.href && (
          <a
            href={exp.href}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${exp.company}`}
            tabIndex={isFront ? 0 : -1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/12 text-[13px] leading-none text-[#111215]/70 transition-[border-color,background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:translate-x-0.5 hover:border-[#111215] hover:bg-[#111215] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111215]"
          >
            ↗
          </a>
        )}
      </div>

      {/* Middle Identity: Monumental upright Cormorant Company + crisp Role */}
      <div className="my-auto py-5">
        <h3
          className="text-[clamp(2rem,3.1vw,2.9rem)] leading-[0.98] tracking-[-0.024em] text-[#111215]"
          style={{
            fontFamily: FONT_SERIF,
            fontWeight: 500,
            fontStyle: "normal",
          }}
        >
          {exp.company}
        </h3>
        <p
          className="mt-2.5 text-[14.5px] font-medium leading-snug tracking-[-0.01em] text-[#55575F]"
          style={{ fontFamily: FONT_SANS }}
        >
          {exp.role}
        </p>
      </div>

      {/* Bottom Impact: Hairline divider + single crisp impact sentence */}
      <div>
        <div aria-hidden="true" className="h-px w-full bg-black/10" />
        <p
          className="mt-5 text-[15px] leading-[1.6] tracking-[-0.008em] text-[#282A30] sm:text-[15.5px]"
          style={{ fontFamily: FONT_SANS }}
        >
          {exp.line}
        </p>
      </div>
    </div>
  );
}

export default function PositionsP3CardDeck() {
  const count = protoExperiences.length;
  const [order, setOrder] = useState<number[]>(() =>
    buildCyclicOrder(0, count),
  );
  const [tucking, setTucking] = useState<TuckState | null>(null);
  const [isFrontHovered, setIsFrontHovered] = useState(false);

  const reducedMotionRef = useRef(false);
  const orderRef = useRef<number[]>(order);
  const tuckTimerRef = useRef<number | null>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    cardIdx: number;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    startTime: number;
    moved: boolean;
    suppressNextClick: boolean;
  }>({
    active: false,
    pointerId: null,
    cardIdx: -1,
    startX: 0,
    startY: 0,
    dx: 0,
    dy: 0,
    startTime: 0,
    moved: false,
    suppressNextClick: false,
  });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const clearTuckTimer = useCallback(() => {
    if (tuckTimerRef.current !== null) {
      window.clearTimeout(tuckTimerRef.current);
      tuckTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTuckTimer();
    };
  }, [clearTuckTimer]);

  const clearCardInlineDrag = useCallback((cardIdx: number) => {
    const el = cardRefs.current[cardIdx];
    if (!el) return;
    el.style.transition = "";
    el.style.transform = "";
  }, []);

  const bringToFront = useCallback(
    (targetIdx: number) => {
      if (targetIdx < 0 || targetIdx >= count) return;
      clearTuckTimer();
      setTucking(null);
      if (orderRef.current[0] === targetIdx) return;
      const nextOrder = buildCyclicOrder(targetIdx, count);
      orderRef.current = nextOrder;
      setOrder(nextOrder);
    },
    [clearTuckTimer, count],
  );

  const sendFrontToBack = useCallback(
    (flick?: { dx: number; dy: number }) => {
      clearTuckTimer();
      setIsFrontHovered(false);

      const prev = orderRef.current;
      const departingIdx = prev[0];
      const nextOrder = [...prev.slice(1), departingIdx];
      orderRef.current = nextOrder;
      setOrder(nextOrder);

      if (reducedMotionRef.current) {
        setTucking(null);
        return;
      }

      let exitX = -76;
      let exitY = 104;
      let exitRot = -5;

      if (flick) {
        const mag = Math.hypot(flick.dx, flick.dy) || 1;
        exitX = clamp(flick.dx + (flick.dx / mag) * 86, -240, 240);
        exitY = clamp(flick.dy + (flick.dy / mag) * 64, -150, 175);
        exitRot = clamp(exitX * 0.055, -14, 14);
      }

      setTucking({
        cardIdx: departingIdx,
        exitX,
        exitY,
        exitRot,
      });

      tuckTimerRef.current = window.setTimeout(() => {
        tuckTimerRef.current = null;
        setTucking(null);
      }, TUCK_EXIT_MS);
    },
    [clearTuckTimer],
  );

  const cyclePrevious = useCallback(() => {
    const activeIdx = order[0];
    const prevIdx = (activeIdx - 1 + count) % count;
    bringToFront(prevIdx);
  }, [bringToFront, count, order]);

  const handleCardPointerDown = (
    cardIdx: number,
    isFront: boolean,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!isFront) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement).closest("a")) return;

    const drag = dragRef.current;
    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.cardIdx = cardIdx;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.dx = 0;
    drag.dy = 0;
    drag.startTime = e.timeStamp;
    drag.moved = false;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without an active pointer capture target
    }
  };

  const handleCardPointerMove = (
    cardIdx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragRef.current;
    if (!drag.active || drag.cardIdx !== cardIdx) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    drag.dx = dx;
    drag.dy = dy;

    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
      setIsFrontHovered(false);
    }

    if (drag.moved) {
      const el = cardRefs.current[cardIdx];
      if (el) {
        const rot = clamp(dx * 0.055, -14, 14);
        el.style.transition = "none";
        el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(
          1,
        )}px, 18px) rotate(${rot.toFixed(2)}deg) scale(1.012)`;
      }
    }
  };

  const finishCardDrag = (
    cardIdx: number,
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const drag = dragRef.current;
    if (!drag.active || drag.cardIdx !== cardIdx) return;

    const { dx, dy, moved, startTime, pointerId } = drag;
    drag.active = false;
    drag.pointerId = null;
    drag.cardIdx = -1;
    drag.moved = false;

    if (pointerId !== null) {
      try {
        if (e.currentTarget.hasPointerCapture(pointerId)) {
          e.currentTarget.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore if capture was already released
      }
    }

    if (!moved) return;

    drag.suppressNextClick = true;
    clearCardInlineDrag(cardIdx);

    if (cancelled) return;

    const elapsedMs = Math.max(16, e.timeStamp - startTime);
    const dist = Math.hypot(dx, dy);
    const velocity = dist / elapsedMs;
    const shouldFlick =
      Math.abs(dx) > 74 ||
      Math.abs(dy) > 66 ||
      (velocity > 0.42 && dist > 30);

    if (shouldFlick) {
      sendFrontToBack({ dx, dy });
    }
  };

  const handleCardClick = (
    cardIdx: number,
    isFront: boolean,
    e: React.MouseEvent<HTMLDivElement>,
  ) => {
    if ((e.target as HTMLElement).closest("a")) return;

    if (dragRef.current.suppressNextClick) {
      dragRef.current.suppressNextClick = false;
      return;
    }

    if (isFront) {
      sendFrontToBack();
    } else {
      bringToFront(cardIdx);
    }
  };

  const handleCardKeyDown = (
    cardIdx: number,
    isFront: boolean,
    e: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    if (!isFront) return;
    if (
      e.key === "Enter" ||
      e.key === " " ||
      e.key === "ArrowRight" ||
      e.key === "ArrowDown"
    ) {
      e.preventDefault();
      sendFrontToBack();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      cyclePrevious();
    }
  };

  const activeIndex = order[0];

  return (
    <section
      aria-label="Experience"
      className="flex min-h-screen w-full items-center bg-[#FAF9F5] text-[#111215]"
    >
      <div className="mx-auto w-full max-w-[1280px] px-6 py-24 md:px-14">
        <div className="grid grid-cols-1 items-center gap-16 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16 xl:gap-20">
          {/* Left (~40%): Upright Harvey heading + ultra-compact company index */}
          <div className="min-w-0">
            <h2
              className="text-[clamp(2.5rem,4.4vw,3.8rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
              style={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 400,
                fontStyle: "normal",
              }}
            >
              Experience
            </h2>

            <ul
              role="list"
              aria-label="Companies"
              className="mt-10 border-b border-black/10"
            >
              {protoExperiences.map((exp, idx) => {
                const isActive = idx === activeIndex;

                return (
                  <li key={exp.company} className="border-t border-black/10">
                    <button
                      type="button"
                      onPointerEnter={(e) => {
                        if (e.pointerType !== "touch") {
                          bringToFront(idx);
                        }
                      }}
                      onFocus={() => bringToFront(idx)}
                      onClick={() => bringToFront(idx)}
                      aria-current={isActive ? "true" : undefined}
                      className="group flex h-[50px] w-full items-center justify-between gap-4 text-left transition-colors duration-250 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#111215]"
                    >
                      <span className="flex min-w-0 items-center">
                        <span
                          aria-hidden="true"
                          className={`mr-0 inline-block h-px bg-[#111215] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            isActive
                              ? "mr-2.5 w-3.5 opacity-100"
                              : "w-0 opacity-0"
                          }`}
                        />
                        <span
                          className={`truncate text-[22px] leading-none tracking-[-0.015em] transition-[color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:text-[24px] ${
                            isActive
                              ? "text-[#111215]"
                              : "text-[#111215]/46 group-hover:translate-x-[3px] group-hover:text-[#111215]/84"
                          }`}
                          style={{
                            fontFamily: FONT_SERIF,
                            fontWeight: 500,
                            fontStyle: "normal",
                          }}
                        >
                          {exp.company}
                        </span>
                      </span>

                      <span
                        className={`shrink-0 text-[12px] leading-none tracking-[0.02em] tabular-nums transition-colors duration-300 ${
                          isActive
                            ? "text-[#111215]/70"
                            : "text-[#111215]/34 group-hover:text-[#111215]/58"
                        }`}
                        style={{ fontFamily: FONT_SANS }}
                      >
                        {exp.period}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right (~60%): Tactile 3D Perspective-Fanned Career Dossier Deck */}
          <div className="flex min-w-0 items-center justify-center pt-16 pr-6 sm:pt-20 sm:pr-14 lg:justify-end lg:pt-[76px] lg:pr-[68px]">
            <div
              className="relative h-[350px] w-full max-w-[516px] [--fan-scale:0.42] sm:h-[368px] sm:[--fan-scale:0.76] lg:[--fan-scale:1]"
              style={{ perspective: "1200px" }}
            >
              <div
                aria-label="Career dossier deck — click or drag front card to cycle"
                className="relative h-full w-full"
                style={{ transformStyle: "preserve-3d" }}
              >
                {protoExperiences.map((exp, idx) => {
                  const depth = order.indexOf(idx);
                  const isFront = depth === 0;
                  const isTuckingExit = tucking?.cardIdx === idx;
                  const slot = getSlotForDepth(depth);

                  const transform = isTuckingExit
                    ? `translate3d(${tucking.exitX}px, ${tucking.exitY}px, 28px) rotate(${tucking.exitRot}deg) scale(0.95)`
                    : getRestingTransform(depth, isFront && isFrontHovered);

                  const opacity = isTuckingExit ? 0.16 : slot.opacity;
                  const zIndex = isTuckingExit ? 30 : 20 - depth;
                  const transitionDuration = isTuckingExit ? "210ms" : "540ms";
                  const isInteractive =
                    !isTuckingExit && depth <= 5 && slot.opacity > 0;

                  return (
                    <div
                      key={exp.company}
                      ref={(el) => {
                        cardRefs.current[idx] = el;
                      }}
                      role="button"
                      tabIndex={isFront ? 0 : -1}
                      aria-label={
                        isFront
                          ? `${exp.company}, ${exp.role}. Click or press Enter for next role.`
                          : `Bring ${exp.company} to front`
                      }
                      data-deck-card={exp.company}
                      data-deck-depth={depth}
                      onPointerEnter={() => {
                        if (isFront) setIsFrontHovered(true);
                      }}
                      onPointerLeave={() => {
                        if (isFront) setIsFrontHovered(false);
                      }}
                      onPointerDown={(e) =>
                        handleCardPointerDown(idx, isFront, e)
                      }
                      onPointerMove={(e) => handleCardPointerMove(idx, e)}
                      onPointerUp={(e) => finishCardDrag(idx, e, false)}
                      onPointerCancel={(e) => finishCardDrag(idx, e, true)}
                      onClick={(e) => handleCardClick(idx, isFront, e)}
                      onKeyDown={(e) => handleCardKeyDown(idx, isFront, e)}
                      className={`absolute inset-0 select-none rounded-[3px] border border-black/12 p-8 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215] sm:p-10 ${
                        isInteractive
                          ? isFront
                            ? "cursor-grab touch-none active:cursor-grabbing"
                            : "cursor-pointer"
                          : "pointer-events-none"
                      }`}
                      style={{
                        backgroundColor: slot.surface,
                        boxShadow: slot.shadow,
                        transform,
                        opacity,
                        zIndex,
                        backfaceVisibility: "hidden",
                        willChange: "transform, opacity",
                        transition: `transform ${transitionDuration} ${SPRING_EASE}, opacity ${
                          isTuckingExit ? "200ms" : "440ms"
                        } ${SPRING_EASE}, background-color 480ms ${SPRING_EASE}, box-shadow 520ms ${SPRING_EASE}`,
                      }}
                    >
                      <DossierCardBody
                        exp={exp}
                        isFront={isFront}
                        contentOpacity={
                          isTuckingExit ? 0.65 : slot.contentOpacity
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
