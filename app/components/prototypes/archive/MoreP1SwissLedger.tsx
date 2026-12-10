"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  archiveWorks,
  type ProtoProject,
} from "../../studio/studioData";

const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const PREVIEW_MAX_W = 420;
const PREVIEW_MAX_H = 290;
const VIEWPORT_MARGIN = 24;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function fitWithinBounds(
  naturalW: number,
  naturalH: number,
  maxW: number,
  maxH: number,
): { w: number; h: number } {
  if (naturalW <= 0 || naturalH <= 0) {
    return { w: maxW, h: Math.round(maxH * 0.78) };
  }
  const scale = Math.min(1, maxW / naturalW, maxH / naturalH);
  return {
    w: naturalW * scale,
    h: naturalH * scale,
  };
}

interface RowContentProps {
  project: ProtoProject;
  isActive: boolean;
}

function LedgerRowContent({ project, isActive }: RowContentProps) {
  const hasHref = Boolean(project.href);

  return (
    <div className="flex h-full w-full items-center justify-between gap-6">
      <span
        className={`shrink-0 whitespace-nowrap text-[22px] leading-none tracking-[-0.015em] text-[#111215] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:text-[26px] ${
          isActive ? "translate-x-[8px]" : "translate-x-0"
        }`}
        style={{
          fontFamily: FONT_SERIF,
          fontWeight: 500,
          fontStyle: "normal",
        }}
      >
        {project.name}
      </span>

      <div className="flex min-w-0 items-center justify-end gap-3.5">
        <span
          className={`hidden truncate text-right text-[13.5px] leading-none tracking-[-0.005em] transition-colors duration-300 sm:block ${
            hasHref ? "" : "sm:pr-[30px]"
          } ${isActive ? "text-black/68" : "text-black/48"}`}
          style={{ fontFamily: FONT_SANS }}
        >
          {project.line}
        </span>

        {hasHref && (
          <span
            aria-hidden="true"
            className={`inline-flex w-4 shrink-0 items-center justify-end text-[13px] leading-none transition-[color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isActive
                ? "translate-x-[2px] -translate-y-[2px] text-[#111215]"
                : "translate-x-0 translate-y-0 text-black/42"
            }`}
          >
            ↗
          </span>
        )}
      </div>
    </div>
  );
}

export default function MoreP1SwissLedger() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const imageDimsRef = useRef<Map<string, { w: number; h: number }>>(new Map());
  const reducedMotionRef = useRef(false);

  const motionRef = useRef({
    curX: 0,
    curY: 0,
    targetX: 0,
    targetY: 0,
    tilt: 0,
    visible: false,
    rafId: 0,
    lastTime: 0,
  });

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [renderedProject, setRenderedProject] = useState<ProtoProject | null>(
    null,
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

  // Pre-warm archive preview images and record natural fitted dimensions for viewport clamping
  useEffect(() => {
    const sec = sectionRef.current;
    if (!sec) return;
    let warmed = false;

    const warmAll = () => {
      if (warmed) return;
      warmed = true;
      for (const item of archiveWorks) {
        if (!item.image) continue;
        const src = item.image;
        const img = new window.Image();
        const recordDims = () => {
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            imageDimsRef.current.set(
              src,
              fitWithinBounds(
                img.naturalWidth,
                img.naturalHeight,
                PREVIEW_MAX_W,
                PREVIEW_MAX_H,
              ),
            );
          }
        };
        img.onload = recordDims;
        img.src = src;
        if (img.complete) {
          recordDims();
        } else if (typeof img.decode === "function") {
          img.decode().then(recordDims).catch(() => {});
        }
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          warmAll();
          io.disconnect();
        }
      },
      { rootMargin: "320px 0px" },
    );
    io.observe(sec);

    return () => io.disconnect();
  }, []);

  // Ensure rAF stops cleanly on unmount
  useEffect(() => {
    const m = motionRef.current;
    return () => {
      if (m.rafId) {
        cancelAnimationFrame(m.rafId);
        m.rafId = 0;
      }
    };
  }, []);

  // Dismiss hover preview cleanly if page scrolls while hovered
  useEffect(() => {
    if (activeIndex === null) return;
    const handleScroll = () => {
      const m = motionRef.current;
      m.visible = false;
      if (m.rafId) {
        cancelAnimationFrame(m.rafId);
        m.rafId = 0;
        m.lastTime = 0;
      }
      setActiveIndex(null);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [activeIndex]);

  const stopMotionLoop = () => {
    const m = motionRef.current;
    if (m.rafId) {
      cancelAnimationFrame(m.rafId);
      m.rafId = 0;
    }
    m.lastTime = 0;
  };

  const commitPreviewTransform = (x: number, y: number, tiltDeg: number) => {
    const el = previewRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(
      2,
    )}px, 0) rotate(${tiltDeg.toFixed(2)}deg)`;
  };

  const getPreviewBounds = (imageSrc?: string) => {
    if (imageSrc) {
      const cached = imageDimsRef.current.get(imageSrc);
      if (cached) {
        return { w: cached.w + 2, h: cached.h + 2 };
      }
    }
    const el = previewRef.current;
    if (el && el.offsetWidth > 40 && el.offsetHeight > 40) {
      return { w: el.offsetWidth, h: el.offsetHeight };
    }
    return { w: PREVIEW_MAX_W, h: Math.round(PREVIEW_MAX_H * 0.78) };
  };

  const computeViewportTarget = (
    clientX: number,
    clientY: number,
    imageSrc?: string,
  ) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { w: pw, h: ph } = getPreviewBounds(imageSrc);
    const listRect = listRef.current?.getBoundingClientRect();

    const maxX = Math.max(VIEWPORT_MARGIN, vw - pw - VIEWPORT_MARGIN);
    const titleClearX = listRect ? listRect.left + 172 : VIEWPORT_MARGIN;
    const minX = Math.min(titleClearX, maxX);
    const targetX = clamp(clientX + 36, minX, maxX);

    const maxY = Math.max(VIEWPORT_MARGIN, vh - ph - VIEWPORT_MARGIN);
    const targetY = clamp(clientY - ph * 0.48, VIEWPORT_MARGIN, maxY);

    return { x: targetX, y: targetY };
  };

  const startMotionLoop = () => {
    const m = motionRef.current;
    if (reducedMotionRef.current) {
      m.curX = m.targetX;
      m.curY = m.targetY;
      m.tilt = 0;
      commitPreviewTransform(m.curX, m.curY, 0);
      return;
    }
    if (m.rafId) return;

    const tick = (now: number) => {
      if (!m.visible) {
        m.rafId = 0;
        m.lastTime = 0;
        return;
      }

      const dtMs = m.lastTime ? now - m.lastTime : 16.6667;
      m.lastTime = now;
      const dt60 = clamp(dtMs / 16.6667, 0.25, 2.5);

      const posAlpha = 1 - Math.pow(1 - 0.19, dt60);
      const dx = m.targetX - m.curX;
      const dy = m.targetY - m.curY;
      const stepX = dx * posAlpha;
      const stepY = dy * posAlpha;

      m.curX += stepX;
      m.curY += stepY;

      const vx = stepX / dt60;
      const desiredTilt = clamp(vx * 0.14, -4, 4);
      const tiltAlpha = 1 - Math.pow(1 - 0.22, dt60);
      m.tilt += (desiredTilt - m.tilt) * tiltAlpha;

      commitPreviewTransform(m.curX, m.curY, m.tilt);

      const settled =
        Math.abs(m.targetX - m.curX) < 0.2 &&
        Math.abs(m.targetY - m.curY) < 0.2 &&
        Math.abs(m.tilt) < 0.03;

      if (!settled) {
        m.rafId = requestAnimationFrame(tick);
      } else {
        m.curX = m.targetX;
        m.curY = m.targetY;
        m.tilt = 0;
        commitPreviewTransform(m.curX, m.curY, 0);
        m.rafId = 0;
        m.lastTime = 0;
      }
    };

    m.rafId = requestAnimationFrame(tick);
  };

  const handleRowPointerEnter = (
    index: number,
    project: ProtoProject,
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (e.pointerType === "touch") return;
    setActiveIndex(index);

    const m = motionRef.current;
    if (!project.image) {
      m.visible = false;
      stopMotionLoop();
      return;
    }

    const pos = computeViewportTarget(e.clientX, e.clientY, project.image);
    m.targetX = pos.x;
    m.targetY = pos.y;

    if (!m.visible) {
      m.curX = pos.x;
      m.curY = pos.y;
      m.tilt = 0;
      m.visible = true;
      commitPreviewTransform(pos.x, pos.y, 0);
    } else {
      startMotionLoop();
    }

    setRenderedProject(project);
  };

  const handleRowPointerMove = (
    project: ProtoProject,
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (e.pointerType === "touch" || !project.image) return;

    const pos = computeViewportTarget(e.clientX, e.clientY, project.image);
    const m = motionRef.current;
    m.targetX = pos.x;
    m.targetY = pos.y;

    if (!m.visible) {
      m.curX = pos.x;
      m.curY = pos.y;
      m.tilt = 0;
      m.visible = true;
      commitPreviewTransform(pos.x, pos.y, 0);
    } else {
      startMotionLoop();
    }
  };

  const handleRowFocus = (
    index: number,
    project: ProtoProject,
    e: React.FocusEvent<HTMLElement>,
  ) => {
    setActiveIndex(index);
    const m = motionRef.current;

    if (!project.image) {
      m.visible = false;
      stopMotionLoop();
      return;
    }

    const rowRect = e.currentTarget.getBoundingClientRect();
    const anchorX = rowRect.left + rowRect.width * 0.56;
    const anchorY = rowRect.top + rowRect.height * 0.5;
    const pos = computeViewportTarget(anchorX, anchorY, project.image);

    m.curX = pos.x;
    m.curY = pos.y;
    m.targetX = pos.x;
    m.targetY = pos.y;
    m.tilt = 0;
    m.visible = true;
    stopMotionLoop();
    commitPreviewTransform(pos.x, pos.y, 0);
    setRenderedProject(project);
  };

  const handleListLeave = () => {
    const m = motionRef.current;
    m.visible = false;
    stopMotionLoop();
    setActiveIndex(null);
  };

  const activeProject =
    activeIndex !== null ? archiveWorks[activeIndex] ?? null : null;
  const isPreviewVisible = Boolean(activeProject?.image);

  return (
    <section
      ref={sectionRef}
      aria-label="More Projects"
      className="relative min-h-screen w-full bg-white text-[#111215]"
    >
      <div className="mx-auto max-w-[1180px] bg-white px-6 py-20 md:px-12">
        <ul
          ref={listRef}
          onPointerLeave={handleListLeave}
          className="border-b border-black/10"
        >
          {archiveWorks.map((project, index) => {
            const isActive = activeIndex === index;
            const isDimmed = activeIndex !== null && !isActive;

            const interactiveClass = `block h-full w-full transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isDimmed ? "opacity-[0.34]" : "opacity-100"
            }`;

            return (
              <li
                key={project.name}
                className="h-[54px] border-t border-black/10"
              >
                {project.href ? (
                  <a
                    href={project.href}
                    target="_blank"
                    rel="noreferrer"
                    onPointerEnter={(e) =>
                      handleRowPointerEnter(index, project, e)
                    }
                    onPointerMove={(e) => handleRowPointerMove(project, e)}
                    onFocus={(e) => handleRowFocus(index, project, e)}
                    onBlur={handleListLeave}
                    className={`${interactiveClass} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#111215]`}
                  >
                    <LedgerRowContent project={project} isActive={isActive} />
                  </a>
                ) : (
                  <div
                    onPointerEnter={(e) =>
                      handleRowPointerEnter(index, project, e)
                    }
                    onPointerMove={(e) => handleRowPointerMove(project, e)}
                    className={interactiveClass}
                  >
                    <LedgerRowContent project={project} isActive={isActive} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Velocity-Tilted Uncropped Floating Hover Preview (0% CPU idle) */}
      <div
        ref={previewRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-40 hidden origin-center will-change-transform md:block"
      >
        <div
          className={`block w-fit overflow-hidden rounded-[6px] border border-black/12 bg-white shadow-[0_24px_58px_-14px_rgba(17,18,21,0.22),0_4px_14px_rgba(17,18,21,0.08)] transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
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
              className="block h-auto w-auto max-w-[420px] max-h-[290px]"
            />
          )}
        </div>
      </div>
    </section>
  );
}
