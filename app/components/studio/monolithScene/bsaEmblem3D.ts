import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type BsaEmblemVariant = "terrarium" | "crystal";

export type BsaEmblemHandle = {
  group: THREE.Group;
  dispose: () => void;
};

type Vec2 = readonly [number, number];

// ============================================================================
// Pure-Math Vector & Shape Helpers (100% Web-Worker Safe — zero DOM access)
// ============================================================================

function shapeFromPolygon(pts: readonly Vec2[]): THREE.Shape {
  const shape = new THREE.Shape();
  if (pts.length === 0) return shape;
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  return shape;
}

/**
 * Mirrors a right-half polyline cleanly across x = 0 so symmetric heraldic
 * silhouettes are mathematically exact.
 */
function mirrorRightHalfToClosed(rightPts: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < rightPts.length; i++) {
    out.push(rightPts[i]);
  }
  for (let i = rightPts.length - 1; i >= 0; i--) {
    const [x, y] = rightPts[i];
    if (Math.abs(x) < 1e-5) continue;
    out.push([-x, y]);
  }
  return out;
}

/**
 * Corner-preserving Chaikin smoothing: keeps crisp acute points and feather tips
 * sharp (cosAngle < sharpCos) while smoothing gentle heraldic arcs cleanly.
 */
function smoothHeraldicLoop(
  pts: readonly Vec2[],
  iterations = 1,
  sharpCos = 0.56,
): Vec2[] {
  let cur = pts.slice();
  for (let it = 0; it < iterations; it++) {
    const n = cur.length;
    const next: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const prev = cur[(i - 1 + n) % n];
      const p = cur[i];
      const nxt = cur[(i + 1) % n];
      const v1x = p[0] - prev[0];
      const v1y = p[1] - prev[1];
      const v2x = nxt[0] - p[0];
      const v2y = nxt[1] - p[1];
      const l1 = Math.hypot(v1x, v1y) || 1e-6;
      const l2 = Math.hypot(v2x, v2y) || 1e-6;
      const cosA = (v1x * v2x + v1y * v2y) / (l1 * l2);

      if (cosA < sharpCos) {
        next.push(p);
      } else {
        next.push([
          prev[0] * 0.18 + p[0] * 0.82,
          prev[1] * 0.18 + p[1] * 0.82,
        ]);
        next.push([
          p[0] * 0.82 + nxt[0] * 0.18,
          p[1] * 0.82 + nxt[1] * 0.18,
        ]);
      }
    }
    cur = next;
  }
  return cur;
}

/**
 * Builds a crisp 5-point upright heraldic star centered at (cx, cy).
 */
function createFivePointStarShape(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRatio = 0.39,
): THREE.Shape {
  const shape = new THREE.Shape();
  const innerRadius = outerRadius * innerRatio;
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

type ExtrudeLayerOptions = {
  depth: number;
  zStart: number;
  bevelThickness: number;
  bevelSize: number;
  bevelSegments?: number;
  curveSegments?: number;
};

function extrudeShapesAtZ(
  shapes: THREE.Shape | THREE.Shape[],
  opts: ExtrudeLayerOptions,
): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: opts.depth,
    bevelEnabled: opts.bevelThickness > 0 && opts.bevelSize > 0,
    bevelThickness: opts.bevelThickness,
    bevelSize: opts.bevelSize,
    bevelOffset: 0,
    bevelSegments: opts.bevelSegments ?? 3,
    curveSegments: opts.curveSegments ?? 28,
    steps: 1,
  });
  geo.translate(0, 0, opts.zStart);
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();
  nonIndexed.deleteAttribute("uv");
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function mergeNormalized(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0];
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error("bsaEmblem3D: mergeGeometries returned null");
  }
  return merged;
}

// ============================================================================
// Layer 1 Geometry: Iconic BSA Fleur-de-lis (Backplate, Field, Crimson Frame,
//                   Compass Needle, 2 Side Stars, Bottom Trefoil Scroll)
// ============================================================================

/**
 * Full solid fleur-de-lis silhouette (used for metallic backing rim and
 * slightly inset white/satin recessed interior field).
 * Preserves authentic open negative space between side lobes, tail fans, and
 * bottom trefoil scroll while tucking invisibly behind the eagle body so the
 * 3D emblem is one unbroken minted medallion from every viewing angle.
 */
function buildFleurBackingSilhouetteShape(inset = 0): THREE.Shape {
  const s = 1 - inset;
  const shape = new THREE.Shape();

  const topY = 0.500 - inset * 0.55;
  shape.moveTo(0, topY);

  // Right upper central petal outer ogive sweep down to waist notch
  shape.bezierCurveTo(
    0.056 * s, 0.392,
    0.128 * s, 0.270,
    0.151 * s, 0.176,
  );

  // Right upper brow arch curving smoothly into outer side lobe
  shape.bezierCurveTo(
    0.214 * s, 0.206,
    0.326 * s, 0.208,
    0.399 * s, 0.146,
  );
  shape.bezierCurveTo(
    0.415 * s, 0.132,
    0.422 * s, 0.119,
    0.426 * s, 0.107,
  );

  // Outer right side lobe sweeping cleanly down to lower hook tip
  shape.bezierCurveTo(
    0.450 * s, 0.056,
    0.448 * s, -0.020,
    0.415 * s, -0.074,
  );
  shape.bezierCurveTo(
    0.391 * s, -0.112,
    0.354 * s, -0.139,
    0.317 * s, -0.157 + inset * 0.15,
  );

  // Inner curve of right side lobe hook curling upward
  shape.bezierCurveTo(
    0.317 * s, -0.124,
    0.300 * s, -0.084,
    0.260 * s, -0.047,
  );

  // Tuck invisibly behind wing trailing edge, shield, & upper leg so ZERO stray
  // bridge protrudes into the open negative space around the outer tail fans!
  shape.lineTo(0.170 * s, -0.066);
  shape.lineTo(0.088 * s, -0.104);
  shape.lineTo(0.068 * s, -0.160);
  shape.lineTo(0.088 * s, -0.228);
  shape.lineTo(0.126 * s, -0.222);

  // Right bottom trefoil scroll upper hook curve
  shape.bezierCurveTo(
    0.174 * s, -0.252,
    0.232 * s, -0.250,
    0.264 * s, -0.193,
  );

  // Outer sweeping curve of right bottom scroll lobe
  shape.bezierCurveTo(
    0.277 * s, -0.244,
    0.270 * s, -0.306,
    0.244 * s, -0.340,
  );
  shape.bezierCurveTo(
    0.210 * s, -0.382,
    0.148 * s, -0.398,
    0.087 * s, -0.380,
  );

  // Right side of bottom central pointed finial
  shape.bezierCurveTo(
    0.058 * s, -0.436,
    0.028 * s, -0.476,
    0, -0.500 + inset * 0.55,
  );

  // Mirror cleanly across x = 0 back up the left side
  shape.bezierCurveTo(
    -0.028 * s, -0.476,
    -0.058 * s, -0.436,
    -0.087 * s, -0.380,
  );
  shape.bezierCurveTo(
    -0.148 * s, -0.398,
    -0.210 * s, -0.382,
    -0.244 * s, -0.340,
  );
  shape.bezierCurveTo(
    -0.270 * s, -0.306,
    -0.277 * s, -0.244,
    -0.264 * s, -0.193,
  );
  shape.bezierCurveTo(
    -0.232 * s, -0.250,
    -0.174 * s, -0.252,
    -0.126 * s, -0.222,
  );
  shape.lineTo(-0.088 * s, -0.228);
  shape.lineTo(-0.068 * s, -0.160);
  shape.lineTo(-0.088 * s, -0.104);
  shape.lineTo(-0.170 * s, -0.066);
  shape.lineTo(-0.260 * s, -0.047);
  shape.bezierCurveTo(
    -0.300 * s, -0.084,
    -0.317 * s, -0.124,
    -0.317 * s, -0.157 + inset * 0.15,
  );
  shape.bezierCurveTo(
    -0.354 * s, -0.139,
    -0.391 * s, -0.112,
    -0.415 * s, -0.074,
  );
  shape.bezierCurveTo(
    -0.448 * s, -0.020,
    -0.450 * s, 0.056,
    -0.426 * s, 0.107,
  );
  shape.bezierCurveTo(
    -0.422 * s, 0.119,
    -0.415 * s, 0.132,
    -0.399 * s, 0.146,
  );
  shape.bezierCurveTo(
    -0.326 * s, 0.208,
    -0.214 * s, 0.206,
    -0.151 * s, 0.176,
  );
  shape.bezierCurveTo(
    -0.128 * s, 0.270,
    -0.056 * s, 0.392,
    0, topY,
  );

  shape.closePath();
  return shape;
}

/**
 * Raised crimson enamel upper fleur-de-lis frame (central upper petal + two side brow arches).
 */
function buildUpperFleurBorderShape(): THREE.Shape {
  const shape = new THREE.Shape();

  shape.moveTo(0, 0.500);
  shape.bezierCurveTo(0.056, 0.392, 0.128, 0.270, 0.151, 0.176);
  shape.bezierCurveTo(0.214, 0.206, 0.326, 0.208, 0.399, 0.146);
  shape.lineTo(0.345, 0.146);

  shape.bezierCurveTo(0.296, 0.172, 0.214, 0.172, 0.126, 0.126);
  shape.bezierCurveTo(0.116, 0.208, 0.056, 0.334, 0, 0.426);

  shape.bezierCurveTo(-0.056, 0.334, -0.116, 0.208, -0.126, 0.126);
  shape.bezierCurveTo(-0.214, 0.172, -0.296, 0.172, -0.345, 0.146);
  shape.lineTo(-0.399, 0.146);

  shape.bezierCurveTo(-0.326, 0.208, -0.214, 0.206, -0.151, 0.176);
  shape.bezierCurveTo(-0.128, 0.270, -0.056, 0.392, 0, 0.500);
  shape.closePath();

  return shape;
}

/**
 * Slender vertical compass needle centered inside the upper fleur-de-lis petal.
 */
function buildCompassNeedleShape(): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.416);
  shape.bezierCurveTo(0.0045, 0.360, 0.014, 0.250, 0.0195, 0.156);
  shape.quadraticCurveTo(0, 0.160, -0.0195, 0.156);
  shape.bezierCurveTo(-0.014, 0.250, -0.0045, 0.360, 0, 0.416);
  shape.closePath();
  return shape;
}

/**
 * Lower side-lobe crimson enamel crescent hook (side = +1 right, -1 left).
 */
function buildSideLobeBorderShape(side: 1 | -1): THREE.Shape {
  const x = (v: number) => v * side;
  const shape = new THREE.Shape();

  shape.moveTo(x(0.426), 0.107);
  shape.bezierCurveTo(x(0.450), 0.056, x(0.448), -0.020, x(0.415), -0.074);
  shape.bezierCurveTo(x(0.391), -0.112, x(0.354), -0.139, x(0.317), -0.157);

  shape.bezierCurveTo(x(0.318), -0.122, x(0.300), -0.082, x(0.260), -0.047);
  shape.lineTo(x(0.290), -0.024);

  shape.bezierCurveTo(x(0.320), -0.048, x(0.338), -0.076, x(0.344), -0.100);
  shape.bezierCurveTo(x(0.376), -0.072, x(0.402), -0.032, x(0.412), 0.026);
  shape.bezierCurveTo(x(0.415), 0.050, x(0.410), 0.068, x(0.405), 0.079);
  shape.lineTo(x(0.426), 0.107);
  shape.closePath();

  return shape;
}

/**
 * Raised crimson enamel bottom trefoil scroll frame.
 */
function buildBottomTrefoilBorderShape(): THREE.Shape {
  const shape = new THREE.Shape();

  shape.moveTo(0, -0.500);
  shape.bezierCurveTo(0.028, -0.476, 0.058, -0.436, 0.087, -0.380);
  shape.bezierCurveTo(0.148, -0.398, 0.210, -0.382, 0.244, -0.340);
  shape.bezierCurveTo(0.270, -0.306, 0.277, -0.244, 0.264, -0.193);

  shape.bezierCurveTo(0.236, -0.242, 0.184, -0.260, 0.126, -0.222);
  shape.lineTo(0.131, -0.258);

  shape.bezierCurveTo(0.158, -0.258, 0.176, -0.270, 0.178, -0.288);
  shape.quadraticCurveTo(0.209, -0.290, 0.234, -0.279);
  shape.bezierCurveTo(0.224, -0.314, 0.200, -0.340, 0.162, -0.355);
  shape.bezierCurveTo(0.128, -0.358, 0.098, -0.348, 0.074, -0.332);

  shape.bezierCurveTo(0.052, -0.386, 0.026, -0.428, 0, -0.456);

  shape.bezierCurveTo(-0.026, -0.428, -0.052, -0.386, -0.074, -0.332);
  shape.bezierCurveTo(-0.098, -0.348, -0.128, -0.358, -0.162, -0.355);
  shape.bezierCurveTo(-0.200, -0.340, -0.224, -0.314, -0.234, -0.279);
  shape.quadraticCurveTo(-0.209, -0.290, -0.178, -0.288);
  shape.bezierCurveTo(-0.176, -0.270, -0.158, -0.258, -0.131, -0.258);
  shape.lineTo(-0.126, -0.222);

  shape.bezierCurveTo(-0.184, -0.260, -0.236, -0.242, -0.264, -0.193);
  shape.bezierCurveTo(-0.277, -0.244, -0.270, -0.306, -0.244, -0.340);
  shape.bezierCurveTo(-0.210, -0.382, -0.148, -0.398, -0.087, -0.380);
  shape.bezierCurveTo(-0.058, -0.436, -0.028, -0.476, 0, -0.500);
  shape.closePath();

  return shape;
}

// ============================================================================
// Layer 2 Geometry: Iconic Royal-Blue BSA Eagle (Outstretched Pinion Wings,
//                   Left-Facing White Head, Fanned Tail, Legs & Talons)
// ============================================================================

/** Asymmetric proud LEFT-facing eagle head & hooked beak outer contour (left -> right). */
const EAGLE_HEAD_CONTOUR_L_TO_R: readonly Vec2[] = [
  [-0.044, 0.051],
  [-0.037, 0.072],
  [-0.050, 0.077],
  [-0.060, 0.083],
  [-0.068, 0.093],
  [-0.070, 0.103],
  [-0.064, 0.113],
  [-0.053, 0.119],
  [-0.037, 0.123],
  [-0.025, 0.135],
  [-0.004, 0.141],
  [0.026, 0.140],
  [0.052, 0.138],
  [0.043, 0.116],
  [0.043, 0.096],
];

/**
 * Builds the exact outstretched eagle wings + shoulders + royal-blue head silhouette
 * with crisp white separation notches between all 8 graduated pinion feathers per wing.
 */
function buildEagleWingsAndHeadBlueShape(): THREE.Shape {
  const rightWingTopToBottom: Vec2[] = [
    [0.056, 0.044],
    [0.076, 0.047],
    [0.122, 0.089],
    [0.152, 0.110],
    [0.193, 0.127],
    [0.414, 0.127],
    // Feather 1 (longest top primary)
    [0.414, 0.118],
    [0.400, 0.107],
    [0.372, 0.103],
    [0.328, 0.101],
    [0.328, 0.095],
    // Feather 2
    [0.394, 0.095],
    [0.394, 0.087],
    [0.376, 0.076],
    [0.348, 0.072],
    [0.312, 0.070],
    [0.312, 0.064],
    // Feather 3
    [0.368, 0.064],
    [0.368, 0.056],
    [0.350, 0.045],
    [0.322, 0.041],
    [0.290, 0.039],
    [0.290, 0.033],
    // Feather 4
    [0.338, 0.033],
    [0.338, 0.025],
    [0.318, 0.014],
    [0.286, 0.010],
    [0.252, 0.008],
    [0.252, 0.002],
    // Feather 5
    [0.300, 0.002],
    [0.294, -0.006],
    [0.274, -0.016],
    [0.246, -0.020],
    [0.214, -0.022],
    [0.214, -0.028],
    // Feather 6
    [0.260, -0.028],
    [0.252, -0.036],
    [0.232, -0.045],
    [0.204, -0.049],
    [0.178, -0.051],
    [0.178, -0.057],
    // Feather 7
    [0.208, -0.057],
    [0.190, -0.069],
    [0.168, -0.077],
    [0.136, -0.080],
    [0.136, -0.086],
    // Feather 8 (innermost wing covert)
    [0.156, -0.087],
    [0.140, -0.099],
    [0.116, -0.107],
    [0.088, -0.112],
  ];

  const leftWingBottomToTop: Vec2[] = [];
  for (let i = rightWingTopToBottom.length - 1; i >= 0; i--) {
    const [rx, ry] = rightWingTopToBottom[i];
    leftWingBottomToTop.push([-rx, ry]);
  }

  const fullLoop: Vec2[] = [
    ...EAGLE_HEAD_CONTOUR_L_TO_R,
    ...rightWingTopToBottom,
    [0.0, -0.118],
    ...leftWingBottomToTop,
  ];

  return shapeFromPolygon(smoothHeraldicLoop(fullLoop, 1, 0.65));
}

/**
 * Exact concave-shoulder solid envelope behind the eagle's wings & head (without
 * the deep feather slits) so the recessed white/platinum field shines crisply inside
 * every beveled wing feather notch and NEVER cuts across the concave shoulder dip!
 */
function buildEagleBackingEnvelopeShape(): THREE.Shape {
  const rightWingEnv: Vec2[] = [
    [0.056, 0.042],
    [0.076, 0.045],
    [0.122, 0.087],
    [0.152, 0.108],
    [0.193, 0.125],
    [0.404, 0.125],
    [0.388, 0.090],
    [0.360, 0.060],
    [0.330, 0.028],
    [0.290, -0.004],
    [0.250, -0.034],
    [0.198, -0.064],
    [0.142, -0.094],
    [0.084, -0.110],
  ];

  const leftWingEnv: Vec2[] = [];
  for (let i = rightWingEnv.length - 1; i >= 0; i--) {
    const [rx, ry] = rightWingEnv[i];
    leftWingEnv.push([-rx, ry]);
  }

  const fullLoop: Vec2[] = [
    ...EAGLE_HEAD_CONTOUR_L_TO_R,
    ...rightWingEnv,
    [0.0, -0.112],
    ...leftWingEnv,
  ];
  return shapeFromPolygon(smoothHeraldicLoop(fullLoop, 1, 0.62));
}

/**
 * Raised satin-white / polished-platinum eagle head & neck inlay sitting cleanly
 * inside the royal-blue head silhouette, matching the reference eagle profile 1:1.
 */
function buildEagleWhiteHeadShape(): THREE.Shape {
  const pts: Vec2[] = [
    [-0.032, 0.020],
    [-0.027, 0.044],
    [-0.017, 0.074],
    [-0.041, 0.080],
    [-0.052, 0.087],
    [-0.058, 0.095],
    [-0.059, 0.103],
    [-0.051, 0.110],
    [-0.035, 0.111],
    [-0.021, 0.124],
    [-0.002, 0.129],
    [0.021, 0.128],
    [0.035, 0.126],
    [0.029, 0.106],
    [0.031, 0.072],
    [0.039, 0.020],
  ];
  return shapeFromPolygon(smoothHeraldicLoop(pts, 1, 0.50));
}

/**
 * Crisp royal-blue eagle brow ridge + fierce eye notch connected seamlessly to the
 * back blue neck outline, matching the exact eagle expression in the reference PNG.
 */
function buildEagleBrowAndEyeShape(): THREE.Shape {
  const pts: Vec2[] = [
    [-0.026, 0.109],
    [-0.018, 0.114],
    [0.006, 0.114],
    [0.032, 0.110],
    [0.032, 0.106],
    [0.006, 0.108],
    [-0.013, 0.108],
    [-0.019, 0.103],
    [-0.026, 0.106],
  ];
  return shapeFromPolygon(pts);
}

/**
 * Crisp royal-blue eagle beak mouth cleft connected cleanly from the outer left beak
 * outline inward, defining the iconic hooked upper beak and lower mandible.
 */
function buildEagleBeakCleftShape(): THREE.Shape {
  const pts: Vec2[] = [
    [-0.061, 0.094],
    [-0.045, 0.096],
    [-0.019, 0.094],
    [-0.019, 0.089],
    [-0.042, 0.090],
    [-0.057, 0.086],
  ];
  return shapeFromPolygon(pts);
}

/**
 * Flared outer blue tail feather fan peeking diagonally behind lower shield flank.
 */
function buildOuterTailFanShape(side: 1 | -1): THREE.Shape {
  const x = (v: number) => v * side;
  const pts: Vec2[] = [
    [x(0.078), -0.141],
    [x(0.151), -0.159],
    [x(0.140), -0.183],
    [x(0.119), -0.180],
    [x(0.133), -0.196],
    [x(0.112), -0.218],
    [x(0.099), -0.198],
    [x(0.078), -0.146],
  ];
  if (side < 0) pts.reverse();
  return shapeFromPolygon(pts);
}

/**
 * Central blue tail feather fan peeking cleanly beneath the lower shield tip.
 */
function buildCenterTailFanShape(): THREE.Shape {
  const rightHalf: Vec2[] = [
    [0.0, -0.214],
    [0.026, -0.206],
    [0.046, -0.259],
    [0.039, -0.265],
    [0.021, -0.267],
    [0.017, -0.255],
    [0.014, -0.268],
    [0.0, -0.268],
  ];
  return shapeFromPolygon(mirrorRightHalfToClosed(rightHalf));
}

/**
 * Symmetrical feathered blue eagle leg & 3-claw clutching talons.
 */
function buildEagleLegAndTalonsShape(side: 1 | -1): THREE.Shape {
  const x = (v: number) => v * side;
  const pts: Vec2[] = [
    [x(0.071), -0.153],
    [x(0.108), -0.242],
    [x(0.094), -0.246],
    [x(0.105), -0.271],
    [x(0.131), -0.277],
    [x(0.142), -0.272],
    [x(0.158), -0.277],
    [x(0.161), -0.294],
    [x(0.151), -0.312],
    [x(0.145), -0.311],
    [x(0.144), -0.299],
    [x(0.136), -0.290],
    [x(0.134), -0.279],
    [x(0.131), -0.298],
    [x(0.121), -0.312],
    [x(0.115), -0.311],
    [x(0.117), -0.298],
    [x(0.110), -0.292],
    [x(0.082), -0.293],
    [x(0.075), -0.299],
    [x(0.077), -0.308],
    [x(0.072), -0.308],
    [x(0.061), -0.295],
    [x(0.061), -0.283],
    [x(0.068), -0.277],
    [x(0.086), -0.274],
    [x(0.076), -0.253],
    [x(0.064), -0.260],
    [x(0.056), -0.258],
    [x(0.031), -0.201],
    [x(0.054), -0.178],
  ];
  if (side < 0) pts.reverse();
  return shapeFromPolygon(smoothHeraldicLoop(pts, 1, 0.58));
}

// ============================================================================
// Layer 3 Geometry: Raised Stars-and-Stripes US Shield (Border, Blue Chief,
//                   13 Raised Stars, 7 Clipped Crimson Vertical Stripes)
// ============================================================================

function shieldTopY(x: number, halfW: number, edgeY: number, peakY: number): number {
  const u = Math.min(1, Math.abs(x) / Math.max(halfW, 1e-6));
  return peakY - (peakY - edgeY) * (u * u * 0.85 + Math.pow(u, 4) * 0.15);
}

function shieldBottomY(x: number, halfW: number, splitY: number, bottomY: number): number {
  const u = Math.min(1, Math.abs(x) / Math.max(halfW, 1e-6));
  const t = Math.pow(u, 1.72);
  return bottomY + (splitY - bottomY) * t;
}

/**
 * Full outer raised heraldic shield shape (bold crisp white/silver outer border & field).
 */
function buildShieldBodyShape(inset = 0): THREE.Shape {
  const halfW = 0.097 - inset;
  const topEdgeY = 0.006 - inset * 0.6;
  const topPeakY = 0.031 - inset * 0.9;
  const splitY = -0.052;
  const bottomY = -0.219 + inset * 1.15;

  const shape = new THREE.Shape();
  const topSteps = 18;
  const botSteps = 22;

  for (let i = 0; i <= topSteps; i++) {
    const t = i / topSteps;
    const x = -halfW + 2 * halfW * t;
    const y = shieldTopY(x, halfW, topEdgeY, topPeakY);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }

  shape.lineTo(halfW, splitY);

  for (let i = 1; i <= botSteps; i++) {
    const t = i / botSteps;
    const x = halfW * (1 - t);
    const y = shieldBottomY(x, halfW, splitY, bottomY);
    shape.lineTo(x, y);
  }

  for (let i = 1; i <= botSteps; i++) {
    const t = i / botSteps;
    const x = -halfW * t;
    const y = shieldBottomY(x, halfW, splitY, bottomY);
    shape.lineTo(x, y);
  }

  shape.closePath();
  return shape;
}

/**
 * Royal-blue shield chief (top ~31% of shield interior, framed crisply by white border).
 */
function buildShieldChiefShape(): THREE.Shape {
  const halfW = 0.0835;
  const topEdgeY = -0.002;
  const topPeakY = 0.020;
  const bottomY = -0.0505;

  const shape = new THREE.Shape();
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = -halfW + 2 * halfW * t;
    const y = shieldTopY(x, halfW, topEdgeY, topPeakY);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.lineTo(halfW, bottomY);
  shape.lineTo(-halfW, bottomY);
  shape.closePath();
  return shape;
}

/**
 * 13 raised 5-point stars arranged in two neat rows inside the shield chief
 * (7 arched upper row + 6 straight lower row, matching the reference PNG 1:1).
 */
function buildShieldChiefStarShapes(): THREE.Shape[] {
  const stars: THREE.Shape[] = [];
  const starR = 0.0080;

  const topXs = [-0.0648, -0.0432, -0.0216, 0.0, 0.0216, 0.0432, 0.0648];
  for (const sx of topXs) {
    const u = Math.abs(sx) / 0.0835;
    const sy = 0.0025 - 0.0212 * u * u;
    stars.push(createFivePointStarShape(sx, sy, starR, 0.40));
  }

  const botXs = [-0.0615, -0.0369, -0.0123, 0.0123, 0.0369, 0.0615];
  for (const sx of botXs) {
    stars.push(createFivePointStarShape(sx, -0.0338, starR, 0.40));
  }

  return stars;
}

/**
 * 7 alternating raised crimson vertical stripes in the lower shield, cleanly
 * clipped against the curved inner heraldic shield contour.
 */
function buildShieldCrimsonStripeShapes(): THREE.Shape[] {
  const stripes: THREE.Shape[] = [];
  const innerHalfW = 0.0835;
  const splitY = -0.056;
  const innerBottomY = -0.207;
  const stripeTopY = -0.061;

  const centers = [-0.0752, -0.0501, -0.0251, 0.0, 0.0251, 0.0501, 0.0752];
  const halfStripeW = 0.0066;

  for (const cx of centers) {
    const xL = Math.max(-innerHalfW, cx - halfStripeW);
    const xR = Math.min(innerHalfW, cx + halfStripeW);
    if (xR - xL < 0.002) continue;

    const yBotL = shieldBottomY(xL, innerHalfW, splitY, innerBottomY);
    const yBotR = shieldBottomY(xR, innerHalfW, splitY, innerBottomY);
    if (Math.min(yBotL, yBotR) >= stripeTopY - 0.004) continue;

    const shape = new THREE.Shape();
    shape.moveTo(xL, stripeTopY);
    shape.lineTo(xR, stripeTopY);

    const subSteps = 6;
    for (let i = 0; i <= subSteps; i++) {
      const x = xR + (xL - xR) * (i / subSteps);
      const y = Math.min(
        stripeTopY - 0.003,
        shieldBottomY(x, innerHalfW, splitY, innerBottomY),
      );
      shape.lineTo(x, y);
    }
    shape.closePath();
    stripes.push(shape);
  }

  return stripes;
}

// ============================================================================
// Material Palette Factory (Saturated Enamel — Zero Glare Washout Front/3-4!)
// ============================================================================

type EmblemMaterials = {
  backingRimMat: THREE.MeshStandardMaterial;
  recessedFieldMat: THREE.MeshStandardMaterial;
  crimsonEnamelMat: THREE.MeshStandardMaterial;
  royalNavyMat: THREE.MeshStandardMaterial;
  whiteEnamelMat: THREE.MeshStandardMaterial;
  starAccentMat: THREE.MeshStandardMaterial;
  list: THREE.Material[];
};

function createEmblemMaterials(variant: BsaEmblemVariant): EmblemMaterials {
  if (variant === "crystal") {
    // Museum Collector's Mirror-Platinum & Deep Jewel-Toned Enamel
    const backingRimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xe6effb),
      emissive: new THREE.Color(0x0c162a),
      emissiveIntensity: 0.08,
      metalness: 0.96,
      roughness: 0.11,
      envMapIntensity: 1.75,
    });

    const recessedFieldMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xd2dceb),
      emissive: new THREE.Color(0x0d1626),
      emissiveIntensity: 0.07,
      metalness: 0.48,
      roughness: 0.42,
      envMapIntensity: 0.55,
    });

    const crimsonEnamelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xb81229),
      emissive: new THREE.Color(0x200207),
      emissiveIntensity: 0.18,
      metalness: 0.14,
      roughness: 0.42,
      envMapIntensity: 0.36,
    });

    const royalNavyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x083872),
      emissive: new THREE.Color(0x031330),
      emissiveIntensity: 0.20,
      metalness: 0.18,
      roughness: 0.42,
      envMapIntensity: 0.38,
    });

    const whiteEnamelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xf2f7ff),
      emissive: new THREE.Color(0x162236),
      emissiveIntensity: 0.09,
      metalness: 0.12,
      roughness: 0.38,
      envMapIntensity: 0.52,
    });

    const starAccentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xf8fbff),
      emissive: new THREE.Color(0x3a4d6b),
      emissiveIntensity: 0.22,
      metalness: 0.84,
      roughness: 0.14,
      envMapIntensity: 1.65,
    });

    return {
      backingRimMat,
      recessedFieldMat,
      crimsonEnamelMat,
      royalNavyMat,
      whiteEnamelMat,
      starAccentMat,
      list: [
        backingRimMat,
        recessedFieldMat,
        crimsonEnamelMat,
        royalNavyMat,
        whiteEnamelMat,
        starAccentMat,
      ],
    };
  }

  // "terrarium": Minted 24k Brushed Gold & Authentic Cloisonné BSA Enamel
  const backingRimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd8ab48),
    emissive: new THREE.Color(0x1e1302),
    emissiveIntensity: 0.08,
    metalness: 0.92,
    roughness: 0.22,
    envMapIntensity: 1.45,
  });

  const recessedFieldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xf1ede4),
    emissive: new THREE.Color(0x120f0a),
    emissiveIntensity: 0.04,
    metalness: 0.03,
    roughness: 0.50,
    envMapIntensity: 0.35,
  });

  const crimsonEnamelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc4192f),
    emissive: new THREE.Color(0x1e0205),
    emissiveIntensity: 0.15,
    metalness: 0.04,
    roughness: 0.46,
    envMapIntensity: 0.30,
  });

  const royalNavyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x09407f),
    emissive: new THREE.Color(0x020f24),
    emissiveIntensity: 0.17,
    metalness: 0.06,
    roughness: 0.46,
    envMapIntensity: 0.32,
  });

  const whiteEnamelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xfaf8f2),
    emissive: new THREE.Color(0x161410),
    emissiveIntensity: 0.05,
    metalness: 0.02,
    roughness: 0.45,
    envMapIntensity: 0.38,
  });

  const starAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xfcfaf4),
    emissive: new THREE.Color(0x2e2a20),
    emissiveIntensity: 0.18,
    metalness: 0.36,
    roughness: 0.22,
    envMapIntensity: 1.15,
  });

  return {
    backingRimMat,
    recessedFieldMat,
    crimsonEnamelMat,
    royalNavyMat,
    whiteEnamelMat,
    starAccentMat,
    list: [
      backingRimMat,
      recessedFieldMat,
      crimsonEnamelMat,
      royalNavyMat,
      whiteEnamelMat,
      starAccentMat,
    ],
  };
}

// ============================================================================
// Public Builder: High-Resolution 3D Minted BSA Emblem
// ============================================================================

/**
 * Builds a high-resolution, 1:1 faithful multi-layered 3D beveled BSA Logo emblem
 * centered at (0, 0, 0), normalized to height ~1.0 units (width ~0.91, depth ~0.11),
 * facing +Z cleanly so it can be scaled & mounted inside both the Botanical Terrarium
 * and the Optical Crystal Cube.
 */
export function createBsaEmblem3D(variant: BsaEmblemVariant): BsaEmblemHandle {
  const group = new THREE.Group();
  group.name = `BsaEmblem3D_${variant}`;

  const mats = createEmblemMaterials(variant);
  const geometries: THREE.BufferGeometry[] = [];

  const rimParts: THREE.BufferGeometry[] = [];
  const recessedFieldParts: THREE.BufferGeometry[] = [];
  const crimsonParts: THREE.BufferGeometry[] = [];
  const royalNavyParts: THREE.BufferGeometry[] = [];
  const whiteEnamelParts: THREE.BufferGeometry[] = [];
  const starAccentParts: THREE.BufferGeometry[] = [];

  // --------------------------------------------------------------------------
  // LAYER 1 (Back z = -0.046..+0.018): Fleur-de-lis Backing Rim, Recessed Field,
  //         Raised Crimson Enamel Borders, Compass Needle, 2 Side Stars
  // --------------------------------------------------------------------------

  // 1a. Metallic Gold / Mirror-Platinum backing rim behind fleur-de-lis, eagle & shield
  rimParts.push(
    extrudeShapesAtZ(buildFleurBackingSilhouetteShape(0), {
      depth: 0.024,
      zStart: -0.042,
      bevelThickness: 0.005,
      bevelSize: 0.0072,
      bevelSegments: 3,
      curveSegments: 28,
    }),
  );
  rimParts.push(
    extrudeShapesAtZ(
      [
        buildEagleBackingEnvelopeShape(),
        buildOuterTailFanShape(1),
        buildOuterTailFanShape(-1),
        buildCenterTailFanShape(),
        buildEagleLegAndTalonsShape(1),
        buildEagleLegAndTalonsShape(-1),
      ],
      {
        depth: 0.014,
        zStart: -0.006,
        bevelThickness: 0.0032,
        bevelSize: 0.0038,
        bevelSegments: 3,
        curveSegments: 28,
      },
    ),
  );
  rimParts.push(
    extrudeShapesAtZ(buildShieldBodyShape(0), {
      depth: 0.010,
      zStart: 0.024,
      bevelThickness: 0.0032,
      bevelSize: 0.0044,
      bevelSegments: 3,
      curveSegments: 28,
    }),
  );

  // 1b. Recessed satin porcelain-white / brushed-platinum inner fleur-de-lis field
  //     plus concave-shoulder wing underlay so crisp white feather slits gleam cleanly!
  recessedFieldParts.push(
    extrudeShapesAtZ(buildFleurBackingSilhouetteShape(0.012), {
      depth: 0.018,
      zStart: -0.020,
      bevelThickness: 0.003,
      bevelSize: 0.0022,
      bevelSegments: 2,
      curveSegments: 28,
    }),
  );
  recessedFieldParts.push(
    extrudeShapesAtZ(buildEagleBackingEnvelopeShape(), {
      depth: 0.012,
      zStart: 0.001,
      bevelThickness: 0.0020,
      bevelSize: 0.0012,
      bevelSegments: 2,
      curveSegments: 28,
    }),
  );

  // 1c. Raised crimson enamel fleur-de-lis upper frame, side lobes, bottom scroll
  crimsonParts.push(
    extrudeShapesAtZ(
      [
        buildUpperFleurBorderShape(),
        buildSideLobeBorderShape(1),
        buildSideLobeBorderShape(-1),
        buildBottomTrefoilBorderShape(),
      ],
      {
        depth: 0.014,
        zStart: -0.001,
        bevelThickness: 0.0042,
        bevelSize: 0.0024,
        bevelSegments: 3,
        curveSegments: 28,
      },
    ),
  );

  // 1d. Raised crimson compass needle spear & 2 symmetrical 5-point side stars
  crimsonParts.push(
    extrudeShapesAtZ(
      [
        buildCompassNeedleShape(),
        createFivePointStarShape(-0.358, -0.008, 0.0335, 0.39),
        createFivePointStarShape(0.358, -0.008, 0.0335, 0.39),
      ],
      {
        depth: 0.016,
        zStart: 0.000,
        bevelThickness: 0.0034,
        bevelSize: 0.0016,
        bevelSegments: 3,
        curveSegments: 28,
      },
    ),
  );

  // --------------------------------------------------------------------------
  // LAYER 2 (Mid z = +0.008..+0.042): Royal BSA Navy Eagle Wings, Tail,
  //         Clutching Talons, & Left-Facing Raised White/Platinum Head
  // --------------------------------------------------------------------------

  // 2a. Outstretched 8-pinion wings + shoulders + royal-blue head silhouette
  royalNavyParts.push(
    extrudeShapesAtZ(buildEagleWingsAndHeadBlueShape(), {
      depth: 0.019,
      zStart: 0.011,
      bevelThickness: 0.0038,
      bevelSize: 0.0013,
      bevelSegments: 3,
      curveSegments: 28,
    }),
  );

  // 2b. Fanned blue tail feathers (center + left/right flared outer fans)
  royalNavyParts.push(
    extrudeShapesAtZ(
      [
        buildCenterTailFanShape(),
        buildOuterTailFanShape(1),
        buildOuterTailFanShape(-1),
      ],
      {
        depth: 0.016,
        zStart: 0.008,
        bevelThickness: 0.0032,
        bevelSize: 0.0014,
        bevelSegments: 3,
        curveSegments: 28,
      },
    ),
  );

  // 2c. Two symmetrical feathered blue legs & 3-claw clutching talons
  royalNavyParts.push(
    extrudeShapesAtZ(
      [buildEagleLegAndTalonsShape(1), buildEagleLegAndTalonsShape(-1)],
      {
        depth: 0.018,
        zStart: 0.011,
        bevelThickness: 0.0034,
        bevelSize: 0.0014,
        bevelSegments: 3,
        curveSegments: 28,
      },
    ),
  );

  // 2d. Proud left-facing white/platinum eagle head & neck inlay
  whiteEnamelParts.push(
    extrudeShapesAtZ(buildEagleWhiteHeadShape(), {
      depth: 0.009,
      zStart: 0.030,
      bevelThickness: 0.0024,
      bevelSize: 0.0011,
      bevelSegments: 3,
      curveSegments: 28,
    }),
  );

  // 2e. Crisp royal-blue eagle brow/eye ridge & hooked beak mouth-cleft
  royalNavyParts.push(
    extrudeShapesAtZ(
      [buildEagleBrowAndEyeShape(), buildEagleBeakCleftShape()],
      {
        depth: 0.0042,
        zStart: 0.039,
        bevelThickness: 0.0012,
        bevelSize: 0.0007,
        bevelSegments: 2,
        curveSegments: 20,
      },
    ),
  );

  // --------------------------------------------------------------------------
  // LAYER 3 (Front z = +0.032..+0.059): Raised Stars-and-Stripes US Shield
  // --------------------------------------------------------------------------

  // 3a. Raised crisp white/silver shield outer border & lower stripe field
  whiteEnamelParts.push(
    extrudeShapesAtZ(buildShieldBodyShape(0), {
      depth: 0.014,
      zStart: 0.032,
      bevelThickness: 0.0038,
      bevelSize: 0.0022,
      bevelSegments: 3,
      curveSegments: 28,
    }),
  );

  // 3b. Royal-blue shield chief (top 31% of shield)
  royalNavyParts.push(
    extrudeShapesAtZ(buildShieldChiefShape(), {
      depth: 0.0055,
      zStart: 0.047,
      bevelThickness: 0.0018,
      bevelSize: 0.0011,
      bevelSegments: 3,
      curveSegments: 28,
    }),
  );

  // 3c. 13 tiny crisp raised silver/white 5-point stars inside the blue chief
  starAccentParts.push(
    extrudeShapesAtZ(buildShieldChiefStarShapes(), {
      depth: 0.0038,
      zStart: 0.0535,
      bevelThickness: 0.0012,
      bevelSize: 0.00055,
      bevelSegments: 2,
      curveSegments: 12,
    }),
  );

  // 3d. 7 alternating raised crimson vertical stripes cleanly clipped to shield curve
  crimsonParts.push(
    extrudeShapesAtZ(buildShieldCrimsonStripeShapes(), {
      depth: 0.0055,
      zStart: 0.047,
      bevelThickness: 0.0018,
      bevelSize: 0.0009,
      bevelSegments: 3,
      curveSegments: 24,
    }),
  );

  // --------------------------------------------------------------------------
  // Assemble Merged Multi-Material Meshes
  // --------------------------------------------------------------------------
  const addMergedLayer = (
    name: string,
    parts: THREE.BufferGeometry[],
    mat: THREE.Material,
  ): void => {
    if (parts.length === 0) return;
    const merged = mergeNormalized(parts);
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  addMergedLayer("BsaBackingRim", rimParts, mats.backingRimMat);
  addMergedLayer("BsaRecessedField", recessedFieldParts, mats.recessedFieldMat);
  addMergedLayer("BsaCrimsonEnamel", crimsonParts, mats.crimsonEnamelMat);
  addMergedLayer("BsaRoyalNavyEagle", royalNavyParts, mats.royalNavyMat);
  addMergedLayer("BsaWhiteEnamel", whiteEnamelParts, mats.whiteEnamelMat);
  addMergedLayer("BsaShieldStars", starAccentParts, mats.starAccentMat);

  return {
    group,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of mats.list) m.dispose();
    },
  };
}
