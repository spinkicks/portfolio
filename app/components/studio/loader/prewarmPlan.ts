/**
 * The pure parts of the prewarm tour (`prewarm.ts`): where it stops, and how long it stays at a stop.
 * No DOM, no timers: unit-tested in `tests/unit/prewarm-plan.test.ts`.
 */

/**
 * The scroll positions of the tour: every `stepFraction` of a viewport from the top, then the maximum
 * scroll. Empty when the page does not scroll. Never two stops closer than a tenth of a viewport (the
 * last two would be one stop).
 */
export function planStops(maxY: number, viewportHeight: number, stepFraction: number): number[] {
  if (!(maxY > 0) || !(viewportHeight > 0)) return [];
  const step = Math.max(200, Math.round(viewportHeight * Math.max(0.05, stepFraction)));
  const stops: number[] = [];
  for (let y = step; y < maxY; y += step) stops.push(y);
  if (stops.length > 0 && maxY - stops[stops.length - 1] < viewportHeight * 0.1) stops.pop();
  stops.push(Math.round(maxY));
  return stops;
}

/**
 * Judges whether a frame arrived on time. The reference is the fastest steady cadence seen so far
 * (the lowest median of five consecutive frame intervals), so a 60, 120 or 240 Hz display is each
 * judged against its own refresh interval; a frame is late when it took more than 1.5 reference
 * intervals plus 1 ms. Until five intervals are known the reference is `FALLBACK_MS`.
 */
export class FramePacer {
  static readonly FALLBACK_MS = 16.7;
  private last = -1;
  private readonly recent: number[] = [];
  private reference = FramePacer.FALLBACK_MS;
  private known = false;

  /** Feeds the next frame timestamp (ms). Returns the interval from the previous frame, or -1 for the first. */
  push(now: number): number {
    if (this.last < 0) {
      this.last = now;
      return -1;
    }
    const dt = now - this.last;
    this.last = now;
    this.recent.push(dt);
    if (this.recent.length > 5) this.recent.shift();
    if (this.recent.length === 5) {
      const med = [...this.recent].sort((a, b) => a - b)[2];
      if (med > 1 && (!this.known || med < this.reference)) {
        this.reference = med;
        this.known = true;
      }
    }
    return dt;
  }

  isOnTime(dt: number): boolean {
    return dt >= 0 && dt <= this.reference * 1.5 + 1;
  }

  get referenceMs(): number {
    return this.reference;
  }
}

export interface DwellOptions {
  /** Fewest frames at a stop. */
  floorFrames: number;
  /** Shortest stay at a stop (ms). */
  floorMs: number;
  /** Consecutive on-time frames needed when no frame at this stop was late. */
  quietFrames: number;
  /** Consecutive on-time frames needed after a late frame (shader link) occurs at this stop. */
  quietAfterStallFrames?: number;
  /** Longest stay at a stop (ms): the tour goes on even when frames stay late. */
  ceilingMs: number;
}

/**
 * Smarter adaptive dwell: quiet stops (zero late frames after arrival) leave after
 * 3 frames (>= 16 ms) instead of burning 5+ frames / 40 ms; any stop where a frame
 * arrives late (shader link / raster stall) requires 3 consecutive on-time frames
 * afterwards before moving on.
 */
export const DEFAULT_DWELL: DwellOptions = {
  floorFrames: 2,
  floorMs: 16,
  quietFrames: 2,
  quietAfterStallFrames: 3,
  ceilingMs: 700,
};

/** Fast verification dwell for cached repeat visits (escalates to DEFAULT_DWELL on any stall). */
export const FAST_REPEAT_DWELL: DwellOptions = {
  floorFrames: 2,
  floorMs: 0,
  quietFrames: 1,
  quietAfterStallFrames: 3,
  ceilingMs: 700,
};

/**
 * Adaptive dwell: the tour leaves a stop once it has stayed at least the floor (frames and ms) and the
 * last `quietFrames` (or `quietAfterStallFrames` after a late frame) frames all arrived on time, or when
 * the ceiling passes. The first frame after arrival only shows the new position, so verdicts count from
 * the second frame onward.
 */
export class Dwell {
  private frames = 0;
  private quiet = 0;
  private startedAt = -1;
  private stalled = false;

  constructor(private readonly opts: DwellOptions = DEFAULT_DWELL) {}

  /** Call when the tour arrives at a stop (the frame that wrote the scroll position). */
  begin(now: number): void {
    this.frames = 0;
    this.quiet = 0;
    this.startedAt = now;
    this.stalled = false;
  }

  /** True if at least one post-arrival frame at the current stop was late (indicating GPU/raster work). */
  get hadStall(): boolean {
    return this.stalled;
  }

  /** One frame at the stop: `onTime` is the pacer's verdict on the interval that ended with this frame. Returns true to leave. */
  frame(now: number, onTime: boolean): boolean {
    this.frames++;
    // The first frame after the jump only shows the new position; the verdict counts from the second.
    if (this.frames > 1) {
      if (onTime) {
        this.quiet++;
      } else {
        this.quiet = 0;
        this.stalled = true;
      }
    }
    if (now - this.startedAt >= this.opts.ceilingMs) return true;
    const neededQuiet = this.stalled
      ? (this.opts.quietAfterStallFrames ?? this.opts.quietFrames)
      : this.opts.quietFrames;
    return (
      this.frames >= this.opts.floorFrames &&
      now - this.startedAt >= this.opts.floorMs &&
      this.quiet >= neededQuiet
    );
  }
}

/** Fixed dwell: leave after `frames` frames. */
export class FixedDwell {
  private frames = 0;
  constructor(private readonly count: number) {}
  begin(): void {
    this.frames = 0;
  }
  frame(): boolean {
    this.frames++;
    return this.frames >= this.count;
  }
}
