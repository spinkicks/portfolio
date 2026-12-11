// Tables from several an_trace.mjs summaries: per zone main-thread busy per frame (median and range over passes),
// cost split, forced style/layout, raster, GC and busy ms/s of workers, GPU main and compositor threads.
// Usage: node tests/perf/scroll/sumall.mjs [OUT_DIR]   (edit the `sets` object at the top to name the .sum.json files)
// OUT_DIR defaults to the OS temp folder / scroll-diag/out. Prints markdown-ish text.
import fs from "node:fs";
import os from "node:os";
const T = (process.argv[2] ?? os.tmpdir() + "/scroll-diag/out") + "/";
const ZN = ["hero", "monolith", "featured", "gallery", "editorial", "footer"];
const load = (f) => JSON.parse(fs.readFileSync(T + f + ".sum.json", "utf8"));
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2) + (a.length % 2 ? 0 : 0)] : null; };
const rng = (a) => { a = a.filter((x) => x != null); return a.length ? `${med(a)} (${Math.min(...a)}-${Math.max(...a)})` : "n/a"; };
const sets = { touchpad: ["tr-tp1", "tr-tp2", "tr-tp3"], wheel: ["tr-wh1"] };
for (const [style, files] of Object.entries(sets)) {
  const S = files.map(load);
  console.log("\n## " + style + " passes=" + files.length);
  console.log("zone | frames/pass | main busy/frame p50 | p95 | max | mean | frames>8.33 | >16.7 | busy ms/s | scripting | style | layout | paint | commit | other | long tasks>8ms");
  for (const z of ZN) {
    const g = (f) => S.map((s) => s.mainPerFrame[z] && f(s.mainPerFrame[z]));
    console.log([z, rng(g((p) => p.frames)), rng(g((p) => p.p50)), rng(g((p) => p.p95)), rng(g((p) => p.max)), rng(g((p) => p.mean)), rng(g((p) => p.over8)), rng(g((p) => p.over16)), rng(S.map((s) => s.mainBusyMsPerSec[z])),
      ...["scripting", "style", "layout", "paint", "commit", "other"].map((c) => rng(g((p) => p.meanByCat[c]))), rng(S.map((s) => s.longTasks.perZone[z]))].join(" | "));
  }
  console.log("forced style/layout from script per zone (count, ms)");
  for (const z of ZN) console.log(z, rng(S.map((s) => s.forcedLayout.perZone[z].count)), rng(S.map((s) => s.forcedLayout.perZone[z].ms)));
  console.log("raster ms/s", ZN.map((z) => z + ":" + rng(S.map((s) => s.raster[z].msPerSec))).join("  "));
  console.log("gc", ZN.map((z) => z + ":" + rng(S.map((s) => s.gc[z].ms))).join("  "));
  // threads: aggregate by (proc,thread,label)
  const lab = (t) => (t.profileSrc && t.profileSrc[0] ? t.profileSrc[0].split("/").pop() : t.thread);
  const keyed = new Map();
  S.forEach((s, i) => { for (const t of s.threads) { if (!/Worker thread|CrGpuMain|VizCompositor|^Compositor|CompositorTile|CrRendererMain/.test(t.thread)) continue; if (!/^(Renderer|GPU)/.test(t.proc) || /:\d+$/.test(t.proc) && !/GPU/.test(t.proc)) continue; const k = t.proc.replace(/:\d+/, "") + " " + t.thread + " " + (t.thread === "DedicatedWorker thread" ? lab(t) : ""); (keyed.get(k) || keyed.set(k, []).get(k))[i] = t; } });
  console.log("thread busy ms/s per zone (median of passes)");
  for (const [k, arr] of keyed) console.log(k.padEnd(60), ZN.map((z) => z + ":" + med(arr.filter(Boolean).map((t) => t.perZoneMsPerSec[z]))).join(" "), "tasks>8ms:", rng(arr.filter(Boolean).map((t) => t.tasksOver8ms)));
}
