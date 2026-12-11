import { seedMix } from "../core/testHooksCore";

export interface RidgelinePalette {
  /** The footer background, and the colour the mist dissolves into. */
  paper: string;
  /** Body text and the logo. */
  ink: string;
  /** Muted accents and secondary metadata. */
  muted: string;
  /** Hairlines. */
  line: string;
  /** Accent token retained for preset parity. */
  heart: string;
  /** Dither tones from mist to deepest ridge. The first should be the paper. */
  tones: string[];
}

export type RidgelineTheme =
  | "evergreen"
  | "glacier"
  | "dusk"
  | "sepia"
  | "night";

export type RidgelinePreset = "auto" | RidgelineTheme;

export type RidgelinePresetMap = { [K in RidgelineTheme]: RidgelinePalette };

export const PRESETS: RidgelinePresetMap = {
  evergreen: {
    paper: "#f3f8f5",
    ink: "#14211a",
    muted: "#586b60",
    line: "#dce8e1",
    heart: "#e5484d",
    tones: [
      "#f3f8f5",
      "#d4ecdf",
      "#a5d7bb",
      "#69b38a",
      "#2e7c52",
      "#145131",
      "#0a2d1a",
    ],
  },
  glacier: {
    paper: "#f2f6fa",
    ink: "#121b26",
    muted: "#637184",
    line: "#dae3ed",
    heart: "#e5484d",
    tones: [
      "#f2f6fa",
      "#d6e6f4",
      "#a8cae7",
      "#6b9ecc",
      "#34679a",
      "#1a3e66",
      "#0b2140",
    ],
  },
  dusk: {
    paper: "#f8f4f7",
    ink: "#21151f",
    muted: "#7a6876",
    line: "#ecdfe8",
    heart: "#e5484d",
    tones: [
      "#f8f4f7",
      "#efdbe7",
      "#d9b2cb",
      "#b1789f",
      "#7a4975",
      "#4a2750",
      "#25102c",
    ],
  },
  sepia: {
    paper: "#f7f2ea",
    ink: "#231a10",
    muted: "#7b6d5c",
    line: "#e9dfcf",
    heart: "#d6452f",
    tones: [
      "#f7f2ea",
      "#efdfc6",
      "#ddbb8d",
      "#bb8a55",
      "#8a5a2e",
      "#5a3518",
      "#2f1a0b",
    ],
  },
  night: {
    paper: "#08100c",
    ink: "#e2eee7",
    muted: "#7d9286",
    line: "#18271f",
    heart: "#ff6369",
    tones: [
      "#08100c",
      "#0c1c14",
      "#123224",
      "#1a4b33",
      "#256a48",
      "#3a8c63",
      "#62b388",
    ],
  },
};

// #region ridge
// Pure helpers preserved identically for deterministic ordered-dither rendering.

/** Hex -> [r, g, b] in 0–255, or null for anything that isn't #rgb / #rrggbb. */
export function rdfHex(hex: string) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!m) return null;
  const h =
    m[1].length === 3
      ? m[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : m[1];
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/** [r, g, b] -> one opaque pixel for a little-endian Uint32 view of ImageData. */
export function rdfPack(rgb: number[]) {
  return ((255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]) >>> 0;
}

/** The classic 8×8 Bayer matrix, as thresholds in (0, 1). */
export const RDF_BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36,
  14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23,
  61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);

/** Palette index for a tone in [0, 1] across `n` colours at Bayer threshold `b`. */
export function rdfDither(tone: number, n: number, b: number) {
  const t = tone < 0 ? 0 : tone > 1 ? 1 : tone;
  const v = Math.floor(t * (n - 1) + b);
  return v > n - 1 ? n - 1 : v;
}

/** Integer lattice hash -> [0, 1). */
export function rdfHash(x: number, y: number, seed: number) {
  let h =
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
export function rdfNoise(x: number, y: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = rdfHash(xi, yi, seed);
  const b = rdfHash(xi + 1, yi, seed);
  const c = rdfHash(xi, yi + 1, seed);
  const d = rdfHash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal value noise, normalised back into [0, 1). */
export function rdfFbm(x: number, y: number, seed: number, octaves: number) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += rdfNoise(x, y, seed + o * 31) * amp;
    norm += amp;
    x *= 2.03;
    y *= 2.03;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Hermite step from e0 to e1, clamped. */
export function rdfSmooth(e0: number, e1: number, x: number) {
  const t =
    e1 === e0
      ? x < e0
        ? 0
        : 1
      : Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Ease-out cubic over a progress that may run outside [0, 1]. */
export function rdfEase(t: number) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - Math.pow(1 - c, 3);
}

/**
 * Crest row of ridge `i` of `layers` (0 is the farthest) for every column of
 * a `cols` × `rows` grid, plus `margin` columns either side for parallax.
 * Farther ridges sit higher with more, smaller peaks; nearer ones are lower,
 * broader and taller.
 */
export function rdfRidgeline(
  cols: number,
  rows: number,
  i: number,
  layers: number,
  seed: number,
  margin: number
) {
  const k = layers > 1 ? i / (layers - 1) : 1;
  const n = cols + margin * 2;
  const out = new Float32Array(n);
  const base = rows * (0.38 + 0.66 * Math.pow(k, 1.4));
  const amp = rows * (0.2 + 0.24 * k);
  const freq = 6 - 3.8 * k;
  // Near ridges climb toward both edges, one side more than the other, so the
  // range opens into a valley. Nothing climbs into the faded band at the top.
  const flankL = rows * 0.5 * k * k * k * (0.55 + 0.6 * rdfHash(i, 11, seed));
  const flankR = rows * 0.5 * k * k * k * (0.55 + 0.6 * rdfHash(i, 13, seed));
  const ceil = rows * 0.17;
  const tilt = (rdfHash(i, 7, seed) - 0.5) * rows * 0.34 * (0.4 + k);
  const s = (seed | 0) * 13 + i * 101;
  for (let x = 0; x < n; x++) {
    const u = (x - margin) / cols;
    const r1 = 1 - Math.abs(rdfNoise(u * freq + i * 3.7, 0.5, s) * 2 - 1);
    const r2 = 1 - Math.abs(rdfNoise(u * freq * 2.3, 3.5, s + 1) * 2 - 1);
    const f = rdfFbm(u * freq * 4.1, 9.5, s + 2, 3);
    const h = r1 * r1 * 0.62 + r2 * 0.24 + f * 0.14;
    const e = Math.min(1.2, Math.abs(u * 2 - 1));
    const y =
      base -
      h * amp +
      tilt * (u - 0.5) * 2 -
      (u < 0.5 ? flankL : flankR) * e * e * Math.sqrt(e);
    out[x] = y < ceil ? ceil - (ceil - y) * 0.25 : y;
  }
  return out;
}

/** Altitude in metres shown for a crest at `crest` rows down a `rows`-tall range. */
export function rdfElevation(
  crest: number,
  rows: number,
  layer: number,
  layers: number
) {
  const up = rows > 0 ? 1 - Math.min(1, Math.max(0, crest / rows)) : 0;
  return Math.round(420 + up * 2600 + (layers - 1 - layer) * 140);
}
// #endregion

export const RDF_INV_2_32 = 1 / 4294967296;

/** Static 256-entry lookup table for Math.exp(-q) over q in [0, 4]. */
export const RDF_EXP_LUT = (() => {
  const lut = new Float32Array(257);
  for (let i = 0; i <= 256; i++) {
    lut[i] = Math.exp(-(i / 64));
  }
  return lut;
})();

export const RDF_BAYER_F32 = new Float32Array(RDF_BAYER);

export const FOG_SEED_WARP = Math.imul(seedMix(77), 1442695041);
export const FOG_SEED_O0 = Math.imul(seedMix(31), 1442695041);
export const FOG_SEED_O1 = Math.imul(seedMix(62), 1442695041);
export const FOG_SEED_O2 = Math.imul(seedMix(93), 1442695041);
export const FOG_FBM_INV_NORM = 1 / 0.875;
export const FOG_INV_SMOOTH_SPAN = 1 / (0.74 - 0.3);

export function rdfFastNoise(x: number, y: number, seedTerm: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = Math.imul(xi, 374761393) + seedTerm;
  const x1 = Math.imul(xi + 1, 374761393) + seedTerm;
  const y0 = Math.imul(yi, 668265263);
  const y1 = Math.imul(yi + 1, 668265263);

  let ha = x0 + y0;
  ha = Math.imul(ha ^ (ha >>> 13), 1274126177);
  const a = ((ha ^ (ha >>> 16)) >>> 0) * RDF_INV_2_32;

  let hb = x1 + y0;
  hb = Math.imul(hb ^ (hb >>> 13), 1274126177);
  const b = ((hb ^ (hb >>> 16)) >>> 0) * RDF_INV_2_32;

  let hc = x0 + y1;
  hc = Math.imul(hc ^ (hc >>> 13), 1274126177);
  const c = ((hc ^ (hc >>> 16)) >>> 0) * RDF_INV_2_32;

  let hd = x1 + y1;
  hd = Math.imul(hd ^ (hd >>> 13), 1274126177);
  const d = ((hd ^ (hd >>> 16)) >>> 0) * RDF_INV_2_32;

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const RDF_MAX_LAYERS = 9;
export const RDF_MAX_TONES = 16;

const RDF_VERT_SRC = `#version 300 es
void main() {
  vec2 pos = vec2(
    gl_VertexID == 1 ? 3.0 : -1.0,
    gl_VertexID == 2 ? 3.0 : -1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

const RDF_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_ridgeData;
uniform int u_cols;
uniform int u_rows;
uniform int u_margin;
uniform int u_texWidth;
uniform int u_layers;
uniform int u_nTones;
uniform float u_fadeTo;
uniform float u_fogT;
uniform float u_mistK;
uniform float u_liftMist;
uniform float u_mistGlow;
uniform vec2 u_pointer;
uniform float u_clear;
uniform float u_invR2;
uniform float u_rev[9];
uniform int u_shift[9];
uniform vec3 u_palette[16];

out vec4 fragColor;

const float BAYER[64] = float[64](
  0.0078125, 0.5078125, 0.1328125, 0.6328125, 0.0390625, 0.5390625, 0.1640625, 0.6640625,
  0.7578125, 0.2578125, 0.8828125, 0.3828125, 0.7890625, 0.2890625, 0.9140625, 0.4140625,
  0.1953125, 0.6953125, 0.0703125, 0.5703125, 0.2265625, 0.7265625, 0.1015625, 0.6015625,
  0.9453125, 0.4453125, 0.8203125, 0.3203125, 0.9765625, 0.4765625, 0.8515625, 0.3515625,
  0.0546875, 0.5546875, 0.1796875, 0.6796875, 0.0234375, 0.5234375, 0.1484375, 0.6484375,
  0.8046875, 0.3046875, 0.9296875, 0.4296875, 0.7734375, 0.2734375, 0.8984375, 0.3984375,
  0.2421875, 0.7421875, 0.1171875, 0.6171875, 0.2109375, 0.7109375, 0.0859375, 0.5859375,
  0.9921875, 0.4921875, 0.8671875, 0.3671875, 0.9609375, 0.4609375, 0.8359375, 0.3359375
);

float rdfHash(int x, int y, int seed) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(seed) * 1442695041u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= (h >> 16u);
  return float(h) * (1.0 / 4294967296.0);
}

float rdfNoise(float x, float y, int seed) {
  float xi = floor(x);
  float yi = floor(y);
  float xf = x - xi;
  float yf = y - yi;
  float u = xf * xf * (3.0 - 2.0 * xf);
  float v = yf * yf * (3.0 - 2.0 * yf);
  int ixi = int(xi);
  int iyi = int(yi);
  float a = rdfHash(ixi, iyi, seed);
  float b = rdfHash(ixi + 1, iyi, seed);
  float c = rdfHash(ixi, iyi + 1, seed);
  float d = rdfHash(ixi + 1, iyi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

float evalFog(float nx, float ny, float fogT, float mistK) {
  float warp = rdfNoise(nx * 0.45 - fogT * 0.6, ny * 0.8, 77) * 0.6;
  float fx = nx + warp;
  float fy = ny + warp * 0.4;
  float v0 = rdfNoise(fx, fy, 31);
  float fx1 = fx * 2.03;
  float fy1 = fy * 2.03;
  float v1 = rdfNoise(fx1, fy1, 62);
  float v2 = rdfNoise(fx1 * 2.03, fy1 * 2.03, 93);
  float v = (v0 * 0.5 + v1 * 0.25 + v2 * 0.125) * (1.0 / 0.875);
  float st = clamp((v - 0.3) * (1.0 / 0.44), 0.0, 1.0);
  return st * st * (3.0 - 2.0 * st) * mistK;
}

void main() {
  int ix = int(floor(gl_FragCoord.x));
  int iy = u_rows - 1 - int(floor(gl_FragCoord.y));
  float fy = float(iy);
  float fRows = float(u_rows);
  float fCols = float(u_cols);

  float fadeT = clamp(fy / max(u_fadeTo, 1e-5), 0.0, 1.0);
  float fade = fadeT * fadeT * (3.0 - 2.0 * fadeT);
  if (fade <= 0.0) {
    fragColor = vec4(u_palette[0], 1.0);
    return;
  }

  float baseTone = 0.0;
  float mk = 0.3;
  float boost = 0.0;
  bool hit = false;

  for (int i = 8; i >= 0; i--) {
    if (i >= u_layers) continue;
    int at = clamp(ix + u_margin + u_shift[i], 0, u_texWidth - 1);
    vec2 rd = texelFetch(u_ridgeData, ivec2(at, i), 0).rg;
    float topVal = rd.r + (1.0 - u_rev[i]) * fRows * 0.09;
    if (fy >= topVal) {
      float ki = u_layers > 1 ? float(i) / float(u_layers - 1) : 1.0;
      float d = fy - topVal;
      float poolVal = fRows * (0.08 + 0.42 * ki) * rd.g;
      float s1 = poolVal > 0.0 ? clamp(d / poolVal, 0.0, 1.0) : 0.0;
      float tBase = 0.16 + (ki > 0.0 ? 0.76 * pow(ki, 1.6) : 0.0);
      float cFac = 0.88 - 0.45 * ki;
      float tone = tBase * (1.0 - s1 * s1 * (3.0 - 2.0 * s1) * cFac);

      int atP2 = min(at + 2, u_texWidth - 1);
      int atM2 = max(at - 2, 0);
      float tP2 = texelFetch(u_ridgeData, ivec2(atP2, i), 0).r;
      float tM2 = texelFetch(u_ridgeData, ivec2(atM2, i), 0).r;
      float slClamped = clamp((tP2 - tM2) * 0.06, -0.2, 0.2);
      float s2 = poolVal > 0.0 ? clamp((d * 2.0) / poolVal, 0.0, 1.0) : 0.0;
      tone += slClamped * (1.0 - s2 * s2 * (3.0 - 2.0 * s2));

      int hx = ix + int(floor(topVal * 7.0 + 0.5));
      int hy = int(d);
      tone += (rdfHash(hx, hy, i) - 0.5) * (0.07 * ki);

      baseTone = tone * u_rev[i];
      mk = 0.95 - 0.5 * ki;
      boost = 0.16 * u_rev[i];
      hit = true;
      break;
    }
  }

  if (!hit) {
    float skyT = clamp((fy - fRows * 0.15) / max(fRows * 0.45, 1e-5), 0.0, 1.0);
    baseTone = 0.05 * skyT * skyT * (3.0 - 2.0 * skyT);
    mk = 0.3;
    boost = 0.0;
  }

  float fogVal = u_mistK > 0.0
    ? evalFog((float(ix) / fCols) * 4.5 + u_fogT, (fy / fRows) * 2.2, u_fogT, u_mistK)
    : 0.0;

  float tone = baseTone;
  float m = fogVal * mk;

  if (u_clear > 0.01) {
    float dx = float(ix) - u_pointer.x;
    float dyc = (fy - u_pointer.y) * 1.5;
    float q = (dx * dx + dyc * dyc) * u_invR2;
    if (q < 4.0) {
      float c = u_clear * exp(-q);
      m *= (1.0 - c * 0.92);
      tone += c * boost;
    }
  }

  tone = min(tone, 0.93);
  m = min(m + u_liftMist, 1.0);
  tone = (tone * (1.0 - m) + u_mistGlow * m) * fade;

  float tc = clamp(tone, 0.0, 1.0);
  float b = BAYER[((iy & 7) << 3) | (ix & 7)];
  int nMax = max(1, u_nTones - 1);
  int pi = clamp(int(floor(tc * float(nMax) + b)), 0, nMax);

  fragColor = vec4(u_palette[pi], 1.0);
}`;

export interface RidgelineWebGL2State {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  ridgeTex: WebGLTexture;
  maxTexSize: number;
  loc: {
    ridgeData: WebGLUniformLocation | null;
    cols: WebGLUniformLocation | null;
    rows: WebGLUniformLocation | null;
    margin: WebGLUniformLocation | null;
    texWidth: WebGLUniformLocation | null;
    layers: WebGLUniformLocation | null;
    nTones: WebGLUniformLocation | null;
    fadeTo: WebGLUniformLocation | null;
    fogT: WebGLUniformLocation | null;
    mistK: WebGLUniformLocation | null;
    liftMist: WebGLUniformLocation | null;
    mistGlow: WebGLUniformLocation | null;
    pointer: WebGLUniformLocation | null;
    clear: WebGLUniformLocation | null;
    invR2: WebGLUniformLocation | null;
    rev: WebGLUniformLocation | null;
    shift: WebGLUniformLocation | null;
    palette: WebGLUniformLocation | null;
  };
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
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

export function initRidgelineWebGL2(
  canvas: HTMLCanvasElement,
  palRGB: Float32Array,
  nTones: number,
  layers: number
): RidgelineWebGL2State | null {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!gl || gl.isContextLost()) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, RDF_VERT_SRC);
  if (!vs) return null;
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, RDF_FRAG_SRC);
  if (!fs) {
    gl.deleteShader(vs);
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
  const ridgeTex = gl.createTexture();
  if (!vao || !ridgeTex) {
    if (vao) gl.deleteVertexArray(vao);
    if (ridgeTex) gl.deleteTexture(ridgeTex);
    gl.deleteProgram(program);
    return null;
  }

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, ridgeTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const loc = {
    ridgeData: gl.getUniformLocation(program, "u_ridgeData"),
    cols: gl.getUniformLocation(program, "u_cols"),
    rows: gl.getUniformLocation(program, "u_rows"),
    margin: gl.getUniformLocation(program, "u_margin"),
    texWidth: gl.getUniformLocation(program, "u_texWidth"),
    layers: gl.getUniformLocation(program, "u_layers"),
    nTones: gl.getUniformLocation(program, "u_nTones"),
    fadeTo: gl.getUniformLocation(program, "u_fadeTo"),
    fogT: gl.getUniformLocation(program, "u_fogT"),
    mistK: gl.getUniformLocation(program, "u_mistK"),
    liftMist: gl.getUniformLocation(program, "u_liftMist"),
    mistGlow: gl.getUniformLocation(program, "u_mistGlow"),
    pointer: gl.getUniformLocation(program, "u_pointer"),
    clear: gl.getUniformLocation(program, "u_clear"),
    invR2: gl.getUniformLocation(program, "u_invR2"),
    rev: gl.getUniformLocation(program, "u_rev"),
    shift: gl.getUniformLocation(program, "u_shift"),
    palette: gl.getUniformLocation(program, "u_palette"),
  };

  gl.useProgram(program);
  gl.uniform1i(loc.ridgeData, 0);
  gl.uniform1i(loc.layers, layers);
  gl.uniform1i(loc.nTones, nTones);
  gl.uniform3fv(loc.palette, palRGB);

  const maxTexSize =
    (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number | null) ?? 2048;

  return { gl, program, vao, ridgeTex, maxTexSize, loc };
}

export function disposeRidgelineWebGL2(state: RidgelineWebGL2State | null) {
  if (!state) return;
  const { gl, program, vao, ridgeTex } = state;
  if (!gl.isContextLost()) {
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    gl.deleteTexture(ridgeTex);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
  }
}
