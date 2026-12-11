/**
 * Pure maths of the wheel damper (no DOM, no React), split out of
 * `SmoothScrollDamper.tsx` so the stepping can be unit-tested at any refresh
 * rate (`tests/unit/damper-stepping.test.ts`).
 *
 * The model is a first-order low-pass filter on the scroll target:
 *
 *   y' = (target - y) * DAMP_RATE
 *
 * whose exact solution over a time step `dt` with a constant target is
 * `y += (target - y) * (1 - exp(-dt * DAMP_RATE))`. That step composes: any
 * subdivision of the same interval lands on the same value, so the curve does
 * not depend on the frame rate. Two things keep it that way in practice:
 *
 * - every step uses the real elapsed time (rAF timestamps, never an assumed
 *   1/60 s), and the first step of a gesture starts at the wheel event's own
 *   timestamp;
 * - a wheel event that arrives while the loop is awake first integrates up to
 *   its own timestamp with the old target, then moves the target, so the
 *   target change lands at the right instant instead of at a frame boundary.
 */

/** A vertical wheel delta is scaled by this (the owner's "25% slower"). */
export const WHEEL_SCALE = 0.75;
/** Filter rate in 1/s (time constant 1/12 s, about 83 ms). */
export const DAMP_RATE = 12;
/**
 * Longest single time step, in seconds. Only a guard for a resumed background
 * tab or a multi-hundred-millisecond stall: at 0.25 s the step already covers
 * 95% of the remaining distance, so it never matters at any real frame rate.
 */
export const MAX_STEP_S = 0.25;

/**
 * Distance, in CSS px, below which the remaining motion is not visible: one
 * device pixel. The display shows `round(y * dpr)`; a gap under one device
 * pixel snaps to the target as at most a one-device-pixel step, the same size
 * as every other step of the slow tail.
 */
export function visibleStep(dpr: number): number {
  return 1 / (dpr > 0 && Number.isFinite(dpr) ? dpr : 1);
}

export interface StepResult {
  /** The new position (CSS px). */
  y: number;
  /** True when `y` should be written to the scroller (at most once per frame). */
  write: boolean;
  /** True when the loop settled at the target this frame and must sleep. */
  done: boolean;
}

export class WheelSmoother {
  /** Smoothed position. */
  current = 0;
  /** Where the position is heading. */
  target = 0;
  /** Last value passed to the scroller (what the page was told, not read back). */
  written = 0;
  active = false;
  /** Time (ms) up to which `current` has been integrated. */
  private last = 0;

  /** Re-anchors on a position the page is really at (idle, or after an external scroll). */
  sync(y: number): void {
    this.current = y;
    this.target = y;
    this.written = y;
    this.active = false;
    this.last = 0;
  }

  /** Integrates `current` up to `timeMs` toward the present target. */
  private advance(timeMs: number): void {
    let dt = (timeMs - this.last) / 1000;
    this.last = timeMs;
    if (!(dt > 0)) return;
    if (dt > MAX_STEP_S) dt = MAX_STEP_S;
    this.current += (this.target - this.current) * (1 - Math.exp(-dt * DAMP_RATE));
  }

  /**
   * Adds an already-scaled delta at `eventMs` (the wheel event's timestamp, on
   * the same clock as the rAF timestamps). Returns true when the frame loop
   * must be started (idle until now).
   *
   * Idle deltas smaller than one device pixel accumulate in `target` without
   * waking the loop, so a slow touchpad stream is not lost; the loop starts
   * once the sum is visible, or at once when the target sits on a bound.
   */
  push(delta: number, max: number, px: number, eventMs: number): boolean {
    if (this.active) {
      if (eventMs > this.last) this.advance(eventMs);
    }
    this.target = Math.min(max, Math.max(0, this.target + delta));
    if (this.active) return false;
    const gap = Math.abs(this.target - this.current);
    if (gap === 0) return false;
    if (gap < px && this.target !== 0 && this.target !== max) return false;
    this.active = true;
    this.last = eventMs;
    return true;
  }

  /** Clamps the target after the scroll range shrank. */
  clamp(max: number): void {
    if (this.target > max) this.target = max;
  }

  /** One frame at rAF time `nowMs`. `frozen` snaps to the target (`?freeze`). */
  step(nowMs: number, px: number, frozen = false): StepResult {
    if (frozen) {
      this.last = nowMs;
      this.current = this.target;
    } else {
      this.advance(nowMs);
    }
    if (Math.abs(this.target - this.current) < px) {
      this.current = this.target;
      this.active = false;
      this.last = 0;
      const write = this.current !== this.written;
      this.written = this.current;
      return { y: this.current, write, done: true };
    }
    const write = Math.round(this.current / px) !== Math.round(this.written / px);
    if (write) this.written = this.current;
    return { y: this.current, write, done: false };
  }
}

/** `?scroll=` values of the test switch. */
export type ScrollMode = "damper" | "native" | "wheel";

/**
 * Parses `?scroll=native|wheel` from a query string. Anything else (and no
 * parameter) is the default damper. The cheap test first keeps the no-parameter
 * cost to one regular-expression match.
 */
export function parseScrollMode(search: string): ScrollMode {
  if (!/[?&]scroll=/.test(search)) return "damper";
  const v = new URLSearchParams(search).get("scroll");
  return v === "native" || v === "wheel" ? v : "damper";
}

/** A new gesture starts after this much silence between wheel events (ms). */
export const GESTURE_GAP_MS = 150;
/** A pixel-mode event at least this big in device px is a mouse-wheel notch. */
export const NOTCH_MIN_DEVICE_PX = 75;

export type WheelKind = "wheel" | "touchpad";

/**
 * Tells a mouse-wheel notch from a precision-touchpad stream, per gesture.
 *
 * - `deltaMode` line or page: wheel (only notched devices report these).
 * - pixel mode: the first event after a silence of `GESTURE_GAP_MS` decides the
 *   whole gesture. A notch is one big step (Chrome reports about 100 px at 100%
 *   scale, `100 / dpr` CSS px on a scaled display), so `|deltaY| * dpr >=
 *   NOTCH_MIN_DEVICE_PX` is a wheel; anything smaller is a touchpad, whose
 *   events then arrive densely (8 to 16 ms) with small, often fractional deltas.
 * - events inside a gesture keep its class, so a fast touchpad flick that grows
 *   past the notch size does not flip to the damper in the middle.
 */
export class WheelClassifier {
  private lastMs = -Infinity;
  private kind: WheelKind = "wheel";

  classify(deltaMode: number, deltaY: number, dpr: number, timeMs: number): WheelKind {
    const gap = timeMs - this.lastMs;
    this.lastMs = timeMs;
    if (gap > GESTURE_GAP_MS || gap < 0) {
      this.kind =
        deltaMode !== 0 || Math.abs(deltaY) * dpr >= NOTCH_MIN_DEVICE_PX ? "wheel" : "touchpad";
    }
    return this.kind;
  }
}
