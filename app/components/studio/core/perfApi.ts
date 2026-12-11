/**
 * Main-thread frame registry, on-demand part (P0-03). Imported only by
 * `installPerf()` in `perfProbe.ts`, so it is never requested without `?perf`.
 *
 * It replays the events the synchronous wraps queued before it arrived
 * (contexts, listeners, worker messages), then handles them live, and adds
 * `snapshot`, `reset`, `sync` and `debug` to `window.__perf`.
 */

import { getClientGpuTier } from "../gpuTier";
import { resetLoopStats, type ContextStats, type LoopStatsJson, type PerfBatch, type Thread } from "./perfCore";
import { ContextTracker, loopToJson, type AnyCanvas } from "./perfContexts";
import { PERF_MODE, perfState, type PerfEvent, type WorkerRecord } from "./perfProbe";

const S = perfState;
let tracker: ContextTracker;
let syncMissing: Thread[] = [];
const loaf = { count: 0, maxMs: 0 };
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

function onListener(added: boolean, target: object, type: string, listener: object, options: unknown) {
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

function onWorkerMessage(record: WorkerRecord, data: { type?: string; batch?: PerfBatch } | null) {
  const type = data?.type;
  if (type === "perf" && data?.batch) {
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

function sync(): Promise<void> {
  return Promise.all(
    liveRecords().map(async (record) => {
      const reply = waitFor(
        record,
        (type, data) =>
          type === "perf" && (data as { batch?: PerfBatch })?.batch?.reason === "flush",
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
  for (const s of S.loops.values()) resetLoopStats(s);
  S.counters = {};
  S.marks = [];
  S.tasks = [];
  loaf.count = 0;
  loaf.maxMs = 0;
  for (const record of S.workers) {
    record.latest = null;
    record.timerSentAt = [];
    if (!record.terminated) record.worker.postMessage({ type: "perfReset" });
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
      { ageMs: number | null; batch: PerfBatch | null; timerSentAt: number[]; terminated: boolean }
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
    cssAnimations: cssAnimationStats(),
    marks: S.marks.slice(),
    counters: mergedCounters,
    tasks: allTasks,
    syncMissing: syncMissing.slice(),
  };
}

function observeLoaf() {
  try {
    if (!PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) return;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        loaf.count++;
        if (entry.duration > loaf.maxMs) loaf.maxMs = entry.duration;
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // LoAF unsupported.
  }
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
}
