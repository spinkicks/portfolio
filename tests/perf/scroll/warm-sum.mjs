// Numbers for the warm-up change from one warm-pass.mjs result.
// Usage: node --max-old-space-size=8000 tests/perf/scroll/warm-sum.mjs OUT/NAME [--win 6400-8000] [--decode 7592-7928] [--blob 1000-1400]
// Reads OUT/NAME.json and OUT/NAME.trace.json. Prints JSON: in the scroll window, main-thread tasks over 8 ms (count,
// worst, list with scrollY), GPU-process tasks over 8 ms, worker tasks over 1 s, frame interval p95 and worst, image
// decodes in the decode window, main-thread tasks over 8 ms in the blob window, the page-load-relative time of the
// warmup:* marks, and long-animation-frames while the page sat on the Hero.
import fs from "node:fs";
import readline from "node:readline";

const base = process.argv[2];
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const range = (s) => s.split("-").map(Number);
const WIN = range(arg("win", "6400-8000"));
const DEC = range(arg("decode", "7592-7928"));
const BLOB = range(arg("blob", "1000-1400"));
const meta = JSON.parse(fs.readFileSync(base + ".json", "utf8"));

const thr = new Map();
const events = new Map();
const marks = [];
const rl = readline.createInterface({ input: fs.createReadStream(base + ".trace.json", { encoding: "utf8" }), crlfDelay: Infinity });
for await (let line of rl) {
  line = line.trim();
  if (line.startsWith('{"traceEvents":[')) line = line.slice(16);
  if (!line.startsWith("{")) continue;
  if (line.endsWith(",")) line = line.slice(0, -1);
  let e; try { e = JSON.parse(line); } catch { continue; }
  if (!e.ph) continue;
  if (e.ph === "M") { if (e.name === "thread_name") thr.set(e.pid + ":" + e.tid, e.args.name); continue; }
  if (e.name && (e.name.startsWith("sy:") || e.name === "RUN_START" || e.name === "RUN_END")) { marks.push({ name: e.name, ts: e.ts }); continue; }
  if (e.ph !== "X" && e.ph !== "B" && e.ph !== "E") continue;
  const k = e.pid + ":" + e.tid;
  if (e.ph === "X" && (e.dur || 0) < 400) continue;
  let arr = events.get(k); if (!arr) events.set(k, (arr = []));
  arr.push({ ph: e.ph, name: e.name, ts: e.ts, dur: e.dur, args: e.name === "Decode Image" || e.name === "ImageDecodeTask" ? e.args : undefined });
}
const name = (k) => thr.get(k) || "?";
let main = null, mainN = -1;
for (const [k, arr] of events) if (name(k) === "CrRendererMain") { if (arr.length > mainN) { mainN = arr.length; main = k; } }
const wm = marks.filter((m) => m.name.startsWith("sy:")).sort((a, b) => a.ts - b.ts);
const RS = marks.find((m) => m.name === "RUN_START")?.ts ?? 0;
const RE = marks.find((m) => m.name === "RUN_END")?.ts ?? Infinity;
const yAt = (ts) => { let lo = 0, hi = wm.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (wm[m].ts <= ts) { r = m; lo = m + 1; } else hi = m - 1; } return r < 0 ? 0 : Number(wm[r].name.slice(3)); };

function topLevel(arr) {
  const xs = []; const st = [];
  const sorted = arr.slice().sort((a, b) => a.ts - b.ts || (b.dur || 0) - (a.dur || 0));
  for (const e of sorted) {
    if (e.ph === "X") xs.push(e);
    else if (e.ph === "B") st.push(e);
    else { const b = st.pop(); if (b) { b.dur = e.ts - b.ts; xs.push(b); } }
  }
  xs.sort((a, b) => a.ts - b.ts || (b.dur || 0) - (a.dur || 0));
  const roots = []; let end = -1;
  for (const e of xs) { if (e.ts >= end) { roots.push(e); end = e.ts + (e.dur || 0); } else end = Math.max(end, e.ts + (e.dur || 0)); }
  return roots;
}
const inWin = (y, w) => y >= w[0] && y <= w[1];
const sumTasks = (k, w, minMs) => {
  const roots = topLevel(events.get(k) || []).filter((t) => t.ts >= RS && t.ts <= RE && (t.dur || 0) / 1000 > minMs);
  const sel = roots.filter((t) => inWin(yAt(t.ts), w));
  return { count: sel.length, worstMs: sel.reduce((m, t) => Math.max(m, t.dur / 1000), 0), list: sel.map((t) => [Math.round(yAt(t.ts)), Math.round(t.dur / 100) / 10, t.name]) };
};
const out = { tag: meta.tag, query: meta.query, fresh: meta.fresh, curtainMs: meta.curtainMs };
out.mainTasksOver8_win = sumTasks(main, WIN, 8);
const gpuKeys = [...events.keys()].filter((k) => name(k) === "CrGpuMain");
out.gpuTasksOver8_win = { count: 0, worstMs: 0, list: [] };
for (const k of gpuKeys) { const r = sumTasks(k, WIN, 8); out.gpuTasksOver8_win.count += r.count; out.gpuTasksOver8_win.worstMs = Math.max(out.gpuTasksOver8_win.worstMs, r.worstMs); out.gpuTasksOver8_win.list.push(...r.list); }
out.mainTasksOver8_blobWin = sumTasks(main, BLOB, 8);
out.mainTasksOver8_whole = sumTasks(main, [0, 1e9], 8).count;
out.gpuTasksOver8_whole = gpuKeys.reduce((n, k) => n + sumTasks(k, [0, 1e9], 8).count, 0);
// workers: tasks over 1 s
out.workerTasksOver1s = [];
for (const [k, arr] of events) {
  if (!/worker/i.test(name(k))) continue;
  for (const t of topLevel(arr)) if (t.ts >= RS && t.ts <= RE && t.dur > 1e6) out.workerTasksOver1s.push([name(k), Math.round(yAt(t.ts)), Math.round(t.dur / 1e5) / 10]);
}
// decodes
out.decodes_win = [];
for (const [k, arr] of events) for (const e of arr) {
  if (e.name !== "Decode Image" || e.ph !== "X") continue;
  const y = yAt(e.ts); if (e.ts < RS || e.ts > RE) continue;
  if (inWin(y, DEC)) out.decodes_win.push([Math.round(y), Math.round(e.dur / 100) / 10, e.args?.imageType ?? e.args?.data?.imageType ?? null, JSON.stringify(e.args).slice(0, 160)]);
}
out.decodes_win.sort((a, b) => a[0] - b[0]);
out.decodeTotalMs_win = Math.round(out.decodes_win.reduce((s, d) => s + d[1], 0));
// frames
const fr = meta.rec.frames; const iv = [];
for (let i = 1; i < fr.length; i++) {
  const y = fr[i][1];
  const moving = fr[i][1] !== fr[i - 1][1] || (fr[i + 1] && fr[i + 1][1] !== fr[i][1]);
  if (inWin(y, WIN) && moving) iv.push(fr[i][0] - fr[i - 1][0]);
}
iv.sort((a, b) => a - b);
out.frames_win = { n: iv.length, p50: iv[Math.floor(iv.length * 0.5)], p95: iv[Math.floor(iv.length * 0.95)], worst: iv[iv.length - 1], over9: iv.filter((x) => x > 9).length, over17: iv.filter((x) => x > 17.2).length };
// marks and Hero LoAF
const wmarks = meta.marks.filter((m) => /warmup/.test(m[0]));
out.warmMarks = wmarks;
const startMark = wmarks.find((m) => m[0] === "warmup:start");
const allMark = wmarks.find((m) => m[0] === "warmup:all-warm");
const runStartPage = meta.tTraceStartPage;
const heroLoaf = meta.rec.loaf.filter((l) => startMark && l[0] >= startMark[1] && l[0] < runStartPage && (!allMark || l[0] < allMark[1] + 200));
out.heroLoaf_duringWarm = { n: heroLoaf.length, over8_33: heroLoaf.filter((l) => l[1] > 8.33).length, worstMs: heroLoaf.reduce((m, l) => Math.max(m, l[1]), 0), list: heroLoaf.filter((l) => l[1] > 8.33).slice(0, 12).map((l) => [Math.round(l[0]), Math.round(l[1]), JSON.stringify(l[4]).slice(0, 200)]) };
const heroFrames = fr.filter((f) => startMark && f[0] >= startMark[1] && (!allMark || f[0] <= allMark[1]) && f[0] < runStartPage);
let hf = 0, hw = 0; for (let i = 1; i < heroFrames.length; i++) { const d = heroFrames[i][0] - heroFrames[i - 1][0]; if (d > 9) hf++; hw = Math.max(hw, d); }
out.heroFrames_duringWarm = { n: heroFrames.length, over9ms: hf, worstIntervalMs: Math.round(hw * 10) / 10 };
out.errors = meta.errors;
// One line per key; lists as compact [y, ms, ...] tuples.
for (const [key, v] of Object.entries(out)) console.log(key + ": " + JSON.stringify(v, (kk, val) => (kk === "list" || kk === "decodes_win") && Array.isArray(val) ? val.map((x) => JSON.stringify(x)).join(" ") : val));
