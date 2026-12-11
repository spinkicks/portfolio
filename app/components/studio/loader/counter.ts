/**
 * The loader's displayed counter (DESIGN "Counter"). It steps toward the
 * target one whole number at a time, never goes down and never skips a value
 * that a frame had time to show:
 *
 *  - Normal pace: at most one step per call (call it once per displayed
 *    frame) and at most `MAX_STEPS_PER_SECOND` steps per second. At 60 Hz and
 *    above this is the whole rule.
 *  - Below 60 frames per second the pace is held to wall-clock time instead:
 *    while the counter is chasing its target, it never reads more than one
 *    step behind `TIME_STEPS_PER_SECOND` (60) steps per second since the chase
 *    began, so a slow browser does not take longer than a fast one in seconds.
 *    A frame that arrives late takes several steps in one go.
 */

export const COUNTER_MAX = 60;
export const MAX_STEPS_PER_SECOND = 90;
/** The wall-clock pace the counter keeps up with when frames are slow. */
export const TIME_STEPS_PER_SECOND = 60;

export class CounterStepper {
  value = 0;
  private lastStepAt = Number.NEGATIVE_INFINITY;
  /** Start of the current chase (the counter was last caught up with the target), or NaN. */
  private chaseAt = Number.NaN;
  private chaseValue = 0;
  private readonly minGapMs = 1000 / MAX_STEPS_PER_SECOND;

  /** True when the value changed. */
  step(now: number, target: number): boolean {
    if (target <= this.value) {
      this.chaseAt = Number.NaN; // caught up: idle time is not banked
      return false;
    }
    if (Number.isNaN(this.chaseAt)) {
      this.chaseAt = now;
      this.chaseValue = this.value;
    }
    let next = this.value;
    if (now - this.lastStepAt >= this.minGapMs) next += 1;
    // One step of slack keeps this inert at 60 Hz and above (jitter never reaches it).
    const wallClock =
      this.chaseValue + Math.floor(((now - this.chaseAt) * TIME_STEPS_PER_SECOND) / 1000) - 1;
    if (wallClock > next) next = wallClock;
    next = Math.min(next, target, COUNTER_MAX);
    if (next <= this.value) return false;
    this.value = next;
    this.lastStepAt = now;
    // Caught up. The frame loop sleeps here and calls again only when the target rises, so the
    // chase must end now: otherwise the wait is banked and the next rise is taken in one jump.
    if (this.value >= target) this.chaseAt = Number.NaN;
    return true;
  }

  /** Jump (pinned screenshots only). */
  set(value: number): void {
    this.value = Math.max(this.value, Math.min(COUNTER_MAX, value));
  }
}

/** `37` becomes `"37"`, `4` becomes `"04"`. */
export function twoDigits(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}
