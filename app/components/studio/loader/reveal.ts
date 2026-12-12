/**
 * The expansion (DESIGN "The final picture and the expansion"): the paper
 * panels slide away and the Hero, scaled down behind the opening, scales up
 * to its natural size. Web Animations only, `transform` and `opacity` only:
 * nothing here reads or changes layout, and no JavaScript runs per frame.
 *
 * Why this is exact: with eased progress `e`, every panel edge and the Hero
 * scale `s0 + (1 - s0) * e` are linear in `e`, so one shared easing keeps them
 * in lockstep. `s0 >= w0 / vw` and `s0 >= h0 / vh`, so the scaled Hero always
 * covers the opening. At `e = 1` the panels are off screen and the Hero scale
 * is 1: the opening has become the screen and the Hero is at its natural size.
 */

import type { LoaderGeometry } from "./geometry";
import { PICTURE_DWELL_MS } from "./pictures";

/**
 * How long the Hero background sits in the window before the expansion starts: one picture slot,
 * so it reads as the last picture of the sequence (decision O17).
 */
export const HOLD_MS = PICTURE_DWELL_MS;
export const EXPAND_MS = 1100;
export const FADE_MS = 200;
export const REDUCED_FADE_MS = 300;
export const EXPAND_EASING = "cubic-bezier(0.76, 0, 0.24, 1)";

export interface Expansion {
  /** Resolves when the Hero animation ends (or `finish()` is called). Never rejects. */
  finished: Promise<void>;
  /** Jump every animation to its end (used when the window is resized mid-way). */
  finish(): void;
  cancel(): void;
}

export function startExpansion(
  root: HTMLElement,
  hero: HTMLElement,
  g: LoaderGeometry
): Expansion {
  const timing: KeyframeAnimationOptions = {
    delay: HOLD_MS,
    duration: EXPAND_MS,
    easing: EXPAND_EASING,
    fill: "both",
  };
  const animations: Animation[] = [];

  hero.style.transformOrigin = `${g.vw / 2}px ${g.vh / 2}px`;
  const heroAnimation = hero.animate(
    [{ transform: `scale(${g.s0})` }, { transform: "scale(1)" }],
    timing
  );
  animations.push(heroAnimation);

  const slide = (name: string, axis: "X" | "Y", distance: number) => {
    const panel = root.querySelector<HTMLElement>(`[data-loader-panel="${name}"]`);
    if (!panel) return;
    animations.push(
      panel.animate(
        [{ transform: `translate${axis}(0px)` }, { transform: `translate${axis}(${distance}px)` }],
        timing
      )
    );
  };
  // One pixel further than the edge, so the anti-aliased edge column of each
  // panel's raster does not stay on screen at the end.
  slide("top", "Y", -(g.y0 + 1));
  slide("bottom", "Y", g.y0 + 1);
  slide("left", "X", -(g.x0 + 1));
  slide("right", "X", g.x0 + 1);

  // Label, counter and notice fade in the first 200 ms of the expansion.
  root.querySelectorAll<HTMLElement>("[data-loader-fade]").forEach((el) => {
    animations.push(
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        delay: HOLD_MS,
        duration: FADE_MS,
        easing: "linear",
        fill: "both",
      })
    );
  });

  return {
    finished: heroAnimation.finished.then(
      () => undefined,
      () => undefined
    ),
    finish() {
      for (const a of animations) {
        try {
          a.finish();
        } catch {
          // an animation with no end cannot be finished; nothing to do
        }
      }
    },
    cancel() {
      for (const a of animations) a.cancel();
      hero.style.transform = "";
      hero.style.transformOrigin = "";
    },
  };
}

/** Reduced motion: no expansion, the loader cross-fades to the Hero. */
export function startCrossFade(root: HTMLElement): { finished: Promise<void>; cancel(): void } {
  const a = root.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: REDUCED_FADE_MS,
    easing: "linear",
    fill: "forwards",
  });
  return {
    finished: a.finished.then(
      () => undefined,
      () => undefined
    ),
    cancel: () => a.cancel(),
  };
}
