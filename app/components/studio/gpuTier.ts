/**
 * Lightweight zero-dependency GPU capability classifier for main thread and
 * Dedicated Web Workers. Detects software WebGL rasterizers (ANGLE SwiftShader,
 * llvmpipe, Microsoft Basic Render Driver, failIfMajorPerformanceCaveat) and
 * older integrated GPUs so shaders and OffscreenCanvas workers can adapt DPR,
 * MSAA, and cadence seamlessly without degrading hardware GPU visuals.
 */

import { HOOKS } from "./core/testHooksCore";

export type GpuTier = "high" | "low" | "software";

const SOFTWARE_RENDERER_RE =
  /swiftshader|subzero|llvmpipe|softpipe|mesa offscreen|microsoft basic render|warp|software|lavapipe/i;

const LOW_GPU_RENDERER_RE =
  /intel\(r\)\s*(hd|uhd)\s*graphics|intel.*hd graphics|geforce\s*(gt|mx)\s*\d|radeon.*vega\s*[368]|mali-4|adreno\s*[34]\d\d|powervr/i;

let cachedClientTier: GpuTier | null = null;

export function detectGpuTierFromContext(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null
): GpuTier {
  if (!gl) return "software";
  // `?tier=` (P0-05): every re-detect site keeps the forced tier.
  if (HOOKS.tier) return HOOKS.tier;
  try {
    let renderer = "";
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "");
    }
    if (!renderer) {
      renderer = String(gl.getParameter(gl.RENDERER) ?? "");
    }
    if (!renderer || SOFTWARE_RENDERER_RE.test(renderer)) {
      return "software";
    }
    if (LOW_GPU_RENDERER_RE.test(renderer)) {
      return "low";
    }
    return "high";
  } catch {
    return "high";
  }
}

export function getClientGpuTier(): GpuTier {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return "high";
  }
  if (cachedClientTier !== null) {
    return cachedClientTier;
  }
  // `?tier=` (P0-05): forced, and no probe context is created.
  if (HOOKS.tier) {
    cachedClientTier = HOOKS.tier;
    return cachedClientTier;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const attrs: WebGLContextAttributes = {
      failIfMajorPerformanceCaveat: true,
      powerPreference: "high-performance",
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
    };
    const gl =
      (canvas.getContext("webgl2", attrs) as WebGL2RenderingContext | null) ??
      (typeof WebGL2RenderingContext === "undefined"
        ? (canvas.getContext("webgl", attrs) as WebGLRenderingContext | null)
        : null);

    if (!gl) {
      cachedClientTier = "software";
      return cachedClientTier;
    }

    cachedClientTier = detectGpuTierFromContext(gl);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return cachedClientTier;
  } catch {
    cachedClientTier = "software";
    return cachedClientTier;
  }
}
