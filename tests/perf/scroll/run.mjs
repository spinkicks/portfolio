// Scroll driver. Real wheel input through CDP (Input.dispatchMouseEvent mouseWheel), top to bottom and back.
// Usage (from the repo root, with the site served on http://127.0.0.1:8433):
//   node tests/perf/scroll/run.mjs --style touchpad|wheel --tag NAME [--trace 1] [--instr 1] [--react 1] [--headed 1]
//        [--chrome "--disable-gpu ..." (extra Chrome flags; --gpu 0 alone still uses the GPU in headless Chrome)] [--dsf 1|2 (device pixel ratio, default 2)] [--range 0-1700 --up 0] [--query "?without=damper"] [--mode scroll|zones|layers|listeners] [--out DIR] [--profile DIR]
// --instr 1: in-page rAF logger + wheel timing + long-animation-frame entries (analyse with an_instr2.mjs).
// --trace 1: Chrome trace with a CPU profile, ~400 MB per 55 s (analyse with an_trace.mjs). --cpuprof 0 drops the profile.
// --mode zones with --query "?perf=headless": registry loops per zone while moving and at rest. --mode layers: compositor layers per anchor.
// --css "<rules>" / --js "<script>" / --jsfile PATH: injected once the loader is gone, before the settle wait.
// --settle MS: wait after the page is ready (default 2500; the loader must be gone). --scale N skips the headed wheel calibration.
// --headed 1: a visible window, no emulation and no GPU flags; the wheel scale is calibrated from the first event.
// Prints the Chrome PID, the zone table and a done line. Writes OUT/NAME.json (and NAME.trace.json). OUT defaults to the OS temp folder.
// Touchpad: 64 events of 5-40 px every 8-16 ms per gesture; wheel: bursts of 3-6 notches of 100/120 px, 80 ms apart.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, newPage, BASE, sleep } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const STYLE = arg("style", "touchpad");
const TAG = arg("tag", "run");
const OUT = arg("out", os.tmpdir() + "/scroll-diag/out");
const TRACE = arg("trace", "0") === "1";
const CPUPROF = arg("cpuprof", "1") === "1";
const REACT = arg("react", "0") === "1";
const INSTR = arg("instr", "0") === "1";
const QUERY = arg("query", "");
const CSS = arg("css", ""); // rules injected once the loader is gone (variant comparison without a rebuild)
const JS = arg("js", "") || (arg("jsfile", "") ? fs.readFileSync(arg("jsfile", ""), "utf8") : ""); // script evaluated once the loader is gone
const PROFILE = arg("profile", os.tmpdir() + "/scroll-diag/profile");
const RANGE = arg("range", "full"); // full | y0-y1 (down then optional up)
const UP = arg("up", "1") === "1";
const MODE = arg("mode", "scroll"); // scroll | zones | layers
const GPU = arg("gpu", "1") === "1";
const MARKS = arg("marks", "scroll");
const SETTLE = Number(arg("settle", "2500"));
const HEADED = arg("headed", "0") === "1";
const DSF = Number(arg("dsf", "2"));
let SCALE = DSF;
const PORT = Number(arg("port", "9333"));
fs.mkdirSync(OUT, { recursive: true });

const spin = async (ms) => { const end = performance.now() + ms; while (true) { const r = end - performance.now(); if (r <= 0) return; if (r > 4) await sleep(r - 3); } };
const rnd = (a, b) => a + Math.random() * (b - a);

const EXTRA = arg("cats", "").split(",").filter(Boolean);
const CATS = [
  ...EXTRA,
  "devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame",
  "disabled-by-default-devtools.timeline.stack", "blink.user_timing", "toplevel", "gpu.angle",
  ...(CPUPROF ? ["disabled-by-default-v8.cpu_profiler"] : []),
];

async function startTrace(bcdp) {
  await bcdp.send("Tracing.start", {
    traceConfig: { recordMode: "recordAsMuchAsPossible", traceBufferSizeInKb: 2000000, includedCategories: CATS.filter(Boolean) },
    transferMode: "ReturnAsStream", streamFormat: "json", bufferUsageReportingInterval: 0,
  });
}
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

// ---- input generators
async function touchpadGesture(cdp, sign, log) {
  const P = rnd(22, 40), N = 64;
  for (let i = 0; i < N; i++) {
    let d;
    if (i < 12) d = P * (i + 1) / 12; else if (i < 22) d = P; else d = Math.max(5, P * Math.exp(-(i - 22) / 9));
    d = Math.round(d * sign);
    log.push([Date.now(), d]);
    cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: d * SCALE }).catch(() => {});
    await spin(rnd(8, 16));
  }
}
async function wheelBurst(cdp, sign, log) {
  const n = 3 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const d = (i % 2 ? 120 : 100) * sign;
    log.push([Date.now(), d]);
    cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: d * SCALE }).catch(() => {});
    await spin(80);
  }
}
const gesture = (cdp, sign, log) => (STYLE === "touchpad" ? touchpadGesture : wheelBurst)(cdp, sign, log);
const gap = () => (STYLE === "touchpad" ? spin(rnd(250, 450)) : spin(rnd(350, 700)));

async function scrollTo(page, cdp, target, log, tol = 40) {
  // Moves toward target in gestures and stops when it has been reached or passed (no back-and-forth overshoot).
  let guard = 0;
  const y0 = await page.evaluate(() => scrollY);
  const maxY0 = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const t = Math.min(target, maxY0); const dir = y0 < t ? 1 : -1;
  while (guard++ < 400) {
    const y = await page.evaluate(() => scrollY);
    if (dir > 0 ? y >= t - tol : y <= t + tol) return y;
    await gesture(cdp, dir, log);
    await gap();
  }
  return await page.evaluate(() => scrollY);
}

const L = await launch({ profile: PROFILE, port: PORT, gpu: GPU, headed: HEADED, extra: arg("chrome", "").split(" ").filter(Boolean) });
console.log("chrome pid", L.pid);
let page, cdp;
try {
  if (HEADED) {
    const ctx = L.browser.contexts()[0]; page = ctx.pages()[0] || (await ctx.newPage()); cdp = await ctx.newCDPSession(page);
    const bcd = await L.browser.newBrowserCDPSession();
    const { windowId } = await bcd.send('Browser.getWindowForTarget', { targetId: (await cdp.send('Target.getTargetInfo')).targetInfo.targetId });
    await page.goto('about:blank');
    for (let i = 0; i < 4; i++) { const d = await page.evaluate(() => [innerWidth, innerHeight, outerWidth, outerHeight]); const w = 1440 + (d[2] - d[0]), h = 844 + (d[3] - d[1]); await bcd.send('Browser.setWindowBounds', { windowId, bounds: { left: 0, top: 0, width: w, height: h, windowState: 'normal' } }); await sleep(400); }
  } else ({ page, cdp } = await newPage(L.browser, { dsf: DSF }));
  const bcdp = await L.browser.newBrowserCDPSession();
  const consoleErr = [];
  page.on("pageerror", (e) => consoleErr.push(String(e)));
  if (REACT) await page.addInitScript(() => {
    const st = { commits: [], renderers: new Map() };
    window.__reactStat = st;
    const nameOf = (f) => { const t = f.type; if (!t) return null; if (typeof t === "function") return (t.displayName || t.name || "anon") + "|" + t.toString().slice(0, 70).replace(/\s+/g, " "); if (t.$$typeof) { const inner = t.render || t.type; return "wrap:" + (inner ? (inner.displayName||inner.name||"")+"|"+inner.toString().slice(0,70) : ""); } return null; };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true, isDisabled: false, renderers: st.renderers, supportsFlight: true,
      inject(r) { st.renderers.set(1, r); return 1; },
      checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
      onCommitFiberRoot(id, root) {
        const t = performance.now(); const names = {};
        const walk = (f) => { while (f) { if ((f.flags & 1) && f.tag !== 3) { const n = nameOf(f); if (n) names[n] = (names[n] || 0) + 1; } if (f.child && (f.subtreeFlags & 1)) walk(f.child); f = f.sibling; } };
        try { walk(root.current.child); } catch {}
        st.commits.push({ t, y: window.scrollY, names });
      },
    };
  });
  if (MARKS === "scroll") await page.addInitScript(() => {
    addEventListener("scroll", () => { performance.mark("sy:" + (scrollY | 0)); }, { passive: true });
  });
  if (INSTR) await page.addInitScript(() => {
    const R = (window.__rec = { wheels: [], frames: [], origin: performance.timeOrigin });
    addEventListener("DOMContentLoaded", () => {
      window.addEventListener("wheel", (e) => { R.wheels.push([performance.timeOrigin + e.timeStamp, e.deltaY, e.defaultPrevented ? 1 : 0, e.cancelable ? 1 : 0, performance.timeOrigin + performance.now()]); }, { passive: true });
    });
    R.loaf = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) R.loaf.push([e.startTime, e.duration, e.blockingDuration, e.renderStart, e.styleAndLayoutStart, (e.scripts || []).slice(0, 4).map((x) => [x.sourceURL.split('/').pop() + ':' + x.sourceCharPosition, x.sourceFunctionName, x.invoker, Math.round(x.duration), x.forcedStyleAndLayoutDuration ? Math.round(x.forcedStyleAndLayoutDuration) : 0])]); }).observe({ type: 'long-animation-frame', buffered: true }); } catch {}
    const f = (t) => { R.frames.push([t, scrollY]); requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });

  const t0 = Date.now();
  await page.goto(BASE + "/" + (QUERY || "") , { waitUntil: "commit" });
  const perfOn = /perf=/.test(QUERY);
  if (perfOn) {
    await page.waitForFunction(() => "__perf" in window, null, { timeout: 30000 });
    await page.evaluate((ms) => Promise.race([window.__perf.ready, new Promise((r) => setTimeout(r, ms))]), 30000);
  }
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => document.querySelector("[data-zone]") && !document.querySelector("[data-entry-curtain]") && !document.querySelector("[data-loader]"), null, { timeout: 60000, polling: 100 });
  const loadMs = Date.now() - t0;
  if (CSS) await page.addStyleTag({ content: CSS });
  if (JS) await page.evaluate(JS);
  await sleep(SETTLE);
  const zones = await page.evaluate(() => [...document.querySelectorAll("[data-zone]")].map((e) => ({ id: e.dataset.zone, top: Math.round(e.getBoundingClientRect().top + scrollY), h: Math.round(e.getBoundingClientRect().height) })));
  const meta = await page.evaluate(() => {
    const c = document.createElement("canvas"); const gl = c.getContext("webgl2"); const e = gl && gl.getExtension("WEBGL_debug_renderer_info");
    return { renderer: e && gl.getParameter(e.UNMASKED_RENDERER_WEBGL), sh: document.documentElement.scrollHeight, ih: innerHeight, iw: innerWidth, sw: screen.width, sh2: screen.height, iw: innerWidth, sw: screen.width, sh2: screen.height, dpr: devicePixelRatio, ua: navigator.userAgent };
  });
  const maxY = meta.sh - meta.ih;
  if (HEADED && arg('scale', '') !== '') SCALE = Number(arg('scale', '1'));
  else if (HEADED) { await page.evaluate(() => { window.__cal = []; addEventListener('wheel', (e) => window.__cal.push(e.deltaY), { passive: true, capture: true }); }); cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 422, deltaX: 0, deltaY: 100 }); await sleep(700); const w = await page.evaluate(() => window.__cal.slice()); if (w.length) SCALE = 100 / Math.abs(w[0]); await page.evaluate(() => scrollTo(0, 0)); await sleep(1200); console.log('calibrated SCALE', SCALE, 'recvDelta', w[0]); }
  const result = { dsfScale: SCALE, headed: HEADED, tag: TAG, style: STYLE, query: QUERY, loadMs, zones, meta, maxY, chromeVersion: await L.browser.version() };
  console.log("zones", JSON.stringify(zones), "max", maxY, meta.renderer);

  if (MODE === "listeners") {
    const scripts = new Map(); cdp.on("Debugger.scriptParsed", (s) => scripts.set(s.scriptId, s.url)); await cdp.send("Debugger.enable");
    const { result: w } = await cdp.send("Runtime.evaluate", { expression: "window" });
    const { result: d } = await cdp.send("Runtime.evaluate", { expression: "document" });
    const out = [];
    for (const [name, o, depth] of [["window", w, 1], ["document", d, -1]]) {
      await cdp.send("DOMDebugger.getEventListeners", { objectId: o.objectId, depth, pierce: true }).then((r) => {
        for (const l of r.listeners) if (/wheel|touch|scroll|pointer|mouse|key/.test(l.type)) out.push({ on: name, type: l.type, passive: l.passive, capture: l.useCapture, once: l.once, scriptId: l.scriptId, url: scripts.get(l.scriptId), line: l.lineNumber, col: l.columnNumber, backendNodeId: l.backendNodeId });
      });
    }
    result.listeners = out;
    // resolve script urls
    fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result, null, 1));
    console.log(out.length, "listeners");
  } else if (MODE === "scroll") {
    const log = [];
    if (REACT) await page.evaluate(() => { window.__reactStat.commits.length = 0; });
    if (perfOn) await page.evaluate(async () => { await window.__perf.sync(); window.__perf.reset(); });
    if (INSTR) await page.evaluate(() => { window.__rec.wheels.length = 0; window.__rec.frames.length = 0; });
    let target = maxY, y0 = 0;
    if (RANGE !== "full") { const [a, b] = RANGE.split("-").map(Number); y0 = a; target = b; if (a > 0) { await page.evaluate((v) => scrollTo(0, v), a); await sleep(1500); } }
    await sleep(600);
    if (TRACE) await startTrace(bcdp);
    let markTimer = null; if (MARKS === "driver") markTimer = setInterval(() => { page.evaluate(() => performance.mark("sy:" + (scrollY | 0))).catch(() => {}); }, 100);
    result.runStartPerf = await page.evaluate(() => performance.mark("RUN_START").startTime);
    const tStart = Date.now();
    result.downEnd = await scrollTo(page, cdp, target, log, 30);
    await sleep(1200);
    result.downDoneMs = Date.now() - tStart;
    await page.evaluate(() => performance.mark("DOWN_DONE"));
    if (UP) { await scrollTo(page, cdp, y0, log, 30); await sleep(1200); }
    if (markTimer) clearInterval(markTimer);
    await page.evaluate(() => performance.mark("sy:" + (scrollY | 0)));
    await page.evaluate(() => performance.mark("RUN_END"));
    result.totalMs = Date.now() - tStart;
    if (TRACE) await stopTrace(bcdp, `${OUT}/${TAG}.trace.json`);
    result.wheelsSent = log.length; result.sentLog = log;
    if (perfOn) {
      for (let i = 0; i < 40; i++) { const s = await page.evaluate(async () => { await window.__perf.sync(); const s = window.__perf.snapshot(); return s; }); if (!s.syncMissing || s.syncMissing.length === 0 || i === 39) { result.snapshot = s; break; } await sleep(300); }
    }
    if (INSTR) result.rec = await page.evaluate(() => window.__rec);
    if (REACT) result.react = await page.evaluate(() => window.__reactStat.commits);
    result.errors = consoleErr;
    fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result));
    console.log("done", TAG, result.totalMs, "ms; wheels", log.length);
  } else if (MODE === "zones") {
    // walk zone by zone with wheel input; registry per zone (moving + resting)
    const zres = [];
    const ZRN = [['hero', 1700], ['monolith', 3200], ['featured', 6600], ['gallery', 8600], ['editorial', 11000], ['footer', 1e9]];
    const order = ZRN.map(([id, hi]) => ({ id, hi }));
    const log = [];
    for (let i = 0; i < order.length; i++) {
      const z = order[i];
      const endY = Math.min(maxY, z.hi - 150);
      await page.evaluate(async () => { await window.__perf.sync(); window.__perf.reset(); });
      const ts = Date.now();
      const y = await scrollTo(page, cdp, endY, log, 60);
      const movingMs = Date.now() - ts;
      const snapMove = await syncSnap(page);
      await page.evaluate(async () => { await window.__perf.sync(); window.__perf.reset(); });
      await sleep(3000);
      const snapRest = await syncSnap(page);
      zres.push({ zone: z.id, endY: y, movingMs, restMs: 3000, move: slim(snapMove), rest: slim(snapRest) });
      console.log("zone", z.id, "done");
    }
    result.zres = zres;
    fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result));
  } else if (MODE === "layers") {
    await cdp.send("DOM.enable"); await cdp.send("LayerTree.enable");
    let tree = null;
    cdp.on("LayerTree.layerTreeDidChange", (e) => { if (e.layers) tree = e.layers; });
    const anchors = {};
    const pts = result.zones.flatMap((z) => [{ n: z.id + ":start", y: z.top + 5 }, { n: z.id + ":mid", y: z.top + z.h / 2 }]).filter((p) => p.y <= maxY);
    const log = [];
    for (const p of pts) {
      tree = null;
      const y = await scrollTo(page, cdp, p.y, log, 40);
      await sleep(800);
      await cdp.send("LayerTree.disable"); await cdp.send("LayerTree.enable");
      await page.evaluate(() => scrollBy(0, 1)); await sleep(400); await page.evaluate(() => scrollBy(0, -1)); await sleep(800);
      const layers = tree || [];
      const out = [];
      for (const l of layers) {
        let reasons = [], desc = null;
        try { reasons = (await cdp.send("LayerTree.compositingReasons", { layerId: l.layerId })).compositingReasonIds; } catch {}
        if (l.backendNodeId) try { const n = (await cdp.send("DOM.describeNode", { backendNodeId: l.backendNodeId })).node; desc = { tag: n.nodeName, attrs: n.attributes && n.attributes.slice(0, 12) }; } catch {}
        out.push({ id: l.layerId, w: l.width, h: l.height, ox: l.offsetX, oy: l.offsetY, paintCount: l.paintCount, draws: l.drawsContent, invisible: l.invisible, reasons, desc, parent: l.parentLayerId, anchorX: l.anchorX });
      }
      anchors[p.n] = { y, layers: out };
      console.log("layers", p.n, out.length);
    }
    result.anchors = anchors;
    fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(result));
  }
} finally {
  await L.close();
}
console.log("chrome closed");

async function syncSnap(page) {
  for (let i = 0; i < 40; i++) { const s = await page.evaluate(async () => { await window.__perf.sync(); return window.__perf.snapshot(); }); if (!s.syncMissing || s.syncMissing.length === 0 || i === 39) return s; await sleep(250); }
}
function slim(s) { return { loops: s.loops.map((l) => ({ id: l.id, thread: l.thread, ticks: l.ticks, draws: l.draws, active: l.active, interval: l.interval, cost: l.cost, mean: l.meanMs, resumes: l.resumes })), at: s.at, syncMissing: s.syncMissing, totals: s.totals, loaf: s.loaf, counters: s.counters }; }
