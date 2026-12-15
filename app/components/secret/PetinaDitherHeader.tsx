"use client";

import { useEffect, useRef } from "react";

/** 8x8 Bayer ordered-dither threshold matrix normalized on [0, 1). */
const BAYER_8X8 = new Float32Array([
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64));

const SPARKLES = [
  { u: 0.05, v: 0.34, phase: 0.2, glyph: "✦", color: "#4E9EC9" },
  { u: 0.13, v: 0.78, phase: 1.7, glyph: "♪", color: "#DC7E9A" },
  { u: 0.24, v: 0.18, phase: 2.8, glyph: "✧", color: "#C7A32E" },
  { u: 0.76, v: 0.18, phase: 0.9, glyph: "✦", color: "#DC7E9A" },
  { u: 0.87, v: 0.76, phase: 3.3, glyph: "♪", color: "#4E9EC9" },
  { u: 0.95, v: 0.36, phase: 4.9, glyph: "♫", color: "#54B689" },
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

/**
 * Tactile Japanese cotton-washi crest framing a one-shot baked 8x8 Bayer
 * ordered-dither "petina" serif wordmark in deep violet-plum ink (#311A4A)
 * with lavender/sky/sakura stipple fringes and the "in hopes of a forever good lovina" caption.
 */
export default function PetinaDitherHeader({
  reducedMotion,
}: {
  reducedMotion: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const maskCanvas = document.createElement("canvas");
    const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
    if (!maskCtx) return;

    const bake = (w: number, h: number) => {
      const cssW = Math.max(200, Math.round(w));
      const cssH = Math.max(54, Math.round(h));
      const cellPx = cssW < 360 ? 1.65 : 1.9;
      const gridW = Math.max(106, Math.round(cssW / cellPx));
      const gridH = Math.max(30, Math.round(cssH / cellPx));

      canvas.width = gridW;
      canvas.height = gridH;
      maskCanvas.width = gridW;
      maskCanvas.height = gridH;

      maskCtx.clearRect(0, 0, gridW, gridH);
      const fontSize = Math.round(gridH * 0.78);
      maskCtx.font = `400 ${fontSize}px ${resolveDisplaySerif()}`;
      maskCtx.textAlign = "center";
      maskCtx.textBaseline = "middle";

      const cx = gridW * 0.5;
      const cy = gridH * 0.52;

      maskCtx.save();
      maskCtx.shadowColor = "rgba(86, 48, 134, 0.92)";
      maskCtx.shadowBlur = Math.max(2.5, gridH * 0.13);
      maskCtx.fillStyle = "rgba(74, 40, 118, 0.56)";
      maskCtx.fillText("petina", cx, cy);
      maskCtx.restore();

      maskCtx.fillStyle = "#311a4a";
      maskCtx.fillText("petina", cx, cy);

      const raw = maskCtx.getImageData(0, 0, gridW, gridH).data;
      const out = ctx.createImageData(gridW, gridH);
      const dst = out.data;

      for (let y = 0; y < gridH; y += 1) {
        const yOff = y * gridW;
        const bayerRow = (y & 7) << 3;
        for (let x = 0; x < gridW; x += 1) {
          const idx = yOff + x;
          const p = idx << 2;
          const cov = (raw[p + 3] ?? 0) / 255;
          if (cov <= 0.025) {
            dst[p + 3] = 0;
            continue;
          }
          if (cov >= 0.72) {
            dst[p] = 54;
            dst[p + 1] = 28;
            dst[p + 2] = 84;
            dst[p + 3] = 255;
            continue;
          }
          const threshold = BAYER_8X8[bayerRow | (x & 7)]!;
          if (cov > threshold) {
            const isVioletFringe = cov < 0.48;
            const isSkyTip = cov < 0.22 && (x + y) % 5 === 0;
            const isPinkTip = cov < 0.2 && (x + y) % 7 === 0;
            if (isPinkTip) {
              dst[p] = 216;
              dst[p + 1] = 118;
              dst[p + 2] = 162;
              dst[p + 3] = 228;
            } else if (isSkyTip) {
              dst[p] = 86;
              dst[p + 1] = 152;
              dst[p + 2] = 208;
              dst[p + 3] = 228;
            } else if (isVioletFringe) {
              dst[p] = 122;
              dst[p + 1] = 76;
              dst[p + 2] = 184;
              dst[p + 3] = 238;
            } else {
              dst[p] = 58;
              dst[p + 1] = 31;
              dst[p + 2] = 92;
              dst[p + 3] = 250;
            }
          } else {
            dst[p + 3] = 0;
          }
        }
      }

      ctx.putImageData(out, 0, 0);
    };

    const rect = wrap.getBoundingClientRect();
    let curW = rect.width || 300;
    let curH = rect.height || 66;
    bake(curW, curH);

    let cancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) bake(curW, curH);
      });
    }

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect;
        if (box && box.width > 0 && box.height > 0) {
          curW = box.width;
          curH = box.height;
          bake(curW, curH);
        }
      });
      ro.observe(wrap);
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, []);

  return (
    <div className="relative inline-flex flex-col items-center select-none">
      <style>{`
        @keyframes petinaFloat {
          0% { transform: translate(-50%, -50%) translateY(2px) scale(0.9); opacity: 0.58; }
          100% { transform: translate(-50%, -50%) translateY(-4px) scale(1.12); opacity: 0.96; }
        }
      `}</style>
      <div className="relative border border-[#311A4A]/22 bg-[#F7F4EC]/[0.97] px-4 pb-2 pt-2.5 shadow-[0_14px_34px_-12px_rgba(20,33,26,0.34)] sm:px-8 sm:pb-2.5 sm:pt-3">
        {/* Stepped corner ticks matching washi stationery craft */}
        <span aria-hidden="true" className="absolute -left-px -top-px h-1.5 w-1.5 bg-[#4E9EC9]" />
        <span aria-hidden="true" className="absolute -right-px -top-px h-1.5 w-1.5 bg-[#DC7E9A]" />
        <span aria-hidden="true" className="absolute -bottom-px -left-px h-1.5 w-1.5 bg-[#C7A32E]" />
        <span aria-hidden="true" className="absolute -bottom-px -right-px h-1.5 w-1.5 bg-[#9678D3]" />

        <div
          ref={wrapRef}
          className="relative mx-auto h-[52px] w-[min(74vw,300px)] sm:h-[64px] sm:w-[320px]"
        >
          <h1 className="sr-only">petina</h1>
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="relative z-10 block h-full w-full [image-rendering:pixelated]"
          />
          {!reducedMotion &&
            SPARKLES.map((s, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                className="pointer-events-none absolute z-20 font-mono text-[12px] font-bold sm:text-[13px]"
                style={{
                  left: `${s.u * 100}%`,
                  top: `${s.v * 100}%`,
                  color: s.color,
                  animation: `petinaFloat 2.6s ease-in-out ${(-s.phase).toFixed(2)}s infinite alternate`,
                }}
              >
                {s.glyph}
              </span>
            ))}
        </div>

        <div className="mt-0.5 flex items-center justify-center gap-1.5 whitespace-nowrap font-mono text-[8.5px] tracking-[0.11em] text-[#311A4A]/72 uppercase sm:gap-2 sm:text-[10px] sm:tracking-[0.18em]">
          <span className="text-[#4E9EC9]" aria-hidden="true">
            ₍˄·͈༝·͈˄₎
          </span>
          <span>in hopes of a forever good lovina</span>
          <span className="text-[#DC7E9A]" aria-hidden="true">
            ♪
          </span>
        </div>
      </div>
    </div>
  );
}
