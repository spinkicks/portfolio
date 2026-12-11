import { expect, test } from "@playwright/test";
import type { LoopProbe, LoopStats } from "../../app/components/studio/core/perfCore";
import {
  bucketOf,
  createLoopStats,
  createProbe,
  HIST_BUCKETS,
  REARM_WINDOW_MS,
  resetLoopStats,
} from "../../app/components/studio/core/perfLoop";

// Pure logic, simulated clock, no browser. Runs in the P0-09 unit project
// (`npm run test:unit` once `playwright.unit.config.ts` exists).

const FRAME_MS = 1000 / 120;

function setup() {
  const clock = { t: 1000 };
  const s = createLoopStats({ id: "test:loop", layer: "test", thread: "main" });
  const probe = createProbe(s, () => clock.t);
  return { clock, s, probe };
}

/** Recorded interval samples, as the upper edge of each sample's bucket. */
function samples(s: LoopStats): number[] {
  const out: number[] = [];
  s.interval.forEach((n, i) => {
    for (let k = 0; k < n; k++) out.push(HIST_BUCKETS[i]);
  });
  return out;
}

const total = (s: LoopStats) => s.interval.reduce((n, v) => n + v, 0);

/** One tick at the current clock: `body` runs between begin and end; the tick costs `costMs`. */
function tick(clock: { t: number }, probe: LoopProbe, costMs = 0.5, body?: () => void) {
  const t0 = probe.begin();
  body?.();
  clock.t += costMs;
  probe.end(t0, true);
}

test.describe("frame registry interval rule", () => {
  test("steady ticking records every gap", () => {
    const { clock, s, probe } = setup();
    probe.setActive(true);
    for (let i = 0; i < 100; i++) {
      tick(clock, probe);
      clock.t += FRAME_MS - 0.5;
    }
    expect(s.ticks).toBe(100);
    expect(total(s)).toBe(99);
    expect(s.interval[bucketOf(FRAME_MS)]).toBe(99);
    expect(s.resumes).toBe(0);
    expect(s.maxIntervalMs).toBeCloseTo(FRAME_MS, 6);
  });

  test("sleep inside a tick, then resume: the sleep is not an interval", () => {
    const { clock, s, probe } = setup();
    probe.setActive(true);
    for (let i = 0; i < 10; i++) {
      tick(clock, probe, 0.5, i === 9 ? () => probe.setActive(false) : undefined);
      clock.t += FRAME_MS - 0.5;
    }
    clock.t += 5000;
    probe.setActive(true);
    clock.t += 1;
    tick(clock, probe);
    clock.t += FRAME_MS - 0.5;
    tick(clock, probe);
    expect(s.ticks).toBe(12);
    expect(total(s)).toBe(10); // 9 before the sleep, 1 after the resume
    expect(s.resumes).toBe(1);
    expect(s.interval[HIST_BUCKETS.length - 1]).toBe(0);
    expect(Math.max(...samples(s))).toBeLessThanOrEqual(FRAME_MS + 0.1);
  });

  test("sleep outside a tick (setActive(false) from an observer), then resume", () => {
    const { clock, s, probe } = setup();
    probe.setActive(true);
    for (let i = 0; i < 5; i++) {
      tick(clock, probe);
      clock.t += FRAME_MS - 0.5;
    }
    probe.setActive(false);
    clock.t += 2000;
    probe.setActive(true);
    tick(clock, probe);
    expect(total(s)).toBe(4);
    expect(s.resumes).toBe(1);
  });

  test("inactive between begin and end on every tick, consecutive frames: gaps recorded", () => {
    const { clock, s, probe } = setup();
    for (let i = 0; i < 100; i++) {
      probe.setActive(true); // the input event re-arms the loop just before the frame
      clock.t += 0.1;
      tick(clock, probe, 0.4, () => probe.setActive(false));
      clock.t += FRAME_MS - 0.5;
    }
    expect(s.ticks).toBe(100);
    expect(total(s)).toBe(99);
    expect(s.interval[bucketOf(FRAME_MS)]).toBe(99);
    expect(s.resumes).toBe(0);
  });

  test("inactive between begin and end, bursts separated by idle gaps: only the gaps inside bursts", () => {
    const { clock, s, probe } = setup();
    for (let burst = 0; burst < 5; burst++) {
      for (let i = 0; i < 20; i++) {
        probe.setActive(true);
        clock.t += 0.1;
        tick(clock, probe, 0.4, () => probe.setActive(false));
        clock.t += FRAME_MS - 0.5;
      }
      clock.t += 750; // no input
    }
    expect(s.ticks).toBe(100);
    expect(total(s)).toBe(5 * 19);
    expect(s.resumes).toBe(4);
    expect(s.maxIntervalMs).toBeLessThan(FRAME_MS + 0.01);
  });

  test("a loop that re-arms itself inside its tick never sleeps", () => {
    const { clock, s, probe } = setup();
    probe.setActive(true);
    for (let i = 0; i < 50; i++) {
      tick(clock, probe, 0.4, () => {
        probe.setActive(false);
        probe.setActive(true);
      });
      clock.t += FRAME_MS - 0.4;
    }
    expect(total(s)).toBe(49);
    expect(s.resumes).toBe(0);
  });

  test("a slow frame while continuously active is recorded", () => {
    const { clock, s, probe } = setup();
    probe.setActive(true);
    for (let i = 0; i < 20; i++) {
      tick(clock, probe, i === 10 ? 120 : 0.5);
      clock.t += FRAME_MS - 0.5;
    }
    // Another stall between ticks (other work on the thread).
    clock.t += 300;
    tick(clock, probe);
    expect(total(s)).toBe(20);
    expect(s.resumes).toBe(0);
    expect(s.interval[HIST_BUCKETS.length - 1]).toBe(2); // > 100 ms: the slow tick, the stall
    expect(s.maxIntervalMs).toBeCloseTo(300 + FRAME_MS, 6);
  });

  test("a slow tick of an on-demand loop is recorded", () => {
    const { clock, s, probe } = setup();
    for (let i = 0; i < 10; i++) {
      probe.setActive(true);
      clock.t += 0.1;
      tick(clock, probe, i === 5 ? 80 : 0.4, () => probe.setActive(false));
      clock.t += FRAME_MS - 0.5;
    }
    expect(total(s)).toBe(9);
    expect(s.resumes).toBe(0);
    expect(s.maxIntervalMs).toBeGreaterThan(80);
  });

  test("a loop that never calls setActive records every gap", () => {
    const { clock, s, probe } = setup();
    for (let i = 0; i < 30; i++) {
      tick(clock, probe);
      clock.t += i === 15 ? 2000 : FRAME_MS - 0.5;
    }
    expect(s.active).toBe(false);
    expect(total(s)).toBe(29);
    expect(s.resumes).toBe(0);
    expect(s.interval[HIST_BUCKETS.length - 1]).toBe(1);
  });

  test("the re-arm window bounds the pause counted as an interval", () => {
    const { clock, s, probe } = setup();
    const gapAfterEnd = [REARM_WINDOW_MS - 1, REARM_WINDOW_MS + 1];
    for (const gap of gapAfterEnd) {
      probe.setActive(true);
      tick(clock, probe, 0.5, () => probe.setActive(false));
      clock.t += gap;
      probe.setActive(true);
      tick(clock, probe, 0.5, () => probe.setActive(false));
      clock.t += 1000;
    }
    // Pair 1: one gap recorded. Pair 2: a resume. The 1000 ms between pairs: resumes.
    expect(total(s)).toBe(1);
    expect(s.resumes).toBe(2);
  });

  test("reset clears the history: no interval across a reset", () => {
    const { clock, s, probe } = setup();
    probe.setActive(true);
    tick(clock, probe);
    clock.t += 5000;
    resetLoopStats(s, clock.t);
    tick(clock, probe);
    clock.t += FRAME_MS;
    tick(clock, probe);
    expect(s.ticks).toBe(2);
    expect(total(s)).toBe(1);
    expect(s.maxIntervalMs).toBeLessThan(FRAME_MS + 1);
  });

  test("reset is exact: a tick begun before it and ended after it is not counted", () => {
    const { clock, s, probe } = setup();
    probe.setActive(true);
    tick(clock, probe);
    clock.t += FRAME_MS;
    // The tick straddles the reset: begin, reset 2 ms later, end 30 ms later.
    const t0 = probe.begin();
    clock.t += 2;
    resetLoopStats(s, clock.t);
    clock.t += 30;
    probe.end(t0, true);
    expect(s.ticks).toBe(0);
    expect(s.draws).toBe(0);
    expect(s.cost.reduce((n, v) => n + v, 0)).toBe(0);
    expect(s.maxCostMs).toBe(0);
    expect(total(s)).toBe(0);
    // The next tick has no interval (nothing before the reset to measure from);
    // the one after it measures from a begin after the reset.
    clock.t += FRAME_MS;
    tick(clock, probe);
    clock.t += FRAME_MS;
    tick(clock, probe);
    expect(s.ticks).toBe(2);
    expect(total(s)).toBe(1);
    expect(s.maxIntervalMs).toBeLessThan(FRAME_MS + 1);
    expect(s.maxCostMs).toBeLessThan(1);
  });
});
