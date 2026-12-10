export type PrototypeCategory =
  | "horizontal"
  | "archive"
  | "positions"
  | "awards"
  | "backgrounds";

export type PrototypeId =
  | "h1"
  | "h2"
  | "h3"
  | "m1"
  | "m2"
  | "m3"
  | "p1"
  | "p2"
  | "p3"
  | "p4"
  | "p5"
  | "a1"
  | "a2"
  | "a3"
  | "a4"
  | "a5"
  | "b1"
  | "b2"
  | "b3"
  | "b4"
  | "b5"
  | "b6";

export interface PrototypeMeta {
  id: PrototypeId;
  category: PrototypeCategory;
  code: string;
  title: string;
  tagline: string;
}

export interface PrototypeCategoryMeta {
  id: PrototypeCategory;
  label: string;
  count: number;
}

export const PROTOTYPE_CATEGORIES: readonly PrototypeCategoryMeta[] = [
  { id: "horizontal", label: "Horizontal", count: 3 },
  { id: "archive", label: "More Projects", count: 3 },
  { id: "positions", label: "Positions", count: 5 },
  { id: "awards", label: "Awards", count: 5 },
  { id: "backgrounds", label: "Backgrounds", count: 6 },
] as const;

export const PROTOTYPE_CATALOG: readonly PrototypeMeta[] = [
  // Horizontal Projects (3)
  {
    id: "h1",
    category: "horizontal",
    code: "H1",
    title: "Cinema Parallax Frames",
    tagline:
      "Edge-to-edge 74vw editorial plates with opposing inner parallax",
  },
  {
    id: "h2",
    category: "horizontal",
    code: "H2",
    title: "Velocity Skew Strip",
    tagline: "Scroll-velocity inertia skew across staggered editorial frames",
  },
  {
    id: "h3",
    category: "horizontal",
    code: "H3",
    title: "Perspective Depth Arc",
    tagline: "3D angled runway bringing the active project into center focus",
  },

  // More Projects / Archive (3)
  {
    id: "m1",
    category: "archive",
    code: "M1",
    title: "Tight Swiss Ledger",
    tagline:
      "Ultra-compact 52px rows built for 15+ projects + velocity-tilted uncropped preview",
  },
  {
    id: "m2",
    category: "archive",
    code: "M2",
    title: "Split Sticky Easel",
    tagline:
      "Compact title index paired with a full uncropped sticky gallery easel",
  },
  {
    id: "m3",
    category: "archive",
    code: "M3",
    title: "Two-Column Directory",
    tagline:
      "Half-height 2-column architectural grid with floating uncropped hover card",
  },

  // Positions (5)
  {
    id: "p1",
    category: "positions",
    code: "P1",
    title: "Flowing Ink Ribbon",
    tagline:
      "ReactBits FlowingMenu-inspired directional curtain marquee on hover",
  },
  {
    id: "p2",
    category: "positions",
    code: "P2",
    title: "Horizon Time Scrubber",
    tagline:
      "Interactive 2022–2026 magnetic timeline rail with gliding dossier",
  },
  {
    id: "p3",
    category: "positions",
    code: "P3",
    title: "3D Stacked Role Deck",
    tagline: "Tactile perspective-fanned career cards with spring swap physics",
  },
  {
    id: "p4",
    category: "positions",
    code: "P4",
    title: "Magnetic Split Index",
    tagline:
      "Full-width serif roles with sibling dimming & hairline reveal mask",
  },
  {
    id: "p5",
    category: "positions",
    code: "P5",
    title: "Acoustic Vernier Dial",
    tagline:
      "Dieter Rams precision frequency/year dial gliding smoothly between roles",
  },

  // Awards (5)
  {
    id: "a1",
    category: "awards",
    code: "A1",
    title: "Three.js Crystal Medallions",
    tagline:
      "Live 3D interactive optical-glass & brushed-gold rotating plaques",
  },
  {
    id: "a2",
    category: "awards",
    code: "A2",
    title: "Holographic Foil 3D Tilt",
    tagline:
      "Pointer-tracked spring 3D tilt plaques with champagne-sage prismatic sheen",
  },
  {
    id: "a3",
    category: "awards",
    code: "A3",
    title: "Archival Tabletop Scatter",
    tagline:
      "Interactive fanned award seals with spring hover spread & click focus",
  },
  {
    id: "a4",
    category: "awards",
    code: "A4",
    title: "Luminous Border-Beam Grid",
    tagline:
      "Architectural 2×2 hairline vault with tracing pearlescent light beams",
  },
  {
    id: "a5",
    category: "awards",
    code: "A5",
    title: "Ceremonial Crest Showcase",
    tagline:
      "Bespoke vector award seals with parallax depth & editorial scale",
  },

  // Linked Natural Backgrounds (6)
  {
    id: "b1",
    category: "backgrounds",
    code: "B1",
    title: "Hanging Vines & Warm Plaster",
    tagline:
      "Sunlit bone-linen with swaying botanical willow/ivy border tendrils",
  },
  {
    id: "b2",
    category: "backgrounds",
    code: "B2",
    title: "Dawn-to-Meadow Sky Flow",
    tagline:
      "Seamless pale cerulean → warm pearl → misty sage atmospheric wash",
  },
  {
    id: "b3",
    category: "backgrounds",
    code: "B3",
    title: "Distant Watercolor Pine Margins",
    tagline:
      "Whisper-soft sumi-e pine silhouettes & valley mist along outer seams",
  },
  {
    id: "b4",
    category: "backgrounds",
    code: "B4",
    title: "Sunlit Window Leaf Shadows",
    tagline:
      "Live WebGL2 plaster wall with gently swaying dappled olive shadows",
  },
  {
    id: "b5",
    category: "backgrounds",
    code: "B5",
    title: "Alpine Topographic Contours",
    tagline:
      "Animated hairline elevation contours flowing seamlessly across sections",
  },
  {
    id: "b6",
    category: "backgrounds",
    code: "B6",
    title: "Suyari-Gasumi Mist & Pollen",
    tagline:
      "Kōzo paper with drifting horizontal mist bands & golden sunlit motes",
  },
] as const;

export function isPrototypeCategory(value: string): value is PrototypeCategory {
  return PROTOTYPE_CATEGORIES.some((cat) => cat.id === value);
}

export function getPrototypesByCategory(
  category: PrototypeCategory
): PrototypeMeta[] {
  return PROTOTYPE_CATALOG.filter((item) => item.category === category);
}
