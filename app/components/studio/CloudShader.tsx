"use client";

import React, { useEffect, useRef } from "react";
import {
  detectGpuTierFromContext,
  getClientGpuTier,
  type GpuTier,
} from "./gpuTier";
import { lazySoftwareBitmap } from "./softwareCanvasBitmapLazy";
import { loopProbe } from "./core/perfProbe";
import { refreshScrollOffset, scrollOffsetAt } from "./core/scrollOffset";
import { layerEnabled, nullDraw } from "./core/testHooks";
import { frameDt, layerNull } from "./core/testHooksCore";

export type CloudShaderProps = {
  className?: string;
  children?: React.ReactNode;
  /** Animation speed multiplier. 1 = default drift. */
  speed?: number;
  /** Number of clouds (1-6). */
  count?: number;
  /** Cloud tint color (hex or rgb string). */
  cloudColor?: string;
  /** Sky color at the top (hex or rgb string). */
  skyTopColor?: string;
  /** Sky color at the bottom (hex or rgb string). */
  skyBottomColor?: string;
  /** Uniform cloud size multiplier. 1 = default envelope size; ~0.68 = airier smaller clouds. */
  scale?: number;
  /** Pause WebGL rendering at 0% CPU/GPU when false. Defaults to true. */
  active?: boolean;
  /** Composite clouds, cirrus, and sun glow with alpha over the backdrop instead of painting an opaque sky. */
  transparent?: boolean;
  /** Softly feather the bottom horizon band to transparent so the sky blends cleanly into lower layers. */
  horizonFade?: boolean;
  /** Volumetric framebuffer resolution scale relative to CSS pixels (default 0.75). */
  renderScale?: number;
  /** Initial simulation time offset in seconds so callers can frame the opening cloud layout. */
  initialTime?: number;
  /** Hard-pause once window.scrollY >= window.innerHeight * maxScrollVh (default 1; pass Infinity for below-the-fold usage). */
  maxScrollVh?: number;
};

type KHRParallelShaderCompile = {
  COMPLETION_STATUS_KHR: number;
};

const CLOUD_MIN_INTERVAL_MS = 32;
const CLOUD_LOW_INTERVAL_MS = 48;

const CLOUD_LAYERS = [
  { minCount: 5.5, spd: 0.006, phase: 0.1, y: 0.84, rx: 0.2, ry: 0.1, seed: 43.7, dist: 1.0 },
  { minCount: 4.5, spd: 0.008, phase: 0.62, y: 0.73, rx: 0.24, ry: 0.12, seed: 71.3, dist: 0.85 },
  { minCount: 3.5, spd: 0.011, phase: 0.33, y: 0.6, rx: 0.34, ry: 0.16, seed: 17.3, dist: 0.55 },
  { minCount: 2.5, spd: 0.013, phase: 0.8, y: 0.47, rx: 0.3, ry: 0.15, seed: 29.9, dist: 0.45 },
  { minCount: 1.5, spd: 0.016, phase: 0.05, y: 0.35, rx: 0.46, ry: 0.2, seed: 91.1, dist: 0.15 },
  { minCount: 0.0, spd: 0.02, phase: 0.48, y: 0.2, rx: 0.56, ry: 0.24, seed: 57.2, dist: 0.0 },
] as const;

const HORIZON_FADE_MASK =
  "linear-gradient(to top, rgba(0,0,0,0) 0%, rgba(0,0,0,0.156) 3.5%, rgba(0,0,0,0.5) 7%, rgba(0,0,0,0.844) 10.5%, rgba(0,0,0,1) 14%, rgba(0,0,0,1) 100%)";

// The same ramp as HORIZON_FADE_MASK, drawn as a last pass that multiplies the bottom 14 % of the finished picture
// (colour and alpha). With it in the canvas the CSS mask can go: the compositor draws a masked canvas through an
// offscreen surface on every frame of the page. Measured on a 120 Hz display at a slow scroll through the Hero:
// 2-14 % of frames over 12 ms with the mask, none without.
const FADE_FRAG = `
precision mediump float;
varying vec2 v_uv;
void main() {
  float y = v_uv.y * 28.5714;
  float a = y < 1.0 ? y * 0.156 : y < 3.0 ? 0.156 + (y - 1.0) * 0.344 : min(1.0, 0.844 + (y - 3.0) * 0.156);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const SKY_FRAG = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_cloud;
uniform vec3 u_skyTop;
uniform vec3 u_skyBottom;
uniform float u_transparent;

const mat2 R = mat2(0.80, 0.60, -0.60, 0.80);

float hash(vec2 p) {
  vec2 q = mod(p, 289.0);
  return fract(sin(dot(q, vec2(41.31, 289.17))) * 26737.367);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * vnoise(p);
    p = R * p * 2.03 + 19.19;
    amp *= 0.5;
  }
  return sum;
}

vec4 compositeOver(vec4 dst, vec3 srcCol, float srcAlpha) {
  float a = clamp(srcAlpha, 0.0, 1.0);
  return vec4(srcCol * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a));
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2(v_uv.x * aspect, v_uv.y);
  float t = u_time;

  vec3 sky = mix(u_skyBottom, u_skyTop, v_uv.y);
  vec3 baseSky = mix(sky, u_skyBottom * 1.06, smoothstep(0.35, 0.0, v_uv.y) * 0.5);

  vec2 sunPos = vec2(aspect * 0.78, 0.92);
  float sunDist = length(p - sunPos);
  float sunStrength = exp(-sunDist * sunDist * 5.0) * 0.28;
  vec3 sunTint = vec3(1.0, 0.95, 0.82);

  vec4 layer;
  if (u_transparent > 0.5) {
    float sunAlpha = clamp(sunStrength * 0.85, 0.0, 1.0);
    layer = vec4(sunTint * sunAlpha, sunAlpha);
  } else {
    layer = vec4(baseSky + sunTint * sunStrength, 1.0);
  }

  float cirrusBand = smoothstep(0.55, 0.8, v_uv.y) * (1.0 - smoothstep(0.9, 1.0, v_uv.y));
  if (cirrusBand > 0.01) {
    float streak = fbm(vec2(p.x * 1.6 - t * 0.006, p.y * 12.0));
    float wisp = smoothstep(0.52, 0.78, streak) * cirrusBand;
    layer = compositeOver(layer, u_cloud * 0.98, wisp * 0.35);
  }

  gl_FragColor = layer;
}
`;

const SINGLE_CLOUD_FRAG = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_cloud;
uniform vec3 u_skyTop;
uniform vec3 u_skyBottom;
uniform vec4 u_cloudGeom; // x: cx, y: cy, z: srX, w: srY
uniform vec2 u_cloudMeta; // x: seed, y: dist

const mat2 R = mat2(0.80, 0.60, -0.60, 0.80);

float hash(vec2 p) {
  vec2 q = mod(p, 289.0);
  return fract(sin(dot(q, vec2(41.31, 289.17))) * 26737.367);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * vnoise(p);
    p = R * p * 2.03 + 19.19;
    amp *= 0.5;
  }
  return sum;
}

float billow(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * (1.0 - abs(2.0 * vnoise(p) - 1.0));
    p = R * p * 2.11 + 13.37;
    amp *= 0.5;
  }
  return sum;
}

float fbm3(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    sum += amp * vnoise(p);
    p = R * p * 2.03 + 19.19;
    amp *= 0.5;
  }
  return sum;
}

float billow3(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    sum += amp * (1.0 - abs(2.0 * vnoise(p) - 1.0));
    p = R * p * 2.11 + 13.37;
    amp *= 0.5;
  }
  return sum;
}

float cloudDensity(vec2 p, vec2 c, vec2 r, float seed, float t) {
  vec2 q = p - c;
  float ry = q.y > 0.0 ? r.y : r.y * 0.42;
  float env = 1.0 - length(vec2(q.x / r.x, q.y / ry));
  if (env < -0.35) return 0.0;

  vec2 dp = q * (2.4 / r.x) + seed;
  dp += 0.6 * vec2(
    fbm(dp * 1.4 + t * 0.04),
    fbm(dp * 1.4 + 7.7 - t * 0.03)
  );
  float detail = billow(dp * 1.6);

  return env + (detail - 0.62) * 0.62;
}

// Leaner 3-octave self-shadow sample cuts cloud fragment ALU ~35% with identical lighting
float cloudShadowDensity(vec2 p, vec2 c, vec2 r, float seed, float t) {
  vec2 q = p - c;
  float ry = q.y > 0.0 ? r.y : r.y * 0.42;
  float env = 1.0 - length(vec2(q.x / r.x, q.y / ry));
  if (env < -0.35) return 0.0;

  vec2 dp = q * (2.4 / r.x) + seed;
  dp += 0.6 * vec2(
    fbm3(dp * 1.4 + t * 0.04),
    fbm3(dp * 1.4 + 7.7 - t * 0.03)
  );
  float detail = billow3(dp * 1.6);

  return env + (detail - 0.62) * 0.62;
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2(v_uv.x * aspect, v_uv.y);
  vec2 c = u_cloudGeom.xy;
  vec2 r = u_cloudGeom.zw;
  float seed = u_cloudMeta.x;
  float dist = u_cloudMeta.y;

  float d = cloudDensity(p, c, r, seed, u_time);
  if (d < 0.02) discard;

  float dUp = cloudShadowDensity(p + vec2(0.0, r.y * 0.55), c, r, seed, u_time);
  float occl = clamp((dUp - d) * 1.1 + d * 0.55, 0.0, 1.0);

  vec3 sky = mix(u_skyBottom, u_skyTop, v_uv.y);
  vec3 lit = u_cloud * 1.04;
  vec3 shadow = mix(u_cloud * 0.60, sky, 0.38);
  vec3 cloudCol = mix(lit, shadow, occl * 0.85);

  float alpha = smoothstep(0.02, 0.38, d);
  float rim = smoothstep(0.02, 0.14, d) * (1.0 - smoothstep(0.14, 0.40, d));
  cloudCol += rim * 0.10;

  cloudCol = mix(cloudCol, sky, dist * 0.35);
  alpha *= mix(1.0, 0.8, dist);

  float a = clamp(alpha, 0.0, 1.0);
  gl_FragColor = vec4(cloudCol * a, a);
}
`;

function joinClasses(...values: Array<string | undefined | null | false>): string {
  return values.filter(Boolean).join(" ");
}

function parseHex(color: string): [number, number, number] {
  const value = color.trim();
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16) / 255,
        parseInt(hex[1] + hex[1], 16) / 255,
        parseInt(hex[2] + hex[2], 16) / 255,
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
      ];
    }
  }
  const rgb = value.match(/[\d.]+/g);
  if (rgb && rgb.length >= 3) {
    return [Number(rgb[0]) / 255, Number(rgb[1]) / 255, Number(rgb[2]) / 255];
  }
  return [0.95, 0.95, 0.95];
}

function rgbTupleToRgba(rgb: readonly [number, number, number], alpha: number): string {
  const r = Math.round(Math.max(0, Math.min(255, rgb[0] * 255)));
  const g = Math.round(Math.max(0, Math.min(255, rgb[1] * 255)));
  const b = Math.round(Math.max(0, Math.min(255, rgb[2] * 255)));
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function mixRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

const SOFTWARE_CLOUD_URLS = [
  "/monolith/cloud-puff-a.webp",
  "/monolith/cloud-puff-b.webp",
  "/monolith/cloud-wisp-c.webp",
] as const;

let softwareCloudImages: HTMLImageElement[] | null = null;
const softwareCloudListeners = new Set<() => void>();

function ensureSoftwareCloudSprites(onLoad: () => void): () => void {
  softwareCloudListeners.add(onLoad);
  if (!softwareCloudImages && typeof window !== "undefined") {
    softwareCloudImages = SOFTWARE_CLOUD_URLS.map((src) => {
      const img = new window.Image();
      img.decoding = "async";
      img.onload = () => {
        softwareCloudListeners.forEach((cb) => cb());
      };
      img.src = src;
      return img;
    });
  }
  return () => {
    softwareCloudListeners.delete(onLoad);
  };
}

function drawSoftwareCloudLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  simTime: number,
  params: {
    count: number;
    cloud: [number, number, number];
    skyTop: [number, number, number];
    skyBottom: [number, number, number];
    scale: number;
    transparent: boolean;
    horizonFade: boolean;
  },
) {
  const aspect = w / Math.max(h, 1);
  ctx.clearRect(0, 0, w, h);

  if (!params.transparent) {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, rgbTupleToRgba(params.skyTop, 1));
    skyGrad.addColorStop(0.7, rgbTupleToRgba(params.skyBottom, 1));
    skyGrad.addColorStop(
      1,
      rgbTupleToRgba(
        [
          Math.min(1, params.skyBottom[0] * 1.03),
          Math.min(1, params.skyBottom[1] * 1.03),
          Math.min(1, params.skyBottom[2] * 1.03),
        ],
        1,
      ),
    );
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);
  }

  // Soft sun glow at upper right matching shader (aspect * 0.78, yUv = 0.92 -> y = 0.08*h)
  const sunX = w * 0.78;
  const sunY = h * 0.08;
  const sunR = Math.max(w, h) * 0.42;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
  sunGrad.addColorStop(0, "rgba(255, 242, 209, 0.24)");
  sunGrad.addColorStop(0.45, "rgba(255, 242, 209, 0.09)");
  sunGrad.addColorStop(1, "rgba(255, 242, 209, 0)");
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle high cirrus streaks
  const cirrusColor = rgbTupleToRgba(params.cloud, 0.12);
  ctx.fillStyle = cirrusColor;
  for (let s = 0; s < 3; s++) {
    const sy = h * (0.12 + s * 0.08);
    const sx = w * (0.14 + s * 0.24);
    const sw = w * (0.34 - s * 0.05);
    ctx.beginPath();
    ctx.ellipse(sx, sy, sw * 0.5, Math.max(2, h * 0.015), -0.02, 0, Math.PI * 2);
    ctx.fill();
  }

  const loadedSprites =
    softwareCloudImages?.filter((img) => img.complete && img.naturalWidth > 0) ??
    [];

  // Draw top 4 soft cumulus clouds matching shader coordinates (WebGL y=0 is bottom, Canvas y=0 is top)
  const litCol: [number, number, number] = [
    Math.min(1, params.cloud[0] * 1.03),
    Math.min(1, params.cloud[1] * 1.03),
    Math.min(1, params.cloud[2] * 1.03),
  ];
  const shadowTint: [number, number, number] = [
    params.cloud[0] * 0.65,
    params.cloud[1] * 0.65,
    params.cloud[2] * 0.65,
  ];
  const maxClouds = Math.min(params.count, 4);

  const drawCloudPuff = (
    cxPx: number,
    cyPx: number,
    rxPx: number,
    ryPx: number,
    col: readonly [number, number, number],
    alpha: number,
  ) => {
    const rMax = Math.max(rxPx, ryPx, 1);
    ctx.save();
    ctx.translate(cxPx, cyPx);
    ctx.scale(rxPx / rMax, ryPx / rMax);
    const g = ctx.createRadialGradient(0, -rMax * 0.12, rMax * 0.12, 0, 0, rMax);
    g.addColorStop(0, rgbTupleToRgba(col, alpha));
    g.addColorStop(0.58, rgbTupleToRgba(col, alpha * 0.64));
    g.addColorStop(1, rgbTupleToRgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rMax, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  let drawn = 0;
  for (let i = 0; i < CLOUD_LAYERS.length && drawn < maxClouds; i++) {
    const layer = CLOUD_LAYERS[i];
    if (params.count <= layer.minCount) continue;

    const srX = layer.rx * params.scale;
    const srY = layer.ry * params.scale;
    const raw = simTime * layer.spd + layer.phase;
    const frac = raw - Math.floor(raw);
    const cxNorm = (-srX - 0.25 + (aspect + srX * 2 + 0.5) * frac) / Math.max(aspect, 0.01);
    const cyNorm =
      1 - (layer.y + Math.sin(simTime * 0.05 + layer.phase * 6.2831) * 0.012);

    const cx = cxNorm * w;
    const cy = cyNorm * h;
    const rx = (srX / Math.max(aspect, 0.01)) * w;
    const ry = srY * h;
    const layerAlpha = (1 - layer.dist * 0.2) * 0.88;

    const sprite =
      loadedSprites.length > 0
        ? loadedSprites[drawn % loadedSprites.length]
        : null;
    if (sprite) {
      const spriteAspect = sprite.naturalWidth / Math.max(sprite.naturalHeight, 1);
      const drawW = rx * 2.25;
      const drawH = drawW / Math.max(spriteAspect, 0.5);
      ctx.save();
      ctx.globalAlpha = layerAlpha;
      ctx.drawImage(sprite, cx - drawW * 0.5, cy - drawH * 0.55, drawW, drawH);
      ctx.restore();
    } else {
      const skyAt = mixRgb(params.skyBottom, params.skyTop, Math.max(0, Math.min(1, 1 - cyNorm)));
      const shadowCol = mixRgb(mixRgb(shadowTint, skyAt, 0.42), skyAt, layer.dist * 0.32);
      const sunlitCol = mixRgb(litCol, skyAt, layer.dist * 0.35);

      // Instant soft cumulus fallback before cloud WebP images finish decoding
      drawCloudPuff(cx, cy + ry * 0.16, rx * 0.96, ry * 0.44, shadowCol, layerAlpha * 0.82);
      drawCloudPuff(cx - rx * 0.42, cy - ry * 0.06, rx * 0.52, ry * 0.58, sunlitCol, layerAlpha * 0.85);
      drawCloudPuff(cx + rx * 0.36, cy - ry * 0.02, rx * 0.48, ry * 0.54, sunlitCol, layerAlpha * 0.82);
      drawCloudPuff(cx - rx * 0.04, cy - ry * 0.24, rx * 0.62, ry * 0.72, sunlitCol, layerAlpha * 0.96);
    }
    drawn++;
  }

  if (params.horizonFade) {
    ctx.globalCompositeOperation = "destination-in";
    const fadeGrad = ctx.createLinearGradient(0, h * 0.86, 0, h);
    fadeGrad.addColorStop(0, "rgba(0, 0, 0, 1)");
    fadeGrad.addColorStop(0.5, "rgba(0, 0, 0, 0.5)");
    fadeGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = fadeGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
  }
}

type PendingProgram = {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
};

type ShaderResources = {
  skyProgram: WebGLProgram;
  cloudProgram: WebGLProgram;
  /** Null when it failed to link: the CSS mask then stays in charge of the fade. */
  fadeProgram: WebGLProgram | null;
  buffer: WebGLBuffer;
  skyLoc: {
    res: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    cloud: WebGLUniformLocation | null;
    skyTop: WebGLUniformLocation | null;
    skyBottom: WebGLUniformLocation | null;
    transparent: WebGLUniformLocation | null;
  };
  cloudLoc: {
    res: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    cloud: WebGLUniformLocation | null;
    skyTop: WebGLUniformLocation | null;
    skyBottom: WebGLUniformLocation | null;
    cloudGeom: WebGLUniformLocation | null;
    cloudMeta: WebGLUniformLocation | null;
  };
};

function startProgramLink(
  gl: WebGLRenderingContext,
  fragSource: string,
): PendingProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.shaderSource(vs, VERT);
  gl.compileShader(vs);
  gl.shaderSource(fs, fragSource);
  gl.compileShader(fs);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, "a_pos");
  gl.linkProgram(program);
  return { program, vs, fs };
}

function deletePendingProgram(
  gl: WebGLRenderingContext,
  pending: PendingProgram | null,
): void {
  if (!pending) return;
  gl.deleteShader(pending.vs);
  gl.deleteShader(pending.fs);
  gl.deleteProgram(pending.program);
}

function finalizeLinkedResources(
  gl: WebGLRenderingContext,
  skyPending: PendingProgram,
  cloudPending: PendingProgram,
  fadePending: PendingProgram | null,
): ShaderResources | null {
  const skyOk = gl.getProgramParameter(skyPending.program, gl.LINK_STATUS);
  const cloudOk = gl.getProgramParameter(cloudPending.program, gl.LINK_STATUS);
  gl.deleteShader(skyPending.vs);
  gl.deleteShader(skyPending.fs);
  gl.deleteShader(cloudPending.vs);
  gl.deleteShader(cloudPending.fs);

  let fadeProgram: WebGLProgram | null = null;
  if (fadePending) {
    gl.deleteShader(fadePending.vs);
    gl.deleteShader(fadePending.fs);
    if (gl.getProgramParameter(fadePending.program, gl.LINK_STATUS)) {
      fadeProgram = fadePending.program;
    } else {
      gl.deleteProgram(fadePending.program);
    }
  }

  if (!skyOk || !cloudOk) {
    gl.deleteProgram(skyPending.program);
    gl.deleteProgram(cloudPending.program);
    if (fadeProgram) gl.deleteProgram(fadeProgram);
    return null;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(skyPending.program);
    gl.deleteProgram(cloudPending.program);
    if (fadeProgram) gl.deleteProgram(fadeProgram);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  return {
    skyProgram: skyPending.program,
    cloudProgram: cloudPending.program,
    fadeProgram,
    buffer,
    skyLoc: {
      res: gl.getUniformLocation(skyPending.program, "u_res"),
      time: gl.getUniformLocation(skyPending.program, "u_time"),
      cloud: gl.getUniformLocation(skyPending.program, "u_cloud"),
      skyTop: gl.getUniformLocation(skyPending.program, "u_skyTop"),
      skyBottom: gl.getUniformLocation(skyPending.program, "u_skyBottom"),
      transparent: gl.getUniformLocation(skyPending.program, "u_transparent"),
    },
    cloudLoc: {
      res: gl.getUniformLocation(cloudPending.program, "u_res"),
      time: gl.getUniformLocation(cloudPending.program, "u_time"),
      cloud: gl.getUniformLocation(cloudPending.program, "u_cloud"),
      skyTop: gl.getUniformLocation(cloudPending.program, "u_skyTop"),
      skyBottom: gl.getUniformLocation(cloudPending.program, "u_skyBottom"),
      cloudGeom: gl.getUniformLocation(cloudPending.program, "u_cloudGeom"),
      cloudMeta: gl.getUniformLocation(cloudPending.program, "u_cloudMeta"),
    },
  };
}

export const CloudShader = ({
  className,
  children,
  speed = 1,
  count = 6,
  cloudColor = "#fbf8f2",
  skyTopColor = "#3876ba",
  skyBottomColor = "#8cbfe8",
  scale = 1,
  active = true,
  transparent = false,
  horizonFade = false,
  renderScale = 0.75,
  initialTime = 0,
  maxScrollVh = 1,
}: CloudShaderProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const paramsRef = useRef({
    speed,
    count: Math.min(6, Math.max(1, count)),
    cloud: parseHex(cloudColor),
    skyTop: parseHex(skyTopColor),
    skyBottom: parseHex(skyBottomColor),
    scale: Math.min(2, Math.max(0.25, scale)),
    active,
    transparent,
    horizonFade,
    renderScale: Math.min(1.5, Math.max(0.35, renderScale)),
    maxScrollVh,
  });

  const controllerRef = useRef<{
    syncRunState: () => void;
    resizeAndDraw: () => void;
  } | null>(null);

  useEffect(() => {
    paramsRef.current = {
      speed,
      count: Math.min(6, Math.max(1, count)),
      cloud: parseHex(cloudColor),
      skyTop: parseHex(skyTopColor),
      skyBottom: parseHex(skyBottomColor),
      scale: Math.min(2, Math.max(0.25, scale)),
      active,
      transparent,
      horizonFade,
      renderScale: Math.min(1.5, Math.max(0.35, renderScale)),
      maxScrollVh,
    };
    controllerRef.current?.resizeAndDraw();
    controllerRef.current?.syncRunState();
  }, [
    speed,
    count,
    cloudColor,
    skyTopColor,
    skyBottomColor,
    scale,
    active,
    transparent,
    horizonFade,
    renderScale,
    maxScrollVh,
  ]);

  // The fade pass writes alpha, so a faded canvas needs an alpha channel as well.
  const needsAlpha = transparent || horizonFade;

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    // `?without=hero-clouds` (P0-05): no context or loop (the element is hidden by the hooks style).
    if (!root || !canvas || !layerEnabled("hero-clouds")) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;
    let disposed = false;
    let contextStarted = false;
    let programsReady = false;
    let initRafId = 0;
    let compilePollRafId = 0;
    let rafId = 0;
    let simTime = initialTime;
    let lastTimestamp = 0;
    let vh = window.innerHeight || 900;
    let isIntersecting = true;

    let gl: WebGLRenderingContext | null = null;
    let gpuTier: GpuTier = getClientGpuTier();
    // `?only=hero-clouds&null=1` (P0-05): flat fill on the same canvas and cadence.
    const nullFill = layerNull("hero-clouds");
    let parallelExt: KHRParallelShaderCompile | null = null;
    let pendingSky: PendingProgram | null = null;
    let pendingCloud: PendingProgram | null = null;
    let pendingFade: PendingProgram | null = null;
    let res: ShaderResources | null = null;

    // Every tier draws the horizon fade in the canvas (Canvas2D alpha without a GPU, FADE_FRAG with one),
    // and then drops the CSS mask.
    const dropCssMask = () => {
      canvas.style.maskImage = "none";
      canvas.style.webkitMaskImage = "none";
    };

    // Software WebGL / HW-accel-off tier: zero WebGL context creation, zero shader compile.
    // Bakes horizonFade directly into Canvas2D alpha and strips the CSS mask to avoid CPU Skia masks.
    if (gpuTier === "software") {
      dropCssMask();
      const ctx2d = canvas.getContext("2d", { alpha: true });
      // The clouds are painted once; the compositor would redraw this canvas as a scaled,
      // alpha-blended layer every frame, so the finished bitmap is shown from the plate's tiles.
      const bitmap = lazySoftwareBitmap(canvas);
      const paintSoftwareClouds = () => {
        if (disposed || !ctx2d) return;
        const cssW = Math.max(1, Math.round(canvas.clientWidth || root.clientWidth));
        const cssH = Math.max(1, Math.round(canvas.clientHeight || root.clientHeight));
        const targetW = Math.min(480, Math.max(160, Math.round(cssW * 0.28)));
        const targetH = Math.max(64, Math.round((targetW / Math.max(cssW, 1)) * cssH));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        if (nullFill) {
          nullDraw(ctx2d);
        } else {
          drawSoftwareCloudLayer(ctx2d, targetW, targetH, initialTime, paramsRef.current);
        }
        canvas.style.opacity = "1";
        bitmap?.update();
      };

      const stopCloudSprites = ensureSoftwareCloudSprites(paintSoftwareClouds);
      const swResizeObserver = new ResizeObserver(paintSoftwareClouds);
      swResizeObserver.observe(canvas);
      controllerRef.current = {
        syncRunState: paintSoftwareClouds,
        resizeAndDraw: paintSoftwareClouds,
      };
      paintSoftwareClouds();

      return () => {
        disposed = true;
        controllerRef.current = null;
        stopCloudSprites();
        swResizeObserver.disconnect();
        bitmap?.dispose();
      };
    }

    // `frameTime`: the requestAnimationFrame timestamp, passed only from the frame callback.
    const isScrollOccluded = (frameTime?: number) => {
      const limit = paramsRef.current.maxScrollVh;
      if (!Number.isFinite(limit)) return false;
      return scrollOffsetAt(frameTime) >= vh * limit;
    };

    const canRender = (frameTime?: number) =>
      !disposed &&
      paramsRef.current.active &&
      isIntersecting &&
      !isScrollOccluded(frameTime) &&
      !document.hidden;

    const cancelCompilePoll = () => {
      if (compilePollRafId) {
        cancelAnimationFrame(compilePollRafId);
        compilePollRafId = 0;
      }
    };

    const clearPendingPrograms = () => {
      if (!gl) return;
      deletePendingProgram(gl, pendingSky);
      deletePendingProgram(gl, pendingCloud);
      deletePendingProgram(gl, pendingFade);
      pendingSky = null;
      pendingCloud = null;
      pendingFade = null;
    };

    const loopProbeHandle = loopProbe({ id: "hero-clouds:loop", layer: "hero-clouds" });
    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTimestamp = 0;
      loopProbeHandle.setActive(false);
    };

    const syncCanvasSize = () => {
      if (!programsReady || disposed || !gl || !res) return;
      const cssW = Math.max(1, Math.round(canvas.clientWidth || root.clientWidth));
      const cssH = Math.max(1, Math.round(canvas.clientHeight || root.clientHeight));
      const reqScale = paramsRef.current.renderScale;
      const tierScale =
        gpuTier === "software"
          ? Math.min(reqScale, 0.28)
          : gpuTier === "low"
            ? Math.min(reqScale, 0.36)
            : Math.min(reqScale, 0.48);
      const maxW =
        gpuTier === "software" ? 480 : gpuTier === "low" ? 640 : 960;
      const w = Math.min(maxW, Math.max(128, Math.round(cssW * tierScale)));
      const h = Math.max(64, Math.round((w / Math.max(cssW, 1)) * cssH));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };

    const drawFrame = () => {
      if (disposed || !programsReady || !gl || !res) return;
      if (gl.isContextLost()) return;
      const w = canvas.width;
      const h = canvas.height;
      if (w === 0 || h === 0) return;

      if (nullFill) {
        gl.disable(gl.SCISSOR_TEST);
        nullDraw(gl);
        return;
      }

      const p = paramsRef.current;
      const aspect = w / Math.max(h, 1);

      gl.bindBuffer(gl.ARRAY_BUFFER, res.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // Pass 1: Opaque or transparent sky + sun glow + cirrus streaks
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(res.skyProgram);
      gl.uniform2f(res.skyLoc.res, w, h);
      gl.uniform1f(res.skyLoc.time, simTime);
      gl.uniform3f(res.skyLoc.cloud, p.cloud[0], p.cloud[1], p.cloud[2]);
      gl.uniform3f(res.skyLoc.skyTop, p.skyTop[0], p.skyTop[1], p.skyTop[2]);
      gl.uniform3f(res.skyLoc.skyBottom, p.skyBottom[0], p.skyBottom[1], p.skyBottom[2]);
      gl.uniform1f(res.skyLoc.transparent, p.transparent ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2: Draw each active drifting cloud clipped tightly to its screen scissor rect
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.SCISSOR_TEST);
      gl.useProgram(res.cloudProgram);
      gl.uniform2f(res.cloudLoc.res, w, h);
      gl.uniform1f(res.cloudLoc.time, simTime);
      gl.uniform3f(res.cloudLoc.cloud, p.cloud[0], p.cloud[1], p.cloud[2]);
      gl.uniform3f(res.cloudLoc.skyTop, p.skyTop[0], p.skyTop[1], p.skyTop[2]);
      gl.uniform3f(res.cloudLoc.skyBottom, p.skyBottom[0], p.skyBottom[1], p.skyBottom[2]);

      const effectiveCount =
        gpuTier === "software" ? Math.min(p.count, 4) : p.count;

      for (let i = 0; i < CLOUD_LAYERS.length; i++) {
        const layer = CLOUD_LAYERS[i];
        if (effectiveCount <= layer.minCount) continue;

        const srX = layer.rx * p.scale;
        const srY = layer.ry * p.scale;
        const raw = simTime * layer.spd + layer.phase;
        const frac = raw - Math.floor(raw);
        const cx = -srX - 0.25 + (aspect + srX * 2 + 0.5) * frac;
        const cy = layer.y + Math.sin(simTime * 0.05 + layer.phase * 6.2831) * 0.012;

        const x0 = Math.max(0, Math.floor(((cx - srX * 1.42) / aspect) * w));
        const x1 = Math.min(w, Math.ceil(((cx + srX * 1.42) / aspect) * w));
        const y0 = Math.max(0, Math.floor((cy - srY * 0.62) * h));
        const y1 = Math.min(h, Math.ceil((cy + srY * 1.42) * h));
        if (x1 <= x0 || y1 <= y0) continue;

        gl.scissor(x0, y0, x1 - x0, y1 - y0);
        gl.uniform4f(res.cloudLoc.cloudGeom, cx, cy, srX, srY);
        gl.uniform2f(res.cloudLoc.cloudMeta, layer.seed, layer.dist);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // Pass 3: the horizon fade over the bottom 14 % (see FADE_FRAG)
      if (p.horizonFade && res.fadeProgram) {
        gl.scissor(0, 0, w, Math.ceil(h * 0.14));
        gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
        gl.useProgram(res.fadeProgram);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      gl.disable(gl.SCISSOR_TEST);
    };

    const loop = (timestamp: number) => {
      const t0 = loopProbeHandle.begin();
      rafId = 0;
      if (
        !programsReady ||
        !canRender(timestamp) ||
        reduceMotion ||
        gpuTier === "software" ||
        !gl ||
        !res
      ) {
        lastTimestamp = 0;
        loopProbeHandle.setActive(false);
        loopProbeHandle.end(t0, false);
        return;
      }

      const minInterval =
        gpuTier === "low" ? CLOUD_LOW_INTERVAL_MS : CLOUD_MIN_INTERVAL_MS;
      // Pace slow volumetric cloud drift at 30 Hz (or 20 Hz low-GPU) for massive GPU savings
      if (lastTimestamp > 0) {
        const elapsedMs = timestamp - lastTimestamp;
        if (elapsedMs < minInterval) {
          rafId = requestAnimationFrame(loop);
          loopProbeHandle.end(t0, false);
          return;
        }
        const dt = frameDt(Math.min(elapsedMs * 0.001, 0.06));
        lastTimestamp = timestamp;
        simTime += dt * paramsRef.current.speed;
      } else {
        lastTimestamp = timestamp;
        simTime += frameDt(minInterval / 1000) * paramsRef.current.speed;
      }

      drawFrame();
      rafId = requestAnimationFrame(loop);
      loopProbeHandle.end(t0, true);
    };

    const completeProgramSetup = (rafTimestamp = 0) => {
      if (disposed || !gl || !pendingSky || !pendingCloud) return;
      const skyP = pendingSky;
      const cloudP = pendingCloud;
      const fadeP = pendingFade;
      pendingSky = null;
      pendingCloud = null;
      pendingFade = null;

      res = finalizeLinkedResources(gl, skyP, cloudP, fadeP);
      if (!res) return;
      if (res.fadeProgram) dropCssMask();

      programsReady = true;
      syncCanvasSize();
      drawFrame();
      canvas.style.opacity = "1";

      if (
        !reduceMotion &&
        gpuTier !== "software" &&
        canRender() &&
        !rafId
      ) {
        lastTimestamp = rafTimestamp;
        rafId = requestAnimationFrame(loop);
        loopProbeHandle.setActive(true);
      }
    };

    const startCompilePipeline = () => {
      if (disposed || !gl) return;
      cancelCompilePoll();
      clearPendingPrograms();
      programsReady = false;

      pendingSky = startProgramLink(gl, SKY_FRAG);
      pendingCloud = startProgramLink(gl, SINGLE_CLOUD_FRAG);
      pendingFade = startProgramLink(gl, FADE_FRAG);
      if (!pendingSky || !pendingCloud) {
        clearPendingPrograms();
        return;
      }

      if (!parallelExt) {
        completeProgramSetup();
        return;
      }

      const ext = parallelExt;
      const pollCompile = (now: number) => {
        compilePollRafId = 0;
        if (disposed || !gl || !pendingSky || !pendingCloud) return;
        if (gl.isContextLost()) return;

        const done =
          Boolean(
            gl.getProgramParameter(
              pendingSky.program,
              ext.COMPLETION_STATUS_KHR,
            ),
          ) &&
          Boolean(
            gl.getProgramParameter(
              pendingCloud.program,
              ext.COMPLETION_STATUS_KHR,
            ),
          ) &&
          (!pendingFade ||
            Boolean(
              gl.getProgramParameter(
                pendingFade.program,
                ext.COMPLETION_STATUS_KHR,
              ),
            ));

        if (done) {
          completeProgramSetup(now);
        } else {
          compilePollRafId = requestAnimationFrame(pollCompile);
        }
      };

      compilePollRafId = requestAnimationFrame(pollCompile);
    };

    const initRenderer = () => {
      if (disposed || contextStarted) return;
      contextStarted = true;

      gl = canvas.getContext("webgl", {
        alpha: needsAlpha,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: needsAlpha,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });
      if (!gl) return;

      const glTier = detectGpuTierFromContext(gl);
      if (glTier === "software" || (glTier === "low" && gpuTier === "high")) {
        gpuTier = glTier;
      }

      parallelExt = gl.getExtension(
        "KHR_parallel_shader_compile",
      ) as KHRParallelShaderCompile | null;
      startCompilePipeline();
    };

    const syncRunState = () => {
      if (!canRender()) {
        stopLoop();
        return;
      }
      if (!contextStarted) {
        if (!initRafId) {
          initRenderer();
        }
        return;
      }
      if (!programsReady) return;
      if (reduceMotion || gpuTier === "software") {
        stopLoop();
        drawFrame();
        return;
      }
      if (!rafId) {
        lastTimestamp = 0;
        rafId = requestAnimationFrame(loop);
        loopProbeHandle.setActive(true);
      }
    };

    const onScroll = () => {
      syncRunState();
    };

    const onResize = () => {
      vh = window.innerHeight || 900;
      refreshScrollOffset();
      syncRunState();
    };

    const onVisibilityChange = () => {
      syncRunState();
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      syncRunState();
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelCompilePoll();
      clearPendingPrograms();
      programsReady = false;
      stopLoop();
    };

    const onContextRestored = () => {
      if (disposed || !gl) return;
      if (res) {
        gl.deleteBuffer(res.buffer);
        gl.deleteProgram(res.skyProgram);
        gl.deleteProgram(res.cloudProgram);
        res = null;
      }
      startCompilePipeline();
    };

    const resizeObserver = new ResizeObserver(() => {
      if (!programsReady) return;
      syncCanvasSize();
      if (canRender()) {
        drawFrame();
      }
    });
    resizeObserver.observe(canvas);

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          isIntersecting = Boolean(entries[0]?.isIntersecting);
          syncRunState();
        },
        { threshold: 0 },
      );
      intersectionObserver.observe(root);
    }

    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    controllerRef.current = {
      syncRunState,
      resizeAndDraw: () => {
        if (!programsReady) return;
        syncCanvasSize();
        if (canRender()) {
          drawFrame();
        }
      },
    };

    // Defer WebGL context creation & shader compile by 1 RAF so initial Hero imagery paints instantaneously
    initRafId = requestAnimationFrame(() => {
      initRafId = 0;
      if (disposed || !canRender()) return;
      initRenderer();
    });

    return () => {
      disposed = true;
      controllerRef.current = null;
      if (initRafId) {
        cancelAnimationFrame(initRafId);
        initRafId = 0;
      }
      cancelCompilePoll();
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
      clearPendingPrograms();
      if (gl && res) {
        gl.deleteBuffer(res.buffer);
        gl.deleteProgram(res.skyProgram);
        gl.deleteProgram(res.cloudProgram);
        gl.deleteProgram(res.fadeProgram);
      }
    };
  }, [initialTime, needsAlpha]);

  return (
    <div
      ref={rootRef}
      className={joinClasses(
        "relative h-full min-h-80 w-full overflow-hidden",
        className,
      )}
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full motion-safe:transition-opacity motion-safe:duration-300"
        style={{
          opacity: 0,
          ...(horizonFade
            ? {
                maskImage: HORIZON_FADE_MASK,
                WebkitMaskImage: HORIZON_FADE_MASK,
              }
            : null),
        }}
      />
      {children ? (
        <div className="relative z-10 flex h-full w-full items-center justify-center">
          {children}
        </div>
      ) : null}
    </div>
  );
};

export default CloudShader;
