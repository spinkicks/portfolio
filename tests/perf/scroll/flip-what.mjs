// What every thread did around the Hero's return: reads a hero-return.mjs trace (--trace 1), finds the `hero-uncovered@y` user-timing
// marks (written when data-hero-covered is removed, on the way up) and lists, for the window [-PRE, +POST] ms around each,
// the trace events of MIN ms or more per process and thread (longest first, with their offset from the flip), plus the rAF gaps
// of the page inside the window.
// Usage: node --max-old-space-size=8000 tests/perf/scroll/flip-what.mjs OUT/NAME.trace.json [MIN=0.5] [PRE=30] [POST=80] [WHICH=last|all]
import fs from "node:fs";
import readline from "node:readline";
const [traceFile, minArg, preArg, postArg, which] = process.argv.slice(2);
const MIN = Number(minArg || 0.5) * 1000, PRE = Number(preArg || 30) * 1000, POST = Number(postArg || 80) * 1000;
const clean = (line) => { line = line.trim(); if (line.startsWith('{"traceEvents":[')) line = line.slice(16); if (!line.startsWith("{")) return null; if (line.endsWith(",")) line = line.slice(0, -1); return line; };
const lines = () => readline.createInterface({ input: fs.createReadStream(traceFile, { encoding: "utf8" }), crlfDelay: Infinity });
const procName = new Map(), thrName = new Map(), flips = [];
for await (let line of lines()) {
  if (line.includes('"ph":"M"') && (line.includes('"process_name"') || line.includes('"thread_name"'))) {
    line = clean(line); if (!line) continue; let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.name === "process_name") procName.set(e.pid, e.args.name); else thrName.set(e.pid + ":" + e.tid, e.args.name);
  } else if (line.includes('"name":"hero-uncovered@') || line.includes('"name":"hero-covered@')) {
    line = clean(line); if (!line) continue; try { const e = JSON.parse(line); flips.push({ name: e.name, ts: e.ts }); } catch {}
  }
}
const ups = flips.filter((f) => f.name.startsWith("hero-uncovered"));
const picks = which === "all" ? ups : ups.slice(-1);
console.log("flips", flips.map((f) => f.name).join(" "), "using", picks.map((p) => p.name).join(" "));
const wins = picks.map((p) => ({ ...p, a: p.ts - PRE, b: p.ts + POST, ev: [] }));
for await (let line of lines()) {
  if (!line.includes('"ph":"X"') && !line.includes('"ph":"b"') && !line.includes('"ph":"n"')) continue;
  const m = /"dur":(\d+)/.exec(line); if (!m || Number(m[1]) < MIN) continue;
  line = clean(line); if (!line) continue; let e; try { e = JSON.parse(line); } catch { continue; }
  for (const w of wins) if (e.ts < w.b && e.ts + e.dur > w.a) w.ev.push({ p: procName.get(e.pid) || e.pid, t: thrName.get(e.pid + ":" + e.tid) || e.tid, name: e.name, dur: e.dur / 1000, at: (e.ts - w.ts) / 1000, args: e.args });
}
for (const w of wins) {
  console.log(`\n== ${w.name}: events >= ${MIN / 1000} ms, offset from the flip (ms), window -${PRE / 1000}..+${POST / 1000}`);
  const by = new Map();
  for (const e of w.ev) { const k = `${e.p} / ${e.t}`; const arr = by.get(k) || []; arr.push(e); by.set(k, arr); }
  for (const [k, arr] of by) {
    // collapse the wrapper tasks that only repeat their children
    const skip = /^(RunTask|ThreadControllerImpl::RunTask|ThreadPool_RunTask|TaskGraphRunner::RunTask|Scheduler::RunTask|SequenceManager.*)$/;
    const keep = arr.filter((e) => !skip.test(e.name)).sort((a, b) => a.at - b.at);
    if (!keep.length) continue;
    console.log(`  ${k}: ` + keep.slice(0, 40).map((e) => `${e.name} ${e.dur.toFixed(1)}@${e.at.toFixed(1)}`).join("; "));
  }
}
