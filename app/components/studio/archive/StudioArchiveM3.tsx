"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { archiveWorks, type ProtoProject } from "../studioData";
import { loopProbe } from "../core/perfProbe";
import { trackImageLoad } from "../core/pendingImages";
import { layerEnabled } from "../core/testHooks";
import { isFrozen } from "../core/testHooksCore";

const springProbeKey = { id: "archive-preview:spring", layer: "archive-preview" };

const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const PREVIEW_MAX_W = 400;
const PREVIEW_MAX_H = 280;
/** 5px gallery mat padding + 1px hairline border on each side */
const FRAME_PAD = 12;
const VIEWPORT_PAD = 24;
const CURSOR_GAP_X = 24;
const CURSOR_GAP_Y = 38;
const FLIP_HYSTERESIS = 40;

/** Near-critically damped spring (zeta ≈ 0.965) for silk-smooth follow without jitter */
const SPRING_STIFFNESS = 310;
const SPRING_DAMPING = 34;
const MAX_TILT_DEG = 2.2;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Route local `/projects/...` preview assets through Next.js Image Optimization
 * (`w=828`, `q=75` — both explicitly configured in `next.config.ts`) so heavy raw
 * PNGs like `utmap.png` (3.51 MB) serve as ~40 KB WebP while preserving external URLs.
 */
function getOptimizedPreviewSrc(src: string): string {
  if (src.startsWith("/") && !src.startsWith("//") && !src.startsWith("/_next/")) {
    return `/_next/image?url=${encodeURIComponent(src)}&w=828&q=75`;
  }
  return src;
}

function computeFittedCardDims(
  naturalW: number,
  naturalH: number,
): { w: number; h: number } {
  if (naturalW <= 0 || naturalH <= 0) {
    return { w: PREVIEW_MAX_W + FRAME_PAD, h: PREVIEW_MAX_H + FRAME_PAD };
  }
  const scale = Math.min(
    1,
    PREVIEW_MAX_W / naturalW,
    PREVIEW_MAX_H / naturalH,
  );
  return {
    w: Math.round(naturalW * scale) + FRAME_PAD,
    h: Math.round(naturalH * scale) + FRAME_PAD,
  };
}

interface DirectoryCellContentProps {
  project: ProtoProject;
  isActive: boolean;
}

function DirectoryCellContent({
  project,
  isActive,
}: DirectoryCellContentProps) {
  return (
    <>
      {/* Subtle translucent warm-ivory wash letting the linked kōzo washi backdrop breathe */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 bg-white/55 transition-opacity duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isActive
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
        }`}
      />

      {/* Crisp left-to-right 1px obsidian ink rule sweep along bottom edge */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 -bottom-px z-10 h-px origin-left bg-[#111215] transition-transform duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isActive
            ? "scale-x-100"
            : "scale-x-0 group-hover:scale-x-100 group-focus-visible:scale-x-100"
        }`}
      />

      <div className="relative z-[1]">
        <div className="flex items-baseline justify-between gap-4">
          <h3
            className={`min-w-0 truncate text-[22px] leading-[1.12] tracking-[-0.015em] text-[#111215] transition-transform duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:text-[25px] ${
              isActive
                ? "translate-x-[3px]"
                : "group-hover:translate-x-[3px] group-focus-visible:translate-x-[3px]"
            }`}
            style={{
              fontFamily: FONT_SERIF,
              fontWeight: 500,
              fontStyle: "normal",
            }}
          >
            {project.name}
          </h3>

          {project.href && (
            <span
              aria-hidden="true"
              className={`shrink-0 text-[15px] leading-none transition-[color,transform] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isActive
                  ? "-translate-y-[1.5px] translate-x-[1.5px] text-[#111215]"
                  : "text-[#111215]/38 group-hover:-translate-y-[1.5px] group-hover:translate-x-[1.5px] group-hover:text-[#111215] group-focus-visible:-translate-y-[1.5px] group-focus-visible:translate-x-[1.5px] group-focus-visible:text-[#111215]"
              }`}
            >
              ↗
            </span>
          )}
        </div>

        <p
          className={`mt-1.5 line-clamp-2 text-[13.5px] leading-[1.45] transition-colors duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] md:line-clamp-none md:truncate ${
            isActive
              ? "text-[#2D2F36]"
              : "text-[#55575F] group-hover:text-[#2D2F36] group-focus-visible:text-[#2D2F36]"
          }`}
          style={{ fontFamily: FONT_SANS }}
        >
          {project.line}
        </p>
      </div>
    </>
  );
}

export default function StudioArchiveM3() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const previewWrapperRef = useRef<HTMLDivElement | null>(null);
  const previewFrameRef = useRef<HTMLDivElement | null>(null);
  const naturalDimsRef = useRef<Map<string, { w: number; h: number }>>(
    new Map(),
  );
  const activeImageRef = useRef<string | null>(null);
  const pointerRef = useRef({ x: 0, y: 0, active: false });
  const interactionModeRef = useRef<"pointer" | "focus" | null>(null);
  const gridBoundsRef = useRef({
    left: 0,
    right: 0,
    topDoc: 0,
    bottomDoc: 0,
    vh: 900,
    valid: false,
  });
  const sideRef = useRef<{ x: "right" | "left"; y: "below" | "above" }>({
    x: "right",
    y: "below",
  });
  const reducedMotionRef = useRef(false);
  const lastTouchTsRef = useRef(0);

  const springRef = useRef({
    curX: 0,
    curY: 0,
    vx: 0,
    vy: 0,
    targetX: 0,
    targetY: 0,
    angle: 0,
    visible: false,
    rafId: 0,
    lastTime: 0,
  });

  const [activeName, setActiveName] = useState<string | null>(null);
  const [previewProject, setPreviewProject] = useState<ProtoProject | null>(
    null,
  );
  const [renderedProject, setRenderedProject] = useState<ProtoProject | null>(
    null,
  );

  const stopSpringLoop = useCallback(() => {
    const s = springRef.current;
    if (s.rafId) {
      cancelAnimationFrame(s.rafId);
      s.rafId = 0;
    }
    loopProbe(springProbeKey).setActive(false);
    s.vx = 0;
    s.vy = 0;
    s.lastTime = 0;
  }, []);

  const measureGridBounds = useCallback(() => {
    const gridEl = gridRef.current;
    if (!gridEl) return;
    const rect = gridEl.getBoundingClientRect();
    const scrollY = window.scrollY;
    gridBoundsRef.current = {
      left: rect.left,
      right: rect.right,
      topDoc: rect.top + scrollY,
      bottomDoc: rect.bottom + scrollY,
      vh: Math.max(window.innerHeight || 900, 1),
      valid: true,
    };
  }, []);

  const handleDirectoryLeave = useCallback(() => {
    setActiveName(null);
    activeImageRef.current = null;
    pointerRef.current.active = false;
    interactionModeRef.current = null;
    springRef.current.visible = false;
    stopSpringLoop();
    setPreviewProject(null);
  }, [stopSpringLoop]);

  // Pre-warm archive images as the section approaches the viewport and cache exact natural dims
  useEffect(() => {
    const sectionEl = sectionRef.current;
    const dimsMap = naturalDimsRef.current;
    const preloaded: HTMLImageElement[] = [];
    let warmed = false;

    const warmImages = () => {
      if (warmed) return;
      warmed = true;
      // `?without=archive-preview` (P0-05): no image warm-up.
      if (!layerEnabled("archive-preview")) return;
      for (const item of archiveWorks) {
        if (!item.image || dimsMap.has(item.image)) continue;
        const rawSrc = item.image;
        const optimizedSrc = getOptimizedPreviewSrc(rawSrc);
        const img = new window.Image();
        let triedFallback = false;
        img.onload = () => {
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            dimsMap.set(rawSrc, { w: img.naturalWidth, h: img.naturalHeight });
          }
        };
        img.onerror = () => {
          if (!triedFallback && optimizedSrc !== rawSrc) {
            triedFallback = true;
            img.src = rawSrc;
          }
        };
        img.src = optimizedSrc;
        trackImageLoad(img);
        if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
          dimsMap.set(rawSrc, { w: img.naturalWidth, h: img.naturalHeight });
        }
        preloaded.push(img);
      }
    };

    let io: IntersectionObserver | null = null;
    if (sectionEl && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            warmImages();
            io?.disconnect();
          }
        },
        { rootMargin: "1200px 0px" },
      );
      io.observe(sectionEl);
    } else {
      warmImages();
    }

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mq.matches;
    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener("change", onMotionChange);

    const onScroll = () => {
      const mode = interactionModeRef.current;
      if (mode === null) return;
      const bounds = gridBoundsRef.current;
      if (!bounds.valid) return;
      const scrollY = window.scrollY;
      const top = bounds.topDoc - scrollY;
      const bottom = bounds.bottomDoc - scrollY;
      if (mode === "pointer") {
        const { x, y } = pointerRef.current;
        if (
          x < bounds.left ||
          x > bounds.right ||
          y < top ||
          y > bottom
        ) {
          handleDirectoryLeave();
        }
      } else if (bottom < 0 || top > bounds.vh) {
        handleDirectoryLeave();
      }
    };

    const onResize = () => {
      gridBoundsRef.current.valid = false;
      if (interactionModeRef.current !== null) {
        measureGridBounds();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopSpringLoop();
      }
    };

    let ro: ResizeObserver | null = null;
    const gridEl = gridRef.current;
    if (gridEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        gridBoundsRef.current.valid = false;
        if (interactionModeRef.current !== null) {
          measureGridBounds();
        }
      });
      ro.observe(gridEl);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      io?.disconnect();
      ro?.disconnect();
      mq.removeEventListener("change", onMotionChange);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stopSpringLoop();
      for (const img of preloaded) {
        img.onload = null;
        img.onerror = null;
      }
    };
  }, [handleDirectoryLeave, measureGridBounds, stopSpringLoop]);

  const commitTransform = (x: number, y: number, angleDeg: number) => {
    const el = previewWrapperRef.current;
    if (!el) return;
    if (Math.abs(angleDeg) < 0.02) {
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    } else {
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${angleDeg.toFixed(2)}deg)`;
    }
  };

  const getCardDims = (imageSrc: string): { w: number; h: number } => {
    const cached = naturalDimsRef.current.get(imageSrc);
    if (cached) {
      return computeFittedCardDims(cached.w, cached.h);
    }
    const frameEl = previewFrameRef.current;
    if (frameEl && frameEl.offsetWidth > 40 && frameEl.offsetHeight > 40) {
      return { w: frameEl.offsetWidth, h: frameEl.offsetHeight };
    }
    return { w: PREVIEW_MAX_W + FRAME_PAD, h: PREVIEW_MAX_H + FRAME_PAD };
  };

  const resolveViewportClampedPos = (
    clientX: number,
    clientY: number,
    imageSrc: string,
    isFreshEntry: boolean,
  ): { x: number; y: number } => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { w: cardW, h: cardH } = getCardDims(imageSrc);

    const maxAllowedX = Math.max(VIEWPORT_PAD, vw - cardW - VIEWPORT_PAD);
    const maxAllowedY = Math.max(VIEWPORT_PAD, vh - cardH - VIEWPORT_PAD);

    const rightX = clientX + CURSOR_GAP_X;
    const leftX = clientX - CURSOR_GAP_X - cardW;
    const fitsRight = rightX + cardW <= vw - VIEWPORT_PAD;
    const fitsLeft = leftX >= VIEWPORT_PAD;

    if (isFreshEntry) {
      sideRef.current.x = fitsRight ? "right" : fitsLeft ? "left" : "right";
    } else if (sideRef.current.x === "right") {
      if (!fitsRight && fitsLeft) {
        sideRef.current.x = "left";
      }
    } else {
      const fitsRightComfortably =
        rightX + cardW <= vw - VIEWPORT_PAD - FLIP_HYSTERESIS;
      if (fitsRightComfortably) {
        sideRef.current.x = "right";
      }
    }

    let rawX: number;
    if (sideRef.current.x === "right" && fitsRight) {
      rawX = rightX;
    } else if (sideRef.current.x === "left" && fitsLeft) {
      rawX = leftX;
    } else {
      rawX = clientX - cardW * 0.5;
    }

    const belowY = clientY + CURSOR_GAP_Y;
    const aboveY = clientY - CURSOR_GAP_Y - cardH;
    const fitsBelow = belowY + cardH <= vh - VIEWPORT_PAD;
    const fitsAbove = aboveY >= VIEWPORT_PAD;

    if (isFreshEntry) {
      sideRef.current.y = fitsBelow ? "below" : fitsAbove ? "above" : "below";
    } else if (sideRef.current.y === "below") {
      if (!fitsBelow && fitsAbove) {
        sideRef.current.y = "above";
      }
    } else {
      const fitsBelowComfortably =
        belowY + cardH <= vh - VIEWPORT_PAD - FLIP_HYSTERESIS;
      if (fitsBelowComfortably) {
        sideRef.current.y = "below";
      }
    }

    let rawY: number;
    if (sideRef.current.y === "below" && fitsBelow) {
      rawY = belowY;
    } else if (sideRef.current.y === "above" && fitsAbove) {
      rawY = aboveY;
    } else {
      rawY = clientY - cardH * 0.5;
    }

    return {
      x: clamp(rawX, VIEWPORT_PAD, maxAllowedX),
      y: clamp(rawY, VIEWPORT_PAD, maxAllowedY),
    };
  };

  const startSpringLoop = () => {
    const s = springRef.current;
    if (s.rafId) return;

    s.lastTime = 0;
    const probe = loopProbe(springProbeKey);

    const tick = (now: number) => {
      const t0 = probe.begin();
      if (!s.visible || document.hidden) {
        s.vx = 0;
        s.vy = 0;
        s.lastTime = 0;
        s.rafId = 0;
        probe.setActive(false);
        probe.end(t0, false);
        return;
      }

      const prevTime = s.lastTime > 0 ? s.lastTime : now - 16.667;
      const dt = Math.min(Math.max((now - prevTime) / 1000, 0.001), 0.04);
      s.lastTime = now;

      // `?freeze` (P0-05): the spring snaps like the reduced-motion branch (kinematics only).
      if (reducedMotionRef.current || isFrozen()) {
        s.curX = s.targetX;
        s.curY = s.targetY;
        s.vx = 0;
        s.vy = 0;
        s.angle = 0;
        s.lastTime = 0;
        commitTransform(s.curX, s.curY, 0);
        s.rafId = 0;
        probe.setActive(false);
        probe.end(t0, true);
        return;
      }

      const dx = s.targetX - s.curX;
      const dy = s.targetY - s.curY;
      const ax = dx * SPRING_STIFFNESS - s.vx * SPRING_DAMPING;
      const ay = dy * SPRING_STIFFNESS - s.vy * SPRING_DAMPING;

      s.vx += ax * dt;
      s.vy += ay * dt;
      s.curX += s.vx * dt;
      s.curY += s.vy * dt;

      const targetAngle = clamp(s.vx * 0.0018, -MAX_TILT_DEG, MAX_TILT_DEG);
      s.angle += (targetAngle - s.angle) * Math.min(1, dt * 16);

      commitTransform(s.curX, s.curY, s.angle);

      const settled =
        Math.abs(dx) < 0.15 &&
        Math.abs(dy) < 0.15 &&
        Math.abs(s.vx) < 0.5 &&
        Math.abs(s.vy) < 0.5 &&
        Math.abs(s.angle) < 0.03;

      if (!settled) {
        s.rafId = requestAnimationFrame(tick);
      } else {
        s.curX = s.targetX;
        s.curY = s.targetY;
        s.vx = 0;
        s.vy = 0;
        s.angle = 0;
        s.lastTime = 0;
        commitTransform(s.curX, s.curY, 0);
        s.rafId = 0;
        probe.setActive(false);
      }
      probe.end(t0, true);
    };

    s.rafId = requestAnimationFrame(tick);
    probe.setActive(true);
  };

  const handleCellPointerEnter = (
    project: ProtoProject,
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (e.pointerType === "touch") return;
    if (!layerEnabled("archive-preview")) return;
    if (interactionModeRef.current !== "pointer" || !gridBoundsRef.current.valid) {
      measureGridBounds();
    }
    setActiveName(project.name);
    interactionModeRef.current = "pointer";

    if (!project.image) {
      activeImageRef.current = null;
      pointerRef.current = { x: e.clientX, y: e.clientY, active: false };
      springRef.current.visible = false;
      stopSpringLoop();
      setPreviewProject(null);
      return;
    }

    pointerRef.current = { x: e.clientX, y: e.clientY, active: true };
    activeImageRef.current = project.image;

    const s = springRef.current;
    const isFresh = !s.visible;
    const pos = resolveViewportClampedPos(
      e.clientX,
      e.clientY,
      project.image,
      isFresh,
    );

    s.targetX = pos.x;
    s.targetY = pos.y;

    if (isFresh || reducedMotionRef.current || isFrozen()) {
      s.curX = pos.x;
      s.curY = pos.y;
      s.vx = 0;
      s.vy = 0;
      s.angle = 0;
      commitTransform(pos.x, pos.y, 0);
    } else {
      startSpringLoop();
    }

    s.visible = true;
    setRenderedProject(project);
    setPreviewProject(project);
  };

  const handleCellPointerMove = (
    project: ProtoProject,
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (e.pointerType === "touch") return;
    if (!layerEnabled("archive-preview")) return;
    pointerRef.current = {
      x: e.clientX,
      y: e.clientY,
      active: Boolean(project.image),
    };
    if (!project.image) return;

    const pos = resolveViewportClampedPos(
      e.clientX,
      e.clientY,
      project.image,
      false,
    );
    const s = springRef.current;
    s.targetX = pos.x;
    s.targetY = pos.y;
    s.visible = true;
    startSpringLoop();
  };

  const handleCellFocus = (
    project: ProtoProject,
    e: React.FocusEvent<HTMLElement>,
  ) => {
    // Do not pop a hover preview card from touch taps on tablets/mobile
    if (
      e.timeStamp - lastTouchTsRef.current < 800 ||
      !window.matchMedia("(any-pointer: fine)").matches
    ) {
      return;
    }
    if (!gridBoundsRef.current.valid) {
      measureGridBounds();
    }
    setActiveName(project.name);
    interactionModeRef.current = "focus";

    if (!project.image) {
      activeImageRef.current = null;
      springRef.current.visible = false;
      stopSpringLoop();
      setPreviewProject(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const anchorX = rect.left + rect.width * 0.5;
    const anchorY = rect.top + rect.height * 0.5;
    pointerRef.current = { x: anchorX, y: anchorY, active: true };
    activeImageRef.current = project.image;

    const pos = resolveViewportClampedPos(
      anchorX,
      anchorY,
      project.image,
      true,
    );
    const s = springRef.current;
    s.curX = pos.x;
    s.curY = pos.y;
    s.targetX = pos.x;
    s.targetY = pos.y;
    s.vx = 0;
    s.vy = 0;
    s.angle = 0;
    s.visible = true;
    commitTransform(pos.x, pos.y, 0);

    setRenderedProject(project);
    setPreviewProject(project);
  };

  const handlePreviewImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const src = renderedProject?.image;
    if (!src || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;

    naturalDimsRef.current.set(src, {
      w: img.naturalWidth,
      h: img.naturalHeight,
    });

    if (
      pointerRef.current.active &&
      activeImageRef.current === src &&
      springRef.current.visible
    ) {
      const pos = resolveViewportClampedPos(
        pointerRef.current.x,
        pointerRef.current.y,
        src,
        true,
      );
      const s = springRef.current;
      s.targetX = pos.x;
      s.targetY = pos.y;
      startSpringLoop();
    }
  };

  const isPreviewVisible = previewProject !== null;

  return (
    <section
      ref={sectionRef}
      aria-label="More Projects Directory"
      className="pointer-events-auto relative w-full bg-transparent text-[#111215]"
    >
      <div className="mx-auto max-w-[1260px] bg-transparent px-6 pt-3 pb-8 md:px-14 md:pt-8 md:pb-10">
        <div
          ref={gridRef}
          onPointerLeave={handleDirectoryLeave}
          className="grid grid-cols-1 gap-x-14 md:grid-cols-2"
        >
          {archiveWorks.map((project, index) => {
            const isActive = activeName === project.name;
            const isDimmed = activeName !== null && !isActive;
            const topRuleClass =
              index === 0
                ? "border-t border-black/10"
                : index === 1
                  ? "md:border-t md:border-black/10"
                  : "";
            const cellClasses = `group relative block w-full border-b border-black/10 px-2 py-4 sm:py-5 transition-opacity duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${topRuleClass} ${
              isDimmed ? "opacity-55" : "opacity-100"
            }`;

            if (project.href) {
              return (
                <a
                  key={project.name}
                  href={project.href}
                  target="_blank"
                  rel="noreferrer"
                  data-directory-item={project.name}
                  onPointerEnter={(e) => handleCellPointerEnter(project, e)}
                  onPointerMove={(e) => handleCellPointerMove(project, e)}
                  onPointerDown={(e) => {
                    if (e.pointerType === "touch") {
                      lastTouchTsRef.current = e.timeStamp;
                    }
                  }}
                  onFocus={(e) => handleCellFocus(project, e)}
                  onBlur={handleDirectoryLeave}
                  className={`${cellClasses} focus-visible:outline-none`}
                >
                  <DirectoryCellContent project={project} isActive={isActive} />
                </a>
              );
            }

            return (
              <div
                key={project.name}
                data-directory-item={project.name}
                onPointerEnter={(e) => handleCellPointerEnter(project, e)}
                onPointerMove={(e) => handleCellPointerMove(project, e)}
                className={cellClasses}
              >
                <DirectoryCellContent project={project} isActive={isActive} />
              </div>
            );
          })}
        </div>
      </div>

      {/* Floating 100% Uncropped Original-Aspect Preview (Smart Viewport-Clamped) */}
      <div
        ref={previewWrapperRef}
        aria-hidden="true"
        data-floating-preview="true"
        className={`pointer-events-none fixed left-0 top-0 z-40 hidden md:block ${
          isPreviewVisible ? "will-change-transform" : ""
        }`}
      >
        <div
          ref={previewFrameRef}
          data-perf-null="archive-preview"
          className={`inline-block rounded-[6px] border border-black/[0.09] bg-white p-[5px] shadow-[0_22px_54px_rgba(17,18,21,0.14),0_4px_14px_rgba(17,18,21,0.06)] transition-[opacity,transform] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isPreviewVisible
              ? "scale-100 opacity-100"
              : "scale-[0.95] opacity-0"
          }`}
        >
          {renderedProject?.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={renderedProject.image}
              src={getOptimizedPreviewSrc(renderedProject.image)}
              alt=""
              draggable={false}
              decoding="async"
              onLoad={handlePreviewImageLoad}
              onError={(e) => {
                const img = e.currentTarget;
                const fallback = renderedProject.image;
                if (fallback && img.dataset.fallbackApplied !== "1") {
                  img.dataset.fallbackApplied = "1";
                  img.src = fallback;
                }
              }}
              className="block h-auto w-auto max-h-[280px] max-w-[400px] rounded-[3px] ring-1 ring-black/[0.05]"
            />
          )}
        </div>
      </div>
    </section>
  );
}
