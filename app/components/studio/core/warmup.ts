/**
 * Warm-up scheduler: runs every pipeline's one-time work (texture synthesis and
 * upload, shader compile and link, canvas bakes, image decode) early, in idle
 * time, so none of it lands while the visitor is scrolling toward the section.
 *
 * Public API (module level, one scheduler per page):
 *
 *   registerWarmup(name, fn, order)  Register a warm-up. `fn(ctx)` does ALL of the
 *                                    pipeline's one-time work, keeps the results
 *                                    (so mounting or scrolling in later reuses them)
 *                                    and returns a promise that resolves when a
 *                                    first frame could be drawn with no further
 *                                    one-time cost. Idempotent by contract: calling
 *                                    it twice must not redo the work. `order` is
 *                                    the order the visitor reaches the pipeline
 *                                    (lowest first). Returns an unregister function.
 *   whenAllWarm()                    Promise that resolves (never rejects) once the
 *                                    scheduler has started and every registered or
 *                                    declared warm-up has settled (resolved, failed
 *                                    or timed out). The loader waits on this before
 *                                    revealing the page. Components that register
 *                                    after it resolved make the next call wait again.
 *   setWarmupFullSpeed(on)           Loader mode. On, the scheduler runs slices back to back
 *                                    (one task of FULL_SPEED_SLICE_MS right after another, a
 *                                    frame boundary between them when the page has gone
 *                                    without a frame for FRAME_GUARD_MS) instead of waiting
 *                                    for idle time, so everything is warm before the loading
 *                                    screen lets go. Off (the default, and after the loader),
 *                                    slices are idle-only and at most SLICE_MS.
 *   startWarmups()                   Begin now. Without it the scheduler starts by
 *                                    itself once the Hero intro has finished (the
 *                                    DAVID backdrop has faded in), on the first
 *                                    scroll, or after 10 s, whichever comes first.
 *                                    A loader that holds the Hero back until
 *                                    everything is warm must call this at once.
 *   declareWarmup(name)              Reserve a name before the component that owns
 *                                    the warm-up has loaded (a `next/dynamic`
 *                                    chunk), so `whenAllWarm()` cannot resolve
 *                                    without it. The later `registerWarmup` with the
 *                                    same name fulfils it; unfulfilled it expires.
 *   subscribeWarmup(cb) / getWarmupState()  Progress for a loading screen.
 *
 * What the scheduler guarantees to a warm-up function:
 *   - It is started (its first synchronous segment runs) inside an idle slice,
 *     never while a scroll is in motion, in ascending `order`.
 *   - `await ctx.checkpoint()` is the cooperative yield point: it returns at once
 *     while the current slice (at most SLICE_MS, about 4 ms, and never more than
 *     the idle time left before the next frame) has budget, and otherwise waits
 *     for the next idle slice. It also waits while a scroll is in motion (scroll,
 *     wheel or touchmove within the last 150 ms) and resumes after it. Put one
 *     between every step of main-thread work that costs about 1 ms or more.
 *   - `ctx.handoff()` says "the rest is off the main thread (a worker or the GPU
 *     process)"; the scheduler may then start the next warm-up while this one is
 *     still waiting. Otherwise warm-ups start one after another.
 *   - A rejection or a thrown error marks that warm-up failed; the others go on.
 *     A warm-up that has not settled after `timeoutMs` (90 s) is counted as
 *     settled (timed out) so the loader can never hang on one pipeline.
 *
 * Work that cannot be sliced (a single canvas call) is not helped by the
 * scheduler; split it, or move it to a worker.
 */

/** Longest main-thread slice handed to a warm-up. */
export const SLICE_MS = 4;
/** Longest main-thread slice in full-speed mode (the loading screen is up). */
export const FULL_SPEED_SLICE_MS = 5;
/** In full-speed mode, a slice waits for the next frame when none has run for this long. */
export const FRAME_GUARD_MS = 10;
/** A scroll is "in motion" for this long after its last scroll, wheel or touchmove event. */
export const SCROLL_QUIET_MS = 150;
/** A warm-up that has not settled by then stops holding `whenAllWarm()`. */
export const WARMUP_TIMEOUT_MS = 90_000;
/** Safety start when no Hero signal arrives. */
export const FALLBACK_START_MS = 10_000;
/** A declared name nobody registered stops holding `whenAllWarm()` after this long. */
export const DECLARE_EXPIRY_MS = 30_000;

export interface WarmupContext {
  readonly name: string;
  /** Cooperative yield point. See the file comment. */
  checkpoint(): Promise<void>;
  /** The remaining work is off the main thread: the next warm-up may start. */
  handoff(): void;
}

export type WarmupFn = (ctx: WarmupContext) => void | Promise<void>;

export type WarmupStatus =
  | "declared"
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "timeout"
  | "removed";

export interface WarmupState {
  started: boolean;
  /** Registered plus declared warm-ups still in the set. */
  total: number;
  /** Settled in any way. */
  settled: number;
  failed: string[];
  running: string[];
  allWarm: boolean;
  /** performance.now() when `allWarm` last became true, else null. */
  allWarmAt: number | null;
}

/**
 * Per warm-up measurement of the main-thread time between its checkpoints (one
 * "step"): how many steps ran and the longest one. Read by the measurement scripts
 * through `window.__warmup.steps()` (`?warmdebug`); a step longer than the slice
 * budget is a step that is too big to slice.
 */
export interface WarmupStepStats {
  steps: number;
  maxMs: number;
  over6ms: number;
}

/** Everything the scheduler needs from the platform; a fake one drives the unit tests. */
export interface WarmupEnv {
  now(): number;
  /** Calls `cb(budgetMs)` at the next moment the main thread has spare time. Returns a cancel function. */
  requestSlice(cb: (budgetMs: number) => void): () => void;
  /**
   * Full-speed mode: calls `cb(budgetMs)` as soon as possible (the next task, after a frame boundary
   * if the page has gone without a frame for too long), not in idle time. Without it full-speed mode
   * uses `requestSlice`.
   */
  requestFullSpeedSlice?(cb: (budgetMs: number) => void): () => void;
  /** One-shot timer. Returns a cancel function. */
  setTimer(cb: () => void, ms: number): () => void;
  /** `cb` is called on every scroll, wheel or touchmove event. Returns an unsubscribe function. */
  subscribeScroll(cb: () => void): () => void;
  warn?(message: string, error?: unknown): void;
}

export interface WarmupOptions {
  sliceMs?: number;
  fullSpeedSliceMs?: number;
  scrollQuietMs?: number;
  timeoutMs?: number;
  declareExpiryMs?: number;
}

interface Entry {
  name: string;
  fn: WarmupFn | null;
  order: number;
  seq: number;
  status: WarmupStatus;
  cancelTimeout: (() => void) | null;
  handoff: (() => void) | null;
  /** When the warm-up last resumed from a checkpoint (for the step statistics). */
  resumedAt: number;
  stats: WarmupStepStats;
}

interface Waiter {
  entry: Entry | null;
  order: number;
  seq: number;
  resolve: () => void;
}

const RESOLVED: Promise<void> = Promise.resolve();

export interface WarmupScheduler {
  registerWarmup(name: string, fn: WarmupFn, order: number): () => void;
  declareWarmup(name: string): void;
  startWarmups(): void;
  setFullSpeed(on: boolean): void;
  isFullSpeed(): boolean;
  whenAllWarm(): Promise<void>;
  subscribeWarmup(cb: (state: WarmupState) => void): () => void;
  getWarmupState(): WarmupState;
  getStepStats(): Record<string, WarmupStepStats>;
  /** True while a scroll is in motion (read by pipelines that run their own timers). */
  isScrolling(): boolean;
  dispose(): void;
}

export function createWarmupScheduler(
  env: WarmupEnv,
  options: WarmupOptions = {}
): WarmupScheduler {
  const sliceMs = options.sliceMs ?? SLICE_MS;
  const fullSliceMs = options.fullSpeedSliceMs ?? FULL_SPEED_SLICE_MS;
  const quietMs = options.scrollQuietMs ?? SCROLL_QUIET_MS;
  const timeoutMs = options.timeoutMs ?? WARMUP_TIMEOUT_MS;
  const declareExpiryMs = options.declareExpiryMs ?? DECLARE_EXPIRY_MS;

  const entries = new Map<string, Entry>();
  const waiters: Waiter[] = [];
  const listeners = new Set<(s: WarmupState) => void>();
  let seqCounter = 0;
  let started = false;
  let disposed = false;
  let lastScrollAt = -Infinity;
  let runnerActive = false;
  let fullSpeed = false;
  let allWarmAt: number | null = null;
  let allWarmWaiters: Array<() => void> = [];

  // The slice currently open: [sliceStart, sliceStart + sliceBudget).
  let sliceStart = -Infinity;
  let sliceBudget = 0;
  let sliceCloser: (() => void) | null = null;
  let cancelSliceRequest: (() => void) | null = null;
  let cancelQuietTimer: (() => void) | null = null;

  const unsubscribeScroll = env.subscribeScroll(() => {
    lastScrollAt = env.now();
  });

  const isScrolling = () => env.now() - lastScrollAt < quietMs;
  const sliceHasBudget = () => {
    const t = env.now();
    return t >= sliceStart && t - sliceStart < sliceBudget;
  };

  const settledStatus = (s: WarmupStatus) =>
    s === "done" || s === "failed" || s === "timeout" || s === "removed";

  const snapshot = (): WarmupState => {
    let total = 0;
    let settled = 0;
    const failed: string[] = [];
    const running: string[] = [];
    entries.forEach((e) => {
      if (e.status === "removed") return;
      total += 1;
      if (settledStatus(e.status)) settled += 1;
      if (e.status === "failed" || e.status === "timeout") failed.push(e.name);
      if (e.status === "running") running.push(e.name);
    });
    return {
      started,
      total,
      settled,
      failed,
      running,
      allWarm: started && settled === total,
      allWarmAt: started && settled === total ? allWarmAt : null,
    };
  };

  const emit = () => {
    const s = snapshot();
    if (s.allWarm && allWarmAt === null) {
      allWarmAt = env.now();
      s.allWarmAt = allWarmAt;
    } else if (!s.allWarm) {
      allWarmAt = null;
    }
    listeners.forEach((cb) => {
      try {
        cb(s);
      } catch {
        // A listener must not break the scheduler.
      }
    });
    if (s.allWarm && allWarmWaiters.length > 0) {
      const toWake = allWarmWaiters;
      allWarmWaiters = [];
      for (const w of toWake) w();
    }
  };

  const closeSlice = () => {
    sliceStart = -Infinity;
    sliceBudget = 0;
    sliceCloser = null;
  };

  // --- slices ----------------------------------------------------------------

  const nextWaiter = (): Waiter | null => {
    let bestIdx = -1;
    for (let i = 0; i < waiters.length; i++) {
      const w = waiters[i];
      if (bestIdx < 0) {
        bestIdx = i;
        continue;
      }
      const b = waiters[bestIdx];
      if (w.order < b.order || (w.order === b.order && w.seq < b.seq)) bestIdx = i;
    }
    if (bestIdx < 0) return null;
    return waiters.splice(bestIdx, 1)[0];
  };

  const pump = () => {
    if (disposed || waiters.length === 0) return;
    if (cancelSliceRequest || cancelQuietTimer) return;

    if (isScrolling()) {
      const wait = Math.max(1, quietMs - (env.now() - lastScrollAt) + 1);
      cancelQuietTimer = env.setTimer(() => {
        cancelQuietTimer = null;
        pump();
      }, wait);
      return;
    }

    const onSlice = (budgetMs: number) => {
      cancelSliceRequest = null;
      if (disposed) return;
      if (isScrolling()) {
        pump();
        return;
      }
      // Too little idle time before the next frame: wait for the next one.
      if (budgetMs < 0.75) {
        pump();
        return;
      }
      sliceStart = env.now();
      sliceBudget = Math.min(fullSpeed ? fullSliceMs : sliceMs, budgetMs);
      sliceCloser?.();
      sliceCloser = env.setTimer(closeSlice, 0);
      const w = nextWaiter();
      if (w) w.resolve();
      // More waiters (other warm-ups) are served by later slices.
      if (waiters.length > 0) pump();
    };
    cancelSliceRequest =
      fullSpeed && env.requestFullSpeedSlice
        ? env.requestFullSpeedSlice(onSlice)
        : env.requestSlice(onSlice);
  };

  const checkpoint = (entry: Entry | null): Promise<void> => {
    if (disposed) return RESOLVED;
    if (entry && entry.status === "removed") return RESOLVED;
    if (sliceHasBudget() && !isScrolling()) return RESOLVED;
    return new Promise<void>((resolve) => {
      waiters.push({
        entry,
        order: entry ? entry.order : Number.NEGATIVE_INFINITY,
        seq: seqCounter++,
        resolve,
      });
      pump();
    });
  };

  // --- running ---------------------------------------------------------------

  const settle = (entry: Entry, status: WarmupStatus, error?: unknown) => {
    if (settledStatus(entry.status)) return;
    entry.status = status;
    entry.cancelTimeout?.();
    entry.cancelTimeout = null;
    if (error !== undefined) {
      env.warn?.(`warm-up "${entry.name}" ${status}`, error);
    }
    // Let a runner still waiting on this entry go on.
    entry.handoff?.();
    // Free any checkpoints this entry is still waiting on.
    if (status === "removed" || status === "timeout") {
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].entry === entry) waiters.splice(i, 1)[0].resolve();
      }
    }
    emit();
  };

  const launch = (entry: Entry): Promise<void> =>
    new Promise<void>((resolveLaunch) => {
      const fn = entry.fn;
      if (!fn) {
        resolveLaunch();
        return;
      }
      entry.status = "running";
      let handedOff = false;
      entry.handoff = () => {
        if (handedOff) return;
        handedOff = true;
        resolveLaunch();
      };
      entry.cancelTimeout = env.setTimer(() => {
        settle(entry, "timeout", new Error(`not settled after ${timeoutMs} ms`));
      }, timeoutMs);
      emit();

      const ctx: WarmupContext = {
        name: entry.name,
        checkpoint: () => {
          // Time since the warm-up last resumed is the step it just ran.
          if (entry.resumedAt >= 0) {
            const step = env.now() - entry.resumedAt;
            entry.stats.steps += 1;
            if (step > entry.stats.maxMs) entry.stats.maxMs = step;
            if (step > 6) entry.stats.over6ms += 1;
          }
          return checkpoint(entry).then(() => {
            entry.resumedAt = env.now();
          });
        },
        handoff: () => entry.handoff?.(),
      };

      // The first synchronous segment of fn runs inside an idle slice too.
      void checkpoint(entry).then(() => {
        if (settledStatus(entry.status)) {
          resolveLaunch();
          return;
        }
        let result: void | Promise<void>;
        try {
          entry.resumedAt = env.now();
          result = fn(ctx);
        } catch (error) {
          settle(entry, "failed", error);
          resolveLaunch();
          return;
        }
        Promise.resolve(result).then(
          () => {
            settle(entry, "done");
            resolveLaunch();
          },
          (error: unknown) => {
            settle(entry, "failed", error);
            resolveLaunch();
          }
        );
      });
    });

  const pickNext = (): Entry | null => {
    let best: Entry | null = null;
    entries.forEach((e) => {
      if (e.status !== "queued" || !e.fn) return;
      if (!best || e.order < best.order || (e.order === best.order && e.seq < best.seq)) {
        best = e;
      }
    });
    return best;
  };

  const runner = async () => {
    if (runnerActive) return;
    runnerActive = true;
    try {
      for (;;) {
        if (disposed) return;
        const next = pickNext();
        if (!next) return;
        await launch(next);
      }
    } finally {
      runnerActive = false;
      if (!disposed && pickNext()) void runner();
      emit();
    }
  };

  // --- public ----------------------------------------------------------------

  const startWarmups = () => {
    if (disposed) return;
    if (started) {
      void runner();
      return;
    }
    started = true;
    void runner();
    emit();
  };

  const setFullSpeed = (on: boolean) => {
    if (disposed || fullSpeed === on) return;
    fullSpeed = on;
    // A slice already requested in the other mode is replaced by one in the new mode.
    if (cancelSliceRequest) {
      cancelSliceRequest();
      cancelSliceRequest = null;
      pump();
    }
  };

  const declareWarmup = (name: string) => {
    if (disposed || entries.has(name)) return;
    const entry: Entry = {
      name,
      fn: null,
      order: Number.POSITIVE_INFINITY,
      seq: seqCounter++,
      status: "declared",
      cancelTimeout: null,
      handoff: null,
      resumedAt: -1,
      stats: { steps: 0, maxMs: 0, over6ms: 0 },
    };
    entry.cancelTimeout = env.setTimer(() => {
      if (entry.status === "declared") settle(entry, "timeout", new Error("declared but never registered"));
    }, declareExpiryMs);
    entries.set(name, entry);
    emit();
  };

  const registerWarmup = (name: string, fn: WarmupFn, order: number): (() => void) => {
    if (disposed) return () => {};
    let entry = entries.get(name);
    if (entry && entry.status === "declared") {
      // Fulfil the declaration.
      entry.cancelTimeout?.();
      entry.cancelTimeout = null;
      entry.fn = fn;
      entry.order = order;
      entry.status = "queued";
    } else {
      if (entry && !settledStatus(entry.status)) {
        // Same name registered twice (StrictMode remount): keep the first; the work is idempotent.
        const existing = entry;
        return () => {
          if (existing.fn === fn) settle(existing, "removed");
        };
      }
      entry = {
        name,
        fn,
        order,
        seq: seqCounter++,
        status: "queued",
        cancelTimeout: null,
        handoff: null,
        resumedAt: -1,
        stats: { steps: 0, maxMs: 0, over6ms: 0 },
      };
      entries.set(name, entry);
    }
    const mine = entry;
    emit();
    if (started) void runner();
    return () => {
      if (mine.fn === fn && !settledStatus(mine.status)) settle(mine, "removed");
    };
  };

  const whenAllWarm = (): Promise<void> => {
    const s = snapshot();
    if (s.allWarm) return RESOLVED;
    return new Promise<void>((resolve) => {
      allWarmWaiters.push(resolve);
    });
  };

  const subscribeWarmup = (cb: (state: WarmupState) => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  };

  const dispose = () => {
    disposed = true;
    unsubscribeScroll();
    cancelSliceRequest?.();
    cancelQuietTimer?.();
    sliceCloser?.();
    for (const w of waiters.splice(0)) w.resolve();
    entries.forEach((e) => e.cancelTimeout?.());
    const wake = allWarmWaiters;
    allWarmWaiters = [];
    for (const w of wake) w();
  };

  return {
    registerWarmup,
    declareWarmup,
    startWarmups,
    setFullSpeed,
    isFullSpeed: () => fullSpeed,
    whenAllWarm,
    subscribeWarmup,
    getWarmupState: snapshot,
    getStepStats: () => {
      const out: Record<string, WarmupStepStats> = {};
      entries.forEach((e) => {
        if (e.stats.steps > 0) out[e.name] = { ...e.stats, maxMs: Math.round(e.stats.maxMs * 10) / 10 };
      });
      return out;
    },
    isScrolling,
    dispose,
  };
}

// --- browser singleton -------------------------------------------------------

/** `?warmdebug` / `?perf`: every slice leaves a `warmup-slice` time stamp in a trace (measurement scripts). */
function stampSlice(): void {
  if (/[?&](perf|warmdebug)\b/.test(window.location.search)) console.timeStamp("warmup-slice");
}

/** Full-speed slices travel by message: one shared channel, no timer clamp. */
let sliceChannel: { port: MessagePort; callbacks: Array<() => void> } | null = null;
function getSliceChannel() {
  if (!sliceChannel) {
    const mc = new MessageChannel();
    const callbacks: Array<() => void> = [];
    // addEventListener, not `onmessage`: the budget guard counts a chunk that has both `onmessage` and
    // `WorkerGlobalScope` as a worker entry, and this module shares a page chunk with worker code.
    mc.port1.addEventListener("message", () => {
      const next = callbacks.shift();
      next?.();
    });
    mc.port1.start();
    sliceChannel = { port: mc.port2, callbacks };
  }
  return sliceChannel;
}

/** When the last frame ran (while full-speed slices are being requested). */
let lastFrameAt = 0;
let frameTickerId = 0;
let frameTickerIdleSince = 0;
function noteFrameTicker(): void {
  frameTickerIdleSince = performance.now();
  if (frameTickerId) return;
  const tick = (now: number) => {
    lastFrameAt = now;
    // Stops by itself when no slice has been requested for a while (full-speed mode ended).
    if (performance.now() - frameTickerIdleSince > 500) {
      frameTickerId = 0;
      return;
    }
    frameTickerId = window.requestAnimationFrame(tick);
  };
  lastFrameAt = performance.now();
  frameTickerId = window.requestAnimationFrame(tick);
}

function createBrowserEnv(): WarmupEnv {
  const w = window as Window &
    typeof globalThis & {
      requestIdleCallback?: (
        cb: (d: IdleDeadline) => void,
        opts?: { timeout: number }
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
  return {
    now: () => performance.now(),
    requestFullSpeedSlice(cb) {
      // Back to back: the next task, through a message (no timer clamp). A frame boundary comes
      // first when no frame has run lately, so the loader's counter and pictures keep moving.
      let cancelled = false;
      const run = () => {
        if (cancelled) return;
        stampSlice();
        cb(FULL_SPEED_SLICE_MS);
      };
      const post = () => {
        if (cancelled) return;
        const channel = getSliceChannel();
        channel.callbacks.push(run);
        channel.port.postMessage(0);
      };
      noteFrameTicker();
      if (performance.now() - lastFrameAt > FRAME_GUARD_MS) {
        const id = window.requestAnimationFrame(post);
        return () => {
          cancelled = true;
          window.cancelAnimationFrame(id);
        };
      }
      post();
      return () => {
        cancelled = true;
      };
    },
    requestSlice(cb) {
      if (typeof w.requestIdleCallback === "function") {
        // `timeout` keeps a starved page from never warming; a timed-out slice is short.
        const id = w.requestIdleCallback(
          (d) => {
            stampSlice();
            cb(d.didTimeout ? 1.5 : Math.max(0, d.timeRemaining() - 0.5));
          },
          { timeout: 1000 }
        );
        return () => w.cancelIdleCallback?.(id);
      }
      const id = window.setTimeout(() => cb(2), 24);
      return () => window.clearTimeout(id);
    },
    setTimer(cb, ms) {
      const id = window.setTimeout(cb, ms);
      return () => window.clearTimeout(id);
    },
    subscribeScroll(cb) {
      const opts = { passive: true } as const;
      window.addEventListener("scroll", cb, opts);
      window.addEventListener("wheel", cb, opts);
      window.addEventListener("touchmove", cb, opts);
      return () => {
        window.removeEventListener("scroll", cb);
        window.removeEventListener("wheel", cb);
        window.removeEventListener("touchmove", cb);
      };
    },
    warn(message, error) {
      console.warn(`[warmup] ${message}`, error);
    },
  };
}

/**
 * The Hero intro is over when the DAVID backdrop (`DavidBackdrop.tsx`, rendered
 * `aria-hidden` inside `[data-zone="hero"]`) has faded to full opacity: it
 * flips from 0.0001 to 1 when the particle morph settles. Read from the DOM so
 * no Hero file has to signal anything.
 */
let davidBackdropEl: Element | null = null;
function heroIntroDone(): boolean {
  if (!davidBackdropEl) {
    const hero = document.querySelector('[data-zone="hero"]');
    if (!hero) return false;
    const candidates = hero.querySelectorAll('div[aria-hidden="true"]');
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].textContent?.trim() === "DAVID") {
        davidBackdropEl = candidates[i];
        break;
      }
    }
    if (!davidBackdropEl) return false;
  }
  if (!davidBackdropEl.isConnected) {
    davidBackdropEl = null;
    return false;
  }
  return parseFloat(getComputedStyle(davidBackdropEl).opacity) >= 0.99;
}

let singleton: WarmupScheduler | null = null;
let autoStartArmed = false;

function scheduler(): WarmupScheduler {
  if (!singleton) {
    const created = createWarmupScheduler(createBrowserEnv());
    singleton = created;
    // User-timing marks, for the measurement scripts: when the scheduler started and when
    // everything was first warm (page-load relative, `performance.now()` clock).
    let startMarked = false;
    let warmMarked = false;
    let lastRunning = "";
    created.subscribeWarmup((st) => {
      const running = st.running.join("+");
      if (running !== lastRunning) {
        lastRunning = running;
        performance.mark(`warmup:running:${running || "-"}`);
      }
      if (st.started && !startMarked) {
        startMarked = true;
        performance.mark("warmup:start");
      }
      if (st.allWarm && !warmMarked) {
        warmMarked = true;
        performance.mark("warmup:all-warm", {
          detail: { total: st.total, failed: st.failed },
        });
      }
    });
    if (/[?&](perf|warmdebug)\b/.test(window.location.search)) {
      (window as unknown as { __warmup?: object }).__warmup = {
        state: () => created.getWarmupState(),
        steps: () => created.getStepStats(),
      };
    }
  }
  return singleton;
}

let cancelAutoStart: (() => void) | null = null;

function armAutoStart(): void {
  if (autoStartArmed || typeof window === "undefined") return;
  autoStartArmed = true;
  const s = scheduler();
  let pollId = 0;
  let fallbackId = 0;
  const clear = () => {
    window.clearInterval(pollId);
    window.clearTimeout(fallbackId);
    window.removeEventListener("scroll", begin);
    window.removeEventListener("wheel", begin);
    cancelAutoStart = null;
  };
  const begin = () => {
    clear();
    s.startWarmups();
  };
  cancelAutoStart = clear;
  pollId = window.setInterval(() => {
    if (heroIntroDone()) begin();
  }, 250);
  fallbackId = window.setTimeout(begin, FALLBACK_START_MS);
  // The visitor is already leaving the Hero: nothing is gained by waiting for it.
  window.addEventListener("scroll", begin, { passive: true, once: true });
  window.addEventListener("wheel", begin, { passive: true, once: true });
}

/** See the file comment. SSR-safe: a no-op that returns a no-op on the server. */
export function registerWarmup(name: string, fn: WarmupFn, order: number): () => void {
  if (typeof window === "undefined") return () => {};
  const unregister = scheduler().registerWarmup(name, fn, order);
  armAutoStart();
  return unregister;
}

export function declareWarmup(name: string): void {
  if (typeof window === "undefined") return;
  scheduler().declareWarmup(name);
  armAutoStart();
}

export function startWarmups(): void {
  if (typeof window === "undefined") return;
  cancelAutoStart?.();
  scheduler().startWarmups();
}

/**
 * Loader mode (see the file comment). The loading screen turns it on when it starts and off when
 * it is done; nothing else should.
 */
export function setWarmupFullSpeed(on: boolean): void {
  if (typeof window === "undefined") return;
  scheduler().setFullSpeed(on);
}

/** True while the loading screen has the scheduler at full speed. */
export function isWarmupFullSpeed(): boolean {
  if (typeof window === "undefined") return false;
  return scheduler().isFullSpeed();
}

export function whenAllWarm(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  armAutoStart();
  return scheduler().whenAllWarm();
}

export function subscribeWarmup(cb: (state: WarmupState) => void): () => void {
  if (typeof window === "undefined") return () => {};
  return scheduler().subscribeWarmup(cb);
}

export function getWarmupState(): WarmupState {
  if (typeof window === "undefined") {
    return { started: false, total: 0, settled: 0, failed: [], running: [], allWarm: false, allWarmAt: null };
  }
  return scheduler().getWarmupState();
}

/** True while a scroll is in motion. */
export function isScrollInMotion(): boolean {
  if (typeof window === "undefined") return false;
  return scheduler().isScrolling();
}
