"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ConwestEditorialSection from "./ConwestEditorialSection";
import CustomWindCursor from "./CustomWindCursor";
import DavidBackdrop from "./DavidBackdrop";
import FaceParticleStage from "./FaceParticleStage";
import HeroBgD02AlpineHills from "./heroThemes/HeroBgD02AlpineHills";
import HeroCopyEmail from "./HeroCopyEmail";
import MonumentRidgelineFooter, {
  MONUMENT_FOOTER_RUNWAY_DVH,
} from "./MonumentRidgelineFooter";
import ScrollMonolithSection from "./ScrollMonolithSection";
import SmoothScrollDamper from "./SmoothScrollDamper";
import StudioEntryCurtain from "./StudioEntryCurtain";
import StudioSections from "./StudioSections";

const HERO_D02_URLS = [
  "/hero/d02/sky-dawn.webp",
  "/hero/d02/far-mountains.webp",
  "/hero/d02/mid-emerald-hills.webp",
  "/hero/d02/fg-emerald-ridge.webp",
] as const;

export default function StudioSite({
  onToSynthwave,
  onToTerminal,
  onToV0,
}: {
  onToSynthwave: () => void;
  onToTerminal: () => void;
  onToV0: () => void;
}) {
  const [heroParticlesReady, setHeroParticlesReady] = useState(false);
  const [heroVisualsReady, setHeroVisualsReady] = useState(false);
  const [settled, setSettled] = useState(false);
  const [heroPaused, setHeroPaused] = useState(false);
  const handleHeroReady = useCallback(() => setHeroParticlesReady(true), []);
  const handleSettled = useCallback(() => setSettled(true), []);
  const heroSentinelRef = useRef<HTMLDivElement>(null);

  // Decode fonts & Hero alpine imagery cleanly before lifting entry curtain
  useEffect(() => {
    let cancelled = false;
    const decodeImg = (src: string) =>
      new Promise<void>((resolve) => {
        const img = new window.Image();
        img.src = src;
        if (typeof img.decode === "function") {
          img.decode().then(resolve, resolve);
        } else if (img.complete) {
          resolve();
        } else {
          img.onload = () => resolve();
          img.onerror = () => resolve();
        }
      });

    const fontsP = document.fonts?.ready ?? Promise.resolve();
    Promise.all([fontsP, ...HERO_D02_URLS.map(decodeImg)]).then(
      () => {
        if (!cancelled) setHeroVisualsReady(true);
      },
      () => {
        if (!cancelled) setHeroVisualsReady(true);
      }
    );

    return () => {
      cancelled = true;
    };
  }, []);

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

  return (
    <div
      data-no-nested-scroll="true"
      className="relative min-h-screen w-full overflow-x-clip bg-[#F7F4EC] text-[#0A0B0F]"
    >
      <StudioEntryCurtain ready={heroParticlesReady && heroVisualsReady} />
      <SmoothScrollDamper />
      <CustomWindCursor />
      {/* Hero locked 100% stationary in place while the Novapharm liquid wave rises OVER it */}
      <div className="relative z-0 h-[200lvh] w-full bg-[#041315]">
        {/* 98lvh top sentinel: pauses the 90k-particle worker at 0% GPU the instant the liquid wave clears the top */}
        <div
          ref={heroSentinelRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[98lvh]"
        />
        <section className="sticky top-0 h-lvh w-full overflow-hidden bg-[#C4D4E0] [isolation:isolate]">
          {/* Top-left copy-email utility & top-right view switchers — anchored inside Hero so they vanish cleanly under the rising liquid wave */}
          <div className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] z-30 sm:left-6 sm:top-6">
            <HeroCopyEmail />
          </div>
          <div className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-30 flex gap-2 sm:right-6 sm:top-6">
            <button
              type="button"
              onClick={onToSynthwave}
              aria-label="Switch to v2 (Synthwave)"
              title="Switch to v2 (Synthwave)"
              className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center border border-black/15 bg-white/85 px-3 font-mono text-xs text-[#0A0B0F]/75 transition-colors hover:border-black/45 hover:text-[#0A0B0F] sm:min-h-9 sm:min-w-0"
            >
              v2
            </button>
            <button
              type="button"
              onClick={onToTerminal}
              aria-label="Switch to v1 (Terminal)"
              title="Switch to v1 (Terminal)"
              className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center border border-black/15 bg-white/85 px-3 font-mono text-xs text-[#0A0B0F]/75 transition-colors hover:border-black/45 hover:text-[#0A0B0F] sm:min-h-9 sm:min-w-0"
            >
              v1
            </button>
            <button
              type="button"
              onClick={onToV0}
              aria-label="Switch to v0 (Original)"
              title="Switch to v0 (Original)"
              className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center border border-black/15 bg-white/85 px-3 font-mono text-xs text-[#0A0B0F]/75 transition-colors hover:border-black/45 hover:text-[#0A0B0F] sm:min-h-9 sm:min-w-0"
            >
              v0
            </button>
          </div>

          <HeroBgD02AlpineHills paused={heroPaused} settled={settled} />
          <DavidBackdrop revealed={settled} />
          <FaceParticleStage
            onReady={handleHeroReady}
            onSettled={handleSettled}
            visibilityTargetRef={heroSentinelRef}
          />
        </section>
      </div>

      {/* Novapharm liquid wave Koi Pond -> +15deg slanted crisp white paper Projects -> Recognition -> Conwest Editorial */}
      <div className="pointer-events-none relative z-10 -mt-[200lvh] w-full">
        <ScrollMonolithSection heroSettled={settled} />
        <div className="pointer-events-none relative z-20 -mt-[200lvh]">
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
