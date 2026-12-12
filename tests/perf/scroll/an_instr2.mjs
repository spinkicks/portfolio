// Frame-interval analysis of a run.mjs --instr 1 result.
// Usage: node tests/perf/scroll/an_instr2.mjs OUT/NAME.json   (export analyse() is also importable)
// Prints JSON: wheel delivery lag, input to first motion (ms), tail after input stops, share of zero-motion frames
// inside motion runs, and per zone the rAF interval p50/p95/max plus counts of moving frames over 12/20/33/50 ms.
// Zones are scroll ranges of the viewport top: hero 0-1700, monolith 1700-3200, featured 3200-6600, gallery 6600-8600,
// editorial 8600-11000, footer 11000+. For a headed run, headed rAF intervals are real display frames.
import fs from "node:fs";
const q = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const ZR = [["hero",0,1700],["monolith",1700,3200],["featured",3200,6600],["gallery",6600,8600],["editorial",8600,11000],["footer",11000,1e9]];
const zoneOf = (y) => ZR.find((z) => y >= z[1] && y < z[2])[0];
export function analyse(f) {
  const r = JSON.parse(fs.readFileSync(f, "utf8"));
  const o = r.rec.origin; const sc = process.env.NOSCALE ? 1 : r.maxY ? r.maxY / 12466 : 1; // zone ranges are defined for a 1440x844 viewport (max scroll 12466); other viewports are normalised
  const fr = r.rec.frames.map(([t, y]) => [o + t, y / sc]); const ev = r.rec.wheels; const sent = r.sentLog; const recv = ev.map((e) => [e[0], e[1]]);
  const res = { tag: r.tag, style: r.style, frames: fr.length, wheelSent: sent.length, wheelRecv: ev.length };
  // delivery lag: sent i -> event i (same order)
  const n = Math.min(sent.length, ev.length); const lag = []; for (let i = 0; i < n; i++) lag.push(ev[i][0] - sent[i][0]);
  const hd = ev.map((e) => e[4] - e[0]); res.mainThreadQueueDelay_timeStampToHandler = { p50: q(hd, .5), p95: q(hd, .95), p99: q(hd,.99), max: Math.max(...hd) }; res.deliveryLag_driverToBrowser = { p50: q(lag, .5), p95: q(lag, .95), max: Math.max(...lag) };
  // gestures
  const gest = []; let cur = null;
  for (const [t, d] of recv) { if (!cur || t - cur.last > 150) { cur = { start: t, last: t, n: 0, sum: 0 }; gest.push(cur); } cur.last = t; cur.n++; cur.sum += d; }
  // first-motion delay: first frame with |dy|>0.01 and epoch >= gesture.start
  const firstMove = [], tail = [], zoneOfG = []; let fi = 0;
  for (const g of gest) {
    let i = fr.findIndex((x, ix) => ix > 0 && x[0] >= g.start && Math.abs(x[1] - fr[ix - 1][1]) > 0.01);
    if (i < 0) continue; firstMove.push(fr[i][0] - g.start);
    zoneOfG.push(zoneOf(fr[i][1]));
    // tail: last frame with motion before next gesture start (or end), after g.last
    let j = i; const lim = gest[gest.indexOf(g) + 1]?.start ?? Infinity;
    for (let k = i; k < fr.length && fr[k][0] < lim; k++) if (k > 0 && Math.abs(fr[k][1] - fr[k - 1][1]) > 0.01) j = k;
    tail.push(fr[j][0] - g.last);
  }
  res.gestures = gest.length;
  res.firstMotionMs = { p50: q(firstMove, .5), p95: q(firstMove, .95), max: Math.max(...firstMove) };
  res.tailAfterInputMs = { p50: q(tail, .5), p95: q(tail, .95), max: Math.max(...tail) };
  res.firstMotionByZone = Object.fromEntries(ZR.map(([z]) => { const a = firstMove.filter((_, i) => zoneOfG[i] === z); return [z, a.length ? { n: a.length, p50: q(a, .5), max: Math.max(...a) } : null]; }));
  // per-zone frame stats while moving
  const per = {};
  for (let i = 1; i < fr.length; i++) { const dt = fr[i][0] - fr[i - 1][0], dy = fr[i][1] - fr[i - 1][1]; const z = zoneOf(fr[i][1]); const p = (per[z] ??= { dts: [], mdts: [], dys: [], zeroInRun: 0, runFrames: 0 }); p.dts.push(dt); if (Math.abs(dy) > 0.01) { p.mdts.push(dt); p.dys.push(Math.abs(dy)); } }
  // stutter: within moving runs (between first and last motion of a gesture), fraction of frames with dy==0
  let zeros = 0, runF = 0; const zer = {};
  for (let gi = 0; gi < gest.length; gi++) { const g = gest[gi]; const lim = gest[gi + 1]?.start ?? Infinity; let first = -1, last = -1; for (let k = 1; k < fr.length; k++) { if (fr[k][0] < g.start) continue; if (fr[k][0] >= lim) break; if (Math.abs(fr[k][1] - fr[k - 1][1]) > 0.01) { if (first < 0) first = k; last = k; } }
    if (first < 0) continue; for (let k = first; k <= last; k++) { const z = zoneOf(fr[k][1]); const e = (zer[z] ??= { z: 0, n: 0 }); e.n++; runF++; if (Math.abs(fr[k][1] - fr[k - 1][1]) <= 0.01) { e.z++; zeros++; } } }
  res.stutter = { zeroDeltaFramesInMotionRuns: zeros, runFrames: runF, frac: zeros / runF, perZone: Object.fromEntries(Object.entries(zer).map(([z, e]) => [z, +(e.z / e.n).toFixed(3)])) };
  res.perZone = Object.fromEntries(ZR.map(([z]) => { const p = per[z]; if (!p) return [z, null]; return [z, { frames: p.dts.length, intP50: +q(p.dts, .5).toFixed(2), intP95: +q(p.dts, .95).toFixed(2), intMax: +Math.max(...p.dts).toFixed(1), movingFrames: p.mdts.length, mov_gt12: p.mdts.filter((x) => x > 12).length, mov_gt20: p.mdts.filter((x) => x > 20).length, mov_gt33: p.mdts.filter((x) => x > 33).length, mov_gt50: p.mdts.filter((x) => x > 50).length, dyP50: +q(p.dys, .5).toFixed(2), dyP95: +q(p.dys, .95).toFixed(2) }]; }));
  // presented-frame view: all rAF intervals while the page is moving (any frame with |dy|>0.01 or within 150 ms of one)
  const mv = {}; { let lastMove = -1e9; for (let i = 1; i < fr.length; i++) { const dt = fr[i][0] - fr[i - 1][0]; if (Math.abs(fr[i][1] - fr[i - 1][1]) > 0.01) lastMove = fr[i][0]; if (fr[i][0] - lastMove > 150) continue; const z = zoneOf(fr[i][1]); (mv[z] ??= { dts: [] }).dts.push(dt); } }
  res.moving = Object.fromEntries(ZR.map(([z]) => { const a = mv[z]?.dts; if (!a) return [z, null]; const mean = a.reduce((x, y) => x + y, 0) / a.length; return [z, { n: a.length, fps: +(1000 / mean).toFixed(1), p50: +q(a, .5).toFixed(2), p95: +q(a, .95).toFixed(2), p99: +q(a, .99).toFixed(2), max: +Math.max(...a).toFixed(1), gt9: a.filter((x) => x > 9).length, gt17: a.filter((x) => x > 17.2).length, gt33: a.filter((x) => x > 33.4).length }]; }));
  const stalls = []; for (let i = 1; i < fr.length; i++) { const dt = fr[i][0] - fr[i - 1][0]; if (dt > 25) stalls.push([+dt.toFixed(0), Math.round(fr[i][1])]); } res.stalls50 = []; for (let i = 1; i < fr.length; i++) { const dt = fr[i][0] - fr[i - 1][0]; if (dt >= 50) res.stalls50.push({ ms: Math.round(dt), y: Math.round(fr[i][1]), zone: zoneOf(fr[i][1]) }); }
  res.stalls = stalls.sort((a, b) => b[0] - a[0]).slice(0, 12);
  if (r.rec.loaf) { res.loaf = r.rec.loaf.filter((e) => e[1] >= 50).map((e) => ({ y: null, startMs: Math.round(e[0]), dur: Math.round(e[1]), block: Math.round(e[2]), scripts: (e[5] || []).map((x) => x.slice(0, 4).join(" ")).slice(0, 2) })); res.loafCount = r.rec.loaf.length; }
  res.meta = { dpr: r.meta && r.meta.dpr, iw: r.meta && r.meta.iw, ih: r.meta && r.meta.ih, renderer: r.meta && r.meta.renderer, scale: r.dsfScale, headed: r.headed };
  res.totalMs = r.totalMs; res.downDoneMs = r.downDoneMs;
  // distinct dy values sample (quantisation)
  const dys = []; for (let i = 1; i < Math.min(fr.length, 6000); i++) { const d = fr[i][1] - fr[i - 1][1]; if (Math.abs(d) > 0.01) dys.push(Math.abs(d)); }
  res.dyFractional = dys.filter((d) => Math.abs(d - Math.round(d)) > 0.01).length / dys.length;
  return res;
}
if (process.argv[2] && /an_instr2\.mjs$/.test(process.argv[1])) console.log(JSON.stringify(analyse(process.argv[2]), null, 1));
