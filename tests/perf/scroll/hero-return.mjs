// The Hero's return on the way up: one pass = load, loader gone, scroll down below the Hero (to --down, default 2600 for the
// wheel and touchpad kinds; the bottom for the "top" kind), rest, then up to y 0. Records the page's rAF frame log (time, scrollY)
// and prints, for the way up: the longest frame inside y 1300..700, frames over 16.7 ms, stalls of 50 ms or more, and every frame
// over 25 ms with its scroll position. With --trace 1 it also writes a browser-wide Chrome trace (renderer timeline, cc, gpu, viz)
// next to the log; read it with gap-what.mjs.
// Usage (site already served; REPO = repo root; own debugging port):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9401 node tests/perf/scroll/hero-return.mjs --kind wheel|touchpad|top --tag NAME
//        [--query "?prewarm=off"] [--down Y] [--rest MS (default 3000)] [--profile DIR (default: a new temp folder)] [--trace 1] [--out DIR]
//        [--cycles N (down/up repeats in one load, one RESULT line each)] [--css "<rules>" injected after DOMContentLoaded] [--js "<script>" evaluated after the loader] [--cats a,b (extra trace categories)]
// Kinds: wheel = bursts of 3-6 notches of 100/120 px, 80 ms apart; touchpad = the 64-event stream of gpu-trace.mjs; top = a jump to
// the bottom, rest, then a click on the footer's "Back to top" button (window.scrollTo smooth).
// Writes OUT/NAME.json (same shape as gpu-trace.mjs: marks, frames) and OUT/NAME.trace.json. Closes only the Chrome it started.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, newPage, BASE, sleep } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const KIND = arg("kind", "wheel");
const TAG = arg("tag", "hr");
const OUT = arg("out", path.join(os.tmpdir(), "hero-return"));
const QUERY = arg("query", "?prewarm=off");
const REST = Number(arg("rest", "3000"));
const DOWN = Number(arg("down", "2600"));
const CYCLES = Number(arg("cycles", "1")); // down-and-up cycles inside one page load
const TRACE = arg("trace", "0") === "1";
const CSS = arg("css", "");
const JS = arg("js", ""); // script evaluated in the page after the loader, to try a variant without a rebuild
const PORT = Number(process.env.CDP_PORT ?? 9401);
const PROFILE = arg("profile", "") || fs.mkdtempSync(path.join(os.tmpdir(), "hero-return-prof-"));
const EXTRA = arg("cats", "").split(",").filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });
const CATS = ["toplevel", "blink.user_timing", "gpu", "viz", "devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "cc", "disabled-by-default-cc.debug.scheduler", ...EXTRA];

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

async function gesture(cdp, sign) {
  if (KIND === "wheel") {
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const d = (i % 2 ? 120 : 100) * sign;
      cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: d * 2 }).catch(() => {});
      await spin(80);
    }
    await spin(rnd(350, 700));
  } else {
    const P = rnd(22, 40);
    for (let i = 0; i < 64; i++) {
      const d = i < 12 ? P * (i + 1) / 12 : i < 22 ? P : Math.max(5, P * Math.exp(-(i - 22) / 9));
      cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: sign * Math.round(d) * 2 }).catch(() => {});
      await spin(rnd(8, 16));
    }
    await spin(rnd(250, 450));
  }
}
async function leg(page, cdp, sign, stopAt) {
  for (let guard = 0; guard < 400; guard++) {
    const y = await page.evaluate(() => scrollY);
    if (sign > 0 ? y >= stopAt : y <= stopAt) return;
    await gesture(cdp, sign);
  }
}

const L = await launch({ profile: PROFILE, port: PORT, gpu: true });
console.log("chrome pid", L.pid);
try {
  const { page, cdp } = await newPage(L.browser);
  const bcdp = await L.browser.newBrowserCDPSession();
  await page.addInitScript(() => {
    addEventListener("scroll", () => { performance.mark("sy:" + (scrollY | 0)); }, { passive: true });
    const R = (window.__rec = { frames: [] });
    const f = (t) => { R.frames.push([Math.round(t * 10) / 10, scrollY]); requestAnimationFrame(f); };
    requestAnimationFrame(f);
    addEventListener("DOMContentLoaded", () => {
      const z = document.querySelector("[data-zone=hero]"); if (!z) return;
      new MutationObserver(() => performance.mark("hero-" + (z.hasAttribute("data-hero-covered") ? "covered" : "uncovered") + "@" + (scrollY | 0))).observe(z, { attributes: true, attributeFilter: ["data-hero-covered"] });
    });
  });
  if (TRACE) await bcdp.send("Tracing.start", {
    traceConfig: { recordMode: "recordAsMuchAsPossible", traceBufferSizeInKb: 1500000, includedCategories: CATS },
    transferMode: "ReturnAsStream", streamFormat: "json", bufferUsageReportingInterval: 0,
  });
  await page.goto(BASE + "/" + QUERY, { waitUntil: "commit" });
  if (CSS) { await page.waitForLoadState("domcontentloaded"); await page.addStyleTag({ content: CSS }); }
  await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 || (document.querySelector("[data-zone]") && !document.querySelector("[data-loader]")), null, { timeout: 120000, polling: 100 });
  if (JS) await page.evaluate(JS);
  await sleep(2000);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const out = { tag: TAG, kind: KIND, query: QUERY, maxY, chrome: await L.browser.version(), cycles: [] };
  out.scrollStartPerf = await page.evaluate(() => performance.mark("SCROLL_START").startTime);
  const results = [];
  for (let c = 0; c < CYCLES; c++) {
    if (KIND === "top") {
      // reach the bottom in steps of a viewport so the sections run, as a visitor"s scroll down would
      for (let y = 0; y < maxY; y += 900) { await page.evaluate((v) => scrollTo(0, v), Math.min(y, maxY)); await sleep(120); }
      await page.evaluate((v) => scrollTo(0, v), maxY);
    } else {
      await leg(page, cdp, 1, Math.min(DOWN, maxY - 40));
    }
    await sleep(REST);
    const turn = await page.evaluate(() => performance.mark("TURN").startTime);
    if (KIND === "top") {
      await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /back to top/i.test(x.textContent || "")); if (!b) throw new Error("no back-to-top button"); b.click(); });
      for (let i = 0; i < 100; i++) { await sleep(200); if ((await page.evaluate(() => scrollY)) <= 1) break; }
    } else {
      await leg(page, cdp, -1, 40);
    }
    await sleep(c === CYCLES - 1 ? 2000 : 1200);
    const end = await page.evaluate(() => performance.mark("SCROLL_END").startTime);
    out.cycles.push([turn, end]);
  }
  out.turnPerf = out.cycles[out.cycles.length - 1][0]; out.scrollEndPerf = out.cycles[out.cycles.length - 1][1];
  out.marks = await page.evaluate(() => performance.getEntriesByType("mark").filter((m) => !m.name.startsWith("sy:")).map((m) => [m.name, m.startTime]));
  out.frames = await page.evaluate(() => window.__rec.frames);
  if (TRACE) await stopTrace(bcdp, path.join(OUT, TAG + ".trace.json"));
  fs.writeFileSync(path.join(OUT, TAG + ".json"), JSON.stringify(out));
  for (const [turn, end] of out.cycles) {
    const fr = out.frames.filter((f) => f[0] >= turn && f[0] <= end);
    let longest = 0, longestY = 0, over = 0, stall = 0, worst = 0; const late = [];
    for (let i = 1; i < fr.length; i++) {
      if (fr[i][1] === fr[i - 1][1] && fr[i - 1][1] <= 40) continue;
      const g = fr[i][0] - fr[i - 1][0], y = fr[i][1];
      if (y > 2200) continue;
      if (g > 16.7) over++; if (g >= 50) stall++; worst = Math.max(worst, g);
      if (g >= 25) late.push(Math.round(g) + "@y" + Math.round(y));
      if (y <= 1300 && y >= 700 && g > longest) { longest = g; longestY = y; }
    }
    results.push({ longest1300to700: Math.round(longest), atY: Math.round(longestY), over167: over, stalls50: stall, worst: Math.round(worst), late25: late });
    console.log("RESULT " + JSON.stringify({ tag: TAG, kind: KIND, ...results[results.length - 1] }));
  }
} finally {
  await L.close();
}
