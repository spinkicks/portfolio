/// <reference lib="webworker" />

import { detectGpuTierFromContext, type GpuTier } from "./gpuTier";
import { frameDt, layerNull, NULL_RGB, type TestHooks } from "./core/testHooksCore";
import { holdForHooks } from "./core/testHooksWorker";
import { NOOP_PROBE, type LoopProbe, type LoopProbeFactory } from "./core/perfCore";
import { createWorkerPerf, type WorkerPerf } from "./core/perfWorker";
import { warmMessage, type WarmResult } from "./core/warmMessage";
import { hideParallelCompileOn } from "./core/noParallelCompile";

// ============================================================================
// DEDICATED OFFSCREENCANVAS WEBGL2 WORKER — HYBRID PAINTERLY-TO-ASCII KOI POND
// Pass 1 (SCENE_FBO @ 2x cell resolution):
//   Renders live Studio-Ghibli painterly layers (water basin + multi-wave
//   refraction + dappled caustics + 6 sinusoidally swimming plump koi with
//   pond-floor shadows + bobbing lily pads & crimson lotus blossoms + delicate
//   golden weeping willow curtain with moving shadows) and encodes Material ID
//   in .a
// Pass 2 (ASCII_COMPOSITE @ native screen, dpr <= 1.5):
//   2x2 super-sampled SCENE_FBO + Sobel directional gradients -> selects razor-
//   sharp material-aware directional ASCII glyphs + dual-color woven cells
//
// Runs 100% off the main thread: zero main-thread shader compile freeze,
// zero main-thread texImage2D LoAF, zero main-thread WebGL2 draw contention,
// and 0ms instant pause to 0% CPU/GPU via `setActive`.
// ============================================================================

/** Rows the wave has revealed: CSS px from the canvas bottom, 0 = none, "all" = every row. */
export type KoiRevealPx = number | "all";

export type KoiPondWorkerIn =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      origin: string;
      cssWidth: number;
      cssHeight: number;
      dpr: number;
      active: boolean;
      gpuTier?: GpuTier;
      /** Present (true) only under `?perf`. */
      perf?: boolean;
      /** Present only when a P0-05 test parameter is set. */
      hooks?: TestHooks;
      /** Revealed rows at start (CSS px from the canvas bottom, or "all"); default "all". */
      revealPx?: KoiRevealPx;
      /** Present (true) only under `?scissorProbe=1`: unrevealed rows are painted magenta. */
      scissorProbe?: boolean;
      /** Present (true) only under `?noParallelCompile=1`: behave as without KHR_parallel_shader_compile. */
      noParallelCompile?: boolean;
    }
  | {
      type: "resize";
      cssWidth: number;
      cssHeight: number;
      dpr: number;
    }
  | {
      type: "reveal";
      revealPx: KoiRevealPx;
    }
  | {
      type: "setActive";
      active: boolean;
    }
  | {
      type: "pointer";
      x: number;
      y: number;
    }
  | {
      type: "dispose";
    };

const ATLAS_COUNT = 32;
/**
 * Length of `STRANDS` in the scene shader, sent once after the link as `u_willowStrands`.
 * It is a uniform on purpose: with a literal loop bound the D3D shader compiler behind ANGLE
 * (Windows) fully unrolls the willow strand loop, in both of its calls, and that unrolling was
 * most of this program's first-time compile (D3DCompile about 2.3 s on a cold shader cache,
 * about 0.8 s with a bound it cannot see). The output is the same.
 */
const WILLOW_STRANDS = 15;
const GLYPH_TILE_PX = 32;
const MAX_DPR = 1.25;

function getKoiDprCap(tier: GpuTier): number {
  return tier === "software" ? 0.5 : tier === "low" ? 1.0 : MAX_DPR;
}

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

const vec2 POSITIONS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

void main() {
  gl_Position = vec4(POSITIONS[gl_VertexID], 0.0, 1.0);
}
`;

// ============================================================================
// PASS 1: LIVE PAINTERLY SCENE COMPOSITOR (2x cell resolution, ~360 x 226)
// Outputs:
//   .rgb = rich painterly pond color
//   .a   = Material ID:
//          0.08 = deep/mid water
//          0.22 = sunlit caustic crest
//          0.48 = submerged koi body
//          0.58 = translucent koi fin
//          0.72 = floating green lily pad
//          0.82 = crimson/gold lotus blossom or floating petal
//          0.91 = delicate overhanging weeping willow frond
//          0.99 = perimeter mossy bank, wet stones, arching ferns & reeds
// ============================================================================
const SCENE_FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

uniform vec2 u_sceneSize;
uniform vec2 u_viewportSize;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_mouseEnergy;

uniform int u_willowStrands;

// Painterly textures (unit 0..5)
uniform sampler2D u_basinTex;
uniform sampler2D u_koiKohakuTex;
uniform sampler2D u_koiTangerineTex;
uniform sampler2D u_koiAsagiTex;
uniform sampler2D u_lotusClusterTex;
uniform sampler2D u_lilyPairTex;

// 6 living koi fish updated smoothly on CPU (zero per-frame allocations)
// u_koiPos[i]   = (x, y, length, depthVeil)
// u_koiDir[i]   = (cosHeading, sinHeading, curvature, swimPhase)
// u_koiStyle[i] = (spriteId, swimAmp, tintMode, widthScale)
uniform vec4 u_koiPos[6];
uniform vec4 u_koiDir[6];
uniform vec4 u_koiStyle[6];

out vec4 outScene;

const float PI  = 3.14159265359;
const float TAU = 6.28318530718;

const float MAT_WATER    = 0.08;
const float MAT_CAUSTIC  = 0.22;
const float MAT_KOI_BODY = 0.48;
const float MAT_KOI_FIN  = 0.58;
const float MAT_LILYPAD  = 0.72;
const float MAT_LOTUS    = 0.82;
const float MAT_WILLOW   = 0.91;
const float MAT_BANK     = 0.99;

// Fast deterministic hashes & 2D value noise
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  float v = 0.58 * vnoise(p);
  p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.04 + vec2(11.3, 23.9);
  v += 0.36 * vnoise(p);
  return v / 0.94;
}

// 6-Wave Directional Surface Heightfield + Interactive Mouse Ripple
// Returns vec3(elevation E, gx, gy)
vec3 evalWaterWaves(vec2 wPos, vec2 uv, float aspect, float t) {
  float E = 0.0;
  float gx = 0.0;
  float gy = 0.0;

  const vec2 dirs[6] = vec2[6](
    vec2( 0.860,  0.510),
    vec2(-0.622,  0.783),
    vec2( 0.280, -0.960),
    vec2(-0.921, -0.390),
    vec2( 0.541,  0.841),
    vec2(-0.340,  0.940)
  );
  const float freqs[6]  = float[6](15.0, 22.0, 31.0, 42.0, 56.0, 74.0);
  const float speeds[6] = float[6]( 0.90, 1.18, 1.48, 1.85, 2.22, 2.65);
  const float amps[6]   = float[6](0.010, 0.0076, 0.0054, 0.0040, 0.0028, 0.0019);
  const float phases[6] = float[6](0.3, 1.9, 3.7, 5.1, 2.4, 4.6);

  for (int i = 0; i < 6; i++) {
    float ph = dot(wPos, dirs[i]) * freqs[i] - t * speeds[i] + phases[i];
    E += amps[i] * sin(ph);
    float dA = amps[i] * freqs[i] * cos(ph);
    gx += dA * dirs[i].x;
    gy += dA * dirs[i].y;
  }

  if (u_mouseEnergy > 0.002) {
    vec2 md = vec2((uv.x - u_mouse.x) * aspect, uv.y - u_mouse.y);
    float r = length(md);
    if (r > 0.004 && r < 0.46) {
      float env = exp(-r * 8.2) * smoothstep(0.012, 0.045, r) * u_mouseEnergy;
      float ph = r * 60.0 - t * 6.2;
      float amp = 0.025 * env;
      E += amp * sin(ph);
      vec2 radDir = md / r;
      float dR = amp * 60.0 * cos(ph);
      gx += dR * radDir.x;
      gy += dR * radDir.y;
    }
  }

  return vec3(E, gx, gy);
}

// Sample chosen koi sprite cleanly by spriteId (0 = Kohaku, 1 = Tangerine, 2 = Asagi)
vec4 sampleKoiSprite(float spriteId, vec2 suv) {
  if (suv.x <= 0.015 || suv.x >= 0.985 || suv.y <= 0.015 || suv.y >= 0.985) {
    return vec4(0.0);
  }
  if (spriteId < 0.5) return texture(u_koiKohakuTex, suv);
  if (spriteId < 1.5) return texture(u_koiTangerineTex, suv);
  return texture(u_koiAsagiTex, suv);
}

// Sculpt 15 organically grouped, slender hanging weeping willow tendrils
// Strictly 1-2 ASCII cells wide max, with wide-open dark emerald-teal water between strands!
// Returns vec2(strandAlpha, leafAngleHint) where leafAngleHint guides '/', '|', '\\' botanical leaf glyphs
vec2 evalWillowTendrils(vec2 uv, float cellUvX, float t, float widthMul) {
  if (uv.y < 0.50) return vec2(0.0);

  // Organic weeping-bough spacing (natural pairs/trios separated by wider calm open-water gaps!)
  // 11 airy upper-left tendrils (x = 0.175..0.488) + 4 delicate upper-right accent tendrils (x = 0.642..0.764)
  // Wide open water window over x = 0.49..0.64 cleanly frames sunlit center & Crystal Terrarium!
  const vec3 STRANDS[15] = vec3[15](
    // (anchorX, hangLength, phaseSeed)
    vec3(0.176, 0.24, 0.4),
    vec3(0.198, 0.35, 1.9),
    vec3(0.226, 0.44, 3.1), // longest graceful outer-left tendril
    vec3(0.252, 0.31, 4.7),
    vec3(0.278, 0.42, 0.9),
    vec3(0.304, 0.37, 2.5),
    vec3(0.338, 0.26, 5.2),
    vec3(0.365, 0.34, 1.3),
    vec3(0.398, 0.28, 3.8),
    vec3(0.436, 0.22, 5.9),
    vec3(0.478, 0.15, 2.1),
    // Upper-right delicate accent strands (framing gracefully above/beside lotus)
    vec3(0.642, 0.17, 1.6),
    vec3(0.674, 0.11, 3.4),
    vec3(0.728, 0.12, 5.0),
    vec3(0.762, 0.20, 0.7)
  );

  float hang = 1.0 - uv.y;
  float hit = 0.0;
  float leafHint = 0.0;

  for (int i = 0; i < u_willowStrands; i++) {
    vec3 s = STRANDS[i];
    if (hang > s.y) continue;
    if (abs(uv.x - s.x) > 0.030) continue;

    float normH = hang / max(s.y, 0.05);
    // Gentle slow breeze sway increasing smoothly toward hanging tip
    float sway = sin(t * 0.72 + s.z + hang * 6.2) * 0.0085 * pow(normH, 1.35)
               + sin(t * 1.28 + s.z * 1.7 - hang * 3.1) * 0.0022 * normH;
    // Graceful curved botanical drape (not ruler-straight!)
    float droop = sin(s.z * 2.1) * 0.0085 * pow(normH, 1.55);
    float cx = s.x + sway + droop;

    // Slender continuous core stem (strictly ~1 cell wide)
    float dxStem = uv.x - cx;
    float stemHalfW = cellUvX * mix(0.29, 0.24, normH) * widthMul;
    float tipFade = smoothstep(1.0, 0.88, normH);
    float stemVal = smoothstep(stemHalfW * 1.25, stemHalfW * 0.50, abs(dxStem)) * tipFade;

    // Alternating small paired willow leaflets along the stem (gives botanical willow cadence!)
    float leafCycle = hang * 145.0 + s.z * 2.7;
    float leafWave = sin(leafCycle);
    float leafPulse = smoothstep(0.56, 0.92, abs(leafWave)) * smoothstep(0.06, 0.18, normH) * smoothstep(0.98, 0.82, normH);
    float sideDir = sign(leafWave);
    float dxLeaf = uv.x - (cx + sideDir * cellUvX * 0.58);
    float leafHalfW = cellUvX * 0.25 * widthMul;
    float leafVal = smoothstep(leafHalfW * 1.25, leafHalfW * 0.45, abs(dxLeaf)) * leafPulse * 0.92;

    float strandVal = max(stemVal, leafVal);
    if (strandVal > hit) {
      hit = strandVal;
      // Positive/negative sideDir for leaflet cells, subtle tilt near 0 for main stem cells
      leafHint = (leafVal > stemVal * 0.85) ? (sideDir * 0.95) : (leafWave * 0.25);
    }
  }

  return vec2(hit, leafHint);
}

// Sample a rotated/bobbing square sprite (lily cluster or lily pair)
vec4 sampleSquareSprite(sampler2D tex, vec2 uv, float aspect, vec2 center, float radius, float angle) {
  vec2 d = vec2((uv.x - center.x) * aspect, uv.y - center.y);
  if (abs(d.x) > radius * 1.05 || abs(d.y) > radius * 1.05) return vec4(0.0);
  float ca = cos(angle);
  float sa = sin(angle);
  vec2 rd = vec2(d.x * ca - d.y * sa, d.x * sa + d.y * ca);
  vec2 suv = rd / (radius * 2.0) + 0.5;
  if (suv.x <= 0.01 || suv.x >= 0.99 || suv.y <= 0.01 || suv.y >= 0.99) return vec4(0.0);
  return texture(tex, suv);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_sceneSize;
  float aspect = u_viewportSize.x / max(u_viewportSize.y, 1.0);
  vec2 wPos = vec2(uv.x * aspect, uv.y);
  float t = u_time;

  // =========================================================================
  // 1. LIVE ANIMATED PAINTED POND BASIN + MULTI-WAVE WATER REFRACTION
  // =========================================================================
  vec3 wave = evalWaterWaves(wPos, uv, aspect, t);
  float E  = wave.x;
  float gx = wave.y;
  float gy = wave.z;
  vec3 nrm = normalize(vec3(-gx * 0.88, -gy * 0.88, 1.0));

  // Un-refracted probe to separate outer mossy river stones, roots & ferns from open water
  // Preserves the hand-painted wet stones & mossy boulders around the ENTIRE perimeter (including top ~6-8% rim!)
  vec3 rawBasin = texture(u_basinTex, uv).rgb;
  vec2 centered = (uv - vec2(0.50, 0.515)) / vec2(0.465, 0.475);
  float superDist = pow(pow(abs(centered.x), 3.6) + pow(abs(centered.y), 3.6), 1.0 / 3.6);
  float topOpenBand = smoothstep(0.18, 0.28, uv.x) * smoothstep(0.84, 0.74, uv.x) * smoothstep(0.74, 0.90, uv.y);
  float periZone = smoothstep(0.76, 0.96, superDist) * (1.0 - topOpenBand * 0.92);
  float warmOrGreenBank = smoothstep(0.025, 0.125, max(rawBasin.g - rawBasin.b * 1.05, rawBasin.r - rawBasin.b * 1.04));
  float cornerBoost = smoothstep(0.95, 1.12, superDist) * (1.0 - topOpenBand * 0.90);
  float bankMask = clamp(periZone * max(warmOrGreenBank, cornerBoost * 0.85), 0.0, 1.0);

  // Organic top rocky shoreline contour hugging pond-basin.webp's real painted river stones,
  // sedge tuft (x~0.29), flat boulders (x~0.36..0.64), and gnarled dipping roots (x~0.75)
  float rockEdgeNoise = fbm2(wPos * 16.0 + vec2(4.2, 1.7)) * 0.010 - 0.005;
  float sedgeDip   = exp(-pow((uv.x - 0.290) / 0.048, 2.0)) * 0.026;
  float stone1Dip  = exp(-pow((uv.x - 0.368) / 0.042, 2.0)) * 0.012;
  float stone2Dip  = exp(-pow((uv.x - 0.455) / 0.052, 2.0)) * 0.018;
  float stone3Dip  = exp(-pow((uv.x - 0.630) / 0.045, 2.0)) * 0.011;
  float rootDip    = exp(-pow((uv.x - 0.755) / 0.052, 2.0)) * 0.020;
  float cornerArch = pow(abs(uv.x - 0.51) * 1.85, 2.6) * 0.055;
  float topRockLine = 0.926 - cornerArch - sedgeDip - stone1Dip - stone2Dip - stone3Dip - rootDip + rockEdgeNoise;
  float topRim = smoothstep(topRockLine - 0.014, topRockLine + 0.010, uv.y);
  bankMask = max(bankMask, topRim);

  // Subtle organic bottom-center mossy grass rim (~4% tall) closing the sanctuary frame
  float bNoise = fbm2(wPos * 14.0 + vec2(3.1, 7.4));
  float bBlades = vnoise(vec2(uv.x * 95.0, uv.y * 22.0 + sin(t * 0.7 + uv.x * 18.0) * 0.35));
  float bottomRimH = 0.028 + 0.024 * bNoise + 0.018 * pow(bBlades, 1.8) * smoothstep(0.18, 0.40, abs(uv.x - 0.50) + 0.22);
  float bottomRim = smoothstep(bottomRimH + 0.014, bottomRimH - 0.008, uv.y) * smoothstep(0.16, 0.30, uv.x) * smoothstep(0.84, 0.70, uv.x);
  bankMask = max(bankMask, bottomRim);

  // Gentle breeze sway ONLY on perimeter foliage; smooth wave refraction ONLY on open water
  vec2 breezeOff = vec2(
    sin(t * 0.78 + uv.y * 8.5 + uv.x * 5.0) * 0.0014,
    cos(t * 0.64 + uv.x * 7.2) * 0.0010
  ) * bankMask * (1.0 - topRim * 0.65);
  vec2 waterRefr = vec2(gx, gy) * 0.0054 * (1.0 - bankMask);
  vec2 sampleUv = clamp(uv + waterRefr + breezeOff, vec2(0.002), vec2(0.998));

  vec3 basinCol = texture(u_basinTex, sampleUv).rgb;

  // Clean ONLY the bright warm beige sky reflection on the OPEN WATER below the top rocks
  // into serene velvety emerald-teal pond water, keeping the painted stones completely intact!
  float waterWeight = 1.0 - bankMask;
  float upperWaterZone = smoothstep(0.58, 0.86, uv.y) * waterWeight;
  float warmRefl = smoothstep(0.015, 0.125, max(basinCol.r, basinCol.g * 0.94) - basinCol.b * 0.98);
  float depthVar = fbm2(wPos * 5.8 + vec2(t * 0.024, -t * 0.018));
  vec3 cleanDeepWater = mix(vec3(0.018, 0.105, 0.124), vec3(0.044, 0.190, 0.208), depthVar);
  float upperWaterClean = smoothstep(0.76, 0.91, uv.y)
                        * smoothstep(0.14, 0.28, uv.x)
                        * smoothstep(0.86, 0.72, uv.x)
                        * waterWeight;
  basinCol = mix(basinCol, cleanDeepWater, clamp(upperWaterClean * 0.72, 0.0, 0.72));
  basinCol = mix(basinCol, mix(cleanDeepWater, vec3(0.068, 0.250, 0.268), 0.30), upperWaterZone * warmRefl * 0.92);

  // Natural dark wet shoreline contact shadow right beneath the top river stones
  float shoreShadow = smoothstep(topRockLine - 0.048, topRockLine + 0.002, uv.y) * waterWeight;
  basinCol *= (1.0 - shoreShadow * 0.34);

  // Calm down any overly bright sunlit yellow glare in upper-left mossy corner while keeping warm dappled glow
  float upperLeftGlare = smoothstep(0.32, 0.08, uv.x) * smoothstep(0.72, 0.94, uv.y) * bankMask;
  float yellowPeak = smoothstep(0.34, 0.66, basinCol.r + basinCol.g * 0.5 - basinCol.b);
  basinCol = mix(basinCol, basinCol * vec3(0.72, 0.86, 0.76), upperLeftGlare * yellowPeak * 0.62);

  // Grade the REAL hand-painted top river stones, mossy boulders, dark crevices & ferns
  // (cool wet slate-grey stone highlights #465558..#7b8d8e + emerald moss cushions + deep shadow crevices)
  if (topRim > 0.02) {
    float rLum = dot(basinCol, vec3(0.299, 0.587, 0.114));
    float greenExcess = basinCol.g - max(basinCol.r, basinCol.b);
    float warmExcess = basinCol.r - basinCol.b;
    // Detect sunlit stone / pale warm top-center path vs lush green moss/fern foliage
    float centerZone = smoothstep(0.20, 0.34, uv.x) * smoothstep(0.86, 0.72, uv.x);
    float isFoliage = smoothstep(0.010, 0.058, greenExcess) * smoothstep(0.24, 0.06, basinCol.r - basinCol.g);
    float isWarmStone = (1.0 - isFoliage) * smoothstep(0.015, 0.18, warmExcess + rLum * 0.25);

    // Sculpted cool wet slate-grey river stone palette preserving full painted stone relief
    float stoneCurve = smoothstep(0.06, 0.78, rLum);
    vec3 wetCrevice  = vec3(0.048, 0.105, 0.112);
    vec3 wetSlateMid = vec3(0.275, 0.345, 0.358); // #46585B weathered wet stone
    vec3 wetSlateLit = vec3(0.475, 0.552, 0.558); // #798D8E sunlit wet boulder top
    vec3 gradedStone = mix(wetCrevice, wetSlateMid, smoothstep(0.0, 0.48, stoneCurve));
    gradedStone = mix(gradedStone, wetSlateLit, smoothstep(0.45, 1.0, stoneCurve));

    // Rich emerald moss & sunlit fern highlights (with subtle warm sun dappling on upper-left)
    float upperLeftSun = exp(-pow((uv.x - 0.21) * 5.2, 2.0) - pow((uv.y - 0.94) * 10.0, 2.0));
    vec3 mossDeep = vec3(0.045, 0.145, 0.072);
    vec3 mossRich = vec3(0.165, 0.365, 0.155);
    vec3 fernSun  = vec3(0.385, 0.495, 0.185);
    vec3 gradedMoss = mix(mossDeep, mossRich, smoothstep(0.10, 0.56, rLum));
    gradedMoss = mix(gradedMoss, fernSun, smoothstep(0.52, 0.85, rLum) * (0.45 + 0.55 * upperLeftSun));

    // Blend graded stone & moss smoothly over painted texture so every boulder, root & fern stays sharp
    vec3 gradedRim = mix(gradedStone, gradedMoss, isFoliage);
    // Deepen rock-edge shadow crevices right along the waterline for crisp 3D grounding
    float waterEdgeDark = smoothstep(topRockLine + 0.022, topRockLine - 0.004, uv.y);
    gradedRim *= (1.0 - waterEdgeDark * 0.38);

    float gradeStrength = mix(0.48, 0.82, max(centerZone * isWarmStone, centerZone * 0.55));
    basinCol = mix(basinCol, gradedRim, topRim * gradeStrength);
  }

  // Blend organic olive-emerald moss tones into the thin bottom-center rim
  if (bottomRim > 0.02) {
    vec3 mossDark = vec3(0.055, 0.145, 0.062);
    vec3 mossMid  = vec3(0.165, 0.310, 0.115);
    vec3 mossLit  = vec3(0.360, 0.440, 0.155);
    vec3 rimCol = mix(mossDark, mossMid, bNoise);
    rimCol = mix(rimCol, mossLit, smoothstep(0.55, 0.88, bBlades) * smoothstep(0.0, 0.045, uv.y));
    basinCol = mix(basinCol, rimCol, bottomRim * 0.92);
  }

  // Anchor velvety deep emerald-teal water tones (#052024 -> #0F464C)
  vec3 waterTint = basinCol * vec3(0.84, 1.02, 1.04);
  vec3 col = mix(basinCol, waterTint, waterWeight * 0.58);
  float matId = (bankMask > 0.42) ? MAT_BANK : MAT_WATER;

  // Sunlit upper-center dappled canopy pool
  float p1 = exp(-dot(vec2((uv.x - 0.45) * 2.8, (uv.y - 0.84) * 3.5), vec2((uv.x - 0.45) * 2.8, (uv.y - 0.84) * 3.5)));
  float p2 = exp(-dot(vec2((uv.x - 0.34) * 3.8, (uv.y - 0.87) * 4.2), vec2((uv.x - 0.34) * 3.8, (uv.y - 0.87) * 4.2))) * 0.85;
  float p3 = exp(-dot(vec2((uv.x - 0.52) * 4.8, (uv.y - 0.66) * 5.0), vec2((uv.x - 0.52) * 4.8, (uv.y - 0.66) * 5.0))) * 0.62;
  float p4 = exp(-dot(vec2((uv.x - 0.58) * 6.5, (uv.y - 0.52) * 6.8), vec2((uv.x - 0.58) * 6.5, (uv.y - 0.52) * 6.8))) * 0.34;
  float sunZone = clamp(p1 + p2 + p3 + p4, 0.0, 1.0) * waterWeight;

  // Animated caustic web shimmer travelling across the upper-center water
  vec2 refrPos = wPos + vec2(gx, gy) * 0.14;
  float cA = fbm2(refrPos * 5.2 + vec2(t * 0.078, -t * 0.056));
  float cB = fbm2(refrPos * 8.2 - vec2(t * 0.064, t * 0.084) + 3.9);
  float causticWeb = pow(clamp(1.0 - abs(cA - cB) * 2.9, 0.0, 1.0), 2.5);

  float paintedSun = smoothstep(0.24, 0.58, dot(basinCol, vec3(0.25, 0.52, 0.23))) * waterWeight;
  float causticAmt = clamp(sunZone * (causticWeb * 0.68 + paintedSun * 0.48), 0.0, 1.0);

  // Moving weeping willow cast shadow on sunlit water (soft, translucent, matching slender tendrils!)
  float cellUvX = 2.0 / max(u_sceneSize.x, 2.0);
  float willowShadow = 0.0;
  if (uv.y > 0.49) {
    float rawShad = evalWillowTendrils(uv + vec2(-0.016, 0.022), cellUvX, t, 1.75).x;
    willowShadow = rawShad * waterWeight;
  }
  float sunLit = 1.0 - willowShadow * 0.32;

  // Delicate leafy canopy shadow modulation so upper-center caustics stay sculpted & turquoise (never flat white!)
  float canopyLeaf = fbm2(wPos * 9.5 - vec2(t * 0.025, t * 0.036) + 4.2);
  float leafMod = 0.46 + 0.54 * smoothstep(0.24, 0.78, canopyLeaf);

  col += vec3(0.08, 0.34, 0.35) * causticAmt * 0.17 * sunLit * leafMod;
  col += vec3(0.18, 0.50, 0.50) * pow(causticAmt, 2.2) * 0.12 * sunLit * leafMod;
  col *= (1.0 - willowShadow * 0.22);

  // Filmic highlight shoulder on water so sunlit canopy reflections shimmer richly without blowing out
  vec3 waterOver = max(col - vec3(0.40), vec3(0.0));
  col = mix(col, col - waterOver * 0.42, waterWeight);

  // Subtle travelling surface wave illumination + mouse ripple highlight
  vec3 sunDir = normalize(vec3(-0.34, 0.42, 0.84));
  float ndl = max(dot(nrm, sunDir), 0.0);
  col += vec3(0.022, 0.088, 0.096) * clamp(E * 26.0 + (ndl - 0.84) * 2.2, 0.0, 1.0) * waterWeight;

  if (u_mouseEnergy > 0.002 && waterWeight > 0.2) {
    float md = length(vec2((uv.x - u_mouse.x) * aspect, uv.y - u_mouse.y));
    float mr = max(sin(md * 60.0 - t * 6.2), 0.0) * exp(-md * 8.2) * smoothstep(0.012, 0.045, md) * u_mouseEnergy;
    col += vec3(0.18, 0.54, 0.52) * mr * 0.36 * waterWeight;
  }

  // Flag sunlit caustic zones for smooth, velvety woven turquoise ASCII light pools in Pass 2
  // (ZERO popping white sparkle / bubble dots — strictly tranquil dappled water!)
  if (matId < MAT_CAUSTIC && (causticAmt * sunLit > 0.44 || (paintedSun > 0.52 && sunLit > 0.64))) {
    matId = MAT_CAUSTIC;
  }

  // Save clean local water color for realistic underwater koi depth veiling
  vec3 localWaterCol = col;

  // =========================================================================
  // 2. SIX LIVING SINUSOIDALLY-SWIMMING PAINTED KOI + CAST FLOOR SHADOWS
  // =========================================================================
  const int koiOrder[6] = int[6](4, 5, 3, 1, 2, 0);
  const float KOI_SPRITE_ASPECT = 512.0 / 680.0;

  // Pass 2a: Soft offset pond-floor cast shadows underneath all 6 koi
  float koiShadowAcc = 0.0;
  for (int k = 0; k < 6; k++) {
    int idx = koiOrder[k];
    vec4 kp = u_koiPos[idx];
    vec4 kd = u_koiDir[idx];
    vec4 ks = u_koiStyle[idx];

    float len = kp.z;
    vec2 sDelta = vec2((uv.x - kp.x) * aspect, uv.y - kp.y) - vec2(0.017, -0.021);
    float maxR = len * 0.68;
    if (dot(sDelta, sDelta) > maxR * maxR) continue;

    vec2 fwd = kd.xy;
    vec2 side = vec2(-fwd.y, fwd.x);
    float slx = dot(sDelta, fwd) / len;
    if (slx < -0.50 || slx > 0.50) continue;
    float sly = dot(sDelta, side) / len;

    float along = clamp((0.46 - slx) / 0.92, 0.0, 1.0);
    float bend = kd.z * (along * along - 0.14)
               + sin(along * 6.5 - kd.w) * ks.y * pow(along, 1.55);
    float u = 0.5 + ((sly - bend) / ks.w) * (0.90 / 0.92) / KOI_SPRITE_ASPECT;
    float v = 0.5 + slx * (0.90 / 0.92);

    float sa = sampleKoiSprite(ks.x, vec2(u, v)).a;
    koiShadowAcc = max(koiShadowAcc, sa * mix(0.52, 0.24, kp.w));
  }

  if (koiShadowAcc > 0.01 && bankMask < 0.45) {
    col *= (1.0 - koiShadowAcc * 0.64 * (1.0 - bankMask));
  }

  // Pass 2b: Paint each curved swimming koi with subtle underwater teal depth veil
  for (int k = 0; k < 6; k++) {
    int idx = koiOrder[k];
    vec4 kp = u_koiPos[idx];
    vec4 kd = u_koiDir[idx];
    vec4 ks = u_koiStyle[idx];

    float len = kp.z;
    vec2 refrUv = uv + vec2(gx, gy) * (0.0026 + kp.w * 0.0038);
    vec2 delta = vec2((refrUv.x - kp.x) * aspect, refrUv.y - kp.y);
    float maxR = len * 0.68;
    if (dot(delta, delta) > maxR * maxR) continue;

    vec2 fwd = kd.xy;
    vec2 side = vec2(-fwd.y, fwd.x);
    float lx = dot(delta, fwd) / len;
    if (lx < -0.50 || lx > 0.50) continue;
    float ly = dot(delta, side) / len;

    // Smooth sinusoidal spine + tail undulation (head anchored on tangent, tail swishes!)
    float along = clamp((0.46 - lx) / 0.92, 0.0, 1.0);
    float bend = kd.z * (along * along - 0.14)
               + sin(along * 6.5 - kd.w) * ks.y * pow(along, 1.55);
    float straightLy = ly - bend;

    float u = 0.5 + (straightLy / ks.w) * (0.90 / 0.92) / KOI_SPRITE_ASPECT;
    float v = 0.5 + lx * (0.90 / 0.92);

    vec4 koiTex = sampleKoiSprite(ks.x, vec2(u, v));
    if (koiTex.a < 0.04) continue;

    vec3 kRgb = koiTex.rgb;

    // Subtle saturation vibrancy lift on vermilion/tangerine koi markings before underwater depth veil
    float kLum = dot(kRgb, vec3(0.299, 0.587, 0.114));
    kRgb = clamp(mix(vec3(kLum), kRgb, 1.14), 0.0, 1.0);

    // Warm copper-amber tint for the 2 deeper peripheral koi (tintMode > 0.5)
    if (ks.z > 0.5) {
      kRgb = mix(kRgb, kRgb * vec3(1.06, 0.70, 0.38), 0.60);
    }

    // Glossy sunlit dorsal highlight
    float dorsalLift = 0.95 + 0.14 * (1.0 - smoothstep(0.0, 0.15, abs(straightLy))) + E * 2.0;
    kRgb *= dorsalLift;

    // Detect translucent pectoral/pelvic/caudal fins vs plump koi body
    bool isFin = (along > 0.74) || (abs(straightLy) > 0.140 * ks.w);
    float finSoft = isFin ? 0.84 : 1.0;

    // Authentic underwater submersion: emerald-teal depth veil + passing surface caustics!
    float veil = clamp(0.10 + kp.w * 0.46 + (isFin ? 0.09 : 0.0), 0.0, 0.70);
    vec3 submerged = mix(kRgb, localWaterCol * 1.15, veil);
    submerged += vec3(0.14, 0.36, 0.35) * causticAmt * 0.14 * sunLit;

    float fishAlpha = koiTex.a * finSoft * (1.0 - bankMask);
    if (fishAlpha > 0.04) {
      col = mix(col, submerged, fishAlpha);
      if (fishAlpha > 0.28) {
        matId = isFin ? MAT_KOI_FIN : MAT_KOI_BODY;
      }
    }
  }

  // Tiny warm gold koi glimpse peeking subtly between upper-right lily pads
  vec2 peekD = vec2((uv.x - 0.692) * aspect, uv.y - 0.620);
  float peekMask = smoothstep(0.028, 0.010, length(vec2(peekD.x * 0.85, peekD.y * 1.45)));
  if (peekMask > 0.05) {
    vec3 pCol = mix(vec3(0.92, 0.56, 0.14), localWaterCol, 0.18);
    col = mix(col, pCol, peekMask);
    if (peekMask > 0.32) matId = MAT_KOI_BODY;
  }

  // =========================================================================
  // 3. FLOATING PAINTED LILY PADS, LOTUS BLOSSOMS & DRIFTING PETAL
  // =========================================================================
  // 3a. Lower-left lily pad pair (x ~ 0.312, y ~ 0.238)
  vec2 llBob = vec2(sin(t * 0.34 + 1.2) * 0.0024, cos(t * 0.28 + 0.7) * 0.0020);
  float llRot = -0.14 + sin(t * 0.24 + 1.5) * 0.022;
  vec2 llCenter = vec2(0.312, 0.238) + llBob;
  float llRad = 0.104;

  // 3b. Lower-right lily pad pair — diagonal (medium upper-right, smaller lower-left!)
  vec2 lrBob = vec2(sin(t * 0.31 + 3.9) * 0.0022, cos(t * 0.26 + 2.8) * 0.0020);
  float lrRot = 1.62 + sin(t * 0.21 + 4.1) * 0.020;
  vec2 lrCenter = vec2(0.718, 0.258) + lrBob;
  float lrRad = 0.104;

  // 3c. Upper-right HERO lily & crimson lotus cluster (x ~ 0.706, y ~ 0.728)
  vec2 urBob = vec2(sin(t * 0.27 + 2.4) * 0.0022, cos(t * 0.23 + 1.9) * 0.0018);
  float urRot = -0.16 + sin(t * 0.18 + 3.3) * 0.016;
  vec2 urCenter = vec2(0.706, 0.728) + urBob;
  float urRad = 0.212;

  // Drop shadows onto water first (offset down-right from upper-left sun)
  vec2 shadOff = vec2(0.013, -0.015);
  float padShadow = 0.0;
  padShadow = max(padShadow, sampleSquareSprite(u_lilyPairTex, uv - shadOff, aspect, llCenter, llRad, llRot).a);
  padShadow = max(padShadow, sampleSquareSprite(u_lilyPairTex, uv - shadOff, aspect, lrCenter, lrRad, lrRot).a);
  padShadow = max(padShadow, sampleSquareSprite(u_lotusClusterTex, uv - shadOff, aspect, urCenter, urRad, urRot).a);
  if (padShadow > 0.01) {
    col *= (1.0 - padShadow * 0.44 * (1.0 - bankMask));
  }

  // Composite lower-left lily pair
  vec4 llTex = sampleSquareSprite(u_lilyPairTex, uv, aspect, llCenter, llRad, llRot);
  if (llTex.a > 0.05) {
    vec3 pCol = llTex.rgb * vec3(0.84, 0.92, 0.80);
    col = mix(col, pCol, llTex.a);
    if (llTex.a > 0.35) matId = MAT_LILYPAD;
  }

  // Composite lower-right lily pair
  vec4 lrTex = sampleSquareSprite(u_lilyPairTex, uv, aspect, lrCenter, lrRad, lrRot);
  if (lrTex.a > 0.05) {
    vec3 pCol = lrTex.rgb * vec3(0.82, 0.90, 0.78);
    col = mix(col, pCol, lrTex.a);
    if (lrTex.a > 0.35) matId = MAT_LILYPAD;
  }

  // Composite HERO upper-right lily + crimson-pink lotus cluster
  vec4 urTex = sampleSquareSprite(u_lotusClusterTex, uv, aspect, urCenter, urRad, urRot);
  if (urTex.a > 0.05) {
    // Pixel-accurate automatic lotus vs lily-pad separation by hue
    float isCrimsonOrPink = smoothstep(0.02, 0.11, urTex.r - urTex.g * 0.93);
    float isGoldStamen = smoothstep(0.55, 0.75, urTex.r) * smoothstep(0.45, 0.65, urTex.g) * smoothstep(0.42, 0.24, urTex.b) * smoothstep(0.04, 0.14, urTex.r - urTex.g);
    float isLotus = clamp(max(isCrimsonOrPink, isGoldStamen), 0.0, 1.0);

    float leftSun = smoothstep(0.76, 0.56, uv.x) * smoothstep(0.88, 0.56, uv.y) * 0.26;
    vec3 padCol = urTex.rgb * (vec3(0.86, 0.94, 0.80) + vec3(0.28, 0.30, 0.14) * leftSun);
    vec3 lotusCol = urTex.rgb * vec3(1.10, 0.96, 0.98);
    vec3 finalClusterCol = mix(padCol, lotusCol, isLotus);

    col = mix(col, finalClusterCol, urTex.a);
    if (urTex.a > 0.35) {
      matId = (isLotus > 0.40) ? MAT_LOTUS : MAT_LILYPAD;
    }
  }

  // 1 delicate drifting detached crimson-pink lotus petal gliding on calm water
  vec2 petalPos = vec2(0.538 + sin(t * 0.18 + 1.1) * 0.018, 0.586 + cos(t * 0.15 + 0.4) * 0.014);
  vec2 pd = vec2((uv.x - petalPos.x) * aspect, uv.y - petalPos.y);
  float pAng = 0.52 + sin(t * 0.26) * 0.22;
  vec2 rpd = mat2(cos(pAng), -sin(pAng), sin(pAng), cos(pAng)) * pd;
  float petalMask = smoothstep(0.0115, 0.0085, length(vec2(rpd.x * 0.85, rpd.y * 1.75)));
  if (petalMask > 0.05) {
    vec3 pRose = mix(vec3(0.84, 0.32, 0.48), vec3(0.96, 0.72, 0.80), smoothstep(-0.01, 0.01, rpd.x));
    col = mix(col, pRose, petalMask);
    if (petalMask > 0.35) matId = MAT_LOTUS;
  }

  // =========================================================================
  // 4. DELICATE, WIDELY-SPACED SLENDER WEEPING WILLOW TENDRILS (1-2 CELLS WIDE!)
  // Preserves deep emerald-teal water behind every strand — ZERO chunky green mass!
  // =========================================================================
  if (uv.y > 0.50) {
    vec2 willowEval = evalWillowTendrils(uv, cellUvX, t, 1.0);
    // Keep hero crimson lotus cleanly unobstructed & emerge smoothly from beneath top mossy arch
    float lotusClear = 1.0 - smoothstep(0.115, 0.055, length(vec2((uv.x - 0.728) * aspect, uv.y - 0.818)));
    float archMask = 1.0 - smoothstep(0.45, 0.85, topRim);
    float willowAlpha = willowEval.x * lotusClear * archMask;

    if (willowAlpha > 0.36) {
      // Keep cell background water-toned (only subtle 15% mossy warmth) so Pass 2 renders
      // crisp golden-chartreuse leaf glyphs floating cleanly over dark emerald-teal water!
      col = mix(col, vec3(0.15, 0.32, 0.15), 0.15 * willowAlpha);
      matId = MAT_WILLOW;
    }
  }

  outScene = vec4(clamp(col, 0.0, 1.0), matId);
}
`;

// ============================================================================
// PASS 2: RAZOR-SHARP DIRECTIONAL WOVEN DUAL-COLOR ASCII COMPOSITOR (< 0.25 ms!)
// ============================================================================
const ASCII_COMPOSITE_FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

uniform float u_cellPx;
uniform ivec2 u_gridSize;
uniform ivec2 u_sceneSize;
uniform float u_time;
uniform sampler2D u_sceneTex;
uniform sampler2D u_atlasTex;

out vec4 outColor;

const float ATLAS_COUNT_F = 32.0;

// Glyph atlas indices (0..31)
const float G_MIDDOT     = 1.0;
const float G_DOT        = 2.0;
const float G_COMMA      = 3.0;
const float G_COLON      = 4.0;
const float G_SEMI       = 5.0;
const float G_DASH       = 6.0;
const float G_TILDE      = 7.0;
const float G_EQ         = 8.0;
const float G_PLUS       = 9.0;
const float G_STAR       = 10.0;
const float G_HASH       = 11.0;
const float G_CROSS      = 12.0; // edge-to-edge box-drawing cross-hatch (lily pads!)
const float G_HBAR       = 13.0; // edge-to-edge horizontal bar
const float G_VBAR       = 14.0; // edge-to-edge vertical bar
const float G_LPAREN     = 15.0; // '('
const float G_RPAREN     = 16.0; // ')'
const float G_SLASH      = 17.0; // '/'
const float G_BSLASH     = 18.0; // '\\'
const float G_PIPE       = 19.0; // '|'
const float G_AT         = 20.0; // '@'
const float G_PERCENT    = 21.0; // '%'
const float G_X          = 23.0; // 'x'
const float G_V          = 25.0; // 'v'
const float G_CARET      = 26.0; // '^'
const float G_W          = 27.0; // 'w'
const float G_APOS       = 28.0; // apostrophe
const float G_GRAVE      = 29.0; // grave accent
const float G_FINE_CROSS = 30.0; // whisper-thin woven cross-hatch for sunlit caustics

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec4 fetchScene(ivec2 p) {
  return texelFetch(u_sceneTex, clamp(p, ivec2(0), u_sceneSize - ivec2(1)), 0);
}

void main() {
  vec2 cellF = gl_FragCoord.xy / u_cellPx;
  ivec2 cell = clamp(ivec2(floor(cellF)), ivec2(0), u_gridSize - ivec2(1));
  vec2 localUv = fract(cellF);
  float cellRand = hash12(vec2(cell));

  // 2x2 super-sampled box average from SCENE_FBO (2x cell resolution)
  ivec2 base = cell * 2;
  vec4 s00 = fetchScene(base + ivec2(0, 0));
  vec4 s10 = fetchScene(base + ivec2(1, 0));
  vec4 s01 = fetchScene(base + ivec2(0, 1));
  vec4 s11 = fetchScene(base + ivec2(1, 1));

  vec3 col = (s00.rgb + s10.rgb + s01.rgb + s11.rgb) * 0.25;
  float lum = luma(col);

  // Vote-aware material resolution so wispy 1/4-cell willow edges NEVER bloat into blocks!
  int willowVotes = int(s00.a > 0.87 && s00.a < 0.95)
                  + int(s10.a > 0.87 && s10.a < 0.95)
                  + int(s01.a > 0.87 && s01.a < 0.95)
                  + int(s11.a > 0.87 && s11.a < 0.95);
  int bankVotes   = int(s00.a > 0.95) + int(s10.a > 0.95) + int(s01.a > 0.95) + int(s11.a > 0.95);
  int lotusVotes  = int(s00.a > 0.77 && s00.a < 0.87)
                  + int(s10.a > 0.77 && s10.a < 0.87)
                  + int(s01.a > 0.77 && s01.a < 0.87)
                  + int(s11.a > 0.77 && s11.a < 0.87);
  int padVotes    = int(s00.a > 0.65 && s00.a < 0.77)
                  + int(s10.a > 0.65 && s10.a < 0.77)
                  + int(s01.a > 0.65 && s01.a < 0.77)
                  + int(s11.a > 0.65 && s11.a < 0.77);

  // Non-willow max material
  float m0 = (s00.a > 0.87 && s00.a < 0.95) ? 0.08 : s00.a;
  float m1 = (s10.a > 0.87 && s10.a < 0.95) ? 0.08 : s10.a;
  float m2 = (s01.a > 0.87 && s01.a < 0.95) ? 0.08 : s01.a;
  float m3 = (s11.a > 0.87 && s11.a < 0.95) ? 0.08 : s11.a;
  float mat = max(max(m0, m1), max(m2, m3));

  if (bankVotes >= 2) {
    mat = 0.99;
  } else if (willowVotes >= 2 && lotusVotes == 0) {
    mat = 0.91;
  } else if (lotusVotes >= 1) {
    mat = 0.82;
  } else if (padVotes >= 2 || (padVotes == 1 && col.g > col.r * 1.06 && col.g > col.b * 1.18)) {
    mat = 0.72;
  }

  // Fast cell-step Sobel edge gradient (gx, gy) on SCENE_FBO luminance
  float lL = luma(fetchScene(base + ivec2(-2,  0)).rgb);
  float lR = luma(fetchScene(base + ivec2( 3,  0)).rgb);
  float lD = luma(fetchScene(base + ivec2( 0, -2)).rgb);
  float lU = luma(fetchScene(base + ivec2( 0,  3)).rgb);
  float gx = lR - lL;
  float gy = lU - lD;
  float edgeMag = length(vec2(gx, gy));

  // Tangent direction along painted edges: (-gy, gx)
  float tx = -gy;
  float ty =  gx;
  float atx = abs(tx);
  float aty = abs(ty);

  vec3 bgCol = col;
  vec3 fgCol = col * 1.42 + vec3(0.018, 0.046, 0.048);
  float glyphIdx = G_MIDDOT;
  float gridWeave = 0.76;

  if (mat > 0.95) {
    // -----------------------------------------------------------------------
    // PERIMETER WET RIVER STONES, MOSSY BOULDERS, ARCHING FERNS & REEDS (MAT_BANK = 0.99)
    // Material-aware split: cool weathered wet slate stones vs lush emerald moss & ferns
    // -----------------------------------------------------------------------
    float greenChroma = col.g - max(col.r, col.b) * 0.97;
    float warmChroma = col.r - col.b;
    float isStone = smoothstep(0.042, 0.006, greenChroma) * smoothstep(0.10, 0.015, warmChroma);

    if (isStone > 0.45) {
      // Weathered wet slate river rocks & boulder facets (cool stone highlights, deep dark crevices)
      bgCol = col * 0.78;
      fgCol = min(col * 1.38 + vec3(0.032, 0.040, 0.044), vec3(0.92, 0.96, 0.97));
      gridWeave = 0.80;

      if (edgeMag > 0.068) {
        if (aty > atx * 1.70)      glyphIdx = G_PIPE;
        else if (atx > aty * 1.70) glyphIdx = (cellRand > 0.48) ? G_DASH : G_TILDE;
        else                       glyphIdx = (tx * ty > 0.0) ? G_SLASH : G_BSLASH;
      } else if (lum > 0.34) {
        if (cellRand < 0.32)       glyphIdx = G_HASH;
        else if (cellRand < 0.62)  glyphIdx = G_PERCENT;
        else if (cellRand < 0.84)  glyphIdx = G_EQ;
        else                       glyphIdx = G_PLUS;
      } else if (lum > 0.17) {
        if (cellRand < 0.30)       glyphIdx = G_EQ;
        else if (cellRand < 0.56)  glyphIdx = G_COLON;
        else if (cellRand < 0.78)  glyphIdx = G_TILDE;
        else                       glyphIdx = G_DASH;
      } else {
        glyphIdx = (cellRand < 0.50) ? G_COLON : G_MIDDOT;
      }
    } else {
      // Emerald moss cushions, arching ferns, sedge tufts & gnarled roots
      bgCol = col * 0.72;
      fgCol = min(col * 1.44 + vec3(0.024, 0.046, 0.016), vec3(1.0));
      gridWeave = 0.82;

      if (edgeMag > 0.085) {
        if (aty > atx * 1.75)      glyphIdx = G_PIPE;
        else if (atx > aty * 1.75) glyphIdx = (cellRand > 0.5) ? G_DASH : G_TILDE;
        else                       glyphIdx = (tx * ty > 0.0) ? G_SLASH : G_BSLASH;
      } else if (lum > 0.40) {
        glyphIdx = (cellRand < 0.30) ? G_STAR : ((cellRand < 0.62) ? G_V : G_CARET);
      } else {
        if (cellRand < 0.24)      glyphIdx = G_V;
        else if (cellRand < 0.46) glyphIdx = G_CARET;
        else if (cellRand < 0.62) glyphIdx = G_W;
        else if (cellRand < 0.76) glyphIdx = G_SEMI;
        else if (cellRand < 0.88) glyphIdx = G_SLASH;
        else                      glyphIdx = G_BSLASH;
      }
    }
  } else if (mat > 0.86) {
    // -----------------------------------------------------------------------
    // SLENDER GOLDEN-CHARTREUSE WEEPING WILLOW TENDRILS (MAT_WILLOW = 0.91)
    // Water-tinted bg preserves dark emerald-teal water behind every 1-2 cell strand!
    // -----------------------------------------------------------------------
    bgCol = col * 0.88;
    fgCol = mix(vec3(0.68, 0.90, 0.24), vec3(0.97, 0.99, 0.50), clamp(lum * 1.15 + 0.30, 0.0, 1.0));
    gridWeave = 0.74;

    // Continuous botanical hanging leaf cadence (no weak dotted rain gaps!)
    float leafPick = fract(cellRand + float(cell.y) * 0.37);
    if (leafPick < 0.34)      glyphIdx = G_PIPE;
    else if (leafPick < 0.58) glyphIdx = G_SLASH;
    else if (leafPick < 0.82) glyphIdx = G_BSLASH;
    else if (leafPick < 0.93) glyphIdx = G_V;
    else                      glyphIdx = G_SEMI;
  } else if (mat > 0.77) {
    // -----------------------------------------------------------------------
    // CRIMSON-ROSE & GOLD LOTUS BLOSSOMS + DRIFTING PETAL (MAT_LOTUS = 0.82)
    // -----------------------------------------------------------------------
    bgCol = col * 0.72;
    fgCol = min(col * 1.36 + vec3(0.06, 0.03, 0.03), vec3(1.0));
    gridWeave = 0.80;

    if (lum > 0.60)      glyphIdx = (cellRand > 0.45) ? G_STAR : G_AT;
    else if (lum > 0.40) glyphIdx = (cellRand > 0.50) ? G_HASH : G_PERCENT;
    else if (lum > 0.24) glyphIdx = (cellRand > 0.50) ? G_AT : G_PLUS;
    else                 glyphIdx = G_X;
  } else if (mat > 0.65) {
    // -----------------------------------------------------------------------
    // SIGNATURE WOVEN LILY PADS (MAT_LILYPAD = 0.72)
    // Crisp unbroken dark-emerald box-drawing cross-hatch over lush painted bg!
    // -----------------------------------------------------------------------
    bgCol = col * 1.02;
    fgCol = col * mix(0.36, 0.48, clamp(lum * 1.35, 0.0, 1.0));
    gridWeave = 0.22;
    glyphIdx = G_CROSS;
    if (edgeMag > 0.20) {
      if (aty > atx * 1.8)      glyphIdx = G_VBAR;
      else if (atx > aty * 1.8) glyphIdx = G_HBAR;
    }
  } else if (mat > 0.53) {
    // -----------------------------------------------------------------------
    // TRANSLUCENT GOSSAMER KOI FINS (MAT_KOI_FIN = 0.58)
    // -----------------------------------------------------------------------
    bgCol = col * 0.82;
    fgCol = min(col * 1.32 + vec3(0.05, 0.07, 0.07), vec3(1.0));
    gridWeave = 0.74;

    if (edgeMag > 0.055) {
      if (aty > atx * 1.6)      glyphIdx = G_PIPE;
      else if (atx > aty * 1.6) glyphIdx = G_DASH;
      else                      glyphIdx = (tx * ty > 0.0) ? G_SLASH : G_BSLASH;
    } else {
      glyphIdx = (lum > 0.34) ? G_COLON : G_MIDDOT;
    }
  } else if (mat > 0.40) {
    // -----------------------------------------------------------------------
    // SUBMERGED LIVING KOI BODIES (MAT_KOI_BODY = 0.48)
    // -----------------------------------------------------------------------
    bgCol = col * 0.80;
    fgCol = min(col * 1.30 + vec3(0.045, 0.040, 0.035), vec3(1.0));
    gridWeave = 0.78;

    if (lum > 0.64)      glyphIdx = (cellRand > 0.45) ? G_AT : G_HASH;
    else if (lum > 0.48) glyphIdx = (cellRand > 0.50) ? G_HASH : G_PERCENT;
    else if (lum > 0.34) glyphIdx = (cellRand > 0.50) ? G_X : G_EQ;
    else if (lum > 0.22) glyphIdx = G_PLUS;
    else                 glyphIdx = G_COLON;
  } else if (mat > 0.15) {
    // -----------------------------------------------------------------------
    // SMOOTH VELVETY SUNLIT EMERALD-TURQUOISE CAUSTIC POOLS (MAT_CAUSTIC = 0.22)
    // Calm dappled light pools with zero popping white dot/bubble bursts
    // -----------------------------------------------------------------------
    bgCol = col * 0.93;
    fgCol = min(col * 1.38 + vec3(0.04, 0.085, 0.085), vec3(0.76, 0.91, 0.89));
    gridWeave = 0.74;

    if (lum > 0.56)      glyphIdx = (cellRand > 0.45) ? G_PLUS : G_FINE_CROSS;
    else if (lum > 0.38) glyphIdx = (cellRand > 0.42) ? G_FINE_CROSS : G_COLON;
    else                 glyphIdx = (cellRand > 0.45) ? G_COLON : G_MIDDOT;
  } else {
    // -----------------------------------------------------------------------
    // DEEP VELVETY EMERALD-TEAL POND WATER (MAT_WATER = 0.08)
    // -----------------------------------------------------------------------
    bgCol = col * 0.94;
    fgCol = col * 1.44 + vec3(0.016, 0.048, 0.050);
    gridWeave = 0.76;

    if (edgeMag > 0.075) {
      if (atx > aty * 1.4)      glyphIdx = (cellRand > 0.5) ? G_TILDE : G_DASH;
      else if (aty > atx * 1.4) glyphIdx = (gx > 0.0) ? G_RPAREN : G_LPAREN;
      else                      glyphIdx = (tx * ty > 0.0) ? G_SLASH : G_BSLASH;
    } else {
      float pick = fract(cellRand + lum * 2.5);
      if (pick < 0.28)      glyphIdx = G_MIDDOT;
      else if (pick < 0.48) glyphIdx = G_DOT;
      else if (pick < 0.66) glyphIdx = G_COLON;
      else if (pick < 0.80) glyphIdx = G_DASH;
      else if (pick < 0.91) glyphIdx = G_COMMA;
      else                  glyphIdx = G_SEMI;
    }
  }

  // Sample crisp 32-glyph 1:1 square atlas with razor-sharp contrast
  float pad = 0.015;
  vec2 atlasUv = vec2(
    (glyphIdx + mix(pad, 1.0 - pad, localUv.x)) / ATLAS_COUNT_F,
    mix(pad, 1.0 - pad, 1.0 - localUv.y)
  );
  float glyphAlpha = smoothstep(0.11, 0.54, texture(u_atlasTex, atlasUv).a);

  vec3 finalCol = mix(bgCol, fgCol, glyphAlpha);

  // Subtle woven micro-grid framing separating crisp square ASCII cells
  vec2 pixInCell = localUv * u_cellPx;
  float edgeX = smoothstep(0.0, 1.05, pixInCell.x) * smoothstep(0.0, 1.05, u_cellPx - pixInCell.x);
  float edgeY = smoothstep(0.0, 1.05, pixInCell.y) * smoothstep(0.0, 1.05, u_cellPx - pixInCell.y);
  float weaveDarken = mix(1.0, 0.78, gridWeave);
  finalCol *= mix(weaveDarken, 1.0, edgeX * edgeY);

  outColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}
`;

interface KoiPathSpec {
  baseX: number;
  baseY: number;
  ampX: number;
  ampY: number;
  freqX: number;
  freqY: number;
  phaseX: number;
  phaseY: number;
  length: number;
  depthVeil: number;
  spriteId: number; // 0 = Kohaku, 1 = Tangerine, 2 = Asagi
  swimFreq: number;
  swimAmp: number;
  tintMode: number; // 0 = natural, 1 = deep warm copper-amber
  widthScale: number;
  baseCurve: number;
}

// 6 Plump Living Koi calibrated 1:1 to reference placement, spacing & species
const KOI_SPECS: readonly KoiPathSpec[] = [
  // 0: Hero Center-Left Kohaku — pearl-white & bold vermilion saddles
  {
    baseX: 0.432,
    baseY: 0.415,
    ampX: 0.062,
    ampY: 0.105,
    freqX: 0.135,
    freqY: 0.135,
    phaseX: 2.95,
    phaseY: 0.05,
    length: 0.285,
    depthVeil: 0.04,
    spriteId: 0,
    swimFreq: 2.9,
    swimAmp: 0.054,
    tintMode: 0,
    widthScale: 1.18,
    baseCurve: 0.22,
  },
  // 1: Lower-Left Curving Tangerine/Kohaku — vibrant fiery orange & ivory
  {
    baseX: 0.222,
    baseY: 0.422,
    ampX: 0.066,
    ampY: 0.072,
    freqX: 0.155,
    freqY: 0.155,
    phaseX: -2.28,
    phaseY: 2.38,
    length: 0.246,
    depthVeil: 0.05,
    spriteId: 1,
    swimFreq: 3.4,
    swimAmp: 0.058,
    tintMode: 0,
    widthScale: 1.16,
    baseCurve: 0.40,
  },
  // 2: Right-Side Curving Tangerine/Kohaku — sweeping gracefully down-left
  {
    baseX: 0.788,
    baseY: 0.472,
    ampX: 0.056,
    ampY: 0.090,
    freqX: 0.145,
    freqY: 0.145,
    phaseX: 0.62,
    phaseY: 2.65,
    length: 0.242,
    depthVeil: 0.05,
    spriteId: 1,
    swimFreq: 3.3,
    swimAmp: 0.056,
    tintMode: 0,
    widthScale: 1.16,
    baseCurve: -0.38,
  },
  // 3: Center-Right Deeper Silver-Slate Asagi / Ghost Koi
  {
    baseX: 0.588,
    baseY: 0.388,
    ampX: 0.098,
    ampY: 0.034,
    freqX: 0.145,
    freqY: 0.145,
    phaseX: 1.48,
    phaseY: 1.50,
    length: 0.200,
    depthVeil: 0.22,
    spriteId: 2,
    swimFreq: 3.7,
    swimAmp: 0.060,
    tintMode: 0,
    widthScale: 1.14,
    baseCurve: -0.26,
  },
  // 4: Upper-Left Deeper Copper-Amber Koi
  {
    baseX: 0.188,
    baseY: 0.642,
    ampX: 0.052,
    ampY: 0.048,
    freqX: 0.125,
    freqY: 0.125,
    phaseX: -2.42,
    phaseY: -0.10,
    length: 0.184,
    depthVeil: 0.42,
    spriteId: 1,
    swimFreq: 3.1,
    swimAmp: 0.052,
    tintMode: 1,
    widthScale: 1.12,
    baseCurve: -0.28,
  },
  // 5: Upper-Right Deeper Copper-Amber Koi
  {
    baseX: 0.844,
    baseY: 0.668,
    ampX: 0.048,
    ampY: 0.052,
    freqX: 0.135,
    freqY: 0.135,
    phaseX: -2.35,
    phaseY: 2.70,
    length: 0.186,
    depthVeil: 0.42,
    spriteId: 1,
    swimFreq: 3.2,
    swimAmp: 0.052,
    tintMode: 1,
    widthScale: 1.10,
    baseCurve: 0.24,
  },
];

const ASSET_MANIFEST: readonly {
  unit: number;
  url: string;
  fallback: [number, number, number, number];
}[] = [
  { unit: 0, url: "/koi-pond/pond-basin.webp", fallback: [7, 36, 40, 255] },
  { unit: 1, url: "/koi-pond/koi-kohaku.webp", fallback: [0, 0, 0, 0] },
  { unit: 2, url: "/koi-pond/koi-tangerine.webp", fallback: [0, 0, 0, 0] },
  { unit: 3, url: "/koi-pond/koi-asagi.webp", fallback: [0, 0, 0, 0] },
  { unit: 4, url: "/koi-pond/lily-lotus-cluster.webp", fallback: [0, 0, 0, 0] },
  { unit: 5, url: "/koi-pond/lily-pair.webp", fallback: [0, 0, 0, 0] },
];

function evalKoiPosition(spec: KoiPathSpec, t: number): [number, number] {
  const x = spec.baseX + spec.ampX * Math.cos(t * spec.freqX + spec.phaseX);
  const y = spec.baseY + spec.ampY * Math.sin(t * spec.freqY + spec.phaseY);
  return [x, y];
}

function createWovenGlyphAtlas(): OffscreenCanvas | HTMLCanvasElement {
  const S = GLYPH_TILE_PX;
  let atlas: OffscreenCanvas | HTMLCanvasElement;
  if (typeof OffscreenCanvas !== "undefined") {
    atlas = new OffscreenCanvas(ATLAS_COUNT * S, S);
  } else {
    const el = document.createElement("canvas");
    el.width = ATLAS_COUNT * S;
    el.height = S;
    atlas = el;
  }

  const ctx = atlas.getContext("2d") as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null;
  if (!ctx) return atlas;

  ctx.clearRect(0, 0, atlas.width, atlas.height);
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font =
    '700 24px "Cascadia Mono", "JetBrains Mono", "Consolas", "SF Mono", "Menlo", monospace';

  const drawText = (idx: number, ch: string, yOffset = 0.53) => {
    ctx.fillText(ch, idx * S + S * 0.5, S * yOffset);
  };

  // 1: balanced centered middot
  ctx.beginPath();
  ctx.arc(1 * S + S * 0.5, S * 0.5, 3.0, 0, Math.PI * 2);
  ctx.fill();

  drawText(2, ".", 0.56);
  drawText(3, ",", 0.54);
  drawText(4, ":", 0.51);
  drawText(5, ";", 0.51);
  drawText(6, "-", 0.51);
  drawText(7, "~", 0.52);
  drawText(8, "=", 0.52);

  // 9: crisp centered '+'
  ctx.fillRect(9 * S + 5, S * 0.5 - 2.1, S - 10, 4.2);
  ctx.fillRect(9 * S + S * 0.5 - 2.1, 5, 4.2, S - 10);

  drawText(10, "*", 0.56);
  drawText(11, "#", 0.53);

  // 12: SIGNATURE EDGE-TO-EDGE BOX-DRAWING '┼' (seamless lily-pad woven cross-hatch!)
  ctx.fillRect(12 * S, S * 0.5 - 2.1, S, 4.2);
  ctx.fillRect(12 * S + S * 0.5 - 2.1, 0, 4.2, S);

  // 13: Edge-to-edge '─'
  ctx.fillRect(13 * S, S * 0.5 - 2.1, S, 4.2);

  // 14: Edge-to-edge '│'
  ctx.fillRect(14 * S + S * 0.5 - 2.1, 0, 4.2, S);

  drawText(15, "(", 0.51);
  drawText(16, ")", 0.51);
  drawText(17, "/", 0.52);
  drawText(18, "\\", 0.52);
  drawText(19, "|", 0.51);
  drawText(20, "@", 0.51);
  drawText(21, "%", 0.53);
  drawText(22, "o", 0.53);
  drawText(23, "x", 0.53);
  drawText(24, "&", 0.52);
  drawText(25, "v", 0.53);
  drawText(26, "^", 0.56);
  drawText(27, "w", 0.53);
  drawText(28, "'", 0.52);
  drawText(29, "`", 0.54);

  // 30: Whisper-thin edge-to-edge woven cross-hatch for sunlit caustics
  ctx.fillRect(30 * S, S * 0.5 - 1.4, S, 2.8);
  ctx.fillRect(30 * S + S * 0.5 - 1.4, 0, 2.8, S);

  // 31: Crisp 4-point specular sun-glint star
  const cx = 31 * S + S * 0.5;
  const cy = S * 0.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 13);
  ctx.lineTo(cx + 3.5, cy - 3.5);
  ctx.lineTo(cx + 13, cy);
  ctx.lineTo(cx + 3.5, cy + 3.5);
  ctx.lineTo(cx, cy + 13);
  ctx.lineTo(cx - 3.5, cy + 3.5);
  ctx.lineTo(cx - 13, cy);
  ctx.lineTo(cx - 3.5, cy - 3.5);
  ctx.closePath();
  ctx.fill();

  return atlas;
}

/** `KHR_parallel_shader_compile`: compile and link on driver threads; completion is polled, never waited for. */
interface ParallelCompileExt {
  readonly COMPLETION_STATUS_KHR: number;
}

/** Shaders and program handed to the driver; nothing has been read back yet. */
interface PendingProgram {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
  label: string;
}

/**
 * Starts compiling and linking. No status is read here (a status query makes the
 * call wait for the driver); `isProgramComplete` polls, `finishProgram` reads the result.
 */
function startProgram(
  gl: WebGL2RenderingContext,
  vsSrc: string,
  fsSrc: string,
  label: string
): PendingProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  return { program, vs, fs, label };
}

function isProgramComplete(
  gl: WebGL2RenderingContext,
  p: PendingProgram,
  ext: ParallelCompileExt | null
): boolean {
  return !ext || gl.getProgramParameter(p.program, ext.COMPLETION_STATUS_KHR) === true;
}

/** Reads the link result. Null on success; otherwise the error text (logged), with everything deleted. */
function finishProgram(gl: WebGL2RenderingContext, p: PendingProgram): string | null {
  const ok = gl.getProgramParameter(p.program, gl.LINK_STATUS) === true;
  let error: string | null = null;
  if (!ok) {
    const vsLog = gl.getShaderInfoLog(p.vs) ?? "";
    const fsLog = gl.getShaderInfoLog(p.fs) ?? "";
    const programLog = gl.getProgramInfoLog(p.program) ?? "";
    error = `${p.label} link failed: ${[vsLog, fsLog, programLog].filter(Boolean).join(" | ") || "no log"}`;
    console.error(`AsciiKoiPond ${error}`);
    gl.deleteProgram(p.program);
  }
  gl.deleteShader(p.vs);
  gl.deleteShader(p.fs);
  return error;
}

function createPlaceholderTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  rgba: [number, number, number, number]
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array(rgba)
  );
  return tex;
}

type PendingTextureUpload =
  | { unit: number; kind: "bitmap"; bitmap: ImageBitmap }
  | { unit: number; kind: "image"; image: HTMLImageElement };

export interface AsciiKoiPondEngineOptions {
  origin: string;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  active: boolean;
  gpuTier?: GpuTier;
  /** Revealed rows at start; default "all". */
  revealPx?: KoiRevealPx;
  /** `?scissorProbe=1`: unrevealed rows are painted magenta. */
  scissorProbe?: boolean;
  /** `?noParallelCompile=1`: the extension is not used (test switch). */
  noParallelCompile?: boolean;
  /** Frame registry hooks (P0-03); absent unless `?perf`. */
  loopProbe?: LoopProbeFactory;
  task?: (id: string, ms: number) => void;
  /**
   * Called once: the one-time GPU work is finished (programs linked, the six
   * textures uploaded, a real draw submitted and forced to completion), or it
   * never will be (no context, link error, context lost).
   */
  onWarm?: (result: WarmResult) => void;
}

/**
 * Self-contained WebGL2 ASCII Koi Pond engine.
 * Runs inside the dedicated OffscreenCanvas worker (primary path) or on an
 * HTMLCanvasElement on the main thread when OffscreenCanvas is unsupported.
 */
export class AsciiKoiPondEngine {
  private readonly canvas: OffscreenCanvas | HTMLCanvasElement;
  private readonly origin: string;
  private gl: WebGL2RenderingContext | null = null;
  /** Set only once both programs have linked (the loop and every draw wait for them). */
  private sceneProgram: WebGLProgram | null = null;
  private compProgram: WebGLProgram | null = null;
  private pendingPrograms: PendingProgram[] | null = null;
  private parallelCompile: ParallelCompileExt | null = null;
  private programPollTimer: ReturnType<typeof setTimeout> | null = null;
  private warmReported = false;
  private readonly onWarm: ((result: WarmResult) => void) | null;
  private readonly warmPixel = new Uint8Array(4);
  private vao: WebGLVertexArrayObject | null = null;
  private assetTextures: (WebGLTexture | null)[] = [];
  private atlasTex: WebGLTexture | null = null;
  private sceneTex: WebGLTexture | null = null;
  private sceneFbo: WebGLFramebuffer | null = null;

  private locSceneSize: WebGLUniformLocation | null = null;
  private locViewportSize: WebGLUniformLocation | null = null;
  private locTime: WebGLUniformLocation | null = null;
  private locMouse: WebGLUniformLocation | null = null;
  private locMouseEnergy: WebGLUniformLocation | null = null;
  private locKoiPos: WebGLUniformLocation | null = null;
  private locKoiDir: WebGLUniformLocation | null = null;
  private locKoiStyle: WebGLUniformLocation | null = null;
  private locCompCellPx: WebGLUniformLocation | null = null;
  private locCompGridSize: WebGLUniformLocation | null = null;
  private locCompSceneSize: WebGLUniformLocation | null = null;
  private locCompTime: WebGLUniformLocation | null = null;

  // Pre-allocated flat Float32Arrays (zero per-frame GC allocations)
  private readonly koiPosData = new Float32Array(6 * 4);
  private readonly koiDirData = new Float32Array(6 * 4);
  private readonly koiStyleData = new Float32Array(6 * 4);

  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;
  private gpuTier: GpuTier = "high";
  private widthPx = 1;
  private heightPx = 1;
  private cellPx = 8;
  private cols = 0;
  private rows = 0;
  private sceneW = 2;
  private sceneH = 2;

  private mouseX = 0.5;
  private mouseY = 0.5;
  private mouseEnergy = 0;

  private active = false;
  /** CSS px the wave has revealed from the canvas bottom (0 = nothing, so no loop), or "all". */
  private revealPx: KoiRevealPx = "all";
  private readonly scissorProbe: boolean;
  private disposed = false;
  private contextLost = false;
  private hasRenderedOnce = false;
  private elapsed = 0;
  private lastNow = 0;
  private rafId = 0;
  private idleUploadTimer: ReturnType<typeof setTimeout> | null = null;
  private uploadGeneration = 0;
  private settledLoads = 0;
  private pendingUploads: PendingTextureUpload[] = [];
  private readonly probe: LoopProbe;
  private readonly task: ((id: string, ms: number) => void) | null;
  /** `?only=koi&null=1` (P0-05): clear to `NULL_FILL` at the same cadence. */
  private readonly nullFill = layerNull("koi");

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.stopLoop();
    this.clearIdleUploadTimer();
    this.clearProgramPoll();
    this.flushPendingUploads();
    // Before the first warm draw nothing will ever finish: let the loader go on and log it.
    this.reportWarm({ ok: false, reason: "WebGL context lost" });
  };

  private readonly onContextRestored = () => {
    if (this.disposed) return;
    this.contextLost = false;
    this.cols = 0;
    this.rows = 0;
    if (this.initGLResources()) {
      this.applyResize();
      this.startAssetLoads();
      if (this.isLooping()) {
        this.startLoop();
      }
    }
  };

  private readonly onFrame = (now: number) => {
    const t0 = this.probe.begin();
    this.rafId = 0;
    if (this.disposed || !this.isLooping() || this.contextLost) {
      this.probe.setActive(false);
      this.probe.end(t0, false);
      return;
    }

    const minInterval =
      this.gpuTier === "software" ? 66 : this.gpuTier === "low" ? 32 : 15.5;
    if (this.lastNow > 0 && now - this.lastNow < minInterval) {
      this.rafId = self.requestAnimationFrame(this.onFrame);
      this.probe.end(t0, false);
      return;
    }

    // Stagger at most 1 decoded texture upload per frame
    this.drainOneUpload();

    const dt = frameDt(
      this.lastNow > 0
        ? Math.min(Math.max((now - this.lastNow) * 0.001, 0), 0.068)
        : 0.016
    );
    this.lastNow = now;
    this.renderPass(dt, this.revealRows());

    this.rafId = self.requestAnimationFrame(this.onFrame);
    this.probe.end(t0, true);
  };

  constructor(
    canvas: OffscreenCanvas | HTMLCanvasElement,
    options: AsciiKoiPondEngineOptions
  ) {
    this.canvas = canvas;
    this.origin = options.origin;
    this.gpuTier = options.gpuTier ?? "high";
    this.cssWidth = Math.max(1, Math.round(options.cssWidth || 1));
    this.cssHeight = Math.max(1, Math.round(options.cssHeight || 1));
    this.dpr = Math.min(options.dpr || 1, getKoiDprCap(this.gpuTier));
    this.active = options.active;
    this.revealPx = options.revealPx ?? "all";
    this.scissorProbe = options.scissorProbe === true;
    this.probe = options.loopProbe
      ? options.loopProbe({ id: "koi:frame", layer: "koi" })
      : NOOP_PROBE;
    this.task = options.task ?? null;
    this.onWarm = options.onWarm ?? null;

    for (let i = 0; i < 6; i++) {
      const s = KOI_SPECS[i];
      this.koiStyleData[i * 4 + 0] = s.spriteId;
      this.koiStyleData[i * 4 + 1] = s.swimAmp;
      this.koiStyleData[i * 4 + 2] = s.tintMode;
      this.koiStyleData[i * 4 + 3] = s.widthScale;
    }

    canvas.addEventListener("webglcontextlost", this.onContextLost);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored);

    if (options.noParallelCompile) hideParallelCompileOn(canvas);
    this.gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    }) as WebGL2RenderingContext | null;

    if (!this.gl) {
      this.reportWarm({ ok: false, reason: "no WebGL2 context" });
      return;
    }
    const detected = detectGpuTierFromContext(this.gl);
    if (
      detected === "software" ||
      (detected === "low" && this.gpuTier === "high")
    ) {
      this.gpuTier = detected;
      this.dpr = Math.min(options.dpr || 1, getKoiDprCap(this.gpuTier));
    }
    if (!this.initGLResources()) {
      this.reportWarm({ ok: false, reason: "shader program could not be created" });
      return;
    }

    this.applyResize();
    this.startAssetLoads();

    if (this.isLooping()) {
      this.startLoop();
    }
  }

  private initGLResources(): boolean {
    const gl = this.gl;
    if (!gl || this.contextLost) return false;

    // Both programs are handed to the driver now and polled for completion
    // (`awaitPrograms`); nothing below needs them linked, and `sceneProgram` /
    // `compProgram` stay null (no loop, no draw) until `completePrograms`.
    this.sceneProgram = null;
    this.compProgram = null;
    this.clearProgramPoll();
    this.parallelCompile = gl.getExtension(
      "KHR_parallel_shader_compile"
    ) as ParallelCompileExt | null;
    const sceneStart = startProgram(gl, VERTEX_SHADER_SRC, SCENE_FRAGMENT_SHADER_SRC, "scene");
    const compStart = startProgram(
      gl,
      VERTEX_SHADER_SRC,
      ASCII_COMPOSITE_FRAGMENT_SHADER_SRC,
      "composite"
    );
    if (!sceneStart || !compStart) {
      for (const p of [sceneStart, compStart]) {
        if (!p) continue;
        gl.deleteProgram(p.program);
        gl.deleteShader(p.vs);
        gl.deleteShader(p.fs);
      }
      return false;
    }
    this.pendingPrograms = [sceneStart, compStart];

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    // Texture units 0..5: 6 painted Studio-Ghibli pond assets (placeholders until decoded)
    this.assetTextures = ASSET_MANIFEST.map((a) =>
      createPlaceholderTexture(gl, a.unit, a.fallback)
    );

    // Texture unit 7: 32-glyph 1:1 square woven ASCII atlas
    const atlasCanvas = createWovenGlyphAtlas();
    this.atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);

    // Texture unit 8: SCENE_FBO color + material ID target (2x cell resolution, NEAREST)
    this.sceneTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    this.sceneFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.sceneTex,
      0
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.awaitPrograms();
    return true;
  }

  private clearProgramPoll(): void {
    if (this.programPollTimer !== null) {
      clearTimeout(this.programPollTimer);
      this.programPollTimer = null;
    }
  }

  /**
   * Waits for both programs to finish linking, without blocking the worker when
   * `KHR_parallel_shader_compile` exists (polled every few ms); without it the
   * first status read waits, as it always did.
   */
  private awaitPrograms(): void {
    const gl = this.gl;
    const pending = this.pendingPrograms;
    if (!gl || !pending || this.disposed || this.contextLost) return;
    if (!pending.every((p) => isProgramComplete(gl, p, this.parallelCompile))) {
      this.programPollTimer = setTimeout(() => {
        this.programPollTimer = null;
        this.awaitPrograms();
      }, 2);
      return;
    }
    this.pendingPrograms = null;
    this.completePrograms(pending);
  }

  /** Both programs have finished linking: read the result, cache locations, start drawing. */
  private completePrograms(pending: PendingProgram[]): void {
    const gl = this.gl;
    if (!gl || this.disposed || this.contextLost) return;
    const errors = pending.map((p) => finishProgram(gl, p));
    if (errors.some((e) => e !== null)) {
      for (const [i, p] of pending.entries()) if (errors[i] === null) gl.deleteProgram(p.program);
      this.reportWarm({ ok: false, reason: errors.filter(Boolean).join("; ") });
      return;
    }
    const sceneProgram = pending[0].program;
    const compProgram = pending[1].program;
    this.sceneProgram = sceneProgram;
    this.compProgram = compProgram;

    // Cache uniform locations
    this.locSceneSize = gl.getUniformLocation(sceneProgram, "u_sceneSize");
    this.locViewportSize = gl.getUniformLocation(sceneProgram, "u_viewportSize");
    this.locTime = gl.getUniformLocation(sceneProgram, "u_time");
    this.locMouse = gl.getUniformLocation(sceneProgram, "u_mouse");
    this.locMouseEnergy = gl.getUniformLocation(sceneProgram, "u_mouseEnergy");
    this.locKoiPos = gl.getUniformLocation(sceneProgram, "u_koiPos");
    this.locKoiDir = gl.getUniformLocation(sceneProgram, "u_koiDir");
    this.locKoiStyle = gl.getUniformLocation(sceneProgram, "u_koiStyle");

    gl.useProgram(sceneProgram);
    gl.uniform1i(gl.getUniformLocation(sceneProgram, "u_basinTex"), 0);
    gl.uniform1i(gl.getUniformLocation(sceneProgram, "u_koiKohakuTex"), 1);
    gl.uniform1i(gl.getUniformLocation(sceneProgram, "u_koiTangerineTex"), 2);
    gl.uniform1i(gl.getUniformLocation(sceneProgram, "u_koiAsagiTex"), 3);
    gl.uniform1i(gl.getUniformLocation(sceneProgram, "u_lotusClusterTex"), 4);
    gl.uniform1i(gl.getUniformLocation(sceneProgram, "u_lilyPairTex"), 5);
    gl.uniform1i(gl.getUniformLocation(sceneProgram, "u_willowStrands"), WILLOW_STRANDS);

    this.locCompCellPx = gl.getUniformLocation(compProgram, "u_cellPx");
    this.locCompGridSize = gl.getUniformLocation(compProgram, "u_gridSize");
    this.locCompSceneSize = gl.getUniformLocation(compProgram, "u_sceneSize");
    this.locCompTime = gl.getUniformLocation(compProgram, "u_time");

    gl.useProgram(compProgram);
    gl.uniform1i(gl.getUniformLocation(compProgram, "u_atlasTex"), 7);
    gl.uniform1i(gl.getUniformLocation(compProgram, "u_sceneTex"), 8);

    if (this.isLooping()) {
      this.startLoop();
    } else if (this.pendingUploads.length === 0 && this.settledLoads >= ASSET_MANIFEST.length) {
      // Everything else arrived while the programs linked: the warm-up frame is due now.
      this.renderPass(0);
    }
  }

  private resolveUrl(path: string): string {
    if (!this.origin) return path;
    return `${this.origin}${path}`;
  }

  private startAssetLoads(): void {
    this.uploadGeneration += 1;
    const gen = this.uploadGeneration;
    this.settledLoads = 0;
    this.flushPendingUploads();

    const canBitmapDecode = typeof createImageBitmap === "function";

    for (const asset of ASSET_MANIFEST) {
      const fullUrl = this.resolveUrl(asset.url);

      if (canBitmapDecode) {
        fetch(fullUrl)
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
          })
          .then((blob) =>
            createImageBitmap(blob, {
              imageOrientation: "flipY",
              premultiplyAlpha: "none",
            })
          )
          .then((bitmap) => {
            if (this.disposed || this.contextLost || gen !== this.uploadGeneration) {
              bitmap.close();
              return;
            }
            const item: PendingTextureUpload = {
              unit: asset.unit,
              kind: "bitmap",
              bitmap,
            };
            // Prioritize pond-basin (unit 0) so base water & stones appear first
            if (asset.unit === 0) {
              this.pendingUploads.unshift(item);
            } else {
              this.pendingUploads.push(item);
            }
            if (!this.isLooping()) {
              this.scheduleIdleUploadDrain();
            }
          })
          .catch(() => {
            // Retain clean placeholder texture on transient network failure
            if (gen === this.uploadGeneration && !this.disposed) {
              this.settledLoads += 1;
              if (
                !this.isLooping() &&
                this.pendingUploads.length === 0 &&
                this.settledLoads >= ASSET_MANIFEST.length
              ) {
                this.renderPass(0);
              }
            }
          });
      } else if (typeof Image !== "undefined") {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          if (this.disposed || this.contextLost || gen !== this.uploadGeneration) {
            return;
          }
          const item: PendingTextureUpload = {
            unit: asset.unit,
            kind: "image",
            image: img,
          };
          if (asset.unit === 0) {
            this.pendingUploads.unshift(item);
          } else {
            this.pendingUploads.push(item);
          }
          if (!this.isLooping()) {
            this.scheduleIdleUploadDrain();
          }
        };
        img.onerror = () => {
          if (gen === this.uploadGeneration && !this.disposed) {
            this.settledLoads += 1;
            if (
              !this.isLooping() &&
              this.pendingUploads.length === 0 &&
              this.settledLoads >= ASSET_MANIFEST.length
            ) {
              this.renderPass(0);
            }
          }
        };
        img.src = fullUrl;
      }
    }
  }

  private clearIdleUploadTimer(): void {
    if (this.idleUploadTimer !== null) {
      clearTimeout(this.idleUploadTimer);
      this.idleUploadTimer = null;
    }
  }

  private flushPendingUploads(): void {
    for (const item of this.pendingUploads) {
      if (item.kind === "bitmap") {
        item.bitmap.close();
      }
    }
    this.pendingUploads.length = 0;
  }

  private scheduleIdleUploadDrain(): void {
    if (
      this.disposed ||
      this.contextLost ||
      this.isLooping() ||
      this.idleUploadTimer !== null ||
      this.pendingUploads.length === 0
    ) {
      return;
    }
    // While warming offscreen under the loader, upload all decoded textures immediately
    // instead of sleeping 20 ms per texture (saves ~120 ms+ on startup).
    if (!this.warmReported) {
      while (this.pendingUploads.length > 0) {
        this.drainOneUpload();
      }
      if (this.settledLoads >= ASSET_MANIFEST.length) {
        this.renderPass(0);
      }
      return;
    }
    // Stagger 1 GPU texture upload + mipmap generation every 20ms while pre-warming offscreen
    this.idleUploadTimer = setTimeout(() => {
      this.idleUploadTimer = null;
      if (this.disposed || this.contextLost || this.isLooping()) return;

      this.drainOneUpload();

      if (this.pendingUploads.length > 0) {
        this.scheduleIdleUploadDrain();
      } else if (this.settledLoads >= ASSET_MANIFEST.length) {
        // Render 1 single warm-up frame once all 6 assets settle so the
        // first frame revealed by the liquid wave is already completely painted.
        this.renderPass(0);
      }
    }, 20);
  }

  private drainOneUpload(): void {
    const gl = this.gl;
    if (!gl || this.disposed || this.contextLost || this.pendingUploads.length === 0) {
      return;
    }
    const item = this.pendingUploads.shift();
    if (!item) return;

    const tex = this.assetTextures[item.unit];
    if (!tex) {
      if (item.kind === "bitmap") item.bitmap.close();
      return;
    }

    const uploadT0 = this.task ? performance.now() : 0;
    gl.activeTexture(gl.TEXTURE0 + item.unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);

    if (item.kind === "bitmap") {
      // ImageBitmap was already decoded with { imageOrientation: "flipY" }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, item.bitmap);
      item.bitmap.close();
    } else {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, item.image);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    }

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (this.task) this.task(`koi:upload:${item.unit}`, performance.now() - uploadT0);

    this.settledLoads += 1;
  }

  private applyResize(): void {
    const gl = this.gl;
    if (!gl || this.contextLost || !this.sceneTex) return;

    this.widthPx = Math.max(1, Math.round(this.cssWidth * this.dpr));
    this.heightPx = Math.max(1, Math.round(this.cssHeight * this.dpr));

    if (this.canvas.width !== this.widthPx || this.canvas.height !== this.heightPx) {
      this.canvas.width = this.widthPx;
      this.canvas.height = this.heightPx;
    }

    // Crisp ~180 columns at 1440px (or lighter grid on software WebGL for smaller SCENE_FBO)
    const targetCellCss =
      this.gpuTier === "software"
        ? Math.max(10.0, Math.min(13.0, this.cssWidth / 120))
        : Math.max(7.2, Math.min(8.4, this.cssWidth / 180));
    this.cellPx = Math.max(6, Math.round(targetCellCss * this.dpr));
    const nextCols = Math.max(1, Math.ceil(this.widthPx / this.cellPx));
    const nextRows = Math.max(1, Math.ceil(this.heightPx / this.cellPx));

    if (this.cols !== nextCols || this.rows !== nextRows) {
      this.cols = nextCols;
      this.rows = nextRows;
      this.sceneW = this.cols * 2;
      this.sceneH = this.rows * 2;

      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        this.sceneW,
        this.sceneH,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );
    }
  }

  public resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (this.disposed) return;
    const nextW = Math.max(1, Math.round(cssWidth || 1));
    const nextH = Math.max(1, Math.round(cssHeight || 1));
    const nextDpr = Math.min(dpr || 1, getKoiDprCap(this.gpuTier));

    if (nextW === this.cssWidth && nextH === this.cssHeight && nextDpr === this.dpr) {
      return;
    }
    this.cssWidth = nextW;
    this.cssHeight = nextH;
    this.dpr = nextDpr;
    this.applyResize();

    if (!this.isLooping() && this.hasRenderedOnce && !this.contextLost) {
      this.renderPass(0);
    }
  }

  public setPointer(x: number, y: number): void {
    if (this.disposed) return;
    this.mouseX = x;
    this.mouseY = y;
    // A ripple kicked while nothing is drawn would have decayed before the wave shows it.
    if (this.isLooping()) this.mouseEnergy = 1.0;
  }

  public setActive(active: boolean): void {
    if (this.disposed || active === this.active) return;
    this.active = active;
    this.syncLoop();
  }

  /**
   * Rows the wave has revealed (CSS px from the canvas bottom, or "all"). The loop
   * runs only while some row is revealed, and each frame draws only those rows.
   */
  public setReveal(revealPx: KoiRevealPx): void {
    if (this.disposed || revealPx === this.revealPx) return;
    this.revealPx = revealPx;
    this.syncLoop();
  }

  /** In the visible range (`active`) with at least one revealed row. */
  private isLooping(): boolean {
    return this.active && this.revealPx !== 0;
  }

  private syncLoop(): void {
    if (this.isLooping()) {
      this.clearIdleUploadTimer();
      this.startLoop();
    } else {
      this.stopLoop();
      if (this.pendingUploads.length > 0) {
        this.scheduleIdleUploadDrain();
      }
    }
  }

  /** Revealed rows in device px from the bottom (`heightPx` = the whole canvas). */
  private revealRows(): number {
    if (this.revealPx === "all") return this.heightPx;
    return Math.min(this.heightPx, Math.max(0, Math.ceil(this.revealPx * this.dpr)));
  }

  private startLoop(): void {
    if (
      this.disposed ||
      this.contextLost ||
      !this.isLooping() ||
      !this.gl ||
      !this.sceneProgram ||
      this.rafId
    ) {
      return;
    }
    this.lastNow = 0;
    this.rafId = self.requestAnimationFrame(this.onFrame);
    this.probe.setActive(true);
  }

  private stopLoop(): void {
    if (this.rafId) {
      self.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.probe.setActive(false);
  }

  /** Plain-object loop state for the `debugState` message (P0-03). */
  public debugState(): Record<string, unknown> {
    return {
      active: this.isLooping() && this.rafId !== 0,
      wantsActive: this.active,
      revealPx: this.revealPx,
      revealRows: this.revealRows(),
      tier: this.gpuTier,
      canvas: { w: this.canvas.width, h: this.canvas.height },
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
      dpr: this.dpr,
      cadenceMs: this.gpuTier === "software" ? 66 : this.gpuTier === "low" ? 32 : 15.5,
      contextLost: this.contextLost,
      pendingUploads: this.pendingUploads.length,
    };
  }

  /**
   * One frame. `rowsPx` (device px from the bottom) restricts both passes to the rows
   * the wave has revealed; the default draws the whole canvas (warm-up frames).
   */
  private renderPass(dt: number, rowsPx: number = this.heightPx): void {
    const gl = this.gl;
    if (
      !gl ||
      !this.sceneProgram ||
      !this.compProgram ||
      !this.vao ||
      !this.sceneFbo ||
      this.contextLost
    ) {
      return;
    }

    this.elapsed += dt;
    this.mouseEnergy = Math.max(0, this.mouseEnergy - dt * 0.65);

    if (this.nullFill) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.widthPx, this.heightPx);
      gl.clearColor(NULL_RGB, NULL_RGB, NULL_RGB, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.hasRenderedOnce = true;
      this.warmIfSettled(gl);
      return;
    }

    const aspect = this.widthPx / Math.max(this.heightPx, 1);
    const eps = 0.08;

    for (let i = 0; i < 6; i++) {
      const s = KOI_SPECS[i];
      const [x0, y0] = evalKoiPosition(s, this.elapsed);
      const [xPrev, yPrev] = evalKoiPosition(s, this.elapsed - eps);
      const [xNext, yNext] = evalKoiPosition(s, this.elapsed + eps);

      const vx1 = (x0 - xPrev) * aspect;
      const vy1 = y0 - yPrev;
      const vx2 = (xNext - x0) * aspect;
      const vy2 = yNext - y0;

      const vx = vx1 + vx2;
      const vy = vy1 + vy2;
      const vLen = Math.hypot(vx, vy) || 1;
      const cosH = vx / vLen;
      const sinH = vy / vLen;

      // Smooth signed turning curvature from velocity delta
      const l1 = Math.hypot(vx1, vy1) || 1;
      const l2 = Math.hypot(vx2, vy2) || 1;
      const cross = (vx1 / l1) * (vy2 / l2) - (vy1 / l1) * (vx2 / l2);
      const curvature = Math.max(-0.55, Math.min(0.55, s.baseCurve + cross * 1.4));

      const base4 = i * 4;
      this.koiPosData[base4 + 0] = x0;
      this.koiPosData[base4 + 1] = y0;
      this.koiPosData[base4 + 2] = s.length;
      this.koiPosData[base4 + 3] = s.depthVeil;

      this.koiDirData[base4 + 0] = cosH;
      this.koiDirData[base4 + 1] = sinH;
      this.koiDirData[base4 + 2] = curvature;
      this.koiDirData[base4 + 3] = this.elapsed * s.swimFreq + i * 1.37;
    }

    gl.bindVertexArray(this.vao);

    const scissored = rowsPx < this.heightPx;
    if (this.scissorProbe) {
      // `?scissorProbe=1`: any revealed row that is not redrawn shows as magenta.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(1, 0, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    // PASS 1: Render live painterly scene + material IDs to SCENE_FBO (2x cell grid)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.viewport(0, 0, this.sceneW, this.sceneH);
    if (scissored) {
      // The composite reads scene texels up to 3 rows above its last cell (Sobel).
      const sceneRows = Math.min(
        this.sceneH,
        2 * Math.ceil(rowsPx / this.cellPx) + 4
      );
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, this.sceneW, sceneRows);
    }
    gl.useProgram(this.sceneProgram);
    gl.uniform2f(this.locSceneSize, this.sceneW, this.sceneH);
    gl.uniform2f(this.locViewportSize, this.widthPx, this.heightPx);
    gl.uniform1f(this.locTime, this.elapsed);
    gl.uniform2f(this.locMouse, this.mouseX, this.mouseY);
    gl.uniform1f(this.locMouseEnergy, this.mouseEnergy);
    gl.uniform4fv(this.locKoiPos, this.koiPosData);
    gl.uniform4fv(this.locKoiDir, this.koiDirData);
    gl.uniform4fv(this.locKoiStyle, this.koiStyleData);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 2: Directional woven dual-color ASCII composite to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.widthPx, this.heightPx);
    if (scissored) {
      gl.scissor(0, 0, this.widthPx, rowsPx);
    }
    gl.useProgram(this.compProgram);
    gl.uniform1f(this.locCompCellPx, this.cellPx);
    gl.uniform2i(this.locCompGridSize, this.cols, this.rows);
    gl.uniform2i(this.locCompSceneSize, this.sceneW, this.sceneH);
    gl.uniform1f(this.locCompTime, this.elapsed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (scissored) gl.disable(gl.SCISSOR_TEST);

    this.hasRenderedOnce = true;
    this.warmIfSettled(gl);
  }

  /**
   * After a real draw with the linked programs and all six textures uploaded
   * (or failed): force every queued GPU command to finish with a one-pixel
   * read, so the driver's lazy first-use work (pipeline state, texture
   * residency, mipmaps) is over before the loader reports ready. Once.
   */
  private warmIfSettled(gl: WebGL2RenderingContext): void {
    if (
      this.warmReported ||
      this.pendingUploads.length > 0 ||
      this.settledLoads < ASSET_MANIFEST.length
    ) {
      return;
    }
    const t0 = this.task ? performance.now() : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.warmPixel);
    if (this.task) this.task("koi:warm-finish", performance.now() - t0);
    this.reportWarm({ ok: true });
  }

  private reportWarm(result: WarmResult): void {
    if (this.warmReported) return;
    this.warmReported = true;
    this.onWarm?.(result);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.uploadGeneration += 1;
    this.stopLoop();
    this.clearIdleUploadTimer();
    this.clearProgramPoll();
    this.flushPendingUploads();

    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);

    const gl = this.gl;
    if (gl && !this.contextLost) {
      for (const pending of this.pendingPrograms ?? []) {
        gl.deleteProgram(pending.program);
        gl.deleteShader(pending.vs);
        gl.deleteShader(pending.fs);
      }
      if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
      if (this.sceneTex) gl.deleteTexture(this.sceneTex);
      if (this.atlasTex) gl.deleteTexture(this.atlasTex);
      for (const tex of this.assetTextures) {
        if (tex) gl.deleteTexture(tex);
      }
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.sceneProgram) gl.deleteProgram(this.sceneProgram);
      if (this.compProgram) gl.deleteProgram(this.compProgram);
    }

    this.assetTextures = [];
    this.sceneFbo = null;
    this.sceneTex = null;
    this.atlasTex = null;
    this.vao = null;
    this.sceneProgram = null;
    this.compProgram = null;
    this.pendingPrograms = null;
    this.gl = null;
  }
}

// ============================================================================
// WORKER MESSAGE DISPATCH (runs ONLY inside DedicatedWorkerGlobalScope)
// ============================================================================
const isWorkerScope =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isWorkerScope) {
  let engine: AsciiKoiPondEngine | null = null;
  let perf: WorkerPerf | null = null;

  self.onmessage = (event: MessageEvent<KoiPondWorkerIn>) => {
    const msg = event.data;
    if (perf && perf.handle(msg)) return;
    switch (msg.type) {
      case "init":
        if (holdForHooks(msg.hooks, event)) return;
        if (msg.perf && !perf) {
          perf = createWorkerPerf("koi", (m) => self.postMessage(m));
          perf.setDescribe(() => engine?.debugState() ?? { active: false, engine: null });
        }
        engine?.dispose();
        engine = new AsciiKoiPondEngine(msg.canvas, {
          origin: msg.origin,
          cssWidth: msg.cssWidth,
          cssHeight: msg.cssHeight,
          dpr: msg.dpr,
          active: msg.active,
          gpuTier: msg.gpuTier,
          revealPx: msg.revealPx,
          scissorProbe: msg.scissorProbe,
          noParallelCompile: msg.noParallelCompile,
          onWarm: (result) => self.postMessage(warmMessage("koi", result)),
          ...(perf ? { loopProbe: perf.loopProbe, task: perf.task } : null),
        });
        break;
      case "resize":
        engine?.resize(msg.cssWidth, msg.cssHeight, msg.dpr);
        break;
      case "reveal":
        engine?.setReveal(msg.revealPx);
        break;
      case "setActive":
        engine?.setActive(msg.active);
        break;
      case "pointer":
        engine?.setPointer(msg.x, msg.y);
        break;
      case "dispose":
        engine?.dispose();
        engine = null;
        break;
    }
  };
}
