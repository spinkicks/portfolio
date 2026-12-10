"use client";

import React, { useEffect, useRef } from "react";
import {
  archiveWorks,
  featuredWorks,
  identity,
  protoAwards,
  protoExperiences,
} from "../../studio/studioData";

/* ============================================================================
   TYPOGRAPHY & ARCHIVAL COTTON PALETTE TOKENS
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

const PAPER_HEX = "#F8F6F1";
const CONTENT_MAX_WIDTH_PX = 940;

/* ============================================================================
   WEBGL2 SHADERS — ANALYTIC ALPINE TOPOGRAPHIC RELIEF & ISOLINE ENGINE (B5)
   ============================================================================ */

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Single fullscreen triangle — zero vertex buffers needed
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uScroll;
uniform float uCenterHalfNorm;

// Deterministic unit-circle gradient hash (no axis-aligned value artifacts)
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  vec2 h = fract((p3.xx + p3.yz) * p3.zy);
  float angle = h.x * 6.28318530718;
  return vec2(cos(angle), sin(angle));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Quintic C2-continuous 2D gradient noise with exact analytical derivatives:
// returns vec3(value, dValue/dx, dValue/dy)
vec3 gradNoiseD(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);

  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  vec2 ga = hash22(i + vec2(0.0, 0.0));
  vec2 gb = hash22(i + vec2(1.0, 0.0));
  vec2 gc = hash22(i + vec2(0.0, 1.0));
  vec2 gd = hash22(i + vec2(1.0, 1.0));

  float va = dot(ga, f - vec2(0.0, 0.0));
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - vec2(1.0, 1.0));

  float k0 = va;
  float k1 = vb - va;
  float k2 = vc - va;
  float k3 = va - vb - vc + vd;

  float val = k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y;
  vec2 grad =
    ga +
    (gb - ga) * u.x +
    (gc - ga) * u.y +
    (ga - gb - gc + gd) * u.x * u.y +
    du * (vec2(k1, k2) + k3 * u.yx);

  return vec3(val, grad);
}

// 4-octave calm alpine heightfield with subtle ridge sculpting & exact gradient
vec3 alpineFbmD(vec2 p, float t) {
  const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);
  const mat2 ROT_INV = mat2(0.80, 0.60, -0.60, 0.80);

  // Ultra-slow tectonic/atmospheric breathing drift
  vec2 drift0 = vec2(sin(t * 0.42) * 0.038, cos(t * 0.31) * 0.028);
  vec2 drift1 = vec2(cos(t * 0.34) * 0.024, -sin(t * 0.27) * 0.020);

  // Octave 0: sweeping alpine massifs
  vec3 n0 = gradNoiseD(p * 0.84 + drift0);
  float val = n0.x * 0.60;
  vec2 grad = n0.yz * (0.60 * 0.84);

  // Octave 1: gently rounded alpine ridges & spurs (soft-abs ridge blend)
  vec2 p1 = ROT * p * 1.78 + vec2(4.3, 2.7) + drift1;
  vec3 n1 = gradNoiseD(p1);
  float rDen = sqrt(n1.x * n1.x + 0.12);
  float ridge1 = 0.64 - rDen;
  vec2 ridge1Grad = (-n1.x / rDen) * n1.yz;
  float mixVal1 = mix(n1.x, ridge1, 0.42);
  vec2 mixGrad1 = mix(n1.yz, ridge1Grad, 0.42);
  val += mixVal1 * 0.27;
  grad += (ROT_INV * mixGrad1) * (0.27 * 1.78);

  // Octave 2: secondary valley contours & shoulders
  vec2 p2 = ROT * (ROT * p) * 3.55 + vec2(11.4, 7.1) - drift1 * 0.55;
  vec3 n2 = gradNoiseD(p2);
  val += n2.x * 0.092;
  grad += (ROT_INV * (ROT_INV * n2.yz)) * (0.092 * 3.55);

  // Octave 3: fine natural geological inflection
  vec2 p3 = ROT * (ROT * (ROT * p)) * 7.1 + vec2(19.2, 13.6);
  vec3 n3 = gradNoiseD(p3);
  val += n3.x * 0.024;
  grad += (ROT_INV * (ROT_INV * (ROT_INV * n3.yz))) * (0.024 * 7.1);

  return vec3(val, grad);
}

// Complete alpine topography: gentle lateral flanking massifs + warped FBM
vec3 evalAlpineTerrain(vec2 p, float aspect, float t) {
  // Subtle single-pass domain warp for glacial valley sweep
  vec2 warpDrift = vec2(sin(t * 0.25) * 0.032, cos(t * 0.19) * 0.026);
  vec3 wx = gradNoiseD(p * 0.54 + vec2(2.1, 5.4) + warpDrift);
  vec3 wy = gradNoiseD(p * 0.54 + vec2(9.3, 1.8) - warpDrift * 0.8);

  const float WARP_AMP = 0.22;
  vec2 q = p + WARP_AMP * vec2(wx.x, wy.x);

  vec3 fbm = alpineFbmD(q, t);

  // Exact chain-rule pull-back of gradient through domain warp
  float s = WARP_AMP * 0.54;
  vec2 dqdx = vec2(1.0 + s * wx.y, s * wy.y);
  vec2 dqdy = vec2(s * wx.z, 1.0 + s * wy.z);
  vec2 gradFbmP = vec2(
    dot(fbm.yz, dqdx),
    dot(fbm.yz, dqdy)
  );

  // Sculpted asymmetric alpine flanks framing left & right outer margins
  float flankHalfSpan = max(aspect * 0.45, 0.44);
  float leftCenter = -flankHalfSpan + 0.12 * sin(p.y * 1.05 + 0.55);
  float leftCenterDy = 0.12 * 1.05 * cos(p.y * 1.05 + 0.55);
  float ul = (p.x - leftCenter) / 0.46;
  float leftWave = 0.74 + 0.26 * cos(p.y * 0.78 - 0.25);
  float leftWaveDy = -0.26 * 0.78 * sin(p.y * 0.78 - 0.25);
  float leftGauss = exp(-ul * ul);
  float leftH = 0.44 * leftWave * leftGauss;
  vec2 leftGrad = vec2(
    0.44 * leftWave * (-2.0 * ul / 0.46) * leftGauss,
    0.44 * (leftWaveDy * leftGauss + leftWave * (2.0 * ul * leftCenterDy / 0.46) * leftGauss)
  );

  float rightCenter = flankHalfSpan + 0.14 * cos(p.y * 0.92 - 0.65);
  float rightCenterDy = -0.14 * 0.92 * sin(p.y * 0.92 - 0.65);
  float ur = (p.x - rightCenter) / 0.48;
  float rightWave = 0.72 + 0.28 * sin(p.y * 0.86 + 0.75);
  float rightWaveDy = 0.28 * 0.86 * cos(p.y * 0.86 + 0.75);
  float rightGauss = exp(-ur * ur);
  float rightH = 0.46 * rightWave * rightGauss;
  vec2 rightGrad = vec2(
    0.46 * rightWave * (-2.0 * ur / 0.48) * rightGauss,
    0.46 * (rightWaveDy * rightGauss + rightWave * (2.0 * ur * rightCenterDy / 0.48) * rightGauss)
  );

  // Subtle slow vertical elevation breathing across the whole massif
  float breathe = 0.014 * sin(t * 0.55 + p.y * 0.65);
  float breatheDy = 0.014 * 0.65 * cos(t * 0.55 + p.y * 0.65);

  float h = 0.42 + fbm.x * 0.68 + leftH + rightH + breathe;
  vec2 grad = gradFbmP * 0.68 + leftGrad + rightGrad + vec2(0.0, breatheDy);

  return vec3(h, grad);
}

void main() {
  // Top-down normalized viewport coordinates (uv.y = 0 at top, 1 at bottom)
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float minResY = max(uResolution.y, 1.0);
  float aspect = uResolution.x / minResY;

  // Vertical scroll glides terrain smoothly upward as you scroll down
  const float WORLD_SCALE = 1.18;
  const float PARALLAX_RATE = 0.48;
  vec2 screenMetric = vec2((uv.x - 0.5) * aspect, uv.y - 0.5 + uScroll * PARALLAX_RATE);
  vec2 worldPos = screenMetric * WORLD_SCALE + vec2(0.14, 0.28);

  vec3 terrain = evalAlpineTerrain(worldPos, aspect, uTime);
  float h = terrain.x;
  vec2 gradWorld = terrain.yz;

  // --------------------------------------------------------------------------
  // 1. Central reading-column attenuation (outer margins lush, center spotless)
  // --------------------------------------------------------------------------
  float distFromCenter = abs(uv.x - 0.5);
  float marginMask = smoothstep(
    uCenterHalfNorm * 0.40,
    uCenterHalfNorm * 1.12,
    distFromCenter
  );
  float lineVisibility = mix(0.22, 1.0, marginMask);
  float shadeVisibility = mix(0.18, 1.0, marginMask);

  // --------------------------------------------------------------------------
  // 2. Warm archival cotton paper (#F8F6F1) + sunlit elevation relief shading
  // --------------------------------------------------------------------------
  vec3 paperBase = vec3(0.972549, 0.964706, 0.945098);     // #F8F6F1
  vec3 sunlitWarm = vec3(0.992, 0.986, 0.972);             // sunlit ivory crest
  vec3 sageStoneWash = vec3(0.892, 0.914, 0.894);          // whisper-pale sage-stone

  // NW directional cartographic illumination (Imhof-inspired subtle hillshade)
  vec3 normal = normalize(vec3(-gradWorld * 1.15, 1.0));
  vec3 sunDir = normalize(vec3(-0.62, -0.58, 0.53));
  float ndotl = dot(normal, sunDir);
  float relief = clamp((ndotl - 0.53) * 1.75, -1.0, 1.0);

  // Subtle hypsometric elevation wash along contour ridges
  float elevBand = smoothstep(0.35, 1.12, h);
  vec3 col = mix(paperBase, sageStoneWash, elevBand * 0.34 * shadeVisibility);

  // Sunlit ridge highlight & whisper-cool leeward shade
  float sunlitAmt = max(relief, 0.0) * 0.55 * shadeVisibility;
  float shadowAmt = max(-relief, 0.0) * 0.38 * shadeVisibility;
  col = mix(col, sunlitWarm, sunlitAmt);
  col = mix(col, sageStoneWash, shadowAmt);

  // Static fine archival cotton fiber grain (zero temporal sparkle)
  float grainFine = (hash12(floor(gl_FragCoord.xy)) - 0.5) * 0.008;
  float grainFiber = (hash12(floor(gl_FragCoord.xy * vec2(0.5, 1.0)) + 17.3) - 0.5) * 0.004;
  col += vec3(grainFine + grainFiber);

  // --------------------------------------------------------------------------
  // 3. Analytic fwidth-smoothed isolines (minor hairlines + major index lines)
  // --------------------------------------------------------------------------
  const float CONTOUR_FREQ = 21.5;
  float e = h * CONTOUR_FREQ;

  // Combine hardware screen-space derivatives (fwidth / dFdx / dFdy) with exact
  // analytic pixel gradient for razor-sharp isotropic anti-aliasing at any angle
  vec2 dScreen = vec2(dFdx(e), dFdy(e));
  float worldPerPx = WORLD_SCALE / minResY;
  float analyticFw = length(gradWorld) * CONTOUR_FREQ * worldPerPx;
  float fw = max(max(length(dScreen), fwidth(e) * 0.70710678), analyticFw);

  // Prevent solid ink pooling right on perfectly flat local summits/saddles
  float slopeGuard = smoothstep(0.0014, 0.0056, fw);

  // Minor intermediate hairline contour
  float minorDist = abs(fract(e + 0.5) - 0.5);
  float minorPx = minorDist / max(fw, 1e-4);
  float minorHalfW = 0.40 * uDpr;
  float minorAa = 0.92 * uDpr;
  float minorLine = (1.0 - smoothstep(minorHalfW, minorHalfW + minorAa, minorPx)) * slopeGuard;

  // Major index contour (every 5th elevation step)
  float eMajor = e * 0.2;
  float majorSigned = fract(eMajor + 0.5) - 0.5;
  float majorDist = abs(majorSigned) * 5.0;
  float majorPx = majorDist / max(fw, 1e-4);
  float majorHalfW = 0.68 * uDpr;
  float majorAa = 0.98 * uDpr;
  float majorLine = (1.0 - smoothstep(majorHalfW, majorHalfW + majorAa, majorPx)) * slopeGuard;

  // --------------------------------------------------------------------------
  // 4. Crisp perpendicular downhill elevation ticks along major index contours
  // --------------------------------------------------------------------------
  float gradMag = max(length(gradWorld), 1e-4);
  vec2 gDir = gradWorld / gradMag;
  vec2 tangent = vec2(-gDir.y, gDir.x);

  const float TICK_CELL = 0.062;
  vec2 tickCellId = floor(worldPos / TICK_CELL + 0.5);
  vec2 tickCenter = tickCellId * TICK_CELL;
  vec2 tickDelta = worldPos - tickCenter;

  float tickAlongTangentPx = abs(dot(tickDelta, tangent)) / worldPerPx;
  float tickNormalBound = abs(dot(tickDelta, gDir));
  float tickKeep = step(0.18, hash12(tickCellId + vec2(41.7, 19.3)));

  // Downhill side (majorSigned < 0), extending ~5.8 CSS px off the index line
  float downhillBand =
    step(majorSigned, 0.0) *
    smoothstep(0.40 * uDpr, 1.05 * uDpr, majorPx) *
    (1.0 - smoothstep(5.2 * uDpr, 6.4 * uDpr, majorPx));

  float tickStroke =
    (1.0 - smoothstep(0.45 * uDpr, 1.18 * uDpr, tickAlongTangentPx)) *
    step(tickNormalBound, TICK_CELL * 0.54) *
    downhillBand *
    tickKeep *
    smoothstep(0.004, 0.015, fw) *
    smoothstep(0.28, 0.80, marginMask);

  // --------------------------------------------------------------------------
  // 5. Sparse precision cartographic survey crosshairs (+) in outer margins
  // --------------------------------------------------------------------------
  const float BENCH_CELL = 0.42;
  vec2 benchId = floor(worldPos / BENCH_CELL);
  vec2 benchJitter = vec2(
    hash12(benchId + vec2(7.1, 3.3)),
    hash12(benchId + vec2(15.7, 29.1))
  );
  vec2 benchPos = (benchId + 0.24 + benchJitter * 0.52) * BENCH_CELL;
  vec2 benchPx = abs(worldPos - benchPos) / worldPerPx;
  float benchExists = step(0.38, hash12(benchId + vec2(61.2, 11.8)));
  float armLen = 4.4 * uDpr;
  float armHalfW = 0.42 * uDpr;
  float armAa = 0.85 * uDpr;
  float crossH =
    (1.0 - smoothstep(armHalfW, armHalfW + armAa, benchPx.y)) *
    (1.0 - smoothstep(armLen, armLen + armAa, benchPx.x));
  float crossV =
    (1.0 - smoothstep(armHalfW, armHalfW + armAa, benchPx.x)) *
    (1.0 - smoothstep(armLen, armLen + armAa, benchPx.y));
  float benchCross =
    max(crossH, crossV) *
    benchExists *
    smoothstep(0.64, 0.94, marginMask);

  // --------------------------------------------------------------------------
  // 6. Composite muted sage-stone ink rgba(72, 86, 76, ...)
  // --------------------------------------------------------------------------
  vec3 sageInk = vec3(72.0 / 255.0, 86.0 / 255.0, 76.0 / 255.0);
  vec3 deepSageInk = vec3(58.0 / 255.0, 72.0 / 255.0, 62.0 / 255.0);

  // Minor hairline contours at 0.135 outer -> 0.030 center
  float minorAlpha = minorLine * 0.135 * lineVisibility;
  // Major index contours at 0.225 outer -> 0.050 center
  float majorAlpha = majorLine * 0.225 * lineVisibility;
  // Crisp elevation tick accents & survey crosshairs
  float tickAlpha = tickStroke * 0.21;
  float crossAlpha = benchCross * 0.18;

  col = mix(col, sageInk, minorAlpha);
  col = mix(col, deepSageInk, max(majorAlpha, tickAlpha));
  col = mix(col, sageInk, crossAlpha);

  fragColor = vec4(col, 1.0);
}
`;

/* ============================================================================
   SHADER COMPILATION & 2D CANVAS GRACEFUL FALLBACK
   ============================================================================ */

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

function createTopoProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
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

  // Detach and delete shader objects once linked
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

function renderFallbackContours2D(
  canvas: HTMLCanvasElement,
  cssW: number,
  cssH: number,
  dpr: number,
  scrollNorm: number
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = PAPER_HEX;
  ctx.fillRect(0, 0, cssW, cssH);

  const offsetY = scrollNorm * cssH * 0.42;
  ctx.lineCap = "round";

  for (let i = -4; i < 24; i++) {
    const isMajor = i % 5 === 0;
    const baseY = i * 54 - (offsetY % 270);
    ctx.beginPath();
    for (let x = 0; x <= cssW; x += 18) {
      const nx = x / Math.max(cssW, 1);
      const y =
        baseY +
        Math.sin(nx * 5.2 + i * 0.55) * 34 +
        Math.cos(nx * 10.4 - i * 0.35) * 14;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = isMajor
      ? "rgba(58, 72, 62, 0.16)"
      : "rgba(72, 86, 76, 0.09)";
    ctx.lineWidth = isMajor ? 1.25 : 0.85;
    ctx.stroke();
  }
}

/* ============================================================================
   MAIN COMPONENT — PROTOTYPE B5: CONTINUOUS ALPINE TOPOGRAPHIC CONTOURS
   ============================================================================ */

export default function BgP5TopoContours() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const rootEl = rootRef.current;
    const canvas = canvasRef.current;
    if (!rootEl || !canvas) return;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    let disposed = false;
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isIntersecting = true;
    let isTabVisible = !document.hidden;
    let contextLost = false;
    let rafId = 0;

    let cssW = Math.max(1, window.innerWidth);
    let cssH = Math.max(1, window.innerHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let elapsedSec = 0;
    let lastFrameMs = performance.now();
    let targetScrollY = window.scrollY;
    let smoothScrollY = targetScrollY;

    let program: WebGLProgram | null = null;
    let vao: WebGLVertexArrayObject | null = null;
    let uResolutionLoc: WebGLUniformLocation | null = null;
    let uDprLoc: WebGLUniformLocation | null = null;
    let uTimeLoc: WebGLUniformLocation | null = null;
    let uScrollLoc: WebGLUniformLocation | null = null;
    let uCenterHalfNormLoc: WebGLUniformLocation | null = null;

    const initGLResources = (): boolean => {
      if (!gl || gl.isContextLost()) return false;
      program = createTopoProgram(gl);
      if (!program) return false;
      vao = gl.createVertexArray();
      uResolutionLoc = gl.getUniformLocation(program, "uResolution");
      uDprLoc = gl.getUniformLocation(program, "uDpr");
      uTimeLoc = gl.getUniformLocation(program, "uTime");
      uScrollLoc = gl.getUniformLocation(program, "uScroll");
      uCenterHalfNormLoc = gl.getUniformLocation(program, "uCenterHalfNorm");
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      return true;
    };

    let hasWebGL = gl ? initGLResources() : false;

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(1, Math.round(rect.width || window.innerWidth));
      cssH = Math.max(1, Math.round(rect.height || window.innerHeight));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelW = Math.max(1, Math.round(cssW * dpr));
      const pixelH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }
      if (gl && hasWebGL && !contextLost) {
        gl.viewport(0, 0, pixelW, pixelH);
      }
    };

    const drawFrame = () => {
      if (disposed || contextLost) return;
      const scrollNorm = smoothScrollY / Math.max(cssH, 1);

      if (gl && hasWebGL && program) {
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform2f(uResolutionLoc, canvas.width, canvas.height);
        gl.uniform1f(uDprLoc, dpr);
        gl.uniform1f(uTimeLoc, prefersReducedMotion ? 0 : elapsedSec);
        gl.uniform1f(uScrollLoc, scrollNorm);

        // Adaptive center readability column mask (keeps outer flanks crisp)
        const halfContentNorm = Math.min(
          0.41,
          (CONTENT_MAX_WIDTH_PX * 0.5) / Math.max(cssW, 1)
        );
        gl.uniform1f(uCenterHalfNormLoc, halfContentNorm);

        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else if (!gl) {
        renderFallbackContours2D(canvas, cssW, cssH, dpr, scrollNorm);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const renderSingleStaticFrame = () => {
      stopLoop();
      smoothScrollY = targetScrollY;
      drawFrame();
    };

    const tick = (now: number) => {
      rafId = 0;
      if (
        disposed ||
        contextLost ||
        !isIntersecting ||
        !isTabVisible ||
        prefersReducedMotion
      ) {
        return;
      }

      const dt = Math.min(Math.max((now - lastFrameMs) * 0.001, 0), 0.05);
      lastFrameMs = now;
      elapsedSec += dt;

      // Responsive exponential scroll damping (glides smoothly, settles swiftly)
      const diff = targetScrollY - smoothScrollY;
      if (Math.abs(diff) < 0.08) {
        smoothScrollY = targetScrollY;
      } else {
        smoothScrollY += diff * (1 - Math.exp(-18 * dt));
      }

      drawFrame();
      rafId = requestAnimationFrame(tick);
    };

    const startLoopIfActive = () => {
      if (disposed || contextLost || !isIntersecting || !isTabVisible) {
        stopLoop();
        return;
      }
      if (prefersReducedMotion) {
        renderSingleStaticFrame();
        return;
      }
      if (!rafId) {
        lastFrameMs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    // Initial synchronous size & first-frame paint (zero flash)
    syncCanvasSize();
    drawFrame();

    const handleScroll = () => {
      targetScrollY = window.scrollY;
      if (prefersReducedMotion && isIntersecting && isTabVisible && !rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          smoothScrollY = targetScrollY;
          drawFrame();
        });
      }
    };

    const handleVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible) startLoopIfActive();
      else stopLoop();
    };

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      if (prefersReducedMotion) {
        renderSingleStaticFrame();
      } else {
        startLoopIfActive();
      }
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      stopLoop();
    };

    const handleContextRestored = () => {
      contextLost = false;
      hasWebGL = initGLResources();
      syncCanvasSize();
      drawFrame();
      startLoopIfActive();
    };

    const ro = new ResizeObserver(() => {
      syncCanvasSize();
      drawFrame();
    });
    ro.observe(canvas);

    const io = new IntersectionObserver(
      (entries) => {
        isIntersecting = Boolean(entries[0]?.isIntersecting);
        if (isIntersecting) startLoopIfActive();
        else stopLoop();
      },
      { rootMargin: "120px 0px" }
    );
    io.observe(rootEl);

    window.addEventListener("scroll", handleScroll, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);
    canvas.addEventListener("webglcontextlost", handleContextLost);
    canvas.addEventListener("webglcontextrestored", handleContextRestored);

    startLoopIfActive();

    return () => {
      disposed = true;
      stopLoop();
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("scroll", handleScroll);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      reducedMotionQuery.removeEventListener(
        "change",
        handleReducedMotionChange
      );
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);

      if (gl && !gl.isContextLost()) {
        gl.bindVertexArray(null);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
      vao = null;
      program = null;
    };
  }, []);

  const compactArchive = archiveWorks.slice(0, 4);

  return (
    <div
      ref={rootRef}
      className="relative min-h-[240vh] w-full bg-[#F8F6F1] text-[#141816] selection:bg-[#2F3D34] selection:text-[#F8F6F1]"
    >
      {/* Continuous sticky 100dvh Alpine Topographic Contour backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none sticky top-0 z-0 h-[100dvh] w-full overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          className="block h-full w-full"
          style={{ backgroundColor: PAPER_HEX }}
        />
      </div>

      {/* Scrollable 3-band showcase floating cleanly over the unified cotton terrain */}
      <div className="relative z-10 -mt-[100dvh] w-full">
        {/* ================================================================
            BAND 01 — PROJECTS
           ================================================================ */}
        <section
          aria-labelledby="b5-projects-heading"
          className="mx-auto w-full max-w-[940px] px-6 pt-20 pb-16 sm:px-10 md:pt-24 md:pb-24"
        >
          {/* Quiet cartographic section header */}
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#48564C]/16 pb-5">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#5B6860] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                01 · Selected Works
              </p>
              <h1
                id="b5-projects-heading"
                className="mt-2 text-[clamp(2.55rem,4.6vw,3.9rem)] leading-[0.96] tracking-[-0.024em] text-[#141816]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Projects
              </h1>
            </div>

            <div
              className="flex items-center gap-4 text-[11px] tracking-[0.14em] text-[#637067] uppercase tabular-nums"
              style={{ fontFamily: FONT_MONO }}
            >
              <span>EL. 2,840 M</span>
              <span aria-hidden="true" className="h-3 w-px bg-[#48564C]/20" />
              <span>4 Featured</span>
            </div>
          </div>

          {/* 2×2 Architectural Plates */}
          <div className="mt-10 grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2">
            {featuredWorks.map((project, idx) => (
              <article key={project.name} className="group flex flex-col">
                <a
                  href={project.href}
                  target="_blank"
                  rel="noreferrer"
                  className="block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2F3D34]"
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[3px] border border-[#48564C]/18 bg-[#ECEAE3] shadow-[0_14px_34px_-22px_rgba(20,24,22,0.22)] transition-[border-color,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:border-[#48564C]/36 group-hover:shadow-[0_20px_44px_-20px_rgba(20,24,22,0.28)]">
                    {project.image && (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={project.image}
                          alt={project.name}
                          loading="eager"
                          decoding="sync"
                          draggable={false}
                          className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.022]"
                          style={{
                            objectPosition: project.objectPosition ?? "center",
                          }}
                        />
                      </>
                    )}
                  </div>

                  <div className="mt-3.5 flex items-baseline justify-between gap-4">
                    <h2
                      className="text-[24px] leading-[1.08] tracking-[-0.015em] text-[#141816] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[3px]"
                      style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                    >
                      {project.name}
                    </h2>
                    <span
                      className="shrink-0 text-[10.5px] tracking-[0.14em] text-[#5F6C64] uppercase tabular-nums"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      0{idx + 1} · {project.year}
                    </span>
                  </div>

                  <p
                    className="mt-1.5 text-[13.5px] leading-[1.52] text-[#454F49]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {project.line}
                  </p>
                </a>
              </article>
            ))}
          </div>

          {/* Compact Hairline Archive Ledger — lets continuous cotton terrain breathe through */}
          <div className="mt-12 border-t border-[#48564C]/16 pt-4">
            <div className="mb-2 flex items-center justify-between">
              <span
                className="text-[10.5px] tracking-[0.2em] text-[#637067] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                Archive Index
              </span>
              <span
                className="text-[10.5px] tracking-[0.14em] text-[#637067] uppercase tabular-nums"
                style={{ fontFamily: FONT_MONO }}
              >
                Systems · ML · Geospatial
              </span>
            </div>
            <ul className="divide-y divide-[#48564C]/12">
              {compactArchive.map((work) => {
                const rowInner = (
                  <div className="flex items-baseline justify-between gap-5 py-3">
                    <div className="flex min-w-0 items-baseline gap-3.5">
                      <span
                        className="shrink-0 text-[20px] leading-none tracking-[-0.014em] text-[#141816] transition-transform duration-300 group-hover:translate-x-[4px]"
                        style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                      >
                        {work.name}
                      </span>
                      <span
                        className="hidden shrink-0 text-[10.5px] tracking-[0.12em] text-[#647168] uppercase sm:inline"
                        style={{ fontFamily: FONT_MONO }}
                      >
                        {work.discipline}
                      </span>
                    </div>
                    <div className="flex min-w-0 items-baseline gap-3">
                      <span
                        className="hidden truncate text-right text-[13px] text-[#4C5650] md:inline"
                        style={{ fontFamily: FONT_SANS }}
                      >
                        {work.line}
                      </span>
                      <span
                        aria-hidden="true"
                        className="w-3.5 shrink-0 text-right text-[12px] text-[#5F6C64]"
                      >
                        {work.href ? "↗" : "·"}
                      </span>
                    </div>
                  </div>
                );

                return (
                  <li key={work.name} className="group">
                    {work.href ? (
                      <a
                        href={work.href}
                        target="_blank"
                        rel="noreferrer"
                        className="block transition-colors hover:bg-[#48564C]/[0.03]"
                      >
                        {rowInner}
                      </a>
                    ) : (
                      <div>{rowInner}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* ================================================================
            BAND 02 — EXPERIENCE
           ================================================================ */}
        <section
          aria-labelledby="b5-experience-heading"
          className="mx-auto w-full max-w-[940px] px-6 py-16 sm:px-10 md:py-24"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#48564C]/16 pb-5">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#5B6860] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                02 · Practice &amp; Research
              </p>
              <h2
                id="b5-experience-heading"
                className="mt-2 text-[clamp(2.4rem,4.4vw,3.65rem)] leading-[0.96] tracking-[-0.024em] text-[#141816]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Experience
              </h2>
            </div>

            <div
              className="flex items-center gap-4 text-[11px] tracking-[0.14em] text-[#637067] uppercase tabular-nums"
              style={{ fontFamily: FONT_MONO }}
            >
              <span>EL. 2,180 M</span>
              <span aria-hidden="true" className="h-3 w-px bg-[#48564C]/20" />
              <span>2022 — 2026</span>
            </div>
          </div>

          <ol className="mt-2 divide-y divide-[#48564C]/14 border-b border-[#48564C]/14">
            {protoExperiences.map((exp, idx) => {
              const content = (
                <div className="grid grid-cols-1 items-baseline gap-y-1.5 py-5 sm:grid-cols-[152px_1fr_auto] sm:gap-x-6">
                  <span
                    className="text-[11px] tracking-[0.12em] text-[#5F6C64] uppercase tabular-nums"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {exp.period}
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <h3
                        className="text-[23px] leading-[1.08] tracking-[-0.015em] text-[#141816] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[4px]"
                        style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                      >
                        {exp.company}
                      </h3>
                      <span
                        className="text-[12.5px] font-medium tracking-[-0.005em] text-[#4C5851]"
                        style={{ fontFamily: FONT_SANS }}
                      >
                        {exp.role}
                      </span>
                    </div>
                    <p
                      className="mt-1.5 text-[13.5px] leading-[1.52] text-[#454F49]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {exp.line}
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className="hidden text-[11px] tracking-[0.12em] text-[#647168] tabular-nums sm:inline"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {exp.href ? "↗" : `0${idx + 1}`}
                  </span>
                </div>
              );

              return (
                <li key={`${exp.company}-${exp.role}`} className="group">
                  {exp.href ? (
                    <a
                      href={exp.href}
                      target="_blank"
                      rel="noreferrer"
                      className="block transition-colors hover:bg-[#48564C]/[0.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F3D34]"
                    >
                      {content}
                    </a>
                  ) : (
                    <div>{content}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {/* ================================================================
            BAND 03 — RECOGNITION
           ================================================================ */}
        <section
          aria-labelledby="b5-recognition-heading"
          className="mx-auto w-full max-w-[940px] px-6 pt-16 pb-28 sm:px-10 md:pt-20 md:pb-36"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#48564C]/16 pb-5">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#5B6860] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                03 · Distinctions
              </p>
              <h2
                id="b5-recognition-heading"
                className="mt-2 text-[clamp(2.4rem,4.4vw,3.65rem)] leading-[0.96] tracking-[-0.024em] text-[#141816]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Recognition
              </h2>
            </div>

            <div
              className="flex items-center gap-4 text-[11px] tracking-[0.14em] text-[#637067] uppercase tabular-nums"
              style={{ fontFamily: FONT_MONO }}
            >
              <span>EL. 1,640 M</span>
              <span aria-hidden="true" className="h-3 w-px bg-[#48564C]/20" />
              <span>4 Honors</span>
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2">
            {protoAwards.map((award, idx) => (
              <article
                key={award.title}
                className="relative flex min-h-[148px] flex-col justify-between rounded-[3px] border border-[#48564C]/16 bg-[#FBF9F5]/62 p-6 backdrop-blur-[2px] transition-[border-color,background-color] duration-300 hover:border-[#48564C]/32 hover:bg-[#FBF9F5]/82"
              >
                {/* Whisper cartographic corner registration ticks */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-2.5 right-2.5 h-2 w-2 border-t border-r border-[#48564C]/28"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-2.5 left-2.5 h-2 w-2 border-b border-l border-[#48564C]/28"
                />

                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[10.5px] tracking-[0.18em] text-[#5F6C64] uppercase tabular-nums"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {award.year}
                  </span>
                  <span
                    className="text-[10px] tracking-[0.16em] text-[#707D74] uppercase tabular-nums"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    BM-0{idx + 1}
                  </span>
                </div>

                <div className="mt-5">
                  <h3
                    className="text-[23px] leading-[1.08] tracking-[-0.015em] text-[#141816]"
                    style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                  >
                    {award.title}
                  </h3>
                  <p
                    className="mt-1.5 text-[12.5px] tracking-[0.02em] text-[#4A544E]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {award.issuer}
                  </p>
                </div>
              </article>
            ))}
          </div>

          {/* Quiet Cartographic Colophon */}
          <footer className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-[#48564C]/14 pt-6 text-[11px] tracking-[0.14em] text-[#637067] uppercase">
            <span style={{ fontFamily: FONT_MONO }}>
              {identity.name} · {identity.location}
            </span>
            <span style={{ fontFamily: FONT_MONO }} className="tabular-nums">
              CONTOUR INTERVAL 20 M · ARCHIVAL RELIEF B5
            </span>
          </footer>
        </section>
      </div>
    </div>
  );
}
