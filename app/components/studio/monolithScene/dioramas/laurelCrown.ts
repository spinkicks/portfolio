import * as THREE from "three";
import {
  addBoxPart,
  addCurvedLimb,
  buildTerrariumTerrain,
  clamp,
  clampGeometryToAlcove,
  createFoliageCardsMesh,
  fbmTile,
  foliageCardTint,
  lerp,
  maxHalfWidthAtZ,
  mergeAndDispose,
  mulberry32,
  smoothstep,
  type FoliageCardSpec,
  type SharedResources,
} from "./shared";

/**
 * True Carved 16-Flute Classical Marble Column Drum (concave semicircular vertical flutes
 * separated by crisp fillets, terminating cleanly in rounded apophyge hollows at top & bottom,
 * with subtle carved-flute ambient occlusion baked into vertex colors!).
 */
function createFlutedColumnGeometry(
  rOuter: number,
  height: number,
  fluteCount = 16,
  segsPerFlute = 10,
  heightSegs = 12,
  fluteDepth = 0.021
): THREE.BufferGeometry {
  const radialSegs = fluteCount * segsPerFlute;
  const cols = radialSegs + 1;
  const rows = heightSegs + 1;
  const positions = new Float32Array(rows * cols * 3);
  const colors = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const ty = iy / heightSegs;
    const y = (ty - 0.5) * height;
    // Rounded Greek/Roman flute terminations (apophyge) at top & bottom 8% of shaft
    const vMask = smoothstep(0.025, 0.10, ty) * smoothstep(0.975, 0.90, ty);
    // Subtle classical entasis taper
    const entasis = 1.0 + Math.sin(ty * Math.PI) * 0.012 - ty * 0.022;
    // Gentle capital/base overhang shadow at very top and bottom of shaft
    const endAO = 0.88 + 0.12 * smoothstep(0.0, 0.12, ty) * smoothstep(1.0, 0.88, ty);

    for (let ix = 0; ix <= radialSegs; ix++) {
      const ang = (ix / radialSegs) * Math.PI * 2;
      const fLocal = (ix % segsPerFlute) / segsPerFlute;
      let channel = 0;
      if (fLocal > 0.13 && fLocal < 0.87) {
        const s = (fLocal - 0.13) / 0.74;
        channel = Math.sin(s * Math.PI);
      }
      const depthHere = channel * vMask;
      const r = rOuter * entasis - fluteDepth * depthHere;
      const vIdx = iy * cols + ix;
      positions[vIdx * 3] = Math.sin(ang) * r;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = Math.cos(ang) * r;
      uvs[vIdx * 2] = (ix / radialSegs) * 2.0;
      uvs[vIdx * 2 + 1] = ty * 1.3;

      // Carved flute ambient occlusion: deep concave channel softly shaded, crisp arris bright!
      const fluteAO = lerp(1.02, 0.76, Math.pow(depthHere, 1.15)) * endAO;
      colors[vIdx * 3] = fluteAO;
      colors[vIdx * 3 + 1] = fluteAO * 0.992;
      colors[vIdx * 3 + 2] = fluteAO * 0.978;
    }
  }

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Jewelry-Grade Sculpted 3D Double-Curved Veined Bay-Laurel Leaf Geometry.
 * Solid front & back surfaces with raised central midrib ridge, gentle transverse cupping,
 * graceful longitudinal arch, subtle chevron lateral veins, and razor-crisp gilded edges!
 */
function createSculptedLaurelLeafGeometry(
  length: number,
  width: number,
  arch = 0.024,
  cupDepth = 0.011
): THREE.BufferGeometry {
  const nLen = 8;
  const nCross = 4; // 5 cross-section verts: s in [-1, -0.5, 0, +0.5, +1]
  const cols = nCross + 1;
  const rows = nLen + 1;
  const faceVerts = rows * cols;
  const totalVerts = faceVerts * 2;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices: number[] = [];

  for (let iy = 0; iy <= nLen; iy++) {
    const u = iy / nLen;
    // Classical lanceolate bay-laurel outline (narrow petiole, full mid-blade, acuminate point)
    const widthEnv = Math.pow(Math.sin(Math.pow(u, 0.76) * Math.PI), 0.86);
    const halfW = width * 0.5 * widthEnv;
    const y = u * length;
    // Graceful longitudinal arch (rises forward slightly near base, curls smoothly back at tip)
    const zArch = arch * (u * 0.32 - u * u * 1.05);
    const lenSin = Math.sin(u * Math.PI);

    for (let ix = 0; ix <= nCross; ix++) {
      const s = (ix / nCross) * 2 - 1; // [-1, +1]
      const x = s * halfW;
      const absS = Math.abs(s);
      const bladeMask = Math.max(0, 1 - s * s);

      // Transverse blade cupping + raised central midrib ridge + delicate lateral vein ripples
      const cup = cupDepth * (bladeMask - 0.35) * lenSin;
      const midrib = Math.exp(-s * s * 22) * (width * 0.11) * (1 - u * 0.55) * Math.pow(lenSin, 0.45);
      const vein =
        Math.sin((u * 5.8 - absS * 1.9) * Math.PI) *
        (width * 0.026) *
        bladeMask *
        lenSin;
      // Solid gilded thickness tapering smoothly to crisp edges (zero paper-thin artifacts!)
      const halfThick = width * 0.068 * Math.pow(bladeMask, 0.55) * Math.pow(lenSin, 0.5);

      const zTop = zArch + cup + midrib + vein + halfThick;
      const zBot = zArch + cup - halfThick * 0.85;

      const uvX = 0.5 + s * 0.46;
      const uvY = u;

      // Top face vertex
      const topIdx = iy * cols + ix;
      positions[topIdx * 3] = x;
      positions[topIdx * 3 + 1] = y;
      positions[topIdx * 3 + 2] = zTop;
      uvs[topIdx * 2] = uvX;
      uvs[topIdx * 2 + 1] = uvY;

      // Bottom face vertex
      const botIdx = faceVerts + topIdx;
      positions[botIdx * 3] = x;
      positions[botIdx * 3 + 1] = y;
      positions[botIdx * 3 + 2] = zBot;
      uvs[botIdx * 2] = uvX;
      uvs[botIdx * 2 + 1] = uvY;
    }
  }

  for (let iy = 0; iy < nLen; iy++) {
    for (let ix = 0; ix < nCross; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + (ix + 1);
      const d = (iy + 1) * cols + ix;
      // Top surface (+Z outward)
      indices.push(a, b, c, a, c, d);
      // Bottom surface (-Z outward)
      const ba = faceVerts + a;
      const bb = faceVerts + b;
      const bc = faceVerts + c;
      const bd = faceVerts + d;
      indices.push(ba, bc, bb, ba, bd, bc);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lofts a solid beveled 3D gold ribbon strip along a 3D CatmullRom spline with stable
 * camera-facing normal orientation (zero twist glitches!) and optional swallowtail V-notch tip.
 */
function addSculptedRibbonStrip(
  parts: THREE.BufferGeometry[],
  pts: [number, number, number][],
  widthFn: (t: number) => number,
  thickness: number,
  segs = 22,
  swallowtail = false
): void {
  const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs);

  // 8-point rounded-bevel ribbon cross-section in local (widthDir, normalDir)
  const profile: [number, number][] = [
    [-1.0, 0.0],
    [-0.86, 0.88],
    [0.0, 1.0],
    [0.86, 0.88],
    [1.0, 0.0],
    [0.86, -0.88],
    [0.0, -1.0],
    [-0.86, -0.88],
  ];
  const ringCount = profile.length;
  const ringStride = ringCount + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const p = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const prevNormal = new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3();
  const norm = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tang).normalize();

    // Parallel-transport stable ribbon normal seeded along +Z
    norm.copy(prevNormal).addScaledVector(tang, -prevNormal.dot(tang));
    if (norm.lengthSq() < 1e-5) {
      norm.set(0, 1, 0).addScaledVector(tang, -tang.y);
    }
    norm.normalize();
    prevNormal.copy(norm);
    side.crossVectors(tang, norm).normalize();

    const halfW = widthFn(t) * 0.5;
    const halfT = thickness * 0.5;

    for (let j = 0; j <= ringCount; j++) {
      const [px, pz] = profile[j % ringCount];
      // Optional crisp classical swallowtail V-cut notch at the ribbon tip
      let tipPull = 0;
      if (swallowtail && t > 0.78) {
        const notchFactor = (t - 0.78) / 0.22;
        const centerProx = Math.max(0, 1 - Math.abs(px));
        tipPull = -notchFactor * centerProx * halfW * 1.45;
      }

      const vx = p.x + side.x * (px * halfW) + norm.x * (pz * halfT) + tang.x * tipPull;
      const vy = p.y + side.y * (px * halfW) + norm.y * (pz * halfT) + tang.y * tipPull;
      const vz = p.z + side.z * (px * halfW) + norm.z * (pz * halfT) + tang.z * tipPull;
      positions.push(vx, vy, vz);
      uvs.push(j / ringCount, t * 3.0);
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < ringCount; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  parts.push(geo);
}

// ============================================================================
// Chamber 2 — Sculpted 24k Gold Laurel Crown Monument & Fluted Marble Pedestal (Option W2, 1:1)
// ============================================================================

export function buildChamber2LaurelMonument(
  root: THREE.Group,
  res: SharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[]
): {
  laurelSwayGroup: THREE.Group;
  wreathGroup: THREE.Group;
} {
  const mz = 0.64;

  // 1. High-Res 32x22 Velvety Emerald Moss Hillock with Winding Sunlit Footpath
  const pathCenterX = (z: number) =>
    Math.sin((z - 0.72) * 6.8) * 0.082 - 0.06 * smoothstep(0.76, 0.87, z);

  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const baseSlope = -1.23 + distFront * 0.49;
    // Rounded classical monument knoll supporting the stepped marble stairs
    const mound = Math.exp(-(x * x * 3.8 + (z - mz) ** 2 * 13.5)) * 0.14;
    // Gentle clearings directly in front of the marble steps so all 4 marble stairs read crisply
    const stairPocket = Math.exp(-(x * x * 14.0 + (z - 0.81) ** 2 * 65.0)) * 0.055;
    // Lush flanking mossy hillocks framing the left and right edges
    const bankL = Math.exp(-((x + 0.54) ** 2 * 4.2 + (z - 0.78) ** 2 * 12)) * 0.21;
    const bankR = Math.exp(-((x - 0.54) ** 2 * 4.2 + (z - 0.78) ** 2 * 12)) * 0.21;
    // Winding sunlit mossy-dirt garden path leading from bottom-left-center up to the marble stairs
    const pDist = Math.abs(x - pathCenterX(z));
    const pathGroove = Math.exp(-pDist * pDist * 40) * 0.028 * smoothstep(0.71, 0.81, z);
    const microRelief =
      Math.sin(x * 7.6 + 0.4) * Math.cos(z * 8.8) * 0.024 +
      Math.sin(x * 13.5 - z * 11.5) * 0.011;
    return baseSlope + mound - stairPocket + bankL + bankR - pathGroove + microRelief;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, z, _tx, tzNorm) => {
    const pDist = Math.abs(x - pathCenterX(z));
    if (pDist < 0.068 && z > 0.74) {
      return tzNorm > 0.83 ? 0x8d8552 : 0xbba96e;
    }
    // Deep rich velvet emerald moss at bottom foreground for razor-sharp "Hackathon Wins / 5×" legibility
    if (tzNorm > 0.74) {
      return x < -0.05 ? 0x42682e : 0x355724;
    }
    if (y > -0.78 && x < 0.22) return 0xc0d86c;
    if (y > -0.94) return 0x84ab44;
    return 0x567e32;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Veined Carrara Marble Stepped Stairs, Attic Base, 16-Flute Column & Molded Abacus Capital
  const marbleParts: THREE.BufferGeometry[] = [];
  const marbleShadowParts: THREE.BufferGeometry[] = [];

  // 4 Crisp Ascending Wide Marble Stairs (y = -0.78 to -0.585) with crisp shadow reveals under each nosing!
  const stairSpecs: [number, number, number, number, number][] = [
    // [w, d, yCenter, zCenter, h]
    [0.57, 0.37, -0.752, mz + 0.016, 0.048],
    [0.515, 0.33, -0.708, mz + 0.009, 0.042],
    [0.46, 0.29, -0.666, mz + 0.003, 0.042],
    [0.41, 0.255, -0.624, mz - 0.002, 0.042],
  ];
  for (const [sw, sd, sy, sz, sh] of stairSpecs) {
    addBoxPart(marbleParts, sw - 0.008, sh - 0.014, sd - 0.008, 0, sy - 0.005, sz); // sunlit stair riser
    addBoxPart(marbleShadowParts, sw - 0.003, 0.007, sd - 0.003, 0, sy + sh * 0.5 - 0.014, sz); // crisp shadow groove under tread!
    addBoxPart(marbleParts, sw + 0.009, 0.013, sd + 0.009, 0, sy + sh * 0.5 - 0.005, sz); // overhanging marble tread nosing
  }

  // Molded Square Plinth Sub-Base resting on top stair (y = -0.602 to -0.552)
  addBoxPart(marbleParts, 0.39, 0.036, 0.315, 0, -0.584, mz);
  addBoxPart(marbleShadowParts, 0.372, 0.014, 0.300, 0, -0.561, mz);

  // Turned Attic Column Base (Torus - Scotia - Fillet - Torus - Astragal, 48-seg Lathe!)
  const atticBaseProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.558),
    new THREE.Vector2(0.198, -0.558),
    new THREE.Vector2(0.206, -0.544), // lower bold torus
    new THREE.Vector2(0.198, -0.528),
    new THREE.Vector2(0.185, -0.520),
    new THREE.Vector2(0.172, -0.506), // concave scotia cove
    new THREE.Vector2(0.184, -0.492), // crisp fillet
    new THREE.Vector2(0.188, -0.480), // upper torus
    new THREE.Vector2(0.178, -0.468),
    new THREE.Vector2(0.168, -0.462),
    new THREE.Vector2(0.164, -0.454),
    new THREE.Vector2(0.001, -0.454),
  ];
  const atticLathe = new THREE.LatheGeometry(atticBaseProfile, 48);
  atticLathe.translate(0, 0, mz);
  marbleParts.push(atticLathe);

  // TRUE 16-Flute Carved Classical Marble Column Drum (y = -0.456 to -0.104) with carved flute AO!
  const flutedDrumGeo = createFlutedColumnGeometry(0.166, 0.354, 16, 10, 12, 0.0215);
  flutedDrumGeo.translate(0, -0.280, mz);
  disposables.push(flutedDrumGeo);
  root.add(new THREE.Mesh(flutedDrumGeo, res.carraraMarble));

  // Turned Classical Capital Necking, Astragal & Flaring Ovolo Echinus (y = -0.106 to -0.044)
  const capitalProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.108),
    new THREE.Vector2(0.163, -0.108),
    new THREE.Vector2(0.175, -0.099), // carved astragal necking ring
    new THREE.Vector2(0.165, -0.090),
    new THREE.Vector2(0.172, -0.082),
    new THREE.Vector2(0.190, -0.066), // flaring ovolo echinus
    new THREE.Vector2(0.202, -0.052),
    new THREE.Vector2(0.198, -0.044),
    new THREE.Vector2(0.001, -0.044),
  ];
  const capLathe = new THREE.LatheGeometry(capitalProfile, 48);
  capLathe.translate(0, 0, mz);
  marbleParts.push(capLathe);

  // Overhanging Stepped Classical Square Abacus Entablature (y = -0.048 to +0.028)
  addBoxPart(marbleShadowParts, 0.380, 0.018, 0.310, 0, -0.039, mz); // crisp bed-molding shadow reveal
  addBoxPart(marbleParts, 0.418, 0.017, 0.338, 0, -0.023, mz); // lower corona fillet
  addBoxPart(marbleShadowParts, 0.414, 0.007, 0.334, 0, -0.012, mz); // sharp shadow soffit under abacus overhang
  addBoxPart(marbleParts, 0.458, 0.029, 0.364, 0, 0.003, mz); // grand overhanging square abacus cap
  addBoxPart(marbleShadowParts, 0.388, 0.010, 0.312, 0, 0.020, mz);
  addBoxPart(marbleParts, 0.282, 0.018, 0.242, 0, 0.029, mz);

  const marbleGeo = mergeAndDispose(marbleParts, { keepColor: true, boxUvScale: 2.35 });
  const marbleShadowGeo = mergeAndDispose(marbleShadowParts, { boxUvScale: 2.35 });
  clampGeometryToAlcove(marbleGeo, 0.06);
  clampGeometryToAlcove(marbleShadowGeo, 0.06);
  disposables.push(marbleGeo, marbleShadowGeo);
  root.add(new THREE.Mesh(marbleGeo, res.carraraMarble));
  root.add(new THREE.Mesh(marbleShadowGeo, res.carraraMarbleShadow));

  // 3. Turned 24k Gold Chalice Pedestal Foot clearly visible beneath the Ribbon Bow (y = +0.037 to +0.162)!
  const footParts: THREE.BufferGeometry[] = [];
  const footProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.037),
    new THREE.Vector2(0.116, 0.037),
    new THREE.Vector2(0.120, 0.048), // crisp beaded gold base rim
    new THREE.Vector2(0.108, 0.058),
    new THREE.Vector2(0.088, 0.072),
    new THREE.Vector2(0.066, 0.090), // sweeping concave bell foot
    new THREE.Vector2(0.046, 0.114),
    new THREE.Vector2(0.036, 0.138), // graceful slender stem neck clearly visible below the bow!
    new THREE.Vector2(0.046, 0.150), // upper gold torus collar cradling the bow knot
    new THREE.Vector2(0.038, 0.160),
    new THREE.Vector2(0.001, 0.160),
  ];
  const footLathe = new THREE.LatheGeometry(footProfile, 48);
  footLathe.translate(0, 0, mz);
  footParts.push(footLathe);

  const footGeo = mergeAndDispose(footParts);
  disposables.push(footGeo);
  root.add(new THREE.Mesh(footGeo, res.chiseledGold));

  // 4. Museum-Grade Sculpted 24k Gold Laurel Wreath, 94 3D Veined Leaves, Berries & Open-Eye Bow!
  const wreathGroup = new THREE.Group();
  wreathGroup.position.set(0, 0.558, mz);
  root.add(wreathGroup);

  const goldMainParts: THREE.BufferGeometry[] = [];
  const goldRecessParts: THREE.BufferGeometry[] = [];

  // Broad regal neoclassical oval wreath matching hackathons_win2_laurel_monument_1796876400361.jpg 1:1!
  // Base knot at y = -0.392 (world +0.166, perched cleanly atop chalice neck!),
  // Crown open V-gap at top (world +0.925, gap ~0.16 wide!)
  const rx = 0.342;
  const ry = 0.376;
  const stemPoint = (side: -1 | 1, t: number): THREE.Vector3 => {
    // theta sweeps from bottom (-PI/2 + 0.06) up around the broad flanks to (+PI/2 - 0.32) for a regal open top gap!
    const theta = lerp(-Math.PI * 0.5 + 0.06, Math.PI * 0.5 - 0.32, t);
    const sx = side * Math.cos(theta) * rx;
    const sy = Math.sin(theta) * ry;
    const sz = Math.sin(t * Math.PI) * 0.014 - 0.005 * Math.cos(t * Math.PI * 2);
    return new THREE.Vector3(sx, sy, sz);
  };

  // Pre-build 3 sleeker, chiseled classical bay-laurel leaf templates with pronounced midrib & graceful arch
  const leafFull = createSculptedLaurelLeafGeometry(0.146, 0.049, 0.025, 0.0115);
  const leafMid = createSculptedLaurelLeafGeometry(0.132, 0.045, 0.022, 0.0105);
  const leafTip = createSculptedLaurelLeafGeometry(0.114, 0.039, 0.019, 0.009);

  const upVec = new THREE.Vector3(0, 1, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const leafMatrix = new THREE.Matrix4();
  const leafQuat = new THREE.Quaternion();
  const basisMat = new THREE.Matrix4();
  const tmpScale = new THREE.Vector3();

  const stampLeaf = (
    target: THREE.BufferGeometry[],
    template: THREE.BufferGeometry,
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    outwardHint: THREE.Vector3,
    scaleL: number,
    scaleW: number,
    rollRad: number
  ) => {
    const yAx = dir.clone().normalize();
    const zAx = outwardHint.clone().addScaledVector(yAx, -outwardHint.dot(yAx));
    if (zAx.lengthSq() < 1e-5) zAx.set(0, 0, 1);
    zAx.normalize();
    const xAx = new THREE.Vector3().crossVectors(yAx, zAx).normalize();
    zAx.crossVectors(xAx, yAx).normalize();

    basisMat.makeBasis(xAx, yAx, zAx);
    leafQuat.setFromRotationMatrix(basisMat);
    if (Math.abs(rollRad) > 1e-4) {
      leafQuat.multiply(new THREE.Quaternion().setFromAxisAngle(upVec, rollRad));
    }
    tmpScale.set(scaleW, scaleL, scaleW);
    leafMatrix.compose(pos, leafQuat, tmpScale);

    const g = template.clone();
    g.applyMatrix4(leafMatrix);
    target.push(g);
  };

  for (const side of [-1, 1] as const) {
    // 4a. Tapered Curved Golden Main Stem (CatmullRom spline tube)
    const stemPts: [number, number, number][] = [];
    for (let s = 0; s <= 18; s++) {
      const pt = stemPoint(side, s / 18);
      stemPts.push([pt.x, pt.y, pt.z]);
    }
    addCurvedLimb(goldRecessParts, stemPts, 0.0135, 0.0052, 26, 10);

    // 4b. 17 Rich Overlapping Classical Triple-Leaf Stations + Apical Crown Tip Leaf per Side (104 leaves total!)
    const stations = 17;
    for (let i = 0; i < stations; i++) {
      const t = lerp(0.055, 0.975, i / (stations - 1));
      const p0 = stemPoint(side, t);
      const pAhead = stemPoint(side, Math.min(1, t + 0.015));
      const pBehind = stemPoint(side, Math.max(0, t - 0.015));
      const tang = new THREE.Vector3().subVectors(pAhead, pBehind).normalize();

      const radOut = new THREE.Vector3(p0.x / rx, p0.y / ry, 0).normalize();
      const radIn = radOut.clone().negate();

      // Generous classical sizing so the upper crown leaves stay regal, dense & sculptural!
      const sizeProfile = lerp(1.06, 0.84, Math.pow(t, 1.35)) * (i === 0 ? 0.88 : 1.0);
      const tmpl = t < 0.44 ? leafFull : t < 0.80 ? leafMid : leafTip;
      const alt = i % 2 === 0 ? 1 : -1;

      // 1) Outer sweeping leaf
      const outerDir = tang
        .clone()
        .multiplyScalar(0.76)
        .addScaledVector(radOut, 0.61)
        .addScaledVector(zAxis, 0.16 * alt)
        .normalize();
      const outerAnchor = p0
        .clone()
        .addScaledVector(radOut, 0.006)
        .addScaledVector(zAxis, -0.005 * alt);
      const outerHint = zAxis
        .clone()
        .multiplyScalar(0.86)
        .addScaledVector(radOut, 0.36)
        .normalize();
      stampLeaf(
        goldMainParts,
        tmpl,
        outerAnchor,
        outerDir,
        outerHint,
        sizeProfile * 1.04,
        sizeProfile * 1.02,
        side * -0.24 + alt * 0.08
      );

      // 2) Inner sweeping leaf
      const innerDir = tang
        .clone()
        .multiplyScalar(0.79)
        .addScaledVector(radIn, 0.57)
        .addScaledVector(zAxis, -0.14 * alt)
        .normalize();
      const innerAnchor = p0
        .clone()
        .addScaledVector(radIn, 0.005)
        .addScaledVector(zAxis, 0.004 * alt);
      const innerHint = zAxis
        .clone()
        .multiplyScalar(0.86)
        .addScaledVector(radIn, 0.32)
        .normalize();
      stampLeaf(
        goldMainParts,
        tmpl,
        innerAnchor,
        innerDir,
        innerHint,
        sizeProfile * 0.98,
        sizeProfile * 0.96,
        side * 0.25 - alt * 0.08
      );

      // 3) Front overlapping relief leaf hugging the stem (all the way up to station 15!)
      if (i >= 1 && i <= stations - 2) {
        const midDir = tang
          .clone()
          .multiplyScalar(0.92)
          .addScaledVector(radOut, 0.15 * alt)
          .addScaledVector(zAxis, 0.26)
          .normalize();
        const midAnchor = p0
          .clone()
          .addScaledVector(tang, -0.011)
          .addScaledVector(zAxis, 0.010);
        const midHint = zAxis
          .clone()
          .multiplyScalar(0.94)
          .addScaledVector(radOut, 0.18 * alt)
          .normalize();
        stampLeaf(
          goldMainParts,
          leafMid,
          midAnchor,
          midDir,
          midHint,
          sizeProfile * 0.85,
          sizeProfile * 0.86,
          0.16 * alt
        );
      }

      // 4c. Gleaming 24k Gold Laurel Berries tucked organically between leaf pairs
      if (i >= 1 && i <= stations - 3 && i % 2 === 1) {
        const berryOffset = i % 4 === 1 ? radOut : radIn;
        const bPos = p0
          .clone()
          .addScaledVector(berryOffset, 0.025)
          .addScaledVector(tang, 0.013)
          .addScaledVector(zAxis, 0.014);
        const berry = new THREE.SphereGeometry(0.0105, 10, 8);
        berry.scale(0.9, 1.15, 0.9);
        berry.translate(bPos.x, bPos.y, bPos.z);
        goldRecessParts.push(berry);

        const bPos2 = p0
          .clone()
          .addScaledVector(berryOffset, 0.018)
          .addScaledVector(tang, 0.026)
          .addScaledVector(zAxis, 0.018);
        const berry2 = new THREE.SphereGeometry(0.009, 10, 8);
        berry2.scale(0.9, 1.15, 0.9);
        berry2.translate(bPos2.x, bPos2.y, bPos2.z);
        goldMainParts.push(berry2);
      }
    }

    // 4d. Graceful Apical Crown Tip Leaf curving serenely inward across the open royal crown gap!
    const tipP = stemPoint(side, 1.0);
    const tipPrev = stemPoint(side, 0.95);
    const tipTang = new THREE.Vector3().subVectors(tipP, tipPrev).normalize();
    const crownInward = new THREE.Vector3(-side * 0.25, 0.13, 0.06);
    const tipDir = tipTang.clone().add(crownInward).normalize();
    stampLeaf(goldMainParts, leafTip, tipP, tipDir, zAxis, 0.95, 0.92, side * 0.16);
  }

  leafFull.dispose();
  leafMid.dispose();
  leafTip.dispose();

  // 5. Sculpted 24k Gold Classical Ribbon Bow with Graceful Loops & Broad S-Curved Swallowtail Tails!
  const knotY = -0.394; // world +0.164 — perched cleanly above the slender chalice neck!
  const knotZ = 0.028;

  // Plump sculpted center ribbon knot
  const knotCore = new THREE.SphereGeometry(0.029, 18, 14);
  knotCore.scale(1.12, 0.92, 0.86);
  knotCore.translate(0, knotY, knotZ);
  goldMainParts.push(knotCore);

  const knotBand = new THREE.TorusGeometry(0.025, 0.0078, 10, 24);
  knotBand.rotateY(Math.PI * 0.5);
  knotBand.scale(1.0, 1.12, 1.0);
  knotBand.translate(0, knotY, knotZ + 0.003);
  goldRecessParts.push(knotBand);

  // Symmetrical broad silk-gold bow loops + sweeping S-curved swallowtail tails!
  for (const side of [-1, 1] as const) {
    // Graceful broad arched bow loop with crisp open eye (matching reference silhouette!)
    addSculptedRibbonStrip(
      goldMainParts,
      [
        [side * 0.012, knotY + 0.008, knotZ + 0.004],
        [side * 0.056, knotY + 0.066, knotZ + 0.024],
        [side * 0.116, knotY + 0.064, knotZ + 0.018],
        [side * 0.114, knotY + 0.014, knotZ + 0.008],
        [side * 0.058, knotY - 0.008, knotZ + 0.002],
        [side * 0.010, knotY - 0.004, knotZ + 0.002],
      ],
      (t) => lerp(0.022, 0.038, Math.sin(t * Math.PI)),
      0.009,
      26,
      false
    );

    // Subtle shaded interior bow rim accent (keeps the open eye crisp!)
    addSculptedRibbonStrip(
      goldRecessParts,
      [
        [side * 0.016, knotY + 0.006, knotZ - 0.003],
        [side * 0.062, knotY + 0.054, knotZ - 0.004],
        [side * 0.104, knotY + 0.052, knotZ - 0.004],
        [side * 0.100, knotY + 0.012, knotZ - 0.003],
        [side * 0.018, knotY - 0.004, knotZ - 0.003],
      ],
      (t) => lerp(0.014, 0.022, Math.sin(t * Math.PI)),
      0.006,
      18,
      false
    );

    // Lush S-curved flowing swallowtail ribbon tail sweeping gracefully outward beside the chalice foot!
    addSculptedRibbonStrip(
      goldMainParts,
      [
        [side * 0.014, knotY - 0.006, knotZ + 0.008],
        [side * 0.064, knotY - 0.026, knotZ + 0.028],
        [side * 0.124, knotY - 0.064, knotZ + 0.026],
        [side * 0.172, knotY - 0.096, knotZ + 0.030],
        [side * 0.214, knotY - 0.108, knotZ + 0.034],
      ],
      (t) => lerp(0.028, 0.050, Math.pow(t, 0.68)),
      0.008,
      26,
      true
    );
  }

  const goldMainGeo = mergeAndDispose(goldMainParts);
  const goldRecessGeo = mergeAndDispose(goldRecessParts);
  disposables.push(goldMainGeo, goldRecessGeo);
  wreathGroup.add(new THREE.Mesh(goldMainGeo, res.chiseledGold));
  wreathGroup.add(new THREE.Mesh(goldRecessGeo, res.goldRecess));

  // 6. Moss-Draped Garden Stones tucked subtly into the hillside foliage
  const rockParts: THREE.BufferGeometry[] = [];
  const rockSpecs: [number, number, number, number, number, number, number, number][] = [
    [-0.36, -0.86, 0.74, 0.088, 0.044, 0.054, 0.7, 239],
    [0.37, -0.87, 0.74, 0.086, 0.042, 0.052, -0.9, 251],
    [-0.48, -1.08, 0.81, 0.082, 0.040, 0.050, 0.4, 211],
    [0.48, -1.10, 0.81, 0.080, 0.038, 0.048, -0.5, 223],
  ];
  const colTmp = new THREE.Color();
  for (const [rxp, ryp, rzp, sx, sy, sz, rotY, seed] of rockSpecs) {
    const rock = new THREE.IcosahedronGeometry(1, 2);
    const pos = rock.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n1 = fbmTile(vx * 0.5 + 0.5, vy * 0.5 + vz * 0.3 + 0.5, 4, 3, seed);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      const disp = 0.80 + ridge * 0.28;
      const flatBot = vy < -0.35 ? -0.35 + (vy + 0.35) * 0.35 : vy;
      pos.setXYZ(i, vx * sx * disp, flatBot * sy * disp, vz * sz * disp);

      if (vy < -0.05) {
        colTmp.setHex(0x476535);
      } else if (vy > 0.25 && vx < 0.25) {
        colTmp.setHex(0xb8b290);
      } else {
        colTmp.setHex(0x7e8564);
      }
      colors[i * 3] = colTmp.r;
      colors[i * 3 + 1] = colTmp.g;
      colors[i * 3 + 2] = colTmp.b;
    }
    rock.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    rock.rotateY(rotY);
    rock.translate(rxp, ryp, rzp);
    clampGeometryToAlcove(rock, 0.06);
    rock.computeVertexNormals();
    rockParts.push(rock);
  }
  const rockGeo = mergeAndDispose(rockParts, { keepColor: true, boxUvScale: 3.2 });
  disposables.push(rockGeo);
  root.add(new THREE.Mesh(rockGeo, res.alpineGranite));

  // 7. 4 Gnarled Classical Olive / Live-Oak Trees framing the Marble Pedestal (visible dark trunks!)
  const barkParts: THREE.BufferGeometry[] = [];

  // Foreground-Left Gnarled Oak rising visibly beside "Hackathon Wins"
  addCurvedLimb(
    barkParts,
    [
      [-0.49, -1.19, 0.80],
      [-0.47, -1.00, 0.79],
      [-0.45, -0.82, 0.78],
      [-0.46, -0.66, 0.77],
    ],
    0.042,
    0.016,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.46, -0.85, 0.78],
      [-0.55, -0.75, 0.79],
      [-0.62, -0.65, 0.80],
    ],
    0.020,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.45, -0.80, 0.78],
      [-0.36, -0.70, 0.76],
      [-0.29, -0.61, 0.75],
    ],
    0.018,
    0.007,
    8,
    6
  );

  // Foreground-Right Tall Graceful Oak rising visibly beside "5×"
  addCurvedLimb(
    barkParts,
    [
      [0.44, -1.19, 0.80],
      [0.47, -0.96, 0.79],
      [0.45, -0.75, 0.78],
      [0.40, -0.55, 0.76],
    ],
    0.044,
    0.016,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [0.46, -0.79, 0.78],
      [0.55, -0.67, 0.79],
      [0.62, -0.56, 0.80],
    ],
    0.020,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [0.43, -0.69, 0.77],
      [0.34, -0.58, 0.75],
      [0.27, -0.48, 0.74],
    ],
    0.018,
    0.007,
    8,
    6
  );

  // Mid-Left Sunlit Background Oak peeking directly behind left corner of the marble stairs!
  addCurvedLimb(
    barkParts,
    [
      [-0.36, -0.82, 0.56],
      [-0.38, -0.63, 0.55],
      [-0.35, -0.44, 0.55],
    ],
    0.028,
    0.012,
    10,
    7
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.37, -0.58, 0.55],
      [-0.28, -0.46, 0.54],
      [-0.22, -0.37, 0.54],
    ],
    0.015,
    0.006,
    7,
    6
  );

  // Mid-Right Background Shrub-Tree tucking behind right edge of pedestal
  addCurvedLimb(
    barkParts,
    [
      [0.36, -0.80, 0.56],
      [0.38, -0.64, 0.56],
      [0.35, -0.50, 0.55],
    ],
    0.022,
    0.009,
    8,
    6
  );

  const barkGeo = mergeAndDispose(barkParts, { boxUvScale: 4.0 });
  clampGeometryToAlcove(barkGeo, 0.062);
  disposables.push(barkGeo);
  root.add(new THREE.Mesh(barkGeo, res.bark));

  // 8. Ultra-Lush Mediterranean Olive & Live-Oak Canopies + Foreground Moss Shrubs (~810 Tri-Plane Cards!)
  const gardenPalette = [0x37572a, 0x659040, 0xa8c860, 0xe4ee96] as const;
  const rng = mulberry32(550524);
  const cards: FoliageCardSpec[] = [];

  const addCanopyLobe = (
    cx: number,
    cy: number,
    czPos: number,
    rxL: number,
    ryL: number,
    rzL: number,
    count: number,
    sizeMin: number,
    sizeMax: number
  ) => {
    for (let i = 0; i < count; i++) {
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const rDist = Math.pow(rng(), 0.52);
      const dx = Math.sin(phi) * Math.cos(theta) * rDist;
      const dy = Math.cos(phi) * rDist;
      const dz = Math.sin(phi) * Math.sin(theta) * rDist;
      cards.push({
        x: cx + dx * rxL,
        y: cy + dy * ryL,
        z: czPos + dz * rzL,
        scale: lerp(sizeMin, sizeMax, rng()),
        scaleY: 0.84 + rng() * 0.24,
        tintHex: rDist < 0.44 ? 0x2b4720 : foliageCardTint(dx, dy, gardenPalette),
      });
    }
  };

  // Foreground-Left Gnarled Oak Crown (lifted slightly so gnarled trunk shows cleanly underneath!)
  addCanopyLobe(-0.50, -0.64, 0.78, 0.26, 0.19, 0.075, 134, 0.10, 0.16);
  addCanopyLobe(-0.34, -0.61, 0.75, 0.16, 0.13, 0.06, 56, 0.09, 0.145);
  addCanopyLobe(-0.62, -0.78, 0.81, 0.19, 0.18, 0.055, 64, 0.088, 0.138);

  // Foreground-Right Tall Graceful Oak Crown (visible trunk framing "5×" below!)
  addCanopyLobe(0.45, -0.50, 0.77, 0.27, 0.21, 0.075, 138, 0.10, 0.165);
  addCanopyLobe(0.29, -0.46, 0.74, 0.16, 0.14, 0.06, 56, 0.09, 0.145);
  addCanopyLobe(0.60, -0.62, 0.80, 0.18, 0.17, 0.055, 62, 0.088, 0.138);

  // Mid-Left Sunlit Background Oak peeking behind the marble stairs (signature silhouette!)
  addCanopyLobe(-0.35, -0.39, 0.56, 0.22, 0.19, 0.065, 98, 0.098, 0.155);

  // Mid-Right Background Shrub-Tree behind right side of pedestal
  addCanopyLobe(0.36, -0.47, 0.56, 0.16, 0.15, 0.055, 52, 0.09, 0.14);

  // Compact emerald moss shrubs hugging the lower foreground hills (matching reference!)
  addCanopyLobe(-0.64, -1.04, 0.83, 0.20, 0.20, 0.045, 56, 0.078, 0.12);
  addCanopyLobe(0.64, -1.06, 0.83, 0.20, 0.19, 0.045, 54, 0.076, 0.118);
  addCanopyLobe(-0.42, -1.16, 0.835, 0.11, 0.075, 0.035, 22, 0.062, 0.095);
  addCanopyLobe(0.28, -1.17, 0.835, 0.12, 0.075, 0.035, 24, 0.062, 0.095);

  // 135 velvety moss & compact emerald shrub tufts carpeting the rolling hills & path borders
  for (let i = 0; i < 135; i++) {
    const z = lerp(0.56, 0.84, rng());
    const halfW = maxHalfWidthAtZ(z, 0.072);
    const x = (rng() * 2 - 1) * halfW;
    if (Math.abs(x - pathCenterX(z)) < 0.065 && z > 0.73) continue;
    if (Math.abs(x) < 0.29 && z < 0.79 && z > 0.48) continue; // keep marble stairs crisp!
    const hy = hillHeight(x, z);
    const isForeground = z > 0.76;
    cards.push({
      x,
      y: hy + 0.024,
      z,
      scale: lerp(0.066, 0.116, rng()),
      scaleY: 0.65 + rng() * 0.22,
      tintHex: isForeground
        ? rng() > 0.45
          ? 0x456b2e
          : 0x5c8438
        : x < 0.14
          ? 0xb8d46a
          : 0x7da442,
    });
  }

  const laurelSwayGroup = new THREE.Group();
  laurelSwayGroup.position.set(0, -1.24, 0);
  laurelSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.leafCards, cards, -1.24));
  root.add(laurelSwayGroup);

  return { laurelSwayGroup, wreathGroup };
}
