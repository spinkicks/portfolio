"use client";

// Ridgeline Dither Footer — a quiet, airy site footer that sits over a range of
// mountains printed in ordered dither. Six ridges, each generated from ridged
// noise, recede into valley mist that drifts slowly across them, and the whole
// range dissolves upward into the paper behind the quiet studio header.
//
// Storyboard. When activated (or scrolled into view standalone), the frame's
// hairline guides draw down, the minimal wordmark and links rise out of a soft
// blur one after the other, and the range develops back to front: each ridge
// climbs a few pixels while its dither threshold sweeps from paper to full tone,
// so the dots arrive in their ordered pattern the way a print comes up in the
// tray. The mist lifts last. Afterwards the mist keeps drifting; the pointer
// parts it like a lantern, tilts the ridges in parallax, and reads off the
// altitude of the crest beneath it. Click the range and a gust sweeps the mist
// sideways.

import * as React from "react";
import { identity } from "./studioData";

export interface RidgelinePalette {
  /** The footer background, and the colour the mist dissolves into. */
  paper: string;
  /** Body text and the logo. */
  ink: string;
  /** Muted accents and secondary metadata. */
  muted: string;
  /** Hairlines. */
  line: string;
  /** Accent token retained for preset parity. */
  heart: string;
  /** Dither tones from mist to deepest ridge. The first should be the paper. */
  tones: string[];
}

export type RidgelineTheme =
  | "evergreen"
  | "glacier"
  | "dusk"
  | "sepia"
  | "night";

export type RidgelinePreset = "auto" | RidgelineTheme;

export interface RidgelineNavLink {
  label: string;
  href: string;
}

export interface RidgelineDitherFooterProps {
  /** Wordmark name beside the ridge mark. Defaults to identity.name. */
  name?: string;
  /** Single contact email address. Defaults to identity.email. */
  email?: string;
  /** External profile links. Defaults to identity.links. */
  links?: readonly RidgelineNavLink[];
  /** Replace the built-in ridge mark. */
  logo?: React.ReactNode;
  /** Optional override for the back-to-top action. */
  onBackToTop?: () => void;
  /** Colours. Defaults to "evergreen". "auto" follows a .dark ancestor. */
  preset?: RidgelinePreset;
  /** Colour overrides, merged over the preset. */
  palette?: {
    paper?: string;
    ink?: string;
    muted?: string;
    line?: string;
    heart?: string;
    tones?: string[];
  };
  /** Which range to generate. Any integer. */
  seed?: number;
  /** How many ridges recede into the mist, 2–9. Defaults to 6. */
  ridges?: number;
  /** Size of one dither pixel in CSS px. Defaults to 2. */
  pixel?: number;
  /** How thick the drifting mist is, 0–1. Defaults to 0.8. */
  mist?: number;
  /** Speed the mist drifts at. 0 holds it still. Defaults to 1. */
  drift?: number;
  /** Radius, in CSS px, of the clearing the pointer makes. Defaults to 130. */
  radius?: number;
  /** Pointer parallax, mist clearing and the click gust. Defaults to true. */
  interactive?: boolean;
  /** Read out the altitude of the crest under the pointer. Defaults to true. */
  altimeter?: boolean;
  /** Widest the framed content gets. Defaults to "1240px". */
  maxWidth?: string;
  /** Face for body copy and links. */
  fontFamily?: string;
  /** Face for the editorial wordmark. */
  displayFamily?: string;
  /** Face for the altimeter readout. */
  monoFamily?: string;
  /** Root height. Defaults to "100dvh". */
  height?: string;
  /** The least height the range itself gets. Defaults to "420px". */
  sceneMinHeight?: string;
  /**
   * Optional externally controlled reveal gate (used by MonumentRidgelineFooter).
   * - `false`: keeps reveal unstarted and pauses RAF at 0% CPU/GPU.
   * - `true`: immediately triggers the reveal storyboard & animation loop.
   * - `undefined`: standalone IntersectionObserver trigger at 20% visibility.
   */
  revealActive?: boolean;
  /** Extra root class names. */
  className?: string;
}

const PRESETS: RidgelinePresetMap = {
  evergreen: {
    paper: "#f3f8f5",
    ink: "#14211a",
    muted: "#586b60",
    line: "#dce8e1",
    heart: "#e5484d",
    tones: [
      "#f3f8f5",
      "#d4ecdf",
      "#a5d7bb",
      "#69b38a",
      "#2e7c52",
      "#145131",
      "#0a2d1a",
    ],
  },
  glacier: {
    paper: "#f2f6fa",
    ink: "#121b26",
    muted: "#637184",
    line: "#dae3ed",
    heart: "#e5484d",
    tones: [
      "#f2f6fa",
      "#d6e6f4",
      "#a8cae7",
      "#6b9ecc",
      "#34679a",
      "#1a3e66",
      "#0b2140",
    ],
  },
  dusk: {
    paper: "#f8f4f7",
    ink: "#21151f",
    muted: "#7a6876",
    line: "#ecdfe8",
    heart: "#e5484d",
    tones: [
      "#f8f4f7",
      "#efdbe7",
      "#d9b2cb",
      "#b1789f",
      "#7a4975",
      "#4a2750",
      "#25102c",
    ],
  },
  sepia: {
    paper: "#f7f2ea",
    ink: "#231a10",
    muted: "#7b6d5c",
    line: "#e9dfcf",
    heart: "#d6452f",
    tones: [
      "#f7f2ea",
      "#efdfc6",
      "#ddbb8d",
      "#bb8a55",
      "#8a5a2e",
      "#5a3518",
      "#2f1a0b",
    ],
  },
  night: {
    paper: "#08100c",
    ink: "#e2eee7",
    muted: "#7d9286",
    line: "#18271f",
    heart: "#ff6369",
    tones: [
      "#08100c",
      "#0c1c14",
      "#123224",
      "#1a4b33",
      "#256a48",
      "#3a8c63",
      "#62b388",
    ],
  },
};

const SANS_STACK =
  'var(--font-geist-sans), "Inter", "Geist", "Helvetica Neue", Arial, system-ui, sans-serif';
const DISPLAY_STACK =
  'var(--font-cormorant), Georgia, "Times New Roman", serif';
const MONO_STACK =
  'var(--font-geist-mono), var(--font-jetbrains-mono), "JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace';

// #region ridge
// Pure helpers preserved identically for deterministic ordered-dither rendering.

/** Hex -> [r, g, b] in 0–255, or null for anything that isn't #rgb / #rrggbb. */
export function rdfHex(hex: string) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!m) return null;
  const h =
    m[1].length === 3
      ? m[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : m[1];
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/** [r, g, b] -> one opaque pixel for a little-endian Uint32 view of ImageData. */
export function rdfPack(rgb: number[]) {
  return ((255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]) >>> 0;
}

/** The classic 8×8 Bayer matrix, as thresholds in (0, 1). */
export const RDF_BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36,
  14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23,
  61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);

/** Palette index for a tone in [0, 1] across `n` colours at Bayer threshold `b`. */
export function rdfDither(tone: number, n: number, b: number) {
  const t = tone < 0 ? 0 : tone > 1 ? 1 : tone;
  const v = Math.floor(t * (n - 1) + b);
  return v > n - 1 ? n - 1 : v;
}

/** Integer lattice hash -> [0, 1). */
export function rdfHash(x: number, y: number, seed: number) {
  let h =
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
export function rdfNoise(x: number, y: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = rdfHash(xi, yi, seed);
  const b = rdfHash(xi + 1, yi, seed);
  const c = rdfHash(xi, yi + 1, seed);
  const d = rdfHash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal value noise, normalised back into [0, 1). */
export function rdfFbm(x: number, y: number, seed: number, octaves: number) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += rdfNoise(x, y, seed + o * 31) * amp;
    norm += amp;
    x *= 2.03;
    y *= 2.03;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Hermite step from e0 to e1, clamped. */
export function rdfSmooth(e0: number, e1: number, x: number) {
  const t =
    e1 === e0
      ? x < e0
        ? 0
        : 1
      : Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Ease-out cubic over a progress that may run outside [0, 1]. */
export function rdfEase(t: number) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - Math.pow(1 - c, 3);
}

/**
 * Crest row of ridge `i` of `layers` (0 is the farthest) for every column of
 * a `cols` × `rows` grid, plus `margin` columns either side for parallax.
 * Farther ridges sit higher with more, smaller peaks; nearer ones are lower,
 * broader and taller.
 */
export function rdfRidgeline(
  cols: number,
  rows: number,
  i: number,
  layers: number,
  seed: number,
  margin: number
) {
  const k = layers > 1 ? i / (layers - 1) : 1;
  const n = cols + margin * 2;
  const out = new Float32Array(n);
  const base = rows * (0.38 + 0.66 * Math.pow(k, 1.4));
  const amp = rows * (0.2 + 0.24 * k);
  const freq = 6 - 3.8 * k;
  // Near ridges climb toward both edges, one side more than the other, so the
  // range opens into a valley. Nothing climbs into the faded band at the top.
  const flankL = rows * 0.5 * k * k * k * (0.55 + 0.6 * rdfHash(i, 11, seed));
  const flankR = rows * 0.5 * k * k * k * (0.55 + 0.6 * rdfHash(i, 13, seed));
  const ceil = rows * 0.17;
  const tilt = (rdfHash(i, 7, seed) - 0.5) * rows * 0.34 * (0.4 + k);
  const s = (seed | 0) * 13 + i * 101;
  for (let x = 0; x < n; x++) {
    const u = (x - margin) / cols;
    const r1 = 1 - Math.abs(rdfNoise(u * freq + i * 3.7, 0.5, s) * 2 - 1);
    const r2 = 1 - Math.abs(rdfNoise(u * freq * 2.3, 3.5, s + 1) * 2 - 1);
    const f = rdfFbm(u * freq * 4.1, 9.5, s + 2, 3);
    const h = r1 * r1 * 0.62 + r2 * 0.24 + f * 0.14;
    const e = Math.min(1.2, Math.abs(u * 2 - 1));
    const y =
      base -
      h * amp +
      tilt * (u - 0.5) * 2 -
      (u < 0.5 ? flankL : flankR) * e * e * Math.sqrt(e);
    out[x] = y < ceil ? ceil - (ceil - y) * 0.25 : y;
  }
  return out;
}

/** Altitude in metres shown for a crest at `crest` rows down a `rows`-tall range. */
export function rdfElevation(
  crest: number,
  rows: number,
  layer: number,
  layers: number
) {
  const up = rows > 0 ? 1 - Math.min(1, Math.max(0, crest / rows)) : 0;
  return Math.round(420 + up * 2600 + (layers - 1 - layer) * 140);
}
// #endregion

const INV_2_32 = 1 / 4294967296;

/** Static 256-entry lookup table for Math.exp(-q) over q in [0, 4]. */
const RDF_EXP_LUT = (() => {
  const lut = new Float32Array(257);
  for (let i = 0; i <= 256; i++) {
    lut[i] = Math.exp(-(i / 64));
  }
  return lut;
})();

const RDF_BAYER_F32 = new Float32Array(RDF_BAYER);

const FOG_SEED_WARP = Math.imul(77, 1442695041);
const FOG_SEED_O0 = Math.imul(31, 1442695041);
const FOG_SEED_O1 = Math.imul(62, 1442695041);
const FOG_SEED_O2 = Math.imul(93, 1442695041);
const FOG_FBM_INV_NORM = 1 / 0.875;
const FOG_INV_SMOOTH_SPAN = 1 / (0.74 - 0.3);

function rdfFastNoise(x: number, y: number, seedTerm: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = Math.imul(xi, 374761393) + seedTerm;
  const x1 = Math.imul(xi + 1, 374761393) + seedTerm;
  const y0 = Math.imul(yi, 668265263);
  const y1 = Math.imul(yi + 1, 668265263);

  let ha = x0 + y0;
  ha = Math.imul(ha ^ (ha >>> 13), 1274126177);
  const a = ((ha ^ (ha >>> 16)) >>> 0) * INV_2_32;

  let hb = x1 + y0;
  hb = Math.imul(hb ^ (hb >>> 13), 1274126177);
  const b = ((hb ^ (hb >>> 16)) >>> 0) * INV_2_32;

  let hc = x0 + y1;
  hc = Math.imul(hc ^ (hc >>> 13), 1274126177);
  const c = ((hc ^ (hc >>> 16)) >>> 0) * INV_2_32;

  let hd = x1 + y1;
  hd = Math.imul(hd ^ (hd >>> 13), 1274126177);
  const d = ((hd ^ (hd >>> 16)) >>> 0) * INV_2_32;

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const RDF_CSS = `
.rdf-root {
  position: relative; display: grid; width: 100%; overflow: hidden; isolation: isolate;
  background: var(--rdf-paper); color: var(--rdf-ink); font-family: var(--rdf-sans);
  -webkit-font-smoothing: antialiased; --rdf-pad: clamp(22px, 3.4vw, 38px);
}
.rdf-frame {
  position: relative; display: grid; grid-template-rows: auto minmax(var(--rdf-scene-min), 1fr);
  width: 100%; max-width: var(--rdf-max); margin: 0 auto; min-height: 100%;
}
.rdf-frame::before, .rdf-frame::after {
  content: ""; position: absolute; top: 0; bottom: 0; width: 1px; z-index: 3; pointer-events: none;
  background: var(--rdf-line); transform: scaleY(0); transform-origin: 50% 0;
  transition: transform 1.4s cubic-bezier(.2,.7,.1,1);
}
.rdf-frame::before { left: 0; }
.rdf-frame::after { right: 0; transition-delay: .08s; }
.rdf-in .rdf-frame::before, .rdf-in .rdf-frame::after { transform: scaleY(1); }

.rdf-r {
  opacity: 0; transform: translateY(12px); filter: blur(5px);
  transition: opacity .9s cubic-bezier(.2,.7,.1,1), transform 1s cubic-bezier(.2,.7,.1,1), filter .9s ease;
  transition-delay: calc(var(--d, 0) * 1ms);
}
.rdf-in .rdf-r { opacity: 1; transform: none; filter: none; }

.rdf-top {
  position: relative; z-index: 2; display: flex; flex-wrap: wrap;
  align-items: flex-end; justify-content: space-between;
  gap: 20px 32px;
  padding: clamp(44px, 6.2vh, 72px) var(--rdf-pad) clamp(26px, 3.4vh, 40px);
}
.rdf-brand {
  display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
}
.rdf-logo {
  display: inline-flex; align-items: center; gap: 11px; color: var(--rdf-ink);
  text-decoration: none; font-family: var(--rdf-display);
  font-size: clamp(24px, 2.2vw, 29px); font-weight: 600;
  letter-spacing: -.015em; line-height: 1;
}
.rdf-mark { width: 30px; height: 21px; display: block; overflow: visible; flex-shrink: 0; }
.rdf-mark rect { fill: var(--rdf-paper); transition: transform .7s cubic-bezier(.2,.7,.1,1); }
.rdf-logo:hover .rdf-mist-a { transform: translateX(4px); }
.rdf-logo:hover .rdf-mist-b { transform: translateX(-5px); }

.rdf-email {
  position: relative; display: inline-flex; align-items: center;
  color: var(--rdf-muted); text-decoration: none;
  font-size: 13.5px; font-weight: 500; line-height: 1.3; letter-spacing: .005em;
  transition: color .3s ease;
}
.rdf-email::after {
  content: ""; position: absolute; left: 0; right: 0; bottom: -2px; height: 1px;
  background: var(--rdf-accent); transform: scaleX(0); transform-origin: 0 50%;
  transition: transform .45s cubic-bezier(.2,.7,.1,1);
}
.rdf-email:hover { color: var(--rdf-ink); }
.rdf-email:hover::after { transform: scaleX(1); }

.rdf-actions {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px 24px;
}
.rdf-nav {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px 24px;
}
.rdf-link {
  position: relative; display: inline-flex; align-items: center; gap: 6px;
  padding: 0; border: 0; background: transparent; font-family: var(--rdf-sans);
  color: var(--rdf-ink); text-decoration: none;
  font-size: 13.5px; font-weight: 450; line-height: 1.35; letter-spacing: -.005em;
  cursor: pointer; transition: color .3s ease, transform .45s cubic-bezier(.2,.7,.1,1);
}
.rdf-link::after {
  content: ""; position: absolute; left: 0; right: 0; bottom: -3px; height: 1px;
  background: var(--rdf-accent); transform: scaleX(0); transform-origin: 0 50%;
  transition: transform .45s cubic-bezier(.2,.7,.1,1);
}
.rdf-link:hover { color: var(--rdf-accent); transform: translateY(-1px); }
.rdf-link:hover::after { transform: scaleX(1); }

.rdf-top-btn { color: var(--rdf-muted); }
.rdf-top-btn:hover { color: var(--rdf-ink); }

.rdf-divider {
  display: inline-block; width: 1px; height: 12px; background: var(--rdf-line);
}

.rdf-link:focus-visible, .rdf-logo:focus-visible, .rdf-email:focus-visible {
  outline: 1px solid var(--rdf-accent); outline-offset: 4px; border-radius: 3px;
}

.rdf-scene { position: relative; z-index: 1; margin-top: -28px; overflow: hidden; }
.rdf-scene canvas {
  position: absolute; left: 0; bottom: 0; display: block; max-width: none;
  image-rendering: pixelated; image-rendering: crisp-edges;
}
.rdf-alt {
  position: absolute; left: 0; top: 0; z-index: 2; pointer-events: none; opacity: 0;
  transition: opacity .35s ease; font: 500 10px/1 var(--rdf-mono); letter-spacing: .08em; color: var(--rdf-ink);
}
.rdf-alt i {
  position: absolute; left: -4px; top: -4px; width: 8px; height: 8px; border-radius: 50%;
  background: var(--rdf-paper); box-shadow: 0 0 0 1.5px var(--rdf-ink);
}
.rdf-alt b { position: absolute; left: -.5px; bottom: 6px; width: 1px; height: 26px; background: var(--rdf-ink); opacity: .55; }
.rdf-alt span {
  position: absolute; left: 0; bottom: 34px; transform: translateX(-50%); white-space: nowrap; padding: 5px 7px 4px;
  border-radius: 5px; background: color-mix(in srgb, var(--rdf-paper) 88%, transparent); box-shadow: 0 0 0 1px var(--rdf-line);
  -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
}

@media (max-width: 760px) {
  .rdf-top { flex-direction: column; align-items: flex-start; gap: 18px; padding-top: 34px; }
  .rdf-actions { gap: 10px 18px; }
  .rdf-nav { gap: 10px 18px; }
  .rdf-divider { display: none; }
  .rdf-scene { margin-top: -20px; }
}
@media (prefers-reduced-motion: reduce) {
  .rdf-r, .rdf-frame::before, .rdf-frame::after, .rdf-link, .rdf-link::after, .rdf-email, .rdf-email::after, .rdf-mark rect { transition: none; }
  .rdf-r { filter: none; }
}
`;

export default function RidgelineDitherFooter({
  name = identity.name,
  email = identity.email,
  links = identity.links,
  logo,
  onBackToTop,
  preset = "evergreen",
  palette,
  seed = 7,
  ridges = 6,
  pixel = 2,
  mist = 0.8,
  drift = 1,
  radius = 130,
  interactive = true,
  altimeter = true,
  maxWidth = "1240px",
  fontFamily = SANS_STACK,
  displayFamily = DISPLAY_STACK,
  monoFamily = MONO_STACK,
  height = "100dvh",
  sceneMinHeight = "420px",
  revealActive,
  className = "",
}: RidgelineDitherFooterProps) {
  const rootRef = React.useRef<HTMLElement | null>(null);
  const sceneRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const altRef = React.useRef<HTMLDivElement | null>(null);
  const altTextRef = React.useRef<HTMLSpanElement | null>(null);

  // When the reveal began (performance.now()), shared by the CSS and the canvas
  // so a re-layout never replays it. null until the footer is first activated.
  const revealAt = React.useRef<number | null>(null);
  const revealActiveRef = React.useRef<boolean | undefined>(revealActive);
  const wakeRef = React.useRef<(() => void) | null>(null);
  const stopRef = React.useRef<(() => void) | null>(null);

  const [inView, setInView] = React.useState(false);
  const [dark, setDark] = React.useState(false);

  const base =
    preset === "auto"
      ? dark
        ? PRESETS.night
        : PRESETS.evergreen
      : PRESETS[preset] || PRESETS.evergreen;
  const colors = { ...base, ...(palette || {}) };
  const tones =
    colors.tones && colors.tones.length >= 2 ? colors.tones : base.tones;
  const deep = tones[Math.max(1, tones.length - 2)];
  const layers = Math.max(2, Math.min(9, Math.round(ridges)));

  const opts = React.useRef({ mist, drift, radius, interactive, altimeter });
  React.useEffect(() => {
    opts.current = { mist, drift, radius, interactive, altimeter };
  }, [mist, drift, radius, interactive, altimeter]);

  const tonesKey = tones.join(",");

  // "auto" follows a .dark class on the page.
  React.useEffect(() => {
    if (preset !== "auto") return;
    const read = () => {
      const root = rootRef.current;
      setDark(
        document.documentElement.classList.contains("dark") ||
          !!(root && root.closest(".dark"))
      );
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => mo.disconnect();
  }, [preset]);

  React.useEffect(() => {
    const root = rootRef.current;
    const scene = sceneRef.current;
    const canvas = canvasRef.current;
    if (!root || !scene || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const toneList = tonesKey.split(",");
    const pal = new Uint32Array(
      toneList.map((t) => rdfPack(rdfHex(t) || [128, 128, 128]))
    );
    const nTones = pal.length;

    let p = 2;
    let cols = 1;
    let rows = 1;
    let margin = 2;
    let img: ImageData | null = null;
    let buf = new Uint32Array(0);
    let tops: Float32Array[] = [];
    // Per layer, how deep the valley mist reaches under the crest, along its length.
    let pools: Float32Array[] = [];
    // Cached geometry buffers: only rebuilt when integer parallax shifts or
    // ridge reveal values change (0ms geometry cost on steady/gust frames).
    let colTop = new Float32Array(0);
    let baseToneBuf = new Float32Array(0);
    let pixelMkBuf = new Float32Array(0);
    let pixelBoostBuf = new Float32Array(0);
    let fadeLut = new Float32Array(0);
    let skyLut = new Float32Array(0);
    const rev = new Float32Array(layers);
    const lastRev = new Float32Array(layers);
    const curShifts = new Int32Array(layers);
    const lastShifts = new Int32Array(layers);
    const k = new Float32Array(layers);
    const toneBase = new Float32Array(layers);
    const fogDepth = new Float32Array(layers);
    const crestFactor = new Float32Array(layers);
    const mkLayer = new Float32Array(layers);
    const hashScale = new Float32Array(layers);
    const layerSeedTerm = new Int32Array(layers);
    const layerOffsets = new Int32Array(layers);
    for (let i = 0; i < layers; i++) {
      const ki = layers > 1 ? i / (layers - 1) : 1;
      k[i] = ki;
      toneBase[i] = 0.16 + 0.76 * Math.pow(ki, 1.6);
      crestFactor[i] = 0.88 - 0.45 * ki;
      mkLayer[i] = 0.95 - 0.5 * ki;
      hashScale[i] = 0.07 * ki;
      layerSeedTerm[i] = Math.imul(i | 0, 1442695041);
      lastRev[i] = -1;
      lastShifts[i] = 0x7fffffff;
    }
    let fog = new Float32Array(0);
    let fw = 1;
    let fh = 1;
    let ceil = 0;
    let fadeTo = 1;
    let lastFogT = Number.NaN;
    let lastMistK = -1;

    let raf = 0;
    let visible = true;
    let awake = true;
    let lastDraw = 0;
    let lastTick = performance.now();
    // Pointer, in grid cells: target and eased.
    let tx = 0;
    let ty = 0;
    let ex = 0;
    let ey = 0;
    let inside = false;
    let clear = 0;
    // Parallax in -1..1, target and eased.
    let pt = 0;
    let pe = 0;
    let windV = 0;
    let windX = 0;
    let altShown = false;
    let altLabel = "";

    const canRun = () =>
      (revealActiveRef.current === true || visible) &&
      !document.hidden &&
      revealActiveRef.current !== false &&
      revealAt.current !== null;

    const hideAltimeter = () => {
      const alt = altRef.current;
      if (alt && altShown) {
        altShown = false;
        alt.style.opacity = "0";
      }
    };

    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      if (revealActiveRef.current === false) {
        inside = false;
        pt = 0;
        hideAltimeter();
      }
    };

    const layout = () => {
      const rect = scene.getBoundingClientRect();
      p = Math.max(1, Math.round(pixel));
      cols = Math.max(8, Math.ceil(rect.width / p));
      rows = Math.max(8, Math.ceil(rect.height / p));
      canvas.width = cols;
      canvas.height = rows;
      canvas.style.width = cols * p + "px";
      canvas.style.height = rows * p + "px";
      img = ctx.createImageData(cols, rows);
      buf = new Uint32Array(img.data.buffer);
      margin = Math.ceil(cols * 0.045) + 3;
      ceil = Math.max(rows * 0.17, 64 / p);
      fadeTo = Math.max(rows * 0.3, 104 / p);
      tops = [];
      pools = [];
      for (let i = 0; i < layers; i++) {
        const t = rdfRidgeline(cols, rows, i, layers, seed, margin);
        for (let x = 0; x < t.length; x++) {
          if (t[x] < ceil) t[x] = ceil - (ceil - t[x]) * 0.2;
        }
        const pool = new Float32Array(t.length);
        for (let x = 0; x < t.length; x++) {
          pool[x] =
            0.45 +
            1.1 * rdfFbm(((x - margin) / cols) * 4, i * 5.3, seed + 9, 2);
        }
        tops.push(t);
        pools.push(pool);
      }
      colTop = new Float32Array(layers * cols);
      baseToneBuf = new Float32Array(cols * rows);
      pixelMkBuf = new Float32Array(cols * rows);
      pixelBoostBuf = new Float32Array(cols * rows);
      fadeLut = new Float32Array(rows);
      skyLut = new Float32Array(rows);
      const skyE0 = rows * 0.15;
      const skyE1 = rows * 0.6;
      for (let y = 0; y < rows; y++) {
        fadeLut[y] = rdfSmooth(0, fadeTo, y);
        skyLut[y] = 0.05 * rdfSmooth(skyE0, skyE1, y);
      }
      for (let i = 0; i < layers; i++) {
        fogDepth[i] = rows * (0.08 + 0.42 * k[i]);
        layerOffsets[i] = i * cols;
        lastRev[i] = -1;
        lastShifts[i] = 0x7fffffff;
      }
      // Quarter-resolution fog grid preserves exact spatial scale (still >8x
      // Nyquist for 3-octave low-frequency valley mist) at 4x lower CPU cost.
      fw = (cols >> 2) + 2;
      fh = (rows >> 2) + 2;
      fog = new Float32Array(fw * fh);
      lastFogT = Number.NaN;
      lastMistK = -1;
      awake = true;
    };

    const draw = (now: number) => {
      if (!img) return;
      const o = opts.current;
      const dt = Math.min(64, Math.max(0, now - lastTick));
      lastTick = now;
      const live = o.interactive && !reduced;
      const age = revealAt.current === null ? -1 : now - revealAt.current;

      // Ease the pointer, the clearing and the parallax toward their targets.
      const ease = 1 - Math.pow(0.82, dt / 16.7);
      const slow = 1 - Math.pow(0.93, dt / 16.7);
      ex += (tx - ex) * ease;
      ey += (ty - ey) * ease;
      clear += ((inside && o.interactive ? 1 : 0) - clear) * slow;
      pe += ((live ? pt : 0) - pe) * slow;
      windV *= Math.pow(0.965, dt / 16.7);
      windX += (windV * dt) / 1000;
      const fogT =
        (reduced ? 0 : (now / 1000) * 0.045 * Math.max(0, o.drift)) + windX;
      const mistK = Math.max(0, Math.min(1, o.mist));

      // The mist: a wide, slow fractal field at quarter resolution with mistK
      // baked in. Recomputes only when fogT advances >= 0.0012 (~0.08 px).
      if (
        Number.isNaN(lastFogT) ||
        Math.abs(fogT - lastFogT) >= 0.0012 ||
        mistK !== lastMistK
      ) {
        lastFogT = fogT;
        lastMistK = mistK;
        const sx = 18 / cols;
        const sy = 8.8 / rows;
        const warpShift = fogT * 0.6;
        for (let gy = 0; gy < fh; gy++) {
          const ny = gy * sy;
          const nyWarp = ny * 0.8;
          const rowOff = gy * fw;
          for (let gx = 0; gx < fw; gx++) {
            const nx = gx * sx + fogT;
            const warp =
              rdfFastNoise(nx * 0.45 - warpShift, nyWarp, FOG_SEED_WARP) * 0.6;
            const fx = nx + warp;
            const fy = ny + warp * 0.4;
            const v0 = rdfFastNoise(fx, fy, FOG_SEED_O0);
            const fx1 = fx * 2.03;
            const fy1 = fy * 2.03;
            const v1 = rdfFastNoise(fx1, fy1, FOG_SEED_O1);
            const v2 = rdfFastNoise(fx1 * 2.03, fy1 * 2.03, FOG_SEED_O2);
            const v = (v0 * 0.5 + v1 * 0.25 + v2 * 0.125) * FOG_FBM_INV_NORM;
            let st = (v - 0.3) * FOG_INV_SMOOTH_SPAN;
            if (st < 0) st = 0;
            else if (st > 1) st = 1;
            fog[rowOff + gx] = st * st * (3 - 2 * st) * mistK;
          }
        }
      }

      // Check whether any ridge's reveal progress or integer parallax shift
      // changed since the previous frame.
      let geomDirty = false;
      for (let i = 0; i < layers; i++) {
        const rv = age < 0 ? 0 : rdfEase((age - i * 95) / 850);
        const sh = Math.round(pe * (0.25 + k[i]) * 0.75 * (margin - 3));
        rev[i] = rv;
        curShifts[i] = sh;
        if (sh !== lastShifts[i] || Math.abs(rv - lastRev[i]) > 1e-4) {
          geomDirty = true;
        }
      }

      if (geomDirty) {
        for (let i = 0; i < layers; i++) {
          lastShifts[i] = curShifts[i];
          lastRev[i] = rev[i];
          const rise = (1 - rev[i]) * rows * 0.09;
          const sh = curShifts[i];
          const t = tops[i];
          const baseIdx = layerOffsets[i];
          for (let x = 0; x < cols; x++) {
            colTop[baseIdx + x] = t[x + margin + sh] + rise;
          }
        }

        // Column-span geometry paint: touches each pixel once in vertical
        // ridge spans with all per-column scalars held in registers (zero
        // per-pixel layer search).
        for (let x = 0; x < cols; x++) {
          let yBottom = rows;
          for (let i = layers - 1; i >= 0; i--) {
            const topVal = colTop[layerOffsets[i] + x];
            let yStart = Math.ceil(topVal);
            if (yStart < 0) yStart = 0;
            if (yStart >= yBottom) continue;

            const t = tops[i];
            const last = t.length - 1;
            const at = x + margin + curShifts[i];
            const poolVal = fogDepth[i] * pools[i][at];
            const invP = poolVal > 0 ? 1 / poolVal : 0;
            const invHalfP = invP * 2;
            const atP2 = at + 2 > last ? last : at + 2;
            const atM2 = at - 2 < 0 ? 0 : at - 2;
            const slRaw = (t[atP2] - t[atM2]) * 0.06;
            const slClamped =
              slRaw < -0.2 ? -0.2 : slRaw > 0.2 ? 0.2 : slRaw;
            const hashXTerm =
              Math.imul((x + Math.round(topVal * 7)) | 0, 374761393) +
              layerSeedTerm[i];
            const tBase = toneBase[i];
            const cFac = crestFactor[i];
            const hScale = hashScale[i];
            const rv = rev[i];
            const mk = mkLayer[i];
            const boost = 0.16 * rv;

            let pIdx = yStart * cols + x;
            for (let y = yStart; y < yBottom; y++, pIdx += cols) {
              const d = y - topVal;
              let s1 = d * invP;
              if (s1 > 1) s1 = 1;
              else if (s1 < 0) s1 = 0;
              let tone = tBase * (1 - s1 * s1 * (3 - 2 * s1) * cFac);

              let s2 = d * invHalfP;
              if (s2 > 1) s2 = 1;
              else if (s2 < 0) s2 = 0;
              tone += slClamped * (1 - s2 * s2 * (3 - 2 * s2));

              let h = hashXTerm + Math.imul(d | 0, 668265263);
              h = Math.imul(h ^ (h >>> 13), 1274126177);
              h ^= h >>> 16;
              tone += ((h >>> 0) * INV_2_32 - 0.5) * hScale;

              baseToneBuf[pIdx] = tone * rv;
              pixelMkBuf[pIdx] = mk;
              pixelBoostBuf[pIdx] = boost;
            }
            yBottom = yStart;
            if (yBottom === 0) break;
          }

          let pIdx = x;
          for (let y = 0; y < yBottom; y++, pIdx += cols) {
            baseToneBuf[pIdx] = skyLut[y];
            pixelMkBuf[pIdx] = 0.3;
            pixelBoostBuf[pIdx] = 0;
          }
        }
      }

      const lift = age < 0 ? 1 : 1 - rdfEase((age - 260) / 1100);
      const liftMist = lift * 0.55;
      const mistGlow = 0.09 * (1 - lift);
      const r = Math.max(1, o.radius / p);
      const r2 = r * r;
      const r2x4 = r2 * 4;
      const invR2x64 = 64 / r2;
      const hasClear = clear > 0.01;
      const nTonesMinus1 = nTones - 1;
      const paperPx = pal[0];

      // Ultra-tight sequential composite + Bayer dither pass (~1.5ms for 240k px).
      for (let y = 0; y < rows; y++) {
        const fade = fadeLut[y];
        const rowOff = y * cols;
        if (fade === 0) {
          buf.fill(paperPx, rowOff, rowOff + cols);
          continue;
        }
        const frow = (y >> 2) * fw;
        const by = (y & 7) * 8;
        const dyc = (y - ey) * 1.5;
        const dyc2 = dyc * dyc;

        if (hasClear && dyc2 < r2x4) {
          for (let x = 0; x < cols; x++) {
            const pIdx = rowOff + x;
            let tone = baseToneBuf[pIdx];
            let m = fog[frow + (x >> 2)] * pixelMkBuf[pIdx];
            const dx = x - ex;
            const dist2 = dx * dx + dyc2;
            if (dist2 < r2x4) {
              const c = clear * RDF_EXP_LUT[(dist2 * invR2x64) | 0];
              m *= 1 - c * 0.92;
              tone += c * pixelBoostBuf[pIdx];
            }
            if (tone > 0.93) tone = 0.93;
            m += liftMist;
            if (m > 1) m = 1;
            tone = (tone * (1 - m) + mistGlow * m) * fade;
            const tc = tone < 0 ? 0 : tone > 1 ? 1 : tone;
            let pi = (tc * nTonesMinus1 + RDF_BAYER_F32[by + (x & 7)]) | 0;
            if (pi > nTonesMinus1) pi = nTonesMinus1;
            buf[pIdx] = pal[pi];
          }
        } else {
          for (let x = 0; x < cols; x++) {
            const pIdx = rowOff + x;
            let tone = baseToneBuf[pIdx];
            if (tone > 0.93) tone = 0.93;
            let m = fog[frow + (x >> 2)] * pixelMkBuf[pIdx] + liftMist;
            if (m > 1) m = 1;
            tone = (tone * (1 - m) + mistGlow * m) * fade;
            const tc = tone < 0 ? 0 : tone > 1 ? 1 : tone;
            let pi = (tc * nTonesMinus1 + RDF_BAYER_F32[by + (x & 7)]) | 0;
            if (pi > nTonesMinus1) pi = nTonesMinus1;
            buf[pIdx] = pal[pi];
          }
        }
      }
      ctx.putImageData(img, 0, 0);

      // The altimeter rides the crest of the ridge under the pointer, clamped
      // cleanly within the scene horizontally so the badge never clips.
      const alt = altRef.current;
      const label = altTextRef.current;
      let show = false;
      if (alt && label && o.altimeter && inside && age > 900) {
        const x = Math.max(0, Math.min(cols - 1, Math.round(ex)));
        for (let i = layers - 1; i >= 0; i--) {
          const crest = colTop[i * cols + x];
          if (ey >= crest - 6) {
            show = true;
            const px = x * p;
            const py = crest * p;
            alt.style.transform =
              "translate(" + px.toFixed(1) + "px," + py.toFixed(1) + "px)";

            const sceneW = cols * p;
            const halfBadge = 44;
            let labelShift = 0;
            if (px < halfBadge) labelShift = halfBadge - px;
            else if (px > sceneW - halfBadge)
              labelShift = sceneW - halfBadge - px;
            label.style.transform =
              labelShift === 0
                ? "translateX(-50%)"
                : `translateX(calc(-50% + ${labelShift.toFixed(1)}px))`;

            const text =
              rdfElevation(crest, rows, i, layers).toLocaleString("en-US") +
              " m";
            if (text !== altLabel) {
              altLabel = text;
              label.textContent = text;
            }
            break;
          }
        }
      }
      if (alt && show !== altShown) {
        altShown = show;
        alt.style.opacity = show ? "1" : "0";
      }

      const settling =
        Math.abs(tx - ex) + Math.abs(ty - ey) > 0.05 ||
        Math.abs((inside && o.interactive ? 1 : 0) - clear) > 0.005 ||
        Math.abs((live ? pt : 0) - pe) > 0.001 ||
        Math.abs(windV) > 0.002;
      awake =
        (age >= 0 && age < 1900) ||
        settling ||
        (!reduced && o.drift > 0);
    };

    const busy = () => {
      const age =
        revealAt.current === null ? -1 : performance.now() - revealAt.current;
      return (
        (age >= 0 && age < 1900) ||
        inside ||
        Math.abs(windV) > 0.002 ||
        Math.abs(pt - pe) > 0.001
      );
    };

    const loop = (now: number) => {
      raf = 0;
      if (!canRun()) return;
      // Full rate while revealing or under the pointer; idle drift ticks at ~30fps.
      if (busy() || now - lastDraw > 32) {
        draw(now);
        lastDraw = now;
      }
      if (awake && canRun()) {
        raf = requestAnimationFrame(loop);
      }
    };

    const wake = () => {
      awake = true;
      if (!raf && canRun()) {
        lastTick = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };

    wakeRef.current = wake;
    stopRef.current = stop;

    const onMove = (e: PointerEvent) => {
      if (revealActiveRef.current === false) return;
      const o = opts.current;
      if (!o.interactive && !o.altimeter) return;
      const b = root.getBoundingClientRect();
      pt = b.width > 0 ? ((e.clientX - b.left) / b.width) * 2 - 1 : 0;
      const s = scene.getBoundingClientRect();
      const lx = (e.clientX - s.left) / p;
      const ly = (e.clientY - s.top) / p;
      const was = inside;
      inside = lx >= 0 && ly >= 0 && lx < cols && ly < rows;
      tx = lx;
      ty = ly;
      if (inside && !was) {
        ex = tx;
        ey = ty;
      }
      wake();
    };

    const onLeave = () => {
      pt = 0;
      inside = false;
      wake();
    };

    const onDown = (e: PointerEvent) => {
      if (revealActiveRef.current === false) return;
      if (!opts.current.interactive || reduced || !inside) return;
      if ((e.target as HTMLElement).closest("a,button")) return;
      // A gust blows the mist away from whichever side was clicked.
      windV += tx < cols / 2 ? 1.4 : -1.4;
      wake();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else if (canRun()) {
        wake();
      }
    };

    layout();
    if (canRun()) {
      draw(performance.now());
      wake();
    } else if (img) {
      buf.fill(pal[0]);
      ctx.putImageData(img, 0, 0);
    }

    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    root.addEventListener("pointerdown", onDown);
    document.addEventListener("visibilitychange", onVisibilityChange);

    const ro = new ResizeObserver(() => {
      layout();
      if (canRun()) {
        draw(performance.now());
        wake();
      } else if (img) {
        buf.fill(pal[0]);
        ctx.putImageData(img, 0, 0);
      }
    });
    ro.observe(scene);

    const io = new IntersectionObserver((entries) => {
      visible = entries[0] ? entries[0].isIntersecting : true;
      if (visible && canRun()) {
        wake();
      } else if (!visible) {
        stop();
      }
    });
    io.observe(root);

    return () => {
      stop();
      wakeRef.current = null;
      stopRef.current = null;
      ro.disconnect();
      io.disconnect();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      root.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [seed, layers, pixel, tonesKey]);

  // Controlled lifecycle gate (MonumentRidgelineFooter).
  React.useEffect(() => {
    revealActiveRef.current = revealActive;
    if (revealActive === undefined) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (revealActive === false) {
      stopRef.current?.();
      return;
    }
    if (revealAt.current === null) {
      revealAt.current = reduced ? -Infinity : performance.now();
    }
    setInView(true);
    wakeRef.current?.();
  }, [revealActive]);

  // Standalone reveal trigger when revealActive is omitted.
  React.useEffect(() => {
    if (revealActive !== undefined) return;
    const root = rootRef.current;
    if (!root) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        if (revealAt.current === null) {
          revealAt.current = reduced ? -Infinity : performance.now();
        }
        setInView(true);
        wakeRef.current?.();
        io.disconnect();
      },
      { threshold: 0.2 }
    );
    io.observe(root);
    return () => io.disconnect();
  }, [revealActive]);

  const handleBackToTop = () => {
    if (onBackToTop) {
      onBackToTop();
      return;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer
      ref={rootRef}
      aria-label="Ridgeline Dither Footer"
      className={
        "rdf-root" +
        (inView ? " rdf-in" : "") +
        (className ? " " + className : "")
      }
      style={
        {
          height,
          minHeight: height,
          "--rdf-scene-min": sceneMinHeight,
          "--rdf-paper": colors.paper,
          "--rdf-ink": colors.ink,
          "--rdf-muted": colors.muted,
          "--rdf-line": colors.line,
          "--rdf-heart": colors.heart,
          "--rdf-deep": deep,
          "--rdf-accent": tones[Math.max(1, tones.length - 3)],
          "--rdf-max": maxWidth,
          "--rdf-sans": fontFamily,
          "--rdf-display": displayFamily,
          "--rdf-mono": monoFamily,
        } as React.CSSProperties
      }
    >
      <style>{RDF_CSS}</style>
      <div className="rdf-frame">
        <div className="rdf-top">
          <div className="rdf-brand">
            <a
              className="rdf-logo rdf-r"
              style={{ "--d": 120 } as React.CSSProperties}
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                handleBackToTop();
              }}
            >
              {logo ?? <RidgeMark />}
              <span>{name}</span>
            </a>
            <a
              className="rdf-email rdf-r"
              style={{ "--d": 210 } as React.CSSProperties}
              href={`mailto:${email}`}
            >
              {email}
            </a>
          </div>

          <div className="rdf-actions">
            <nav className="rdf-nav" aria-label="External profiles">
              {links.map((link, idx) => (
                <a
                  key={link.label}
                  className="rdf-link rdf-r"
                  style={{ "--d": 240 + idx * 55 } as React.CSSProperties}
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <span
              className="rdf-divider rdf-r"
              style={{ "--d": 480 } as React.CSSProperties}
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={handleBackToTop}
              className="rdf-link rdf-top-btn rdf-r"
              style={{ "--d": 520 } as React.CSSProperties}
            >
              <span>Back to top</span>
              <span aria-hidden="true">↑</span>
            </button>
          </div>
        </div>

        <div ref={sceneRef} className="rdf-scene">
          <canvas ref={canvasRef} aria-hidden="true" />
          <div ref={altRef} className="rdf-alt" aria-hidden="true">
            <b />
            <i />
            <span ref={altTextRef} />
          </div>
        </div>
      </div>
    </footer>
  );
}

/** Two peaks with mist drawn through them. The bands slide apart on hover. */
function RidgeMark() {
  return (
    <svg className="rdf-mark" viewBox="0 0 30 21" aria-hidden="true">
      <path fill="currentColor" d="M0 21 L10.5 3 L16 12.2 L20.5 6.5 L30 21 Z" />
      <rect className="rdf-mist-a" x="-2" y="12.6" width="19" height="1.7" />
      <rect className="rdf-mist-b" x="13" y="16.4" width="19" height="1.7" />
    </svg>
  );
}

type RidgelinePresetMap = { [K in RidgelineTheme]: RidgelinePalette };
