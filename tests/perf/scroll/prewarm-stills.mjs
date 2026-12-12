// Frozen stills of the top of the page after the loader, with and without a switch, and their pixel differences.
// Usage (site served): REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9397 node tests/perf/scroll/prewarm-stills.mjs [--out DIR]
//          [--variants "base=,base2=,scroll=&prewarm=scroll,quiet=&prewarm=scroll-quiet"]   (label=extra query string)
// Each variant: a fresh browser profile, `/?freeze=5000&seed=1<extra>`, wait for the loader to leave, check the page is at y 0,
// wait 1.5 s, one viewport screenshot (1440x844 CSS px, device pixel ratio 2), the DAVID backdrop's opacity and the scroll position.
// Then, for every variant, the pixel difference against the first (mean absolute difference per channel on a 0-255 scale and the
// share of pixels where any channel differs by more than 8). The pair of two identical variants (base, base2) is the noise floor.
// Needs `sharp` (a dependency of Next). Closes only the Chrome it starts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { launch, newPage, BASE, sleep } from "./lib.mjs";
const require = createRequire((process.env.REPO ?? process.cwd()) + "/package.json");
const sharp = require("sharp");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("out", path.join(os.tmpdir(), "prewarm-stills"));
const VARIANTS = arg("variants", "base=,base2=,scroll=&prewarm=scroll,quiet=&prewarm=scroll-quiet").split(",").map((v) => { const i = v.indexOf("="); return [v.slice(0, i), v.slice(i + 1)]; });
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.CDP_PORT ?? 9397);
const shots = [];
for (const [label, extra] of VARIANTS) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stills-prof-"));
  const L = await launch({ profile, port: PORT, gpu: true });
  try {
    const { page, cdp } = await newPage(L.browser);
    await page.goto(BASE + "/?freeze=5000&seed=1&notice=none" + extra, { waitUntil: "commit" });
    await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 && !document.querySelector("[data-loader]"), null, { timeout: 120000, polling: 100 });
    await sleep(1500);
    const info = await page.evaluate(() => { const hero = document.querySelector('[data-zone="hero"]'); let david = null; if (hero) for (const d of hero.querySelectorAll('div[aria-hidden="true"]')) if (d.textContent?.trim() === "DAVID") david = d; return { y: scrollY, david: david ? getComputedStyle(david).opacity : null, marks: performance.getEntriesByType("mark").filter((m) => /^(loader:end|prewarm:)/.test(m.name)).map((m) => m.name + "@" + Math.round(m.startTime)) }; });
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    const file = path.join(OUT, label + ".png"); fs.writeFileSync(file, Buffer.from(data, "base64"));
    shots.push([label, file, info]);
    console.log(label, JSON.stringify(info));
  } finally { await L.close(); await sleep(3000); }
}
const raw = async (f) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const first = await raw(shots[0][1]);
for (const [label, file] of shots.slice(1)) {
  const r = await raw(file);
  if (r.info.width !== first.info.width || r.info.height !== first.info.height) { console.log(`${label} vs ${shots[0][0]}: size differs`); continue; }
  let sum = 0, over = 0; const n = r.info.width * r.info.height;
  for (let i = 0; i < n; i++) { let m = 0; for (let c = 0; c < 3; c++) { const d = Math.abs(r.data[i * 3 + c] - first.data[i * 3 + c]); sum += d; if (d > m) m = d; } if (m > 8) over++; }
  console.log(`${label} vs ${shots[0][0]}: mean abs diff ${(sum / (n * 3)).toFixed(3)} / 255, pixels differing by more than 8: ${(100 * over / n).toFixed(3)} %`);
}
