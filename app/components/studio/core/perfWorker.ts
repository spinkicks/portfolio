/**
 * Worker-side frame registry (P0-03). Created only when a worker's init
 * message carried `perf: true`, so a normal visit never constructs it, never
 * wraps anything and never posts a message.
 *
 * Do not import `perfProbe.ts` here or in any worker file: engines that also
 * run on the main thread receive a `LoopProbeFactory` instead.
 */

import { ContextTracker, loopToJson } from "./perfContexts";
import {
  createLoopStats,
  createProbe,
  resetLoopStats,
  type LoopProbe,
  type LoopStats,
  type PerfBatch,
  type TaskStats,
  type Thread,
} from "./perfCore";

const BATCH_INTERVAL_MS = 500;
const RESTORE_AFTER_MS = 500;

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

type LoseExt = { loseContext(): void; restoreContext(): void };
type GlLike = { getExtension(name: string): unknown; isContextLost?: () => boolean };

export function createWorkerPerf(thread: Thread, post: (m: unknown) => void): WorkerPerf {
  const loops = new Map<string, LoopStats>();
  const probes = new Map<string, LoopProbe>();
  let tasks: TaskStats[] = [];
  let counters: Record<string, number> = {};
  let describe: (() => object) | null = null;
  let explicitGl: GlLike | null = null;
  let version = 0;
  let postedVersion = -1;
  let postedTicks = -1;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tracker = new ContextTracker(`${thread}-`, (target, type, fn) => {
    (target as { addEventListener?: (t: string, f: () => void) => void }).addEventListener?.(
      type,
      fn
    );
  });
  // Installed before the worker creates its context (call createWorkerPerf first in `init`).
  tracker.wrap(
    typeof OffscreenCanvas !== "undefined"
      ? (OffscreenCanvas.prototype as unknown as Parameters<ContextTracker["wrap"]>[0])
      : undefined
  );

  /** Cheap change signature: ticks, active flags and context loss. */
  const totalTicks = () => {
    let n = 0;
    for (const s of loops.values()) n += s.ticks * 2 + (s.active ? 1 : 0);
    for (const r of tracker.records) n += r.lost ? 7 : 3;
    return n;
  };

  const buildBatch = (reason: PerfBatch["reason"]): PerfBatch => ({
    thread,
    loops: Array.from(loops.values(), loopToJson),
    contexts: tracker.stats(),
    tasks: tasks.slice(),
    counters: { ...counters },
    sentAtMs: performance.now(),
    reason,
  });

  const send = (reason: PerfBatch["reason"]) => {
    postedVersion = version;
    postedTicks = totalTicks();
    post({ type: "perf", batch: buildBatch(reason) });
  };

  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => {
      timer = null;
      if (stopped) return;
      if (version !== postedVersion || totalTicks() !== postedTicks) send("timer");
      schedule();
    }, BATCH_INTERVAL_MS);
  };
  schedule();

  const currentGl = (): GlLike | null =>
    explicitGl ?? (tracker.firstWebgl() as GlLike | null);

  const loopsActive = () => {
    for (const s of loops.values()) if (s.active) return true;
    return false;
  };

  const perf: WorkerPerf = {
    thread,
    loopProbe(key) {
      const existing = probes.get(key.id);
      if (existing) return existing;
      const stats = createLoopStats({ id: key.id, layer: key.layer, thread });
      loops.set(key.id, stats);
      const probe = createProbe(stats);
      probes.set(key.id, probe);
      version++;
      return probe;
    },
    task(id, ms) {
      tasks.push({ id, ms });
      version++;
    },
    count(name, n = 1) {
      counters[name] = (counters[name] ?? 0) + n;
      version++;
    },
    setDescribe(fn) {
      describe = fn;
    },
    setContext(gl) {
      explicitGl = (gl as GlLike | null) ?? null;
    },
    handle(msg) {
      const type = (msg as { type?: unknown } | null)?.type;
      if (type === "perfFlush") {
        send("flush");
        return true;
      }
      if (type === "perfReset") {
        for (const s of loops.values()) resetLoopStats(s);
        tasks = [];
        counters = {};
        version++;
        return true;
      }
      if (type === "debugState") {
        perf.count("debug:state");
        let state: Record<string, unknown> = {
          thread,
          active: loopsActive(),
          loops: Array.from(loops.values(), (s) => ({ id: s.id, active: s.active, ticks: s.ticks })),
          canvases: tracker.stats().canvases,
        };
        try {
          if (describe) state = { ...state, ...describe() };
        } catch (error) {
          state.describeError = String(error);
        }
        post({ type: "debugState", state });
        return true;
      }
      if (type === "debugLoseContext") {
        perf.count("debug:loseContext");
        let ok = false;
        const gl = currentGl();
        try {
          const ext = gl?.getExtension("WEBGL_lose_context") as LoseExt | null | undefined;
          if (ext) {
            ext.loseContext();
            ok = true;
            setTimeout(() => {
              try {
                ext.restoreContext();
              } catch {
                // Already restored or the context is gone.
              }
            }, RESTORE_AFTER_MS);
          }
        } catch {
          ok = false;
        }
        post({ type: "debugLoseContext", ok });
        return true;
      }
      return false;
    },
    stop() {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
  return perf;
}
