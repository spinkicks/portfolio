"use client";

import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import {
  DAVID_ORDONEZ_WORDMARK_HEIGHT,
  DAVID_ORDONEZ_WORDMARK_WIDTH,
  FAR_RIBBONS_SPEC,
  NEAR_RIBBONS_SPEC,
  PAMPAS_REEDS_SPEC,
  SWALLOW_ATLAS_CELL_COUNT,
  SWALLOW_ATLAS_HALF_UNIT,
  SWALLOW_ATLAS_HEIGHT,
  SWALLOW_ATLAS_SVG,
  SWALLOW_ATLAS_WIDTH,
  SWALLOW_CELL_BEAK_DIRS,
  SWALLOW_INSTANCES,
  createDavidOrdonezWordmarkCanvas,
  createWashiGrainCanvas,
  rasterizeSvgToCanvas,
} from "./FukibokashiVectors";

export interface FukibokashiRenderState {
  scroll: number;
  pointerX: number;
  pointerY: number;
  elapsed: number;
  reducedMotion: boolean;
}

export interface FukibokashiCompositorHandle {
  render: (state: FukibokashiRenderState) => void;
  resize: (cssWidth: number, cssHeight: number) => void;
}

interface FukibokashiCanvasProps {
  onReadyForPaint?: () => void;
}

interface LoadedTexture {
  tex: WebGLTexture;
  width: number;
  height: number;
}

/* -------------------------------------------------------------------------- */
/*                               GLSL Shaders                                 */
/* -------------------------------------------------------------------------- */

const FULLSCREEN_VS = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

/**
 * Lightweight 2-octave FBM Prussian-indigo fukibokashi sky + warm kozo horizon
 * + baren striations (~3x cheaper than 4-octave FBM with identical tonal depth).
 */
const SKY_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uScroll;
uniform vec2 uPointer;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
  float n0 = noise(p);
  float n1 = noise(p * 2.03 + vec2(17.1, 31.7));
  return n0 * 0.6667 + n1 * 0.3333;
}

void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = uResolution.x / max(uResolution.y, 1.0);

  float driftX = uPointer.x * 0.018 + (uScroll - 0.5) * 0.04;
  float driftY = uPointer.y * 0.014 + (uScroll - 0.5) * 0.055;
  float breath = sin(uTime * 0.35) * 0.008 + cos(uTime * 0.21 + uv.x * 2.5) * 0.005;

  float edgeDip = 0.028 * pow(abs(uv.x - 0.54) * 1.45, 1.8);
  float bleedWave =
    (fbm2(vec2(uv.x * 3.2 + driftX * 1.5 + uTime * 0.014, uv.y * 2.6 + uTime * 0.02)) - 0.5) * 0.055 +
    (noise(vec2(uv.x * 9.5 - uTime * 0.018, uv.y * 5.0)) - 0.5) * 0.016;

  float barenCoarse = noise(vec2(uv.x * 2.4 + 4.1, uv.y * 78.0 + driftY * 14.0));
  float barenFine = noise(vec2(uv.x * 6.0 + 11.3, uv.y * 210.0));
  float barenStreak = (barenCoarse - 0.5) * 0.036 + (barenFine - 0.5) * 0.018;

  float skyY = uv.y - edgeDip + bleedWave + barenStreak * 0.55 - driftY * 0.35 + breath;

  vec3 cPrussianDeep = vec3(0.051, 0.149, 0.278);
  vec3 cPrussianMid  = vec3(0.118, 0.275, 0.435);
  vec3 cSlateBlue    = vec3(0.298, 0.467, 0.588);
  vec3 cMistSage     = vec3(0.608, 0.710, 0.745);
  vec3 cWashiHorizon = vec3(0.929, 0.902, 0.816);
  vec3 cWashiGlow    = vec3(0.961, 0.941, 0.867);
  vec3 cLowerMist    = vec3(0.753, 0.812, 0.824);
  vec3 cLowerIndigo  = vec3(0.215, 0.365, 0.498);

  vec3 col = cPrussianDeep;
  col = mix(col, cPrussianMid,  smoothstep(0.025, 0.135, skyY));
  col = mix(col, cSlateBlue,    smoothstep(0.105, 0.245, skyY));
  col = mix(col, cMistSage,     smoothstep(0.210, 0.340, skyY));
  col = mix(col, cWashiHorizon, smoothstep(0.295, 0.445, skyY));

  vec2 glowCenter = vec2(0.64 - driftX * 0.7, 0.43 - driftY * 0.4);
  vec2 glowDelta = (uv - glowCenter) * vec2(aspect * 0.56, 1.12);
  float glowMask = exp(-dot(glowDelta, glowDelta) * 2.55);
  float shimmer = 0.96 + 0.04 * sin(uTime * 0.55 + uv.x * 4.0);
  col = mix(col, cWashiGlow, clamp(glowMask * 0.82 * shimmer, 0.0, 0.88));

  col = mix(col, cLowerMist,   smoothstep(0.64, 0.84, uv.y) * 0.55);
  col = mix(col, cLowerIndigo, smoothstep(0.78, 1.02, uv.y) * 0.65);

  float indigoDensity = 1.0 - smoothstep(0.05, 0.36, skyY);
  float paperTooth = noise(gl_FragCoord.xy * 0.36);
  float microGrain = hash21(gl_FragCoord.xy * 0.75) - 0.5;
  col += (barenStreak * 0.85 + (paperTooth - 0.5) * 0.048) * indigoDensity * vec3(0.62, 0.76, 0.92);
  col += microGrain * (0.016 + 0.022 * indigoDensity);

  float kozoBase = fbm2(vec2(uv.x * aspect * 18.0, uv.y * 18.0));
  col *= 0.985 + (kozoBase - 0.5) * 0.032;

  float topLip = smoothstep(0.0, 0.028, uv.y);
  col = mix(cPrussianDeep * 0.82, col, 0.35 + 0.65 * topLip);

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const QUAD_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aUnit;

uniform vec2 uViewport;
uniform vec4 uRect;
uniform vec2 uPivot;
uniform vec2 uTranslate;
uniform float uScale;
uniform vec2 uSinCos;
uniform vec4 uUvRect;

out vec2 vUv;

void main() {
  vec2 p = uRect.xy + aUnit * uRect.zw;
  vec2 rel = (p - uPivot) * uScale;
  vec2 rotated = vec2(
    rel.x * uSinCos.y - rel.y * uSinCos.x,
    rel.x * uSinCos.x + rel.y * uSinCos.y
  );
  vec2 screen = uPivot + uTranslate + rotated;
  vec2 ndc = vec2(
    (screen.x / uViewport.x) * 2.0 - 1.0,
    1.0 - (screen.y / uViewport.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = mix(uUvRect.xy, uUvRect.zw, aUnit);
}
`;

const QUAD_FS = `#version 300 es
precision highp float;

in vec2 vUv;
uniform sampler2D uTex;
out vec4 fragColor;

void main() {
  fragColor = texture(uTex, vUv);
}
`;

const BEACON_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aUnit;

uniform vec2 uViewport;
uniform vec2 uCenter;
uniform float uHalfSize;
uniform float uSpireScale;

out vec2 vLocalPx;

void main() {
  vec2 local = (aUnit * 2.0 - 1.0) * uHalfSize;
  vec2 screen = uCenter + local * uSpireScale;
  vec2 ndc = vec2(
    (screen.x / uViewport.x) * 2.0 - 1.0,
    1.0 - (screen.y / uViewport.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  vLocalPx = local;
}
`;

/**
 * Exact 3-layer pulsing vermilion beacon locked mathematically to the spire's
 * needle antenna tip (49.879%, 6.399%), composited in premultiplied alpha.
 */
const BEACON_FS = `#version 300 es
precision highp float;

in vec2 vLocalPx;
out vec4 fragColor;

uniform float uPulseScale;
uniform float uPulseOpacity;

vec4 overPremul(vec4 dst, vec3 srcRgb, float srcA) {
  float a = clamp(srcA, 0.0, 1.0);
  return vec4(srcRgb * a, a) + dst * (1.0 - a);
}

void main() {
  float d = length(vLocalPx);
  vec3 vermilion = vec3(1.0, 58.0 / 255.0, 45.0 / 255.0);
  vec3 coralHot  = vec3(1.0, 96.0 / 255.0, 80.0 / 255.0);
  vec3 coreMid   = vec3(1.0, 107.0 / 255.0, 91.0 / 255.0);
  vec3 coreWhite = vec3(1.0, 248.0 / 255.0, 244.0 / 255.0);

  vec4 acc = vec4(0.0);

  // 1. Wide atmospheric pulsing vermilion bloom (radius 23 * pulseScale)
  float r1 = d / (23.0 * uPulseScale);
  float a1 = 0.0;
  if (r1 < 0.24) {
    a1 = mix(0.68, 0.34, r1 / 0.24);
  } else if (r1 < 0.48) {
    a1 = mix(0.34, 0.12, (r1 - 0.24) / 0.24);
  } else if (r1 < 0.72) {
    a1 = mix(0.12, 0.02, (r1 - 0.48) / 0.24);
  } else if (r1 < 1.0) {
    a1 = mix(0.02, 0.0, (r1 - 0.72) / 0.28);
  }
  acc = overPremul(acc, vermilion, a1 * uPulseOpacity);

  // 2. Smooth inner crimson light falloff (radius 10px)
  float r2 = d / 10.0;
  float a2 = 0.0;
  if (r2 < 0.38) {
    a2 = mix(0.92, 0.50, r2 / 0.38);
  } else if (r2 < 0.70) {
    a2 = mix(0.50, 0.12, (r2 - 0.38) / 0.32);
  } else if (r2 < 1.0) {
    a2 = mix(0.12, 0.0, (r2 - 0.70) / 0.30);
  }
  vec3 rgb2 = mix(coralHot, vermilion, clamp(r2 / 0.38, 0.0, 1.0));
  acc = overPremul(acc, rgb2, a2);

  // 3. Soft tight crimson box-shadow halo around incandescent tip
  float shadowFalloff = exp(-pow(max(0.0, d - 1.8) / 3.8, 2.0)) * 0.62;
  acc = overPremul(acc, vermilion, shadowFalloff);

  // 4. Pinpoint white-hot incandescent core right on the needle tip (radius 2.25px)
  float r3 = d / 2.25;
  float discMask = 1.0 - smoothstep(1.9, 2.55, d);
  vec3 rgb3 = mix(coreWhite, coreMid, clamp(r3 / 0.55, 0.0, 1.0));
  float a3 = mix(1.0, 0.2, smoothstep(0.55, 1.0, r3)) * discMask;
  acc = overPremul(acc, rgb3, a3);

  fragColor = acc;
}
`;

const WASHI_FS = `#version 300 es
precision highp float;

out vec4 fragColor;

uniform sampler2D uWashiTex;
uniform vec2 uResolution;
uniform float uTilePx;
uniform float uStrength;

void main() {
  vec2 uv = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y) / uTilePx;
  vec3 paper = texture(uWashiTex, uv).rgb;
  fragColor = vec4(mix(vec3(1.0), paper, uStrength), 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*                               GL Helpers                                   */
/* -------------------------------------------------------------------------- */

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
  vsSource: string,
  fsSource: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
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
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function uploadTexture2D(
  gl: WebGL2RenderingContext,
  source: HTMLImageElement | HTMLCanvasElement,
  repeat: boolean,
  premultiply: boolean
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply ? 1 : 0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

async function loadWebpImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  await img.decode();
  return img;
}

/**
 * Computes an unclipped aspect-preserving cover rect aligned within a box.
 * Drawing full UVs (0..1) over this rect instead of slicing UVs guarantees
 * cloud tops are never clipped into a flat horizontal edge on wide viewports.
 */
function computeUnclippedCoverRect(
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  imgW: number,
  imgH: number,
  alignX: number,
  alignY: number
): [number, number, number, number] {
  const scaleCover = Math.max(boxW / imgW, boxH / imgH);
  const renW = imgW * scaleCover;
  const renH = imgH * scaleCover;
  const rectX = boxX - (renW - boxW) * alignX;
  const rectY = boxY - (renH - boxH) * alignY;
  return [rectX, rectY, renW, renH];
}

interface SwallowFlightCorridor {
  dirX: number;
  dirY: number;
  perpX: number;
  perpY: number;
  sMin: number;
  span: number;
  u0: number;
  u1: number;
}

/**
 * Precomputes each swallow's exact forward unit heading (from its measured SVG
 * tail-to-beak axis, horizontal flip, and base rotation) and its seamless
 * offscreen-to-offscreen diagonal flight corridor in 1600x900 SVG coordinates.
 */
const SWALLOW_CORRIDORS: readonly SwallowFlightCorridor[] =
  SWALLOW_INSTANCES.map((cfg) => {
    const [rawDx, rawDy] = SWALLOW_CELL_BEAK_DIRS[cfg.cell];
    const localDx = cfg.flipX ? -rawDx : rawDx;
    const localDy = rawDy;
    const rad = (cfg.baseRotDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const dirX = localDx * c - localDy * s;
    const dirY = localDx * s + localDy * c;
    const len = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / len;
    const uy = dirY / len;

    // Padded 1600x900 sky corridor so birds always exit & re-enter fully offscreen
    const minX = -190;
    const maxX = 1790;
    const minY = -150;
    const maxY = 1040;

    let sMin = -Infinity;
    let sMax = Infinity;
    if (Math.abs(ux) > 1e-4) {
      const tx1 = (minX - cfg.cx) / ux;
      const tx2 = (maxX - cfg.cx) / ux;
      sMin = Math.max(sMin, Math.min(tx1, tx2));
      sMax = Math.min(sMax, Math.max(tx1, tx2));
    }
    if (Math.abs(uy) > 1e-4) {
      const ty1 = (minY - cfg.cy) / uy;
      const ty2 = (maxY - cfg.cy) / uy;
      sMin = Math.max(sMin, Math.min(ty1, ty2));
      sMax = Math.min(sMax, Math.max(ty1, ty2));
    }
    const span = Math.max(400, sMax - sMin);

    const cellU0 = cfg.cell / SWALLOW_ATLAS_CELL_COUNT;
    const cellU1 = (cfg.cell + 1) / SWALLOW_ATLAS_CELL_COUNT;

    return {
      dirX: ux,
      dirY: uy,
      perpX: -uy,
      perpY: ux,
      sMin,
      span,
      u0: cfg.flipX ? cellU1 : cellU0,
      u1: cfg.flipX ? cellU0 : cellU1,
    };
  });

/* -------------------------------------------------------------------------- */
/*                       Single-Canvas WebGL2 Compositor                      */
/* -------------------------------------------------------------------------- */

const FukibokashiCanvas = forwardRef<
  FukibokashiCompositorHandle,
  FukibokashiCanvasProps
>(function FukibokashiCanvas({ onReadyForPaint }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onReadyRef = useRef(onReadyForPaint);
  onReadyRef.current = onReadyForPaint;

  const engineRef = useRef<{
    render: (state: FukibokashiRenderState) => void;
    resize: (cssW: number, cssH: number) => void;
  } | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      render(state) {
        engineRef.current?.render(state);
      },
      resize(cssW, cssH) {
        engineRef.current?.resize(cssW, cssH);
      },
    }),
    []
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    if (!gl) return;

    const skyProgram = createProgram(gl, FULLSCREEN_VS, SKY_FS);
    const quadProgram = createProgram(gl, QUAD_VS, QUAD_FS);
    const beaconProgram = createProgram(gl, BEACON_VS, BEACON_FS);
    const washiProgram = createProgram(gl, FULLSCREEN_VS, WASHI_FS);
    if (!skyProgram || !quadProgram || !beaconProgram || !washiProgram) {
      if (skyProgram) gl.deleteProgram(skyProgram);
      if (quadProgram) gl.deleteProgram(quadProgram);
      if (beaconProgram) gl.deleteProgram(beaconProgram);
      if (washiProgram) gl.deleteProgram(washiProgram);
      return;
    }

    // Empty VAO for full-screen triangle passes (sky & washi)
    const emptyVao = gl.createVertexArray();

    // Unit quad VAO for all sprite/image/beacon passes
    const quadVao = gl.createVertexArray();
    const quadVbo = gl.createBuffer();
    gl.bindVertexArray(quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // Uniform locations cached ONCE
    const skyLoc = {
      uResolution: gl.getUniformLocation(skyProgram, "uResolution"),
      uTime: gl.getUniformLocation(skyProgram, "uTime"),
      uScroll: gl.getUniformLocation(skyProgram, "uScroll"),
      uPointer: gl.getUniformLocation(skyProgram, "uPointer"),
    };

    const quadLoc = {
      uViewport: gl.getUniformLocation(quadProgram, "uViewport"),
      uRect: gl.getUniformLocation(quadProgram, "uRect"),
      uPivot: gl.getUniformLocation(quadProgram, "uPivot"),
      uTranslate: gl.getUniformLocation(quadProgram, "uTranslate"),
      uScale: gl.getUniformLocation(quadProgram, "uScale"),
      uSinCos: gl.getUniformLocation(quadProgram, "uSinCos"),
      uUvRect: gl.getUniformLocation(quadProgram, "uUvRect"),
      uTex: gl.getUniformLocation(quadProgram, "uTex"),
    };

    const beaconLoc = {
      uViewport: gl.getUniformLocation(beaconProgram, "uViewport"),
      uCenter: gl.getUniformLocation(beaconProgram, "uCenter"),
      uHalfSize: gl.getUniformLocation(beaconProgram, "uHalfSize"),
      uSpireScale: gl.getUniformLocation(beaconProgram, "uSpireScale"),
      uPulseScale: gl.getUniformLocation(beaconProgram, "uPulseScale"),
      uPulseOpacity: gl.getUniformLocation(beaconProgram, "uPulseOpacity"),
    };

    const washiLoc = {
      uWashiTex: gl.getUniformLocation(washiProgram, "uWashiTex"),
      uResolution: gl.getUniformLocation(washiProgram, "uResolution"),
      uTilePx: gl.getUniformLocation(washiProgram, "uTilePx"),
      uStrength: gl.getUniformLocation(washiProgram, "uStrength"),
    };

    // Bind constant sampler unit 0 once per program
    gl.useProgram(quadProgram);
    gl.uniform1i(quadLoc.uTex, 0);
    gl.useProgram(washiProgram);
    gl.uniform1i(washiLoc.uWashiTex, 0);

    // Generate stationary 512x512 seamless kōzo washi tile ONCE synchronously
    const washiCanvas = createWashiGrainCanvas(512);
    const washiTex = uploadTexture2D(gl, washiCanvas, true, false);

    // Textures populated asynchronously ONCE at startup
    const textures: {
      farCloud: LoadedTexture | null;
      farRibbons: LoadedTexture | null;
      wordmark: LoadedTexture | null;
      spire: LoadedTexture | null;
      frontRightCloud: LoadedTexture | null;
      cloudCanyon: LoadedTexture | null;
      nearRibbons: LoadedTexture | null;
      swallowAtlas: LoadedTexture | null;
      pampasReeds: LoadedTexture | null;
    } = {
      farCloud: null,
      farRibbons: null,
      wordmark: null,
      spire: null,
      frontRightCloud: null,
      cloudCanyon: null,
      nearRibbons: null,
      swallowAtlas: null,
      pampasReeds: null,
    };

    let cssW = Math.max(1, canvas.clientWidth || window.innerWidth || 1440);
    let cssH = Math.max(1, canvas.clientHeight || window.innerHeight || 900);
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let backingW = 0;
    let backingH = 0;
    let disposed = false;

    const resize = (nextCssW: number, nextCssH: number) => {
      if (disposed || nextCssW <= 0 || nextCssH <= 0) return;
      cssW = nextCssW;
      cssH = nextCssH;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(1, Math.round(cssW * dpr));
      const nextH = Math.max(1, Math.round(cssH * dpr));
      if (nextW !== backingW || nextH !== backingH) {
        backingW = nextW;
        backingH = nextH;
        canvas.width = backingW;
        canvas.height = backingH;
        gl.viewport(0, 0, backingW, backingH);
      }
    };

    resize(cssW, cssH);

    const drawQuad = (
      tex: WebGLTexture,
      rectX: number,
      rectY: number,
      rectW: number,
      rectH: number,
      pivX: number,
      pivY: number,
      tx: number,
      ty: number,
      scale: number,
      rotRad: number,
      u0: number,
      v0: number,
      u1: number,
      v1: number
    ) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform4f(quadLoc.uRect, rectX, rectY, rectW, rectH);
      gl.uniform2f(quadLoc.uPivot, pivX, pivY);
      gl.uniform2f(quadLoc.uTranslate, tx, ty);
      gl.uniform1f(quadLoc.uScale, scale);
      gl.uniform2f(
        quadLoc.uSinCos,
        rotRad === 0 ? 0 : Math.sin(rotRad),
        rotRad === 0 ? 1 : Math.cos(rotRad)
      );
      gl.uniform4f(quadLoc.uUvRect, u0, v0, u1, v1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    let lastRenderedState: FukibokashiRenderState = {
      scroll: 0.5,
      pointerX: 0,
      pointerY: 0,
      elapsed: 0,
      reducedMotion: false,
    };

    const render = (state: FukibokashiRenderState) => {
      if (disposed || gl.isContextLost()) return;
      lastRenderedState = state;

      const W = cssW;
      const H = cssH;
      const { scroll, pointerX, pointerY, elapsed, reducedMotion } = state;
      const animT = reducedMotion ? 0 : elapsed;
      const t = reducedMotion ? 0 : scroll - 0.5;
      const mx = reducedMotion ? 0 : pointerX;
      const my = reducedMotion ? 0 : pointerY;

      // 1. Full-screen Prussian-indigo fukibokashi sky pass
      gl.disable(gl.BLEND);
      gl.useProgram(skyProgram);
      gl.bindVertexArray(emptyVao);
      gl.uniform2f(skyLoc.uResolution, backingW, backingH);
      gl.uniform1f(skyLoc.uTime, animT);
      gl.uniform1f(skyLoc.uScroll, scroll);
      gl.uniform2f(skyLoc.uPointer, mx, my);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Premultiplied alpha compositing for all layered art & vectors (zero white halos!)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(quadProgram);
      gl.bindVertexArray(quadVao);
      gl.uniform2f(quadLoc.uViewport, W, H);

      // 2. Rear Horizon Cloud Bank (z-10, BEHIND spire — slow living atmospheric drift)
      if (textures.farCloud) {
        const boxW = 1.3 * W;
        const boxH = 1.12 * H;
        const boxX = -0.14 * W;
        const boxY = -0.02 * H;
        const [rectX, rectY, rectW, rectH] = computeUnclippedCoverRect(
          boxX,
          boxY,
          boxW,
          boxH,
          textures.farCloud.width,
          textures.farCloud.height,
          0.5,
          1.0
        );
        const cloudDriftX = Math.sin(animT * 0.16) * 1.45;
        const cloudDriftY = Math.cos(animT * 0.12 + 0.7) * 0.5;
        const tx = ((t * 4.2 + mx * 0.95 + cloudDriftX) / 100) * boxW;
        const ty = ((t * 1.2 + my * 0.45 + cloudDriftY) / 100) * boxH;
        drawQuad(
          textures.farCloud.tex,
          rectX,
          rectY,
          rectW,
          rectH,
          boxX + boxW * 0.5,
          boxY + boxH * 0.5,
          tx,
          ty,
          1,
          0,
          0,
          0,
          1,
          1
        );
      }

      // 3. Far-mid Suyari-Gasumi Wind Ribbons (z-15, BEHIND spire, continuous horizontal drift LEFT)
      if (textures.farRibbons) {
        const boxX = -0.16 * W;
        const boxW = 1.32 * W;
        const s = Math.max(
          boxW / FAR_RIBBONS_SPEC.baseViewBoxW,
          H / FAR_RIBBONS_SPEC.baseViewBoxH
        );
        const ox = boxX + (boxW - FAR_RIBBONS_SPEC.baseViewBoxW * s) * 0.5;
        const oy = (H - FAR_RIBBONS_SPEC.baseViewBoxH * s) * 0.5;
        const rx = ox + FAR_RIBBONS_SPEC.cropX * s;
        const ry = oy + FAR_RIBBONS_SPEC.cropY * s;
        const rw = FAR_RIBBONS_SPEC.cropW * s;
        const rh = FAR_RIBBONS_SPEC.cropH * s;
        const baseTx = ((-t * 6.5 - mx * 1.45) / 100) * boxW;
        const wrapPeriod = Math.max(rw + 220 * (W / 1440), W + 220 * (W / 1440));
        const rawDrift = -animT * 24 * (W / 1440);
        const offset = ((rawDrift % wrapPeriod) + wrapPeriod) % wrapPeriod;
        const kMin = Math.floor((-rx - baseTx - offset - rw) / wrapPeriod);
        const kMax = Math.ceil((W - rx - baseTx - offset) / wrapPeriod);
        for (let k = kMin; k <= kMax; k++) {
          const tx = baseTx + offset + k * wrapPeriod;
          if (rx + tx + rw < -4 || rx + tx > W + 4) continue;
          drawQuad(
            textures.farRibbons.tex,
            rx,
            ry,
            rw,
            rh,
            rx,
            ry,
            tx,
            0,
            1,
            0,
            0,
            0,
            1,
            1
          );
        }
      }

      // 3.5. Monumental Luxury "David Ordonez" Wordmark (SANDWICHED between rear sky/far clouds
      //      and foreground billowing cumulus clouds, spire, wind ribbons, swallows & washi paper!)
      if (textures.wordmark) {
        const aspect =
          DAVID_ORDONEZ_WORDMARK_WIDTH / DAVID_ORDONEZ_WORDMARK_HEIGHT;
        const quadW = Math.min(0.91 * W, 1.52 * H);
        const quadH = quadW / aspect;
        const centerX = 0.504 * W;
        const centerY = 0.266 * H;
        const rectX = centerX - quadW * 0.5;
        const rectY = centerY - quadH * 0.5;

        const driftX = reducedMotion ? 0 : Math.sin(animT * 0.14 + 0.5) * 4.5;
        const driftY = reducedMotion ? 0 : Math.cos(animT * 0.19 + 1.1) * 3.0;
        const tx = ((t * 1.6 + mx * 0.65) / 100) * W + driftX;
        const ty = ((-t * 2.8 - my * 0.55) / 100) * H + driftY;
        const sc = 1 + (reducedMotion ? 0 : scroll * 0.025);

        drawQuad(
          textures.wordmark.tex,
          rectX,
          rectY,
          quadW,
          quadH,
          centerX,
          centerY,
          tx,
          ty,
          sc,
          0,
          0,
          0,
          1,
          1
        );
      }

      // 4. Architectural Spire + Mathematically Locked Vermilion Beacon (z-20, SANDWICHED)
      if (textures.spire) {
        const boxH = 0.9 * H;
        const boxW = boxH * (9 / 16);
        const boxX = 0.682 * W;
        const boxY = 0.032 * H;
        const dxPx = ((-t * 1.3 - mx * 1.05) / 100) * W;
        const dyPx = ((-t * 3.8 - my * 0.85) / 100) * H;
        const sc = 1 + (reducedMotion ? 0 : scroll * 0.035);

        drawQuad(
          textures.spire.tex,
          boxX,
          boxY,
          boxW,
          boxH,
          boxX + 0.5 * boxW,
          boxY + boxH,
          -0.5 * boxW + dxPx,
          dyPx,
          sc,
          0,
          0,
          0,
          1,
          1
        );

        // Beacon locked mathematically to exact (49.879%, 6.399%) needle antenna tip
        const beaconX = boxX + dxPx + (0.49879 - 0.5) * boxW * sc;
        const beaconY = boxY + boxH + dyPx + (0.06399 - 1.0) * boxH * sc;
        const pulsePhase = reducedMotion
          ? 0.5
          : 0.5 - 0.5 * Math.cos((animT * Math.PI * 2) / 2.9);
        const pulseScale = 0.9 + 0.28 * pulsePhase;
        const pulseOpacity = 0.76 + 0.24 * pulsePhase;

        gl.useProgram(beaconProgram);
        gl.uniform2f(beaconLoc.uViewport, W, H);
        gl.uniform2f(beaconLoc.uCenter, beaconX, beaconY);
        gl.uniform1f(beaconLoc.uHalfSize, 34.0);
        gl.uniform1f(beaconLoc.uSpireScale, sc);
        gl.uniform1f(beaconLoc.uPulseScale, pulseScale);
        gl.uniform1f(beaconLoc.uPulseOpacity, pulseOpacity);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // Restore quad program for subsequent textured layers
        gl.useProgram(quadProgram);
        gl.uniform2f(quadLoc.uViewport, W, H);
      }

      // 5. Foreground Lower-Right Cloud Shelf (z-28, IN FRONT OF spire base, living breath)
      if (textures.frontRightCloud) {
        const boxW = 1.28 * W;
        const boxH = 1.14 * H;
        const boxX = -0.14 * W;
        const boxY = -0.03 * H;
        const [rectX, rectY, rectW, rectH] = computeUnclippedCoverRect(
          boxX,
          boxY,
          boxW,
          boxH,
          textures.frontRightCloud.width,
          textures.frontRightCloud.height,
          1.0,
          1.0
        );
        const cloudDriftX = Math.sin(animT * 0.21 + 1.2) * 1.15;
        const cloudDriftY = Math.cos(animT * 0.16 + 0.4) * 0.55;
        const tx = ((t * 5.6 + mx * 1.7 + cloudDriftX) / 100) * boxW;
        const ty = ((-t * 3.2 - my * 1.05 + cloudDriftY) / 100) * boxH;
        const sc =
          1 +
          (reducedMotion ? 0 : scroll * 0.02 + Math.sin(animT * 0.24) * 0.004);
        drawQuad(
          textures.frontRightCloud.tex,
          rectX,
          rectY,
          rectW,
          rectH,
          boxX + boxW,
          boxY + boxH,
          tx,
          ty,
          sc,
          0,
          0,
          0,
          1,
          1
        );
      }

      // 6. Colossal Foreground Left Cumulonimbus Cloud Canyon (z-32, organic breathing drift)
      if (textures.cloudCanyon) {
        const imgAspect =
          textures.cloudCanyon.width / Math.max(1, textures.cloudCanyon.height);
        const renH = 0.915 * H;
        const renW = renH * imgAspect;
        const bottomY = 1.14 * H;
        const rectX = -0.085 * renW;
        const rectY = bottomY - renH;
        const cloudDriftX = Math.sin(animT * 0.18 + 2.4) * 1.3;
        const cloudDriftY = Math.sin(animT * 0.14 + 0.9) * 0.6;
        const tx = ((t * 6.4 + mx * 1.95 + cloudDriftX) / 100) * renW;
        const ty = ((-t * 4.0 - my * 1.2 + cloudDriftY) / 100) * renH;
        const sc =
          1 +
          (reducedMotion
            ? 0
            : scroll * 0.022 + Math.sin(animT * 0.2 + 1.1) * 0.0045);
        drawQuad(
          textures.cloudCanyon.tex,
          rectX,
          rectY,
          renW,
          renH,
          rectX,
          bottomY,
          tx,
          ty,
          sc,
          0,
          0,
          0,
          1,
          1
        );
      }

      // 7. Nearer Suyari-Gasumi Wind Ribbons (z-36, continuous opposing horizontal drift RIGHT)
      if (textures.nearRibbons) {
        const boxX = -0.17 * W;
        const boxW = 1.34 * W;
        const s = Math.max(
          boxW / NEAR_RIBBONS_SPEC.baseViewBoxW,
          H / NEAR_RIBBONS_SPEC.baseViewBoxH
        );
        const ox = boxX + (boxW - NEAR_RIBBONS_SPEC.baseViewBoxW * s) * 0.5;
        const oy = (H - NEAR_RIBBONS_SPEC.baseViewBoxH * s) * 0.5;
        const rx = ox + NEAR_RIBBONS_SPEC.cropX * s;
        const ry = oy + NEAR_RIBBONS_SPEC.cropY * s;
        const rw = NEAR_RIBBONS_SPEC.cropW * s;
        const rh = NEAR_RIBBONS_SPEC.cropH * s;
        const baseTx = ((t * 9.0 + mx * 2.2) / 100) * boxW;
        const wrapPeriod = Math.max(rw + 240 * (W / 1440), W + 240 * (W / 1440));
        const rawDrift = animT * 32 * (W / 1440);
        const offset = ((rawDrift % wrapPeriod) + wrapPeriod) % wrapPeriod;
        const kMin = Math.floor((-rx - baseTx - offset - rw) / wrapPeriod);
        const kMax = Math.ceil((W - rx - baseTx - offset) / wrapPeriod);
        for (let k = kMin; k <= kMax; k++) {
          const tx = baseTx + offset + k * wrapPeriod;
          if (rx + tx + rw < -4 || rx + tx > W + 4) continue;
          drawQuad(
            textures.nearRibbons.tex,
            rx,
            ry,
            rw,
            rh,
            rx,
            ry,
            tx,
            0,
            1,
            0,
            0,
            0,
            1,
            1
          );
        }
      }

      // 8. 6 Living Swallows Gliding Forward Along Exact Beak Headings (BOTH opposing directions!)
      if (textures.swallowAtlas) {
        const boxX = -0.06 * W;
        const boxY = -0.06 * H;
        const boxW = 1.12 * W;
        const boxH = 1.12 * H;
        const s = Math.max(boxW / 1600, boxH / 900);
        const ox = boxX + (boxW - 1600 * s) * 0.5;
        const oy = boxY + (boxH - 900 * s) * 0.5;

        gl.bindTexture(gl.TEXTURE_2D, textures.swallowAtlas.tex);
        const count = SWALLOW_INSTANCES.length;
        for (let i = 0; i < count; i++) {
          const cfg = SWALLOW_INSTANCES[i];
          const corr = SWALLOW_CORRIDORS[i];

          // Seamless forward travel strictly along the bird's exact beak direction
          const rawS = animT * cfg.speed;
          const wrappedS =
            corr.sMin +
            ((((rawS - corr.sMin) % corr.span) + corr.span) % corr.span);

          // Gentle perpendicular wing-glide bob & micro bank
          const bob = reducedMotion
            ? 0
            : Math.sin(animT * cfg.bobFreq + cfg.phase) * cfg.bobAmp;
          const bankDeg = reducedMotion
            ? 0
            : Math.cos(animT * cfg.bobFreq + cfg.phase) * 1.6;

          const pxOff = -mx * 24 * cfg.parallaxDepth;
          const pyOff = -my * 14 * cfg.parallaxDepth - t * 24 * cfg.parallaxDepth;

          const svgX = cfg.cx + wrappedS * corr.dirX + bob * corr.perpX + pxOff;
          const svgY = cfg.cy + wrappedS * corr.dirY + bob * corr.perpY + pyOff;

          const centerX = ox + svgX * s;
          const centerY = oy + svgY * s;
          const half = SWALLOW_ATLAS_HALF_UNIT * cfg.scale * s;

          if (
            centerX + half < -16 ||
            centerX - half > W + 16 ||
            centerY + half < -16 ||
            centerY - half > H + 16
          ) {
            continue;
          }

          const rotRad = ((cfg.baseRotDeg + bankDeg) * Math.PI) / 180;

          gl.uniform4f(
            quadLoc.uRect,
            centerX - half,
            centerY - half,
            half * 2,
            half * 2
          );
          gl.uniform2f(quadLoc.uPivot, centerX, centerY);
          gl.uniform2f(quadLoc.uTranslate, 0, 0);
          gl.uniform1f(quadLoc.uScale, 1);
          gl.uniform2f(quadLoc.uSinCos, Math.sin(rotRad), Math.cos(rotRad));
          gl.uniform4f(quadLoc.uUvRect, corr.u0, 0, corr.u1, 1);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }

      // 9. Foreground Dark-Indigo Lush Pampas Reeds Hillside (z-42, continuous gentle breeze sway)
      if (textures.pampasReeds) {
        const boxW = 1.2 * W;
        const boxH = 1.2 * H;
        const boxX = -0.1 * W;
        const boxY = -0.1 * H;
        const s = Math.max(
          boxW / PAMPAS_REEDS_SPEC.baseViewBoxW,
          boxH / PAMPAS_REEDS_SPEC.baseViewBoxH
        );
        const ox = boxX + (boxW - PAMPAS_REEDS_SPEC.baseViewBoxW * s);
        const oy = boxY + (boxH - PAMPAS_REEDS_SPEC.baseViewBoxH * s);
        const rx = ox + PAMPAS_REEDS_SPEC.cropX * s;
        const ry = oy + PAMPAS_REEDS_SPEC.cropY * s;
        const rw = PAMPAS_REEDS_SPEC.cropW * s;
        const rh = PAMPAS_REEDS_SPEC.cropH * s;
        const breezeDeg = reducedMotion
          ? 0
          : Math.sin(animT * 1.05) * 1.4 + Math.sin(animT * 2.25 + 0.9) * 0.45;
        const breezeShift = reducedMotion
          ? 0
          : Math.sin(animT * 1.05 - 0.3) * 0.35;
        const tx = ((-t * 8.2 - mx * 3.0 + breezeShift) / 100) * boxW;
        const ty = ((-t * 4.8 - my * 1.7) / 100) * boxH;
        const swayRad = ((-t * 1.8 - mx * 1.3 + breezeDeg) * Math.PI) / 180;
        drawQuad(
          textures.pampasReeds.tex,
          rx,
          ry,
          rw,
          rh,
          boxX + 0.92 * boxW,
          boxY + 0.96 * boxH,
          tx,
          ty,
          1,
          swayRad,
          0,
          0,
          1,
          1
        );
      }

      // 10. Single Stationary Unified Kōzo Washi Paper Multiply Pass (ZERO CSS blend readbacks!)
      if (washiTex) {
        gl.blendFunc(gl.DST_COLOR, gl.ZERO);
        gl.useProgram(washiProgram);
        gl.bindVertexArray(emptyVao);
        gl.bindTexture(gl.TEXTURE_2D, washiTex);
        gl.uniform2f(washiLoc.uResolution, backingW, backingH);
        gl.uniform1f(washiLoc.uTilePx, 512.0 * dpr);
        gl.uniform1f(washiLoc.uStrength, 0.2);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };

    engineRef.current = { render, resize };

    // Paint initial procedural sky + washi immediately so first paint is never blank
    render(lastRenderedState);

    const requestRepaint = () => {
      if (disposed) return;
      render(lastRenderedState);
      onReadyRef.current?.();
    };

    // Load all 4 V2 woodblock .webp assets & pre-rasterize all 4 SVG layers ONCE in parallel
    const loadImageSlot = async (
      src: string,
      assign: (loaded: LoadedTexture) => void
    ) => {
      try {
        const img = await loadWebpImage(src);
        if (disposed || gl.isContextLost()) return;
        const tex = uploadTexture2D(gl, img, false, true);
        if (!tex) return;
        assign({
          tex,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
        });
        requestRepaint();
      } catch {
        // Ignore transient decode failure on unmount/navigation
      }
    };

    const loadSvgSlot = async (
      svg: string,
      texW: number,
      texH: number,
      assign: (loaded: LoadedTexture) => void
    ) => {
      try {
        const c = await rasterizeSvgToCanvas(svg, texW, texH);
        if (disposed || gl.isContextLost()) return;
        const tex = uploadTexture2D(gl, c, false, true);
        if (!tex) return;
        assign({ tex, width: texW, height: texH });
        requestRepaint();
      } catch {
        // Ignore transient decode failure on unmount/navigation
      }
    };

    const loadWordmarkSlot = async () => {
      try {
        const c = await createDavidOrdonezWordmarkCanvas();
        if (disposed || gl.isContextLost()) return;
        const tex = uploadTexture2D(gl, c, false, true);
        if (!tex) return;
        textures.wordmark = {
          tex,
          width: DAVID_ORDONEZ_WORDMARK_WIDTH,
          height: DAVID_ORDONEZ_WORDMARK_HEIGHT,
        };
        requestRepaint();
      } catch {
        // Ignore transient failure on unmount/navigation
      }
    };

    void Promise.allSettled([
      loadWordmarkSlot(),
      loadImageSlot("/fukibokashi/far-cloud-bank.webp", (t) => {
        textures.farCloud = t;
      }),
      loadImageSlot("/fukibokashi/architectural-spire.webp", (t) => {
        textures.spire = t;
      }),
      loadImageSlot("/fukibokashi/front-right-cloud.webp", (t) => {
        textures.frontRightCloud = t;
      }),
      loadImageSlot("/fukibokashi/cloud-canyon.webp", (t) => {
        textures.cloudCanyon = t;
      }),
      loadSvgSlot(
        FAR_RIBBONS_SPEC.svg,
        FAR_RIBBONS_SPEC.texWidth,
        FAR_RIBBONS_SPEC.texHeight,
        (t) => {
          textures.farRibbons = t;
        }
      ),
      loadSvgSlot(
        NEAR_RIBBONS_SPEC.svg,
        NEAR_RIBBONS_SPEC.texWidth,
        NEAR_RIBBONS_SPEC.texHeight,
        (t) => {
          textures.nearRibbons = t;
        }
      ),
      loadSvgSlot(
        SWALLOW_ATLAS_SVG,
        SWALLOW_ATLAS_WIDTH,
        SWALLOW_ATLAS_HEIGHT,
        (t) => {
          textures.swallowAtlas = t;
        }
      ),
      loadSvgSlot(
        PAMPAS_REEDS_SPEC.svg,
        PAMPAS_REEDS_SPEC.texWidth,
        PAMPAS_REEDS_SPEC.texHeight,
        (t) => {
          textures.pampasReeds = t;
        }
      ),
    ]);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener("webglcontextlost", handleContextLost);

    return () => {
      disposed = true;
      engineRef.current = null;
      canvas.removeEventListener("webglcontextlost", handleContextLost);

      const allTextures = [
        washiTex,
        textures.farCloud?.tex,
        textures.farRibbons?.tex,
        textures.wordmark?.tex,
        textures.spire?.tex,
        textures.frontRightCloud?.tex,
        textures.cloudCanyon?.tex,
        textures.nearRibbons?.tex,
        textures.swallowAtlas?.tex,
        textures.pampasReeds?.tex,
      ];
      for (const tex of allTextures) {
        if (tex) gl.deleteTexture(tex);
      }
      gl.bindVertexArray(null);
      if (emptyVao) gl.deleteVertexArray(emptyVao);
      if (quadVao) gl.deleteVertexArray(quadVao);
      if (quadVbo) gl.deleteBuffer(quadVbo);
      gl.deleteProgram(skyProgram);
      gl.deleteProgram(quadProgram);
      gl.deleteProgram(beaconProgram);
      gl.deleteProgram(washiProgram);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none block h-full w-full"
      style={{
        background:
          "linear-gradient(180deg, #0F233C 0%, #274868 14%, #5E7D92 28%, #ECE5CF 45%, #F3EEDB 66%, #88A1B0 100%)",
      }}
    />
  );
});

export default FukibokashiCanvas;
