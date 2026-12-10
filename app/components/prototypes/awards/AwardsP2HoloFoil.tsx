"use client";

import React, { useEffect, useRef } from "react";
import { protoAwards, type ProtoAward } from "../../studio/studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

const MAX_TILT_DEG = 12;

// Damped spring constants: tactile weighted archival plaque with subtle physical settle
const TILT_STIFFNESS = 195;
const TILT_DAMPING = 22;
const FOIL_STIFFNESS = 230;
const FOIL_DAMPING = 25;

type FoilStyle = React.CSSProperties & {
  [key: `--${string}`]: string;
};

interface SpringAxis {
  v: number;
  vel: number;
  target: number;
}

interface PlaqueSpringState {
  rx: SpringAxis;
  ry: SpringAxis;
  nx: SpringAxis;
  ny: SpringAxis;
  active: SpringAxis;
  rafId: number;
  lastTime: number;
  engaged: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function stepAxis(
  axis: SpringAxis,
  stiffness: number,
  damping: number,
  dt: number,
): void {
  const force = (axis.target - axis.v) * stiffness;
  const accel = force - axis.vel * damping;
  axis.vel += accel * dt;
  axis.v += axis.vel * dt;
}

function isAxisSettled(
  axis: SpringAxis,
  posEps: number,
  velEps: number,
): boolean {
  return (
    Math.abs(axis.target - axis.v) < posEps && Math.abs(axis.vel) < velEps
  );
}

/**
 * Four minimalist bespoke geometric hairline seals — museum hallmark engraving aesthetic.
 * Rendered cleanly at 42x42px with crisp hairline geometry and zero visual clutter.
 */
function AwardGeometricSeal({ index }: { index: number }) {
  switch (index) {
    case 0:
      // 1st Place, FinTech Hackathon — Precision Octagonal Prism & First-Order Monolith
      return (
        <svg
          width="42"
          height="42"
          viewBox="0 0 42 42"
          fill="none"
          aria-hidden="true"
          className="block"
        >
          <circle
            cx="21"
            cy="21"
            r="18.25"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeOpacity="0.42"
          />
          <polygon
            points="21,6.5 31.25,10.75 35.5,21 31.25,31.25 21,35.5 10.75,31.25 6.5,21 10.75,10.75"
            stroke="currentColor"
            strokeWidth="0.95"
            strokeOpacity="0.72"
          />
          <polygon
            points="21,11.25 30.75,21 21,30.75 11.25,21"
            stroke="#9E8961"
            strokeWidth="0.85"
            strokeOpacity="0.82"
          />
          <line
            x1="21"
            y1="15.25"
            x2="21"
            y2="26.75"
            stroke="currentColor"
            strokeWidth="1.05"
            strokeOpacity="0.88"
          />
          <line
            x1="19.2"
            y1="15.75"
            x2="22.8"
            y2="15.75"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeOpacity="0.85"
          />
          <line
            x1="18.8"
            y1="26.5"
            x2="23.2"
            y2="26.5"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeOpacity="0.85"
          />
        </svg>
      );

    case 1:
      // Grand Prize, Synovate — Sovereign Astrolabe Faceted Star
      return (
        <svg
          width="42"
          height="42"
          viewBox="0 0 42 42"
          fill="none"
          aria-hidden="true"
          className="block"
        >
          <circle
            cx="21"
            cy="21"
            r="18.25"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeOpacity="0.42"
          />
          <circle
            cx="21"
            cy="21"
            r="14.25"
            stroke="currentColor"
            strokeWidth="0.7"
            strokeDasharray="1.5 2.75"
            strokeOpacity="0.46"
          />
          {/* Primary 4-point Sovereign Star */}
          <path
            d="M21 6.2 L23.5 18.5 L35.8 21 L23.5 23.5 L21 35.8 L18.5 23.5 L6.2 21 L18.5 18.5 Z"
            stroke="currentColor"
            strokeWidth="0.95"
            strokeLinejoin="miter"
            strokeOpacity="0.84"
          />
          {/* Secondary Diagonal Compass Rays */}
          <line
            x1="12.2"
            y1="12.2"
            x2="29.8"
            y2="29.8"
            stroke="#9E8961"
            strokeWidth="0.8"
            strokeOpacity="0.72"
          />
          <line
            x1="29.8"
            y1="12.2"
            x2="12.2"
            y2="29.8"
            stroke="#9E8961"
            strokeWidth="0.8"
            strokeOpacity="0.72"
          />
          <circle
            cx="21"
            cy="21"
            r="2.4"
            fill="#FBFAF6"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeOpacity="0.85"
          />
        </svg>
      );

    case 2:
      // Eagle Scout — Sculptural Pinion Chevron & Apex Crest
      return (
        <svg
          width="42"
          height="42"
          viewBox="0 0 42 42"
          fill="none"
          aria-hidden="true"
          className="block"
        >
          <circle
            cx="21"
            cy="21"
            r="18.25"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeOpacity="0.42"
          />
          {/* Ascending Geometric Pinion Chevrons */}
          <path
            d="M10.5 21.5 L21 12.2 L31.5 21.5"
            stroke="currentColor"
            strokeWidth="1"
            strokeOpacity="0.84"
          />
          <path
            d="M12.8 26.2 L21 18.8 L29.2 26.2"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeOpacity="0.64"
          />
          <path
            d="M15.8 30.4 L21 25.6 L26.2 30.4"
            stroke="#9E8961"
            strokeWidth="0.85"
            strokeOpacity="0.82"
          />
          {/* Central Meridian Axis & Apex Diamond */}
          <line
            x1="21"
            y1="8.5"
            x2="21"
            y2="32.8"
            stroke="currentColor"
            strokeWidth="0.75"
            strokeOpacity="0.42"
          />
          <polygon
            points="21,6.5 23.1,8.6 21,10.7 18.9,8.6"
            fill="#FBFAF6"
            stroke="#9E8961"
            strokeWidth="0.9"
          />
        </svg>
      );

    default:
      // President's Volunteer Service Award (Gold) — Concentric Harmonic Laurel Meridian
      return (
        <svg
          width="42"
          height="42"
          viewBox="0 0 42 42"
          fill="none"
          aria-hidden="true"
          className="block"
        >
          <circle
            cx="21"
            cy="21"
            r="18.25"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeOpacity="0.42"
          />
          <ellipse
            cx="21"
            cy="21"
            rx="13.5"
            ry="6.6"
            transform="rotate(-45 21 21)"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeOpacity="0.74"
          />
          <ellipse
            cx="21"
            cy="21"
            rx="13.5"
            ry="6.6"
            transform="rotate(45 21 21)"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeOpacity="0.74"
          />
          <circle
            cx="21"
            cy="21"
            r="7.4"
            stroke="#9E8961"
            strokeWidth="0.8"
            strokeOpacity="0.76"
          />
          <circle cx="21" cy="21" r="2.2" fill="#AE9562" fillOpacity="0.88" />
        </svg>
      );
  }
}

interface HoloFoilPlaqueProps {
  award: ProtoAward;
  index: number;
}

function HoloFoilPlaque({ award, index }: HoloFoilPlaqueProps) {
  const hostRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const reducedMotionRef = useRef(false);

  const springRef = useRef<PlaqueSpringState>({
    rx: { v: 0, vel: 0, target: 0 },
    ry: { v: 0, vel: 0, target: 0 },
    nx: { v: 0.5, vel: 0, target: 0.5 },
    ny: { v: 0.5, vel: 0, target: 0.5 },
    active: { v: 0, vel: 0, target: 0 },
    rafId: 0,
    lastTime: 0,
    engaged: false,
  });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener("change", onChange);

    const state = springRef.current;
    return () => {
      mq.removeEventListener("change", onChange);
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
    };
  }, []);

  const commitFrame = (
    rx: number,
    ry: number,
    nx: number,
    ny: number,
    active: number,
    isResting: boolean,
  ) => {
    const stage = stageRef.current;
    if (!stage) return;

    const clampedActive = clamp(active, 0, 1);

    if (isResting) {
      stage.style.transform =
        "perspective(950px) rotateX(0deg) rotateY(0deg) translateZ(0)";
      stage.style.boxShadow =
        "0 1px 2px rgba(17, 18, 21, 0.03), 0 12px 30px -14px rgba(17, 18, 21, 0.08)";
    } else {
      stage.style.transform = `perspective(950px) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) translateZ(0)`;

      // Directional gallery cast shadow shifting physically opposite the plaque tilt
      const shadowX = -ry * 1.45;
      const shadowY = 14 + clampedActive * 12 + rx * 1.1;
      const blur = 28 + clampedActive * 20;
      const spread = -10 + clampedActive * 2;
      const ambientAlpha = 0.075 + clampedActive * 0.075;
      const contactAlpha = 0.03 + clampedActive * 0.035;

      stage.style.boxShadow = `${shadowX.toFixed(2)}px ${shadowY.toFixed(
        2,
      )}px ${blur.toFixed(1)}px ${spread.toFixed(
        1,
      )}px rgba(24, 23, 20, ${ambientAlpha.toFixed(3)}), ${(
        shadowX * 0.35
      ).toFixed(2)}px ${(4 + clampedActive * 4).toFixed(
        2,
      )}px 12px rgba(24, 23, 20, ${contactAlpha.toFixed(3)})`;
    }

    // Cursor coordinates for radial glare & crosshatch spotlight
    const mxPct = nx * 100;
    const myPct = ny * 100;

    // Diffraction angle follows the physical tilt vector (diagonal baseline + pointer swing)
    const foilAngle = 122 + (nx - 0.5) * 44 - (ny - 0.5) * 32;

    // Exact CSS linear-gradient stop percentage passing directly through (nx, ny)
    const rad = (foilAngle * Math.PI) / 180;
    const gx = Math.sin(rad);
    const gy = -Math.cos(rad);
    const w = stage.offsetWidth || 274;
    const h = stage.offsetHeight || 348;
    const gradLen = Math.max(1, w * Math.abs(gx) + h * Math.abs(gy));
    const proj = ((nx - 0.5) * w * gx + (ny - 0.5) * h * gy) / gradLen;
    const bandCenterPct = (0.5 + proj) * 100;

    // Micro-foil shimmer phase glides with angle for crisp optical diffraction sparkle
    const hatchX = (nx - 0.5) * 16;
    const hatchY = (ny - 0.5) * 16;

    // Embossed depth parallax shadow offset for elevated translateZ(22px) title & seal
    const parX = -ry * 0.25 * clampedActive;
    const parY = (1.6 + rx * 0.22) * clampedActive;

    stage.style.setProperty("--mx", `${mxPct.toFixed(2)}%`);
    stage.style.setProperty("--my", `${myPct.toFixed(2)}%`);
    stage.style.setProperty("--foil-angle", `${foilAngle.toFixed(2)}deg`);
    stage.style.setProperty("--band-c", `${bandCenterPct.toFixed(2)}%`);
    stage.style.setProperty("--hatch-x", `${hatchX.toFixed(2)}px`);
    stage.style.setProperty("--hatch-y", `${hatchY.toFixed(2)}px`);
    stage.style.setProperty("--foil-o", clampedActive.toFixed(4));
    stage.style.setProperty("--lift", clampedActive.toFixed(4));
    stage.style.setProperty("--par-x", `${parX.toFixed(2)}px`);
    stage.style.setProperty("--par-y", `${parY.toFixed(2)}px`);
  };

  const wakeSpring = () => {
    const s = springRef.current;

    if (reducedMotionRef.current) {
      s.rx.v = 0;
      s.rx.vel = 0;
      s.ry.v = 0;
      s.ry.vel = 0;
      s.nx.v = s.nx.target;
      s.nx.vel = 0;
      s.ny.v = s.ny.target;
      s.ny.vel = 0;
      s.active.v = s.active.target;
      s.active.vel = 0;
      commitFrame(0, 0, s.nx.v, s.ny.v, s.active.v, s.active.v < 0.002);
      return;
    }

    if (s.rafId) return;

    const tick = (now: number) => {
      const rawDt = s.lastTime ? (now - s.lastTime) / 1000 : 1 / 60;
      s.lastTime = now;
      // Sub-step large frame gaps to keep damped spring unconditionally stable
      const clampedDt = clamp(rawDt, 0.001, 0.04);
      const subSteps = clampedDt > 0.02 ? 2 : 1;
      const stepDt = clampedDt / subSteps;

      for (let i = 0; i < subSteps; i++) {
        stepAxis(s.rx, TILT_STIFFNESS, TILT_DAMPING, stepDt);
        stepAxis(s.ry, TILT_STIFFNESS, TILT_DAMPING, stepDt);
        stepAxis(s.nx, FOIL_STIFFNESS, FOIL_DAMPING, stepDt);
        stepAxis(s.ny, FOIL_STIFFNESS, FOIL_DAMPING, stepDt);
        stepAxis(s.active, FOIL_STIFFNESS, FOIL_DAMPING, stepDt);
      }

      const settled =
        isAxisSettled(s.rx, 0.012, 0.025) &&
        isAxisSettled(s.ry, 0.012, 0.025) &&
        isAxisSettled(s.nx, 0.0008, 0.002) &&
        isAxisSettled(s.ny, 0.0008, 0.002) &&
        isAxisSettled(s.active, 0.0015, 0.004);

      if (settled) {
        s.rx.v = s.rx.target;
        s.rx.vel = 0;
        s.ry.v = s.ry.target;
        s.ry.vel = 0;
        s.nx.v = s.nx.target;
        s.nx.vel = 0;
        s.ny.v = s.ny.target;
        s.ny.vel = 0;
        s.active.v = s.active.target;
        s.active.vel = 0;

        commitFrame(
          s.rx.v,
          s.ry.v,
          s.nx.v,
          s.ny.v,
          s.active.v,
          !s.engaged && s.active.v <= 0.001,
        );

        // Auto-sleep RAF to 0% CPU until next pointer or focus input
        s.rafId = 0;
        s.lastTime = 0;
        return;
      }

      commitFrame(s.rx.v, s.ry.v, s.nx.v, s.ny.v, s.active.v, false);
      s.rafId = requestAnimationFrame(tick);
    };

    s.rafId = requestAnimationFrame(tick);
  };

  const updateFromPointer = (clientX: number, clientY: number) => {
    const host = hostRef.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const u = clamp((clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((clientY - rect.top) / rect.height, 0, 1);

    const s = springRef.current;
    s.engaged = true;
    s.nx.target = u;
    s.ny.target = v;
    // Physical gimbal press: top-right pointer tilts top & right edges cleanly into light
    s.rx.target = clamp((0.5 - v) * 2 * MAX_TILT_DEG, -MAX_TILT_DEG, MAX_TILT_DEG);
    s.ry.target = clamp((u - 0.5) * 2 * MAX_TILT_DEG, -MAX_TILT_DEG, MAX_TILT_DEG);
    s.active.target = 1;

    wakeSpring();
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch") return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch") return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerLeave = () => {
    const s = springRef.current;
    s.engaged = false;
    s.rx.target = 0;
    s.ry.target = 0;
    s.nx.target = 0.5;
    s.ny.target = 0.5;
    s.active.target = 0;
    wakeSpring();
  };

  const handleFocus = () => {
    const s = springRef.current;
    s.engaged = true;
    s.nx.target = 0.72;
    s.ny.target = 0.28;
    s.rx.target = 5.2;
    s.ry.target = 5.4;
    s.active.target = 0.92;
    wakeSpring();
  };

  const handleBlur = () => {
    handlePointerLeave();
  };

  const initialStageVars: FoilStyle = {
    "--mx": "50%",
    "--my": "50%",
    "--foil-angle": "122deg",
    "--band-c": "50%",
    "--hatch-x": "0px",
    "--hatch-y": "0px",
    "--foil-o": "0",
    "--lift": "0",
    "--par-x": "0px",
    "--par-y": "0px",
    transformStyle: "preserve-3d",
    transform: "perspective(950px) rotateX(0deg) rotateY(0deg) translateZ(0)",
    boxShadow:
      "0 1px 2px rgba(17, 18, 21, 0.03), 0 12px 30px -14px rgba(17, 18, 21, 0.08)",
    willChange: "transform, box-shadow",
  };

  return (
    <article
      ref={hostRef}
      tabIndex={0}
      data-award-plaque={award.title}
      aria-label={`${award.title}, ${award.issuer}, ${award.year}`}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className="group relative z-0 min-h-[310px] cursor-default select-none rounded-[6px] outline-none hover:z-20 focus-within:z-20 sm:min-h-[348px] focus-visible:ring-2 focus-visible:ring-[#111215]/60 focus-visible:ring-offset-4 focus-visible:ring-offset-white"
    >
      {/* 3D Spring-Tilted Plaque Stage (preserve-3d; no overflow-hidden here so translateZ(22px) stays true 3D) */}
      <div
        ref={stageRef}
        data-plaque-stage={award.title}
        className="relative flex h-full min-h-[310px] w-full flex-col justify-between rounded-[6px] sm:min-h-[348px]"
        style={initialStageVars}
      >
        {/* LAYER 0: Clipped Porcelain-Ivory Substrate & Layered Champagne-Pearl-Sage Foil Diffraction */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[6px] border border-[#111215]/[0.11] bg-[#FBFAF6]"
          style={{
            transform: "translateZ(0px)",
            boxShadow:
              "inset 0 1px 0 rgba(255, 255, 255, 0.94), inset 0 -1px 0 rgba(17, 18, 21, 0.04)",
          }}
        >
          {/* 0a. Whisper-warm resting archival porcelain gradient */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(155deg, rgba(255, 255, 253, 0.85) 0%, rgba(251, 250, 246, 0.15) 48%, rgba(236, 232, 222, 0.36) 100%)",
            }}
          />

          {/* 0b. Debossed architectural hairline inner frame (sits flat on substrate as 3D depth reference) */}
          <div
            className="absolute inset-[10px] rounded-[3px] border border-[#111215]/[0.055]"
            style={{
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.8)",
            }}
          />

          {/* 0c. Silky Champagne-Pearl-Sage Iridescent Diffraction Band (multiply tinting reads vividly on light porcelain) */}
          <div
            className="absolute inset-0"
            style={{
              opacity: "calc(var(--foil-o, 0) * 0.94)",
              mixBlendMode: "multiply",
              backgroundImage:
                "linear-gradient(var(--foil-angle, 122deg), rgba(255,255,255,0) calc(var(--band-c, 50%) - 48%), rgba(212, 190, 142, 0.34) calc(var(--band-c, 50%) - 28%), rgba(158, 194, 174, 0.36) calc(var(--band-c, 50%) - 13%), rgba(248, 246, 240, 0.04) var(--band-c, 50%), rgba(174, 194, 212, 0.32) calc(var(--band-c, 50%) + 12%), rgba(216, 191, 184, 0.27) calc(var(--band-c, 50%) + 26%), rgba(208, 187, 144, 0.24) calc(var(--band-c, 50%) + 38%), rgba(255,255,255,0) calc(var(--band-c, 50%) + 54%))",
            }}
          />

          {/* 0d. Luminous Opaline Pearl Specular Ribbon riding along the diffraction crest */}
          <div
            className="absolute inset-0"
            style={{
              opacity: "calc(var(--foil-o, 0) * 0.95)",
              backgroundImage:
                "linear-gradient(var(--foil-angle, 122deg), transparent calc(var(--band-c, 50%) - 26%), rgba(246, 237, 216, 0.30) calc(var(--band-c, 50%) - 10%), rgba(255, 255, 252, 0.94) var(--band-c, 50%), rgba(226, 240, 232, 0.36) calc(var(--band-c, 50%) + 9%), transparent calc(var(--band-c, 50%) + 26%))",
            }}
          />

          {/* 0e. Fine Micro-Foil Crosshatch Shimmer — masked strictly to cursor angle & spotlight cone */}
          <div
            className="absolute inset-0"
            style={{
              opacity: "calc(var(--foil-o, 0) * 0.90)",
              backgroundImage:
                "repeating-linear-gradient(45deg, rgba(168, 144, 98, 0.32) 0px, rgba(168, 144, 98, 0.32) 0.75px, transparent 0.75px, transparent 4px), repeating-linear-gradient(-45deg, rgba(114, 156, 136, 0.29) 0px, rgba(114, 156, 136, 0.29) 0.75px, transparent 0.75px, transparent 4px)",
              backgroundPosition: "var(--hatch-x, 0px) var(--hatch-y, 0px)",
              WebkitMaskImage:
                "radial-gradient(215px 215px at var(--mx, 50%) var(--my, 50%), rgba(0, 0, 0, 0.96) 0%, rgba(0, 0, 0, 0.52) 48%, transparent 82%), linear-gradient(var(--foil-angle, 122deg), transparent calc(var(--band-c, 50%) - 22%), rgba(0, 0, 0, 0.96) calc(var(--band-c, 50%) - 4%), rgba(0, 0, 0, 0.96) calc(var(--band-c, 50%) + 4%), transparent calc(var(--band-c, 50%) + 22%))",
              WebkitMaskComposite: "source-in",
              maskImage:
                "radial-gradient(215px 215px at var(--mx, 50%) var(--my, 50%), rgba(0, 0, 0, 0.96) 0%, rgba(0, 0, 0, 0.52) 48%, transparent 82%), linear-gradient(var(--foil-angle, 122deg), transparent calc(var(--band-c, 50%) - 22%), rgba(0, 0, 0, 0.96) calc(var(--band-c, 50%) - 4%), rgba(0, 0, 0, 0.96) calc(var(--band-c, 50%) + 4%), transparent calc(var(--band-c, 50%) + 22%))",
              maskComposite: "intersect",
            }}
          />

          {/* 0f. Soft Pointer-Tracked Pearl Radial Glare */}
          <div
            className="absolute inset-0"
            style={{
              opacity: "calc(var(--foil-o, 0) * 0.92)",
              backgroundImage:
                "radial-gradient(circle 210px at var(--mx, 50%) var(--my, 50%), rgba(255, 255, 251, 0.88) 0%, rgba(242, 234, 216, 0.36) 36%, rgba(214, 228, 220, 0.14) 58%, transparent 76%)",
            }}
          />

          {/* 0g. Subtle Directional Corner Depth Wash (enhances physical 3D tilt plane) */}
          <div
            className="absolute inset-0"
            style={{
              opacity: "calc(var(--foil-o, 0) * 0.72)",
              backgroundImage:
                "radial-gradient(125% 110% at var(--mx, 50%) var(--my, 50%), rgba(255, 255, 255, 0.18) 0%, rgba(164, 156, 142, 0.04) 58%, rgba(132, 124, 110, 0.14) 100%)",
            }}
          />

          {/* 0h. Pointer-Tracked Champagne-Sage Bevel Rim Catch-Light */}
          <div
            className="absolute inset-0 rounded-[6px] p-px"
            style={{
              opacity: "calc(var(--foil-o, 0) * 0.96)",
              backgroundImage:
                "radial-gradient(230px circle at var(--mx, 50%) var(--my, 50%), rgba(200, 174, 124, 0.92) 0%, rgba(146, 182, 162, 0.68) 44%, rgba(17, 18, 21, 0.08) 82%)",
              WebkitMask:
                "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
              WebkitMaskComposite: "xor",
              mask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
              maskComposite: "exclude",
            }}
          />
        </div>

        {/* LAYER 1: Elevated Archival Content with True 3D Parallax Depth */}
        <div
          className="relative z-10 flex h-full flex-1 flex-col justify-between p-7"
          style={{ transformStyle: "preserve-3d" }}
        >
          {/* Top Row: Embossed Year (left) + Elevated Bespoke Geometric Hairline Seal (right) */}
          <div
            className="flex items-start justify-between gap-4"
            style={{ transformStyle: "preserve-3d" }}
          >
            <span
              className="pt-1 text-[11px] leading-none tracking-[0.22em] text-[#6B6963] uppercase tabular-nums"
              style={{
                fontFamily: FONT_MONO,
                transform: "translateZ(calc(10px * var(--lift, 0)))",
                textShadow: "0 1px 0 rgba(255, 255, 255, 0.85)",
              }}
            >
              {award.year}
            </span>

            <div
              data-plaque-seal={award.title}
              className="text-[#23252A] transition-colors duration-300 group-hover:text-[#111215]"
              style={{
                transform: "translateZ(calc(22px * var(--lift, 0)))",
                filter:
                  "drop-shadow(var(--par-x, 0px) var(--par-y, 0px) 2px rgba(17, 18, 21, 0.14))",
              }}
            >
              <AwardGeometricSeal index={index} />
            </div>
          </div>

          {/* Bottom Block: Elevated Authoritative Upright Cormorant Title + Hairline + Muted Issuer */}
          <div className="mt-auto pt-12" style={{ transformStyle: "preserve-3d" }}>
            <h3
              data-plaque-title={award.title}
              className="text-[25px] leading-[1.1] tracking-[-0.018em] text-[#111215] xl:text-[26px]"
              style={{
                fontFamily: FONT_SERIF,
                fontWeight: 500,
                fontStyle: "normal",
                fontVariantNumeric: "lining-nums",
                transform: "translateZ(calc(22px * var(--lift, 0)))",
                textShadow:
                  "0 1px 0 rgba(255, 255, 255, 0.7), var(--par-x, 0px) var(--par-y, 0px) 3px rgba(17, 18, 21, 0.08)",
              }}
            >
              {award.title}
            </h3>

            <div
              aria-hidden="true"
              className="my-4 h-px w-full bg-[#111215]/[0.12]"
              style={{
                transform: "translateZ(calc(8px * var(--lift, 0)))",
                boxShadow: "0 1px 0 rgba(255, 255, 255, 0.42)",
              }}
            />

            <p
              className="text-[12.5px] leading-snug tracking-[0.015em] text-[#5B5D65]"
              style={{
                fontFamily: FONT_SANS,
                transform: "translateZ(calc(12px * var(--lift, 0)))",
                textShadow: "0 1px 0 rgba(255, 255, 255, 0.78)",
              }}
            >
              {award.issuer}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function AwardsP2HoloFoil() {
  return (
    <section
      aria-label="Recognition"
      className="flex min-h-screen w-full items-center bg-[#FFFFFF] text-[#111215]"
    >
      <div className="mx-auto w-full max-w-[1280px] px-6 py-24 md:px-14">
        <h2
          className="text-[clamp(2.5rem,4.5vw,3.85rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
          style={{
            fontFamily: FONT_DISPLAY,
            fontWeight: 400,
            fontStyle: "normal",
          }}
        >
          Recognition
        </h2>

        <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 md:mt-14">
          {protoAwards.map((award, index) => (
            <HoloFoilPlaque key={award.title} award={award} index={index} />
          ))}
        </div>
      </div>
    </section>
  );
}
