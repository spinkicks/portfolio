import { expect, test, type Page } from "@playwright/test";

/**
 * P0-03 frame registry: `?perf=headless` turns it on; a normal visit must not
 * see any of it. Runs in the `studio` project (headless Chrome, 1920x1080).
 *
 * The page's GPU tier decides which paths run (hardware: worker WebGL; software:
 * main-thread Canvas2D), so expectations are taken from `snapshot().tier`.
 * Observed numbers are printed with the `[perf-registry]` prefix for the proof.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Snapshot = any;
type LoopJson = { id: string; thread: string; ticks: number; draws: number; active: boolean };

const READY_TIMEOUT_MS = 20_000;

function log(label: string, value: unknown) {
  console.log(`[perf-registry] ${label}: ${JSON.stringify(value)}`);
}

async function openStudio(page: Page, query: string) {
  await page.goto(`/${query}`, { waitUntil: "commit" });
  // The loader unmounts when the site is ready and the reveal has ended (no time cap; headless software GL needs about 12 s).
  // After "commit" the document can still be empty: without this the wait below passes before the loader's markup arrives.
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("[data-loader]")).toHaveCount(0, { timeout: 45_000 });
  // The withheld Hero parts fade in over 0.5 s and the loader hands over 0.7 s after that.
  await page.waitForTimeout(1_200);
}

async function openPerf(page: Page) {
  await openStudio(page, "?perf=headless");
  await page.waitForFunction(() => "__perf" in window, null, { timeout: 10_000 });
  const ready = await page.evaluate(
    (ms) =>
      Promise.race([
        (window as any).__perf.ready.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), ms)),
      ]),
    READY_TIMEOUT_MS
  );
  expect(ready, "__perf.ready resolves").toBe(true);
}

async function syncedSnapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(async () => {
    const perf = (window as any).__perf;
    await perf.sync();
    return perf.snapshot();
  });
}

function findLoop(s: Snapshot, id: string, thread?: string): LoopJson | undefined {
  return (s.loops as LoopJson[]).find((l) => l.id === id && (!thread || l.thread === thread));
}

function loopSummary(s: Snapshot) {
  return (s.loops as LoopJson[]).map((l) => `${l.id}@${l.thread} ticks=${l.ticks} draws=${l.draws} active=${l.active}`);
}

async function scrollToY(page: Page, targetY: number, steps: number) {
  const startY = await page.evaluate(() => window.scrollY);
  for (let step = 1; step <= steps; step += 1) {
    const y = Math.round(startY + ((targetY - startY) * step) / steps);
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(150);
  }
}

async function scrollToFooter(page: Page) {
  const max = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight
  );
  await scrollToY(page, max, 30);
  await page.waitForTimeout(1_500);
}

/** Polls `sync()` + `snapshot()` until `ok` holds or the time runs out. */
async function waitForSnapshot(
  page: Page,
  ok: (s: Snapshot) => boolean,
  timeoutMs: number
): Promise<Snapshot> {
  const deadline = Date.now() + timeoutMs;
  let s = await syncedSnapshot(page);
  while (!ok(s) && Date.now() < deadline) {
    await page.waitForTimeout(500);
    s = await syncedSnapshot(page);
  }
  return s;
}

/** Koi pond and terrarium revealed: 1.3 viewport heights into the page. */
async function scrollToMonolith(page: Page) {
  const y = await page.evaluate(() => Math.round(window.innerHeight * 1.3));
  await scrollToY(page, y, 10);
  await page.waitForTimeout(1_500);
}

test.describe("frame registry off (no ?perf)", () => {
  test("no __perf, native getContext, and debug worker messages are ignored", async ({ page }) => {
    test.setTimeout(120_000);
    // Capture every Worker the page creates, and any registry/debug reply it sends.
    await page.addInitScript(() => {
      const Original = window.Worker;
      const captured: { url: string; worker: Worker; replies: string[] }[] = [];
      (window as any).__capturedWorkers = captured;
      const Wrapped = function (this: unknown, url: string | URL, options?: WorkerOptions) {
        const worker = new Original(url, options);
        const record = { url: String(url), worker, replies: [] as string[] };
        captured.push(record);
        worker.addEventListener("message", (event: MessageEvent) => {
          const type = (event.data as { type?: string } | null)?.type;
          if (type === "perf" || type === "debugState" || type === "debugLoseContext") {
            record.replies.push(type);
          }
        });
        return worker;
      } as unknown as typeof Worker;
      Wrapped.prototype = Original.prototype;
      window.Worker = Wrapped;
    });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(`${error.name}: ${error.message}`));

    await openStudio(page, "");
    const off = await page.evaluate(() => ({
      hasPerf: "__perf" in window,
      perfType: typeof (window as any).__perf,
      canvasGetContext: HTMLCanvasElement.prototype.getContext.toString(),
      offscreenGetContext:
        typeof OffscreenCanvas === "undefined"
          ? "[native code] (no OffscreenCanvas)"
          : OffscreenCanvas.prototype.getContext.toString(),
      addEventListener: EventTarget.prototype.addEventListener.toString(),
      intersectionObserver: IntersectionObserver.toString(),
      resizeObserver: ResizeObserver.toString(),
    }));
    log("off-mode globals", off);
    expect(off.hasPerf).toBe(false);
    expect(off.perfType).toBe("undefined");
    expect(off.canvasGetContext).toContain("[native code]");
    expect(off.offscreenGetContext).toContain("[native code]");
    expect(off.addEventListener).toContain("[native code]");
    expect(off.intersectionObserver).toContain("[native code]");
    expect(off.resizeObserver).toContain("[native code]");

    // Let the koi pond and terrarium start, then send the debug messages to every worker.
    await scrollToMonolith(page);
    const workers = await page.evaluate(() =>
      ((window as any).__capturedWorkers as { url: string }[]).map((w) => w.url)
    );
    log("off-mode workers", workers);
    expect(workers.length, "workers created").toBeGreaterThan(0);
    await page.evaluate(() => {
      for (const record of (window as any).__capturedWorkers as { worker: Worker }[]) {
        record.worker.postMessage({ type: "debugLoseContext" });
        record.worker.postMessage({ type: "debugState" });
        record.worker.postMessage({ type: "perfFlush" });
      }
    });
    await page.waitForTimeout(1_500);
    const replies = await page.evaluate(() =>
      ((window as any).__capturedWorkers as { url: string; replies: string[] }[]).map((w) => ({
        url: w.url,
        replies: w.replies,
      }))
    );
    for (const r of replies) expect(r.replies, `replies from ${r.url}`).toEqual([]);
    expect(pageErrors, "page errors").toEqual([]);
  });
});

test.describe("frame registry code loading", () => {
  test("the on-demand registry chunk is requested only with ?perf", async ({ browser }) => {
    test.setTimeout(120_000);
    const scriptsOf = async (query: string, scroll: boolean) => {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();
      const urls = new Set<string>();
      // Every same-origin JS request, from the page and from its workers (their
      // importScripts chunk loads). Worker blob: URLs differ on every visit.
      const onRequest = (request: { url(): string }) => {
        const url = new URL(request.url());
        if (url.pathname.startsWith("/_next/") && url.pathname.endsWith(".js")) urls.add(url.pathname);
      };
      context.on("request", onRequest);
      page.on("worker", (worker) => log("worker started", worker.url().slice(0, 40)));
      await openStudio(page, query);
      await page.waitForTimeout(2_000);
      const hasPerf = await page.evaluate(() => "__perf" in window);
      if (scroll) await scrollToFooter(page);
      // Chunk bodies, to tell which perf-only chunk is which.
      const bodies = new Map<string, string>();
      for (const u of urls) bodies.set(u, await (await context.request.get(u)).text());
      await context.close();
      return { urls, hasPerf, bodies };
    };
    const on = await scriptsOf("?perf=headless", false);
    const offLoad = await scriptsOf("", false);
    const offFull = await scriptsOf("", true);
    const perfOnly = [...on.urls].filter((u) => !offLoad.urls.has(u));
    log("script requests", { on: on.urls.size, offLoad: offLoad.urls.size, offFull: offFull.urls.size, perfOnly });
    expect(on.hasPerf).toBe(true);
    expect(offLoad.hasPerf).toBe(false);
    expect(offFull.hasPerf).toBe(false);
    expect(perfOnly.length, "?perf loads at least one extra chunk (perfApi)").toBeGreaterThan(0);
    // Both on-demand parts are requested with ?perf: the main-thread API and,
    // from inside the workers, the worker registry.
    // Markers: strings that exist only in perfApi.ts and perfWorkerApi.ts.
    const API = "long-animation-frame";
    const WORKER_API = "perf:queue-dropped";
    const has = (marker: string) => perfOnly.some((u) => on.bodies.get(u)?.includes(marker));
    expect(has(API), "perfApi chunk requested with ?perf").toBe(true);
    expect(has(WORKER_API), "perfWorkerApi chunk requested by a worker with ?perf").toBe(true);
    // Without ?perf, no requested chunk (page or worker) carries either part.
    for (const [u, body] of offFull.bodies) {
      expect(body.includes(API) || body.includes(WORKER_API), `registry code in ${u}`).toBe(false);
    }
    // Without ?perf, not even scrolling the whole page requests a perf-only chunk.
    expect(perfOnly.filter((u) => offFull.urls.has(u))).toEqual([]);
  });
});

test.describe("frame registry on (?perf=headless)", () => {
  test("hero loops, contexts, batch cadence, counters, marks and reset", async ({ page }) => {
    test.setTimeout(120_000);
    await openPerf(page);
    await page.waitForTimeout(2_000);
    // The koi and monolith workers start around this time and are busy building
    // their scenes for about 3 s: a flush can take longer than sync()'s 1 s to be
    // answered (also before the worker registry was loaded on demand). Poll.
    const s = await waitForSnapshot(page, (snap) => snap.syncMissing.length === 0, 10_000);
    const tier: string = s.tier;
    log("tier", tier);
    log("renderer", s.renderer);
    log("hero-rest loops", loopSummary(s));
    log("hero-rest totals", s.totals);
    log("hero-rest contexts main", s.contexts.main);
    log("hero-rest contexts per thread", s.contexts.perThread);
    log("hero-rest canvases", s.canvases);
    log("hero-rest observers", s.observers);
    log("hero-rest loaf", s.loaf);
    log("hero-rest cssAnimations", s.cssAnimations);
    expect(s.mode).toBe("headless");
    expect(s.syncMissing).toEqual([]);

    // Hero particles: worker thread "face" (hardware) or "face-sw" (software).
    const particleThread = tier === "software" ? "face-sw" : "face";
    const particles = findLoop(s, "hero-particles:tick", particleThread);
    expect(particles, `hero-particles:tick on ${particleThread}`).toBeTruthy();
    expect(particles!.ticks).toBeGreaterThan(0);
    const clouds = findLoop(s, "hero-clouds:loop", "main");
    const fog = findLoop(s, "hero-fog:loop", "main");
    expect(clouds, "hero-clouds:loop").toBeTruthy();
    expect(fog, "hero-fog:loop").toBeTruthy();
    if (tier === "software") {
      // Software tier: the particles sleep once settled; clouds and fog draw once and never loop.
      expect(clouds!.active).toBe(false);
      expect(fog!.active).toBe(false);
    } else {
      expect(particles!.active, "hero-particles active at rest").toBe(true);
      expect(clouds!.active, "hero-clouds active").toBe(true);
      expect(clouds!.ticks).toBeGreaterThan(0);
      expect(fog!.active, "hero-fog active").toBe(true);
      expect(fog!.ticks).toBeGreaterThan(0);
    }

    // Live WebGL contexts: the total equals the live contexts listed per canvas,
    // and every one is accounted for by a known owner.
    const liveListed = (s.canvases as { kind: string; thread: string }[]).filter(
      (c) => c.kind === "webgl" || c.kind === "webgl2"
    ).length;
    expect(s.totals.liveWebgl).toBe(liveListed);
    if (tier === "software") {
      expect(s.totals.liveWebgl, "software tier at the top: no live WebGL").toBe(0);
    } else {
      // Face worker (WebGL2), clouds (WebGL1), fog (WebGL2) at the very least.
      expect(s.totals.liveWebgl).toBeGreaterThanOrEqual(3);
    }

    // Worker batches: consecutive timer batches are at least 500 ms apart.
    await page.waitForTimeout(2_500);
    const later = await page.evaluate(() => (window as any).__perf.snapshot());
    const cadence: Record<string, number[]> = {};
    for (const [thread, w] of Object.entries(later.workers as Record<string, { timerSentAt: number[] }>)) {
      const t = w.timerSentAt;
      cadence[thread] = t.slice(1).map((v, i) => Math.round((v - t[i]) * 10) / 10);
    }
    log("timer batch gaps (ms)", cadence);
    const gaps = Object.values(cadence).flat();
    expect(gaps.length, "at least two consecutive timer batches from one worker").toBeGreaterThan(0);
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(500);

    // Named counters and marks.
    const counted = await page.evaluate(() => {
      const perf = (window as any).__perf;
      perf.reset();
      perf.count("test:x");
      perf.count("test:x");
      perf.mark("m");
      const snap = perf.snapshot();
      return { counters: snap.counters, marks: snap.marks };
    });
    expect(counted.counters["test:x"]).toBe(2);
    expect(counted.counters["mark:m"]).toBe(1);
    expect(counted.marks.map((m: { name: string }) => m.name)).toEqual(["m"]);

    // reset() zeroes main and worker counters (worker counter: debug:state).
    // 3 s of ticks before, 1.5 s after: the tick total must drop.
    await page.waitForTimeout(3_000);
    const workerThread = Object.keys(later.workers)[0];
    expect(workerThread, "a worker is attached").toBeTruthy();
    await page.evaluate((thread) => (window as any).__perf.debug(thread, "state"), workerThread);
    const before = await syncedSnapshot(page);
    expect(before.counters[`${workerThread}:debug:state`]).toBe(1);
    const ticksBefore = (before.loops as LoopJson[]).reduce((n, l) => n + l.ticks, 0);
    // reset() alone, with worker batches in flight: the flush answers to the
    // un-awaited sync() leave each worker before it handles perfReset, carry
    // the old counts, and land after reset(). They must be dropped.
    const after = await page.evaluate(async () => {
      const perf = (window as any).__perf;
      const staleBefore = perf.snapshot().staleBatches;
      void perf.sync();
      perf.reset();
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      const snap = perf.snapshot();
      return { ...snap, staleDropped: snap.staleBatches - staleBefore };
    });
    log("counters after reset", after.counters);
    log("stale batches dropped after reset", after.staleDropped);
    expect(after.staleDropped, "in-flight batches landed after reset() and were dropped").toBeGreaterThan(0);
    expect(after.workers[workerThread]?.batch, "a fresh batch arrived after reset()").toBeTruthy();
    expect(after.counters).toEqual({});
    expect(after.marks).toEqual([]);
    expect(after.tasks).toEqual([]);
    const ticksAfter = (after.loops as LoopJson[]).reduce((n, l) => n + l.ticks, 0);
    log("ticks before/after reset", { ticksBefore, ticksAfter });
    expect(ticksAfter).toBeLessThan(ticksBefore);
  });

  test("monolith and footer: koi, terrarium, awards threads, debug state and context loss", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await openPerf(page);
    const tier: string = await page.evaluate(() => (window as any).__perf.snapshot().tier);

    await scrollToMonolith(page);
    // The koi and terrarium workers start after the Hero settles; their first
    // batches arrive once their scenes are built.
    const koiThreadName = tier === "software" ? "main" : "koi";
    const mono = await waitForSnapshot(
      page,
      (s) => (findLoop(s, "koi:frame", koiThreadName)?.ticks ?? 0) > 0,
      20_000
    );
    log("monolith loops", loopSummary(mono));
    log("monolith totals", mono.totals);
    log("monolith contexts per thread", mono.contexts.perThread);
    log("monolith tasks", mono.tasks);

    if (tier !== "software") {
      // Debug state and context loss on the koi worker.
      const state = (await page.evaluate(() => (window as any).__perf.debug("koi", "state"))) as Record<
        string,
        unknown
      >;
      log("koi debugState", state);
      expect(state).toHaveProperty("active");
      expect(state.active, "koi loop running at the monolith anchor").toBe(true);

      const lose = await page.evaluate(() => (window as any).__perf.debug("koi", "loseContext"));
      expect(lose).toEqual({ ok: true });
      const lost = await syncedSnapshot(page);
      const lostKoi = findLoop(lost, "koi:frame", "koi")!;
      log("koi contexts after loseContext", lost.contexts.perThread.koi);
      expect(lost.contexts.perThread.koi.live.webgl2, "koi context lost").toBe(0);
      expect(lostKoi.active).toBe(false);
      await page.waitForTimeout(500);
      const lostTicks = (await syncedSnapshot(page)).loops.find(
        (l: LoopJson) => l.id === "koi:frame" && l.thread === "koi"
      ).ticks;

      await page.waitForTimeout(2_000);
      const restored = await syncedSnapshot(page);
      const restoredKoi = findLoop(restored, "koi:frame", "koi")!;
      log("koi after restore", {
        lostTicks,
        restoredTicks: restoredKoi.ticks,
        active: restoredKoi.active,
        contexts: restored.contexts.perThread.koi,
      });
      expect(restored.contexts.perThread.koi.live.webgl2, "koi context restored").toBe(1);
      expect(restoredKoi.active).toBe(true);
      expect(restoredKoi.ticks, "koi loop resumes after restore").toBeGreaterThan(lostTicks);
    }

    await scrollToFooter(page);
    // The mineral worker ends by itself: its synthesis finishes, it flushes its batch (the
    // registry chunk loads first, 1 to 2 s), posts done and is terminated. The arena warm-up
    // can run it as late as the scroll to the footer, so wait for that end (hardware tier)
    // instead of reading the registry while the worker is still alive and has no batch yet.
    const foot = await waitForSnapshot(
      page,
      (s) => s.tier === "software" || Boolean(s.workers.mineral?.terminated && s.workers.mineral.batch),
      20_000
    );
    log("footer loops", loopSummary(foot));
    log("footer totals", foot.totals);
    log("footer contexts per thread", foot.contexts.perThread);
    log("footer workers", Object.fromEntries(
      Object.entries(foot.workers as Record<string, { terminated: boolean; ageMs: number }>).map(([k, v]) => [
        k,
        { terminated: v.terminated, ageMs: Math.round(v.ageMs) },
      ])
    ));
    log("footer tasks", foot.tasks);
    log("footer listeners", foot.listeners);
    log("footer observers", foot.observers);

    const koiThread = tier === "software" ? "main" : "koi";
    const terrariumThread = tier === "software" ? "main" : "monolith";
    expect(findLoop(foot, "koi:frame", koiThread)?.ticks ?? 0, "koi:frame ticks").toBeGreaterThan(0);
    expect(findLoop(foot, "terrarium:tick", terrariumThread)?.ticks ?? 0, "terrarium:tick ticks").toBeGreaterThan(0);

    if (tier === "software") {
      expect(findLoop(foot, "awards-arena:tick", "main"), "software arena loop").toBeTruthy();
    } else {
      expect(foot.workers.wind?.batch, "wind batch").toBeTruthy();
      expect(foot.workers.arena, "arena thread reported").toBeTruthy();
      expect(foot.workers.arena.batch, "arena batch").toBeTruthy();
      expect(foot.workers.mineral, "mineral thread reported").toBeTruthy();
      expect(foot.workers.mineral.batch, "mineral batch").toBeTruthy();
      const mineralTasks = (foot.tasks as { id: string }[]).filter((t) =>
        t.id.startsWith("awards-arena:mineral:")
      );
      // The grain and stones 0 to 2 come from the first mineral worker; stones 3 and 4 are made by a
      // second one that is not attached to the registry (it keeps one entry per thread name).
      expect(mineralTasks.length, "grain + three stones").toBe(4);
    }
  });
  test("interval histograms: on-demand loops record their gaps, no loop records a sleep", async ({ page }) => {
    test.setTimeout(240_000);
    await openPerf(page);
    const tier: string = await page.evaluate(() => (window as any).__perf.snapshot().tier);
    await page.mouse.move(400, 400);

    // Every input the test gives is timestamped in the page; the longest gap
    // between two of them (from reset() to the final snapshot) is the test's
    // own longest pause.
    await page.evaluate(() => {
      const w = window as any;
      w.__inputTimes = [] as number[];
      const stamp = () => w.__inputTimes.push(performance.now());
      window.addEventListener("pointermove", stamp, { capture: true, passive: true });
      window.addEventListener("resize", stamp, { passive: true });
      w.__perf.reset();
      stamp();
    });

    // Continuous pointer movement (wind:splat-flush).
    for (let i = 0; i < 160; i += 1) {
      const a = (i / 160) * Math.PI * 4;
      await page.mouse.move(960 + Math.cos(a) * 500, 540 + Math.sin(a) * 300);
      await page.waitForTimeout(8);
    }

    // Continuous scrolling, one step per frame, from the top to the footer in
    // segments with pauses between them (projects-sheet, editorial, footer).
    const scrollSegment = (toFraction: number, durationMs: number) =>
      page.evaluate(
        ({ toFraction, durationMs }) =>
          new Promise<void>((resolve) => {
            const w = window as any;
            const max = document.documentElement.scrollHeight - window.innerHeight;
            const fromY = window.scrollY;
            const toY = Math.round(max * toFraction);
            const start = performance.now();
            const step = () => {
              const now = performance.now();
              const p = Math.min(1, (now - start) / durationMs);
              window.scrollTo(0, Math.round(fromY + (toY - fromY) * p));
              w.__inputTimes.push(now);
              if (p < 1) requestAnimationFrame(step);
              else resolve();
            };
            requestAnimationFrame(step);
          }),
        { toFraction, durationMs }
      );
    const PAUSE_MS = 1_500;
    for (const [to, ms] of [
      [0.3, 3_000],
      [0.55, 3_000],
      [0.8, 3_000],
      [1, 3_000],
    ]) {
      await scrollSegment(to, ms);
      await page.waitForTimeout(PAUSE_MS);
    }
    // The gallery paint queue repaints after a resize: scroll back to the
    // gallery and resize the window once, so it runs consecutive paint jobs.
    const gallery = await page.evaluate(() => {
      const el = document.querySelector('[data-zone="gallery"]');
      return el ? (el.getBoundingClientRect().top + window.scrollY) / (document.documentElement.scrollHeight - window.innerHeight) : 0.6;
    });
    await scrollSegment(Math.min(1, gallery + 0.02), 2_000);
    await page.setViewportSize({ width: 1700, height: 1000 });
    await page.waitForTimeout(PAUSE_MS);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(PAUSE_MS);

    const { s, longestPauseMs } = await page.evaluate(async () => {
      const w = window as any;
      w.__inputTimes.push(performance.now());
      await w.__perf.sync();
      const snap = w.__perf.snapshot();
      w.__inputTimes.push(performance.now());
      const t = (w.__inputTimes as number[]).slice().sort((a, b) => a - b);
      let longest = 0;
      for (let i = 1; i < t.length; i += 1) longest = Math.max(longest, t[i] - t[i - 1]);
      return { s: snap, longestPauseMs: longest };
    });
    type Loop = LoopJson & { interval: number[]; resumes: number; maxIntervalMs: number };
    const loops = s.loops as Loop[];
    const samples = (l: Loop) => l.interval.reduce((n, v) => n + v, 0);
    log("longest input pause (ms)", Math.round(longestPauseMs));
    log(
      "interval summary",
      loops.map(
        (l) =>
          `${l.id}@${l.thread} ticks=${l.ticks} intervals=${samples(l)} resumes=${l.resumes} maxIntervalMs=${l.maxIntervalMs.toFixed(1)}`
      )
    );

    const onDemand = [
      "projects-sheet:scroll",
      "wind:splat-flush",
      "gallery-mountains:paint-queue",
      "editorial:scroll",
      "footer-ridgeline:wipe",
    ];
    for (const id of onDemand) {
      const loop = loops.find((l) => l.id === id && l.thread === "main");
      if (id === "wind:splat-flush" && tier === "software" && !loop) continue;
      expect(loop, `${id} registered`).toBeTruthy();
      expect(samples(loop!), `${id} interval samples`).toBeGreaterThan(0);
    }
    for (const l of loops) {
      expect(l.maxIntervalMs, `${l.id}@${l.thread} longest interval`).toBeLessThanOrEqual(longestPauseMs);
    }
  });
});

// ---------------------------------------------------------------------------
// P0-03 follow-up 2: the registry chunks arrive late or never.

/** Marker strings that exist only in perfWorkerApi.ts and perfApi.ts. */
const WORKER_API_MARKER = "perf:queue-dropped";
const MAIN_API_MARKER = "long-animation-frame";

type ChunkPlan = { workerDelayMs?: number; workerHang?: boolean; mainHang?: boolean };

/**
 * Routes every `/_next/static/chunks/*.js` request of the context (page and
 * workers). Routing turns Chrome's HTTP cache off, so the cache is modelled:
 * the first request for a URL takes `workerDelayMs`, requests for it while
 * that one is in flight wait for it, later ones are answered at once. A hung
 * chunk is never answered.
 */
async function routeChunks(page: Page, plan: ChunkPlan) {
  const first = new Map<string, Promise<void>>();
  const seen: { kind: string; url: string }[] = [];
  await page.context().route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
    const response = await route.fetch();
    const body = await response.body();
    const text = body.toString("utf8");
    const url = route.request().url();
    const isWorkerApi = text.includes(WORKER_API_MARKER);
    const isMainApi = text.includes(MAIN_API_MARKER);
    if (isWorkerApi || isMainApi) seen.push({ kind: isWorkerApi ? "worker" : "main", url: new URL(url).pathname });
    if ((isWorkerApi && plan.workerHang) || (isMainApi && plan.mainHang)) return; // never answered
    if (isWorkerApi && plan.workerDelayMs) {
      if (!first.has(url)) first.set(url, new Promise((r) => setTimeout(r, plan.workerDelayMs)));
      await first.get(url);
    }
    await route.fulfill({ response, body }).catch(() => {});
  });
  return seen;
}

/** Records, per Worker the page creates, the time each message type first arrived (ms after creation). */
async function recordWorkerMessages(page: Page) {
  await page.addInitScript(() => {
    const Original = window.Worker;
    const list: { created: number; first: Record<string, number> }[] = [];
    (window as any).__workerTimes = list;
    const Wrapped = function (this: unknown, url: string | URL, options?: WorkerOptions) {
      const worker = new Original(url, options);
      const rec = { created: performance.now(), first: {} as Record<string, number> };
      list.push(rec);
      worker.addEventListener("message", (event: MessageEvent) => {
        const type = (event.data as { type?: unknown } | null)?.type;
        if (typeof type === "string" && !(type in rec.first)) rec.first[type] = performance.now() - rec.created;
      });
      return worker;
    } as unknown as typeof Worker;
    Wrapped.prototype = Original.prototype;
    window.Worker = Wrapped;
  });
}

async function workerTimes(page: Page) {
  return page.evaluate(() =>
    ((window as any).__workerTimes as { first: Record<string, number> }[]).map((r) =>
      Object.fromEntries(Object.entries(r.first).map(([k, v]) => [k, Math.round(v)]))
    )
  );
}

/** Ready time (ms after creation) of each worker that posts "ready" (face and wind), in creation order. */
const readyTimes = (times: Record<string, number>[]) =>
  times.filter((t) => "ready" in t).map((t) => t.ready);

test.describe("frame registry chunks late or missing (?perf=headless)", () => {
  test("worker registry chunk delayed 2 s: worker start-up unchanged, every thread reports", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const run = async (delay: number) => {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await recordWorkerMessages(page);
      const seen = await routeChunks(page, { workerDelayMs: delay });
      await openStudio(page, "?perf=headless");
      await page.waitForFunction(() => "__perf" in window, null, { timeout: 10_000 });
      await page.waitForTimeout(4_000);
      const times = await workerTimes(page);
      // Every attached worker's registry loads after its chunk arrives and reports.
      const s = await waitForSnapshot(
        page,
        (snap) =>
          snap.syncMissing.length === 0 &&
          Object.values(snap.workers as Record<string, { loaded: boolean }>).every((w) => w.loaded),
        20_000
      );
      const block = Object.fromEntries(
        Object.entries(s.workers as Record<string, { registryBlockMs: number | null }>).map(([k, w]) => [
          k,
          w.registryBlockMs === null ? null : Math.round(w.registryBlockMs * 10) / 10,
        ])
      );
      await context.close();
      return { times, s, block, seen, errors };
    };
    // Interleaved: undelayed, delayed, undelayed, delayed.
    const plain = [await run(0)];
    const late = [await run(2_000)];
    plain.push(await run(0));
    late.push(await run(2_000));
    for (const [name, runs] of [["undelayed", plain], ["delayed 2 s", late]] as const) {
      for (const r of runs) {
        log(`${name}: message times`, r.times);
        log(`${name}: registryBlockMs`, r.block);
        log(`${name}: syncMissing / threads`, { missing: r.s.syncMissing, threads: Object.keys(r.s.workers) });
      }
    }
    expect(late[0].seen.some((x) => x.kind === "worker"), "the worker registry chunk was requested").toBe(true);
    const plainReady = plain.flatMap((r) => readyTimes(r.times));
    const lateReady = late.flatMap((r) => readyTimes(r.times));
    expect(lateReady.length, "workers that post ready").toBeGreaterThan(0);
    expect(lateReady.length).toBe(plainReady.length);
    // Before this change a 2 s delay moved every ready by about 2 s. Within noise now.
    const worstPlain = Math.max(...plainReady);
    for (const t of lateReady) expect(t, "ready time with the chunk 2 s late").toBeLessThan(worstPlain + 300);
    for (const r of late) {
      expect(r.s.syncMissing).toEqual([]);
      expect(r.errors).toEqual([]);
      for (const ms of Object.values(r.block)) if (ms !== null) expect(ms).toBeLessThan(100);
    }
  });

  test("worker registry chunk never answered: workers render, syncMissing lists them, no uncaught error", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    const warnings: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.text().includes("perfWorkerApi failed to load")) warnings.push(m.text());
    });
    await recordWorkerMessages(page);
    await routeChunks(page, { workerHang: true });
    await openPerf(page);
    // Loads start 1 s after a worker is created; they give up 10 s later. The
    // wind worker starts later than the others: wait for every thread's warning.
    await page.waitForTimeout(12_000);
    let s = await syncedSnapshot(page);
    for (let i = 0; i < 30; i++) {
      const threads = Object.keys(s.workers);
      if (threads.every((t) => warnings.some((w) => w.includes(` ${t} `)))) break;
      await page.waitForTimeout(500);
      s = await syncedSnapshot(page);
    }
    const times = await workerTimes(page);
    const threads = Object.keys(s.workers);
    log("hung worker chunk: message times", times);
    log("hung worker chunk: syncMissing / threads", { missing: s.syncMissing, threads });
    log("hung worker chunk: warnings", warnings);
    // The face worker still starts and renders: ready, then settled.
    expect(readyTimes(times).length, "workers posted ready").toBeGreaterThan(0);
    expect(times.some((t) => "settled" in t), "hero particles settled").toBe(true);
    // Main-thread loops keep counting.
    expect(findLoop(s, "hero-clouds:loop", "main")?.ticks ?? 0).toBeGreaterThan(0);
    // `workers` lists every thread that ever had a worker, with `terminated` set for one that
    // has ended (the mineral worker ends by itself after its synthesis, which the arena
    // warm-up can run before this point). `sync()` asks live workers only, so `syncMissing`
    // must list exactly the live threads, and never a terminated one.
    expect(threads.length).toBeGreaterThan(0);
    const liveThreads = threads.filter((t) => !s.workers[t].terminated);
    expect(liveThreads.length).toBeGreaterThan(0);
    expect([...s.syncMissing].sort(), "syncMissing is the live threads").toEqual([...liveThreads].sort());
    for (const t of threads.filter((t) => s.workers[t].terminated)) {
      expect(s.syncMissing, `terminated ${t} is not reported as a thread that failed to answer`).not.toContain(t);
    }
    for (const t of threads) expect(s.workers[t].loaded, `${t} loaded`).toBe(false);
    for (const t of threads) {
      const mine = warnings.filter((w) => w.includes(` ${t} `));
      expect(mine.length, `warnings for ${t}`).toBe(1);
      expect(mine[0], `cause named for ${t}`).toMatch(/timed out/i);
    }
    expect(errors).toEqual([]);
  });

  test("main-thread registry chunk never answered: __perf.ready rejects after the timeout, the queue stops growing", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const warnings: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.text().includes("perfApi failed to load")) warnings.push(m.text());
    });
    await routeChunks(page, { mainHang: true });
    await openStudio(page, "?perf=headless");
    await page.waitForFunction(() => "__perf" in window, null, { timeout: 10_000 });
    const ready: any = await page.evaluate(() =>
      Promise.race([
        (window as any).__perf.ready.then(
          () => ({ state: "resolved", at: performance.now() }),
          (e: Error) => ({ state: "rejected", at: performance.now(), message: String(e?.message ?? e) })
        ),
        new Promise((r) => setTimeout(() => r({ state: "pending", at: performance.now() }), 25_000)),
      ])
    );
    log("hung main chunk: ready", ready);
    expect(ready.state).toBe("rejected");
    expect(ready.message).toContain("perfApi failed to load");
    expect(ready.at, "rejected after the 15 s timeout").toBeGreaterThan(15_000);

    // Nothing is queued any more: events are only counted, and the heap stays flat.
    const cdp = await page.context().newCDPSession(page);
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize as number;
    };
    const dropped = () => page.evaluate(() => (window as any).__perf.queueDropped() as number);
    const scrollFor = async (ms: number) => {
      const end = Date.now() + ms;
      let dir = 1;
      while (Date.now() < end) {
        const [y, max] = await page.evaluate((d) => {
          window.scrollBy(0, d * 300);
          return [window.scrollY, document.documentElement.scrollHeight - window.innerHeight];
        }, dir);
        if (y >= max) dir = -1;
        if (y <= 0) dir = 1;
        await page.waitForTimeout(100);
      }
    };
    await scrollFor(3_000);
    const h0 = await heap();
    const d0 = await dropped();
    await scrollFor(20_000);
    const h1 = await heap();
    const d1 = await dropped();
    log("hung main chunk: heap (KB) / dropped", { heapKB: [Math.round(h0 / 1024), Math.round(h1 / 1024)], dropped: [d0, d1] });
    expect(d1, "events after the timeout are counted, not kept").toBeGreaterThan(d0);
    expect(h1 - h0, "heap growth over 20 s of scrolling").toBeLessThan(1024 * 1024);
    expect(warnings.length, "one warning").toBe(1);
    expect(warnings[0]).toContain("no answer in 15 s");
    expect(errors).toEqual([]);
  });
});

test.describe("listener count (?perf=headless)", () => {
  test("the registry's listener total is the same on 10 loads", async ({ browser }) => {
    test.setTimeout(300_000);
    const totals: number[] = [];
    const maps: Record<string, number>[] = [];
    for (let i = 0; i < 10; i++) {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();
      // Only page.evaluate: locators and waitForFunction install Playwright's own
      // window listeners in the page, before or after the registry depending on timing.
      const until = async (fn: () => boolean, what: string) => {
        for (let t = 0; t < 300; t++) {
          if (await page.evaluate(fn)) return;
          await page.waitForTimeout(100);
        }
        throw new Error(`timed out waiting for ${what}`);
      };
      await page.goto("/?perf=headless", { waitUntil: "commit" });
      await until(() => typeof (window as any).__perf?.snapshot === "function", "__perf");
      await page.evaluate(() => (window as any).__perf.ready.catch(() => {}));
      await until(() => !document.querySelector("[data-loader]"), "loader");
      await page.waitForTimeout(1_000);
      const l = await page.evaluate(() => (window as any).__perf.snapshot().listeners as Record<string, number>);
      maps.push(l);
      totals.push(Object.values(l).reduce((n, v) => n + v, 0));
      await context.close();
    }
    log("listener totals over 10 loads", totals);
    log("listener keys (first load)", maps[0]);
    for (let i = 1; i < maps.length; i++) {
      const keys = new Set([...Object.keys(maps[0]), ...Object.keys(maps[i])]);
      const diff = [...keys].filter((k) => (maps[0][k] ?? 0) !== (maps[i][k] ?? 0)).map((k) => `${k}:${maps[0][k] ?? 0}->${maps[i][k] ?? 0}`);
      if (diff.length) log(`listener keys differing in load ${i + 1}`, diff);
    }
    expect(new Set(totals).size, "one value").toBe(1);
  });
});
