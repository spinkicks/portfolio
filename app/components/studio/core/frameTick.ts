/**
 * A minimal per-frame driver for short-lived UI loops (the loader's counter).
 * The callback runs once per displayed frame and returns `true` to run again;
 * returning `false` ends the loop at no further cost. The returned function
 * stops it early. Callbacks must not read layout (`perf/no-layout-read-in-hot-path`
 * applies to this folder).
 */
export function runFrames(callback: (now: number) => boolean): () => void {
  let id = 0;
  let alive = true;
  const tick = (now: number) => {
    id = 0;
    if (!alive) return;
    if (callback(now)) id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => {
    alive = false;
    if (id) cancelAnimationFrame(id);
    id = 0;
  };
}
