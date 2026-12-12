// Runs gpu-trace.mjs and gpu-links-sum.mjs for several URL variants: per variant and run number, one FRESH-profile run
// (new browser profile, empty GPU shader cache) and then one WARM run on the same profile. Deletes each trace after summarising it.
// Usage (site served): REPO=<repo root> PERF_BASE_URL=http://127.0.0.1:<port> CDP_PORT=9397 \
//          node tests/perf/scroll/gpu-batch.mjs --out DIR --variants "base=,scroll=?prewarm=scroll" [--runs 3] [--start 1] [--css "<rules>"] [--warm 1|0]
// Writes DIR/<variant>-f<k>.rows.json and DIR/<variant>-w<k>.rows.json (read them with gpu-links-agg.mjs and gpu-programs.mjs).
// Variants are label=query (the query string starts with ?). Runs one Chrome at a time, sequentially.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("out", path.join(os.tmpdir(), "gpu-batch"));
const RUNS = Number(arg("runs", "3"));
const START = Number(arg("start", "1")); // first run number (tags are <variant>-f<k>; use --start to add runs later or to interleave variants)
const WARM = arg("warm", "1") === "1";
const CSS = arg("css", "");
const UP = arg("up", "0");
const variants = arg("variants", "base=").split(",").map((v) => { const i = v.indexOf("="); return [v.slice(0, i), v.slice(i + 1)]; });
const here = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(OUT, { recursive: true });
const node = (args) => spawnSync(process.execPath, ["--max-old-space-size=8000", ...args], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", env: process.env });
for (const [label, query] of variants) {
  for (let k = START; k < START + RUNS; k++) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "gpu-batch-prof-"));
    for (const kind of WARM ? ["f", "w"] : ["f"]) {
      const tag = `${label}-${kind}${k}`;
      const t = node([path.join(here, "gpu-trace.mjs"), "--tag", tag, "--profile", profile, "--out", OUT, "--query", query, "--css", CSS, "--up", UP]);
      if (t.status !== 0) { console.log(tag, "trace failed:", (t.stderr || t.stdout).slice(-300)); continue; }
      const s = node([path.join(here, "gpu-links-sum.mjs"), path.join(OUT, tag + ".json"), "0", "--src", "--json", path.join(OUT, tag + ".rows.json")]);
      fs.rmSync(path.join(OUT, tag + ".trace.json"), { force: true });
      console.log(tag, (s.stdout.split("\n").find((l) => l.startsWith("TOTAL")) || s.stderr.slice(-200)).trim());
    }
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
console.log("batch done");
