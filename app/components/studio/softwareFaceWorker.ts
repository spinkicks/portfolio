/// <reference lib="webworker" />

import { parsePointCloud, type PointCloudData } from "./particleEngine";
import type { StudioWorkerInMessage, StudioWorkerOutMessage } from "./worker";
import { NOOP_PROBE, type LoopProbe } from "./core/perfCore";
import { createWorkerPerf, type WorkerPerf } from "./core/perfWorker";
import { isFrozen, layerNull, NULL_FILL, seedMix } from "./core/testHooksCore";
import { holdForHooks } from "./core/testHooksWorker";

const MAX_SOFTWARE_PARTICLES = 20000;
const ACTIVE_INTERVAL_MS = 32; // ~30Hz crisp Canvas2D feedback off main thread
const MORPH_DURATION_SEC = 1.05;
const BACKING_MAX_W = 540;
const BACKING_SCALE = 0.56;

type ProjectedLayout = {
  w: number;
  h: number;
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  offsetPxY: number;
};

let canvasRef: OffscreenCanvas | null = null;
let ctx2d: OffscreenCanvasRenderingContext2D | null = null;
let imgData: ImageData | null = null;
let u32: Uint32Array | null = null;
let restU32: Uint32Array | null = null;
let restDirty = true;

let count = 0;
let homeNdcX = new Float32Array(0);
let homeNdcY = new Float32Array(0);
let introNdcX = new Float32Array(0);
let introNdcY = new Float32Array(0);
let seeds = new Float32Array(0);
let colors = new Uint32Array(0);

// Screen-space simulation state (px)
let homePxX = new Float32Array(0);
let homePxY = new Float32Array(0);
let posX = new Float32Array(0);
let posY = new Float32Array(0);
let prevPosX = new Float32Array(0);
let prevPosY = new Float32Array(0);
let velX = new Float32Array(0);
let velY = new Float32Array(0);

let prevDirtyX0 = 0;
let prevDirtyY0 = 0;
let prevDirtyX1 = 0;
let prevDirtyY1 = 0;
let curDirtyX0 = 0;
let curDirtyY0 = 0;
let curDirtyX1 = 0;
let curDirtyY1 = 0;

let layout: ProjectedLayout = {
  w: 640,
  h: 360,
  cx: 320,
  cy: 180,
  sx: 240,
  sy: 155,
  offsetPxY: 0,
};

let cssWidth = 1280;
let cssHeight = 720;
let reduceMotion = false;
let hidden = false;
let disposed = false;
let fontsReady = false;
let morphHeld = false;
let readyPosted = false;
let settledPosted = false;
let rafId = 0;
let lastDrawMs = 0;
let lastTickMs = 0;
let morphOriginMs: number | null = null;
let pausedMorphSec = 0;
let morphTime = 0;
let fontFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let perf: WorkerPerf | null = null;
let tickProbe: LoopProbe = NOOP_PROBE;

// Interactive pointer state in backing pixels
let pointerActive = false;
let pointerHeld = false;
let ptrPxX = 0;
let ptrPxY = 0;
let prevPtrPxX = 0;
let prevPtrPxY = 0;
let hasPrevPtr = false;
let ptrVx = 0;
let ptrVy = 0;
let idleSeconds = 0;

function post(msg: StudioWorkerOutMessage) {
  (
    self as unknown as { postMessage: (m: StudioWorkerOutMessage) => void }
  ).postMessage(msg);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mixNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function computeShadeColor(shade: number, seed: number): number {
  const v = (seed * 19.37) % 1;
  const beadVar = 0.92 + v * 0.16;
  const tone = clamp(shade * beadVar, 0, 1);

  const tMid = smoothstep(0.08, 0.5, tone);
  const tHi = smoothstep(0.46, 0.96, tone);

  let r = mixNum(18, 68, tMid);
  let g = mixNum(22, 76, tMid);
  let b = mixNum(30, 92, tMid);

  r = mixNum(r, 186, tHi);
  g = mixNum(g, 192, tHi);
  b = mixNum(b, 204, tHi);

  const ri = clamp(Math.round(r), 10, 224);
  const gi = clamp(Math.round(g), 12, 228);
  const bi = clamp(Math.round(b), 16, 234);
  return ((255 << 24) | (bi << 16) | (gi << 8) | ri) >>> 0;
}

function computeLayout(w: number, h: number): ProjectedLayout {
  const aspect = w / Math.max(h, 1);
  let scaleX = 0.86;
  let scaleY = 0.86;
  let offsetY = 0;
  if (cssWidth >= 640 || aspect >= 0.85) {
    const fit = 0.86;
    if (aspect >= 1.0) {
      scaleX = fit / aspect;
      scaleY = fit;
    } else {
      scaleX = Math.min(0.98, fit / aspect);
      scaleY = fit;
    }
  } else {
    const fit = 0.98;
    scaleX = fit;
    scaleY = fit * aspect;
    offsetY = -0.16;
  }

  return {
    w,
    h,
    cx: w * 0.5,
    cy: h * 0.5,
    sx: scaleX * w * 0.5,
    sy: scaleY * h * 0.5,
    offsetPxY: offsetY * h * 0.5,
  };
}

function resizeBacking(nextCssW: number, nextCssH: number) {
  cssWidth = Math.max(1, nextCssW);
  cssHeight = Math.max(1, nextCssH);
  if (!canvasRef) return;

  const targetW = Math.min(
    BACKING_MAX_W,
    Math.max(200, Math.round(cssWidth * BACKING_SCALE))
  );
  const targetH = Math.max(
    140,
    Math.round((targetW / cssWidth) * cssHeight)
  );

  if (canvasRef.width !== targetW || canvasRef.height !== targetH || !ctx2d) {
    canvasRef.width = targetW;
    canvasRef.height = targetH;
    if (!ctx2d) {
      ctx2d = canvasRef.getContext("2d", { alpha: true });
    }
    if (ctx2d) {
      imgData = ctx2d.createImageData(targetW, targetH);
      u32 = new Uint32Array(imgData.data.buffer);
      restU32 = new Uint32Array(targetW * targetH);
    }
  }

  layout = computeLayout(targetW, targetH);
  for (let i = 0; i < count; i++) {
    homePxX[i] = layout.cx + homeNdcX[i] * layout.sx;
    homePxY[i] = layout.cy - (homeNdcY[i] * layout.sy + layout.offsetPxY);
    if (reduceMotion || morphTime >= MORPH_DURATION_SEC) {
      posX[i] = homePxX[i];
      posY[i] = homePxY[i];
      prevPosX[i] = homePxX[i];
      prevPosY[i] = homePxY[i];
      velX[i] = 0;
      velY[i] = 0;
    }
  }
  prevDirtyX0 = 0;
  prevDirtyY0 = 0;
  prevDirtyX1 = targetW;
  prevDirtyY1 = targetH;
  restDirty = true;
}

function stampParticlesRect(
  buf: Uint32Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  const cx0 = Math.max(0, x0 | 0);
  const cy0 = Math.max(0, y0 | 0);
  const cx1 = Math.min(w, x1 | 0);
  const cy1 = Math.min(h, y1 | 0);
  if (cx1 <= cx0 || cy1 <= cy0) return;

  if (cx0 === 0 && cx1 === w && cy0 === 0 && cy1 === h) {
    buf.fill(0);
  } else {
    for (let y = cy0; y < cy1; y++) {
      buf.fill(0, y * w + cx0, y * w + cx1);
    }
  }

  const maxX = cx1 - 1;
  const maxY = cy1 - 1;
  const minX = Math.max(1, cx0);
  const minY = Math.max(1, cy0);

  for (let i = 0; i < count; i++) {
    const ix = posX[i] | 0;
    const iy = posY[i] | 0;
    if (ix < minX || ix >= maxX || iy < minY || iy >= maxY) continue;
    const col = colors[i];
    const row = iy * w + ix;
    buf[row] = col;
    buf[row + 1] = col;
    buf[row + w] = col;
    buf[row + w + 1] = col;
  }
}

/** `?only=hero-particles&null=1` (P0-05): flat fill instead of particles. */
let nullFill = false;

function renderNullFrame() {
  if (!ctx2d) return;
  ctx2d.fillStyle = NULL_FILL;
  ctx2d.fillRect(0, 0, layout.w, layout.h);
}

function renderRestingFrame() {
  if (!ctx2d || !imgData || !u32 || !restU32) return;
  if (nullFill) {
    renderNullFrame();
    return;
  }
  const { w, h } = layout;
  if (restDirty || restU32.length !== w * h) {
    for (let i = 0; i < count; i++) {
      posX[i] = homePxX[i];
      posY[i] = homePxY[i];
      prevPosX[i] = homePxX[i];
      prevPosY[i] = homePxY[i];
      velX[i] = 0;
      velY[i] = 0;
    }
    stampParticlesRect(u32, w, h, 0, 0, w, h);
    restU32.set(u32);
    restDirty = false;
  } else {
    u32.set(restU32);
  }
  prevDirtyX0 = 0;
  prevDirtyY0 = 0;
  prevDirtyX1 = 0;
  prevDirtyY1 = 0;
  ctx2d.putImageData(imgData, 0, 0);
}

function renderIntroHoldFrame() {
  if (!ctx2d || !imgData || !u32) return;
  if (nullFill) {
    renderNullFrame();
    return;
  }
  const { w, h, cx, cy, sx, sy, offsetPxY } = layout;
  for (let i = 0; i < count; i++) {
    posX[i] = cx + introNdcX[i] * sx;
    posY[i] = cy - (introNdcY[i] * sy + offsetPxY);
    prevPosX[i] = posX[i];
    prevPosY[i] = posY[i];
  }
  stampParticlesRect(u32, w, h, 0, 0, w, h);
  ctx2d.putImageData(imgData, 0, 0);
}

function generateSoftwareHiTargets(
  subHomes: Float32Array,
  n: number
): Float32Array {
  const out = new Float32Array(n * 2);
  const tx = new Float32Array(n);
  const ty = new Float32Array(n);

  // Pure-math "Hi." stroke primitives (0ms, zero OffscreenCanvas, zero ReadPixels)
  const wL = 0.0594;
  const wR = 0.0594;
  const wCross = 0.0153;
  const wIStem = 0.036;
  const wIDot = 0.0106;
  const wPeriod = 0.0099;
  const totalW = wL + wR + wCross + wIStem + wIDot + wPeriod;

  const c1 = wL / totalW;
  const c2 = (wL + wR) / totalW;
  const c3 = (wL + wR + wCross) / totalW;
  const c4 = (wL + wR + wCross + wIStem) / totalW;
  const c5 = (wL + wR + wCross + wIStem + wIDot) / totalW;

  let rng = seedMix(0x243f6a88);
  const nextRand = () => {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    return (rng >>> 0) / 4294967295.0;
  };

  for (let i = 0; i < n; i++) {
    const p = i / Math.max(n, 1);
    const r0 = nextRand();
    const r1 = nextRand();
    if (p < c1) {
      // H left stem
      tx[i] = -0.42 + r0 * 0.11;
      ty[i] = -0.24 + r1 * 0.54;
    } else if (p < c2) {
      // H right stem
      tx[i] = -0.14 + r0 * 0.11;
      ty[i] = -0.24 + r1 * 0.54;
    } else if (p < c3) {
      // H crossbar
      tx[i] = -0.31 + r0 * 0.17;
      ty[i] = -0.01 + r1 * 0.09;
    } else if (p < c4) {
      // i stem
      tx[i] = 0.1 + r0 * 0.1;
      ty[i] = -0.24 + r1 * 0.36;
    } else if (p < c5) {
      // i tittle circle (cx=0.15, cy=0.25, r=0.058)
      const rad = 0.058 * Math.sqrt(r0);
      const ang = r1 * Math.PI * 2;
      tx[i] = 0.15 + Math.cos(ang) * rad;
      ty[i] = 0.25 + Math.sin(ang) * rad;
    } else {
      // period circle (cx=0.34, cy=-0.185, r=0.056)
      const rad = 0.056 * Math.sqrt(r0);
      const ang = r1 * Math.PI * 2;
      tx[i] = 0.34 + Math.cos(ang) * rad;
      ty[i] = -0.185 + Math.sin(ang) * rad;
    }
  }

  // Pair smoothly left-to-right across 16 horizontal x-buckets in O(N) time
  const B = 16;
  const fCount = new Int32Array(B);
  const tCount = new Int32Array(B);
  const fBucket = new Uint8Array(n);
  const tBucket = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const fb = Math.max(0, Math.min(B - 1, Math.floor(((subHomes[i * 2] + 1) * 0.5) * B)));
    fBucket[i] = fb;
    fCount[fb]++;

    const tb = Math.max(0, Math.min(B - 1, Math.floor(((tx[i] + 0.45) / 0.9) * B)));
    tBucket[i] = tb;
    tCount[tb]++;
  }

  const fOff = new Int32Array(B);
  const tOff = new Int32Array(B);
  let fs = 0;
  let ts = 0;
  for (let b = 0; b < B; b++) {
    fOff[b] = fs;
    fs += fCount[b];
    tOff[b] = ts;
    ts += tCount[b];
  }

  const fOrder = new Int32Array(n);
  const tOrder = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    fOrder[fOff[fBucket[i]]++] = i;
    tOrder[tOff[tBucket[i]]++] = i;
  }

  for (let k = 0; k < n; k++) {
    const fi = fOrder[k];
    const ti = tOrder[k];
    out[fi * 2] = tx[ti];
    out[fi * 2 + 1] = ty[ti];
  }

  return out;
}

function buildParticles(data: PointCloudData) {
  const n = Math.min(data.count, MAX_SOFTWARE_PARTICLES);
  count = n;

  homeNdcX = new Float32Array(n);
  homeNdcY = new Float32Array(n);
  seeds = new Float32Array(n);
  colors = new Uint32Array(n);

  const subHomes = new Float32Array(n * 2);
  const step = data.count / n;
  for (let i = 0; i < n; i++) {
    const src = Math.min(data.count - 1, Math.floor(i * step));
    const hx = data.homes[src * 2];
    const hy = data.homes[src * 2 + 1];
    const shade = data.meta[src * 3];
    const seed = data.seeds[src];
    homeNdcX[i] = hx;
    homeNdcY[i] = hy;
    subHomes[i * 2] = hx;
    subHomes[i * 2 + 1] = hy;
    seeds[i] = seed;
    colors[i] = computeShadeColor(shade, seed);
  }

  const hi = reduceMotion
    ? subHomes
    : generateSoftwareHiTargets(subHomes, n);
  introNdcX = new Float32Array(n);
  introNdcY = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    introNdcX[i] = hi[i * 2];
    introNdcY[i] = hi[i * 2 + 1];
  }

  homePxX = new Float32Array(n);
  homePxY = new Float32Array(n);
  posX = new Float32Array(n);
  posY = new Float32Array(n);
  prevPosX = new Float32Array(n);
  prevPosY = new Float32Array(n);
  velX = new Float32Array(n);
  velY = new Float32Array(n);

  resizeBacking(cssWidth, cssHeight);

  if (reduceMotion) {
    morphTime = MORPH_DURATION_SEC + 1;
    renderRestingFrame();
    if (!readyPosted) {
      readyPosted = true;
      post({ type: "ready" });
    }
    if (!settledPosted) {
      settledPosted = true;
      post({ type: "settled" });
    }
    return;
  }

  // Paint "Hi." immediately so curtain lifts with crisp particles rendered
  renderIntroHoldFrame();
  if (!readyPosted) {
    readyPosted = true;
    post({ type: "ready" });
  }

  if (isFrozen()) {
    startLoop();
    return;
  }

  if (morphHeld) {
    return;
  }

  if (fontsReady) {
    startLoop();
  } else if (fontFallbackTimer === null) {
    fontFallbackTimer = setTimeout(() => {
      fontFallbackTimer = null;
      fontsReady = true;
      startLoop();
    }, 220);
  }
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (morphOriginMs !== null) {
    pausedMorphSec = morphTime;
  }
  lastTickMs = 0;
  lastDrawMs = 0;
  tickProbe.setActive(false);
}

function stepPhysics(dt: number, wallMorphSec: number): boolean {
  morphTime = wallMorphSec;
  const { cx, cy, sx, sy, offsetPxY, w, h } = layout;

  if (morphTime < MORPH_DURATION_SEC) {
    const progressScale = 1 / 0.72;
    for (let i = 0; i < count; i++) {
      const ix = introNdcX[i];
      const xNorm = clamp((ix + 0.55) / 1.1, 0, 1);
      const start = 0.08 + xNorm * 0.14 + seeds[i] * 0.11;
      const rawM = clamp((morphTime - start) * progressScale, 0, 1);
      if (rawM <= 0) {
        posX[i] = cx + ix * sx;
        posY[i] = cy - (introNdcY[i] * sy + offsetPxY);
      } else if (rawM >= 1) {
        posX[i] = homePxX[i];
        posY[i] = homePxY[i];
      } else {
        const q = rawM * rawM * rawM * (rawM * (rawM * 6 - 15) + 10);
        const startPxX = cx + ix * sx;
        const startPxY = cy - (introNdcY[i] * sy + offsetPxY);
        const tx = homePxX[i];
        const ty = homePxY[i];
        const om = 1 - q;
        const arc = 12 * q * q * om * om * (seeds[i] - 0.5) * 38;
        posX[i] = startPxX + (tx - startPxX) * q - (ty - startPxY) * 0.008 * arc;
        posY[i] = startPxY + (ty - startPxY) * q + (tx - startPxX) * 0.008 * arc;
      }
      prevPosX[i] = posX[i];
      prevPosY[i] = posY[i];
      velX[i] = 0;
      velY[i] = 0;
    }
    curDirtyX0 = 0;
    curDirtyY0 = 0;
    curDirtyX1 = w;
    curDirtyY1 = h;
    prevDirtyX0 = 0;
    prevDirtyY0 = 0;
    prevDirtyX1 = w;
    prevDirtyY1 = h;
    return false;
  }

  if (!settledPosted) {
    settledPosted = true;
    post({ type: "settled" });
    // Ensure the complete resting canvas is cleanly stamped once on settle transition
    prevDirtyX0 = 0;
    prevDirtyY0 = 0;
    prevDirtyX1 = w;
    prevDirtyY1 = h;
  }

  // Update pointer velocity in px/sec
  if (pointerActive && hasPrevPtr) {
    const invDt = 1 / Math.max(dt, 0.01);
    const vx = clamp((ptrPxX - prevPtrPxX) * invDt * 0.25, -450, 450);
    const vy = clamp((ptrPxY - prevPtrPxY) * invDt * 0.25, -450, 450);
    ptrVx = ptrVx * 0.55 + vx * 0.45;
    ptrVy = ptrVy * 0.55 + vy * 0.45;
  } else {
    ptrVx *= 0.8;
    ptrVy *= 0.8;
  }
  prevPtrPxX = ptrPxX;
  prevPtrPxY = ptrPxY;
  hasPrevPtr = pointerActive;

  if (pointerActive || pointerHeld) {
    idleSeconds = 0;
  } else {
    idleSeconds += dt;
  }

  const interactRadius = Math.max(68, w * 0.14);
  const r2 = interactRadius * interactRadius;
  const vortexRadius = Math.max(115, w * 0.24);
  const vr2 = vortexRadius * vortexRadius;
  const damp = Math.exp(-dt * 7.2);
  const springK = 22.0;

  let maxDisp2 = 0;
  let dMinX = w;
  let dMinY = h;
  let dMaxX = 0;
  let dMaxY = 0;

  for (let i = 0; i < count; i++) {
    let x = posX[i];
    let y = posY[i];
    const px = x;
    const py = y;
    let vx = velX[i];
    let vy = velY[i];

    const hx = homePxX[i];
    const hy = homePxY[i];

    let fx = (hx - x) * springK;
    let fy = (hy - y) * springK;

    if (pointerHeld && pointerActive) {
      const dx = ptrPxX - x;
      const dy = ptrPxY - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < vr2 && d2 > 1) {
        const d = Math.sqrt(d2);
        const fall = 1 - d / vortexRadius;
        const invD = 1 / d;
        const rx = dx * invD;
        const ry = dy * invD;
        const orbit = 12 + seeds[i] * 32;
        fx = fx * (1 - fall * 0.85) + rx * ((d - orbit) * 14 * fall) - ry * (280 * fall);
        fy = fy * (1 - fall * 0.85) + ry * ((d - orbit) * 14 * fall) + rx * (280 * fall);
      }
    } else if (pointerActive) {
      const dx = x - ptrPxX;
      const dy = y - ptrPxY;
      const d2 = dx * dx + dy * dy;
      if (d2 < r2 && d2 > 0.5) {
        const d = Math.sqrt(d2);
        const fall = 1 - d / interactRadius;
        const wFall = fall * fall;
        const invD = 1 / d;
        const push = (520 + seeds[i] * 380) * wFall;
        fx += (dx * invD) * push + ptrVx * (1.8 * wFall);
        fy += (dy * invD) * push + ptrVy * (1.8 * wFall);
      }
    }

    vx = (vx + fx * dt) * damp;
    vy = (vy + fy * dt) * damp;
    x += vx * dt;
    y += vy * dt;

    posX[i] = x;
    posY[i] = y;
    prevPosX[i] = px;
    prevPosY[i] = py;
    velX[i] = vx;
    velY[i] = vy;

    const ex = x - hx;
    const ey = y - hy;
    const disp2 = ex * ex + ey * ey;
    if (disp2 > maxDisp2) maxDisp2 = disp2;

    if (disp2 > 0.25 || Math.abs(x - px) > 0.08 || Math.abs(y - py) > 0.08) {
      const loX = Math.min(x, px);
      const hiX = Math.max(x, px);
      const loY = Math.min(y, py);
      const hiY = Math.max(y, py);
      if (loX < dMinX) dMinX = loX;
      if (hiX > dMaxX) dMaxX = hiX;
      if (loY < dMinY) dMinY = loY;
      if (hiY > dMaxY) dMaxY = hiY;
    }
  }

  if (dMaxX > dMinX && dMaxY > dMinY) {
    curDirtyX0 = Math.max(0, Math.floor(dMinX) - 6);
    curDirtyY0 = Math.max(0, Math.floor(dMinY) - 6);
    curDirtyX1 = Math.min(w, Math.ceil(dMaxX) + 8);
    curDirtyY1 = Math.min(h, Math.ceil(dMaxY) + 8);
  } else {
    curDirtyX0 = 0;
    curDirtyY0 = 0;
    curDirtyX1 = 0;
    curDirtyY1 = 0;
  }

  return !pointerActive && !pointerHeld && maxDisp2 < 0.16 && idleSeconds >= 0.8;
}

function tick(now: number) {
  const t0 = tickProbe.begin();
  rafId = 0;
  if (disposed || hidden || reduceMotion || !ctx2d || !imgData || !u32) {
    tickProbe.setActive(false);
    tickProbe.end(t0, false);
    return;
  }

  if (isFrozen()) {
    // `?freeze` (P0-05): the settled state; the morph is analytic and the
    // spring physics converge on the homes, which is the resting frame.
    morphTime = MORPH_DURATION_SEC + 1;
    pausedMorphSec = morphTime;
    if (!settledPosted) {
      settledPosted = true;
      post({ type: "settled" });
    }
    renderRestingFrame();
    tickProbe.setActive(false);
    tickProbe.end(t0, true);
    return;
  }

  if (morphOriginMs === null) {
    morphOriginMs = now - pausedMorphSec * 1000;
  }

  if (lastDrawMs > 0 && now - lastDrawMs < ACTIVE_INTERVAL_MS) {
    rafId = requestAnimationFrame(tick);
    tickProbe.end(t0, false);
    return;
  }

  const dt = lastTickMs > 0 ? clamp((now - lastTickMs) * 0.001, 0.008, 0.05) : 0.032;
  lastTickMs = now;
  lastDrawMs = now;

  const wallMorphSec = (now - morphOriginMs) * 0.001;
  const convergedAndIdle = stepPhysics(dt, wallMorphSec);

  if (convergedAndIdle) {
    renderRestingFrame();
    lastTickMs = 0;
    lastDrawMs = 0;
    tickProbe.setActive(false);
    tickProbe.end(t0, true);
    return; // Hard 0% CPU sleep until next pointer or resize event
  }

  if (nullFill) {
    renderNullFrame();
  } else if (morphTime < MORPH_DURATION_SEC) {
    stampParticlesRect(u32, layout.w, layout.h, 0, 0, layout.w, layout.h);
    ctx2d.putImageData(imgData, 0, 0);
  } else {
    const hasPrev = prevDirtyX1 > prevDirtyX0 && prevDirtyY1 > prevDirtyY0;
    const hasCur = curDirtyX1 > curDirtyX0 && curDirtyY1 > curDirtyY0;
    if (hasPrev || hasCur) {
      const ux0 = hasPrev && hasCur ? Math.min(prevDirtyX0, curDirtyX0) : hasCur ? curDirtyX0 : prevDirtyX0;
      const uy0 = hasPrev && hasCur ? Math.min(prevDirtyY0, curDirtyY0) : hasCur ? curDirtyY0 : prevDirtyY0;
      const ux1 = hasPrev && hasCur ? Math.max(prevDirtyX1, curDirtyX1) : hasCur ? curDirtyX1 : prevDirtyX1;
      const uy1 = hasPrev && hasCur ? Math.max(prevDirtyY1, curDirtyY1) : hasCur ? curDirtyY1 : prevDirtyY1;

      stampParticlesRect(u32, layout.w, layout.h, ux0, uy0, ux1, uy1);
      ctx2d.putImageData(imgData, 0, 0, ux0, uy0, ux1 - ux0, uy1 - uy0);
    }
    prevDirtyX0 = curDirtyX0;
    prevDirtyY0 = curDirtyY0;
    prevDirtyX1 = curDirtyX1;
    prevDirtyY1 = curDirtyY1;
  }
  rafId = requestAnimationFrame(tick);
  tickProbe.end(t0, true);
}

function startLoop() {
  if (disposed || hidden || reduceMotion || rafId || count === 0 || (morphHeld && !isFrozen())) return;
  lastTickMs = 0;
  lastDrawMs = 0;
  morphOriginMs = null;
  rafId = requestAnimationFrame(tick);
  tickProbe.setActive(true);
}

function disposeWorker() {
  disposed = true;
  if (fontFallbackTimer !== null) {
    clearTimeout(fontFallbackTimer);
    fontFallbackTimer = null;
  }
  stopLoop();
  canvasRef = null;
  ctx2d = null;
  imgData = null;
  u32 = null;
  restU32 = null;
  count = 0;
}

const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isDedicatedWorker) {
  self.onmessage = (event: MessageEvent<StudioWorkerInMessage>) => {
    const msg = event.data;
    if (perf && perf.handle(msg)) return;
    if (msg.type === "init") {
      if (holdForHooks(msg.hooks, event)) return;
      nullFill = layerNull("hero-particles");
      if (msg.perf && !perf) {
        perf = createWorkerPerf("face-sw", (m) => self.postMessage(m));
        tickProbe = perf.loopProbe({ id: "hero-particles:tick", layer: "hero-particles" });
        perf.setDescribe(() => ({
          active: rafId !== 0,
          tier: "software",
          canvas: canvasRef ? { w: canvasRef.width, h: canvasRef.height } : null,
          cssWidth,
          cssHeight,
          cadenceMs: ACTIVE_INTERVAL_MS,
          particles: count,
          hidden,
        }));
      }
      canvasRef = msg.canvas;
      cssWidth = msg.cssWidth;
      cssHeight = msg.cssHeight;
      reduceMotion = msg.reduceMotion;
      morphHeld = msg.morphHeld === true && !isFrozen();
      disposed = false;
      readyPosted = false;
      settledPosted = false;
      morphTime = reduceMotion ? MORPH_DURATION_SEC + 1 : 0;
      pausedMorphSec = morphTime;

      fetch(`${msg.origin}/scenes/face-particles.bin`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((buf) => {
          if (disposed) return;
          const data = parsePointCloud(buf);
          buildParticles(data);
        })
        .catch(() => {
          if (!disposed) post({ type: "error" });
        });
    } else if (msg.type === "resize") {
      resizeBacking(msg.cssWidth, msg.cssHeight);
      if (count > 0 && ctx2d && imgData && u32) {
        if (reduceMotion || morphTime >= MORPH_DURATION_SEC) {
          renderRestingFrame();
        } else {
          renderIntroHoldFrame();
        }
      }
      if (!hidden && !reduceMotion && !rafId && morphTime < MORPH_DURATION_SEC) {
        startLoop();
      }
    } else if (msg.type === "fontsReady") {
      fontsReady = true;
      if (fontFallbackTimer !== null) {
        clearTimeout(fontFallbackTimer);
        fontFallbackTimer = null;
      }
      if (count > 0 && !hidden && !reduceMotion && !rafId && !morphHeld) {
        startLoop();
      }
    } else if (msg.type === "releaseMorph") {
      if (!morphHeld) return;
      morphHeld = false;
      fontsReady = true;
      if (count > 0 && !hidden && !reduceMotion && !rafId) {
        startLoop();
      }
    } else if (msg.type === "pointer") {
      pointerActive = msg.active;
      ptrPxX = (msg.ndcX * 0.5 + 0.5) * layout.w;
      ptrPxY = (0.5 - msg.ndcY * 0.5) * layout.h;
      if (!msg.active) {
        hasPrevPtr = false;
        pointerHeld = false;
      } else {
        idleSeconds = 0;
        if (count > 0 && !hidden && !reduceMotion && !rafId) {
          startLoop();
        }
      }
    } else if (msg.type === "held") {
      pointerHeld = msg.held;
      if (msg.held) {
        idleSeconds = 0;
        if (count > 0 && !hidden && !reduceMotion && !rafId) {
          startLoop();
        }
      }
    } else if (msg.type === "visibility") {
      hidden = msg.hidden;
      if (hidden) {
        pointerHeld = false;
        stopLoop();
      } else if (count > 0 && !reduceMotion) {
        if (morphTime < MORPH_DURATION_SEC || pointerActive) {
          startLoop();
        }
      }
    } else if (msg.type === "reduceMotion") {
      reduceMotion = msg.reduceMotion;
      if (reduceMotion) {
        stopLoop();
        morphTime = MORPH_DURATION_SEC + 1;
        renderRestingFrame();
        if (!settledPosted) {
          settledPosted = true;
          post({ type: "settled" });
        }
      } else {
        startLoop();
      }
    } else if (msg.type === "dispose") {
      disposeWorker();
    }
  };
}
