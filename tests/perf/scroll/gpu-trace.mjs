// Records one Chrome trace (browser-wide, so the GPU process is included) of: page load, the loader, and one full scroll
// of the page with the repository's touchpad stream, and saves the trace plus the page-side timing next to it.
// Usage (site already served, REPO = repo root; use your own Chrome debugging port):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9397 node tests/perf/scroll/gpu-trace.mjs --tag NAME
//        [--profile DIR (default: a new temp folder = fresh GPU shader cache; pass an existing DIR for a warm run)]
//        [--query "?..."] [--cats a,b,c (extra trace categories; `timeline` = renderer timeline set, `gpuservice` = per-context ids)] [--probe 1|0] [--scrollmarks 1|0] [--settle MS] [--out DIR]
//        [--up 1 (scroll back up to the top after the way down)] [--css "<style rules>" (injected after DOMContentLoaded; for taking one effect away)] [--scroll 1|0] [--maxy N (stop scrolling at this y; default the bottom)]
// --probe 1 (default): an in-page requestAnimationFrame logger (time and scrollY per frame). --probe 0: nothing is injected for
//   frames; --scrollmarks 1 (default) adds a passive scroll listener that writes `sy:<y>` user-timing marks so the trace knows
//   where the page was; with both at 0 the page runs untouched (the scroll driver writes `sy:` marks from outside every 100 ms
//   instead when --drivermarks 1).
// Writes OUT/NAME.trace.json (one event per line) and OUT/NAME.json (loader marks, rAF frames, driver clock anchors).
// Read it with gpu-links-sum.mjs. Closes only the Chrome it started (by PID). OUT defaults to the OS temp folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, newPage, BASE, sleep } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const TAG = arg("tag", "gpu");
const OUT = arg("out", path.join(os.tmpdir(), "gpu-links"));
const QUERY = arg("query", "");
const PROBE = arg("probe", "1") === "1";
const SMARKS = arg("scrollmarks", "1") === "1";
const DMARKS = arg("drivermarks", "0") === "1";
const SETTLE = Number(arg("settle", "1200"));
const SCROLL = arg("scroll", "1") === "1";
const UP = arg("up", "0") === "1"; // after the way down, scroll back up to the top the same way
const CSS = arg("css", "");
const MAXY = Number(arg("maxy", "0"));
const PORT = Number(process.env.CDP_PORT ?? 9397);
const PROFILE = arg("profile", "") || fs.mkdtempSync(path.join(os.tmpdir(), "gpu-links-prof-"));
const EXTRA = arg("cats", "").split(",").filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });
// gpu.angle carries ANGLE's program link / shader translate / D3D compile events (with the shader sources in the args),
// gpu the command-buffer scheduler events (context type per flush), viz the display compositor's draw events.
// --cats timeline adds the renderer timeline categories (needed only to look at renderer main-thread tasks).
const CATS = [
  "toplevel", "blink.user_timing", "gpu", "gpu.angle", "viz", ...EXTRA.flatMap((c) => c === "timeline" ? ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "disabled-by-default-devtools.timeline.stack", "cc", "disabled-by-default-v8.cpu_profiler"] : c === "gpuservice" ? ["disabled-by-default-gpu.service"] : [c]),
];

const spin = (ms) => sleep(ms);
const rnd = (a, b) => a + Math.random() * (b - a);

async function stopTrace(bcdp, file) {
  const done = new Promise((res) => bcdp.once("Tracing.tracingComplete", res));
  await bcdp.send("Tracing.end");
  const { stream } = await done;
  const fd = fs.openSync(file, "w");
  while (true) {
    const r = await bcdp.send("IO.read", { handle: stream, size: 4 << 20 });
    fs.writeSync(fd, r.base64Encoded ? Buffer.from(r.data, "base64") : r.data);
    if (r.eof) break;
  }
  fs.closeSync(fd);
  await bcdp.send("IO.close", { handle: stream });
}

const L = await launch({ profile: PROFILE, port: PORT, gpu: true });
console.log("chrome pid", L.pid, "profile", PROFILE);
try {
  const { page, cdp } = await newPage(L.browser);
  const bcdp = await L.browser.newBrowserCDPSession();
  if (SMARKS) await page.addInitScript(() => { addEventListener("scroll", () => { performance.mark("sy:" + (scrollY | 0)); }, { passive: true }); });
  if (PROBE) await page.addInitScript(() => {
    const R = (window.__rec = { frames: [] });
    const f = (t) => { R.frames.push([Math.round(t * 10) / 10, scrollY]); requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  await bcdp.send("Tracing.start", {
    traceConfig: { recordMode: "recordAsMuchAsPossible", traceBufferSizeInKb: 1500000, includedCategories: CATS },
    transferMode: "ReturnAsStream", streamFormat: "json", bufferUsageReportingInterval: 0,
  });
  const t0 = Date.now();
  await page.goto(BASE + "/" + QUERY, { waitUntil: "commit" });
  if (CSS) { await page.waitForLoadState("domcontentloaded"); await page.addStyleTag({ content: CSS }); }
  await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 || (document.querySelector("[data-zone]") && !document.querySelector("[data-loader]")), null, { timeout: 120000, polling: 100 });
  const loaderEndPerf = await page.evaluate(() => { const e = performance.getEntriesByName("loader:end")[0]; return e ? e.startTime : null; });
  await sleep(SETTLE);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const out = { tag: TAG, query: QUERY, profile: PROFILE, loadMs: Date.now() - t0, maxY, chrome: await L.browser.version() };
  if (SCROLL) {
    out.scrollStartPerf = await page.evaluate(() => performance.mark("SCROLL_START").startTime);
    let markTimer = null;
    if (DMARKS) markTimer = setInterval(() => { page.evaluate(() => performance.mark("sy:" + (scrollY | 0))).catch(() => {}); }, 100);
    let guard = 0;
    while (guard++ < 400) {
      const y = await page.evaluate(() => scrollY); if (y >= (MAXY && MAXY < maxY ? MAXY : maxY - 40)) break;
      const P = rnd(22, 40);
      for (let i = 0; i < 64; i++) {
        const d = i < 12 ? P * (i + 1) / 12 : i < 22 ? P : Math.max(5, P * Math.exp(-(i - 22) / 9));
        cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: Math.round(d) * 2 }).catch(() => {});
        await spin(rnd(8, 16));
      }
      await spin(rnd(250, 450));
    }
    if (UP) {
      await sleep(600);
      guard = 0;
      while (guard++ < 400) {
        const y = await page.evaluate(() => scrollY); if (y <= 40) break;
        const P = rnd(22, 40);
        for (let i = 0; i < 64; i++) {
          const d = i < 12 ? P * (i + 1) / 12 : i < 22 ? P : Math.max(5, P * Math.exp(-(i - 22) / 9));
          cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: -Math.round(d) * 2 }).catch(() => {});
          await spin(rnd(8, 16));
        }
        await spin(rnd(250, 450));
      }
    }
    await sleep(2500);
    if (markTimer) clearInterval(markTimer);
    await page.evaluate(() => performance.mark("SCROLL_END"));
  }
  out.loaderEndPerf = loaderEndPerf;
  out.marks = await page.evaluate(() => performance.getEntriesByType("mark").filter((m) => !m.name.startsWith("sy:")).map((m) => [m.name, m.startTime]));
  if (PROBE) out.frames = await page.evaluate(() => window.__rec.frames);
  await stopTrace(bcdp, path.join(OUT, TAG + ".trace.json"));
  fs.writeFileSync(path.join(OUT, TAG + ".json"), JSON.stringify(out));
  console.log("done", TAG, "load", out.loadMs, "ms; loader:end at", loaderEndPerf && Math.round(loaderEndPerf), "perf ms");
} finally {
  await L.close();
}
console.log("chrome closed");
