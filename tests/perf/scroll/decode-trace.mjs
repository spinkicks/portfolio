// Records one browser-wide Chrome trace (renderer timeline, cc, blink categories) of: page load, the loader, then one scroll down the
// whole page and back up at a human pace (the repository's touchpad stream), and saves the trace plus the page-side frame log.
// Read it with decode-sum.mjs (image decodes by URL, size, thread, scroll position, direction, late frames).
// Usage (site already served; REPO = repo root; use your own Chrome debugging port):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9401 node tests/perf/scroll/decode-trace.mjs --tag NAME
//        [--profile DIR (default: a new temp folder = fresh profile; pass an existing DIR for a warm run)] [--query "?..."]
//        [--css "<style rules>" (injected after DOMContentLoaded)] [--maxy N (turn round at this y)] [--wait MS (rest at the turning point)] [--settle MS (default 1500)] [--up 1|0] [--out DIR] [--layers 1|0]
// --layers 1 also counts compositor layers that draw content at the top, in the middle of the page and at the bottom, with the Hero covered.
// Writes OUT/NAME.trace.json (one event per line) and OUT/NAME.json (marks, rAF frames, direction switch time). Closes only the Chrome it started.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, newPage, BASE, sleep } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const TAG = arg("tag", "dec");
const OUT = arg("out", path.join(os.tmpdir(), "decodes"));
const QUERY = arg("query", "");
const CSS = arg("css", "");
const SETTLE = Number(arg("settle", "1500"));
const UP = arg("up", "1") === "1";
const WAIT = Number(arg("wait", "1200")); // rest at the turning point (ms)
const MAXY = Number(arg("maxy", "0")); // turn round at this scroll position instead of the bottom
const PORT = Number(process.env.CDP_PORT ?? 9401);
const PROFILE = arg("profile", "") || fs.mkdtempSync(path.join(os.tmpdir(), "decode-prof-"));
fs.mkdirSync(OUT, { recursive: true });
const CATS = ["toplevel", "blink.user_timing", "devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "cc"];
const TRACE = arg("trace", "1") === "1";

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

async function leg(page, cdp, sign, stopAt) {
  let guard = 0;
  while (guard++ < 400) {
    const y = await page.evaluate(() => scrollY);
    if (guard % 10 === 1) console.log("leg", sign, "y", y);
    if (sign > 0 ? y >= stopAt : y <= stopAt) break;
    const P = rnd(22, 40);
    for (let i = 0; i < 64; i++) {
      const d = i < 12 ? P * (i + 1) / 12 : i < 22 ? P : Math.max(5, P * Math.exp(-(i - 22) / 9));
      cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: sign * Math.round(d) * 2 }).catch(() => {});
      await spin(rnd(8, 16));
    }
    await spin(rnd(250, 450));
  }
}

const L = await launch({ profile: PROFILE, port: PORT, gpu: true });
console.log("chrome pid", L.pid, "profile", PROFILE);
try {
  const { page, cdp } = await newPage(L.browser);
  const bcdp = await L.browser.newBrowserCDPSession();
  await page.addInitScript(() => {
    addEventListener("scroll", () => { performance.mark("sy:" + (scrollY | 0)); }, { passive: true });
    const R = (window.__rec = { frames: [] });
    const f = (t) => { R.frames.push([Math.round(t * 10) / 10, scrollY]); requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  if (TRACE) await bcdp.send("Tracing.start", {
    traceConfig: { recordMode: "recordAsMuchAsPossible", traceBufferSizeInKb: 1500000, includedCategories: CATS },
    transferMode: "ReturnAsStream", streamFormat: "json", bufferUsageReportingInterval: 0,
  });
  await page.goto(BASE + "/" + QUERY, { waitUntil: "commit" });
  if (CSS) { await page.waitForLoadState("domcontentloaded"); await page.addStyleTag({ content: CSS }); }
  await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 || (document.querySelector("[data-zone]") && !document.querySelector("[data-loader]")), null, { timeout: 120000, polling: 100 });
  console.log("loader gone");
  await sleep(SETTLE);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const out = { tag: TAG, query: QUERY, profile: PROFILE, maxY, chrome: await L.browser.version() };
  out.scrollStartPerf = await page.evaluate(() => performance.mark("SCROLL_START").startTime);
  await leg(page, cdp, 1, MAXY && MAXY < maxY ? MAXY : maxY - 40);
  await sleep(WAIT);
  out.turnPerf = await page.evaluate(() => performance.mark("TURN").startTime);
  if (UP) await leg(page, cdp, -1, 40);
  await sleep(2500);
  out.scrollEndPerf = await page.evaluate(() => performance.mark("SCROLL_END").startTime);
  out.marks = await page.evaluate(() => performance.getEntriesByType("mark").filter((m) => !m.name.startsWith("sy:")).map((m) => [m.name, m.startTime]));
  out.frames = await page.evaluate(() => window.__rec.frames);
  if (TRACE) await stopTrace(bcdp, path.join(OUT, TAG + ".trace.json"));
  fs.writeFileSync(path.join(OUT, TAG + ".json"), JSON.stringify(out));
  console.log("done", TAG);
} finally {
  await L.close();
}
console.log("chrome closed");
