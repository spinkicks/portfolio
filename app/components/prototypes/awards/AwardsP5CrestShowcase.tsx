"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { protoAwards, type ProtoAward } from "../../studio/studioData";

/* ============================================================================
   TYPOGRAPHY TOKENS — Museum Trophy-Room Restraint
   ============================================================================ */

const FONT_HARVEY = "var(--font-harvey), Georgia, serif";
const FONT_CORMORANT = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

const VIEWBOX_SIZE = 240;
const TEXTURE_SIZE = 512;
const CX = 120;
const CY = 120;

type CrestId = "laurel" | "prism" | "eagle" | "sunburst";

type Vec3 = [number, number, number];

interface MetalAlloy {
  deep: Vec3;
  mid: Vec3;
  light: Vec3;
  spec: Vec3;
  /** Subtle radial ambient warmth on the alabaster plinth under hover */
  plinthGlow: string;
  /** Hairline SVG engraving gradient stops (deep -> bright -> mid) */
  engravingStops: readonly [string, string, string, string];
  /** Fallback fill gradient stops if WebGL is unavailable */
  fallbackStops: readonly [string, string, string, string];
  /** Phase offset for calm resting ambient shimmer */
  phase: number;
}

interface FillPrimitive {
  d: string;
  /** Normalized sculptural elevation [0..1] for bevel relief normal map */
  height: number;
  /** Directional facet bias [-1..1] for milled prism / ridge light breaks */
  facet: number;
}

interface StrokePrimitive {
  d: string;
  width: number;
  height: number;
  facet: number;
  roundCap?: boolean;
}

interface EngravingPrimitive {
  d: string;
  width: number;
  opacity: number;
}

interface CrestGeometry {
  fills: FillPrimitive[];
  strokes: StrokePrimitive[];
  engravings: EngravingPrimitive[];
}

const CREST_ORDER: readonly CrestId[] = [
  "laurel",
  "prism",
  "eagle",
  "sunburst",
];

const METAL_ALLOYS: Record<CrestId, MetalAlloy> = {
  // 22k Champagne Gold & Architectural Bronze-Charcoal
  laurel: {
    deep: [0.135, 0.112, 0.072],
    mid: [0.585, 0.478, 0.268],
    light: [0.855, 0.755, 0.525],
    spec: [0.995, 0.968, 0.885],
    plinthGlow: "rgba(190, 158, 92, 0.14)",
    engravingStops: ["#3B2E19", "#DFC996", "#FFF8E4", "#6B542C"],
    fallbackStops: ["#292013", "#A48445", "#EAD7A6", "#634E29"],
    phase: 0.0,
  },
  // Brushed Platinum & Liquid Silver-Slate (high-contrast obsidian-silver valleys)
  prism: {
    deep: [0.095, 0.108, 0.138],
    mid: [0.415, 0.452, 0.512],
    light: [0.768, 0.802, 0.852],
    spec: [0.975, 0.985, 1.0],
    plinthGlow: "rgba(118, 132, 154, 0.14)",
    engravingStops: ["#242A34", "#C8D0DC", "#F8FAFD", "#515A69"],
    fallbackStops: ["#181C24", "#727D8E", "#DCE2EC", "#454E5C"],
    phase: 1.45,
  },
  // Burnished Heritage Bronze & Warm Champagne
  eagle: {
    deep: [0.138, 0.102, 0.072],
    mid: [0.525, 0.402, 0.258],
    light: [0.808, 0.688, 0.492],
    spec: [0.985, 0.942, 0.845],
    plinthGlow: "rgba(168, 130, 78, 0.14)",
    engravingStops: ["#3A2919", "#D7BA8B", "#FFF2DC", "#664A2C"],
    fallbackStops: ["#261B12", "#8E6B42", "#DEC297", "#563E25"],
    phase: 2.9,
  },
  // Imperial Sovereign Gold & Burnished Coin Proof
  sunburst: {
    deep: [0.145, 0.108, 0.052],
    mid: [0.632, 0.482, 0.198],
    light: [0.892, 0.762, 0.442],
    spec: [0.996, 0.975, 0.862],
    plinthGlow: "rgba(202, 162, 72, 0.15)",
    engravingStops: ["#422E12", "#E8CE82", "#FFF9E0", "#7A5B21"],
    fallbackStops: ["#2C1F0C", "#AE8432", "#F1DA94", "#6B4F1B"],
    phase: 4.35,
  },
};

/* ============================================================================
   GEOMETRY HELPERS — Strict Parametric Math (Zero Clipart)
   ============================================================================ */

function f(n: number): string {
  return n.toFixed(2);
}

function polar(cx: number, cy: number, r: number, angleRad: number): [number, number] {
  return [cx + r * Math.cos(angleRad), cy + r * Math.sin(angleRad)];
}

function circlePath(cx: number, cy: number, r: number): string {
  return `M ${f(cx - r)} ${f(cy)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)} Z`;
}

function arcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const s = (startDeg * Math.PI) / 180;
  const e = (endDeg * Math.PI) / 180;
  const [x1, y1] = polar(cx, cy, r, s);
  const [x2, y2] = polar(cx, cy, r, e);
  const span = ((endDeg - startDeg) % 360 + 360) % 360;
  const largeArc = span > 180 ? 1 : 0;
  return `M ${f(x1)} ${f(y1)} A ${f(r)} ${f(r)} 0 ${largeArc} 1 ${f(x2)} ${f(y2)}`;
}

function polyPath(points: readonly [number, number][]): string {
  return (
    points
      .map((pt, i) => `${i === 0 ? "M" : "L"} ${f(pt[0])} ${f(pt[1])}`)
      .join(" ") + " Z"
  );
}

function mirrorX(points: readonly [number, number][]): [number, number][] {
  return points.map(([x, y]) => [2 * CX - x, y]);
}

/**
 * Generates a razor-clean classical vesica-piscis laurel leaf split into two
 * beveled halves (upper & lower face) plus a hairline central midrib.
 */
function buildLaurelLeaf(
  bx: number,
  by: number,
  angleRad: number,
  length: number,
  halfWidth: number,
): { upper: string; lower: string; vein: string } {
  const ux = Math.cos(angleRad);
  const uy = Math.sin(angleRad);
  const nx = -uy;
  const ny = ux;

  const tx = bx + ux * length;
  const ty = by + uy * length;

  // Slightly forward-weighted botanical contour (classical Greek/Roman laurel)
  const c1Dist = length * 0.44;
  const c2Dist = length * 0.74;

  const u1x = bx + ux * c1Dist + nx * halfWidth * 1.12;
  const u1y = by + uy * c1Dist + ny * halfWidth * 1.12;
  const u2x = bx + ux * c2Dist + nx * halfWidth * 0.62;
  const u2y = by + uy * c2Dist + ny * halfWidth * 0.62;

  const l1x = bx + ux * c1Dist - nx * halfWidth * 1.12;
  const l1y = by + uy * c1Dist - ny * halfWidth * 1.12;
  const l2x = bx + ux * c2Dist - nx * halfWidth * 0.62;
  const l2y = by + uy * c2Dist - ny * halfWidth * 0.62;

  const upper = `M ${f(bx)} ${f(by)} C ${f(u1x)} ${f(u1y)} ${f(u2x)} ${f(u2y)} ${f(tx)} ${f(ty)} L ${f(bx)} ${f(by)} Z`;
  const lower = `M ${f(bx)} ${f(by)} C ${f(l1x)} ${f(l1y)} ${f(l2x)} ${f(l2y)} ${f(tx)} ${f(ty)} L ${f(bx)} ${f(by)} Z`;

  const vx2 = bx + ux * (length * 0.82);
  const vy2 = by + uy * (length * 0.82);
  const vein = `M ${f(bx + ux * 1.5)} ${f(by + uy * 1.5)} L ${f(vx2)} ${f(vy2)}`;

  return { upper, lower, vein };
}

/* ============================================================================
   CREST 1: 1st Place, FinTech Hackathon
   Minimal classical laurel wreath framing a crisp "I" Roman pillar
   ============================================================================ */

function buildLaurelGeometry(): CrestGeometry {
  const fills: FillPrimitive[] = [];
  const strokes: StrokePrimitive[] = [];
  const engravings: EngravingPrimitive[] = [];

  // Open ceremonial drafting ring broken neatly at crown apex (12 o'clock)
  const outerRingD = arcPath(CX, CY, 95, -75, 255);
  strokes.push({ d: outerRingD, width: 2.1, height: 0.42, facet: 0.15, roundCap: true });
  engravings.push({ d: arcPath(CX, CY, 95, -75, 255), width: 0.75, opacity: 0.75 });
  engravings.push({ d: arcPath(CX, CY, 90.5, -72, 252), width: 0.55, opacity: 0.35 });

  // Crown apex 4-point faceted diamond pip at 12 o'clock
  const apexY = 25.5;
  fills.push(
    { d: polyPath([[CX, apexY - 6.8], [CX + 4.4, apexY], [CX, apexY + 6.8]]), height: 0.94, facet: -0.65 },
    { d: polyPath([[CX, apexY - 6.8], [CX - 4.4, apexY], [CX, apexY + 6.8]]), height: 0.94, facet: 0.78 },
  );
  engravings.push({
    d: polyPath([[CX, apexY - 6.8], [CX + 4.4, apexY], [CX, apexY + 6.8], [CX - 4.4, apexY]]),
    width: 0.65,
    opacity: 0.8,
  });

  // Symmetrical parametric laurel stems (left & right curving arcs)
  const stemCy = 123;
  const stemR = 72;
  const rightStemD = arcPath(CX, stemCy, stemR, -62, 82);
  const leftStemD = arcPath(CX, stemCy, stemR, 98, 242);
  strokes.push(
    { d: rightStemD, width: 2.0, height: 0.58, facet: 0.1, roundCap: true },
    { d: leftStemD, width: 2.0, height: 0.58, facet: -0.1, roundCap: true },
  );
  engravings.push(
    { d: rightStemD, width: 0.7, opacity: 0.55 },
    { d: leftStemD, width: 0.7, opacity: 0.55 },
  );

  // 8 pairs of precision classical laurel leaves per branch + terminal crown tips
  const pairs = 8;
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1); // 0 = bottom near clasp, 1 = upper crown
      // Right branch sweeps from +74deg up to -56deg; Left mirrors across vertical axis
      const deg = side === 1 ? 74 - t * 130 : 106 + t * 130;
      const rad = (deg * Math.PI) / 180;
      const [bx, by] = polar(CX, stemCy, stemR, rad);

      // Forward tangent pointing upward along the wreath curve
      const tangent = side === 1 ? rad - Math.PI / 2 : rad + Math.PI / 2;

      const baseLen = 22.0 - t * 4.6;
      const baseHalfW = 5.0 - t * 0.95;

      // Outer leaf (angled gently outward away from center)
      const outAngle = tangent + side * 0.48;
      const outLeaf = buildLaurelLeaf(bx, by, outAngle, baseLen, baseHalfW);
      fills.push(
        { d: outLeaf.upper, height: 0.78, facet: side === 1 ? 0.68 : -0.58 },
        { d: outLeaf.lower, height: 0.72, facet: side === 1 ? -0.52 : 0.62 },
      );
      engravings.push({ d: outLeaf.vein, width: 0.6, opacity: 0.62 });

      // Inner leaf (angled subtly inward framing the Roman pillar)
      const inAngle = tangent - side * 0.44;
      const inLeaf = buildLaurelLeaf(bx, by, inAngle, baseLen * 0.92, baseHalfW * 0.94);
      fills.push(
        { d: inLeaf.upper, height: 0.82, facet: side === 1 ? -0.55 : 0.65 },
        { d: inLeaf.lower, height: 0.76, facet: side === 1 ? 0.66 : -0.54 },
      );
      engravings.push({ d: inLeaf.vein, width: 0.6, opacity: 0.62 });
    }

    // Terminal crown leaf pointing cleanly toward the top apex diamond
    const tipDeg = side === 1 ? -63 : 243;
    const tipRad = (tipDeg * Math.PI) / 180;
    const [tx, ty] = polar(CX, stemCy, stemR, tipRad);
    const tipTangent = side === 1 ? tipRad - Math.PI / 2 + 0.08 : tipRad + Math.PI / 2 - 0.08;
    const crownLeaf = buildLaurelLeaf(tx, ty, tipTangent, 17.5, 3.7);
    fills.push(
      { d: crownLeaf.upper, height: 0.86, facet: 0.72 },
      { d: crownLeaf.lower, height: 0.80, facet: -0.56 },
    );
    engravings.push({ d: crownLeaf.vein, width: 0.6, opacity: 0.68 });
  }

  // Architectural crossed-stem wreath clasp at bottom (120, 194)
  fills.push(
    { d: polyPath([[107, 192.5], [133, 192.5], [131, 198], [109, 198]]), height: 0.92, facet: 0.48 },
    { d: polyPath([[114, 198], [120, 198], [107, 204], [104, 201]]), height: 0.72, facet: -0.35 },
    { d: polyPath([[126, 198], [120, 198], [133, 204], [136, 201]]), height: 0.72, facet: 0.35 },
  );
  engravings.push({ d: "M 108 195.2 L 132 195.2", width: 0.65, opacity: 0.75 });

  // HERO CENTER: Crisp Roman "I" Architectural Pillar (y = 66 .. 174)
  // Top Abacus slab (beveled upper/lower faces)
  fills.push(
    { d: polyPath([[95, 66], [145, 66], [145, 70], [95, 70]]), height: 0.98, facet: 0.72 },
    { d: polyPath([[95, 70], [145, 70], [143.5, 73.5], [96.5, 73.5]]), height: 0.94, facet: -0.45 },
    // Classical Echinus capital taper
    { d: polyPath([[99, 73.5], [141, 73.5], [133.5, 81], [106.5, 81]]), height: 0.92, facet: 0.25 },
    // Astragal necking collar
    { d: polyPath([[104.5, 81], [135.5, 81], [135.5, 84.5], [104.5, 84.5]]), height: 0.98, facet: 0.65 },
  );

  // Fluted Roman Pillar Shaft (subtle entasis taper, split left/right metallic luster)
  fills.push(
    { d: polyPath([[108.5, 84.5], [120, 84.5], [120, 155.5], [106.5, 155.5]]), height: 0.95, facet: 0.42 },
    { d: polyPath([[120, 84.5], [131.5, 84.5], [133.5, 155.5], [120, 155.5]]), height: 0.95, facet: -0.32 },
  );

  // Three Carved Vertical Architectural Flutes (deeply recessed relief channels inside shaft)
  const fluteXs = [113.2, 120, 126.8];
  for (const fx of fluteXs) {
    const fw = 1.75;
    const fluteD = `M ${f(fx - fw)} 90.5 A ${f(fw)} ${f(fw)} 0 0 1 ${f(fx + fw)} 90.5 L ${f(fx + fw)} 149.5 A ${f(fw)} ${f(fw)} 0 0 1 ${f(fx - fw)} 149.5 Z`;
    fills.push({ d: fluteD, height: 0.26, facet: -0.84 });
    engravings.push(
      { d: `M ${f(fx - fw)} 90.5 L ${f(fx - fw)} 149.5`, width: 0.72, opacity: 0.78 },
      { d: `M ${f(fx + fw)} 90.5 L ${f(fx + fw)} 149.5`, width: 0.48, opacity: 0.42 },
    );
  }

  // Stepped Architectural Base Plinth (lower Roman "I" serif)
  fills.push(
    { d: polyPath([[104.5, 155.5], [135.5, 155.5], [135.5, 159], [104.5, 159]]), height: 0.98, facet: 0.68 },
    { d: polyPath([[106, 159], [134, 159], [142, 166], [98, 166]]), height: 0.93, facet: 0.35 },
    { d: polyPath([[93, 166], [147, 166], [147, 170], [93, 170]]), height: 0.98, facet: 0.75 },
    { d: polyPath([[93, 170], [147, 170], [147, 174], [93, 174]]), height: 0.92, facet: -0.52 },
  );

  // Crisp Pillar Architectural Engraving Lines
  engravings.push(
    { d: "M 95 66 L 145 66 L 145 73.5 L 141 73.5 L 133.5 81 L 135.5 81 L 135.5 84.5 L 131.5 84.5 L 133.5 155.5 L 135.5 155.5 L 135.5 159 L 134 159 L 142 166 L 147 166 L 147 174 L 93 174 L 93 166 L 98 166 L 106 159 L 104.5 159 L 104.5 155.5 L 106.5 155.5 L 108.5 84.5 L 104.5 84.5 L 104.5 81 L 106.5 81 L 99 73.5 L 95 73.5 Z", width: 0.75, opacity: 0.78 },
    { d: "M 96 70 L 144 70 M 105 82.8 L 135 82.8 M 105 157.2 L 135 157.2 M 94 170 L 146 170", width: 0.6, opacity: 0.65 },
  );

  return { fills, strokes, engravings };
}

/* ============================================================================
   CREST 2: Grand Prize, Synovate
   Precision 8-point faceted compass star / prize prism
   ============================================================================ */

function buildPrismGeometry(): CrestGeometry {
  const fills: FillPrimitive[] = [];
  const strokes: StrokePrimitive[] = [];
  const engravings: EngravingPrimitive[] = [];

  // Precision calibrated astrolabe outer bezel ring
  strokes.push(
    { d: circlePath(CX, CY, 94.5), width: 2.5, height: 0.46, facet: 0.2 },
    { d: circlePath(CX, CY, 71), width: 1.0, height: 0.32, facet: -0.15 },
  );
  engravings.push(
    { d: circlePath(CX, CY, 95.8), width: 0.7, opacity: 0.72 },
    { d: circlePath(CX, CY, 93.1), width: 0.6, opacity: 0.45 },
    { d: circlePath(CX, CY, 71), width: 0.65, opacity: 0.45 },
  );

  // 32 Calibrated Precision Degree Ticks around inner bezel
  for (let i = 0; i < 32; i++) {
    const rad = (i * Math.PI * 2) / 32 - Math.PI / 2;
    const isCardinal = i % 8 === 0;
    const isOrdinal = i % 4 === 0 && !isCardinal;
    if (isCardinal) {
      // Tiny recessed triangular cardinal pointer sitting inside bezel
      const [tipX, tipY] = polar(CX, CY, 85.2, rad);
      const [lX, lY] = polar(CX, CY, 91.5, rad - 0.042);
      const [rX, rY] = polar(CX, CY, 91.5, rad + 0.042);
      fills.push({
        d: polyPath([[tipX, tipY], [lX, lY], [rX, rY]]),
        height: 0.72,
        facet: 0.45,
      });
      continue;
    }
    const innerR = isOrdinal ? 85.5 : 88.2;
    const [x1, y1] = polar(CX, CY, innerR, rad);
    const [x2, y2] = polar(CX, CY, 91.6, rad);
    engravings.push({
      d: `M ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)}`,
      width: isOrdinal ? 0.95 : 0.6,
      opacity: isOrdinal ? 0.75 : 0.45,
    });
  }

  // Subtle inscribed geometric diamond drafting frame uniting secondary points
  const draftOctPts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const rad = (i * Math.PI) / 4 + Math.PI / 8;
    draftOctPts.push(polar(CX, CY, 44, rad));
  }
  engravings.push({ d: polyPath(draftOctPts), width: 0.6, opacity: 0.38 });

  // Watertight 16-Facet 8-Point Compass Prism Star
  // Cardinal points (0, 90, 180, 270) reach R = 82; Ordinal points reach R = 59
  // All 8 spires share exact valleys at 22.5deg + k*45deg (r = 22.5)
  const R_CARDINAL = 82;
  const R_ORDINAL = 59;
  const R_VALLEY = 22.5;

  // Draw secondary ordinal spires first (slightly lower relief for crisp hierarchy)
  for (let i = 0; i < 4; i++) {
    const a = ((i * 90 + 45) * Math.PI) / 180 - Math.PI / 2;
    const aPrev = a - Math.PI / 8;
    const aNext = a + Math.PI / 8;

    const tip = polar(CX, CY, R_ORDINAL, a);
    const spineStart = polar(CX, CY, 16.8, a);
    const vPrev = polar(CX, CY, R_VALLEY, aPrev);
    const vNext = polar(CX, CY, R_VALLEY, aNext);

    fills.push(
      { d: polyPath([[CX, CY], tip, vPrev]), height: 0.78, facet: 0.82 },
      { d: polyPath([[CX, CY], tip, vNext]), height: 0.62, facet: -0.82 },
    );
    engravings.push(
      { d: `M ${f(spineStart[0])} ${f(spineStart[1])} L ${f(tip[0])} ${f(tip[1])}`, width: 0.75, opacity: 0.74 },
      { d: `M ${f(vPrev[0])} ${f(vPrev[1])} L ${f(tip[0])} ${f(tip[1])} L ${f(vNext[0])} ${f(vNext[1])}`, width: 0.65, opacity: 0.64 },
    );
  }

  // Primary cardinal compass spires (higher sculptural relief, dramatic counter-facets)
  for (let i = 0; i < 4; i++) {
    const a = (i * 90 * Math.PI) / 180 - Math.PI / 2;
    const aPrev = a - Math.PI / 8;
    const aNext = a + Math.PI / 8;

    const tip = polar(CX, CY, R_CARDINAL, a);
    const spineStart = polar(CX, CY, 16.8, a);
    const vPrev = polar(CX, CY, R_VALLEY, aPrev);
    const vNext = polar(CX, CY, R_VALLEY, aNext);

    fills.push(
      { d: polyPath([[CX, CY], tip, vPrev]), height: 0.94, facet: 0.92 },
      { d: polyPath([[CX, CY], tip, vNext]), height: 0.76, facet: -0.92 },
    );
    engravings.push(
      { d: `M ${f(spineStart[0])} ${f(spineStart[1])} L ${f(tip[0])} ${f(tip[1])}`, width: 0.85, opacity: 0.86 },
      { d: `M ${f(vPrev[0])} ${f(vPrev[1])} L ${f(tip[0])} ${f(tip[1])} L ${f(vNext[0])} ${f(vNext[1])}`, width: 0.75, opacity: 0.8 },
    );
  }

  // Central Cut-Prism Octagonal Gem Core (beveled crown + bright flat table)
  const outerOct: [number, number][] = [];
  const innerOct: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    outerOct.push(polar(CX, CY, 16.5, a));
    innerOct.push(polar(CX, CY, 9.2, a));
  }
  for (let i = 0; i < 8; i++) {
    const next = (i + 1) % 8;
    const bevelFacet = i % 2 === 0 ? 0.65 : -0.6;
    fills.push({
      d: polyPath([outerOct[i], outerOct[next], innerOct[next], innerOct[i]]),
      height: 0.96,
      facet: bevelFacet,
    });
  }
  // Bright central diamond table
  fills.push({
    d: polyPath(innerOct),
    height: 1.0,
    facet: 0.35,
  });
  engravings.push(
    { d: polyPath(outerOct), width: 0.75, opacity: 0.82 },
    { d: polyPath(innerOct), width: 0.7, opacity: 0.85 },
  );

  return { fills, strokes, engravings };
}

/* ============================================================================
   CREST 3: Eagle Scout
   Refined geometric fleur-de-lis & soaring wing emblem
   ============================================================================ */

function buildEagleGeometry(): CrestGeometry {
  const fills: FillPrimitive[] = [];
  const strokes: StrokePrimitive[] = [];
  const engravings: EngravingPrimitive[] = [];

  // Ceremonial medallion outer ring & fine double fillet
  strokes.push(
    { d: circlePath(CX, CY, 94.5), width: 2.3, height: 0.44, facet: 0.18 },
    { d: circlePath(CX, CY, 89.2), width: 0.9, height: 0.34, facet: -0.12 },
  );
  engravings.push(
    { d: circlePath(CX, CY, 95.6), width: 0.7, opacity: 0.7 },
    { d: circlePath(CX, CY, 89.2), width: 0.6, opacity: 0.45 },
  );

  // Subtle top & bottom heraldic registration chevrons on bezel
  const topChevron: [number, number][] = [[115.5, 25.5], [120, 30.8], [124.5, 25.5]];
  const botChevron: [number, number][] = [[115.5, 214.5], [120, 209.2], [124.5, 214.5]];
  fills.push(
    { d: polyPath(topChevron), height: 0.72, facet: 0.5 },
    { d: polyPath(botChevron), height: 0.72, facet: -0.5 },
  );

  // SOARING GEOMETRIC WINGS — 4 stepped Art-Deco precision pinions per side
  // Clean inner heraldic clearance channel flanking the fleur-de-lis scrolls
  const rightPinions: readonly {
    top: [number, number][];
    bot: [number, number][];
    outline: [number, number][];
    height: number;
  }[] = [
    // Pinion 1 (sweeping uppermost primary wing blade)
    {
      top: [[142, 109.5], [198, 79], [195, 86], [141, 115.5]],
      bot: [[141, 115.5], [195, 86], [190, 95], [139.5, 121]],
      outline: [[142, 109.5], [198, 79], [190, 95], [139.5, 121]],
      height: 0.84,
    },
    // Pinion 2 (upper-middle soaring feather)
    {
      top: [[138.5, 125.5], [186, 102], [183, 108.5], [137.5, 130.5]],
      bot: [[137.5, 130.5], [183, 108.5], [178, 117], [136.5, 135]],
      outline: [[138.5, 125.5], [186, 102], [178, 117], [136.5, 135]],
      height: 0.78,
    },
    // Pinion 3 (lower-middle soaring feather)
    {
      top: [[139.5, 138.5], [173, 122], [170, 128], [138.5, 143]],
      bot: [[138.5, 143], [170, 128], [164.5, 136], [137.5, 147]],
      outline: [[139.5, 138.5], [173, 122], [164.5, 136], [137.5, 147]],
      height: 0.72,
    },
    // Pinion 4 (innermost base feather)
    {
      top: [[133.5, 151], [158, 141], [155, 146.5], [132.5, 155]],
      bot: [[132.5, 155], [155, 146.5], [149.5, 154], [131.5, 158.5]],
      outline: [[133.5, 151], [158, 141], [149.5, 154], [131.5, 158.5]],
      height: 0.66,
    },
  ];

  for (const pinion of rightPinions) {
    // Right wing
    fills.push(
      { d: polyPath(pinion.top), height: pinion.height, facet: 0.72 },
      { d: polyPath(pinion.bot), height: pinion.height - 0.06, facet: -0.52 },
    );
    engravings.push({ d: polyPath(pinion.outline), width: 0.65, opacity: 0.68 });

    // Mirrored Left wing
    fills.push(
      { d: polyPath(mirrorX(pinion.top)), height: pinion.height, facet: -0.52 },
      { d: polyPath(mirrorX(pinion.bot)), height: pinion.height - 0.06, facet: 0.68 },
    );
    engravings.push({ d: polyPath(mirrorX(pinion.outline)), width: 0.65, opacity: 0.68 });
  }

  // Sweeping upper wing-shoulder accent chevron lines (sleek aerodynamic ridge)
  const rightShoulderD = "M 145 103 L 195 75.5";
  const leftShoulderD = "M 95 103 L 45 75.5";
  strokes.push(
    { d: rightShoulderD, width: 1.6, height: 0.74, facet: 0.55, roundCap: true },
    { d: leftShoulderD, width: 1.6, height: 0.74, facet: -0.45, roundCap: true },
  );
  engravings.push(
    { d: rightShoulderD, width: 0.65, opacity: 0.7 },
    { d: leftShoulderD, width: 0.65, opacity: 0.7 },
  );

  // HERO CENTERPIECE: Refined Geometric Fleur-de-Lis (Raised Relief 0.96 - 1.0)
  // 1. Central Spear Petal (split cleanly along vertical ridge x = 120)
  const centerLeftD =
    "M 120 40 C 115.5 55 107 72 108.5 96 C 109.5 113 113.5 126 114.5 139 L 120 139 Z";
  const centerRightD =
    "M 120 40 C 124.5 55 133 72 131.5 96 C 130.5 113 126.5 126 125.5 139 L 120 139 Z";
  fills.push(
    { d: centerLeftD, height: 1.0, facet: 0.88 },
    { d: centerRightD, height: 0.94, facet: -0.82 },
  );
  engravings.push(
    {
      d: "M 120 40 C 115.5 55 107 72 108.5 96 C 109.5 113 113.5 126 114.5 139 L 125.5 139 C 126.5 126 130.5 113 131.5 96 C 133 72 124.5 55 120 40 Z",
      width: 0.78,
      opacity: 0.85,
    },
    { d: "M 120 42 L 120 139", width: 0.7, opacity: 0.78 },
  );

  // 2. Two Mirrored Architectural Lateral Petals (poised sweeping scrolls)
  const rightPetalD =
    "M 126.5 138 C 127 118 134 94 146.5 85 C 154 79.5 162.5 82.5 162 91 C 161.5 97.5 156 102 150.5 100.5 C 153 96.5 152.5 92 148 93 C 141.5 94.5 137.5 111 135 138 Z";
  const leftPetalD =
    "M 113.5 138 C 113 118 106 94 93.5 85 C 86 79.5 77.5 82.5 78 91 C 78.5 97.5 84 102 89.5 100.5 C 87 96.5 87.5 92 92 93 C 98.5 94.5 102.5 111 105 138 Z";
  fills.push(
    { d: rightPetalD, height: 0.94, facet: 0.62 },
    { d: leftPetalD, height: 0.94, facet: -0.58 },
  );
  engravings.push(
    { d: rightPetalD, width: 0.72, opacity: 0.8 },
    { d: leftPetalD, width: 0.72, opacity: 0.8 },
  );

  // 3. Architectural Horizontal Heraldic Collar Bar (y = 138.5 .. 146.5)
  fills.push(
    { d: polyPath([[100, 138.5], [140, 138.5], [142, 142.5], [98, 142.5]]), height: 1.0, facet: 0.78 },
    { d: polyPath([[98, 142.5], [142, 142.5], [140, 146.5], [100, 146.5]]), height: 0.94, facet: -0.55 },
  );
  engravings.push(
    { d: polyPath([[100, 138.5], [140, 138.5], [142, 142.5], [140, 146.5], [100, 146.5], [98, 142.5]]), width: 0.72, opacity: 0.84 },
    { d: "M 99 142.5 L 141 142.5", width: 0.6, opacity: 0.7 },
  );

  // 4. Lower Faceted Diamond Finial + Symmetric Micro-Scroll Tails
  fills.push(
    { d: polyPath([[120, 147], [113.5, 162], [120, 190]]), height: 0.98, facet: 0.84 },
    { d: polyPath([[120, 147], [126.5, 162], [120, 190]]), height: 0.92, facet: -0.78 },
  );
  const rightTailD =
    "M 127 147.5 C 129 158 134 167 142 171 C 136 172.5 130.5 168 126.5 159 Z";
  const leftTailD =
    "M 113 147.5 C 111 158 106 167 98 171 C 104 172.5 109.5 168 113.5 159 Z";
  fills.push(
    { d: rightTailD, height: 0.86, facet: 0.45 },
    { d: leftTailD, height: 0.86, facet: -0.45 },
  );
  engravings.push(
    { d: polyPath([[120, 147], [126.5, 162], [120, 190], [113.5, 162]]), width: 0.75, opacity: 0.84 },
    { d: "M 120 147 L 120 189", width: 0.65, opacity: 0.76 },
  );

  return { fills, strokes, engravings };
}

/* ============================================================================
   CREST 4: President's Volunteer Service Award
   Ceremonial radiant sunburst medallion with crisp concentric rings
   ============================================================================ */

function buildSunburstGeometry(): CrestGeometry {
  const fills: FillPrimitive[] = [];
  const strokes: StrokePrimitive[] = [];
  const engravings: EngravingPrimitive[] = [];

  // Crisp Sovereign Concentric Medallion Rings
  strokes.push(
    { d: circlePath(CX, CY, 95), width: 2.8, height: 0.52, facet: 0.24 },
    { d: circlePath(CX, CY, 90), width: 1.0, height: 0.38, facet: -0.16 },
    { d: circlePath(CX, CY, 58), width: 1.0, height: 0.35, facet: 0.1 },
    { d: circlePath(CX, CY, 34.5), width: 2.5, height: 0.86, facet: 0.35 },
    { d: circlePath(CX, CY, 28.5), width: 1.1, height: 0.72, facet: -0.25 },
  );
  engravings.push(
    { d: circlePath(CX, CY, 96.3), width: 0.75, opacity: 0.76 },
    { d: circlePath(CX, CY, 90), width: 0.6, opacity: 0.5 },
    { d: circlePath(CX, CY, 58), width: 0.6, opacity: 0.42 },
    { d: circlePath(CX, CY, 35.8), width: 0.75, opacity: 0.8 },
    { d: circlePath(CX, CY, 28.5), width: 0.65, opacity: 0.68 },
  );

  // 48 Minted Coin Reeding Ticks nestled inside outer sovereign bezel
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI * 2) / 48;
    const [x1, y1] = polar(CX, CY, 85.4, a);
    const [x2, y2] = polar(CX, CY, 88.6, a);
    engravings.push({
      d: `M ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)}`,
      width: i % 3 === 0 ? 0.85 : 0.55,
      opacity: i % 3 === 0 ? 0.68 : 0.4,
    });
  }

  // 16 Secondary Interstitial Needle Rays (offset 11.25deg)
  const RAY_COUNT = 16;
  for (let i = 0; i < RAY_COUNT; i++) {
    const a = ((i + 0.5) * Math.PI * 2) / RAY_COUNT - Math.PI / 2;
    const tip = polar(CX, CY, 65.5, a);
    const baseL = polar(CX, CY, 36.2, a - 0.042);
    const baseR = polar(CX, CY, 36.2, a + 0.042);
    const baseMid = polar(CX, CY, 36.2, a);

    fills.push(
      { d: polyPath([baseMid, tip, baseL]), height: 0.68, facet: 0.6 },
      { d: polyPath([baseMid, tip, baseR]), height: 0.62, facet: -0.58 },
    );
    engravings.push({
      d: `M ${f(baseMid[0])} ${f(baseMid[1])} L ${f(tip[0])} ${f(tip[1])}`,
      width: 0.55,
      opacity: 0.55,
    });
  }

  // 16 Primary Faceted Ceremonial Sunburst Rays (every 22.5deg)
  for (let i = 0; i < RAY_COUNT; i++) {
    const a = (i * Math.PI * 2) / RAY_COUNT - Math.PI / 2;
    const isMajor = i % 2 === 0;
    const outerR = isMajor ? 83.2 : 76.5;
    const shoulderR = 45.5;
    const shoulderSpread = isMajor ? 0.095 : 0.08;

    const tip = polar(CX, CY, outerR, a);
    const baseMid = polar(CX, CY, 36.2, a);
    const shL = polar(CX, CY, shoulderR, a - shoulderSpread);
    const shR = polar(CX, CY, shoulderR, a + shoulderSpread);
    const baseL = polar(CX, CY, 36.2, a - 0.068);
    const baseR = polar(CX, CY, 36.2, a + 0.068);

    fills.push(
      {
        d: polyPath([baseMid, tip, shL, baseL]),
        height: isMajor ? 0.88 : 0.8,
        facet: 0.82,
      },
      {
        d: polyPath([baseMid, tip, shR, baseR]),
        height: isMajor ? 0.8 : 0.72,
        facet: -0.78,
      },
    );
    engravings.push(
      { d: `M ${f(baseMid[0])} ${f(baseMid[1])} L ${f(tip[0])} ${f(tip[1])}`, width: 0.7, opacity: 0.74 },
      { d: `M ${f(shL[0])} ${f(shL[1])} L ${f(tip[0])} ${f(tip[1])} L ${f(shR[0])} ${f(shR[1])}`, width: 0.58, opacity: 0.55 },
    );
  }

  // Central Burnished Proof-Coin Solar Field (deeper satin recess behind raised sovereign star)
  fills.push({
    d: circlePath(CX, CY, 27.2),
    height: 0.34,
    facet: -0.62,
  });

  // Central Ceremonial 5-Point Faceted Presidential Star (10 bevel planes, raised relief 1.0)
  const STAR_OUTER = 22.8;
  const STAR_INNER = 9.2;
  const starOutline: [number, number][] = [];
  for (let i = 0; i < 5; i++) {
    const aTip = (i * 72 - 90) * (Math.PI / 180);
    const aPrev = ((i * 72 - 126) * Math.PI) / 180;
    const aNext = ((i * 72 - 54) * Math.PI) / 180;

    const tip = polar(CX, CY, STAR_OUTER, aTip);
    const vPrev = polar(CX, CY, STAR_INNER, aPrev);
    const vNext = polar(CX, CY, STAR_INNER, aNext);

    starOutline.push(tip, vNext);

    fills.push(
      { d: polyPath([[CX, CY], tip, vPrev]), height: 1.0, facet: 0.9 },
      { d: polyPath([[CX, CY], tip, vNext]), height: 0.9, facet: -0.85 },
    );
    engravings.push({
      d: `M ${f(CX)} ${f(CY)} L ${f(tip[0])} ${f(tip[1])}`,
      width: 0.75,
      opacity: 0.82,
    });
  }
  engravings.push({
    d: polyPath(starOutline),
    width: 0.75,
    opacity: 0.82,
  });

  return { fills, strokes, engravings };
}

function buildCrestGeometry(id: CrestId): CrestGeometry {
  switch (id) {
    case "laurel":
      return buildLaurelGeometry();
    case "prism":
      return buildPrismGeometry();
    case "eagle":
      return buildEagleGeometry();
    case "sunburst":
      return buildSunburstGeometry();
  }
}

/* ============================================================================
   MULTI-CHANNEL RELIEF TEXTURE SYNTHESIZER
   Packs synchronous Path2D geometry into 512x512 RGBA for WebGL MetallicPaint:
     R = crisp anti-aliased silhouette mask
     G = smooth sculptural 3D bevel relief heightfield
     B = directional facet plane bias
   ============================================================================ */

function synthesizeCrestTexture(geometry: CrestGeometry): Uint8Array {
  const size = TEXTURE_SIZE;
  const scale = size / VIEWBOX_SIZE;

  const makeCanvas = () => {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    return c;
  };

  const maskCanvas = makeCanvas();
  const maskCtx = maskCanvas.getContext("2d");

  const crispHeightCanvas = makeCanvas();
  const crispHeightCtx = crispHeightCanvas.getContext("2d");

  const bevelHeightCanvas = makeCanvas();
  const bevelHeightCtx = bevelHeightCanvas.getContext("2d");

  const facetCanvas = makeCanvas();
  const facetCtx = facetCanvas.getContext("2d");

  const packed = new Uint8Array(size * size * 4);
  if (!maskCtx || !crispHeightCtx || !bevelHeightCtx || !facetCtx) {
    return packed;
  }

  // Neutral foundations
  crispHeightCtx.fillStyle = "#000000";
  crispHeightCtx.fillRect(0, 0, size, size);

  facetCtx.fillStyle = "#808080";
  facetCtx.fillRect(0, 0, size, size);

  maskCtx.scale(scale, scale);
  crispHeightCtx.scale(scale, scale);
  facetCtx.scale(scale, scale);

  // Draw strokes first (background structural rings/stems), then layered fills
  for (const s of geometry.strokes) {
    const p = new Path2D(s.d);
    const cap: CanvasLineCap = s.roundCap ? "round" : "butt";

    maskCtx.strokeStyle = "#FFFFFF";
    maskCtx.lineWidth = s.width;
    maskCtx.lineCap = cap;
    maskCtx.lineJoin = "miter";
    maskCtx.stroke(p);

    const hByte = Math.max(0, Math.min(255, Math.round(s.height * 255)));
    crispHeightCtx.strokeStyle = `rgb(${hByte},${hByte},${hByte})`;
    crispHeightCtx.lineWidth = s.width;
    crispHeightCtx.lineCap = cap;
    crispHeightCtx.lineJoin = "miter";
    crispHeightCtx.stroke(p);

    const fByte = Math.max(0, Math.min(255, Math.round((s.facet * 0.5 + 0.5) * 255)));
    facetCtx.strokeStyle = `rgb(${fByte},${fByte},${fByte})`;
    facetCtx.lineWidth = s.width;
    facetCtx.lineCap = cap;
    facetCtx.lineJoin = "miter";
    facetCtx.stroke(p);
  }

  for (const prim of geometry.fills) {
    const p = new Path2D(prim.d);

    maskCtx.fillStyle = "#FFFFFF";
    maskCtx.fill(p);

    const hByte = Math.max(0, Math.min(255, Math.round(prim.height * 255)));
    crispHeightCtx.fillStyle = `rgb(${hByte},${hByte},${hByte})`;
    crispHeightCtx.fill(p);

    const fByte = Math.max(0, Math.min(255, Math.round((prim.facet * 0.5 + 0.5) * 255)));
    facetCtx.fillStyle = `rgb(${fByte},${fByte},${fByte})`;
    facetCtx.fill(p);
  }

  // Smooth bevel height pass: blurs crisp relief over black so every silhouette edge
  // ramps smoothly into a cylindrical machined gold/platinum bevel
  bevelHeightCtx.fillStyle = "#000000";
  bevelHeightCtx.fillRect(0, 0, size, size);
  bevelHeightCtx.filter = "blur(3.2px)";
  bevelHeightCtx.drawImage(crispHeightCanvas, 0, 0);
  bevelHeightCtx.filter = "none";

  const maskData = maskCtx.getImageData(0, 0, size, size).data;
  const crispHData = crispHeightCtx.getImageData(0, 0, size, size).data;
  const bevelHData = bevelHeightCtx.getImageData(0, 0, size, size).data;
  const facetData = facetCtx.getImageData(0, 0, size, size).data;

  const totalPixels = size * size;
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const alpha = maskData[idx + 3];
    const hBlended = Math.round(bevelHData[idx] * 0.64 + crispHData[idx] * 0.36);
    packed[idx] = alpha;
    packed[idx + 1] = hBlended;
    packed[idx + 2] = facetData[idx];
    packed[idx + 3] = 255;
  }

  return packed;
}

/* ============================================================================
   WEBGL METALLIC-PAINT LIQUID SHADER (ReactBits MetallicPaint Inspired)
   ============================================================================ */

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_tex;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_hover;
uniform float u_phase;
uniform vec3 u_deep;
uniform vec3 u_mid;
uniform vec3 u_light;
uniform vec3 u_spec;

// Smooth 2D rotation matrix for liquid-metal domain warping
mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// Organic swirling liquid-metal reflection field (MetallicPaint inspired)
float liquidMetalField(vec2 uv, vec2 normalXY, vec2 ptr, float t, float hover) {
  vec2 p = (uv - 0.5) * 3.1;

  // Bend liquid reflection bands physically around beveled normal edges
  p += normalXY * (0.48 + 0.28 * hover);

  // Subtle pointer-reactive light tilt across the molten surface
  p -= ptr * (0.34 + 0.42 * hover);

  // Stage 1: silky fluid domain warp
  vec2 q = p;
  q += 0.36 * vec2(
    sin(p.y * 1.9 + t * 0.65 + u_phase),
    cos(p.x * 1.8 - t * 0.52 + u_phase * 0.7)
  );
  q = rot2(0.42 + ptr.x * 0.32) * q;

  // Stage 2: secondary harmonic ripple creating liquid-mercury ridges
  vec2 r = q + 0.26 * vec2(
    sin(q.y * 2.7 - t * 0.8 + ptr.y * 1.6),
    cos(q.x * 2.5 + t * 0.62 - ptr.x * 1.5)
  );

  // Studio softbox diagonal reflection stripes
  float diag = dot(r, normalize(vec2(0.84, 0.54)));
  float primary = 0.5 + 0.5 * sin(diag * 3.8 + sin(r.y * 2.1 - t * 0.4) * 1.15);
  float secondary = 0.5 + 0.5 * cos(dot(r, normalize(vec2(-0.48, 0.88))) * 5.2 - t * 0.5);

  // Sharpen reflection valleys vs bright softbox bands (authentic brushed/liquid metal contrast)
  float band = mix(primary, secondary, 0.32);
  return smoothstep(0.10, 0.92, band);
}

vec3 gradeMetal(float v, vec3 deepC, vec3 midC, vec3 lightC, vec3 specC) {
  vec3 c1 = mix(deepC, midC, smoothstep(0.0, 0.38, v));
  vec3 c2 = mix(c1, lightC, smoothstep(0.36, 0.76, v));
  return mix(c2, specC, smoothstep(0.75, 1.0, v));
}

void main() {
  vec4 center = texture2D(u_tex, v_uv);
  float alpha = center.r;
  if (alpha < 0.008) {
    discard;
  }

  float height = center.g;
  float facet = (center.b - 0.5) * 2.0;

  // Multi-radius Sobel relief gradient for crisp 3D beveled edge normals
  float px1 = 1.6 / 512.0;
  float px2 = 4.2 / 512.0;

  float hL1 = texture2D(u_tex, v_uv + vec2(-px1, 0.0)).g;
  float hR1 = texture2D(u_tex, v_uv + vec2(px1, 0.0)).g;
  float hU1 = texture2D(u_tex, v_uv + vec2(0.0, -px1)).g;
  float hD1 = texture2D(u_tex, v_uv + vec2(0.0, px1)).g;

  float hL2 = texture2D(u_tex, v_uv + vec2(-px2, 0.0)).g;
  float hR2 = texture2D(u_tex, v_uv + vec2(px2, 0.0)).g;
  float hU2 = texture2D(u_tex, v_uv + vec2(0.0, -px2)).g;
  float hD2 = texture2D(u_tex, v_uv + vec2(0.0, px2)).g;

  float gx = (hR1 - hL1) * 0.58 + (hR2 - hL2) * 0.42;
  float gy = (hD1 - hU1) * 0.58 + (hD2 - hU2) * 0.42;

  // Combine carved bevel gradient with directional milled facet slope
  vec3 N = normalize(vec3(
    -gx * 4.4 + facet * 0.50,
    -gy * 4.4 - facet * 0.22,
    1.0
  ));

  // Dynamic overhead museum gallery light steered smoothly by pointer
  vec2 restLight = vec2(
    -0.44 + 0.14 * sin(u_time * 0.42 + u_phase),
    -0.52 + 0.10 * cos(u_time * 0.34 + u_phase)
  );
  vec2 activeLight = mix(restLight, u_pointer * 1.15, u_hover);
  vec3 L = normalize(vec3(activeLight.x, activeLight.y, 0.88));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  // Diffuse sculptural relief + counter-edge shadow depth
  float ndl = max(dot(N, L), 0.0);
  float backShade = max(dot(N, normalize(vec3(-L.x, -L.y, 0.25))), 0.0);

  // Tight Blinn-Phong specular glint on beveled rims and prism ridges
  float rimSpec = pow(max(dot(N, H), 0.0), mix(24.0, 42.0, u_hover));

  // Liquid-metal swirling studio reflection field (sculptural dark/bright ribbons)
  float liquid = liquidMetalField(v_uv, N.xy, activeLight, u_time, u_hover);

  // Directional pointer-reactive specular light sweep blade gliding crisply across crest
  vec2 localPos = (v_uv - 0.5) * 2.0;
  vec2 sweepDir = normalize(vec2(0.76 + activeLight.x * 0.25, 0.65 - activeLight.y * 0.22));
  float sweepCoord = dot(localPos - activeLight * 0.72, sweepDir);
  // Warped by normal so the blade hugs the sculpted relief like molten bullion
  float warpedSweep = sweepCoord + dot(N.xy, sweepDir) * 0.28;
  float sweepBlade = exp(-warpedSweep * warpedSweep * mix(9.5, 16.5, u_hover));
  float fineGlint = exp(-warpedSweep * warpedSweep * 48.0) * (0.20 + 0.44 * u_hover);
  // Flanking dark studio reflection trough right beside the bright blade (authentic liquid chrome!)
  float darkTrough = exp(-pow(warpedSweep + 0.28, 2.0) * 14.0) * (0.14 + 0.16 * u_hover);

  // Subtle brushed-metal directional micro-anisotropy
  float brush = sin(dot(v_uv * 220.0, normalize(vec2(0.86, 0.51))) + N.x * 8.0) * 0.022;

  // Compose high-contrast sculptural metallic luminance (never washing out on light alabaster)
  float baseTone = 0.18 + height * 0.19 + facet * 0.18;
  float litTone = baseTone
    + ndl * 0.20
    - backShade * 0.18
    + (liquid - 0.50) * mix(0.40, 0.56, u_hover)
    + sweepBlade * mix(0.18, 0.36, u_hover)
    - darkTrough
    + rimSpec * mix(0.24, 0.44, u_hover)
    + fineGlint
    + brush;

  // Crisp bevel perimeter chamfer (darkens shadow side & catches crisp rim on lit side)
  float edgeSlope = clamp(length(vec2(gx, gy)) * 5.2, 0.0, 1.0);
  litTone += edgeSlope * (0.12 * ndl - 0.16 * backShade);

  // Soft S-curve highlight shoulder so specular stays razor-focused without blowing out faces
  float v = clamp(litTone, 0.04, 0.98);
  vec3 color = gradeMetal(v, u_deep, u_mid, u_light, u_spec);

  // Whisper-subtle warm prismatic sheen ONLY along the sharpest molten highlight ridge
  float peakGlow = smoothstep(0.86, 0.99, v) * u_hover;
  color += vec3(0.05, 0.038, 0.018) * peakGlow * (0.5 + 0.5 * sin(warpedSweep * 10.0));

  // Subtle burnished perimeter micro-definition so luminous platinum/gold edges stay crisp on #FAF9F5
  float silhouetteEdge = 1.0 - smoothstep(0.45, 0.96, alpha);
  color = mix(color, u_deep * 1.15, silhouetteEdge * 0.28);

  color = clamp(color, 0.0, 1.0);

  // Premultiplied alpha output for zero dark haloing on light paper
  gl_FragColor = vec4(color * alpha, alpha);
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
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

/* ============================================================================
   INTERACTIVE CEREMONIAL CREST PEDESTAL
   WebGL Liquid-Metal Pass + Synchronized Pointer-Reactive Engraved SVG
   ============================================================================ */

interface CrestPedestalProps {
  award: ProtoAward;
  crestId: CrestId;
}

function CrestPedestal({ award, crestId }: CrestPedestalProps) {
  const alloy = METAL_ALLOYS[crestId];
  const geometry = useMemo(() => buildCrestGeometry(crestId), [crestId]);

  const cardRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const tiltWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const engravingGradRef = useRef<SVGLinearGradientElement | null>(null);
  const fallbackGradRef = useRef<SVGLinearGradientElement | null>(null);

  const [webglReady, setWebglReady] = useState(false);
  const [isEngaged, setIsEngaged] = useState(false);

  // Live pointer & spring motion state (zero React re-renders per mouse move)
  const motionRef = useRef({
    targetX: -0.35,
    targetY: -0.42,
    curX: -0.35,
    curY: -0.42,
    targetHover: 0,
    curHover: 0,
    inView: true,
    reducedMotion: false,
  });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    motionRef.current.reducedMotion = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      motionRef.current.reducedMotion = e.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stageEl = stageRef.current;
    if (!canvas || !stageEl) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backing = Math.round(256 * dpr);
    canvas.width = backing;
    canvas.height = backing;

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });

    let program: WebGLProgram | null = null;
    let vertShader: WebGLShader | null = null;
    let fragShader: WebGLShader | null = null;
    let buffer: WebGLBuffer | null = null;
    let texture: WebGLTexture | null = null;

    let uTime: WebGLUniformLocation | null = null;
    let uPointer: WebGLUniformLocation | null = null;
    let uHover: WebGLUniformLocation | null = null;

    let glActive = false;

    if (gl && !gl.isContextLost()) {
      vertShader = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      fragShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);

      if (vertShader && fragShader) {
        program = gl.createProgram();
        if (program) {
          gl.attachShader(program, vertShader);
          gl.attachShader(program, fragShader);
          gl.linkProgram(program);

          if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.useProgram(program);

            buffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
              gl.STATIC_DRAW,
            );

            const aPos = gl.getAttribLocation(program, "a_pos");
            gl.enableVertexAttribArray(aPos);
            gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

            const packed = synthesizeCrestTexture(geometry);
            texture = gl.createTexture();
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGBA,
              TEXTURE_SIZE,
              TEXTURE_SIZE,
              0,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              packed,
            );

            gl.uniform1i(gl.getUniformLocation(program, "u_tex"), 0);
            gl.uniform1f(gl.getUniformLocation(program, "u_phase"), alloy.phase);
            gl.uniform3fv(gl.getUniformLocation(program, "u_deep"), alloy.deep);
            gl.uniform3fv(gl.getUniformLocation(program, "u_mid"), alloy.mid);
            gl.uniform3fv(gl.getUniformLocation(program, "u_light"), alloy.light);
            gl.uniform3fv(gl.getUniformLocation(program, "u_spec"), alloy.spec);

            uTime = gl.getUniformLocation(program, "u_time");
            uPointer = gl.getUniformLocation(program, "u_pointer");
            uHover = gl.getUniformLocation(program, "u_hover");

            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);

            glActive = true;
          }
        }
      }
    }

    const readyRaf = requestAnimationFrame(() => {
      setWebglReady(glActive);
    });

    let rafId = 0;
    const startTs = performance.now();
    let lastTs = startTs;

    const updateVisuals = (now: number) => {
      const m = motionRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      // Exponential spring smoothing (silky 120fps inertia)
      const smoothPos = m.reducedMotion ? 1 : 1 - Math.exp(-9.5 * dt);
      const smoothHover = m.reducedMotion ? 1 : 1 - Math.exp(-8.0 * dt);

      m.curX += (m.targetX - m.curX) * smoothPos;
      m.curY += (m.targetY - m.curY) * smoothPos;
      m.curHover += (m.targetHover - m.curHover) * smoothHover;

      const elapsed = m.reducedMotion ? 0.65 : (now - startTs) / 1000;

      // 1. Render GPU Liquid-Metal Shader Frame
      if (gl && glActive && !gl.isContextLost()) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(uTime, elapsed);
        gl.uniform2f(uPointer, m.curX, m.curY);
        gl.uniform1f(uHover, m.curHover);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // 2. Steer Synchronized SVG Specular Engraving Gradient
      const driftX = m.reducedMotion ? -0.2 : Math.sin(elapsed * 0.45 + alloy.phase) * 0.16;
      const driftY = m.reducedMotion ? -0.25 : Math.cos(elapsed * 0.38 + alloy.phase) * 0.14;
      const gx = driftX * (1 - m.curHover) + m.curX * m.curHover;
      const gy = driftY * (1 - m.curHover) + m.curY * m.curHover;

      const x1Pct = `${(18 + gx * 36).toFixed(1)}%`;
      const y1Pct = `${(14 + gy * 36).toFixed(1)}%`;
      const x2Pct = `${(84 + gx * 34).toFixed(1)}%`;
      const y2Pct = `${(88 + gy * 34).toFixed(1)}%`;

      if (engravingGradRef.current) {
        engravingGradRef.current.setAttribute("x1", x1Pct);
        engravingGradRef.current.setAttribute("y1", y1Pct);
        engravingGradRef.current.setAttribute("x2", x2Pct);
        engravingGradRef.current.setAttribute("y2", y2Pct);
      }
      if (fallbackGradRef.current) {
        fallbackGradRef.current.setAttribute("x1", x1Pct);
        fallbackGradRef.current.setAttribute("y1", y1Pct);
        fallbackGradRef.current.setAttribute("x2", x2Pct);
        fallbackGradRef.current.setAttribute("y2", y2Pct);
      }

      // 3. Subtle Magnetic Scale & Sculptural Micro-Tilt on Hover
      if (tiltWrapRef.current) {
        if (m.reducedMotion) {
          tiltWrapRef.current.style.transform =
            m.curHover > 0.5 ? "scale(1.02)" : "scale(1)";
        } else {
          const rotY = m.curX * 6.5 * m.curHover;
          const rotX = -m.curY * 6.5 * m.curHover;
          const tx = m.curX * 4.0 * m.curHover;
          const ty = m.curY * 3.5 * m.curHover - 2.5 * m.curHover;
          const sc = 1 + 0.042 * m.curHover;
          tiltWrapRef.current.style.transform = `perspective(720px) translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) scale(${sc.toFixed(4)})`;
        }
      }

      // 4. Opposite-vector Museum Contact Shadow Shift
      if (shadowRef.current) {
        const sx = -m.curX * 7.5 * m.curHover;
        const sy = 6 + (-m.curY * 5.0 + 4.5) * m.curHover;
        const shadowScale = 1 + 0.05 * m.curHover;
        shadowRef.current.style.transform = `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0) scale(${shadowScale.toFixed(3)})`;
        shadowRef.current.style.opacity = (0.14 + 0.1 * m.curHover).toFixed(3);
      }

      // 5. Soft Ambient Specular Pin-Spot Reflection on Alabaster Plinth
      if (haloRef.current) {
        const hx = 50 + m.curX * 34;
        const hy = 50 + m.curY * 34;
        haloRef.current.style.background = `radial-gradient(62% 62% at ${hx.toFixed(1)}% ${hy.toFixed(1)}%, ${alloy.plinthGlow} 0%, rgba(250, 249, 245, 0) 74%)`;
        haloRef.current.style.opacity = (0.28 + 0.72 * m.curHover).toFixed(3);
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!motionRef.current.inView) return;
      updateVisuals(now);
      if (!motionRef.current.reducedMotion || motionRef.current.curHover > 0.002) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const wake = () => {
      if (!rafId && motionRef.current.inView) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    // Draw initial frame synchronously
    updateVisuals(performance.now());

    const io = new IntersectionObserver(
      (entries) => {
        const intersecting = Boolean(entries[0]?.isIntersecting);
        motionRef.current.inView = intersecting;
        if (intersecting) {
          wake();
        } else if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { rootMargin: "120px 0px" },
    );
    io.observe(stageEl);

    wake();

    return () => {
      cancelAnimationFrame(readyRaf);
      if (rafId) cancelAnimationFrame(rafId);
      io.disconnect();
      if (gl && !gl.isContextLost()) {
        if (texture) gl.deleteTexture(texture);
        if (buffer) gl.deleteBuffer(buffer);
        if (vertShader) gl.deleteShader(vertShader);
        if (fragShader) gl.deleteShader(fragShader);
        if (program) gl.deleteProgram(program);
      }
    };
  }, [alloy, geometry]);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = stageRef.current ?? cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    motionRef.current.targetX = Math.max(-1, Math.min(1, nx));
    motionRef.current.targetY = Math.max(-1, Math.min(1, ny));
    motionRef.current.targetHover = 1;
    if (!isEngaged) setIsEngaged(true);
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    handlePointerMove(e);
    setIsEngaged(true);
  };

  const handlePointerLeave = () => {
    motionRef.current.targetX = -0.35;
    motionRef.current.targetY = -0.42;
    motionRef.current.targetHover = 0;
    setIsEngaged(false);
  };

  const handleFocus = () => {
    motionRef.current.targetX = 0.22;
    motionRef.current.targetY = -0.28;
    motionRef.current.targetHover = 1;
    setIsEngaged(true);
  };

  const handleBlur = () => {
    handlePointerLeave();
  };

  const engravingGradId = `crest-engrave-${crestId}`;
  const fallbackGradId = `crest-fallback-${crestId}`;

  return (
    <article
      ref={cardRef}
      tabIndex={0}
      aria-label={`${award.title}, ${award.issuer}, ${award.year}`}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className="group relative flex flex-col items-center text-center outline-none focus-visible:ring-1 focus-visible:ring-[#111215]/40 focus-visible:ring-offset-8 focus-visible:ring-offset-[#FAF9F5]"
    >
      {/* Architectural Alabaster Pedestal Plinth */}
      <div
        ref={stageRef}
        className={`relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-[2px] border transition-[border-color,box-shadow,transform,background-color] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEngaged
            ? "-translate-y-[3px] border-[#111215]/[0.20] bg-[#F8F6F0] shadow-[0_20px_42px_-20px_rgba(17,18,21,0.16),0_2px_8px_rgba(17,18,21,0.045)]"
            : "translate-y-0 border-[#111215]/[0.085] bg-[#F4F2EC]/70 shadow-[0_1px_2px_rgba(17,18,21,0.025)]"
        }`}
      >
        {/* Top metallic hairline highlight along pedestal edge */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-px transition-opacity duration-500 ${
            isEngaged ? "opacity-100" : "opacity-35"
          }`}
          style={{
            background:
              "linear-gradient(90deg, transparent 6%, rgba(17,18,21,0.22) 50%, transparent 94%)",
          }}
        />

        {/* Quiet gallery pin-spot ambient reflection on the alabaster plinth */}
        <div
          ref={haloRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            opacity: 0.28,
            background: `radial-gradient(62% 62% at 38% 36%, ${alloy.plinthGlow} 0%, rgba(250, 249, 245, 0) 74%)`,
          }}
        />

        {/* Subtle circular vitrine plinth well engraving */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute h-[76%] w-[76%] rounded-full border transition-colors duration-500 ${
            isEngaged ? "border-[#111215]/[0.07]" : "border-[#111215]/[0.035]"
          }`}
        />

        {/* Floating sculptural contact shadow beneath the minted crest */}
        <div
          ref={shadowRef}
          aria-hidden="true"
          className="pointer-events-none absolute h-[58%] w-[58%] rounded-full will-change-transform"
          style={{
            background:
              "radial-gradient(50% 50% at 50% 50%, rgba(17, 18, 21, 0.34) 0%, rgba(17, 18, 21, 0.08) 54%, rgba(17, 18, 21, 0) 76%)",
            filter: "blur(10px)",
            opacity: 0.14,
            transform: "translate3d(0px, 6px, 0)",
          }}
        />

        {/* Sculptural Liquid-Metal Crest Assembly (WebGL Shader + Synchronized Engraved SVG) */}
        <div
          ref={tiltWrapRef}
          className="relative z-10 aspect-square w-[82%] max-w-[224px] will-change-transform"
        >
          {/* GPU Liquid-Metal MetallicPaint WebGL Surface */}
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />

          {/* Synchronized Ultra-Sharp Vector Specular Engraving Layer (and Full Fallback if no WebGL) */}
          <svg
            viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
            role="img"
            aria-label={`${award.title} ceremonial crest`}
            className="pointer-events-none relative z-10 h-full w-full overflow-visible"
          >
            <defs>
              <linearGradient
                ref={engravingGradRef}
                id={engravingGradId}
                x1="12%"
                y1="10%"
                x2="86%"
                y2="90%"
              >
                <stop offset="0%" stopColor={alloy.engravingStops[0]} />
                <stop offset="38%" stopColor={alloy.engravingStops[1]} />
                <stop offset="56%" stopColor={alloy.engravingStops[2]} />
                <stop offset="100%" stopColor={alloy.engravingStops[3]} />
              </linearGradient>

              <linearGradient
                ref={fallbackGradRef}
                id={fallbackGradId}
                x1="12%"
                y1="10%"
                x2="86%"
                y2="90%"
              >
                <stop offset="0%" stopColor={alloy.fallbackStops[0]} />
                <stop offset="42%" stopColor={alloy.fallbackStops[1]} />
                <stop offset="62%" stopColor={alloy.fallbackStops[2]} />
                <stop offset="100%" stopColor={alloy.fallbackStops[3]} />
              </linearGradient>
            </defs>

            {/* Full vector metallic fill fallback when WebGL is not initialized */}
            {!webglReady && (
              <g>
                {geometry.strokes.map((s, idx) => (
                  <path
                    key={`fs-${idx}`}
                    d={s.d}
                    fill="none"
                    stroke={`url(#${fallbackGradId})`}
                    strokeWidth={s.width}
                    strokeLinecap={s.roundCap ? "round" : "butt"}
                  />
                ))}
                {geometry.fills.map((prim, idx) => (
                  <path
                    key={`ff-${idx}`}
                    d={prim.d}
                    fill={`url(#${fallbackGradId})`}
                    fillOpacity={0.78 + prim.facet * 0.16}
                  />
                ))}
              </g>
            )}

            {/* Razor-sharp machined specular engraving hairlines, flutes, ticks & reeding */}
            <g>
              {geometry.engravings.map((eng, idx) => (
                <path
                  key={`eng-${idx}`}
                  d={eng.d}
                  fill="none"
                  stroke={`url(#${engravingGradId})`}
                  strokeWidth={eng.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={
                    webglReady
                      ? Math.min(1, eng.opacity * (isEngaged ? 0.92 : 0.72))
                      : eng.opacity
                  }
                />
              ))}
            </g>
          </svg>
        </div>
      </div>

      {/* Pure Museum Trophy-Room Caption: ONLY Upright Cormorant Title, Muted Issuer, Quiet Year */}
      <div className="mt-7 flex w-full max-w-[244px] flex-col items-center">
        <h3
          className="text-balance text-[22px] leading-[1.14] tracking-[-0.015em] text-[#111215] transition-colors duration-300"
          style={{
            fontFamily: FONT_CORMORANT,
            fontWeight: 500,
            fontStyle: "normal",
            fontVariantNumeric: "lining-nums",
          }}
        >
          {award.title}
        </h3>

        <p
          className="mt-2 text-[12.5px] leading-[1.4] tracking-[0.01em] text-[#5B5D65]"
          style={{ fontFamily: FONT_SANS }}
        >
          {award.issuer}
        </p>

        <span
          className="mt-2 text-[11px] leading-none tracking-[0.16em] text-[#8B8D95] tabular-nums"
          style={{ fontFamily: FONT_MONO }}
        >
          {award.year}
        </span>
      </div>
    </article>
  );
}

/* ============================================================================
   MAIN COMPONENT EXPORT — AwardsP5CrestShowcase
   ============================================================================ */

export default function AwardsP5CrestShowcase() {
  return (
    <section
      aria-label="Recognition — Ceremonial Crest Showcase"
      className="flex min-h-screen w-full flex-col justify-center bg-[#FAF9F5] text-[#111215]"
    >
      <div className="mx-auto w-full max-w-[1280px] px-6 py-24 md:px-14">
        {/* Clean upright Harvey serif heading at top-left */}
        <header className="mb-14 border-b border-[#111215]/10 pb-7 md:mb-16">
          <h2
            className="text-[clamp(2.5rem,4.5vw,3.9rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
            style={{
              fontFamily: FONT_HARVEY,
              fontWeight: 400,
              fontStyle: "normal",
            }}
          >
            Recognition
          </h2>
        </header>

        {/* Horizontal 4-Column Ceremonial Pedestal Gallery */}
        <div className="grid grid-cols-1 gap-x-7 gap-y-14 sm:grid-cols-2 lg:grid-cols-4">
          {protoAwards.map((award, idx) => (
            <CrestPedestal
              key={award.title}
              award={award}
              crestId={CREST_ORDER[idx] ?? "sunburst"}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
