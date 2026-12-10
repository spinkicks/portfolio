"use client";

import React, { useEffect, useRef, useState } from "react";
import { protoAwards, type ProtoAward } from "./studioData";
import type {
  ArenaSurfaceSource,
  AwardsArenaEngine,
  AwardsArenaWorkerIn,
  AwardsArenaWorkerOut,
  CursorMode,
  MineralPalette,
} from "./awardsArenaWorker";
import type {
  AwardsMineralWorkerIn,
  AwardsMineralWorkerOut,
  MineralWorkerSpec,
} from "./awardsMineralWorker";

const FONT_HARVEY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";

const MAX_RENDER_DPR = 1.5;
const PREWARM_MARGIN_PX = 2400;
const VIEWPORT_MARGIN_PX = 40;
const PREWARM_ROOT_MARGIN = `${PREWARM_MARGIN_PX}px 0px ${PREWARM_MARGIN_PX}px 0px`;
const VIEWPORT_ROOT_MARGIN = `${VIEWPORT_MARGIN_PX}px 0px ${VIEWPORT_MARGIN_PX}px 0px`;

const MINERAL_PALETTES: MineralPalette[] = [
  {
    // 0: 1st Place, FinTech Hackathon — Celadon Alpine Jade (Pressed Alpine Fern & Ginkgo)
    id: "celadon-jade",
    pattern: "jade",
    seed: 1047,
    stoneBase: [110, 150, 133], // Rich translucent alpine celadon-jade
    stoneDeep: [54, 90, 74], // Deep misty nephrite depth
    stoneVein: [82, 120, 103], // Flowing celadon mineral vein
    stoneHighlight: [168, 200, 185], // Silky jade translucency highlight
    sheenHex: 0xc2dfd0,
    emissiveHex: 0x1e3c2f,
    dewTintHex: 0x9ec4b3,
    clearcoat: 0.78,
    clearcoatRoughness: 0.15,
    baseRoughness: 0.3,
    inlayCenter: "#FCFBF6",
    inlayMid: "#F3F1E8",
    inlayEdge: "#DFE0D5",
    inlayWashInner: "rgba(92, 136, 115, 0.25)",
    inlayWashOuter: "rgba(92, 136, 115, 0.03)",
    inlayRingOuter: "rgba(56, 92, 76, 0.64)",
    inlayRingInner: "rgba(56, 92, 76, 0.32)",
    inkTitle: "#102019",
    inkIssuer: "#182C24",
    inkBotanicalDark: "#1A3328",
    inkBotanicalMid: "#3E6654",
    inkYear: "#244738",
    rearInk: "#11241B",
    rearHighlight: "rgba(218, 238, 228, 0.56)",
  },
  {
    // 1: Grand Prize, Synovate — Glacier Sea-Glass & River Slate (Mountain Cedar & Mist Sprig)
    id: "glacier-slate",
    pattern: "slate",
    seed: 2819,
    stoneBase: [115, 143, 163], // Deepened glacier quartz & river slate
    stoneDeep: [56, 82, 102], // River-bed indigo slate
    stoneVein: [82, 110, 132], // Stratified mountain slate
    stoneHighlight: [176, 198, 214], // Frosted glacier mist shimmer
    sheenHex: 0xc8deee,
    emissiveHex: 0x1c3142,
    dewTintHex: 0xa6c4d8,
    clearcoat: 0.74,
    clearcoatRoughness: 0.16,
    baseRoughness: 0.33,
    inlayCenter: "#FAFBFD",
    inlayMid: "#EDF1F5",
    inlayEdge: "#D7E0E7",
    inlayWashInner: "rgba(96, 130, 154, 0.25)",
    inlayWashOuter: "rgba(96, 130, 154, 0.03)",
    inlayRingOuter: "rgba(58, 87, 108, 0.62)",
    inlayRingInner: "rgba(58, 87, 108, 0.3)",
    inkTitle: "#101D27",
    inkIssuer: "#182A37",
    inkBotanicalDark: "#192C3B",
    inkBotanicalMid: "#3E5D73",
    inkYear: "#244156",
    rearInk: "#10202C",
    rearHighlight: "rgba(222, 237, 248, 0.58)",
  },
  {
    // 2: Eagle Scout — Moss Agate & Forest Pine (Pine Bough & Mountain Crest)
    id: "moss-agate",
    pattern: "agate",
    seed: 4391,
    stoneBase: [74, 108, 85], // #4A6C55 rich alpine moss agate
    stoneDeep: [38, 63, 47], // Deep pine-needle shadow banding
    stoneVein: [53, 81, 63], // Forest pine chalcedony vein
    stoneHighlight: [130, 164, 140], // Translucent pale moss-quartz band
    sheenHex: 0xa2c8ae,
    emissiveHex: 0x152c1e,
    dewTintHex: 0x8eb59c,
    clearcoat: 0.84,
    clearcoatRoughness: 0.12,
    baseRoughness: 0.26,
    inlayCenter: "#FBF9F4",
    inlayMid: "#F1EEE5",
    inlayEdge: "#DDD9CC",
    inlayWashInner: "rgba(68, 106, 81, 0.23)",
    inlayWashOuter: "rgba(68, 106, 81, 0.03)",
    inlayRingOuter: "rgba(48, 79, 59, 0.64)",
    inlayRingInner: "rgba(48, 79, 59, 0.3)",
    inkTitle: "#0D1C13",
    inkIssuer: "#162A1E",
    inkBotanicalDark: "#162A1E",
    inkBotanicalMid: "#385B45",
    inkYear: "#1F412D",
    // Luminous frosted-jade incised hallmark on dark moss agate (museum carved stone contrast!)
    rearInk: "#E6F2E9",
    rearHighlight: "rgba(15, 32, 22, 0.72)",
  },
  {
    // 3: President's Volunteer Service Award — River Travertine & Frosted Sage Quartz (Olive / Laurel Sprig)
    id: "river-travertine",
    pattern: "travertine",
    seed: 6157,
    stoneBase: [134, 142, 125], // Rich earthy river limestone & eucalyptus sage
    stoneDeep: [76, 84, 69], // Warm sedimentary moss-stone strata
    stoneVein: [104, 113, 96], // Natural river-travertine veining
    stoneHighlight: [182, 188, 174], // Frosted pale sage quartz shimmer
    sheenHex: 0xd0d8c8,
    emissiveHex: 0x263024,
    dewTintHex: 0xb2bca9,
    clearcoat: 0.68,
    clearcoatRoughness: 0.18,
    baseRoughness: 0.35,
    inlayCenter: "#FCFBF6",
    inlayMid: "#F2EFE6",
    inlayEdge: "#DFDCD0",
    inlayWashInner: "rgba(112, 124, 104, 0.25)",
    inlayWashOuter: "rgba(112, 124, 104, 0.03)",
    inlayRingOuter: "rgba(82, 95, 76, 0.62)",
    inlayRingInner: "rgba(82, 95, 76, 0.3)",
    inkTitle: "#172119",
    inkIssuer: "#212D23",
    inkBotanicalDark: "#243227",
    inkBotanicalMid: "#4F6351",
    inkYear: "#324635",
    rearInk: "#172219",
    rearHighlight: "rgba(232, 238, 226, 0.56)",
  },
];

const STONE_PALETTES: MineralPalette[] = protoAwards.map(
  (_, idx) => MINERAL_PALETTES[idx % MINERAL_PALETTES.length]
);

const STONE_MINERAL_SPECS: MineralWorkerSpec[] = STONE_PALETTES.map(
  (palette, idx) => ({
    index: idx,
    pattern: palette.pattern,
    seed: palette.seed,
    stoneBase: palette.stoneBase,
    stoneDeep: palette.stoneDeep,
    stoneVein: palette.stoneVein,
    stoneHighlight: palette.stoneHighlight,
  })
);

type ResolvedFonts = {
  harvey: string;
  cormorant: string;
  sans: string;
  mono: string;
};

type ArenaWorkerBridge = {
  worker: Worker;
  mineralWorker: Worker | null;
  terminated: boolean;
  disposeTimer: ReturnType<typeof setTimeout> | null;
  sentFrontMask: number;
  sentRearMask: number;
  lastW: number;
  lastH: number;
  lastDpr: number;
};

// WeakMap keyed by HTMLCanvasElement guarantees React StrictMode double-mount safety
// since transferControlToOffscreen() can only be invoked once per canvas element.
const arenaBridges = new WeakMap<HTMLCanvasElement, ArenaWorkerBridge>();

function cubicBezier(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number
): number {
  const mt = 1 - t;
  return (
    mt * mt * mt * p0 +
    3 * mt * mt * t * p1 +
    3 * mt * t * t * p2 +
    t * t * t * p3
  );
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

function resolveLoadedFonts(): ResolvedFonts {
  if (typeof window === "undefined") {
    return {
      harvey: "Georgia, serif",
      cormorant: "Georgia, serif",
      sans: "system-ui, sans-serif",
      mono: "ui-monospace, monospace",
    };
  }
  const style = window.getComputedStyle(document.body);
  const harvey = style.getPropertyValue("--font-harvey").trim();
  const cormorant = style.getPropertyValue("--font-cormorant").trim();
  const geistSans = style.getPropertyValue("--font-geist-sans").trim();
  const geistMono = style.getPropertyValue("--font-geist-mono").trim();

  return {
    harvey: [harvey, cormorant, "Georgia", "serif"].filter(Boolean).join(", "),
    cormorant: [cormorant, harvey, "Georgia", "serif"]
      .filter(Boolean)
      .join(", "),
    sans: [geistSans, "system-ui", "sans-serif"].filter(Boolean).join(", "),
    mono: [geistMono, "ui-monospace", "monospace"].filter(Boolean).join(", "),
  };
}

/**
 * Hand-inked pressed botanical herbarium motifs etched into the top crown of each stone.
 */
function drawBotanicalEmblem(
  ctx: CanvasRenderingContext2D,
  index: number,
  palette: MineralPalette,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Soft pressed-botanical watercolor mineral wash behind illustration
  const wash = ctx.createRadialGradient(
    0,
    -radius * 0.05,
    radius * 0.08,
    0,
    0,
    radius * 1.15
  );
  wash.addColorStop(0, palette.inlayWashInner);
  wash.addColorStop(0.72, palette.inlayWashOuter);
  wash.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
  ctx.fill();

  const inkDark = palette.inkBotanicalDark;
  const inkMid = palette.inkBotanicalMid;

  if (index === 0) {
    // Celadon Alpine Jade — Pressed Botanical Alpine Fern Frond & Broad Ginkgo Fan
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.68, radius * 0.56);
    ctx.bezierCurveTo(
      -radius * 0.24,
      radius * 0.22,
      radius * 0.12,
      -radius * 0.24,
      radius * 0.66,
      -radius * 0.52
    );
    ctx.stroke();

    // Tapering paired fern pinnae
    for (let i = 1; i <= 10; i++) {
      const t = i / 11;
      const sx = cubicBezier(
        -radius * 0.68,
        -radius * 0.24,
        radius * 0.12,
        radius * 0.66,
        t
      );
      const sy = cubicBezier(
        radius * 0.56,
        radius * 0.22,
        -radius * 0.24,
        -radius * 0.52,
        t
      );
      const nx = cubicBezier(
        -radius * 0.68,
        -radius * 0.24,
        radius * 0.12,
        radius * 0.66,
        Math.min(1, t + 0.04)
      );
      const ny = cubicBezier(
        radius * 0.56,
        radius * 0.22,
        -radius * 0.24,
        -radius * 0.52,
        Math.min(1, t + 0.04)
      );
      const ang = Math.atan2(ny - sy, nx - sx);
      const env = Math.sin(Math.pow(t, 0.78) * Math.PI);
      const len = radius * (0.34 * env + 0.08);
      const wid = len * 0.24;

      for (const side of [-1, 1]) {
        const leafAng = ang + side * 0.88;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(leafAng);
        ctx.fillStyle = side === -1 ? inkDark : inkMid;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.48, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.48, wid, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Companion slender unfurling fiddlehead / secondary fern sprig counter-curving left
    ctx.strokeStyle = inkMid;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.34, radius * 0.32);
    ctx.quadraticCurveTo(
      -radius * 0.58,
      -radius * 0.08,
      -radius * 0.46,
      -radius * 0.44
    );
    ctx.stroke();

    for (let i = 1; i <= 5; i++) {
      const t = i / 6;
      const mt = 1 - t;
      const sx =
        mt * mt * (-radius * 0.34) +
        2 * mt * t * (-radius * 0.58) +
        t * t * (-radius * 0.46);
      const sy =
        mt * mt * (radius * 0.32) +
        2 * mt * t * (-radius * 0.08) +
        t * t * (-radius * 0.44);
      const len = radius * (0.18 * Math.sin(t * Math.PI) + 0.06);
      for (const side of [-1, 1]) {
        const leafAng = -Math.PI * 0.55 + side * 0.82;
        ctx.fillStyle = inkMid;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          sx + Math.cos(leafAng - 0.2) * len * 0.55,
          sy + Math.sin(leafAng - 0.2) * len * 0.55,
          sx + Math.cos(leafAng) * len,
          sy + Math.sin(leafAng) * len
        );
        ctx.quadraticCurveTo(
          sx + Math.cos(leafAng + 0.2) * len * 0.55,
          sy + Math.sin(leafAng + 0.2) * len * 0.55,
          sx,
          sy
        );
        ctx.fill();
      }
    }
  } else if (index === 1) {
    // Glacier Sea-Glass & River Slate — Mountain Cedar / Alpine Mist Sprig
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.68, radius * 0.56);
    ctx.bezierCurveTo(
      -radius * 0.16,
      radius * 0.26,
      radius * 0.18,
      -radius * 0.14,
      radius * 0.64,
      -radius * 0.56
    );
    ctx.stroke();

    const sprays: {
      t: number;
      side: number;
      len: number;
      spread: number;
    }[] = [
      { t: 0.22, side: -1, len: 0.44, spread: 0.32 },
      { t: 0.28, side: 1, len: 0.48, spread: 0.34 },
      { t: 0.48, side: -1, len: 0.54, spread: 0.36 },
      { t: 0.54, side: 1, len: 0.52, spread: 0.35 },
      { t: 0.74, side: -1, len: 0.42, spread: 0.3 },
      { t: 0.78, side: 1, len: 0.38, spread: 0.28 },
    ];

    for (const sp of sprays) {
      const bx = cubicBezier(
        -radius * 0.68,
        -radius * 0.16,
        radius * 0.18,
        radius * 0.64,
        sp.t
      );
      const by = cubicBezier(
        radius * 0.56,
        radius * 0.26,
        -radius * 0.14,
        -radius * 0.56,
        sp.t
      );
      const baseAng = -Math.PI * 0.24 + sp.side * 0.72;
      const twigLen = radius * sp.len;

      ctx.strokeStyle = inkDark;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(
        bx + Math.cos(baseAng) * twigLen,
        by + Math.sin(baseAng) * twigLen
      );
      ctx.stroke();

      for (let k = 1; k <= 5; k++) {
        const f = k / 5.5;
        const lx = bx + Math.cos(baseAng) * twigLen * f;
        const ly = by + Math.sin(baseAng) * twigLen * f;
        const needleLen = radius * (0.22 - f * 0.08);
        for (const s of [-1, 1]) {
          const na = baseAng + s * (0.58 + sp.spread * 0.25);
          ctx.strokeStyle = k % 2 === 0 ? inkMid : inkDark;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(
            lx + Math.cos(na) * needleLen,
            ly + Math.sin(na) * needleLen
          );
          ctx.stroke();
        }
      }
    }

    // Three frosted alpine juniper dew-berries along the sprig
    const berries: [number, number, number][] = [
      [-radius * 0.16, radius * 0.06, 9.5],
      [radius * 0.14, -radius * 0.08, 8.8],
      [-radius * 0.04, -radius * 0.28, 7.6],
    ];
    for (const [bx, by, br] of berries) {
      ctx.fillStyle = inkMid;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = inkDark;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.fillStyle = "rgba(245, 250, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(bx - br * 0.28, by - br * 0.28, br * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (index === 2) {
    // Moss Agate & Forest Pine — Crisp Alpine Pine Bough & Twin Mountain Crest
    ctx.strokeStyle = inkMid;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.86, radius * 0.18);
    ctx.lineTo(-radius * 0.34, -radius * 0.46);
    ctx.lineTo(-radius * 0.04, -radius * 0.14);
    ctx.lineTo(radius * 0.28, -radius * 0.58);
    ctx.lineTo(radius * 0.86, radius * 0.18);
    ctx.stroke();

    ctx.strokeStyle = "rgba(62, 96, 75, 0.35)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(radius * 0.28, -radius * 0.58);
    ctx.lineTo(radius * 0.16, -radius * 0.08);
    ctx.moveTo(-radius * 0.34, -radius * 0.46);
    ctx.lineTo(-radius * 0.42, -radius * 0.06);
    ctx.stroke();

    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.72, radius * 0.48);
    ctx.quadraticCurveTo(0, radius * 0.26, radius * 0.74, radius * 0.44);
    ctx.stroke();

    const tufts: { x: number; y: number; baseAng: number; len: number }[] = [
      {
        x: -radius * 0.42,
        y: radius * 0.39,
        baseAng: -Math.PI * 0.64,
        len: 0.48,
      },
      {
        x: -radius * 0.12,
        y: radius * 0.34,
        baseAng: -Math.PI * 0.52,
        len: 0.56,
      },
      {
        x: radius * 0.18,
        y: radius * 0.35,
        baseAng: -Math.PI * 0.4,
        len: 0.52,
      },
      {
        x: radius * 0.46,
        y: radius * 0.4,
        baseAng: -Math.PI * 0.28,
        len: 0.44,
      },
    ];
    for (const tuft of tufts) {
      for (let n = -2; n <= 2; n++) {
        const a = tuft.baseAng + n * 0.17;
        const nLen = radius * tuft.len * (1 - Math.abs(n) * 0.08);
        ctx.strokeStyle = Math.abs(n) === 2 ? inkMid : inkDark;
        ctx.lineWidth = n === 0 ? 3.0 : 2.3;
        ctx.beginPath();
        ctx.moveTo(tuft.x, tuft.y);
        ctx.quadraticCurveTo(
          tuft.x + Math.cos(a) * nLen * 0.55,
          tuft.y + Math.sin(a) * nLen * 0.55 - 4,
          tuft.x + Math.cos(a) * nLen,
          tuft.y + Math.sin(a) * nLen
        );
        ctx.stroke();
      }
    }

    // Petite sculpted alpine pinecone nestled under center bough
    ctx.save();
    ctx.translate(0, radius * 0.52);
    ctx.fillStyle = inkDark;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(241, 238, 229, 0.72)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-7, -7);
    ctx.lineTo(7, 5);
    ctx.moveTo(7, -7);
    ctx.lineTo(-7, 5);
    ctx.moveTo(-9, 1);
    ctx.lineTo(9, 1);
    ctx.stroke();
    ctx.restore();
  } else {
    // River Travertine & Frosted Sage Quartz — Pressed Olive / Botanical Laurel Sprig
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 3.8;
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.scale(dir, 1);
      ctx.beginPath();
      ctx.moveTo(-radius * 0.18, radius * 0.66);
      ctx.bezierCurveTo(
        radius * 0.24,
        radius * 0.44,
        radius * 0.68,
        radius * 0.02,
        radius * 0.56,
        -radius * 0.52
      );
      ctx.stroke();

      const leafSpecs = [
        { t: 0.28, side: 1, len: 0.34, w: 0.11 },
        { t: 0.42, side: -1, len: 0.34, w: 0.11 },
        { t: 0.56, side: 1, len: 0.36, w: 0.115 },
        { t: 0.7, side: -1, len: 0.32, w: 0.105 },
        { t: 0.84, side: 1, len: 0.3, w: 0.095 },
        { t: 0.96, side: 0, len: 0.28, w: 0.09 },
      ];

      for (const lf of leafSpecs) {
        const lx = cubicBezier(
          -radius * 0.18,
          radius * 0.24,
          radius * 0.68,
          radius * 0.56,
          lf.t
        );
        const ly = cubicBezier(
          radius * 0.66,
          radius * 0.44,
          radius * 0.02,
          -radius * 0.52,
          lf.t
        );
        const dx =
          cubicBezier(
            -radius * 0.18,
            radius * 0.24,
            radius * 0.68,
            radius * 0.56,
            Math.min(1, lf.t + 0.03)
          ) - lx;
        const dy =
          cubicBezier(
            radius * 0.66,
            radius * 0.44,
            radius * 0.02,
            -radius * 0.52,
            Math.min(1, lf.t + 0.03)
          ) - ly;
        const stemAng = Math.atan2(dy, dx);
        const ang = stemAng + lf.side * 0.66;
        const lLen = radius * lf.len;
        const lWid = radius * lf.w;

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang);
        ctx.fillStyle = lf.side === -1 ? inkMid : inkDark;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(lLen * 0.5, -lWid, lLen, 0);
        ctx.quadraticCurveTo(lLen * 0.5, lWid, 0, 0);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "rgba(250, 249, 244, 0.68)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(lLen * 0.12, 0);
        ctx.lineTo(lLen * 0.84, 0);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    const buds: [number, number, number][] = [
      [0, -radius * 0.12, 9.5],
      [-14, radius * 0.08, 7.6],
      [14, radius * 0.08, 7.6],
    ];
    for (const [bx, by, br] of buds) {
      ctx.fillStyle = inkMid;
      ctx.beginPath();
      ctx.ellipse(bx, by, br * 0.78, br, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = inkDark;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function getCircularTitleLines(
  ctx: CanvasRenderingContext2D,
  title: string,
  maxWidth: number
): string[] {
  if (title === "1st Place, FinTech Hackathon") {
    return ["1st Place,", "FinTech", "Hackathon"];
  }
  if (title === "Grand Prize, Synovate") {
    return ["Grand Prize,", "Synovate"];
  }
  if (title === "Eagle Scout") {
    return ["Eagle", "Scout"];
  }
  if (title === "President's Volunteer Service Award") {
    return ["President\u2019s", "Volunteer", "Service Award"];
  }

  const words = title.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Supersampled 1024x1024 honed alabaster/limestone/travertine inlaid front face
 * with debossed stone groove ring, hand-inked botanical motif, and razor-crisp text.
 */
function drawStoneFrontFace(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): void {
  const size = canvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, size, size);
  ctx.save();

  // 1. Warm natural mineral-paper / honed travertine disc base
  const baseGrad = ctx.createRadialGradient(
    cx * 0.84,
    cy * 0.76,
    size * 0.05,
    cx,
    cy,
    size * 0.54
  );
  baseGrad.addColorStop(0, palette.inlayCenter);
  baseGrad.addColorStop(0.58, palette.inlayMid);
  baseGrad.addColorStop(1, palette.inlayEdge);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic stone / kozo-linen micro-fibers & natural mineral flecks
  let seed = palette.seed * 13 + 79;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.save();
  for (let i = 0; i < 650; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 0.8 + rand() * 2.1;
    ctx.fillStyle =
      i % 3 === 0
        ? "rgba(255, 255, 255, 0.24)"
        : `rgba(${palette.stoneDeep[0]}, ${palette.stoneDeep[1]}, ${palette.stoneDeep[2]}, 0.055)`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Soft overcast gallery sheen across honed stone face
  const sheen = ctx.createLinearGradient(0, 0, size, size * 0.94);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.34)");
  sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.02)");
  sheen.addColorStop(
    1,
    `rgba(${palette.stoneDeep[0]}, ${palette.stoneDeep[1]}, ${palette.stoneDeep[2]}, 0.09)`
  );
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);

  // Natural carved-stone cradle ambient occlusion shadow around outer perimeter
  const rimShade = ctx.createRadialGradient(
    cx,
    cy,
    size * 0.43,
    cx,
    cy,
    size * 0.502
  );
  rimShade.addColorStop(0, "rgba(18, 30, 24, 0)");
  rimShade.addColorStop(0.64, "rgba(18, 30, 24, 0.09)");
  rimShade.addColorStop(1, "rgba(18, 30, 24, 0.34)");
  ctx.fillStyle = rimShade;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.505, 0, Math.PI * 2);
  ctx.fill();

  // 2. Subtle debossed carved mineral groove ring (zero gold!)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(cx + 2, cy + 2, 470, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.inlayRingOuter;
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(cx, cy, 470, 0, Math.PI * 2);
  ctx.stroke();

  // Delicate inner botanical hairline ring (broken organically around top botanical crown)
  ctx.strokeStyle = palette.inlayRingInner;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.arc(cx, cy, 448, -Math.PI * 0.34, Math.PI * 1.34);
  ctx.stroke();

  // Subtle botanical dew-dots at east, south, west cardinal points
  ctx.fillStyle = palette.inlayRingOuter;
  for (const a of [0, Math.PI * 0.5, Math.PI]) {
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 459, cy + Math.sin(a) * 459, 4.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Hand-inked pressed botanical specimen emblem at top crown
  drawBotanicalEmblem(ctx, index, palette, cx, 188, 86);

  // 4. Razor-sharp upright Cormorant Serif award title fitted to circular chords
  const safeInnerR = 422;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  let fontSize = award.title.length > 22 ? 106 : 130;
  ctx.font = `700 ${fontSize}px ${fonts.cormorant}`;
  const lines = getCircularTitleLines(ctx, award.title, 760);

  const titleCenterY = lines.length === 2 ? 464 : 468;

  while (fontSize > 74) {
    ctx.font = `700 ${fontSize}px ${fonts.cormorant}`;
    const lineH = fontSize * 1.03;
    const blockH = (lines.length - 1) * lineH;
    const startY = titleCenterY - blockH / 2;

    const fitsAll = lines.every((line, li) => {
      const ly = startY + li * lineH;
      const dy = Math.abs(ly - cy);
      const chordW =
        dy < safeInnerR
          ? 2 * Math.sqrt(safeInnerR * safeInnerR - dy * dy) - 34
          : 200;
      return ctx.measureText(line).width <= chordW;
    });

    if (fitsAll) break;
    fontSize -= 2;
  }

  const lineHeight = fontSize * 1.03;
  const totalBlockH = (lines.length - 1) * lineHeight;
  const firstLineY = titleCenterY - totalBlockH / 2;

  ctx.font = `700 ${fontSize}px ${fonts.cormorant}`;
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  ctx.strokeStyle = palette.inkTitle;
  ctx.lineWidth = 4.2;
  ctx.fillStyle = palette.inkTitle;
  lines.forEach((line, li) => {
    const ly = firstLineY + li * lineHeight;
    ctx.strokeText(line, cx, ly);
    ctx.fillText(line, cx, ly);
  });

  // 5. Minimal etched botanical leaf-bud divider rule (zero gold!)
  const ruleY = 668;
  ctx.strokeStyle = palette.inlayRingOuter;
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(cx - 128, ruleY);
  ctx.lineTo(cx - 26, ruleY);
  ctx.moveTo(cx + 26, ruleY);
  ctx.lineTo(cx + 128, ruleY);
  ctx.stroke();

  ctx.fillStyle = palette.inkBotanicalMid;
  ctx.beginPath();
  ctx.moveTo(cx - 18, ruleY);
  ctx.quadraticCurveTo(cx, ruleY - 12, cx + 18, ruleY);
  ctx.quadraticCurveTo(cx, ruleY + 12, cx - 18, ruleY);
  ctx.closePath();
  ctx.fill();

  // 6. Crisp high-contrast Issuer engraving
  const issuerY = 742;
  const issuerDy = Math.abs(issuerY - cy);
  const issuerMaxW =
    2 * Math.sqrt(safeInnerR * safeInnerR - issuerDy * issuerDy) - 26;
  let issuerSize = 60;
  ctx.font = `700 ${issuerSize}px ${fonts.sans}`;
  while (issuerSize > 42 && ctx.measureText(award.issuer).width > issuerMaxW) {
    issuerSize -= 2;
    ctx.font = `700 ${issuerSize}px ${fonts.sans}`;
  }
  ctx.strokeStyle = "rgba(16, 26, 22, 0.32)";
  ctx.lineWidth = 1.4;
  ctx.fillStyle = palette.inkIssuer;
  ctx.strokeText(award.issuer, cx, issuerY);
  ctx.fillText(award.issuer, cx, issuerY);

  // 7. Crisp mineral-ink Year stamp
  const yearY = 838;
  ctx.font = `700 54px ${fonts.mono}`;
  ctx.strokeStyle = "rgba(24, 42, 34, 0.28)";
  ctx.lineWidth = 1.3;
  ctx.fillStyle = palette.inkYear;
  ctx.strokeText(`\u00B7 ${award.year} \u00B7`, cx, yearY);
  ctx.fillText(`\u00B7 ${award.year} \u00B7`, cx, yearY);
  ctx.restore();
}

/**
 * Draws the shared debossed botanical wreath ring used on both the rear stone
 * albedo overlay and the rear stone carved relief bump overlay.
 */
function drawRearBotanicalWreath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  lineWidth: number
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = lineWidth;

  for (const side of [-1, 1]) {
    ctx.beginPath();
    if (side === -1) {
      ctx.arc(cx, cy, radius, Math.PI * 0.66, Math.PI * 1.34);
    } else {
      ctx.arc(cx, cy, radius, -Math.PI * 0.34, Math.PI * 0.34);
    }
    ctx.stroke();

    const leafCount = 9;
    for (let i = 0; i < leafCount; i++) {
      const t = i / (leafCount - 1);
      const a =
        side === -1
          ? Math.PI * (0.7 + t * 0.6)
          : Math.PI * (0.3 - t * 0.6);
      const lx = cx + Math.cos(a) * radius;
      const ly = cy + Math.sin(a) * radius;
      const tangent = a + (side === -1 ? Math.PI / 2 : -Math.PI / 2);
      const scale = 0.72 + Math.sin(t * Math.PI) * 0.42;

      for (const flank of [-1, 1]) {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(tangent + flank * 0.62);
        const len = 36 * scale;
        const wid = 11 * scale;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.5, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.5, wid, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

/**
 * Renders the transparent 1024x1024 carved seal rings, botanical wreath, `D · O`
 * hallmark, and collector stamps for off-thread compositing over marbled mineral stone.
 */
function drawStoneRearAlbedoOverlay(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): void {
  const size = canvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, size, size);
  ctx.save();

  // Debossed carved mineral seal rings
  ctx.strokeStyle = palette.rearHighlight;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(cx + 2.5, cy + 2.5, 446, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.rearInk;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 446, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.rearHighlight;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(cx + 1.5, cy + 1.5, 424, 0, Math.PI * 2);
  ctx.stroke();

  // Carved botanical wreath framing the `D · O` hallmark
  drawRearBotanicalWreath(
    ctx,
    cx + 2.5,
    cy + 2.5,
    366,
    palette.rearHighlight,
    3.6
  );
  drawRearBotanicalWreath(ctx, cx, cy, 366, palette.rearInk, 3.8);

  // Engraved central upright Cormorant `D · O` collector stone hallmark
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 176px ${fonts.cormorant}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText("D \u00B7 O", cx + 3, cy + 3.5);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText("D \u00B7 O", cx, cy);

  // Subtle carved botanical seed ornament above and below `D · O`
  for (const oy of [332, 690]) {
    ctx.fillStyle = palette.rearHighlight;
    ctx.beginPath();
    ctx.moveTo(cx - 16 + 2, oy + 2);
    ctx.quadraticCurveTo(cx + 2, oy - 9 + 2, cx + 16 + 2, oy + 2);
    ctx.quadraticCurveTo(cx + 2, oy + 9 + 2, cx - 16 + 2, oy + 2);
    ctx.fill();

    ctx.fillStyle = palette.rearInk;
    ctx.beginPath();
    ctx.moveTo(cx - 16, oy);
    ctx.quadraticCurveTo(cx, oy - 9, cx + 16, oy);
    ctx.quadraticCurveTo(cx, oy + 9, cx - 16, oy);
    ctx.fill();
  }

  // Edition & collector hallmark stamps
  ctx.font = `700 38px ${fonts.mono}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText(`NO. 0${index + 1} / 0${protoAwards.length}`, cx + 1.5, 240);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText(`NO. 0${index + 1} / 0${protoAwards.length}`, cx, 238);

  ctx.font = `700 35px ${fonts.mono}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText(`${award.year} \u00B7 DAVID ORDONEZ`, cx + 1.5, 782);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText(`${award.year} \u00B7 DAVID ORDONEZ`, cx, 780);
  ctx.restore();
}

/**
 * Renders the transparent 512x512 blurred debossed groove overlay for the rear
 * stone relief bump map (composited over the marbled heightfield in the worker).
 */
function drawStoneRearBumpOverlay(
  bumpCanvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  fonts: ResolvedFonts
): void {
  const bumpSize = bumpCanvas.width;
  const bCtx = bumpCanvas.getContext("2d");
  if (!bCtx) return;

  const refSize = 1024;
  const cx = refSize / 2;
  const cy = refSize / 2;
  const scale = bumpSize / refSize;

  bCtx.clearRect(0, 0, bumpSize, bumpSize);
  bCtx.save();
  bCtx.scale(scale, scale);
  bCtx.filter = "blur(2.5px)";

  bCtx.strokeStyle = "#3A3A3A";
  bCtx.lineWidth = 6.5;
  bCtx.beginPath();
  bCtx.arc(cx, cy, 446, 0, Math.PI * 2);
  bCtx.stroke();

  drawRearBotanicalWreath(bCtx, cx, cy, 366, "#343434", 5.2);

  bCtx.textAlign = "center";
  bCtx.textBaseline = "middle";
  bCtx.fillStyle = "#2C2C2C";
  bCtx.font = `600 176px ${fonts.cormorant}`;
  bCtx.fillText("D \u00B7 O", cx, cy);

  bCtx.font = `700 38px ${fonts.mono}`;
  bCtx.fillText(`NO. 0${index + 1} / 0${protoAwards.length}`, cx, 238);

  bCtx.font = `700 35px ${fonts.mono}`;
  bCtx.fillText(`${award.year} \u00B7 DAVID ORDONEZ`, cx, 780);

  bCtx.restore();
}

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = src.width;
  copy.height = src.height;
  const ctx = copy.getContext("2d");
  ctx?.drawImage(src, 0, 0);
  return copy;
}

function terminateArenaBridge(
  canvas: HTMLCanvasElement,
  bridge: ArenaWorkerBridge,
  sendDispose: boolean
): void {
  if (bridge.terminated) return;
  bridge.terminated = true;
  if (bridge.disposeTimer !== null) {
    clearTimeout(bridge.disposeTimer);
    bridge.disposeTimer = null;
  }
  if (bridge.mineralWorker) {
    bridge.mineralWorker.onmessage = null;
    bridge.mineralWorker.onerror = null;
    bridge.mineralWorker.terminate();
    bridge.mineralWorker = null;
  }
  bridge.worker.onmessage = null;
  bridge.worker.onerror = null;
  if (sendDispose) {
    try {
      bridge.worker.postMessage({
        type: "dispose",
      } satisfies AwardsArenaWorkerIn);
    } catch {
      // Worker may already be terminating
    }
  }
  bridge.worker.terminate();
  if (arenaBridges.get(canvas) === bridge) {
    arenaBridges.delete(canvas);
  }
}

function getOrCreateArenaWorker(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
  reducedMotion: boolean,
  visible: boolean
): { bridge: ArenaWorkerBridge; reused: boolean } | null {
  const existing = arenaBridges.get(canvas);
  if (existing && !existing.terminated) {
    if (existing.disposeTimer !== null) {
      clearTimeout(existing.disposeTimer);
      existing.disposeTimer = null;
    }
    return { bridge: existing, reused: true };
  }

  if (
    typeof Worker === "undefined" ||
    typeof canvas.transferControlToOffscreen !== "function" ||
    typeof createImageBitmap !== "function"
  ) {
    return null;
  }

  try {
    const offscreen = canvas.transferControlToOffscreen();
    const worker = new Worker(
      new URL("./awardsArenaWorker.ts", import.meta.url),
      { type: "module" }
    );

    // Spawn dedicated zero-dependency mineral PBR synthesis worker in parallel so
    // awardsArenaWorker stays 100% free for instant raycasting, physics, and 120Hz WebGL.
    let mineralWorker: Worker | null = null;
    try {
      mineralWorker = new Worker(
        new URL("./awardsMineralWorker.ts", import.meta.url),
        { type: "module" }
      );
    } catch {
      mineralWorker = null;
    }

    const bridge: ArenaWorkerBridge = {
      worker,
      mineralWorker,
      terminated: false,
      disposeTimer: null,
      sentFrontMask: 0,
      sentRearMask: 0,
      lastW: width,
      lastH: height,
      lastDpr: dpr,
    };

    const initMsg: AwardsArenaWorkerIn = {
      type: "init",
      canvas: offscreen,
      width,
      height,
      dpr,
      reducedMotion,
      visible,
      palettes: STONE_PALETTES,
      useExternalMineralWorker: mineralWorker !== null,
    };
    worker.postMessage(initMsg, [offscreen]);

    if (mineralWorker) {
      mineralWorker.onmessage = (
        event: MessageEvent<AwardsMineralWorkerOut>
      ) => {
        if (bridge.terminated) return;
        const msg = event.data;
        if (!msg) return;
        if (msg.type === "limestoneGrain") {
          const out: AwardsArenaWorkerIn = {
            type: "limestoneGrain",
            width: msg.width,
            height: msg.height,
            data: msg.data,
          };
          bridge.worker.postMessage(out, [msg.data]);
        } else if (msg.type === "stone") {
          const out: AwardsArenaWorkerIn = {
            type: "stoneMineral",
            index: msg.index,
            stoneWidth: msg.stoneWidth,
            stoneHeight: msg.stoneHeight,
            albedo: msg.albedo,
            normal: msg.normal,
            roughness: msg.roughness,
            rearSize: msg.rearSize,
            rearBase: msg.rearBase,
            rearBumpBase: msg.rearBumpBase,
          };
          bridge.worker.postMessage(out, [
            msg.albedo,
            msg.normal,
            msg.roughness,
            msg.rearBase,
            msg.rearBumpBase,
          ]);
        } else if (msg.type === "done") {
          bridge.worker.postMessage({
            type: "mineralDone",
          } satisfies AwardsArenaWorkerIn);
          if (bridge.mineralWorker) {
            bridge.mineralWorker.onmessage = null;
            bridge.mineralWorker.onerror = null;
            bridge.mineralWorker.terminate();
            bridge.mineralWorker = null;
          }
        }
      };

      mineralWorker.onerror = () => {
        if (bridge.mineralWorker) {
          bridge.mineralWorker.onmessage = null;
          bridge.mineralWorker.onerror = null;
          bridge.mineralWorker.terminate();
          bridge.mineralWorker = null;
        }
        if (!bridge.terminated) {
          bridge.worker.postMessage({
            type: "fallbackMineralSynthesis",
          } satisfies AwardsArenaWorkerIn);
        }
      };

      const synthMsg: AwardsMineralWorkerIn = {
        type: "synthesize",
        specs: STONE_MINERAL_SPECS,
        stoneWidth: 1024,
        stoneHeight: 384,
        rearSize: 512,
        grainSize: 512,
      };
      mineralWorker.postMessage(synthMsg);
    }

    arenaBridges.set(canvas, bridge);
    return { bridge, reused: false };
  } catch {
    return null;
  }
}

export default function AwardsThrowableMedallions() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [cursorMode, setCursorMode] = useState<CursorMode>("default");

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const stageEl = stageRef.current;
    const initialCanvas = canvasRef.current;
    if (!sectionEl || !stageEl || !initialCanvas) return;

    let disposed = false;
    let initialized = false;
    let isInViewport = false;
    let isTabVisible = !document.hidden;
    let lastVisibleSent: boolean | null = null;

    let activeBridge: ArenaWorkerBridge | null = null;
    let fallbackEngine: AwardsArenaEngine | null = null;
    let fallbackCanvas: HTMLCanvasElement | null = null;
    let fallbackFrontMask = 0;
    let fallbackRearMask = 0;

    let currentCursor: CursorMode = "default";
    let lastReportedActive: number | null = null;
    let isGrabbing = false;
    let downPointerId: number | null = null;
    let activePointerId: number | null = null;
    let lastNdcX = Number.NaN;
    let lastNdcY = Number.NaN;
    let fallbackStarted = false;

    const measureSectionInRange = (marginPx: number): boolean => {
      const rect = sectionEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const vh = window.innerHeight || 900;
      return rect.bottom >= -marginPx && rect.top <= vh + marginPx;
    };

    isInViewport = measureSectionInRange(VIEWPORT_MARGIN_PX);

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    const postToWorker = (
      msg: AwardsArenaWorkerIn,
      transfer?: Transferable[]
    ) => {
      if (!activeBridge) return;
      if (transfer) {
        activeBridge.worker.postMessage(msg, transfer);
      } else {
        activeBridge.worker.postMessage(msg);
      }
    };

    const applyInteractiveState = (
      nextActive: number | null,
      nextCursor: CursorMode
    ) => {
      if (disposed) return;
      if (nextActive !== lastReportedActive) {
        lastReportedActive = nextActive;
        setActiveIndex(nextActive);
      }
      if (nextCursor !== currentCursor) {
        currentCursor = nextCursor;
        setCursorMode(nextCursor);
      }
    };

    const applyGrabState = (grabbing: boolean, pointerId: number) => {
      if (disposed) return;
      if (grabbing) {
        if (downPointerId !== pointerId) return;
        isGrabbing = true;
        activePointerId = pointerId;
        try {
          if (!stageEl.hasPointerCapture(pointerId)) {
            stageEl.setPointerCapture(pointerId);
          }
        } catch {
          // Pointer may already have ended before worker round-trip completed
        }
      } else {
        isGrabbing = false;
        if (activePointerId === pointerId) {
          try {
            if (stageEl.hasPointerCapture(pointerId)) {
              stageEl.releasePointerCapture(pointerId);
            }
          } catch {
            // Ignore already-released capture
          }
          activePointerId = null;
        }
      }
    };

    const getStageDimensions = () => {
      const rect = stageEl.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width || 960));
      const height = Math.max(1, Math.floor(rect.height || 340));
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_RENDER_DPR);
      return { width, height, dpr };
    };

    const clientToNdc = (
      clientX: number,
      clientY: number
    ): { nx: number; ny: number } | null => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        nx: ((clientX - rect.left) / rect.width) * 2 - 1,
        ny: -((clientY - rect.top) / rect.height) * 2 + 1,
      };
    };

    const syncVisibility = () => {
      const nextVisible = isInViewport && isTabVisible;
      if (nextVisible === lastVisibleSent) return;
      lastVisibleSent = nextVisible;
      if (activeBridge) {
        postToWorker({ type: "setVisible", visible: nextVisible });
      } else if (fallbackEngine) {
        fallbackEngine.setVisible(nextVisible);
      }
    };

    const syncResize = () => {
      const { width, height, dpr } = getStageDimensions();
      if (activeBridge) {
        if (
          width !== activeBridge.lastW ||
          height !== activeBridge.lastH ||
          dpr !== activeBridge.lastDpr
        ) {
          activeBridge.lastW = width;
          activeBridge.lastH = height;
          activeBridge.lastDpr = dpr;
          postToWorker({ type: "resize", width, height, dpr });
        }
      } else if (fallbackEngine) {
        fallbackEngine.resize(width, height, dpr);
      }
    };

    /**
     * Chunked 1-canvas-per-RAF typography & botanical engraving pipeline (~2-3ms/frame).
     * Runs after `document.fonts.ready` so Cormorant Garamond & Geist render razor-sharp
     * and transfers zero-copy ImageBitmaps to the OffscreenCanvas 3D worker (0ms scroll hitch).
     */
    const streamEngravedInlays = async (mode: "worker" | "fallback") => {
      if (document.fonts?.ready) {
        try {
          await document.fonts.ready;
        } catch {
          // Proceed with fallback fonts if FontFaceSet rejects
        }
      }
      if (disposed) return;

      const fonts = resolveLoadedFonts();
      const faceCanvas = document.createElement("canvas");
      faceCanvas.width = 1024;
      faceCanvas.height = 1024;

      const bumpCanvas = document.createElement("canvas");
      bumpCanvas.width = 512;
      bumpCanvas.height = 512;

      const canBitmap = typeof createImageBitmap === "function";
      const isModeAlive = () =>
        !disposed &&
        (mode === "worker" ? activeBridge !== null : fallbackEngine !== null);

      try {
        // Phase 1: Front faces (1 canvas per RAF frame — immediately crisp & visible)
        for (let i = 0; i < protoAwards.length; i++) {
          const bit = 1 << i;
          const alreadySent =
            mode === "worker"
              ? Boolean(activeBridge && (activeBridge.sentFrontMask & bit))
              : Boolean(fallbackFrontMask & bit);
          if (alreadySent) continue;

          await nextAnimationFrame();
          if (!isModeAlive()) return;

          drawStoneFrontFace(
            faceCanvas,
            protoAwards[i],
            i,
            STONE_PALETTES[i],
            fonts
          );

          if (mode === "worker") {
            const bitmap = await createImageBitmap(faceCanvas, {
              imageOrientation: "flipY",
            });
            if (!isModeAlive() || !activeBridge) {
              bitmap.close();
              return;
            }
            activeBridge.sentFrontMask |= bit;
            postToWorker({ type: "frontInlay", index: i, bitmap }, [bitmap]);
          } else if (fallbackEngine) {
            const source: ArenaSurfaceSource = canBitmap
              ? await createImageBitmap(faceCanvas, {
                  imageOrientation: "flipY",
                })
              : cloneCanvas(faceCanvas);
            if (!isModeAlive() || !fallbackEngine) {
              if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
                source.close();
              }
              return;
            }
            fallbackFrontMask |= bit;
            fallbackEngine.applyFrontInlay(i, source);
          }
        }

        // Phase 2: Rear carved `D · O` botanical overlays + relief bump overlays (1 canvas per RAF frame)
        for (let i = 0; i < protoAwards.length; i++) {
          const bit = 1 << i;
          const alreadySent =
            mode === "worker"
              ? Boolean(activeBridge && (activeBridge.sentRearMask & bit))
              : Boolean(fallbackRearMask & bit);
          if (alreadySent) continue;

          await nextAnimationFrame();
          if (!isModeAlive()) return;

          drawStoneRearAlbedoOverlay(
            faceCanvas,
            protoAwards[i],
            i,
            STONE_PALETTES[i],
            fonts
          );

          const albedoSource: ArenaSurfaceSource =
            mode === "worker" || canBitmap
              ? await createImageBitmap(faceCanvas)
              : cloneCanvas(faceCanvas);

          if (!isModeAlive()) {
            if (
              typeof ImageBitmap !== "undefined" &&
              albedoSource instanceof ImageBitmap
            ) {
              albedoSource.close();
            }
            return;
          }

          await nextAnimationFrame();
          if (!isModeAlive()) {
            if (
              typeof ImageBitmap !== "undefined" &&
              albedoSource instanceof ImageBitmap
            ) {
              albedoSource.close();
            }
            return;
          }

          drawStoneRearBumpOverlay(bumpCanvas, protoAwards[i], i, fonts);

          const bumpSource: ArenaSurfaceSource =
            mode === "worker" || canBitmap
              ? await createImageBitmap(bumpCanvas)
              : cloneCanvas(bumpCanvas);

          if (!isModeAlive()) {
            if (
              typeof ImageBitmap !== "undefined" &&
              albedoSource instanceof ImageBitmap
            ) {
              albedoSource.close();
            }
            if (
              typeof ImageBitmap !== "undefined" &&
              bumpSource instanceof ImageBitmap
            ) {
              bumpSource.close();
            }
            return;
          }

          if (mode === "worker" && activeBridge) {
            const albedoBmp = albedoSource as ImageBitmap;
            const bumpBmp = bumpSource as ImageBitmap;
            activeBridge.sentRearMask |= bit;
            postToWorker(
              {
                type: "rearOverlay",
                index: i,
                albedoOverlay: albedoBmp,
                bumpOverlay: bumpBmp,
              },
              [albedoBmp, bumpBmp]
            );
          } else if (fallbackEngine) {
            fallbackRearMask |= bit;
            fallbackEngine.applyRearOverlay(i, albedoSource, bumpSource);
          }
        }
      } finally {
        // Release temporary 2D canvas backing stores promptly
        faceCanvas.width = 0;
        faceCanvas.height = 0;
        bumpCanvas.width = 0;
        bumpCanvas.height = 0;
      }
    };

    const startFallbackArena = async (needsReplacementCanvas: boolean) => {
      if (disposed || fallbackStarted) return;
      fallbackStarted = true;

      let targetCanvas: HTMLCanvasElement = initialCanvas;
      if (needsReplacementCanvas) {
        initialCanvas.style.display = "none";
        const replacement = document.createElement("canvas");
        replacement.setAttribute("aria-hidden", "true");
        replacement.className = "block h-full w-full";
        stageEl.appendChild(replacement);
        fallbackCanvas = replacement;
        targetCanvas = replacement;
      }

      try {
        const { createAwardsArenaEngine } = await import("./awardsArenaWorker");
        if (disposed) return;

        const { width, height, dpr } = getStageDimensions();
        const visible = isInViewport && isTabVisible;
        const engine = await createAwardsArenaEngine({
          mode: "main",
          canvas: targetCanvas,
          width,
          height,
          dpr,
          reducedMotion: reducedMotionQuery.matches,
          visible,
          palettes: STONE_PALETTES,
          onInteractiveState: applyInteractiveState,
          onGrabState: applyGrabState,
          isCancelled: () => disposed,
        });

        if (!engine || disposed) {
          engine?.dispose();
          return;
        }

        fallbackEngine = engine;
        lastVisibleSent = visible;
        syncResize();
        syncVisibility();
        void streamEngravedInlays("fallback");
      } catch {
        // Gracefully leave screen-reader recognition list accessible if WebGL is unavailable
      }
    };

    const ro = new ResizeObserver(() => {
      if (initialized) {
        syncResize();
      }
    });

    const initArena = () => {
      if (disposed || initialized) return;
      initialized = true;

      if (!isInViewport) {
        isInViewport = measureSectionInRange(VIEWPORT_MARGIN_PX);
      }
      const { width, height, dpr } = getStageDimensions();
      const visible = isInViewport && isTabVisible;
      const workerResult = getOrCreateArenaWorker(
        initialCanvas,
        width,
        height,
        dpr,
        reducedMotionQuery.matches,
        visible
      );

      if (workerResult) {
        const { bridge, reused } = workerResult;
        activeBridge = bridge;
        lastVisibleSent = visible;

        bridge.worker.onmessage = (
          event: MessageEvent<AwardsArenaWorkerOut>
        ) => {
          if (disposed) return;
          const msg = event.data;
          if (!msg) return;
          if (msg.type === "interactiveState") {
            applyInteractiveState(msg.activeIndex, msg.cursorMode);
          } else if (msg.type === "grabState") {
            applyGrabState(msg.grabbing, msg.pointerId);
          } else if (msg.type === "initError") {
            terminateArenaBridge(initialCanvas, bridge, false);
            activeBridge = null;
            void startFallbackArena(true);
          }
        };

        bridge.worker.onerror = () => {
          if (disposed || !activeBridge) return;
          terminateArenaBridge(initialCanvas, bridge, false);
          activeBridge = null;
          void startFallbackArena(true);
        };

        if (reused) {
          syncResize();
          postToWorker({
            type: "setReducedMotion",
            reducedMotion: reducedMotionQuery.matches,
          });
          postToWorker({ type: "setVisible", visible });
        }

        void streamEngravedInlays("worker");
      } else {
        void startFallbackArena(false);
      }

      ro.observe(stageEl);
    };

    let prewarmObserver: IntersectionObserver | null = null;

    const ensureInteractiveVisibility = () => {
      if (disposed) return;
      if (!initialized) {
        isInViewport = true;
        prewarmObserver?.disconnect();
        initArena();
      }
      if (!isInViewport && !document.hidden) {
        isInViewport = true;
      }
      syncVisibility();
    };

    // Lightweight DOM pointer & lifecycle forwarding (0ms 3D work on main thread)
    const onPointerEnter = (e: PointerEvent) => {
      ensureInteractiveVisibility();
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;
      const timeMs = performance.now();
      if (activeBridge) {
        postToWorker({
          type: "pointerenter",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerEnter(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          timeMs
        );
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      ensureInteractiveVisibility();
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      if (
        !isGrabbing &&
        downPointerId === null &&
        Math.abs(ndc.nx - lastNdcX) < 1e-5 &&
        Math.abs(ndc.ny - lastNdcY) < 1e-5
      ) {
        return;
      }
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;

      const timeMs = performance.now();

      if (activeBridge) {
        postToWorker({
          type: "pointermove",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerMove(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          timeMs
        );
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      ensureInteractiveVisibility();
      downPointerId = e.pointerId;
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;

      // Capture synchronously when hovering a stone for zero-latency dragging beyond stage edges
      if (currentCursor === "grab") {
        try {
          stageEl.setPointerCapture(e.pointerId);
          activePointerId = e.pointerId;
        } catch {
          // Ignore if capture is rejected
        }
      }

      const timeMs = performance.now();
      if (activeBridge) {
        postToWorker({
          type: "pointerdown",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerDown(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          e.pointerId,
          timeMs
        );
      }
    };

    const finishPointer = (e: PointerEvent, allowClick: boolean) => {
      if (
        downPointerId !== e.pointerId &&
        activePointerId !== e.pointerId &&
        !isGrabbing
      ) {
        return;
      }
      if (downPointerId === e.pointerId) {
        downPointerId = null;
      }
      isGrabbing = false;
      try {
        if (stageEl.hasPointerCapture(e.pointerId)) {
          stageEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore already-released capture
      }
      if (activePointerId === e.pointerId) {
        activePointerId = null;
      }

      const ndc = clientToNdc(e.clientX, e.clientY) ?? { nx: 99, ny: 99 };
      lastNdcX = ndc.nx;
      lastNdcY = ndc.ny;
      const timeMs = performance.now();

      if (activeBridge) {
        postToWorker({
          type: "pointerup",
          nx: ndc.nx,
          ny: ndc.ny,
          clientX: e.clientX,
          clientY: e.clientY,
          allowClick,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerUp(
          ndc.nx,
          ndc.ny,
          e.clientX,
          e.clientY,
          allowClick,
          timeMs
        );
      }
    };

    const onWindowPointerUp = (e: PointerEvent) => finishPointer(e, true);
    const onWindowPointerCancel = (e: PointerEvent) => finishPointer(e, false);
    const onLostPointerCapture = (e: PointerEvent) => {
      if (activePointerId === e.pointerId || isGrabbing) {
        finishPointer(e, false);
      }
    };
    const onWindowBlur = () => {
      if (downPointerId === null && activePointerId === null && !isGrabbing) {
        return;
      }
      const captureId = activePointerId ?? downPointerId;
      downPointerId = null;
      activePointerId = null;
      isGrabbing = false;
      if (captureId !== null) {
        try {
          if (stageEl.hasPointerCapture(captureId)) {
            stageEl.releasePointerCapture(captureId);
          }
        } catch {
          // Ignore already-released capture
        }
      }
      const timeMs = performance.now();
      if (activeBridge) {
        postToWorker({
          type: "pointerup",
          nx: 99,
          ny: 99,
          clientX: 0,
          clientY: 0,
          allowClick: false,
          timeMs,
        });
      } else {
        fallbackEngine?.onPointerUp(99, 99, 0, 0, false, timeMs);
      }
    };

    const onPointerLeave = () => {
      lastNdcX = Number.NaN;
      lastNdcY = Number.NaN;
      if (activeBridge) {
        postToWorker({ type: "pointerleave" });
      } else {
        fallbackEngine?.onPointerLeave();
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      ensureInteractiveVisibility();
      const ndc = clientToNdc(e.clientX, e.clientY);
      if (!ndc) return;
      if (activeBridge) {
        postToWorker({ type: "dblclick", nx: ndc.nx, ny: ndc.ny });
      } else {
        fallbackEngine?.onDoubleClick(ndc.nx, ndc.ny);
      }
    };

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible) {
        isInViewport = measureSectionInRange(VIEWPORT_MARGIN_PX);
      }
      syncVisibility();
    };

    const onWindowResize = () => {
      if (initialized) {
        syncResize();
      }
    };

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      if (activeBridge) {
        postToWorker({ type: "setReducedMotion", reducedMotion: e.matches });
      } else {
        fallbackEngine?.setReducedMotion(e.matches);
      }
    };

    // Always bind lightweight pointer & lifecycle listeners on mount so even
    // instant jumps or clicks before IntersectionObserver delivers are never missed.
    stageEl.addEventListener("pointerenter", onPointerEnter);
    stageEl.addEventListener("pointermove", onPointerMove);
    stageEl.addEventListener("pointerdown", onPointerDown);
    stageEl.addEventListener("pointerleave", onPointerLeave);
    stageEl.addEventListener("lostpointercapture", onLostPointerCapture);
    stageEl.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("resize", onWindowResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    // Reuse an already-transferred worker canvas immediately on StrictMode remount,
    // or initialize immediately if already within the prewarm/viewport range on mount.
    if (
      arenaBridges.has(initialCanvas) ||
      isInViewport ||
      measureSectionInRange(PREWARM_MARGIN_PX)
    ) {
      initArena();
    }

    // 1. Pre-warm OffscreenCanvas WebGL worker ~2400px before scrolling into Recognition (0ms main-thread hitch)
    prewarmObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          prewarmObserver?.disconnect();
          initArena();
        }
      },
      { rootMargin: PREWARM_ROOT_MARGIN, threshold: 0 }
    );
    if (!initialized) {
      prewarmObserver.observe(sectionEl);
    }

    // 2. Hard offscreen RAF pause (0% GPU/CPU whenever outside viewport or tab hidden).
    // Always read the LATEST entry (`entries[entries.length - 1]`) so batched scroll
    // transitions like `[false, true]` never leave `isInViewport` stuck at stale `false`.
    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (!latest) return;
        const nextInView = latest.isIntersecting;
        isInViewport = nextInView;
        if (nextInView) {
          prewarmObserver?.disconnect();
          initArena();
        }
        syncVisibility();
      },
      { rootMargin: VIEWPORT_ROOT_MARGIN, threshold: 0.01 }
    );
    visibilityObserver.observe(sectionEl);

    return () => {
      disposed = true;
      prewarmObserver?.disconnect();
      visibilityObserver.disconnect();
      ro.disconnect();

      stageEl.removeEventListener("pointerenter", onPointerEnter);
      stageEl.removeEventListener("pointermove", onPointerMove);
      stageEl.removeEventListener("pointerdown", onPointerDown);
      stageEl.removeEventListener("pointerleave", onPointerLeave);
      stageEl.removeEventListener("lostpointercapture", onLostPointerCapture);
      stageEl.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("pointerup", onWindowPointerUp);
      window.removeEventListener("pointercancel", onWindowPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("resize", onWindowResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);

      if (activeBridge) {
        const bridge = activeBridge;
        activeBridge = null;
        bridge.worker.onmessage = null;
        bridge.worker.onerror = null;
        bridge.worker.postMessage({
          type: "setVisible",
          visible: false,
        } satisfies AwardsArenaWorkerIn);

        bridge.disposeTimer = setTimeout(() => {
          if (!initialCanvas.isConnected) {
            terminateArenaBridge(initialCanvas, bridge, true);
          }
        }, 60);
      }

      if (fallbackEngine) {
        fallbackEngine.dispose();
        fallbackEngine = null;
      }
      if (fallbackCanvas && fallbackCanvas.parentElement === stageEl) {
        stageEl.removeChild(fallbackCanvas);
        fallbackCanvas = null;
        initialCanvas.style.display = "";
      }
    };
  }, []);

  const activeAward = activeIndex !== null ? protoAwards[activeIndex] : null;

  return (
    <section
      ref={sectionRef}
      aria-label="Recognition — Alpine Mineral & Botanical Stone Talismans"
      className="pointer-events-auto relative w-full bg-transparent text-[#111215]"
    >
      <div className="w-full pt-6 pb-10 md:pt-8 md:pb-12">
        {/* Clean upright Harvey serif heading aligned with Experience above */}
        <div className="mx-auto mb-2 w-full max-w-[1280px] px-6 sm:px-10 md:px-14">
          <h2
            className="text-[clamp(2.2rem,3.9vw,3.35rem)] leading-[0.98] tracking-[-0.025em] text-[#111215]"
            style={{ fontFamily: FONT_HARVEY, fontWeight: 400 }}
          >
            Recognition
          </h2>
        </div>

        {/* 100% open & borderless transparent OffscreenCanvas Three.js arena floating over misty alpine pines */}
        <div className="relative mx-auto h-[310px] w-full max-w-[1320px] md:h-[340px]">
          <div
            ref={stageRef}
            role="region"
            aria-label="Interactive 3D alpine mineral recognition stones. Grab and throw to bounce and collide, or click to flip."
            className={`absolute inset-0 select-none touch-none ${
              cursorMode === "grabbing"
                ? "cursor-grabbing"
                : cursorMode === "grab"
                  ? "cursor-grab"
                  : "cursor-default"
            }`}
          >
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="block h-full w-full"
            />
          </div>
        </div>

        {/* Invisible screen-reader-only recognition list (zero visible text below the stones) */}
        <ul className="sr-only" aria-label="Recognition index">
          {protoAwards.map((award) => (
            <li key={award.title}>
              {award.year} · {award.title} · {award.issuer}
            </li>
          ))}
        </ul>

        {/* Live polite caption readout for screen readers */}
        <p className="sr-only" aria-live="polite">
          {activeAward
            ? `${activeAward.year} · ${activeAward.title} · ${activeAward.issuer}`
            : "Four throwable alpine mineral recognition stones."}
        </p>
      </div>
    </section>
  );
}
