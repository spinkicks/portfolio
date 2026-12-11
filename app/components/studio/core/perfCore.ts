/**
 * Frame registry core (P0-03): types, `NOOP_PROBE` and names. Realm-agnostic:
 * no DOM, no `window`, and never `typeof window` (Turbopack folds it).
 *
 * This module is in the initial JS and in every worker entry chunk, so it
 * holds no code beyond `NOOP_PROBE`: the loop statistics (`perfLoop.ts`) are
 * loaded on demand with the registry. When off, every loop holds `NOOP_PROBE`.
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

export interface LoopStats extends LoopKey {
  ticks: number;
  draws: number;
  active: boolean;
  /** Histogram of the time between ticks while running (rule: `REARM_WINDOW_MS` in `perfLoop.ts`). */
  interval: Uint32Array;
  /** Histogram of the CPU time inside the callback. */
  cost: Uint32Array;
  maxCostMs: number;
  /** Longest gap recorded in `interval`. */
  maxIntervalMs: number;
  /** Ticks after a sleep: their gap is not in `interval`. */
  resumes: number;
  lastTickMs: number;
  /** `begin()` time of the previous tick; 0 when there is none (start, reset). */
  prevBeginMs: number;
  /** `end()` time of the previous tick. Internal. */
  prevEndMs: number;
  /** The loop has slept since its previous tick ended. Internal. */
  slept: boolean;
  /** Time of the last inactive-to-active transition; 0 after `setActive(false)`. Internal. */
  wakeMs: number;
  /** Gap decided at `begin()` for the tick in progress; -1 none. Internal. */
  pendingMs: number;
  /** The tick in progress follows a sleep. Internal. */
  pendingResume: boolean;
  /**
   * Ticks begun after a sleep but within REARM_WINDOW_MS of the previous tick's
   * end (their gap counted as an interval): a loop with any is input-driven.
   */
  rearms: number;
  /** Time of the last reset; a tick that began before it is not counted. Internal. */
  resetAtMs: number;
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

/** A loop as it travels in a batch or a snapshot: histograms as plain arrays, no internal fields. */
export interface LoopStatsJson
  extends Omit<
    LoopStats,
    "interval" | "cost" | "prevEndMs" | "slept" | "wakeMs" | "pendingMs" | "pendingResume" | "resetAtMs"
  > {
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
  /** "timer": the 500 ms batch loop; "flush": answer to `perfFlush`; "load": sent once, when the registry has loaded. */
  reason: "timer" | "flush" | "load";
  /** Epoch of the last `perfReset` the worker handled (0 before any). The main thread drops older batches. */
  epoch: number;
  /**
   * Time the registry's load blocked the worker, ms: its chunk's `importScripts`
   * (after an asynchronous prefetch, so a cache hit) up to the start of the replay.
   * `null` when the bundler did not load a chunk.
   */
  registryBlockMs?: number | null;
  /** Time spent replaying the calls queued before the registry loaded, ms. */
  registryReplayMs?: number;
}

/** Messages the main thread sends to a worker initialized with `perf: true`. */
export type PerfInMessage =
  | { type: "perfFlush" }
  | { type: "perfReset"; epoch: number }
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
