// Table of the layer-removal passes: for each tag, fps of moving frames, frames over 17.2 ms and stalls of 50 ms or more in one zone.
// Usage: NOSCALE=1 node tests/perf/scroll/layers-sum.mjs OUT_DIR ZONE tag1 tag2 ...   (tags = run.mjs --tag names; zone: hero|featured|gallery ...)
// Absolute scroll ranges (no normalisation) so that ?without= switches that shorten the page stay comparable.
import { analyse } from "./an_instr2.mjs";
const [dir, zone, ...tags] = process.argv.slice(2);
console.log(`zone ${zone}\ntag | moving frames | fps | p99 ms | frames>12 | frames>17.2 | stalls>=50 (n, ms) | worst stall ms`);
for (const t of tags) {
  let r; try { r = analyse(`${dir}/${t}.json`); } catch { console.log(t, "| missing"); continue; }
  const m = r.moving[zone]; const pz = r.perZone[zone] || {}; const st = (r.stalls50 || []).filter((s) => s.zone === zone);
  console.log([t, m ? m.n : 0, m ? m.fps : "-", m ? m.p99 : "-", pz.mov_gt12 ?? "-", m ? m.gt17 : "-", `${st.length}, ${st.reduce((a, s) => a + s.ms, 0)}`, st.length ? Math.max(...st.map((s) => s.ms)) : 0].join(" | "));
}
