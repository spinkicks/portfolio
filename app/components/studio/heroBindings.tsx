"use client";

import DavidBackdrop from "./DavidBackdrop";
import HeroBgD02AlpineHills from "./heroThemes/HeroBgD02AlpineHills";
import { useHeroSignal, type HeroSignals } from "./heroSignals";
import ScrollMonolithSection from "./ScrollMonolithSection";
import StudioEntryCurtain from "./StudioEntryCurtain";

/*
 * Each binding subscribes to the Hero flags it reads and renders the existing
 * component with the same props as before, so a flag flip re-renders this
 * component and its subtree only, not the whole `StudioSite` tree.
 */

export function CurtainBinding({ hero }: { hero: HeroSignals }) {
  const particlesReady = useHeroSignal(hero, "particlesReady");
  const visualsReady = useHeroSignal(hero, "visualsReady");
  return <StudioEntryCurtain ready={particlesReady && visualsReady} />;
}

/** Re-renders on pause and settle; the Hero loops react to `paused` through refs, not effect teardown. */
export function HeroBgBinding({ hero }: { hero: HeroSignals }) {
  const paused = useHeroSignal(hero, "paused");
  const settled = useHeroSignal(hero, "settled");
  return <HeroBgD02AlpineHills paused={paused} settled={settled} />;
}

export function DavidBinding({ hero }: { hero: HeroSignals }) {
  const settled = useHeroSignal(hero, "settled");
  return <DavidBackdrop revealed={settled} />;
}

export function MonolithBinding({ hero }: { hero: HeroSignals }) {
  const settled = useHeroSignal(hero, "settled");
  return <ScrollMonolithSection heroSettled={settled} />;
}
