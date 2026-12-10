"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { protoAwards, type ProtoAward } from "../../studio/studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

const SPOTLIGHT_GRID_CSS = `
@property --a4-beam-angle {
  syntax: "<angle>";
  initial-value: 32deg;
  inherits: false;
}

@keyframes a4-beam-orbit {
  from {
    --a4-beam-angle: 0deg;
  }
  to {
    --a4-beam-angle: 360deg;
  }
}

@keyframes a4-arch-ripple {
  0% {
    transform: translate3d(50%, -50%, 0) scale(0.06);
    opacity: 0;
  }
  16% {
    opacity: 0.72;
  }
  70% {
    opacity: 0.22;
  }
  100% {
    transform: translate3d(50%, -50%, 0) scale(1.18);
    opacity: 0;
  }
}

/* Shared 1px cross-cell border illumination across adjacent seams */
.a4-seam-spotlight {
  background:
    radial-gradient(
      340px circle at var(--gx, -500px) var(--gy, -500px),
      rgba(182, 132, 46, 1) 0%,
      rgba(34, 114, 86, 0.94) 36%,
      rgba(56, 130, 102, 0.56) 66%,
      transparent 100%
    ),
    radial-gradient(
      540px circle at var(--gx, -500px) var(--gy, -500px),
      rgba(178, 138, 68, 0.48) 0%,
      rgba(44, 116, 90, 0.32) 48%,
      transparent 100%
    );
  transition: opacity 320ms cubic-bezier(0.22, 1, 0.36, 1);
}

/* Active cell perimeter beam masked exclusively to its 1px structural frame */
.a4-border-beam {
  --a4-beam-angle: 32deg;
  padding: 1.5px;
  background: conic-gradient(
    from var(--a4-beam-angle),
    transparent 0deg,
    transparent 44deg,
    rgba(186, 140, 58, 0.38) 82deg,
    rgba(36, 116, 88, 0.44) 118deg,
    transparent 154deg,
    transparent 214deg,
    rgba(36, 116, 88, 0.32) 248deg,
    rgba(28, 108, 80, 0.96) 298deg,
    rgba(190, 142, 54, 1) 334deg,
    #d6a84f 348deg,
    rgba(154, 110, 38, 0.72) 356deg,
    transparent 360deg
  );
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  mask-composite: exclude;
  animation: a4-beam-orbit 5.2s linear infinite;
  animation-play-state: paused;
  transition: opacity 380ms cubic-bezier(0.22, 1, 0.36, 1);
}

/* Whisper-soft optical specular grazing glow synced to the active 1px beam */
.a4-border-beam-bloom {
  --a4-beam-angle: 32deg;
  padding: 3.5px;
  background: conic-gradient(
    from var(--a4-beam-angle),
    transparent 0deg,
    transparent 236deg,
    rgba(34, 116, 88, 0.34) 292deg,
    rgba(194, 146, 58, 0.48) 336deg,
    rgba(214, 168, 79, 0.44) 350deg,
    transparent 360deg
  );
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  mask-composite: exclude;
  filter: blur(3px);
  animation: a4-beam-orbit 5.2s linear infinite;
  animation-play-state: paused;
  transition: opacity 420ms cubic-bezier(0.22, 1, 0.36, 1);
}

.a4-cell[data-active="true"] .a4-border-beam,
.a4-cell[data-active="true"] .a4-border-beam-bloom {
  animation-play-state: running;
}

/* Subtle cursor-tracked warm paper sheen inside the hovered cell */
.a4-cell-sheen {
  background: radial-gradient(
    420px circle at var(--cx, 82%) var(--cy, 20%),
    rgba(202, 162, 92, 0.08) 0%,
    rgba(47, 122, 94, 0.045) 44%,
    transparent 74%
  );
  transition: opacity 380ms cubic-bezier(0.22, 1, 0.36, 1);
}

/* Concentric architectural drafting ripples radiating silently from the seal */
.a4-ripple-ring {
  position: absolute;
  top: 0;
  right: 0;
  width: 560px;
  height: 560px;
  border-radius: 9999px;
  transform: translate3d(50%, -50%, 0) scale(0.06);
  opacity: 0;
  animation: a4-arch-ripple 5.4s cubic-bezier(0.2, 0.65, 0.35, 1) infinite;
  animation-play-state: paused;
  will-change: transform, opacity;
}

.a4-cell[data-active="true"] .a4-ripple-ring {
  animation-play-state: running;
}

@media (prefers-reduced-motion: reduce) {
  .a4-border-beam,
  .a4-border-beam-bloom {
    animation: none !important;
    --a4-beam-angle: 34deg;
  }

  .a4-ripple-ring {
    animation: none !important;
    opacity: 0 !important;
  }

  .a4-cell[data-active="true"] .a4-ripple-ring[data-ring="1"] {
    transform: translate3d(50%, -50%, 0) scale(0.32);
    opacity: 0.34 !important;
  }

  .a4-cell[data-active="true"] .a4-ripple-ring[data-ring="2"] {
    transform: translate3d(50%, -50%, 0) scale(0.62);
    opacity: 0.2 !important;
  }
}
`;

function ArchitecturalSeal({ isActive }: { isActive: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        className="overflow-visible"
      >
        {/* Cardinal hairline registration ticks */}
        <path
          d="M10 0.75V2.6M10 17.4V19.25M0.75 10H2.6M17.4 10H19.25"
          stroke={isActive ? "#2F765C" : "#111215"}
          strokeOpacity={isActive ? 0.65 : 0.22}
          strokeWidth="0.9"
          strokeLinecap="square"
          className="transition-[stroke,stroke-opacity] duration-300"
        />

        {/* Outer architectural diamond */}
        <polygon
          points="10,3.2 16.8,10 10,16.8 3.2,10"
          stroke={isActive ? "#236D52" : "#111215"}
          strokeOpacity={isActive ? 0.88 : 0.28}
          strokeWidth="1"
          className="transition-[stroke,stroke-opacity] duration-300"
        />

        {/* Inner faceted champagne-gold core */}
        <polygon
          points="10,7.1 12.9,10 10,12.9 7.1,10"
          fill={isActive ? "#B68635" : "#111215"}
          fillOpacity={isActive ? 0.92 : 0.22}
          className="transition-[fill,fill-opacity] duration-300"
        />
      </svg>
    </span>
  );
}

interface AwardCellProps {
  award: ProtoAward;
  index: number;
  isActive: boolean;
  cellRef: (el: HTMLElement | null) => void;
  onEnter: (index: number, e: React.PointerEvent<HTMLElement>) => void;
  onFocus: (index: number) => void;
  onBlur: (index: number) => void;
}

function AwardVaultCell({
  award,
  index,
  isActive,
  cellRef,
  onEnter,
  onFocus,
  onBlur,
}: AwardCellProps) {
  return (
    <article
      ref={cellRef}
      tabIndex={0}
      data-award={award.title}
      data-active={isActive ? "true" : "false"}
      onPointerEnter={(e) => onEnter(index, e)}
      onFocus={() => onFocus(index)}
      onBlur={() => onBlur(index)}
      className={`a4-cell group relative flex min-h-[252px] flex-col justify-between bg-[#FAF9F5] px-8 py-8 outline-none transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:z-30 focus-visible:ring-1 focus-visible:ring-[#2F765C] md:min-h-[278px] md:px-10 md:py-9 ${
        isActive ? "z-20 bg-[#FDFCF9]" : "z-10"
      }`}
    >
      {/* Active tracing 1px conic border beam directly aligned onto the 1px grid seam */}
      <div
        aria-hidden="true"
        className={`a4-border-beam pointer-events-none absolute -inset-px z-30 ${
          isActive ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        aria-hidden="true"
        className={`a4-border-beam-bloom pointer-events-none absolute -inset-[2px] z-20 ${
          isActive ? "opacity-75" : "opacity-0"
        }`}
      />

      {/* Clipped cell atmosphere: subtle pointer sheen + concentric architectural ripple */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        {/* Subtle warm champagne-emerald surface sheen */}
        <div
          className={`a4-cell-sheen absolute inset-0 ${
            isActive ? "opacity-100" : "opacity-0"
          }`}
        />

        {/* Concentric hairline ripples centered precisely on the top-right architectural seal */}
        <div
          className={`absolute right-[42px] top-[42px] transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] md:right-[50px] md:top-[46px] ${
            isActive ? "opacity-100" : "opacity-0"
          }`}
        >
          {/* Quiet engraved drafting anchor circle around the seal */}
          <span
            className="absolute right-0 top-0 h-[68px] w-[68px] translate-x-1/2 -translate-y-1/2 rounded-full border border-[#B98E46]/20"
          />

          <span
            data-ring="1"
            className="a4-ripple-ring border border-[#236D52]/30"
            style={{ animationDelay: "-0.7s" }}
          />
          <span
            data-ring="2"
            className="a4-ripple-ring border border-[#B68635]/30"
            style={{ animationDelay: "-2.5s" }}
          />
          <span
            data-ring="3"
            className="a4-ripple-ring border border-[#236D52]/22"
            style={{ animationDelay: "-4.3s" }}
          />
        </div>
      </div>

      {/* Top Metadata Row: Mono Year + Architectural Diamond Seal */}
      <div className="relative z-10 flex h-5 items-center justify-between gap-4">
        <span
          className={`text-[11.5px] leading-none tracking-[0.2em] tabular-nums transition-colors duration-300 ${
            isActive ? "text-[#2A6B54]" : "text-[#111215]/46"
          }`}
          style={{ fontFamily: FONT_MONO }}
        >
          {award.year}
        </span>

        <ArchitecturalSeal isActive={isActive} />
      </div>

      {/* Generous breathing whitespace + Authoritative Upright Cormorant Title & Muted Issuer */}
      <div className="relative z-10 mt-16 md:mt-20">
        <h3
          className="text-balance text-[clamp(1.65rem,2.3vw,2.15rem)] leading-[1.12] tracking-[-0.018em] text-[#111215]"
          style={{
            fontFamily: FONT_SERIF,
            fontWeight: 600,
            fontStyle: "normal",
            fontVariantNumeric: "lining-nums",
          }}
        >
          {award.title}
        </h3>

        <p
          className={`mt-2.5 text-[13.5px] leading-[1.45] tracking-[-0.005em] transition-colors duration-300 md:text-[14px] ${
            isActive ? "text-[#111215]/74" : "text-[#55575F]"
          }`}
          style={{ fontFamily: FONT_SANS, fontWeight: 400 }}
        >
          {award.issuer}
        </p>
      </div>
    </article>
  );
}

export default function AwardsP4SpotlightGrid() {
  const baseId = useId();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<(HTMLElement | null)[]>([]);
  const rafRef = useRef<number>(0);
  const pendingPointerRef = useRef<{ x: number; y: number } | null>(null);
  const hoveredIndexRef = useRef<number | null>(null);

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [isPointerInside, setIsPointerInside] = useState(false);

  const activeIndex = hoveredIndex ?? focusedIndex;

  // Cancel any pending rAF cleanly on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, []);

  // Commit pointer coordinates directly to CSS vars inside a single-shot rAF (0% CPU at rest)
  const flushPointerCoordinates = useCallback(() => {
    rafRef.current = 0;
    const grid = gridRef.current;
    const point = pendingPointerRef.current;
    if (!grid || !point) return;

    const gridRect = grid.getBoundingClientRect();
    const gx = point.x - gridRect.left;
    const gy = point.y - gridRect.top;

    grid.style.setProperty("--gx", `${gx.toFixed(1)}px`);
    grid.style.setProperty("--gy", `${gy.toFixed(1)}px`);

    const currentIdx = hoveredIndexRef.current;
    if (currentIdx !== null) {
      const cell = cellRefs.current[currentIdx];
      if (cell) {
        const cellRect = cell.getBoundingClientRect();
        const cx = point.x - cellRect.left;
        const cy = point.y - cellRect.top;
        cell.style.setProperty("--cx", `${cx.toFixed(1)}px`);
        cell.style.setProperty("--cy", `${cy.toFixed(1)}px`);
      }
    }
  }, []);

  const schedulePointerUpdate = useCallback(
    (clientX: number, clientY: number) => {
      pendingPointerRef.current = { x: clientX, y: clientY };
      if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(flushPointerCoordinates);
      }
    },
    [flushPointerCoordinates],
  );

  const handleGridPointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    setIsPointerInside(true);
    schedulePointerUpdate(e.clientX, e.clientY);
  };

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    if (!isPointerInside) {
      setIsPointerInside(true);
    }
    schedulePointerUpdate(e.clientX, e.clientY);
  };

  const handleGridPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    setIsPointerInside(false);
    hoveredIndexRef.current = null;
    setHoveredIndex(null);
    pendingPointerRef.current = null;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  };

  const handleCellEnter = (
    index: number,
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (e.pointerType === "touch") return;
    hoveredIndexRef.current = index;
    setHoveredIndex(index);
    schedulePointerUpdate(e.clientX, e.clientY);
  };

  const handleCellFocus = (index: number) => {
    setFocusedIndex(index);
    const grid = gridRef.current;
    const cell = cellRefs.current[index];
    if (grid && cell) {
      const gridRect = grid.getBoundingClientRect();
      const cellRect = cell.getBoundingClientRect();
      const centerX = cellRect.left - gridRect.left + cellRect.width * 0.5;
      const centerY = cellRect.top - gridRect.top + cellRect.height * 0.5;
      grid.style.setProperty("--gx", `${centerX.toFixed(1)}px`);
      grid.style.setProperty("--gy", `${centerY.toFixed(1)}px`);
      cell.style.setProperty("--cx", `${(cellRect.width * 0.78).toFixed(1)}px`);
      cell.style.setProperty("--cy", `${(cellRect.height * 0.22).toFixed(1)}px`);
    }
  };

  const handleCellBlur = (index: number) => {
    setFocusedIndex((prev) => (prev === index ? null : prev));
  };

  const showSeamSpotlight = isPointerInside || focusedIndex !== null;

  return (
    <section
      aria-labelledby={`${baseId}-heading`}
      className="flex min-h-screen w-full items-center bg-white text-[#111215] selection:bg-[#111215] selection:text-white"
    >
      <style>{SPOTLIGHT_GRID_CSS}</style>

      <div className="mx-auto w-full max-w-[1220px] px-6 py-24 md:px-14">
        {/* Clean Upright Harvey Serif Heading */}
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
            Recognition
          </h2>

          <span
            className="pb-1 text-[11px] tracking-[0.2em] text-[#111215]/40 uppercase tabular-nums"
            style={{ fontFamily: FONT_MONO }}
          >
            2023 — 2025
          </span>
        </header>

        {/* Precision 2x2 Architectural Vault with Shared 1px Illuminated Hairline Seams */}
        <div
          ref={gridRef}
          onPointerEnter={handleGridPointerEnter}
          onPointerMove={handleGridPointerMove}
          onPointerLeave={handleGridPointerLeave}
          className="relative grid grid-cols-1 gap-px bg-[#E6E4DD] p-px md:grid-cols-2"
        >
          {/* Cross-cell 1px metallic seam illumination sitting strictly behind opaque cells */}
          <div
            aria-hidden="true"
            className={`a4-seam-spotlight pointer-events-none absolute inset-0 z-0 ${
              showSeamSpotlight ? "opacity-100" : "opacity-0"
            }`}
          />

          {/* Central architectural crosshair registration mark at the 4-cell seam junction */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 z-30 hidden h-[13px] w-[13px] -translate-x-1/2 -translate-y-1/2 items-center justify-center md:flex"
          >
            <span
              className={`absolute h-px w-full transition-colors duration-300 ${
                showSeamSpotlight ? "bg-[#2F765C]/65" : "bg-[#D2CFC6]"
              }`}
            />
            <span
              className={`absolute h-full w-px transition-colors duration-300 ${
                showSeamSpotlight ? "bg-[#B98E46]/70" : "bg-[#D2CFC6]"
              }`}
            />
            <span
              className={`h-[3px] w-[3px] rotate-45 transition-colors duration-300 ${
                showSeamSpotlight ? "bg-[#B98E46]" : "bg-[#CFCBC1]"
              }`}
            />
          </span>

          {protoAwards.map((award, index) => (
            <AwardVaultCell
              key={award.title}
              award={award}
              index={index}
              isActive={activeIndex === index}
              cellRef={(el) => {
                cellRefs.current[index] = el;
              }}
              onEnter={handleCellEnter}
              onFocus={handleCellFocus}
              onBlur={handleCellBlur}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
