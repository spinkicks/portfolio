// Times the loader on a first visit (fresh browser profile) and on a repeat visit (same profile, reload).
// Prints, per visit: the loader's marks (start, sixty, cut, expand-start, end), when each readiness item
// finished, when readiness was complete, counter milestones, the number of frames, every gap between
// frames longer than 100 ms (start+length, in ms since navigation), and long animation frames.
// A healthy reveal: "end" 1.6 s after "cut" (0.5 s hold, 1.1 s expansion), "cut" at most 0.5 s after "sixty" (the Hero background
// waits for the picture on screen to finish its half second; a single still picture has no wait), and no frame gap after "sixty".
// Usage (the site must already be served; headless Chrome with the real GPU):
//   REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> node tests/perf/loader/loader-time.mjs
// Env: CDP_PORT=<n> (Chrome debugging port, default 9377). ONLY_FIRST=1 (first visit only), EXTRA="&without=koi,terrarium" (appended to the URL).
// Env: PHONE=1 (412x915 at DPR 2.625). Each visit also prints one SUMMARY line: ready, sixty, end, end-sixty, the item that finished last, gaps after sixty.
// Env: CDP_PORT (default 9377): the browser's debugging port. Two runs at once need different ports, or both attach to the same browser.
// Pass "headed" as the last argument for a visible window. Closes only the Chrome it started.
const libUrl = new URL("../scroll/lib.mjs", import.meta.url).href;
const headed = process.argv.includes("headed");
const { launch, newPage, BASE, sleep } = await import(libUrl);
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "loader-time-"));
const b = await launch({ profile, port: Number(process.env.CDP_PORT ?? 9377), headed });
const out = [];
try {
  const { page } = await newPage(b.browser, headed ? { w: 1440, h: 822, dsf: 2 } : process.env.PHONE ? { w: 412, h: 915, dsf: 2.625 } : {});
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
      marks: performance.getEntriesByType("mark").filter((m) => m.name.startsWith("loader:") || m.name.startsWith("prewarm:")).map((m) => (m.name.startsWith("loader:") ? m.name.slice(7) : m.name) + "@" + Math.round(m.startTime)),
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
    {
      const m = Object.fromEntries(res.marks.map((x) => x.split("@")).map(([k, v]) => [k, Number(v)]));
      const last = Object.entries(res.items).map(([k, v]) => [k, parseInt(v)]).sort((a, b) => b[1] - a[1])[0];
      const after = res.gaps.filter((g) => Number(g.split("+")[0]) >= m.sixty - 1);
      const inTour = m["prewarm:start"] === undefined ? [] : res.gaps.filter((g) => { const a = Number(g.split("+")[0]); return a >= m["prewarm:start"] && a <= m["prewarm:end"]; });
      const tour = m["prewarm:start"] === undefined ? "" : ` tour=${Math.round(m["prewarm:end"] - m["prewarm:start"])}ms@${Math.round(m["prewarm:start"])} gapsInTour=[${inTour.join(" ")}]`;
      console.error(`SUMMARY ${label}: ready@${res.readyAt} sixty@${m.sixty} end@${m.end} end-sixty=${Math.round(m.end - m.sixty)} cut-sixty=${Math.round(m.cut - m.sixty)} end-cut=${Math.round(m.end - m.cut)} last=${last?.[0]}@${last?.[1]} gapsAfterSixty=[${after.join(" ")}]${tour}`);
    }
    await sleep(1500);
  }
} finally {
  await b.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(JSON.stringify(out, null, 1));
