"use client";

import DavidBackdrop from "./DavidBackdrop";
import HeroBgD02AlpineHills from "./heroThemes/HeroBgD02AlpineHills";
import { useHeroSignal, type HeroSignals } from "./heroSignals";
import ScrollMonolithSection from "./ScrollMonolithSection";

/*
 * Each binding subscribes to the Hero flags it reads and renders the existing
 * component with the same props as before, so a flag flip re-renders this
 * component and its subtree only, not the whole `StudioSite` tree.
 */

/** Re-renders on pause and settle; the Hero loops react to `paused` through refs, not effect teardown. */
export function HeroBgBinding({ hero }: { hero: HeroSignals }) {
  const paused = useHeroSignal(hero, "paused");
  const settled = useHeroSignal(hero, "settled");
  return <HeroBgD02AlpineHills paused={paused} settled={settled} />;
}

export function DavidBinding({
  hero,
  loaderReleased,
}: {
  hero: HeroSignals;
  loaderReleased: boolean;
}) {
  const settled = useHeroSignal(hero, "settled");
  return <DavidBackdrop revealed={settled && loaderReleased} />;
}

export function MonolithBinding({
  hero,
  loaderUp,
}: {
  hero: HeroSignals;
  loaderUp: boolean;
}) {
  const settled = useHeroSignal(hero, "settled");
  return <ScrollMonolithSection heroSettled={settled} loaderUp={loaderUp} />;
}
