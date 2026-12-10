"use client";

import React, { useEffect, useRef } from "react";

/** Number of horizontal wave segments (49 vertices along the crest curve for smooth, compact clip-path). */
export const NOVAPHARM_WAVE_SAMPLES = 48;

/** Scroll distance (as a fraction of viewport height) over which the wave sweeps bottom -> top. */
export const NOVAPHARM_WAVE_SPAN_VH = 0.96;

/**
 * Shared multi-harmonic liquid wave math evaluated in normalized viewport height [0..1]
 * (0 = top edge, 1 = bottom edge).
 *
 * Kept bit-for-bit identical with the GLSL `evalWave` function below so the CSS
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

  // Sweeps from 1.08 (cleanly below bottom edge) to -0.09 (cleanly past top edge + bloom)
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
// Returns vec2(normY, dNormY_du)
vec2 evalWaveAndDeriv(float u, float timeSec, float p) {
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
  return vec2(normY, dNormY);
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

  vec2 wave = evalWaveAndDeriv(u, u_time, p);
  float waveYCss = wave.x * u_viewport.y;

  // Slope in CSS pixel space: d(waveYCss) / d(xCss)
  float slope = wave.y * (u_viewport.y / max(u_viewport.x, 1.0));

  // Signed perpendicular distance in CSS pixels:
  //   d < 0 : above the liquid crest (atmospheric optical bloom over Hero)
  //   d = 0 : exact optical liquid meniscus lip
  //   d > 0 : below the crest (subsurface emerald-teal glass sheen & caustics over Koi Pond)
  float dy = yCss - waveYCss;
  float invLen = inversesqrt(1.0 + slope * slope);
  float d = dy * invLen;

  // Early-out far outside optical influence band (~95px above, ~245px below)
  float sheenDepth = clamp(u_viewport.y * 0.19, 148.0, 185.0);
  if (d < -95.0 || d > sheenDepth * 1.55) {
    fragColor = vec4(0.0);
    return;
  }

  // ---------------------------------------------------------------------------
  // 1. Subsurface emerald-teal translucent glass sheen below the crest (d > 0)
  // ---------------------------------------------------------------------------
  float belowMask = smoothstep(-2.2, 4.2, d);
  float depthPos = max(d, 0.0);
  float z = depthPos / sheenDepth;

  // Smooth analytic decay over ~150-180px into full clarity
  float bodyDecay = exp(-pow(z * 1.75, 1.32)) * smoothstep(1.52, 1.08, z);
  float sheenA = belowMask * bodyDecay * 0.42;

  // Continuous color transition from luminous sea-glass aqua near lip -> deep pond emerald-teal
  vec3 sheenTop  = vec3(0.18, 0.72, 0.73);
  vec3 sheenMid  = vec3(0.04, 0.30, 0.33);
  vec3 sheenDeep = vec3(0.015, 0.11, 0.13);
  vec3 sheenCol  = mix(sheenTop, sheenMid, smoothstep(0.0, 0.34, z));
  sheenCol       = mix(sheenCol, sheenDeep, smoothstep(0.28, 0.92, z));

  vec4 acc = vec4(sheenCol * sheenA, sheenA);

  // ---------------------------------------------------------------------------
  // 2. Delicate organic animated subsurface caustic shimmer (d > 0)
  // ---------------------------------------------------------------------------
  if (d > 0.0 && z < 1.25) {
    float cPhase1 = u * 10.5 - u_time * 0.36 + sin(u * 4.4 + u_time * 0.32) * 0.42 + z * 0.78;
    float cPhase2 = u * 16.5 + u_time * 0.24 + cos(u * 6.2 - u_time * 0.44) * 0.38 - z * 0.62;
    float w1 = 0.5 + 0.5 * sin(cPhase1 * PI);
    float w2 = 0.5 + 0.5 * sin(cPhase2 * PI + sin(cPhase1 * 1.6) * 0.75);
    float caustic = pow(w1 * w2, 1.8);

    float causticEnv = smoothstep(1.5, 14.0, d) * exp(-pow(z * 2.15, 1.38));
    float cIntensity = caustic * causticEnv * 0.16;
    vec3 causticCol  = vec3(0.66, 0.99, 0.97);
    vec4 causticLayer = vec4(causticCol * cIntensity, cIntensity * 0.68);
    acc = overPremul(causticLayer, acc);
  }

  // ---------------------------------------------------------------------------
  // 3. Continuous optical bloom halo above & across the liquid lip (ZERO bands)
  // ---------------------------------------------------------------------------
  // Smooth C^2 asymmetric sigma so bloom breathes softly ~28-38px above the lip
  // and cushions smoothly down into the liquid surface.
  float sideMix = smoothstep(-5.5, 5.5, d);
  float sigmaOuter = mix(21.5, 25.0, sideMix);
  float outerBloom = exp(-pow(abs(d) / sigmaOuter, 1.35));

  // Luminous sea-glass aqua mist slightly more chromatic above the lip (1:1 Novapharm optics)
  vec3 outerCol = mix(vec3(0.24, 0.80, 0.86), vec3(0.40, 0.90, 0.91), sideMix);
  float outerA  = outerBloom * 0.42;
  acc = overPremul(vec4(outerCol * outerA, outerA), acc);

  // Tighter luminous glass-edge cushion hugging the lip
  float sigmaInner = mix(8.4, 10.2, sideMix);
  float innerBloom = exp(-pow(abs(d + 0.5) / sigmaInner, 1.45));
  vec3 innerCol = mix(vec3(0.56, 0.95, 0.96), vec3(0.72, 0.98, 0.97), sideMix);
  float innerA  = innerBloom * 0.46;
  acc = overPremul(vec4(innerCol * innerA, innerA), acc);

  // ---------------------------------------------------------------------------
  // 4. Refractive secondary liquid-tension highlight right below the crest (d ≈ +5px)
  // ---------------------------------------------------------------------------
  float refractBand = exp(-pow((d - 5.0) / 4.0, 2.0));
  vec3 refractCol   = vec3(0.78, 0.99, 0.98);
  float refractA    = refractBand * 0.36;
  acc = overPremul(vec4(refractCol * refractA, refractA), acc);

  // ---------------------------------------------------------------------------
  // 5. Crisp pearlescent optical specular core right on the liquid lip (d ≈ 0)
  // ---------------------------------------------------------------------------
  // Subtle organic traveling light sheen + gentle curvature Fresnel
  float shimmer = 0.93 + 0.07 * sin(u * TAU * 1.8 - u_time * 0.95 + slope * 1.4);
  float coreHalo = exp(-pow(d / 3.4, 2.0));
  vec3 coreHaloCol = vec3(0.84, 1.0, 0.99); // #D6FFFC
  float coreHaloA  = coreHalo * 0.64;
  acc = overPremul(vec4(coreHaloCol * coreHaloA, coreHaloA), acc);

  float coreSpec = exp(-pow(d / 2.15, 2.0));
  vec3 coreSpecCol = mix(vec3(0.84, 1.0, 0.99), vec3(1.0, 1.0, 1.0), coreSpec);
  float coreSpecA  = clamp(coreSpec * 0.95 * shimmer, 0.0, 1.0);
  acc = overPremul(vec4(coreSpecCol * coreSpecA, coreSpecA), acc);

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

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createWaveProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  if (!vs) return null;
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!fs) {
    gl.deleteShader(vs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  // Shaders can be safely detached/deleted immediately after linking
  gl.detachShader(program, vs);
  gl.detachShader(program, fs);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

type NovapharmWaveOverlayProps = {
  /** Ref to the Koi Pond + Crystal Terrarium container clipped pixel-for-pixel along the wave curve. */
  clipTargetRef: React.RefObject<HTMLDivElement | null>;
};

/**
 * 1:1 Novapharm rising liquid wave transition overlay (single-draw-call WebGL2).
 *
 * Synchronizes BOTH the 48-segment CSS `clip-path: polygon(...)` on `clipTargetRef`
 * and the continuous WebGL2 optical liquid meniscus / subsurface caustic shader inside
 * the exact same RAF tick so there is zero frame drift and zero stair-step banding.
 *
 * Zero GPU/RAF overhead outside the active transition (`scrollY <= 0` or `scrollY >= waveSpan`):
 * scroll listener returns immediately without waking RAF, and the overlay canvas hides.
 */
export default function NovapharmWaveOverlay({
  clipTargetRef,
}: NovapharmWaveOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let gl: WebGL2RenderingContext | null = null;
    let glInitialized = false;
    let program: WebGLProgram | null = null;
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

    let vw = Math.max(1, window.innerWidth);
    let vh = Math.max(1, window.innerHeight);
    let pw = vw;
    let ph = vh;

    let idleCallbackId: number | null = null;
    let idleFallbackTimer: number | null = null;

    const cancelDeferredGLInit = () => {
      if (
        idleCallbackId !== null &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleCallbackId);
        idleCallbackId = null;
      }
      if (idleFallbackTimer !== null) {
        window.clearTimeout(idleFallbackTimer);
        idleFallbackTimer = null;
      }
    };

    const syncCanvasBackingSize = () => {
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      if (gl && !contextLost) {
        gl.viewport(0, 0, pw, ph);
      }
    };

    const initGLResources = () => {
      if (!gl || contextLost) return;
      program = createWaveProgram(gl);
      vao = program ? gl.createVertexArray() : null;
      uResPxLoc = program ? gl.getUniformLocation(program, "u_resPx") : null;
      uViewportLoc = program ? gl.getUniformLocation(program, "u_viewport") : null;
      uTimeLoc = program ? gl.getUniformLocation(program, "u_time") : null;
      uProgressLoc = program ? gl.getUniformLocation(program, "u_progress") : null;
      if (program && vao) {
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.BLEND);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
      }
    };

    const ensureGLInitialized = () => {
      if (glInitialized || contextLost) return;
      glInitialized = true;
      cancelDeferredGLInit();
      syncCanvasBackingSize();
      gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });
      if (!gl) return;
      initGLResources();
      gl.viewport(0, 0, pw, ph);
    };

    // Pre-computed horizontal percentage prefixes for zero-overhead 48-segment polygon generation
    const uCoords = new Float32Array(NOVAPHARM_WAVE_SAMPLES + 1);
    const uPrefixes: string[] = new Array(NOVAPHARM_WAVE_SAMPLES + 1);
    for (let i = 0; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
      const u = i / NOVAPHARM_WAVE_SAMPLES;
      uCoords[i] = u;
      uPrefixes[i] = `${(u * 100).toFixed(2)}% `;
    }
    const clipParts: string[] = new Array(NOVAPHARM_WAVE_SAMPLES + 3);
    clipParts[NOVAPHARM_WAVE_SAMPLES + 1] = "100% 102%";
    clipParts[NOVAPHARM_WAVE_SAMPLES + 2] = "0% 102%";

    const resizeCanvas = () => {
      vw = Math.max(1, window.innerWidth);
      vh = Math.max(1, window.innerHeight);
      // Cap DPR strictly to 1.0: translucent refractive meniscus is visually identical at 1x CSS px
      pw = vw;
      ph = vh;
      if (glInitialized) {
        syncCanvasBackingSize();
      }
    };
    resizeCanvas();

    let rafId = 0;
    let lastState: "below" | "active" | "above" | "init" = "init";

    const clearWebGL = () => {
      if (!gl || contextLost) return;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };

    const drawLiquidCrest = (timeSec: number, progress: number) => {
      if (!gl || !program || !vao || contextLost) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(uResPxLoc, pw, ph);
      gl.uniform2f(uViewportLoc, vw, vh);
      gl.uniform1f(uTimeLoc, timeSec);
      gl.uniform1f(uProgressLoc, progress);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const applyBelowState = () => {
      const target = clipTargetRef.current;
      if (target) {
        target.style.visibility = "hidden";
        target.style.pointerEvents = "none";
        target.style.clipPath = "polygon(0% 100%, 100% 100%, 100% 100%, 0% 100%)";
      }
      canvas.style.opacity = "0";
      canvas.style.visibility = "hidden";
      clearWebGL();
    };

    const applyAboveState = () => {
      const target = clipTargetRef.current;
      if (target) {
        target.style.visibility = "visible";
        target.style.pointerEvents = "auto";
        target.style.clipPath = "";
      }
      canvas.style.opacity = "0";
      canvas.style.visibility = "hidden";
      clearWebGL();
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const renderFrame = (nowMs: number) => {
      rafId = 0;
      const waveSpan = Math.max(1, vh * NOVAPHARM_WAVE_SPAN_VH);
      const sy = window.scrollY;
      const progress = Math.max(0, Math.min(1, sy / waveSpan));

      if (sy <= 0 || progress <= 0.0005) {
        if (lastState !== "below") {
          lastState = "below";
          applyBelowState();
        }
        return;
      }

      if (sy >= waveSpan || progress >= 0.999) {
        if (lastState !== "above") {
          lastState = "above";
          applyAboveState();
        }
        return;
      }

      if (document.hidden) {
        return;
      }

      ensureGLInitialized();

      // Active wave transition: update 48-segment clip-path & WebGL2 meniscus in the exact same tick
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
        target.style.pointerEvents = progress > 0.12 ? "auto" : "none";
      }

      const timeSec = prefersReducedMotion ? 0 : nowMs * 0.001;

      for (let i = 0; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
        const normY = evaluateNovapharmWaveY(uCoords[i], timeSec, progress);
        const clampedPct = Math.max(-2, Math.min(102, normY * 100));
        clipParts[i] = `${uPrefixes[i]}${clampedPct.toFixed(2)}%`;
      }

      if (target) {
        target.style.clipPath = `polygon(${clipParts.join(",")})`;
      }

      drawLiquidCrest(timeSec, progress);

      // Keep smooth live water drift ONLY while mid-transition (0 < progress < 0.999)
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const ensureRunning = () => {
      if (!rafId && !document.hidden) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const onScroll = () => {
      const sy = window.scrollY;
      const waveSpan = Math.max(1, vh * NOVAPHARM_WAVE_SPAN_VH);

      // Never wake RAF when already settled at top (Hero) or past wave (Zones C–G)
      if (sy <= 0 && lastState === "below") return;
      if (sy >= waveSpan && lastState === "above") return;

      const progress = sy / waveSpan;
      if (progress <= 0.0005 && lastState === "below") return;
      if (progress >= 0.999 && lastState === "above") return;

      if (!glInitialized && sy > 0 && sy < waveSpan) {
        ensureGLInitialized();
      }
      ensureRunning();
    };

    const onResize = () => {
      resizeCanvas();
      const sy = window.scrollY;
      const waveSpan = Math.max(1, vh * NOVAPHARM_WAVE_SPAN_VH);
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
      stopLoop();
    };

    const onContextRestored = () => {
      contextLost = false;
      if (glInitialized && gl) {
        initGLResources();
        syncCanvasBackingSize();
      } else {
        glInitialized = false;
      }
      const sy = window.scrollY;
      const waveSpan = Math.max(1, vh * NOVAPHARM_WAVE_SPAN_VH);
      if (sy > 0 && sy < waveSpan) {
        lastState = "init";
        ensureRunning();
      }
    };

    // Apply initial clip/visibility state immediately without forcing WebGL2 boot compile
    renderFrame(performance.now());

    // Defer WebGL2 context + shader compile past Hero boot via requestIdleCallback
    // (or immediately on first scroll > 0) to eliminate the ~52ms boot LoAF.
    if (!glInitialized) {
      idleFallbackTimer = window.setTimeout(() => {
        idleFallbackTimer = null;
        if (glInitialized) return;
        if (typeof window.requestIdleCallback === "function") {
          idleCallbackId = window.requestIdleCallback(
            () => {
              idleCallbackId = null;
              ensureGLInitialized();
            },
            { timeout: 1500 }
          );
        } else {
          ensureGLInitialized();
        }
      }, 2600);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      cancelDeferredGLInit();
      stopLoop();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);

      if (gl && !contextLost) {
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    };
  }, [clipTargetRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 h-full w-full select-none"
      style={{ visibility: "hidden", opacity: 0 }}
    />
  );
}
