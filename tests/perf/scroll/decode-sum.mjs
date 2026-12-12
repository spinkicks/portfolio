// Reads a trace from decode-trace.mjs and lists every image decode, with its image URL, scroll position, direction, thread and whether
// a frame was late because of it; also raster bursts (RasterTask) per scroll segment.
// Usage: node tests/perf/scroll/decode-sum.mjs OUT/NAME [--json 1] [--peek NAME] [--min MS (decodes shorter than this are only counted; default 2)]
//   OUT/NAME = path without the .trace.json / .json suffix. Only the part after SCROLL_START (the scroll) is listed.
// A decode is "late" when a page rAF gap over 16.7 ms starts within 40 ms after it ends or overlaps it (the page-side frame log).
import fs from "node:fs";
import readline from "node:readline";

const base = process.argv[2];
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const MIN = Number(arg("min", "2"));
const PEEK = arg("peek", "");
const meta = JSON.parse(fs.readFileSync(base + ".json", "utf8"));
const threadName = new Map(); // `${pid}:${tid}` -> name
const marks = []; // [ts, name]
const dec = []; // decode events (Decode LazyPixelRef: one per decode; Decode Image and ImageDecodeTask are the same work seen from inside and outside)
const other = [];
const paintImg = []; // paint image events
const drawRef = []; // Draw LazyPixelRef instants (the id of the image a paint just recorded)
const raster = [];
const commits = [];
const peek = [];
const rl = readline.createInterface({ input: fs.createReadStream(base + ".trace.json"), crlfDelay: Infinity });
for await (let line of rl) {
  if (line.length < 5) continue;
  if (line.charCodeAt(line.length - 1) === 44) line = line.slice(0, -1);
  if (line.charCodeAt(0) !== 123) { const k = line.indexOf('{"'); if (k < 0) continue; line = line.slice(k); if (line.endsWith("]}")) line = line.slice(0, -2); }
  // cheap prefilter
  const isMark = line.includes('"sy:') === false && (line.includes('"SCROLL_START"') || line.includes('"TURN"') || line.includes('"SCROLL_END"'));
  const isSy = line.includes('"name":"sy:');
  if (!isMark && !isSy && !line.includes('"thread_name"') && !/"name":"(Decode Image|ImageDecodeTask|Decode LazyPixelRef|Draw LazyPixelRef|Paint Image|PaintImage|RasterTask|ImageUploadTask|Commit)"/.test(line)) continue;
  let e; try { e = JSON.parse(line); } catch { continue; }
  if (e.name === "thread_name") { threadName.set(e.pid + ":" + e.tid, e.args?.name); continue; }
  if (isSy || isMark) { marks.push([e.ts, e.name]); continue; }
  if (PEEK && e.name === PEEK && peek.length < 6) peek.push(e);
  if (e.name === "Decode LazyPixelRef") dec.push(e);
  else if (e.name === "Decode Image" || e.name === "ImageDecodeTask") other.push(e);
  else if (e.name === "Paint Image" || e.name === "PaintImage") paintImg.push(e);
  else if (e.name === "Draw LazyPixelRef") drawRef.push(e);
  else if (e.name === "RasterTask") raster.push(e);
  else if (e.name === "Commit") commits.push(e);
}
if (PEEK) { console.log(JSON.stringify(peek, null, 1)); process.exit(0); }

// clock: trace ts (us) vs page performance.now (ms)
const ss = marks.find((m) => m[1] === "SCROLL_START"), turn = marks.find((m) => m[1] === "TURN"), se = marks.find((m) => m[1] === "SCROLL_END");
const off = ss[0] - meta.scrollStartPerf * 1000; // trace_ts = perf_ms*1000 + off
const sy = marks.filter((m) => m[1].startsWith("sy:")).map((m) => [m[0], Number(m[1].slice(3))]).sort((a, b) => a[0] - b[0]);
const yAt = (ts) => { let lo = 0, hi = sy.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (sy[m][0] <= ts) { r = m; lo = m + 1; } else hi = m - 1; } return r < 0 ? 0 : sy[r][1]; };
const dirAt = (ts) => (ts < turn[0] ? "down" : "up");
const inScroll = (ts) => ts >= ss[0] && ts <= se[0];
// late frames from the page rAF log
const fr = meta.frames; const gaps = [];
for (let i = 1; i < fr.length; i++) { const g = fr[i][0] - fr[i - 1][0]; if (g > 16.7 && fr[i - 1][0] * 1000 + off >= ss[0]) gaps.push({ start: fr[i - 1][0] * 1000 + off, end: fr[i][0] * 1000 + off, ms: g, y: fr[i][1] }); }
const lateFor = (s, e) => gaps.find((g) => g.start < e + 40000 && g.end > s) ?? null;
const thr = (e) => threadName.get(e.pid + ":" + e.tid) ?? `${e.pid}:${e.tid}`;

// map decode -> URL: a PaintImage event (carries the url) is followed on the same thread by a "Draw LazyPixelRef" instant carrying the id
const pixelUrl = new Map();
const draws = drawRef.sort((x, y) => x.ts - y.ts);
for (const pi of paintImg) {
  const d = pi.args?.data ?? {};
  if (!d.url || d.isCSS) continue;
  const dr = draws.find((x) => x.tid === pi.tid && x.pid === pi.pid && x.ts >= pi.ts && x.ts - pi.ts < 400);
  if (dr) pixelUrl.set(String(dr.args.LazyPixelRef), { url: d.url.replace(/^https?:\/\/[^/]+/, ""), w: Math.round(d.srcWidth), h: Math.round(d.srcHeight), shown: Math.round(d.width) + "x" + Math.round(d.height) });
}
const out = [];
for (const e of dec) {
  if (e.ph !== "X" && e.ph !== "B") continue;
  const a = e.args ?? {};
  const id = a.LazyPixelRef;
  const ms = (e.dur ?? 0) / 1000;
  const u = pixelUrl.get(String(id)); const url = u ? `${u.url} (${u.w}x${u.h}, painted ${u.shown})` : "(no PaintImage found: canvas, CSS background or a bitmap)";
  out.push({ name: e.name, ms, ts: e.ts, id, url, thread: thr(e), y: yAt(e.ts), dir: dirAt(e.ts), inScroll: inScroll(e.ts), args: a, late: lateFor(e.ts, e.ts + (e.dur ?? 0)) });
}
if (arg("all", "")) { console.log("ALL decodes (s relative to SCROLL_START):"); for (const d of out.sort((a, b) => a.ts - b.ts)) console.log(((d.ts - ss[0]) / 1e6).toFixed(1), d.ms.toFixed(1), d.thread, d.id, d.url); }
const sc = out.filter((d) => d.inScroll).sort((a, b) => a.ts - b.ts);
const sum = (arr) => Math.round(arr.reduce((s, d) => s + d.ms, 0) * 10) / 10;
console.log(`trace ${base}: decodes in scroll ${sc.length}, total ${sum(sc)} ms; down ${sc.filter((d) => d.dir === "down").length} / ${sum(sc.filter((d) => d.dir === "down"))} ms; up ${sc.filter((d) => d.dir === "up").length} / ${sum(sc.filter((d) => d.dir === "up"))} ms`);
const byName = {}; for (const d of sc) { byName[d.name] = byName[d.name] || { n: 0, ms: 0 }; byName[d.name].n++; byName[d.name].ms += d.ms; }
console.log("by event name", JSON.stringify(byName));
console.log("frames over 16.7 ms in scroll:", gaps.length, " stalls >= 50 ms:", gaps.filter((g) => g.ms >= 50).length, " worst gaps (ms@y):", gaps.sort((a, b) => b.ms - a.ms).slice(0, 8).map((g) => `${Math.round(g.ms)}@${g.y}`).join(" "));
if (!arg("quiet", "")) {
  console.log("\nname | ms | y | dir | thread | id | url | late");
  for (const d of sc.filter((d) => d.ms >= MIN)) console.log([d.name, d.ms.toFixed(1), d.y, d.dir, d.thread, d.id, d.url, d.late ? `LATE ${Math.round(d.late.ms)}ms@${d.late.y}` : ""].join(" | "));
}
// raster bursts: RasterTask events grouped by 200 ms windows with at least 6 tasks or 15 ms of work
const rs = raster.filter((r) => inScroll(r.ts)).sort((a, b) => a.ts - b.ts);
const bursts = []; let cur = null;
for (const r of rs) { if (cur && r.ts - cur.last < 100000) { cur.n++; cur.ms += (r.dur ?? 0) / 1000; cur.last = r.ts + (r.dur ?? 0); } else { cur = { first: r.ts, last: r.ts + (r.dur ?? 0), n: 1, ms: (r.dur ?? 0) / 1000, y: yAt(r.ts), dir: dirAt(r.ts) }; bursts.push(cur); } }
console.log(`\nraster tasks in scroll: ${rs.length}, ${sum(rs.map((r) => ({ ms: (r.dur ?? 0) / 1000 })))} ms; bursts (tasks within 100 ms of each other) with >= 8 ms:`);
for (const b of bursts.filter((b) => b.ms >= 8)) console.log(`  y ${b.y} ${b.dir}: ${b.n} tasks, ${Math.round(b.ms * 10) / 10} ms, span ${Math.round((b.last - b.first) / 1000)} ms`);
if (arg("json", "")) fs.writeFileSync(base + ".decodes.json", JSON.stringify({ decodes: sc, gaps, bursts }));
