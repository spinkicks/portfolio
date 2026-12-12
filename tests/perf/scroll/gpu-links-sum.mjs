// Reads a trace written by gpu-trace.mjs and lists every shader program link (and program-cache load) the GPU process waited on.
// Usage: node --max-old-space-size=8000 tests/perf/scroll/gpu-links-sum.mjs OUT/NAME.json [MIN_MS=0.5] [--json FILE] [--src 1]
// What a row is: an ANGLE `Program::MainLinkLoadEvent::wait` on a GPU-process thread (category gpu.angle). Columns:
//   t      ms relative to the page's `loader:end` mark (negative = under the loader)
//   y      scroll position (last `sy:` mark before it; "-" before the scroll started)
//   dur    ms of the wait
//   ctx    GPU context type of the command buffer running at that moment (innermost enclosing gpu event of the GPU main thread):
//          WebGL, RendererMainThread (main-thread raster/canvas 2D), RendererBlinkWorker (worker contexts), RendererRasterWorker
//          (tile raster), BrowserRasterWorker (browser UI), viz-draw (compositor draw: SkiaOutputSurfaceImplOnGpu), none
//   own    "skia" when the HLSL/GLSL compiled during the wait is Skia's (names `sk_FragColor`/`sk_RTAdjust`), "page" for a program
//          with other sources, "cache" when no compile or link task ran (program loaded from the GPU shader cache), "?" unknown
//   late   the longest requestAnimationFrame gap (ms) overlapping the wait, if the probe was on and it was over 16.7 ms
// Then totals per profile half (before/after loader end) and per context and owner.
import fs from "node:fs";
import readline from "node:readline";

const runFile = process.argv[2];
const MIN = Number(process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : 0.5);
const JSONOUT = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
const SRC = process.argv.includes("--src");
const run = JSON.parse(fs.readFileSync(runFile, "utf8"));
const traceFile = runFile.replace(/\.json$/, ".trace.json");

const procName = new Map(), thrName = new Map();
const evs = new Map(); // tid -> X events of the GPU process (compact)
const marks = []; // [name, ts]
const KEEP_GPU = /^(Program::MainLinkLoadEvent::wait|CompileEvent::wait|LinkTaskD3D::link|GetPixelExecutableTask::run|GetVertexExecutableTask::run|ShaderTranslateTaskD3D::run|D3DCompile|RendererMainThread|RendererBlinkWorker|RendererRasterWorker|BrowserRasterWorker|RendererCompositor|WebGL|SkiaOutputSurfaceImplOnGpu::.*)$/;
const lines = () => readline.createInterface({ input: fs.createReadStream(traceFile, { encoding: "utf8" }), crlfDelay: Infinity });
const clean = (line) => { line = line.trim(); if (line.startsWith('{"traceEvents":[')) line = line.slice(16); if (!line.startsWith("{")) return null; if (line.endsWith(",")) line = line.slice(0, -1); return line; };
// pass 1: process and thread names (metadata can be written at the end of the file)
for await (let line of lines()) {
  if (!line.includes('"ph":"M"')) continue; line = clean(line); if (!line) continue;
  let e; try { e = JSON.parse(line); } catch { continue; }
  if (e.name === "process_name") procName.set(e.pid, e.args.name); else if (e.name === "thread_name") thrName.set(e.pid + ":" + e.tid, e.args.name);
}
const gpuPid = [...procName].find(([, n]) => n === "GPU Process")?.[0];
// pass 2: the GPU process events we need, and the page's user-timing marks
for await (let line of lines()) {
  const isMark = line.includes('"cat":"blink.user_timing"');
  if (!isMark && !(line.includes(`"pid":${gpuPid},`) && line.includes('"ph":"X"'))) continue;
  line = clean(line); if (!line) continue;
  let e; try { e = JSON.parse(line); } catch { continue; }
  if (isMark) { if (/^(loader:|SCROLL_|sy:)/.test(e.name)) marks.push([e.name, e.ts, e.pid]); continue; }
  if (e.pid !== gpuPid || !KEEP_GPU.test(e.name)) continue;
  let arr = evs.get(e.tid); if (!arr) evs.set(e.tid, (arr = []));
  arr.push({ name: e.name, ts: e.ts, dur: e.dur || 0, src: e.args && e.args.source ? e.args.source : undefined });
}
// process metadata comes first in the trace stream in practice; if not, events of non-GPU processes are filtered out by name above.
for (const arr of evs.values()) arr.sort((a, b) => a.ts - b.ts);
const mk = (n) => { const m = marks.filter((m) => m[0] === n).sort((a, b) => a[1] - b[1]); return m.length ? m[0][1] : null; };
const ts_end = mk("loader:end");
if (ts_end === null) { console.log("no loader:end mark in the trace"); process.exit(1); }
const ts_scroll = mk("SCROLL_START");
const syMarks = marks.filter((m) => m[0].startsWith("sy:")).map((m) => [m[1], Number(m[0].slice(3))]).sort((a, b) => a[0] - b[0]);
const yAt = (ts) => { if (ts_scroll !== null && ts < ts_scroll) return null; let lo = 0, hi = syMarks.length - 1, r = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (syMarks[m][0] <= ts) { r = syMarks[m][1]; lo = m + 1; } else hi = m - 1; } return r; };
// rAF frames -> trace clock
const perfMark = (n) => { const m = (run.marks || []).find((m) => m[0] === n); return m ? m[1] : null; };
const off = ts_end - perfMark("loader:end") * 1000;
const frames = (run.frames || []).map((f) => [f[0] * 1000 + off, f[1]]);
const gaps = []; for (let i = 1; i < frames.length; i++) { const g = frames[i][0] - frames[i - 1][0]; if (g > 16700) gaps.push([frames[i - 1][0], frames[i][0], g]); }
const gapFor = (a, b) => { let best = 0; for (const g of gaps) { if (g[1] < a) continue; if (g[0] > b) break; best = Math.max(best, g[2]); } return best / 1000; };
const CTX = ["WebGL", "RendererMainThread", "RendererBlinkWorker", "RendererRasterWorker", "BrowserRasterWorker", "RendererCompositor"];
const rows = [];
// GLSL of the fragment shader of a program, headers removed (Skia: SkSL-generated; page: the page's own)
const clean2 = (s) => s.replace(/#version[^\n]*\n|#extension[^\n]*\n|precision [^\n]*\n/g, "").replace(/\s+/g, " ").trim();
const fragOf = (glsl) => { const f = glsl.filter((s) => /sk_FragColor|fragColor|gl_FragColor/.test(s) && !/gl_Position\s*=/.test(s)); return f.length ? clean2(f[f.length - 1]) : ""; };
const allTasks = []; for (const arr of evs.values()) for (const e of arr) if (/^(LinkTaskD3D::link|GetPixelExecutableTask::run|GetVertexExecutableTask::run|ShaderTranslateTaskD3D::run)$/.test(e.name)) allTasks.push(e);
allTasks.sort((a, b) => a.ts - b.ts);
const ovl = (e, a, b) => e.ts < b && e.ts + e.dur > a;
for (const [tid, arr] of evs) {
  for (let i = 0; i < arr.length; i++) {
    const w = arr[i]; if (w.name !== "Program::MainLinkLoadEvent::wait") continue;
    // enclosing events
    let ctx = "none", viz = null;
    for (let j = i - 1, n = 0; j >= 0 && n < 4000; j--, n++) { const p = arr[j]; if (p.ts + p.dur >= w.ts + w.dur && p.ts <= w.ts) { if (CTX.includes(p.name)) { ctx = p.name; break; } if (/^SkiaOutputSurfaceImplOnGpu::/.test(p.name)) { viz = p.name; } } if (w.ts - p.ts > 3e6) break; }
    if (ctx === "none" && viz) ctx = "viz-draw";
    // tasks overlapping the wait
    const a = w.ts - 1500, b = w.ts + w.dur + 1500;
    const tasks = allTasks.filter((t) => ovl(t, a, b));
    const link = tasks.some((t) => t.name === "LinkTaskD3D::link");
    const hlsl = tasks.filter((t) => /Executable/.test(t.name) && t.src).map((t) => t.src);
    const glsl = allTasks.filter((t) => t.name === "ShaderTranslateTaskD3D::run" && t.src && t.ts >= w.ts - 40000 && t.ts <= w.ts + w.dur).map((t) => t.src);
    const all = hlsl.concat(glsl);
    const own = all.length ? (all.some((s) => /sk_FragColor|sk_RTAdjust|sk_FragCoord|_usk_/.test(s)) ? "skia" : "page") : link ? "?" : "cache";
    rows.push({ tid, tname: thrName.get(gpuPid + ":" + tid) || "", t: (w.ts - ts_end) / 1000, y: yAt(w.ts), dur: w.dur / 1000, ctx, own, link, late: gapFor(w.ts, w.ts + w.dur), glsl: glsl.filter((s) => /void main/.test(s)).slice(-2), frag: fragOf(glsl, hlsl), });
  }
}
rows.sort((a, b) => a.t - b.t);
const fmt = (n, d = 1) => (n === null || n === undefined ? "-" : n.toFixed(d));
console.log(`${run.tag} query=${run.query || "-"} chrome=${run.chrome} loader:end at trace+${(ts_end / 1000).toFixed(0)} ms; maxY ${run.maxY}; rAF probe frames ${frames.length}`);
const shown = rows.filter((r) => r.dur >= MIN);
console.log("t(ms vs loader:end)   y     dur   ctx                    own    link late");
for (const r of shown) {
  if (r.t < 0 && !process.argv.includes("--all")) continue;
  console.log(String(fmt(r.t, 0)).padStart(8), String(r.y ?? "-").padStart(6), fmt(r.dur).padStart(6), r.ctx.padEnd(22), r.own.padEnd(6), r.link ? "link" : "    ", r.late ? fmt(r.late) : "");
  if (SRC && r.frag) console.log("      FS:", r.frag.slice(0, Number(process.env.SRCLEN ?? 420)));
}
const sum = (xs) => xs.reduce((a, r) => a + r.dur, 0);
const before = rows.filter((r) => r.t < 0), after = rows.filter((r) => r.t >= 0);
console.log(`\nTOTAL before loader:end: ${before.length} waits ${fmt(sum(before))} ms; after: ${after.length} waits ${fmt(sum(after))} ms; after and >=${MIN} ms: ${after.filter((r) => r.dur >= MIN).length}`);
const by = new Map(); for (const r of after) { const k = r.ctx + "/" + r.own; const v = by.get(k) || { n: 0, ms: 0 }; v.n++; v.ms += r.dur; by.set(k, v); }
for (const [k, v] of [...by].sort((a, b) => b[1].ms - a[1].ms)) console.log("  after", k.padEnd(34), v.n, fmt(v.ms), "ms");
const scrollRows = after.filter((r) => r.y !== null);
console.log(`during the scroll: ${scrollRows.length} waits ${fmt(sum(scrollRows))} ms, with a late rAF frame: ${scrollRows.filter((r) => r.late).length} (${fmt(sum(scrollRows.filter((r) => r.late)))} ms)`);
// Frames of the scroll (the probe's requestAnimationFrame gaps between SCROLL_START and SCROLL_END) and the loader's timeline.
const sS = perfMark("SCROLL_START"), sE = perfMark("SCROLL_END");
const fr = (run.frames || []).filter((f) => sS !== null && f[0] >= sS && f[0] <= sE);
let late = 0, st50 = 0, st50ms = 0;
for (let i = 1; i < fr.length; i++) { const g = fr[i][0] - fr[i - 1][0]; if (g > 16.7) late++; if (g >= 50) { st50++; st50ms += g; } }
const loader = {}; for (const n of ["loader:start", "loader:sixty", "loader:cut", "loader:expand-start", "loader:end", "prewarm:start", "prewarm:home", "prewarm:end"]) loader[n] = perfMark(n);
console.log(`scroll frames ${fr.length}: over 16.7 ms ${late}, stalls of 50 ms or more ${st50} (${fmt(st50ms, 0)} ms); loader ${JSON.stringify(Object.fromEntries(Object.entries(loader).filter(([, v]) => v !== null).map(([k, v]) => [k.replace("loader:", ""), Math.round(v)])))}`);
if (JSONOUT) fs.writeFileSync(JSONOUT, JSON.stringify({ tag: run.tag, rows, frames: { n: fr.length, late, st50, st50ms }, loader }));
