// Median and range over several run.mjs --instr 1 passes: rAF frame rate and interval percentiles per zone while the
// page moves, frames over 9 / 17.2 / 33 ms, input to motion delays, worst stalls with scroll position, long-animation-frames.
// Usage: node tests/perf/scroll/instr-sum.mjs [OUT_DIR]   (edit the file lists at the top: instr-tp1.. and h-instr-tp1.. for headed)
// OUT_DIR defaults to the OS temp folder / scroll-diag/out.
import os from "node:os";
import { analyse } from "./an_instr2.mjs";
const T = (process.argv[2] ?? os.tmpdir() + "/scroll-diag/out") + "/";
const ZN = ["hero", "monolith", "featured", "gallery", "editorial", "footer"];
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a[Math.floor((a.length - 1) / 2)]; };
const rg = (a) => { a = a.filter((x) => x != null); return `${+med(a).toFixed(1)} (${+Math.min(...a).toFixed(1)}-${+Math.max(...a).toFixed(1)})`; };
for (const [label, files] of [["HEADLESS touchpad", ["instr-tp1", "instr-tp2", "instr-tp3"]], ["HEADLESS wheel", ["instr-wh1", "instr-wh2", "instr-wh3"]], ["HEADED touchpad", ["h-instr-tp1", "h-instr-tp2", "h-instr-tp3"]], ["HEADED wheel", ["h-instr-wh1", "h-instr-wh2"]]]) {
  const R = files.map((f) => analyse(T + f + ".json"));
  console.log("\n### " + label + " passes=" + R.length);
  console.log("input->handler p50/p95", rg(R.map((r) => r.mainThreadQueueDelay_timeStampToHandler.p50)), rg(R.map((r) => r.mainThreadQueueDelay_timeStampToHandler.p95)), "| first motion p50/p95", rg(R.map((r) => r.firstMotionMs.p50)), rg(R.map((r) => r.firstMotionMs.p95)), "| tail p50/p95", rg(R.map((r) => r.tailAfterInputMs.p50)), rg(R.map((r) => r.tailAfterInputMs.p95)));
  console.log("zone | moving frames | fps | p50 | p95 | p99 | max | >9ms | >17.2ms | >33ms");
  for (const z of ZN) { const g = (k) => R.map((r) => r.moving[z] && r.moving[z][k]); console.log([z, rg(g("n")), rg(g("fps")), rg(g("p50")), rg(g("p95")), rg(g("p99")), rg(g("max")), rg(g("gt9")), rg(g("gt17")), rg(g("gt33"))].join(" | ")); }
  console.log("worst stalls (ms@y) per pass:", R.map((r) => r.stalls.slice(0, 6).map((s) => s[0] + "@" + s[1]).join(" ")).join("  //  "));
  if (R[0].loafCount != null) console.log("LoAF entries (>=50ms in the pass):", R.map((r) => r.loaf.length + " of " + r.loafCount).join(", "), " worst:", R.map((r) => Math.max(0, ...r.loaf.map((l) => l.dur))).join(","));
}
