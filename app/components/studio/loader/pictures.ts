/**
 * Loader pictures (DESIGN "Pictures", task P3-03).
 *
 * The eight generated landscape pictures, in loop order, served as
 * `public/loader/<nn>-<slug>-<width>.avif` and `.webp` at 420, 840 and 1260 px
 * wide (already encoded at the served sizes by `tools/loader-pictures.mjs`).
 * `LOADER_SLUGS` mirrors `docs/perf/loader/source/manifest.json` (the manifest is
 * not fetched at runtime and not bundled); `tests/unit/loader-pictures.test.ts`
 * fails if the two differ.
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
  order: number;
  slug: string;
  avifSrcSet: string;
  webpSrcSet: string;
  /** Mid-size WebP, the `<img>` `src`. */
  fallbackSrc: string;
}

export const LOADER_SLUGS = [
  "lake-mist",
  "pine-fog",
  "cloud-sea",
  "river-meadow",
  "terraced-slopes",
  "far-mountain",
  "stone-stream",
  "reed-pond",
] as const;

export const PICTURE_WIDTHS = [420, 840, 1260] as const;
/** The window's CSS width (`loader.css`, `geometry.ts`). */
export const PICTURE_SIZES =
  "(max-width: 767px) min(64vw, 320px), clamp(240px, 22vw, 420px)";
/** Each picture stays this long (D16: about 1 to 2 seconds). */
export const PICTURE_DWELL_MS = 1500;

const url = (order: number, slug: string, width: number, ext: "avif" | "webp") =>
  `/loader/${String(order).padStart(2, "0")}-${slug}-${width}.${ext}`;
const srcSet = (order: number, slug: string, ext: "avif" | "webp") =>
  PICTURE_WIDTHS.map((w) => `${url(order, slug, w, ext)} ${w}w`).join(", ");

export const LOADER_PICTURES: readonly LoaderPicture[] = LOADER_SLUGS.map((slug, i) => ({
  order: i + 1,
  slug,
  avifSrcSet: srcSet(i + 1, slug, "avif"),
  webpSrcSet: srcSet(i + 1, slug, "webp"),
  fallbackSrc: url(i + 1, slug, 840, "webp"),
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
