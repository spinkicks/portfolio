"use client";

import React, { useEffect, useRef } from "react";
import { getClientGpuTier } from "./gpuTier";
import { loopProbe } from "./core/perfProbe";
import { layerEnabled, nullDraw } from "./core/testHooks";
import { frameTime, layerNull } from "./core/testHooksCore";
import { createWaveClipBuilder } from "./waveClipPath";

/** Number of horizontal wave segments (49 vertices along the crest curve for smooth, compact clip-path). */
export const NOVAPHARM_WAVE_SAMPLES = 48;

/**
 * The loop parks (no frame callbacks) once the scroll position has not moved for this
 * long, and the next scroll event wakes it. The water drift pauses while parked and
 * resumes from the same phase, so nothing jumps.
 */

/** Scroll distance (as a fraction of viewport height) over which the wave sweeps bottom -> top. */
export const NOVAPHARM_WAVE_SPAN_VH = 0.96;

/**
 * Shared multi-harmonic liquid wave math evaluated in normalized viewport height [0..1]
 * (0 = top edge, 1 = bottom edge).
 *
 * Kept bit-for-bit identical with the GLSL `evalWaveAndDeriv` function below so the CSS
 * `clip-path` and WebGL2 optical liquid meniscus stay locked pixel-for-pixel.
 *
 * - `u` ∈ [0, 1] across viewport width
 * - `timeSec`: continuous time in seconds (gentle leftward drift)
 * - `progress` ∈ [0, 1] across `scrollY: 0 -> vh * 0.96`
 */
export function evaluateNovapharmWaveY(
  u: number,
  timeSec: number,
  progress: number
): number {
  const p = progress < 0 ? 0 : progress > 1 ? 1 : progress;

  // Sweeps from 1.08 (cleanly below bottom edge) to -0.09 (cleanly past top edge + edge AA)
  const baseY = 1.08 - p * 1.17;

  // Smooth organic swell envelope peaking around ~7% of viewport height at mid-transition
  const env = Math.sin(p * Math.PI);
  const amp = 0.072 * Math.pow(Math.max(env, 0), 0.78);

  // Continuous gentle leftward drift (~1.35 wavelengths primary swell + subtle asymmetric secondary harmonic)
  const drift = timeSec * 0.85;
  const primary = Math.sin(u * Math.PI * 2 * 1.35 + drift - 0.62);
  const secondary =
    0.34 * Math.sin(u * Math.PI * 2 * 2.1 - drift * 0.68 + 1.05) +
    0.14 * Math.cos(u * Math.PI * 2 * 0.78 + drift * 0.42 + 0.35);

  const combined = (primary + secondary) / 1.38;
  return baseY - amp * combined;
}

/** Largest |combined| of `evaluateNovapharmWaveY` over every `u` and `timeSec`. */
const NOVAPHARM_WAVE_COMBINED_MAX = (1 + 0.34 + 0.14) / 1.38;

/**
 * Highest crest row (normalized viewport height, 0 = top) the wave can reach at
 * `progress`, whatever `u` and `timeSec` are: `baseY - amp * max|combined|`.
 * The clip polygon only joins sampled crest points, so no row above this value
 * is ever revealed. Koi and terrarium use it to draw only the revealed rows.
 */
export function novapharmWaveRevealTopNorm(progress: number): number {
  const p = progress < 0 ? 0 : progress > 1 ? 1 : progress;
  const baseY = 1.08 - p * 1.17;
  const env = Math.sin(p * Math.PI);
  const amp = 0.072 * Math.pow(Math.max(env, 0), 0.78);
  return baseY - amp * NOVAPHARM_WAVE_COMBINED_MAX;
}

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

const vec2 POSITIONS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

void main() {
  gl_Position = vec4(POSITIONS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

uniform vec2 u_resPx;
uniform vec2 u_viewport;
uniform float u_time;
uniform float u_progress;

out vec4 fragColor;

const float PI  = 3.14159265358979323846;
const float TAU = 6.28318530717958647692;

// Exact match to TypeScript evaluateNovapharmWaveY(u, timeSec, progress)
// Returns vec3(normY, dNormY_du, combined)
vec3 evalWaveAndDeriv(float u, float timeSec, float p) {
  float baseY = 1.08 - p * 1.17;
  float env = max(sin(p * PI), 0.0);
  float amp = 0.072 * pow(env, 0.78);

  float drift = timeSec * 0.85;

  float k1 = TAU * 1.35;
  float k2 = TAU * 2.10;
  float k3 = TAU * 0.78;

  float ph1 = u * k1 + drift - 0.62;
  float ph2 = u * k2 - drift * 0.68 + 1.05;
  float ph3 = u * k3 + drift * 0.42 + 0.35;

  float primary   = sin(ph1);
  float secondary = 0.34 * sin(ph2) + 0.14 * cos(ph3);
  float combined  = (primary + secondary) / 1.38;

  float dPrimary   = k1 * cos(ph1);
  float dSecondary = 0.34 * k2 * cos(ph2) - 0.14 * k3 * sin(ph3);
  float dCombined  = (dPrimary + dSecondary) / 1.38;

  float normY  = baseY - amp * combined;
  float dNormY = -amp * dCombined;
  return vec3(normY, dNormY, combined);
}

// Porter-Duff premultiplied "fg over bg"
vec4 overPremul(vec4 fg, vec4 bg) {
  return fg + bg * (1.0 - fg.a);
}

// Interleaved Gradient Noise (high-frequency spatial hash for artifact-free TPDF dithering)
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  float p = clamp(u_progress, 0.0, 1.0);
  float edgeFade = smoothstep(0.0, 0.045, p) * smoothstep(1.0, 0.945, p);
  if (edgeFade <= 0.001) {
    fragColor = vec4(0.0);
    return;
  }

  // Exact CSS pixel coordinates matching DOM top-left origin
  float u = gl_FragCoord.x / u_resPx.x;
  float yCss = (1.0 - gl_FragCoord.y / u_resPx.y) * u_viewport.y;

  vec3 wave = evalWaveAndDeriv(u, u_time, p);
  float waveYCss = wave.x * u_viewport.y;

  // Slope in CSS pixel space: d(waveYCss) / d(xCss)
  float slope = wave.y * (u_viewport.y / max(u_viewport.x, 1.0));

  // Signed perpendicular distance in CSS pixels:
  //   d < 0 : above the liquid crest (-4px..0px soft edge anti-alias only)
  //   d = 0 : natural sunlit pond water meniscus lip
  //   d > 0 : below the crest (refractive dark-jade undercut, pond-jade sheen & pale-sage caustics)
  float dy = yCss - waveYCss;
  float invLen = inversesqrt(1.0 + slope * slope);
  float d = dy * invLen;

  // Early-out outside optical influence band (strictly -4.5px above, ~245px below)
  float sheenDepth = clamp(u_viewport.y * 0.19, 148.0, 185.0);
  if (d < -4.5 || d > sheenDepth * 1.55) {
    fragColor = vec4(0.0);
    return;
  }

  // ---------------------------------------------------------------------------
  // 1. Subsurface natural botanical pond-jade / slate-teal sheen (d > 0)
  // ---------------------------------------------------------------------------
  float belowMask = smoothstep(-0.2, 2.2, d);
  float depthPos = max(d, 0.0);
  float z = depthPos / sheenDepth;

  // Smooth analytic decay over ~150-180px into full clarity
  float bodyDecay = exp(-pow(z * 1.75, 1.32)) * smoothstep(1.52, 1.08, z);
  float sheenA = belowMask * bodyDecay * 0.36;

  vec3 sheenTop  = vec3(0.20, 0.38, 0.37);
  vec3 sheenMid  = vec3(0.07, 0.19, 0.20);
  vec3 sheenDeep = vec3(0.022, 0.08, 0.09);
  vec3 sheenCol  = mix(sheenTop, sheenMid, smoothstep(0.0, 0.34, z));
  sheenCol       = mix(sheenCol, sheenDeep, smoothstep(0.28, 0.92, z));

  vec4 acc = vec4(sheenCol * sheenA, sheenA);

  // ---------------------------------------------------------------------------
  // 2. Delicate sunlit pale-sage dappled subsurface caustics (d > 0)
  // ---------------------------------------------------------------------------
  if (d > 0.0 && z < 1.25) {
    float cPhase1 = u * 10.5 - u_time * 0.36 + sin(u * 4.4 + u_time * 0.32) * 0.42 + z * 0.78;
    float cPhase2 = u * 16.5 + u_time * 0.24 + cos(u * 6.2 - u_time * 0.44) * 0.38 - z * 0.62;
    float w1 = 0.5 + 0.5 * sin(cPhase1 * PI);
    float w2 = 0.5 + 0.5 * sin(cPhase2 * PI + sin(cPhase1 * 1.6) * 0.75);
    float caustic = pow(w1 * w2, 1.8);

    float causticEnv = smoothstep(1.5, 14.0, d) * exp(-pow(z * 2.15, 1.38));
    float cIntensity = caustic * causticEnv * 0.11;
    vec3 causticCol  = vec3(0.76, 0.86, 0.82);
    vec4 causticLayer = vec4(causticCol * cIntensity, cIntensity * 0.65);
    acc = overPremul(causticLayer, acc);
  }

  // ---------------------------------------------------------------------------
  // 3. Thin natural refractive dark-jade undercut right below meniscus (d ≈ +2.5..+7.5px)
  // ---------------------------------------------------------------------------
  float undercutProfile = exp(-pow((d - 4.8) / 2.0, 2.0)) * smoothstep(1.2, 2.8, d);
  vec3 undercutCol = vec3(0.03, 0.11, 0.11);
  float undercutA  = undercutProfile * 0.24;
  acc = overPremul(vec4(undercutCol * undercutA, undercutA), acc);

  // ---------------------------------------------------------------------------
  // 4. Soft edge anti-alias above crest (-4px..0px, max alpha <= 0.10, zero glow)
  // ---------------------------------------------------------------------------
  if (d < 0.5) {
    float aboveAA = exp(-pow(min(d, 0.0) / 1.45, 2.0))
      * smoothstep(-4.0, -0.15, d)
      * (1.0 - smoothstep(0.0, 0.5, d));
    vec3 aboveCol = vec3(0.84, 0.89, 0.88);
    float aboveA  = clamp(aboveAA * 0.095, 0.0, 0.098);
    acc = overPremul(vec4(aboveCol * aboveA, aboveA), acc);
  }

  // ---------------------------------------------------------------------------
  // 5. Natural daylight sky-reflection water meniscus (d ≈ 0, thin 1.5-2.2px rim)
  // ---------------------------------------------------------------------------
  float crestCatch = clamp(0.5 + 0.5 * wave.z, 0.0, 1.0);
  float slopeFresnel = clamp(0.32 + 0.68 * abs(slope) * 2.4, 0.0, 1.0);
  float ripple1 = 0.5 + 0.5 * sin(u * TAU * 7.5 - u_time * 1.35 + sin(u * TAU * 2.2 + u_time * 0.45) * 1.35);
  float ripple2 = 0.5 + 0.5 * cos(u * TAU * 13.0 + u_time * 0.92 - slope * 2.1);
  float capillary = mix(0.38, 1.0, ripple1 * 0.64 + ripple2 * 0.36);

  float skyMod = clamp((0.55 * crestCatch + 0.45 * slopeFresnel) * capillary, 0.0, 1.0);
  float meniscusProfile = exp(-pow((d - 0.85) / 1.05, 2.0)) * smoothstep(-0.08, 0.55, d);
  vec3 meniscusCol = mix(vec3(0.84, 0.90, 0.89), vec3(0.95, 0.97, 0.95), skyMod * meniscusProfile);
  float meniscusA  = meniscusProfile * mix(0.26, 0.62, skyMod);
  acc = overPremul(vec4(meniscusCol * meniscusA, meniscusA), acc);

  // Apply smooth entry/exit fade
  acc *= edgeFade;

  // ---------------------------------------------------------------------------
  // 6. Triangular-PDF per-pixel dithering (±0.75 / 255) to eliminate 8-bit banding
  // ---------------------------------------------------------------------------
  if (acc.a <= 0.0002) {
    fragColor = vec4(0.0);
    return;
  }

  float tpdfA = ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + vec2(17.0, 31.0)) - 1.0;
  float tpdfC = ign(gl_FragCoord.xy + vec2(43.0, 11.0)) + ign(gl_FragCoord.xy + vec2(7.0, 59.0)) - 1.0;
  float ditherMask = smoothstep(0.0, 0.006, acc.a);

  float dA = tpdfA * (0.75 / 255.0) * ditherMask;
  float dC = tpdfC * (0.75 / 255.0) * ditherMask;

  vec3 unpremul = acc.rgb / max(acc.a, 0.0001);
  float outA = clamp(acc.a + dA, 0.0, 1.0);
  vec3 outRgb = clamp(unpremul * outA + vec3(dC), 0.0, outA);

  fragColor = vec4(outRgb, outA);
}
`;

interface KHRParallelShaderCompile {
  readonly COMPLETION_STATUS_KHR: number;
}

interface PendingWaveProgram {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
}

function startAsyncWaveProgram(
  gl: WebGL2RenderingContext
): PendingWaveProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }

  gl.shaderSource(vs, VERTEX_SHADER_SRC);
  gl.compileShader(vs);

  gl.shaderSource(fs, FRAGMENT_SHADER_SRC);
  gl.compileShader(fs);

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  // Initiate link WITHOUT calling getShaderParameter/getProgramParameter synchronously
  gl.linkProgram(program);

  return { program, vs, fs };
}

type NovapharmWaveOverlayProps = {
  /** Ref to the Koi Pond + Crystal Terrarium container clipped pixel-for-pixel along the wave curve. */
  clipTargetRef: React.RefObject<HTMLDivElement | null>;
  /**
   * Opaque block in the sheet's backing colour, behind the sheet (GPU tiers), shown only while the wave rises. It sits below
   * the wave's lowest point, where the sheet above it is opaque, so it changes no pixel. The compositor cannot use a
   * polygon-clipped sheet as an occluder; it can use this rectangle, and then skips the Hero layers underneath
   * instead of drawing them in full (measured on a 120 Hz display at a slow scroll: frames over 12 ms in the Hero
   * zone 50% without it, 17% with it).
   */
  occluderRef?: React.RefObject<HTMLDivElement | null>;
};

/**
 * 1:1 Novapharm rising liquid wave transition overlay (single-draw-call WebGL2).
 *
 * Synchronizes BOTH the 48-segment CSS `clip-path: polygon(...)` on `clipTargetRef`
 * and the continuous WebGL2 natural water meniscus / subsurface caustic shader inside
 * the exact same RAF tick so there is zero frame drift and zero stair-step banding.
 *
 * Uses `KHR_parallel_shader_compile` + idle pre-warming to eliminate synchronous shader
 * compile/link stalls during scroll, and caps backing DPR strictly at 1.0.
 */
export default function NovapharmWaveOverlay({
  clipTargetRef,
  occluderRef,
}: NovapharmWaveOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // `?without=wave` (P0-05): no context or loop; the sheet the wave reveals
    // is shown at once with no clip.
    if (!layerEnabled("wave")) {
      const target = clipTargetRef.current;
      if (target) {
        target.style.visibility = "visible";
        target.style.pointerEvents = "auto";
        target.style.clipPath = "";
      }
      return;
    }
    const nullFill = layerNull("wave");

    const gpuTier = getClientGpuTier();
    const isSoftware = gpuTier === "software";

    let gl: WebGL2RenderingContext | null = null;
    let ctx2d: CanvasRenderingContext2D | null = null;
    let glInitialized = false;
    let parallelExt: KHRParallelShaderCompile | null = null;
    let pendingProgram: PendingWaveProgram | null = null;
    let program: WebGLProgram | null = null;
    let programReady = false;
    let programFailed = false;
    let vao: WebGLVertexArrayObject | null = null;
    let uResPxLoc: WebGLUniformLocation | null = null;
    let uViewportLoc: WebGLUniformLocation | null = null;
    let uTimeLoc: WebGLUniformLocation | null = null;
    let uProgressLoc: WebGLUniformLocation | null = null;

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let contextLost = false;

    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    let vw = Math.max(1, canvas.clientWidth || window.innerWidth);
    let vh = Math.max(1, canvas.clientHeight || window.innerHeight);
    let stableWaveVh = vh;
    let pw = vw;
    let ph = vh;

    const syncCanvasBackingSize = () => {
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      if (gl && !contextLost) {
        gl.viewport(0, 0, pw, ph);
      }
    };

    const cleanupPendingShaders = () => {
      if (!pendingProgram) return;
      if (gl && !contextLost) {
        gl.detachShader(pendingProgram.program, pendingProgram.vs);
        gl.detachShader(pendingProgram.program, pendingProgram.fs);
        gl.deleteShader(pendingProgram.vs);
        gl.deleteShader(pendingProgram.fs);
      }
      pendingProgram = null;
    };

    const beginAsyncGLCompile = () => {
      if (!gl || contextLost) return;
      cleanupPendingShaders();
      if (vao) {
        gl.deleteVertexArray(vao);
        vao = null;
      }
      if (program) {
        gl.deleteProgram(program);
        program = null;
      }
      programReady = false;
      programFailed = false;
      pendingProgram = startAsyncWaveProgram(gl);
      if (!pendingProgram) {
        programFailed = true;
      } else {
        program = pendingProgram.program;
      }
    };

    const ensureProgramReady = (): boolean => {
      if (programReady) return true;
      if (programFailed || !gl || !pendingProgram || contextLost) return false;

      if (parallelExt) {
        const done = gl.getProgramParameter(
          pendingProgram.program,
          parallelExt.COMPLETION_STATUS_KHR
        ) as boolean;
        if (!done) {
          return false;
        }
      }

      const targetProgram = pendingProgram.program;
      cleanupPendingShaders();

      if (!gl.getProgramParameter(targetProgram, gl.LINK_STATUS)) {
        gl.deleteProgram(targetProgram);
        program = null;
        programFailed = true;
        return false;
      }

      vao = gl.createVertexArray();
      uResPxLoc = gl.getUniformLocation(targetProgram, "u_resPx");
      uViewportLoc = gl.getUniformLocation(targetProgram, "u_viewport");
      uTimeLoc = gl.getUniformLocation(targetProgram, "u_time");
      uProgressLoc = gl.getUniformLocation(targetProgram, "u_progress");

      if (!vao) {
        gl.deleteProgram(targetProgram);
        program = null;
        programFailed = true;
        return false;
      }

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.useProgram(targetProgram);
      gl.bindVertexArray(vao);
      programReady = true;
      return true;
    };

    const ensureGLInitialized = () => {
      if (glInitialized || contextLost) return;
      glInitialized = true;
      syncCanvasBackingSize();
      if (isSoftware) {
        canvas.style.bottom = "auto";
        canvas.style.height = "180px";
        ctx2d = canvas.getContext("2d", { alpha: true });
        if (!ctx2d) {
          programFailed = true;
        } else {
          programReady = true;
        }
        return;
      }
      gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });
      if (!gl) {
        programFailed = true;
        return;
      }
      parallelExt = gl.getExtension(
        "KHR_parallel_shader_compile"
      ) as KHRParallelShaderCompile | null;
      beginAsyncGLCompile();
      gl.viewport(0, 0, pw, ph);
    };

    // Pre-computed horizontal percentage prefixes + wave buffer for zero-overhead curve evaluation
    const uCoords = new Float32Array(NOVAPHARM_WAVE_SAMPLES + 1);
    const waveYCache = new Float32Array(NOVAPHARM_WAVE_SAMPLES + 1);
    const clipY = new Float64Array(NOVAPHARM_WAVE_SAMPLES + 1);
    for (let i = 0; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
      uCoords[i] = i / NOVAPHARM_WAVE_SAMPLES;
    }
    const clipBuilder = createWaveClipBuilder(NOVAPHARM_WAVE_SAMPLES);
    let lastClipPath = "";
    let lastPointerEvents = "";

    const resizeCanvas = () => {
      const nextVw = Math.max(1, canvas.clientWidth || window.innerWidth);
      const nextVh = Math.max(1, canvas.clientHeight || window.innerHeight);
      if (
        !coarsePointer ||
        nextVw !== vw ||
        Math.abs(nextVh - stableWaveVh) >= 150
      ) {
        stableWaveVh = nextVh;
      }
      vw = nextVw;
      vh = nextVh;
      // Adaptive resolution scale: software rasterizers use a slim 160px wave strip @ 0.5x;
      // hardware GPUs stay crisp at 0.75x CSS px (saves 44%-80% fragment fillrate)
      if (isSoftware) {
        pw = Math.max(1, Math.round(vw * 0.5));
        ph = 90;
      } else {
        const scale = gpuTier === "low" ? 0.6 : 0.75;
        pw = Math.max(1, Math.round(vw * scale));
        ph = Math.max(1, Math.round(vh * scale));
      }
      if (glInitialized) {
        syncCanvasBackingSize();
      }
    };
    resizeCanvas();

    let rafId = 0;
    let prewarmTimerId: number | null = null;
    let lastState: "below" | "active" | "above" | "init" = "init";
    let lastSwRenderMs = 0;
    let lastSwScrollY = -1;
    // The frame callback must not read `window.scrollY`: it runs after other loops have written
    // styles this frame, so the read forced a style recalculation every frame. The scroll event
    // (which fires before the frame callbacks, with clean styles) keeps this copy current.
    let scrollYCache = window.scrollY;

    const clearPrewarmTimer = () => {
      if (prewarmTimerId !== null) {
        window.clearTimeout(prewarmTimerId);
        prewarmTimerId = null;
      }
    };

    const clearSurface = () => {
      if (isSoftware) {
        ctx2d?.clearRect(0, 0, pw, ph);
        return;
      }
      if (!gl || contextLost) return;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };

    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    const drawSoftwareCrest = (
      progress: number,
      stripTopCss: number,
      maxNormY: number
    ) => {
      if (!ctx2d) return;
      const p = Math.max(0, Math.min(1, progress));
      const edgeFade = smoothstep(0, 0.045, p) * smoothstep(1, 0.945, p);
      ctx2d.clearRect(0, 0, pw, ph);

      const scaleX = pw / Math.max(vw, 1);
      const scaleY = ph / 180;
      const localY = (normY: number) => (normY * vh - stripTopCss) * scaleY;
      const flatLineY = Math.max(0, Math.min(ph, localY(maxNormY) + 3));

      // 1. Curved liquid cap bridging wave crest down to fast axis-aligned inset clip edge
      ctx2d.beginPath();
      ctx2d.moveTo(0, localY(waveYCache[0]));
      for (let i = 1; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
        ctx2d.lineTo(uCoords[i] * pw, localY(waveYCache[i]));
      }
      ctx2d.lineTo(pw, flatLineY);
      ctx2d.lineTo(0, flatLineY);
      ctx2d.closePath();
      ctx2d.fillStyle = "#041315";
      ctx2d.fill();

      if (edgeFade <= 0.002) return;

      const bandDepth = Math.min(ph * 0.9, 130 * scaleY);

      // 2. Subsurface botanical pond-jade sheen band underneath the 49-point wave crest
      let minWavePxY = ph;
      let maxWavePxY = 0;
      for (let i = 0; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
        const yPx = localY(waveYCache[i]);
        if (yPx < minWavePxY) minWavePxY = yPx;
        if (yPx > maxWavePxY) maxWavePxY = yPx;
      }

      const grad = ctx2d.createLinearGradient(
        0,
        minWavePxY,
        0,
        Math.min(ph, maxWavePxY + bandDepth)
      );
      grad.addColorStop(0, `rgba(48, 98, 95, ${(0.34 * edgeFade).toFixed(3)})`);
      grad.addColorStop(
        0.4,
        `rgba(16, 48, 50, ${(0.16 * edgeFade).toFixed(3)})`
      );
      grad.addColorStop(1, "rgba(4, 19, 21, 0)");

      ctx2d.beginPath();
      ctx2d.moveTo(0, localY(waveYCache[0]));
      for (let i = 1; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
        ctx2d.lineTo(uCoords[i] * pw, localY(waveYCache[i]));
      }
      for (let i = NOVAPHARM_WAVE_SAMPLES; i >= 0; i--) {
        ctx2d.lineTo(
          uCoords[i] * pw,
          Math.min(ph, localY(waveYCache[i]) + bandDepth)
        );
      }
      ctx2d.closePath();
      ctx2d.fillStyle = grad;
      ctx2d.fill();

      // 3. Subtle dark-jade refractive undercut immediately below meniscus
      const undercutOff = 4.2 * scaleY;
      ctx2d.beginPath();
      ctx2d.moveTo(0, localY(waveYCache[0]) + undercutOff);
      for (let i = 1; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
        ctx2d.lineTo(uCoords[i] * pw, localY(waveYCache[i]) + undercutOff);
      }
      ctx2d.lineWidth = Math.max(1.2, 3.0 * scaleX);
      ctx2d.strokeStyle = `rgba(8, 28, 28, ${(0.24 * edgeFade).toFixed(3)})`;
      ctx2d.lineCap = "round";
      ctx2d.lineJoin = "round";
      ctx2d.stroke();

      // 4. Natural daylight sky-reflection meniscus lip locked along the curve
      const crestOff = 0.8 * scaleY;
      ctx2d.beginPath();
      ctx2d.moveTo(0, localY(waveYCache[0]) + crestOff);
      for (let i = 1; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
        ctx2d.lineTo(uCoords[i] * pw, localY(waveYCache[i]) + crestOff);
      }
      ctx2d.lineWidth = Math.max(1.0, 2.0 * scaleX);
      ctx2d.strokeStyle = `rgba(228, 239, 236, ${(0.58 * edgeFade).toFixed(3)})`;
      ctx2d.stroke();
    };

    const drawLiquidCrest = (
      timeSec: number,
      progress: number,
      stripTopCss: number,
      maxNormY: number
    ) => {
      if (nullFill) {
        // `?null=1`: clear-only draw; the clip-path updates above still run.
        if (isSoftware) {
          if (ctx2d) nullDraw(ctx2d);
        } else if (gl && !contextLost) {
          nullDraw(gl);
        }
        return;
      }
      if (isSoftware) {
        drawSoftwareCrest(progress, stripTopCss, maxNormY);
        return;
      }
      if (!ensureProgramReady()) return;
      if (!gl || !program || !vao || contextLost) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(uResPxLoc, pw, ph);
      gl.uniform2f(uViewportLoc, vw, vh);
      gl.uniform1f(uTimeLoc, timeSec);
      gl.uniform1f(uProgressLoc, progress);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    // -1 hides the block (no wave on screen, or the sheet is shown whole and occludes by itself); otherwise its
    // top edge sits at `pct` % of the sheet's height, plus 2 px so it stays strictly below the clip's lowest
    // vertex (the polygon is written with two decimals).
    let lastOccluderPct = -2;
    const placeOccluder = (pct: number) => {
      if (pct === lastOccluderPct) return;
      lastOccluderPct = pct;
      const occluder = occluderRef?.current;
      if (!occluder) return;
      if (pct >= 0) occluder.style.transform = `translate3d(0,calc(${pct}% + 2px),0)`;
      occluder.style.visibility = pct < 0 ? "hidden" : "visible";
    };

    const applyBelowState = () => {
      const target = clipTargetRef.current;
      if (target) {
        target.style.visibility = "hidden";
        target.style.pointerEvents = "none";
        target.style.clipPath = "polygon(0% 100%, 100% 100%, 100% 100%, 0% 100%)";
        lastClipPath = "";
        lastPointerEvents = "none";
      }
      placeOccluder(-1);
      canvas.style.opacity = "0";
      canvas.style.visibility = "hidden";
      clearSurface();
    };

    const applyAboveState = () => {
      const target = clipTargetRef.current;
      if (target) {
        target.style.visibility = "visible";
        target.style.pointerEvents = "auto";
        target.style.clipPath = "";
        lastClipPath = "";
        lastPointerEvents = "auto";
      }
      placeOccluder(-1);
      canvas.style.opacity = "0";
      canvas.style.visibility = "hidden";
      clearSurface();
    };

    const frameProbe = loopProbe({ id: "wave:frame", layer: "wave" });
    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      frameProbe.setActive(false);
    };

    const renderFrame = (nowMs: number) => {
      const t0 = frameProbe.begin();
      rafId = 0;
      const waveSpan = Math.max(1, stableWaveVh * NOVAPHARM_WAVE_SPAN_VH);
      const sy = scrollYCache;
      const progress = Math.max(0, Math.min(1, sy / waveSpan));

      if (sy <= 0 || progress <= 0.0005) {
        lastSwScrollY = -1;
        const changed = lastState !== "below";
        if (lastState !== "below") {
          lastState = "below";
          applyBelowState();
        }
        frameProbe.setActive(false);
        frameProbe.end(t0, changed);
        return;
      }

      if (sy >= waveSpan || progress >= 0.999) {
        lastSwScrollY = -1;
        const changed = lastState !== "above";
        if (lastState !== "above") {
          lastState = "above";
          applyAboveState();
        }
        frameProbe.setActive(false);
        frameProbe.end(t0, changed);
        return;
      }

      if (document.hidden) {
        frameProbe.setActive(false);
        frameProbe.end(t0, false);
        return;
      }

      if (
        isSoftware &&
        lastState === "active" &&
        lastSwScrollY === sy &&
        lastSwRenderMs > 0 &&
        nowMs - lastSwRenderMs < 32
      ) {
        if (!prefersReducedMotion) {
          rafId = window.requestAnimationFrame(renderFrame);
        } else {
          frameProbe.setActive(false);
        }
        frameProbe.end(t0, false);
        return;
      }
      lastSwScrollY = sy;
      lastSwRenderMs = nowMs;

      clearPrewarmTimer();
      ensureGLInitialized();

      // Active wave transition: update clip-path & liquid meniscus in the exact same tick
      const target = clipTargetRef.current;
      if (lastState !== "active") {
        lastState = "active";
        if (target) {
          target.style.visibility = "visible";
        }
        canvas.style.visibility = "visible";
        canvas.style.opacity = "1";
      }
      if (target) {
        const pointerEvents = progress > 0.12 ? "auto" : "none";
        if (pointerEvents !== lastPointerEvents) {
          lastPointerEvents = pointerEvents;
          target.style.pointerEvents = pointerEvents;
        }
      }

      const timeSec = prefersReducedMotion ? 0 : frameTime(nowMs) * 0.001;

      let minNormY = 1;
      let maxNormY = 0;
      for (let i = 0; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
        const normY = evaluateNovapharmWaveY(uCoords[i], timeSec, progress);
        waveYCache[i] = normY;
        clipY[i] = normY;
        if (normY < minNormY) minNormY = normY;
        if (normY > maxNormY) maxNormY = normY;
      }
      maxNormY = Math.max(0, Math.min(1, maxNormY));
      const stripTopCss = Math.round(minNormY * vh) - 12;

      if (target) {
        // Software tier uses Skia O(1) rectangular inset scissor while 160px Canvas2D strip paints curved liquid cap
        const clipPath = isSoftware
          ? `inset(${(maxNormY * 100).toFixed(2)}% 0 0 0)`
          : clipBuilder.build(clipY);
        if (clipPath !== lastClipPath) {
          lastClipPath = clipPath;
          target.style.clipPath = clipPath;
        }
        if (!isSoftware) placeOccluder(Math.ceil(maxNormY * 10000) / 100);
      }
      if (isSoftware) {
        canvas.style.transform = `translate3d(0px, ${stripTopCss}px, 0)`;
      }

      drawLiquidCrest(timeSec, progress, stripTopCss, maxNormY);

      // Keep the water drifting while any of it is on screen, at rest or not. The loop parks only
      // on the paths above that return early: wave not yet entered (below), fully passed (above)
      // or the tab hidden. Scroll-driven on software.
      if (!isSoftware && (!prefersReducedMotion || (!programReady && !programFailed))) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        frameProbe.setActive(false);
      }
      frameProbe.end(t0, true);
    };

    const ensureRunning = () => {
      if (!rafId && !document.hidden) {
        rafId = window.requestAnimationFrame(renderFrame);
        frameProbe.setActive(true);
      }
    };

    const onScroll = () => {
      const sy = window.scrollY;
      scrollYCache = sy;
      const waveSpan = Math.max(1, stableWaveVh * NOVAPHARM_WAVE_SPAN_VH);

      // Never wake RAF when already settled at top (Hero) or past wave (Zones C–G)
      if (sy <= 0 && lastState === "below") return;
      if (sy >= waveSpan && lastState === "above") return;

      const progress = sy / waveSpan;
      if (progress <= 0.0005 && lastState === "below") return;
      if (progress >= 0.999 && lastState === "above") return;

      if (!glInitialized && sy > 0 && sy < waveSpan) {
        clearPrewarmTimer();
        ensureGLInitialized();
      }
      ensureRunning();
    };

    const onResize = () => {
      resizeCanvas();
      const sy = window.scrollY;
      scrollYCache = sy;
      const waveSpan = Math.max(1, stableWaveVh * NOVAPHARM_WAVE_SPAN_VH);
      if (sy <= 0 && lastState === "below") return;
      if (sy >= waveSpan && lastState === "above") return;
      lastState = "init";
      ensureRunning();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else if (lastState === "active") {
        ensureRunning();
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      if (lastState === "active") {
        ensureRunning();
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      programReady = false;
      pendingProgram = null;
      stopLoop();
    };

    const onContextRestored = () => {
      contextLost = false;
      if (glInitialized && gl) {
        parallelExt = gl.getExtension(
          "KHR_parallel_shader_compile"
        ) as KHRParallelShaderCompile | null;
        beginAsyncGLCompile();
        syncCanvasBackingSize();
      } else {
        glInitialized = false;
      }
      const sy = window.scrollY;
      scrollYCache = sy;
      const waveSpan = Math.max(1, stableWaveVh * NOVAPHARM_WAVE_SPAN_VH);
      if (sy > 0 && sy < waveSpan) {
        lastState = "init";
        ensureRunning();
      }
    };

    // Apply initial clip/visibility state immediately without idle GPU compile bursts.
    renderFrame(performance.now());

    // Pre-warm WebGL2 context + async shader link after 2200ms idle on HW GPU so shader link
    // completes cleanly after the Hero morph settles without blocking startup.
    const initialWaveSpan = Math.max(1, stableWaveVh * NOVAPHARM_WAVE_SPAN_VH);
    if (!isSoftware && !glInitialized && window.scrollY < initialWaveSpan) {
      prewarmTimerId = window.setTimeout(() => {
        prewarmTimerId = null;
        const currentWaveSpan = Math.max(
          1,
          stableWaveVh * NOVAPHARM_WAVE_SPAN_VH
        );
        if (!document.hidden && window.scrollY < currentWaveSpan) {
          ensureGLInitialized();
        }
      }, 2200);
    }

    const canvasRo =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(onResize)
        : null;
    canvasRo?.observe(canvas);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      clearPrewarmTimer();
      stopLoop();
      canvasRo?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);

      if (gl && !contextLost) {
        cleanupPendingShaders();
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    };
  }, [clipTargetRef, occluderRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 h-full w-full select-none"
      style={{ visibility: "hidden", opacity: 0 }}
    />
  );
}
