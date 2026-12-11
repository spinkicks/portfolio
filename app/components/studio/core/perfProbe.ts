/**
 * Main-thread frame registry, synchronous part (P0-03). This is the only part
 * in the initial JS: mode detection, `loopProbe` (probes that queue their
 * calls with timestamps until `perfApi.ts` gives them the real hot path from
 * `perfLoop.ts`), `task` / `count` / `mark` recording, `attachWorker`, and the
 * prototype wraps that must exist before the first canvas, observer or
 * listener. Everything else (`snapshot`, `reset`, `sync`, `debug`, loop
 * statistics, context bookkeeping, listener counts, LoAF) lives in
 * `perfApi.ts`, imported on demand by `installPerf()`. The pre-load queue is
 * bounded (`QUEUE_MAX`); if `perfApi.ts` fails to load, the queue is dropped,
 * a console warning names the cause and `__perf.ready` rejects.
 *
 * Off unless the page URL carries `?perf` (`?perf`, `?perf=1` → "overlay";
 * `?perf=headless` → "headless"). When off: no `window.__perf`, nothing is
 * wrapped, no observer is created, no message is posted, `perfApi.ts` is never
 * requested, and `loopProbe` returns the frozen `NOOP_PROBE`.
 *
 * Never import this module from a worker file. Engines that run in a worker
 * and on the main thread receive `loopProbe` as a `LoopProbeFactory`.
 */

import {
  NOOP_PROBE,
  type LoopKey,
  type LoopProbe,
  type LoopStats,
  type PerfBatch,
  type TaskStats,
  type Thread,
} from "./perfCore";

export type PerfMode = "off" | "overlay" | "headless";

function readMode(): PerfMode {
  // Runtime worker check, never `typeof window` (AGENTS.md invariant 1).
  if (
    typeof self !== "undefined" &&
    typeof WorkerGlobalScope !== "undefined" &&
    self instanceof WorkerGlobalScope
  ) {
    return "off";
  }
  try {
    const params = new URLSearchParams(
      (globalThis as { location?: { search?: string } }).location?.search
    );
    if (!params.has("perf")) return "off";
    return params.get("perf") === "headless" ? "headless" : "overlay";
  } catch {
    return "off";
  }
}

export const PERF_MODE: PerfMode = readMode();
export const PERF = PERF_MODE !== "off";

export type WorkerRecord = {
  worker: Worker;
  thread: Thread;
  layer: string;
  terminated: boolean;
  latest: PerfBatch | null;
  receivedAtMs: number;
  /** `sentAtMs` of the last timer batches, newest last. */
  timerSentAt: number[];
  waiters: Array<(type: string, data: unknown) => void>;
};

/**
 * A raw event recorded by a wrap or a probe: `["p", key]` (probe created),
 * `["b" | "e" | "s", id, t, args]` (begin, end, setActive), `["c", canvas, type, ctx]` (context
 * created), `["a" | "r", target, type, listener, options]` (listener added or
 * removed), `["m", record, data]` (worker message).
 */
export type PerfEvent = unknown[];

const QUEUE_MAX = 65536;

/**
 * `perfApi.ts` not loaded this long after the request: give up (P0-03 follow-up 2).
 * It is requested during hydration, competing with the page's own requests; 15 s
 * covers a ~4 KB chunk on a slow mobile link, and stays under the 20 s the tests
 * and the harness wait for `__perf.ready`. Until then the queue grows by at most
 * a few hundred KB, bounded by QUEUE_MAX.
 */
const API_LOAD_TIMEOUT_MS = 15_000;

/** Registry state shared with `perfApi.ts`. Populated only when `PERF`. */
export const perfState = {
  /** Filled by `perfApi.ts`. */
  loops: new Map<string, LoopStats>(),
  probes: new Map<string, LoopProbe>(),
  workers: [] as WorkerRecord[],
  counters: {} as Record<string, number>,
  marks: [] as { name: string; t: number }[],
  tasks: [] as TaskStats[],
  io: { created: 0, disconnected: 0 },
  ro: { created: 0, disconnected: 0 },
  /** Events recorded before `perfApi.ts` arrived, replayed in order when it does. At most `QUEUE_MAX`. */
  queue: [] as PerfEvent[],
  /** Events not queued because the queue was full (`snapshot().queueDropped`). */
  queueDropped: 0,
  /** Event sink; `perfApi.ts` replaces it with the real handler, a failed import with a no-op. */
  emit: (event: PerfEvent) => {
    if (perfState.queue.push(event) > QUEUE_MAX) {
      perfState.queue.pop();
      perfState.queueDropped++;
    }
  },
  /** The unwrapped `addEventListener`, for the registry's own listeners. */
  nativeAdd: null as EventTarget["addEventListener"] | null,
};

let resolveSettled: () => void = () => {};

// ---------------------------------------------------------------------------
// Public API

/**
 * Until `perfApi.ts` arrives, a probe queues its calls with their timestamps
 * (`["b" | "e" | "s", id, t, args]`); `perfApi.ts` replays them and replaces
 * the probe's methods in place with the real ones (`perfLoop.ts`).
 */
export function loopProbe(key: Omit<LoopKey, "thread">): LoopProbe {
  if (!PERF) return NOOP_PROBE;
  const id = key.id;
  let probe = perfState.probes.get(id);
  if (!probe) {
    const call =
      (kind: string) =>
      (...args: unknown[]) => {
        const t = performance.now();
        perfState.emit([kind, id, t, args]);
        return t;
      };
    probe = { begin: call("b"), end: call("e"), setActive: call("s") };
    perfState.probes.set(id, probe);
    perfState.emit(["p", key]);
  }
  return probe;
}

/** One-shot main-thread work (bakes, context setup). No-op when off. */
export function task(id: string, ms: number): void {
  if (PERF) perfState.tasks.push({ id, ms });
}

/** Named counter on the main thread. No-op when off. */
export function count(name: string, n = 1): void {
  if (PERF) perfState.counters[name] = (perfState.counters[name] ?? 0) + n;
}

export function mark(name: string): void {
  if (!PERF) return;
  perfState.marks.push({ name, t: performance.now() });
  count(`mark:${name}`);
}

/** Hero particles settled; `__perf.ready` also waits for `perfApi.ts` and the first worker batches. */
export function markReady(): void {
  resolveSettled();
}

export function attachWorker(worker: Worker, thread: Thread, layer: string): void {
  if (!PERF || perfState.workers.some((r) => r.worker === worker)) return;
  const record: WorkerRecord = {
    worker,
    thread,
    layer,
    terminated: false,
    latest: null,
    receivedAtMs: 0,
    timerSentAt: [],
    waiters: [],
  };
  perfState.workers.push(record);
  // Never assign `onmessage`: the bridges own it.
  perfState.nativeAdd?.call(worker, "message", (event) => {
    perfState.emit(["m", record, (event as MessageEvent).data]);
  });
  const terminate = worker.terminate;
  worker.terminate = function (this: Worker) {
    record.terminated = true;
    return terminate.call(this);
  };
}

// ---------------------------------------------------------------------------
// Install

type CanvasProto = { getContext: (this: object, type: string, ...rest: unknown[]) => unknown };

function wrapGetContext(proto: CanvasProto | undefined) {
  if (!proto) return;
  const original = proto.getContext;
  proto.getContext = function (type, ...rest) {
    const ctx = original.call(this, type, ...rest);
    if (ctx) perfState.emit(["c", this, type, ctx]);
    return ctx;
  };
}

function wrapObserver(name: "IntersectionObserver" | "ResizeObserver", counts: { created: number; disconnected: number }) {
  const g = globalThis as unknown as Record<string, new (...args: never[]) => { disconnect(): void }>;
  const Original = g[name];
  if (typeof Original !== "function") return;
  class Counting extends Original {
    constructor(...args: never[]) {
      super(...args);
      counts.created++;
    }
    disconnect() {
      counts.disconnected++;
      super.disconnect();
    }
  }
  Object.defineProperty(Counting, "name", { value: name });
  g[name] = Counting;
}

/**
 * Installs the registry. Called once from `StudioSite.tsx` at module scope
 * when `PERF`, so every wrap exists before the first canvas, observer or
 * listener. Loads `perfApi.ts` and defines `window.__perf`.
 */
export function installPerf(): void {
  if (!PERF || perfState.nativeAdd) return;
  const proto = EventTarget.prototype;
  const add = proto.addEventListener;
  const remove = proto.removeEventListener;
  perfState.nativeAdd = add;

  wrapGetContext(typeof HTMLCanvasElement !== "undefined" ? (HTMLCanvasElement.prototype as unknown as CanvasProto) : undefined);
  wrapGetContext(typeof OffscreenCanvas !== "undefined" ? (OffscreenCanvas.prototype as unknown as CanvasProto) : undefined);
  wrapObserver("IntersectionObserver", perfState.io);
  wrapObserver("ResizeObserver", perfState.ro);
  // Counts only: the original method is always called with the original arguments.
  proto.addEventListener = function (type, listener, options) {
    if (listener) perfState.emit(["a", this, type, listener, options]);
    return add.call(this, type, listener, options);
  };
  proto.removeEventListener = function (type, listener, options) {
    if (listener) perfState.emit(["r", this, type, listener, options]);
    return remove.call(this, type, listener, options);
  };

  const settled = new Promise<void>((resolve) => {
    resolveSettled = resolve;
  });
  const api: Record<string, unknown> = {
    mode: PERF_MODE,
    mark,
    count: (name: string, n?: number) => count(name, n),
  };
  // `perfApi.ts` replays the queued events and adds snapshot, reset, sync and
  // debug to `api`. `ready`: Hero settled, API loaded, and every attached
  // worker has answered one flush (its first batch is in).
  // If it fails or has not loaded in API_LOAD_TIMEOUT_MS, drop the queue (and
  // what it holds), stop queuing (later events are only counted, see
  // `__perf.queueDropped()`), warn once, and reject `ready`.
  const loaded = Promise.race([
    import("./perfApi"),
    new Promise<never>((_, no) => setTimeout(no, API_LOAD_TIMEOUT_MS, "no answer in 15 s")),
  ]).then(
    (m) => m.startPerfApi(api),
    (cause) => {
      perfState.queueDropped += perfState.queue.length;
      perfState.queue = [];
      perfState.emit = () => void perfState.queueDropped++;
      api.queueDropped = () => perfState.queueDropped;
      console.warn("[perf] perfApi failed to load; __perf.ready rejects", cause);
      throw new Error(`[perf] perfApi failed to load: ${cause}`);
    }
  );
  const ready = Promise.all([settled, loaded]).then(() => (api.sync as () => Promise<void>)());
  ready.catch(() => {}); // rejects for whoever awaits it, never as an unhandled rejection
  api.ready = ready;
  Object.defineProperty(globalThis, "__perf", {
    value: api,
    enumerable: false,
    configurable: true,
    writable: false,
  });
}
