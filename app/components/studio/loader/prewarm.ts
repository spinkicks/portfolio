/**
 * Prototype, behind `?prewarm=...` (off by default; nothing here runs for a visitor without the switch).
 *
 * The browser compiles its own GPU programs (Skia programs for tile raster, canvas 2D and the display compositor) the
 * first time a paint or layer effect is drawn. Measured in `docs/perf/scroll-diagnosis.md` section 10d, those links
 * stall the GPU process during the visitor's first scroll. This module tries to get them done while the loader is up.
 *
 *   ?prewarm=scroll        after every other readiness item has settled, scroll the document through all of it
 *                          (a few frames per stop), then back to 0, and only then report the `prewarm` item done.
 *                          The page's scroll listeners see this scroll (nothing is hidden from them).
 *   ?prewarm=scroll-quiet  the same, but a capture listener on `window` stops every `scroll` event of the tour from
 *                          reaching the page's listeners (they still see `scrollY` if they read it in a frame loop).
 *   ?prewarm=effects       reserved for a per-effect element under the loader (see section 10d for why it exists).
 *
 * Tuning (prototype only): `&prewarmDwell=<frames per stop>` (default 4), `&prewarmStep=<fraction of the viewport>`
 * (default 0.8), `&prewarmFirst=<ms to wait before the first stop>` (default 0), `&prewarmOpacity=<0..1>` (default 1:
 * the loader's opacity during the tour; below 1 the page behind it is no longer fully covered by an opaque surface, so the
 * display compositor draws it instead of skipping it).
 *
 * No layout read in a frame callback: the maximum scroll is found once, before the tour, by scrolling to a huge offset
 * and reading back where the browser clamped it.
 */

import { runFrames } from "../core/frameTick";
import { swallowScrollEvents } from "../core/scrollGate";
import { getClientGpuTier } from "../gpuTier";
import type { PrewarmMode } from "./params";
import type { Readiness } from "./readiness";

export const PREWARM_ITEM_ID = "prewarm";
const PREWARM_WEIGHT = 150;

function mark(name: string): void {
  try {
    performance.mark(name);
  } catch {
    // marks are a convenience
  }
}

function numberParam(name: string, fallback: number): number {
  const v = Number(new URLSearchParams(window.location.search).get(name));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** True when every item other than `prewarm` has settled (done or failed). */
function othersSettled(readiness: Readiness): boolean {
  for (const item of readiness.snapshot().items) {
    if (item.id !== PREWARM_ITEM_ID && item.status === "pending") return false;
  }
  return true;
}

/**
 * Registers the `prewarm` item (call before `readiness.seal()`), runs the tour once the other items have settled,
 * and reports done when it has ended. Returns a cleanup that stops the tour and restores the scroll position.
 */
export function startPrewarm(readiness: Readiness, mode: PrewarmMode): () => void {
  const item = readiness.register(PREWARM_ITEM_ID, PREWARM_WEIGHT);
  // The software tier has no GPU programs to warm, and its pond and vitrine latch on the first scroll: leave it alone.
  if (mode === "effects" || getClientGpuTier() === "software") {
    item.done();
    return () => {};
  }
  const quiet = mode === "scroll-quiet";
  const dwell = Math.max(1, Math.round(numberParam("prewarmDwell", 4)));
  const stepFraction = numberParam("prewarmStep", 0.8);
  const firstDelayMs = numberParam("prewarmFirst", 0);

  let disposed = false;
  let started = false;
  let stopFrames: (() => void) | null = null;
  let unsubscribe: (() => void) | null = null;

  const opacity = Math.min(1, numberParam("prewarmOpacity", 1));
  const loaderRoot = opacity < 1 ? document.querySelector<HTMLElement>("[data-loader]") : null;
  let liftSwallow: (() => void) | null = null;
  const finish = () => {
    liftSwallow?.();
    liftSwallow = null;
    if (loaderRoot) loaderRoot.style.opacity = "";
    mark("prewarm:end");
    item.done();
  };

  const begin = () => {
    if (started || disposed) return;
    started = true;
    unsubscribe?.();
    unsubscribe = null;
    mark("prewarm:start");
    if (loaderRoot) loaderRoot.style.opacity = String(opacity);
    if (quiet) liftSwallow = swallowScrollEvents();
    // Where the browser clamps a huge offset is the maximum scroll (no layout property read).
    window.scrollTo(0, 1e7);
    const maxY = window.scrollY;
    window.scrollTo(0, 0);
    const step = Math.max(200, Math.round(window.innerHeight * stepFraction));
    const stops: number[] = [];
    for (let y = step; y < maxY; y += step) stops.push(y);
    stops.push(maxY);
    let index = -1; // -1: waiting to start, then the stop being held
    let framesAtStop = 0;
    let t0 = -1;
    let tail = 0;
    stopFrames = runFrames((now) => {
      if (disposed) return false;
      if (t0 < 0) t0 = now;
      if (index === -1) {
        if (now - t0 < firstDelayMs) return true;
        index = 0;
        window.scrollTo(0, stops[0] ?? 0);
        framesAtStop = 0;
        return true;
      }
      if (index < stops.length) {
        framesAtStop++;
        if (framesAtStop < dwell) return true;
        item.report((index + 1) / (stops.length + 1));
        index++;
        framesAtStop = 0;
        window.scrollTo(0, index < stops.length ? stops[index] : 0);
        return true;
      }
      // Back at the top: let the last scroll event be delivered (and swallowed) before finishing.
      tail++;
      if (tail < 3) return true;
      stopFrames = null;
      finish();
      return false;
    });
  };

  const check = () => {
    if (!started && !disposed && othersSettled(readiness)) begin();
  };
  unsubscribe = readiness.subscribe(check);
  // The other items may already be settled (nothing to wait for): check on the next task, after `seal()`.
  window.setTimeout(check, 0);

  return () => {
    disposed = true;
    unsubscribe?.();
    stopFrames?.();
    liftSwallow?.();
    liftSwallow = null;
    if (loaderRoot) loaderRoot.style.opacity = "";
    if (started) window.scrollTo(0, 0);
  };
}
