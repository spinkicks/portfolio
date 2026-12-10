"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { protoAwards, type ProtoAward } from "../../studio/studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const SPRING_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SLOT_TRANSITION = `transform 520ms ${SPRING_EASE}`;
const DRAG_SPRING_BACK_TRANSITION = `transform 540ms ${SPRING_EASE}, box-shadow 440ms ${SPRING_EASE}, border-color 360ms ${SPRING_EASE}`;

const SHADOW_REST =
  "0 18px 40px -16px rgba(34, 28, 18, 0.14), 0 6px 16px -6px rgba(34, 28, 18, 0.08), 0 1px 2px rgba(34, 28, 18, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.92)";
const SHADOW_HOVER =
  "0 34px 72px -18px rgba(28, 22, 14, 0.22), 0 14px 28px -10px rgba(28, 22, 14, 0.11), 0 1px 3px rgba(28, 22, 14, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.96)";
const SHADOW_LOCKED =
  "0 42px 86px -18px rgba(24, 19, 12, 0.25), 0 18px 36px -10px rgba(24, 19, 12, 0.12), 0 1px 3px rgba(24, 19, 12, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.98)";
const SHADOW_DRAGGING =
  "0 48px 94px -16px rgba(24, 19, 12, 0.28), 0 20px 40px -10px rgba(24, 19, 12, 0.14), 0 2px 4px rgba(24, 19, 12, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.98)";

type SealVariant = "fintech-gold" | "synovate-cinnabar" | "eagle-obsidian" | "civic-gold";

interface FanPose {
  baseX: number;
  baseY: number;
  baseRotate: number;
  baseZ: number;
  mobileRotate: number;
  paperBg: string;
  seal: SealVariant;
  accentDot: string;
}

const FAN_POSES: readonly FanPose[] = [
  {
    baseX: -414,
    baseY: 22,
    baseRotate: -7,
    baseZ: 10,
    mobileRotate: -1.4,
    paperBg: "linear-gradient(155deg, #FFFFFF 0%, #FDFCF8 58%, #F8F5EC 100%)",
    seal: "fintech-gold",
    accentDot: "#AE8436",
  },
  {
    baseX: -138,
    baseY: -6,
    baseRotate: -2.5,
    baseZ: 11,
    mobileRotate: 1.1,
    paperBg: "linear-gradient(155deg, #FFFEFC 0%, #FCFBF6 58%, #F7F3EA 100%)",
    seal: "synovate-cinnabar",
    accentDot: "#A93B26",
  },
  {
    baseX: 138,
    baseY: -5,
    baseRotate: 3,
    baseZ: 12,
    mobileRotate: -1.1,
    paperBg: "linear-gradient(155deg, #FFFFFF 0%, #FDFBF7 58%, #F7F4EC 100%)",
    seal: "eagle-obsidian",
    accentDot: "#202228",
  },
  {
    baseX: 414,
    baseY: 24,
    baseRotate: 7.5,
    baseZ: 13,
    mobileRotate: 1.4,
    paperBg: "linear-gradient(155deg, #FEFDFA 0%, #FBF9F2 58%, #F5F1E6 100%)",
    seal: "civic-gold",
    accentDot: "#B58C3B",
  },
] as const;

const SCOPED_CSS = `
.a3-tabletop-stage {
  --fan-scale: 0.62;
  --push-scale: 0.62;
}

@media (min-width: 1024px) {
  .a3-tabletop-stage {
    --fan-scale: 0.8;
    --push-scale: 0.78;
  }
}

@media (min-width: 1280px) {
  .a3-tabletop-stage {
    --fan-scale: 0.9;
    --push-scale: 0.88;
  }
}

@media (min-width: 1420px) {
  .a3-tabletop-stage {
    --fan-scale: 1;
    --push-scale: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .a3-card-slot,
  .a3-certificate-body {
    transition-duration: 0.01ms !important;
  }
}
`;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function softDamp(delta: number, maxTravel: number): number {
  return maxTravel * Math.tanh(delta / maxTravel);
}

function getFanPose(index: number): FanPose {
  return FAN_POSES[index % FAN_POSES.length];
}

function EmbossedSeal({
  variant,
  isFocused,
}: {
  variant: SealVariant;
  isFocused: boolean;
}) {
  const sealShadow = isFocused
    ? "drop-shadow(0 3px 5px rgba(28, 22, 14, 0.2))"
    : "drop-shadow(0 1.5px 2.5px rgba(28, 22, 14, 0.16))";

  if (variant === "fintech-gold") {
    return (
      <svg
        width="38"
        height="38"
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
        className="shrink-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          filter: sealShadow,
          transform: isFocused ? "scale(1.04)" : "scale(1)",
        }}
      >
        <defs>
          <linearGradient
            id="a3-seal-gold-foil"
            x1="5"
            y1="4"
            x2="35"
            y2="36"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#E6CC8E" />
            <stop offset="48%" stopColor="#BC9243" />
            <stop offset="100%" stopColor="#8A6421" />
          </linearGradient>
          <linearGradient
            id="a3-seal-gold-inner"
            x1="10"
            y1="9"
            x2="30"
            y2="31"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#F5E5B8" />
            <stop offset="100%" stopColor="#9A7228" />
          </linearGradient>
        </defs>
        {/* Fluted architectural gold foil medallion */}
        <path
          d="M20 2.6L22.6 4.4L25.7 3.7L27.5 6.3L30.7 6.8L31.4 9.9L34.2 11.6L33.7 14.8L35.7 17.3L34.1 20L35.7 22.7L33.7 25.2L34.2 28.4L31.4 30.1L30.7 33.2L27.5 33.7L25.7 36.3L22.6 35.6L20 37.4L17.4 35.6L14.3 36.3L12.5 33.7L9.3 33.2L8.6 30.1L5.8 28.4L6.3 25.2L4.3 22.7L5.9 20L4.3 17.3L6.3 14.8L5.8 11.6L8.6 9.9L9.3 6.8L12.5 6.3L14.3 3.7L17.4 4.4L20 2.6Z"
          fill="url(#a3-seal-gold-foil)"
        />
        <circle
          cx="20"
          cy="20"
          r="13.2"
          stroke="url(#a3-seal-gold-inner)"
          strokeWidth="0.85"
          fill="none"
          opacity="0.85"
        />
        <circle
          cx="20"
          cy="20"
          r="10.8"
          stroke="#FFF5DA"
          strokeWidth="0.6"
          fill="none"
          opacity="0.48"
        />
        {/* Faceted 4-point diamond compass mark */}
        <path
          d="M20 11.6L22.5 17.5L28.4 20L22.5 22.5L20 28.4L17.5 22.5L11.6 20L17.5 17.5L20 11.6Z"
          stroke="#FFF8E6"
          strokeWidth="1.05"
          strokeLinejoin="round"
          fill="rgba(255, 248, 230, 0.14)"
        />
        <circle cx="20" cy="20" r="1.4" fill="#FFF8E6" />
      </svg>
    );
  }

  if (variant === "synovate-cinnabar") {
    return (
      <svg
        width="38"
        height="38"
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
        className="shrink-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          filter: sealShadow,
          transform: isFocused ? "scale(1.04)" : "scale(1)",
        }}
      >
        <defs>
          <radialGradient
            id="a3-seal-cinnabar-wax"
            cx="36%"
            cy="30%"
            r="72%"
            gradientUnits="objectBoundingBox"
          >
            <stop offset="0%" stopColor="#D4664D" />
            <stop offset="52%" stopColor="#A83B26" />
            <stop offset="100%" stopColor="#772213" />
          </radialGradient>
        </defs>
        {/* Hand-pressed cinnabar wax silhouette */}
        <path
          d="M20.3 3.2C25.2 3.1 29.8 4.9 32.9 8.2C35.8 11.3 37 15.6 36.7 20.1C36.4 24.8 34.7 29.5 31.3 32.8C27.9 36 23.6 37 19.2 36.8C14.4 36.6 9.8 34.8 6.8 31.3C3.9 28 2.9 23.6 3.3 19C3.7 14.3 5.5 9.7 9 6.7C12.2 4 16.2 3.3 20.3 3.2Z"
          fill="url(#a3-seal-cinnabar-wax)"
        />
        <circle
          cx="20"
          cy="20"
          r="12.4"
          stroke="#F8E7D3"
          strokeWidth="0.9"
          opacity="0.58"
        />
        <circle
          cx="20"
          cy="20"
          r="10.4"
          stroke="#6A1C0F"
          strokeWidth="0.7"
          opacity="0.5"
        />
        {/* 8-point minimal radial aperture starburst */}
        <path
          d="M20 11.8V15.4M20 24.6V28.2M11.8 20H15.4M24.6 20H28.2M14.2 14.2L16.7 16.7M23.3 23.3L25.8 25.8M25.8 14.2L23.3 16.7M16.7 23.3L14.2 25.8"
          stroke="#FAECDA"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <circle
          cx="20"
          cy="20"
          r="2.9"
          stroke="#FAECDA"
          strokeWidth="1.05"
          fill="rgba(250, 236, 218, 0.14)"
        />
      </svg>
    );
  }

  if (variant === "eagle-obsidian") {
    return (
      <svg
        width="38"
        height="38"
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
        className="shrink-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          filter: sealShadow,
          transform: isFocused ? "scale(1.04)" : "scale(1)",
        }}
      >
        <defs>
          <linearGradient
            id="a3-seal-obsidian"
            x1="6"
            y1="5"
            x2="34"
            y2="36"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#3B3E47" />
            <stop offset="50%" stopColor="#1E2026" />
            <stop offset="100%" stopColor="#0E1014" />
          </linearGradient>
        </defs>
        {/* Precision obsidian architectural crest */}
        <circle cx="20" cy="20" r="16.4" fill="url(#a3-seal-obsidian)" />
        <circle
          cx="20"
          cy="20"
          r="13.6"
          stroke="#E8E3D8"
          strokeWidth="0.75"
          opacity="0.52"
        />
        {/* Cardinal compass ticks */}
        <path
          d="M20 6.4V8.5M20 31.5V33.6M6.4 20H8.5M31.5 20H33.6"
          stroke="#E8E3D8"
          strokeWidth="0.85"
          strokeLinecap="round"
          opacity="0.65"
        />
        {/* Minimal twin-chevron eagle wings + keystone star */}
        <path
          d="M12.2 21.8L20 15.2L27.8 21.8"
          stroke="#F4EFE4"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M14.8 25.4L20 20.8L25.2 25.4"
          stroke="#F4EFE4"
          strokeWidth="1.05"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.78"
        />
        <path d="M20 11.4L21.5 13.1L20 14.8L18.5 13.1L20 11.4Z" fill="#F4EFE4" />
      </svg>
    );
  }

  return (
    <svg
      width="38"
      height="38"
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="shrink-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        filter: sealShadow,
        transform: isFocused ? "scale(1.04)" : "scale(1)",
      }}
    >
      <defs>
        <linearGradient
          id="a3-seal-civic-gold"
          x1="7"
          y1="5"
          x2="34"
          y2="36"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#EAD296" />
          <stop offset="52%" stopColor="#C29948" />
          <stop offset="100%" stopColor="#8E6822" />
        </linearGradient>
      </defs>
      {/* Sovereign champagne-gold medallion */}
      <circle cx="20" cy="20" r="16.4" fill="url(#a3-seal-civic-gold)" />
      <circle
        cx="20"
        cy="20"
        r="13.8"
        stroke="#FFF6DF"
        strokeWidth="0.75"
        strokeDasharray="1.4 2.1"
        opacity="0.72"
      />
      {/* Minimal symmetrical laurel arcs */}
      <path
        d="M15.6 27.6C12.2 25.4 10.8 21.1 12.1 17.1C12.7 15.2 13.9 13.6 15.5 12.5"
        stroke="#FFF8E8"
        strokeWidth="1.05"
        strokeLinecap="round"
      />
      <path
        d="M24.4 27.6C27.8 25.4 29.2 21.1 27.9 17.1C27.3 15.2 26.1 13.6 24.5 12.5"
        stroke="#FFF8E8"
        strokeWidth="1.05"
        strokeLinecap="round"
      />
      {/* Crisp 5-point civic honor star */}
      <path
        d="M20 13.5L21.55 17.6L25.9 17.8L22.5 20.5L23.65 24.7L20 22.3L16.35 24.7L17.5 20.5L14.1 17.8L18.45 17.6L20 13.5Z"
        fill="#FFF8E8"
      />
    </svg>
  );
}

interface CertificateContentProps {
  award: ProtoAward;
  pose: FanPose;
  isHighlighted: boolean;
  isLocked: boolean;
  isMuted?: boolean;
}

function CertificateContent({
  award,
  pose,
  isHighlighted,
  isLocked,
  isMuted = false,
}: CertificateContentProps) {
  return (
    <div className="relative flex h-full min-h-[256px] w-full flex-col justify-between p-7 md:min-h-[268px] md:p-8">
      {/* Subtle letterpress inset hairline frame */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[10px] rounded-[2px] border transition-colors duration-400"
        style={{
          borderColor: isLocked
            ? "rgba(17, 18, 21, 0.12)"
            : isHighlighted
              ? "rgba(17, 18, 21, 0.095)"
              : "rgba(17, 18, 21, 0.065)",
        }}
      />

      {/* Delicate corner registration ticks */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[10px] top-[10px] h-[6px] w-[6px] border-l border-t border-[#111215]/20"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-[10px] top-[10px] h-[6px] w-[6px] border-r border-t border-[#111215]/20"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[10px] left-[10px] h-[6px] w-[6px] border-b border-l border-[#111215]/20"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[10px] right-[10px] h-[6px] w-[6px] border-b border-r border-[#111215]/20"
      />

      <div
        className="relative flex h-full flex-1 flex-col justify-between transition-opacity duration-400 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ opacity: isMuted ? 0.68 : 1 }}
      >
        {/* Top row: Embossed vector wax/foil seal + Year anchored left so every seal shines at rest */}
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <EmbossedSeal variant={pose.seal} isFocused={isHighlighted} />
            <span aria-hidden="true" className="h-4 w-px bg-[#111215]/12" />
            <span
              className="text-[12px] leading-none tracking-[0.14em] text-[#66625B] tabular-nums"
              style={{ fontFamily: FONT_SANS }}
            >
              {award.year}
            </span>
          </div>

          {/* Quiet archival spotlight dot only when locked upright */}
          <span
            aria-hidden="true"
            className="h-[6px] w-[6px] shrink-0 rounded-full transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              backgroundColor: pose.accentDot,
              opacity: isLocked ? 0.92 : 0,
              transform: isLocked ? "scale(1)" : "scale(0.5)",
            }}
          />
        </div>

        {/* Middle: Upright Cormorant certificate title */}
        <div className="relative my-auto py-6">
          <h3
            className="text-balance text-[25px] leading-[1.12] tracking-[-0.018em] text-[#111215] md:text-[26.5px]"
            style={{
              fontFamily: FONT_SERIF,
              fontWeight: 500,
              fontStyle: "normal",
              fontVariantNumeric: "lining-nums",
            }}
          >
            {award.title}
          </h3>
        </div>

        {/* Bottom: Fine archival hairline + crisp Issuer */}
        <div className="relative">
          <div
            aria-hidden="true"
            className="h-px w-full transition-colors duration-400"
            style={{
              backgroundColor: isHighlighted
                ? "rgba(17, 18, 21, 0.16)"
                : "rgba(17, 18, 21, 0.095)",
            }}
          />
          <p
            className="mt-3.5 text-[13px] leading-[1.4] tracking-[0.004em] text-[#5B5851]"
            style={{ fontFamily: FONT_SANS }}
          >
            {award.issuer}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function AwardsP3DraggableScatter() {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [lockedIdx, setLockedIdx] = useState<number | null>(null);
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const bodyRefs = useRef<(HTMLDivElement | null)[]>([]);
  const suppressClickTimerRef = useRef<number | null>(null);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    cardIdx: number;
    startX: number;
    startY: number;
    moved: boolean;
    suppressNextClick: boolean;
  }>({
    active: false,
    pointerId: null,
    cardIdx: -1,
    startX: 0,
    startY: 0,
    moved: false,
    suppressNextClick: false,
  });

  // Escape releases any locked spotlight certificate
  useEffect(() => {
    if (lockedIdx === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLockedIdx(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lockedIdx]);

  // Cleanup click-suppression timer on unmount
  useEffect(() => {
    return () => {
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, []);

  const clearSuppressTimer = useCallback(() => {
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
  }, []);

  const handleCardPointerDown = (
    idx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const drag = dragRef.current;
    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.cardIdx = idx;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.moved = false;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without an active capture target
    }
  };

  const handleCardPointerMove = (
    idx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragRef.current;
    if (!drag.active || drag.cardIdx !== idx) return;

    const rawDx = e.clientX - drag.startX;
    const rawDy = e.clientY - drag.startY;

    if (!drag.moved && Math.hypot(rawDx, rawDy) > 5) {
      drag.moved = true;
      setDraggingIdx(idx);
    }

    if (drag.moved) {
      const body = bodyRefs.current[idx];
      if (!body) return;
      const dampedX = softDamp(rawDx, 136);
      const dampedY = softDamp(rawDy, 96);
      const tiltDeg = clamp(dampedX * 0.045, -6, 6);

      body.style.transition = "none";
      body.style.transform = `translate3d(${dampedX.toFixed(1)}px, ${dampedY.toFixed(
        1,
      )}px, 0) rotate(${tiltDeg.toFixed(2)}deg) scale(1.015)`;
    }
  };

  const finishCardDrag = (
    idx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragRef.current;
    if (!drag.active || drag.cardIdx !== idx) return;

    const { moved, pointerId } = drag;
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
    clearSuppressTimer();
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickTimerRef.current = null;
      dragRef.current.suppressNextClick = false;
    }, 90);

    const body = bodyRefs.current[idx];
    if (body) {
      body.style.transition = DRAG_SPRING_BACK_TRANSITION;
      body.style.transform = "translate3d(0px, 0px, 0px) rotate(0deg) scale(1)";
    }

    setDraggingIdx(null);
  };

  const handleCardClick = (idx: number, e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (dragRef.current.suppressNextClick) {
      dragRef.current.suppressNextClick = false;
      clearSuppressTimer();
      return;
    }
    setLockedIdx((prev) => (prev === idx ? null : idx));
  };

  const handleCardKeyDown = (
    idx: number,
    e: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setLockedIdx((prev) => (prev === idx ? null : idx));
    } else if (e.key === "Escape") {
      e.preventDefault();
      setLockedIdx(null);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = (idx + 1) % protoAwards.length;
      slotRefs.current[next]?.focus();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = (idx - 1 + protoAwards.length) % protoAwards.length;
      slotRefs.current[prev]?.focus();
    }
  };

  const handleBackdropClick = () => {
    if (lockedIdx !== null) {
      setLockedIdx(null);
    }
  };

  // Spotlight priority: active drag -> locked spotlight -> pointer hover -> keyboard focus
  const activeIdx =
    draggingIdx !== null
      ? draggingIdx
      : lockedIdx !== null
        ? lockedIdx
        : hoveredIdx !== null
          ? hoveredIdx
          : focusedIdx;

  return (
    <section
      aria-label="Recognition"
      onClick={handleBackdropClick}
      className="relative flex min-h-screen w-full flex-col justify-center overflow-x-clip bg-[#F7F5F0] text-[#111215]"
    >
      <style>{SCOPED_CSS}</style>

      {/* Sunlit archival tabletop illumination */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(68% 54% at 50% 48%, rgba(255, 254, 250, 0.78) 0%, rgba(247, 245, 240, 0) 76%)",
        }}
      />

      <div className="relative mx-auto w-full max-w-[1320px] px-6 py-24 md:px-14">
        {/* Clean upright Harvey serif heading at top-left */}
        <h2
          className="text-[clamp(2.5rem,4.4vw,3.85rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
          style={{
            fontFamily: FONT_DISPLAY,
            fontWeight: 400,
            fontStyle: "normal",
          }}
        >
          Recognition
        </h2>

        {/* Desktop & Tablet: ReactBits BounceCards-Inspired Fanned Tabletop */}
        <div
          className="a3-tabletop-stage relative mt-14 hidden h-[390px] w-full items-center justify-center md:mt-[72px] md:flex"
          onPointerLeave={() => setHoveredIdx(null)}
        >
          {/* Soft ambient shadow cast onto the sunlit tabletop beneath the certificate fan */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-[62%] h-[116px] w-[min(92%,980px)] -translate-x-1/2 rounded-full"
            style={{
              background:
                "radial-gradient(ellipse at center, rgba(58, 46, 28, 0.085) 0%, rgba(58, 46, 28, 0.025) 52%, rgba(58, 46, 28, 0) 76%)",
            }}
          />

          {protoAwards.map((award, idx) => {
            const pose = getFanPose(idx);
            const isLocked = lockedIdx === idx;
            const isDragging = draggingIdx === idx;
            const isActive = activeIdx === idx;
            const isNeighborHoveredWhileLocked =
              lockedIdx !== null && !isLocked && hoveredIdx === idx;

            let pushX = 0;
            let pushY = 0;
            let pushRotate = 0;
            let scale = 1;
            let zIndex = pose.baseZ;

            if (activeIdx !== null) {
              if (isActive) {
                pushY = isLocked ? -22 : -18;
                scale = isLocked ? 1.055 : 1.04;
                zIndex = isDragging ? 60 : isLocked ? 50 : 40;
              } else {
                const dist = Math.abs(idx - activeIdx);
                const dir = idx < activeIdx ? -1 : 1;
                pushX = dir * (dist === 1 ? 96 : dist === 2 ? 80 : 68);
                pushY = isNeighborHoveredWhileLocked
                  ? -4
                  : dist === 1
                    ? 6
                    : 4;
                pushRotate =
                  dir * (dist === 1 ? 2.2 : dist === 2 ? 1.4 : 0.8);
                scale = isNeighborHoveredWhileLocked
                  ? 1
                  : lockedIdx !== null
                    ? 0.972
                    : 0.986;
                zIndex = isNeighborHoveredWhileLocked
                  ? 32
                  : pose.baseZ;
              }
            }

            const isMuted =
              lockedIdx !== null && !isLocked && !isNeighborHoveredWhileLocked;

            const targetRotate = isActive ? 0 : pose.baseRotate + pushRotate;
            const targetY = pose.baseY + pushY;
            const slotTransform = `translate3d(calc(${pose.baseX}px * var(--fan-scale) + ${pushX}px * var(--push-scale)), ${targetY}px, 0) rotate(${targetRotate}deg) scale(${scale})`;

            const cardShadow = isDragging
              ? SHADOW_DRAGGING
              : isLocked
                ? SHADOW_LOCKED
                : isActive || isNeighborHoveredWhileLocked
                  ? SHADOW_HOVER
                  : SHADOW_REST;

            const cardBorder = isLocked
              ? "rgba(17, 18, 21, 0.22)"
              : isActive || isNeighborHoveredWhileLocked
                ? "rgba(17, 18, 21, 0.16)"
                : "rgba(17, 18, 21, 0.11)";

            return (
              <div
                key={award.title}
                ref={(el) => {
                  slotRefs.current[idx] = el;
                }}
                role="button"
                tabIndex={0}
                aria-pressed={isLocked}
                aria-label={`${award.title}, ${award.issuer}, ${award.year}. ${
                  isLocked
                    ? "Focused in spotlight. Press Enter or Escape to release."
                    : "Click or press Enter to focus upright, or drag gently on tabletop."
                }`}
                data-award-card={award.title}
                data-award-index={idx}
                data-award-active={isActive ? "true" : "false"}
                data-award-locked={isLocked ? "true" : "false"}
                onPointerEnter={(e) => {
                  if (e.pointerType !== "touch") {
                    setHoveredIdx(idx);
                  }
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType !== "touch") {
                    setHoveredIdx((prev) => (prev === idx ? null : prev));
                  }
                }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible")) {
                    setFocusedIdx(idx);
                  }
                }}
                onBlur={() => {
                  setFocusedIdx((prev) => (prev === idx ? null : prev));
                }}
                onPointerDown={(e) => handleCardPointerDown(idx, e)}
                onPointerMove={(e) => handleCardPointerMove(idx, e)}
                onPointerUp={(e) => finishCardDrag(idx, e)}
                onPointerCancel={(e) => finishCardDrag(idx, e)}
                onClick={(e) => handleCardClick(idx, e)}
                onKeyDown={(e) => handleCardKeyDown(idx, e)}
                className={`a3-card-slot absolute left-1/2 top-1/2 -ml-[155px] -mt-[134px] w-[310px] min-h-[260px] select-none rounded-[3px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215] md:-ml-[170px] md:w-[340px] ${
                  isDragging
                    ? "cursor-grabbing touch-none"
                    : "cursor-grab touch-none"
                }`}
                style={{
                  transform: slotTransform,
                  zIndex,
                  transition: SLOT_TRANSITION,
                  willChange: "transform",
                  backfaceVisibility: "hidden",
                }}
              >
                <div
                  ref={(el) => {
                    bodyRefs.current[idx] = el;
                  }}
                  className="a3-certificate-body h-full w-full rounded-[3px]"
                  style={{
                    background: pose.paperBg,
                    border: `1px solid ${cardBorder}`,
                    boxShadow: cardShadow,
                    transition: DRAG_SPRING_BACK_TRANSITION,
                    willChange: "transform",
                    backfaceVisibility: "hidden",
                  }}
                >
                  <CertificateContent
                    award={award}
                    pose={pose}
                    isHighlighted={isActive || isNeighborHoveredWhileLocked}
                    isLocked={isLocked}
                    isMuted={isMuted}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Mobile (< 768px): Tactile stacked archival certificates with tap-to-straighten focus */}
        <div className="mt-12 flex flex-col items-center gap-6 md:hidden">
          {protoAwards.map((award, idx) => {
            const pose = getFanPose(idx);
            const isLocked = lockedIdx === idx;
            const mobileRot = isLocked ? 0 : pose.mobileRotate;

            return (
              <div
                key={award.title}
                role="button"
                tabIndex={0}
                aria-pressed={isLocked}
                aria-label={`${award.title}, ${award.issuer}, ${award.year}`}
                onClick={(e) => handleCardClick(idx, e)}
                onKeyDown={(e) => handleCardKeyDown(idx, e)}
                className="w-full max-w-[340px] min-h-[260px] cursor-pointer select-none rounded-[3px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215]"
                style={{
                  background: pose.paperBg,
                  border: `1px solid ${
                    isLocked
                      ? "rgba(17, 18, 21, 0.22)"
                      : "rgba(17, 18, 21, 0.11)"
                  }`,
                  boxShadow: isLocked ? SHADOW_LOCKED : SHADOW_REST,
                  transform: `translate3d(0, ${isLocked ? -6 : 0}px, 0) rotate(${mobileRot}deg) scale(${
                    isLocked ? 1.02 : 1
                  })`,
                  transition: `transform 460ms ${SPRING_EASE}, box-shadow 420ms ${SPRING_EASE}, border-color 320ms ${SPRING_EASE}`,
                }}
              >
                <CertificateContent
                  award={award}
                  pose={pose}
                  isHighlighted={isLocked}
                  isLocked={isLocked}
                />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
