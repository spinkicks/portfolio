import * as THREE from "three";
import { seedMix } from "../core/testHooksCore";
import type { MineralPattern, MineralWorkerSpec } from "../awardsMineralWorker";
import type { ArenaSurfaceSource } from "./arenaTypes";

/**
 * WebGL2 GPU mineral PBR synthesizer for the five Recognition cabochon stones.
 *
 * Executes the exact seeded permutation-table 3D value noise and surface shading
 * equations from `awardsMineralWorker.ts` directly on the GPU inside `awardsArenaWorker.ts`
 * (~5 ms total for limestone grain + all 5 stones vs ~2.5-3.5 s on CPU), with zero
 * CPU ArrayBuffer transfers, zero worker relays, zero IndexedDB storage (O16), and
 * zero retained rear `OffscreenCanvas` backing stores.
 */

const PATTERN_INDEX: Record<MineralPattern, number> = {
  jade: 0,
  slate: 1,
  agate: 2,
  basalt: 3,
  travertine: 4,
};

const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const NOISE_GLSL = /* glsl */ `
precision highp float;
precision highp int;

uniform sampler2D uNoiseTex;

int permAt(int i) {
  return int(texelFetch(uNoiseTex, ivec2(i & 255, 0), 0).r * 255.0 + 0.5);
}

float valAt(int i) {
  vec4 t = texelFetch(uNoiseTex, ivec2(i & 255, 0), 0);
  return (t.g * 255.0 * 65536.0 + t.b * 255.0 * 256.0 + t.a * 255.0) / 16777216.0;
}

float hash3(int x, int y, int z) {
  int p1 = permAt(x & 255);
  int p2 = permAt((p1 + (y & 255)) & 255);
  int p3 = permAt((p2 + (z & 255)) & 255);
  return valAt(p3);
}

float noise3(float x, float y, float z) {
  float fx = floor(x);
  float fy = floor(y);
  float fz = floor(z);
  int xi = int(fx);
  int yi = int(fy);
  int zi = int(fz);
  float xf = x - fx;
  float yf = y - fy;
  float zf = z - fz;
  float u = xf * xf * (3.0 - 2.0 * xf);
  float v = yf * yf * (3.0 - 2.0 * yf);
  float w = zf * zf * (3.0 - 2.0 * zf);

  float n000 = hash3(xi, yi, zi);
  float n100 = hash3(xi + 1, yi, zi);
  float n010 = hash3(xi, yi + 1, zi);
  float n110 = hash3(xi + 1, yi + 1, zi);
  float n001 = hash3(xi, yi, zi + 1);
  float n101 = hash3(xi + 1, yi, zi + 1);
  float n011 = hash3(xi, yi + 1, zi + 1);
  float n111 = hash3(xi + 1, yi + 1, zi + 1);

  float nx00 = n000 + (n100 - n000) * u;
  float nx10 = n010 + (n110 - n010) * u;
  float nx01 = n001 + (n101 - n001) * u;
  float nx11 = n011 + (n111 - n011) * u;

  float nxy0 = nx00 + (nx10 - nx00) * v;
  float nxy1 = nx01 + (nx11 - nx01) * v;
  return nxy0 + (nxy1 - nxy0) * w;
}

float fbm3(float x, float y, float z, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  float freq = 1.0;
  for (int i = 0; i < 4; i++) {
    if (i >= octaves) break;
    sum += noise3(x * freq, y * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}
`;

const MINERAL_SAMPLE_GLSL = /* glsl */ `
uniform int uPattern;
uniform vec3 uStoneBase;
uniform vec3 uStoneDeep;
uniform vec3 uStoneVein;
uniform vec3 uStoneHighlight;

const float PI = 3.141592653589793;

struct MineralSample {
  vec3 rgb;
  float h;
  float rough;
};

MineralSample sampleMineralSurface(float nx, float ny, float nz, float bandCoord) {
  float w1 = fbm3(nx * 1.15 + 3.1, ny * 1.15 - 1.7, nz * 1.15 + 2.4, 3);
  float w2 = fbm3(nx * 2.2 - 4.5, ny * 2.2 + 2.1, nz * 2.2 - 0.9, 3);
  float microGrain = noise3(nx * 18.5, ny * 18.5, nz * 18.5);
  float fineMica = noise3(nx * 36.0 + 7.2, ny * 36.0 - 3.3, nz * 36.0 + 5.1);

  float deepMix = 0.0;
  float veinMix = 0.0;
  float hiMix = 0.0;
  float h = 0.5;
  float rough = 0.34;

  if (uPattern == 0) {
    // jade
    float cloud = fbm3(
      nx * 1.35 + (w1 - 0.5) * 1.9,
      ny * 1.35 + (w2 - 0.5) * 1.9,
      nz * 1.35 + (w1 - 0.5) * 1.4,
      4
    );
    float wisp = pow(max(0.0, 1.0 - abs(sin((bandCoord * 3.8 + cloud * 4.4) * PI))), 3.5);
    deepMix = smoothstep(0.54, 0.84, cloud) * 0.62;
    veinMix = smoothstep(0.32, 0.62, w2) * 0.46;
    hiMix = smoothstep(0.18, 0.52, 1.0 - cloud) * 0.45 + wisp * 0.34;
    h = 0.5 + (cloud - 0.5) * 0.28 + wisp * 0.14 + (microGrain - 0.5) * 0.1;
    rough = 0.26 + deepMix * 0.12 - wisp * 0.06 + (microGrain - 0.5) * 0.07;
  } else if (uPattern == 1) {
    // slate
    float strata = 0.5 + 0.5 * sin(bandCoord * 13.5 + (w1 - 0.5) * 4.6 + (w2 - 0.5) * 1.8);
    float frost = smoothstep(0.56, 0.82, w1 * 0.65 + w2 * 0.35);
    float veinLine = pow(max(0.0, 1.0 - abs(sin(bandCoord * 7.2 + w2 * 5.2))), 6.0);
    deepMix = smoothstep(0.58, 0.92, strata) * 0.58;
    veinMix = smoothstep(0.25, 0.7, strata) * 0.42;
    hiMix = frost * 0.52 + veinLine * 0.36;
    h = 0.5 + (strata - 0.5) * 0.34 + veinLine * 0.18 + (microGrain - 0.5) * 0.14;
    rough = 0.3 + deepMix * 0.14 - veinLine * 0.08 + (microGrain - 0.5) * 0.09;
  } else if (uPattern == 2) {
    // agate
    float agateWave = fbm3(
      nx * 1.8 + (w1 - 0.5) * 2.4,
      ny * 1.8 + (w2 - 0.5) * 2.4,
      nz * 1.8 + (w1 - 0.5) * 1.8,
      4
    );
    float band = 0.5 + 0.5 * sin((bandCoord * 6.5 + agateWave * 5.6) * PI);
    float dendrite = smoothstep(0.62, 0.85, w2 * 0.6 + agateWave * 0.4);
    float quartzBand = pow(max(0.0, 1.0 - abs(sin((bandCoord * 4.2 + agateWave * 3.8) * PI))), 4.5);
    deepMix = dendrite * 0.72 + smoothstep(0.65, 0.95, band) * 0.35;
    veinMix = smoothstep(0.3, 0.68, band) * 0.5;
    hiMix = quartzBand * 0.58 + smoothstep(0.66, 0.88, 1.0 - agateWave) * 0.35;
    h = 0.5 + (band - 0.5) * 0.24 + quartzBand * 0.16 + (microGrain - 0.5) * 0.09;
    rough = 0.22 + dendrite * 0.14 - quartzBand * 0.07 + (microGrain - 0.5) * 0.06;
  } else if (uPattern == 3) {
    // basalt
    float grain = fbm3(nx * 3.8 + 1.4, ny * 3.8 - 2.2, nz * 3.8 + 0.9, 4);
    float crystal = noise3(nx * 28.0 - 1.7, ny * 28.0 + 3.1, nz * 28.0 - 2.5);
    float fractureA = abs(sin((bandCoord * 2.9 + w1 * 2.4 + (w2 - 0.5) * 1.15) * PI));
    float fractureB = abs(sin((bandCoord * 5.4 - w2 * 3.1 + (w1 - 0.5) * 0.9) * PI));
    float silverVein =
      pow(max(0.0, 1.0 - fractureA), 14.0) * 0.85 +
      pow(max(0.0, 1.0 - fractureB), 18.0) * 0.55;
    deepMix = smoothstep(0.42, 0.78, grain) * 0.64 + smoothstep(0.62, 0.92, crystal) * 0.18;
    veinMix = smoothstep(0.35, 0.72, w2) * 0.48;
    hiMix = clamp(silverVein, 0.0, 1.0) * 0.78 + smoothstep(0.68, 0.9, 1.0 - grain) * 0.24;
    h = 0.5 + (grain - 0.5) * 0.22 + silverVein * 0.16 + (crystal - 0.5) * 0.12 + (microGrain - 0.5) * 0.14;
    rough = 0.32 + deepMix * 0.14 - silverVein * 0.12 + (crystal - 0.5) * 0.08;
  } else {
    // travertine
    float sed = 0.5 + 0.5 * sin(bandCoord * 16.0 + (w1 - 0.5) * 3.6 + (w2 - 0.5) * 1.4);
    float quartz = pow(max(0.0, 1.0 - abs(sin(bandCoord * 5.8 + w1 * 4.4))), 4.0);
    float pore = smoothstep(0.76, 0.92, microGrain * 0.55 + w2 * 0.45);
    deepMix = smoothstep(0.6, 0.92, sed) * 0.44 + pore * 0.26;
    veinMix = smoothstep(0.28, 0.72, sed) * 0.42;
    hiMix = quartz * 0.48 + smoothstep(0.58, 0.84, 1.0 - w1) * 0.34;
    h = 0.5 + (sed - 0.5) * 0.3 - pore * 0.26 + (microGrain - 0.5) * 0.15;
    rough = 0.33 + pore * 0.24 - quartz * 0.09 + (microGrain - 0.5) * 0.09;
  }

  vec3 col = uStoneBase;
  col = mix(col, uStoneVein, clamp(veinMix, 0.0, 1.0));
  col = mix(col, uStoneDeep, clamp(deepMix, 0.0, 1.0));
  col = mix(col, uStoneHighlight, clamp(hiMix, 0.0, 0.85));

  if (fineMica > 0.87) {
    float glint = (fineMica - 0.87) * 2.4;
    col = min(vec3(255.0), col + vec3(glint * 24.0, glint * 25.0, glint * 24.0));
    rough = max(0.16, rough - glint * 0.09);
  }

  MineralSample s;
  s.rgb = clamp(col, 0.0, 255.0);
  s.h = clamp(h, 0.0, 1.0);
  s.rough = clamp(rough, 0.16, 0.68);
  return s;
}
`;

const LIMESTONE_GRAIN_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uSize;
layout(location = 0) out vec4 outGrain;

void main() {
  float x = floor(gl_FragCoord.x);
  float y = floor(gl_FragCoord.y);
  float nx = (x / uSize) * 24.0;
  float ny = (y / uSize) * 24.0;
  float g1 = fbm3(nx * 0.45, ny * 0.45, 0.7, 3);
  float g2 = noise3(nx * 2.1, ny * 2.1, 1.9);
  float v = floor(clamp(128.0 + (g1 - 0.5) * 46.0 + (g2 - 0.5) * 28.0, 60.0, 196.0) + 0.5) / 255.0;
  outGrain = vec4(v, v, v, 1.0);
}
`;

const STONE_SURFACE_FRAG = /* glsl */ `
${NOISE_GLSL}
${MINERAL_SAMPLE_GLSL}
uniform float uWidth;
uniform float uHeight;

layout(location = 0) out vec4 outAlbedo;
layout(location = 1) out vec4 outRough;
layout(location = 2) out vec4 outHeight;

void main() {
  float x = floor(gl_FragCoord.x);
  float y = floor(gl_FragCoord.y);
  float theta = (x / uWidth) * 6.283185307179586;
  float ringR = 1.65;
  float nx = cos(theta) * ringR;
  float ny = sin(theta) * ringR;
  float v = y / (uHeight - 1.0);
  float nz = (v - 0.5) * 2.15;
  float bandCoord = v * 0.72 + sin(theta * 2.0 + 0.6) * 0.14;

  MineralSample s = sampleMineralSurface(nx, ny, nz, bandCoord);
  outAlbedo = vec4(floor(s.rgb + 0.5) / 255.0, 1.0);
  float r = floor(s.rough * 255.0 + 0.5) / 255.0;
  outRough = vec4(r, r, r, 1.0);

  // Pack 16-bit height into RG8 so Pass 2 derives smooth tangent-space normals with zero float RT extension
  float h16 = floor(clamp(s.h, 0.0, 1.0) * 65535.0 + 0.5);
  float hi = floor(h16 / 256.0);
  float lo = h16 - hi * 256.0;
  outHeight = vec4(hi / 255.0, lo / 255.0, 0.0, 1.0);
}
`;

const SRGB_TO_LINEAR_GLSL = /* glsl */ `
vec3 srgbToLinear(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 lo = cl / 12.92;
  vec3 hi = pow((cl + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), cl));
}
`;

const STONE_FINALIZE_FRAG = /* glsl */ `
precision highp float;
precision highp int;

${SRGB_TO_LINEAR_GLSL}

uniform sampler2D uAlbedoSrc;
uniform sampler2D uRoughSrc;
uniform sampler2D uHeightSrc;
uniform int uWidth;
uniform int uHeight;

layout(location = 0) out vec4 outAlbedo;
layout(location = 1) out vec4 outNormal;
layout(location = 2) out vec4 outRough;

float readHeight(int x, int y) {
  vec2 h = texelFetch(uHeightSrc, ivec2(x, y), 0).rg;
  return (floor(h.r * 255.0 + 0.5) * 256.0 + floor(h.g * 255.0 + 0.5)) / 65535.0;
}

void main() {
  int x = int(gl_FragCoord.x);
  int y = int(gl_FragCoord.y);

  // Attachment 0 is SRGB8_ALPHA8 (hardware encodes linear -> sRGB on write),
  // so convert exact sRGB mineral bytes to linear to preserve bit-accurate sRGB storage.
  vec3 albSrgb = texelFetch(uAlbedoSrc, ivec2(x, y), 0).rgb;
  outAlbedo = vec4(srgbToLinear(albSrgb), 1.0);
  outRough = texelFetch(uRoughSrc, ivec2(x, y), 0);

  int xL = x == 0 ? uWidth - 1 : x - 1;
  int xR = x == uWidth - 1 ? 0 : x + 1;
  int yUp = y > 0 ? y - 1 : 0;
  int yDn = y < uHeight - 1 ? y + 1 : uHeight - 1;

  float hL = readHeight(xL, y);
  float hR = readHeight(xR, y);
  float hU = readHeight(x, yUp);
  float hD = readHeight(x, yDn);

  float dx = (hR - hL) * 2.6;
  float dy = (hD - hU) * 2.6;
  float invLen = inversesqrt(dx * dx + dy * dy + 1.0);
  outNormal = vec4(
    -dx * invLen * 0.5 + 0.5,
    -dy * invLen * 0.5 + 0.5,
    invLen * 0.5 + 0.5,
    1.0
  );
}
`;

const REAR_BASE_FRAG = /* glsl */ `
${NOISE_GLSL}
${MINERAL_SAMPLE_GLSL}
uniform float uRearSize;

layout(location = 0) out vec4 outRearBase;
layout(location = 1) out vec4 outRearBumpBase;

void main() {
  float x = floor(gl_FragCoord.x);
  // Flip Y so row 0 sits at the top of the OpenGL texture (matches CanvasTexture flipY=true)
  float y = (uRearSize - 1.0) - floor(gl_FragCoord.y);
  float xf = x / uRearSize;
  float yf = y / uRearSize;
  float nx = (xf - 0.5) * 3.1;
  float ny = (yf - 0.5) * 3.1;
  float radial = length(vec2(nx, ny));
  float bandCoord = yf * 0.8 + xf * 0.32 + radial * 0.14;

  MineralSample s = sampleMineralSurface(nx, ny, 0.42, bandCoord);
  float lift = 1.07 - smoothstep(0.55, 1.55, radial) * 0.14;
  vec3 lifted = clamp(s.rgb * lift, 0.0, 255.0);
  outRearBase = vec4(floor(lifted + 0.5) / 255.0, 1.0);

  float bh = floor(clamp(128.0 + (s.h - 0.5) * 44.0, 96.0, 162.0) + 0.5) / 255.0;
  outRearBumpBase = vec4(bh, bh, bh, 1.0);
}
`;

const REAR_COMPOSITE_ALBEDO_FRAG = /* glsl */ `
precision highp float;
${SRGB_TO_LINEAR_GLSL}
in vec2 vUv;
uniform sampler2D uRearBase;
uniform sampler2D uOverlay;
uniform int uHasOverlay;

layout(location = 0) out vec4 outColor;

// Exact Canvas2D two-circle radial gradient parameter t solving |p - lerp(c0,c1,t)| = lerp(r0,r1,t)
float canvasRadialT(vec2 p, vec2 c0, float r0, vec2 c1, float r1) {
  vec2 d = p - c0;
  vec2 dc = c1 - c0;
  float dr = r1 - r0;
  float a = dot(dc, dc) - dr * dr;
  float b = -2.0 * (dot(d, dc) + r0 * dr);
  float c = dot(d, d) - r0 * r0;
  float disc = max(0.0, b * b - 4.0 * a * c);
  float root = sqrt(disc);
  float t = (-b + root) / (2.0 * a);
  return clamp(t, 0.0, 1.0);
}

void main() {
  vec3 base = texture(uRearBase, vUv).rgb;

  // Match awardsArenaWorker.ts compositeStoneRearFace satin radial pillow sheen in top-down UV space
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  float t = canvasRadialT(p, vec2(0.425, 0.39), 24.0 / 1024.0, vec2(0.5, 0.5), 0.53);
  vec4 grad;
  if (t <= 0.62) {
    float k = t / 0.62;
    grad = mix(vec4(1.0, 1.0, 1.0, 0.22), vec4(1.0, 1.0, 1.0, 0.02), k);
  } else {
    float k = (t - 0.62) / 0.38;
    grad = mix(vec4(1.0, 1.0, 1.0, 0.02), vec4(14.0 / 255.0, 24.0 / 255.0, 19.0 / 255.0, 0.28), k);
  }
  vec3 col = mix(base, grad.rgb, grad.a);

  if (uHasOverlay == 1) {
    vec4 ov = texture(uOverlay, vUv);
    col = mix(col, ov.rgb, ov.a);
  }
  // Target is SRGB8_ALPHA8 (hardware encodes linear -> sRGB on write).
  outColor = vec4(srgbToLinear(col), 1.0);
}
`;

const REAR_COMPOSITE_BUMP_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D uRearBumpBase;
uniform sampler2D uOverlay;
uniform int uHasOverlay;

layout(location = 0) out vec4 outColor;

void main() {
  vec3 col = texture(uRearBumpBase, vUv).rgb;
  if (uHasOverlay == 1) {
    vec4 ov = texture(uOverlay, vUv);
    col = mix(col, ov.rgb, ov.a);
  }
  outColor = vec4(col, 1.0);
}
`;

function createSeedNoiseTexture(seed: number): THREE.DataTexture {
  const perm = new Uint8Array(256);
  const vals = new Float32Array(256);
  let s = seedMix(seed) | 1;
  const nextRand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    vals[i] = nextRand();
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  const rgba = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const q = Math.min(16777215, Math.floor(vals[i] * 16777216));
    const p = i * 4;
    rgba[p] = perm[i];
    rgba[p + 1] = (q >>> 16) & 255;
    rgba[p + 2] = (q >>> 8) & 255;
    rgba[p + 3] = q & 255;
  }
  const tex = new THREE.DataTexture(rgba, 256, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface GpuStoneTextures {
  pbrRT: THREE.WebGLRenderTarget;
  albedo: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
  rearBaseRT: THREE.WebGLRenderTarget;
}

export interface GpuMineralSynthesizer {
  synthesizeLimestoneGrain(size: number, maxAnisotropy: number): THREE.WebGLRenderTarget;
  synthesizeStone(
    spec: MineralWorkerSpec,
    stoneWidth: number,
    stoneHeight: number,
    rearSize: number,
    maxAnisotropy: number
  ): GpuStoneTextures;
  compositeRearFace(
    rearBaseRT: THREE.WebGLRenderTarget,
    albedoOverlay: ArenaSurfaceSource | null,
    bumpOverlay: ArenaSurfaceSource | null,
    maxAnisotropy: number
  ): { rearRT: THREE.WebGLRenderTarget; rearBumpRT: THREE.WebGLRenderTarget };
  disposeScratch(): void;
  disposeAll(): void;
}

export function createGpuMineralSynthesizer(
  renderer: THREE.WebGLRenderer
): GpuMineralSynthesizer | null {
  if (!renderer.capabilities.isWebGL2) return null;

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadScene = new THREE.Scene();
  const quadMesh = new THREE.Mesh(quadGeo);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  dummyTex.needsUpdate = true;

  const grainMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: LIMESTONE_GRAIN_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uNoiseTex: { value: dummyTex },
      uSize: { value: 512 },
    },
  });

  const surfaceMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: STONE_SURFACE_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uNoiseTex: { value: dummyTex },
      uPattern: { value: 0 },
      uStoneBase: { value: new THREE.Vector3() },
      uStoneDeep: { value: new THREE.Vector3() },
      uStoneVein: { value: new THREE.Vector3() },
      uStoneHighlight: { value: new THREE.Vector3() },
      uWidth: { value: 1024 },
      uHeight: { value: 384 },
    },
  });

  const finalizeMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: STONE_FINALIZE_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uAlbedoSrc: { value: dummyTex },
      uRoughSrc: { value: dummyTex },
      uHeightSrc: { value: dummyTex },
      uWidth: { value: 1024 },
      uHeight: { value: 384 },
    },
  });

  const rearBaseMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: REAR_BASE_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uNoiseTex: { value: dummyTex },
      uPattern: { value: 0 },
      uStoneBase: { value: new THREE.Vector3() },
      uStoneDeep: { value: new THREE.Vector3() },
      uStoneVein: { value: new THREE.Vector3() },
      uStoneHighlight: { value: new THREE.Vector3() },
      uRearSize: { value: 512 },
    },
  });

  const rearCompAlbedoMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: REAR_COMPOSITE_ALBEDO_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uRearBase: { value: dummyTex },
      uOverlay: { value: dummyTex },
      uHasOverlay: { value: 0 },
    },
  });

  const rearCompBumpMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: REAR_COMPOSITE_BUMP_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uRearBumpBase: { value: dummyTex },
      uOverlay: { value: dummyTex },
      uHasOverlay: { value: 0 },
    },
  });

  let scratchBakeRT: THREE.WebGLRenderTarget | null = null;

  const ensureScratchBakeRT = (w: number, h: number) => {
    if (scratchBakeRT && scratchBakeRT.width === w && scratchBakeRT.height === h) {
      return scratchBakeRT;
    }
    scratchBakeRT?.dispose();
    scratchBakeRT = new THREE.WebGLRenderTarget(w, h, {
      count: 3,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    return scratchBakeRT;
  };

  const renderPass = (mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) => {
    const prevTarget = renderer.getRenderTarget();
    const prevToneMapping = renderer.toneMapping;
    const prevAutoClear = renderer.autoClear;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.autoClear = false;
    quadMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, orthoCam);
    renderer.setRenderTarget(prevTarget);
    renderer.toneMapping = prevToneMapping;
    renderer.autoClear = prevAutoClear;
  };

  const setSpecUniforms = (mat: THREE.ShaderMaterial, spec: MineralWorkerSpec) => {
    mat.uniforms.uPattern.value = PATTERN_INDEX[spec.pattern];
    (mat.uniforms.uStoneBase.value as THREE.Vector3).set(
      spec.stoneBase[0],
      spec.stoneBase[1],
      spec.stoneBase[2]
    );
    (mat.uniforms.uStoneDeep.value as THREE.Vector3).set(
      spec.stoneDeep[0],
      spec.stoneDeep[1],
      spec.stoneDeep[2]
    );
    (mat.uniforms.uStoneVein.value as THREE.Vector3).set(
      spec.stoneVein[0],
      spec.stoneVein[1],
      spec.stoneVein[2]
    );
    (mat.uniforms.uStoneHighlight.value as THREE.Vector3).set(
      spec.stoneHighlight[0],
      spec.stoneHighlight[1],
      spec.stoneHighlight[2]
    );
  };

  return {
    synthesizeLimestoneGrain(size, maxAnisotropy) {
      const noiseTex = createSeedNoiseTexture(9041);
      const grainRT = new THREE.WebGLRenderTarget(size, size, {
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        anisotropy: maxAnisotropy,
      });
      grainMat.uniforms.uNoiseTex.value = noiseTex;
      grainMat.uniforms.uSize.value = size;
      renderPass(grainMat, grainRT);
      grainMat.uniforms.uNoiseTex.value = dummyTex;
      noiseTex.dispose();
      return grainRT;
    },

    synthesizeStone(spec, stoneWidth, stoneHeight, rearSize, maxAnisotropy) {
      const bakeRT = ensureScratchBakeRT(stoneWidth, stoneHeight);
      const stoneNoiseTex = createSeedNoiseTexture(spec.seed);
      surfaceMat.uniforms.uNoiseTex.value = stoneNoiseTex;
      surfaceMat.uniforms.uWidth.value = stoneWidth;
      surfaceMat.uniforms.uHeight.value = stoneHeight;
      setSpecUniforms(surfaceMat, spec);
      renderPass(surfaceMat, bakeRT);
      surfaceMat.uniforms.uNoiseTex.value = dummyTex;
      stoneNoiseTex.dispose();

      const pbrRT = new THREE.WebGLRenderTarget(stoneWidth, stoneHeight, {
        count: 3,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        anisotropy: maxAnisotropy,
      });
      const [albedo, normal, roughness] = pbrRT.textures;
      albedo.colorSpace = THREE.SRGBColorSpace;
      normal.colorSpace = THREE.NoColorSpace;
      roughness.colorSpace = THREE.NoColorSpace;

      finalizeMat.uniforms.uAlbedoSrc.value = bakeRT.textures[0];
      finalizeMat.uniforms.uRoughSrc.value = bakeRT.textures[1];
      finalizeMat.uniforms.uHeightSrc.value = bakeRT.textures[2];
      finalizeMat.uniforms.uWidth.value = stoneWidth;
      finalizeMat.uniforms.uHeight.value = stoneHeight;
      renderPass(finalizeMat, pbrRT);
      finalizeMat.uniforms.uAlbedoSrc.value = dummyTex;
      finalizeMat.uniforms.uRoughSrc.value = dummyTex;
      finalizeMat.uniforms.uHeightSrc.value = dummyTex;

      const rearNoiseTex = createSeedNoiseTexture(spec.seed + 331);
      const rearBaseRT = new THREE.WebGLRenderTarget(rearSize, rearSize, {
        count: 2,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
      });
      rearBaseMat.uniforms.uNoiseTex.value = rearNoiseTex;
      rearBaseMat.uniforms.uRearSize.value = rearSize;
      setSpecUniforms(rearBaseMat, spec);
      renderPass(rearBaseMat, rearBaseRT);
      rearBaseMat.uniforms.uNoiseTex.value = dummyTex;
      rearNoiseTex.dispose();

      return { pbrRT, albedo, normal, roughness, rearBaseRT };
    },

    compositeRearFace(rearBaseRT, albedoOverlay, bumpOverlay, maxAnisotropy) {
      const rearRT = new THREE.WebGLRenderTarget(1024, 1024, {
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        anisotropy: maxAnisotropy,
      });
      rearRT.texture.colorSpace = THREE.SRGBColorSpace;

      let ovAlbedoTex: THREE.Texture | null = null;
      if (albedoOverlay) {
        ovAlbedoTex = new THREE.Texture(albedoOverlay);
        ovAlbedoTex.colorSpace = THREE.NoColorSpace;
        ovAlbedoTex.minFilter = THREE.LinearFilter;
        ovAlbedoTex.magFilter = THREE.LinearFilter;
        ovAlbedoTex.generateMipmaps = false;
        ovAlbedoTex.needsUpdate = true;
      }
      rearCompAlbedoMat.uniforms.uRearBase.value = rearBaseRT.textures[0];
      rearCompAlbedoMat.uniforms.uOverlay.value = ovAlbedoTex ?? dummyTex;
      rearCompAlbedoMat.uniforms.uHasOverlay.value = ovAlbedoTex ? 1 : 0;
      renderPass(rearCompAlbedoMat, rearRT);
      rearCompAlbedoMat.uniforms.uRearBase.value = dummyTex;
      rearCompAlbedoMat.uniforms.uOverlay.value = dummyTex;
      ovAlbedoTex?.dispose();

      const rearBumpRT = new THREE.WebGLRenderTarget(512, 512, {
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        anisotropy: maxAnisotropy,
      });
      rearBumpRT.texture.colorSpace = THREE.NoColorSpace;

      let ovBumpTex: THREE.Texture | null = null;
      if (bumpOverlay) {
        ovBumpTex = new THREE.Texture(bumpOverlay);
        ovBumpTex.colorSpace = THREE.NoColorSpace;
        ovBumpTex.minFilter = THREE.LinearFilter;
        ovBumpTex.magFilter = THREE.LinearFilter;
        ovBumpTex.generateMipmaps = false;
        ovBumpTex.needsUpdate = true;
      }
      rearCompBumpMat.uniforms.uRearBumpBase.value = rearBaseRT.textures[1];
      rearCompBumpMat.uniforms.uOverlay.value = ovBumpTex ?? dummyTex;
      rearCompBumpMat.uniforms.uHasOverlay.value = ovBumpTex ? 1 : 0;
      renderPass(rearCompBumpMat, rearBumpRT);
      rearCompBumpMat.uniforms.uRearBumpBase.value = dummyTex;
      rearCompBumpMat.uniforms.uOverlay.value = dummyTex;
      ovBumpTex?.dispose();

      return { rearRT, rearBumpRT };
    },

    disposeScratch() {
      scratchBakeRT?.dispose();
      scratchBakeRT = null;
    },

    disposeAll() {
      scratchBakeRT?.dispose();
      scratchBakeRT = null;
      grainMat.dispose();
      surfaceMat.dispose();
      finalizeMat.dispose();
      rearBaseMat.dispose();
      rearCompAlbedoMat.dispose();
      rearCompBumpMat.dispose();
      quadGeo.dispose();
      dummyTex.dispose();
    },
  };
}
