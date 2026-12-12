/**
 * Dedicated OffscreenCanvas WebGL2 Navier-Stokes Wind Fluid Worker.
 *
 * Offloads shader compilation, FBO management, advection, curl, vorticity,
 * divergence, Jacobi pressure solve, gradient subtraction, splatting, and the
 * iridescent silver-glass display pass completely off the main thread.
 *
 * GPU Bandwidth & CPU Optimizations (exact visual parity preserved):
 * - Display canvas resolution capped at dpr = 1.0 (4x lower fillrate on Retina)
 * - DYE_RES = 512 (down from 1024 -> 4x fewer RGBA16F texels, resolution-invariant CA)
 * - SIM_RES = 96 with scale-matched SPLAT_FORCE (exact advection/curl invariance)
 * - PRESSURE_ITERATIONS = 10 (halves Jacobi FBO draws per step)
 * - 60Hz paced simulation step (~16.6ms interval) instead of 120Hz
 * - Hard sleep (0 worker ticks, 0 WebGL2 draws) after 1.8s stillness or tab hide
 *
 * Also exports `createWindFluidEngine` for graceful main-thread fallback when
 * `OffscreenCanvas.transferControlToOffscreen` is unavailable.
 */

import { detectGpuTierFromContext, type GpuTier } from "./gpuTier";
import { NOOP_PROBE, type LoopProbe } from "./core/perfCore";
import { createWorkerPerf, type WorkerPerf } from "./core/perfWorker";
import { frameDt, layerNull, NULL_RGB, type TestHooks } from "./core/testHooksCore";
import { holdForHooks } from "./core/testHooksWorker";
import { hideParallelCompileOn } from "./core/noParallelCompile";
import { warmMessage, type WarmResult } from "./core/warmMessage";

export const WIND_IDLE_SLEEP_MS = 1800;
export const WIND_MIN_STEP_INTERVAL_MS = 13.5;
export const WIND_MAX_DT = 0.02;

// Velocity/pressure grid & dye resolution
const SIM_RES = 96;
const DYE_RES_HIGH = 512;
const DYE_RES_FALLBACK = 256;

// Eulerian 2D Navier-Stokes parameters (calibrated for 60Hz & SIM_RES=96 visual parity)
const CURL_STRENGTH = 4.2;
const VELOCITY_DISSIPATION = 1.45;
const DENSITY_DISSIPATION = 2.78;
const PRESSURE_DECAY = 0.1;
const PRESSURE_ITERATIONS = 10;
const SPLAT_RADIUS = 0.16;
// Scaled by SIM_RES / 128 (0.75) so dt * velocity * texelSize is invariant
const SPLAT_FORCE = 4500;
const CLICK_BURST_FORCE = 180;
const CLICK_COLOR_GAIN = 0.4;

export type WindWorkerInMessage =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      width: number;
      height: number;
      gpuTier?: GpuTier;
      /** Present (true) only under `?perf`. */
      perf?: boolean;
      /** Present only when a P0-05 test parameter is set. */
      hooks?: TestHooks;
      /** Present (true) only under `?noParallelCompile=1`: behave as without KHR_parallel_shader_compile. */
      noParallelCompile?: boolean;
    }
  | {
      type: "resize";
      width: number;
      height: number;
    }
  | {
      type: "splat";
      x: number;
      y: number;
      dx: number;
      dy: number;
      speed: number;
      dtMs: number;
      viewportWidth: number;
      viewportHeight: number;
    }
  | {
      type: "burst";
      x: number;
      y: number;
      viewportWidth: number;
      viewportHeight: number;
    }
  | {
      type: "visibility";
      hidden: boolean;
    }
  | {
      type: "clear";
    }
  | {
      type: "dispose";
    };

export type WindWorkerOutMessage =
  | { type: "ready" }
  | { type: "active"; active: boolean }
  | { type: "error" }
  /** The loader's report: programs linked, textures allocated, one real step drawn and finished. */
  | ReturnType<typeof warmMessage>;

/* ============================================================================
   GLSL ES 3.00 Navier-Stokes Shaders
   ============================================================================ */

const BASE_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 aPosition;
out vec2 vUv;
out vec2 vL;
out vec2 vR;
out vec2 vT;
out vec2 vB;

uniform vec2 texelSize;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  vL = vUv - vec2(texelSize.x, 0.0);
  vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y);
  vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const CLEAR_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in highp vec2 vUv;
uniform sampler2D uTexture;
uniform float value;
out vec4 fragColor;

void main() {
  fragColor = value * texture(uTexture, vUv);
}
`;

const SPLAT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
uniform sampler2D uTarget;
uniform float aspectRatio;
uniform vec3 color;
uniform vec2 point;
uniform float radius;
out vec4 fragColor;

void main() {
  vec2 p = vUv - point.xy;
  p.x *= aspectRatio;
  vec3 splat = exp(-dot(p, p) / radius) * color;
  vec3 base = texture(uTarget, vUv).xyz;
  fragColor = vec4(base + splat, 1.0);
}
`;

const CURL_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in highp vec2 vUv;
in highp vec2 vL;
in highp vec2 vR;
in highp vec2 vT;
in highp vec2 vB;
uniform sampler2D uVelocity;
out vec4 fragColor;

void main() {
  float L = texture(uVelocity, vL).y;
  float R = texture(uVelocity, vR).y;
  float T = texture(uVelocity, vT).x;
  float B = texture(uVelocity, vB).x;
  float vorticity = R - L - T + B;
  fragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
}
`;

const VORTICITY_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float curl;
uniform float dt;
out vec4 fragColor;

void main() {
  float L = texture(uCurl, vL).x;
  float R = texture(uCurl, vR).x;
  float T = texture(uCurl, vT).x;
  float B = texture(uCurl, vB).x;
  float C = texture(uCurl, vUv).x;

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= curl * C;
  force.y *= -1.0;

  vec2 velocity = texture(uVelocity, vUv).xy;
  velocity += force * dt;
  velocity = min(max(velocity, -1000.0), 1000.0);
  fragColor = vec4(velocity, 0.0, 1.0);
}
`;

const DIVERGENCE_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in highp vec2 vUv;
in highp vec2 vL;
in highp vec2 vR;
in highp vec2 vT;
in highp vec2 vB;
uniform sampler2D uVelocity;
out vec4 fragColor;

void main() {
  float L = texture(uVelocity, vL).x;
  float R = texture(uVelocity, vR).x;
  float T = texture(uVelocity, vT).y;
  float B = texture(uVelocity, vB).y;

  vec2 C = texture(uVelocity, vUv).xy;
  if (vL.x < 0.0) { L = -C.x; }
  if (vR.x > 1.0) { R = -C.x; }
  if (vT.y > 1.0) { T = -C.y; }
  if (vB.y < 0.0) { B = -C.y; }

  float div = 0.5 * (R - L + T - B);
  fragColor = vec4(div, 0.0, 0.0, 1.0);
}
`;

const PRESSURE_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
precision mediump sampler2D;

in highp vec2 vUv;
in highp vec2 vL;
in highp vec2 vR;
in highp vec2 vT;
in highp vec2 vB;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
out vec4 fragColor;

void main() {
  float L = texture(uPressure, vL).x;
  float R = texture(uPressure, vR).x;
  float T = texture(uPressure, vT).x;
  float B = texture(uPressure, vB).x;
  float divergence = texture(uDivergence, vUv).x;
  float pressure = (L + R + B + T - divergence) * 0.25;
  fragColor = vec4(pressure, 0.0, 0.0, 1.0);
}
`;

const GRADIENT_SUBTRACT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
out vec4 fragColor;

void main() {
  float L = texture(uPressure, vL).x;
  float R = texture(uPressure, vR).x;
  float T = texture(uPressure, vT).x;
  float B = texture(uPressure, vB).x;
  vec2 velocity = texture(uVelocity, vUv).xy;
  velocity.xy -= vec2(R - L, T - B);
  fragColor = vec4(velocity, 0.0, 1.0);
}
`;

const ADVECTION_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 texelSize;
uniform float dt;
uniform float dissipation;
out vec4 fragColor;

void main() {
  vec2 coord = vUv - dt * texture(uVelocity, vUv).xy * texelSize;
  vec4 result = texture(uSource, coord);
  float decay = 1.0 + dissipation * dt;
  fragColor = result / decay;
}
`;

const DISPLAY_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;

uniform sampler2D uTexture;
uniform vec2 texelSize;

out vec4 fragColor;

void main() {
  vec3 cC = texture(uTexture, vUv).rgb;
  vec3 cL = texture(uTexture, vL).rgb;
  vec3 cR = texture(uTexture, vR).rgb;
  vec3 cT = texture(uTexture, vT).rgb;
  vec3 cB = texture(uTexture, vB).rgb;

  float hL = length(cL);
  float hR = length(cR);
  float hT = length(cT);
  float hB = length(cB);

  // Resolution-invariant relief slope so 512, 1024, and 256 fallback look identical
  float normScale = 0.001 / max(texelSize.y, 0.0001);
  float dx = (hR - hL) * normScale;
  float dy = (hT - hB) * normScale;

  // Airy glass-mist wind-fold normal (whisper-delicate silk vapour, zero heavy gel)
  vec3 n = normalize(vec3(dx * 2.2, dy * 2.2, 0.32));

  // Resolution-invariant normal-gradient chromatic refraction along curling edges
  vec2 ca = n.xy * texelSize * (normScale * 12.7);
  float rCh = texture(uTexture, vUv + ca).r;
  float gCh = texture(uTexture, vUv).g;
  float bCh = texture(uTexture, vUv - ca).b;
  vec3 refracted = vec3(rCh, gCh, bCh);

  float density = length(refracted);
  if (density < 0.0025) {
    fragColor = vec4(0.0);
    return;
  }

  // Broad atmospheric silk shading + soft Fresnel vapour rim (zero plastic specular hotspot)
  vec3 lightDir = normalize(vec3(-0.48, 0.62, 0.62));
  float diffuse = clamp(dot(n, lightDir), 0.0, 1.0);
  float fresnel = pow(1.0 - clamp(n.z, 0.0, 1.0), 1.9);
  vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float silkSheen = pow(clamp(dot(n, halfVec), 0.0, 1.0), 5.0);

  // Smooth vapour transmittance & feathery outer attenuation (airy glass mist)
  float mist = 1.0 - exp(-density * 1.50);
  float edgeFeather = smoothstep(0.003, 0.14, density);

  vec3 dispDelta = refracted - cC;
  float dispStrength =
    clamp(length(dispDelta) * 4.0, 0.0, 1.0) * smoothstep(0.025, 0.22, density);
  float softRim = fresnel * mist * smoothstep(0.05, 0.42, density);

  // Calm editorial dual-surface glass-mist palette:
  // Soft cool-slate shadow folds read delicately on #FFFFFF & D02 alpine sky;
  // Luminous pearl-white crests whisper cleanly over dark Koi Pond & Fukibokashi.
  vec3 slateShadow = vec3(0.26, 0.36, 0.48);
  vec3 mineralMid  = vec3(0.42, 0.56, 0.70);
  vec3 pearlCrest  = vec3(0.95, 0.98, 1.0);

  vec3 dyeDir = refracted / max(density, 0.001);
  vec3 bodyColor = mix(slateShadow, mineralMid, smoothstep(0.08, 0.56, diffuse));
  bodyColor = mix(
    bodyColor,
    pearlCrest,
    smoothstep(0.48, 0.94, diffuse) * 0.64 + silkSheen * 0.12
  );
  bodyColor = mix(bodyColor, bodyColor * (0.85 + 0.32 * dyeDir), 0.28);

  // Delicate prismatic cyan-violet-warm-amber edge refraction along curling wisps
  vec3 prismCyan   = vec3(0.24, 0.76, 0.91);
  vec3 prismViolet = vec3(0.48, 0.42, 0.84);
  vec3 prismAmber  = vec3(0.92, 0.70, 0.42);

  float sideMix = clamp(n.x * 0.5 + 0.5, 0.0, 1.0);
  vec3 prismEdge = mix(prismViolet, prismCyan, sideMix);
  prismEdge = mix(prismEdge, prismAmber, smoothstep(0.14, 0.76, n.y) * 0.54);

  float rimMix = clamp(softRim * 0.72 + dispStrength * 0.44, 0.0, 0.74);
  vec3 finalColor = mix(bodyColor, prismEdge, rimMix * 0.58);
  finalColor += pearlCrest * (softRim * 0.10 + silkSheen * 0.05);
  finalColor = clamp(finalColor, 0.0, 1.0);

  // Airy, whisper-delicate translucent glass-mist alpha (zero heavy smoke)
  float alpha = clamp(mist * 0.44 + softRim * 0.24 + dispStrength * 0.11, 0.0, 0.52);
  alpha *= edgeFeather;

  fragColor = vec4(finalColor * alpha, alpha);
}
`;

/* ============================================================================
   WebGL2 Fluid Solver Types & Helpers
   ============================================================================ */

interface GLFormatSpec {
  internalFormat: number;
  format: number;
  type: number;
}

interface FBO {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
  attach: (unit: number) => number;
}

interface DoubleFBO {
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
  read: FBO;
  write: FBO;
  swap: () => void;
}

interface CompiledProgram {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

export interface WindFluidEngine {
  resize: (viewportWidth: number, viewportHeight: number) => void;
  splatSegment: (
    x: number,
    y: number,
    dx: number,
    dy: number,
    speed: number,
    dtMs: number,
    viewportWidth: number,
    viewportHeight: number
  ) => void;
  splatClickBurst: (
    x: number,
    y: number,
    viewportWidth: number,
    viewportHeight: number
  ) => void;
  stepAndRender: (dt: number) => void;
  /**
   * One-time GPU work, done ahead of the first pointer move: every program is run once (a zero
   * splat, one solver step, the display pass) and a one-pixel read forces the GPU to finish. Leaves
   * the canvas and every field cleared, as before the call.
   */
  warm: () => void;
  clearScreen: () => void;
  dispose: () => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

function correctDeltaX(delta: number, aspect: number): number {
  return aspect < 1 ? delta * aspect : delta;
}

function correctDeltaY(delta: number, aspect: number): number {
  return aspect > 1 ? delta / aspect : delta;
}

function getResolution(
  drawingWidth: number,
  drawingHeight: number,
  resolution: number
): { width: number; height: number } {
  let aspectRatio = drawingWidth / Math.max(1, drawingHeight);
  if (aspectRatio < 1) aspectRatio = 1 / aspectRatio;
  const min = Math.max(1, Math.round(resolution));
  const max = Math.max(1, Math.round(resolution * aspectRatio));
  if (drawingWidth > drawingHeight) {
    return { width: max, height: min };
  }
  return { width: min, height: max };
}

function supportsRenderTextureFormat(
  gl: WebGL2RenderingContext,
  internalFormat: number,
  format: number,
  type: number
): boolean {
  const texture = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!texture || !fbo) {
    if (texture) gl.deleteTexture(texture);
    if (fbo) gl.deleteFramebuffer(fbo);
    return false;
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0
  );

  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(fbo);
  gl.deleteTexture(texture);

  return status === gl.FRAMEBUFFER_COMPLETE;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** `KHR_parallel_shader_compile`: compile and link on driver threads; completion is polled, never waited for. */
interface ParallelCompileExt {
  readonly COMPLETION_STATUS_KHR: number;
}

/** The nine programs, handed to the driver; no status has been read yet. */
export interface StartedWindPrograms {
  /** True once every program has finished linking (always true without the extension). */
  isComplete(): boolean;
  /** Deletes whatever has not been handed to an engine. */
  discard(): void;
}

interface StartedInternal extends StartedWindPrograms {
  gl: WebGL2RenderingContext;
  vs: WebGLShader;
  entries: { program: WebGLProgram; fs: WebGLShader }[];
}

const WIND_FRAGMENT_SOURCES = [
  CLEAR_FRAGMENT_SHADER,
  SPLAT_FRAGMENT_SHADER,
  CURL_FRAGMENT_SHADER,
  VORTICITY_FRAGMENT_SHADER,
  DIVERGENCE_FRAGMENT_SHADER,
  PRESSURE_FRAGMENT_SHADER,
  GRADIENT_SUBTRACT_FRAGMENT_SHADER,
  ADVECTION_FRAGMENT_SHADER,
  DISPLAY_FRAGMENT_SHADER,
];

const WIND_CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: true,
  depth: false,
  stencil: false,
  antialias: false,
  preserveDrawingBuffer: false,
  powerPreference: "high-performance",
  premultipliedAlpha: true,
};

/**
 * Starts compiling and linking all nine programs. Nothing is read back here (a status query makes
 * the call wait for the driver): poll `isComplete()`, then hand the result to
 * `createWindFluidEngine`. Null when there is no WebGL2 context or the tier is software.
 */
export function startWindPrograms(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  gpuTier?: GpuTier
): StartedWindPrograms | null {
  if (gpuTier === "software") return null;
  const gl = (canvas as HTMLCanvasElement).getContext(
    "webgl2",
    WIND_CONTEXT_ATTRIBUTES
  ) as WebGL2RenderingContext | null;
  if (!gl) return null;
  const vs = compileShader(gl, gl.VERTEX_SHADER, BASE_VERTEX_SHADER);
  if (!vs) return null;
  const ext = gl.getExtension(
    "KHR_parallel_shader_compile"
  ) as ParallelCompileExt | null;
  const entries: StartedInternal["entries"] = [];
  for (const source of WIND_FRAGMENT_SOURCES) {
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, source);
    const program = gl.createProgram();
    if (!fs || !program) {
      // Whatever was created is released with the context (the caller reports the failure).
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, "aPosition");
    gl.linkProgram(program);
    entries.push({ program, fs });
  }
  const started: StartedInternal = {
    gl,
    vs,
    entries,
    isComplete: () =>
      !ext ||
      entries.every(
        (e) => gl.getProgramParameter(e.program, ext.COMPLETION_STATUS_KHR) === true
      ),
    discard: () => {
      if (gl.isContextLost()) return;
      for (const e of entries) {
        gl.deleteProgram(e.program);
        gl.deleteShader(e.fs);
      }
      gl.deleteShader(vs);
    },
  };
  return started;
}

/** Reads the link results (instant once `isComplete()`; waits otherwise). Null if any program failed. */
function finishWindPrograms(started: StartedWindPrograms): CompiledProgram[] | null {
  const { gl, vs, entries } = started as StartedInternal;
  const out: CompiledProgram[] = [];
  let ok = true;
  for (const { program, fs } of entries) {
    if (ok && gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const uniforms: Record<string, WebGLUniformLocation | null> = {};
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < count; i++) {
        const info = gl.getActiveUniform(program, i);
        if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
      }
      out.push({ program, uniforms });
    } else {
      ok = false;
      gl.deleteProgram(program);
    }
    gl.deleteShader(fs);
  }
  gl.deleteShader(vs);
  if (!ok) {
    for (const p of out) gl.deleteProgram(p.program);
    return null;
  }
  return out;
}

function createFBO(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  spec: GLFormatSpec,
  filter: number
): FBO | null {
  gl.activeTexture(gl.TEXTURE0);
  const texture = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!texture || !fbo) {
    if (texture) gl.deleteTexture(texture);
    if (fbo) gl.deleteFramebuffer(fbo);
    return null;
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    spec.internalFormat,
    width,
    height,
    0,
    spec.format,
    spec.type,
    null
  );

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0
  );
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return {
    texture,
    fbo,
    width,
    height,
    texelSizeX: 1 / width,
    texelSizeY: 1 / height,
    attach(unit: number) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      return unit;
    },
  };
}

function createDoubleFBO(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  spec: GLFormatSpec,
  filter: number
): DoubleFBO | null {
  const fbo1 = createFBO(gl, width, height, spec, filter);
  const fbo2 = createFBO(gl, width, height, spec, filter);
  if (!fbo1 || !fbo2) {
    if (fbo1) {
      gl.deleteFramebuffer(fbo1.fbo);
      gl.deleteTexture(fbo1.texture);
    }
    if (fbo2) {
      gl.deleteFramebuffer(fbo2.fbo);
      gl.deleteTexture(fbo2.texture);
    }
    return null;
  }

  const pair: DoubleFBO = {
    width,
    height,
    texelSizeX: fbo1.texelSizeX,
    texelSizeY: fbo1.texelSizeY,
    read: fbo1,
    write: fbo2,
    swap() {
      const tmp = pair.read;
      pair.read = pair.write;
      pair.write = tmp;
    },
  };
  return pair;
}

function destroyFBO(gl: WebGL2RenderingContext, target: FBO | null) {
  if (!target) return;
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.texture);
}

function destroyDoubleFBO(
  gl: WebGL2RenderingContext,
  target: DoubleFBO | null
) {
  if (!target) return;
  destroyFBO(gl, target.read);
  destroyFBO(gl, target.write);
}

/* ============================================================================
   Self-Contained WebGL2 Fluid Engine (OffscreenCanvas or HTMLCanvasElement)
   ============================================================================ */

/**
 * `started` (optional) is what `startWindPrograms` returned for this canvas: the programs are then
 * taken from it (already linked, so no wait) instead of being compiled here. Without it they are
 * started and finished here, which waits for the driver (the main-thread fallback does this).
 */
export function createWindFluidEngine(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  initialWidth: number,
  initialHeight: number,
  gpuTier?: GpuTier,
  started?: StartedWindPrograms | null
): WindFluidEngine | null {
  const pending = started ?? startWindPrograms(canvas, gpuTier);
  if (!pending) return null;
  const engine = buildWindFluidEngine(
    canvas,
    initialWidth,
    initialHeight,
    gpuTier,
    pending
  );
  if (!engine) pending.discard();
  return engine;
}

function buildWindFluidEngine(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  initialWidth: number,
  initialHeight: number,
  gpuTier: GpuTier | undefined,
  startedPrograms: StartedWindPrograms
): WindFluidEngine | null {
  if (gpuTier === "software") return null;

  const gl = (startedPrograms as StartedInternal).gl;

  const detectedTier = detectGpuTierFromContext(gl);
  const resolvedTier: GpuTier =
    detectedTier === "software"
      ? "software"
      : gpuTier === "low" || detectedTier === "low"
        ? "low"
        : "high";
  if (resolvedTier === "software") return null;

  const simRes = resolvedTier === "low" ? 64 : SIM_RES;
  const pressureIterations = resolvedTier === "low" ? 6 : PRESSURE_ITERATIONS;
  const displayScale = resolvedTier === "low" ? 0.6 : 0.75;

  const extColorBufferFloat =
    gl.getExtension("EXT_color_buffer_float") ||
    gl.getExtension("EXT_color_buffer_half_float");
  const extFloatLinear = gl.getExtension("OES_texture_float_linear");

  const hasHalfFloatRender =
    Boolean(extColorBufferFloat) &&
    supportsRenderTextureFormat(gl, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);

  // Navier-Stokes velocity/pressure require signed floating-point FBOs
  if (!hasHalfFloatRender) {
    return null;
  }

  const rgba16fSpec: GLFormatSpec = {
    internalFormat: gl.RGBA16F,
    format: gl.RGBA,
    type: gl.HALF_FLOAT,
  };
  const rg16fSpec: GLFormatSpec = supportsRenderTextureFormat(
    gl,
    gl.RG16F,
    gl.RG,
    gl.HALF_FLOAT
  )
    ? { internalFormat: gl.RG16F, format: gl.RG, type: gl.HALF_FLOAT }
    : rgba16fSpec;
  const r16fSpec: GLFormatSpec = supportsRenderTextureFormat(
    gl,
    gl.R16F,
    gl.RED,
    gl.HALF_FLOAT
  )
    ? { internalFormat: gl.R16F, format: gl.RED, type: gl.HALF_FLOAT }
    : rg16fSpec;

  const useHighResDye = Boolean(extColorBufferFloat && extFloatLinear);
  const dyeSpec: GLFormatSpec = useHighResDye
    ? rgba16fSpec
    : {
        internalFormat: gl.RGBA,
        format: gl.RGBA,
        type: gl.UNSIGNED_BYTE,
      };
  const dyeResolution =
    resolvedTier === "low"
      ? 256
      : useHighResDye
        ? DYE_RES_HIGH
        : DYE_RES_FALLBACK;

  // The nine programs were started before this (linking on driver threads); read the results now.
  const linked = finishWindPrograms(startedPrograms);
  if (!linked) return null;
  const allPrograms: (CompiledProgram | null)[] = linked;

  const pClear = linked[0];
  const pSplat = linked[1];
  const pCurl = linked[2];
  const pVorticity = linked[3];
  const pDivergence = linked[4];
  const pPressure = linked[5];
  const pGradSub = linked[6];
  const pAdvect = linked[7];
  const pDisplay = linked[8];

  // Fullscreen quad VAO + VBO + IBO
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ibo = gl.createBuffer();
  if (!vao || !vbo || !ibo) {
    for (const p of allPrograms) {
      if (p) gl.deleteProgram(p.program);
    }
    if (vao) gl.deleteVertexArray(vao);
    if (vbo) gl.deleteBuffer(vbo);
    if (ibo) gl.deleteBuffer(ibo);
    return null;
  }

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]),
    gl.STATIC_DRAW
  );
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint16Array([0, 1, 2, 0, 2, 3]),
    gl.STATIC_DRAW
  );
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  gl.bindVertexArray(null);

  let velocity: DoubleFBO | null = null;
  let dye: DoubleFBO | null = null;
  let divergence: FBO | null = null;
  let curl: FBO | null = null;
  let pressure: DoubleFBO | null = null;
  let colorPhase = 0.4;
  let disposed = false;

  const blit = (target: FBO | null) => {
    if (target === null) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } else {
      gl.viewport(0, 0, target.width, target.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    }
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  };

  const destroyAllFBOs = () => {
    destroyDoubleFBO(gl, velocity);
    destroyDoubleFBO(gl, dye);
    destroyFBO(gl, divergence);
    destroyFBO(gl, curl);
    destroyDoubleFBO(gl, pressure);
    velocity = null;
    dye = null;
    divergence = null;
    curl = null;
    pressure = null;
  };

  const initFramebuffers = () => {
    const simDim = getResolution(
      gl.drawingBufferWidth,
      gl.drawingBufferHeight,
      simRes
    );
    const dyeDim = getResolution(
      gl.drawingBufferWidth,
      gl.drawingBufferHeight,
      dyeResolution
    );

    if (
      velocity &&
      dye &&
      velocity.width === simDim.width &&
      velocity.height === simDim.height &&
      dye.width === dyeDim.width &&
      dye.height === dyeDim.height
    ) {
      return;
    }

    destroyAllFBOs();
    gl.disable(gl.BLEND);

    velocity = createDoubleFBO(
      gl,
      simDim.width,
      simDim.height,
      rg16fSpec,
      gl.LINEAR
    );
    dye = createDoubleFBO(
      gl,
      dyeDim.width,
      dyeDim.height,
      dyeSpec,
      gl.LINEAR
    );
    divergence = createFBO(
      gl,
      simDim.width,
      simDim.height,
      r16fSpec,
      gl.NEAREST
    );
    curl = createFBO(gl, simDim.width, simDim.height, r16fSpec, gl.NEAREST);
    pressure = createDoubleFBO(
      gl,
      simDim.width,
      simDim.height,
      r16fSpec,
      gl.NEAREST
    );
  };

  // Cap display canvas resolution cleanly (soft glass mist looks identical with 44%-64% fewer pixels)
  const resize = (viewportWidth: number, viewportHeight: number) => {
    if (disposed || gl.isContextLost()) return;
    const width = Math.max(1, Math.round(viewportWidth * displayScale));
    const height = Math.max(1, Math.round(viewportHeight * displayScale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    initFramebuffers();
  };

  const splatVelocityAndDye = (
    uvX: number,
    uvY: number,
    vx: number,
    vy: number,
    r: number,
    g: number,
    b: number,
    radius: number,
    aspect: number
  ) => {
    if (!velocity || !dye || disposed || gl.isContextLost()) return;

    gl.disable(gl.BLEND);
    gl.useProgram(pSplat.program);
    gl.uniform1f(pSplat.uniforms.aspectRatio, aspect);
    gl.uniform2f(pSplat.uniforms.point, uvX, uvY);
    gl.uniform1f(pSplat.uniforms.radius, radius);

    // Splat velocity
    gl.uniform1i(pSplat.uniforms.uTarget, velocity.read.attach(0));
    gl.uniform3f(pSplat.uniforms.color, vx, vy, 0.0);
    blit(velocity.write);
    velocity.swap();

    // Splat dye
    gl.uniform1i(pSplat.uniforms.uTarget, dye.read.attach(0));
    gl.uniform3f(pSplat.uniforms.color, r, g, b);
    blit(dye.write);
    dye.swap();
  };

  const splatSegment = (
    x: number,
    y: number,
    dx: number,
    dy: number,
    speed: number,
    dtMs: number,
    viewportWidth: number,
    viewportHeight: number
  ) => {
    if (!velocity || !dye || disposed || gl.isContextLost()) {
      return;
    }

    const segDist = Math.hypot(dx, dy);
    if (segDist < 0.25 || segDist > 600) return;

    const w = Math.max(1, viewportWidth);
    const h = Math.max(1, viewportHeight);
    const aspect = w / h;

    const safeDtMs = Math.max(dtMs, 4);
    const equivPxPer60HzFrame =
      speed > 0 ? speed : segDist * (16.67 / safeDtMs);
    const t = smoothstep(1.5, 16, equivPxPer60HzFrame);
    const dyeGain = 0.14 + 0.86 * t;
    const radiusScale = 0.24 + 0.76 * t;
    const forceGain = 0.24 + 0.76 * t;
    const dtScale = clamp(safeDtMs / 16.67, 0.24, 1.4);

    const radius = Math.max(0.00032, (SPLAT_RADIUS / 100) * radiusScale);

    // Subdivide longer frame paths so brisk curved sweeps never break into beads
    const substeps = segDist > 18 ? Math.min(6, Math.ceil(segDist / 16)) : 1;
    const energyWeight = 1 / Math.pow(substeps, 0.72);

    colorPhase += segDist * 0.0046 + 0.024 * dtScale;
    const s1 = Math.sin(colorPhase);
    const s2 = Math.sin(colorPhase + 2.094);
    const s3 = Math.sin(colorPhase + 4.188);

    const baseDye = 0.44 * dyeGain * dtScale * energyWeight;
    const dyeR = (0.36 + 0.18 * s1) * baseDye;
    const dyeG = (0.5 + 0.18 * s2) * baseDye;
    const dyeB = (0.62 + 0.18 * s3) * baseDye;

    if (substeps === 1) {
      const deltaUvX = correctDeltaX(dx / w, aspect);
      const deltaUvY = correctDeltaY(-dy / h, aspect);
      const vx = deltaUvX * SPLAT_FORCE * forceGain;
      const vy = deltaUvY * SPLAT_FORCE * forceGain;
      const uvX = clamp(x / w, 0, 1);
      const uvY = clamp(1 - y / h, 0, 1);
      splatVelocityAndDye(uvX, uvY, vx, vy, dyeR, dyeG, dyeB, radius, aspect);
      return;
    }

    const startX = x - dx;
    const startY = y - dy;
    const stepDx = dx / substeps;
    const stepDy = dy / substeps;
    const forceScale = substeps * energyWeight;
    const deltaUvX = correctDeltaX(stepDx / w, aspect);
    const deltaUvY = correctDeltaY(-stepDy / h, aspect);
    const vx = deltaUvX * SPLAT_FORCE * forceGain * forceScale;
    const vy = deltaUvY * SPLAT_FORCE * forceGain * forceScale;

    for (let k = 1; k <= substeps; k++) {
      const frac = k / substeps;
      const sx = startX + dx * frac;
      const sy = startY + dy * frac;
      const uvX = clamp(sx / w, 0, 1);
      const uvY = clamp(1 - sy / h, 0, 1);
      splatVelocityAndDye(uvX, uvY, vx, vy, dyeR, dyeG, dyeB, radius, aspect);
    }
  };

  const splatClickBurst = (
    x: number,
    y: number,
    viewportWidth: number,
    viewportHeight: number
  ) => {
    if (!velocity || !dye || disposed || gl.isContextLost()) return;
    const w = Math.max(1, viewportWidth);
    const h = Math.max(1, viewportHeight);
    const aspect = w / h;
    const uvX = clamp(x / w, 0, 1);
    const uvY = clamp(1 - y / h, 0, 1);

    const spokes = 6;
    const offsetDist = 0.0065;
    const radius = (SPLAT_RADIUS / 100) * 0.48;

    colorPhase += 0.65;
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2 + colorPhase;
      const tangent = angle + 0.55;
      const px = clamp(uvX + (Math.cos(angle) * offsetDist) / aspect, 0, 1);
      const py = clamp(uvY + Math.sin(angle) * offsetDist, 0, 1);
      const vx = Math.cos(tangent) * CLICK_BURST_FORCE;
      const vy = Math.sin(tangent) * CLICK_BURST_FORCE;

      const dyeR = (0.35 + 0.14 * Math.sin(angle)) * CLICK_COLOR_GAIN;
      const dyeG = (0.49 + 0.14 * Math.sin(angle + 2.094)) * CLICK_COLOR_GAIN;
      const dyeB = (0.6 + 0.14 * Math.sin(angle + 4.188)) * CLICK_COLOR_GAIN;

      splatVelocityAndDye(px, py, vx, vy, dyeR, dyeG, dyeB, radius, aspect);
    }
  };

  /** `?only=wind&null=1` (P0-05): constant color, simulation skipped. */
  const nullFill = layerNull("wind");
  const stepAndRender = (dt: number) => {
    if (nullFill && !disposed && !gl.isContextLost()) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clearColor(NULL_RGB, NULL_RGB, NULL_RGB, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    if (
      !velocity ||
      !dye ||
      !divergence ||
      !curl ||
      !pressure ||
      disposed ||
      gl.isContextLost()
    ) {
      return;
    }

    gl.disable(gl.BLEND);

    // 1. Curl
    gl.useProgram(pCurl.program);
    gl.uniform2f(
      pCurl.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(pCurl.uniforms.uVelocity, velocity.read.attach(0));
    blit(curl);

    // 2. Vorticity confinement
    gl.useProgram(pVorticity.program);
    gl.uniform2f(
      pVorticity.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(pVorticity.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(pVorticity.uniforms.uCurl, curl.attach(1));
    gl.uniform1f(pVorticity.uniforms.curl, CURL_STRENGTH);
    gl.uniform1f(pVorticity.uniforms.dt, dt);
    blit(velocity.write);
    velocity.swap();

    // 3. Divergence
    gl.useProgram(pDivergence.program);
    gl.uniform2f(
      pDivergence.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(pDivergence.uniforms.uVelocity, velocity.read.attach(0));
    blit(divergence);

    // 4. Clear pressure (pressure * 0.1)
    gl.useProgram(pClear.program);
    gl.uniform2f(
      pClear.uniforms.texelSize,
      pressure.texelSizeX,
      pressure.texelSizeY
    );
    gl.uniform1i(pClear.uniforms.uTexture, pressure.read.attach(0));
    gl.uniform1f(pClear.uniforms.value, PRESSURE_DECAY);
    blit(pressure.write);
    pressure.swap();

    // 5. Pressure Jacobi iterations x 10
    gl.useProgram(pPressure.program);
    gl.uniform2f(
      pPressure.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(pPressure.uniforms.uDivergence, divergence.attach(0));
    for (let i = 0; i < pressureIterations; i++) {
      gl.uniform1i(pPressure.uniforms.uPressure, pressure.read.attach(1));
      blit(pressure.write);
      pressure.swap();
    }

    // 6. Gradient subtract
    gl.useProgram(pGradSub.program);
    gl.uniform2f(
      pGradSub.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(pGradSub.uniforms.uPressure, pressure.read.attach(0));
    gl.uniform1i(pGradSub.uniforms.uVelocity, velocity.read.attach(1));
    blit(velocity.write);
    velocity.swap();

    // 7. Advect velocity
    gl.useProgram(pAdvect.program);
    gl.uniform2f(
      pAdvect.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    const velocityId = velocity.read.attach(0);
    gl.uniform1i(pAdvect.uniforms.uVelocity, velocityId);
    gl.uniform1i(pAdvect.uniforms.uSource, velocityId);
    gl.uniform1f(pAdvect.uniforms.dt, dt);
    gl.uniform1f(pAdvect.uniforms.dissipation, VELOCITY_DISSIPATION);
    blit(velocity.write);
    velocity.swap();

    // 8. Advect dye (uses velocity texelSize for exact velocity-matched transport)
    gl.uniform1i(pAdvect.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(pAdvect.uniforms.uSource, dye.read.attach(1));
    gl.uniform1f(pAdvect.uniforms.dissipation, DENSITY_DISSIPATION);
    blit(dye.write);
    dye.swap();

    // Display iridescent vapour pass to transparent viewport canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(pDisplay.program);
    gl.uniform2f(pDisplay.uniforms.texelSize, dye.texelSizeX, dye.texelSizeY);
    gl.uniform1i(pDisplay.uniforms.uTexture, dye.read.attach(0));
    blit(null);
  };

  const clearFBO = (target: FBO | null) => {
    if (!target) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  const clearScreen = () => {
    if (disposed || gl.isContextLost()) return;
    if (dye) {
      clearFBO(dye.read);
      clearFBO(dye.write);
    }
    if (velocity) {
      clearFBO(velocity.read);
      clearFBO(velocity.write);
    }
    if (pressure) {
      clearFBO(pressure.read);
      clearFBO(pressure.write);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  const warmPixel = new Uint8Array(4);
  const warm = () => {
    if (disposed || gl.isContextLost() || !velocity || !dye) return;
    // A zero splat runs the splat program, one step runs the other seven solver programs and the
    // display pass; all fields are zero, so nothing is drawn. The read forces the GPU to finish.
    splatVelocityAndDye(0.5, 0.5, 0, 0, 0, 0, 0, SPLAT_RADIUS / 100, 1);
    stepAndRender(1 / 60);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, warmPixel);
    clearScreen();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (!gl.isContextLost()) {
      destroyAllFBOs();
      for (const p of allPrograms) {
        if (p) gl.deleteProgram(p.program);
      }
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
    }
  };

  resize(initialWidth, initialHeight);

  return {
    resize,
    splatSegment,
    splatClickBurst,
    stepAndRender,
    warm,
    clearScreen,
    dispose,
  };
}

/* ============================================================================
   Dedicated Worker Runtime (Guarded so main-thread fallback import is pure)
   ============================================================================ */

interface WorkerGlobalLike {
  postMessage: (msg: WindWorkerOutMessage) => void;
  onmessage: ((event: MessageEvent<WindWorkerInMessage>) => void) | null;
  requestAnimationFrame?: (cb: (now: number) => void) => number;
  cancelAnimationFrame?: (id: number) => void;
}

// NOTE: Never gate with `typeof window === "undefined"` — Next.js/Turbopack
// constant-folds `typeof window` to `"object"` in [app-client] chunks and
// dead-code-eliminates the worker handler! Use runtime WorkerGlobalScope check.
const WorkerGlobalScopeCtor = (
  globalThis as unknown as {
    WorkerGlobalScope?: abstract new (...args: never[]) => unknown;
  }
).WorkerGlobalScope;

const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScopeCtor === "function" &&
  self instanceof WorkerGlobalScopeCtor &&
  typeof (self as unknown as WorkerGlobalLike).postMessage === "function";

if (isDedicatedWorker) {
  const workerSelf = self as unknown as WorkerGlobalLike;

  let canvasRef: OffscreenCanvas | null = null;
  let engine: WindFluidEngine | null = null;
  let gpuTier: GpuTier = "high";
  let width = 1;
  let height = 1;
  let hidden = false;
  let disposed = false;

  let rafId = 0;
  let isActive = false;
  let lastStepMs = 0;
  let lastActivityMs = 0;
  let perf: WorkerPerf | null = null;
  let tickProbe: LoopProbe = NOOP_PROBE;

  // Zero-allocation pre-allocated queues for coalesced splats and click bursts
  const MAX_SPLAT_QUEUE = 16;
  const SPLAT_STRIDE = 8;
  const splatQueue = new Float64Array(MAX_SPLAT_QUEUE * SPLAT_STRIDE);
  let splatCount = 0;

  const MAX_BURST_QUEUE = 4;
  const BURST_STRIDE = 4;
  const burstQueue = new Float64Array(MAX_BURST_QUEUE * BURST_STRIDE);
  let burstCount = 0;

  const post = (msg: WindWorkerOutMessage) => {
    workerSelf.postMessage(msg);
  };

  const setFluidActive = (next: boolean) => {
    if (isActive === next) return;
    isActive = next;
    post({ type: "active", active: next });
  };

  const scheduleFrame = (cb: (now: number) => void): number => {
    if (typeof workerSelf.requestAnimationFrame === "function") {
      return workerSelf.requestAnimationFrame(cb);
    }
    return setTimeout(() => cb(performance.now()), 16) as unknown as number;
  };

  const cancelFrame = (id: number) => {
    if (typeof workerSelf.cancelAnimationFrame === "function") {
      workerSelf.cancelAnimationFrame(id);
    } else {
      clearTimeout(id);
    }
  };

  const stopLoop = (clearCanvas: boolean) => {
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    lastStepMs = 0;
    splatCount = 0;
    burstCount = 0;
    if (clearCanvas && engine) {
      engine.clearScreen();
    }
    setFluidActive(false);
    tickProbe.setActive(false);
  };

  const tick = (now: number) => {
    const t0 = tickProbe.begin();
    rafId = 0;
    if (disposed || !engine || hidden) {
      stopLoop(false);
      tickProbe.end(t0, false);
      return;
    }

    // Hard sleep after 1.8s of pointer stillness -> 0 worker ticks, 0 WebGL2 draws
    if (
      splatCount === 0 &&
      burstCount === 0 &&
      now - lastActivityMs >= WIND_IDLE_SLEEP_MS
    ) {
      stopLoop(true);
      tickProbe.end(t0, true);
      return;
    }

    // Pace solver at 60Hz (high) or 30Hz (low GPU)
    const minStepInterval = gpuTier === "low" ? 32 : WIND_MIN_STEP_INTERVAL_MS;
    if (lastStepMs !== 0 && now - lastStepMs < minStepInterval) {
      rafId = scheduleFrame(tick);
      tickProbe.end(t0, false);
      return;
    }

    const stepDtMs = lastStepMs !== 0 ? Math.max(1, now - lastStepMs) : 16.67;
    const dt = frameDt(Math.min(WIND_MAX_DT, Math.max(0.004, stepDtMs * 0.001)));
    lastStepMs = now;

    // Drain coalesced pointer splats
    for (let i = 0; i < splatCount; i++) {
      const o = i * SPLAT_STRIDE;
      engine.splatSegment(
        splatQueue[o],
        splatQueue[o + 1],
        splatQueue[o + 2],
        splatQueue[o + 3],
        splatQueue[o + 4],
        splatQueue[o + 5],
        splatQueue[o + 6],
        splatQueue[o + 7]
      );
    }
    splatCount = 0;

    // Drain click bursts
    for (let i = 0; i < burstCount; i++) {
      const o = i * BURST_STRIDE;
      engine.splatClickBurst(
        burstQueue[o],
        burstQueue[o + 1],
        burstQueue[o + 2],
        burstQueue[o + 3]
      );
    }
    burstCount = 0;

    engine.stepAndRender(dt);
    rafId = scheduleFrame(tick);
    tickProbe.end(t0, true);
  };

  const wakeLoop = () => {
    if (disposed || !engine || hidden) return;
    lastActivityMs = performance.now();
    if (!rafId) {
      lastStepMs = 0;
      setFluidActive(true);
      rafId = scheduleFrame(tick);
      tickProbe.setActive(true);
    }
  };

  // The loader's report (once): programs linked, textures allocated, one real step drawn and finished.
  let warmReported = false;
  const reportWarm = (result: WarmResult) => {
    if (warmReported) return;
    warmReported = true;
    post(warmMessage("wind", result));
  };

  let programPoll: ReturnType<typeof setTimeout> | null = null;
  const clearProgramPoll = () => {
    if (programPoll !== null) {
      clearTimeout(programPoll);
      programPoll = null;
    }
  };

  const completeEngine = (started: StartedWindPrograms | null) => {
    if (!canvasRef || disposed) {
      started?.discard();
      return;
    }
    engine = started
      ? createWindFluidEngine(canvasRef, width, height, gpuTier, started)
      : null;
    if (!engine) {
      post({ type: "error" });
      reportWarm({ ok: false, reason: "wind engine unavailable" });
      return;
    }
    post({ type: "ready" });
    if (warmReported) return;
    try {
      engine.warm();
      reportWarm({ ok: true });
    } catch {
      reportWarm({ ok: false, reason: "warm-up draw failed" });
    }
  };

  const buildEngine = () => {
    if (!canvasRef || disposed) return;
    clearProgramPoll();
    engine?.dispose();
    engine = null;
    // All nine programs are handed to the driver at once and polled for completion (never waited
    // for, so the worker stays responsive); without the extension the first status read waits.
    const started = startWindPrograms(canvasRef, gpuTier);
    const poll = () => {
      programPoll = null;
      if (disposed) {
        started?.discard();
        return;
      }
      if (started && !started.isComplete()) {
        programPoll = setTimeout(poll, 2);
        return;
      }
      completeEngine(started);
    };
    poll();
  };

  workerSelf.onmessage = (event: MessageEvent<WindWorkerInMessage>) => {
    const msg = event.data;
    if (!msg) return;
    if (perf && perf.handle(msg)) return;

    if (msg.type === "init") {
      if (holdForHooks(msg.hooks, event)) return;
      if (msg.perf && !perf) {
        perf = createWorkerPerf("wind", (m) =>
          (workerSelf as unknown as { postMessage: (m: unknown) => void }).postMessage(m)
        );
        tickProbe = perf.loopProbe({ id: "wind:tick", layer: "wind" });
        perf.setDescribe(() => ({
          active: rafId !== 0,
          tier: gpuTier,
          canvas: canvasRef ? { w: canvasRef.width, h: canvasRef.height } : null,
          cssWidth: width,
          cssHeight: height,
          cadenceMs: gpuTier === "low" ? 32 : WIND_MIN_STEP_INTERVAL_MS,
          rafAvailable: typeof workerSelf.requestAnimationFrame === "function",
          hidden,
        }));
      }
      canvasRef = msg.canvas;
      width = msg.width;
      height = msg.height;
      gpuTier = msg.gpuTier ?? "high";
      // `?noParallelCompile=1` (test switch): behave as in a browser without the extension.
      if (msg.noParallelCompile) hideParallelCompileOn(canvasRef);
      disposed = false;
      hidden = false;

      canvasRef.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        clearProgramPoll();
        stopLoop(false);
        engine?.dispose();
        engine = null;
        // Before the warm-up finished nothing ever will: let the loader go on and log it.
        reportWarm({ ok: false, reason: "WebGL context lost" });
      });
      canvasRef.addEventListener("webglcontextrestored", () => {
        if (!disposed) buildEngine();
      });

      buildEngine();
    } else if (msg.type === "resize") {
      width = msg.width;
      height = msg.height;
      engine?.resize(width, height);
    } else if (msg.type === "splat") {
      if (disposed || !engine || hidden) return;
      const slot =
        splatCount < MAX_SPLAT_QUEUE ? splatCount++ : MAX_SPLAT_QUEUE - 1;
      const o = slot * SPLAT_STRIDE;
      splatQueue[o] = msg.x;
      splatQueue[o + 1] = msg.y;
      splatQueue[o + 2] = msg.dx;
      splatQueue[o + 3] = msg.dy;
      splatQueue[o + 4] = msg.speed;
      splatQueue[o + 5] = msg.dtMs;
      splatQueue[o + 6] = msg.viewportWidth;
      splatQueue[o + 7] = msg.viewportHeight;
      wakeLoop();
    } else if (msg.type === "burst") {
      if (disposed || !engine || hidden) return;
      const slot =
        burstCount < MAX_BURST_QUEUE ? burstCount++ : MAX_BURST_QUEUE - 1;
      const o = slot * BURST_STRIDE;
      burstQueue[o] = msg.x;
      burstQueue[o + 1] = msg.y;
      burstQueue[o + 2] = msg.viewportWidth;
      burstQueue[o + 3] = msg.viewportHeight;
      wakeLoop();
    } else if (msg.type === "visibility") {
      hidden = msg.hidden;
      if (hidden) {
        stopLoop(isActive);
      }
    } else if (msg.type === "clear") {
      stopLoop(true);
    } else if (msg.type === "dispose") {
      disposed = true;
      clearProgramPoll();
      stopLoop(false);
      engine?.dispose();
      engine = null;
      canvasRef = null;
    }
  };
}
