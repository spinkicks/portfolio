"use client";

import { useEffect, useRef } from "react";
import type { HeroBgProps } from "../../heroThemes/types";

const OCEAN_VERTEX_SHADER = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = pos;
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
`;

// Authentic Shadertoy MdXyzX ("Very fast procedural ocean" by afl_ext)
// tuned for N02's serene coastal morning silver-blue sea-mist atmosphere.
const OCEAN_FRAGMENT_SHADER = `#version 300 es
precision highp float;

#define DRAG_MULT 0.38
#define WATER_DEPTH 0.66
#define CAMERA_HEIGHT 1.65
#define ITERATIONS_RAYMARCH 10
#define ITERATIONS_NORMAL 22

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uMouse;

in vec2 vUv;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float skyFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.84, -0.54, 0.54, 0.84);
  for (int i = 0; i < 3; i++) {
    v += a * valueNoise(p);
    p = rot * p * 2.06 + vec2(17.1, 9.4);
    a *= 0.5;
  }
  return v;
}

// Exact MdXyzX wave octave derivative primitive
vec2 wavedx(vec2 position, vec2 direction, float frequency, float timeshift) {
  float x = dot(direction, position) * frequency + timeshift;
  float wave = exp(sin(x) - 1.0);
  float dx = wave * cos(x);
  return vec2(wave, -dx);
}

// Exact MdXyzX directional octave accumulation with gentle morning swell speed
float getwaves(vec2 position, int iterations) {
  float wavePhaseShift = length(position) * 0.08;
  float iter = 0.0;
  float frequency = 0.72;
  float timeMultiplier = 1.65;
  float weight = 1.0;
  float sumOfValues = 0.0;
  float sumOfWeights = 0.0;
  float slowTime = uTime * 0.45;

  for (int i = 0; i < 24; i++) {
    if (i >= iterations) break;
    vec2 dir = vec2(sin(iter), cos(iter));
    vec2 res = wavedx(
      position,
      dir,
      frequency,
      slowTime * timeMultiplier + wavePhaseShift
    );
    position += dir * res.y * weight * DRAG_MULT;
    sumOfValues += res.x * weight;
    sumOfWeights += weight;
    weight *= 0.82;
    frequency *= 1.18;
    timeMultiplier *= 1.07;
    iter += 1232.399963;
  }

  return sumOfValues / sumOfWeights;
}

// Gentle horizontal coastal swell aspect & subtle shoreward drift
float waterHeight(vec2 pos, int iterations) {
  vec2 swellPos = vec2(pos.x * 0.54, pos.y * 1.04 + uTime * 0.11);
  return getwaves(swellPos, iterations);
}

float intersectPlane(vec3 origin, vec3 direction, vec3 point, vec3 planeNormal) {
  return clamp(
    dot(point - origin, planeNormal) / dot(direction, planeNormal),
    -1.0,
    9991999.0
  );
}

float raymarchwater(vec3 camera, vec3 start, vec3 end, float depth) {
  vec3 pos = start;
  vec3 dir = normalize(end - start);
  float maxDist = 165.0;
  for (int i = 0; i < 32; i++) {
    float height = waterHeight(pos.xz, ITERATIONS_RAYMARCH) * depth - depth;
    if (height + 0.009 > pos.y) {
      return distance(pos, camera);
    }
    pos += dir * (pos.y - height);
    if (distance(pos, camera) > maxDist) {
      return maxDist;
    }
  }
  return distance(start, camera);
}

vec3 normal(vec2 pos, float e, float depth, int iters) {
  vec2 ex = vec2(e, 0.0);
  float H = waterHeight(pos, iters) * depth;
  vec3 a = vec3(pos.x, H, pos.y);
  return normalize(
    cross(
      a - vec3(pos.x - e, waterHeight(pos - ex.xy, iters) * depth, pos.y),
      a - vec3(pos.x, waterHeight(pos + ex.yx, iters) * depth, pos.y + e)
    )
  );
}

// Column-major pitch rotation: positive angle pitches camera ray UP (lowering horizon on screen)
mat3 rotX(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(
    1.0, 0.0, 0.0,
    0.0, c, -s,
    0.0, s, c
  );
}

vec3 getHorizonMistColor(vec3 ray, vec3 sunDir) {
  float sunSide = smoothstep(
    -0.55,
    0.82,
    dot(normalize(vec3(ray.x, 0.0, ray.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z)))
  );
  vec3 coolPearl = vec3(0.842, 0.886, 0.912); // #D7E2E9 cool coastal left mist
  vec3 warmPearl = vec3(0.942, 0.953, 0.945); // #F0F3F1 warm pearl right mist
  return mix(coolPearl, warmPearl, sunSide);
}

// Coastal morning sky with calm pale silver-blue top, warm pearl horizon, and soft Mie glow
vec3 getSkyAtmosphere(vec3 ray, vec3 sunDir, bool includeCirrus) {
  float h = clamp(ray.y, 0.0, 1.0);

  // Calibrated to N02 reference: #B8CFE0 / #C2D4E1 top -> #DCE7EE mid -> #EEF2F1 warm pearl horizon
  vec3 topSky = vec3(0.718, 0.808, 0.878);     // #B7CEE0 serene pale coastal morning blue
  vec3 midSky = vec3(0.855, 0.902, 0.933);     // #DAE6EE misty coastal mid
  vec3 horizonSky = vec3(0.933, 0.949, 0.945); // #EEF2F1 warm pearl horizon

  float toMid = smoothstep(0.0, 0.165, h);
  float toTop = smoothstep(0.11, 0.41, h);
  vec3 sky = mix(horizonSky, midSky, toMid);
  sky = mix(sky, topSky, toTop);

  // Natural coastal morning sky gradient: cooler silver-blue top-left, luminous diffused pearl toward right
  float az = atan(ray.x, max(ray.z, 0.001));
  float rightWarmth = smoothstep(-0.18, 0.68, az);
  sky = mix(
    sky,
    vec3(0.922, 0.944, 0.950),
    rightWarmth * (0.24 + 0.32 * (1.0 - smoothstep(0.0, 0.46, h)))
  );

  // Soft diffused coastal Mie morning sun glow on upper-right
  float sunDot = max(dot(ray, sunDir), 0.0);
  float mieBroad = pow(sunDot, 2.4) * 0.135;
  float mieHalo = pow(sunDot, 10.0) * 0.075;
  float mieCore = pow(sunDot, 44.0) * 0.04;
  vec3 sunTint = vec3(0.992, 0.988, 0.972);
  sky = mix(sky, sunTint, clamp(mieBroad + mieHalo + mieCore, 0.0, 0.40));

  // Whisper-thin diagonal morning mist/cirrus veil
  if (includeCirrus && ray.y > 0.015) {
    vec2 cloudUv = ray.xz / (ray.y + 0.24);
    vec2 drift = vec2(uTime * 0.006, -uTime * 0.002);
    float veil = skyFbm(vec2(cloudUv.x * 0.85 + cloudUv.y * 0.38, cloudUv.y * 1.9) + drift);
    float cirrusMask = smoothstep(0.03, 0.18, h) * (1.0 - smoothstep(0.28, 0.48, h));
    float wisp = smoothstep(0.45, 0.78, veil) * cirrusMask * 0.075;
    sky = mix(sky, vec3(0.955, 0.968, 0.974), wisp);
  }

  // Horizon marine-layer softness
  float horizonGlow = exp(-h * 14.0);
  sky = mix(sky, getHorizonMistColor(ray, sunDir), horizonGlow * 0.48);

  return sky;
}

// Faint, misty distant coastal headlands along the horizon (right & far-left)
vec3 applyDistantHeadlands(vec3 skyCol, vec3 ray, vec3 sunDir) {
  if (ray.y < -0.002 || ray.y > 0.085) return skyCol;

  float az = atan(ray.x, max(ray.z, 0.001));
  vec3 mistCol = getHorizonMistColor(ray, sunDir);

  // Right coastal headland plateau behind I and D (az ~ 0.14 to 0.85)
  float rightStart = smoothstep(0.135, 0.178, az);
  float rightCove = 1.0 - 0.52 * exp(-pow((az - 0.37) / 0.11, 2.0));
  float rightOuterRise = smoothstep(0.42, 0.68, az) * 0.011;
  float rightDetail =
    sin(az * 23.0 + 0.4) * 0.0016 +
    sin(az * 51.0 - 1.1) * 0.0007 +
    sin(az * 104.0 + 2.3) * 0.0003;
  float rightHeight = rightStart * (0.0255 * rightCove + rightOuterRise + rightDetail);

  // Secondary even more distant faint bluff peeking on far right
  float farRightHeight =
    smoothstep(0.45, 0.56, az) *
    (0.031 + sin(az * 19.0) * 0.0022 + sin(az * 43.0) * 0.0008);

  // Ultra-faint far-left distant coastal spit behind left edge of D
  float leftStart = smoothstep(-0.46, -0.62, az);
  float leftHeight =
    leftStart * (0.0115 + sin(az * 27.0 + 1.4) * 0.0014 + sin(az * 59.0) * 0.0005);

  vec3 col = skyCol;

  // Far right secondary ridge (most atmospheric haze)
  if (farRightHeight > 0.0005) {
    float maskFar = smoothstep(farRightHeight + 0.0024, farRightHeight - 0.0012, ray.y) * smoothstep(-0.001, 0.002, ray.y);
    float baseMist = smoothstep(0.0, 0.018, ray.y);
    vec3 ridgeCol = mix(mistCol, vec3(0.79, 0.835, 0.865), 0.24 * baseMist + 0.10);
    col = mix(col, ridgeCol, maskFar * 0.55);
  }

  // Primary right coastal headland silhouette
  if (rightHeight > 0.0005) {
    float maskR = smoothstep(rightHeight + 0.0020, rightHeight - 0.0010, ray.y) * smoothstep(-0.001, 0.0018, ray.y);
    float baseMist = smoothstep(0.0, 0.016, ray.y);
    // Faint misty cool slate-blue bluff, airier toward the sunlit right edge
    float sunWash = smoothstep(0.18, 0.72, az);
    vec3 bluffTint = mix(vec3(0.745, 0.802, 0.840), vec3(0.845, 0.875, 0.885), sunWash * 0.65);
    vec3 bluffCol = mix(mistCol, bluffTint, 0.34 + 0.28 * baseMist);
    col = mix(col, bluffCol, maskR * 0.68);
  }

  // Faint far-left coastal headland
  if (leftHeight > 0.0005) {
    float maskL = smoothstep(leftHeight + 0.0022, leftHeight - 0.0010, ray.y) * smoothstep(-0.001, 0.0018, ray.y);
    float baseMist = smoothstep(0.0, 0.010, ray.y);
    vec3 leftBluff = mix(mistCol, vec3(0.75, 0.81, 0.85), 0.22 + 0.20 * baseMist);
    col = mix(col, leftBluff, maskL * 0.45);
  }

  return col;
}

vec3 shadeOcean(vec3 origin, vec3 ray, vec3 sunDir) {
  vec3 waterPlaneHigh = vec3(0.0, 0.0, 0.0);
  vec3 waterPlaneLow = vec3(0.0, -WATER_DEPTH, 0.0);

  float highPlaneHit = intersectPlane(origin, ray, waterPlaneHigh, vec3(0.0, 1.0, 0.0));
  float lowPlaneHit = intersectPlane(origin, ray, waterPlaneLow, vec3(0.0, 1.0, 0.0));

  vec3 highHitPos = origin + ray * highPlaneHit;
  vec3 lowHitPos = origin + ray * lowPlaneHit;

  float dist = raymarchwater(origin, highHitPos, lowHitPos, WATER_DEPTH);
  vec3 waterHitPos = origin + ray * dist;

  // Distance-adaptive finite-difference epsilon prevents far-field sparkle aliasing
  float eps = max(0.014, dist * 0.0024);
  int normIters = dist > 65.0 ? 12 : ITERATIONS_NORMAL;
  vec3 N = normal(waterHitPos.xz, eps, WATER_DEPTH, normIters);

  // MdXyzX smooth far-field normal flattening for glassy calm horizon
  float distSmooth = min(1.0, sqrt(dist * 0.0115) * 1.06);
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.80 * distSmooth));

  // Exact Fresnel term
  float NdotV = max(dot(N, -ray), 0.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 5.0);
  float reflMix = clamp(fresnel * 0.86 + 0.09, 0.0, 0.94);

  vec3 R = reflect(ray, N);
  R.y = max(R.y, 0.002);

  vec3 reflection = getSkyAtmosphere(R, sunDir, false);
  reflection = applyDistantHeadlands(reflection, R, sunDir);

  // Calm pale sea-slate / silver-blue water body with sculptural trough depth
  float waveElevation = clamp((waterHitPos.y + WATER_DEPTH) / WATER_DEPTH, 0.0, 1.0);
  float az = atan(ray.x, max(ray.z, 0.001));
  float sunSide = smoothstep(-0.48, 0.70, az);

  vec3 coolTrough = vec3(0.515, 0.608, 0.668); // #839BAA calm sea-slate trough
  vec3 coolCrest = vec3(0.688, 0.764, 0.804);  // #AFC3CD glassy silver-aqua crest
  vec3 warmWater = vec3(0.758, 0.812, 0.830);  // sunlit pearl-slate shift on right

  vec3 waterBody = mix(coolTrough, coolCrest, 0.24 + 0.76 * waveElevation);
  waterBody = mix(waterBody, warmWater, sunSide * 0.44);

  // Gentle trough shading for glassy sculptural 3D swell readability
  float troughShade = mix(0.90, 1.04, waveElevation);
  waterBody *= troughShade;

  vec3 color = mix(waterBody, reflection, reflMix);

  // Soft diffused morning pearl-silver sun shimmer across the wave ripples
  float specAlign = max(dot(R, sunDir), 0.0);
  float broadSheen = pow(specAlign, 10.0) * 0.145;
  float rippleGlint = pow(specAlign, 46.0) * 0.175;
  float nearAtten = 1.0 - smoothstep(40.0, 125.0, dist);
  vec3 shimmerTint = vec3(0.988, 0.988, 0.972);
  color += shimmerTint * (broadSheen + rippleGlint * (0.45 + 0.55 * nearAtten)) * (0.45 + 0.55 * fresnel);

  // Aerial perspective marine fog dissolving the far ocean cleanly into the horizon mist
  vec3 horizonMist = getHorizonMistColor(ray, sunDir);
  // Subtle calm coastal sea-slate tone on far left horizon vs luminous sunlit pearl on right
  vec3 farSeaMist = mix(vec3(0.705, 0.775, 0.815), horizonMist, 0.30 + 0.58 * sunSide);

  float fogDist = 1.0 - exp(-dist * 0.013);
  color = mix(color, farSeaMist, clamp(fogDist * 0.86, 0.0, 0.90));

  // Extra horizon-grazing veil so far ripples dissolve cleanly with zero jagged horizon line
  float grazingMist = exp(-max(-ray.y, 0.0) * 90.0);
  color = mix(color, mix(farSeaMist, horizonMist, 0.36 + 0.54 * sunSide), grazingMist * 0.58);

  return color;
}

void main() {
  vec2 res = max(uResolution, vec2(1.0));
  vec2 p = (gl_FragCoord.xy - 0.5 * res) / res.y;

  // Base camera pitch (+0.052 rad) positions the coastal horizon at ~56% down the viewport.
  // Strictly vertical-only pitch parallax (camera yaw permanently locked at 0.0).
  float yaw = 0.0;
  float pitch = 0.0522 - uMouse.y * 0.021 + yaw;

  vec3 localRay = normalize(vec3(p.x, p.y, 1.15));
  vec3 ray = normalize(rotX(pitch) * localRay);

  // Soft coastal morning sun to the right / upper-right
  vec3 sunDir = normalize(vec3(0.68, 0.23, 0.70));

  vec3 skyCol = getSkyAtmosphere(ray, sunDir, true);
  skyCol = applyDistantHeadlands(skyCol, ray, sunDir);

  vec3 col;
  if (ray.y >= 0.0022) {
    col = skyCol;
  } else {
    vec3 origin = vec3(0.0, CAMERA_HEIGHT, 0.0);
    vec3 oceanRay = ray;
    oceanRay.y = min(oceanRay.y, -0.0006);
    oceanRay = normalize(oceanRay);
    vec3 oceanCol = shadeOcean(origin, oceanRay, sunDir);

    // Whisper-soft anti-aliased horizon seam (~2px blend into misty horizon)
    float seam = smoothstep(-0.0024, 0.0018, ray.y);
    col = mix(oceanCol, skyCol, seam);
  }

  // Gentle photographic coastal tonal lift (airy, serene, never clipped or dark)
  col = mix(col, smoothstep(0.0, 1.0, col), 0.14);
  col = clamp(col, 0.0, 1.0);

  fragColor = vec4(col, 1.0);
}
`;

// Foreground sea-mist veil rendered strictly over the bottom ~44% band (z-20)
// using premultiplied alpha so David's lower blazer dissolves cleanly into drifting morning mist
// while leaving his face, neck, and DAVID 100% crisp and clear.
const MIST_VERTEX_SHADER = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  float x = (gl_VertexID & 1) == 0 ? 0.0 : 1.0;
  float y = (gl_VertexID & 2) == 0 ? 0.0 : 0.44;
  vUv = vec2(x, y);
  gl_Position = vec4(x * 2.0 - 1.0, y * 2.0 - 1.0, 0.0, 1.0);
}
`;

const MIST_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uMouse;
uniform float uReveal;

in vec2 vUv;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.86, -0.51, 0.51, 0.86);
  for (int i = 0; i < 4; i++) {
    sum += amp * noise(p);
    p = rot * p * 2.04 + vec2(11.3, 6.7);
    amp *= 0.5;
  }
  return sum;
}

void main() {
  float y = vUv.y; // 0.0 = bottom of viewport, 0.44 = horizon area
  if (y > 0.40) {
    fragColor = vec4(0.0);
    return;
  }

  float aspect = uResolution.x / max(uResolution.y, 1.0);

  // Strictly vertical-only foreground sea-mist parallax (zero horizontal shift)
  float yShift = uMouse.y * 0.014;
  float yMist = clamp(y + yShift, 0.0, 0.40);
  vec2 parallax = vec2(0.0, uMouse.y * 0.038);
  vec2 uv = vec2((vUv.x - 0.5) * aspect + 0.5, y) + parallax;

  // Primary slow billowing marine fog bank
  float bankNoise = fbm(vec2(uv.x * 2.05 - uTime * 0.028, uv.y * 5.8 + uTime * 0.008));

  // Secondary sunlit drifting sea-mist wisps moving slightly faster for layered parallax depth
  float wispNoise = fbm(vec2(uv.x * 3.7 + uTime * 0.042 + bankNoise * 0.72, uv.y * 10.5 - uTime * 0.012));

  // Delicate pale-aqua horizontal misty ripple striations right near the waterline
  float ripple =
    sin(uv.y * 52.0 + bankNoise * 5.4 + uTime * 0.55) * 0.5 + 0.5;
  float rippleBand = smoothstep(0.17, 0.0, yMist) * ripple * 0.11;

  // Organic undulating mist crest dissolving the bottom ~26% of David's blazer
  // Portrait blazer terminates around y ~ 0.135; mist starts feathering gently at y ~ 0.31
  // so David's face, neck, collar, and DAVID stay 100% crisp while his lower blazer melts seamlessly into mist.
  float crestHeight = 0.305 + (bankNoise - 0.5) * 0.068 + (wispNoise - 0.5) * 0.036;
  float verticalVeil = smoothstep(crestHeight, 0.105, yMist);

  // Rich billowing veil over David's lower blazer (softly dissolves the y ~ 0.135 hem)
  float blazerMist = pow(verticalVeil, 1.36) * (0.62 + 0.34 * bankNoise);
  blazerMist += pow(smoothstep(crestHeight + 0.035, 0.125, yMist), 1.9) * wispNoise * 0.24;

  // Concentrate soft veil over the central blazer zone (x ~ 0.20..0.80) while letting
  // outer bottom-left and bottom-right ocean swells shimmer clearly through delicate mist
  float dxCenter = abs(vUv.x - 0.5);
  float blazerMask = 1.0 - 0.68 * smoothstep(0.16, 0.43, dxCenter);
  float centralHemDissolve =
    smoothstep(0.245, 0.135, yMist) *
    (1.0 - smoothstep(0.125, 0.015, yMist) * 0.62) *
    (1.0 - smoothstep(0.19, 0.35, dxCenter)) *
    (0.42 + 0.24 * bankNoise);

  // Airy translucent lower marine veil so live glassy ocean swells still breathe through the bottom 12%
  float lowerMist =
    smoothstep(0.165, 0.0, yMist) *
    (0.11 + 0.17 * blazerMask + 0.12 * bankNoise);

  float alpha = clamp(
    (blazerMist * blazerMask * 0.68 + centralHemDissolve + lowerMist + rippleBand) * uReveal,
    0.0,
    0.82
  );

  // Guarantee zero bleed above the lower blazer zone (face, collar, and DAVID stay 100% untouched)
  alpha *= smoothstep(0.375, 0.300, y);

  // Sunlit silver-pearl mist on center/right, pale misty sea-aqua on left & underside
  float sunGradient = smoothstep(0.10, 0.88, vUv.x);
  vec3 coolSeaMist = vec3(0.755, 0.822, 0.858);   // #C1D2DB pale coastal sea-slate mist
  vec3 pearlMist = vec3(0.878, 0.910, 0.920);     // #E0E8EB sunlit morning pearl mist
  vec3 sunlitHighlight = vec3(0.935, 0.950, 0.950);

  vec3 mistCol = mix(coolSeaMist, pearlMist, 0.26 + 0.74 * sunGradient);
  mistCol = mix(
    mistCol,
    sunlitHighlight,
    smoothstep(0.42, 0.84, wispNoise) * (0.24 + 0.34 * sunGradient)
  );
  // Subtle cool pale-aqua ocean undertone near the bottom edge so mist stitches cleanly into the swells
  mistCol = mix(
    mistCol,
    vec3(0.735, 0.805, 0.840),
    smoothstep(0.13, 0.0, y) * (0.36 - 0.14 * sunGradient)
  );

  // Premultiplied alpha output for clean GPU compositing with zero fringing
  fragColor = vec4(mistCol * alpha, alpha);
}
`;

type OceanProgram = {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject | null;
  uResolution: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uMouse: WebGLUniformLocation | null;
};

type MistProgram = {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject | null;
  uResolution: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uMouse: WebGLUniformLocation | null;
  uReveal: WebGLUniformLocation | null;
};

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
  vertexSource: string,
  fragmentSource: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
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

  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  return program;
}

function initOceanContext(canvas: HTMLCanvasElement): OceanProgram | null {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  const program = createProgram(gl, OCEAN_VERTEX_SHADER, OCEAN_FRAGMENT_SHADER);
  if (!program) return null;

  const vao = gl.createVertexArray();
  gl.useProgram(program);

  return {
    gl,
    program,
    vao,
    uResolution: gl.getUniformLocation(program, "uResolution"),
    uTime: gl.getUniformLocation(program, "uTime"),
    uMouse: gl.getUniformLocation(program, "uMouse"),
  };
}

function initMistContext(canvas: HTMLCanvasElement): MistProgram | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  const program = createProgram(gl, MIST_VERTEX_SHADER, MIST_FRAGMENT_SHADER);
  if (!program) return null;

  const vao = gl.createVertexArray();
  gl.useProgram(program);
  gl.clearColor(0, 0, 0, 0);

  return {
    gl,
    program,
    vao,
    uResolution: gl.getUniformLocation(program, "uResolution"),
    uTime: gl.getUniformLocation(program, "uTime"),
    uMouse: gl.getUniformLocation(program, "uMouse"),
    uReveal: gl.getUniformLocation(program, "uReveal"),
  };
}

function disposeContext(
  ctx: {
    gl: WebGL2RenderingContext;
    program: WebGLProgram;
    vao: WebGLVertexArrayObject | null;
  } | null
): void {
  if (!ctx) return;
  const { gl, program, vao } = ctx;
  if (vao) gl.deleteVertexArray(vao);
  gl.deleteProgram(program);
}

export default function HeroBgN02Ocean({ paused, settled }: HeroBgProps) {
  const oceanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mistCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const pausedRef = useRef(paused);
  const settledRef = useRef(settled);
  const syncLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
    syncLoopRef.current?.();
  }, [paused]);

  useEffect(() => {
    settledRef.current = settled;
    syncLoopRef.current?.();
  }, [settled]);

  useEffect(() => {
    const oceanCanvas = oceanCanvasRef.current;
    const mistCanvas = mistCanvasRef.current;
    if (!oceanCanvas || !mistCanvas) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    let oceanCtx = initOceanContext(oceanCanvas);
    let mistCtx = initMistContext(mistCanvas);

    let rafId = 0;
    let lastFrameMs = 0;
    // Start at a composed non-zero phase so frame 0 has natural rolling swells
    let elapsedSec = 4.2;

    let targetMouseY = 0;
    let currentMouseY = 0;
    const readScrollProgress = () =>
      Math.max(0, Math.min(1, window.scrollY / Math.max(window.innerHeight, 1)));
    let targetScrollY = readScrollProgress();
    let currentScrollY = targetScrollY;

    let mistReveal = settledRef.current ? 1.0 : 0.45;
    let oceanW = 1;
    let oceanH = 1;
    let mistW = 1;
    let mistH = 1;

    const syncSizes = () => {
      const cssW = Math.max(oceanCanvas.clientWidth || window.innerWidth, 1);
      const cssH = Math.max(oceanCanvas.clientHeight || window.innerHeight, 1);
      const dpr = window.devicePixelRatio || 1;

      // Cap ocean DPR to 1.0 for silky 60-120 FPS alongside the 90k particle portrait;
      // linear CSS upscale keeps horizon & water waves crisp and smooth.
      const oceanScale = Math.min(dpr, 1.0);
      const nextOceanW = Math.max(1, Math.round(cssW * oceanScale));
      const nextOceanH = Math.max(1, Math.round(cssH * oceanScale));
      if (oceanCanvas.width !== nextOceanW || oceanCanvas.height !== nextOceanH) {
        oceanCanvas.width = nextOceanW;
        oceanCanvas.height = nextOceanH;
      }
      oceanW = nextOceanW;
      oceanH = nextOceanH;

      // Foreground mist is atmospheric & soft: 0.65x scale gives ultra-soft GPU filtering at ~0.15ms
      const mistScale = Math.min(dpr * 0.65, 0.75);
      const nextMistW = Math.max(1, Math.round(cssW * mistScale));
      const nextMistH = Math.max(1, Math.round(cssH * mistScale));
      if (mistCanvas.width !== nextMistW || mistCanvas.height !== nextMistH) {
        mistCanvas.width = nextMistW;
        mistCanvas.height = nextMistH;
      }
      mistW = nextMistW;
      mistH = nextMistH;
    };

    const drawFrame = () => {
      const effectiveY = reducedMotion
        ? 0
        : Math.max(-1.0, Math.min(1.45, currentMouseY + currentScrollY * 0.55));

      if (oceanCtx && !oceanCtx.gl.isContextLost()) {
        const { gl, program, vao, uResolution, uTime, uMouse } = oceanCtx;
        gl.viewport(0, 0, oceanW, oceanH);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform2f(uResolution, oceanW, oceanH);
        gl.uniform1f(uTime, elapsedSec);
        gl.uniform2f(uMouse, 0, effectiveY);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      if (mistCtx && !mistCtx.gl.isContextLost()) {
        const { gl, program, vao, uResolution, uTime, uMouse, uReveal } = mistCtx;
        gl.viewport(0, 0, mistW, mistH);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform2f(uResolution, mistW, mistH);
        gl.uniform1f(uTime, elapsedSec);
        gl.uniform2f(uMouse, 0, effectiveY);
        gl.uniform1f(uReveal, mistReveal);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastFrameMs = 0;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (pausedRef.current || reducedMotion) {
        lastFrameMs = 0;
        return;
      }

      const dt = lastFrameMs
        ? Math.min(0.05, Math.max(0.001, (now - lastFrameMs) * 0.001))
        : 1 / 60;
      lastFrameMs = now;

      elapsedSec += dt;

      // Smooth exponential damping for strictly vertical-only camera & foreground mist parallax
      const mouseLerp = 1 - Math.exp(-dt * 5.5);
      currentMouseY += (targetMouseY - currentMouseY) * mouseLerp;
      currentScrollY += (targetScrollY - currentScrollY) * mouseLerp;

      const targetReveal = settledRef.current ? 1.0 : 0.48;
      const revealLerp = 1 - Math.exp(-dt * 2.8);
      mistReveal += (targetReveal - mistReveal) * revealLerp;

      drawFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    const syncLoop = () => {
      if (pausedRef.current) {
        stopLoop();
        return;
      }

      if (reducedMotion) {
        stopLoop();
        mistReveal = settledRef.current ? 1.0 : 0.55;
        currentMouseY = 0;
        currentScrollY = 0;
        drawFrame();
        return;
      }

      if (!rafId) {
        lastFrameMs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    syncLoopRef.current = syncLoop;

    const onPointerMove = (e: PointerEvent) => {
      if (pausedRef.current || reducedMotion) return;
      const vh = Math.max(window.innerHeight, 1);
      targetMouseY = Math.max(-1, Math.min(1, (e.clientY / vh) * 2 - 1));
    };

    const onPointerLeave = () => {
      targetMouseY = 0;
    };

    const onScroll = () => {
      if (pausedRef.current || reducedMotion) return;
      targetScrollY = readScrollProgress();
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      syncLoop();
    };

    const onOceanLost = (e: Event) => {
      e.preventDefault();
    };
    const onOceanRestored = () => {
      disposeContext(oceanCtx);
      oceanCtx = initOceanContext(oceanCanvas);
      syncSizes();
      drawFrame();
    };

    const onMistLost = (e: Event) => {
      e.preventDefault();
    };
    const onMistRestored = () => {
      disposeContext(mistCtx);
      mistCtx = initMistContext(mistCanvas);
      syncSizes();
      drawFrame();
    };

    const onResize = () => {
      syncSizes();
      if (reducedMotion || pausedRef.current) {
        drawFrame();
      }
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(onResize);
      resizeObserver.observe(oceanCanvas);
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);
    oceanCanvas.addEventListener("webglcontextlost", onOceanLost);
    oceanCanvas.addEventListener("webglcontextrestored", onOceanRestored);
    mistCanvas.addEventListener("webglcontextlost", onMistLost);
    mistCanvas.addEventListener("webglcontextrestored", onMistRestored);

    syncSizes();
    drawFrame();
    syncLoop();

    return () => {
      syncLoopRef.current = null;
      stopLoop();
      resizeObserver?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      motionQuery.removeEventListener("change", onMotionChange);
      oceanCanvas.removeEventListener("webglcontextlost", onOceanLost);
      oceanCanvas.removeEventListener("webglcontextrestored", onOceanRestored);
      mistCanvas.removeEventListener("webglcontextlost", onMistLost);
      mistCanvas.removeEventListener("webglcontextrestored", onMistRestored);
      disposeContext(oceanCtx);
      disposeContext(mistCtx);
      oceanCtx = null;
      mistCtx = null;
    };
  }, []);

  return (
    <>
      <canvas
        ref={oceanCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full"
        style={{
          background:
            "linear-gradient(180deg, #C2D4E1 0%, #DCE7EE 36%, #EEF2F1 55.5%, #C9D7DF 72%, #AFC1CC 100%)",
        }}
      />
      <canvas
        ref={mistCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      />
    </>
  );
}
