/**
 * Worker-side frame registry, on-demand part (P0-03). Imported only by
 * `createWorkerPerf()` in `perfWorker.ts`, which runs only when the worker's
 * init message carried `perf: true`; a normal visit never requests it.
 *
 * It replays the calls the synchronous shell queued (probes, ticks with their
 * original timestamps, contexts, tasks, counters, messages), then serves them
 * directly: the shell forwards every call to the registry built here.
 */

import { ContextTracker, loopToJson, type AnyCanvas } from "./perfContexts";
import type { LoopProbe, LoopStats, PerfBatch, TaskStats } from "./perfCore";
import {
  beginTick,
  createLoopStats,
  createProbe,
  recordTick,
  resetLoopStats,
  setLoopActive,
} from "./perfLoop";
import type { WorkerPerfImpl, WorkerPerfShell } from "./perfWorker";

const BATCH_INTERVAL_MS = 500;
const RESTORE_AFTER_MS = 500;

type LoseExt = { loseContext(): void; restoreContext(): void };
type GlLike = { getExtension(name: string): unknown; isContextLost?: () => boolean };

/** Called once by the shell when this module arrives. */
export function startWorkerPerf(shell: WorkerPerfShell): void {
  // From just before the shell's `importScripts` of this chunk to here: the
  // time the registry load blocked this worker (P0-03 follow-up 2).
  const startMs = performance.now();
  const registryBlockMs = shell.blockAt === undefined ? null : startMs - shell.blockAt;
  let registryReplayMs = 0;
  const { thread, post } = shell;
  const loops = new Map<string, LoopStats>();
  const probes = new Map<string, LoopProbe>();
  let tasks: TaskStats[] = [];
  let counters: Record<string, number> = {};
  let describe: (() => object) | null = null;
  let explicitGl: GlLike | null = null;
  let version = 0;
  let postedVersion = -1;
  let postedTicks = -1;
  let epoch = 0;
  /** While replaying: the queued call's time (`perfReset` resets as of then); else -1. */
  let replayAt = -1;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tracker = new ContextTracker(`${thread}-`, (target, type, fn) => {
    (target as { addEventListener?: (t: string, f: () => void) => void }).addEventListener?.(
      type,
      fn
    );
  });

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
    epoch,
    registryBlockMs,
    registryReplayMs,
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

  const currentGl = (): GlLike | null =>
    explicitGl ?? (tracker.firstWebgl() as GlLike | null);

  const loopsActive = () => {
    for (const s of loops.values()) if (s.active) return true;
    return false;
  };

  const statsOf = (key: { id: string; layer: string }): LoopStats => {
    let stats = loops.get(key.id);
    if (!stats) {
      stats = createLoopStats({ id: key.id, layer: key.layer, thread });
      loops.set(key.id, stats);
      version++;
    }
    return stats;
  };

  const perf: WorkerPerfImpl = {
    thread,
    loopProbe(key) {
      let probe = probes.get(key.id);
      if (!probe) {
        probe = createProbe(statsOf(key));
        probes.set(key.id, probe);
      }
      return probe;
    },
    see(canvas, type, ctx) {
      tracker.see(canvas as AnyCanvas, type, ctx);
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
        const next = (msg as { epoch?: unknown }).epoch;
        epoch = typeof next === "number" ? next : epoch + 1;
        const at = replayAt >= 0 ? replayAt : performance.now();
        for (const s of loops.values()) resetLoopStats(s, at);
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

  // Replay what the shell queued, in order, with the original timestamps.
  const queued = shell.q ?? [];
  shell.q = null;
  const statsByProbe = new Map<unknown, LoopStats>();
  for (const [t, name, args, probe] of queued as [number, string, unknown[], LoopProbe | undefined][]) {
    replayAt = t;
    try {
      if (name === "p") {
        // A probe handed out before this module arrived gets its real methods in place.
        const key = args[0] as { id: string; layer: string };
        Object.assign(probe!, perf.loopProbe(key));
        statsByProbe.set(probe, loops.get(key.id)!);
        continue;
      }
      const stats = statsByProbe.get(probe);
      if (name === "b") beginTick(stats!, t);
      else if (name === "e") recordTick(stats!, args[0] as number, t, args[1] as boolean);
      else if (name === "s") setLoopActive(stats!, args[0] as boolean, t);
      else (perf[name as keyof WorkerPerfImpl] as (...a: unknown[]) => unknown)(...args);
    } catch {
      // Counting must never break the worker.
    }
  }
  replayAt = -1;
  if (shell.dropped > 0) perf.count("perf:queue-dropped", shell.dropped);
  shell.impl = perf;
  registryReplayMs = performance.now() - startMs;
  // A first batch at once: the main thread flushes only workers that have reported.
  send("load");
  schedule();
}
