"use client";

import { useEffect, useRef } from "react";

/* ============================================================================
   C01 NineOneLabs WebGL2 Navier-Stokes Wind Fluid Simulation
   + C04 Sumi-e Architectural Hairline Crosshair (+) & Corner Brackets Pointer
   ============================================================================ */

const SIM_RES = 128;
const DYE_RES_HIGH = 1024;
const DYE_RES_FALLBACK = 256;

// Eulerian 2D Navier-Stokes solver parameters (tuned for curling eddies + light/dark legibility)
const CURL_STRENGTH = 4.2;
const VELOCITY_DISSIPATION = 1.45;
const DENSITY_DISSIPATION = 2.75;
const PRESSURE_DECAY = 0.1;
const PRESSURE_ITERATIONS = 20;
const SPLAT_RADIUS = 0.16;
const SPLAT_FORCE = 6000;
const MAX_DT = 0.016666;
const IDLE_SLEEP_MS = 2000;
const CLICK_COLOR_GAIN = 0.4;
const MAX_FRAME_POINTS = 64;

// C04 Architectural Pointer Constants
const INTERACTIVE_SELECTOR =
  'a[href], button, [role="button"], [data-cursor]';
const NON_BURST_SELECTOR =
  'a[href], button, [role="button"], [data-cursor], input, textarea, select, label';
const COMPACT_MAX_WIDTH = 220;
const COMPACT_MAX_HEIGHT = 80;
const COMPACT_PAD = 6;
const LARGE_RETICLE_SIZE = 44;

const EASE_MORPH = "cubic-bezier(0.22, 1, 0.36, 1)";
const TRANSITION_SNAP = `transform 220ms ${EASE_MORPH}, width 220ms ${EASE_MORPH}, height 220ms ${EASE_MORPH}, opacity 220ms ${EASE_MORPH}`;
const TRANSITION_FOLLOW = `width 220ms ${EASE_MORPH}, height 220ms ${EASE_MORPH}, opacity 220ms ${EASE_MORPH}`;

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

  // Resolution-invariant relief slope so 1024 and 256 fallback look identical
  float normScale = 0.001 / max(texelSize.y, 0.0001);
  float dx = (hR - hL) * normScale;
  float dy = (hT - hB) * normScale;

  // Airy glass-mist wind-fold normal (whisper-delicate silk vapour, zero heavy gel)
  vec3 n = normalize(vec3(dx * 2.2, dy * 2.2, 0.32));

  // nineonelabs.co.kr normal-gradient chromatic refraction along curling edges
  vec2 ca = n.xy * texelSize * 13.0;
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
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertexShader: WebGLShader,
  fragmentSource: string
): CompiledProgram | null {
  const fragShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!fragShader) return null;

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(fragShader);
    return null;
  }

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragShader);
  gl.bindAttribLocation(program, 0, "aPosition");
  gl.linkProgram(program);
  gl.deleteShader(fragShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) {
      uniforms[info.name] = gl.getUniformLocation(program, info.name);
    }
  }

  return { program, uniforms };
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

function destroyDoubleFBO(gl: WebGL2RenderingContext, target: DoubleFBO | null) {
  if (!target) return;
  destroyFBO(gl, target.read);
  destroyFBO(gl, target.write);
}

/* ============================================================================
   Self-Contained WebGL2 Fluid Engine
   ============================================================================ */

interface FluidEngine {
  resize: () => void;
  splatFramePath: (
    startX: number,
    startY: number,
    points: Float32Array,
    pointCount: number,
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
  clearScreen: () => void;
  dispose: () => void;
}

function createFluidEngine(canvas: HTMLCanvasElement): FluidEngine | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
    premultipliedAlpha: true,
  });

  if (!gl) return null;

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
  const dyeResolution = useHighResDye ? DYE_RES_HIGH : DYE_RES_FALLBACK;

  // Compile all shader programs
  const baseVS = compileShader(gl, gl.VERTEX_SHADER, BASE_VERTEX_SHADER);
  if (!baseVS) return null;

  const clearProgram = createProgram(gl, baseVS, CLEAR_FRAGMENT_SHADER);
  const splatProgram = createProgram(gl, baseVS, SPLAT_FRAGMENT_SHADER);
  const curlProgram = createProgram(gl, baseVS, CURL_FRAGMENT_SHADER);
  const vorticityProgram = createProgram(gl, baseVS, VORTICITY_FRAGMENT_SHADER);
  const divergenceProgram = createProgram(
    gl,
    baseVS,
    DIVERGENCE_FRAGMENT_SHADER
  );
  const pressureProgram = createProgram(gl, baseVS, PRESSURE_FRAGMENT_SHADER);
  const gradientSubtractProgram = createProgram(
    gl,
    baseVS,
    GRADIENT_SUBTRACT_FRAGMENT_SHADER
  );
  const advectionProgram = createProgram(gl, baseVS, ADVECTION_FRAGMENT_SHADER);
  const displayProgram = createProgram(gl, baseVS, DISPLAY_FRAGMENT_SHADER);

  gl.deleteShader(baseVS);

  const allPrograms = [
    clearProgram,
    splatProgram,
    curlProgram,
    vorticityProgram,
    divergenceProgram,
    pressureProgram,
    gradientSubtractProgram,
    advectionProgram,
    displayProgram,
  ];

  if (allPrograms.some((p) => p === null)) {
    for (const p of allPrograms) {
      if (p) gl.deleteProgram(p.program);
    }
    return null;
  }

  const pClear = clearProgram as CompiledProgram;
  const pSplat = splatProgram as CompiledProgram;
  const pCurl = curlProgram as CompiledProgram;
  const pVorticity = vorticityProgram as CompiledProgram;
  const pDivergence = divergenceProgram as CompiledProgram;
  const pPressure = pressureProgram as CompiledProgram;
  const pGradSub = gradientSubtractProgram as CompiledProgram;
  const pAdvect = advectionProgram as CompiledProgram;
  const pDisplay = displayProgram as CompiledProgram;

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
      SIM_RES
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

  const resize = () => {
    if (disposed || gl.isContextLost()) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(window.innerWidth * dpr));
    const height = Math.max(1, Math.floor(window.innerHeight * dpr));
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

  const splatFramePath = (
    startX: number,
    startY: number,
    points: Float32Array,
    pointCount: number,
    dtMs: number,
    viewportWidth: number,
    viewportHeight: number
  ) => {
    if (!velocity || !dye || disposed || gl.isContextLost() || pointCount <= 0) {
      return;
    }
    const w = Math.max(1, viewportWidth);
    const h = Math.max(1, viewportHeight);
    const aspect = w / h;

    let frameDistPx = 0;
    let prevX = startX;
    let prevY = startY;
    for (let i = 0; i < pointCount; i++) {
      const px = points[i * 2];
      const py = points[i * 2 + 1];
      frameDistPx += Math.hypot(px - prevX, py - prevY);
      prevX = px;
      prevY = py;
    }

    if (frameDistPx < 0.25 || frameDistPx > 600) return;

    // Normalize cursor speed to an equivalent 16.67ms (60Hz) frame so
    // 60Hz, 120Hz, 240Hz, and 1000Hz mice inject identical wind energy.
    const safeDtMs = Math.max(dtMs, 4);
    const equivPxPer60HzFrame = frameDistPx * (16.67 / safeDtMs);
    const t = smoothstep(1.5, 16, equivPxPer60HzFrame);
    const dyeGain = 0.14 + 0.86 * t;
    const radiusScale = 0.24 + 0.76 * t;
    const forceGain = 0.24 + 0.76 * t;
    const dtScale = clamp(safeDtMs / 16.67, 0.24, 1.4);

    const radius = Math.max(0.00032, (SPLAT_RADIUS / 100) * radiusScale);

    // Subdivide longer frame paths so brisk curved sweeps never break into beads
    const substeps =
      frameDistPx > 18 ? Math.min(6, Math.ceil(frameDistPx / 16)) : 1;
    const energyWeight = 1 / Math.pow(substeps, 0.72);

    colorPhase += frameDistPx * 0.0046 + 0.024 * dtScale;
    const s1 = Math.sin(colorPhase);
    const s2 = Math.sin(colorPhase + 2.094);
    const s3 = Math.sin(colorPhase + 4.188);

    const baseDye = 0.44 * dyeGain * dtScale * energyWeight;
    const dyeR = (0.36 + 0.18 * s1) * baseDye;
    const dyeG = (0.5 + 0.18 * s2) * baseDye;
    const dyeB = (0.62 + 0.18 * s3) * baseDye;

    if (substeps === 1) {
      const endX = points[(pointCount - 1) * 2];
      const endY = points[(pointCount - 1) * 2 + 1];
      const deltaUvX = correctDeltaX((endX - startX) / w, aspect);
      const deltaUvY = correctDeltaY(-(endY - startY) / h, aspect);
      const vx = deltaUvX * SPLAT_FORCE * forceGain;
      const vy = deltaUvY * SPLAT_FORCE * forceGain;
      const uvX = clamp(endX / w, 0, 1);
      const uvY = clamp(1 - endY / h, 0, 1);
      splatVelocityAndDye(uvX, uvY, vx, vy, dyeR, dyeG, dyeB, radius, aspect);
      return;
    }

    let segIndex = 0;
    let segAx = startX;
    let segAy = startY;
    let segBx = points[0];
    let segBy = points[1];
    let segLen = Math.hypot(segBx - segAx, segBy - segAy);
    let walked = 0;
    let lastSubX = startX;
    let lastSubY = startY;
    const forceScale = substeps * energyWeight;

    for (let k = 1; k <= substeps; k++) {
      const targetDist = (k / substeps) * frameDistPx;
      while (segIndex < pointCount - 1 && walked + segLen < targetDist) {
        walked += segLen;
        segIndex++;
        segAx = segBx;
        segAy = segBy;
        segBx = points[segIndex * 2];
        segBy = points[segIndex * 2 + 1];
        segLen = Math.hypot(segBx - segAx, segBy - segAy);
      }
      const remain = targetDist - walked;
      const frac = segLen > 0.0001 ? clamp(remain / segLen, 0, 1) : 1;
      const sx = segAx + (segBx - segAx) * frac;
      const sy = segAy + (segBy - segAy) * frac;

      const subDx = sx - lastSubX;
      const subDy = sy - lastSubY;
      lastSubX = sx;
      lastSubY = sy;

      const deltaUvX = correctDeltaX(subDx / w, aspect);
      const deltaUvY = correctDeltaY(-subDy / h, aspect);
      const vx = deltaUvX * SPLAT_FORCE * forceGain * forceScale;
      const vy = deltaUvY * SPLAT_FORCE * forceGain * forceScale;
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
    const burstForce = 240;
    const offsetDist = 0.0065;
    const radius = (SPLAT_RADIUS / 100) * 0.48;

    colorPhase += 0.65;
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2 + colorPhase;
      const tangent = angle + 0.55;
      const px = clamp(uvX + (Math.cos(angle) * offsetDist) / aspect, 0, 1);
      const py = clamp(uvY + Math.sin(angle) * offsetDist, 0, 1);
      const vx = Math.cos(tangent) * burstForce;
      const vy = Math.sin(tangent) * burstForce;

      const dyeR = (0.35 + 0.14 * Math.sin(angle)) * CLICK_COLOR_GAIN;
      const dyeG = (0.49 + 0.14 * Math.sin(angle + 2.094)) * CLICK_COLOR_GAIN;
      const dyeB = (0.60 + 0.14 * Math.sin(angle + 4.188)) * CLICK_COLOR_GAIN;

      splatVelocityAndDye(px, py, vx, vy, dyeR, dyeG, dyeB, radius, aspect);
    }
  };

  const stepAndRender = (dt: number) => {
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

    // 5. Pressure Jacobi iterations x 20
    gl.useProgram(pPressure.program);
    gl.uniform2f(
      pPressure.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(pPressure.uniforms.uDivergence, divergence.attach(0));
    for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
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

  resize();

  return {
    resize,
    splatFramePath,
    splatClickBurst,
    stepAndRender,
    clearScreen,
    dispose,
  };
}

/* ============================================================================
   Dual-Stroke SVG Corner Bracket Component (Razor-Sharp on White & Dark)
   ============================================================================ */

function CornerBracket({
  position,
  accentDot = false,
}: {
  position: "tl" | "tr" | "bl" | "br";
  accentDot?: boolean;
}) {
  const posClass =
    position === "tl"
      ? "left-0 top-0"
      : position === "tr"
        ? "right-0 top-0"
        : position === "bl"
          ? "bottom-0 left-0"
          : "bottom-0 right-0";

  const path =
    position === "tl"
      ? "M 1.5 9.5 V 1.5 H 9.5"
      : position === "tr"
        ? "M 0.5 1.5 H 8.5 V 9.5"
        : position === "bl"
          ? "M 1.5 0.5 V 8.5 H 9.5"
          : "M 0.5 8.5 H 8.5 V 0.5";

  return (
    <span className={`pointer-events-none absolute h-[10px] w-[10px] ${posClass}`}>
      <svg
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
        className="block overflow-visible"
        aria-hidden="true"
      >
        <path
          d={path}
          stroke="rgba(248, 246, 240, 0.92)"
          strokeWidth="3.1"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        <path
          d={path}
          stroke="#0D0F14"
          strokeWidth="1.35"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      </svg>
      {accentDot ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-[3px] -top-[3px] block h-[4.5px] w-[4.5px] rounded-full bg-[#E04E39]"
          style={{
            boxShadow:
              "0 0 0 1px rgba(248, 246, 240, 0.82), 0 0 6px rgba(224, 78, 57, 0.5)",
          }}
        />
      ) : null}
    </span>
  );
}

/* ============================================================================
   Main Component
   ============================================================================ */

export default function CustomWindCursor() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const crosshairPosRef = useRef<HTMLDivElement | null>(null);
  const crosshairPressRef = useRef<HTMLDivElement | null>(null);
  const crosshairArmsRef = useRef<SVGSVGElement | null>(null);
  const centerDotRef = useRef<HTMLSpanElement | null>(null);
  const bracketsPosRef = useRef<HTMLDivElement | null>(null);
  const bracketsPressRef = useRef<HTMLDivElement | null>(null);
  const bracketsScaleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const crosshairPos = crosshairPosRef.current;
    const crosshairPress = crosshairPressRef.current;
    const crosshairArms = crosshairArmsRef.current;
    const centerDot = centerDotRef.current;
    const bracketsPos = bracketsPosRef.current;
    const bracketsPress = bracketsPressRef.current;
    const bracketsScale = bracketsScaleRef.current;

    if (
      !canvas ||
      !crosshairPos ||
      !crosshairPress ||
      !crosshairArms ||
      !centerDot ||
      !bracketsPos ||
      !bracketsPress ||
      !bracketsScale
    ) {
      return;
    }

    const finePointerQuery = window.matchMedia("(any-pointer: fine)");
    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    if (!finePointerQuery.matches || reducedMotionQuery.matches) {
      canvas.style.display = "none";
      crosshairPos.style.display = "none";
      bracketsPos.style.display = "none";
      return;
    }

    let engine: FluidEngine | null = createFluidEngine(canvas);
    if (!engine) {
      canvas.style.display = "none";
    } else {
      canvas.style.display = "block";
      canvas.dataset.fluidActive = "false";
    }

    let rafId = 0;
    let lastFrameMs = 0;
    let lastSplatMs = 0;
    let lastActivityMs = 0;

    // Lightweight reusable per-frame pointer queue (zero allocation per pointermove)
    const framePoints = new Float32Array(MAX_FRAME_POINTS * 2);
    let framePointCount = 0;
    let frameStartX = 0;
    let frameStartY = 0;
    let hasFrameStart = false;

    let pointerActive = false;
    let pointerVisible = false;
    let hasPrevPos = false;
    let pointerX = -100;
    let pointerY = -100;

    type HoverMode = "rest" | "compact" | "large";
    let hoverMode: HoverMode = "rest";
    let hoveredCompactEl: Element | null = null;
    let isPressed = false;
    let scrollSyncRaf = 0;

    const setPressedVisual = (pressed: boolean) => {
      if (isPressed === pressed) return;
      isPressed = pressed;
      const scaleTransform = pressed ? "scale(0.86)" : "scale(1)";
      crosshairPress.style.transform = scaleTransform;
      bracketsPress.style.transform = scaleTransform;
    };

    const setCursorVisible = (visible: boolean) => {
      if (pointerVisible === visible) return;
      pointerVisible = visible;
      crosshairPos.style.opacity = visible ? "1" : "0";
      if (!visible) {
        bracketsPos.style.opacity = "0";
      } else if (hoverMode !== "rest") {
        bracketsPos.style.opacity = "1";
      }
    };

    const syncCompactBounds = (el: Element, animateTransform: boolean) => {
      const rect = el.getBoundingClientRect();
      const bx = rect.left - COMPACT_PAD;
      const by = rect.top - COMPACT_PAD;
      const bw = rect.width + COMPACT_PAD * 2;
      const bh = rect.height + COMPACT_PAD * 2;
      bracketsPos.style.transition = animateTransform
        ? TRANSITION_SNAP
        : TRANSITION_FOLLOW;
      bracketsPos.style.width = `${bw.toFixed(1)}px`;
      bracketsPos.style.height = `${bh.toFixed(1)}px`;
      bracketsPos.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0)`;
    };

    const updateHoverState = (target: EventTarget | null) => {
      const el =
        target instanceof Element
          ? target.closest(INTERACTIVE_SELECTOR)
          : null;

      const isDisabled =
        el !== null &&
        ((el instanceof HTMLButtonElement && el.disabled) ||
          el.getAttribute("aria-disabled") === "true");

      if (!el || isDisabled) {
        if (hoverMode !== "rest") {
          hoverMode = "rest";
          hoveredCompactEl = null;
          crosshairArms.style.opacity = "1";
          crosshairArms.style.transform = "scale(1)";
          centerDot.style.opacity = "0";
          bracketsPos.style.transition = TRANSITION_FOLLOW;
          bracketsPos.style.opacity = "0";
          bracketsScale.style.transform = "scale(0.76)";
        }
        return;
      }

      const rect = el.getBoundingClientRect();
      const isCompact =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.width <= COMPACT_MAX_WIDTH &&
        rect.height <= COMPACT_MAX_HEIGHT;

      if (isCompact) {
        const enteredNew = hoverMode !== "compact" || hoveredCompactEl !== el;
        const wasResting = hoverMode === "rest";
        hoverMode = "compact";
        hoveredCompactEl = el;
        crosshairArms.style.opacity = "0";
        crosshairArms.style.transform = "scale(0.28)";
        centerDot.style.opacity = "0";
        if (wasResting) {
          // Anchor at cursor first so brackets smoothly expand into the compact control
          bracketsPos.style.transition = "none";
          bracketsPos.style.width = `${LARGE_RETICLE_SIZE}px`;
          bracketsPos.style.height = `${LARGE_RETICLE_SIZE}px`;
          bracketsPos.style.transform = `translate3d(${(pointerX - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, ${(pointerY - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, 0)`;
          void bracketsPos.offsetWidth;
        }
        syncCompactBounds(el, true);
        if (enteredNew || bracketsPos.style.opacity !== "1") {
          bracketsPos.style.opacity = pointerVisible ? "1" : "0";
          bracketsScale.style.transform = "scale(1)";
        }
      } else {
        const wasNotLarge = hoverMode !== "large";
        hoverMode = "large";
        hoveredCompactEl = null;
        crosshairArms.style.opacity = "0";
        crosshairArms.style.transform = "scale(0.28)";
        centerDot.style.opacity = "1";
        bracketsPos.style.transition = TRANSITION_FOLLOW;
        bracketsPos.style.width = `${LARGE_RETICLE_SIZE}px`;
        bracketsPos.style.height = `${LARGE_RETICLE_SIZE}px`;
        bracketsPos.style.transform = `translate3d(${(pointerX - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, ${(pointerY - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, 0)`;
        if (wasNotLarge || bracketsPos.style.opacity !== "1") {
          bracketsPos.style.opacity = pointerVisible ? "1" : "0";
          bracketsScale.style.transform = "scale(1)";
        }
      }
    };

    const resetFrameQueue = () => {
      framePointCount = 0;
      hasFrameStart = false;
    };

    const stopFluidLoop = (clearCanvas: boolean) => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastFrameMs = 0;
      lastSplatMs = 0;
      resetFrameQueue();
      if (clearCanvas && engine) {
        engine.clearScreen();
      }
      if (canvas) {
        canvas.dataset.fluidActive = "false";
      }
    };

    const tickFluid = (now: number) => {
      rafId = 0;
      if (!engine || document.hidden) {
        stopFluidLoop(false);
        return;
      }

      if (now - lastActivityMs >= IDLE_SLEEP_MS) {
        stopFluidLoop(true);
        return;
      }

      const frameDtMs = lastFrameMs ? Math.max(1, now - lastFrameMs) : 16.67;
      const dt = Math.min(MAX_DT, Math.max(0.001, frameDtMs * 0.001));
      lastFrameMs = now;

      if (framePointCount > 0 && hasFrameStart) {
        const splatDtMs =
          lastSplatMs > 0 && now - lastSplatMs <= 60
            ? Math.max(4, now - lastSplatMs)
            : Math.max(4, Math.min(33.33, frameDtMs));
        lastSplatMs = now;

        engine.splatFramePath(
          frameStartX,
          frameStartY,
          framePoints,
          framePointCount,
          splatDtMs,
          window.innerWidth,
          window.innerHeight
        );
        resetFrameQueue();
      }

      engine.stepAndRender(dt);
      rafId = window.requestAnimationFrame(tickFluid);
    };

    const wakeFluidLoop = () => {
      if (!engine || document.hidden) return;
      lastActivityMs = performance.now();
      if (!rafId) {
        lastFrameMs = 0;
        canvas.dataset.fluidActive = "true";
        rafId = window.requestAnimationFrame(tickFluid);
      }
    };

    const activateCursor = () => {
      if (pointerActive) return;
      pointerActive = true;
      document.documentElement.classList.add("studio-custom-cursor");
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      activateCursor();

      const x = e.clientX;
      const y = e.clientY;

      // Zero-lag direct transform for the crosshair
      crosshairPos.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;

      if (engine && hasPrevPos) {
        const segDist = Math.hypot(x - pointerX, y - pointerY);
        if (segDist > 300) {
          resetFrameQueue();
        } else if (segDist >= 0.25) {
          if (!hasFrameStart) {
            frameStartX = pointerX;
            frameStartY = pointerY;
            hasFrameStart = true;
            framePointCount = 0;
          }
          const idx =
            framePointCount < MAX_FRAME_POINTS
              ? framePointCount++
              : MAX_FRAME_POINTS - 1;
          framePoints[idx * 2] = x;
          framePoints[idx * 2 + 1] = y;
          wakeFluidLoop();
        }
      }

      pointerX = x;
      pointerY = y;
      hasPrevPos = true;

      setCursorVisible(true);
      updateHoverState(e.target);

      // Follow cursor with zero lag only when hovering a large interactive card
      if (hoverMode === "large") {
        bracketsPos.style.transition = TRANSITION_FOLLOW;
        bracketsPos.style.width = `${LARGE_RETICLE_SIZE}px`;
        bracketsPos.style.height = `${LARGE_RETICLE_SIZE}px`;
        bracketsPos.style.transform = `translate3d(${(x - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, ${(y - LARGE_RETICLE_SIZE / 2).toFixed(1)}px, 0)`;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      activateCursor();
      resetFrameQueue();
      pointerX = e.clientX;
      pointerY = e.clientY;
      hasPrevPos = true;
      crosshairPos.style.transform = `translate3d(${pointerX.toFixed(1)}px, ${pointerY.toFixed(1)}px, 0)`;
      setCursorVisible(true);
      setPressedVisual(true);

      // Gentle wind burst on non-interactive primary clicks
      if (engine && e.button === 0) {
        const isInteractive =
          e.target instanceof Element &&
          e.target.closest(NON_BURST_SELECTOR) !== null;
        if (!isInteractive) {
          engine.splatClickBurst(
            pointerX,
            pointerY,
            window.innerWidth,
            window.innerHeight
          );
          wakeFluidLoop();
        }
      }
    };

    const onPointerUp = () => {
      setPressedVisual(false);
    };

    const onPointerLeaveWindow = (e: MouseEvent) => {
      if (e.relatedTarget === null) {
        setCursorVisible(false);
        setPressedVisual(false);
        hasPrevPos = false;
        lastSplatMs = 0;
        resetFrameQueue();
      }
    };

    const onWindowBlur = () => {
      setCursorVisible(false);
      setPressedVisual(false);
      hasPrevPos = false;
      lastSplatMs = 0;
      resetFrameQueue();
    };

    const onScroll = () => {
      if (!pointerVisible || scrollSyncRaf) return;
      scrollSyncRaf = window.requestAnimationFrame(() => {
        scrollSyncRaf = 0;
        if (!pointerVisible) return;
        const under = document.elementFromPoint(pointerX, pointerY);
        if (hoveredCompactEl && under && hoveredCompactEl.contains(under)) {
          syncCompactBounds(hoveredCompactEl, false);
        } else {
          updateHoverState(under);
        }
      });
    };

    const onResize = () => {
      engine?.resize();
      if (hoveredCompactEl && hoverMode === "compact") {
        syncCompactBounds(hoveredCompactEl, false);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopFluidLoop(false);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      stopFluidLoop(false);
    };

    const onContextRestored = () => {
      engine?.dispose();
      engine = createFluidEngine(canvas);
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        stopFluidLoop(true);
        document.documentElement.classList.remove("studio-custom-cursor");
        canvas.style.display = "none";
        crosshairPos.style.display = "none";
        bracketsPos.style.display = "none";
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    window.addEventListener("mouseout", onPointerLeaveWindow, {
      passive: true,
    });
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      stopFluidLoop(false);
      if (scrollSyncRaf) {
        window.cancelAnimationFrame(scrollSyncRaf);
      }
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("mouseout", onPointerLeaveWindow);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      document.documentElement.classList.remove("studio-custom-cursor");
      engine?.dispose();
      engine = null;
    };
  }, []);

  return (
    <>
      {/* Part A: Exact nineonelabs.co.kr WebGL2 Navier-Stokes Wind Fluid Overlay */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[9998] h-full w-full"
        style={{ display: "none", opacity: 0.76 }}
      />

      {/* Part B1: C04 Sumi-e Architectural Hairline Crosshair (+) — Zero-Lag Position */}
      <div
        ref={crosshairPosRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[9999] will-change-transform"
        style={{
          opacity: 0,
          transform: "translate3d(-100px, -100px, 0)",
          transition: "opacity 160ms ease-out",
        }}
      >
        <div className="-translate-x-1/2 -translate-y-1/2">
          <div
            ref={crosshairPressRef}
            className="relative"
            style={{
              transform: "scale(1)",
              transition: `transform 110ms ${EASE_MORPH}`,
            }}
          >
            {/* 18x18 precision hairline (+) with clean 4px open center aperture */}
            <svg
              ref={crosshairArmsRef}
              width="20"
              height="20"
              viewBox="-1 -1 20 20"
              fill="none"
              className="block overflow-visible"
              style={{
                opacity: 1,
                transform: "scale(1)",
                transition: `transform 220ms ${EASE_MORPH}, opacity 220ms ${EASE_MORPH}`,
              }}
            >
              {/* Warm-ivory optical under-stroke for razor visibility on dark Koi Pond & clouds */}
              <g
                stroke="rgba(248, 246, 240, 0.92)"
                strokeWidth="3.1"
                strokeLinecap="square"
              >
                <line x1="9" y1="0" x2="9" y2="7" />
                <line x1="9" y1="11" x2="9" y2="18" />
                <line x1="0" y1="9" x2="7" y2="9" />
                <line x1="11" y1="9" x2="18" y2="9" />
              </g>
              {/* Deep sumi-e obsidian ink core hairline */}
              <g stroke="#0D0F14" strokeWidth="1.35" strokeLinecap="square">
                <line x1="9" y1="0" x2="9" y2="7" />
                <line x1="9" y1="11" x2="9" y2="18" />
                <line x1="0" y1="9" x2="7" y2="9" />
                <line x1="11" y1="9" x2="18" y2="9" />
              </g>
            </svg>

            {/* Whisper pinpoint shown only inside large 44x44 card reticles */}
            <span
              ref={centerDotRef}
              className="pointer-events-none absolute left-1/2 top-1/2 block h-[2.5px] w-[2.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#0D0F14]"
              style={{
                opacity: 0,
                boxShadow: "0 0 0 1px rgba(248, 246, 240, 0.9)",
                transition: `opacity 180ms ${EASE_MORPH}`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Part B2: C04 Architectural 4-Corner Brackets (Smart Compact Snap / 44x44 Large Reticle) */}
      <div
        ref={bracketsPosRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-[9999] will-change-transform"
        style={{
          opacity: 0,
          width: `${LARGE_RETICLE_SIZE}px`,
          height: `${LARGE_RETICLE_SIZE}px`,
          transform: "translate3d(-100px, -100px, 0)",
          transition: TRANSITION_FOLLOW,
        }}
      >
        <div
          ref={bracketsPressRef}
          className="h-full w-full"
          style={{
            transform: "scale(1)",
            transition: `transform 110ms ${EASE_MORPH}`,
          }}
        >
          <div
            ref={bracketsScaleRef}
            className="relative h-full w-full"
            style={{
              transform: "scale(0.76)",
              transition: `transform 220ms ${EASE_MORPH}`,
            }}
          >
            <CornerBracket position="tl" />
            <CornerBracket position="tr" accentDot />
            <CornerBracket position="bl" />
            <CornerBracket position="br" />
          </div>
        </div>
      </div>
    </>
  );
}
