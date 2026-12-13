// Control for real-display runs: a nearly empty page in the same visible window as run.mjs --headed 1.
// One small box slides so every frame is presented; the page logs each frame gap of 30 ms or more.
// A stall that also shows here comes from the machine (other programs, Windows idle maintenance), not from the site.
// Usage (from the repo root): node tests/perf/scroll/blank-control.mjs [--seconds 300] [--port 9395] [--profile DIR]
// Prints the frame rate and every gap. Takes over the screen like any headed run.
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const SECONDS = Number(arg("seconds", "300"));
const PAGE = `<!doctype html><body style="margin:0;background:#eef2f5">
<div id="box" style="position:absolute;top:300px;left:0;width:120px;height:120px;background:#5b7a8c;will-change:transform"></div>
<script>
  window.__gaps = []; window.__frames = 0;
  let last = 0; const box = document.getElementById("box");
  const tick = (t) => {
    if (last && t - last >= 30) window.__gaps.push([performance.timeOrigin + last, t - last]);
    last = t; window.__frames++;
    box.style.transform = "translateX(" + (600 + 500 * Math.sin(t / 1500)) + "px)";
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
</script></body>`;

const L = await launch({ profile: arg("profile", path.join(os.tmpdir(), "scroll-diag", "blank-prof")), port: Number(arg("port", "9395")), headed: true });
try {
  const ctx = L.browser.contexts()[0];
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.setContent(PAGE);
  await sleep(3000); // let the window settle before counting
  await page.evaluate(() => { window.__gaps.length = 0; window.__frames = 0; window.__t0 = performance.now(); });
  await sleep(SECONDS * 1000);
  const r = await page.evaluate(() => ({ gaps: window.__gaps, frames: window.__frames, ms: performance.now() - window.__t0, visible: document.visibilityState }));
  const at = (epoch) => new Date(epoch).toISOString().slice(11, 23);
  console.log(`${r.frames} frames in ${(r.ms / 1000).toFixed(0)} s (${(r.frames / (r.ms / 1000)).toFixed(1)} fps), page ${r.visible}`);
  console.log(r.gaps.length ? r.gaps.map(([t, d]) => `${d.toFixed(0)} ms at ${at(t)} UTC`).join("\n") : "no gap of 30 ms or more");
} finally {
  await L.close();
}
