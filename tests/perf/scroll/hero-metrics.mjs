// Two numbers for the Hero cover work: (1) compositor layers that draw content with the Hero covered (scroll to Y positions below
// the Hero, read the layer tree), (2) components React re-renders when the Hero pause flag flips (scroll across y ~ 827 to 1000).
// Usage: REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9401 node tests/perf/scroll/hero-metrics.mjs [--ys 3000,6500] [--query "?loader=skip"] [--css "<rules>"] [--upfrom 3000]
// Headless Chrome with the real GPU, 1440x844 at DPR 2. Prints one JSON line. Closes only the Chrome it started.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, newPage, BASE, sleep } from "./lib.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const YS = arg("ys", "3000,6500").split(",").map(Number);
const QUERY = arg("query", "");
const UPFROM = Number(arg("upfrom", "0")); // also measure each y reached from this higher position (the way up), reported as "<y>up"
const CSS = arg("css", ""); // style rules injected after the loader (for trying a variant without a rebuild)
const PORT = Number(process.env.CDP_PORT ?? 9401);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), "hero-metrics-"));

const L = await launch({ profile: PROFILE, port: PORT, gpu: true });
try {
  const { page, cdp } = await newPage(L.browser);
  await page.addInitScript(() => {
    const st = { commits: [], renderers: new Map() };
    window.__reactStat = st;
    const nameOf = (f) => { const t = f.type; if (!t) return null; if (typeof t === "function") return (t.displayName || t.name || "anon") + "|" + t.toString().slice(0, 70).replace(/\s+/g, " "); if (t.$$typeof) { const inner = t.render || t.type; return "wrap:" + (inner ? (inner.displayName || inner.name || "") + "|" + inner.toString().slice(0, 70) : ""); } return null; };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true, isDisabled: false, renderers: st.renderers, supportsFlight: true,
      inject(r) { st.renderers.set(1, r); return 1; },
      checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
      onCommitFiberRoot(id, root) {
        const names = {};
        const walk = (f) => { while (f) { if ((f.flags & 1) && f.tag !== 3) { const n = nameOf(f); if (n) names[n] = (names[n] || 0) + 1; } if (f.child && (f.subtreeFlags & 1)) walk(f.child); f = f.sibling; } };
        try { walk(root.current.child); } catch {}
        st.commits.push({ y: window.scrollY, names });
      },
    };
  });
  await page.goto(BASE + "/" + QUERY, { waitUntil: "commit" });
  await page.waitForFunction(() => performance.getEntriesByName("loader:end").length > 0 || (document.querySelector("[data-zone]") && !document.querySelector("[data-loader]")), null, { timeout: 120000, polling: 100 });
  if (CSS) await page.addStyleTag({ content: CSS });
  await sleep(3000);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const jump = async (y) => { await page.evaluate((yy) => window.scrollTo(0, yy), y); await sleep(1800); };
  // (2) the pause flip: from 600 (Hero running) to 1000 (covered), then back
  await jump(600);
  await page.evaluate(() => { window.__reactStat.commits.length = 0; });
  await jump(1000);
  const down = await page.evaluate(() => window.__reactStat.commits.slice());
  await page.evaluate(() => { window.__reactStat.commits.length = 0; });
  await jump(600);
  const up = await page.evaluate(() => window.__reactStat.commits.slice());
  const count = (cs) => { const m = {}; for (const c of cs) for (const [k, v] of Object.entries(c.names)) m[k] = (m[k] || 0) + v; return { commits: cs.length, components: Object.keys(m).length, renders: Object.values(m).reduce((a, b) => a + b, 0) }; };
  // (1) layers that draw content, Hero covered
  await cdp.send("DOM.enable"); await cdp.send("LayerTree.enable");
  let tree = null;
  cdp.on("LayerTree.layerTreeDidChange", (e) => { if (e.layers) tree = e.layers; });
  const layers = {};
  for (const y of YS) {
    if (y > maxY) continue;
    tree = null;
    await jump(y);
    await cdp.send("LayerTree.disable"); await cdp.send("LayerTree.enable");
    await page.evaluate(() => scrollBy(0, 1)); await sleep(500); await page.evaluate(() => scrollBy(0, -1)); await sleep(900);
    const ls = tree || [];
    layers[y] = { all: ls.length, drawing: ls.filter((l) => l.drawsContent).length };
  }
  for (const y of YS) {
    if (!UPFROM || y >= UPFROM || UPFROM > maxY) continue;
    tree = null;
    await jump(UPFROM); await jump(y);
    await cdp.send("LayerTree.disable"); await cdp.send("LayerTree.enable");
    await page.evaluate(() => scrollBy(0, 1)); await sleep(500); await page.evaluate(() => scrollBy(0, -1)); await sleep(900);
    const ls = tree || [];
    layers[y + "up"] = { all: ls.length, drawing: ls.filter((l) => l.drawsContent).length };
  }
  console.log("RESULT " + JSON.stringify({ query: QUERY, flipDown: count(down), flipUp: count(up), layers }));
} finally { await L.close(); }
