// Before/after table for ?without=<layer> passes: one line per run (baseline and layer off) for the zone it affects.
// Usage: node tests/perf/scroll/attr2.mjs [OUT_DIR]   (reads base-*.sum.json and wo-*.sum.json, edit `specs` for other names)
// Make the runs with: node tests/perf/scroll/run.mjs --tag wo-projects --trace 1 --cpuprof 0 --range 3000-6600 --up 0 --query "?without=projects-sheet"
// then an_trace.mjs on each trace. Prints main ms/frame, tasks over 8 ms, forced ms, worker, GPU main and compositor busy ms/s.
import fs from "node:fs";
import os from "node:os";
const T = (process.argv[2] ?? os.tmpdir() + "/scroll-diag/out") + "/";
const specs = [
  ["base-hero", "hero", "(baseline)"], ["wo-wave", "hero", "wave"], ["wo-herofx", "hero", "hero-clouds + hero-fog"],
  ["base-mono", "monolith", "(baseline)"], ["wo-koiterr", "monolith", "koi + terrarium"],
  ["base-feat", "featured", "(baseline)"], ["wo-damper", "featured", "damper"], ["wo-projects", "featured", "projects-sheet"],
  ["base-gal", "gallery", "(baseline)"], ["wo-gmount", "gallery", "gallery-mountains"], ["wo-gsky", "gallery", "gallery-sky"], ["wo-awards", "gallery", "awards-arena"],
];
console.log("zone | off | frames | main ms/frame mean | p95 | max | >8.33 | >16.7 | main busy ms/s | style ms/frame | tasks>8ms | forced ms | worker busy ms/s (sum) | GPU main ms/s | GPU tasks>8ms (run) | Compositor ms/s | decode ms | raster ms/s");
for (const [f, z, label] of specs) {
  if (!fs.existsSync(T + f + ".sum.json")) { console.log(f, "missing"); continue; }
  const s = JSON.parse(fs.readFileSync(T + f + ".sum.json", "utf8"));
  const p = s.mainPerFrame[z]; if (!p) { console.log(f, "no frames in zone"); continue; }
  const th = (re, pr) => s.threads.filter((t) => re.test(t.thread) && pr.test(t.proc));
  const workers = th(/Worker thread/, /^Renderer$/).reduce((a, t) => a + (t.perZoneMsPerSec[z] || 0), 0);
  const gpu = th(/^CrGpuMain$/, /^GPU Process/)[0], comp = th(/^Compositor$/, /^Renderer$/)[0];
  console.log([z, label, p.frames, p.mean, p.p95, p.max, p.over8, p.over16, s.mainBusyMsPerSec[z], p.meanByCat.style, s.longTasks.perZone[z], s.forcedLayout.perZone[z].ms, workers.toFixed(0), gpu ? gpu.perZoneMsPerSec[z] : "n/a", gpu ? gpu.tasksOver8ms : "n/a", comp ? comp.perZoneMsPerSec[z] : "n/a", s.decodes.perZone[z].ms, s.raster[z].msPerSec].join(" | "));
}
