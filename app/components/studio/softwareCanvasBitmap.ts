/**
 * Acceleration-off tier only: present a canvas that is painted once (or rarely) as a
 * bitmap that the page rasters, instead of as its own compositor layer.
 *
 * With hardware acceleration off, Chrome composites on the CPU and draws every canvas as a
 * separate scaled, alpha-blended layer on every frame, even when its pixels never change.
 * Each of those draws costs several milliseconds. A plain element with the same pixels as
 * a background image is rastered once into its parent's tiles and then costs a fraction of
 * that. The canvas stays in the DOM (hidden) as the source for the next repaint, and stays
 * visible if the bitmap cannot be encoded.
 *
 * `createSoftwareBitmapPresenter` returns `null` on the `high` and `low` tiers, so callers
 * need no tier check and nothing changes there.
 */

import { getClientGpuTier } from "./gpuTier";

export interface SoftwareBitmapPresenter {
  /** Encode the canvas as it is now and show that bitmap in place of the canvas. */
  update: (options?: { onlyIfResized?: boolean }) => void;
  dispose: () => void;
}

export interface SoftwareBitmapOptions {
  /**
   * Fill the parent (absolute, inset 0). Default true, for a canvas that sits in the flow of a
   * positioned parent. Pass false for a canvas that already positions itself with its classes.
   */
  fill?: boolean;
  /** Class names of the canvas to leave off the bitmap element (for example an animation class). */
  dropClass?: RegExp;
  /** A fixed transform for the bitmap element (the canvas animation is not carried over). */
  transform?: string;
}

export function createSoftwareBitmapPresenter(
  canvas: HTMLCanvasElement,
  options?: SoftwareBitmapOptions,
): SoftwareBitmapPresenter | null {
  if (typeof document === "undefined" || getClientGpuTier() !== "software") return null;
  const parent = canvas.parentElement;
  if (!parent) return null;

  const image = document.createElement("div");
  image.setAttribute("aria-hidden", "true");
  const classes = options?.dropClass ? canvas.className.replace(options.dropClass, "") : canvas.className;
  image.className = `${classes} pointer-events-none`;
  if (options?.fill !== false) {
    image.style.position = "absolute";
    image.style.inset = "0";
    image.style.width = "100%";
    image.style.height = "100%";
  }
  if (options?.transform) image.style.transform = options.transform;
  image.style.backgroundSize = "100% 100%";
  image.style.backgroundRepeat = "no-repeat";
  parent.insertBefore(image, canvas.nextSibling);

  let url: string | null = null;
  let token = 0;
  let disposed = false;
  let presentedW = -1;
  let presentedH = -1;

  const update = (options?: { onlyIfResized?: boolean }) => {
    if (disposed) return;
    if (canvas.width < 2 || canvas.height < 2) return;
    if (
      options?.onlyIfResized &&
      url !== null &&
      presentedW === canvas.width &&
      presentedH === canvas.height
    ) {
      return;
    }
    token += 1;
    const mine = token;
    const w = canvas.width;
    const h = canvas.height;
    canvas.toBlob((blob) => {
      if (disposed || mine !== token) return;
      if (!blob) {
        canvas.style.visibility = "";
        return;
      }
      const next = URL.createObjectURL(blob);
      const previous = url;
      url = next;
      presentedW = w;
      presentedH = h;
      image.style.backgroundImage = `url("${next}")`;
      canvas.style.visibility = "hidden";
      if (previous) window.setTimeout(() => URL.revokeObjectURL(previous), 1000);
    });
  };

  return {
    update,
    dispose: () => {
      disposed = true;
      image.remove();
      if (url) URL.revokeObjectURL(url);
      url = null;
      canvas.style.visibility = "";
    },
  };
}
