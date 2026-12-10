import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

// Compact circular stone cabochon geometry constants (world units)
export const COIN_RADIUS = 0.88;
export const COIN_DIAMETER = COIN_RADIUS * 2;
export const INLAY_RADIUS = 0.696;
export const INLAY_EDGE_Z = 0.118;
export const INLAY_APEX_Z = 0.14;

// Refined high-craft geometry: 72 radial segments (~6.8px chord at 156px dia) + 32 Bezier profile segments
export const STONE_SEGMENTS = 72;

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

/**
 * Tiny 2x2 placeholder DataTexture so PBR shaders compile immediately upfront
 * with zero shader recompilation when mineral maps or engraved inlays swap in.
 */
export function createSolidDataTexture(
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
export function createDataTextureFromBuffer(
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
export function createDewAlphaTexture(): THREE.DataTexture {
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
export function createSoftStoneShadowTexture(): THREE.DataTexture {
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
export function createCabochonStoneGeometry(): THREE.LatheGeometry {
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
export function createDewHaloGeometry(): THREE.LatheGeometry {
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
export function createDomedInlayGeometry(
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
export function createAlpineDaylightEnvironment(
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
