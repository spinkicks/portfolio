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
 * `perfWorkerApi.ts` without blocking the worker's start-up (see `load`), which
 * replays the queue in order, gives the probes already handed out their real
 * methods, and serves every later call.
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
  /**
   * Starts the registry load now if it has not started, and resolves once it
   * has loaded (the queued calls are replayed, a queued flush is answered) or
   * failed. A worker terminated right after a flush (the mineral worker) posts
   * its last message after this.
   */
  loaded(): Promise<void>;
}

/** The registry `perfWorkerApi.ts` builds: `WorkerPerf` plus the context sink of the wrap. */
export interface WorkerPerfImpl extends Omit<WorkerPerf, "loaded"> {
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
  /** `null` once replayed, or after the load failed or timed out. */
  q: unknown[][] | null;
  dropped: number;
  /** `performance.now()` just before the blocking `importScripts` of the registry chunk. */
  blockAt?: number;
  impl?: WorkerPerfImpl;
}

/** A registry chunk that has not arrived this long after its request is given up (P0-03 follow-up 2). */
const WORKER_LOAD_TIMEOUT_MS = 10_000;

/** The registry load starts this long after creation (or at the first registry message). */
const LOAD_AFTER_MS = 1000;

type AnyFn = (...args: unknown[]) => unknown;

export function createWorkerPerf(thread: Thread, post: (m: unknown) => void): WorkerPerf {
  const g = globalThis as unknown as { importScripts?: AnyFn };
  const s: WorkerPerfShell = { thread, post, q: [], dropped: 0 };

  // Turbopack loads a chunk in a worker only with `importScripts`, which blocks
  // the worker until the chunk has arrived and run. So the load is split:
  // `import()` is called with `importScripts` replaced by a recorder, which
  // gives the chunk URLs the bundler's own loader asks for; those are fetched
  // asynchronously (filling the HTTP cache), and only then does the real
  // `importScripts` run them, from the cache. Fetched text is never evaluated
  // by this code. It starts LOAD_AFTER_MS after creation (the worker has
  // started) or at the first registry message (the mineral worker flushes at
  // once), outside any frame. `perfWorkerApi.ts` records the blocked time.
  // Without an answer in WORKER_LOAD_TIMEOUT_MS nothing is run: the queue is
  // dropped, one warning names the cause, the thread stays in `syncMissing`.
  let loading: Promise<void> | undefined;
  const load = () => {
    if (loading) return loading;
    const urls: string[] = [];
    const run = g.importScripts;
    g.importScripts = (...u: unknown[]) => void urls.push(...(u as string[]));
    const api = import("./perfWorkerApi");
    g.importScripts = run;
    return (loading = Promise.all(
      urls.map((u) => fetch(u, { signal: AbortSignal.timeout(WORKER_LOAD_TIMEOUT_MS) }).then((r) => r.blob()))
    )
      .then(() => {
        // The bundler pairs each chunk with the URL pushed last: run them in reverse.
        if (urls[0]) {
          s.blockAt = performance.now();
          run!(...urls.reverse());
        }
        return api;
      })
      .then(
        (m) => m.startWorkerPerf(s),
        (error) => {
          s.q = null;
          console.warn("[perf] perfWorkerApi failed to load", thread, String(error));
        }
      ));
  };
  setTimeout(load, LOAD_AFTER_MS);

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
      // perfFlush, perfReset, debugState, debugLoseContext; no worker message type starts so.
      if (!/^(perf|debug)[A-Z]/.test((msg as { type?: string } | null)?.type as string)) return false;
      load();
      handle(msg);
      return true;
    },
    loaded: load,
  } as WorkerPerf;
  for (const name of ["task", "count", "setDescribe", "setContext", "stop"] as const) {
    (perf as unknown as Record<string, unknown>)[name] = later(name);
  }
  return perf;
}
