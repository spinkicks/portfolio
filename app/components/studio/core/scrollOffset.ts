/**
 * The page's scroll offset, readable from inside a frame callback without touching layout.
 *
 * `window.scrollY` forces a style/layout update when an earlier callback of the same frame
 * wrote styles. The frame loops (sky, featured sheet, editorial, footer wipe, clouds) read this
 * value instead. It is kept current by three writers, none of which reads inside a frame:
 *
 * 1. one passive scroll listener of its own, registered once, in the capture phase so it runs
 *    before every other scroll listener (the loops are woken by those);
 * 2. `publishScrollOffset` from the wheel damper right after its `scrollTo`, with the value it
 *    wrote. The browser dispatches that write's scroll event at the start of the NEXT frame, so
 *    without this a loop running after the damper's tick would draw one frame behind the page;
 * 3. `refreshScrollOffset` from code that already reads `window.scrollY` outside a frame
 *    (measure paths, programmatic jumps).
 *
 * It is correct at first use: the first call reads `window.scrollY` once.
 */
let offset = 0;
let ready = false;

function onScroll(event: Event): void {
  // Capture also sees scroll events of inner scrollers; only the document's matters.
  if (event.target !== document) return;
  offset = window.scrollY;
}

function ensureReady(): void {
  if (ready || typeof window === "undefined") return;
  ready = true;
  offset = window.scrollY;
  window.addEventListener("scroll", onScroll, { capture: true, passive: true });
}

/** The current scroll offset. Safe to call from a frame callback. */
export function scrollOffset(): number {
  if (!ready) ensureReady();
  return offset;
}

/** Re-reads `window.scrollY`. Call it only outside frame callbacks. */
export function refreshScrollOffset(): number {
  if (!ready) {
    ensureReady();
    return offset;
  }
  offset = window.scrollY;
  return offset;
}

/** Records a scroll position the caller has just written (no read-back). */
export function publishScrollOffset(y: number): void {
  if (!ready) ensureReady();
  offset = y;
}
