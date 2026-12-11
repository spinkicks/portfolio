import { expect, test } from "@playwright/test";
import type { PerfBatch } from "../../app/components/studio/core/perfCore";
import { HIST_BUCKETS } from "../../app/components/studio/core/perfLoop";
import { ContextTracker } from "../../app/components/studio/core/perfContexts";
import { createWorkerPerf } from "../../app/components/studio/core/perfWorker";

// Pure logic, no browser. Runs in the P0-09 unit project (`npm run test:unit`
// once `playwright.unit.config.ts` exists). Node has no OffscreenCanvas, so the
// getContext wrap is not exercised here (the browser test covers it).

const until = async (ok: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
};

test.describe("worker registry shell", () => {
  test("calls made before perfWorkerApi loads are replayed with their timestamps", async () => {
    const posted: { type: string; batch?: PerfBatch; state?: Record<string, unknown> }[] = [];
    const perf = createWorkerPerf("koi", (m) => posted.push(m as (typeof posted)[number]));
    // Everything below runs synchronously, before the dynamic import can resolve.
    const probe = perf.loopProbe({ id: "koi:frame", layer: "koi" });
    // A second probe for the same loop (another engine instance) feeds the same stats.
    const again = perf.loopProbe({ id: "koi:frame", layer: "koi" });
    probe.setActive(true);
    for (let i = 0; i < 5; i++) {
      const p = i === 4 ? again : probe;
      const t0 = p.begin();
      p.end(t0, true);
    }
    perf.task("koi:upload:x", 3);
    perf.count("c", 2);
    perf.setDescribe(() => ({ extra: 1 }));
    expect(perf.handle({ type: "debugState" })).toBe(true);
    expect(perf.handle({ type: "perfFlush" })).toBe(true);
    expect(perf.handle({ type: "init" })).toBe(false);
    expect(posted).toEqual([]);

    await until(() => posted.length >= 2);
    const state = posted.find((m) => m.type === "debugState")!.state!;
    expect(state.extra).toBe(1);
    const batch = posted.find((m) => m.type === "perf")!.batch!;
    expect(batch.reason).toBe("flush");
    expect(batch.epoch).toBe(0);
    // Then the batch that tells the main thread this worker reports, with the load's cost.
    const load = posted.find((m) => m.batch?.reason === "load")!.batch!;
    expect(load.registryBlockMs).toBeNull(); // Node: no bundler chunk was loaded
    expect(load.registryReplayMs).toBeGreaterThanOrEqual(0);
    const loop = batch.loops.find((l) => l.id === "koi:frame")!;
    expect(loop.ticks).toBe(5);
    expect(loop.interval.reduce((n, v) => n + v, 0)).toBe(4);
    expect(batch.tasks).toEqual([{ id: "koi:upload:x", ms: 3 }]);
    expect(batch.counters).toEqual({ c: 2, "debug:state": 1 });

    // The probe the engine kept is now the real one: ticks after the load land too.
    const t0 = probe.begin();
    probe.end(t0, false);
    posted.length = 0;
    perf.handle({ type: "perfReset", epoch: 3 });
    const t1 = probe.begin();
    probe.end(t1, false);
    perf.handle({ type: "perfFlush" });
    const after = posted.find((m) => m.type === "perf")!.batch!;
    expect(after.epoch).toBe(3);
    expect(after.loops[0].ticks).toBe(1);
    expect(after.counters).toEqual({});
    perf.stop();
  });

  test("a flush requested before the load is answered before a message posted after loaded()", async () => {
    const order: string[] = [];
    const post = (m: unknown) =>
      order.push((m as { type: string; batch?: PerfBatch }).batch?.reason ?? (m as { type: string }).type);
    // As in awardsMineralWorker.ts: flush, then "done" once the registry has loaded.
    const perf = createWorkerPerf("mineral", post);
    perf.task("awards-arena:mineral:grain", 5);
    post({ type: "limestoneGrain" });
    perf.handle({ type: "perfFlush" });
    const done = perf.loaded().then(() => post({ type: "done" }));
    expect(order).toEqual(["limestoneGrain"]);
    await done;
    expect(order).toEqual(["limestoneGrain", "flush", "load", "done"]);
    // Already loaded: resolves at once, and the same promise.
    expect(perf.loaded()).toBe(perf.loaded());
    perf.stop();
  });

  test("a reset replayed from the queue resets as of its own time", async () => {
    const posted: { type: string; batch?: PerfBatch }[] = [];
    const perf = createWorkerPerf("koi", (m) => posted.push(m as (typeof posted)[number]));
    const probe = perf.loopProbe({ id: "koi:frame", layer: "koi" });
    probe.setActive(true);
    const before = probe.begin(); // begins before the reset, ends after it
    perf.handle({ type: "perfReset", epoch: 1 });
    probe.end(before, true);
    const t0 = probe.begin();
    probe.end(t0, true);
    perf.handle({ type: "perfFlush" });
    await perf.loaded();
    const batch = posted.find((m) => m.batch?.reason === "flush")!.batch!;
    expect(batch.epoch).toBe(1);
    expect(batch.loops[0].ticks).toBe(1);
    perf.stop();
  });

  test("a full queue keeps the first calls and counts the rest", async () => {
    const posted: { type: string; batch?: PerfBatch }[] = [];
    const perf = createWorkerPerf("wind", (m) => posted.push(m as (typeof posted)[number]));
    for (let i = 0; i < 9000; i++) perf.count("x");
    perf.handle({ type: "perfFlush" }); // queued past the limit: dropped
    await perf.loaded();
    expect(posted.map((m) => m.batch?.reason)).toEqual(["load"]);
    perf.handle({ type: "perfFlush" });
    const batch = posted.find((m) => m.batch?.reason === "flush")!.batch!;
    expect(batch.counters.x).toBe(8192);
    expect(batch.counters["perf:queue-dropped"]).toBe(9000 + 1 - 8192);
    perf.stop();
  });
});

test.describe("context tracker", () => {
  test("a context that is already lost when it is seen counts as lost", () => {
    const tracker = new ContextTracker("t-", () => {});
    const canvas = { width: 4, height: 2, getContext: () => null };
    const gl = (lost: boolean) => ({
      isContextLost: () => lost,
      getExtension: () => null,
      getParameter: () => null,
    });
    tracker.see(canvas, "webgl2", gl(true));
    tracker.see({ ...canvas }, "webgl2", gl(false));
    const stats = tracker.stats();
    expect(stats.created.webgl2).toBe(2);
    expect(stats.live.webgl2).toBe(1);
    expect(stats.canvases.map((c) => c.kind)).toEqual(["webgl2(lost)", "webgl2"]);
    expect(HIST_BUCKETS.length).toBe(191);
  });
});
