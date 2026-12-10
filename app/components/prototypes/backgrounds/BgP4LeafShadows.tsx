"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import {
  featuredWorks,
  identity,
  protoAwards,
  protoExperiences,
} from "../../studio/studioData";

/* ============================================================================
   TYPOGRAPHY TOKENS
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

const ROMAN_NUMERALS = ["I", "II", "III", "IV", "V", "VI"] as const;

/* ============================================================================
   WEBGL2 SUNLIT KYOTO LIMEWASH PLASTER & SWAYING OLIVE LEAF-SHADOW SHADERS
   Single fullscreen triangle draw call · exact Euclidean lanceolate leaf SDF
   ============================================================================ */

const FULLSCREEN_VS = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const SUNLIT_WALL_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uScrollVh;

float hash11(float n) {
  return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
  return vnoise(p) * 0.65 + vnoise(p * 2.04 + vec2(19.7, 37.3)) * 0.35;
}

/**
 * Exact Euclidean signed distance to a slender curved lanceolate olive / bamboo
 * leaf extending along +x from x = 0 (petiole) to x = 2 * halfLen (tip).
 */
float sdOliveLeaf(vec2 p, float halfLen, float halfWidth, float bow) {
  p.x -= halfLen;
  p.y -= bow * (p.x * p.x) / max(halfLen, 0.001);
  p = abs(p);
  float d = (halfLen * halfLen - halfWidth * halfWidth) / (2.0 * halfWidth);
  float r = d + halfWidth;
  if (d * (p.x - halfLen) > halfLen * p.y) {
    return length(p - vec2(halfLen, 0.0));
  }
  return length(vec2(p.x, p.y + d)) - r;
}

/**
 * Sculptural swaying olive / bamboo sprig SDF with natural asymmetric leaf
 * clustering, graceful slender tapering stem, and cantilever breeze flex.
 * Bounding guards carry generous margin strictly exceeding leaf + penumbra
 * reach so shadows never clip.
 */
float sdOliveBranch(
  vec2 p,
  vec2 origin,
  float baseAngle,
  float branchLen,
  float curveAmt,
  float leafScale,
  float spacing,
  float seed,
  float breezePhase,
  float breezeAmp
) {
  vec2 q = p - origin;

  // Generous bounding-sphere reject (strictly outside max leaf + penumbra reach)
  float maxReach = leafScale * 3.1 + 0.22;
  float maxR = branchLen + abs(curveAmt) * branchLen + maxReach;
  if (dot(q, q) > maxR * maxR) return 10.0;

  // Gentle cantilever root sway
  float rootSway =
    sin(uTime * 0.42 + breezePhase) * breezeAmp * 0.56 +
    sin(uTime * 0.76 + breezePhase * 1.53 + seed) * breezeAmp * 0.22;
  float ang = baseAngle + rootSway;
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 b = vec2(ca * q.x + sa * q.y, -sa * q.x + ca * q.y);

  // Generous oriented bounding-box reject (zero clipping at any penumbra width)
  if (
    b.x < -maxReach ||
    b.x > branchLen + maxReach ||
    abs(b.y) > abs(curveAmt) * branchLen + maxReach + 0.08
  ) {
    return 10.0;
  }

  // Spine arch + travelling tip flex in the morning breeze
  float clampedX = clamp(b.x, 0.0, branchLen);
  float cn = clampedX / max(branchLen, 0.001);
  float tipGust =
    sin(uTime * 0.56 + breezePhase - cn * 1.35) * breezeAmp * 0.20 +
    cos(uTime * 0.98 + breezePhase * 1.21 + seed) * breezeAmp * 0.06;

  float spineWave = 0.015 * sin(cn * 4.6 + seed);
  float spineY = (curveAmt * cn * cn + spineWave + tipGust * cn * cn) * branchLen;
  float spineSlope =
    2.0 * curveAmt * cn +
    0.069 * cos(cn * 4.6 + seed) +
    2.0 * tipGust * cn;
  float invSlope = inversesqrt(1.0 + spineSlope * spineSlope);

  float stemRadius = mix(0.0038, 0.0012, cn);
  float dMin =
    length(vec2(b.x - clampedX, (b.y - spineY) * invSlope)) - stemRadius;

  // Sculptural olive / bamboo leaf placement (organic stagger & airy gaps)
  // Asymmetric backward window (-3..+1) covers full forward-pointing leaf + penumbra reach
  float firstLeafX = spacing * 0.62;
  float maxNodeF = floor((branchLen - spacing * 0.28) / spacing);
  float curNode = floor((b.x - firstLeafX) / spacing);
  float maxForwardReach = leafScale * 2.8 + 0.16;

  for (int i = -3; i <= 1; i++) {
    float k = curNode + float(i);
    if (k < 0.0 || k > maxNodeF) continue;

    float baseNodeX = firstLeafX + k * spacing;
    float dxApprox = b.x - baseNodeX;
    if (dxApprox < -0.14 || dxApprox > maxForwardReach) continue;

    float h1 = hash11(k * 13.37 + seed * 7.13);
    float h2 = hash11(k * 29.71 + seed * 3.91);
    float h3 = hash11(k * 47.19 + seed * 11.4);
    float h4 = hash11(k * 71.53 + seed * 5.27);

    float uPos = baseNodeX / max(branchLen, 0.001);
    float sizeEnv = mix(
      0.58,
      1.10,
      sin(clamp(uPos * 0.84 + 0.14, 0.08, 0.96) * 3.1415926)
    );

    // Compute local spine geometry once per node
    float knBase = clamp(baseNodeX / max(branchLen, 0.001), 0.0, 1.0);
    float nodeGust =
      sin(uTime * 0.56 + breezePhase - knBase * 1.35) * breezeAmp * 0.20 +
      cos(uTime * 0.98 + breezePhase * 1.21 + seed) * breezeAmp * 0.06;
    float localSlope =
      2.0 * curveAmt * knBase +
      0.069 * cos(knBase * 4.6 + seed) +
      2.0 * nodeGust * knBase;
    float tangentAngle = atan(localSlope);

    for (int s = 0; s < 2; s++) {
      float side = (s == 0) ? 1.0 : -1.0;
      float hs = (s == 0) ? h1 : h2;
      float hs2 = (s == 0) ? h3 : h4;

      // Occasional natural omission so silhouettes read as organic olive/bamboo,
      // never a mechanical fern comb
      if (hs2 < 0.20 && k > 0.5) continue;

      float nodeX =
        baseNodeX + (hs - 0.5) * spacing * 0.34 + side * spacing * 0.13;
      if (nodeX > branchLen * 0.96) continue;

      float kn = clamp(nodeX / max(branchLen, 0.001), 0.0, 1.0);
      float nodeY =
        (curveAmt * kn * kn + 0.015 * sin(kn * 4.6 + seed) + nodeGust * kn * kn) *
        branchLen;

      float leafFlutter =
        sin(uTime * (1.08 + hs * 0.50) + k * 1.9 + side * 1.2 + breezePhase) *
        breezeAmp *
        0.46;
      // Graceful varied forward sweep (olive / bamboo phyllotaxis ~26 to 56 deg)
      float spreadAngle = side * (0.44 + hs * 0.50) + tangentAngle + leafFlutter;

      vec2 lp = b - vec2(nodeX, nodeY);
      float cl = cos(spreadAngle);
      float sl = sin(spreadAngle);
      vec2 leafCoord = vec2(cl * lp.x + sl * lp.y, -sl * lp.x + cl * lp.y);
      leafCoord.x -= 0.005;

      float halfLen = leafScale * sizeEnv * (0.76 + hs2 * 0.44);
      // Slender olive-lanceolate ratio (~4.4:1 to 5.4:1)
      float halfWidth = halfLen * (0.18 + (1.0 - hs) * 0.055);

      float dLeaf = sdOliveLeaf(
        leafCoord,
        halfLen,
        halfWidth,
        side * (0.065 + hs * 0.055)
      );
      dMin = min(dMin, dLeaf);
    }
  }

  // Delicate terminal olive shoot pair at branch tip
  {
    float tipGustEnd =
      sin(uTime * 0.56 + breezePhase - 1.35) * breezeAmp * 0.20 +
      cos(uTime * 0.98 + breezePhase * 1.21 + seed) * breezeAmp * 0.06;
    float tipY =
      (curveAmt + 0.015 * sin(4.6 + seed) + tipGustEnd) * branchLen;
    float tipSlope =
      2.0 * curveAmt + 0.069 * cos(4.6 + seed) + 2.0 * tipGustEnd;
    float tipAng =
      atan(tipSlope) +
      sin(uTime * 1.18 + breezePhase + seed) * breezeAmp * 0.52;
    vec2 lp = b - vec2(branchLen, tipY);
    float cl = cos(tipAng);
    float sl = sin(tipAng);
    vec2 leafCoord = vec2(cl * lp.x + sl * lp.y, -sl * lp.x + cl * lp.y);
    float halfLen = leafScale * 0.72;
    float halfWidth = halfLen * 0.19;
    dMin = min(dMin, sdOliveLeaf(leafCoord, halfLen, halfWidth, 0.05));
  }

  return dMin;
}

void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float edgeScale = clamp(aspect / 1.38, 0.68, 1.06);

  // Aspect-preserving wall coordinates: x in [0, aspect], y in [0, 1]
  vec2 pWall = vec2(uv.x * aspect, uv.y);

  // =========================================================================
  // 1. WARM TACTILE MUSEUM LIMEWASH PLASTER (#F6F2E9 -> #EFEAE0)
  // =========================================================================
  vec3 cPlasterLight = vec3(0.965, 0.949, 0.914); // #F6F2E9
  vec3 cPlasterDeep  = vec3(0.937, 0.918, 0.878); // #EFEAE0

  float wallGrad = clamp(uv.x * 0.40 + uv.y * 0.56 + uScrollVh * 0.05, 0.0, 1.0);
  vec3 plaster = mix(cPlasterLight, cPlasterDeep, smoothstep(0.04, 0.96, wallGrad));

  // Soft Japanese shikkui / limewash trowel clouding (glides subtly with scroll)
  float scrollTexY = uScrollVh * 0.40;
  vec2 trowelUv = vec2(
    pWall.x * 2.1 + pWall.y * 0.42,
    (pWall.y + scrollTexY) * 3.0 - pWall.x * 0.34
  );
  float limeCloud = fbm2(trowelUv);
  float limeStroke = vnoise(vec2(pWall.x * 8.2, (pWall.y + scrollTexY) * 3.6));
  plaster += (limeCloud - 0.5) * vec3(0.017, 0.016, 0.014);
  plaster += (limeStroke - 0.5) * vec3(0.0075, 0.0072, 0.0065);

  // Whisper-fine handmade mineral grain (aggregate calcium tooth)
  vec2 scrollPx = gl_FragCoord.xy + vec2(0.0, scrollTexY * uResolution.y);
  float finePore = vnoise(scrollPx * 0.25) - 0.5;
  float mineralTooth = hash21(floor(scrollPx * 0.75)) - 0.5;
  plaster += finePore * 0.0085 + mineralTooth * 0.008;

  // =========================================================================
  // 2. DIAGONAL GOLDEN-MORNING WINDOW SUNBEAMS (TOP-LEFT -> LOWER-RIGHT)
  // =========================================================================
  // Broad luminous morning shafts at ~33 deg from a tall courtyard window
  float diagCoord = uv.x * 0.60 - (uv.y + uScrollVh * 0.22) * 0.80;
  float paneA = exp(-pow((diagCoord + 0.10) / 0.38, 2.0));
  float paneB = exp(-pow((diagCoord + 0.92) / 0.42, 2.0)) * 0.88;
  float upperLeftPool = exp(
    -dot(
      (uv - vec2(0.12, 0.08)) * vec2(0.82, 1.02),
      (uv - vec2(0.12, 0.08)) * vec2(0.82, 1.02)
    ) * 1.40
  );
  // Whisper-soft window transom shadow band between panes (huge penumbra, never harsh)
  float softTransom = exp(-pow((diagCoord + 0.52) / 0.14, 2.0)) * 0.28;
  float sunDrift = 0.965 + 0.035 * sin(uTime * 0.30 + uv.x * 2.1);
  float sunBeam = clamp(
    (paneA * 0.72 + paneB * 0.58 + upperLeftPool * 0.50 - softTransom * 0.35) * sunDrift,
    0.0,
    1.0
  );

  // =========================================================================
  // 3. NEAR-WINDOW SWAYING OLIVE BRANCHES (SIDE-CULLED FOR LOCKED ~120 FPS)
  // =========================================================================
  vec2 pNear = vec2(pWall.x, pWall.y + uScrollVh * 0.60);
  float dNear = 10.0;
  float leftZone = 0.94 * edgeScale;
  float rightZone = aspect - 0.94 * edgeScale;

  // Left-margin near olive branches
  if (pNear.x < leftZone) {
    // B1: Upper-left sculptural hero olive bough sweeping down-right
    if (pNear.y < 1.02) {
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(-0.08, 0.04),
          0.38,
          0.66 * edgeScale,
          0.16,
          0.072 * edgeScale,
          0.102 * edgeScale,
          1.4,
          0.2,
          0.052
        )
      );
      // B1b: Asymmetric delicate descending shoot off B1
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(0.08 * edgeScale, 0.13),
          0.88,
          0.44 * edgeScale,
          0.11,
          0.060 * edgeScale,
          0.094 * edgeScale,
          2.9,
          0.55,
          0.058
        )
      );
    }

    // B3: Mid-left swaying olive branch (bridges Projects -> Experience)
    if (pNear.y > 0.18 && pNear.y < 1.62) {
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(-0.07, 0.70),
          0.32,
          0.58 * edgeScale,
          0.19,
          0.068 * edgeScale,
          0.100 * edgeScale,
          5.7,
          2.1,
          0.054
        )
      );
      // B3b: Light upward-arching side shoot
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(0.05 * edgeScale, 0.75),
          -0.20,
          0.38 * edgeScale,
          0.24,
          0.055 * edgeScale,
          0.088 * edgeScale,
          6.8,
          2.45,
          0.062
        )
      );
    }

    // B5: Lower-left graceful olive bough (frames Experience -> Recognition)
    if (pNear.y > 0.82 && pNear.y < 2.38) {
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(-0.07, 1.38),
          0.40,
          0.60 * edgeScale,
          0.16,
          0.068 * edgeScale,
          0.100 * edgeScale,
          10.9,
          4.2,
          0.050
        )
      );
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(0.06 * edgeScale, 1.46),
          0.90,
          0.38 * edgeScale,
          0.10,
          0.056 * edgeScale,
          0.090 * edgeScale,
          11.7,
          4.55,
          0.056
        )
      );
    }
  }

  // Right-margin near olive / bamboo branches
  if (pNear.x > rightZone) {
    // B2: Upper-right delicate arching olive sprig
    if (pNear.y < 1.08) {
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(aspect + 0.07, 0.16),
          3.1415926 - 0.44,
          0.58 * edgeScale,
          -0.18,
          0.068 * edgeScale,
          0.100 * edgeScale,
          3.8,
          1.4,
          0.048
        )
      );
    }

    // B4: Mid-right sweeping hero olive bough (frames Experience band)
    if (pNear.y > 0.36 && pNear.y < 1.88) {
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(aspect + 0.07, 0.90),
          3.1415926 - 0.36,
          0.64 * edgeScale,
          -0.17,
          0.070 * edgeScale,
          0.102 * edgeScale,
          7.9,
          3.1,
          0.052
        )
      );
      // B4b: Delicate descending twig off B4
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(aspect - 0.07 * edgeScale, 0.98),
          3.1415926 - 0.84,
          0.42 * edgeScale,
          -0.11,
          0.058 * edgeScale,
          0.092 * edgeScale,
          9.4,
          3.45,
          0.058
        )
      );
    }

    // B6: Lower-right olive/bamboo sprig (frames Recognition band)
    if (pNear.y > 1.06) {
      dNear = min(
        dNear,
        sdOliveBranch(
          pNear,
          vec2(aspect + 0.07, 1.62),
          3.1415926 - 0.34,
          0.58 * edgeScale,
          -0.18,
          0.068 * edgeScale,
          0.100 * edgeScale,
          12.6,
          5.0,
          0.052
        )
      );
    }
  }

  // Optical solar penumbra: subtly softer deeper along the light path
  float penumbraNear = mix(0.017, 0.025, clamp(uv.x * 0.55 + uv.y * 0.45, 0.0, 1.0));
  float shadowNear = smoothstep(penumbraNear, -penumbraNear * 0.68, dNear);
  float haloNear = smoothstep(penumbraNear * 2.35, -penumbraNear * 0.35, dNear) * 0.22;
  shadowNear = clamp(shadowNear * 0.86 + haloNear, 0.0, 1.0);

  // =========================================================================
  // 4. FAR-GARDEN DEEP OUT-OF-FOCUS BOKEH CANOPY (SLOWER PARALLAX)
  // =========================================================================
  vec2 pFar = vec2(pWall.x, pWall.y + uScrollVh * 0.34);
  float dFar = 10.0;
  float farLeftZone = 1.18 * edgeScale;
  float farRightZone = aspect - 1.18 * edgeScale;

  if (pFar.x < farLeftZone) {
    if (pFar.y < 1.16) {
      dFar = min(
        dFar,
        sdOliveBranch(
          pFar,
          vec2(-0.08, -0.02),
          0.58,
          0.84 * edgeScale,
          0.14,
          0.092 * edgeScale,
          0.132 * edgeScale,
          15.3,
          0.9,
          0.036
        )
      );
    }
    if (pFar.y > 0.26 && pFar.y < 1.98) {
      dFar = min(
        dFar,
        sdOliveBranch(
          pFar,
          vec2(-0.08, 0.86),
          0.38,
          0.84 * edgeScale,
          0.16,
          0.094 * edgeScale,
          0.134 * edgeScale,
          19.7,
          3.7,
          0.036
        )
      );
    }
  }

  if (pFar.x > farRightZone) {
    if (pFar.y < 1.40) {
      dFar = min(
        dFar,
        sdOliveBranch(
          pFar,
          vec2(aspect + 0.08, 0.34),
          3.1415926 - 0.54,
          0.78 * edgeScale,
          -0.15,
          0.090 * edgeScale,
          0.130 * edgeScale,
          17.8,
          2.3,
          0.034
        )
      );
    }
    if (pFar.y > 0.58) {
      dFar = min(
        dFar,
        sdOliveBranch(
          pFar,
          vec2(aspect + 0.08, 1.22),
          3.1415926 - 0.40,
          0.80 * edgeScale,
          -0.16,
          0.092 * edgeScale,
          0.132 * edgeScale,
          21.9,
          4.9,
          0.035
        )
      );
    }
  }

  float penumbraFar = 0.058;
  float shadowFar = smoothstep(penumbraFar, -penumbraFar * 0.70, dFar);

  // =========================================================================
  // 5. OPTICAL SHADOW COMPOSITION & LUMINOUS CENTER CORRIDOR GUARD
  // =========================================================================
  float combinedShadow = clamp(
    shadowNear * 0.80 + shadowFar * 0.44 - shadowNear * shadowFar * 0.24,
    0.0,
    1.0
  );

  // Strongest near outer left & right margins, kept airy & luminous down center
  float centerDist = abs(uv.x - 0.5) * 2.0;
  float marginWeight = mix(0.34, 1.0, smoothstep(0.18, 0.74, centerDist));
  float cornerGrace =
    (1.0 - smoothstep(0.0, 0.40, uv.x)) * (1.0 - smoothstep(0.0, 0.32, uv.y));
  marginWeight = max(marginWeight, 0.60 * cornerGrace);

  // Diagonal golden-morning sunlight glow on unobstructed limewash
  vec3 warmSunTint = vec3(0.032, 0.025, 0.008);
  vec3 col = plaster + warmSunTint * sunBeam * (1.0 - combinedShadow * 0.84);

  // Ambient skylight-filled olive-stone shadow tone (~11-14% contrast at margins)
  vec3 shadowSkyFill = vec3(0.555, 0.554, 0.514);
  float shadowMix = combinedShadow * marginWeight * 0.305;
  col = mix(col, shadowSkyFill, shadowMix);

  // Whisper-subtle luminous center reading corridor lift
  float centerLift = exp(-pow((uv.x - 0.5) / 0.34, 2.0)) * 0.012;
  col += vec3(centerLift, centerLift * 0.98, centerLift * 0.92);

  // Subtle architectural corner depth
  float edgeSoft = smoothstep(0.68, 1.40, length((uv - 0.5) * vec2(1.15, 1.0)));
  col *= 1.0 - edgeSoft * 0.016;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  gl.detachShader(program, vs);
  gl.detachShader(program, fs);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/* ============================================================================
   MAIN COMPONENT: BgP4LeafShadows
   ============================================================================ */

export default function BgP4LeafShadows() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });

    if (!gl) return;

    let program: WebGLProgram | null = null;
    let vao: WebGLVertexArrayObject | null = null;
    let uResolutionLoc: WebGLUniformLocation | null = null;
    let uTimeLoc: WebGLUniformLocation | null = null;
    let uScrollVhLoc: WebGLUniformLocation | null = null;
    let isContextLost = false;

    const initPipeline = (): boolean => {
      program = createProgram(gl, FULLSCREEN_VS, SUNLIT_WALL_FS);
      if (!program) return false;
      vao = gl.createVertexArray();
      if (!vao) {
        gl.deleteProgram(program);
        program = null;
        return false;
      }
      uResolutionLoc = gl.getUniformLocation(program, "uResolution");
      uTimeLoc = gl.getUniformLocation(program, "uTime");
      uScrollVhLoc = gl.getUniformLocation(program, "uScrollVh");
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      return true;
    };

    if (!initPipeline()) return;

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isInViewport = true;
    let isDocVisible = !document.hidden;
    let rafId = 0;

    let sectionTop = 0;
    let viewportH = Math.max(1, window.innerHeight);
    let targetScrollVh = 0;
    let smoothScrollVh = 0;
    let elapsedSeconds = 4.2;
    let lastTimestamp = 0;
    let canvasWidth = 1;
    let canvasHeight = 1;

    const computeScrollVh = () => {
      const relativeScroll = Math.max(0, window.scrollY - sectionTop);
      return relativeScroll / Math.max(1, viewportH);
    };

    const drawFrame = (timeSec: number, scrollVh: number) => {
      if (isContextLost || !program || !vao) return;
      gl.viewport(0, 0, canvasWidth, canvasHeight);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(uResolutionLoc, canvasWidth, canvasHeight);
      gl.uniform1f(uTimeLoc, timeSec);
      gl.uniform1f(uScrollVhLoc, scrollVh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    };

    const syncMetricsAndResize = () => {
      viewportH = Math.max(1, window.innerHeight);
      const containerRect = container.getBoundingClientRect();
      sectionTop = containerRect.top + window.scrollY;
      targetScrollVh = computeScrollVh();

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));

      if (nextW !== canvasWidth || nextH !== canvasHeight) {
        canvasWidth = nextW;
        canvasHeight = nextH;
        canvas.width = nextW;
        canvas.height = nextH;
      }

      if (prefersReducedMotion) {
        smoothScrollVh = targetScrollVh;
        drawFrame(elapsedSeconds, smoothScrollVh);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTimestamp = 0;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (
        prefersReducedMotion ||
        !isInViewport ||
        !isDocVisible ||
        isContextLost
      ) {
        return;
      }

      if (lastTimestamp === 0) {
        lastTimestamp = now;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastTimestamp) * 0.001));
      lastTimestamp = now;
      elapsedSeconds += dt;

      const damp = 1 - Math.exp(-dt * 11);
      smoothScrollVh += (targetScrollVh - smoothScrollVh) * damp;

      drawFrame(elapsedSeconds, smoothScrollVh);
      rafId = requestAnimationFrame(tick);
    };

    const updateLoopState = () => {
      if (prefersReducedMotion) {
        stopLoop();
        smoothScrollVh = targetScrollVh;
        drawFrame(elapsedSeconds, smoothScrollVh);
        return;
      }
      if (isInViewport && isDocVisible && !isContextLost) {
        if (!rafId) {
          lastTimestamp = 0;
          rafId = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    };

    const onScroll = () => {
      targetScrollVh = computeScrollVh();
      if (prefersReducedMotion && isInViewport && isDocVisible) {
        smoothScrollVh = targetScrollVh;
        drawFrame(elapsedSeconds, smoothScrollVh);
      }
    };

    const onVisibilityChange = () => {
      isDocVisible = !document.hidden;
      updateLoopState();
    };

    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      updateLoopState();
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      isContextLost = true;
      stopLoop();
    };

    const onContextRestored = () => {
      isContextLost = false;
      if (initPipeline()) {
        syncMetricsAndResize();
        updateLoopState();
      }
    };

    syncMetricsAndResize();
    smoothScrollVh = targetScrollVh;
    drawFrame(elapsedSeconds, smoothScrollVh);

    const resizeObserver = new ResizeObserver(syncMetricsAndResize);
    resizeObserver.observe(canvas);
    resizeObserver.observe(container);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isInViewport = Boolean(entries[0]?.isIntersecting);
        updateLoopState();
      },
      { rootMargin: "120px 0px", threshold: 0 }
    );
    intersectionObserver.observe(container);

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    updateLoopState();

    return () => {
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);

      if (!isContextLost) {
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative min-h-[240vh] w-full bg-[#F5F1E8] text-[#171614] selection:bg-[#171614]/12 selection:text-[#171614]"
    >
      {/* Sticky 100dvh WebGL2 sunlit gallery limewash & olive leaf-shadow wall */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
      >
        <div className="sticky top-0 h-[100dvh] w-full overflow-hidden">
          <canvas
            ref={canvasRef}
            className="block h-full w-full"
            style={{
              background:
                "linear-gradient(145deg, #F6F2E9 0%, #F2EDE3 52%, #EFEAE0 100%)",
            }}
          />
        </div>
      </div>

      {/* Live 3-Band Curatorial Showcase floating directly over the sunlit plaster */}
      <div className="relative z-10 mx-auto w-full max-w-[980px] px-6 pt-14 pb-24 sm:px-10 sm:pt-16 md:pt-20">
        {/* Quiet Architectural Folio Line */}
        <header className="mb-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#171614]/12 pb-3.5 sm:mb-12">
          <div className="flex items-center gap-3">
            <span
              className="text-[11px] tracking-[0.2em] text-[#57544C] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              B4 · Sunlit Gallery Wall
            </span>
            <span aria-hidden="true" className="h-3 w-px bg-[#171614]/18" />
            <span
              className="text-[11px] tracking-[0.12em] text-[#6D6A60] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              {identity.name}
            </span>
          </div>
          <span
            className="text-[11px] tracking-[0.16em] text-[#6D6A60] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            Kyoto Limewash · Morning Light 34°
          </span>
        </header>

        {/* ================================================================
            BAND 01 · PROJECTS
           ================================================================ */}
        <section aria-labelledby="b4-projects-heading" className="pb-16 sm:pb-20">
          <div className="mb-8 flex flex-col justify-between gap-4 sm:mb-10 sm:flex-row sm:items-end">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#676359] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                01 / Selected Works
              </p>
              <h1
                id="b4-projects-heading"
                className="mt-2 text-[clamp(2.5rem,4.6vw,3.95rem)] leading-[0.94] tracking-[-0.025em] text-[#171614]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Projects
              </h1>
            </div>
            <p
              className="max-w-sm text-[13.5px] leading-relaxed text-[#524F47]"
              style={{ fontFamily: FONT_SANS }}
            >
              Acoustic systems, agentic software, and tactile browser tooling
              mounted against morning limewash.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-2">
            {featuredWorks.map((project, idx) => (
              <a
                key={project.name}
                href={project.href}
                target="_blank"
                rel="noreferrer"
                className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#171614]"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[3px] border border-[#171614]/11 bg-[#EAE4D8] shadow-[0_14px_38px_rgba(48,42,30,0.08)] transition-[border-color,box-shadow] duration-500 group-hover:border-[#171614]/28 group-hover:shadow-[0_20px_48px_rgba(48,42,30,0.13)]">
                  {project.image && (
                    <Image
                      src={project.image}
                      alt={project.name}
                      fill
                      sizes="(max-width: 768px) 92vw, 450px"
                      priority={idx < 2}
                      className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.028]"
                      style={{
                        objectPosition: project.objectPosition ?? "center",
                      }}
                    />
                  )}
                </div>

                <div className="mt-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div
                      className="flex items-center gap-2 text-[10.5px] tracking-[0.14em] text-[#6B675D] uppercase"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      <span>{project.discipline}</span>
                      <span aria-hidden="true">·</span>
                      <span>{project.year}</span>
                    </div>
                    <h2
                      className="mt-0.5 text-[27px] leading-[1.06] tracking-[-0.015em] text-[#171614] transition-transform duration-300 group-hover:translate-x-0.5 sm:text-[30px]"
                      style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                    >
                      {project.name}
                    </h2>
                    <p
                      className="mt-1 text-[13.5px] leading-relaxed text-[#524F47]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {project.line}
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className="mt-3.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#171614]/15 bg-[#F7F3EA]/60 text-[13px] text-[#171614] transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-[#171614] group-hover:bg-[#171614] group-hover:text-[#F6F2E9]"
                  >
                    ↗
                  </span>
                </div>
              </a>
            ))}
          </div>
        </section>

        {/* ================================================================
            BAND 02 · EXPERIENCE
           ================================================================ */}
        <section
          aria-labelledby="b4-experience-heading"
          className="border-t border-[#171614]/12 pt-16 pb-18 sm:pt-20 sm:pb-24"
        >
          <div className="mb-8 flex flex-col justify-between gap-3 sm:mb-10 sm:flex-row sm:items-end">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#676359] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                02 / Practice &amp; Roles
              </p>
              <h2
                id="b4-experience-heading"
                className="mt-2 text-[clamp(2.3rem,4.2vw,3.6rem)] leading-[0.95] tracking-[-0.025em] text-[#171614]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Experience
              </h2>
            </div>
            <span
              className="text-[11px] tracking-[0.18em] text-[#6A665C] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              2022 — Present · {protoExperiences.length} Roles
            </span>
          </div>

          <div className="divide-y divide-[#171614]/11 border-y border-[#171614]/11">
            {protoExperiences.map((exp) => {
              const rowInner = (
                <div className="grid grid-cols-1 items-baseline gap-y-1.5 py-4 transition-colors duration-300 md:grid-cols-[minmax(0,210px)_1fr_auto] md:gap-x-8 md:py-5">
                  <div className="flex items-baseline gap-2">
                    <h3
                      className="text-[24px] leading-[1.08] tracking-[-0.015em] text-[#171614] transition-transform duration-300 group-hover:translate-x-1 sm:text-[26px]"
                      style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                    >
                      {exp.company}
                    </h3>
                    {exp.href && (
                      <span
                        aria-hidden="true"
                        className="text-[12px] text-[#6B675D] transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#171614]"
                      >
                        ↗
                      </span>
                    )}
                  </div>

                  <div className="min-w-0">
                    <p
                      className="text-[13.5px] font-medium tracking-[-0.005em] text-[#282622]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {exp.role}
                    </p>
                    <p
                      className="mt-0.5 text-[13px] leading-relaxed text-[#545149]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {exp.line}
                    </p>
                  </div>

                  <span
                    className="text-[11px] tracking-[0.12em] text-[#6A665C] tabular-nums uppercase md:text-right"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {exp.period}
                  </span>
                </div>
              );

              if (exp.href) {
                return (
                  <a
                    key={`${exp.company}-${exp.role}`}
                    href={exp.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group -mx-3 block rounded-[3px] px-3 transition-colors duration-300 hover:bg-[#171614]/[0.025] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614]"
                  >
                    {rowInner}
                  </a>
                );
              }

              return (
                <div
                  key={`${exp.company}-${exp.role}`}
                  className="group -mx-3 rounded-[3px] px-3 transition-colors duration-300 hover:bg-[#171614]/[0.02]"
                >
                  {rowInner}
                </div>
              );
            })}
          </div>
        </section>

        {/* ================================================================
            BAND 03 · RECOGNITION
           ================================================================ */}
        <section
          aria-labelledby="b4-recognition-heading"
          className="border-t border-[#171614]/12 pt-16 pb-12 sm:pt-20"
        >
          <div className="mb-8 flex flex-col justify-between gap-3 sm:mb-10 sm:flex-row sm:items-end">
            <div>
              <p
                className="text-[11px] tracking-[0.22em] text-[#676359] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                03 / Honors
              </p>
              <h2
                id="b4-recognition-heading"
                className="mt-2 text-[clamp(2.3rem,4.2vw,3.6rem)] leading-[0.95] tracking-[-0.025em] text-[#171614]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Recognition
              </h2>
            </div>
            <span
              className="text-[11px] tracking-[0.18em] text-[#6A665C] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              Selected Distinctions
            </span>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {protoAwards.map((award, idx) => (
              <article
                key={award.title}
                className="flex flex-col justify-between rounded-[3px] border border-[#171614]/11 bg-[#F7F3EA]/52 px-6 py-5 transition-[border-color,background-color] duration-300 hover:border-[#171614]/24 hover:bg-[#F8F5EC]/72"
              >
                <div className="flex items-center justify-between gap-4">
                  <span
                    className="text-[11px] tracking-[0.2em] text-[#6D695E] uppercase"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {ROMAN_NUMERALS[idx] ?? String(idx + 1)}
                  </span>
                  <span
                    className="text-[11px] tracking-[0.14em] text-[#6D695E] tabular-nums"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {award.year}
                  </span>
                </div>

                <div className="mt-6">
                  <h3
                    className="text-[25px] leading-[1.1] tracking-[-0.015em] text-[#171614] sm:text-[27px]"
                    style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                  >
                    {award.title}
                  </h3>
                  <p
                    className="mt-1.5 text-[13.5px] leading-relaxed text-[#555249]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {award.issuer}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Quiet Colophon */}
        <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#171614]/10 pt-6 text-[11px] tracking-[0.15em] text-[#6D695E] uppercase">
          <span style={{ fontFamily: FONT_MONO }}>
            {identity.school} · {identity.degree} {identity.classYear}
          </span>
          <span style={{ fontFamily: FONT_MONO }}>
            {identity.location} · WebGL2 Plaster &amp; Leaf-Shadow Study
          </span>
        </footer>
      </div>
    </div>
  );
}
