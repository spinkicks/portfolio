// Compare real-display (headed) frame logs from run.mjs --instr 1 passes, grouped by label.
// Usage: node tests/perf/scroll/real-sum.mjs OUT_DIR label=file1,file2 label2=file3 ...   (file names without .json, in OUT_DIR)
// Prints per label and zone: median rAF fps and frames over 17.2 ms while moving (median and range over the files),
// the number and total length of stalls of 50 ms or more, then every such stall (ms at scroll y, zone).
import { analyse } from "./an_instr2.mjs";
const dir = process.argv[2];
const ZN = ["hero", "monolith", "featured", "gallery", "editorial", "footer"];
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a[Math.floor((a.length - 1) / 2)]; };
const rg = (a) => { a = a.filter((x) => x != null); return `${+med(a).toFixed(1)} (${+Math.min(...a).toFixed(1)}-${+Math.max(...a).toFixed(1)})`; };
for (const spec of process.argv.slice(3)) {
  const [label, list] = spec.split("="); const R = list.split(",").map((f) => analyse(`${dir}/${f}.json`));
  console.log(`\n### ${label} (${R.length} passes)`);
  console.log("zone | fps | p99 ms | frames>17.2 | stalls>=50ms (count) | stalled ms");
  for (const z of ZN) { const g = (k) => R.map((r) => r.moving[z] && r.moving[z][k]); const st = R.map((r) => r.stalls50.filter((s) => s.zone === z)); console.log([z, rg(g("fps")), rg(g("p99")), rg(g("gt17")), rg(st.map((a) => a.length)), rg(st.map((a) => a.reduce((x, s) => x + s.ms, 0)))].join(" | ")); }
  R.forEach((r, i) => console.log(`pass ${i + 1} stalls>=50ms: ` + (r.stalls50.map((s) => `${s.ms}@${s.y}(${s.zone})`).join(" ") || "none") + `  | input->motion p50 ${r.firstMotionMs.p50.toFixed(0)} ms, tail p50 ${r.tailAfterInputMs.p50.toFixed(0)} ms`));
}
