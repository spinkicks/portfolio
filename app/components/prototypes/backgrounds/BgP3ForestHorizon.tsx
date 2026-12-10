"use client";

import Image from "next/image";
import React, { useEffect, useRef } from "react";
import {
  featuredWorks,
  identity,
  protoAwards,
  protoExperiences,
} from "../../studio/studioData";

/* ============================================================================
   TYPOGRAPHY & GALLERY IVORY TOKENS
   Links D02 Misty Alpine Hero -> B3 Gallery Ivory (#F8F7F3) -> Fukibokashi Footer
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

/* ============================================================================
   DETERMINISTIC WATERCOLOR & SUMI-E PINE CANVAS PAINTERS (0% CPU IDLE)
   Painted once on mount/resize; GPU-composited via translate3d only on scroll.
   ============================================================================ */

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash1D(n: number, seed: number): number {
  let x = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = hash1D(i, seed);
  const b = hash1D(i + 1, seed);
  return a + (b - a) * u;
}

function fbm1D(x: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * (smoothNoise1D(x * freq + o * 17.31, seed + o * 97) - 0.5);
    norm += amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return sum / norm;
}

/** Cosine-interpolated silhouette anchor envelope so ridges feel sculpted, never synthetic. */
function sampleAnchors(
  u: number,
  anchors: readonly (readonly [number, number])[]
): number {
  if (u <= anchors[0][0]) return anchors[0][1];
  const last = anchors[anchors.length - 1];
  if (u >= last[0]) return last[1];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [x0, y0] = anchors[i];
    const [x1, y1] = anchors[i + 1];
    if (u >= x0 && u <= x1) {
      const t = (u - x0) / Math.max(1e-5, x1 - x0);
      const eased = (1 - Math.cos(t * Math.PI)) * 0.5;
      return y0 + (y1 - y0) * eased;
    }
  }
  return last[1];
}

interface WatercolorRidgeOptions {
  anchors: readonly (readonly [number, number])[];
  rgb: readonly [number, number, number];
  /** Target peak opacity (strictly 0.12 - 0.20 watercolor wash) */
  peakAlpha: number;
  noiseAmp: number;
  noiseFreq: number;
  seed: number;
  /** Fraction of height below crest where pigment finishes dissolving into mist */
  dissolveSpan?: number;
  /** Optional lateral mask (0 = clear, 1 = opaque) for outer-margin-only spurs */
  lateralMask?: (u: number) => number;
  /** Subtle wet-edge capillary line along ridge crest */
  crestRim?: boolean;
}

/**
 * Paints a soft, multi-glaze translucent mineral-watercolor mountain ridge.
 * Uses 3 organically jittered glaze passes + vertical pigment-to-fog dissolution
 * + subtle valley mist hollows so edges read like wet-on-wet watercolor paper.
 */
function paintWatercolorRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: WatercolorRidgeOptions
): (x: number) => number {
  const {
    anchors,
    rgb: [r, g, b],
    peakAlpha,
    noiseAmp,
    noiseFreq,
    seed,
    dissolveSpan = 0.56,
    lateralMask,
    crestRim = true,
  } = opts;

  const crestYAt = (x: number): number => {
    const u = clamp(x / Math.max(w, 1), 0, 1);
    const base = sampleAnchors(u, anchors);
    const undulation = fbm1D(u * noiseFreq, seed, 4) * noiseAmp;
    return clamp(base + undulation, 0.04, 0.96) * h;
  };

  // Offscreen scratch buffer lets us apply clean lateral/mist masking without punching other layers
  const scratch = document.createElement("canvas");
  scratch.width = ctx.canvas.width;
  scratch.height = ctx.canvas.height;
  const sctx = scratch.getContext("2d");
  if (!sctx) return crestYAt;

  const dprX = ctx.canvas.width / Math.max(w, 1);
  const dprY = ctx.canvas.height / Math.max(h, 1);
  sctx.setTransform(dprX, 0, 0, dprY, 0, 0);

  // Measure highest crest for vertical pigment gradient calibration
  let minY = h;
  const steps = Math.max(120, Math.round(w / 5));
  for (let i = 0; i <= steps; i++) {
    const y = crestYAt((i / steps) * w);
    if (y < minY) minY = y;
  }
  const gradBottom = Math.min(h, minY + h * dissolveSpan);

  // 3 soft overlapping watercolor glaze passes (wet-on-wet feathering)
  const glazes = [
    { dy: -2.4, phase: 0.0, weight: 0.34, ampScale: 1.08 },
    { dy: 0.4, phase: 1.7, weight: 0.42, ampScale: 1.0 },
    { dy: 3.2, phase: 3.9, weight: 0.28, ampScale: 0.92 },
  ] as const;

  for (let gi = 0; gi < glazes.length; gi++) {
    const glz = glazes[gi];
    sctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * w;
      const u = i / steps;
      const micro =
        fbm1D(u * (noiseFreq * 2.1) + glz.phase, seed + 313 + gi * 41, 3) *
        (noiseAmp * 0.22 * glz.ampScale) *
        h;
      const y = crestYAt(x) + glz.dy + micro;
      if (i === 0) sctx.moveTo(x, y);
      else sctx.lineTo(x, y);
    }
    sctx.lineTo(w + 4, h + 4);
    sctx.lineTo(-4, h + 4);
    sctx.closePath();

    const grad = sctx.createLinearGradient(0, minY, 0, gradBottom);
    const a0 = peakAlpha * glz.weight;
    grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${(a0 * 1.08).toFixed(4)})`);
    grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, ${(a0 * 0.88).toFixed(4)})`);
    grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, ${(a0 * 0.42).toFixed(4)})`);
    grad.addColorStop(0.9, `rgba(${r}, ${g}, ${b}, ${(a0 * 0.1).toFixed(4)})`);
    grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
    sctx.fillStyle = grad;
    sctx.fill();
  }

  // Delicate capillary watercolor pigment pooling right along the ridge silhouette
  if (crestRim) {
    sctx.save();
    sctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * w;
      const y = crestYAt(x) + 1.2;
      if (i === 0) sctx.moveTo(x, y);
      else sctx.lineTo(x, y);
    }
    sctx.strokeStyle = `rgba(${Math.max(0, r - 18)}, ${Math.max(0, g - 16)}, ${Math.max(0, b - 14)}, ${(peakAlpha * 0.26).toFixed(4)})`;
    sctx.lineWidth = 2.4;
    sctx.lineCap = "round";
    sctx.lineJoin = "round";
    sctx.stroke();
    sctx.restore();
  }

  // Soft watercolor paper granulation / wet-in-wet tonal blooms inside the ridge wash
  const rng = createRng(seed + 7919);
  sctx.save();
  sctx.globalCompositeOperation = "source-atop";
  for (let i = 0; i < 16; i++) {
    const cx = rng() * w;
    const cy = crestYAt(cx) + (0.06 + rng() * 0.34) * h;
    const rx = w * (0.06 + rng() * 0.12);
    const ry = h * (0.08 + rng() * 0.16);
    const lighten = rng() > 0.45;
    sctx.save();
    sctx.translate(cx, cy);
    sctx.scale(1, ry / Math.max(1, rx));
    const bloom = sctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    if (lighten) {
      bloom.addColorStop(0, "rgba(248, 247, 243, 0.26)");
      bloom.addColorStop(1, "rgba(248, 247, 243, 0)");
    } else {
      bloom.addColorStop(
        0,
        `rgba(${Math.max(0, r - 14)}, ${Math.max(0, g - 12)}, ${Math.max(0, b - 10)}, ${(peakAlpha * 0.32).toFixed(4)})`
      );
      bloom.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    }
    sctx.fillStyle = bloom;
    sctx.beginPath();
    sctx.arc(0, 0, rx, 0, Math.PI * 2);
    sctx.fill();
    sctx.restore();
  }
  sctx.restore();

  // Optional lateral feathering (used for outer-margin hillside spurs flanking Experience)
  if (lateralMask) {
    sctx.save();
    sctx.globalCompositeOperation = "destination-in";
    const maskGrad = sctx.createLinearGradient(0, 0, w, 0);
    const stops = 32;
    for (let i = 0; i <= stops; i++) {
      const u = i / stops;
      const m = clamp(lateralMask(u), 0, 1);
      maskGrad.addColorStop(u, `rgba(0, 0, 0, ${m.toFixed(4)})`);
    }
    sctx.fillStyle = maskGrad;
    sctx.fillRect(0, 0, w, h);
    sctx.restore();
  }

  // Softly carve misty valley hollows near the lower base so fog breathes through the slopes
  sctx.save();
  sctx.globalCompositeOperation = "destination-out";
  const mistLift = sctx.createLinearGradient(0, h * 0.56, 0, h);
  mistLift.addColorStop(0, "rgba(0, 0, 0, 0)");
  mistLift.addColorStop(0.68, "rgba(0, 0, 0, 0.45)");
  mistLift.addColorStop(1, "rgba(0, 0, 0, 1)");
  sctx.fillStyle = mistLift;
  sctx.fillRect(0, h * 0.55, w, h * 0.46);
  sctx.restore();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();

  return crestYAt;
}

/**
 * Paints an authentic organic sumi-e / watercolor alpine pine silhouette.
 * Built from asymmetrical tiered bough brushstrokes and airy needle pads
 * (never hard geometric triangles), dissolving softly at the root into mist.
 */
function drawSumiPine(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  height: number,
  spread: number,
  rgb: readonly [number, number, number],
  opacity: number,
  seed: number
): void {
  const rng = createRng(seed);
  const [r, g, b] = rgb;
  const lean = (rng() - 0.5) * height * 0.055;
  const tipX = baseX + lean;
  const tipY = baseY - height;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 1. Subtle tapered trunk fading gently into valley mist at the base
  const trunkGrad = ctx.createLinearGradient(tipX, tipY, baseX, baseY);
  trunkGrad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${(opacity * 0.42).toFixed(4)})`);
  trunkGrad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(opacity * 0.62).toFixed(4)})`);
  trunkGrad.addColorStop(0.82, `rgba(${r}, ${g}, ${b}, ${(opacity * 0.24).toFixed(4)})`);
  trunkGrad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.strokeStyle = trunkGrad;
  ctx.lineWidth = Math.max(0.75, height * 0.018);
  ctx.beginPath();
  ctx.moveTo(tipX, tipY + height * 0.05);
  ctx.quadraticCurveTo(
    baseX + lean * 0.45 + (rng() - 0.5) * 1.6,
    baseY - height * 0.48,
    baseX,
    baseY
  );
  ctx.stroke();

  // 2. Delicate soft-brushed apical crown spire
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(opacity * 0.68).toFixed(4)})`;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY - height * 0.025);
  ctx.quadraticCurveTo(tipX - spread * 0.14, tipY + height * 0.08, tipX, tipY + height * 0.13);
  ctx.quadraticCurveTo(tipX + spread * 0.15, tipY + height * 0.08, tipX, tipY - height * 0.025);
  ctx.fill();

  // 3. Organic asymmetrical tiered alpine pine boughs (sumi-e ink-wash needle clusters)
  const tiers = Math.max(8, Math.min(16, Math.round(height / 6.2)));
  for (let i = 0; i < tiers; i++) {
    const t = (i + 0.4 + (rng() - 0.5) * 0.22) / (tiers + 0.25);
    const yRatio = 0.06 + clamp(t, 0, 1) * 0.78;
    const cy = tipY + yRatio * height;
    const spineX = tipX + (baseX - tipX) * yRatio;

    // Graceful natural conifer crown profile with organic wind-sculpted irregularity
    const envelope =
      Math.pow(clamp(t, 0.05, 1), 0.72) *
      (0.88 + 0.3 * Math.sin(t * Math.PI * 1.12));
    // Lower boughs dissolve gently into valley mist
    const mistFade = 1 - Math.pow(clamp((t - 0.6) / 0.42, 0, 1), 1.6) * 0.74;

    for (const side of [-1, 1] as const) {
      // Natural branch-skipping / asymmetry so conifers look genuinely botanical
      const asym = 0.62 + rng() * 0.68;
      const boughLen = spread * envelope * asym;
      if (boughLen < 1.6) continue;

      // Upper limbs sweep lightly outward; mature lower limbs arch and droop gracefully
      const droop = height * (0.016 + t * 0.054) * (0.7 + rng() * 0.52);
      const endX = spineX + side * boughLen;
      const endY = cy + droop;
      const midX = spineX + side * boughLen * 0.54;
      const midY = cy + droop * 0.24 - height * 0.014 * (1 - t);

      // Soft overlapping ink-wash foliage pads along each limb
      const padCount = boughLen > 14 ? 5 : boughLen > 7 ? 4 : 3;
      for (let p = 0; p < padCount; p++) {
        const pt = (p + 0.28 + (rng() - 0.5) * 0.14) / padCount;
        const clPt = clamp(pt, 0.05, 1);
        const px =
          (1 - clPt) * (1 - clPt) * spineX +
          2 * (1 - clPt) * clPt * midX +
          clPt * clPt * endX;
        const py =
          (1 - clPt) * (1 - clPt) * cy +
          2 * (1 - clPt) * clPt * midY +
          clPt * clPt * endY +
          (rng() - 0.35) * 2.4;

        const rx = Math.max(1.8, (boughLen / padCount) * (0.94 + rng() * 0.42));
        const ry = Math.max(
          1.35,
          height * (0.025 + (1 - clPt) * 0.022) * (0.82 + rng() * 0.42)
        );
        const tilt = side * (0.12 + clPt * 0.32 + (rng() - 0.5) * 0.18);

        const padAlpha =
          opacity *
          mistFade *
          (0.46 + (1 - clPt) * 0.38) *
          (0.84 + rng() * 0.3);

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(tilt);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${padAlpha.toFixed(4)})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        // Secondary feathered sub-cluster creating rich painterly conifer texture
        if (boughLen > 5.5) {
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(padAlpha * 0.72).toFixed(4)})`;
          ctx.beginPath();
          ctx.ellipse(
            side * rx * 0.26,
            ry * 0.55,
            rx * 0.62,
            ry * 0.78,
            side * 0.32,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Soft central watercolor crown body dab so the spine blends naturally into the foliage
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(opacity * mistFade * 0.62).toFixed(4)})`;
    ctx.beginPath();
    ctx.ellipse(
      spineX + (rng() - 0.5) * 1.8,
      cy + 1.2,
      Math.max(1.8, spread * envelope * 0.38),
      Math.max(1.6, height * 0.032),
      (rng() - 0.5) * 0.22,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  ctx.restore();
}

interface PineGroveSpec {
  /** Normalized horizontal range [uStart, uEnd] across canvas width */
  uStart: number;
  uEnd: number;
  count: number;
  minH: number;
  maxH: number;
  /** Vertical sink into ridge slope so trunks root cleanly */
  sinkPx?: number;
}

/** Paints organic multi-height sumi-e pine groves rooted along a mountain contour. */
function paintPineGroves(
  ctx: CanvasRenderingContext2D,
  w: number,
  crestYAt: (x: number) => number,
  groves: readonly PineGroveSpec[],
  rgb: readonly [number, number, number],
  baseOpacity: number,
  seed: number,
  lateralMask?: (u: number) => number
): void {
  const rng = createRng(seed);

  for (let gi = 0; gi < groves.length; gi++) {
    const grove = groves[gi];
    const span = Math.max(0.01, grove.uEnd - grove.uStart);
    const sink = grove.sinkPx ?? 4;

    for (let i = 0; i < grove.count; i++) {
      // Slightly jittered cluster placement so conifers group naturally like alpine groves
      const baseT = (i + 0.5) / grove.count;
      const jitter = (rng() - 0.5) * (0.85 / grove.count);
      const u = clamp(grove.uStart + (baseT + jitter) * span, 0.004, 0.996);

      const lat = lateralMask ? clamp(lateralMask(u), 0, 1) : 1;
      if (lat < 0.08) continue;

      const x = u * w;
      // Bell-like height modulation inside each grove so taller sentinels anchor clusters
      const clusterBell = 0.55 + 0.45 * Math.sin(clamp(baseT, 0, 1) * Math.PI);
      const hRand = rng();
      const height =
        grove.minH +
        (grove.maxH - grove.minH) * (0.35 * clusterBell + 0.65 * hRand);
      const spread = height * (0.23 + rng() * 0.09);
      const y = crestYAt(x) + sink + rng() * 5;
      const alpha = baseOpacity * lat * (0.78 + rng() * 0.34);

      drawSumiPine(
        ctx,
        x,
        y,
        height,
        spread,
        rgb,
        alpha,
        seed + gi * 997 + i * 37
      );
    }
  }
}

/**
 * Paints a mathematically seamless horizontally-tileable alpine valley fog canvas
 * (2 identical tiles side-by-side) so pure CSS translate3d(-50%) glides smoothly forever
 * at 0% main-thread JS CPU.
 */
function paintSeamlessFogStrip(
  canvas: HTMLCanvasElement,
  seed: number,
  density: number,
  tint: readonly [number, number, number]
): void {
  const tileW = 960;
  const tileH = 180;
  canvas.width = tileW * 2;
  canvas.height = tileH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Build single seamless tile onto an offscreen canvas first (wrapping X modulo tileW)
  const tile = document.createElement("canvas");
  tile.width = tileW;
  tile.height = tileH;
  const tctx = tile.getContext("2d");
  if (!tctx) return;

  const rng = createRng(seed);
  const [r, g, b] = tint;

  // Elongated horizontal suyari-gasumi valley vapor currents
  const puffCount = 26;
  for (let i = 0; i < puffCount; i++) {
    const cx = rng() * tileW;
    const cy = tileH * (0.24 + rng() * 0.54);
    const rx = tileW * (0.14 + rng() * 0.22);
    const ry = tileH * (0.13 + rng() * 0.22);
    const alpha = density * (0.24 + rng() * 0.36);

    for (const offsetX of [-tileW, 0, tileW]) {
      const x = cx + offsetX;
      if (x + rx < -10 || x - rx > tileW + 10) continue;
      tctx.save();
      tctx.translate(x, cy);
      tctx.scale(1, ry / Math.max(1, rx));
      const grad = tctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`);
      grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.58).toFixed(4)})`);
      grad.addColorStop(0.8, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.16).toFixed(4)})`);
      grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
      tctx.fillStyle = grad;
      tctx.beginPath();
      tctx.arc(0, 0, rx, 0, Math.PI * 2);
      tctx.fill();
      tctx.restore();
    }
  }

  // Feather top & bottom borders smoothly to zero so zero horizontal seam can ever exist
  tctx.save();
  tctx.globalCompositeOperation = "destination-in";
  const vMask = tctx.createLinearGradient(0, 0, 0, tileH);
  vMask.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  vMask.addColorStop(0.24, "rgba(0, 0, 0, 0.92)");
  vMask.addColorStop(0.76, "rgba(0, 0, 0, 0.96)");
  vMask.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  tctx.fillStyle = vMask;
  tctx.fillRect(0, 0, tileW, tileH);
  tctx.restore();

  // Blit tile twice side-by-side for mathematically seamless -50% CSS translate loop
  ctx.drawImage(tile, 0, 0);
  ctx.drawImage(tile, tileW, 0);
}

/* ============================================================================
   STATIC WATERCOLOR CANVAS COMPONENT + PURE CSS COMPOSITOR FOG RIBBONS
   ============================================================================ */

interface StaticWatercolorCanvasProps {
  className?: string;
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

function StaticWatercolorCanvas({
  className,
  paint,
}: StaticWatercolorCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintRef = useRef(paint);

  useEffect(() => {
    paintRef.current = paint;
  }, [paint]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let lastW = 0;
    let lastH = 0;
    let timerId = 0;

    const renderNow = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(320, Math.round(rect.width || window.innerWidth));
      const cssH = Math.max(120, Math.round(rect.height || 300));
      if (Math.abs(cssW - lastW) < 4 && Math.abs(cssH - lastH) < 4) return;
      lastW = cssW;
      lastH = cssH;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      paintRef.current(ctx, cssW, cssH);
    };

    renderNow();

    const ro = new ResizeObserver(() => {
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(renderNow, 120);
    });
    ro.observe(canvas);

    return () => {
      if (timerId) window.clearTimeout(timerId);
      ro.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className ?? "block h-full w-full"}
    />
  );
}

interface DriftingFogBandProps {
  className?: string;
  seed: number;
  density?: number;
  reverse?: boolean;
}

function DriftingFogBand({
  className,
  seed,
  density = 0.85,
  reverse = false,
}: DriftingFogBandProps) {
  const broadRef = useRef<HTMLCanvasElement | null>(null);
  const wispRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (broadRef.current) {
      paintSeamlessFogStrip(broadRef.current, seed, density, [255, 255, 253]);
    }
    if (wispRef.current) {
      paintSeamlessFogStrip(
        wispRef.current,
        seed + 421,
        density * 0.72,
        [248, 247, 243]
      );
    }
  }, [seed, density]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 overflow-hidden select-none ${className ?? ""}`}
    >
      <canvas
        ref={broadRef}
        className={`absolute inset-y-0 left-0 h-full w-[200%] max-w-none will-change-transform ${
          reverse ? "b3-fog-drift-rev" : "b3-fog-drift-a"
        }`}
      />
      <canvas
        ref={wispRef}
        className="b3-fog-drift-b absolute inset-y-0 left-0 h-full w-[200%] max-w-none opacity-85 will-change-transform"
      />
    </div>
  );
}

/* ============================================================================
   PARALLAX LAYER PAINT DEFINITIONS
   Strict 12%–20% mineral-sage & alpine-slate watercolor washes
   ============================================================================ */

/** Seam 1 (Projects -> Experience): Far panoramic D02-echoing alpine blue-slate ridge */
function paintSeam1FarRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.42],
      [0.14, 0.29],
      [0.26, 0.2],
      [0.39, 0.33],
      [0.54, 0.45],
      [0.69, 0.32],
      [0.82, 0.25],
      [0.93, 0.34],
      [1.0, 0.41],
    ],
    rgb: [96, 132, 154], // D02 far-mountain atmospheric alpine blue-slate
    peakAlpha: 0.15,
    noiseAmp: 0.055,
    noiseFreq: 5.5,
    seed: 1031,
    dissolveSpan: 0.62,
    crestRim: true,
  });
}

/** Seam 1 (Projects -> Experience): Mid mineral-sage ridge with soft feathery distant pines */
function paintSeam1MidRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.54],
      [0.12, 0.41],
      [0.24, 0.49],
      [0.4, 0.6],
      [0.56, 0.53],
      [0.71, 0.4],
      [0.86, 0.46],
      [1.0, 0.54],
    ],
    rgb: [74, 114, 102], // True mineral-sage bridging D02 emerald -> Fukibokashi mist-sage
    peakAlpha: 0.165,
    noiseAmp: 0.048,
    noiseFreq: 6.4,
    seed: 2087,
    dissolveSpan: 0.52,
    crestRim: true,
  });

  // Subtle distant misty pine clusters stippled softly along the mid-ridge shoulders
  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.02, uEnd: 0.22, count: 16, minH: 14, maxH: 30, sinkPx: 4 },
      { uStart: 0.28, uEnd: 0.44, count: 9, minH: 10, maxH: 20, sinkPx: 4 },
      { uStart: 0.58, uEnd: 0.78, count: 16, minH: 13, maxH: 29, sinkPx: 4 },
      { uStart: 0.82, uEnd: 0.98, count: 12, minH: 15, maxH: 31, sinkPx: 4 },
    ],
    [62, 98, 89],
    0.155,
    2411
  );
}

/** Seam 1 (Projects -> Experience): Closer outer-flank sumi-e pine spurs opening a luminous center pass */
function paintSeam1NearFlanks(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const flankMask = (u: number) => {
    const left = clamp(1 - (u - 0.1) / 0.18, 0, 1);
    const right = clamp((u - 0.72) / 0.18, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.54],
      [0.11, 0.61],
      [0.24, 0.73],
      [0.5, 0.84],
      [0.76, 0.71],
      [0.89, 0.59],
      [1.0, 0.52],
    ],
    rgb: [58, 92, 84],
    peakAlpha: 0.175,
    noiseAmp: 0.036,
    noiseFreq: 5.0,
    seed: 3119,
    dissolveSpan: 0.42,
    lateralMask: flankMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.2, count: 12, minH: 28, maxH: 66, sinkPx: 5 },
      { uStart: 0.8, uEnd: 0.99, count: 13, minH: 30, maxH: 70, sinkPx: 5 },
    ],
    [52, 84, 77],
    0.185,
    3499,
    flankMask
  );
}

/** Outer margins flanking Experience: far ghost-pines & misty hillside spurs (zero overlap over text column) */
function paintExperienceMarginFar(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.08) / 0.16, 0, 1);
    const right = clamp((u - 0.76) / 0.16, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.46],
      [0.12, 0.57],
      [0.25, 0.72],
      [0.5, 0.85],
      [0.75, 0.69],
      [0.88, 0.53],
      [1.0, 0.44],
    ],
    rgb: [88, 122, 130],
    peakAlpha: 0.135,
    noiseAmp: 0.042,
    noiseFreq: 4.8,
    seed: 4073,
    dissolveSpan: 0.44,
    lateralMask: outerMarginMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.19, count: 10, minH: 36, maxH: 86, sinkPx: 6 },
      { uStart: 0.81, uEnd: 0.99, count: 11, minH: 38, maxH: 92, sinkPx: 6 },
    ],
    [72, 106, 104],
    0.15,
    4391,
    outerMarginMask
  );
}

/** Outer margins flanking Experience: nearer delicate sumi-e pine silhouettes */
function paintExperienceMarginNear(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.05) / 0.15, 0, 1);
    const right = clamp((u - 0.8) / 0.15, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.58],
      [0.1, 0.66],
      [0.22, 0.79],
      [0.5, 0.88],
      [0.78, 0.77],
      [0.9, 0.64],
      [1.0, 0.56],
    ],
    rgb: [60, 94, 86],
    peakAlpha: 0.155,
    noiseAmp: 0.032,
    noiseFreq: 4.5,
    seed: 5113,
    dissolveSpan: 0.34,
    lateralMask: outerMarginMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.008, uEnd: 0.16, count: 8, minH: 52, maxH: 118, sinkPx: 7 },
      { uStart: 0.84, uEnd: 0.992, count: 9, minH: 54, maxH: 124, sinkPx: 7 },
    ],
    [52, 84, 77],
    0.19,
    5477,
    outerMarginMask
  );
}

/** Seam 2 (Experience -> Recognition) & Bottom Horizon: Far Fukibokashi-echoing slate-indigo ridge */
function paintBottomFarRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.33],
      [0.16, 0.22],
      [0.32, 0.37],
      [0.48, 0.47],
      [0.64, 0.35],
      [0.8, 0.24],
      [0.92, 0.3],
      [1.0, 0.37],
    ],
    rgb: [76, 110, 134], // Soft Prussian-slate foreshadowing the Fukibokashi Footer
    peakAlpha: 0.145,
    noiseAmp: 0.052,
    noiseFreq: 5.2,
    seed: 6197,
    dissolveSpan: 0.64,
    crestRim: true,
  });
}

/** Bottom Horizon: Mid mineral-sage pine-crested ridge */
function paintBottomMidRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.47],
      [0.14, 0.39],
      [0.3, 0.53],
      [0.5, 0.59],
      [0.7, 0.51],
      [0.86, 0.4],
      [1.0, 0.48],
    ],
    rgb: [66, 102, 96],
    peakAlpha: 0.168,
    noiseAmp: 0.045,
    noiseFreq: 6.0,
    seed: 7211,
    dissolveSpan: 0.52,
    crestRim: true,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.24, count: 18, minH: 20, maxH: 46, sinkPx: 5 },
      { uStart: 0.28, uEnd: 0.45, count: 11, minH: 13, maxH: 28, sinkPx: 5 },
      { uStart: 0.55, uEnd: 0.72, count: 11, minH: 13, maxH: 29, sinkPx: 5 },
      { uStart: 0.76, uEnd: 0.99, count: 18, minH: 20, maxH: 48, sinkPx: 5 },
    ],
    [56, 88, 84],
    0.165,
    7561
  );
}

/** Bottom Horizon: Near outer-margin sumi-e pine silhouettes dissolving into luminous valley fog */
function paintBottomNearPines(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const widePassMask = (u: number) => {
    const left = clamp(1 - (u - 0.14) / 0.22, 0, 1);
    const right = clamp((u - 0.64) / 0.22, 0, 1);
    return Math.max(left, right);
  };

  const crestYAt = paintWatercolorRidge(ctx, w, h, {
    anchors: [
      [0.0, 0.57],
      [0.15, 0.65],
      [0.32, 0.77],
      [0.5, 0.84],
      [0.68, 0.75],
      [0.85, 0.63],
      [1.0, 0.55],
    ],
    rgb: [52, 82, 82],
    peakAlpha: 0.18,
    noiseAmp: 0.036,
    noiseFreq: 4.8,
    seed: 8317,
    dissolveSpan: 0.42,
    lateralMask: widePassMask,
    crestRim: false,
  });

  paintPineGroves(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.008, uEnd: 0.27, count: 15, minH: 36, maxH: 92, sinkPx: 6 },
      { uStart: 0.73, uEnd: 0.992, count: 15, minH: 38, maxH: 96, sinkPx: 6 },
    ],
    [46, 74, 75],
    0.195,
    8629,
    widePassMask
  );
}

/* ============================================================================
   MAIN PROTOTYPE B3 COMPONENT
   ============================================================================ */

interface ParallaxSlot {
  anchor: HTMLDivElement | null;
  layer: HTMLDivElement | null;
  /** Maximum vertical parallax displacement in px at ±1 viewport from center */
  travelPx: number;
}

export default function BgP3ForestHorizon() {
  // Parallax anchor & depth layer refs (far -> mid -> near per seam)
  const seam1AnchorRef = useRef<HTMLDivElement | null>(null);
  const seam1FarRef = useRef<HTMLDivElement | null>(null);
  const seam1MidRef = useRef<HTMLDivElement | null>(null);
  const seam1NearRef = useRef<HTMLDivElement | null>(null);

  const expAnchorRef = useRef<HTMLDivElement | null>(null);
  const expFarRef = useRef<HTMLDivElement | null>(null);
  const expNearRef = useRef<HTMLDivElement | null>(null);

  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const bottomFarRef = useRef<HTMLDivElement | null>(null);
  const bottomMidRef = useRef<HTMLDivElement | null>(null);
  const bottomNearRef = useRef<HTMLDivElement | null>(null);

  // Self-sleeping GPU vertical scroll parallax (0% CPU idle, honors prefers-reduced-motion)
  useEffect(() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    const slots: ParallaxSlot[] = [
      // Seam 1: distant mountain recedes gently upward while nearer pine flanks glide downward
      { anchor: seam1AnchorRef.current, layer: seam1FarRef.current, travelPx: -26 },
      { anchor: seam1AnchorRef.current, layer: seam1MidRef.current, travelPx: 14 },
      { anchor: seam1AnchorRef.current, layer: seam1NearRef.current, travelPx: 42 },
      // Experience outer-margin misty pine planes
      { anchor: expAnchorRef.current, layer: expFarRef.current, travelPx: -20 },
      { anchor: expAnchorRef.current, layer: expNearRef.current, travelPx: 34 },
      // Bottom Experience -> Recognition horizon ridges
      { anchor: bottomAnchorRef.current, layer: bottomFarRef.current, travelPx: -28 },
      { anchor: bottomAnchorRef.current, layer: bottomMidRef.current, travelPx: 14 },
      { anchor: bottomAnchorRef.current, layer: bottomNearRef.current, travelPx: 44 },
    ];

    const currentY = new Float32Array(slots.length);
    const targetY = new Float32Array(slots.length);
    let rafId = 0;
    let lastTime = 0;

    const commitAll = () => {
      for (let i = 0; i < slots.length; i++) {
        const el = slots[i].layer;
        if (!el) continue;
        const y = reducedMotion ? 0 : currentY[i];
        el.style.transform = `translate3d(0px, ${y.toFixed(2)}px, 0)`;
      }
    };

    const computeTargets = (snap = false) => {
      const vh = Math.max(window.innerHeight || 900, 1);
      for (let i = 0; i < slots.length; i++) {
        const anchor = slots[i].anchor;
        if (!anchor || reducedMotion) {
          targetY[i] = 0;
          if (snap) currentY[i] = 0;
          continue;
        }
        const rect = anchor.getBoundingClientRect();
        const centerOffset = rect.top + rect.height * 0.5 - vh * 0.5;
        const norm = clamp(centerOffset / vh, -1.25, 1.25);
        const desired = norm * slots[i].travelPx;
        targetY[i] = desired;
        if (snap) currentY[i] = desired;
      }
      if (snap) commitAll();
    };

    const tick = (now: number) => {
      rafId = 0;
      if (reducedMotion) {
        lastTime = 0;
        return;
      }

      const dt =
        lastTime > 0 ? Math.min((now - lastTime) * 0.001, 0.05) : 0.016;
      lastTime = now;
      const alpha = 1 - Math.exp(-dt * 10.5);

      let maxDelta = 0;
      for (let i = 0; i < slots.length; i++) {
        const delta = targetY[i] - currentY[i];
        currentY[i] += delta * alpha;
        const absD = Math.abs(targetY[i] - currentY[i]);
        if (absD > maxDelta) maxDelta = absD;
      }

      if (maxDelta < 0.06) {
        for (let i = 0; i < slots.length; i++) {
          currentY[i] = targetY[i];
        }
        commitAll();
        lastTime = 0;
        return; // Sleep at 0% CPU once scroll parallax settles
      }

      commitAll();
      rafId = window.requestAnimationFrame(tick);
    };

    const wake = () => {
      if (reducedMotion) return;
      if (!rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onScroll = () => {
      if (reducedMotion) return;
      computeTargets(false);
      wake();
    };

    const onResize = () => {
      computeTargets(true);
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      computeTargets(true);
    };

    computeTargets(true);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <div className="relative min-h-[250vh] w-full overflow-x-clip bg-[#F8F7F3] text-[#121417] selection:bg-[#4A625E]/15 selection:text-[#121417]">
      {/* Scoped GPU compositor-thread valley fog keyframes (0ms JS idle, honors reduced-motion) */}
      <style>{`
        @keyframes b3FogDriftA {
          0% { transform: translate3d(0%, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes b3FogDriftB {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0%, 0, 0); }
        }
        .b3-fog-drift-a {
          animation: b3FogDriftA 68s linear infinite;
        }
        .b3-fog-drift-b {
          animation: b3FogDriftB 96s linear infinite;
        }
        .b3-fog-drift-rev {
          animation: b3FogDriftB 78s linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .b3-fog-drift-a,
          .b3-fog-drift-b,
          .b3-fog-drift-rev {
            animation: none !important;
            transform: translate3d(0%, 0, 0) !important;
          }
        }
      `}</style>

      {/* Subtle top dawn-mist atmosphere echoing downward from the D02 Misty Alpine Hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[210px] select-none"
        style={{
          background:
            "linear-gradient(180deg, rgba(212, 224, 228, 0.24) 0%, rgba(235, 240, 238, 0.12) 48%, rgba(248, 247, 243, 0) 100%)",
        }}
      />

      {/* ====================================================================
          BAND 1: PROJECTS
          Clean gallery ivory showcase floating above the first valley seam
          ==================================================================== */}
      <section
        aria-label="Projects"
        className="relative z-10 mx-auto w-full max-w-[1080px] px-6 pt-12 pb-6 sm:px-10"
      >
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-[#1A2428]/10 pb-4">
          <div>
            <p
              className="text-[11px] tracking-[0.22em] text-[#646D70] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              01 · Selected Works
            </p>
            <h1
              className="mt-1.5 text-[clamp(2.35rem,4.1vw,3.4rem)] leading-[0.98] tracking-[-0.025em] text-[#121417]"
              style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
            >
              Projects
            </h1>
          </div>

          <p
            className="text-[11.5px] tracking-[0.06em] text-[#646D70]"
            style={{ fontFamily: FONT_MONO }}
          >
            {identity.name} · {identity.location}
          </p>
        </header>

        <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
          {featuredWorks.map((project, idx) => (
            <article key={project.name} className="group">
              <a
                href={project.href}
                target="_blank"
                rel="noreferrer"
                className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#121417]"
              >
                <div className="relative aspect-[18/10] w-full overflow-hidden rounded-[3px] border border-[#1A2428]/10 bg-[#EFEDE6] shadow-[0_6px_22px_rgba(18,20,23,0.04)] transition-[border-color,box-shadow] duration-500 group-hover:border-[#1A2428]/24 group-hover:shadow-[0_14px_34px_rgba(18,20,23,0.08)]">
                  {project.image && (
                    <Image
                      src={project.image}
                      alt={project.name}
                      fill
                      priority={idx < 2}
                      sizes="(max-width: 768px) 92vw, 500px"
                      quality={90}
                      draggable={false}
                      className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.025]"
                      style={{
                        objectPosition: project.objectPosition ?? "center",
                      }}
                    />
                  )}
                </div>

                <div className="mt-3 flex items-baseline justify-between gap-4">
                  <h2
                    className="text-[24px] leading-[1.08] tracking-[-0.015em] text-[#121417] transition-transform duration-300 group-hover:translate-x-0.5"
                    style={{ fontFamily: FONT_SERIF, fontWeight: 600 }}
                  >
                    {project.name}
                  </h2>
                  <span
                    className="shrink-0 text-[10.5px] tracking-[0.1em] text-[#6B7376] uppercase"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {project.discipline}
                  </span>
                </div>

                <p
                  className="mt-1 line-clamp-1 text-[13.5px] leading-relaxed text-[#52585D]"
                  style={{ fontFamily: FONT_SANS }}
                >
                  {project.line}
                </p>
              </a>
            </article>
          ))}
        </div>
      </section>

      {/* ====================================================================
          HORIZON SEAM 1: PROJECTS -> EXPERIENCE
          Panoramic misty distant mountain ridge silhouette + drifting white
          valley fog gliding horizontally across the transition band
          ==================================================================== */}
      <div
        ref={seam1AnchorRef}
        aria-hidden="true"
        className="pointer-events-none relative z-0 -mt-14 h-[300px] w-full select-none sm:h-[330px]"
      >
        {/* Depth Plane 1 (Far): D02 alpine slate-blue distant ridge */}
        <div
          ref={seam1FarRef}
          className="absolute inset-x-0 -top-6 h-[345px] will-change-transform"
        >
          <StaticWatercolorCanvas paint={paintSeam1FarRidge} />
        </div>

        {/* Inter-ridge drifting white mist curling between far alpine range and mid forest ridge */}
        <DriftingFogBand
          seed={8893}
          density={0.86}
          reverse
          className="top-[92px] h-[160px]"
        />

        {/* Depth Plane 2 (Mid): Mineral-sage ridge with soft distant pine crests */}
        <div
          ref={seam1MidRef}
          className="absolute inset-x-0 top-2 h-[325px] will-change-transform"
        >
          <StaticWatercolorCanvas paint={paintSeam1MidRidge} />
        </div>

        {/* Depth Plane 3 (Near Flanks): Whisper-faint outer valley pine spurs */}
        <div
          ref={seam1NearRef}
          className="absolute inset-x-0 top-6 h-[305px] will-change-transform"
        >
          <StaticWatercolorCanvas paint={paintSeam1NearFlanks} />
        </div>

        {/* Foreground drifting white alpine valley fog gliding smoothly across the transition */}
        <DriftingFogBand
          seed={9011}
          density={0.95}
          className="bottom-4 h-[195px]"
        />

        {/* Soft ivory valley veil feathering cleanly back into the Experience canvas */}
        <div
          className="absolute inset-x-0 bottom-0 h-[112px]"
          style={{
            background:
              "linear-gradient(180deg, rgba(248, 247, 243, 0) 0%, rgba(248, 247, 243, 0.72) 62%, rgba(248, 247, 243, 1) 100%)",
          }}
        />
      </div>

      {/* ====================================================================
          BAND 2: EXPERIENCE
          Razor-crisp gallery ledger framed along outer margins by delicate
          low-opacity sumi-e misty pine silhouettes
          ==================================================================== */}
      <section
        aria-label="Experience"
        className="relative w-full pt-2 pb-16 sm:pb-20"
      >
        {/* Outer-margin misty pine silhouettes flanking Experience (purely outside text corridor) */}
        <div
          ref={expAnchorRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 hidden overflow-hidden select-none lg:block"
        >
          <div
            ref={expFarRef}
            className="absolute inset-x-0 top-4 h-[520px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintExperienceMarginFar} />
          </div>
          <div
            ref={expNearRef}
            className="absolute inset-x-0 bottom-0 h-[440px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintExperienceMarginNear} />
          </div>
          <DriftingFogBand
            seed={9241}
            density={0.78}
            reverse
            className="bottom-2 h-[155px]"
          />
          {/* Soft bottom dissolve on Experience outer margins so parallax travel never clips */}
          <div
            className="absolute inset-x-0 bottom-0 h-[96px]"
            style={{
              background:
                "linear-gradient(180deg, rgba(248, 247, 243, 0) 0%, rgba(248, 247, 243, 0.85) 70%, rgba(248, 247, 243, 1) 100%)",
            }}
          />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-[880px] px-6 sm:px-10">
          <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#1A2428]/10 pb-4">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#646D70] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                02 · Experience
              </p>
              <h2
                className="mt-1.5 text-[clamp(2.15rem,3.6vw,3.1rem)] leading-[0.98] tracking-[-0.025em] text-[#121417]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Experience
              </h2>
            </div>

            <p
              className="text-[11.5px] tracking-[0.06em] text-[#646D70]"
              style={{ fontFamily: FONT_MONO }}
            >
              2022 — Present
            </p>
          </header>

          <div className="divide-y divide-[#1A2428]/10 border-b border-[#1A2428]/10">
            {protoExperiences.map((exp) => {
              const rowContent = (
                <div className="grid grid-cols-1 items-baseline gap-x-6 gap-y-1.5 py-4 sm:grid-cols-[215px_1fr_auto]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3
                        className="text-[23px] leading-[1.1] tracking-[-0.015em] text-[#121417] transition-transform duration-300 group-hover:translate-x-0.5"
                        style={{ fontFamily: FONT_SERIF, fontWeight: 600 }}
                      >
                        {exp.company}
                      </h3>
                      {exp.href && (
                        <span
                          aria-hidden="true"
                          className="text-[11px] text-[#646D70] transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#121417]"
                        >
                          ↗
                        </span>
                      )}
                    </div>
                    <p
                      className="mt-0.5 text-[12.5px] text-[#5B6367]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {exp.role}
                    </p>
                  </div>

                  <p
                    className="text-[13.75px] leading-relaxed text-[#454B50]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {exp.line}
                  </p>

                  <span
                    className="shrink-0 text-[11px] tracking-[0.06em] text-[#687074] tabular-nums sm:text-right"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {exp.period}
                  </span>
                </div>
              );

              if (exp.href) {
                return (
                  <a
                    key={exp.company}
                    href={exp.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group block px-2 transition-colors duration-250 hover:bg-[#EFEFE9]/65 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#121417]"
                  >
                    {rowContent}
                  </a>
                );
              }

              return (
                <div
                  key={exp.company}
                  className="group px-2 transition-colors duration-250 hover:bg-[#EFEFE9]/55"
                >
                  {rowContent}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ====================================================================
          BAND 3: RECOGNITION + LOWER PINE HORIZON & LUMINOUS FOG DISSOLVE
          Delicate vertical-parallax layered pine ridges peeking softly along
          the Experience -> Recognition & bottom seam before dissolving into fog
          ==================================================================== */}
      <section
        aria-label="Recognition"
        className="relative w-full pt-12 pb-[310px] sm:pt-16 sm:pb-[350px]"
      >
        <div className="relative z-10 mx-auto w-full max-w-[920px] px-6 sm:px-10">
          <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-[#1A2428]/10 pb-4">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#646D70] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                03 · Recognition
              </p>
              <h2
                className="mt-1.5 text-[clamp(2.15rem,3.6vw,3.1rem)] leading-[0.98] tracking-[-0.025em] text-[#121417]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Recognition
              </h2>
            </div>

            <p
              className="text-[11.5px] tracking-[0.06em] text-[#646D70]"
              style={{ fontFamily: FONT_MONO }}
            >
              Honors &amp; Distinctions
            </p>
          </header>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {protoAwards.map((award, idx) => (
              <article
                key={award.title}
                className="rounded-[3px] border border-[#1A2428]/10 bg-[#FBFBF8]/82 px-6 py-5 shadow-[0_4px_18px_rgba(18,20,23,0.025)] backdrop-blur-[2px] transition-[border-color,background-color] duration-300 hover:border-[#1A2428]/22 hover:bg-[#FCFBF8]/95"
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className="text-[10.5px] tracking-[0.18em] text-[#6B7477] uppercase"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    0{idx + 1}
                  </span>
                  <span
                    className="text-[11px] tracking-[0.08em] text-[#646D70] tabular-nums"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {award.year}
                  </span>
                </div>

                <h3
                  className="mt-3 text-[25px] leading-[1.12] tracking-[-0.015em] text-[#121417]"
                  style={{ fontFamily: FONT_SERIF, fontWeight: 600 }}
                >
                  {award.title}
                </h3>

                <p
                  className="mt-1.5 text-[13.5px] leading-relaxed text-[#52585D]"
                  style={{ fontFamily: FONT_SANS }}
                >
                  {award.issuer}
                </p>
              </article>
            ))}
          </div>
        </div>

        {/* Layered vertical-parallax watercolor pine ridges & luminous fog along bottom seam */}
        <div
          ref={bottomAnchorRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[420px] overflow-hidden select-none sm:h-[460px]"
        >
          {/* Depth Plane 1 (Far): Prussian-slate alpine silhouette echoing Fukibokashi Footer */}
          <div
            ref={bottomFarRef}
            className="absolute inset-x-0 top-6 h-[390px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintBottomFarRidge} />
          </div>

          {/* Inter-ridge valley vapor drifting softly between far slate peaks and mid pine ridge */}
          <DriftingFogBand
            seed={9377}
            density={0.86}
            reverse
            className="top-[128px] h-[165px]"
          />

          {/* Depth Plane 2 (Mid): Mineral-sage pine-crowned mountain ridge */}
          <div
            ref={bottomMidRef}
            className="absolute inset-x-0 top-14 h-[370px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintBottomMidRidge} />
          </div>

          {/* Depth Plane 3 (Near): Delicate outer-margin sumi-e pine silhouettes */}
          <div
            ref={bottomNearRef}
            className="absolute inset-x-0 top-20 h-[350px] will-change-transform"
          >
            <StaticWatercolorCanvas paint={paintBottomNearPines} />
          </div>

          {/* Drifting horizontal valley mist gliding through the lower pine pass */}
          <DriftingFogBand
            seed={9511}
            density={0.94}
            className="bottom-10 h-[215px]"
          />

          {/* Luminous bottom valley fog dissolution into clean horizon */}
          <div
            className="absolute inset-x-0 bottom-0 h-[150px]"
            style={{
              background:
                "linear-gradient(180deg, rgba(248, 247, 243, 0) 0%, rgba(250, 249, 246, 0.72) 52%, rgba(248, 247, 243, 0.98) 100%)",
            }}
          />
        </div>
      </section>
    </div>
  );
}
