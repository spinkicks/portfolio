// Frozen stills at six scroll positions on the way down, then after a rest at the bottom (longer than the 30 s that Chrome keeps
// decoded images) at three positions on the way back up including the top; compared between servers.
// Usage: REPO=<repo root> node tests/perf/scroll/image-stills.mjs --a http://127.0.0.1:8452 --b http://127.0.0.1:8442 [--a2 http://127.0.0.1:8452] [--out DIR] [--port 9401]
// Takes a capture of A, of A again (a2, default A) and of B, and prints for A-vs-A2 and A-vs-B, per still, the pixels differing
// by more than 1/255 and the largest difference. Headless with the real GPU, 1440x844 at DPR 2, ?freeze=5000&seed=1&loader=skip.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { launch, newPage, sleep } from "./lib.mjs";
const require = createRequire((process.env.REPO ?? process.cwd()) + "/package.json");
const sharp = require("sharp");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const A = arg("a"), B = arg("b"), A2 = arg("a2", A);
const OUT = arg("out", path.join(os.tmpdir(), "image-stills"));
const PORT = Number(arg("port", "9401"));
fs.mkdirSync(OUT, { recursive: true });
const DOWN = [0, 1500, 3200, 6500, 9500, "max"];
const UP = [3000, 1500, 0];

async function capture(base, tag) {
  // --reuse 1: a capture whose nine files already exist in OUT is not taken again (take A and A2 on one build, B after switching servers).
  if (arg("reuse", "0") === "1") {
    const names = [...DOWN.map((p) => `down-${p}`), ...UP.map((y) => `up-${y}`)];
    if (names.every((n) => fs.existsSync(path.join(OUT, `${tag}-${n}.png`)) || n === "down-max")) {
      const have = fs.readdirSync(OUT).filter((f) => f.startsWith(tag + "-")).sort();
      if (have.length === 9) return have.map((f) => [f.slice(tag.length + 1, -4), path.join(OUT, f)]);
    }
  }
  await sleep(5000);
  const L = await launch({ profile: fs.mkdtempSync(path.join(os.tmpdir(), "stills-prof-")), port: PORT, gpu: true });
  const files = [];
  try {
    const { page } = await newPage(L.browser);
    await page.goto(base + "/?freeze=5000&seed=1&loader=skip", { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector("[data-zone]"), null, { timeout: 60000 });
    await sleep(4000);
    const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const go = async (y, rest = 2500) => {
      // in steps of 600 px so that every zone gets its turn, like a scroll
      let cur = await page.evaluate(() => scrollY);
      const dir = y >= cur ? 1 : -1;
      while (Math.abs(y - cur) > 1) { cur = dir > 0 ? Math.min(y, cur + 600) : Math.max(y, cur - 600); await page.evaluate((yy) => window.scrollTo(0, yy), cur); await sleep(250); }
      await sleep(rest);
    };
    const shot = async (name) => { const f = path.join(OUT, `${tag}-${name}.png`); await page.screenshot({ path: f }); files.push([name, f]); };
    for (const p of DOWN) { const y = p === "max" ? max : p; await go(y); await shot(`down-${y}`); }
    await sleep(40000);
    for (const y of UP) { await go(y); await shot(`up-${y}`); }
  } finally { await L.close(); }
  return files.sort((x, y) => (x[0] < y[0] ? -1 : 1));
}
async function diff(fa, fb) {
  for (let i = 0; i < fa.length; i++) {
    const a = await sharp(fa[i][1]).raw().toBuffer({ resolveWithObject: true });
    const b = await sharp(fb[i][1]).raw().toBuffer({ resolveWithObject: true });
    let n1 = 0, n8 = 0, mx = 0; const ch = a.info.channels;
    for (let k = 0; k < a.data.length; k += ch) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.data[k + c] - b.data[k + c])); if (d > 1) n1++; if (d > 8) n8++; if (d > mx) mx = d; }
    console.log(`  ${fa[i][0].padEnd(14)} >1/255: ${String(n1).padStart(8)}  >8/255: ${String(n8).padStart(7)}  max ${mx}`);
  }
}
const fa = await capture(A, "a"); const fa2 = await capture(A2, "a2"); const fb = await capture(B, "b");
console.log("A against A (noise):"); await diff(fa, fa2);
console.log("A against B:"); await diff(fa, fb);
