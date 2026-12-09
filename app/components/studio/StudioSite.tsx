"use client";

import { useCallback, useState } from "react";
import DavidBackdrop from "./DavidBackdrop";
import FaceParticleStage from "./FaceParticleStage";
import StudioSections from "./StudioSections";

export default function StudioSite({
  onToSynthwave,
  onToTerminal,
}: {
  onToSynthwave: () => void;
  onToTerminal: () => void;
}) {
  const [settled, setSettled] = useState(false);
  const handleSettled = useCallback(() => setSettled(true), []);

  return (
    <div className="relative min-h-screen w-full bg-[#050608] text-white">
      {/* Top-right view switchers */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-end gap-2 p-4 sm:p-6">
        <button
          type="button"
          onClick={onToSynthwave}
          className="pointer-events-auto inline-flex min-h-9 items-center border border-white/15 bg-[#050608]/85 px-3 font-mono text-xs text-white/70 transition-colors hover:border-white/45 hover:text-white"
        >
          Synthwave layout
        </button>
        <button
          type="button"
          onClick={onToTerminal}
          className="pointer-events-auto inline-flex min-h-9 items-center border border-white/15 bg-[#050608]/85 px-3 font-mono text-xs text-white/70 transition-colors hover:border-white/45 hover:text-white"
        >
          Terminal view
        </button>
      </div>

      {/* Full-viewport 90k-particle portrait hero */}
      <section className="relative h-dvh w-full overflow-hidden bg-[#050608]">
        <DavidBackdrop revealed={settled} />
        <FaceParticleStage onSettled={handleSettled} />
      </section>

      {/* Integrated Selected Works (3D cylinder) + Recognition (2D physics vault) + Footer */}
      <StudioSections />
    </div>
  );
}
