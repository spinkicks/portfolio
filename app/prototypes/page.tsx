"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import {
  PROTOTYPE_CATALOG,
  PROTOTYPE_CATEGORIES,
  getPrototypesByCategory,
  isPrototypeCategory,
  type PrototypeCategory,
  type PrototypeId,
  type PrototypeMeta,
} from "../components/prototypes/types";

function PrototypeLoading() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F8F7F4] text-[#55575F]">
      <span className="font-mono text-xs tracking-[0.22em] uppercase">
        Loading prototype…
      </span>
    </div>
  );
}

// Horizontal Projects (3)
const HorizontalP1Cinema = dynamic(
  () => import("../components/prototypes/horizontal/HorizontalP1Cinema"),
  { ssr: false, loading: PrototypeLoading }
);
const HorizontalP2VelocitySkew = dynamic(
  () => import("../components/prototypes/horizontal/HorizontalP2VelocitySkew"),
  { ssr: false, loading: PrototypeLoading }
);
const HorizontalP3DepthArc = dynamic(
  () => import("../components/prototypes/horizontal/HorizontalP3DepthArc"),
  { ssr: false, loading: PrototypeLoading }
);

// More Projects / Archive (3)
const MoreP1SwissLedger = dynamic(
  () => import("../components/prototypes/archive/MoreP1SwissLedger"),
  { ssr: false, loading: PrototypeLoading }
);
const MoreP2SplitCanvas = dynamic(
  () => import("../components/prototypes/archive/MoreP2SplitCanvas"),
  { ssr: false, loading: PrototypeLoading }
);
const MoreP3TwoColDirectory = dynamic(
  () => import("../components/prototypes/archive/MoreP3TwoColDirectory"),
  { ssr: false, loading: PrototypeLoading }
);

// Positions (5)
const PositionsP1FlowingMenu = dynamic(
  () => import("../components/prototypes/positions/PositionsP1FlowingMenu"),
  { ssr: false, loading: PrototypeLoading }
);
const PositionsP2TimelineArc = dynamic(
  () => import("../components/prototypes/positions/PositionsP2TimelineArc"),
  { ssr: false, loading: PrototypeLoading }
);
const PositionsP3CardDeck = dynamic(
  () => import("../components/prototypes/positions/PositionsP3CardDeck"),
  { ssr: false, loading: PrototypeLoading }
);
const PositionsP4MagneticSplit = dynamic(
  () => import("../components/prototypes/positions/PositionsP4MagneticSplit"),
  { ssr: false, loading: PrototypeLoading }
);
const PositionsP5AcousticDial = dynamic(
  () => import("../components/prototypes/positions/PositionsP5AcousticDial"),
  { ssr: false, loading: PrototypeLoading }
);

// Awards (5)
const AwardsP1ThreeMedallions = dynamic(
  () => import("../components/prototypes/awards/AwardsP1ThreeMedallions"),
  { ssr: false, loading: PrototypeLoading }
);
const AwardsP2HoloFoil = dynamic(
  () => import("../components/prototypes/awards/AwardsP2HoloFoil"),
  { ssr: false, loading: PrototypeLoading }
);
const AwardsP3DraggableScatter = dynamic(
  () => import("../components/prototypes/awards/AwardsP3DraggableScatter"),
  { ssr: false, loading: PrototypeLoading }
);
const AwardsP4SpotlightGrid = dynamic(
  () => import("../components/prototypes/awards/AwardsP4SpotlightGrid"),
  { ssr: false, loading: PrototypeLoading }
);
const AwardsP5CrestShowcase = dynamic(
  () => import("../components/prototypes/awards/AwardsP5CrestShowcase"),
  { ssr: false, loading: PrototypeLoading }
);

// Linked Natural Backgrounds (6)
const BgP1HangingVines = dynamic(
  () => import("../components/prototypes/backgrounds/BgP1HangingVines"),
  { ssr: false, loading: PrototypeLoading }
);
const BgP2SkyGradient = dynamic(
  () => import("../components/prototypes/backgrounds/BgP2SkyGradient"),
  { ssr: false, loading: PrototypeLoading }
);
const BgP3ForestHorizon = dynamic(
  () => import("../components/prototypes/backgrounds/BgP3ForestHorizon"),
  { ssr: false, loading: PrototypeLoading }
);
const BgP4LeafShadows = dynamic(
  () => import("../components/prototypes/backgrounds/BgP4LeafShadows"),
  { ssr: false, loading: PrototypeLoading }
);
const BgP5TopoContours = dynamic(
  () => import("../components/prototypes/backgrounds/BgP5TopoContours"),
  { ssr: false, loading: PrototypeLoading }
);
const BgP6MistPetals = dynamic(
  () => import("../components/prototypes/backgrounds/BgP6MistPetals"),
  { ssr: false, loading: PrototypeLoading }
);

function renderActivePrototype(id: PrototypeId) {
  switch (id) {
    case "h1":
      return <HorizontalP1Cinema key="h1" />;
    case "h2":
      return <HorizontalP2VelocitySkew key="h2" />;
    case "h3":
      return <HorizontalP3DepthArc key="h3" />;
    case "m1":
      return <MoreP1SwissLedger key="m1" />;
    case "m2":
      return <MoreP2SplitCanvas key="m2" />;
    case "m3":
      return <MoreP3TwoColDirectory key="m3" />;
    case "p1":
      return <PositionsP1FlowingMenu key="p1" />;
    case "p2":
      return <PositionsP2TimelineArc key="p2" />;
    case "p3":
      return <PositionsP3CardDeck key="p3" />;
    case "p4":
      return <PositionsP4MagneticSplit key="p4" />;
    case "p5":
      return <PositionsP5AcousticDial key="p5" />;
    case "a1":
      return <AwardsP1ThreeMedallions key="a1" />;
    case "a2":
      return <AwardsP2HoloFoil key="a2" />;
    case "a3":
      return <AwardsP3DraggableScatter key="a3" />;
    case "a4":
      return <AwardsP4SpotlightGrid key="a4" />;
    case "a5":
      return <AwardsP5CrestShowcase key="a5" />;
    case "b1":
      return <BgP1HangingVines key="b1" />;
    case "b2":
      return <BgP2SkyGradient key="b2" />;
    case "b3":
      return <BgP3ForestHorizon key="b3" />;
    case "b4":
      return <BgP4LeafShadows key="b4" />;
    case "b5":
      return <BgP5TopoContours key="b5" />;
    case "b6":
      return <BgP6MistPetals key="b6" />;
  }
}

function resolveActivePrototype(
  tabParam: string | null,
  vParam: string | null
): PrototypeMeta {
  const normalizedTab = tabParam?.toLowerCase() ?? null;
  const normalizedV = vParam?.toLowerCase() ?? null;

  const validTab: PrototypeCategory | null =
    normalizedTab && isPrototypeCategory(normalizedTab) ? normalizedTab : null;

  const matchedById = normalizedV
    ? PROTOTYPE_CATALOG.find((item) => item.id === normalizedV)
    : undefined;

  if (matchedById && (!validTab || matchedById.category === validTab)) {
    return matchedById;
  }

  if (validTab) {
    const firstInCategory = PROTOTYPE_CATALOG.find(
      (item) => item.category === validTab
    );
    if (firstInCategory) return firstInCategory;
  }

  return PROTOTYPE_CATALOG[0];
}

function resetScrollToTop() {
  if (typeof window !== "undefined") {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }
}

function PrototypesWorkbench() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const isEmbed = searchParams.get("embed") === "1";
  const activeItem = resolveActivePrototype(
    searchParams.get("tab"),
    searchParams.get("v")
  );
  const activeCategory = activeItem.category;
  const categoryVariants = getPrototypesByCategory(activeCategory);

  const activeIndex = PROTOTYPE_CATALOG.findIndex(
    (item) => item.id === activeItem.id
  );
  const prevItem =
    PROTOTYPE_CATALOG[
      (activeIndex - 1 + PROTOTYPE_CATALOG.length) % PROTOTYPE_CATALOG.length
    ];
  const nextItem =
    PROTOTYPE_CATALOG[(activeIndex + 1) % PROTOTYPE_CATALOG.length];

  useEffect(() => {
    resetScrollToTop();
    document.title = `${activeItem.code} · ${activeItem.title} — Prototypes`;
  }, [activeItem.code, activeItem.id, activeItem.title]);

  function navigateToPrototype(target: PrototypeMeta) {
    const params = new URLSearchParams();
    params.set("tab", target.category);
    params.set("v", target.id);
    if (isEmbed) {
      params.set("embed", "1");
    }
    resetScrollToTop();
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function handleSelectCategory(category: PrototypeCategory) {
    if (category === activeCategory) return;
    const first = getPrototypesByCategory(category)[0];
    if (first) {
      navigateToPrototype(first);
    }
  }

  const embedHref = `${pathname}?tab=${activeItem.category}&v=${activeItem.id}&embed=1`;

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-[#F8F7F4] text-[#111215]">
      {!isEmbed && (
        <header
          aria-label="Prototypes workbench navigation"
          className="fixed inset-x-0 top-0 z-50 h-[52px] border-b border-[#111215]/10 bg-[#FAF9F5]/85 text-[#111215] shadow-[0_1px_10px_rgba(17,18,21,0.04)] backdrop-blur-md"
        >
          <div className="mx-auto flex h-full w-full max-w-[1680px] items-center justify-between gap-3 px-4 sm:px-6">
            {/* Left: Studio back link */}
            <div className="flex shrink-0 items-center gap-3">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#111215]/12 bg-white/70 px-3 py-1 font-mono text-[11px] tracking-[0.08em] text-[#111215] transition-colors hover:border-[#111215]/30 hover:bg-white"
              >
                <span aria-hidden="true">←</span>
                <span>Studio</span>
              </Link>
              <span
                aria-hidden="true"
                className="hidden h-4 w-px bg-[#111215]/12 md:inline-block"
              />
            </div>

            {/* Center: Category tabs */}
            <nav
              aria-label="Prototype categories"
              className="flex min-w-0 flex-1 items-center justify-start gap-1 overflow-x-auto md:justify-center"
            >
              {PROTOTYPE_CATEGORIES.map((cat) => {
                const isActive = cat.id === activeCategory;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelectCategory(cat.id)}
                    aria-pressed={isActive}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium tracking-[-0.01em] whitespace-nowrap transition-colors ${
                      isActive
                        ? "bg-[#111215] text-[#FAF9F5]"
                        : "text-[#111215]/68 hover:bg-[#111215]/6 hover:text-[#111215]"
                    }`}
                  >
                    {cat.label}{" "}
                    <span
                      className={`font-mono text-[10.5px] ${
                        isActive ? "text-[#FAF9F5]/75" : "text-[#111215]/45"
                      }`}
                    >
                      ({cat.count})
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right: Variant selector pills */}
            <div
              role="group"
              aria-label="Active category variants"
              className="flex shrink-0 items-center gap-1"
            >
              {categoryVariants.map((variant) => {
                const isSelected = variant.id === activeItem.id;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => navigateToPrototype(variant)}
                    aria-pressed={isSelected}
                    title={`${variant.code}: ${variant.title} — ${variant.tagline}`}
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] tracking-[0.06em] transition-colors ${
                      isSelected
                        ? "border-[#111215] bg-[#111215] text-[#FAF9F5]"
                        : "border-[#111215]/15 bg-white/65 text-[#111215]/75 hover:border-[#111215]/35 hover:bg-white hover:text-[#111215]"
                    }`}
                  >
                    {variant.code}
                  </button>
                );
              })}
            </div>
          </div>
        </header>
      )}

      {/* Full-bleed prototype canvas: zero clipping so position: sticky works natively */}
      <main className="relative min-h-screen w-full">
        {renderActivePrototype(activeItem.id)}
      </main>

      {!isEmbed && (
        <footer className="border-t border-[#111215]/10 bg-[#F3F1EC] px-6 py-8 text-[#111215]">
          <div className="mx-auto flex w-full max-w-[1440px] flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#111215] px-1.5 py-0.5 font-mono text-[10px] tracking-[0.1em] text-[#FAF9F5]">
                  {activeItem.code}
                </span>
                <span className="text-sm font-medium text-[#111215]">
                  {activeItem.title}
                </span>
                <span className="font-mono text-[11px] text-[#55575F]">
                  {activeIndex + 1} / {PROTOTYPE_CATALOG.length}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#55575F]">
                {activeItem.tagline}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => navigateToPrototype(prevItem)}
                className="rounded-full border border-[#111215]/15 bg-white/80 px-3 py-1.5 font-mono text-[11px] text-[#111215] transition-colors hover:border-[#111215]/35 hover:bg-white"
              >
                ← {prevItem.code}
              </button>
              <button
                type="button"
                onClick={() => navigateToPrototype(nextItem)}
                className="rounded-full border border-[#111215]/15 bg-white/80 px-3 py-1.5 font-mono text-[11px] text-[#111215] transition-colors hover:border-[#111215]/35 hover:bg-white"
              >
                {nextItem.code} →
              </button>
              <Link
                href={embedHref}
                className="rounded-full border border-[#111215]/12 px-3 py-1.5 font-mono text-[11px] text-[#55575F] transition-colors hover:border-[#111215]/30 hover:text-[#111215]"
              >
                Clean view
              </Link>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

export default function PrototypesPage() {
  return (
    <Suspense fallback={<PrototypeLoading />}>
      <PrototypesWorkbench />
    </Suspense>
  );
}
