// Loader pictures export (P3-03).
//
//   node tools/loader-pictures.mjs                      export public/loader/* and the manifest
//   node tools/loader-pictures.mjs --from 9              export only pictures numbered 9 and up (keeps the earlier manifest entries and files)
//   node tools/loader-pictures.mjs --from 9 --budget 12=70000   per-picture 840 AVIF/WebP byte budget override (repeatable)
//   node tools/loader-pictures.mjs --check               verify the exported set (exit 1 on failure)
//
// Two groups: pictures 1 to 8 (set budget 300 KB AVIF / 420 KB WebP at 840 wide)
// and pictures 9 to 16 (more detailed subjects; about 60 KB per 840 file, reported
// but not a hard limit). The loop set is chosen in the loader's own list.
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
const GROUP_B_SHARE = 60000; // pictures 9 to 16, per 840 file
const args = process.argv.slice(2);
const fromArg = args.indexOf("--from");
const FROM = fromArg >= 0 ? Number(args[fromArg + 1]) : 1;
const OVERRIDES = new Map();
args.forEach((a, i) => {
  if (a === "--budget") {
    const [n, b] = args[i + 1].split("=");
    OVERRIDES.set(Number(n), Number(b));
  }
});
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
    if (Number(nn) < FROM) continue;
    const groupB = Number(nn) > 8;
    const share = OVERRIDES.get(Number(nn)) ?? (groupB ? GROUP_B_SHARE : AVIF_SEARCH_SHARE);
    const srcPath = path.join(srcDir, file);
    const img = sharp(srcPath).removeAlpha();
    const meta = await sharp(srcPath).metadata();
    if (bitdepth === null) bitdepth = await detectBitdepth(img);
    const avif = await bestQuality(img, "avif", share, bitdepth);
    let webp = await bestQuality(img, "webp", groupB ? share : WEBP_SHARE_TIGHT, 8);
    let webpBudget = groupB ? share : WEBP_SHARE_TIGHT;
    if (!groupB && webp.quality < WEBP_MIN_QUALITY) {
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
      avif: { quality: avif.quality, bitdepth, budget840Bytes: share },
      webp: { quality: webp.quality, budget840Bytes: webpBudget },
      files,
    });
    console.log(`${nn}-${slug}: avif q${avif.quality} ${avif.buf.length} B, webp q${webp.quality} ${webp.buf.length} B`);
  }
  const manifest = {
    note: "P3-03. Served files: public/loader/<nn>-<slug>-<width>.(avif|webp), widths 420, 840, 1260. Inline the order and names; do not fetch this JSON at runtime. The loop set is chosen in the loader's own list: this manifest lists every available picture (1 to 8 dawn landscapes, 9 to 16 varied nature subjects), not necessarily the order or subset the loader shows.",
    widths: WIDTHS.map((x) => x.w),
    pictures: [...prev.pictures.filter((p) => !pictures.some((q) => q.order === p.order)), ...pictures].sort((a, b) => a.order - b.order),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log("manifest written");
}

async function check() {
  const problems = [];
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  let present = 0;
  const sums = { A: { avif: 0, webp: 0 }, B: { avif: 0, webp: 0 } };
  if (manifest.pictures.length === 0) problems.push("manifest has no pictures");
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
        if (w === 840) sums[p.order > 8 ? "B" : "A"][ext] += size;
      }
    }
  }
  console.log(`${present} files present`);
  console.log(`Pictures 1-8 at 840: AVIF ${sums.A.avif} B (max ${AVIF_SET_MAX}), WebP ${sums.A.webp} B (max ${WEBP_SET_MAX})`);
  console.log(`Pictures 9-16 at 840: AVIF ${sums.B.avif} B, WebP ${sums.B.webp} B (reported, no hard limit)`);
  const expectedFiles = manifest.pictures.length * WIDTHS.length * 2;
  if (present !== expectedFiles) problems.push(`expected ${expectedFiles} files, found ${present}`);
  if (sums.A.avif > AVIF_SET_MAX) problems.push("pictures 1-8 AVIF 840 sum over budget");
  if (sums.A.webp > WEBP_SET_MAX) problems.push("pictures 1-8 WebP 840 sum over budget");
  if (problems.length) {
    for (const x of problems) console.error("FAIL: " + x);
    process.exit(1);
  }
  console.log("OK: dimensions as expected, no EXIF or XMP");
}

if (process.argv.includes("--check")) await check();
else await exportAll();
