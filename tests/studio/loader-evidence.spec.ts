/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * Evidence for the owner (not a gate): loader stills and expansion frame
 * timing, written to docs/perf/review/loader/. Skipped unless
 * LOADER_EVIDENCE=1. Headless only; frame timing here is the headless
 * compositor's, not a real display's.
 */
const OUT = path.resolve(__dirname, "../../docs/perf/review/loader");
const run = process.env.LOADER_EVIDENCE === "1";

const PROFILES = [
  { name: "desktop", viewport: { width: 1440, height: 844 }, dsf: 2, mobile: false },
  { name: "phone", viewport: { width: 412, height: 915 }, dsf: 2, mobile: true },
] as const;

async function waitLoader(page: Page, cond: string, ms = 60_000) {
  await page.waitForFunction(cond, null, { timeout: ms, polling: 50 });
}

test.describe("loader evidence", () => {
  test.skip(!run, "set LOADER_EVIDENCE=1");
  test.describe.configure({ mode: "serial" });

  for (const p of PROFILES) {
    test(`stills ${p.name}`, async ({ browser }) => {
      test.setTimeout(300_000);
      fs.mkdirSync(OUT, { recursive: true });
      const ctx = await browser.newContext({
        viewport: p.viewport,
        deviceScaleFactor: p.dsf,
        isMobile: p.mobile,
        hasTouch: p.mobile,
      });
      const page = await ctx.newPage();
      const shot = async (name: string) => page.screenshot({ path: path.join(OUT, `${p.name}-${name}.png`) });
      try {
        const base = "freeze=4000&seed=1";
        // First picture, mid-count, a later picture.
        await page.goto(`/?loader=0&${base}`, { waitUntil: "load" });
        await waitLoader(page, "document.querySelector('.studio-loader-pic[data-on=true] img')?.complete === true");
        await page.waitForTimeout(500);
        await shot("1-first-picture-00");
        await page.goto(`/?loader=0.5&${base}`, { waitUntil: "load" });
        await page.waitForTimeout(800);
        await shot("2-mid-count-30");
        await page.goto(`/?loader=0.83&freeze=3000&seed=1`, { waitUntil: "load" });
        await page.waitForTimeout(1_500);
        await shot("3-later-picture-49");

        // Hero-background picture, then three frames of the expansion.
        await page.goto(`/?loader=1&${base}`, { waitUntil: "load" });
        await waitLoader(page, "window.__loader?.phase === 'cut'");
        await page.waitForTimeout(800);
        await shot("4-hero-background-picture");
        await page.evaluate(() => (window as any).__loader.release());
        await waitLoader(page, "window.__loader.phase === 'expanding'");
        await page.evaluate(() => {
          document.getAnimations().forEach((a) => a.pause());
        });
        for (const f of [0.25, 0.5, 0.75]) {
          await page.evaluate((frac) => {
            document.getAnimations().forEach((a) => {
              a.currentTime = 450 + 1100 * frac;
            });
          }, f);
          await page.waitForTimeout(250);
          await shot(`5-expansion-${Math.round(f * 100)}`);
        }
        // Finished Hero.
        await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
        await page.waitForFunction(() => !document.querySelector("[data-loader]"), null, { timeout: 30_000 });
        await page.waitForTimeout(3_000);
        await shot("6-finished-hero");

        // Acceleration-off line, and with its steps open.
        await page.goto(`/?loader=0.5&tier=software&${base}`, { waitUntil: "load" });
        await page.locator("[data-loader-notice]").waitFor({ timeout: 20_000 });
        await page.waitForTimeout(500);
        await shot("7-acceleration-off-line");
        await page.getByRole("button", { name: "How to turn it on" }).click();
        await page.waitForTimeout(300);
        await shot("8-acceleration-off-steps");
      } finally {
        await ctx.close();
      }
    });
  }

  test("frame timing of the reveal", async ({ browser }) => {
    test.setTimeout(300_000);
    fs.mkdirSync(OUT, { recursive: true });
    const results: Record<string, unknown> = {
      note: "Headless Chrome, production build. rAF intervals and long-animation-frame entries between loader:expand-start and loader:end (the 1100 ms expansion plus the 450 ms hold before it). Real-display smoothness is not measured here.",
    };
    for (const p of PROFILES) {
      for (const mode of ["natural", "hold-release"] as const) {
        const ctx = await browser.newContext({
          viewport: p.viewport,
          deviceScaleFactor: p.dsf,
          isMobile: p.mobile,
          hasTouch: p.mobile,
        });
        const page = await ctx.newPage();
        await page.addInitScript(() => {
          const w = window as any;
          w.__ft = { frames: [] as { t: number; dt: number }[], loaf: [] as any[] };
          let last = performance.now();
          const tick = (t: number) => {
            w.__ft.frames.push({ t, dt: t - last });
            last = t;
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          try {
            new PerformanceObserver((list) => {
              for (const e of list.getEntries() as any[]) {
                w.__ft.loaf.push({
                  start: e.startTime,
                  duration: e.duration,
                  blocking: e.blockingDuration,
                  scripts: (e.scripts ?? []).map((s: any) => `${s.invokerType}:${s.sourceURL?.split("/").pop() ?? ""}:${Math.round(s.duration)}`),
                });
              }
            }).observe({ type: "long-animation-frame", buffered: true });
          } catch {
            /* unsupported */
          }
        });
        await page.goto(mode === "natural" ? "/" : "/?loader=hold", { waitUntil: "commit" });
        if (mode === "hold-release") {
          await page.waitForFunction(() => (window as any).__loader?.phase === "cut", null, { timeout: 60_000 });
          await page.waitForTimeout(1_000);
          await page.evaluate(() => (window as any).__loader.release());
        }
        await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0, null, { timeout: 60_000 });
        await page.waitForTimeout(500);
        const r = await page.evaluate(() => {
          const w = window as any;
          const m = (n: string) => performance.getEntriesByName(n)[0]?.startTime ?? null;
          const marks = {
            start: m("loader:start"),
            sixty: m("loader:sixty"),
            cut: m("loader:cut"),
            expandStart: m("loader:expand-start"),
            end: m("loader:end"),
          };
          const within = (a: number, b: number) =>
            (w.__ft.frames as { t: number; dt: number }[]).filter((f) => f.t >= a && f.t <= b);
          const stats = (fr: { dt: number }[]) => ({
            frames: fr.length,
            worstFrameMs: Math.max(...fr.map((f) => f.dt)),
            over20ms: fr.filter((f) => f.dt > 20).length,
            over33ms: fr.filter((f) => f.dt > 33.4).length,
          });
          const reveal = within(marks.expandStart!, marks.end!);
          const sinceCut = within(marks.cut!, marks.end!);
          const loafIn = (a: number, b: number) =>
            (w.__ft.loaf as any[]).filter((e) => e.start + e.duration >= a && e.start <= b);
          const wholeLoader = within(marks.start!, marks.end!);
          return {
            marks,
            expansion: stats(reveal),
            cutToEnd: stats(sinceCut),
            wholeLoader: stats(wholeLoader),
            loafDuringCutToEnd: loafIn(marks.cut!, marks.end!),
            loafWholeLoader: loafIn(marks.start!, marks.end!),
          };
        });
        results[`${p.name}-${mode}`] = r;
        await ctx.close();
      }
    }
    fs.writeFileSync(path.join(OUT, "frame-timing.json"), JSON.stringify(results, null, 2));
  });
});
