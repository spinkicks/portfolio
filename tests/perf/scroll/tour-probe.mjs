// One visit with the loader, recording what the prewarm tour does: its marks, the frame gaps during it and after the counter reads 60,
// the scroll positions it visits, what the loader shows meanwhile (counter, picture, cover opacity), and every network request that
// starts while it runs (url, type, transferred bytes).
// Usage (site served): REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9397 node tests/perf/scroll/tour-probe.mjs
//          [--query "&prewarm=off"] [--profile DIR (default a fresh one)] [--phone 1] [--out FILE.json] [--tail 3000]
// Prints a summary and writes the full record to --out. Closes only the Chrome it starts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, newPage, BASE, sleep } from "./lib.mjs";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const QUERY = arg("query", "");
const PHONE = arg("phone", "0") === "1";
const TAIL = Number(arg("tail", "3000"));
const OUTFILE = arg("out", "");
const profile = arg("profile", fs.mkdtempSync(path.join(os.tmpdir(), "tprobe-prof-")));
const L = await launch({ profile, port: Number(process.env.CDP_PORT ?? 9397), gpu: true });
try {
  const { page, cdp } = await newPage(L.browser, PHONE ? { w: 412, h: 915, dsf: 2.625 } : {});
  await page.addInitScript(() => {
    const R = (window.__tp = { frames: [], ys: [], shows: [], pics: [], t0: performance.now() });
    {
      const seen = new Set();
      const watch = () => { const root = document.querySelector("[data-loader]"); if (!root || seen.has(root)) return !!root; seen.add(root); new MutationObserver((recs) => { for (const r of recs) { const el = r.target; if (el.getAttribute("data-on") === "true") R.pics.push([Math.round(performance.now() * 10) / 10, [...(el.parentElement?.children ?? [])].indexOf(el)]); } }).observe(root, { attributes: true, attributeFilter: ["data-on"], subtree: true }); return true; };
      const iv = setInterval(() => { if (watch()) clearInterval(iv); }, 1);
    }
    let prev = null;
    const tick = (now) => {
      if (prev !== null) R.frames.push([Math.round(prev * 10) / 10, Math.round((now - prev) * 10) / 10]);
      prev = now;
      const y = Math.round(scrollY);
      if (R.ys.length === 0 || R.ys[R.ys.length - 1][1] !== y) R.ys.push([Math.round(now), y]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setInterval(() => {
      const c = document.querySelector("[data-counter]")?.textContent ?? "";
      const pic = [...document.querySelectorAll("[data-pic]")].findIndex((p) => p.getAttribute("data-on") === "true");
      const root = document.querySelector("[data-loader]");
      R.shows.push([Math.round(performance.now()), c, pic, root ? root.style.opacity || "1" : "-", root ? root.getAttribute("data-loader-phase") : "-"]);
    }, 100);
  });
  const reqs = new Map();
  await cdp.send("Network.enable");
  cdp.on("Network.requestWillBeSent", (e) => { reqs.set(e.requestId, { url: e.request.url, type: e.type, wall: e.wallTime * 1000, bytes: 0 }); });
  cdp.on("Network.loadingFinished", (e) => { const r = reqs.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
  await page.goto(BASE + "/?notice=none" + QUERY, { waitUntil: "commit" });
  await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 && !document.querySelector("[data-loader]"), null, { timeout: 240000, polling: 100 });
  await sleep(TAIL);
  const rec = await page.evaluate(() => ({
    origin: performance.timeOrigin,
    marks: performance.getEntriesByType("mark").filter((m) => /^(loader:|prewarm:)/.test(m.name)).map((m) => [m.name, Math.round(m.startTime)]),
    frames: window.__tp.frames, ys: window.__tp.ys, shows: window.__tp.shows, pics: window.__tp.pics, finalY: scrollY,
  }));
  const mk = Object.fromEntries(rec.marks);
  const during = (t) => mk["prewarm:start"] !== undefined && t >= mk["prewarm:start"] && t <= (mk["prewarm:end"] ?? mk["loader:end"]);
  const gaps = rec.frames.filter((f) => f[1] > 50).map((f) => ({ at: f[0], ms: f[1], phase: f[0] < (mk["prewarm:start"] ?? 1e12) ? "before tour" : f[0] <= (mk["prewarm:end"] ?? 0) ? "tour" : f[0] < (mk["loader:sixty"] ?? 1e12) ? "tour end to sixty" : f[0] <= (mk["loader:end"] ?? 1e12) ? "reveal" : "after loader" }));
  const tourFrames = rec.frames.filter((f) => during(f[0]));
  const toms = (r) => { const wall = r.wall - rec.origin; return Math.round(wall); };
  const tourReqs = [...reqs.values()].filter((r) => during(toms(r))).map((r) => ({ url: r.url.replace(BASE, ""), type: r.type, bytes: r.bytes }));
  const sum = {
    marks: mk,
    tourMs: mk["prewarm:end"] !== undefined ? mk["prewarm:end"] - mk["prewarm:start"] : null,
    homeToEndMs: mk["prewarm:end"] !== undefined && mk["prewarm:home"] !== undefined ? mk["prewarm:end"] - mk["prewarm:home"] : null,
    sixtyToEnd: mk["loader:end"] - mk["loader:sixty"],
    endToSixtyOfTour: mk["loader:sixty"] !== undefined && mk["prewarm:end"] !== undefined ? mk["loader:sixty"] - mk["prewarm:end"] : null,
    gapsOver50: gaps,
    tourFrames: tourFrames.length,
    tourFramesOver16_7: tourFrames.filter((f) => f[1] > 16.7).length,
    tourFramesOver33: tourFrames.filter((f) => f[1] > 33.4).length,
    tourWorstFrame: Math.max(0, ...tourFrames.map((f) => f[1])),
    scrollMax: Math.max(0, ...rec.ys.map((p) => p[1])),
    scrollStops: rec.ys.length,
    finalY: rec.finalY,
    // Picture slots as shown: [picture index, start ms, how long it stayed ms]; the last one is the Hero background taking the cut.
    pictureSlots: rec.pics.map((p, i) => [p[1], Math.round(p[0]), i + 1 < rec.pics.length ? Math.round(rec.pics[i + 1][0] - p[0]) : (mk["loader:cut"] !== undefined ? Math.round(mk["loader:cut"] - p[0]) : null)]),
    pictureSlotsDuringTour: rec.pics.map((p, i) => [p[1], Math.round(p[0]), i + 1 < rec.pics.length ? Math.round(rec.pics[i + 1][0] - p[0]) : null]).filter((x) => during(x[1])),
    cutMinusSixty: mk["loader:cut"] - mk["loader:sixty"], endMinusCut: mk["loader:end"] - mk["loader:cut"],
    tourRequests: tourReqs.length,
    tourBytes: tourReqs.reduce((a, r) => a + r.bytes, 0),
  };
  console.log(JSON.stringify(sum, null, 1));
  if (OUTFILE) fs.writeFileSync(OUTFILE, JSON.stringify({ sum, tourReqs, ys: rec.ys, shows: rec.shows.filter((s) => during(s[0])), frames: rec.frames }));
} finally { await L.close(); }
