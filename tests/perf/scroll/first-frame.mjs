// What does the renderer main thread do between the end of the loader and the first scroll frame?
// Usage: REPO=<repo root> NEXT_DIST_DIR=<build folder with source maps, default .next> node --max-old-space-size=8000 \
//          tests/perf/scroll/first-frame.mjs OUT/NAME.json [WINDOW_MS=400] [MIN_TASK_MS=12]
// Input: a run from `gpu-trace.mjs --cats timeline --probe 0 --scrollmarks 0 [--tag NAME]` (no in-page probe, no scroll listener:
// the page is untouched; the trace has the renderer timeline and the V8 CPU profile). Needs a build made with
// productionBrowserSourceMaps (local edit, never commit) to name functions.
// Prints: loader:end and the first wheel event on the trace clock, then every top-level main-thread task of at least MIN_TASK_MS
// between loader:end and first wheel + WINDOW_MS, with its biggest children (events of 3 ms or more) and the CPU profile's top
// functions inside that task (source-mapped to file:line), then the tasks of the first scroll frame (the frame that follows the
// first wheel event: BeginMainThreadFrame to the next Commit).
import fs from "node:fs";
import readline from "node:readline";
import { orig } from "./sm.mjs";

const runFile = process.argv[2];
const WINDOW = Number(process.argv[3] ?? 400) * 1000;
const MINT = Number(process.argv[4] ?? 12) * 1000;
const run = JSON.parse(fs.readFileSync(runFile, "utf8"));
const traceFile = runFile.replace(/\.json$/, ".trace.json");
const lines = () => readline.createInterface({ input: fs.createReadStream(traceFile, { encoding: "utf8" }), crlfDelay: Infinity });
const clean = (line) => { line = line.trim(); if (line.startsWith('{"traceEvents":[')) line = line.slice(16); if (!line.startsWith("{")) return null; if (line.endsWith(",")) line = line.slice(0, -1); return line; };

// pass 1: names, and which thread wrote the `loader:end` mark
const thr = new Map(); let endEv = null;
for await (let line of lines()) {
  if (line.includes('"ph":"M"') && line.includes('"thread_name"')) { const l = clean(line); if (l) { try { const e = JSON.parse(l); thr.set(e.pid + ":" + e.tid, e.args.name); } catch {} } }
  else if (line.includes('"name":"loader:end"')) { const l = clean(line); if (l) { try { const e = JSON.parse(l); if (e.cat === "blink.user_timing" && !endEv) endEv = e; } catch {} } }
}
if (!endEv) { console.log("no loader:end mark"); process.exit(1); }
const pid = endEv.pid;
// main thread of that renderer: the CrRendererMain thread
const mainTid = [...thr].find(([k, n]) => k.startsWith(pid + ":") && n === "CrRendererMain")?.[0].split(":")[1];
const tEnd = endEv.ts;
// pass 2: events of that thread
const ev = []; const profs = new Map();
for await (let line of lines()) {
  if (!line.includes(`"pid":${pid},`) || !line.includes(`"tid":${mainTid},`)) continue;
  const l = clean(line); if (!l) continue; let e; try { e = JSON.parse(l); } catch { continue; }
  if (e.tid !== Number(mainTid) || e.pid !== pid) continue;
  if (e.name === "Profile" && e.args?.data) { profs.set(e.id, { nodes: new Map(), samples: [], last: e.args.data.startTime ?? e.ts }); continue; }
  if (e.name === "ProfileChunk" && e.args?.data) { const p = profs.get(e.id); if (!p) continue; const cp = e.args.data.cpuProfile; if (!cp) continue; for (const n of cp.nodes || []) p.nodes.set(n.id, { cf: n.callFrame, parent: n.parent }); const td = e.args.data.timeDeltas || []; (cp.samples || []).forEach((sm, i) => { p.last += td[i] || 0; p.samples.push([p.last, sm]); }); continue; }
  if (e.ph === "X" && e.ts >= tEnd - 200000) ev.push({ name: e.name, ts: e.ts, dur: e.dur || 0, args: /^(FunctionCall|EventDispatch|EvaluateScript|TimerFire|FireAnimationFrame|v8.callFunction)$/.test(e.name) ? e.args : undefined });
  else if (e.ph === "I" && /^(BeginMainThreadFrame)$/.test(e.name) && e.ts >= tEnd) ev.push({ name: e.name, ts: e.ts, dur: 0 });
}
ev.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
const wheel = ev.find((e) => e.name === "EventDispatch" && e.args?.data?.type === "wheel" && e.ts > tEnd);
const tWheel = wheel ? wheel.ts : null;
const rel = (t) => ((t - tEnd) / 1000).toFixed(0).padStart(6);
console.log(`${run.tag}: loader:end at trace ${(tEnd / 1000).toFixed(0)} ms; first wheel event ${tWheel ? "+" + ((tWheel - tEnd) / 1000).toFixed(0) + " ms after loader:end" : "not found"}; main thread tid ${mainTid}; profile samples ${[...profs.values()].reduce((a, p) => a + p.samples.length, 0)}`);
const prof = [...profs.values()].sort((a, b) => b.samples.length - a.samples.length)[0];
const lab = new Map();
const label = (id) => {
  const n = prof.nodes.get(id); if (!n?.cf) return null; const cf = n.cf; const k = cf.url + "|" + cf.lineNumber + "|" + cf.columnNumber; if (lab.has(k)) return lab.get(k);
  let r; if (!cf.url) r = { l: "(" + (cf.functionName || "native") + ")", app: false };
  else { const o = orig(cf.url, cf.lineNumber, cf.columnNumber); r = o ? { l: `${o.name || cf.functionName || "(anon)"} ${o.src}:${o.line}`, app: /^app\//.test(o.src) } : { l: `${cf.functionName || "(anon)"} ${cf.url.split("/").pop().split("?")[0]}:${cf.lineNumber}`, app: false }; }
  lab.set(k, r); return r;
};
const chain = (id) => { const o = []; while (id != null && o.length < 60) { o.push(id); id = prof.nodes.get(id)?.parent; } return o; };
const topFns = (a, b, n = 5) => {
  if (!prof) return []; const agg = new Map(); const S = prof.samples;
  for (let i = 0; i < S.length - 1; i++) { const [ts, nd] = S[i]; if (ts < a || ts >= b) continue; const dt = Math.min(S[i + 1][0] - ts, 5000); let key = null; for (const id of chain(nd)) { const x = label(id); if (x && x.app) { key = x.l; break; } } if (!key) key = (label(nd)?.l) || "?"; agg.set(key, (agg.get(key) || 0) + dt); }
  return [...agg].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${k}=${(v / 1000).toFixed(0)}`);
};
// top-level tasks: the outermost events that are RunTask (or the outermost of any kind)
const tasks = []; let end = -1;
for (const e of ev) { if (e.ts < end) continue; if (e.dur > 0) { tasks.push(e); end = e.ts + e.dur; } }
const from = tEnd, to = (tWheel ?? tEnd + 2e6) + WINDOW;
console.log("\ntop-level main-thread tasks of at least " + MINT / 1000 + " ms (ms relative to loader:end; 'w' = ms since the first wheel event)");
for (const t of tasks) {
  if (t.ts < from || t.ts > to || t.dur < MINT) continue;
  const kids = ev.filter((c) => c !== t && c.ts >= t.ts && c.ts + c.dur <= t.ts + t.dur && c.dur >= 3000 && c.name !== "RunTask" && c.name !== "ThreadControllerImpl::RunTask");
  // biggest children, collapsed by name (outermost of each name only)
  const by = new Map(); for (const c of kids) { const d = c.args?.data; let nm = c.name; if (d && d.url) { const o = orig(d.url, (d.lineNumber || 1) - 1, (d.columnNumber || 1) - 1); nm += " " + (o ? `${o.src}:${o.line}` : String(d.url).split("/").pop()) + (d.functionName ? " " + d.functionName : ""); } else if (d?.type) nm += ":" + d.type; by.set(nm, Math.max(by.get(nm) || 0, c.dur)); }
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k}=${(v / 1000).toFixed(0)}`);
  console.log(`${rel(t.ts)} ms${tWheel ? " (w" + ((t.ts - tWheel) / 1000).toFixed(0) + ")" : ""}  ${(t.dur / 1000).toFixed(0).padStart(4)} ms  ${t.name}`);
  if (top.length) console.log("          children: " + top.join("; "));
  const fns = topFns(t.ts, t.ts + t.dur); if (fns.length) console.log("          profile:  " + fns.join("; "));
}
if (tWheel) {
  const bm = ev.filter((e) => e.name === "BeginMainThreadFrame" && e.ts >= tWheel - 20000).slice(0, 3).map((e) => ((e.ts - tWheel) / 1000).toFixed(1));
  console.log(`\nBeginMainThreadFrame events from 20 ms before the first wheel event (ms relative to it): ${bm.join(", ")}`);
  const w = tasks.filter((t) => t.ts >= tWheel - 20000 && t.ts <= tWheel + 300000).map((t) => `${((t.ts - tWheel) / 1000).toFixed(0)}:${(t.dur / 1000).toFixed(0)}ms`);
  console.log(`main-thread tasks within 300 ms of the first wheel event (offset:duration): ${w.slice(0, 30).join(" ")}`);
  console.log(`longest task in that range: ${Math.max(0, ...tasks.filter((t) => t.ts >= tWheel - 20000 && t.ts <= tWheel + 300000).map((t) => t.dur)) / 1000} ms`);
}
