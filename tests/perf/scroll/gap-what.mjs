// What was busy during a frame gap: for each requestAnimationFrame gap of MIN ms or more after SCROLL_START (default 50), lists the
// trace events of 3 ms or more that overlap it, per process and thread, longest first. Needs a gpu-trace.mjs run that recorded the
// `timeline` categories (`--cats timeline`) so the renderer's tasks are in the trace.
// Usage: node --max-old-space-size=8000 tests/perf/scroll/gap-what.mjs OUT/NAME.json [MIN=50] [MAXY_FILTER_LO MAXY_FILTER_HI]
//   (NAME.trace.json next to NAME.json). The last two numbers keep only gaps whose scroll position lies between them.
import fs from "node:fs";
import readline from "node:readline";
const [runFile, minArg, lo, hi] = process.argv.slice(2);
const MIN = Number(minArg || 50);
const run = JSON.parse(fs.readFileSync(runFile, "utf8"));
const traceFile = runFile.replace(/\.json$/, ".trace.json");
const perfMark = (n) => { const m = (run.marks || []).find((m) => m[0] === n); return m ? m[1] : null; };
const sS = perfMark("SCROLL_START"), sE = perfMark("SCROLL_END");
const fr = (run.frames || []).filter((f) => f[0] >= sS && f[0] <= sE);
const gaps = [];
for (let i = 1; i < fr.length; i++) { const g = fr[i][0] - fr[i - 1][0]; if (g >= MIN && (!lo || (fr[i][1] >= Number(lo) && fr[i][1] <= Number(hi)))) gaps.push({ a: fr[i - 1][0], b: fr[i][0], g, y: fr[i][1] }); }
console.log("gaps", gaps.map((g) => `${Math.round(g.a)}+${Math.round(g.g)}@y${Math.round(g.y)}`).join(" "));
if (gaps.length === 0) process.exit(0);
const clean = (line) => { line = line.trim(); if (line.startsWith('{"traceEvents":[')) line = line.slice(16); if (!line.startsWith("{")) return null; if (line.endsWith(",")) line = line.slice(0, -1); return line; };
const lines = () => readline.createInterface({ input: fs.createReadStream(traceFile, { encoding: "utf8" }), crlfDelay: Infinity });
const procName = new Map(), thrName = new Map();
let tsEnd = null;
for await (let line of lines()) {
  if (line.includes('"ph":"M"') && (line.includes('"process_name"') || line.includes('"thread_name"'))) {
    line = clean(line); if (!line) continue; let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.name === "process_name") procName.set(e.pid, e.args.name); else thrName.set(e.pid + ":" + e.tid, e.args.name);
  } else if (tsEnd === null && line.includes('"name":"loader:end"') && line.includes("blink.user_timing")) {
    line = clean(line); if (!line) continue; try { tsEnd = JSON.parse(line).ts; } catch {}
  }
}
const off = tsEnd - perfMark("loader:end") * 1000;
const wins = gaps.map((g) => ({ ...g, ta: g.a * 1000 + off - 30000, tb: g.b * 1000 + off, ev: [] }));
for await (let line of lines()) {
  if (!line.includes('"ph":"X"')) continue;
  const m = /"dur":(\d+)/.exec(line); if (!m || Number(m[1]) < 3000) continue;
  line = clean(line); if (!line) continue; let e; try { e = JSON.parse(line); } catch { continue; }
  for (const w of wins) if (e.ts < w.tb && e.ts + e.dur > w.ta) w.ev.push({ p: procName.get(e.pid) || e.pid, t: thrName.get(e.pid + ":" + e.tid) || e.tid, name: e.name, dur: e.dur / 1000, at: (e.ts - w.ta) / 1000 - 30 });
}
for (const w of wins) {
  console.log(`\n== gap ${Math.round(w.a)} + ${Math.round(w.g)} ms at y ${Math.round(w.y)} (events of 3 ms or more overlapping, offset in ms from the start of the gap)`);
  const by = new Map();
  for (const e of w.ev) { const k = `${e.p} / ${e.t}`; const arr = by.get(k) || []; arr.push(e); by.set(k, arr); }
  for (const [k, arr] of by) {
    arr.sort((a, b) => b.dur - a.dur);
    console.log(`  ${k}: ` + arr.slice(0, 6).map((e) => `${e.name} ${e.dur.toFixed(1)}ms@${e.at.toFixed(0)}`).join("; "));
  }
}
