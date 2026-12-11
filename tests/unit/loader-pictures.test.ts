import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { LOADER_PICTURES, LOADER_PICTURE_STEMS, PICTURE_WIDTHS } from "../../app/components/studio/loader/pictures";

const ROOT = path.resolve(__dirname, "../..");

test("every loop picture is in the manifest, in manifest order, with no repeats", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "docs/perf/loader/source/manifest.json"), "utf8")
  ) as { widths: number[]; pictures: { order: number; slug: string }[] };
  expect(manifest.widths).toEqual([...PICTURE_WIDTHS]);
  const stemOf = (p: { order: number; slug: string }) => `${String(p.order).padStart(2, "0")}-${p.slug}`;
  const manifestStems = manifest.pictures.map(stemOf);
  expect(new Set(LOADER_PICTURE_STEMS).size).toBe(LOADER_PICTURE_STEMS.length);
  for (const stem of LOADER_PICTURE_STEMS) expect(manifestStems, stem).toContain(stem);
  const indexes = LOADER_PICTURE_STEMS.map((s) => manifestStems.indexOf(s));
  expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  expect(LOADER_PICTURE_STEMS.length).toBeGreaterThan(0);
});

test("every served file of every loop picture exists", () => {
  for (const p of LOADER_PICTURES) {
    for (const w of PICTURE_WIDTHS) {
      for (const ext of ["avif", "webp"]) {
        const file = path.join(ROOT, "public/loader", `${p.stem}-${w}.${ext}`);
        expect(fs.existsSync(file), file).toBe(true);
      }
    }
  }
});
