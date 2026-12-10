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

const CLOUD_MIN_INTERVAL_MS = 15.5;

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Original cloud shader for Aceternity UI.
// Each cloud is an asymmetric envelope (dome top, flat base) filled with
// domain-warped billow noise. A second density sample above the pixel
// approximates self-shadowing. Clouds drift horizontally and wrap around.
const FRAG = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform float u_count;
uniform vec3 u_cloud;
uniform vec3 u_skyTop;
uniform vec3 u_skyBottom;
uniform float u_scale;
uniform float u_transparent;
uniform float u_horizonFade;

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

// billow noise: sharp puffy ridges, like cauliflower cloud tops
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

// raw density for one cloud at point p
float cloudDensity(vec2 p, vec2 c, vec2 r, float seed, float t) {
  vec2 q = p - c;

  // envelope: dome above the center, flat base below
  float ry = q.y > 0.0 ? r.y : r.y * 0.42;
  float env = 1.0 - length(vec2(q.x / r.x, q.y / ry));
  if (env < -0.35) return 0.0;

  // domain-warped billow detail, moves with the cloud, evolves slowly
  vec2 dp = q * (2.4 / r.x) + seed;
  dp += 0.6 * vec2(
    fbm(dp * 1.4 + t * 0.04),
    fbm(dp * 1.4 + 7.7 - t * 0.03)
  );
  float detail = billow(dp * 1.6);

  return env + (detail - 0.62) * 0.62;
}

// Porter-Duff over compositing into premultiplied layer
// (reduces identically to mix(dst.rgb, srcCol, srcAlpha) when dst.a == 1.0)
vec4 compositeOver(vec4 dst, vec3 srcCol, float srcAlpha) {
  float a = clamp(srcAlpha, 0.0, 1.0);
  return vec4(srcCol * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a));
}

// shades one cloud and blends it over the current layer
vec4 shadeCloud(vec4 layer, vec3 sky, vec2 p, vec2 c, vec2 r, float seed, float t, float dist) {
  float d = cloudDensity(p, c, r, seed, t);
  if (d < 0.02) return layer;

  // sample density toward the sun (straight up) for self-shadowing
  float dUp = cloudDensity(p + vec2(0.0, r.y * 0.55), c, r, seed, t);
  float occl = clamp((dUp - d) * 1.1 + d * 0.55, 0.0, 1.0);

  vec3 lit = u_cloud * 1.04;
  vec3 shadow = mix(u_cloud * 0.60, sky, 0.38);
  vec3 cloudCol = mix(lit, shadow, occl * 0.85);

  float alpha = smoothstep(0.02, 0.38, d);

  // silver lining on thin edges
  float rim = smoothstep(0.02, 0.14, d) * (1.0 - smoothstep(0.14, 0.40, d));
  cloudCol += rim * 0.10;

  // atmospheric perspective: far clouds fade into the sky
  cloudCol = mix(cloudCol, sky, dist * 0.35);
  alpha *= mix(1.0, 0.8, dist);

  return compositeOver(layer, cloudCol, alpha);
}

// one drifting cloud: horizontal wrap + gentle vertical bob
vec4 cloudPass(vec4 layer, vec3 sky, vec2 p, float aspect, float t,
               float spd, float phase, float y, vec2 r, float seed, float dist) {
  vec2 sr = r * u_scale;
  float cx = mix(-sr.x - 0.25, aspect + sr.x + 0.25, fract(t * spd + phase));
  float cy = y + sin(t * 0.05 + phase * 6.2831) * 0.012;
  return shadeCloud(layer, sky, p, vec2(cx, cy), sr, seed, t, dist);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2(v_uv.x * aspect, v_uv.y);
  float t = u_time;

  vec3 sky = mix(u_skyBottom, u_skyTop, v_uv.y);

  // faint haze band near the horizon
  vec3 baseSky = mix(sky, u_skyBottom * 1.06, smoothstep(0.35, 0.0, v_uv.y) * 0.5);

  // soft sun glow, upper area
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

  // thin cirrus streaks, stretched horizontally, high in the sky
  float cirrusBand = smoothstep(0.55, 0.8, v_uv.y) * (1.0 - smoothstep(0.9, 1.0, v_uv.y));
  if (cirrusBand > 0.01) {
    float streak = fbm(vec2(p.x * 1.6 - t * 0.006, p.y * 12.0));
    float wisp = smoothstep(0.52, 0.78, streak) * cirrusBand;
    layer = compositeOver(layer, u_cloud * 0.98, wisp * 0.35);
  }

  // far layer: small, high, slow
  if (u_count > 5.5) {
    layer = cloudPass(layer, sky, p, aspect, t, 0.006, 0.10, 0.84, vec2(0.20, 0.10), 43.7, 1.0);
  }
  if (u_count > 4.5) {
    layer = cloudPass(layer, sky, p, aspect, t, 0.008, 0.62, 0.73, vec2(0.24, 0.12), 71.3, 0.85);
  }

  // middle layer
  if (u_count > 3.5) {
    layer = cloudPass(layer, sky, p, aspect, t, 0.011, 0.33, 0.60, vec2(0.34, 0.16), 17.3, 0.55);
  }
  if (u_count > 2.5) {
    layer = cloudPass(layer, sky, p, aspect, t, 0.013, 0.80, 0.47, vec2(0.30, 0.15), 29.9, 0.45);
  }

  // near layer: big, low, fast
  if (u_count > 1.5) {
    layer = cloudPass(layer, sky, p, aspect, t, 0.016, 0.05, 0.35, vec2(0.46, 0.20), 91.1, 0.15);
  }
  layer = cloudPass(layer, sky, p, aspect, t, 0.020, 0.48, 0.20, vec2(0.56, 0.24), 57.2, 0.0);

  float fade = u_horizonFade > 0.5 ? smoothstep(0.0, 0.14, v_uv.y) : 1.0;
  gl_FragColor = vec4(layer.rgb * fade, layer.a * fade);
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

function compile(gl: WebGLRenderingContext, type: number, source: string) {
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

type ShaderResources = {
  program: WebGLProgram;
  buffer: WebGLBuffer;
  loc: {
    res: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    count: WebGLUniformLocation | null;
    cloud: WebGLUniformLocation | null;
    skyTop: WebGLUniformLocation | null;
    skyBottom: WebGLUniformLocation | null;
    scale: WebGLUniformLocation | null;
    transparent: WebGLUniformLocation | null;
    horizonFade: WebGLUniformLocation | null;
  };
};

function buildShaderResources(gl: WebGLRenderingContext): ShaderResources | null {
  const vert = compile(gl, gl.VERTEX_SHADER, VERT);
  const frag = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }

  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.bindAttribLocation(program, 0, "a_pos");
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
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
    program,
    buffer,
    loc: {
      res: gl.getUniformLocation(program, "u_res"),
      time: gl.getUniformLocation(program, "u_time"),
      count: gl.getUniformLocation(program, "u_count"),
      cloud: gl.getUniformLocation(program, "u_cloud"),
      skyTop: gl.getUniformLocation(program, "u_skyTop"),
      skyBottom: gl.getUniformLocation(program, "u_skyBottom"),
      scale: gl.getUniformLocation(program, "u_scale"),
      transparent: gl.getUniformLocation(program, "u_transparent"),
      horizonFade: gl.getUniformLocation(program, "u_horizonFade"),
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

  const needsAlpha = transparent || horizonFade;

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;
    let disposed = false;
    let initialized = false;
    let initRafId = 0;
    let rafId = 0;
    let simTime = initialTime;
    let lastTimestamp = 0;
    let vh = window.innerHeight || 900;
    let isIntersecting = true;

    let gl: WebGLRenderingContext | null = null;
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

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTimestamp = 0;
    };

    const syncCanvasSize = () => {
      if (!initialized || disposed || !gl || !res) return;
      const cssW = Math.max(1, Math.round(canvas.clientWidth || root.clientWidth));
      const cssH = Math.max(1, Math.round(canvas.clientHeight || root.clientHeight));
      const scale = paramsRef.current.renderScale;
      const w = Math.max(128, Math.round(cssW * scale));
      const h = Math.max(64, Math.round(cssH * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };

    const drawFrame = () => {
      if (disposed || !initialized || !gl || !res) return;
      if (gl.isContextLost()) return;
      const w = canvas.width;
      const h = canvas.height;
      if (w === 0 || h === 0) return;

      const p = paramsRef.current;
      gl.useProgram(res.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, res.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(res.loc.res, w, h);
      gl.uniform1f(res.loc.time, simTime);
      gl.uniform1f(res.loc.count, p.count);
      gl.uniform3f(res.loc.cloud, p.cloud[0], p.cloud[1], p.cloud[2]);
      gl.uniform3f(res.loc.skyTop, p.skyTop[0], p.skyTop[1], p.skyTop[2]);
      gl.uniform3f(
        res.loc.skyBottom,
        p.skyBottom[0],
        p.skyBottom[1],
        p.skyBottom[2],
      );
      gl.uniform1f(res.loc.scale, p.scale);
      gl.uniform1f(res.loc.transparent, p.transparent ? 1.0 : 0.0);
      gl.uniform1f(res.loc.horizonFade, p.horizonFade ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const loop = (timestamp: number) => {
      rafId = 0;
      if (!canRender() || reduceMotion || !gl || !res) {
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

    const initRenderer = (rafTimestamp = 0) => {
      if (disposed || initialized) return;
      initialized = true;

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

      res = buildShaderResources(gl);
      if (!res) return;

      syncCanvasSize();
      drawFrame();
      canvas.style.opacity = "1";

      if (!reduceMotion && canRender() && !rafId) {
        lastTimestamp = rafTimestamp;
        rafId = requestAnimationFrame(loop);
      }
    };

    const syncRunState = () => {
      if (!canRender()) {
        stopLoop();
        return;
      }
      if (!initialized) {
        if (!initRafId) {
          initRenderer();
        }
        return;
      }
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
      stopLoop();
    };

    const onContextRestored = () => {
      if (disposed || !gl) return;
      res = buildShaderResources(gl);
      if (!res) return;
      syncCanvasSize();
      drawFrame();
      syncRunState();
    };

    const resizeObserver = new ResizeObserver(() => {
      if (!initialized) return;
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
        if (!initialized) return;
        syncCanvasSize();
        if (canRender()) {
          drawFrame();
        }
      },
    };

    // Defer WebGL context creation & shader compile by 1 RAF so initial Hero imagery paints instantaneously
    initRafId = requestAnimationFrame((initTimestamp) => {
      initRafId = 0;
      if (disposed || !canRender()) return;
      initRenderer(initTimestamp);
    });

    return () => {
      disposed = true;
      controllerRef.current = null;
      if (initRafId) {
        cancelAnimationFrame(initRafId);
        initRafId = 0;
      }
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
      if (gl && res) {
        gl.deleteBuffer(res.buffer);
        gl.deleteProgram(res.program);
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
        style={{ opacity: 0 }}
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
