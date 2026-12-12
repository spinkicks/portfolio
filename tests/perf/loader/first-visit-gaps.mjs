// What stops frames on a first visit (fresh browser profile): every gap between frames longer than 100 ms
//   (a) from navigation to 5 s after the loader has gone, the page at rest, and
//   (b) during one first scroll from the top, through the wave sweep, into the monolith, and until the page is still again.
// Usage (the site must already be served; headless Chrome with the real GPU, 1440x844 at DPR 2):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> node tests/perf/loader/first-visit-gaps.mjs
// Env: EXTRA="&tier=software" (appended to the URL), PHONE=1 (412x915 at DPR 2.625), TO_VH (scroll target in viewport
// heights, default 2.2). The scroll is real wheel input (CDP), a 40 px wheel delta every 16 ms until the page reaches the target. Gaps are printed as
// "start+length" in ms since navigation (rest phase) or since the scroll began (scroll phase), with the long
// animation frames that overlap them. Closes only the Chrome it started.
// Env: CDP_PORT (default 9380): the browser's debugging port. Two runs at once need different ports, or both attach to the same browser.
const libUrl = new URL("../scroll/lib.mjs", import.meta.url).href;
const { launch, newPage, BASE, sleep } = await import(libUrl);
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fvg-"));
const b = await launch({ profile, port: Number(process.env.CDP_PORT ?? 9380) });
try {
  const { page, cdp } = await newPage(b.browser, process.env.PHONE ? { w: 412, h: 915, dsf: 2.625 } : {});
  await page.addInitScript(() => {
    const log = { frames: 0, gaps: [], goneAt: undefined, mark: null };
    window.__fv = log;
    let prev = null;
    const tick = (now) => {
      log.frames++;
      if (prev !== null && now - prev > 100) log.gaps.push([Math.round(prev), Math.round(now - prev)]);
      prev = now;
      if (!document.querySelector("[data-loader]") && log.goneAt === undefined && log.frames > 30) log.goneAt = Math.round(now);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto(BASE + "/?notice=none" + (process.env.EXTRA ?? ""), { waitUntil: "commit" });
  await page.waitForFunction(() => window.__fv && window.__fv.goneAt !== undefined, null, { timeout: 90000 });
  const gone = await page.evaluate(() => window.__fv.goneAt);
  await sleep(5000);
  const rest = await page.evaluate(() => ({
    gaps: window.__fv.gaps.slice(), now: Math.round(performance.now()), frames: window.__fv.frames,
    loaf: performance.getEntriesByType("long-animation-frame").map((e) => [Math.round(e.startTime), Math.round(e.duration), Math.round(e.blockingDuration)]),
  }));
  console.log("loader gone at", gone, "ms; rest phase ends at", rest.now, "ms; frames", rest.frames);
  console.log("REST gaps (start+len, ms since navigation):", rest.gaps.map((g) => g.join("+")).join(" ") || "none");
  console.log("REST long animation frames (start, duration, blocking):", rest.loaf.map((l) => l.join("/")).join(" ") || "none");

  // (b) one first scroll
  const vh = await page.evaluate(() => window.innerHeight);
  const total = Math.round(vh * Number(process.env.TO_VH ?? 2.2));
  await page.evaluate(() => { window.__fv.gaps.length = 0; window.__fv.mark = performance.now(); });
  // The damper maps a wheel delta to about 0.37 px of scroll, so send until the page has reached the target.
  for (let n = 0; n < 1500; n++) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 422, deltaX: 0, deltaY: 40 });
    await sleep(16);
    if (n % 10 === 9 && (await page.evaluate(() => window.scrollY)) >= total) break;
  }
  // The scroll damper keeps moving after the last wheel event: wait until the page has been still for 1 s.
  for (let still = 0, last = -1, i = 0; still < 1000 && i < 200; i++) {
    await sleep(100);
    const y = await page.evaluate(() => Math.round(window.scrollY));
    still = y === last ? still + 100 : 0;
    last = y;
  }
  const sc = await page.evaluate(() => ({
    mark: window.__fv.mark, y: Math.round(window.scrollY),
    gaps: window.__fv.gaps.map(([s, l]) => [Math.round(s - window.__fv.mark), l]),
    loaf: performance.getEntriesByType("long-animation-frame").filter((e) => e.startTime >= window.__fv.mark).map((e) => [Math.round(e.startTime - window.__fv.mark), Math.round(e.duration), Math.round(e.blockingDuration)]),
  }));
  console.log(`SCROLL (to y=${sc.y}px, target ${total}px) gaps (start+len, ms since the scroll began):`, sc.gaps.map((g) => g.join("+")).join(" ") || "none");
  console.log("SCROLL long animation frames (start, duration, blocking):", sc.loaf.map((l) => l.join("/")).join(" ") || "none");
} finally {
  await b.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
