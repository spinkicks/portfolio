// Bundle and asset budgets for Studio v3 (task P0-09). Run by `npm run perf:budget`.
//
//   node tests/guards/budget.mjs                     check the build in .next against the budgets
//   node tests/guards/budget.mjs --write             rewrite the measured values and LOWER budgets
//                                                    that now have more than 5% headroom; adds new
//                                                    items, drops items that no longer exist
//   node tests/guards/budget.mjs --write --raise <id>[,<id>...]
//                                                    also raise the named items (see "$rule" in
//                                                    the budget file for who may do this)
//   --next-dir <dir>                                 measure another copy of a build's .next
//
// Needs an existing production build: build it through `npm run gates` (for example
// `npm run gates -- "npm run perf:budget"`), never with a bare `npm run build`.
// Exit codes: 0 within budget, 1 over budget or a measurement problem, 2 no build.
//
// Sizes are gzip -9 (node:zlib level 9) of each JavaScript file, the method of
// docs/perf/proofs/P0-03.md. Chunk names are content hashes, so every chunk is
// found by a marker string stored in docs/perf/baseline/budgets.json, never by name.
//
// Plain Node ESM, no dependencies.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const REPO_ROOT = path.resolve(path.dirname(process.argv[1]), "..", "..");
const BUDGET_FILE = path.join(REPO_ROOT, "docs", "perf", "baseline", "budgets.json");
const BUDGET_REL = "docs/perf/baseline/budgets.json";
const HEADROOM = 1.05;
const ROUND = 1024;

/** Source files whose string literals name the public/ assets Studio loads. */
const ASSET_SOURCE_DIR = "app/components/studio";
const ASSET_SOURCE_SKIP = "app/components/studio/archive";

// ---------------------------------------------------------------------------
// Arguments

function parseArgs(argv) {
  const args = { write: false, raise: new Set(), nextDir: path.join(REPO_ROOT, ".next") };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--write") args.write = true;
    else if (a === "--raise") {
      for (const id of (argv[++i] ?? "").split(",")) if (id) args.raise.add(id);
    }
    else if (a === "--next-dir") args.nextDir = path.resolve(argv[++i] ?? "");
    else throw new Error(`unknown argument ${a}`);
  }
  if (args.raise.size > 0 && !args.write) throw new Error("--raise needs --write");
  return args;
}

// ---------------------------------------------------------------------------
// Helpers

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const posix = (p) => p.split(path.sep).join("/");
const budgetOf = (measured) => Math.ceil((measured * HEADROOM) / ROUND) * ROUND;

function walk(dir, filter, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, filter, out);
    else if (filter(abs)) out.push(abs);
  }
  return out;
}

const gzipCache = new Map();
function gz(abs) {
  if (!gzipCache.has(abs)) gzipCache.set(abs, zlib.gzipSync(fs.readFileSync(abs), { level: 9 }).length);
  return gzipCache.get(abs);
}

/** A marker is a string, or { marker: string | string[] (all must occur), chunks: expected count (default 1) }. */
function markerSpec(spec) {
  if (typeof spec === "string") return { strings: [spec], chunks: 1 };
  const strings = Array.isArray(spec.marker) ? spec.marker : [spec.marker];
  return { strings, chunks: Number.isInteger(spec.chunks) ? spec.chunks : 1 };
}

const fmt = (n) => (n === null || n === undefined ? "-" : n.toLocaleString("en-US"));

// ---------------------------------------------------------------------------
// Image headers

/** { width, height } from a PNG, JPEG or WebP header, or null for other files. */
export function imageSize(buf) {
  // PNG: signature, then the IHDR chunk.
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString("ascii", 12, 16) === "IHDR") {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // JPEG: walk the segments to the first SOFn (not DHT C4, JPG C8, DAC CC).
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      const length = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      i += 2 + length;
    }
    return null;
  }
  // WebP: RIFF container with a VP8, VP8L or VP8X first chunk.
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8 ") {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === "VP8L") {
      const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24];
      return {
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
      };
    }
    if (chunk === "VP8X") {
      return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Measurement

/** Initial JS of `/`: the `<script src="/_next/static/…">` chunks of the prerendered page. */
function initialChunks(nextDir) {
  const html = path.join(nextDir, "server", "app", "index.html");
  if (fs.existsSync(html)) {
    const text = fs.readFileSync(html, "utf8");
    const srcs = [];
    for (const m of text.matchAll(/<script\b[^>]*\bsrc="\/_next\/(static\/[^"?#]+\.js)[^"]*"/g)) {
      if (!srcs.includes(m[1])) srcs.push(m[1]);
    }
    return { source: "server/app/index.html", files: srcs.map((s) => path.join(nextDir, ...s.split("/"))) };
  }
  // Fallback: the route's client reference manifest plus the root main files.
  const manifest = path.join(nextDir, "server", "app", "page_client-reference-manifest.js");
  if (fs.existsSync(manifest)) {
    const files = new Set();
    for (const m of fs.readFileSync(manifest, "utf8").matchAll(/"(static\/chunks\/[^"]+\.js)"/g)) files.add(m[1]);
    const build = path.join(nextDir, "build-manifest.json");
    if (fs.existsSync(build)) {
      for (const f of JSON.parse(fs.readFileSync(build, "utf8")).rootMainFiles ?? []) files.add(f);
    }
    return {
      source: "server/app/page_client-reference-manifest.js",
      files: [...files].sort(byCodePoint).map((s) => path.join(nextDir, ...s.split("/"))),
    };
  }
  throw new Error("neither server/app/index.html nor server/app/page_client-reference-manifest.js exists in the build");
}

/** public/ files named by a string literal in non-archive Studio code (studioData.ts included). */
function referencedAssets() {
  const sources = walk(path.join(REPO_ROOT, ASSET_SOURCE_DIR), (abs) => {
    const rel = posix(path.relative(REPO_ROOT, abs));
    return /\.(ts|tsx)$/.test(rel) && !rel.startsWith(`${ASSET_SOURCE_SKIP}/`);
  });
  const found = new Set();
  for (const file of sources) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/["'`](\/[A-Za-z0-9_\-./]+)["'`?#]/g)) {
      const abs = path.join(REPO_ROOT, "public", ...m[1].slice(1).split("/"));
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) found.add(`public${m[1]}`);
    }
  }
  return [...found].sort(byCodePoint);
}

function measure(nextDir, config) {
  const problems = [];
  const staticDir = path.join(nextDir, "static");
  const chunks = walk(staticDir, (abs) => abs.endsWith(".js")).sort(byCodePoint);
  const texts = new Map(chunks.map((abs) => [abs, fs.readFileSync(abs, "latin1")]));
  const rel = (abs) => posix(path.relative(nextDir, abs));

  const initial = initialChunks(nextDir);
  for (const f of initial.files) if (!texts.has(f)) problems.push(`initial chunk ${rel(f)} is not in static/`);
  const initialSet = new Set(initial.files);

  const js = {};
  const where = {};
  js.initial = initial.files.reduce((sum, f) => sum + (texts.has(f) ? gz(f) : 0), 0);
  where.initial = `${initial.files.length} chunks`;

  // Marker items: the chunks containing every string of the marker; their count
  // must be exactly the expected one (Turbopack emits one entry chunk per
  // `new Worker(new URL(...))` site, plus a main-thread copy for fallback engines).
  const markerChunks = new Map();
  const find = (id, spec, kind) => {
    const { strings, chunks: expected } = markerSpec(spec);
    const hits = chunks.filter((abs) => strings.every((s) => texts.get(abs).includes(s)));
    if (hits.length !== expected) {
      problems.push(
        `${kind} marker for ${id} (${JSON.stringify(strings)}) is in ${hits.length} chunks${hits.length ? ` (${hits.map(rel).join(", ")})` : ""}; expected ${expected}. Choose a new marker in ${BUDGET_REL}`
      );
      return null;
    }
    js[id] = hits.reduce((sum, f) => sum + gz(f), 0);
    where[id] = hits.map(rel).join(" + ");
    return hits;
  };
  for (const [id, spec] of Object.entries(config.markers ?? {})) {
    const hits = find(id, spec, "chunk");
    if (hits) markerChunks.set(id, hits);
  }

  // Modules that load only on demand must stay out of initial JS.
  for (const [id, spec] of Object.entries(config.onDemand ?? {})) {
    const { strings } = markerSpec(spec);
    const inInitial = initial.files.filter((f) => strings.every((s) => texts.get(f)?.includes(s)));
    if (inInitial.length > 0) {
      problems.push(
        `${id} (marker ${JSON.stringify(strings)}) is in initial JS (${inInitial.map(rel).join(", ")}); it must only be reached through a dynamic import()`
      );
    }
    find(id, spec, "on-demand");
  }

  // Worker entry chunks, P0-03 method: chunks containing both strings.
  const workerEntries = chunks.filter((abs) => {
    const t = texts.get(abs);
    return t.includes("onmessage") && t.includes("WorkerGlobalScope");
  });
  js["worker-entry-total"] = workerEntries.reduce((s, f) => s + gz(f), 0);
  where["worker-entry-total"] = `${workerEntries.length} chunks`;

  // Studio total: initial, every marker chunk (workers, three.js) and every worker entry chunk.
  const studio = new Set([...initialSet, ...[...markerChunks.values()].flat(), ...workerEntries]);
  js["studio-total"] = [...studio].reduce((s, f) => s + gz(f), 0);
  where["studio-total"] = `${studio.size} chunks`;

  js["all-static-js"] = chunks.reduce((s, f) => s + gz(f), 0);
  where["all-static-js"] = `${chunks.length} files`;

  const assets = {};
  for (const id of referencedAssets()) {
    const buf = fs.readFileSync(path.join(REPO_ROOT, ...id.split("/")));
    const size = imageSize(buf);
    assets[id] = { bytes: buf.length, ...(size ?? {}) };
  }

  return { js, where, assets, initialSource: initial.source, problems };
}

// ---------------------------------------------------------------------------
// Compare, print, write

function compare(config, m) {
  const failures = [];
  const notes = [];
  const rows = [];
  const budgets = config.js ?? {};
  for (const id of Object.keys(m.js)) {
    const entry = budgets[id];
    const measured = m.js[id];
    if (!entry) {
      failures.push(`${id}: no budget in ${BUDGET_REL} (add it with --write; list it in the proof)`);
      rows.push([id, measured, null, m.where[id]]);
      continue;
    }
    if (measured > entry.budget) failures.push(`${id}: ${fmt(measured)} B gz exceeds the budget ${fmt(entry.budget)} B`);
    rows.push([id, measured, entry.budget, m.where[id]]);
  }
  for (const id of Object.keys(budgets)) if (!(id in m.js)) notes.push(`${id}: budgeted but not measured (marker problem or removed)`);

  const assetBudgets = config.assets ?? {};
  for (const [id, a] of Object.entries(m.assets)) {
    const entry = assetBudgets[id];
    if (!entry) {
      failures.push(`${id}: referenced by Studio code but has no budget (add it with --write; list it in the proof)`);
      rows.push([id, a.bytes, null, dims(a)]);
      continue;
    }
    if (a.bytes > entry.bytes) failures.push(`${id}: ${fmt(a.bytes)} B exceeds the budget ${fmt(entry.bytes)} B`);
    if (entry.width !== undefined && (a.width !== entry.width || a.height !== entry.height)) {
      failures.push(`${id}: pixel size ${dims(a)} differs from the recorded ${dims(entry)} (a resized asset must be reviewed; R3)`);
    }
    rows.push([id, a.bytes, entry.bytes, dims(a)]);
  }
  for (const id of Object.keys(assetBudgets)) if (!(id in m.assets)) notes.push(`${id}: budgeted but no longer referenced by Studio code`);
  if (config.initialSource && config.initialSource !== m.initialSource) {
    failures.push(`initial JS source changed: ${m.initialSource} (budget file says ${config.initialSource})`);
  }
  return { failures, notes, rows };
}

function dims(a) {
  return a.width ? `${a.width}x${a.height}` : "";
}

function printTable(rows) {
  const header = ["item", "measured (B)", "budget (B)", "headroom", "detail"];
  const body = rows.map(([id, measured, budget, detail]) => [
    id,
    fmt(measured),
    fmt(budget),
    budget ? `${fmt(budget - measured)} (${(((budget - measured) / budget) * 100).toFixed(1)}%)` : "-",
    detail ?? "",
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => (i === 0 || i === 4 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join("  ");
  console.log(line(header));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of body) console.log(line(r));
}

/** New budget entry: lowered to measured+5% when that is lower; raised only when named. */
function nextBudget(old, measured, id, raise, log) {
  const fresh = budgetOf(measured);
  if (old === undefined) {
    log.push(`NEW ${id}: budget ${fmt(fresh)}`);
    return fresh;
  }
  if (fresh <= old) {
    if (fresh < old) log.push(`lowered ${id}: ${fmt(old)} -> ${fmt(fresh)}`);
    return fresh;
  }
  if (measured <= old) return old;
  if (raise.has(id)) {
    log.push(`RAISED ${id}: ${fmt(old)} -> ${fmt(fresh)}`);
    return fresh;
  }
  log.push(`kept ${id}: measured ${fmt(measured)} is over ${fmt(old)}; not raised (needs --raise ${id})`);
  return old;
}

function write(config, m, raise) {
  const log = [];
  const sortedObject = (obj) => Object.fromEntries(Object.keys(obj).sort(byCodePoint).map((k) => [k, obj[k]]));
  const js = {};
  for (const id of Object.keys(m.js)) {
    js[id] = { measured: m.js[id], budget: nextBudget(config.js?.[id]?.budget, m.js[id], id, raise, log) };
  }
  for (const id of Object.keys(config.js ?? {})) if (!(id in js)) log.push(`dropped ${id}`);
  const assets = {};
  for (const [id, a] of Object.entries(m.assets)) {
    const old = config.assets?.[id];
    const entry = { measured: a.bytes, bytes: nextBudget(old?.bytes, a.bytes, id, raise, log) };
    if (a.width) {
      if (old?.width !== undefined && (old.width !== a.width || old.height !== a.height) && !raise.has(id)) {
        log.push(`kept ${id}: pixel size ${dims(a)} differs from ${dims(old)}; not changed (needs --raise ${id})`);
        entry.width = old.width;
        entry.height = old.height;
      } else {
        entry.width = a.width;
        entry.height = a.height;
      }
    }
    assets[id] = entry;
  }
  for (const id of Object.keys(config.assets ?? {})) if (!(id in assets)) log.push(`dropped ${id}`);
  for (const id of raise) if (!(id in js) && !(id in assets)) log.push(`--raise ${id}: no such item`);

  const out = {
    $rule: config.$rule,
    $method: config.$method,
    initialSource: m.initialSource,
    markers: sortedObject(config.markers ?? {}),
    onDemand: sortedObject(config.onDemand ?? {}),
    js: sortedObject(js),
    assets: sortedObject(assets),
  };
  fs.writeFileSync(BUDGET_FILE, `${JSON.stringify(out, null, 2)}\n`);
  for (const l of log) console.log(`[budget] ${l}`);
  console.log(`[budget] wrote ${BUDGET_REL}`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(path.join(args.nextDir, "BUILD_ID"))) {
    console.error(
      `[budget] no production build at ${args.nextDir} (BUILD_ID missing). Build through the machine lock, e.g. npm run gates -- "npm run perf:budget".`
    );
    return 2;
  }
  if (!fs.existsSync(BUDGET_FILE)) {
    console.error(`[budget] ${BUDGET_REL} is missing`);
    return 1;
  }
  const config = JSON.parse(fs.readFileSync(BUDGET_FILE, "utf8"));
  const m = measure(args.nextDir, config);
  for (const p of m.problems) console.error(`[budget] ${p}`);

  if (args.write) {
    if (m.problems.length > 0) {
      console.error("[budget] not written: fix the problems above first");
      return 1;
    }
    write(config, m, args.raise);
    return 0;
  }

  const { failures, notes, rows } = compare(config, m);
  console.log(`[budget] initial JS source: ${m.initialSource}; gzip -9; budgets from ${BUDGET_REL}\n`);
  printTable(rows);
  for (const n of notes) console.log(`[budget] note: ${n}`);
  for (const f of failures) console.error(`[budget] OVER: ${f}`);
  if (failures.length > 0 || m.problems.length > 0) {
    console.error(`[budget] FAILED (${failures.length + m.problems.length} problems)`);
    return 1;
  }
  console.log("[budget] all items within budget");
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`[budget] ${error.stack ?? error}`);
  process.exitCode = 1;
}
