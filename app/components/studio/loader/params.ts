/**
 * Loader test switches (stage 1). Inert unless present; see
 * `docs/perf/tasks/CONVENTIONS.md` "URL parameters" and
 * `docs/perf/loader/READINESS.md` "Test switches".
 *
 *   ?loader=skip       no loader; the page is the page without it
 *   ?loader=hold       runs normally and cuts to the Hero background at 60,
 *                      then waits there until `window.__loader.release()`
 *   ?loader=<0..1>     pins progress (counter shows floor(60 * p), at most 59,
 *                      no stepping, never reveals); `?loader=1` shows 60, cuts
 *                      to the Hero background and holds like `hold`
 *   ?loader=full       force the full first-visit form
 *   ?loader=short      force the short repeat-visit form
 *   ?loaderHold=a,b    registers extra readiness items "a" and "b" that stay
 *                      open until `window.__loader.finish("a")` or
 *                      `window.__loader.fail("b", "why")`; naming a real
 *                      pipeline item (`koi`, `terrarium`) holds that item's own
 *                      report back until the same call
 *   ?notice=<accel-off|accel-unavailable|none>   forces the acceleration notice
 *   ?prewarm=off       no prewarm tour (the last item; see `prewarm.ts`); `?prewarm=on` is the default.
 *                      `?loaderHold=prewarm` holds the item like any other.
 */

export type NoticeKind = "accel-off" | "accel-unavailable";
export type PrewarmMode = "auto" | "on" | "off";

export interface LoaderParams {
  skip: boolean;
  hold: boolean;
  /** 0..1 pinned progress, or null. */
  pin: number | null;
  form: "auto" | "full" | "short";
  extraItems: string[];
  notice: NoticeKind | "none" | null;
  /** `?prewarm=off|on`: the prewarm tour (`prewarm.ts`) is `auto` (every tier, as `on`) unless `off`. */
  prewarm: PrewarmMode;
  /** Any loader parameter at all: `window.__loader` is installed. */
  active: boolean;
}

const NO_PARAMS: LoaderParams = {
  skip: false,
  hold: false,
  pin: null,
  form: "auto",
  extraItems: [],
  notice: null,
  prewarm: "auto",
  active: false,
};

export function parseLoaderParams(search: string): LoaderParams {
  if (!/[?&](loader|loaderHold|notice|prewarm)=/.test(search)) return NO_PARAMS;
  const p = new URLSearchParams(search);
  const loader = p.get("loader");
  const pinNum = loader !== null && loader.trim() !== "" ? Number(loader) : NaN;
  const pin = Number.isFinite(pinNum) && pinNum >= 0 && pinNum <= 1 ? pinNum : null;
  const notice = p.get("notice");
  const pre = p.get("prewarm");
  return {
    skip: loader === "skip",
    hold: loader === "hold" || pin === 1,
    pin,
    form: loader === "full" ? "full" : loader === "short" ? "short" : "auto",
    extraItems: (p.get("loaderHold") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    notice:
      notice === "accel-off" || notice === "accel-unavailable" || notice === "none" ? notice : null,
    prewarm: pre === "off" || pre === "on" ? pre : "auto",
    active: true,
  };
}

/** Parameters of the current page (client only). */
export function currentLoaderParams(): LoaderParams {
  if (typeof location === "undefined") return NO_PARAMS;
  return parseLoaderParams(location.search);
}
