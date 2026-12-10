"use client";

import { useEffect, useRef } from "react";

/**
 * Monumental Cormorant Garamond 500 "DAVID" backdrop sitting cleanly behind
 * the 90,000 WebGL2 micro-sphere particles, fading in only after the portrait
 * morph has fully settled.
 */
export default function DavidBackdrop({ revealed }: { revealed: boolean }) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    el.style.setProperty("--lx", "54.0%");
    el.style.setProperty("--ly", "42.0%");
    el.style.setProperty("--la", "0.55");
  }, []);

  useEffect(() => {
    if (!revealed) return;

    let rafId = 0;
    let pendingX = 54;
    let pendingY = 42;
    let pendingA = 0.55;

    const flush = () => {
      rafId = 0;
      const el = layerRef.current;
      if (!el) return;
      el.style.setProperty("--lx", `${pendingX.toFixed(1)}%`);
      el.style.setProperty("--ly", `${pendingY.toFixed(1)}%`);
      el.style.setProperty("--la", pendingA.toFixed(2));
    };

    const schedule = (xPct: number, yPct: number, active: number) => {
      pendingX = xPct;
      pendingY = yPct;
      pendingA = active;
      if (!rafId) rafId = requestAnimationFrame(flush);
    };

    const onMove = (e: PointerEvent) => {
      // Hero is covered once scrolled past the tilted sheet entry — zero work when hidden
      const vh = Math.max(window.innerHeight, 1);
      if (window.scrollY > vh * 0.85) return;
      const vw = Math.max(window.innerWidth, 1);
      const x = (e.clientX / vw) * 100;
      const y = (e.clientY / vh) * 100;
      schedule(x, y, 1.0);
    };
    const onLeave = () => schedule(54, 42, 0.55);

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, [revealed]);

  const typeStyle: React.CSSProperties = {
    fontFamily: "var(--font-cormorant), Georgia, serif",
    fontWeight: 500,
    fontSize: "clamp(7rem, 30.5vw, 33rem)",
    letterSpacing: "-0.028em",
    lineHeight: 1.04,
    paddingBlock: "0.08em",
    fontOpticalSizing: "auto",
    fontFeatureSettings: '"kern" 1, "liga" 1',
    transform: "translateY(-5%)",
  };

  return (
    <div
      ref={layerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[2] flex select-none items-center justify-center overflow-hidden"
      style={{
        // 0.0001 quantizes to 0/255 alpha (completely invisible) while keeping
        // the GPU compositor layer pre-rasterized before "Hi." starts so the
        // reveal is a pure 0ms compositor opacity fade with zero Skia stall.
        opacity: revealed ? 1 : 0.0001,
        transition: "opacity 1100ms cubic-bezier(0.16, 1, 0.3, 1)",
        willChange: "opacity",
        transform: "translateZ(0)",
        contain: "strict",
      }}
    >
      {/* Subtle warm-paper gallery ambient wash */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(50% 56% at var(--lx, 54%) var(--ly, 42%), rgba(226,221,212,0.16) 0%, rgba(235,231,224,0.06) 44%, transparent 76%)",
        }}
      />

      {/* Base monumental letterforms in architectural dark-graphite ink */}
      <span
        className="whitespace-nowrap text-center text-transparent"
        style={{
          ...typeStyle,
          backgroundImage:
            "linear-gradient(180deg, rgba(14,17,23,0.30) 0%, rgba(24,28,36,0.20) 50%, rgba(14,17,23,0.12) 100%)",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
        }}
      >
        DAVID
      </span>

      {/* Live cursor-tracked graphite specular darkening clipped strictly to the glyphs */}
      <span
        className="absolute whitespace-nowrap text-center text-transparent"
        style={{
          ...typeStyle,
          backgroundImage:
            "radial-gradient(34vw 38vh at var(--lx, 54%) var(--ly, 42%), rgba(10,12,18,0.34) 0%, rgba(20,24,32,0.14) 44%, transparent 74%)",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          opacity: "var(--la, 0.55)",
        }}
      >
        DAVID
      </span>
    </div>
  );
}
