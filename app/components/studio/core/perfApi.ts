/**
 * Main-thread frame registry, on-demand part (P0-03). Imported only by
 * `installPerf()` in `perfProbe.ts`, so it is never requested without `?perf`.
 *
 * It replays the events the synchronous part queued before it arrived (loop
 * probe calls with their timestamps, contexts, listeners, worker messages),
 * gives the probes already handed out their real methods (`perfLoop.ts`),
 * then handles events live, and adds `snapshot`, `reset`, `sync` and `debug`
 * to `window.__perf`.
 */

import { getClientGpuTier } from "../gpuTier";
import type { ContextStats, LoopStatsJson, PerfBatch, Thread } from "./perfCore";
import { beginTick, createLoopStats, createProbe, recordTick, resetLoopStats, setLoopActive } from "./perfLoop";
import { ContextTracker, loopToJson, type AnyCanvas } from "./perfContexts";
import { PERF_MODE, perfState, type PerfEvent, type WorkerRecord } from "./perfProbe";

const S = perfState;
let tracker: ContextTracker;
let syncMissing: Thread[] = [];
const loaf = { count: 0, maxMs: 0 };
/** Overlay mode only: [end, duration] of long animation frames, for the panel's "last 5 s" figure. */
let loafRecent: [number, number][] | null = PERF_MODE === "overlay" ? [] : null;
/** Worst long animation frame that ended within the last `windowMs`, or null (overlay mode). */
function recentLoafMs(windowMs: number): number | null {
  const now = performance.now();
  if (!loafRecent) return null;
  loafRecent = loafRecent.filter(([end]) => now - end <= windowMs);
  return loafRecent.length ? Math.max(...loafRecent.map(([, ms]) => ms)) : null;
}
/** Live listeners by `"<type>|<passive>|<target>"` (added − removed). */
const listenerCounts: Record<string, number> = {};
const listenerIds = new WeakMap<object, number>();
let nextListenerId = 1;
const registrations = new WeakMap<object, Map<string, string>>();

function listenNative(target: object, type: string, fn: () => void) {
  S.nativeAdd?.call(target as EventTarget, type, fn);
}

function targetKind(target: unknown): string {
  if (target === globalThis) return "window";
  if (typeof Document !== "undefined" && target instanceof Document) return "document";
  if (typeof Element !== "undefined" && target instanceof Element) return "element";
  return "other";
}

/** Same target + type + capture + listener is one registration, as in the DOM. */
function regKeyOf(type: string, listener: object, options: unknown) {
  const capture =
    typeof options === "boolean" ? options : Boolean((options as { capture?: boolean } | null)?.capture);
  let id = listenerIds.get(listener);
  if (id === undefined) {
    id = nextListenerId++;
    listenerIds.set(listener, id);
  }
  return `${type}|${capture}|${id}`;
}

/**
 * React DOM's root event delegation: the bound dispatchers it adds to its root
 * container (here `document`) after marking it `_reactListening<random>`.
 * Whether they are added before or after `installPerf()` wraps
 * `addEventListener` varies between loads (the Studio chunk may be evaluated
 * before or after `hydrateRoot`), so they are never counted: the listener
 * counts hold every other listener added after `installPerf()` (P0-03
 * follow-up 2), the same on every load.
 */
const reactRoots = new WeakMap<object, boolean>();
function isReactRootListener(target: object, listener: object): boolean {
  if (typeof listener !== "function" || !listener.name.startsWith("bound ")) return false;
  let marked = reactRoots.get(target);
  if (!marked) {
    marked = Object.keys(target).some((k) => k.startsWith("_reactListening"));
    if (marked) reactRoots.set(target, true);
  }
  return marked;
}

function onListener(added: boolean, target: object, type: string, listener: object, options: unknown) {
  if (isReactRootListener(target, listener)) return;
  const regKey = regKeyOf(type, listener, options);
  let regs = registrations.get(target);
  if (added) {
    if (!regs) {
      regs = new Map();
      registrations.set(target, regs);
    }
    if (regs.has(regKey)) return;
    const passiveOpt =
      typeof options === "object" && options !== null ? (options as { passive?: unknown }).passive : undefined;
    const passive = typeof passiveOpt === "boolean" ? String(passiveOpt) : "default";
    const key = `${type}|${passive}|${targetKind(target)}`;
    regs.set(regKey, key);
    listenerCounts[key] = (listenerCounts[key] ?? 0) + 1;
    return;
  }
  const key = regs?.get(regKey);
  if (regs && key !== undefined) {
    regs.delete(regKey);
    listenerCounts[key] = (listenerCounts[key] ?? 0) - 1;
  }
}

/**
 * Reset epoch per worker: `reset()` increments it and sends it in `perfReset`;
 * the worker stamps every later batch with it. A batch with an older epoch was
 * already in flight when `reset()` ran: it is dropped (counted in
 * `snapshot().staleBatches`), so `reset()` alone is reliable.
 */
const epochs = new WeakMap<WorkerRecord, number>();
let staleBatches = 0;
const epochOf = (record: WorkerRecord) => epochs.get(record) ?? 0;
/** Workers whose registry has loaded (any batch arrived). Only these are flushed. */
const reporting = new WeakSet<WorkerRecord>();

function onWorkerMessage(record: WorkerRecord, data: { type?: string; batch?: PerfBatch } | null) {
  const type = data?.type;
  if (type === "perf" && data?.batch) reporting.add(record);
  if (type === "perf" && data?.batch && (data.batch.epoch ?? 0) !== epochOf(record)) {
    staleBatches++;
  } else if (type === "perf" && data?.batch) {
    record.latest = data.batch;
    record.receivedAtMs = performance.now();
    if (data.batch.reason === "timer") {
      record.timerSentAt.push(data.batch.sentAtMs);
      if (record.timerSentAt.length > 8) record.timerSentAt.shift();
    }
  }
  if (type === "perf" || type === "debugState" || type === "debugLoseContext") {
    const waiters = record.waiters;
    record.waiters = [];
    for (const w of waiters) w(type, data);
  }
}

function handle(event: PerfEvent) {
  try {
    switch (event[0]) {
      case "c":
        tracker.see(event[1] as AnyCanvas, event[2] as string, event[3] as object);
        break;
      case "a":
      case "r":
        onListener(event[0] === "a", event[1] as object, event[2] as string, event[3] as object, event[4]);
        break;
      case "m":
        onWorkerMessage(event[1] as WorkerRecord, event[2] as { type?: string; batch?: PerfBatch } | null);
        break;
      case "p": {
        // Give the probe handed out by `loopProbe` its real methods, in place.
        const key = event[1] as { id: string; layer: string };
        const stats = createLoopStats({ id: key.id, layer: key.layer, thread: "main" });
        S.loops.set(key.id, stats);
        const probe = S.probes.get(key.id);
        if (probe) Object.assign(probe, createProbe(stats));
        break;
      }
      case "b":
      case "e":
      case "s": {
        const stats = S.loops.get(event[1] as string);
        const t = event[2] as number;
        const args = event[3] as unknown[];
        if (!stats) break;
        if (event[0] === "b") beginTick(stats, t);
        else if (event[0] === "e") recordTick(stats, args[0] as number, t, args[1] as boolean);
        else setLoopActive(stats, args[0] as boolean, t);
        break;
      }
    }
  } catch {
    // Counting must never break the page.
  }
}

// ---------------------------------------------------------------------------
// API

function liveRecords(): WorkerRecord[] {
  return S.workers.filter((r) => !r.terminated);
}

/** Wait for a reply from a worker that `match` accepts, or time out (resolves `undefined`). */
function waitFor(
  record: WorkerRecord,
  match: (type: string, data: unknown) => boolean,
  timeoutMs: number
): Promise<unknown> {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      done = true;
      resolve(undefined);
    }, timeoutMs);
    const waiter = (type: string, data: unknown) => {
      if (done) return;
      if (!match(type, data)) {
        record.waiters.push(waiter);
        return;
      }
      done = true;
      clearTimeout(timer);
      resolve(data ?? null);
    };
    record.waiters.push(waiter);
  });
}

/**
 * Asks every live worker for a fresh batch and waits up to 1 s for each.
 * `syncMissing` then lists the threads that did not answer, including every
 * thread whose registry has not loaded (not flushed: a flush would only be
 * queued there). Only live workers are asked: a worker that has ended (the
 * mineral worker, after its synthesis) is not in `syncMissing`; it stays in
 * `snapshot().workers` with `terminated: true` and its last batch, so
 * `syncMissing` is always a subset of the non-terminated threads in `workers`.
 */
function sync(): Promise<void> {
  return Promise.all(
    liveRecords().map(async (record) => {
      if (!reporting.has(record)) return record.thread;
      const epoch = epochOf(record);
      const reply = waitFor(
        record,
        (type, data) => {
          const batch = (data as { batch?: PerfBatch })?.batch;
          return type === "perf" && batch?.reason === "flush" && (batch.epoch ?? 0) === epoch;
        },
        1000
      );
      record.worker.postMessage({ type: "perfFlush" });
      return (await reply) === undefined ? record.thread : null;
    })
  ).then((missing) => {
    syncMissing = missing.filter((t): t is Thread => t !== null);
  });
}

function reset(): void {
  const now = performance.now();
  for (const s of S.loops.values()) resetLoopStats(s, now);
  S.counters = {};
  S.marks = [];
  S.tasks = [];
  loaf.count = 0;
  loaf.maxMs = 0;
  if (loafRecent) loafRecent = [];
  for (const record of S.workers) {
    record.latest = null;
    record.timerSentAt = [];
    if (record.terminated) continue;
    const epoch = epochOf(record) + 1;
    epochs.set(record, epoch);
    record.worker.postMessage({ type: "perfReset", epoch });
  }
}

async function debug(thread: Thread, what: "state" | "loseContext"): Promise<unknown> {
  const record = [...liveRecords()].reverse().find((r) => r.thread === thread);
  if (!record) throw new Error(`no live worker for thread "${thread}"`);
  const type = what === "state" ? "debugState" : "debugLoseContext";
  const reply = waitFor(record, (t) => t === type, 2000);
  record.worker.postMessage({ type });
  const data = (await reply) as { state?: unknown; ok?: boolean } | undefined;
  if (data === undefined) throw new Error(`worker "${thread}" did not answer ${type}`);
  return what === "state" ? data.state : { ok: data.ok };
}

function cssAnimationStats() {
  let running = 0;
  let paused = 0;
  const names = new Set<string>();
  try {
    for (const a of document.getAnimations()) {
      if (a.playState === "running") running++;
      else if (a.playState === "paused") paused++;
      const name = (a as Animation & { animationName?: string }).animationName;
      if (name) names.add(name);
    }
  } catch {
    // getAnimations unavailable.
  }
  return { running, paused, names: Array.from(names).sort() };
}

function snapshot() {
  const now = performance.now();
  const loops: LoopStatsJson[] = Array.from(S.loops.values(), loopToJson);
  const workers: Partial<
    Record<
      Thread,
      {
        ageMs: number | null;
        batch: PerfBatch | null;
        timerSentAt: number[];
        terminated: boolean;
        /** The registry chunk has loaded in this worker (a batch arrived). */
        loaded: boolean;
        /** Time the registry's load blocked the worker thread, ms (`PerfBatch.registryBlockMs`). */
        registryBlockMs: number | null;
      }
    >
  > = {};
  const perThread: Partial<Record<Thread, ContextStats>> = {};
  const mainContexts = tracker.stats();
  const canvases: { id: string; thread: Thread; kind: string; w: number; h: number; pixels: number }[] = [];
  let liveWebgl = 0;
  let live2d = 0;
  let canvasPixels = 0;

  const addContexts = (thread: Thread, stats: ContextStats) => {
    liveWebgl += stats.live.webgl + stats.live.webgl2;
    live2d += stats.live["2d"];
    for (const c of stats.canvases) {
      const pixels = c.w * c.h;
      canvases.push({ id: c.id, thread, kind: c.kind, w: c.w, h: c.h, pixels });
      if (!c.kind.endsWith("(lost)")) canvasPixels += pixels;
    }
  };
  addContexts("main", mainContexts);

  // One record per thread: a live worker first, then the most recent batch.
  // A terminated worker (the mineral worker ends after synthesis) keeps its
  // last batch here, but its contexts no longer count as live.
  const byThread = new Map<Thread, WorkerRecord>();
  for (const record of S.workers) {
    const prev = byThread.get(record.thread);
    const better =
      !prev ||
      (prev.terminated && !record.terminated) ||
      (prev.terminated === record.terminated && record.receivedAtMs >= prev.receivedAtMs);
    if (better) byThread.set(record.thread, record);
  }
  const mergedCounters: Record<string, number> = { ...S.counters };
  const allTasks = [...S.tasks];
  for (const [thread, record] of byThread) {
    const batch = record.latest;
    workers[thread] = {
      ageMs: batch ? now - record.receivedAtMs : null,
      batch,
      timerSentAt: record.timerSentAt.slice(),
      terminated: record.terminated,
      loaded: reporting.has(record),
      registryBlockMs: batch?.registryBlockMs ?? null,
    };
    if (!batch) continue;
    loops.push(...batch.loops);
    perThread[thread] = batch.contexts;
    if (!record.terminated) addContexts(thread, batch.contexts);
    for (const [name, n] of Object.entries(batch.counters)) {
      mergedCounters[`${thread}:${name}`] = n;
    }
    allTasks.push(...batch.tasks);
  }

  return {
    mode: PERF_MODE,
    at: now,
    tier: getClientGpuTier(),
    renderer: tracker.renderer,
    loops,
    workers,
    contexts: { main: mainContexts, perThread },
    canvases,
    totals: { liveWebgl, live2d, canvasPixels },
    observers: {
      io: { ...S.io, live: S.io.created - S.io.disconnected },
      ro: { ...S.ro, live: S.ro.created - S.ro.disconnected },
    },
    listeners: { ...listenerCounts },
    loaf: { ...loaf },
    /**
     * Read when accessed: `document.getAnimations()` brings style up to date,
     * which costs a style recalculation while the page is still loading. The
     * overlay's 1 Hz snapshot never reads it (P0-04 follow-up).
     */
    get cssAnimations() {
      return cssAnimationStats();
    },
    marks: S.marks.slice(),
    counters: mergedCounters,
    tasks: allTasks,
    syncMissing: syncMissing.slice(),
    /** Worker batches dropped because they predate the last `reset()`. */
    staleBatches,
    /** Events lost because the pre-load queue was full (0 in practice). */
    queueDropped: S.queueDropped,
  };
}

function observeLoaf() {
  try {
    if (!PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) return;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        loaf.count++;
        if (entry.duration > loaf.maxMs) loaf.maxMs = entry.duration;
        if (loafRecent) {
          const end = entry.startTime + entry.duration;
          loafRecent = loafRecent.filter(([e]) => end - e <= 60_000);
          loafRecent.push([end, entry.duration]);
        }
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // LoAF unsupported.
  }
}

export type PerfSnapshot = ReturnType<typeof snapshot>;

/** `window.__perf` once this module has loaded. */
export interface PerfApi {
  mode: string;
  ready: Promise<void>;
  mark(name: string): void;
  count(name: string, n?: number): void;
  snapshot(): PerfSnapshot;
  reset(): void;
  sync(): Promise<void>;
  debug: typeof debug;
}

/** Called once by `installPerf()` when this module arrives. */
export function startPerfApi(api: Record<string, unknown>): void {
  tracker = new ContextTracker("main-", listenNative);
  const queued = S.queue;
  S.queue = [];
  for (const event of queued) handle(event);
  S.emit = handle;
  observeLoaf(); // buffered: entries from before this point are included
  Object.assign(api, { snapshot, reset, sync, debug });
  // P0-04: the diagnostics overlay, only with `?perf` (never `?perf=headless`), after DOMContentLoaded.
  if (PERF_MODE === "overlay") {
    const mount = () =>
      void import("./perfOverlay").then(
        (m) => m.mountPerfOverlay(api as unknown as PerfApi, recentLoafMs),
        (cause) => console.warn("[perf] perfOverlay failed to load", cause)
      );
    if (document.readyState === "loading") listenNative(document, "DOMContentLoaded", mount);
    else mount();
  }
}
