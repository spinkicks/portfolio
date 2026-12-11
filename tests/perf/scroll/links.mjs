// Records every WebGL linkProgram (and large texture / renderbuffer allocations) on the main thread and in every dedicated
// worker, from navigation to the end of one full scroll, relative to the loader's `loader:end` mark.
// Usage (from the repo root, REPO set, site served; build with productionBrowserSourceMaps for file:line):
//   PERF_BASE_URL=http://127.0.0.1:8444 node tests/perf/scroll/links.mjs --tag NAME --profile DIR [--port 9370] [--headed 1] [--out DIR] [--query "?..."]
// Run it twice on the same profile for fresh then warm. Writes OUT/NAME.json; read it with links-sum.mjs.
// How: a patch (WebGL prototypes) is added with addInitScript on the page and, through Target.setAutoAttach
// (waitForDebuggerOnStart) on a raw DevTools socket, evaluated in every worker before its first line runs. The patch emits
// console.debug("LINK|json") lines (time, stack, shader heads); the driver also samples scrollY every 50 ms.
import fs from "node:fs";
import os from "node:os";
import { launch, newPage, BASE, sleep } from "./lib.mjs";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const TAG = arg("tag", "links"), OUT = arg("out", os.tmpdir() + "/scroll-diag/out"), PROFILE = arg("profile", os.tmpdir() + "/scroll-diag/links-profile");
const PORT = Number(arg("port", "9370")), HEADED = arg("headed", "0") === "1", QUERY = arg("query", "");
fs.mkdirSync(OUT, { recursive: true });
const PATCH = `(() => {
  if (self.__linkPatch) return; self.__linkPatch = 1; try { Error.stackTraceLimit = 60; } catch {}
  const isMain = typeof window !== "undefined" && self === window;
  const emit = (o) => { o.t = performance.timeOrigin + performance.now(); o.th = isMain ? "main" : "worker"; try { console.debug("LINK|" + JSON.stringify(o)); } catch {} };
  const stack = () => { const s = (new Error().stack || "").split("\\n").slice(2, 60).map((x) => x.trim()); return s.filter((x) => !/__linkPatch/.test(x)); };
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const head = (src) => { src = src || ""; const name = (src.match(/#define SHADER_NAME\\s+(\\S+)/) || [])[1] || (src.match(/^\\s*\\/\\/\\s*(.{0,80})/m) || [])[1] || ""; const m = src.indexOf("void main"); const mh = m >= 0 ? src.slice(m, m + 110).replace(/\\s+/g, " ") : ""; return { name, mh, len: src.length }; };
  const shSrc = new WeakMap(), prSh = new WeakMap();
  for (const C of [self.WebGLRenderingContext, self.WebGL2RenderingContext]) {
    if (!C) continue; const P = C.prototype;
    const wrap = (n, f) => { const o = P[n]; if (!o) return; P[n] = function (...a) { try { f.call(this, a); } catch {} return o.apply(this, a); }; };
    wrap("shaderSource", (a) => shSrc.set(a[0], a[1]));
    wrap("attachShader", (a) => { let l = prSh.get(a[0]); if (!l) prSh.set(a[0], (l = [])); l.push(a[1]); });
    wrap("linkProgram", (a) => { const l = (prSh.get(a[0]) || []).map((s) => shSrc.get(s) || ""); const fs = l.find((s) => /gl_FragColor|out\\s+(highp\\s+)?vec4|precision/.test(s) && /void main/.test(s) && !/gl_Position/.test(s)) || l[1] || ""; const vs = l.find((s) => /gl_Position/.test(s)) || l[0] || ""; emit({ k: "link", id: hash(vs + fs), fs: head(fs), vs: head(vs), stack: stack() }); });
    const big = (w, h, what) => { if (w * h >= 262144) emit({ k: "alloc", what, w, h, stack: stack().slice(0, 5) }); };
    wrap("texImage2D", (a) => { if (a.length >= 9 && typeof a[3] === "number") big(a[3], a[4], "texImage2D"); else if (a.length >= 6) { const s = a[a.length - 1]; if (s && s.width) big(s.width, s.height, "texImage2D(src)"); } });
    wrap("texSubImage2D", (a) => { const s = a[a.length - 1]; if (s && s.width) big(s.width, s.height, "texSubImage2D(src)"); else if (typeof a[4] === "number") big(a[4], a[5], "texSubImage2D"); });
    wrap("texStorage2D", (a) => big(a[3], a[4], "texStorage2D"));
    wrap("renderbufferStorage", (a) => big(a[2], a[3], "renderbufferStorage"));
    wrap("renderbufferStorageMultisample", (a) => big(a[3], a[4], "renderbufferStorageMultisample"));
  }
})();`;
const L = await launch({ profile: PROFILE, port: PORT, gpu: true, headed: HEADED });
console.log("chrome pid", L.pid);
const events = []; const workers = new Map();
try {
  let page, cdp;
  if (HEADED) { const ctx = L.browser.contexts()[0]; page = ctx.pages()[0] || (await ctx.newPage()); cdp = await ctx.newCDPSession(page); } else ({ page, cdp } = await newPage(L.browser));
  const SCALE = HEADED ? 1 : 2;
  page.on("console", (m) => { const t = m.text(); if (t.startsWith("LINK|")) { try { events.push(JSON.parse(t.slice(5))); } catch {} } });
  await page.addInitScript(PATCH);
  // raw socket for workers
  const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pend = new Map();
  const send = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  ws.addEventListener("message", async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
    if (m.method === "Target.attachedToTarget") {
      const { sessionId, targetInfo } = m.params;
      if (!/worker/.test(targetInfo.type)) { send("Runtime.runIfWaitingForDebugger", {}, sessionId); return; }
      workers.set(sessionId, targetInfo.url);
      await send("Runtime.enable", {}, sessionId);
      await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);
      await send("Runtime.evaluate", { expression: PATCH }, sessionId);
      await send("Runtime.runIfWaitingForDebugger", {}, sessionId);
    } else if (m.method === "Runtime.consoleAPICalled" && m.sessionId) {
      const a = m.params.args && m.params.args[0]; if (a && typeof a.value === "string" && a.value.startsWith("LINK|")) { try { const o = JSON.parse(a.value.slice(5)); o.worker = workers.get(m.sessionId); events.push(o); } catch {} }
    }
  });
  const targetId = (await cdp.send("Target.getTargetInfo")).targetInfo.targetId;
  const { sessionId: psid } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, psid);
  // scroll sampling
  const ys = []; const timer = setInterval(() => { page.evaluate(() => scrollY).then((y) => ys.push([Date.now(), y])).catch(() => {}); }, 50);
  const t0 = Date.now();
  await page.goto(BASE + "/" + QUERY, { waitUntil: "commit" });
  await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 || (document.querySelector("[data-zone]") && !document.querySelector("[data-loader]")), null, { timeout: 90000, polling: 100 });
  const loaderEnd = await page.evaluate(() => { const e = performance.getEntriesByName("loader:end")[0]; const s = performance.getEntriesByName("loader:start")[0]; return { end: e ? performance.timeOrigin + e.startTime : null, start: s ? performance.timeOrigin + s.startTime : null }; });
  console.log("loader end after", loaderEnd.end ? Math.round(loaderEnd.end - t0) : "no mark", "ms");
  await sleep(1000);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const rnd = (a, b) => a + Math.random() * (b - a); const spin = (ms) => sleep(ms);
  const scrollEnd = {};
  let guard = 0;
  while (guard++ < 400) {
    const y = await page.evaluate(() => scrollY); if (y >= maxY - 40) break;
    const P = rnd(22, 40);
    for (let i = 0; i < 64; i++) { let d = i < 12 ? P * (i + 1) / 12 : i < 22 ? P : Math.max(5, P * Math.exp(-(i - 22) / 9)); cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: Math.round(d) * SCALE }).catch(() => {}); await spin(rnd(8, 16)); }
    await spin(rnd(250, 450));
  }
  await sleep(2500);
  clearInterval(timer);
  scrollEnd.t = Date.now();
  const marks = await page.evaluate(() => performance.getEntriesByType("mark").filter((m) => !m.name.startsWith("sy:")).map((m) => [m.name, performance.timeOrigin + m.startTime]));
  fs.writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify({ tag: TAG, query: QUERY, t0, loaderEnd, maxY, marks, ys, events, workers: [...workers.values()] }));
  console.log("done", TAG, events.length, "events", workers.size, "workers");
  ws.close();
} finally { await L.close(); }
console.log("chrome closed");
