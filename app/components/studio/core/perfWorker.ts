/**
 * Worker-side frame registry, synchronous part (P0-03). Created only when a
 * worker's init message carried `perf: true`, so a normal visit never
 * constructs it, never wraps anything, never posts a message and never
 * requests `perfWorkerApi.ts`.
 *
 * This shell is the only registry code in a worker's entry chunk, so it is
 * kept as small as possible. It wraps `OffscreenCanvas.prototype.getContext`
 * at once (call `createWorkerPerf` first in `init`, before the worker creates
 * its context), queues every call with its timestamp, and loads
 * `perfWorkerApi.ts`, which replays the queue in order, gives the probes
 * already handed out their real methods, and serves every later call.
 *
 * Do not import `perfProbe.ts` here or in any worker file: engines that also
 * run on the main thread receive a `LoopProbeFactory` instead.
 */

import type { LoopProbe, Thread } from "./perfCore";

export interface WorkerPerf {
  readonly thread: Thread;
  loopProbe(key: { id: string; layer: string }): LoopProbe;
  task(id: string, ms: number): void;
  count(name: string, n?: number): void;
  setDescribe(fn: () => object): void;
  setContext(gl: unknown): void;
  /** Consumes `perfFlush`, `perfReset`, `debugState`, `debugLoseContext`. */
  handle(msg: unknown): boolean;
  stop(): void;
}

/** The registry `perfWorkerApi.ts` builds: `WorkerPerf` plus the context sink of the wrap. */
export interface WorkerPerfImpl extends WorkerPerf {
  see(canvas: object, type: string, ctx: object): void;
}

/** Calls kept before `perfWorkerApi.ts` arrives; later ones are only counted (`dropped`). */
export const WORKER_QUEUE_MAX = 8192;

/**
 * State shared with `perfWorkerApi.ts`. A queue entry is `[t, name, args, probe?]`:
 * `name` is a `WorkerPerfImpl` method, or `"p"` (probe handed out; `args` is
 * its key), `"b"`, `"e"`, `"s"` (that probe's begin, end, setActive).
 */
export interface WorkerPerfShell {
  thread: Thread;
  post: (m: unknown) => void;
  /** `null` once replayed, or after the import failed. */
  q: unknown[][] | null;
  dropped: number;
  impl?: WorkerPerfImpl;
  /**
   * Stops holding the worker's own messages and returns a function that posts
   * the held ones. `perfWorkerApi.ts` calls it before the replay and posts the
   * held messages after it, so a flush answer keeps its place in the order.
   */
  unhold: () => () => void;
}

const PERF_MESSAGES = ["perfFlush", "perfReset", "debugState", "debugLoseContext"];

type AnyFn = (...args: unknown[]) => unknown;

export function createWorkerPerf(thread: Thread, post: (m: unknown) => void): WorkerPerf {
  // A flush requested before the registry loads is answered later; the worker's
  // own messages posted meanwhile are held until that answer is out (the mineral
  // worker flushes, then posts "done", and is terminated on "done").
  const g = globalThis as unknown as { postMessage?: AnyFn };
  const native = g.postMessage;
  let held: unknown[][] | null = null;
  const s: WorkerPerfShell = {
    thread,
    post,
    q: [],
    dropped: 0,
    unhold() {
      const h = held;
      held = null;
      if (!h || !native) return () => {};
      g.postMessage = native;
      return () => h.forEach((args) => native.apply(g, args));
    },
  };
  const queue =
    (name: string, probe?: LoopProbe) =>
    (...args: unknown[]) => {
      const t = performance.now();
      if (s.q) {
        if (s.q.length < WORKER_QUEUE_MAX) s.q.push([t, name, args, probe]);
        else s.dropped++;
      }
      return t;
    };
  const later = (name: keyof WorkerPerfImpl) => {
    const q = queue(name);
    return (...args: unknown[]) => (s.impl ? (s.impl[name] as AnyFn)(...args) : q(...args));
  };
  const handle = later("handle");

  if (typeof OffscreenCanvas !== "undefined") {
    const proto = OffscreenCanvas.prototype as unknown as { getContext: AnyFn };
    const original = proto.getContext;
    const see = later("see");
    proto.getContext = function (this: object, ...args: unknown[]) {
      const ctx = original.apply(this, args);
      if (ctx) see(this, args[0], ctx);
      return ctx;
    };
  }

  import("./perfWorkerApi").then(
    (m) => m.startWorkerPerf(s),
    (error) => {
      s.q = null;
      s.unhold()();
      console.warn("[perf] perfWorkerApi failed to load", thread, error);
    }
  );

  const perf = {
    thread,
    loopProbe(key: { id: string; layer: string }) {
      if (s.impl) return s.impl.loopProbe(key);
      const probe = {} as LoopProbe;
      probe.begin = queue("b", probe);
      probe.end = queue("e", probe);
      probe.setActive = queue("s", probe);
      queue("p", probe)(key);
      return probe;
    },
    handle(msg: unknown) {
      if (s.impl) return s.impl.handle(msg);
      const type = (msg as { type?: string } | null)?.type as string;
      if (!PERF_MESSAGES.includes(type)) return false;
      if (type === "perfFlush" && native && !held && s.q) {
        const h: unknown[][] = (held = []);
        g.postMessage = (...args: unknown[]) => h.push(args);
      }
      handle(msg);
      return true;
    },
  } as WorkerPerf;
  for (const name of ["task", "count", "setDescribe", "setContext", "stop"] as const) {
    (perf as unknown as Record<string, unknown>)[name] = later(name);
  }
  return perf;
}
