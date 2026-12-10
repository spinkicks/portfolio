"use client";

import React, { useEffect, useRef } from "react";
import {
  featuredWorks,
  protoAwards,
  protoExperiences,
  type ProtoExperience,
} from "../../studio/studioData";

/* ============================================================================
   TYPOGRAPHY TOKENS (Matching Studio Editorial Hierarchy)
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

/* ============================================================================
   PAPER TOOTH & RAW LINEN SURFACE DATA URI
   Fine organic mineral grain (feTurbulence) tiled invisibly over warm plaster
   ============================================================================ */

const PAPER_TOOTH_BG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='260' height='260'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E")`;

/* ============================================================================
   DETERMINISTIC SEEDED PRNG & MATH HELPERS
   ============================================================================ */

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/* ============================================================================
   BOTANICAL WATERCOLOR MODEL — WEEPING WILLOW & SILVER-DOLLAR EUCALYPTUS
   ============================================================================ */

type BotanicalLayer = "far" | "hero";
type BotanicalSpecies = "willow" | "eucalyptus";

interface LeafTone {
  base: string;
  tip: string;
  edge: string;
  vein: string;
  sunRim: string;
}

const WILLOW_TONES_HERO: readonly LeafTone[] = [
  {
    base: "#9EAD8A",
    tip: "#76896A",
    edge: "rgba(92, 108, 82, 0.22)",
    vein: "rgba(246, 244, 232, 0.38)",
    sunRim: "rgba(241, 244, 220, 0.34)",
  },
  {
    base: "#AEB995",
    tip: "#869874",
    edge: "rgba(104, 118, 89, 0.20)",
    vein: "rgba(248, 246, 235, 0.40)",
    sunRim: "rgba(246, 247, 224, 0.38)",
  },
  {
    base: "#889A78",
    tip: "#677A5C",
    edge: "rgba(80, 96, 72, 0.23)",
    vein: "rgba(240, 239, 227, 0.32)",
    sunRim: "rgba(232, 238, 214, 0.26)",
  },
  {
    base: "#BAC39D",
    tip: "#92A27E",
    edge: "rgba(112, 124, 94, 0.18)",
    vein: "rgba(249, 247, 236, 0.42)",
    sunRim: "rgba(249, 248, 228, 0.40)",
  },
];

const WILLOW_TONES_FAR: readonly LeafTone[] = [
  {
    base: "#C5CEB8",
    tip: "#B0BCA2",
    edge: "rgba(148, 160, 136, 0.12)",
    vein: "rgba(246, 245, 238, 0.18)",
    sunRim: "rgba(246, 246, 236, 0.14)",
  },
  {
    base: "#BDC8B7",
    tip: "#A6B5A2",
    edge: "rgba(140, 154, 138, 0.12)",
    vein: "rgba(246, 245, 238, 0.16)",
    sunRim: "rgba(246, 246, 236, 0.12)",
  },
];

const EUCALYPTUS_TONES_HERO: readonly LeafTone[] = [
  {
    base: "#95ABA2",
    tip: "#6E8A81",
    edge: "rgba(78, 102, 95, 0.26)",
    vein: "rgba(242, 245, 240, 0.36)",
    sunRim: "rgba(230, 241, 236, 0.38)",
  },
  {
    base: "#A5B9B1",
    tip: "#7E9890",
    edge: "rgba(90, 113, 106, 0.23)",
    vein: "rgba(244, 247, 242, 0.38)",
    sunRim: "rgba(236, 245, 241, 0.40)",
  },
  {
    base: "#819991",
    tip: "#617B73",
    edge: "rgba(70, 92, 86, 0.26)",
    vein: "rgba(235, 240, 235, 0.32)",
    sunRim: "rgba(222, 235, 230, 0.30)",
  },
];

const EUCALYPTUS_TONES_FAR: readonly LeafTone[] = [
  {
    base: "#C1CCC4",
    tip: "#ACB9B1",
    edge: "rgba(142, 158, 149, 0.12)",
    vein: "rgba(245, 245, 239, 0.16)",
    sunRim: "rgba(245, 246, 240, 0.12)",
  },
];

interface BotanicalLeaf {
  u: number;
  side: -1 | 1;
  angleOffset: number;
  length: number;
  width: number;
  curve: number;
  petiole: number;
  foreshorten: number;
  asymmetry: number;
  flutterPhase: number;
  flutterAmp: number;
  tone: LeafTone;
  alpha: number;
}

interface BudSpec {
  angle: number;
  stalkLen: number;
  size: number;
}

interface BudCluster {
  u: number;
  side: -1 | 1;
  baseAngle: number;
  stemLen: number;
  buds: BudSpec[];
}

interface SpinePoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
}

interface FrondConfig {
  id: string;
  species: BotanicalSpecies;
  layer: BotanicalLayer;
  seed: number;
  anchorX: number;
  anchorY: number;
  cp1X: number;
  cp1Y: number;
  cp2X: number;
  cp2Y: number;
  endX: number;
  endY: number;
  baseWidth: number;
  tipWidth: number;
  swayAmp: number;
  phase: number;
  opacity: number;
  parallax: number;
  leafDensity: number;
  leafScale: number;
  hasBuds?: boolean;
  /** Optional parent frond attachment for natural eucalyptus branching forks */
  parentId?: string;
  parentAttachU?: number;
}

interface BuiltFrond {
  config: FrondConfig;
  approxLength: number;
  restPoints: Array<{ x: number; y: number }>;
  livePoints: SpinePoint[];
  leaves: BotanicalLeaf[];
  budClusters: BudCluster[];
  stemColorBase: string;
  stemColorTip: string;
  parentIndex: number;
}

interface SunMote {
  xFrac: number;
  worldY: number;
  radius: number;
  alpha: number;
  driftX: number;
  driftY: number;
  speed: number;
  phase: number;
}

const SPINE_SEGMENTS = 18;

function evalCubic(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  u: number,
): number {
  const m = 1 - u;
  return (
    m * m * m * p0 +
    3 * m * m * u * p1 +
    3 * m * u * u * p2 +
    u * u * u * p3
  );
}

function buildFrondGeometry(
  configs: FrondConfig[],
  marginScale: number,
): BuiltFrond[] {
  const indexById = new Map<string, number>();
  configs.forEach((c, idx) => indexById.set(c.id, idx));

  const built: BuiltFrond[] = [];

  for (let idx = 0; idx < configs.length; idx++) {
    const cfg = configs[idx];
    const rand = mulberry32(cfg.seed);

    const restPoints: Array<{ x: number; y: number }> = [];
    const livePoints: SpinePoint[] = [];

    const microPhase = rand() * Math.PI * 2;
    const microAmp = (cfg.species === "willow" ? 5.5 : 3.2) * marginScale;

    let approxLength = 0;
    for (let i = 0; i <= SPINE_SEGMENTS; i++) {
      const u = i / SPINE_SEGMENTS;
      const bx = evalCubic(cfg.anchorX, cfg.cp1X, cfg.cp2X, cfg.endX, u);
      const by = evalCubic(cfg.anchorY, cfg.cp1Y, cfg.cp2Y, cfg.endY, u);
      const wave =
        Math.sin(u * Math.PI * 2.2 + microPhase) * microAmp * Math.sin(u * Math.PI);
      const px = bx + wave;
      const py = by;
      restPoints.push({ x: px, y: py });
      livePoints.push({ x: px, y: py, tx: 0, ty: 1 });
      if (i > 0) {
        const prev = restPoints[i - 1];
        approxLength += Math.hypot(px - prev.x, py - prev.y);
      }
    }

    const leaves: BotanicalLeaf[] = [];
    const budClusters: BudCluster[] = [];

    if (cfg.species === "willow") {
      const tones = cfg.layer === "far" ? WILLOW_TONES_FAR : WILLOW_TONES_HERO;
      // Number of lanceolate blades scales naturally with tendril length
      const count = Math.max(
        6,
        Math.round((approxLength / 26) * cfg.leafDensity),
      );
      let side: -1 | 1 = rand() > 0.5 ? 1 : -1;

      for (let i = 0; i < count; i++) {
        const baseU = lerp(0.055, 0.965, i / Math.max(1, count - 1));
        const u = clamp(baseU + (rand() - 0.5) * 0.022, 0.04, 0.98);

        // Occasional subtle breathing gap for authentic non-mechanical botanical rhythm
        if (i > 2 && i < count - 2 && rand() < 0.11) {
          continue;
        }

        // Gentle taper envelope: fullest around upper-mid, tiny whisper blades at growing tip
        const envelope =
          0.52 + 0.58 * Math.sin(Math.pow(u, 0.72) * Math.PI * 0.92);
        const len =
          lerp(24, 43, rand()) * envelope * cfg.leafScale * lerp(0.84, 1.0, marginScale);
        const foreshorten = lerp(0.52, 1.0, rand());
        const width = len * lerp(0.135, 0.19, rand()) * foreshorten;
        const curve = len * lerp(0.12, 0.28, rand()) * (rand() > 0.2 ? 1 : -0.65);

        const tone = tones[Math.floor(rand() * tones.length)];
        leaves.push({
          u,
          side,
          angleOffset: lerp(0.24, 0.56, rand()),
          length: len,
          width,
          curve,
          petiole: lerp(2.2, 4.4, rand()),
          foreshorten,
          asymmetry: lerp(-0.14, 0.14, rand()),
          flutterPhase: rand() * Math.PI * 2,
          flutterAmp: lerp(0.024, 0.056, rand()),
          tone,
          alpha: lerp(0.76, 1.0, rand()),
        });

        // Subtle occasional willow twin-blade near nodes
        if (rand() < 0.18 && u > 0.15 && u < 0.85) {
          const twinLen = len * lerp(0.58, 0.76, rand());
          leaves.push({
            u: clamp(u + 0.008, 0.05, 0.97),
            side: (side * -1) as -1 | 1,
            angleOffset: lerp(0.32, 0.62, rand()),
            length: twinLen,
            width: twinLen * lerp(0.14, 0.185, rand()),
            curve: twinLen * lerp(0.14, 0.26, rand()),
            petiole: lerp(1.8, 3.2, rand()),
            foreshorten: lerp(0.55, 0.95, rand()),
            asymmetry: lerp(-0.12, 0.12, rand()),
            flutterPhase: rand() * Math.PI * 2,
            flutterAmp: lerp(0.03, 0.06, rand()),
            tone: tones[Math.floor(rand() * tones.length)],
            alpha: lerp(0.68, 0.92, rand()),
          });
        }

        side = rand() < 0.86 ? ((side * -1) as -1 | 1) : side;
      }
    } else {
      // Silver-dollar / seeded eucalyptus: staggered sub-opposite rounded-ovate leaves
      const tones =
        cfg.layer === "far" ? EUCALYPTUS_TONES_FAR : EUCALYPTUS_TONES_HERO;
      const pairs = Math.max(
        4,
        Math.round((approxLength / 44) * cfg.leafDensity),
      );

      for (let i = 0; i < pairs; i++) {
        const pairU = lerp(0.12, 0.94, i / Math.max(1, pairs - 1));
        const sizeEnvelope = lerp(1.06, 0.46, Math.pow(pairU, 1.05));

        for (const side of [-1, 1] as const) {
          if (i === pairs - 1 && side === 1 && rand() < 0.45) continue;
          const u = clamp(pairU + (side === 1 ? 0.022 : 0) + (rand() - 0.5) * 0.015, 0.08, 0.97);
          const len =
            lerp(18, 28, rand()) *
            sizeEnvelope *
            cfg.leafScale *
            lerp(0.84, 1.0, marginScale);
          const foreshorten = lerp(0.62, 1.0, rand());
          const width = len * lerp(0.76, 0.96, rand()) * foreshorten;
          const tone = tones[Math.floor(rand() * tones.length)];

          leaves.push({
            u,
            side,
            angleOffset: lerp(0.52, 0.94, rand()),
            length: len,
            width,
            curve: len * lerp(-0.08, 0.08, rand()),
            petiole: lerp(3.4, 6.2, rand()) * sizeEnvelope,
            foreshorten,
            asymmetry: lerp(-0.16, 0.16, rand()),
            flutterPhase: rand() * Math.PI * 2,
            flutterAmp: lerp(0.018, 0.04, rand()),
            tone,
            alpha: lerp(0.8, 1.0, rand()),
          });
        }
      }

      // Delicate seeded eucalyptus goblet-bud clusters (fine botanical signature)
      if (cfg.hasBuds && cfg.layer === "hero") {
        const clusterUs = [0.34 + rand() * 0.08, 0.64 + rand() * 0.08];
        clusterUs.forEach((cu, cIdx) => {
          const side: -1 | 1 = cIdx % 2 === 0 ? 1 : -1;
          const budCount = 3 + (rand() > 0.55 ? 1 : 0);
          const buds: BudSpec[] = [];
          for (let b = 0; b < budCount; b++) {
            const spread = lerp(-0.55, 0.55, b / Math.max(1, budCount - 1));
            buds.push({
              angle: spread + (rand() - 0.5) * 0.16,
              stalkLen: lerp(7, 13, rand()) * cfg.leafScale,
              size: lerp(3.6, 5.2, rand()) * cfg.leafScale,
            });
          }
          budClusters.push({
            u: cu,
            side,
            baseAngle: lerp(0.45, 0.78, rand()),
            stemLen: lerp(10, 16, rand()) * cfg.leafScale,
            buds,
          });
        });
      }
    }

    const parentIndex =
      cfg.parentId !== undefined ? (indexById.get(cfg.parentId) ?? -1) : -1;

    built.push({
      config: cfg,
      approxLength,
      restPoints,
      livePoints,
      leaves,
      budClusters,
      stemColorBase:
        cfg.layer === "far"
          ? "rgba(164, 174, 158, 0.48)"
          : cfg.species === "eucalyptus"
            ? "rgba(136, 129, 118, 0.78)"
            : "rgba(128, 135, 115, 0.76)",
      stemColorTip:
        cfg.layer === "far"
          ? "rgba(182, 192, 176, 0.34)"
          : cfg.species === "eucalyptus"
            ? "rgba(138, 154, 143, 0.62)"
            : "rgba(154, 168, 138, 0.62)",
      parentIndex,
    });
  }

  return built;
}

/**
 * Composes an asymmetrical, museum-gallery hanging canopy of weeping willow
 * tendrils and silver-dollar eucalyptus branches strictly framing the top seam
 * and outer left/right margins (never colliding with centered content copy).
 */
function createBotanicalComposition(vw: number): BuiltFrond[] {
  // Content column is max-w-[980px] centered; marginW is clean outer breathing space per side
  const contentW = Math.min(vw - 48, 980);
  const sideMargin = Math.max(0, (vw - contentW) * 0.5);
  // Keep side tendrils strictly inside outer margins on desktop, softly tucked on tablet/mobile
  const reach = clamp(sideMargin * 0.86, 46, 188);
  const marginScale = clamp(reach / 165, 0.52, 1.0);
  const isCompact = vw < 960;

  const configs: FrondConfig[] = [
    /* ================= FAR ATMOSPHERIC WATERCOLOR LAYER ================= */
    {
      id: "far-left-1",
      species: "willow",
      layer: "far",
      seed: 1011,
      anchorX: reach * 0.72,
      anchorY: -12,
      cp1X: reach * 0.82,
      cp1Y: 95,
      cp2X: reach * 0.64,
      cp2Y: 220,
      endX: reach * 0.56,
      endY: 345,
      baseWidth: 1.15,
      tipWidth: 0.32,
      swayAmp: 12,
      phase: 0.3,
      opacity: isCompact ? 0.2 : 0.34,
      parallax: 0.8,
      leafDensity: 0.85,
      leafScale: 0.92,
    },
    {
      id: "far-left-2",
      species: "eucalyptus",
      layer: "far",
      seed: 1029,
      anchorX: -14,
      anchorY: 125,
      cp1X: reach * 0.38,
      cp1Y: 180,
      cp2X: reach * 0.62,
      cp2Y: 270,
      endX: reach * 0.52,
      endY: 380,
      baseWidth: 1.35,
      tipWidth: 0.45,
      swayAmp: 8,
      phase: 0.9,
      opacity: isCompact ? 0.16 : 0.3,
      parallax: 0.82,
      leafDensity: 0.82,
      leafScale: 0.92,
    },
    {
      id: "far-top-left",
      species: "willow",
      layer: "far",
      seed: 1047,
      anchorX: vw * 0.255,
      anchorY: -10,
      cp1X: vw * 0.258,
      cp1Y: 32,
      cp2X: vw * 0.248,
      cp2Y: 72,
      endX: vw * 0.242,
      endY: 104,
      baseWidth: 0.95,
      tipWidth: 0.28,
      swayAmp: 6.5,
      phase: 1.4,
      opacity: 0.26,
      parallax: 0.84,
      leafDensity: 0.78,
      leafScale: 0.74,
    },
    {
      id: "far-top-right",
      species: "willow",
      layer: "far",
      seed: 1063,
      anchorX: vw * 0.715,
      anchorY: -10,
      cp1X: vw * 0.712,
      cp1Y: 36,
      cp2X: vw * 0.722,
      cp2Y: 74,
      endX: vw * 0.728,
      endY: 108,
      baseWidth: 0.95,
      tipWidth: 0.28,
      swayAmp: 6.5,
      phase: 2.3,
      opacity: 0.25,
      parallax: 0.84,
      leafDensity: 0.78,
      leafScale: 0.74,
    },
    {
      id: "far-right-1",
      species: "willow",
      layer: "far",
      seed: 1087,
      anchorX: vw - reach * 0.78,
      anchorY: -12,
      cp1X: vw - reach * 0.86,
      cp1Y: 115,
      cp2X: vw - reach * 0.68,
      cp2Y: 255,
      endX: vw - reach * 0.62,
      endY: 385,
      baseWidth: 1.15,
      tipWidth: 0.32,
      swayAmp: 12.5,
      phase: 2.8,
      opacity: isCompact ? 0.2 : 0.34,
      parallax: 0.8,
      leafDensity: 0.85,
      leafScale: 0.92,
    },
    {
      id: "far-right-2",
      species: "eucalyptus",
      layer: "far",
      seed: 1109,
      anchorX: vw + 14,
      anchorY: 165,
      cp1X: vw - reach * 0.42,
      cp1Y: 225,
      cp2X: vw - reach * 0.66,
      cp2Y: 320,
      endX: vw - reach * 0.56,
      endY: 430,
      baseWidth: 1.35,
      tipWidth: 0.45,
      swayAmp: 8.5,
      phase: 3.4,
      opacity: isCompact ? 0.16 : 0.3,
      parallax: 0.82,
      leafDensity: 0.82,
      leafScale: 0.92,
    },

    /* ================= HERO LEFT OUTER MARGIN CASCADE ================= */
    {
      id: "left-euc-main",
      species: "eucalyptus",
      layer: "hero",
      seed: 2017,
      anchorX: -12,
      anchorY: 26,
      cp1X: reach * 0.46,
      cp1Y: 64,
      cp2X: reach * 0.84,
      cp2Y: 158,
      endX: reach * 0.74,
      endY: 278,
      baseWidth: 1.9,
      tipWidth: 0.58,
      swayAmp: 8.5,
      phase: 0.15,
      opacity: isCompact ? 0.46 : 0.82,
      parallax: 1.0,
      leafDensity: 1.05,
      leafScale: 1.02,
      hasBuds: true,
    },
    {
      id: "left-euc-fork",
      species: "eucalyptus",
      layer: "hero",
      seed: 2039,
      parentId: "left-euc-main",
      parentAttachU: 0.44,
      anchorX: reach * 0.46,
      anchorY: 106,
      cp1X: reach * 0.36,
      cp1Y: 192,
      cp2X: reach * 0.48,
      cp2Y: 295,
      endX: reach * 0.34,
      endY: 396,
      baseWidth: 1.25,
      tipWidth: 0.48,
      swayAmp: 10.5,
      phase: 0.45,
      opacity: isCompact ? 0.42 : 0.74,
      parallax: 1.0,
      leafDensity: 0.96,
      leafScale: 0.86,
      hasBuds: false,
    },
    {
      id: "left-willow-primary",
      species: "willow",
      layer: "hero",
      seed: 2063,
      anchorX: reach * 0.24,
      anchorY: -16,
      cp1X: reach * 0.38,
      cp1Y: 210,
      cp2X: reach * 0.16,
      cp2Y: 490,
      endX: reach * 0.34,
      endY: 790,
      baseWidth: 1.65,
      tipWidth: 0.36,
      swayAmp: 16.5,
      phase: 0.55,
      opacity: isCompact ? 0.44 : 0.8,
      parallax: 1.0,
      leafDensity: 1.05,
      leafScale: 1.0,
    },
    {
      id: "left-willow-inner",
      species: "willow",
      layer: "hero",
      seed: 2089,
      anchorX: reach * 0.58,
      anchorY: -14,
      cp1X: reach * 0.68,
      cp1Y: 145,
      cp2X: reach * 0.54,
      cp2Y: 325,
      endX: reach * 0.62,
      endY: 510,
      baseWidth: 1.32,
      tipWidth: 0.34,
      swayAmp: 14.5,
      phase: 0.92,
      opacity: isCompact ? 0.34 : 0.68,
      parallax: 1.0,
      leafDensity: 0.96,
      leafScale: 0.9,
    },
    {
      id: "left-willow-gossamer",
      species: "willow",
      layer: "hero",
      seed: 2113,
      anchorX: reach * 0.42,
      anchorY: -18,
      cp1X: reach * 0.28,
      cp1Y: 360,
      cp2X: reach * 0.48,
      cp2Y: 840,
      endX: reach * 0.24,
      endY: 1360,
      baseWidth: 1.25,
      tipWidth: 0.28,
      swayAmp: 19,
      phase: 1.25,
      opacity: isCompact ? 0.3 : 0.66,
      parallax: 1.02,
      leafDensity: 0.9,
      leafScale: 0.86,
    },
    {
      id: "left-mid-euc-whisper",
      species: "eucalyptus",
      layer: "hero",
      seed: 2141,
      anchorX: -14,
      anchorY: 965,
      cp1X: reach * 0.36,
      cp1Y: 1020,
      cp2X: reach * 0.58,
      cp2Y: 1110,
      endX: reach * 0.46,
      endY: 1225,
      baseWidth: 1.35,
      tipWidth: 0.45,
      swayAmp: 8,
      phase: 1.85,
      opacity: isCompact ? 0.22 : 0.56,
      parallax: 1.0,
      leafDensity: 0.92,
      leafScale: 0.84,
      hasBuds: true,
    },

    /* ================= HERO TOP SEAM SUNLIT CANOPY ARCH ================= */
    {
      id: "top-arch-1",
      species: "willow",
      layer: "hero",
      seed: 3011,
      anchorX: vw * 0.145,
      anchorY: -10,
      cp1X: vw * 0.148,
      cp1Y: 36,
      cp2X: vw * 0.136,
      cp2Y: 82,
      endX: vw * 0.14,
      endY: 122,
      baseWidth: 1.08,
      tipWidth: 0.3,
      swayAmp: 8.5,
      phase: 1.35,
      opacity: isCompact ? 0.34 : 0.58,
      parallax: 1.0,
      leafDensity: 0.92,
      leafScale: 0.76,
    },
    {
      id: "top-arch-1b",
      species: "eucalyptus",
      layer: "hero",
      seed: 3023,
      anchorX: vw * 0.22,
      anchorY: -12,
      cp1X: vw * 0.214,
      cp1Y: 22,
      cp2X: vw * 0.204,
      cp2Y: 50,
      endX: vw * 0.198,
      endY: 74,
      baseWidth: 1.12,
      tipWidth: 0.42,
      swayAmp: 5.5,
      phase: 1.55,
      opacity: 0.48,
      parallax: 1.0,
      leafDensity: 0.9,
      leafScale: 0.68,
    },
    {
      id: "top-arch-2",
      species: "willow",
      layer: "hero",
      seed: 3037,
      anchorX: vw * 0.335,
      anchorY: -10,
      cp1X: vw * 0.342,
      cp1Y: 30,
      cp2X: vw * 0.33,
      cp2Y: 62,
      endX: vw * 0.336,
      endY: 90,
      baseWidth: 0.96,
      tipWidth: 0.28,
      swayAmp: 6.5,
      phase: 1.75,
      opacity: 0.48,
      parallax: 1.0,
      leafDensity: 0.85,
      leafScale: 0.68,
    },
    {
      id: "top-arch-3",
      species: "eucalyptus",
      layer: "hero",
      seed: 3061,
      anchorX: vw * 0.485,
      anchorY: -12,
      cp1X: vw * 0.502,
      cp1Y: 22,
      cp2X: vw * 0.522,
      cp2Y: 50,
      endX: vw * 0.538,
      endY: 74,
      baseWidth: 1.15,
      tipWidth: 0.42,
      swayAmp: 5.5,
      phase: 2.15,
      opacity: 0.46,
      parallax: 1.0,
      leafDensity: 0.9,
      leafScale: 0.68,
    },
    {
      id: "top-arch-4",
      species: "willow",
      layer: "hero",
      seed: 3089,
      anchorX: vw * 0.655,
      anchorY: -10,
      cp1X: vw * 0.65,
      cp1Y: 28,
      cp2X: vw * 0.662,
      cp2Y: 60,
      endX: vw * 0.654,
      endY: 86,
      baseWidth: 0.94,
      tipWidth: 0.28,
      swayAmp: 6.5,
      phase: 2.55,
      opacity: 0.46,
      parallax: 1.0,
      leafDensity: 0.85,
      leafScale: 0.68,
    },
    {
      id: "top-arch-5",
      species: "willow",
      layer: "hero",
      seed: 3119,
      anchorX: vw * 0.845,
      anchorY: -10,
      cp1X: vw * 0.84,
      cp1Y: 42,
      cp2X: vw * 0.852,
      cp2Y: 94,
      endX: vw * 0.846,
      endY: 136,
      baseWidth: 1.1,
      tipWidth: 0.3,
      swayAmp: 8.8,
      phase: 2.95,
      opacity: isCompact ? 0.34 : 0.58,
      parallax: 1.0,
      leafDensity: 0.92,
      leafScale: 0.76,
    },

    /* ================= HERO RIGHT OUTER MARGIN CASCADE ================= */
    {
      id: "right-euc-main",
      species: "eucalyptus",
      layer: "hero",
      seed: 4019,
      anchorX: vw + 12,
      anchorY: 14,
      cp1X: vw - reach * 0.48,
      cp1Y: 68,
      cp2X: vw - reach * 0.86,
      cp2Y: 184,
      endX: vw - reach * 0.72,
      endY: 318,
      baseWidth: 1.9,
      tipWidth: 0.58,
      swayAmp: 9,
      phase: 3.1,
      opacity: isCompact ? 0.46 : 0.82,
      parallax: 1.0,
      leafDensity: 1.06,
      leafScale: 1.04,
      hasBuds: true,
    },
    {
      id: "right-euc-fork",
      species: "eucalyptus",
      layer: "hero",
      seed: 4049,
      parentId: "right-euc-main",
      parentAttachU: 0.48,
      anchorX: vw - reach * 0.48,
      anchorY: 124,
      cp1X: vw - reach * 0.32,
      cp1Y: 224,
      cp2X: vw - reach * 0.48,
      cp2Y: 342,
      endX: vw - reach * 0.36,
      endY: 458,
      baseWidth: 1.25,
      tipWidth: 0.46,
      swayAmp: 11,
      phase: 3.45,
      opacity: isCompact ? 0.42 : 0.74,
      parallax: 1.0,
      leafDensity: 0.96,
      leafScale: 0.86,
      hasBuds: true,
    },
    {
      id: "right-willow-primary",
      species: "willow",
      layer: "hero",
      seed: 4073,
      anchorX: vw - reach * 0.22,
      anchorY: -16,
      cp1X: vw - reach * 0.38,
      cp1Y: 250,
      cp2X: vw - reach * 0.16,
      cp2Y: 560,
      endX: vw - reach * 0.32,
      endY: 870,
      baseWidth: 1.65,
      tipWidth: 0.36,
      swayAmp: 17,
      phase: 3.65,
      opacity: isCompact ? 0.44 : 0.8,
      parallax: 1.0,
      leafDensity: 1.04,
      leafScale: 1.0,
    },
    {
      id: "right-willow-inner",
      species: "willow",
      layer: "hero",
      seed: 4099,
      anchorX: vw - reach * 0.62,
      anchorY: -14,
      cp1X: vw - reach * 0.72,
      cp1Y: 120,
      cp2X: vw - reach * 0.54,
      cp2Y: 245,
      endX: vw - reach * 0.64,
      endY: 375,
      baseWidth: 1.28,
      tipWidth: 0.32,
      swayAmp: 13.5,
      phase: 3.95,
      opacity: isCompact ? 0.32 : 0.66,
      parallax: 1.0,
      leafDensity: 0.94,
      leafScale: 0.88,
    },
    {
      id: "right-willow-gossamer",
      species: "willow",
      layer: "hero",
      seed: 4127,
      anchorX: vw - reach * 0.42,
      anchorY: -18,
      cp1X: vw - reach * 0.28,
      cp1Y: 400,
      cp2X: vw - reach * 0.5,
      cp2Y: 880,
      endX: vw - reach * 0.26,
      endY: 1410,
      baseWidth: 1.25,
      tipWidth: 0.28,
      swayAmp: 19.5,
      phase: 4.25,
      opacity: isCompact ? 0.3 : 0.66,
      parallax: 1.02,
      leafDensity: 0.9,
      leafScale: 0.86,
    },
    {
      id: "right-mid-euc-whisper",
      species: "eucalyptus",
      layer: "hero",
      seed: 4159,
      anchorX: vw + 12,
      anchorY: 1090,
      cp1X: vw - reach * 0.36,
      cp1Y: 1148,
      cp2X: vw - reach * 0.56,
      cp2Y: 1235,
      endX: vw - reach * 0.42,
      endY: 1345,
      baseWidth: 1.3,
      tipWidth: 0.44,
      swayAmp: 8,
      phase: 4.6,
      opacity: isCompact ? 0.2 : 0.52,
      parallax: 1.0,
      leafDensity: 0.9,
      leafScale: 0.82,
      hasBuds: false,
    },
  ];

  return buildFrondGeometry(configs, marginScale);
}

function createSunMotes(): SunMote[] {
  const rand = mulberry32(90210);
  const motes: SunMote[] = [];
  for (let i = 0; i < 16; i++) {
    motes.push({
      xFrac: lerp(0.06, 0.94, rand()),
      worldY: lerp(42, 620, rand()),
      radius: lerp(1.1, 2.3, rand()),
      alpha: lerp(0.16, 0.36, rand()),
      driftX: lerp(10, 26, rand()),
      driftY: lerp(6, 16, rand()),
      speed: lerp(0.18, 0.42, rand()),
      phase: rand() * Math.PI * 2,
    });
  }
  return motes;
}

/* ============================================================================
   SPINE KINEMATICS & PAINTERLY CANVAS BRUSHWORK
   ============================================================================ */

function sampleSpine(
  points: SpinePoint[],
  u: number,
): { x: number; y: number; tx: number; ty: number } {
  const scaled = clamp(u, 0, 1) * SPINE_SEGMENTS;
  const i0 = Math.min(SPINE_SEGMENTS - 1, Math.floor(scaled));
  const f = scaled - i0;
  const p0 = points[i0];
  const p1 = points[i0 + 1];
  return {
    x: p0.x + (p1.x - p0.x) * f,
    y: p0.y + (p1.y - p0.y) * f,
    tx: p0.tx + (p1.tx - p0.tx) * f,
    ty: p0.ty + (p1.ty - p0.ty) * f,
  };
}

function updateFrondKinematics(
  fronds: BuiltFrond[],
  t: number,
  scrollY: number,
  scrollImpulse: number,
  reducedMotion: boolean,
): void {
  for (let f = 0; f < fronds.length; f++) {
    const frond = fronds[f];
    const cfg = frond.config;
    const rest = frond.restPoints;
    const live = frond.livePoints;

    // Subtle parallax offset (locked to 1.0 under prefers-reduced-motion)
    const parallaxShift = reducedMotion ? scrollY : scrollY * cfg.parallax;

    // If forked from a parent branch, track the live parent node displacement seamlessly
    let parentDx = 0;
    let parentDy = 0;
    if (frond.parentIndex >= 0 && cfg.parentAttachU !== undefined) {
      const parent = fronds[frond.parentIndex];
      const pLive = sampleSpine(parent.livePoints, cfg.parentAttachU);
      const pRestIdx = Math.round(cfg.parentAttachU * SPINE_SEGMENTS);
      const pRest = parent.restPoints[pRestIdx];
      const parentParallax = reducedMotion
        ? scrollY
        : scrollY * parent.config.parallax;
      parentDx = pLive.x - pRest.x;
      parentDy = pLive.y - (pRest.y - parentParallax);
    }

    const breeze = reducedMotion
      ? 0
      : 0.54 * Math.sin(t * 0.42 + cfg.phase) +
        0.31 * Math.sin(t * 0.87 + cfg.phase * 1.28 + 1.1) +
        0.15 * Math.sin(t * 1.52 + cfg.phase * 0.72 + 2.4);

    for (let i = 0; i <= SPINE_SEGMENTS; i++) {
      const u = i / SPINE_SEGMENTS;
      const base = rest[i];

      let dx = parentDx;
      let dy = parentDy;

      if (!reducedMotion) {
        const bend = Math.pow(u, 1.75);
        const travel = Math.sin(t * 0.92 - u * 2.35 + cfg.phase * 1.12);
        const localDx =
          bend *
          cfg.swayAmp *
          (breeze + 0.27 * travel + scrollImpulse * 0.34);
        const arcLift =
          -(localDx * localDx) / (Math.max(120, frond.approxLength) * 2.8);
        dx += localDx;
        dy += arcLift;
      }

      live[i].x = base.x + dx;
      live[i].y = base.y - parallaxShift + dy;
    }

    // Compute normalized local tangents for leaf orientation
    for (let i = 0; i <= SPINE_SEGMENTS; i++) {
      const prev = live[Math.max(0, i - 1)];
      const next = live[Math.min(SPINE_SEGMENTS, i + 1)];
      const vx = next.x - prev.x;
      const vy = next.y - prev.y;
      const mag = Math.hypot(vx, vy) || 1;
      live[i].tx = vx / mag;
      live[i].ty = vy / mag;
    }
  }
}

/** Smoothly dissolves hanging tendrils below the Experience margin into calm plaster */
function getVerticalAtmosphereFade(worldY: number): number {
  if (worldY <= 620) return 1;
  if (worldY >= 1640) return 0;
  return 1 - smoothstep(620, 1640, worldY);
}

function drawTaperedStem(
  ctx: CanvasRenderingContext2D,
  frond: BuiltFrond,
  scrollY: number,
  reducedMotion: boolean,
  shadowMode: boolean,
  shadowExpand: number,
): void {
  const { config, livePoints } = frond;
  const parallaxShift = reducedMotion ? scrollY : scrollY * config.parallax;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (let i = 0; i < SPINE_SEGMENTS; i++) {
    const u0 = i / SPINE_SEGMENTS;
    const u1 = (i + 1) / SPINE_SEGMENTS;
    const p0 = livePoints[i];
    const p1 = livePoints[i + 1];

    const worldY = (p0.y + p1.y) * 0.5 + parallaxShift;
    const fade = getVerticalAtmosphereFade(worldY);
    if (fade <= 0.01) continue;

    const w =
      lerp(config.baseWidth, config.tipWidth, Math.pow(u0, 0.78)) *
      (shadowMode ? shadowExpand : 1);

    ctx.beginPath();
    if (shadowMode) {
      const offX = lerp(11, 25, u0);
      const offY = lerp(15, 34, u0);
      const offX1 = lerp(11, 25, u1);
      const offY1 = lerp(15, 34, u1);
      ctx.moveTo(p0.x + offX, p0.y + offY);
      ctx.lineTo(p1.x + offX1, p1.y + offY1);
      ctx.lineWidth = w;
      ctx.stroke();
    } else {
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.globalAlpha = config.opacity * fade * lerp(0.95, 0.65, u0);
      ctx.strokeStyle = u0 < 0.55 ? frond.stemColorBase : frond.stemColorTip;
      ctx.lineWidth = w;
      ctx.stroke();
    }
  }
}

function drawWillowLeaf(
  ctx: CanvasRenderingContext2D,
  leaf: BotanicalLeaf,
  x: number,
  y: number,
  angle: number,
  alpha: number,
  isHero: boolean,
  inSunbeam: boolean,
  shadowMode: boolean,
  shadowScale: number,
): void {
  const L = leaf.length * (shadowMode ? shadowScale : 1);
  const W = leaf.width * (shadowMode ? shadowScale : 1);
  const C = leaf.curve * leaf.side;
  const pet = leaf.petiole;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  if (!shadowMode && isHero) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(pet * 0.55, C * 0.06, pet, 0);
    ctx.strokeStyle = leaf.tone.edge;
    ctx.globalAlpha = alpha * 0.7;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  ctx.translate(pet, 0);

  // Asymmetric curved lanceolate willow blade
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(
    L * 0.23,
    -W * (0.98 + leaf.asymmetry) + C * 0.2,
    L * 0.66,
    -W * 0.56 + C * 0.74,
    L,
    C,
  );
  ctx.bezierCurveTo(
    L * 0.68,
    W * 0.44 + C * 0.8,
    L * 0.25,
    W * (0.86 - leaf.asymmetry) + C * 0.22,
    0,
    0,
  );
  ctx.closePath();

  if (shadowMode) {
    ctx.fill();
    ctx.restore();
    return;
  }

  if (isHero) {
    const grad = ctx.createLinearGradient(0, 0, L, C);
    grad.addColorStop(0, leaf.tone.base);
    grad.addColorStop(1, leaf.tone.tip);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = leaf.tone.base;
  }
  ctx.globalAlpha = alpha;
  ctx.fill();

  if (isHero) {
    // Delicate upper-lamina morning sunlight translucency
    if (inSunbeam) {
      ctx.beginPath();
      ctx.moveTo(L * 0.06, 0);
      ctx.bezierCurveTo(
        L * 0.26,
        -W * 0.72 + C * 0.2,
        L * 0.62,
        -W * 0.4 + C * 0.68,
        L * 0.86,
        C * 0.86,
      );
      ctx.quadraticCurveTo(L * 0.44, C * 0.42, L * 0.06, 0);
      ctx.fillStyle = leaf.tone.sunRim;
      ctx.globalAlpha = alpha * 0.75;
      ctx.fill();
    }

    // Subtle watercolor dry-edge rim
    ctx.strokeStyle = leaf.tone.edge;
    ctx.globalAlpha = alpha * 0.68;
    ctx.lineWidth = 0.48;
    ctx.stroke();

    // Hair-fine central willow midrib vein
    ctx.beginPath();
    ctx.moveTo(1.2, 0);
    ctx.quadraticCurveTo(L * 0.44, C * 0.42, L * 0.76, C * 0.76);
    ctx.strokeStyle = leaf.tone.vein;
    ctx.globalAlpha = alpha * 0.75;
    ctx.lineWidth = 0.42;
    ctx.stroke();
  }

  ctx.restore();
}

function drawEucalyptusLeaf(
  ctx: CanvasRenderingContext2D,
  leaf: BotanicalLeaf,
  x: number,
  y: number,
  angle: number,
  alpha: number,
  isHero: boolean,
  inSunbeam: boolean,
  shadowMode: boolean,
  shadowScale: number,
): void {
  const L = leaf.length * (shadowMode ? shadowScale : 1);
  const W = leaf.width * 0.52 * (shadowMode ? shadowScale : 1);
  const asym = leaf.asymmetry * W * 0.65;
  const pet = leaf.petiole;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  if (!shadowMode && isHero) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(pet * 0.5, asym * 0.2, pet, 0);
    ctx.strokeStyle = "rgba(130, 128, 118, 0.58)";
    ctx.globalAlpha = alpha * 0.82;
    ctx.lineWidth = 0.72;
    ctx.stroke();
  }

  ctx.translate(pet, 0);

  // Broad organic ovate / softly cordate silver-dollar eucalyptus leaf
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(
    L * 0.06,
    -W * 1.12 + asym,
    L * 0.58,
    -W * 1.24 - asym * 0.4,
    L,
    leaf.curve * 0.35,
  );
  ctx.bezierCurveTo(
    L * 0.56,
    W * 1.18 + asym * 0.4,
    L * 0.08,
    W * 1.06 - asym,
    0,
    0,
  );
  ctx.closePath();

  if (shadowMode) {
    ctx.fill();
    ctx.restore();
    return;
  }

  if (isHero) {
    const grad = ctx.createRadialGradient(
      L * 0.38,
      -W * 0.22,
      L * 0.08,
      L * 0.5,
      0,
      L * 0.72,
    );
    grad.addColorStop(0, inSunbeam ? "#BDD0C3" : leaf.tone.base);
    grad.addColorStop(0.58, leaf.tone.base);
    grad.addColorStop(1, leaf.tone.tip);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = leaf.tone.base;
  }
  ctx.globalAlpha = alpha;
  ctx.fill();

  if (isHero) {
    // Glaucous powdery watercolor bloom wash
    ctx.strokeStyle = leaf.tone.edge;
    ctx.globalAlpha = alpha * 0.72;
    ctx.lineWidth = 0.58;
    ctx.stroke();

    // Fine central vein + delicate pinnate lateral veins
    ctx.beginPath();
    ctx.moveTo(1.2, 0);
    ctx.quadraticCurveTo(L * 0.45, asym * 0.14, L * 0.84, leaf.curve * 0.28);
    if (L > 15) {
      ctx.moveTo(L * 0.28, asym * 0.08);
      ctx.quadraticCurveTo(L * 0.44, -W * 0.34, L * 0.6, -W * 0.56);
      ctx.moveTo(L * 0.32, asym * 0.08);
      ctx.quadraticCurveTo(L * 0.48, W * 0.34, L * 0.64, W * 0.52);
    }
    ctx.strokeStyle = leaf.tone.vein;
    ctx.globalAlpha = alpha * 0.74;
    ctx.lineWidth = 0.42;
    ctx.stroke();
  }

  ctx.restore();
}

function drawBudCluster(
  ctx: CanvasRenderingContext2D,
  cluster: BudCluster,
  x: number,
  y: number,
  stemAngle: number,
  alpha: number,
): void {
  const angle = stemAngle + cluster.side * cluster.baseAngle;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Fine main peduncle
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(cluster.stemLen, 0);
  ctx.strokeStyle = "rgba(136, 130, 118, 0.7)";
  ctx.globalAlpha = alpha * 0.88;
  ctx.lineWidth = 0.68;
  ctx.stroke();

  ctx.translate(cluster.stemLen, 0);

  for (const bud of cluster.buds) {
    ctx.save();
    ctx.rotate(bud.angle);

    // Pedicel
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(bud.stalkLen, 0);
    ctx.strokeStyle = "rgba(142, 136, 122, 0.68)";
    ctx.globalAlpha = alpha * 0.82;
    ctx.lineWidth = 0.54;
    ctx.stroke();

    // Miniature eucalyptus urn-cup & pale operculum cap
    const r = bud.size;
    ctx.translate(bud.stalkLen, 0);
    ctx.beginPath();
    ctx.ellipse(r * 0.65, 0, r * 0.76, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#B4BA9F";
    ctx.globalAlpha = alpha * 0.92;
    ctx.fill();
    ctx.strokeStyle = "rgba(104, 112, 92, 0.36)";
    ctx.lineWidth = 0.48;
    ctx.stroke();

    // Pointed cream-ochre bud cap
    ctx.beginPath();
    ctx.moveTo(r * 1.15, -r * 0.36);
    ctx.quadraticCurveTo(r * 1.72, 0, r * 1.15, r * 0.36);
    ctx.closePath();
    ctx.fillStyle = "#D4CCB0";
    ctx.globalAlpha = alpha * 0.94;
    ctx.fill();

    ctx.restore();
  }

  ctx.restore();
}

function renderBotanicalScene(
  ctx: CanvasRenderingContext2D,
  vw: number,
  vh: number,
  fronds: BuiltFrond[],
  motes: SunMote[],
  t: number,
  scrollY: number,
  reducedMotion: boolean,
): void {
  ctx.clearRect(0, 0, vw, vh);

  // ---- PASS 1: Soft Dappled Plaster Wall Shadows (Hero fronds cast down-right) ----
  const shadowPasses = [
    { scale: 1.18, alphaMul: 0.028, color: "#6A6C5B" },
    { scale: 1.0, alphaMul: 0.04, color: "#606353" },
  ];

  for (const pass of shadowPasses) {
    ctx.fillStyle = pass.color;
    ctx.strokeStyle = pass.color;

    for (let f = 0; f < fronds.length; f++) {
      const frond = fronds[f];
      if (frond.config.layer !== "hero") continue;

      const parallaxShift = reducedMotion
        ? scrollY
        : scrollY * frond.config.parallax;

      // Quick vertical viewport visibility check
      const minY = frond.livePoints[0].y - 60;
      const maxY = frond.livePoints[SPINE_SEGMENTS].y + 120;
      if (maxY < -40 || minY > vh + 80) continue;

      ctx.globalAlpha = frond.config.opacity * pass.alphaMul;
      drawTaperedStem(ctx, frond, scrollY, reducedMotion, true, pass.scale * 1.35);

      for (let l = 0; l < frond.leaves.length; l++) {
        const leaf = frond.leaves[l];
        const pt = sampleSpine(frond.livePoints, leaf.u);
        const sy = pt.y + lerp(15, 34, leaf.u);
        if (sy < -60 || sy > vh + 60) continue;

        const worldY = pt.y + parallaxShift;
        const fade = getVerticalAtmosphereFade(worldY);
        if (fade <= 0.01) continue;

        const sx = pt.x + lerp(11, 25, leaf.u);
        const stemAngle = Math.atan2(pt.ty, pt.tx);
        const flutter = reducedMotion
          ? 0
          : Math.sin(t * 1.35 + leaf.flutterPhase) * leaf.flutterAmp;
        const leafAngle = stemAngle + leaf.side * leaf.angleOffset + flutter;

        ctx.globalAlpha = frond.config.opacity * leaf.alpha * fade * pass.alphaMul;
        if (frond.config.species === "willow") {
          drawWillowLeaf(
            ctx,
            leaf,
            sx,
            sy,
            leafAngle,
            1,
            false,
            false,
            true,
            pass.scale,
          );
        } else {
          drawEucalyptusLeaf(
            ctx,
            leaf,
            sx,
            sy,
            leafAngle,
            1,
            false,
            false,
            true,
            pass.scale,
          );
        }
      }
    }
  }

  // ---- PASS 2 & 3: Far Recessed Wash, then Hero Painterly Botanical Tendrils ----
  for (const targetLayer of ["far", "hero"] as const) {
    const isHero = targetLayer === "hero";

    for (let f = 0; f < fronds.length; f++) {
      const frond = fronds[f];
      if (frond.config.layer !== targetLayer) continue;

      const minY = frond.livePoints[0].y - 80;
      const maxY = frond.livePoints[SPINE_SEGMENTS].y + 80;
      if (maxY < -60 || minY > vh + 80) continue;

      const parallaxShift = reducedMotion
        ? scrollY
        : scrollY * frond.config.parallax;

      // 1. Tapered stem first
      drawTaperedStem(ctx, frond, scrollY, reducedMotion, false, 1);

      // 2. Painterly watercolor leaves
      for (let l = 0; l < frond.leaves.length; l++) {
        const leaf = frond.leaves[l];
        const pt = sampleSpine(frond.livePoints, leaf.u);
        if (pt.y < -64 || pt.y > vh + 64) continue;

        const worldY = pt.y + parallaxShift;
        const fade = getVerticalAtmosphereFade(worldY);
        if (fade <= 0.01) continue;

        const stemAngle = Math.atan2(pt.ty, pt.tx);
        const flutter = reducedMotion
          ? 0
          : Math.sin(t * 1.35 + leaf.flutterPhase) * leaf.flutterAmp;
        const leafAngle = stemAngle + leaf.side * leaf.angleOffset + flutter;
        const leafAlpha = frond.config.opacity * leaf.alpha * fade;
        const inSunbeam = worldY < 560;

        if (frond.config.species === "willow") {
          drawWillowLeaf(
            ctx,
            leaf,
            pt.x,
            pt.y,
            leafAngle,
            leafAlpha,
            isHero,
            inSunbeam,
            false,
            1,
          );
        } else {
          drawEucalyptusLeaf(
            ctx,
            leaf,
            pt.x,
            pt.y,
            leafAngle,
            leafAlpha,
            isHero,
            inSunbeam,
            false,
            1,
          );
        }
      }

      // 3. Seeded eucalyptus bud clusters (hero only)
      if (isHero && frond.budClusters.length > 0) {
        for (let b = 0; b < frond.budClusters.length; b++) {
          const cluster = frond.budClusters[b];
          const pt = sampleSpine(frond.livePoints, cluster.u);
          if (pt.y < -40 || pt.y > vh + 40) continue;
          const worldY = pt.y + parallaxShift;
          const fade = getVerticalAtmosphereFade(worldY);
          if (fade <= 0.02) continue;
          const stemAngle = Math.atan2(pt.ty, pt.tx);
          drawBudCluster(
            ctx,
            cluster,
            pt.x,
            pt.y,
            stemAngle,
            frond.config.opacity * fade,
          );
        }
      }
    }
  }

  // ---- PASS 4: Whisper-Subtle Sunlit Morning Motes (Top Canopy Band Only) ----
  const moteParallax = reducedMotion ? scrollY : scrollY * 1.07;
  for (let i = 0; i < motes.length; i++) {
    const m = motes[i];
    const baseY = m.worldY - moteParallax;
    if (baseY < -20 || baseY > vh + 20) continue;

    const fade = 1 - smoothstep(320, 680, m.worldY);
    if (fade <= 0.01) continue;

    const mx =
      m.xFrac * vw +
      (reducedMotion ? 0 : Math.sin(t * m.speed + m.phase) * m.driftX);
    const my =
      baseY +
      (reducedMotion ? 0 : Math.cos(t * m.speed * 0.78 + m.phase) * m.driftY);

    const pulse = reducedMotion
      ? 1
      : 0.74 + 0.26 * Math.sin(t * 0.85 + m.phase * 1.7);

    const grad = ctx.createRadialGradient(mx, my, 0, mx, my, m.radius * 3.4);
    grad.addColorStop(0, "rgba(255, 249, 224, 0.95)");
    grad.addColorStop(0.38, "rgba(235, 218, 174, 0.42)");
    grad.addColorStop(1, "rgba(235, 218, 174, 0)");

    ctx.globalAlpha = m.alpha * fade * pulse;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(mx, my, m.radius * 3.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
}

/* ============================================================================
   FOREGROUND EXPERIENCE ROW HELPER
   ============================================================================ */

function ExperienceRowInner({ exp }: { exp: ProtoExperience }) {
  return (
    <div className="grid grid-cols-1 items-baseline gap-x-8 gap-y-1.5 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <h3
          className="text-[24px] leading-[1.08] tracking-[-0.015em] text-[#171915] transition-transform duration-300 group-hover:translate-x-0.5 sm:text-[26px]"
          style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
        >
          {exp.company}
        </h3>
        <p
          className="mt-0.5 text-[11.5px] tracking-[0.04em] text-[#61665C]"
          style={{ fontFamily: FONT_MONO }}
        >
          {exp.role}
        </p>
      </div>

      <p
        className="text-[14px] leading-relaxed text-[#4C5048] sm:text-[14.5px]"
        style={{ fontFamily: FONT_SANS }}
      >
        {exp.line}
      </p>

      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <span
          className="text-[11px] tracking-[0.14em] text-[#666B60] uppercase tabular-nums"
          style={{ fontFamily: FONT_MONO }}
        >
          {exp.period}
        </span>
        {exp.href ? (
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#1B1D18]/14 text-[12px] text-[#181A16] transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-[#181A16] group-hover:bg-[#181A16] group-hover:text-[#F8F6F0]"
          >
            ↗
          </span>
        ) : (
          <span aria-hidden="true" className="hidden h-7 w-7 shrink-0 sm:inline-block" />
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   MAIN COMPONENT EXPORT: BgP1HangingVines
   Linked Natural Background Prototype B1 — Soft Hanging Botanical Vines
   & Warm Cream Plaster (Projects -> Experience -> Recognition)
   ============================================================================ */

export default function BgP1HangingVines() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stickyStageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const containerEl = containerRef.current;
    const stageEl = stickyStageRef.current;
    const canvasEl = canvasRef.current;
    if (!containerEl || !stageEl || !canvasEl) return;

    const ctx = canvasEl.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let prefersReducedMotion = reducedMotionQuery.matches;

    let vw = Math.max(320, stageEl.clientWidth || window.innerWidth);
    let vh = Math.max(480, stageEl.clientHeight || window.innerHeight);
    let lastBuiltW = 0;
    let fronds: BuiltFrond[] = [];
    const motes = createSunMotes();

    let inView = true;
    let pageVisible = document.visibilityState !== "hidden";
    let rafId = 0;
    let startTime = performance.now();
    let prevScrollY = window.scrollY;
    let scrollImpulse = 0;
    let containerDocTop = 0;

    const measureContainerTop = () => {
      const rect = containerEl.getBoundingClientRect();
      containerDocTop = rect.top + window.scrollY;
    };

    const getLocalScrollY = () => Math.max(0, window.scrollY - containerDocTop);

    const resizeCanvas = () => {
      vw = Math.max(320, stageEl.clientWidth || window.innerWidth);
      vh = Math.max(480, stageEl.clientHeight || window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvasEl.width = Math.round(vw * dpr);
      canvasEl.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      measureContainerTop();

      if (fronds.length === 0 || Math.abs(vw - lastBuiltW) > 10) {
        lastBuiltW = vw;
        fronds = createBotanicalComposition(vw);
      }
    };

    const paintFrame = (elapsedSec: number) => {
      const localScroll = getLocalScrollY();
      updateFrondKinematics(
        fronds,
        elapsedSec,
        localScroll,
        scrollImpulse,
        prefersReducedMotion,
      );
      renderBotanicalScene(
        ctx,
        vw,
        vh,
        fronds,
        motes,
        elapsedSec,
        localScroll,
        prefersReducedMotion,
      );
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!inView || !pageVisible || prefersReducedMotion) return;

      const elapsedSec = (now - startTime) * 0.001;
      // Smoothly decay gentle scroll-induced air draft impulse
      scrollImpulse *= 0.91;
      if (Math.abs(scrollImpulse) < 0.002) scrollImpulse = 0;

      paintFrame(elapsedSec);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (prefersReducedMotion) {
        paintFrame(0);
        return;
      }
      if (!rafId && inView && pageVisible) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onScroll = () => {
      const nextY = window.scrollY;
      const dy = nextY - prevScrollY;
      prevScrollY = nextY;

      if (!prefersReducedMotion) {
        // Gentle air-current sway triggered by scrolling past the hanging vines
        scrollImpulse = clamp(scrollImpulse + dy * 0.0085, -1.1, 1.1);
      } else if (inView) {
        paintFrame(0);
      }
    };

    const onVisibilityChange = () => {
      pageVisible = document.visibilityState !== "hidden";
      if (pageVisible) {
        startTime = performance.now();
        startLoop();
      } else {
        stopLoop();
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      scrollImpulse = 0;
      stopLoop();
      if (prefersReducedMotion) {
        paintFrame(0);
      } else {
        startLoop();
      }
    };

    resizeCanvas();
    paintFrame(0);
    startLoop();

    const ro = new ResizeObserver(() => {
      resizeCanvas();
      paintFrame((performance.now() - startTime) * 0.001);
    });
    ro.observe(stageEl);

    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView) {
          measureContainerTop();
          startLoop();
        } else {
          stopLoop();
        }
      },
      { rootMargin: "120px 0px" },
    );
    io.observe(containerEl);

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      stopLoop();
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative min-h-[245vh] w-full text-[#171915] selection:bg-[#3A4A36]/15 selection:text-[#171915]"
    >
      {/* ====================================================================
          LAYER 0: CONTINUOUS WARM BONE-LINEN & GALLERY PLASTER CANVAS
          Seamlessly journeys #F8F6F0 -> #F5F3EC -> #F9F8F3 with morning glow
          and tactile organic mineral paper tooth.
         ==================================================================== */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
        style={{
          background:
            "linear-gradient(180deg, #F8F6F0 0%, #F7F5EE 28%, #F5F3EC 58%, #F7F6F0 78%, #F9F8F3 100%)",
        }}
      >
        {/* Subtle Venetian limewash plaster tonal drift (never sterile flat digital white) */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              "radial-gradient(62% 28% at 14% 44%, rgba(235, 229, 214, 0.42) 0%, rgba(235, 229, 214, 0) 72%)",
              "radial-gradient(58% 30% at 86% 62%, rgba(238, 232, 218, 0.36) 0%, rgba(238, 232, 218, 0) 70%)",
              "radial-gradient(70% 24% at 50% 88%, rgba(255, 254, 249, 0.65) 0%, rgba(255, 254, 249, 0) 74%)",
            ].join(", "),
          }}
        />

        {/* Morning Radial Canopy Glow behind top of Projects, dissolving cleanly down into Experience */}
        <div
          className="absolute inset-x-0 top-0 h-[1160px]"
          style={{
            backgroundImage: [
              "radial-gradient(68% 54% at 48% 1%, rgba(255, 250, 232, 0.98) 0%, rgba(252, 241, 208, 0.62) 34%, rgba(248, 242, 222, 0.20) 66%, rgba(248, 246, 240, 0) 100%)",
              "radial-gradient(42% 38% at 22% 7%, rgba(255, 244, 208, 0.56) 0%, rgba(250, 238, 202, 0.20) 52%, rgba(248, 246, 240, 0) 100%)",
              "radial-gradient(34% 32% at 78% 5%, rgba(254, 246, 218, 0.48) 0%, rgba(248, 246, 240, 0) 100%)",
            ].join(", "),
          }}
        />

        {/* Whisper-soft diagonal morning light shafts filtering through the upper canopy */}
        <div
          className="absolute -top-24 left-[18%] h-[760px] w-[360px] -rotate-[22deg]"
          style={{
            background:
              "linear-gradient(180deg, rgba(255, 250, 234, 0.46) 0%, rgba(255, 248, 228, 0.14) 48%, rgba(255, 248, 228, 0) 100%)",
            filter: "blur(34px)",
          }}
        />
        <div
          className="absolute -top-28 left-[54%] h-[680px] w-[280px] -rotate-[22deg]"
          style={{
            background:
              "linear-gradient(180deg, rgba(255, 251, 237, 0.34) 0%, rgba(255, 248, 228, 0.08) 52%, rgba(255, 248, 228, 0) 100%)",
            filter: "blur(32px)",
          }}
        />

        {/* Delicate woven raw-linen micro-structure */}
        <div
          className="absolute inset-0 opacity-[0.022]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(0deg, rgba(72, 68, 56, 0.5) 0 1px, transparent 1px 4px), repeating-linear-gradient(90deg, rgba(72, 68, 56, 0.35) 0 1px, transparent 1px 5px)",
          }}
        />

        {/* Tactile organic mineral paper tooth */}
        <div
          className="absolute inset-0 opacity-[0.036] mix-blend-multiply"
          style={{
            backgroundImage: PAPER_TOOTH_BG,
            backgroundRepeat: "repeat",
            backgroundSize: "260px 260px",
          }}
        />
      </div>

      {/* ====================================================================
          LAYER 1: STICKY VIEWPORT BOTANICAL CANVAS
          Painterly willow & eucalyptus tendrils, dappled plaster wall shadows,
          harmonic morning breeze sway, and smooth vertical scroll parallax.
         ==================================================================== */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
      >
        <div
          ref={stickyStageRef}
          className="sticky top-0 h-screen w-full overflow-hidden"
        >
          <canvas ref={canvasRef} className="block h-full w-full" />
        </div>
      </div>

      {/* ====================================================================
          LAYER 2: FOREGROUND 3-BAND PORTFOLIO SHOWCASE
          Clean, understated real content (Projects -> Experience -> Recognition)
          floating clearly inside the sunlit center column (zero text overlap).
         ==================================================================== */}
      <div className="relative z-10 mx-auto w-full max-w-[980px] px-6 sm:px-8">
        {/* ---------------- BAND 1: PROJECTS ---------------- */}
        <section
          aria-label="Projects — Featured Works"
          className="pt-32 pb-20 sm:pt-36 sm:pb-24"
        >
          <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p
                className="text-[10.5px] tracking-[0.24em] text-[#62685D] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                01 · Selected Works
              </p>
              <h1
                className="mt-2.5 text-[clamp(2.6rem,4.6vw,4.15rem)] leading-[0.95] tracking-[-0.025em] text-[#171915]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Projects
              </h1>
            </div>
            <p
              className="text-[10.5px] tracking-[0.2em] text-[#6C7266] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              B1 · Hanging Canopy &amp; Warm Plaster
            </p>
          </header>

          {/* Understated 2×2 Architectural Gallery Cards Strip */}
          <div className="grid grid-cols-1 gap-x-7 gap-y-10 md:grid-cols-2">
            {featuredWorks.map((project, idx) => (
              <a
                key={project.name}
                href={project.href}
                target="_blank"
                rel="noreferrer"
                className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#171915]"
              >
                <div className="relative aspect-[16/9.5] w-full overflow-hidden rounded-[4px] border border-[#1B1D18]/10 bg-[#EFECE3]/70 shadow-[0_8px_28px_rgba(32,35,28,0.055)] transition-[border-color,box-shadow] duration-500 group-hover:border-[#1B1D18]/24 group-hover:shadow-[0_16px_42px_rgba(32,35,28,0.10)]">
                  {project.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={project.image}
                      alt={project.name}
                      draggable={false}
                      loading={idx < 2 ? "eager" : "lazy"}
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.028]"
                      style={{
                        objectPosition: project.objectPosition ?? "center",
                      }}
                    />
                  )}
                </div>

                <div className="mt-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <h2
                        className="text-[25px] leading-[1.08] tracking-[-0.015em] text-[#171915] transition-transform duration-300 group-hover:translate-x-0.5 sm:text-[28px]"
                        style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                      >
                        {project.name}
                      </h2>
                      <span
                        className="text-[10.5px] tracking-[0.14em] text-[#666C60] uppercase"
                        style={{ fontFamily: FONT_MONO }}
                      >
                        {project.discipline}
                      </span>
                    </div>
                    <p
                      className="mt-1.5 line-clamp-2 text-[13.5px] leading-relaxed text-[#4C5048]"
                      style={{ fontFamily: FONT_SANS }}
                    >
                      {project.line}
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#1B1D18]/14 bg-[#FFFEFA]/65 text-[13px] text-[#171915] transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-[#171915] group-hover:bg-[#171915] group-hover:text-[#F8F6F0]"
                  >
                    ↗
                  </span>
                </div>
              </a>
            ))}
          </div>
        </section>

        {/* ---------------- BAND 2: EXPERIENCE ---------------- */}
        <section
          aria-label="Experience — Positions Ledger"
          className="border-t border-[#1B1D18]/10 py-20 sm:py-24"
        >
          <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p
                className="text-[10.5px] tracking-[0.24em] text-[#62685D] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                02 · Practice &amp; Research
              </p>
              <h2
                className="mt-2.5 text-[clamp(2.4rem,4.2vw,3.75rem)] leading-[0.96] tracking-[-0.025em] text-[#171915]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Experience
              </h2>
            </div>
            <span
              className="text-[10.5px] tracking-[0.18em] text-[#6A7065] uppercase tabular-nums"
              style={{ fontFamily: FONT_MONO }}
            >
              2022 — Present
            </span>
          </header>

          {/* Clean Hairline Ledger Floating Over Calm Stone-Linen Plaster */}
          <div className="border-t border-[#1B1D18]/10">
            {protoExperiences.map((exp) => {
              const rowClass =
                "group block w-full border-b border-[#1B1D18]/10 px-2 py-5 transition-colors duration-250 hover:bg-[#1B1D18]/[0.028] sm:px-3";

              if (exp.href) {
                return (
                  <a
                    key={`${exp.company}-${exp.period}`}
                    href={exp.href}
                    target="_blank"
                    rel="noreferrer"
                    className={`${rowClass} focus-visible:bg-[#1B1D18]/[0.035] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#171915]`}
                  >
                    <ExperienceRowInner exp={exp} />
                  </a>
                );
              }

              return (
                <div key={`${exp.company}-${exp.period}`} className={rowClass}>
                  <ExperienceRowInner exp={exp} />
                </div>
              );
            })}
          </div>
        </section>

        {/* ---------------- BAND 3: RECOGNITION ---------------- */}
        <section
          aria-label="Recognition — Honors & Awards"
          className="border-t border-[#1B1D18]/10 pt-20 pb-28 sm:pt-24 sm:pb-32"
        >
          <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p
                className="text-[10.5px] tracking-[0.24em] text-[#62685D] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                03 · Honors
              </p>
              <h2
                className="mt-2.5 text-[clamp(2.4rem,4.2vw,3.75rem)] leading-[0.96] tracking-[-0.025em] text-[#171915]"
                style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
              >
                Recognition
              </h2>
            </div>
            <span
              className="text-[10.5px] tracking-[0.18em] text-[#6A7065] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              Archival Plaster Ground
            </span>
          </header>

          {/* 4 Understated Warm-Porcelain Recognition Plaques */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {protoAwards.map((award) => (
              <article
                key={award.title}
                className="group relative flex min-h-[164px] flex-col justify-between overflow-hidden rounded-[4px] border border-[#1B1D18]/11 bg-[#FFFEFA]/82 p-5 shadow-[0_8px_26px_rgba(32,35,28,0.045)] backdrop-blur-[2px] transition-[transform,border-color,box-shadow] duration-300 hover:-translate-y-0.5 hover:border-[#1B1D18]/22 hover:shadow-[0_14px_34px_rgba(32,35,28,0.08)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#5E6D59]/28 to-transparent"
                />
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[10px] tracking-[0.2em] text-[#686E62] uppercase tabular-nums"
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {award.year}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-[1px] bg-[#6A7B64]/70"
                  />
                </div>

                <div className="mt-6">
                  <h3
                    className="text-[21px] leading-[1.12] tracking-[-0.015em] text-[#171915]"
                    style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                  >
                    {award.title}
                  </h3>
                  <p
                    className="mt-2 text-[12px] tracking-[0.02em] text-[#53574E]"
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {award.issuer}
                  </p>
                </div>
              </article>
            ))}
          </div>

          {/* Quiet Colophon Footer Seam */}
          <div className="mt-20 flex flex-wrap items-center justify-between gap-3 border-t border-[#1B1D18]/8 pt-6">
            <span
              className="text-[10.5px] tracking-[0.2em] text-[#71766B] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              B1 · Warm Cream Plaster &amp; Hanging Botanical Vines
            </span>
            <span
              className="text-[10.5px] tracking-[0.16em] text-[#7D8277] uppercase"
              style={{ fontFamily: FONT_MONO }}
            >
              #F8F6F0 → #F5F3EC → #F9F8F3
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
