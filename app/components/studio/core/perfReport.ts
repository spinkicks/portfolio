/**
 * Diagnostics report (P0-04): turns a registry snapshot plus what the overlay
 * measured into a short plain-text header and one JSON block, for a visitor
 * to copy by hand. Loaded on demand with `perfOverlay.ts` (only with `?perf`).
 * Nothing here sends anything anywhere (decision D23).
 */

import type { LoopStatsJson } from "./perfCore";
import { HIST_BUCKETS } from "./perfLoop";
import type { PerfSnapshot } from "./perfApi";
import { HOOKS } from "./testHooks";

/** 2: `scroll` names the hit-tested zone and the zones in view (no stacking claim); loops carry `onDemand` and `interval.recentMax`; `longFrames.recentMaxMs`. */
export const REPORT_SCHEMA = 2;

/** Common display refresh rates the estimate snaps to. */
export const COMMON_RATES = [60, 75, 90, 120, 144, 165, 240];

/** Layer IDs from CONVENTIONS.md; switch values outside this list are only counted. */
const LAYER_IDS = new Set(
  "hero-plates hero-clouds hero-fog hero-particles wave koi terrarium wind damper projects-sheet projects-sky gallery-sky gallery-mountains gallery-fog archive-preview experience-deck awards-arena editorial footer-ridgeline".split(
    " "
  )
);

/** A histogram percentile: the upper edge (ms) of the bucket holding it; ">100" for the open top bucket; null when empty. */
export type Pct = number | ">100" | null;

export function percentile(hist: readonly number[], p: number): Pct {
  let total = 0;
  for (const n of hist) total += n;
  if (!total) return null;
  const target = p * total;
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    seen += hist[i];
    if (seen >= target) {
      const edge = HIST_BUCKETS[i];
      return edge === Infinity ? ">100" : Math.round(edge * 10) / 10;
    }
  }
  return ">100";
}

/** Zones as the overlay reads them once a second. */
export interface ZoneInfo {
  /** Zone of the topmost element hit-tested at the viewport center; null if none. */
  top: string | null;
  /** Zones whose boxes intersect the viewport, document order (no stacking implied). */
  inView: string[];
  /** False when the page has no `[data-zone]`: another portfolio version is shown. */
  studio: boolean;
}

/** "hero · in view: hero, monolith", or a plain note when the Studio view is not mounted. */
export function zoneText(z: ZoneInfo): string {
  if (!z.studio) return "Studio view not mounted (another version is shown); the registry keeps running";
  return `${z.top ?? "–"}${z.inView.length ? ` · in view: ${z.inView.join(", ")}` : ""}`;
}

export function nearestRate(hz: number): number {
  let best = COMMON_RATES[0];
  for (const r of COMMON_RATES) if (Math.abs(r - hz) < Math.abs(best - hz)) best = r;
  return best;
}

/** What the overlay measured itself and hands to `buildReport`. */
export interface ReportEnv {
  /** Median main-thread rAF interval over the last 2 s, as Hz; null until measured. */
  refreshHz: number | null;
  /** Intervals behind the estimate. */
  refreshSamples: number;
  /** Ticks and presented draws per second over the last second, by `"<id>@<thread>"`. */
  rates: Record<string, { ticks: number; draws: number }>;
  /** Longest interval of the last 5 s, by `"<id>@<thread>"` (bucket upper edge, or exact when it set the max). */
  recentIntervalMs: Record<string, Pct>;
  /** Worst long animation frame of the last 5 s, ms; null if none. */
  recentLoafMs: number | null;
  zones: ZoneInfo;
  scrollY: number;
}

export interface DeviceInfo {
  tier: string;
  tierForced: boolean;
  renderer: string | null;
  dpr: number;
  viewport: [number, number];
  screen: [number, number];
  cores: number | null;
  /** `navigator.deviceMemory` (GB, rounded by the browser); null where absent. */
  memoryGb: number | null;
  pointer: "coarse" | "fine" | "none";
  reducedMotion: boolean;
}

type Nav = Navigator & {
  deviceMemory?: number;
  userAgentData?: { brands?: { brand: string; version: string }[]; platform?: string };
};

const media = (q: string) => {
  try {
    return matchMedia(q).matches;
  } catch {
    return false;
  }
};

export function readDevice(snapshot: PerfSnapshot): DeviceInfo {
  const nav = navigator as Nav;
  return {
    tier: String(snapshot.tier),
    tierForced: HOOKS.tier !== null,
    renderer: snapshot.renderer,
    dpr: devicePixelRatio,
    viewport: [innerWidth, innerHeight],
    screen: [screen.width, screen.height],
    cores: nav.hardwareConcurrency || null,
    memoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    pointer: media("(pointer: coarse)") ? "coarse" : media("(pointer: fine)") ? "fine" : "none",
    reducedMotion: media("(prefers-reduced-motion: reduce)"),
  };
}

/** `performance.memory` (Chromium only), in MB; null elsewhere. */
export function readMemory(): { usedMb: number; limitMb: number } | null {
  const m = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } })
    .memory;
  if (!m) return null;
  return { usedMb: Math.round(m.usedJSHeapSize / 1048576), limitMb: Math.round(m.jsHeapSizeLimit / 1048576) };
}

/** Browser brand and major version only. */
export function readBrowser(): string {
  const nav = navigator as Nav;
  const brands = nav.userAgentData?.brands;
  if (brands?.length) {
    const real = brands.filter((b) => !/not.?a.?brand/i.test(b.brand));
    const pick =
      real.find((b) => /edge|opera|brave|vivaldi|samsung|yandex/i.test(b.brand)) ??
      real.find((b) => b.brand === "Google Chrome") ??
      real[0];
    if (pick) return `${pick.brand} ${parseInt(pick.version, 10)}`;
  }
  const ua = nav.userAgent;
  const rules: [RegExp, string][] = [
    [/Edg(?:e|A|iOS)?\/(\d+)/, "Edge"],
    [/(?:OPR|Opera)\/(\d+)/, "Opera"],
    [/(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
    [/(?:Chrome|CriOS)\/(\d+)/, "Chrome"],
    [/Version\/(\d+)[\s\S]*Safari\//, "Safari"],
  ];
  for (const [re, name] of rules) {
    const m = re.exec(ua);
    if (m) return `${name} ${m[1]}`;
  }
  return "unknown";
}

/** OS family only. */
export function readOs(): string {
  const nav = navigator as Nav;
  const p = (nav.userAgentData?.platform ?? "").toLowerCase();
  if (p) {
    if (p.includes("win")) return "Windows";
    if (p.includes("mac")) return "macOS";
    if (p.includes("android")) return "Android";
    if (p.includes("ios")) return "iOS";
    if (p.includes("linux") || p.includes("chrome os") || p.includes("chromeos")) return "Linux";
  }
  const ua = nav.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  // iPadOS asks for desktop pages with a Mac user agent.
  if (/Mac OS X|Macintosh/.test(ua)) return nav.maxTouchPoints > 1 ? "iOS" : "macOS";
  if (/Linux|CrOS/.test(ua)) return "Linux";
  return "other";
}

/** The hash segment of the first Next static script path; "unknown" if none. */
export function readBuild(): string {
  try {
    const src = document.querySelector('script[src*="/_next/static/"]')?.getAttribute("src") ?? "";
    const path = src.split(/[?#]/)[0];
    const m = /\/_next\/static\/(?:chunks\/)?([^/]+?)(?:\.js)?$/.exec(path);
    return m ? m[1] : "unknown";
  } catch {
    return "unknown";
  }
}

/** The active test switches (P0-05), from `testHooks.ts`. Only known layer IDs are listed. */
export function readSwitches(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const ids = (set: ReadonlySet<string> | null) => {
    if (!set) return null;
    const known = [...set].filter((id) => LAYER_IDS.has(id)).sort();
    return { ids: known, unknown: set.size - known.length };
  };
  if (HOOKS.freezeMs !== null) out.freeze = HOOKS.freezeMs;
  if (HOOKS.seed !== null) out.seed = HOOKS.seed;
  if (HOOKS.only) out.only = ids(HOOKS.only);
  if (HOOKS.without.size) out.without = ids(HOOKS.without);
  if (HOOKS.nullFill) out.null = true;
  if (HOOKS.tier) out.tier = HOOKS.tier;
  return out;
}

export interface LoopRow {
  id: string;
  thread: string;
  layer: string;
  active: boolean;
  ticksPerS: number | null;
  drawsPerS: number | null;
  ticks: number;
  draws: number;
  cost: { p50: Pct; p95: Pct; p99: Pct; max: number };
  /**
   * Interval percentiles follow the interval rule (CONVENTIONS.md): gaps after a sleep are `resumes`, not intervals.
   * `recentMax`: longest interval of the last 5 s (null until measured).
   */
  interval: { p50: Pct; p95: Pct; max: number; recentMax: Pct; resumes: number };
  /**
   * The loop runs only while input arrives: it has been re-armed within the
   * re-arm window after sleeping (`rearms` > 0). Its intervals follow the
   * input's rate, so they are not frame gaps and do not mark it slow.
   */
  onDemand: boolean;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function loopRows(
  snapshot: PerfSnapshot,
  rates: ReportEnv["rates"],
  recent: ReportEnv["recentIntervalMs"] = {}
): LoopRow[] {
  const rows = (snapshot.loops as LoopStatsJson[]).map((l): LoopRow => {
    const key = `${l.id}@${l.thread}`;
    const rate = rates[key];
    return {
      id: l.id,
      thread: l.thread,
      layer: l.layer,
      active: l.active,
      ticksPerS: rate ? rate.ticks : null,
      drawsPerS: rate ? rate.draws : null,
      ticks: l.ticks,
      draws: l.draws,
      cost: {
        p50: percentile(l.cost, 0.5),
        p95: percentile(l.cost, 0.95),
        p99: percentile(l.cost, 0.99),
        max: r1(l.maxCostMs),
      },
      interval: {
        p50: percentile(l.interval, 0.5),
        p95: percentile(l.interval, 0.95),
        max: r1(l.maxIntervalMs),
        recentMax: recent[key] ?? null,
        resumes: l.resumes,
      },
      onDemand: (l.rearms ?? 0) > 0,
    };
  });
  return rows.sort((a, b) => Number(b.active) - Number(a.active) || a.id.localeCompare(b.id));
}

export interface ThreadContexts {
  thread: string;
  live: { webgl: number; webgl2: number; "2d": number };
  created: { webgl: number; webgl2: number; "2d": number };
  canvases: number;
  pixels: number;
  /** Age of the worker's latest batch (ms); null on the main thread or before the first batch. */
  batchAgeMs: number | null;
  terminated?: boolean;
}

export function contextRows(snapshot: PerfSnapshot): ThreadContexts[] {
  const rows: ThreadContexts[] = [];
  const add = (
    thread: string,
    stats: { live: Record<string, number>; created: Record<string, number> } | undefined,
    batchAgeMs: number | null,
    terminated?: boolean
  ) => {
    if (!stats) return;
    let canvases = 0;
    let pixels = 0;
    for (const c of snapshot.canvases) {
      if (c.thread !== thread) continue;
      canvases++;
      if (!c.kind.endsWith("(lost)")) pixels += c.pixels;
    }
    const pick = (r: Record<string, number>) => ({ webgl: r.webgl ?? 0, webgl2: r.webgl2 ?? 0, "2d": r["2d"] ?? 0 });
    const row: ThreadContexts = { thread, live: pick(stats.live), created: pick(stats.created), canvases, pixels, batchAgeMs };
    if (terminated) row.terminated = true;
    rows.push(row);
  };
  add("main", snapshot.contexts.main, null);
  for (const [thread, w] of Object.entries(snapshot.workers)) {
    if (!w) continue;
    const stats = snapshot.contexts.perThread[thread as keyof typeof snapshot.contexts.perThread];
    const age = w.ageMs === null ? null : Math.round(w.ageMs);
    if (stats) add(thread, stats, age, w.terminated);
    else rows.push({ thread, live: { webgl: 0, webgl2: 0, "2d": 0 }, created: { webgl: 0, webgl2: 0, "2d": 0 }, canvases: 0, pixels: 0, batchAgeMs: age, ...(w.terminated ? { terminated: true } : null) });
  }
  return rows;
}

export interface PerfReport {
  schema: number;
  /** UTC, truncated to the minute. */
  date: string;
  build: string;
  browser: string;
  os: string;
  display: { refreshHz: number | null; nearestHz: number | null; samples: number };
  device: DeviceInfo;
  memory: { usedMb: number; limitMb: number } | "not available";
  contexts: ThreadContexts[];
  totals: { liveWebgl: number; live2d: number; canvasPixels: number };
  loops: LoopRow[];
  /** `maxMs`: since load or the last reset; `recentMaxMs`: last 5 s (null if none). */
  longFrames: { count: number; maxMs: number; recentMaxMs: number | null };
  /**
   * `zone`: hit-tested at the viewport center (what is on top there); `inView`:
   * zones intersecting the viewport, document order; `studioMounted` false when
   * another portfolio version is shown (then `zone` is null and `inView` empty).
   */
  scroll: { zone: string | null; inView: string[]; studioMounted: boolean; scrollY: number };
  switches: Record<string, unknown>;
  registry: { syncMissing: string[]; staleBatches: number; queueDropped: number };
}

/**
 * Builds the report a visitor copies by hand.
 *
 * It contains: schema version, the UTC date truncated to the minute, the site
 * build id (a static chunk hash), browser brand and major version, OS family,
 * refresh estimate, tier (and whether it was forced), the WebGL renderer
 * string captured by the registry, DPR, viewport and screen size, core count,
 * `deviceMemory`, pointer type, reduced-motion preference, JS heap size,
 * context and canvas counts per thread, per-loop summaries, long-frame count,
 * the current zone, `scrollY` rounded to 10 px, and the active test switches
 * (known layer IDs only).
 *
 * It must NOT contain: the full user-agent string, the page URL or query
 * string, the referrer, cookies, `localStorage` (or any storage), timezone or
 * locale, screen or window position, IP address, any text from the page, or
 * any identifier (no IDs, fingerprints or random tokens).
 */
export function buildReport(snapshot: PerfSnapshot, env: ReportEnv): PerfReport {
  return {
    schema: REPORT_SCHEMA,
    date: new Date().toISOString().slice(0, 16) + "Z",
    build: readBuild(),
    browser: readBrowser(),
    os: readOs(),
    display: {
      refreshHz: env.refreshHz === null ? null : r1(env.refreshHz),
      nearestHz: env.refreshHz === null ? null : nearestRate(env.refreshHz),
      samples: env.refreshSamples,
    },
    device: readDevice(snapshot),
    memory: readMemory() ?? "not available",
    contexts: contextRows(snapshot),
    totals: snapshot.totals,
    loops: loopRows(snapshot, env.rates, env.recentIntervalMs),
    longFrames: {
      count: snapshot.loaf.count,
      maxMs: r1(snapshot.loaf.maxMs),
      recentMaxMs: env.recentLoafMs === null ? null : r1(env.recentLoafMs),
    },
    scroll: {
      zone: env.zones.top,
      inView: env.zones.inView,
      studioMounted: env.zones.studio,
      scrollY: Math.round(env.scrollY / 10) * 10,
    },
    switches: readSwitches(),
    registry: {
      syncMissing: snapshot.syncMissing,
      staleBatches: snapshot.staleBatches,
      queueDropped: snapshot.queueDropped,
    },
  };
}

export function formatReport(r: PerfReport): string {
  const hz = r.display.refreshHz === null ? "refresh not measured" : `${r.display.refreshHz} Hz (~${r.display.nearestHz})`;
  return [
    `Studio perf report v${r.schema}`,
    `${r.date} · ${r.browser} · ${r.os} · ${hz} · tier ${r.device.tier}${r.device.tierForced ? " (forced)" : ""}`,
    "Times in ms: histogram bucket upper edges. Interval percentiles skip gaps after a sleep (counted as resumes). onDemand loops are input-driven: their intervals follow the input rate.",
    "",
    JSON.stringify(r, null, 1),
    "",
  ].join("\n");
}
