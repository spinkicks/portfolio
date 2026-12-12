/**
 * Is this a cached repeat visit? (D36 gave it a short form with one picture; since decision O17 it
 * plays the same picture sequence as a first visit, and the answer only labels the visit:
 * `window.__loader.form`, `data-loader-form`.)
 *
 * Decision: read the browser's own Resource Timing record, store nothing. The
 * site's JavaScript chunks live under `/_next/static/` and are served as
 * immutable, so a browser that has visited before takes them from its cache and
 * reports `transferSize === 0` for each. If at least `MIN_CHUNKS` of them are
 * on record and every one came from cache, this is a cached repeat visit.
 *
 * Why not a flag in `localStorage` or a cookie: a flag outlives the cache (the
 * visitor clears the cache, or a new deploy changes every chunk, and the flag
 * would still say "repeat" while the page downloads everything), it is a stored
 * identifier even if harmless, and it needs a consent decision. Resource Timing
 * answers the actual question, "did this page just load from cache?", per visit,
 * with nothing written anywhere. The short form never skips work: the counter
 * still tracks real readiness, so a repeat visit that turns out slow still
 * waits and counts honestly; the only difference is one picture instead of a
 * sequence.
 *
 * Conservative on doubt: fewer than `MIN_CHUNKS` entries, no Performance API,
 * or any chunk fetched over the network answers false (full form).
 */

const MIN_CHUNKS = 3;

export function isCachedRepeatVisit(): boolean {
  try {
    if (typeof performance === "undefined" || !performance.getEntriesByType) return false;
    const chunks = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter(
      (entry) => entry.initiatorType !== "css" && /\/_next\/static\/[^?#]+\.js(?:[?#]|$)/.test(entry.name)
    );
    if (chunks.length < MIN_CHUNKS) return false;
    return chunks.every((entry) => entry.transferSize === 0 && entry.decodedBodySize > 0);
  } catch {
    return false;
  }
}
