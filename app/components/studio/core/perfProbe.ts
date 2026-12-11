/**
 * Main-thread frame registry (P0-03).
 *
 * Off unless the page URL carries `?perf` (`?perf`, `?perf=1` → "overlay";
 * `?perf=headless` → "headless"). When off: no `window.__perf`, nothing is
 * wrapped, no observer is created, no message is posted, and `loopProbe`
 * returns the frozen `NOOP_PROBE`.
 *
 * Never import this module from a worker file. Engines that run in a worker
 * and on the main thread receive `loopProbe` as a `LoopProbeFactory`.
 */

import { getClientGpuTier } from "../gpuTier";
import {
  ContextTracker,
  createLoopStats,
  createProbe,
  loopToJson,
  NOOP_PROBE,
  resetLoopStats,
  type ContextStats,
  type LoopKey,
  type LoopProbe,
  type LoopStats,
  type LoopStatsJson,
  type PerfBatch,
  type TaskStats,
  type Thread,
} from "./perfCore";

export type PerfMode = "off" | "overlay" | "headless";

function readMode(): PerfMode {
  // Runtime worker check, never `typeof window` (AGENTS.md invariant 1).
  const inWorker =
    typeof self !== "undefined" &&
    typeof WorkerGlobalScope !== "undefined" &&
    self instanceof WorkerGlobalScope;
  if (inWorker) return "off";
  let search = "";
  try {
    search = (globalThis as { location?: { search?: string } }).location?.search ?? "";
  } catch {
    return "off";
  }
  if (!search) return "off";
  const params = new URLSearchParams(search);
  if (!params.has("perf")) return "off";
  return params.get("perf") === "headless" ? "headless" : "overlay";
}

export const PERF_MODE: PerfMode = readMode();
export const PERF = PERF_MODE !== "off";

// ---------------------------------------------------------------------------
// State (populated only when PERF)

type WorkerRecord = {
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

const mainLoops = new Map<string, LoopStats>();
const mainProbes = new Map<string, LoopProbe>();
const workerRecords: WorkerRecord[] = [];
let counters: Record<string, number> = {};
let marks: { name: string; t: number }[] = [];
let tasks: TaskStats[] = [];
let syncMissing: Thread[] = [];
const observerCounts = {
  io: { created: 0, disconnected: 0 },
  ro: { created: 0, disconnected: 0 },
};
const listenerCounts: Record<string, number> = {};
const loaf = { count: 0, maxMs: 0 };
let tracker: ContextTracker | null = null;
let installed = false;
let resolveReady: (() => void) | null = null;
const readyPromise: Promise<void> | null = PERF
  ? new Promise<void>((resolve) => {
      resolveReady = resolve;
    })
  : null;

/** The unwrapped listener methods, for the registry's own listeners. */
const nativeAdd: EventTarget["addEventListener"] | null =
  typeof EventTarget !== "undefined" ? EventTarget.prototype.addEventListener : null;

function listenNative(target: object, type: string, fn: (event: never) => void) {
  nativeAdd?.call(target as EventTarget, type, fn as EventListener);
}

// ---------------------------------------------------------------------------
// Public API

export function loopProbe(key: Omit<LoopKey, "thread">): LoopProbe {
  if (!PERF) return NOOP_PROBE;
  const existing = mainProbes.get(key.id);
  if (existing) return existing;
  const stats = createLoopStats({ id: key.id, layer: key.layer, thread: "main" });
  mainLoops.set(key.id, stats);
  const probe = createProbe(stats);
  mainProbes.set(key.id, probe);
  return probe;
}

/** One-shot main-thread work (bakes, context setup). No-op when off. */
export function task(id: string, ms: number): void {
  if (!PERF) return;
  tasks.push({ id, ms });
}

/** Named counter on the main thread. No-op when off. */
export function count(name: string, n = 1): void {
  if (!PERF) return;
  counters[name] = (counters[name] ?? 0) + n;
}

export function mark(name: string): void {
  if (!PERF) return;
  marks.push({ name, t: performance.now() });
  count(`mark:${name}`);
}

/** Resolves `__perf.ready`. Called when the Hero particles settle. */
export function markReady(): void {
  resolveReady?.();
}

export function attachWorker(worker: Worker, thread: Thread, layer: string): void {
  if (!PERF) return;
  if (workerRecords.some((r) => r.worker === worker)) return;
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
  workerRecords.push(record);
  // Never assign `onmessage`: the bridges own it.
  listenNative(worker, "message", (event: MessageEvent) => {
    const data = event.data as { type?: string; batch?: PerfBatch } | null;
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
  });
  const terminate = worker.terminate;
  worker.terminate = function (this: Worker) {
    record.terminated = true;
    return terminate.call(this);
  };
}

// ---------------------------------------------------------------------------
// Snapshot

function liveRecords(): WorkerRecord[] {
  return workerRecords.filter((r) => !r.terminated);
}

/** Wait for a reply of `type` from a worker, or time out. */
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
  const records = liveRecords();
  return Promise.all(
    records.map(async (record) => {
      const reply = waitFor(
        record,
        (type, data) =>
          type === "perf" && (data as { batch?: PerfBatch })?.batch?.reason === "flush",
        1000
      );
      record.worker.postMessage({ type: "perfFlush" });
      const result = await reply;
      return result === undefined ? record.thread : null;
    })
  ).then((missing) => {
    syncMissing = missing.filter((t): t is Thread => t !== null);
  });
}

function reset(): void {
  for (const s of mainLoops.values()) resetLoopStats(s);
  counters = {};
  marks = [];
  tasks = [];
  loaf.count = 0;
  loaf.maxMs = 0;
  for (const record of workerRecords) {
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
  const loops: LoopStatsJson[] = Array.from(mainLoops.values(), loopToJson);
  const workers: Partial<
    Record<
      Thread,
      { ageMs: number | null; batch: PerfBatch | null; timerSentAt: number[]; terminated: boolean }
    >
  > = {};
  const perThread: Partial<Record<Thread, ContextStats>> = {};
  const mainContexts = tracker ? tracker.stats() : null;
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
  if (mainContexts) addContexts("main", mainContexts);

  // One record per thread: a live worker first, then the most recent batch.
  // A terminated worker (the mineral worker ends after synthesis) keeps its
  // last batch here, but its contexts no longer count as live.
  const byThread = new Map<Thread, WorkerRecord>();
  for (const record of workerRecords) {
    const prev = byThread.get(record.thread);
    const better =
      !prev ||
      (prev.terminated && !record.terminated) ||
      (prev.terminated === record.terminated && record.receivedAtMs >= prev.receivedAtMs);
    if (better) byThread.set(record.thread, record);
  }
  const mergedCounters: Record<string, number> = { ...counters };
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
  }
  const allTasks = [...tasks];
  for (const record of byThread.values()) {
    if (record.latest) for (const t of record.latest.tasks) allTasks.push(t);
  }
  const listeners: Record<string, number> = { ...listenerCounts };

  return {
    mode: PERF_MODE,
    at: now,
    tier: getClientGpuTier(),
    renderer: tracker?.renderer ?? null,
    loops,
    workers,
    contexts: { main: mainContexts, perThread },
    canvases,
    totals: { liveWebgl, live2d, canvasPixels },
    observers: {
      io: { ...observerCounts.io, live: observerCounts.io.created - observerCounts.io.disconnected },
      ro: { ...observerCounts.ro, live: observerCounts.ro.created - observerCounts.ro.disconnected },
    },
    listeners,
    loaf: { ...loaf },
    cssAnimations: cssAnimationStats(),
    marks: marks.slice(),
    counters: mergedCounters,
    tasks: allTasks,
    syncMissing: syncMissing.slice(),
  };
}

// ---------------------------------------------------------------------------
// Install

function targetKind(target: unknown): string {
  if (target === globalThis) return "window";
  if (typeof Document !== "undefined" && target instanceof Document) return "document";
  if (typeof Element !== "undefined" && target instanceof Element) return "element";
  return "other";
}

function wrapListeners() {
  const proto = EventTarget.prototype;
  const add = proto.addEventListener;
  const remove = proto.removeEventListener;
  const listenerIds = new WeakMap<object, number>();
  let nextListenerId = 1;
  const registrations = new WeakMap<object, Map<string, string>>();

  const regKeyOf = (type: string, listener: object, options: unknown) => {
    const capture =
      typeof options === "boolean" ? options : Boolean((options as { capture?: boolean } | null)?.capture);
    let id = listenerIds.get(listener);
    if (id === undefined) {
      id = nextListenerId++;
      listenerIds.set(listener, id);
    }
    return `${type}|${capture}|${id}`;
  };

  proto.addEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions
  ) {
    try {
      if (listener) {
        const passiveOpt =
          typeof options === "object" && options !== null ? options.passive : undefined;
        const passive = typeof passiveOpt === "boolean" ? String(passiveOpt) : "default";
        const key = `${type}|${passive}|${targetKind(this)}`;
        const regKey = regKeyOf(type, listener, options);
        let regs = registrations.get(this);
        if (!regs) {
          regs = new Map();
          registrations.set(this, regs);
        }
        if (!regs.has(regKey)) {
          regs.set(regKey, key);
          listenerCounts[key] = (listenerCounts[key] ?? 0) + 1;
        }
      }
    } catch {
      // Counting must never break the page.
    }
    return add.call(this, type, listener, options);
  };

  proto.removeEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions
  ) {
    try {
      if (listener) {
        const regs = registrations.get(this);
        const regKey = regKeyOf(type, listener, options);
        const key = regs?.get(regKey);
        if (regs && key !== undefined) {
          regs.delete(regKey);
          listenerCounts[key] = (listenerCounts[key] ?? 0) - 1;
        }
      }
    } catch {
      // Counting must never break the page.
    }
    return remove.call(this, type, listener, options);
  };
}

function wrapObservers() {
  const g = globalThis as unknown as Record<string, unknown>;
  const wrap = (name: "IntersectionObserver" | "ResizeObserver", counts: { created: number; disconnected: number }) => {
    const Original = g[name] as (new (...args: never[]) => { disconnect(): void }) | undefined;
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
  };
  wrap("IntersectionObserver", observerCounts.io);
  wrap("ResizeObserver", observerCounts.ro);
}

function observeLoaf() {
  try {
    if (!PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) return;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        loaf.count++;
        if (entry.duration > loaf.maxMs) loaf.maxMs = entry.duration;
      }
    });
    observer.observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // LoAF unsupported.
  }
}

/** Installs the registry. Called once from `StudioSite.tsx` when `PERF`. */
export function installPerf(): void {
  if (!PERF || installed) return;
  installed = true;

  tracker = new ContextTracker("main-", (target, type, fn) => listenNative(target, type, fn));
  tracker.wrap(
    typeof HTMLCanvasElement !== "undefined"
      ? (HTMLCanvasElement.prototype as unknown as Parameters<ContextTracker["wrap"]>[0])
      : undefined
  );
  tracker.wrap(
    typeof OffscreenCanvas !== "undefined"
      ? (OffscreenCanvas.prototype as unknown as Parameters<ContextTracker["wrap"]>[0])
      : undefined
  );
  wrapObservers();
  wrapListeners();
  observeLoaf();

  const api = {
    mode: PERF_MODE,
    ready: readyPromise,
    snapshot,
    reset,
    mark,
    count: (name: string, n?: number) => count(name, n),
    sync,
    debug,
  };
  Object.defineProperty(globalThis, "__perf", {
    value: api,
    enumerable: false,
    configurable: true,
    writable: false,
  });
}
