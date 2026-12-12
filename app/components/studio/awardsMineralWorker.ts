/// <reference lib="webworker" />

import { createWorkerPerf, type WorkerPerf } from "./core/perfWorker";
import type { TestHooks } from "./core/testHooksCore";
import { holdForHooks, workerSeedMix } from "./core/testHooksWorker";

export type RGB = [number, number, number];
export type MineralPattern =
  | "jade"
  | "slate"
  | "agate"
  | "travertine"
  | "basalt";

export interface MineralWorkerSpec {
  index: number;
  pattern: MineralPattern;
  seed: number;
  stoneBase: RGB;
  stoneDeep: RGB;
  stoneVein: RGB;
  stoneHighlight: RGB;
}

export interface LimestoneGrainPayload {
  width: number;
  height: number;
  data: ArrayBuffer;
}

export interface StoneMineralPayload {
  index: number;
  stoneWidth: number;
  stoneHeight: number;
  albedo: ArrayBuffer;
  normal: ArrayBuffer;
  roughness: ArrayBuffer;
  rearSize: number;
  rearBase: ArrayBuffer;
  rearBumpBase: ArrayBuffer;
}

export type AwardsMineralWorkerIn = {
  type: "synthesize";
  specs: MineralWorkerSpec[];
  stoneWidth?: number;
  stoneHeight?: number;
  rearSize?: number;
  grainSize?: number;
  /** Another worker makes the limestone grain: this one only synthesizes its stones. */
  skipGrain?: boolean;
  /** Present (true) only under `?perf`. */
  perf?: boolean;
  /** Present only when a P0-05 test parameter is set. */
  hooks?: TestHooks;
};

export type AwardsMineralWorkerOut =
  | ({ type: "limestoneGrain" } & LimestoneGrainPayload)
  | ({ type: "stone" } & StoneMineralPayload)
  | { type: "done" };

interface MineralSampleOut {
  r: number;
  g: number;
  b: number;
  h: number;
  rough: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic seeded permutation table + fast 3D value noise for seamless
 * periodic mineral stone veining (zero UV seam around 360deg cabochon rim).
 */
// `?seed` mixing (P0-05). Not `seedMix` from `testHooksCore.ts`, which this
// module must not import (see `workerSeedMix`); a realm that loads this module
// next to the core (the arena engine, worker or main thread) passes the core's
// `seedMix` through `setMineralSeedMix`.
let mixSeed = workerSeedMix;
export function setMineralSeedMix(mix: (base: number) => number): void {
  mixSeed = mix;
}

function createSeededNoise(seed: number) {
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  let s = mixSeed(seed) | 1;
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
  for (let i = 0; i < 256; i++) {
    perm[i + 256] = perm[i];
  }

  const hash3 = (x: number, y: number, z: number): number => {
    const xi = x & 255;
    const yi = y & 255;
    const zi = z & 255;
    return vals[perm[perm[perm[xi] + yi] + zi]];
  };

  const noise3 = (x: number, y: number, z: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const xf = x - xi;
    const yf = y - yi;
    const zf = z - zi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const w = zf * zf * (3 - 2 * zf);

    const n000 = hash3(xi, yi, zi);
    const n100 = hash3(xi + 1, yi, zi);
    const n010 = hash3(xi, yi + 1, zi);
    const n110 = hash3(xi + 1, yi + 1, zi);
    const n001 = hash3(xi, yi, zi + 1);
    const n101 = hash3(xi + 1, yi, zi + 1);
    const n011 = hash3(xi, yi + 1, zi + 1);
    const n111 = hash3(xi + 1, yi + 1, zi + 1);

    const nx00 = n000 + (n100 - n000) * u;
    const nx10 = n010 + (n110 - n010) * u;
    const nx01 = n001 + (n101 - n001) * u;
    const nx11 = n011 + (n111 - n011) * u;

    const nxy0 = nx00 + (nx10 - nx00) * v;
    const nxy1 = nx01 + (nx11 - nx01) * v;
    return nxy0 + (nxy1 - nxy0) * w;
  };

  const fbm3 = (x: number, y: number, z: number, octaves = 4): number => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let freq = 1;
    for (let i = 0; i < octaves; i++) {
      sum += noise3(x * freq, y * freq, z * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  };

  return { noise3, fbm3 };
}

/**
 * Evaluates a mineral stone's organic color, micro-height, and surface roughness
 * into a reusable output struct (zero per-pixel heap allocations).
 */
function sampleMineralSurfaceInto(
  spec: MineralWorkerSpec,
  noise: ReturnType<typeof createSeededNoise>,
  nx: number,
  ny: number,
  nz: number,
  bandCoord: number,
  out: MineralSampleOut
): void {
  const { fbm3, noise3 } = noise;
  const w1 = fbm3(nx * 1.15 + 3.1, ny * 1.15 - 1.7, nz * 1.15 + 2.4, 3);
  const w2 = fbm3(nx * 2.2 - 4.5, ny * 2.2 + 2.1, nz * 2.2 - 0.9, 3);
  const microGrain = noise3(nx * 18.5, ny * 18.5, nz * 18.5);
  const fineMica = noise3(nx * 36.0 + 7.2, ny * 36.0 - 3.3, nz * 36.0 + 5.1);

  let deepMix = 0;
  let veinMix = 0;
  let hiMix = 0;
  let h = 0.5;
  let rough = 0.34;

  if (spec.pattern === "jade") {
    // Silky translucent misty alpine jade clouds + gossamer pale celadon wisps
    const cloud = fbm3(
      nx * 1.35 + (w1 - 0.5) * 1.9,
      ny * 1.35 + (w2 - 0.5) * 1.9,
      nz * 1.35 + (w1 - 0.5) * 1.4,
      4
    );
    const wisp = Math.pow(
      1 - Math.abs(Math.sin((bandCoord * 3.8 + cloud * 4.4) * Math.PI)),
      3.5
    );
    deepMix = smoothstep(0.54, 0.84, cloud) * 0.62;
    veinMix = smoothstep(0.32, 0.62, w2) * 0.46;
    hiMix = smoothstep(0.18, 0.52, 1 - cloud) * 0.45 + wisp * 0.34;
    h = 0.5 + (cloud - 0.5) * 0.28 + wisp * 0.14 + (microGrain - 0.5) * 0.1;
    rough = 0.26 + deepMix * 0.12 - wisp * 0.06 + (microGrain - 0.5) * 0.07;
  } else if (spec.pattern === "slate") {
    // River-smoothed glacial slate strata + frosted sea-glass mineral shimmer
    const strata =
      0.5 +
      0.5 * Math.sin(bandCoord * 13.5 + (w1 - 0.5) * 4.6 + (w2 - 0.5) * 1.8);
    const frost = smoothstep(0.56, 0.82, w1 * 0.65 + w2 * 0.35);
    const veinLine = Math.pow(
      1 - Math.abs(Math.sin(bandCoord * 7.2 + w2 * 5.2)),
      6.0
    );
    deepMix = smoothstep(0.58, 0.92, strata) * 0.58;
    veinMix = smoothstep(0.25, 0.7, strata) * 0.42;
    hiMix = frost * 0.52 + veinLine * 0.36;
    h =
      0.5 + (strata - 0.5) * 0.34 + veinLine * 0.18 + (microGrain - 0.5) * 0.14;
    rough = 0.3 + deepMix * 0.14 - veinLine * 0.08 + (microGrain - 0.5) * 0.09;
  } else if (spec.pattern === "agate") {
    // Rich alpine moss-agate concentric banding + translucent pine chalcedony veins
    const agateWave = fbm3(
      nx * 1.8 + (w1 - 0.5) * 2.4,
      ny * 1.8 + (w2 - 0.5) * 2.4,
      nz * 1.8 + (w1 - 0.5) * 1.8,
      4
    );
    const band =
      0.5 + 0.5 * Math.sin((bandCoord * 6.5 + agateWave * 5.6) * Math.PI);
    const dendrite = smoothstep(0.62, 0.85, w2 * 0.6 + agateWave * 0.4);
    const quartzBand = Math.pow(
      1 - Math.abs(Math.sin((bandCoord * 4.2 + agateWave * 3.8) * Math.PI)),
      4.5
    );
    deepMix = dendrite * 0.72 + smoothstep(0.65, 0.95, band) * 0.35;
    veinMix = smoothstep(0.3, 0.68, band) * 0.5;
    hiMix = quartzBand * 0.58 + smoothstep(0.66, 0.88, 1 - agateWave) * 0.35;
    h =
      0.5 +
      (band - 0.5) * 0.24 +
      quartzBand * 0.16 +
      (microGrain - 0.5) * 0.09;
    rough =
      0.22 + dendrite * 0.14 - quartzBand * 0.07 + (microGrain - 0.5) * 0.06;
  } else if (spec.pattern === "basalt") {
    // Crystalline fine-grain volcanic alpine basalt + silver-mist quartz fracture veins
    const grain = fbm3(nx * 3.8 + 1.4, ny * 3.8 - 2.2, nz * 3.8 + 0.9, 4);
    const crystal = noise3(nx * 28.0 - 1.7, ny * 28.0 + 3.1, nz * 28.0 - 2.5);
    const fractureA = Math.abs(
      Math.sin((bandCoord * 2.9 + w1 * 2.4 + (w2 - 0.5) * 1.15) * Math.PI)
    );
    const fractureB = Math.abs(
      Math.sin((bandCoord * 5.4 - w2 * 3.1 + (w1 - 0.5) * 0.9) * Math.PI)
    );
    const silverVein =
      Math.pow(1 - fractureA, 14.0) * 0.85 +
      Math.pow(1 - fractureB, 18.0) * 0.55;
    deepMix =
      smoothstep(0.42, 0.78, grain) * 0.64 +
      smoothstep(0.62, 0.92, crystal) * 0.18;
    veinMix = smoothstep(0.35, 0.72, w2) * 0.48;
    hiMix =
      clamp(silverVein, 0, 1) * 0.78 +
      smoothstep(0.68, 0.9, 1 - grain) * 0.24;
    h =
      0.5 +
      (grain - 0.5) * 0.22 +
      silverVein * 0.16 +
      (crystal - 0.5) * 0.12 +
      (microGrain - 0.5) * 0.14;
    rough =
      0.32 +
      deepMix * 0.14 -
      silverVein * 0.12 +
      (crystal - 0.5) * 0.08;
  } else {
    // Silky river travertine limestone strata + frosted eucalyptus quartz veins
    const sed =
      0.5 +
      0.5 * Math.sin(bandCoord * 16.0 + (w1 - 0.5) * 3.6 + (w2 - 0.5) * 1.4);
    const quartz = Math.pow(
      1 - Math.abs(Math.sin(bandCoord * 5.8 + w1 * 4.4)),
      4.0
    );
    const pore = smoothstep(0.76, 0.92, microGrain * 0.55 + w2 * 0.45);
    deepMix = smoothstep(0.6, 0.92, sed) * 0.44 + pore * 0.26;
    veinMix = smoothstep(0.28, 0.72, sed) * 0.42;
    hiMix = quartz * 0.48 + smoothstep(0.58, 0.84, 1 - w1) * 0.34;
    h = 0.5 + (sed - 0.5) * 0.3 - pore * 0.26 + (microGrain - 0.5) * 0.15;
    rough = 0.33 + pore * 0.24 - quartz * 0.09 + (microGrain - 0.5) * 0.09;
  }

  let r = spec.stoneBase[0];
  let g = spec.stoneBase[1];
  let b = spec.stoneBase[2];

  const vMix = clamp(veinMix, 0, 1);
  r = lerp(r, spec.stoneVein[0], vMix);
  g = lerp(g, spec.stoneVein[1], vMix);
  b = lerp(b, spec.stoneVein[2], vMix);

  const dMix = clamp(deepMix, 0, 1);
  r = lerp(r, spec.stoneDeep[0], dMix);
  g = lerp(g, spec.stoneDeep[1], dMix);
  b = lerp(b, spec.stoneDeep[2], dMix);

  const hMix = clamp(hiMix, 0, 0.85);
  r = lerp(r, spec.stoneHighlight[0], hMix);
  g = lerp(g, spec.stoneHighlight[1], hMix);
  b = lerp(b, spec.stoneHighlight[2], hMix);

  // Subtle crystalline mica micro-sparkle (natural mineral authenticity)
  if (fineMica > 0.87) {
    const glint = (fineMica - 0.87) * 2.4;
    r = Math.min(255, r + glint * 24);
    g = Math.min(255, g + glint * 25);
    b = Math.min(255, b + glint * 24);
    rough = Math.max(0.16, rough - glint * 0.09);
  }

  out.r = clamp(r, 0, 255);
  out.g = clamp(g, 0, 255);
  out.b = clamp(b, 0, 255);
  out.h = clamp(h, 0, 1);
  out.rough = clamp(rough, 0.16, 0.68);
}

/**
 * Shared 512x512 silky honed-limestone micro-grain bump map for the matte
 * botanical front inlays (pure typed-array synthesis, zero DOM dependencies).
 */
export function synthesizeLimestoneGrain(size = 512): LimestoneGrainPayload {
  const data = new Uint8Array(size * size * 4);
  const noise = createSeededNoise(9041);

  for (let y = 0; y < size; y++) {
    const ny = (y / size) * 24;
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 24;
      const g1 = noise.fbm3(nx * 0.45, ny * 0.45, 0.7, 3);
      const g2 = noise.noise3(nx * 2.1, ny * 2.1, 1.9);
      const v = Math.round(
        clamp(128 + (g1 - 0.5) * 46 + (g2 - 0.5) * 28, 60, 196)
      );
      const p = (rowOff + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }

  return {
    width: size,
    height: size,
    data: data.buffer,
  };
}

/**
 * Generates seamless 360deg periodic PBR maps (1024x384 Albedo + Tangent-Space
 * NormalMap + RoughnessMap) plus 512x512 marbled mineral rear base & carved
 * stone base heightfield for a single river-tumbled mineral cabochon.
 */
export function synthesizeStoneMineralAssets(
  spec: MineralWorkerSpec,
  stoneWidth = 1024,
  stoneHeight = 384,
  rearSize = 512
): StoneMineralPayload {
  const stoneNoise = createSeededNoise(spec.seed);
  const pixelCount = stoneWidth * stoneHeight;
  const albedoData = new Uint8Array(pixelCount * 4);
  const roughData = new Uint8Array(pixelCount * 4);
  const heightBuf = new Float32Array(pixelCount);

  const ringR = 1.65;
  const cosTable = new Float32Array(stoneWidth);
  const sinTable = new Float32Array(stoneWidth);
  const bandWaveTable = new Float32Array(stoneWidth);
  for (let x = 0; x < stoneWidth; x++) {
    const theta = (x / stoneWidth) * Math.PI * 2;
    // 3D circular embedding guarantees exact mathematical periodicity at u=0 and u=1
    cosTable[x] = Math.cos(theta) * ringR;
    sinTable[x] = Math.sin(theta) * ringR;
    bandWaveTable[x] = Math.sin(theta * 2 + 0.6) * 0.14;
  }

  const sample: MineralSampleOut = { r: 0, g: 0, b: 0, h: 0.5, rough: 0.34 };

  for (let y = 0; y < stoneHeight; y++) {
    const v = y / (stoneHeight - 1);
    const nz = (v - 0.5) * 2.15;
    const vBand = v * 0.72;
    const rowOff = y * stoneWidth;

    for (let x = 0; x < stoneWidth; x++) {
      sampleMineralSurfaceInto(
        spec,
        stoneNoise,
        cosTable[x],
        sinTable[x],
        nz,
        vBand + bandWaveTable[x],
        sample
      );

      const idx = rowOff + x;
      const p4 = idx * 4;

      albedoData[p4] = Math.round(sample.r);
      albedoData[p4 + 1] = Math.round(sample.g);
      albedoData[p4 + 2] = Math.round(sample.b);
      albedoData[p4 + 3] = 255;

      heightBuf[idx] = sample.h;

      const rByte = Math.round(sample.rough * 255);
      roughData[p4] = rByte;
      roughData[p4 + 1] = rByte;
      roughData[p4 + 2] = rByte;
      roughData[p4 + 3] = 255;
    }
  }

  // Derive smooth tangent-space NormalMap from mineral heightfield (periodic in X)
  const normalData = new Uint8Array(pixelCount * 4);
  const normalStrength = 2.6;

  for (let y = 0; y < stoneHeight; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < stoneHeight - 1 ? y + 1 : stoneHeight - 1;
    const rowCur = y * stoneWidth;
    const rowUp = yUp * stoneWidth;
    const rowDn = yDn * stoneWidth;

    for (let x = 0; x < stoneWidth; x++) {
      const xL = x === 0 ? stoneWidth - 1 : x - 1;
      const xR = x === stoneWidth - 1 ? 0 : x + 1;

      const hL = heightBuf[rowCur + xL];
      const hR = heightBuf[rowCur + xR];
      const hU = heightBuf[rowUp + x];
      const hD = heightBuf[rowDn + x];

      const dx = (hR - hL) * normalStrength;
      const dy = (hD - hU) * normalStrength;
      const invLen = 1 / Math.hypot(-dx, -dy, 1);

      const p4 = (rowCur + x) * 4;
      normalData[p4] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 3] = 255;
    }
  }

  // 512x512 marbled mineral rear base + stone heightfield base for carved relief bump map
  const rearNoise = createSeededNoise(spec.seed + 331);
  const rearPixels = rearSize * rearSize;
  const rearBaseData = new Uint8Array(rearPixels * 4);
  const rearBumpData = new Uint8Array(rearPixels * 4);
  const invRear = 1 / rearSize;

  for (let y = 0; y < rearSize; y++) {
    const yf = y * invRear;
    const ny = (yf - 0.5) * 3.1;
    const yBand = yf * 0.8;
    const rowOff = y * rearSize;

    for (let x = 0; x < rearSize; x++) {
      const xf = x * invRear;
      const nx = (xf - 0.5) * 3.1;
      const radial = Math.hypot(nx, ny);
      const bandCoord = yBand + xf * 0.32 + radial * 0.14;

      sampleMineralSurfaceInto(
        spec,
        rearNoise,
        nx,
        ny,
        0.42,
        bandCoord,
        sample
      );

      const p4 = (rowOff + x) * 4;
      // Gently brighten center stone face so carved `D · O` remains effortlessly legible
      const lift = 1.07 - smoothstep(0.55, 1.55, radial) * 0.14;
      rearBaseData[p4] = Math.round(clamp(sample.r * lift, 0, 255));
      rearBaseData[p4 + 1] = Math.round(clamp(sample.g * lift, 0, 255));
      rearBaseData[p4 + 2] = Math.round(clamp(sample.b * lift, 0, 255));
      rearBaseData[p4 + 3] = 255;

      const bh = Math.round(clamp(128 + (sample.h - 0.5) * 44, 96, 162));
      rearBumpData[p4] = bh;
      rearBumpData[p4 + 1] = bh;
      rearBumpData[p4 + 2] = bh;
      rearBumpData[p4 + 3] = 255;
    }
  }

  return {
    index: spec.index,
    stoneWidth,
    stoneHeight,
    albedo: albedoData.buffer,
    normal: normalData.buffer,
    roughness: roughData.buffer,
    rearSize,
    rearBase: rearBaseData.buffer,
    rearBumpBase: rearBumpData.buffer,
  };
}

// Guard worker message registration so importing fallback helpers on the main thread is side-effect free.
// NOTE: Never gate with `typeof window === "undefined"` — Next.js/Turbopack
// constant-folds `typeof window` to `"object"` in [app-client] chunks and
// dead-code-eliminates the worker handler! Use runtime WorkerGlobalScope check.
const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isDedicatedWorker) {
  const workerSelf = self as unknown as DedicatedWorkerGlobalScope;
  let perf: WorkerPerf | null = null;

  // One stone is a synchronous run of a few hundred ms; the worker yields to its
  // event loop between the grain and each stone so its message handling (the
  // perf registry, a terminate) is never held for the whole synthesis. The output
  // is the same bytes in the same order.
  const yieldToEventLoop = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  const synthesize = async (msg: AwardsMineralWorkerIn & { type: "synthesize" }) => {
    let taskT0 = perf ? performance.now() : 0;
    if (!msg.skipGrain) {
      const grain = synthesizeLimestoneGrain(msg.grainSize ?? 512);
      if (perf) perf.task("awards-arena:mineral:grain", performance.now() - taskT0);
      const grainMsg: AwardsMineralWorkerOut = {
        type: "limestoneGrain",
        ...grain,
      };
      workerSelf.postMessage(grainMsg, [grain.data]);
    }

    const stoneWidth = msg.stoneWidth ?? 1024;
    const stoneHeight = msg.stoneHeight ?? 384;
    const rearSize = msg.rearSize ?? 512;

    for (let i = 0; i < msg.specs.length; i++) {
      await yieldToEventLoop();
      if (perf) taskT0 = performance.now();
      const stone = synthesizeStoneMineralAssets(
        msg.specs[i],
        stoneWidth,
        stoneHeight,
        rearSize
      );
      if (perf) {
        perf.task(`awards-arena:mineral:${msg.specs[i].index}`, performance.now() - taskT0);
      }
      const stoneMsg: AwardsMineralWorkerOut = {
        type: "stone",
        ...stone,
      };
      workerSelf.postMessage(stoneMsg, [
        stone.albedo,
        stone.normal,
        stone.roughness,
        stone.rearBase,
        stone.rearBumpBase,
      ]);
    }

    // The bridge terminates this worker on "done": send the registry batch first
    // (it loads on demand; "done" follows once it has loaded or given up).
    const doneMsg: AwardsMineralWorkerOut = { type: "done" };
    if (perf) {
      perf.handle({ type: "perfFlush" });
      void perf.loaded().then(() => workerSelf.postMessage(doneMsg));
    } else {
      workerSelf.postMessage(doneMsg);
    }
  };

  workerSelf.onmessage = (event: MessageEvent<AwardsMineralWorkerIn>) => {
    const msg = event.data;
    if (perf && perf.handle(msg)) return;
    if (!msg || msg.type !== "synthesize") return;
    if (holdForHooks(msg.hooks, event)) return;
    if (msg.perf && !perf) {
      perf = createWorkerPerf("mineral", (m) => workerSelf.postMessage(m));
    }
    void synthesize(msg);
  };
}
