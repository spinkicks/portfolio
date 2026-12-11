// Summarise links.mjs output: every linkProgram and large allocation, split into "before loader:end" and "after".
// Usage: REPO=<repo root with the .next of the build> node tests/perf/scroll/links-sum.mjs OUT/NAME.json [more.json ...]
// Columns: seconds relative to loader:end, scroll y at that time, thread (worker chunk), program id, shader name / first main() line,
// first app frame (mapped through the source map) or first mapped frame.
import fs from "node:fs";
import { orig } from "./sm.mjs";
const frame = (line) => { const m = line.match(/\(?((?:https?:)[^\s()]*?):(\d+):(\d+)\)?$/); if (!m) return null; const o = orig(m[1], Number(m[2]) - 1, Number(m[3]) - 1); return o ? `${o.name || ""} ${o.src}:${o.line}`.trim() : null; };
for (const f of process.argv.slice(2)) {
  const d = JSON.parse(fs.readFileSync(f, "utf8")); const end = d.loaderEnd.end; const start = d.loaderEnd.start;
  const yAt = (t) => { let best = null; for (const [ts, y] of d.ys) { if (ts <= t) best = y; else break; } return best ?? 0; };
  console.log(`\n=== ${d.tag} (loader:start at ${start ? ((start - d.t0) / 1000).toFixed(2) : "?"} s, loader:end at ${end ? ((end - d.t0) / 1000).toFixed(2) : "?"} s after navigation)`);
  const seen = new Set(); const ev = d.events.filter((e) => { const k = e.t + "|" + e.k + "|" + (e.id || e.what); if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.t - b.t);
  for (const part of ["before", "after"]) {
    const list = ev.filter((e) => (e.t < end) === (part === "before"));
    console.log(`-- ${part} loader:end: ${list.filter((e) => e.k === "link").length} links, ${list.filter((e) => e.k === "alloc").length} large allocations`);
    for (const e of list) {
      const st = (e.stack || []).map(frame); const apps = st.filter((x) => x && /app\//.test(x)); const first = (apps[0] || st.find(Boolean) || (e.stack || [])[0] || "?") + (apps.length > 1 ? "  <= " + apps[apps.length - 1] : "");
      const th = e.th === "main" ? "main" : "worker " + (e.worker || "?").split("/").pop();
      if (e.k === "link") console.log(`${((e.t - end) / 1000).toFixed(2)}s y${Math.round(yAt(e.t))} ${th} link ${e.id} ${e.fs.name || ""} | fs: ${e.fs.mh.slice(0, 60)} | ${first}`);
      else console.log(`${((e.t - end) / 1000).toFixed(2)}s y${Math.round(yAt(e.t))} ${th} alloc ${e.what} ${e.w}x${e.h} | ${first}`);
    }
  }
}
