/**
 * Images a section fetches ahead of need with `new Image()` (they are in no document, so nothing else can
 * find them), registered so the loader's prewarm tour can wait until they are loaded and decoded.
 *
 * `trackImageLoad(img)` after the `src` is set; `whenTrackedImagesSettled()` resolves when none is in flight
 * (an image that fails counts as settled: a broken image changes nothing a visitor could wait for).
 */

const inFlight = new Set<Promise<void>>();

export function trackImageLoad(img: HTMLImageElement): void {
  if (typeof img.decode !== "function") return;
  const p: Promise<void> = img.decode().then(
    () => undefined,
    () => undefined
  );
  inFlight.add(p);
  void p.then(() => {
    inFlight.delete(p);
  });
}

/** Resolves once every tracked image, including any tracked while waiting, has loaded (or failed). */
export async function whenTrackedImagesSettled(): Promise<void> {
  while (inFlight.size > 0) await Promise.all([...inFlight]);
}
