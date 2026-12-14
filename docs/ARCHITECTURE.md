# Portfolio Architecture Reference

Performance work follows `PERFORMANCE_MASTER_PLAN.md`; see 'Performance plan precedence' in `AGENTS.md`. P6-04 rewrites this file around the shared runtime.

Technical map for the repository root, checked against the code on 2026-12-13. For agent rules, shell conventions, and hard invariants, see [`AGENTS.md`](../AGENTS.md). DPR and cadence values in §3 describe the code today; they are not rules (master-plan Rule R8). Citations name the function, constant or ref that holds a thing, not a line number. What changed and why: first table of [`docs/perf/RUNLOG.md`](perf/RUNLOG.md).

## 1. Portfolio Views & Switcher Conventions

`app/page.tsx` manages four full portfolio views inside one client route (`PortfolioView`: `studio`, `synthwave`, `terminal`, `v0`). `app/layout.tsx` injects an inline `<head>` script setting `history.scrollRestoration = "manual"` and `window.scrollTo(0, 0)` so reloads always start at the top. Switching views calls `resetWindowScroll()` in `app/page.tsx`. `StudioSite` has no scroll reset of its own; its loader scrolls to the top when it starts and when it is disposed.

Every view mounts the shared `app/components/VersionSwitcher.tsx`: a single trigger (aria-label "Switch portfolio version" while closed) that expands to `v0` (the trigger itself) plus a `v1` / `v2` / `v3` list, with the current view marked `aria-current`. Its background is transparent.

| View | Label | Entry Component & Root Class | Loading | Data Source | Version Switcher |
| --- | --- | --- | --- | --- | --- |
| **Studio** (default `/`) | `v3` | `app/components/studio/StudioSite.tsx` (wrapped in `.theme-studio` by `app/page.tsx`) | Eager | `app/components/studio/studioData.ts` | `VersionSwitcher current="v3"` inside the sticky Hero stage, withheld until the loader releases (`data-loader-withhold`); covered by the rising wave |
| **Synthwave** | `v2` | `app/components/MainSite.tsx` (wrapped in `.theme-wireframe`) | `next/dynamic` (`ssr: false`) | `app/content.ts` | `VersionSwitcher current="v2"` inside the auto-hiding top nav |
| **Terminal** | `v1` | `app/components/terminal/TerminalSite.tsx` (wrapped in `.theme-terminal`) | `next/dynamic` (`ssr: false`) | `app/content.ts` | `VersionSwitcher current="v1"` pinned top-right of the viewport-locked shell |
| **Original (`1f3c9bc`)** | `v0` | `app/components/v0/V0Site.tsx` (scoped `.v0-root`) | `next/dynamic` (`ssr: false`) | Historic `1f3c9bc` snapshot + `public/v0/*` | `VersionSwitcher current="v0"` in a `fixed right-4 … z-50` wrapper |

## 2. Vertical Scroll Stack & Color Handoff Seams on `/`

`StudioSite` mounts `StudioLoader` (`loader/`, see "Loading Screen" in §3; it is unmounted once its expansion ends) and two root controllers: `SmoothScrollDamper` (`0.75×` vertical wheel scale via `WHEEL_SCALE`, exponential damping `DAMP_RATE = 12`; yields immediately on native scrollbar/keyboard/touch/`scrollTo`; fully bypassed on devices without a fine pointer and on the `software` tier; `?scroll=native` and `?scroll=wheel` are feel-test switches) and `CustomWindCursor` (C01 WebGL2 wind fluid + C04 hairline crosshair/brackets on fine pointers). Below them are six stacked scroll zones. The page uses `lvh` units throughout (owner default A5).

The Hero pause and settle flags live in a per-mount store (`heroSignals.ts`: `paused`, `settled`) that small bindings read (`heroBindings.tsx`: `HeroBgBinding`, `DavidBinding`, `MonolithBinding`), so a flag flip re-renders those bindings and not the page.

```text
[z-0]  Hero Wrapper (h-[200lvh] bg-[#041315], sticky h-lvh bg-[#C4D4E0], h-[98lvh] sentinel)
  ▲    overlapped by -mt-[200lvh]
[z-10] ScrollMonolithSection (h-[580lvh], sticky h-lvh)              Novapharm Wave -> #041315 Koi Pond + 3D Terrarium
  ▲    overlapped by -mt-[200lvh] (final 200lvh of Monolith)
[z-20] StudioSections
         ├─ StudioFeaturedH2 (min-h-[max(190lvh,…)] / md:480lvh, +15°)  #EBF2F7 -> #F3F6F6 (48%) -> #F7F4EC (--h2-grad-h)
         └─ StudioGalleryBackdrop (ArchiveM3 -> ExpP3 -> Awards)       #F7F4EC (0px exact seam) -> #FFFFFF (bottom 180px fog)
       ConwestEditorialSection (380lvh / md:460lvh + tail 85lvh)       #FFFFFF (0px exact seam; portraits pinned through tail)
  ▲    overlapped by marginTop: -185lvh (100 + 85)
[z-30] MonumentRidgelineFooter (185lvh, sticky h-lvh)               0.18 dim veil + 6-vertex mountain wipe -> h-[50lvh] #f3f8f5
```

Root: `StudioSite` wraps everything in `bg-[#F7F4EC]`.

### Section-by-Section Scroll & Seam Contract

| # | Zone & Component | Geometry & Overlap | Kinematics & Surface Handoff |
| --- | --- | --- | --- |
| 1 | **Hero Stage** (`HeroBgD02AlpineHills`, `DavidBackdrop`, `FaceParticleStage`) | `z-0`, wrapper `h-[200lvh] bg-[#041315]` (`data-zone="hero"`), sticky `h-lvh bg-[#C4D4E0]` (`data-hero-stage`); `h-[98lvh]` `heroSentinelRef` | Locked stationary while Zone 2 sweeps over it. Rear alpine sky + `CloudShader` behind `far-mountains.webp` (`z-0`) → pre-rasterized Cormorant `500` `"DAVID"` (`z-[2]`, `opacity: 0.0001 → 1`, revealed once the portrait has settled and the loader has released) → particle bust (`z-10`; 90k desktop / 52k `<768px`, 42k `low` tier, 16k `software`-tier engine cap; the `software` tier actually runs `softwareFaceWorker.ts` with 20k) → foreground ridge + valley fog (`z-20`). The particle canvas, copy-email/GitHub group and version switcher are withheld until the loader releases. |
| 2 | **Wave & Crystal Terrarium** (`ScrollMonolithSection`, `NovapharmWaveOverlay`, `AsciiKoiPondCanvas`) | Outer `z-10 -mt-[200lvh]` in `StudioSite`; runway `h-[580lvh]` (`data-zone="monolith"`), sticky `h-lvh` stage | `NovapharmWaveOverlay` (`z-30`) sweeps `scrollY: 0 → 0.96 * vh` (`NOVAPHARM_WAVE_SPAN_VH`), updating both the CSS `clip-path` on `sheetRef` (48 wave segments: 49 wave vertices plus 2 bottom corners, 51 polygon vertices, built by `createWaveClipBuilder` in `waveClipPath.ts` and written only when the string changes) and the WebGL2 meniscus in the same RAF tick. Reveals `#041315` backing → `AsciiKoiPondCanvas` (`z-10`) → 4-face Crystal Terrarium (`z-20`, detent rotation from `spinStart = runwayTop + lvh` to `featuredTop - lvh * 0.1`, where `lvh` is one viewport in px; both computed in `measure()` of `ScrollMonolithSection`). While the wave rises, an opaque `#041315` block (`occluderRef`, GPU tiers) sits behind the sheet below the clip's lowest vertex: no pixel changes, and the compositor skips the Hero layers under it (a polygon-clipped sheet is no occluder). Koi pond and terrarium draw only rows the wave has uncovered: `updateReveal` sends a row count (CSS px from the canvas bottom, or `"all"`) from cached geometry plus a short lead; each worker scissors to it and does not loop at 0. |
| 3 | **Featured Projects** (`StudioSections` → `StudioFeaturedH2`) | Outer `z-20 -mt-[200lvh]` in `StudioSite`; `min-h-[max(190lvh,calc(92lvh+480px))] md:min-h-[480lvh]`, sticky `h-auto md:h-lvh` | Overlaps final `200lvh` of Monolith so Koi Pond stays pinned while the sheet rotates from `translate3d(15%, 110lvh, 0) rotate(15deg)` to flat over `enterSpan = vh / 1.12`. Horizontal velocity-skew runway starts at `0.92 * enterSpan` across 4 `featuredWorks`. While the card layers are warm (desktop, GPU tiers, section in the viewport) each plate carries `filter: brightness(1)` (`PLATE_SURFACE_FILTER`): no pixel changes, and the skewing, clipped plate keeps one offscreen buffer between frames. Ground: `#EBF2F7 → #F3F6F6 (48%) → #F7F4EC`, ending at `--h2-grad-h` (440px on mobile, `100lvh` from `md`) + 256px kōzo tile + B6 sky canvas. |
| 4 | **Linked Natural Gallery** (`StudioGalleryBackdrop` → `StudioArchiveM3`, `StudioExperienceP3`, `AwardsThrowableMedallions`) | Normal flow inside `StudioSections` (`bg-[#F7F4EC]`); `AwardsThrowableMedallions` is a `next/dynamic` chunk | Ground gradient has a top seam mask `TOP_SEAM_MASK`: 0 at 0px, 0.55 at 28px, 1 at 64px, so `y = 0` is exact `#F7F4EC` (zero seam from `StudioFeaturedH2`). 20 canvases: 8 vertical-parallax watercolor mountain/pine strata in 3 zones (`24%`, `25–61%`, `60–98%`), drifting-fog bands (CSS-animated, `.sgb-paused` offscreen) and a sticky upper-38% sky canvas; dissolves across a bottom `180px` (`sm:210px`) morning-fog band into pure `#FFFFFF`. No CSS mask sits on the sky box or the three ridge bands: the sky's fade is drawn into the sky canvas and the box is clipped to its visible 56% (`SKY_ZONE_CLIP`); each band's bottom fade is a still copy of what lies under it (`BandFadeCover`) with alpha `1 - fade`. Hosts 7-item `StudioArchiveM3` (incl. `Blazing Audio`), 40/60 `StudioExperienceP3` 7-card 3D deck, and open borderless 5-stone `AwardsThrowableMedallions` (`500px` / `md:340px`). |
| 5 | **Editorial Portraits** (`ConwestEditorialSection`) | `pointer-events-auto z-10 bg-white`; `min-h-[calc(380lvh+var(--conwest-tail))]` (`md:` 460lvh), tail set as `${tailHoldVh}lvh` = 85lvh, sticky `h-lvh` | Pure `#FFFFFF` seam from Zone 4. Staggered 6-word `"Real Code. Real Craft. Real Impact."` headline + 3 rising film-portrait cards. `tailHoldVh={MONUMENT_FOOTER_RUNWAY_DVH}` (85, applied as `lvh`) keeps the 3 settled portraits pinned behind Zone 6. The three stills are fetched and decoded ahead of the scroll by the `editorial-images` warm-up (not on the `software` tier). |
| 6 | **Monument Footer** (`MonumentRidgelineFooter` → `RidgelineDitherFooter`) | `z-30`, `marginTop: -185lvh`, `height: 185lvh` (`TOTAL_SPACER_DVH`, applied as `lvh`), sticky `h-lvh` | Overlaps Conwest's pinned tail across `MONUMENT_FOOTER_RUNWAY_DVH = 85` (lvh). Drives a `0 → 0.18` `rgb(14,24,19)` dim veil, 6-vertex `computeMonumentPolygon(m)` clip-path, and `5% → 0%` upward parallax on a bottom-anchored `h-[clamp(374px,32vw,462px)]` full-bleed Alpine Cloud-Eye Bayer-dither footer (`bg-[#14211a]`), keeping Conwest's upper portraits framed above it. |

### Hero Cover & Return

Three observers in one effect of `StudioSite` follow the `h-[98lvh]` sentinel:

- **Pause**: sets `hero.paused` (also set by `document.hidden`). Fog, parallax and clouds stop; `FaceParticleStage` observes the same sentinel through `visibilityTargetRef`.
- **Cover** (`software` tier only): once the sentinel is `HERO_COVER_MARGIN_PCT` (22) percent of a viewport past the top edge, `data-hero-covered="true"` is set on the Hero zone and every `[data-hero-layer]` gets `visibility: hidden` (rule in `app/globals.css`; contexts stay alive). With a GPU the layers stay composited: hiding them made Chrome free their textures in one burst seconds later, one long frame.
- **Return** (all tiers): a `HERO_RETURN_MARGIN_PCT` (150) observer fires on the way up, at about 2.5 viewports of `scrollY`, before the Hero is in view. It removes `data-hero-covered` and calls `img.decode()` on the four plates (`img[data-perf-layer="hero-plates"]`), because Chrome drops a decoded image 30 s after its last raster.

## 3. Multithreaded Worker & GPU Shader Architecture

### OffscreenCanvas Web Workers (+ Companion CPU Synthesis Worker)

Eight studio worker modules, created at ten `new Worker(` sites:

- `app/components/studio/FaceParticleStage.tsx` (`getOrCreateWorkerBridge`): `app/components/studio/softwareFaceWorker.ts` (software tier) or `app/components/studio/worker.ts`.
- `app/components/studio/ScrollMonolithSection.tsx` (`getOrCreateMonolithWorker`): `app/components/studio/monolithWorker.ts`.
- `app/components/studio/AsciiKoiPondCanvas.tsx` (`getOrCreateKoiPondWorker`): `app/components/studio/asciiKoiPondWorker.ts`.
- `app/components/studio/CustomWindCursor.tsx` (`getOrCreateWindWorkerBridge`): `app/components/studio/windFluidWorker.ts`.
- `app/components/studio/AwardsThrowableMedallions.tsx`: `app/components/studio/awardsArenaWorker.ts`, plus two instances of `app/components/studio/awardsMineralWorker.ts` (stones 0 to 2 and the grain on the first, the rest on the second).
- `app/components/studio/awardsArenaWorker.ts`: one more mineral worker, spawned only by the arena's main-thread fallback.
- `app/components/studio/featuredH2/skyAtmosphere.ts` (`bakeKozoTileInWorker`): `app/components/studio/featuredH2/kozoTileWorker.ts`, a short-lived worker that draws and PNG-encodes the 256 px paper tile on its own `OffscreenCanvas` (8 s timeout, then the page bakes it).

Six of them drive a transferred `OffscreenCanvas` (`softwareFaceWorker.ts` with Canvas2D, the rest with WebGL2 / Three.js); `awardsMineralWorker.ts` is CPU-only. Every worker module gates `self.onmessage` with `typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope`. The four GPU pipelines the loader waits for (koi, terrarium, wind, Awards arena) post a `warm` message (`core/warmMessage.ts`) once shaders are linked, textures uploaded and a real draw forced to completion.

Tier (`app/components/studio/gpuTier.ts`): `high`, `low` or `software` (software WebGL rasterizers such as SwiftShader or WARP, or no 3D context; `?tier=` forces one and skips the probe). The `software` tier is the acceleration-off path and uses these modules and rules:

- The koi pond, terrarium and Awards arena run on the main thread (`app/components/studio/softwareKoiPond.ts`, `app/components/studio/SoftwareVitrine3D.tsx` (CSS 3D), `app/components/studio/awards/softwareMineralArena.ts`); the Hero particles run in `softwareFaceWorker.ts`.
- Canvases painted once are shown as background-image bitmaps in their parent's tiles (`softwareCanvasBitmap.ts`, entered through `softwareCanvasBitmapLazy.ts`, which returns `null` and loads nothing on the other tiers): Hero clouds, Projects sky, Gallery ridges and fog.
- The wheel damper and Hero parallax are off; the wave clips with a rectangular `inset()` and a 180 px Canvas2D strip draws the crest; Gallery strata move with a 2D transform, only near groups written; the plate filter is not set; covered Hero layers are hidden.

| Worker & Host | Workload | DPR / Resolution & Cadence (today) | Hard `0%` Pause & Occlusion Contract |
| --- | --- | --- | --- |
| `app/components/studio/worker.ts` (`FaceParticleStage`, `app/components/studio/particleEngine.ts`); software tier: `app/components/studio/softwareFaceWorker.ts` | WebGL2 Transform Feedback portrait (`90k` desktop / `52k` `<768px`; `low` tier capped at `42k`), `"Hi."` morph, curl wake. Software tier: Canvas2D worker, 20k particles | DPR cap 1.5 high / 1.0 low / 0.65 software (`FaceParticleEngine.resize`). Cadence (`tick` in `worker.ts`): uncapped while active on high, 32 ms idle; low 16 ms active / 40 ms idle; software 40 ms. `softwareFaceWorker.ts`: `ACTIVE_INTERVAL_MS = 32`, backing at most 540 px wide. 3-tick VSync refresh calibration; GPU pre-warmed with `gl.finish()` | The page posts `visibility` hidden when `heroSentinelRef` (`h-[98lvh]`) exits the viewport or `document.hidden`, and the worker stops its loop; `prefers-reduced-motion` gives a single static frame. The software tier also stops once idle. Reports `hero-particles` ready to the loader. |
| `app/components/studio/monolithWorker.ts` (`ScrollMonolithSection`, `monolithScene/*`) | Three.js 4-chamber Crystal Terrarium + transferred `ImageBitmap` titles & cumulus clouds | Worker `getMonolithDprCap()` 1.25 high / 1.0 low / 0.55 software; the page clamps the canvas at 1.25 too. Cadence (`tick`) 15.5 ms high, 32 ms low, 62 ms software | Starts when `canInit`: `heroSettled`, first scroll, a 2600 ms `setTimeout`, or, with the loader up on a hardware tier, at mount (it reports `terrarium` warm). The software tier has no timer, waits for real scroll and renders `SoftwareVitrine3D`. `updateScroll` sends `inView: false` when `document.hidden`, the runway is offscreen, `scrollY < runwayTop + 4`, or `scrollY >= featuredCoverY + 2` (`featuredCoverY = featuredTop + vh / 1.12`, set in `measure()`; software `featuredTop + vh * 0.45`). In view it draws only the revealed rows (`revealPx`, scissor). |
| `app/components/studio/windFluidWorker.ts` (`CustomWindCursor`) | WebGL2 2D Navier-Stokes wind fluid (`SIM_RES=96`, `DYE_RES_HIGH=512` / `DYE_RES_FALLBACK=256`, `10` Jacobi pressure iters; low tier SIM 64, 6 iterations, dye 256; `WorkerGlobalScope` guard) | Display scale 0.75× CSS px (0.6× low). Minimum step `WIND_MIN_STEP_INTERVAL_MS = 13.5` ms (about 74 Hz), 32 ms low; splats coalesced `<= 1/frame` | With the loader up the worker is created at mount (canvas `display: none`), links its programs, does one real step and reports `wind` warm; otherwise it starts on first `pointermove`/`pointerdown` or `DEFERRED_INIT_IDLE_TIMEOUT_MS = 5500`. Hard-sleeps after `WIND_IDLE_SLEEP_MS = 1800` of stillness or `document.hidden`; none on touch, reduced motion or the software tier (they report `wind` warm at once). |
| `app/components/studio/asciiKoiPondWorker.ts` (`AsciiKoiPondCanvas`) | 2-pass WebGL2 painterly-to-ASCII koi pond (`2×` cell `SCENE_FBO`, ~180 cols + 32-glyph woven atlas; the willow loop bound is a uniform so the shader compiler does not unroll it; `WorkerGlobalScope` guard) | Worker `getKoiDprCap` 1.25 high / 1.0 low / 0.5 software (`MAX_DPR = 1.5` in `AsciiKoiPondCanvas.tsx` is overridden). Cadence (`onFrame`) 15.5 / 32 / 66 ms; staggered 1 texture upload/frame | Init on `canInit`, as the terrarium; reports `koi` warm. Pauses via `setActive(false)` on the same gates as `monolithWorker`; draws only the rows `setReveal` has revealed. Software tier: main-thread `app/components/studio/softwareKoiPond.ts` at `FRAME_INTERVAL_MS = 40`, backing at most 640 px wide. |
| `app/components/studio/awardsArenaWorker.ts` + `app/components/studio/awardsMineralWorker.ts` (`AwardsThrowableMedallions`) | Three.js 3D rigid-body alpine mineral stones (`compileAsync` pre-warm) with two `awardsMineralWorker.ts` instances synthesizing stone PBR maps (`1024×384`) & rear stone (`512×512`) as transferable `ArrayBuffer`s | DPR cap 1.5 high / 1.0 low / 0.65 software (`maxRenderDpr`); native RAF **only while moving/interacting**; the mineral workers terminate on completion. Software tier: main-thread `app/components/studio/awards/softwareMineralArena.ts` at dpr 1 | The `awards-arena` warm-up (order 0 under the loader, 40 after) builds the arena, streams its inlays in scheduler slices and reports `awards-arena` warm; otherwise it pre-warms `PREWARM_MARGIN_PX = 700` ahead of the viewport. Self-sleeps on physics settle or `POINTER_IDLE_SLEEP_MS = 1500`; hard-pauses via `setVisible(false)` outside a `40px` IO margin, `document.hidden`, or reduced motion. |
| `app/components/studio/featuredH2/kozoTileWorker.ts` (`skyAtmosphere.ts`) | One-shot 256 px kōzo paper tile bake (Canvas2D on its own `OffscreenCanvas`, PNG blob) | n/a (no loop) | Runs once, from the `kozo-paper-tile` warm-up (`StudioSections`, `warmKozoTile`) or when `StudioFeaturedH2` first needs the tile; the caller terminates it on the result. |

### Main-Thread GPU Shaders & Animated Atmospheric Canvases

Frame callbacks in these loops read the page's scroll offset from `core/scrollOffset.ts` (`scrollOffsetAt(frameTime)`), not `window.scrollY`: clouds, the Projects sheet and sky, the Gallery sky, the Editorial section and the footer wipe. The wave overlay keeps its own copy refreshed by a scroll listener.

| Component | Renderer | Resolution & Cadence (today) | Hard `0%` Pause & Occlusion Contract |
| --- | --- | --- | --- |
| `app/components/studio/heroThemes/HeroBgD02AlpineHills.tsx` | WebGL2 3-octave quintic fBm valley fog (2D fallback) + 4-layer vertical-only parallax | Fog canvas 0.32× CSS px capped 480×160 high, 0.25× capped 360×120 low, 0.2× capped 320×100 for 2D (`syncCanvasSize`); `FOG_HIGH_INTERVAL_MS` / `FOG_LOW_INTERVAL_MS` / `FOG_SOFTWARE_INTERVAL_MS` = 32 / 42 / 66. Software fog draws one static 2D frame and has no loop; software also has no parallax | Deferred 1 RAF after mount. Fog pauses when `paused`, `scrollOccluded` (`scrollY > 0.40 * vh`, `FOG_OCCLUSION_VH_RATIO`; software `FOG_SOFTWARE_OCCLUSION_PX = 24`), `document.hidden`, or reduced motion. Parallax is Y-only and self-sleeps on settle. |
| `app/components/studio/CloudShader.tsx` | Hero sky clouds behind `far-mountains.webp` (WebGL1 volumetric billow noise). The bottom-14% horizon fade is the shader's last pass (`FADE_FRAG`) and the CSS `mask-image` is dropped once that program links. Software: Canvas2D fade, painted once, shown as a bitmap | Requested `renderScale` 0.75; effective min(requested, 0.48) high, 0.36 low, 0.28 software, max width 960 / 640 / 480 (`syncCanvasSize`); `CLOUD_MIN_INTERVAL_MS = 32`, low `CLOUD_LOW_INTERVAL_MS = 48` | Deferred 1 RAF after mount. Pauses when scrolled past Hero (`scrollOffsetAt(frameTime) >= vh * maxScrollVh`, 0.95), `!active` (`!paused`), IO offscreen, `document.hidden`, or `prefers-reduced-motion`. |
| `app/components/studio/NovapharmWaveOverlay.tsx` | WebGL2 single-triangle optical liquid meniscus + TPDF dither | 0.75× CSS px high, 0.6× low; software 0.5× width with a 90 px-high Canvas2D backing for a 180 px strip. The loop runs every vsync while `0 < scrollY < 0.96 * vh`, including when scrolling stops mid-sweep (software tier is scroll-driven, at most one draw per 32 ms at rest) | WebGL2 pre-warm on a 2200 ms `setTimeout` on hardware tiers only, no idle callback, or first `scrollY > 0`. Hidden at `0%` when `scrollY <= 0`, `scrollY >= 0.96 * vh`, or `document.hidden`. |
| `app/components/studio/RidgelineDitherFooter.tsx` | WebGL2 8×8 Bayer ordered-dither Alpine valley + volumetric Cloud-Eye + upright serif `DAVID` / `ORDONEZ` behind 1px mountain skyline + radial dusk/dawn Day↔Night dissolve (one-shot static Canvas2D frame on `software` tier & reduced motion) | Native Bayer-cell resolution (`1px = 2` CSS px on high, `2.5` on low; `image-rendering: pixelated`); native RAF only while revealed & visible; `software` tier draws once on resize / theme toggle (0 RAF loop). Assets, lettering bake, and WebGL2 program pre-warmed under the loader via the `footer-alpine` warm-up (order 50) | Externally gated by `MonumentRidgelineFooter` `revealActive` (`false` = `0%` across Zones 1–5), plus IO, `document.hidden`, and reduced motion. |
| `StudioFeaturedH2` & `StudioGalleryBackdrop` sky canvases | Pre-baked Canvas2D sprites (*suyari-gasumi* ribbons, swallows, pollen) | H2 sky: `ATMOS_RENDER_SCALE = 0.75` (0.5 software), `ATMOS_MIN_INTERVAL_MS = 32` (`app/components/studio/featuredH2/skyAtmosphere.ts`). Gallery sky: DPR 1 (0.5 software), `SKY_MIN_INTERVAL_MS = 15.5`, software 66 ms (`app/components/studio/galleryBackdrop/kozoAndSkySprites.ts`) | The 20 Gallery canvases are baked by the `gallery-backdrop` warm-up in idle slices (order 30); if the visitor arrives first, the approach observer (`rootMargin: "420px 0px"`) hands the queue back to its own frame loop. The sky loop runs while a marker over the upper 56% of the sky box is on screen and the backdrop is in view. H2 sky (`isAtmosAllowed`): section in the viewport, sheet visible, tab visible, no scroll loop pending, `lastPIn > 0.0005`. Both stop when hidden or reduced motion. |

*(Alternate views `v1` and `v2` use a separate ShaderToy worker at `app/components/scenes/shadertoy/worker.ts`, loaded only when those views mount.)*

### Loading Screen & Start-up Order

`StudioLoader` (`app/components/studio/loader/`) is rendered in the server HTML so it paints before any script runs; `startLoader` (`controller.ts`) drives it after hydration. While it is up the page cannot scroll (wheel blocked, `html` overflow hidden, siblings `inert`, scroll at 0). Design: `docs/perf/loader/DESIGN.md`; items: `docs/perf/loader/READINESS.md`.

- **Readiness** (`readiness.ts`, `items.ts` `MANIFEST`): weighted items that report done or failed: `fonts`, the four Hero plates, `hero-particles`, `loader-picture-1`, `koi`, `terrarium`, `wind`, `awards-arena`, `warmups` and `prewarm` (unless `?prewarm=off`). The counter shows `floor(60 * progress)` and holds at 59 until the set is sealed and every item has settled; there is no time cap on loading, except that a GPU pipeline that never reports is marked failed after `GPU_PIPELINE_REPORT_TIMEOUT_MS` (30 s). Koi, terrarium, wind and the Awards arena start under the loader on the hardware tiers (`loaderUp`).
- **Counter** (`counter.ts`): `NN / 60 fps`, at most one whole step per frame and `MAX_STEPS_PER_SECOND = 90`; below 60 fps it keeps wall-clock pace (60 steps a second).
- **Pictures** (`pictures.ts`): `LOADER_PICTURE_STEMS` is the loop set (8 of the 16 pictures in `public/loader/`; AVIF with WebP fallback, hard cuts, `PICTURE_DWELL_MS = 750`, same sequence on every visit). Picture 0 is in the server HTML and preloaded.
- **Prewarm tour** (`prewarm.ts`, `prewarmPlan.ts`, `prewarmStart.ts`; its own chunk): once every other item has settled it scrolls the page down and back up under the loader in quarter-viewport stops (`planStops`; each stop waits until frames are on time), with the cover at opacity `0.999` so the compositor draws what is under it. This links the browser's own GPU programs before the visitor's first scroll. It returns to the start, then waits until the Hero's observers have run and the images it brought into view (and those in `core/pendingImages.ts`) are decoded.
- **Reveal** (`controller.ts`, `reveal.ts`): when the counter reads 60 the picture on screen finishes its slot, then the window cuts to the live Hero stage scaled to the window (`scaleHeroToWindow`), holds `HOLD_MS` (one picture slot) and expands over `EXPAND_MS = 1100` while the paper panels slide away (Web Animations, `transform` and `opacity` only). Reduced motion cross-fades. At the cut the Hero stage gets `will-change: transform` (cleared in `dispose`): without it Chrome redraws the Hero's layers at the reduced scale and frees their textures in one batch a few seconds after the loader goes. Then `StudioSite` unmounts the loader, the withheld Hero parts fade in (`data-loader-state="release"`) and 700 ms later `settled` clears the state.
- **Notice** (`accelNotice.ts`, `LoaderNotice.tsx`, loaded only when needed): a dismissible line when acceleration looks off or 3D is unavailable; silent for a merely weak GPU.
- **Switches** (`params.ts`): `?loader=skip|hold|<0..1>|full|short`, `?loaderHold=<ids>`, `?notice=`, `?prewarm=off|on`.

After the loader the scheduler in `core/warmup.ts` is idle-only again. Warm-ups today: `awards-arena` (declared at import of `StudioSections` so `whenAllWarm()` cannot resolve before its chunk loads), `kozo-paper-tile`, `gallery-backdrop`, `editorial-images`, `footer-alpine`.

### Shared Runtime (`app/components/studio/core/`)

- `warmup.ts`: the warm-up scheduler. `registerWarmup(name, fn, order)` runs a section's one-time work (bakes, uploads, decodes) in idle slices of at most `SLICE_MS = 4`, never during scroll motion, in ascending `order`; `ctx.checkpoint()` is the cooperative yield, `ctx.handoff()` says the rest is off the main thread. `whenAllWarm()` resolves (never rejects) once every registered or `declareWarmup`'d warm-up has settled; one unsettled after `WARMUP_TIMEOUT_MS` (90 s) counts as settled. `setWarmupFullSpeed(true)` is loader mode.
- `scrollOffset.ts`: the scroll offset readable inside a frame callback without a layout read. Kept by a capture-phase scroll listener, `publishScrollOffset` (the damper, after its write) and `refreshScrollOffset` (measure paths). `scrollOffsetAt(frameTime)` first lets the damper do that frame's step (`setFrameStepper`), so a loop that runs before the damper in the same frame draws the position the page shows.
- `frameTick.ts` (`runFrames`, a per-frame driver for the loader's counter and tour), `pendingImages.ts` (`trackImageLoad`, `whenTrackedImagesSettled`: images fetched ahead with `new Image()`, which the tour waits for), `warmMessage.ts`, `noParallelCompile.ts` (`?noParallelCompile=1` hides `KHR_parallel_shader_compile` from the koi and terrarium workers).
- `testHooks*.ts`: URL switches that do nothing without a parameter. `?freeze=<ms>` fixes every routed clock, `?seed=<n>` seeds `Math.random` and the PRNGs, `?only=a,b` / `?without=a,b` select layers, `?null=1` (with `?only`) draws a flat `#808080`, `?tier=high|low|software` forces the tier. Layer ids: `hero-plates`, `hero-clouds`, `hero-fog`, `hero-particles`, `wave`, `koi`, `terrarium`, `wind`, `damper`, `projects-sheet`, `projects-sky`, `gallery-sky`, `gallery-mountains`, `gallery-fog`, `archive-preview`, `experience-deck`, `awards-arena`, `editorial`, `footer-ridgeline`. Workers get the switches in their init message. `?scissorProbe=1` paints unrevealed koi and terrarium rows magenta.
- `perf*.ts` (only `perfProbe.ts` is in the initial JS): the frame registry and the `?perf` diagnostics overlay (`?perf=headless` for tests). The rest loads on demand; with no parameter nothing is wrapped or sent.

## 4. Module Directory Map & Archived Components

`/prototypes` (`app/prototypes/` and `app/components/prototypes/`) has been removed. Non-production Studio experiments remain quarantined in `app/components/studio/archive/` outside the runtime graph (nothing outside it imports it).

```text
app/
├── layout.tsx                              # Fonts (--font-harvey, --font-cormorant, --font-geist-*), manual scroll restoration, Analytics
├── page.tsx                                # PortfolioView router ("studio" default; lazy "synthwave", "terminal", "v0")
├── content.ts                              # Shared v1 + v2 data (parity-tested)
├── api/ask/{route,knowledge}.ts            # Terminal "ask" API route & knowledge base
└── components/
    ├── VersionSwitcher.tsx                 # Shared v0/v1/v2/v3 switcher mounted by all four views
    ├── MainSite.tsx                        # v2 Synthwave view (+ CircularCarousel, TypingTest, hero/*, scenes/*)
    ├── terminal/                           # v1 Terminal view (TerminalSite.tsx, Console.tsx, commands.ts)
    ├── v0/                                 # v0 Historic 1f3c9bc view (V0Site.tsx, V0SynthMoon.tsx, V0TypingTest.tsx)
    └── studio/                             # v3 Studio view (active production tree)
        ├── StudioSite.tsx                  # Root scroll/overlap compositor, loader host, Hero sentinel observers
        ├── heroSignals.ts, heroBindings.tsx # Hero paused/settled store and the bindings that read it
        ├── loader/                         # Loading screen (StudioLoader, controller, readiness, items, prewarm*, reveal)
        ├── core/                           # Shared runtime (warmup, scrollOffset, frameTick, testHooks*, perf*)
        ├── gpuTier.ts                      # high / low / software tier detection
        ├── HeroCopyEmail.tsx               # Hero top-left one-click copy-email utility
        ├── StudioSections.tsx              # StudioFeaturedH2 + StudioGalleryBackdrop(ArchiveM3, ExperienceP3, Awards via next/dynamic)
        ├── studioData.ts                   # Distilled Studio data (identity, featuredWorks[4], archiveWorks[7], protoExperiences[7], protoAwards[5])
        ├── SmoothScrollDamper.tsx          # Global 0.75x wheel damper (data-no-nested-scroll fast-path + cached bounds)
        ├── scrollDamperCore.ts             # Damper maths (real-dt exponential step, device-pixel settle, ?scroll switch, wheel/touchpad classifier); unit-tested
        ├── CustomWindCursor.tsx            # C01 wind fluid bridge + C04 crosshair/brackets (+ windFluidWorker.ts)
        ├── FaceParticleStage.tsx           # Particle bridge (+ worker.ts, softwareFaceWorker.ts, particleEngine.ts, introTextTargets.ts)
        ├── DavidBackdrop.tsx               # Pre-rasterized Cormorant "DAVID" backdrop
        ├── CloudShader.tsx                 # Hero sky clouds behind far-mountains.webp (WebGL1)
        ├── heroThemes/                     # Active Hero theme: HeroBgD02AlpineHills.tsx, types.ts
        ├── NovapharmWaveOverlay.tsx        # Synchronized wave clip-path + async-compiled WebGL2 natural meniscus shader
        ├── waveClipPath.ts                 # Allocation-light wave clip-path string builder
        ├── ScrollMonolithSection.tsx       # 580lvh runway hosting AsciiKoiPondCanvas + monolithWorker
        ├── AsciiKoiPondCanvas.tsx          # Koi pond bridge (+ asciiKoiPondWorker.ts; software tier: softwareKoiPond.ts)
        ├── monolithWorker.ts               # Three.js terrarium worker
        ├── SoftwareVitrine3D.tsx           # Software-tier CSS 3D terrarium stand-in
        ├── softwareCanvasBitmap.ts, softwareCanvasBitmapLazy.ts # Software-tier bitmap presenter and its on-demand entry
        ├── monolithScene/                  # vitrineChassis.ts, bsaEmblem3D.ts, botanicalDioramas.ts (chamber dispatcher)
        │   └── dioramas/                   # shared.ts, utTower.ts, lighthouse.ts, laurelCrown.ts, eagleScout.ts
        ├── StudioFeaturedH2.tsx            # +15deg dawn-sky sheet & horizontal kinetic velocity-skew runway
        ├── featuredH2/                     # skyAtmosphere.ts (kozo tile + micro-chunked sky sprites), kozoPaper.ts, kozoTileWorker.ts
        ├── StudioGalleryBackdrop.tsx       # Orchestrator for continuous #F7F4EC -> #FFFFFF watercolor backdrop
        ├── galleryBackdrop/                # kozoAndSkySprites.ts, watercolorMountains.ts
        ├── StudioArchiveM3.tsx             # 2-col directory + uncropped spring hover preview
        ├── StudioExperienceP3.tsx          # 40/60 index + 3D draggable career dossier deck
        ├── AwardsThrowableMedallions.tsx   # Borderless 5-stone arena (parallel awardsArenaWorker.ts + two awardsMineralWorker.ts)
        ├── awards/                         # arenaTypes.ts, mineralPalettes.ts, medallionTextures.ts, cabochonGeometry.ts, softwareMineralArena.ts
        ├── ConwestEditorialSection.tsx     # Sticky 3-portrait editorial runway with tailHoldVh pinning
        ├── MonumentRidgelineFooter.tsx     # -185lvh 6-vertex mountain-wipe wrapper
        ├── RidgelineDitherFooter.tsx       # Minimal links-only Alpine Cloud-Eye Bayer-dither footer (+ public/icons/*.svg + public/footer/*)
        ├── ridgeline/alpineFooterEngine.ts # WebGL2 Cloud-Eye Bayer shader, lettering baker, asset preloader & software 2D renderer
        ├── ridgeline/alpineEyeKinematics.ts # Zero-DOM ocular spring gaze, blink, pupil & intermittent glitch physics
        └── archive/                        # Preserved non-production experiments (excluded from runtime)
            ├── HeroFloatingGlyphs.tsx
            ├── heroThemes/                 # HeroBgD01AsciiClouds, HeroBgD03Risograph, HeroBgD05SumiePeaks, HeroBgN02Ocean
            └── footer/                     # Archived Fukibokashi footer (FukibokashiBackdropCanvas, FukibokashiVectors, SxlvxRevealFooter)
.github/workflows/ci.yml                    # CI gate
tests/                                      # Top level: v1/v2 specs; studio/ (Studio v3 specs, playwright.studio.config.ts); unit/ (`npm run test:unit`);
                                            #   guards/ (size budget); perf/ (test server, machine lock, scroll and loader scripts); support/
tools/                                      # Offline asset generators (face-particles.py, depth.py, split-layers.py, loader-pictures.mjs)
```

## 5. Architecture Decision Records (ADRs)

- **ADR-1 — `OffscreenCanvas` Workers over main-thread WebGL**: Isolates shader compilation, GPU pre-warming (`gl.finish()` / `compileAsync()`), binary decoding, and per-frame draw calls from React hydration, font rasterization, and DOM scroll — keeping the main thread free of frame drops.
- **ADR-2 — `WorkerGlobalScope` runtime guard over `typeof window === "undefined"`**: Next.js 16 Turbopack folds `typeof window` to `"object"` inside `[app-client]` bundles, dead-code-eliminating `self.onmessage` in dual-use worker files. `typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope` survives bundling while keeping main-thread fallback imports side-effect-free.
- **ADR-3 — No layout reads in wheel, scroll or frame loops (`SmoothScrollDamper`, `core/scrollOffset.ts`)**: Reading `documentElement.scrollHeight`, `getComputedStyle()` or `window.scrollY` after a style write forces a synchronous layout or style recalculation. The damper caches `maxScroll` and the device pixel ratio via `ResizeObserver(html, body)` + `resize`, caches scrollable-ancestor lookups (last-target fast path, `LAST_TARGET_CACHE_TTL_MS = 15000`; per-Element `WeakMap`, `NODE_SCROLLABLE_CACHE_TTL_MS = 15000`) and hands an unclassified element to a `ResizeObserver` instead of measuring it on the wheel path. Frame loops read `scrollOffsetAt`, not `window.scrollY`.
- **ADR-4 — `tailHoldVh` (85lvh) pinning Conwest behind `MonumentRidgelineFooter`**: Passing `MONUMENT_FOOTER_RUNWAY_DVH` (`85`) into `ConwestEditorialSection` extends its sticky hold by the exact reveal runway while `MonumentRidgelineFooter` overlaps by `-185lvh` (`100 + 85`). Conwest's 3 portraits stay rock-solid with 0px drift behind the rising 6-vertex mountain mask and remain framed above the settled `h-[50lvh]` footer.
- **ADR-5 — Dual data modules (`app/components/studio/studioData.ts` vs. `app/content.ts`)**: `v1` and `v2` share `app/content.ts` (full technical copy verified by `tests/content-parity.spec.ts`), whereas `v3` Studio uses distilled editorial copy in `app/components/studio/studioData.ts` sized for 4 featured plates, 7 archive rows, 7 experience dossiers, and 5 recognition stones.
- **ADR-6 — One-time GPU and bake work happens under the loader**: Shader links, texture uploads, canvas bakes, image decodes and the browser's own program links (the prewarm tour) are done before the reveal, so a first scroll links and allocates nothing large. The loader has no time cap on loading; its length is not a goal, smooth scrolling is.
- **ADR-7 — No per-frame compositor render passes**: Layers that change every frame must not need an offscreen pass. Hence no CSS `mask-image` over canvases (fades are drawn into the canvas or by still copies), an opaque block behind the clip-pathed wave sheet, a no-op filter on the skewing Featured plates, and `will-change: transform` on the Hero while the loader scales it. Covered Hero layers stay composited on GPU tiers; only the `software` tier hides them.
