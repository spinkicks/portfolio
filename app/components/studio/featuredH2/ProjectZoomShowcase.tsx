"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { ProtoProject } from "../studioData";

const subscribeNoop = () => () => {};
const getClientTrue = () => true;
const getServerFalse = () => false;

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const OPEN_TRANSITION =
  "transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)";
const CLOSE_TRANSITION =
  "transform 240ms cubic-bezier(0.4, 0, 0.2, 1), opacity 200ms ease-out";

export interface ProjectZoomShowcaseProps {
  project: ProtoProject | null;
  sourceRect: DOMRect | null;
  onClose: () => void;
}

export default function ProjectZoomShowcase({
  project,
  sourceRect,
  onClose,
}: ProjectZoomShowcaseProps) {
  const mounted = useSyncExternalStore(
    subscribeNoop,
    getClientTrue,
    getServerFalse,
  );
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const imageStageRef = useRef<HTMLDivElement | null>(null);
  const copyColRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number>(0);
  const closingRef = useRef(false);
  const originDeltaRef = useRef<{ dx: number; dy: number; scale: number } | null>(
    null,
  );

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;

    const surface = surfaceRef.current;
    const stage = imageStageRef.current;
    const copy = copyColRef.current;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced || !surface) {
      onClose();
      return;
    }

    surface.style.transition = "opacity 220ms ease-out";
    surface.style.opacity = "0";

    if (stage) {
      stage.style.transition = CLOSE_TRANSITION;
      const origin = originDeltaRef.current;
      if (origin) {
        stage.style.transform = `translate3d(${origin.dx.toFixed(1)}px, ${origin.dy.toFixed(1)}px, 0) scale(${origin.scale.toFixed(3)})`;
      } else {
        stage.style.transform = "translate3d(0, 10px, 0) scale(0.96)";
      }
      stage.style.opacity = "0";
    }

    if (copy) {
      copy.style.transition = "transform 180ms ease-out, opacity 160ms ease-out";
      copy.style.transform = "translate3d(0, 8px, 0)";
      copy.style.opacity = "0";
    }

    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      onClose();
    }, 230);
  }, [onClose]);

  useEffect(() => {
    closingRef.current = false;
    return () => window.clearTimeout(closeTimerRef.current);
  }, [project]);

  useEffect(() => {
    if (!project || !mounted) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [project, mounted, requestClose]);

  useEffect(() => {
    if (!project || !mounted) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [project, mounted]);

  useEffect(() => {
    if (!project || !mounted) return;
    const surface = surfaceRef.current;
    const stage = imageStageRef.current;
    const copy = copyColRef.current;
    if (!surface || !stage || !copy) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      surface.style.opacity = "1";
      stage.style.opacity = "1";
      stage.style.transform = "none";
      copy.style.opacity = "1";
      copy.style.transform = "none";
      originDeltaRef.current = null;
      return;
    }

    if (sourceRect && sourceRect.width > 12 && sourceRect.height > 12) {
      const box = stage.getBoundingClientRect();
      const dx =
        sourceRect.left + sourceRect.width * 0.5 - (box.left + box.width * 0.5);
      const dy =
        sourceRect.top + sourceRect.height * 0.5 - (box.top + box.height * 0.5);
      const scale = Math.max(
        0.24,
        Math.min(0.88, sourceRect.width / Math.max(1, box.width)),
      );
      originDeltaRef.current = { dx, dy, scale };
      stage.style.transition = "none";
      stage.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      stage.style.opacity = "0.2";
    } else {
      originDeltaRef.current = null;
      stage.style.transition = "none";
      stage.style.transform = "translate3d(0, 14px, 0) scale(0.95)";
      stage.style.opacity = "0";
    }

    surface.style.transition = "none";
    surface.style.opacity = "0";
    copy.style.transition = "none";
    copy.style.transform = "translate3d(0, 14px, 0)";
    copy.style.opacity = "0";

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        surface.style.transition = "opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)";
        surface.style.opacity = "1";

        stage.style.transition = OPEN_TRANSITION;
        stage.style.transform = "translate3d(0, 0, 0) scale(1)";
        stage.style.opacity = "1";

        copy.style.transition =
          "transform 380ms cubic-bezier(0.22, 1, 0.36, 1) 45ms, opacity 300ms ease-out 45ms";
        copy.style.transform = "translate3d(0, 0, 0)";
        copy.style.opacity = "1";
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [project, sourceRect, mounted]);

  if (!project || !mounted) return null;

  const paragraphs =
    project.details && project.details.length > 0
      ? project.details
      : [project.line];
  const [imgW, imgH] = project.imageSize ?? [1600, 900];
  const isPortrait = imgH > imgW;

  const overlay = (
    <div
      ref={surfaceRef}
      role="dialog"
      aria-modal="true"
      aria-label={project.name}
      data-lenis-prevent=""
      className="pointer-events-auto fixed inset-0 z-[100] overflow-y-auto overscroll-contain bg-[#F7F4EC] text-[#13202E]"
      style={{ opacity: 0 }}
    >
      {/* Top-right clean X close trigger */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          requestClose();
        }}
        aria-label="Close project details"
        className="fixed top-5 right-5 z-20 inline-flex h-11 w-11 cursor-pointer items-center justify-center text-[#13202E]/65 transition-colors hover:text-[#13202E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#13202E] sm:top-8 sm:right-9"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4.5 4.5L15.5 15.5M15.5 4.5L4.5 15.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {/* Full-screen two-column editorial spread — uncropped art left, restrained copy right */}
      <div className="mx-auto flex min-h-dvh w-full max-w-[1440px] flex-col justify-center px-6 py-16 sm:px-10 md:px-14 lg:px-16 lg:py-12">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1.42fr)_minmax(300px,0.72fr)] lg:gap-14 xl:gap-20">
          {/* Uncropped original-proportion project screenshot without borders or frames */}
          <div
            ref={imageStageRef}
            className="flex min-w-0 items-center justify-center"
          >
            {project.image ? (
              <Image
                src={project.image}
                alt={project.name}
                width={imgW}
                height={imgH}
                quality={90}
                priority
                sizes="(max-width: 1023px) 92vw, 60vw"
                className={
                  isPortrait
                    ? "block h-auto max-h-[68vh] w-auto max-w-full object-contain lg:max-h-[82vh]"
                    : "block h-auto max-h-[60vh] w-full max-w-full object-contain lg:max-h-[82vh]"
                }
              />
            ) : null}
          </div>

          {/* Right editorial column: project title, description, and direct external link(s) */}
          <div ref={copyColRef} className="flex min-w-0 flex-col justify-center">
            <h2
              className="text-[clamp(2rem,3.4vw,3.15rem)] leading-[1.0] tracking-[-0.025em] text-[#13202E]"
              style={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 400,
                fontStyle: "normal",
              }}
            >
              {project.name}
            </h2>

            <div className="mt-5 max-w-[44ch] space-y-3.5 sm:mt-6">
              {paragraphs.map((p, idx) => (
                <p
                  key={idx}
                  className="text-[14.5px] leading-[1.68] text-[#2A3744] sm:text-[15.5px]"
                  style={{ fontFamily: FONT_SANS }}
                >
                  {p}
                </p>
              ))}
            </div>

            {project.href || project.secondary ? (
              <div className="mt-7 flex flex-wrap items-center gap-7">
                {project.href ? (
                  <a
                    href={project.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="group inline-flex cursor-pointer items-center gap-2 border-b border-[#13202E]/35 pb-0.5 text-[14px] font-medium tracking-[-0.005em] text-[#13202E] transition-colors hover:border-[#13202E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#13202E]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    <span>Visit project</span>
                    <span
                      aria-hidden="true"
                      className="text-[15px] leading-none transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    >
                      ↗
                    </span>
                  </a>
                ) : null}
                {project.secondary ? (
                  <a
                    href={project.secondary.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="group inline-flex cursor-pointer items-center gap-1.5 border-b border-[#13202E]/20 pb-0.5 text-[13.5px] text-[#4B5560] transition-colors hover:border-[#13202E] hover:text-[#13202E]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    <span>{project.secondary.label}</span>
                    <span
                      aria-hidden="true"
                      className="text-[14px] leading-none"
                    >
                      ↗
                    </span>
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
}
