// Visitor-style pass for the warm-up work: load the page, sit on the Hero for --hero-wait seconds (measured from
// navigation start), then scroll down with touchpad-style wheel input to --to, tracing the whole scroll.
// Usage (site served on --base, default http://127.0.0.1:8433):
//   node tests/perf/scroll/warm-pass.mjs --tag NAME [--base http://127.0.0.1:8444] [--hero-wait 14] [--to 8200]
//        [--profile DIR] [--fresh 1] [--trace 1] [--trace-hero 1] [--cpuprof 0] [--query "?x=1"] [--port 9444] [--out DIR] [--tier ...]
// --fresh 1 deletes the profile folder first (first visit: cold shader and HTTP caches); otherwise the profile is reused
// (warm). Records, in OUT/NAME.json: load time, performance marks (warmup:*), long-animation-frame entries, every
// requestAnimationFrame (time, scrollY) and the Chrome trace (OUT/NAME.trace.json). Analyse with warm-sum.mjs.
// Headless only. Input is Input.dispatchMouseEvent mouseWheel, as in run.mjs.
import fs from "node:fs";
import os from "node:os";
import { launch, newPage, sleep } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const TAG = arg("tag", "warm");
const BASE_URL = arg("base", "http://127.0.0.1:8433");
const OUT = arg("out", os.tmpdir() + "/gw-out");
const HERO_WAIT = Number(arg("hero-wait", "14")) * 1000;
const TO = Number(arg("to", "8200"));
const FRESH = arg("fresh", "0") === "1";
const TRACE = arg("trace", "1") === "1";
const TRACE_HERO = arg("trace-hero", "0") === "1"; // also trace the Hero wait (the warm-up phase) into NAME.hero.trace.json
const CPUPROF = arg("cpuprof", "0") === "1";
const QUERY = arg("query", "");
const PROFILE = arg("profile", os.tmpdir() + "/gw-profile");
const PORT = Number(arg("port", "9444"));
const SCALE = 2;
fs.mkdirSync(OUT, { recursive: true });
if (FRESH) fs.rmSync(PROFILE, { recursive: true, force: true });

const spin = async (ms) => { const end = performance.now() + ms; for (;;) { const r = end - performance.now(); if (r <= 0) return; if (r > 4) await sleep(r - 3); } };
const rnd = (a, b) => a + Math.random() * (b - a);
const CATS = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "blink.user_timing", "toplevel", "cc", "gpu", ...(CPUPROF ? ["disabled-by-default-v8.cpu_profiler"] : [])];

async function startTrace(bcdp) {
  await bcdp.send("Tracing.start", { traceConfig: { recordMode: "recordAsMuchAsPossible", traceBufferSizeInKb: 1000000, includedCategories: CATS }, transferMode: "ReturnAsStream", streamFormat: "json", bufferUsageReportingInterval: 0 });
}
async function stopTrace(bcdp, file) {
  const done = new Promise((res) => bcdp.once("Tracing.tracingComplete", res));
  await bcdp.send("Tracing.end");
  const { stream } = await done;
  const fd = fs.openSync(file, "w");
  for (;;) {
    const r = await bcdp.send("IO.read", { handle: stream, size: 4 << 20 });
    fs.writeSync(fd, r.base64Encoded ? Buffer.from(r.data, "base64") : r.data);
    if (r.eof) break;
  }
  fs.closeSync(fd);
  await bcdp.send("IO.close", { handle: stream });
}
async function gesture(cdp) {
  const P = rnd(22, 40), N = 64;
  for (let i = 0; i < N; i++) {
    let d;
    if (i < 12) d = P * (i + 1) / 12; else if (i < 22) d = P; else d = Math.max(5, P * Math.exp(-(i - 22) / 9));
    cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: Math.round(d) * SCALE }).catch(() => {});
    await spin(rnd(8, 16));
  }
}

const L = await launch({ profile: PROFILE, port: PORT, gpu: true });
console.log("chrome pid", L.pid);
try {
  const { page, cdp } = await newPage(L.browser);
  const bcdp = await L.browser.newBrowserCDPSession();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "warning" && /warmup/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => {
    addEventListener("scroll", () => { performance.mark("sy:" + (scrollY | 0)); }, { passive: true });
    const R = (window.__rec = { frames: [], loaf: [] });
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) R.loaf.push([e.startTime, e.duration, e.blockingDuration, e.renderStart, (e.scripts || []).slice(0, 5).map((x) => [x.sourceURL.split("/").pop() + ":" + x.sourceCharPosition, x.sourceFunctionName, x.invoker, Math.round(x.duration)])]);
      }).observe({ type: "long-animation-frame", buffered: true });
    } catch {}
    const f = (t) => { R.frames.push([t, scrollY]); requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  const t0 = Date.now();
  await page.goto(BASE_URL + "/" + QUERY, { waitUntil: "commit" });
  await page.waitForFunction(() => !document.querySelector("[data-entry-curtain]"), null, { timeout: 60000 });
  const curtainMs = Date.now() - t0;
  // Sit on the Hero until HERO_WAIT after navigation start.
  const navStartToNow = await page.evaluate(() => performance.now());
  if (TRACE_HERO) await startTrace(bcdp);
  await sleep(Math.max(0, HERO_WAIT - navStartToNow));
  if (TRACE_HERO) await stopTrace(bcdp, `${OUT}/${TAG}.hero.trace.json`);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const heroMarks = await page.evaluate(() => performance.getEntriesByType("mark").filter((m) => !m.name.startsWith("sy:")).map((m) => [m.name, Math.round(m.startTime)]));
  const warmState = await page.evaluate(() => window.__warmup?.state?.() ?? null);
  const warmSteps = await page.evaluate(() => window.__warmup?.steps?.() ?? null);
  if (warmSteps) console.log("warm steps", JSON.stringify(warmSteps));
  if (TRACE) await startTrace(bcdp);
  const tTraceStartPage = await page.evaluate(() => { performance.mark("RUN_START"); return performance.now(); });
  const target = Math.min(TO, maxY);
  let guard = 0;
  for (;;) {
    const y = await page.evaluate(() => scrollY);
    if (y >= target - 30 || guard++ > 500) break;
    await gesture(cdp);
    await spin(rnd(250, 450));
  }
  await sleep(1500);
  await page.evaluate(() => performance.mark("RUN_END"));
  if (TRACE) await stopTrace(bcdp, `${OUT}/${TAG}.trace.json`);
  const rec = await page.evaluate(() => window.__rec);
  const marks = await page.evaluate(() => performance.getEntriesByType("mark").filter((m) => !m.name.startsWith("sy:")).map((m) => [m.name, Math.round(m.startTime * 10) / 10]));
  const timeOrigin = await page.evaluate(() => performance.timeOrigin);
  fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify({ tag: TAG, base: BASE_URL, query: QUERY, fresh: FRESH, curtainMs, heroWaitMs: HERO_WAIT, heroMarks, warmState, warmSteps, marks, rec, errors, maxY, target, timeOrigin, tTraceStartPage }));
  console.log("done", TAG, "curtain", curtainMs, "marks", JSON.stringify(marks.filter((m) => /warmup/.test(m[0]))), "errors", errors.length);
} finally {
  await L.close();
}
console.log("chrome closed");
