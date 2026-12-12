// Stills of 12 scroll positions (from the featured section to the footer; the Awards arena centred is one of them) taken with
// ?freeze=5000&seed=1&loader=skip&perf=headless, for before/after comparison of two builds. Headless only.
// Usage (a site must be served; headless Chrome with the real GPU, 1440x844 at DPR 2):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9396 node tests/perf/loader/stills.mjs shoot <outDir> [hw|sw]
//   REPO=<repo root> node tests/perf/loader/stills.mjs compare <dirA> <dirB>
// `shoot` writes <outDir>/NN.png (hw = hardware tier, sw = ?tier=software). `compare` prints, per position, the number of differing
// pixels (any channel by more than 0, 1 and 8 of 255) and the largest difference; run it for A against B and for A against A' (noise).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const libUrl = new URL("../scroll/lib.mjs", import.meta.url).href;
const { launch, newPage, BASE, sleep } = await import(libUrl);
const require = createRequire((process.env.REPO ?? process.cwd()) + "/package.json");
const FRACS = [0.14, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, "awards", 0.92, 1];
const [mode, a, b] = process.argv.slice(2);

if (mode === "shoot") {
  const variant = b ?? "hw";
  // STILLS_LOADER=1: keep the loader (no `loader=skip`) and wait for it to go, so the page is the one the
  // loader's own warm-ups prepared (fonts, arena) and can be compared with the skip pictures.
  const withLoader = process.env.STILLS_LOADER === "1";
  const query = `?freeze=5000&seed=1${withLoader ? "" : "&loader=skip"}&perf=headless` + (variant === "sw" ? "&tier=software" : "");
  fs.mkdirSync(a, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stills-"));
  const L = await launch({ profile, port: Number(process.env.CDP_PORT ?? 9396), gpu: variant !== "sw" });
  try {
    const { page } = await newPage(L.browser, { w: 1440, h: 844, dsf: 2 });
    await page.goto(BASE + "/" + query, { waitUntil: "commit" });
    await page.waitForFunction(() => "__perf" in window && "__hooks" in window, null, { timeout: 60000 });
    await page.evaluate(() => window.__perf.ready);
    if (withLoader) {
      await page.waitForLoadState("domcontentloaded");
      await page.waitForFunction(() => !document.querySelector("[data-loader]"), null, { timeout: 90000 });
    }
    await sleep(1000);
    const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (let i = 0; i < FRACS.length; i++) {
      let y;
      if (FRACS[i] === "awards") {
        y = await page.evaluate(() => { const el = document.querySelector('section[aria-label^="Recognition"]'); const r = el.getBoundingClientRect(); return Math.round(r.top + scrollY - (innerHeight - r.height) / 2); });
      } else y = Math.round(max * FRACS[i]);
      const startY = await page.evaluate(() => scrollY);
      for (let s = 1; s <= 24; s++) { await page.evaluate((v) => scrollTo(0, v), Math.round(startY + ((y - startY) * s) / 24)); await sleep(120); }
      await sleep(FRACS[i] === "awards" ? 6000 : 2500);
      await page.evaluate(async () => { window.__hooks.freezeCss(); await window.__perf.sync(); await window.__perf.sync(); });
      fs.writeFileSync(path.join(a, String(i).padStart(2, "0") + ".png"), await page.screenshot());
    }
    console.log(variant, "max scroll", max);
  } finally { await L.close(); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }
} else if (mode === "compare") {
  const sharp = require("sharp");
  const files = fs.readdirSync(a).filter((f) => f.endsWith(".png")).sort();
  for (const f of files) {
    const ra = await sharp(path.join(a, f)).raw().toBuffer({ resolveWithObject: true });
    const rb = await sharp(path.join(b, f)).raw().toBuffer({ resolveWithObject: true });
    if (ra.info.width !== rb.info.width || ra.info.height !== rb.info.height) { console.log(f, "SIZE DIFFERS"); continue; }
    const ch = ra.info.channels; let o0 = 0, o1 = 0, o8 = 0, mx = 0;
    for (let p = 0; p < ra.data.length; p += ch) {
      let d = 0; for (let c = 0; c < ch; c++) d = Math.max(d, Math.abs(ra.data[p + c] - rb.data[p + c]));
      if (d > 0) o0++; if (d > 1) o1++; if (d > 8) o8++; if (d > mx) mx = d;
    }
    console.log(f, `px ${ra.info.width * ra.info.height} differing ${o0} over1 ${o1} over8 ${o8} max ${mx}`);
  }
} else {
  console.error("usage: stills.mjs shoot <outDir> [hw|sw] | compare <dirA> <dirB>");
  process.exit(2);
}
