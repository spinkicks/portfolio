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
import { Readiness } from "./readiness";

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
];

let current: Readiness | null = null;

function newCycle(): Readiness {
  const r = new Readiness();
  for (const entry of MANIFEST) r.register(entry.id, entry.weight);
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

  for (const id of extraItems) r.register(id, 100);

  return () => {
    cancelled = true;
  };
}
