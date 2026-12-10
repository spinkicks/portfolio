"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import type { HeroBgProps } from "../../heroThemes/types";

/**
 * Hero Theme D03 — Sandwiched Between Risograph Pastoral Pine Hills & River Mist.
 *
 * Layering contract (returns a bare Fragment participating directly in Hero's stacking context):
 * - Rear (`z-0`): vintage CMYK halftone sky (0.25x parallax, scale 1.04) + distant pale
 *   blue-sage & warm-cream pastoral valley hills (0.85x parallax, scale 1.06) sitting behind
 *   `DAVID` (`z-[2]`), `HeroFloatingGlyphs` (`z-[3]`), and `FaceParticleStage` (`z-10`).
 * - Foreground (`z-20`): drifting morning river mist blending David's lower blazer organically
 *   into the stream, sunlit evergreen pines, autumn-amber shrubs, golden hillside & sparkling
 *   winding silver-blue river (2.4x parallax, scale 1.10), plus subtle water shimmer and
 *   unified risograph halftone paper grain.
 */

type MistPuff = {
  x: number; // normalized 0..1 across hero width
  y: number; // normalized 0..1 within mist strip height
  rx: number; // normalized horizontal radius
  ry: number; // normalized vertical radius
  speed: number; // normalized drift speed per second
  alpha: number;
  phase: number;
  wobbleAmp: number;
  warmth: number; // 0 = cool ivory, 1 = warm sunlit cream
};

type RiverGlint = {
  t: number; // normalized position 0..1 along winding river centerline
  lane: number; // -1..1 offset across stream width
  speed: number;
  length: number; // normalized width of shimmer streak
  phase: number;
  freq: number;
  alpha: number;
  cool: boolean;
};

// Strictly vertical-only depth parallax excursion (zero horizontal travel).
// Scales with viewport height so every layer stays comfortably inside its vertical overscan.
const MAX_BASE_PARALLAX_Y = 8.4;

const SKY_PARALLAX = 0.25;
const FAR_HILLS_PARALLAX = 0.85;
const MID_MIST_PARALLAX = 1.45;
const FG_PARALLAX = 2.4;

const SKY_SCALE = 1.04;
const FAR_HILLS_SCALE = 1.06;
const FG_SCALE = 1.12;

// Winding river centerline waypoints inside the bottom 28% strip of the 1600x1000 fg layer:
// u = normalized X (0..1), v = normalized Y within bottom 28% strip (0 = top at 72% hero, 1 = 100% hero),
// halfW = normalized half-width of sparkling water surface.
const RIVER_PATH: readonly { u: number; v: number; halfW: number }[] = [
  { u: 0.46, v: 0.24, halfW: 0.065 },
  { u: 0.39, v: 0.37, halfW: 0.06 },
  { u: 0.37, v: 0.51, halfW: 0.068 },
  { u: 0.43, v: 0.66, halfW: 0.078 },
  { u: 0.5, v: 0.82, halfW: 0.088 },
  { u: 0.57, v: 0.96, halfW: 0.095 },
];

const MID_MIST_PUFFS: readonly MistPuff[] = [
  { x: 0.28, y: 0.46, rx: 0.23, ry: 0.27, speed: 0.0085, alpha: 0.34, phase: 0.2, wobbleAmp: 0.03, warmth: 0.8 },
  { x: 0.42, y: 0.42, rx: 0.27, ry: 0.28, speed: 0.011, alpha: 0.44, phase: 1.4, wobbleAmp: 0.025, warmth: 1.0 },
  { x: 0.56, y: 0.44, rx: 0.26, ry: 0.27, speed: 0.0095, alpha: 0.42, phase: 2.7, wobbleAmp: 0.03, warmth: 0.9 },
  { x: 0.69, y: 0.48, rx: 0.21, ry: 0.24, speed: 0.0075, alpha: 0.3, phase: 4.1, wobbleAmp: 0.025, warmth: 0.7 },
  { x: 0.35, y: 0.56, rx: 0.24, ry: 0.24, speed: -0.0065, alpha: 0.32, phase: 5.2, wobbleAmp: 0.02, warmth: 0.5 },
  { x: 0.5, y: 0.52, rx: 0.28, ry: 0.25, speed: 0.0125, alpha: 0.4, phase: 0.9, wobbleAmp: 0.022, warmth: 1.0 },
  { x: 0.62, y: 0.57, rx: 0.22, ry: 0.22, speed: -0.0072, alpha: 0.28, phase: 3.3, wobbleAmp: 0.02, warmth: 0.6 },
  { x: 0.48, y: 0.36, rx: 0.24, ry: 0.21, speed: 0.0068, alpha: 0.24, phase: 2.1, wobbleAmp: 0.018, warmth: 0.95 },
];

const FG_MIST_WISPS: readonly MistPuff[] = [
  { x: 0.36, y: 0.29, rx: 0.18, ry: 0.2, speed: 0.013, alpha: 0.22, phase: 0.6, wobbleAmp: 0.025, warmth: 0.9 },
  { x: 0.5, y: 0.27, rx: 0.21, ry: 0.19, speed: 0.0155, alpha: 0.26, phase: 2.2, wobbleAmp: 0.022, warmth: 1.0 },
  { x: 0.62, y: 0.31, rx: 0.17, ry: 0.18, speed: 0.0115, alpha: 0.2, phase: 3.9, wobbleAmp: 0.02, warmth: 0.85 },
  { x: 0.44, y: 0.4, rx: 0.16, ry: 0.15, speed: 0.014, alpha: 0.16, phase: 5.1, wobbleAmp: 0.018, warmth: 0.4 },
];

function createRiverGlints(): RiverGlint[] {
  const glints: RiverGlint[] = [];
  // Deterministic pseudo-random distribution for consistent serene shimmer
  let seed = 13379;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 28; i++) {
    glints.push({
      t: nextRand(),
      lane: (nextRand() - 0.5) * 1.45,
      speed: 0.012 + nextRand() * 0.016,
      length: 0.007 + nextRand() * 0.013,
      phase: nextRand() * Math.PI * 2,
      freq: 1.2 + nextRand() * 1.8,
      alpha: 0.28 + nextRand() * 0.42,
      cool: nextRand() > 0.55,
    });
  }
  return glints;
}

function sampleRiverPath(t: number): { u: number; v: number; halfW: number } {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  const scaled = clamped * (RIVER_PATH.length - 1);
  const idx = Math.min(Math.floor(scaled), RIVER_PATH.length - 2);
  const frac = scaled - idx;
  const a = RIVER_PATH[idx];
  const b = RIVER_PATH[idx + 1];
  return {
    u: a.u + (b.u - a.u) * frac,
    v: a.v + (b.v - a.v) * frac,
    halfW: a.halfW + (b.halfW - a.halfW) * frac,
  };
}

function createMistSprite(warm: boolean): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");
  if (!ctx) return null;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  if (warm) {
    grad.addColorStop(0, "rgba(252, 247, 236, 0.92)");
    grad.addColorStop(0.38, "rgba(249, 243, 229, 0.55)");
    grad.addColorStop(0.72, "rgba(245, 239, 225, 0.16)");
    grad.addColorStop(1, "rgba(245, 239, 225, 0)");
  } else {
    grad.addColorStop(0, "rgba(244, 249, 250, 0.88)");
    grad.addColorStop(0.4, "rgba(236, 245, 247, 0.48)");
    grad.addColorStop(0.75, "rgba(232, 242, 245, 0.12)");
    grad.addColorStop(1, "rgba(232, 242, 245, 0)");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return off;
}

// Lightweight inline SVG diagonal vintage CMYK halftone dot + subtle paper speckle tile
const HALFTONE_GRAIN_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Ccircle cx='3' cy='3' r='0.95' fill='%231b3742' fill-opacity='0.34'/%3E%3Ccircle cx='9' cy='9' r='0.95' fill='%231b3742' fill-opacity='0.34'/%3E%3Ccircle cx='9' cy='3' r='0.65' fill='%23a64a22' fill-opacity='0.22'/%3E%3Ccircle cx='3' cy='9' r='0.65' fill='%233b7a8c' fill-opacity='0.22'/%3E%3C/svg%3E\")";

export default function HeroBgD03Risograph({ paused, settled }: HeroBgProps) {
  const skyLayerRef = useRef<HTMLDivElement>(null);
  const farHillsLayerRef = useRef<HTMLDivElement>(null);
  const midMistLayerRef = useRef<HTMLDivElement>(null);
  const fgLayerRef = useRef<HTMLDivElement>(null);
  const midMistCanvasRef = useRef<HTMLCanvasElement>(null);
  const riverCanvasRef = useRef<HTMLCanvasElement>(null);
  const settledRef = useRef(settled);

  useEffect(() => {
    settledRef.current = settled;
  }, [settled]);

  useEffect(() => {
    const skyEl = skyLayerRef.current;
    const farHillsEl = farHillsLayerRef.current;
    const midMistEl = midMistLayerRef.current;
    const fgEl = fgLayerRef.current;
    const midCanvas = midMistCanvasRef.current;
    const riverCanvas = riverCanvasRef.current;
    if (!skyEl || !farHillsEl || !midMistEl || !fgEl || !midCanvas || !riverCanvas) {
      return;
    }

    const midCtx = midCanvas.getContext("2d", { alpha: true });
    const riverCtx = riverCanvas.getContext("2d", { alpha: true });
    if (!midCtx || !riverCtx) return;

    const warmMistSprite = createMistSprite(true);
    const coolMistSprite = createMistSprite(false);
    const glints = createRiverGlints();

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;

    let midW = 1;
    let midH = 1;
    let riverW = 1;
    let riverH = 1;

    const syncCanvasSizes = () => {
      // Soft mist renders silkier and cheaper at ~0.42x CSS resolution (GPU bilinear upscaled)
      const midRect = midCanvas.getBoundingClientRect();
      midW = Math.max(160, Math.round((midRect.width || window.innerWidth) * 0.42));
      midH = Math.max(64, Math.round((midRect.height || window.innerHeight * 0.34) * 0.42));
      if (midCanvas.width !== midW || midCanvas.height !== midH) {
        midCanvas.width = midW;
        midCanvas.height = midH;
      }

      // River water shimmer & foreground wisps render crisp at ~0.68x CSS resolution
      const riverRect = riverCanvas.getBoundingClientRect();
      riverW = Math.max(240, Math.round((riverRect.width || window.innerWidth) * 0.68));
      riverH = Math.max(72, Math.round((riverRect.height || window.innerHeight * 0.28) * 0.68));
      if (riverCanvas.width !== riverW || riverCanvas.height !== riverH) {
        riverCanvas.width = riverW;
        riverCanvas.height = riverH;
      }
    };

    const drawMistAndShimmer = (elapsedSec: number) => {
      const aura = settledRef.current ? 1 : 0.86;

      // 1. Mid-depth drifting morning river mist (organically blends David's lower blazer into stream)
      midCtx.clearRect(0, 0, midW, midH);
      if (warmMistSprite && coolMistSprite) {
        // Horizontal center-band envelope so mist clusters gracefully around the valley center
        for (let i = 0; i < MID_MIST_PUFFS.length; i++) {
          const p = MID_MIST_PUFFS[i];
          // Wrap smoothly inside central valley span [0.14 .. 0.86]
          const span = 0.72;
          const rawX = p.x + elapsedSec * p.speed;
          const normX = 0.14 + ((((rawX - 0.14) % span) + span) % span);
          // Fade softly near the left/right edges of the central valley corridor
          const edgeFade = Math.sin(((normX - 0.14) / span) * Math.PI);
          const breathe = 0.86 + 0.14 * Math.sin(elapsedSec * 0.45 + p.phase);
          const a = p.alpha * edgeFade * breathe * aura;
          if (a <= 0.01) continue;

          const cx = normX * midW;
          const cy = (p.y + Math.sin(elapsedSec * 0.32 + p.phase) * p.wobbleAmp) * midH;
          const rw = p.rx * midW;
          const rh = p.ry * midH;

          midCtx.globalAlpha = a;
          midCtx.drawImage(
            p.warmth > 0.65 ? warmMistSprite : coolMistSprite,
            cx - rw,
            cy - rh,
            rw * 2,
            rh * 2
          );
        }
        midCtx.globalAlpha = 1;
      }

      // 2. Foreground river water shimmer glints + whisper-soft foreground surface mist wisps
      riverCtx.clearRect(0, 0, riverW, riverH);

      if (warmMistSprite && coolMistSprite) {
        for (let i = 0; i < FG_MIST_WISPS.length; i++) {
          const w = FG_MIST_WISPS[i];
          const span = 0.62;
          const rawX = w.x + elapsedSec * w.speed;
          const normX = 0.2 + ((((rawX - 0.2) % span) + span) % span);
          const edgeFade = Math.sin(((normX - 0.2) / span) * Math.PI);
          const a = w.alpha * edgeFade * aura;
          if (a <= 0.01) continue;

          const cx = normX * riverW;
          const cy = (w.y + Math.sin(elapsedSec * 0.38 + w.phase) * w.wobbleAmp) * riverH;
          const rw = w.rx * riverW;
          const rh = w.ry * riverH;

          riverCtx.globalAlpha = a;
          riverCtx.drawImage(
            w.warmth > 0.5 ? warmMistSprite : coolMistSprite,
            cx - rw,
            cy - rh,
            rw * 2,
            rh * 2
          );
        }
        riverCtx.globalAlpha = 1;
      }

      // Subtle sparkling sunlight ripples gliding strictly along the winding river path
      for (let i = 0; i < glints.length; i++) {
        const g = glints[i];
        const t = (g.t + elapsedSec * g.speed) % 1;
        const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * g.freq + g.phase);
        const endFade = Math.sin(t * Math.PI);
        const alpha = g.alpha * pulse * pulse * endFade * aura;
        if (alpha <= 0.025) continue;

        const pt = sampleRiverPath(t);
        const perspective = 0.58 + t * 0.72;
        const x = (pt.u + g.lane * pt.halfW * 0.78) * riverW;
        const y = pt.v * riverH;
        const halfLen = g.length * riverW * perspective;
        const thickness = (1.15 + t * 1.1) * (riverH / 160);

        riverCtx.fillStyle = g.cool
          ? `rgba(232, 247, 252, ${alpha.toFixed(3)})`
          : `rgba(255, 251, 238, ${alpha.toFixed(3)})`;
        riverCtx.beginPath();
        riverCtx.ellipse(x, y, halfLen, Math.max(0.8, thickness), 0, 0, Math.PI * 2);
        riverCtx.fill();
      }
    };

    const applyTransforms = (py: number, driftY: number) => {
      // Strictly vertical-only stereoscopic diorama depth around David's focal plane (tx = 0px):
      // rear sky/hills shift gently WITH vertical cursor/scroll (+0.25x / +0.85x),
      // while foreground valley mist, pines & river sweep OPPOSITE (-1.45x / -2.4x).
      const vh = Math.max(window.innerHeight || 900, 1);
      const baseY = Math.min(MAX_BASE_PARALLAX_Y, vh * 0.0094);

      const skyY = py * baseY * SKY_PARALLAX + driftY * 0.15;
      skyEl.style.transform = `translate3d(0px, ${skyY.toFixed(2)}px, 0px) scale(${SKY_SCALE})`;

      const hillsY = py * baseY * FAR_HILLS_PARALLAX + driftY * 0.35;
      farHillsEl.style.transform = `translate3d(0px, ${hillsY.toFixed(2)}px, 0px) scale(${FAR_HILLS_SCALE})`;

      const mistY = -py * baseY * MID_MIST_PARALLAX - driftY * 0.6;
      midMistEl.style.transform = `translate3d(0px, ${mistY.toFixed(2)}px, 0px)`;

      const fgY = -py * baseY * FG_PARALLAX - driftY * 0.9;
      fgEl.style.transform = `translate3d(0px, ${fgY.toFixed(2)}px, 0px) scale(${FG_SCALE})`;
    };

    syncCanvasSizes();

    // Render static balanced frame immediately (also handles reduced-motion & paused startup cleanly)
    applyTransforms(0, 0);
    drawMistAndShimmer(2.4);

    if (paused) {
      // 0% GPU/CPU when Hero is hidden behind the rising wave or tab is backgrounded
      return;
    }

    const ro = new ResizeObserver(() => {
      syncCanvasSizes();
      if (prefersReducedMotion) {
        drawMistAndShimmer(2.4);
      }
    });
    ro.observe(midCanvas);
    ro.observe(riverCanvas);

    if (prefersReducedMotion) {
      const onMotionChange = (e: MediaQueryListEvent) => {
        prefersReducedMotion = e.matches;
      };
      reducedMotionQuery.addEventListener("change", onMotionChange);
      return () => {
        ro.disconnect();
        reducedMotionQuery.removeEventListener("change", onMotionChange);
      };
    }

    const readScrollProgress = () =>
      Math.max(0, Math.min(1, window.scrollY / Math.max(window.innerHeight, 1)));

    let targetY = 0;
    let currentY = 0;
    let targetScrollY = readScrollProgress();
    let currentScrollY = targetScrollY;
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const onPointerMove = (e: PointerEvent) => {
      const vh = Math.max(window.innerHeight, 1);
      const ny = (e.clientY / vh) * 2 - 1;
      targetY = ny < -1 ? -1 : ny > 1 ? 1 : ny;
    };

    const onPointerLeave = () => {
      targetY = 0;
    };

    const onScroll = () => {
      targetScrollY = readScrollProgress();
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsedSec = (now - startTime) / 1000;

      // Frame-rate-independent silky damping (identical feel at 60Hz, 120Hz, 144Hz)
      const smooth = 1 - Math.exp(-dt * 7.2);
      currentY += (targetY - currentY) * smooth;
      currentScrollY += (targetScrollY - currentScrollY) * smooth;

      // Subtle vertical-only breathing sway (zero horizontal drift)
      const driftY = Math.cos(elapsedSec * 0.27) * 0.85;
      const effectiveY = Math.max(-1, Math.min(1.5, currentY + currentScrollY * 0.5));

      applyTransforms(effectiveY, driftY);
      drawMistAndShimmer(elapsedSec + 2.4);
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      if (prefersReducedMotion && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        applyTransforms(0, 0);
        drawMistAndShimmer(2.4);
      } else if (!prefersReducedMotion && !rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("blur", onPointerLeave);
    reducedMotionQuery.addEventListener("change", onMotionChange);
    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("blur", onPointerLeave);
      reducedMotionQuery.removeEventListener("change", onMotionChange);
    };
  }, [paused]);

  return (
    <>
      {/* Rear Layer (z-0): Vintage CMYK Risograph Halftone Sky + Distant Pastoral Valley Hills */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#F7F2E6]"
        style={{ contain: "strict" }}
      >
        <div
          ref={skyLayerRef}
          className="absolute inset-0 will-change-transform"
          style={{
            transform: `translate3d(0px, 0px, 0px) scale(${SKY_SCALE})`,
            transformOrigin: "50% 50%",
          }}
        >
          <Image
            src="/hero/d03/riso-sky.webp"
            alt=""
            fill
            unoptimized
            priority
            sizes="100vw"
            draggable={false}
            className="select-none object-cover object-left-top"
          />
        </div>

        <div
          ref={farHillsLayerRef}
          className="absolute inset-0 will-change-transform"
          style={{
            transform: `translate3d(0px, 0px, 0px) scale(${FAR_HILLS_SCALE})`,
            transformOrigin: "50% 60%",
          }}
        >
          <Image
            src="/hero/d03/riso-far-hills.webp"
            alt=""
            fill
            unoptimized
            priority
            sizes="100vw"
            draggable={false}
            className="select-none object-cover object-bottom"
          />
        </div>
      </div>

      {/* Foreground Layer (z-20): River Mist, Sunlit Pines, Autumn Shrubs, Winding Stream & Paper Grain */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        style={{ contain: "strict" }}
      >
        {/* Soft sunlit morning valley mist behind foreground foliage, gently veiling David's lower blazer */}
        <div
          ref={midMistLayerRef}
          className="absolute inset-x-0 will-change-transform"
          style={{
            bottom: "-3%",
            height: "30%",
            transform: "translate3d(0px, 0px, 0px)",
          }}
        >
          {/* Base luminous morning haze pool softening the bottom ~18-22% blazer edge into the stream */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(44% 58% at 50% 58%, rgba(251, 246, 234, 0.64) 0%, rgba(248, 243, 230, 0.36) 46%, rgba(245, 240, 228, 0.09) 76%, transparent 100%)",
            }}
          />
          <canvas
            ref={midMistCanvasRef}
            className="absolute inset-0 h-full w-full"
          />
        </div>

        {/* 2.4x Vertical Parallax Foreground Plane: Right River + Meadow + Pines, Left Pines + Meadow, Locked Water Shimmer */}
        <div
          ref={fgLayerRef}
          className="absolute inset-0 will-change-transform"
          style={{
            transform: `translate3d(0px, 0px, 0px) scale(${FG_SCALE})`,
            transformOrigin: "50% 62%",
          }}
        >
          <Image
            src="/hero/d03/riso-fg-right-river.webp"
            alt=""
            fill
            unoptimized
            priority
            sizes="100vw"
            draggable={false}
            className="select-none object-cover object-bottom"
          />

          <Image
            src="/hero/d03/riso-fg-left-pines.webp"
            alt=""
            fill
            unoptimized
            priority
            sizes="100vw"
            draggable={false}
            className="select-none object-cover object-bottom"
          />

          {/* Animated water shimmer & whisper-soft surface mist locked cleanly to the winding river */}
          <canvas
            ref={riverCanvasRef}
            className="absolute inset-x-0 bottom-0 h-[28%] w-full"
          />
        </div>

        {/* Unified vintage CMYK halftone paper grain overlay (zero-readback GPU alpha blend) */}
        <div
          className="absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage: HALFTONE_GRAIN_DATA_URI,
            backgroundRepeat: "repeat",
            backgroundSize: "12px 12px",
            transform: "translateZ(0)",
          }}
        />
      </div>
    </>
  );
}
