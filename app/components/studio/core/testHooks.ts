/**
 * Determinism and isolation hooks (P0-05): `?freeze=<ms>`, `?seed=<n>`,
 * `?only=<layer-ids>`, `?without=<layer-ids>`, `?null=1`, `?tier=<tier>`.
 *
 * Main-thread part. The URL is parsed once when this module is evaluated, and
 * the switches are installed in `testHooksCore.ts` (the state and the helpers
 * shared with the workers). Workers never load this module: a worker whose
 * init message carries `hooks` installs them with `testHooksWorkerApi.ts`
 * (`testHooksWorker.ts`), which repeats `applyHooks`.
 *
 * Without any parameter every helper is one comparison and returns its input
 * unchanged, nothing is installed, and `window.__hooks` does not exist. With
 * one, `testHooksApi.ts` is loaded on demand for the warnings, the `?null=1`
 * style and `window.__hooks`.
 */

import {
  HOOKS,
  HOOKS_ACTIVE,
  NULL_FILL,
  NULL_RGB,
  setHooks,
  type ForcedTier,
  type TestHooks,
} from "./testHooksCore";

/** Matches when any hook parameter is in the query string. */
// The switches' state, for readers outside the studio layers (`perfReport.ts`).
export { HOOKS };

const HOOK_PARAM_RE = /[?&](freeze|seed|only|without|null|tier)=/;

const layers = (raw: string | null): Set<string> | null =>
  raw === null ? null : new Set(raw.split(","));

/**
 * Synchronous parse (must run before the first canvas). Invalid values are
 * ignored here; `testHooksApi.ts`, loaded on demand, logs them.
 */
function parse(search: string): TestHooks | null {
  if (!HOOK_PARAM_RE.test(search)) return null;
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

/**
 * Installs the switches on the main thread (`applyWorkerHooks` in
 * `testHooksWorkerApi.ts` is the same for a worker; keep them in step). The
 * seed mask is `(seed - 1) * 0x9e3779b1`
 * with an odd multiplier, a bijection on 32-bit integers: `?seed=1` gives
 * mask 0 and keeps today's seeds, every other integer seed (`0` included)
 * gives its own non-zero mask.
 */
function applyHooks(h: TestHooks): void {
  setHooks(h, h.seed === null ? 0 : Math.imul(h.seed - 1, 0x9e3779b1) >>> 0);
  if (h.seed !== null) Math.random = mulberry32(h.seed);
}

// Main thread only (no `location` during server rendering).
const search = (globalThis as { location?: { search?: string } }).location?.search;
const parsed = search ? parse(search) : null;
if (parsed) {
  applyHooks(parsed);
  // Warnings, the `?null=1` style and `window.__hooks` load on demand.
  void import("./testHooksApi");
}

/** False when `?only` lacks `id` or `?without` has it. */
export function layerEnabled(id: string): boolean {
  if (!HOOKS_ACTIVE) return true;
  return (HOOKS.only === null || HOOKS.only.has(id)) && !HOOKS.without.has(id);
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

/**
 * Origin for a phase clock measured from `nowMs`: unchanged without
 * `?freeze`; under it, `freezeMs - settleMs`, so the phase reads as settled.
 */
export function frozenOrigin(nowMs: number, settleMs: number): number {
  const f = HOOKS.freezeMs;
  return typeof f === "number" ? f - settleMs : nowMs;
}
