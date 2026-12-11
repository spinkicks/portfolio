// Samples the page every 200 px and prints which [data-zone] elements intersect the viewport at each scroll position.
// Usage: node tests/perf/scroll/zonemap.mjs   (site served on 8433; opens a headless Chrome, closes it at the end)
// Used to fix the zone scroll ranges listed in an_instr2.mjs.
import { launch, newPage, BASE, sleep } from "./lib.mjs";
import fs from "node:fs";
import os from "node:os";
const L = await launch({ profile: os.tmpdir() + "/scroll-diag/profile", port: 9334 });
const { page } = await newPage(L.browser);
await page.goto(BASE + "/", { waitUntil: "commit" });
await page.waitForFunction(() => !document.querySelector("[data-entry-curtain]") && document.querySelector("[data-zone]"), null, { timeout: 30000 });
await sleep(2500);
const rows = await page.evaluate(async () => {
  const out = []; const max = document.documentElement.scrollHeight - innerHeight;
  for (let y = 0; y <= max; y += 200) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120));
    out.push([y, [...document.querySelectorAll("[data-zone]")].map(e => { const r = e.getBoundingClientRect(); return [e.dataset.zone, Math.round(r.top), Math.round(r.bottom)]; }).filter(z => z[2] > 0 && z[1] < innerHeight)]); }
  return out; });
for (const [y, z] of rows) console.log(y, z.map(a => `${a[0]}[${a[1]},${a[2]}]`).join(" "));
await L.close();
