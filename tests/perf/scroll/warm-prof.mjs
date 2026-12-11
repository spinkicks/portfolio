// Attribution helper for the warm-up work: load the page headless, start the V8 sampling profiler after the entry
// curtain is gone, sit on the Hero for --seconds, then print every busy streak of the main thread longer than --min ms
// with the functions that account for it (self time). The profiler adds overhead: use it to find WHAT is in a long
// task, not to time it. Usage: node tests/perf/scroll/warm-prof.mjs [--base URL] [--seconds 20] [--min 8] [--query ?warmdebug=1]
import os from "node:os";
import { launch, newPage, sleep } from "./lib.mjs";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE_URL = arg("base", "http://127.0.0.1:8444");
const SECONDS = Number(arg("seconds", "20"));
const MIN = Number(arg("min", "8"));
const QUERY = arg("query", "?warmdebug=1");
const PORT = Number(arg("port", "9445"));
const L = await launch({ profile: os.tmpdir() + "/gw-prof-attr", port: PORT, gpu: true });
try {
  const { page, cdp } = await newPage(L.browser);
  await page.goto(BASE_URL + "/" + QUERY, { waitUntil: "commit" });
  await page.waitForFunction(() => !document.querySelector("[data-entry-curtain]"), null, { timeout: 60000 });
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  await sleep(SECONDS * 1000);
  const { profile } = await cdp.send("Profiler.stop");
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const t = profile.startTime; let now = t; const samples = profile.samples; const deltas = profile.timeDeltas;
  const streaks = []; let cur = null;
  for (let i = 0; i < samples.length; i++) {
    now += deltas[i]; const n = nodes.get(samples[i]); const name = n.callFrame.functionName;
    const idle = name === "(idle)" || name === "(program)";
    if (idle) { if (cur && now - cur.last > 1500) { streaks.push(cur); cur = null; } continue; }
    if (!cur) cur = { start: now, last: now, fns: new Map() };
    cur.last = now;
    const key = `${name || "(anon)"} ${(n.callFrame.url || "").split("/").pop()}:${n.callFrame.lineNumber + 1}`;
    cur.fns.set(key, (cur.fns.get(key) || 0) + (deltas[i + 1] ?? 200));
  }
  if (cur) streaks.push(cur);
  const warm = await page.evaluate(() => window.__warmup?.state?.() ?? null);
  console.log("warm", JSON.stringify(warm));
  for (const s of streaks) {
    const ms = (s.last - s.start) / 1000; if (ms < MIN) continue;
    const top = [...s.fns].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)}`);
    console.log(((s.start - t) / 1e6).toFixed(2) + "s", ms.toFixed(1) + "ms |", top.join(" | "));
  }
} finally { await L.close(); }
