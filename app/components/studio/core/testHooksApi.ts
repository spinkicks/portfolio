/**
 * On-demand part of the P0-05 test hooks: imported by `testHooks.ts` only when
 * a hook parameter is in the URL, so none of it ships in the initial JS.
 *
 * - logs each invalid or ignored parameter once with `console.warn`;
 * - injects the layer style: elements marked `data-perf-layer="<id>"` of a
 *   disabled layer get `display: none` (their effects already created
 *   nothing), and under `?null=1` elements marked `data-perf-null="<id>"` get
 *   a flat fill with their content hidden. Applying this after hydration keeps
 *   the first client render identical to the server HTML;
 * - defines `window.__hooks` = `{ hooks, freezeCss?, nullUnsupported? }`.
 */

import { layerEnabled } from "./testHooks";
import { HOOKS, HOOKS_ACTIVE, layerNull, NULL_FILL, type TestHooks } from "./testHooksCore";

/** Layer IDs from `docs/perf/tasks/CONVENTIONS.md`. */
const LAYER_IDS =
  "hero-plates hero-clouds hero-fog hero-particles wave koi terrarium wind damper projects-sheet projects-sky gallery-sky gallery-mountains gallery-fog archive-preview experience-deck awards-arena editorial footer-ridgeline".split(
    " "
  );

/**
 * Elements shared by several layers carry all their IDs in one marker
 * (`data-perf-layer="a b"`) and are hidden only when every one is disabled:
 * the Projects section holds the sheet and the sky canvas.
 */
const LAYER_GROUPS = ["projects-sheet projects-sky"];

function warn(message: string) {
  console.warn(`[testHooks] ${message}`);
}

function warnInvalid(p: URLSearchParams, h: TestHooks) {
  for (const name of ["freeze", "seed"] as const) {
    const raw = p.get(name);
    if (raw !== null && (name === "freeze" ? h.freezeMs : h.seed) === null) {
      warn(`?${name}=${raw} is not a number; ignored`);
    }
  }
  for (const name of ["only", "without"] as const) {
    const raw = p.get(name);
    if (raw === null) continue;
    for (const id of raw.split(",")) {
      if (!LAYER_IDS.includes(id)) warn(`?${name}: unknown layer "${id}" ignored`);
    }
  }
  const nullRaw = p.get("null");
  if (nullRaw !== null && nullRaw !== "1") warn(`?null=${nullRaw} ignored (only ?null=1)`);
  if (nullRaw === "1" && !h.only) warn("?null=1 without ?only is ignored");
  const tier = p.get("tier");
  if (tier !== null && h.tier === null) warn(`?tier=${tier} is not high, low or software; ignored`);
}

/**
 * `window.__hooks.freezeCss()`: every running CSS/Web animation is finished
 * (finite iterations) or paused at `currentTime = freezeMs` (infinite).
 * Returns the number of animations handled.
 */
function freezeCssAt(freezeMs: number): number {
  if (typeof document === "undefined" || !document.getAnimations) return 0;
  let n = 0;
  for (const anim of document.getAnimations()) {
    const timing = anim.effect?.getTiming?.();
    if (timing && Number.isFinite(Number(timing.iterations))) {
      try {
        anim.finish();
      } catch {
        anim.pause();
      }
    } else {
      anim.pause();
      anim.currentTime = freezeMs;
    }
    n++;
  }
  return n;
}

function installHooksApi(h: TestHooks): void {
  warnInvalid(new URLSearchParams(location.search), h);
  if (!HOOKS_ACTIVE) return;
  let css = "";
  for (const id of LAYER_IDS) {
    if (!layerEnabled(id)) css += `[data-perf-layer="${id}"]{display:none!important}`;
    if (layerNull(id)) {
      const sel = `[data-perf-null="${id}"]`;
      // Images: their own content is pushed out of the box so only the fill shows.
      css += `${sel}{background:${NULL_FILL}!important}${sel} *{visibility:hidden!important}img${sel}{object-position:-100000px 0!important}`;
    }
  }
  for (const group of LAYER_GROUPS) {
    if (group.split(" ").every((id) => !layerEnabled(id))) {
      css += `[data-perf-layer="${group}"]{display:none!important}`;
    }
  }
  if (css && typeof document !== "undefined") {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
  }
  const api: Record<string, unknown> = { hooks: h };
  // Layers with no pixels of their own cannot draw a null fill.
  if (h.nullFill && h.only?.has("damper")) {
    api.nullUnsupported = ["damper"];
    warn("?null=1: damper has no pixels (nullUnsupported)");
  }
  const freezeMs = h.freezeMs;
  if (freezeMs !== null) api.freezeCss = () => freezeCssAt(freezeMs);
  Object.defineProperty(globalThis, "__hooks", {
    value: Object.freeze(api),
    enumerable: false,
    configurable: true,
    writable: false,
  });
}

// Imported for its effect, only by `testHooks.ts` when a hook parameter is present.
installHooksApi(HOOKS);
