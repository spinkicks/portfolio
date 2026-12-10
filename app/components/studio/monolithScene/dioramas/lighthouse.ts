import * as THREE from "three";
import {
  addBoxPart,
  addCurvedLimb,
  addCylPart,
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
 * Cylindrical UV projection for circular ashlar towers (e.g. Coastal Lighthouse)
 * so horizontal limestone courses wrap seamlessly around the tapered drum.
 */
function applyCylindricalUVs(
  geo: THREE.BufferGeometry,
  centerX: number,
  centerZ: number,
  repeatU: number,
  scaleV: number
): void {
  const pos = geo.getAttribute("position");
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - centerX;
    const dy = pos.getY(i);
    const dz = pos.getZ(i) - centerZ;
    const theta = Math.atan2(dx, dz); // [-PI, PI]
    uvs[i * 2] = (theta / (Math.PI * 2) + 0.5) * repeatU;
    uvs[i * 2 + 1] = dy * scaleV;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

// ============================================================================
// Chamber 1 — Sunlit Coastal Limestone & Brass Lighthouse (Option A1, 1:1)
// ============================================================================

export function buildChamber1Lighthouse(
  root: THREE.Group,
  res: SharedResources,
  triCardGeo: THREE.BufferGeometry,
  disposables: THREE.BufferGeometry[]
): {
  coastalSwayGroup: THREE.Group;
  beaconRotor: THREE.Group;
} {
  const lz = 0.64;

  // 1. High-Res 32x22 Velvety Moss Coastal Hillock with Winding Sandy-Stone Path
  const pathCenterX = (z: number) => Math.sin((z - 0.72) * 7.2) * 0.085 - 0.055 * smoothstep(0.75, 0.87, z);

  const hillHeight = (x: number, z: number) => {
    const distFront = clamp((0.87 - z) / 0.46, 0, 1);
    const baseSlope = -1.23 + distFront * 0.50;
    // Gentle rounded coastal promontory rising smoothly under the lighthouse
    const headland = Math.exp(-(x * x * 4.2 + (z - lz) ** 2 * 14.0)) * 0.135;
    // Slight terrace dip directly in front of the entrance steps so all 3 steps read cleanly
    const stepClear = Math.exp(-(x * x * 28.0 + (z - 0.84) ** 2 * 90.0)) * 0.055;
    // Lush flanking coastal knolls hugging the left and right vitrine edges
    const knollL = Math.exp(-((x + 0.54) ** 2 * 4.4 + (z - 0.77) ** 2 * 12)) * 0.19;
    const knollR = Math.exp(-((x - 0.54) ** 2 * 4.2 + (z - 0.77) ** 2 * 12)) * 0.20;
    // Recessed winding coastal footpath climbing from bottom-left-center up to the entrance steps
    const pDist = Math.abs(x - pathCenterX(z));
    const pathGroove =
      Math.exp(-pDist * pDist * 40) * 0.030 * smoothstep(0.70, 0.80, z);
    const microRelief =
      Math.sin(x * 8.2 + 0.6) * Math.cos(z * 9.0) * 0.022 +
      Math.sin(x * 14.0 - z * 12.0) * 0.010;
    return baseSlope + headland - stepClear + knollL + knollR - pathGroove + microRelief;
  };

  const terrainGeo = buildTerrariumTerrain(hillHeight, (x, y, z, _tx, tzNorm) => {
    const pDist = Math.abs(x - pathCenterX(z));
    // Sunlit sandy-stone winding trail leading up to the lighthouse doorway
    if (pDist < 0.072 && z > 0.72) {
      return tzNorm > 0.82 ? 0x928955 : 0xc0b072;
    }
    // Deep rich emerald moss in the lower foreground behind "Zero to One / Developer with Agency"
    if (tzNorm > 0.74) {
      return x < -0.06 ? 0x456d30 : 0x375926;
    }
    // Warm golden-olive sunlight kissing the upper hillcrest
    if (y > -0.78 && x < 0.22) return 0xc2da6e;
    if (y > -0.94) return 0x86ad46;
    return 0x588134;
  });
  disposables.push(terrainGeo);
  root.add(new THREE.Mesh(terrainGeo, res.mossTerrain));

  // 2. Tapered Circular Coursed Limestone Ashlar Lighthouse Shaft (cylindrical UVs!)
  const shaftParts: THREE.BufferGeometry[] = [];
  const rBase = 0.216;
  const rTop = 0.146;
  const shaftBotY = -0.66;
  const shaftTopY = 0.475;
  const shaftH = shaftTopY - shaftBotY;

  // Slightly flared battered ashlar stone foundation skirt grounded deep into the coastal hillock
  const foundationProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.226, -0.76),
    new THREE.Vector2(0.222, -0.65),
    new THREE.Vector2(rBase, -0.585),
    new THREE.Vector2(rTop, shaftTopY),
    new THREE.Vector2(rTop - 0.004, shaftTopY + 0.012),
  ];
  const shaftLathe = new THREE.LatheGeometry(foundationProfile, 44);
  shaftLathe.translate(0, 0, lz);
  applyCylindricalUVs(shaftLathe, 0, lz, 2.85, 1.62);
  shaftParts.push(shaftLathe);

  const shaftGeo = mergeAndDispose(shaftParts);
  disposables.push(shaftGeo);
  root.add(new THREE.Mesh(shaftGeo, res.limestone));

  // 3. Carved Limestone Architectural Trim, Corbelled Gallery Deck, Door Portico & Window Surrounds
  const trimParts: THREE.BufferGeometry[] = [];
  const shadowStoneParts: THREE.BufferGeometry[] = [];
  const timberParts: THREE.BufferGeometry[] = [];
  const windowGlassParts: THREE.BufferGeometry[] = [];

  // Helper: shaft outer radius at any elevation y
  const shaftRadiusAtY = (y: number) => {
    const t = clamp((y - shaftBotY) / shaftH, 0, 1);
    return lerp(rBase, rTop, t);
  };

  // Subtle classical horizontal ashlar belt / necking rings
  const neckRing = new THREE.TorusGeometry(rTop + 0.004, 0.0085, 12, 40);
  neckRing.rotateX(Math.PI * 0.5);
  neckRing.translate(0, shaftTopY - 0.008, lz);
  trimParts.push(neckRing);

  const basePlinthRing = new THREE.TorusGeometry(rBase + 0.006, 0.01, 10, 40);
  basePlinthRing.rotateX(Math.PI * 0.5);
  basePlinthRing.translate(0, -0.605, lz);
  shadowStoneParts.push(basePlinthRing);

  // Flared Stone Corbel Throat & Overhanging Circular Gallery Deck (y = +0.475 to +0.602)
  const corbelThroatProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.468),
    new THREE.Vector2(rTop, 0.468),
    new THREE.Vector2(rTop + 0.012, 0.495),
    new THREE.Vector2(rTop + 0.032, 0.528),
    new THREE.Vector2(rTop + 0.056, 0.562),
    new THREE.Vector2(0.204, 0.574),
    new THREE.Vector2(0.212, 0.584),
    new THREE.Vector2(0.212, 0.602),
    new THREE.Vector2(0.198, 0.606),
    new THREE.Vector2(0.001, 0.606),
  ];
  const corbelThroat = new THREE.LatheGeometry(corbelThroatProfile, 44);
  corbelThroat.translate(0, 0, lz);
  trimParts.push(corbelThroat);

  // Recessed shadow frieze band behind the radial stone corbel brackets
  addCylPart(shadowStoneParts, 0.178, 0.146, 0.088, 36, 0, 0.525, lz);

  // 18 Individually Carved 3D Stone Corbel Brackets supporting the overhanging gallery slab!
  const corbelCount = 18;
  for (let i = 0; i < corbelCount; i++) {
    const ang = (i / corbelCount) * Math.PI * 2;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    // Lower corbel toe & upper projecting bracket head
    addBoxPart(
      trimParts,
      0.017,
      0.072,
      0.038,
      sinA * 0.168,
      0.528,
      lz + cosA * 0.168,
      0,
      ang,
      0
    );
    addBoxPart(
      trimParts,
      0.021,
      0.032,
      0.044,
      sinA * 0.184,
      0.558,
      lz + cosA * 0.184,
      0,
      ang,
      0
    );
  }

  // Classical Limestone Entrance Portico, Stone Steps & Paneled Timber Door (+Z front at base)
  const doorZ = lz + rBase - 0.004;
  // 3 stepped cream-limestone entrance treads descending onto the mossy trail
  addBoxPart(shadowStoneParts, 0.196, 0.028, 0.068, 0, -0.635, doorZ + 0.042);
  addBoxPart(trimParts, 0.172, 0.026, 0.056, 0, -0.610, doorZ + 0.034);
  addBoxPart(trimParts, 0.150, 0.022, 0.044, 0, -0.586, doorZ + 0.025);

  // Projecting stone doorway surround box & pilasters (y = -0.58 to -0.355)
  addBoxPart(trimParts, 0.132, 0.228, 0.044, 0, -0.468, doorZ - 0.004);
  // Left & right carved stone door jamb pilasters
  for (const s of [-1, 1]) {
    addBoxPart(trimParts, 0.022, 0.214, 0.024, s * 0.052, -0.474, doorZ + 0.018);
    addBoxPart(shadowStoneParts, 0.026, 0.016, 0.028, s * 0.052, -0.576, doorZ + 0.020);
  }
  // Classical overhanging doorway entablature lintel & triangular pediment hood!
  addBoxPart(trimParts, 0.166, 0.022, 0.056, 0, -0.352, doorZ + 0.018);
  addBoxPart(shadowStoneParts, 0.152, 0.011, 0.048, 0, -0.368, doorZ + 0.016);
  // Crisp projecting classical triangular pediment cap crowning the entrance
  const pedShape = new THREE.Shape();
  pedShape.moveTo(-0.086, 0);
  pedShape.lineTo(0.086, 0);
  pedShape.lineTo(0, 0.042);
  pedShape.closePath();
  const pedGeo = new THREE.ExtrudeGeometry(pedShape, {
    depth: 0.048,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  pedGeo.translate(0, -0.341, doorZ - 0.002);
  trimParts.push(pedGeo);

  // Recessed dark-walnut paneled timber lighthouse door with carved stiles, rails & inset panels
  addBoxPart(timberParts, 0.082, 0.196, 0.014, 0, -0.476, doorZ + 0.012);
  // Vertical center stile & horizontal rails giving crisp relief shadow
  addBoxPart(timberParts, 0.011, 0.194, 0.020, 0, -0.476, doorZ + 0.016);
  addBoxPart(timberParts, 0.082, 0.014, 0.020, 0, -0.388, doorZ + 0.016);
  addBoxPart(timberParts, 0.082, 0.014, 0.020, 0, -0.472, doorZ + 0.016);
  addBoxPart(timberParts, 0.082, 0.016, 0.020, 0, -0.562, doorZ + 0.016);
  // Dark recessed shadow border inside door frame
  addBoxPart(windowGlassParts, 0.086, 0.200, 0.008, 0, -0.476, doorZ + 0.009);

  // Helper: Recessed Architectural Lighthouse Window with Carved Limestone Surround, Sill & Mullions
  const addLighthouseWindow = (wy: number, yawAngle: number, winW: number, winH: number) => {
    const r = shaftRadiusAtY(wy);
    const sinA = Math.sin(yawAngle);
    const cosA = Math.cos(yawAngle);
    const wx = sinA * (r + 0.002);
    const wz = lz + cosA * (r + 0.002);

    // Outer carved stone jambs, lintel, and protruding stone sill
    const addLocal = (
      target: THREE.BufferGeometry[],
      bw: number,
      bh: number,
      bd: number,
      lx: number,
      ly: number,
      ld: number
    ) => {
      const ox = wx + cosA * lx + sinA * ld;
      const oz = wz - sinA * lx + cosA * ld;
      addBoxPart(target, bw, bh, bd, ox, wy + ly, oz, 0, yawAngle, 0);
    };

    // Protruding carved stone sill & lintel
    addLocal(trimParts, winW + 0.032, 0.016, 0.034, 0, -winH * 0.5 - 0.008, 0.004);
    addLocal(trimParts, winW + 0.028, 0.016, 0.030, 0, winH * 0.5 + 0.008, 0.002);
    // Left & right carved stone quoin jambs
    addLocal(trimParts, 0.014, winH + 0.004, 0.026, -(winW * 0.5 + 0.007), 0, 0.001);
    addLocal(trimParts, 0.014, winH + 0.004, 0.026, winW * 0.5 + 0.007, 0, 0.001);
    // Deep recessed bronze-dark glass reveal
    addLocal(windowGlassParts, winW, winH, 0.012, 0, 0, -0.003);
    // Slender interior timber/stone cross-mullion bars
    addLocal(shadowStoneParts, 0.0055, winH, 0.014, 0, 0, 0.002);
    addLocal(shadowStoneParts, winW, 0.0055, 0.014, 0, 0.008, 0.002);
  };

  // Front face (+Z) twin vertically stacked windows + side windows matching reference 1:1
  addLighthouseWindow(-0.045, 0, 0.056, 0.112);
  addLighthouseWindow(0.245, 0, 0.054, 0.108);
  addLighthouseWindow(0.245, Math.PI * 0.44, 0.050, 0.102); // visible right-flank window!
  addLighthouseWindow(-0.045, -Math.PI * 0.44, 0.050, 0.102); // balanced left-flank window!

  const trimGeo = mergeAndDispose(trimParts, { boxUvScale: 3.1 });
  const shadowStoneGeo = mergeAndDispose(shadowStoneParts, { boxUvScale: 3.1 });
  const timberGeo = mergeAndDispose(timberParts, { boxUvScale: 4.0 });
  const windowGlassGeo = mergeAndDispose(windowGlassParts);
  disposables.push(trimGeo, shadowStoneGeo, timberGeo, windowGlassGeo);

  root.add(new THREE.Mesh(trimGeo, res.limestoneTrim));
  root.add(new THREE.Mesh(shadowStoneGeo, res.limestoneShadow));
  root.add(new THREE.Mesh(timberGeo, res.darkTimber));
  root.add(new THREE.Mesh(windowGlassGeo, res.bronzeWindow));

  // 4. Brushed-Brass Gallery Balustrade, Watchroom Drum, Glazed Lantern Astragals & Ribbed Cupola
  const brassParts: THREE.BufferGeometry[] = [];
  const bronzeAccentParts: THREE.BufferGeometry[] = [];

  // Tiny gleaming brass doorknob on the timber entrance door
  const knob = new THREE.SphereGeometry(0.0055, 10, 8);
  knob.translate(0.024, -0.482, doorZ + 0.028);
  brassParts.push(knob);

  // Lower Gallery Deck Balustrade Railing (r = 0.200, y = 0.602 to 0.694)
  const railR = 0.200;
  const lowerTopRail = new THREE.TorusGeometry(railR, 0.0058, 12, 48);
  lowerTopRail.rotateX(Math.PI * 0.5);
  lowerTopRail.translate(0, 0.692, lz);
  brassParts.push(lowerTopRail);

  const lowerMidRail = new THREE.TorusGeometry(railR, 0.0036, 10, 44);
  lowerMidRail.rotateX(Math.PI * 0.5);
  lowerMidRail.translate(0, 0.646, lz);
  bronzeAccentParts.push(lowerMidRail);

  const lowerCurbRing = new THREE.TorusGeometry(railR, 0.0052, 10, 44);
  lowerCurbRing.rotateX(Math.PI * 0.5);
  lowerCurbRing.translate(0, 0.606, lz);
  bronzeAccentParts.push(lowerCurbRing);

  const stanchionCount = 24;
  for (let i = 0; i < stanchionCount; i++) {
    const ang = (i / stanchionCount) * Math.PI * 2;
    const isPost = i % 3 === 0;
    addCylPart(
      isPost ? brassParts : bronzeAccentParts,
      isPost ? 0.0046 : 0.0028,
      isPost ? 0.0052 : 0.0030,
      0.088,
      8,
      Math.sin(ang) * railR,
      0.648,
      lz + Math.cos(ang) * railR
    );
    if (isPost) {
      const postCap = new THREE.SphereGeometry(0.0064, 8, 6);
      postCap.translate(Math.sin(ang) * railR, 0.696, lz + Math.cos(ang) * railR);
      brassParts.push(postCap);
    }
  }

  // Brushed-Brass Cylindrical Watchroom Drum (y = 0.602 to 0.742) with horizontal turned moldings
  const watchroomProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.156, 0.602),
    new THREE.Vector2(0.152, 0.618),
    new THREE.Vector2(0.145, 0.625),
    new THREE.Vector2(0.145, 0.726),
    new THREE.Vector2(0.158, 0.735),
    new THREE.Vector2(0.163, 0.744), // upper lantern gallery catwalk ledge!
    new THREE.Vector2(0.156, 0.752),
    new THREE.Vector2(0.132, 0.754),
  ];
  const watchroomLathe = new THREE.LatheGeometry(watchroomProfile, 40);
  watchroomLathe.translate(0, 0, lz);
  bronzeAccentParts.push(watchroomLathe);

  // Turned brushed-brass decorative molding rings & vertical standing-seam panel ribs on watchroom
  for (const ry of [0.626, 0.678, 0.738]) {
    const ring = new THREE.TorusGeometry(ry > 0.72 ? 0.161 : 0.148, 0.005, 10, 44);
    ring.rotateX(Math.PI * 0.5);
    ring.translate(0, ry, lz);
    brassParts.push(ring);
  }
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    addBoxPart(
      brassParts,
      0.005,
      0.106,
      0.007,
      Math.sin(ang) * 0.146,
      0.676,
      lz + Math.cos(ang) * 0.146,
      0,
      ang,
      0
    );
  }

  // Secondary Upper Brass Lantern Guardrail (r = 0.156, y = 0.748 to 0.795)
  const upperRailR = 0.156;
  const upperRail = new THREE.TorusGeometry(upperRailR, 0.0038, 10, 40);
  upperRail.rotateX(Math.PI * 0.5);
  upperRail.translate(0, 0.794, lz);
  brassParts.push(upperRail);
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    addCylPart(
      brassParts,
      0.0024,
      0.0026,
      0.048,
      6,
      Math.sin(ang) * upperRailR,
      0.770,
      lz + Math.cos(ang) * upperRailR
    );
  }

  // Glazed Lantern Room Brass Astragal Mullions & Glazing Transoms (y = 0.752 to 0.952)
  const lanternR = 0.128;
  const lanternBotY = 0.752;
  const lanternTopY = 0.952;
  const lanternH = lanternTopY - lanternBotY;
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    addCylPart(
      brassParts,
      0.0038,
      0.0040,
      lanternH,
      8,
      Math.sin(ang) * lanternR,
      (lanternBotY + lanternTopY) * 0.5,
      lz + Math.cos(ang) * lanternR
    );
  }
  for (const ty of [0.818, 0.886, lanternTopY]) {
    const ring = new THREE.TorusGeometry(
      ty === lanternTopY ? 0.136 : lanternR + 0.001,
      ty === lanternTopY ? 0.0065 : 0.0032,
      10,
      40
    );
    ring.rotateX(Math.PI * 0.5);
    ring.translate(0, ty, lz);
    brassParts.push(ring);
  }

  // Ribbed Brushed-Brass Cupola Dome, Cornice Eaves, Ventilator Ball & Lightning Finial (y = 0.952 to 1.158)
  const cupolaProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.146, 0.950), // projecting brass eaves drip edge
    new THREE.Vector2(0.142, 0.962),
    new THREE.Vector2(0.132, 0.974),
    new THREE.Vector2(0.118, 0.996),
    new THREE.Vector2(0.095, 1.020),
    new THREE.Vector2(0.064, 1.040),
    new THREE.Vector2(0.032, 1.052),
    new THREE.Vector2(0.022, 1.058),
    new THREE.Vector2(0.001, 1.060),
  ];
  const cupolaLathe = new THREE.LatheGeometry(cupolaProfile, 40);
  cupolaLathe.translate(0, 0, lz);
  bronzeAccentParts.push(cupolaLathe);

  // 12 Graceful Curved Standing-Seam Dome Ribs sweeping up the cupola!
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    const ribPts: [number, number, number][] = [
      [sinA * 0.136, 0.962, lz + cosA * 0.136],
      [sinA * 0.118, 0.996, lz + cosA * 0.118],
      [sinA * 0.088, 1.026, lz + cosA * 0.088],
      [sinA * 0.048, 1.046, lz + cosA * 0.048],
      [sinA * 0.018, 1.057, lz + cosA * 0.018],
    ];
    addCurvedLimb(brassParts, ribPts, 0.0038, 0.0026, 8, 6);
  }

  // Turned cupola finial neck, spherical copper-brass ventilator ball, and lightning spire!
  addCylPart(brassParts, 0.014, 0.022, 0.018, 16, 0, 1.064, lz);
  const ventBall = new THREE.SphereGeometry(0.021, 18, 14);
  ventBall.translate(0, 1.086, lz);
  brassParts.push(ventBall);
  const ventCollar = new THREE.TorusGeometry(0.0215, 0.003, 8, 24);
  ventCollar.rotateX(Math.PI * 0.5);
  ventCollar.translate(0, 1.086, lz);
  brassParts.push(ventCollar);
  const spire = new THREE.ConeGeometry(0.0065, 0.062, 12);
  spire.translate(0, 1.132, lz);
  brassParts.push(spire);

  // 5. Miniature Antique Brass Pocket Compass nestled naturally into the mossy right coastal cliff!
  // Tucked cleanly on the right rocky mossy ledge so it feels discovered & authentic (never billboard-like!)
  const compX = 0.54;
  const compY = -0.94;
  const compZ = 0.785;
  const compMat = new THREE.Matrix4().compose(
    new THREE.Vector3(compX, compY, compZ),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.34, 0.56, -0.22)),
    new THREE.Vector3(1, 1, 1)
  );
  const pushCompassPart = (target: THREE.BufferGeometry[], g: THREE.BufferGeometry) => {
    g.applyMatrix4(compMat);
    target.push(g);
  };

  // Brass pocket compass case back, beveled rim, winding crown & hanging bow ring
  const compCase = new THREE.CylinderGeometry(0.062, 0.059, 0.021, 28);
  compCase.rotateX(Math.PI * 0.5);
  pushCompassPart(brassParts, compCase);

  const compBezel = new THREE.TorusGeometry(0.060, 0.0072, 12, 32);
  compBezel.translate(0, 0, 0.010);
  pushCompassPart(brassParts, compBezel);

  const compNeck = new THREE.CylinderGeometry(0.0095, 0.012, 0.019, 12);
  compNeck.translate(0, 0.069, 0);
  pushCompassPart(brassParts, compNeck);

  const compBow = new THREE.TorusGeometry(0.021, 0.0042, 10, 24);
  compBow.translate(0, 0.088, 0);
  pushCompassPart(brassParts, compBow);

  // Parchment compass dial face & sculpted dark-bronze 8-point compass rose
  const compDialParts: THREE.BufferGeometry[] = [];
  const compDial = new THREE.CylinderGeometry(0.053, 0.053, 0.006, 28);
  compDial.rotateX(Math.PI * 0.5);
  compDial.translate(0, 0, 0.010);
  pushCompassPart(compDialParts, compDial);

  const compRoseParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const isCard = i % 2 === 0;
    const ang = (i / 8) * Math.PI * 2;
    const pointer = new THREE.ConeGeometry(isCard ? 0.0085 : 0.005, isCard ? 0.041 : 0.026, 4);
    pointer.translate(0, isCard ? 0.0205 : 0.013, 0);
    pointer.rotateZ(ang);
    pointer.translate(0, 0, 0.015);
    pushCompassPart(compRoseParts, pointer);
  }
  const compPin = new THREE.SphereGeometry(0.0066, 10, 8);
  compPin.translate(0, 0, 0.017);
  pushCompassPart(brassParts, compPin);

  const brassGeo = mergeAndDispose(brassParts);
  const bronzeAccentGeo = mergeAndDispose(bronzeAccentParts);
  const compDialGeo = mergeAndDispose(compDialParts);
  const compRoseGeo = mergeAndDispose(compRoseParts);
  clampGeometryToAlcove(brassGeo, 0.06);
  clampGeometryToAlcove(bronzeAccentGeo, 0.06);
  clampGeometryToAlcove(compDialGeo, 0.06);
  clampGeometryToAlcove(compRoseGeo, 0.06);
  disposables.push(brassGeo, bronzeAccentGeo, compDialGeo, compRoseGeo);

  root.add(new THREE.Mesh(brassGeo, res.brass));
  root.add(new THREE.Mesh(bronzeAccentGeo, res.antiqueBronze));
  root.add(new THREE.Mesh(compDialGeo, res.clockFace));
  root.add(new THREE.Mesh(compRoseGeo, res.bronzeWindow));

  // 6. Translucent Glazed Lantern Cylinder & Rotating Glowing Fresnel Lens Beacon!
  const lanternGlassGeo = new THREE.CylinderGeometry(0.123, 0.123, lanternH - 0.006, 32, 1, true);
  lanternGlassGeo.translate(0, (lanternBotY + lanternTopY) * 0.5, lz);
  disposables.push(lanternGlassGeo);
  root.add(new THREE.Mesh(lanternGlassGeo, res.lanternGlass));

  const beaconRotor = new THREE.Group();
  beaconRotor.position.set(0, 0.850, lz);
  root.add(beaconRotor);

  // Concentric ribbed catadioptric Fresnel lens glass profile
  const fresnelProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.068),
    new THREE.Vector2(0.044, -0.068),
    new THREE.Vector2(0.056, -0.048),
    new THREE.Vector2(0.050, -0.036),
    new THREE.Vector2(0.062, -0.016),
    new THREE.Vector2(0.066, 0.0), // central Fresnel bullseye equator
    new THREE.Vector2(0.062, 0.016),
    new THREE.Vector2(0.050, 0.036),
    new THREE.Vector2(0.056, 0.048),
    new THREE.Vector2(0.044, 0.068),
    new THREE.Vector2(0.001, 0.068),
  ];
  const fresnelGeo = new THREE.LatheGeometry(fresnelProfile, 28);
  disposables.push(fresnelGeo);
  beaconRotor.add(new THREE.Mesh(fresnelGeo, res.beaconCore));

  // Brass Fresnel lens optic cage rings (rotates gently with the lens!)
  const cageParts: THREE.BufferGeometry[] = [];
  for (const cy of [-0.066, 0.066]) {
    const r = new THREE.TorusGeometry(0.046, 0.0045, 8, 24);
    r.rotateX(Math.PI * 0.5);
    r.translate(0, cy, 0);
    cageParts.push(r);
  }
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    const bullseye = new THREE.TorusGeometry(0.028, 0.0035, 8, 20);
    bullseye.rotateY(ang);
    bullseye.translate(Math.sin(ang) * 0.062, 0, Math.cos(ang) * 0.062);
    cageParts.push(bullseye);
  }
  const cageGeo = mergeAndDispose(cageParts);
  disposables.push(cageGeo);
  beaconRotor.add(new THREE.Mesh(cageGeo, res.brass));

  // Soft warm golden beacon halo sphere bathing the inside of the lantern glass
  const haloGeo = new THREE.SphereGeometry(0.098, 20, 16);
  disposables.push(haloGeo);
  beaconRotor.add(new THREE.Mesh(haloGeo, res.beaconHalo));

  // 7. Sculpted Moss-Kissed Coastal Granite Boulders & Sunlit Winding Stepping Stones
  const rockParts: THREE.BufferGeometry[] = [];
  const rockSpecs: [number, number, number, number, number, number, number, number][] = [
    [-0.41, -1.11, 0.832, 0.135, 0.076, 0.064, 0.35, 19], // prominent sunlit left coastal boulder framing text
    [0.34, -1.14, 0.832, 0.138, 0.070, 0.062, -0.45, 31], // prominent sunlit right coastal boulder framing text
    [-0.25, -0.77, 0.69, 0.092, 0.052, 0.062, 0.8, 47],
    [0.52, -1.03, 0.785, 0.118, 0.068, 0.065, -0.3, 61], // mossy pedestal boulder cleanly cradling the compass
    [0.31, -0.79, 0.68, 0.085, 0.048, 0.058, 1.1, 73],
    // Flat weathered stepping stones hugging the winding footpath up to the doorway
    [-0.12, -1.23, 0.848, 0.082, 0.019, 0.035, 0.18, 83],
    [-0.04, -1.14, 0.832, 0.078, 0.019, 0.033, -0.14, 89],
    [0.02, -1.03, 0.812, 0.074, 0.019, 0.032, 0.22, 97],
    [-0.02, -0.92, 0.792, 0.074, 0.019, 0.032, -0.18, 103],
    [0.01, -0.80, 0.772, 0.076, 0.019, 0.033, 0.10, 109],
  ];
  const colTmp = new THREE.Color();
  for (const [rx, ry, rzPos, sx, sy, sz, rotY, seed] of rockSpecs) {
    const rock = new THREE.IcosahedronGeometry(1, 2);
    const pos = rock.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n1 = fbmTile(vx * 0.5 + 0.5, vy * 0.5 + vz * 0.3 + 0.5, 4, 3, seed);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      const disp = 0.80 + ridge * 0.30;
      const flatBot = vy < -0.35 ? -0.35 + (vy + 0.35) * 0.35 : vy;
      pos.setXYZ(i, vx * sx * disp, flatBot * sy * disp, vz * sz * disp);

      if (vy < -0.22) {
        colTmp.setHex(0x567140); // mossy underside
      } else if (vy > 0.18 && vx < 0.32) {
        colTmp.setHex(0xf0e4cc); // crisp warm sunlit sandstone/granite top
      } else {
        colTmp.setHex(0xbaa98e);
      }
      colors[i * 3] = colTmp.r;
      colors[i * 3 + 1] = colTmp.g;
      colors[i * 3 + 2] = colTmp.b;
    }
    rock.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    rock.rotateY(rotY);
    rock.translate(rx, ry, rzPos);
    clampGeometryToAlcove(rock, 0.06);
    rock.computeVertexNormals();
    rockParts.push(rock);
  }
  const rockGeo = mergeAndDispose(rockParts, { keepColor: true, boxUvScale: 3.2 });
  disposables.push(rockGeo);
  root.add(new THREE.Mesh(rockGeo, res.alpineGranite));

  // 8. Sculpted Gnarled Coastal Live-Oak Trunks & Sinuous Branches (Visible Trunks Framing Typography!)
  const barkParts: THREE.BufferGeometry[] = [];

  // Foreground-Left Coastal Live Oak (gnarled visible trunk rising beside "Zero to One / Developer")
  addCurvedLimb(
    barkParts,
    [
      [-0.51, -1.18, 0.79],
      [-0.49, -1.02, 0.78],
      [-0.46, -0.86, 0.77],
      [-0.47, -0.71, 0.76],
    ],
    0.042,
    0.017,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.47, -0.89, 0.77],
      [-0.56, -0.79, 0.79],
      [-0.62, -0.69, 0.80],
    ],
    0.020,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.46, -0.84, 0.77],
      [-0.38, -0.75, 0.75],
      [-0.31, -0.66, 0.74],
    ],
    0.019,
    0.007,
    8,
    6
  );

  // Foreground-Right Coastal Live Oak (tall graceful visible trunk rising beside "with Agency", leaning inward!)
  addCurvedLimb(
    barkParts,
    [
      [0.45, -1.18, 0.80],
      [0.48, -0.98, 0.79],
      [0.45, -0.78, 0.77],
      [0.39, -0.58, 0.75],
    ],
    0.044,
    0.016,
    12,
    8
  );
  addCurvedLimb(
    barkParts,
    [
      [0.46, -0.82, 0.78],
      [0.55, -0.70, 0.79],
      [0.62, -0.58, 0.80],
    ],
    0.021,
    0.008,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [0.43, -0.72, 0.76],
      [0.33, -0.60, 0.74],
      [0.26, -0.49, 0.73],
    ],
    0.019,
    0.007,
    8,
    6
  );
  addCurvedLimb(
    barkParts,
    [
      [0.40, -0.62, 0.75],
      [0.44, -0.50, 0.75],
      [0.48, -0.41, 0.76],
    ],
    0.014,
    0.006,
    7,
    6
  );

  // Mid-Left Background Sunlit Coastal Oak behind left flank of lighthouse (taller & lush like reference!)
  addCurvedLimb(
    barkParts,
    [
      [-0.35, -0.78, 0.56],
      [-0.37, -0.60, 0.55],
      [-0.34, -0.42, 0.55],
    ],
    0.028,
    0.012,
    10,
    7
  );
  addCurvedLimb(
    barkParts,
    [
      [-0.36, -0.55, 0.55],
      [-0.27, -0.43, 0.54],
      [-0.20, -0.34, 0.54],
    ],
    0.015,
    0.006,
    7,
    6
  );

  // Mid-Right Background Shrub Trunk tucking behind right base
  addCurvedLimb(
    barkParts,
    [
      [0.34, -0.76, 0.56],
      [0.36, -0.61, 0.56],
      [0.33, -0.47, 0.55],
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

  // 9. Ultra-Lush Coastal Live-Oak Canopies & Mossy Hillside Tufts (~700 Tri-Plane Cards!)
  const coastalPalette = [0x38582a, 0x679140, 0xa8c860, 0xe4ed94] as const;
  const rng = mulberry32(190428);
  const cards: FoliageCardSpec[] = [];

  const addCanopyLobe = (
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
      cards.push({
        x: cx + dx * rx,
        y: cy + dy * ry,
        z: cz + dz * rz,
        scale: lerp(sizeMin, sizeMax, rng()),
        scaleY: 0.84 + rng() * 0.24,
        tintHex: rDist < 0.44 ? 0x2b4720 : foliageCardTint(dx, dy, coastalPalette),
      });
    }
  };

  // Foreground-Left Coastal Live-Oak Umbrella Crown (plush & wide, hugging the left vitrine rail!)
  addCanopyLobe(-0.50, -0.68, 0.78, 0.27, 0.20, 0.075, 132, 0.10, 0.165);
  addCanopyLobe(-0.34, -0.64, 0.75, 0.16, 0.14, 0.06, 58, 0.09, 0.145);
  addCanopyLobe(-0.62, -0.84, 0.81, 0.20, 0.22, 0.055, 72, 0.088, 0.138);

  // Foreground-Right Coastal Live-Oak Tall Umbrella Crown (framing right flank, visible trunk below!)
  addCanopyLobe(0.44, -0.52, 0.77, 0.27, 0.22, 0.075, 136, 0.10, 0.165);
  addCanopyLobe(0.28, -0.47, 0.74, 0.16, 0.14, 0.06, 58, 0.09, 0.145);
  addCanopyLobe(0.59, -0.64, 0.80, 0.18, 0.18, 0.055, 64, 0.088, 0.138);

  // Mid-Left Sunlit Background Live Oak behind left shoulder of lighthouse (signature higher silhouette!)
  addCanopyLobe(-0.34, -0.38, 0.56, 0.21, 0.19, 0.065, 92, 0.098, 0.155);

  // Mid-Right Coastal Shrub/Tree behind right shoulder of lighthouse
  addCanopyLobe(0.34, -0.46, 0.56, 0.16, 0.15, 0.055, 54, 0.09, 0.14);

  // Plush lower-left & lower-right mossy fern cushions hugging vitrine corners (keeping compass clear!)
  addCanopyLobe(-0.66, -1.04, 0.83, 0.20, 0.22, 0.045, 64, 0.078, 0.122);
  addCanopyLobe(0.66, -1.14, 0.83, 0.18, 0.16, 0.045, 44, 0.074, 0.114);

  // 145 velvety moss & coastal heather micro-tufts carpeting the hillock & path edges
  for (let i = 0; i < 145; i++) {
    const z = lerp(0.56, 0.84, rng());
    const halfW = maxHalfWidthAtZ(z, 0.072);
    const x = (rng() * 2 - 1) * halfW;
    // Keep winding path, lighthouse base, and antique pocket compass clearly visible!
    if (Math.abs(x - pathCenterX(z)) < 0.066 && z > 0.73) continue;
    if (Math.hypot(x, z - lz) < 0.24) continue;
    if (Math.hypot(x - compX, z - compZ) < 0.12) continue;
    const hy = hillHeight(x, z);
    const isForeground = z > 0.76;
    cards.push({
      x,
      y: hy + 0.024,
      z,
      scale: lerp(0.068, 0.116, rng()),
      scaleY: 0.65 + rng() * 0.22,
      tintHex: isForeground
        ? rng() > 0.45
          ? 0x4b7432
          : 0x628c3c
        : x < 0.14
          ? 0xbcd66c
          : 0x80a644,
    });
  }

  const coastalSwayGroup = new THREE.Group();
  coastalSwayGroup.position.set(0, -1.24, 0);
  coastalSwayGroup.add(createFoliageCardsMesh(triCardGeo, res.leafCards, cards, -1.24));
  root.add(coastalSwayGroup);

  return { coastalSwayGroup, beaconRotor };
}
