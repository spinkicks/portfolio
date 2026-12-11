// Still capture for the warm-up work: 12 scroll positions from the featured section to the footer (the Awards arena
// centred is one of them), taken with ?freeze=5000&seed=1&perf=headless so they repeat, then compared between two
// servers. Headless only.
// Usage: node tests/perf/scroll/warm-stills.mjs --a http://127.0.0.1:8445 --b http://127.0.0.1:8444 [--variant hw|sw|phone]
//        [--out DIR] [--port 9446]
// Writes DIR/<variant>-{a,b}-NN.png and prints, per position, the number of pixels differing by more than 1/255,
// 2/255 and 8/255 and the largest difference.
import fs from "node:fs";
import os from "node:os";
import { createRequire } from "node:module";
import { launch, newPage, sleep } from "./lib.mjs";
const require = createRequire(process.cwd() + "/package.json");
const sharp = require("sharp");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const A = arg("a"), B = arg("b");
const VARIANT = arg("variant", "hw");
const OUT = arg("out", os.tmpdir() + "/gw-stills");
const PORT = Number(arg("port", "9446"));
fs.mkdirSync(OUT, { recursive: true });
const FRACS = [0.14, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, "awards", 0.92, 1];
const query = "?freeze=5000&seed=1&perf=headless" + (VARIANT === "sw" ? "&tier=software" : "");
const view = VARIANT === "phone" ? { w: 390, h: 844, dsf: 3 } : { w: 1440, h: 844, dsf: 2 };

async function capture(base, tag) {
  const L = await launch({ profile: os.tmpdir() + "/gw-prof-stills-" + tag, port: PORT, gpu: VARIANT !== "sw" });
  try {
    const { page } = await newPage(L.browser, view);
    await page.goto(base + "/" + query, { waitUntil: "commit" });
    await page.waitForFunction(() => !document.querySelector("[data-entry-curtain]"), null, { timeout: 60000 });
    await page.waitForFunction(() => "__perf" in window && "__hooks" in window, null, { timeout: 30000 });
    await page.evaluate(() => window.__perf.ready);
    await sleep(1000);
    const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const files = [];
    for (let i = 0; i < FRACS.length; i++) {
      let y;
      if (FRACS[i] === "awards") {
        y = await page.evaluate(() => { const el = document.querySelector('section[aria-label^="Recognition"]'); const r = el.getBoundingClientRect(); return Math.round(r.top + scrollY - (innerHeight - r.height) / 2); });
      } else y = Math.round(max * FRACS[i]);
      const startY = await page.evaluate(() => scrollY);
      for (let s = 1; s <= 24; s++) { await page.evaluate((v) => scrollTo(0, v), Math.round(startY + ((y - startY) * s) / 24)); await sleep(120); }
      await sleep(FRACS[i] === "awards" ? 6000 : 2500);
      await page.evaluate(async () => { window.__hooks.freezeCss(); await window.__perf.sync(); await window.__perf.sync(); });
      const buf = await page.screenshot();
      const f = `${OUT}/${VARIANT}-${tag}-${String(i).padStart(2, "0")}.png`;
      fs.writeFileSync(f, buf); files.push(f);
    }
    return { files, max };
  } finally { await L.close(); }
}
const a = await capture(A, "a");
const b = await capture(B, "b");
console.log(VARIANT, "max scroll", a.max, b.max);
for (let i = 0; i < a.files.length; i++) {
  const ra = await sharp(a.files[i]).raw().toBuffer({ resolveWithObject: true });
  const rb = await sharp(b.files[i]).raw().toBuffer({ resolveWithObject: true });
  if (ra.info.width !== rb.info.width || ra.info.height !== rb.info.height) { console.log(i, "SIZE DIFFERS"); continue; }
  const ch = ra.info.channels; let o1 = 0, o2 = 0, o8 = 0, mx = 0;
  for (let p = 0; p < ra.data.length; p += ch) {
    let d = 0; for (let c = 0; c < ch; c++) d = Math.max(d, Math.abs(ra.data[p + c] - rb.data[p + c]));
    if (d > 1) o1++; if (d > 2) o2++; if (d > 8) o8++; if (d > mx) mx = d;
  }
  console.log(String(i).padStart(2), `px ${ra.info.width * ra.info.height} over1 ${o1} over2 ${o2} over8 ${o8} max ${mx}`);
}
