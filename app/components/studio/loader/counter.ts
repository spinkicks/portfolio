/**
 * The loader's displayed counter (DESIGN "Counter"). It steps toward the
 * target one whole number at a time, never skips, never goes down, takes at
 * most one step per call (call it once per displayed frame) and at most
 * `MAX_STEPS_PER_SECOND` steps per second.
 */

export const COUNTER_MAX = 60;
export const MAX_STEPS_PER_SECOND = 90;

export class CounterStepper {
  value = 0;
  private lastStepAt = Number.NEGATIVE_INFINITY;
  private readonly minGapMs = 1000 / MAX_STEPS_PER_SECOND;

  /** True when the value changed. */
  step(now: number, target: number): boolean {
    if (target <= this.value) return false;
    if (now - this.lastStepAt < this.minGapMs) return false;
    this.value += 1;
    this.lastStepAt = now;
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
