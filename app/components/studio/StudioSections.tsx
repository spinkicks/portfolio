"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  identity,
  protoAwards,
  protoProjects,
  type ProtoProject,
} from "./studioData";

/* ============================================================================
   TYPOGRAPHY & PALETTE HELPERS
   High-contrast architectural obsidian palette (#050608 / #FFFFFF / #E0DED7 / #B5B3AB)
   ============================================================================ */

const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";


/* ============================================================================
   SECTION 2: SpatialCylinderGallery (3D EXHIBITION RING + MIRROR REFLECTIONS)
   ============================================================================ */

function SystemsSpotlightStrip({
  project,
  indexLabel,
}: {
  project: ProtoProject;
  indexLabel: string;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stripRef.current;
    const glow = glowRef.current;
    if (!el || !glow) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    glow.style.opacity = "1";
    glow.style.background = `radial-gradient(360px circle at ${x}px ${y}px, rgba(255,255,255,0.13), rgba(255,255,255,0.03) 42%, transparent 72%)`;
  };

  const onLeave = () => {
    if (glowRef.current) {
      glowRef.current.style.opacity = "0";
    }
  };

  const innerContent = (
    <div
      ref={stripRef}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className="group relative flex flex-col justify-between gap-4 overflow-hidden border-b border-white/[0.12] bg-[#06080C] px-6 py-6 transition-colors duration-300 hover:bg-[#0A0D14] sm:flex-row sm:items-center sm:px-8"
    >
      {/* Live cursor spotlight glow */}
      <div
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300"
      />

      <div className="relative z-10 flex items-baseline gap-5">
        <span
          className="text-[11px] tracking-[0.2em] text-[#B5B3AB] tabular-nums"
          style={{ fontFamily: FONT_MONO }}
        >
          {indexLabel}
        </span>
        <div>
          <h3
            className="text-[26px] leading-none tracking-[-0.02em] text-white sm:text-[32px]"
            style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
          >
            {project.name}
          </h3>
          <p
            className="mt-2 text-[13.5px] leading-snug text-[#E0DED7]"
            style={{ fontFamily: FONT_SANS }}
          >
            {project.line}
          </p>
        </div>
      </div>

      <div className="relative z-10 flex items-center gap-6 sm:shrink-0">
        <span
          className="text-[11px] tracking-[0.18em] text-[#B5B3AB] uppercase"
          style={{ fontFamily: FONT_MONO }}
        >
          {project.discipline} · {project.year}
        </span>
        {project.href ? (
          <span
            className="inline-flex h-8 w-8 items-center justify-center border border-white/20 text-[13px] text-white transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-white/60"
            aria-hidden="true"
          >
            ↗
          </span>
        ) : (
          <span
            className="border border-white/15 px-2.5 py-1 text-[10px] tracking-[0.18em] text-[#B5B3AB] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            Engine
          </span>
        )}
      </div>
    </div>
  );

  if (project.href) {
    return (
      <a
        href={project.href}
        target="_blank"
        rel="noreferrer"
        className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
      >
        {innerContent}
      </a>
    );
  }

  return innerContent;
}

function SpatialCylinderGallery() {
  const visualProjects = useMemo(
    () => protoProjects.filter((p) => Boolean(p.image)),
    [],
  );
  const systemsProjects = useMemo(
    () => protoProjects.filter((p) => !p.image),
    [],
  );

  const count = visualProjects.length; // 5
  const stepDeg = 360 / count; // 72 deg

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const plateRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [radius, setRadius] = useState(520);
  const [activeIndex, setActiveIndex] = useState(0);
  const [inspected, setInspected] = useState<ProtoProject | null>(null);

  const physRef = useRef({
    angle: 0, // current ring rotation in degrees (front item i sits at angle = -i * stepDeg)
    vel: 0,
    targetAngle: 0 as number | null,
    dragging: false,
    captured: false,
    startX: 0,
    lastX: 0,
    totalDragPx: 0,
    lastActiveIdx: 0,
  });

  // Responsive cylinder radius (520px desktop, scaled cleanly for narrow screens)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w < 540) setRadius(285);
      else if (w < 820) setRadius(390);
      else setRadius(520);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Close lightbox on Escape
  useEffect(() => {
    if (!inspected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInspected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inspected]);

  const rotateToIndex = useCallback(
    (targetIdx: number) => {
      const st = physRef.current;
      const desiredMod = -targetIdx * stepDeg;
      // Shortest angular delta from current angle
      let delta = ((desiredMod - st.angle) % 360 + 540) % 360 - 180;
      if (Math.abs(delta) < 0.01) delta = 0;
      st.vel = 0;
      st.targetAngle = st.angle + delta;
    },
    [stepDeg],
  );

  const stepRing = useCallback(
    (dir: 1 | -1) => {
      const st = physRef.current;
      const base =
        st.targetAngle !== null
          ? st.targetAngle
          : Math.round(st.angle / stepDeg) * stepDeg;
      st.vel = 0;
      st.targetAngle = base - dir * stepDeg;
    },
    [stepDeg],
  );

  // 60-120fps rotational inertia + snap-to-nearest physics loop
  useEffect(() => {
    let rafId = 0;
    let prev = performance.now();

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - prev) / 1000, 0.05);
      const dt60 = dt * 60;
      prev = now;

      const st = physRef.current;

      if (!st.dragging) {
        if (st.targetAngle !== null) {
          const diff = st.targetAngle - st.angle;
          // Critically damped spring ease
          const ease = 1 - Math.pow(0.84, dt60);
          st.angle += diff * ease;
          if (Math.abs(diff) < 0.05) {
            st.angle = st.targetAngle;
            st.targetAngle = null;
          }
        } else if (Math.abs(st.vel) > 0.01) {
          st.angle += st.vel * dt60;
          st.vel *= Math.pow(0.925, dt60);
          // Once momentum softens, snap cleanly to nearest exhibition slot
          if (Math.abs(st.vel) < 0.22) {
            st.vel = 0;
            st.targetAngle = Math.round(st.angle / stepDeg) * stepDeg;
          }
        }
      }

      // Apply 3D ring transform directly (zero React re-renders per frame)
      if (ringRef.current) {
        ringRef.current.style.transform = `translateZ(${-radius}px) rotateY(${st.angle}deg)`;
      }

      // Compute front-most active index & per-plate spatial depth shading
      const rawIdx = Math.round(-st.angle / stepDeg);
      const normIdx = ((rawIdx % count) + count) % count;

      if (normIdx !== st.lastActiveIdx) {
        st.lastActiveIdx = normIdx;
        setActiveIndex(normIdx);
      }

      for (let i = 0; i < count; i++) {
        const node = plateRefs.current[i];
        if (!node) continue;
        const plateWorldDeg = i * stepDeg + st.angle;
        const rad = (plateWorldDeg * Math.PI) / 180;
        const frontness = (Math.cos(rad) + 1) * 0.5; // 1 = front, 0 = back
        const opacity = 0.24 + 0.76 * Math.pow(frontness, 1.45);
        const brightness = 0.45 + 0.55 * Math.pow(frontness, 1.2);
        node.style.opacity = opacity.toFixed(3);
        node.style.filter = `brightness(${brightness.toFixed(3)})`;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [count, radius, stepDeg]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const st = physRef.current;
    st.dragging = true;
    st.captured = false;
    st.targetAngle = null;
    st.vel = 0;
    st.startX = e.clientX;
    st.lastX = e.clientX;
    st.totalDragPx = 0;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = physRef.current;
    if (!st.dragging) return;
    const dx = e.clientX - st.lastX;
    st.lastX = e.clientX;
    st.totalDragPx += Math.abs(dx);
    if (!st.captured && st.totalDragPx > 5) {
      e.currentTarget.setPointerCapture(e.pointerId);
      st.captured = true;
    }
    const degDelta = dx * 0.26;
    st.angle += degDelta;
    st.vel = degDelta;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const st = physRef.current;
    if (!st.dragging) return;
    st.dragging = false;
    st.captured = false;
    // If released without momentum, snap to nearest plate
    if (Math.abs(st.vel) < 0.25) {
      st.vel = 0;
      st.targetAngle = Math.round(st.angle / stepDeg) * stepDeg;
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    // Respond smoothly to horizontal trackpad swipe or Shift+Wheel without blocking normal vertical scroll
    const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (Math.abs(horiz) > 4) {
      const st = physRef.current;
      st.targetAngle = null;
      st.vel = Math.max(-5.5, Math.min(5.5, st.vel - horiz * 0.032));
    }
  };

  const handlePlateClick = (idx: number, project: ProtoProject) => {
    // Ignore clicks that were actually drags
    if (physRef.current.totalDragPx > 10) return;
    if (idx === activeIndex) {
      setInspected(project);
    } else {
      rotateToIndex(idx);
    }
  };

  return (
    <section
      aria-label="Selected Works — 3D Exhibition Ring"
      className="relative w-full overflow-hidden border-b border-white/[0.12] bg-[#050608] py-20 md:py-28"
    >
      {/* Subtle architectural obsidian floor sheen horizon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[56%] h-px bg-gradient-to-r from-transparent via-white/15 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[56%] h-56"
        style={{
          background:
            "radial-gradient(60% 100% at 50% 0%, rgba(255,255,255,0.045) 0%, rgba(5,6,8,0) 75%)",
        }}
      />

      {/* Section Header + Precision Controls */}
      <div className="mx-auto flex w-full max-w-[1380px] flex-wrap items-end justify-between gap-6 px-6 sm:px-10">
        <div>
          <h2 className="text-[clamp(2.4rem,4.6vw,4rem)] leading-[0.96] tracking-[-0.025em] text-white"
            style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
          >
            Selected Works
          </h2>
        </div>

        <div className="flex items-center gap-4">
          <span
            className="text-[11px] tracking-[0.2em] text-[#B5B3AB] uppercase tabular-nums"
            style={{ fontFamily: FONT_MONO }}
          >
            0{activeIndex + 1} / 0{count}
          </span>
          <div className="flex items-center border border-white/20 bg-[#080A0F]">
            <button
              type="button"
              onClick={() => stepRing(-1)}
              aria-label="Previous project"
              className="px-3.5 py-2 font-mono text-[13px] text-[#E0DED7] transition-colors hover:bg-white hover:text-[#050608]"
            >
              ←
            </button>
            <span className="h-4 w-px bg-white/15" />
            <button
              type="button"
              onClick={() => stepRing(1)}
              aria-label="Next project"
              className="px-3.5 py-2 font-mono text-[13px] text-[#E0DED7] transition-colors hover:bg-white hover:text-[#050608]"
            >
              →
            </button>
          </div>
        </div>
      </div>

      {/* Full-Viewport 3D Cylindrical Ring */}
      <div
        ref={viewportRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        className="relative mt-12 h-[430px] w-full touch-pan-y select-none cursor-grab active:cursor-grabbing sm:h-[500px] md:h-[540px]"
        style={{
          perspective: "1600px",
          perspectiveOrigin: "50% 42%",
        }}
      >
        <div
          ref={ringRef}
          className="absolute inset-0 m-auto"
          style={{
            transformStyle: "preserve-3d",
            transform: `translateZ(${-radius}px) rotateY(0deg)`,
          }}
        >
          {visualProjects.map((project, i) => {
            const isFront = i === activeIndex;
            const slotAngle = i * stepDeg;
            return (
              <div
                key={project.name}
                ref={(el) => {
                  plateRefs.current[i] = el;
                }}
                onClick={() => handlePlateClick(i, project)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handlePlateClick(i, project);
                  }
                }}
                aria-label={
                  isFront
                    ? `Inspect ${project.name}`
                    : `Rotate ${project.name} to front`
                }
                className="group absolute left-1/2 top-[44%] w-[290px] -translate-x-1/2 -translate-y-1/2 sm:w-[410px] md:w-[490px]"
                style={{
                  transformStyle: "preserve-3d",
                  transform: `rotateY(${slotAngle}deg) translateZ(${radius}px)`,
                  backfaceVisibility: "visible",
                }}
              >
                {/* Floating Architectural Project Plate */}
                <div
                  className={`relative overflow-hidden border bg-[#080A0F] transition-colors duration-300 ${
                    isFront
                      ? "border-white/40 shadow-[0_30px_90px_rgba(0,0,0,0.88)]"
                      : "border-white/15"
                  }`}
                >
                  {/* Top specular hairline */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 z-20 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent"
                  />

                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0A0D13]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={project.image}
                      alt={project.name}
                      draggable={false}
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.025]"
                      style={{
                        objectPosition: project.objectPosition ?? "center",
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050608] via-[#050608]/25 to-transparent"
                    />
                    {isFront && (
                      <div
                        className="absolute right-3.5 top-3.5 border border-white/30 bg-[#050608]/80 px-2.5 py-1 text-[10px] tracking-[0.18em] text-white uppercase backdrop-blur-sm"
                        style={{ fontFamily: FONT_MONO }}
                      >
                        Inspect
                      </div>
                    )}
                  </div>

                  {/* Crisp High-Contrast Plate Caption */}
                  <div className="flex items-end justify-between gap-4 border-t border-white/[0.1] bg-[#07090E] px-5 py-4">
                    <div className="min-w-0">
                      <p
                        className="text-[10px] tracking-[0.18em] text-[#B5B3AB] uppercase"
                        style={{ fontFamily: FONT_MONO }}
                      >
                        {project.discipline} · {project.year}
                      </p>
                      <h3
                        className="mt-1 truncate text-[26px] leading-none tracking-[-0.02em] text-white sm:text-[30px]"
                        style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                      >
                        {project.name}
                      </h3>
                    </div>
                    <span
                      className="shrink-0 text-[11px] tracking-[0.16em] text-[#E0DED7] uppercase"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      0{i + 1}
                    </span>
                  </div>
                </div>

                {/* Glossy Obsidian Floor Reflection directly beneath plate */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none relative mt-2.5 h-[96px] w-full overflow-hidden sm:h-[120px]"
                  style={{
                    WebkitMaskImage:
                      "linear-gradient(to bottom, rgba(0,0,0,0.46) 0%, rgba(0,0,0,0.16) 40%, rgba(0,0,0,0) 88%)",
                    maskImage:
                      "linear-gradient(to bottom, rgba(0,0,0,0.46) 0%, rgba(0,0,0,0.16) 40%, rgba(0,0,0,0) 88%)",
                  }}
                >
                  <div
                    className="h-full w-full overflow-hidden border border-white/15 bg-[#080A0F]"
                    style={{
                      transform: "scaleY(-1)",
                      filter: "blur(1.2px) saturate(0.85)",
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={project.image}
                      alt=""
                      draggable={false}
                      className="h-[190px] w-full object-cover"
                      style={{
                        objectPosition: project.objectPosition ?? "center",
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Active Front Plate Summary Strip */}
      <div className="mx-auto mt-2 flex w-full max-w-[1380px] flex-col items-center justify-between gap-4 px-6 sm:flex-row sm:px-10">
        <p
          className="text-center text-[14px] text-[#E0DED7] sm:text-left"
          style={{ fontFamily: FONT_SANS }}
        >
          {visualProjects[activeIndex]?.line}
        </p>
        <div className="flex items-center gap-3">
          {visualProjects.map((proj, idx) => (
            <button
              key={proj.name}
              type="button"
              onClick={() => rotateToIndex(idx)}
              aria-label={`Jump to ${proj.name}`}
              className={`h-1.5 transition-all duration-300 ${
                idx === activeIndex
                  ? "w-8 bg-white"
                  : "w-2 bg-white/25 hover:bg-white/60"
              }`}
            />
          ))}
        </div>
      </div>

      {/* 3 Sculpted Monochrome Strips for Systems / ML Works */}
      <div className="mx-auto mt-16 w-full max-w-[1380px] px-6 sm:px-10">
        <div className="mb-4 flex items-center justify-between">
          <span
            className="text-[11px] tracking-[0.22em] text-[#B5B3AB] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            SYSTEMS &amp; MACHINE LEARNING ARTIFACTS
          </span>
          <span
            className="text-[11px] tracking-[0.18em] text-[#B5B3AB] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            03 WORKS
          </span>
        </div>
        <div className="border-t border-white/[0.12]">
          {systemsProjects.map((project, idx) => (
            <SystemsSpotlightStrip
              key={project.name}
              project={project}
              indexLabel={`0${count + idx + 1}`}
            />
          ))}
        </div>
      </div>

      {/* Click-to-Inspect Lightbox Overlay */}
      <AnimatePresence>
        {inspected && (
          <motion.div
            key="project-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={() => setInspected(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#050608]/92 p-5 backdrop-blur-xl sm:p-10"
            role="dialog"
            aria-modal="true"
            aria-label={inspected.name}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 10 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-4xl overflow-hidden border border-white/25 bg-[#080A0F] shadow-[0_40px_120px_rgba(0,0,0,0.95)]"
            >
              {/* Top Bar */}
              <div className="flex items-center justify-between border-b border-white/[0.12] px-6 py-4">
                <span
                  className="text-[11px] tracking-[0.2em] text-[#B5B3AB] uppercase"
                  style={{ fontFamily: FONT_MONO }}
                >
                  {inspected.discipline} · {inspected.year}
                </span>
                <button
                  type="button"
                  onClick={() => setInspected(null)}
                  className="border border-white/20 px-3 py-1 font-mono text-[11px] tracking-[0.18em] text-[#E0DED7] uppercase transition-colors hover:bg-white hover:text-[#050608]"
                >
                  Esc ×
                </button>
              </div>

              {/* High-Res Screenshot */}
              {inspected.image && (
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#050608]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={inspected.image}
                    alt={inspected.name}
                    className="h-full w-full object-cover"
                    style={{
                      objectPosition: inspected.objectPosition ?? "center",
                    }}
                  />
                </div>
              )}

              {/* Lightbox Footer */}
              <div className="flex flex-col justify-between gap-5 border-t border-white/[0.12] bg-[#07090E] px-6 py-6 sm:flex-row sm:items-center sm:px-8">
                <div>
                  <h3
                    className="text-[34px] leading-none tracking-[-0.02em] text-white sm:text-[42px]"
                    style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                  >
                    {inspected.name}
                  </h3>
                  <p
                    className="mt-2.5 text-[14px] text-[#E0DED7]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {inspected.line}
                  </p>
                </div>

                {inspected.href ? (
                  <a
                    href={inspected.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center justify-center gap-2 border border-white bg-white px-5 py-2.5 font-mono text-[11px] font-medium tracking-[0.18em] text-[#050608] uppercase transition-colors hover:bg-transparent hover:text-white"
                  >
                    <span>Visit</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                ) : (
                  <span
                    className="shrink-0 border border-white/20 px-4 py-2 text-[11px] tracking-[0.18em] text-[#B5B3AB] uppercase"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    Native Binary
                  </span>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}


/* ============================================================================
   SECTION 4: HonorsPhysicsVault (REAL 2D RIGID-BODY COLLIDING OBSIDIAN PLAQUES)
   ============================================================================ */

interface PlaqueBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  angle: number;
  omega: number;
  homeX: number;
  homeY: number;
}

function HonorsPhysicsVault() {
  const vaultRef = useRef<HTMLDivElement | null>(null);
  const plaqueRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sheenRefs = useRef<(HTMLDivElement | null)[]>([]);

  const simRef = useRef({
    bodies: [] as PlaqueBody[],
    vaultW: 1000,
    vaultH: 280,
    cursorX: -9999,
    cursorY: -9999,
    cursorActive: false,
    dragIdx: -1,
    dragOffsetX: 0,
    dragOffsetY: 0,
    lastDragX: 0,
    lastDragY: 0,
    lastDragTime: 0,
    throwVx: 0,
    throwVy: 0,
  });

  useEffect(() => {
    const vault = vaultRef.current;
    if (!vault) return;

    const layoutBodies = (preserveMotion: boolean) => {
      const rect = vault.getBoundingClientRect();
      const vw = Math.max(300, rect.width);
      const vh = Math.max(240, rect.height);
      const sim = simRef.current;
      sim.vaultW = vw;
      sim.vaultH = vh;

      const n = protoAwards.length; // 4
      const compact = vw < 760;
      const cols = compact ? 2 : 4;
      const rows = compact ? 2 : 1;
      const padX = compact ? 14 : 26;
      const gapX = compact ? 12 : 20;
      const plaqueW = Math.min(
        compact ? 290 : 300,
        Math.floor((vw - padX * 2 - gapX * (cols - 1)) / cols),
      );
      const plaqueH = compact ? 104 : 132;

      const totalGridW = plaqueW * cols + gapX * (cols - 1);
      const startX = (vw - totalGridW) * 0.5;
      const gapY = 18;
      const totalGridH = plaqueH * rows + gapY * (rows - 1);
      const startY = (vh - totalGridH) * 0.5;

      const nextBodies: PlaqueBody[] = [];
      for (let i = 0; i < n; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const homeX = startX + col * (plaqueW + gapX);
        const homeY = startY + row * (plaqueH + gapY);

        const prev = sim.bodies[i];
        if (preserveMotion && prev) {
          nextBodies.push({
            ...prev,
            w: plaqueW,
            h: plaqueH,
            homeX,
            homeY,
            x: Math.max(8, Math.min(vw - plaqueW - 8, prev.x)),
            y: Math.max(8, Math.min(vh - plaqueH - 8, prev.y)),
          });
        } else {
          nextBodies.push({
            x: homeX,
            y: homeY,
            vx: 0,
            vy: 0,
            w: plaqueW,
            h: plaqueH,
            angle: (i % 2 === 0 ? -1 : 1) * 0.65,
            omega: 0,
            homeX,
            homeY,
          });
        }

        const el = plaqueRefs.current[i];
        if (el) {
          el.style.width = `${plaqueW}px`;
          el.style.height = `${plaqueH}px`;
        }
      }
      sim.bodies = nextBodies;
    };

    layoutBodies(false);
    const ro = new ResizeObserver(() => layoutBodies(true));
    ro.observe(vault);

    let rafId = 0;
    let prevTime = performance.now();

    const step = (now: number) => {
      rafId = requestAnimationFrame(step);
      const dt = Math.min((now - prevTime) / 1000, 0.04);
      const dt60 = dt * 60;
      prevTime = now;

      const sim = simRef.current;
      const bodies = sim.bodies;
      const n = bodies.length;
      const wallPad = 8;

      // 1. Apply forces: gentle home spring + cursor repulsion + angular damping
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (i === sim.dragIdx) {
          b.angle *= Math.pow(0.86, dt60);
          continue;
        }

        // Gentle spring pull back to architectural resting bay
        const dxHome = b.homeX - b.x;
        const dyHome = b.homeY - b.y;
        b.vx += dxHome * 0.015 * dt60;
        b.vy += dyHome * 0.015 * dt60;

        // Cursor repulsion field physically nudging & pushing plaques away
        if (sim.cursorActive && sim.dragIdx === -1) {
          const cx = b.x + b.w * 0.5;
          const cy = b.y + b.h * 0.5;
          const rx = cx - sim.cursorX;
          const ry = cy - sim.cursorY;
          const dist = Math.hypot(rx, ry) || 1;
          const influenceR = Math.max(b.w, b.h) * 0.85 + 78;

          if (dist < influenceR) {
            const strength = Math.pow(1 - dist / influenceR, 1.5) * 2.55 * dt60;
            const nx = rx / dist;
            const ny = ry / dist;
            b.vx += nx * strength;
            b.vy += ny * strength;
            // Off-center torque for tactile physical twist
            const torque = (nx * (sim.cursorY - cy) - ny * (sim.cursorX - cx)) * 0.0014;
            b.omega += torque * strength;
          }
        }

        // Restoring angular spring back toward crisp horizontal alignment
        b.omega += -b.angle * 0.032 * dt60;

        // Friction damping
        const linDamp = Math.pow(0.915, dt60);
        const angDamp = Math.pow(0.88, dt60);
        b.vx *= linDamp;
        b.vy *= linDamp;
        b.omega *= angDamp;

        b.x += b.vx * dt60;
        b.y += b.vy * dt60;
        b.angle = Math.max(-14, Math.min(14, b.angle + b.omega * dt60));
      }

      // 2. Plaque-to-plaque 2D rigid-body collisions & impulse deflection
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = bodies[i];
          const b = bodies[j];

          const aCx = a.x + a.w * 0.5;
          const aCy = a.y + a.h * 0.5;
          const bCx = b.x + b.w * 0.5;
          const bCy = b.y + b.h * 0.5;

          const overlapX = (a.w + b.w) * 0.5 + 6 - Math.abs(bCx - aCx);
          const overlapY = (a.h + b.h) * 0.5 + 6 - Math.abs(bCy - aCy);

          if (overlapX > 0 && overlapY > 0) {
            const aPinned = i === sim.dragIdx;
            const bPinned = j === sim.dragIdx;
            const restitution = 0.72;

            if (overlapX < overlapY) {
              const sign = bCx >= aCx ? 1 : -1;
              if (!aPinned && !bPinned) {
                a.x -= sign * overlapX * 0.5;
                b.x += sign * overlapX * 0.5;
              } else if (aPinned) {
                b.x += sign * overlapX;
              } else {
                a.x -= sign * overlapX;
              }

              const relVx = b.vx - a.vx;
              if (relVx * sign < 0) {
                const impulse = (-(1 + restitution) * relVx) * 0.5;
                if (!aPinned) a.vx -= impulse;
                if (!bPinned) b.vx += impulse;
                const spin = Math.max(-1.6, Math.min(1.6, impulse * 0.14));
                if (!aPinned) a.omega -= spin;
                if (!bPinned) b.omega += spin;
              }
            } else {
              const sign = bCy >= aCy ? 1 : -1;
              if (!aPinned && !bPinned) {
                a.y -= sign * overlapY * 0.5;
                b.y += sign * overlapY * 0.5;
              } else if (aPinned) {
                b.y += sign * overlapY;
              } else {
                a.y -= sign * overlapY;
              }

              const relVy = b.vy - a.vy;
              if (relVy * sign < 0) {
                const impulse = (-(1 + restitution) * relVy) * 0.5;
                if (!aPinned) a.vy -= impulse;
                if (!bPinned) b.vy += impulse;
                const spin = Math.max(-1.6, Math.min(1.6, impulse * 0.12));
                if (!aPinned) a.omega += spin;
                if (!bPinned) b.omega -= spin;
              }
            }
          }
        }
      }

      // 3. Vault wall collisions with metallic deflection
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        const minX = wallPad;
        const maxX = sim.vaultW - b.w - wallPad;
        const minY = wallPad;
        const maxY = sim.vaultH - b.h - wallPad;
        const bounce = 0.62;

        if (b.x < minX) {
          b.x = minX;
          if (b.vx < 0) {
            b.vx = -b.vx * bounce;
            b.omega += b.vy * 0.08;
          }
        } else if (b.x > maxX) {
          b.x = maxX;
          if (b.vx > 0) {
            b.vx = -b.vx * bounce;
            b.omega -= b.vy * 0.08;
          }
        }

        if (b.y < minY) {
          b.y = minY;
          if (b.vy < 0) {
            b.vy = -b.vy * bounce;
            b.omega -= b.vx * 0.08;
          }
        } else if (b.y > maxY) {
          b.y = maxY;
          if (b.vy > 0) {
            b.vy = -b.vy * bounce;
            b.omega += b.vx * 0.08;
          }
        }

        // Commit GPU-accelerated transform directly to plaque DOM node
        const el = plaqueRefs.current[i];
        if (el) {
          const lift = i === sim.dragIdx ? 1.03 : 1.0;
          el.style.transform = `translate3d(${b.x.toFixed(2)}px, ${b.y.toFixed(
            2,
          )}px, 0) rotate(${b.angle.toFixed(2)}deg) scale(${lift})`;
        }

        // Dynamic metallic edge sheen driven by velocity + cursor proximity
        const sheenEl = sheenRefs.current[i];
        if (sheenEl) {
          const speed = Math.hypot(b.vx, b.vy);
          const sheenAngle = 115 + b.angle * 4 + b.vx * 3.5;
          const intensity = Math.min(0.36, 0.07 + speed * 0.025 + (i === sim.dragIdx ? 0.14 : 0));
          sheenEl.style.background = `linear-gradient(${sheenAngle.toFixed(
            1,
          )}deg, transparent 15%, rgba(255,255,255,${intensity.toFixed(
            3,
          )}) 48%, transparent 82%)`;
        }
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const onVaultPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const vault = vaultRef.current;
    if (!vault) return;
    const rect = vault.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sim = simRef.current;
    sim.cursorX = x;
    sim.cursorY = y;
    sim.cursorActive = true;

    if (sim.dragIdx !== -1) {
      const b = sim.bodies[sim.dragIdx];
      if (!b) return;
      const now = e.timeStamp;
      const dtMs = Math.max(8, now - sim.lastDragTime);
      const nextX = x - sim.dragOffsetX;
      const nextY = y - sim.dragOffsetY;

      sim.throwVx = ((nextX - sim.lastDragX) / dtMs) * 16.6;
      sim.throwVy = ((nextY - sim.lastDragY) / dtMs) * 16.6;
      sim.lastDragX = nextX;
      sim.lastDragY = nextY;
      sim.lastDragTime = now;

      b.x = Math.max(8, Math.min(sim.vaultW - b.w - 8, nextX));
      b.y = Math.max(8, Math.min(sim.vaultH - b.h - 8, nextY));
      b.vx = 0;
      b.vy = 0;
    }
  };

  const onVaultPointerLeave = () => {
    const sim = simRef.current;
    sim.cursorActive = false;
  };

  const onPlaquePointerDown = (
    idx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const vault = vaultRef.current;
    if (!vault) return;
    e.stopPropagation();
    vault.setPointerCapture(e.pointerId);

    const rect = vault.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sim = simRef.current;
    const b = sim.bodies[idx];
    if (!b) return;

    sim.dragIdx = idx;
    sim.dragOffsetX = x - b.x;
    sim.dragOffsetY = y - b.y;
    sim.lastDragX = b.x;
    sim.lastDragY = b.y;
    sim.lastDragTime = e.timeStamp;
    sim.throwVx = 0;
    sim.throwVy = 0;
  };

  const onVaultPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const vault = vaultRef.current;
    if (vault && vault.hasPointerCapture(e.pointerId)) {
      vault.releasePointerCapture(e.pointerId);
    }
    const sim = simRef.current;
    if (sim.dragIdx !== -1) {
      const b = sim.bodies[sim.dragIdx];
      if (b) {
        // Toss plaque with capped realistic velocity
        b.vx = Math.max(-22, Math.min(22, sim.throwVx * 1.15));
        b.vy = Math.max(-22, Math.min(22, sim.throwVy * 1.15));
        b.omega = (b.vx - b.vy) * 0.14;
      }
      sim.dragIdx = -1;
    }
  };

  return (
    <section
      aria-label="Honors — Sculpted Obsidian Physics Vault"
      className="relative w-full bg-[#050608] py-20 md:py-28"
    >
      <div className="mx-auto w-full max-w-[1380px] px-6 sm:px-10">
        {/* Header */}
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[clamp(2.4rem,4.6vw,4rem)] leading-[0.96] tracking-[-0.025em] text-white"
              style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
            >
              Recognition
            </h2>
          </div>
          <span
            className="text-[11px] tracking-[0.2em] text-[#B5B3AB] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            PUSH · GRAB · TOSS
          </span>
        </div>

        {/* Interactive Hairline Physics Vault (h-[280px]) */}
        <div
          ref={vaultRef}
          onPointerMove={onVaultPointerMove}
          onPointerLeave={onVaultPointerLeave}
          onPointerUp={onVaultPointerUp}
          onPointerCancel={onVaultPointerUp}
          className="relative h-[280px] w-full overflow-hidden border border-white/20 bg-[#07090D] select-none touch-none"
        >
          {/* Subtle architectural vault crosshairs & overhead studio lighting */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(65% 90% at 50% 0%, rgba(255,255,255,0.065) 0%, rgba(7,9,13,0) 72%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-white/[0.05]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/[0.05]"
          />

          {/* 4 Heavy Tactile Sculpted Obsidian-and-Silver Plaques */}
          {protoAwards.map((award, idx) => (
            <div
              key={award.title}
              ref={(el) => {
                plaqueRefs.current[idx] = el;
              }}
              onPointerDown={(e) => onPlaquePointerDown(idx, e)}
              className="absolute left-0 top-0 flex cursor-grab flex-col justify-between overflow-hidden border border-white/25 bg-gradient-to-br from-[#11151E] via-[#090C12] to-[#050608] p-4 shadow-[0_14px_34px_rgba(0,0,0,0.85)] active:cursor-grabbing sm:p-5"
              style={{
                willChange: "transform",
              }}
            >
              {/* Metallic top specular bevel */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-white/15 via-white/75 to-white/15"
              />
              {/* Velocity-reactive metallic sheen */}
              <div
                ref={(el) => {
                  sheenRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              />

              <div className="relative z-10 flex items-center justify-between gap-2">
                <span
                  className="text-[10px] tracking-[0.2em] text-[#B5B3AB] uppercase tabular-nums"
                  style={{ fontFamily: FONT_MONO }}
                >
                  {award.year}
                </span>
                <span className="h-1.5 w-1.5 bg-white/70" />
              </div>

              <div className="relative z-10">
                <h3
                  className="text-[20px] leading-[1.06] tracking-[-0.015em] text-white sm:text-[23px]"
                  style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                >
                  {award.title}
                </h3>
                <p
                  className="mt-1.5 text-[11px] tracking-[0.06em] text-[#E0DED7]"
                  style={{ fontFamily: FONT_SANS }}
                >
                  {award.issuer}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
   MAIN COMPONENT EXPORT: ProtoIglooSpatial
   ============================================================================ */

export default function StudioSections() {
  return (
    <div className="relative z-10 w-full bg-[#050608] text-white selection:bg-white selection:text-[#050608]">
{/* 2. Projects — Full-Viewport 3D Cylindrical Exhibition Ring + Mirror Reflections */}
      <SpatialCylinderGallery />
{/* 4. Honors — Real 2D Physics-Colliding Sculpted Obsidian Vault */}
      <HonorsPhysicsVault />

      {/* High-Contrast Architectural Footer */}
      <footer className="border-t border-white/[0.12] bg-[#050608] pb-24 pt-12">
        <div className="mx-auto flex w-full max-w-[1380px] flex-col justify-between gap-8 px-6 sm:flex-row sm:items-end sm:px-10">
          <div>
            <p
              className="text-[28px] leading-none tracking-[-0.02em] text-white"
              style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
            >
              {identity.name}
            </p>
            <a
              href={`mailto:${identity.email}`}
              className="mt-2.5 inline-block text-[13px] tracking-[0.12em] text-[#E0DED7] transition-colors hover:text-white"
              style={{ fontFamily: FONT_MONO }}
            >
              {identity.email}
            </a>
          </div>

          <nav aria-label="External profiles" className="flex flex-wrap gap-6">
            {identity.links.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noreferrer"
                className="group inline-flex items-center gap-1.5 text-[11px] tracking-[0.2em] text-[#E0DED7] uppercase transition-colors hover:text-white"
                style={{ fontFamily: FONT_MONO }}
              >
                <span>{link.label}</span>
                <span
                  aria-hidden="true"
                  className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                >
                  ↗
                </span>
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
