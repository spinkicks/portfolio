// Source-map resolver for production chunks. Needs a build made with productionBrowserSourceMaps: true in next.config.ts
// (keep that edit local, never commit it). Reads .next/static/chunks/*.js and the map named at the end of each file.
// Not run directly: imported by an_trace.mjs and lst.mjs. orig(url, line0, col0) -> {src, line, name}; fmt(...) -> text.
// Env: REPO (repo root, default = current directory); NEXT_DIST_DIR (build folder, default .next).
import fs from "node:fs";
import { createRequire } from "node:module";
const REPO = process.env.REPO ?? process.cwd();
const DIST = process.env.NEXT_DIST_DIR || ".next";
const require = createRequire(REPO + "/package.json");
const { TraceMap, originalPositionFor } = require("@jridgewell/trace-mapping");
const cache = new Map();
function load(url) {
  const m = url.match(/\/_next\/(static\/chunks\/[^?#]+)/);
  if (!m) return null;
  if (cache.has(m[1])) return cache.get(m[1]);
  let f = `${REPO}/${DIST}/${m[1]}.map`; try { const js = fs.readFileSync(`${REPO}/${DIST}/${m[1]}`, "utf8"); const mm = js.slice(-200).match(/sourceMappingURL=(\S+)/); if (mm) f = `${REPO}/${DIST}/static/chunks/${mm[1]}`; } catch {}
  let tm = null;
  try { tm = new TraceMap(JSON.parse(fs.readFileSync(f, "utf8"))); } catch {}
  cache.set(m[1], tm); return tm;
}
// line, col 0-based
export function orig(url, line, col) {
  const tm = load(url); if (!tm) return null;
  const p = originalPositionFor(tm, { line: line + 1, column: col });
  if (!p || !p.source) return null;
  return { src: p.source.replace(/^.*?(app\/|node_modules\/)/, "$1").replace(/^.*\/\.\.\/\.\.\//, ""), line: p.line, name: p.name };
}
export function fmt(url, line, col, fn = "") {
  const o = orig(url, line, col);
  return o ? `${o.name || fn || "(anon)"} ${o.src}:${o.line}` : `${fn || "(anon)"} ${url.split("/").pop()}:${line}:${col}`;
}
