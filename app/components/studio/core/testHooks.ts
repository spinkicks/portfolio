/**
 * Determinism and isolation hooks (P0-05): `?freeze=<ms>`, `?seed=<n>`,
 * `?only=<layer-ids>`, `?without=<layer-ids>`, `?null=1`, `?tier=<tier>`.
 *
 * Realm-agnostic. On the main thread `HOOKS` is parsed once from the page URL
 * when this module is evaluated. In a worker it starts inert and
 * `installWorkerHooks` fills it from the init message (the bridges send
 * `hooksWire()` only when a parameter is present).
 *
 * Without any parameter every helper is one comparison against a module
 * constant and returns its input unchanged, nothing is installed, and
 * `window.__hooks` does not exist. With one, `testHooksApi.ts` is loaded on
 * demand for the warnings, the `?null=1` style and `window.__hooks`.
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

const INERT: TestHooks = {
  freezeMs: null,
  seed: null,
  only: null,
  without: new Set<string>(),
  nullFill: false,
  tier: null,
};

function isWorkerRealm(): boolean {
  // Runtime worker check (AGENTS.md invariant 1).
  return (
    typeof self !== "undefined" &&
    typeof WorkerGlobalScope !== "undefined" &&
    self instanceof WorkerGlobalScope
  );
}

/** Matches when any hook parameter is in the query string. */
const HOOK_PARAM_RE = /[?&](freeze|seed|only|without|null|tier)=/;

const layers = (raw: string | null): Set<string> | null =>
  raw === null ? null : new Set(raw.split(","));

/**
 * Synchronous parse (must run before the first canvas). Invalid values are
 * ignored here; `testHooksApi.ts`, loaded on demand, logs them.
 */
function parse(search: string): TestHooks {
  if (!HOOK_PARAM_RE.test(search)) return INERT;
  const p = new URLSearchParams(search);
  const num = (name: string): number | null => {
    const raw = p.get(name);
    const n = Number(raw);
    return raw === null || raw.trim() === "" || !Number.isFinite(n) ? null : n;
  };
  const seed = num("seed");
  const only = layers(p.get("only"));
  const tier = p.get("tier");
  return {
    freezeMs: num("freeze"),
    seed: seed === null ? null : Math.trunc(seed),
    only,
    without: layers(p.get("without")) ?? new Set<string>(),
    // `?null=1` without `?only` is ignored.
    nullFill: p.get("null") === "1" && only !== null,
    tier: /^(high|low|software)$/.test(tier!) ? (tier as ForcedTier) : null,
  };
}

export let HOOKS: TestHooks = INERT;
export let HOOKS_ACTIVE = false;

// Module-level copies read by the helpers (one comparison each when inert).
let FREEZE: number | null = null;
let SEED_HASH = 0;


/** mulberry32 stream; replaces `Math.random` in a realm when `?seed` is set. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Any parameter present (main) or a `hooks` init field (worker) makes the hooks active. */
function apply(h: TestHooks) {
  HOOKS = h;
  HOOKS_ACTIVE = true;
  FREEZE = h.freezeMs;
  // Golden-ratio multiply: distinct seeds give distinct, well-spread masks.
  SEED_HASH = h.seed === null || h.seed === 1 ? 0 : Math.imul(h.seed, 0x9e3779b1) >>> 0;
  if (h.seed !== null) Math.random = mulberry32(h.seed);
}

if (!isWorkerRealm()) {
  const search = (globalThis as { location?: { search?: string } }).location?.search ?? "";
  const parsed = search ? parse(search) : INERT;
  if (parsed !== INERT) {
    apply(parsed);
    // Warnings, the `?null=1` style and `window.__hooks` load on demand.
    void import("./testHooksApi");
  }
}

/** The hooks to put in a worker's init message, or `undefined` when inactive. */
export function hooksWire(): TestHooks | undefined {
  return HOOKS_ACTIVE ? HOOKS : undefined;
}

/** Called first in each worker's `init` handler with the message's `hooks`. */
export function installWorkerHooks(w: TestHooks | undefined): void {
  if (!w || HOOKS_ACTIVE) return;
  // Sets survive structured clone; rebuild them anyway for older senders.
  apply({ ...w, only: w.only && new Set(w.only), without: new Set(w.without) });
}

/** False when `?only` lacks `id` or `?without` has it. */
export function layerEnabled(id: string): boolean {
  if (!HOOKS_ACTIVE) return true;
  return (HOOKS.only === null || HOOKS.only.has(id)) && !HOOKS.without.has(id);
}

/** `?null=1` and `id` is in `?only`: draw a flat `NULL_FILL` instead. */
export function layerNull(id: string): boolean {
  return HOOKS.nullFill && HOOKS.only !== null && HOOKS.only.has(id);
}

/**
 * The `?null=1` draw: clear a WebGL context, or fill a 2D context's whole
 * backing store, with `NULL_FILL`.
 */
export function nullDraw(
  c:
    | WebGLRenderingContext
    | WebGL2RenderingContext
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
): void {
  if ("clearColor" in c) {
    c.clearColor(NULL_RGB, NULL_RGB, NULL_RGB, 1);
    c.clear(c.COLOR_BUFFER_BIT);
  } else {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = NULL_FILL;
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  }
}

/** `data-perf-null` attribute value for a DOM layer: `""` under `?null=1`, else absent. */
export function nullAttr(id: string): "" | undefined {
  return layerNull(id) ? "" : undefined;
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

/** `base` when `?seed` is absent or `1`; else `(base ^ hash32(seed)) >>> 0`. */
export function seedMix(base: number): number {
  return SEED_HASH === 0 ? base : (base ^ SEED_HASH) >>> 0;
}

/**
 * Origin for a phase clock measured from `nowMs`: unchanged without
 * `?freeze`; under it, `freezeMs - settleMs`, so the phase reads as settled.
 */
export function frozenOrigin(nowMs: number, settleMs: number): number {
  return FREEZE === null ? nowMs : FREEZE - settleMs;
}
