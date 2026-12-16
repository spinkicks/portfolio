/**
 * Pure WebGL2 + Canvas2D software-fallback engine for the Studio v3 Alpine
 * Cloud-Eye Bayer-Dither Footer. Zero RAF loops, zero scroll listeners, zero
 * layout reads inside hot paths; designed to be pre-warmed under the Studio
 * loader before the visitor ever scrolls to the footer.
 */

import { noParallelCompileRequested } from "../core/noParallelCompile";
import { trackImageLoad } from "../core/pendingImages";

export const FOOTER_ASSET_URLS = {
  day: "/footer/alpine-day.jpg",
  night: "/footer/alpine-night.jpg",
  skyDay: "/footer/alpine-sky-day.jpg",
  skyNight: "/footer/alpine-sky-night.jpg",
  masks: "/footer/alpine-masks.png",
} as const;

export interface AlpineFooterAssets {
  day: HTMLImageElement;
  night: HTMLImageElement;
  skyDay: HTMLImageElement;
  skyNight: HTMLImageElement;
  masks: HTMLImageElement;
  letterCanvas: HTMLCanvasElement;
  imgAspect: number;
}

export interface AlpineFooterFrameUniforms {
  width: number;
  height: number;
  time: number;
  mouseX: number;
  gazeX: number;
  gazeY: number;
  blink: number;
  pupilScale: number;
  glitch: number;
  glitchSeed: number;
  gust: number;
  gustPos: number;
  theme: number;
  transProg: number;
  transDir: number;
  transOriginX: number;
  transOriginY: number;
}

export interface AlpineFooterGLState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject | null;
  textures: {
    day: WebGLTexture | null;
    night: WebGLTexture | null;
    skyDay: WebGLTexture | null;
    skyNight: WebGLTexture | null;
    masks: WebGLTexture | null;
    letter: WebGLTexture | null;
    noise: WebGLTexture | null;
  };
  loc: {
    dayTex: WebGLUniformLocation | null;
    nightTex: WebGLUniformLocation | null;
    skyDayTex: WebGLUniformLocation | null;
    skyNightTex: WebGLUniformLocation | null;
    maskTex: WebGLUniformLocation | null;
    letterTex: WebGLUniformLocation | null;
    noiseTex: WebGLUniformLocation | null;
    res: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    mouse: WebGLUniformLocation | null;
    gaze: WebGLUniformLocation | null;
    blink: WebGLUniformLocation | null;
    pupilScale: WebGLUniformLocation | null;
    glitch: WebGLUniformLocation | null;
    glitchSeed: WebGLUniformLocation | null;
    gust: WebGLUniformLocation | null;
    gustPos: WebGLUniformLocation | null;
    theme: WebGLUniformLocation | null;
    transProg: WebGLUniformLocation | null;
    transDir: WebGLUniformLocation | null;
    transOrigin: WebGLUniformLocation | null;
    imgAspect: WebGLUniformLocation | null;
  };
  imgAspect: number;
  texturesUploaded: boolean;
}

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

out vec4 fragColor;

uniform sampler2D u_dayTex;
uniform sampler2D u_nightTex;
uniform sampler2D u_skyDayTex;
uniform sampler2D u_skyNightTex;
uniform sampler2D u_maskTex;      // R=1px exact skyMask, G=waterMask, B=foliageWindMask
uniform sampler2D u_letterTex;    // R=glyphFill, G=softShadow, B=topLight
uniform sampler2D u_noiseTex;     // 256x256 tileable multi-channel noise

uniform vec2  u_res;              // Native Bayer-cell resolution (1px = 1 crisp Bayer dot)
uniform float u_time;
uniform vec2  u_mouse;
uniform vec2  u_gaze;
uniform float u_blink;
uniform float u_pupilScale;
uniform float u_glitch;
uniform float u_glitchSeed;
uniform float u_gust;
uniform float u_gustPos;
uniform float u_theme;
uniform float u_transProg;
uniform float u_transDir;
uniform vec2  u_transOrigin;
uniform float u_imgAspect;

const float BAYER8[64] = float[64](
   0.0, 32.0,  8.0, 40.0,  2.0, 34.0, 10.0, 42.0,
  48.0, 16.0, 56.0, 24.0, 50.0, 18.0, 58.0, 26.0,
  12.0, 44.0,  4.0, 36.0, 14.0, 46.0,  6.0, 38.0,
  60.0, 28.0, 52.0, 20.0, 62.0, 30.0, 54.0, 22.0,
   3.0, 35.0, 11.0, 43.0,  1.0, 33.0,  9.0, 41.0,
  51.0, 19.0, 59.0, 27.0, 49.0, 17.0, 57.0, 25.0,
  15.0, 47.0,  7.0, 39.0, 13.0, 45.0,  5.0, 37.0,
  63.0, 31.0, 55.0, 23.0, 61.0, 29.0, 53.0, 21.0
);

float bayer8(ivec2 p) {
  return (BAYER8[((p.y & 7) << 3) | (p.x & 7)] + 0.5) / 64.0;
}

float n1(vec2 p) {
  return texture(u_noiseTex, p).r;
}

float fbm3(vec2 p) {
  float a = texture(u_noiseTex, p).r;
  float b = texture(u_noiseTex, p * 2.03 + vec2(0.17, 0.43)).g;
  float c = texture(u_noiseTex, p * 4.07 + vec2(0.61, 0.19)).b;
  return a * 0.54 + b * 0.30 + c * 0.16;
}

// Responsive panoramic cover framing:
// - Desktop (>=1.55 aspect): full wide panoramic alpine scene (bleedX=0.022, spanY=0.65..0.90)
// - Mobile / portrait (<1.55 aspect): natural horizontal cover crop so mountains & pines NEVER squish!
vec4 computeFrameBounds() {
  float viewAspect = u_res.x / max(u_res.y, 1.0);
  float isNarrow = 1.0 - smoothstep(1.30, 1.65, viewAspect);
  float coverSpanY = u_imgAspect / max(viewAspect, 0.5);
  float spanY = mix(clamp(mix(coverSpanY, 0.76, 0.56), 0.65, 0.90), 0.88, isNarrow);
  float centerY = 0.510;
  float topY = clamp(centerY - spanY * 0.5, 0.04, 0.16);
  float botY = clamp(topY + spanY, 0.80, 0.97);
  float actualSpanY = botY - topY;

  // On narrow/mobile screens crop X symmetrically around 0.50 to preserve true mountain & tree proportions
  float idealSpanX = (viewAspect * actualSpanY) / max(u_imgAspect, 0.5);
  float spanX = mix(1.0 - 2.0 * 0.022, clamp(idealSpanX * 1.12, 0.56, 0.956), isNarrow);
  float bleedX = (1.0 - spanX) * 0.5;
  float eyeAspect = viewAspect * (actualSpanY / max(spanX, 0.1));
  return vec4(bleedX, topY, botY, eyeAspect);
}

vec2 viewToImageUv(vec2 uv) {
  vec4 b = computeFrameBounds();
  return vec2(mix(b.x, 1.0 - b.x, uv.x), mix(b.z, b.y, uv.y));
}

// Volumetric Cloud-Eye anchored serenely in the central sky (zero parallax shift)
vec4 evalCloudEye(vec2 imgUv, float nightMix, float t) {
  float viewAspect = u_res.x / max(u_res.y, 1.0);
  float eyeAspect = computeFrameBounds().w;
  float eyeScale = clamp(viewAspect / 1.80, 0.70, 1.0);
  vec2 center = vec2(0.496, mix(0.210, 0.236, smoothstep(1.1, 1.7, viewAspect)));
  vec2 d = imgUv - center;
  vec2 p = vec2(d.x * eyeAspect, d.y) / eyeScale;

  if (abs(p.x) > 0.44 || abs(p.y) > 0.27) {
    return vec4(0.0);
  }

  float gAmt = clamp(u_glitch, 0.0, 1.5);
  float sliceHit = 0.0;
  if (gAmt > 0.01) {
    float sliceY = floor((p.y + 0.30) * 92.0);
    float bandNoise = fract(sin(sliceY * 127.1 + u_glitchSeed * 31.7) * 43758.5453);
    sliceHit = step(0.68 - gAmt * 0.24, bandNoise);
    p.x += (fract(bandNoise * 17.3) - 0.5) * 0.072 * gAmt * sliceHit;
  }

  float openAmt = 1.0 - smoothstep(0.0, 0.96, clamp(u_blink, 0.0, 1.0));
  vec2 gaze = u_gaze * vec2(0.054, 0.025);

  vec2 drift1 = vec2(t * 0.011, -t * 0.003);
  vec2 drift2 = vec2(-t * 0.008, t * 0.004);
  float puffCoarse = fbm3(p * 1.9 + drift1 + vec2(0.14, 0.27));
  float puffFine   = fbm3(p * 4.5 + drift2 + vec2(0.51, 0.13));
  float puffMicro  = texture(u_noiseTex, p * 8.6 + drift1 * 1.5).r;

  vec2 cp = p - vec2(gaze.x * 0.10, gaze.y * 0.09);
  float turretL  = exp(-dot((cp - vec2(-0.106, -0.068)) * vec2(6.8, 10.6), (cp - vec2(-0.106, -0.068)) * vec2(6.8, 10.6)));
  float turretC  = exp(-dot((cp - vec2(-0.012, -0.088)) * vec2(5.9,  9.5), (cp - vec2(-0.012, -0.088)) * vec2(5.9,  9.5)));
  float turretR  = exp(-dot((cp - vec2( 0.092, -0.068)) * vec2(6.4, 10.2), (cp - vec2( 0.092, -0.068)) * vec2(6.4, 10.2)));
  float wingL    = exp(-dot((cp - vec2(-0.198, -0.002)) * vec2(5.4, 12.0), (cp - vec2(-0.198, -0.002)) * vec2(5.4, 12.0)));
  float wingR    = exp(-dot((cp - vec2( 0.194, -0.008)) * vec2(5.4, 12.0), (cp - vec2( 0.194, -0.008)) * vec2(5.4, 12.0)));
  float puffLoL  = exp(-dot((cp - vec2(-0.102,  0.054)) * vec2(6.2, 12.2), (cp - vec2(-0.102,  0.054)) * vec2(6.2, 12.2)));
  float puffLoC  = exp(-dot((cp - vec2( 0.016,  0.066)) * vec2(5.0, 11.4), (cp - vec2( 0.016,  0.066)) * vec2(5.0, 11.4)));
  float puffLoR  = exp(-dot((cp - vec2( 0.116,  0.048)) * vec2(6.2, 12.2), (cp - vec2( 0.116,  0.048)) * vec2(6.2, 12.2)));

  float cloudField = turretL * 0.64 + turretC * 0.85 + turretR * 0.66
                   + wingL * 0.45 + wingR * 0.44
                   + puffLoL * 0.48 + puffLoC * 0.64 + puffLoR * 0.46;
  float cloudDensity = smoothstep(0.24, 0.62, cloudField + (puffCoarse - 0.47) * 0.62 + (puffFine - 0.5) * 0.28 + (puffMicro - 0.5) * 0.10);

  float puffHi = fbm3((cp + vec2(-0.025, -0.032)) * 2.6 + drift1);
  float litGrad = clamp(0.58 - cp.y * 4.8 - cp.x * 0.95 + (puffCoarse - puffHi) * 1.65 + (puffFine - 0.5) * 0.36, 0.0, 1.0);

  vec3 dayCloudSun  = vec3(0.992, 0.976, 0.930);
  vec3 dayCloudMid  = vec3(0.900, 0.928, 0.964);
  vec3 dayCloudShad = vec3(0.560, 0.652, 0.792);
  vec3 cloudColDay  = mix(mix(dayCloudShad, dayCloudMid, smoothstep(0.14, 0.58, litGrad)), dayCloudSun, smoothstep(0.48, 0.88, litGrad));

  vec3 nightCloudSun  = vec3(0.790, 0.862, 0.948);
  vec3 nightCloudMid  = vec3(0.400, 0.502, 0.648);
  vec3 nightCloudShad = vec3(0.145, 0.220, 0.360);
  vec3 cloudColNight  = mix(mix(nightCloudShad, nightCloudMid, smoothstep(0.14, 0.58, litGrad)), nightCloudSun, smoothstep(0.48, 0.88, litGrad));

  vec3 cloudCol = mix(cloudColDay, cloudColNight, nightMix);

  float halfW = 0.178;
  float xN = cp.x / halfW;
  float xN2 = clamp(1.0 - xN * xN, 0.0, 1.0);
  float arch = pow(xN2, 0.76);

  float billowUp = (puffCoarse - 0.5) * 0.030 + (puffFine - 0.5) * 0.014 + (puffMicro - 0.5) * 0.006;
  float billowLo = (puffCoarse - 0.5) * 0.025 - (puffFine - 0.5) * 0.012;

  float openH = 0.062 * openAmt;
  float upperY = -openH * arch * (1.06 + 0.05 * xN) - 0.002 * (1.0 - openAmt) + billowUp * (0.55 + 0.45 * arch);
  float lowerY =  openH * arch * (0.86 - 0.04 * xN) + 0.002 * (1.0 - openAmt) + billowLo * (0.55 + 0.45 * arch);

  float dUpper = cp.y - upperY;
  float dLower = lowerY - cp.y;
  float cornerSoft = smoothstep(0.0, 0.32, xN2);
  float aperture = smoothstep(-0.012, 0.020, min(dUpper, dLower)) * smoothstep(0.0, 0.22, xN2) * openAmt;

  float puffMod = 0.55 + 0.75 * puffCoarse;
  float upperCrease = exp(-pow((dUpper + 0.007) / 0.019, 2.0)) * smoothstep(0.0, 0.25, xN2) * puffMod * (0.35 + 0.65 * openAmt);
  float upperSunRim = exp(-pow((dUpper + 0.032) / 0.024, 2.0)) * smoothstep(0.0, 0.30, xN2) * (0.65 + 0.45 * puffFine);
  float lowerSunRim = exp(-pow((dLower + 0.010) / 0.016, 2.0)) * smoothstep(0.0, 0.26, xN2) * (0.60 + 0.50 * puffCoarse);
  float castBrowShadow = exp(-max(dUpper, 0.0) * 32.0) * smoothstep(-0.005, 0.012, dUpper);

  vec2 ep = cp - gaze * 0.18;
  float vaporTex = fbm3(ep * 5.0 + vec2(t * 0.018, -t * 0.007));
  float cornerDepth = smoothstep(0.18, 1.0, length(vec2(cp.x / 0.174, cp.y / 0.068)));

  vec3 scleraDay   = mix(vec3(0.975, 0.982, 0.988), vec3(0.730, 0.815, 0.905), cornerDepth * 0.62 + (1.0 - vaporTex) * 0.18);
  vec3 scleraNight = mix(vec3(0.690, 0.815, 0.895), vec3(0.220, 0.330, 0.485), cornerDepth * 0.72 + (1.0 - vaporTex) * 0.18);
  vec3 eyeCol = mix(scleraDay, scleraNight, nightMix);
  eyeCol = mix(eyeCol, mix(vec3(0.60, 0.70, 0.84), vec3(0.15, 0.24, 0.39), nightMix), castBrowShadow * 0.48);

  vec2 irisPos = cp - gaze;
  float rN = length(irisPos) / 0.052;

  if (rN < 1.36 && aperture > 0.002) {
    float ang = atan(irisPos.y, irisPos.x);
    float swirl = sin(t * 0.42 + rN * 4.2) * 0.09 + (fbm3(irisPos * 12.0 + vec2(t * 0.02, -t * 0.015)) - 0.5) * 0.28;
    float u1 = (ang + swirl * smoothstep(0.22, 0.96, rN)) / 6.2831853 + 0.5;
    float fibCoarse = texture(u_noiseTex, vec2(u1 * 4.0, rN * 0.65 + 0.11)).r;
    float fibMed    = texture(u_noiseTex, vec2(u1 * 9.0 + 0.31, rN * 1.15 + 0.37)).g;
    float fibFine   = texture(u_noiseTex, vec2(u1 * 18.0 + 0.17, rN * 1.90 + 0.53)).b;
    float fibers    = fibCoarse * 0.45 + fibMed * 0.35 + fibFine * 0.20;
    float crypts    = smoothstep(0.30, 0.70, fibCoarse * 0.6 + fibMed * 0.4);
    float pupilR    = clamp(0.35 * u_pupilScale, 0.24, 0.46);
    float collarette = exp(-pow((rN - (pupilR + 0.17 + (fibCoarse - 0.5) * 0.07)) / 0.068, 2.0)) * (0.65 + 0.45 * fibMed);

    // Studio v3 Mineral & Sky-Jade Palette (zero gold)
    vec3 colLimbal  = mix(vec3(0.095, 0.265, 0.235), vec3(0.050, 0.165, 0.160), nightMix);
    vec3 colOuter   = mix(vec3(0.165, 0.415, 0.345), vec3(0.120, 0.385, 0.325), nightMix);
    vec3 colMidJade = mix(vec3(0.415, 0.730, 0.615), vec3(0.390, 0.790, 0.675), nightMix);
    vec3 colMint    = mix(vec3(0.810, 0.955, 0.895), vec3(0.720, 0.970, 0.905), nightMix);

    vec3 irisCol = mix(colOuter, colMidJade, smoothstep(0.22, 0.78, fibers));
    irisCol = mix(colLimbal, irisCol, 0.44 + 0.56 * crypts);
    irisCol = mix(irisCol, colMint, collarette * 0.78);

    float causticDot = clamp(dot(normalize(irisPos + vec2(1e-4)), normalize(vec2(0.62, 0.78))), 0.0, 1.0);
    float caustic = pow(causticDot, 2.0) * smoothstep(pupilR, 0.88, rN) * (1.0 - smoothstep(0.84, 1.0, rN));
    irisCol += colMint * caustic * mix(0.46, 0.56, nightMix);

    irisCol = mix(irisCol, colLimbal, smoothstep(0.76, 0.96, rN) * 0.64);
    irisCol = mix(irisCol, colLimbal * 0.68, castBrowShadow * 0.42);

    float pupilMask = 1.0 - smoothstep(pupilR - 0.045, pupilR + 0.025, rN);
    irisCol = mix(irisCol, mix(vec3(0.042, 0.098, 0.092), vec3(0.022, 0.060, 0.066), nightMix), pupilMask);

    vec2 c1 = irisPos - vec2(-0.016, -0.016);
    vec2 c2 = irisPos - vec2( 0.017,  0.013);
    float catch1 = exp(-dot(c1 * vec2(1.0, 1.25), c1 * vec2(1.0, 1.25)) / 0.00014);
    float catch2 = exp(-dot(c2, c2) / 0.000058);
    irisCol = mix(irisCol, mix(vec3(1.0, 0.992, 0.965), vec3(0.88, 0.98, 0.96), nightMix), clamp(catch1 * 0.94 + catch2 * 0.58, 0.0, 0.96));

    float irisAlpha = 1.0 - smoothstep(0.86, 1.08, rN + (puffFine - 0.5) * 0.09);
    eyeCol = mix(eyeCol, colMidJade, (1.0 - smoothstep(0.82, 1.34, rN)) * mix(0.22, 0.36, nightMix));
    eyeCol = mix(eyeCol, irisCol, irisAlpha);
  }

  float wispNoise = fbm3(vec2(cp.x * 5.2 - t * 0.024, cp.y * 10.2 + t * 0.005));
  float centerClear = smoothstep(0.034, 0.155, length(cp - gaze * 0.85)) * 0.78 + 0.22;
  float fgWisp = smoothstep(0.50, 0.82, wispNoise) * centerClear * (0.48 + 0.38 * (1.0 - cornerSoft));
  eyeCol = mix(eyeCol, mix(dayCloudSun, nightCloudSun, nightMix), clamp(fgWisp * 0.60, 0.0, 0.64));

  vec3 sculptedCloud = mix(cloudCol, mix(dayCloudSun, nightCloudSun, nightMix), clamp(upperSunRim * 0.72 + lowerSunRim * 0.62, 0.0, 0.82));
  sculptedCloud = mix(sculptedCloud, mix(vec3(0.46, 0.57, 0.74), vec3(0.11, 0.19, 0.34), nightMix), clamp(upperCrease * 0.56, 0.0, 0.62));

  vec3 finalCol = mix(sculptedCloud, eyeCol, aperture);

  if (gAmt > 0.01 && sliceHit > 0.5) {
    float eyeZone = smoothstep(0.22, 0.05, length(cp * vec2(0.85, 1.4)));
    float spark = fract(sin(dot(floor(cp * 180.0), vec2(12.9898, 78.233)) + u_glitchSeed) * 43758.5453);
    vec3 glitchTint = (spark > 0.55) ? vec3(0.76, 0.98, 0.90) : vec3(0.16, 0.52, 0.44);
    finalCol = mix(finalCol, glitchTint, eyeZone * gAmt * 0.42);
  }

  float totalAlpha = max(cloudDensity * 0.92, aperture * 0.95) * (1.0 - smoothstep(0.23, 0.41, length(cp * vec2(0.84, 1.30))));
  return vec4(finalCol, clamp(totalAlpha, 0.0, 0.97));
}

vec3 evalCreatures(vec3 col, vec2 imgUv, float skyMask, float nightMix, float t, float gustAmt) {
  float eyeAspect = computeFrameBounds().w;
  if (nightMix < 0.98) {
    float dayVis = 1.0 - smoothstep(0.35, 0.92, nightMix);
    if (imgUv.y > 0.16 && imgUv.y < 0.48) {
      for (int i = 0; i < 5; i++) {
        float fi = float(i);
        float bx = fract(0.18 + fi * 0.19 + t * (0.022 + mod(fi * 0.007, 0.016)));
        float by = 0.27 + fi * 0.032 + sin(t * (0.9 + fi * 0.25) + fi * 2.1) * 0.016;
        if (bx > 0.08 && bx < 0.92) {
          vec2 bp = (imgUv - vec2(bx, by)) * vec2(eyeAspect, 1.0) / (0.011 + mod(fi, 3.0) * 0.0030);
          if (abs(bp.x) < 1.6 && abs(bp.y) < 1.3) {
            float flap = sin(t * (7.2 + fi * 1.4) + fi * 1.7) * 0.55;
            float ax = abs(bp.x);
            float bird = smoothstep(0.24, 0.08, abs(bp.y - (-ax * (0.35 - flap) + ax * ax * 0.32))) * smoothstep(1.35, 0.95, ax);
            col = mix(col, vec3(0.18, 0.24, 0.31), bird * dayVis * (0.55 + 0.45 * skyMask));
          }
        }
      }
    }
    if (imgUv.y > 0.45) {
      for (int i = 0; i < 14; i++) {
        float fi = float(i);
        float s1 = fract(sin(fi * 91.7 + 14.3) * 43758.5453);
        float s2 = fract(sin(fi * 213.1 + 47.9) * 23421.6312);
        float px = fract(s1 + t * (0.024 + s1 * 0.022) + gustAmt * 0.045 * (0.6 + s2));
        float py = 0.50 + s2 * 0.44 + sin(t * (1.2 + s1 * 1.6) + fi * 2.7) * (0.020 + gustAmt * 0.012);
        float d = length((imgUv - vec2(px, py)) * vec2(eyeAspect, 1.0));
        if (d < 0.016) {
          float mote = exp(-d * d / 0.000010) * (0.48 + 0.52 * gustAmt) * (0.55 + 0.45 * sin(t * (3.1 + s2 * 2.4) + fi * 4.1)) * dayVis;
          col = mix(col, mix(vec3(1.0, 0.985, 0.90), vec3(0.92, 0.96, 0.99), s1), clamp(mote * 0.85, 0.0, 0.88));
        }
      }
    }
  }
  if (nightMix > 0.02 && imgUv.y > 0.48) {
    float nightVis = smoothstep(0.08, 0.72, nightMix);
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float s1 = fract(sin(fi * 127.1 + 31.7) * 43758.5453);
      float s2 = fract(sin(fi * 269.5 + 18.3) * 23421.6312);
      float fx = fract(s1 + sin(t * (0.18 + s2 * 0.14) + fi) * 0.045 + t * (0.005 + gustAmt * 0.006) * (0.4 + s2));
      float fy = 0.54 + s2 * 0.39 + cos(t * (0.42 + s1 * 0.35) + fi * 2.3) * 0.022;
      float d = length((imgUv - vec2(fx, fy)) * vec2(eyeAspect, 1.0));
      if (d < 0.032) {
        float pulse = 0.32 + 0.68 * pow(0.5 + 0.5 * sin(t * (1.8 + s1 * 2.1) + fi * 3.1), 2.0);
        col += mix(vec3(0.68, 0.96, 0.76), vec3(0.92, 0.98, 0.72), s2) * (exp(-d * d / 0.000018) * 0.95 + exp(-d * d / 0.00022) * 0.38) * pulse * nightVis;
      }
    }
  }
  return col;
}

// Grounded zero-ghosting alpine scene:
// - Pure mountain-free sky & clouds + DAVID/ORDONEZ glide subtly behind the 1px-exact alpine skyline
// - Unified mountains, multi-species forest, valley meadow & winding river stay rock-steady (zero ghosting!)
// - Anchored Cloud-Eye (zero parallax) tracks cursor with gaze, blinks, glitches & reflects in the river
vec3 renderScene(vec2 viewUv, float themeMix, float t) {
  vec2 baseImgUv = viewToImageUv(viewUv);
  float mx = u_mouse.x;

  float cloudDrift = sin(t * 0.055) * 0.007;
  vec2 skyUv    = clamp(baseImgUv + vec2(mx * 0.011 + cloudDrift, 0.0), vec2(0.002), vec2(0.998));
  vec2 letterUv = clamp(baseImgUv + vec2(mx * 0.0075, 0.0), vec2(0.002), vec2(0.998));
  vec2 landUv   = baseImgUv;

  // Sky plane (100% pure mountain-free Ghibli clouds -> zero ghost silhouettes!)
  vec3 skyNight = texture(u_skyNightTex, skyUv).rgb;
  vec3 col = mix(texture(u_skyDayTex, skyUv).rgb, skyNight, themeMix);

  if (themeMix > 0.05) {
    vec2 starCell = floor(skyUv * vec2(220.0, 124.0));
    float st = fract(sin(dot(starCell, vec2(127.1, 311.7))) * 43758.5453);
    if (st > 0.991) {
      vec2 f = fract(skyUv * vec2(220.0, 124.0)) - 0.5;
      float tw = 0.45 + 0.55 * sin(t * (2.2 + fract(st * 91.0) * 3.5) + st * 40.0);
      float darkSky = smoothstep(0.42, 0.18, dot(skyNight, vec3(0.3, 0.5, 0.2)));
      col += vec3(0.86, 0.93, 1.0) * smoothstep(0.36, 0.05, length(f)) * tw * darkSky * themeMix * 0.95;
    }
  }

  // Upright editorial serif DAVID / ORDONEZ behind the snow-dusted peaks (fades out cleanly on narrow portrait screens so letters never chop awkwardly at phone edges)
  float letterVis = smoothstep(1.38, 1.72, u_res.x / max(u_res.y, 1.0));
  if (letterVis > 0.01) {
    vec3 letterSample = texture(u_letterTex, letterUv).rgb;
    vec3 textShadowCol = mix(vec3(0.42, 0.54, 0.72), vec3(0.05, 0.10, 0.20), themeMix);
    col = mix(col, textShadowCol, letterSample.g * mix(0.20, 0.30, themeMix) * letterVis);
    vec3 textCol = mix(
      mix(vec3(0.90, 0.93, 0.96), vec3(0.995, 0.990, 0.970), letterSample.b),
      mix(vec3(0.68, 0.82, 0.84), vec3(0.91, 0.96, 0.95), letterSample.b),
      themeMix
    );
    col = mix(col, textCol, letterSample.r * mix(0.90, 0.85, themeMix) * letterVis);
  }

  // Anchored volumetric Cloud-Eye
  vec4 cloudEye = evalCloudEye(baseImgUv, themeMix, t);
  col = mix(col, cloudEye.rgb, cloudEye.a);

  // Unified grounded landscape (1px-exact skyline mask)
  vec4 landMask = texture(u_maskTex, landUv);
  float skyMask     = landMask.r;
  float waterMask   = landMask.g;
  float foliageMask = landMask.b;

  float gustFront = exp(-pow((landUv.x - u_gustPos) / 0.24, 2.0)) * u_gust;
  float breeze = sin(landUv.x * 8.5 - t * 2.2) * 0.45
               + sin(landUv.x * 17.0 - t * 4.1 + landUv.y * 5.5) * 0.28
               + (n1(vec2(landUv.x * 2.8 - t * 0.16, landUv.y * 2.8)) - 0.5) * 0.55;
  float swayX = (breeze * 0.0028 + (0.65 + 0.55 * breeze) * gustFront * 0.0135) * foliageMask;
  float swayY = (abs(breeze) * 0.0008 + gustFront * 0.0028) * foliageMask;
  vec2 windUv = clamp(landUv - vec2(swayX, -swayY), vec2(0.002), vec2(0.998));
  vec2 sampleLandUv = mix(landUv, windUv, (1.0 - texture(u_maskTex, windUv).r) * smoothstep(0.04, 0.28, foliageMask));

  float ripple = sin(landUv.y * 135.0 - t * 3.8 + sin(landUv.x * 44.0 + t * 1.5) * 1.8) * 0.0020
               + (n1(vec2(landUv.x * 8.0 + t * 0.07, landUv.y * 18.0 - t * 0.14)) - 0.5) * 0.0026;
  vec2 riverUv = clamp(sampleLandUv + vec2(ripple * waterMask, 0.0), vec2(0.002), vec2(0.998));

  vec3 landCol = mix(texture(u_dayTex, riverUv).rgb, texture(u_nightTex, riverUv).rgb, themeMix);

  if (gustFront > 0.02 && foliageMask > 0.05) {
    float gustRipple = 0.5 + 0.5 * sin(landUv.x * 26.0 - t * 6.5 + landUv.y * 14.0);
    landCol = mix(landCol, mix(vec3(0.93, 0.96, 0.78), vec3(0.55, 0.72, 0.78), themeMix), gustFront * foliageMask * gustRipple * mix(0.20, 0.14, themeMix));
  }

  if (waterMask > 0.02) {
    float g1 = pow(clamp(0.5 + 0.5 * sin(landUv.x * 95.0 + sin(landUv.y * 145.0 - t * 3.6) * 2.5 + t * 1.8), 0.0, 1.0), 6.0);
    float g2 = pow(clamp(0.5 + 0.5 * sin(landUv.x * 160.0 - landUv.y * 85.0 + t * 2.7), 0.0, 1.0), 9.0);
    landCol = mix(landCol, mix(vec3(0.99, 0.98, 0.92), vec3(0.76, 0.90, 0.99), themeMix), clamp(g1 * 0.24 + g2 * 0.18, 0.0, 0.36) * waterMask);

    float eyeAlignX = exp(-pow((landUv.x - (0.52 + u_gaze.x * 0.06)) / 0.16, 2.0));
    float eyeOpenRef = 1.0 - smoothstep(0.0, 0.9, u_blink);
    float reflShimmer = 0.55 + 0.45 * sin(landUv.y * 115.0 - t * 4.2 + landUv.x * 24.0);
    landCol = mix(landCol, mix(vec3(0.45, 0.77, 0.66), vec3(0.38, 0.86, 0.74), themeMix), waterMask * eyeAlignX * eyeOpenRef * reflShimmer * mix(0.22, 0.36, themeMix));
  }

  // Drifting alpine saddle mist
  float saddleEnv = exp(-pow((landUv.x - 0.50) / 0.24, 2.0)) * exp(-pow((landUv.y - 0.53) / 0.085, 2.0));
  if (saddleEnv > 0.02) {
    float mistTex = fbm3(vec2(landUv.x * 3.4 - t * 0.018, landUv.y * 6.5 + t * 0.005));
    landCol = mix(landCol, mix(vec3(0.86, 0.91, 0.95), vec3(0.24, 0.34, 0.48), themeMix), saddleEnv * smoothstep(0.32, 0.80, mistTex) * mix(0.28, 0.22, themeMix));
  }

  col = mix(landCol, col, skyMask);

  // Crepuscular sunbeams (Day) / silver moonbeams (Night)
  float rayCoord = baseImgUv.x * 1.15 - baseImgUv.y * 0.62;
  float ray1 = pow(clamp(0.5 + 0.5 * sin(rayCoord * 13.5 - t * 0.18), 0.0, 1.0), 4.0);
  float ray2 = pow(clamp(0.5 + 0.5 * sin(rayCoord * 23.0 + t * 0.11 + 1.4), 0.0, 1.0), 5.0);
  float rayBand = (ray1 * 0.65 + ray2 * 0.45) * smoothstep(0.02, 0.28, baseImgUv.y) * smoothstep(0.92, 0.38, baseImgUv.y);
  col += mix(vec3(1.0, 0.96, 0.84), vec3(0.62, 0.78, 0.96), themeMix) * rayBand * (0.68 + 0.32 * sin(t * 0.35 + baseImgUv.x * 2.5)) * mix(0.085, 0.055, themeMix);

  col = evalCreatures(col, landUv, skyMask, themeMix, t, u_gust);

  // Quiet bottom strip scrim so minimal white footer links stay crisp
  col = mix(col, col * vec3(0.46, 0.52, 0.50), smoothstep(0.14, 0.0, viewUv.y) * 0.66);
  return col;
}

vec3 applyBayerHalftone(vec3 col, ivec2 cell, float skyMask, float eyeFocus) {
  float b = bayer8(cell) - 0.5;
  float levels = mix(7.6, 5.2, skyMask * (1.0 - eyeFocus * 0.74));
  vec3 boosted = clamp((col - 0.5) * 1.06 + 0.5, 0.0, 1.0);
  vec3 dithered = floor(boosted * levels + b * 0.94 + 0.5) / levels;
  return clamp(mix(boosted, dithered, 0.92), 0.0, 1.0);
}

void main() {
  ivec2 cell = ivec2(floor(gl_FragCoord.xy));
  vec2 snappedUv = (vec2(cell) + 0.5) / u_res;
  float t = u_time;

  vec2 imgUvCheck = viewToImageUv(snappedUv);
  float skyMaskRef = texture(u_maskTex, imgUvCheck).r;
  float eyeAspect = computeFrameBounds().w;
  float eyeFocus = 1.0 - smoothstep(0.08, 0.20, length((imgUvCheck - vec2(0.496, 0.236)) * vec2(eyeAspect, 1.0)));

  vec3 col;
  if (u_transProg < 0.999) {
    float aspect = u_res.x / max(u_res.y, 1.0);
    float eased = 1.0 - pow(1.0 - clamp(u_transProg, 0.0, 1.0), 2.8);
    float dist = length((snappedUv - u_transOrigin) * vec2(aspect, 1.0));
    float maxDist = length(vec2(aspect * 1.08, 1.12));
    float waveNoise = fbm3(snappedUv * vec2(3.6, 2.2) + vec2(t * 0.08, -t * 0.05));
    float radius = mix(-0.18, maxDist + 0.28, eased);
    float waveFront = (radius - dist + (waveNoise - 0.5) * 0.28) / 0.28;
    float targetMask = step(bayer8(cell), clamp(waveFront, 0.0, 1.0));
    float dayMix = (u_transDir > 0.0) ? targetMask : (1.0 - targetMask);
    col = mix(renderScene(snappedUv, 0.0, t), renderScene(snappedUv, 1.0, t), dayMix);

    float band = exp(-pow((waveFront - 0.52) / 0.36, 2.0)) * sin(clamp(u_transProg, 0.0, 1.0) * 3.1415926);
    vec3 duskHalo = mix(vec3(0.96, 0.58, 0.40), vec3(0.58, 0.44, 0.80), clamp(snappedUv.y * 1.15, 0.0, 1.0));
    vec3 dawnHalo = mix(vec3(0.88, 0.76, 0.94), vec3(0.98, 0.86, 0.72), clamp(1.0 - snappedUv.y, 0.0, 1.0));
    col = mix(col, (u_transDir > 0.0) ? duskHalo : dawnHalo, band * mix(0.50, 0.78, skyMaskRef));
  } else {
    col = renderScene(snappedUv, u_theme, t);
  }

  fragColor = vec4(applyBayerHalftone(col, cell, skyMaskRef, eyeFocus), 1.0);
}
`;

// Resolve the loaded next/font DM Serif Display family directly from document.fonts (zero layout reads).
function resolveSerifFamily(): string {
  try {
    if (typeof document !== "undefined" && document.fonts) {
      let dmSerif = "";
      let cormorant = "";
      document.fonts.forEach((face) => {
        if (!dmSerif && /DM.?Serif/i.test(face.family)) dmSerif = face.family;
        else if (!cormorant && /Cormorant/i.test(face.family)) cormorant = face.family;
      });
      const parts = [dmSerif, cormorant, '"DM Serif Display"', '"Cormorant Garamond"', "Georgia", "serif"].filter(Boolean);
      return parts.join(", ");
    }
  } catch {
    // Fall back to standard serif stack
  }
  return '"DM Serif Display", "Cormorant Garamond", Georgia, serif';
}

export function createAlpineLetteringCanvas(width = 1344, height = 756): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const serifStack = resolveSerifFamily();
  const drawTracked = (text: string, centerX: number, baselineY: number, fontSize: number, trackingPx: number) => {
    ctx.save();
    ctx.font = `400 ${fontSize}px ${serifStack}`;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    const chars = [...text];
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const totalW = widths.reduce((a, w) => a + w, 0) + trackingPx * Math.max(0, chars.length - 1);
    let x = centerX - totalW * 0.5;

    // Subtle crisp offset atmospheric shadow in Green channel (zero muddy halo)
    ctx.save();
    ctx.fillStyle = "rgba(0, 255, 0, 0.85)";
    let sx = x + 3;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], sx, baselineY + 3);
      sx += widths[i] + trackingPx;
    }
    ctx.restore();

    const grad = ctx.createLinearGradient(0, baselineY - fontSize * 0.85, 0, baselineY + fontSize * 0.08);
    grad.addColorStop(0.0, "rgba(255, 0, 255, 1.0)");
    grad.addColorStop(0.65, "rgba(255, 0, 195, 1.0)");
    grad.addColorStop(1.0, "rgba(255, 0, 125, 1.0)");
    ctx.fillStyle = grad;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], x, baselineY);
      x += widths[i] + trackingPx;
    }
    ctx.restore();
  };

  drawTracked("DAVID", width * 0.202, height * 0.324, Math.round(height * 0.140), width * 0.0038);
  drawTracked("ORDONEZ", width * 0.774, height * 0.324, Math.round(height * 0.112), width * 0.0022);
  return canvas;
}

function loadTrackedImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.decoding = "async";
    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().then(() => resolve(img), () => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => reject(new Error(`Failed to load footer asset: ${url}`));
    img.src = url;
    trackImageLoad(img);
  });
}

let cachedAssetsPromise: Promise<AlpineFooterAssets> | null = null;
let cachedAssetsValue: AlpineFooterAssets | null = null;

export function getCachedAlpineFooterAssets(): AlpineFooterAssets | null {
  return cachedAssetsValue;
}

/**
 * Fetches and decodes all 5 footer raster assets once per session (tracked via
 * `trackImageLoad` so the loader prewarm tour waits for decode completion) and
 * bakes the upright serif lettering plate once webfonts are ready.
 */
export function loadAlpineFooterAssets(): Promise<AlpineFooterAssets> {
  if (cachedAssetsValue) return Promise.resolve(cachedAssetsValue);
  if (cachedAssetsPromise) return cachedAssetsPromise;

  const fontsReady =
    typeof document !== "undefined" && document.fonts?.ready
      ? Promise.race([document.fonts.ready, new Promise<void>((r) => window.setTimeout(r, 1200))])
      : Promise.resolve();

  cachedAssetsPromise = Promise.all([
    loadTrackedImage(FOOTER_ASSET_URLS.day),
    loadTrackedImage(FOOTER_ASSET_URLS.night),
    loadTrackedImage(FOOTER_ASSET_URLS.skyDay),
    loadTrackedImage(FOOTER_ASSET_URLS.skyNight),
    loadTrackedImage(FOOTER_ASSET_URLS.masks),
    fontsReady,
  ])
    .then(([day, night, skyDay, skyNight, masks]) => {
      const w = day.naturalWidth || 1344;
      const h = day.naturalHeight || 756;
      const assets: AlpineFooterAssets = {
        day,
        night,
        skyDay,
        skyNight,
        masks,
        letterCanvas: createAlpineLetteringCanvas(w, h),
        imgAspect: w / Math.max(1, h),
      };
      cachedAssetsValue = assets;
      return assets;
    })
    .catch((err) => {
      cachedAssetsPromise = null;
      throw err;
    });

  return cachedAssetsPromise;
}

function buildNoiseTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const makeGrid = (n: number, seed: number) => {
    const arr = new Float32Array(n * n);
    let s = seed >>> 0;
    for (let i = 0; i < arr.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      arr[i] = (s & 0xffff) / 65535;
    }
    return arr;
  };
  const sample = (arr: Float32Array, n: number, u: number, v: number) => {
    const fx = u * n;
    const fy = v * n;
    const x0 = Math.floor(fx) % n;
    const y0 = Math.floor(fy) % n;
    const x1 = (x0 + 1) % n;
    const y1 = (y0 + 1) % n;
    let tx = fx - Math.floor(fx);
    let ty = fy - Math.floor(fy);
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    return (
      (arr[y0 * n + x0] + (arr[y0 * n + x1] - arr[y0 * n + x0]) * tx) * (1 - ty) +
      (arr[y1 * n + x0] + (arr[y1 * n + x1] - arr[y1 * n + x0]) * tx) * ty
    );
  };
  const g1 = makeGrid(16, 1337);
  const g2 = makeGrid(32, 7919);
  const g3 = makeGrid(64, 42421);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(sample(g1, 16, u, v) * 255);
      data[idx + 1] = Math.round(sample(g2, 32, u, v) * 255);
      data[idx + 2] = Math.round(sample(g3, 64, u, v) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

function uploadTex(
  gl: WebGL2RenderingContext,
  source: HTMLImageElement | HTMLCanvasElement
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  return tex;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

interface KHRParallelShaderCompile {
  readonly COMPLETION_STATUS_KHR: number;
}

function createFooterGLState(
  gl: WebGL2RenderingContext,
  program: WebGLProgram
): AlpineFooterGLState {
  const vao = gl.createVertexArray();
  const noise = buildNoiseTexture(gl);

  return {
    gl,
    program,
    vao,
    textures: {
      day: null,
      night: null,
      skyDay: null,
      skyNight: null,
      masks: null,
      letter: null,
      noise,
    },
    loc: {
      dayTex: gl.getUniformLocation(program, "u_dayTex"),
      nightTex: gl.getUniformLocation(program, "u_nightTex"),
      skyDayTex: gl.getUniformLocation(program, "u_skyDayTex"),
      skyNightTex: gl.getUniformLocation(program, "u_skyNightTex"),
      maskTex: gl.getUniformLocation(program, "u_maskTex"),
      letterTex: gl.getUniformLocation(program, "u_letterTex"),
      noiseTex: gl.getUniformLocation(program, "u_noiseTex"),
      res: gl.getUniformLocation(program, "u_res"),
      time: gl.getUniformLocation(program, "u_time"),
      mouse: gl.getUniformLocation(program, "u_mouse"),
      gaze: gl.getUniformLocation(program, "u_gaze"),
      blink: gl.getUniformLocation(program, "u_blink"),
      pupilScale: gl.getUniformLocation(program, "u_pupilScale"),
      glitch: gl.getUniformLocation(program, "u_glitch"),
      glitchSeed: gl.getUniformLocation(program, "u_glitchSeed"),
      gust: gl.getUniformLocation(program, "u_gust"),
      gustPos: gl.getUniformLocation(program, "u_gustPos"),
      theme: gl.getUniformLocation(program, "u_theme"),
      transProg: gl.getUniformLocation(program, "u_transProg"),
      transDir: gl.getUniformLocation(program, "u_transDir"),
      transOrigin: gl.getUniformLocation(program, "u_transOrigin"),
      imgAspect: gl.getUniformLocation(program, "u_imgAspect"),
    },
    imgAspect: 1344 / 756,
    texturesUploaded: false,
  };
}

export async function initAlpineFooterWebGL2Async(
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer = false,
  isCancelled?: () => boolean
): Promise<AlpineFooterGLState | null> {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer,
  });
  if (!gl) return null;

  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.shaderSource(vs, VERT_SRC);
  gl.compileShader(vs);
  gl.shaderSource(fs, FRAG_SRC);
  gl.compileShader(fs);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  const parallelExt = noParallelCompileRequested()
    ? null
    : (gl.getExtension("KHR_parallel_shader_compile") as KHRParallelShaderCompile | null);

  if (parallelExt) {
    while (
      !isCancelled?.() &&
      !gl.isContextLost() &&
      !gl.getProgramParameter(program, parallelExt.COMPLETION_STATUS_KHR)
    ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 4));
    }
  }

  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (isCancelled?.() || gl.isContextLost() || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  return createFooterGLState(gl, program);
}

export function initAlpineFooterWebGL2(
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer = false
): AlpineFooterGLState | null {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer,
  });
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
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

  return createFooterGLState(gl, program);
}

export function uploadAlpineFooterTextures(
  state: AlpineFooterGLState,
  assets: AlpineFooterAssets
): void {
  const { gl, textures } = state;
  if (textures.day) gl.deleteTexture(textures.day);
  if (textures.night) gl.deleteTexture(textures.night);
  if (textures.skyDay) gl.deleteTexture(textures.skyDay);
  if (textures.skyNight) gl.deleteTexture(textures.skyNight);
  if (textures.masks) gl.deleteTexture(textures.masks);
  if (textures.letter) gl.deleteTexture(textures.letter);

  textures.day = uploadTex(gl, assets.day);
  textures.night = uploadTex(gl, assets.night);
  textures.skyDay = uploadTex(gl, assets.skyDay);
  textures.skyNight = uploadTex(gl, assets.skyNight);
  textures.masks = uploadTex(gl, assets.masks);
  textures.letter = uploadTex(gl, assets.letterCanvas);
  state.imgAspect = assets.imgAspect;
  state.texturesUploaded = true;
}

export function drawAlpineFooterWebGL2(
  state: AlpineFooterGLState,
  u: AlpineFooterFrameUniforms
): void {
  if (!state.texturesUploaded) return;
  const { gl, program, vao, textures, loc } = state;
  gl.viewport(0, 0, u.width, u.height);
  gl.useProgram(program);
  gl.bindVertexArray(vao);

  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures.day);      gl.uniform1i(loc.dayTex, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures.night);    gl.uniform1i(loc.nightTex, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, textures.skyDay);   gl.uniform1i(loc.skyDayTex, 2);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, textures.skyNight); gl.uniform1i(loc.skyNightTex, 3);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, textures.masks);    gl.uniform1i(loc.maskTex, 4);
  gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, textures.letter);   gl.uniform1i(loc.letterTex, 5);
  gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, textures.noise);    gl.uniform1i(loc.noiseTex, 6);

  gl.uniform2f(loc.res, u.width, u.height);
  gl.uniform1f(loc.time, u.time);
  gl.uniform2f(loc.mouse, u.mouseX, 0);
  gl.uniform2f(loc.gaze, u.gazeX, u.gazeY);
  gl.uniform1f(loc.blink, u.blink);
  gl.uniform1f(loc.pupilScale, u.pupilScale);
  gl.uniform1f(loc.glitch, u.glitch);
  gl.uniform1f(loc.glitchSeed, u.glitchSeed);
  gl.uniform1f(loc.gust, u.gust);
  gl.uniform1f(loc.gustPos, u.gustPos);
  gl.uniform1f(loc.theme, u.theme);
  gl.uniform1f(loc.transProg, u.transProg);
  gl.uniform1f(loc.transDir, u.transDir);
  gl.uniform2f(loc.transOrigin, u.transOriginX, u.transOriginY);
  gl.uniform1f(loc.imgAspect, state.imgAspect);

  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

export function disposeAlpineFooterWebGL2(state: AlpineFooterGLState | null): void {
  if (!state) return;
  const { gl, program, vao, textures } = state;
  Object.values(textures).forEach((tex) => {
    if (tex) gl.deleteTexture(tex);
  });
  if (vao) gl.deleteVertexArray(vao);
  gl.deleteProgram(program);
}

/** Exact hit-test matching GLSL `computeFrameBounds()` + `evalCloudEye()` using cached rects (zero layout reads). */
export function isPointInCloudEye(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  imgAspect: number
): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  const vx = (clientX - rect.left) / rect.width;
  const vy = 1 - (clientY - rect.top) / rect.height;
  if (vx < 0 || vx > 1 || vy < 0 || vy > 1) return false;
  const viewAspect = rect.width / Math.max(rect.height, 1);
  const tNarrow = Math.max(0, Math.min(1, (viewAspect - 1.3) / 0.35));
  const isNarrow = 1 - tNarrow * tNarrow * (3 - 2 * tNarrow);
  const coverSpanY = imgAspect / Math.max(viewAspect, 0.5);
  const wideSpanY = Math.max(0.65, Math.min(0.90, coverSpanY * 0.44 + 0.76 * 0.56));
  const spanY = wideSpanY * (1 - isNarrow) + 0.88 * isNarrow;
  const topY = Math.max(0.04, Math.min(0.16, 0.510 - spanY * 0.5));
  const botY = Math.max(0.80, Math.min(0.97, topY + spanY));
  const actualSpanY = botY - topY;
  const idealSpanX = (viewAspect * actualSpanY) / Math.max(imgAspect, 0.5);
  const narrowSpanX = Math.max(0.56, Math.min(0.956, idealSpanX * 1.12));
  const spanX = 0.956 * (1 - isNarrow) + narrowSpanX * isNarrow;
  const bleedX = (1 - spanX) * 0.5;
  const eyeAspect = viewAspect * (actualSpanY / Math.max(spanX, 0.1));
  const eyeScale = Math.max(0.70, Math.min(1.0, viewAspect / 1.8));
  const tCenter = Math.max(0, Math.min(1, (viewAspect - 1.1) / 0.6));
  const centerY = 0.210 + (0.236 - 0.210) * (tCenter * tCenter * (3 - 2 * tCenter));
  const ix = bleedX + spanX * vx;
  const iy = botY + (topY - botY) * vy;
  const dx = ((ix - 0.496) * eyeAspect) / eyeScale;
  const dy = (iy - centerY) / eyeScale;
  return (dx * dx) / (0.195 * 0.195) + (dy * dy) / (0.095 * 0.095) <= 1.0;
}

/**
 * Lightweight one-shot Canvas2D renderer for `software` tier (hardware acceleration off)
 * or WebGL2 unavailability. Draws once per resize or Day/Night toggle (0% idle CPU).
 */
export function drawAlpineFooterSoftware2D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  assets: AlpineFooterAssets,
  isNight: boolean
): void {
  const img = isNight ? assets.night : assets.day;
  const iw = img.naturalWidth || 1344;
  const ih = img.naturalHeight || 756;
  const viewAspect = width / Math.max(1, height);
  const tNarrow = Math.max(0, Math.min(1, (viewAspect - 1.3) / 0.35));
  const isNarrow = 1 - tNarrow * tNarrow * (3 - 2 * tNarrow);
  const coverSpanY = assets.imgAspect / Math.max(viewAspect, 0.5);
  const wideSpanY = Math.max(0.65, Math.min(0.90, coverSpanY * 0.44 + 0.76 * 0.56));
  const spanY = wideSpanY * (1 - isNarrow) + 0.88 * isNarrow;
  const topY = Math.max(0.04, Math.min(0.16, 0.510 - spanY * 0.5));
  const botY = Math.max(0.80, Math.min(0.97, topY + spanY));
  const actualSpanY = botY - topY;
  const idealSpanX = (viewAspect * actualSpanY) / Math.max(assets.imgAspect, 0.5);
  const narrowSpanX = Math.max(0.56, Math.min(0.956, idealSpanX * 1.12));
  const spanX = 0.956 * (1 - isNarrow) + narrowSpanX * isNarrow;
  const bleedX = (1 - spanX) * 0.5;

  const sx = iw * bleedX;
  const sw = iw * spanX;
  const sy = ih * topY;
  const sh = ih * actualSpanY;

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);

  // Crisp upright serif DAVID / ORDONEZ softly blended into upper sky on landscape screens
  if (viewAspect >= 1.45) {
    ctx.save();
    ctx.font = `400 ${Math.round(height * 0.175)}px ${resolveSerifFamily()}`;
    ctx.fillStyle = isNight ? "rgba(220, 238, 234, 0.78)" : "rgba(252, 250, 245, 0.84)";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("DAVID", width * 0.195, height * 0.30);
    ctx.font = `400 ${Math.round(height * 0.140)}px ${resolveSerifFamily()}`;
    ctx.fillText("ORDONEZ", width * 0.785, height * 0.30);
    ctx.restore();
  }

  // Subtle bottom scrim for crisp link readability
  const scrim = ctx.createLinearGradient(0, height * 0.78, 0, height);
  scrim.addColorStop(0, "rgba(12, 22, 18, 0)");
  scrim.addColorStop(1, "rgba(12, 22, 18, 0.62)");
  ctx.fillStyle = scrim;
  ctx.fillRect(0, height * 0.78, width, height * 0.22);
}
