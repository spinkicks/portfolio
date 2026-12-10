"use client";

import React, { useEffect, useRef } from "react";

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

const CLOUD_MIN_INTERVAL_MS = 15.5;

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

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2(v_uv.x * aspect, v_uv.y);
  vec2 c = u_cloudGeom.xy;
  vec2 r = u_cloudGeom.zw;
  float seed = u_cloudMeta.x;
  float dist = u_cloudMeta.y;

  float d = cloudDensity(p, c, r, seed, u_time);
  if (d < 0.02) discard;

  float dUp = cloudDensity(p + vec2(0.0, r.y * 0.55), c, r, seed, u_time);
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

type PendingProgram = {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
};

type ShaderResources = {
  skyProgram: WebGLProgram;
  cloudProgram: WebGLProgram;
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
): ShaderResources | null {
  const skyOk = gl.getProgramParameter(skyPending.program, gl.LINK_STATUS);
  const cloudOk = gl.getProgramParameter(cloudPending.program, gl.LINK_STATUS);
  gl.deleteShader(skyPending.vs);
  gl.deleteShader(skyPending.fs);
  gl.deleteShader(cloudPending.vs);
  gl.deleteShader(cloudPending.fs);

  if (!skyOk || !cloudOk) {
    gl.deleteProgram(skyPending.program);
    gl.deleteProgram(cloudPending.program);
    return null;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(skyPending.program);
    gl.deleteProgram(cloudPending.program);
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
    renderScale,
    maxScrollVh,
  ]);

  const needsAlpha = transparent;

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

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
    let parallelExt: KHRParallelShaderCompile | null = null;
    let pendingSky: PendingProgram | null = null;
    let pendingCloud: PendingProgram | null = null;
    let res: ShaderResources | null = null;

    const isScrollOccluded = () => {
      const limit = paramsRef.current.maxScrollVh;
      if (!Number.isFinite(limit)) return false;
      return window.scrollY >= vh * limit;
    };

    const canRender = () =>
      !disposed &&
      paramsRef.current.active &&
      isIntersecting &&
      !isScrollOccluded() &&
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
      pendingSky = null;
      pendingCloud = null;
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTimestamp = 0;
    };

    const syncCanvasSize = () => {
      if (!programsReady || disposed || !gl || !res) return;
      const cssW = Math.max(1, Math.round(canvas.clientWidth || root.clientWidth));
      const cssH = Math.max(1, Math.round(canvas.clientHeight || root.clientHeight));
      const rs = paramsRef.current.renderScale;
      const w = Math.max(128, Math.round(cssW * rs));
      const h = Math.max(64, Math.round(cssH * rs));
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

      const p = paramsRef.current;
      const aspect = w / Math.max(h, 1);

      gl.bindBuffer(gl.ARRAY_BUFFER, res.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // Pass 1: Opaque or transparent sky + sun glow + cirrus streaks
      gl.disable(gl.BLEND);
      gl.useProgram(res.skyProgram);
      gl.uniform2f(res.skyLoc.res, w, h);
      gl.uniform1f(res.skyLoc.time, simTime);
      gl.uniform3f(res.skyLoc.cloud, p.cloud[0], p.cloud[1], p.cloud[2]);
      gl.uniform3f(res.skyLoc.skyTop, p.skyTop[0], p.skyTop[1], p.skyTop[2]);
      gl.uniform3f(res.skyLoc.skyBottom, p.skyBottom[0], p.skyBottom[1], p.skyBottom[2]);
      gl.uniform1f(res.skyLoc.transparent, p.transparent ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2: Draw each active drifting cloud with premultiplied Porter-Duff over blending
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(res.cloudProgram);
      gl.uniform2f(res.cloudLoc.res, w, h);
      gl.uniform1f(res.cloudLoc.time, simTime);
      gl.uniform3f(res.cloudLoc.cloud, p.cloud[0], p.cloud[1], p.cloud[2]);
      gl.uniform3f(res.cloudLoc.skyTop, p.skyTop[0], p.skyTop[1], p.skyTop[2]);
      gl.uniform3f(res.cloudLoc.skyBottom, p.skyBottom[0], p.skyBottom[1], p.skyBottom[2]);

      for (let i = 0; i < CLOUD_LAYERS.length; i++) {
        const layer = CLOUD_LAYERS[i];
        if (p.count <= layer.minCount) continue;

        const srX = layer.rx * p.scale;
        const srY = layer.ry * p.scale;
        const raw = simTime * layer.spd + layer.phase;
        const frac = raw - Math.floor(raw);
        const cx = -srX - 0.25 + (aspect + srX * 2 + 0.5) * frac;
        if (cx + srX * 1.4 < 0 || cx - srX * 1.4 > aspect) continue;
        const cy = layer.y + Math.sin(simTime * 0.05 + layer.phase * 6.2831) * 0.012;

        gl.uniform4f(res.cloudLoc.cloudGeom, cx, cy, srX, srY);
        gl.uniform2f(res.cloudLoc.cloudMeta, layer.seed, layer.dist);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };

    const loop = (timestamp: number) => {
      rafId = 0;
      if (!programsReady || !canRender() || reduceMotion || !gl || !res) {
        lastTimestamp = 0;
        return;
      }

      // Pace slow volumetric cloud drift at 60 Hz (15.5ms) -> 50% less GPU fill at 120 Hz
      if (lastTimestamp > 0) {
        const elapsedMs = timestamp - lastTimestamp;
        if (elapsedMs < CLOUD_MIN_INTERVAL_MS) {
          rafId = requestAnimationFrame(loop);
          return;
        }
        const dt = Math.min(elapsedMs * 0.001, 0.05);
        lastTimestamp = timestamp;
        simTime += dt * paramsRef.current.speed;
      } else {
        lastTimestamp = timestamp;
        simTime += (1 / 60) * paramsRef.current.speed;
      }

      drawFrame();
      rafId = requestAnimationFrame(loop);
    };

    const completeProgramSetup = (rafTimestamp = 0) => {
      if (disposed || !gl || !pendingSky || !pendingCloud) return;
      const skyP = pendingSky;
      const cloudP = pendingCloud;
      pendingSky = null;
      pendingCloud = null;

      res = finalizeLinkedResources(gl, skyP, cloudP);
      if (!res) return;

      programsReady = true;
      syncCanvasSize();
      drawFrame();
      canvas.style.opacity = "1";

      if (!reduceMotion && canRender() && !rafId) {
        lastTimestamp = rafTimestamp;
        rafId = requestAnimationFrame(loop);
      }
    };

    const startCompilePipeline = () => {
      if (disposed || !gl) return;
      cancelCompilePoll();
      clearPendingPrograms();
      programsReady = false;

      pendingSky = startProgramLink(gl, SKY_FRAG);
      pendingCloud = startProgramLink(gl, SINGLE_CLOUD_FRAG);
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
          );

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
        powerPreference: "low-power",
      });
      if (!gl) return;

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
      if (reduceMotion) {
        stopLoop();
        drawFrame();
        return;
      }
      if (!rafId) {
        lastTimestamp = 0;
        rafId = requestAnimationFrame(loop);
      }
    };

    const onScroll = () => {
      syncRunState();
    };

    const onResize = () => {
      vh = window.innerHeight || 900;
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
