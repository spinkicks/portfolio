"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { CloudShader } from "../CloudShader";
import {
  detectGpuTierFromContext,
  getClientGpuTier,
  type GpuTier,
} from "../gpuTier";
import type { HeroBgProps } from "./types";
import { loopProbe } from "../core/perfProbe";
import { layerEnabled, nullDraw } from "../core/testHooks";
import { frameDt, isFrozen, layerNull } from "../core/testHooksCore";

const FOG_VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FOG_HIGH_INTERVAL_MS = 32;
const FOG_LOW_INTERVAL_MS = 42;
const FOG_SOFTWARE_INTERVAL_MS = 66;
const FOG_OCCLUSION_VH_RATIO = 0.4;
const FOG_SOFTWARE_OCCLUSION_PX = 24;

/**
 * Lightweight high-precision 3-octave quintic gradient-fBm valley fog shader.
 * Renders silky, feathery, translucent warm-white alpine valley mist drifting
 * continuously across the bottom ~22% over the foreground emerald ridge and
 * softly veiling the lower edge of David's blazer with zero seams or hash artifacts.
 */
const FOG_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uParallax;
uniform float uPresence;

// Precision-safe 2D gradient hash (zero mediump overflow, zero grid seams across +/- coords)
vec2 grad2(vec2 i) {
  vec2 p = mod(i, 289.0);
  float h = fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  float a = h * 6.28318530718;
  return vec2(cos(a), sin(a));
}

// Smooth C2 quintic Perlin gradient noise in [0, 1]
float pnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float a = dot(grad2(i), f);
  float b = dot(grad2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(grad2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(grad2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 0.5 + 0.5;
}

float fbm(vec2 p) {
  float v = 0.0;
  // Normalized 3-octave amplitude sum (0.5357 * 1.75 = 0.9375) matches 4-octave mist density at 25% lower GPU cost
  float amp = 0.5357;
  mat2 rot = mat2(0.84, 0.54, -0.54, 0.84);
  for (int i = 0; i < 3; i++) {
    v += amp * pnoise(p);
    p = rot * p * 2.02 + vec2(17.3, 9.7);
    amp *= 0.5;
  }
  return v;
}

void main() {
  // vUv.y = 0 at bottom of Hero, 1 at top of fog band (~34% up viewport)
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  // Strictly vertical-only parallax coupling so mist breathes coherently over the foreground ridge
  vec2 p = vec2(
    (vUv.x - 0.5) * aspect * 0.55 + 24.0,
    vUv.y * 1.10 - uParallax.y * 0.028 + 12.0
  );

  float t = uTime;

  // Gentle organic domain warp so mist filaments curl lazily like alpine valley vapor
  vec2 warpCoord = p * vec2(1.45, 2.2) + vec2(-t * 0.035, t * 0.008);
  float w1 = fbm(warpCoord);
  float w2 = fbm(warpCoord * 1.35 + vec2(5.2 + t * 0.022, -t * 0.011));
  vec2 warp = vec2(w1 - 0.5, w2 - 0.5) * 0.36;

  // Horizontally stretched silky mist sheets drifting smoothly across the valley
  float mistBroad = fbm((p + warp * 0.65) * vec2(1.55, 3.4) + vec2(-t * 0.052, -t * 0.006));
  float mistWisps = fbm((p - warp * 0.45) * vec2(2.85, 4.8) + vec2(-t * 0.095, t * 0.010));
  float mistFine = fbm((p + warp * 0.30) * vec2(4.60, 6.2) + vec2(-t * 0.135, -t * 0.009));

  // Gentle valley pocket modulation: softly pools across the full width, dipping smoothly
  // over the center saddle (feathering David's lower blazer) & right-side sunlit hollow
  float centerSaddle = exp(-pow((vUv.x - 0.48) / 0.28, 2.0)) * 0.11;
  float rightHollow = exp(-pow((vUv.x - 0.90) / 0.22, 2.0)) * 0.13;
  float leftHollow = exp(-pow((vUv.x - 0.12) / 0.24, 2.0)) * 0.08;
  float ridgeLift = centerSaddle + rightHollow + leftHollow;

  // Soft undulating upper mist height (never harsh, never blocky); gently tracks vertical parallax
  // while clamping downward travel so David's lower blazer edge stays cleanly veiled at every cursor Y.
  float verticalShift = clamp(uParallax.y, -0.35, 1.45) * 0.032;
  float yShaped = vUv.y - ridgeLift - verticalShift - (mistBroad - 0.5) * 0.24;

  // 1) Wide, luminous, feathery ground mist veil hugging the bottom ~0-12% of the Hero
  float baseVeil = 1.0 - smoothstep(-0.06, 0.44, yShaped);
  baseVeil = pow(clamp(baseVeil, 0.0, 1.0), 1.45) * (0.64 + 0.36 * mistBroad);

  // 2) Translucent drifting mid-valley mist ribbons curling across bottom ~6-22%
  float ribbonMask = (1.0 - smoothstep(0.04, 0.78, yShaped)) * smoothstep(-0.04, 0.18, vUv.y);
  float ribbonDensity = smoothstep(0.28, 0.78, mistBroad * 0.52 + mistWisps * 0.36 + mistFine * 0.18);
  float ribbons = ribbonMask * ribbonDensity * 0.54;

  // 3) Ultra-delicate gossamer vapor kissing the lower blazer / hill crest transition
  float kissMask = (1.0 - smoothstep(0.22, 0.90, vUv.y - ridgeLift * 0.85)) * smoothstep(0.08, 0.32, vUv.y);
  float kiss = kissMask * smoothstep(0.42, 0.84, mistWisps * 0.65 + mistFine * 0.35) * 0.24;

  // Absolute zero safety taper before canvas top so zero seam can ever exist
  float topSafety = 1.0 - smoothstep(0.74, 0.98, vUv.y);

  // Cap alpha around 0.84 so deep velvety emerald hills breathe luminously beneath the silky mist
  float alpha = clamp((baseVeil * 0.74 + ribbons + kiss) * topSafety * uPresence, 0.0, 0.84);

  // Soft golden-champagne morning light on upper/right wisps, serene alabaster-ivory on left
  vec3 coolAlabaster = vec3(0.922, 0.936, 0.946);
  vec3 warmIvory = vec3(0.982, 0.970, 0.944);
  vec3 dawnCream = vec3(0.996, 0.984, 0.952);

  float sunMix = smoothstep(0.18, 0.92, vUv.x) * 0.60 + smoothstep(0.25, 0.75, mistWisps) * 0.40;
  vec3 fogColor = mix(coolAlabaster, warmIvory, clamp(sunMix, 0.0, 1.0));
  fogColor = mix(fogColor, dawnCream, smoothstep(0.45, 0.96, vUv.x) * smoothstep(0.15, 0.70, vUv.y) * 0.42);

  // Premultiplied alpha output for spotless luminous compositing
  fragColor = vec4(fogColor * alpha, alpha);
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
  return shader;
}

type KHRParallelShaderCompile = {
  COMPLETION_STATUS_KHR: number;
};

type PendingFogProgram = {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
};

function startFogProgramLink(
  gl: WebGL2RenderingContext
): PendingFogProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, FOG_VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FOG_FRAG_SRC);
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
  return { program, vs, fs };
}

function finalizeFogProgram(
  gl: WebGL2RenderingContext,
  pending: PendingFogProgram
): WebGLProgram | null {
  const ok = gl.getProgramParameter(pending.program, gl.LINK_STATUS);
  gl.deleteShader(pending.vs);
  gl.deleteShader(pending.fs);
  if (!ok) {
    gl.deleteProgram(pending.program);
    return null;
  }
  return pending.program;
}

type LayerSpec = {
  mult: number;
  scale: number;
};

const LAYERS: readonly LayerSpec[] = [
  { mult: 0.25, scale: 1.04 }, // sky-dawn
  { mult: 0.65, scale: 1.06 }, // far-mountains
  { mult: 1.2, scale: 1.08 }, // mid-emerald-hills
  { mult: 2.5, scale: 1.1 }, // fg-emerald-ridge
] as const;

/**
 * Hero Theme D02 — Sandwiched Between Misty Alpine Emerald Hills & Valley Fog.
 *
 * Rear layer (`z-0`): dawn sky + distant misty alpine mountains + sunlit mid-ground
 * emerald pastures behind `DAVID` (`z-[2]`) and David's particle bust (`z-10`).
 *
 * Foreground layer (`z-20`): closer velvety sunlit emerald hill ridge passing cleanly
 * in front of David's lower blazer, crowned by a lightweight WebGL2 procedural fBm
 * valley fog layer drifting continuously across the bottom ~22%.
 */
export default function HeroBgD02AlpineHills({ paused, settled }: HeroBgProps) {
  const skyRef = useRef<HTMLDivElement>(null);
  const farRef = useRef<HTMLDivElement>(null);
  const midRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<HTMLDivElement>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement>(null);

  const pausedRef = useRef(paused);
  const settledRef = useRef(settled);
  const fogControlRef = useRef<{
    start: () => void;
    stop: () => void;
  } | null>(null);
  // Set by the parallax effect below. A pause flip calls these instead of
  // tearing the effect down, so the listeners are registered once per mount.
  const parallaxControlRef = useRef<{
    pause: () => void;
    resume: () => void;
  } | null>(null);
  const parallaxStateRef = useRef({
    curY: 0,
    targetY: 0,
    curScrollY: 0,
    targetScrollY: 0,
  });

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      fogControlRef.current?.stop();
      parallaxControlRef.current?.pause();
    } else {
      fogControlRef.current?.start();
      parallaxControlRef.current?.resume();
    }
  }, [paused]);

  useEffect(() => {
    settledRef.current = settled;
  }, [settled]);

  // Self-sleeping GPU translate3d strictly vertical-only parallax across all 4 isolated depth layers
  useEffect(() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const softwareTier = getClientGpuTier() === "software";
    let reduceMotion = motionQuery.matches;
    let rafId = 0;
    let lastTime = 0;
    let lastVw = window.innerWidth || 0;
    let vh = window.innerHeight || 900;

    const readScrollProgress = () =>
      Math.max(0, Math.min(1, window.scrollY / Math.max(vh, 1)));

    const getLayerEls = (): readonly (HTMLDivElement | null)[] => [
      skyRef.current,
      farRef.current,
      midRef.current,
      fgRef.current,
    ];

    const applyTransforms = (ny: number, scrollNorm: number) => {
      // Strictly vertical-only depth parallax (tx = 0px permanently):
      // Scales proportionally with viewport height so every layer stays comfortably inside
      // its scale() vertical overscan (zero top/bottom gaps) while foreground ridge + fog
      // cleanly cover David's lower blazer edge across all vertical cursor & scroll positions.
      const baseY = Math.min(8.4, vh * 0.0094);
      const effY = Math.max(-1, Math.min(1.5, ny + scrollNorm * 0.52));
      const els = getLayerEls();

      for (let i = 0; i < LAYERS.length; i++) {
        const el = els[i];
        if (!el) continue;
        const { mult, scale } = LAYERS[i];
        const ty = (-effY * baseY * mult).toFixed(2);
        // Acceleration off: a 2D transform keeps the plates out of their own compositor layers (the
        // CPU compositor blends each layer every frame, and this tier has no parallax, so the plates
        // never move against each other); the other tiers keep the 3D transform.
        el.style.transform = softwareTier
          ? `translate(0px, ${ty}px) scale(${scale})`
          : `translate3d(0px, ${ty}px, 0) scale(${scale})`;
      }
    };

    // Snap the scroll state to the live scroll position and apply the rest
    // overscan transforms. Runs at mount and on every pause or resume flip: the
    // effect used to be rebuilt on `[paused]` and did exactly this each time, on
    // every path (including `?without=hero-plates` and the software tier).
    const resnap = () => {
      lastVw = window.innerWidth || 0;
      vh = window.innerHeight || 900;
      reduceMotion = motionQuery.matches;
      // The software tier has no parallax (no scroll listener below): its layers stay at rest. Snapping the scroll
      // position here would leave them offset after any visit to a paused Hero (the prewarm tour, or a visitor who scrolls
      // down and back up).
      if (!reduceMotion && getClientGpuTier() !== "software") {
        const initialScroll = readScrollProgress();
        parallaxStateRef.current.curScrollY = initialScroll;
        parallaxStateRef.current.targetScrollY = initialScroll;
      }
      applyTransforms(
        reduceMotion ? 0 : parallaxStateRef.current.curY,
        reduceMotion ? 0 : parallaxStateRef.current.curScrollY
      );
    };
    resnap();

    // Set by the full path below; stays null on the early-return paths.
    let wakeNow: (() => void) | null = null;
    let pauseNow: (() => void) | null = null;
    parallaxControlRef.current = {
      pause: () => {
        pauseNow?.();
        resnap();
      },
      resume: () => {
        resnap();
        wakeNow?.();
      },
    };

    // `?without=hero-plates`: rest transforms only, no parallax effect (P0-05).
    if (!layerEnabled("hero-plates")) {
      return () => {
        parallaxControlRef.current = null;
      };
    }

    if (getClientGpuTier() === "software") {
      for (const el of getLayerEls()) {
        if (el) el.style.willChange = "auto";
      }
      return () => {
        parallaxControlRef.current = null;
      };
    }

    const tickProbe = loopProbe({ id: "hero-plates:parallax", layer: "hero-plates" });
    const tick = (now: number) => {
      const t0 = tickProbe.begin();
      rafId = 0;
      if (pausedRef.current || reduceMotion) {
        tickProbe.setActive(false);
        tickProbe.end(t0, false);
        return;
      }

      const dt = lastTime > 0 ? Math.min((now - lastTime) * 0.001, 0.05) : 0.016;
      lastTime = now;

      const st = parallaxStateRef.current;
      // `?freeze`: snap to the target (kinematics only).
      const lerp = isFrozen() ? 1 : 1 - Math.exp(-dt * 7.5);
      st.curY += (st.targetY - st.curY) * lerp;
      st.curScrollY += (st.targetScrollY - st.curScrollY) * lerp;

      const dy = Math.abs(st.targetY - st.curY);
      const ds = Math.abs(st.targetScrollY - st.curScrollY);

      if (dy < 0.0005 && ds < 0.0005) {
        st.curY = st.targetY;
        st.curScrollY = st.targetScrollY;
        applyTransforms(st.curY, st.curScrollY);
        lastTime = 0;
        tickProbe.setActive(false);
        tickProbe.end(t0, true);
        return; // Sleep at 0% CPU once settled
      }

      applyTransforms(st.curY, st.curScrollY);
      rafId = requestAnimationFrame(tick);
      tickProbe.end(t0, true);
    };

    const wake = () => {
      if (pausedRef.current || reduceMotion) return;
      if (!rafId) {
        lastTime = 0;
        rafId = requestAnimationFrame(tick);
        tickProbe.setActive(true);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (pausedRef.current || reduceMotion) return;
      if (window.scrollY > vh * 0.92) return;
      const ny = Math.max(-1, Math.min(1, (e.clientY / Math.max(vh, 1)) * 2 - 1));
      parallaxStateRef.current.targetY = ny;
      wake();
    };

    const onPointerLeave = () => {
      if (pausedRef.current) return;
      parallaxStateRef.current.targetY = 0;
      wake();
    };

    const onScroll = () => {
      if (pausedRef.current || reduceMotion) return;
      parallaxStateRef.current.targetScrollY = readScrollProgress();
      wake();
    };

    const onResize = () => {
      const nextVw = window.innerWidth || 0;
      const nextVh = window.innerHeight || 900;
      if (coarsePointer && nextVw === lastVw && Math.abs(nextVh - vh) < 150) {
        return;
      }
      lastVw = nextVw;
      vh = nextVh;
      if (!reduceMotion) {
        parallaxStateRef.current.targetScrollY = readScrollProgress();
      }
      applyTransforms(
        reduceMotion ? 0 : parallaxStateRef.current.curY,
        reduceMotion ? 0 : parallaxStateRef.current.curScrollY
      );
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      if (reduceMotion) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        tickProbe.setActive(false);
        parallaxStateRef.current.curY = 0;
        parallaxStateRef.current.targetY = 0;
        parallaxStateRef.current.curScrollY = 0;
        parallaxStateRef.current.targetScrollY = 0;
        applyTransforms(0, 0);
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);

    const st = parallaxStateRef.current;
    const isMidFlight = () =>
      Math.abs(st.targetY - st.curY) > 0.0005 ||
      Math.abs(st.targetScrollY - st.curScrollY) > 0.0005;

    pauseNow = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      tickProbe.setActive(false);
    };
    // Resume smoothly if the parallax was mid-flight when unpaused
    wakeNow = () => {
      if (isMidFlight()) wake();
    };
    if (isMidFlight()) wake();

    return () => {
      parallaxControlRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      tickProbe.setActive(false);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  // Lightweight procedural WebGL2 (with 2D fallback) drifting valley fog canvas
  // Deferred 1 RAF after hero mount so hero imagery paints instantaneously first;
  // capped at 60 Hz and hard-paused once Zone B liquid wave covers bottom 34% (scrollY > 0.40 * vh).
  useEffect(() => {
    const canvas = fogCanvasRef.current;
    if (!canvas) return;
    // `?without=hero-fog` (P0-05): no context, loop or listener.
    if (!layerEnabled("hero-fog")) return;
    const nullFog = layerNull("hero-fog");

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;
    let gpuTier: GpuTier = getClientGpuTier();
    let disposed = false;
    let initialized = false;
    let initRafId = 0;
    let rafId = 0;
    let simTime = 18.0; // Start mid-drift so opening frame already has organic wisps
    let lastTimestamp = 0;
    let presence = settledRef.current ? 1.0 : 0.86;
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    let lastVw = window.innerWidth || 0;
    let vh = window.innerHeight || 900;
    const isScrollBlocked = () =>
      gpuTier === "software"
        ? window.scrollY > FOG_SOFTWARE_OCCLUSION_PX
        : window.scrollY > vh * FOG_OCCLUSION_VH_RATIO;
    let scrollOccluded = isScrollBlocked();

    let gl: WebGL2RenderingContext | null = null;
    let parallelExt: KHRParallelShaderCompile | null = null;
    let pendingProg: PendingFogProgram | null = null;
    let compilePollRafId = 0;
    let programReady = false;
    let program: WebGLProgram | null = null;
    let vao: WebGLVertexArrayObject | null = null;
    let uTimeLoc: WebGLUniformLocation | null = null;
    let uResLoc: WebGLUniformLocation | null = null;
    let uParallaxLoc: WebGLUniformLocation | null = null;
    let uPresenceLoc: WebGLUniformLocation | null = null;
    let ctx2d: CanvasRenderingContext2D | null = null;

    const cancelCompilePoll = () => {
      if (compilePollRafId) {
        cancelAnimationFrame(compilePollRafId);
        compilePollRafId = 0;
      }
    };

    const clearPendingProgram = () => {
      if (gl && pendingProg) {
        gl.deleteShader(pendingProg.vs);
        gl.deleteShader(pendingProg.fs);
        gl.deleteProgram(pendingProg.program);
        pendingProg = null;
      }
    };

    const syncCanvasSize = () => {
      if (!initialized || (!programReady && !ctx2d) || disposed) return;
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, Math.round(rect.width || window.innerWidth));
      const cssH = Math.max(1, Math.round(rect.height || window.innerHeight * 0.34));
      let targetW: number;
      let targetH: number;
      if (gl && program) {
        if (gpuTier === "low") {
          targetW = Math.min(360, Math.max(160, Math.round(cssW * 0.25)));
          targetH = Math.min(120, Math.max(56, Math.round(cssH * 0.28)));
        } else {
          // Smooth low-frequency valley mist looks silkier bilinearly filtered from <=480x160
          targetW = Math.min(480, Math.max(160, Math.round(cssW * 0.32)));
          targetH = Math.min(160, Math.max(64, Math.round(cssH * 0.32)));
        }
      } else {
        targetW = Math.min(320, Math.max(120, Math.round(cssW * 0.2)));
        targetH = Math.min(100, Math.max(48, Math.round(cssH * 0.25)));
      }
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      if (gl && program && programReady) {
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
    };

    const drawFrame = () => {
      if (disposed || !initialized || (!programReady && !ctx2d)) return;
      const w = canvas.width;
      const h = canvas.height;
      if (w === 0 || h === 0) return;

      const st = parallaxStateRef.current;
      const effY = reduceMotion
        ? 0
        : Math.max(-1, Math.min(1.5, st.curY + st.curScrollY * 0.52));

      if (nullFog) {
        // `?null=1`: clear-only draw at the same cadence.
        if (gl) nullDraw(gl);
        else if (ctx2d) nullDraw(ctx2d);
      } else if (gl && program && programReady && vao) {
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform1f(uTimeLoc, simTime);
        gl.uniform2f(uResLoc, w, h);
        gl.uniform2f(uParallaxLoc, 0, effY);
        gl.uniform1f(uPresenceLoc, presence);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else if (ctx2d) {
        ctx2d.clearRect(0, 0, w, h);
        // Base valley mist gradient
        const baseGrad = ctx2d.createLinearGradient(0, h, 0, 0);
        baseGrad.addColorStop(0, `rgba(249, 246, 240, ${(0.84 * presence).toFixed(3)})`);
        baseGrad.addColorStop(0.42, `rgba(247, 245, 239, ${(0.42 * presence).toFixed(3)})`);
        baseGrad.addColorStop(0.85, "rgba(247, 245, 239, 0)");
        ctx2d.fillStyle = baseGrad;
        ctx2d.fillRect(0, 0, w, h);

        // Drifting warm-white valley mist puffs (vertical-only parallax coupling)
        for (let i = 0; i < 8; i++) {
          const speed = 0.012 + (i % 3) * 0.006;
          const phase = ((i * 0.17 + simTime * speed) % 1.4) - 0.2;
          const cx = phase * w;
          const cy =
            h * (0.62 + Math.sin(i * 1.9 + simTime * 0.2) * 0.14) - effY * 9;
          const rx = w * (0.22 + (i % 4) * 0.05);
          const ry = h * (0.34 + (i % 3) * 0.08);
          ctx2d.save();
          ctx2d.translate(cx, cy);
          ctx2d.scale(1, ry / rx);
          const g = ctx2d.createRadialGradient(0, 0, 0, 0, 0, rx);
          g.addColorStop(0, `rgba(253, 250, 244, ${(0.34 * presence).toFixed(3)})`);
          g.addColorStop(0.55, `rgba(247, 245, 239, ${(0.14 * presence).toFixed(3)})`);
          g.addColorStop(1, "rgba(247, 245, 239, 0)");
          ctx2d.fillStyle = g;
          ctx2d.beginPath();
          ctx2d.arc(0, 0, rx, 0, Math.PI * 2);
          ctx2d.fill();
          ctx2d.restore();
        }
      }
    };

    const fogProbe = loopProbe({ id: "hero-fog:loop", layer: "hero-fog" });
    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTimestamp = 0;
      fogProbe.setActive(false);
    };

    const loop = (timestamp: number) => {
      const t0 = fogProbe.begin();
      rafId = 0;
      if (
        disposed ||
        pausedRef.current ||
        scrollOccluded ||
        document.hidden ||
        reduceMotion
      ) {
        lastTimestamp = 0;
        fogProbe.setActive(false);
        fogProbe.end(t0, false);
        return;
      }

      const minInterval =
        gpuTier === "software"
          ? FOG_SOFTWARE_INTERVAL_MS
          : gpuTier === "low"
            ? FOG_LOW_INTERVAL_MS
            : FOG_HIGH_INTERVAL_MS;

      // Pace slow valley fog by GPU tier (30 Hz high, 24 Hz low, 15 Hz software Canvas2D)
      if (lastTimestamp > 0) {
        const elapsedMs = timestamp - lastTimestamp;
        if (elapsedMs < minInterval) {
          rafId = requestAnimationFrame(loop);
          fogProbe.end(t0, false);
          return;
        }
        const dt = frameDt(Math.min(elapsedMs * 0.001, 0.08));
        lastTimestamp = timestamp;
        simTime += dt;

        const targetPresence = settledRef.current ? 1.0 : 0.86;
        presence += (targetPresence - presence) * (1 - Math.exp(-dt * 2.4));
      } else {
        lastTimestamp = timestamp;
        const dt = frameDt(minInterval / 1000);
        simTime += dt;

        const targetPresence = settledRef.current ? 1.0 : 0.86;
        presence += (targetPresence - presence) * (1 - Math.exp(-dt * 2.4));
      }

      drawFrame();
      rafId = requestAnimationFrame(loop);
      fogProbe.end(t0, true);
    };

    const completeFogSetup = (rafTimestamp = 0) => {
      if (disposed || !gl || !pendingProg) return;
      const pending = pendingProg;
      pendingProg = null;
      program = finalizeFogProgram(gl, pending);
      if (program) {
        if (!vao) vao = gl.createVertexArray();
        uTimeLoc = gl.getUniformLocation(program, "uTime");
        uResLoc = gl.getUniformLocation(program, "uResolution");
        uParallaxLoc = gl.getUniformLocation(program, "uParallax");
        uPresenceLoc = gl.getUniformLocation(program, "uPresence");
        programReady = true;
      } else {
        ctx2d = canvas.getContext("2d");
      }
      syncCanvasSize();
      drawFrame();
      if (!reduceMotion && (programReady || ctx2d)) {
        startLoop(rafTimestamp);
      }
    };

    const startFogCompilePipeline = (rafTimestamp = 0) => {
      if (disposed || !gl) return;
      cancelCompilePoll();
      clearPendingProgram();
      programReady = false;
      pendingProg = startFogProgramLink(gl);
      if (!pendingProg) {
        ctx2d = canvas.getContext("2d");
        syncCanvasSize();
        drawFrame();
        if (!reduceMotion && ctx2d) startLoop(rafTimestamp);
        return;
      }
      if (!parallelExt) {
        completeFogSetup(rafTimestamp);
        return;
      }
      const ext = parallelExt;
      const poll = (now: number) => {
        compilePollRafId = 0;
        if (disposed || !gl || !pendingProg) return;
        if (gl.isContextLost()) return;
        if (
          gl.getProgramParameter(
            pendingProg.program,
            ext.COMPLETION_STATUS_KHR
          )
        ) {
          completeFogSetup(now);
        } else {
          compilePollRafId = requestAnimationFrame(poll);
        }
      };
      compilePollRafId = requestAnimationFrame(poll);
    };

    const initFogRenderer = (rafTimestamp = 0) => {
      if (disposed || initialized) return;
      initialized = true;

      if (gpuTier === "software") {
        ctx2d = canvas.getContext("2d");
        presence = 1.0;
        syncCanvasSize();
        drawFrame();
        return;
      }

      // Unified high-performance WebGL2 adapter (avoid dual-GPU copies); keep <=480x160
      gl = canvas.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });

      if (gl) {
        const detected = detectGpuTierFromContext(gl);
        if (detected === "software" || detected === "low") {
          gpuTier = detected;
        }
        parallelExt = gl.getExtension(
          "KHR_parallel_shader_compile"
        ) as KHRParallelShaderCompile | null;
        startFogCompilePipeline(rafTimestamp);
        return;
      }

      ctx2d = canvas.getContext("2d");
      syncCanvasSize();
      drawFrame();
      if (!reduceMotion) {
        startLoop(rafTimestamp);
      }
    };

    const startLoop = (anchorTimestamp = 0) => {
      if (disposed || gpuTier === "software") return;
      scrollOccluded = isScrollBlocked();
      if (pausedRef.current || scrollOccluded || document.hidden) return;
      if (!initialized) {
        // Wait for deferred initial RAF if already pending; otherwise initialize immediately on resume
        if (!initRafId) {
          initFogRenderer();
        }
        return;
      }
      if (!programReady && !ctx2d) return;
      if (reduceMotion) {
        drawFrame();
        return;
      }
      if (!rafId) {
        // Anchor directly in RAF timestamp domain when called from an active RAF callback
        lastTimestamp = anchorTimestamp;
        rafId = requestAnimationFrame(loop);
        fogProbe.setActive(true);
      }
    };

    const syncScrollOcclusion = () => {
      const nextOccluded = isScrollBlocked();
      if (nextOccluded === scrollOccluded) return;
      scrollOccluded = nextOccluded;
      if (scrollOccluded) {
        stopLoop();
      } else if (!pausedRef.current && !document.hidden) {
        startLoop();
      }
    };

    const onResize = () => {
      const nextVw = window.innerWidth || 0;
      const nextVh = window.innerHeight || 900;
      if (coarsePointer && nextVw === lastVw && Math.abs(nextVh - vh) < 150) {
        return;
      }
      lastVw = nextVw;
      vh = nextVh;
      syncScrollOcclusion();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelCompilePoll();
      clearPendingProgram();
      programReady = false;
      stopLoop();
    };

    const onContextRestored = () => {
      if (disposed || !gl) return;
      if (program) {
        gl.deleteProgram(program);
        program = null;
      }
      startFogCompilePipeline();
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      if (reduceMotion) {
        stopLoop();
        drawFrame();
      } else {
        startLoop();
      }
    };

    const observer = new ResizeObserver(() => {
      if (!initialized) return;
      syncCanvasSize();
      if (!scrollOccluded && !pausedRef.current) {
        drawFrame();
      }
    });
    observer.observe(canvas);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    window.addEventListener("scroll", syncScrollOcclusion, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    fogControlRef.current = { start: () => startLoop(), stop: stopLoop };

    // Defer WebGL2 shader compile by 1 RAF so Hero imagery paints instantaneously on frame 0
    initRafId = requestAnimationFrame((initTimestamp) => {
      initRafId = 0;
      if (disposed) return;
      scrollOccluded = isScrollBlocked();
      if (pausedRef.current || scrollOccluded || document.hidden) return;
      initFogRenderer(initTimestamp);
    });

    return () => {
      disposed = true;
      fogControlRef.current = null;
      if (initRafId) {
        cancelAnimationFrame(initRafId);
        initRafId = 0;
      }
      cancelCompilePoll();
      stopLoop();
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      window.removeEventListener("scroll", syncScrollOcclusion);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
      clearPendingProgram();
      if (gl) {
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    };
  }, []);

  return (
    <>
      {/* Rear atmospheric landscape (z-0): sits behind DAVID (z-[2]) and David's particle bust (z-10) */}
      <div
        aria-hidden="true"
        data-hero-layer=""
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
      >
        {/* Layer 1: Pale periwinkle dawn sky + live volumetric drifting clouds behind far alpine ridge (0.25x parallax) */}
        <div
          ref={skyRef}
          className="absolute inset-0"
          style={{
            transform: "translate3d(0px, 0px, 0) scale(1.04)",
            willChange: "transform",
          }}
        >
          <Image
            src="/hero/d02/sky-dawn.webp"
            alt=""
            fill
            unoptimized
            priority
            draggable={false}
            sizes="100vw"
            className="object-cover object-center"
            data-perf-layer="hero-plates"
            data-perf-null="hero-plates"
          />
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[70%]"
            data-perf-layer="hero-clouds"
          >
            <CloudShader
              className="h-full w-full"
              active={!paused}
              horizonFade
              count={6}
              scale={0.68}
              speed={0.4}
              initialTime={13}
              renderScale={0.75}
              maxScrollVh={0.95}
              skyTopColor="#7895B2"
              skyBottomColor="#D6DCE1"
              cloudColor="#FBF8F2"
            />
          </div>
        </div>

        {/* Layer 2: Distant misty blue-grey alpine mountain range silhouettes (0.65x parallax) */}
        <div
          ref={farRef}
          className="absolute inset-0"
          style={{
            transform: "translate3d(0px, 0px, 0) scale(1.06)",
            willChange: "transform",
          }}
        >
          <div className="absolute inset-0 -translate-y-[9%] sm:translate-y-0">
            <Image
              src="/hero/d02/far-mountains.webp"
              alt=""
              fill
              unoptimized
              priority
              draggable={false}
              sizes="100vw"
              className="object-cover object-center"
              data-perf-layer="hero-plates"
              data-perf-null="hero-plates"
            />
          </div>
        </div>

        {/* Layer 3: Sunlit velvety rolling emerald pastures behind DAVID and bust (1.2x parallax) */}
        <div
          ref={midRef}
          className="absolute inset-0"
          style={{
            transform: "translate3d(0px, 0px, 0) scale(1.08)",
            willChange: "transform",
          }}
        >
          <div className="absolute inset-0 scale-[1.06] -translate-y-[8%] sm:scale-100 sm:translate-y-0">
            <Image
              src="/hero/d02/mid-emerald-hills.webp"
              alt=""
              fill
              unoptimized
              priority
              draggable={false}
              sizes="100vw"
              className="object-cover object-center"
              data-perf-layer="hero-plates"
              data-perf-null="hero-plates"
            />
          </div>
        </div>
      </div>

      {/* Foreground depth plane (z-20): rises cleanly IN FRONT OF David's lower blazer + drifting valley fog */}
      <div
        aria-hidden="true"
        data-hero-layer=""
        className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none"
      >
        {/* Layer 4: Closer foreground sunlit emerald hill ridge framing David's lower chest (2.5x parallax) */}
        <div
          ref={fgRef}
          className="absolute inset-0"
          style={{
            transform: "translate3d(0px, 0px, 0) scale(1.10)",
            willChange: "transform",
          }}
        >
          <div className="absolute inset-0 scale-[1.12] -translate-y-[10%] sm:scale-100 sm:translate-y-0">
            <Image
              src="/hero/d02/fg-emerald-ridge.webp"
              alt=""
              fill
              unoptimized
              priority
              draggable={false}
              sizes="100vw"
              className="object-cover object-center"
              data-perf-layer="hero-plates"
              data-perf-null="hero-plates"
            />
          </div>
        </div>

        {/* Layer 5: Live procedural WebGL2 drifting warm-white alpine valley fog across bottom ~22% */}
        <canvas
          ref={fogCanvasRef}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%] w-full"
        />
      </div>
    </>
  );
}
