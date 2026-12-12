// Aggregates several gpu-links-sum.mjs --json outputs into one table (one row per run, then per-group medians).
// Usage: node tests/perf/scroll/gpu-links-agg.mjs [--min MS] LABEL=file1.rows.json,file2.rows.json ...
//   e.g. node tests/perf/scroll/gpu-links-agg.mjs fresh=base-f1.rows.json,base-f2.rows.json warm=base-w1.rows.json
// Per run: waits and ms before loader:end, after it, after it during the scroll (y known), waits of the scroll that
// coincided with a requestAnimationFrame gap over 16.7 ms ("late"), and the longest wait. Waits under --min ms (default 0)
// are ignored. Group line: median of each column.
import fs from "node:fs";
const args = process.argv.slice(2);
let MIN = 0;
const groups = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--min") { MIN = Number(args[++i]); continue; }
  const [label, files] = args[i].split("=");
  groups.push([label, files.split(",")]);
}
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
const f = (n) => (Math.round(n * 10) / 10).toString();
console.log("run".padEnd(14), "before n/ms".padEnd(14), "after n/ms".padEnd(14), "scroll n/ms".padEnd(14), "late n/ms".padEnd(12), "longest", " >16.7 stalls50 loader:end(s) sixty->end tour(s)");
for (const [label, files] of groups) {
  const cols = [];
  for (const file of files) {
    const J = JSON.parse(fs.readFileSync(file, "utf8")); const rows = J.rows.filter((r) => r.dur >= MIN);
    const fr = J.frames || { late: 0, st50: 0 }, ld = J.loader || {};
    const sum = (xs) => xs.reduce((a, r) => a + r.dur, 0);
    const b = rows.filter((r) => r.t < 0), a = rows.filter((r) => r.t >= 0), s = a.filter((r) => r.y !== null), l = s.filter((r) => r.late);
    const c = [b.length, sum(b), a.length, sum(a), s.length, sum(s), l.length, sum(l), Math.max(0, ...s.map((r) => r.dur)), fr.late, fr.st50, (ld["loader:end"] ?? 0) / 1000, ((ld["loader:end"] ?? 0) - (ld["loader:sixty"] ?? 0)) / 1000, ((ld["prewarm:end"] ?? 0) - (ld["prewarm:start"] ?? 0)) / 1000];
    cols.push(c);
    console.log(file.split(/[\\/]/).pop().replace(".rows.json", "").padEnd(14), `${c[0]}/${f(c[1])}`.padEnd(14), `${c[2]}/${f(c[3])}`.padEnd(14), `${c[4]}/${f(c[5])}`.padEnd(14), `${c[6]}/${f(c[7])}`.padEnd(12), f(c[8]).padEnd(7), String(c[9]).padEnd(6), String(c[10]).padEnd(8), f(c[11]).padEnd(13), f(c[12]).padEnd(9), f(c[13]));
  }
  const m = (i) => med(cols.map((c) => c[i]));
  console.log(`${label} median`.padEnd(14), `${f(m(0))}/${f(m(1))}`.padEnd(14), `${f(m(2))}/${f(m(3))}`.padEnd(14), `${f(m(4))}/${f(m(5))}`.padEnd(14), `${f(m(6))}/${f(m(7))}`.padEnd(12), f(m(8)).padEnd(7), f(m(9)).padEnd(6), f(m(10)).padEnd(8), f(m(11)).padEnd(13), f(m(12)).padEnd(9), f(m(13)));
}
