"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ConwestEditorialSection from "./ConwestEditorialSection";
import CustomWindCursor from "./CustomWindCursor";
import FaceParticleStage from "./FaceParticleStage";
import {
  DavidBinding,
  HeroBgBinding,
  MonolithBinding,
} from "./heroBindings";
import { createHeroSignals } from "./heroSignals";
import HeroCopyEmail from "./HeroCopyEmail";
import MonumentRidgelineFooter, {
  MONUMENT_FOOTER_RUNWAY_DVH,
} from "./MonumentRidgelineFooter";
import SmoothScrollDamper from "./SmoothScrollDamper";
import StudioLoader from "./loader/StudioLoader";
import { reportHeroParticlesReady } from "./loader/items";
import { currentLoaderParams } from "./loader/params";
import StudioSections from "./StudioSections";
import { identity } from "./studioData";
import VersionSwitcher, { type PortfolioVersion } from "../VersionSwitcher";
import { installPerf, markReady, PERF } from "./core/perfProbe";

if (PERF) installPerf();

const GITHUB_HREF =
  identity.links.find((l) => l.label === "GitHub")?.href ??
  "https://github.com/spinkicks";

export default function StudioSite({
  onToSynthwave,
  onToTerminal,
  onToV0,
}: {
  onToSynthwave: () => void;
  onToTerminal: () => void;
  onToV0: () => void;
}) {
  // Hero pause and settle live in a per-mount store (not state): a flip re-renders only the
  // bindings that read it, never this component or the sections below.
  const [hero] = useState(createHeroSignals);
  // Loader: "active" until its expansion ends, then "released" while the withheld Hero parts
  // fade in, then "settled" (no loader state left on the page).
  const [loaderState, setLoaderState] = useState<"active" | "released" | "settled">("active");
  const handleHeroReady = useCallback(() => reportHeroParticlesReady(), []);
  const handleLoaderRelease = useCallback(() => setLoaderState("released"), []);
  const handleSettled = useCallback(() => {
    hero.set("settled", true);
    if (PERF) markReady();
  }, [hero]);
  const heroSentinelRef = useRef<HTMLDivElement>(null);
  const heroZoneRef = useRef<HTMLDivElement>(null);
  // The koi pond and the terrarium start under the loader (not when it is skipped).
  const loaderUp = loaderState === "active" && !currentLoaderParams().skip;

  // Fonts and the Hero plates are readiness items of the loader (loader/items.ts).
  useEffect(() => {
    if (loaderState !== "released") return;
    const timer = window.setTimeout(() => setLoaderState("settled"), 700);
    return () => window.clearTimeout(timer);
  }, [loaderState]);

  // Pause Hero parallax & valley fog GPU loops at 0% the instant the liquid wave covers the Hero or tab hides
  useEffect(() => {
    const sentinel = heroSentinelRef.current;
    let heroVisible = true;

    const syncPaused = () => {
      hero.set("paused", document.hidden || !heroVisible);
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

    // Covered: once the sentinel is 22% of a viewport past the top edge (the
    // loops above paused at 98lvh), the Hero layers (`[data-hero-layer]`, see
    // globals.css) leave compositing. They come back 22% of a viewport before
    // the wave can uncover any pixel of them (about 96lvh), so a fast scroll up
    // has the margin to repaint them first.
    const zone = heroZoneRef.current;
    let coverObserver: IntersectionObserver | null = null;
    if (zone && sentinel && typeof IntersectionObserver !== "undefined") {
      coverObserver = new IntersectionObserver(
        (entries) => {
          const covered = !entries[entries.length - 1]?.isIntersecting;
          if (covered) zone.setAttribute("data-hero-covered", "true");
          else zone.removeAttribute("data-hero-covered");
        },
        { threshold: 0, rootMargin: "22% 0px 0px 0px" }
      );
      coverObserver.observe(sentinel);
    }

    return () => {
      observer?.disconnect();
      coverObserver?.disconnect();
      zone?.removeAttribute("data-hero-covered");
      document.removeEventListener("visibilitychange", syncPaused);
    };
  }, [hero]);

  return (
    <div
      data-no-nested-scroll="true"
      data-loader-state={
        loaderState === "active" ? "hold" : loaderState === "released" ? "release" : undefined
      }
      className="relative min-h-screen w-full overflow-x-clip bg-[#F7F4EC] text-[#0A0B0F]"
    >
      {loaderState === "active" ? <StudioLoader onRelease={handleLoaderRelease} /> : null}
      <p role="status" data-loader-keep="" className="sr-only">
        {loaderState === "active" ? "Loading" : "Loaded"}
      </p>
      <SmoothScrollDamper />
      <CustomWindCursor loaderUp={loaderUp} />
      {/* Hero locked 100% stationary in place while the Novapharm liquid wave rises OVER it */}
      <div ref={heroZoneRef} data-zone="hero" className="relative z-0 h-[200lvh] w-full bg-[#041315]">
        {/* 98lvh top sentinel: pauses the 90k-particle worker at 0% GPU the instant the liquid wave clears the top */}
        <div
          ref={heroSentinelRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[98lvh]"
        />
        <section
          data-hero-stage=""
          className="sticky top-0 h-lvh w-full overflow-hidden bg-[#C4D4E0] [isolation:isolate]"
        >
          {/* Top-left copy-email + GitHub utility & top-right unified "v" switcher — anchored inside Hero so they vanish cleanly under the rising liquid wave */}
          <div
            data-loader-withhold=""
            className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] z-30 flex items-center gap-2.5 sm:left-6 sm:top-6"
          >
            <HeroCopyEmail />
            <a
              href={GITHUB_HREF}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub profile"
              title="GitHub"
              className="inline-flex min-h-10 min-w-9 cursor-pointer items-center justify-center bg-transparent text-[#0A0B0F]/75 transition-colors hover:text-[#0A0B0F] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-[#0A0B0F]/60 sm:min-h-9 sm:min-w-8"
            >
              <span
                aria-hidden="true"
                className="h-4 w-4 shrink-0 bg-current"
                style={{
                  maskImage: 'url("/icons/github.svg")',
                  WebkitMaskImage: 'url("/icons/github.svg")',
                  maskSize: "contain",
                  WebkitMaskSize: "contain",
                  maskRepeat: "no-repeat",
                  WebkitMaskRepeat: "no-repeat",
                  maskPosition: "center",
                  WebkitMaskPosition: "center",
                }}
              />
            </a>
          </div>
          <div
            data-loader-withhold=""
            className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-40 sm:right-6 sm:top-6"
          >
            <VersionSwitcher
              current="v3"
              onSelect={(v: PortfolioVersion) => {
                if (v === "v2") onToSynthwave();
                else if (v === "v1") onToTerminal();
                else if (v === "v0") onToV0();
              }}
            />
          </div>

          <HeroBgBinding hero={hero} />
          <DavidBinding hero={hero} loaderReleased={loaderState !== "active"} />
          <FaceParticleStage
            onReady={handleHeroReady}
            onSettled={handleSettled}
            visibilityTargetRef={heroSentinelRef}
          />
        </section>
      </div>

      {/* Novapharm liquid wave Koi Pond -> +15deg slanted crisp white paper Projects -> Recognition -> Conwest Editorial */}
      <div className="pointer-events-none relative z-10 -mt-[200lvh] w-full">
        <MonolithBinding hero={hero} loaderUp={loaderUp} />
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
