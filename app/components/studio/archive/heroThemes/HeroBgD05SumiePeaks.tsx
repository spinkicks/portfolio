"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import type { HeroBgProps } from "../../heroThemes/types";

/* -------------------------------------------------------------------------- */
/*                     Procedural Washi & Fukibokashi Sky                     */
/* -------------------------------------------------------------------------- */

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Renders the serene Kyoto handmade kozo washi paper backdrop with a subtle
 * hand-wiped pale Prussian-blue fukibokashi top wash (top ~25%), horizontal
 * baren woodblock rub striations, organic mulberry fibers, and tactile paper
 * tooth. Drawn once on mount/resize for 0% ongoing GPU cost.
 */
function paintWashiFukibokashi(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number
) {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const w = Math.max(1, Math.round(cssWidth * dpr));
  const h = Math.max(1, Math.round(cssHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;

  // 1. Base warm handmade kozo washi ivory (#F2EFE6) with soft radial luminance
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, "#EEECE4");
  baseGrad.addColorStop(0.24, "#F3F0E7");
  baseGrad.addColorStop(0.62, "#F2EFE6");
  baseGrad.addColorStop(1.0, "#F5F3EC");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle gallery center warmth behind portrait and DAVID letterforms
  const centerGlow = ctx.createRadialGradient(
    w * 0.5,
    h * 0.44,
    w * 0.05,
    w * 0.5,
    h * 0.46,
    w * 0.62
  );
  centerGlow.addColorStop(0.0, "rgba(251, 249, 243, 0.55)");
  centerGlow.addColorStop(0.6, "rgba(244, 241, 232, 0.16)");
  centerGlow.addColorStop(1.0, "rgba(229, 224, 212, 0.24)");
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, w, h);

  // 2. Hand-wiped pale Prussian-blue fukibokashi wash fading softly from top ~25%
  // Uses smooth radial + organic curved wash passes with zero hard horizontal cutoff
  const rand = mulberry32(20260505);
  const fukiBands = 14;
  for (let i = 0; i < fukiBands; i++) {
    const t = i / (fukiBands - 1);
    const bandBottom = h * (0.08 + t * 0.28);
    const waveAmp = h * (0.012 + t * 0.022);
    const phaseA = rand() * Math.PI * 2;
    const phaseB = rand() * Math.PI * 2;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);

    const steps = 32;
    for (let s = steps; s >= 0; s--) {
      const u = s / steps;
      const x = u * w;
      const edgeDip = Math.pow(Math.abs(u - 0.52) * 1.55, 1.9) * h * 0.032;
      const organic =
        Math.sin(u * Math.PI * 2.6 + phaseA) * waveAmp * 0.65 +
        Math.cos(u * Math.PI * 5.4 + phaseB) * waveAmp * 0.35;
      ctx.lineTo(x, bandBottom + edgeDip + organic);
    }
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, 0, 0, bandBottom + waveAmp + h * 0.06);
    const alphaTop = (1 - t) * 0.09 + 0.014;
    grad.addColorStop(0.0, `rgba(116, 152, 174, ${alphaTop.toFixed(4)})`);
    grad.addColorStop(0.42, `rgba(148, 177, 193, ${(alphaTop * 0.45).toFixed(4)})`);
    grad.addColorStop(0.76, `rgba(186, 204, 212, ${(alphaTop * 0.12).toFixed(4)})`);
    grad.addColorStop(1.0, "rgba(242, 239, 230, 0)");
    ctx.fillStyle = grad;
    ctx.fill();
  }

  // Smooth full-depth Prussian slate-blue top lip fading invisibly by y = 34%
  const topWash = ctx.createLinearGradient(0, 0, 0, h * 0.36);
  topWash.addColorStop(0.0, "rgba(115, 149, 171, 0.33)");
  topWash.addColorStop(0.22, "rgba(148, 176, 192, 0.18)");
  topWash.addColorStop(0.52, "rgba(186, 203, 210, 0.065)");
  topWash.addColorStop(0.78, "rgba(218, 224, 222, 0.015)");
  topWash.addColorStop(1.0, "rgba(242, 239, 230, 0)");
  ctx.fillStyle = topWash;
  ctx.fillRect(0, 0, w, h * 0.38);

  // Soft cloudy hake-brush mottled airiness inside the fukibokashi sky
  ctx.save();
  for (let i = 0; i < 24; i++) {
    const cx = rand() * w;
    const cy = rand() * h * 0.21;
    const rx = w * (0.09 + rand() * 0.16);
    const ry = h * (0.03 + rand() * 0.055);
    const fade = Math.max(0, 1 - cy / (h * 0.24));
    const isLight = rand() > 0.45;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
    if (isLight) {
      g.addColorStop(0, `rgba(246, 244, 236, ${(0.11 * fade).toFixed(4)})`);
    } else {
      g.addColorStop(0, `rgba(116, 148, 168, ${(0.075 * fade).toFixed(4)})`);
    }
    g.addColorStop(1, "rgba(242, 239, 230, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // 4. Tactile handmade kozo paper tooth (256px seamless organic micro-grain)
  const tileSize = 256;
  const tileCanvas = document.createElement("canvas");
  tileCanvas.width = tileSize;
  tileCanvas.height = tileSize;
  const tctx = tileCanvas.getContext("2d");
  if (tctx) {
    const imgData = tctx.createImageData(tileSize, tileSize);
    const px = imgData.data;
    const grainRand = mulberry32(991731);
    for (let i = 0; i < px.length; i += 4) {
      const n = (grainRand() + grainRand() - 1.0) * 0.5;
      const dark = n < 0;
      px[i] = dark ? 118 : 255;
      px[i + 1] = dark ? 110 : 252;
      px[i + 2] = dark ? 96 : 244;
      px[i + 3] = Math.round(Math.abs(n) * 14);
    }
    tctx.putImageData(imgData, 0, 0);
    const pattern = ctx.createPattern(tileCanvas, "repeat");
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
    }
  }

  // 5. Delicate organic kozo mulberry bark fibers embedded in the washi sheet
  ctx.save();
  ctx.lineCap = "round";
  const fiberCount = Math.min(220, Math.max(120, Math.round((cssWidth * cssHeight) / 6800)));
  for (let i = 0; i < fiberCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = (7 + rand() * 24) * dpr;
    const ang = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * len * 0.55;
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    const cx = (x + x2) * 0.5 - Math.sin(ang) * bend;
    const cy = (y + y2) * 0.5 + Math.cos(ang) * bend;

    const pale = rand() > 0.72;
    ctx.strokeStyle = pale
      ? `rgba(255, 253, 246, ${(0.14 + rand() * 0.16).toFixed(3)})`
      : `rgba(154, 141, 118, ${(0.065 + rand() * 0.095).toFixed(3)})`;
    ctx.lineWidth = (0.45 + rand() * 0.75) * dpr;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/*                  Live WebGL2 Drifting White Mountain Mist                  */
/* -------------------------------------------------------------------------- */

const MIST_VS = `#version 300 es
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
 * Silky multi-strata billowing white mountain valley fog rendered at low GPU
 * cost (~0.15ms/frame) with early-out on the upper sky half. Veils the bottom
 * ~26-28% in front of David's lower blazer and flows organically behind the
 * outer foreground pine crags.
 */
const MIST_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uPointer;

const mat2 OCT_ROT = mat2(0.80, -0.60, 0.60, 0.80);

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  // Quintic C2 smoothstep eliminates all diamond/grid faceting in soft clouds
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float sum = 0.0;
  float amp = 0.56;
  sum += amp * vnoise(p);
  p = OCT_ROT * (p * 2.04) + vec2(13.7, 7.3);
  amp *= 0.5;
  sum += amp * vnoise(p);
  p = OCT_ROT * (p * 2.02) + vec2(29.1, 19.4);
  amp *= 0.48;
  sum += amp * vnoise(p);
  return sum / 0.974;
}

void main() {
  // uv.y: 0.0 = top edge, 1.0 = bottom edge
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);

  // Early-out above y = 0.56: zero FBM cost across upper 56% of viewport
  if (uv.y < 0.56) {
    fragColor = vec4(0.0);
    return;
  }

  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float t = uTime;

  // Strictly vertical-only depth parallax (zero horizontal pointer shift)
  vec2 pFar = vec2(0.0, uPointer.y * 0.016);
  vec2 pMid = vec2(0.0, uPointer.y * 0.024);
  vec2 pNear = vec2(0.0, uPointer.y * 0.030);

  // Lift luminous mist gently behind left/right foreground pine crags while
  // letting David's upper ~74% blazer read crisp and dark in the center
  float distCenter = abs(uv.x - 0.5);
  float flankLift = 0.095 * smoothstep(0.22, 0.46, distCenter);

  // --- Stratum 1: Soft receding valley mist bank behind outer pines & lower blazer ---
  vec2 q1 = vec2((uv.x + pFar.x) * aspect * 1.55 - t * 0.017, (uv.y + pFar.y) * 3.3);
  float w1 = vnoise(q1 * 0.85 + vec2(t * 0.008, 2.4));
  float n1 = fbm3(q1 + vec2(w1 * 0.55, w1 * 0.25));
  float top1 = 0.758 - flankLift + (n1 - 0.5) * 0.135;
  float alpha1 = smoothstep(top1, top1 + 0.115, uv.y) * (0.46 + 0.34 * n1);

  // --- Stratum 2: Primary billowing white mountain fog veiling bottom ~26% of blazer ---
  vec2 q2 = vec2((uv.x + pMid.x) * aspect * 2.25 - t * 0.029, (uv.y + pMid.y) * 4.5);
  float w2 = vnoise(q2 * 0.75 + vec2(-t * 0.013, 8.1));
  float n2 = fbm3(q2 + vec2(w2 * 0.65, -w2 * 0.22));
  float centerHold = 0.016 * (1.0 - smoothstep(0.0, 0.26, distCenter));
  float top2 = 0.782 + centerHold - flankLift * 0.50 + (n2 - 0.5) * 0.12;
  float billow2 = smoothstep(top2, top2 + 0.092, uv.y);
  // Smoothly dissolve blazer cutoff (around y = 0.865) into organic billowing cloud
  float floorSeal = smoothstep(0.832, 0.925, uv.y);
  float alpha2 = clamp(billow2 * (0.76 + 0.26 * n2) + floorSeal * 0.45, 0.0, 0.975);

  // --- Stratum 3: Gossamer wind-swept cumulus wisps across lower ~22% ---
  vec2 q3 = vec2((uv.x + pNear.x) * aspect * 3.0 - t * 0.046, (uv.y + pNear.y) * 7.4);
  float n3 = fbm3(q3 + vec2(n2 * 0.42, 14.3));
  float top3 = 0.798 - flankLift * 0.42 + (n3 - 0.5) * 0.105;
  float ribbonMask = smoothstep(top3, top3 + 0.078, uv.y) * (1.0 - smoothstep(0.92, 1.0, uv.y) * 0.30);
  float alpha3 = ribbonMask * smoothstep(0.34, 0.74, n3) * 0.40;

  // Composite strata smoothly
  float totalAlpha = 1.0 - (1.0 - alpha1 * 0.78) * (1.0 - alpha2) * (1.0 - alpha3);
  totalAlpha = clamp(max(totalAlpha, smoothstep(0.865, 0.965, uv.y) * 0.96), 0.0, 0.985);

  // Painterly Kyoto cloud-mist palette: luminous warm white billows over soft pearl troughs
  vec3 cPearlShadow = vec3(0.878, 0.884, 0.872);
  vec3 cWashiMist   = vec3(0.952, 0.943, 0.916);
  vec3 cLuminousTop = vec3(0.992, 0.987, 0.972);

  float crestLight = clamp(n2 * 0.62 + n3 * 0.52 + (1.0 - smoothstep(0.76, 0.96, uv.y)) * 0.20, 0.0, 1.0);
  vec3 mistCol = mix(cPearlShadow, cWashiMist, smoothstep(0.20, 0.64, crestLight));
  mistCol = mix(mistCol, cLuminousTop, smoothstep(0.56, 0.94, crestLight) * 0.86);

  // Blend cleanly into warm kozo paper ivory right at the very bottom lip
  mistCol = mix(mistCol, vec3(0.957, 0.949, 0.922), smoothstep(0.90, 1.0, uv.y) * 0.55);

  // Premultiplied alpha output for crisp, halo-free compositing
  fragColor = vec4(mistCol * totalAlpha, totalAlpha);
}
`;

interface MistRenderer {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject | null;
  uResolution: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uPointer: WebGLUniformLocation | null;
  dispose: () => void;
}

function createMistRenderer(canvas: HTMLCanvasElement): MistRenderer | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  const compile = (type: number, src: string): WebGLShader | null => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const vs = compile(gl.VERTEX_SHADER, MIST_VS);
  const fs = compile(gl.FRAGMENT_SHADER, MIST_FS);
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

  const vao = gl.createVertexArray();
  const uResolution = gl.getUniformLocation(program, "uResolution");
  const uTime = gl.getUniformLocation(program, "uTime");
  const uPointer = gl.getUniformLocation(program, "uPointer");

  return {
    gl,
    program,
    vao,
    uResolution,
    uTime,
    uPointer,
    dispose: () => {
      if (vao) gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    },
  };
}

function drawMist2DFallback(
  canvas: HTMLCanvasElement,
  time: number,
  py: number
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Soft billowing layered valley fog fallback
  const baseGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
  baseGrad.addColorStop(0.0, "rgba(248, 246, 240, 0)");
  baseGrad.addColorStop(0.45, "rgba(248, 246, 240, 0.62)");
  baseGrad.addColorStop(0.82, "rgba(246, 244, 237, 0.92)");
  baseGrad.addColorStop(1.0, "rgba(245, 243, 236, 0.97)");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  const puffs = 7;
  for (let i = 0; i < puffs; i++) {
    const phase = (i / puffs + time * 0.012) % 1.25;
    const cx = (phase - 0.12) * w;
    const cy = h * (0.80 + Math.sin(i * 1.9 + time * 0.35) * 0.035) - py * 14;
    const rx = w * (0.24 + (i % 3) * 0.06);
    const ry = h * 0.13;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    g.addColorStop(0, "rgba(252, 250, 245, 0.45)");
    g.addColorStop(0.6, "rgba(245, 242, 234, 0.18)");
    g.addColorStop(1, "rgba(245, 242, 234, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/*                     Twin Sumi-e Ink Swallow Silhouettes                    */
/* -------------------------------------------------------------------------- */

function SumieSwallowLeft({
  wingRef,
}: {
  wingRef: React.RefObject<SVGGElement | null>;
}) {
  return (
    <svg
      viewBox="0 0 88 54"
      className="h-auto w-[46px] sm:w-[54px]"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="d05-swallow-a-wing" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1B222A" stopOpacity="0.92" />
          <stop offset="55%" stopColor="#323C47" stopOpacity="0.78" />
          <stop offset="100%" stopColor="#5D6874" stopOpacity="0.52" />
        </linearGradient>
        <linearGradient id="d05-swallow-a-body" x1="10%" y1="20%" x2="90%" y2="85%">
          <stop offset="0%" stopColor="#161C22" stopOpacity="0.95" />
          <stop offset="65%" stopColor="#37414C" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#65707B" stopOpacity="0.48" />
        </linearGradient>
      </defs>
      {/* Far upper banking wing */}
      <g ref={wingRef} style={{ transformOrigin: "36px 26px" }}>
        <path
          d="M35 26 C38 16, 46 8, 56 3 C51 11, 47 18, 42 25 Z"
          fill="url(#d05-swallow-a-wing)"
        />
        {/* Swept trailing lower wing */}
        <path
          d="M36 27 C48 25, 64 21, 77 15 C67 24, 55 30, 41 31 Z"
          fill="url(#d05-swallow-a-wing)"
        />
      </g>
      {/* Streamlined body + expressive forked tail */}
      <path
        d="M20 27 C24 23.5, 31 23, 39 25 C46 27, 52 31, 61 36 C53 34.5, 47 33, 43 32 C49 36, 55 40, 64 44 C51 40.5, 42 36, 33 32.5 C26 30.5, 22 29.5, 17 28.5 C18.5 27.7, 19.2 27.3, 20 27 Z"
        fill="url(#d05-swallow-a-body)"
      />
      {/* Delicate sumi dry-brush wingtip accent */}
      <path
        d="M23 26.2 C28 24.5, 34 24.4, 39 26.2"
        stroke="#151B22"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
    </svg>
  );
}

function SumieSwallowRight({
  wingRef,
}: {
  wingRef: React.RefObject<SVGGElement | null>;
}) {
  return (
    <svg
      viewBox="0 0 84 60"
      className="h-auto w-[42px] sm:w-[49px]"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="d05-swallow-b-wing" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1D242C" stopOpacity="0.88" />
          <stop offset="55%" stopColor="#3B4652" stopOpacity="0.74" />
          <stop offset="100%" stopColor="#6A7682" stopOpacity="0.45" />
        </linearGradient>
        <linearGradient id="d05-swallow-b-body" x1="0%" y1="15%" x2="100%" y2="85%">
          <stop offset="0%" stopColor="#171D24" stopOpacity="0.92" />
          <stop offset="62%" stopColor="#3C4652" stopOpacity="0.76" />
          <stop offset="100%" stopColor="#6D7884" stopOpacity="0.44" />
        </linearGradient>
      </defs>
      {/* Soaring high V-wings */}
      <g ref={wingRef} style={{ transformOrigin: "37px 31px" }}>
        <path
          d="M35 30 C35 18, 39 9, 46 2 C45 12, 43 20, 41 29 Z"
          fill="url(#d05-swallow-b-wing)"
        />
        <path
          d="M38 30 C49 23, 61 17, 73 12 C63 22, 53 29, 43 34 Z"
          fill="url(#d05-swallow-b-wing)"
        />
      </g>
      {/* Curved body + graceful forked swallow tail */}
      <path
        d="M24 34 C27 29.5, 33 28.5, 40 30.5 C46 32.5, 53 36, 63 39 C54 38.5, 48 37.2, 44 36.2 C50 40.5, 57 44.5, 65 48 C53 45, 43 40.5, 34 37.2 C28 35.8, 24 35.6, 20 35.5 C21.5 34.8, 22.8 34.4, 24 34 Z"
        fill="url(#d05-swallow-b-body)"
      />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/*                            HeroBgD05SumiePeaks                             */
/* -------------------------------------------------------------------------- */

const MAX_BASE_PARALLAX_Y = 9.5;
const REAR_PEAKS_PARALLAX = 0.75;
const FG_CRAG_PARALLAX = 2.4;

export default function HeroBgD05SumiePeaks({ paused, settled }: HeroBgProps) {
  const washiCanvasRef = useRef<HTMLCanvasElement>(null);
  const mistCanvasRef = useRef<HTMLCanvasElement>(null);
  const rearPeaksRef = useRef<HTMLDivElement>(null);
  const fgLeftRef = useRef<HTMLDivElement>(null);
  const fgRightRef = useRef<HTMLDivElement>(null);
  const frontMistKissRef = useRef<HTMLDivElement>(null);
  const swallowLeftRef = useRef<HTMLDivElement>(null);
  const swallowRightRef = useRef<HTMLDivElement>(null);
  const swallowLeftWingRef = useRef<SVGGElement>(null);
  const swallowRightWingRef = useRef<SVGGElement>(null);

  // Persistent vertical-only parallax & animation state across pause/resume transitions
  const stateRef = useRef({
    targetY: 0,
    curY: 0,
    targetScrollY: 0,
    curScrollY: 0,
    elapsed: 0,
  });

  // 1. Static handmade kozo washi paper + pale Prussian-blue fukibokashi top wash
  useEffect(() => {
    const canvas = washiCanvasRef.current;
    if (!canvas) return;

    const redraw = () => {
      const parent = canvas.parentElement;
      const cssW = parent?.clientWidth || window.innerWidth;
      const cssH = parent?.clientHeight || window.innerHeight;
      paintWashiFukibokashi(canvas, cssW, cssH);
    };

    redraw();
    window.addEventListener("resize", redraw, { passive: true });
    return () => {
      window.removeEventListener("resize", redraw);
    };
  }, []);

  // 2. Unified RAF loop: mouse parallax, WebGL2 drifting white mist, twin swallows
  //    Completely halts to 0% GPU when `paused === true`.
  useEffect(() => {
    const mistCanvas = mistCanvasRef.current;
    if (!mistCanvas) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: MistRenderer | null = createMistRenderer(mistCanvas);

    const resizeMist = () => {
      const parent = mistCanvas.parentElement;
      const cssW = parent?.clientWidth || window.innerWidth;
      const cssH = parent?.clientHeight || window.innerHeight;
      // Soft atmospheric fog looks silkier with bilinear upscaling at 0.55x DPR
      const scale = Math.min(window.devicePixelRatio || 1, 1.25) * 0.55;
      const w = Math.min(960, Math.max(1, Math.round(cssW * scale)));
      const h = Math.min(600, Math.max(1, Math.round(cssH * scale)));
      if (mistCanvas.width !== w || mistCanvas.height !== h) {
        mistCanvas.width = w;
        mistCanvas.height = h;
      }
      if (renderer) {
        renderer.gl.viewport(0, 0, w, h);
      }
    };

    const readScrollProgress = () =>
      Math.max(0, Math.min(1, window.scrollY / Math.max(window.innerHeight, 1)));

    const renderFrame = (time: number, py: number) => {
      const vh = Math.max(window.innerHeight || 900, 1);
      const baseY = Math.min(MAX_BASE_PARALLAX_Y, vh * 0.0105);

      // Rear misty peaks: 0.75x strictly vertical-only parallax (tx = 0px) + scale(1.06) overscan
      if (rearPeaksRef.current) {
        const ry = -py * baseY * REAR_PEAKS_PARALLAX;
        rearPeaksRef.current.style.transform = `translate3d(0px, ${ry.toFixed(2)}px, 0) scale(1.06)`;
      }

      // Foreground crags: 2.4x strictly vertical-only parallax (tx = 0px) + scale(1.08) overscan
      const fy = -py * baseY * FG_CRAG_PARALLAX;
      const fgTransform = `translate3d(0px, ${fy.toFixed(2)}px, 0) scale(1.08)`;
      if (fgLeftRef.current) {
        fgLeftRef.current.style.transform = fgTransform;
      }
      if (fgRightRef.current) {
        fgRightRef.current.style.transform = fgTransform;
      }

      // Subtle low foreground mist kiss with strictly vertical-only depth parallax (tx = 0px)
      if (frontMistKissRef.current) {
        const ky = Math.cos(time * 0.12) * 3.5 - py * baseY * 1.25;
        frontMistKissRef.current.style.transform = `translate3d(0px, ${ky.toFixed(2)}px, 0)`;
      }

      // Twin delicate sumi-e ink swallows soaring lazily across upper-right sky (zero mouse-X sway)
      if (swallowLeftRef.current) {
        const driftX = Math.sin(time * 0.24) * 18 + Math.cos(time * 0.11) * 7;
        const driftY = Math.sin(time * 0.36 + 0.6) * 7;
        const bank = Math.sin(time * 0.31) * 3.8 - 2.0;
        const sy = driftY - py * baseY * 1.2;
        swallowLeftRef.current.style.transform = `translate3d(${driftX.toFixed(2)}px, ${sy.toFixed(2)}px, 0) rotate(${bank.toFixed(2)}deg)`;
      }
      if (swallowRightRef.current) {
        const driftX = Math.sin(time * 0.24 - 0.55) * 16 + Math.cos(time * 0.13 + 0.4) * 6;
        const driftY = Math.sin(time * 0.36 + 1.45) * 6.5;
        const bank = Math.sin(time * 0.29 + 0.9) * 4.2 + 1.5;
        const sy = driftY - py * baseY * 1.05;
        swallowRightRef.current.style.transform = `translate3d(${driftX.toFixed(2)}px, ${sy.toFixed(2)}px, 0) rotate(${bank.toFixed(2)}deg)`;
      }
      if (swallowLeftWingRef.current) {
        const flap = 1.0 + Math.sin(time * 1.65) * 0.08 * Math.pow(Math.max(0, Math.sin(time * 0.38)), 2);
        swallowLeftWingRef.current.style.transform = `scaleY(${flap.toFixed(3)})`;
      }
      if (swallowRightWingRef.current) {
        const flap = 1.0 + Math.sin(time * 1.55 + 1.1) * 0.08 * Math.pow(Math.max(0, Math.sin(time * 0.35 + 1.4)), 2);
        swallowRightWingRef.current.style.transform = `scaleY(${flap.toFixed(3)})`;
      }

      // Live WebGL2 white mountain mist (vertical-only parallax, uPointer.x = 0)
      if (renderer) {
        const { gl, program, vao, uResolution, uTime, uPointer } = renderer;
        gl.useProgram(program);
        if (vao) gl.bindVertexArray(vao);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(uResolution, mistCanvas.width, mistCanvas.height);
        gl.uniform1f(uTime, time);
        gl.uniform2f(uPointer, 0, py);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        drawMist2DFallback(mistCanvas, time, py);
      }
    };

    resizeMist();

    if (!reducedMotion) {
      const initialScroll = readScrollProgress();
      stateRef.current.curScrollY = initialScroll;
      stateRef.current.targetScrollY = initialScroll;
    }

    const computeEffectiveY = () =>
      reducedMotion
        ? 0
        : Math.max(
            -1,
            Math.min(1.5, stateRef.current.curY + stateRef.current.curScrollY * 0.5)
          );

    // Render one clean static frame immediately (keeps visuals intact even if paused/reducedMotion)
    renderFrame(stateRef.current.elapsed, computeEffectiveY());

    if (paused || reducedMotion) {
      const onResizeStatic = () => {
        resizeMist();
        renderFrame(stateRef.current.elapsed, computeEffectiveY());
      };
      window.addEventListener("resize", onResizeStatic, { passive: true });
      return () => {
        window.removeEventListener("resize", onResizeStatic);
        renderer?.dispose();
        renderer = null;
      };
    }

    const onPointerMove = (e: PointerEvent) => {
      const vh = Math.max(window.innerHeight, 1);
      stateRef.current.targetY = Math.max(-1, Math.min(1, (e.clientY / vh) * 2 - 1));
    };

    const onPointerLeave = () => {
      stateRef.current.targetY = 0;
    };

    const onScroll = () => {
      stateRef.current.targetScrollY = readScrollProgress();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", resizeMist, { passive: true });

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const s = stateRef.current;
      s.elapsed += dt;

      // Smooth spring-like damping toward vertical cursor & scroll targets
      const ease = 1 - Math.exp(-dt * 6.5);
      s.curY += (s.targetY - s.curY) * ease;
      s.curScrollY += (s.targetScrollY - s.curScrollY) * ease;

      renderFrame(s.elapsed, computeEffectiveY());
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", resizeMist);
      renderer?.dispose();
      renderer = null;
    };
  }, [paused]);

  return (
    <>
      {/* Rear Layer (z-0): Washi + Fukibokashi Sky + Rear Sumi-e Misty Peaks behind DAVID & Portrait */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        {/* Procedural warm handmade kozo washi paper + pale Prussian-blue fukibokashi top wash */}
        <canvas
          ref={washiCanvasRef}
          className="absolute inset-0 h-full w-full"
        />

        {/* Rear layered pale grey-indigo sumi-e misty mountain peaks (0.75x parallax, scale(1.06)) */}
        <div
          ref={rearPeaksRef}
          className="absolute inset-x-0 -bottom-[9%] h-[104%] w-full will-change-transform"
          style={{
            transform: "translate3d(0px, 0px, 0) scale(1.06)",
            transformOrigin: "center bottom",
          }}
        >
          <Image
            src="/hero/d05/rear-sumie-peaks.webp"
            alt=""
            width={1344}
            height={756}
            priority
            unoptimized
            draggable={false}
            className="h-full w-full select-none object-cover object-bottom opacity-[0.78]"
          />
        </div>
      </div>

      {/* Foreground Layer (z-20): Drifting White Mountain Mist + Pine Crags + Twin Ink Swallows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
      >
        {/* Live procedural WebGL2 billowing white valley mist veiling bottom ~28% in front of blazer */}
        <canvas
          ref={mistCanvasRef}
          className="absolute inset-0 h-full w-full"
        />

        {/* Lower-left dark-charcoal sumi-e rocky crag & gnarled Japanese pine (2.4x vertical parallax, scale(1.08)) */}
        <div
          ref={fgLeftRef}
          className="absolute -left-[3.6vw] w-[clamp(260px,35vw,540px)] will-change-transform"
          style={{
            bottom: "-5.2vh",
            transform: "translate3d(0px, 0px, 0) scale(1.08)",
            transformOrigin: "left bottom",
          }}
        >
          <Image
            src="/hero/d05/fg-crag-left.webp"
            alt=""
            width={1024}
            height={768}
            priority
            unoptimized
            draggable={false}
            className="h-auto w-full select-none opacity-[0.95]"
          />
        </div>

        {/* Lower-right dark-charcoal sumi-e rocky slope & misty pine grove (2.4x vertical parallax, scale(1.08)) */}
        <div
          ref={fgRightRef}
          className="absolute -right-[3.6vw] w-[clamp(270px,36.5vw,565px)] will-change-transform"
          style={{
            bottom: "-5.0vh",
            transform: "translate3d(0px, 0px, 0) scale(1.08)",
            transformOrigin: "right bottom",
          }}
        >
          <Image
            src="/hero/d05/fg-crag-right.webp"
            alt=""
            width={1024}
            height={768}
            priority
            unoptimized
            draggable={false}
            className="h-auto w-full select-none opacity-[0.95]"
          />
        </div>

        {/* Delicate drifting foreground mist kiss blending bottom rock bases into valley fog */}
        <div
          ref={frontMistKissRef}
          className="absolute inset-x-[-6%] will-change-transform"
          style={{
            bottom: "-4%",
            height: "17%",
            background:
              "radial-gradient(36% 95% at 50% 95%, rgba(249,247,241,0.72) 0%, rgba(246,244,237,0.34) 55%, rgba(246,244,237,0) 100%), radial-gradient(24% 85% at 24% 100%, rgba(247,245,238,0.68) 0%, rgba(246,244,237,0.22) 55%, rgba(246,244,237,0) 100%), radial-gradient(24% 85% at 76% 100%, rgba(247,245,238,0.68) 0%, rgba(246,244,237,0.22) 55%, rgba(246,244,237,0) 100%)",
          }}
        />

        {/* Twin delicate sumi-e ink swallows gliding slowly across the upper-right sky */}
        <div
          className="absolute inset-0 transition-opacity duration-1000 ease-out"
          style={{ opacity: settled ? 0.92 : 0.45 }}
        >
          <div
            ref={swallowLeftRef}
            className="absolute right-[13.6%] top-[24.2%] will-change-transform"
          >
            <SumieSwallowLeft wingRef={swallowLeftWingRef} />
          </div>
          <div
            ref={swallowRightRef}
            className="absolute right-[9.3%] top-[19.4%] will-change-transform"
          >
            <SumieSwallowRight wingRef={swallowRightWingRef} />
          </div>
        </div>
      </div>
    </>
  );
}
