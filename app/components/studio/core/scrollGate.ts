/**
 * Stops every `scroll` event on `window` from reaching listeners registered after this call (a capture listener that
 * calls `stopImmediatePropagation`). Used by the loader's prewarm prototype (`loader/prewarm.ts`, `?prewarm=scroll-quiet`)
 * so a scroll tour under the loader is invisible to the page's scroll listeners. Returns the function that lifts it.
 * Listeners registered on `window` in the capture phase before this call still run.
 */
export function swallowScrollEvents(): () => void {
  const swallow = (e: Event) => {
    e.stopImmediatePropagation();
  };
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener("scroll", swallow, opts);
  return () => window.removeEventListener("scroll", swallow, opts);
}
