/**
 * Registers the `prewarm` readiness item and loads the tour (`prewarm.ts`) in its own chunk: the tour's code is not
 * needed until every other item has settled, so it stays out of the initial bundle (`docs/perf/baseline/budgets.json`).
 */
import type { PrewarmMode } from "./params";
import type { Readiness } from "./readiness";

export const PREWARM_ITEM_ID = "prewarm";
/**
 * Rough milliseconds of the tour (the counter's pace only): it takes about 8 s at 120 Hz and about twice that at 60 Hz,
 * so the counter spends about a third of its range while the tour runs.
 */
const PREWARM_WEIGHT = 6000;

export interface PrewarmOptions {
  mode: PrewarmMode;
  /** `?loaderHold=prewarm`: the tour runs, but the item stays open until `window.__loader.finish("prewarm")`. */
  held: boolean;
}

/**
 * Call before `readiness.seal()`. `?prewarm=off` registers nothing. Returns a cleanup that stops the tour. If the chunk
 * cannot be loaded the item is reported done, so the loader never waits for a tour that cannot run.
 */
export function startPrewarm(readiness: Readiness, options: PrewarmOptions): () => void {
  // A held item is registered by the loader's own extra-item list; nothing to add here.
  if (options.mode === "off") return () => {};
  const item = readiness.register(PREWARM_ITEM_ID, PREWARM_WEIGHT);
  let cancelled = false;
  let stop: (() => void) | undefined;
  import("./prewarm").then(
    (m) => {
      if (!cancelled) stop = m.runPrewarm(readiness, item, options);
    },
    () => {
      if (!cancelled && !options.held) item.done();
    }
  );
  return () => {
    cancelled = true;
    stop?.();
  };
}
