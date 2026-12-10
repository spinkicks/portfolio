import * as THREE from "three";
import {
  addBoxPart,
  addCylPart,
  addLimb,
  buildTerrariumTerrain,
  clamp,
  clampGeometryToAlcove,
  createFoliageCardsMesh,
  foliageCardTint,
  lerp,
  maxHalfWidthAtZ,
  mergeAndDispose,
  mulberry32,
  type CoreSharedResources,
  type FoliageCardSpec,
} from "./shared";

/**
 * Builds a true 3D classical limestone facade wall punched with semicircular arched bays
 * (used for the UT Austin Main Building colonnade portico & the open-arch Carillon Belfry!).
 */
function createArchedWallGeometry(
  width: number,
  height: number,
  depth: number,
  archCount: number,
  archW: number,
  archSpringY: number,
  archBaseY: number
): THREE.BufferGeometry {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, -halfH);
  shape.lineTo(halfW, -halfH);
  shape.lineTo(halfW, halfH);
  shape.lineTo(-halfW, halfH);
  shape.closePath();

  const totalSpan = width * 0.84;
  const pitch = totalSpan / archCount;
  const startX = -totalSpan * 0.5 + pitch * 0.5;
  const r = archW * 0.5;

  for (let i = 0; i < archCount; i++) {
    const cx = startX + i * pitch;
    const hole = new THREE.Path();
    hole.moveTo(cx - r, archBaseY);
    hole.lineTo(cx - r, archSpringY);
    hole.absarc(cx, archSpringY, r, Math.PI, 0, true);
    hole.lineTo(cx + r, archBaseY);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

// ============================================================================
// Chamber 0 — Museum-Grade 1:1 UT Austin Tower & Live-Oak Terrarium (Concept F)
// ============================================================================

export function buildChamber0UTAustin(
  root: THREE.Group,
  res: CoreSharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[]
): { oakSwayGroup: THREE.Group } {
  const tz = 0.61;

  // 1. Silky High-Res 32x22 Velvety Moss Rolling Hills with Winding Sunlit Stone-Moss Trail
  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const baseSlope = -1.19 + distFront * 0.44;
    const sideHills = Math.pow(Math.abs(x), 1.38) * 0.38 * (0.55 + 0.45 * distFront);
    const pathX = Math.sin((z - 0.68) * 6.2) * 0.10 - 0.04;
    const pathDist = Math.abs(x - pathX);
    const pathGroove = Math.exp(-pathDist * pathDist * 28) * 0.036 * (1 - distFront * 0.4);
    const bumps =
      Math.sin(x * 7.5 + 0.4) * Math.cos(z * 8.6) * 0.032 +
      Math.sin(x * 13.0 - z * 11.0) * 0.015;
    return baseSlope + sideHills - pathGroove + bumps;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, z, _tx, tzNorm) => {
    const pathX = Math.sin((z - 0.68) * 6.2) * 0.10 - 0.04;
    const pathDist = Math.abs(x - pathX);
    if (pathDist < 0.084 && z > 0.70) {
      return tzNorm > 0.82 ? 0x8b8e50 : 0xc0ae6d;
    }
    if (tzNorm > 0.76) {
      return x < -0.15 ? 0x4f7632 : 0x3b5c26;
    }
    if (y > -0.82 && x < 0.24) return 0xc4da72;
    if (y > -0.96) return 0x8ab046;
    if (Math.abs(x) > 0.42) return 0x588032;
    return 0x6d963a;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Museum-Grade Architectural UT Austin Tower & Arched Main Building (y = -0.84 to +1.14)
  const stoneParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];
  const shadowStoneParts: THREE.BufferGeometry[] = [];
  const brassParts: THREE.BufferGeometry[] = [];
  const clockFaceParts: THREE.BufferGeometry[] = [];
  const belfryCoreParts: THREE.BufferGeometry[] = [];

  // Ceremonial multi-tier front limestone staircase with side cheek-walls descending onto the mossy trail
  addBoxPart(shadowStoneParts, 0.50, 0.042, 0.16, 0, -0.842, tz + 0.125);
  addBoxPart(stoneParts, 0.42, 0.038, 0.135, 0, -0.806, tz + 0.112);
  addBoxPart(trimParts, 0.34, 0.034, 0.11, 0, -0.772, tz + 0.098);
  addBoxPart(trimParts, 0.28, 0.028, 0.085, 0, -0.744, tz + 0.088);
  // Stairway cheek walls
  for (const s of [-1, 1]) {
    addBoxPart(trimParts, 0.028, 0.095, 0.11, s * 0.165, -0.785, tz + 0.125);
  }

  // Main Building Classical Base + Flanking Wing Pavilions (w = 0.68, d = 0.23, y = -0.79 to -0.43)
  addBoxPart(stoneParts, 0.66, 0.35, 0.22, 0, -0.615, tz);
  addBoxPart(shadowStoneParts, 0.69, 0.055, 0.245, 0, -0.768, tz); // grounded ashlar water-table base
  addBoxPart(trimParts, 0.70, 0.036, 0.258, 0, -0.432, tz); // projecting classical cornice
  addBoxPart(shadowStoneParts, 0.68, 0.018, 0.242, 0, -0.455, tz); // cornice bed molding

  // Main Building Wing Rooftop Balustraded Parapets (real individual carved stone balusters!)
  addBoxPart(trimParts, 0.67, 0.014, 0.23, 0, -0.376, tz); // parapet coping handrail
  for (const bx of [-0.31, -0.26, -0.21, 0.21, 0.26, 0.31]) {
    addBoxPart(trimParts, 0.012, 0.042, 0.014, bx, -0.402, tz + 0.106);
  }
  for (const px of [-0.33, -0.175, 0.175, 0.33]) {
    addBoxPart(trimParts, 0.03, 0.055, 0.03, px, -0.398, tz + 0.105);
  }

  // REAL 3D Semicircular Arched Main Building Central Portico Colonnade (3 grand arched openings!)
  const porticoW = 0.28;
  const porticoH = 0.27;
  const porticoArchedWall = createArchedWallGeometry(
    porticoW,
    porticoH,
    0.036,
    3,
    0.056,
    0.012,
    -0.135
  );
  porticoArchedWall.translate(0, -0.60, tz + 0.128);
  trimParts.push(porticoArchedWall);
  // Deep shaded arched portico loggia backing
  addBoxPart(belfryCoreParts, 0.24, 0.22, 0.025, 0, -0.62, tz + 0.102);
  // Portico classical entablature & triangular/stepped pediment crown
  addBoxPart(trimParts, 0.315, 0.03, 0.072, 0, -0.455, tz + 0.125);
  addBoxPart(stoneParts, 0.26, 0.024, 0.058, 0, -0.428, tz + 0.122);
  // 4 fluted classical portico pilasters with molded bases & capitals
  for (const cx of [-0.118, -0.042, 0.042, 0.118]) {
    addCylPart(trimParts, 0.011, 0.0125, 0.24, 10, cx, -0.60, tz + 0.148);
    addBoxPart(trimParts, 0.024, 0.016, 0.024, cx, -0.722, tz + 0.148); // column base
    addBoxPart(trimParts, 0.024, 0.016, 0.024, cx, -0.478, tz + 0.148); // column capital
  }

  // Main Building Wing Window Reveals with Protruding Carved Sills & Lintels!
  for (const wx of [-0.26, -0.195, 0.195, 0.26]) {
    for (const wy of [-0.555, -0.675]) {
      addBoxPart(trimParts, 0.046, 0.011, 0.018, wx, wy - 0.042, tz + 0.115); // protruding sill
      addBoxPart(trimParts, 0.046, 0.011, 0.016, wx, wy + 0.042, tz + 0.114); // carved lintel
      addBoxPart(trimParts, 0.006, 0.078, 0.012, wx, wy, tz + 0.113); // slender vertical center mullion
    }
  }

  // Stepped Beaux-Arts Transition Pedestal beneath Tower Shaft (y = -0.39 to -0.26)
  addBoxPart(stoneParts, 0.45, 0.135, 0.26, 0, -0.325, tz);
  addBoxPart(trimParts, 0.485, 0.032, 0.285, 0, -0.256, tz);
  addBoxPart(shadowStoneParts, 0.465, 0.016, 0.27, 0, -0.278, tz);

  // Monumental UT Austin Tower Shaft (y = -0.24 to +0.55, w = 0.39, d = 0.245)
  const shaftW = 0.39;
  const shaftD = 0.245;
  const shaftH = 0.795;
  const shaftY = 0.155;
  // Recessed inner core wall so window bays have REAL 3D depth (0.026 deep!)
  addBoxPart(stoneParts, shaftW - 0.022, shaftH, shaftD - 0.022, 0, shaftY, tz);

  // Prominent Fluted Corner Piers & Intermediate Vertical Limestone Pilasters (front +Z)
  const frontPiers: [number, number][] = [
    [-0.174, 0.056],
    [-0.090, 0.024],
    [0.0, 0.024],
    [0.090, 0.024],
    [0.174, 0.056],
  ];
  for (const [px, pw] of frontPiers) {
    addBoxPart(trimParts, pw, shaftH, 0.032, px, shaftY, tz + shaftD * 0.5 + 0.002);
    // Subtle outer vertical fluting rib down the center of each pilaster
    addBoxPart(stoneParts, pw * 0.38, shaftH, 0.008, px, shaftY, tz + shaftD * 0.5 + 0.019);
  }
  // Fine vertical stone center mullions dividing all 4 front window channels into paired Beaux-Arts lancets!
  const frontBays = [-0.131, -0.045, 0.045, 0.131];
  for (const bx of frontBays) {
    addBoxPart(trimParts, 0.006, shaftH - 0.04, 0.012, bx, shaftY, tz + shaftD * 0.5 - 0.001);
  }
  // Sculpted horizontal stone spandrel panels & projecting window sills across all 10 floors (front + sides)
  for (let row = 0; row < 10; row++) {
    const sy = -0.172 + row * 0.072;
    addBoxPart(shadowStoneParts, shaftW - 0.04, 0.018, 0.022, 0, sy, tz + shaftD * 0.5 - 0.001);
    addBoxPart(trimParts, shaftW - 0.05, 0.007, 0.026, 0, sy + 0.01, tz + shaftD * 0.5 + 0.002); // sill lip
  }

  // Side Vertical Stone Piers, Flutes & Spandrels (+-X)
  const sidePiers: [number, number][] = [
    [-0.106, 0.048],
    [-0.036, 0.02],
    [0.036, 0.02],
    [0.106, 0.048],
  ];
  const sideBays = [-0.071, 0.0, 0.071];
  for (const side of [-1, 1]) {
    for (const [pzOff, pd] of sidePiers) {
      addBoxPart(trimParts, 0.028, shaftH, pd, side * (shaftW * 0.5 + 0.001), shaftY, tz + pzOff);
    }
    for (const bz of sideBays) {
      addBoxPart(trimParts, 0.012, shaftH - 0.04, 0.006, side * (shaftW * 0.5 - 0.001), shaftY, tz + bz);
    }
    for (let row = 0; row < 9; row++) {
      const sy = -0.165 + row * 0.076;
      addBoxPart(shadowStoneParts, 0.02, 0.016, shaftD - 0.04, side * (shaftW * 0.5 - 0.001), sy, tz);
    }
  }

  // Horizontal Limestone Belt Courses framing shaft base & top
  addBoxPart(trimParts, shaftW + 0.032, 0.026, shaftD + 0.032, 0, -0.212, tz);
  addBoxPart(trimParts, shaftW + 0.032, 0.026, shaftD + 0.032, 0, 0.516, tz);

  // Observation Deck Overhanging Cornice with Carved 3D Dentil Blocks & Open Stone Balustrade (y = +0.55..+0.66)
  addBoxPart(trimParts, 0.455, 0.034, 0.305, 0, 0.568, tz); // crowning deck cornice slab
  addBoxPart(shadowStoneParts, 0.42, 0.02, 0.278, 0, 0.542, tz); // cornice bed shadow
  // Individual carved 3D dentil blocks under the observation deck cornice (front + sides!)
  for (let d = -6; d <= 6; d++) {
    addBoxPart(trimParts, 0.014, 0.016, 0.018, d * 0.032, 0.544, tz + 0.142);
  }
  for (const s of [-1, 1]) {
    for (let d = -3; d <= 3; d++) {
      addBoxPart(trimParts, 0.018, 0.016, 0.014, s * 0.215, 0.544, tz + d * 0.036);
    }
  }
  // Open Observation Deck Balustrade Railing (top rail + base curb + individual balusters!)
  addBoxPart(trimParts, 0.43, 0.014, 0.285, 0, 0.635, tz); // balustrade handrail
  addBoxPart(stoneParts, 0.42, 0.018, 0.275, 0, 0.592, tz); // base plinth
  for (let b = -5; b <= 5; b++) {
    addCylPart(trimParts, 0.0055, 0.0065, 0.036, 6, b * 0.034, 0.614, tz + 0.132);
  }
  // 4 Sculpted Corner Observation-Deck Turret Piers with Turned Stone Urn Finials
  for (const fx of [-0.205, 0.205]) {
    for (const fz of [-0.132, 0.132]) {
      addBoxPart(trimParts, 0.042, 0.088, 0.042, fx, 0.625, tz + fz);
      addCylPart(trimParts, 0.016, 0.02, 0.024, 10, fx, 0.68, tz + fz);
      const urnBall = new THREE.SphereGeometry(0.014, 10, 8);
      urnBall.translate(fx, 0.698, tz + fz);
      trimParts.push(urnBall);
    }
  }

  // Ornate Clock Attic Tier (y = +0.63 to +0.84, w = 0.31, d = 0.22)
  addBoxPart(stoneParts, 0.31, 0.205, 0.22, 0, 0.735, tz);
  for (const cx of [-0.145, 0.145]) {
    for (const cz of [-0.10, 0.10]) {
      addBoxPart(trimParts, 0.044, 0.22, 0.044, cx, 0.74, tz + cz);
      const capPyr = new THREE.ConeGeometry(0.026, 0.034, 4);
      capPyr.rotateY(Math.PI * 0.25);
      capPyr.translate(cx, 0.867, tz + cz);
      trimParts.push(capPyr);
    }
  }
  addBoxPart(trimParts, 0.345, 0.03, 0.252, 0, 0.842, tz);

  // Museum-Grade Ornate Circular Clock Medallion (48-seg CNC gilded bezel + 12 radial hour ticks!)
  const clockY = 0.746;
  const frontClockZ = tz + 0.116;
  const stoneFrame = new THREE.CylinderGeometry(0.075, 0.079, 0.018, 32);
  stoneFrame.rotateX(Math.PI * 0.5);
  stoneFrame.translate(0, clockY, frontClockZ - 0.004);
  trimParts.push(stoneFrame);

  const frontBezel = new THREE.TorusGeometry(0.064, 0.01, 14, 44);
  frontBezel.translate(0, clockY, frontClockZ + 0.007);
  brassParts.push(frontBezel);

  const innerGoldRim = new THREE.TorusGeometry(0.055, 0.0035, 10, 36);
  innerGoldRim.translate(0, clockY, frontClockZ + 0.008);
  brassParts.push(innerGoldRim);

  const frontDial = new THREE.CylinderGeometry(0.058, 0.058, 0.01, 32);
  frontDial.rotateX(Math.PI * 0.5);
  frontDial.translate(0, clockY, frontClockZ + 0.002);
  clockFaceParts.push(frontDial);

  // 12 precision gilded hour markers around the clock dial
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    const isCard = h % 3 === 0;
    addBoxPart(
      brassParts,
      isCard ? 0.0045 : 0.003,
      isCard ? 0.011 : 0.0075,
      0.005,
      Math.cos(a) * 0.044,
      clockY + Math.sin(a) * 0.044,
      frontClockZ + 0.009,
      0,
      0,
      a - Math.PI * 0.5
    );
  }
  addCylPart(brassParts, 0.0075, 0.0075, 0.014, 12, 0, clockY, frontClockZ + 0.01, Math.PI * 0.5);
  // Carved limestone scroll pediment ornament crowning the clock medallion
  addBoxPart(trimParts, 0.064, 0.02, 0.02, 0, clockY + 0.076, frontClockZ - 0.002);

  // Side Clock Medallions (+-X)
  for (const s of [-1, 1]) {
    const sBezel = new THREE.TorusGeometry(0.05, 0.008, 12, 32);
    sBezel.rotateY(Math.PI * 0.5);
    sBezel.translate(s * 0.16, clockY, tz);
    brassParts.push(sBezel);
    const sDial = new THREE.CylinderGeometry(0.046, 0.046, 0.008, 24);
    sDial.rotateZ(Math.PI * 0.5);
    sDial.translate(s * 0.157, clockY, tz);
    clockFaceParts.push(sDial);
  }

  // Tall Open-Arch Carillon Belfry Colonnade (y = +0.85 to +1.09) with Hanging Golden Carillon Bell!
  addBoxPart(belfryCoreParts, 0.135, 0.20, 0.105, 0, 0.96, tz);
  // True semicircular arched belfry facades on front (+Z), back (-Z), and both sides (+-X)!
  const belfryFrontArch = createArchedWallGeometry(0.22, 0.205, 0.026, 3, 0.042, 0.048, -0.095);
  belfryFrontArch.translate(0, 0.96, tz + 0.074);
  trimParts.push(belfryFrontArch);

  const belfryBackArch = createArchedWallGeometry(0.22, 0.205, 0.026, 3, 0.042, 0.048, -0.095);
  belfryBackArch.translate(0, 0.96, tz - 0.074);
  trimParts.push(belfryBackArch);

  for (const s of [-1, 1]) {
    const sideArch = createArchedWallGeometry(0.175, 0.205, 0.024, 2, 0.046, 0.048, -0.095);
    sideArch.rotateY(Math.PI * 0.5);
    sideArch.translate(s * 0.098, 0.96, tz);
    trimParts.push(sideArch);
  }
  // Slender fluted belfry columns accentuating the arch piers
  for (const bx of [-0.098, -0.032, 0.032, 0.098]) {
    addCylPart(trimParts, 0.01, 0.011, 0.195, 10, bx, 0.958, tz + 0.088);
  }
  // Miniature golden carillon bell gleaming subtly inside the center belfry arch!
  const bellProfile = [
    new THREE.Vector2(0.001, 0.055),
    new THREE.Vector2(0.012, 0.052),
    new THREE.Vector2(0.016, 0.028),
    new THREE.Vector2(0.026, 0.006),
    new THREE.Vector2(0.03, 0.0),
    new THREE.Vector2(0.024, 0.0),
  ];
  const bellGeo = new THREE.LatheGeometry(bellProfile, 16);
  bellGeo.translate(0, 0.93, tz + 0.058);
  brassParts.push(bellGeo);

  // Finely Stepped Beaux-Arts Crowning Cornice & Attic Cap (y = +1.06 to +1.14)
  addBoxPart(trimParts, 0.26, 0.032, 0.205, 0, 1.076, tz);
  addBoxPart(shadowStoneParts, 0.238, 0.016, 0.186, 0, 1.054, tz);
  addBoxPart(stoneParts, 0.205, 0.038, 0.16, 0, 1.106, tz);
  addBoxPart(trimParts, 0.145, 0.022, 0.115, 0, 1.132, tz);

  // Merge stone groups with refined horizontal ashlar masonry box-UVs
  const stoneGeo = mergeAndDispose(stoneParts, { boxUvScale: 3.25 });
  const trimGeo = mergeAndDispose(trimParts, { boxUvScale: 3.25 });
  const shadowStoneGeo = mergeAndDispose(shadowStoneParts, { boxUvScale: 3.25 });
  const brassGeo = mergeAndDispose(brassParts);
  const clockGeo = mergeAndDispose(clockFaceParts);
  const belfryCoreGeo = mergeAndDispose(belfryCoreParts);
  disposables.push(stoneGeo, trimGeo, shadowStoneGeo, brassGeo, clockGeo, belfryCoreGeo);

  root.add(new THREE.Mesh(stoneGeo, res.limestone));
  root.add(new THREE.Mesh(trimGeo, res.limestoneTrim));
  root.add(new THREE.Mesh(shadowStoneGeo, res.limestoneShadow));
  root.add(new THREE.Mesh(brassGeo, res.brass));
  root.add(new THREE.Mesh(clockGeo, res.clockFace));
  root.add(new THREE.Mesh(belfryCoreGeo, res.belfryShadow));

  // 3. Recessed Architectural Bronze Window Panes & Clock Hands (1 InstancedMesh)
  type WinSpec = {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    rotY: number;
    rotZ?: number;
  };
  const winSpecs: WinSpec[] = [];

  for (let r = 0; r < 10; r++) {
    const wy = -0.136 + r * 0.072;
    for (const bx of frontBays) {
      winSpecs.push({ x: bx, y: wy, z: tz + shaftD * 0.5 - 0.008, w: 0.044, h: 0.052, rotY: 0 });
    }
  }
  for (const s of [-1, 1]) {
    for (let r = 0; r < 9; r++) {
      const wy = -0.13 + r * 0.076;
      for (const bz of sideBays) {
        winSpecs.push({
          x: s * (shaftW * 0.5 - 0.008),
          y: wy,
          z: tz + bz,
          w: 0.036,
          h: 0.052,
          rotY: s * Math.PI * 0.5,
        });
      }
    }
  }
  for (const mbx of [-0.26, -0.195, 0.195, 0.26]) {
    winSpecs.push({ x: mbx, y: -0.555, z: tz + 0.111, w: 0.038, h: 0.078, rotY: 0 });
    winSpecs.push({ x: mbx, y: -0.675, z: tz + 0.111, w: 0.038, h: 0.072, rotY: 0 });
  }
  // Fine sculpted clock hands (10:10)
  winSpecs.push({
    x: -0.012,
    y: clockY + 0.011,
    z: frontClockZ + 0.012,
    w: 0.006,
    h: 0.036,
    rotY: 0,
    rotZ: 0.82,
  });
  winSpecs.push({
    x: 0.016,
    y: clockY + 0.014,
    z: frontClockZ + 0.012,
    w: 0.005,
    h: 0.048,
    rotY: 0,
    rotZ: -0.8,
  });

  const winPlaneGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(winPlaneGeo);
  const winInst = new THREE.InstancedMesh(winPlaneGeo, res.bronzeWindow, winSpecs.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < winSpecs.length; i++) {
    const w = winSpecs[i];
    dummy.position.set(w.x, w.y, w.z);
    dummy.rotation.set(0, w.rotY, w.rotZ ?? 0);
    dummy.scale.set(w.w, w.h, 1);
    dummy.updateMatrix();
    winInst.setMatrixAt(i, dummy.matrix);
  }
  winInst.instanceMatrix.needsUpdate = true;
  root.add(winInst);

  // 4. Sculpted Gnarled Live-Oak Trunks & Multi-Forking Limbs
  const barkParts: THREE.BufferGeometry[] = [];
  addLimb(barkParts, 0.44, -1.04, 0.75, 0.41, -0.62, 0.74, 0.048, 0.028, 8);
  addLimb(barkParts, 0.41, -0.66, 0.74, 0.56, -0.44, 0.78, 0.026, 0.012, 7);
  addLimb(barkParts, 0.41, -0.64, 0.74, 0.27, -0.46, 0.73, 0.024, 0.011, 7);
  addLimb(barkParts, 0.41, -0.63, 0.74, 0.45, -0.34, 0.73, 0.023, 0.01, 7);
  addLimb(barkParts, 0.45, -0.42, 0.73, 0.56, -0.26, 0.76, 0.014, 0.007, 6);
  addLimb(barkParts, 0.45, -0.42, 0.73, 0.35, -0.24, 0.71, 0.014, 0.007, 6);

  addLimb(barkParts, -0.45, -1.04, 0.76, -0.43, -0.68, 0.75, 0.044, 0.026, 8);
  addLimb(barkParts, -0.43, -0.71, 0.75, -0.58, -0.52, 0.79, 0.024, 0.011, 7);
  addLimb(barkParts, -0.43, -0.70, 0.75, -0.29, -0.54, 0.73, 0.022, 0.01, 7);
  addLimb(barkParts, -0.43, -0.69, 0.75, -0.46, -0.44, 0.74, 0.021, 0.01, 7);

  addLimb(barkParts, -0.34, -0.86, 0.56, -0.35, -0.48, 0.55, 0.028, 0.014, 7);
  addLimb(barkParts, -0.35, -0.54, 0.55, -0.26, -0.36, 0.54, 0.015, 0.007, 6);

  const barkGeo = mergeAndDispose(barkParts, { boxUvScale: 4.0 });
  clampGeometryToAlcove(barkGeo, 0.062);
  disposables.push(barkGeo);
  root.add(new THREE.Mesh(barkGeo, res.bark));

  // 5. Ultra-Lush Billowing Live-Oak Foliage Canopies (~720 Tri-Plane Cards -> Plush Concept F Crowns!)
  const oakTintPalette = [0x3c5a2c, 0x6f9844, 0xb0cf64, 0xe8f098] as const;
  const rng = mulberry32(188304);
  const cards: FoliageCardSpec[] = [];

  const addOakLobe = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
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

      const tintHex = rDist < 0.45 ? 0x2f4b23 : foliageCardTint(dx, dy, oakTintPalette);
      cards.push({
        x: cx + dx * rx,
        y: cy + dy * ry,
        z: cz + dz * rz,
        scale: lerp(sizeMin, sizeMax, rng()),
        scaleY: 0.85 + rng() * 0.24,
        tintHex,
      });
    }
  };

  // Right Grand Texas Live Oak (multi-lobe billowing sunlit umbrella crown!)
  addOakLobe(0.49, -0.44, 0.79, 0.24, 0.22, 0.08, 120, 0.11, 0.175);
  addOakLobe(0.36, -0.32, 0.76, 0.18, 0.17, 0.07, 68, 0.10, 0.155);
  addOakLobe(0.58, -0.54, 0.81, 0.18, 0.18, 0.06, 62, 0.095, 0.145);

  // Left Grand Live Oak (multi-lobe billowing umbrella crown!)
  addOakLobe(-0.49, -0.52, 0.79, 0.25, 0.20, 0.08, 118, 0.11, 0.17);
  addOakLobe(-0.37, -0.44, 0.76, 0.18, 0.16, 0.07, 62, 0.10, 0.15);
  addOakLobe(-0.60, -0.64, 0.81, 0.18, 0.18, 0.06, 56, 0.095, 0.14);

  // Mid-back live-oak cushions embracing left & right flanks behind the Main Building
  addOakLobe(-0.31, -0.33, 0.56, 0.17, 0.17, 0.06, 58, 0.10, 0.15);
  addOakLobe(0.32, -0.35, 0.56, 0.16, 0.16, 0.06, 46, 0.10, 0.15);

  // Plush lower-left & lower-right botanical hedges packing right up to the champagne-bronze vitrine rails!
  addOakLobe(-0.65, -0.86, 0.82, 0.22, 0.28, 0.045, 76, 0.08, 0.125);
  addOakLobe(0.65, -0.84, 0.82, 0.22, 0.28, 0.045, 76, 0.08, 0.125);

  // 140 velvety sunlit moss & fern micro-tufts carpeting the rolling hills & winding trail borders!
  for (let i = 0; i < 140; i++) {
    const z = lerp(0.57, 0.835, rng());
    const halfW = maxHalfWidthAtZ(z, 0.072);
    const x = (rng() * 2 - 1) * halfW;
    const pathX = Math.sin((z - 0.68) * 6.2) * 0.10 - 0.04;
    if (Math.abs(x - pathX) < 0.056 && z > 0.72) continue;
    const hy = hillHeight(x, z);
    const isForeground = z > 0.77;
    cards.push({
      x,
      y: hy + 0.026,
      z,
      scale: lerp(0.07, 0.118, rng()),
      scaleY: 0.65 + rng() * 0.22,
      tintHex: isForeground
        ? rng() > 0.42
          ? 0x568034
          : 0x729c40
        : x < 0.16
          ? 0xc2dc72
          : 0x86ad46,
    });
  }

  const oakSwayGroup = new THREE.Group();
  oakSwayGroup.position.set(0, -1.24, 0);
  oakSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.leafCards, cards, -1.24));
  root.add(oakSwayGroup);

  return { oakSwayGroup };
}
