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
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

interface TimelineEntry {
  exp: ProtoExperience;
  shortPeriod: string;
  sortKey: number;
  slug: string;
}

const TIMELINE_META: Record<string, { sortKey: number; shortPeriod: string }> =
  {
    "Project: Empower": { sortKey: 2022.0, shortPeriod: "2022–24" },
    "University of Houston": { sortKey: 2023.5, shortPeriod: "Sum 2023" },
    "Chakra Labs": { sortKey: 2025.2, shortPeriod: "2025–26" },
    Mercor: { sortKey: 2025.6, shortPeriod: "2025–26" },
    "Virgilio Acoustics": { sortKey: 2026.1, shortPeriod: "2026–Now" },
    "Alpha AI": { sortKey: 2026.4, shortPeriod: "Sum 2026" },
    IEXDevs: { sortKey: 2026.9, shortPeriod: "2026–Now" },
  };

function deriveFallbackMeta(
  exp: ProtoExperience,
  index: number,
): { sortKey: number; shortPeriod: string } {
  const yearMatch = exp.period.match(/\d{4}/);
  const year = yearMatch ? Number(yearMatch[0]) : 2024;
  return {
    sortKey: year + index * 0.05,
    shortPeriod: exp.period,
  };
}

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const TIMELINE_ENTRIES: readonly TimelineEntry[] = protoExperiences
  .map((exp, index) => {
    const meta = TIMELINE_META[exp.company] ?? deriveFallbackMeta(exp, index);
    return {
      exp,
      shortPeriod: meta.shortPeriod,
      sortKey: meta.sortKey,
      slug: toSlug(exp.company),
    };
  })
  .sort((a, b) => a.sortKey - b.sortKey);

const STATION_COUNT = TIMELINE_ENTRIES.length;
const TICKS_PER_STATION = 12;
const TOTAL_TICKS = STATION_COUNT * TICKS_PER_STATION; // 84 graduated intervals

const INITIAL_INDEX = (() => {
  const idx = TIMELINE_ENTRIES.findIndex((item) => item.exp.company === "IEXDevs");
  return idx >= 0 ? idx : Math.max(0, STATION_COUNT - 1);
})();

function stationPosition(index: number): number {
  return (index + 0.5) / STATION_COUNT;
}

const INITIAL_U = stationPosition(INITIAL_INDEX);

// Frozen module-level style objects keep React from resetting live rAF transforms on re-render.
const INITIAL_INDICATOR_STYLE: React.CSSProperties = {
  transform: `translate3d(${(INITIAL_U * 100).toFixed(4)}%, 0, 0)`,
};

const INITIAL_TRACE_STYLE: React.CSSProperties = {
  transform: `scaleX(${INITIAL_U.toFixed(5)})`,
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function formatIndex(index: number): string {
  return String(index + 1).padStart(2, "0");
}

function nearestStationForU(u: number): number {
  const raw = Math.floor(u * STATION_COUNT);
  return clamp(raw, 0, STATION_COUNT - 1);
}

/**
 * Applies gentle magnetic detent pull around each calibrated station center
 * during continuous horizontal rail scrubbing.
 */
function magneticScrubPosition(rawU: number): {
  warpedU: number;
  nearestIdx: number;
} {
  const minU = stationPosition(0);
  const maxU = stationPosition(STATION_COUNT - 1);
  const clampedU = clamp(rawU, minU, maxU);
  const nearestIdx = nearestStationForU(clampedU);
  const centerU = stationPosition(nearestIdx);
  const halfSlot = 0.5 / STATION_COUNT;
  const normalizedDelta = clamp((clampedU - centerU) / halfSlot, -1, 1);
  const magneticDelta =
    Math.sign(normalizedDelta) *
    Math.pow(Math.abs(normalizedDelta), 1.48) *
    halfSlot;
  return {
    warpedU: centerU + magneticDelta,
    nearestIdx,
  };
}

const GRADUATED_TICKS = Array.from({ length: TOTAL_TICKS + 1 }, (_, k) => {
  const x = k * 10;
  const isEnd = k === 0 || k === TOTAL_TICKS;
  const isStation = k % TICKS_PER_STATION === TICKS_PER_STATION / 2;
  const isBoundary = k % TICKS_PER_STATION === 0;
  const isQuarter = k % 3 === 0;

  if (isEnd) {
    return {
      k,
      x,
      y1: 3,
      y2: 21,
      stroke: "rgba(17, 18, 21, 0.42)",
    };
  }
  if (isStation) {
    return {
      k,
      x,
      y1: 5,
      y2: 19,
      stroke: "rgba(17, 18, 21, 0.34)",
    };
  }
  if (isBoundary) {
    return {
      k,
      x,
      y1: 8,
      y2: 16,
      stroke: "rgba(17, 18, 21, 0.22)",
    };
  }
  if (isQuarter) {
    return {
      k,
      x,
      y1: 10,
      y2: 16,
      stroke: "rgba(17, 18, 21, 0.16)",
    };
  }
  return {
    k,
    x,
    y1: 12,
    y2: 15,
    stroke: "rgba(17, 18, 21, 0.105)",
  };
});

export default function PositionsP2TimelineArc() {
  const [activeIndex, setActiveIndex] = useState<number>(INITIAL_INDEX);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);

  const activeIndexRef = useRef<number>(INITIAL_INDEX);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const traceRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const nodeMarkerRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const reducedMotionRef = useRef<boolean>(false);

  const springRef = useRef({
    pos: INITIAL_U,
    vel: 0,
    target: INITIAL_U,
    rafId: 0,
    lastTime: 0,
  });

  const dragRef = useRef({
    active: false,
    captured: false,
    pointerId: -1,
    startX: 0,
  });

  const commitIndicator = useCallback((u: number) => {
    const indicatorEl = indicatorRef.current;
    if (indicatorEl) {
      indicatorEl.style.transform = `translate3d(${(u * 100).toFixed(4)}%, 0, 0)`;
    }
    const traceEl = traceRef.current;
    if (traceEl) {
      traceEl.style.transform = `scaleX(${clamp(u, 0, 1).toFixed(5)})`;
    }
  }, []);

  const animateSpringTo = useCallback(
    (targetU: number) => {
      const s = springRef.current;
      s.target = clamp(targetU, 0, 1);

      if (reducedMotionRef.current) {
        if (s.rafId) {
          cancelAnimationFrame(s.rafId);
          s.rafId = 0;
        }
        s.pos = s.target;
        s.vel = 0;
        s.lastTime = 0;
        commitIndicator(s.pos);
        return;
      }

      if (s.rafId) return;

      const stiffness = 285;
      const damping = 28;

      const tick = (now: number) => {
        const dt = s.lastTime ? Math.min((now - s.lastTime) / 1000, 0.032) : 1 / 60;
        s.lastTime = now;

        const force = (s.target - s.pos) * stiffness;
        const accel = force - s.vel * damping;
        s.vel += accel * dt;
        s.pos += s.vel * dt;

        const settled =
          Math.abs(s.target - s.pos) < 0.00015 && Math.abs(s.vel) < 0.0006;

        if (settled) {
          s.pos = s.target;
          s.vel = 0;
          s.rafId = 0;
          s.lastTime = 0;
          commitIndicator(s.pos);
          return;
        }

        commitIndicator(s.pos);
        s.rafId = requestAnimationFrame(tick);
      };

      s.lastTime = 0;
      s.rafId = requestAnimationFrame(tick);
    },
    [commitIndicator],
  );

  const selectIndex = useCallback(
    (nextIndex: number) => {
      const clamped = clamp(nextIndex, 0, STATION_COUNT - 1);
      if (clamped !== activeIndexRef.current) {
        activeIndexRef.current = clamped;
        setActiveIndex(clamped);
      }
      animateSpringTo(stationPosition(clamped));
    },
    [animateSpringTo],
  );

  // Track prefers-reduced-motion cleanly
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Cancel any active spring animation cleanly on unmount
  useEffect(() => {
    const s = springRef.current;
    return () => {
      if (s.rafId) {
        cancelAnimationFrame(s.rafId);
        s.rafId = 0;
      }
    };
  }, []);

  // Global Left / Right arrow key navigation when no input is focused
  useEffect(() => {
    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        selectIndex(activeIndexRef.current - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        selectIndex(activeIndexRef.current + 1);
      }
    };

    window.addEventListener("keydown", handleWindowKeyDown);
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  }, [selectIndex]);

  const scrubToClientX = useCallback(
    (clientX: number, snapExact: boolean) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;

      const rawU = (clientX - rect.left) / rect.width;
      const { warpedU, nearestIdx } = magneticScrubPosition(rawU);

      if (nearestIdx !== activeIndexRef.current) {
        activeIndexRef.current = nearestIdx;
        setActiveIndex(nearestIdx);
      }

      animateSpringTo(snapExact ? stationPosition(nearestIdx) : warpedU);
    },
    [animateSpringTo],
  );

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const drag = dragRef.current;
    drag.active = true;
    drag.captured = false;
    drag.pointerId = e.pointerId;
    drag.startX = e.clientX;

    scrubToClientX(e.clientX, false);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    if (!drag.captured && Math.abs(e.clientX - drag.startX) > 4) {
      const track = trackRef.current;
      if (track) {
        try {
          track.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable in synthetic tests
        }
      }
      drag.captured = true;
      setIsScrubbing(true);
    }

    scrubToClientX(e.clientX, false);
  };

  const finishTrackDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const track = trackRef.current;
    if (track && drag.captured && track.hasPointerCapture(e.pointerId)) {
      try {
        track.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
    }

    drag.active = false;
    drag.captured = false;
    drag.pointerId = -1;
    setIsScrubbing(false);
    const settledIdx = activeIndexRef.current;
    animateSpringTo(stationPosition(settledIdx));
    if (
      document.activeElement instanceof HTMLElement &&
      trackRef.current?.contains(document.activeElement)
    ) {
      tabRefs.current[settledIdx]?.focus({ preventScroll: true });
    }
  };

  const handleNodePointerEnter = (
    index: number,
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (e.pointerType === "touch" || dragRef.current.active) return;
    setHoveredIndex(index);
    selectIndex(index);
  };

  const handleNodePointerMove = (
    index: number,
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (e.pointerType === "touch" || dragRef.current.active || reducedMotionRef.current) {
      return;
    }
    const marker = nodeMarkerRefs.current[index];
    if (!marker) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width * 0.5);
    const pullX = clamp(dx * 0.08, -3.5, 3.5);
    marker.style.transform = `translate3d(${pullX.toFixed(2)}px, 0, 0)`;
  };

  const handleNodePointerLeave = (index: number) => {
    const marker = nodeMarkerRefs.current[index];
    if (marker) {
      marker.style.transform = "";
    }
    setHoveredIndex((prev) => (prev === index ? null : prev));
  };

  const handleNodeKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const currentIdx = activeIndexRef.current;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = clamp(currentIdx + 1, 0, STATION_COUNT - 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = clamp(currentIdx - 1, 0, STATION_COUNT - 1);
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = STATION_COUNT - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      selectIndex(nextIdx);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <section
      aria-label="Experience — Interactive Horizon Timeline"
      className="relative flex min-h-screen w-full flex-col justify-center bg-[#FFFFFF] text-[#111215] selection:bg-[#111215] selection:text-white"
    >
      <div className="mx-auto w-full max-w-[1320px] px-6 py-16 sm:px-10 md:px-14 md:py-20">
        {/* Top Architectural Header */}
        <div className="flex flex-wrap items-end justify-between gap-6">
          <h2
            className="text-[clamp(2.75rem,5vw,4.35rem)] leading-[0.94] tracking-[-0.025em] text-[#111215]"
            style={{
              fontFamily: FONT_DISPLAY,
              fontWeight: 400,
              fontStyle: "normal",
            }}
          >
            Experience
          </h2>

          {/* Minimal Index & Tactile Step Controls */}
          <div className="flex items-center gap-4 pb-1">
            <span
              className="text-[11px] tracking-[0.18em] text-[#666870] uppercase tabular-nums"
              style={{ fontFamily: FONT_MONO }}
            >
              {formatIndex(activeIndex)} / {formatIndex(STATION_COUNT - 1)}
            </span>

            <span
              aria-hidden="true"
              className="h-3.5 w-px bg-[#111215]/14"
            />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous position"
                disabled={activeIndex === 0}
                onClick={() => selectIndex(activeIndex - 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-[#111215]/14 text-[12px] leading-none text-[#111215] transition-colors duration-200 hover:border-[#111215]/40 disabled:cursor-not-allowed disabled:opacity-25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111215]"
              >
                ←
              </button>
              <button
                type="button"
                aria-label="Next position"
                disabled={activeIndex === STATION_COUNT - 1}
                onClick={() => selectIndex(activeIndex + 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-[#111215]/14 text-[12px] leading-none text-[#111215] transition-colors duration-200 hover:border-[#111215]/40 disabled:cursor-not-allowed disabled:opacity-25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111215]"
              >
                →
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Horizon Time Rail (2022 ──────────────────── 2026) */}
        <div className="mt-14 md:mt-16">
          <div className="overflow-x-auto pb-0 md:overflow-x-visible">
            <div className="flex min-w-[820px] items-start gap-4 md:min-w-0">
              {/* Left Terminus: 2022 */}
              <span
                className={`mt-[54px] flex h-[24px] shrink-0 items-center text-[11px] tracking-[0.18em] tabular-nums transition-colors duration-200 select-none ${
                  activeIndex <= 1 ? "text-[#111215]" : "text-[#666870]"
                }`}
                style={{ fontFamily: FONT_MONO }}
              >
                2022
              </span>

              {/* Calibrated Interactive Rail + Vertical Hairline Leader Drop Zone */}
              <div
                ref={trackRef}
                role="tablist"
                aria-label="Career timeline from 2022 to 2026"
                onPointerDown={handleTrackPointerDown}
                onPointerMove={handleTrackPointerMove}
                onPointerUp={finishTrackDrag}
                onPointerCancel={finishTrackDrag}
                className={`relative h-[126px] flex-1 select-none touch-pan-y ${
                  isScrubbing ? "cursor-grabbing" : "cursor-ew-resize"
                }`}
              >
                {/* Horizontal Horizon Hairline (y = 66px) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-[66px] h-px bg-[#111215]/15"
                />

                {/* Active Horizon Trace spanning 2022 -> Indicator */}
                <div
                  ref={traceRef}
                  aria-hidden="true"
                  style={INITIAL_TRACE_STYLE}
                  className="pointer-events-none absolute inset-x-0 top-[65.5px] h-[1.5px] origin-left bg-[#111215]/55 will-change-transform"
                />

                {/* Graduated Vernier Hairline Ticks (84 intervals, non-scaling 1px strokes) */}
                <svg
                  aria-hidden="true"
                  viewBox={`0 0 ${TOTAL_TICKS * 10} 24`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-x-0 top-[54px] h-[24px] w-full overflow-visible"
                >
                  {GRADUATED_TICKS.map((tick) => (
                    <line
                      key={tick.k}
                      x1={tick.x}
                      x2={tick.x}
                      y1={tick.y1}
                      y2={tick.y2}
                      stroke={tick.stroke}
                      strokeWidth={1}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>

                {/* 7 Interactive Magnetic Company Stations */}
                <div className="relative z-10 grid h-[88px] grid-cols-7">
                  {TIMELINE_ENTRIES.map((entry, index) => {
                    const isActive = index === activeIndex;
                    const isHovered = index === hoveredIndex;
                    const tabId = `horizon-tab-${entry.slug}`;
                    const panelId = `horizon-panel-${entry.slug}`;

                    return (
                      <button
                        key={entry.exp.company}
                        ref={(el) => {
                          tabRefs.current[index] = el;
                        }}
                        id={tabId}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-controls={panelId}
                        tabIndex={isActive ? 0 : -1}
                        onPointerEnter={(e) => handleNodePointerEnter(index, e)}
                        onPointerMove={(e) => handleNodePointerMove(index, e)}
                        onPointerLeave={() => handleNodePointerLeave(index)}
                        onClick={() => selectIndex(index)}
                        onFocus={() => selectIndex(index)}
                        onKeyDown={handleNodeKeyDown}
                        className="group relative flex h-full flex-col items-center justify-start pt-0.5 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111215]"
                      >
                        {/* Station Label: Company + Short Period */}
                        <span
                          ref={(el) => {
                            nodeMarkerRefs.current[index] = el;
                          }}
                          className="flex flex-col items-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <span
                            className={`whitespace-nowrap text-[12.5px] leading-[1.2] tracking-[-0.01em] transition-[color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              isActive
                                ? "-translate-y-[2px] font-medium text-[#111215]"
                                : isHovered
                                  ? "-translate-y-[1px] font-normal text-[#111215]/88"
                                  : "font-normal text-[#111215]/52"
                            }`}
                            style={{ fontFamily: FONT_SANS }}
                          >
                            {entry.exp.company}
                          </span>

                          <span
                            className={`mt-1.5 whitespace-nowrap text-[10px] leading-none tracking-[0.06em] tabular-nums transition-colors duration-200 ${
                              isActive
                                ? "text-[#E04E39]"
                                : isHovered
                                  ? "text-[#111215]/62"
                                  : "text-[#111215]/36"
                            }`}
                            style={{ fontFamily: FONT_MONO }}
                          >
                            {entry.shortPeriod}
                          </span>
                        </span>

                        {/* Calibrated Station Jewel sitting squarely on y = 66px */}
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute left-1/2 top-[66px] h-[6px] w-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full border bg-[#FFFFFF] transition-[opacity,transform,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            isActive
                              ? "scale-75 border-transparent opacity-0"
                              : isHovered
                                ? "scale-125 border-[#111215]/80 opacity-100"
                                : "scale-100 border-[#111215]/35 opacity-100"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Spring-Gliding Cinnabar Pinpoint + Vertical Hairline Leader */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20 overflow-x-clip"
                >
                  <div
                    ref={indicatorRef}
                    style={INITIAL_INDICATOR_STYLE}
                    className="absolute inset-0 w-full will-change-transform"
                  >
                    {/* Concentric Optical Reticle Ring */}
                    <span
                      className={`absolute left-0 top-[66px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#E04E39]/38 bg-[#E04E39]/[0.06] transition-[width,height] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isScrubbing ? "h-[24px] w-[24px]" : "h-[19px] w-[19px]"
                      }`}
                    />

                    {/* Cinnabar Pinpoint */}
                    <span className="absolute left-0 top-[66px] h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#E04E39] shadow-[0_0_0_2px_#FFFFFF]" />

                    {/* Crisp Vertical Hairline Leader dropping directly onto Dossier Hairline */}
                    <span
                      className="absolute bottom-0 left-0 top-[71px] w-px -translate-x-1/2"
                      style={{
                        background:
                          "linear-gradient(to bottom, #E04E39 0%, rgba(224,78,57,0.72) 70%, rgba(224,78,57,0.46) 100%)",
                      }}
                    />

                    {/* Micro Architectural Datum Tick pinning the Dossier Hairline */}
                    <span className="absolute bottom-0 left-0 h-[7px] w-[1.5px] -translate-x-1/2 translate-y-[3px] bg-[#E04E39]" />
                  </div>
                </div>
              </div>

              {/* Right Terminus: 2026 */}
              <span
                className={`mt-[54px] flex h-[24px] shrink-0 items-center text-[11px] tracking-[0.18em] tabular-nums transition-colors duration-200 select-none ${
                  activeIndex >= 4 ? "text-[#111215]" : "text-[#666870]"
                }`}
                style={{ fontFamily: FONT_MONO }}
              >
                2026
              </span>
            </div>
          </div>
        </div>

        {/* Calm Editorial Focus Dossier Below (240ms optical crossfade, 0px height jump) */}
        <div className="border-t border-[#111215]/12 pt-10 md:pt-12">
          <div className="grid">
            {TIMELINE_ENTRIES.map((entry, index) => {
              const isActive = index === activeIndex;
              const { exp } = entry;
              const tabId = `horizon-tab-${entry.slug}`;
              const panelId = `horizon-panel-${entry.slug}`;

              return (
                <article
                  key={exp.company}
                  id={panelId}
                  role="tabpanel"
                  aria-labelledby={tabId}
                  aria-hidden={!isActive}
                  className={`col-start-1 row-start-1 transition-[opacity,transform] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isActive
                      ? "translate-y-0 opacity-100"
                      : "pointer-events-none translate-y-[5px] opacity-0 select-none"
                  }`}
                >
                  {/* Large Upright Cormorant Garamond Company Heading */}
                  <div>
                    {exp.href ? (
                      <a
                        href={exp.href}
                        target="_blank"
                        rel="noreferrer"
                        tabIndex={isActive ? 0 : -1}
                        className="group inline-flex items-baseline gap-3 text-[clamp(2.4rem,4.5vw,3.95rem)] leading-[1.02] tracking-[-0.02em] text-[#111215] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215]"
                        style={{
                          fontFamily: FONT_SERIF,
                          fontWeight: 500,
                          fontStyle: "normal",
                        }}
                      >
                        <span className="relative">
                          {exp.company}
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-0 -bottom-0.5 h-px origin-left scale-x-0 bg-[#E04E39] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-x-100"
                          />
                        </span>
                        <span
                          aria-hidden="true"
                          className="inline-block -translate-y-[0.26em] text-[0.4em] font-normal leading-none text-[#E04E39] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[3px] group-hover:-translate-y-[calc(0.26em+3px)]"
                          style={{ fontFamily: FONT_SANS }}
                        >
                          ↗
                        </span>
                      </a>
                    ) : (
                      <h3
                        className="text-[clamp(2.4rem,4.5vw,3.95rem)] leading-[1.02] tracking-[-0.02em] text-[#111215]"
                        style={{
                          fontFamily: FONT_SERIF,
                          fontWeight: 500,
                          fontStyle: "normal",
                        }}
                      >
                        {exp.company}
                      </h3>
                    )}
                  </div>

                  {/* Clean Role & Period Hairline Strip */}
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y border-[#111215]/10 py-3.5">
                    <span
                      className="text-[14px] font-medium tracking-[0.005em] text-[#111215]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {exp.role}
                    </span>

                    <span
                      className="text-[11.5px] tracking-[0.16em] text-[#55575F] uppercase tabular-nums"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      {exp.period}
                    </span>
                  </div>

                  {/* Single Sharp Engineering Impact Line */}
                  <p
                    className="mt-7 max-w-[56ch] text-[clamp(1.1rem,1.55vw,1.35rem)] leading-[1.54] tracking-[-0.012em] text-[#2A2C33]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {exp.line}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
