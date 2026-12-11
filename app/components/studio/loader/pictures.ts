/**
 * Loader pictures (DESIGN "Pictures").
 *
 * STAND-INS. The owner's decision (D15) is that the final pictures are
 * landscape photographs generated with the Codex CLI; that tool is not
 * available yet, so every entry below is an existing repository illustration
 * that fits the paper-and-mist mood. Replace `LOADER_PICTURES` with the
 * generated set (`public/loader/`, `docs/perf/loader/source/`) when it exists;
 * nothing else in the loader needs to change. Entries marked `standIn: true`
 * must not ship as the final set.
 *
 * Delivery: `next/image` at quality 75 (whitelisted in `next.config.ts`),
 * responsive `sizes` equal to the window's CSS width, decoded before being
 * shown, hard cut (no fade). Picture 0 is rendered in the server HTML and
 * preloaded (`priority`); the rest are fetched in order by `PictureSequence`.
 */

import { getImageProps } from "next/image";

export interface LoaderPicture {
  /** Path under `public/`. */
  src: string;
  /** Intrinsic size, for the aspect ratio only. */
  width: number;
  height: number;
  /** True while this is an existing repository image, not a generated one. */
  standIn: boolean;
  /** What it shows, for the maintainer. */
  note: string;
}

export const LOADER_PICTURES: readonly LoaderPicture[] = [
  {
    src: "/hero/d05/rear-sumie-peaks.webp",
    width: 1344,
    height: 756,
    standIn: true,
    note: "STAND-IN: ink mountain ranges in mist (hero theme d05 plate)",
  },
  {
    src: "/fukibokashi/far-cloud-bank.webp",
    width: 2240,
    height: 1260,
    standIn: true,
    note: "STAND-IN: long bank of cloud (fukibokashi plate)",
  },
  {
    src: "/hero/d03/riso-far-hills.webp",
    width: 1600,
    height: 1000,
    standIn: true,
    note: "STAND-IN: soft rolling hills and a far ridge (hero theme d03 plate)",
  },
  {
    src: "/fukibokashi/cloud-canyon.webp",
    width: 2240,
    height: 1260,
    standIn: true,
    note: "STAND-IN: towering cloud wall (fukibokashi plate)",
  },
];

export const PICTURE_QUALITY = 75 as const;
/** The window's CSS width (`loader.css`, `geometry.ts`). */
export const PICTURE_SIZES =
  "(max-width: 767px) min(64vw, 320px), clamp(240px, 22vw, 420px)";
/** Each picture stays this long (D16: about 1 to 2 seconds). */
export const PICTURE_DWELL_MS = 1500;

/** `src`, `srcSet`, `sizes` that `next/image` would render for picture `i`. */
export function pictureImageProps(i: number) {
  const p = LOADER_PICTURES[i];
  return getImageProps({
    src: p.src,
    alt: "",
    width: p.width,
    height: p.height,
    quality: PICTURE_QUALITY,
    sizes: PICTURE_SIZES,
  }).props;
}

/** Fetch picture `i` at low priority and resolve once it is decoded. Rejects if it fails. */
export async function loadPicture(i: number): Promise<HTMLImageElement> {
  const props = pictureImageProps(i);
  const img = new Image();
  img.alt = "";
  img.decoding = "async";
  img.fetchPriority = "low";
  img.className = "studio-loader-pic";
  img.draggable = false;
  img.sizes = props.sizes ?? "";
  if (props.srcSet) img.srcset = props.srcSet;
  img.src = props.src;
  await img.decode();
  return img;
}
