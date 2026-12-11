/**
 * Requests that structural and network assertions ignore. Every structural or
 * network check (smoke, P0-04, P0-08, the G5 "no fetch after reveal" gate) filters
 * with `isIgnoredRequest`; nothing else is ignored silently. Every pattern says why.
 *
 * The site mounts `@vercel/analytics` (`<Analytics />` in app/layout.tsx). Its
 * script and beacons stay as they are (owner ruling O4) and are excluded here.
 */
export const IGNORED_REQUEST_PATTERNS: RegExp[] = [
  // @vercel/analytics in production builds: the script `/_vercel/insights/script.js`
  // and its beacons `/_vercel/insights/view` and `/_vercel/insights/event`. Outside
  // Vercel (`next start` on 8433) the script request returns 404. Confirmed on the
  // production server on 127.0.0.1:8433 (see docs/perf/proofs/P0-02.md).
  /\/_vercel\/insights\//,
  // @vercel/analytics in development builds loads its debug script from this CDN
  // (`https://va.vercel-scripts.com/v1/script.debug.js`) instead of `/_vercel/insights/`.
  /va\.vercel-scripts\.com/,
];

export function isIgnoredRequest(url: string): boolean {
  return IGNORED_REQUEST_PATTERNS.some((pattern) => pattern.test(url));
}
