/**
 * The acceleration notice (D9, O2, DESIGN "Notices"): decision, browser
 * detection and the steps. Pure data and probes, no React.
 *
 * Silent for a GPU that is merely weak: only a software renderer, a failed
 * performance-caveat probe that still shows a readable real renderer, or no
 * 3D context at all can raise it. Masked renderer strings stay silent.
 */

import { getClientGpuTier } from "../gpuTier";
import { HOOKS } from "../core/testHooks";
import { currentLoaderParams, type NoticeKind } from "./params";

export type { NoticeKind };

export const NOTICE_TEXT: Record<NoticeKind, string> = {
  "accel-off": "Graphics acceleration looks turned off. The site will run in a lighter mode.",
  "accel-unavailable":
    "3D graphics look unavailable in this browser. The site will run in a lighter mode.",
};

let decidedOnce: NoticeKind | null | undefined;

const DISMISS_KEY = "studio:notice:accel";

export function isNoticeDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "dismissed";
  } catch {
    return false;
  }
}

export function rememberNoticeDismissed(): void {
  decidedOnce = null;
  try {
    localStorage.setItem(DISMISS_KEY, "dismissed");
  } catch {
    // Blocked storage (private mode): the notice simply shows again next time.
  }
}

/**
 * Which notice, if any. `override` is `?notice=`. `reducedMotion` and a stored
 * dismissal keep it silent. `?tier=software` counts as "acceleration looks off"
 * (a forced tier has no real probe); any other forced tier is silent.
 */
export function decideNotice(
  override: NoticeKind | "none" | null,
  reducedMotion: boolean
): NoticeKind | null {
  if (override === "none") return null;
  if (override) return override;
  if (reducedMotion || isNoticeDismissed()) return null;
  if (HOOKS.tier) return HOOKS.tier === "software" ? "accel-off" : null;
  // The tier is decided once and cached; only the software outcome is looked into.
  if (getClientGpuTier() !== "software") return null;
  return probeSoftwareCause();
}

/** `decideNotice` for this page load, computed once (the probe makes a context). Client only. */
export function decideNoticeOnce(): NoticeKind | null {
  if (decidedOnce === undefined) {
    const params = currentLoaderParams();
    decidedOnce = params.skip
      ? null
      : decideNotice(params.notice, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  return decidedOnce;
}

/**
 * The tier probe asks for a context with `failIfMajorPerformanceCaveat`, so a
 * "software" tier means one of: no context at all, a software renderer, or a
 * real but flagged one. A second, plain probe tells them apart.
 */
function probeSoftwareCause(): NoticeKind | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const gl =
      (canvas.getContext("webgl2") as WebGL2RenderingContext | null) ??
      (canvas.getContext("webgl") as WebGLRenderingContext | null);
    if (!gl) return "accel-unavailable";
    let renderer = "";
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "");
    // A masked or empty name tells nothing: stay silent. A readable name here
    // means the caveat probe failed on a real or software renderer: it looks off.
    const result: NoticeKind | null = renderer ? "accel-off" : null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return result;
  } catch {
    return null;
  }
}

export type BrowserKind =
  | "chrome"
  | "edge"
  | "opera"
  | "opera-gx"
  | "brave"
  | "firefox"
  | "safari"
  | "mobile"
  | "unknown";

/** Fail-safe browser detection (P3-05 section 5). Any error gives "unknown". */
export function detectBrowser(): BrowserKind {
  try {
    const nav = navigator as Navigator & {
      userAgentData?: { mobile?: boolean; brands?: { brand: string }[] };
      brave?: unknown;
    };
    const ua = nav.userAgent;
    const iosSafari = /iPhone|iPad|iPod/.test(ua) && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPR/.test(ua);
    if (iosSafari) return "safari";
    const mobileUa = /Android|iPhone|iPad|Mobile/.test(ua);
    if (nav.userAgentData?.mobile === true || (matchMedia("(pointer: coarse)").matches && mobileUa)) {
      return "mobile";
    }
    const brands = nav.userAgentData?.brands?.map((b) => b.brand).join(" | ") ?? "";
    if (/Opera GX/i.test(brands)) return "opera-gx";
    if (/Opera/i.test(brands)) return "opera";
    if (/Microsoft Edge/i.test(brands)) return "edge";
    if (/Brave/i.test(brands)) return "brave";
    if (/Google Chrome/i.test(brands)) return "chrome";
    if (/OPR\//.test(ua)) return "opera";
    if (/Edg\//.test(ua)) return "edge";
    if (/Firefox\//.test(ua)) return "firefox";
    if (/Version\/[\d.]+.*Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|OPR/.test(ua)) return "safari";
    if (/Chrome\//.test(ua)) return nav.brave !== undefined ? "brave" : "chrome";
    return "unknown";
  } catch {
    return "unknown";
  }
}

const CHROMIUM_STEPS = (menu: string, settings: string, address: string, relaunch: string) => [
  `Open the browser's menu (${menu}), then Settings.`,
  `Choose ${settings}.`,
  'Turn on "Use graphics acceleration when available".',
  `Click ${relaunch}.`,
  `You can also type ${address} in the address bar.`,
];

export const STEPS: Record<BrowserKind, string[]> = {
  chrome: CHROMIUM_STEPS("⋮", "System", "chrome://settings/system", "Relaunch"),
  edge: [
    ...CHROMIUM_STEPS("…", "System and performance", "edge://settings/system", "Restart"),
    "If the switch is greyed out, your organization manages this setting.",
  ],
  opera: [
    "Open Settings.",
    "Open Advanced, then System.",
    'Turn on "Use graphics acceleration when available".',
    "Click Relaunch.",
    "You can also type opera://settings/system in the address bar.",
  ],
  "opera-gx": [
    "Open Settings.",
    "Open Advanced, then System.",
    'Turn on "Use graphics acceleration when available".',
    "Click Relaunch.",
    "You can also type opera://settings/system in the address bar.",
    "Also open GX Control and turn the CPU limiter off, or set it to 100%.",
  ],
  brave: CHROMIUM_STEPS("☰", "System", "brave://settings/system", "Relaunch"),
  firefox: [
    "Open Firefox's menu (☰), then Settings.",
    "In General, scroll to Performance.",
    'Untick "Use recommended performance settings".',
    'Tick "Use hardware acceleration when available".',
    "Restart Firefox.",
  ],
  safari: [
    "Safari has no setting for this. If Low Power Mode is on, turning it off may help. Updating macOS or iOS may also help.",
  ],
  mobile: [
    "Phone browsers have no switch for this. Updating the browser, or the device's system software, may help.",
  ],
  unknown: [
    'Look in your browser\'s settings for "graphics acceleration" or "hardware acceleration", turn it on, then restart the browser.',
  ],
};

export const UNAVAILABLE_EXTRA =
  "If it is already on, your graphics driver may be blocked. Updating the driver may help.";
