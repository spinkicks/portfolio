// STAND-IN loader pictures. Writes public/loader/<nn>-<slug>-<w>.{avif,webp} and
// docs/perf/loader/source/manifest.json with the shape and names P3-03 defines,
// from existing repository illustrations, so the loader can be built and tested
// before the generated pictures (P3-03, Codex CLI) are merged. When the real
// files and manifest.json arrive they replace these paths one for one; the
// loader reads only `order` and `slug` from the manifest and needs no change.
// Run: node tools/loader-standins.mjs   (uses sharp from node_modules; offline)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

const PAPER = "#F7F4EC";
// order, slug, source image, crop as fractions [left, top, width, height]
const PICTURES = [
  [1, "lake-mist", "public/hero/d03/riso-far-hills.webp", [0, 0, 1, 1]],
  [2, "pine-fog", "public/hero/d05/rear-sumie-peaks.webp", [0, 0, 0.62, 1]],
  [3, "cloud-sea", "public/fukibokashi/far-cloud-bank.webp", [0, 0, 1, 1]],
  [4, "river-meadow", "public/hero/d03/riso-far-hills.webp", [0.4, 0.15, 0.6, 0.85]],
  [5, "terraced-slopes", "public/hero/d03/riso-far-hills.webp", [0, 0.25, 0.6, 0.75]],
  [6, "far-mountain", "public/hero/d05/rear-sumie-peaks.webp", [0.38, 0, 0.62, 1]],
  [7, "stone-stream", "public/fukibokashi/cloud-canyon.webp", [0, 0, 0.7, 1]],
  [8, "reed-pond", "public/fukibokashi/cloud-canyon.webp", [0.3, 0, 0.7, 1]],
];
const WIDTHS = [420, 840, 1260];
const QUALITY = { avif: 55, webp: 70 };

const out = path.join(root, "public/loader");
fs.mkdirSync(out, { recursive: true });
const manifest = [];
for (const [order, slug, src, [fl, ft, fw, fh]] of PICTURES) {
  const file = `${String(order).padStart(2, "0")}-${slug}`;
  const meta = await sharp(path.join(root, src)).metadata();
  const crop = {
    left: Math.round(fl * meta.width),
    top: Math.round(ft * meta.height),
    width: Math.round(fw * meta.width),
    height: Math.round(fh * meta.height),
  };
  const bytes = { avif: {}, webp: {} };
  for (const w of WIDTHS) {
    const h = Math.round((w * 9) / 16);
    const base = () =>
      sharp(path.join(root, src))
        .extract(crop)
        .resize(w, h, { fit: "cover", kernel: "lanczos3" })
        .flatten({ background: PAPER });
    const a = await base().avif({ quality: QUALITY.avif, effort: 6 }).toBuffer();
    const b = await base().webp({ quality: QUALITY.webp, effort: 6, smartSubsample: true }).toBuffer();
    fs.writeFileSync(path.join(out, `${file}-${w}.avif`), a);
    fs.writeFileSync(path.join(out, `${file}-${w}.webp`), b);
    bytes.avif[w] = a.length;
    bytes.webp[w] = b.length;
  }
  manifest.push({
    order,
    slug,
    file,
    standIn: true,
    standInFrom: src,
    source: { file: src, width: crop.width, height: crop.height },
    quality: QUALITY,
    bytes,
  });
}
fs.writeFileSync(
  path.join(root, "docs/perf/loader/source/manifest.json"),
  JSON.stringify(
    {
      note: "STAND-IN manifest (tools/loader-standins.mjs). Replaced by the P3-03 manifest; entries without `standIn: true` are real pictures.",
      pictures: manifest,
    },
    null,
    2
  ) + "\n"
);
console.log("wrote", manifest.length * 6, "files");
