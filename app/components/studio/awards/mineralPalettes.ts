import type { MineralPalette } from "./arenaTypes";

/**
 * Five zero-gold natural alpine mineral stone palettes matching `protoAwards` in order:
 * 0: 2nd Place, HackTX 2026 — Volcanic Alpine Basalt & Silver-Mist Quartzite
 * 1: 1st Place, FinTech Hackathon — Celadon Alpine Jade
 * 2: Grand Prize, Synovate — Glacier Sea-Glass & River Slate
 * 3: Eagle Scout — Moss Agate & Forest Pine
 * 4: President's Volunteer Service Award — River Travertine & Frosted Sage Quartz
 */
export const MINERAL_PALETTES: MineralPalette[] = [
  {
    // 0: 2nd Place, HackTX 2026 — Volcanic Alpine Basalt & Silver-Mist Quartzite (Silver Birch / Eucalyptus Leaf Sprig)
    id: "alpine-basalt",
    pattern: "basalt",
    seed: 7923,
    stoneBase: [86, 94, 102],
    stoneDeep: [40, 47, 55],
    stoneVein: [62, 70, 79],
    stoneHighlight: [158, 168, 178],
    sheenHex: 0xc4d0dc,
    emissiveHex: 0x192028,
    dewTintHex: 0x9ab0c4,
    clearcoat: 0.76,
    clearcoatRoughness: 0.14,
    baseRoughness: 0.31,
    inlayCenter: "#FAFBF9",
    inlayMid: "#EEF0EE",
    inlayEdge: "#D8DCDF",
    inlayWashInner: "rgba(92, 108, 124, 0.24)",
    inlayWashOuter: "rgba(92, 108, 124, 0.03)",
    inlayRingOuter: "rgba(44, 58, 72, 0.64)",
    inlayRingInner: "rgba(44, 58, 72, 0.32)",
    inkTitle: "#111820",
    inkIssuer: "#19242E",
    inkBotanicalDark: "#16222E",
    inkBotanicalMid: "#445A6E",
    inkYear: "#223342",
    rearInk: "#E4EBF2",
    rearHighlight: "rgba(18, 26, 36, 0.70)",
  },
  {
    // 1: 1st Place, FinTech Hackathon — Celadon Alpine Jade (Pressed Alpine Fern & Ginkgo)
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
    // 2: Grand Prize, Synovate — Glacier Sea-Glass & River Slate (Mountain Cedar & Mist Sprig)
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
    // 3: Eagle Scout — Moss Agate & Forest Pine (Pine Bough & Mountain Crest)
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
    // Luminous frosted-jade incised hallmark on dark moss agate (museum carved stone contrast)
    rearInk: "#E6F2E9",
    rearHighlight: "rgba(15, 32, 22, 0.72)",
  },
  {
    // 4: President's Volunteer Service Award — River Travertine & Frosted Sage Quartz (Olive / Laurel Sprig)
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
