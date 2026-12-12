import { expect, test } from "@playwright/test";
import { CounterStepper, twoDigits } from "../../app/components/studio/loader/counter";
import {
  GPU_PIPELINE_ITEMS,
  GPU_PIPELINE_ITEMS_AT_START,
  GPU_PIPELINE_REPORT_TIMEOUT_MS,
  GPU_PIPELINE_TIMEOUT_REASON,
  Readiness,
  type Timers,
} from "../../app/components/studio/loader/readiness";
import { parseLoaderParams } from "../../app/components/studio/loader/params";

// Loader readiness orchestrator, counter stepper and test switches (loader stage 1).

const quiet = () => {};
/** The two pipelines the guard first covered; the older tests below use them. */
const KOI_AND_TERRARIUM = ["koi", "terrarium"];

function randomOrder(n: number, seed: number): number[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

test("progress never decreases and the target reads 60 only when ready, over 500 random orders", () => {
  // Violations are collected and asserted once: Playwright's expect is slow in a hot loop.
  const violations: string[] = [];
  for (let seed = 1; seed <= 500; seed++) {
    const r = new Readiness(quiet);
    const n = 3 + (seed % 9);
    const ids = Array.from({ length: n }, (_, i) => `item-${i}`);
    ids.forEach((id, i) => r.register(id, 10 + ((i * 37) % 200)));
    r.seal();
    let last = 0;
    let lastTarget = 0;
    const order = randomOrder(n, seed);
    order.forEach((k, step) => {
      const id = ids[k];
      if (seed % 3 === 0) r.report(id, 0.5);
      if (seed % 5 === 0) r.fail(id, "boom");
      else r.done(id);
      const p = r.progress();
      const t = r.counterTarget();
      if (p < last) violations.push(`seed ${seed} step ${step}: progress fell ${last} -> ${p}`);
      if (t < lastTarget) violations.push(`seed ${seed} step ${step}: target fell ${lastTarget} -> ${t}`);
      last = p;
      lastTarget = t;
      if (step < n - 1 && (r.isReady() || t > 59 || p >= 1)) {
        violations.push(`seed ${seed} step ${step}: ready or 60 too early (ready ${r.isReady()}, target ${t}, progress ${p})`);
      }
    });
    if (!r.isReady() || r.counterTarget() !== 60 || r.progress() !== 1) {
      violations.push(`seed ${seed}: not 60 at the end`);
    }
  }
  expect(violations).toEqual([]);
});

test("not ready before seal, however many items are done", () => {
  const r = new Readiness(quiet);
  r.register("a", 1);
  r.done("a");
  expect(r.isReady()).toBe(false);
  expect(r.counterTarget()).toBe(59);
  r.seal();
  expect(r.isReady()).toBe(true);
  expect(r.counterTarget()).toBe(60);
});

test("an item added late never lowers progress", () => {
  const r = new Readiness(quiet);
  r.register("a", 100);
  r.seal();
  r.done("a" );
  // ready already: a late item is ignored with a warning
  const logs: string[] = [];
  const r2 = new Readiness((m) => logs.push(m));
  r2.register("a", 100);
  r2.register("b", 100);
  r2.report("a", 1);
  const p1 = r2.progress();
  r2.register("c", 400);
  expect(r2.progress()).toBeGreaterThanOrEqual(p1);
  r2.register("d", 100);
  r2.seal();
  r2.done("a");
  r2.done("b");
  r2.done("c");
  expect(r2.isReady()).toBe(false);
  r2.done("d");
  expect(r2.isReady()).toBe(true);
  r2.register("late", 10);
  expect(logs.some((l) => l.includes("late"))).toBe(true);
});

test("a failed item completes the loader and is logged", async () => {
  const logs: string[] = [];
  const r = new Readiness((m) => logs.push(m));
  const a = r.register("a", 100);
  const b = r.register("b", 100);
  r.seal();
  a.done();
  expect(r.isReady()).toBe(false);
  b.fail("network down");
  expect(r.isReady()).toBe(true);
  expect(logs).toEqual(['[loader] readiness item "b" failed: network down']);
  const report = await r.whenReady();
  expect(report.failures).toEqual([{ id: "b", reason: "network down" }]);
});

test("a held item keeps it open indefinitely; there is no timer", async () => {
  const r = new Readiness(quiet);
  r.register("a", 10);
  const held = r.register("held", 10);
  r.seal();
  r.done("a");
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(r.isReady()).toBe(false);
  expect(r.counterTarget()).toBeLessThanOrEqual(59);
  held.done();
  expect(r.isReady()).toBe(true);
});

test("subscribers hear every change, whenReady resolves once", async () => {
  const r = new Readiness(quiet);
  let calls = 0;
  const off = r.subscribe(() => calls++);
  const a = r.register("a", 1);
  r.seal();
  a.report(0.4);
  a.done();
  expect(calls).toBeGreaterThanOrEqual(3);
  const before = calls;
  off();
  r.register("x");
  expect(calls).toBe(before);
  expect((await r.whenReady()).ready).toBe(true);
});

test("the stepper never skips, never goes down, one step per call, at most 90 per second", () => {
  const s = new CounterStepper();
  const seen: number[] = [0];
  let t = 0;
  // 240 Hz frames (4.17 ms), target jumps straight to 60
  for (let frame = 0; frame < 2000 && s.value < 60; frame++) {
    t += 1000 / 240;
    const before = s.value;
    if (s.step(t, 60)) seen.push(s.value);
    expect(s.value - before).toBeLessThanOrEqual(1);
  }
  expect(seen).toEqual(Array.from({ length: 61 }, (_, i) => i));
  // 60 steps at no more than 90/s take at least 59 gaps of 1000/90 ms
  expect(t).toBeGreaterThanOrEqual((59 * 1000) / 90);

  const s60 = new CounterStepper();
  let t60 = 0;
  let steps = 0;
  while (s60.value < 60) {
    t60 += 1000 / 60;
    if (s60.step(t60, 60)) steps++;
  }
  expect(steps).toBe(60);
  expect(t60).toBeLessThan(1100); // one second on a 60 Hz screen
  expect(s60.step(t60 + 100, 10)).toBe(false); // a lower target never lowers it
  expect(s60.value).toBe(60);
});

test("below 60 frames per second the counter keeps up with wall-clock time at 60 steps per second", () => {
  for (const fps of [5, 10, 20, 30, 45]) {
    const s = new CounterStepper();
    const frameMs = 1000 / fps;
    let t = 1234; // the chase starts at the first frame
    const t0 = t;
    let prev = 0;
    let reachedAt = -1;
    for (let frame = 0; frame < 200 && s.value < 60; frame++) {
      s.step(t, 60);
      expect(s.value).toBeGreaterThanOrEqual(prev); // never goes down
      prev = s.value;
      // never more than one step behind 60 steps per second
      expect(s.value).toBeGreaterThanOrEqual(Math.min(60, Math.floor(((t - t0) * 60) / 1000) - 1));
      if (s.value >= 60) reachedAt = t - t0;
      t += frameMs;
    }
    expect(reachedAt).toBeGreaterThanOrEqual(0);
    // 00 to 60 takes one second of wall-clock time plus at most one frame, whatever the frame rate
    expect(reachedAt).toBeLessThanOrEqual(1000 + frameMs);
  }

  // A freeze of 1.5 s in the middle of the chase is caught up in one frame
  const s = new CounterStepper();
  let t = 0;
  for (let i = 0; i < 10; i++) {
    t += 1000 / 30;
    s.step(t, 60);
  }
  const before = s.value;
  t += 1500;
  s.step(t, 60);
  expect(s.value).toBe(60);
  expect(s.value).toBeGreaterThan(before + 1);

  // Idle time is not banked: after a long idle at the target, a new target takes one step in its first frame
  const idle = new CounterStepper();
  idle.step(0, 10);
  for (let i = 1; i < 12; i++) idle.step(i * 16.7, 10);
  expect(idle.value).toBe(10);
  expect(idle.step(60_000, 10)).toBe(false);
  idle.step(60_016, 40);
  expect(idle.value).toBe(11);

  // The frame loop sleeps once the counter has reached its target and makes no call until the
  // target rises (the last item of a first visit reports seconds later): still one step a frame.
  const asleep = new CounterStepper();
  let at = 0;
  while (asleep.value < 34) asleep.step((at += 1000 / 120), 34);
  at += 5_000; // nothing is called while the loader waits for the last item
  const seen: number[] = [];
  while (asleep.value < 60) {
    at += 1000 / 120;
    if (asleep.step(at, 60)) seen.push(asleep.value);
  }
  expect(seen).toEqual(Array.from({ length: 26 }, (_, i) => 35 + i));
});

test("at 60 Hz and above the wall-clock rule never adds a step", () => {
  for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
    const s = new CounterStepper();
    let t = 0;
    let steps = 0;
    for (let frame = 0; frame < 4000 && s.value < 60; frame++) {
      t += 1000 / hz;
      const before = s.value;
      if (s.step(t, 60)) steps++;
      expect(s.value - before).toBeLessThanOrEqual(1);
    }
    expect(steps).toBe(60);
  }
});

/** A clock that only moves when the test says so. */
function fakeClock() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = {
    setTimeout(fn, ms) {
      const id = nextId++;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    pendingCount: () => pending.size,
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...pending]) {
        if (t.at <= now) {
          pending.delete(id);
          t.fn();
        }
      }
    },
  };
}

function pipelineSet(log: (m: string) => void) {
  const r = new Readiness(log);
  r.register("fonts", 90);
  for (const id of KOI_AND_TERRARIUM) r.register(id, 100);
  r.seal();
  return r;
}

test("a GPU pipeline that has not reported after 30 s fails and the loader finishes", () => {
  const logs: string[] = [];
  const clock = fakeClock();
  const r = pipelineSet((m) => logs.push(m));
  r.failIfOpenAfter(KOI_AND_TERRARIUM, GPU_PIPELINE_REPORT_TIMEOUT_MS, GPU_PIPELINE_TIMEOUT_REASON, clock.timers);
  r.done("fonts");
  r.done("koi");
  clock.advance(GPU_PIPELINE_REPORT_TIMEOUT_MS - 1);
  expect(r.isReady()).toBe(false);
  clock.advance(1);
  expect(r.isReady()).toBe(true);
  expect(r.counterTarget()).toBe(60);
  expect(r.snapshot().failures).toEqual([{ id: "terrarium", reason: "no report after 30 s" }]);
  expect(logs).toEqual(['[loader] readiness item "terrarium" failed: no report after 30 s']);
  expect(clock.pendingCount()).toBe(0);
});

test("a pipeline reporting at 29 s is done, and the timer does not outlive the loader", () => {
  const logs: string[] = [];
  const clock = fakeClock();
  const r = pipelineSet((m) => logs.push(m));
  r.failIfOpenAfter(KOI_AND_TERRARIUM, GPU_PIPELINE_REPORT_TIMEOUT_MS, GPU_PIPELINE_TIMEOUT_REASON, clock.timers);
  r.done("fonts");
  r.done("koi");
  clock.advance(29_000);
  r.done("terrarium");
  expect(r.isReady()).toBe(true);
  expect(clock.pendingCount()).toBe(0); // cleared when ready
  clock.advance(60_000);
  expect(r.snapshot().failures).toEqual([]);
  expect(logs).toEqual([]);
});

test("a late report after the timeout is ignored without error; only pipeline items time out", () => {
  const clock = fakeClock();
  const r = pipelineSet(quiet);
  r.register("hero-particles", 560); // network-bound item: never timed out
  r.failIfOpenAfter(KOI_AND_TERRARIUM, GPU_PIPELINE_REPORT_TIMEOUT_MS, GPU_PIPELINE_TIMEOUT_REASON, clock.timers);
  r.done("fonts");
  clock.advance(GPU_PIPELINE_REPORT_TIMEOUT_MS);
  expect(r.snapshot().items.find((i) => i.id === "koi")?.status).toBe("failed");
  expect(r.snapshot().items.find((i) => i.id === "terrarium")?.status).toBe("failed");
  expect(r.snapshot().items.find((i) => i.id === "hero-particles")?.status).toBe("pending");
  expect(r.isReady()).toBe(false); // the particles are still loading: no cap on that
  expect(() => {
    r.done("koi");
    r.fail("terrarium", "too late");
  }).not.toThrow();
  expect(r.snapshot().items.find((i) => i.id === "koi")?.status).toBe("failed");
  r.done("hero-particles");
  expect(r.isReady()).toBe(true);
  // cancel before it fires leaves everything open
  const clock2 = fakeClock();
  const r2 = pipelineSet(quiet);
  const cancel = r2.failIfOpenAfter(KOI_AND_TERRARIUM, 30_000, "x", clock2.timers);
  cancel();
  expect(clock2.pendingCount()).toBe(0);
});

test("two-digit text", () => {
  expect([0, 4, 37, 60].map(twoDigits)).toEqual(["00", "04", "37", "60"]);
});

test("loader switches parse", () => {
  expect(parseLoaderParams("")).toMatchObject({ active: false, skip: false, pin: null });
  expect(parseLoaderParams("?loader=skip")).toMatchObject({ active: true, skip: true });
  expect(parseLoaderParams("?loader=hold")).toMatchObject({ hold: true, pin: null });
  expect(parseLoaderParams("?loader=0.5")).toMatchObject({ pin: 0.5, hold: false });
  expect(parseLoaderParams("?loader=1")).toMatchObject({ pin: 1, hold: true });
  expect(parseLoaderParams("?loader=7")).toMatchObject({ pin: null, skip: false });
  expect(parseLoaderParams("?loader=short")).toMatchObject({ form: "short" });
  expect(parseLoaderParams("?loader=full")).toMatchObject({ form: "full" });
  expect(parseLoaderParams("?x=1&loaderHold=a,b")).toMatchObject({ extraItems: ["a", "b"] });
  expect(parseLoaderParams("?notice=accel-off")).toMatchObject({ notice: "accel-off" });
  expect(parseLoaderParams("?freeze=5000&seed=1").active).toBe(false);
});

test("the 30 s guard covers the four GPU pipelines; three start with the loader, the Awards arena's starts later", () => {
  expect([...GPU_PIPELINE_ITEMS].sort()).toEqual(["awards-arena", "koi", "terrarium", "wind"]);
  expect([...GPU_PIPELINE_ITEMS_AT_START].sort()).toEqual(["koi", "terrarium", "wind"]);
  // Every item with a timer from the start is a pipeline; the late one is the arena, whose chunk comes from the network.
  for (const id of GPU_PIPELINE_ITEMS_AT_START) expect(GPU_PIPELINE_ITEMS).toContain(id);
  expect(GPU_PIPELINE_ITEMS_AT_START).not.toContain("awards-arena");
});

test("a guard armed later fails only its own item, and not before 30 s after it was armed", () => {
  const clock = fakeClock();
  const r = new Readiness(quiet);
  for (const id of GPU_PIPELINE_ITEMS) r.register(id, 100);
  r.seal();
  r.failIfOpenAfter(GPU_PIPELINE_ITEMS_AT_START, GPU_PIPELINE_REPORT_TIMEOUT_MS, GPU_PIPELINE_TIMEOUT_REASON, clock.timers);
  clock.advance(GPU_PIPELINE_REPORT_TIMEOUT_MS - 1);
  // The arena's chunk arrives only now: its own 30 s start here.
  r.failIfOpenAfter(["awards-arena"], GPU_PIPELINE_REPORT_TIMEOUT_MS, GPU_PIPELINE_TIMEOUT_REASON, clock.timers);
  clock.advance(1);
  const afterFirst = r.snapshot();
  for (const id of GPU_PIPELINE_ITEMS_AT_START) expect(afterFirst.items.find((i) => i.id === id)?.status).toBe("failed");
  expect(afterFirst.items.find((i) => i.id === "awards-arena")?.status).toBe("pending");
  expect(r.isReady()).toBe(false);
  // The arena's guard was armed 1 ms before the first one fired: it fires 30 s - 1 ms after that.
  clock.advance(GPU_PIPELINE_REPORT_TIMEOUT_MS - 2);
  expect(r.isReady()).toBe(false);
  clock.advance(1);
  expect(r.isReady()).toBe(true);
});
