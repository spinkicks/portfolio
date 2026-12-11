/**
 * On-demand part of the P0-05 test switches inside a worker: imported by
 * `testHooksWorker.ts` only when the worker's init message carries `hooks`.
 *
 * It repeats the few lines of `applyHooks` in `testHooks.ts` instead of
 * importing them: `testHooks.ts` is already loaded on the main thread, and
 * Turbopack then emits a different loader for the same `import()` in the
 * main-thread copy of a worker module than in the worker itself, which splits
 * the chunk the two would otherwise share (about 3.7 KB gz counted twice).
 * Keep the two in step.
 */

import { setHooks, type TestHooks } from "./testHooksCore";

/** Same as `applyHooks` in `testHooks.ts`; returns the seed hash (for `workerSeedMix`). */
export function applyWorkerHooks(h: TestHooks): number {
  const seedHash = h.seed === null ? 0 : Math.imul(h.seed - 1, 0x9e3779b1) >>> 0;
  setHooks(h, seedHash);
  if (h.seed !== null) {
    let a = h.seed >>> 0;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  return seedHash;
}
