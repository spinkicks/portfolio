import type { ProtoAward } from "../studioData";
import type { MineralPalette } from "./arenaTypes";
import { seedMix } from "../core/testHooksCore";

export type ResolvedFonts = {
  harvey: string;
  cormorant: string;
  sans: string;
  mono: string;
};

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

/** Runs a stepped draw to the end (the straight-through form of every `*Steps` function below). */
function runToEnd(steps: Generator<void, void, void>): void {
  for (;;) {
    if (steps.next().done) return;
  }
}

export function resolveLoadedFonts(): ResolvedFonts {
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
export function drawBotanicalEmblem(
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
  const pattern = palette.pattern;

  if (pattern === "basalt" || index === 0) {
    // Volcanic Alpine Basalt — Pressed Alpine Silver Birch / Eucalyptus Leaf Sprig
    ctx.strokeStyle = inkDark;
    ctx.lineWidth = 4.0;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.7, radius * 0.56);
    ctx.bezierCurveTo(
      -radius * 0.24,
      radius * 0.24,
      radius * 0.14,
      -radius * 0.16,
      radius * 0.62,
      -radius * 0.54
    );
    ctx.stroke();

    const eucalyptusLeaves: {
      t: number;
      side: number;
      len: number;
      wid: number;
      tilt: number;
    }[] = [
      { t: 0.22, side: 1, len: 0.34, wid: 0.16, tilt: 0.72 },
      { t: 0.32, side: -1, len: 0.37, wid: 0.17, tilt: -0.78 },
      { t: 0.48, side: 1, len: 0.4, wid: 0.18, tilt: 0.66 },
      { t: 0.58, side: -1, len: 0.38, wid: 0.175, tilt: -0.7 },
      { t: 0.74, side: 1, len: 0.33, wid: 0.15, tilt: 0.58 },
      { t: 0.84, side: -1, len: 0.29, wid: 0.135, tilt: -0.6 },
      { t: 0.99, side: 0, len: 0.31, wid: 0.135, tilt: 0.04 },
    ];

    for (const lf of eucalyptusLeaves) {
      const lx = cubicBezier(
        -radius * 0.7,
        -radius * 0.24,
        radius * 0.14,
        radius * 0.62,
        lf.t
      );
      const ly = cubicBezier(
        radius * 0.56,
        radius * 0.24,
        -radius * 0.16,
        -radius * 0.54,
        lf.t
      );
      const nx = cubicBezier(
        -radius * 0.7,
        -radius * 0.24,
        radius * 0.14,
        radius * 0.62,
        Math.min(1, lf.t + 0.035)
      );
      const ny = cubicBezier(
        radius * 0.56,
        radius * 0.24,
        -radius * 0.16,
        -radius * 0.54,
        Math.min(1, lf.t + 0.035)
      );
      const stemAng = Math.atan2(ny - ly, nx - lx);
      const leafAng = stemAng + lf.tilt;
      const petiole = lf.side === 0 ? 0 : radius * 0.07;
      const px = lx + Math.cos(leafAng) * petiole;
      const py = ly + Math.sin(leafAng) * petiole;

      if (petiole > 0) {
        ctx.strokeStyle = inkDark;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(px, py);
        ctx.stroke();
      }

      const lLen = radius * lf.len;
      const lWid = radius * lf.wid;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(leafAng);
      ctx.fillStyle = lf.side === -1 ? inkMid : inkDark;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(
        lLen * 0.24,
        -lWid * 1.05,
        lLen * 0.72,
        -lWid * 0.85,
        lLen,
        0
      );
      ctx.bezierCurveTo(
        lLen * 0.72,
        lWid * 0.85,
        lLen * 0.24,
        lWid * 1.05,
        0,
        0
      );
      ctx.closePath();
      ctx.fill();

      // Fine central silver-birch midrib & subtle lateral veins
      ctx.strokeStyle = "rgba(250, 251, 249, 0.72)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lLen * 0.1, 0);
      ctx.lineTo(lLen * 0.86, 0);
      ctx.stroke();

      ctx.lineWidth = 1.0;
      for (const vFrac of [0.34, 0.58]) {
        const vx = lLen * vFrac;
        ctx.beginPath();
        ctx.moveTo(vx, 0);
        ctx.lineTo(vx + lLen * 0.15, -lWid * 0.42);
        ctx.moveTo(vx, 0);
        ctx.lineTo(vx + lLen * 0.15, lWid * 0.42);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Companion slender twin eucalyptus buds nestled at lower-right stem
    const buds: [number, number, number][] = [
      [radius * 0.04, radius * 0.24, 6.4],
      [-radius * 0.22, -radius * 0.16, 5.8],
    ];
    for (const [bx, by, br] of buds) {
      ctx.fillStyle = inkMid;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = inkDark;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }
  } else if (pattern === "jade" || index === 1) {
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
  } else if (pattern === "slate" || index === 2) {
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
  } else if (pattern === "agate" || index === 3) {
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
  if (title === "2nd Place, HackTX 2026") {
    return ["2nd Place,", "HackTX 2026"];
  }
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
export function drawStoneFrontFace(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): void {
  runToEnd(drawStoneFrontFaceSteps(canvas, award, index, palette, fonts));
}

/**
 * `drawStoneFrontFace` as a generator: the same canvas calls in the same order,
 * with a yield between the layers so a warm-up can spend about 1 ms at a time
 * (the straight-through form costs 14 to 39 ms in one task).
 */
export function* drawStoneFrontFaceSteps(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): Generator<void, void, void> {
  const size = canvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // First use of a font family in a canvas shapes and caches its glyphs. Do that
  // here, in its own step, with the exact fonts the title, issuer and year use.
  ctx.save();
  for (const font of [
    `700 130px ${fonts.cormorant}`,
    `700 60px ${fonts.sans}`,
    `700 54px ${fonts.mono}`,
  ]) {
    ctx.font = font;
    ctx.measureText(award.title);
    yield;
  }
  ctx.restore();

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
  yield;

  // Subtle organic stone / kozo-linen micro-fibers & natural mineral flecks
  let seed = seedMix(palette.seed * 13 + 79);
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
    if (i % 130 === 129) yield;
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

  yield;

  // 3. Hand-inked pressed botanical specimen emblem at top crown
  drawBotanicalEmblem(ctx, index, palette, cx, 188, 86);
  yield;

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
  yield;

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
  yield;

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
export function drawStoneRearAlbedoOverlay(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  totalCount: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): void {
  runToEnd(
    drawStoneRearAlbedoOverlaySteps(canvas, award, index, totalCount, palette, fonts)
  );
}

/** `drawStoneRearAlbedoOverlay` as a generator (same calls, same order, yields between layers). */
export function* drawStoneRearAlbedoOverlaySteps(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  totalCount: number,
  palette: MineralPalette,
  fonts: ResolvedFonts
): Generator<void, void, void> {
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
  yield;

  // Engraved central upright Cormorant `D · O` collector stone hallmark
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 176px ${fonts.cormorant}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText("D \u00B7 O", cx + 3, cy + 3.5);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText("D \u00B7 O", cx, cy);
  yield;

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

  const editionLabel = `NO. ${String(index + 1).padStart(2, "0")} / ${String(
    totalCount
  ).padStart(2, "0")}`;

  // Edition & collector hallmark stamps
  ctx.font = `700 38px ${fonts.mono}`;
  ctx.fillStyle = palette.rearHighlight;
  ctx.fillText(editionLabel, cx + 1.5, 240);
  ctx.fillStyle = palette.rearInk;
  ctx.fillText(editionLabel, cx, 238);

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
export function drawStoneRearBumpOverlay(
  bumpCanvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  totalCount: number,
  fonts: ResolvedFonts
): void {
  runToEnd(drawStoneRearBumpOverlaySteps(bumpCanvas, award, index, totalCount, fonts));
}

/** `drawStoneRearBumpOverlay` as a generator (same calls, same order, yields between layers). */
export function* drawStoneRearBumpOverlaySteps(
  bumpCanvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  totalCount: number,
  fonts: ResolvedFonts
): Generator<void, void, void> {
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
  yield;

  bCtx.textAlign = "center";
  bCtx.textBaseline = "middle";
  bCtx.fillStyle = "#2C2C2C";
  bCtx.font = `600 176px ${fonts.cormorant}`;
  bCtx.fillText("D \u00B7 O", cx, cy);

  const editionLabel = `NO. ${String(index + 1).padStart(2, "0")} / ${String(
    totalCount
  ).padStart(2, "0")}`;

  bCtx.font = `700 38px ${fonts.mono}`;
  bCtx.fillText(editionLabel, cx, 238);

  bCtx.font = `700 35px ${fonts.mono}`;
  bCtx.fillText(`${award.year} \u00B7 DAVID ORDONEZ`, cx, 780);

  bCtx.restore();
}
