import * as THREE from "three";
import { createBsaEmblem3D } from "../bsaEmblem3D";
import {
  X_WINDOW_MAX,
  Z_MAX,
  Z_MIN,
  addCylPart,
  buildTerrariumTerrain,
  clamp,
  clampGeometryToAlcove,
  createFoliageCardsMesh,
  fbmTile,
  lerp,
  maxHalfWidthAtZ,
  mergeAndDispose,
  mulberry32,
  type FoliageCardSpec,
  type SharedResources,
} from "./shared";

// ============================================================================
// Chamber 3 — Real 1:1 3D BSA Logo Emblem, Alpine Granite Crag & Pine Forest
// ============================================================================

export function buildChamber3EagleScout(
  root: THREE.Group,
  res: SharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[],
  extraDisposers: (() => void)[]
): {
  pineSwayGroup: THREE.Group;
  emblemGroup: THREE.Group;
  emblemBaseY: number;
} {
  const ez = 0.65;

  // 1. High-Res 32x22 Velvety Alpine Moss & Mountain Heather Hillside
  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const base = -1.20 + distFront * 0.48;
    const peakRise = Math.exp(-(x * x * 4.2 + (z - 0.61) ** 2 * 13)) * 0.26;
    const sideHills = Math.pow(Math.abs(x), 1.38) * 0.35 * (0.52 + 0.48 * distFront);
    const rough = Math.sin(x * 8.6) * Math.cos(z * 9.4) * 0.026;
    return base + peakRise + sideHills + rough;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, _z, _tx, tzNorm) => {
    if (tzNorm > 0.74) return 0x2c4d28;
    if (y > -0.74) return 0x6f9450;
    if (x < -0.1) return 0x4e7639;
    return 0x3c6231;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Sculpted Multi-Layered Rough-Hewn Alpine Granite Crag + Honored Stone Monument Pedestal
  const cragParts: THREE.BufferGeometry[] = [];
  const cragSpecs: [number, number, number, number, number, number, number, number][] = [
    [0.0, -0.44, ez - 0.02, 0.28, 0.25, 0.14, 0.25, 11],
    [-0.23, -0.60, ez - 0.03, 0.26, 0.23, 0.13, 0.9, 23],
    [0.24, -0.62, ez - 0.03, 0.25, 0.22, 0.13, -0.7, 37],
    [-0.08, -0.76, ez + 0.04, 0.27, 0.20, 0.12, 0.4, 53],
    [0.16, -0.78, ez + 0.03, 0.24, 0.18, 0.11, -1.0, 67],
  ];

  const colTmp = new THREE.Color();
  for (const [cx, cy, czPos, sx, sy, sz, rotY, seed] of cragSpecs) {
    const rock = new THREE.IcosahedronGeometry(1, 2);
    const pos = rock.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n1 = fbmTile(vx * 0.5 + 0.5, vy * 0.5 + vz * 0.3 + 0.5, 4, 3, seed);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      const peakTaper = lerp(1.22, 0.62, clamp((vy + 1) * 0.5, 0, 1));
      const disp = 0.76 + ridge * 0.38;
      const flatTop = vy > 0.6 ? 0.6 + (vy - 0.6) * 0.3 : vy;

      const fx = vx * sx * disp * peakTaper;
      const fy = flatTop * sy * disp;
      const fz = vz * sz * disp * peakTaper;
      pos.setXYZ(i, fx, fy, fz);

      const worldY = cy + fy;
      if (worldY < -0.76) {
        colTmp.setHex(0x637e50);
      } else if (vy > 0.3 && vx < 0.28) {
        colTmp.setHex(0xf3ebdc);
      } else if (vx > 0.22) {
        colTmp.setHex(0x9a9389);
      } else {
        colTmp.setHex(0xd4cab7);
      }
      colors[i * 3] = colTmp.r;
      colors[i * 3 + 1] = colTmp.g;
      colors[i * 3 + 2] = colTmp.b;
    }

    rock.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    rock.rotateY(rotY);
    rock.translate(cx, cy, czPos);
    clampGeometryToAlcove(rock, 0.06);
    rock.computeVertexNormals();
    cragParts.push(rock);
  }

  const cragGeo = mergeAndDispose(cragParts, { keepColor: true, boxUvScale: 2.8 });
  disposables.push(cragGeo);
  root.add(new THREE.Mesh(cragGeo, res.alpineGranite));

  // Carved Honored Limestone & Antique-Brass Display Plinth crowning the Granite Summit (y = -0.26..-0.18)
  const plinthParts: THREE.BufferGeometry[] = [];
  addCylPart(plinthParts, 0.165, 0.19, 0.048, 36, 0, -0.235, ez);
  addCylPart(plinthParts, 0.135, 0.155, 0.036, 36, 0, -0.196, ez);
  const plinthGeo = mergeAndDispose(plinthParts, { boxUvScale: 2.8 });
  disposables.push(plinthGeo);
  root.add(new THREE.Mesh(plinthGeo, res.limestoneTrim));

  const collarParts: THREE.BufferGeometry[] = [];
  const collarRing = new THREE.TorusGeometry(0.136, 0.011, 14, 40);
  collarRing.rotateX(Math.PI * 0.5);
  collarRing.translate(0, -0.178, ez);
  collarParts.push(collarRing);
  // Sculpted museum brass cradle stem seating the bottom fleur-de-lis spear cleanly into the granite plinth!
  addCylPart(collarParts, 0.036, 0.068, 0.036, 24, 0, -0.168, ez);
  addCylPart(collarParts, 0.022, 0.034, 0.026, 20, 0, -0.146, ez);
  const collarGeo = mergeAndDispose(collarParts);
  disposables.push(collarGeo);
  root.add(new THREE.Mesh(collarGeo, res.brass));

  // 3. Lush Multi-Layered Alpha-Cutout Alpine Conifer Pine Forest (18 Pointed Mountain Spruces!)
  const pineSpecs: [number, number, number, number][] = [
    [-0.62, -0.90, 0.80, 1.42],
    [-0.50, -0.82, 0.77, 1.52],
    [-0.38, -0.74, 0.62, 1.28],
    [-0.58, -1.04, 0.82, 1.18],
    [-0.43, -1.02, 0.81, 1.18],
    [-0.27, -1.06, 0.81, 1.02],
    [-0.13, -1.12, 0.82, 0.88],
    [-0.26, -0.68, 0.54, 1.10],
    [-0.46, -0.68, 0.58, 1.24],
    [0.62, -0.90, 0.80, 1.44],
    [0.50, -0.82, 0.77, 1.48],
    [0.38, -0.74, 0.62, 1.30],
    [0.58, -1.04, 0.82, 1.18],
    [0.43, -1.02, 0.81, 1.16],
    [0.27, -1.06, 0.81, 1.02],
    [0.13, -1.12, 0.82, 0.88],
    [0.26, -0.68, 0.54, 1.08],
    [0.46, -0.68, 0.58, 1.22],
  ];

  const pineTrunkParts: THREE.BufferGeometry[] = [];
  const pineCards: FoliageCardSpec[] = [];
  const pineRng = mulberry32(733104);

  for (const [pxRaw, pyBase, pzRaw, sc] of pineSpecs) {
    const maxCardHalf = 0.115 * sc;
    const pz = clamp(pzRaw, Z_MIN + maxCardHalf + 0.015, Z_MAX - maxCardHalf - 0.015);
    const maxX = Math.max(
      0.02,
      Math.min(
        X_WINDOW_MAX - maxCardHalf - 0.012,
        pz - 0.056 - maxCardHalf * 1.45 - 0.012
      )
    );
    const px = clamp(pxRaw, -maxX, maxX);

    const treeH = 0.54 * sc;
    addCylPart(pineTrunkParts, 0.004 * sc, 0.018 * sc, treeH * 0.9, 6, px, pyBase + treeH * 0.44, pz);

    // 6 tapering feathery evergreen spruce whorls (NO geometric cones!)
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const frac = t / (tiers - 1);
      const ty = pyBase + treeH * (0.18 + frac * 0.82);
      const tierRadius = 0.054 * (1 - frac * 0.9) * sc;
      const cardScale = (0.162 - frac * 0.106) * sc;
      const clustersInTier = t >= tiers - 2 ? 1 : t === 0 ? 4 : 3;

      for (let k = 0; k < clustersInTier; k++) {
        const ang = (k / clustersInTier) * Math.PI * 2 + t * 1.15 + pineRng() * 0.35;
        const ox = clustersInTier === 1 ? 0 : Math.cos(ang) * tierRadius;
        const oz = clustersInTier === 1 ? 0 : Math.sin(ang) * tierRadius * 0.55;
        let tintHex: number;
        if (pz > 0.79 && t < 2) {
          tintHex = 0x385e3e;
        } else if (frac > 0.72 && px < 0.25) {
          tintHex = 0xcbe692;
        } else if (frac > 0.36) {
          tintHex = 0x86b560;
        } else {
          tintHex = 0x507c49;
        }
        pineCards.push({
          x: px + ox,
          y: ty + (pineRng() - 0.5) * 0.014,
          z: pz + oz,
          scale: cardScale * (0.92 + pineRng() * 0.16),
          scaleY: 0.96 + frac * 0.58,
          tintHex,
        });
      }
    }
  }

  const pineTrunkGeo = mergeAndDispose(pineTrunkParts, { boxUvScale: 4.0 });
  disposables.push(pineTrunkGeo);
  root.add(new THREE.Mesh(pineTrunkGeo, res.bark));

  const pineSwayGroup = new THREE.Group();
  pineSwayGroup.position.set(0, -1.22, 0);
  pineSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.pineCards, pineCards, -1.22));
  root.add(pineSwayGroup);

  // 115 velvety alpine moss & heather tufts carpeting the mountain slope & rock ledges
  const alpineTufts: FoliageCardSpec[] = [];
  for (let i = 0; i < 115; i++) {
    const z = lerp(0.55, 0.835, pineRng());
    const halfW = maxHalfWidthAtZ(z, 0.075);
    const x = (pineRng() * 2 - 1) * halfW;
    const hy = hillHeight(x, z);
    alpineTufts.push({
      x,
      y: hy + 0.025,
      z,
      scale: lerp(0.075, 0.135, pineRng()),
      scaleY: 0.65 + pineRng() * 0.24,
      tintHex: z > 0.75 ? 0x385c30 : x < 0.1 ? 0x82ab52 : 0x547e3c,
    });
  }
  root.add(createFoliageCardsMesh(triCardGeo, res.leafCards, alpineTufts));

  // 4. REAL 1:1 3D BSA Logo Emblem (Fleur-de-lis + Eagle + Stars-and-Stripes Shield)
  const bsa = createBsaEmblem3D("terrarium");
  extraDisposers.push(() => bsa.dispose());

  // Auto-normalize emblem height & center cleanly atop the alpine granite monument plinth (y = -0.16..+0.96)
  bsa.group.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(bsa.group);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const maxDim = Math.max(rawSize.x, rawSize.y, 0.001);
  // Keep width strictly inside <= 0.96 (|x| <= 0.48 at z = 0.65 -> huge margin from 45-deg wall!)
  const targetH = 1.06;
  const targetW = 0.96;
  const emblemScale = Math.min(targetH / Math.max(rawSize.y, 0.001), targetW / Math.max(rawSize.x, 0.001), 1.15 / maxDim);

  bsa.group.scale.setScalar(emblemScale);
  bsa.group.position.set(
    -rawCenter.x * emblemScale,
    -rawBox.min.y * emblemScale,
    -rawCenter.z * emblemScale
  );

  const emblemBaseY = -0.148;
  const emblemGroup = new THREE.Group();
  emblemGroup.position.set(0, emblemBaseY, ez);
  emblemGroup.add(bsa.group);
  root.add(emblemGroup);

  return { pineSwayGroup, emblemGroup, emblemBaseY };
}
