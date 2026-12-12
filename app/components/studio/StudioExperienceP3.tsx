"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { protoExperiences, type ProtoExperience } from "./studioData";
import { loopProbe } from "./core/perfProbe";
import { layerEnabled } from "./core/testHooks";
import { isFrozen } from "./core/testHooksCore";

const physicsProbeKey = { id: "experience-deck:physics", layer: "experience-deck" };

/* ============================================================================
   TYPOGRAPHY & ARCHIVAL PAPER TOKENS
   Transparent backdrop wrapper for <StudioGalleryBackdrop> (B3 misty pines),
   paired with crisp opaque archival paper dossier cards & static elevation.
   All card motion is driven by a single 120Hz GPU-composited damped-spring
   physics engine (zero CSS transitions, zero WAAPI races, zero box-shadow
   repaints, zero 3D preserve-3d hit-test bugs).
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const CARD_STATIC_SHADOW =
  "0 18px 42px rgba(17,18,21,0.075), 0 3px 10px rgba(17,18,21,0.03)";

const SPRING_K = 300;
const SPRING_C = 31; // zeta ~= 0.895 (crisp critically-damped feel without overshoot)
const MAX_SUBSTEP = 1 / 120;

interface StackSlot {
  tx: number;
  ty: number;
  rotate: number;
  scale: number;
  opacity: number;
  veilOpacity: number;
  contentOpacity: number;
}

const STACK_SLOTS: readonly StackSlot[] = [
  {
    tx: 0,
    ty: 0,
    rotate: 0,
    scale: 1,
    opacity: 1,
    veilOpacity: 0,
    contentOpacity: 1,
  },
  {
    tx: 34,
    ty: -28,
    rotate: 2.2,
    scale: 0.95,
    opacity: 1,
    veilOpacity: 0.12,
    contentOpacity: 0.72,
  },
  {
    tx: 68,
    ty: -56,
    rotate: -2.1,
    scale: 0.9,
    opacity: 0.98,
    veilOpacity: 0.24,
    contentOpacity: 0.44,
  },
  {
    tx: 102,
    ty: -84,
    rotate: 2.2,
    scale: 0.85,
    opacity: 0.94,
    veilOpacity: 0.36,
    contentOpacity: 0.24,
  },
  {
    tx: 134,
    ty: -110,
    rotate: -1.9,
    scale: 0.8,
    opacity: 0.86,
    veilOpacity: 0.48,
    contentOpacity: 0.14,
  },
  {
    tx: 164,
    ty: -134,
    rotate: 1.6,
    scale: 0.75,
    opacity: 0.7,
    veilOpacity: 0.58,
    contentOpacity: 0.08,
  },
  {
    tx: 184,
    ty: -148,
    rotate: -1.2,
    scale: 0.71,
    opacity: 0,
    veilOpacity: 0.65,
    contentOpacity: 0,
  },
] as const;

interface CardPhysics {
  mode: "rest" | "drag" | "exit";
  x: number;
  y: number;
  rot: number;
  scale: number;
  opacity: number;
  veilOpacity: number;
  contentOpacity: number;
  vx: number;
  vy: number;
  vrot: number;
  vscale: number;
  dragTargetX: number;
  dragTargetY: number;
  dragTargetRot: number;
  exitElapsed: number;
  exitDuration: number;
  exitZ: number;
  lastTransform: string;
  lastOpacity: string;
  lastVeil: string;
  lastContent: string;
  lastZ: number;
  lastPointerNone: boolean;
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

function getFanScale(viewportWidth: number): number {
  if (viewportWidth < 640) return 0.34;
  if (viewportWidth < 1024) return 0.76;
  return 1;
}

function createRestingCardPhysics(depth: number, fanScale: number): CardPhysics {
  const slot = getSlotForDepth(depth);
  return {
    mode: "rest",
    x: slot.tx * fanScale,
    y: slot.ty * fanScale,
    rot: slot.rotate,
    scale: slot.scale,
    opacity: slot.opacity,
    veilOpacity: slot.veilOpacity,
    contentOpacity: slot.contentOpacity,
    vx: 0,
    vy: 0,
    vrot: 0,
    vscale: 0,
    dragTargetX: slot.tx * fanScale,
    dragTargetY: slot.ty * fanScale,
    dragTargetRot: slot.rotate,
    exitElapsed: 0,
    exitDuration: 0.24,
    exitZ: 30,
    lastTransform: "",
    lastOpacity: "",
    lastVeil: "",
    lastContent: "",
    lastZ: -1,
    lastPointerNone: false,
  };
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
}

function DossierCardBody({ exp, isFront }: DossierCardBodyProps) {
  return (
    <div className="flex h-full w-full flex-col justify-between">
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
            onTouchStart={(e) => e.stopPropagation()}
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

  const orderRef = useRef<number[]>(order);
  const reducedMotionRef = useRef<boolean>(prefersReducedMotion);
  const fanScaleRef = useRef<number>(1);
  const hoveredCardIdxRef = useRef<number>(-1);
  const exitZSeqRef = useRef<number>(0);

  const deckRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const veilRefs = useRef<(HTMLDivElement | null)[]>([]);
  const contentRefs = useRef<(HTMLDivElement | null)[]>([]);
  const indexButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cardsRef = useRef<CardPhysics[]>([]);

  const rafIdRef = useRef<number>(0);
  const lastTickTimeRef = useRef<number>(-1);
  const suppressClickUntilRef = useRef<number>(0);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    cardIdx: number;
    startX: number;
    startY: number;
    lockX: number;
    lockY: number;
    originX: number;
    originY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    cardIdx: -1,
    startX: 0,
    startY: 0,
    lockX: 0,
    lockY: 0,
    originX: 0,
    originY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    vx: 0,
    vy: 0,
    moved: false,
  });

  const ensureCardsInitialized = useCallback((): CardPhysics[] => {
    const arr = cardsRef.current;
    if (arr.length === count) return arr;
    const scale = fanScaleRef.current;
    const next: CardPhysics[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const depth = orderRef.current.indexOf(i);
      next[i] = createRestingCardPhysics(depth === -1 ? i : depth, scale);
    }
    cardsRef.current = next;
    return next;
  }, [count]);

  const writeCardDom = useCallback(
    (idx: number, card: CardPhysics, depth: number) => {
      const el = cardRefs.current[idx];
      if (!el) return;

      const x = Math.abs(card.x) < 0.005 ? 0 : card.x;
      const y = Math.abs(card.y) < 0.005 ? 0 : card.y;
      const rot = Math.abs(card.rot) < 0.005 ? 0 : card.rot;

      const nextTransform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0px) rotate(${rot.toFixed(2)}deg) scale(${card.scale.toFixed(4)})`;
      if (card.lastTransform !== nextTransform) {
        card.lastTransform = nextTransform;
        el.style.transform = nextTransform;
      }

      const nextOpacity = clamp(card.opacity, 0, 1).toFixed(3);
      if (card.lastOpacity !== nextOpacity) {
        card.lastOpacity = nextOpacity;
        el.style.opacity = nextOpacity;
      }

      const nextZ =
        card.mode === "exit"
          ? card.exitZ
          : card.mode === "drag"
            ? 28
            : 20 - depth;
      if (card.lastZ !== nextZ) {
        card.lastZ = nextZ;
        el.style.zIndex = String(nextZ);
      }

      const pointerNone = card.mode === "exit";
      if (card.lastPointerNone !== pointerNone) {
        card.lastPointerNone = pointerNone;
        el.style.pointerEvents = pointerNone ? "none" : "";
      }

      const veilEl = veilRefs.current[idx];
      if (veilEl) {
        const nextVeil = clamp(card.veilOpacity, 0, 1).toFixed(3);
        if (card.lastVeil !== nextVeil) {
          card.lastVeil = nextVeil;
          veilEl.style.opacity = nextVeil;
        }
      }

      const contentEl = contentRefs.current[idx];
      if (contentEl) {
        const nextContent = clamp(card.contentOpacity, 0, 1).toFixed(3);
        if (card.lastContent !== nextContent) {
          card.lastContent = nextContent;
          contentEl.style.opacity = nextContent;
        }
      }
    },
    [],
  );

  const stopPhysicsLoop = useCallback(() => {
    if (rafIdRef.current !== 0) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
    loopProbe(physicsProbeKey).setActive(false);
    lastTickTimeRef.current = -1;
  }, []);

  const snapAllToRest = useCallback(() => {
    const cards = ensureCardsInitialized();
    const fanScale = fanScaleRef.current;
    const currentOrder = orderRef.current;
    const hoveredIdx = hoveredCardIdxRef.current;
    const reduced = reducedMotionRef.current;

    for (let idx = 0; idx < count; idx++) {
      const depth = currentOrder.indexOf(idx);
      const slot = getSlotForDepth(depth === -1 ? count - 1 : depth);
      const hovered = depth === 0 && hoveredIdx === idx && !reduced;
      const card = cards[idx];
      card.mode = "rest";
      card.x = depth === 0 ? 0 : slot.tx * fanScale;
      card.y = depth === 0 ? (hovered ? -4 : 0) : slot.ty * fanScale;
      card.rot = slot.rotate;
      card.scale = hovered ? 1.004 : slot.scale;
      card.opacity = slot.opacity;
      card.veilOpacity = slot.veilOpacity;
      card.contentOpacity = slot.contentOpacity;
      card.vx = 0;
      card.vy = 0;
      card.vrot = 0;
      card.vscale = 0;
      writeCardDom(idx, card, depth);
    }
  }, [count, ensureCardsInitialized, writeCardDom]);

  const physicsTickRef = useRef<(now: number) => void>(() => {});

  const wakePhysics = useCallback(() => {
    // `?without=experience-deck` and `?freeze` (P0-05): no physics loop; the
    // cards snap to rest (the reduced-motion kinematics, hover kept).
    if (reducedMotionRef.current || isFrozen() || !layerEnabled("experience-deck")) {
      snapAllToRest();
      return;
    }
    if (document.hidden) return;
    if (rafIdRef.current === 0) {
      lastTickTimeRef.current = -1;
      rafIdRef.current = window.requestAnimationFrame((ts) =>
        physicsTickRef.current(ts),
      );
      loopProbe(physicsProbeKey).setActive(true);
    }
  }, [snapAllToRest]);

  // A layout effect, declared before the one that wakes the loop: the tick must be installed before the first frame can run
  // it. As a passive effect it could land after that frame; the empty placeholder then ran, the frame id stayed set, and the
  // loop was never rescheduled (the probe read "active" for good and card moves did not animate).
  useLayoutEffect(() => {
    const probe = loopProbe(physicsProbeKey);
    physicsTickRef.current = (now: number) => {
      const t0 = probe.begin();
      rafIdRef.current = 0;
      if (document.hidden) {
        lastTickTimeRef.current = -1;
        probe.setActive(false);
        probe.end(t0, false);
        return;
      }

      if (reducedMotionRef.current) {
        snapAllToRest();
        lastTickTimeRef.current = -1;
        probe.setActive(false);
        probe.end(t0, true);
        return;
      }

      const rawDt =
        lastTickTimeRef.current < 0
          ? 1 / 60
          : (now - lastTickTimeRef.current) / 1000;
      lastTickTimeRef.current = now;
      const dt = clamp(rawDt, 1 / 240, 0.05);

      const cards = ensureCardsInitialized();
      const currentOrder = orderRef.current;
      const fanScale = fanScaleRef.current;
      const hoveredIdx = hoveredCardIdxRef.current;

      let anyActive = false;

      for (let idx = 0; idx < count; idx++) {
        const card = cards[idx];
        const depth = currentOrder.indexOf(idx);

        if (card.mode === "drag") {
          anyActive = true;
          card.x = card.dragTargetX;
          card.y = card.dragTargetY;
          card.rot = card.dragTargetRot;
          const kDrag = 1 - Math.exp(-24 * dt);
          card.scale += (1.012 - card.scale) * kDrag;
          card.opacity = 1;
          card.veilOpacity += (0 - card.veilOpacity) * kDrag;
          card.contentOpacity = 1;
          writeCardDom(idx, card, depth);
          continue;
        }

        if (card.mode === "exit") {
          card.exitElapsed += dt;
          const dragFactor = Math.exp(-3.0 * dt);
          card.vx *= dragFactor;
          card.vy *= dragFactor;
          card.x += card.vx * dt;
          card.y += card.vy * dt;
          card.rot += card.vrot * dt;
          card.scale += (0.94 - card.scale) * (1 - Math.exp(-10 * dt));

          const u = clamp(card.exitElapsed / card.exitDuration, 0, 1);
          card.opacity = 1 - u * u;
          card.veilOpacity = 0;
          card.contentOpacity = 1;

          if (card.exitElapsed >= card.exitDuration) {
            const slot = getSlotForDepth(depth === -1 ? count - 1 : depth);
            card.mode = "rest";
            card.x = depth === 0 ? 0 : slot.tx * fanScale;
            card.y = depth === 0 ? 0 : slot.ty * fanScale;
            card.rot = slot.rotate;
            card.scale = slot.scale;
            card.vx = 0;
            card.vy = 0;
            card.vrot = 0;
            card.vscale = 0;
            card.opacity = 0;
            card.veilOpacity = slot.veilOpacity;
            card.contentOpacity = slot.contentOpacity;
            if (slot.opacity > 0.002) {
              anyActive = true;
            }
          } else {
            anyActive = true;
          }

          writeCardDom(idx, card, depth);
          continue;
        }

        // Rest mode: critically-damped semi-implicit Euler spring + exponential fade
        const slot = getSlotForDepth(depth === -1 ? count - 1 : depth);
        const hovered = depth === 0 && hoveredIdx === idx;
        const targetX = depth === 0 ? 0 : slot.tx * fanScale;
        const targetY = depth === 0 ? (hovered ? -4 : 0) : slot.ty * fanScale;
        const targetRot = slot.rotate;
        const targetScale = hovered ? 1.004 : slot.scale;
        const targetOp = slot.opacity;
        const targetVeil = slot.veilOpacity;
        const targetContent = slot.contentOpacity;

        const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
        const subDt = dt / steps;
        const fadeAlpha = 1 - Math.exp(-15 * subDt);

        for (let s = 0; s < steps; s++) {
          const ax = (targetX - card.x) * SPRING_K - card.vx * SPRING_C;
          const ay = (targetY - card.y) * SPRING_K - card.vy * SPRING_C;
          const arot = (targetRot - card.rot) * SPRING_K - card.vrot * SPRING_C;
          const ascale =
            (targetScale - card.scale) * SPRING_K - card.vscale * SPRING_C;

          card.vx += ax * subDt;
          card.vy += ay * subDt;
          card.vrot += arot * subDt;
          card.vscale += ascale * subDt;

          card.x += card.vx * subDt;
          card.y += card.vy * subDt;
          card.rot += card.vrot * subDt;
          card.scale += card.vscale * subDt;

          card.opacity += (targetOp - card.opacity) * fadeAlpha;
          card.veilOpacity += (targetVeil - card.veilOpacity) * fadeAlpha;
          card.contentOpacity +=
            (targetContent - card.contentOpacity) * fadeAlpha;
        }

        const settled =
          Math.abs(targetX - card.x) < 0.05 &&
          Math.abs(targetY - card.y) < 0.05 &&
          Math.abs(targetRot - card.rot) < 0.02 &&
          Math.abs(targetScale - card.scale) < 0.0005 &&
          Math.abs(targetOp - card.opacity) < 0.002 &&
          Math.abs(targetVeil - card.veilOpacity) < 0.002 &&
          Math.abs(targetContent - card.contentOpacity) < 0.002 &&
          Math.abs(card.vx) < 0.5 &&
          Math.abs(card.vy) < 0.5 &&
          Math.abs(card.vrot) < 0.2 &&
          Math.abs(card.vscale) < 0.002;

        if (settled) {
          card.x = targetX;
          card.y = targetY;
          card.rot = targetRot;
          card.scale = targetScale;
          card.opacity = targetOp;
          card.veilOpacity = targetVeil;
          card.contentOpacity = targetContent;
          card.vx = 0;
          card.vy = 0;
          card.vrot = 0;
          card.vscale = 0;
        } else {
          anyActive = true;
        }

        writeCardDom(idx, card, depth);
      }

      if (anyActive) {
        rafIdRef.current = window.requestAnimationFrame((ts) =>
          physicsTickRef.current(ts),
        );
      } else {
        lastTickTimeRef.current = -1;
        probe.setActive(false);
      }
      probe.end(t0, true);
    };
  }, [count, ensureCardsInitialized, snapAllToRest, writeCardDom]);

  useLayoutEffect(() => {
    orderRef.current = order;
    reducedMotionRef.current = prefersReducedMotion;
    fanScaleRef.current = getFanScale(window.innerWidth);
    const cards = ensureCardsInitialized();

    if (prefersReducedMotion) {
      stopPhysicsLoop();
      snapAllToRest();
      return;
    }

    // Write initial frame immediately before first paint if uninitialized, then let RAF spring handle transitions
    for (let idx = 0; idx < count; idx++) {
      const card = cards[idx];
      if (card.lastTransform === "") {
        writeCardDom(idx, card, order.indexOf(idx));
      }
    }
    wakePhysics();
  }, [
    count,
    ensureCardsInitialized,
    order,
    prefersReducedMotion,
    snapAllToRest,
    stopPhysicsLoop,
    wakePhysics,
    writeCardDom,
  ]);

  useEffect(() => {
    const onResize = () => {
      const nextScale = getFanScale(window.innerWidth);
      if (nextScale !== fanScaleRef.current) {
        fanScaleRef.current = nextScale;
        if (reducedMotionRef.current) {
          snapAllToRest();
        } else {
          wakePhysics();
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopPhysicsLoop();
      } else if (!reducedMotionRef.current) {
        wakePhysics();
      }
    };

    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stopPhysicsLoop();
    };
  }, [snapAllToRest, stopPhysicsLoop, wakePhysics]);

  const bringToFront = useCallback(
    (targetIdx: number) => {
      if (targetIdx < 0 || targetIdx >= count) return;
      const cards = ensureCardsInitialized();
      const drag = dragRef.current;

      if (drag.active && drag.cardIdx >= 0) {
        cards[drag.cardIdx].mode = "rest";
        drag.active = false;
        drag.pointerId = null;
        drag.cardIdx = -1;
        drag.moved = false;
      }

      if (cards[targetIdx].mode === "exit") {
        cards[targetIdx].mode = "rest";
        cards[targetIdx].vx = 0;
        cards[targetIdx].vy = 0;
        cards[targetIdx].vrot = 0;
      }

      const currentFront = orderRef.current[0];
      if (currentFront === targetIdx) {
        wakePhysics();
        return;
      }

      hoveredCardIdxRef.current = -1;
      const nextOrder = buildCyclicOrder(targetIdx, count);
      orderRef.current = nextOrder;
      setOrder(nextOrder);

      if (reducedMotionRef.current) {
        snapAllToRest();
      } else {
        wakePhysics();
      }
    },
    [count, ensureCardsInitialized, snapAllToRest, wakePhysics],
  );

  const sendFrontToBack = useCallback(
    (release?: { vx: number; vy: number }) => {
      if (count <= 1) return;
      hoveredCardIdxRef.current = -1;

      const cards = ensureCardsInitialized();
      const prev = orderRef.current;
      const departingIdx = prev[0];
      const nextOrder = [...prev.slice(1), departingIdx];
      orderRef.current = nextOrder;
      setOrder(nextOrder);

      if (reducedMotionRef.current) {
        snapAllToRest();
        return;
      }

      const card = cards[departingIdx];
      card.mode = "exit";
      card.exitElapsed = 0;
      card.exitZ = 30 + ++exitZSeqRef.current;

      if (release) {
        const dirX =
          Math.abs(release.vx) > 180
            ? Math.sign(release.vx)
            : Math.abs(card.x) > 10
              ? Math.sign(card.x)
              : -1;
        const launchSpeed = clamp(
          Math.max(Math.abs(release.vx), 920),
          920,
          2200,
        );
        card.vx = dirX * launchSpeed;
        card.vy = clamp(release.vy * 0.45 + 140, -450, 520);
        card.vrot = dirX * clamp(launchSpeed * 0.025, 18, 48);
        card.exitDuration = 0.22;
      } else {
        card.vx = -980;
        card.vy = 180;
        card.vrot = -28;
        card.exitDuration = 0.24;
      }

      wakePhysics();
    },
    [count, ensureCardsInitialized, snapAllToRest, wakePhysics],
  );

  const sendFrontToBackRef = useRef(sendFrontToBack);
  const wakePhysicsRef = useRef(wakePhysics);
  const ensureCardsRef = useRef(ensureCardsInitialized);

  useEffect(() => {
    sendFrontToBackRef.current = sendFrontToBack;
    wakePhysicsRef.current = wakePhysics;
    ensureCardsRef.current = ensureCardsInitialized;
  }, [sendFrontToBack, wakePhysics, ensureCardsInitialized]);

  // Native touch gesture listener: 0-jump lock offset, smoothed velocity, & touch-pan-y preservation
  useEffect(() => {
    const deckEl = deckRef.current;
    if (!deckEl) return;

    const touchState = {
      active: false,
      touchId: -1,
      cardIdx: -1,
      startX: 0,
      startY: 0,
      lockX: 0,
      lockY: 0,
      originX: 0,
      originY: 0,
      lastX: 0,
      lastY: 0,
      lastTime: 0,
      vx: 0,
      vy: 0,
      dragX: 0,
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
      if (!frontEl || !target || target.closest("a") || !frontEl.contains(target)) {
        return;
      }

      const t = e.touches[0];
      touchState.active = true;
      touchState.touchId = t.identifier;
      touchState.cardIdx = frontIdx;
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.lockX = t.clientX;
      touchState.lockY = t.clientY;
      touchState.originX = 0;
      touchState.originY = 0;
      touchState.lastX = t.clientX;
      touchState.lastY = t.clientY;
      touchState.lastTime = e.timeStamp;
      touchState.vx = 0;
      touchState.vy = 0;
      touchState.dragX = 0;
      touchState.intent = "none";
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchState.active || touchState.intent === "vertical") return;
      const t = findTrackedTouch(e.touches);
      if (!t) return;

      const dtSec = clamp((e.timeStamp - touchState.lastTime) / 1000, 0.004, 0.08);
      const instVx = (t.clientX - touchState.lastX) / dtSec;
      const instVy = (t.clientY - touchState.lastY) / dtSec;
      touchState.vx += (instVx - touchState.vx) * 0.45;
      touchState.vy += (instVy - touchState.vy) * 0.45;
      touchState.lastX = t.clientX;
      touchState.lastY = t.clientY;
      touchState.lastTime = e.timeStamp;

      const rawDx = t.clientX - touchState.startX;
      const rawDy = t.clientY - touchState.startY;
      const cards = ensureCardsRef.current();
      const card = cards[touchState.cardIdx];
      if (!card) return;

      if (touchState.intent === "none") {
        if (Math.hypot(rawDx, rawDy) < 5) return;
        if (Math.abs(rawDy) > Math.abs(rawDx) * 1.15) {
          touchState.intent = "vertical";
          touchState.active = false;
          return;
        }

        touchState.intent = "horizontal";
        touchState.lockX = t.clientX;
        touchState.lockY = t.clientY;
        touchState.originX = card.x;
        touchState.originY = card.y;
        hoveredCardIdxRef.current = -1;

        card.mode = "drag";
        card.dragTargetX = touchState.originX;
        card.dragTargetY = touchState.originY;
        card.dragTargetRot = card.rot;
        wakePhysicsRef.current();
      }

      if (touchState.intent === "horizontal") {
        const dragX = touchState.originX + (t.clientX - touchState.lockX);
        const dragY = touchState.originY + (t.clientY - touchState.lockY) * 0.22;
        const dragRot = reducedMotionRef.current
          ? 0
          : clamp(dragX * 0.055, -14, 14);
        touchState.dragX = dragX;

        card.mode = "drag";
        card.dragTargetX = dragX;
        card.dragTargetY = dragY;
        card.dragTargetRot = dragRot;
        wakePhysicsRef.current();
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (!touchState.active) return;
      const t = findTrackedTouch(e.changedTouches);
      if (!t) return;

      const { intent, cardIdx, dragX, lastTime } = touchState;
      let { vx, vy } = touchState;
      touchState.active = false;
      touchState.touchId = -1;
      touchState.cardIdx = -1;

      if (intent !== "horizontal") return;

      suppressClickUntilRef.current = e.timeStamp + 450;
      if (e.timeStamp - lastTime > 90) {
        vx = 0;
        vy = 0;
      }

      const isCancel = e.type === "touchcancel";
      const shouldFlick = isCancel
        ? Math.abs(dragX) > 56 || (Math.abs(vx) > 450 && Math.abs(dragX) > 28)
        : Math.abs(dragX) > 48 || (Math.abs(vx) > 360 && Math.abs(dragX) > 18);

      if (shouldFlick) {
        sendFrontToBackRef.current({ vx, vy });
      } else {
        const cards = ensureCardsRef.current();
        const card = cards[cardIdx];
        if (card) {
          card.mode = "rest";
          card.vx = clamp(vx * 0.25, -500, 500);
          card.vy = clamp(vy * 0.25, -400, 400);
          wakePhysicsRef.current();
        }
      }
    };

    deckEl.addEventListener("touchstart", onTouchStart, { passive: true });
    // Passive: the deck and its cards are `touch-pan-y`, so a horizontal drag is never a browser
    // scroll and needs no preventDefault. A blocking handler would make the first vertical
    // swipe over the deck wait for the main thread before the page starts scrolling.
    deckEl.addEventListener("touchmove", onTouchMove, { passive: true });
    deckEl.addEventListener("touchend", onTouchEndOrCancel, { passive: true });
    deckEl.addEventListener("touchcancel", onTouchEndOrCancel, { passive: true });

    return () => {
      deckEl.removeEventListener("touchstart", onTouchStart);
      deckEl.removeEventListener("touchmove", onTouchMove);
      deckEl.removeEventListener("touchend", onTouchEndOrCancel);
      deckEl.removeEventListener("touchcancel", onTouchEndOrCancel);
    };
  }, []);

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

    const drag = dragRef.current;
    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.cardIdx = cardIdx;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.lockX = e.clientX;
    drag.lockY = e.clientY;
    drag.originX = 0;
    drag.originY = 0;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.lastTime = e.timeStamp;
    drag.vx = 0;
    drag.vy = 0;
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

    const dtSec = clamp((e.timeStamp - drag.lastTime) / 1000, 0.004, 0.08);
    const instVx = (e.clientX - drag.lastX) / dtSec;
    const instVy = (e.clientY - drag.lastY) / dtSec;
    drag.vx += (instVx - drag.vx) * 0.45;
    drag.vy += (instVy - drag.vy) * 0.45;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.lastTime = e.timeStamp;

    const rawDx = e.clientX - drag.startX;
    const rawDy = e.clientY - drag.startY;
    const cards = ensureCardsInitialized();
    const card = cards[cardIdx];
    if (!card) return;

    if (!drag.moved) {
      if (Math.hypot(rawDx, rawDy) < 5) return;
      drag.moved = true;
      drag.lockX = e.clientX;
      drag.lockY = e.clientY;
      drag.originX = card.x;
      drag.originY = card.y;
      hoveredCardIdxRef.current = -1;
    }

    const dragX = drag.originX + (e.clientX - drag.lockX);
    const dragY = drag.originY + (e.clientY - drag.lockY);
    const dragRot = prefersReducedMotion ? 0 : clamp(dragX * 0.055, -14, 14);

    card.mode = "drag";
    card.dragTargetX = dragX;
    card.dragTargetY = dragY;
    card.dragTargetRot = dragRot;
    wakePhysics();
  };

  const finishCardDrag = (
    cardIdx: number,
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    if (e.pointerType === "touch") return;
    const drag = dragRef.current;
    if (!drag.active || drag.cardIdx !== cardIdx) return;

    const { moved, lastTime, pointerId } = drag;
    let { vx, vy } = drag;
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
    if (e.timeStamp - lastTime > 90) {
      vx = 0;
      vy = 0;
    }

    const cards = ensureCardsInitialized();
    const card = cards[cardIdx];
    const dragX = card ? card.dragTargetX : 0;
    const dragY = card ? card.dragTargetY : 0;
    const dist = Math.hypot(dragX, dragY);
    const speed = Math.hypot(vx, vy);

    const shouldFlick =
      !cancelled &&
      (Math.abs(dragX) > 68 ||
        Math.abs(dragY) > 62 ||
        (speed > 420 && dist > 24));

    if (shouldFlick) {
      sendFrontToBack({ vx, vy });
      return;
    }

    if (card) {
      card.mode = "rest";
      card.vx = clamp(vx * 0.25, -500, 500);
      card.vy = clamp(vy * 0.25, -400, 400);
      wakePhysics();
    }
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

          {/* Right (~60%): GPU-Composited Damped-Spring Archival Career Dossier Deck */}
          <div className="flex min-w-0 items-center justify-center pt-10 pr-7 sm:pt-16 sm:pr-14 lg:justify-end lg:pt-[76px] lg:pr-[68px]">
            <div
              ref={deckRef}
              className="relative h-[310px] w-full max-w-[516px] touch-pan-y sm:h-[368px]"
            >
              <div
                aria-label="Career dossier deck — click or drag front card to cycle"
                className="pointer-events-none relative h-full w-full"
              >
                {protoExperiences.map((exp, idx) => {
                  const depth = order.indexOf(idx);
                  const isFront = depth === 0;
                  const slot = getSlotForDepth(depth);
                  const isInteractive = depth <= 5 && slot.opacity > 0;

                  return (
                    <div
                      key={exp.company}
                      ref={(el) => {
                        cardRefs.current[idx] = el;
                      }}
                      data-perf-null="experience-deck"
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
                          hoveredCardIdxRef.current = idx;
                          wakePhysics();
                        }
                      }}
                      onPointerLeave={() => {
                        if (hoveredCardIdxRef.current === idx) {
                          hoveredCardIdxRef.current = -1;
                          wakePhysics();
                        }
                      }}
                      onPointerDown={(e) =>
                        handleCardPointerDown(idx, isFront, e)
                      }
                      onPointerMove={(e) => handleCardPointerMove(idx, e)}
                      onPointerUp={(e) => finishCardDrag(idx, e, false)}
                      onPointerCancel={(e) => finishCardDrag(idx, e, true)}
                      onClick={(e) => handleCardClick(idx, isFront, e)}
                      onKeyDown={(e) => handleCardKeyDown(isFront, e)}
                      className={`absolute inset-0 select-none rounded-[3px] border border-black/12 p-6 text-left transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215] sm:p-10 data-[deck-depth=0]:z-20 data-[deck-depth=1]:z-[19] data-[deck-depth=2]:z-[18] data-[deck-depth=3]:z-[17] data-[deck-depth=4]:z-[16] data-[deck-depth=5]:z-[15] data-[deck-depth=6]:z-[14] ${
                        isInteractive
                          ? isFront
                            ? "pointer-events-auto cursor-grab touch-pan-y active:cursor-grabbing"
                            : "pointer-events-auto cursor-pointer touch-pan-y"
                          : "pointer-events-none"
                      }`}
                      style={{
                        backgroundColor: "#FFFFFF",
                        boxShadow: CARD_STATIC_SHADOW,
                        backfaceVisibility: "hidden",
                        willChange: "transform, opacity",
                        contain: "layout style paint",
                      }}
                    >
                      {/* Warm kozo archival paper depth tint — pure GPU opacity, zero repaint */}
                      <div
                        ref={(el) => {
                          veilRefs.current[idx] = el;
                        }}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[3px] bg-[#E8E2D4]"
                      />

                      <div
                        ref={(el) => {
                          contentRefs.current[idx] = el;
                        }}
                        className="relative z-10 h-full w-full"
                      >
                        <DossierCardBody exp={exp} isFront={isFront} />
                      </div>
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
