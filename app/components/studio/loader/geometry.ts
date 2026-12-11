/**
 * Loader geometry (DESIGN "Layout"): pure arithmetic, no DOM reads. The CSS in
 * `loader.css` states the same window size with `clamp()` / `min()`; the two
 * are kept in step by `tests/unit/loader-geometry.test.ts`.
 */

export const PHONE_MAX_WIDTH = 767;

export interface LoaderGeometry {
  vw: number;
  vh: number;
  phone: boolean;
  /** Picture window size, 16:9. */
  w0: number;
  h0: number;
  /** Window top-left, centered in the viewport. */
  x0: number;
  y0: number;
  /** Uniform scale at which the Hero covers the window. */
  s0: number;
}

export function windowWidth(vw: number): number {
  return vw <= PHONE_MAX_WIDTH
    ? Math.min(0.64 * vw, 320)
    : Math.min(420, Math.max(240, 0.22 * vw));
}

export function loaderGeometry(vw: number, vh: number): LoaderGeometry {
  const w0 = windowWidth(vw);
  const h0 = (w0 * 9) / 16;
  return {
    vw,
    vh,
    phone: vw <= PHONE_MAX_WIDTH,
    w0,
    h0,
    x0: (vw - w0) / 2,
    y0: (vh - h0) / 2,
    s0: Math.max(w0 / vw, h0 / vh),
  };
}

/** Opening (window) rectangle at eased progress `e` in 0..1. Linear in `e`. */
export function openingAt(g: LoaderGeometry, e: number) {
  return {
    x: g.x0 * (1 - e),
    y: g.y0 * (1 - e),
    w: g.w0 + (g.vw - g.w0) * e,
    h: g.h0 + (g.vh - g.h0) * e,
  };
}

/** Hero scale at eased progress `e`: linear from `s0` to 1. */
export function heroScaleAt(g: LoaderGeometry, e: number): number {
  return g.s0 + (1 - g.s0) * e;
}
