// Trace analysis of a run.mjs --trace 1 result (needs a local source-map build for file:line names, see sm.mjs).
// Usage: node --max-old-space-size=12000 tests/perf/scroll/an_trace.mjs OUT/NAME.trace.json OUT/NAME.sum.json
// Writes a JSON summary per zone: main-thread busy per frame (p50/p95/max, split scripting/style/layout/paint/commit),
// tasks over 8 ms with the top functions inside, forced style/layout from script with source locations, event and rAF
// handler costs, CPU-profile top functions, React scheduler tasks, busy ms per second of every thread (workers labelled
// by the source file they run), raster tasks, image decodes, GC. Zone time comes from sy:<scrollY> user-timing marks.
import fs from "node:fs";
import readline from "node:readline";
import { fmt, orig } from "./sm.mjs";

const file = process.argv[2];
const outFile = process.argv[3];
const ZR = process.env.ZONES ? JSON.parse(process.env.ZONES) : [["hero",0,1700],["monolith",1700,3200],["featured",3200,6600],["gallery",6600,8600],["editorial",8600,11000],["footer",11000,1e9]]; // ZONES=[["hero",0,1830],...] overrides (phone viewport: tests/perf/phone)
const ZN = ZR.map((z) => z[0]);
const zoneOf = (y) => (ZR.find((z) => y >= z[1] && y < z[2]) || ZR[0])[0];
const KEEPARGS = new Set(["Paint","Layout","UpdateLayoutTree","RecalculateStyles","Decode Image","ImageDecodeTask","Decode LazyPixelRef","ProfileChunk","Profile","BeginMainThreadFrame","FunctionCall","EventDispatch","TimerFire","EvaluateScript","v8.compile","RasterTask","DrawLazyPixelRef","UpdateLayer","ThreadControllerImpl::RunTask","GPUTask","Display::DrawAndSwap","ResourceFinish","ResourceSendRequest","MinorGC","MajorGC","V8.GC_SCAVENGER","V8.GC_MARK_COMPACTOR"]);

const meta = { proc: new Map(), thr: new Map() };
const byThread = new Map(); // key pid:tid -> events
const marks = [];
let nEv = 0, bad = 0;
const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
for await (let line of rl) {
  line = line.trim();
  if (line.startsWith('{"traceEvents":[')) line = line.slice(16);
  if (!line.startsWith("{")) continue;
  if (line.endsWith(",")) line = line.slice(0, -1);
  let e; try { e = JSON.parse(line); } catch { bad++; continue; }
  if (!e.ph) continue;
  nEv++;
  if (e.ph === "M") { if (e.name === "process_name") meta.proc.set(e.pid, e.args.name); else if (e.name === "thread_name") meta.thr.set(e.pid + ":" + e.tid, e.args.name); continue; }
  const k = e.pid + ":" + e.tid;
  let arr = byThread.get(k); if (!arr) byThread.set(k, (arr = []));
  const keep = KEEPARGS.has(e.name);
  const ev = { ph: e.ph, name: e.name, cat: e.cat, ts: e.ts, dur: e.dur, id: e.id, args: keep ? e.args : undefined };
  arr.push(ev);
  if (e.name && (e.name.startsWith("sy:") || e.name === "RUN_START" || e.name === "RUN_END" || e.name === "DOWN_DONE")) marks.push({ name: e.name, ts: e.ts, k });
}
console.error("events", nEv, "bad", bad, "threads", byThread.size);

// ---- thread inventory
const thrName = (k) => meta.thr.get(k) || "?";
const procOf = (k) => meta.proc.get(Number(k.split(":")[0])) || "?";
let rendererMain = null, best = -1;
for (const [k, arr] of byThread) if (thrName(k) === "CrRendererMain") { const n = arr.filter((e) => e.name === "FunctionCall" || e.name === "FireAnimationFrame").length; if (n > best) { best = n; rendererMain = k; } }
const rpid = rendererMain.split(":")[0];
const wm = marks.filter((m) => m.name.startsWith("sy:")).sort((a, b) => a.ts - b.ts);
const RS = marks.find((m) => m.name === "RUN_START").ts, RE = marks.find((m) => m.name === "RUN_END").ts;
const dd = marks.find((m) => m.name === "DOWN_DONE");
const wmw = wm.filter((m) => m.ts >= RS && m.ts <= RE);
const SC = Number(process.argv[4] || 1); // y normalisation for viewports other than 1440x844 (maxScroll/12466)
const yAt = (ts) => { let lo = 0, hi = wmw.length - 1, r = 0; if (!wmw.length) return 0; if (ts < wmw[0].ts) return Number(wmw[0].name.slice(3)) / SC; while (lo <= hi) { const m = (lo + hi) >> 1; if (wmw[m].ts <= ts) { r = m; lo = m + 1; } else hi = m - 1; } return Number(wmw[r].name.slice(3)) / SC; };
const zAt = (ts) => zoneOf(yAt(ts));
// time in zone
const zoneTime = Object.fromEntries(ZN.map((z) => [z, 0]));
{ let prev = RS, pz = wmw.length ? zoneOf(Number(wmw[0].name.slice(3)) / SC) : "hero";
  for (const m of wmw) { zoneTime[pz] += (m.ts - prev) / 1e6; prev = m.ts; pz = zoneOf(Number(m.name.slice(3)) / SC); }
  zoneTime[pz] += (RE - prev) / 1e6; }
const out = { file: file.split(/[\\/]/).pop(), events: nEv, runSeconds: (RE - RS) / 1e6, zoneSeconds: zoneTime, rendererPid: rpid };

// ---- build trees per thread
function buildTree(arr) {
  // convert B/E to X
  const xs = []; const stacks = [];
  const sorted = arr.filter((e) => e.ph === "X" || e.ph === "B" || e.ph === "E").sort((a, b) => a.ts - b.ts || (b.dur || 0) - (a.dur || 0));
  for (const e of sorted) {
    if (e.ph === "X") xs.push(e);
    else if (e.ph === "B") stacks.push(e);
    else { const b = stacks.pop(); if (b) { b.dur = e.ts - b.ts; if (e.args && !b.args) b.args = e.args; xs.push(b); } }
  }
  xs.sort((a, b) => a.ts - b.ts || (b.dur || 0) - (a.dur || 0));
  const roots = []; const st = [];
  for (const e of xs) {
    e.end = e.ts + (e.dur || 0); e.children = []; e.self = e.dur || 0;
    while (st.length && st[st.length - 1].end <= e.ts) st.pop();
    // handle event extending beyond parent (clamp)
    const p = st[st.length - 1];
    if (p) { e.parent = p; e.depth = p.depth + 1; p.children.push(e); p.self -= (e.dur || 0); } else { e.depth = 0; roots.push(e); }
    st.push(e);
  }
  return { xs, roots };
}
const inWin = (e) => e.ts >= RS && e.ts <= RE;
const SCRIPT = new Set(["FunctionCall","EvaluateScript","EventDispatch","FireAnimationFrame","TimerFire","v8.callFunction","RunMicrotasks","v8.run","FireIdleCallback","V8.Execute","MessageEvent"]);
const CATMAP = (n) => {
  if (SCRIPT.has(n) || /^(v8\.|V8\.|MinorGC|MajorGC|EvaluateScript|FunctionCall|FireAnimationFrame|TimerFire|EventDispatch|RunMicrotasks|ResourceFetcher|HandlePostMessage|WebSocket|XHR)/.test(n)) return "scripting";
  if (n === "UpdateLayoutTree" || n === "RecalculateStyles") return "style";
  if (n === "Layout" || n === "IntersectionObserverController::computeIntersections" || n === "ResizeObserverController::deliverObservations" || n === "HitTest") return "layout";
  if (/^(PrePaint|Paint|Layerize|UpdateLayer|Decode|ImageDecode|CompositeLayers$|RasterTask)/.test(n) || n === "PaintImage") return "paint";
  if (/^(Commit|UpdateLayerTree|ProxyMain|ThreadProxy|LayerTreeHost|ApplyViewportChanges|Update Layer Tree|BeginMainThreadFrame|MainFrame)/.test(n)) return "commit";
  return "other";
};
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

// ---- CPU profiles
function loadProfiles() {
  const profs = new Map();
  for (const [k, arr] of byThread) for (const e of arr) if (e.name === 'Profile' && e.args?.data) profs.set(k.split(':')[0] + ':' + e.id, { k, start: e.args.data.startTime ?? e.ts, nodes: new Map(), samples: [], last: e.args.data.startTime ?? e.ts });
  for (const [k, arr] of byThread) for (const e of arr) if (e.name === 'ProfileChunk' && e.args?.data) {
    const p = profs.get(k.split(':')[0] + ':' + e.id); if (!p) continue;
    const cp = e.args.data.cpuProfile; if (!cp) continue;
    for (const n of cp.nodes || []) { p.nodes.set(n.id, { id: n.id, cf: n.callFrame, parent: n.parent }); if (n.children) for (const c of n.children) { const cn = p.nodes.get(c); if (cn) cn.parent = n.id; else p.nodes.set(c, { id: c, parent: n.id, cf: null }); } }
    const td = e.args.data.timeDeltas || [];
    (cp.samples || []).forEach((sm, i) => { p.last += td[i] || 0; p.samples.push({ ts: p.last, node: sm }); });
  }
  const res = new Map(); for (const [id, p] of profs) if (p.samples.length) res.set(id, p);
  return res;
}
const profiles = loadProfiles();
const origCache = new Map();
function nodeLabel(p, nodeId) {
  const key = p.k + ":" + nodeId; // not unique across profile ids but ok per thread
  const n = p.nodes.get(nodeId); if (!n || !n.cf) return { label: "(unknown)", src: null };
  const cf = n.cf; const ck = cf.url + "|" + cf.lineNumber + "|" + cf.columnNumber + "|" + cf.functionName;
  let r = origCache.get(ck); if (r) return r;
  if (!cf.url) r = { label: cf.functionName || "(native)", src: null };
  else { const o = orig(cf.url, cf.lineNumber, cf.columnNumber); r = o ? { label: `${o.name || cf.functionName || "(anon)"} ${o.src}:${o.line}`, src: o.src } : { label: `${cf.functionName || "(anon)"} ${cf.url.split("/").pop().split("?")[0]}:${cf.lineNumber}:${cf.columnNumber}`, src: cf.url.split("/").pop() }; }
  origCache.set(ck, r); return r;
}
function parentChain(p, nodeId, max = 60) { const out = []; let id = nodeId; while (id != null && out.length < max) { out.push(id); const n = p.nodes.get(id); id = n && n.parent; } return out; }

// pick main profile & worker profiles
const mainProf = [...profiles.values()].filter((p) => p.k === rendererMain).sort((a, b) => b.samples.length - a.samples.length)[0];
function profileSelf(p, t0, t1, filterFn) {
  const agg = new Map(); let total = 0;
  for (let i = 0; i < p.samples.length - 1; i++) {
    const s = p.samples[i]; if (s.ts < t0 || s.ts >= t1) continue;
    const dt = Math.min(p.samples[i + 1].ts - s.ts, 5000); // cap 5ms
    if (filterFn && !filterFn(s)) continue;
    const l = nodeLabel(p, s.node).label; agg.set(l, (agg.get(l) || 0) + dt); total += dt;
  }
  return { total, agg };
}
function profileApp(p, t0, t1) {
  const agg = new Map(); const memo = new Map();
  for (let i = 0; i < p.samples.length - 1; i++) { const sm = p.samples[i]; if (sm.ts < t0 || sm.ts >= t1) continue; const dt = Math.min(p.samples[i + 1].ts - sm.ts, 5000);
    let l = memo.get(sm.node); if (l === undefined) { l = null; for (const id of parentChain(p, sm.node)) { const lb = nodeLabel(p, id); if (lb.src && /^app\//.test(lb.src)) { l = lb.label; break; } } memo.set(sm.node, l); }
    const k = l || "(no app frame)"; agg.set(k, (agg.get(k) || 0) + dt); }
  return agg; }
const topN = (agg, n) => [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([l, v]) => [l, r2(v / 1000)]);

// ---- main thread
const mainEvents = byThread.get(rendererMain);
const { xs: mainX, roots: mainRoots } = buildTree(mainEvents);
const tasks = mainRoots.filter(inWin);
const frames = mainEvents.filter((e) => e.name === "BeginMainThreadFrame" && e.ts >= RS && e.ts <= RE).map((e) => e.ts).sort((a, b) => a - b);
out.mainFrames = frames.length;
const frameIdx = (ts) => { let lo = 0, hi = frames.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (frames[m] <= ts) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
const fb = frames.map(() => ({ busy: 0, cat: { scripting: 0, style: 0, layout: 0, paint: 0, commit: 0, other: 0 } }));
const catWalk = (n, acc) => { const c = CATMAP(n.name); acc[c] += Math.max(0, n.self); for (const ch of n.children) catWalk(ch, acc); };
const fzone = (i) => zAt(frames[i]);
for (const t of tasks) { const i = frameIdx(t.ts); if (i < 0) continue; fb[i].busy += t.dur / 1000; const acc = { scripting: 0, style: 0, layout: 0, paint: 0, commit: 0, other: 0 }; for (const ch of t.children) catWalk(ch, acc); acc.other += Math.max(0, t.self); for (const c in acc) fb[i].cat[c] += acc[c] / 1000; }
out.mainPerFrame = {};
for (const z of ZN) {
  const idx = fb.map((_, i) => i).filter((i) => fzone(i) === z);
  if (!idx.length) { out.mainPerFrame[z] = null; continue; }
  const busy = idx.map((i) => fb[i].busy);
  const cat = {}; for (const c of Object.keys(fb[0].cat)) cat[c] = r2(idx.reduce((s, i) => s + fb[i].cat[c], 0) / idx.length);
  out.mainPerFrame[z] = { frames: idx.length, p50: r2(q(busy, .5)), p95: r2(q(busy, .95)), max: r2(Math.max(...busy)), mean: r2(busy.reduce((a, b) => a + b, 0) / busy.length), meanByCat: cat, over4: busy.filter((b) => b > 4.16).length, over8: busy.filter((b) => b > 8.33).length, over16: busy.filter((b) => b > 16.7).length };
}
// main-thread busy fraction per zone (all tasks)
out.mainBusyMsPerSec = {};
{ const acc = Object.fromEntries(ZN.map((z) => [z, 0])); for (const t of tasks) acc[zAt(t.ts)] += t.dur / 1000; for (const z of ZN) out.mainBusyMsPerSec[z] = zoneTime[z] ? r2(acc[z] / zoneTime[z]) : null; }

// long tasks
const lt = tasks.filter((t) => t.dur > 8000).sort((a, b) => b.dur - a.dur);
out.longTasks = { count: lt.length, perZone: Object.fromEntries(ZN.map((z) => [z, lt.filter((t) => zAt(t.ts) === z).length])), top: [] };
for (const t of lt.slice(0, 25)) {
  const kids = []; const walk = (n, d) => { if (d > 3) return; for (const c of n.children) { kids.push(c); walk(c, d + 1); } }; walk(t, 0);
  const sum = new Map(); for (const k of kids) sum.set(k.name, (sum.get(k.name) || 0) + Math.max(0, k.self)); 
  const names = [...sum.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, v]) => `${n}=${r2(v / 1000)}`);
  const fn = mainProf ? topN(profileSelf(mainProf, t.ts, t.end).agg, 3).map(([l, v]) => `${l}=${v}`) : [];
  const appFns = mainProf ? topN(profileApp(mainProf, t.ts, t.end), 3).map(([l, v]) => `${l}=${v}`) : [];
  out.longTasks.top.push({ appFns, atSec: r2((t.ts - RS) / 1e6), y: yAt(t.ts), zone: zAt(t.ts), ms: r2(t.dur / 1000), inside: names, topFns: fn });
}
// forced layout
const forced = [];
for (const n of mainX) {
  if (!inWin(n)) continue;
  if (n.name !== "Layout" && n.name !== "UpdateLayoutTree" && n.name !== "RecalculateStyles") continue;
  let p = n.parent, inScript = null; while (p) { if (SCRIPT.has(p.name)) { inScript = p.name; break; } p = p.parent; }
  if (!inScript) continue;
  let loc = null; const st = n.args?.beginData?.stackTrace || n.args?.stackTrace || n.args?.data?.stackTrace;
  if (st && st.length) { const f = st[0]; loc = fmt(f.url || "", (f.lineNumber ?? 1) - 1, (f.columnNumber ?? 1) - 1, f.functionName); }
  else if (mainProf) { // sample covering n.ts: choose sample at or just before n.ts, climb to first frame with url from site
    let lo = 0, hi = mainProf.samples.length - 1, r = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (mainProf.samples[m].ts <= n.ts + 50) { r = m; lo = m + 1; } else hi = m - 1; }
    for (const id of parentChain(mainProf, mainProf.samples[r].node)) { const nn = mainProf.nodes.get(id); if (nn?.cf?.url && /_next/.test(nn.cf.url)) { loc = "~" + nodeLabel(mainProf, id).label; break; } }
  }
  forced.push({ kind: n.name, dur: n.dur / 1000, zone: zAt(n.ts), inScript, loc: loc || "(unknown)" });
}
out.forcedLayout = { total: forced.length, ms: r2(forced.reduce((s, f) => s + f.dur, 0)), perZone: {}, top: [] };
for (const z of ZN) { const f = forced.filter((x) => x.zone === z); out.forcedLayout.perZone[z] = { count: f.length, ms: r2(f.reduce((s, x) => s + x.dur, 0)), perSec: zoneTime[z] ? r2(f.length / zoneTime[z]) : null }; }
{ const g = new Map(); for (const f of forced) { const k = f.kind + " <- " + f.loc; const o = g.get(k) || { n: 0, ms: 0, zones: {} }; o.n++; o.ms += f.dur; o.zones[f.zone] = (o.zones[f.zone] || 0) + 1; g.set(k, o); }
  out.forcedLayout.top = [...g.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 15).map(([k, v]) => ({ at: k, n: v.n, ms: r2(v.ms), zones: v.zones })); }

// event dispatch per type, rAF per zone
{ const ev = {}; for (const n of mainX) { if (!inWin(n)) continue; if (n.name === "EventDispatch") { const t = n.args?.data?.type || "?"; const z = zAt(n.ts); const k = t + "@" + z; const o = (ev[k] ||= { n: 0, ms: 0 }); o.n++; o.ms += n.dur / 1000; } else if (n.name === "FireAnimationFrame") { const z = zAt(n.ts); const o = (ev["raf@" + z] ||= { n: 0, ms: 0 }); o.n++; o.ms += n.dur / 1000; } else if (n.name === "TimerFire") { const z = zAt(n.ts); const o = (ev["timer@" + z] ||= { n: 0, ms: 0 }); o.n++; o.ms += n.dur / 1000; } }
  for (const k in ev) { ev[k].ms = r2(ev[k].ms); ev[k].avg = r2(ev[k].ms / ev[k].n); } out.events = ev; }
// style/layout/paint standalone totals per zone (self)
{ const cats = {}; for (const n of mainX) { if (!inWin(n)) continue; const c = CATMAP(n.name); if (c === "other") continue; const z = zAt(n.ts); (cats[z] ||= {}); cats[z][c] = (cats[z][c] || 0) + Math.max(0, n.self) / 1000; }
  for (const z in cats) for (const c in cats[z]) cats[z][c] = r2(cats[z][c] / (zoneTime[z] || 1)); out.mainCatMsPerSec = cats; }

// self time by trace event name on the main thread, ms per zone (what the native part of a frame is made of)
{ const agg = Object.fromEntries(ZN.map((z) => [z, new Map()])); for (const n of mainX) { if (!inWin(n) || !(n.self > 0)) continue; const m = agg[zAt(n.ts)]; m.set(n.name, (m.get(n.name) || 0) + n.self); } out.eventSelf = Object.fromEntries(ZN.map((z) => [z, topN(agg[z], 14)])); }

// CPU profile top functions per zone (main)
out.topFns = {};
if (mainProf) {
  const win = [RS, RE];
  const all = profileSelf(mainProf, ...win, null); out.mainProfileTotalMs = r2(all.total / 1000);
  for (const z of ZN) { const r = profileSelf(mainProf, ...win, (s) => zAt(s.ts) === z); out.topFns[z] = { totalMs: r2(r.total / 1000), top: topN(r.agg, 12) }; }
  // nearest app frame (inclusive of callees) per zone, ms: where the main thread time goes by app function
  out.topApp = {}; for (const z of ZN) { const agg = new Map(); const memo = new Map(); for (let i = 0; i < mainProf.samples.length - 1; i++) { const sm = mainProf.samples[i]; if (sm.ts < RS || sm.ts >= RE || zAt(sm.ts) !== z) continue; const dt = Math.min(mainProf.samples[i + 1].ts - sm.ts, 5000); let l = memo.get(sm.node); if (l === undefined) { l = null; let idle = false; for (const id of parentChain(mainProf, sm.node)) { const lb = nodeLabel(mainProf, id); if (lb.label.startsWith('(idle)')) { idle = true; break; } if (lb.src && /^app\//.test(lb.src)) { l = lb.label; break; } } l = idle ? '(idle)' : l; memo.set(sm.node, l); } const k = l || '(no app frame)'; agg.set(k, (agg.get(k) || 0) + dt); } out.topApp[z] = topN(agg, 14); }
  // idle/program split
  out.mainProfileOverall = topN(all.agg, 25);
  // React frames per zone
  const reactNames = /^(performWorkUntilDeadline|performWorkOnRoot|commitRoot|flushPassiveEffects|renderRootSync|renderRootConcurrent|flushSyncWorkAcrossRoots|processRootScheduleInMicrotask|flushSpawnedWork|commitMutationEffects|commitPassiveMountEffects|dispatchSetState|dispatchReducerAction|commitRootImpl)/;
  const cacheNode = new Map(); const hasReact = (s) => { const key = s.node; if (cacheNode.has(key)) return cacheNode.get(key); let r = null; for (const id of parentChain(mainProf, s.node)) { const nn = mainProf.nodes.get(id); if (nn?.cf?.url && /scheduler|react-dom/.test(nn.cf.url)) { /* chunk url, check mapped src */ } const lb = nodeLabel(mainProf, id); if (lb.src && /compiled\/scheduler\//.test(lb.src)) { r = lb.label; break; } } cacheNode.set(key, r); return r; };
  out.react = {};
  for (const z of ZN) { const r = profileSelf(mainProf, ...win, (s) => zAt(s.ts) === z && hasReact(s)); out.react[z] = { selfMs: r2(r.total / 1000), msPerSec: zoneTime[z] ? r2(r.total / 1000 / zoneTime[z]) : null, top: topN(r.agg, 5) }; }
  // react tasks: top-level tasks containing react frames
  const rt = {}; let k = 0;
  for (const t of tasks) { // find samples within
    let found = false, i0 = 0; // binary search first sample >= t.ts
    let lo = 0, hi = mainProf.samples.length - 1, r = mainProf.samples.length; while (lo <= hi) { const m = (lo + hi) >> 1; if (mainProf.samples[m].ts >= t.ts) { r = m; hi = m - 1; } else lo = m + 1; }
    for (let i = r; i < mainProf.samples.length && mainProf.samples[i].ts < t.end; i++) if (hasReact(mainProf.samples[i])) { found = true; break; }
    if (found) { const z = zAt(t.ts); (rt[z] ||= { tasks: 0, ms: 0, max: 0 }); rt[z].tasks++; rt[z].ms += t.dur / 1000; rt[z].max = Math.max(rt[z].max, t.dur / 1000); }
  }
  for (const z of ZN) { const o = rt[z] || { tasks: 0, ms: 0, max: 0 }; out.react[z].tasksWithReact = o.tasks; out.react[z].taskMs = r2(o.ms); out.react[z].taskMax = r2(o.max); out.react[z].tasksPerSec = zoneTime[z] ? r2(o.tasks / zoneTime[z]) : null; }
}

// ---- other threads: busy per zone
const thrInfo = [];
for (const [k, arr] of byThread) {
  const pid = k.split(":")[0]; const tn = thrName(k); const pn = procOf(k);
  if (!/Renderer|GPU|Browser/.test(pn)) continue;
  const useful = arr.some((e) => (e.ph === "X" || e.ph === "B") && e.ts >= RS && e.ts <= RE);
  if (!useful) continue;
  const { roots } = buildTree(arr);
  const busyZ = Object.fromEntries(ZN.map((z) => [z, 0])); let tot = 0;
  for (const t of roots) { if (!inWin(t)) continue; if (t.name === "ThreadControllerImpl::RunTask" || t.name === "RunTask" || true) { busyZ[zAt(t.ts)] += (t.dur || 0) / 1000; tot += (t.dur || 0) / 1000; } }
  if (tot < 5) continue;
  const row = { proc: pn + (pid === rpid ? "" : ":" + pid), thread: tn, tid: k, totalBusyMs: r2(tot), busyFracOfRun: r2(tot / ((RE - RS) / 1000)), perZoneMsPerSec: Object.fromEntries(ZN.map((z) => [z, zoneTime[z] ? r2(busyZ[z] / zoneTime[z]) : null])) };
  // long tasks
  const longs = roots.filter((t) => inWin(t) && (t.dur || 0) > 8000).sort((a, b) => b.dur - a.dur);
  row.tasksOver8ms = longs.length;
  row.longTop = longs.slice(0, 8).map((t) => { const kids = []; const walk = (n, d) => { if (d > 4) return; for (const c of n.children) { kids.push(c); walk(c, d + 1); } }; walk(t, 0); const sum = new Map(); for (const kk of kids) sum.set(kk.name, (sum.get(kk.name) || 0) + Math.max(0, kk.self)); return { atSec: r2((t.ts - RS) / 1e6), y: yAt(t.ts), zone: zAt(t.ts), name: t.name, ms: r2(t.dur / 1000), inside: [...sum.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, v]) => `${n}=${r2(v / 1000)}`) }; });
  thrInfo.push(row);
}
// profile labels for workers
const profByThread = new Map(); for (const p of profiles.values()) { const a = profByThread.get(p.k); if (!a || p.samples.length > a.samples.length) profByThread.set(p.k, p); }
for (const row of thrInfo) { const p = profByThread.get(row.tid); if (p && row.tid !== rendererMain) { const cnt = new Map(); for (const s of p.samples) { const l = nodeLabel(p, s.node); if (l.src && /app\//.test(l.src)) cnt.set(l.src, (cnt.get(l.src) || 0) + 1); } row.profileSrc = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]); const r = profileSelf(p, RS, RE, null); row.topFns = topN(r.agg, 4); } }
out.threads = thrInfo.sort((a, b) => b.totalBusyMs - a.totalBusyMs);

// ---- GPU process specifics: tasks over 8ms
// (covered by long tasks in threads); viz draws
{ const draws = []; for (const [k, arr] of byThread) if (/GPU/.test(procOf(k))) for (const e of arr) if (e.name === "Display::DrawAndSwap" && e.ph === "X" && inWin(e)) draws.push(e); draws.sort((a, b) => a.ts - b.ts);
  const per = {}; for (const z of ZN) per[z] = { n: 0, ms: 0, gaps: [] }; let prev = null;
  for (const d of draws) { const z = zAt(d.ts); per[z].n++; per[z].ms += d.dur / 1000; if (prev && d.ts - prev < 100000) per[z].gaps.push((d.ts - prev) / 1000); prev = d.ts; }
  out.drawAndSwap = Object.fromEntries(ZN.map((z) => [z, { n: per[z].n, perSec: zoneTime[z] ? r2(per[z].n / zoneTime[z]) : null, avgMs: r2(per[z].ms / (per[z].n || 1)), gapP50: r2(q(per[z].gaps, .5)), gapP95: r2(q(per[z].gaps, .95)), gapMax: r2(per[z].gaps.length ? Math.max(...per[z].gaps) : null) }])); }

// ---- raster + decode events (all renderer threads)
{ const ras = Object.fromEntries(ZN.map((z) => [z, { n: 0, ms: 0 }])); const dec = []; const names = new Map();
  for (const [k, arr] of byThread) { if (!k.startsWith(rpid + ":")) continue; for (const e of arr) { if (e.ph !== "X" || !inWin(e)) continue;
      if (e.name === "RasterTask") { const z = zAt(e.ts); ras[z].n++; ras[z].ms += e.dur / 1000; }
      if (/^(Decode Image|ImageDecodeTask|Decode LazyPixelRef)$/.test(e.name)) { dec.push({ name: e.name, ms: e.dur / 1000, ts: e.ts, zone: zAt(e.ts), y: yAt(e.ts), thread: thrName(k), args: e.args }); } } }
  out.raster = Object.fromEntries(ZN.map((z) => [z, { tasks: ras[z].n, ms: r2(ras[z].ms), msPerSec: zoneTime[z] ? r2(ras[z].ms / zoneTime[z]) : null }]));
  out.decodes = { count: dec.length, totalMs: r2(dec.reduce((s, d) => s + d.ms, 0)), perZone: Object.fromEntries(ZN.map((z) => [z, { n: dec.filter((d) => d.zone === z).length, ms: r2(dec.filter((d) => d.zone === z).reduce((s, d) => s + d.ms, 0)) }])), top: dec.sort((a, b) => b.ms - a.ms).slice(0, 15).map((d) => ({ name: d.name, ms: r2(d.ms), y: d.y, zone: d.zone, thread: d.thread, args: JSON.stringify(d.args)?.slice(0, 260) })) }; }

// ---- GC
{ const gc = Object.fromEntries(ZN.map((z) => [z, { n: 0, ms: 0, max: 0 }])); for (const n of mainX) { if (!inWin(n)) continue; if (/^(MinorGC|MajorGC|V8\.GC_SCAVENGER|V8\.GC_MARK_COMPACTOR)$/.test(n.name)) { const z = zAt(n.ts); gc[z].n++; gc[z].ms += n.dur / 1000; gc[z].max = Math.max(gc[z].max, n.dur / 1000); } } out.gc = Object.fromEntries(ZN.map((z) => [z, { n: gc[z].n, ms: r2(gc[z].ms), max: r2(gc[z].max) }])); }

// ---- paint area (Paint events carry the painted clip rect), per zone per main frame; PAINT_VP = viewport area in CSS px (default 1440x844)
{ const VP = Number(process.env.PAINT_VP || 1440*844); const pa = Object.fromEntries(ZN.map((z) => [z, { n: 0, area: 0, byLayer: new Map() }]));
  for (const n of mainX) { if (!inWin(n) || n.name !== "Paint") continue; const c = n.args?.data?.clip; if (!c || c.length < 8) continue; const area = Math.abs((c[0]*c[3]-c[2]*c[1]) + (c[2]*c[5]-c[4]*c[3]) + (c[4]*c[7]-c[6]*c[5]) + (c[6]*c[1]-c[0]*c[7])) / 2; const z = zAt(n.ts); if (area / VP > 40) { pa[z].big = (pa[z].big || 0) + 1; continue; } pa[z].n++; pa[z].area += area; const lk = String(n.args.data.layerId); const o = pa[z].byLayer.get(lk) || { n: 0, area: 0 }; o.n++; o.area += area; pa[z].byLayer.set(lk, o); }
  out.paintArea = Object.fromEntries(ZN.map((z) => [z, { paints: pa[z].n, bigPaintsOver40Viewports: pa[z].big || 0, viewportsTotal: r2(pa[z].area / VP), viewportsPerFrame: out.mainPerFrame[z] ? r2(pa[z].area / VP / out.mainPerFrame[z].frames) : null, topLayers: [...pa[z].byLayer.entries()].sort((a, b) => b[1].area - a[1].area).slice(0, 4).map(([l, v]) => ({ layer: l, paints: v.n, viewports: r2(v.area / VP) })) }])); }

// ---- scroll position / zone sample counts of marks
out.markCount = wmw.length;
fs.writeFileSync(outFile || file.replace(/\.json$/, ".sum.json"), JSON.stringify(out, null, 1));
console.error("wrote summary");
