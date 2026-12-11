import { seedMix } from "./core/testHooksCore";

/**
 * Samples crisp 2D particle positions spelling "Hi." on an OffscreenCanvas (in
 * a Web Worker) or HTMLCanvasElement (main-thread fallback) and spatially pairs
 * them with portrait homes in O(N) time (~1.5ms) with dithered buckets.
 */

const COLS = 24;
const ROWS = 16;
const NUM_BUCKETS = COLS * ROWS;

function bucketOrder(
  xs: Float32Array,
  ys: Float32Array,
  count: number,
  xMin: number,
  xSpan: number,
  yMin: number,
  ySpan: number,
  stride = 1,
  xOff = 0,
  yOff = 1
): Int32Array {
  const counts = new Int32Array(NUM_BUCKETS);
  const bucketOf = new Uint16Array(count);
  const invX = COLS / xSpan;
  const invY = ROWS / ySpan;

  let rng = seedMix(0x6c8e9cf5);
  for (let i = 0; i < count; i++) {
    const x = stride === 1 ? xs[i] : xs[i * stride + xOff];
    const y = stride === 1 ? ys[i] : ys[i * stride + yOff];
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jx = ((rng >>> 0) / 4294967295.0 - 0.5) * 1.5;
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jy = ((rng >>> 0) / 4294967295.0 - 0.5) * 1.5;

    let c = Math.floor((x - xMin) * invX + jx);
    let r = Math.floor((y - yMin) * invY + jy);
    if (c < 0) c = 0;
    else if (c >= COLS) c = COLS - 1;
    if (r < 0) r = 0;
    else if (r >= ROWS) r = ROWS - 1;
    const b = c * ROWS + r;
    bucketOf[i] = b;
    counts[b]++;
  }

  const offsets = new Int32Array(NUM_BUCKETS);
  let sum = 0;
  for (let b = 0; b < NUM_BUCKETS; b++) {
    offsets[b] = sum;
    sum += counts[b];
  }

  const order = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const b = bucketOf[i];
    order[offsets[b]++] = i;
  }
  return order;
}

export function generateIntroTextTargets(
  faceHomes: Float32Array,
  count: number,
  text = "Hi."
): Float32Array {
  const out = new Float32Array(count * 2);

  const w = 1024;
  const h = 512;

  let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  if (typeof OffscreenCanvas !== "undefined") {
    const off = new OffscreenCanvas(w, h);
    ctx = off.getContext("2d", { willReadFrequently: true });
  } else if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  }

  if (!ctx) {
    out.set(faceHomes.subarray(0, count * 2));
    return out;
  }

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '700 310px "Space Grotesk", "Geist", "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.fillText(text, w * 0.5, h * 0.52);

  const imgData = ctx.getImageData(0, 0, w, h).data;

  const maxInk = (w >> 1) * (h >> 1);
  const rawX = new Uint16Array(maxInk);
  const rawY = new Uint16Array(maxInk);
  let nInk = 0;
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;

  for (let y = 0; y < h; y += 2) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x += 2) {
      if (imgData[rowOff + x * 4 + 3] > 115) {
        rawX[nInk] = x;
        rawY[nInk] = y;
        nInk++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (nInk === 0) {
    out.set(faceHomes.subarray(0, count * 2));
    return out;
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const scale = 0.94 / Math.max(maxX - minX, 1);

  const textCoordsX = new Float32Array(count);
  const textCoordsY = new Float32Array(count);

  let rng = seedMix(0x243f6a88);
  for (let i = 0; i < count; i++) {
    const srcIdx = Math.floor((i * nInk) / count);
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jx = ((rng >>> 0) / 4294967295.0 - 0.5) * 2.1;
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jy = ((rng >>> 0) / 4294967295.0 - 0.5) * 2.1;
    textCoordsX[i] = (rawX[srcIdx] + jx - cx) * scale;
    textCoordsY[i] = -(rawY[srcIdx] + jy - cy) * scale + 0.04;
  }

  const faceOrder = bucketOrder(faceHomes, faceHomes, count, -1.0, 2.0, -1.0, 2.0, 2, 0, 1);
  const textOrder = bucketOrder(textCoordsX, textCoordsY, count, -0.6, 1.2, -0.45, 0.9, 1);

  for (let k = 0; k < count; k++) {
    const fi = faceOrder[k];
    const ti = textOrder[k];
    out[fi * 2] = textCoordsX[ti];
    out[fi * 2 + 1] = textCoordsY[ti];
  }

  return out;
}
