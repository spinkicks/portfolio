"use client";

// Ridgeline Dither Footer — a quiet, airy site footer that sits over a range of
// mountains printed in ordered dither. Six ridges, each generated from ridged
// noise, recede into valley mist that drifts slowly across them, and the whole
// range dissolves upward into the paper behind the quiet studio header.
//
// Storyboard. When activated (or scrolled into view standalone), the minimal
// wordmark and links rise out of a soft blur one after the other, and the
// full-bleed range develops back to front on the GPU via a WebGL2 fragment
// shader (with automatic Canvas2D fallback): each ridge climbs a few pixels
// while its dither threshold sweeps from paper to full tone, so the dots arrive
// in their ordered pattern the way a print comes up in the tray. The mist lifts
// last. Afterwards the mist keeps drifting; the pointer parts it like a
// lantern, tilts the ridges in parallax, and reads off the altitude of the
// crest beneath it. Click the range and a gust sweeps the mist sideways.

import * as React from "react";
import { getClientGpuTier } from "./gpuTier";
import { loopProbe, PERF, task as perfTask } from "./core/perfProbe";
import { frozenOrigin, layerEnabled, nullDraw } from "./core/testHooks";
import { clockNow, frameDt, frameTime, layerNull, seedMix } from "./core/testHooksCore";

/** Full reveal duration (ms): the canvas is busy while `age < 1900`. Used as the `?freeze` settle. */
const RDF_REVEAL_SETTLE_MS = 1900;
import { identity } from "./studioData";
import {
  PRESETS,
  RDF_BAYER,
  RDF_BAYER_F32,
  RDF_EXP_LUT,
  RDF_INV_2_32,
  RDF_MAX_LAYERS,
  RDF_MAX_TONES,
  FOG_FBM_INV_NORM,
  FOG_INV_SMOOTH_SPAN,
  FOG_SEED_O0,
  FOG_SEED_O1,
  FOG_SEED_O2,
  FOG_SEED_WARP,
  disposeRidgelineWebGL2,
  initRidgelineWebGL2,
  rdfDither,
  rdfEase,
  rdfElevation,
  rdfFastNoise,
  rdfFbm,
  rdfHash,
  rdfHex,
  rdfNoise,
  rdfPack,
  rdfRidgeline,
  rdfSmooth,
  type RidgelinePalette,
  type RidgelinePreset,
  type RidgelineTheme,
  type RidgelineWebGL2State,
} from "./ridgeline/ridgelineEngine";

export {
  PRESETS,
  RDF_BAYER,
  rdfDither,
  rdfEase,
  rdfElevation,
  rdfFbm,
  rdfHash,
  rdfHex,
  rdfNoise,
  rdfPack,
  rdfRidgeline,
  rdfSmooth,
};
export type { RidgelinePalette, RidgelinePreset, RidgelineTheme };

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
  /** Widest the outer frame gets. Defaults to "100%" (full-bleed edge-to-edge). */
  maxWidth?: string;
  /** Face for body copy and links. */
  fontFamily?: string;
  /** Face for the editorial wordmark. */
  displayFamily?: string;
  /** Face for the altimeter readout. */
  monoFamily?: string;
  /** Root height. Defaults to "50dvh". */
  height?: string;
  /** The least height the range itself gets. Defaults to "240px". */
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

const SANS_STACK =
  'var(--font-geist-sans), "Inter", "Geist", "Helvetica Neue", Arial, system-ui, sans-serif';
const DISPLAY_STACK =
  'var(--font-cormorant), Georgia, "Times New Roman", serif';
const MONO_STACK =
  'var(--font-geist-mono), var(--font-jetbrains-mono), "JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace';

const LINK_ICON_PATHS: Record<string, string> = {
  github: "/icons/github.svg",
  linkedin: "/icons/linkedin.svg",
  x: "/icons/x.svg",
  devpost: "/icons/devpost.svg",
};

const RDF_CSS = `
.rdf-root {
  position: relative; display: grid; width: 100%; overflow: hidden; isolation: isolate;
  background: var(--rdf-paper); color: var(--rdf-ink); font-family: var(--rdf-sans);
  -webkit-font-smoothing: antialiased;
}
.rdf-frame {
  position: relative; display: grid; grid-template-rows: auto minmax(var(--rdf-scene-min), 1fr);
  width: 100%; max-width: var(--rdf-max); margin: 0 auto; height: 100%; min-height: 100%;
}

.rdf-r {
  opacity: 0; transform: translateY(10px); filter: blur(4px);
  transition: opacity .85s cubic-bezier(.2,.7,.1,1), transform .95s cubic-bezier(.2,.7,.1,1), filter .85s ease;
  transition-delay: calc(var(--d, 0) * 1ms);
}
.rdf-in .rdf-r { opacity: 1; transform: none; filter: none; }

.rdf-top {
  position: relative; z-index: 2; display: flex; flex-wrap: wrap;
  align-items: flex-end; justify-content: space-between;
  gap: 12px 28px;
  width: 100%; max-width: 1320px; margin: 0 auto; box-sizing: border-box;
  padding: 18px 24px 10px;
}
@media (min-width: 640px) {
  .rdf-top { padding: 20px 56px 12px; }
}
.rdf-brand {
  display: flex; flex-direction: column; align-items: flex-start; gap: 5px;
}
.rdf-logo {
  display: inline-flex; align-items: center; gap: 10px; color: var(--rdf-ink);
  text-decoration: none; font-family: var(--rdf-display);
  font-size: clamp(22px, 2vw, 27px); font-weight: 600;
  letter-spacing: -.015em; line-height: 1;
}
.rdf-mark { width: 28px; height: 20px; display: block; overflow: visible; flex-shrink: 0; }
.rdf-mark rect { fill: var(--rdf-paper); transition: transform .7s cubic-bezier(.2,.7,.1,1); }
.rdf-logo:hover .rdf-mist-a { transform: translateX(4px); }
.rdf-logo:hover .rdf-mist-b { transform: translateX(-5px); }

.rdf-email {
  position: relative; display: inline-flex; align-items: center;
  color: var(--rdf-muted); text-decoration: none;
  font-size: 13px; font-weight: 500; line-height: 1.25; letter-spacing: .005em;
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
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px;
}
.rdf-nav {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px;
}
.rdf-link {
  position: relative; display: inline-flex; align-items: center; gap: 6px;
  padding: 0; border: 0; background: transparent; font-family: var(--rdf-sans);
  color: var(--rdf-ink); text-decoration: none;
  font-size: 13px; font-weight: 450; line-height: 1.3; letter-spacing: -.005em;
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

.rdf-scene { position: relative; z-index: 1; width: 100%; margin-top: -14px; overflow: hidden; touch-action: pan-y; }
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
  .rdf-top { flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 20px 8px; }
  .rdf-actions { gap: 4px 14px; }
  .rdf-nav { gap: 4px 14px; }
  .rdf-link, .rdf-email { min-height: 32px; }
  .rdf-divider { display: none; }
  .rdf-scene { margin-top: -10px; }
}
@media (prefers-reduced-motion: reduce) {
  .rdf-r, .rdf-link, .rdf-link::after, .rdf-email, .rdf-email::after, .rdf-mark rect { transition: none; }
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
  maxWidth = "100%",
  fontFamily = SANS_STACK,
  displayFamily = DISPLAY_STACK,
  monoFamily = MONO_STACK,
  height = "50svh",
  sceneMinHeight = "240px",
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
  const refreshRectsRef = React.useRef<(() => void) | null>(null);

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

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const toneList = tonesKey.split(",");
    const rgbList = toneList.map((t) => rdfHex(t) || [128, 128, 128]);
    const pal = new Uint32Array(rgbList.map((rgb) => rdfPack(rgb)));
    const nTones = pal.length;
    const palRGB = new Float32Array(RDF_MAX_TONES * 3);
    for (let i = 0; i < Math.min(nTones, RDF_MAX_TONES); i++) {
      palRGB[i * 3] = rgbList[i][0] / 255;
      palRGB[i * 3 + 1] = rgbList[i][1] / 255;
      palRGB[i * 3 + 2] = rgbList[i][2] / 255;
    }
    const paperR = palRGB[0];
    const paperG = palRGB[1];
    const paperB = palRGB[2];

    // `?without=footer-ridgeline` (P0-05): no context, loop or listener.
    if (!layerEnabled("footer-ridgeline")) return;

    let activeCanvas: HTMLCanvasElement = canvas;
    let replacedCanvas: HTMLCanvasElement | null = null;
    let glState: RidgelineWebGL2State | null = null;
    let ctx2d: CanvasRenderingContext2D | null = null;
    let contextLost = false;
    const gpuTier = getClientGpuTier();

    const acquire2DFallback = () => {
      if (ctx2d) return true;
      disposeRidgelineWebGL2(glState);
      glState = null;
      const direct = activeCanvas.getContext("2d");
      if (direct) {
        ctx2d = direct;
        return true;
      }
      // If a WebGL2 context was previously bound to `canvas`, insert a fresh
      // sibling canvas so the automatic Canvas2D fallback always succeeds.
      const fallback = document.createElement("canvas");
      fallback.setAttribute("aria-hidden", "true");
      fallback.style.cssText = activeCanvas.style.cssText;
      if (activeCanvas.parentNode) {
        activeCanvas.parentNode.insertBefore(fallback, activeCanvas);
        activeCanvas.style.display = "none";
        replacedCanvas = fallback;
        activeCanvas = fallback;
        ctx2d = fallback.getContext("2d");
      }
      return ctx2d !== null;
    };

    if (gpuTier !== "software" && nTones <= RDF_MAX_TONES) {
      const glInitT0 = PERF ? performance.now() : 0;
      glState = initRidgelineWebGL2(activeCanvas, palRGB, nTones, layers);
      // Context creation, shader compile and program link.
      if (PERF) perfTask("footer-ridgeline:gl-init", performance.now() - glInitT0);
    }
    if (!glState && !acquire2DFallback()) return;

    let p = 2;
    let cols = 1;
    let rows = 1;
    let margin = 2;
    let texWidth = 5;
    let tops: Float32Array[] = [];
    // Per layer, how deep the valley mist reaches under the crest, along its length.
    let pools: Float32Array[] = [];
    // Shared per-layer state (fixed 9-element typed arrays for zero-alloc GPU uploads).
    const rev9 = new Float32Array(RDF_MAX_LAYERS);
    const shift9 = new Int32Array(RDF_MAX_LAYERS);
    const k = new Float32Array(layers);

    // Cached bounding rects to avoid forced layout reads inside hot pointermove (`onMove`).
    let rootRect = { left: 0, width: 0 };
    let sceneRect = { left: 0, top: 0, width: 0, height: 0 };

    // Canvas2D-only fallback buffers (left unallocated when running on WebGL2 GPU).
    let img: ImageData | null = null;
    let buf = new Uint32Array(0);
    let colTop = new Float32Array(0);
    let baseToneBuf = new Float32Array(0);
    let pixelMkBuf = new Float32Array(0);
    let pixelBoostBuf = new Float32Array(0);
    let fadeLut = new Float32Array(0);
    let skyLut = new Float32Array(0);
    const lastRev = new Float32Array(layers);
    const lastShifts = new Int32Array(layers);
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

    const updateCachedRects = () => {
      const b = root.getBoundingClientRect();
      const s = scene.getBoundingClientRect();
      rootRect = { left: b.left, width: b.width };
      sceneRect = { left: s.left, top: s.top, width: s.width, height: s.height };
      visible = b.bottom > 0 && b.top < window.innerHeight;
    };

    const canRun = () =>
      visible &&
      !contextLost &&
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

    const drawProbe = loopProbe({ id: "footer-ridgeline:draw", layer: "footer-ridgeline" });
    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      drawProbe.setActive(false);
      if (revealActiveRef.current === false) {
        inside = false;
        pt = 0;
        hideAltimeter();
      }
    };

    const clearToPaper = () => {
      if (glState && !contextLost) {
        const { gl } = glState;
        gl.viewport(0, 0, cols, rows);
        gl.clearColor(paperR, paperG, paperB, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      } else if (ctx2d && img) {
        buf.fill(pal[0]);
        ctx2d.putImageData(img, 0, 0);
      }
    };

    // Tiny O(layers) crest altimeter readout, decoupled from GPU/2D rendering.
    const updateAltimeter = (age: number) => {
      const alt = altRef.current;
      const label = altTextRef.current;
      const o = opts.current;
      let show = false;
      if (
        alt &&
        label &&
        o.altimeter &&
        inside &&
        age > 900 &&
        tops.length === layers
      ) {
        const x = Math.max(0, Math.min(cols - 1, Math.round(ex)));
        for (let i = layers - 1; i >= 0; i--) {
          const t = tops[i];
          const at = Math.max(
            0,
            Math.min(t.length - 1, x + margin + shift9[i])
          );
          const crest = t[at] + (1 - rev9[i]) * rows * 0.09;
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
    };

    const layout = () => {
      updateCachedRects();
      p = Math.max(gpuTier === "software" ? 3 : 1, Math.round(pixel));
      cols = Math.max(8, Math.ceil(sceneRect.width / p));
      rows = Math.max(8, Math.ceil(sceneRect.height / p));
      margin = Math.ceil(cols * 0.045) + 3;
      texWidth = cols + margin * 2;
      ceil = Math.max(rows * 0.17, 56 / p);
      fadeTo = Math.max(rows * 0.28, 76 / p);

      if (glState && texWidth > glState.maxTexSize) {
        acquire2DFallback();
      }

      activeCanvas.width = cols;
      activeCanvas.height = rows;
      activeCanvas.style.width = cols * p + "px";
      activeCanvas.style.height = rows * p + "px";

      tops = [];
      pools = [];
      for (let i = 0; i < layers; i++) {
        const t = rdfRidgeline(cols, rows, i, layers, seedMix(seed), margin);
        for (let x = 0; x < t.length; x++) {
          if (t[x] < ceil) t[x] = ceil - (ceil - t[x]) * 0.2;
        }
        const pool = new Float32Array(t.length);
        for (let x = 0; x < t.length; x++) {
          pool[x] =
            0.45 +
            1.1 * rdfFbm(((x - margin) / cols) * 4, i * 5.3, seedMix(seed) + 9, 2);
        }
        tops.push(t);
        pools.push(pool);
      }

      if (glState && !contextLost) {
        // Pack precomputed 1D ridgeline crests & valley mist pools into a tiny
        // RG32F data texture (texWidth x layers), uploaded once per resize.
        const ridgeData = new Float32Array(texWidth * layers * 2);
        for (let i = 0; i < layers; i++) {
          const t = tops[i];
          const pl = pools[i];
          const rowBase = i * texWidth * 2;
          for (let x = 0; x < texWidth; x++) {
            const idx = rowBase + x * 2;
            ridgeData[idx] = t[x];
            ridgeData[idx + 1] = pl[x];
          }
        }
        const { gl, program, ridgeTex, loc } = glState;
        gl.viewport(0, 0, cols, rows);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, ridgeTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RG32F,
          texWidth,
          layers,
          0,
          gl.RG,
          gl.FLOAT,
          ridgeData
        );
        gl.useProgram(program);
        gl.uniform1i(loc.cols, cols);
        gl.uniform1i(loc.rows, rows);
        gl.uniform1i(loc.margin, margin);
        gl.uniform1i(loc.texWidth, texWidth);
        gl.uniform1f(loc.fadeTo, fadeTo);
      } else if (ctx2d) {
        img = ctx2d.createImageData(cols, rows);
        buf = new Uint32Array(img.data.buffer);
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
        fw = (cols >> 2) + 2;
        fh = (rows >> 2) + 2;
        fog = new Float32Array(fw * fh);
        lastFogT = Number.NaN;
        lastMistK = -1;
      }

      awake = true;
    };

    const draw2DFallback = (
      fogT: number,
      mistK: number,
      liftMist: number,
      mistGlow: number,
      r: number
    ) => {
      if (!ctx2d || !img) return;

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

      let geomDirty = false;
      for (let i = 0; i < layers; i++) {
        if (
          shift9[i] !== lastShifts[i] ||
          Math.abs(rev9[i] - lastRev[i]) > 1e-4
        ) {
          geomDirty = true;
        }
      }

      if (geomDirty) {
        for (let i = 0; i < layers; i++) {
          lastShifts[i] = shift9[i];
          lastRev[i] = rev9[i];
          const rise = (1 - rev9[i]) * rows * 0.09;
          const sh = shift9[i];
          const t = tops[i];
          const baseIdx = layerOffsets[i];
          for (let x = 0; x < cols; x++) {
            colTop[baseIdx + x] = t[x + margin + sh] + rise;
          }
        }

        for (let x = 0; x < cols; x++) {
          let yBottom = rows;
          for (let i = layers - 1; i >= 0; i--) {
            const topVal = colTop[layerOffsets[i] + x];
            let yStart = Math.ceil(topVal);
            if (yStart < 0) yStart = 0;
            if (yStart >= yBottom) continue;

            const t = tops[i];
            const last = t.length - 1;
            const at = x + margin + shift9[i];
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
            const rv = rev9[i];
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
              tone += ((h >>> 0) * RDF_INV_2_32 - 0.5) * hScale;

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

      const r2 = r * r;
      const r2x4 = r2 * 4;
      const invR2x64 = 64 / r2;
      const hasClear = clear > 0.01;
      const nTonesMinus1 = nTones - 1;
      const paperPx = pal[0];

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
      ctx2d.putImageData(img, 0, 0);
    };

    const nullFill = layerNull("footer-ridgeline");
    const draw = (now: number) => {
      const o = opts.current;
      const dt = frameDt(Math.min(64, Math.max(0, now - lastTick)));
      lastTick = now;
      const live = o.interactive && !reduced;
      // `?freeze` (P0-05): reveal age and fog drift read the frozen time.
      const tNow = frameTime(now);
      const age = revealAt.current === null ? -1 : tNow - revealAt.current;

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
        (reduced ? 0 : (tNow / 1000) * 0.045 * Math.max(0, o.drift)) + windX;
      const mistK = Math.max(0, Math.min(1, o.mist));

      for (let i = 0; i < layers; i++) {
        rev9[i] = age < 0 ? 0 : rdfEase((age - i * 95) / 850);
        shift9[i] = Math.round(pe * (0.25 + k[i]) * 0.75 * (margin - 3));
      }

      const lift = age < 0 ? 1 : 1 - rdfEase((age - 260) / 1100);
      const liftMist = lift * 0.55;
      const mistGlow = 0.09 * (1 - lift);
      const r = Math.max(1, o.radius / p);

      if (nullFill) {
        // `?only=footer-ridgeline&null=1`: flat fill at the same cadence.
        if (glState && !contextLost) nullDraw(glState.gl);
        else if (ctx2d) nullDraw(ctx2d);
      } else if (glState && !contextLost) {
        // 100% GPU WebGL2 fragment pass: 1 fullscreen triangle draw call (<0.15ms CPU).
        const { gl, program, vao, ridgeTex, loc } = glState;
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, ridgeTex);
        gl.uniform1f(loc.fogT, fogT);
        gl.uniform1f(loc.mistK, mistK);
        gl.uniform1f(loc.liftMist, liftMist);
        gl.uniform1f(loc.mistGlow, mistGlow);
        gl.uniform2f(loc.pointer, ex, ey);
        gl.uniform1f(loc.clear, clear);
        gl.uniform1f(loc.invR2, 1 / (r * r));
        gl.uniform1fv(loc.rev, rev9);
        gl.uniform1iv(loc.shift, shift9);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        draw2DFallback(fogT, mistK, liftMist, mistGlow, r);
      }

      updateAltimeter(age);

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
        revealAt.current === null ? -1 : clockNow() - revealAt.current;
      return (
        (age >= 0 && age < 1900) ||
        inside ||
        Math.abs(windV) > 0.002 ||
        Math.abs(pt - pe) > 0.001
      );
    };

    const loop = (now: number) => {
      const t0 = drawProbe.begin();
      raf = 0;
      if (!canRun()) {
        drawProbe.setActive(false);
        drawProbe.end(t0, false);
        return;
      }
      // Full rate while revealing or under the pointer; idle drift paces by GPU tier (30fps / 18fps software).
      const idleInterval = gpuTier === "software" ? 55 : 32;
      let drew = false;
      if (busy() || now - lastDraw > idleInterval) {
        draw(now);
        lastDraw = now;
        drew = true;
      }
      if (awake && canRun()) {
        raf = requestAnimationFrame(loop);
      } else {
        drawProbe.setActive(false);
      }
      drawProbe.end(t0, drew);
    };

    const wake = () => {
      awake = true;
      if (!raf && canRun()) {
        lastTick = performance.now();
        raf = requestAnimationFrame(loop);
        drawProbe.setActive(true);
      }
    };

    wakeRef.current = wake;
    stopRef.current = stop;
    refreshRectsRef.current = updateCachedRects;

    const applyPointerCoords = (clientX: number, clientY: number) => {
      pt =
        rootRect.width > 0
          ? ((clientX - rootRect.left) / rootRect.width) * 2 - 1
          : 0;
      const lx = (clientX - sceneRect.left) / p;
      const ly = (clientY - sceneRect.top) / p;
      const was = inside;
      inside = lx >= 0 && ly >= 0 && lx < cols && ly < rows;
      tx = lx;
      ty = ly;
      if (inside && !was) {
        ex = tx;
        ey = ty;
      }
      const age =
        revealAt.current === null ? -1 : clockNow() - revealAt.current;
      updateAltimeter(age);
      wake();
    };

    const onEnter = () => {
      updateCachedRects();
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (revealActiveRef.current === false) return;
      const o = opts.current;
      if (!o.interactive && !o.altimeter) return;
      applyPointerCoords(e.clientX, e.clientY);
    };

    const onLeave = () => {
      pt = 0;
      inside = false;
      hideAltimeter();
      wake();
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (revealActiveRef.current === false) return;
      if (!opts.current.interactive || reduced || !inside) return;
      if ((e.target as HTMLElement).closest("a,button")) return;
      // A gust blows the mist away from whichever side was clicked.
      windV += tx < cols / 2 ? 1.4 : -1.4;
      wake();
    };

    let touchActive = false;
    let touchId = -1;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchIntent: "none" | "interact" | "scroll" = "none";
    let touchDragged = false;
    let touchDownInScene = false;
    let touchHoldTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTouchHoldTimer = () => {
      if (touchHoldTimer !== null) {
        clearTimeout(touchHoldTimer);
        touchHoldTimer = null;
      }
    };

    const findTrackedTouch = (touches: TouchList): Touch | null => {
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].identifier === touchId) return touches[i];
      }
      return null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (revealActiveRef.current === false || e.touches.length !== 1) return;
      const o = opts.current;
      if (!o.interactive && !o.altimeter) return;
      if ((e.target as HTMLElement | null)?.closest("a, button")) return;

      updateCachedRects();
      clearTouchHoldTimer();

      const t = e.touches[0];
      touchActive = true;
      touchId = t.identifier;
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchIntent = "none";
      touchDragged = false;

      applyPointerCoords(t.clientX, t.clientY);
      touchDownInScene = inside;

      if (inside) {
        touchHoldTimer = setTimeout(() => {
          touchHoldTimer = null;
          if (touchActive && touchIntent === "none") {
            touchIntent = "interact";
          }
        }, 140);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchActive || touchIntent === "scroll") return;
      const t = findTrackedTouch(e.touches);
      if (!t) return;

      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;

      if (touchIntent === "none" && Math.hypot(dx, dy) >= 7) {
        clearTouchHoldTimer();
        if (Math.abs(dy) > Math.abs(dx) * 1.15) {
          touchIntent = "scroll";
          pt = 0;
          inside = false;
          hideAltimeter();
          wake();
          return;
        }
        touchIntent = "interact";
        touchDragged = true;
        if (e.cancelable) e.preventDefault();
      }

      if (touchIntent === "interact") {
        if (e.cancelable) e.preventDefault();
        touchDragged = true;
        applyPointerCoords(t.clientX, t.clientY);
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (!touchActive) return;
      const t = findTrackedTouch(e.changedTouches);
      if (!t) return;

      clearTouchHoldTimer();
      touchActive = false;
      touchId = -1;

      if (
        e.type === "touchend" &&
        !touchDragged &&
        touchIntent !== "scroll" &&
        touchDownInScene &&
        opts.current.interactive &&
        !reduced
      ) {
        windV += tx < cols / 2 ? 1.4 : -1.4;
      }

      touchIntent = "none";
      pt = 0;
      inside = false;
      hideAltimeter();
      wake();
    };

    const onResize = () => {
      updateCachedRects();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else if (canRun()) {
        wake();
      }
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      stop();
    };

    const onContextRestored = () => {
      contextLost = false;
      if (!replacedCanvas && nTones <= RDF_MAX_TONES) {
        glState = initRidgelineWebGL2(canvas, palRGB, nTones, layers);
      }
      if (!glState) {
        acquire2DFallback();
      }
      layout();
      if (canRun()) {
        draw(performance.now());
        wake();
      } else {
        clearToPaper();
      }
    };

    layout();
    if (canRun()) {
      draw(performance.now());
      wake();
    } else {
      clearToPaper();
    }

    root.addEventListener("pointerenter", onEnter);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    root.addEventListener("pointerdown", onDown);
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("touchend", onTouchEndOrCancel, { passive: true });
    root.addEventListener("touchcancel", onTouchEndOrCancel, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    const ro = new ResizeObserver(() => {
      layout();
      if (canRun()) {
        draw(performance.now());
        wake();
      } else {
        clearToPaper();
      }
    });
    ro.observe(scene);
    ro.observe(root);

    const io = new IntersectionObserver((entries) => {
      visible = entries[0] ? entries[0].isIntersecting : true;
      if (visible) {
        updateCachedRects();
        if (canRun()) {
          wake();
        }
      } else {
        stop();
      }
    });
    io.observe(root);

    return () => {
      clearTouchHoldTimer();
      stop();
      wakeRef.current = null;
      stopRef.current = null;
      refreshRectsRef.current = null;
      ro.disconnect();
      io.disconnect();
      root.removeEventListener("pointerenter", onEnter);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      root.removeEventListener("pointerdown", onDown);
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEndOrCancel);
      root.removeEventListener("touchcancel", onTouchEndOrCancel);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      disposeRidgelineWebGL2(glState);
      glState = null;
      if (replacedCanvas) {
        replacedCanvas.remove();
        canvas.style.display = "";
      }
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
      revealAt.current = reduced
        ? -Infinity
        : frozenOrigin(performance.now(), RDF_REVEAL_SETTLE_MS);
    }
    refreshRectsRef.current?.();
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
          revealAt.current = reduced
            ? -Infinity
            : frozenOrigin(performance.now(), RDF_REVEAL_SETTLE_MS);
        }
        refreshRectsRef.current?.();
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
              {links.map((link, idx) => {
                const iconUrl =
                  LINK_ICON_PATHS[link.label.trim().toLowerCase()];
                return (
                  <a
                    key={link.label}
                    className="rdf-link rdf-r"
                    style={{ "--d": 240 + idx * 55 } as React.CSSProperties}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {iconUrl ? (
                      <span
                        aria-hidden="true"
                        style={{
                          width: 14,
                          height: 14,
                          display: "inline-block",
                          flexShrink: 0,
                          backgroundColor: "currentColor",
                          maskImage: `url("${iconUrl}")`,
                          WebkitMaskImage: `url("${iconUrl}")`,
                          maskSize: "contain",
                          WebkitMaskSize: "contain",
                          maskRepeat: "no-repeat",
                          WebkitMaskRepeat: "no-repeat",
                          maskPosition: "center",
                          WebkitMaskPosition: "center",
                        }}
                      />
                    ) : null}
                    {link.label}
                  </a>
                );
              })}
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
