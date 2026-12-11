/**
 * Frame registry core (P0-03). Realm-agnostic: no DOM, no `window`, and never
 * `typeof window` (Turbopack folds it). Imported by the main-thread probe
 * (`perfProbe.ts`) and by the worker-side registry (`perfWorker.ts`).
 *
 * Nothing in this file runs unless a registry was turned on (`?perf`).
 * When off, every loop holds `NOOP_PROBE`.
 */

export type Thread =
  | "main"
  | "face"
  | "face-sw"
  | "monolith"
  | "koi"
  | "wind"
  | "arena"
  | "mineral";

/** `id` is `"<layer-id>:<name>"`. */
export interface LoopKey {
  id: string;
  layer: string;
  thread: Thread;
}

function buildBuckets(): Float64Array {
  // 0.1 ms steps to 10 ms (100), 1 ms steps to 100 ms (90), then +Inf: 191.
  const edges = new Float64Array(191);
  let i = 0;
  for (let k = 1; k <= 100; k++) edges[i++] = k / 10;
  for (let k = 11; k <= 100; k++) edges[i++] = k;
  edges[i] = Infinity;
  return edges;
}

/** Upper bucket edges in milliseconds. 191 buckets. */
export const HIST_BUCKETS: Float64Array = buildBuckets();

export interface LoopStats extends LoopKey {
  ticks: number;
  draws: number;
  active: boolean;
  /** Histogram of the time between ticks (from the previous `begin()`). */
  interval: Uint32Array;
  /** Histogram of the CPU time inside the callback. */
  cost: Uint32Array;
  maxCostMs: number;
  lastTickMs: number;
  /** Previous `begin()` time for the interval histogram; 0 after `setActive(false)`. */
  prevBeginMs: number;
}

export function createLoopStats(key: LoopKey): LoopStats {
  return {
    id: key.id,
    layer: key.layer,
    thread: key.thread,
    ticks: 0,
    draws: 0,
    active: false,
    interval: new Uint32Array(HIST_BUCKETS.length),
    cost: new Uint32Array(HIST_BUCKETS.length),
    maxCostMs: 0,
    lastTickMs: 0,
    prevBeginMs: 0,
  };
}

/** Index of the first bucket whose upper edge is >= `ms` (binary search). */
export function bucketOf(ms: number): number {
  let lo = 0;
  let hi = HIST_BUCKETS.length - 1;
  if (!(ms > 0)) return 0;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (HIST_BUCKETS[mid] >= ms) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Records one tick. Allocation-free. */
export function recordTick(s: LoopStats, startMs: number, endMs: number, drew: boolean): void {
  if (s.prevBeginMs > 0) s.interval[bucketOf(startMs - s.prevBeginMs)]++;
  s.prevBeginMs = startMs;
  const cost = endMs - startMs;
  s.cost[bucketOf(cost)]++;
  if (cost > s.maxCostMs) s.maxCostMs = cost;
  s.ticks++;
  if (drew) s.draws++;
  s.lastTickMs = startMs;
}

export function resetLoopStats(s: LoopStats): void {
  s.ticks = 0;
  s.draws = 0;
  s.interval.fill(0);
  s.cost.fill(0);
  s.maxCostMs = 0;
  s.prevBeginMs = 0;
}

export interface LoopProbe {
  begin(): number;
  end(t0: number, drew: boolean): void;
  setActive(a: boolean): void;
}

export const NOOP_PROBE: LoopProbe = Object.freeze({
  begin: () => 0,
  end: () => {},
  setActive: () => {},
});

/** Factory a main-thread engine receives in place of a worker registry. */
export type LoopProbeFactory = (key: { id: string; layer: string }) => LoopProbe;

export function createProbe(s: LoopStats): LoopProbe {
  return {
    begin: () => performance.now(),
    end: (t0, drew) => recordTick(s, t0, performance.now(), drew),
    setActive: (a) => {
      s.active = a;
      if (!a) s.prevBeginMs = 0;
    },
  };
}

export type ContextKind = "webgl" | "webgl2" | "2d" | "bitmaprenderer";

export interface ContextStats {
  created: Record<ContextKind, number>;
  live: Record<ContextKind, number>;
  canvases: { id: string; w: number; h: number; kind: string }[];
}

/** One-shot work: mineral synthesis, bakes, uploads. */
export interface TaskStats {
  id: string;
  ms: number;
}

/** A loop as it travels in a batch or a snapshot: histograms as plain arrays. */
export interface LoopStatsJson extends Omit<LoopStats, "interval" | "cost"> {
  interval: number[];
  cost: number[];
}

export interface PerfBatch {
  thread: Thread;
  loops: LoopStatsJson[];
  contexts: ContextStats;
  tasks: TaskStats[];
  counters: Record<string, number>;
  sentAtMs: number;
  /** "timer": the 500 ms batch loop; "flush": answer to `perfFlush`. */
  reason: "timer" | "flush";
}

/** Messages the main thread sends to a worker initialized with `perf: true`. */
export type PerfInMessage =
  | { type: "perfFlush" }
  | { type: "perfReset" }
  | { type: "debugState" }
  | { type: "debugLoseContext" };

/** Messages a perf-enabled worker sends back. */
export type PerfOutMessage =
  | { type: "perf"; batch: PerfBatch }
  | { type: "debugState"; state: unknown }
  | { type: "debugLoseContext"; ok: boolean };

/** Reserved counter prefixes (Phase 0 defines them, instruments none). */
export const RESERVED_COUNTER_PREFIXES = [
  "compile:",
  "link:",
  "upload:",
  "decode:",
  "bake:",
  "fetch:",
  "commit:",
] as const;
