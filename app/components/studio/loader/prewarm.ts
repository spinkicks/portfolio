/**
 * The prewarm tour: the last readiness item of the loader.
 *
 * The browser compiles its own GPU programs (Skia programs for tile raster and canvas 2D, and the display
 * compositor's programs for the tilted Projects sheet, shadows and clips) the first time a paint or layer
 * effect is drawn. Measured in `docs/perf/scroll-diagnosis.md` section 10d, those links stall the GPU process
 * during the visitor's first scroll. No page code owns them, so the only way to do them early is to draw the
 * page: once every other item has settled, the tour scrolls the document through all of it, stop by stop,
 * under the loader, and puts it back where it was.
 *
 * What it does, in order:
 *   1. waits until every other readiness item has settled (the counter cannot reach 60 before this item is done);
 *   2. measures the page (the browser clamps a huge offset to the maximum scroll: no layout property is read);
 *   3. visits the stops of `planStops` going down and then back up through the same stops (several of the page's
 *      transforms and clips are drawn differently in each direction), moving to each in `RAMP_FRAMES` frames, every
 *      second stop half a CSS pixel off the whole-pixel grid; at each stop it stays until the frames are on time again
 *      (`Dwell`), between a floor and a ceiling;
 *   4. returns to the position it started from (the loader has put the page at 0), and stays there until the Hero's own
 *      observers have seen it (the Hero layers are running again) and frames are on time;
 *   5. waits until every `<img>` the tour brought into view, and every image a section fetched ahead with `new Image()`
 *      (`core/pendingImages.ts`: the Archive previews), is loaded and decoded (network-bound: no time limit);
 *   6. reports `prewarm` done.
 *
 * The page's own scroll listeners see the tour like any scroll: the programs are linked by the page doing what it
 * does when it scrolls, which is the point. Everything those listeners drive is a function of `scrollY`, so after
 * the return to the start the page is as it was (checked in `tests/studio/loader.spec.ts` and by stills).
 *
 * Switches: `?prewarm=off` runs no tour; `?prewarm=on` is the default (every tier). Measurement only:
 * `&prewarmStep=<fraction of the viewport>`, `&prewarmDwell=<frames>` (a fixed dwell instead of the adaptive one),
 * `&prewarmRamp=<frames>` (1: jump), `&prewarmFrac=<css px>` (0: whole pixels only), `&prewarmBounce=0` (down only),
 * `&prewarmOpacity=<0..1>` (the loader's opacity during the tour).
 *
 * No layout read in a frame callback, no scroll listener, no raw `requestAnimationFrame` (`core/frameTick`).
 */

import { runFrames } from "../core/frameTick";
import { whenTrackedImagesSettled } from "../core/pendingImages";
import { PREWARM_ITEM_ID } from "./prewarmStart";
import type { PrewarmOptions } from "./prewarmStart";
import { DEFAULT_DWELL, Dwell, FAST_REPEAT_DWELL, FixedDwell, FramePacer, planStops } from "./prewarmPlan";
import type { ItemHandle, Readiness } from "./readiness";

/** The share of the item that the stops take; the return and the images take the rest. */
const STOPS_SHARE = 0.8;
/**
 * One stop per this fraction of the viewport height. Measured (section 10d of `docs/perf/scroll-diagnosis.md`): 0.8 and 0.5
 * left display-compositor programs of the Projects sheet that appear only at some positions; 0.25 with the ramp below left none.
 */
const STEP_FRACTION = 0.25;
/** Fast coarse verification step for cached repeat visits (escalates to STEP_FRACTION on any stall). */
const FAST_REPEAT_STEP_FRACTION = 0.75;
/**
 * The move to a stop takes this many frames of equal steps (a real scroll moves, and the page's transforms and clips are
 * drawn differently while moving), and every second stop sits half a CSS pixel off the whole-pixel grid (the damper writes
 * fractional offsets, which the browser draws with anti-aliased edges that a whole-pixel jump never produces).
 */
const RAMP_FRAMES = 2;
const HALF_PIXEL = 0.5;
/**
 * The loader's opacity during the tour. The loader is an opaque cover, and the display compositor does not draw what an
 * opaque cover hides, so the programs of the layers it would have drawn (the tilted Projects sheet, rounded clips) would
 * still link during the visitor's first scroll. A cover just below 1 is drawn with blending, so everything under it is
 * drawn too. Measured (section 10d): at 1, three compositor programs (13-18 ms) remain after the loader; at 0.999, none.
 * The cover is restored to its own opacity when the tour ends.
 */
const COVER_OPACITY = 0.999;
/** Frames at the start position before the Hero check and the quiet check count. */
const HOME_MIN_FRAMES = 4;

function mark(name: string): void {
  try {
    performance.mark(name);
  } catch {
    // User Timing unavailable: marks are a convenience only.
  }
}

function numberParam(name: string, fallback: number): number {
  const raw = new URLSearchParams(window.location.search).get(name);
  const v = raw === null || raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

/** True when every item other than `prewarm` has settled (done or failed). */
function othersSettled(readiness: Readiness): boolean {
  for (const item of readiness.snapshot().items) {
    if (item.id !== PREWARM_ITEM_ID && item.status === "pending") return false;
  }
  return true;
}

/** `<img>` elements that are part of the page (not the loader's own pictures). */
function pageImages(): HTMLImageElement[] {
  const out: HTMLImageElement[] = [];
  for (const img of Array.from(document.images)) {
    if (img.closest("[data-loader]")) continue;
    out.push(img);
  }
  return out;
}

/**
 * Resolves when every image in `images` is loaded and decoded (or has failed: a broken image changes nothing the
 * visitor could wait for). No time limit: a slow network is waited for, as for the fonts and the Hero plates.
 */
export function whenDecoded(images: readonly HTMLImageElement[]): Promise<void> {
  return Promise.all(
    images.map((img) =>
      typeof img.decode === "function"
        ? img.decode().then(
            () => undefined,
            () => undefined
          )
        : Promise.resolve()
    )
  ).then(() => undefined);
}

/**
 * Runs the tour once the other items have settled, and reports `item` done when it has ended. Returns a cleanup that
 * stops the tour, restores the cover and the position. (`prewarmStart.ts` registers the item and loads this module.)
 */
export function runPrewarm(readiness: Readiness, item: ItemHandle, options: PrewarmOptions): () => void {
  const { held } = options;

  const search = new URLSearchParams(window.location.search);
  const hasManualOverride =
    search.has("prewarmStep") ||
    search.has("prewarmDwell") ||
    search.has("prewarmRamp") ||
    search.has("prewarmBounce");
  const stepFraction = numberParam("prewarmStep", STEP_FRACTION);
  const fixedFrames = Math.round(numberParam("prewarmDwell", 0));
  let rampFrames = Math.round(numberParam("prewarmRamp", RAMP_FRAMES));
  const bounce = search.get("prewarmBounce") !== "0";
  const fraction = numberParam("prewarmFrac", HALF_PIXEL);
  const opacity = Math.min(1, numberParam("prewarmOpacity", COVER_OPACITY));
  const loaderRoot = document.querySelector<HTMLElement>("[data-loader]");
  const cachedRepeat = loaderRoot?.dataset.loaderForm === "short";
  const adaptiveFastEnabled = !hasManualOverride && fixedFrames === 0;

  let disposed = false;
  let started = false;
  let startY = 0;
  let stopFrames: (() => void) | null = null;
  let unsubscribe: (() => void) | null = null;
  let io: IntersectionObserver | null = null;

  const restoreCover = () => {
    if (loaderRoot) loaderRoot.style.opacity = "";
  };

  const finish = () => {
    restoreCover();
    io?.disconnect();
    io = null;
    mark("prewarm:end");
    if (!held) item.done();
  };

  const begin = () => {
    if (started || disposed) return;
    started = true;
    unsubscribe?.();
    unsubscribe = null;
    mark("prewarm:start");

    startY = window.scrollY;
    // Where the browser clamps a huge offset is the maximum scroll (no layout property is read).
    window.scrollTo(0, 1e7);
    const maxY = window.scrollY;
    window.scrollTo(0, startY);
    const vh = window.innerHeight;
    let fastRepeatMode = adaptiveFastEnabled && cachedRepeat;
    if (fastRepeatMode) rampFrames = 1;
    const fullDown = planStops(maxY, vh, stepFraction);
    const initialDown = fastRepeatMode
      ? planStops(maxY, vh, FAST_REPEAT_STEP_FRACTION)
      : fullDown;
    let downCount = initialDown.length;
    // Down to the end and back up through the same stops on a fresh/cold GPU cache.
    // On a cached repeat visit we start with a fast coarse down-sweep (~0.5-1.0 s) and
    // immediately escalate to the full down-and-up tour if ANY stop incurs a late frame.
    let stops =
      bounce && !fastRepeatMode
        ? [...initialDown, ...initialDown.slice(0, -1).reverse()]
        : [...initialDown];
    if (stops.length === 0) {
      finish();
      return;
    }
    if (loaderRoot && opacity < 1) loaderRoot.style.opacity = String(opacity);

    // Every image the tour brings into view (a viewport-sized window, no margin): awaited at the end.
    const seen = new Set<HTMLImageElement>();
    const observed = new Set<HTMLImageElement>();
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) if (e.isIntersecting && e.target instanceof HTMLImageElement) seen.add(e.target);
        },
        { threshold: 0 }
      );
    }
    const observeNewImages = () => {
      if (!io) return;
      for (const img of pageImages()) {
        if (observed.has(img)) continue;
        observed.add(img);
        io.observe(img);
      }
    };
    observeNewImages();

    const heroZone = document.querySelector<HTMLElement>('[data-zone="hero"]');
    const pacer = new FramePacer();
    const adaptive = fixedFrames === 0;
    let dwell: Dwell | FixedDwell = adaptive
      ? new Dwell(fastRepeatMode ? FAST_REPEAT_DWELL : DEFAULT_DWELL)
      : new FixedDwell(fixedFrames);
    const homeDwell = new Dwell({ ...DEFAULT_DWELL, floorFrames: HOME_MIN_FRAMES, quietFrames: 3 });
    let phase: "tour" | "home" = "tour";
    let index = 0; // the stop being held
    let homeFrames = 0;
    let stalledStops = 0;
    let evaluatedWarmDown = false;

    // A move to the next stop: a jump, or (`prewarmRamp`) that many frames of equal steps, like a real scroll.
    let moveFrom = startY;
    let moveTo = startY;
    let moveLeft = 0;
    let moveTotal = 0;
    let written = startY;
    const write = (y: number) => {
      written = y;
      window.scrollTo(0, y);
    };
    const go = (now: number, y: number) => {
      moveFrom = written;
      moveTo = y;
      moveTotal = moveLeft = Math.max(1, rampFrames);
      if (rampFrames <= 1) {
        write(y);
        moveLeft = 0;
        beginDwell(now);
      }
    };
    const beginDwell = (now: number) => {
      if (dwell instanceof Dwell) dwell.begin(now);
      else dwell.begin();
    };
    /** One frame of a ramp; returns true while it is still moving. */
    const ramp = (now: number): boolean => {
      if (moveLeft <= 0) return false;
      moveLeft--;
      write(moveFrom + ((moveTo - moveFrom) * (moveTotal - moveLeft)) / moveTotal);
      if (moveLeft === 0) beginDwell(now);
      return true;
    };

    let primed = false;
    stopFrames = runFrames((now) => {
      if (disposed) return false;
      const dt = pacer.push(now);
      const onTime = pacer.isOnTime(dt);
      if (!primed) {
        primed = true;
        go(now, stops[0]);
        return true;
      }
      if (ramp(now)) return true;
      if (phase === "tour") {
        const leave = dwell instanceof Dwell ? dwell.frame(now, onTime) : dwell.frame();
        if (!leave) return true;
        if (dwell instanceof Dwell && dwell.hadStall) {
          stalledStops++;
          // Safety escalation: a cached repeat visit hit a GPU/raster stall (e.g. GPU disk cache
          // was cleared or driver updated). Switch immediately to the thorough full tour.
          if (fastRepeatMode) {
            fastRepeatMode = false;
            rampFrames = RAMP_FRAMES;
            dwell = new Dwell(DEFAULT_DWELL);
            const currentY = stops[index] ?? 0;
            const remainingDown = fullDown.filter((y) => y > currentY);
            const fullReturn = bounce ? fullDown.slice(0, -1).reverse() : [];
            stops = [...stops.slice(0, index + 1), ...remainingDown, ...fullReturn];
            downCount = index + 1 + remainingDown.length;
          }
        }
        item.report(((index + 1) / stops.length) * STOPS_SHARE);
        if (index === downCount - 1) {
          observeNewImages();
          // Warm-GPU shortcut on fresh-HTTP tabs: if EVERY quarter-viewport stop from top to
          // bottom ran with 0 late frames, the GPU shader cache is already warm; skip the reverse pass.
          if (adaptiveFastEnabled && !fastRepeatMode && !evaluatedWarmDown && stalledStops === 0) {
            evaluatedWarmDown = true;
            stops = stops.slice(0, downCount);
          }
        }
        index++;
        if (index < stops.length) {
          go(now, stops[index] + (index % 2 === 1 ? fraction : 0));
        } else {
          observeNewImages();
          phase = "home";
          write(startY);
          homeDwell.begin(now);
        }
        return true;
      }
      // Home: the position is the start again; wait for the Hero's observers and for quiet frames.
      homeFrames++;
      const quiet = homeDwell.frame(now, onTime);
      // (Only meaningful at the top of the page: a start position further down legitimately has the Hero covered.)
      const heroCovered = startY <= 1 && (heroZone?.hasAttribute("data-hero-covered") ?? false);
      if (!quiet || homeFrames < HOME_MIN_FRAMES || heroCovered) return true;
      stopFrames = null;
      item.report(STOPS_SHARE + 0.1);
      mark("prewarm:home");
      // The images the tour brought into view: loaded and decoded before the reveal.
      void Promise.all([whenDecoded([...seen]), whenTrackedImagesSettled()]).then(() => {
        if (!disposed) finish();
      });
      return false;
    });
  };

  const check = () => {
    if (!started && !disposed && othersSettled(readiness)) begin();
  };
  unsubscribe = readiness.subscribe(check);
  // The other items may already be settled: check on the next task, after `seal()`.
  window.setTimeout(check, 0);

  return () => {
    disposed = true;
    unsubscribe?.();
    stopFrames?.();
    io?.disconnect();
    restoreCover();
    // The loader's own dispose puts the page at 0 after this.
  };
}
