"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  archiveWorks,
  featuredWorks,
  protoAwards,
  type ProtoProject,
} from "./studioData";

/* ============================================================================
   TYPOGRAPHY & GALLERY WHITE PALETTE TOKENS
   Crisp gallery alabaster/white (#FFFFFF / #F8F7F4 / #111215 / #55575F)
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/* ============================================================================
   PART A: FeaturedHorizontalRunway
   4 Monumental Landscape Works — Sticky GPU Sideways Scroll Runway (120 FPS)
   ============================================================================ */

function FeaturedHorizontalRunway() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const viewportEl = viewportRef.current;
    const sheetEl = sheetRef.current;
    const trackEl = trackRef.current;
    if (!sectionEl || !viewportEl || !sheetEl || !trackEl) return;

    const metrics = {
      sectionTop: 0,
      maxStickyScroll: 1,
      vh: 1,
      maxDx: 0,
      isDesktop: false,
    };

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isNearViewport = true;
    let rafId = 0;
    let lastSheetTransform = "INIT";
    let lastSheetVisible: boolean | null = null;

    const setSheetState = (visible: boolean, transform: string) => {
      if (visible !== lastSheetVisible) {
        lastSheetVisible = visible;
        sheetEl.style.visibility = visible ? "visible" : "hidden";
        sheetEl.style.pointerEvents = visible ? "auto" : "none";
      }
      if (transform !== lastSheetTransform) {
        lastSheetTransform = transform;
        sheetEl.style.transform = transform;
      }
    };

    const applyProgress = () => {
      rafId = 0;

      const vh = metrics.vh;
      const scrolledPastTop = window.scrollY - metrics.sectionTop;

      if (prefersReducedMotion) {
        setSheetState(scrolledPastTop >= -2, "");
        trackEl.style.transform = "";
        return;
      }

      // 1:1 thelinestudio.com linear corner tilt: (15% X, 110% Y, +15deg) -> (0, 0, 0deg) over vh / 1.12
      const enterSpan = vh / 1.12;
      const pIn = clamp(scrolledPastTop / enterSpan, 0, 1);

      if (pIn <= 0.0005) {
        setSheetState(false, "translate3d(15%, 110%, 0) rotate(15deg)");
      } else if (pIn >= 0.9995) {
        setSheetState(true, "");
      } else {
        const rem = 1 - pIn;
        const tx = 15 * rem;
        const ty = 110 * rem;
        const deg = 15 * rem;
        setSheetState(
          true,
          `translate3d(${tx.toFixed(3)}%, ${ty.toFixed(3)}%, 0) rotate(${deg.toFixed(3)}deg)`,
        );
      }

      if (!metrics.isDesktop || metrics.maxDx <= 0) {
        trackEl.style.transform = "";
        return;
      }

      // Hold dx = 0 while tilting so Alta Systems + Virgilio Acoustics ride cleanly on the slanted sheet,
      // then glide smoothly across all 4 projects once the sheet settles flat (scrolledPastTop >= enterSpan * 0.92).
      const horizStart = enterSpan * 0.92;
      const horizSpan = Math.max(1, metrics.maxStickyScroll - horizStart);
      const pHoriz = clamp((scrolledPastTop - horizStart) / horizSpan, 0, 1);
      const dx = pHoriz * metrics.maxDx;

      trackEl.style.transform =
        dx <= 0.01 ? "" : `translate3d(${(-dx).toFixed(2)}px, 0, 0)`;
    };

    const measure = () => {
      metrics.isDesktop = window.innerWidth >= 768;
      metrics.vh = Math.max(1, window.innerHeight);
      const rect = sectionEl.getBoundingClientRect();
      metrics.sectionTop = rect.top + window.scrollY;
      metrics.maxStickyScroll = Math.max(
        1,
        sectionEl.offsetHeight - metrics.vh,
      );
      metrics.maxDx = Math.max(0, trackEl.scrollWidth - viewportEl.clientWidth);
      applyProgress();
    };

    const scheduleUpdate = () => {
      if (!isNearViewport) return;
      if (!rafId) {
        rafId = requestAnimationFrame(applyProgress);
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      measure();
    };

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(sectionEl);
    ro.observe(trackEl);

    const io = new IntersectionObserver(
      (entries) => {
        const intersecting = Boolean(entries[0]?.isIntersecting);
        const wasNear = isNearViewport;
        isNearViewport = intersecting;
        if (intersecting) {
          measure();
        } else if (wasNear) {
          // Commit clamped boundary frame cleanly when leaving viewport
          applyProgress();
        }
      },
      { rootMargin: "240px 0px" },
    );
    io.observe(sectionEl);

    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", measure);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label="Projects — Featured Horizontal Showcase"
      className="pointer-events-none relative min-h-[195vh] w-full bg-transparent md:min-h-[400vh]"
    >
      <div
        ref={viewportRef}
        className="pointer-events-none sticky top-0 min-h-dvh w-full overflow-hidden md:h-dvh"
      >
        {/* 1:1 thelinestudio.com +15deg slanted crisp white paper sheet rising OVER the pinned Koi Pond */}
        <div
          ref={sheetRef}
          className="pointer-events-auto relative flex min-h-dvh w-full origin-top-left flex-col justify-center py-20 will-change-transform md:h-full md:py-0"
          style={{
            transform: "translate3d(15%, 110%, 0) rotate(15deg)",
            visibility: "hidden",
            pointerEvents: "none",
          }}
        >
          {/* Crisp rectangular white paper surface starting at left: 0 (exposes sharp 90deg top-left corner) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 -bottom-[32vh] z-0 w-[116vw] border-l border-t border-black/[0.08] bg-white shadow-[0_-18px_48px_rgba(0,0,0,0.28)]"
          />

          {/* Minimal Editorial Section Header */}
          <div className="relative z-10 mx-auto mb-8 w-full max-w-[1380px] px-6 sm:px-10 md:mb-10">
            <h2
              className="text-[clamp(2.5rem,4.8vw,4.25rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
              style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
            >
              Projects
            </h2>
          </div>

          {/* Horizontal Runway Track (native horizontal swipe on mobile, sticky GPU scroll-glide on desktop) */}
          <div className="relative z-10 w-full overflow-x-auto snap-x snap-mandatory md:overflow-visible md:snap-none">
            <div
              ref={trackRef}
              className="flex w-max items-start gap-6 px-6 will-change-transform sm:gap-8 sm:px-10 md:gap-9 md:pl-[max(2.5rem,calc((100vw-1380px)/2+2.5rem))] md:pr-[max(2.5rem,calc((100vw-1380px)/2+2.5rem))]"
            >
              {featuredWorks.map((project, idx) => (
                <a
                  key={project.name}
                  href={project.href}
                  target="_blank"
                  rel="noreferrer"
                  className="group block w-[84vw] max-w-[640px] shrink-0 snap-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215] sm:w-[70vw] md:w-[min(46vw,640px)]"
                >
                  {/* Crisp Gallery Framed Screenshot */}
                  <div className="relative aspect-[18/10] w-full overflow-hidden rounded-[4px] border border-black/10 bg-[#F5F4F0] shadow-[0_8px_28px_rgba(17,18,21,0.05)] transition-[border-color,box-shadow] duration-500 group-hover:border-black/25 group-hover:shadow-[0_18px_46px_rgba(17,18,21,0.11)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={project.image}
                      alt={project.name}
                      draggable={false}
                      loading={idx < 2 ? "eager" : "lazy"}
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                      style={{
                        objectPosition: project.objectPosition ?? "center",
                      }}
                    />
                  </div>

                  {/* Clean Title + 1-Line Description + Minimal External Arrow */}
                  <div className="mt-4 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3
                        className="text-[28px] leading-[1.06] tracking-[-0.02em] text-[#111215] transition-transform duration-300 group-hover:translate-x-0.5 sm:text-[33px]"
                        style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                      >
                        {project.name}
                      </h3>
                      <p
                        className="mt-1.5 line-clamp-2 text-[14px] leading-snug text-[#55575F]"
                        style={{ fontFamily: FONT_SANS }}
                      >
                        {project.line}
                      </p>
                    </div>

                    <span
                      aria-hidden="true"
                      className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black/15 text-[14px] text-[#111215] transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-[#111215] group-hover:bg-[#111215] group-hover:text-white"
                    >
                      ↗
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
   PART B: ArchiveProjectsList
   Minimal Gallery White List with Uncropped Original-Aspect Hover Image Preview
   ============================================================================ */

const PREVIEW_MAX_W = 440;
const PREVIEW_MAX_H = 300;

function ArchiveRowContent({ project }: { project: ProtoProject }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <h3
          className="text-[28px] leading-[1.06] tracking-[-0.02em] text-[#111215] transition-transform duration-300 group-hover:translate-x-1 sm:text-[36px]"
          style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
        >
          {project.name}
        </h3>
        <p
          className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[#55575F] sm:text-[14.5px]"
          style={{ fontFamily: FONT_SANS }}
        >
          {project.line}
        </p>
      </div>

      {project.href && (
        <span
          aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/15 text-[13px] text-[#111215] transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-[#111215] group-hover:bg-[#111215] group-hover:text-white"
        >
          ↗
        </span>
      )}
    </div>
  );
}

function ArchiveProjectsList() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const listRectRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const motionRef = useRef({
    curX: 0,
    curY: 0,
    targetX: 0,
    targetY: 0,
    visible: false,
    rafId: 0,
  });

  const [hoveredProject, setHoveredProject] = useState<ProtoProject | null>(
    null,
  );
  const [renderedProject, setRenderedProject] = useState<ProtoProject | null>(
    null,
  );

  // Pre-warm archive preview images once the section approaches the viewport
  useEffect(() => {
    const sec = sectionRef.current;
    if (!sec) return;
    let warmed = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!warmed && entries[0]?.isIntersecting) {
          warmed = true;
          for (const item of archiveWorks) {
            if (item.image) {
              const img = new window.Image();
              img.src = item.image;
            }
          }
          io.disconnect();
        }
      },
      { rootMargin: "300px 0px" },
    );
    io.observe(sec);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const m = motionRef.current;
    return () => {
      if (m.rafId) cancelAnimationFrame(m.rafId);
    };
  }, []);

  const ensureListRect = () => {
    const el = listRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const rect = { left: r.left, top: r.top, width: r.width, height: r.height };
    listRectRef.current = rect;
    return rect;
  };

  const getPreviewDims = () => {
    const el = previewRef.current;
    const w = el && el.offsetWidth > 40 ? el.offsetWidth : PREVIEW_MAX_W;
    const h = el && el.offsetHeight > 40 ? el.offsetHeight : 250;
    return { w, h };
  };

  const commitPreviewPos = (x: number, y: number) => {
    const previewEl = previewRef.current;
    if (previewEl) {
      previewEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  };

  const startLerpLoop = () => {
    const m = motionRef.current;
    if (m.rafId) return;

    const tick = () => {
      const dx = m.targetX - m.curX;
      const dy = m.targetY - m.curY;
      m.curX += dx * 0.22;
      m.curY += dy * 0.22;
      commitPreviewPos(m.curX, m.curY);

      if (Math.hypot(dx, dy) > 0.35 && m.visible) {
        m.rafId = requestAnimationFrame(tick);
      } else {
        m.curX = m.targetX;
        m.curY = m.targetY;
        commitPreviewPos(m.curX, m.curY);
        m.rafId = 0;
      }
    };

    m.rafId = requestAnimationFrame(tick);
  };

  const computeTargetFromPointer = (clientX: number, clientY: number) => {
    const rect = listRectRef.current ?? ensureListRect();
    if (!rect) return null;
    const { w: pw, h: ph } = getPreviewDims();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;

    // Position gracefully to the right so it never obscures the project title or copy
    const minX = Math.max(16, rect.width * 0.52);
    const maxX = Math.max(minX, rect.width - pw - 64);
    const desiredX = clamp(relX + 36, minX, maxX);

    const maxY = Math.max(12, rect.height - ph - 12);
    const desiredY = clamp(relY - ph * 0.5, 12, maxY);

    return { x: desiredX, y: desiredY };
  };

  const handleRowPointerEnter = (
    project: ProtoProject,
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (e.pointerType === "touch") return;
    ensureListRect();

    if (!project.image) {
      motionRef.current.visible = false;
      setHoveredProject(null);
      return;
    }

    const pos = computeTargetFromPointer(e.clientX, e.clientY);
    const m = motionRef.current;
    if (pos) {
      m.targetX = pos.x;
      m.targetY = pos.y;
      if (!m.visible) {
        m.curX = pos.x;
        m.curY = pos.y;
        commitPreviewPos(pos.x, pos.y);
      } else {
        startLerpLoop();
      }
    }
    m.visible = true;
    setRenderedProject(project);
    setHoveredProject(project);
  };

  const handleRowPointerMove = (
    hasImage: boolean,
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (e.pointerType === "touch" || !hasImage) return;
    const pos = computeTargetFromPointer(e.clientX, e.clientY);
    if (!pos) return;
    const m = motionRef.current;
    m.targetX = pos.x;
    m.targetY = pos.y;
    startLerpLoop();
  };

  const handleRowFocus = (
    project: ProtoProject,
    e: React.FocusEvent<HTMLElement>,
  ) => {
    if (!project.image) {
      motionRef.current.visible = false;
      setHoveredProject(null);
      return;
    }
    const rect = ensureListRect();
    if (!rect) return;
    const { w: pw, h: ph } = getPreviewDims();
    const rowRect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(16, rect.width - pw - 64);
    const maxY = Math.max(12, rect.height - ph - 12);
    const y = clamp(
      rowRect.top - rect.top + rowRect.height * 0.5 - ph * 0.5,
      12,
      maxY,
    );
    const m = motionRef.current;
    m.curX = x;
    m.curY = y;
    m.targetX = x;
    m.targetY = y;
    m.visible = true;
    commitPreviewPos(x, y);
    setRenderedProject(project);
    setHoveredProject(project);
  };

  const handleListLeave = () => {
    listRectRef.current = null;
    motionRef.current.visible = false;
    setHoveredProject(null);
  };

  const isPreviewVisible = hoveredProject !== null;

  return (
    <section
      ref={sectionRef}
      aria-label="Additional Projects Archive"
      className="relative w-full bg-white pb-20 pt-8 md:pb-28 md:pt-12"
    >
      <div className="mx-auto w-full max-w-[1380px] px-6 sm:px-10">
        {/* Minimal Hairline Index List + Floating Uncropped GPU Preview */}
        <div
          ref={listRef}
          onPointerLeave={handleListLeave}
          className="relative border-t border-black/10"
        >
          {archiveWorks.map((project) => {
            const hasImage = Boolean(project.image);
            const rowClasses =
              "group relative block w-full border-b border-black/10 px-2 py-7 transition-colors duration-250 hover:bg-[#F7F6F3] sm:px-4 sm:py-8";

            if (project.href) {
              return (
                <a
                  key={project.name}
                  href={project.href}
                  target="_blank"
                  rel="noreferrer"
                  onPointerEnter={(e) => handleRowPointerEnter(project, e)}
                  onPointerMove={(e) => handleRowPointerMove(hasImage, e)}
                  onFocus={(e) => handleRowFocus(project, e)}
                  onBlur={handleListLeave}
                  className={`${rowClasses} focus-visible:bg-[#F7F6F3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#111215]`}
                >
                  <ArchiveRowContent project={project} />
                </a>
              );
            }

            return (
              <div
                key={project.name}
                onPointerEnter={(e) => handleRowPointerEnter(project, e)}
                onPointerMove={(e) => handleRowPointerMove(hasImage, e)}
                className={rowClasses}
              >
                <ArchiveRowContent project={project} />
              </div>
            );
          })}

          {/* Floating GPU-Translated Original-Aspect Image Preview (Zero Crop, Zero Letterbox) */}
          <div
            ref={previewRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 z-30 hidden will-change-transform md:block"
          >
            <div
              className={`inline-block overflow-hidden rounded-[6px] border border-black/12 bg-white shadow-[0_24px_60px_rgba(17,18,21,0.18)] transition-[opacity,transform] duration-200 ease-out ${
                isPreviewVisible
                  ? "scale-100 opacity-100"
                  : "scale-[0.96] opacity-0"
              }`}
            >
              {renderedProject?.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={renderedProject.image}
                  src={renderedProject.image}
                  alt=""
                  draggable={false}
                  decoding="async"
                  className="block h-auto w-auto rounded-[5px]"
                  style={{
                    maxWidth: `${PREVIEW_MAX_W}px`,
                    maxHeight: `${PREVIEW_MAX_H}px`,
                  }}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
   PART C: HonorsPhysicsVault
   Interactive 2D Rigid-Body Colliding Gallery-White Porcelain Plaques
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

  const wakeVaultRef = useRef<() => void>(() => {});

  useEffect(() => {
    const vault = vaultRef.current;
    if (!vault) return;

    let rafId = 0;
    let prevTime = performance.now();
    let inView = false;

    const commitTransforms = () => {
      const sim = simRef.current;
      const bodies = sim.bodies;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const el = plaqueRefs.current[i];
        if (el) {
          const lift = i === sim.dragIdx ? 1.03 : 1.0;
          el.style.transform = `translate3d(${b.x.toFixed(2)}px, ${b.y.toFixed(
            2,
          )}px, 0) rotate(${b.angle.toFixed(2)}deg) scale(${lift})`;
        }
        const sheenEl = sheenRefs.current[i];
        if (sheenEl) {
          const speed = Math.hypot(b.vx, b.vy);
          const intensity = Math.min(
            1,
            0.22 + speed * 0.08 + (i === sim.dragIdx ? 0.45 : 0),
          );
          sheenEl.style.opacity = intensity.toFixed(3);
        }
      }
    };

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
      commitTransforms();
    };

    const step = (now: number) => {
      if (!inView) {
        rafId = 0;
        return;
      }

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

        const dxHome = b.homeX - b.x;
        const dyHome = b.homeY - b.y;
        b.vx += dxHome * 0.015 * dt60;
        b.vy += dyHome * 0.015 * dt60;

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
            const torque =
              (nx * (sim.cursorY - cy) - ny * (sim.cursorX - cx)) * 0.0014;
            b.omega += torque * strength;
          }
        }

        b.omega += -b.angle * 0.032 * dt60;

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

      // 3. Vault wall collisions + sleep detection
      let maxActivity = 0;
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

        maxActivity = Math.max(
          maxActivity,
          Math.hypot(b.vx, b.vy),
          Math.hypot(b.homeX - b.x, b.homeY - b.y) * 0.15,
          Math.abs(b.omega),
          Math.abs(b.angle) * 0.25,
        );
      }

      commitTransforms();

      if (sim.cursorActive || sim.dragIdx !== -1 || maxActivity > 0.04) {
        rafId = requestAnimationFrame(step);
      } else {
        rafId = 0;
      }
    };

    const wake = () => {
      if (!rafId && inView) {
        prevTime = performance.now();
        rafId = requestAnimationFrame(step);
      }
    };
    wakeVaultRef.current = wake;

    layoutBodies(false);
    const ro = new ResizeObserver(() => {
      layoutBodies(true);
      wake();
    });
    ro.observe(vault);

    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) wake();
        else if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { rootMargin: "0px" },
    );
    io.observe(vault);

    return () => {
      wakeVaultRef.current = () => {};
      if (rafId) cancelAnimationFrame(rafId);
      io.disconnect();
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
    wakeVaultRef.current();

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
    wakeVaultRef.current();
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
        b.vx = Math.max(-22, Math.min(22, sim.throwVx * 1.15));
        b.vy = Math.max(-22, Math.min(22, sim.throwVy * 1.15));
        b.omega = (b.vx - b.vy) * 0.14;
      }
      sim.dragIdx = -1;
      wakeVaultRef.current();
    }
  };

  return (
    <section
      aria-label="Recognition — Interactive Physics Vault"
      className="relative w-full border-t border-black/10 bg-white py-20 md:py-28"
    >
      <div className="mx-auto w-full max-w-[1380px] px-6 sm:px-10">
        {/* Header */}
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              className="text-[clamp(2.4rem,4.6vw,4rem)] leading-[0.96] tracking-[-0.025em] text-[#111215]"
              style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
            >
              Recognition
            </h2>
          </div>
          <span
            className="text-[11px] tracking-[0.2em] text-[#666870] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            PUSH · GRAB · TOSS
          </span>
        </div>

        {/* Interactive Hairline Gallery Vault (h-[280px]) */}
        <div
          ref={vaultRef}
          onPointerMove={onVaultPointerMove}
          onPointerLeave={onVaultPointerLeave}
          onPointerUp={onVaultPointerUp}
          onPointerCancel={onVaultPointerUp}
          className="relative h-[280px] w-full overflow-hidden rounded-[6px] border border-black/12 bg-[#F8F7F4] select-none touch-none"
        >
          {/* Whisper-subtle gallery crosshairs & overhead alabaster lighting */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(65% 90% at 50% 0%, rgba(255,255,255,0.92) 0%, rgba(248,247,244,0) 74%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/[0.04]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-black/[0.04]"
          />

          {/* 4 Tactile Sculpted Gallery-Porcelain Plaques */}
          {protoAwards.map((award, idx) => (
            <div
              key={award.title}
              ref={(el) => {
                plaqueRefs.current[idx] = el;
              }}
              onPointerDown={(e) => onPlaquePointerDown(idx, e)}
              className="absolute left-0 top-0 flex cursor-grab flex-col justify-between overflow-hidden rounded-[4px] border border-black/15 bg-white p-4 text-[#111215] shadow-[0_12px_30px_rgba(0,0,0,0.08)] active:cursor-grabbing sm:p-5"
              style={{
                willChange: "transform",
              }}
            >
              {/* Crisp gallery top hairline accent */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-black/15 to-transparent"
              />
              {/* Velocity-reactive alabaster sheen (opacity-only compositor layer) */}
              <div
                ref={(el) => {
                  sheenRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(118deg, transparent 15%, rgba(17,18,21,0.05) 48%, transparent 82%)",
                  opacity: 0.22,
                  willChange: "opacity",
                }}
              />

              <div className="relative z-10 flex items-center justify-between gap-2">
                <span
                  className="text-[10px] tracking-[0.2em] text-[#666870] uppercase tabular-nums"
                  style={{ fontFamily: FONT_MONO }}
                >
                  {award.year}
                </span>
                <span className="h-1.5 w-1.5 bg-[#111215]/75" />
              </div>

              <div className="relative z-10">
                <h3
                  className="text-[20px] leading-[1.08] tracking-[-0.015em] text-[#111215] sm:text-[23px]"
                  style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                >
                  {award.title}
                </h3>
                <p
                  className="mt-1.5 text-[11.5px] tracking-[0.04em] text-[#55575F]"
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
   MAIN COMPONENT EXPORT: StudioSections
   ============================================================================ */

export default function StudioSections() {
  return (
    <div className="pointer-events-none relative z-10 w-full bg-transparent text-[#111215] selection:bg-[#111215] selection:text-white">
      {/* A. Featured Projects — +15deg Slanted White Paper Tilt into Horizontal Sideways Runway */}
      <FeaturedHorizontalRunway />
      {/* B & C. Remaining Projects Archive + Recognition Physics Vault on Solid Gallery White */}
      <div className="pointer-events-auto relative z-10 bg-white">
        <ArchiveProjectsList />
        <HonorsPhysicsVault />
      </div>
    </div>
  );
}
