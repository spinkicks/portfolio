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

export function loopToJson(s: LoopStats): LoopStatsJson {
  return {
    id: s.id,
    layer: s.layer,
    thread: s.thread,
    ticks: s.ticks,
    draws: s.draws,
    active: s.active,
    interval: Array.from(s.interval),
    cost: Array.from(s.cost),
    maxCostMs: s.maxCostMs,
    lastTickMs: s.lastTickMs,
    prevBeginMs: s.prevBeginMs,
  };
}

export function emptyContextCounts(): Record<ContextKind, number> {
  return { webgl: 0, webgl2: 0, "2d": 0, bitmaprenderer: 0 };
}

export function contextKindOf(type: unknown): ContextKind | null {
  if (type === "webgl" || type === "experimental-webgl") return "webgl";
  if (type === "webgl2") return "webgl2";
  if (type === "2d") return "2d";
  if (type === "bitmaprenderer") return "bitmaprenderer";
  return null;
}

type AnyCanvas = {
  width: number;
  height: number;
  getContext: (type: string, ...rest: unknown[]) => unknown;
};
type ListenFn = (target: object, type: string, fn: () => void) => void;

interface CanvasRecord {
  id: string;
  canvas: WeakRef<AnyCanvas>;
  kind: ContextKind;
  lost: boolean;
}

/**
 * Counts contexts created through a wrapped `getContext` and tracks whether
 * each is still live (context loss and `WEBGL_lose_context` are followed).
 * Holds canvases weakly so tracking never extends their lifetime.
 */
export class ContextTracker {
  readonly created = emptyContextCounts();
  readonly records: CanvasRecord[] = [];
  renderer: string | null = null;
  private seen = new WeakSet<object>();
  private firstGl: WeakRef<object> | null = null;
  private nextId = 1;

  constructor(
    private readonly prefix: string,
    private readonly listen: ListenFn
  ) {}

  /** Replaces `proto.getContext` with a counting wrapper that calls the original. */
  wrap(proto: { getContext: AnyCanvas["getContext"] } | undefined): void {
    if (!proto || typeof proto.getContext !== "function") return;
    const original = proto.getContext;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const tracker = this;
    proto.getContext = function (this: AnyCanvas, type: string, ...rest: unknown[]) {
      const ctx = original.call(this, type, ...rest);
      if (ctx) tracker.see(this, type, ctx as object);
      return ctx;
    };
  }

  private see(canvas: AnyCanvas, type: string, ctx: object): void {
    if (this.seen.has(ctx)) return;
    const kind = contextKindOf(type);
    if (!kind) return;
    this.seen.add(ctx);
    this.created[kind]++;
    const record: CanvasRecord = {
      id: `${this.prefix}${this.nextId++}`,
      canvas: new WeakRef(canvas),
      kind,
      lost: false,
    };
    this.records.push(record);
    if (kind !== "webgl" && kind !== "webgl2") return;

    if (!this.firstGl) this.firstGl = new WeakRef(ctx);
    this.listen(canvas, "webglcontextlost", () => {
      record.lost = true;
    });
    this.listen(canvas, "webglcontextrestored", () => {
      record.lost = false;
    });
    const gl = ctx as {
      getExtension: (name: string) => unknown;
      getParameter: (p: number) => unknown;
    };
    const originalGetExtension = gl.getExtension;
    if (this.renderer === null) {
      try {
        const dbg = originalGetExtension.call(gl, "WEBGL_debug_renderer_info") as {
          UNMASKED_RENDERER_WEBGL: number;
        } | null;
        if (dbg) this.renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "");
      } catch {
        // Renderer string unavailable.
      }
    }
    // Follow explicit loseContext()/restoreContext() so `live` is right before the event fires.
    gl.getExtension = function (this: unknown, name: string) {
      const ext = originalGetExtension.call(this, name) as {
        loseContext?: () => void;
        restoreContext?: () => void;
        __perfPatched?: boolean;
      } | null;
      if (ext && name === "WEBGL_lose_context" && !ext.__perfPatched) {
        const lose = ext.loseContext;
        const restore = ext.restoreContext;
        ext.__perfPatched = true;
        if (lose) {
          ext.loseContext = function (this: unknown) {
            record.lost = true;
            return lose.call(this);
          };
        }
        if (restore) {
          ext.restoreContext = function (this: unknown) {
            record.lost = false;
            return restore.call(this);
          };
        }
      }
      return ext;
    };
  }

  /** The first WebGL context created in this realm, if still alive. */
  firstWebgl(): object | null {
    return this.firstGl?.deref() ?? null;
  }

  stats(): ContextStats {
    const live = emptyContextCounts();
    const canvases: ContextStats["canvases"] = [];
    for (const r of this.records) {
      const c = r.canvas.deref();
      if (!c) continue;
      if (!r.lost) live[r.kind]++;
      canvases.push({ id: r.id, w: c.width, h: c.height, kind: r.lost ? `${r.kind}(lost)` : r.kind });
    }
    return { created: { ...this.created }, live, canvases };
  }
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
