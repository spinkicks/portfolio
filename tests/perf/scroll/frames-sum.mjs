// Frame statistics of decode-trace.mjs runs (the page-side rAF log): frames over 16.7 ms and stalls of 50 ms or more,
// on the way down and on the way up separately. Usage: node tests/perf/scroll/frames-sum.mjs OUT/NAME [OUT/NAME2 ...]
import fs from "node:fs";
for (const base of process.argv.slice(2)) {
  const m = JSON.parse(fs.readFileSync(base + ".json", "utf8"));
  const turn = m.turnPerf, s0 = m.scrollStartPerf, s1 = m.scrollEndPerf;
  const r = { down: { n: 0, over: 0, stall: 0, worst: 0 }, up: { n: 0, over: 0, stall: 0, worst: 0 } };
  const fr = m.frames;
  for (let i = 1; i < fr.length; i++) {
    const t = fr[i][0]; if (t < s0 || t > s1) continue;
    if (fr[i][1] === fr[i - 1][1] && fr[i - 1][1] <= 40) continue; // idle at the top
    const d = t < turn ? r.down : r.up; const g = t - fr[i - 1][0];
    d.n++; if (g > 16.7) d.over++; if (g >= 50) d.stall++; d.worst = Math.max(d.worst, Math.round(g));
  }
  console.log(base.split(/[\\/]/).pop(), JSON.stringify(r));
}
