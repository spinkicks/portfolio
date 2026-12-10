"use client";

import { useEffect, useRef } from "react";
import type { HeroBgProps } from "../../heroThemes/types";

/* -------------------------------------------------------------------------- */
/*                                 Constants                                  */
/* -------------------------------------------------------------------------- */

const MAX_DPR = 2;

const ASSET_URLS = {
  rearLeft: "/hero/d01/rear-cumulus-left.webp",
  rearRight: "/hero/d01/rear-cumulus-right.webp",
  fgLeft: "/hero/d01/fg-cloud-left.webp",
  fgRight: "/hero/d01/fg-cloud-right.webp",
} as const;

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
  // Top-down screen UV: (0,0) = top-left, (1,1) = bottom-right
  vUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

/**
 * Shared screen-space micro-ASCII / fine dot-matrix weave pass used identically
 * by BOTH the rear (z-0) and foreground (z-20) WebGL2 canvases so every 5px CSS
 * cell stays 100% phase-locked across depth layers.
 */
const MICRO_ASCII_WEAVE_GLSL = `
float weaveHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// 5x5 crisp micro-ASCII glyph bitmasks (row-major, inner 3x3 strokes leave crisp 1-2px air)
float sampleMicroGlyph(int tier, vec2 p) {
  int ix = int(clamp(floor(p.x), 0.0, 4.0));
  int iy = int(clamp(floor(p.y), 0.0, 4.0));
  int bit = iy * 5 + ix;
  int mask = 0;

  if (tier <= 0) {
    // '·' delicate center catchlight dot (brightest sunlit crests)
    mask = 4096;
  } else if (tier == 1) {
    // ':' fine vertical micro-colon
    mask = 131200;
  } else if (tier == 2) {
    // '-' crisp horizontal weave dash
    mask = 14336;
  } else if (tier == 3) {
    // '+' crisp woven cross-stitch
    mask = 145536;
  } else if (tier == 4) {
    // '=' double horizontal micro-weave
    mask = 459200;
  } else if (tier == 5) {
    // 'x' diagonal cross-matrix
    mask = 332096;
  } else {
    // '#' dense woven cross-hash (deep cerulean corners & shadows)
    mask = 473536;
  }

  return float((mask >> bit) & 1);
}

vec3 applyMicroAsciiWeave(vec3 col, vec2 fragCoord, float dpr, float time, float isForeground) {
  // Exact 5.0 CSS-px screen-space cell pitch locked across both canvases
  const float CELL_CSS_PX = 5.0;
  vec2 cssPos = fragCoord / max(dpr, 1.0);
  vec2 cellId = floor(cssPos / CELL_CSS_PX);
  vec2 cellUv = fract(cssPos / CELL_CSS_PX);
  vec2 subPx = cellUv * 5.0;

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float cellRand = weaveHash(cellId);

  // Subtle horizontal textile weft variation + slow organic atmospheric shimmer
  float weftWave = sin(cellId.y * 0.42 + cellId.x * 0.09 + time * 0.22) * 0.036;
  float shimmer = sin(time * 0.55 + cellRand * 6.2831853 + dot(cellId, vec2(0.07, 0.11))) * 0.020;
  float tone = clamp(luma + (cellRand - 0.5) * 0.068 + weftWave + shimmer, 0.0, 1.0);

  // Map luminance -> micro-ASCII tier (darker sky/shadows = richer weave, sunlit crests = airy dots)
  int tier = int(clamp(floor((1.0 - tone) * 6.6), 0.0, 6.0));
  float glyph = sampleMicroGlyph(tier, subPx);

  // Delicate warp/weft cell-edge micro-lattice (matches fine dot-matrix textile screen)
  float onEdgeX = step(subPx.x, 1.0);
  float onEdgeY = step(subPx.y, 1.0);
  float cornerDot = onEdgeX * onEdgeY;
  float meshLine = clamp((onEdgeX + onEdgeY) * 0.5, 0.0, 1.0);

  // Strength envelope: crisper on deep cerulean sky & blue-slate shadows, whisper-airy on sunlit ivory
  float shadowWeight = mix(1.05, 0.30, smoothstep(0.46, 0.94, luma));
  float fgScale = mix(1.0, 0.92, isForeground);
  float strength = shadowWeight * fgScale;

  // Balanced push-pull around base pigment so mean luminance stays faithful to the gouache painting
  vec3 tintLift = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.99, 0.96), smoothstep(0.45, 0.88, luma));
  vec3 tintGroove = mix(vec3(0.14, 0.31, 0.54), vec3(0.56, 0.66, 0.78), smoothstep(0.35, 0.85, luma));

  vec3 woven = col;
  // Crisp micro-ASCII glyph highlight/catchlight inside cell
  woven = mix(woven, min(col + 0.14 * tintLift, vec3(1.0)), glyph * 0.68 * strength);
  // Subtle micro-matrix groove along cell perimeter & intersection dots
  woven = mix(woven, col * mix(vec3(0.82), tintGroove + 0.30, 0.55), meshLine * 0.45 * strength);
  woven = mix(woven, col * 0.76, cornerDot * 0.36 * strength);

  // Crisp subtle pinpoint dot on bright sunlit cloud mid-highlights for authentic halftone sparkle
  float centerDot = step(1.5, subPx.x) * step(subPx.x, 3.5) * step(1.5, subPx.y) * step(subPx.y, 3.5);
  float highlightBand = smoothstep(0.64, 0.92, luma) * (1.0 - smoothstep(0.93, 1.0, luma));
  woven = mix(woven, col * 0.94, (1.0 - centerDot) * highlightBand * 0.42 * fgScale);

  return clamp(woven, 0.0, 1.0);
}
`;

const SAMPLE_CLOUD_GLSL = `
vec4 sampleCloudQuad(
  sampler2D tex,
  vec2 screenUv,
  vec4 rect,
  float opacity,
  float time,
  float phase,
  float flipX
) {
  if (opacity <= 0.001) return vec4(0.0);
  // rect = (centerX, centerY, halfW, halfH) in top-down normalized viewport space
  vec2 uv = (screenUv - rect.xy) / (rect.zw * 2.0) + 0.5;
  if (uv.x <= 0.002 || uv.x >= 0.998 || uv.y <= 0.002 || uv.y >= 0.998) {
    return vec4(0.0);
  }
  uv.x = mix(uv.x, 1.0 - uv.x, flipX);

  // Whisper-subtle organic summer breeze billow inside cloud body (zero edge distortion)
  float edgeSafe =
    smoothstep(0.02, 0.14, uv.x) * smoothstep(0.02, 0.14, 1.0 - uv.x) *
    smoothstep(0.02, 0.14, uv.y) * smoothstep(0.02, 0.14, 1.0 - uv.y);
  vec2 breeze = vec2(
    sin(uv.y * 5.2 + time * 0.26 + phase) * 0.0018,
    cos(uv.x * 4.4 - time * 0.20 + phase) * 0.0014
  ) * edgeSafe;

  vec4 s = texture(tex, clamp(uv + breeze, vec2(0.001), vec2(0.999)));
  s.a *= opacity;
  return s;
}
`;

const REAR_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uPointerY;

uniform sampler2D uRearLeftTex;
uniform sampler2D uRearRightTex;
uniform vec4 uRearLeftRect;
uniform vec4 uRearRightRect;
uniform vec2 uRearOpacities; // (left, right)

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  return vnoise(p) * 0.6667 + vnoise(p * 2.07 + vec2(13.7, 29.3)) * 0.3333;
}

${SAMPLE_CLOUD_GLSL}
${MICRO_ASCII_WEAVE_GLSL}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(uResolution.y, 1.0);

  // Luminous Studio-Ghibli cerulean-to-warm-ivory summer sky (strictly vertical-only parallax)
  float skyShiftY = uPointerY * 0.010;
  float drift = uTime * 0.0065;

  // Subtle painted upper-atmosphere air currents
  float skyStream =
    (fbm2(vec2(uv.x * 2.8 + drift, uv.y * 4.5 + skyShiftY)) - 0.5) * 0.072 +
    (vnoise(vec2(uv.x * 6.5 - drift * 1.4, uv.y * 10.0)) - 0.5) * 0.028;

  float yGrad = clamp(uv.y + skyStream * (1.0 - smoothstep(0.45, 0.9, uv.y)), 0.0, 1.0);

  vec3 cZenithDeep  = vec3(0.132, 0.335, 0.562); // Rich Studio-Ghibli summer cerulean zenith
  vec3 cCerulean    = vec3(0.215, 0.448, 0.678); // Upper summer cerulean
  vec3 cMidAzure    = vec3(0.415, 0.635, 0.812); // Luminous azure sky
  vec3 cPaleSky     = vec3(0.755, 0.858, 0.922); // Bright open center sky
  vec3 cWarmIvory   = vec3(0.962, 0.952, 0.912); // Radiant sunlit ivory horizon clearing
  vec3 cLowerMist   = vec3(0.545, 0.705, 0.835); // Cool atmospheric depth under lower clouds

  vec3 sky = cZenithDeep;
  sky = mix(sky, cCerulean,  smoothstep(0.00, 0.22, yGrad));
  sky = mix(sky, cMidAzure,  smoothstep(0.17, 0.44, yGrad));
  sky = mix(sky, cPaleSky,   smoothstep(0.36, 0.64, yGrad));
  sky = mix(sky, cWarmIvory, smoothstep(0.50, 0.78, yGrad) * 0.66);
  sky = mix(sky, cLowerMist, smoothstep(0.78, 1.00, uv.y) * 0.62);

  // Radiant sunlit radial clearing directly behind David's face & "DAVID" so dark portrait pops!
  vec2 sunCenter = vec2(0.51, 0.465 - skyShiftY * 1.1);
  vec2 sunDelta = (uv - sunCenter) * vec2(aspect * 0.54, 1.06);
  float centerGlow = exp(-dot(sunDelta, sunDelta) * 2.25);
  float zenithLight = exp(-pow((uv.x - 0.50) * 1.65, 2.0)) * (1.0 - smoothstep(0.0, 0.52, uv.y));
  sky = mix(sky, vec3(0.958, 0.964, 0.944), clamp(centerGlow * 0.62, 0.0, 0.68));
  sky = mix(sky, vec3(0.355, 0.592, 0.792), zenithLight * 0.24);

  // Richer upper-corner cerulean framing (matches reference corner depth)
  float cornerVignette = smoothstep(0.42, 1.12, length((uv - vec2(0.5, 0.54)) * vec2(1.28, 1.08)));
  sky = mix(sky, sky * vec3(0.78, 0.87, 0.96), cornerVignette * 0.42);

  // Delicate high-altitude wind-swept sky wisps (very faint painted atmosphere)
  float highWispBand = smoothstep(0.02, 0.16, uv.y) * (1.0 - smoothstep(0.28, 0.52, uv.y));
  vec2 wispCoord = vec2(uv.x * 2.4 - uv.y * 1.6 - drift * 0.8, uv.y * 9.0 + uv.x * 3.2);
  float wisp = smoothstep(0.62, 0.88, fbm2(wispCoord)) * highWispBand * 0.14;
  sky = mix(sky, vec3(0.94, 0.95, 0.96), wisp);

  // Composite rear-right cumulus + cirrus bank (0.9x vertical parallax) and rear-left towering massif (0.5x vertical parallax)
  vec4 rearRight = sampleCloudQuad(
    uRearRightTex,
    uv,
    uRearRightRect,
    uRearOpacities.y,
    uTime,
    1.7,
    0.0
  );
  vec4 rearLeft = sampleCloudQuad(
    uRearLeftTex,
    uv,
    uRearLeftRect,
    uRearOpacities.x,
    uTime,
    0.3,
    0.0
  );

  // Subtle atmospheric aerial perspective tint on rear clouds so they nestle seamlessly into the sky
  vec3 col = sky;
  if (rearRight.a > 0.001) {
    vec3 rrCol = mix(rearRight.rgb, mix(rearRight.rgb, sky, 0.07), 0.55);
    col = mix(col, rrCol, rearRight.a);
  }
  if (rearLeft.a > 0.001) {
    vec3 rlCol = mix(rearLeft.rgb, mix(rearLeft.rgb, sky, 0.06), 0.5);
    col = mix(col, rlCol, rearLeft.a);
  }

  // Apply unified screen-space micro-ASCII / fine dot-matrix weave pass
  col = applyMicroAsciiWeave(col, gl_FragCoord.xy, uDpr, uTime, 0.0);

  fragColor = vec4(col, 1.0);
}
`;

const FOREGROUND_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform float uDpr;
uniform float uTime;

uniform sampler2D uFgLeftTex;
uniform sampler2D uFgRightTex;
uniform vec4 uFgLeftRect;
uniform vec4 uFgRightRect;
uniform vec4 uFgMidLeftRect;
uniform vec4 uFgMidCenterRect;
uniform vec4 uFgMidRightRect;
uniform vec4 uFgMidFarRightRect;
uniform vec2 uFgOpacities; // (left, right)
uniform float uReveal;     // Smooth reveal multiplier

${SAMPLE_CLOUD_GLSL}
${MICRO_ASCII_WEAVE_GLSL}

vec4 blendOver(vec4 dstPremul, vec4 srcStraight) {
  return vec4(
    srcStraight.rgb * srcStraight.a + dstPremul.rgb * (1.0 - srcStraight.a),
    srcStraight.a + dstPremul.a * (1.0 - srcStraight.a)
  );
}

void main() {
  vec2 uv = vUv;
  float opL = uFgOpacities.x * uReveal;
  float opR = uFgOpacities.y * uReveal;

  // Low anchored sunlit cloud bed sealing the entire bottom viewport edge across full upward parallax & scroll
  vec4 baseLRect = vec4(uFgLeftRect.x - 0.055, uFgLeftRect.y + 0.145, uFgLeftRect.z * 1.08, uFgLeftRect.w * 0.92);
  vec4 baseRRect = vec4(uFgRightRect.x + 0.055, uFgRightRect.y + 0.145, uFgRightRect.z * 1.08, uFgRightRect.w * 0.92);
  vec4 baseCRect = vec4(0.50, uFgMidCenterRect.y + 0.082, uFgMidCenterRect.z * 1.24, uFgMidCenterRect.w * 1.16);

  vec4 baseR = sampleCloudQuad(uFgRightTex, uv, baseRRect, opR * 0.98, uTime, 5.1, 0.0);
  vec4 baseL = sampleCloudQuad(uFgLeftTex,  uv, baseLRect, opL * 0.98, uTime, 3.8, 0.0);
  vec4 baseC = sampleCloudQuad(uFgRightTex, uv, baseCRect, opR * 0.98, uTime, 6.2, 0.0);

  // Layered sunlit center-bottom cumulus pillows seamlessly cradling David's entire lower blazer & shirt edge
  vec4 midFarR = sampleCloudQuad(uFgRightTex, uv, uFgMidFarRightRect, opR, uTime, 4.4, 1.0);
  vec4 midR    = sampleCloudQuad(uFgLeftTex,  uv, uFgMidRightRect,    opL, uTime, 3.2, 0.0);
  vec4 midL    = sampleCloudQuad(uFgRightTex, uv, uFgMidLeftRect,     opR, uTime, 1.8, 0.0);

  // Hero left & right sunlit foreground pillows framing lower "D" & lower flanks of David's blazer
  vec4 fgR = sampleCloudQuad(uFgRightTex, uv, uFgRightRect, opR, uTime, 2.6, 0.0);
  vec4 fgL = sampleCloudQuad(uFgLeftTex,  uv, uFgLeftRect,  opL, uTime, 0.9, 0.0);

  // Front-center sunlit cumulus pillow tucked softly in front of the center seam for lush 3D cloud depth
  vec4 midC = sampleCloudQuad(uFgLeftTex, uv, uFgMidCenterRect, opL, uTime, 5.6, 1.0);

  // Composite rear-to-front in premultiplied space
  vec4 acc = vec4(baseR.rgb * baseR.a, baseR.a);
  acc = blendOver(acc, baseL);
  acc = blendOver(acc, baseC);
  acc = blendOver(acc, midFarR);
  acc = blendOver(acc, midR);
  acc = blendOver(acc, midL);
  acc = blendOver(acc, fgR);
  acc = blendOver(acc, fgL);
  acc = blendOver(acc, midC);

  float outA = acc.a;
  if (outA <= 0.003) {
    fragColor = vec4(0.0);
    return;
  }

  vec3 col = acc.rgb / max(outA, 0.003);

  // Subtle sunlit warm-cream brilliance lift on foreground pillows so they glow cleanly over David's dark blazer
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 warmSun = vec3(1.018, 1.008, 0.985);
  col = clamp(mix(col, col * warmSun, smoothstep(0.55, 0.95, luma) * 0.55), 0.0, 1.0);

  // Apply the EXACT SAME screen-space micro-ASCII weave pass as the rear canvas
  vec3 woven = applyMicroAsciiWeave(col, gl_FragCoord.xy, uDpr, uTime, 1.0);

  // Output premultiplied alpha for WebGL2 transparent canvas compositor
  fragColor = vec4(woven * outA, outA);
}
`;

/* -------------------------------------------------------------------------- */
/*                              WebGL2 Helpers                                */
/* -------------------------------------------------------------------------- */

interface CloudTexState {
  tex: WebGLTexture;
  aspect: number;
  loadedAt: number;
  ready: boolean;
}

interface RearPipeline {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  left: CloudTexState;
  right: CloudTexState;
  uResolution: WebGLUniformLocation | null;
  uDpr: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uPointerY: WebGLUniformLocation | null;
  uRearLeftTex: WebGLUniformLocation | null;
  uRearRightTex: WebGLUniformLocation | null;
  uRearLeftRect: WebGLUniformLocation | null;
  uRearRightRect: WebGLUniformLocation | null;
  uRearOpacities: WebGLUniformLocation | null;
}

interface ForegroundPipeline {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  left: CloudTexState;
  right: CloudTexState;
  uDpr: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uFgLeftTex: WebGLUniformLocation | null;
  uFgRightTex: WebGLUniformLocation | null;
  uFgLeftRect: WebGLUniformLocation | null;
  uFgRightRect: WebGLUniformLocation | null;
  uFgMidLeftRect: WebGLUniformLocation | null;
  uFgMidCenterRect: WebGLUniformLocation | null;
  uFgMidRightRect: WebGLUniformLocation | null;
  uFgMidFarRightRect: WebGLUniformLocation | null;
  uFgOpacities: WebGLUniformLocation | null;
  uReveal: WebGLUniformLocation | null;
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

function createPlaceholderTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  // Neutral sunlit ivory RGB with 0 alpha so bilinear filtering is always fringe-free
  const pixel = new Uint8Array([250, 247, 238, 0]);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    pixel
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function uploadCloudImage(
  gl: WebGL2RenderingContext,
  state: CloudTexState,
  img: HTMLImageElement,
  nowMs: number
) {
  if (gl.isContextLost()) return;
  gl.bindTexture(gl.TEXTURE_2D, state.tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  state.aspect =
    img.naturalWidth > 0 && img.naturalHeight > 0
      ? img.naturalWidth / img.naturalHeight
      : state.aspect;
  state.loadedAt = nowMs;
  state.ready = true;
}

function loadImage(
  url: string,
  isDisposed: () => boolean,
  onReady: (img: HTMLImageElement) => void
) {
  const img = new Image();
  img.decoding = "async";
  img.onload = () => {
    if (isDisposed()) return;
    if (typeof img.decode === "function") {
      img
        .decode()
        .then(() => {
          if (!isDisposed()) onReady(img);
        })
        .catch(() => {
          if (!isDisposed()) onReady(img);
        });
    } else {
      onReady(img);
    }
  };
  img.src = url;
}

function smoothFade(nowMs: number, loadedAt: number, durationMs = 420): number {
  if (loadedAt < 0) return 0;
  const t = Math.min(Math.max((nowMs - loadedAt) / durationMs, 0), 1);
  return t * t * (3 - 2 * t);
}

/* -------------------------------------------------------------------------- */
/*                                 Component                                  */
/* -------------------------------------------------------------------------- */

export default function HeroBgD01AsciiClouds({ paused, settled }: HeroBgProps) {
  const rearCanvasRef = useRef<HTMLCanvasElement>(null);
  const fgCanvasRef = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  const settledRef = useRef(settled);
  const wakeRef = useRef<(() => void) | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      stopRef.current?.();
    } else {
      wakeRef.current?.();
    }
  }, [paused]);

  useEffect(() => {
    settledRef.current = settled;
    if (!pausedRef.current) {
      wakeRef.current?.();
    }
  }, [settled]);

  useEffect(() => {
    const rearCanvas = rearCanvasRef.current;
    const fgCanvas = fgCanvasRef.current;
    if (!rearCanvas || !fgCanvas) return;

    let disposed = false;

    const rearGl = rearCanvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });

    const fgGl = fgCanvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });

    if (!rearGl || !fgGl) return;

    const rearProgram = createProgram(rearGl, FULLSCREEN_VS, REAR_FS);
    const fgProgram = createProgram(fgGl, FULLSCREEN_VS, FOREGROUND_FS);
    if (!rearProgram || !fgProgram) {
      if (rearProgram) rearGl.deleteProgram(rearProgram);
      if (fgProgram) fgGl.deleteProgram(fgProgram);
      return;
    }

    const rearVao = rearGl.createVertexArray();
    const fgVao = fgGl.createVertexArray();
    const rearLeftTex = createPlaceholderTexture(rearGl);
    const rearRightTex = createPlaceholderTexture(rearGl);
    const fgLeftTex = createPlaceholderTexture(fgGl);
    const fgRightTex = createPlaceholderTexture(fgGl);

    if (
      !rearVao ||
      !fgVao ||
      !rearLeftTex ||
      !rearRightTex ||
      !fgLeftTex ||
      !fgRightTex
    ) {
      if (rearVao) rearGl.deleteVertexArray(rearVao);
      if (fgVao) fgGl.deleteVertexArray(fgVao);
      if (rearLeftTex) rearGl.deleteTexture(rearLeftTex);
      if (rearRightTex) rearGl.deleteTexture(rearRightTex);
      if (fgLeftTex) fgGl.deleteTexture(fgLeftTex);
      if (fgRightTex) fgGl.deleteTexture(fgRightTex);
      rearGl.deleteProgram(rearProgram);
      fgGl.deleteProgram(fgProgram);
      return;
    }

    const rear: RearPipeline = {
      gl: rearGl,
      program: rearProgram,
      vao: rearVao,
      left: { tex: rearLeftTex, aspect: 1.1746, loadedAt: -1, ready: false },
      right: { tex: rearRightTex, aspect: 1.6633, loadedAt: -1, ready: false },
      uResolution: rearGl.getUniformLocation(rearProgram, "uResolution"),
      uDpr: rearGl.getUniformLocation(rearProgram, "uDpr"),
      uTime: rearGl.getUniformLocation(rearProgram, "uTime"),
      uPointerY: rearGl.getUniformLocation(rearProgram, "uPointerY"),
      uRearLeftTex: rearGl.getUniformLocation(rearProgram, "uRearLeftTex"),
      uRearRightTex: rearGl.getUniformLocation(rearProgram, "uRearRightTex"),
      uRearLeftRect: rearGl.getUniformLocation(rearProgram, "uRearLeftRect"),
      uRearRightRect: rearGl.getUniformLocation(rearProgram, "uRearRightRect"),
      uRearOpacities: rearGl.getUniformLocation(rearProgram, "uRearOpacities"),
    };

    const fg: ForegroundPipeline = {
      gl: fgGl,
      program: fgProgram,
      vao: fgVao,
      left: { tex: fgLeftTex, aspect: 1.9618, loadedAt: -1, ready: false },
      right: { tex: fgRightTex, aspect: 1.8986, loadedAt: -1, ready: false },
      uDpr: fgGl.getUniformLocation(fgProgram, "uDpr"),
      uTime: fgGl.getUniformLocation(fgProgram, "uTime"),
      uFgLeftTex: fgGl.getUniformLocation(fgProgram, "uFgLeftTex"),
      uFgRightTex: fgGl.getUniformLocation(fgProgram, "uFgRightTex"),
      uFgLeftRect: fgGl.getUniformLocation(fgProgram, "uFgLeftRect"),
      uFgRightRect: fgGl.getUniformLocation(fgProgram, "uFgRightRect"),
      uFgMidLeftRect: fgGl.getUniformLocation(fgProgram, "uFgMidLeftRect"),
      uFgMidCenterRect: fgGl.getUniformLocation(fgProgram, "uFgMidCenterRect"),
      uFgMidRightRect: fgGl.getUniformLocation(fgProgram, "uFgMidRightRect"),
      uFgMidFarRightRect: fgGl.getUniformLocation(
        fgProgram,
        "uFgMidFarRightRect"
      ),
      uFgOpacities: fgGl.getUniformLocation(fgProgram, "uFgOpacities"),
      uReveal: fgGl.getUniformLocation(fgProgram, "uReveal"),
    };

    // Bind static texture unit indices once per program
    rearGl.useProgram(rear.program);
    rearGl.uniform1i(rear.uRearLeftTex, 0);
    rearGl.uniform1i(rear.uRearRightTex, 1);

    fgGl.useProgram(fg.program);
    fgGl.uniform1i(fg.uFgLeftTex, 0);
    fgGl.uniform1i(fg.uFgRightTex, 1);
    fgGl.clearColor(0, 0, 0, 0);

    let cssW = Math.max(rearCanvas.clientWidth || window.innerWidth, 1);
    let cssH = Math.max(rearCanvas.clientHeight || window.innerHeight, 1);
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    const syncSizes = () => {
      cssW = Math.max(rearCanvas.clientWidth || window.innerWidth, 1);
      cssH = Math.max(rearCanvas.clientHeight || window.innerHeight, 1);
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const pw = Math.max(1, Math.round(cssW * dpr));
      const ph = Math.max(1, Math.round(cssH * dpr));

      if (rearCanvas.width !== pw || rearCanvas.height !== ph) {
        rearCanvas.width = pw;
        rearCanvas.height = ph;
        rearGl.viewport(0, 0, pw, ph);
      }
      if (fgCanvas.width !== pw || fgCanvas.height !== ph) {
        fgCanvas.width = pw;
        fgCanvas.height = ph;
        fgGl.viewport(0, 0, pw, ph);
      }
    };
    syncSizes();

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;

    const readScrollProgress = () => {
      const vh = Math.max(window.innerHeight, 1);
      return Math.min(Math.max(window.scrollY / vh, 0), 1);
    };

    let rafId = 0;
    let lastNow = 0;
    let elapsed = 0;
    // Strictly vertical-only (Y) pointer & scroll parallax state — ZERO horizontal X parallax
    let targetMy = 0;
    let curMy = 0;
    let targetScroll = reduceMotion ? 0 : readScrollProgress();
    let curScroll = targetScroll;
    let fgReveal = settledRef.current ? 1 : 0.35;

    const renderFrame = (nowMs: number) => {
      if (disposed || rearGl.isContextLost() || fgGl.isContextLost()) return;

      const aspect = cssW / Math.max(cssH, 1);
      const layoutAspect = Math.max(aspect, 1.05);
      const motionScale = reduceMotion ? 0 : 1;

      // Whisper-gentle ambient cloud breeze drift (calm, uncoupled from cursor X)
      const t = elapsed;
      const rearLeftDriftX = Math.sin(t * 0.045) * 0.008 * motionScale;
      const rearLeftDriftY = Math.cos(t * 0.036) * 0.003 * motionScale;

      const rearRightDriftX = Math.sin(t * 0.040 + 1.4) * 0.010 * motionScale;
      const rearRightDriftY = Math.sin(t * 0.032 + 0.7) * 0.0035 * motionScale;

      const fgLeftDriftX = Math.sin(t * 0.062 + 0.4) * 0.0065 * motionScale;
      const fgLeftDriftY = Math.sin(t * 0.075 + 0.2) * 0.0032 * motionScale;
      const fgLeftBreath = 1 + Math.sin(t * 0.115 + 0.6) * 0.007 * motionScale;

      const fgRightDriftX = Math.sin(t * 0.058 + 2.3) * 0.007 * motionScale;
      const fgRightDriftY = Math.cos(t * 0.072 + 1.1) * 0.0032 * motionScale;
      const fgRightBreath = 1 + Math.sin(t * 0.108 + 2.1) * 0.007 * motionScale;

      const midLeftDriftX = Math.sin(t * 0.052 + 1.1) * 0.0045 * motionScale;
      const midLeftDriftY = Math.cos(t * 0.068 + 0.8) * 0.0026 * motionScale;
      const midLeftBreath = 1 + Math.sin(t * 0.102 + 1.5) * 0.006 * motionScale;

      const midCenterDriftX = Math.sin(t * 0.056 + 2.9) * 0.0045 * motionScale;
      const midCenterDriftY = Math.sin(t * 0.064 + 2.0) * 0.0026 * motionScale;
      const midCenterBreath = 1 + Math.cos(t * 0.098 + 0.4) * 0.006 * motionScale;

      const midRightDriftX = Math.sin(t * 0.050 + 4.1) * 0.0045 * motionScale;
      const midRightDriftY = Math.cos(t * 0.066 + 3.2) * 0.0026 * motionScale;
      const midRightBreath = 1 + Math.sin(t * 0.106 + 2.8) * 0.006 * motionScale;

      const midFarRightDriftX = Math.sin(t * 0.054 + 5.0) * 0.0045 * motionScale;
      const midFarRightDriftY = Math.sin(t * 0.070 + 4.0) * 0.0026 * motionScale;
      const midFarRightBreath = 1 + Math.cos(t * 0.104 + 1.9) * 0.006 * motionScale;

      // Strictly vertical-only (Y) parallax: 0.5x (rear-left) / 0.9x (rear-right) / 2.2x (foreground)
      // Driven by vertical cursor position (clientY) + subtle vertical scroll depth separation into the wave
      const basePxY = 0.0165 * motionScale;
      const baseScrollY = 0.022 * motionScale;
      const pRearLeftY =
        -curMy * (basePxY * 0.5) - curScroll * (baseScrollY * 0.5);
      const pRearRightY =
        -curMy * (basePxY * 0.9) - curScroll * (baseScrollY * 0.9);
      const pFgY = -curMy * (basePxY * 2.2) - curScroll * (baseScrollY * 2.2);

      // Rear-left towering Studio-Ghibli cumulus massif behind "D" & "A"
      const rlH = 0.88;
      const rlW = (rlH * rear.left.aspect) / layoutAspect;
      const rlCx = 0.195 + rearLeftDriftX;
      const rlCy = 0.505 + rearLeftDriftY + pRearLeftY;

      // Rear-right billowing cumulus bank + diagonal upper cirrus behind "I" & "D"
      const rrH = 0.87;
      const rrW = (rrH * rear.right.aspect) / layoutAspect;
      const rrCx = 0.768 + rearRightDriftX;
      const rrCy = 0.462 + rearRightDriftY + pRearRightY;

      // Foreground-left sunlit cream pillow curling IN FRONT OF bottom-left "D" & lower left blazer
      const flH = 0.618 * fgLeftBreath;
      const flW = (flH * fg.left.aspect) / layoutAspect;
      const flCx = 0.232 + fgLeftDriftX;
      const flCy = 0.794 + fgLeftDriftY + pFgY;

      // Foreground-right sunlit cream pillow curling IN FRONT OF bottom-right "D" & lower right blazer
      const frH = 0.626 * fgRightBreath;
      const frW = (frH * fg.right.aspect) / layoutAspect;
      const frCx = 0.768 + fgRightDriftX;
      const frCy = 0.786 + fgRightDriftY + pFgY;

      // Aspect-safe dome-anchored center-bottom sunlit billows covering 100% of David's bottom blazer & shirt edge
      // across x = 22%..78% (cresting organically around y = 77%..81% at rest, safely above cutoff across full Y parallax)
      const mlH = 0.432 * midLeftBreath;
      const mlW = (mlH * fg.right.aspect) / layoutAspect;
      const mlCx = 0.442 - (0.66 - 0.5) * mlW + midLeftDriftX;
      const mlCy = 0.964 + midLeftDriftY + pFgY;

      const mcH = 0.428 * midCenterBreath;
      const mcW = (mcH * fg.left.aspect) / layoutAspect;
      const mcCx = 0.53 - (0.65 - 0.5) * mcW + midCenterDriftX;
      const mcCy = 0.968 + midCenterDriftY + pFgY;

      const mrH = 0.426 * midRightBreath;
      const mrW = (mrH * fg.left.aspect) / layoutAspect;
      const mrCx = 0.622 - (0.35 - 0.5) * mrW + midRightDriftX;
      const mrCy = 0.962 + midRightDriftY + pFgY;

      const mfrH = 0.42 * midFarRightBreath;
      const mfrW = (mfrH * fg.right.aspect) / layoutAspect;
      const mfrCx = 0.71 - (0.34 - 0.5) * mfrW + midFarRightDriftX;
      const mfrCy = 0.96 + midFarRightDriftY + pFgY;

      const rearLeftOp = smoothFade(nowMs, rear.left.loadedAt);
      const rearRightOp = smoothFade(nowMs, rear.right.loadedAt);
      const fgLeftOp = smoothFade(nowMs, fg.left.loadedAt);
      const fgRightOp = smoothFade(nowMs, fg.right.loadedAt);

      // --- Pass 1: Rear Sky + Rear Cumulus Clouds + Screen-Space Micro-ASCII Weave (z-0) ---
      rearGl.useProgram(rear.program);
      rearGl.bindVertexArray(rear.vao);
      rearGl.uniform2f(rear.uResolution, rearCanvas.width, rearCanvas.height);
      rearGl.uniform1f(rear.uDpr, dpr);
      rearGl.uniform1f(rear.uTime, t);
      rearGl.uniform1f(
        rear.uPointerY,
        (curMy + curScroll * 0.35) * motionScale
      );
      rearGl.uniform4f(rear.uRearLeftRect, rlCx, rlCy, rlW * 0.5, rlH * 0.5);
      rearGl.uniform4f(rear.uRearRightRect, rrCx, rrCy, rrW * 0.5, rrH * 0.5);
      rearGl.uniform2f(rear.uRearOpacities, rearLeftOp, rearRightOp);

      rearGl.activeTexture(rearGl.TEXTURE0);
      rearGl.bindTexture(rearGl.TEXTURE_2D, rear.left.tex);
      rearGl.activeTexture(rearGl.TEXTURE1);
      rearGl.bindTexture(rearGl.TEXTURE_2D, rear.right.tex);
      rearGl.drawArrays(rearGl.TRIANGLES, 0, 3);

      // --- Pass 2: Foreground Sunlit Cumulus Pillows + Identical Micro-ASCII Weave (z-20) ---
      fgGl.useProgram(fg.program);
      fgGl.bindVertexArray(fg.vao);
      fgGl.clear(fgGl.COLOR_BUFFER_BIT);
      fgGl.uniform1f(fg.uDpr, dpr);
      fgGl.uniform1f(fg.uTime, t);
      fgGl.uniform4f(fg.uFgLeftRect, flCx, flCy, flW * 0.5, flH * 0.5);
      fgGl.uniform4f(fg.uFgRightRect, frCx, frCy, frW * 0.5, frH * 0.5);
      fgGl.uniform4f(fg.uFgMidLeftRect, mlCx, mlCy, mlW * 0.5, mlH * 0.5);
      fgGl.uniform4f(fg.uFgMidCenterRect, mcCx, mcCy, mcW * 0.5, mcH * 0.5);
      fgGl.uniform4f(fg.uFgMidRightRect, mrCx, mrCy, mrW * 0.5, mrH * 0.5);
      fgGl.uniform4f(
        fg.uFgMidFarRightRect,
        mfrCx,
        mfrCy,
        mfrW * 0.5,
        mfrH * 0.5
      );
      fgGl.uniform2f(fg.uFgOpacities, fgLeftOp, fgRightOp);
      fgGl.uniform1f(fg.uReveal, fgReveal);

      fgGl.activeTexture(fgGl.TEXTURE0);
      fgGl.bindTexture(fgGl.TEXTURE_2D, fg.left.tex);
      fgGl.activeTexture(fgGl.TEXTURE1);
      fgGl.bindTexture(fgGl.TEXTURE_2D, fg.right.tex);
      fgGl.drawArrays(fgGl.TRIANGLES, 0, 3);
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastNow = 0;
    };

    const tick = (nowMs: number) => {
      rafId = 0;
      if (disposed || pausedRef.current) {
        lastNow = 0;
        return;
      }

      const dt =
        lastNow === 0
          ? 1 / 60
          : Math.min(Math.max((nowMs - lastNow) * 0.001, 0.001), 0.05);
      lastNow = nowMs;

      if (!reduceMotion) {
        elapsed += dt;
      }

      const smooth = 1 - Math.exp(-dt * 6.5);
      curMy += (targetMy - curMy) * smooth;

      const scrollSmooth = 1 - Math.exp(-dt * 9.0);
      curScroll += (targetScroll - curScroll) * scrollSmooth;

      const targetReveal = settledRef.current ? 1 : 0.45;
      fgReveal += (targetReveal - fgReveal) * (1 - Math.exp(-dt * 3.8));
      if (Math.abs(targetReveal - fgReveal) < 0.002) {
        fgReveal = targetReveal;
      }

      renderFrame(nowMs);

      const fadesPending =
        (rear.left.ready && nowMs - rear.left.loadedAt < 460) ||
        (rear.right.ready && nowMs - rear.right.loadedAt < 460) ||
        (fg.left.ready && nowMs - fg.left.loadedAt < 460) ||
        (fg.right.ready && nowMs - fg.right.loadedAt < 460) ||
        Math.abs(targetReveal - fgReveal) >= 0.002;

      if (!reduceMotion || fadesPending) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const wake = () => {
      if (disposed || pausedRef.current || rafId) return;
      lastNow = 0;
      rafId = requestAnimationFrame(tick);
    };
    wakeRef.current = wake;
    stopRef.current = stopLoop;

    // Async decode & upload all 4 isolated straight-alpha cumulus cutouts
    const isDisposed = () => disposed;
    loadImage(ASSET_URLS.rearLeft, isDisposed, (img) => {
      uploadCloudImage(rearGl, rear.left, img, performance.now());
      wake();
    });
    loadImage(ASSET_URLS.rearRight, isDisposed, (img) => {
      uploadCloudImage(rearGl, rear.right, img, performance.now());
      wake();
    });
    loadImage(ASSET_URLS.fgLeft, isDisposed, (img) => {
      uploadCloudImage(fgGl, fg.left, img, performance.now());
      wake();
    });
    loadImage(ASSET_URLS.fgRight, isDisposed, (img) => {
      uploadCloudImage(fgGl, fg.right, img, performance.now());
      wake();
    });

    const onPointerMove = (e: PointerEvent) => {
      if (pausedRef.current || reduceMotion) return;
      const vh = Math.max(window.innerHeight, 1);
      // Strictly vertical-only Y parallax (clientX intentionally ignored)
      targetMy = Math.min(Math.max(e.clientY / vh - 0.5, -0.5), 0.5);
      wake();
    };

    const onPointerLeave = () => {
      targetMy = 0;
      wake();
    };

    const onScroll = () => {
      if (pausedRef.current || reduceMotion) return;
      targetScroll = readScrollProgress();
      wake();
    };

    const onResize = () => {
      syncSizes();
      targetScroll = reduceMotion ? 0 : readScrollProgress();
      if (!pausedRef.current) {
        renderFrame(performance.now());
        wake();
      }
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      if (reduceMotion) {
        targetMy = 0;
        curMy = 0;
        targetScroll = 0;
        curScroll = 0;
        renderFrame(performance.now());
      } else {
        targetScroll = readScrollProgress();
        wake();
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      stopLoop();
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onResize);
      ro.observe(rearCanvas);
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);
    rearCanvas.addEventListener("webglcontextlost", onContextLost);
    fgCanvas.addEventListener("webglcontextlost", onContextLost);

    if (!pausedRef.current) {
      renderFrame(performance.now());
      wake();
    }

    return () => {
      disposed = true;
      wakeRef.current = null;
      stopRef.current = null;
      stopLoop();

      ro?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
      rearCanvas.removeEventListener("webglcontextlost", onContextLost);
      fgCanvas.removeEventListener("webglcontextlost", onContextLost);

      rearGl.deleteTexture(rear.left.tex);
      rearGl.deleteTexture(rear.right.tex);
      rearGl.deleteVertexArray(rear.vao);
      rearGl.deleteProgram(rear.program);

      fgGl.deleteTexture(fg.left.tex);
      fgGl.deleteTexture(fg.right.tex);
      fgGl.deleteVertexArray(fg.vao);
      fgGl.deleteProgram(fg.program);
    };
  }, []);

  return (
    <>
      <canvas
        ref={rearCanvasRef}
        aria-hidden="true"
        data-hero-layer="d01-rear"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full"
      />
      <canvas
        ref={fgCanvasRef}
        aria-hidden="true"
        data-hero-layer="d01-foreground"
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      />
    </>
  );
}
