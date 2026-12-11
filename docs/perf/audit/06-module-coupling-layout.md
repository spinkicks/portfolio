> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## 1. Verdict
Today, changing a section safely is hard. The performance rules are copied by hand into every layer rather than enforced in one place. Counts: 13 separate `scroll` listeners, 19 IntersectionObservers, 13 `prefers-reduced-motion` queries, and 6 hand-written OffscreenCanvas `WeakMap` bridges. DPR caps and frame-rate caps are repeated as literals in about 10 files. Sections also depend on each other's geometry through numbers nobody exported: the Monolith decides when it is covered by re-deriving Featured's `vh/1.12`. The Gallery's "Experience background" is not in Experience at all. It is a band placed by percentage inside `StudioGalleryBackdrop`. No test loads Studio v3, so breaking one of these couplings fails silently.

## 2. Coupling table (values that must stay in sync)
| Value | Where it lives (file:line) |
|---|---|
| Hero runway 200lvh | `StudioSite.tsx:118` `h-[200lvh]` ↔ `:175` `-mt-[200lvh]`. The wave measures progress from `scrollY 0` (`NovapharmWaveOverlay.tsx:675,776,796,838`), so it assumes the Monolith starts at the top of the document. |
| Monolith/Featured overlap 200lvh | `StudioSite.tsx:177` ↔ `ScrollMonolithSection.tsx:573` (`runway.offsetHeight - lvh*2`) |
| Monolith runway 580lvh | `ScrollMonolithSection.tsx:717` ↔ `:570` (`/ 5.8`) |
| Featured enter span `vh/1.12` | `StudioFeaturedH2.tsx:218,220` ↔ `ScrollMonolithSection.tsx:580` (koi + terrarium occlusion). Software tier uses `0.45*vh`, which exists only in the Monolith. |
| Wave span 0.96 | `NovapharmWaveOverlay.tsx:10` (exported, used nowhere else). Related thresholds written as independent literals: hero fog `0.4` (`HeroBgD02AlpineHills.tsx:31,462`; comment at `:441` says 34%), clouds `maxScrollVh={0.95}` (`:900`, `CloudShader.tsx:771-773`), parallax `0.92` (`HeroBgD02:365`), sentinel `h-[98lvh]` (`StudioSite.tsx:123`) |
| Footer runway 85 | `MonumentRidgelineFooter.tsx:10-11,339-340` → `StudioSite.tsx:180` → `ConwestEditorialSection.tsx:143,360,363`. This one is shared through an export, which is the pattern to copy. |
| Seam `#F7F4EC` | `StudioSite.tsx:112`, `StudioEntryCurtain.tsx:67`, `StudioFeaturedH2.tsx:1035,1041,1043`, `StudioGalleryBackdrop.tsx:128(rgb),152,498,508`, `kozoAndSkySprites.ts:758`, `skyAtmosphere.ts:282` |
| Seam `#FFFFFF` | `StudioGalleryBackdrop.tsx:128,148,154,508,604-617`, `StudioSite.tsx:179` `bg-white`, `ConwestEditorialSection.tsx:360,367` |
| `#041315` / `#f3f8f5` | `StudioSite.tsx:118`, `ScrollMonolithSection.tsx:735`, `NovapharmWaveOverlay.tsx:552`, `vitrineChassis.ts:882`, `softwareKoiPond.ts:132` / `MonumentRidgelineFooter.tsx:205,362`, `ridgelineEngine.ts:29,35` |
| DPR caps that disagree | `AsciiKoiPondCanvas.tsx:14` (1.5) vs `asciiKoiPondWorker.ts:54` (1.25); `ScrollMonolithSection.tsx:103,558` (literal 1.25 twice) |
| Frame-interval literals | `CloudShader.tsx:43-44` (32/48), `HeroBgD02:28-30` (32/42/66), `skyAtmosphere.ts:15` (32), `kozoAndSkySprites.ts:499,936` (15.5/66), `monolithWorker.ts:221`, `asciiKoiPondWorker.ts:1433`, `windFluidWorker.ts:23`, `softwareKoiPond.ts:30`, `softwareFaceWorker.ts:7` |
| Featured mobile height vs overlap | `StudioFeaturedH2.tsx:1018` `min-h-[max(190lvh,calc(92lvh+480px))]` can be shorter than the 200lvh overlap |
| Awards placeholder height | `StudioSections.tsx:17` (440/481px) vs the real component `AwardsThrowableMedallions.tsx:1121-1133` (padding + heading + 500/340px). On mobile they likely differ. |
| Hero image URLs listed twice | `StudioSite.tsx:24-29` vs `HeroBgD02:881-971` |
| Gallery bands placed by % of total height | `StudioGalleryBackdrop.tsx:545,564,588` (`top-[24%]`, `top-[25%] h-[36%]`, `bottom-[2%]`): silently tied to the heights of Archive, Experience and Awards |
| SmoothScrollDamper opt-in | `data-no-nested-scroll` at `StudioSite.tsx:111`, `StudioFeaturedH2.tsx:1016`, `StudioGalleryBackdrop.tsx:497`, read at `SmoothScrollDamper.tsx:199` |

**Docs that no longer match the code:**
- ARCHITECTURE.md says `dvh`; the code uses `lvh`.
- It says Featured is `min-h-[210vh]`; the code is above (190lvh minimum).
- It lists Clouds, Fog and Featured sky at "60 Hz 15.5ms"; the code uses 32ms.
- It lists the koi DPR as 1.5; the worker caps at 1.25.

### Three change scenarios
**a. Swap the Experience background.** The code to change is Zone 3B in `StudioGalleryBackdrop.tsx:561-583`:
- its parallax slots at `:312-313`;
- the masks `EXP_MARGIN_MASK` and `EXP_FOG_LATERAL_MASK`;
- the painters `paintExperienceMarginFar/Near` in `watercolorMountains.ts`;
- the shared `paintQueue`;
- the `sgb-paused` CSS contract (`:283-286`, `kozoAndSkySprites.ts:957-962`).

The percentage position has to keep matching the Archive's height. An animated replacement would need its own RAF loop, IntersectionObserver, `visibilitychange` handling, reduced-motion check, `getClientGpuTier()` call, frame-rate cap, DPR clamp, layout cache (copying the `measureLayout` pattern at `:329-358`), software path, and approach preload (copying `approachIo` at `:206-213`). None of that is enforced.

**b. Replace Featured with a new design of a different height:**
- `StudioSections.tsx:26`, and `StudioSite.tsx:177` (`-mt-[200lvh]`).
- `ScrollMonolithSection.tsx:570-580`: the koi pond and terrarium pause only when the new section covers the viewport at `featuredTop + vh/1.12`. If it covers later, they freeze while visible; if sooner, GPU work is wasted.
- `galleryBackdrop/kozoAndSkySprites.ts:1` imports `getSharedKozoTileUrlAsync` from `featuredH2/skyAtmosphere`, so deleting `featuredH2/` breaks the Gallery.
- The `#F7F4EC` bottom seam has to keep matching.
- `data-no-nested-scroll` has to be kept.
- The AGENTS.md rule "koi pauses at `pIn>=1`" is implemented in the Monolith, not in Featured.
- The same list of performance rules as (a) applies.

**c. Add an animated section between Gallery and Editorial.** Insert it at `StudioSite.tsx:178-179`. It must start and end on `#FFFFFF` (or the Gallery bottom fog `:604-617` and Conwest's `bg-white` must change). The footer is unaffected, because it overlaps only Conwest's `tailHoldVh`. Its warm-up would compete with the Awards 2400px prewarm (`AwardsThrowableMedallions.tsx:1032`), since there is no shared scheduler. There is no preload orchestrator: StudioSite decodes only the hero images (`:48-75`). With a worker, it would also need a new `new URL` literal, a `WeakMap` bridge, a 60ms deferred terminate, a `WorkerGlobalScope` guard, tier detection inside the worker, and everything listed in (a).

## 3. Findings
**1. Import graph.**
- Shared infrastructure in practice:
  - `gpuTier.ts` (17 importers);
  - `studioData.ts`;
  - `featuredH2/skyAtmosphere.ts` (also used by the Gallery);
  - `CloudShader.tsx` (Hero only).
- Cross-section reaches: Gallery → Projects (above). `awards/arenaTypes.ts:6` imports types from `../awardsMineralWorker` (worker types flow upward). `softwareFaceWorker.ts:3-4` imports `particleEngine` and `worker`.
- Runtime → `archive/`: none. The reverse exists: `archive/footer/SxlvxRevealFooter.tsx:7` imports `../../studioData`, and `archive/heroThemes/*` import `../../heroThemes/types`. `tsconfig.json:22-30` typechecks `archive/`, so moving those live files breaks typecheck.
- Worker URL literals:
  - `AsciiKoiPondCanvas.tsx:66`
  - `AwardsThrowableMedallions.tsx:146,155`
  - `awardsArenaWorker.ts:1722` (a worker that spawns a worker)
  - `CustomWindCursor.tsx:89`
  - `FaceParticleStage.tsx:69,72`
  - `ScrollMonolithSection.tsx:95`
- Duplicated helpers: `compileShader` in 5 files, `clamp` in 12, `smoothstep` in 5, and the worker guard in 7.

**4. Monolith files.**
- `awardsArenaWorker.ts` (2388 lines): tuning constants `:53-66`, 2D rear-face compositing `:137-300`, and one ~1,900-line `createAwardsArenaEngine` closure `:301-2190` (scene, materials, physics, pointer, RAF, nested worker spawn), then dispatch `:2191`. Split into `physics.ts` (pure), `materials.ts`, `rearFace.ts`, `engine.ts`, `worker.ts`.
- `vitrineChassis.ts` (2072): vector math `:39-68`, geometry accumulators `:85-376`, builders `:392-780`, GLSL `:794-1230+`. Split into `math`, `geometry`, `shaders/*.glsl.ts`, `materials`.
- `asciiKoiPondWorker.ts` (2021): protocol `:22-50`, about 900 lines of GLSL `:88-1000`, koi path data `:1000-1150`, atlas `:1156`, duplicated GL helpers `:1254-1330`, engine class `:1348-1980`, dispatch `:1981`. The main thread also imports it as a fallback (`AsciiKoiPondCanvas.tsx:267`).
- `windFluidWorker.ts` (1531): protocol `:43-89`, 11 shaders `:94-405`, FBO utilities `:410-700`, engine `:705-1291`, dispatch `:1292`.
- `RidgelineDitherFooter.tsx` (1436): one ~1,150-line component `:272-1428` containing a CSS string, the render loop and pointer/gust physics. Its CPU dither kernel duplicates `ridgelineEngine.ts:475` (see `:850`). It re-exports engine symbols (`:54-67`) that nobody imports.
- Next worst: `CloudShader.tsx` (GLSL, software sprite path, parallel compile and component in one file) and `StudioExperienceP3.tsx`.

**5. Software and hardware paths.**
- Statically imported, so every visitor downloads them:
  - `softwareKoiPond` (`AsciiKoiPondCanvas.tsx:5-8`);
  - `SoftwareVitrine3D` (`ScrollMonolithSection.tsx:5-7`);
  - the main-thread `FaceParticleEngine` fallback (`FaceParticleStage.tsx:5-9`, including all of its GLSL);
  - software or 2D paths written inline in CloudShader, HeroBgD02 and RidgelineDitherFooter.
- Already lazy: `softwareMineralArena` (`AwardsThrowableMedallions.tsx:646`), the arena main-thread fallback (`:650`), the koi fallback (`AsciiKoiPondCanvas.tsx:267`), the wind fallback (`CustomWindCursor.tsx:371,391`), `softwareFaceWorker` (worker URL, fetched only when constructed), and the whole Awards section (`StudioSections.tsx:10`).
- Viewport class: `CustomWindCursor` (1169 lines) is statically imported (`StudioSite.tsx:5`) but disabled without a fine pointer (`:210-223`), so phones download it for nothing.

**6. Dead weight.**
- Exports used nowhere: `protoProjects` (`studioData.ts:189`), `populateBotanicalDioramas` (`botanicalDioramas.ts:131`), `createSharedResources` (`dioramas/shared.ts:1481`), `MAX_CANVAS_PAINTS_PER_FRAME` (`kozoAndSkySprites.ts:498`), and the `RidgelineDitherFooter.tsx:54-67` re-exports.
- Exported but only used inside their own file: about 40 symbols, including `NOVAPHARM_WAVE_SPAN_VH`.
- Assets:
  - `public/hero/d01`, `d03`, `d05` and `public/fukibokashi` (≈3.3MB): referenced only by `archive/`.
  - `public/hooded.svg`: referenced only by an old plan doc.
  - `public/scenes/face-particles.bin`: v3.
  - `public/scenes/wireframe-*`: v2 (`scenes/ArtScene.tsx:81`).
  - `public/shaders/*`, including `media/`: v1/v2 (`shadertoy/specs.ts`).

**7. Tests and docs that hard-code paths.**
- No test imports a studio file, and none loads v3. The benchmark and scroll specs drive v2.
- `tests/default-layout.spec.ts:7-16` expects Synthwave as the default, but `page.tsx:26` defaults to `"studio"`, so that test is stale.
- Paths to update on any move: the `docs/ARCHITECTURE.md` module map `:74-117` plus about 43 file references; AGENTS.md (5); 14 subfolder references in docs and the plan.

## 4. Designs
**A. Section contract.** The shared code owns scheduling, pausing, tier and budgets. A section supplies only geometry, a renderer, and lazy loaders.
```ts
// core/stage.ts: one source of truth, imported by StudioSite + sections
export const STAGE = { heroLvh:200, monolithLvh:580, monolithFeaturedOverlapLvh:200,
  waveSpanVh:0.96, featuredEnterDivisor:1.12, footerRunwayLvh:85,
  seams:{ heroToWave:"#041315", featuredToGallery:"#F7F4EC", galleryToEditorial:"#FFFFFF", footer:"#f3f8f5" } } as const;

// core/zones.ts: sections publish geometry; occluded layers subscribe by id
export type ZoneId = "hero"|"monolith"|"featured"|"gallery"|"editorial"|"footer"|(string&{});
export interface ZoneGeometry { top:number; height:number; vh:number; coversViewportAtY:number }
export function useZone(id:ZoneId, ref:RefObject<HTMLElement>, coversAt:(g:Omit<ZoneGeometry,"coversViewportAtY">)=>number):void; // ResizeObserver-only

// core/layer.ts
export type Tier = "high"|"low"|"software";
export interface LayerBudget { hz:Record<Tier,number|"vsync">; idleHz?:number; maxDpr:Record<Tier,number> }
export interface FrameCtx { t:number; dt:number; scrollY:number; vw:number; vh:number; dpr:number; tier:Tier }
export interface Renderer { resize(c:FrameCtx):void; draw(c:FrameCtx):boolean /*wants another frame*/; setActive?(a:boolean):void; dispose():void }
export interface LayerSpec {
  id:string; zone:ZoneId;
  visibility?:{ rootMargin?:string };        // IntersectionObserver on the layer element
  occludedBy?:ZoneId[];                      // paused once that zone's coversViewportAtY is passed
  budget:LayerBudget; reducedMotion:"static-frame"|"hide";
  load:{ hardware:()=>Promise<{create(c:HTMLCanvasElement|OffscreenCanvas,ctx:FrameCtx):Renderer}>;
         software?:()=>Promise<{create(c:HTMLCanvasElement,ctx:FrameCtx):Renderer}> };
  worker?:()=>Worker;                        // literal new Worker(new URL(...)) stays in the section file
  preload?:{ urls?:string[]; warmUp?:(r:Renderer)=>Promise<void> };
}
export function useLayer(spec:LayerSpec):RefObject<HTMLCanvasElement>;
```
- **React hooks:** `useZone`, `useLayer`, `useTier`, `useReducedMotion`.
- **Plain modules:** `stage.ts`; `scrollHub.ts` (one passive scroll listener, one RAF loop, `visibilitychange`, cadence gating); `tierStore.ts`; `preload.ts` (registry of `preload` hooks, so a future loading screen can read `{progress, ready}`); `worker/bridge.ts` (WeakMap, transfer, 60ms deferred terminate); `gl/compile.ts`; `math.ts`.
- **Inside workers:** `worker/runtime.ts` (the RAF loop with cadence cap, `setActive`/`dispose` protocol, DPR clamp from the budget). Keep the literal `WorkerGlobalScope` guard in each worker file until a production build proves a shared helper survives Turbopack.

Ported Gallery sky (today spread across `kozoAndSkySprites.ts:922-1000` and `StudioGalleryBackdrop.tsx:249-295`):
```ts
const GALLERY_SKY: LayerSpec = { id:"gallery.sky", zone:"gallery",
  visibility:{ rootMargin:"0px 0px 120px 0px" },
  budget:{ hz:{high:60,low:60,software:15}, maxDpr:{high:1,low:1,software:1} },
  reducedMotion:"static-frame",
  load:{ hardware:()=>import("./sky/skyRenderer") },   // pure resize/draw/dispose, no RAF or IO inside
  preload:{ warmUp:r=>(r as SkyRenderer).bakeSprites() } };
const skyRef = useLayer(GALLERY_SKY);
```
The Monolith would declare `occludedBy:["featured"]`. Featured would publish `coversAt: g => g.top + g.vh/STAGE.featuredEnterDivisor`. That removes `ScrollMonolithSection.tsx:580`.

**B. Folder layout.** From the plan's Section 4:
- **Keep:** the split between `core/` and per-section folders, `archive/` quarantine, keeping pure moves separate from behavior changes.
- **Over-engineered for now:** `ktx2.ts`, `vramLifecycle.ts` and `telemetry.ts` (add them only once measurements justify them). Putting `SmoothScrollDamper` and `CustomWindCursor` in `core/` is also wrong: they are site-wide features, not infrastructure.
- **Missing:**
  - the stage/geometry manifest;
  - the layer contract;
  - the worker bridge and runtime;
  - shared GL and math helpers;
  - moving the kōzo tile out of `featuredH2/` (otherwise "projects/ is swappable" is false);
  - `software/` subfolders so the fallbacks can be lazy-loaded;
  - Experience as its own unit (its background currently lives in `gallery`);
  - fixing archive's dependence on live files;
  - Studio tests.

Target layout:
```
studio/  StudioSite.tsx  stage.ts  studioData.ts
  core/    layer.ts zones.ts scrollHub.ts tier.ts reducedMotion.ts preload.ts math.ts
           gl/compile.ts  worker/{bridge.ts,runtime.ts}  paper/kozoTile.ts
  chrome/  SmoothScrollDamper, StudioEntryCurtain, HeroCopyEmail, wind/{CustomWindCursor,windFluidWorker}
  sections/
    hero/      HeroBgD02, CloudShader, DavidBackdrop, particles/{FaceParticleStage, particleWorker.ts, engine/, software/}
    monolith/  ScrollMonolithSection, wave/, koi/{bridge, worker.ts, shaders/, software/}, terrarium/{worker.ts, scene/, software/}
    projects/  StudioFeaturedH2, sky/
    gallery/   StudioGalleryBackdrop (bands anchored to child refs), works/ (ArchiveM3), experience/ (P3 + its own background band), awards/
    editorial/ ConwestEditorialSection
    footer/    MonumentRidgelineFooter, RidgelineDitherFooter, ridgeline/
  archive/  (own copy of HeroBgProps; or excluded from typecheck)
```
Keep each worker file in the same folder as its bridge, so the `new URL("./x.ts")` literal stays local.

**C. Migration order:**
1. **Safety net.** Add a v3 Playwright smoke test: load `/`, scroll each zone, check for console errors and Worker / WebGL-context counts, with and without `--disable-gpu`. Fix the stale `default-layout.spec`.
2. **Constants only, no moves.** Create `stage.ts` and replace the coupled literals from the table, with the same values.
3. **Pure moves, one section per commit, docs updated in the same commit.**
   - **Risk:** worker URL literals, especially the nested `awardsArenaWorker.ts:1722`, and both URLs in FaceParticleStage. Check them with `npm run build` and a production load, not dev.
   - **Risk:** archive's imports of `studioData` and `heroThemes/types`.
   - **Risk:** relative-import churn. Move leaf folders first and `StudioSite` last.
4. **Pure extractions.** Move the kōzo tile to `core/paper`; deduplicate gl compile, clamp and smoothstep; move GLSL into `shaders/*.glsl.ts`.
5. **First behavior change.** Introduce `scrollHub`, the tier store and `useLayer`; port the Gallery sky; benchmark.
6. **Lazy software split.** Make `softwareKoiPond`, `SoftwareVitrine3D`, `FaceParticleEngine` and the wind cursor on touch devices dynamic imports, one commit each.
7. **Occlusion registry.** Replace `ScrollMonolithSection.tsx:573-580` and the hero thresholds with zone subscriptions.
8. **Split the monoliths, in order:** protocol types, then engine, then worker entry.

## 5. Open questions for the owner
1. Is the continuous Gallery painting across Archive, Experience and Awards a design invariant, or may each section own its own background band? This decides whether scenario (a) can ever be local to Experience.
2. `lvh` (code) or `dvh` (docs): which is intended?
3. Is the software tier's earlier koi pause (`0.45vh`) deliberate?
4. Is Featured's mobile 190lvh minimum, which is below the 200lvh overlap, intended?
5. Should `archive/` stay typechecked inside `app/`, and can its assets (≈3.3MB) and `hooded.svg` be removed from `public/`?
6. Should the preload orchestrator cover only v3, or the v0–v2 views as well?

Scratch script used for the unused-export scan: a scratch script (`unused.js`, not kept). No repo files were changed.