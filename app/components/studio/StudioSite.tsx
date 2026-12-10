"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import ConwestEditorialSection from "./ConwestEditorialSection";
import CustomWindCursor from "./CustomWindCursor";
import DavidBackdrop from "./DavidBackdrop";
import FaceParticleStage from "./FaceParticleStage";
import MonumentRidgelineFooter, {
  MONUMENT_FOOTER_RUNWAY_DVH,
} from "./MonumentRidgelineFooter";
import SmoothScrollDamper from "./SmoothScrollDamper";
import StudioSections from "./StudioSections";

// Permanent Hero atmosphere: Misty Alpine Emerald Hills & Valley Fog (D02)
const HeroBgD02AlpineHills = dynamic(
  () => import("./heroThemes/HeroBgD02AlpineHills"),
  { ssr: false }
);

// Lazy-load Three.js monolith so zero KB of three.js runs during the 90k-particle hero intro
const ScrollMonolithSection = dynamic(
  () => import("./ScrollMonolithSection"),
  {
    ssr: false,
    loading: () => <div className="h-[580vh] w-full bg-transparent" />,
  }
);

export default function StudioSite({
  onToSynthwave,
  onToTerminal,
}: {
  onToSynthwave: () => void;
  onToTerminal: () => void;
}) {
  const [settled, setSettled] = useState(false);
  const [heroPaused, setHeroPaused] = useState(false);
  const handleSettled = useCallback(() => setSettled(true), []);
  const heroSentinelRef = useRef<HTMLDivElement>(null);

  // Pause Hero parallax & valley fog GPU loops at 0% the instant the liquid wave covers the Hero or tab hides
  useEffect(() => {
    const sentinel = heroSentinelRef.current;
    let heroVisible = true;

    const syncPaused = () => {
      setHeroPaused(document.hidden || !heroVisible);
    };

    let observer: IntersectionObserver | null = null;
    if (sentinel && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          heroVisible = Boolean(entries[0]?.isIntersecting);
          syncPaused();
        },
        { threshold: 0 }
      );
      observer.observe(sentinel);
    }

    document.addEventListener("visibilitychange", syncPaused);

    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", syncPaused);
    };
  }, []);

  // Always start cleanly at the top on refresh/load for the particle intro
  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-white text-[#0A0B0F]">
      <SmoothScrollDamper />
      <CustomWindCursor />
      {/* Hero locked 100% stationary in place while the Novapharm liquid wave rises OVER it */}
      <div className="relative z-0 h-[200dvh] w-full bg-white">
        {/* 98dvh top sentinel: pauses the 90k-particle worker at 0% GPU the instant the liquid wave clears the top */}
        <div
          ref={heroSentinelRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[98dvh]"
        />
        <section className="sticky top-0 h-dvh w-full overflow-hidden bg-[#F5F5F2] [isolation:isolate]">
          {/* Top-right view switchers — anchored inside Hero so they vanish cleanly under the rising liquid wave */}
          <div className="absolute right-4 top-4 z-30 flex gap-2 sm:right-6 sm:top-6">
            <button
              type="button"
              onClick={onToSynthwave}
              aria-label="Switch to v2 (Synthwave)"
              title="Switch to v2 (Synthwave)"
              className="inline-flex min-h-9 cursor-pointer items-center border border-black/15 bg-white/85 px-3 font-mono text-xs text-[#0A0B0F]/75 transition-colors hover:border-black/45 hover:text-[#0A0B0F]"
            >
              v2
            </button>
            <button
              type="button"
              onClick={onToTerminal}
              aria-label="Switch to v1 (Terminal)"
              title="Switch to v1 (Terminal)"
              className="inline-flex min-h-9 cursor-pointer items-center border border-black/15 bg-white/85 px-3 font-mono text-xs text-[#0A0B0F]/75 transition-colors hover:border-black/45 hover:text-[#0A0B0F]"
            >
              v1
            </button>
          </div>

          <HeroBgD02AlpineHills paused={heroPaused} settled={settled} />
          <DavidBackdrop revealed={settled} />
          <FaceParticleStage
            onSettled={handleSettled}
            visibilityTargetRef={heroSentinelRef}
          />
        </section>
      </div>

      {/* Novapharm liquid wave Koi Pond -> +15deg slanted crisp white paper Projects -> Recognition -> Conwest Editorial */}
      <div className="pointer-events-none relative z-10 -mt-[200dvh] w-full">
        <ScrollMonolithSection heroSettled={settled} />
        <div className="pointer-events-none relative z-20 -mt-[200dvh]">
          <StudioSections />
          <div className="pointer-events-auto relative z-10 bg-white">
            <ConwestEditorialSection tailHoldVh={MONUMENT_FOOTER_RUNWAY_DVH} />
          </div>
        </div>
      </div>

      {/* Minimal Evergreen Ridgeline Dither Footer with 1:1 monument.tv polygonal mountain reveal */}
      <MonumentRidgelineFooter />
    </div>
  );
}
