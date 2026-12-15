"use client";

import { useEffect, useRef } from "react";

const TITLE_TEXT = "petina\u2019s corner";

/** 4x4 fine ordered-dither highlights composited inside serif letterforms. */
const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
].map((v) => (v + 0.5) / 16);

const OUTER_BLOSSOMS = [
  { u: -0.02, v: 0.24, phase: 0.2, glyph: "✿", color: "#8D5CD4" },
  { u: 0.04, v: 0.86, phase: 1.5, glyph: "✦", color: "#B388EB" },
  { u: 0.96, v: 0.14, phase: 2.7, glyph: "✿", color: "#7B49C4" },
  { u: 1.02, v: 0.72, phase: 4.1, glyph: "♪", color: "#DC7E9A" },
  { u: 0.19, v: 0.06, phase: 3.2, glyph: "✧", color: "#C7A32E" },
  { u: 0.83, v: 0.88, phase: 5.0, glyph: "˚", color: "#4E9EC9" },
] as const;

function resolveDisplaySerif(): string {
  if (typeof document === "undefined") {
    return '"DM Serif Display", Georgia, serif';
  }
  const bodyVal = getComputedStyle(document.body).getPropertyValue("--font-harvey").trim();
  if (bodyVal) return `${bodyVal}, "DM Serif Display", Georgia, serif`;
  const htmlVal = getComputedStyle(document.documentElement).getPropertyValue("--font-harvey").trim();
  if (htmlVal) return `${htmlVal}, "DM Serif Display", Georgia, serif`;
  return '"DM Serif Display", Georgia, serif';
}

function drawCubicVine(
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number, number, number, number, number, number, number],
  wStart: number,
  wEnd: number,
  strokeStyle: string
) {
  const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = pts;
  const steps = 22;
  ctx.lineCap = "round";
  for (let i = 0; i < steps; i += 1) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const evalCubic = (t: number): [number, number] => {
      const m = 1 - t;
      const x = m * m * m * x0 + 3 * m * m * t * c1x + 3 * m * t * t * c2x + t * t * t * x1;
      const y = m * m * m * y0 + 3 * m * m * t * c1y + 3 * m * t * t * c2y + t * t * t * y1;
      return [x, y];
    };
    const [ax, ay] = evalCubic(t0);
    const [bx, by] = evalCubic(t1);
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = wStart + (wEnd - wStart) * ((t0 + t1) * 0.5);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
}

function drawLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  wid: number,
  shade: "deep" | "bright" = "bright"
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.46, -wid, len, 0);
  ctx.quadraticCurveTo(len * 0.46, wid, 0, 0);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, -wid, len, wid);
  if (shade === "deep") {
    grad.addColorStop(0, "#477355");
    grad.addColorStop(1, "#6C9D78");
  } else {
    grad.addColorStop(0, "#5C8C69");
    grad.addColorStop(1, "#8BC094");
  }
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = "rgba(42, 22, 66, 0.48)";
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Midrib vein
  ctx.strokeStyle = "rgba(218, 240, 218, 0.65)";
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(1.5, 0);
  ctx.lineTo(len * 0.8, 0);
  ctx.stroke();

  ctx.restore();
}

function drawTendrilCurl(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  baseAngle: number,
  scale: number,
  flip = 1
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(baseAngle);
  ctx.scale(scale, scale * flip);
  ctx.strokeStyle = "#5B8D68";
  ctx.lineWidth = 1.45;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(6, -5, 13, -7, 15, -1);
  ctx.bezierCurveTo(16.5, 4, 10, 6.5, 8.5, 2.5);
  ctx.bezierCurveTo(7.5, 0, 10.5, -1.5, 11.5, 0.2);
  ctx.stroke();
  ctx.restore();
}

function drawPurpleBud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  tint: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Calyx sepal cup
  ctx.fillStyle = "#598664";
  ctx.beginPath();
  ctx.ellipse(-size * 0.2, 0, size * 0.42, size * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Plump purple teardrop bud
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.38);
  ctx.quadraticCurveTo(size * 0.92, -size * 0.34, size * 1.12, 0);
  ctx.quadraticCurveTo(size * 0.92, size * 0.34, 0, size * 0.38);
  ctx.closePath();
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.strokeStyle = "rgba(49, 24, 77, 0.46)";
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Soft petal sheen
  ctx.fillStyle = "rgba(244, 232, 255, 0.45)";
  ctx.beginPath();
  ctx.ellipse(size * 0.56, -size * 0.1, size * 0.24, size * 0.08, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawVioletBlossom(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rotation: number,
  palette: "royal" | "lilac" | "lavender" = "royal"
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);

  const colors =
    palette === "royal"
      ? { outer: "#6C3CA8", inner: "#9E70DF", rim: "#DFC8FF", throat: "#3E1B6A" }
      : palette === "lilac"
        ? { outer: "#8353C4", inner: "#B48BEE", rim: "#EAD9FF", throat: "#4D2680" }
        : { outer: "#9A6FD9", inner: "#CAA7FA", rim: "#F4EAFF", throat: "#5C3596" };

  // Soft blossom drop shadow against card paper / letters
  ctx.shadowColor = "rgba(44, 20, 74, 0.26)";
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;

  const petals = 5;
  for (let i = 0; i < petals; i += 1) {
    const a = (i / petals) * Math.PI * 2 - Math.PI * 0.5;
    ctx.save();
    ctx.rotate(a);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(
      -radius * 0.52,
      -radius * 0.45,
      -radius * 0.56,
      -radius * 1.1,
      0,
      -radius * 1.04
    );
    ctx.bezierCurveTo(
      radius * 0.56,
      -radius * 1.1,
      radius * 0.52,
      -radius * 0.45,
      0,
      0
    );
    ctx.closePath();

    const grad = ctx.createRadialGradient(0, -radius * 0.18, radius * 0.06, 0, -radius * 0.65, radius * 0.95);
    grad.addColorStop(0, colors.throat);
    grad.addColorStop(0.28, colors.outer);
    grad.addColorStop(0.75, colors.inner);
    grad.addColorStop(1, colors.rim);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(49, 24, 77, 0.44)";
    ctx.lineWidth = 0.78;
    ctx.stroke();

    // Delicate nectar vein
    ctx.strokeStyle = "rgba(58, 24, 102, 0.48)";
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.16);
    ctx.lineTo(0, -radius * 0.52);
    ctx.stroke();

    ctx.restore();
  }

  ctx.shadowColor = "transparent";

  // Warm golden stamen eye + ring dots
  ctx.fillStyle = "#F5CB4E";
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(130, 82, 12, 0.6)";
  ctx.lineWidth = 0.65;
  ctx.stroke();

  ctx.fillStyle = "#FFF8DB";
  ctx.beginPath();
  ctx.arc(-radius * 0.06, -radius * 0.06, radius * 0.075, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Tactile Japanese botanical washi crest showcasing "petina's corner" in plum
 * ordered-dithered serif lettering intertwined with winding sage vines and
 * blooming purple violets & wisteria buds growing across the letters and frame.
 */
export default function PetinaDitherHeader({
  reducedMotion,
}: {
  reducedMotion: boolean;
}) {
  const artworkCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = artworkCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const textLayer = document.createElement("canvas");
    const textCtx = textLayer.getContext("2d", { alpha: true });
    if (!textCtx) return;

    // Fixed logical illustration stage (overflows card borders subtly for organic depth)
    const W = 580;
    const H = 132;

    const renderBotanicalTitle = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      textLayer.width = canvas.width;
      textLayer.height = canvas.height;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const serif = resolveDisplaySerif();
      const fontSpec = `400 54px ${serif}`;
      ctx.font = fontSpec;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";

      const fullMetrics = ctx.measureText(TITLE_TEXT);
      const totalW = fullMetrics.width;
      const startX = W * 0.5 - totalW * 0.5;
      const baseY = 67;

      const xAt = (charIdx: number): number => {
        const sub = TITLE_TEXT.slice(0, charIdx);
        return startX + ctx.measureText(sub).width;
      };
      const midAt = (charIdx: number): number => (xAt(charIdx) + xAt(charIdx + 1)) * 0.5;

      // Exact measured anchors on "petina’s corner":
      // p=0 e=1 t=2 i=3 n=4 a=5 ’=6 s=7 ' '=8 c=9 o=10 r=11 n=12 e=13 r=14
      const xP = midAt(0);
      const xT = midAt(2);
      const xA = midAt(5);
      const xGap = midAt(8);
      const xC = midAt(9);
      const xN2 = midAt(12);
      const xEnd = xAt(TITLE_TEXT.length);

      // 1. BACK BOTANICAL LAYER (winding behind stems & card borders)
      drawCubicVine(ctx, [36, 98, 44, 62, xP - 26, 40, xP + 4, baseY - 22], 2.7, 1.8, "#4D795B");
      drawCubicVine(ctx, [xP + 4, baseY - 22, xP + 32, baseY - 38, xT - 18, baseY - 36, xT + 2, baseY - 12], 1.8, 1.6, "#558563");
      drawCubicVine(ctx, [xGap - 6, baseY + 24, xGap + 4, baseY - 4, xC - 6, baseY - 28, xC + 14, baseY - 22], 2.0, 1.5, "#4E7C5D");
      drawCubicVine(ctx, [xN2 - 8, baseY + 18, xN2 + 12, baseY - 16, xEnd + 8, 42, W - 34, 34], 2.2, 1.4, "#5A8968");
      drawCubicVine(ctx, [32, 34, 48, 44, 64, 30, 86, 26], 2.0, 1.1, "#629470");
      drawCubicVine(ctx, [W - 30, 96, W - 48, 86, xEnd - 12, baseY + 28, xN2 + 14, baseY + 20], 2.3, 1.2, "#4F7D5E");

      // Back leaves peeking softly from behind the stems & corners
      drawLeaf(ctx, 40, 74, -2.1, 16, 5.8, "deep");
      drawLeaf(ctx, 56, 36, -0.5, 14, 5.2, "bright");
      drawLeaf(ctx, xP - 18, baseY - 18, -2.5, 14, 5.0, "deep");
      drawLeaf(ctx, xT - 18, baseY - 28, -2.2, 13, 4.6, "deep");
      drawLeaf(ctx, xGap + 4, baseY - 22, -1.1, 13, 4.8, "deep");
      drawLeaf(ctx, xC + 10, baseY - 24, -0.35, 14, 4.8, "bright");
      drawLeaf(ctx, xN2 + 10, baseY - 20, -0.9, 13, 4.8, "deep");
      drawLeaf(ctx, W - 44, 42, -0.3, 15, 5.5, "bright");
      drawLeaf(ctx, W - 48, 88, 2.5, 15, 5.2, "deep");

      // Corner cascading wisteria buds peeking slightly outside
      drawPurpleBud(ctx, 25, 108, 2.3, 9.5, "#9A6EDB");
      drawPurpleBud(ctx, 35, 22, -2.2, 9.0, "#B78FF0");
      drawPurpleBud(ctx, W - 24, 24, -0.5, 9.5, "#8E5ED1");
      drawPurpleBud(ctx, W - 26, 104, 0.7, 9.0, "#BA93F2");

      // 2. ORDERED-DITHERED PLUM SERIF LETTERING LAYER ("petina’s corner")
      textCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      textCtx.clearRect(0, 0, W, H);
      textCtx.font = fontSpec;
      textCtx.textAlign = "left";
      textCtx.textBaseline = "middle";

      // Embossed cream highlight + plum ink fill
      textCtx.fillStyle = "rgba(255, 252, 245, 0.9)";
      textCtx.fillText(TITLE_TEXT, startX, baseY + 1.5);

      const inkGrad = textCtx.createLinearGradient(0, baseY - 24, 0, baseY + 24);
      inkGrad.addColorStop(0, "#2C1446");
      inkGrad.addColorStop(0.55, "#45236E");
      inkGrad.addColorStop(1, "#331752");
      textCtx.fillStyle = inkGrad;
      textCtx.fillText(TITLE_TEXT, startX, baseY);

      // Composite crisp Bayer 4x4 lavender/plum ordered-dither stippling inside letters
      textCtx.save();
      textCtx.globalCompositeOperation = "source-atop";
      const cell = 2;
      for (let py = Math.floor(baseY - 30); py < baseY + 30; py += cell) {
        const yBand = (py - (baseY - 28)) / 56;
        const bRow = ((py / cell) & 3) << 2;
        for (let px = Math.floor(startX - 4); px < xEnd + 4; px += cell) {
          const threshold = BAYER_4X4[bRow | ((px / cell) & 3)]!;
          const topHighlightProb = Math.max(0, 0.56 - yBand * 0.62);
          if (topHighlightProb > threshold) {
            textCtx.fillStyle = yBand < 0.35 ? "rgba(176, 134, 238, 0.48)" : "rgba(128, 82, 194, 0.32)";
            textCtx.fillRect(px, py, cell, cell);
          } else if (yBand > 0.72 && (yBand - 0.5) > threshold) {
            textCtx.fillStyle = "rgba(28, 10, 48, 0.45)";
            textCtx.fillRect(px, py, cell, cell);
          }
        }
      }
      textCtx.restore();

      ctx.drawImage(textLayer, 0, 0, W, H);

      // 3. FOREGROUND VINES TWISTING OVER THE LETTERS + BLOOMING PURPLE FLOWERS
      // Delicate vine wrapping gracefully up & over the left side of 'p' and 't'
      drawCubicVine(ctx, [xP - 10, baseY + 24, xP - 12, baseY + 4, xP + 8, baseY - 2, xP + 2, baseY - 19], 2.0, 1.3, "#629470");
      drawCubicVine(ctx, [xT - 5, baseY + 14, xT + 10, baseY + 2, xT - 7, baseY - 8, xT + 6, baseY - 21], 1.7, 1.15, "#5A8B68");
      // Vine weaving across 'a' -> space -> 'c'
      drawCubicVine(ctx, [xA + 10, baseY + 12, xA + 28, baseY + 18, xGap + 2, baseY + 6, xGap + 4, baseY - 12], 1.65, 1.1, "#669873");
      // Trailing curl weaving around 'r' at right end of "corner"
      drawCubicVine(ctx, [xN2 + 12, baseY + 14, xEnd - 8, baseY + 8, xEnd - 10, baseY - 10, xEnd + 8, baseY - 18], 1.75, 1.1, "#5E906C");

      // Curling fiddlehead tendrils looping around letterforms & edges
      drawTendrilCurl(ctx, xP - 2, baseY - 20, -0.8, 0.95, 1);
      drawTendrilCurl(ctx, xT + 6, baseY - 19, -0.45, 0.85, -1);
      drawTendrilCurl(ctx, xGap + 3, baseY - 11, -1.25, 0.8, 1);
      drawTendrilCurl(ctx, xEnd + 5, baseY - 17, -0.4, 0.95, -1);
      drawTendrilCurl(ctx, 48, 92, 2.35, 1.05, 1);
      drawTendrilCurl(ctx, W - 46, 36, -0.35, 1.05, -1);

      // Foreground dainty leaves resting near blooms
      drawLeaf(ctx, xP + 1, baseY - 19, -0.65, 12, 4.4, "bright");
      drawLeaf(ctx, xT - 7, baseY - 13, -2.55, 11.5, 4.1, "bright");
      drawLeaf(ctx, xC + 1, baseY - 14, -2.4, 11, 4.0, "deep");
      drawLeaf(ctx, xEnd - 1, baseY + 11, 0.55, 11.5, 4.2, "bright");

      // Hero blooming 5-petal purple violets sitting right on the letter stems & corners
      drawVioletBlossom(ctx, 50, 92, 13.5, 0.25, "royal");
      drawVioletBlossom(ctx, 68, 102, 8.5, 0.9, "lavender");

      drawVioletBlossom(ctx, xP - 7, baseY - 15, 10.5, -0.35, "lilac");
      drawVioletBlossom(ctx, xT - 1, baseY - 22, 11.2, 0.3, "royal");
      drawVioletBlossom(ctx, xGap + 2, baseY - 16, 9.6, 0.75, "lavender");
      drawVioletBlossom(ctx, xA + 12, baseY + 13, 7.6, -0.2, "lilac");
      drawVioletBlossom(ctx, xN2 + 12, baseY - 17, 10.6, 0.45, "royal");
      drawVioletBlossom(ctx, xEnd - 2, baseY + 12, 9.2, -0.6, "lavender");

      // Upper-right trailing corner floral cluster
      drawVioletBlossom(ctx, W - 46, 38, 13.2, -0.4, "royal");
      drawVioletBlossom(ctx, W - 64, 28, 8.6, 0.45, "lavender");
      drawPurpleBud(ctx, xT + 14, baseY - 26, -0.3, 7.5, "#B085EA");
      drawPurpleBud(ctx, xC + 17, baseY - 22, -0.4, 7.2, "#C9A6F7");
    };

    renderBotanicalTitle();

    let cancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) renderBotanicalTitle();
      });
    }

    const onResize = () => {
      if (!cancelled) renderBotanicalTitle();
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <div className="relative inline-flex flex-col items-center select-none">
      <style>{`
        @keyframes petinaFloat {
          0% { transform: translate(-50%, -50%) translateY(2px) rotate(-6deg) scale(0.92); opacity: 0.65; }
          100% { transform: translate(-50%, -50%) translateY(-4px) rotate(6deg) scale(1.1); opacity: 0.98; }
        }
      `}</style>
      <div className="relative w-[min(92vw,520px)] border border-[#3E245E]/25 bg-[#FAF7EF]/[0.98] px-4 pb-2.5 pt-2.5 shadow-[0_16px_38px_-12px_rgba(44,22,72,0.34)] sm:px-7 sm:pb-3 sm:pt-3">
        {/* Double interior botanical print rule */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[4px] border border-[#3E245E]/14"
        />

        {/* Illustrated canvas overflows gently so vines & purple flowers spill off margins */}
        <div className="relative mx-auto aspect-[580/132] w-full">
          <h1 className="sr-only">petina&apos;s corner</h1>
          <canvas
            ref={artworkCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-4 -inset-y-2.5 z-10 h-[calc(100%+20px)] w-[calc(100%+32px)] sm:-inset-x-7 sm:-inset-y-3 sm:h-[calc(100%+24px)] sm:w-[calc(100%+56px)]"
          />
          {!reducedMotion &&
            OUTER_BLOSSOMS.map((b, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                className="pointer-events-none absolute z-20 font-mono text-[12px] sm:text-[14px]"
                style={{
                  left: `${b.u * 100}%`,
                  top: `${b.v * 100}%`,
                  color: b.color,
                  animation: `petinaFloat 2.9s ease-in-out ${(-b.phase).toFixed(2)}s infinite alternate`,
                }}
              >
                {b.glyph}
              </span>
            ))}
        </div>

        <div className="relative z-10 mt-1 flex items-center justify-center gap-1.5 whitespace-nowrap font-mono text-[8.5px] tracking-[0.11em] text-[#3E245E]/78 uppercase sm:gap-2 sm:text-[10px] sm:tracking-[0.2em]">
          <span className="text-[#4E9EC9]" aria-hidden="true">
            ₍˄·͈༝·͈˄₎
          </span>
          <span>in hopes of a forever good lovina</span>
          <span className="text-[#9B6BE0]" aria-hidden="true">
            ✿
          </span>
        </div>
      </div>
    </div>
  );
}
