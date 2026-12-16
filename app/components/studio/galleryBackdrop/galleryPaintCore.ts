/**
 * Pure, zero-DOM Canvas2D drawing code for StudioGalleryBackdrop's 8 watercolor
 * mountain ridges and 12 seamless drifting valley fog strips. Runs identically on
 * an HTMLCanvasElement (software tier / fallback) and on an OffscreenCanvas inside
 * `galleryPaintWorker.ts` (GPU tiers), pixel for pixel.
 */

export type Canvas2DTarget = HTMLCanvasElement | OffscreenCanvas;
export type Ctx2DTarget =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export type WatercolorCanvasPainter = (
  ctx: Ctx2DTarget,
  w: number,
  h: number,
) => void | Generator<void, void, void>;

export type RidgeId =
  | "seam1Far"
  | "seam1Mid"
  | "seam1Near"
  | "expFar"
  | "expNear"
  | "bottomFar"
  | "bottomMid"
  | "bottomNear";

export const STATIC_WATERCOLOR_MAX_WIDTH = 960;
export const FOG_BAND_MAX_WIDTH = 768;
export const FOG_BAND_MAX_HEIGHT = 96;

let gallerySeedHash = 0;

export function setGallerySeedHash(hash: number): void {
  gallerySeedHash = hash >>> 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createGalleryRng(seed: number): () => number {
  let s = (gallerySeedHash === 0 ? seed : (seed ^ gallerySeedHash)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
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

function sampleAnchors(
  u: number,
  anchors: readonly (readonly [number, number])[],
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

export function runToEnd<T>(gen: Generator<void, T, void>): T {
  for (;;) {
    const n = gen.next();
    if (n.done) return n.value;
  }
}

export interface WatercolorRidgeOptions {
  anchors: readonly (readonly [number, number])[];
  rgb: readonly [number, number, number];
  peakAlpha: number;
  noiseAmp: number;
  noiseFreq: number;
  seed: number;
  dissolveSpan?: number;
  lateralMask?: (u: number) => number;
  crestRim?: boolean;
}

export interface PineGroveSpec {
  uStart: number;
  uEnd: number;
  count: number;
  minH: number;
  maxH: number;
  sinkPx?: number;
}

let ridgeScratchCanvas: Canvas2DTarget | null = null;
let fogTileScratchCanvas: Canvas2DTarget | null = null;

function createScratchSurface(width: number, height: number): Canvas2DTarget | null {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    return c;
  }
  return null;
}

function acquireScratchCanvas(
  existing: Canvas2DTarget | null,
  width: number,
  height: number,
): {
  canvas: Canvas2DTarget;
  ctx: Ctx2DTarget;
} | null {
  const canvas = existing ?? createScratchSurface(width, height);
  if (!canvas) return null;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const sctx = canvas.getContext("2d") as Ctx2DTarget | null;
  if (!sctx) return null;
  sctx.globalCompositeOperation = "source-over";
  sctx.globalAlpha = 1;
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, width, height);
  return { canvas, ctx: sctx };
}

export function* paintWatercolorRidgeSteps(
  ctx: Ctx2DTarget,
  w: number,
  h: number,
  opts: WatercolorRidgeOptions,
): Generator<void, (x: number) => number, void> {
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

  const scratchBundle = acquireScratchCanvas(
    ridgeScratchCanvas,
    ctx.canvas.width,
    ctx.canvas.height,
  );
  if (!scratchBundle) return crestYAt;
  ridgeScratchCanvas = scratchBundle.canvas;
  const scratch = scratchBundle.canvas;
  const sctx = scratchBundle.ctx;

  const dprX = ctx.canvas.width / Math.max(w, 1);
  const dprY = ctx.canvas.height / Math.max(h, 1);
  sctx.setTransform(dprX, 0, 0, dprY, 0, 0);

  let minY = h;
  const steps = Math.max(120, Math.round(Math.min(w, STATIC_WATERCOLOR_MAX_WIDTH) / 5));
  for (let i = 0; i <= steps; i++) {
    const y = crestYAt((i / steps) * w);
    if (y < minY) minY = y;
  }
  const gradBottom = Math.min(h, minY + h * dissolveSpan);
  yield;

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
    yield;
  }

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
    yield;
  }

  const rng = createGalleryRng(seed + 7919);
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
      bloom.addColorStop(0, "rgba(250, 248, 242, 0.26)");
      bloom.addColorStop(1, "rgba(250, 248, 242, 0)");
    } else {
      bloom.addColorStop(
        0,
        `rgba(${Math.max(0, r - 14)}, ${Math.max(0, g - 12)}, ${Math.max(0, b - 10)}, ${(peakAlpha * 0.32).toFixed(4)})`,
      );
      bloom.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    }
    sctx.fillStyle = bloom;
    sctx.beginPath();
    sctx.arc(0, 0, rx, 0, Math.PI * 2);
    sctx.fill();
    sctx.restore();
    if (i % 4 === 3) yield;
  }
  sctx.restore();
  yield;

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

  sctx.save();
  sctx.globalCompositeOperation = "destination-out";
  const mistLift = sctx.createLinearGradient(0, h * 0.56, 0, h);
  mistLift.addColorStop(0, "rgba(0, 0, 0, 0)");
  mistLift.addColorStop(0.68, "rgba(0, 0, 0, 0.45)");
  mistLift.addColorStop(1, "rgba(0, 0, 0, 1)");
  sctx.fillStyle = mistLift;
  sctx.fillRect(0, h * 0.55, w, h * 0.46);
  sctx.restore();
  yield;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();

  return crestYAt;
}

export function paintWatercolorRidge(
  ctx: Ctx2DTarget,
  w: number,
  h: number,
  opts: WatercolorRidgeOptions,
): (x: number) => number {
  return runToEnd(paintWatercolorRidgeSteps(ctx, w, h, opts));
}

export function drawSumiPine(
  ctx: Ctx2DTarget,
  baseX: number,
  baseY: number,
  height: number,
  spread: number,
  rgb: readonly [number, number, number],
  opacity: number,
  seed: number,
): void {
  const rng = createGalleryRng(seed);
  const [r, g, b] = rgb;
  const lean = (rng() - 0.5) * height * 0.055;
  const tipX = baseX + lean;
  const tipY = baseY - height;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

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
    baseY,
  );
  ctx.stroke();

  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(opacity * 0.68).toFixed(4)})`;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY - height * 0.025);
  ctx.quadraticCurveTo(
    tipX - spread * 0.14,
    tipY + height * 0.08,
    tipX,
    tipY + height * 0.13,
  );
  ctx.quadraticCurveTo(
    tipX + spread * 0.15,
    tipY + height * 0.08,
    tipX,
    tipY - height * 0.025,
  );
  ctx.fill();

  const tiers = Math.max(8, Math.min(16, Math.round(height / 6.2)));
  for (let i = 0; i < tiers; i++) {
    const t = (i + 0.4 + (rng() - 0.5) * 0.22) / (tiers + 0.25);
    const yRatio = 0.06 + clamp(t, 0, 1) * 0.78;
    const cy = tipY + yRatio * height;
    const spineX = tipX + (baseX - tipX) * yRatio;

    const envelope =
      Math.pow(clamp(t, 0.05, 1), 0.72) *
      (0.88 + 0.3 * Math.sin(t * Math.PI * 1.12));
    const mistFade = 1 - Math.pow(clamp((t - 0.6) / 0.42, 0, 1), 1.6) * 0.74;

    for (const side of [-1, 1] as const) {
      const asym = 0.62 + rng() * 0.68;
      const boughLen = spread * envelope * asym;
      if (boughLen < 1.6) continue;

      const droop = height * (0.016 + t * 0.054) * (0.7 + rng() * 0.52);
      const endX = spineX + side * boughLen;
      const endY = cy + droop;
      const midX = spineX + side * boughLen * 0.54;
      const midY = cy + droop * 0.24 - height * 0.014 * (1 - t);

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
          height * (0.025 + (1 - clPt) * 0.022) * (0.82 + rng() * 0.42),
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
            Math.PI * 2,
          );
          ctx.fill();
        }
        ctx.restore();
      }
    }

    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(opacity * mistFade * 0.62).toFixed(4)})`;
    ctx.beginPath();
    ctx.ellipse(
      spineX + (rng() - 0.5) * 1.8,
      cy + 1.2,
      Math.max(1.8, spread * envelope * 0.38),
      Math.max(1.6, height * 0.032),
      (rng() - 0.5) * 0.22,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  ctx.restore();
}

export function* paintPineGrovesSteps(
  ctx: Ctx2DTarget,
  w: number,
  crestYAt: (x: number) => number,
  groves: readonly PineGroveSpec[],
  rgb: readonly [number, number, number],
  baseOpacity: number,
  seed: number,
  lateralMask?: (u: number) => number,
): Generator<void, void, void> {
  const rng = createGalleryRng(seed);

  for (let gi = 0; gi < groves.length; gi++) {
    const grove = groves[gi];
    const span = Math.max(0.01, grove.uEnd - grove.uStart);
    const sink = grove.sinkPx ?? 4;

    for (let i = 0; i < grove.count; i++) {
      const baseT = (i + 0.5) / grove.count;
      const jitter = (rng() - 0.5) * (0.85 / grove.count);
      const u = clamp(grove.uStart + (baseT + jitter) * span, 0.004, 0.996);

      const lat = lateralMask ? clamp(lateralMask(u), 0, 1) : 1;
      if (lat < 0.08) continue;

      const x = u * w;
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
        seed + gi * 997 + i * 37,
      );
      yield;
    }
  }
}

export function paintPineGroves(
  ctx: Ctx2DTarget,
  w: number,
  crestYAt: (x: number) => number,
  groves: readonly PineGroveSpec[],
  rgb: readonly [number, number, number],
  baseOpacity: number,
  seed: number,
  lateralMask?: (u: number) => number,
): void {
  runToEnd(
    paintPineGrovesSteps(ctx, w, crestYAt, groves, rgb, baseOpacity, seed, lateralMask),
  );
}

export function applyBottomMistFeather(
  ctx: Ctx2DTarget,
  cssW: number,
  cssH: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  const bottomFeather = ctx.createLinearGradient(0, cssH * 0.74, 0, cssH);
  bottomFeather.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  bottomFeather.addColorStop(0.42, "rgba(0, 0, 0, 0.28)");
  bottomFeather.addColorStop(0.8, "rgba(0, 0, 0, 0.84)");
  bottomFeather.addColorStop(0.98, "rgba(0, 0, 0, 1)");
  bottomFeather.addColorStop(1.0, "rgba(0, 0, 0, 1)");
  ctx.fillStyle = bottomFeather;
  ctx.fillRect(0, cssH * 0.73, cssW, cssH * 0.28);
  ctx.restore();
}

export function* paintSeamlessFogStripSteps(
  canvas: Canvas2DTarget,
  seed: number,
  density: number,
  tint: readonly [number, number, number],
  tileW = FOG_BAND_MAX_WIDTH / 2,
  tileH = FOG_BAND_MAX_HEIGHT,
): Generator<void, void, void> {
  const clampedTileW = Math.min(
    Math.floor(FOG_BAND_MAX_WIDTH / 2),
    Math.max(120, Math.round(tileW)),
  );
  const clampedTileH = Math.min(
    FOG_BAND_MAX_HEIGHT,
    Math.max(48, Math.round(tileH)),
  );
  canvas.width = clampedTileW * 2;
  canvas.height = clampedTileH;
  const ctx = canvas.getContext("2d") as Ctx2DTarget | null;
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const scratchBundle = acquireScratchCanvas(
    fogTileScratchCanvas,
    clampedTileW,
    clampedTileH,
  );
  if (!scratchBundle) return;
  fogTileScratchCanvas = scratchBundle.canvas;
  const tile = scratchBundle.canvas;
  const tctx = scratchBundle.ctx;

  const rng = createGalleryRng(seed);
  const [r, g, b] = tint;

  const puffCount = 26;
  for (let i = 0; i < puffCount; i++) {
    const cx = rng() * clampedTileW;
    const cy = clampedTileH * (0.24 + rng() * 0.54);
    const rx = clampedTileW * (0.14 + rng() * 0.22);
    const ry = clampedTileH * (0.13 + rng() * 0.22);
    const alpha = density * (0.24 + rng() * 0.36);

    for (const offsetX of [-clampedTileW, 0, clampedTileW]) {
      const x = cx + offsetX;
      if (x + rx < -10 || x - rx > clampedTileW + 10) continue;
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
    if (i % 9 === 8) yield;
  }

  tctx.save();
  tctx.globalCompositeOperation = "destination-in";
  const vMask = tctx.createLinearGradient(0, 0, 0, clampedTileH);
  vMask.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  vMask.addColorStop(0.24, "rgba(0, 0, 0, 0.92)");
  vMask.addColorStop(0.76, "rgba(0, 0, 0, 0.96)");
  vMask.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  tctx.fillStyle = vMask;
  tctx.fillRect(0, 0, clampedTileW, clampedTileH);
  tctx.restore();

  ctx.drawImage(tile, 0, 0);
  ctx.drawImage(tile, clampedTileW, 0);
}

export function paintSeamlessFogStrip(
  canvas: Canvas2DTarget,
  seed: number,
  density: number,
  tint: readonly [number, number, number],
  tileW = FOG_BAND_MAX_WIDTH / 2,
  tileH = FOG_BAND_MAX_HEIGHT,
): void {
  runToEnd(paintSeamlessFogStripSteps(canvas, seed, density, tint, tileW, tileH));
}

export function* paintSeam1FarRidge(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.39], [0.14, 0.27], [0.26, 0.19], [0.39, 0.31], [0.54, 0.41],
      [0.69, 0.3], [0.82, 0.23], [0.93, 0.32], [1.0, 0.38],
    ],
    rgb: [96, 132, 154],
    peakAlpha: 0.145,
    noiseAmp: 0.052,
    noiseFreq: 5.5,
    seed: 1031,
    dissolveSpan: 0.66,
    crestRim: true,
  });
}

export function* paintSeam1MidRidge(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.49], [0.12, 0.37], [0.24, 0.45], [0.4, 0.54],
      [0.56, 0.48], [0.71, 0.36], [0.86, 0.42], [1.0, 0.49],
    ],
    rgb: [74, 114, 102],
    peakAlpha: 0.168,
    noiseAmp: 0.045,
    noiseFreq: 6.4,
    seed: 2087,
    dissolveSpan: 0.56,
    crestRim: true,
  });
  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.02, uEnd: 0.22, count: 16, minH: 17, maxH: 36, sinkPx: 4 },
      { uStart: 0.28, uEnd: 0.44, count: 9, minH: 12, maxH: 24, sinkPx: 4 },
      { uStart: 0.58, uEnd: 0.78, count: 16, minH: 16, maxH: 34, sinkPx: 4 },
      { uStart: 0.82, uEnd: 0.98, count: 12, minH: 18, maxH: 37, sinkPx: 4 },
    ],
    [62, 98, 89],
    0.16,
    2411,
  );
}

export function* paintSeam1NearFlanks(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  const flankMask = (u: number) => {
    const left = clamp(1 - (u - 0.1) / 0.18, 0, 1);
    const right = clamp((u - 0.72) / 0.18, 0, 1);
    return Math.max(left, right);
  };
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.5], [0.11, 0.57], [0.24, 0.67], [0.5, 0.78],
      [0.76, 0.66], [0.89, 0.55], [1.0, 0.48],
    ],
    rgb: [58, 92, 84],
    peakAlpha: 0.18,
    noiseAmp: 0.034,
    noiseFreq: 5.0,
    seed: 3119,
    dissolveSpan: 0.46,
    lateralMask: flankMask,
    crestRim: false,
  });
  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.2, count: 12, minH: 34, maxH: 76, sinkPx: 5 },
      { uStart: 0.8, uEnd: 0.99, count: 13, minH: 36, maxH: 80, sinkPx: 5 },
    ],
    [52, 84, 77],
    0.19,
    3499,
    flankMask,
  );
}

export function* paintExperienceMarginFar(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.03) / 0.13, 0, 1);
    const right = clamp((u - 0.84) / 0.13, 0, 1);
    return Math.max(left, right);
  };
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.42], [0.09, 0.53], [0.18, 0.68], [0.5, 0.8],
      [0.82, 0.67], [0.91, 0.51], [1.0, 0.4],
    ],
    rgb: [88, 122, 130],
    peakAlpha: 0.138,
    noiseAmp: 0.038,
    noiseFreq: 4.8,
    seed: 4073,
    dissolveSpan: 0.48,
    lateralMask: outerMarginMask,
    crestRim: false,
  });
  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.006, uEnd: 0.145, count: 9, minH: 38, maxH: 90, sinkPx: 6 },
      { uStart: 0.855, uEnd: 0.994, count: 10, minH: 40, maxH: 94, sinkPx: 6 },
    ],
    [72, 106, 104],
    0.152,
    4391,
    outerMarginMask,
  );
}

export function* paintExperienceMarginNear(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  const outerMarginMask = (u: number) => {
    const left = clamp(1 - (u - 0.02) / 0.13, 0, 1);
    const right = clamp((u - 0.85) / 0.13, 0, 1);
    return Math.max(left, right);
  };
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.52], [0.08, 0.61], [0.17, 0.74], [0.5, 0.83],
      [0.83, 0.72], [0.92, 0.59], [1.0, 0.5],
    ],
    rgb: [60, 94, 86],
    peakAlpha: 0.16,
    noiseAmp: 0.03,
    noiseFreq: 4.5,
    seed: 5113,
    dissolveSpan: 0.4,
    lateralMask: outerMarginMask,
    crestRim: false,
  });
  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.005, uEnd: 0.132, count: 8, minH: 54, maxH: 120, sinkPx: 7 },
      { uStart: 0.868, uEnd: 0.995, count: 8, minH: 56, maxH: 124, sinkPx: 7 },
    ],
    [52, 84, 77],
    0.19,
    5477,
    outerMarginMask,
  );
}

export function* paintBottomFarRidge(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.31], [0.16, 0.21], [0.32, 0.35], [0.48, 0.44],
      [0.64, 0.33], [0.8, 0.23], [0.92, 0.29], [1.0, 0.35],
    ],
    rgb: [76, 110, 134],
    peakAlpha: 0.148,
    noiseAmp: 0.05,
    noiseFreq: 5.2,
    seed: 6197,
    dissolveSpan: 0.66,
    crestRim: true,
  });
}

export function* paintBottomMidRidge(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.44], [0.14, 0.36], [0.3, 0.49], [0.5, 0.55],
      [0.7, 0.47], [0.86, 0.37], [1.0, 0.45],
    ],
    rgb: [66, 102, 96],
    peakAlpha: 0.172,
    noiseAmp: 0.043,
    noiseFreq: 6.0,
    seed: 7211,
    dissolveSpan: 0.56,
    crestRim: true,
  });
  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.01, uEnd: 0.24, count: 18, minH: 23, maxH: 52, sinkPx: 5 },
      { uStart: 0.28, uEnd: 0.45, count: 11, minH: 15, maxH: 32, sinkPx: 5 },
      { uStart: 0.55, uEnd: 0.72, count: 11, minH: 15, maxH: 33, sinkPx: 5 },
      { uStart: 0.76, uEnd: 0.99, count: 18, minH: 23, maxH: 54, sinkPx: 5 },
    ],
    [56, 88, 84],
    0.17,
    7561,
  );
}

export function* paintBottomNearPines(ctx: Ctx2DTarget, w: number, h: number): Generator<void, void, void> {
  const widePassMask = (u: number) => {
    const left = clamp(1 - (u - 0.14) / 0.22, 0, 1);
    const right = clamp((u - 0.64) / 0.22, 0, 1);
    return Math.max(left, right);
  };
  const crestYAt = yield* paintWatercolorRidgeSteps(ctx, w, h, {
    anchors: [
      [0.0, 0.53], [0.15, 0.61], [0.32, 0.71], [0.5, 0.78],
      [0.68, 0.7], [0.85, 0.59], [1.0, 0.51],
    ],
    rgb: [52, 82, 82],
    peakAlpha: 0.185,
    noiseAmp: 0.034,
    noiseFreq: 4.8,
    seed: 8317,
    dissolveSpan: 0.46,
    lateralMask: widePassMask,
    crestRim: false,
  });
  yield* paintPineGrovesSteps(
    ctx,
    w,
    crestYAt,
    [
      { uStart: 0.008, uEnd: 0.27, count: 15, minH: 40, maxH: 102, sinkPx: 6 },
      { uStart: 0.73, uEnd: 0.992, count: 15, minH: 42, maxH: 106, sinkPx: 6 },
    ],
    [46, 74, 75],
    0.2,
    8629,
    widePassMask,
  );
}

export const RIDGE_PAINTERS: Record<RidgeId, WatercolorCanvasPainter> = {
  seam1Far: paintSeam1FarRidge,
  seam1Mid: paintSeam1MidRidge,
  seam1Near: paintSeam1NearFlanks,
  expFar: paintExperienceMarginFar,
  expNear: paintExperienceMarginNear,
  bottomFar: paintBottomFarRidge,
  bottomMid: paintBottomMidRidge,
  bottomNear: paintBottomNearPines,
};

export const PAINTER_TO_RIDGE_ID = new WeakMap<WatercolorCanvasPainter, RidgeId>(
  (Object.entries(RIDGE_PAINTERS) as [RidgeId, WatercolorCanvasPainter][]).map(
    ([id, fn]) => [fn, id],
  ),
);
