"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import StudioArchiveM3 from "./StudioArchiveM3";
import StudioExperienceP3 from "./StudioExperienceP3";
import StudioFeaturedH2 from "./StudioFeaturedH2";
import StudioGalleryBackdrop from "./StudioGalleryBackdrop";
import { declareWarmup, registerWarmup } from "./core/warmup";
import { warmKozoTile } from "./featuredH2/skyAtmosphere";

/** Warm-up order: the paper tile is first used by the Projects sheet at about y 1160. */
const KOZO_TILE_WARMUP_ORDER = 10;

// The arena lives in a lazily loaded chunk: reserve its warm-up now so
// `whenAllWarm()` cannot resolve before the chunk has loaded and registered it.
declareWarmup("awards-arena");

// Lazy-load the Three.js medallion vault so zero KB of three.js runs during the 90k-particle hero intro
const AwardsThrowableMedallions = dynamic(
  () => import("./AwardsThrowableMedallions"),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden="true"
        className="h-[440px] w-full bg-transparent md:h-[481px]"
      />
    ),
  },
);

export default function StudioSections() {
  // Bake the shared kozo paper tile (draw and PNG encode, off the main thread) up front.
  useEffect(
    () =>
      registerWarmup(
        "kozo-paper-tile",
        async (ctx) => {
          ctx.handoff();
          await warmKozoTile();
        },
        KOZO_TILE_WARMUP_ORDER
      ),
    []
  );

  return (
    <div className="pointer-events-none relative z-10 w-full bg-transparent text-[#111215] selection:bg-[#111215] selection:text-white">
      {/* A. Featured Projects — +15deg Slanted Dawn-Sky -> Kozo Washi Sheet & Kinetic Velocity-Skew Runway */}
      <StudioFeaturedH2 />

      {/* B–D. Linked Natural Gallery Backdrop (B6 Sky -> B3 Misty Alpine Pines -> White Morning Fog) */}
      <StudioGalleryBackdrop>
        <StudioArchiveM3 />
        <StudioExperienceP3 />
        <AwardsThrowableMedallions />
      </StudioGalleryBackdrop>
    </div>
  );
}
