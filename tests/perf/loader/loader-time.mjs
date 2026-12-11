// Times the loader on a first visit (fresh browser profile) and on a repeat visit (same profile, reload).
// Prints, per visit: the loader's marks (start, sixty, cut, expand-start, end), when each readiness item
// finished, when readiness was complete, counter milestones, the number of frames, every gap between
// frames longer than 100 ms (start+length, in ms since navigation), and long animation frames.
// A healthy reveal: "end" about 1.55 s after "sixty", and no frame gap after "sixty".
// Usage (the site must already be served; headless Chrome with the real GPU):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> node tests/perf/loader/loader-time.mjs
// Env: ONLY_FIRST=1 (first visit only), EXTRA="&without=koi,terrarium" (appended to the URL).
// Pass "headed" as the last argument for a visible window. Closes only the Chrome it started.
const libUrl = new URL("../scroll/lib.mjs", import.meta.url).href;
const headed = process.argv.includes("headed");
const { launch, newPage, BASE, sleep } = await import(libUrl);
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "loader-time-"));
const b = await launch({ profile, port: 9377, headed });
const out = [];
try {
  const { page } = await newPage(b.browser, headed ? { w: 1440, h: 822, dsf: 2 } : {});
  await page.addInitScript(() => {
    const log = { items: {}, counter: [], frames: 0, firstFrame: null, gaps: [] }; let prev = null;
    window.__lt = log;
    let last = "";
    const tick = (now) => {
      log.frames++; if (prev !== null && now - prev > 100) log.gaps.push(Math.round(prev) + "+" + Math.round(now - prev)); prev = now;
      if (log.firstFrame === null) log.firstFrame = Math.round(now);
      const c = document.querySelector("[data-counter]")?.textContent ?? "";
      if (c && c !== last) {
        last = c;
        if (Number(c) % 10 === 0 || Number(c) === 59) log.counter.push(c + "@" + Math.round(now));
      }
      try {
        const snap = window.__loader?.snapshot?.();
        if (snap) {
          for (const it of snap.items) {
            if (it.status !== "pending" && it.status !== "open" && !(it.id in log.items) && it.fraction >= 1) {
              log.items[it.id] = Math.round(now) + (it.status === "done" ? "" : " (" + it.status + ")");
            }
          }
          if (snap.ready && log.readyAt === undefined) log.readyAt = Math.round(now);
        }
      } catch {}
      if (document.querySelector("[data-loader]") || log.frames < 30) requestAnimationFrame(tick);
      else log.goneAt = Math.round(now);
    };
    requestAnimationFrame(tick);
  });
  for (const label of (process.env.ONLY_FIRST ? ["first visit"] : ["first visit", "repeat visit"])) {
    const t0 = Date.now();
    await page.goto(BASE + "/?notice=none" + (process.env.EXTRA ?? ""), { waitUntil: "commit" });
    await page.waitForFunction(() => window.__lt && window.__lt.goneAt !== undefined, null, { timeout: 90000 });
    const res = await page.evaluate(() => ({
      form: document.documentElement.outerHTML.length > 0 ? window.__loader?.form : null,
      marks: performance.getEntriesByType("mark").filter((m) => m.name.startsWith("loader:")).map((m) => m.name.slice(7) + "@" + Math.round(m.startTime)),
      items: window.__lt.items,
      readyAt: window.__lt.readyAt,
      counter: window.__lt.counter,
      frames: window.__lt.frames, gaps: window.__lt.gaps,
      goneAt: window.__lt.goneAt,
      loaf: (performance.getEntriesByType("long-animation-frame") || []).map((e) => Math.round(e.startTime) + "+" + Math.round(e.duration)).slice(0, 14),
      nav: (() => { const n = performance.getEntriesByType("navigation")[0]; return n ? { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), transfer: n.transferSize } : null; })(),
      fcp: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1),
    }));
    out.push({ label, wallMs: Date.now() - t0, ...res });
    await sleep(1500);
  }
} finally {
  await b.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(JSON.stringify(out, null, 1));
