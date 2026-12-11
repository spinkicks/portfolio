/**
 * Loader pictures (DESIGN "Pictures", task P3-03).
 *
 * The picture list comes from `docs/perf/loader/source/manifest.json`; the
 * files are `public/loader/<nn>-<slug>-<width>.avif` and `.webp` at 420, 840
 * and 1260 px wide (pre-encoded by P3-03's `tools/loader-pictures.mjs`), in the
 * manifest's `order`, looped if loading outlasts them. Only `order` and `slug`
 * are read, so the generated pictures replace the stand-ins with no code
 * change: swap the files and the manifest.
 *
 * STAND-INS: until the generated set is merged, the manifest and files at
 * those paths are placeholders made by `tools/loader-standins.mjs` from
 * existing repository illustrations (entries carry `standIn: true`). They must
 * not ship as the final set.
 *
 * Delivery: AVIF `<source>` with a WebP `<img>` fallback, `srcset` of the three
 * widths, `sizes` equal to the window's CSS width, `decoding="async"`, decoded
 * before being shown, hard cut (no fade). The files are already the served
 * sizes, so `next/image` (which would re-encode them) is not used. Picture 0 is
 * in the server HTML and preloaded; the rest are fetched in order by the
 * controller.
 */

import manifestJson from "../../../../docs/perf/loader/source/manifest.json";

interface ManifestEntry {
  order: number;
  slug: string;
  standIn?: boolean;
}

export interface LoaderPicture {
  order: number;
  slug: string;
  standIn: boolean;
  avifSrcSet: string;
  webpSrcSet: string;
  /** Mid-size WebP, the `<img>` `src`. */
  fallbackSrc: string;
}

export const PICTURE_WIDTHS = [420, 840, 1260] as const;
/** The window's CSS width (`loader.css`, `geometry.ts`). */
export const PICTURE_SIZES =
  "(max-width: 767px) min(64vw, 320px), clamp(240px, 22vw, 420px)";
/** Each picture stays this long (D16: about 1 to 2 seconds). */
export const PICTURE_DWELL_MS = 1500;

function entriesOf(json: unknown): ManifestEntry[] {
  const list = Array.isArray(json)
    ? json
    : (json as { pictures?: unknown }).pictures;
  return Array.isArray(list) ? (list as ManifestEntry[]) : [];
}

const url = (e: ManifestEntry, width: number, ext: "avif" | "webp") =>
  `/loader/${String(e.order).padStart(2, "0")}-${e.slug}-${width}.${ext}`;
const srcSet = (e: ManifestEntry, ext: "avif" | "webp") =>
  PICTURE_WIDTHS.map((w) => `${url(e, w, ext)} ${w}w`).join(", ");

export const LOADER_PICTURES: readonly LoaderPicture[] = entriesOf(manifestJson)
  .slice()
  .sort((a, b) => a.order - b.order)
  .map((e) => ({
    order: e.order,
    slug: e.slug,
    standIn: e.standIn === true,
    avifSrcSet: srcSet(e, "avif"),
    webpSrcSet: srcSet(e, "webp"),
    fallbackSrc: url(e, 840, "webp"),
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
