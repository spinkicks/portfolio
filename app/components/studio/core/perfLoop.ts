/**
 * Loop statistics of the frame registry (P0-03): histogram buckets, the
 * interval rule and the tick hot path. Realm-agnostic (no DOM, no
 * `typeof window`). Used only by the on-demand parts, `perfApi.ts` (main
 * thread) and `perfWorkerApi.ts` (workers), so it is never in the initial JS
 * or in a worker entry chunk. Before they load, probes queue raw calls with
 * their timestamps and these functions replay them.
 */

import type { LoopKey, LoopProbe, LoopStats } from "./perfCore";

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

/**
 * Interval rule (P0-03 follow-up). The `interval` histogram holds the gap
 * between the `begin()` of consecutive ticks while the loop runs, and never
 * the time it spent asleep.
 *
 * - A loop is asleep after a tick that ended with the loop inactive, or after
 *   `setActive(false)` outside a tick. `setActive(false)` followed by
 *   `setActive(true)` inside the same tick (a loop that re-arms itself) is not
 *   a sleep. A loop that never calls `setActive` never sleeps.
 * - It wakes at its next `setActive(true)` (the re-arm), or, if no re-arm
 *   came, at its next `begin()`.
 * - When a loop that slept ticks again, the gap is recorded only if it woke
 *   within `REARM_WINDOW_MS` of the end of its previous tick. Otherwise the
 *   tick counts in `resumes` and no interval is recorded.
 * - A loop that never slept records every gap, however long: a slow frame
 *   while running is always kept.
 *
 * This is what makes on-demand loops (scroll, pointer) correct: they mark
 * themselves inactive inside each tick and are re-armed by the next input
 * event, which arrives in the next frame, so the re-arm comes less than one
 * frame after the tick ended and the gap is recorded.
 *
 * Limits (the registry runs no frame loop of its own, so it cannot see frame
 * boundaries):
 * - An on-demand loop whose input pauses for up to `REARM_WINDOW_MS` records
 *   that pause as an interval (up to about 4 frames at 120 Hz, 2 at 60 Hz).
 * - If other work blocks the thread between an on-demand loop's ticks, after
 *   it went to sleep and before the input that re-arms it, and the re-arm
 *   lands more than `REARM_WINDOW_MS` after its previous tick, that gap counts
 *   as a resume, not an interval. A slow tick of the loop itself, or a delay
 *   after the re-arm, is still recorded. Such stalls remain visible in the
 *   continuous loops' intervals and in LoAF.
 * - Below 25 Hz (a 40 ms frame), an on-demand loop's gaps all count as resumes.
 */
export const REARM_WINDOW_MS = 40;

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
    maxIntervalMs: 0,
    resumes: 0,
    lastTickMs: 0,
    prevBeginMs: 0,
    prevEndMs: 0,
    slept: false,
    wakeMs: 0,
    pendingMs: -1,
    pendingResume: false,
    rearms: 0,
    resetAtMs: -Infinity,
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

/** Start of a tick at `nowMs`: decides its interval sample. Allocation-free. */
export function beginTick(s: LoopStats, nowMs: number): number {
  s.pendingMs = -1;
  s.pendingResume = false;
  if (s.prevBeginMs > 0) {
    const wake = s.wakeMs > s.prevEndMs ? s.wakeMs : nowMs;
    if (!s.slept) s.pendingMs = nowMs - s.prevBeginMs;
    else if (wake - s.prevEndMs <= REARM_WINDOW_MS) {
      s.pendingMs = nowMs - s.prevBeginMs;
      s.rearms++;
    } else s.pendingResume = true;
  }
  return nowMs;
}

/** End of the tick that began at `startMs`. Allocation-free. */
export function recordTick(s: LoopStats, startMs: number, endMs: number, drew: boolean): void {
  // Begun before the last reset: none of it counts (not the tick, its cost, or
  // an interval from its begin).
  if (startMs < s.resetAtMs) return;
  const gap = s.pendingMs;
  if (gap >= 0) {
    s.interval[bucketOf(gap)]++;
    if (gap > s.maxIntervalMs) s.maxIntervalMs = gap;
  } else if (s.pendingResume) {
    s.resumes++;
  }
  s.pendingMs = -1;
  s.pendingResume = false;
  s.prevBeginMs = startMs;
  s.prevEndMs = endMs;
  // Inactive at the end of its tick: the loop is asleep until re-armed.
  if (s.active) s.slept = false;
  const cost = endMs - startMs;
  s.cost[bucketOf(cost)]++;
  if (cost > s.maxCostMs) s.maxCostMs = cost;
  s.ticks++;
  if (drew) s.draws++;
  s.lastTickMs = startMs;
}

/** `setActive(a)` at `nowMs`. */
export function setLoopActive(s: LoopStats, a: boolean, nowMs: number): void {
  if (a) {
    if (!s.active) s.wakeMs = nowMs;
  } else {
    s.slept = true;
    s.wakeMs = 0;
  }
  s.active = a;
}

/** Reset as of `nowMs`: a tick in progress then (begun earlier, ended later) is not counted. */
export function resetLoopStats(s: LoopStats, nowMs: number): void {
  s.resetAtMs = nowMs;
  s.ticks = 0;
  s.draws = 0;
  s.interval.fill(0);
  s.cost.fill(0);
  s.maxCostMs = 0;
  s.maxIntervalMs = 0;
  s.resumes = 0;
  s.rearms = 0;
  s.prevBeginMs = 0;
  s.prevEndMs = 0;
  s.pendingMs = -1;
  s.pendingResume = false;
}

/** `now` is injectable for unit tests; the registry passes nothing. */
export function createProbe(s: LoopStats, now: () => number = () => performance.now()): LoopProbe {
  return {
    begin: () => beginTick(s, now()),
    end: (t0, drew) => recordTick(s, t0, now(), drew),
    setActive: (a) => setLoopActive(s, a, now()),
  };
}
