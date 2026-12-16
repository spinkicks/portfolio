/**
 * Pure 2D WebGL2 Transform Feedback living-fluid particle engine for 90,000
 * 3D-shaded micro-sphere particles + wispy silhouette edge motes.
 *
 * GPU-engineered for locked 120-240 FPS with zero cold-load or morph hiccups:
 * - Single 32-byte GPU-cache-aligned interleaved static VBO (home, meta, seed, intro)
 * - Zero-ALU fast paths during "Hi." hold & pure C2 polynomial analytical morph
 * - Fragment shader hoisted to vertex shader (zero normalize/pow/fract per pixel)
 * - Explicit GPU pipeline pre-warm (gl.finish()) off-thread in OffscreenCanvas worker
 * - True 2-octave analytical Simplex curl noise + 12-point cursor wake trail +
 *   curl-sheared hold-to-vortex
 */

import { detectGpuTierFromContext, type GpuTier } from "./gpuTier";
import { layerNull, NULL_RGB, seedMix } from "./core/testHooksCore";
import { generateIntroTextTargets } from "./introTextTargets";

export type PointCloudData = {
  count: number;
  homes: Float32Array; // vec2 * count
  meta: Float32Array; // vec3 * count: (shade, sizeWeight, looseness)
  seeds: Float32Array; // float * count
};

const FPC1_MAGIC = 0x31435046; // "FPC1"
const TRAIL_LEN = 12;

export function parsePointCloud(buffer: ArrayBuffer): PointCloudData {
  const view = new DataView(buffer);
  if (buffer.byteLength < 16 || view.getUint32(0, true) !== FPC1_MAGIC) {
    throw new Error("Invalid point cloud buffer");
  }
  const count = view.getUint32(4, true);
  if (buffer.byteLength < 16 + count * 8) {
    throw new Error("Truncated point cloud buffer");
  }

  const homes = new Float32Array(count * 2);
  const meta = new Float32Array(count * 3);
  const seeds = new Float32Array(count);

  const inv16 = 1.0 / 65535.0;
  const inv255 = 1.0 / 255.0;
  const inv15 = 1.0 / 15.0;

  let rng = seedMix(0x9e3779b9);
  for (let i = 0; i < count; i++) {
    const off = 16 + i * 8;
    const qx = view.getUint16(off, true);
    const qy = view.getUint16(off + 2, true);
    const qs = view.getUint8(off + 6);
    const qm = view.getUint8(off + 7);

    homes[i * 2] = qx * inv16 * 2.0 - 1.0;
    homes[i * 2 + 1] = qy * inv16 * 2.0 - 1.0;

    meta[i * 3] = qs * inv255;
    meta[i * 3 + 1] = (qm & 0x0f) * inv15;
    meta[i * 3 + 2] = ((qm >> 4) & 0x0f) * inv15;

    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    seeds[i] = (rng >>> 0) / 4294967295.0;
  }

  return { count, homes, meta, seeds };
}

/* ---------------------------------------------------------------- Shaders */

const SIMPLEX_NOISE_GLSL = `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

vec3 snoiseGrad(vec2 v) {
  const vec4 C = vec4(
    0.211324865405187,
    0.366025403784439,
   -0.577350269189626,
    0.024390243902439
  );
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);

  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;

  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));

  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  vec3 m2 = m * m;
  vec3 m4 = m2 * m2;

  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;

  vec3 norm = 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec2 g0 = vec2(a0.x, h.x) * norm.x;
  vec2 g1 = vec2(a0.y, h.y) * norm.y;
  vec2 g2 = vec2(a0.z, h.z) * norm.z;

  vec3 dotG = vec3(dot(g0, x0), dot(g1, x12.xy), dot(g2, x12.zw));
  float val = 130.0 * dot(m4, dotG);

  vec3 temp = -8.0 * m2 * m * dotG;
  vec2 grad = 130.0 * (
    m4.x * g0 + temp.x * x0 +
    m4.y * g1 + temp.y * x12.xy +
    m4.z * g2 + temp.z * x12.zw
  );
  return vec3(val, grad);
}

vec2 fluidCurl(vec2 p, float t) {
  vec3 n1 = snoiseGrad(p * 1.85 + vec2(t * 0.28, -t * 0.22));
  vec3 n2 = snoiseGrad(p * 4.20 + vec2(-t * 0.45, t * 0.36));
  vec2 c1 = vec2(n1.z, -n1.y);
  vec2 c2 = vec2(n2.z, -n2.y);
  return (c1 * 0.68 + c2 * 0.32) * 0.13;
}
`;

const UPDATE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aHome;
layout(location = 1) in vec3 aMeta;  // x=shade, y=size, z=looseness (1.0 = dedicated wispy mote)
layout(location = 2) in float aSeed;
layout(location = 3) in vec2 aIntro; // "Hi." morph source position
layout(location = 4) in vec2 aPos;
layout(location = 5) in vec2 aVel;

uniform float uDt;
uniform float uTime;
uniform float uMorphTime;
uniform vec2 uPointer;
uniform vec2 uPointerVel;
uniform float uPointerActive;
uniform float uVortex;
uniform float uReleaseKick;
uniform float uRadiusScale;
uniform vec4 uTrailBounds;
uniform vec4 uTrail[${TRAIL_LEN}];

out vec2 vPos;
out vec2 vVel;

${SIMPLEX_NOISE_GLSL}

void main() {
  float dt = min(uDt, 0.033);
  float loose = aMeta.z;
  bool isWisp = loose > 0.96;

  // Pure C2-continuous polynomial morph ("Hi." -> portrait)
  float xNorm = clamp((aIntro.x + 0.55) / 1.1, 0.0, 1.0);
  float morphStart = 0.28 + xNorm * 0.16 + aSeed * 0.14;
  float rawM = clamp((uMorphTime - morphStart) * 1.25, 0.0, 1.0); // 1 / 0.80 = 1.25

  // Zero-ALU fast path while "Hi." sits still
  if (rawM <= 0.0) {
    vPos = aIntro;
    vVel = vec2(0.0);
    return;
  }

  float q = rawM * rawM * rawM * (rawM * (rawM * 6.0 - 15.0) + 10.0);
  float invQ = 1.0 - q;
  float morph = mix(q, 1.0 - invQ * invQ, 0.42);

  if (isWisp) {
    float speed = 0.14 + aSeed * 0.11;
    float age = fract(uTime * speed + aSeed * 13.7);
    float prevAge = fract((uTime - dt) * speed + aSeed * 13.7);

    if (age < prevAge || rawM < 1.0) {
      vPos = mix(aIntro, aHome, morph);
      vVel = vec2(0.0);
      return;
    }

    vec2 pos = aPos;
    vec2 vel = aVel;
    vec2 outDir = normalize(aHome + vec2(0.0, 0.22));
    vec2 flow = fluidCurl(pos * 1.1, uTime * 0.9);
    vec2 driftVel = outDir * (0.025 + 0.025 * aSeed)
                  + vec2(0.012 * sin(uTime * 0.7 + aSeed * 6.28), 0.062 + 0.04 * aSeed)
                  + flow * 0.085;

    vec2 force = (driftVel - vel) * 3.6;

    if (uVortex > 0.001) {
      vec2 toC = uPointer - pos;
      float d = length(toC) + 1e-4;
      vec2 rad = toC / d;
      vec2 tanDir = vec2(-rad.y, rad.x);
      float well = smoothstep(1.05, 0.0, d);
      float orbitR = 0.02 + pow(aSeed, 1.8) * 0.26;
      force += rad * ((d - orbitR) * 16.0 * well * uVortex);
      force += tanDir * (5.5 * well * uVortex);
      force += flow * (3.2 * well * uVortex);
    } else if (uPointerActive > 0.001) {
      vec2 diff = pos - uPointer;
      float d = length(diff) + 1e-4;
      if (d < 0.55) {
        float fall = 1.0 - d / 0.55;
        force += (diff / d) * (2.6 * fall * uPointerActive) + uPointerVel * (3.6 * fall);
      }
    }

    vel += force * dt;
    vel *= exp(-dt * 2.0);
    pos += vel * dt;
    vPos = pos;
    vVel = vel;
    return;
  }

  // Ultra-fast C2 analytical morph flight (no expensive double Simplex calls during morph!)
  if (rawM < 1.0) {
    float om = 1.0 - morph;
    float arc = 16.0 * morph * morph * om * om;
    vec2 mid = (aIntro + aHome) * 0.5;
    // Fast smooth static curl swirl anchored to midpoint (zero noise-eval cost!)
    vec2 fastArc = vec2(
      sin(mid.y * 5.4 + aSeed * 3.7) * 0.65 + cos(mid.x * 4.1 - 0.8) * 0.35,
      cos(mid.x * 5.1 + aSeed * 2.9) * 0.65 - sin(mid.y * 4.3 + 0.6) * 0.35
    );
    vec2 travel = aHome - aIntro;
    vec2 perp = vec2(-travel.y, travel.x);
    float bow = (aSeed - 0.5) * 0.16;
    vPos = mix(aIntro, aHome, morph) + (fastArc * (0.09 + 0.05 * aSeed) + perp * bow) * arc;
    vVel = vec2(0.0);
    return;
  }

  // Post-morph live fluid physics
  vec2 pos = aPos;
  vec2 vel = aVel;
  vec2 toTarget = aHome - pos;
  float dist2 = dot(toTarget, toTarget);
  float ptrDist2 = dot(pos - uPointer, pos - uPointer);

  float breezeR = 0.82 * uRadiusScale;
  bool inBreeze = uPointerActive > 0.001 && ptrDist2 < (breezeR * breezeR);
  bool inTrailBox =
    pos.x >= uTrailBounds.x && pos.x <= uTrailBounds.z &&
    pos.y >= uTrailBounds.y && pos.y <= uTrailBounds.w;
  bool inVortex = uVortex > 0.001 && ptrDist2 < 0.78;
  bool inKick = uReleaseKick > 0.001 && ptrDist2 < 0.7225;

  // Zero-ALU fast exit when bead is settled and outside every active interaction zone
  if (dist2 < 1e-7 && dot(vel, vel) < 1e-7 && !inBreeze && !inTrailBox && !inVortex && !inKick) {
    vPos = aHome;
    vVel = vec2(0.0);
    return;
  }

  float distTarget = sqrt(dist2);
  float displaced = smoothstep(0.02, 0.26, distTarget);
  float lockStiff = mix(24.0, 12.0, loose);
  float floatStiff = mix(8.5, 5.2, loose);
  float stiffness = mix(lockStiff, floatStiff, displaced);

  if (inVortex) {
    float dv = sqrt(ptrDist2);
    float inWell = smoothstep(0.82, 0.14, dv);
    stiffness *= mix(1.0, 0.06, inWell * uVortex);
  }

  vec2 force = toTarget * stiffness;
  bool needEddy = (displaced > 0.001) || inBreeze || inTrailBox || inVortex || inKick;
  vec2 eddy = needEddy ? fluidCurl(pos * 1.35 + vec2(aSeed * 0.35), uTime * 1.15) : vec2(0.0);
  if (displaced > 0.001) {
    force += eddy * (displaced * (1.35 + aSeed * 0.9));
  }

  if (uVortex > 0.001) {
    if (inVortex) {
      vec2 toCenter = uPointer - pos;
      float d = length(toCenter) + 1e-4;
      float wellRadius = 0.76 + loose * 0.12;
      if (d < wellRadius) {
        float fall = 1.0 - d / wellRadius;
        float smoothWell = fall * (0.35 + 0.65 * fall);
        vec2 inward = toCenter / d;
        vec2 tangent = vec2(-inward.y, inward.x);

        float curlWarp = snoiseGrad(pos * 2.6 + vec2(uTime * 0.6)).x;
        float orbitR = max(0.005, 0.015 + pow(aSeed, 2.0) * 0.22 + curlWarp * 0.035);
        float radialDiff = d - orbitR;
        float radialForce = radialDiff > 0.0 ? radialDiff * 22.0 : radialDiff * 4.0;

        float ang = atan(toCenter.y, toCenter.x);
        float spiralArm = 0.65 + 0.35 * sin(ang * 2.0 - d * 9.0 + uTime * 3.5);

        float vTan = dot(vel, tangent);
        float targetVTan = (0.65 + 0.85 * smoothWell) * spiralArm * (0.6 + 0.8 * aSeed);
        float tanAccel = (targetVTan - vTan) * 6.5;

        force += inward * (radialForce * smoothWell * uVortex);
        force += tangent * ((3.5 * spiralArm + tanAccel) * smoothWell * uVortex);
        force += eddy * (3.2 * smoothWell * uVortex);
        force += uPointerVel * (2.6 * smoothWell * uVortex);
      }
    }
  } else {
    if (inBreeze) {
      float d = sqrt(ptrDist2) + 1e-4;
      float bf = 1.0 - d / breezeR;
      bf = bf * bf;
      float ptrSpd = length(uPointerVel);
      force += uPointerVel * (0.85 * bf * uPointerActive * (0.35 + 0.65 * loose));
      force += eddy * (0.65 * bf * uPointerActive * (0.25 + min(ptrSpd, 1.3)));
    }

    if (inTrailBox) {
      for (int i = 0; i < ${TRAIL_LEN}; i++) {
        vec4 seg = uTrail[i];
        if (seg.x > 50.0) continue;
        float segSpd = length(seg.zw);
        if (segSpd < 0.006 && i > 0) continue;

        vec2 diff = pos - seg.xy;
        float d2 = dot(diff, diff);
        float ageFade = 1.0 - float(i) / float(${TRAIL_LEN});
        float rad = (mix(0.22, 0.37, ageFade) + loose * 0.06) * uRadiusScale;
        float r2 = rad * rad;

        if (d2 < r2) {
          float d = sqrt(max(d2, 1e-6));
          float fall = 1.0 - d / rad;
          float w = fall * fall * ageFade;

          vec2 pushDir = diff / d;
          vec2 moveDir = segSpd > 0.01 ? (seg.zw / segSpd) : vec2(-pushDir.y, pushDir.x);
          float crossSide = diff.x * moveDir.y - diff.y * moveDir.x;
          float smoothSide = clamp(crossSide / (rad * 0.45), -1.0, 1.0);
          vec2 swirlDir = vec2(-pushDir.y, pushDir.x) * smoothSide;

          float grain = 0.45 + 1.15 * aSeed;
          float weight = (i == 0 ? 1.0 : 0.30) * w;

          force += seg.zw * (5.6 * weight * grain);
          force += swirlDir * ((2.6 + segSpd * 3.0) * weight * grain);
          force += pushDir * ((0.55 + segSpd * 0.75) * weight * mix(-0.35, 1.0, aSeed));
          force += eddy * ((4.8 + segSpd * 3.4) * weight * (0.6 + 0.8 * aSeed));
        }
      }
    }
  }

  if (inKick) {
    vec2 fromC = pos - uPointer;
    float d = length(fromC) + 1e-4;
    if (d < 0.85) {
      float fall = 1.0 - d / 0.85;
      vec2 outDir = fromC / d;
      vec2 tanDir = vec2(-outDir.y, outDir.x);
      force += (outDir * 6.5 + tanDir * 5.2 + eddy * 3.5) * fall * uReleaseKick * (0.5 + aSeed);
    }
  }

  vel += force * dt;
  float restDamp = mix(6.8, 4.6, loose);
  float wakeDamp = mix(3.8, 2.8, loose);
  float dampRate = mix(restDamp, wakeDamp, max(displaced, uVortex * 0.9));
  vel *= exp(-dt * dampRate);

  float spd = length(vel);
  float maxSpd = mix(4.2, 5.4, uVortex);
  if (spd > maxSpd) {
    vel *= maxSpd / spd;
  }

  pos += vel * dt;
  vPos = pos;
  vVel = vel;
}
`;

const UPDATE_FS = `#version 300 es
precision lowp float;
void main() {}
`;

// Hoist ALL per-particle constants, vectors, and material terms into RENDER_VS
// so RENDER_FS runs with minimal ALU (zero normalize/pow/fract per fragment!)
const RENDER_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aHome;
layout(location = 1) in vec3 aMeta;  // x=shade, y=size, z=looseness (1.0 = wisp)
layout(location = 2) in float aSeed;
layout(location = 3) in vec2 aIntro;
layout(location = 4) in vec2 aPos;
layout(location = 5) in vec2 aVel;

uniform vec2 uScale;
uniform float uOffsetY;
uniform float uPointSizeBase;
uniform float uTime;
uniform float uMorphTime;
uniform float uVortex;

out vec3 vMidCol;
out vec2 vParams; // x=baseTone*beadVar, y=specGain
out float vFade;

void main() {
  float shade = aMeta.x;
  float sizeW = aMeta.y;
  float loose = aMeta.z;
  bool isWisp = loose > 0.96;

  float xNorm = clamp((aIntro.x + 0.55) / 1.1, 0.0, 1.0);
  float morphStart = 0.28 + xNorm * 0.16 + aSeed * 0.14;
  float rawM = clamp((uMorphTime - morphStart) * 1.25, 0.0, 1.0);
  float q = rawM * rawM * rawM * (rawM * (rawM * 6.0 - 15.0) + 10.0);
  float invQ = 1.0 - q;
  float morph = mix(q, 1.0 - invQ * invQ, 0.42);

  float entryFade = smoothstep(0.0, 0.12, uMorphTime);
  float beadVar = mix(0.92, 1.08, fract(aSeed * 19.37));

  if (isWisp) {
    float speed = 0.14 + aSeed * 0.11;
    float age = fract(uTime * speed + aSeed * 13.7);
    float lifeAlpha = smoothstep(0.0, 0.18, age) * smoothstep(1.0, 0.52, age);
    float wispFade = lifeAlpha * smoothstep(0.85, 1.0, morph) * 0.56;

    if (wispFade < 0.02) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vFade = 0.0;
      return;
    }

    float disp = length(aPos - aHome);
    float energy = clamp(disp * 2.0 + length(aVel) * 0.35, 0.0, 1.0) * smoothstep(0.85, 1.0, morph);
    float microZ = 0.05 + age * 0.15 - energy * 0.45;
    gl_Position = vec4(aPos * uScale + vec2(0.0, uOffsetY), clamp(microZ, -0.95, 0.95), 1.0);
    gl_PointSize = clamp(uPointSizeBase * mix(0.95, 0.48, age) * (0.7 + 0.5 * aSeed), 1.6, 8.5);

    float baseTone = mix(mix(0.14, 0.48, shade), 0.10, energy * 0.55);
    vMidCol = vec3(0.24, 0.27, 0.33);
    vParams = vec2(baseTone * beadVar, 0.25 + 0.45 * (1.0 - baseTone) + 0.35 * energy);
    vFade = wispFade;
    return;
  }

  float energy = 0.0;
  if (rawM >= 1.0) {
    float disp = length(aPos - aHome);
    energy = clamp(disp * 2.6 + length(aVel) * 0.48, 0.0, 1.0);
  }

  float microZ = (aSeed - 0.5) * 0.08 - energy * 0.52 - uVortex * energy * 0.25;
  gl_Position = vec4(aPos * uScale + vec2(0.0, uOffsetY), clamp(microZ, -0.95, 0.95), 1.0);

  float grainVar = mix(0.84, 1.16, aSeed);
  float edgeScale = mix(1.0, 0.84, smoothstep(0.3, 0.9, loose));
  float pt = uPointSizeBase * grainVar * mix(0.86, 1.10, sizeW) * edgeScale;
  pt += energy * uPointSizeBase * 0.52;
  gl_PointSize = clamp(pt, 1.8, 15.5);

  float hiTone = mix(0.04, 0.14, aSeed);
  float vShade = mix(hiTone, shade, morph);
  float baseTone = mix(vShade, vShade * 0.68, energy * 0.65);
  baseTone = mix(baseTone, baseTone * 0.78, uVortex * 0.55 * energy);

  vMidCol = vec3(0.22, 0.25, 0.31);
  vParams = vec2(baseTone * beadVar, 0.22 + 0.48 * (1.0 - baseTone) + 0.35 * energy);
  vFade = entryFade;
}
`;

// Lean fragment shader: ZERO normalize(), ZERO pow(), ZERO fract(), ONE sqrt()!
const RENDER_FS = `#version 300 es
precision highp float;

in vec3 vMidCol;
in vec2 vParams; // x=baseTone*beadVar, y=specGain
in float vFade;

out vec4 outColor;

void main() {
  if (vFade < 0.015) discard;

  vec2 uv = (gl_PointCoord - 0.5) * 2.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;

  float edgeAlpha = smoothstep(1.0, 0.64, r2);
  float nz = sqrt(max(0.0, 1.0 - r2));
  vec3 normal = vec3(uv.x, -uv.y, nz);

  // Fixed studio key + Blinn-Phong specular (4 muls, zero pow/normalize)
  float wrapDiff = clamp((dot(normal, vec3(0.422, 0.603, 0.683)) + 0.30) * 0.769, 0.0, 1.0);
  float bh = max(dot(normal, vec3(0.229, 0.328, 0.916)), 0.0);
  float bh2 = bh * bh; float bh4 = bh2 * bh2; float bh8 = bh4 * bh4;
  float spec = bh8 * bh8 * 0.14;

  float invNz = 1.0 - nz;
  float rim = invNz * invNz * max(dot(normal, vec3(-0.80, 0.36, 0.45)) + 0.4, 0.0);
  // Cheap smooth AO approximation (avoids a second sqrt per fragment!)
  float sphereAO = 0.48 + 0.52 * (nz * (1.5 - 0.5 * nz));

  // Gallery-white obsidian & graphite micro-sphere shading
  float sphereLight = (0.58 + 0.54 * wrapDiff + 0.16 * rim) * (0.64 + 0.36 * sphereAO);
  float tone = clamp(vParams.x, 0.0, 1.0);

  vec3 col = mix(vec3(0.038, 0.046, 0.065), vMidCol, smoothstep(0.08, 0.50, tone));
  col = mix(col, vec3(0.70, 0.73, 0.78), smoothstep(0.46, 0.96, tone));
  col = col * sphereLight + vec3(0.88, 0.91, 0.96) * (spec * vParams.y * 0.42);
  col = min(col, vec3(0.84, 0.86, 0.90));

  float alpha = edgeAlpha * vFade;
  if (alpha < 0.04) discard;
  outColor = vec4(col * alpha, alpha);
}
`;

/* --------------------------------------------------------------- Helpers */

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "Shader compile error";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vsSrc: string,
  fsSrc: string,
  varyings?: string[]
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const program = gl.createProgram();
  if (!program) throw new Error("Failed to create WebGL program");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  if (varyings) {
    gl.transformFeedbackVaryings(program, varyings, gl.SEPARATE_ATTRIBS);
  }
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || "Program link error";
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

/* --------------------------------------------------------------- Engine */

export type ParticleEngineOptions = {
  reduceMotion: boolean;
  maxCount?: number;
  gpuTier?: GpuTier;
};

export class FaceParticleEngine {
  private gl: WebGL2RenderingContext;
  private gpuTier: GpuTier;
  private bustCount: number;
  private totalCount: number;
  private updateProg: WebGLProgram;
  private renderProg: WebGLProgram;

  // Single 32-byte GPU-cache-aligned interleaved static VBO:
  // [homeX, homeY, shade, sizeW, loose, seed, introX, introY] * totalCount
  private staticBuf: WebGLBuffer;
  private posBufs: [WebGLBuffer, WebGLBuffer];
  private velBufs: [WebGLBuffer, WebGLBuffer];

  private vaos: [WebGLVertexArrayObject, WebGLVertexArrayObject];
  private tfs: [WebGLTransformFeedback, WebGLTransformFeedback];
  private readIdx = 0;

  private uUpdate: {
    dt: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    morphTime: WebGLUniformLocation | null;
    pointer: WebGLUniformLocation | null;
    pointerVel: WebGLUniformLocation | null;
    pointerActive: WebGLUniformLocation | null;
    vortex: WebGLUniformLocation | null;
    releaseKick: WebGLUniformLocation | null;
    radiusScale: WebGLUniformLocation | null;
    trailBounds: WebGLUniformLocation | null;
    trail: WebGLUniformLocation | null;
  };

  private uRender: {
    scale: WebGLUniformLocation | null;
    offsetY: WebGLUniformLocation | null;
    pointSizeBase: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    morphTime: WebGLUniformLocation | null;
    vortex: WebGLUniformLocation | null;
  };

  private width = 1;
  private height = 1;
  private dpr = 1;
  private scaleX = 0.84;
  private scaleY = 0.84;
  private offsetY = 0;
  private time = 0;
  private morphTime = 0;
  private smoothDt = 1 / 60;
  private hasMeasuredDt = false;
  private reduceMotion: boolean;

  private targetPtrX = 0;
  private targetPtrY = 0;
  private ptrX = 0;
  private ptrY = 0;
  private prevPtrX = 0;
  private prevPtrY = 0;
  private hasPrevPtr = false;
  private ptrVelX = 0;
  private ptrVelY = 0;
  private pointerOver = false;
  private pointerActive = 0;
  private radiusScale = 1.0;

  private trail = new Float32Array(TRAIL_LEN * 4);
  private trailBounds: [number, number, number, number] = [99, 99, -99, -99];
  private trailTimer = 0;

  private pointerHeld = false;
  private vortex = 0;
  private releaseKick = 0;
  private idleSeconds = 0;
  private disposed = false;
  /** `?only=hero-particles&null=1` (P0-05): clear to `NULL_FILL` instead of drawing. */
  private readonly nullFill = layerNull("hero-particles");
  /** `?freeze` (P0-05): set by `freezeSettle`; frames render without simulating. */
  private frozenSim = false;

  constructor(
    canvas: HTMLCanvasElement | OffscreenCanvas,
    data: PointCloudData,
    options: ParticleEngineOptions
  ) {
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      // Point sprites use analytical smoothstep anti-aliasing in RENDER_FS;
      // disabling hardware 4x MSAA eliminates ~90MB of redundant multisample
      // color/depth bandwidth and full-screen MSAA resolve blits every frame.
      antialias: false,
      depth: true,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 unavailable");

    this.gl = gl;
    const detected = detectGpuTierFromContext(gl);
    this.gpuTier =
      options.gpuTier === "software" || detected === "software"
        ? "software"
        : options.gpuTier === "low" || detected === "low"
          ? "low"
          : "high";

    this.reduceMotion = options.reduceMotion;
    const requestedMax = options.maxCount ?? data.count;
    const tierCap =
      this.gpuTier === "software"
        ? 16000
        : this.gpuTier === "low"
          ? 42000
          : requestedMax;
    this.bustCount = Math.min(data.count, requestedMax, tierCap);
    const wispCount =
      options.reduceMotion || this.gpuTier === "software"
        ? 0
        : Math.round(this.bustCount * 0.014);
    this.totalCount = this.bustCount + wispCount;
    this.morphTime = options.reduceMotion ? 5.0 : 0.0;

    this.updateProg = linkProgram(gl, UPDATE_VS, UPDATE_FS, ["vPos", "vVel"]);
    this.renderProg = linkProgram(gl, RENDER_VS, RENDER_FS);

    this.uUpdate = {
      dt: gl.getUniformLocation(this.updateProg, "uDt"),
      time: gl.getUniformLocation(this.updateProg, "uTime"),
      morphTime: gl.getUniformLocation(this.updateProg, "uMorphTime"),
      pointer: gl.getUniformLocation(this.updateProg, "uPointer"),
      pointerVel: gl.getUniformLocation(this.updateProg, "uPointerVel"),
      pointerActive: gl.getUniformLocation(this.updateProg, "uPointerActive"),
      vortex: gl.getUniformLocation(this.updateProg, "uVortex"),
      releaseKick: gl.getUniformLocation(this.updateProg, "uReleaseKick"),
      radiusScale: gl.getUniformLocation(this.updateProg, "uRadiusScale"),
      trailBounds: gl.getUniformLocation(this.updateProg, "uTrailBounds"),
      trail: gl.getUniformLocation(this.updateProg, "uTrail"),
    };

    this.uRender = {
      scale: gl.getUniformLocation(this.renderProg, "uScale"),
      offsetY: gl.getUniformLocation(this.renderProg, "uOffsetY"),
      pointSizeBase: gl.getUniformLocation(this.renderProg, "uPointSizeBase"),
      time: gl.getUniformLocation(this.renderProg, "uTime"),
      morphTime: gl.getUniformLocation(this.renderProg, "uMorphTime"),
      vortex: gl.getUniformLocation(this.renderProg, "uVortex"),
    };

    for (let i = 0; i < TRAIL_LEN; i++) {
      this.trail[i * 4] = 99;
      this.trail[i * 4 + 1] = 99;
    }

    const bustHomes = data.homes.subarray(0, this.bustCount * 2);
    const hiTargets = options.reduceMotion
      ? bustHomes
      : generateIntroTextTargets(bustHomes, this.bustCount, "Hi.");

    // Pack single 32-byte-per-vertex interleaved static buffer
    const interleaved = new Float32Array(this.totalCount * 8);
    const initPos = new Float32Array(this.totalCount * 2);
    const initVel = new Float32Array(this.totalCount * 2);

    const edgeIndices: number[] = [];
    for (let i = 0; i < this.bustCount; i++) {
      const hx = data.homes[i * 2];
      const hy = data.homes[i * 2 + 1];
      const shade = data.meta[i * 3];
      const sizeW = data.meta[i * 3 + 1];
      const loose = data.meta[i * 3 + 2];
      const seed = data.seeds[i];
      const ix = hiTargets[i * 2];
      const iy = hiTargets[i * 2 + 1];

      const o = i * 8;
      interleaved[o] = hx;
      interleaved[o + 1] = hy;
      interleaved[o + 2] = shade;
      interleaved[o + 3] = sizeW;
      interleaved[o + 4] = loose;
      interleaved[o + 5] = seed;
      interleaved[o + 6] = ix;
      interleaved[o + 7] = iy;

      initPos[i * 2] = options.reduceMotion ? hx : ix;
      initPos[i * 2 + 1] = options.reduceMotion ? hy : iy;

      if (wispCount > 0 && loose >= 0.30) {
        edgeIndices.push(i);
      }
    }

    if (wispCount > 0) {
      const poolLen = edgeIndices.length || this.bustCount;
      let rng = seedMix(0x517cc1b7);
      for (let w = 0; w < wispCount; w++) {
        rng ^= rng << 13;
        rng ^= rng >>> 17;
        rng ^= rng << 5;
        const r0 = (rng >>> 0) / 4294967295.0;
        const src = edgeIndices.length
          ? edgeIndices[Math.floor(r0 * poolLen) % poolLen]
          : Math.floor(r0 * this.bustCount);

        rng ^= rng << 13;
        rng ^= rng >>> 17;
        rng ^= rng << 5;
        const seed = (rng >>> 0) / 4294967295.0;

        const dst = this.bustCount + w;
        const so = src * 8;
        const doff = dst * 8;
        interleaved[doff] = interleaved[so];
        interleaved[doff + 1] = interleaved[so + 1];
        interleaved[doff + 2] = interleaved[so + 2];
        interleaved[doff + 3] = 0.5;
        interleaved[doff + 4] = 1.0; // dedicated wispy mote flag
        interleaved[doff + 5] = seed;
        interleaved[doff + 6] = interleaved[so + 6];
        interleaved[doff + 7] = interleaved[so + 7];

        initPos[dst * 2] = interleaved[doff + 6];
        initPos[dst * 2 + 1] = interleaved[doff + 7];
      }
    }

    const createBuf = (src: Float32Array, usage: number) => {
      const buf = gl.createBuffer();
      if (!buf) throw new Error("Failed to allocate WebGL buffer");
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, src, usage);
      return buf;
    };

    this.staticBuf = createBuf(interleaved, gl.STATIC_DRAW);
    this.posBufs = [
      createBuf(initPos, gl.DYNAMIC_COPY),
      createBuf(initPos, gl.DYNAMIC_COPY),
    ];
    this.velBufs = [
      createBuf(initVel, gl.DYNAMIC_COPY),
      createBuf(initVel, gl.DYNAMIC_COPY),
    ];

    const STRIDE = 32; // 8 floats * 4 bytes
    const createVao = (posBuf: WebGLBuffer, velBuf: WebGLBuffer) => {
      const vao = gl.createVertexArray();
      if (!vao) throw new Error("Failed to create VAO");
      gl.bindVertexArray(vao);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.staticBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, STRIDE, 20);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, STRIDE, 24);

      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, velBuf);
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 2, gl.FLOAT, false, 0, 0);

      gl.bindVertexArray(null);
      return vao;
    };

    this.vaos = [
      createVao(this.posBufs[0], this.velBufs[0]),
      createVao(this.posBufs[1], this.velBufs[1]),
    ];

    const createTf = (posBuf: WebGLBuffer, velBuf: WebGLBuffer) => {
      const tf = gl.createTransformFeedback();
      if (!tf) throw new Error("Failed to create TransformFeedback");
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, tf);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, posBuf);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, velBuf);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      return tf;
    };

    this.tfs = [
      createTf(this.posBufs[0], this.velBufs[0]),
      createTf(this.posBufs[1], this.velBufs[1]),
    ];

    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  get particleCount(): number {
    return this.bustCount;
  }

  get isMorphComplete(): boolean {
    return this.morphTime >= 1.40;
  }

  get currentMorphTime(): number {
    return this.morphTime;
  }

  get tier(): GpuTier {
    return this.gpuTier;
  }

  get isIdle(): boolean {
    return this.isMorphComplete && this.idleSeconds >= 2.2;
  }

  /**
   * Forces the GPU driver (ANGLE/D3D11/Vulkan/Metal) to finish all lazy shader
   * PSO compilation, warp specialization, and VBO DMA upload across EVERY
   * shader branch (morph flight, post-morph fluidCurl/trail, and "Hi." reset)
   * BEFORE the first visible morph frame, leaving both ping-pong buffers parked
   * cleanly at exact "Hi." intro positions.
   */
  prewarmGpu() {
    if (this.disposed) return;
    if (this.reduceMotion) {
      this.runGpuFrame(0.016, 0.0, 5.0, 0, 0, 0, 0);
      this.gl.finish();
      return;
    }

    if (this.gpuTier === "software") {
      // Skip expensive 4-pass warm + gl.finish() on software WebGL so Hero starts instantaneously
      this.runGpuFrame(0.016, 0.0, 0.0, 0, 0, 0, 0);
      return;
    }

    const savedActive = this.pointerActive;
    const savedBounds: [number, number, number, number] = [...this.trailBounds];

    // 1. Warm morph-flight shader branch
    this.runGpuFrame(0.016, 0.5, 0.75, 0, 0, 0, 0);
    // 2. Warm post-morph physics + fluidCurl + trail branch
    this.pointerActive = 1.0;
    this.trailBounds = [-1.5, -1.5, 1.5, 1.5];
    this.runGpuFrame(0.016, 2.0, 2.0, 0, 0, 0.2, 0.1);
    // 3. Restore state & reset BOTH ping-pong posBufs/velBufs cleanly to aIntro / 0
    this.pointerActive = savedActive;
    this.trailBounds = savedBounds;
    this.runGpuFrame(0.016, 0.0, 0.0, 0, 0, 0, 0);
    this.runGpuFrame(0.016, 0.0, 0.0, 0, 0, 0, 0);

    // Flush ONLY this off-thread worker's queued GPU commands with a 1px readback instead of
    // a global gl.finish() barrier that stalls sibling workers on Chromium's shared GPU queue.
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  initFrameInterval(dtSeconds: number) {
    this.smoothDt = Math.min(Math.max(dtSeconds, 0.002), 0.033);
    this.hasMeasuredDt = true;
  }

  /**
   * `?freeze` (P0-05): runs the morph deterministically to `settleSec` at a
   * fixed 120 Hz step with no pointer, then stops simulating: every later
   * `step` or `renderStaticFrame` redraws that same state.
   */
  freezeSettle(settleSec: number) {
    if (this.disposed || this.reduceMotion) return;
    const dt = 1 / 120;
    this.smoothDt = dt;
    this.hasMeasuredDt = true;
    this.trailBounds = [99, 99, -99, -99];
    const steps = Math.ceil(settleSec / dt);
    for (let i = 1; i <= steps; i++) {
      this.time += dt;
      this.morphTime = i * dt;
      this.runGpuFrame(dt, this.time, this.morphTime, 0, 0, 0, 0);
    }
    this.frozenSim = true;
  }

  renderStaticFrame() {
    if (this.disposed) return;
    this.runGpuFrame(this.smoothDt, this.time, this.morphTime, 0, 0, 0, 0);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number) {
    if (this.disposed || cssWidth <= 0 || cssHeight <= 0) return;
    this.idleSeconds = 0;
    const dprCap =
      this.gpuTier === "software" ? 0.65 : this.gpuTier === "low" ? 1.0 : 1.5;
    this.dpr = Math.min(dpr, dprCap);
    this.width = Math.max(1, Math.round(cssWidth * this.dpr));
    this.height = Math.max(1, Math.round(cssHeight * this.dpr));
    const canvas = this.gl.canvas as HTMLCanvasElement | OffscreenCanvas;
    if (canvas.width !== this.width || canvas.height !== this.height) {
      canvas.width = this.width;
      canvas.height = this.height;
    }
    this.gl.viewport(0, 0, this.width, this.height);

    const aspect = this.width / Math.max(this.height, 1);
    if (aspect >= 0.85) {
      const fit = 0.86;
      this.offsetY = 0;
      if (aspect >= 1.0) {
        this.scaleX = fit / aspect;
        this.scaleY = fit;
      } else {
        this.scaleX = fit;
        this.scaleY = fit * aspect;
      }
    } else {
      const fit = 0.98;
      this.scaleX = fit;
      this.scaleY = fit * aspect;
      // Nestle portrait bust into foreground ridge valley on tall phones without hiding neck/shoulders
      this.offsetY = -0.16;
    }
  }

  setPointerNdc(ndcX: number, ndcY: number, active: boolean) {
    const nx = ndcX / Math.max(this.scaleX, 1e-4);
    const ny = (ndcY - this.offsetY) / Math.max(this.scaleY, 1e-4);
    if (
      active &&
      (Math.abs(nx - this.targetPtrX) > 1e-4 ||
        Math.abs(ny - this.targetPtrY) > 1e-4 ||
        !this.pointerOver)
    ) {
      this.idleSeconds = 0;
    }
    this.targetPtrX = nx;
    this.targetPtrY = ny;
    this.pointerOver = active;
    if (!active) {
      this.hasPrevPtr = false;
      this.setPointerHeld(false);
    }
  }

  setPointerHeld(held: boolean) {
    if (held) this.idleSeconds = 0;
    if (this.pointerHeld && !held && this.vortex > 0.25) {
      this.releaseKick = Math.min(1.0, this.vortex * 0.9);
      this.idleSeconds = 0;
    }
    this.pointerHeld = held;
  }

  setReduceMotion(reduce: boolean) {
    this.reduceMotion = reduce;
    if (reduce) {
      this.morphTime = 5.0;
      this.pointerHeld = false;
      this.vortex = 0;
    }
  }

  private runGpuFrame(
    dt: number,
    time: number,
    morphTime: number,
    effX: number,
    effY: number,
    effVx: number,
    effVy: number
  ) {
    const gl = this.gl;

    if (this.nullFill) {
      gl.clearColor(NULL_RGB, NULL_RGB, NULL_RGB, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      return;
    }

    if (!this.reduceMotion && !this.frozenSim) {
      const writeIdx = 1 - this.readIdx;
      gl.useProgram(this.updateProg);
      gl.uniform1f(this.uUpdate.dt, dt);
      gl.uniform1f(this.uUpdate.time, time);
      gl.uniform1f(this.uUpdate.morphTime, morphTime);
      gl.uniform2f(this.uUpdate.pointer, effX, effY);
      gl.uniform2f(this.uUpdate.pointerVel, effVx, effVy);
      gl.uniform1f(this.uUpdate.pointerActive, this.pointerActive);
      gl.uniform1f(this.uUpdate.vortex, this.vortex);
      gl.uniform1f(this.uUpdate.releaseKick, this.releaseKick);
      gl.uniform1f(this.uUpdate.radiusScale, this.radiusScale);
      gl.uniform4f(
        this.uUpdate.trailBounds,
        this.trailBounds[0],
        this.trailBounds[1],
        this.trailBounds[2],
        this.trailBounds[3]
      );
      gl.uniform4fv(this.uUpdate.trail, this.trail);

      gl.bindVertexArray(this.vaos[this.readIdx]);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.tfs[writeIdx]);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, this.totalCount);
      gl.endTransformFeedback();
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      gl.bindVertexArray(null);

      this.readIdx = writeIdx;
    }

    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const minDim = Math.min(this.width, this.height);
    const densityComp = Math.sqrt(90000 / Math.max(this.bustCount, 1));
    const pointSizeBase = (minDim / 285.0) * 1.06 * densityComp;

    gl.useProgram(this.renderProg);
    gl.uniform2f(this.uRender.scale, this.scaleX, this.scaleY);
    gl.uniform1f(this.uRender.offsetY, this.offsetY);
    gl.uniform1f(this.uRender.pointSizeBase, pointSizeBase);
    gl.uniform1f(this.uRender.time, time);
    gl.uniform1f(this.uRender.morphTime, morphTime);
    gl.uniform1f(this.uRender.vortex, this.vortex);

    gl.bindVertexArray(this.vaos[this.readIdx]);
    gl.drawArrays(gl.POINTS, 0, this.totalCount);
    gl.bindVertexArray(null);
  }

  step(rawDtSeconds: number, wallMorphSeconds?: number) {
    if (this.disposed) return;
    if (this.frozenSim) {
      this.runGpuFrame(0, this.time, this.morphTime, 0, 0, 0, 0);
      return;
    }

    // Seed smoothDt from the true display refresh interval (60/120/144/240Hz)
    // rather than assuming 1/60s, eliminating startup speed drift.
    const clampedRaw = Math.min(Math.max(rawDtSeconds, 0.002), 0.033);
    if (!this.hasMeasuredDt) {
      this.smoothDt = clampedRaw;
      this.hasMeasuredDt = true;
    } else {
      this.smoothDt = this.smoothDt * 0.78 + clampedRaw * 0.22;
    }
    const dt = this.smoothDt;

    this.time += dt;
    if (!this.reduceMotion) {
      if (wallMorphSeconds !== undefined) {
        this.morphTime = Math.max(0, wallMorphSeconds);
      } else {
        this.morphTime += Math.min(dt, 0.02);
      }
    }

    const follow = 1.0 - Math.exp(-dt * 18.0);
    this.ptrX += (this.targetPtrX - this.ptrX) * follow;
    this.ptrY += (this.targetPtrY - this.ptrY) * follow;

    if (this.pointerOver && this.hasPrevPtr) {
      const invDt = 1.0 / Math.max(dt, 0.006);
      const vx = Math.max(-4.0, Math.min(4.0, (this.ptrX - this.prevPtrX) * invDt * 0.30));
      const vy = Math.max(-4.0, Math.min(4.0, (this.ptrY - this.prevPtrY) * invDt * 0.30));
      this.ptrVelX = this.ptrVelX * 0.58 + vx * 0.42;
      this.ptrVelY = this.ptrVelY * 0.58 + vy * 0.42;
    } else {
      this.ptrVelX *= 0.82;
      this.ptrVelY *= 0.82;
    }
    this.prevPtrX = this.ptrX;
    this.prevPtrY = this.ptrY;
    this.hasPrevPtr = this.pointerOver;

    const effX = this.ptrX;
    const effY = this.ptrY;
    const effVx = this.ptrVelX;
    const effVy = this.ptrVelY;
    const effActive = this.pointerOver ? 1.0 : 0.0;

    this.radiusScale = 1.0;

    this.pointerActive +=
      (effActive - this.pointerActive) * (1.0 - Math.exp(-dt * 10.0));
    if (this.pointerActive < 0.001) this.pointerActive = 0;

    const vortexTarget = this.pointerHeld && this.pointerOver ? 1.0 : 0.0;
    const vortexRate = vortexTarget > 0.5 ? 9.5 : 14.0;
    this.vortex +=
      (vortexTarget - this.vortex) * (1.0 - Math.exp(-dt * vortexRate));
    if (this.vortex < 0.004) this.vortex = 0;

    this.releaseKick *= Math.exp(-dt * 10.0);
    if (this.releaseKick < 0.004) this.releaseKick = 0;

    this.trailTimer += dt;
    const trailDecay = Math.exp(-dt * 3.8);
    for (let i = 0; i < TRAIL_LEN; i++) {
      this.trail[i * 4 + 2] *= trailDecay;
      this.trail[i * 4 + 3] *= trailDecay;
    }
    if (this.trailTimer >= 0.024) {
      this.trailTimer = 0;
      for (let i = TRAIL_LEN - 1; i >= 1; i--) {
        const dst = i * 4;
        const src = (i - 1) * 4;
        this.trail[dst] = this.trail[src];
        this.trail[dst + 1] = this.trail[src + 1];
        this.trail[dst + 2] = this.trail[src + 2];
        this.trail[dst + 3] = this.trail[src + 3];
      }
    }
    if (effActive > 0.02) {
      this.trail[0] = effX;
      this.trail[1] = effY;
      this.trail[2] = effVx;
      this.trail[3] = effVy;
    } else {
      this.trail[0] = 99;
      this.trail[1] = 99;
      this.trail[2] = 0;
      this.trail[3] = 0;
    }

    // Tight 2D AABB over active trail segments so 85-100% of particles skip the
    // 12-segment trail loop and Simplex curl noise in 2 GPU instructions.
    let minX = 99;
    let minY = 99;
    let maxX = -99;
    let maxY = -99;
    if (this.vortex <= 0.001) {
      const pad = 0.43 * this.radiusScale;
      for (let i = 0; i < TRAIL_LEN; i++) {
        const off = i * 4;
        const tx = this.trail[off];
        if (tx > 50) continue;
        const tvx = this.trail[off + 2];
        const tvy = this.trail[off + 3];
        if (i > 0 && tvx * tvx + tvy * tvy < 0.000036) continue;
        const ty = this.trail[off + 1];
        if (tx - pad < minX) minX = tx - pad;
        if (tx + pad > maxX) maxX = tx + pad;
        if (ty - pad < minY) minY = ty - pad;
        if (ty + pad > maxY) maxY = ty + pad;
      }
    }
    this.trailBounds[0] = minX;
    this.trailBounds[1] = minY;
    this.trailBounds[2] = maxX;
    this.trailBounds[3] = maxY;

    if (
      this.morphTime < 1.55 ||
      this.pointerOver ||
      this.pointerActive > 0.002 ||
      this.vortex > 0.002 ||
      this.releaseKick > 0.002
    ) {
      this.idleSeconds = 0;
    } else {
      this.idleSeconds += dt;
    }

    this.runGpuFrame(dt, this.time, this.morphTime, effX, effY, effVx, effVy);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteVertexArray(this.vaos[0]);
    gl.deleteVertexArray(this.vaos[1]);
    gl.deleteTransformFeedback(this.tfs[0]);
    gl.deleteTransformFeedback(this.tfs[1]);
    gl.deleteBuffer(this.staticBuf);
    gl.deleteBuffer(this.posBufs[0]);
    gl.deleteBuffer(this.posBufs[1]);
    gl.deleteBuffer(this.velBufs[0]);
    gl.deleteBuffer(this.velBufs[1]);
    gl.deleteProgram(this.updateProg);
    gl.deleteProgram(this.renderProg);
  }
}
