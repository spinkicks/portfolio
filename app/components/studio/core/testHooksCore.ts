/**
 * Shared core of the P0-05 test switches (`?freeze`, `?seed`, `?only`,
 * `?without`, `?null`, `?tier`): the state and the helpers that run in every
 * realm, including inside the workers.
 *
 * This is the only switch code in a worker's entry chunk, so it holds only
 * what must run with no switch set: each helper is one comparison against a
 * module variable and returns its input unchanged. The state is filled by
 * `applyHooks` in `testHooks.ts`, which the page evaluates at load (main
 * thread) and a worker imports on demand when its init message carries
 * `hooks` (`testHooksWorker.ts`).
 */

export type ForcedTier = "high" | "low" | "software";

export interface TestHooks {
  /** `?freeze=<ms>`: every routed clock reads this time. */
  freezeMs: number | null;
  /** `?seed=<n>`: mixed into every PRNG seed (`1` keeps today's seeds). */
  seed: number | null;
  /** `?only=a,b`: only these layers initialize. */
  only: ReadonlySet<string> | null;
  /** `?without=a,b`: these layers do not initialize. */
  without: ReadonlySet<string>;
  /** `?null=1` (only with `?only`): the layer draws a flat `#808080` fill. */
  nullFill: boolean;
  /** `?tier=`: forced GPU tier; the probe context is skipped. */
  tier: ForcedTier | null;
}

/** The flat color of every `?null=1` draw. */
export const NULL_FILL = "#808080";
/** `NULL_FILL` as normalized RGB, for `gl.clearColor`. */
export const NULL_RGB = 128 / 255;

/** Inert until `setHooks` (read by `perfReport.ts` through `testHooks.ts`). */
export let HOOKS: TestHooks = {
  freezeMs: null,
  seed: null,
  only: null,
  without: new Set<string>(),
  nullFill: false,
  tier: null,
};
export let HOOKS_ACTIVE = false;

// Module-level copies read by the helpers (one comparison each when inert).
let FREEZE: number | null = null;
let SEED_HASH = 0;

/** Installs the switches in this realm: `applyHooks` (main) and `applyWorkerHooks` (worker) only. */
export function setHooks(h: TestHooks, seedHash: number): void {
  HOOKS = h;
  HOOKS_ACTIVE = true;
  FREEZE = h.freezeMs;
  SEED_HASH = seedHash;
}

/**
 * `{ hooks }` to spread into a worker's init message, or `null` with no
 * switch, so the message gains no key at all.
 */
export function hooksField(): { hooks: TestHooks } | null {
  return HOOKS_ACTIVE ? { hooks: HOOKS } : null;
}

/** `?null=1` and `id` is in `?only`: draw a flat `NULL_FILL` instead. */
export function layerNull(id: string): boolean {
  return HOOKS.nullFill && HOOKS.only!.has(id);
}

/** `freezeMs ?? performance.now()`. */
export function clockNow(): number {
  return FREEZE === null ? performance.now() : FREEZE;
}

/** `freezeMs ?? ts` (rAF timestamps and other absolute times). */
export function frameTime(ts: number): number {
  return FREEZE === null ? ts : FREEZE;
}

/** A time step for an integrator: `dt`, or `0` under `?freeze`. */
export function frameDt(dt: number): number {
  return FREEZE === null ? dt : 0;
}

/** Under `?freeze`: true (springs and lerps snap to their target). */
export function isFrozen(): boolean {
  return FREEZE !== null;
}

/** `base` when `?seed` is absent or `1`; else `(base ^ seedHash) >>> 0` (`applyHooks`). */
export function seedMix(base: number): number {
  return SEED_HASH === 0 ? base : (base ^ SEED_HASH) >>> 0;
}
