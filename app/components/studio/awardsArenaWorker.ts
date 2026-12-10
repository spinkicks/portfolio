/// <reference lib="webworker" />

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  synthesizeLimestoneGrain,
  synthesizeStoneMineralAssets,
  type AwardsMineralWorkerIn,
  type AwardsMineralWorkerOut,
  type LimestoneGrainPayload,
  type MineralPattern,
  type MineralWorkerSpec,
  type RGB,
  type StoneMineralPayload,
} from "./awardsMineralWorker";

export type { MineralPattern, RGB };

export type CursorMode = "default" | "grab" | "grabbing";

export type MineralPalette = {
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
};

export type AwardsArenaWorkerIn =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      width: number;
      height: number;
      dpr: number;
      reducedMotion: boolean;
      visible: boolean;
      palettes: MineralPalette[];
      useExternalMineralWorker?: boolean;
    }
  | {
      type: "resize";
      width: number;
      height: number;
      dpr: number;
    }
  | {
      type: "setVisible";
      visible: boolean;
    }
  | {
      type: "setReducedMotion";
      reducedMotion: boolean;
    }
  | {
      type: "frontInlay";
      index: number;
      bitmap: ImageBitmap;
    }
  | {
      type: "rearOverlay";
      index: number;
      albedoOverlay: ImageBitmap;
      bumpOverlay: ImageBitmap;
    }
  | ({
      type: "limestoneGrain";
    } & LimestoneGrainPayload)
  | ({
      type: "stoneMineral";
    } & StoneMineralPayload)
  | {
      type: "mineralDone";
    }
  | {
      type: "fallbackMineralSynthesis";
    }
  | {
      type: "pointerenter";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      timeMs: number;
    }
  | {
      type: "pointermove";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      timeMs: number;
    }
  | {
      type: "pointerdown";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      pointerId: number;
      timeMs: number;
    }
  | {
      type: "pointerup";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      allowClick: boolean;
      timeMs: number;
    }
  | {
      type: "pointerleave";
    }
  | {
      type: "dblclick";
      nx: number;
      ny: number;
    }
  | {
      type: "dispose";
    };

export type AwardsArenaWorkerOut =
  | {
      type: "interactiveState";
      activeIndex: number | null;
      cursorMode: CursorMode;
    }
  | {
      type: "grabState";
      grabbing: boolean;
      pointerId: number;
    }
  | {
      type: "initError";
    };

export type ArenaSurfaceSource = ImageBitmap | HTMLCanvasElement;

export interface AwardsArenaEngine {
  resize: (width: number, height: number, dpr: number) => void;
  setVisible: (visible: boolean) => void;
  setReducedMotion: (reducedMotion: boolean) => void;
  applyFrontInlay: (index: number, source: ArenaSurfaceSource) => void;
  applyRearOverlay: (
    index: number,
    albedoOverlay: ArenaSurfaceSource,
    bumpOverlay: ArenaSurfaceSource
  ) => void;
  applyExternalLimestoneGrain: (payload: LimestoneGrainPayload) => void;
  applyExternalStoneMineral: (payload: StoneMineralPayload) => void;
  finishExternalMineralSynthesis: () => void;
  fallbackToLocalMineralSynthesis: () => void;
  onPointerEnter: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    timeMs: number
  ) => void;
  onPointerMove: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    timeMs: number
  ) => void;
  onPointerDown: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    pointerId: number,
    timeMs: number
  ) => void;
  onPointerUp: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    allowClick: boolean,
    timeMs: number
  ) => void;
  onPointerLeave: () => void;
  onDoubleClick: (nx: number, ny: number) => void;
  dispose: () => void;
}

export interface CreateAwardsArenaOptions {
  mode: "worker" | "main";
  canvas: OffscreenCanvas | HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  reducedMotion: boolean;
  visible: boolean;
  palettes: MineralPalette[];
  useExternalMineralWorker?: boolean;
  onInteractiveState: (activeIndex: number | null, cursorMode: CursorMode) => void;
  onGrabState: (grabbing: boolean, pointerId: number) => void;
  isCancelled?: () => boolean;
}

// Compact circular stone cabochon geometry & physics constants (world units)
const COIN_RADIUS = 0.88;
const COIN_DIAMETER = COIN_RADIUS * 2;
const INLAY_RADIUS = 0.696;
const INLAY_EDGE_Z = 0.118;
const INLAY_APEX_Z = 0.14;

// Refined high-craft geometry: 72 radial segments (~6.8px chord at 156px dia) + 32 Bezier profile segments
// Slashes rendered triangles ~2.7x (94,216 -> 34,568) with mathematically identical smooth circular silhouettes
const STONE_SEGMENTS = 72;
const MAX_RENDER_DPR = 1.5;

const WALL_PADDING = 0.22;
const WALL_RESTITUTION = 0.78;
const COIN_RESTITUTION = 0.86;
const MAX_THROW_SPEED = 15.5;
const CLICK_THRESHOLD_PX = 5;
const VELOCITY_WINDOW_MS = 48;
const CAMERA_FOV = 22;
const POINTER_IDLE_SLEEP_MS = 1500;
const STALE_RAF_TIMEOUT_MS = 250;

const IDENTITY_QUAT = new THREE.Quaternion();
const FLIP_AXIS = new THREE.Vector3(0.14, 1, 0.06).normalize();

type VelocitySample = {
  x: number;
  y: number;
  t: number;
};

type Canvas2DLike = OffscreenCanvas | HTMLCanvasElement;
type Context2DLike =
  | OffscreenCanvasRenderingContext2D
  | CanvasRenderingContext2D;

type StoneRig = {
  index: number;
  palette: MineralPalette;
  root: THREE.Group;
  body: THREE.Group;
  frontFaceMesh: THREE.Mesh;
  rearFaceMesh: THREE.Mesh;
  hitMesh: THREE.Mesh;
  stoneBodyMat: THREE.MeshPhysicalMaterial;
  dewHaloMat: THREE.MeshPhysicalMaterial;
  frontFaceMat: THREE.MeshPhysicalMaterial;
  rearFaceMat: THREE.MeshPhysicalMaterial;
  frontTexture: THREE.Texture;
  frontBitmap: ImageBitmap | null;
  rearCanvas: Canvas2DLike | null;
  rearTexture: THREE.Texture;
  rearBumpCanvas: Canvas2DLike | null;
  rearBumpTexture: THREE.Texture;
  rearBaseData: ImageData | null;
  rearBumpBaseData: ImageData | null;
  rearAlbedoOverlay: ArenaSurfaceSource | null;
  rearBumpOverlay: ArenaSurfaceSource | null;
  rearCompositedFinal: boolean;
  stoneAlbedoTex: THREE.DataTexture;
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

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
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

function parseHexRGB(hex: string): RGB {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [242, 240, 232];
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) return [242, 240, 232];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function closeIfBitmap(source: ArenaSurfaceSource | null): void {
  if (
    source &&
    typeof ImageBitmap !== "undefined" &&
    source instanceof ImageBitmap
  ) {
    source.close();
  }
}

function isBitmapSource(source: ArenaSurfaceSource): source is ImageBitmap {
  return typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap;
}

function create2DSurface(
  width: number,
  height: number,
  mode: "worker" | "main"
): Canvas2DLike | null {
  if (mode === "worker") {
    if (typeof OffscreenCanvas === "undefined") return null;
    try {
      const c = new OffscreenCanvas(width, height);
      return c.getContext("2d") ? c : null;
    } catch {
      return null;
    }
  }
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function get2DContext(surface: Canvas2DLike | null): Context2DLike | null {
  if (!surface) return null;
  return surface.getContext("2d") as Context2DLike | null;
}

/**
 * Tiny 2x2 placeholder DataTexture so PBR shaders compile immediately upfront
 * with zero shader recompilation when mineral maps or engraved inlays swap in.
 */
function createSolidDataTexture(
  r: number,
  g: number,
  b: number,
  srgb: boolean,
  maxAnisotropy: number
): THREE.DataTexture {
  const data = new Uint8Array([
    r, g, b, 255,
    r, g, b, 255,
    r, g, b, 255,
    r, g, b, 255,
  ]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Zero-copy DataTexture wrapper around a synthesized RGBA ArrayBuffer.
 */
function createDataTextureFromBuffer(
  buffer: ArrayBuffer,
  width: number,
  height: number,
  options: {
    srgb?: boolean;
    wrapS: THREE.Wrapping;
    wrapT: THREE.Wrapping;
    maxAnisotropy: number;
  }
): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    new Uint8Array(buffer),
    width,
    height,
    THREE.RGBAFormat
  );
  if (options.srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = options.wrapS;
  tex.wrapT = options.wrapT;
  tex.anisotropy = options.maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pure DataTexture vertical cosine alpha ramp (zero DOM) so the frosted sea-glass /
 * dew-crystal halo feathers invisibly onto curved stone shoulders with zero seam edge.
 */
function createDewAlphaTexture(): THREE.DataTexture {
  const w = 16;
  const h = 256;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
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
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pure DataTexture soft studio floating contact shadow disc placed behind each stone
 * (matches the exact 4-stop radial gradient with zero DOM canvas overhead).
 */
function createSoftStoneShadowTexture(): THREE.DataTexture {
  const size = 256;
  const half = size / 2;
  const rInner = 14;
  const rOuter = half * 0.94;
  const rSpan = rOuter - rInner;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const dy = y + 0.5 - half;
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - half;
      const dist = Math.hypot(dx, dy);
      let r = 25;
      let g = 34;
      let b = 29;
      let a = 0;

      if (dist <= rInner) {
        r = 18;
        g = 28;
        b = 24;
        a = 0.24;
      } else if (dist < rOuter) {
        const t = (dist - rInner) / rSpan;
        if (t < 0.46) {
          const u = t / 0.46;
          r = 18 + (22 - 18) * u;
          g = 28 + (32 - 28) * u;
          b = 24 + (27 - 24) * u;
          a = 0.24 + (0.14 - 0.24) * u;
        } else if (t < 0.76) {
          const u = (t - 0.46) / 0.3;
          r = 22 + (25 - 22) * u;
          g = 32 + (34 - 32) * u;
          b = 27 + (29 - 27) * u;
          a = 0.14 + (0.045 - 0.14) * u;
        } else {
          const u = (t - 0.76) / 0.24;
          r = 25;
          g = 34;
          b = 29;
          a = 0.045 * (1 - u);
        }
      }

      const p = (rowOff + x) * 4;
      data[p] = Math.round(r);
      data[p + 1] = Math.round(g);
      data[p + 2] = Math.round(b);
      data[p + 3] = Math.round(clamp(a * 255, 0, 255));
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Smooth 72-segment pillowed river-stone cabochon body built from
 * C2-continuous cubic Bezier curves (32 smooth profile segments, zero hard chamfers).
 */
function createCabochonStoneGeometry(): THREE.LatheGeometry {
  const halfProfile: [number, number][] = [];

  // Segment 1 (front outer belly -> glossy pillowed shoulder crest), 10 smooth samples
  const bellySteps = 10;
  for (let i = 0; i <= bellySteps; i++) {
    const t = i / bellySteps;
    const r = cubicBezier(0.866, 0.866, 0.822, 0.752, t);
    const y = cubicBezier(0.0, 0.099, 0.148, 0.148, t);
    halfProfile.push([r, y]);
  }

  // Segment 2 (shoulder crest -> softly carved stone cradle nesting the domed inlay), 6 samples
  const cradleSteps = 6;
  for (let i = 1; i <= cradleSteps; i++) {
    const t = i / cradleSteps;
    const r = cubicBezier(0.752, 0.718, 0.704, 0.674, t);
    const y = cubicBezier(0.148, 0.148, 0.123, 0.111, t);
    halfProfile.push([r, y]);
  }

  // Mirror full continuous profile (32 segments): back cradle -> back shoulder -> equator -> front shoulder -> front cradle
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
 * Smooth 72-segment frosted sea-glass / morning-dew glaze sleeve hugging
 * tightly around the outer curved perimeter of the pillowed river stone (16 C2 steps).
 */
function createDewHaloGeometry(): THREE.LatheGeometry {
  const halfPts: [number, number][] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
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
 * Gently pillowed 72-segment circular inlay cap facing +Z with exact planar
 * circular UVs and analytic smooth vertex normals (zero polar pinch or distortion).
 */
function createDomedInlayGeometry(
  radius: number,
  edgeZ: number,
  apexZ: number,
  radialRings = 6
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const rise = apexZ - edgeZ;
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

  const morningKeyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.05, 2.08, 2.04),
    side: THREE.DoubleSide,
  });
  const morningKey = new THREE.Mesh(softboxGeo, morningKeyMat);
  morningKey.position.set(8.5, 10.5, 8.2);
  morningKey.scale.set(10.0, 7.0, 1);
  morningKey.lookAt(0, 0, 0);
  envScene.add(morningKey);

  const coolSkyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.68, 1.9, 2.15),
    side: THREE.DoubleSide,
  });
  const coolSky = new THREE.Mesh(softboxGeo, coolSkyMat);
  coolSky.position.set(-10.2, 8.2, 6.0);
  coolSky.scale.set(9.5, 8.0, 1);
  coolSky.lookAt(0, 0, 0);
  envScene.add(coolSky);

  const zenithMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.15, 2.22, 2.2),
    side: THREE.DoubleSide,
  });
  const zenith = new THREE.Mesh(softboxGeo, zenithMat);
  zenith.position.set(0, 14.0, 3.0);
  zenith.scale.set(17, 4.4, 1);
  zenith.lookAt(0, 0, 0);
  envScene.add(zenith);

  const mossBounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.62, 0.74, 0.68),
    side: THREE.DoubleSide,
  });
  const mossBounce = new THREE.Mesh(softboxGeo, mossBounceMat);
  mossBounce.position.set(0, -8.5, 5.2);
  mossBounce.scale.set(16, 6.0, 1);
  mossBounce.lookAt(0, 0, 0);
  envScene.add(mossBounce);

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
 * Composites a stone's marbled mineral rear base + satin radial pillow sheen +
 * main-thread-rendered typography/botanical-wreath overlay (and matching relief bump map).
 */
function compositeStoneRearFace(
  m: StoneRig,
  stagingSurface: Canvas2DLike | null
): void {
  const ctx = get2DContext(m.rearCanvas);
  if (ctx && m.rearCanvas) {
    const size = m.rearCanvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const palette = m.palette;

    if (m.rearBaseData && stagingSurface) {
      const stageCtx = get2DContext(stagingSurface);
      if (stageCtx) {
        stageCtx.putImageData(m.rearBaseData, 0, 0);
        ctx.drawImage(stagingSurface, 0, 0, size, size);
      }
    } else {
      const fallbackGrad = ctx.createRadialGradient(
        cx * 0.9,
        cy * 0.85,
        size * 0.06,
        cx,
        cy,
        size * 0.56
      );
      fallbackGrad.addColorStop(
        0,
        `rgb(${palette.stoneHighlight[0]}, ${palette.stoneHighlight[1]}, ${palette.stoneHighlight[2]})`
      );
      fallbackGrad.addColorStop(
        0.55,
        `rgb(${palette.stoneBase[0]}, ${palette.stoneBase[1]}, ${palette.stoneBase[2]})`
      );
      fallbackGrad.addColorStop(
        1,
        `rgb(${palette.stoneDeep[0]}, ${palette.stoneDeep[1]}, ${palette.stoneDeep[2]})`
      );
      ctx.fillStyle = fallbackGrad;
      ctx.fillRect(0, 0, size, size);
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

    if (m.rearAlbedoOverlay) {
      ctx.drawImage(m.rearAlbedoOverlay, 0, 0, size, size);
    }

    m.rearTexture.needsUpdate = true;
  }

  const bCtx = get2DContext(m.rearBumpCanvas);
  if (bCtx && m.rearBumpCanvas) {
    const bumpSize = m.rearBumpCanvas.width;
    if (m.rearBumpBaseData) {
      bCtx.putImageData(m.rearBumpBaseData, 0, 0);
    } else {
      bCtx.fillStyle = "#808080";
      bCtx.fillRect(0, 0, bumpSize, bumpSize);
    }

    if (m.rearBumpOverlay) {
      bCtx.drawImage(m.rearBumpOverlay, 0, 0, bumpSize, bumpSize);
    }

    m.rearBumpTexture.needsUpdate = true;
  }

  // Once both mineral base AND typography overlay have been composited, free intermediate buffers
  if (m.rearBaseData && m.rearAlbedoOverlay) {
    m.rearCompositedFinal = true;
    closeIfBitmap(m.rearAlbedoOverlay);
    closeIfBitmap(m.rearBumpOverlay);
    m.rearAlbedoOverlay = null;
    m.rearBumpOverlay = null;
    m.rearBaseData = null;
    m.rearBumpBaseData = null;
  }
}

function yieldMainFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Unified high-craft 3D Recognition Stones engine.
 * - `mode: "worker"`: runs 100% off the main thread on an OffscreenCanvas (synchronous init inside worker).
 * - `mode: "main"`: graceful fallback using RAF-yielded chunked setup + `await renderer.compileAsync(...)`.
 */
export async function createAwardsArenaEngine(
  options: CreateAwardsArenaOptions
): Promise<AwardsArenaEngine | null> {
  const {
    mode,
    canvas,
    palettes,
    onInteractiveState,
    onGrabState,
    isCancelled,
  } = options;

  const isAborted = () => Boolean(isCancelled && isCancelled());

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas as HTMLCanvasElement,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch {
    return null;
  }

  if (isAborted()) {
    renderer.dispose();
    return null;
  }

  const clampedDpr = Math.min(options.dpr || 1, MAX_RENDER_DPR);
  renderer.setPixelRatio(clampedDpr);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 3, 0.1, 60);
  camera.position.set(0, 0, 11);
  camera.lookAt(0, 0, 0);

  // Natural alpine daylight lighting rig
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

  if (mode === "main") {
    await yieldMainFrame();
    if (isAborted()) {
      renderer.dispose();
      return null;
    }
  }

  // Overcast alpine morning daylight PMREM environment
  const envRT = createAlpineDaylightEnvironment(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.96;

  if (mode === "main") {
    await yieldMainFrame();
    if (isAborted()) {
      envRT.dispose();
      renderer.dispose();
      return null;
    }
  }

  const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  let inlayGrainMap = createSolidDataTexture(128, 128, 128, false, maxAnisotropy);
  inlayGrainMap.wrapT = THREE.RepeatWrapping;

  const dewAlphaMap = createDewAlphaTexture();
  const shadowTex = createSoftStoneShadowTexture();
  const rearStagingSurface = create2DSurface(512, 512, mode);

  // 1. Refined 72-segment C2-continuous pillowed river-stone cabochon body (32 Bezier profile segments)
  const stoneBodyGeo = createCabochonStoneGeometry();

  // 2. Refined 72-segment frosted sea-glass / morning-dew halo sleeve
  const dewHaloGeo = createDewHaloGeometry();

  // 3. Gently pillowed 72-segment circular front & rear stone faces with exact analytic normals
  const domedInlayGeo = createDomedInlayGeometry(
    INLAY_RADIUS,
    INLAY_EDGE_Z,
    INLAY_APEX_Z,
    6
  );

  // 4. Forgiving circular raycast collider
  const hitDiscGeo = new THREE.CylinderGeometry(
    COIN_RADIUS * 1.07,
    COIN_RADIUS * 1.07,
    0.38,
    32
  );
  hitDiscGeo.rotateX(Math.PI / 2);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  // 5. Floating contact shadow plane behind each stone
  const shadowGeo = new THREE.PlaneGeometry(2.14, 2.14);

  const stones: StoneRig[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const disposableMaterials: THREE.Material[] = [hitMat];

  palettes.forEach((palette, idx) => {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const stoneAlbedoTex = createSolidDataTexture(
      palette.stoneBase[0],
      palette.stoneBase[1],
      palette.stoneBase[2],
      true,
      maxAnisotropy
    );
    const stoneNormalTex = createSolidDataTexture(
      128,
      128,
      255,
      false,
      maxAnisotropy
    );
    const roughByte = Math.round(palette.baseRoughness * 255);
    const stoneRoughTex = createSolidDataTexture(
      roughByte,
      roughByte,
      roughByte,
      false,
      maxAnisotropy
    );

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

    // Warm honed-limestone placeholder -> swapped zero-copy with main-thread engraved ImageBitmap
    const [ir, ig, ib] = parseHexRGB(palette.inlayMid);
    const frontTexture: THREE.Texture = createSolidDataTexture(
      ir,
      ig,
      ib,
      true,
      maxAnisotropy
    );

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

    // 1024x1024 marbled mineral reverse + 512x512 carved relief bump composited in-engine
    const rearCanvas = create2DSurface(1024, 1024, mode);
    const rearBumpCanvas = create2DSurface(512, 512, mode);

    const rearTexture: THREE.Texture = rearCanvas
      ? new THREE.CanvasTexture(rearCanvas as HTMLCanvasElement)
      : createSolidDataTexture(
          palette.stoneBase[0],
          palette.stoneBase[1],
          palette.stoneBase[2],
          true,
          maxAnisotropy
        );
    rearTexture.colorSpace = THREE.SRGBColorSpace;
    rearTexture.anisotropy = maxAnisotropy;
    rearTexture.minFilter = THREE.LinearMipmapLinearFilter;
    rearTexture.magFilter = THREE.LinearFilter;

    const rearBumpTexture: THREE.Texture = rearBumpCanvas
      ? new THREE.CanvasTexture(rearBumpCanvas as HTMLCanvasElement)
      : createSolidDataTexture(128, 128, 128, false, maxAnisotropy);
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

    body.add(new THREE.Mesh(stoneBodyGeo, stoneBodyMat));

    const frontFaceMesh = new THREE.Mesh(domedInlayGeo, frontFaceMat);
    body.add(frontFaceMesh);

    const rearFaceMesh = new THREE.Mesh(domedInlayGeo, rearFaceMat);
    rearFaceMesh.rotation.y = Math.PI;
    body.add(rearFaceMesh);

    const dewHaloMesh = new THREE.Mesh(dewHaloGeo, dewHaloMat);
    dewHaloMesh.renderOrder = 3;
    body.add(dewHaloMesh);

    const hitMesh = new THREE.Mesh(hitDiscGeo, hitMat);
    hitMesh.userData.coinIndex = idx;
    body.add(hitMesh);
    hitMeshes.push(hitMesh);

    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.set(0, -0.13, -0.34);
    scene.add(shadowMesh);

    scene.add(root);

    const stoneRig: StoneRig = {
      index: idx,
      palette,
      root,
      body,
      frontFaceMesh,
      rearFaceMesh,
      hitMesh,
      stoneBodyMat,
      dewHaloMat,
      frontFaceMat,
      rearFaceMat,
      frontTexture,
      frontBitmap: null,
      rearCanvas,
      rearTexture,
      rearBumpCanvas,
      rearBumpTexture,
      rearBaseData: null,
      rearBumpBaseData: null,
      rearAlbedoOverlay: null,
      rearBumpOverlay: null,
      rearCompositedFinal: false,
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
    };

    // Paint initial gradient fallback onto rear canvases before compile
    compositeStoneRearFace(stoneRig, rearStagingSurface);
    stones.push(stoneRig);
  });

  // Reusable scratch vectors, quaternions, raycaster & intersection buffer (zero per-frame GC)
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
  const tmpIntersections: THREE.Intersection[] = [];
  const rollingVelOut = { vx: 0, vy: 0 };

  let disposed = false;
  let isVisible = options.visible;
  let prefersReducedMotion = options.reducedMotion;

  let worldW = 13.8;
  let worldH = 3.9;
  let wallX = 5.8;
  let wallY = 0.85;
  let hasInitializedPositions = false;
  let hasUserDisplaced = false;

  let raycastHoverIndex: number | null = null;
  let activeGrabIndex: number | null = null;
  let lastReportedActive: number | null = null;
  let lastCursor: CursorMode = "default";

  let pointerInside = false;
  let lastPointerActivityMs = -Infinity;
  let prevPointerWorldX = 0;
  let prevPointerWorldY = 0;
  let prevPointerEventMs = 0;

  let grabOffsetX = 0;
  let grabOffsetY = 0;
  let grabTargetX = 0;
  let grabTargetY = 0;
  let grabVelX = 0;
  let grabVelY = 0;
  let pointerDownClientX = 0;
  let pointerDownClientY = 0;
  let maxDragTravelPx = 0;
  const velocitySamples: VelocitySample[] = [];
  let flipPolarity = 1;

  let rafId = 0;
  let rafScheduledAtMs = 0;
  let lastFrameTime = performance.now();
  let elapsed = 0;
  let ambientEnvelope = 0;
  let contextLost = false;

  let synthTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackMineralWorker: Worker | null = null;
  let localSynthesisStarted = false;
  let synthesisCompleted = false;
  const frontInlaysApplied = new Uint8Array(stones.length);
  let frontInlaysCount = 0;
  let warmupRendered = false;

  const scheduleRaf = (cb: (time: number) => void): number => {
    if (mode === "worker") {
      return (self as unknown as DedicatedWorkerGlobalScope).requestAnimationFrame(cb);
    }
    return window.requestAnimationFrame(cb);
  };

  const cancelRaf = (id: number): void => {
    if (mode === "worker") {
      (self as unknown as DedicatedWorkerGlobalScope).cancelAnimationFrame(id);
    } else {
      window.cancelAnimationFrame(id);
    }
  };

  const syncInteractiveState = () => {
    const effectiveActive =
      activeGrabIndex !== null ? activeGrabIndex : raycastHoverIndex;
    const nextCursor: CursorMode =
      activeGrabIndex !== null
        ? "grabbing"
        : raycastHoverIndex !== null
          ? "grab"
          : "default";

    if (effectiveActive !== lastReportedActive || nextCursor !== lastCursor) {
      lastReportedActive = effectiveActive;
      lastCursor = nextCursor;
      onInteractiveState(effectiveActive, nextCursor);
    }
  };

  const ndcToArenaWorld = (
    nx: number,
    ny: number,
    out: THREE.Vector3
  ): boolean => {
    pointerNdc.set(nx, ny);
    raycaster.setFromCamera(pointerNdc, camera);
    return raycaster.ray.intersectPlane(arenaPlane, out) !== null;
  };

  const raycastStones = (): number | null => {
    tmpIntersections.length = 0;
    raycaster.setFromCamera(pointerNdc, camera);
    raycaster.intersectObjects(hitMeshes, false, tmpIntersections);
    if (tmpIntersections.length > 0) {
      const idx = tmpIntersections[0].object.userData.coinIndex;
      return typeof idx === "number" ? idx : null;
    }
    return null;
  };

  const pushVelocitySample = (x: number, y: number, eventMs: number) => {
    velocitySamples.push({ x, y, t: eventMs });
    const cutoff = eventMs - (VELOCITY_WINDOW_MS + 24);
    while (velocitySamples.length > 2 && velocitySamples[0].t < cutoff) {
      velocitySamples.shift();
    }
  };

  const computeRollingVelocity = (
    eventMs: number
  ): { vx: number; vy: number } => {
    if (velocitySamples.length < 2) {
      rollingVelOut.vx = 0;
      rollingVelOut.vy = 0;
      return rollingVelOut;
    }
    const latest = velocitySamples[velocitySamples.length - 1];
    if (eventMs - latest.t > 75) {
      rollingVelOut.vx = 0;
      rollingVelOut.vy = 0;
      return rollingVelOut;
    }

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
    rollingVelOut.vx = vx;
    rollingVelOut.vy = vy;
    return rollingVelOut;
  };

  const applyResize = (width: number, height: number, dpr: number) => {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    renderer.setPixelRatio(Math.min(dpr || 1, MAX_RENDER_DPR));
    renderer.setSize(w, h, false);

    const aspect = w / h;
    camera.aspect = aspect;

    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2));
    const isCompactGrid = w < 580;

    if (!isCompactGrid) {
      // Calibrated jewel-like ~150-160px apparent stone diameter across borderless 310/340px stage
      const targetDiaPx = clamp(h * 0.45, 148, 160);
      const worldHFromDia = (COIN_DIAMETER * h) / targetDiaPx;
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
    camera.updateMatrixWorld();

    wallX = Math.max(0.25, worldW / 2 - COIN_RADIUS - WALL_PADDING);
    wallY = Math.max(0.25, worldH / 2 - COIN_RADIUS - WALL_PADDING);

    if (!isCompactGrid) {
      const usableW = Math.max(COIN_DIAMETER * 3.3, wallX * 2);
      const spacing = clamp(usableW / 3.35, COIN_DIAMETER + 0.16, 2.58);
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

    // Keep hitMesh world matrices immediately synchronized with stone positions so
    // early raycasts (before the first rendered frame or right after resize) never miss.
    for (let i = 0; i < stones.length; i++) {
      const m = stones[i];
      m.root.position.set(m.x, m.y, m.z);
      m.root.scale.setScalar(m.scale);
      m.root.updateMatrixWorld(true);
    }
  };

  const stepPhysics = (dt: number) => {
    if (dt <= 0) return;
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

        // Invisible elastic 4-wall arena collisions + realistic 3D tumble/spin impulse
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

          const postAngSpeed = Math.hypot(m.angVelX, m.angVelY, m.angVelZ);
          if (postAngSpeed < 0.002) {
            m.angVelX = 0;
            m.angVelY = 0;
            m.angVelZ = 0;
          }

          if (speed < 2.6 && postAngSpeed < 5.2) {
            const rightRate = 2.1 + slowFactor * 4.4;
            m.quat.slerp(IDENTITY_QUAT, 1 - Math.exp(-rightRate * subDt));
            if (
              speed < 0.015 &&
              postAngSpeed === 0 &&
              1 - Math.abs(m.quat.dot(IDENTITY_QUAT)) < 2e-5
            ) {
              m.quat.copy(IDENTITY_QUAT);
            }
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

  /**
   * Advances simulation & visual interpolation. Returns true when all stones,
   * lighting, and subtle hover motion have converged to exact rest so the loop
   * sleeps cleanly at 0 draws/sec until the next user interaction.
   */
  const updateFrame = (
    dt: number,
    now: number,
    staticPose: boolean
  ): boolean => {
    if (!staticPose && dt > 0) {
      elapsed += dt;
      stepPhysics(dt);
    }

    const effectiveHover =
      activeGrabIndex !== null ? activeGrabIndex : raycastHoverIndex;
    const isPointerFresh =
      !staticPose &&
      pointerInside &&
      now - lastPointerActivityMs < POINTER_IDLE_SLEEP_MS;

    const ambientTarget = isPointerFresh ? 1 : 0;
    if (staticPose) {
      ambientEnvelope = 0;
    } else if (dt > 0) {
      ambientEnvelope +=
        (ambientTarget - ambientEnvelope) * (1 - Math.exp(-3.5 * dt));
      if (ambientTarget === 0 && ambientEnvelope < 0.001) {
        ambientEnvelope = 0;
      }
    }

    const dampFast = staticPose ? 1 : dt > 0 ? 1 - Math.exp(-11.0 * dt) : 0;
    const dampMed = staticPose ? 1 : dt > 0 ? 1 - Math.exp(-7.0 * dt) : 0;

    let allSettled =
      activeGrabIndex === null && !isPointerFresh && ambientEnvelope === 0;

    if (effectiveHover !== null) {
      const target = stones[effectiveHover];
      const tx = target.x + 1.15;
      const ty = target.y + 1.35;
      const tz = target.z + 2.35;
      hoverSpot.position.x += (tx - hoverSpot.position.x) * dampFast;
      hoverSpot.position.y += (ty - hoverSpot.position.y) * dampFast;
      hoverSpot.position.z += (tz - hoverSpot.position.z) * dampFast;
      hoverSpot.intensity += (1.15 - hoverSpot.intensity) * dampFast;

      if (Math.abs(tx - hoverSpot.position.x) < 0.001) hoverSpot.position.x = tx;
      if (Math.abs(ty - hoverSpot.position.y) < 0.001) hoverSpot.position.y = ty;
      if (Math.abs(tz - hoverSpot.position.z) < 0.001) hoverSpot.position.z = tz;
      if (Math.abs(1.15 - hoverSpot.intensity) < 0.0015) {
        hoverSpot.intensity = 1.15;
      }

      if (
        hoverSpot.position.x !== tx ||
        hoverSpot.position.y !== ty ||
        hoverSpot.position.z !== tz ||
        hoverSpot.intensity !== 1.15
      ) {
        allSettled = false;
      }
    } else {
      hoverSpot.intensity += (0.0 - hoverSpot.intensity) * dampMed;
      if (hoverSpot.intensity < 0.0015) {
        hoverSpot.intensity = 0;
      } else {
        allSettled = false;
      }
    }

    const camZ = camera.position.z;

    for (let i = 0; i < stones.length; i++) {
      const m = stones[i];
      const isGrabbed = activeGrabIndex === i;
      const isHovered = effectiveHover === i;

      const targetHover = isHovered ? 1 : 0;
      const targetGrab = isGrabbed ? 1 : 0;
      const targetScale = isGrabbed ? 1.045 : isHovered ? 1.025 : 1.0;

      m.hoverAmount += (targetHover - m.hoverAmount) * dampFast;
      m.grabAmount += (targetGrab - m.grabAmount) * dampFast;
      m.scale += (targetScale - m.scale) * dampFast;

      if (Math.abs(targetHover - m.hoverAmount) < 0.0005) {
        m.hoverAmount = targetHover;
      }
      if (Math.abs(targetGrab - m.grabAmount) < 0.0005) {
        m.grabAmount = targetGrab;
      }
      if (Math.abs(targetScale - m.scale) < 0.0004) {
        m.scale = targetScale;
      }

      const speed = Math.hypot(m.vx, m.vy);
      const calmWeight = staticPose
        ? 0
        : clamp(1 - speed * 0.7, 0, 1) *
          (1 - m.grabAmount) *
          (m.flipActive ? 0 : 1) *
          ambientEnvelope;

      const bobY = Math.sin(elapsed * 1.15 + m.phase) * 0.032 * calmWeight;
      const bobTiltY = Math.sin(elapsed * 0.72 + m.phase) * 0.035 * calmWeight;
      const bobTiltX =
        Math.cos(elapsed * 0.85 + m.phase * 1.2) * 0.024 * calmWeight;

      const flipArc = m.flipActive ? Math.sin(m.flipProgress * Math.PI) : 0;
      const flipPopZ = flipArc * 0.56;
      const flipPopY = flipArc * 0.08;

      const hoverLiftZ = !isGrabbed && isHovered ? 0.14 * m.hoverAmount : 0;

      let desiredTiltX = bobTiltX;
      let desiredTiltY = bobTiltY;

      if (isGrabbed) {
        desiredTiltY = clamp(grabVelX * 0.048, -0.42, 0.42);
        desiredTiltX = clamp(-grabVelY * 0.048, -0.42, 0.42);
      } else if (
        isHovered &&
        !m.flipActive &&
        !staticPose &&
        raycastHoverIndex === i &&
        pointerInside
      ) {
        const dx = clamp((pointerWorld.x - m.x) / COIN_RADIUS, -1, 1);
        const dy = clamp((pointerWorld.y - m.y) / COIN_RADIUS, -1, 1);
        desiredTiltY = dx * 0.28;
        desiredTiltX = -dy * 0.24;
      }

      m.tiltX += (desiredTiltX - m.tiltX) * dampFast;
      m.tiltY += (desiredTiltY - m.tiltY) * dampFast;

      if (Math.abs(desiredTiltX - m.tiltX) < 0.0005) m.tiltX = desiredTiltX;
      if (Math.abs(desiredTiltY - m.tiltY) < 0.0005) m.tiltY = desiredTiltY;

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

      // View-facing cull for recessed front/rear inlays (100% lossless, saves 4 PBR draws/frame: 20 -> 16)
      tmpNormal.set(0, 0, 1).applyQuaternion(m.body.quaternion);
      const toCamX = -visualX;
      const toCamY = -visualY;
      const toCamZ = camZ - visualZ;
      const toCamInvLen = 1 / Math.hypot(toCamX, toCamY, toCamZ);
      const facingDot =
        (tmpNormal.x * toCamX + tmpNormal.y * toCamY + tmpNormal.z * toCamZ) *
        toCamInvLen;
      m.frontFaceMesh.visible = facingDot > -0.15;
      m.rearFaceMesh.visible = facingDot < 0.15;

      // Floating soft contact shadow tracking (x, y), Z lift, and 3D tumble angle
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

      if (allSettled) {
        const linSpeedSq = m.vx * m.vx + m.vy * m.vy + m.vz * m.vz;
        const angSpeedSq =
          m.angVelX * m.angVelX + m.angVelY * m.angVelY + m.angVelZ * m.angVelZ;
        const quatDelta = 1 - Math.abs(m.quat.dot(IDENTITY_QUAT));
        if (
          m.flipActive ||
          linSpeedSq > 1e-6 ||
          angSpeedSq > 4e-6 ||
          Math.abs(m.z) > 0.001 ||
          quatDelta > 2e-5 ||
          m.hoverAmount !== targetHover ||
          m.grabAmount !== targetGrab ||
          m.scale !== targetScale ||
          m.tiltX !== desiredTiltX ||
          m.tiltY !== desiredTiltY
        ) {
          allSettled = false;
        }
      }
    }

    return allSettled;
  };

  const renderOnce = () => {
    if (disposed || contextLost) return;
    updateFrame(0, performance.now(), prefersReducedMotion);
    renderer.render(scene, camera);
  };

  const maybeRenderOffscreenWarmup = () => {
    if (
      disposed ||
      contextLost ||
      isVisible ||
      warmupRendered ||
      !synthesisCompleted ||
      frontInlaysCount < stones.length
    ) {
      return;
    }
    warmupRendered = true;
    renderOnce();
  };

  const stopLoop = () => {
    if (rafId) {
      cancelRaf(rafId);
      rafId = 0;
    }
    rafScheduledAtMs = 0;
  };

  const tick = (now: number) => {
    rafId = 0;
    rafScheduledAtMs = 0;
    if (disposed || contextLost || !isVisible || prefersReducedMotion) {
      return;
    }
    const perfNow = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (perfNow - lastFrameTime) / 1000));
    lastFrameTime = perfNow;

    const settled = updateFrame(dt, perfNow, false);
    renderer.render(scene, camera);

    if (!settled) {
      rafScheduledAtMs = perfNow;
      rafId = scheduleRaf(tick);
    }
    void now;
  };

  const wakeLoop = () => {
    if (disposed || contextLost || !isVisible) return;
    if (prefersReducedMotion) {
      renderOnce();
      return;
    }
    const perfNow = performance.now();
    // Self-heal if a Chromium OffscreenCanvas worker rAF callback ever stalled across scroll/tab transitions
    if (rafId && rafScheduledAtMs > 0 && perfNow - rafScheduledAtMs > STALE_RAF_TIMEOUT_MS) {
      cancelRaf(rafId);
      rafId = 0;
      rafScheduledAtMs = 0;
    }
    if (!rafId) {
      lastFrameTime = perfNow;
      rafScheduledAtMs = perfNow;
      rafId = scheduleRaf(tick);
    }
  };

  const ensureVisibleOnInteraction = () => {
    if (disposed || contextLost || isVisible) return;
    isVisible = true;
    renderOnce();
  };

  const startStoneFlip = (idx: number) => {
    const m = stones[idx];
    if (!m || prefersReducedMotion) return;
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
    wakeLoop();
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
      m.root.position.set(m.x, m.y, m.z);
      m.root.updateMatrixWorld(true);
    }
    if (isVisible && rafId === 0) {
      renderOnce();
    }
  };

  const applyLimestoneGrain = (payload: LimestoneGrainPayload) => {
    if (disposed) return;
    const nextGrain = createDataTextureFromBuffer(
      payload.data,
      payload.width,
      payload.height,
      {
        srgb: false,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        maxAnisotropy,
      }
    );
    const prevGrain = inlayGrainMap;
    inlayGrainMap = nextGrain;
    for (let i = 0; i < stones.length; i++) {
      stones[i].frontFaceMat.bumpMap = nextGrain;
    }
    prevGrain.dispose();

    if (isVisible && rafId === 0) {
      renderOnce();
    }
  };

  const applyStoneMineralPayload = (payload: StoneMineralPayload) => {
    if (disposed) return;
    const m = stones[payload.index];
    if (!m) return;

    const nextAlbedo = createDataTextureFromBuffer(
      payload.albedo,
      payload.stoneWidth,
      payload.stoneHeight,
      {
        srgb: true,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        maxAnisotropy,
      }
    );
    const nextNormal = createDataTextureFromBuffer(
      payload.normal,
      payload.stoneWidth,
      payload.stoneHeight,
      {
        srgb: false,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        maxAnisotropy,
      }
    );
    const nextRough = createDataTextureFromBuffer(
      payload.roughness,
      payload.stoneWidth,
      payload.stoneHeight,
      {
        srgb: false,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        maxAnisotropy,
      }
    );

    const prevAlbedo = m.stoneAlbedoTex;
    const prevNormal = m.stoneNormalTex;
    const prevRough = m.stoneRoughTex;

    m.stoneAlbedoTex = nextAlbedo;
    m.stoneNormalTex = nextNormal;
    m.stoneRoughTex = nextRough;

    m.stoneBodyMat.map = nextAlbedo;
    m.stoneBodyMat.normalMap = nextNormal;
    m.stoneBodyMat.roughnessMap = nextRough;

    prevAlbedo.dispose();
    prevNormal.dispose();
    prevRough.dispose();

    m.rearBaseData = new ImageData(
      new Uint8ClampedArray(payload.rearBase),
      payload.rearSize,
      payload.rearSize
    );
    m.rearBumpBaseData = new ImageData(
      new Uint8ClampedArray(payload.rearBumpBase),
      payload.rearSize,
      payload.rearSize
    );
    compositeStoneRearFace(m, rearStagingSurface);

    if (isVisible && rafId === 0) {
      renderOnce();
    }
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    stopLoop();
  };

  const onContextRestored = () => {
    contextLost = false;
    if (disposed) return;
    if (isVisible) {
      renderOnce();
      wakeLoop();
    }
  };

  const canvasEventTarget = canvas as unknown as EventTarget;
  canvasEventTarget.addEventListener("webglcontextlost", onContextLost);
  canvasEventTarget.addEventListener("webglcontextrestored", onContextRestored);

  // Initial sizing + parallel non-blocking upfront shader compilation (with both front & rear inlays visible)
  applyResize(options.width, options.height, options.dpr);

  await renderer.compileAsync(scene, camera);
  if (isAborted()) {
    disposed = true;
    canvasEventTarget.removeEventListener("webglcontextlost", onContextLost);
    canvasEventTarget.removeEventListener("webglcontextrestored", onContextRestored);
    for (let i = 0; i < stones.length; i++) {
      const m = stones[i];
      m.frontTexture.dispose();
      m.rearTexture.dispose();
      m.rearBumpTexture.dispose();
      m.stoneAlbedoTex.dispose();
      m.stoneNormalTex.dispose();
      m.stoneRoughTex.dispose();
    }
    stoneBodyGeo.dispose();
    dewHaloGeo.dispose();
    domedInlayGeo.dispose();
    hitDiscGeo.dispose();
    shadowGeo.dispose();
    for (let i = 0; i < disposableMaterials.length; i++) {
      disposableMaterials[i].dispose();
    }
    inlayGrainMap.dispose();
    dewAlphaMap.dispose();
    shadowTex.dispose();
    envRT.dispose();
    renderer.dispose();
    return null;
  }

  // Paint initial frame if already visible
  if (isVisible) {
    renderOnce();
  }

  // Start mineral PBR synthesis asynchronously:
  // - Worker mode with external mineral worker: 0ms CPU synthesis on the render/interaction thread!
  // - Main fallback or standalone worker: offloads to sub-worker or yields chunked local synthesis.
  const mineralSpecs: MineralWorkerSpec[] = palettes.map((palette, idx) => ({
    index: idx,
    pattern: palette.pattern,
    seed: palette.seed,
    stoneBase: palette.stoneBase,
    stoneDeep: palette.stoneDeep,
    stoneVein: palette.stoneVein,
    stoneHighlight: palette.stoneHighlight,
  }));

  const finishSynthesis = () => {
    synthesisCompleted = true;
    if (fallbackMineralWorker) {
      fallbackMineralWorker.terminate();
      fallbackMineralWorker = null;
    }
    if (disposed) return;
    if (isVisible && rafId === 0) {
      renderOnce();
    } else {
      maybeRenderOffscreenWarmup();
    }
  };

  const runChunkedLocalSynthesis = () => {
    if (localSynthesisStarted || synthesisCompleted || disposed) return;
    localSynthesisStarted = true;
    // Yield between grain and each stone so incoming pointer/resize/inlay messages never queue up
    let step = 0;
    const runNextStep = () => {
      synthTimer = null;
      if (disposed || synthesisCompleted) return;
      if (step === 0) {
        applyLimestoneGrain(synthesizeLimestoneGrain(512));
      } else if (step <= mineralSpecs.length) {
        applyStoneMineralPayload(
          synthesizeStoneMineralAssets(mineralSpecs[step - 1], 1024, 384, 512)
        );
      } else {
        finishSynthesis();
        return;
      }
      step += 1;
      synthTimer = setTimeout(runNextStep, mode === "main" ? 16 : 8);
    };
    synthTimer = setTimeout(runNextStep, 0);
  };

  if (mode === "worker") {
    if (!options.useExternalMineralWorker) {
      runChunkedLocalSynthesis();
    }
  } else if (typeof Worker !== "undefined") {
    try {
      const mw = new Worker(
        new URL("./awardsMineralWorker.ts", import.meta.url),
        { type: "module" }
      );
      fallbackMineralWorker = mw;
      mw.onmessage = (event: MessageEvent<AwardsMineralWorkerOut>) => {
        if (disposed) return;
        const msg = event.data;
        if (!msg) return;
        if (msg.type === "limestoneGrain") {
          applyLimestoneGrain(msg);
        } else if (msg.type === "stone") {
          applyStoneMineralPayload(msg);
        } else if (msg.type === "done") {
          finishSynthesis();
        }
      };
      mw.onerror = () => {
        if (fallbackMineralWorker) {
          fallbackMineralWorker.terminate();
          fallbackMineralWorker = null;
        }
        if (!synthesisCompleted && !disposed) {
          runChunkedLocalSynthesis();
        }
      };
      const initMsg: AwardsMineralWorkerIn = {
        type: "synthesize",
        specs: mineralSpecs,
        stoneWidth: 1024,
        stoneHeight: 384,
        rearSize: 512,
        grainSize: 512,
      };
      mw.postMessage(initMsg);
    } catch {
      runChunkedLocalSynthesis();
    }
  } else {
    runChunkedLocalSynthesis();
  }

  return {
    resize(width: number, height: number, dpr: number) {
      if (disposed) return;
      applyResize(width, height, dpr);
      if (isVisible && rafId === 0) {
        renderOnce();
      }
    },

    setVisible(visible: boolean) {
      if (disposed) return;
      isVisible = visible;
      if (isVisible) {
        if (!contextLost) {
          const settled = updateFrame(0, performance.now(), prefersReducedMotion);
          renderer.render(scene, camera);
          if (!settled && !prefersReducedMotion) {
            wakeLoop();
          }
        }
      } else {
        stopLoop();
      }
    },

    setReducedMotion(reducedMotion: boolean) {
      if (disposed) return;
      prefersReducedMotion = reducedMotion;
      if (prefersReducedMotion) {
        stopLoop();
        resetStonesToHome();
      } else if (isVisible && rafId === 0) {
        renderOnce();
      }
    },

    applyFrontInlay(index: number, source: ArenaSurfaceSource) {
      if (disposed) {
        closeIfBitmap(source);
        return;
      }
      const m = stones[index];
      if (!m) {
        closeIfBitmap(source);
        return;
      }

      const nextTex = isBitmapSource(source)
        ? new THREE.Texture(source)
        : new THREE.CanvasTexture(source);
      nextTex.colorSpace = THREE.SRGBColorSpace;
      nextTex.anisotropy = maxAnisotropy;
      nextTex.minFilter = THREE.LinearMipmapLinearFilter;
      nextTex.magFilter = THREE.LinearFilter;
      nextTex.generateMipmaps = true;
      if (isBitmapSource(source)) {
        // Main thread created ImageBitmap with { imageOrientation: "flipY" }
        nextTex.flipY = false;
      }
      nextTex.needsUpdate = true;

      const prevTex = m.frontTexture;
      const prevBmp = m.frontBitmap;

      m.frontTexture = nextTex;
      m.frontBitmap = isBitmapSource(source) ? source : null;
      m.frontFaceMat.map = nextTex;
      m.frontFaceMat.emissiveMap = nextTex;

      prevTex.dispose();
      prevBmp?.close();

      if (frontInlaysApplied[index] === 0) {
        frontInlaysApplied[index] = 1;
        frontInlaysCount += 1;
      }

      if (isVisible && rafId === 0) {
        renderOnce();
      } else {
        maybeRenderOffscreenWarmup();
      }
    },

    applyRearOverlay(
      index: number,
      albedoOverlay: ArenaSurfaceSource,
      bumpOverlay: ArenaSurfaceSource
    ) {
      if (disposed) {
        closeIfBitmap(albedoOverlay);
        closeIfBitmap(bumpOverlay);
        return;
      }
      const m = stones[index];
      if (!m || m.rearCompositedFinal) {
        closeIfBitmap(albedoOverlay);
        closeIfBitmap(bumpOverlay);
        return;
      }

      closeIfBitmap(m.rearAlbedoOverlay);
      closeIfBitmap(m.rearBumpOverlay);
      m.rearAlbedoOverlay = albedoOverlay;
      m.rearBumpOverlay = bumpOverlay;

      compositeStoneRearFace(m, rearStagingSurface);

      if (isVisible && rafId === 0) {
        renderOnce();
      }
    },

    applyExternalLimestoneGrain(payload: LimestoneGrainPayload) {
      applyLimestoneGrain(payload);
    },

    applyExternalStoneMineral(payload: StoneMineralPayload) {
      applyStoneMineralPayload(payload);
    },

    finishExternalMineralSynthesis() {
      finishSynthesis();
    },

    fallbackToLocalMineralSynthesis() {
      runChunkedLocalSynthesis();
    },

    onPointerEnter(
      nx: number,
      ny: number,
      _clientX: number,
      _clientY: number,
      timeMs: number
    ) {
      if (disposed) return;
      ensureVisibleOnInteraction();
      pointerInside = true;
      lastPointerActivityMs = performance.now();

      if (ndcToArenaWorld(nx, ny, pointerWorld)) {
        raycastHoverIndex = raycastStones();
        prevPointerWorldX = pointerWorld.x;
        prevPointerWorldY = pointerWorld.y;
        prevPointerEventMs = timeMs;
        syncInteractiveState();
      }
      wakeLoop();
    },

    onPointerMove(
      nx: number,
      ny: number,
      clientX: number,
      clientY: number,
      timeMs: number
    ) {
      if (disposed) return;
      ensureVisibleOnInteraction();
      const localNow = performance.now();

      if (activeGrabIndex !== null) {
        pointerInside = true;
        lastPointerActivityMs = localNow;
        if (!ndcToArenaWorld(nx, ny, pointerWorld)) return;

        const travel = Math.hypot(
          clientX - pointerDownClientX,
          clientY - pointerDownClientY
        );
        if (travel > maxDragTravelPx) maxDragTravelPx = travel;

        grabTargetX = clamp(pointerWorld.x - grabOffsetX, -wallX, wallX);
        grabTargetY = clamp(pointerWorld.y - grabOffsetY, -wallY, wallY);

        pushVelocitySample(grabTargetX, grabTargetY, timeMs);
        const vel = computeRollingVelocity(timeMs);
        grabVelX = vel.vx;
        grabVelY = vel.vy;

        if (maxDragTravelPx >= CLICK_THRESHOLD_PX) {
          hasUserDisplaced = true;
        }
        wakeLoop();
        return;
      }

      if (!ndcToArenaWorld(nx, ny, pointerWorld)) return;
      pointerInside = true;
      lastPointerActivityMs = localNow;

      raycastHoverIndex = raycastStones();
      syncInteractiveState();

      // Gentle hover nudge when sweeping briskly past a stone
      if (!prefersReducedMotion && prevPointerEventMs > 0) {
        const dtSec = (timeMs - prevPointerEventMs) / 1000;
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
                const dirX = pvx / pSpeed;
                const dirY = pvy / pSpeed;
                const impX = ((dx / dist) * 0.72 + dirX * 0.28) * pushStrength;
                const impY = ((dy / dist) * 0.72 + dirY * 0.28) * pushStrength;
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
      prevPointerEventMs = timeMs;

      wakeLoop();
    },

    onPointerDown(
      nx: number,
      ny: number,
      clientX: number,
      clientY: number,
      pointerId: number,
      timeMs: number
    ) {
      if (disposed) return;
      ensureVisibleOnInteraction();
      // Defensively clear any stale prior grab before starting a new press
      if (activeGrabIndex !== null) {
        activeGrabIndex = null;
        velocitySamples.length = 0;
        grabVelX = 0;
        grabVelY = 0;
      }
      if (!ndcToArenaWorld(nx, ny, pointerWorld)) {
        onGrabState(false, pointerId);
        syncInteractiveState();
        return;
      }
      pointerInside = true;
      lastPointerActivityMs = performance.now();

      raycastHoverIndex = raycastStones();
      if (raycastHoverIndex === null) {
        onGrabState(false, pointerId);
        syncInteractiveState();
        wakeLoop();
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

      pointerDownClientX = clientX;
      pointerDownClientY = clientY;
      maxDragTravelPx = 0;
      prevPointerEventMs = 0;
      velocitySamples.length = 0;
      velocitySamples.push({ x: m.x, y: m.y, t: timeMs });

      onGrabState(true, pointerId);
      syncInteractiveState();
      wakeLoop();
    },

    onPointerUp(
      nx: number,
      ny: number,
      clientX: number,
      clientY: number,
      allowClick: boolean,
      timeMs: number
    ) {
      if (disposed || activeGrabIndex === null) return;
      const idx = activeGrabIndex;
      const m = stones[idx];
      const finalTravel = Math.max(
        maxDragTravelPx,
        Math.hypot(clientX - pointerDownClientX, clientY - pointerDownClientY)
      );

      activeGrabIndex = null;

      let wasThrown = false;
      if (allowClick && finalTravel < CLICK_THRESHOLD_PX) {
        startStoneFlip(idx);
      } else if (!prefersReducedMotion) {
        const { vx, vy } = computeRollingVelocity(timeMs);
        const speed = Math.hypot(vx, vy);
        m.vx = vx;
        m.vy = vy;
        m.vz = Math.min(1.65, speed * 0.12);

        const torque = grabOffsetX * vy - grabOffsetY * vx;
        m.angVelY = clamp(vx * 0.92, -13, 13);
        m.angVelX = clamp(-vy * 0.92, -13, 13);
        m.angVelZ = clamp((vx - vy) * 0.2 + torque * 1.25, -9, 9);
        if (speed > 0.35) {
          hasUserDisplaced = true;
          wasThrown = true;
        }
      }

      velocitySamples.length = 0;
      grabVelX = 0;
      grabVelY = 0;
      prevPointerEventMs = 0;
      lastPointerActivityMs = performance.now();

      if (!wasThrown && ndcToArenaWorld(nx, ny, pointerWorld)) {
        raycastHoverIndex = raycastStones();
      } else {
        raycastHoverIndex = null;
      }
      syncInteractiveState();
      wakeLoop();
    },

    onPointerLeave() {
      if (disposed) return;
      pointerInside = false;
      prevPointerEventMs = 0;
      if (activeGrabIndex === null) {
        raycastHoverIndex = null;
        pointerNdc.set(99, 99);
        syncInteractiveState();
        // Smoothly ease any hovered stone / light back to neutral rest, then sleep
        wakeLoop();
      }
    },

    onDoubleClick(nx: number, ny: number) {
      if (disposed) return;
      ensureVisibleOnInteraction();
      if (!ndcToArenaWorld(nx, ny, pointerWorld)) return;
      if (raycastStones() === null) {
        resetStonesToHome();
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      canvasEventTarget.removeEventListener("webglcontextlost", onContextLost);
      canvasEventTarget.removeEventListener("webglcontextrestored", onContextRestored);

      if (synthTimer !== null) {
        clearTimeout(synthTimer);
        synthTimer = null;
      }
      if (fallbackMineralWorker) {
        fallbackMineralWorker.terminate();
        fallbackMineralWorker = null;
      }

      for (let i = 0; i < stones.length; i++) {
        const m = stones[i];
        m.frontTexture.dispose();
        m.frontBitmap?.close();
        m.frontBitmap = null;
        m.rearTexture.dispose();
        m.rearBumpTexture.dispose();
        closeIfBitmap(m.rearAlbedoOverlay);
        closeIfBitmap(m.rearBumpOverlay);
        m.rearAlbedoOverlay = null;
        m.rearBumpOverlay = null;
        m.rearBaseData = null;
        m.rearBumpBaseData = null;
        m.stoneAlbedoTex.dispose();
        m.stoneNormalTex.dispose();
        m.stoneRoughTex.dispose();
      }

      stoneBodyGeo.dispose();
      dewHaloGeo.dispose();
      domedInlayGeo.dispose();
      hitDiscGeo.dispose();
      shadowGeo.dispose();

      for (let i = 0; i < disposableMaterials.length; i++) {
        disposableMaterials[i].dispose();
      }

      inlayGrainMap.dispose();
      dewAlphaMap.dispose();
      shadowTex.dispose();
      envRT.dispose();
      renderer.dispose();
    },
  };
}

// Guard dedicated Worker entry point so lazy fallback imports on the main thread stay side-effect free.
// NOTE: Never gate with `typeof window === "undefined"` — Next.js/Turbopack
// constant-folds `typeof window` to `"object"` in [app-client] chunks and
// dead-code-eliminates the worker handler! Use runtime WorkerGlobalScope check.
const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isDedicatedWorker) {
  const workerSelf = self as unknown as DedicatedWorkerGlobalScope;
  let engine: AwardsArenaEngine | null = null;
  let workerDisposed = false;
  let pendingQueue: AwardsArenaWorkerIn[] = [];
  let initializing = false;

  const dispatchMessage = (msg: AwardsArenaWorkerIn) => {
    if (workerDisposed) {
      if (msg.type === "frontInlay") msg.bitmap.close();
      if (msg.type === "rearOverlay") {
        msg.albedoOverlay.close();
        msg.bumpOverlay.close();
      }
      return;
    }

    switch (msg.type) {
      case "init": {
        if (engine || initializing) return;
        initializing = true;
        void createAwardsArenaEngine({
          mode: "worker",
          canvas: msg.canvas,
          width: msg.width,
          height: msg.height,
          dpr: msg.dpr,
          reducedMotion: msg.reducedMotion,
          visible: msg.visible,
          palettes: msg.palettes,
          useExternalMineralWorker: msg.useExternalMineralWorker,
          onInteractiveState: (activeIndex, cursorMode) => {
            const out: AwardsArenaWorkerOut = {
              type: "interactiveState",
              activeIndex,
              cursorMode,
            };
            workerSelf.postMessage(out);
          },
          onGrabState: (grabbing, pointerId) => {
            const out: AwardsArenaWorkerOut = {
              type: "grabState",
              grabbing,
              pointerId,
            };
            workerSelf.postMessage(out);
          },
          isCancelled: () => workerDisposed,
        }).then((created) => {
          initializing = false;
          if (!created || workerDisposed) {
            created?.dispose();
            for (const q of pendingQueue) {
              if (q.type === "frontInlay") q.bitmap.close();
              if (q.type === "rearOverlay") {
                q.albedoOverlay.close();
                q.bumpOverlay.close();
              }
            }
            pendingQueue = [];
            if (!workerDisposed) {
              const errMsg: AwardsArenaWorkerOut = { type: "initError" };
              workerSelf.postMessage(errMsg);
            }
            return;
          }
          engine = created;
          const queued = pendingQueue;
          pendingQueue = [];
          for (let i = 0; i < queued.length; i++) {
            dispatchMessage(queued[i]);
          }
        }).catch(() => {
          initializing = false;
          for (const q of pendingQueue) {
            if (q.type === "frontInlay") q.bitmap.close();
            if (q.type === "rearOverlay") {
              q.albedoOverlay.close();
              q.bumpOverlay.close();
            }
          }
          pendingQueue = [];
          if (!workerDisposed) {
            const errMsg: AwardsArenaWorkerOut = { type: "initError" };
            workerSelf.postMessage(errMsg);
          }
        });
        break;
      }
      case "resize":
        engine?.resize(msg.width, msg.height, msg.dpr);
        break;
      case "setVisible":
        engine?.setVisible(msg.visible);
        break;
      case "setReducedMotion":
        engine?.setReducedMotion(msg.reducedMotion);
        break;
      case "frontInlay":
        engine?.applyFrontInlay(msg.index, msg.bitmap);
        break;
      case "rearOverlay":
        engine?.applyRearOverlay(
          msg.index,
          msg.albedoOverlay,
          msg.bumpOverlay
        );
        break;
      case "limestoneGrain":
        engine?.applyExternalLimestoneGrain(msg);
        break;
      case "stoneMineral":
        engine?.applyExternalStoneMineral(msg);
        break;
      case "mineralDone":
        engine?.finishExternalMineralSynthesis();
        break;
      case "fallbackMineralSynthesis":
        engine?.fallbackToLocalMineralSynthesis();
        break;
      case "pointerenter":
        engine?.onPointerEnter(
          msg.nx,
          msg.ny,
          msg.clientX,
          msg.clientY,
          msg.timeMs
        );
        break;
      case "pointermove":
        engine?.onPointerMove(
          msg.nx,
          msg.ny,
          msg.clientX,
          msg.clientY,
          msg.timeMs
        );
        break;
      case "pointerdown":
        engine?.onPointerDown(
          msg.nx,
          msg.ny,
          msg.clientX,
          msg.clientY,
          msg.pointerId,
          msg.timeMs
        );
        break;
      case "pointerup":
        engine?.onPointerUp(
          msg.nx,
          msg.ny,
          msg.clientX,
          msg.clientY,
          msg.allowClick,
          msg.timeMs
        );
        break;
      case "pointerleave":
        engine?.onPointerLeave();
        break;
      case "dblclick":
        engine?.onDoubleClick(msg.nx, msg.ny);
        break;
      case "dispose":
        workerDisposed = true;
        engine?.dispose();
        engine = null;
        for (const q of pendingQueue) {
          if (q.type === "frontInlay") q.bitmap.close();
          if (q.type === "rearOverlay") {
            q.albedoOverlay.close();
            q.bumpOverlay.close();
          }
        }
        pendingQueue = [];
        break;
    }
  };

  // Replace any imported handler cleanly before the Worker event loop dequeues messages
  workerSelf.onmessage = (event: MessageEvent<AwardsArenaWorkerIn>) => {
    const msg = event.data;
    if (!msg) return;
    if (msg.type !== "init" && msg.type !== "dispose" && !engine && initializing) {
      pendingQueue.push(msg);
      return;
    }
    dispatchMessage(msg);
  };
}
