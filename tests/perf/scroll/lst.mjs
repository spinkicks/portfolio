// Summarise the event listeners saved by: node tests/perf/scroll/run.mjs --mode listeners --tag listeners
// Usage: node tests/perf/scroll/lst.mjs [OUT/listeners.json]   Prints count, target, type, passive flag and source location.
import fs from "node:fs";
import os from "node:os"; import { fmt } from "./sm.mjs";
const r = JSON.parse(fs.readFileSync(process.argv[2] ?? (os.tmpdir() + "/scroll-diag/out/listeners.json"), "utf8"));
const g = {};
for (const l of r.listeners) { const k = `${l.on} ${l.type} passive=${l.passive} cap=${l.capture} ${l.url ? fmt(l.url, l.line, l.col) : "?"}`; g[k] = (g[k] || 0) + 1; }
for (const [k, v] of Object.entries(g).sort()) console.log(v, k);
