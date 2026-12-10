"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import {
  archiveWorks,
  featuredWorks,
  protoAwards,
  protoExperiences,
  type ProtoProject,
} from "../../studio/studioData";

/* ============================================================================
   TYPOGRAPHY TOKENS — Matching Studio Editorial Grammar
   ============================================================================ */

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

/* Subtle SVG noise fallback used prior to one-time TPDF canvas dither mount */
const FALLBACK_GRAIN_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")";

/* Continuous 15-stop spline-smoothed dawn-to-meadow-to-gallery-white ramp */
const ATMOSPHERIC_BASE_GRADIENT = `linear-gradient(
  to bottom,
  #E6EFF7 0%,
  #EDF3F7 8%,
  #F0F5F8 20%,
  #F4F7F9 30%,
  #F7F8F7 36%,
  #FAF8F2 42%,
  #FAF7EF 50%,
  #F8F5EC 59%,
  #F5F6ED 66%,
  #F1F5F0 71%,
  #EFF4EE 78%,
  #F4F7F3 85%,
  #F7F8F5 90%,
  #FCFDFA 95%,
  #FFFFFF 100%
)`;

/* Deterministic Mulberry32 PRNG for artifact-free 1:1 TPDF film/paper dither */
function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a tileable 128x128 triangular-PDF (TPDF) monochrome dither grain
 * data URL once on mount (<1ms, 0% CPU idle thereafter). Eliminates 8-bit sRGB
 * banding across shallow high-key natural light gradients.
 */
function generateTpdfGrainDataUrl(): string | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rand = createSeededRandom(0x5b2a19d7);

  for (let i = 0; i < data.length; i += 4) {
    // Triangular distribution in [-1, 1] -> lowest noise floor anti-banding dither
    const tri = rand() + rand() - 1;
    const v = Math.max(0, Math.min(255, Math.round(128 + tri * 44)));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = Math.max(0, v - 1); // Whisper-warm archival paper neutrality
    data[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

const SHOWCASE_FEATURED: ProtoProject[] = featuredWorks.slice(0, 2);
const SHOWCASE_INDEX: ProtoProject[] = [
  ...featuredWorks.slice(2, 4),
  ...archiveWorks.slice(0, 2),
];

export default function BgP2SkyGradient() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cloudVeilRef = useRef<HTMLDivElement | null>(null);
  const horizonVeilRef = useRef<HTMLDivElement | null>(null);
  const warmWashRef = useRef<HTMLDivElement | null>(null);
  const meadowWashRef = useRef<HTMLDivElement | null>(null);
  const grainRef = useRef<HTMLDivElement | null>(null);

  // One-time TPDF film/paper grain synthesis (0% CPU idle after mount)
  useEffect(() => {
    const grainEl = grainRef.current;
    if (!grainEl) return;
    const url = generateTpdfGrainDataUrl();
    if (url) {
      grainEl.style.backgroundImage = `url("${url}")`;
      grainEl.style.backgroundSize = "128px 128px";
    }
  }, []);

  // Scroll-coupled GPU parallax (0.4x cloud veils + understated vertical light drift, 0% CPU idle)
  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let rafId = 0;
    let lastScrollY = Number.NaN;
    let containerTop = 0;
    let maxTravel = 1;

    const resetTransforms = () => {
      const zero = "translate3d(0px, 0px, 0)";
      if (cloudVeilRef.current) cloudVeilRef.current.style.transform = zero;
      if (horizonVeilRef.current) horizonVeilRef.current.style.transform = zero;
      if (warmWashRef.current) warmWashRef.current.style.transform = zero;
      if (meadowWashRef.current) meadowWashRef.current.style.transform = zero;
    };

    const applyScroll = (force = false) => {
      rafId = 0;
      if (prefersReducedMotion) {
        resetTransforms();
        return;
      }

      const scrollY = window.scrollY;
      if (!force && scrollY === lastScrollY) return;
      lastScrollY = scrollY;

      const localScroll = Math.max(0, scrollY - containerTop);
      const progress = clamp(localScroll / maxTravel, 0, 1);

      // 0.4x vertical scroll parallax on upper dawn cloud luminance veils
      const cloudY = Math.min(localScroll * 0.4, 460);
      const cloudX = Math.sin(progress * Math.PI) * 18;
      if (cloudVeilRef.current) {
        cloudVeilRef.current.style.transform = `translate3d(${cloudX.toFixed(
          2
        )}px, ${cloudY.toFixed(2)}px, 0)`;
      }

      // Secondary translucent horizon mist plane (0.24x depth lag)
      const horizonY = Math.min(localScroll * 0.24, 290);
      const horizonX = -Math.sin(progress * Math.PI) * 12;
      if (horizonVeilRef.current) {
        horizonVeilRef.current.style.transform = `translate3d(${horizonX.toFixed(
          2
        )}px, ${horizonY.toFixed(2)}px, 0)`;
      }

      // Understated scroll-coupled vertical light drift across warm morning pearl
      const warmY = (progress - 0.5) * 96;
      const warmX = (0.5 - progress) * 26;
      if (warmWashRef.current) {
        warmWashRef.current.style.transform = `translate3d(${warmX.toFixed(
          2
        )}px, ${warmY.toFixed(2)}px, 0)`;
      }

      // Gentle vertical light drift across lower alpine sage-meadow haze
      const meadowY = (progress - 0.78) * 78;
      const meadowX = (progress - 0.78) * 22;
      if (meadowWashRef.current) {
        meadowWashRef.current.style.transform = `translate3d(${meadowX.toFixed(
          2
        )}px, ${meadowY.toFixed(2)}px, 0)`;
      }
    };

    const measure = () => {
      const rect = rootEl.getBoundingClientRect();
      containerTop = rect.top + window.scrollY;
      maxTravel = Math.max(1, rootEl.offsetHeight - window.innerHeight);
      lastScrollY = Number.NaN;
      applyScroll(true);
    };

    const schedule = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => applyScroll(false));
      }
    };

    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      measure();
    };

    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(rootEl);

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", measure);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="relative min-h-[240vh] w-full overflow-x-clip text-[#111215] selection:bg-[#111215] selection:text-white"
      style={{ fontFamily: FONT_SANS }}
    >
      {/* =====================================================================
          ATMOSPHERIC BACKDROP SYSTEM (B2)
          Continuous Dawn Cerulean -> Sunlit Alabaster Pearl -> Alpine Sage -> White
          ===================================================================== */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        {/* Layer 0: Smooth 15-stop spline-eased continuous atmospheric wash */}
        <div
          className="absolute inset-0"
          style={{ backgroundImage: ATMOSPHERIC_BASE_GRADIENT }}
        />

        {/* Layer 1A: Sculpted Dawn Sky Luminance Dome (Top Projects Zone) */}
        <div
          className="absolute inset-x-0 top-0 h-[48%]"
          style={{
            backgroundImage: [
              // Pale cerulean zenith sweep from upper-left
              "radial-gradient(84% 62% at 18% 8%, rgba(198, 220, 239, 0.54) 0%, rgba(217, 232, 245, 0.28) 44%, rgba(237, 243, 247, 0) 78%)",
              // Luminous pale silver-ivory early dawn glow upper-right
              "radial-gradient(64% 52% at 84% 16%, rgba(255, 253, 249, 0.80) 0%, rgba(248, 249, 251, 0.34) 48%, rgba(244, 247, 249, 0) 80%)",
              // Delicate cool sky-mist feather along mid-left
              "radial-gradient(56% 44% at 10% 56%, rgba(212, 229, 242, 0.32) 0%, rgba(237, 243, 247, 0) 74%)",
            ].join(", "),
          }}
        />

        {/* Layer 1B: Whisper-Soft Translucent Cloud Luminance Veils (0.4x Parallax) */}
        <div
          ref={cloudVeilRef}
          className="absolute -inset-x-[6%] -top-[4%] h-[52%] will-change-transform"
          style={{ transform: "translate3d(0px, 0px, 0)" }}
        >
          <svg
            viewBox="0 0 1600 960"
            preserveAspectRatio="xMidYMid slice"
            className="h-full w-full"
          >
            <defs>
              {/* Gaussian-eased radiant cirrus cloud luminance gradients (zero hard rims) */}
              <radialGradient id="b2-cloud-crown-a" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.82" />
                <stop offset="28%" stopColor="#FFFFFF" stopOpacity="0.58" />
                <stop offset="56%" stopColor="#F5F9FC" stopOpacity="0.24" />
                <stop offset="82%" stopColor="#EDF3F7" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#EDF3F7" stopOpacity="0" />
              </radialGradient>

              <radialGradient id="b2-cloud-crown-b" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.72" />
                <stop offset="32%" stopColor="#FAFBFD" stopOpacity="0.44" />
                <stop offset="62%" stopColor="#EEF4F8" stopOpacity="0.16" />
                <stop offset="86%" stopColor="#EDF3F7" stopOpacity="0.03" />
                <stop offset="100%" stopColor="#EDF3F7" stopOpacity="0" />
              </radialGradient>

              <radialGradient id="b2-cloud-shadow-a" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#C3D8EA" stopOpacity="0.30" />
                <stop offset="38%" stopColor="#D4E4F1" stopOpacity="0.16" />
                <stop offset="72%" stopColor="#E4EEF6" stopOpacity="0.05" />
                <stop offset="100%" stopColor="#EDF3F7" stopOpacity="0" />
              </radialGradient>

              <radialGradient id="b2-cloud-warm-edge" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFFDF8" stopOpacity="0.76" />
                <stop offset="34%" stopColor="#FBF9F4" stopOpacity="0.42" />
                <stop offset="68%" stopColor="#F4F7F9" stopOpacity="0.12" />
                <stop offset="100%" stopColor="#F4F7F9" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Upper-left drifting cirrus bank: soft cerulean underbelly + sunlit silver crown */}
            <ellipse
              cx="360"
              cy="178"
              rx="470"
              ry="108"
              transform="rotate(-2.4 360 178)"
              fill="url(#b2-cloud-shadow-a)"
            />
            <ellipse
              cx="420"
              cy="132"
              rx="510"
              ry="118"
              transform="rotate(-1.8 420 132)"
              fill="url(#b2-cloud-crown-a)"
            />
            <ellipse
              cx="235"
              cy="118"
              rx="310"
              ry="74"
              transform="rotate(-3.2 235 118)"
              fill="url(#b2-cloud-crown-b)"
            />

            {/* Sweeping upper-right dawn luminance plume */}
            <ellipse
              cx="1195"
              cy="168"
              rx="520"
              ry="124"
              transform="rotate(2.1 1195 168)"
              fill="url(#b2-cloud-warm-edge)"
            />
            <ellipse
              cx="1340"
              cy="226"
              rx="390"
              ry="92"
              transform="rotate(1.4 1340 226)"
              fill="url(#b2-cloud-shadow-a)"
            />

            {/* Whisper-thin mid-sky altostratus streak across center */}
            <ellipse
              cx="790"
              cy="345"
              rx="640"
              ry="98"
              transform="rotate(-0.9 790 345)"
              fill="url(#b2-cloud-crown-b)"
            />
            <ellipse
              cx="1110"
              cy="430"
              rx="460"
              ry="86"
              transform="rotate(1.2 1110 430)"
              fill="url(#b2-cloud-warm-edge)"
            />

            {/* Lower feathery dawn cirrus wisps drifting behind the archive ledger */}
            <ellipse
              cx="300"
              cy="565"
              rx="530"
              ry="104"
              transform="rotate(-1.6 300 565)"
              fill="url(#b2-cloud-crown-b)"
            />
            <ellipse
              cx="1210"
              cy="635"
              rx="480"
              ry="92"
              transform="rotate(1.4 1210 635)"
              fill="url(#b2-cloud-crown-b)"
            />
            <ellipse
              cx="640"
              cy="690"
              rx="440"
              ry="82"
              transform="rotate(-0.8 640 690)"
              fill="url(#b2-cloud-shadow-a)"
            />
          </svg>
        </div>

        {/* Layer 1C: Secondary Translucent Horizon Mist Ribbon (0.24x Depth Lag) */}
        <div
          ref={horizonVeilRef}
          className="absolute -inset-x-[4%] top-[24%] h-[30%] will-change-transform"
          style={{
            transform: "translate3d(0px, 0px, 0)",
            backgroundImage: [
              "radial-gradient(72% 48% at 32% 48%, rgba(255, 255, 255, 0.56) 0%, rgba(246, 248, 250, 0.22) 48%, rgba(244, 247, 249, 0) 80%)",
              "radial-gradient(66% 44% at 76% 62%, rgba(255, 252, 244, 0.52) 0%, rgba(250, 248, 242, 0.18) 52%, rgba(250, 248, 242, 0) 82%)",
            ].join(", "),
          }}
        />

        {/* Layer 2: Sunlit Alabaster Pearl Champagne Morning Wash (Middle Experience Band) */}
        <div
          ref={warmWashRef}
          className="absolute -inset-x-[6%] top-[37%] h-[39%] will-change-transform"
          style={{
            transform: "translate3d(0px, 0px, 0)",
            backgroundImage: [
              // Raking upper-right morning champagne sunlight bloom
              "radial-gradient(72% 54% at 80% 42%, rgba(245, 227, 190, 0.54) 0%, rgba(249, 239, 215, 0.30) 44%, rgba(248, 245, 236, 0) 78%)",
              // Warm alabaster pearl bounce across left margin
              "radial-gradient(62% 50% at 16% 58%, rgba(248, 236, 209, 0.44) 0%, rgba(250, 246, 236, 0.20) 48%, rgba(250, 248, 242, 0) 78%)",
              // Luminous ivory center sheen lifting contrast cleanly behind typography
              "radial-gradient(48% 36% at 54% 46%, rgba(255, 253, 247, 0.60) 0%, rgba(255, 252, 244, 0) 74%)",
            ].join(", "),
          }}
        />

        {/* Layer 3: Airy Misty Alpine Sage-Meadow Wash (Lower Recognition Band) */}
        <div
          ref={meadowWashRef}
          className="absolute -inset-x-[6%] top-[62%] h-[36%] will-change-transform"
          style={{
            transform: "translate3d(0px, 0px, 0)",
            backgroundImage: [
              // Dew-soft alpine sage mist entering from the left meadow horizon
              "radial-gradient(78% 54% at 22% 50%, rgba(206, 225, 206, 0.52) 0%, rgba(223, 236, 222, 0.28) 46%, rgba(241, 245, 240, 0) 78%)",
              // Complementary valley mist veil spreading across the right
              "radial-gradient(68% 48% at 82% 56%, rgba(215, 231, 216, 0.44) 0%, rgba(232, 241, 231, 0.20) 50%, rgba(247, 248, 245, 0) 80%)",
              // Cool airy alpine highlight across center-top of Recognition
              "radial-gradient(52% 38% at 50% 42%, rgba(250, 252, 249, 0.55) 0%, rgba(247, 248, 245, 0) 76%)",
            ].join(", "),
          }}
        />

        {/* Layer 4: Seamless Lower Veil Resolving into Pure Bright Gallery White for Conwest */}
        <div
          className="absolute inset-x-0 bottom-0 h-[14%]"
          style={{
            backgroundImage:
              "linear-gradient(to bottom, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 48%, rgba(255,255,255,0.88) 82%, #FFFFFF 100%)",
          }}
        />

        {/* Layer 5: Ultra-Fine TPDF Film/Paper Anti-Banding Dither Grain (0% CPU Idle) */}
        <div
          ref={grainRef}
          className="absolute inset-0 opacity-[0.055] mix-blend-soft-light"
          style={{
            backgroundImage: FALLBACK_GRAIN_URI,
            backgroundRepeat: "repeat",
            backgroundSize: "160px 160px",
          }}
        />
      </div>

      {/* =====================================================================
          BAND 1 — PROJECTS
          Floating in Luminous Pale Dawn Cerulean-Mist Sky (#EDF3F7 -> #F4F7F9)
          ===================================================================== */}
      <section
        aria-label="Projects — Dawn Cerulean Sky"
        className="relative z-10 mx-auto w-full max-w-[1280px] px-6 pt-16 pb-24 sm:px-10 md:pt-[76px] md:pb-[108px]"
      >
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#111215]/[0.09] pb-5">
          <h2
            className="text-[clamp(2.5rem,4.4vw,3.9rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
            style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
          >
            Projects
          </h2>
          <p
            className="text-[10.5px] tracking-[0.22em] text-[#536270] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            01 · Dawn Cerulean
          </p>
        </header>

        {/* Two Monumental Featured Gallery Plates */}
        <div className="mt-9 grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-9">
          {SHOWCASE_FEATURED.map((project, idx) => (
            <a
              key={project.name}
              href={project.href}
              target="_blank"
              rel="noreferrer"
              className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#111215]"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[4px] border border-[#111215]/[0.09] bg-white/45 shadow-[0_14px_38px_rgba(24,42,60,0.06)] transition-[border-color,box-shadow] duration-500 group-hover:border-[#111215]/22 group-hover:shadow-[0_22px_50px_rgba(24,42,60,0.11)]">
                {project.image && (
                  <Image
                    src={project.image}
                    alt={project.name}
                    fill
                    quality={90}
                    priority={idx < 2}
                    sizes="(max-width: 768px) 92vw, 600px"
                    className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.025]"
                    style={{
                      objectPosition: project.objectPosition ?? "center",
                    }}
                  />
                )}
              </div>

              <div className="mt-4 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3
                      className="text-[27px] leading-[1.06] tracking-[-0.02em] text-[#111215] transition-transform duration-300 group-hover:translate-x-0.5 sm:text-[31px]"
                      style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                    >
                      {project.name}
                    </h3>
                    <span
                      className="text-[10.5px] tracking-[0.14em] text-[#596673] uppercase"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      {project.discipline}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#4D545E]">
                    {project.line}
                  </p>
                </div>

                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#111215]/14 bg-white/35 text-[13px] text-[#111215] transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:border-[#111215] group-hover:bg-[#111215] group-hover:text-white"
                >
                  ↗
                </span>
              </div>
            </a>
          ))}
        </div>

        {/* Compact Two-Column Hairline Works Index */}
        <div className="mt-10 grid grid-cols-1 border-t border-[#111215]/[0.09] md:grid-cols-2 md:gap-x-10">
          {SHOWCASE_INDEX.map((project) => {
            const inner = (
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h3
                      className="text-[22px] leading-[1.1] tracking-[-0.015em] text-[#111215] transition-transform duration-300 group-hover:translate-x-0.5"
                      style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                    >
                      {project.name}
                    </h3>
                    <span
                      className="text-[10px] tracking-[0.14em] text-[#5C6874] uppercase"
                      style={{ fontFamily: FONT_MONO }}
                    >
                      {project.discipline}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-[13px] text-[#505760]">
                    {project.line}
                  </p>
                </div>

                {project.href && (
                  <span
                    aria-hidden="true"
                    className="mt-1 shrink-0 text-[13px] text-[#536270] transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#111215]"
                  >
                    ↗
                  </span>
                )}
              </div>
            );

            return project.href ? (
              <a
                key={project.name}
                href={project.href}
                target="_blank"
                rel="noreferrer"
                className="group block border-b border-[#111215]/[0.09] px-2 py-4 transition-colors duration-250 hover:bg-white/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#111215]"
              >
                {inner}
              </a>
            ) : (
              <div
                key={project.name}
                className="group border-b border-[#111215]/[0.09] px-2 py-4 transition-colors duration-250 hover:bg-white/35"
              >
                {inner}
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          BAND 2 — EXPERIENCE
          Floating in Sunlit Alabaster Pearl Morning Light (#FAF8F2 -> #F8F5EC)
          ===================================================================== */}
      <section
        aria-label="Experience — Sunlit Alabaster Morning"
        className="relative z-10 mx-auto w-full max-w-[1280px] px-6 pt-10 pb-16 sm:px-10 md:pt-12 md:pb-[64px]"
      >
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#111215]/[0.09] pb-5">
          <h2
            className="text-[clamp(2.5rem,4.4vw,3.9rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
            style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
          >
            Experience
          </h2>
          <p
            className="text-[10.5px] tracking-[0.22em] text-[#6D6352] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            02 · Alabaster Morning
          </p>
        </header>

        <div className="mt-1">
          {protoExperiences.map((exp) => {
            const rowBody = (
              <div className="grid grid-cols-1 items-baseline gap-x-6 gap-y-1 md:grid-cols-[140px_195px_215px_1fr]">
                <span
                  className="text-[11px] tracking-[0.06em] text-[#6C6355] tabular-nums"
                  style={{ fontFamily: FONT_MONO }}
                >
                  {exp.period}
                </span>
                <span
                  className="text-[22px] leading-[1.12] tracking-[-0.015em] text-[#111215] transition-transform duration-300 group-hover:translate-x-0.5"
                  style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                >
                  {exp.company}
                </span>
                <span className="text-[13px] font-medium text-[#35322C]">
                  {exp.role}
                </span>
                <span className="text-[13.5px] leading-snug text-[#5A554C]">
                  {exp.line}
                </span>
              </div>
            );

            return exp.href ? (
              <a
                key={`${exp.company}-${exp.period}`}
                href={exp.href}
                target="_blank"
                rel="noreferrer"
                className="group block border-b border-[#111215]/[0.085] px-2 py-3.5 transition-colors duration-250 hover:bg-white/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#111215]"
              >
                {rowBody}
              </a>
            ) : (
              <div
                key={`${exp.company}-${exp.period}`}
                className="group border-b border-[#111215]/[0.085] px-2 py-3.5 transition-colors duration-250 hover:bg-white/40"
              >
                {rowBody}
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          BAND 3 — RECOGNITION
          Floating in Airy Misty Alpine Sage-Meadow (#F1F5F0 -> #F7F8F5)
          ===================================================================== */}
      <section
        aria-label="Recognition — Misty Alpine Sage"
        className="relative z-10 mx-auto w-full max-w-[1280px] px-6 pt-6 pb-20 sm:px-10 md:pt-7 md:pb-24"
      >
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#111215]/[0.09] pb-5">
          <h2
            className="text-[clamp(2.5rem,4.4vw,3.9rem)] leading-[0.95] tracking-[-0.025em] text-[#111215]"
            style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
          >
            Recognition
          </h2>
          <p
            className="text-[10.5px] tracking-[0.22em] text-[#526354] uppercase"
            style={{ fontFamily: FONT_MONO }}
          >
            03 · Alpine Meadow
          </p>
        </header>

        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {protoAwards.map((award) => (
            <article
              key={award.title}
              className="group relative flex min-h-[152px] flex-col justify-between overflow-hidden rounded-[4px] border border-[#111215]/[0.09] bg-white/52 p-5 shadow-[0_10px_28px_rgba(26,42,30,0.045)] backdrop-blur-[4px] transition-[background-color,border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-[#111215]/18 hover:bg-white/74"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#111215]/15 to-transparent"
              />
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[10.5px] tracking-[0.2em] text-[#546357] uppercase tabular-nums"
                  style={{ fontFamily: FONT_MONO }}
                >
                  {award.year}
                </span>
                <span className="h-1.5 w-1.5 bg-[#111215]/60" />
              </div>

              <div className="mt-6">
                <h3
                  className="text-[21px] leading-[1.12] tracking-[-0.015em] text-[#111215]"
                  style={{ fontFamily: FONT_SERIF, fontWeight: 500 }}
                >
                  {award.title}
                </h3>
                <p className="mt-1.5 text-[12px] tracking-[0.02em] text-[#545D56]">
                  {award.issuer}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* =====================================================================
          SEAMLESS GALLERY WHITE HANDOFF -> CONWEST EDITORIAL
          ===================================================================== */}
      <footer
        aria-label="Gallery white handoff"
        className="relative z-10 mx-auto flex w-full max-w-[1280px] flex-col items-center justify-center px-6 pt-16 pb-32 sm:px-10 md:pt-20 md:pb-44"
      >
        <div
          aria-hidden="true"
          className="h-12 w-px bg-gradient-to-b from-[#111215]/20 to-transparent"
        />
        <p
          className="mt-5 text-[10.5px] tracking-[0.22em] text-[#757980] uppercase"
          style={{ fontFamily: FONT_MONO }}
        >
          Gallery White · Conwest Handoff
        </p>
      </footer>
    </div>
  );
}
