# Loader readiness and test switches (stage 1)

Code: `app/components/studio/loader/`. The screen is described in [`DESIGN.md`](DESIGN.md); the owner's decisions are D13 to D18, D34 to D36 and D9 in [`../DECISIONS.md`](../DECISIONS.md).

## What the loader waits for

`readiness.ts` is the orchestrator. Each *item* has a name and a weight. An item reports `done()` or `fail(reason)` (and may report a fraction first). Progress is the weight-averaged fraction of all items; it never decreases, even when an item is added late.

- The counter shows `floor(60 * progress)`, at most 59 until the loader is *ready*, then 60. It steps one whole number at a time, at most once per displayed frame and at most 90 times a second at 60 frames per second and above; below 60 frames per second it takes the steps wall-clock time calls for (60 a second, one step of slack) so a slow browser does not count slowly (`counter.ts`).
- *Ready* means two things: the set was sealed (`seal()`, once the manifest and the first mount's items are registered) and every item is done or failed.
- The reveal starts only when the counter reads 60. There is no timeout and no cap anywhere. A failed item counts as complete so the loader can finish; it is logged with `console.warn("[loader] readiness item \"<id>\" failed: <reason>")` and kept in `snapshot().failures`. It is never hidden.

### Items waited for today (`items.ts`, `MANIFEST`)

| Item | Weight | Done when |
| --- | --- | --- |
| `fonts` | 90 | `document.fonts.ready`, and the Hero's faces (Cormorant Garamond, Geist) have loaded |
| `hero-plate-sky`, `-far`, `-mid`, `-ridge` | 90 each | the plate is decoded (`img.decode()`); `?without=hero-plates` counts them done |
| `hero-particles` | 560 | `FaceParticleStage` calls `onReady` (StudioSite forwards it to `reportHeroParticlesReady()`) |
| `loader-picture-1` | 20 | the first loader picture (the one in the server HTML) is decoded |
| `koi` | 2200 | the koi pond worker reports warm (see "Pipelines that warm up") |
| `terrarium` | 1800 | the terrarium worker reports warm |

Not waited for yet (stage 2): Hero clouds and Hero fog (no signal is exposed), the Novapharm wave, Projects (sheet and sky), the Archive preview images, the Gallery (sky, mountains, fog), Awards, Editorial portraits, the footer ridgeline, and the wind cursor. Loader pictures 2 and later are best-effort (they are fetched while waiting and a picture that is not decoded in time is skipped); they are not items.

### Pipelines that warm up (koi pond, terrarium)

Both run in workers and used to start only after the Hero intro (`ScrollMonolithSection`, `canInit`), so their first-time GPU work (shader compile and link, texture upload, first draw) stalled every frame of the page during the reveal. Under the loader (not `?loader=skip`) the hardware tiers now start them at mount, while the loader is up. Each worker reports warm with a `{ type: "warm", layer, ok }` message (`core/warmMessage.ts`) only when:

- the programs have linked (`KHR_parallel_shader_compile` is polled, never waited on; the terrarium uses Three's `compileAsync`, which does the same),
- all textures are uploaded (koi: the six pond textures; terrarium: the four chambers plus the face texts and cloud textures the page sends, closed by an `assetsSettled` message),
- a real draw was submitted after that (the loop is still off and the sheet hidden: nothing visible is drawn and nothing ticks),
- and a one-pixel `readPixels` forced the GPU to finish it.

A compile or link error, a lost context or a worker error reports `ok: false`: the loader logs it and goes on. The page forwards the report with `reportPipelineWarm("koi" | "terrarium", result)` (`loader/items.ts`), which also remembers it so a cycle that begins later (Studio entered again) hears it. `?without=koi` / `?without=terrarium` report done at once. **Software tier**: the pond is a Canvas 2D drawing and the terrarium a CSS 3D vitrine, with no shader compile or texture upload, and they start on real scroll, which the loader locks; both items report done at mount and keep their start on first scroll. Weights are the measured seconds of a cold-cache first visit (about 2.2 s and 1.8 s after the Hero particles), so the counter keeps climbing while they warm; a repeat visit (warm shader cache) finishes them in well under a second.

**Guard**: a pipeline item (`koi`, `terrarium`) that has neither reported nor failed 30 s after the loader started is marked failed with `no report after 30 s` (`GPU_PIPELINE_REPORT_TIMEOUT_MS` in `readiness.ts`): logged, the loader goes on. It exists only for a browser where a pipeline step silently never completes, and applies to these two items only, never to fonts, images or the particles (loading itself has no time cap). The timer is cleared when the loader is ready or disposed; a later genuine report is ignored. Test switch `?noParallelCompile=1` makes both workers behave as in a browser without `KHR_parallel_shader_compile` (Firefox): the extension is hidden, links are waited for, and both items still report warm.

## Adding an item (stage 2)

1. Add an entry to `MANIFEST` in `items.ts`: `{ id: "koi", weight: 585 }`. Entries are declared when a cycle starts, so the denominator is fixed before anything reports and a section that mounts late (a `next/dynamic` import) cannot make the counter fall. The weight is rough milliseconds of work; it only shapes how the counter paces, never when it finishes.
2. Report from the code that does the work. Anywhere on the client:

   ```ts
   import { getReadiness } from "./loader/items";

   const item = getReadiness().register("koi", 585); // same id as the manifest: returns a handle
   item.report(0.4);                                 // optional partial progress
   item.done();                                      // or item.fail("worker threw")
   ```

   `getReadiness().done("koi")` and `.fail("koi", "why")` also work without a handle. An item reported after the loader is ready is ignored with a warning, so register it in the manifest.
3. An item must always end in `done` or `fail`. A pipeline that cannot start on this device (for example the wind cursor on touch) reports `done` immediately, never stays pending.

`beginReadinessCycle()` starts a fresh cycle when Studio is entered again after the loader finished (leaving to v1/v2/v0 and coming back).

## Behavior notes

- **First visit** (full form): the first picture is in the server HTML and preloaded; further pictures are fetched in order at low priority, decoded before being shown, and cut in (no fade) every 1.5 s. When the counter reads 60 the window cuts at once to the live Hero (the real Hero section scaled down behind the opening), holds 450 ms, then expands for 1100 ms (`cubic-bezier(0.76, 0, 0.24, 1)`).
- **Repeat visit** (short form): the same, with one picture and no sequence fetching. Detected from the Performance API without storing anything: see `repeatVisit.ts` (every `/_next/static` script of this page came from the browser cache).
- **Reduced motion**: one picture, no expansion, no Hero scaling; at 60 the loader cross-fades to the Hero over 300 ms.
- **Acceleration notice** (`accelNotice.ts`, `LoaderNotice.tsx`): shown only for a software renderer or for no 3D context at all; silent for weak but accelerated GPUs, masked renderer names, reduced motion and after a dismissal (`localStorage["studio:notice:accel"]`). While the visitor has the steps open, the expansion waits.
- **`?freeze=<ms>`**: the loader still runs on wall-clock time (the freeze routes the Studio layers' clocks, and the loader draws no animated layer of its own), so the page after the reveal can be compared with `?loader=skip`. With a pinned `?loader=<p>` the picture index is `floor(freeze / 1500) mod picture count`.
- **Withheld during the loader**: the particle face (`data-loader-withhold`), the email and GitHub group, the version switcher (`data-loader-withhold`) and `DAVID` (`DavidBackdrop revealed`). They arrive after the expansion: the first three fade in over 500 ms, `DAVID` over its usual 1100 ms. The particle morph itself is not held (it runs while the loader is up); holding it needs a gate in `FaceParticleStage` (stage 2).

## Test switches

All are inert without the parameter, and `window.__loader` exists only when a `loader`, `loaderHold` or `notice` parameter is present.

| Parameter | Effect |
| --- | --- |
| `?loader=skip` | No loader; the page is the page without it |
| `?loader=hold` | Runs normally and cuts to the Hero background at 60, then waits there until `window.__loader.release()` |
| `?loader=<0..1>` | Pins progress: the counter shows `floor(60 * p)` (at most 59), no stepping, never reveals. `?loader=1` shows 60, cuts to the Hero background and holds like `hold` |
| `?loader=full` / `?loader=short` | Force the first-visit or the repeat-visit form |
| `?loaderHold=a,b` | Registers extra items `a` and `b` that stay open until `window.__loader.finish("a")` or `.fail("b", "why")`. Naming `koi` or `terrarium` holds that real item: its own report is kept back until `finish` / `fail` |
| `?noParallelCompile=1` | Both GPU workers behave as without `KHR_parallel_shader_compile` (read once, sent in their init message) |
| `?notice=accel-off\|accel-unavailable\|none` | Forces the acceleration notice (or none) |

`window.__loader`: `phase` (`loading`, `cut`, `expanding`, `done`), `form`, `display()` (counter on screen), `progress()`, `snapshot()` (items, failures), `release()`, `finish(id)`, `fail(id, reason)`. `performance.getEntriesByName("loader:start" | "loader:sixty" | "loader:cut" | "loader:expand-start" | "loader:end")` carry the timeline of every visit.

## Pictures

The eight generated pictures (P3-03) are served as `public/loader/<nn>-<slug>-<420|840|1260>.<avif|webp>`: an AVIF `<source>` with a WebP `<img>` fallback, `srcset` of the three widths, `sizes` equal to the window width, decoded before being shown, hard cut, looped in order. The files are already the served sizes and quality, so `next/image` (which would re-encode them through `/_next/image`) is not used. `pictures.ts` mirrors the slugs of `docs/perf/loader/source/manifest.json`; `tests/unit/loader-pictures.test.ts` checks the two agree and that every file exists. Not done yet: versioned URLs and the long-cache header for `/loader/*` (P1-22 and P3-04 add them).
