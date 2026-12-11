/**
 * Diagnostics overlay (P0-04), shown only with `?perf` (not `?perf=headless`).
 * Loaded on demand by `perfApi.ts` once the registry API is in, so it is never
 * in the initial JS and never requested on a normal visit.
 *
 * Plain DOM in a shadow root (no React, no page CSS in or out). It sends
 * nothing anywhere (decision D23): the report is text the visitor copies.
 *
 * Its own cost, kept off the site's hot paths:
 * - One `setTimeout` tick per second (skipped while the tab is hidden): a
 *   non-blocking `__perf.sync()`, one `snapshot()`, one `getBoundingClientRect`
 *   per `[data-zone]` element and one `elementsFromPoint` at the viewport
 *   center (the only layout reads, never inside a frame, scroll or pointer
 *   callback), and one `innerHTML` write inside the shadow root, whose host
 *   has `contain: content`. The first tick waits for the page's `load` event (1 s at most).
 *   The tick is registered as `perf-overlay:tick` (layer "diagnostics").
 * - A `requestAnimationFrame` loop that only records timestamps for the
 *   refresh estimate, registered as `perf-overlay:raf` (layer "diagnostics")
 *   so it can be subtracted. It runs only while the panel is open; while
 *   minimized it runs one pair of consecutive frames per second.
 * - The worst long animation frame of the last 5 s comes from the registry's
 *   own `PerformanceObserver` (`perfApi.ts`); the overlay adds no observer.
 * - It adds no event listener: its buttons use `onclick` properties, so the
 *   registry's listener counts are unchanged. A hidden tab pauses the rAF and
 *   the tick skips its work.
 */

import type { PerfApi, PerfSnapshot } from "./perfApi";
import { loopProbe, perfState, task } from "./perfProbe";
import { HIST_BUCKETS } from "./perfLoop";
import {
  buildReport,
  contextRows,
  formatReport,
  loopRows,
  nearestRate,
  zoneText,
  readDevice,
  readMemory,
  readSwitches,
  type LoopRow,
  type Pct,
  type ReportEnv,
  type ZoneInfo,
} from "./perfReport";

/** Marker searched for in chunk bodies by `tests/studio/perf-overlay.spec.ts`. */
export const OVERLAY_MARKER = "perf-overlay-v1";

const REFRESH_WINDOW_MS = 2000;
const TICK_MS = 1000;
const DIAGNOSTICS_LAYER = "diagnostics";
/** "Recent": the worst long frame and each loop's longest interval over this window. */
const RECENT_MS = 5000;
const FIRST_TICK_MAX_MS = 1000;

const CSS = `
:host{all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483000;pointer-events:auto;contain:content;
font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;color:#e4ebe7;
-webkit-text-size-adjust:100%;text-size-adjust:100%}
.panel{width:440px;max-width:calc(100vw - 24px);max-height:min(72vh,720px);display:flex;flex-direction:column;
background:rgba(10,14,15,.9);border:1px solid rgba(255,255,255,.1);border-radius:8px;box-sizing:border-box}
.bar{display:flex;gap:6px;align-items:center;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.08)}
.title{flex:1;color:#9fb0a8;letter-spacing:.04em}
button{font:inherit;color:inherit;background:transparent;border:1px solid rgba(255,255,255,.18);border-radius:5px;
padding:3px 8px;cursor:pointer}
button:hover{border-color:rgba(255,255,255,.4)}
.body{overflow:auto;overscroll-behavior:contain;padding:6px 10px 10px;-webkit-overflow-scrolling:touch}
h3{margin:10px 0 3px;font:inherit;font-size:10px;color:#7f948b;letter-spacing:.08em;text-transform:uppercase}
.kv{display:grid;grid-template-columns:auto 1fr;gap:0 10px}
.kv b{font-weight:normal;color:#9fb0a8}
.kv span{overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%}
th{font-weight:normal;color:#7f948b;text-align:right;padding:0 0 0 6px}
td{text-align:right;padding:0 0 0 6px;white-space:nowrap}
th:first-child,td:first-child{text-align:left;padding:0;white-space:normal;overflow-wrap:anywhere}
.off{color:#7f948b}
.note{color:#7f948b}
textarea{width:100%;height:160px;box-sizing:border-box;margin-top:8px;font:inherit;color:inherit;
background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.18);border-radius:5px}
.badge{display:none}
:host(.min) .panel{display:none}
:host(.min) .badge{display:block;background:rgba(10,14,15,.9);border-radius:999px;padding:4px 12px}
@media (max-width:499.98px){
:host{left:0;right:0;bottom:0;font-size:12px}
.panel{width:auto;max-width:none;max-height:45vh;max-height:45svh;border-radius:10px 10px 0 0;border-width:1px 0 0}
h3{font-size:12px}
button{min-width:44px;min-height:44px;padding:0 10px}
:host(.min){left:auto;right:8px;bottom:8px}
:host(.min) .badge{min-height:44px;padding:0 14px}
}
@media (pointer:coarse){button{min-width:44px;min-height:44px;padding:0 10px}:host(.min) .badge{min-height:44px;padding:0 14px}}`;

function esc(s: unknown): string {
  return String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

const fmt = (v: Pct | number | null | undefined) => (v === null || v === undefined ? "–" : String(v));

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function mountPerfOverlay(perf: PerfApi, loafWithin: (windowMs: number) => number | null): () => void {
  const host = document.createElement("div");
  host.setAttribute("data-perf-overlay", OVERLAY_MARKER);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${CSS}</style>
<div class="panel" role="region" aria-label="Performance diagnostics">
<div class="bar"><span class="title">perf</span>
<button type="button" data-act="copy">Copy report</button>
<button type="button" data-act="reset">Reset counters</button>
<button type="button" data-act="min" aria-label="Minimize">–</button></div>
<div class="body"><div class="content"></div><div class="copy"></div></div></div>
<button type="button" class="badge" data-act="max" aria-label="Expand performance diagnostics"></button>`;
  const content = root.querySelector(".content") as HTMLElement;
  const copyBox = root.querySelector(".copy") as HTMLElement;
  const badge = root.querySelector(".badge") as HTMLElement;

  // --- Refresh estimate: the overlay's own rAF, timestamps only ------------
  const probe = loopProbe({ id: "perf-overlay:raf", layer: DIAGNOSTICS_LAYER });
  const tickProbe = loopProbe({ id: "perf-overlay:tick", layer: DIAGNOSTICS_LAYER });
  const stamps: number[] = [];
  let pairSamples: number[] = [];
  let rafId = 0;
  let minimized = false;
  let disposed = false;

  const frame = (ts: number) => {
    const t0 = probe.begin();
    rafId = 0;
    stamps.push(ts);
    while (stamps.length > 2 && ts - stamps[0] > REFRESH_WINDOW_MS) stamps.shift();
    if (!minimized && !disposed) rafId = requestAnimationFrame(frame);
    probe.end(t0, false);
  };
  const startRaf = () => {
    probe.setActive(true);
    if (!rafId) rafId = requestAnimationFrame(frame);
  };
  /** While minimized: one pair of consecutive frames per second. */
  const samplePair = () => {
    if (rafId) return;
    probe.setActive(true);
    rafId = requestAnimationFrame((a) => {
      const t0 = probe.begin();
      rafId = requestAnimationFrame((b) => {
        const t1 = probe.begin();
        rafId = 0;
        pairSamples.push(b - a);
        if (pairSamples.length > 9) pairSamples.shift();
        probe.setActive(false);
        probe.end(t1, false);
      });
      probe.end(t0, false);
    });
  };
  const refreshHz = (): { hz: number | null; samples: number } => {
    let intervals: number[];
    if (minimized) intervals = pairSamples;
    else {
      intervals = [];
      for (let i = 1; i < stamps.length; i++) intervals.push(stamps[i] - stamps[i - 1]);
    }
    const m = median(intervals);
    return { hz: m && m > 0 ? 1000 / m : null, samples: intervals.length };
  };

  // --- Per-second rates and zone ------------------------------------------
  let prev = new Map<string, { ticks: number; draws: number; at: number }>();
  let rates: ReportEnv["rates"] = {};
  let zones: ZoneInfo = { top: null, inView: [], studio: true };
  let lastSnapshot: PerfSnapshot | null = null;

  // Worst long animation frame of the last RECENT_MS, next to the worst since
  // load or reset (`snapshot().loaf.maxMs`), so a hitch now is visible even
  // after a long load-time frame.
  const recentLoafMs = () => loafWithin(RECENT_MS);

  // Each loop's longest interval over the last RECENT_MS: the histogram as it
  // was then, subtracted from now; the exact max when it grew in the window.
  type Past = { at: number; ticks: number; iv: number[]; max: number };
  let history = new Map<string, Past[]>();
  let recent: ReportEnv["recentIntervalMs"] = {};
  const updateRecent = (s: PerfSnapshot) => {
    const next = new Map<string, Past[]>();
    const out: ReportEnv["recentIntervalMs"] = {};
    for (const l of s.loops) {
      const key = `${l.id}@${l.thread}`;
      const past = (history.get(key) ?? []).filter((p) => s.at - p.at <= RECENT_MS && p.ticks <= l.ticks);
      const base = past[0];
      if (base) {
        let v: Pct = null;
        if (l.maxIntervalMs > base.max) v = Math.round(l.maxIntervalMs * 10) / 10;
        else {
          for (let b = l.interval.length - 1; b >= 0; b--) {
            if (l.interval[b] > (base.iv[b] ?? 0)) {
              v = HIST_BUCKETS[b] === Infinity ? ">100" : Math.round(HIST_BUCKETS[b] * 10) / 10;
              break;
            }
          }
        }
        out[key] = v;
      }
      past.push({ at: s.at, ticks: l.ticks, iv: Array.from(l.interval), max: l.maxIntervalMs });
      next.set(key, past);
    }
    history = next;
    recent = out;
  };

  const updateRates = (s: PerfSnapshot) => {
    const next = new Map<string, { ticks: number; draws: number; at: number }>();
    const out: ReportEnv["rates"] = {};
    for (const l of s.loops) {
      const key = `${l.id}@${l.thread}`;
      // Worker loops are as of their latest batch, main-thread loops as of now.
      const at = l.thread === "main" ? s.at : (s.workers[l.thread]?.batch?.sentAtMs ?? s.at);
      next.set(key, { ticks: l.ticks, draws: l.draws, at });
      const p = prev.get(key);
      if (!p || at <= p.at || l.ticks < p.ticks) {
        if (p && at === p.at) {
          // No new batch yet: keep the earlier base and the last rate.
          next.set(key, p);
          if (rates[key]) out[key] = rates[key];
        }
        continue; // first sight, no new batch, or after a reset
      }
      const dt = (at - p.at) / 1000;
      out[key] = { ticks: Math.round((l.ticks - p.ticks) / dt), draws: Math.round((l.draws - p.draws) / dt) };
    }
    prev = next;
    rates = out;
  };

  /**
   * `top`: the zone of the topmost element at the viewport center that hit
   * testing finds (`elementsFromPoint`, skipping this overlay), i.e. what is
   * on top there, whatever the document order. `inView`: every
   * `[data-zone]` whose box intersects the viewport, in document order, with
   * no claim about stacking. No zone at all: the Studio view is not mounted
   * (another version is shown). Runs in the 1 Hz tick only, never in a frame,
   * scroll or pointer callback.
   */
  const readZone = () => {
    const all = document.querySelectorAll("[data-zone]");
    const inView: string[] = [];
    for (const el of all) {
      const r = el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) inView.push(el.getAttribute("data-zone") ?? "");
    }
    let top: string | null = null;
    for (const el of document.elementsFromPoint(innerWidth / 2, innerHeight / 2)) {
      if (host.contains(el)) continue;
      const z = el.closest("[data-zone]");
      if (z) {
        top = z.getAttribute("data-zone");
        break;
      }
    }
    zones = { top, inView, studio: all.length > 0 };
  };

  const env = (): ReportEnv => {
    const r = refreshHz();
    return {
      refreshHz: r.hz,
      refreshSamples: r.samples,
      rates,
      recentIntervalMs: recent,
      recentLoafMs: recentLoafMs(),
      zones,
      scrollY,
    };
  };

  // --- Render ---------------------------------------------------------------
  const loopTable = (rows: LoopRow[]) => {
    const active = rows.filter((r) => r.active);
    const idle = rows.filter((r) => !r.active);
    let html =
      "<table><tr><th>loop @thread</th><th>t/s</th><th>d/s</th><th>cost p50/95/99</th><th>int p50/95</th><th>int max 5s</th><th>res</th></tr>";
    for (const r of active) {
      // Input-driven loops tick at the input's rate: their intervals are not frame gaps.
      const iv = r.onDemand
        ? `<td class="off">${fmt(r.interval.p50)}/${fmt(r.interval.p95)}</td><td class="off">input</td>`
        : `<td>${fmt(r.interval.p50)}/${fmt(r.interval.p95)}</td><td>${fmt(r.interval.recentMax)}</td>`;
      html += `<tr><td>${esc(r.id)} <span class="off">@${esc(r.thread)}${r.onDemand ? " · input-driven" : ""}</span></td><td>${fmt(
        r.ticksPerS
      )}</td><td>${fmt(r.drawsPerS)}</td><td>${fmt(r.cost.p50)}/${fmt(r.cost.p95)}/${fmt(r.cost.p99)}</td>${iv}<td>${
        r.interval.resumes
      }</td></tr>`;
    }
    html += "</table>";
    if (idle.length) {
      html += `<div class="off">inactive (${idle.length}): ${idle
        .map((r) => `${esc(r.id)}@${esc(r.thread)}`)
        .join(", ")}</div>`;
    }
    return html;
  };

  const worstActive = (rows: LoopRow[]) => {
    let worst: LoopRow | null = null;
    let worstMs = -1;
    for (const r of rows) {
      if (!r.active || r.layer === DIAGNOSTICS_LAYER) continue;
      const v = r.cost.p95 === ">100" ? 101 : (r.cost.p95 ?? -1);
      if (v > worstMs) {
        worstMs = v;
        worst = r;
      }
    }
    return worst;
  };

  const render = (s: PerfSnapshot) => {
    const r = refreshHz();
    const hzText = r.hz === null ? "measuring" : `${r.hz.toFixed(1)} Hz (~${nearestRate(r.hz)})`;
    const rows = loopRows(s, rates, recent);
    const worst = worstActive(rows);
    const hitch = recentLoafMs();
    badge.textContent = `${r.hz === null ? "–" : nearestRate(r.hz)} Hz · p95 ${
      worst ? `${fmt(worst.cost.p95)} ms ${worst.id}` : "–"
    }${hitch === null ? "" : ` · long frame ${Math.round(hitch)} ms`}`;
    if (minimized) return;

    const d = readDevice(s);
    const mem = readMemory();
    const switches = readSwitches();
    const switchText = Object.keys(switches).length
      ? Object.entries(switches)
          .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`)
          .join(" ")
      : "none";
    const ctx = contextRows(s);
    let ctxHtml =
      "<table><tr><th>thread</th><th>webgl</th><th>webgl2</th><th>2d</th><th>canvases</th><th>Mpx</th><th>batch</th></tr>";
    for (const c of ctx) {
      ctxHtml += `<tr><td>${esc(c.thread)}${c.terminated ? ' <span class="off">(ended)</span>' : ""}</td><td>${
        c.live.webgl
      }/${c.created.webgl}</td><td>${c.live.webgl2}/${c.created.webgl2}</td><td>${c.live["2d"]}/${
        c.created["2d"]
      }</td><td>${c.canvases}</td><td>${(c.pixels / 1e6).toFixed(2)}</td><td>${
        c.batchAgeMs === null ? (c.thread === "main" ? "" : "–") : `${(c.batchAgeMs / 1000).toFixed(1)}s`
      }</td></tr>`;
    }
    ctxHtml += `</table><div class="note">live/created · total live webgl ${s.totals.liveWebgl}, 2d ${s.totals.live2d}${
      s.syncMissing.length ? ` · sync missing: ${esc(s.syncMissing.join(", "))}` : ""
    }${s.staleBatches ? ` · stale batches ${s.staleBatches}` : ""}${
      s.queueDropped ? ` · queue dropped ${s.queueDropped}` : ""
    }</div>`;

    content.innerHTML = `<h3>Display</h3><div class="kv"><b>refresh</b><span>${hzText}</span></div>
<h3>Device</h3><div class="kv">
<b>tier</b><span>${esc(d.tier)}${d.tierForced ? " (forced)" : ""}</span>
<b>renderer</b><span>${esc(d.renderer ?? "unknown")}</span>
<b>dpr</b><span>${d.dpr}</span>
<b>viewport</b><span>${d.viewport[0]}×${d.viewport[1]} · screen ${d.screen[0]}×${d.screen[1]}</span>
<b>cpu / mem</b><span>${fmt(d.cores)} cores · ${d.memoryGb === null ? "deviceMemory n/a" : `${d.memoryGb} GB`}</span>
<b>input</b><span>${d.pointer} pointer · reduced motion ${d.reducedMotion ? "on" : "off"}</span>
<b>switches</b><span>${esc(switchText)}</span></div>
<h3>Memory</h3><div class="kv"><b>js heap</b><span>${
      mem ? `${mem.usedMb} / ${mem.limitMb} MB` : "not available"
    }</span></div>
<h3>Contexts</h3>${ctxHtml}
<h3>Loops</h3>${loopTable(rows)}<div class="note">ms; bucket upper edges. int = interval between ticks while running; int max 5s = longest of the last 5 s; input-driven loops tick when input arrives, so their intervals follow the input rate, not frames; res = resumes after a sleep (not in int)</div>
<h3>Long frames</h3><div class="kv"><b>last 5 s</b><span>${
      hitch === null ? "none" : `worst ${hitch.toFixed(1)} ms`
    }</span><b>since load/reset</b><span>${s.loaf.count} · worst ${s.loaf.maxMs.toFixed(1)} ms</span></div>
<h3>Scroll</h3><div class="kv"><b>zone</b><span>${esc(zoneText(zones))}${zones.studio ? ` · y ${Math.round(scrollY / 10) * 10}` : ""}</span></div>`;
  };

  // --- Tick ------------------------------------------------------------------
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = () => {
    timer = null;
    if (disposed) return;
    if (!document.hidden) {
      const t0 = tickProbe.begin();
      try {
        void perf.sync().catch(() => {});
        const s = perf.snapshot();
        lastSnapshot = s;
        updateRates(s);
        updateRecent(s);
        readZone();
        render(s);
      } catch {
        // A diagnostics failure must never break the page.
      }
      tickProbe.end(t0, true);
      if (minimized) samplePair();
    }
    timer = setTimeout(tick, TICK_MS);
  };

  // --- Buttons ---------------------------------------------------------------
  const setMinimized = (on: boolean) => {
    minimized = on;
    host.classList.toggle("min", on);
    if (on) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      probe.setActive(false);
      pairSamples = [];
    } else {
      stamps.length = 0;
      startRaf();
    }
    if (lastSnapshot) render(lastSnapshot);
    // Keyboard and switch users stay on the control that undoes this.
    (on ? badge : (root.querySelector('[data-act="min"]') as HTMLElement)).focus();
  };

  const showFallback = (text: string) => {
    copyBox.textContent = "";
    const note = document.createElement("div");
    note.className = "note";
    note.textContent = "Copy did not work here. Select the text below and copy it.";
    const area = document.createElement("textarea");
    area.readOnly = true;
    area.value = text;
    copyBox.append(note, area);
    area.focus();
    area.select();
  };

  const copy = (button: HTMLElement) => {
    let text: string;
    try {
      text = formatReport(buildReport(perf.snapshot(), env()));
    } catch (error) {
      text = `report failed: ${String(error)}`;
    }
    // Called from the click handler only (clipboard writes need a user gesture).
    // Any failure, thrown at once or rejected later, shows the fallback.
    let write: Promise<void> | undefined;
    try {
      write = navigator.clipboard?.writeText(text);
    } catch {
      write = undefined;
    }
    if (!write || typeof write.then !== "function") return showFallback(text);
    write.then(
      () => {
        copyBox.textContent = "";
        button.textContent = "Copied";
        setTimeout(() => (button.textContent = "Copy report"), 1500);
      },
      () => showFallback(text)
    );
  };

  for (const el of root.querySelectorAll<HTMLElement>("[data-act]")) {
    el.onclick = () => {
      const act = el.getAttribute("data-act");
      if (act === "copy") copy(el);
      else if (act === "reset") {
        perf.reset();
        prev = new Map();
        rates = {};
        history = new Map();
        recent = {};
      } else if (act === "min") setMinimized(true);
      else if (act === "max") setMinimized(false);
    };
  }

  document.body.appendChild(host);
  tickProbe.setActive(true);
  startRaf();
  // The first pass runs this code for the first time (compiling it) and
  // fills the panel: about 8-11 ms in one task. It is split into three idle
  // tasks, each recorded as `perf-overlay:first-<n>` in `snapshot().tasks`,
  // and starts after the page's load event (1 s at most), when a tick no
  // longer pays for the page's pending style and layout. Ticks follow, 1 s apart.
  const idle = (fn: () => void) =>
    typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 0);
  const firstSteps = [
    () => {
      void perf.sync().catch(() => {});
      const s = perf.snapshot();
      lastSnapshot = s;
      updateRates(s);
      updateRecent(s);
    },
    () => {
      readZone();
      loopRows(lastSnapshot!, rates, recent);
      contextRows(lastSnapshot!);
      readDevice(lastSnapshot!);
    },
    () => render(lastSnapshot!),
  ];
  const first = (n: number) => {
    timer = null;
    if (disposed) return;
    if (n >= firstSteps.length) {
      timer = setTimeout(tick, TICK_MS);
      return;
    }
    const t0 = performance.now();
    try {
      firstSteps[n]();
    } catch {
      // A diagnostics failure must never break the page.
    }
    task(`perf-overlay:first-${n + 1}`, performance.now() - t0);
    idle(() => first(n + 1));
  };
  let started = false;
  const start = () => {
    if (started || disposed) return;
    started = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    idle(() => first(0));
  };
  if (document.readyState === "complete") start();
  else {
    timer = setTimeout(start, FIRST_TICK_MAX_MS);
    perfState.nativeAdd?.call(window, "load", start, { once: true });
  }

  return () => {
    disposed = true;
    if (timer !== null) clearTimeout(timer);
    if (rafId) cancelAnimationFrame(rafId);
    probe.setActive(false);
    tickProbe.setActive(false);
    host.remove();
  };
}
