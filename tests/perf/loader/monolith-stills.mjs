// Stills of the wave sweep and the monolith (koi pond and terrarium), frozen, for before/after comparison.
// Usage (the site must already be served; headless Chrome with the real GPU, DPR 1, 1440x844):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> node tests/perf/loader/monolith-stills.mjs shoot <outDir> [query]
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> node tests/perf/loader/monolith-stills.mjs compare <dirA> <dirB>
// The default query is "loader=skip&freeze=5000&seed=1&perf=headless". Six scroll positions (in viewport heights):
// four inside the wave sweep and two inside the monolith. `compare` prints, per position, the number of differing pixels
// and the largest channel difference (0 / 0 = pixel-identical). STILL_WAIT_MS (default 3500) is the wait before scrolling:
// the pond starts after the Hero intro under ?loader=skip, so a slow machine needs longer. Closes only the Chrome it started.
const libUrl = new URL("../scroll/lib.mjs", import.meta.url).href;
const { launch, newPage, BASE, sleep, chromium } = await import(libUrl);
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const POSITIONS_VH = [0.2, 0.45, 0.7, 0.95, 1.3, 1.8];
const [mode, a, b] = process.argv.slice(2);

async function shoot(outDir, query) {
  fs.mkdirSync(outDir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stills-"));
  const br = await launch({ profile, port: 9378 });
  try {
    for (const vh of POSITIONS_VH) {
      const { page } = await newPage(br.browser, { w: 1440, h: 844, dsf: 1 });
      await page.goto(`${BASE}/?${query}`, { waitUntil: "commit" });
      await page.waitForFunction(() => "__perf" in window && "__hooks" in window, null, { timeout: 30000 });
      await page.evaluate(() => window.__perf.ready.catch(() => {}));
      await sleep(Number(process.env.STILL_WAIT_MS ?? 3500));
      await page.evaluate((v) => window.scrollTo(0, Math.round(window.innerHeight * v)), vh);
      await sleep(3500);
      await page.evaluate(async () => {
        window.__hooks.freezeCss();
        await window.__perf.sync();
        await window.__perf.sync();
      });
      const png = await page.screenshot();
      fs.writeFileSync(path.join(outDir, `pos-${vh}.png`), png);
      await page.close();
    }
  } finally {
    await br.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

async function compare(dirA, dirB) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stills-"));
  const br = await launch({ profile, port: 9378 });
  try {
    const page = await br.browser.contexts()[0].newPage();
    for (const vh of POSITIONS_VH) {
      const f = `pos-${vh}.png`;
      const a64 = fs.readFileSync(path.join(dirA, f)).toString("base64");
      const b64 = fs.readFileSync(path.join(dirB, f)).toString("base64");
      const r = await page.evaluate(async ({ a64, b64 }) => {
        const decode = async (s) => {
          const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
          const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const c = new OffscreenCanvas(bmp.width, bmp.height);
          const ctx = c.getContext("2d");
          ctx.drawImage(bmp, 0, 0);
          return { w: bmp.width, h: bmp.height, d: ctx.getImageData(0, 0, bmp.width, bmp.height).data };
        };
        const A = await decode(a64);
        const B = await decode(b64);
        if (A.w !== B.w || A.h !== B.h) return { size: false };
        let differing = 0;
        let maxDiff = 0;
        for (let i = 0; i < A.d.length; i += 4) {
          const d = Math.max(Math.abs(A.d[i] - B.d[i]), Math.abs(A.d[i + 1] - B.d[i + 1]), Math.abs(A.d[i + 2] - B.d[i + 2]), Math.abs(A.d[i + 3] - B.d[i + 3]));
          if (d > 0) differing++;
          if (d > maxDiff) maxDiff = d;
        }
        return { size: true, differing, maxDiff };
      }, { a64, b64 });
      console.log(`${f}: ${JSON.stringify(r)}`);
    }
  } finally {
    await br.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

void chromium;
if (mode === "shoot") await shoot(a, b ?? "loader=skip&freeze=5000&seed=1&perf=headless");
else if (mode === "compare") await compare(a, b);
else console.log("usage: shoot <outDir> [query] | compare <dirA> <dirB>");
