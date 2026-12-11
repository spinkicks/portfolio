import { expect, test, type Browser, type Page } from "@playwright/test";
import { identity } from "../../app/components/studio/studioData";

/**
 * P0-04 diagnostics overlay: shown only with `?perf`, loaded on demand, sends
 * nothing; the copied report holds no personal data. The desktop tests run in
 * the `studio` project; the `@phone` test runs in `studio-phone`.
 * Observed values are printed with the `[perf-overlay]` prefix for the proof.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** `OVERLAY_MARKER` in `app/components/studio/core/perfOverlay.ts`. */
const MARKER = "perf-overlay-v1";
const HOST = "[data-perf-overlay]";
const HERO_LOOPS = ["hero-particles:tick", "hero-clouds:loop", "hero-fog:loop"];
const REPORT_KEYS = [
  "schema",
  "date",
  "build",
  "browser",
  "os",
  "display",
  "device",
  "memory",
  "contexts",
  "totals",
  "loops",
  "longFrames",
  "scroll",
  "switches",
  "registry",
];

function log(label: string, value: unknown) {
  console.log(`[perf-overlay] ${label}: ${JSON.stringify(value)}`);
}

async function waitCurtain(page: Page) {
  // The loader unmounts when the site is ready and the reveal has ended (no time cap; headless software GL needs about 12 s).
  // After "commit" the document can still be empty: without this the wait below passes before the loader's markup arrives.
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("[data-loader]")).toHaveCount(0, { timeout: 45_000 });
  // The withheld Hero parts fade in over 0.5 s and the loader hands over 0.7 s after that.
  await page.waitForTimeout(1_200);
}

/** Every same-origin JS request of a fresh context (page and worker loads) and its body. */
async function scriptsOf(browser: Browser, query: string, scroll: boolean) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  const urls = new Set<string>();
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/_next/static/chunks/") && url.pathname.endsWith(".js")) urls.add(url.pathname);
  });
  await page.goto(`/${query}`, { waitUntil: "commit" });
  await waitCurtain(page);
  await page.waitForTimeout(3_000);
  if (scroll) {
    const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    for (let step = 1; step <= 30; step++) {
      await page.evaluate((y) => window.scrollTo(0, y), Math.round((max * step) / 30));
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(1_500);
  }
  const hasPerf = await page.evaluate(() => "__perf" in window);
  const overlays = await page.locator(HOST).count();
  const withMarker: string[] = [];
  for (const u of urls) {
    if ((await (await context.request.get(u)).text()).includes(MARKER)) withMarker.push(u);
  }
  await context.close();
  return { requests: urls.size, hasPerf, overlays, withMarker };
}

/** A real touch drag (touchStart, moves every 16 ms, touchEnd) upward from (x, y); returns the scroll distance. */
async function swipeDistance(page: Page, x: number, y: number): Promise<number> {
  const before = await page.evaluate(() => window.scrollY);
  const cdp = await page.context().newCDPSession(page);
  const point = (py: number) => [{ x, y: py, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(y) });
  for (let i = 1; i <= 15; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(y - i * 20) });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(1_000);
  await cdp.detach();
  return (await page.evaluate(() => window.scrollY)) - before;
}

/** Every string value in `identity` (studioData.ts), compared programmatically. */
function identityStrings(): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(identity);
  // A one-letter link label ("X") cannot identify anyone and occurs in ordinary text.
  return out.filter((s) => s.length >= 2);
}

test.describe("perf overlay loading", () => {
  test("overlay chunk only with ?perf: absent without it and with ?perf=headless", async ({ browser }) => {
    test.setTimeout(180_000);
    const off = await scriptsOf(browser, "", true);
    const headless = await scriptsOf(browser, "?perf=headless", false);
    const on = await scriptsOf(browser, "?perf", false);
    log("requests", { off, headless, on });

    expect(off.hasPerf).toBe(false);
    expect(off.overlays, "no overlay without ?perf").toBe(0);
    expect(off.withMarker, "no overlay chunk requested without ?perf (load + full scroll)").toEqual([]);

    expect(headless.hasPerf, "__perf present with ?perf=headless").toBe(true);
    expect(headless.overlays, "no overlay with ?perf=headless").toBe(0);
    expect(headless.withMarker, "no overlay chunk requested with ?perf=headless").toEqual([]);

    // Positive control: the marker search finds the chunk when it is loaded.
    expect(on.overlays).toBe(1);
    expect(on.withMarker.length, "overlay chunk requested with ?perf").toBeGreaterThan(0);
  });
});

test.describe("perf overlay on (?perf)", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("appears, shows refresh, hero loops and contexts; copied report is complete and private", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(`${e.name}: ${e.message}`));
    const PRIVATE_MARK = "qz7privacymark";
    await context.addCookies([{ name: "pmark", value: `${PRIVATE_MARK}c`, url: "http://127.0.0.1:8433" }]);

    const t0 = Date.now();
    await page.goto(`/?perf&utm_x=${PRIVATE_MARK}q`, { waitUntil: "commit", referer: `http://referrer.test/${PRIVATE_MARK}r` });
    const host = page.locator(HOST);
    await expect(host, "overlay within 3 s").toBeAttached({ timeout: 3_000 });
    const appearedMs = Date.now() - t0;
    await page.evaluate((m) => localStorage.setItem("pmark", `${m}s`), PRIVATE_MARK);

    // After 2 s: refresh estimate, the three Hero loops, context counts.
    await page.waitForTimeout(2_000);
    const content = page.locator(`${HOST} .content`);
    const checkedAtMs = Date.now() - t0;
    await expect(content).toContainText(/refresh\s*\d+(\.\d)? Hz \(~\d+\)/, { timeout: 1_500 });
    for (const id of HERO_LOOPS) await expect(content).toContainText(id, { timeout: 1_500 });
    await expect(content).toContainText(/main\s*\d+\/\d+\s*\d+\/\d+\s*\d+\/\d+/, { timeout: 1_500 });
    const text = await content.innerText();
    log("timing", { appearedMs, checkedAtMs });
    log("overlay text", text.split("\n").slice(0, 40));

    // The zone is read from hit testing, so the loader (which covers the Hero while it counts) must be gone first.
    await waitCurtain(page);
    // Copy the report from the button's click (a user gesture), then read the clipboard.
    await host.getByRole("button", { name: "Copy report" }).click();
    await expect(host.getByRole("button", { name: "Copied" })).toBeVisible({ timeout: 3_000 });
    const report = await page.evaluate(() => navigator.clipboard.readText());
    const header = report.slice(0, report.indexOf("\n{"));
    const json = JSON.parse(report.slice(report.indexOf("\n{") + 1));
    log("report header", header);
    log("report", { ...json, loops: json.loops.length, contexts: json.contexts.length });

    expect(Object.keys(json)).toEqual(REPORT_KEYS);
    expect(json.schema).toBe(2);
    expect(json.date).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/);
    expect(json.display.refreshHz).toBeGreaterThan(0);
    expect(Object.keys(json.device).sort()).toEqual(
      ["cores", "dpr", "memoryGb", "pointer", "reducedMotion", "renderer", "screen", "tier", "tierForced", "viewport"]
    );
    for (const id of HERO_LOOPS) {
      expect(json.loops.some((l: any) => l.id === id), `report loop ${id}`).toBe(true);
    }
    const loop = json.loops.find((l: any) => l.id === "hero-clouds:loop");
    expect(Object.keys(loop.cost)).toEqual(["p50", "p95", "p99", "max"]);
    expect(Object.keys(loop.interval)).toEqual(["p50", "p95", "max", "recentMax", "resumes"]);
    expect(loop.onDemand, "hero-clouds runs every frame").toBe(false);
    expect(Object.keys(json.longFrames)).toEqual(["count", "maxMs", "recentMaxMs"]);
    expect(json.loops.some((l: any) => l.id === "perf-overlay:raf" && l.layer === "diagnostics")).toBe(true);
    expect(json.contexts.some((c: any) => c.thread === "main")).toBe(true);
    expect(json.scroll.scrollY % 10).toBe(0);
    // At the top the Hero is what hit testing finds at the viewport center.
    expect(Object.keys(json.scroll)).toEqual(["zone", "inView", "studioMounted", "scrollY"]);
    expect(json.scroll, "zones at the top").toMatchObject({ zone: "hero", studioMounted: true });
    expect(json.scroll.inView).toContain("hero");

    // Privacy: nothing from the URL, user agent, referrer, cookies, storage, locale, timezone or the page.
    const env = await page.evaluate(() => ({
      href: location.href,
      host: location.host,
      search: location.search,
      ua: navigator.userAgent,
      referrer: document.referrer,
      cookie: document.cookie,
      language: navigator.language,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }));
    log("env checked (lengths)", Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.length])));
    expect(env.referrer, "the test sets a referrer").toContain(PRIVATE_MARK);
    expect(env.cookie, "the test sets a cookie").toContain(PRIVATE_MARK);
    for (const [name, value] of Object.entries(env)) {
      if (value) expect(report.includes(value), `report contains ${name}`).toBe(false);
    }
    expect(report.includes(PRIVATE_MARK), "report contains URL, referrer, cookie or storage marker").toBe(false);
    for (const s of identityStrings()) {
      expect(report.includes(s), "report contains an identity string from studioData.ts").toBe(false);
    }
    // At the bottom the footer is in view; the zone named first is the one hit
    // testing finds at the viewport center.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(content).toContainText(/zone\s*[a-z]+ · in view: [a-z, ]*footer/, { timeout: 3_000 });
    const atCenter = await page.evaluate(() => {
      for (const el of document.elementsFromPoint(innerWidth / 2, innerHeight / 2)) {
        if (el.closest("[data-perf-overlay]")) continue;
        const z = el.closest("[data-zone]");
        if (z) return z.getAttribute("data-zone");
      }
      return null;
    });
    await expect(content).toContainText(new RegExp(`zone\\s*${atCenter} · in view`), { timeout: 3_000 });
    expect(await content.innerText()).not.toContain("(over");
    expect(pageErrors, "page errors (hydration included)").toEqual([]);
  });

  test("?perf&tier=software: the overlay works on the main-thread fallbacks", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?perf&tier=software", { waitUntil: "commit" });
    const host = page.locator(HOST);
    await expect(host).toBeAttached({ timeout: 5_000 });
    await waitCurtain(page);
    const content = page.locator(`${HOST} .content`);
    await expect(content).toContainText("software (forced)", { timeout: 5_000 });
    await expect(content).toContainText(/refresh\s*\d+(\.\d)? Hz/, { timeout: 5_000 });
    await expect(content).toContainText("switches", { timeout: 5_000 });
    await expect(content).toContainText("tier=software");
    await expect(content).toContainText("hero-particles:tick", { timeout: 5_000 });
    const snap = await page.evaluate(() => {
      const s = (window as any).__perf.snapshot();
      return { liveWebgl: s.totals.liveWebgl, threads: Object.keys(s.workers), loops: s.loops.map((l: any) => `${l.id}@${l.thread}:${l.active}`) };
    });
    log("software tier", snap);
    log("software overlay text", (await content.innerText()).split("\n").slice(0, 40));
  });

  test("minimize collapses to a badge; reset zeroes counters", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?perf", { waitUntil: "commit" });
    const host = page.locator(HOST);
    await expect(host).toBeAttached({ timeout: 5_000 });
    await waitCurtain(page);
    await page.waitForTimeout(2_000);
    await host.getByRole("button", { name: "Minimize" }).click();
    const badge = host.getByRole("button", { name: "Expand performance diagnostics" });
    await expect(badge).toBeVisible();
    await expect(host.getByRole("button", { name: "Copy report" })).toBeHidden();
    await expect(badge).toHaveText(/\d+ Hz · p95/, { timeout: 4_000 });
    // While minimized the overlay's own rAF runs one pair of frames per second.
    const ticksOf = () =>
      page.evaluate(
        () => (window as any).__perf.snapshot().loops.find((l: any) => l.id === "perf-overlay:raf")?.ticks ?? 0
      );
    const a = await ticksOf();
    await page.waitForTimeout(3_000);
    const minimizedPerS = ((await ticksOf()) - a) / 3;
    log("overlay rAF ticks per second while minimized", minimizedPerS);
    expect(minimizedPerS).toBeLessThanOrEqual(3);
    await badge.click();
    await expect(host.getByRole("button", { name: "Copy report" })).toBeVisible();
    const b = await ticksOf();
    await page.waitForTimeout(2_000);
    log("overlay rAF ticks per second while open", ((await ticksOf()) - b) / 2);

    await host.getByRole("button", { name: "Reset counters" }).click();
    const after = await page.evaluate(() => {
      const s = (window as any).__perf.snapshot();
      return s.loops.filter((l: any) => l.thread === "main").reduce((n: number, l: any) => n + l.ticks, 0);
    });
    log("main-thread ticks right after reset", after);
    expect(after).toBeLessThan(50);
  });
});

// ---------------------------------------------------------------------------
// P0-04 follow-up (verification items 5-8, 10, 11)

async function openOverlay(page: Page, query = "?perf") {
  await page.goto(`/${query}`, { waitUntil: "commit" });
  const host = page.locator(HOST);
  await expect(host).toBeAttached({ timeout: 5_000 });
  await waitCurtain(page);
  return host;
}

/** The overlay's text, read from its shadow root. */
const overlayText = (page: Page) =>
  page.evaluate((sel) => (document.querySelector(sel)?.shadowRoot?.querySelector(".content") as HTMLElement)?.innerText ?? "", HOST);

test.describe("perf overlay follow-ups (?perf)", () => {
  for (const mode of ["throws at once", "rejects later"] as const) {
    test(`copy falls back to a text box when the clipboard ${mode}`, async ({ page }) => {
      test.setTimeout(60_000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`${e.name}: ${e.message}`));
      await page.addInitScript((m) => {
        const fail = () => {
          if (m === "throws at once") throw new DOMException("Write permission denied.", "NotAllowedError");
          return Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
        };
        Object.defineProperty(Clipboard.prototype, "writeText", { value: fail, configurable: true });
      }, mode);
      const host = await openOverlay(page);
      await page.waitForTimeout(1_500);
      await host.getByRole("button", { name: "Copy report" }).click();
      const area = host.locator("textarea");
      await expect(area, "fallback text box").toBeVisible({ timeout: 2_000 });
      const value = await area.inputValue();
      expect(value).toContain("Studio perf report v2");
      expect(errors, "no uncaught error").toEqual([]);
    });
  }

  test("a 150 ms stall shows in the last 5 s and in the loops' recent interval", async ({ page }) => {
    test.setTimeout(90_000);
    const host = await openOverlay(page);
    // Let load-time long frames leave the 5 s window.
    await page.waitForTimeout(7_000);
    const before = await overlayText(page);
    await page.evaluate(() => {
      const end = performance.now() + 150;
      while (performance.now() < end) {
        // busy: a main-thread stall
      }
    });
    await page.waitForTimeout(2_300);
    const after = await overlayText(page);
    const lastFive = (t: string) => /last 5 s\s*(none|worst ([\d.]+) ms)/.exec(t);
    log("stall: last 5 s before / after", [lastFive(before)?.[0], lastFive(after)?.[0]]);
    const worst = Number(lastFive(after)?.[2] ?? 0);
    expect(worst, "worst frame of the last 5 s").toBeGreaterThanOrEqual(140);
    await expect(host.locator(".badge")).toHaveText(/long frame \d+ ms/);
    // An always-running main-thread loop (the overlay's own rAF runs on every
    // tier while the panel is open) shows the hitch in its recent interval.
    const s = await page.evaluate(() => (window as any).__perf.snapshot());
    const row = after.split("\n").find((l) => l.startsWith("perf-overlay:raf")) ?? "";
    log("stall: perf-overlay:raf row", row);
    const cells = row.trim().split(/\s+/);
    const recent = cells[cells.length - 2];
    expect(recent === ">100" || Number(recent) >= 140, `perf-overlay:raf int max 5s (${recent})`).toBe(true);
    expect(s.loaf.count).toBeGreaterThan(0);
  });

  test("input-driven loops are marked and their intervals labelled as input", async ({ page, context }) => {
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const host = await openOverlay(page);
    await page.waitForTimeout(1_500);
    // Scroll continuously through the projects sheet.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const max = document.documentElement.scrollHeight - innerHeight;
          const start = performance.now();
          const step = () => {
            const p = Math.min(1, (performance.now() - start) / 4000);
            scrollTo(0, Math.round(max * 0.45 * p));
            if (p < 1) requestAnimationFrame(step);
            else resolve();
          };
          requestAnimationFrame(step);
        })
    );
    await host.getByRole("button", { name: "Copy report" }).click();
    await expect(host.getByRole("button", { name: "Copied" })).toBeVisible({ timeout: 3_000 });
    const report = await page.evaluate(() => navigator.clipboard.readText());
    const json = JSON.parse(report.slice(report.indexOf("\n{") + 1));
    const onDemand = json.loops.filter((l: any) => l.onDemand).map((l: any) => `${l.id}@${l.thread}`);
    log("onDemand loops", onDemand);
    expect(onDemand).toContain("projects-sheet:scroll@main");
    for (const id of ["hero-clouds:loop", "perf-overlay:raf"]) {
      expect(json.loops.find((l: any) => l.id === id)?.onDemand, `${id} is not input-driven`).toBe(false);
    }
    // Shown as input-driven while active: no recent-interval figure for it.
    const text = await overlayText(page);
    for (const line of text.split("\n").filter((l) => l.includes("input-driven"))) {
      expect(line, "input-driven row").toMatch(/\binput\b/);
    }
  });

  test("zone names what hit testing finds on top, never a stacking guess", async ({ page }) => {
    test.setTimeout(90_000);
    await openOverlay(page);
    await page.waitForTimeout(1_500);
    const seen: { y: number; overlay: string; truth: string | null }[] = [];
    for (const y of [0, 300, 1200, 3100, 3300, 6000]) {
      await page.evaluate((v) => scrollTo(0, v), y);
      await page.waitForTimeout(1_300);
      const truth = await page.evaluate(() => {
        for (const el of document.elementsFromPoint(innerWidth / 2, innerHeight / 2)) {
          if (el.closest("[data-perf-overlay]")) continue;
          const z = el.closest("[data-zone]");
          if (z) return z.getAttribute("data-zone");
        }
        return null;
      });
      const zone = /zone\s*([^\n]*)/.exec(await overlayText(page))?.[1] ?? "";
      seen.push({ y: await page.evaluate(() => Math.round(scrollY)), overlay: zone, truth });
    }
    log("zones", seen);
    expect(seen[0].overlay.startsWith("hero"), "at the top the Hero is on top").toBe(true);
    for (const s of seen) {
      expect(s.overlay.split(" ")[0], `zone at y=${s.y}`).toBe(s.truth ?? "–");
      expect(s.overlay).not.toContain("(over");
    }
  });

  test("touch landscape (wider than 500 px): 44 px buttons; focus moves to the restoring control", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({
      viewport: { width: 915, height: 412 },
      deviceScaleFactor: 2.625,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const host = await openOverlay(page);
    await page.waitForTimeout(1_500);
    for (const name of ["Copy report", "Reset counters", "Minimize"]) {
      const box = await host.getByRole("button", { name }).boundingBox();
      log(`landscape button ${name}`, box);
      expect(box!.width, `${name} width`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `${name} height`).toBeGreaterThanOrEqual(44);
    }
    const focused = () =>
      page.evaluate((sel) => {
        const a = document.querySelector(sel)?.shadowRoot?.activeElement as HTMLElement | null;
        return a ? a.getAttribute("data-act") : document.activeElement?.tagName ?? null;
      }, HOST);
    await host.getByRole("button", { name: "Minimize" }).focus();
    await page.keyboard.press("Enter");
    expect(await focused(), "after Minimize").toBe("max");
    const badge = host.getByRole("button", { name: "Expand performance diagnostics" });
    const bbox = await badge.boundingBox();
    expect(bbox!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Enter");
    expect(await focused(), "after restore").toBe("min");
    await context.close();
  });

  test("on an older view the overlay says the Studio view is not mounted", async ({ page }) => {
    test.setTimeout(90_000);
    await openOverlay(page);
    await page.waitForTimeout(1_500);
    await page.getByRole("button", { name: "Switch portfolio version" }).click();
    await page.getByRole("button", { name: /^Switch to v2/ }).click();
    await expect(page.locator("[data-zone]")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(HOST)).toBeAttached();
    await expect.poll(() => overlayText(page), { timeout: 5_000 }).toContain("Studio view not mounted");
    log("older view zone", /zone\s*([^\n]*)/.exec(await overlayText(page))?.[1]);
  });
});

test("?perf on a phone: docked bottom sheet, 44 px buttons, page scrolls above it @phone", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/?perf", { waitUntil: "commit" });
  const host = page.locator(HOST);
  await expect(host).toBeAttached({ timeout: 5_000 });
  await waitCurtain(page);
  await page.waitForTimeout(2_000);

  const geo = await page.evaluate((sel) => {
    const el = document.querySelector(sel)!;
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, vw: innerWidth, vh: innerHeight };
  }, HOST);
  log("phone geometry", geo);
  expect(geo.vw).toBeLessThan(500);
  expect(Math.abs(geo.bottom - geo.vh), "docked to the bottom").toBeLessThanOrEqual(1);
  expect(geo.left).toBeLessThanOrEqual(1);
  expect(geo.right).toBeGreaterThanOrEqual(geo.vw - 1);
  expect(geo.height, "at most 45% of the viewport").toBeLessThanOrEqual(geo.vh * 0.45 + 0.5);

  for (const name of ["Copy report", "Reset counters", "Minimize"]) {
    const box = await host.getByRole("button", { name }).boundingBox();
    log(`button ${name}`, box);
    expect(box!.width, `${name} width`).toBeGreaterThanOrEqual(44);
    expect(box!.height, `${name} height`).toBeGreaterThanOrEqual(44);
  }
  const fontPx = await page.evaluate((sel) => {
    const root = document.querySelector(sel)!.shadowRoot!;
    let min = Infinity;
    for (const el of root.querySelectorAll(".panel, .panel *")) {
      if (!(el as HTMLElement).innerText?.trim()) continue;
      min = Math.min(min, parseFloat(getComputedStyle(el).fontSize));
    }
    return min;
  }, HOST);
  log("smallest overlay font px", fontPx);
  expect(fontPx).toBeGreaterThanOrEqual(12);

  // A touch swipe on the page above the sheet scrolls the page. Control: the
  // same swipe at the same point on a page without the overlay.
  const y = Math.round(geo.top * 0.6);
  const x = Math.round(geo.vw / 2);
  const withOverlay = await swipeDistance(page, x, y);
  const control = await page.context().newPage();
  await control.goto("/", { waitUntil: "commit" });
  await waitCurtain(control);
  await control.waitForTimeout(2_000);
  const withoutOverlay = await swipeDistance(control, x, y);
  await control.close();
  log("phone swipe scrolled px", { withOverlay, withoutOverlay, at: { x, y } });
  expect(withoutOverlay, "control: the swipe scrolls a page without the overlay").toBeGreaterThan(100);
  expect(withOverlay, "page scrolled by the swipe above the overlay").toBeGreaterThan(100);
});
