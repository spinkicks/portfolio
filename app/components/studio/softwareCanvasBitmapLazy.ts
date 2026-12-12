/**
 * Entry point for `softwareCanvasBitmap.ts` (see there for what it does and why). On the
 * `high` and `low` tiers this returns `null` and loads nothing. On the acceleration-off tier
 * the real module is fetched on demand, so it stays out of the initial JavaScript; calls
 * made before it arrives are replayed once it has.
 */

import { getClientGpuTier } from "./gpuTier";
import type { SoftwareBitmapOptions, SoftwareBitmapPresenter } from "./softwareCanvasBitmap";

type UpdateOptions = Parameters<SoftwareBitmapPresenter["update"]>[0];

export function lazySoftwareBitmap(
  canvas: HTMLCanvasElement,
  options?: SoftwareBitmapOptions,
): SoftwareBitmapPresenter | null {
  if (getClientGpuTier() !== "software") return null;
  let real: SoftwareBitmapPresenter | null = null;
  let wanted = false;
  let wantedOptions: UpdateOptions;
  let gone = false;
  void import("./softwareCanvasBitmap").then((m) => {
    if (gone) return;
    real = m.createSoftwareBitmapPresenter(canvas, options);
    if (wanted) real?.update(wantedOptions);
  });
  return {
    update: (options) => {
      wanted = true;
      wantedOptions = options;
      real?.update(options);
    },
    dispose: () => {
      gone = true;
      real?.dispose();
    },
  };
}
