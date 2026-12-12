"use client";

import type React from "react";

/**
 * Monumental Cormorant Garamond 500 "DAVID" backdrop sitting cleanly behind
 * the 90,000 WebGL2 micro-sphere particles, fading in only after the portrait
 * morph has fully settled.
 */
export default function DavidBackdrop({ revealed }: { revealed: boolean }) {
  const typeStyle: React.CSSProperties = {
    fontFamily: "var(--font-cormorant), Georgia, serif",
    fontWeight: 500,
    fontSize: "clamp(5.6rem, 29vw, 33rem)",
    letterSpacing: "-0.028em",
    lineHeight: 1.04,
    paddingBlock: "0.08em",
    fontOpticalSizing: "auto",
    fontFeatureSettings: '"kern" 1, "liga" 1',
  };

  return (
    <div
      aria-hidden="true"
      data-hero-layer=""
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
      {/* Monumental letterforms in evenly inked architectural dark-graphite */}
      <span
        className="-translate-y-[calc(48vw-8.5lvh)] whitespace-nowrap text-center text-transparent sm:-translate-y-[5%]"
        style={{
          ...typeStyle,
          backgroundImage:
            "linear-gradient(180deg, rgba(10,16,24,0.52) 0%, rgba(16,24,34,0.40) 52%, rgba(12,20,28,0.26) 100%)",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
        }}
      >
        DAVID
      </span>
    </div>
  );
}
