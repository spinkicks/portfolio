import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * P0-05 determinism and isolation hooks: `?freeze`, `?seed`, `?only`,
 * `?without`, `?null`, `?tier`. Runs in the `studio` project (headless Chrome,
 * 1920x1080). The page's GPU tier decides which paths run, so expectations
 * that depend on it are taken from `__perf.snapshot().tier`.
 *
 * Observed numbers are printed with the `[test-hooks]` prefix for the proof.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Snapshot = any;
type LoopJson = { id: string; thread: string; ticks: number; draws: number; active: boolean };
type DiffStats = {
  width: number;
  height: number;
  pixels: number;
  over2: number;
  over8: number;
  maxDiff: number;
};

const READY_TIMEOUT_MS = 20_000;

function log(label: string, value: unknown) {
  console.log(`[test-hooks] ${label}: ${JSON.stringify(value)}`);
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

async function waitPerfReady(page: Page) {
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

/** `window.__hooks` is defined by an on-demand chunk shortly after load. */
async function waitHooks(page: Page) {
  await page.waitForFunction(() => "__hooks" in window, null, { timeout: 10_000 });
}

async function syncedSnapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(async () => {
    const perf = (window as any).__perf;
    await perf.sync();
    return perf.snapshot();
  });
}

function ranLoops(s: Snapshot): LoopJson[] {
  return (s.loops as LoopJson[]).filter((l) => l.ticks > 0 || l.active);
}

function loopSummary(s: Snapshot) {
  return (s.loops as LoopJson[]).map(
    (l) => `${l.id}@${l.thread} ticks=${l.ticks} draws=${l.draws} active=${l.active}`
  );
}

function createdGl(s: Snapshot): { main: number; perThread: Record<string, number> } {
  const sum = (c: any) => (c?.webgl ?? 0) + (c?.webgl2 ?? 0);
  const perThread: Record<string, number> = {};
  for (const [t, v] of Object.entries(s.contexts.perThread as Record<string, any>)) {
    perThread[t] = sum(v.created);
  }
  return { main: sum(s.contexts.main.created), perThread };
}

async function scrollToY(page: Page, targetY: number, steps: number) {
  const startY = await page.evaluate(() => window.scrollY);
  for (let step = 1; step <= steps; step += 1) {
    const y = Math.round(startY + ((targetY - startY) * step) / steps);
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(150);
  }
}

/** Koi pond and terrarium revealed: 1.3 viewport heights into the page. */
async function scrollToMonolith(page: Page) {
  const y = await page.evaluate(() => Math.round(window.innerHeight * 1.3));
  await scrollToY(page, y, 10);
  await page.waitForTimeout(1_500);
}

async function scrollToFooter(page: Page, onStep?: () => Promise<void>) {
  const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  const startY = await page.evaluate(() => window.scrollY);
  const steps = 30;
  for (let step = 1; step <= steps; step += 1) {
    const y = Math.round(startY + ((max - startY) * step) / steps);
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(150);
    if (onStep && step % 5 === 0) await onStep();
  }
  await page.waitForTimeout(1_500);
}

/**
 * Decodes PNG screenshots in a blank page (so the page under test is not
 * touched) and returns per-pixel statistics.
 */
async function decodeStats(browser: Browser, a: Buffer, b: Buffer | null): Promise<DiffStats & { uniform?: number[] }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    return await page.evaluate(
      async ({ a64, b64 }) => {
        const decode = async (s: string) => {
          const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
          const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const c = new OffscreenCanvas(bmp.width, bmp.height);
          const ctx = c.getContext("2d")!;
          ctx.drawImage(bmp, 0, 0);
          return { w: bmp.width, h: bmp.height, d: ctx.getImageData(0, 0, bmp.width, bmp.height).data };
        };
        const A = await decode(a64);
        const pixels = A.w * A.h;
        if (b64 === null) {
          // Uniformity against the first pixel; report the distinct colours seen.
          let over2 = 0;
          let over8 = 0;
          let maxDiff = 0;
          const r0 = A.d[0];
          const g0 = A.d[1];
          const b0 = A.d[2];
          for (let i = 0; i < A.d.length; i += 4) {
            const d = Math.max(Math.abs(A.d[i] - r0), Math.abs(A.d[i + 1] - g0), Math.abs(A.d[i + 2] - b0));
            if (d > 2) over2++;
            if (d > 8) over8++;
            if (d > maxDiff) maxDiff = d;
          }
          return { width: A.w, height: A.h, pixels, over2, over8, maxDiff, uniform: [r0, g0, b0, A.d[3]] };
        }
        const B = await decode(b64);
        if (A.w !== B.w || A.h !== B.h) {
          return { width: -1, height: -1, pixels, over2: pixels, over8: pixels, maxDiff: 255 };
        }
        let over2 = 0;
        let over8 = 0;
        let maxDiff = 0;
        for (let i = 0; i < A.d.length; i += 4) {
          const d = Math.max(
            Math.abs(A.d[i] - B.d[i]),
            Math.abs(A.d[i + 1] - B.d[i + 1]),
            Math.abs(A.d[i + 2] - B.d[i + 2]),
            Math.abs(A.d[i + 3] - B.d[i + 3])
          );
          if (d > 2) over2++;
          if (d > 8) over8++;
          if (d > maxDiff) maxDiff = d;
        }
        return { width: A.w, height: A.h, pixels, over2, over8, maxDiff };
      },
      { a64: a.toString("base64"), b64: b ? b.toString("base64") : null }
    );
  } finally {
    await context.close();
  }
}

/** Two captures at the current position: `freezeCss()`, two `__perf` sync cycles, screenshot. */
async function twoShots(page: Page): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (let i = 0; i < 2; i += 1) {
    await page.evaluate(async () => {
      (window as any).__hooks.freezeCss();
      const perf = (window as any).__perf;
      await perf.sync();
      await perf.sync();
    });
    out.push(await page.screenshot());
  }
  return out;
}

type Position = "top" | "awards" | "bottom";

/** One load: two captures each at the top, with the Awards arena centred, and at the bottom. */
async function captureLoad(browser: Browser, query: string, positions: Position[]): Promise<Record<string, Buffer[]>> {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  try {
    await openStudio(page, query);
    await waitPerfReady(page);
    await waitHooks(page);
    await page.waitForTimeout(1_000);
    const shots: Record<string, Buffer[]> = {};
    if (positions.includes("top")) shots.top = await twoShots(page);
    if (positions.includes("awards")) {
      const y = await page.evaluate(() => {
        const el = document.querySelector('section[aria-label^="Recognition"]')!;
        const r = el.getBoundingClientRect();
        return Math.round(r.top + window.scrollY - (window.innerHeight - r.height) / 2);
      });
      await scrollToY(page, y, 30);
      // Hardware: wait for the grain and five stones; software: the arena draws on the main thread.
      await waitForSnapshot(
        page,
        (s) =>
          s.tier === "software" ||
          (s.tasks as { id: string }[]).filter((t) => t.id.startsWith("awards-arena:mineral:")).length >= 6,
        30_000
      );
      await page.waitForTimeout(2_500);
      shots.awards = await twoShots(page);
    }
    if (positions.includes("bottom")) {
      const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      await scrollToY(page, max, 20);
      await page.waitForTimeout(3_000);
      shots.bottom = await twoShots(page);
    }
    return shots;
  } finally {
    await context.close();
  }
}

/** Polls `sync()` + `snapshot()` until `ok` holds or the time runs out. */
async function waitForSnapshot(page: Page, ok: (s: Snapshot) => boolean, timeoutMs: number): Promise<Snapshot> {
  const deadline = Date.now() + timeoutMs;
  let s = await syncedSnapshot(page);
  while (!ok(s) && Date.now() < deadline) {
    await page.waitForTimeout(500);
    s = await syncedSnapshot(page);
  }
  return s;
}

/** Worst of all pairs among the four captures (two loads x two shots). */
async function repeatStats(browser: Browser, shots: Buffer[]) {
  let worst: DiffStats | null = null;
  for (let i = 0; i < shots.length; i += 1) {
    for (let j = i + 1; j < shots.length; j += 1) {
      const s = shots[i].equals(shots[j]) ? null : await decodeStats(browser, shots[i], shots[j]);
      if (s && (!worst || s.maxDiff > worst.maxDiff || s.over2 > worst.over2)) worst = s;
    }
  }
  return worst
    ? { identical: false, maxDiff: worst.maxDiff, over2Share: worst.over2 / worst.pixels, over8: worst.over8 }
    : { identical: true, maxDiff: 0, over2Share: 0, over8: 0 };
}

/** Console errors and warnings, and page errors, from the first load. */
function collectProblems(page: Page): string[] {
  const out: string[] = [];
  page.on("pageerror", (e) => out.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") {
      const url = m.location()?.url;
      out.push(`${m.type()}: ${m.text()}${url ? ` @ ${new URL(url).pathname}` : ""}`);
    }
  });
  return out;
}

/**
 * Entries also present at e9a3af3 (before P0-05) with no parameter; listed in
 * docs/perf/proofs/P0-05.md. Everything else fails the test.
 */
const BASELINE_CONSOLE: RegExp[] = [
  // Vercel Web Analytics script, absent from the local production server.
  /^error: Failed to load resource: the server responded with a status of 404 \(Not Found\) @ \/_vercel\/insights\/script\.js$/,
];

test.describe("test hooks off (no parameter)", () => {
  test("no __hooks without a hook parameter, also under ?perf", async ({ page }) => {
    test.setTimeout(60_000);
    await openStudio(page, "");
    expect(await page.evaluate(() => "__hooks" in window)).toBe(false);
    await openStudio(page, "?perf=headless");
    expect(await page.evaluate(() => "__hooks" in window)).toBe(false);
  });
});

test.describe("test hooks on", () => {
  test("?freeze=5000&seed=1: monolith screenshots with canvases repeat", async ({ browser }) => {
    test.setTimeout(240_000);
    const shots: Buffer[] = [];
    for (let load = 0; load < 2; load += 1) {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();
      await openStudio(page, "?freeze=5000&seed=1&perf=headless");
      await waitPerfReady(page);
      await waitHooks(page);
      const hooks = await page.evaluate(() => {
        const h = (window as any).__hooks;
        return { freezeMs: h.hooks.freezeMs, seed: h.hooks.seed, hasFreezeCss: typeof h.freezeCss };
      });
      expect(hooks).toEqual({ freezeMs: 5000, seed: 1, hasFreezeCss: "function" });
      await scrollToMonolith(page);
      for (let shot = 0; shot < 2; shot += 1) {
        const frozen = await page.evaluate(() => (window as any).__hooks.freezeCss());
        await page.evaluate(async () => {
          const perf = (window as any).__perf;
          await perf.sync();
          await perf.sync();
        });
        shots.push(await page.screenshot());
        if (shot === 0) log(`load ${load} freezeCss animations`, frozen);
      }
      const s = await syncedSnapshot(page);
      log(`load ${load} tier`, s.tier);
      log(`load ${load} loops`, loopSummary(s));
      await context.close();
    }
    const pairs: [number, number][] = [
      [0, 1],
      [2, 3],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
    ];
    let worst: DiffStats | null = null;
    let identical = true;
    for (const [i, j] of pairs) {
      const same = shots[i].equals(shots[j]);
      const stats = await decodeStats(browser, shots[i], shots[j]);
      log(`shot ${i} vs ${j}`, { bytesIdentical: same, ...stats });
      if (!same) identical = false;
      if (!worst || stats.maxDiff > worst.maxDiff || stats.over2 > worst.over2) worst = stats;
    }
    log("determinism", { bytesIdentical: identical, worst });
    expect(worst!.width, "same screenshot size").toBeGreaterThan(0);
    // MEASUREMENT.md tolerance: at most 0.1% of pixels differ by more than 2/255, none by more than 8/255.
    expect(worst!.over8, "pixels differing by more than 8/255").toBe(0);
    expect(worst!.over2 / worst!.pixels, "share of pixels differing by more than 2/255").toBeLessThanOrEqual(0.001);
  });

  test("?only=hero-clouds: only cloud loops run, one live WebGL context on hardware", async ({ page }) => {
    test.setTimeout(90_000);
    await openStudio(page, "?only=hero-clouds&perf=headless");
    await waitPerfReady(page);
    await waitHooks(page);
    const only = await page.evaluate(() => [...((window as any).__hooks.hooks.only as Set<string>)]);
    expect(only).toEqual(["hero-clouds"]);
    await page.waitForTimeout(2_000);
    const s = await syncedSnapshot(page);
    log("only=hero-clouds tier", s.tier);
    log("only=hero-clouds loops", loopSummary(s));
    log("only=hero-clouds totals", s.totals);
    const ran = ranLoops(s).map((l) => l.id);
    const foreign = ran.filter((id) => !id.startsWith("hero-clouds:") && !id.startsWith("damper:"));
    expect(foreign, "loops that ran outside hero-clouds").toEqual([]);
    expect(ran.some((id) => id.startsWith("hero-clouds:")), "a hero-clouds loop ran").toBe(true);
    // Software tier: the clouds are Canvas2D (no WebGL at all).
    expect(s.totals.liveWebgl).toBe(s.tier === "software" ? 0 : 1);
  });

  test("?without=awards-arena: no arena thread and no mineral task to the footer", async ({ page }) => {
    test.setTimeout(150_000);
    await openStudio(page, "?without=awards-arena&perf=headless");
    await waitPerfReady(page);
    await scrollToFooter(page);
    const s = await syncedSnapshot(page);
    log("without=awards-arena tier", s.tier);
    log("without=awards-arena workers", Object.keys(s.workers));
    const mineralTasks = (s.tasks as { id: string }[]).filter((t) => t.id.includes("mineral"));
    log("without=awards-arena mineral tasks", mineralTasks);
    expect(s.workers.arena, "arena thread").toBeUndefined();
    expect(s.workers.mineral, "mineral thread").toBeUndefined();
    expect(mineralTasks).toEqual([]);
    expect(ranLoops(s).filter((l) => l.id.startsWith("awards-arena:"))).toEqual([]);
  });

  test("?tier=software: zero WebGL contexts created through the whole scroll", async ({ page }) => {
    test.setTimeout(150_000);
    await openStudio(page, "?tier=software&perf=headless");
    await waitPerfReady(page);
    const seen: { main: number; perThread: Record<string, number> }[] = [];
    const check = async () => {
      const s = await syncedSnapshot(page);
      expect(s.tier).toBe("software");
      seen.push(createdGl(s));
    };
    await check();
    await scrollToFooter(page, check);
    await check();
    log("tier=software created WebGL (main, per thread) per check", seen);
    for (const c of seen) {
      expect(c.main, "main-thread WebGL contexts created").toBe(0);
      for (const [t, n] of Object.entries(c.perThread)) expect(n, `WebGL contexts created on ${t}`).toBe(0);
    }
  });

  test("?only=koi&null=1: the koi loop ticks and the koi area is flat #808080", async ({ page, browser }) => {
    test.setTimeout(120_000);
    await openStudio(page, "?only=koi&null=1&perf=headless");
    await waitPerfReady(page);
    await scrollToMonolith(page);
    const deadline = Date.now() + 20_000;
    let s = await syncedSnapshot(page);
    const koiTicks = (snap: Snapshot) =>
      (snap.loops as LoopJson[]).filter((l) => l.id.startsWith("koi:")).reduce((n, l) => n + l.ticks, 0);
    while (koiTicks(s) === 0 && Date.now() < deadline) {
      await page.waitForTimeout(500);
      s = await syncedSnapshot(page);
    }
    log("only=koi&null=1 tier", s.tier);
    log("only=koi&null=1 loops", loopSummary(s));
    expect(koiTicks(s), "koi loop ticks").toBeGreaterThan(0);
    const before = koiTicks(s);
    await page.waitForTimeout(1_000);
    const after = koiTicks(await syncedSnapshot(page));
    log("koi ticks over 1 s", { before, after });
    expect(after, "koi loop keeps ticking").toBeGreaterThan(before);

    const koiCanvas = page.locator('section[data-zone="monolith"] canvas').first();
    const box = await koiCanvas.boundingBox();
    expect(box, "koi canvas box").toBeTruthy();
    // Sample the pond area left of the terrarium canvas (which sits centred above it).
    const clip = {
      x: Math.round(box!.x + 40),
      y: Math.round(box!.y + box!.height * 0.25),
      width: Math.round(Math.min(320, box!.width * 0.15)),
      height: Math.round(box!.height * 0.5),
    };
    const shot = await page.screenshot({ clip });
    const stats = await decodeStats(browser, shot, null);
    log("koi area", { clip, ...stats });
    expect(stats.uniform!.slice(0, 3), "koi area colour").toEqual([128, 128, 128]);
    expect(stats.maxDiff, "koi area is uniform").toBe(0);
  });
});

test.describe("test hooks: hydration and console", () => {
  for (const query of [
    "",
    "?only=hero-clouds",
    "?only=koi&null=1",
    "?without=awards-arena",
    "?tier=software",
    "?freeze=5000&seed=1",
    "?only=projects-sky",
    "?without=projects-sky",
    "?seed=0",
  ]) {
    test(`load ${query || "(no parameter)"}: no page error, no console error or warning`, async ({ page }) => {
      test.setTimeout(60_000);
      const problems = collectProblems(page);
      await openStudio(page, query);
      await page.waitForTimeout(4_000);
      if (query) expect(await page.evaluate(() => "__hooks" in window), "__hooks defined").toBe(true);
      const unexpected = problems.filter((p) => !BASELINE_CONSOLE.some((re) => re.test(p)));
      log(`console ${query || "(none)"}`, problems);
      expect(unexpected).toEqual([]);
    });
  }
});

test.describe("test hooks: repeat beyond the monolith (?freeze=5000)", () => {
  for (const tier of ["", "&tier=software"]) {
    test(`top, awards and bottom repeat${tier ? " (software tier)" : ""}`, async ({ browser }) => {
      test.setTimeout(300_000);
      const query = `?freeze=5000&seed=1&perf=headless${tier}`;
      const positions: Position[] = ["top", "awards", "bottom"];
      const loads = [await captureLoad(browser, query, positions), await captureLoad(browser, query, positions)];
      for (const pos of positions) {
        const stats = await repeatStats(browser, [...loads[0][pos], ...loads[1][pos]]);
        log(`repeat ${tier ? "software" : "hardware"} ${pos}`, stats);
        // MEASUREMENT.md tolerance (as in the monolith check).
        expect(stats.over8, `${pos}: pixels differing by more than 8/255`).toBe(0);
        expect(stats.over2Share, `${pos}: share differing by more than 2/255`).toBeLessThanOrEqual(0.001);
      }
    });
  }

  test("?seed=2 at the top repeats and differs from ?seed=1", async ({ browser }) => {
    test.setTimeout(180_000);
    const s1 = await captureLoad(browser, "?freeze=5000&seed=1&perf=headless", ["top"]);
    const s2a = await captureLoad(browser, "?freeze=5000&seed=2&perf=headless", ["top"]);
    const s2b = await captureLoad(browser, "?freeze=5000&seed=2&perf=headless", ["top"]);
    const self2 = await repeatStats(browser, [...s2a.top, ...s2b.top]);
    const vs1 = await decodeStats(browser, s1.top[0], s2a.top[0]);
    log("repeat seed=2 top", self2);
    log("seed=1 vs seed=2 top", { maxDiff: vs1.maxDiff, over2Share: vs1.over2 / vs1.pixels });
    expect(self2.over8, "?seed=2 repeats").toBe(0);
    expect(self2.over2Share).toBeLessThanOrEqual(0.001);
    expect(vs1.maxDiff, "?seed=2 changes the picture").toBeGreaterThan(0);
  });
});

test.describe("test hooks: disabled one-time work", () => {
  test("?without=gallery-sky skips the sky sprite bakes in the shared paint queue", async ({ browser }) => {
    test.setTimeout(180_000);
    const paintJobs = async (query: string) => {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();
      try {
        await openStudio(page, query);
        await waitPerfReady(page);
        const y = await page.evaluate(() => {
          const el = document.querySelector('section[aria-label^="Recognition"]')!;
          return Math.round(el.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3);
        });
        await scrollToY(page, y, 30);
        // Wait until the queue has drained (count stable for 2 s).
        let last = -1;
        let s = await syncedSnapshot(page);
        for (let i = 0; i < 20; i += 1) {
          const n = (s.tasks as { id: string }[]).filter((t) => t.id.startsWith("gallery-mountains:paint:")).length;
          if (n === last && n > 0) break;
          last = n;
          await page.waitForTimeout(2_000);
          s = await syncedSnapshot(page);
        }
        const skyTicks = (s.loops as LoopJson[]).filter((l) => l.id === "gallery-sky:tick").reduce((n, l) => n + l.ticks, 0);
        return { jobs: last, skyTicks, main2d: s.contexts.main.created["2d"] as number };
      } finally {
        await context.close();
      }
    };
    const withSky = await paintJobs("?perf=headless");
    const withoutSky = await paintJobs("?without=gallery-sky&perf=headless");
    log("paint-queue jobs", { withSky, withoutSky });
    expect(withSky.skyTicks, "sky ticks with the layer on").toBeGreaterThan(0);
    expect(withoutSky.skyTicks, "sky ticks with the layer off").toBe(0);
    // Paint-job counts also include timing-dependent repaints, so they are logged only.
    // Every sky bake creates one 2D canvas: 3 ribbon sprites, 2 pollen, 1 swallow;
    // plus the sky canvas's own context = 7 main-thread 2D contexts.
    expect(withSky.main2d - withoutSky.main2d, "2D contexts not created without the sky").toBe(7);
  });
});

/** Scrolls so that the Projects section is pinned, `fraction` viewport heights past its top. */
async function scrollToProjects(page: Page, fraction: number) {
  const y = await page.evaluate((f) => {
    const el = document.querySelector('section[data-zone="featured"]')!;
    return Math.round(el.getBoundingClientRect().top + window.scrollY + window.innerHeight * f);
  }, fraction);
  await scrollToY(page, y, 20);
  await page.waitForTimeout(2_000);
}

function tasksOutside(s: Snapshot, prefix: string): string[] {
  return (s.tasks as { id: string }[]).map((t) => t.id).filter((id) => !id.startsWith(prefix));
}

test.describe("test hooks: isolation of the remaining layers", () => {
  for (const layer of ["archive-preview", "experience-deck"] as const) {
    test(`?only=${layer}: only its own loops, no context, worker or foreign task to the footer`, async ({ page }) => {
      test.setTimeout(150_000);
      await openStudio(page, `?only=${layer}&perf=headless`);
      await waitPerfReady(page);
      await waitHooks(page);
      await scrollToFooter(page);
      // Bring the layer into view and hover it, so its own loop has a reason to run.
      const target =
        layer === "archive-preview" ? "[data-directory-item]" : '[data-deck-card][data-deck-depth="0"]';
      const el = page.locator(target).first();
      await el.scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      const box = (await el.boundingBox())!;
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
      for (let i = 1; i <= 10; i += 1) {
        await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * 0.5);
        await page.waitForTimeout(30);
      }
      await page.waitForTimeout(1_000);
      const s = await syncedSnapshot(page);
      log(`only=${layer} tier`, s.tier);
      log(`only=${layer} loops`, loopSummary(s));
      log(`only=${layer} workers`, Object.keys(s.workers));
      log(`only=${layer} contexts`, { main: s.contexts.main.created, totals: s.totals });
      log(`only=${layer} tasks`, (s.tasks as { id: string }[]).map((t) => t.id));
      const ran = ranLoops(s).map((l) => l.id);
      expect(ran.filter((id) => !id.startsWith(`${layer}:`)), "loops that ran outside the layer").toEqual([]);
      expect(ran.some((id) => id.startsWith(`${layer}:`)), `a ${layer} loop ran`).toBe(true);
      expect(Object.keys(s.workers), "workers").toEqual([]);
      expect(tasksOutside(s, `${layer}:`), "tasks outside the layer").toEqual([]);
      expect(s.contexts.main.created["2d"], "main-thread 2D contexts created").toBe(0);
      expect(s.totals.liveWebgl, "live WebGL contexts").toBe(0);
      expect(s.totals.live2d, "live 2D contexts").toBe(0);
    });
  }

  test("?only=hero-clouds: no gallery paint task and no stray 2D canvas to the footer", async ({ page }) => {
    test.setTimeout(150_000);
    await openStudio(page, "?only=hero-clouds&perf=headless");
    await waitPerfReady(page);
    await scrollToFooter(page);
    const s = await syncedSnapshot(page);
    const tasks = (s.tasks as { id: string }[]).map((t) => t.id);
    log("only=hero-clouds (footer) tier", s.tier);
    log("only=hero-clouds (footer) tasks", tasks);
    log("only=hero-clouds (footer) main contexts created", s.contexts.main.created);
    expect(tasks.filter((id) => id.startsWith("gallery-")), "gallery paint tasks").toEqual([]);
    expect(tasks.filter((id) => !id.startsWith("hero-clouds:")), "tasks outside hero-clouds").toEqual([]);
    // Software tier: the clouds themselves draw on one 2D canvas.
    expect(s.contexts.main.created["2d"], "main-thread 2D contexts").toBe(s.tier === "software" ? 1 : 0);
  });

  test("?only=projects-sky: the sky runs alone, without the sheet's own work", async ({ page }) => {
    test.setTimeout(150_000);
    await openStudio(page, "?only=projects-sky&perf=headless");
    await waitPerfReady(page);
    await waitHooks(page);
    await scrollToProjects(page, 1.2);
    const s = await syncedSnapshot(page);
    const dom = await page.evaluate(() => {
      const section = document.querySelector('section[data-zone="featured"]')!;
      const sky = section.querySelector('canvas[data-perf-layer="projects-sky"]') as HTMLCanvasElement;
      const own = [...section.querySelectorAll('[data-perf-layer="projects-sheet"]')];
      const r = sky.getBoundingClientRect();
      return {
        sectionDisplay: getComputedStyle(section).display,
        skyDisplay: getComputedStyle(sky).display,
        skyBox: [Math.round(r.top), Math.round(r.height)],
        skyBacking: [sky.width, sky.height],
        sheetOwnDisplay: own.map((e) => getComputedStyle(e).display),
        eagerImages: section.querySelectorAll('img[loading="eager"]').length,
      };
    });
    log("only=projects-sky tier", s.tier);
    log("only=projects-sky loops", loopSummary(s));
    log("only=projects-sky dom", dom);
    log("only=projects-sky contexts", s.contexts.main.created);
    const ran = ranLoops(s).map((l) => l.id);
    expect(ran.filter((id) => !id.startsWith("projects-sky:")), "loops outside projects-sky").toEqual([]);
    // Software tier: the sky draws single frames, no loop.
    if (s.tier !== "software") expect(ran, "the sky loop ran").toContain("projects-sky:atmos");
    expect((s.loops as LoopJson[]).filter((l) => l.id.startsWith("projects-sheet:") && l.ticks > 0)).toEqual([]);
    expect(Object.keys(s.workers), "workers").toEqual([]);
    expect(tasksOutside(s, "projects-sky:"), "tasks outside projects-sky").toEqual([]);
    expect(s.contexts.main.created["2d"], "the sky canvas and its sprite bakes").toBeGreaterThan(1);
    expect(dom.sectionDisplay).not.toBe("none");
    expect(dom.skyDisplay).not.toBe("none");
    expect(dom.skyBox[1], "sky canvas on screen").toBeGreaterThan(100);
    expect(dom.skyBacking[0], "sky canvas sized by its own code").not.toBe(300);
    expect(dom.sheetOwnDisplay, "the sheet's own content").toEqual(["none", "none"]);
    expect(dom.eagerImages, "card images warmed").toBe(0);
  });

  test("?without=projects-sky: the sheet runs, the sky does not", async ({ browser }) => {
    test.setTimeout(180_000);
    const run = async (query: string) => {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const page = await context.newPage();
      try {
        await openStudio(page, query);
        await waitPerfReady(page);
        await scrollToProjects(page, 1.6);
        const s = await syncedSnapshot(page);
        const sky = await page.evaluate(() => {
          const c = document.querySelector('canvas[data-perf-layer="projects-sky"]') as HTMLCanvasElement;
          return { display: getComputedStyle(c).display, backing: [c.width, c.height] };
        });
        const ticks = (prefix: string) =>
          (s.loops as LoopJson[]).filter((l) => l.id.startsWith(prefix)).reduce((n, l) => n + l.ticks, 0);
        return {
          tier: s.tier as string,
          sheetTicks: ticks("projects-sheet:"),
          skyTicks: ticks("projects-sky:"),
          main2d: s.contexts.main.created["2d"] as number,
          sky,
        };
      } finally {
        await context.close();
      }
    };
    const normal = await run("?perf=headless");
    const without = await run("?without=projects-sky&perf=headless");
    log("projects-sky on vs off", { normal, without });
    expect(without.sheetTicks, "the sheet loop ran").toBeGreaterThan(0);
    expect(without.skyTicks, "the sky loop ran").toBe(0);
    expect(without.sky.display, "sky canvas hidden").toBe("none");
    expect(without.sky.backing, "sky canvas never sized").toEqual([300, 150]);
    if (normal.tier !== "software") expect(normal.skyTicks, "the sky loop runs normally").toBeGreaterThan(0);
    expect(normal.main2d - without.main2d, "2D contexts not created without the sky").toBeGreaterThan(0);
  });
});

test.describe("test hooks: seeds and worker messages", () => {
  test("?seed=0 differs from ?seed=1", async ({ browser }) => {
    test.setTimeout(180_000);
    const s0 = await captureLoad(browser, "?freeze=5000&seed=0&perf=headless", ["top"]);
    const s1 = await captureLoad(browser, "?freeze=5000&seed=1&perf=headless", ["top"]);
    const self0 = await repeatStats(browser, s0.top);
    const vs1 = await decodeStats(browser, s0.top[0], s1.top[0]);
    log("seed=0 top, two shots", self0);
    log("seed=0 vs seed=1 top", { maxDiff: vs1.maxDiff, over2Share: vs1.over2 / vs1.pixels });
    expect(self0.over8, "?seed=0 is stable").toBe(0);
    expect(vs1.maxDiff, "?seed=0 changes the picture").toBeGreaterThan(0);
  });

  /**
   * Key sets of every worker init message (and the mineral `synthesize`) at
   * e9a3af3, before the switches existed, with no parameter: face (and
   * face-sw), koi, monolith, wind, arena, mineral. Recorded on f84a153 with
   * the same script, minus `hooks`, which is the only sender change between
   * the two commits.
   */
  const E9A3AF3_INIT_KEYS = [
    "canvas,cssHeight,cssWidth,dpr,gpuTier,maxCount,origin,reduceMotion,type",
    // Koi: `revealPx` was added with the revealed-rows scissor (Zone 2); the rest is as at e9a3af3.
    "active,canvas,cssHeight,cssWidth,dpr,gpuTier,origin,revealPx,type",
    "canvas,dpr,gpuTier,height,type,width",
    "canvas,gpuTier,height,type,width",
    "canvas,dpr,gpuTier,height,palettes,reducedMotion,type,useExternalMineralWorker,visible,width",
    "grainSize,rearSize,specs,stoneHeight,stoneWidth,type",
    // The second mineral worker (stones 3 and 4) is told not to make the grain.
    "grainSize,rearSize,skipGrain,specs,stoneHeight,stoneWidth,type",
  ];

  const recordInitKeys = async (browser: Browser, query: string) => {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await context.addInitScript(() => {
      const rec: { type: string; keys: string }[] = ((window as any).__initKeys = []);
      const orig = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, msg: any, ...rest: any[]) {
        if (msg && typeof msg === "object" && (msg.type === "init" || msg.type === "synthesize")) {
          rec.push({ type: msg.type, keys: Object.keys(msg).sort().join(",") });
        }
        return (orig as any).call(this, msg, ...rest);
      } as typeof orig;
    });
    const page = await context.newPage();
    try {
      await openStudio(page, query);
      await page.waitForTimeout(3_000);
      await scrollToFooter(page);
      await page.waitForTimeout(3_000);
      return (await page.evaluate(() => (window as any).__initKeys)) as { type: string; keys: string }[];
    } finally {
      await context.close();
    }
  };

  test("worker init messages carry no hooks key without a switch", async ({ browser }) => {
    test.setTimeout(180_000);
    const off = await recordInitKeys(browser, "");
    log("init keys, no parameter", off);
    expect(off.length, "init messages seen").toBeGreaterThanOrEqual(4);
    for (const m of off) {
      expect(m.keys.split(","), `${m.type} message`).not.toContain("hooks");
      expect(E9A3AF3_INIT_KEYS, `${m.type} keys as at e9a3af3`).toContain(m.keys);
    }
    const on = await recordInitKeys(browser, "?seed=1");
    log("init keys, ?seed=1", on);
    expect(on.length, "init messages seen under ?seed=1").toBeGreaterThanOrEqual(4);
    for (const m of on) expect(m.keys.split(","), `${m.type} message under ?seed=1`).toContain("hooks");
  });
});
