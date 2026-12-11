import { expect, test } from "@playwright/test";
import {
  DAMP_RATE,
  GESTURE_GAP_MS,
  MAX_STEP_S,
  parseScrollMode,
  visibleStep,
  WheelClassifier,
  WheelSmoother,
  WHEEL_SCALE,
} from "../../app/components/studio/scrollDamperCore";

// Pure maths, simulated clock, no browser. Runs in the unit project (`npm run test:unit`).

interface Ev {
  t: number; // ms, event timestamp
  delta: number; // raw wheel delta (CSS px), before WHEEL_SCALE
}

interface Run {
  /** Smoothed position at each frame time. */
  frames: { t: number; y: number }[];
  smoother: WheelSmoother;
  /** Frame time (ms) at which the loop slept, or null. */
  doneAt: number | null;
  /** Number of scroller writes (at most one per frame). */
  writes: number;
  /** Every value passed to the scroller. */
  written: { t: number; y: number }[];
}

/**
 * Drives the smoother the way the component does: before each frame the events
 * stamped up to that frame are pushed (the first one wakes the loop), then the
 * frame steps. `phaseMs` shifts the frame grid against the event clock.
 */
function simulate(opts: {
  hz: number;
  phaseMs?: number;
  events: Ev[];
  start?: number;
  max?: number;
  dpr?: number;
  endMs: number;
  /** Frame times to skip, to model a main-thread stall. */
  stall?: (t: number) => boolean;
}): Run {
  const px = visibleStep(opts.dpr ?? 2);
  const max = opts.max ?? 100000;
  const s = new WheelSmoother();
  s.sync(opts.start ?? 0);
  const period = 1000 / opts.hz;
  const run: Run = { frames: [], smoother: s, doneAt: null, writes: 0, written: [] };
  let next = 0;
  const events = [...opts.events].sort((a, b) => a.t - b.t);
  for (let k = 1; ; k++) {
    const t = (opts.phaseMs ?? 0) + k * period;
    if (t > opts.endMs) break;
    if (opts.stall?.(t)) continue;
    while (next < events.length && events[next].t <= t) {
      s.push(events[next].delta * WHEEL_SCALE, max, px, events[next].t);
      next++;
    }
    if (!s.active) continue;
    const r = s.step(t, px);
    run.frames.push({ t, y: r.y });
    if (r.write) {
      run.writes++;
      run.written.push({ t, y: r.y });
    }
    if (r.done && run.doneAt === null) run.doneAt = t;
  }
  return run;
}

/** Exact solution of the filter for a piecewise-constant target, at time `t` (ms). */
function reference(events: Ev[], start: number, t: number): number {
  let y = start;
  let target = start;
  let at = events.length ? events[0].t : 0;
  for (const ev of events) {
    if (ev.t > t) break;
    y = target - (target - y) * Math.exp(-((ev.t - at) / 1000) * DAMP_RATE);
    at = ev.t;
    target += ev.delta * WHEEL_SCALE;
  }
  return target - (target - y) * Math.exp(-((t - at) / 1000) * DAMP_RATE);
}

const RATES = [60, 120, 144, 240];

// Five 100 px notches 60 ms apart, stamped off every frame grid (13.7 ms offset).
const BURST: Ev[] = [0, 1, 2, 3, 4].map((i) => ({ t: 13.7 + i * 60, delta: 100 }));

test.describe("damper stepping maths", () => {
  test("a burst follows the exact filter solution at 60, 120, 144 and 240 Hz", () => {
    for (const hz of RATES) {
      for (const phaseMs of [0, 2.9, 5.5]) {
        const run = simulate({ hz, phaseMs, events: BURST, endMs: 2000 });
        let compared = 0;
        for (const f of run.frames) {
          if (run.doneAt !== null && f.t >= run.doneAt) break;
          expect(Math.abs(f.y - reference(BURST, 0, f.t)), `${hz} Hz phase ${phaseMs} t=${f.t}`).toBeLessThan(1e-9);
          compared++;
        }
        expect(compared).toBeGreaterThan(20);
      }
    }
  });

  test("the same input gives the same trajectory at every rate (sampled at common instants)", () => {
    // 1/12 s is a whole number of frames at 60, 120, 144 and 240 Hz.
    const runs = RATES.map((hz) => simulate({ hz, events: BURST, endMs: 2000 }));
    const at = (r: Run, t: number) => r.frames.find((f) => Math.abs(f.t - t) < 1e-6)?.y;
    let worst = 0;
    for (let t = 1000 / 12; t < 1000; t += 1000 / 12) {
      const ys = runs.map((r) => at(r, t));
      // Skip instants after any run settled (the snap to the target differs by under a pixel).
      if (ys.some((y) => y === undefined) || runs.some((r) => r.doneAt !== null && t >= r.doneAt)) continue;
      worst = Math.max(worst, Math.max(...(ys as number[])) - Math.min(...(ys as number[])));
    }
    expect(worst).toBeLessThan(1e-9);
  });

  test("at 60 Hz the curve is the legacy one (first step 1/60 s, then real frame times)", () => {
    // Legacy: dt = 1/60 on the first frame, then the frame gap; events applied at frame starts.
    const frame = 1000 / 60;
    const frames = 60;
    const evAt = new Map<number, number>([[1, 100], [4, 100], [9, 100]]); // frame index -> raw delta
    let y = 0;
    let target = 0;
    let first = true;
    const legacy: number[] = [];
    for (let k = 1; k <= frames; k++) {
      if (evAt.has(k)) target += evAt.get(k)! * WHEEL_SCALE;
      const dt = first ? 1 / 60 : frame / 1000;
      first = false;
      y += (target - y) * (1 - Math.exp(-dt * DAMP_RATE));
      legacy.push(y);
    }
    // New: the same events, stamped one legacy frame earlier (what the legacy assumed).
    const s = new WheelSmoother();
    s.sync(0);
    const px = 1e-9; // keep the loop awake for the whole comparison
    const out: number[] = [];
    for (let k = 1; k <= frames; k++) {
      if (evAt.has(k)) s.push(evAt.get(k)! * WHEEL_SCALE, 1e6, px, k * frame - frame);
      out.push(s.step(k * frame, px).y);
    }
    for (let k = 0; k < frames; k++) expect(Math.abs(out[k] - legacy[k])).toBeLessThan(1e-9);
  });

  test("the first step measures the real time since the event, not 1/60 s", () => {
    for (const hz of [60, 120, 240]) {
      const s = new WheelSmoother();
      s.sync(0);
      const eventMs = 1000;
      expect(s.push(75, 1e5, 0.5, eventMs)).toBe(true);
      const frameMs = eventMs + 3; // frame 3 ms after the event
      const r = s.step(frameMs, 0.5);
      const expected = 75 * (1 - Math.exp(-0.003 * DAMP_RATE));
      expect(Math.abs(r.y - expected), `${hz} Hz`).toBeLessThan(1e-9);
    }
  });

  test("lands exactly on the target, with one final exact write", () => {
    for (const hz of RATES) {
      for (const dpr of [1, 2, 3]) {
        const run = simulate({ hz, events: BURST, start: 100.3, endMs: 3000, dpr, max: 5000 });
        const target = 100.3 + 5 * 100 * WHEEL_SCALE;
        expect(run.smoother.current).toBe(target);
        expect(run.smoother.target).toBe(target);
        expect(run.written[run.written.length - 1].y).toBe(target);
        expect(run.smoother.active).toBe(false);
      }
    }
  });

  test("clamps at the bounds and still lands on them", () => {
    const down = simulate({ hz: 120, events: BURST, start: 0, max: 250, endMs: 3000 });
    expect(down.smoother.current).toBe(250);
    expect(down.written[down.written.length - 1].y).toBe(250);
    const up = simulate({ hz: 120, events: [{ t: 10, delta: -500 }], start: 300, max: 1000, endMs: 3000 });
    expect(up.smoother.current).toBe(0);
  });

  test("the loop sleeps promptly: within one frame of the sub-pixel crossing", () => {
    for (const hz of RATES) {
      for (const dpr of [1, 2]) {
        const px = visibleStep(dpr);
        const eventMs = 13.7;
        const run = simulate({ hz, events: [{ t: eventMs, delta: 100 }], dpr, endMs: 3000 });
        const distance = 100 * WHEEL_SCALE;
        // Time from the event until the remaining distance falls below one device pixel.
        const cross = (Math.log(distance / px) / DAMP_RATE) * 1000;
        expect(run.doneAt).not.toBeNull();
        const slept = run.doneAt! - eventMs;
        expect(slept).toBeGreaterThanOrEqual(cross - 1e-6);
        expect(slept).toBeLessThanOrEqual(cross + 1000 / hz + 1e-6);
        // And that is well under the old 0.35 css px threshold's reach at DPR 1.
        expect(slept).toBeLessThan(500);
      }
    }
  });

  test("at most one write per frame and none while the device pixel is unchanged", () => {
    const run = simulate({ hz: 240, events: BURST, endMs: 3000 });
    expect(run.writes).toBeLessThanOrEqual(run.frames.length);
    const px = visibleStep(2);
    // Every write except the last moves the device pixel it was told to show.
    for (let i = 1; i < run.written.length - 1; i++) {
      expect(Math.round(run.written[i].y / px)).not.toBe(Math.round(run.written[i - 1].y / px));
    }
    // 240 Hz at the tail does not write each frame.
    expect(run.writes).toBeLessThan(run.frames.length);
  });

  test("a long stall catches up in real time, capped at MAX_STEP_S", () => {
    const events: Ev[] = [{ t: 5, delta: 400 }];
    const smooth = simulate({ hz: 120, events, endMs: 3000 });
    const stalled = simulate({ hz: 120, events, endMs: 3000, stall: (t) => t > 50 && t < 350 });
    // After the stall the stalled run is on the exact curve (300 ms > MAX_STEP_S is capped at 250 ms,
    // so it is at most 50 ms of curve behind), never ahead of it.
    const frame = stalled.frames.find((f) => f.t > 350)!;
    const ref = reference(events, 0, frame.t);
    expect(frame.y).toBeLessThanOrEqual(ref + 1e-9);
    expect(ref - frame.y).toBeLessThan(400 * WHEEL_SCALE * (1 - Math.exp(-0.05 * DAMP_RATE)) + 1e-6);
    expect(stalled.smoother.current).toBe(smooth.smoother.current);
    expect(MAX_STEP_S).toBe(0.25);
  });

  test("a slow stream of sub-pixel deltas is not lost", () => {
    // 0.2 px per event (0.15 after scale): below one device pixel (0.5) until several arrive.
    const s = new WheelSmoother();
    s.sync(200);
    const px = 0.5;
    let wakes = 0;
    for (let i = 0; i < 40; i++) {
      if (s.push(0.2 * WHEEL_SCALE, 1e5, px, i * 8)) {
        wakes++;
        // Run the loop to rest before the next event, as a slow stream would.
        let t = i * 8 + 4;
        for (let k = 0; k < 200 && s.active; k++, t += 8.3) s.step(t, px);
      }
    }
    // Whatever is left idle plus what was applied equals the whole input.
    expect(s.target).toBeCloseTo(200 + 40 * 0.2 * WHEEL_SCALE, 9);
    expect(wakes).toBeGreaterThan(0);
    expect(Math.abs(s.target - s.current)).toBeLessThan(px);
  });

  test("a delta against a bound that is a hair away still lands on the bound", () => {
    const s = new WheelSmoother();
    s.sync(999.9);
    expect(s.push(50, 1000, 0.5, 0)).toBe(true); // 0.1 px to go, but the target is the bound
    const r = s.step(8, 0.5);
    expect(r.done).toBe(true);
    expect(r.y).toBe(1000);
  });

  test("an event while the loop is awake is applied at its own time", () => {
    // The second event arrives while the loop is awake and between frames at both rates; the curves still agree.
    const a = simulate({ hz: 60, events: [{ t: 10, delta: 100 }, { t: 40, delta: 100 }], endMs: 600 });
    const b = simulate({ hz: 240, events: [{ t: 10, delta: 100 }, { t: 40, delta: 100 }], endMs: 600 });
    const at = (r: Run, t: number) => r.frames.find((f) => Math.abs(f.t - t) < 1e-6)!.y;
    expect(Math.abs(at(a, 100) - at(b, 100))).toBeLessThan(1e-9);
  });
});

test.describe("scroll mode switch", () => {
  test("parses ?scroll", () => {
    expect(parseScrollMode("")).toBe("damper");
    expect(parseScrollMode("?perf")).toBe("damper");
    expect(parseScrollMode("?scroll=native")).toBe("native");
    expect(parseScrollMode("?a=1&scroll=wheel")).toBe("wheel");
    expect(parseScrollMode("?scroll=other")).toBe("damper");
    expect(parseScrollMode("?noscroll=native")).toBe("damper");
  });
});

test.describe("wheel versus touchpad classification", () => {
  test("mouse notches are wheel", () => {
    const c = new WheelClassifier();
    expect(c.classify(0, 100, 1, 1000)).toBe("wheel");
    expect(c.classify(0, 100, 1, 1100)).toBe("wheel");
    expect(c.classify(0, 50, 2, 3000)).toBe("wheel"); // 100 device px on a 2x display
    expect(c.classify(1, 3, 1, 5000)).toBe("wheel"); // line mode
    expect(c.classify(2, 1, 1, 7000)).toBe("wheel"); // page mode
  });

  test("a dense stream of small pixel deltas is touchpad, and a fast flick keeps its class", () => {
    const c = new WheelClassifier();
    let t = 1000;
    expect(c.classify(0, 3, 2, t)).toBe("touchpad");
    for (let i = 0; i < 20; i++) {
      t += 8 + (i % 3) * 4;
      expect(c.classify(0, 4 + i * 6, 2, t)).toBe("touchpad"); // grows past a notch: still the gesture
    }
    expect(c.classify(0, 300, 1, t + GESTURE_GAP_MS - 1)).toBe("touchpad");
  });

  test("a new gesture after a pause is classified from its first event", () => {
    const c = new WheelClassifier();
    expect(c.classify(0, 2, 1, 1000)).toBe("touchpad");
    expect(c.classify(0, 100, 1, 1000 + GESTURE_GAP_MS + 1)).toBe("wheel");
    expect(c.classify(0, 2, 1, 1000 + 2 * GESTURE_GAP_MS + 5)).toBe("touchpad");
  });
});
