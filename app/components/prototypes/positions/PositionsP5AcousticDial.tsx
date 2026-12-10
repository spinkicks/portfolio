"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { protoExperiences } from "../../studio/studioData";

const FONT_HARVEY = "var(--font-harvey), Georgia, serif";
const FONT_CORMORANT = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const STATION_SHORT_LABELS: Record<string, string> = {
  IEXDevs: "IEXDevs",
  "Alpha AI": "Alpha AI",
  Mercor: "Mercor",
  "Chakra Labs": "Chakra Labs",
  "Virgilio Acoustics": "Virgilio",
  "Project: Empower": "Empower",
  "University of Houston": "UH",
};

const STATION_COUNT = protoExperiences.length;
const PAD_TICKS = 6;
const SUBDIVISIONS = 16;
const TOTAL_INTERVALS = PAD_TICKS * 2 + (STATION_COUNT - 1) * SUBDIVISIONS;
const TOTAL_TICKS = TOTAL_INTERVALS + 1;
const MAX_TICK_HEIGHT = 60;

/** Calm resting vernier crown around the tuned needle; full swell on hover/scrub */
const REST_WAVE_STRENGTH = 0.34;
const HOVER_WAVE_STRENGTH = 1.0;

/** Gaussian magnification spread (in normalized [0, 1] dial coordinates) */
const WAVE_SIGMA = 0.064;
const NEEDLE_RIPPLE_SIGMA = 0.022;

interface TickSpec {
  index: number;
  u: number;
  pct: string;
  stationIndex: number;
  isStation: boolean;
  baseHeight: number;
  boostHeight: number;
  baseOpacity: number;
  boostOpacity: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function stationTickIndex(stationIdx: number): number {
  return PAD_TICKS + stationIdx * SUBDIVISIONS;
}

function stationToU(stationIdx: number): number {
  return stationTickIndex(stationIdx) / TOTAL_INTERVALS;
}

const FIRST_STATION_U = stationToU(0);
const LAST_STATION_U = stationToU(STATION_COUNT - 1);
const SEGMENT_SPAN_U = SUBDIVISIONS / TOTAL_INTERVALS;

function uToNearestStation(u: number): number {
  if (u <= FIRST_STATION_U) return 0;
  if (u >= LAST_STATION_U) return STATION_COUNT - 1;
  const raw =
    ((u - FIRST_STATION_U) / (LAST_STATION_U - FIRST_STATION_U)) *
    (STATION_COUNT - 1);
  return clamp(Math.round(raw), 0, STATION_COUNT - 1);
}

/** Subtle magnetic detent attraction around each station notch during drag scrubbing */
function applyMagneticDetent(rawU: number): number {
  const clampedU = clamp(rawU, FIRST_STATION_U, LAST_STATION_U);
  const nearest = uToNearestStation(clampedU);
  const centerU = stationToU(nearest);
  const delta = clampedU - centerU;
  const normDist = Math.min(1, Math.abs(delta) / (SEGMENT_SPAN_U * 0.5));
  const pulledDelta = delta * (0.72 + 0.28 * normDist);
  return clamp(centerU + pulledDelta, FIRST_STATION_U, LAST_STATION_U);
}

const TICKS: readonly TickSpec[] = Array.from(
  { length: TOTAL_TICKS },
  (_, index) => {
    const u = index / TOTAL_INTERVALS;
    const rel = index - PAD_TICKS;
    const isInsideStations =
      rel >= 0 && rel <= (STATION_COUNT - 1) * SUBDIVISIONS;
    const isStation = isInsideStations && rel % SUBDIVISIONS === 0;
    const stationIndex = isStation ? rel / SUBDIVISIONS : -1;

    const mod = ((rel % SUBDIVISIONS) + SUBDIVISIONS) % SUBDIVISIONS;
    const isHalf = !isStation && mod === SUBDIVISIONS / 2;
    const isQuarter =
      !isStation && !isHalf && (mod === SUBDIVISIONS / 4 || mod === (SUBDIVISIONS * 3) / 4);

    if (isStation) {
      return {
        index,
        u,
        pct: `${(u * 100).toFixed(4)}%`,
        stationIndex,
        isStation: true,
        baseHeight: 38,
        boostHeight: 18,
        baseOpacity: 0.72,
        boostOpacity: 0.28,
      };
    }

    if (isHalf) {
      return {
        index,
        u,
        pct: `${(u * 100).toFixed(4)}%`,
        stationIndex: -1,
        isStation: false,
        baseHeight: 26,
        boostHeight: 20,
        baseOpacity: 0.36,
        boostOpacity: 0.42,
      };
    }

    if (isQuarter) {
      return {
        index,
        u,
        pct: `${(u * 100).toFixed(4)}%`,
        stationIndex: -1,
        isStation: false,
        baseHeight: 20,
        boostHeight: 22,
        baseOpacity: 0.26,
        boostOpacity: 0.44,
      };
    }

    return {
      index,
      u,
      pct: `${(u * 100).toFixed(4)}%`,
      stationIndex: -1,
      isStation: false,
      baseHeight: 14,
      boostHeight: 24,
      baseOpacity: 0.18,
      boostOpacity: 0.46,
    };
  }
);

function computeTickVisual(
  tick: TickSpec,
  hoverU: number,
  hoverStrength: number,
  needleU: number
): { scaleY: number; opacity: number } {
  const dh = tick.u - hoverU;
  const hoverGauss =
    Math.exp(-(dh * dh) / (2 * WAVE_SIGMA * WAVE_SIGMA)) * hoverStrength;

  const dn = tick.u - needleU;
  const needleGauss =
    Math.exp(-(dn * dn) / (2 * NEEDLE_RIPPLE_SIGMA * NEEDLE_RIPPLE_SIGMA)) *
    0.28;

  const wave = clamp(hoverGauss + needleGauss * (1 - hoverGauss), 0, 1);
  const height = tick.baseHeight + tick.boostHeight * wave;

  // Clear any tick directly beneath the cinnabar hairline so the needle reads pure #E04E39 with zero dark ghosting
  const needleClearance = clamp((Math.abs(dn) - 0.0018) / 0.0042, 0, 1);
  const opacity =
    clamp(tick.baseOpacity + tick.boostOpacity * wave, 0, 1) * needleClearance;

  return {
    scaleY: height / MAX_TICK_HEIGHT,
    opacity,
  };
}

interface DialSimulation {
  needleU: number;
  needleV: number;
  targetU: number;
  hoverU: number;
  targetHoverU: number;
  hoverStrength: number;
  targetHoverStrength: number;
  isDragging: boolean;
  isHovering: boolean;
  pointerId: number | null;
  rafId: number;
  lastTime: number;
}

export default function PositionsP5AcousticDial() {
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  const reducedMotionRef = useRef(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const tickRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const simRef = useRef<DialSimulation>({
    needleU: FIRST_STATION_U,
    needleV: 0,
    targetU: FIRST_STATION_U,
    hoverU: FIRST_STATION_U,
    targetHoverU: FIRST_STATION_U,
    hoverStrength: REST_WAVE_STRENGTH,
    targetHoverStrength: REST_WAVE_STRENGTH,
    isDragging: false,
    isHovering: false,
    pointerId: null,
    rafId: 0,
    lastTime: 0,
  });

  const commitFrame = useCallback(() => {
    const sim = simRef.current;

    const needleEl = needleRef.current;
    if (needleEl) {
      needleEl.style.transform = `translate3d(${(sim.needleU * 100).toFixed(4)}%, 0, 0)`;
    }

    for (let i = 0; i < TICKS.length; i++) {
      const el = tickRefs.current[i];
      if (!el) continue;
      const { scaleY, opacity } = computeTickVisual(
        TICKS[i],
        sim.hoverU,
        sim.hoverStrength,
        sim.needleU
      );
      el.style.transform = `translate3d(-50%, 0, 0) scale3d(1, ${scaleY.toFixed(4)}, 1)`;
      el.style.opacity = opacity.toFixed(3);
    }
  }, []);

  const ensureSimulationRunning = useCallback(() => {
    const sim = simRef.current;

    if (reducedMotionRef.current) {
      if (sim.rafId) {
        cancelAnimationFrame(sim.rafId);
        sim.rafId = 0;
        sim.lastTime = 0;
      }
      sim.needleU = sim.targetU;
      sim.needleV = 0;
      sim.hoverU = sim.targetHoverU;
      sim.hoverStrength = sim.targetHoverStrength;
      commitFrame();
      return;
    }

    if (sim.rafId) return;

    const tick = (now: number) => {
      const dtSec = sim.lastTime
        ? clamp((now - sim.lastTime) / 1000, 0.001, 0.04)
        : 1 / 60;
      sim.lastTime = now;

      // Sub-step integration keeps stiff springs unconditionally crisp across refresh rates
      const subSteps = dtSec > 0.016 ? 2 : 1;
      const subDt = dtSec / subSteps;
      const stiffness = sim.isDragging ? 640 : 340;
      const damping = sim.isDragging ? 42 : 28;

      for (let s = 0; s < subSteps; s++) {
        const springForce = (sim.targetU - sim.needleU) * stiffness;
        const accel = springForce - sim.needleV * damping;
        sim.needleV += accel * subDt;
        sim.needleU += sim.needleV * subDt;
      }

      const hoverAlpha = 1 - Math.exp(-22 * dtSec);
      sim.hoverU += (sim.targetHoverU - sim.hoverU) * hoverAlpha;

      const strengthAlpha = 1 - Math.exp(-14 * dtSec);
      sim.hoverStrength +=
        (sim.targetHoverStrength - sim.hoverStrength) * strengthAlpha;

      commitFrame();

      const needleSettled =
        Math.abs(sim.targetU - sim.needleU) < 0.00015 &&
        Math.abs(sim.needleV) < 0.0004;
      const waveSettled =
        Math.abs(sim.targetHoverU - sim.hoverU) < 0.00025 &&
        Math.abs(sim.targetHoverStrength - sim.hoverStrength) < 0.002;

      if (needleSettled && waveSettled && !sim.isDragging) {
        sim.needleU = sim.targetU;
        sim.needleV = 0;
        sim.hoverU = sim.targetHoverU;
        sim.hoverStrength = sim.targetHoverStrength;
        commitFrame();
        sim.rafId = 0;
        sim.lastTime = 0;
        return;
      }

      sim.rafId = requestAnimationFrame(tick);
    };

    sim.rafId = requestAnimationFrame(tick);
  }, [commitFrame]);

  const tuneToStation = useCallback(
    (nextIndex: number, keepHoverWave = false) => {
      const clamped = clamp(nextIndex, 0, STATION_COUNT - 1);
      const targetU = stationToU(clamped);
      const sim = simRef.current;

      sim.targetU = targetU;
      if (!keepHoverWave) {
        sim.targetHoverU = targetU;
        sim.targetHoverStrength = REST_WAVE_STRENGTH;
      }

      if (activeIndexRef.current !== clamped) {
        activeIndexRef.current = clamped;
        setActiveIndex(clamped);
      }

      ensureSimulationRunning();
    },
    [ensureSimulationRunning]
  );

  // Track prefers-reduced-motion cleanly
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
      if (e.matches) {
        ensureSimulationRunning();
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [ensureSimulationRunning]);

  // Cancel any in-flight rAF on unmount
  useEffect(() => {
    const sim = simRef.current;
    return () => {
      if (sim.rafId) {
        cancelAnimationFrame(sim.rafId);
        sim.rafId = 0;
      }
    };
  }, []);

  // Global Left/Right arrow tuning when not focused inside text inputs
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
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

      if (e.key === "ArrowRight") {
        e.preventDefault();
        tuneToStation(activeIndexRef.current + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        tuneToStation(activeIndexRef.current - 1);
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [tuneToStation]);

  const getPointerU = (clientX: number): number => {
    const track = trackRef.current;
    if (!track) return stationToU(activeIndexRef.current);
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return stationToU(activeIndexRef.current);
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    const rawU = getPointerU(e.clientX);
    const nearest = uToNearestStation(rawU);
    const sim = simRef.current;

    sim.isDragging = true;
    sim.isHovering = true;
    sim.pointerId = e.pointerId;
    sim.targetU = applyMagneticDetent(rawU);
    sim.targetHoverU = rawU;
    sim.targetHoverStrength = HOVER_WAVE_STRENGTH;

    if (activeIndexRef.current !== nearest) {
      activeIndexRef.current = nearest;
      setActiveIndex(nearest);
    }

    ensureSimulationRunning();
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    const rawU = getPointerU(e.clientX);
    const nearest = uToNearestStation(rawU);

    if (sim.isDragging) {
      sim.targetU = applyMagneticDetent(rawU);
      sim.targetHoverU = rawU;
      sim.targetHoverStrength = HOVER_WAVE_STRENGTH;

      if (activeIndexRef.current !== nearest) {
        activeIndexRef.current = nearest;
        setActiveIndex(nearest);
      }

      ensureSimulationRunning();
      return;
    }

    if (e.pointerType === "touch") return;

    sim.isHovering = true;
    sim.targetU = stationToU(nearest);
    sim.targetHoverU = rawU;
    sim.targetHoverStrength = HOVER_WAVE_STRENGTH;

    if (activeIndexRef.current !== nearest) {
      activeIndexRef.current = nearest;
      setActiveIndex(nearest);
    }

    ensureSimulationRunning();
  };

  const handleTrackPointerUpOrCancel = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    const sim = simRef.current;
    if (!sim.isDragging) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    sim.isDragging = false;
    sim.pointerId = null;

    const settledU = stationToU(activeIndexRef.current);
    sim.targetU = settledU;

    if (e.pointerType === "touch") {
      sim.isHovering = false;
      sim.targetHoverU = settledU;
      sim.targetHoverStrength = REST_WAVE_STRENGTH;
    }

    ensureSimulationRunning();
  };

  const handleTrackPointerLeave = () => {
    const sim = simRef.current;
    if (sim.isDragging) return;

    sim.isHovering = false;
    const settledU = stationToU(activeIndexRef.current);
    sim.targetU = settledU;
    sim.targetHoverU = settledU;
    sim.targetHoverStrength = REST_WAVE_STRENGTH;
    ensureSimulationRunning();
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      tuneToStation(activeIndexRef.current + 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      tuneToStation(activeIndexRef.current - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      tuneToStation(0);
    } else if (e.key === "End") {
      e.preventDefault();
      tuneToStation(STATION_COUNT - 1);
    }
  };

  const activeExperience = protoExperiences[activeIndex];

  return (
    <section
      aria-labelledby="positions-p5-heading"
      className="flex min-h-screen w-full items-center bg-[#F7F6F2] text-[#111215]"
    >
      <div className="mx-auto w-full max-w-[1200px] px-6 py-24 md:px-14">
        {/* Top-left upright Harvey serif heading */}
        <header className="mb-10 flex items-end justify-between gap-6 md:mb-12">
          <h2
            id="positions-p5-heading"
            className="text-[clamp(2.25rem,3.6vw,3rem)] leading-none tracking-[-0.02em] text-[#111215]"
            style={{
              fontFamily: FONT_HARVEY,
              fontWeight: 400,
              fontStyle: "normal",
            }}
          >
            Experience
          </h2>
        </header>

        {/* Editorial Readout Window (Top) */}
        <div
          aria-live="polite"
          aria-atomic="true"
          data-readout-panel="true"
          className="relative overflow-hidden border border-black/12 bg-white px-8 py-10 shadow-[0_1px_2px_rgba(17,18,21,0.03),0_20px_48px_-34px_rgba(17,18,21,0.12)] md:px-12 md:py-12"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-8 top-10 font-mono text-[11px] tracking-[0.18em] text-[#111215]/36 tabular-nums md:right-12 md:top-12"
          >
            {String(activeIndex + 1).padStart(2, "0")} /{" "}
            {String(STATION_COUNT).padStart(2, "0")}
          </div>

          <div className="grid">
            {protoExperiences.map((exp, index) => {
              const isActive = index === activeIndex;
              const motionClass = isActive
                ? "pointer-events-auto z-10 translate-y-0 opacity-100"
                : index < activeIndex
                  ? "pointer-events-none z-0 -translate-y-3.5 opacity-0"
                  : "pointer-events-none z-0 translate-y-3.5 opacity-0";

              return (
                <article
                  key={exp.company}
                  data-readout-company={exp.company}
                  data-active={isActive ? "true" : "false"}
                  aria-hidden={!isActive}
                  className={`col-start-1 row-start-1 transition-[opacity,transform] duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${motionClass}`}
                >
                  <p className="pr-20 font-mono text-[11.5px] tracking-[0.2em] text-[#6B6D75] uppercase tabular-nums">
                    {exp.period}
                  </p>

                  <h3
                    className="mt-5 text-[clamp(2.35rem,4.4vw,3.8rem)] leading-[1.03] tracking-[-0.02em] text-[#111215]"
                    style={{
                      fontFamily: FONT_CORMORANT,
                      fontWeight: 500,
                      fontStyle: "normal",
                    }}
                  >
                    {exp.href ? (
                      <a
                        href={exp.href}
                        target="_blank"
                        rel="noreferrer"
                        tabIndex={isActive ? 0 : -1}
                        className="group/link inline-flex items-baseline gap-2.5 text-[#111215] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215]"
                      >
                        <span className="border-b border-transparent transition-colors duration-200 group-hover/link:border-[#111215]/30">
                          {exp.company}
                        </span>
                        <span
                          aria-hidden="true"
                          className="inline-block text-[0.42em] leading-none text-[#111215]/42 transition-[color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/link:translate-x-[3px] group-hover/link:-translate-y-[3px] group-hover/link:text-[#E04E39]"
                          style={{ fontFamily: FONT_SANS, fontWeight: 400 }}
                        >
                          ↗
                        </span>
                      </a>
                    ) : (
                      exp.company
                    )}
                  </h3>

                  <p
                    className="mt-2.5 text-[15.5px] font-medium tracking-[-0.01em] text-[#35373F] md:text-[17px]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {exp.role}
                  </p>

                  <div
                    aria-hidden="true"
                    className="my-6 h-px w-10 bg-[#111215]/14"
                  />

                  <p
                    className="max-w-[58ch] text-[15.5px] leading-[1.62] tracking-[-0.005em] text-[#55575F] md:text-[17px]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {exp.line}
                  </p>
                </article>
              );
            })}
          </div>
        </div>

        {/* Calibrated Acoustic Vernier Ruler & Cinnabar Needle (Bottom) */}
        <div className="mt-10 select-none md:mt-12">
          {/* Calibrated upper station numerals — cleanly outside the glass so the needle never strikes text */}
          <div
            aria-hidden="true"
            className="pointer-events-none relative mb-2 hidden h-4 w-full sm:block"
          >
            {protoExperiences.map((exp, index) => {
              const isTuned = index === activeIndex;
              return (
                <span
                  key={exp.company}
                  className={`absolute top-0 -translate-x-1/2 font-mono text-[10px] tracking-[0.14em] tabular-nums transition-colors duration-200 ${
                    isTuned
                      ? "font-medium text-[#E04E39]"
                      : "text-[#111215]/34"
                  }`}
                  style={{ left: `${(stationToU(index) * 100).toFixed(4)}%` }}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
              );
            })}
          </div>

          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="Experience acoustic vernier dial"
            aria-valuemin={1}
            aria-valuemax={STATION_COUNT}
            aria-valuenow={activeIndex + 1}
            aria-valuetext={`${activeExperience.company}, ${activeExperience.role}, ${activeExperience.period}`}
            data-vernier-dial="true"
            onPointerDown={handleTrackPointerDown}
            onPointerMove={handleTrackPointerMove}
            onPointerUp={handleTrackPointerUpOrCancel}
            onPointerCancel={handleTrackPointerUpOrCancel}
            onPointerLeave={handleTrackPointerLeave}
            onKeyDown={handleSliderKeyDown}
            className="relative h-[92px] w-full cursor-ew-resize overflow-hidden border border-black/12 bg-[#FCFBF8] shadow-[inset_0_1px_3px_rgba(17,18,21,0.035)] touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#111215]"
          >
            {/* Bottom calibrated datum hairline */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-[13px] h-px bg-[#111215]/10"
            />

            {/* Precision architectural vernier ruler ticks (GPU scaleY wave) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-[13px] h-[60px]"
            >
              {TICKS.map((tick, idx) => {
                const initial = computeTickVisual(
                  tick,
                  FIRST_STATION_U,
                  REST_WAVE_STRENGTH,
                  FIRST_STATION_U
                );

                return (
                  <span
                    key={tick.index}
                    ref={(el) => {
                      tickRefs.current[idx] = el;
                    }}
                    className={`absolute bottom-0 origin-bottom will-change-transform ${
                      tick.isStation
                        ? "w-[1.5px] bg-[#111215]"
                        : "w-px bg-[#111215]"
                    }`}
                    style={{
                      left: tick.pct,
                      height: `${MAX_TICK_HEIGHT}px`,
                      transform: `translate3d(-50%, 0, 0) scale3d(1, ${initial.scaleY.toFixed(4)}, 1)`,
                      opacity: initial.opacity.toFixed(3),
                    }}
                  />
                );
              })}
            </div>

            {/* Razor-sharp Cinnabar-Vermilion #E04E39 spring-physics tuning needle */}
            <div
              ref={needleRef}
              aria-hidden="true"
              data-vernier-needle="true"
              className="pointer-events-none absolute inset-0 z-20 w-full will-change-transform"
              style={{
                transform: `translate3d(${(FIRST_STATION_U * 100).toFixed(4)}%, 0, 0)`,
              }}
            >
              <div className="absolute inset-y-0 left-0 flex -translate-x-1/2 flex-col items-center">
                <svg
                  width="9"
                  height="6"
                  viewBox="0 0 9 6"
                  fill="none"
                  className="shrink-0"
                >
                  <polygon points="0,0 9,0 4.5,6" fill="#E04E39" />
                </svg>
                <span className="w-[2px] flex-1 bg-[#E04E39] shadow-[0_0_8px_rgba(224,78,57,0.28)]" />
                <svg
                  width="9"
                  height="5"
                  viewBox="0 0 9 5"
                  fill="none"
                  className="shrink-0"
                >
                  <polygon points="4.5,0 9,5 0,5" fill="#E04E39" />
                </svg>
              </div>
            </div>
          </div>

          {/* 7 Station Labels directly registered under their scale notches (Desktop / Tablet) */}
          <div
            role="group"
            aria-label="Experience stations"
            className="relative mt-3.5 hidden h-10 w-full sm:block"
          >
            {protoExperiences.map((exp, index) => {
              const isActive = index === activeIndex;
              const shortLabel =
                STATION_SHORT_LABELS[exp.company] ?? exp.company;

              return (
                <button
                  key={exp.company}
                  type="button"
                  data-station-button={shortLabel}
                  aria-pressed={isActive}
                  aria-label={`${exp.company} — ${exp.role}`}
                  onClick={() => tuneToStation(index)}
                  className={`group/station absolute top-0 -translate-x-1/2 whitespace-nowrap px-2 py-1 text-[12.5px] tracking-[-0.01em] transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111215] md:text-[13px] ${
                    isActive
                      ? "font-medium text-[#111215]"
                      : "font-normal text-[#111215]/46 hover:text-[#111215]/85"
                  }`}
                  style={{
                    left: `${(stationToU(index) * 100).toFixed(4)}%`,
                    fontFamily: FONT_SANS,
                  }}
                >
                  <span>{shortLabel}</span>
                  <span
                    aria-hidden="true"
                    className={`mx-auto mt-1.5 block h-[1.5px] w-4 bg-[#E04E39] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isActive ? "scale-x-100" : "scale-x-0"
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {/* Compact Mobile Station Buttons */}
          <div
            role="group"
            aria-label="Experience stations"
            className="mt-3.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 sm:hidden"
          >
            {protoExperiences.map((exp, index) => {
              const isActive = index === activeIndex;
              const shortLabel =
                STATION_SHORT_LABELS[exp.company] ?? exp.company;

              return (
                <button
                  key={exp.company}
                  type="button"
                  aria-pressed={isActive}
                  aria-label={`${exp.company} — ${exp.role}`}
                  onClick={() => tuneToStation(index)}
                  className={`px-2 py-1 text-[12.5px] tracking-[-0.01em] transition-colors duration-200 ${
                    isActive
                      ? "font-medium text-[#111215]"
                      : "text-[#111215]/48"
                  }`}
                  style={{ fontFamily: FONT_SANS }}
                >
                  <span>{shortLabel}</span>
                  <span
                    aria-hidden="true"
                    className={`mx-auto mt-1 block h-[1.5px] w-3.5 bg-[#E04E39] transition-transform duration-200 ${
                      isActive ? "scale-x-100" : "scale-x-0"
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {/* Quiet Braun-inspired tactile step controls & subtle affordance */}
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-black/8 pt-4">
            <p className="font-mono text-[10.5px] tracking-[0.14em] text-[#111215]/38 uppercase">
              Hover, scrub dial, or use ← → keys
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous experience station"
                disabled={activeIndex === 0}
                onClick={() => tuneToStation(activeIndex - 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-black/14 bg-white/80 font-mono text-[12px] text-[#111215]/75 transition-colors duration-200 hover:border-black/35 hover:bg-white hover:text-[#111215] disabled:opacity-30 disabled:hover:border-black/14 disabled:hover:bg-white/80"
              >
                ←
              </button>
              <button
                type="button"
                aria-label="Next experience station"
                disabled={activeIndex === STATION_COUNT - 1}
                onClick={() => tuneToStation(activeIndex + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-black/14 bg-white/80 font-mono text-[12px] text-[#111215]/75 transition-colors duration-200 hover:border-black/35 hover:bg-white hover:text-[#111215] disabled:opacity-30 disabled:hover:border-black/14 disabled:hover:bg-white/80"
              >
                →
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
