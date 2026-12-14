/**
 * Loader controller (stage 1): everything the loader does after mount, outside
 * React. `StudioLoader.tsx` renders the markup and calls `startLoader` once.
 *
 * Sequence: the counter climbs with readiness; pictures flip (hard cut) in the
 * full form; when the counter reads 60 the window cuts to the live Hero
 * background (the real Hero section, scaled down behind the opening); after a
 * hold of one picture slot (`HOLD_MS`, 750 ms) it expands; when the expansion ends `onRelease` unmounts the
 * loader. Reduced motion cross-fades instead. No timeout reveals early: the
 * only thing that starts the reveal is the counter reaching 60, which needs
 * `Readiness.isReady()`.
 */

import { runFrames } from "../core/frameTick";
import { HOOKS } from "../core/testHooks";
import { CounterStepper, twoDigits } from "./counter";
import { loaderGeometry, type LoaderGeometry } from "./geometry";
import { beginReadinessCycle, startStage1Items } from "./items";
import { currentLoaderParams, type LoaderParams } from "./params";
import { startPrewarm } from "./prewarmStart";
import {
  LOADER_PICTURES,
  PICTURE_DWELL_MS,
  loadPicture,
} from "./pictures";
import {
  GPU_PIPELINE_ITEMS_AT_START,
  GPU_PIPELINE_REPORT_TIMEOUT_MS,
  GPU_PIPELINE_TIMEOUT_REASON,
  type Readiness,
  type ReadinessReport,
} from "./readiness";
import { isCachedRepeatVisit } from "./repeatVisit";
import { startCrossFade, startExpansion } from "./reveal";

export type LoaderPhase = "loading" | "cut" | "expanding" | "done";

/** Holds the reveal while the visitor reads the notice's steps or a test holds it. */
export interface RevealGate {
  setStepsOpen(open: boolean): void;
  setHeld(held: boolean): void;
  whenClear(): Promise<void>;
}

export function createRevealGate(): RevealGate {
  let stepsOpen = false;
  let held = false;
  const waiters = new Set<() => void>();
  const flush = () => {
    if (stepsOpen || held) return;
    for (const w of [...waiters]) w();
    waiters.clear();
  };
  return {
    setStepsOpen(open) {
      stepsOpen = open;
      flush();
    },
    setHeld(h) {
      held = h;
      flush();
    },
    whenClear() {
      if (!stepsOpen && !held) return Promise.resolve();
      return new Promise<void>((resolve) => waiters.add(resolve));
    },
  };
}

export interface LoaderApi {
  phase: LoaderPhase;
  form: "full" | "short";
  /** Counter value on screen. */
  display(): number;
  /** Readiness progress, 0..1. */
  progress(): number;
  snapshot(): ReadinessReport;
  /** `?loader=hold`: starts the expansion (after the cut). */
  release(): void;
  /** `?loaderHold=<id>`: finish or fail an extra item. */
  finish(id: string): void;
  fail(id: string, reason: string): void;
}

declare global {
  interface Window {
    __loader?: LoaderApi;
  }
}

export interface LoaderEnv {
  root: HTMLElement;
  gate: RevealGate;
  /** Called once when the expansion (or cross-fade) has ended: unmount the loader. */
  onRelease: () => void;
}

export interface LoaderHandle {
  dispose(): void;
}

function mark(name: string): void {
  try {
    performance.mark(name);
  } catch {
    // User Timing unavailable: marks are a convenience only.
  }
}

const WHEEL_BLOCK: AddEventListenerOptions = { capture: true, passive: false };

/**
 * Scale the live Hero down to the loader's window (the cut); the expansion grows it back.
 *
 * The hint is what keeps the first seconds after the loader smooth. Without it Chrome redraws the Hero's layers
 * at the reduced scale for the hold (52 textures on a 1440 by 822 window at 2x), drops them when the expansion
 * starts, and frees all of them in one batch five seconds later. That lands 3.95 s after the loader has gone,
 * and a visitor who is scrolling at that moment gets one frame of 15 to 46 ms (120 Hz display, 14 of 14 runs).
 * With the hint the layers keep the full-resolution textures they already have and the compositor scales those:
 * nothing is drawn again, so there is nothing to free. `dispose` clears it with the transform.
 */
function scaleHeroToWindow(hero: HTMLElement, g: LoaderGeometry): void {
  hero.style.willChange = "transform";
  hero.style.transformOrigin = `${g.vw / 2}px ${g.vh / 2}px`;
  hero.style.transform = `scale(${g.s0})`;
}

export function startLoader(env: LoaderEnv): LoaderHandle {
  const { root, gate } = env;
  const params: LoaderParams = currentLoaderParams();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const repeat = params.form === "auto" ? isCachedRepeatVisit() : params.form === "short";
  const readiness: Readiness = beginReadinessCycle();
  const stepper = new CounterStepper();
  const digits = root.querySelector<HTMLElement>("[data-counter]");
  const digitsText = digits?.firstChild ?? null;
  const pictureLayer = root.querySelector<HTMLElement>(".studio-loader-content");

  let phase: LoaderPhase = "loading";
  let disposed = false;
  let sixtyHandled = false;
  let stopFrames: (() => void) | null = null;
  let pictureTimer = 0;
  /** True while the picture loop is running: the cut to the Hero background then waits for its next tick. */
  let cutOnBeat = false;
  let expansion: ReturnType<typeof startExpansion> | null = null;
  let fade: ReturnType<typeof startCrossFade> | null = null;
  let hero: HTMLElement | null = null;
  const restoreInert: (() => void)[] = [];
  let unsubscribe: (() => void) | null = null;
  let stopItems: (() => void) | null = null;
  let stopPipelineGuard: (() => void) | null = null;
  let stopPrewarm: (() => void) | null = null;
  let api: LoaderApi | null = null;

  const setPhase = (p: LoaderPhase) => {
    phase = p;
    root.dataset.loaderPhase = p;
    if (api) api.phase = p;
  };

  const write = (value: number) => {
    if (digitsText) digitsText.nodeValue = twoDigits(value);
  };

  // --- Page lock: no wheel input reaches the scroll damper, nothing behind
  // --- the loader takes focus, the page sits at the top.
  const blockWheel = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  if (!params.skip) window.addEventListener("wheel", blockWheel, WHEEL_BLOCK);
  if (!params.skip) window.scrollTo(0, 0);
  const parent = params.skip ? null : root.parentElement;
  if (parent) {
    for (const el of Array.from(parent.children)) {
      if (el === root || el.hasAttribute("data-loader-keep")) continue;
      if (el instanceof HTMLElement && !el.inert) {
        el.inert = true;
        restoreInert.push(() => {
          el.inert = false;
        });
      }
    }
  }

  // --- Pictures (hard cuts). Reduced motion and pinned shots show one picture.
  const pictures: HTMLElement[] = [];
  const first = root.querySelector<HTMLElement>('[data-pic="0"]');
  if (first) pictures.push(first);
  let shownIndex = 0;
  const showPicture = (i: number) => {
    if (i === shownIndex || !pictures[i]) return;
    pictures[shownIndex].dataset.on = "false";
    pictures[i].dataset.on = "true";
    shownIndex = i;
  };
  // The sequence plays on every visit, a cached repeat visit included (decision O17).
  const flipping = !reduced && params.pin === null && LOADER_PICTURES.length > 1;

  if (flipping && pictureLayer) {
    // Fetched one after another at low priority; one that fails is skipped.
    void (async () => {
      for (let i = 1; i < LOADER_PICTURES.length; i++) {
        if (disposed || sixtyHandled) return;
        try {
          const img = await loadPicture(i);
          if (disposed || sixtyHandled) return;
          img.dataset.on = "false";
          pictureLayer.appendChild(img);
          pictures.push(img);
        } catch (e) {
          console.warn(`[loader] picture ${i} skipped: ${e instanceof Error ? e.message : e}`);
        }
      }
    })();
    // Each picture stays PICTURE_DWELL_MS; the clock is wall time, so a late
    // timer makes one cut, never two.
    const tick = () => {
      if (disposed) return;
      if (sixtyHandled) {
        // The counter reached 60 during this picture's slot. The picture has now had its full
        // slot, so the Hero background takes the next one, on the beat like any other picture.
        cutOnBeat = false;
        cut();
        return;
      }
      if (pictures.length > 1) showPicture((shownIndex + 1) % pictures.length);
      pictureTimer = window.setTimeout(tick, PICTURE_DWELL_MS);
    };
    cutOnBeat = true;
    pictureTimer = window.setTimeout(tick, PICTURE_DWELL_MS);
  } else if (params.pin !== null && pictureLayer) {
    // Pinned shots: the picture index follows `?freeze` when present.
    const idx = HOOKS.freezeMs === null ? 0 : Math.floor(HOOKS.freezeMs / PICTURE_DWELL_MS) % LOADER_PICTURES.length;
    if (idx > 0) {
      void loadPicture(idx).then((img) => {
        if (disposed) return;
        img.dataset.on = "false";
        pictureLayer.appendChild(img);
        pictures[idx] = img;
        showPicture(idx);
      }, () => undefined);
    }
  }

  // --- The reveal.
  const finishRelease = () => {
    if (disposed || phase === "done") return;
    mark("loader:end");
    setPhase("done");
    env.onRelease();
  };

  const startReveal = async () => {
    await gate.whenClear();
    if (disposed) return;
    if (!hero) {
      finishRelease();
      return;
    }
    const g = loaderGeometry(window.innerWidth, window.innerHeight);
    scaleHeroToWindow(hero, g);
    setPhase("expanding");
    mark("loader:expand-start");
    const run = startExpansion(root, hero, g);
    expansion = run;
    void run.finished.then(() => {
      if (!disposed) finishRelease();
    });
  };

  const onResizeDuringReveal = () => {
    // Geometry changed under a running expansion: land it now.
    expansion?.finish();
  };

  // The cut: the window stops showing a picture and shows the real Hero background, which then
  // holds for one picture slot (HOLD_MS) before the expansion.
  const cut = () => {
    if (disposed || phase !== "loading") return;
    window.clearTimeout(pictureTimer);
    hero = document.querySelector<HTMLElement>("[data-hero-stage]");
    if (hero) {
      // In one task, scale the live Hero to fit the opening and hide the picture.
      scaleHeroToWindow(hero, loaderGeometry(window.innerWidth, window.innerHeight));
    }
    root.setAttribute("data-loader-cut", "");
    setPhase("cut");
    mark("loader:cut");
    window.addEventListener("resize", onResizeDuringReveal, { passive: true });
    void startReveal();
  };

  const onSixty = () => {
    if (sixtyHandled || disposed) return;
    sixtyHandled = true;
    mark("loader:sixty");
    if (reduced) {
      window.clearTimeout(pictureTimer);
      setPhase("expanding");
      const f = startCrossFade(root);
      fade = f;
      void f.finished.then(() => {
        if (!disposed) finishRelease();
      });
      return;
    }
    // While pictures are flipping, the one on screen keeps its full slot: the picture timer's next
    // tick makes the cut (at most PICTURE_DWELL_MS from now). A single still picture has no beat
    // to wait for.
    if (cutOnBeat) return;
    cut();
  };

  // --- Counter.
  const frame = (now: number): boolean => {
    const target = params.pin !== null ? Math.min(params.pin >= 1 ? 60 : 59, Math.floor(60 * params.pin)) : readiness.counterTarget();
    if (stepper.step(now, target)) write(stepper.value);
    if (stepper.value >= 60) {
      stopFrames = null;
      onSixty();
      return false;
    }
    if (stepper.value >= target) {
      stopFrames = null; // asleep until the target rises
      return false;
    }
    return true;
  };
  const wake = () => {
    if (disposed || stopFrames || sixtyHandled) return;
    stopFrames = runFrames(frame);
  };

  // --- Test API and switches.
  gate.setHeld(params.hold);
  api = params.active
    ? {
        phase,
        form: repeat ? "short" : "full",
        display: () => stepper.value,
        progress: () => readiness.progress(),
        snapshot: () => readiness.snapshot(),
        release: () => gate.setHeld(false),
        finish: (id) => readiness.done(id),
        fail: (id, reason) => readiness.fail(id, reason),
      }
    : null;
  if (api) window.__loader = api;
  root.dataset.loaderForm = repeat ? "short" : "full";
  setPhase("loading");
  mark("loader:start");

  if (params.skip) {
    finishRelease();
    return { dispose };
  }

  unsubscribe = readiness.subscribe(wake);
  stopItems = startStage1Items(readiness, params.extraItems);
  const pic0 = first?.querySelector("img") ?? null;
  if (pic0 && typeof pic0.decode === "function") {
    pic0.decode().then(
      () => readiness.done("loader-picture-1"),
      (e) => readiness.fail("loader-picture-1", String(e instanceof Error ? e.message : e))
    );
  } else {
    readiness.done("loader-picture-1");
  }
  // A GPU pipeline that never reports (and never fails) must not keep the loader up forever.
  stopPipelineGuard = readiness.failIfOpenAfter(
    GPU_PIPELINE_ITEMS_AT_START,
    GPU_PIPELINE_REPORT_TIMEOUT_MS,
    GPU_PIPELINE_TIMEOUT_REASON
  );
  // The prewarm tour (prewarm.ts) registers its own item, so it must come before the seal. A pinned shot
  // (`?loader=<0..1>`) never reveals, and nothing may scroll under it.
  if (params.pin === null) {
    stopPrewarm = startPrewarm(readiness, { mode: params.prewarm, held: params.extraItems.includes("prewarm") });
  }
  readiness.seal();

  if (params.pin !== null) {
    stepper.set(Math.min(params.pin >= 1 ? 60 : 59, Math.floor(60 * params.pin)));
    write(stepper.value);
    if (params.pin >= 1) onSixty();
  } else {
    wake();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopFrames?.();
    unsubscribe?.();
    window.clearTimeout(pictureTimer);
    window.removeEventListener("wheel", blockWheel, WHEEL_BLOCK);
    window.removeEventListener("resize", onResizeDuringReveal);
    stopItems?.();
    stopPipelineGuard?.();
    stopPrewarm?.();
    expansion?.cancel();
    fade?.cancel();
    if (hero) {
      hero.style.transform = "";
      hero.style.transformOrigin = "";
      hero.style.willChange = "";
    }
    for (const restore of restoreInert) restore();
    window.scrollTo(0, 0);
  }

  return { dispose };
}
