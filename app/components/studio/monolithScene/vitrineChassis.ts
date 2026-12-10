import * as THREE from "three";

export const VITRINE_DIMS = {
  outerW: 2.02,
  outerH: 3.36,
  outerD: 2.02,
  windowW: 1.54,
  windowH: 2.78,
  glassZ: 0.93,
  textZ: 0.922,
  alcoveBackZ: 0.36,
  floorY: -1.38,
  ceilY: 1.38,
} as const;

export type VitrineChassisHandle = {
  group: THREE.Group;
  /** 4 groups rotated to face 0 (+Z), 1 (+X), 2 (-Z), 3 (-X) where dioramas mount cleanly in local +Z space */
  alcoveRoots: THREE.Group[];
  /** 4 transparent typography overlay materials (one per glass pane) to bind crisp ImageBitmap text textures */
  textMaterials: THREE.MeshBasicMaterial[];
  /** 4 inner anti-reflective glass pane materials so the worker can subtly modulate sheen if needed */
  glassMaterials: THREE.MeshStandardMaterial[];
  /** Bind loaded cloud cutout textures ([puffA, puffB, wispC]) to all 4 chamber sky layers */
  setCloudTextures: (textures: THREE.Texture[]) => void;
  /** Zero-allocation per-frame optical crystal dispersion & specular shift */
  update: (tSec: number, viewAngleY: number) => void;
  dispose: () => void;
};

type Vec3 = [number, number, number];
type Vec2 = [number, number];
type RGB = [number, number, number];

// ============================================================================
// Pure-Math Geometry Utilities (100% Web-Worker Safe)
// ============================================================================

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function rotateY90(v: Vec3, quarterTurns: number): Vec3 {
  const q = ((quarterTurns % 4) + 4) % 4;
  if (q === 0) return [v[0], v[1], v[2]];
  if (q === 1) return [v[2], v[1], -v[0]]; // +Z -> +X
  if (q === 2) return [-v[0], v[1], -v[2]]; // +Z -> -Z
  return [-v[2], v[1], v[0]]; // +Z -> -X
}

function computePlanarUV(p: Vec3, normal: Vec3, uvScale: number): Vec2 {
  let tx: Vec3;
  let ty: Vec3;
  if (Math.abs(normal[1]) < 0.9) {
    tx = normalize3(cross3([0, 1, 0], normal));
    ty = normalize3(cross3(normal, tx));
  } else {
    tx = [1, 0, 0];
    ty = [0, 0, normal[1] > 0 ? -1 : 1];
  }
  return [dot3(p, tx) * uvScale, dot3(p, ty) * uvScale];
}

// ============================================================================
// Standard Mesh Geometry Accumulator (Floors & Smoked-Glass Core Seal)
// ============================================================================

type GeometryAccumulator = {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
};

function createAccumulator(): GeometryAccumulator {
  return { positions: [], normals: [], uvs: [], colors: [] };
}

function pushQuadSimple(
  acc: GeometryAccumulator,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  normalHint: Vec3,
  uvScale = 0.85
): void {
  let v1 = b;
  let v2 = c;
  let v3 = d;
  let n = normalize3(cross3(sub3(v1, a), sub3(v2, a)));
  if (dot3(n, normalHint) < 0) {
    v1 = d;
    v2 = c;
    v3 = b;
    n = [-n[0], -n[1], -n[2]];
  }

  const uv0 = computePlanarUV(a, n, uvScale);
  const uv1 = computePlanarUV(v1, n, uvScale);
  const uv2 = computePlanarUV(v2, n, uvScale);
  const uv3 = computePlanarUV(v3, n, uvScale);

  acc.positions.push(
    a[0], a[1], a[2],
    v1[0], v1[1], v1[2],
    v2[0], v2[1], v2[2],
    a[0], a[1], a[2],
    v2[0], v2[1], v2[2],
    v3[0], v3[1], v3[2]
  );
  for (let i = 0; i < 6; i++) {
    acc.normals.push(n[0], n[1], n[2]);
  }
  acc.uvs.push(
    uv0[0], uv0[1],
    uv1[0], uv1[1],
    uv2[0], uv2[1],
    uv0[0], uv0[1],
    uv2[0], uv2[1],
    uv3[0], uv3[1]
  );
}

function pushColoredTriangle(
  acc: GeometryAccumulator,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  cA: RGB,
  cB: RGB,
  cC: RGB,
  normalHint: Vec3,
  uvScale = 0.75
): void {
  let p1 = b;
  let p2 = c;
  let col1 = cB;
  let col2 = cC;
  let n = normalize3(cross3(sub3(p1, a), sub3(p2, a)));
  if (dot3(n, normalHint) < 0) {
    p1 = c;
    p2 = b;
    col1 = cC;
    col2 = cB;
    n = [-n[0], -n[1], -n[2]];
  }

  const uvA = computePlanarUV(a, n, uvScale);
  const uvB = computePlanarUV(p1, n, uvScale);
  const uvC = computePlanarUV(p2, n, uvScale);

  acc.positions.push(
    a[0], a[1], a[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2]
  );
  acc.normals.push(
    n[0], n[1], n[2],
    n[0], n[1], n[2],
    n[0], n[1], n[2]
  );
  acc.uvs.push(uvA[0], uvA[1], uvB[0], uvB[1], uvC[0], uvC[1]);
  acc.colors.push(
    cA[0], cA[1], cA[2],
    col1[0], col1[1], col1[2],
    col2[0], col2[1], col2[2]
  );
}

function finalizeGeometry(
  acc: GeometryAccumulator,
  includeColors = false
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(acc.normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(acc.uvs, 2));
  if (includeColors && acc.colors.length === acc.positions.length) {
    geo.setAttribute("color", new THREE.Float32BufferAttribute(acc.colors, 3));
  }
  geo.computeBoundingSphere();
  return geo;
}

function pushMiteredFrameRing(
  acc: GeometryAccumulator,
  quarterTurn: number,
  ow: number,
  oh: number,
  zOuter: number,
  iw: number,
  ih: number,
  zInner: number
): void {
  const dz = zOuter - zInner;
  const rx = (v: Vec3) => rotateY90(v, quarterTurn);

  const topHint = rx(normalize3([0, -dz, Math.max(0.001, oh - ih)]));
  pushQuadSimple(
    acc,
    rx([-ow, oh, zOuter]),
    rx([-iw, ih, zInner]),
    rx([iw, ih, zInner]),
    rx([ow, oh, zOuter]),
    topHint
  );

  const botHint = rx(normalize3([0, dz, Math.max(0.001, oh - ih)]));
  pushQuadSimple(
    acc,
    rx([-ow, -oh, zOuter]),
    rx([ow, -oh, zOuter]),
    rx([iw, -ih, zInner]),
    rx([-iw, -ih, zInner]),
    botHint
  );

  const leftHint = rx(normalize3([dz, 0, Math.max(0.001, ow - iw)]));
  pushQuadSimple(
    acc,
    rx([-ow, oh, zOuter]),
    rx([-ow, -oh, zOuter]),
    rx([-iw, -ih, zInner]),
    rx([-iw, ih, zInner]),
    leftHint
  );

  const rightHint = rx(normalize3([-dz, 0, Math.max(0.001, ow - iw)]));
  pushQuadSimple(
    acc,
    rx([ow, oh, zOuter]),
    rx([iw, ih, zInner]),
    rx([iw, -ih, zInner]),
    rx([ow, -oh, zOuter]),
    rightHint
  );
}

// ============================================================================
// Optical Crystal Block Geometry Accumulator (aFaceUV + aFacetType)
// ============================================================================

type CrystalAcc = {
  positions: number[];
  normals: number[];
  faceUVs: number[];
  facetTypes: number[];
};

function createCrystalAcc(): CrystalAcc {
  return { positions: [], normals: [], faceUVs: [], facetTypes: [] };
}

function pushCrystalTri(
  acc: CrystalAcc,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  uvA: Vec2,
  uvB: Vec2,
  uvC: Vec2,
  facetType: number,
  normalHint: Vec3
): void {
  let p1 = b;
  let p2 = c;
  let t1 = uvB;
  let t2 = uvC;
  let n = normalize3(cross3(sub3(p1, a), sub3(p2, a)));
  if (dot3(n, normalHint) < 0) {
    p1 = c;
    p2 = b;
    t1 = uvC;
    t2 = uvB;
    n = [-n[0], -n[1], -n[2]];
  }

  acc.positions.push(
    a[0], a[1], a[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2]
  );
  acc.normals.push(
    n[0], n[1], n[2],
    n[0], n[1], n[2],
    n[0], n[1], n[2]
  );
  acc.faceUVs.push(uvA[0], uvA[1], t1[0], t1[1], t2[0], t2[1]);
  acc.facetTypes.push(facetType, facetType, facetType);
}

function pushCrystalQuad(
  acc: CrystalAcc,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  uvA: Vec2,
  uvB: Vec2,
  uvC: Vec2,
  uvD: Vec2,
  facetType: number,
  normalHint: Vec3
): void {
  let v1 = b;
  let v2 = c;
  let v3 = d;
  let t1 = uvB;
  let t2 = uvC;
  let t3 = uvD;
  let n = normalize3(cross3(sub3(v1, a), sub3(v2, a)));
  if (dot3(n, normalHint) < 0) {
    v1 = d;
    v2 = c;
    v3 = b;
    t1 = uvD;
    t2 = uvC;
    t3 = uvB;
    n = [-n[0], -n[1], -n[2]];
  }

  acc.positions.push(
    a[0], a[1], a[2],
    v1[0], v1[1], v1[2],
    v2[0], v2[1], v2[2],
    a[0], a[1], a[2],
    v2[0], v2[1], v2[2],
    v3[0], v3[1], v3[2]
  );
  for (let i = 0; i < 6; i++) {
    acc.normals.push(n[0], n[1], n[2]);
    acc.facetTypes.push(facetType);
  }
  acc.faceUVs.push(
    uvA[0], uvA[1],
    t1[0], t1[1],
    t2[0], t2[1],
    uvA[0], uvA[1],
    t2[0], t2[1],
    t3[0], t3[1]
  );
}

function finalizeCrystalAcc(acc: CrystalAcc): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(acc.normals, 3));
  geo.setAttribute("aFaceUV", new THREE.Float32BufferAttribute(acc.faceUVs, 2));
  geo.setAttribute("aFacetType", new THREE.Float32BufferAttribute(acc.facetTypes, 1));
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// Optical Crystal Shell Dimensions (Preserving Exact VITRINE_DIMS Contract!)
// ============================================================================

const OUTER_RX = VITRINE_DIMS.outerW * 0.5; // 1.01
const OUTER_RY = VITRINE_DIMS.outerH * 0.5; // 1.68
const OUTER_CHAMFER = 0.102;
const OUTER_RXC = OUTER_RX - OUTER_CHAMFER; // 0.908
const OUTER_RYC = OUTER_RY - OUTER_CHAMFER; // 1.578

const INNER_CAVITY_RX = 0.946;
const INNER_CAVITY_RY = 1.412;
const INNER_CAVITY_CHAMFER_H = 0.156; // vertical 45-deg bevel from (0.790, y, 0.946) -> (0.946, y, 0.790)
const INNER_CAVITY_CHAMFER_V = 0.022;

/**
 * Watertight precision-ground 1:1.66 optical crystal vitrine block with exact
 * 45-degree chamfered edges and equilateral diamond-cut corner facets.
 * facetType: 0 = flat side face, 1 = 45-deg chamfer bevel, 2 = diamond corner, 3 = top/bottom flat cap.
 */
function buildChamferedCrystalBlock(
  rxHalf: number,
  ryHalf: number,
  chamferH: number,
  chamferV: number
): THREE.BufferGeometry {
  const acc = createCrystalAcc();
  const R = rxHalf;
  const H = ryHalf;
  const Rc = R - chamferH;
  const Hc = H - chamferV;
  const Rtop = R - chamferV;

  // Top & bottom flat caps (facetType = 3)
  pushCrystalQuad(
    acc,
    [-Rc, H, Rtop],
    [Rc, H, Rtop],
    [Rc, H, -Rtop],
    [-Rc, H, -Rtop],
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    3,
    [0, 1, 0]
  );
  pushCrystalQuad(
    acc,
    [-Rc, -H, -Rtop],
    [Rc, -H, -Rtop],
    [Rc, -H, Rtop],
    [-Rc, -H, Rtop],
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    3,
    [0, -1, 0]
  );

  for (let i = 0; i < 4; i++) {
    const rx = (v: Vec3) => rotateY90(v, i);

    // Flat side face (facetType = 0)
    pushCrystalQuad(
      acc,
      rx([-Rc, -Hc, R]),
      rx([Rc, -Hc, R]),
      rx([Rc, Hc, R]),
      rx([-Rc, Hc, R]),
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      0,
      rx([0, 0, 1])
    );

    // Top 45-deg chamfer (facetType = 1)
    pushCrystalQuad(
      acc,
      rx([-Rc, Hc, R]),
      rx([Rc, Hc, R]),
      rx([Rc, H, Rtop]),
      rx([-Rc, H, Rtop]),
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
      1,
      rx([0, 1, 1])
    );

    // Bottom 45-deg chamfer (facetType = 1)
    pushCrystalQuad(
      acc,
      rx([-Rc, -H, Rtop]),
      rx([Rc, -H, Rtop]),
      rx([Rc, -Hc, R]),
      rx([-Rc, -Hc, R]),
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
      1,
      rx([0, -1, 1])
    );

    // Vertical 45-deg chamfer (facetType = 1)
    pushCrystalQuad(
      acc,
      rx([Rc, -Hc, R]),
      rx([R, -Hc, Rc]),
      rx([R, Hc, Rc]),
      rx([Rc, Hc, R]),
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      1,
      rx([1, 0, 1])
    );

    // Top & bottom diamond-cut corner facets (facetType = 2)
    // Note: when chamferH == chamferV these are exact equilateral triangles;
    // when chamferH > chamferV (inner cavity) we bridge smoothly to the cap corner.
    pushCrystalTri(
      acc,
      rx([Rc, Hc, R]),
      rx([R, Hc, Rc]),
      rx([Rc, H, Rtop]),
      [1, 0],
      [-0.5, 0.866],
      [-0.5, -0.866],
      2,
      rx([1, 1, 1])
    );
    pushCrystalTri(
      acc,
      rx([Rc, -Hc, R]),
      rx([Rc, -H, Rtop]),
      rx([R, -Hc, Rc]),
      [1, 0],
      [-0.5, 0.866],
      [-0.5, -0.866],
      2,
      rx([1, -1, 1])
    );
  }

  return finalizeCrystalAcc(acc);
}

/**
 * 12 razor-crisp internal 45-degree optical wall miter planes bridging the
 * inner botanical chamber perimeter to the outer chamfered crystal block edges.
 * Strictly outside all 4 diorama windows (zero obstruction).
 */
function buildInternalCrystalWallMiters(): THREE.BufferGeometry {
  const acc = createCrystalAcc();
  const RoX = OUTER_RX - OUTER_CHAMFER * 0.48; // 0.961
  const RoY = OUTER_RY - OUTER_CHAMFER * 0.48; // 1.631
  const RiCorner = 0.790;
  const RiZ = 0.946;
  const RiY = 1.412;

  for (let i = 0; i < 4; i++) {
    const rx = (v: Vec3) => rotateY90(v, i);

    // 4 vertical corner diagonal crystal thickness miters
    pushCrystalQuad(
      acc,
      rx([RiCorner, -RiY, RiCorner]),
      rx([RoX, -RoY, RoX]),
      rx([RoX, RoY, RoX]),
      rx([RiCorner, RiY, RiCorner]),
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      1,
      rx([1, 0, -1])
    );

    // 4 top diagonal crystal wall miters
    pushCrystalQuad(
      acc,
      rx([-RiCorner, RiY, RiZ]),
      rx([RiCorner, RiY, RiZ]),
      rx([RoX, RoY, RoX]),
      rx([-RoX, RoY, RoX]),
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
      1,
      rx([0, 1, -1])
    );

    // 4 bottom diagonal crystal wall miters
    pushCrystalQuad(
      acc,
      rx([-RoX, -RoY, RoX]),
      rx([RoX, -RoY, RoX]),
      rx([RiCorner, -RiY, RiZ]),
      rx([-RiCorner, -RiY, RiZ]),
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
      1,
      rx([0, -1, -1])
    );
  }

  return finalizeCrystalAcc(acc);
}

/**
 * Watertight dark smoked-obsidian glass inner core seal & razor-thin hairline
 * window gasket framing all 4 botanical alcoves. Seals the backs, corners,
 * ceiling, and floor of the 4 curved sky cycloramas inside a sleek Greek-cross
 * core so the 4 outer vertical corners and top/bottom slabs remain deep, solid,
 * unobstructed water-clear optical crystal.
 */
function buildInnerCoreSealGeometry(): THREE.BufferGeometry {
  const acc = createAccumulator();
  const winW = VITRINE_DIMS.windowW * 0.5; // 0.77
  const winH = VITRINE_DIMS.windowH * 0.5; // 1.39
  const glassZ = VITRINE_DIMS.glassZ; // 0.93
  const backZ = glassZ - 0.01; // 0.92

  // Razor-thin hairline dark smoked-glass inner bezel (0.014 wide)
  const trimW = winW + 0.014; // 0.784
  const trimH = winH + 0.014; // 1.404
  const frontZ = 0.938;

  // Center top & bottom smoked-obsidian caps
  pushQuadSimple(
    acc,
    [-trimW, trimH, trimW],
    [trimW, trimH, trimW],
    [trimW, trimH, -trimW],
    [-trimW, trimH, -trimW],
    [0, 1, 0]
  );
  pushQuadSimple(
    acc,
    [-trimW, -trimH, -trimW],
    [trimW, -trimH, -trimW],
    [trimW, -trimH, trimW],
    [-trimW, -trimH, trimW],
    [0, -1, 0]
  );

  for (let i = 0; i < 4; i++) {
    const rx = (v: Vec3) => rotateY90(v, i);

    // 1. Hairline front dark-glass bezel ring framing each botanical window
    pushMiteredFrameRing(acc, i, trimW, trimH, frontZ, winW, winH, frontZ);

    // 2. Recessed window reveal walls sealing frontZ (0.938) -> cyclorama edge backZ (0.92)
    pushQuadSimple(
      acc,
      rx([-winW, winH, frontZ]),
      rx([-winW, -winH, frontZ]),
      rx([-winW, -winH, backZ]),
      rx([-winW, winH, backZ]),
      rx([1, 0, 0])
    );
    pushQuadSimple(
      acc,
      rx([winW, winH, backZ]),
      rx([winW, -winH, backZ]),
      rx([winW, -winH, frontZ]),
      rx([winW, winH, frontZ]),
      rx([-1, 0, 0])
    );
    pushQuadSimple(
      acc,
      rx([-winW, winH, backZ]),
      rx([winW, winH, backZ]),
      rx([winW, winH, frontZ]),
      rx([-winW, winH, frontZ]),
      rx([0, -1, 0])
    );
    pushQuadSimple(
      acc,
      rx([-winW, -winH, frontZ]),
      rx([winW, -winH, frontZ]),
      rx([winW, -winH, backZ]),
      rx([-winW, -winH, backZ]),
      rx([0, 1, 0])
    );

    // 3. Glazing back-stop bead sealing winH (1.39) cleanly to ceilY/floorY (1.38)
    const stopZ = glassZ - 0.002;
    pushQuadSimple(
      acc,
      rx([-winW, winH, stopZ]),
      rx([-winW, VITRINE_DIMS.ceilY, stopZ]),
      rx([winW, VITRINE_DIMS.ceilY, stopZ]),
      rx([winW, winH, stopZ]),
      rx([0, 0, 1])
    );
    pushQuadSimple(
      acc,
      rx([-winW, VITRINE_DIMS.floorY, stopZ]),
      rx([-winW, -winH, stopZ]),
      rx([winW, -winH, stopZ]),
      rx([winW, VITRINE_DIMS.floorY, stopZ]),
      rx([0, 0, 1])
    );

    // 4. Recessed Greek-cross vertical sidewalls sealing the interior inside the thick crystal corners
    pushQuadSimple(
      acc,
      rx([trimW, -trimH, frontZ]),
      rx([trimW, -trimH, trimW]),
      rx([trimW, trimH, trimW]),
      rx([trimW, trimH, frontZ]),
      rx([1, 0, 0])
    );
    pushQuadSimple(
      acc,
      rx([-trimW, -trimH, trimW]),
      rx([-trimW, -trimH, frontZ]),
      rx([-trimW, trimH, frontZ]),
      rx([-trimW, trimH, trimW]),
      rx([-1, 0, 0])
    );

    // 5. Top & bottom Greek-cross arm caps sealing each chamber roof & plinth
    pushQuadSimple(
      acc,
      rx([-trimW, trimH, frontZ]),
      rx([trimW, trimH, frontZ]),
      rx([trimW, trimH, trimW]),
      rx([-trimW, trimH, trimW]),
      [0, 1, 0]
    );
    pushQuadSimple(
      acc,
      rx([-trimW, -trimH, trimW]),
      rx([trimW, -trimH, trimW]),
      rx([trimW, -trimH, frontZ]),
      rx([-trimW, -trimH, frontZ]),
      [0, -1, 0]
    );
  }

  return finalizeGeometry(acc, false);
}

// ============================================================================
// Worker-Safe Procedural Optical Maps
// ============================================================================

/**
 * Ultra-clear museum inner anti-reflective glaze maps:
 * 98.8% crystal clear across the botanical diorama + crisp whisper-fine inner
 * glass perimeter catchlight so zero haze dims the sunlit dioramas.
 */
function createInnerGlazeOpticalMaps(): {
  alphaMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const size = 128;
  const alphaData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  const smoothstep = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);

      let alpha = 0.010;
      const edgeL = Math.pow(Math.max(0, 1 - u / 0.022), 2.5) * 0.14 * smoothstep(0.02, 0.12, v);
      const edgeT = Math.pow(Math.max(0, 1 - (1 - v) / 0.016), 2.5) * 0.13;
      const edgeR = Math.pow(Math.max(0, 1 - (1 - u) / 0.020), 2.6) * 0.09 * smoothstep(0.02, 0.12, v);
      const microRim =
        (u < 0.009 || u > 0.991 || v > 0.992 ? 0.08 : 0) * smoothstep(0.02, 0.14, v);
      alpha += Math.max(edgeL, edgeT, edgeR) + microRim;

      const aByte = Math.round(Math.max(0, Math.min(0.28, alpha)) * 255);
      const rByte = Math.round(Math.max(0.24, 0.92 - alpha * 1.6) * 255);

      const idx = (y * size + x) * 4;
      alphaData[idx] = aByte;
      alphaData[idx + 1] = aByte;
      alphaData[idx + 2] = aByte;
      alphaData[idx + 3] = 255;

      roughData[idx] = rByte;
      roughData[idx + 1] = rByte;
      roughData[idx + 2] = rByte;
      roughData[idx + 3] = 255;
    }
  }

  const alphaMap = new THREE.DataTexture(alphaData, size, size, THREE.RGBAFormat);
  alphaMap.colorSpace = THREE.NoColorSpace;
  alphaMap.magFilter = THREE.LinearFilter;
  alphaMap.minFilter = THREE.LinearMipmapLinearFilter;
  alphaMap.generateMipmaps = true;
  alphaMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;

  return { alphaMap, roughnessMap };
}

function createEmptyTransparentTexture(): THREE.DataTexture {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// WATER-CLEAR Thick Optical Crystal Border GLSL Shaders (Tuned for Dark Pond!)
// ============================================================================

const SMOKED_CORE_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SMOKED_CORE_FRAG = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 3.2);

    // Sleek, deep glossy midnight-obsidian smoked glass seal (never chalky slate grey!)
    vec3 deepObsidian = vec3(0.012, 0.026, 0.044);
    vec3 midnightGlass = vec3(0.036, 0.072, 0.118);
    vec3 crystalSheen = vec3(0.48, 0.72, 0.88);

    vec3 keyDir = normalize(vec3(-0.48, 0.76, 0.58));
    vec3 topDir = normalize(vec3(0.06, 0.96, 0.24));
    float specKey = pow(max(dot(N, normalize(keyDir + V)), 0.0), 96.0);
    float specTop = pow(max(dot(N, normalize(topDir + V)), 0.0), 54.0);

    float hGrad = clamp((vLocalPos.y + 1.45) / 2.90, 0.0, 1.0);
    vec3 col = mix(deepObsidian, midnightGlass, 0.18 + 0.24 * hGrad + 0.36 * fresnel);
    col += crystalSheen * (fresnel * 0.14 + specKey * 0.42 + specTop * 0.24);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CRYSTAL_VERTEX_SHADER = /* glsl */ `
  attribute vec2 aFaceUV;
  attribute float aFacetType;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec2 vFaceUV;
  varying float vFacetType;

  void main() {
    vLocalPos = position;
    vFaceUV = aFaceUV;
    vFacetType = aFacetType;

    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const CRYSTAL_OPTICS_GLSL = /* glsl */ `
  vec3 sampleDichroicSpectrum(float phase) {
    float p = fract(phase);
    vec3 cCyan   = vec3(0.34, 0.92, 1.00); // crisp optical cyan
    vec3 cSapph  = vec3(0.32, 0.54, 1.00); // jewel cobalt
    vec3 cViolet = vec3(0.72, 0.52, 1.00); // crystalline violet
    vec3 cAmber  = vec3(1.00, 0.78, 0.42); // warm optical amber-gold

    if (p < 0.25) {
      return mix(cCyan, cSapph, smoothstep(0.0, 0.25, p));
    } else if (p < 0.50) {
      return mix(cSapph, cViolet, smoothstep(0.25, 0.50, p));
    } else if (p < 0.75) {
      return mix(cViolet, cAmber, smoothstep(0.50, 0.75, p));
    }
    return mix(cAmber, cCyan, smoothstep(0.75, 1.0, p));
  }

  // High-contrast dark-field + bright-field optical crystal environment:
  // Razor-sharp obsidian TIR stripes juxtaposed with luminous ice-white studio softboxes
  // so thick beveled crystal edges gleam unmistakably against the dark #041315 pond!
  vec3 sampleCrystalTIR(vec3 R) {
    vec3 col = mix(vec3(0.09, 0.16, 0.24), vec3(0.92, 0.97, 1.00), smoothstep(-0.22, 0.45, R.y));

    // Crisp dark TIR refractive horizon trough
    float darkHorizon = exp(-pow((R.y + 0.06) / 0.11, 2.0));
    col = mix(col, vec3(0.04, 0.08, 0.14), darkHorizon * 0.88);

    // Secondary narrow dark TIR vertical bands
    float darkBarL = exp(-pow((R.x + 0.48) / 0.08, 2.0)) * (1.0 - smoothstep(0.45, 0.80, abs(R.y)));
    float darkBarR = exp(-pow((R.x - 0.56) / 0.08, 2.0)) * (1.0 - smoothstep(0.45, 0.80, abs(R.y)));
    col = mix(col, vec3(0.05, 0.10, 0.17), clamp(darkBarL + darkBarR, 0.0, 1.0) * 0.82);

    // Pure luminous white studio softbox bars flanking the dark TIR stripes
    float whiteTop = smoothstep(0.56, 0.82, R.y);
    float whiteLeft = exp(-pow((R.x + 0.22) / 0.075, 2.0)) * smoothstep(-0.25, 0.65, R.y);
    float whiteRight = exp(-pow((R.x - 0.76) / 0.065, 2.0)) * smoothstep(-0.30, 0.55, R.y);
    col = mix(col, vec3(1.0), clamp(whiteTop * 0.96 + whiteLeft * 0.92 + whiteRight * 0.88, 0.0, 1.0));

    return col;
  }
`;

/**
 * Outer Water-Clear Optical Crystal Vitrine Front Pass (2.02 x 3.36 x 2.02, renderOrder: 12):
 * - Open diorama window interior (|u| < 0.77, |y| < 1.39) stays ~98.5% WATER-CLEAR
 *   so all 4 sunlit botanical dioramas shine at 100% crispness and vibrancy.
 * - Solid thick crystal perimeter frame, 45-degree diamond bevels, and corner facets
 *   gleam with crisp bright-field ice-white Fresnel ridges, dark internal TIR stripes,
 *   and localized jewel-like cyan/violet/amber prismatic edge dispersion!
 */
const OUTER_CRYSTAL_FRONT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uViewAngleY;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec2 vFaceUV;
  varying float vFacetType;

  ${CRYSTAL_OPTICS_GLSL}

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.2);
    float grazing = pow(1.0 - ndotv, 4.0);

    vec3 R = reflect(-V, N);
    vec3 tirEnv = sampleCrystalTIR(R);

    // Localized jewel-like chromatic prism dispersion strictly along beveled edges & thick crystal walls
    float phase =
      ndotv * 1.90 +
      dot(vLocalPos, vec3(0.54, 0.44, 0.48)) +
      R.x * 0.62 +
      uViewAngleY * 0.22 +
      sin(uTime * 0.35) * 0.025;
    vec3 prism = sampleDichroicSpectrum(phase);
    float cornerBias = smoothstep(0.46, 0.96, max(abs(vLocalPos.x), abs(vLocalPos.z)));
    float causticPocket = clamp(
      pow(0.5 + 0.5 * sin(vLocalPos.y * 2.8 + vLocalPos.x * 2.4 + vLocalPos.z * 2.6 + R.x * 2.2), 1.55) +
      cornerBias * 0.34,
      0.0,
      1.0
    );

    // Crisp studio softbox speculars
    vec3 keyDir = normalize(vec3(-0.48, 0.74, 0.58));
    vec3 rimDir = normalize(vec3(0.76, 0.34, 0.44));
    vec3 topDir = normalize(vec3(0.06, 0.97, 0.22));

    float specKey = pow(max(dot(N, normalize(keyDir + V)), 0.0), 112.0);
    float specRim = pow(max(dot(N, normalize(rimDir + V)), 0.0), 68.0);
    float specTop = pow(max(dot(N, normalize(topDir + V)), 0.0), 48.0);

    // Facet classification: 0 = side flat, 1 = 45-deg bevel, 2 = corner triangle, 3 = top/bottom cap
    float isSideFlat = 1.0 - smoothstep(0.5, 0.9, vFacetType);
    float isBevel    = smoothstep(0.5, 0.9, vFacetType) * (1.0 - smoothstep(1.1, 1.5, vFacetType));
    float isCorner   = smoothstep(1.5, 1.9, vFacetType) * (1.0 - smoothstep(2.1, 2.5, vFacetType));
    float isCapFlat  = smoothstep(2.5, 2.9, vFacetType);

    // Uniform world-space distance from chamfer ridge on flat faces (identical thickness top/bottom & left/right!)
    float flatHalfW = ${OUTER_RXC.toFixed(4)};
    float flatHalfH = mix(${OUTER_RYC.toFixed(4)}, ${OUTER_RXC.toFixed(4)}, isCapFlat);
    float distEdgeX = (1.0 - abs(vFaceUV.x)) * flatHalfW;
    float distEdgeY = (1.0 - abs(vFaceUV.y)) * flatHalfH;
    float edgeDist  = min(distEdgeX, distEdgeY);

    // Distinguish open diorama window (98.8% water-clear!) vs solid thick crystal border margin!
    float localSideX = abs(vFaceUV.x) * flatHalfW;
    float localSideY = abs(vFaceUV.y) * flatHalfH;
    float inBorderX  = smoothstep(0.774, 0.802, localSideX);
    float inBorderY  = smoothstep(1.394, 1.422, localSideY);
    float isSolidBorder = clamp(max(inBorderX, inBorderY), 0.0, 1.0) * isSideFlat + isCapFlat;

    // Razor-sharp outer chamfer ridge lines on flat faces (no ghost inner border on front plane!)
    float whiteCreaseLine = (1.0 - smoothstep(0.000, 0.020, edgeDist)) * (isSideFlat + isCapFlat);
    float darkCreaseLine  = exp(-pow((edgeDist - 0.030) / 0.014, 2.0)) * (isSideFlat + isCapFlat);
    float edgeDispersion  = (1.0 - smoothstep(0.006, 0.105, edgeDist)) * (isSideFlat + isCapFlat);

    // Subtle crisp diagonal studio skylight glint across open window (keeps dioramas 100% vivid!)
    float diagShift = sin(uViewAngleY * 1.1 + 0.35) * 0.28;
    float diagCoord = vFaceUV.x * 0.74 - vFaceUV.y * 0.64 + diagShift;
    float upperFade = smoothstep(-0.32, 0.32, vFaceUV.y); // stays off lower typography!
    float razorStreak = exp(-pow((diagCoord - 0.16) / 0.022, 2.0)) * 0.068 * upperFade;
    float softStreak  = exp(-pow((diagCoord + 0.26) / 0.105, 2.0)) * 0.028 * upperFade;
    float faceSheen   = (razorStreak + softStreak) * isSideFlat;

    // 45-deg diamond chamfer optical bands (heavy K9 optical crystal contrast!)
    float bevelSeamWhite = smoothstep(0.82, 1.0, abs(vFaceUV.x)) * isBevel;
    float bevelDarkTIR   = exp(-pow((abs(vFaceUV.x) - 0.36) / 0.20, 2.0)) * isBevel;
    float bevelOuterEdge = smoothstep(0.55, 0.94, abs(vFaceUV.x)) * isBevel;
    float cornerEdge     = smoothstep(0.66, 1.0, length(vFaceUV)) * isCorner;

    vec3 obsidianTIR  = vec3(0.042, 0.088, 0.155);
    vec3 crystalIce   = vec3(0.78, 0.93, 1.00);
    vec3 pureWhite    = vec3(0.985, 0.996, 1.00);

    // 1. Flat faces (open window 98.8% transparent; thick crystal slab crystal-clear + crisp outer ridge!)
    vec3 flatCol = mix(crystalIce, tirEnv, 0.50);
    flatCol = mix(flatCol, obsidianTIR, clamp(darkCreaseLine * 0.78, 0.0, 0.84));
    flatCol = mix(flatCol, prism, clamp((edgeDispersion * 0.76 + grazing * 0.78) * causticPocket * (0.20 + 0.80 * isSolidBorder), 0.0, 0.88));
    flatCol = mix(flatCol, pureWhite, clamp(whiteCreaseLine * 0.96 + faceSheen * 9.0, 0.0, 1.0));

    float windowAlpha = 0.010 + faceSheen * (0.78 + 0.22 * fresnel);
    float borderAlpha =
      0.042 +
      fresnel * 0.20 +
      grazing * 0.26 +
      whiteCreaseLine * 0.76 +
      darkCreaseLine * 0.34 +
      edgeDispersion * (0.16 + 0.30 * fresnel) * causticPocket;
    float flatAlpha = mix(windowAlpha, borderAlpha, isSolidBorder);

    // 2. 45-degree diamond bevels: razor-crisp diamond ridges + deep dark TIR + jewel prism dispersion!
    vec3 bevelCol = mix(crystalIce, tirEnv, 0.72);
    bevelCol = mix(bevelCol, obsidianTIR, bevelDarkTIR * 0.72);
    bevelCol = mix(bevelCol, prism, clamp((0.34 + 0.58 * fresnel) * causticPocket * (0.45 + 0.55 * bevelOuterEdge), 0.0, 0.88));
    bevelCol = mix(bevelCol, pureWhite, clamp(bevelSeamWhite * 0.96 + specKey * 1.25 + specTop * 0.95 + specRim * 0.75, 0.0, 0.99));

    float bevelAlpha =
      0.20 +
      bevelDarkTIR * 0.32 +
      bevelSeamWhite * 0.64 +
      fresnel * 0.38 +
      causticPocket * 0.22 * (0.45 + 0.55 * fresnel) +
      specKey * 0.36 +
      specTop * 0.26;

    // 3. Equilateral diamond-cut corners: bright jewel-cut prism facet
    vec3 cornerCol = mix(crystalIce, tirEnv, 0.58);
    cornerCol = mix(cornerCol, prism, clamp(0.52 * causticPocket + 0.28 * fresnel, 0.0, 0.84));
    cornerCol = mix(cornerCol, pureWhite, clamp(cornerEdge * 0.94 + specKey * 1.25 + specTop * 0.90, 0.0, 0.99));
    float cornerAlpha = 0.36 + fresnel * 0.42 + cornerEdge * 0.38 + specKey * 0.28;

    float isAnyFlat = clamp(isSideFlat + isCapFlat, 0.0, 1.0);
    vec3 col = flatCol * isAnyFlat + bevelCol * isBevel + cornerCol * isCorner;
    float alpha = flatAlpha * isAnyFlat + bevelAlpha * isBevel + cornerAlpha * isCorner;

    // Keep specular glints focused on crystal border/bevels, whisper-subtle on open window
    float specMask = mix(0.20, 1.0, clamp(isSolidBorder + isBevel + isCorner, 0.0, 1.0));
    float totalSpec = clamp((specKey + specRim * 0.48 + specTop * 0.44) * specMask, 0.0, 1.0);
    col = mix(col, pureWhite, totalSpec * 0.90);
    alpha = clamp(alpha + totalSpec * 0.30, 0.010, 0.94);

    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Outer Crystal Back-Pass Shader (2.02 x 3.36 x 2.02, BackSide, renderOrder: 5):
 * 100% discarded across open flat back walls (zero haze!) — draws ONLY the sharp
 * refracted far-side 45-deg bevel ridges & prism caustics visible through the thick
 * solid crystal corners and top/bottom crystal slabs!
 */
const OUTER_CRYSTAL_BACK_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uViewAngleY;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec2 vFaceUV;
  varying float vFacetType;

  ${CRYSTAL_OPTICS_GLSL}

  void main() {
    vec3 N = -normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.0);
    vec3 R = reflect(-V, N);

    float isSideFlat = 1.0 - smoothstep(0.5, 0.9, vFacetType);
    float isBevel    = smoothstep(0.5, 0.9, vFacetType) * (1.0 - smoothstep(2.1, 2.5, vFacetType));
    float isCapFlat  = smoothstep(2.5, 2.9, vFacetType);
    float isAnyFlat  = clamp(isSideFlat + isCapFlat, 0.0, 1.0);

    float flatHalfW = ${OUTER_RXC.toFixed(4)};
    float flatHalfH = mix(${OUTER_RYC.toFixed(4)}, ${OUTER_RXC.toFixed(4)}, isCapFlat);
    float edgeDist  = min((1.0 - abs(vFaceUV.x)) * flatHalfW, (1.0 - abs(vFaceUV.y)) * flatHalfH);

    float flatCrease   = (1.0 - smoothstep(0.0, 0.042, edgeDist)) * isAnyFlat;
    float bevelDarkBar = exp(-pow((abs(vFaceUV.x) - 0.34) / 0.24, 2.0)) * isBevel;
    float bevelEdge    = smoothstep(0.76, 1.0, abs(vFaceUV.x)) * isBevel;

    float phase =
      (1.0 - ndotv) * 1.75 +
      dot(vLocalPos, vec3(-0.56, 0.44, 0.50)) -
      uViewAngleY * 0.24 +
      cos(uTime * 0.35) * 0.025;
    vec3 prism = sampleDichroicSpectrum(phase);
    float causticPocket = pow(0.5 + 0.5 * sin(vLocalPos.y * 3.4 + vLocalPos.x * 3.2), 1.75);

    vec3 tirEnv = sampleCrystalTIR(R);
    vec3 col = mix(vec3(0.42, 0.68, 0.86), tirEnv, 0.48);
    col = mix(col, prism, clamp((0.30 + 0.52 * isBevel) * causticPocket, 0.0, 0.82));
    col = mix(col, vec3(0.95, 0.99, 1.0), clamp(bevelEdge * 0.78 + flatCrease * 0.62, 0.0, 0.92));

    float alpha =
      flatCrease * 0.22 +
      bevelDarkBar * (0.14 + 0.18 * fresnel) +
      bevelEdge * 0.34 +
      isBevel * causticPocket * 0.20;

    if (alpha < 0.015) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.48));
  }
`;

/**
 * Inner Crystal Cavity Rim Shader (renderOrder: 6):
 * Draws ONLY the razor-sharp double-refraction ice-silver & prism optical edge
 * lines framing the thick crystal inner wall — 100% discarded across the open window!
 */
const INNER_CAVITY_GLASS_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uViewAngleY;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec2 vFaceUV;
  varying float vFacetType;

  ${CRYSTAL_OPTICS_GLSL}

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.0);
    vec3 R = reflect(-V, N);

    float isSideFlat = 1.0 - smoothstep(0.5, 0.9, vFacetType);
    float isBevel    = smoothstep(0.5, 0.9, vFacetType) * (1.0 - smoothstep(2.1, 2.5, vFacetType));
    float isCapFlat  = smoothstep(2.5, 2.9, vFacetType);
    float isAnyFlat  = clamp(isSideFlat + isCapFlat, 0.0, 1.0);

    float flatHalfW = ${(INNER_CAVITY_RX - INNER_CAVITY_CHAMFER_H).toFixed(4)};
    float flatHalfH = mix(${(INNER_CAVITY_RY - INNER_CAVITY_CHAMFER_V).toFixed(4)}, ${(INNER_CAVITY_RX - INNER_CAVITY_CHAMFER_V).toFixed(4)}, isCapFlat);
    float edgeDist  = min((1.0 - abs(vFaceUV.x)) * flatHalfW, (1.0 - abs(vFaceUV.y)) * flatHalfH);

    // Razor-thin luminous + dark internal crystal cavity lip (100% clear over open diorama, zero haze in corner!)
    float whiteLine  = (1.0 - smoothstep(0.0, 0.014, edgeDist)) * isAnyFlat;
    float darkLine   = exp(-pow((edgeDist - 0.020) / 0.010, 2.0)) * isAnyFlat;
    float bevelWhite = smoothstep(0.84, 1.0, abs(vFaceUV.x)) * isBevel;
    float bevelBody  = exp(-pow(vFaceUV.x / 0.36, 2.0)) * isBevel;

    float phase =
      ndotv * 1.45 +
      dot(vLocalPos, vec3(0.45, -0.36, 0.42)) +
      uViewAngleY * 0.18;
    vec3 prism = sampleDichroicSpectrum(phase);
    float causticPocket = pow(0.5 + 0.5 * sin(vLocalPos.y * 3.8 - vLocalPos.z * 3.1), 1.85);

    vec3 env = sampleCrystalTIR(R);
    vec3 flatCol = mix(vec3(0.08, 0.16, 0.26), prism, 0.30 * causticPocket);
    flatCol = mix(flatCol, vec3(0.94, 0.99, 1.0), whiteLine * 0.90);

    vec3 bevelCol = mix(vec3(0.18, 0.34, 0.48), env, 0.45);
    bevelCol = mix(bevelCol, prism, 0.52 * causticPocket);
    bevelCol = mix(bevelCol, vec3(0.98, 1.0, 1.0), bevelWhite * 0.86);

    float flatAlpha = whiteLine * 0.36 + darkLine * 0.22;
    float bevelAlpha = bevelBody * (0.05 + 0.12 * fresnel) + bevelWhite * 0.32 + isBevel * causticPocket * 0.08;

    vec3 col = flatCol * isAnyFlat + bevelCol * isBevel;
    float alpha = flatAlpha * isAnyFlat + bevelAlpha * isBevel;

    if (alpha < 0.014) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.58));
  }
`;

/**
 * Internal 45-Degree Thick-Wall Miter Shader (renderOrder: 7):
 * Razor-crisp silver-ice diagonal corner refraction edge lines + localized cyan/amber
 * spectral glints shooting through the thick solid water-clear crystal wall corners!
 */
const INTERNAL_MITER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uViewAngleY;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec2 vFaceUV;

  ${CRYSTAL_OPTICS_GLSL}

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

    // Sharp optical internal wall seams & delicate dispersion streaks — keep open miter clear!
    float outerSeam    = smoothstep(0.82, 1.0, abs(vFaceUV.x));
    float innerRibbon  = exp(-pow((vFaceUV.x + 0.22) / 0.20, 2.0));
    float endFeather   = 1.0 - smoothstep(0.84, 1.0, abs(vFaceUV.y));

    float phase =
      ndotv * 1.7 +
      dot(vLocalPos, vec3(0.58, 0.40, -0.48)) +
      uViewAngleY * 0.24 +
      sin(uTime * 0.36) * 0.03;
    vec3 prism = sampleDichroicSpectrum(phase);
    float causticPocket = pow(0.5 + 0.5 * sin(vLocalPos.y * 3.6 + vLocalPos.x * 2.8), 1.8);

    vec3 col = mix(vec3(0.52, 0.78, 0.94), prism, 0.54 * causticPocket);
    col = mix(col, vec3(0.98, 1.0, 1.0), outerSeam * 0.88);

    float grazing = 0.28 + 0.72 * pow(1.0 - ndotv, 1.5);
    float alpha = (innerRibbon * 0.12 + outerSeam * 0.28 + causticPocket * 0.14) * grazing * endFeather;

    if (alpha < 0.012) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.38));
  }
`;

// ============================================================================
// Seamless Curved Concave Atmospheric Sky Cycloramas (Exact 4 Botanical Palettes)
// ============================================================================

type SkyShaderPalette = {
  zenith: number;
  upper: number;
  mid: number;
  horizon: number;
  sunColor: number;
  sunPos: [number, number];
  sunStrength: number;
};

const FACE_SKY_SHADERS: readonly SkyShaderPalette[] = [
  // Face 0: Sunlit Austin sky (#7BAAC8 -> #C9DCE2 -> #E9DEC4)
  {
    zenith: 0x7baac8,
    upper: 0xa4c6da,
    mid: 0xc9dce2,
    horizon: 0xe9dec4,
    sunColor: 0xfff3d8,
    sunPos: [0.36, 0.30],
    sunStrength: 0.18,
  },
  // Face 1: Crisp morning gold-to-periwinkle
  {
    zenith: 0x7e97c7,
    upper: 0xacbee0,
    mid: 0xdce2e5,
    horizon: 0xf2d9ab,
    sunColor: 0xfff0cc,
    sunPos: [0.62, 0.28],
    sunStrength: 0.20,
  },
  // Face 2: Warm golden-hour amber-to-soft-sky
  {
    zenith: 0x7298b8,
    upper: 0xa8c0ce,
    mid: 0xdcd3c3,
    horizon: 0xecb277,
    sunColor: 0xffe4b5,
    sunPos: [0.50, 0.22],
    sunStrength: 0.22,
  },
  // Face 3: Crisp alpine azure-to-misty-white
  {
    zenith: 0x6596c2,
    upper: 0x9bc2dd,
    mid: 0xd3e4ec,
    horizon: 0xf4f5f0,
    sunColor: 0xfdfeff,
    sunPos: [0.42, 0.38],
    sunStrength: 0.14,
  },
];

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uUpper;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec2 uSunPos;
  uniform float uSunStrength;

  varying vec2 vUv;

  void main() {
    float v = clamp(vUv.y, 0.0, 1.0);
    float u = clamp(vUv.x, 0.0, 1.0);

    // Seamless 4-stop smoothstep vertical sky gradient (zero creases, zero banding)
    vec3 col = mix(uHorizon, uMid, smoothstep(0.06, 0.50, v));
    col = mix(col, uUpper, smoothstep(0.48, 0.78, v));
    col = mix(col, uZenith, smoothstep(0.74, 1.00, v));

    // Soft painterly sunlit atmospheric glow behind diorama
    vec2 d = (vec2(u, v) - uSunPos) * vec2(1.15, 1.45);
    float sunGlow = pow(max(0.0, 1.0 - length(d) / 0.88), 2.2) * uSunStrength;
    col = mix(col, uSunColor, sunGlow);

    // Whisper-soft horizontal sunlit cloud veil in upper-mid sky
    float veilBand = exp(-pow((v - 0.52) / 0.19, 2.0));
    float veilWave = 0.5 + 0.30 * sin(u * 6.28318 * 1.4 + 0.8) + 0.20 * sin(u * 6.28318 * 3.1 - v * 5.0);
    col = mix(col, vec3(0.985, 0.980, 0.970), veilBand * veilWave * 0.055);

    // Crisp cool-optical recessed shadowbox ambient occlusion along crystal chamber perimeter
    float sideEdge = min(u, 1.0 - u);
    float sideAO = 1.0 - pow(1.0 - smoothstep(0.0, 0.14, sideEdge), 2.1) * 0.17;
    float topAO = 1.0 - pow(smoothstep(0.86, 1.0, v), 2.0) * 0.14;
    float bottomAO = 1.0 - pow(1.0 - smoothstep(0.0, 0.08, v), 2.0) * 0.08;
    vec3 aoTint = vec3(0.90, 0.95, 1.00);
    float aoFactor = sideAO * topAO * bottomAO;
    col = mix(col * aoTint * 0.78, col, aoFactor);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createSkyCycloramaMaterial(palette: SkyShaderPalette): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color(palette.zenith) },
      uUpper: { value: new THREE.Color(palette.upper) },
      uMid: { value: new THREE.Color(palette.mid) },
      uHorizon: { value: new THREE.Color(palette.horizon) },
      uSunColor: { value: new THREE.Color(palette.sunColor) },
      uSunPos: { value: new THREE.Vector2(palette.sunPos[0], palette.sunPos[1]) },
      uSunStrength: { value: palette.sunStrength },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.FrontSide,
    depthWrite: true,
    toneMapped: true,
  });
}

// ============================================================================
// Gently Drifting Sunlit Cloud Cutout Layers (Strictly Inside Curved Alcoves)
// ============================================================================

type CloudChamberPalette = {
  sunTint: number;
  shadowTint: number;
  brightness: number;
  /** Base U positions for [farWisp, midBank, nearPuff] */
  baseU: [number, number, number];
};

const FACE_CLOUD_PALETTES: readonly CloudChamberPalette[] = [
  // Face 0: Sunlit Austin sky
  {
    sunTint: 0xffffff,
    shadowTint: 0xe6f0f8,
    brightness: 1.08,
    baseU: [0.28, 0.72, 0.34],
  },
  // Face 1: Crisp morning gold-to-periwinkle
  {
    sunTint: 0xfffcf2,
    shadowTint: 0xe4ebf7,
    brightness: 1.09,
    baseU: [0.68, 0.28, 0.70],
  },
  // Face 2: Warm golden-hour amber-to-soft-sky
  {
    sunTint: 0xfff9ee,
    shadowTint: 0xf2e9dc,
    brightness: 1.09,
    baseU: [0.30, 0.62, 0.24],
  },
  // Face 3: Crisp alpine azure-to-misty-white
  {
    sunTint: 0xffffff,
    shadowTint: 0xe2effa,
    brightness: 1.10,
    baseU: [0.26, 0.68, 0.42],
  },
];

type CloudLayerSpec = {
  /** Forward offset from sky cyclorama at x=0 (strictly < Z_MIN - alcoveBackZ = 0.045) */
  dzCenter: number;
  /** Texture index into [puffA, puffB, wispC] */
  textureIndex: 0 | 1 | 2;
  renderOrder: number;
  speed: number;
  period: number;
  opacity: number;
  cloud1: { offsetU: number; centerV: number; widthU: number; flipX: number; bobPhase: number };
  cloud2: { offsetU: number; centerV: number; widthU: number; flipX: number; bobPhase: number };
};

// Natural aspect ratio factor: cyclorama arc (~2.08) / (height 2.76 * cloud texture aspect 2.0) = 0.377
const CLOUD_UV_ASPECT = 0.377;

const CLOUD_LAYER_SPECS: readonly CloudLayerSpec[] = [
  // Layer 0: Far high-altitude delicate wisps (cloud-wisp-c.webp)
  {
    dzCenter: 0.010,
    textureIndex: 2,
    renderOrder: -3,
    speed: 0.014,
    period: 1.62,
    opacity: 0.72,
    cloud1: { offsetU: 0.0, centerV: 0.87, widthU: 0.60, flipX: 1, bobPhase: 0.4 },
    cloud2: { offsetU: 0.81, centerV: 0.81, widthU: 0.52, flipX: -1, bobPhase: 2.6 },
  },
  // Layer 1: Mid broad sunlit cumulus bank (cloud-puff-b.webp)
  {
    dzCenter: 0.022,
    textureIndex: 1,
    renderOrder: -2,
    speed: 0.020,
    period: 1.62,
    opacity: 0.82,
    cloud1: { offsetU: 0.0, centerV: 0.66, widthU: 0.68, flipX: 1, bobPhase: 1.5 },
    cloud2: { offsetU: 0.81, centerV: 0.60, widthU: 0.58, flipX: -1, bobPhase: 4.1 },
  },
  // Layer 2: Near sculpted cumulus cluster (cloud-puff-a.webp)
  {
    dzCenter: 0.034,
    textureIndex: 0,
    renderOrder: -1,
    speed: 0.026,
    period: 1.62,
    opacity: 0.86,
    cloud1: { offsetU: 0.0, centerV: 0.77, widthU: 0.56, flipX: 1, bobPhase: 2.9 },
    cloud2: { offsetU: 0.81, centerV: 0.71, widthU: 0.48, flipX: -1, bobPhase: 5.2 },
  },
];

const CLOUD_LAYER_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CLOUD_LAYER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uCloudTex;
  uniform float uHasTexture;
  uniform vec3 uSunTint;
  uniform vec3 uShadowTint;
  uniform vec4 uLayerParams; // x: speed, y: period, z: opacity, w: brightness
  uniform vec4 uCloud1;      // x: baseU, y: centerV, z: widthU, w: heightV
  uniform vec4 uCloud2;      // x: baseU, y: centerV, z: widthU, w: heightV
  uniform vec4 uCloudMeta;   // x: flip1, y: flip2, z: bobPhase1, w: bobPhase2

  varying vec2 vUv;

  vec4 sampleDriftingCloud(vec4 spec, float flipX, float bobPhase) {
    float period = uLayerParams.y;
    float trackStart = -0.28;
    float wrapped = fract((spec.x + uTime * uLayerParams.x - trackStart) / period) * period + trackStart;
    float bobV = sin(uTime * 0.42 + bobPhase) * 0.0045;

    float lu = (vUv.x - wrapped) / spec.z;
    if (flipX < 0.0) lu = -lu;
    lu += 0.5;
    float lv = (vUv.y - (spec.y + bobV)) / spec.w + 0.5;

    if (lu <= 0.002 || lu >= 0.998 || lv <= 0.002 || lv >= 0.998) {
      return vec4(0.0);
    }

    vec4 s = texture2D(uCloudTex, vec2(lu, lv));
    // Soft feather inside sprite borders so bilinear clamping never creates a sharp seam
    float padU = smoothstep(0.002, 0.045, lu) * smoothstep(0.998, 0.955, lu);
    float padV = smoothstep(0.002, 0.06, lv) * smoothstep(0.998, 0.94, lv);
    s.a *= padU * padV;
    return s;
  }

  void main() {
    if (uHasTexture < 0.5) discard;

    vec4 c1 = sampleDriftingCloud(uCloud1, uCloudMeta.x, uCloudMeta.z);
    vec4 c2 = sampleDriftingCloud(uCloud2, uCloudMeta.y, uCloudMeta.w);

    // Porter-Duff over composite of the two staggered clouds on this depth layer
    float outA = c1.a + c2.a * (1.0 - c1.a);
    if (outA < 0.003) discard;

    vec3 premul = c1.rgb * c1.a + c2.rgb * c2.a * (1.0 - c1.a);
    vec3 texRgb = premul / max(outA, 0.0001);

    // Lift sunlit airiness slightly & harmonize highlight/shadow with this chamber's sky palette
    vec3 airyRgb = mix(texRgb, vec3(0.99, 0.99, 1.0), 0.22);
    float lum = dot(airyRgb, vec3(0.299, 0.587, 0.114));
    vec3 chamberTint = mix(uShadowTint, uSunTint, smoothstep(0.45, 0.90, lum));
    vec3 col = airyRgb * chamberTint * uLayerParams.w;

    // Luminous atmospheric silver-lining scattering on wispy translucent edges (zero dark fringe!)
    float wispScatter = 1.0 - smoothstep(0.08, 0.55, outA);
    col = mix(col, uSunTint * 1.04, wispScatter * 0.45);

    // Silky horizontal & vertical chamber-border fade so drifting clouds NEVER clip sharply
    float u = clamp(vUv.x, 0.0, 1.0);
    float v = clamp(vUv.y, 0.0, 1.0);
    float edgeFadeX = smoothstep(0.02, 0.18, u) * smoothstep(0.98, 0.82, u);
    float edgeFadeY = smoothstep(0.42, 0.55, v) * smoothstep(0.99, 0.89, v);

    // Subtle recessed crystal chamber optical AO so clouds sit physically inside the glass alcoves
    float sideEdge = min(u, 1.0 - u);
    float sideAO = 1.0 - pow(1.0 - smoothstep(0.0, 0.15, sideEdge), 2.0) * 0.11;
    float topAO = 1.0 - pow(smoothstep(0.87, 1.0, v), 2.0) * 0.09;
    col *= sideAO * topAO;

    float finalAlpha = outA * uLayerParams.z * edgeFadeX * edgeFadeY;
    if (finalAlpha < 0.003) discard;

    gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.92));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Concentric concave curved cloud veil hugging the sky cyclorama strictly inside
 * each chamber cavity (z_sky < z_cloud < 0.405 at center, tapering cleanly to 0
 * offset near the front edges so clouds never clip the crystal side walls).
 */
function buildCloudCycloramaGeometry(dzCenter: number): THREE.BufferGeometry {
  const segments = 16;
  const floorY = VITRINE_DIMS.floorY; // -1.38
  const ceilY = VITRINE_DIMS.ceilY; // +1.38
  const totalH = ceilY - floorY;
  const minY = -0.25; // Upper/mid sky band only (zero overdraw over lower moss/text)
  const vMin = (minY - floorY) / totalH;
  const frontLimitZ = VITRINE_DIMS.glassZ - 0.014; // 0.916, strictly behind glass (0.93)

  const pts: [number, number][] = [];
  const arcU: number[] = [0];
  let totalArc = 0;

  for (let k = 0; k <= segments; k++) {
    const t = -1 + (2 * k) / segments;
    const [x, zSky] = sampleCycloramaCurve(t);
    const z = Math.min(frontLimitZ, zSky + dzCenter * (1 - 0.88 * t * t));
    pts.push([x, z]);
    if (k > 0) {
      totalArc += Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]);
      arcU.push(totalArc);
    }
  }
  for (let k = 0; k <= segments; k++) {
    arcU[k] /= totalArc || 1;
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let k = 0; k <= segments; k++) {
    const [x, z] = pts[k];
    const prev = pts[Math.max(0, k - 1)];
    const next = pts[Math.min(segments, k + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const n = normalize3([-dz, 0, dx]);
    const u = arcU[k];

    positions.push(x, minY, z);
    normals.push(n[0], n[1], n[2]);
    uvs.push(u, vMin);

    positions.push(x, ceilY, z);
    normals.push(n[0], n[1], n[2]);
    uvs.push(u, 1);
  }

  for (let k = 0; k < segments; k++) {
    const b0 = k * 2;
    const t0 = b0 + 1;
    const b1 = (k + 1) * 2;
    const t1 = b1 + 1;
    indices.push(b0, b1, t1, b0, t1, t0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Smooth C^2 concave cyclorama profile sweeping from (-0.77, z=0.92) around
 * (0, z=0.36) to (+0.77, z=0.92), guaranteed strictly inside |x| <= z - 0.032.
 */
function sampleCycloramaCurve(t: number): [number, number] {
  const halfWin = VITRINE_DIMS.windowW * 0.5; // 0.77
  const backZ = VITRINE_DIMS.alcoveBackZ; // 0.36
  const frontZ = VITRINE_DIMS.glassZ - 0.01; // 0.92
  const x = halfWin * t;
  const z = backZ + (frontZ - backZ) * Math.pow(Math.abs(t), 2.75);
  return [x, z];
}

function buildInteriorAlcoveGeometries(): {
  skyCycloramaGeo: THREE.BufferGeometry;
  alcoveFloorGeo: THREE.BufferGeometry;
} {
  const segments = 16;
  const floorY = VITRINE_DIMS.floorY; // -1.38
  const ceilY = VITRINE_DIMS.ceilY; // +1.38
  const frontZ = VITRINE_DIMS.glassZ - 0.01; // 0.92

  const pts: [number, number][] = [];
  const arcU: number[] = [0];
  let totalArc = 0;

  for (let k = 0; k <= segments; k++) {
    const t = -1 + (2 * k) / segments;
    const pt = sampleCycloramaCurve(t);
    pts.push(pt);
    if (k > 0) {
      totalArc += Math.hypot(pt[0] - pts[k - 1][0], pt[1] - pts[k - 1][1]);
      arcU.push(totalArc);
    }
  }
  for (let k = 0; k <= segments; k++) {
    arcU[k] /= totalArc || 1;
  }

  const skyPositions: number[] = [];
  const skyNormals: number[] = [];
  const skyUvs: number[] = [];
  const skyIndices: number[] = [];

  for (let k = 0; k <= segments; k++) {
    const [x, z] = pts[k];
    const prev = pts[Math.max(0, k - 1)];
    const next = pts[Math.min(segments, k + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const n = normalize3([-dz, 0, dx]);
    const u = arcU[k];

    skyPositions.push(x, floorY, z);
    skyNormals.push(n[0], n[1], n[2]);
    skyUvs.push(u, 0);

    skyPositions.push(x, ceilY, z);
    skyNormals.push(n[0], n[1], n[2]);
    skyUvs.push(u, 1);
  }

  for (let k = 0; k < segments; k++) {
    const b0 = k * 2;
    const t0 = b0 + 1;
    const b1 = (k + 1) * 2;
    const t1 = b1 + 1;
    skyIndices.push(b0, b1, t1, b0, t1, t0);
  }

  // Seamless zenith sky ceiling fan sharing the exact top perimeter vertices
  const ceilHubIdx = (segments + 1) * 2;
  skyPositions.push(0, ceilY, frontZ);
  skyNormals.push(0, -1, 0);
  skyUvs.push(0.5, 1.0);
  for (let k = 0; k < segments; k++) {
    const t0 = k * 2 + 1;
    const t1 = (k + 1) * 2 + 1;
    skyIndices.push(ceilHubIdx, t0, t1);
  }

  const skyCycloramaGeo = new THREE.BufferGeometry();
  skyCycloramaGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(skyPositions, 3)
  );
  skyCycloramaGeo.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(skyNormals, 3)
  );
  skyCycloramaGeo.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(skyUvs, 2)
  );
  skyCycloramaGeo.setIndex(skyIndices);
  skyCycloramaGeo.computeBoundingSphere();

  const floorAcc = createAccumulator();
  const floorFrontCol: RGB = [0.85, 0.82, 0.78];
  const floorBackCol: RGB = [0.62, 0.60, 0.56];

  for (let i = 0; i < 4; i++) {
    const rx = (v: Vec3) => rotateY90(v, i);
    const floorHub = rx([0, floorY, frontZ]);

    for (let k = 0; k < segments; k++) {
      const [x0, z0] = pts[k];
      const [x1, z1] = pts[k + 1];
      const d0 = Math.max(0, Math.min(1, (frontZ - z0) / (frontZ - VITRINE_DIMS.alcoveBackZ)));
      const d1 = Math.max(0, Math.min(1, (frontZ - z1) / (frontZ - VITRINE_DIMS.alcoveBackZ)));

      const f0: RGB = [
        floorFrontCol[0] + (floorBackCol[0] - floorFrontCol[0]) * d0,
        floorFrontCol[1] + (floorBackCol[1] - floorFrontCol[1]) * d0,
        floorFrontCol[2] + (floorBackCol[2] - floorFrontCol[2]) * d0,
      ];
      const f1: RGB = [
        floorFrontCol[0] + (floorBackCol[0] - floorFrontCol[0]) * d1,
        floorFrontCol[1] + (floorBackCol[1] - floorFrontCol[1]) * d1,
        floorFrontCol[2] + (floorBackCol[2] - floorFrontCol[2]) * d1,
      ];

      pushColoredTriangle(
        floorAcc,
        floorHub,
        rx([x1, floorY, z1]),
        rx([x0, floorY, z0]),
        floorFrontCol,
        f1,
        f0,
        [0, 1, 0],
        0.75
      );
    }
  }

  return {
    skyCycloramaGeo,
    alcoveFloorGeo: finalizeGeometry(floorAcc, true),
  };
}

// ============================================================================
// Main Factory: createVitrineChassis() — Optical Crystal Botanical Terrarium
// ============================================================================

export function createVitrineChassis(): VitrineChassisHandle {
  const group = new THREE.Group();
  group.name = "CrystalVitrineChassis";

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const sharedOpticalUniforms = {
    uTime: { value: 0 },
    uViewAngleY: { value: -0.28 },
  };

  const { alphaMap: glassAlphaTex, roughnessMap: glassRoughnessTex } =
    createInnerGlazeOpticalMaps();
  const emptyTextTex = createEmptyTransparentTexture();
  textures.push(glassAlphaTex, glassRoughnessTex, emptyTextTex);

  // 1. Deep glossy smoked-obsidian inner core seal & hairline window gasket
  const smokedCoreMat = new THREE.ShaderMaterial({
    vertexShader: SMOKED_CORE_VERTEX,
    fragmentShader: SMOKED_CORE_FRAG,
    side: THREE.FrontSide,
    depthWrite: true,
    toneMapped: true,
  });
  materials.push(smokedCoreMat);

  const innerCoreSealGeo = buildInnerCoreSealGeometry();
  geometries.push(innerCoreSealGeo);

  const innerCoreSealMesh = new THREE.Mesh(innerCoreSealGeo, smokedCoreMat);
  innerCoreSealMesh.name = "VitrineSmokedObsidianCoreSeal";
  innerCoreSealMesh.renderOrder = 0;
  group.add(innerCoreSealMesh);

  // 2. Recessed warm dark travertine plinth floors + 4 curved sky cycloramas
  const alcoveFloorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x3e352b),
    metalness: 0.06,
    roughness: 0.88,
    envMapIntensity: 0.30,
    vertexColors: true,
  });
  materials.push(alcoveFloorMat);

  const { skyCycloramaGeo, alcoveFloorGeo } = buildInteriorAlcoveGeometries();
  geometries.push(skyCycloramaGeo, alcoveFloorGeo);

  // 3 shared concentric curved cloud veil geometries (far wisp, mid bank, near cumulus)
  const cloudLayerGeos = CLOUD_LAYER_SPECS.map((spec) => {
    const geo = buildCloudCycloramaGeometry(spec.dzCenter);
    geometries.push(geo);
    return geo;
  });

  const alcoveFloorMesh = new THREE.Mesh(alcoveFloorGeo, alcoveFloorMat);
  alcoveFloorMesh.name = "VitrineAlcoveFloors";
  group.add(alcoveFloorMesh);

  // Shared geometries for the 4 inner anti-reflective panes & 4 typography overlays
  const glassPlaneGeo = new THREE.PlaneGeometry(
    VITRINE_DIMS.windowW,
    VITRINE_DIMS.windowH
  );
  const textPlaneGeo = new THREE.PlaneGeometry(
    VITRINE_DIMS.windowW - 0.02,
    VITRINE_DIMS.windowH - 0.04
  );
  geometries.push(glassPlaneGeo, textPlaneGeo);

  const alcoveRoots: THREE.Group[] = [];
  const textMaterials: THREE.MeshBasicMaterial[] = [];
  const glassMaterials: THREE.MeshStandardMaterial[] = [];
  const cloudLayerMaterials: { mat: THREE.ShaderMaterial; textureIndex: 0 | 1 | 2 }[] = [];

  for (let i = 0; i < 4; i++) {
    const rotY = i * Math.PI * 0.5;

    // Dedicated clean diorama mounting root for face i
    const alcoveRoot = new THREE.Group();
    alcoveRoot.name = `VitrineAlcoveRoot_${i}`;
    alcoveRoot.rotation.y = rotY;
    group.add(alcoveRoot);
    alcoveRoots.push(alcoveRoot);

    const faceShell = new THREE.Group();
    faceShell.name = `VitrineFaceShell_${i}`;
    faceShell.rotation.y = rotY;
    group.add(faceShell);

    // Seamless curved concave atmospheric sky cyclorama
    const skyMat = createSkyCycloramaMaterial(FACE_SKY_SHADERS[i]);
    materials.push(skyMat);

    const skyMesh = new THREE.Mesh(skyCycloramaGeo, skyMat);
    skyMesh.name = `VitrineSkyCyclorama_${i}`;
    faceShell.add(skyMesh);

    // 3 concentric gently drifting sunlit cloud cutout layers strictly behind the 3D diorama
    const cloudPalette = FACE_CLOUD_PALETTES[i];
    CLOUD_LAYER_SPECS.forEach((spec, layerIdx) => {
      const baseU = cloudPalette.baseU[layerIdx];
      const flipDir = i % 2 === 0 ? 1 : -1;
      const cloudMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: sharedOpticalUniforms.uTime,
          uCloudTex: { value: emptyTextTex },
          uHasTexture: { value: 0.0 },
          uSunTint: { value: new THREE.Color(cloudPalette.sunTint) },
          uShadowTint: { value: new THREE.Color(cloudPalette.shadowTint) },
          uLayerParams: {
            value: new THREE.Vector4(
              spec.speed,
              spec.period,
              spec.opacity,
              cloudPalette.brightness
            ),
          },
          uCloud1: {
            value: new THREE.Vector4(
              baseU + spec.cloud1.offsetU,
              spec.cloud1.centerV,
              spec.cloud1.widthU,
              spec.cloud1.widthU * CLOUD_UV_ASPECT
            ),
          },
          uCloud2: {
            value: new THREE.Vector4(
              baseU + spec.cloud2.offsetU,
              spec.cloud2.centerV,
              spec.cloud2.widthU,
              spec.cloud2.widthU * CLOUD_UV_ASPECT
            ),
          },
          uCloudMeta: {
            value: new THREE.Vector4(
              spec.cloud1.flipX * flipDir,
              spec.cloud2.flipX * flipDir,
              spec.cloud1.bobPhase + i * 1.3,
              spec.cloud2.bobPhase + i * 1.3
            ),
          },
        },
        vertexShader: CLOUD_LAYER_VERTEX_SHADER,
        fragmentShader: CLOUD_LAYER_FRAGMENT_SHADER,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        side: THREE.FrontSide,
        toneMapped: true,
      });
      materials.push(cloudMat);
      cloudLayerMaterials.push({ mat: cloudMat, textureIndex: spec.textureIndex });

      const cloudMesh = new THREE.Mesh(cloudLayerGeos[layerIdx], cloudMat);
      cloudMesh.name = `VitrineCloudLayer_${i}_${layerIdx}`;
      cloudMesh.renderOrder = spec.renderOrder;
      faceShell.add(cloudMesh);
    });

    // Ultra-clear museum inner anti-reflective glaze (preserves handle contract, zero haze)
    const glassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xffffff),
      emissive: new THREE.Color(0xeaf6ff),
      emissiveIntensity: 0.25,
      metalness: 0.12,
      roughness: 0.05,
      roughnessMap: glassRoughnessTex,
      alphaMap: glassAlphaTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      envMapIntensity: 1.6,
      side: THREE.FrontSide,
    });
    materials.push(glassMat);
    glassMaterials.push(glassMat);

    const glassMesh = new THREE.Mesh(glassPlaneGeo, glassMat);
    glassMesh.name = `VitrineGlassPane_${i}`;
    glassMesh.position.z = VITRINE_DIMS.glassZ;
    glassMesh.renderOrder = 10;
    faceShell.add(glassMesh);

    // Crisp etched typography overlay plane
    const textMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffffff),
      map: emptyTextTex,
      transparent: true,
      depthWrite: false,
      opacity: 1,
      toneMapped: false,
      side: THREE.FrontSide,
    });
    materials.push(textMat);
    textMaterials.push(textMat);

    const textMesh = new THREE.Mesh(textPlaneGeo, textMat);
    textMesh.name = `VitrineTypographyPlane_${i}`;
    textMesh.position.z = VITRINE_DIMS.textZ;
    textMesh.renderOrder = 11;
    faceShell.add(textMesh);
  }

  // 3. Water-Clear Thick Chamfered Optical Crystal Border Shells (4 lightweight shader draws!)
  const outerCrystalGeo = buildChamferedCrystalBlock(
    OUTER_RX,
    OUTER_RY,
    OUTER_CHAMFER,
    OUTER_CHAMFER
  );
  const innerCavityGeo = buildChamferedCrystalBlock(
    INNER_CAVITY_RX,
    INNER_CAVITY_RY,
    INNER_CAVITY_CHAMFER_H,
    INNER_CAVITY_CHAMFER_V
  );
  const internalMitersGeo = buildInternalCrystalWallMiters();
  geometries.push(outerCrystalGeo, innerCavityGeo, internalMitersGeo);

  const outerBackMat = new THREE.ShaderMaterial({
    uniforms: sharedOpticalUniforms,
    vertexShader: CRYSTAL_VERTEX_SHADER,
    fragmentShader: OUTER_CRYSTAL_BACK_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });
  materials.push(outerBackMat);

  const outerBackMesh = new THREE.Mesh(outerCrystalGeo, outerBackMat);
  outerBackMesh.name = "OuterCrystalBackPass";
  outerBackMesh.renderOrder = 5;
  group.add(outerBackMesh);

  const innerCavityMat = new THREE.ShaderMaterial({
    uniforms: sharedOpticalUniforms,
    vertexShader: CRYSTAL_VERTEX_SHADER,
    fragmentShader: INNER_CAVITY_GLASS_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  materials.push(innerCavityMat);

  const innerCavityMesh = new THREE.Mesh(innerCavityGeo, innerCavityMat);
  innerCavityMesh.name = "InnerCrystalCavityFrame";
  innerCavityMesh.renderOrder = 6;
  group.add(innerCavityMesh);

  const internalMitersMat = new THREE.ShaderMaterial({
    uniforms: sharedOpticalUniforms,
    vertexShader: CRYSTAL_VERTEX_SHADER,
    fragmentShader: INTERNAL_MITER_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  materials.push(internalMitersMat);

  const internalMitersMesh = new THREE.Mesh(internalMitersGeo, internalMitersMat);
  internalMitersMesh.name = "InternalCrystalWallMiters";
  internalMitersMesh.renderOrder = 7;
  group.add(internalMitersMesh);

  const outerFrontMat = new THREE.ShaderMaterial({
    uniforms: sharedOpticalUniforms,
    vertexShader: CRYSTAL_VERTEX_SHADER,
    fragmentShader: OUTER_CRYSTAL_FRONT_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  materials.push(outerFrontMat);

  const outerFrontMesh = new THREE.Mesh(outerCrystalGeo, outerFrontMat);
  outerFrontMesh.name = "OuterCrystalFrontPass";
  outerFrontMesh.renderOrder = 12;
  group.add(outerFrontMesh);

  const setCloudTextures = (cloudTextures: THREE.Texture[]): void => {
    if (cloudTextures.length === 0) return;
    for (const entry of cloudLayerMaterials) {
      const tex = cloudTextures[entry.textureIndex] ?? cloudTextures[0];
      if (!tex) continue;
      entry.mat.uniforms.uCloudTex.value = tex;
      entry.mat.uniforms.uHasTexture.value = 1.0;
    }
  };

  const update = (tSec: number, viewAngleY: number): void => {
    sharedOpticalUniforms.uTime.value = tSec;
    sharedOpticalUniforms.uViewAngleY.value = viewAngleY;

    // Smoothly fade grazing side-face typography out at steep 3/4 angles so the
    // neighboring crystal wall cleanly showcases its 3D botanical diorama
    for (let i = 0; i < 4; i++) {
      const facing = Math.cos(viewAngleY + i * Math.PI * 0.5);
      const raw = (facing - 0.44) / 0.28;
      const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
      textMaterials[i].opacity = t * t * (3 - 2 * t);
    }
  };

  const dispose = (): void => {
    for (const geo of geometries) {
      geo.dispose();
    }
    for (const mat of materials) {
      mat.dispose();
    }
    for (const tex of textures) {
      tex.dispose();
    }
  };

  return {
    group,
    alcoveRoots,
    textMaterials,
    glassMaterials,
    setCloudTextures,
    update,
    dispose,
  };
}
