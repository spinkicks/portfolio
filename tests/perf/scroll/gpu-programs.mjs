// Lists the distinct shader programs (by fragment-shader source) that the GPU process linked after the loader's end, across
// several runs, and which of them disappear when something is switched off.
// Usage: node tests/perf/scroll/gpu-programs.mjs --base f1.rows.json,f2.rows.json,f3.rows.json
//          [--cmp NAME=file.rows.json ...] [--all 1] [--len 150]
// Input: the files written by `gpu-links-sum.mjs TRACE.json --json OUT.rows.json` (FRESH-profile runs only: a warm run loads
// programs from the GPU disk cache and the shader sources are not in the trace).
// Output, one row per program (context + hash of the fragment source): in how many base runs it was linked after the loader
// end, the scroll position of its first link (median over the base runs), the mean wait in ms, a short feature list (uniform
// names), and for every --cmp run whether the program was linked there (+) or not (-). A program absent from a comparison
// run that is switched off by a layer or a style is a program that the switched-off thing triggers.
import fs from "node:fs";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const base = opt("base", "").split(",").filter(Boolean);
const cmps = []; for (let i = 0; i < args.length; i++) if (args[i] === "--cmp") { const [n, f] = args[i + 1].split("="); cmps.push([n, f]); }
const LEN = Number(opt("len", "170"));
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).slice(0, 6); };
const load = (file) => JSON.parse(fs.readFileSync(file, "utf8")).rows;
const keyOf = (r) => r.ctx + "/" + hash(r.frag || "?" + r.own);
const feat = (frag) => { const u = [...new Set((frag.match(/\b(?:uniform|in|noperspective in)\s+\w+\s+\w+\s+(\w+)/g) || []).map((m) => m.split(/\s+/).pop()))]; return u.join(" "); };
const progs = new Map();
base.forEach((f, i) => {
  for (const r of load(f)) {
    if (r.t < 0 || !r.frag) continue;
    const k = keyOf(r); let p = progs.get(k);
    if (!p) progs.set(k, (p = { k, ctx: r.ctx, own: r.own, frag: r.frag, runs: new Set(), ys: [], dur: [], ts: [] }));
    p.runs.add(i); p.ys.push(r.y); p.dur.push(r.dur); p.ts.push(r.t);
  }
});
const cmpSets = cmps.map(([n, f]) => [n, new Set(load(f).filter((r) => r.t >= 0 && r.frag).map(keyOf))]);
const med = (xs) => { const a = xs.filter((x) => x !== null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
const rows = [...progs.values()].sort((a, b) => (med(a.ts) ?? 0) - (med(b.ts) ?? 0));
console.log("ctx".padEnd(21), "own".padEnd(5), "id".padEnd(7), "runs", "y(first)".padStart(8), "ms".padStart(5), " " + cmps.map(([n]) => n).join(" "), " features");
for (const p of rows) {
  if (!opt("all", "") && p.own === "page") continue;
  const y = med(p.ys);
  console.log(p.ctx.padEnd(21), p.own.padEnd(5), hash(p.frag).padEnd(7), `${p.runs.size}/${base.length}`.padEnd(4), String(y ?? "-").padStart(8), (p.dur.reduce((a, b) => a + b, 0) / p.dur.length).toFixed(1).padStart(5), " " + cmpSets.map(([n, s]) => (s.has(p.k) ? "+" : "-").padEnd(n.length)).join(" "), " ", feat(p.frag).slice(0, LEN));
}
