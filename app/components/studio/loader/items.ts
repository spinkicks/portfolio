/**
 * Stage-1 readiness items and the singleton the loader uses.
 *
 * `MANIFEST` is the list of items the loader waits for. Every entry is
 * declared when a cycle starts, so the denominator is fixed before anything
 * reports and progress cannot fall when something registers late. Stage 2 adds
 * entries here (wave, koi pond, terrarium, gallery, awards, footer): see
 * `docs/perf/loader/READINESS.md`.
 *
 * Weights are rough milliseconds of work on a typical connection, so the
 * counter's pace follows where the time really goes; they only shape the
 * counter, never when it finishes.
 */

import { layerEnabled } from "../core/testHooks";
import type { WarmResult } from "../core/warmMessage";
import { setWarmupFullSpeed, startWarmups, subscribeWarmup, whenAllWarm } from "../core/warmup";
import {
  GPU_PIPELINE_REPORT_TIMEOUT_MS,
  GPU_PIPELINE_TIMEOUT_REASON,
  Readiness,
} from "./readiness";

export interface ManifestEntry {
  id: string;
  weight: number;
}

export const HERO_PLATE_URLS = [
  { id: "hero-plate-sky", url: "/hero/d02/sky-dawn.webp" },
  { id: "hero-plate-far", url: "/hero/d02/far-mountains.webp" },
  { id: "hero-plate-mid", url: "/hero/d02/mid-emerald-hills.webp" },
  { id: "hero-plate-ridge", url: "/hero/d02/fg-emerald-ridge.webp" },
] as const;

export const MANIFEST: readonly ManifestEntry[] = [
  { id: "fonts", weight: 90 },
  ...HERO_PLATE_URLS.map((p) => ({ id: p.id, weight: 90 })),
  { id: "hero-particles", weight: 560 },
  { id: "loader-picture-1", weight: 20 },
  // The pond and the terrarium report when their one-time GPU work is finished (shaders linked,
  // textures uploaded, a first draw forced to completion): see `reportPipelineWarm`.
  { id: "koi", weight: 2200 },
  { id: "terrarium", weight: 1800 },
  // The wind fluid worker, the Awards arena (with its mineral worker) and the warm-up scheduler
  // (watercolor pine bake, paper tile, editorial stills, Awards inlays) do their one-time work
  // under the loader too, so nothing links, allocates or bakes after the reveal.
  { id: "wind", weight: 900 },
  { id: "awards-arena", weight: 3000 },
  { id: "warmups", weight: 2000 },
];

/** Items a worker, or the warm-up scheduler, reports through `reportPipelineWarm`. */
export type PipelineItemId = "koi" | "terrarium" | "wind" | "awards-arena" | "warmups";

let current: Readiness | null = null;

/**
 * What the pipelines have reported since their section mounted. A cycle that begins after a
 * pipeline already reported (Studio entered again: the section's effects run before the
 * loader's) still hears it.
 */
const pipelineReports = new Map<string, WarmResult>();

/**
 * `?loaderHold=koi` (test switch): a pipeline item named in it keeps its own report back
 * until `window.__loader.finish("koi")` or `.fail("koi", "why")`.
 */
const heldPipelines = new Set<string>();

function applyReport(r: Readiness, id: string, result: WarmResult): void {
  if (result.ok) r.done(id);
  else r.fail(id, result.reason);
}

function newCycle(): Readiness {
  const r = new Readiness();
  for (const entry of MANIFEST) r.register(entry.id, entry.weight);
  for (const [id, result] of pipelineReports) {
    if (!heldPipelines.has(id)) applyReport(r, id, result);
  }
  return r;
}

/** The current cycle's orchestrator (created on first use). */
export function getReadiness(): Readiness {
  if (!current) current = newCycle();
  return current;
}

/**
 * Starts a fresh cycle if the current one has finished (the Studio view was
 * left and entered again). Returns the cycle to use.
 */
export function beginReadinessCycle(): Readiness {
  if (current?.isReady()) current = newCycle();
  return getReadiness();
}

/**
 * A GPU pipeline (`koi`, `terrarium`, `wind`, `awards-arena`) or the warm-up scheduler (`warmups`)
 * reports that its one-time work is finished, or that
 * it failed (the failure is logged by the orchestrator and the loader goes on). Safe to call
 * more than once and before the loader exists.
 */
export function reportPipelineWarm(id: PipelineItemId, result: WarmResult): void {
  pipelineReports.set(id, result);
  if (!heldPipelines.has(id)) applyReport(getReadiness(), id, result);
}

const armedGuards = new WeakMap<Readiness, Set<string>>();

/**
 * Starts the 30 s guard of a pipeline whose timer does not begin with the loader (`awards-arena`):
 * call it once everything the pipeline waits for from the network has arrived. Once per cycle and
 * item; does nothing after the loader is ready.
 */
export function armPipelineGuard(id: PipelineItemId): void {
  const r = getReadiness();
  let armed = armedGuards.get(r);
  if (!armed) armedGuards.set(r, (armed = new Set()));
  if (armed.has(id)) return;
  armed.add(id);
  r.failIfOpenAfter([id], GPU_PIPELINE_REPORT_TIMEOUT_MS, GPU_PIPELINE_TIMEOUT_REASON);
}

/**
 * Partial progress (0..1) of a pipeline item, so the counter moves while it works. Never lowers an
 * item; a held (`?loaderHold=`) item takes it too: only its final report is kept back.
 */
export function reportPipelineProgress(id: PipelineItemId, fraction: number): void {
  getReadiness().report(id, fraction);
}

/** The section that owns the pipeline unmounted: the next mount reports afresh. */
export function clearPipelineWarm(id: PipelineItemId): void {
  pipelineReports.delete(id);
}

/** `FaceParticleStage`'s `onReady`: the Hero particle pipeline reports ready. */
export function reportHeroParticlesReady(): void {
  getReadiness().done("hero-particles");
}

function decodeImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.src = url;
    if (typeof img.decode === "function") {
      img.decode().then(() => resolve(), (e) => reject(e instanceof Error ? e : new Error(String(e))));
    } else if (img.complete) {
      resolve();
    } else {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`image failed: ${url}`));
    }
  });
}

/** Web fonts the Hero draws with: loaded, not merely requested. */
const HERO_FONT_FAMILY_RE = /^"?(Cormorant Garamond|Geist)"?$/;

async function fontsLoaded(): Promise<void> {
  const set = document.fonts;
  if (!set) return;
  await set.ready;
  const faces: FontFace[] = [];
  set.forEach((face) => {
    if (HERO_FONT_FAMILY_RE.test(face.family)) faces.push(face);
  });
  await Promise.all(faces.map((face) => face.load()));
}

/**
 * Starts the work behind the items that need no other component: fonts, the
 * Hero plates and (with the test switch) extra held items. Idempotent per
 * cycle through `Readiness`. Returns a cleanup for unmount.
 */
export function startStage1Items(r: Readiness, extraItems: readonly string[]): () => void {
  let cancelled = false;
  const guard =
    (fn: () => void) =>
    () => {
      if (!cancelled) fn();
    };

  fontsLoaded().then(guard(() => r.done("fonts")), (e) =>
    guard(() => r.fail("fonts", String(e)))()
  );

  // `?without=hero-plates`: disabled plates count as decoded.
  for (const { id, url } of HERO_PLATE_URLS) {
    if (!layerEnabled("hero-plates")) {
      r.done(id);
      continue;
    }
    decodeImage(url).then(guard(() => r.done(id)), (e) =>
      guard(() => r.fail(id, String(e instanceof Error ? e.message : e)))()
    );
  }

  heldPipelines.clear();
  for (const id of extraItems) {
    // A manifest id (koi, terrarium) is held, not added: its real report waits for `finish`.
    if (MANIFEST.some((entry) => entry.id === id)) heldPipelines.add(id);
    else r.register(id, 100);
  }

  const stopWarmups = startWarmupItem(r);

  return () => {
    cancelled = true;
    stopWarmups();
  };
}

const OK: WarmResult = { ok: true };

/**
 * The `warmups` item: the warm-up scheduler (`core/warmup.ts`) starts at once and runs at full
 * speed while the loader is up, and the item is done when every registered warm-up has settled.
 * One task later than the call, so every component of the first mount has registered its warm-up
 * (their effects run in the same flush as the loader's); the Awards arena, whose chunk loads
 * later, reserves its name at import (`declareWarmup`). Full speed ends with the loader (ready or
 * disposed): after it the scheduler is idle-only again.
 */
function startWarmupItem(r: Readiness): () => void {
  setWarmupFullSpeed(true);
  let cancelled = false;
  const timer = window.setTimeout(() => {
    if (cancelled) return;
    startWarmups();
    void whenAllWarm().then(() => {
      if (!cancelled) reportPipelineWarm("warmups", OK);
    });
  }, 0);
  // The counter follows the scheduler: warm-ups settled out of warm-ups known so far (never the whole
  // until it is warm, so a warm-up that registers late cannot make the item look finished).
  const unsubscribe = subscribeWarmup((st) => {
    if (!cancelled && st.total > 0) r.report("warmups", Math.min(0.95, st.settled / st.total));
  });
  void r.whenReady().then(() => setWarmupFullSpeed(false));
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
    unsubscribe();
    setWarmupFullSpeed(false);
  };
}
