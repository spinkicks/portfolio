/**
 * Renders the loading transition into /secret "petina":
 * Fetches the user's Studio face point cloud (`/scenes/face-particles.bin`), renders
 * David's 3D-shaded micro-sphere bust on warm #F7F4EC paper, fluidly morphs it
 * into "i love you" using spatial bucket-matched C2 curl arcs, pauses so the
 * message reads crisply, then dissolves the particles upward into thin air as
 * the daytime Pajama Parties ASCII stage fades in beneath.
 */

const FPC1_MAGIC = 0x31435046; // "FPC1"

interface FaceCloudData {
  count: number;
  homes: Float32Array;
  meta: Float32Array; // [shade, sizeWeight, looseness]
  seeds: Float32Array;
}

let cachedFaceCloud: Promise<FaceCloudData> | null = null;

function seedMix(x: number): number {
  let h = x | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  return h ^ (h >>> 16);
}

function parseFaceCloud(buffer: ArrayBuffer): FaceCloudData {
  const view = new DataView(buffer);
  if (buffer.byteLength < 16 || view.getUint32(0, true) !== FPC1_MAGIC) {
    throw new Error("Invalid point cloud buffer");
  }
  const count = view.getUint32(4, true);
  if (buffer.byteLength < 16 + count * 8) {
    throw new Error("Truncated point cloud buffer");
  }

  const homes = new Float32Array(count * 2);
  const meta = new Float32Array(count * 3);
  const seeds = new Float32Array(count);

  const inv16 = 1.0 / 65535.0;
  const inv255 = 1.0 / 255.0;
  const inv15 = 1.0 / 15.0;

  let rng = seedMix(0x9e3779b9);
  for (let i = 0; i < count; i += 1) {
    const off = 16 + i * 8;
    const qx = view.getUint16(off, true);
    const qy = view.getUint16(off + 2, true);
    const qs = view.getUint8(off + 6);
    const qm = view.getUint8(off + 7);

    homes[i * 2] = qx * inv16 * 2.0 - 1.0;
    homes[i * 2 + 1] = qy * inv16 * 2.0 - 1.0;

    meta[i * 3] = qs * inv255;
    meta[i * 3 + 1] = (qm & 0x0f) * inv15;
    meta[i * 3 + 2] = ((qm >> 4) & 0x0f) * inv15;

    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    seeds[i] = (rng >>> 0) / 4294967295.0;
  }

  return { count, homes, meta, seeds };
}

function loadFaceCloud(): Promise<FaceCloudData> {
  if (!cachedFaceCloud) {
    cachedFaceCloud = fetch("/scenes/face-particles.bin", { cache: "force-cache" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(parseFaceCloud)
      .catch((err) => {
        cachedFaceCloud = null;
        throw err;
      });
  }
  return cachedFaceCloud;
}

const BUCKET_COLS = 28;
const BUCKET_ROWS = 18;
const NUM_BUCKETS = BUCKET_COLS * BUCKET_ROWS;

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
  const invX = BUCKET_COLS / xSpan;
  const invY = BUCKET_ROWS / ySpan;

  let rng = seedMix(0x6c8e9cf5);
  for (let i = 0; i < count; i += 1) {
    const x = stride === 1 ? xs[i]! : xs[i * stride + xOff]!;
    const y = stride === 1 ? ys[i]! : ys[i * stride + yOff]!;
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jx = ((rng >>> 0) / 4294967295.0 - 0.5) * 1.4;
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jy = ((rng >>> 0) / 4294967295.0 - 0.5) * 1.4;

    let c = Math.floor((x - xMin) * invX + jx);
    let r = Math.floor((y - yMin) * invY + jy);
    if (c < 0) c = 0;
    else if (c >= BUCKET_COLS) c = BUCKET_COLS - 1;
    if (r < 0) r = 0;
    else if (r >= BUCKET_ROWS) r = BUCKET_ROWS - 1;
    const b = c * BUCKET_ROWS + r;
    bucketOf[i] = b;
    counts[b]! += 1;
  }

  const offsets = new Int32Array(NUM_BUCKETS);
  let sum = 0;
  for (let b = 0; b < NUM_BUCKETS; b += 1) {
    offsets[b] = sum;
    sum += counts[b]!;
  }

  const order = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    const b = bucketOf[i]!;
    const idx = offsets[b]!;
    offsets[b] = idx + 1;
    order[idx] = i;
  }
  return order;
}

function resolveDisplayFont(): string {
  if (typeof document === "undefined") {
    return '"DM Serif Display", Georgia, serif';
  }
  const bodyVal = getComputedStyle(document.body).getPropertyValue("--font-harvey").trim();
  if (bodyVal) return `${bodyVal}, "DM Serif Display", Georgia, serif`;
  const htmlVal = getComputedStyle(document.documentElement).getPropertyValue("--font-harvey").trim();
  if (htmlVal) return `${htmlVal}, "DM Serif Display", Georgia, serif`;
  return '"DM Serif Display", Georgia, serif';
}

function generateLoveTargets(
  faceHomes: Float32Array,
  count: number,
  twoLines: boolean
): Float32Array {
  const out = new Float32Array(count * 2);
  const w = 1400;
  const h = 640;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    out.set(faceHomes.subarray(0, count * 2));
    return out;
  }

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const serif = resolveDisplayFont();

  if (twoLines) {
    ctx.font = `400 228px ${serif}`;
    ctx.fillText("i love", w * 0.5, h * 0.34);
    ctx.fillText("you", w * 0.5, h * 0.69);
  } else {
    ctx.font = `400 246px ${serif}`;
    ctx.fillText("i love you", w * 0.5, h * 0.5);
  }

  const img = ctx.getImageData(0, 0, w, h).data;
  const rawX: number[] = [];
  const rawY: number[] = [];
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;

  for (let y = 0; y < h; y += 2) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x += 2) {
      if ((img[rowOff + x * 4 + 3] ?? 0) > 108) {
        rawX.push(x);
        rawY.push(y);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const nInk = rawX.length;
  if (nInk === 0) {
    out.set(faceHomes.subarray(0, count * 2));
    return out;
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const targetWidth = twoLines ? 1.56 : 1.52;
  const scale = targetWidth / Math.max(maxX - minX, 1);

  const tx = new Float32Array(count);
  const ty = new Float32Array(count);

  let rng = seedMix(0x243f6a88);
  for (let i = 0; i < count; i += 1) {
    const srcIdx = Math.floor((i * nInk) / count);
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jx = ((rng >>> 0) / 4294967295.0 - 0.5) * 2.2;
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const jy = ((rng >>> 0) / 4294967295.0 - 0.5) * 2.2;
    tx[i] = (rawX[srcIdx]! + jx - cx) * scale;
    ty[i] = -(rawY[srcIdx]! + jy - cy) * scale + 0.03;
  }

  const faceOrder = bucketOrder(faceHomes, faceHomes, count, -1.0, 2.0, -1.0, 2.0, 2, 0, 1);
  const textOrder = bucketOrder(tx, ty, count, -0.85, 1.7, -0.6, 1.2, 1);

  for (let k = 0; k < count; k += 1) {
    const fi = faceOrder[k]!;
    const ti = textOrder[k]!;
    out[fi * 2] = tx[ti]!;
    out[fi * 2 + 1] = ty[ti]!;
  }

  return out;
}

const INTRO_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aHome;
layout(location = 1) in vec3 aMeta;  // x=shade, y=sizeWeight, z=looseness
layout(location = 2) in float aSeed;
layout(location = 3) in vec2 aTarget;

uniform vec2 uScale;
uniform float uOffsetY;
uniform float uPointSizeBase;
uniform float uElapsed;

out vec3 vBaseCol;
out float vSpecGain;
out float vWarmth;
out float vFade;

void main() {
  float shade = aMeta.x;
  float sizeW = aMeta.y;
  float loose = aMeta.z;

  // Phase timings (total ~3.85s):
  //   0.00..0.38s : Face bust holds & gently breathes
  //   0.38..1.80s : Silky C2 curl-arc morph into "i love you"
  //   1.80..2.70s : Clean "i love you" hold with delicate shimmer
  //   2.70..3.85s : Upward curl gust dispersion & fade out to 0
  float xNorm = clamp((aHome.x + 0.72) / 1.44, 0.0, 1.0);
  float mStart = 0.34 + xNorm * 0.22 + aSeed * 0.16;
  float rawM = clamp((uElapsed - mStart) / 1.10, 0.0, 1.0);
  float q = rawM * rawM * rawM * (rawM * (rawM * 6.0 - 15.0) + 10.0);
  float invQ = 1.0 - q;
  float morph = mix(q, 1.0 - invQ * invQ, 0.42);

  float dStart = 2.66 + aSeed * 0.38 + (1.0 - abs(aTarget.x) * 0.4) * 0.14;
  float rawD = clamp((uElapsed - dStart) / 0.84, 0.0, 1.0);
  float disperse = rawD * rawD * (2.2 - 1.2 * rawD);

  vec2 mid = (aHome + aTarget) * 0.5;
  vec2 fastArc = vec2(
    sin(mid.y * 5.2 + aSeed * 3.9) * 0.68 + cos(mid.x * 4.1 - 0.7) * 0.32,
    cos(mid.x * 4.9 + aSeed * 3.1) * 0.68 - sin(mid.y * 4.3 + 0.5) * 0.32
  );
  vec2 travel = aTarget - aHome;
  vec2 perp = vec2(-travel.y, travel.x);
  float om = 1.0 - morph;
  float arc = 16.0 * morph * morph * om * om;
  float bow = (aSeed - 0.5) * 0.18;

  vec2 pos = mix(aHome, aTarget, morph) + (fastArc * (0.095 + 0.06 * aSeed) + perp * bow) * arc;

  // Delicate breathing tremble on face/text before dispersing
  float alive = smoothstep(0.05, 0.35, uElapsed) * (1.0 - disperse);
  vec2 breathe = vec2(
    sin(uElapsed * 2.2 + aSeed * 19.0 + pos.y * 3.4),
    cos(uElapsed * 1.9 + aSeed * 13.0 + pos.x * 3.1)
  ) * (0.004 + loose * 0.008) * alive;

  // Upward curl gust dispersion at end
  vec2 gust = vec2(
    (aSeed - 0.5) * 0.85 + sin(pos.y * 5.5 + aSeed * 9.0) * 0.35,
    0.58 + 0.82 * fract(aSeed * 7.13)
  ) * (disperse * 0.76);

  vec2 finalPos = pos + breathe + gust;
  float ndcZ = (aSeed - 0.5) * 0.08 - arc * 0.32 - disperse * 0.25;
  gl_Position = vec4(finalPos * uScale + vec2(0.0, uOffsetY), clamp(ndcZ, -0.95, 0.95), 1.0);

  float grainVar = mix(0.84, 1.16, aSeed);
  float edgeScale = mix(1.0, 0.86, smoothstep(0.3, 0.9, loose));
  float morphSize = 1.0 + arc * 0.32;
  float fadeSize = 1.0 - disperse * 0.72;
  float pt = uPointSizeBase * grainVar * mix(0.88, 1.10, sizeW) * edgeScale * morphSize * fadeSize;
  gl_PointSize = clamp(pt, 1.5, 16.0);

  float entryFade = smoothstep(0.0, 0.16, uElapsed);
  float exitFade = 1.0 - smoothstep(0.18, 0.98, rawD);
  vFade = entryFade * exitFade;

  float beadVar = mix(0.92, 1.08, fract(aSeed * 19.37));
  float textTone = mix(0.05, 0.16, aSeed);
  float tone = mix(shade, textTone, morph) * beadVar;

  // Match Studio FaceParticleEngine obsidian palette at start, softly warming into
  // sakura/sky tint on rim highlights as "i love you" forms & dissolves.
  vec3 col = mix(vec3(0.038, 0.046, 0.065), vec3(0.22, 0.25, 0.31), smoothstep(0.08, 0.50, tone));
  col = mix(col, vec3(0.70, 0.73, 0.78), smoothstep(0.46, 0.96, tone));
  vec3 warmText = mix(vec3(0.075, 0.115, 0.105), vec3(0.82, 0.45, 0.59), fract(aSeed * 5.7) * 0.42);
  vBaseCol = mix(col, warmText, morph * 0.42);
  vSpecGain = 0.24 + 0.48 * (1.0 - clamp(tone, 0.0, 1.0)) + arc * 0.4;
  vWarmth = clamp(morph * 0.5 + disperse * 0.5, 0.0, 1.0);
}
`;

const INTRO_FS = `#version 300 es
precision highp float;

in vec3 vBaseCol;
in float vSpecGain;
in float vWarmth;
in float vFade;

out vec4 outColor;

void main() {
  if (vFade < 0.015) discard;

  vec2 uv = (gl_PointCoord - 0.5) * 2.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;

  float edgeAlpha = smoothstep(1.0, 0.62, r2);
  float nz = sqrt(max(0.0, 1.0 - r2));
  vec3 normal = vec3(uv.x, -uv.y, nz);

  float wrapDiff = clamp((dot(normal, vec3(0.422, 0.603, 0.683)) + 0.30) * 0.769, 0.0, 1.0);
  float bh = max(dot(normal, vec3(0.229, 0.328, 0.916)), 0.0);
  float bh2 = bh * bh;
  float bh4 = bh2 * bh2;
  float bh8 = bh4 * bh4;
  float spec = bh8 * bh8 * 0.14;

  float invNz = 1.0 - nz;
  float rim = invNz * invNz * max(dot(normal, vec3(-0.80, 0.36, 0.45)) + 0.4, 0.0);
  float sphereAO = 0.48 + 0.52 * (nz * (1.5 - 0.5 * nz));
  float sphereLight = (0.58 + 0.54 * wrapDiff + 0.16 * rim) * (0.64 + 0.36 * sphereAO);

  vec3 specCol = mix(vec3(0.88, 0.91, 0.96), vec3(0.96, 0.76, 0.85), vWarmth);
  vec3 col = vBaseCol * sphereLight + specCol * (spec * vSpecGain * 0.42);
  col = min(col, vec3(0.88, 0.88, 0.92));

  float alpha = edgeAlpha * vFade;
  if (alpha < 0.03) discard;
  outColor = vec4(col * alpha, alpha);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export const PETINA_INTRO_DURATION_SEC = 3.9;

export interface PetinaLoveIntroHandle {
  dispose: () => void;
}

/**
 * Starts the face -> "i love you" -> dissolve particle sequence on the given canvas.
 * Calls `onVeilOpacity(opacity)` so the warm #F7F4EC backdrop seamlessly reveals the
 * Pajama Parties stage underneath as the particles float away, and `onComplete()` once vanished.
 */
export function startPetinaLoveIntro(
  canvas: HTMLCanvasElement,
  options: {
    reducedMotion: boolean;
    onVeilOpacity: (opacity: number) => void;
    onComplete: () => void;
  }
): PetinaLoveIntroHandle {
  if (options.reducedMotion) {
    options.onVeilOpacity(0);
    const id = window.setTimeout(options.onComplete, 60);
    return { dispose: () => window.clearTimeout(id) };
  }

  let disposed = false;
  let rafId = 0;

  let width = 1;
  let height = 1;
  let scaleX = 0.86;
  let scaleY = 0.86;
  let offsetY = 0;

  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: true,
    powerPreference: "high-performance",
  });

  let prog: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let vbo: WebGLBuffer | null = null;

  if (gl) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, INTRO_VS);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, INTRO_FS);
    if (vs && fs) {
      const p = gl.createProgram();
      if (p) {
        gl.attachShader(p, vs);
        gl.attachShader(p, fs);
        gl.linkProgram(p);
        if (gl.getProgramParameter(p, gl.LINK_STATUS)) {
          prog = p;
        } else {
          gl.deleteProgram(p);
        }
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    }
  }

  const c2d = prog ? null : canvas.getContext("2d", { alpha: true });

  const syncSize = () => {
    const cssW = window.innerWidth || 1280;
    const cssH = window.innerHeight || 720;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = Math.max(1, Math.round(cssW * dpr));
    height = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    if (gl) gl.viewport(0, 0, width, height);

    const aspect = width / Math.max(height, 1);
    if (aspect >= 0.85) {
      const fit = 0.86;
      offsetY = 0;
      if (aspect >= 1.0) {
        scaleX = fit / aspect;
        scaleY = fit;
      } else {
        scaleX = fit;
        scaleY = fit * aspect;
      }
    } else {
      const fit = 0.98;
      scaleX = fit;
      scaleY = fit * aspect;
      offsetY = -0.16;
    }
  };

  syncSize();
  window.addEventListener("resize", syncSize, { passive: true });

  const safetyTimer = window.setTimeout(() => {
    if (!disposed) {
      options.onVeilOpacity(0);
      options.onComplete();
    }
  }, 5500);

  void loadFaceCloud()
    .then((cloud) => {
      if (disposed) return;

      const cssW = window.innerWidth || 1280;
      const cssH = window.innerHeight || 720;
      const twoLines = cssW / Math.max(cssH, 1) < 0.72;

      if (gl && prog) {
        const rendererInfo = (() => {
          const dbg = gl.getExtension("WEBGL_debug_renderer_info");
          if (!dbg) return "";
          return String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "").toLowerCase();
        })();
        const isSoftware = /swiftshader|llvmpipe|software|microsoft basic/.test(rendererInfo);
        const count = Math.min(cloud.count, isSoftware ? 16000 : 72000);

        const homes = cloud.homes.subarray(0, count * 2);
        const targets = generateLoveTargets(homes, count, twoLines);

        // Stride = 8 floats: [homeX, homeY, shade, sizeW, loose, seed, targetX, targetY]
        const bufData = new Float32Array(count * 8);
        for (let i = 0; i < count; i += 1) {
          const o = i * 8;
          bufData[o] = cloud.homes[i * 2]!;
          bufData[o + 1] = cloud.homes[i * 2 + 1]!;
          bufData[o + 2] = cloud.meta[i * 3]!;
          bufData[o + 3] = cloud.meta[i * 3 + 1]!;
          bufData[o + 4] = cloud.meta[i * 3 + 2]!;
          bufData[o + 5] = cloud.seeds[i]!;
          bufData[o + 6] = targets[i * 2]!;
          bufData[o + 7] = targets[i * 2 + 1]!;
        }

        vbo = gl.createBuffer();
        vao = gl.createVertexArray();
        if (!vbo || !vao) {
          options.onVeilOpacity(0);
          options.onComplete();
          return;
        }

        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, bufData, gl.STATIC_DRAW);

        const stride = 32;
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 8);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 20);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 24);
        gl.bindVertexArray(null);

        const uScaleLoc = gl.getUniformLocation(prog, "uScale");
        const uOffsetYLoc = gl.getUniformLocation(prog, "uOffsetY");
        const uPtLoc = gl.getUniformLocation(prog, "uPointSizeBase");
        const uElapsedLoc = gl.getUniformLocation(prog, "uElapsed");
        const densityComp = Math.sqrt(90000 / Math.max(count, 1));

        let elapsed = 0;
        let lastMs = performance.now();

        const tick = (nowMs: number) => {
          if (disposed) return;
          const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
          lastMs = nowMs;
          if (!document.hidden) {
            elapsed += dt;
          }

          // Smoothly lift #F7F4EC veil between 2.85s and 3.85s as "i love you" dissolves
          const veilRaw = Math.max(0, Math.min(1, (elapsed - 2.82) / 1.0));
          const veilOpacity = 1 - veilRaw * veilRaw * (3 - 2 * veilRaw);
          options.onVeilOpacity(veilOpacity);

          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.enable(gl.DEPTH_TEST);
          gl.depthFunc(gl.LEQUAL);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

          const minDim = Math.min(width, height);
          const pointSizeBase = (minDim / 285.0) * 1.06 * densityComp;

          gl.useProgram(prog);
          gl.uniform2f(uScaleLoc, scaleX, scaleY);
          gl.uniform1f(uOffsetYLoc, offsetY);
          gl.uniform1f(uPtLoc, pointSizeBase);
          gl.uniform1f(uElapsedLoc, elapsed);

          gl.bindVertexArray(vao);
          gl.drawArrays(gl.POINTS, 0, count);
          gl.bindVertexArray(null);

          if (elapsed >= PETINA_INTRO_DURATION_SEC) {
            window.clearTimeout(safetyTimer);
            options.onVeilOpacity(0);
            options.onComplete();
            return;
          }
          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return;
      }

      // Lightweight Canvas2D fallback if WebGL2 context is unavailable
      if (c2d) {
        const subCount = Math.min(cloud.count, 5000);
        const homes = new Float32Array(subCount * 2);
        const step = Math.max(1, Math.floor(cloud.count / subCount));
        for (let i = 0; i < subCount; i += 1) {
          const si = i * step;
          homes[i * 2] = cloud.homes[si * 2]!;
          homes[i * 2 + 1] = cloud.homes[si * 2 + 1]!;
        }
        const targets = generateLoveTargets(homes, subCount, twoLines);
        let elapsed = 0;
        let lastMs = performance.now();

        const tick2d = (nowMs: number) => {
          if (disposed) return;
          const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
          lastMs = nowMs;
          elapsed += dt;

          const veilRaw = Math.max(0, Math.min(1, (elapsed - 2.82) / 1.0));
          options.onVeilOpacity(1 - veilRaw * veilRaw * (3 - 2 * veilRaw));

          c2d.clearRect(0, 0, width, height);
          const rawM = Math.max(0, Math.min(1, (elapsed - 0.35) / 1.25));
          const morph = rawM * rawM * (3 - 2 * rawM);
          const rawD = Math.max(0, Math.min(1, (elapsed - 2.7) / 0.9));
          const disp = rawD * rawD;
          const alpha = Math.max(0, Math.min(1, (1 - rawD) * Math.min(1, elapsed / 0.16)));
          c2d.fillStyle = `rgba(20, 33, 26, ${alpha.toFixed(3)})`;

          const hw = width * 0.5;
          const hh = height * 0.5;
          for (let i = 0; i < subCount; i += 1) {
            const xN = homes[i * 2]! * (1 - morph) + targets[i * 2]! * morph;
            const yN =
              homes[i * 2 + 1]! * (1 - morph) +
              targets[i * 2 + 1]! * morph +
              disp * (0.4 + 0.5 * ((i % 7) / 7));
            const px = (xN * scaleX + 1) * hw;
            const py = (1 - (yN * scaleY + offsetY)) * hh;
            c2d.fillRect(px, py, 2.2, 2.2);
          }

          if (elapsed >= PETINA_INTRO_DURATION_SEC) {
            window.clearTimeout(safetyTimer);
            options.onVeilOpacity(0);
            options.onComplete();
            return;
          }
          rafId = requestAnimationFrame(tick2d);
        };
        rafId = requestAnimationFrame(tick2d);
        return;
      }

      options.onVeilOpacity(0);
      options.onComplete();
    })
    .catch(() => {
      if (!disposed) {
        window.clearTimeout(safetyTimer);
        options.onVeilOpacity(0);
        options.onComplete();
      }
    });

  return {
    dispose: () => {
      disposed = true;
      window.clearTimeout(safetyTimer);
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncSize);
      if (gl) {
        if (vbo) gl.deleteBuffer(vbo);
        if (vao) gl.deleteVertexArray(vao);
        if (prog) gl.deleteProgram(prog);
      }
    },
  };
}
