# Loader readiness and test switches (stages 1 to 4)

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
| `wind` | 900 | the wind fluid worker reports warm (hardware tiers with a fine pointer; see "Stage 3 pipelines") |
| `awards-arena` | 3000 | the Awards arena worker reports warm, after the mineral worker's five stones and the engraved inlays reached it |
| `warmups` | 2000 | `whenAllWarm()`: every warm-up of the scheduler (paper tile, gallery backdrop, editorial stills, Awards) has settled |
| `prewarm` | 6000 | the prewarm tour has ended and the images it brought into view are decoded (stage 4, see "The prewarm tour"); registered on every tier unless `?prewarm=off` |

Not waited for yet: Hero clouds and Hero fog (no signal is exposed), the Novapharm wave, Projects (sheet and sky), the Archive preview images, the footer ridgeline. The Gallery (sky, mountains, fog), Awards, the Editorial portraits and the wind cursor are covered by the stage 3 items below. Loader pictures 2 and later are best-effort (they are fetched while waiting and a picture that is not decoded in time is skipped); they are not items.

### Pipelines that warm up (koi pond, terrarium)

Both run in workers and used to start only after the Hero intro (`ScrollMonolithSection`, `canInit`), so their first-time GPU work (shader compile and link, texture upload, first draw) stalled every frame of the page during the reveal. Under the loader (not `?loader=skip`) the hardware tiers now start them at mount, while the loader is up. Each worker reports warm with a `{ type: "warm", layer, ok }` message (`core/warmMessage.ts`) only when:

- the programs have linked (`KHR_parallel_shader_compile` is polled, never waited on; the terrarium uses Three's `compileAsync`, which does the same),
- all textures are uploaded (koi: the six pond textures; terrarium: the four chambers plus the face texts and cloud textures the page sends, closed by an `assetsSettled` message),
- a real draw was submitted after that (the loop is still off and the sheet hidden: nothing visible is drawn and nothing ticks),
- and a one-pixel `readPixels` forced the GPU to finish it.

A compile or link error, a lost context or a worker error reports `ok: false`: the loader logs it and goes on. The page forwards the report with `reportPipelineWarm("koi" | "terrarium", result)` (`loader/items.ts`), which also remembers it so a cycle that begins later (Studio entered again) hears it. `?without=koi` / `?without=terrarium` report done at once. **Software tier**: the pond is a Canvas 2D drawing and the terrarium a CSS 3D vitrine, with no shader compile or texture upload, and they start on real scroll, which the loader locks; both items report done at mount and keep their start on first scroll. Weights are the measured seconds of a cold-cache first visit (about 2.2 s and 1.8 s after the Hero particles), so the counter keeps climbing while they warm; a repeat visit (warm shader cache) finishes them in well under a second.

**Guard**: a pipeline item (`koi`, `terrarium`) that has neither reported nor failed 30 s after the loader started is marked failed with `no report after 30 s` (`GPU_PIPELINE_REPORT_TIMEOUT_MS` in `readiness.ts`): logged, the loader goes on. It exists only for a browser where a pipeline step silently never completes, and applies to these two items only, never to fonts, images or the particles (loading itself has no time cap). The timer is cleared when the loader is ready or disposed; a later genuine report is ignored. Test switch `?noParallelCompile=1` makes both workers behave as in a browser without `KHR_parallel_shader_compile` (Firefox): the extension is hidden, links are waited for, and both items still report warm.

### Stage 3 pipelines (wind, awards-arena, warmups)

After the reveal nothing may link a shader program, allocate a large texture or bake a picture (`tests/perf/scroll/links.mjs` must list none after `loader:end`, fresh profile and warm profile).

- **`wind`** (`windFluidWorker.ts`, `CustomWindCursor.tsx`). With the loader up (`loaderUp`), the hardware tiers create the worker at mount instead of 5.5 s later. It starts all nine programs without reading any status, polls `COMPLETION_STATUS_KHR`, then reads the link status, builds the engine, uploads its textures, and runs one real solver step plus the display draw (`engine.warm()`), forced to completion with a one-pixel `readPixels`; then the canvas is cleared and it posts `warm`. The canvas stays `display:none` and the worker idle until the pointer activates it as before. Reports done at mount when the layer is off, there is no fine pointer, or the tier is software. The main-thread fallback (`createWindFluidEngine`) is unchanged: it still links and checks synchronously.
- **`awards-arena`** (`awardsArenaWorker.ts`, `AwardsThrowableMedallions.tsx`). Created at mount of the Awards section, with two mineral workers (the grain and stones 0 to 2 on one, stones 3 and 4 on the other: each stone has its own seed, so the bytes do not depend on the split; one thread needed about 3.5 s on a fresh profile, two about 2.5 s). `?noParallelCompile=1` reaches this worker too (`init.noParallelCompile`). Warm means: the five stones synthesized and uploaded, the engraved inlays (front and rear) sent, every program linked (`compileAsync`, parallel-compile polling), the PMREM environment generated, and one hidden render of the full scene forced to completion (`forceFullSceneRender`: both faces of every stone are made visible for that render, because the facing cull skips uploading the hidden faces, then the normal frame is restored) with a one-pixel `readPixels`. The canvas inlays use canvas 2D, which silently falls back to another face if a font is not loaded, so `document.fonts.load` is awaited for the weights used before drawing. The worker then parks at 0% as before. three.js reads the link status of a program the first time it is used when it was not compiled through `compileAsync`; with `compileAsync` there is no blocking read. The guard for this item is armed only when the chunk and fonts have arrived (see below). The software tier draws the same arena on the main thread (`awards/softwareMineralArena.ts`); under the loader its warm-up builds it fully too (mineral synthesis, inlays, one draw), then it is paused as before.
- **`warmups`** (`core/warmup.ts`, `loader/items.ts`). Under the loader the scheduler starts at once (after one timer tick so mount effects have registered) and runs in *full-speed* mode: back-to-back slices of at most 5 ms posted through a `MessageChannel`, one per task, so a frame is always rendered between long runs (`setWarmupFullSpeed`). When the loader is ready, or `?loader=skip`, or the visit is reduced-motion without a loader, the scheduler is back to idle slices of 4 ms (`requestIdleCallback`), as before. A warm-up cannot be split below its own steps: a single paint step (a canvas 2D draw, a first GPU call) can run longer than the slice. Measured with `tests/perf/loader/main-tasks.mjs` (Chrome trace, headless, real GPU): slices over 8 ms happen only in the first ~2 s of the loader (first GPU channel use, cold JIT, the first gallery bake steps, which are one canvas draw each), none later and none after the reveal at rest; on the software tier the main-thread arena steps run up to ~30 ms. `?perf` or `?warmdebug` emit `console.timeStamp("warmup-slice")` per slice for `tests/perf/loader/main-tasks.mjs`.

**Guard**: `GPU_PIPELINE_ITEMS` (`koi`, `terrarium`, `wind`, `awards-arena`) share the 30 s no-report guard. `koi`, `terrarium` and `wind` arm it when the loader starts (`GPU_PIPELINE_ITEMS_AT_START`). `awards-arena` arms it with `armPipelineGuard("awards-arena")` once its chunk and the fonts for the inlays are in (network-bound steps have no limit). `warmups` has no guard: it ends when each warm-up settles, and each warm-up has its own timeout (`timeoutMs`, 90 s).

**Software tier** (`?tier=software`): wind reports done at mount (it is never started there); koi and terrarium are still reported done at mount and start on first scroll; the Awards arena is built on the main thread by its warm-up under the loader. The koi pond (Canvas 2D) and the terrarium (CSS 3D) still start on the first scroll there; the first scroll shows one frame of about 100 to 140 ms at 25 to 30 ms (the base build showed a 107 ms long frame at the same place). Warming them would mean starting them while scroll is locked and is left open.

### The prewarm tour (stage 4)

Chrome compiles its own GPU programs (Skia programs for tile raster and canvas 2D; the display compositor's programs for the tilted Projects sheet, rounded clips and shadows) the first time a layer effect is drawn. No page code owns them, and on a fresh GPU shader cache they stalled the GPU process during the visitor's first scroll (`../scroll-diagnosis.md` section 10d). The `prewarm` item (`prewarmStart.ts` registers it and loads the tour as its own chunk; the tour is `prewarm.ts`, pure parts in `prewarmPlan.ts`) draws the whole page once under the loader, so they are linked before the reveal. It is the last item: it starts only when every other item has settled (done or failed), the counter follows its progress, and the counter reads 60 only when it is done.

- **What it does.** Measures the maximum scroll (the browser clamps `scrollTo(0, 1e7)`; no layout read), then scrolls down to the end and back up through the same stops, one stop per quarter of a viewport. A move takes 3 frames of equal steps and every second stop sits half a CSS pixel off the pixel grid (the wheel damper writes fractional offsets, which draw with anti-aliased edges). At each stop it stays until 4 frames in a row arrive on time (`FramePacer`: against the fastest steady cadence seen, so 60, 120 and 240 Hz are each judged by their own refresh interval), between a floor of 4 frames and 40 ms and a ceiling of 700 ms (`Dwell`). Then it returns to the position it started from (the loader has put the page at 0), waits until the Hero's own observers have seen it (`data-hero-covered` is off) and frames are on time, and waits until every `<img>` it brought into view, and every image a section fetched ahead with `new Image()` (the Archive previews, registered by `core/pendingImages.ts`), is loaded and decoded. Network-bound, no time limit, like the fonts and the Hero plates.
- **Where it runs.** Every tier, including `software` (section 10d.9 of the diagnosis has the measurement: first-scroll link waits 53 to 2) and with reduced motion (the loader is covering the page either way). Not under `?loader=skip`, not under a pinned `?loader=<0..1>` (nothing may scroll under a still shot). `?prewarm=off` registers no item; `?prewarm=on` is the default. `?loaderHold=prewarm` holds the item like any other: the tour runs, its report is kept back until `window.__loader.finish("prewarm")`. Weight 6000 (about a third of the counter's range; the tour takes about 8 s at 120 Hz and about twice that at 60 Hz). No 30 s guard (it ends when the frames are quiet and the images have loaded).
- **Input during the tour.** `html:has(.studio-loader)` is `overflow: hidden` (keyboard, touch and scrollbar cannot scroll), the loader's capture listener cancels wheel events, and everything behind it is `inert`. The tour only calls `window.scrollTo`.
- **Held items.** Because the tour starts only when every other item has settled, `?loaderHold=<id>` (any id but `prewarm`) also keeps the tour from starting, and `prewarm` stays pending: a test that waits for "every item but the held one" must leave `prewarm` out of that wait (`tests/studio/loader.spec.ts` does), or add `&prewarm=off`.
- **Trace left behind.** None by design: the page is a function of `scrollY` (the Hero pause observers, the koi and terrarium loop gates, the wheel damper, which re-anchors on every external scroll), so after the return to the start position it is as before. `tests/studio/loader.spec.ts` (group "prewarm tour") and `tests/perf/scroll/tour-state.mjs` / `tour-stills.mjs` check it.
- **Measurement switches** (no effect without them): `&prewarmStep=<fraction of the viewport>`, `&prewarmDwell=<frames>` (a fixed dwell instead of the adaptive one), `&prewarmRamp=<frames>` (1: jump), `&prewarmFrac=<css px>`, `&prewarmBounce=0` (down only), `&prewarmOpacity=<0..1>` (the loader's opacity during the tour; 0.999 by default: below 1 the display compositor still draws the page behind the cover, which moves the last compositor programs under the loader; the loader looks the same, see 10d.6).
- **Marks.** `prewarm:start`, `prewarm:home` (back at the start position, before the image wait), `prewarm:end`. The tour's loader: counter climbing from about 38 to 55, then 60 at the end; `loader:sixty` 74 ms after `prewarm:end`. With the picture rhythm (`PICTURE_DWELL_MS`) the pictures keep changing every 500 ms through the tour (measured 500 to 511 ms), `loader:cut` waits for the picture on screen to finish its slot (up to 500 ms after `loader:sixty`), the hold is 500 ms and `loader:end` comes 1.6 s after the cut.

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
3. A worker pipeline reports through `reportPipelineWarm(id, result)` and the id is added to `PipelineItemId` (`items.ts`) and `WarmLayer` (`core/warmMessage.ts`); add it to `GPU_PIPELINE_ITEMS` in `readiness.ts` for the 30 s guard (and to `GPU_PIPELINE_ITEMS_AT_START` unless a network-bound step comes first: then call `armPipelineGuard(id)` after that step). Add the id to the held-item tests in `tests/studio/loader.spec.ts`. A weight comes from the finish time of the item on a fresh profile (`tests/perf/loader/loader-time.mjs`).
4. An item must always end in `done` or `fail`. A pipeline that cannot start on this device (for example the wind cursor on touch) reports `done` immediately, never stays pending.

`beginReadinessCycle()` starts a fresh cycle when Studio is entered again after the loader finished (leaving to v1/v2/v0 and coming back).

## Behavior notes

- **First visit** (full form): the first picture is in the server HTML and preloaded; further pictures are fetched in order at low priority, decoded before being shown, and cut in (no fade) every 1.5 s. When the counter reads 60 the window cuts at once to the live Hero (the real Hero section scaled down behind the opening), holds 450 ms, then expands for 1100 ms (`cubic-bezier(0.76, 0, 0.24, 1)`).
- **Repeat visit** (form `short`): the same as a first visit, picture sequence included (decision O17; it used to show one picture). The label only tells the two apart in tests. Detected from the Performance API without storing anything: see `repeatVisit.ts` (every `/_next/static` script of this page came from the browser cache).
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
| `?loaderHold=a,b` | Registers extra items `a` and `b` that stay open until `window.__loader.finish("a")` or `.fail("b", "why")`. Naming `koi`, `terrarium`, `wind`, `awards-arena`, `warmups` or `prewarm` holds that real item: its own report is kept back until `finish` / `fail` |
| `?prewarm=off\|on` | `off`: no prewarm tour. `on`: the same as the default (the tour runs on every tier) |
| `?noParallelCompile=1` | All GPU workers (koi, terrarium, wind, Awards arena) behave as without `KHR_parallel_shader_compile` (read once, sent in their init message) |
| `?notice=accel-off\|accel-unavailable\|none` | Forces the acceleration notice (or none) |

`window.__loader`: `phase` (`loading`, `cut`, `expanding`, `done`), `form`, `display()` (counter on screen), `progress()`, `snapshot()` (items, failures), `release()`, `finish(id)`, `fail(id, reason)`. `performance.getEntriesByName("loader:start" | "loader:sixty" | "loader:cut" | "loader:expand-start" | "loader:end")` carry the timeline of every visit.

## Pictures

The eight generated pictures (P3-03) are served as `public/loader/<nn>-<slug>-<420|840|1260>.<avif|webp>`: an AVIF `<source>` with a WebP `<img>` fallback, `srcset` of the three widths, `sizes` equal to the window width, decoded before being shown, hard cut, looped in order. The files are already the served sizes and quality, so `next/image` (which would re-encode them through `/_next/image`) is not used. `pictures.ts` mirrors the slugs of `docs/perf/loader/source/manifest.json`; `tests/unit/loader-pictures.test.ts` checks the two agree and that every file exists. Not done yet: versioned URLs and the long-cache header for `/loader/*` (P1-22 and P3-04 add them).
