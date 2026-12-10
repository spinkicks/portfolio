/**
 * Shared props and Z-layering contract for Hero background themes.
 *
 * Each theme component MUST render a React Fragment (`<>...</>`) — never a
 * stacking-context wrapper div — containing up to two sibling layers that participate
 * directly in the Hero section's isolated stacking context:
 *
 * - Rear layer: `className="pointer-events-none absolute inset-0 z-0"`
 *   Renders behind `DAVID` (`z-[2]`) and `FaceParticleStage` (`z-10`).
 *
 * - Foreground layer: `className="pointer-events-none absolute inset-0 z-20"`
 *   Passes cleanly in front of `DAVID` and the lower ~25% of David's blazer while
 *   NEVER blocking pointer events to `FaceParticleStage`.
 *
 * Top-right `v2`/`v1` switchers sit above all layers at `z-30`.
 */
export type HeroBgProps = {
  /** True once the Novapharm liquid wave covers the Hero or the tab is hidden (must drop to 0% GPU). */
  paused: boolean;
  /** True once the 90k-particle portrait morph has finished settling. */
  settled: boolean;
};
