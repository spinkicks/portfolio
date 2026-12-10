"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { protoAwards, type ProtoAward } from "./studioData";

const FONT_HARVEY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

// Compact circular stone cabochon geometry & physics constants (world units)
const COIN_RADIUS = 0.88;
const COIN_DIAMETER = COIN_RADIUS * 2;
const INLAY_RADIUS = 0.696;
const INLAY_EDGE_Z = 0.118;
const INLAY_APEX_Z = 0.14;
const STONE_SEGMENTS = 128;
const WALL_PADDING = 0.22;
const WALL_RESTITUTION = 0.78;
const COIN_RESTITUTION = 0.86;
const MAX_THROW_SPEED = 15.5;
const CLICK_THRESHOLD_PX = 5;
const VELOCITY_WINDOW_MS = 48;
const CAMERA_FOV = 22;

const IDENTITY_QUAT = new THREE.Quaternion();
const FLIP_AXIS = new THREE.Vector3(0.14, 1, 0.06).normalize();

type RGB = [number, number, number];
type MineralPattern = "jade" | "slate" | "agate" | "travertine";

type MineralPalette = {
  id: string;
  pattern: MineralPattern;
  seed: number;
  // Marbled river-stone body colors (RGB 0..255)
  stoneBase: RGB;
  stoneDeep: RGB;
  stoneVein: RGB;
  stoneHighlight: RGB;
  // Physical stone sheen & dew halo
  sheenHex: number;
  emissiveHex: number;
  dewTintHex: number;
  clearcoat: number;
  clearcoatRoughness: number;
  baseRoughness: number;
  // Front inlaid alabaster / limestone / travertine face
  inlayCenter: string;
  inlayMid: string;
  inlayEdge: string;
  inlayWashInner: string;
  inlayWashOuter: string;
  inlayRingOuter: string;
  inlayRingInner: string;
  // Botanical illustration & crisp high-contrast typography inks
  inkTitle: string;
  inkIssuer: string;
  inkBotanicalDark: string;
  inkBotanicalMid: string;
  inkYear: string;
  // Rear carved stone monogram inks
  rearInk: string;
  rearHighlight: string;
  // Micro-legend UI accent (ZERO gold)
  legendBarHex: string;
  legendTextHex: string;
  legendDotHex: string;
};

const MINERAL_PALETTES: MineralPalette[] = [
  {
    // 0: 1st Place, FinTech Hackathon — Celadon Alpine Jade (Pressed Alpine Fern & Ginkgo)
    id: "celadon-jade",
    pattern: "jade",
    seed: 1047,
    stoneBase: [110, 150, 133], // Rich translucent alpine celadon-jade
    stoneDeep: [54, 90, 74], // Deep misty nephrite depth
    stoneVein: [82, 120, 103], // Flowing celadon mineral vein
    stoneHighlight: [168, 200, 185], // Silky jade translucency highlight
    sheenHex: 0xc2dfd0,
    emissiveHex: 0x1e3c2f,
    dewTintHex: 0x9ec4b3,
    clearcoat: 0.78,
    clearcoatRoughness: 0.15,
    baseRoughness: 0.3,
    inlayCenter: "#FCFBF6",
    inlayMid: "#F3F1E8",
    inlayEdge: "#DFE0D5",
    inlayWashInner: "rgba(92, 136, 115, 0.25)",
    inlayWashOuter: "rgba(92, 136, 115, 0.03)",
    inlayRingOuter: "rgba(56, 92, 76, 0.64)",
    inlayRingInner: "rgba(56, 92, 76, 0.32)",
    inkTitle: "#102019",
    inkIssuer: "#182C24",
    inkBotanicalDark: "#1A3328",
    inkBotanicalMid: "#3E6654",
    inkYear: "#244738",
    rearInk: "#11241B",
    rearHighlight: "rgba(218, 238, 228, 0.56)",
    legendBarHex: "#2B5945",
    legendTextHex: "#1B4231",
    legendDotHex: "#628E7B",
  },
  {
    // 1: Grand Prize, Synovate — Glacier Sea-Glass & River Slate (Mountain Cedar & Mist Sprig)
    id: "glacier-slate",
    pattern: "slate",
    seed: 2819,
    stoneBase: [115, 143, 163], // Deepened glacier quartz & river slate
    stoneDeep: [56, 82, 102], // River-bed indigo slate
    stoneVein: [82, 110, 132], // Stratified mountain slate
    stoneHighlight: [176, 198, 214], // Frosted glacier mist shimmer
    sheenHex: 0xc8deee,
    emissiveHex: 0x1c3142,
    dewTintHex: 0xa6c4d8,
    clearcoat: 0.74,
    clearcoatRoughness: 0.16,
    baseRoughness: 0.33,
    inlayCenter: "#FAFBFD",
    inlayMid: "#EDF1F5",
    inlayEdge: "#D7E0E7",
    inlayWashInner: "rgba(96, 130, 154, 0.25)",
    inlayWashOuter: "rgba(96, 130, 154, 0.03)",
    inlayRingOuter: "rgba(58, 87, 108, 0.62)",
    inlayRingInner: "rgba(58, 87, 108, 0.3)",
    inkTitle: "#101D27",
    inkIssuer: "#182A37",
    inkBotanicalDark: "#192C3B",
    inkBotanicalMid: "#3E5D73",
    inkYear: "#244156",
    rearInk: "#10202C",
    rearHighlight: "rgba(222, 237, 248, 0.58)",
    legendBarHex: "#2C4E66",
    legendTextHex: "#1C3A50",
    legendDotHex: "#6A8AA1",
  },
  {
    // 2: Eagle Scout — Moss Agate & Forest Pine (Pine Bough & Mountain Crest)
    id: "moss-agate",
    pattern: "agate",
    seed: 4391,
    stoneBase: [74, 108, 85], // #4A6C55 rich alpine moss agate
    stoneDeep: [38, 63, 47], // Deep pine-needle shadow banding
    stoneVein: [53, 81, 63], // Forest pine chalcedony vein
    stoneHighlight: [130, 164, 140], // Translucent pale moss-quartz band
    sheenHex: 0xa2c8ae,
    emissiveHex: 0x152c1e,
    dewTintHex: 0x8eb59c,
    clearcoat: 0.84,
    clearcoatRoughness: 0.12,
    baseRoughness: 0.26,
    inlayCenter: "#FBF9F4",
    inlayMid: "#F1EEE5",
    inlayEdge: "#DDD9CC",
    inlayWashInner: "rgba(68, 106, 81, 0.23)",
    inlayWashOuter: "rgba(68, 106, 81, 0.03)",
    inlayRingOuter: "rgba(48, 79, 59, 0.64)",
    inlayRingInner: "rgba(48, 79, 59, 0.3)",
    inkTitle: "#0D1C13",
    inkIssuer: "#162A1E",
    inkBotanicalDark: "#162A1E",
    inkBotanicalMid: "#385B45",
    inkYear: "#1F412D",
    // Luminous frosted-jade incised hallmark on dark moss agate (museum carved stone contrast!)
    rearInk: "#E6F2E9",
    rearHighlight: "rgba(15, 32, 22, 0.72)",
    legendBarHex: "#244733",
    legendTextHex: "#173624",
    legendDotHex: "#4B6D56",
  },
  {
    // 3: President's Volunteer Service Award — River Travertine & Frosted Sage Quartz (Olive / Laurel Sprig)
    id: "river-travertine",
    pattern: "travertine",
    seed: 6157,
    stoneBase: [134, 142, 125], // Rich earthy river limestone & eucalyptus sage
    stoneDeep: [76, 84, 69], // Warm sedimentary moss-stone strata
    stoneVein: [104, 113, 96], // Natural river-travertine veining
    stoneHighlight: [182, 188, 174], // Frosted pale sage quartz shimmer
    sheenHex: 0xd0d8c8,
    emissiveHex: 0x263024,
    dewTintHex: 0xb2bca9,
    clearcoat: 0.68,
    clearcoatRoughness: 0.18,
    baseRoughness: 0.35,
    inlayCenter: "#FCFBF6",
    inlayMid: "#F2EFE6",
    inlayEdge: "#DFDCD0",
    inlayWashInner: "rgba(112, 124, 104, 0.25)",
    inlayWashOuter: "rgba(112, 124, 104, 0.03)",
    inlayRingOuter: "rgba(82, 95, 76, 0.62)",
    inlayRingInner: "rgba(82, 95, 76, 0.3)",
    inkTitle: "#172119",
    inkIssuer: "#212D23",
    inkBotanicalDark: "#243227",
    inkBotanicalMid: "#4F6351",
    inkYear: "#324635",
    rearInk: "#172219",
    rearHighlight: "rgba(232, 238, 226, 0.56)",
    legendBarHex: "#3C5241",
    legendTextHex: "#283B2C",
    legendDotHex: "#7A8672",
  },
];

type ResolvedFonts = {
  harvey: string;
  cormorant: string;
  sans: string;
  mono: string;
};

type VelocitySample = {
  x: number;
  y: number;
  t: number;
};

type StoneRig = {
  index: number;
  palette: MineralPalette;
  root: THREE.Group;
  body: THREE.Group;
  hitMesh: THREE.Mesh;
  stoneBodyMat: THREE.MeshPhysicalMaterial;
  dewHaloMat: THREE.MeshPhysicalMaterial;
  frontFaceMat: THREE.MeshPhysicalMaterial;
  rearFaceMat: THREE.MeshPhysicalMaterial;
  frontCanvas: HTMLCanvasElement;
  frontTexture: THREE.CanvasTexture;
  rearCanvas: HTMLCanvasElement;
  rearTexture: THREE.CanvasTexture;
  rearBumpCanvas: HTMLCanvasElement;
  rearBumpTexture: THREE.CanvasTexture;
  stoneAlbedoTex: THREE.CanvasTexture;
  stoneNormalTex: THREE.DataTexture;
  stoneRoughTex: THREE.DataTexture;
  shadowMesh: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  // Layout & ambient motion
  homeX: number;
  homeY: number;
  phase: number;
  // Physics state (arena plane XY + vertical lift Z)
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  // 3D tumble orientation & angular velocity (rad/s)
  quat: THREE.Quaternion;
  angVelX: number;
  angVelY: number;
  angVelZ: number;
  // Celebratory click 360deg flip state
  flipActive: boolean;
  flipProgress: number;
  flipDuration: number;
  flipDir: number;
  flipBaseQuat: THREE.Quaternion;
  // Tactile hover & drag polish
  hoverAmount: number;
  grabAmount: number;
  tiltX: number;
  tiltY: number;
  scale: number;
};

type ArenaController = {
  setCaptionHover: (index: number | null) => void;
  flipCoin: (index: number) => void;
  resetLayout: () => void;
};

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

function cubicBezier(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number
): number {
  const mt = 1 - t;
  return (
    mt * mt * mt * p0 +
    3 * mt * mt * t * p1 +
    3 * mt * t * t * p2 +
    t * t * t * p3
  );
}

function resolveLoadedFonts(): ResolvedFonts {
  if (typeof window === "undefined") {
    return {
      harvey: "Georgia, serif",
      cormorant: "Georgia, serif",
      sans: "system-ui, sans-serif",
      mono: "ui-monospace, monospace",
    };
  }
  const style = window.getComputedStyle(document.body);
  const harvey = style.getPropertyValue("--font-harvey").trim();
  const cormorant = style.getPropertyValue("--font-cormorant").trim();
  const geistSans = style.getPropertyValue("--font-geist-sans").trim();
  const geistMono = style.getPropertyValue("--font-geist-mono").trim();

  return {
    harvey: [harvey, cormorant, "Georgia", "serif"].filter(Boolean).join(", "),
    cormorant: [cormorant, harvey, "Georgia", "serif"]
      .filter(Boolean)
      .join(", "),
    sans: [geistSans, "system-ui", "sans-serif"].filter(Boolean).join(", "),
    mono: [geistMono, "ui-monospace", "monospace"].filter(Boolean).join(", "),
  };
}

/**
 * Deterministic seeded permutation table + fast 3D value noise for seamless
 * periodic mineral stone veining (zero UV seam around 360deg cabochon rim).
 */
function createSeededNoise(seed: number) {
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  let s = seed | 1;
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
 * at any 3D sample point (used identically on both the 3D rim body and rear face).
 */
function sampleMineralSurface(
  palette: MineralPalette,
  noise: ReturnType<typeof createSeededNoise>,
  nx: number,
  ny: number,
  nz: number,
  bandCoord: number
): { r: number; g: number; b: number; h: number; rough: number } {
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

  if (palette.pattern === "jade") {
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
  } else if (palette.pattern === "slate") {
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
    h = 0.5 + (strata - 0.5) * 0.34 + veinLine * 0.18 + (microGrain - 0.5) * 0.14;
    rough = 0.3 + deepMix * 0.14 - veinLine * 0.08 + (microGrain - 0.5) * 0.09;
  } else if (palette.pattern === "agate") {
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
    rough = 0.22 + dendrite * 0.14 - quartzBand * 0.07 + (microGrain - 0.5) * 0.06;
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

  let r = palette.stoneBase[0];
  let g = palette.stoneBase[1];
  let b = palette.stoneBase[2];

  r = lerp(r, palette.stoneVein[0], clamp(veinMix, 0, 1));
  g = lerp(g, palette.stoneVein[1], clamp(veinMix, 0, 1));
  b = lerp(b, palette.stoneVein[2], clamp(veinMix, 0, 1));

  r = lerp(r, palette.stoneDeep[0], clamp(deepMix, 0, 1));
  g = lerp(g, palette.stoneDeep[1], clamp(deepMix, 0, 1));
  b = lerp(b, palette.stoneDeep[2], clamp(deepMix, 0, 1));

  r = lerp(r, palette.stoneHighlight[0], clamp(hiMix, 0, 0.85));
  g = lerp(g, palette.stoneHighlight[1], clamp(hiMix, 0, 0.85));
  b = lerp(b, palette.stoneHighlight[2], clamp(hiMix, 0, 0.85));

  // Subtle crystalline mica micro-sparkle (natural mineral authenticity)
  if (fineMica > 0.87) {
    const glint = (fineMica - 0.87) * 2.4;
    r = Math.min(255, r + glint * 24);
    g = Math.min(255, g + glint * 25);
    b = Math.min(255, b + glint * 24);
    rough = Math.max(0.16, rough - glint * 0.09);
  }

  return {
    r: clamp(r, 0, 255),
    g: clamp(g, 0, 255),
    b: clamp(b, 0, 255),
    h: clamp(h, 0, 1),
    rough: clamp(rough, 0.16, 0.68),
  };
}

/**
 * Generates seamless 360deg periodic PBR maps (Albedo + Tangent-Space NormalMap +
 * RoughnessMap) for each river-tumbled mineral cabochon stone body.
 */
function createMineralStoneMaps(
  palette: MineralPalette,
  maxAnisotropy: number
): {
  albedoTex: THREE.CanvasTexture;
  normalTex: THREE.DataTexture;
  roughTex: THREE.DataTexture;
} {
  const width = 1024;
  const height = 384;
  const noise = createSeededNoise(palette.seed);

  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const ctx = albedoCanvas.getContext("2d");

  const imgData = ctx
    ? ctx.createImageData(width, height)
    : new ImageData(width, height);
  const albedoPixels = imgData.data;

  const heightBuf = new Float32Array(width * height);
  const roughData = new Uint8Array(width * height * 4);

  const ringR = 1.65;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    const nz = (v - 0.5) * 2.15;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const theta = u * Math.PI * 2;
      // 3D circular embedding guarantees exact mathematical periodicity at u=0 and u=1
      const nx = Math.cos(theta) * ringR;
      const ny = Math.sin(theta) * ringR;
      const bandCoord = v * 0.72 + Math.sin(theta * 2 + 0.6) * 0.14;

      const sample = sampleMineralSurface(
        palette,
        noise,
        nx,
        ny,
        nz,
        bandCoord
      );
      const idx = y * width + x;
      const p4 = idx * 4;

      albedoPixels[p4] = sample.r;
      albedoPixels[p4 + 1] = sample.g;
      albedoPixels[p4 + 2] = sample.b;
      albedoPixels[p4 + 3] = 255;

      heightBuf[idx] = sample.h;

      const rByte = Math.round(sample.rough * 255);
      roughData[p4] = rByte;
      roughData[p4 + 1] = rByte;
      roughData[p4 + 2] = rByte;
      roughData[p4 + 3] = 255;
    }
  }

  if (ctx) {
    ctx.putImageData(imgData, 0, 0);
  }

  // Derive smooth tangent-space NormalMap from mineral heightfield (periodic in X)
  const normalData = new Uint8Array(width * height * 4);
  const normalStrength = 2.6;

  for (let y = 0; y < height; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < height - 1 ? y + 1 : height - 1;
    for (let x = 0; x < width; x++) {
      const xL = (x - 1 + width) % width;
      const xR = (x + 1) % width;

      const hL = heightBuf[y * width + xL];
      const hR = heightBuf[y * width + xR];
      const hU = heightBuf[yUp * width + x];
      const hD = heightBuf[yDn * width + x];

      const dx = (hR - hL) * normalStrength;
      const dy = (hD - hU) * normalStrength;
      const invLen = 1 / Math.hypot(-dx, -dy, 1);

      const p4 = (y * width + x) * 4;
      normalData[p4] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normalData[p4 + 3] = 255;
    }
  }

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.ClampToEdgeWrapping;
  albedoTex.anisotropy = maxAnisotropy;

  const normalTex = new THREE.DataTexture(
    normalData,
    width,
    height,
    THREE.RGBAFormat
  );
  normalTex.wrapS = THREE.RepeatWrapping;
  normalTex.wrapT = THREE.ClampToEdgeWrapping;
  normalTex.anisotropy = maxAnisotropy;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.generateMipmaps = true;
  normalTex.needsUpdate = true;

  const roughTex = new THREE.DataTexture(
    roughData,
    width,
    height,
    THREE.RGBAFormat
  );
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.wrapT = THREE.ClampToEdgeWrapping;
  roughTex.anisotropy = maxAnisotropy;
  roughTex.minFilter = THREE.LinearMipmapLinearFilter;
  roughTex.magFilter = THREE.LinearFilter;
  roughTex.generateMipmaps = true;
  roughTex.needsUpdate = true;

  return { albedoTex, normalTex, roughTex };
}

/**
 * Shared silky honed-limestone micro-grain bump map for the matte botanical inlays.
 */
function createHonedLimestoneGrainTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const noise = createSeededNoise(9041);

    for (let y = 0; y < size; y++) {
      const ny = (y / size) * 24;
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * 24;
        const g1 = noise.fbm3(nx * 0.45, ny * 0.45, 0.7, 3);
        const g2 = noise.noise3(nx * 2.1, ny * 2.1, 1.9);
        const v = Math.round(clamp(128 + (g1 - 0.5) * 46 + (g2 - 0.5) * 28, 60, 196));
        const p = (y * size + x) * 4;
        data[p] = v;
        data[p + 1] = v;
        data[p + 2] = v;
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Smooth vertical cosine alpha ramp so the frosted sea-glass / dew-crystal halo
 * feathers invisibly onto the curved stone shoulders with zero seam edge.
 */
function createDewAlphaTexture(): THREE.CanvasTexture {
  const w = 16;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    for (let y = 0; y < h; y++) {
      const v = y / (h - 1);
      // Soft feather from 0 at outer shoulder seam to 1 at curved stone perimeter
      const a = Math.pow(Math.sin(Math.PI * v), 1.35);
      const byte = Math.round(clamp(a * 255, 0, 255));
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        data[p] = byte;
        data[p + 1] = byte;
        data[p + 2] = byte;
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Ultra-smooth 128-segment pillowed river-stone cabochon body built from
 * C2-continuous cubic Bezier curves (48 smooth profile samples, zero hard chamfers).
 */
function createCabochonStoneGeometry(): THREE.LatheGeometry {
  const halfProfile: [number, number][] = [];

  // Segment 1 (front outer belly -> glossy pillowed shoulder crest), 16 smooth samples
  const bellySteps = 16;
  for (let i = 0; i <= bellySteps; i++) {
    const t = i / bellySteps;
    const r = cubicBezier(0.866, 0.866, 0.822, 0.752, t);
    const y = cubicBezier(0.0, 0.099, 0.148, 0.148, t);
    halfProfile.push([r, y]);
  }

  // Segment 2 (shoulder crest -> softly carved stone cradle nesting the domed inlay), 8 samples
  const cradleSteps = 8;
  for (let i = 1; i <= cradleSteps; i++) {
    const t = i / cradleSteps;
    const r = cubicBezier(0.752, 0.718, 0.704, 0.674, t);
    const y = cubicBezier(0.148, 0.148, 0.123, 0.111, t);
    halfProfile.push([r, y]);
  }

  // Mirror full continuous profile: back cradle -> back shoulder -> equator -> front shoulder -> front cradle
  const fullProfile: THREE.Vector2[] = [];
  for (let i = halfProfile.length - 1; i >= 1; i--) {
    fullProfile.push(new THREE.Vector2(halfProfile[i][0], -halfProfile[i][1]));
  }
  for (let i = 0; i < halfProfile.length; i++) {
    fullProfile.push(new THREE.Vector2(halfProfile[i][0], halfProfile[i][1]));
  }

  const geo = new THREE.LatheGeometry(fullProfile, STONE_SEGMENTS);
  geo.rotateX(Math.PI / 2);

  // Remap V cleanly by true cumulative arc length so stone veins never stretch on tight curves
  const arcLengths: number[] = [0];
  let totalArc = 0;
  for (let i = 1; i < fullProfile.length; i++) {
    totalArc += fullProfile[i].distanceTo(fullProfile[i - 1]);
    arcLengths.push(totalArc);
  }
  const uv = geo.attributes.uv;
  const profileLen = fullProfile.length;
  for (let seg = 0; seg <= STONE_SEGMENTS; seg++) {
    const u = seg / STONE_SEGMENTS;
    for (let j = 0; j < profileLen; j++) {
      const vertIdx = seg * profileLen + j;
      if (vertIdx < uv.count) {
        uv.setXY(vertIdx, u, arcLengths[j] / totalArc);
      }
    }
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Ultra-smooth 128-segment frosted sea-glass / morning-dew glaze sleeve hugging
 * tightly around the outer curved perimeter of the pillowed river stone (24 C2 steps).
 */
function createDewHaloGeometry(): THREE.LatheGeometry {
  const halfPts: [number, number][] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Hugs tightly outside the river stone (equator r = 0.875 vs stone 0.866) — crisp dew glaze, zero detached ghost rim
    const r = cubicBezier(0.875, 0.875, 0.834, 0.78, t);
    const y = cubicBezier(0.0, 0.098, 0.148, 0.15, t);
    halfPts.push([r, y]);
  }

  const fullPts: THREE.Vector2[] = [];
  for (let i = halfPts.length - 1; i >= 1; i--) {
    fullPts.push(new THREE.Vector2(halfPts[i][0], -halfPts[i][1]));
  }
  for (let i = 0; i < halfPts.length; i++) {
    fullPts.push(new THREE.Vector2(halfPts[i][0], halfPts[i][1]));
  }

  const geo = new THREE.LatheGeometry(fullPts, STONE_SEGMENTS);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gently pillowed 128-segment circular inlay cap facing +Z with exact planar
 * circular UVs and analytic smooth vertex normals (zero polar pinch or distortion).
 */
function createDomedInlayGeometry(
  radius: number,
  edgeZ: number,
  apexZ: number,
  radialRings = 18
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const rise = apexZ - edgeZ;
  // Traverse outer rim -> center apex so normals face +Z after rotateX(PI/2)
  for (let i = radialRings; i >= 0; i--) {
    const t = i / radialRings;
    const r = t * radius;
    const y = edgeZ + rise * (1 - t * t);
    pts.push(new THREE.Vector2(r, y));
  }

  const geo = new THREE.LatheGeometry(pts, STONE_SEGMENTS);
  geo.rotateX(Math.PI / 2);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const norm = geo.attributes.normal;
  const invR2 = 1 / (radius * radius);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv.setXY(i, 0.5 + x / (2 * radius), 0.5 + y / (2 * radius));

    // Analytic normal for z(x, y) = apexZ - rise * (x^2 + y^2) / R^2
    const nx = 2 * rise * x * invR2;
    const ny = 2 * rise * y * invR2;
    const invLen = 1 / Math.hypot(nx, ny, 1);
    norm.setXYZ(i, nx * invLen, ny * invLen, invLen);
  }
  uv.needsUpdate = true;
  norm.needsUpdate = true;
  return geo;
}

/**
 * Soft studio floating contact shadow disc placed behind each stone.
 */
function createSoftStoneShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const half = size / 2;
    const grad = ctx.createRadialGradient(
      half,
      half,
      14,
      half,
      half,
      half * 0.94
    );
    grad.addColorStop(0, "rgba(18, 28, 24, 0.24)");
    grad.addColorStop(0.46, "rgba(22, 32, 27, 0.14)");
    grad.addColorStop(0.76, "rgba(25, 34, 29, 0.045)");
    grad.addColorStop(1, "rgba(25, 34, 29, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.94, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Natural overcast alpine morning daylight PMREM environment with soft sky
 * diffusers, cool mountain fill, subtle moss-meadow ground bounce, and dark
 * architectural flags so river-polished stones show rich organic curvature.
 */
function createAlpineDaylightEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new RoomEnvironment();
  const softboxGeo = new THREE.PlaneGeometry(1, 1);

  // Soft neutral morning-sun key window (crisp overcast alpine light, zero yellow gold tint)
  const morningKeyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.05, 2.08, 2.04),
    side: THREE.DoubleSide,
  });
  const morningKey = new THREE.Mesh(softboxGeo, morningKeyMat);
  morningKey.position.set(8.5, 10.5, 8.2);
  morningKey.scale.set(10.0, 7.0, 1);
  morningKey.lookAt(0, 0, 0);
  envScene.add(morningKey);

  // Cool alpine sky fill softbox
  const coolSkyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.68, 1.9, 2.15),
    side: THREE.DoubleSide,
  });
  const coolSky = new THREE.Mesh(softboxGeo, coolSkyMat);
  coolSky.position.set(-10.2, 8.2, 6.0);
  coolSky.scale.set(9.5, 8.0, 1);
  coolSky.lookAt(0, 0, 0);
  envScene.add(coolSky);

  // Overhead misty zenith diffuser strip
  const zenithMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.15, 2.22, 2.2),
    side: THREE.DoubleSide,
  });
  const zenith = new THREE.Mesh(softboxGeo, zenithMat);
  zenith.position.set(0, 14.0, 3.0);
  zenith.scale.set(17, 4.4, 1);
  zenith.lookAt(0, 0, 0);
  envScene.add(zenith);

  // Subtle moss-meadow lower bounce card
  const mossBounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.62, 0.74, 0.68),
    side: THREE.DoubleSide,
  });
  const mossBounce = new THREE.Mesh(softboxGeo, mossBounceMat);
  mossBounce.position.set(0, -8.5, 5.2);
  mossBounce.scale.set(16, 6.0, 1);
  mossBounce.lookAt(0, 0, 0);
  envScene.add(mossBounce);

  // Dark slate studio flags to sculpt silky Fresnel edge contrast on rounded stone curves
  const darkFlagMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.09, 0.12, 0.11),
    side: THREE.DoubleSide,
  });
  const flagLeft = new THREE.Mesh(softboxGeo, darkFlagMat);
  flagLeft.position.set(-9.6, 1.8, 4.4);
  flagLeft.scale.set(3.6, 11, 1);
  flagLeft.lookAt(0, 0, 0);
  envScene.add(flagLeft);

  const flagRight = new THREE.Mesh(softboxGeo, darkFlagMat);
  flagRight.position.set(9.6, 0.6, 3.8);
  flagRight.scale.set(3.6, 11, 1);
  flagRight.lookAt(0, 0, 0);
  envScene.add(flagRight);

  const envRT = pmrem.fromScene(envScene, 0.032);

  softboxGeo.dispose();
  morningKeyMat.dispose();
  coolSkyMat.dispose();
  zenithMat.dispose();
  mossBounceMat.dispose();
  darkFlagMat.dispose();
  envScene.dispose();
  pmrem.dispose();

  return envRT;
}

/**
 * Hand-inked pressed botanical herbarium motifs etched into the top crown of each stone.
 */
function drawBotanicalEmblem(
  ctx: CanvasRenderingContext2D,
  index: number,
  palette: MineralPalette,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Soft pressed-botanical watercolor mineral wash behind illustration
  const wash = ctx.createRadialGradient(
    0,
    -radius * 0.05,
    radius * 0.08,
    0,
    0,
    radius * 1.15
  );
  wash.addColorStop(0, palette.inlayWashInner);
  wash.addColorStop(0.72, palette.inlayWashOuter);
  wash.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
  ctx.fill();

  const inkDark = palette.inkBotanicalDark;
  const inkMid = palette.inkBotanicalMid;

  if (index === 0) {
    // Celadon Alpine Jade — Pressed Botanical Alpine Fern Frond & Broad Ginkgo Fan
    // Sweeping botanical alpine fern frond curving gracefully from lower-left to upper-right
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.68, radius * 0.56);
    ctx.bezierCurveTo(
      -radius * 0.24,
      radius * 0.22,
      radius * 0.12,
      -radius * 0.24,
      radius * 0.66,
      -radius * 0.52
    );
    ctx.stroke();

    // Tapering paired fern pinnae (authentic botanical herbarium frond silhouette)
    for (let i = 1; i <= 10; i++) {
      const t = i / 11;
      const sx = cubicBezier(
        -radius * 0.68,
        -radius * 0.24,
        radius * 0.12,
        radius * 0.66,
        t
      );
      const sy = cubicBezier(
        radius * 0.56,
        radius * 0.22,
        -radius * 0.24,
        -radius * 0.52,
        t
      );
      const nx = cubicBezier(
        -radius * 0.68,
        -radius * 0.24,
        radius * 0.12,
        radius * 0.66,
        Math.min(1, t + 0.04)
      );
      const ny = cubicBezier(
        radius * 0.56,
        radius * 0.22,
        -radius * 0.24,
        -radius * 0.52,
        Math.min(1, t + 0.04)
      );
      const ang = Math.atan2(ny - sy, nx - sx);
      const env = Math.sin(Math.pow(t, 0.78) * Math.PI);
      const len = radius * (0.34 * env + 0.08);
      const wid = len * 0.24;

      for (const side of [-1, 1]) {
        const leafAng = ang + side * 0.88;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(leafAng);
        ctx.fillStyle = side === -1 ? inkDark : inkMid;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.48, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.48, wid, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Companion slender unfurling fiddlehead / secondary fern sprig counter-curving left
    ctx.strokeStyle = inkMid;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.34, radius * 0.32);
    ctx.quadraticCurveTo(-radius * 0.58, -radius * 0.08, -radius * 0.46, -radius * 0.44);
    ctx.stroke();

    for (let i = 1; i <= 5; i++) {
      const t = i / 6;
      const mt = 1 - t;
      const sx =
        mt * mt * (-radius * 0.34) +
        2 * mt * t * (-radius * 0.58) +
        t * t * (-radius * 0.46);
      const sy =
        mt * mt * (radius * 0.32) +
        2 * mt * t * (-radius * 0.08) +
        t * t * (-radius * 0.44);
      const len = radius * (0.18 * Math.sin(t * Math.PI) + 0.06);
      for (const side of [-1, 1]) {
        const leafAng = -Math.PI * 0.55 + side * 0.82;
        ctx.fillStyle = inkMid;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          sx + Math.cos(leafAng - 0.2) * len * 0.55,
          sy + Math.sin(leafAng - 0.2) * len * 0.55,
          sx + Math.cos(leafAng) * len,
          sy + Math.sin(leafAng) * len
        );
        ctx.quadraticCurveTo(
          sx + Math.cos(leafAng + 0.2) * len * 0.55,
          sy + Math.sin(leafAng + 0.2) * len * 0.55,
          sx,
          sy
        );
        ctx.fill();
      }
    }
  } else if (index === 1) {
    // Glacier Sea-Glass & River Slate — Mountain Cedar / Alpine Mist Sprig
    // Graceful arching central cedar branch
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.68, radius * 0.56);
    ctx.bezierCurveTo(
      -radius * 0.16,
      radius * 0.26,
      radius * 0.18,
      -radius * 0.14,
      radius * 0.64,
      -radius * 0.56
    );
    ctx.stroke();

    // Secondary delicate side twigs & feathery cedar scale-leaf sprays
    const sprays: {
      t: number;
      side: number;
      len: number;
      spread: number;
    }[] = [
      { t: 0.22, side: -1, len: 0.44, spread: 0.32 },
      { t: 0.28, side: 1, len: 0.48, spread: 0.34 },
      { t: 0.48, side: -1, len: 0.54, spread: 0.36 },
      { t: 0.54, side: 1, len: 0.52, spread: 0.35 },
      { t: 0.74, side: -1, len: 0.42, spread: 0.3 },
      { t: 0.78, side: 1, len: 0.38, spread: 0.28 },
    ];

    for (const sp of sprays) {
      const bx = cubicBezier(
        -radius * 0.68,
        -radius * 0.16,
        radius * 0.18,
        radius * 0.64,
        sp.t
      );
      const by = cubicBezier(
        radius * 0.56,
        radius * 0.26,
        -radius * 0.14,
        -radius * 0.56,
        sp.t
      );
      const baseAng = -Math.PI * 0.24 + sp.side * 0.72;
      const twigLen = radius * sp.len;

      ctx.strokeStyle = inkDark;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(baseAng) * twigLen, by + Math.sin(baseAng) * twigLen);
      ctx.stroke();

      // Layered fine feathery cedar leaflets along each spray
      for (let k = 1; k <= 5; k++) {
        const f = k / 5.5;
        const lx = bx + Math.cos(baseAng) * twigLen * f;
        const ly = by + Math.sin(baseAng) * twigLen * f;
        const needleLen = radius * (0.22 - f * 0.08);
        for (const s of [-1, 1]) {
          const na = baseAng + s * (0.58 + sp.spread * 0.25);
          ctx.strokeStyle = k % 2 === 0 ? inkMid : inkDark;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + Math.cos(na) * needleLen, ly + Math.sin(na) * needleLen);
          ctx.stroke();
        }
      }
    }

    // Three frosted alpine juniper dew-berries along the sprig
    const berries: [number, number, number][] = [
      [-radius * 0.16, radius * 0.06, 9.5],
      [radius * 0.14, -radius * 0.08, 8.8],
      [-radius * 0.04, -radius * 0.28, 7.6],
    ];
    for (const [bx, by, br] of berries) {
      ctx.fillStyle = inkMid;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = inkDark;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Tiny glacier dew highlight dot
      ctx.fillStyle = "rgba(245, 250, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(bx - br * 0.28, by - br * 0.28, br * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (index === 2) {
    // Moss Agate & Forest Pine — Crisp Alpine Pine Bough & Twin Mountain Crest
    // Minimal twin-peak alpine mountain ridge echoing B3 pine ridges
    ctx.strokeStyle = inkMid;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.86, radius * 0.18);
    ctx.lineTo(-radius * 0.34, -radius * 0.46);
    ctx.lineTo(-radius * 0.04, -radius * 0.14);
    ctx.lineTo(radius * 0.28, -radius * 0.58);
    ctx.lineTo(radius * 0.86, radius * 0.18);
    ctx.stroke();

    // Subtle sunlit ridge facet hatching on primary peak
    ctx.strokeStyle = "rgba(62, 96, 75, 0.35)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(radius * 0.28, -radius * 0.58);
    ctx.lineTo(radius * 0.16, -radius * 0.08);
    ctx.moveTo(-radius * 0.34, -radius * 0.46);
    ctx.lineTo(-radius * 0.42, -radius * 0.06);
    ctx.stroke();

    // Curved woody pine bough sweeping across base of crest
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.72, radius * 0.48);
    ctx.quadraticCurveTo(0, radius * 0.26, radius * 0.74, radius * 0.44);
    ctx.stroke();

    // Radiating 5-needle eastern white pine fascicles (tufts)
    const tufts: { x: number; y: number; baseAng: number; len: number }[] = [
      { x: -radius * 0.42, y: radius * 0.39, baseAng: -Math.PI * 0.64, len: 0.48 },
      { x: -radius * 0.12, y: radius * 0.34, baseAng: -Math.PI * 0.52, len: 0.56 },
      { x: radius * 0.18, y: radius * 0.35, baseAng: -Math.PI * 0.4, len: 0.52 },
      { x: radius * 0.46, y: radius * 0.4, baseAng: -Math.PI * 0.28, len: 0.44 },
    ];
    for (const tuft of tufts) {
      for (let n = -2; n <= 2; n++) {
        const a = tuft.baseAng + n * 0.17;
        const nLen = radius * tuft.len * (1 - Math.abs(n) * 0.08);
        ctx.strokeStyle = Math.abs(n) === 2 ? inkMid : inkDark;
        ctx.lineWidth = n === 0 ? 3.0 : 2.3;
        ctx.beginPath();
        ctx.moveTo(tuft.x, tuft.y);
        ctx.quadraticCurveTo(
          tuft.x + Math.cos(a) * nLen * 0.55,
          tuft.y + Math.sin(a) * nLen * 0.55 - 4,
          tuft.x + Math.cos(a) * nLen,
          tuft.y + Math.sin(a) * nLen
        );
        ctx.stroke();
      }
    }

    // Petite sculpted alpine pinecone nestled under center bough
    ctx.save();
    ctx.translate(0, radius * 0.52);
    ctx.fillStyle = inkDark;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(241, 238, 229, 0.72)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-7, -7);
    ctx.lineTo(7, 5);
    ctx.moveTo(7, -7);
    ctx.lineTo(-7, 5);
    ctx.moveTo(-9, 1);
    ctx.lineTo(9, 1);
    ctx.stroke();
    ctx.restore();
  } else {
    // River Travertine & Frosted Sage Quartz — Pressed Olive / Botanical Laurel Sprig
    // Graceful twin arching laurel/olive stems crossing at base
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 3.8;
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.scale(dir, 1);
      ctx.beginPath();
      ctx.moveTo(-radius * 0.18, radius * 0.66);
      ctx.bezierCurveTo(
        radius * 0.24,
        radius * 0.44,
        radius * 0.68,
        radius * 0.02,
        radius * 0.56,
        -radius * 0.52
      );
      ctx.stroke();

      // Delicate paired olive/laurel leaves with fine central midribs
      const leafSpecs = [
        { t: 0.28, side: 1, len: 0.34, w: 0.11 },
        { t: 0.42, side: -1, len: 0.34, w: 0.11 },
        { t: 0.56, side: 1, len: 0.36, w: 0.115 },
        { t: 0.7, side: -1, len: 0.32, w: 0.105 },
        { t: 0.84, side: 1, len: 0.3, w: 0.095 },
        { t: 0.96, side: 0, len: 0.28, w: 0.09 },
      ];

      for (const lf of leafSpecs) {
        const lx = cubicBezier(
          -radius * 0.18,
          radius * 0.24,
          radius * 0.68,
          radius * 0.56,
          lf.t
        );
        const ly = cubicBezier(
          radius * 0.66,
          radius * 0.44,
          radius * 0.02,
          -radius * 0.52,
          lf.t
        );
        const dx =
          cubicBezier(
            -radius * 0.18,
            radius * 0.24,
            radius * 0.68,
            radius * 0.56,
            Math.min(1, lf.t + 0.03)
          ) - lx;
        const dy =
          cubicBezier(
            radius * 0.66,
            radius * 0.44,
            radius * 0.02,
            -radius * 0.52,
            Math.min(1, lf.t + 0.03)
          ) - ly;
        const stemAng = Math.atan2(dy, dx);
        const ang = stemAng + lf.side * 0.66;
        const lLen = radius * lf.len;
        const lWid = radius * lf.w;

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang);
        ctx.fillStyle = lf.side === -1 ? inkMid : inkDark;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(lLen * 0.5, -lWid, lLen, 0);
        ctx.quadraticCurveTo(lLen * 0.5, lWid, 0, 0);
        ctx.closePath();
        ctx.fill();

        // Crisp etched botanical midrib vein
        ctx.strokeStyle = "rgba(250, 249, 244, 0.68)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(lLen * 0.12, 0);
        ctx.lineTo(lLen * 0.84, 0);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // Center botanical olive bud cluster tucked cleanly at crown
    const buds: [number, number, number][] = [
      [0, -radius * 0.12, 9.5],
      [-14, radius * 0.08, 7.6],
      [14, radius * 0.08, 7.6],
    ];
    for (const [bx, by, br] of buds) {
      ctx.fillStyle = inkMid;
      ctx.beginPath();
      ctx.ellipse(bx, by, br * 0.78, br, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = inkDark;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function getCircularTitleLines(
  ctx: CanvasRenderingContext2D,
  title: string,
  maxWidth: number
): string[] {
  if (title === "1st Place, FinTech Hackathon") {
    return ["1st Place,", "FinTech", "Hackathon"];
  }
  if (title === "Grand Prize, Synovate") {
    return ["Grand Prize,", "Synovate"];
  }
  if (title === "Eagle Scout") {
    return ["Eagle", "Scout"];
  }
  if (title === "President's Volunteer Service Award") {
    return ["President\u2019s", "Volunteer", "Service Award"];
  }

  const words = title.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Supersampled 1024x1024 honed alabaster/limestone/travertine inlaid front face
 * with debossed stone groove ring, hand-inked botanical motif, and razor-crisp text.
 */
function drawStoneFrontFace(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): void {
  const size = canvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // 1. Warm natural mineral-paper / honed travertine disc base
  const baseGrad = ctx.createRadialGradient(
    cx * 0.84,
    cy * 0.76,
    size * 0.05,
    cx,
    cy,
    size * 0.54
  );
  baseGrad.addColorStop(0, palette.inlayCenter);
  baseGrad.addColorStop(0.58, palette.inlayMid);
  baseGrad.addColorStop(1, palette.inlayEdge);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic stone / kozo-linen micro-fibers & natural mineral flecks
  let seed = palette.seed * 13 + 79;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.save();
  for (let i = 0; i < 650; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 0.8 + rand() * 2.1;
    ctx.fillStyle =
      i % 3 === 0
        ? "rgba(255, 255, 255, 0.24)"
        : `rgba(${palette.stoneDeep[0]}, ${palette.stoneDeep[1]}, ${palette.stoneDeep[2]}, 0.055)`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Soft overcast gallery sheen across honed stone face
  const sheen = ctx.createLinearGradient(0, 0, size, size * 0.94);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.34)");
  sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.02)");
  sheen.addColorStop(
    1,
    `rgba(${palette.stoneDeep[0]}, ${palette.stoneDeep[1]}, ${palette.stoneDeep[2]}, 0.09)`
  );
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);

  // Natural carved-stone cradle ambient occlusion shadow around outer perimeter
  const rimShade = ctx.createRadialGradient(
    cx,
    cy,
    size * 0.43,
    cx,
    cy,
    size * 0.502
  );
  rimShade.addColorStop(0, "rgba(18, 30, 24, 0)");
  rimShade.addColorStop(0.64, "rgba(18, 30, 24, 0.09)");
  rimShade.addColorStop(1, "rgba(18, 30, 24, 0.34)");
  ctx.fillStyle = rimShade;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.505, 0, Math.PI * 2);
  ctx.fill();

  // 2. Subtle debossed carved mineral groove ring (zero gold!)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(cx + 2, cy + 2, 470, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.inlayRingOuter;
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(cx, cy, 470, 0, Math.PI * 2);
  ctx.stroke();

  // Delicate inner botanical hairline ring (broken organically around top botanical crown)
  ctx.strokeStyle = palette.inlayRingInner;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.arc(cx, cy, 448, -Math.PI * 0.34, Math.PI * 1.34);
  ctx.stroke();

  // Subtle botanical dew-dots at east, south, west cardinal points
  ctx.fillStyle = palette.inlayRingOuter;
  for (const a of [0, Math.PI * 0.5, Math.PI]) {
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 459, cy + Math.sin(a) * 459, 4.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Hand-inked pressed botanical specimen emblem at top crown (generously scaled for rest clarity)
  drawBotanicalEmblem(ctx, index, palette, cx, 188, 86);

  // 4. Razor-sharp upright Cormorant Serif award title fitted to circular chords
  const safeInnerR = 422;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  let fontSize = award.title.length > 22 ? 106 : 130;
  ctx.font = `700 ${fontSize}px ${fonts.cormorant}`;
  const lines = getCircularTitleLines(ctx, award.title, 760);

  const titleCenterY = lines.length === 2 ? 464 : 468;

  while (fontSize > 74) {
    ctx.font = `700 ${fontSize}px ${fonts.cormorant}`;
    const lineH = fontSize * 1.03;
    const blockH = (lines.length - 1) * lineH;
    const startY = titleCenterY - blockH / 2;

    const fitsAll = lines.every((line, li) => {
      const ly = startY + li * lineH;
      const dy = Math.abs(ly - cy);
      const chordW =
        dy < safeInnerR
          ? 2 * Math.sqrt(safeInnerR * safeInnerR - dy * dy) - 34
          : 200;
      return ctx.measureText(line).width <= chordW;
    });

    if (fitsAll) break;
    fontSize -= 2;
  }

  const lineHeight = fontSize * 1.03;
  const totalBlockH = (lines.length - 1) * lineHeight;
  const firstLineY = titleCenterY - totalBlockH / 2;

  ctx.font = `700 ${fontSize}px ${fonts.cormorant}`;
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  // Crisp deep mineral-ink reinforcement so engraved serifs stay razor-sharp under mipmapping
  ctx.strokeStyle = palette.inkTitle;
  ctx.lineWidth = 4.2;
  ctx.fillStyle = palette.inkTitle;
  lines.forEach((line, li) => {
    const ly = firstLineY + li * lineHeight;
    ctx.strokeText(line, cx, ly);
    ctx.fillText(line, cx, ly);
  });

  // 5. Minimal etched botanical leaf-bud divider rule (zero gold!)
  const ruleY = 668;
  ctx.strokeStyle = palette.inlayRingOuter;
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(cx - 128, ruleY);
  ctx.lineTo(cx - 26, ruleY);
  ctx.moveTo(cx + 26, ruleY);
  ctx.lineTo(cx + 128, ruleY);
  ctx.stroke();

  // Crisp centered botanical seed/leaf silhouette
  ctx.fillStyle = palette.inkBotanicalMid;
  ctx.beginPath();
  ctx.moveTo(cx - 18, ruleY);
  ctx.quadraticCurveTo(cx, ruleY - 12, cx + 18, ruleY);
  ctx.quadraticCurveTo(cx, ruleY + 12, cx - 18, ruleY);
  ctx.closePath();
  ctx.fill();

  // 6. Crisp high-contrast Issuer engraving
  const issuerY = 742;
  const issuerDy = Math.abs(issuerY - cy);
  const issuerMaxW =
    2 * Math.sqrt(safeInnerR * safeInnerR - issuerDy * issuerDy) - 26;
  let issuerSize = 60;
  ctx.font = `700 ${issuerSize}px ${fonts.sans}`;
  while (issuerSize > 42 && ctx.measureText(award.issuer).width > issuerMaxW) {
    issuerSize -= 2;
    ctx.font = `700 ${issuerSize}px ${fonts.sans}`;
  }
  ctx.strokeStyle = "rgba(16, 26, 22, 0.32)";
  ctx.lineWidth = 1.4;
  ctx.fillStyle = palette.inkIssuer;
  ctx.strokeText(award.issuer, cx, issuerY);
  ctx.fillText(award.issuer, cx, issuerY);

  // 7. Crisp mineral-ink Year stamp
  const yearY = 838;
  ctx.font = `700 54px ${fonts.mono}`;
  ctx.strokeStyle = "rgba(24, 42, 34, 0.28)";
  ctx.lineWidth = 1.3;
  ctx.fillStyle = palette.inkYear;
  ctx.strokeText(`\u00B7 ${award.year} \u00B7`, cx, yearY);
  ctx.fillText(`\u00B7 ${award.year} \u00B7`, cx, yearY);
}

/**
 * Draws the shared debossed botanical wreath ring used on both the rear stone
 * albedo texture and the rear stone carved relief bump map.
 */
function drawRearBotanicalWreath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  lineWidth: number
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = lineWidth;

  for (const side of [-1, 1]) {
    // Graceful curving botanical wreath arc
    ctx.beginPath();
    if (side === -1) {
      ctx.arc(cx, cy, radius, Math.PI * 0.66, Math.PI * 1.34);
    } else {
      ctx.arc(cx, cy, radius, -Math.PI * 0.34, Math.PI * 0.34);
    }
    ctx.stroke();

    // Paired botanical leaves fanning symmetrically upward along both left & right wreath arcs
    const leafCount = 9;
    for (let i = 0; i < leafCount; i++) {
      const t = i / (leafCount - 1);
      // Both sides sweep smoothly upward from bottom (~7 o'clock / 5 o'clock) to top (~11 o'clock / 1 o'clock)
      const a =
        side === -1
          ? Math.PI * (0.7 + t * 0.6)
          : Math.PI * (0.3 - t * 0.6);
      const lx = cx + Math.cos(a) * radius;
      const ly = cy + Math.sin(a) * radius;
      const tangent = a + (side === -1 ? Math.PI / 2 : -Math.PI / 2);
      const scale = 0.72 + Math.sin(t * Math.PI) * 0.42;

      for (const flank of [-1, 1]) {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(tangent + flank * 0.62);
        const len = 36 * scale;
        const wid = 11 * scale;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.5, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.5, wid, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

/**
 * Supersampled 1024x1024 marbled mineral reverse + matching 512x512 carved relief
 * bump map featuring a debossed botanical wreath and upright Cormorant `D · O` hallmark.
 */
function drawStoneRearFace(
  canvas: HTMLCanvasElement,
  bumpCanvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): void {
  const size = canvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // 1. Render organic marbled mineral stone base matching the 3D outer cabochon body
  const patSize = 512;
  const patCanvas = document.createElement("canvas");
  patCanvas.width = patSize;
  patCanvas.height = patSize;
  const patCtx = patCanvas.getContext("2d");

  const bumpSize = bumpCanvas.width;
  const bCtx = bumpCanvas.getContext("2d");

  if (patCtx) {
    const img = patCtx.createImageData(patSize, patSize);
    const pixels = img.data;
    const bImg = bCtx ? bCtx.createImageData(bumpSize, bumpSize) : null;
    const bPixels = bImg ? bImg.data : null;

    const noise = createSeededNoise(palette.seed + 331);

    for (let y = 0; y < patSize; y++) {
      const ny = (y / patSize - 0.5) * 3.1;
      for (let x = 0; x < patSize; x++) {
        const nx = (x / patSize - 0.5) * 3.1;
        const radial = Math.hypot(nx, ny);
        const bandCoord = (y / patSize) * 0.8 + (x / patSize) * 0.32 + radial * 0.14;
        const sample = sampleMineralSurface(
          palette,
          noise,
          nx,
          ny,
          0.42,
          bandCoord
        );
        const p4 = (y * patSize + x) * 4;
        // Gently brighten the center stone face slightly so the carved `D · O` stays effortlessly legible
        const lift = 1.07 - smoothstep(0.55, 1.55, radial) * 0.14;
        pixels[p4] = clamp(sample.r * lift, 0, 255);
        pixels[p4 + 1] = clamp(sample.g * lift, 0, 255);
        pixels[p4 + 2] = clamp(sample.b * lift, 0, 255);
        pixels[p4 + 3] = 255;

        if (bPixels && patSize === bumpSize) {
          const bh = Math.round(clamp(128 + (sample.h - 0.5) * 44, 96, 162));
          bPixels[p4] = bh;
          bPixels[p4 + 1] = bh;
          bPixels[p4 + 2] = bh;
          bPixels[p4 + 3] = 255;
        }
      }
    }
    patCtx.putImageData(img, 0, 0);
    ctx.drawImage(patCanvas, 0, 0, size, size);

    if (bCtx && bImg) {
      bCtx.putImageData(bImg, 0, 0);
    }
  }

  // Soft radial satin pillow sheen & subtle perimeter stone recess shadow
  const radial = ctx.createRadialGradient(
    cx * 0.85,
    cy * 0.78,
    24,
    cx,
    cy,
    size * 0.53
  );
  radial.addColorStop(0, "rgba(255, 255, 255, 0.22)");
  radial.addColorStop(0.62, "rgba(255, 255, 255, 0.02)");
  radial.addColorStop(1, "rgba(14, 24, 19, 0.28)");
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, size, size);

  // 2. Debossed carved mineral seal rings
  ctx.strokeStyle = palette.rearHighlight;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(cx + 2.5, cy + 2.5, 446, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.rearInk;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 446, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.rearHighlight;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(cx + 1.5, cy + 1.5, 424, 0, Math.PI * 2);
  ctx.stroke();

  // 3. Carved botanical wreath framing the `D · O` hallmark
  drawRearBotanicalWreath(ctx, cx + 2.5, cy + 2.5, 366, palette.rearHighlight, 3.6);
  drawRearBotanicalWreath(ctx, cx, cy, 366, palette.rearInk, 3.8);

  // 4. Engraved central upright Cormorant `D · O` collector stone hallmark
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 176px ${fonts.cormorant}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText("D \u00B7 O", cx + 3, cy + 3.5);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText("D \u00B7 O", cx, cy);

  // Subtle carved botanical seed ornament above and below `D · O`
  for (const oy of [332, 690]) {
    ctx.fillStyle = palette.rearHighlight;
    ctx.beginPath();
    ctx.moveTo(cx - 16 + 2, oy + 2);
    ctx.quadraticCurveTo(cx + 2, oy - 9 + 2, cx + 16 + 2, oy + 2);
    ctx.quadraticCurveTo(cx + 2, oy + 9 + 2, cx - 16 + 2, oy + 2);
    ctx.fill();

    ctx.fillStyle = palette.rearInk;
    ctx.beginPath();
    ctx.moveTo(cx - 16, oy);
    ctx.quadraticCurveTo(cx, oy - 9, cx + 16, oy);
    ctx.quadraticCurveTo(cx, oy + 9, cx - 16, oy);
    ctx.fill();
  }

  // 5. Edition & collector hallmark stamps
  ctx.font = `700 38px ${fonts.mono}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText(`NO. 0${index + 1} / 0${protoAwards.length}`, cx + 1.5, 240);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText(`NO. 0${index + 1} / 0${protoAwards.length}`, cx, 238);

  ctx.font = `700 35px ${fonts.mono}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText(`${award.year} \u00B7 DAVID ORDONEZ`, cx + 1.5, 782);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText(`${award.year} \u00B7 DAVID ORDONEZ`, cx, 780);

  // 6. Paint matching debossed relief grooves onto the rear carved bump map
  if (bCtx) {
    const scale = bumpSize / size;
    bCtx.save();
    bCtx.scale(scale, scale);
    bCtx.filter = "blur(2.5px)";

    bCtx.strokeStyle = "#3A3A3A";
    bCtx.lineWidth = 6.5;
    bCtx.beginPath();
    bCtx.arc(cx, cy, 446, 0, Math.PI * 2);
    bCtx.stroke();

    drawRearBotanicalWreath(bCtx, cx, cy, 366, "#343434", 5.2);

    bCtx.textAlign = "center";
    bCtx.textBaseline = "middle";
    bCtx.fillStyle = "#2C2C2C";
    bCtx.font = `600 176px ${fonts.cormorant}`;
    bCtx.fillText("D \u00B7 O", cx, cy);

    bCtx.font = `700 38px ${fonts.mono}`;
    bCtx.fillText(`NO. 0${index + 1} / 0${protoAwards.length}`, cx, 238);

    bCtx.font = `700 35px ${fonts.mono}`;
    bCtx.fillText(`${award.year} \u00B7 DAVID ORDONEZ`, cx, 780);

    bCtx.restore();
  }
}

export default function AwardsThrowableMedallions() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ArenaController | null>(null);

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [grabbedIndex, setGrabbedIndex] = useState<number | null>(null);
  const [cursorMode, setCursorMode] = useState<"default" | "grab" | "grabbing">(
    "default"
  );

  const activeIndex = grabbedIndex ?? hoveredIndex;

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const stageEl = stageRef.current;
    if (!sectionEl || !stageEl) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;

    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.setAttribute("aria-hidden", "true");
    stageEl.appendChild(canvas);

    // Scene & crisp telephoto perspective camera (minimal edge distortion)
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 3, 0.1, 60);
    camera.position.set(0, 0, 11);
    camera.lookAt(0, 0, 0);

    // Overcast alpine morning daylight PMREM environment
    const envRT = createAlpineDaylightEnvironment(renderer);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.96;

    // Natural alpine daylight lighting rig (overcast sky, gentle morning sun, cool mist fill, moss bounce)
    const hemiLight = new THREE.HemisphereLight(0xf6fafc, 0xc9d7ce, 0.92);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffef8, 1.3);
    keyLight.position.set(5.4, 7.2, 6.8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeaf7, 0.72);
    fillLight.position.set(-6.2, 4.2, 4.4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xeef7f3, 1.38);
    rimLight.position.set(-2.2, 5.4, -6.4);
    scene.add(rimLight);

    const hoverSpot = new THREE.PointLight(0xe8f5ee, 0.0, 8.5, 1.8);
    hoverSpot.position.set(0, 1.6, 2.4);
    scene.add(hoverSpot);

    // Shared high-subdivision sculpted river-stone geometries & auxiliary textures
    const inlayGrainMap = createHonedLimestoneGrainTexture();
    const dewAlphaMap = createDewAlphaTexture();
    const shadowTex = createSoftStoneShadowTexture();
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // 1. Ultra-smooth 128-segment C2-continuous pillowed river-stone cabochon body
    const stoneBodyGeo = createCabochonStoneGeometry();

    // 2. Ultra-smooth 128-segment frosted sea-glass / morning-dew halo sleeve
    const dewHaloGeo = createDewHaloGeometry();

    // 3. Gently pillowed 128-segment circular front & rear stone faces
    const domedInlayGeo = createDomedInlayGeometry(
      INLAY_RADIUS,
      INLAY_EDGE_Z,
      INLAY_APEX_Z,
      10
    );

    // 4. Forgiving circular raycast collider
    const hitDiscGeo = new THREE.CylinderGeometry(
      COIN_RADIUS * 1.07,
      COIN_RADIUS * 1.07,
      0.38,
      48
    );
    hitDiscGeo.rotateX(Math.PI / 2);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    // 5. Floating contact shadow plane behind each stone
    const shadowGeo = new THREE.PlaneGeometry(2.14, 2.14);

    const initialFonts = resolveLoadedFonts();
    const stones: StoneRig[] = [];
    const hitMeshes: THREE.Mesh[] = [];
    const disposableMaterials: THREE.Material[] = [hitMat];

    protoAwards.forEach((award, idx) => {
      const palette = MINERAL_PALETTES[idx % MINERAL_PALETTES.length];
      const root = new THREE.Group();
      const body = new THREE.Group();
      root.add(body);

      // Seamless 360deg procedural mineral PBR maps (Albedo + Tangent-Space Normal + Roughness)
      const {
        albedoTex: stoneAlbedoTex,
        normalTex: stoneNormalTex,
        roughTex: stoneRoughTex,
      } = createMineralStoneMaps(palette, maxAnisotropy);

      // River-polished mineral cabochon outer body (silky translucent jade/slate/agate/travertine)
      const stoneBodyMat = new THREE.MeshPhysicalMaterial({
        map: stoneAlbedoTex,
        normalMap: stoneNormalTex,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughnessMap: stoneRoughTex,
        roughness: palette.baseRoughness,
        metalness: 0.03,
        ior: 1.62,
        reflectivity: 0.65,
        clearcoat: palette.clearcoat,
        clearcoatRoughness: palette.clearcoatRoughness,
        sheen: 0.34,
        sheenRoughness: 0.44,
        sheenColor: new THREE.Color(palette.sheenHex),
        envMapIntensity: 1.32,
        emissive: new THREE.Color(palette.emissiveHex),
        emissiveIntensity: 0,
      });

      // Frosted sea-glass / dew-crystal glaze hugging the curved stone perimeter
      const dewHaloMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(palette.dewTintHex),
        alphaMap: dewAlphaMap,
        transparent: true,
        opacity: 0.22,
        roughness: 0.06,
        metalness: 0.04,
        ior: 1.54,
        reflectivity: 0.94,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        specularIntensity: 0.95,
        specularColor: new THREE.Color(0xf6fbf9),
        iridescence: 0.22,
        iridescenceIOR: 1.38,
        envMapIntensity: 1.85,
        depthWrite: false,
      });

      // Supersampled 1024x1024 honed alabaster/limestone front botanical inlay
      const frontCanvas = document.createElement("canvas");
      frontCanvas.width = 1024;
      frontCanvas.height = 1024;
      drawStoneFrontFace(frontCanvas, award, idx, palette, initialFonts);

      const frontTexture = new THREE.CanvasTexture(frontCanvas);
      frontTexture.colorSpace = THREE.SRGBColorSpace;
      frontTexture.anisotropy = maxAnisotropy;
      frontTexture.minFilter = THREE.LinearMipmapLinearFilter;
      frontTexture.magFilter = THREE.LinearFilter;

      // Calibrated honed-travertine matte reflectance (effortless typography legibility, zero glare blowout)
      const frontFaceMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xc2c2bd),
        map: frontTexture,
        bumpMap: inlayGrainMap,
        bumpScale: 0.0022,
        roughness: 0.86,
        metalness: 0.0,
        clearcoat: 0.05,
        clearcoatRoughness: 0.45,
        specularIntensity: 0.07,
        envMapIntensity: 0.12,
        emissive: new THREE.Color(0xf8faf8),
        emissiveMap: frontTexture,
        emissiveIntensity: 0.0,
      });

      // Supersampled 1024x1024 carved mineral stone `D · O` botanical reverse + relief bump map
      const rearCanvas = document.createElement("canvas");
      rearCanvas.width = 1024;
      rearCanvas.height = 1024;
      const rearBumpCanvas = document.createElement("canvas");
      rearBumpCanvas.width = 512;
      rearBumpCanvas.height = 512;
      drawStoneRearFace(
        rearCanvas,
        rearBumpCanvas,
        award,
        idx,
        palette,
        initialFonts
      );

      const rearTexture = new THREE.CanvasTexture(rearCanvas);
      rearTexture.colorSpace = THREE.SRGBColorSpace;
      rearTexture.anisotropy = maxAnisotropy;
      rearTexture.minFilter = THREE.LinearMipmapLinearFilter;
      rearTexture.magFilter = THREE.LinearFilter;

      const rearBumpTexture = new THREE.CanvasTexture(rearBumpCanvas);
      rearBumpTexture.anisotropy = maxAnisotropy;

      const rearFaceMat = new THREE.MeshPhysicalMaterial({
        map: rearTexture,
        bumpMap: rearBumpTexture,
        bumpScale: 0.014,
        roughness: palette.baseRoughness + 0.08,
        metalness: 0.03,
        ior: 1.6,
        clearcoat: palette.clearcoat * 0.72,
        clearcoatRoughness: palette.clearcoatRoughness + 0.08,
        sheen: 0.24,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color(palette.sheenHex),
        envMapIntensity: 1.08,
        emissive: new THREE.Color(palette.sheenHex),
        emissiveMap: rearTexture,
        emissiveIntensity: 0.04,
      });

      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });

      disposableMaterials.push(
        stoneBodyMat,
        dewHaloMat,
        frontFaceMat,
        rearFaceMat,
        shadowMat
      );

      // Assemble continuous high-poly river-stone cabochon layers
      body.add(new THREE.Mesh(stoneBodyGeo, stoneBodyMat));

      // Gently pillowed front botanical inlay
      const frontFaceMesh = new THREE.Mesh(domedInlayGeo, frontFaceMat);
      body.add(frontFaceMesh);

      // Gently pillowed rear carved `D · O` botanical mineral seal
      const rearFaceMesh = new THREE.Mesh(domedInlayGeo, rearFaceMat);
      rearFaceMesh.rotation.y = Math.PI;
      body.add(rearFaceMesh);

      // Smooth 128-segment frosted sea-glass / dew-crystal perimeter halo sleeve
      const dewHaloMesh = new THREE.Mesh(dewHaloGeo, dewHaloMat);
      dewHaloMesh.renderOrder = 3;
      body.add(dewHaloMesh);

      // Raycast hit proxy
      const hitMesh = new THREE.Mesh(hitDiscGeo, hitMat);
      hitMesh.userData.coinIndex = idx;
      body.add(hitMesh);
      hitMeshes.push(hitMesh);

      // Floating soft contact shadow tracking live (x, y)
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.position.set(0, -0.13, -0.34);
      scene.add(shadowMesh);

      scene.add(root);

      stones.push({
        index: idx,
        palette,
        root,
        body,
        hitMesh,
        stoneBodyMat,
        dewHaloMat,
        frontFaceMat,
        rearFaceMat,
        frontCanvas,
        frontTexture,
        rearCanvas,
        rearTexture,
        rearBumpCanvas,
        rearBumpTexture,
        stoneAlbedoTex,
        stoneNormalTex,
        stoneRoughTex,
        shadowMesh,
        shadowMat,
        homeX: 0,
        homeY: 0,
        phase: idx * 1.52,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        quat: new THREE.Quaternion(),
        angVelX: 0,
        angVelY: 0,
        angVelZ: 0,
        flipActive: false,
        flipProgress: 0,
        flipDuration: 0.78,
        flipDir: 1,
        flipBaseQuat: new THREE.Quaternion(),
        hoverAmount: 0,
        grabAmount: 0,
        tiltX: 0,
        tiltY: 0,
        scale: 1,
      });
    });

    // Reusable scratch vectors & quaternions (zero per-frame heap allocations)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(99, 99);
    const arenaPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const pointerWorld = new THREE.Vector3();
    const tmpAxis = new THREE.Vector3();
    const tmpDeltaQuat = new THREE.Quaternion();
    const tmpTiltEuler = new THREE.Euler(0, 0, 0, "YXZ");
    const tmpTiltQuat = new THREE.Quaternion();
    const tmpFlipQuat = new THREE.Quaternion();
    const tmpNormal = new THREE.Vector3();

    // Arena world bounds (computed dynamically in resize)
    let worldW = 12.6;
    let worldH = 4.2;
    let wallX = 5.2;
    let wallY = 1.05;
    let hasInitializedPositions = false;
    let hasUserDisplaced = false;

    // Interaction state
    let raycastHoverIndex: number | null = null;
    let captionHoverIndex: number | null = null;
    let activeGrabIndex: number | null = null;
    let lastReportedHover: number | null = null;
    let lastReportedGrab: number | null = null;
    let lastCursor: "default" | "grab" | "grabbing" = "default";

    let pointerInside = false;
    let prevPointerWorldX = 0;
    let prevPointerWorldY = 0;
    let prevPointerTime = 0;

    let grabOffsetX = 0;
    let grabOffsetY = 0;
    let grabTargetX = 0;
    let grabTargetY = 0;
    let grabVelX = 0;
    let grabVelY = 0;
    let pointerDownClientX = 0;
    let pointerDownClientY = 0;
    let maxDragTravelPx = 0;
    let velocitySamples: VelocitySample[] = [];
    let flipPolarity = 1;

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isInViewport = true;
    let isTabVisible = !document.hidden;
    let disposed = false;
    let rafId = 0;
    let lastFrameTime = performance.now();
    let elapsed = 0;

    const syncInteractiveState = () => {
      const effectiveHover =
        activeGrabIndex !== null
          ? activeGrabIndex
          : (captionHoverIndex ?? raycastHoverIndex);
      if (effectiveHover !== lastReportedHover) {
        lastReportedHover = effectiveHover;
        setHoveredIndex(effectiveHover);
      }
      if (activeGrabIndex !== lastReportedGrab) {
        lastReportedGrab = activeGrabIndex;
        setGrabbedIndex(activeGrabIndex);
      }
      const nextCursor: "default" | "grab" | "grabbing" =
        activeGrabIndex !== null
          ? "grabbing"
          : raycastHoverIndex !== null
            ? "grab"
            : "default";
      if (nextCursor !== lastCursor) {
        lastCursor = nextCursor;
        setCursorMode(nextCursor);
      }
    };

    const clientToArenaWorld = (
      clientX: number,
      clientY: number,
      out: THREE.Vector3
    ): boolean => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
      pointerNdc.set(nx, ny);
      raycaster.setFromCamera(pointerNdc, camera);
      return raycaster.ray.intersectPlane(arenaPlane, out) !== null;
    };

    const raycastStones = (): number | null => {
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.coinIndex;
        return typeof idx === "number" ? idx : null;
      }
      return null;
    };

    const pushVelocitySample = (x: number, y: number, now: number) => {
      velocitySamples.push({ x, y, t: now });
      const cutoff = now - (VELOCITY_WINDOW_MS + 24);
      while (velocitySamples.length > 2 && velocitySamples[0].t < cutoff) {
        velocitySamples.shift();
      }
    };

    const computeRollingVelocity = (now: number): { vx: number; vy: number } => {
      if (velocitySamples.length < 2) return { vx: 0, vy: 0 };
      const latest = velocitySamples[velocitySamples.length - 1];
      if (now - latest.t > 75) return { vx: 0, vy: 0 };

      let anchor = velocitySamples[0];
      for (let i = velocitySamples.length - 2; i >= 0; i--) {
        anchor = velocitySamples[i];
        if (latest.t - anchor.t >= VELOCITY_WINDOW_MS) break;
      }

      const dtSec = Math.max(0.01, (latest.t - anchor.t) / 1000);
      let vx = (latest.x - anchor.x) / dtSec;
      let vy = (latest.y - anchor.y) / dtSec;

      const speed = Math.hypot(vx, vy);
      if (speed > MAX_THROW_SPEED) {
        const ratio = MAX_THROW_SPEED / speed;
        vx *= ratio;
        vy *= ratio;
      }
      return { vx, vy };
    };

    const startStoneFlip = (idx: number) => {
      const m = stones[idx];
      if (!m) return;
      if (prefersReducedMotion) return;
      m.flipActive = true;
      m.flipProgress = 0;
      m.flipDuration = 0.78;
      m.flipDir = flipPolarity;
      flipPolarity *= -1;
      m.flipBaseQuat.copy(m.quat);
      m.angVelX = 0;
      m.angVelY = 0;
      m.angVelZ = 0;
      m.vx *= 0.25;
      m.vy *= 0.25;
    };

    const resetStonesToHome = () => {
      hasUserDisplaced = false;
      for (let i = 0; i < stones.length; i++) {
        const m = stones[i];
        m.x = m.homeX;
        m.y = m.homeY;
        m.z = 0;
        m.vx = 0;
        m.vy = 0;
        m.vz = 0;
        m.angVelX = 0;
        m.angVelY = 0;
        m.angVelZ = 0;
        m.quat.copy(IDENTITY_QUAT);
        m.flipActive = false;
      }
      if (prefersReducedMotion) renderOnce();
    };

    const resize = () => {
      const rect = stageEl.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      renderer.setSize(width, height, false);
      const aspect = width / height;
      camera.aspect = aspect;

      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2));
      const isCompactGrid = width < 580;

      if (!isCompactGrid) {
        // Target jewel-like ~150-162px apparent stone diameter on desktop
        const targetDiaPx = clamp(height * 0.415, 148, 162);
        const worldHFromDia = (COIN_DIAMETER * height) / targetDiaPx;
        const minWorldW = 4 * COIN_DIAMETER + 1.85;
        const worldHFromMinW = minWorldW / aspect;
        worldH = Math.max(worldHFromDia, worldHFromMinW);
        worldW = worldH * aspect;
      } else {
        // Balanced 2x2 rest layout on narrow mobile screens
        const minWorldW = 2 * COIN_DIAMETER + 1.05;
        const minWorldH = 2 * COIN_DIAMETER + 0.95;
        worldH = Math.max(minWorldH, minWorldW / aspect);
        worldW = worldH * aspect;
      }

      camera.position.z = worldH / 2 / tanHalfFov;
      camera.updateProjectionMatrix();

      wallX = Math.max(0.25, worldW / 2 - COIN_RADIUS - WALL_PADDING);
      wallY = Math.max(0.25, worldH / 2 - COIN_RADIUS - WALL_PADDING);

      if (!isCompactGrid) {
        const usableW = Math.max(COIN_DIAMETER * 3.3, wallX * 2);
        const spacing = clamp(usableW / 3.35, COIN_DIAMETER + 0.16, 2.52);
        const offset = ((stones.length - 1) * spacing) / 2;
        for (let i = 0; i < stones.length; i++) {
          stones[i].homeX = clamp(i * spacing - offset, -wallX, wallX);
          stones[i].homeY = 0;
        }
      } else {
        const colX = Math.min(wallX * 0.56, COIN_RADIUS + 0.24);
        const rowY = Math.min(wallY * 0.56, COIN_RADIUS + 0.2);
        const grid: [number, number][] = [
          [-colX, rowY],
          [colX, rowY],
          [-colX, -rowY],
          [colX, -rowY],
        ];
        for (let i = 0; i < stones.length; i++) {
          stones[i].homeX = grid[i]?.[0] ?? 0;
          stones[i].homeY = grid[i]?.[1] ?? 0;
        }
      }

      if (!hasInitializedPositions || !hasUserDisplaced) {
        hasInitializedPositions = true;
        for (let i = 0; i < stones.length; i++) {
          stones[i].x = stones[i].homeX;
          stones[i].y = stones[i].homeY;
        }
      } else {
        for (let i = 0; i < stones.length; i++) {
          stones[i].x = clamp(stones[i].x, -wallX, wallX);
          stones[i].y = clamp(stones[i].y, -wallY, wallY);
        }
      }
    };

    const stepPhysics = (dt: number) => {
      const subSteps = 2;
      const subDt = dt / subSteps;
      const minStoneDist = COIN_DIAMETER + 0.03;

      for (let s = 0; s < subSteps; s++) {
        // 1. Integrate linear motion, Z spring, and 3D quaternion tumble
        for (let i = 0; i < stones.length; i++) {
          const m = stones[i];

          if (activeGrabIndex === i) {
            const follow = 1 - Math.exp(-30 * subDt);
            const nextX = clamp(grabTargetX, -wallX, wallX);
            const nextY = clamp(grabTargetY, -wallY, wallY);
            m.x += (nextX - m.x) * follow;
            m.y += (nextY - m.y) * follow;
            m.z += (0.42 - m.z) * (1 - Math.exp(-18 * subDt));
            m.vx = 0;
            m.vy = 0;
            m.vz = 0;

            m.quat.slerp(IDENTITY_QUAT, 1 - Math.exp(-10 * subDt));
            m.angVelX *= Math.exp(-12 * subDt);
            m.angVelY *= Math.exp(-12 * subDt);
            m.angVelZ *= Math.exp(-12 * subDt);
            continue;
          }

          m.x += m.vx * subDt;
          m.y += m.vy * subDt;

          const speed = Math.hypot(m.vx, m.vy);
          const dragRate = speed > 0.9 ? 1.48 : 3.2;
          const linDamp = Math.exp(-dragRate * subDt);
          m.vx *= linDamp;
          m.vy *= linDamp;
          if (speed < 0.012) {
            m.vx = 0;
            m.vy = 0;
          }

          // Elastic 4-wall collisions + realistic 3D tumble/spin impulse
          if (m.x < -wallX) {
            m.x = -wallX;
            if (m.vx < 0) {
              m.vx = -m.vx * WALL_RESTITUTION;
              m.angVelY += Math.min(8.5, Math.abs(m.vx) * 0.72);
              m.angVelZ += -m.vy * 0.32;
            }
          } else if (m.x > wallX) {
            m.x = wallX;
            if (m.vx > 0) {
              m.vx = -m.vx * WALL_RESTITUTION;
              m.angVelY -= Math.min(8.5, Math.abs(m.vx) * 0.72);
              m.angVelZ += m.vy * 0.32;
            }
          }

          if (m.y < -wallY) {
            m.y = -wallY;
            if (m.vy < 0) {
              m.vy = -m.vy * WALL_RESTITUTION;
              m.angVelX -= Math.min(8.5, Math.abs(m.vy) * 0.72);
              m.angVelZ += -m.vx * 0.32;
            }
          } else if (m.y > wallY) {
            m.y = wallY;
            if (m.vy > 0) {
              m.vy = -m.vy * WALL_RESTITUTION;
              m.angVelX += Math.min(8.5, Math.abs(m.vy) * 0.72);
              m.angVelZ += m.vx * 0.32;
            }
          }

          // Vertical Z loft spring settling back to arena plane
          const zAccel = -40 * m.z - 9.2 * m.vz;
          m.vz += zAccel * subDt;
          m.z += m.vz * subDt;
          if (Math.abs(m.z) < 0.001 && Math.abs(m.vz) < 0.005) {
            m.z = 0;
            m.vz = 0;
          }

          // Celebratory click 360deg flip or free 3D quaternion tumble + self-righting
          if (m.flipActive) {
            m.flipProgress += subDt / m.flipDuration;
            if (m.flipProgress >= 1) {
              m.flipActive = false;
              m.flipProgress = 0;
              m.quat.copy(IDENTITY_QUAT);
            } else {
              const p = m.flipProgress;
              const eased = 0.5 - 0.5 * Math.cos(Math.PI * Math.pow(p, 0.82));
              const angle = eased * Math.PI * 2 * m.flipDir;
              tmpFlipQuat.setFromAxisAngle(FLIP_AXIS, angle);
              m.quat
                .copy(m.flipBaseQuat)
                .slerp(IDENTITY_QUAT, Math.min(1, p * 2.2));
              m.quat.premultiply(tmpFlipQuat).normalize();
            }
          } else {
            const angSpeed = Math.hypot(m.angVelX, m.angVelY, m.angVelZ);
            if (angSpeed > 0.001) {
              tmpAxis.set(
                m.angVelX / angSpeed,
                m.angVelY / angSpeed,
                m.angVelZ / angSpeed
              );
              tmpDeltaQuat.setFromAxisAngle(tmpAxis, angSpeed * subDt);
              m.quat.premultiply(tmpDeltaQuat).normalize();
            }

            const slowFactor = clamp(1 - speed / 2.4, 0, 1);
            const angDrag = 2.1 + slowFactor * 3.4;
            const angDamp = Math.exp(-angDrag * subDt);
            m.angVelX *= angDamp;
            m.angVelY *= angDamp;
            m.angVelZ *= angDamp;

            if (speed < 2.6 && angSpeed < 5.2) {
              const rightRate = 2.1 + slowFactor * 4.4;
              m.quat.slerp(IDENTITY_QUAT, 1 - Math.exp(-rightRate * subDt));
            }
          }
        }

        // 2. Elastic stone-to-stone collisions (with held-stone batting support)
        for (let i = 0; i < stones.length; i++) {
          for (let j = i + 1; j < stones.length; j++) {
            const a = stones[i];
            const b = stones[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let dist = Math.hypot(dx, dy);

            if (dist >= minStoneDist) continue;

            if (dist < 0.0001) {
              dx = 1;
              dy = 0;
              dist = 1;
            }
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minStoneDist - dist;

            const aGrabbed = activeGrabIndex === i;
            const bGrabbed = activeGrabIndex === j;

            if (aGrabbed && !bGrabbed) {
              b.x = clamp(b.x + nx * overlap, -wallX, wallX);
              b.y = clamp(b.y + ny * overlap, -wallY, wallY);
              const proj = Math.max(0, grabVelX * nx + grabVelY * ny);
              const kick = Math.min(11.5, Math.max(2.2, proj * 1.05));
              b.vx = clamp(b.vx + nx * kick, -MAX_THROW_SPEED, MAX_THROW_SPEED);
              b.vy = clamp(b.vy + ny * kick, -MAX_THROW_SPEED, MAX_THROW_SPEED);
              b.angVelY += nx * kick * 0.72;
              b.angVelX -= ny * kick * 0.72;
              b.angVelZ += (grabVelX * ny - grabVelY * nx) * 0.32;
              hasUserDisplaced = true;
              continue;
            }

            if (bGrabbed && !aGrabbed) {
              a.x = clamp(a.x - nx * overlap, -wallX, wallX);
              a.y = clamp(a.y - ny * overlap, -wallY, wallY);
              const proj = Math.max(0, -(grabVelX * nx + grabVelY * ny));
              const kick = Math.min(11.5, Math.max(2.2, proj * 1.05));
              a.vx = clamp(a.vx - nx * kick, -MAX_THROW_SPEED, MAX_THROW_SPEED);
              a.vy = clamp(a.vy - ny * kick, -MAX_THROW_SPEED, MAX_THROW_SPEED);
              a.angVelY -= nx * kick * 0.72;
              a.angVelX += ny * kick * 0.72;
              a.angVelZ -= (grabVelX * ny - grabVelY * nx) * 0.32;
              hasUserDisplaced = true;
              continue;
            }

            const halfSep = overlap * 0.505;
            a.x = clamp(a.x - nx * halfSep, -wallX, wallX);
            a.y = clamp(a.y - ny * halfSep, -wallY, wallY);
            b.x = clamp(b.x + nx * halfSep, -wallX, wallX);
            b.y = clamp(b.y + ny * halfSep, -wallY, wallY);

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;

            if (velAlongNormal < 0) {
              const impulse = -(1 + COIN_RESTITUTION) * velAlongNormal * 0.5;
              a.vx -= impulse * nx;
              a.vy -= impulse * ny;
              b.vx += impulse * nx;
              b.vy += impulse * ny;

              const tangentVel = rvx * -ny + rvy * nx;
              const impact = Math.min(10, Math.abs(impulse));

              a.angVelY -= nx * impact * 0.85;
              a.angVelX += ny * impact * 0.85;
              b.angVelY += nx * impact * 0.85;
              b.angVelX -= ny * impact * 0.85;

              a.angVelZ += tangentVel * 0.4;
              b.angVelZ -= tangentVel * 0.4;

              if (impact > 1.6) {
                const zPop = Math.min(1.4, impact * 0.12);
                a.vz += zPop;
                b.vz += zPop;
              }
            }
          }
        }
      }
    };

    const updateFrame = (dt: number, staticPose: boolean) => {
      if (!staticPose) {
        elapsed += dt;
        stepPhysics(dt);
      }

      const effectiveHover =
        activeGrabIndex !== null
          ? activeGrabIndex
          : (captionHoverIndex ?? raycastHoverIndex);
      const dampFast = staticPose ? 1 : 1 - Math.exp(-11.0 * dt);
      const dampMed = staticPose ? 1 : 1 - Math.exp(-7.0 * dt);

      // Soft morning-dew raking accent light tracking hovered or held stone
      if (effectiveHover !== null) {
        const target = stones[effectiveHover];
        hoverSpot.position.x +=
          (target.x + 1.15 - hoverSpot.position.x) * dampFast;
        hoverSpot.position.y +=
          (target.y + 1.35 - hoverSpot.position.y) * dampFast;
        hoverSpot.position.z +=
          (target.z + 2.35 - hoverSpot.position.z) * dampFast;
        hoverSpot.intensity += (1.15 - hoverSpot.intensity) * dampFast;
      } else {
        hoverSpot.intensity += (0.0 - hoverSpot.intensity) * dampMed;
      }

      for (let i = 0; i < stones.length; i++) {
        const m = stones[i];
        const isGrabbed = activeGrabIndex === i;
        const isHovered = effectiveHover === i;

        m.hoverAmount += ((isHovered ? 1 : 0) - m.hoverAmount) * dampFast;
        m.grabAmount += ((isGrabbed ? 1 : 0) - m.grabAmount) * dampFast;

        const speed = Math.hypot(m.vx, m.vy);
        const calmWeight = staticPose
          ? 0
          : clamp(1 - speed * 0.7, 0, 1) *
            (1 - m.grabAmount) *
            (m.flipActive ? 0 : 1);

        // Subtle organic micro-bobbing at rest
        const bobY = Math.sin(elapsed * 1.15 + m.phase) * 0.032 * calmWeight;
        const bobTiltY = Math.sin(elapsed * 0.72 + m.phase) * 0.035 * calmWeight;
        const bobTiltX =
          Math.cos(elapsed * 0.85 + m.phase * 1.2) * 0.024 * calmWeight;

        const flipArc = m.flipActive ? Math.sin(m.flipProgress * Math.PI) : 0;
        const flipPopZ = flipArc * 0.56;
        const flipPopY = flipArc * 0.08;

        const hoverLiftZ =
          !isGrabbed && isHovered ? 0.14 * m.hoverAmount : 0;
        const targetScale = isGrabbed ? 1.045 : isHovered ? 1.025 : 1.0;
        m.scale += (targetScale - m.scale) * dampFast;

        let desiredTiltX = bobTiltX;
        let desiredTiltY = bobTiltY;

        if (isGrabbed) {
          desiredTiltY = clamp(grabVelX * 0.048, -0.42, 0.42);
          desiredTiltX = clamp(-grabVelY * 0.048, -0.42, 0.42);
        } else if (isHovered && !m.flipActive && !staticPose) {
          if (raycastHoverIndex === i && pointerInside) {
            const dx = clamp((pointerWorld.x - m.x) / COIN_RADIUS, -1, 1);
            const dy = clamp((pointerWorld.y - m.y) / COIN_RADIUS, -1, 1);
            desiredTiltY = dx * 0.28;
            desiredTiltX = -dy * 0.24;
          } else {
            desiredTiltY = i < 2 ? 0.12 : -0.12;
            desiredTiltX = -0.07;
          }
        }

        m.tiltX += (desiredTiltX - m.tiltX) * dampFast;
        m.tiltY += (desiredTiltY - m.tiltY) * dampFast;

        const visualX = m.x;
        const visualY = m.y + bobY + flipPopY;
        const visualZ = m.z + hoverLiftZ + flipPopZ;

        m.root.position.set(visualX, visualY, visualZ);
        m.root.scale.setScalar(m.scale);

        tmpTiltEuler.set(m.tiltX, m.tiltY, -m.tiltY * 0.06);
        tmpTiltQuat.setFromEuler(tmpTiltEuler);
        m.body.quaternion.copy(tmpTiltQuat).multiply(m.quat);

        // Modulate mineral luster & morning-dew halo brilliance on hover/grab
        const energy = Math.max(m.hoverAmount * 0.85, m.grabAmount);
        m.stoneBodyMat.envMapIntensity = 1.32 + energy * 0.68;
        m.stoneBodyMat.roughness = m.palette.baseRoughness - energy * 0.06;
        m.stoneBodyMat.emissiveIntensity = energy * 0.16;

        m.dewHaloMat.envMapIntensity = 1.85 + energy * 0.9;
        m.dewHaloMat.opacity = 0.22 + energy * 0.14;
        m.frontFaceMat.emissiveIntensity = energy * 0.03;

        // Floating soft contact shadow tracking (x, y), Z lift, and 3D tumble angle
        tmpNormal.set(0, 0, 1).applyQuaternion(m.body.quaternion);
        const faceCos = clamp(Math.abs(tmpNormal.z), 0.26, 1.0);
        const shadowLift = clamp(visualZ, 0, 1.2);

        m.shadowMesh.position.set(
          visualX + 0.055 + shadowLift * 0.07,
          visualY - 0.125 - shadowLift * 0.13,
          -0.34
        );
        const baseScale = (0.94 + shadowLift * 0.14) * m.scale;
        m.shadowMesh.scale.set(
          baseScale * (0.48 + faceCos * 0.52),
          baseScale * (0.68 + faceCos * 0.32),
          1
        );
        m.shadowMat.opacity = clamp(0.72 - shadowLift * 0.24, 0.24, 0.74);
      }
    };

    const renderOnce = () => {
      updateFrame(0.016, prefersReducedMotion);
      renderer.render(scene, camera);
    };

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || !isInViewport || !isTabVisible || prefersReducedMotion) {
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      updateFrame(dt, false);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || !isInViewport || !isTabVisible) return;
      if (prefersReducedMotion) {
        renderOnce();
        return;
      }
      if (!rafId) {
        lastFrameTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    // Re-engrave botanical CanvasTextures once web fonts finish loading
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready
        .then(() => {
          if (disposed) return;
          const loadedFonts = resolveLoadedFonts();
          stones.forEach((m, idx) => {
            drawStoneFrontFace(
              m.frontCanvas,
              protoAwards[idx],
              idx,
              m.palette,
              loadedFonts
            );
            m.frontTexture.needsUpdate = true;
            drawStoneRearFace(
              m.rearCanvas,
              m.rearBumpCanvas,
              protoAwards[idx],
              idx,
              m.palette,
              loadedFonts
            );
            m.rearTexture.needsUpdate = true;
            m.rearBumpTexture.needsUpdate = true;
          });
          renderOnce();
        })
        .catch(() => {
          // Fallback fonts already rendered
        });
    }

    controllerRef.current = {
      setCaptionHover: (index) => {
        captionHoverIndex = index;
        syncInteractiveState();
        if (prefersReducedMotion) renderOnce();
      },
      flipCoin: (index) => {
        startStoneFlip(index);
        if (prefersReducedMotion) renderOnce();
      },
      resetLayout: resetStonesToHome,
    };

    // Pointer Events: hover nudge, raycast grab, rolling-velocity throw, click flip
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      const valid = clientToArenaWorld(e.clientX, e.clientY, pointerWorld);
      if (!valid) return;
      pointerInside = true;

      if (activeGrabIndex !== null) {
        const travel = Math.hypot(
          e.clientX - pointerDownClientX,
          e.clientY - pointerDownClientY
        );
        if (travel > maxDragTravelPx) maxDragTravelPx = travel;

        grabTargetX = clamp(pointerWorld.x - grabOffsetX, -wallX, wallX);
        grabTargetY = clamp(pointerWorld.y - grabOffsetY, -wallY, wallY);

        pushVelocitySample(grabTargetX, grabTargetY, now);
        const vel = computeRollingVelocity(now);
        grabVelX = vel.vx;
        grabVelY = vel.vy;

        if (maxDragTravelPx >= CLICK_THRESHOLD_PX) {
          hasUserDisplaced = true;
        }
        if (prefersReducedMotion) renderOnce();
        return;
      }

      raycastHoverIndex = raycastStones();
      syncInteractiveState();

      // Gentle hover nudge when sweeping briskly past a stone
      if (!prefersReducedMotion && prevPointerTime > 0) {
        const dtSec = (now - prevPointerTime) / 1000;
        if (dtSec > 0.002 && dtSec < 0.12) {
          const pvx = (pointerWorld.x - prevPointerWorldX) / dtSec;
          const pvy = (pointerWorld.y - prevPointerWorldY) / dtSec;
          const pSpeed = Math.hypot(pvx, pvy);

          if (pSpeed > 2.2) {
            const nudgeRange = COIN_RADIUS * 1.65;
            for (let i = 0; i < stones.length; i++) {
              const m = stones[i];
              if (m.flipActive) continue;
              const dx = m.x - pointerWorld.x;
              const dy = m.y - pointerWorld.y;
              const dist = Math.hypot(dx, dy);
              if (dist < nudgeRange && dist > 0.001) {
                const falloff = 1 - dist / nudgeRange;
                const pushStrength = clamp(
                  falloff * falloff * Math.min(pSpeed, 14) * 0.11,
                  0,
                  1.35
                );
                const nx = dx / dist;
                const ny = dy / dist;
                const dirX = pvx / pSpeed;
                const dirY = pvy / pSpeed;

                const impX = (nx * 0.72 + dirX * 0.28) * pushStrength;
                const impY = (ny * 0.72 + dirY * 0.28) * pushStrength;
                m.vx = clamp(m.vx + impX, -MAX_THROW_SPEED, MAX_THROW_SPEED);
                m.vy = clamp(m.vy + impY, -MAX_THROW_SPEED, MAX_THROW_SPEED);
                m.angVelY += impX * 0.75;
                m.angVelX -= impY * 0.75;
                hasUserDisplaced = true;
              }
            }
          }
        }
      }

      prevPointerWorldX = pointerWorld.x;
      prevPointerWorldY = pointerWorld.y;
      prevPointerTime = now;

      if (prefersReducedMotion) renderOnce();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const now = performance.now();
      const valid = clientToArenaWorld(e.clientX, e.clientY, pointerWorld);
      if (!valid) return;
      pointerInside = true;

      raycastHoverIndex = raycastStones();
      if (raycastHoverIndex === null) {
        syncInteractiveState();
        return;
      }

      const idx = raycastHoverIndex;
      const m = stones[idx];
      activeGrabIndex = idx;
      m.flipActive = false;

      grabOffsetX = pointerWorld.x - m.x;
      grabOffsetY = pointerWorld.y - m.y;
      grabTargetX = m.x;
      grabTargetY = m.y;
      grabVelX = 0;
      grabVelY = 0;

      pointerDownClientX = e.clientX;
      pointerDownClientY = e.clientY;
      maxDragTravelPx = 0;
      prevPointerTime = 0;
      velocitySamples = [{ x: m.x, y: m.y, t: now }];

      stageEl.setPointerCapture(e.pointerId);
      syncInteractiveState();
    };

    const finishGrab = (e: PointerEvent, allowClick: boolean) => {
      if (activeGrabIndex === null) return;
      const now = performance.now();
      const idx = activeGrabIndex;
      const m = stones[idx];
      const finalTravel = Math.max(
        maxDragTravelPx,
        Math.hypot(
          e.clientX - pointerDownClientX,
          e.clientY - pointerDownClientY
        )
      );

      activeGrabIndex = null;
      if (stageEl.hasPointerCapture(e.pointerId)) {
        stageEl.releasePointerCapture(e.pointerId);
      }

      if (allowClick && finalTravel < CLICK_THRESHOLD_PX) {
        startStoneFlip(idx);
      } else if (!prefersReducedMotion) {
        const { vx, vy } = computeRollingVelocity(now);
        const speed = Math.hypot(vx, vy);
        m.vx = vx;
        m.vy = vy;
        m.vz = Math.min(1.65, speed * 0.12);

        const torque = grabOffsetX * vy - grabOffsetY * vx;
        m.angVelY = clamp(vx * 0.92, -13, 13);
        m.angVelX = clamp(-vy * 0.92, -13, 13);
        m.angVelZ = clamp((vx - vy) * 0.2 + torque * 1.25, -9, 9);
        if (speed > 0.35) hasUserDisplaced = true;
      }

      velocitySamples = [];
      grabVelX = 0;
      grabVelY = 0;
      prevPointerTime = 0;

      if (clientToArenaWorld(e.clientX, e.clientY, pointerWorld)) {
        raycastHoverIndex = raycastStones();
      } else {
        raycastHoverIndex = null;
      }
      syncInteractiveState();
      if (prefersReducedMotion) renderOnce();
    };

    const onPointerUp = (e: PointerEvent) => finishGrab(e, true);
    const onPointerCancel = (e: PointerEvent) => finishGrab(e, false);

    const onPointerLeave = () => {
      pointerInside = false;
      prevPointerTime = 0;
      if (activeGrabIndex === null) {
        raycastHoverIndex = null;
        pointerNdc.set(99, 99);
        syncInteractiveState();
        if (prefersReducedMotion) renderOnce();
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (!clientToArenaWorld(e.clientX, e.clientY, pointerWorld)) return;
      if (raycastStones() === null) {
        resetStonesToHome();
      }
    };

    stageEl.addEventListener("pointermove", onPointerMove);
    stageEl.addEventListener("pointerdown", onPointerDown);
    stageEl.addEventListener("pointerup", onPointerUp);
    stageEl.addEventListener("pointercancel", onPointerCancel);
    stageEl.addEventListener("pointerleave", onPointerLeave);
    stageEl.addEventListener("dblclick", onDoubleClick);

    const ro = new ResizeObserver(() => {
      resize();
      if (prefersReducedMotion || !rafId) {
        renderOnce();
      }
    });
    ro.observe(stageEl);

    // Pause RAF completely (0% GPU) when offscreen or tab hidden
    const io = new IntersectionObserver(
      (entries) => {
        const nextInView = Boolean(entries[0]?.isIntersecting);
        isInViewport = nextInView;
        if (nextInView) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.01 }
    );
    io.observe(sectionEl);

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible && isInViewport) {
        startLoop();
      } else {
        stopLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      if (prefersReducedMotion) {
        stopLoop();
        resetStonesToHome();
        renderOnce();
      } else if (isInViewport && isTabVisible) {
        startLoop();
      }
    };
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    // Initial sizing & paint
    resize();
    renderOnce();
    startLoop();

    // Exhaustive Three.js & listener cleanup on unmount
    return () => {
      disposed = true;
      controllerRef.current = null;
      stopLoop();

      stageEl.removeEventListener("pointermove", onPointerMove);
      stageEl.removeEventListener("pointerdown", onPointerDown);
      stageEl.removeEventListener("pointerup", onPointerUp);
      stageEl.removeEventListener("pointercancel", onPointerCancel);
      stageEl.removeEventListener("pointerleave", onPointerLeave);
      stageEl.removeEventListener("dblclick", onDoubleClick);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      ro.disconnect();
      io.disconnect();

      stones.forEach((m) => {
        m.frontTexture.dispose();
        m.rearTexture.dispose();
        m.rearBumpTexture.dispose();
        m.stoneAlbedoTex.dispose();
        m.stoneNormalTex.dispose();
        m.stoneRoughTex.dispose();
      });

      stoneBodyGeo.dispose();
      dewHaloGeo.dispose();
      domedInlayGeo.dispose();
      hitDiscGeo.dispose();
      shadowGeo.dispose();

      disposableMaterials.forEach((mat) => mat.dispose());

      inlayGrainMap.dispose();
      dewAlphaMap.dispose();
      shadowTex.dispose();
      envRT.dispose();

      renderer.dispose();
      if (canvas.parentElement === stageEl) {
        stageEl.removeChild(canvas);
      }
    };
  }, []);

  const handleCaptionEnter = useCallback((idx: number) => {
    controllerRef.current?.setCaptionHover(idx);
  }, []);

  const handleCaptionLeave = useCallback(() => {
    controllerRef.current?.setCaptionHover(null);
  }, []);

  const handleCaptionClick = useCallback((idx: number) => {
    controllerRef.current?.flipCoin(idx);
  }, []);

  const activeAward = activeIndex !== null ? protoAwards[activeIndex] : null;

  return (
    <section
      ref={sectionRef}
      aria-label="Recognition — Alpine Mineral & Botanical Stone Talismans"
      className="pointer-events-auto relative w-full bg-transparent text-[#111215]"
    >
      <div className="mx-auto w-full max-w-[1260px] px-6 pt-16 pb-24 md:px-14">
        {/* Clean editorial header row */}
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <h2
            className="text-[clamp(2.2rem,3.9vw,3.35rem)] leading-[0.98] tracking-[-0.025em] text-[#111215]"
            style={{ fontFamily: FONT_HARVEY, fontWeight: 400 }}
          >
            Recognition
          </h2>

          <span
            className="pb-1 text-[10.5px] tracking-[0.2em] text-[#5B5D65] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            GRAB · THROW · CLICK TO FLIP
          </span>
        </div>

        {/* Compact transparent Three.js throwable arena with subtle hairline glass vault */}
        <div className="relative h-[340px] w-full overflow-hidden rounded-[6px] border border-black/10 bg-white/30 md:h-[380px]">
          {/* Subtle overhead daylight sheen & crosshair playground centerlines */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(64% 85% at 50% 0%, rgba(255, 255, 255, 0.45) 0%, rgba(255, 255, 255, 0) 76%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/[0.055]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-black/[0.055]"
          />
          {/* Subtle center reticle & corner registration hairlines */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border border-black/10"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-2.5 left-2.5 h-2.5 w-2.5 border-t border-l border-black/15"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-2.5 right-2.5 h-2.5 w-2.5 border-t border-r border-black/15"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2.5 left-2.5 h-2.5 w-2.5 border-b border-l border-black/15"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 bottom-2.5 h-2.5 w-2.5 border-r border-b border-black/15"
          />

          {/* Interactive transparent WebGL canvas stage */}
          <div
            ref={stageRef}
            role="region"
            aria-label="Interactive 3D alpine mineral recognition stones. Grab and throw to bounce off walls and collide, or click to flip."
            className={`absolute inset-0 select-none touch-none ${
              cursorMode === "grabbing"
                ? "cursor-grabbing"
                : cursorMode === "grab"
                  ? "cursor-grab"
                  : "cursor-default"
            }`}
          />
        </div>

        {/* Quiet 4-column accessible micro-legend synced with hover & grab */}
        <div
          className="mt-4 grid grid-cols-1 border-t border-black/10 sm:grid-cols-2 lg:grid-cols-4"
          role="list"
          aria-label="Recognition index"
        >
          {protoAwards.map((award, idx) => {
            const palette = MINERAL_PALETTES[idx % MINERAL_PALETTES.length];
            const isHighlighted = activeIndex === idx;
            const isGrabbed = grabbedIndex === idx;
            return (
              <div key={award.title} role="listitem">
                <button
                  type="button"
                  onMouseEnter={() => handleCaptionEnter(idx)}
                  onMouseLeave={handleCaptionLeave}
                  onFocus={() => handleCaptionEnter(idx)}
                  onBlur={handleCaptionLeave}
                  onClick={() => handleCaptionClick(idx)}
                  className="group relative flex w-full cursor-pointer flex-col items-start gap-0.5 px-2 py-3 text-left transition-colors duration-200 focus-visible:outline-none sm:px-3"
                >
                  {/* Mineral-moss / glacier-slate active top rule (ZERO gold) */}
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 -top-px h-[2px] transition-opacity duration-200 ${
                      isHighlighted ? "opacity-100" : "opacity-0"
                    }`}
                    style={{ backgroundColor: palette.legendBarHex }}
                  />

                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="inline-block h-1.5 w-1.5 rounded-full transition-transform duration-200"
                        style={{
                          backgroundColor: palette.legendDotHex,
                          transform: isHighlighted ? "scale(1.25)" : "scale(1)",
                        }}
                      />
                      <span
                        className="text-[10.5px] tracking-[0.18em] uppercase tabular-nums transition-colors duration-200"
                        style={{
                          fontFamily: FONT_MONO,
                          color: isHighlighted ? palette.legendTextHex : "#6E7078",
                        }}
                      >
                        {award.year}
                      </span>
                    </span>
                    <span
                      className={`text-[9.5px] tracking-[0.16em] uppercase transition-opacity duration-200 ${
                        isGrabbed || isHighlighted ? "opacity-100" : "opacity-0"
                      }`}
                      style={{
                        fontFamily: FONT_MONO,
                        color: isGrabbed ? palette.legendTextHex : "#6E7078",
                      }}
                    >
                      {isGrabbed ? "Held" : "Flip"}
                    </span>
                  </div>

                  <p
                    className={`text-[13.5px] leading-snug tracking-[-0.01em] transition-colors duration-200 ${
                      isHighlighted ? "text-[#111215]" : "text-[#2A2C32]"
                    }`}
                    style={{ fontFamily: FONT_SANS, fontWeight: 500 }}
                  >
                    {award.title}
                  </p>

                  <p
                    className={`text-[11.5px] leading-snug transition-colors duration-200 ${
                      isHighlighted ? "text-[#494B53]" : "text-[#6E7078]"
                    }`}
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {award.issuer}
                  </p>
                </button>
              </div>
            );
          })}
        </div>

        {/* Live polite caption readout for screen readers */}
        <p className="sr-only" aria-live="polite">
          {activeAward
            ? `${activeAward.year} · ${activeAward.title} · ${activeAward.issuer}`
            : "Four throwable alpine mineral recognition stones."}
        </p>
      </div>
    </section>
  );
}
