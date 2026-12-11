"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { protoExperiences, type ProtoExperience } from "./studioData";

/* ============================================================================
   TYPOGRAPHY & ARCHIVAL PAPER TOKENS
   Transparent backdrop wrapper for <StudioGalleryBackdrop> (B3 misty pines),
   paired with crisp opaque archival paper dossier cards & elevated soft shadows.
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const SPRING_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const RESTING_TRANSITION = `transform 540ms ${SPRING_EASE}, opacity 440ms ${SPRING_EASE}, background-color 480ms ${SPRING_EASE}, box-shadow 520ms ${SPRING_EASE}`;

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
    shadow:
      "0 24px 56px rgba(17,18,21,0.09), 0 4px 14px rgba(17,18,21,0.04)",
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
    shadow:
      "0 18px 44px rgba(17,18,21,0.068), 0 2px 8px rgba(17,18,21,0.025)",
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
    shadow: "0 15px 36px rgba(17,18,21,0.052)",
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
    shadow: "0 11px 28px rgba(17,18,21,0.04)",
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
    shadow: "0 8px 22px rgba(17,18,21,0.03)",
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
    shadow: "0 6px 16px rgba(17,18,21,0.02)",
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

function formatDragTransform(dx: number, moveY: number, rot: number): string {
  return `translate3d(${dx.toFixed(1)}px, ${moveY.toFixed(1)}px, 18px) rotate(${rot.toFixed(2)}deg) scale(1.012)`;
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onStoreChange);
  return () => mq.removeEventListener("change", onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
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
      className="flex h-full w-full flex-col justify-between transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
      style={{ opacity: contentOpacity }}
    >
      {/* Top Row: Period top-left, isolated external arrow top-right (if href) */}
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
            rel="noopener noreferrer"
            aria-label={`Open ${exp.company}`}
            tabIndex={isFront ? 0 : -1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/12 text-[13px] leading-none text-[#111215]/70 transition-[border-color,background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:translate-x-0.5 hover:border-[#111215] hover:bg-[#111215] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111215] motion-reduce:transition-none motion-reduce:hover:translate-x-0 motion-reduce:hover:translate-y-0"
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

export default function StudioExperienceP3() {
  const count = protoExperiences.length;
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );

  const [order, setOrder] = useState<number[]>(() =>
    buildCyclicOrder(0, count),
  );
  const [exitingIds, setExitingIds] = useState<number[]>([]);
  const [isFrontHovered, setIsFrontHovered] = useState(false);

  const orderRef = useRef<number[]>(order);
  const deckRef = useRef<HTMLDivElement | null>(null);
  const activeAnimsRef = useRef<Map<number, Animation>>(new Map());
  const suppressClickUntilRef = useRef<number>(0);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const indexButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);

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
    moveY: number;
    rot: number;
    startTime: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    cardIdx: -1,
    startX: 0,
    startY: 0,
    dx: 0,
    dy: 0,
    moveY: 0,
    rot: 0,
    startTime: 0,
    moved: false,
  });

  const cancelCardAnim = useCallback((cardIdx: number) => {
    const anim = activeAnimsRef.current.get(cardIdx);
    if (!anim) return;
    activeAnimsRef.current.delete(cardIdx);
    try {
      anim.cancel();
    } catch {
      // Ignore if animation is already finished or detached
    }
  }, []);

  useEffect(() => {
    const anims = activeAnimsRef.current;
    return () => {
      for (const anim of anims.values()) {
        try {
          anim.cancel();
        } catch {
          // Ignore cleanup errors
        }
      }
      anims.clear();
    };
  }, []);

  const clearCardInlineDrag = useCallback((cardIdx: number) => {
    const el = cardRefs.current[cardIdx];
    if (!el) return;
    el.style.transition = "";
    el.style.transform = "";
  }, []);

  const runCardSpringBack = useCallback(
    (cardIdx: number, fromTransform: string) => {
      clearCardInlineDrag(cardIdx);
      const el = cardRefs.current[cardIdx];
      if (!el || prefersReducedMotion || typeof el.animate !== "function") {
        return;
      }
      cancelCardAnim(cardIdx);
      const anim = el.animate(
        [{ transform: fromTransform }, { transform: getRestingTransform(0, false) }],
        { duration: 340, easing: SPRING_EASE },
      );
      activeAnimsRef.current.set(cardIdx, anim);
      const clearIfCurrent = () => {
        if (activeAnimsRef.current.get(cardIdx) === anim) {
          activeAnimsRef.current.delete(cardIdx);
        }
      };
      anim.onfinish = clearIfCurrent;
      anim.oncancel = clearIfCurrent;
    },
    [cancelCardAnim, clearCardInlineDrag, prefersReducedMotion],
  );

  const bringToFront = useCallback(
    (targetIdx: number) => {
      if (targetIdx < 0 || targetIdx >= count) return;
      const currentFront = orderRef.current[0];
      cancelCardAnim(currentFront);
      cancelCardAnim(targetIdx);
      clearCardInlineDrag(currentFront);
      clearCardInlineDrag(targetIdx);
      setExitingIds((prev) =>
        prev.includes(targetIdx) ? prev.filter((id) => id !== targetIdx) : prev,
      );
      if (currentFront === targetIdx) return;
      setIsFrontHovered(false);
      const nextOrder = buildCyclicOrder(targetIdx, count);
      orderRef.current = nextOrder;
      setOrder(nextOrder);
    },
    [cancelCardAnim, clearCardInlineDrag, count],
  );

  const sendFrontToBack = useCallback(
    (flick?: { dx: number; dy: number; moveY: number; rot: number }) => {
      if (count <= 1) return;
      setIsFrontHovered(false);

      const prev = orderRef.current;
      const departingIdx = prev[0];
      const nextOrder = [...prev.slice(1), departingIdx];
      orderRef.current = nextOrder;
      setOrder(nextOrder);

      clearCardInlineDrag(departingIdx);
      cancelCardAnim(departingIdx);

      const el = cardRefs.current[departingIdx];
      if (prefersReducedMotion || !el || typeof el.animate !== "function") {
        return;
      }

      const startTransform = flick
        ? formatDragTransform(flick.dx, flick.moveY, flick.rot)
        : getRestingTransform(0, false);

      let exitX = -110;
      let exitY = 96;
      let exitRot = -7;

      if (flick) {
        const dirX = flick.dx !== 0 ? Math.sign(flick.dx) : -1;
        exitX = clamp(flick.dx + dirX * 150, -320, 320);
        exitY = clamp(flick.moveY + 26, -130, 160);
        exitRot = clamp(exitX * 0.055, -16, 16);
      }

      const exitTransform = `translate3d(${exitX.toFixed(1)}px, ${exitY.toFixed(1)}px, 28px) rotate(${exitRot.toFixed(2)}deg) scale(0.94)`;

      setExitingIds((prevIds) =>
        prevIds.includes(departingIdx) ? prevIds : [...prevIds, departingIdx],
      );

      const anim = el.animate(
        [
          { transform: startTransform, opacity: 1 },
          { transform: exitTransform, opacity: 0 },
        ],
        { duration: 240, easing: SPRING_EASE, fill: "forwards" },
      );
      activeAnimsRef.current.set(departingIdx, anim);

      const finish = () => {
        if (activeAnimsRef.current.get(departingIdx) === anim) {
          activeAnimsRef.current.delete(departingIdx);
        }
        try {
          anim.cancel();
        } catch {
          // Ignore if already cancelled
        }
        setExitingIds((prevIds) =>
          prevIds.includes(departingIdx)
            ? prevIds.filter((id) => id !== departingIdx)
            : prevIds,
        );
      };
      anim.onfinish = finish;
      anim.oncancel = () => {
        if (activeAnimsRef.current.get(departingIdx) === anim) {
          activeAnimsRef.current.delete(departingIdx);
        }
      };
    },
    [cancelCardAnim, clearCardInlineDrag, count, prefersReducedMotion],
  );

  const sendFrontToBackRef = useRef(sendFrontToBack);
  const runCardSpringBackRef = useRef(runCardSpringBack);
  const reducedMotionRef = useRef(prefersReducedMotion);

  useEffect(() => {
    sendFrontToBackRef.current = sendFrontToBack;
    runCardSpringBackRef.current = runCardSpringBack;
    reducedMotionRef.current = prefersReducedMotion;
  }, [sendFrontToBack, runCardSpringBack, prefersReducedMotion]);

  useEffect(() => {
    const deckEl = deckRef.current;
    if (!deckEl) return;

    const touchState = {
      active: false,
      touchId: -1,
      cardIdx: -1,
      startX: 0,
      startY: 0,
      dx: 0,
      dy: 0,
      moveY: 0,
      rot: 0,
      startTime: 0,
      intent: "none" as "none" | "horizontal" | "vertical",
    };

    const findTrackedTouch = (touches: TouchList): Touch | null => {
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].identifier === touchState.touchId) {
          return touches[i];
        }
      }
      return null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const frontIdx = orderRef.current[0];
      const frontEl = cardRefs.current[frontIdx];
      const target = e.target as HTMLElement | null;
      if (!frontEl || !target || target.closest("a")) {
        return;
      }
      const t = e.touches[0];
      const r = frontEl.getBoundingClientRect();
      const inFrontRect =
        t.clientX >= r.left &&
        t.clientX <= r.right &&
        t.clientY >= r.top &&
        t.clientY <= r.bottom;
      if (!frontEl.contains(target) && !inFrontRect) {
        return;
      }
      touchState.active = true;
      touchState.touchId = t.identifier;
      touchState.cardIdx = frontIdx;
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.dx = 0;
      touchState.dy = 0;
      touchState.moveY = 0;
      touchState.rot = 0;
      touchState.startTime = e.timeStamp;
      touchState.intent = "none";
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchState.active || touchState.intent === "vertical") return;
      const t = findTrackedTouch(e.touches);
      if (!t) return;

      const dx = t.clientX - touchState.startX;
      const dy = t.clientY - touchState.startY;
      touchState.dx = dx;
      touchState.dy = dy;

      if (touchState.intent === "none") {
        if (Math.hypot(dx, dy) < 7) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.15) {
          touchState.intent = "vertical";
          touchState.active = false;
          return;
        }
        touchState.intent = "horizontal";
        cancelCardAnim(touchState.cardIdx);
        setIsFrontHovered(false);
      }

      if (touchState.intent === "horizontal") {
        if (e.cancelable) e.preventDefault();
        const rot = reducedMotionRef.current ? 0 : clamp(dx * 0.055, -14, 14);
        const moveY = dy * 0.18;
        touchState.rot = rot;
        touchState.moveY = moveY;
        const el = cardRefs.current[touchState.cardIdx];
        if (el) {
          el.style.transition = "none";
          el.style.transform = formatDragTransform(dx, moveY, rot);
        }
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (!touchState.active) return;
      const t = findTrackedTouch(e.changedTouches);
      if (!t) return;

      const { intent, cardIdx, dx, dy, moveY, rot, startTime } = touchState;
      touchState.active = false;
      touchState.touchId = -1;
      touchState.cardIdx = -1;

      if (intent !== "horizontal") return;

      suppressClickUntilRef.current = e.timeStamp + 450;
      const elapsedMs = Math.max(16, e.timeStamp - startTime);
      const vx = Math.abs(dx) / elapsedMs;
      const isCancel = e.type === "touchcancel";

      if (!isCancel && (Math.abs(dx) > 52 || (vx > 0.32 && Math.abs(dx) > 22))) {
        sendFrontToBackRef.current({ dx, dy, moveY, rot });
      } else {
        runCardSpringBackRef.current(cardIdx, formatDragTransform(dx, moveY, rot));
      }
    };

    deckEl.addEventListener("touchstart", onTouchStart, { passive: true });
    deckEl.addEventListener("touchmove", onTouchMove, { passive: false });
    deckEl.addEventListener("touchend", onTouchEndOrCancel, { passive: true });
    deckEl.addEventListener("touchcancel", onTouchEndOrCancel, { passive: true });

    return () => {
      deckEl.removeEventListener("touchstart", onTouchStart);
      deckEl.removeEventListener("touchmove", onTouchMove);
      deckEl.removeEventListener("touchend", onTouchEndOrCancel);
      deckEl.removeEventListener("touchcancel", onTouchEndOrCancel);
    };
  }, [cancelCardAnim]);

  const handleIndexKeyDown = (
    idx: number,
    e: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
    let nextIdx = -1;
    if (e.key === "ArrowDown") {
      nextIdx = (idx + 1) % count;
    } else if (e.key === "ArrowUp") {
      nextIdx = (idx - 1 + count) % count;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = count - 1;
    }

    if (nextIdx !== -1) {
      e.preventDefault();
      bringToFront(nextIdx);
      indexButtonRefs.current[nextIdx]?.focus();
    }
  };

  const handleCardPointerDown = (
    cardIdx: number,
    isFront: boolean,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!isFront || e.pointerType === "touch") return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement).closest("a")) return;

    cancelCardAnim(cardIdx);
    const drag = dragRef.current;
    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.cardIdx = cardIdx;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.dx = 0;
    drag.dy = 0;
    drag.moveY = 0;
    drag.rot = 0;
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
    if (e.pointerType === "touch") return;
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
      const rot = prefersReducedMotion ? 0 : clamp(dx * 0.055, -14, 14);
      const moveY = dy;
      drag.moveY = moveY;
      drag.rot = rot;
      const el = cardRefs.current[cardIdx];
      if (el) {
        el.style.transition = "none";
        el.style.transform = formatDragTransform(dx, moveY, rot);
      }
    }
  };

  const finishCardDrag = (
    cardIdx: number,
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    if (e.pointerType === "touch") return;
    const drag = dragRef.current;
    if (!drag.active || drag.cardIdx !== cardIdx) return;

    const { dx, dy, moveY, rot, moved, startTime, pointerId } = drag;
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

    suppressClickUntilRef.current = e.timeStamp + 400;

    const elapsedMs = Math.max(16, e.timeStamp - startTime);
    const dist = Math.hypot(dx, dy);
    const velocity = dist / elapsedMs;
    const shouldFlick =
      !cancelled &&
      (Math.abs(dx) > 74 ||
        Math.abs(dy) > 66 ||
        (velocity > 0.42 && dist > 30));

    if (shouldFlick) {
      sendFrontToBack({ dx, dy, moveY, rot });
      return;
    }

    runCardSpringBack(cardIdx, formatDragTransform(dx, moveY, rot));
  };

  const handleCardClick = (
    cardIdx: number,
    isFront: boolean,
    e: React.MouseEvent<HTMLDivElement>,
  ) => {
    if ((e.target as HTMLElement).closest("a")) return;

    if (e.timeStamp < suppressClickUntilRef.current) {
      return;
    }

    if (isFront) {
      sendFrontToBack();
    } else {
      bringToFront(cardIdx);
    }
  };

  const handleCardKeyDown = (
    isFront: boolean,
    e: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    if (!isFront) return;
    if ((e.target as HTMLElement).closest("a")) return;

    if (
      e.key === "Enter" ||
      e.key === " " ||
      e.key === "ArrowRight" ||
      e.key === "ArrowDown"
    ) {
      e.preventDefault();
      const nextIdx = orderRef.current[1] ?? orderRef.current[0];
      sendFrontToBack();
      cardRefs.current[nextIdx]?.focus({ preventScroll: true });
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const activeIdx = orderRef.current[0];
      const prevIdx = (activeIdx - 1 + count) % count;
      bringToFront(prevIdx);
      cardRefs.current[prevIdx]?.focus({ preventScroll: true });
    }
  };

  if (count === 0) return null;

  const activeIndex = order[0];

  return (
    <section
      id="experience"
      aria-label="Experience"
      className="relative z-10 w-full bg-transparent text-[#111215]"
    >
      <div className="mx-auto w-full max-w-[1280px] px-6 pt-6 pb-6 sm:px-10 md:px-14 md:pt-8 md:pb-10">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16 xl:gap-20">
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
              className="mt-7 border-b border-black/10 md:mt-8"
            >
              {protoExperiences.map((exp, idx) => {
                const isActive = idx === activeIndex;

                return (
                  <li key={exp.company} className="border-t border-black/10">
                    <button
                      ref={(el) => {
                        indexButtonRefs.current[idx] = el;
                      }}
                      type="button"
                      onPointerEnter={(e) => {
                        if (e.pointerType !== "touch") {
                          bringToFront(idx);
                        }
                      }}
                      onFocus={() => bringToFront(idx)}
                      onClick={() => bringToFront(idx)}
                      onKeyDown={(e) => handleIndexKeyDown(idx, e)}
                      aria-current={isActive ? "true" : undefined}
                      className="group flex h-[50px] w-full cursor-pointer items-center justify-between gap-4 text-left transition-colors duration-250 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#111215] motion-reduce:transition-none"
                    >
                      <span className="flex min-w-0 items-center">
                        <span
                          aria-hidden="true"
                          className={`inline-block h-px bg-[#111215] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                            isActive
                              ? "mr-2.5 w-3.5 opacity-100"
                              : "mr-0 w-0 opacity-0"
                          }`}
                        />
                        <span
                          className={`truncate text-[20px] leading-none tracking-[-0.015em] transition-[color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:text-[24px] ${
                            isActive
                              ? "text-[#111215]"
                              : "text-[#111215]/46 group-hover:translate-x-[3px] group-hover:text-[#111215]/84 motion-reduce:group-hover:translate-x-0"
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
                        className={`shrink-0 text-[12px] leading-none tracking-[0.02em] tabular-nums transition-colors duration-300 motion-reduce:transition-none ${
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
          <div className="flex min-w-0 items-center justify-center pt-10 pr-7 sm:pt-16 sm:pr-14 lg:justify-end lg:pt-[76px] lg:pr-[68px]">
            <div
              ref={deckRef}
              className="relative h-[310px] w-full max-w-[516px] [--fan-scale:0.34] sm:h-[368px] sm:[--fan-scale:0.76] lg:[--fan-scale:1]"
              style={{ perspective: "1200px" }}
            >
              <div
                aria-label="Career dossier deck — click or drag front card to cycle"
                className="pointer-events-none relative h-full w-full"
                style={{ transformStyle: "preserve-3d" }}
              >
                {protoExperiences.map((exp, idx) => {
                  const depth = order.indexOf(idx);
                  const isFront = depth === 0;
                  const isExiting = !prefersReducedMotion && exitingIds.includes(idx);
                  const slot = getSlotForDepth(depth);

                  let transform: string;
                  let opacity: number;
                  let zIndex: number;
                  let transition: string;
                  let contentOpacity: number;

                  if (isExiting) {
                    transform = getRestingTransform(count - 1, false);
                    opacity = 0;
                    zIndex = 30;
                    transition = "none";
                    contentOpacity = 1;
                  } else {
                    transform = getRestingTransform(
                      depth,
                      !prefersReducedMotion && isFront && isFrontHovered,
                    );
                    opacity = slot.opacity;
                    zIndex = 20 - depth;
                    transition = prefersReducedMotion
                      ? "none"
                      : RESTING_TRANSITION;
                    contentOpacity = slot.contentOpacity;
                  }

                  const isInteractive =
                    !isExiting && depth <= 5 && slot.opacity > 0;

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
                      onPointerEnter={(e) => {
                        if (isFront && e.pointerType !== "touch") {
                          setIsFrontHovered(true);
                        }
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
                      onKeyDown={(e) => handleCardKeyDown(isFront, e)}
                      className={`absolute inset-0 select-none rounded-[3px] border border-black/12 p-6 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215] sm:p-10 ${
                        isInteractive
                          ? isFront
                            ? "pointer-events-auto cursor-grab touch-pan-y active:cursor-grabbing"
                            : "pointer-events-auto cursor-pointer"
                          : "pointer-events-none"
                      }`}
                      style={{
                        backgroundColor: slot.surface,
                        boxShadow: slot.shadow,
                        transform,
                        opacity,
                        zIndex,
                        backfaceVisibility: "hidden",
                        willChange:
                          isFront || isExiting
                            ? "transform, opacity"
                            : "auto",
                        transition,
                      }}
                    >
                      <DossierCardBody
                        exp={exp}
                        isFront={isFront}
                        contentOpacity={contentOpacity}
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
