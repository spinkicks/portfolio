# Portfolio Architecture Reference

Performance work follows `PERFORMANCE_MASTER_PLAN.md`; see 'Performance plan precedence' in `AGENTS.md`. P6-04 rewrites this file around the shared runtime.

Technical map for the repository root. For agent rules, shell conventions, and hard invariants, see [`AGENTS.md`](../AGENTS.md). DPR and cadence values in §3 describe the code today; they are not rules (master-plan Rule R8).

## 1. Portfolio Views & Switcher Conventions

`app/page.tsx` manages four full portfolio views inside one client route (`PortfolioView`: `studio`, `synthwave`, `terminal`, `v0`). `app/layout.tsx` injects an inline `<head>` script (lines 119-123) setting `history.scrollRestoration = "manual"` and `window.scrollTo(0, 0)` so reloads always start at the Hero particle morph. Switching views calls `resetWindowScroll()` (`app/page.tsx` lines 17-19). `StudioSite` has no scroll reset of its own.

Every view mounts the shared `app/components/VersionSwitcher.tsx`: a single trigger (aria-label "Switch portfolio version" while closed) that expands to `v0` (the trigger itself) plus a `v1` / `v2` / `v3` list, with the current view marked `aria-current`. Its background is transparent (since commit `1a60846`).

| View | Label | Entry Component & Root Class | Loading | Data Source | Version Switcher |
| --- | --- | --- | --- | --- | --- |
| **Studio** (default `/`) | `v3` | `app/components/studio/StudioSite.tsx` (wrapped in `.theme-studio` by `app/page.tsx`) | Eager | `app/components/studio/studioData.ts` | `VersionSwitcher current="v3"` inside the sticky Hero (`app/components/studio/StudioSite.tsx` line 154; covered by the rising wave) |
| **Synthwave** | `v2` | `app/components/MainSite.tsx` (wrapped in `.theme-wireframe`) | `next/dynamic` (`ssr: false`) | `app/content.ts` | `VersionSwitcher current="v2"` inside the auto-hiding top nav (`app/components/MainSite.tsx` line 154) |
| **Terminal** | `v1` | `app/components/terminal/TerminalSite.tsx` (wrapped in `.theme-terminal`) | `next/dynamic` (`ssr: false`) | `app/content.ts` | `VersionSwitcher current="v1"` pinned top-right of the viewport-locked shell (`app/components/terminal/TerminalSite.tsx` line 132) |
| **Original (`1f3c9bc`)** | `v0` | `app/components/v0/V0Site.tsx` (scoped `.v0-root`) | `next/dynamic` (`ssr: false`) | Historic `1f3c9bc` snapshot + `public/v0/*` | `VersionSwitcher current="v0"` in a `fixed right-4 … z-50` wrapper (`app/components/v0/V0Site.tsx` lines 177-178) |

## 2. Vertical Scroll Stack & Color Handoff Seams on `/`

`StudioSite` mounts `StudioLoader` (`loader/`, replaces the old `StudioEntryCurtain`; see `docs/perf/loader/READINESS.md`) and two root controllers — `SmoothScrollDamper` (`0.75×` vertical wheel scale, exponential damping `DAMP_RATE = 12`, yields immediately on native scrollbar/keyboard/touch/`scrollTo`; fully bypassed on coarse-pointer-only devices and on the `software` tier) and `CustomWindCursor` (C01 WebGL2 wind fluid + C04 hairline crosshair/brackets on fine pointers) — above six stacked scroll zones. The page uses `lvh` units throughout (owner default A5).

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

Root: `StudioSite` wraps everything in `bg-[#F7F4EC]` (line 112).

### Section-by-Section Scroll & Seam Contract

| # | Zone & Component | Geometry & Overlap | Kinematics & Surface Handoff |
| --- | --- | --- | --- |
| 1 | **Hero Stage** (`HeroBgD02AlpineHills`, `DavidBackdrop`, `FaceParticleStage`) | `z-0`, wrapper `h-[200lvh] bg-[#041315]` (`app/components/studio/StudioSite.tsx` line 118), sticky `h-lvh bg-[#C4D4E0]` (line 125); `h-[98lvh]` `heroSentinelRef` (line 123) | Locked stationary while Zone 2 sweeps over it. Rear alpine sky + `CloudShader` behind `far-mountains.webp` (`z-0`) → pre-rasterized Cormorant `500` `"DAVID"` (`z-[2]`, `opacity: 0.0001 → 1`) → particle bust (`z-10`; 90k desktop / 52k `<768px`, 42k `low` tier, 16k `software`-tier engine cap; the `software` tier actually runs `app/components/studio/softwareFaceWorker.ts` with 20k) → foreground ridge + valley fog (`z-20`). |
| 2 | **Wave & Crystal Terrarium** (`ScrollMonolithSection`, `NovapharmWaveOverlay`, `AsciiKoiPondCanvas`) | Outer `z-10 -mt-[200lvh]` (`app/components/studio/StudioSite.tsx` line 175); runway `h-[580lvh]`, sticky `h-lvh` (`app/components/studio/ScrollMonolithSection.tsx` lines 717, 721) | `NovapharmWaveOverlay` (`z-30`) sweeps `scrollY: 0 → 0.96 * vh`, updating both the CSS `clip-path` on `sheetRef` (48 wave segments: 49 wave vertices plus 2 bottom corners, 51 polygon vertices) and the WebGL2 meniscus in the same RAF tick. Reveals `#041315` backing → `AsciiKoiPondCanvas` (`z-10`) → 4-face Crystal Terrarium (`z-20`, detent rotation from `spinStart = runwayTop + lvh` to `featuredTop - lvh * 0.1`, where `lvh` is one viewport in px; `app/components/studio/ScrollMonolithSection.tsx` lines 570-576). |
| 3 | **Featured Projects** (`StudioSections` → `StudioFeaturedH2`) | Outer `z-20 -mt-[200lvh]` (`app/components/studio/StudioSite.tsx` line 177); `min-h-[max(190lvh,calc(92lvh+480px))] md:min-h-[480lvh]`, sticky `h-auto md:h-lvh` (`app/components/studio/StudioFeaturedH2.tsx` lines 1018, 1023) | Overlaps final `200lvh` of Monolith so Koi Pond stays pinned while the sheet rotates from `translate3d(15%, 110lvh, 0) rotate(15deg)` (lines 706, 1030) to flat over `enterSpan = vh / 1.12`. Horizontal velocity-skew runway starts at `0.92 * enterSpan` across 4 `featuredWorks`. Ground: `#EBF2F7 → #F3F6F6 (48%) → #F7F4EC`, ending at `--h2-grad-h` (440px on mobile, `100lvh` from `md`; line 1038) + 256px kōzo tile + B6 sky canvas. |
| 4 | **Linked Natural Gallery** (`StudioGalleryBackdrop` → `StudioArchiveM3`, `StudioExperienceP3`, `AwardsThrowableMedallions`) | Normal flow inside `StudioSections` (`bg-[#F7F4EC]`) | Top seam mask `TOP_SEAM_MASK`: 0 at 0px, 0.55 at 28px, 1 at 64px (`app/components/studio/StudioGalleryBackdrop.tsx` lines 131-132), so `y = 0` is exact `#F7F4EC` (zero seam from `StudioFeaturedH2`). Layers 3 vertical-parallax watercolor mountain/pine zones (`24%`, `25–61%`, `60–98%`), CSS drifting fog (`.sgb-paused` offscreen), and sticky upper-38% sky canvas; dissolves across a bottom `180px` (`sm:210px`) morning-fog band into pure `#FFFFFF`. Hosts 7-item `StudioArchiveM3` (incl. `Blazing Audio`), 40/60 `StudioExperienceP3` 7-card 3D deck, and open borderless 5-stone `AwardsThrowableMedallions` (`500px` / `md:340px`). |
| 5 | **Editorial Portraits** (`ConwestEditorialSection`) | `pointer-events-auto z-10 bg-white`; `min-h-[calc(380lvh+var(--conwest-tail))]` (`md:` 460lvh), tail set as `${tailHoldVh}lvh` = 85lvh, sticky `h-lvh` (`app/components/studio/ConwestEditorialSection.tsx` lines 360, 363, 367) | Pure `#FFFFFF` seam from Zone 4. Staggered 6-word `"Real Code. Real Craft. Real Impact."` headline + 3 rising film-portrait cards. `tailHoldVh={MONUMENT_FOOTER_RUNWAY_DVH}` (85, applied as `lvh`) keeps the 3 settled portraits pinned behind Zone 6. |
| 6 | **Monument Footer** (`MonumentRidgelineFooter` → `RidgelineDitherFooter`) | `z-30`, `marginTop: -185lvh`, `height: 185lvh` (`app/components/studio/MonumentRidgelineFooter.tsx` lines 339-340), sticky `h-lvh` (line 345) | Overlaps Conwest's pinned tail across `MONUMENT_FOOTER_RUNWAY_DVH = 85` (lvh). Drives a `0 → 0.18` `rgb(14,24,19)` dim veil, 6-vertex `computeMonumentPolygon(m)` clip-path, and `5% → 0%` upward parallax on a bottom-anchored `h-[50lvh]` (`min-h-[360px] max-h-[520px]`, line 362) full-bleed `#f3f8f5` evergreen dither footer, keeping Conwest's upper portraits framed above it. `RidgelineDitherFooter`'s own default height is `50svh` (line 292), though its JSDoc (line 121) still says the old `50dvh`. |

## 3. Multithreaded Worker & GPU Shader Architecture

### OffscreenCanvas Web Workers (+ Companion CPU Synthesis Worker)

Seven studio worker modules, created at eight `new Worker(` sites: `app/components/studio/FaceParticleStage.tsx` lines 69 (`app/components/studio/softwareFaceWorker.ts`, software tier) and 72 (`app/components/studio/worker.ts`), `app/components/studio/ScrollMonolithSection.tsx` line 95 (`app/components/studio/monolithWorker.ts`), `app/components/studio/AsciiKoiPondCanvas.tsx` line 65, `app/components/studio/CustomWindCursor.tsx` line 88, `app/components/studio/AwardsThrowableMedallions.tsx` lines 145 (arena) and 154 (mineral), and `app/components/studio/awardsArenaWorker.ts` line 1721 (mineral, spawned only by the arena's main-thread fallback). Six of them drive an `OffscreenCanvas` (`app/components/studio/softwareFaceWorker.ts` with Canvas2D, the rest with WebGL2 / Three.js); `app/components/studio/awardsMineralWorker.ts` is CPU-only. They isolate shader compilation, GPU pre-warming, and per-frame draws from main-thread React/scroll work. Every worker that exports main-thread fallback helpers gates `self.onmessage` with `typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope`.

Tier (`app/components/studio/gpuTier.ts`): `high`, `low` or `software` (software WebGL rasterizers such as SwiftShader or WARP). On the `software` tier the koi pond, terrarium and Awards arena run on the main thread (`app/components/studio/softwareKoiPond.ts`, `app/components/studio/SoftwareVitrine3D.tsx`, `app/components/studio/awards/softwareMineralArena.ts`).

| Worker & Host | Workload | DPR / Resolution & Cadence (today) | Hard `0%` Pause & Occlusion Contract |
| --- | --- | --- | --- |
| `app/components/studio/worker.ts` (`FaceParticleStage`, `app/components/studio/particleEngine.ts`); software tier: `app/components/studio/softwareFaceWorker.ts` | WebGL2 Transform Feedback portrait (`90k` desktop / `52k` `<768px`; `low` tier capped at `42k`), `"Hi."` morph, curl wake. Software tier: Canvas2D worker, 20k particles | DPR cap 1.5 high / 1.0 low / 0.65 software (`app/components/studio/particleEngine.ts` line 944). Cadence: uncapped while active on high, 32 ms idle; low 16 ms active / 40 ms idle; software 40 ms (`app/components/studio/worker.ts` lines 101-115). `app/components/studio/softwareFaceWorker.ts`: 32 ms. 3-tick VSync refresh calibration; GPU pre-warmed with `gl.finish()` | `visibility: hidden` when `heroSentinelRef` (`h-[98lvh]`) exits viewport, `document.hidden`, or `prefers-reduced-motion` (single static frame). |
| `app/components/studio/monolithWorker.ts` (`ScrollMonolithSection`, `monolithScene/*`) | Three.js 4-chamber Crystal Terrarium + transferred `ImageBitmap` titles & cumulus clouds | Worker `getMonolithDprCap()` 1.25 high / 1.0 low / 0.55 software (`app/components/studio/monolithWorker.ts` lines 190-191); canvas clamp 1.25 (`app/components/studio/ScrollMonolithSection.tsx` lines 103, 558). Cadence 15.5 ms high, 32 ms low, 62 ms software (`app/components/studio/monolithWorker.ts` lines 220-225) | Deferred until `canInit`: `heroSettled`, first scroll, or a 2600 ms `setTimeout` (`app/components/studio/ScrollMonolithSection.tsx` lines 329, 352-355). The software tier has no timer and renders `SoftwareVitrine3D` instead (lines 752-753). Pauses via `inView: false` when `document.hidden`, runway offscreen, `scrollY < runwayTop + 4`, or `scrollY >= featuredTop + vh / 1.12 + 2` (covered by `StudioFeaturedH2`; software tier `featuredTop + vh * 0.45`). |
| `app/components/studio/windFluidWorker.ts` (`CustomWindCursor`) | WebGL2 2D Navier-Stokes wind fluid (`SIM_RES=96`, `DYE_RES=512`/`256`, `10` Jacobi pressure iters; low tier SIM 64, 6 iterations, dye 256; `WorkerGlobalScope` guard) | Display scale 0.75× CSS px (0.6× low) (`app/components/studio/windFluidWorker.ts` lines 736, 966-967). Minimum step 13.5 ms (about 74 Hz), 32 ms low (lines 23, 1402); splats coalesced `<= 1/frame` | Deferred until first `pointermove`/`pointerdown` or `DEFERRED_INIT_IDLE_TIMEOUT_MS = 5500`, a plain `setTimeout` (`app/components/studio/CustomWindCursor.tsx` lines 31, 480-483). Hard-sleeps after `1.8s` stillness or `document.hidden`; disabled on touch / reduced motion. |
| `app/components/studio/asciiKoiPondWorker.ts` (`AsciiKoiPondCanvas`) | 2-pass WebGL2 painterly-to-ASCII koi pond (`2×` cell `SCENE_FBO`, ~180 cols + 32-glyph woven atlas; `WorkerGlobalScope` guard) | Worker clamp 1.25 high / 1.0 low / 0.5 software (`app/components/studio/asciiKoiPondWorker.ts` lines 54-57, 1461; the `MAX_DPR = 1.5` at `app/components/studio/AsciiKoiPondCanvas.tsx` line 14 is overridden). Cadence 15.5 / 32 / 66 ms (lines 1432-1433); staggered 1 texture upload/frame | Init on `canInit` (`heroSettled`, early scroll, or 2600 ms; `app/components/studio/ScrollMonolithSection.tsx` lines 329, 746). Pauses via `setActive(false)` on identical Hero / `StudioFeaturedH2` occlusion and `document.hidden` gates as `monolithWorker`. Software tier: main-thread `app/components/studio/softwareKoiPond.ts` at 40 ms (line 30). |
| `app/components/studio/awardsArenaWorker.ts` + `app/components/studio/awardsMineralWorker.ts` (`AwardsThrowableMedallions`) | Three.js 3D rigid-body alpine mineral stones (`compileAsync` pre-warm in worker & main-thread fallback) with `app/components/studio/awardsMineralWorker.ts` running in parallel to synthesize stone PBR maps (`1024×384`) & rear stone (`512×512`) as transferable `ArrayBuffer`s (both `WorkerGlobalScope`-guarded) | DPR cap 1.5 high / 1.0 low / 0.65 software (`app/components/studio/awardsArenaWorker.ts` lines 341-346); native RAF **only while moving/interacting**; `awardsMineralWorker` terminates on completion. Software tier: main-thread `app/components/studio/awards/softwareMineralArena.ts` at dpr 1 (`app/components/studio/AwardsThrowableMedallions.tsx` lines 634, 646) | Pre-warms `PREWARM_MARGIN_PX = 700` ahead of the viewport (`app/components/studio/AwardsThrowableMedallions.tsx` line 31). Self-sleeps on physics settle or `1.5s` pointer idle; hard-pauses via `setVisible(false)` outside `40px` IO margin, `document.hidden`, or reduced motion. |

### Main-Thread GPU Shaders & Animated Atmospheric Canvases

| Component | Renderer | Resolution & Cadence (today) | Hard `0%` Pause & Occlusion Contract |
| --- | --- | --- | --- |
| `app/components/studio/heroThemes/HeroBgD02AlpineHills.tsx` | WebGL2 3-octave quintic fBm valley fog (2D fallback) + 4-layer vertical-only parallax | 0.32× CSS px capped 480×160 high, 0.25× capped 360×120 low, 0.2× capped 320×100 for 2D (lines 501-512); 32 / 42 / 66 ms high / low / software (lines 28-30). Software fog draws one static 2D frame (line 735) | Deferred 1 RAF after mount. Pauses when `heroPaused`, `scrollY > 0.40 * vh` (covered by rising wave), `document.hidden`, or reduced motion. Parallax self-sleeps on settle. |
| `app/components/studio/CloudShader.tsx` | Hero sky clouds behind `far-mountains.webp` (WebGL1 volumetric billow noise) | Requested `renderScale` 0.75; effective scale min(requested, 0.48) high, 0.36 low, 0.28 software, max width 960 / 640 / 480 (lines 810-818); `CLOUD_MIN_INTERVAL_MS = 32`, low 48 (lines 43-44) | Deferred 1 RAF after mount. Pauses when scrolled past Hero (`scrollY >= 0.95 * vh`), `!active`, IO offscreen, `document.hidden`, or `prefers-reduced-motion`. |
| `app/components/studio/NovapharmWaveOverlay.tsx` | WebGL2 single-triangle optical liquid meniscus + TPDF dither | 0.75× CSS px high, 0.6× low; software 0.5× width with a 90 px Canvas2D strip (lines 484-493). The loop runs every vsync while `0 < scrollY < 0.96 * vh`, including when scrolling stops mid-sweep (software tier is scroll-driven) | WebGL2 pre-warm on a 2200 ms `setTimeout` on hardware tiers only, no idle callback (lines 848-861), or first `scrollY > 0`. Hidden at `0%` when `scrollY <= 0`, `scrollY >= 0.96 * vh`, or `document.hidden`. |
| `app/components/studio/RidgelineDitherFooter.tsx` | WebGL2 8×8 Bayer ordered-dither 6-ridge range (Canvas2D fallback; Canvas2D always on the software tier) | `0.5×` CSS grid (`pixel = 2`); native RAF during reveal/pointer/gust, 32 ms idle drift (55 ms software). The WebGL2 context and shader compile happen synchronously at mount (lines 406-407) | Externally gated by `MonumentRidgelineFooter` `revealActive` (`false` = `0%` across Zones A–F), plus IO, `document.hidden`, and reduced motion. |
| `StudioFeaturedH2` & `StudioGalleryBackdrop` sky canvases | Pre-baked Canvas2D sprites (*suyari-gasumi* ribbons, swallows, pollen) | H2 sky: `ATMOS_RENDER_SCALE = 0.75` (0.5 software), `ATMOS_MIN_INTERVAL_MS = 32` (`app/components/studio/featuredH2/skyAtmosphere.ts` lines 15-16; `app/components/studio/StudioFeaturedH2.tsx` lines 90, 407). Gallery sky: DPR 1 (0.5 software), `SKY_MIN_INTERVAL_MS = 15.5`, software 66 ms (`app/components/studio/galleryBackdrop/kozoAndSkySprites.ts` lines 498, 936, 970) | Gallery canvases bake once the approach observer fires (`rootMargin: "420px 0px"`, `app/components/studio/StudioGalleryBackdrop.tsx` line 213). Pauses at `0%` when hidden, offscreen, `pIn <= 0.0005` (`H2`), or scrolled past upper `38%` (`Gallery`). |

*(Alternate views `v1` and `v2` use a separate ShaderToy worker at `app/components/scenes/shadertoy/worker.ts`, loaded only when those views mount.)*

## 4. Module Directory Map & Archived Components

`/prototypes` (`app/prototypes/` and `app/components/prototypes/`) has been removed. Non-production Studio experiments remain quarantined in `app/components/studio/archive/` outside the runtime graph.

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
        ├── StudioSite.tsx                  # Root scroll/overlap compositor, HeroCopyEmail & heroSentinel pause gate
        ├── loader/                         # Loading screen: readiness items, counter, pictures, reveal into the Hero
        ├── gpuTier.ts                      # high / low / software tier detection
        ├── HeroCopyEmail.tsx               # Hero top-left one-click copy-email utility
        ├── StudioSections.tsx              # StudioFeaturedH2 + StudioGalleryBackdrop(ArchiveM3, ExperienceP3, Awards)
        ├── studioData.ts                   # Distilled Studio data (identity, featuredWorks[4], archiveWorks[7], protoExperiences[7], protoAwards[5])
        ├── SmoothScrollDamper.tsx          # Global 0.75x wheel damper (data-no-nested-scroll fast-path + cached bounds)
        ├── scrollDamperCore.ts             # Damper maths (real-dt exponential step, device-pixel settle, ?scroll switch, wheel/touchpad classifier); unit-tested
        ├── CustomWindCursor.tsx            # C01 wind fluid bridge + C04 crosshair/brackets (+ windFluidWorker.ts)
        ├── FaceParticleStage.tsx           # Particle bridge (+ worker.ts, softwareFaceWorker.ts, particleEngine.ts, introTextTargets.ts)
        ├── DavidBackdrop.tsx               # Pre-rasterized Cormorant "DAVID" backdrop
        ├── CloudShader.tsx                 # Hero sky clouds behind far-mountains.webp (WebGL1)
        ├── heroThemes/                     # Active Hero theme: HeroBgD02AlpineHills.tsx, types.ts
        ├── NovapharmWaveOverlay.tsx        # Synchronized wave clip-path + async-compiled WebGL2 natural meniscus shader
        ├── ScrollMonolithSection.tsx       # 580lvh runway hosting AsciiKoiPondCanvas + monolithWorker
        ├── AsciiKoiPondCanvas.tsx          # Koi pond bridge (+ asciiKoiPondWorker.ts; software tier: softwareKoiPond.ts)
        ├── monolithWorker.ts               # Three.js terrarium worker
        ├── SoftwareVitrine3D.tsx           # Software-tier CSS 3D terrarium stand-in
        ├── monolithScene/                  # vitrineChassis.ts, bsaEmblem3D.ts, botanicalDioramas.ts (137-line dispatcher)
        │   └── dioramas/                   # shared.ts, utTower.ts, lighthouse.ts, laurelCrown.ts, eagleScout.ts
        ├── StudioFeaturedH2.tsx            # +15deg dawn-sky sheet & horizontal kinetic velocity-skew runway
        ├── featuredH2/skyAtmosphere.ts     # Shared async toBlob kozo tile + micro-chunked sky sprites
        ├── StudioGalleryBackdrop.tsx       # Orchestrator for continuous #F7F4EC -> #FFFFFF watercolor backdrop
        ├── galleryBackdrop/                # kozoAndSkySprites.ts, watercolorMountains.ts
        ├── StudioArchiveM3.tsx             # 2-col directory + uncropped spring hover preview
        ├── StudioExperienceP3.tsx          # 40/60 index + 3D draggable career dossier deck
        ├── AwardsThrowableMedallions.tsx   # Borderless 5-stone arena (parallel awardsArenaWorker.ts + awardsMineralWorker.ts)
        ├── awards/                         # arenaTypes.ts, mineralPalettes.ts, medallionTextures.ts, cabochonGeometry.ts, softwareMineralArena.ts
        ├── ConwestEditorialSection.tsx     # Sticky 3-portrait editorial runway with tailHoldVh pinning
        ├── MonumentRidgelineFooter.tsx     # -185lvh 6-vertex mountain-wipe wrapper
        ├── RidgelineDitherFooter.tsx       # Minimal links-only evergreen ordered-dither footer (+ pulled public/icons/*.svg)
        ├── ridgeline/ridgelineEngine.ts    # Pure Bayer dither/ridge math & WebGL2 engine
        └── archive/                        # Preserved non-production experiments (excluded from runtime)
            ├── HeroFloatingGlyphs.tsx
            ├── heroThemes/                 # HeroBgD01AsciiClouds, HeroBgD03Risograph, HeroBgD05SumiePeaks, HeroBgN02Ocean
            └── footer/                     # Archived Fukibokashi footer (FukibokashiBackdropCanvas, FukibokashiVectors, SxlvxRevealFooter)
.github/workflows/ci.yml                    # Cached CI gate: typecheck, lint, build
tests/                                      # 7 Playwright specs (animation-lag-benchmark, content-parity, crt-material, default-layout,
                                            #   desktop-hero-geometry, mobile-hero-geometry, scroll-behavior) + 3 unit files
                                            #   (scroll-clock, shadertoy-runtime, terminal-commands) run by the Playwright runner.
                                            #   Studio v3 has no tests until Phase 0.
tools/                                      # Offline Python asset generators (face-particles.py, depth.py, split-layers.py)
```

## 5. Architecture Decision Records (ADRs)

- **ADR-1 — `OffscreenCanvas` Workers over main-thread WebGL**: Isolates shader compilation, GPU pre-warming (`gl.finish()` / `compileAsync()`), binary decoding, and per-frame draw calls from React hydration, font rasterization, and DOM scroll — keeping the main thread free of frame drops.
- **ADR-2 — `WorkerGlobalScope` runtime guard over `typeof window === "undefined"`**: Next.js 16 Turbopack folds `typeof window` to `"object"` inside `[app-client]` bundles, dead-code-eliminating `self.onmessage` in dual-use worker files. `typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope` survives bundling while keeping main-thread fallback imports side-effect-free.
- **ADR-3 — Cached `maxScroll` & two-level ancestor cache in `SmoothScrollDamper`**: Reading `documentElement.scrollHeight` or `getComputedStyle()` inside a wheel/RAF loop forces synchronous layout/RecalcStyle every frame. Caching bounds via `ResizeObserver` + a lazy staleness check (`MAX_SCROLL_STALE_MS = 5000`) and caching scrollable-ancestor lookups via a last-target fast path (`LAST_TARGET_CACHE_TTL_MS = 15000`) + a per-Element `WeakMap` (`NODE_SCROLLABLE_CACHE_TTL_MS = 15000`) (`app/components/studio/SmoothScrollDamper.tsx` lines 27-29) eliminates >95% of layout/style reads during scroll.
- **ADR-4 — `tailHoldVh` (85lvh) pinning Conwest behind `MonumentRidgelineFooter`**: Passing `MONUMENT_FOOTER_RUNWAY_DVH` (`85`) into `ConwestEditorialSection` extends its sticky hold by the exact reveal runway while `MonumentRidgelineFooter` overlaps by `-185lvh` (`100 + 85`). Conwest's 3 portraits stay rock-solid with 0px drift behind the rising 6-vertex mountain mask and remain framed above the settled `h-[50lvh]` footer.
- **ADR-5 — Dual data modules (`app/components/studio/studioData.ts` vs. `app/content.ts`)**: `v1` and `v2` share `app/content.ts` (full technical copy verified by `tests/content-parity.spec.ts`), whereas `v3` Studio uses distilled editorial copy in `app/components/studio/studioData.ts` sized for 4 featured plates, 7 archive rows, 7 experience dossiers, and 5 recognition stones.
