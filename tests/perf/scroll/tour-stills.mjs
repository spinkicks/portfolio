// Frozen stills of the page at N scroll positions after a REAL loader run (not ?loader=skip), for several variants, and the pixel
// differences between them. Used to show the prewarm tour leaves no trace: the variant with the tour against ?prewarm=off, and
// ?prewarm=off against itself (the noise floor of a frozen page in headless Chrome).
// Usage (site served): REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9397 node tests/perf/scroll/tour-stills.mjs
//          [--out DIR] [--positions 12] [--variants "off=&prewarm=off,off2=&prewarm=off,tour="] [--phone 1]
// Variants are label=extra query string (appended to `/?freeze=5000&seed=1&notice=none`). The first variant is the reference.
// Each variant: a fresh browser profile, wait for the loader to leave, wait 2 s, then for each position (evenly spaced from 0 to the
// maximum scroll) scrollTo, wait 1.2 s, one viewport screenshot. Prints, per position and per later variant: the maximum channel
// difference, the number of pixels that differ at all, and of those by more than 8. Needs `sharp` (a dependency of Next).
// Closes only the Chrome it starts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { launch, newPage, BASE, sleep } from "./lib.mjs";
const require = createRequire((process.env.REPO ?? process.cwd()) + "/package.json");
const sharp = require("sharp");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("out", path.join(os.tmpdir(), "tour-stills"));
const N = Number(arg("positions", "12"));
const PHONE = arg("phone", "0") === "1";
const VARIANTS = arg("variants", "off=&prewarm=off,off2=&prewarm=off,tour=").split(",").map((v) => { const i = v.indexOf("="); return [v.slice(0, i), v.slice(i + 1)]; });
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.CDP_PORT ?? 9397);
const shots = new Map(); // label -> [file per position]
const info = new Map();
for (const [label, extra] of VARIANTS) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tstills-prof-"));
  const L = await launch({ profile, port: PORT, gpu: true });
  const files = [];
  try {
    const { page, cdp } = await newPage(L.browser, PHONE ? { w: 412, h: 915, dsf: 2.625 } : {});
    await page.goto(BASE + "/?freeze=5000&seed=1&notice=none" + extra, { waitUntil: "commit" });
    await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 && !document.querySelector("[data-loader]"), null, { timeout: 180000, polling: 100 });
    await sleep(2000);
    const meta = await page.evaluate(() => ({ y: scrollY, maxY: document.documentElement.scrollHeight - innerHeight, marks: performance.getEntriesByType("mark").filter((m) => /^(loader:(sixty|end)|prewarm:)/.test(m.name)).map((m) => m.name + "@" + Math.round(m.startTime)) }));
    info.set(label, meta);
    console.log(label, JSON.stringify(meta));
    for (let i = 0; i < N; i++) {
      const y = Math.round((meta.maxY * i) / (N - 1));
      await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: "instant" }), y);
      await sleep(1200);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      const file = path.join(OUT, `${label}-${String(i).padStart(2, "0")}.png`);
      fs.writeFileSync(file, Buffer.from(data, "base64"));
      files.push(file);
    }
    shots.set(label, files);
  } finally { await L.close(); await sleep(3000); }
}
const raw = async (f) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const [refLabel] = VARIANTS[0];
const ref = shots.get(refLabel);
for (const [label] of VARIANTS.slice(1)) {
  const rows = [];
  let worst = 0;
  for (let i = 0; i < N; i++) {
    const a = await raw(ref[i]), b = await raw(shots.get(label)[i]);
    if (a.info.width !== b.info.width || a.info.height !== b.info.height) { rows.push(`${i}: size differs`); continue; }
    const n = a.info.width * a.info.height; let max = 0, any = 0, over8 = 0;
    for (let p = 0; p < n; p++) { let m = 0; for (let c = 0; c < 3; c++) { const d = Math.abs(a.data[p * 3 + c] - b.data[p * 3 + c]); if (d > m) m = d; } if (m > 0) any++; if (m > 8) over8++; if (m > max) max = m; }
    worst = Math.max(worst, max);
    rows.push(`${String(i).padStart(2)}  max ${String(max).padStart(3)}  differ ${String(any).padStart(7)}  over8 ${String(over8).padStart(6)}`);
  }
  console.log(`\n${label} vs ${refLabel} (pixels ${(await raw(ref[0])).info.width}x${(await raw(ref[0])).info.height}); worst channel difference ${worst}`);
  for (const r of rows) console.log("  " + r);
}
