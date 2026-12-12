/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Loader (stage 1): counter, reveal, short form, switches, reduced motion,
 * the acceleration notice and "after the reveal the page is the page without
 * the loader". Production server on 127.0.0.1:8433. Switches are documented in
 * `docs/perf/tasks/CONVENTIONS.md` and `docs/perf/loader/READINESS.md`.
 */

type LoaderState = {
  phase: string;
  display: number;
  progress: number;
  form: string;
};

const LOADER = "[data-loader]";

/**
 * Records every distinct value of the counter, with the time of the frame that showed it: the
 * frame clock the counter itself steps by (a late callback would otherwise shorten the next gap).
 */
const COUNTER_LOG_SCRIPT = () => {
  const w = window as unknown as { __counterLog: { v: string; t: number }[] };
  w.__counterLog = [];
  const mo = new MutationObserver(() => {
    const el = document.querySelector("[data-counter]");
    if (!el) return;
    const v = el.textContent ?? "";
    const last = w.__counterLog[w.__counterLog.length - 1];
    if (!last || last.v !== v) w.__counterLog.push({ v, t: Number(document.timeline.currentTime ?? performance.now()) });
  });
  mo.observe(document, { childList: true, characterData: true, subtree: true });
};

/** Records when a loader picture comes on (`data-on="true"`) and when the cut to the Hero background happens. */
const PICTURE_LOG_SCRIPT = () => {
  const w = window as unknown as { __picLog: { what: "picture" | "cut"; t: number }[] };
  w.__picLog = [];
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target as HTMLElement;
      if (r.attributeName === "data-on" && el.dataset.on === "true") w.__picLog.push({ what: "picture", t: performance.now() });
      if (r.attributeName === "data-loader-cut" && el.hasAttribute("data-loader-cut")) w.__picLog.push({ what: "cut", t: performance.now() });
    }
  });
  mo.observe(document, { attributes: true, attributeFilter: ["data-on", "data-loader-cut"], subtree: true });
};

async function open(page: Page, query = "") {
  await page.goto(`/${query}`, { waitUntil: "commit" });
  // After "commit" the document can still be empty: a wait for `[data-loader]` to be gone
  // would pass before the loader's markup arrived and the test would run during the loader.
  await page.waitForLoadState("domcontentloaded");
}

async function loaderState(page: Page): Promise<LoaderState> {
  return page.evaluate(() => {
    const l = (window as any).__loader;
    return { phase: l.phase, display: l.display(), progress: l.progress(), form: l.form };
  });
}

async function waitFor(page: Page, fn: () => boolean, what: string, ms = 30_000) {
  await page.waitForFunction(fn, null, { timeout: ms, polling: 50 }).catch(() => {
    throw new Error(`timed out waiting for ${what}`);
  });
}

async function waitPhase(page: Page, phase: string, ms = 30_000) {
  await page.waitForFunction(
    (p) => (window as any).__loader?.phase === p,
    phase,
    { timeout: ms, polling: 50 }
  );
}

async function counterValues(page: Page): Promise<number[]> {
  const log = await page.evaluate(
    () => (window as any).__counterLog as { v: string; t: number }[]
  );
  return log.map((e) => Number(e.v));
}

async function counterLog(page: Page): Promise<{ v: number; t: number }[]> {
  const log = await page.evaluate(
    () => (window as any).__counterLog as { v: string; t: number }[]
  );
  return log.map((e) => ({ v: Number(e.v), t: e.t }));
}

/**
 * A climbing sequence of whole numbers starting at 0: one at a time at 60 frames per second and above;
 * a frame that arrived late (a slow browser) may take the steps wall-clock time calls for (60 a second).
 */
function expectPacedCounter(log: { v: number; t: number }[]): number[] {
  const values = log.map((e) => e.v);
  expect(values[0]).toBe(0);
  for (let i = 1; i < values.length; i++) {
    const gapMs = log[i].t - log[i - 1].t;
    const allowed = Math.max(1, Math.floor((gapMs * 60) / 1000) + 1);
    expect(values[i] - values[i - 1], `step ${i} of ${values.join(",")}`).toBeGreaterThanOrEqual(1);
    expect(values[i] - values[i - 1], `step ${i} (gap ${Math.round(gapMs)} ms) of ${values.join(",")}`).toBeLessThanOrEqual(allowed);
  }
  return values;
}

async function decodeStats(browser: Browser, a: Buffer, b: Buffer) {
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
        const B = await decode(b64);
        if (A.w !== B.w || A.h !== B.h) return { size: false, differing: -1, maxDiff: 255 };
        let differing = 0;
        let maxDiff = 0;
        for (let i = 0; i < A.d.length; i += 4) {
          const d = Math.max(
            Math.abs(A.d[i] - B.d[i]),
            Math.abs(A.d[i + 1] - B.d[i + 1]),
            Math.abs(A.d[i + 2] - B.d[i + 2]),
            Math.abs(A.d[i + 3] - B.d[i + 3])
          );
          if (d > 0) differing++;
          if (d > maxDiff) maxDiff = d;
        }
        return { size: true, differing, maxDiff };
      },
      { a64: a.toString("base64"), b64: b.toString("base64") }
    );
  } finally {
    await context.close();
  }
}

test.describe("loader", () => {
  test("the counter only climbs one number at a time and reads 60 only when every item is done", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.addInitScript(COUNTER_LOG_SCRIPT);
    const warnings: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text());
    });
    await open(page, "?loader=full&loaderHold=gate");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");

    // Every real item finishes; the held one does not.
    await waitFor(
      page,
      () => {
        const items = (window as any).__loader.snapshot().items as { id: string; status: string }[];
        // The prewarm tour starts only when every other item has settled, so it waits for the held one too.
        return items.filter((i) => i.id !== "gate" && i.id !== "prewarm").every((i) => i.status !== "pending");
      },
      "the real items to settle"
    );
    await page.waitForTimeout(1_000);

    // Held for 10 s: still on the loader, counter at most 59, no reveal started.
    const start = Date.now();
    while (Date.now() - start < 10_000) {
      const s = await loaderState(page);
      expect(s.phase, "still loading while an item is open").toBe("loading");
      expect(s.display).toBeLessThanOrEqual(59);
      expect(s.progress).toBeLessThan(1);
      await page.waitForTimeout(500);
    }
    await expect(page.locator(LOADER)).toHaveCount(1);
    await expect(page.locator("[data-loader][data-loader-cut]")).toHaveCount(0);

    const heldValues = await counterValues(page);
    expect(Math.max(...heldValues)).toBeLessThanOrEqual(59);

    // Release it: the counter finishes at 60, then the reveal happens.
    await page.evaluate(() => (window as any).__loader.finish("gate"));
    await waitFor(page, () => (window as any).__loader.phase !== "loading", "the reveal to start");
    expect((await loaderState(page)).display).toBe(60);
    const marks = await page.evaluate(() => ({
      sixty: performance.getEntriesByName("loader:sixty")[0]?.startTime,
      cut: performance.getEntriesByName("loader:cut")[0]?.startTime,
      expand: performance.getEntriesByName("loader:expand-start")[0]?.startTime,
    }));
    // The pictures flip on every visit, so the cut waits for the picture on screen to finish its half second: up to 500 ms
    // after 60. Without a hold the cut and the start of the expansion are the same moment.
    expect(marks.cut! - marks.sixty!).toBeLessThan(560);
    expect(Math.abs(marks.expand! - marks.cut!)).toBeLessThan(50);
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });

    const values = expectPacedCounter(await counterLog(page));
    expect(values[values.length - 1]).toBe(60);
    expect(values.filter((v) => v === 60).length).toBe(1);
    // Nothing failed, so nothing was logged by the loader.
    expect(warnings.filter((w) => w.includes("[loader]"))).toEqual([]);
  });

  test("pictures change every half second, and the Hero background takes the next slot and holds it before the expansion", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.addInitScript(PICTURE_LOG_SCRIPT);
    await open(page, "?loader=full&loaderHold=koi");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    // Everything else settles; koi keeps the loader up while the pictures flip.
    await waitFor(
      page,
      () => {
        const items = (window as any).__loader.snapshot().items as { id: string; status: string }[];
        return items.filter((i) => i.id !== "koi").every((i) => i.status !== "pending");
      },
      "the other items to settle",
      60_000
    );
    await waitFor(
      page,
      () => (window as any).__picLog.filter((e: { what: string }) => e.what === "picture").length >= 4,
      "four picture changes",
      60_000
    );
    // Finish loading just after a picture has come on: the worst case for a cut that does not wait.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const w = window as any;
          const n = w.__picLog.length;
          const poll = () => {
            if (w.__picLog.length > n) {
              setTimeout(() => {
                w.__loader.finish("koi");
                resolve();
              }, 60);
            } else requestAnimationFrame(poll);
          };
          poll();
        })
    );
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 20_000 });
    const { log, sixty, end } = await page.evaluate(() => ({
      log: (window as any).__picLog as { what: string; t: number }[],
      sixty: performance.getEntriesByName("loader:sixty")[0]?.startTime ?? -1,
      end: performance.getEntriesByName("loader:end")[0]?.startTime ?? -1,
    }));
    const pictures = log.filter((e) => e.what === "picture").map((e) => e.t);
    const cuts = log.filter((e) => e.what === "cut").map((e) => e.t);
    console.log(
      `[loader] picture slots ms: ${pictures.slice(1).map((t, i) => Math.round(t - pictures[i])).join(" ")}; last slot ${Math.round(cuts[0] - pictures[pictures.length - 1])}; cut ${Math.round(cuts[0] - sixty)} after 60; end ${Math.round(end - cuts[0])} after the cut`
    );
    expect(cuts.length).toBe(1);
    const cut = cuts[0];
    // Every picture gets its full half second, the one on screen when the counter reached 60 included.
    for (let i = 1; i < pictures.length; i++) expect(pictures[i] - pictures[i - 1]).toBeGreaterThanOrEqual(480);
    expect(cut - pictures[pictures.length - 1]).toBeGreaterThanOrEqual(480);
    // The cut comes on the next beat after 60, not at once and not seconds later.
    expect(sixty).toBeLessThanOrEqual(cut);
    expect(cut - sixty).toBeLessThan(1_500);
    // The Hero background holds one slot (500 ms), then the expansion (1100 ms).
    expect(end - cut).toBeGreaterThanOrEqual(1_580);
    expect(end - cut).toBeLessThan(2_300);
  });

  test("koi and terrarium are readiness items: the reveal does not start while either is open", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "?loader=full&loaderHold=koi");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    const ids = await page.evaluate(() => (window as any).__loader.snapshot().items.map((i: { id: string }) => i.id));
    expect(ids).toEqual(expect.arrayContaining(["koi", "terrarium"]));
    // Everything else settles; koi is held back.
    await waitFor(
      page,
      () => {
        const items = (window as any).__loader.snapshot().items as { id: string; status: string }[];
        return items.filter((i) => i.id !== "koi" && i.id !== "prewarm").every((i) => i.status !== "pending");
      },
      "the other items to settle"
    );
    const start = Date.now();
    while (Date.now() - start < 6_000) {
      const s = await loaderState(page);
      expect(s.phase, "still loading while koi is open").toBe("loading");
      expect(s.display).toBeLessThanOrEqual(59);
      await page.waitForTimeout(500);
    }
    await page.evaluate(() => (window as any).__loader.finish("koi"));
    await waitFor(page, () => (window as any).__loader.phase !== "loading", "the reveal to start");
    expect((await loaderState(page)).display).toBe(60);
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });

    // The same for the terrarium.
    await open(page, "?loader=full&loaderHold=terrarium");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await waitFor(
      page,
      () => {
        const items = (window as any).__loader.snapshot().items as { id: string; status: string }[];
        return items.filter((i) => i.id !== "terrarium" && i.id !== "prewarm").every((i) => i.status !== "pending");
      },
      "the other items to settle"
    );
    await page.waitForTimeout(4_000);
    expect((await loaderState(page)).phase).toBe("loading");
    await page.evaluate(() => (window as any).__loader.finish("terrarium"));
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 30_000 });
  });

  for (const held of ["wind", "awards-arena", "warmups"]) {
    test(`${held} is a readiness item: the reveal does not start while it is open`, async ({ page }) => {
      test.setTimeout(120_000);
      await open(page, `?loader=full&loaderHold=${held}`);
      await waitFor(page, () => Boolean((window as any).__loader), "__loader");
      const ids = await page.evaluate(() => (window as any).__loader.snapshot().items.map((i: { id: string }) => i.id));
      expect(ids).toEqual(expect.arrayContaining(["wind", "awards-arena", "warmups"]));
      // Everything else settles; the held item is kept back.
      await page
        .waitForFunction(
          (id) => {
            const items = (window as any).__loader.snapshot().items as { id: string; status: string }[];
            return items.filter((i) => i.id !== id && i.id !== "prewarm").every((i) => i.status !== "pending");
          },
          held,
          { timeout: 60_000, polling: 50 }
        )
        .catch(() => {
          throw new Error("timed out waiting for the other items to settle");
        });
      await page.waitForTimeout(3_000);
      const s = await loaderState(page);
      expect(s.phase, `still loading while ${held} is open`).toBe("loading");
      expect(s.display).toBeLessThanOrEqual(59);
      await page.evaluate((id) => (window as any).__loader.finish(id), held);
      await waitFor(page, () => (window as any).__loader.phase !== "loading", "the reveal to start");
      expect((await loaderState(page)).display).toBe(60);
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
    });
  }

  test("a failed wind, awards-arena or warmups does not hang the loader, and the failure is logged", async ({ page }) => {
    test.setTimeout(90_000);
    const warnings: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text());
    });
    await open(page, "?loader=full&loaderHold=wind,awards-arena,warmups");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await page.evaluate(() => {
      const l = (window as any).__loader;
      l.fail("wind", "simulated link error");
      l.fail("awards-arena", "simulated context lost");
      l.fail("warmups", "simulated decode failure");
    });
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 45_000 });
    expect(warnings.some((w) => w.includes('readiness item "wind" failed: simulated link error'))).toBe(true);
    expect(warnings.some((w) => w.includes('readiness item "awards-arena" failed: simulated context lost'))).toBe(true);
    expect(warnings.some((w) => w.includes('readiness item "warmups" failed: simulated decode failure'))).toBe(true);
  });

  test("without KHR_parallel_shader_compile (?noParallelCompile=1) every pipeline still reports warm and the reveal happens", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const warnings: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text());
    });
    await open(page, "?loader=hold&noParallelCompile=1");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await waitPhase(page, "cut", 120_000);
    const snap = await page.evaluate(() => (window as any).__loader.snapshot());
    expect(snap.failures).toEqual([]);
    for (const id of ["koi", "terrarium", "wind", "awards-arena", "warmups"]) {
      expect(snap.items.find((i: { id: string }) => i.id === id)?.status, id).toBe("done");
    }
    await page.evaluate(() => (window as any).__loader.release());
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
    expect(warnings.filter((w) => w.includes("[loader]"))).toEqual([]);
  });

  test("a failed koi or terrarium does not hang the loader, and the failure is logged", async ({ page }) => {
    test.setTimeout(90_000);
    const warnings: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text());
    });
    await open(page, "?loader=full&loaderHold=koi,terrarium");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await page.evaluate(() => {
      const l = (window as any).__loader;
      l.fail("koi", "simulated context lost");
      l.fail("terrarium", "simulated compile error");
    });
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 45_000 });
    expect(warnings.some((w) => w.includes('readiness item "koi" failed: simulated context lost'))).toBe(true);
    expect(warnings.some((w) => w.includes('readiness item "terrarium" failed: simulated compile error'))).toBe(true);
  });

  test("every pipeline reports on its own: koi, terrarium, wind, awards-arena and warmups are done, none failed, by the time the counter reads 60", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, "?loader=hold");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await waitPhase(page, "cut", 90_000);
    const snap = await page.evaluate(() => (window as any).__loader.snapshot());
    expect(snap.failures).toEqual([]);
    for (const id of ["koi", "terrarium", "wind", "awards-arena", "warmups"]) {
      expect(snap.items.find((i: { id: string }) => i.id === id)?.status, id).toBe("done");
    }
    await page.evaluate(() => (window as any).__loader.release());
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
  });

  test("a failed item does not hang the loader, and the failure is logged", async ({ page }) => {
    test.setTimeout(90_000);
    const warnings: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text());
    });
    await open(page, "?loader=full&loaderHold=fine,broken");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await page.evaluate(() => {
      const l = (window as any).__loader;
      l.finish("fine");
      l.fail("broken", "simulated failure");
    });
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 45_000 });
    expect(warnings.some((w) => w.includes('readiness item "broken" failed: simulated failure'))).toBe(true);
  });

  test("a repeat visit is recognised (form short) and plays the same picture sequence, the Hero background, the expansion", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    try {
      await open(page, "?loader=hold");
      await page.waitForSelector("[data-loader][data-loader-form]");
      const first = await page.evaluate(() => (window as any).__loader.form);
      expect(first, "a first visit gets the full form").toBe("full");
      await waitPhase(page, "cut");
      await page.evaluate(() => (window as any).__loader.release());
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });

      // Same context: the site's scripts now come from the browser cache.
      await open(page, "?loader=hold");
      await page.waitForSelector("[data-loader][data-loader-form]");
      await waitFor(page, () => Boolean((window as any).__loader), "__loader");
      expect(await page.evaluate(() => (window as any).__loader.form)).toBe("short");
      await waitPhase(page, "cut");
      // The sequence plays on a repeat visit too (decision O17): more pictures than the first were brought in.
      expect(await page.locator(".studio-loader-pic").count()).toBeGreaterThan(1);
      await page.evaluate(() => (window as any).__loader.release());
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
    } finally {
      await context.close();
    }
  });

  test("a repeat visit runs the whole reveal in order: 60, the cut on the picture beat, hold and expansion", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    try {
      // `?prewarm=off`: this test measures the loader's own timeline; the prewarm tour (about 8 s on top, see the
      // "prewarm tour" group) is the last readiness item and has its own tests.
      await open(page, "?prewarm=off");
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 60_000 });
      await open(page, "?prewarm=off");
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 30_000 });
      const marks = await page.evaluate(() =>
        Object.fromEntries(
          ["loader:start", "loader:sixty", "loader:cut", "loader:expand-start", "loader:end"].map((n) => [
            n,
            performance.getEntriesByName(n)[0]?.startTime ?? null,
          ])
        )
      );
      console.log(`[loader] repeat visit marks ms: ${JSON.stringify(marks)}`);
      const m = marks as Record<string, number>;
      expect(m["loader:start"]).toBeLessThan(m["loader:sixty"]);
      expect(m["loader:sixty"]).toBeLessThanOrEqual(m["loader:cut"]);
      expect(m["loader:cut"]).toBeLessThanOrEqual(m["loader:expand-start"]); // the same task, so the same millisecond is possible
      expect(m["loader:expand-start"]).toBeLessThan(m["loader:end"]);
      // 500 ms hold (one picture slot) plus 1100 ms expansion after the cut.
      expect(m["loader:end"] - m["loader:cut"]).toBeGreaterThanOrEqual(1_500);
      expect(m["loader:end"] - m["loader:cut"]).toBeLessThan(2_200);
      // The cut waits for the picture on screen to finish its half second, never longer.
      expect(m["loader:cut"] - m["loader:sixty"]).toBeLessThan(1_500);
      // The loader's length is not a goal (decision O15): this bound only catches a loader that hangs.
      expect(m["loader:end"] - m["loader:start"]).toBeLessThan(20_000);
    } finally {
      await context.close();
    }
  });

  test("?loader=skip shows no loader and leaves the Hero as it is", async ({ page }) => {
    await open(page, "?loader=skip");
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
    expect(await page.evaluate(() => (window as any).__loader.phase)).toBe("done");
    expect(
      await page.evaluate(() => (document.querySelector("[data-hero-stage]") as HTMLElement).style.transform)
    ).toBe("");
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByRole("button", { name: "Switch portfolio version" })).toBeVisible();
  });

  test("?loader=hold stays on the Hero-background picture until released", async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, "?loader=hold");
    await waitPhase(page, "cut");
    // Face, name and buttons are withheld; the Hero is scaled behind the opening.
    const held = await page.evaluate(() => {
      const hero = document.querySelector("[data-hero-stage]") as HTMLElement;
      const withheld = Array.from(document.querySelectorAll("[data-loader-withhold]")).map((el) => {
        const cs = getComputedStyle(el);
        return { opacity: cs.opacity, visibility: cs.visibility };
      });
      return { transform: hero.style.transform, withheld };
    });
    expect(held.transform).toMatch(/^scale\(0\.\d+\)$/);
    expect(held.withheld.length).toBeGreaterThanOrEqual(3);
    for (const w of held.withheld) expect(w.opacity === "0" || w.visibility === "hidden").toBe(true);
    await page.waitForTimeout(3_000);
    expect((await loaderState(page)).phase).toBe("cut");
    await expect(page.locator(LOADER)).toHaveCount(1);

    await page.evaluate(() => (window as any).__loader.release());
    await waitPhase(page, "expanding", 5_000);
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
    expect(
      await page.evaluate(() => (document.querySelector("[data-hero-stage]") as HTMLElement).style.transform)
    ).toBe("");
    await expect(page.getByRole("button", { name: "Switch portfolio version" })).toBeVisible();
    await expect(page.locator("[role=status]")).toHaveText("Loaded");
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("the page cannot be scrolled while the loader is up", async ({ page }) => {
    test.setTimeout(60_000);
    await open(page, "?loader=hold");
    await waitPhase(page, "cut");
    await page.mouse.move(400, 400);
    await page.mouse.wheel(0, 1200);
    await page.keyboard.press("PageDown");
    await page.keyboard.press("Space");
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.evaluate(() => (window as any).__loader.release());
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
  });

  test("reduced motion: one picture, no expansion, a direct cross-fade, the counter still honest", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    try {
      await page.addInitScript(COUNTER_LOG_SCRIPT);
      await open(page, "?loader=full");
      await waitFor(page, () => Boolean((window as any).__loader), "__loader");
      const heroTransforms: string[] = [];
      for (let i = 0; i < 60; i++) {
        const t = await page.evaluate(() => {
          const h = document.querySelector("[data-hero-stage]") as HTMLElement | null;
          return h ? h.style.transform : "";
        });
        heroTransforms.push(t);
        if ((await page.locator(LOADER).count()) === 0) break;
        await page.waitForTimeout(100);
      }
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 30_000 });
      expect(heroTransforms.every((t) => t === "")).toBe(true);
      expect(await page.locator("[data-loader-cut]").count()).toBe(0);
      expect(await page.locator(".studio-loader-pic").count()).toBe(0); // gone with the loader
      const values = expectPacedCounter(await counterLog(page));
      expect(values[values.length - 1]).toBe(60);
      const marks = await page.evaluate(() => ({
        cut: performance.getEntriesByName("loader:cut").length,
        expand: performance.getEntriesByName("loader:expand-start").length,
      }));
      expect(marks).toEqual({ cut: 0, expand: 0 });
    } finally {
      await context.close();
    }
  });

  test("the acceleration line appears with ?tier=software and not with ?tier=low", async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, "?tier=software&loader=hold");
    const notice = page.locator("[data-loader-notice]");
    await expect(notice).toBeVisible({ timeout: 15_000 });
    await expect(notice).toContainText("Graphics acceleration looks turned off. The site will run in a lighter mode.");
    const toggle = notice.getByRole("button", { name: "How to turn it on" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(notice.locator("ol li").first()).toBeVisible();
    // Opening the steps holds the reveal: the cut happens, the expansion does not start.
    await waitPhase(page, "cut");
    await page.evaluate(() => (window as any).__loader.release());
    await page.waitForTimeout(2_500);
    expect((await loaderState(page)).phase).toBe("cut");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await waitPhase(page, "expanding", 5_000);
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
  });

  test("a dismissed acceleration line is remembered; a weak but accelerated GPU stays silent", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    try {
      await open(page, "?tier=low&loader=hold");
      await waitPhase(page, "cut");
      await expect(page.locator("[data-loader-notice]")).toHaveCount(0);
      await page.evaluate(() => (window as any).__loader.release());
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });

      await open(page, "?tier=software&loader=hold");
      const notice = page.locator("[data-loader-notice]");
      await expect(notice).toBeVisible({ timeout: 15_000 });
      await notice.getByRole("button", { name: "Dismiss" }).click();
      await expect(notice).toHaveCount(0);
      await page.evaluate(() => (window as any).__loader.release());
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 30_000 });

      await open(page, "?tier=software&loader=hold");
      await waitPhase(page, "cut");
      await expect(page.locator("[data-loader-notice]")).toHaveCount(0);
      await page.evaluate(() => (window as any).__loader.release());
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
    } finally {
      await context.close();
    }
  });

  test("after the reveal the page is the page without the loader (frozen, at rest)", async ({ browser }) => {
    test.setTimeout(360_000);
    const query = "freeze=5000&seed=1&perf=headless";
    const shoot = async (loaderParam: string): Promise<Buffer> => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 844 }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      try {
        await open(page, `?${loaderParam}&${query}`);
        await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 60_000 });
        await page.waitForFunction(() => "__perf" in window && "__hooks" in window, null, { timeout: 10_000 });
        await page.evaluate(() => (window as any).__perf.ready.catch(() => {}));
        // Withheld parts have arrived (500 ms) and DAVID has faded in (1100 ms).
        await page.waitForTimeout(3_000);
        await page.evaluate(async () => {
          (window as any).__hooks.freezeCss();
          const perf = (window as any).__perf;
          await perf.sync();
          await perf.sync();
        });
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        expect(
          await page.evaluate(() => (document.querySelector("[data-hero-stage]") as HTMLElement).style.cssText)
        ).toBe("");
        return await page.screenshot();
      } finally {
        await context.close();
      }
    };
    const withLoader = await shoot("loader=full&prewarm=off");
    const withTour = await shoot("loader=full");
    const without = await shoot("loader=skip");
    const noise = await shoot("loader=skip");
    const loaderDiff = await decodeStats(browser, withLoader, without);
    const tourDiff = await decodeStats(browser, withTour, without);
    const noiseDiff = await decodeStats(browser, without, noise);
    console.log(
      `[loader] with-loader vs skip: ${JSON.stringify(loaderDiff)}; with the tour vs skip: ${JSON.stringify(tourDiff)}; skip vs skip (noise): ${JSON.stringify(noiseDiff)}`
    );
    expect(loaderDiff.size).toBe(true);
    // A frozen page at rest in headless Chrome is not bit-stable: some runs of the SAME URL differ
    // from each other by 1/255 on a few pixels up to a few thousand (the face-particle canvas and
    // other GL layers, which `freeze` holds in time but not in float rounding; seen with the loader
    // absent, the warm-up scheduler disabled and `without=hero-particles`). One skip-versus-skip run is
    // too thin a noise sample, so the rule is: at most 1/255 anywhere (or the noise maximum, if
    // larger) on no more than 0.05 % of the pixels (or the noise count, if larger). A loader
    // leftover is a visible layer, which this still catches.
    const allowedPixels = Math.max(noiseDiff.differing, Math.round(1440 * 844 * 0.0005));
    expect(loaderDiff.differing).toBeLessThanOrEqual(allowedPixels);
    expect(loaderDiff.maxDiff).toBeLessThanOrEqual(Math.max(noiseDiff.maxDiff, 1));
    // After the prewarm tour (the default): the Hero's hills differ by 1/255 on up to a few thousand pixels in
    // rows 280-840 (measured: 500 to 2 500 of 1.2 million, never more than 1 level; a plain scroll down and
    // back gives 26; the cover's 0.999 opacity during the tour roughly quadruples it). Any leftover layer
    // would show far more, or by more than 1 level.
    expect(tourDiff.size).toBe(true);
    expect(tourDiff.differing).toBeLessThanOrEqual(Math.max(noiseDiff.differing, Math.round(1440 * 844 * 0.005)));
    expect(tourDiff.maxDiff).toBeLessThanOrEqual(Math.max(noiseDiff.maxDiff, 1));
  });
});

test.describe("expansion", () => {
  // Without the prewarm tour the two frames are the same picture. After the tour the Hero's hills differ by one or two
  // levels of 255 over a few thousand pixels (measured: 1 200 to 4 000 pixels, at most 2 levels, whatever the tour's
  // variant; the cause is not established), so the same check runs with a looser bound.
  for (const tour of [false, true]) {
  test(`the last frame of the expansion and the first frame after the loader unmounts are the same picture${tour ? " (after the prewarm tour, within two levels)" : ""}`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1440, height: 844 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    try {
      await open(page, `?loader=hold&freeze=4000&seed=1&without=hero-particles${tour ? "" : "&prewarm=off"}`);
      await waitPhase(page, "cut");
      // The withheld parts and DAVID arrive after the unmount by design: hide them in both frames.
      await page.addStyleTag({
        content:
          '[data-loader-withhold]{display:none!important}[data-hero-stage]>div[aria-hidden="true"].z-\\[2\\]{visibility:hidden!important}',
      });
      await page.evaluate(() => (window as any).__loader.release());
      await waitPhase(page, "expanding", 5_000);
      // Hold every animation at its very end.
      await page.evaluate(() => {
        document.getAnimations().forEach((a) => {
          a.pause();
          a.currentTime = 500 + 1100;
        });
      });
      await page.waitForTimeout(400);
      const last = await page.screenshot();
      await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
      await page.waitForFunction(() => !document.querySelector("[data-loader]"), null, { timeout: 15_000 });
      const after = await page.screenshot();
      const diff = await decodeStats(browser, last, after);
      console.log(`[loader] last expansion frame vs first frame after unmount: ${JSON.stringify(diff)}`);
      expect(diff.size).toBe(true);
      // Run-to-run noise of the live Hero is a few pixels off by 1 (see the skip-vs-skip baseline below); an edge sliver was 4 500 pixels off by up to 92.
      expect(diff.differing).toBeLessThan(tour ? 8_000 : 1000);
      expect(diff.maxDiff).toBeLessThanOrEqual(2);
    } finally {
      await context.close();
    }
  });
  }
});

test.describe("loader on a phone @phone", () => {
  test("window geometry, counter, cut and expansion on a phone viewport @phone", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "?loader=hold");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    const g = await page.evaluate(() => {
      const w = document.querySelector(".studio-loader-window") as HTMLElement;
      const r = w.getBoundingClientRect();
      return { w: r.width, h: r.height, x: r.left, y: r.top, vw: innerWidth, vh: innerHeight };
    });
    const expectedW = Math.min(0.64 * g.vw, 320);
    expect(g.w).toBeCloseTo(expectedW, 0);
    expect(g.h).toBeCloseTo((expectedW * 9) / 16, 0);
    expect(g.x + g.w / 2).toBeCloseTo(g.vw / 2, 0);
    expect(g.y + g.h / 2).toBeCloseTo(g.vh / 2, 0);
    await waitPhase(page, "cut");
    expect((await loaderState(page)).display).toBe(60);
    await page.evaluate(() => (window as any).__loader.release());
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Switch portfolio version" })).toBeVisible();
  });
});

/**
 * The prewarm tour (`loader/prewarm.ts`): the last readiness item. Once every other item has settled it scrolls the
 * page through all of it under the loader, so the browser's own GPU programs are linked before the reveal, and puts
 * it back where it was. `?tier=high` keeps these tests on the hardware path whatever the machine's renderer is.
 */
const TOUR_LOG_SCRIPT = () => {
  const w = window as any;
  w.__tour = { ys: [] as number[], doneAt: {} as Record<string, number> };
  const tick = (now: number) => {
    const y = Math.round(window.scrollY);
    const ys = w.__tour.ys as number[];
    if (ys.length === 0 || ys[ys.length - 1] !== y) ys.push(y);
    try {
      const snap = w.__loader?.snapshot?.();
      if (snap) {
        for (const it of snap.items) {
          if (it.status !== "pending" && !(it.id in w.__tour.doneAt)) w.__tour.doneAt[it.id] = now;
        }
      }
    } catch {
      // the loader API is not there yet
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

async function marks(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() =>
    Object.fromEntries(
      performance
        .getEntriesByType("mark")
        .filter((m) => /^(loader:|prewarm:)/.test(m.name))
        .map((m) => [m.name, m.startTime])
    )
  );
}

async function tourLog(page: Page): Promise<{ ys: number[]; doneAt: Record<string, number> }> {
  return page.evaluate(() => (window as any).__tour);
}

test.describe("prewarm tour", () => {
  test("the tour runs last, and a held prewarm blocks the reveal", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(TOUR_LOG_SCRIPT);
    await open(page, "?loader=full&tier=high&loaderHold=prewarm");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await waitFor(page, () => performance.getEntriesByName("prewarm:end").length > 0, "the tour to end", 150_000);
    const m = await marks(page);
    const log = await tourLog(page);
    // Every other item had settled before the tour began, and the tour was a real scroll through the page.
    const others = Object.entries(log.doneAt).filter(([id]) => id !== "prewarm");
    expect(others.length).toBeGreaterThanOrEqual(10);
    for (const [id, t] of others) expect(t, `${id} settled before the tour`).toBeLessThanOrEqual(m["prewarm:start"] + 50);
    expect(Math.max(...log.ys)).toBeGreaterThan(1500);
    // The tour is over and the page is back at the top, but the held item keeps the loader up.
    await page.waitForTimeout(2_500);
    const s = await loaderState(page);
    expect(s.phase).toBe("loading");
    expect(s.display).toBeLessThanOrEqual(59);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const snap = await page.evaluate(() => (window as any).__loader.snapshot());
    expect(snap.items.find((i: { id: string }) => i.id === "prewarm")?.status).toBe("pending");
    expect(snap.items.filter((i: { id: string; status: string }) => i.id !== "prewarm" && i.status === "pending")).toEqual([]);
    await page.evaluate(() => (window as any).__loader.finish("prewarm"));
    await waitFor(page, () => (window as any).__loader.phase !== "loading", "the reveal to start");
    expect((await loaderState(page)).display).toBe(60);
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 15_000 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("the page ends where it started, the Hero is uncovered, and the item counts as done", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(TOUR_LOG_SCRIPT);
    await open(page, "?loader=full&tier=high");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 150_000 });
    const m = await marks(page);
    expect(m["prewarm:start"]).toBeGreaterThan(0);
    expect(m["prewarm:end"]).toBeGreaterThan(m["prewarm:start"]);
    expect(m["loader:sixty"]).toBeGreaterThanOrEqual(m["prewarm:end"]);
    const log = await tourLog(page);
    expect(Math.max(...log.ys)).toBeGreaterThan(1500);
    expect(log.ys[log.ys.length - 1]).toBe(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => document.querySelector('[data-zone="hero"]')?.hasAttribute("data-hero-covered"))).toBe(false);
    expect(await page.evaluate(() => (document.querySelector("[data-hero-stage]") as HTMLElement).style.cssText)).toBe("");
    const snap = await page.evaluate(() => (window as any).__loader.snapshot());
    expect(snap.items.find((i: { id: string }) => i.id === "prewarm")?.status).toBe("done");
    expect(snap.failures).toEqual([]);
  });

  test("after a reload from mid-page and with a hash link, the page ends where it does without the tour", async ({ browser }) => {
    test.setTimeout(300_000);
    const visit = async (query: string): Promise<{ reload: number; hash: number }> => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 844 } });
      const page = await context.newPage();
      try {
        await open(page, `?tier=high${query}`);
        await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 150_000 });
        await page.evaluate(() => window.scrollTo(0, 2400));
        await page.waitForTimeout(500);
        await page.reload({ waitUntil: "domcontentloaded" });
        await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 150_000 });
        await page.waitForTimeout(500);
        const reload = await page.evaluate(() => window.scrollY);
        await page.goto(`/?tier=high${query}#experience`, { waitUntil: "domcontentloaded" });
        await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 150_000 });
        await page.waitForTimeout(500);
        const hash = await page.evaluate(() => window.scrollY);
        return { reload, hash };
      } finally {
        await context.close();
      }
    };
    const withTour = await visit("");
    const without = await visit("&prewarm=off");
    expect(withTour).toEqual(without);
  });

  test("?prewarm=off runs no tour and the page never moves under the loader", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(TOUR_LOG_SCRIPT);
    await open(page, "?loader=full&tier=high&prewarm=off");
    await waitFor(page, () => Boolean((window as any).__loader), "__loader");
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 150_000 });
    const m = await marks(page);
    expect(Object.keys(m).filter((k) => k.startsWith("prewarm:"))).toEqual([]);
    const log = await tourLog(page);
    expect(Math.max(...log.ys)).toBe(0);
    const snap = await page.evaluate(() => (window as any).__loader.snapshot());
    expect(snap.items.map((i: { id: string }) => i.id)).not.toContain("prewarm");
  });

  test("?loader=skip runs no tour", async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(TOUR_LOG_SCRIPT);
    await open(page, "?loader=skip&tier=high");
    await page.waitForTimeout(6_000);
    const m = await marks(page);
    expect(Object.keys(m).filter((k) => k.startsWith("prewarm:"))).toEqual([]);
    expect(Math.max(...(await tourLog(page)).ys)).toBe(0);
  });

  test("the software tier runs the tour too, and the page is back at the top", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(TOUR_LOG_SCRIPT);
    await open(page, "?loader=full&tier=software");
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 150_000 });
    const m = await marks(page);
    expect(m["prewarm:end"]).toBeGreaterThan(m["prewarm:start"]);
    expect(Math.max(...(await tourLog(page)).ys)).toBeGreaterThan(1500);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("reduced motion keeps the tour, and the page is back at the top", async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ viewport: { width: 1440, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      await page.addInitScript(TOUR_LOG_SCRIPT);
      await open(page, "?loader=full&tier=high");
      await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 150_000 });
      const m = await marks(page);
      expect(m["prewarm:end"]).toBeGreaterThan(m["prewarm:start"]);
      expect(Math.max(...(await tourLog(page)).ys)).toBeGreaterThan(1500);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    } finally {
      await context.close();
    }
  });

  test("wheel, keys and a dragged scrollbar during the tour neither move it nor leave the page elsewhere", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(TOUR_LOG_SCRIPT);
    // Two viewports per stop, 40 frames at each, jumps and whole pixels (so every position is a stop): a tour of a few seconds to type into.
    await open(page, "?loader=full&tier=high&loaderHold=prewarm&prewarmStep=2&prewarmDwell=40&prewarmRamp=1&prewarmFrac=0");
    await waitFor(page, () => performance.getEntriesByName("prewarm:start").length > 0, "the tour to start", 150_000);
    await page.mouse.move(600, 400);
    while (await page.evaluate(() => performance.getEntriesByName("prewarm:end").length === 0)) {
      await page.mouse.wheel(0, 900);
      await page.keyboard.press("PageDown");
      await page.keyboard.press("End");
      await page.keyboard.press("Space");
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(500);
    const log = await tourLog(page);
    const dims = await page.evaluate(() => ({ vh: window.innerHeight }));
    const step = Math.max(200, Math.round(dims.vh * 2));
    const maxY = Math.max(...log.ys);
    for (const y of log.ys) {
      expect(y === 0 || y === maxY || y % step === 0, `scroll position ${y} is a stop of the tour (step ${step}, max ${maxY})`).toBe(true);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.evaluate(() => (window as any).__loader.finish("prewarm"));
    await expect(page.locator(LOADER)).toHaveCount(0, { timeout: 30_000 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});
