"use client";

import Image from "next/image";

const OUTER_ACCENTS = [
  { u: -0.02, v: 0.2, phase: 0.3, glyph: "✦", color: "#9A6CE0" },
  { u: 0.03, v: 0.86, phase: 1.6, glyph: "♪", color: "#DC7E9A" },
  { u: 0.98, v: 0.14, phase: 2.8, glyph: "✧", color: "#C7A32E" },
  { u: 1.02, v: 0.78, phase: 4.1, glyph: "✦", color: "#4E9EC9" },
] as const;

/**
 * Tactile Japanese cotton-washi crest showcasing the 8x8 Bayer ordered-dithered
 * Nano Banana botanical artwork (`public/secret/petina-crest.png`) of "petina's corner"
 * intertwined with emerald vines and purple flowers, paired with the dedicated subtitle.
 */
export default function PetinaDitherHeader({
  reducedMotion,
}: {
  reducedMotion: boolean;
}) {
  return (
    <div className="relative inline-flex flex-col items-center select-none">
      <style>{`
        @keyframes petinaFloat {
          0% { transform: translate(-50%, -50%) translateY(2px) rotate(-6deg) scale(0.92); opacity: 0.65; }
          100% { transform: translate(-50%, -50%) translateY(-4px) rotate(6deg) scale(1.08); opacity: 0.96; }
        }
      `}</style>
      <div className="relative w-[min(92vw,540px)] border border-[#3E245E]/24 bg-[#FAF7EF]/[0.98] px-4 pb-2.5 pt-2 shadow-[0_16px_38px_-12px_rgba(44,22,72,0.34)] sm:px-7 sm:pb-3 sm:pt-2.5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[4px] border border-[#3E245E]/14"
        />
        <span aria-hidden="true" className="absolute -left-px -top-px h-1.5 w-1.5 bg-[#4E9EC9]" />
        <span aria-hidden="true" className="absolute -right-px -top-px h-1.5 w-1.5 bg-[#DC7E9A]" />
        <span aria-hidden="true" className="absolute -bottom-px -left-px h-1.5 w-1.5 bg-[#C7A32E]" />
        <span aria-hidden="true" className="absolute -bottom-px -right-px h-1.5 w-1.5 bg-[#8D5CD4]" />

        <div className="relative mx-auto w-full">
          <h1 className="sr-only">petina&apos;s corner</h1>
          <Image
            src="/secret/petina-crest.png"
            alt=""
            aria-hidden="true"
            width={448}
            height={88}
            unoptimized
            loading="eager"
            className="mx-auto block h-auto w-full [image-rendering:pixelated]"
          />
          {!reducedMotion &&
            OUTER_ACCENTS.map((item, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                className="pointer-events-none absolute z-20 font-mono text-[11px] sm:text-[13px]"
                style={{
                  left: `${item.u * 100}%`,
                  top: `${item.v * 100}%`,
                  color: item.color,
                  animation: `petinaFloat 2.8s ease-in-out ${(-item.phase).toFixed(2)}s infinite alternate`,
                }}
              >
                {item.glyph}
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
