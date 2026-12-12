// Page state after the loader, with the prewarm tour and with ?prewarm=off: which loops are running, the Hero's cover attribute, the
// fade-in of the parts the loader withholds (opacity per frame from `loader:end`), and the scroll position.
// Usage (site served): REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9397 node tests/perf/scroll/tour-state.mjs
//          [--variants "off=&prewarm=off,tour="] [--settle 3000] [--out FILE.json]
// Each variant: a fresh browser profile, `/?perf=headless&notice=none<extra>`, wait for the loader to leave, then every frame for
// 2.5 s the computed opacity of `[data-loader-withhold]` elements and of the DAVID backdrop; after `settle` ms the registry snapshot
// (`__perf.snapshot().loops`: id, thread, active) and the Hero zone's `data-hero-covered`. Prints the loops whose `active` differs
// between the first variant and each other one, and the largest difference of the opacity series (sampled at the same offsets
// from `loader:end`). Closes only the Chrome it starts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, newPage, BASE, sleep } from "./lib.mjs";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const SETTLE = Number(arg("settle", "3000"));
const OUTFILE = arg("out", "");
const VARIANTS = arg("variants", "off=&prewarm=off,tour=").split(",").map((v) => { const i = v.indexOf("="); return [v.slice(0, i), v.slice(i + 1)]; });
const results = new Map();
for (const [label, extra] of VARIANTS) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tstate-prof-"));
  const L = await launch({ profile, port: Number(process.env.CDP_PORT ?? 9397), gpu: true });
  try {
    const { page } = await newPage(L.browser);
    await page.addInitScript(() => {
      const R = (window.__ts = { series: [], endAt: null });
      const tick = (now) => {
        if (R.endAt === null) { const e = performance.getEntriesByName("loader:end")[0]; if (e) R.endAt = e.startTime; }
        if (R.endAt !== null && now - R.endAt <= 2500) {
          const els = [...document.querySelectorAll("[data-loader-withhold]")];
          const hero = document.querySelector('[data-zone="hero"]');
          let david = null;
          if (hero) for (const d of hero.querySelectorAll('div[aria-hidden="true"]')) if (d.textContent?.trim() === "DAVID") david = d;
          R.series.push([Math.round(now - R.endAt), els.map((e) => Number(getComputedStyle(e).opacity).toFixed(3)).join(","), david ? Number(getComputedStyle(david).opacity).toFixed(3) : "-"]);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.goto(BASE + "/?perf=headless&notice=none" + extra, { waitUntil: "commit" });
    await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 && !document.querySelector("[data-loader]"), null, { timeout: 240000, polling: 100 });
    await sleep(SETTLE);
    const res = await page.evaluate(async () => {
      const P = window.__perf;
      await P.ready.catch(() => {});
      for (let i = 0; i < 4; i++) { try { await P.sync(); } catch {} }
      const s = P.snapshot();
      return {
        y: scrollY,
        covered: document.querySelector('[data-zone="hero"]')?.hasAttribute("data-hero-covered") ?? null,
        loops: s.loops.map((l) => [l.thread + "/" + l.layer + ":" + l.id, l.active]),
        series: window.__ts.series,
        marks: performance.getEntriesByType("mark").filter((m) => /^(loader:|prewarm:)/.test(m.name)).map((m) => [m.name, Math.round(m.startTime)]),
      };
    });
    results.set(label, res);
    console.log(label, "y", res.y, "heroCovered", res.covered, "loops", res.loops.length, "active", res.loops.filter((l) => l[1]).length, "series frames", res.series.length);
  } finally { await L.close(); await sleep(3000); }
}
const [refLabel] = VARIANTS[0];
const ref = results.get(refLabel);
for (const [label] of VARIANTS.slice(1)) {
  const r = results.get(label);
  const a = new Map(ref.loops), b = new Map(r.loops);
  const diff = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) diff.push(`${k}: ${refLabel}=${a.get(k)} ${label}=${b.get(k)}`);
  console.log(`\n${label} vs ${refLabel}: loops whose active flag differs: ${diff.length}`); for (const d of diff) console.log("  " + d);
  // opacity series: compare at the nearest offsets
  const at = (series, t) => { let best = series[0]; for (const s of series) if (Math.abs(s[0] - t) < Math.abs(best[0] - t)) best = s; return best; };
  let worst = 0, worstAt = 0;
  for (const t of [0, 100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000, 2400]) {
    const x = at(ref.series, t), y = at(r.series, t);
    const xs = x[1].split(",").map(Number), ys = y[1].split(",").map(Number);
    const d = Math.max(0, ...xs.map((v, i) => Math.abs(v - (ys[i] ?? 0))), Math.abs((x[2] === "-" ? 0 : Number(x[2])) - (y[2] === "-" ? 0 : Number(y[2]))));
    if (d > worst) { worst = d; worstAt = t; }
  }
  console.log(`  withheld parts and DAVID: largest opacity difference at the same offsets from loader:end: ${worst.toFixed(3)} (at +${worstAt} ms); frames ${ref.series.length} vs ${r.series.length}; hero covered ${ref.covered} vs ${r.covered}; final y ${ref.y} vs ${r.y}`);
}
if (OUTFILE) fs.writeFileSync(OUTFILE, JSON.stringify(Object.fromEntries(results)));
