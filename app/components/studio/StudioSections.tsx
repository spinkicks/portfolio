"use client";

import dynamic from "next/dynamic";
import StudioArchiveM3 from "./StudioArchiveM3";
import StudioExperienceP3 from "./StudioExperienceP3";
import StudioFeaturedH2 from "./StudioFeaturedH2";
import StudioGalleryBackdrop from "./StudioGalleryBackdrop";
import { layerEnabled } from "./core/testHooks";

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
  return (
    <div className="pointer-events-none relative z-10 w-full bg-transparent text-[#111215] selection:bg-[#111215] selection:text-white">
      {/* A. Featured Projects — +15deg Slanted Dawn-Sky -> Kozo Washi Sheet & Kinetic Velocity-Skew Runway */}
      {layerEnabled("projects-sheet") && <StudioFeaturedH2 />}

      {/* B–D. Linked Natural Gallery Backdrop (B6 Sky -> B3 Misty Alpine Pines -> White Morning Fog) */}
      <StudioGalleryBackdrop>
        <StudioArchiveM3 />
        <StudioExperienceP3 />
        <AwardsThrowableMedallions />
      </StudioGalleryBackdrop>
    </div>
  );
}
