/**
 * Loader pictures (DESIGN "Pictures", task P3-03).
 *
 * The eight landscape photographs (Unsplash License), in loop order, served as
 * `public/loader/<nn>-<slug>-<width>.avif` and `.webp` at 420, 840 and 1260 px
 * wide (already encoded at the served sizes by `tools/loader-pictures.mjs`).
 * `LOADER_PICTURE_STEMS` is the one list that decides which manifest pictures the
 * loader loops through, in the order they are shown (`<nn>-<slug>`, `nn` being the
 * manifest's `order`; the list order is the loop order). Edit it here only; `tests/unit/loader-pictures.test.ts` checks every
 * stem against `docs/perf/loader/source/manifest.json` and the files on disk.
 * The manifest is not fetched at runtime and not bundled.
 *
 * Delivery: AVIF `<source>` with a WebP `<img>` fallback, `srcset` of the three
 * widths, `sizes` equal to the window's CSS width, `decoding="async"`, decoded
 * before being shown, hard cut (no fade). The files are already the served
 * sizes and quality, so `next/image` (which would re-encode them through
 * `/_next/image`) is not used. Picture 0 is in the server HTML and preloaded;
 * the rest are fetched in order by the controller and looped if loading
 * outlasts them.
 */

export interface LoaderPicture {
  stem: string;
  avifSrcSet: string;
  webpSrcSet: string;
  /** Mid-size WebP, the `<img>` `src`. */
  fallbackSrc: string;
}

export const LOADER_PICTURE_STEMS: readonly string[] = [
  "09-forest-tall-trees",
  "10-mossy-rocks",
  "03-cloud-sea",
  "11-birch-grove",
  "12-waterfall-ravine",
  "14-rocky-coast",
  "16-snow-pines",
  "13-alpine-wildflowers",
];

export const PICTURE_WIDTHS = [420, 840, 1260] as const;
/** The window's CSS width (`loader.css`, `geometry.ts`). */
export const PICTURE_SIZES =
  "(max-width: 767px) min(64vw, 320px), clamp(240px, 22vw, 420px)";
/**
 * Each picture stays this long (0.75 s; updated from 0.5 s in O17). The Hero background
 * that ends the sequence takes one such slot too: see `HOLD_MS` in `reveal.ts`.
 */
export const PICTURE_DWELL_MS = 750;

const url = (stem: string, width: number, ext: "avif" | "webp") =>
  `/loader/${stem}-${width}.${ext}`;
const srcSet = (stem: string, ext: "avif" | "webp") =>
  PICTURE_WIDTHS.map((w) => `${url(stem, w, ext)} ${w}w`).join(", ");

export const LOADER_PICTURES: readonly LoaderPicture[] = LOADER_PICTURE_STEMS.map((stem) => ({
  stem,
  avifSrcSet: srcSet(stem, "avif"),
  webpSrcSet: srcSet(stem, "webp"),
  fallbackSrc: url(stem, 840, "webp"),
}));

/** Fetch picture `i` at low priority and resolve once it is decoded. Rejects if it fails. */
export async function loadPicture(i: number): Promise<HTMLElement> {
  const p = LOADER_PICTURES[i];
  const picture = document.createElement("picture");
  picture.className = "studio-loader-pic";
  const source = document.createElement("source");
  source.type = "image/avif";
  source.srcset = p.avifSrcSet;
  source.sizes = PICTURE_SIZES;
  const img = document.createElement("img");
  img.alt = "";
  img.decoding = "async";
  img.fetchPriority = "low";
  img.draggable = false;
  img.sizes = PICTURE_SIZES;
  img.srcset = p.webpSrcSet;
  picture.append(source, img);
  img.src = p.fallbackSrc;
  await img.decode();
  return picture;
}
