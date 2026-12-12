// Phone-like headless scroll driver: 412x915 CSS px at device pixel ratio 2.625, mobile user agent, touch enabled
// (so the page takes its coarse-pointer paths), main thread throttled (default 4x, Emulation.setCPUThrottlingRate),
// scrolling by synthesized touch gestures (Input.dispatchTouchEvent: touchStart, touchMove every 12 ms, touchEnd; Chrome adds the fling).
// What it can show: main-thread time, layout, paint, raster counts, layer counts and paint counts, worker activity,
// canvas sizes and memory counters. What it cannot show: GPU frame time (this machine's GPU is not a phone's),
// thermal behaviour, a real phone's memory limits or its compositor.
// Usage (site served on PERF_BASE_URL, default http://127.0.0.1:8433; use PERF_BASE_URL=http://127.0.0.1:8443):
//   CDP_PORT=9402 node tests/perf/phone/phone.mjs --mode scroll|fling|inventory|layers --tag NAME [--trace 1] [--query "?perf=headless"]
//        [--throttle 4] [--cpuprof 0] [--range y0-y1] [--out DIR] [--profile DIR] [--settle MS]
// scroll: touch swipes (300-520 px in 170-300 ms, then Chrome's fling) down the whole page and back, with marks
//   RUN_START, sy:<scrollY>, DOWN_DONE, RUN_END (analyse with tests/perf/scroll/an_trace.mjs, ZONES from the result file).
// fling: fast flicks (700 px in 70 ms, momentum on) down and back up.
// inventory: ?perf=headless registry (loops, canvases) per zone while moving and at rest, plus page memory and images.
// layers: CDP LayerTree per zone start and mid (paint counts before and after one swipe).
// Writes OUT/NAME.json (and NAME.trace.json with --trace 1). Closes only the Chrome it started (by PID).
import fs from "node:fs";
import os from "node:os";
import { launch, BASE, sleep } from "../scroll/lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const MODE = arg("mode", "scroll");
const TAG = arg("tag", "phone");
const OUT = arg("out", os.tmpdir() + "/phone-scroll/out");
const PROFILE = arg("profile", os.tmpdir() + "/phone-scroll/profile-" + TAG);
const QUERY = arg("query", "");
const TRACE = arg("trace", "0") === "1";
const THROTTLE = Number(arg("throttle", "4"));
const RANGE = arg("range", "full"); // full | y0-y1: jump to y0, swipe down to y1 and back to y0
const EVAL = arg("eval", ""); // JS run in the page after the jump to the range start (experiments)
const SETTLE = Number(arg("settle", "2500"));
const PORT = Number(process.env.CDP_PORT ?? 9402);
const W = 412, H = 915, DSF = 2.625;
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
fs.mkdirSync(OUT, { recursive: true });
const rnd = (a, b) => a + Math.random() * (b - a);

export async function phonePage(browser, { throttle = THROTTLE } = {}) {
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: DSF, mobile: true, screenWidth: W, screenHeight: H });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp.send("Emulation.setEmitTouchEventsForMouse", { enabled: false });
  await cdp.send("Emulation.setUserAgentOverride", {
    userAgent: UA, platform: "Linux armv8l",
    userAgentMetadata: { brands: [{ brand: "Chromium", version: "158" }, { brand: "Google Chrome", version: "158" }], fullVersion: "158.0.0.0", platform: "Android", platformVersion: "14", architecture: "", model: "Pixel 8", mobile: true },
  });
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  return { page, cdp, ctx };
}

const spin = async (ms) => { const end = performance.now() + ms; while (true) { const r = end - performance.now(); if (r <= 0) return; if (r > 4) await sleep(r - 3); } };
// One finger swipe up by dy CSS px over ms milliseconds (touchStart, a touchMove every 12 ms, touchEnd). Chrome turns the
// release velocity into a fling, as on a phone. (Input.synthesizeScrollGesture with source touch delivers no touchmove here.)
async function swipe(cdp, dy, ms, { x = W / 2 } = {}) {
  const y0 = dy > 0 ? H * 0.88 : H * 0.12;
  const n = Math.max(4, Math.round(ms / 12));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0, id: 1 }] });
  for (let i = 1; i <= n; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y0 - dy * (i / n), id: 1 }] });
    await spin(12);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

const CPUPROF = arg("cpuprof", "1") === "1";
const CATS = [
  "devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame",
  "disabled-by-default-devtools.timeline.stack", "blink.user_timing", "toplevel", ...(CPUPROF ? ["disabled-by-default-v8.cpu_profiler"] : []), "cc",
];
async function startTrace(bcdp) {
  await bcdp.send("Tracing.start", { traceConfig: { recordMode: "recordAsMuchAsPossible", traceBufferSizeInKb: 1200000, includedCategories: CATS }, transferMode: "ReturnAsStream", streamFormat: "json", bufferUsageReportingInterval: 0 });
}
async function stopTrace(bcdp, file) {
  const done = new Promise((res) => bcdp.once("Tracing.tracingComplete", res));
  await bcdp.send("Tracing.end");
  const { stream } = await done;
  const fd = fs.openSync(file, "w");
  while (true) {
    let r; for (let a = 0; ; a++) { try { r = await bcdp.send("IO.read", { handle: stream, size: 4 << 20 }); break; } catch (e) { if (a >= 3) throw e; await new Promise((x) => setTimeout(x, 500)); } }
    fs.writeSync(fd, r.base64Encoded ? Buffer.from(r.data, "base64") : r.data);
    if (r.eof) break;
  }
  fs.closeSync(fd);
  await bcdp.send("IO.close", { handle: stream });
}

const INIT = () => {
  const R = (window.__rec = { frames: [], touches: [], loaf: [], longtasks: [], origin: performance.timeOrigin });
  const t = (e) => R.touches.push([e.type, Math.round(performance.now() - e.timeStamp), Math.round(performance.now()), e.cancelable ? 1 : 0]);
  addEventListener("DOMContentLoaded", () => {
    for (const n of ["touchstart", "touchmove"]) addEventListener(n, (e) => { if (R.touches.length < 4000) t(e); }, { passive: true, capture: true });
  });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) R.loaf.push([Math.round(e.startTime), Math.round(e.duration), Math.round(e.blockingDuration), Math.round(e.renderStart), Math.round(e.styleAndLayoutStart), (e.scripts || []).slice(0, 4).map((x) => [x.sourceURL.split("/").pop() + ":" + x.sourceCharPosition, x.sourceFunctionName, x.invoker, Math.round(x.duration), Math.round(x.forcedStyleAndLayoutDuration || 0)])]); }).observe({ type: "long-animation-frame", buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) R.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true }); } catch {}
  const f = (ts) => { R.frames.push(Math.round(ts * 10) / 10); requestAnimationFrame(f); };
  requestAnimationFrame(f);
};

const L = await launch({ profile: PROFILE, port: PORT, gpu: true });
console.log("chrome pid", L.pid);
const result = { tag: TAG, mode: MODE, query: QUERY, throttle: THROTTLE, viewport: [W, H, DSF] };
try {
  const { page, cdp } = await phonePage(L.browser);
  const bcdp = await L.browser.newBrowserCDPSession();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
  await page.addInitScript(INIT);
  const t0 = Date.now();
  await page.goto(BASE + "/" + QUERY, { waitUntil: "commit" });
  if (/perf=/.test(QUERY)) {
    await page.waitForFunction(() => "__perf" in window, null, { timeout: 60000 });
    await page.evaluate((ms) => Promise.race([window.__perf.ready, new Promise((r) => setTimeout(r, ms))]), 60000);
  }
  await page.waitForFunction(() => document.querySelector("[data-zone]") && !document.querySelector("[data-loader]") && !document.querySelector("[data-loader-state]"), null, { timeout: 180000, polling: 100 });
  result.loadMs = Date.now() - t0;
  await sleep(SETTLE);
  result.env = await page.evaluate(() => {
    const c = document.createElement("canvas"); const gl = c.getContext("webgl2"); const e = gl && gl.getExtension("WEBGL_debug_renderer_info");
    return { renderer: e && gl.getParameter(e.UNMASKED_RENDERER_WEBGL), ua: navigator.userAgent, maxTouch: navigator.maxTouchPoints, coarse: matchMedia("(pointer: coarse)").matches, hoverNone: matchMedia("(hover: none)").matches, iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio, sh: document.documentElement.scrollHeight, lvh: (() => { const d = document.createElement("div"); d.style.cssText = "position:fixed;height:100lvh;visibility:hidden"; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return h; })() };
  });
  result.zones = await page.evaluate(() => [...document.querySelectorAll("[data-zone]")].map((e) => ({ id: e.dataset.zone, top: Math.round(e.getBoundingClientRect().top + scrollY), h: Math.round(e.getBoundingClientRect().height) })));
  const maxY = result.env.sh - result.env.ih;
  result.maxY = maxY;
  console.log("env", JSON.stringify(result.env), "zones", JSON.stringify(result.zones));
  const curY = () => page.evaluate(() => scrollY);

  async function scrollTo(target, opts = {}) {
    // swipes toward target until reached or passed (no overshoot back-and-forth)
    let guard = 0; const dir = (await curY()) < target ? 1 : -1;
    while (guard++ < 300) {
      const y = await curY();
      if (dir > 0 ? y >= target - 20 : y <= target + 20) return y;
      const remaining = Math.abs(target - y);
      const d = Math.min(remaining, opts.dist ?? rnd(300, 520));
      await swipe(cdp, dir * d, opts.ms ?? rnd(170, 300));
      await sleep(opts.gap ?? rnd(180, 350));
    }
    return curY();
  }

  if (MODE === "scroll" || MODE === "fling") {
    let lo = 0, hi = maxY;
    if (RANGE !== "full") { [lo, hi] = RANGE.split("-").map(Number); hi = Math.min(hi, maxY); await page.evaluate((v) => scrollTo(0, v), lo); await sleep(2500); }
    if (EVAL) { await page.evaluate(EVAL); await sleep(500); }
    if (TRACE) await startTrace(bcdp);
    await page.evaluate(() => { window.__rec.frames.length = 0; window.__rec.touches.length = 0; window.__rec.loaf.length = 0; window.__rec.longtasks.length = 0; performance.mark("RUN_START"); });
    const ts = Date.now();
    // scroll position marks come from the driver every 100 ms (no scrollY read inside the page's own frame work)
    const markTimer = setInterval(() => { page.evaluate(() => performance.mark("sy:" + (scrollY | 0))).catch(() => {}); }, 100);
    if (MODE === "scroll") {
      result.downEnd = await scrollTo(hi);
      await sleep(1000);
      await page.evaluate(() => performance.mark("DOWN_DONE"));
      result.upEnd = await scrollTo(lo);
      await sleep(1000);
    } else {
      // fast flicks: a short quick drag, the fling carries the page several screens
      for (let r = 0; r < 3 && (await curY()) < maxY - 20; r++) { await swipe(cdp, 700, 70); await sleep(1400); }
      await scrollTo(maxY, { ms: 70, dist: 700, gap: 1100 });
      await sleep(800);
      await page.evaluate(() => performance.mark("DOWN_DONE"));
      await scrollTo(0, { ms: 70, dist: 700, gap: 1100 });
      await sleep(800);
    }
    clearInterval(markTimer);
    await page.evaluate(() => { performance.mark("sy:" + (scrollY | 0)); performance.mark("RUN_END"); });
    result.totalMs = Date.now() - ts;
    if (TRACE) await stopTrace(bcdp, `${OUT}/${TAG}.trace.json`);
    result.rec = await page.evaluate(() => window.__rec);
    if (/perf=/.test(QUERY)) result.snapshot = await page.evaluate(async () => { await window.__perf.sync(); return window.__perf.snapshot(); });
    result.errors = errs;
    fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result));
    console.log("done", TAG, result.totalMs, "ms");
  } else if (MODE === "inventory") {
    // registry per zone, moving then resting; plus Performance.getMetrics and images
    await cdp.send("Performance.enable");
    const pm = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
    const syncSnap = async () => { for (let i = 0; i < 40; i++) { const s = await page.evaluate(async () => { await window.__perf.sync(); return window.__perf.snapshot(); }); if (!s.syncMissing || s.syncMissing.length === 0 || i === 39) return s; await sleep(250); } };
    const slim = (s) => ({ loops: s.loops.map((l) => ({ id: l.id, thread: l.thread, ticks: l.ticks, draws: l.draws, active: l.active })), canvases: s.canvases, contexts: s.contexts, canvasPixels: s.canvasPixels, tier: s.tier });
    const bounds = result.zones.map((z) => z.id);
    const anchors = [["hero-rest", 0], ...result.zones.filter((z) => z.id !== "hero").map((z) => [z.id + "-mid", z.top + z.h / 2]), ["footer-end", maxY]];
    result.inv = [];
    for (const [name, y] of anchors) {
      const yy = Math.min(maxY, y);
      await page.evaluate(async () => { await window.__perf.sync(); window.__perf.reset(); });
      const tmove = Date.now();
      const got = await scrollTo(yy);
      const move = slim(await syncSnap()); const movingMs = Date.now() - tmove;
      await page.evaluate(async () => { await window.__perf.sync(); window.__perf.reset(); });
      await sleep(3000);
      const rest = slim(await syncSnap());
      result.inv.push({ name, y: got, movingMs, restMs: 3000, move, rest, metrics: await pm() });
      console.log("inv", name, got);
    }
    result.images = await page.evaluate(() => [...document.images].map((i) => ({ src: (i.currentSrc || i.src).replace(location.origin, ""), nw: i.naturalWidth, nh: i.naturalHeight, w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height), top: Math.round(i.getBoundingClientRect().top + scrollY), loading: i.loading, complete: i.complete })));
    result.bgImages = await page.evaluate(() => { const o = []; for (const e of document.querySelectorAll("*")) { const b = getComputedStyle(e).backgroundImage; if (b && b !== "none" && /url\(/.test(b)) { const r = e.getBoundingClientRect(); o.push({ tag: e.tagName, cls: String(e.className).slice(0, 60), bg: b.slice(0, 120), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top + scrollY) }); } } return o; });
    result.errors = errs;
    fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result));
    console.log("done inventory");
  } else if (MODE === "layers") {
    await cdp.send("DOM.enable"); await cdp.send("LayerTree.enable");
    let tree = null; cdp.on("LayerTree.layerTreeDidChange", (e) => { if (e.layers) tree = e.layers; });
    const anchors = {};
    const pts = result.zones.flatMap((z) => [{ n: z.id + ":start", y: z.top + 5 }, { n: z.id + ":mid", y: z.top + z.h / 2 }]).filter((p) => p.y <= maxY);
    for (const p of pts) {
      tree = null;
      const y = await scrollTo(p.y);
      await sleep(900);
      await cdp.send("LayerTree.disable"); await cdp.send("LayerTree.enable");
      await page.evaluate(() => scrollBy(0, 1)); await sleep(400); await page.evaluate(() => scrollBy(0, -1)); await sleep(900);
      const layers = tree || [];
      const before = new Map(layers.map((l) => [l.layerId, l.paintCount]));
      const out = [];
      for (const l of layers) {
        let reasons = [], desc = null;
        try { reasons = (await cdp.send("LayerTree.compositingReasons", { layerId: l.layerId })).compositingReasonIds; } catch {}
        if (l.backendNodeId) try { const n = (await cdp.send("DOM.describeNode", { backendNodeId: l.backendNodeId })).node; desc = { tag: n.nodeName, attrs: n.attributes && n.attributes.slice(0, 8) }; } catch {}
        out.push({ id: l.layerId, w: l.width, h: l.height, ox: l.offsetX, oy: l.offsetY, paintCount: l.paintCount, draws: l.drawsContent, invisible: l.invisible, reasons, desc });
      }
      // one swipe, then compare paint counts (a layer whose count rises was re-rastered by the swipe)
      tree = null;
      await swipe(cdp, 450, 220); await sleep(900);
      const after = tree || [];
      const repainted = after.filter((l) => before.has(l.layerId) && l.paintCount > before.get(l.layerId)).map((l) => ({ id: l.layerId, w: l.width, h: l.height, from: before.get(l.layerId), to: l.paintCount }));
      anchors[p.n] = { y, layers: out, repaintedBySwipe: repainted, layerCountAfter: after.length };
      console.log("layers", p.n, out.length, "repainted", repainted.length);
    }
    result.anchors = anchors;
    fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result));
  }
} finally {
  await L.close();
}
console.log("chrome closed");
