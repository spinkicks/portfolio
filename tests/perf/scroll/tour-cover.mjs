// Does the loader look the same while the prewarm tour runs (the loader is drawn at 0.999 opacity during it)?
// Takes screenshots of the loader during the real tour and of the same loader without it, and compares every pixel outside the
// loader's own moving parts (the picture window and the text, which differ by design: counter value, picture shown).
// Usage (site served): REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9397 node tests/perf/scroll/tour-cover.mjs
//          [--out DIR] [--shots 24] [--query "&prewarmOpacity=1"]
// Reference: `/?loader=full&loaderHold=gate&prewarm=off` once every other item has settled (a held loader, nothing moving). Tour: `/?loader=full`
// (plus --query), one screenshot about every 250 ms from `prewarm:start` to `prewarm:end` (the tour is slower while screenshots are taken). The
// mask is the rectangles of `.studio-loader-window` and every `.studio-loader-text`, grown by 12 CSS px, read once from the reference page.
// Prints, per shot, the scroll position and the largest channel difference and the number of differing pixels outside the mask; then the
// totals. A page ghost moving under the cover would show as a difference that changes from shot to shot. Needs `sharp`. Closes only its Chrome.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { launch, newPage, BASE, sleep } from "./lib.mjs";
const require = createRequire((process.env.REPO ?? process.cwd()) + "/package.json");
const sharp = require("sharp");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("out", path.join(os.tmpdir(), "tour-cover"));
const SHOTS = Number(arg("shots", "24"));
const QUERY = arg("query", "");
const DSF = 2;
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.CDP_PORT ?? 9397);
const run = async (url, fn) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tcover-prof-"));
  const L = await launch({ profile, port: PORT, gpu: true });
  try {
    const { page, cdp } = await newPage(L.browser, { w: 1440, h: 844, dsf: DSF });
    await page.goto(BASE + url, { waitUntil: "commit" });
    return await fn(page, cdp);
  } finally { await L.close(); await sleep(3000); }
};
const shot = async (cdp, file) => { const { data } = await cdp.send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(data, "base64")); return file; };
// reference
let mask = null;
const refFile = path.join(OUT, "ref.png");
await run("/?loader=full&loaderHold=gate&prewarm=off&notice=none", async (page, cdp) => {
  await page.waitForFunction(() => { const s = window.__loader?.snapshot(); return s && s.items.filter((i) => i.id !== "gate").every((i) => i.status !== "pending"); }, null, { timeout: 180000, polling: 200 });
  await sleep(1500);
  mask = await page.evaluate(() => [...document.querySelectorAll(".studio-loader-window, .studio-loader-text")].map((e) => { const r = e.getBoundingClientRect(); return [r.left - 12, r.top - 12, r.right + 12, r.bottom + 12]; }));
  await shot(cdp, refFile);
});
console.log("mask rectangles (CSS px):", JSON.stringify(mask.map((r) => r.map(Math.round))));
const tourFiles = [];
const ys = [];
await run("/?loader=full&notice=none" + QUERY, async (page, cdp) => {
  await page.waitForFunction(() => performance.getEntriesByName("prewarm:start").length > 0, null, { timeout: 180000, polling: 50 });
  for (let i = 0; i < SHOTS; i++) {
    if (await page.evaluate(() => performance.getEntriesByName("prewarm:end").length > 0)) break;
    ys.push(await page.evaluate(() => Math.round(scrollY)));
    tourFiles.push(await shot(cdp, path.join(OUT, `tour-${String(i).padStart(2, "0")}.png`)));
    await sleep(250);
  }
});
const raw = async (f) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const ref = await raw(refFile);
const W = ref.info.width, H = ref.info.height;
const masked = (x, y) => mask.some((r) => x >= r[0] * DSF && x <= r[2] * DSF && y >= r[1] * DSF && y <= r[3] * DSF);
const inMask = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (masked(x, y)) inMask[y * W + x] = 1;
let worst = 0, totalDiff = 0, n = 0;
for (let i = 0; i < tourFiles.length; i++) {
  const t = await raw(tourFiles[i]);
  if (t.info.width !== W || t.info.height !== H) { console.log(`shot ${i}: size differs`); continue; }
  let max = 0, any = 0;
  for (let p = 0; p < W * H; p++) {
    if (inMask[p]) continue;
    let m = 0; for (let c = 0; c < 3; c++) { const d = Math.abs(t.data[p * 3 + c] - ref.data[p * 3 + c]); if (d > m) m = d; }
    if (m > 0) any++; if (m > max) max = m;
  }
  worst = Math.max(worst, max); totalDiff += any; n++;
  console.log(`shot ${String(i).padStart(2)} scrollY ${String(ys[i]).padStart(5)}  max channel difference ${max}  pixels differing ${any}`);
}
console.log(`\n${n} shots during the tour (scrollY from ${Math.min(...ys)} to ${Math.max(...ys)}), compared with the loader without the tour, outside the picture window and the text (${W}x${H} px): worst channel difference ${worst}, differing pixels in total ${totalDiff}`);
