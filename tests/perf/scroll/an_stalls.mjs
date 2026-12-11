// Attribute every frame stall of 50 ms or more in a headed run to what was busy at that moment.
// Usage: node --max-old-space-size=12000 tests/perf/scroll/an_stalls.mjs OUT/NAME.json OUT/NAME.trace.json [MIN_MS=50]
//   (NAME.json from run.mjs --instr 1 --trace 1; needs a build with source maps for file:line, see sm.mjs)
// For each rAF gap >= MIN_MS: busy ms of the renderer main thread (top app functions from the CPU profile), compositor thread,
// raster/tile workers, GPU main thread (task kinds), Viz compositor, dedicated workers (by source file), plus the compositor
// PipelineReporter frames in the window (state and the longest stage). Prints one line per stall and a ranked cause table.
import fs from "node:fs";
import readline from "node:readline";
import { orig } from "./sm.mjs";
const [runFile, traceFile, minArg] = process.argv.slice(2);
const MIN = Number(minArg || 50);
const run = JSON.parse(fs.readFileSync(runFile, "utf8"));
const sc = process.env.NOSCALE ? 1 : run.maxY ? run.maxY / 12466 : 1;
const ZR = [["hero",0,1700],["monolith",1700,3200],["featured",3200,6600],["gallery",6600,8600],["editorial",8600,11000],["footer",11000,1e9]];
const zoneOf = (y) => (ZR.find((z) => y >= z[1] && y < z[2]) || ZR[0])[0];
const meta = { proc: new Map(), thr: new Map() }; const byThread = new Map(); const pipe = new Map(); let RS = null;
const rl = readline.createInterface({ input: fs.createReadStream(traceFile, { encoding: "utf8" }), crlfDelay: Infinity });
for await (let line of rl) {
  line = line.trim(); if (line.startsWith('{"traceEvents":[')) line = line.slice(16); if (!line.startsWith("{")) continue; if (line.endsWith(",")) line = line.slice(0, -1);
  let e; try { e = JSON.parse(line); } catch { continue; }
  if (e.ph === "M") { if (e.name === "process_name") meta.proc.set(e.pid, e.args.name); else if (e.name === "thread_name") meta.thr.set(e.pid + ":" + e.tid, e.args.name); continue; }
  if (e.name === "RUN_START") RS = e.ts;
  if (e.name === "PipelineReporter" && (e.ph === "b" || e.ph === "e")) { const id = e.id2?.local ?? e.id; let p = pipe.get(id); if (!p) pipe.set(id, (p = {})); if (e.ph === "b") { p.b = e.ts; p.args = e.args; } else { p.e = e.ts; if (e.args) p.eargs = e.args; } continue; }
  if (e.name && /^(BeginImplFrameToSendBeginMainFrame|SendBeginMainFrameToCommit|Commit|EndCommitToActivation|Activation|EndActivateToSubmitCompositorFrame|SubmitCompositorFrameToPresentationCompositorFrame)$/.test(e.name) && (e.ph === "b" || e.ph === "e")) { const id = e.id2?.local ?? e.id; let p = pipe.get(id); if (!p) pipe.set(id, (p = {})); (p.st ||= []).push([e.name, e.ph, e.ts]); continue; }
  if (e.ph !== "X" && e.ph !== "B" && e.ph !== "E" && e.ph !== "P") continue;
  const k = e.pid + ":" + e.tid; (byThread.get(k) || byThread.set(k, []).get(k)).push({ ph: e.ph, name: e.name, ts: e.ts, dur: e.dur, id: e.id, args: /^(Profile|ProfileChunk|GPUTask|FunctionCall|EventDispatch|Layout|UpdateLayoutTree)$/.test(e.name) ? e.args : undefined });
}
const tn = (k) => meta.thr.get(k) || "?", pn = (k) => meta.proc.get(Number(k.split(":")[0])) || "?";
let main = null, best = -1; for (const [k, a] of byThread) if (tn(k) === "CrRendererMain") { const n = a.filter((e) => e.name === "FireAnimationFrame").length; if (n > best) { best = n; main = k; } }
const rpid = main.split(":")[0];
// top-level busy intervals per thread
function roots(arr) { const xs = []; const st = []; for (const e of arr.filter((e) => e.ph === "X" || e.ph === "B" || e.ph === "E").sort((a, b) => a.ts - b.ts)) { if (e.ph === "X") xs.push(e); else if (e.ph === "B") st.push(e); else { const b = st.pop(); if (b) { b.dur = e.ts - b.ts; xs.push(b); } } } xs.sort((a, b) => a.ts - b.ts || (b.dur || 0) - (a.dur || 0)); const out = []; let end = -1; for (const e of xs) { if (e.ts >= end) { out.push(e); end = e.ts + (e.dur || 0); } } return { out, xs }; }
const groups = {}; // class -> [{k, roots}]
const classOf = (k) => { const t = tn(k), p = pn(k); if (k === main) return "main"; if (/^Renderer/.test(p)) { if (t === "Compositor") return "compositor"; if (/CompositorTileWorker/.test(t)) return "raster"; if (t === "DedicatedWorker thread") return "worker"; if (/ThreadPoolForegroundWorker/.test(t)) return "pool"; } if (/GPU/.test(p)) { if (t === "CrGpuMain") return "gpuMain"; if (t === "VizCompositorThread") return "viz"; } if (/Browser/.test(p) && t === "CrBrowserMain") return "browserMain"; return null; };
const R = new Map(); for (const [k, a] of byThread) { const c = classOf(k); if (!c || (c !== "gpuMain" && c !== "viz" && c !== "browserMain" && !k.startsWith(rpid + ":"))) continue; R.set(k, { c, ...roots(a) }); }
// profiles
const profs = new Map(); for (const [k, arr] of byThread) for (const e of arr) if (e.name === "Profile" && e.args?.data) profs.set(k.split(":")[0] + ":" + e.id, { k, nodes: new Map(), samples: [], last: e.args.data.startTime ?? e.ts });
for (const [k, arr] of byThread) for (const e of arr) if (e.name === "ProfileChunk" && e.args?.data) { const p = profs.get(k.split(":")[0] + ":" + e.id); if (!p) continue; const cp = e.args.data.cpuProfile; if (!cp) continue; for (const n of cp.nodes || []) p.nodes.set(n.id, { cf: n.callFrame, parent: n.parent }); const td = e.args.data.timeDeltas || []; (cp.samples || []).forEach((sm, i) => { p.last += td[i] || 0; p.samples.push([p.last, sm]); }); }
const mainProf = [...profs.values()].filter((p) => p.k === main).sort((a, b) => b.samples.length - a.samples.length)[0];
const lab = new Map(); const label = (p, id) => { const n = p.nodes.get(id); if (!n || !n.cf) return null; const cf = n.cf; const ck = cf.url + "|" + cf.lineNumber + "|" + cf.columnNumber; if (lab.has(ck)) return lab.get(ck); let r; if (!cf.url) r = { l: cf.functionName || "(native)", app: false }; else { const o = orig(cf.url, cf.lineNumber, cf.columnNumber); r = o ? { l: `${o.name || cf.functionName || "(anon)"} ${o.src}:${o.line}`, app: /^app\//.test(o.src) } : { l: `${cf.functionName || "(anon)"} ${cf.url.split("/").pop().split("?")[0]}`, app: false }; } lab.set(ck, r); return r; };
const chain = (p, id) => { const o = []; while (id != null && o.length < 50) { o.push(id); id = p.nodes.get(id)?.parent; } return o; };
const busyIn = (rts, a, b) => { let s = 0; for (const e of rts) { if (e.ts >= b) break; const x = Math.min(e.ts + (e.dur || 0), b) - Math.max(e.ts, a); if (x > 0) s += x; } return s / 1000; };
// stalls
const fr = run.rec.frames; const o = run.rec.origin; const t0p = run.runStartPerf;
const stalls = []; for (let i = 1; i < fr.length; i++) { const dt = fr[i][0] - fr[i - 1][0]; if (dt >= MIN) stalls.push({ ms: Math.round(dt), y: Math.round(fr[i][1] / sc), zone: zoneOf(fr[i][1] / sc), a: RS + (fr[i - 1][0] - t0p) * 1000, b: RS + (fr[i][0] - t0p) * 1000 }); }
const causes = new Map(); const addC = (c, ms, why) => { const o2 = causes.get(c) || { ms: 0, n: 0, why: new Map() }; o2.ms += ms; o2.n++; o2.why.set(why, (o2.why.get(why) || 0) + 1); causes.set(c, o2); };
for (const st of stalls) {
  const w = (st.b - st.a) / 1000; const bz = {}; const det = {};
  for (const [k, r] of R) { const b = busyIn(r.out, st.a, st.b); bz[r.c] = Math.max(bz[r.c] || 0, b); if (b > (det[r.c]?.b || 0)) det[r.c] = { b, k, r }; }
  let hint = {};
  if (det.main && mainProf) { const agg = new Map(); for (let i = 0; i < mainProf.samples.length - 1; i++) { const [ts, nd] = mainProf.samples[i]; if (ts < st.a || ts >= st.b) continue; const dt = Math.min(mainProf.samples[i + 1][0] - ts, 5000); let l = null; for (const id of chain(mainProf, nd)) { const x = label(mainProf, id); if (x && x.app) { l = x.l; break; } } const top = label(mainProf, nd); const key = l || ("(native) " + (top?.l || "?")); agg.set(key, (agg.get(key) || 0) + dt); } hint.main = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l, v]) => `${l}=${(v / 1000).toFixed(1)}`); }
  if (det.main) { const m = new Map(); for (const e of det.main.r.xs) { if (e.ts >= st.b) break; if (e.ts + (e.dur || 0) <= st.a) continue; if ((e.dur || 0) >= 4000) m.set(e.name, Math.max(m.get(e.name) || 0, (e.dur || 0) / 1000)); } const fc = det.main.r.xs.filter((e) => e.name === "FunctionCall" && (e.dur || 0) >= 30000 && e.ts < st.b && e.ts + e.dur > st.a).map((e) => { const d = e.args?.data || {}; const o2 = orig(d.url, (d.lineNumber || 1) - 1, (d.columnNumber || 1) - 1); return (o2 ? o2.src + ":" + o2.line + " " + (o2.name || d.functionName || "") : (d.functionName || "?") + " " + String(d.url || "").split("/").pop()) + "=" + (e.dur / 1000).toFixed(0); }); hint.fc = fc.join("; ");
  hint.mainEv = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, v]) => n + "=" + v.toFixed(0)).join(", "); }
  if (det.gpuMain) { const self = new Map(); const st2 = []; const xs = det.gpuMain.r.xs.filter((e) => e.ts < st.b && e.ts + (e.dur || 0) > st.a); for (const e of xs) { e.self = e.dur || 0; while (st2.length && st2[st2.length - 1].ts + (st2[st2.length - 1].dur || 0) <= e.ts) st2.pop(); if (st2.length) st2[st2.length - 1].self -= Math.min(e.dur || 0, st2[st2.length - 1].self); st2.push(e); } for (const e of xs) self.set(e.name, (self.get(e.name) || 0) + Math.max(e.self, 0) / 1000); hint.gpu = [...self.entries()].filter(([n]) => !/^(RunTask|ThreadControllerImpl::RunTask)$/.test(n)).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, v]) => n + "=" + v.toFixed(1)); }
  // worker names
  const wk = []; for (const [k, r] of R) if (r.c === "worker") { const b = busyIn(r.out, st.a, st.b); if (b > 5) { const p = [...profs.values()].find((q) => q.k === k); let src = "?"; if (p) { const c = new Map(); for (const [, nd] of p.samples.slice(0, 4000)) { const x = label(p, nd); if (x?.app) { const f = x.l.split(" ").pop().split(":")[0].split("/").pop(); c.set(f, (c.get(f) || 0) + 1); } } src = [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "?"; } wk.push(`${src}=${b.toFixed(0)}`); } }
  // pipeline
  const frames = [...pipe.values()].filter((p) => p.b != null && p.e != null && p.e > st.a && p.b < st.b && p.e - p.b > 30000).sort((a, b) => (b.e - b.b) - (a.e - a.b)).slice(0, 2).map((p) => { const stg = []; const sts = {}; for (const [n, ph, ts] of p.st || []) { (sts[n] ||= []).push([ph, ts]); } for (const n in sts) { const bs = sts[n].filter((x) => x[0] === "b").map((x) => x[1]); const es = sts[n].filter((x) => x[0] === "e").map((x) => x[1]); if (bs.length && es.length) stg.push([n, (Math.max(...es) - Math.min(...bs)) / 1000]); } stg.sort((a, b) => b[1] - a[1]); return `${((p.e - p.b) / 1000).toFixed(0)}ms state=${p.args?.chrome_frame_reporter?.state || p.eargs?.chrome_frame_reporter?.state || "?"} longest stage ${stg[0] ? stg[0][0] + "=" + stg[0][1].toFixed(0) : "?"}`; });
  const fmt = (x) => (x == null ? "0" : x.toFixed(0));
  let cause, why;
  const cand = [["main", bz.main || 0], ["gpuMain", bz.gpuMain || 0], ["raster", bz.raster || 0], ["compositor", bz.compositor || 0], ["viz", bz.viz || 0], ["worker", bz.worker || 0]].sort((a, b) => b[1] - a[1]);
  if (cand[0][1] >= 0.4 * w) { cause = cand[0][0]; why = cause === "main" ? (hint.main?.[0] || "?").replace(/=.*/, "") : cause === "gpuMain" ? (hint.gpu?.[0] || "?").replace(/=.*/, "") : cause === "worker" ? wk[0]?.replace(/=.*/, "") || "?" : cause; }
  else { cause = "nothing busy >=40% of the window"; why = frames[0] ? frames[0].replace(/^\d+ms /, "") : "no pipeline frame"; }
  addC(cause, st.ms, why);
  st.line = `${st.ms}ms @y${st.y} ${st.zone}: main ${fmt(bz.main)} gpuMain ${fmt(bz.gpuMain)} viz ${fmt(bz.viz)} compositor ${fmt(bz.compositor)} raster ${fmt(bz.raster)} worker(max) ${fmt(bz.worker)} ms of ${w.toFixed(0)} -> ${cause} (${why}) | main: ${(hint.main || []).join("; ")} | mainEvents: ${hint.mainEv || ""} | fn: ${hint.fc || ""} | gpu: ${(hint.gpu || []).join("; ")} | workers: ${wk.join(", ")} | pipeline: ${frames.join(" / ")}`;
  console.log(st.line);
}
console.log("\nRANKED CAUSES (total stalled ms of frames >= " + MIN + " ms)");
for (const [c, v] of [...causes.entries()].sort((a, b) => b[1].ms - a[1].ms)) console.log(`${c}: ${v.ms} ms in ${v.n} stalls; ${[...v.why.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w2, n]) => w2 + " x" + n).join("; ")}`);
console.log("stalls:", stalls.length, "total ms", stalls.reduce((a, s) => a + s.ms, 0));
