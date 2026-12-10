"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

/**
 * Whisper-minimal alpine dawn readiness veil hiding first-load WebGL/font paint
 * flash cleanly, dissolving with a 500ms compositor fade and unmounting at 540ms.
 */
export default function StudioEntryCurtain({ ready }: { ready: boolean }) {
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );

  const [ceilingReached, setCeilingReached] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [unmounted, setUnmounted] = useState(false);

  // Hard 2200ms ceiling guarantees the curtain lifts smoothly even on slow devices
  // without preempting FaceParticleStage before frame 1 paints
  useEffect(() => {
    if (prefersReducedMotion || ready) return;
    const timer = window.setTimeout(() => setCeilingReached(true), 2200);
    return () => window.clearTimeout(timer);
  }, [prefersReducedMotion, ready]);

  const shouldExit = ready || ceilingReached;

  useEffect(() => {
    if (prefersReducedMotion || !shouldExit) return;
    const exitRaf = window.requestAnimationFrame(() => setExiting(true));
    const unmountTimer = window.setTimeout(() => setUnmounted(true), 540);
    return () => {
      window.cancelAnimationFrame(exitRaf);
      window.clearTimeout(unmountTimer);
    };
  }, [prefersReducedMotion, shouldExit]);

  if (prefersReducedMotion || unmounted) return null;

  return (
    <div
      aria-hidden="true"
      data-entry-curtain
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center select-none"
      style={{
        background:
          "linear-gradient(180deg, #D9E5EE 0%, #EDF3F6 55%, #F7F4EC 100%)",
        opacity: exiting ? 0 : 1,
        transform: exiting ? "scale(1.015)" : "scale(1)",
        pointerEvents: exiting ? "none" : "auto",
        transition:
          "opacity 500ms cubic-bezier(0.22, 1, 0.36, 1), transform 500ms cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      <style>{`
        @keyframes secBreathe {
          0%, 100% { opacity: 0.25; transform: scaleX(0.65); }
          50% { opacity: 0.55; transform: scaleX(1); }
        }
      `}</style>
      <span
        className="text-[clamp(2rem,4vw,2.75rem)] leading-none text-[#13202E]/75"
        style={{
          fontFamily: "var(--font-cormorant), Georgia, serif",
          fontWeight: 500,
          fontStyle: "normal",
        }}
      >
        D
      </span>
      <span
        className="mt-4 block h-[1px] w-12 bg-[#13202E]"
        style={{
          animation: exiting ? "none" : "secBreathe 1.6s ease-in-out infinite",
        }}
      />
    </div>
  );
}
