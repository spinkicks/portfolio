import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { LOADER_PICTURES, LOADER_SLUGS, PICTURE_WIDTHS } from "../../app/components/studio/loader/pictures";

const ROOT = path.resolve(__dirname, "../..");

test("pictures.ts mirrors the manifest order and slugs", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "docs/perf/loader/source/manifest.json"), "utf8")
  ) as { widths: number[]; pictures: { order: number; slug: string }[] };
  expect(manifest.widths).toEqual([...PICTURE_WIDTHS]);
  expect(manifest.pictures.map((p) => [p.order, p.slug])).toEqual(
    LOADER_SLUGS.map((slug, i) => [i + 1, slug])
  );
});

test("every served file exists and there are no stand-ins", () => {
  for (const p of LOADER_PICTURES) {
    for (const w of PICTURE_WIDTHS) {
      for (const ext of ["avif", "webp"]) {
        const file = path.join(ROOT, "public/loader", `${String(p.order).padStart(2, "0")}-${p.slug}-${w}.${ext}`);
        expect(fs.existsSync(file), file).toBe(true);
      }
    }
  }
  const manifestText = fs.readFileSync(path.join(ROOT, "docs/perf/loader/source/manifest.json"), "utf8");
  expect(manifestText).not.toContain("standIn");
});
