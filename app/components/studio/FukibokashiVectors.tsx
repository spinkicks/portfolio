"use client";

export interface SvgLayerSpec {
  svg: string;
  texWidth: number;
  texHeight: number;
  /** Original full SVG viewBox dimensions for CSS preserveAspectRatio="slice" layout parity */
  baseViewBoxW: number;
  baseViewBoxH: number;
  /** Tight cropped viewBox region actually rasterized into the texture */
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

export interface SwallowInstanceSpec {
  /** Sprite cell index in SWALLOW_ATLAS_SVG (0..4) */
  cell: 0 | 1 | 2 | 3 | 4;
  /** Mirror horizontally around sprite center (also mirrors local beak heading X) */
  flipX: boolean;
  /** Base position in 1600x900 SVG viewBox coordinates */
  cx: number;
  cy: number;
  /** Base scale */
  scale: number;
  /** Base rotation in degrees (screen Y-down: negative pitches right-facing nose up; positive pitches left-facing nose up) */
  baseRotDeg: number;
  /** Continuous forward glide speed along exact beak heading in SVG units/sec */
  speed: number;
  /** Subtle organic vertical wing-glide oscillation amplitude (SVG units) & angular frequency */
  bobAmp: number;
  bobFreq: number;
  phase: number;
  /** Relative depth multiplier for pointer look-around parallax */
  parallaxDepth: number;
}

/**
 * Far-mid stratum of horizontal cream *suyari-gasumi* woodblock wind ribbons.
 * Pre-rasterized ONCE at 2x resolution over a tight cropped viewBox (3080x400)
 * for razor-sharp GPU rendering with zero ongoing SVG DOM or CPU rasterization.
 */
export const FAR_RIBBONS_SPEC: SvgLayerSpec = {
  texWidth: 3080,
  texHeight: 400,
  baseViewBoxW: 1920,
  baseViewBoxH: 900,
  cropX: 500,
  cropY: 360,
  cropW: 1540,
  cropH: 200,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" width="3080" height="400" viewBox="500 360 1540 200">
  <defs>
    <linearGradient id="suyariFarFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F5F0DF"/>
      <stop offset="62%" stop-color="#EFE8D4"/>
      <stop offset="88%" stop-color="#D7DDD6"/>
      <stop offset="100%" stop-color="#BAC9CC"/>
    </linearGradient>
  </defs>
  <g fill="url(#suyariFarFill)" stroke="#233D55" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round">
    <path d="M 556 396 C 618 393, 720 391, 845 391 C 920 391, 976 393, 988 396 C 993 398, 974 401, 922 402 C 882 403, 850 403, 838 405 C 833 406, 858 407, 892 408 C 922 409, 934 411, 928 413 C 916 416, 844 417, 742 416 C 652 415, 588 412, 558 409 C 548 406, 548 399, 556 396 Z"/>
    <path d="M 1340 405 C 1412 401, 1524 400, 1638 402 C 1692 403, 1720 406, 1718 409 C 1715 413, 1656 415, 1572 415 C 1488 415, 1414 413, 1362 411 C 1336 410, 1332 407, 1340 405 Z"/>
    <path d="M 1112 496 C 1126 492, 1218 488, 1346 487 C 1418 486, 1470 484, 1506 482 C 1546 480, 1592 477, 1664 475 C 1762 472, 1878 471, 1986 474 C 2012 476, 2022 486, 2018 497 C 2014 508, 2002 516, 1986 518 C 1906 521, 1812 522, 1724 520 C 1652 518, 1606 514, 1564 512 C 1510 510, 1438 511, 1384 512 C 1346 513, 1332 510, 1348 508 C 1366 506, 1398 506, 1412 504 C 1362 503, 1296 504, 1236 504 C 1170 504, 1118 501, 1112 496 Z"/>
    <path d="M 1168 500 C 1272 499, 1408 499, 1538 503 C 1648 506, 1785 512, 1968 513" fill="none" stroke="#6E8CA0" stroke-width="1.2" opacity="0.45"/>
    <path d="M 1492 522 C 1544 518, 1642 516, 1756 517 C 1838 518, 1898 521, 1906 525 C 1912 528, 1852 531, 1752 531 C 1642 531, 1538 528, 1496 525 C 1488 524, 1488 523, 1492 522 Z"/>
  </g>
</svg>`,
};

/**
 * Nearer mid-foreground stratum of horizontal *suyari-gasumi* wind ribbons.
 * Pre-rasterized ONCE at 2x resolution over a tight cropped viewBox (2720x800).
 */
export const NEAR_RIBBONS_SPEC: SvgLayerSpec = {
  texWidth: 2720,
  texHeight: 800,
  baseViewBoxW: 1920,
  baseViewBoxH: 900,
  cropX: -120,
  cropY: 300,
  cropW: 1360,
  cropH: 400,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" width="2720" height="800" viewBox="-120 300 1360 400">
  <defs>
    <linearGradient id="suyariNearFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F6F1E0"/>
      <stop offset="58%" stop-color="#EFE8D4"/>
      <stop offset="86%" stop-color="#D7DDD5"/>
      <stop offset="100%" stop-color="#B8C8CC"/>
    </linearGradient>
  </defs>
  <g fill="url(#suyariNearFill)" stroke="#1D364E" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round">
    <path d="M -96 324 C 32 320, 184 319, 326 321 C 422 323, 496 326, 514 330 C 522 332, 502 336, 444 337 C 392 338, 356 338, 344 340 C 338 342, 366 343, 396 345 C 412 346, 412 349, 394 351 C 362 354, 286 354, 224 353 C 194 353, 186 355, 204 357 C 228 359, 256 361, 252 364 C 246 367, 152 368, 32 366 C -32 365, -74 362, -96 360 C -114 357, -118 348, -115 339 C -112 331, -106 326, -96 324 Z"/>
    <path d="M -60 356 C 48 358, 154 359, 232 361" fill="none" stroke="#6A899D" stroke-width="1.15" opacity="0.48"/>
    <path d="M 294 608 C 346 604, 442 602, 558 603 C 646 604, 728 607, 748 611 C 756 613, 732 616, 676 617 C 626 618, 594 618, 586 620 C 582 622, 616 623, 646 625 C 656 626, 648 629, 620 630 C 548 632, 424 631, 336 626 C 296 623, 282 612, 294 608 Z"/>
    <path d="M 744 657 C 792 652, 892 650, 1006 651 C 1094 652, 1172 655, 1196 659 C 1204 661, 1176 665, 1112 666 C 1026 668, 904 669, 816 666 C 758 664, 734 660, 744 657 Z"/>
  </g>
</svg>`,
};

/**
 * 5 museum-grade Japanese woodblock *tsubame* (barn swallows) packed into a single
 * 5-cell horizontal sprite atlas (2560x512, 512x512 per bird covering local [-120..+120]).
 * Each swallow is drawn as an independent GPU-transformed quad with zero SVG re-rasterization.
 */
export const SWALLOW_ATLAS_HALF_UNIT = 120;
export const SWALLOW_ATLAS_CELL_COUNT = 5;
export const SWALLOW_ATLAS_WIDTH = 2560;
export const SWALLOW_ATLAS_HEIGHT = 512;

/**
 * Exact normalized tail-to-beak forward heading vectors measured directly from
 * each cell's SVG geometry (screen Y-down coordinates):
 * - Cell 0: tail (-81, 0)     -> beak (+45, -5)  => facing RIGHT
 * - Cell 1: tail (-89, -5.5)  -> beak (+49, -1)  => facing RIGHT
 * - Cell 2: tail (+99, +11)   -> beak (-49, -10) => facing LEFT (Hero)
 * - Cell 3: tail (-81, +4)    -> beak (+45, -5)  => facing RIGHT
 * - Cell 4: tail (+93, -36)   -> beak (-45, +5)  => facing LEFT
 */
export const SWALLOW_CELL_BEAK_DIRS: readonly (readonly [number, number])[] = [
  [0.9992, -0.0397],
  [0.9995, 0.0326],
  [-0.9901, -0.1405],
  [0.9975, -0.0712],
  [-0.9586, 0.2848],
] as const;

/**
 * 6 living barn swallows soaring continuously in BOTH opposing directions:
 * - 3 swallows facing upper-right, gliding smoothly UP-RIGHT along their exact beaks
 * - 3 swallows facing upper-left, gliding smoothly UP-LEFT along their exact beaks
 */
export const SWALLOW_INSTANCES: readonly SwallowInstanceSpec[] = [
  // UP-RIGHT gliders (cells 0, 1, 3 naturally face right)
  {
    cell: 0,
    flipX: false,
    cx: 620,
    cy: 515,
    scale: 0.78,
    baseRotDeg: -12,
    speed: 46,
    bobAmp: 4.5,
    bobFreq: 1.15,
    phase: 0.2,
    parallaxDepth: 0.75,
  },
  {
    cell: 1,
    flipX: false,
    cx: 815,
    cy: 695,
    scale: 0.92,
    baseRotDeg: -10,
    speed: 54,
    bobAmp: 5.5,
    bobFreq: 1.0,
    phase: 2.1,
    parallaxDepth: 1.0,
  },
  {
    cell: 3,
    flipX: false,
    cx: 970,
    cy: 365,
    scale: 0.74,
    baseRotDeg: -14,
    speed: 42,
    bobAmp: 4.0,
    bobFreq: 1.25,
    phase: 4.0,
    parallaxDepth: 0.65,
  },
  // UP-LEFT gliders (cell 2 Hero, cell 4 pitched up-left, and mirrored distant cell 0)
  {
    cell: 2,
    flipX: false,
    cx: 1210,
    cy: 585,
    scale: 1.12,
    baseRotDeg: 4,
    speed: 58,
    bobAmp: 6.0,
    bobFreq: 0.92,
    phase: 1.0,
    parallaxDepth: 1.25,
  },
  {
    cell: 4,
    flipX: false,
    cx: 1385,
    cy: 485,
    scale: 0.9,
    baseRotDeg: 25,
    speed: 50,
    bobAmp: 5.0,
    bobFreq: 1.08,
    phase: 3.3,
    parallaxDepth: 0.95,
  },
  {
    cell: 0,
    flipX: true,
    cx: 915,
    cy: 265,
    scale: 0.62,
    baseRotDeg: 10,
    speed: 38,
    bobAmp: 3.5,
    bobFreq: 1.32,
    phase: 5.1,
    parallaxDepth: 0.55,
  },
] as const;

export const SWALLOW_ATLAS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${SWALLOW_ATLAS_WIDTH}" height="${SWALLOW_ATLAS_HEIGHT}" viewBox="0 0 1200 240">
  <!-- Cell 0: Bird 0 -->
  <g transform="translate(120, 120)">
    <path d="M 8 -6 C -4 -22, -24 -36, -46 -42 C -36 -26, -24 -14, -14 -4 C -20 -6, -26 -10, -28 -14 C -20 -4, -10 2, 2 4 Z" fill="#11253B"/>
    <path d="M 38 -3 L 45 -5 L 38 -8 C 34 -14, 24 -16, 14 -12 C 2 -8, -12 -6, -28 -6 C -46 -6, -64 -9, -82 -14 C -68 -5, -52 0, -38 2 C -52 5, -68 9, -80 14 C -60 11, -40 8, -22 6 C -4 9, 14 9, 26 4 C 33 1, 37 -1, 38 -3 Z" fill="#0D1E32"/>
    <path d="M 18 1 C 10 18, -4 38, -24 54 C -32 60, -38 64, -44 66 C -38 56, -32 48, -28 42 C -32 45, -34 46, -34 45 C -24 34, -16 24, -12 16 C -16 19, -18 20, -18 19 C -10 12, -2 6, 4 1 Z" fill="#0A1829"/>
    <path d="M 12 4 C 2 18, -10 34, -26 49" fill="none" stroke="#3C5E7A" stroke-width="1.6" stroke-linecap="round" opacity="0.72"/>
    <path d="M 6 6 C -2 18, -12 31, -24 42" fill="none" stroke="#32536E" stroke-width="1.15" stroke-linecap="round" opacity="0.65"/>
    <path d="M 35 -4 C 32 1, 24 5, 16 5 C 21 2, 26 -1, 35 -4 Z" fill="#E5E1D2" opacity="0.92"/>
    <path d="M 28 -10 C 18 -13, 6 -10, -4 -6 C 8 -6, 20 -6, 28 -10 Z" fill="#2E4F6C" opacity="0.75"/>
  </g>
  <!-- Cell 1: Bird 1 -->
  <g transform="translate(360, 120)">
    <path d="M 14 -6 C 2 -22, -16 -34, -38 -40 C -28 -25, -18 -14, -8 -4 Z" fill="#12263D"/>
    <path d="M 42 -2 L 49 -1 L 42 -7 C 37 -14, 26 -16, 15 -12 C 3 -8, -12 -6, -30 -7 C -48 -8, -68 -12, -88 -19 C -72 -8, -56 -1, -40 1 C -56 3, -74 5, -90 8 C -68 9, -46 8, -26 6 C -6 10, 16 11, 30 5 C 37 2, 40 0, 42 -2 Z" fill="#0E1F33"/>
    <path d="M 20 2 C 12 22, -4 44, -24 62 C -32 69, -40 74, -46 76 C -40 65, -34 55, -28 47 C -33 50, -35 51, -35 50 C -26 39, -18 28, -13 19 C -17 22, -20 23, -20 22 C -11 14, -3 7, 4 1 Z" fill="#0A1829"/>
    <path d="M 13 6 C 4 22, -10 40, -28 58" fill="none" stroke="#426684" stroke-width="1.9" stroke-linecap="round" opacity="0.78"/>
    <path d="M 7 7 C -2 21, -13 36, -27 49" fill="none" stroke="#345672" stroke-width="1.3" stroke-linecap="round" opacity="0.72"/>
    <path d="M 2 7 C -6 18, -14 29, -24 38" fill="none" stroke="#2E4E69" stroke-width="1.1" stroke-linecap="round" opacity="0.65"/>
    <path d="M 38 -3 C 34 3, 24 7, 14 7 C 19 3, 27 0, 38 -3 Z" fill="#E7E3D4" opacity="0.94"/>
  </g>
  <!-- Cell 2: Bird 2 (Hero) -->
  <g transform="translate(600, 120)">
    <path d="M -6 -10 C 6 -28, 28 -46, 56 -60 C 62 -63, 67 -64, 68 -62 C 62 -52, 52 -42, 44 -34 C 48 -36, 50 -36, 48 -33 C 38 -24, 28 -16, 22 -10 C 26 -12, 27 -11, 25 -9 C 16 -3, 8 2, 0 5 Z" fill="#102338"/>
    <path d="M 2 -10 C 16 -24, 34 -40, 56 -54" fill="none" stroke="#3F6380" stroke-width="1.7" stroke-linecap="round" opacity="0.78"/>
    <path d="M 6 -6 C 18 -18, 32 -30, 48 -41" fill="none" stroke="#335470" stroke-width="1.2" stroke-linecap="round" opacity="0.7"/>
    <path d="M -42 -11 L -49 -10 L -42 -6 C -38 2, -28 8, -16 11 C -2 14, 14 14, 32 13 C 52 12, 74 14, 96 18 C 78 10, 62 6, 48 4 C 66 2, 84 2, 102 4 C 80 -1, 58 -3, 38 -3 C 22 -6, 8 -12, -8 -15 C -22 -18, -36 -17, -42 -11 Z" fill="#0D1E31"/>
    <path d="M -22 4 C -30 22, -26 48, -14 74 C -8 86, -2 95, 3 99 C 4 86, 2 74, 0 64 C 4 68, 5 69, 5 67 C 4 54, 2 42, 2 32 C 5 35, 7 35, 6 33 C 5 22, 6 12, 8 5 Z" fill="#091626"/>
    <path d="M -17 14 C -20 34, -14 58, -3 84" fill="none" stroke="#426785" stroke-width="2.0" stroke-linecap="round" opacity="0.82"/>
    <path d="M -11 14 C -12 32, -8 52, 0 71" fill="none" stroke="#345672" stroke-width="1.35" stroke-linecap="round" opacity="0.74"/>
    <path d="M -5 13 C -5 27, -2 41, 2 54" fill="none" stroke="#2C4C67" stroke-width="1.1" stroke-linecap="round" opacity="0.65"/>
    <path d="M -39 -7 C -34 -1, -26 4, -18 5 C -22 0, -28 -5, -39 -7 Z" fill="#EDE8D8" opacity="0.96"/>
    <path d="M 10 11 C 22 10, 34 8, 46 6 C 36 12, 22 14, 10 11 Z" fill="#E5E1D2" opacity="0.92"/>
    <path d="M -32 -13 C -20 -16, -6 -14, 6 -9 C -6 -9, -20 -9, -32 -13 Z" fill="#325573" opacity="0.72"/>
  </g>
  <!-- Cell 3: Bird 3 -->
  <g transform="translate(840, 120)">
    <path d="M 8 -5 C -4 -22, -24 -36, -46 -40 C -34 -24, -22 -12, -10 -2 Z" fill="#112439"/>
    <path d="M 38 -3 L 45 -5 L 38 -8 C 33 -14, 22 -16, 12 -11 C 0 -7, -14 -5, -30 -5 C -48 -5, -66 -7, -84 -10 C -68 -2, -52 2, -38 3 C -52 7, -66 12, -78 18 C -58 14, -38 10, -20 7 C -2 10, 16 9, 28 4 C 34 1, 37 -1, 38 -3 Z" fill="#0D1E31"/>
    <path d="M 18 2 C 12 20, -2 40, -20 56 C -26 62, -32 65, -36 67 C -30 56, -24 46, -20 39 C -24 41, -26 42, -25 40 C -17 30, -10 20, -6 12 Z" fill="#091727"/>
    <path d="M 12 6 C 4 21, -8 37, -22 51" fill="none" stroke="#3B5D79" stroke-width="1.5" stroke-linecap="round" opacity="0.72"/>
    <path d="M 35 -4 C 31 1, 24 5, 16 5 C 21 2, 26 -1, 35 -4 Z" fill="#E5E1D2" opacity="0.9"/>
  </g>
  <!-- Cell 4: Bird 4 -->
  <g transform="translate(1080, 120)">
    <path d="M -12 -8 C -4 -30, 12 -52, 34 -70 C 39 -74, 43 -75, 44 -72 C 38 -59, 32 -46, 26 -35 C 30 -38, 32 -38, 30 -35 C 24 -24, 18 -14, 14 -6 Z" fill="#0F2237"/>
    <path d="M -4 -10 C 4 -28, 18 -47, 34 -64" fill="none" stroke="#3E617E" stroke-width="1.6" stroke-linecap="round" opacity="0.76"/>
    <path d="M -38 2 L -45 5 L -38 7 C -32 13, -20 15, -6 13 C 10 11, 26 5, 44 -2 C 62 -9, 80 -18, 96 -28 C 78 -22, 62 -17, 48 -14 C 64 -23, 78 -33, 90 -44 C 70 -35, 50 -25, 32 -16 C 14 -12, -4 -9, -18 -7 C -29 -6, -36 -2, -38 2 Z" fill="#0E1F33"/>
    <path d="M -8 8 C 0 26, 16 44, 42 54 C 50 57, 56 58, 60 57 C 48 48, 38 40, 30 33 C 34 34, 36 34, 34 32 C 24 23, 16 14, 12 7 Z" fill="#0A1829"/>
    <path d="M -2 12 C 8 26, 22 40, 44 50" fill="none" stroke="#3B5D7A" stroke-width="1.6" stroke-linecap="round" opacity="0.76"/>
    <path d="M -34 5 C -27 10, -18 11, -9 10 C -16 7, -24 5, -34 5 Z" fill="#EAE5D5" opacity="0.95"/>
    <path d="M 14 4 C 24 0, 34 -5, 44 -10 C 35 -1, 24 4, 14 4 Z" fill="#E5E1D2" opacity="0.9"/>
  </g>
</svg>`;

/**
 * Lush, dense dark-indigo bottom-right *susuki* pampas hillside silhouette.
 * Pre-rasterized ONCE at 2x resolution over its tight bottom-right crop (1480x720)
 * for crisp feathery plumes with minimal GPU fillrate.
 */
export const PAMPAS_REEDS_SPEC: SvgLayerSpec = {
  texWidth: 1480,
  texHeight: 720,
  baseViewBoxW: 1600,
  baseViewBoxH: 900,
  cropX: 940,
  cropY: 600,
  cropW: 740,
  cropH: 360,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1480" height="720" viewBox="940 600 740 360">
  <g transform="translate(86, 118) scale(0.95, 0.87)">
    <g fill="#1B344D" opacity="0.76">
      <path d="M 1018 924 Q 1140 894, 1290 870 Q 1450 844, 1635 808 L 1635 936 L 990 936 Z"/>
      <path d="M 1072 912 C 1044 876, 996 850, 938 836 C 986 856, 1026 882, 1054 914 Z"/>
      <path d="M 1144 906 C 1114 862, 1060 828, 996 806 C 1048 834, 1094 868, 1126 908 Z"/>
      <path d="M 1236 896 C 1202 842, 1144 800, 1074 772 C 1130 808, 1180 850, 1216 900 Z"/>
      <path d="M 1336 884 C 1302 824, 1240 776, 1168 742 C 1226 784, 1278 832, 1316 888 Z"/>
      <path d="M 1432 870 C 1398 804, 1338 750, 1262 710 C 1322 758, 1374 814, 1412 874 Z"/>
      <path d="M 1528 854 C 1494 780, 1434 722, 1358 676 C 1416 730, 1470 792, 1508 858 Z"/>
      <path d="M 1610 838 C 1576 760, 1520 696, 1448 648 C 1502 706, 1554 772, 1590 842 Z"/>
    </g>
    <path d="M 992 936 C 1056 916, 1124 898, 1196 884 C 1268 870, 1342 856, 1414 838 C 1488 820, 1562 794, 1636 764 L 1636 938 Z" fill="#0D1E32"/>
    <g fill="#0E1F34">
      <path d="M 1030 926 C 1006 902, 972 882, 926 870 C 966 888, 996 908, 1020 929 Z"/>
      <path d="M 1066 922 C 1038 890, 996 864, 944 848 C 986 870, 1022 896, 1054 925 Z"/>
      <path d="M 1104 918 C 1076 880, 1032 848, 976 828 C 1020 854, 1058 886, 1092 920 Z"/>
      <path d="M 1136 914 C 1116 876, 1084 844, 1040 818 C 1074 850, 1102 882, 1126 916 Z"/>
      <path d="M 1170 910 C 1138 862, 1086 824, 1022 798 C 1074 830, 1118 870, 1156 912 Z"/>
      <path d="M 1206 904 C 1174 848, 1118 806, 1050 776 C 1106 812, 1154 858, 1194 906 Z"/>
      <path d="M 1232 900 C 1214 852, 1184 808, 1140 772 C 1172 814, 1200 858, 1222 902 Z"/>
      <path d="M 1264 896 C 1230 836, 1172 788, 1102 754 C 1158 796, 1208 844, 1250 898 Z"/>
      <path d="M 1294 892 C 1272 836, 1236 786, 1186 744 C 1222 792, 1256 842, 1282 894 Z"/>
      <path d="M 1326 886 C 1292 820, 1232 768, 1160 730 C 1218 776, 1270 830, 1312 888 Z"/>
      <path d="M 1354 880 C 1334 820, 1302 766, 1256 718 C 1290 772, 1320 828, 1342 882 Z"/>
      <path d="M 1386 874 C 1352 804, 1294 746, 1220 704 C 1278 756, 1330 814, 1372 876 Z"/>
      <path d="M 1418 866 C 1396 796, 1354 734, 1296 686 C 1340 744, 1378 806, 1406 868 Z"/>
      <path d="M 1450 858 C 1416 782, 1358 720, 1286 672 C 1342 730, 1394 794, 1436 860 Z"/>
      <path d="M 1480 850 C 1460 774, 1424 708, 1372 654 C 1410 716, 1442 784, 1468 852 Z"/>
      <path d="M 1512 842 C 1478 760, 1422 694, 1350 642 C 1408 704, 1458 774, 1498 844 Z"/>
      <path d="M 1542 832 C 1522 752, 1488 682, 1438 624 C 1474 690, 1506 762, 1530 834 Z"/>
      <path d="M 1574 822 C 1542 738, 1488 668, 1418 612 C 1474 678, 1522 750, 1560 824 Z"/>
      <path d="M 1606 812 C 1584 730, 1548 658, 1496 600 C 1532 668, 1564 742, 1592 814 Z"/>
      <path d="M 1632 800 C 1608 720, 1570 648, 1520 588 C 1556 658, 1590 732, 1618 802 Z"/>
      <path d="M 1126 918 C 1166 878, 1218 848, 1278 830 C 1226 856, 1180 888, 1140 920 Z"/>
      <path d="M 1214 906 C 1258 858, 1316 822, 1384 796 C 1326 828, 1274 868, 1228 908 Z"/>
      <path d="M 1304 892 C 1352 840, 1414 796, 1486 764 C 1424 804, 1368 850, 1318 894 Z"/>
      <path d="M 1396 874 C 1446 816, 1510 768, 1584 730 C 1520 778, 1462 826, 1410 876 Z"/>
      <path d="M 1482 852 C 1528 794, 1582 746, 1642 706 C 1588 756, 1542 806, 1496 854 Z"/>
    </g>
    <g fill="none" stroke="#0C1B2D" stroke-linecap="round">
      <path d="M 1010 928 Q 982 896, 932 882" stroke-width="1.4"/>
      <path d="M 1088 920 Q 1052 872, 988 844" stroke-width="1.6"/>
      <path d="M 1160 912 Q 1122 852, 1050 816" stroke-width="1.8"/>
      <path d="M 1246 898 Q 1206 830, 1128 784" stroke-width="1.9"/>
      <path d="M 1344 882 Q 1304 806, 1220 752" stroke-width="2.0"/>
      <path d="M 1438 864 Q 1396 780, 1308 720" stroke-width="2.1"/>
      <path d="M 1526 840 Q 1484 750, 1394 684" stroke-width="2.1"/>
      <path d="M 1598 818 Q 1556 726, 1468 656" stroke-width="2.1"/>
    </g>
    <g stroke="#0D1E32" stroke-linecap="round" fill="none">
      <path d="M 1122 910 Q 1072 852, 986 834" stroke-width="1.7"/>
      <g stroke-width="1.05" opacity="0.92">
        <path d="M 1076 862 Q 1044 842, 1010 832"/>
        <path d="M 1064 855 Q 1030 836, 994 828"/>
        <path d="M 1050 848 Q 1016 832, 980 826"/>
        <path d="M 1036 843 Q 1002 829, 968 825"/>
        <path d="M 1020 838 Q 990 827, 958 827"/>
        <path d="M 1068 860 Q 1036 849, 1004 844"/>
        <path d="M 1052 852 Q 1020 844, 988 840"/>
        <path d="M 1034 845 Q 1004 840, 974 839"/>
      </g>
      <path d="M 1244 894 Q 1196 816, 1112 778" stroke-width="1.8"/>
      <g stroke-width="1.1" opacity="0.94">
        <path d="M 1198 828 Q 1166 798, 1130 780"/>
        <path d="M 1186 816 Q 1152 788, 1114 772"/>
        <path d="M 1172 805 Q 1138 780, 1100 767"/>
        <path d="M 1158 796 Q 1124 773, 1086 763"/>
        <path d="M 1142 787 Q 1110 768, 1076 761"/>
        <path d="M 1188 824 Q 1154 806, 1118 794"/>
        <path d="M 1170 810 Q 1136 794, 1102 787"/>
        <path d="M 1150 798 Q 1118 786, 1086 781"/>
      </g>
      <path d="M 1378 868 Q 1326 768, 1236 720" stroke-width="1.95"/>
      <g stroke-width="1.15" opacity="0.95">
        <path d="M 1330 786 Q 1296 750, 1256 726"/>
        <path d="M 1318 773 Q 1282 738, 1240 717"/>
        <path d="M 1304 760 Q 1266 728, 1224 710"/>
        <path d="M 1288 748 Q 1250 720, 1210 705"/>
        <path d="M 1272 737 Q 1236 713, 1198 702"/>
        <path d="M 1320 780 Q 1284 758, 1244 742"/>
        <path d="M 1300 764 Q 1264 744, 1226 733"/>
        <path d="M 1280 749 Q 1244 734, 1208 726"/>
      </g>
      <path d="M 1484 844 Q 1434 732, 1344 666" stroke-width="2.0"/>
      <g stroke-width="1.15" opacity="0.96">
        <path d="M 1438 750 Q 1404 708, 1364 676"/>
        <path d="M 1424 733 Q 1388 694, 1348 666"/>
        <path d="M 1410 718 Q 1372 682, 1332 656"/>
        <path d="M 1394 703 Q 1356 670, 1318 648"/>
        <path d="M 1378 690 Q 1342 662, 1304 644"/>
        <path d="M 1426 742 Q 1390 716, 1352 696"/>
        <path d="M 1408 724 Q 1370 700, 1334 684"/>
        <path d="M 1388 706 Q 1352 686, 1316 674"/>
      </g>
      <path d="M 1574 818 Q 1528 694, 1440 620" stroke-width="2.1"/>
      <g stroke-width="1.2" opacity="0.96">
        <path d="M 1530 714 Q 1496 668, 1456 632"/>
        <path d="M 1516 696 Q 1482 652, 1442 620"/>
        <path d="M 1502 680 Q 1466 638, 1426 609"/>
        <path d="M 1486 664 Q 1450 626, 1412 601"/>
        <path d="M 1470 650 Q 1436 616, 1398 596"/>
        <path d="M 1520 706 Q 1484 676, 1446 652"/>
        <path d="M 1502 686 Q 1466 658, 1430 640"/>
        <path d="M 1482 666 Q 1448 644, 1412 628"/>
      </g>
      <path d="M 1628 796 Q 1588 688, 1518 626" stroke-width="1.9"/>
      <g stroke-width="1.1" opacity="0.92">
        <path d="M 1592 706 Q 1562 666, 1528 636"/>
        <path d="M 1578 688 Q 1546 650, 1512 624"/>
        <path d="M 1562 672 Q 1530 638, 1496 614"/>
        <path d="M 1582 698 Q 1550 672, 1516 654"/>
        <path d="M 1562 678 Q 1530 656, 1498 642"/>
      </g>
    </g>
  </g>
</svg>`,
};

/**
 * Generates the seamless 512x512 handmade kōzo washi paper + baren grain tile ONCE
 * on an offscreen 2D canvas for upload to a repeating WebGL2 multiply texture.
 */
export function createWashiGrainCanvas(size = 512): HTMLCanvasElement {
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext("2d");
  if (!ctx) return tile;

  ctx.fillStyle = "#FAF7EE";
  ctx.fillRect(0, 0, size, size);

  let seed = 133791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 1. Fine organic paper tooth + horizontal woodblock baren grain bias
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    const rowWave =
      Math.sin((y / size) * Math.PI * 24) * 3.5 +
      Math.sin((y / size) * Math.PI * 67 + 1.3) * 2.0;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n = (rand() - 0.5) * 30 + rowWave;
      data[idx] = Math.max(0, Math.min(255, 246 + n * 0.92));
      data[idx + 1] = Math.max(0, Math.min(255, 241 + n * 0.94));
      data[idx + 2] = Math.max(0, Math.min(255, 228 + n * 1.02));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // 2. Authentic long tangled kōzo mulberry fibers (wrapped seamlessly across edges)
  ctx.lineCap = "round";
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 34;
    const angle = (rand() - 0.5) * 1.15 + (rand() > 0.72 ? Math.PI * 0.5 : 0);
    const cx = x + Math.cos(angle) * len * 0.5 + (rand() - 0.5) * 6;
    const cy = y + Math.sin(angle) * len * 0.5 + (rand() - 0.5) * 6;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;

    const isWarmBark = rand() > 0.75;
    ctx.strokeStyle = isWarmBark
      ? `rgba(116, 98, 72, ${0.11 + rand() * 0.15})`
      : `rgba(54, 72, 88, ${0.08 + rand() * 0.12})`;
    ctx.lineWidth = 0.45 + rand() * 0.75;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        if (
          x + ox < -40 ||
          x + ox > size + 40 ||
          y + oy < -40 ||
          y + oy > size + 40
        ) {
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(cx + ox, cy + oy, ex + ox, ey + oy);
        ctx.stroke();
      }
    }
  }

  // 3. Subtle horizontal baren pressure lines
  for (let i = 0; i < 70; i++) {
    const y = rand() * size;
    ctx.strokeStyle = `rgba(38, 62, 84, ${0.035 + rand() * 0.05})`;
    ctx.lineWidth = 0.6 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + (rand() - 0.5) * 2.5);
    ctx.stroke();
  }

  return tile;
}

/**
 * Rasterizes an SVG string ONCE onto an offscreen 2D canvas at exact target pixel
 * dimensions so WebGL2 can upload it as a premultiplied mipmapped TEXTURE_2D.
 */
export async function rasterizeSvgToCanvas(
  svgMarkup: string,
  width: number,
  height: number
): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.decoding = "async";
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  await img.decode();

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
  }
  return canvas;
}

/**
 * Ultra-crisp high-resolution GPU texture dimensions for the monumental
 * luxury editorial "David Ordonez" cloud-canyon wordmark.
 */
export const DAVID_ORDONEZ_WORDMARK_WIDTH = 2560;
export const DAVID_ORDONEZ_WORDMARK_HEIGHT = 900;

const WORDMARK_KERNING: Record<string, number> = {
  Da: -0.03,
  av: -0.028,
  vi: -0.01,
  id: -0.008,
  "d ": -0.04,
  " O": -0.04,
  Or: -0.018,
  rd: -0.016,
  do: -0.014,
  on: -0.008,
  ne: -0.008,
  ez: -0.006,
};

interface PositionedGlyph {
  char: string;
  x: number;
}

function measureKernedWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
  trackingEm: number
): { totalWidth: number; advances: number[] } {
  const chars = Array.from(text);
  const advances: number[] = [];
  let totalWidth = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const w = ch === " " ? fontSize * 0.24 : ctx.measureText(ch).width;
    let extra = 0;
    if (i < chars.length - 1) {
      const pair = ch + chars[i + 1];
      const kernEm = WORDMARK_KERNING[pair] ?? 0;
      extra = (trackingEm + kernEm) * fontSize;
    }
    const adv = w + extra;
    advances.push(adv);
    totalWidth += adv;
  }

  return { totalWidth, advances };
}

function layoutKernedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  fontSize: number,
  trackingEm: number
): PositionedGlyph[] {
  const chars = Array.from(text);
  const { totalWidth, advances } = measureKernedWidth(
    ctx,
    text,
    fontSize,
    trackingEm
  );

  let cursorX = centerX - totalWidth * 0.5;
  const positioned: PositionedGlyph[] = [];
  for (let i = 0; i < chars.length; i++) {
    positioned.push({ char: chars[i], x: cursorX });
    cursorX += advances[i];
  }
  return positioned;
}

/**
 * Renders the monumental, pure luxury editorial "David Ordonez" wordmark
 * ONCE onto a high-res offscreen canvas (2560x900) for WebGL2 GPU upload.
 *
 * Waits cleanly for the loaded Cormorant Garamond editorial serif via
 * `document.fonts`, auto-fits to exact edge-to-edge proportions with hand-tuned
 * optical kerning, and finishes every serif curve in deep Prussian-indigo
 * woodblock ink (#12253E) with a luminous warm kōzo-cream atmospheric rim halo
 * (#F5EFE0) so it harmonizes 1:1 with the Kawase Hasui woodblock print.
 */
export async function createDavidOrdonezWordmarkCanvas(): Promise<HTMLCanvasElement> {
  const width = DAVID_ORDONEZ_WORDMARK_WIDTH;
  const height = DAVID_ORDONEZ_WORDMARK_HEIGHT;

  const computed = window.getComputedStyle(document.body);
  const cormorant = computed.getPropertyValue("--font-cormorant").trim();
  const harvey = computed.getPropertyValue("--font-harvey").trim();
  const familyList = [
    cormorant,
    harvey,
    '"Cormorant Garamond"',
    "Didot",
    '"Bodoni MT"',
    "Georgia",
    "serif",
  ]
    .filter(Boolean)
    .join(", ");

  if (document.fonts) {
    try {
      await Promise.allSettled([
        document.fonts.load(`600 380px ${familyList}`, "David Ordonez"),
        document.fonts.load(`500 380px ${familyList}`, "David Ordonez"),
        document.fonts.ready,
      ]);
    } catch {
      // Proceed gracefully if FontFaceSet.load is unavailable
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const wordmarkText = "David Ordonez";
  const trackingEm = 0.012;
  const targetWidth = width * 0.9;

  // Measure at reference size and compute exact optical scale to fill targetWidth
  const refSize = 380;
  ctx.font = `600 ${refSize}px ${familyList}`;
  const refMeasure = measureKernedWidth(ctx, wordmarkText, refSize, trackingEm);
  const fontSize = Math.min(
    450,
    Math.max(260, Math.round(refSize * (targetWidth / Math.max(1, refMeasure.totalWidth))))
  );

  ctx.font = `600 ${fontSize}px ${familyList}`;
  const baselineY = Math.round(height * 0.65);
  const glyphs = layoutKernedText(
    ctx,
    wordmarkText,
    width * 0.5,
    fontSize,
    trackingEm
  );

  // Pass A: Whisper-soft luminous warm kōzo-cream atmospheric sky halo behind letterforms
  ctx.save();
  ctx.shadowColor = "rgba(245, 239, 224, 0.78)";
  ctx.shadowBlur = 56;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = "rgba(245, 239, 224, 0.36)";
  for (const g of glyphs) {
    if (g.char === " ") continue;
    ctx.fillText(g.char, g.x, baselineY);
  }
  ctx.restore();

  // Pass B: Subtle warm kōzo-cream atmospheric rim lift (#F5EFE0)
  // keeps dark woodblock ink breathing naturally against the slate-to-cream sky without a hard outline
  ctx.save();
  ctx.strokeStyle = "rgba(245, 239, 224, 0.46)";
  ctx.lineWidth = 4.5;
  for (const g of glyphs) {
    if (g.char === " ") continue;
    ctx.strokeText(g.char, g.x, baselineY);
  }
  ctx.restore();

  // Pass C: Deep Prussian-indigo woodblock ink gradient (#09182B -> #12253E -> #1E3B5C)
  ctx.save();
  const inkGrad = ctx.createLinearGradient(
    0,
    baselineY - fontSize * 0.78,
    0,
    baselineY + fontSize * 0.14
  );
  inkGrad.addColorStop(0.0, "#09182B");
  inkGrad.addColorStop(0.42, "#12253E");
  inkGrad.addColorStop(0.8, "#183352");
  inkGrad.addColorStop(1.0, "#234366");
  ctx.fillStyle = inkGrad;
  for (const g of glyphs) {
    if (g.char === " ") continue;
    ctx.fillText(g.char, g.x, baselineY);
  }

  // Pass D: Razor-crisp engraved ink outline reinforcement so delicate Cormorant
  // hairline serifs stay razor-sharp under WebGL mipmapping at giant scale
  ctx.strokeStyle = "rgba(9, 24, 43, 0.48)";
  ctx.lineWidth = 1.6;
  for (const g of glyphs) {
    if (g.char === " ") continue;
    ctx.strokeText(g.char, g.x, baselineY);
  }
  ctx.restore();

  return canvas;
}
