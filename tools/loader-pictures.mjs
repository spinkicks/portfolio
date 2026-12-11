// Loader pictures export (P3-03).
//
//   node tools/loader-pictures.mjs            export public/loader/* and the manifest
//   node tools/loader-pictures.mjs --check    verify the exported set (exit 1 on failure)
//
// Sources live in docs/perf/loader/source/<nn>-<slug>.(png|webp). Each is cut
// to three widths and written as AVIF and WebP. Quality is searched per picture
// so the 840-wide file fits the per-picture share of the set budget.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "docs/perf/loader/source");
const outDir = path.join(root, "public/loader");
const manifestPath = path.join(srcDir, "manifest.json");

const WIDTHS = [
  { w: 420, h: 236 },
  { w: 840, h: 473 },
  { w: 1260, h: 709 },
];
const AVIF_SET_MAX = 307200; // 300 KB, eight AVIF files at 840
const WEBP_SET_MAX = 430080; // 420 KB, eight WebP files at 840
const WEBP_SHARE_TIGHT = 37500;
const WEBP_SHARE_WIDE = WEBP_SET_MAX / 8; // 53,760
const AVIF_SEARCH_SHARE = 37500;
const WEBP_MIN_QUALITY = 60;

function listSources() {
  return fs
    .readdirSync(srcDir)
    .filter((f) => /^\d\d-[a-z-]+\.(png|webp)$/.test(f))
    .sort();
}

function encode(img, fmt, w, h, quality, bitdepth) {
  const pipe = img.clone().resize(w, h, { fit: "cover", kernel: "lanczos3" });
  if (fmt === "avif") {
    return pipe.avif({ quality, effort: 9, bitdepth, chromaSubsampling: "4:2:0" }).toBuffer();
  }
  return pipe.webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
}

async function bestQuality(img, fmt, budget, bitdepth) {
  let lo = 1;
  let hi = 100;
  let best = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const buf = await encode(img, fmt, 840, 473, mid, bitdepth);
    if (buf.length <= budget) {
      best = { quality: mid, buf };
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best ?? { quality: 1, buf: await encode(img, fmt, 840, 473, 1, bitdepth) };
}

async function detectBitdepth(img) {
  try {
    await encode(img, "avif", 64, 36, 50, 10);
    return 10;
  } catch {
    return 8;
  }
}

async function exportAll() {
  fs.mkdirSync(outDir, { recursive: true });
  const prev = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : { pictures: [] };
  const prevBySlug = new Map(prev.pictures.map((p) => [p.slug, p]));
  const pictures = [];
  let bitdepth = null;
  for (const file of listSources()) {
    const [, nn, slug] = file.match(/^(\d\d)-([a-z-]+)\./);
    const srcPath = path.join(srcDir, file);
    const img = sharp(srcPath).removeAlpha();
    const meta = await sharp(srcPath).metadata();
    if (bitdepth === null) bitdepth = await detectBitdepth(img);
    const avif = await bestQuality(img, "avif", AVIF_SEARCH_SHARE, bitdepth);
    let webp = await bestQuality(img, "webp", WEBP_SHARE_TIGHT, 8);
    let webpBudget = WEBP_SHARE_TIGHT;
    if (webp.quality < WEBP_MIN_QUALITY) {
      webp = await bestQuality(img, "webp", WEBP_SHARE_WIDE, 8);
      webpBudget = WEBP_SHARE_WIDE;
    }
    const files = {};
    for (const { w, h } of WIDTHS) {
      const a = w === 840 ? avif.buf : await encode(img, "avif", w, h, avif.quality, bitdepth);
      const b = w === 840 ? webp.buf : await encode(img, "webp", w, h, webp.quality, 8);
      fs.writeFileSync(path.join(outDir, `${nn}-${slug}-${w}.avif`), a);
      fs.writeFileSync(path.join(outDir, `${nn}-${slug}-${w}.webp`), b);
      files[w] = { width: w, height: h, avifBytes: a.length, webpBytes: b.length };
    }
    const old = prevBySlug.get(slug) ?? {};
    pictures.push({
      order: Number(nn),
      slug,
      source: file,
      sourceSize: { width: meta.width, height: meta.height },
      ...(old.generatorNativeSize ? { generatorNativeSize: old.generatorNativeSize } : {}),
      avif: { quality: avif.quality, bitdepth },
      webp: { quality: webp.quality, budget840Bytes: webpBudget },
      files,
    });
    console.log(`${nn}-${slug}: avif q${avif.quality} ${avif.buf.length} B, webp q${webp.quality} ${webp.buf.length} B`);
  }
  const manifest = {
    note: "P3-03. Served files: public/loader/<nn>-<slug>-<width>.(avif|webp), widths 420, 840, 1260. Inline the order and names; do not fetch this JSON at runtime.",
    widths: WIDTHS.map((x) => x.w),
    pictures,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log("manifest written");
}

async function check() {
  const problems = [];
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  let present = 0;
  let avif840 = 0;
  let webp840 = 0;
  if (manifest.pictures.length !== 8) problems.push(`expected 8 pictures, manifest has ${manifest.pictures.length}`);
  for (const p of manifest.pictures) {
    const nn = String(p.order).padStart(2, "0");
    for (const { w, h } of WIDTHS) {
      for (const ext of ["avif", "webp"]) {
        const f = path.join(outDir, `${nn}-${p.slug}-${w}.${ext}`);
        if (!fs.existsSync(f)) {
          problems.push(`missing ${path.relative(root, f)}`);
          continue;
        }
        present++;
        const m = await sharp(f).metadata();
        if (m.width !== w || m.height !== h) problems.push(`${path.basename(f)} is ${m.width}x${m.height}, expected ${w}x${h}`);
        if (m.exif || m.xmpAsString || m.xmp) problems.push(`${path.basename(f)} carries EXIF or XMP`);
        const size = fs.statSync(f).size;
        if (w === 840 && ext === "avif") avif840 += size;
        if (w === 840 && ext === "webp") webp840 += size;
      }
    }
  }
  console.log(`${present} files present`);
  console.log(`840 AVIF sum: ${avif840} B (max ${AVIF_SET_MAX})`);
  console.log(`840 WebP sum: ${webp840} B (max ${WEBP_SET_MAX})`);
  if (present !== 48) problems.push(`expected 48 files, found ${present}`);
  if (avif840 > AVIF_SET_MAX) problems.push("AVIF 840 sum over budget");
  if (webp840 > WEBP_SET_MAX) problems.push("WebP 840 sum over budget");
  if (problems.length) {
    for (const x of problems) console.error("FAIL: " + x);
    process.exit(1);
  }
  console.log("OK: dimensions as expected, no EXIF or XMP");
}

if (process.argv.includes("--check")) await check();
else await exportAll();
