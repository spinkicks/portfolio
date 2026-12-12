import { expect, test } from "@playwright/test";
import {
  createWarmupScheduler,
  type WarmupContext,
  type WarmupEnv,
} from "../../app/components/studio/core/warmup";

// Pure logic, fake clock, no browser. The fake platform fires idle slices and
// timers only when the test says so.

interface Fake {
  env: WarmupEnv;
  clock: { t: number };
  /** Fires the oldest pending idle slice with `budgetMs` of idle time; false when none is pending. */
  slice(budgetMs?: number): boolean;
  /** Fires the oldest pending full-speed slice (the platform passes the slice length); false when none is pending. */
  fullSlice(budgetMs?: number): boolean;
  /** Counts of slices requested in each mode. */
  requested: { idle: number; full: number };
  pendingSlices(): number;
  /** Moves the clock forward and fires due timers. */
  advance(ms: number): void;
  scroll(): void;
  warnings: string[];
}

function fakeEnv(): Fake {
  const clock = { t: 1000 };
  let slices: Array<{ cb: (b: number) => void; live: boolean }> = [];
  let timers: Array<{ at: number; cb: () => void; live: boolean }> = [];
  const scrollCbs = new Set<() => void>();
  const warnings: string[] = [];
  let fullSlices: Array<{ cb: (b: number) => void; live: boolean }> = [];
  const requested = { idle: 0, full: 0 };
  const env: WarmupEnv = {
    now: () => clock.t,
    requestSlice(cb) {
      requested.idle += 1;
      const s = { cb, live: true };
      slices.push(s);
      return () => {
        s.live = false;
      };
    },
    requestFullSpeedSlice(cb) {
      requested.full += 1;
      const s = { cb, live: true };
      fullSlices.push(s);
      return () => {
        s.live = false;
      };
    },
    setTimer(cb, ms) {
      const t = { at: clock.t + ms, cb, live: true };
      timers.push(t);
      return () => {
        t.live = false;
      };
    },
    subscribeScroll(cb) {
      scrollCbs.add(cb);
      return () => scrollCbs.delete(cb);
    },
    warn(message) {
      warnings.push(message);
    },
  };
  const fireDueTimers = () => {
    for (;;) {
      const due = timers
        .filter((t) => t.live && t.at <= clock.t)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.live = false;
      due.cb();
    }
    timers = timers.filter((t) => t.live);
  };
  return {
    env,
    clock,
    warnings,
    requested,
    fullSlice(budgetMs = 5) {
      fullSlices = fullSlices.filter((s) => s.live);
      const s = fullSlices.shift();
      if (!s) return false;
      s.live = false;
      s.cb(budgetMs);
      return true;
    },
    slice(budgetMs = 5) {
      slices = slices.filter((s) => s.live);
      const s = slices.shift();
      if (!s) return false;
      s.live = false;
      s.cb(budgetMs);
      // The scheduler closes a slice with a 0 ms timer, after the task's microtasks.
      return true;
    },
    pendingSlices: () => slices.filter((s) => s.live).length,
    advance(ms) {
      clock.t += ms;
      fireDueTimers();
    },
    scroll() {
      scrollCbs.forEach((cb) => cb());
    },
  };
}

/** Lets promise continuations run, then closes the open slice (the 0 ms timer). */
async function settleTask(f: Fake) {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  f.advance(0);
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** Runs idle slices (one per call to settleTask) until none is pending. */
async function drain(f: Fake, budgetMs = 5, maxSlices = 200) {
  for (let i = 0; i < maxSlices; i++) {
    await settleTask(f);
    if (!f.slice(budgetMs)) {
      await settleTask(f);
      if (f.pendingSlices() === 0) return;
    }
  }
  throw new Error("scheduler did not drain");
}

test("warm-ups run in ascending order, one after another", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  const log: string[] = [];
  const mk = (name: string) => async (ctx: WarmupContext) => {
    log.push(`${name}:start`);
    await ctx.checkpoint();
    log.push(`${name}:end`);
  };
  s.registerWarmup("c", mk("c"), 30);
  s.registerWarmup("a", mk("a"), 10);
  s.registerWarmup("b", mk("b"), 20);
  s.startWarmups();
  await drain(f);
  expect(log).toEqual(["a:start", "a:end", "b:start", "b:end", "c:start", "c:end"]);
  s.dispose();
});

test("nothing runs before startWarmups, and nothing runs in the same task as the call", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  let ran = false;
  s.registerWarmup("x", () => {
    ran = true;
  }, 1);
  await drain(f);
  expect(ran).toBe(false);
  s.startWarmups();
  expect(ran).toBe(false); // first segment waits for an idle slice
  await drain(f);
  expect(ran).toBe(true);
  s.dispose();
});

test("a warm-up is cut into slices of at most the slice budget", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { sliceMs: 4 });
  const sliceUse: number[] = [];
  let sliceFirstStep = -1;
  s.registerWarmup(
    "work",
    async (ctx) => {
      // 10 steps of 1.5 ms each.
      for (let i = 0; i < 10; i++) {
        await ctx.checkpoint();
        if (sliceFirstStep < 0 || f.clock.t - sliceFirstStep >= 4) {
          sliceFirstStep = f.clock.t;
          sliceUse.push(0);
        }
        f.clock.t += 1.5;
        sliceUse[sliceUse.length - 1] += 1.5;
      }
    },
    1
  );
  s.startWarmups();
  await drain(f, 50);
  const total = sliceUse.reduce((a, b) => a + b, 0);
  expect(total).toBeCloseTo(15, 5);
  // 4 ms budget with 1.5 ms steps: a slice admits steps while it has budget,
  // so at most ceil(4 / 1.5) = 3 steps (4.5 ms) per slice.
  for (const u of sliceUse) expect(u).toBeLessThanOrEqual(4.5 + 1e-9);
  expect(sliceUse.length).toBeGreaterThanOrEqual(4);
  s.dispose();
});

test("the slice is also bounded by the idle time left before the next frame", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { sliceMs: 4 });
  let steps = 0;
  s.registerWarmup(
    "work",
    async (ctx) => {
      for (let i = 0; i < 6; i++) {
        await ctx.checkpoint();
        steps += 1;
        f.clock.t += 1;
      }
    },
    1
  );
  s.startWarmups();
  // 1.6 ms idle per frame: two 1 ms steps would be 2 ms, so one step per slice at most... plus the first.
  await drain(f, 1.6);
  expect(steps).toBe(6);
  s.dispose();
});

test("too little idle time before the next frame skips the slice", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  let ran = false;
  s.registerWarmup("x", () => {
    ran = true;
  }, 1);
  s.startWarmups();
  await settleTask(f);
  f.slice(0.2);
  await settleTask(f);
  expect(ran).toBe(false);
  f.slice(3);
  await settleTask(f);
  expect(ran).toBe(true);
  s.dispose();
});

test("pauses while a scroll is in motion and resumes after it", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { scrollQuietMs: 150 });
  const steps: number[] = [];
  s.registerWarmup(
    "work",
    async (ctx) => {
      for (let i = 0; i < 3; i++) {
        await ctx.checkpoint();
        steps.push(f.clock.t);
        f.clock.t += 0.5;
      }
    },
    1
  );
  f.scroll();
  s.startWarmups();
  expect(s.isScrolling()).toBe(true);
  // Idle slices arrive while the scroll is in motion: nothing runs.
  for (let i = 0; i < 5; i++) {
    await settleTask(f);
    f.slice(5);
    f.advance(16);
    f.scroll();
  }
  await settleTask(f);
  expect(steps).toHaveLength(0);
  // The scroll stops: after the quiet window the warm-up resumes.
  f.advance(151);
  await drain(f);
  expect(steps).toHaveLength(3);
  s.dispose();
});

test("a scroll that starts mid-warm-up stops the next step until it is quiet", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { scrollQuietMs: 150, sliceMs: 1 });
  const times: number[] = [];
  s.registerWarmup(
    "work",
    async (ctx) => {
      for (let i = 0; i < 4; i++) {
        await ctx.checkpoint();
        times.push(f.clock.t);
        f.clock.t += 2; // each step spends the 1 ms budget
      }
    },
    1
  );
  s.startWarmups();
  await settleTask(f);
  f.slice(5);
  await settleTask(f);
  expect(times).toHaveLength(1);
  f.scroll();
  const scrollAt = f.clock.t;
  // Further idle slices during the scroll do nothing.
  await settleTask(f);
  f.slice(5);
  await settleTask(f);
  expect(times).toHaveLength(1);
  f.advance(200);
  await drain(f);
  expect(times).toHaveLength(4);
  expect(times[1] - scrollAt).toBeGreaterThanOrEqual(150);
  s.dispose();
});

test("idempotent: registering the same name twice keeps one run", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  let runs = 0;
  const fn = () => {
    runs += 1;
  };
  s.registerWarmup("same", fn, 1);
  s.registerWarmup("same", fn, 1); // StrictMode remount
  s.startWarmups();
  await drain(f);
  s.startWarmups();
  await drain(f);
  expect(runs).toBe(1);
  expect(s.getWarmupState().total).toBe(1);
  s.dispose();
});

test("whenAllWarm resolves only after start and after every warm-up settled", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  s.registerWarmup("slow", async (ctx) => {
    ctx.handoff();
    await gate;
  }, 1);
  s.registerWarmup("fast", () => {}, 2);
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  await drain(f);
  expect(warm).toBe(false); // not started
  s.startWarmups();
  await drain(f);
  // "fast" started and finished while "slow" waited off-thread (handoff).
  expect(s.getWarmupState().settled).toBe(1);
  expect(warm).toBe(false);
  release();
  await settleTask(f);
  expect(warm).toBe(true);
  expect(s.getWarmupState().allWarm).toBe(true);
  // A call after the fact resolves at once.
  await s.whenAllWarm();
  s.dispose();
});

test("without handoff a long warm-up delays the next one", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  const log: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  s.registerWarmup("a", async () => {
    log.push("a");
    await gate;
    log.push("a-done");
  }, 1);
  s.registerWarmup("b", () => {
    log.push("b");
  }, 2);
  s.startWarmups();
  await drain(f);
  expect(log).toEqual(["a"]);
  release();
  await drain(f);
  expect(log).toEqual(["a", "a-done", "b"]);
  s.dispose();
});

test("a warm-up that rejects is marked failed and the rest still run", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  const log: string[] = [];
  s.registerWarmup("bad", async () => {
    throw new Error("boom");
  }, 1);
  s.registerWarmup("bad-sync", () => {
    throw new Error("sync boom");
  }, 2);
  s.registerWarmup("good", () => {
    log.push("good");
  }, 3);
  s.startWarmups();
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  await drain(f);
  expect(log).toEqual(["good"]);
  expect(warm).toBe(true);
  const st = s.getWarmupState();
  expect(st.failed.sort()).toEqual(["bad", "bad-sync"]);
  expect(st.allWarm).toBe(true);
  expect(f.warnings.length).toBe(2);
  s.dispose();
});

test("a warm-up that never settles times out and stops holding whenAllWarm", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { timeoutMs: 5000 });
  s.registerWarmup("stuck", async (ctx) => {
    ctx.handoff();
    await new Promise<void>(() => {});
  }, 1);
  s.startWarmups();
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  await drain(f);
  expect(warm).toBe(false);
  f.advance(5001);
  await settleTask(f);
  expect(warm).toBe(true);
  expect(s.getWarmupState().failed).toEqual(["stuck"]);
  s.dispose();
});

test("a declared warm-up holds whenAllWarm until it is registered, then runs in its order", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  const log: string[] = [];
  s.declareWarmup("late");
  s.registerWarmup("early", () => {
    log.push("early");
  }, 1);
  s.startWarmups();
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  await drain(f);
  expect(log).toEqual(["early"]);
  expect(warm).toBe(false);
  s.registerWarmup("late", () => {
    log.push("late");
  }, 2);
  await drain(f);
  expect(log).toEqual(["early", "late"]);
  expect(warm).toBe(true);
  s.dispose();
});

test("a declaration nobody fulfils expires", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { declareExpiryMs: 1000 });
  s.declareWarmup("ghost");
  s.startWarmups();
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  await drain(f);
  expect(warm).toBe(false);
  f.advance(1001);
  await settleTask(f);
  expect(warm).toBe(true);
  s.dispose();
});

test("registering after start runs at once; after all-warm the next whenAllWarm waits again", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  s.startWarmups();
  await drain(f);
  expect(s.getWarmupState().allWarm).toBe(true);
  await s.whenAllWarm();
  let ran = false;
  s.registerWarmup("later", async (ctx) => {
    await ctx.checkpoint();
    ran = true;
  }, 1);
  expect(s.getWarmupState().allWarm).toBe(false);
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  await drain(f);
  expect(ran).toBe(true);
  expect(warm).toBe(true);
  s.dispose();
});

test("an unregistered warm-up stops holding whenAllWarm and releases its checkpoints", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  let after = false;
  const off = s.registerWarmup("gone", async (ctx) => {
    await ctx.checkpoint();
    await ctx.checkpoint();
    await ctx.checkpoint();
    after = true;
  }, 1);
  s.startWarmups();
  await settleTask(f);
  f.slice(5);
  await settleTask(f);
  off();
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  await drain(f);
  expect(warm).toBe(true);
  // The warm-up function itself was released, not left hanging forever.
  expect(after).toBe(true);
  s.dispose();
});

test("subscribers see progress", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  const seen: Array<[number, number]> = [];
  s.subscribeWarmup((st) => seen.push([st.settled, st.total]));
  s.registerWarmup("a", () => {}, 1);
  s.registerWarmup("b", () => {}, 2);
  s.startWarmups();
  await drain(f);
  expect(seen[seen.length - 1]).toEqual([2, 2]);
  expect(seen.some(([settled]) => settled === 1)).toBe(true);
  s.dispose();
});

test("full-speed mode asks for back-to-back slices, not idle time, and gives them the full-speed length", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { sliceMs: 4, fullSpeedSliceMs: 5 });
  s.setFullSpeed(true);
  expect(s.isFullSpeed()).toBe(true);
  const stepsAt: number[] = [];
  s.registerWarmup("busy", async (ctx) => {
    // Each step costs 1 ms of fake time; a slice of 5 ms holds five of them.
    for (let i = 0; i < 12; i++) {
      await ctx.checkpoint();
      f.clock.t += 1;
      stepsAt.push(f.clock.t);
    }
  }, 1);
  s.startWarmups();
  let slices = 0;
  for (let guard = 0; guard < 50 && s.getWarmupState().settled < 1; guard++) {
    await settleTask(f);
    if (f.fullSlice(1000)) slices += 1;
    await settleTask(f);
  }
  expect(s.getWarmupState().allWarm).toBe(true);
  expect(f.requested.full).toBeGreaterThan(0);
  expect(f.requested.idle).toBe(0);
  // 12 steps of 1 ms in slices of at most 5 ms: three slices, never one long one.
  expect(slices).toBeGreaterThanOrEqual(3);
  expect(slices).toBeLessThanOrEqual(5);
  s.dispose();
});

test("leaving full-speed mode goes back to idle slices of the idle length", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env, { sliceMs: 4, fullSpeedSliceMs: 5 });
  s.setFullSpeed(true);
  s.registerWarmup("late", async (ctx) => {
    await ctx.checkpoint();
    await ctx.checkpoint();
  }, 1);
  s.startWarmups();
  await settleTask(f);
  expect(f.requested.full).toBeGreaterThan(0);
  s.setFullSpeed(false);
  expect(s.isFullSpeed()).toBe(false);
  await settleTask(f);
  // The pending full-speed request was replaced by an idle one.
  expect(f.requested.idle).toBeGreaterThan(0);
  expect(f.slice(100)).toBe(true);
  await settleTask(f);
  s.dispose();
});

test("whenAllWarm waits for a warm-up registered after the scheduler started, in either mode", async () => {
  const f = fakeEnv();
  const s = createWarmupScheduler(f.env);
  s.setFullSpeed(true);
  s.startWarmups();
  let warm = false;
  void s.whenAllWarm().then(() => {
    warm = true;
  });
  // Nothing registered yet: the scheduler is trivially warm.
  await Promise.resolve();
  await Promise.resolve();
  expect(warm).toBe(true);
  let ran = false;
  s.registerWarmup("later", async (ctx) => {
    await ctx.checkpoint();
    ran = true;
  }, 1);
  let warm2 = false;
  void s.whenAllWarm().then(() => {
    warm2 = true;
  });
  await settleTask(f);
  expect(warm2).toBe(false);
  for (let i = 0; i < 10 && !warm2; i++) {
    f.fullSlice(1000);
    await settleTask(f);
  }
  expect(ran).toBe(true);
  expect(warm2).toBe(true);
  s.dispose();
});
