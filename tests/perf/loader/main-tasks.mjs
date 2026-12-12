// Main-thread tasks of 8 ms or more on a first visit (fresh browser profile), from a Chrome trace: during the loader
// (loader:start to loader:end) and in the first 10 s after loader:end with the page at rest. A task counts as caused by the
// warm-up scheduler when it contains a `warmup-slice` time stamp (console.timeStamp, emitted per slice under ?warmdebug).
// Usage (the site must already be served; headless Chrome with the real GPU, 1440x844 at DPR 2):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9396 node tests/perf/loader/main-tasks.mjs
// Env: DETAIL=<ms> (list the longest events inside every task at least that long), EXTRA="&tier=software" (appended to the URL), PHONE=1 (412x915 at DPR 2.625), MIN_MS (default 8), AFTER_MS (default 10000).
// Prints, per phase: the number of tasks over MIN_MS, how many were the scheduler's, and each one (start since navigation, ms, whether
// it held a scheduler slice, the longest app function in it). Closes only the Chrome it started.
const libUrl = new URL("../scroll/lib.mjs", import.meta.url).href;
const { launch, newPage, BASE, sleep } = await import(libUrl);
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MIN_MS = Number(process.env.MIN_MS ?? 8);
const AFTER_MS = Number(process.env.AFTER_MS ?? 10000);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "main-tasks-"));
const b = await launch({ profile, port: Number(process.env.CDP_PORT ?? 9396) });
try {
  const { page, cdp } = await newPage(b.browser, process.env.PHONE ? { w: 412, h: 915, dsf: 2.625 } : {});
  const events = [];
  let streamHandle = null;
  const done = new Promise((resolve) => {
    cdp.on("Tracing.tracingComplete", (e) => { streamHandle = e.stream; resolve(); });
  });
  await cdp.send("Tracing.start", {
    transferMode: "ReturnAsStream",
    traceConfig: {
      recordMode: "recordContinuously",
      includedCategories: ["toplevel", "devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing", "v8.execute"],
    },
  });
  if (process.env.DETAIL) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
  }
  await page.goto(BASE + "/?notice=none&warmdebug" + (process.env.EXTRA ?? ""), { waitUntil: "commit" });
  await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0, null, { timeout: 90000, polling: 100 });
  await sleep(AFTER_MS);
  const info = await page.evaluate(() => ({
    origin: performance.timeOrigin,
    marks: Object.fromEntries(performance.getEntriesByType("mark").filter((m) => /^(loader:|warmup:|awards-arena:)/.test(m.name)).map((m) => [m.name, m.startTime])),
    steps: window.__warmup?.steps?.() ?? null,
  }));
  const cpu = process.env.DETAIL ? (await cdp.send("Profiler.stop")).profile : null;
  await cdp.send("Tracing.end");
  await done;
  let text = "";
  for (;;) {
    const r = await cdp.send("IO.read", { handle: streamHandle });
    text += r.data;
    if (r.eof) break;
  }
  const trace = JSON.parse(text);
  const all = Array.isArray(trace) ? trace : trace.traceEvents;
  // The renderer main thread of the page: the thread that carries the loader's user-timing marks.
  const markEv = all.find((e) => e.name === "loader:start" && e.cat?.includes("blink.user_timing"));
  const pid = markEv.pid, tid = markEv.tid;
  const t0 = markEv.ts - info.marks["loader:start"] * 1000; // trace microseconds of navigation start (performance.now() = 0)
  const toMs = (ts) => (ts - t0) / 1000;
  const mainTasks = all.filter((e) => e.pid === pid && e.tid === tid && e.ph === "X" && e.dur !== undefined && e.name === "RunTask");
  const stamps = all.filter((e) => e.pid === pid && e.tid === tid && e.name === "TimeStamp" && e.args?.data?.message === "warmup-slice").map((e) => e.ts);
  const calls = all.filter((e) => e.pid === pid && e.tid === tid && e.ph === "X" && e.name === "FunctionCall" && e.dur !== undefined);
  const phases = [
    ["during the loader", info.marks["loader:start"], info.marks["loader:end"]],
    ["after the reveal (at rest)", info.marks["loader:end"], info.marks["loader:end"] + AFTER_MS],
  ];
  const seen = new Set();
  const tasks = mainTasks.filter((e) => { const k = e.ts + ":" + e.dur; if (seen.has(k)) return false; seen.add(k); return e.dur / 1000 >= MIN_MS; });
  for (const [label, from, to] of phases) {
    const list = tasks.filter((e) => toMs(e.ts) >= from && toMs(e.ts) < to).sort((x, y) => x.ts - y.ts);
    const sched = (e) => stamps.some((s) => s >= e.ts && s <= e.ts + e.dur);
    console.log(`${label} (${Math.round(from)} to ${Math.round(to)} ms): ${list.length} tasks of ${MIN_MS} ms or more, ${list.filter(sched).length} with a warm-up scheduler slice`);
    for (const e of list) {
      const inner = calls.filter((c) => c.ts >= e.ts && c.ts + c.dur <= e.ts + e.dur).sort((x, y) => y.dur - x.dur)[0];
      const fn = inner ? `${inner.args?.data?.functionName || "(anon)"} ${String(inner.args?.data?.url ?? "").split("/").pop().split("?")[0]}:${inner.args?.data?.lineNumber ?? "?"}` : "";
      const nSlices = stamps.filter((st) => st >= e.ts && st <= e.ts + e.dur).length;
      console.log(`  ${Math.round(toMs(e.ts))} ms  ${(e.dur / 1000).toFixed(1)} ms  ${sched(e) ? `SCHEDULER x${nSlices}` : "other    "}  ${fn}`);
      if (process.env.DETAIL && e.dur / 1000 >= Number(process.env.DETAIL)) {
        // What filled the task: the longest events inside it, any kind (names as the trace gives them).
        const kids = all.filter((c) => c.pid === pid && c.tid === tid && c.ph === "X" && c.dur !== undefined && c !== e && c.ts >= e.ts && c.ts + c.dur <= e.ts + e.dur && c.name !== "RunTask")
          .sort((x, y) => y.dur - x.dur).slice(0, 6);
        for (const c of kids) console.log(`      ${(c.dur / 1000).toFixed(1)} ms ${c.name} ${c.args?.data?.functionName ?? c.args?.data?.url?.split("/").pop() ?? ""}`);
        if (cpu) {
          // The CPU profile shares the trace's clock: the functions the samples inside this task landed in.
          const byId = new Map(cpu.nodes.map((n) => [n.id, n]));
          const self = new Map();
          let t = cpu.startTime;
          for (let i = 0; i < cpu.samples.length; i++) {
            t += cpu.timeDeltas[i];
            if (t < e.ts || t >= e.ts + e.dur) continue;
            const cf = byId.get(cpu.samples[i]).callFrame;
            const key = `${cf.functionName || "(anon)"} ${cf.url.split("/").pop().split("?")[0]}:${cf.lineNumber}:${cf.columnNumber}`;
            self.set(key, (self.get(key) || 0) + cpu.timeDeltas[i] / 1000);
          }
          for (const [k, v] of [...self].sort((x, y) => y[1] - x[1]).slice(0, 4)) console.log(`      cpu ${v.toFixed(1)} ms ${k}`);
        }
      }
    }
  }
  console.log("scheduler steps (ms between checkpoints):", JSON.stringify(info.steps));
  console.log("marks:", JSON.stringify(info.marks));
} finally {
  await b.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
