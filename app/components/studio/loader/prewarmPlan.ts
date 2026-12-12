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
  /** Consecutive on-time frames after which the page is judged quiet. */
  quietFrames: number;
  /** Longest stay at a stop (ms): the tour goes on even when frames stay late. */
  ceilingMs: number;
}

export const DEFAULT_DWELL: DwellOptions = { floorFrames: 4, floorMs: 40, quietFrames: 4, ceilingMs: 700 };

/**
 * Adaptive dwell: the tour leaves a stop once it has stayed at least the floor (frames and ms) and the
 * last `quietFrames` frames all arrived on time, or when the ceiling passes. The first frames after a
 * jump are the ones that carry the raster and the program links, so they never count as quiet.
 */
export class Dwell {
  private frames = 0;
  private quiet = 0;
  private startedAt = -1;

  constructor(private readonly opts: DwellOptions = DEFAULT_DWELL) {}

  /** Call when the tour arrives at a stop (the frame that wrote the scroll position). */
  begin(now: number): void {
    this.frames = 0;
    this.quiet = 0;
    this.startedAt = now;
  }

  /** One frame at the stop: `onTime` is the pacer's verdict on the interval that ended with this frame. Returns true to leave. */
  frame(now: number, onTime: boolean): boolean {
    this.frames++;
    // The first frame after the jump only shows the new position; the verdict counts from the second.
    if (this.frames > 1) this.quiet = onTime ? this.quiet + 1 : 0;
    if (now - this.startedAt >= this.opts.ceilingMs) return true;
    return (
      this.frames >= this.opts.floorFrames &&
      now - this.startedAt >= this.opts.floorMs &&
      this.quiet >= this.opts.quietFrames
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
