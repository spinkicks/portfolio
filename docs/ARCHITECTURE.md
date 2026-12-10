# Portfolio Architecture Reference

Technical map for `c:\Users\davir\Ultra\Code\portfolio`. For agent rules, shell conventions, and hard invariants, see [`../AGENTS.md`](../AGENTS.md).

## 1. Portfolio Views & Switcher Conventions

`app/page.tsx` manages four full portfolio views inside one client route. `app/layout.tsx` injects an inline `<head>` script setting `history.scrollRestoration = "manual"` and `window.scrollTo(0, 0)` (reinforced on mount in `StudioSite.tsx`) so reloads always start at the Hero particle morph.

| View | Label | Entry Component & Root Class | Loading | Data Source | Top-Right Switchers |
| --- | --- | --- | --- | --- | --- |
| **Studio** (default `/`) | `v3` | `app/components/studio/StudioSite.tsx` (`.theme-studio`) | Eager | `app/components/studio/studioData.ts` | `v2`, `v1`, `v0` (inside sticky Hero; covered by rising wave) |
| **Synthwave** | `v2` | `app/components/MainSite.tsx` (`.theme-wireframe`) | `next/dynamic` (`ssr: false`) | `app/content.ts` | `v3`, `v1`, `v0` (inside auto-hiding `TopNav`) |
| **Terminal** | `v1` | `app/components/terminal/TerminalSite.tsx` (`.theme-terminal`) | `next/dynamic` (`ssr: false`) | `app/content.ts` | `v3`, `v2`, `v0` (pinned to viewport-locked shell) |
| **Original (`1f3c9bc`)** | `v0` | `app/components/v0/V0Site.tsx` (scoped `.v0-root`) | `next/dynamic` (`ssr: false`) | Historic `1f3c9bc` snapshot + `public/v0/*` | `v3`, `v2`, `v1` (pinned top-right glass pills) |

## 2. Vertical Scroll Stack & Color Handoff Seams on `/`

`StudioSite.tsx` mounts two root controllers — `SmoothScrollDamper` (`0.75×` vertical wheel scale, exponential damping `DAMP_RATE = 12`, yields immediately on native scrollbar/keyboard/touch/`scrollTo`) and `CustomWindCursor` (C01 WebGL2 wind fluid + C04 hairline crosshair/brackets on fine pointers) — above six stacked scroll zones:

```text
[z-0]  Hero Wrapper (200dvh, sticky 100dvh, 98dvh sentinel)       #F5F5F2
  ▲    overlapped by -mt-[200dvh]
[z-10] ScrollMonolithSection (580vh, sticky 100dvh)               Novapharm Wave -> #041315 Koi Pond + 3D Terrarium
  ▲    overlapped by -mt-[200dvh] (final 200dvh of Monolith)
[z-20] StudioSections
         ├─ StudioFeaturedH2 (210vh / md:480vh, +15° slant)       #EBF2F7 -> #F3F6F6 (48%) -> #F7F4EC (100dvh)
         └─ StudioGalleryBackdrop (ArchiveM3 -> ExpP3 -> Awards)  #F7F4EC (0px exact seam) -> #FFFFFF (bottom 180px fog)
       ConwestEditorialSection (380vh/460vh + tailHoldVh 85dvh)   #FFFFFF (0px exact seam; portraits pinned through tail)
  ▲    overlapped by marginTop: -185dvh (100 + 85dvh)
[z-30] MonumentRidgelineFooter (185dvh, sticky 100dvh)            0.18 dim veil + 6-vertex mountain wipe -> 50dvh #f3f8f5
```

### Section-by-Section Scroll & Seam Contract

| # | Zone & Component | Geometry & Overlap | Kinematics & Surface Handoff |
| --- | --- | --- | --- |
| 1 | **Hero Stage** (`HeroBgD02AlpineHills`, `DavidBackdrop`, `FaceParticleStage`) | `z-0`, wrapper `h-[200dvh]`, sticky `h-dvh`; `98dvh` `heroSentinelRef` | Locked stationary while Zone 2 sweeps over it. Rear alpine sky + `CloudShader` behind `far-mountains.webp` (`z-0`) → pre-rasterized Cormorant `500` `"DAVID"` (`z-[2]`, `opacity: 0.0001 → 1`) → 90k/52k particle bust (`z-10`) → foreground ridge + valley fog (`z-20`). Ground `#F5F5F2`. |
| 2 | **Wave & Crystal Terrarium** (`ScrollMonolithSection`, `NovapharmWaveOverlay`, `AsciiKoiPondCanvas`) | Outer `z-10 -mt-[200dvh]`; runway `h-[580vh]`, sticky `h-dvh` | `NovapharmWaveOverlay` (`z-30`) sweeps `scrollY: 0 → 0.96 * vh`, updating both the 48-segment CSS `clip-path` on `sheetRef` and WebGL2 meniscus in the same RAF tick. Reveals `#041315` backing → `AsciiKoiPondCanvas` (`z-10`) → 4-face Crystal Terrarium (`z-20`, detent rotation from `runwayTop + 1dvh` to `featuredTop - 0.1dvh`). |
| 3 | **Featured Projects** (`StudioSections` → `StudioFeaturedH2`) | Outer `z-20 -mt-[200dvh]`; `min-h-[210vh]` (`md:min-h-[480vh]`), sticky `h-dvh` | Overlaps final `200dvh` of Monolith so Koi Pond stays pinned while the sheet rotates from `translate3d(15%, 110%, 0) rotate(15deg)` to flat over `enterSpan = vh / 1.12`. Horizontal velocity-skew runway starts at `0.92 * enterSpan` across 4 `featuredWorks`. Ground: `#EBF2F7 → #F3F6F6 (48%) → #F7F4EC (100dvh)` + 256px kōzo tile + B6 sky canvas. |
| 4 | **Linked Natural Gallery** (`StudioGalleryBackdrop` → `StudioArchiveM3`, `StudioExperienceP3`, `AwardsThrowableMedallions`) | Normal flow inside `StudioSections` (`bg-[#F7F4EC]`) | Top `48px` overlay masked `0 → 1` so `y = 0` is exact `#F7F4EC` (zero seam from `StudioFeaturedH2`). Layers 3 vertical-parallax watercolor mountain/pine zones (`24%`, `25–61%`, `60–98%`), CSS drifting fog (`.sgb-paused` offscreen), and sticky upper-38% sky canvas; dissolves across bottom `150–180px` morning fog into pure `#FFFFFF`. Hosts 7-item `StudioArchiveM3` (incl. `Blazing Audio`), 40/60 `StudioExperienceP3` 7-card 3D deck, and open borderless 5-stone `AwardsThrowableMedallions` (`500px` / `md:340px`). |
| 5 | **Editorial Portraits** (`ConwestEditorialSection`) | `pointer-events-auto z-10 bg-white`; `min-h-[calc(380vh+85dvh)]` (`md:460vh+85dvh`), sticky `h-dvh` | Pure `#FFFFFF` seam from Zone 4. Staggered 6-word `"Real Code. Real Craft. Real Impact."` headline + 3 rising film-portrait cards. `tailHoldVh={MONUMENT_FOOTER_RUNWAY_DVH}` (`85dvh`) keeps the 3 settled portraits pinned behind Zone 6. |
| 6 | **Monument Footer** (`MonumentRidgelineFooter` → `RidgelineDitherFooter`) | `z-30`, `marginTop: -185dvh`, `height: 185dvh`, sticky `h-dvh` | Overlaps Conwest's pinned tail across `MONUMENT_FOOTER_RUNWAY_DVH = 85dvh`. Drives a `0 → 0.18` `rgb(14,24,19)` dim veil, 6-vertex `computeMonumentPolygon(m)` clip-path, and `5% → 0%` upward parallax on a bottom-anchored `50dvh` (`min-h-[360px] max-h-[520px]`) full-bleed `#f3f8f5` evergreen dither footer, keeping Conwest's upper portraits framed above it. |

## 3. Multithreaded Worker & GPU Shader Architecture

### OffscreenCanvas Web Workers (+ Companion CPU Synthesis Worker)

All 5 `OffscreenCanvas` workers isolate shader compilation, GPU pre-warming, and per-frame draws from main-thread React/scroll work. Every worker that exports main-thread fallback helpers gates `self.onmessage` with `typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope`.

| Worker & Host | Workload | DPR / Resolution & Cadence | Hard `0%` Pause & Occlusion Contract |
| --- | --- | --- | --- |
| `worker.ts` (`FaceParticleStage.tsx`, `particleEngine.ts`) | WebGL2 Transform Feedback portrait (`90k` desktop / `52k` `<768px`), `"Hi."` morph, curl wake | `dpr <= 1.5`; native VSync RAF (3-tick refresh auto-calibration); GPU pre-warmed with `gl.finish()` | `visibility: hidden` when `heroSentinelRef` (`98dvh`) exits viewport, `document.hidden`, or `prefers-reduced-motion` (single static frame). |
| `monolithWorker.ts` (`ScrollMonolithSection.tsx`, `monolithScene/*`) | Three.js 4-chamber Crystal Terrarium + transferred `ImageBitmap` titles & cumulus clouds | `dpr <= 1.25` (worker clamp `1.5`); native RAF while visible | Deferred until `heroSettled` (or scroll / `3.2s` fallback). Pauses via `inView: false` when `document.hidden`, runway offscreen, `scrollY < runwayTop + 4`, or `scrollY >= featuredTop + vh / 1.12 + 2` (covered by `StudioFeaturedH2`). |
| `windFluidWorker.ts` (`CustomWindCursor.tsx`) | WebGL2 2D Navier-Stokes wind fluid (`SIM_RES=96`, `DYE_RES=512`/`256`, `10` Jacobi pressure iters; `WorkerGlobalScope` guard) | `dpr = 1.0`; `60 Hz` (`13.5ms` min interval); splats coalesced `<= 1/frame` | Deferred until first `pointermove` or `1.5s` idle callback. Hard-sleeps after `1.8s` stillness or `document.hidden`; disabled on touch / reduced motion. |
| `asciiKoiPondWorker.ts` (`AsciiKoiPondCanvas.tsx`) | 2-pass WebGL2 painterly-to-ASCII koi pond (`2×` cell `SCENE_FBO`, ~180 cols + 32-glyph woven atlas; `WorkerGlobalScope` guard) | `dpr <= 1.5`; native RAF while active; staggered 1 texture upload/frame | Deferred until `canInit` (`heroSettled`). Pauses via `setActive(false)` on identical Hero / `StudioFeaturedH2` occlusion and `document.hidden` gates as `monolithWorker`. |
| `awardsArenaWorker.ts` + `awardsMineralWorker.ts` (`AwardsThrowableMedallions.tsx`) | Three.js 3D rigid-body alpine mineral stones (`compileAsync` pre-warm in worker & main-thread fallback) with `awardsMineralWorker.ts` running in parallel to synthesize stone PBR maps (`1024×384`) & rear stone (`512×512`) as transferable `ArrayBuffer`s (both `WorkerGlobalScope`-guarded) | `dpr <= 1.5`; native RAF **only while moving/interacting**; `awardsMineralWorker` terminates on completion | Pre-warms `2400px` ahead of viewport. Self-sleeps on physics settle or `1.5s` pointer idle; hard-pauses via `setVisible(false)` outside `40px` IO margin, `document.hidden`, or reduced motion. |

### Main-Thread GPU Shaders & Animated Atmospheric Canvases

| Component | Renderer | Resolution & Cadence | Hard `0%` Pause & Occlusion Contract |
| --- | --- | --- | --- |
| `HeroBgD02AlpineHills.tsx` | WebGL2 3-octave quintic fBm valley fog (2D fallback) + 4-layer vertical-only parallax | `0.62×` CSS px (`0.5×` 2D); `60 Hz` (`15.5ms`) | Deferred 1 RAF after mount. Pauses when `heroPaused`, `scrollY > 0.40 * vh` (covered by rising wave), `document.hidden`, or reduced motion. Parallax self-sleeps on settle. |
| `CloudShader.tsx` | Hero sky clouds behind `far-mountains.webp` (WebGL1 volumetric billow noise) | `renderScale=0.75`; `60 Hz` (`15.5ms`) | Deferred 1 RAF after mount. Pauses when scrolled past Hero (`scrollY >= 0.95 * vh`), `!active`, IO offscreen, `document.hidden`, or `prefers-reduced-motion`. |
| `NovapharmWaveOverlay.tsx` | WebGL2 single-triangle optical liquid meniscus + TPDF dither | `dpr = 1.0` (`vw × vh`); native RAF **only during sweep** | Deferred `2.6s` + idle (or first `scrollY > 0`). Hidden at `0%` when `scrollY <= 0`, `scrollY >= 0.96 * vh`, or `document.hidden`. |
| `RidgelineDitherFooter.tsx` | WebGL2 8×8 Bayer ordered-dither 6-ridge range (Canvas2D fallback) | `0.5×` CSS grid (`pixel = 2`); native RAF during reveal/pointer/gust, `~30 fps` (`32ms`) idle drift | Externally gated by `MonumentRidgelineFooter` `revealActive` (`false` = `0%` across Zones A–F), plus IO, `document.hidden`, and reduced motion. |
| `StudioFeaturedH2` & `StudioGalleryBackdrop` sky canvases | Pre-baked Canvas2D sprites (*suyari-gasumi* ribbons, swallows, pollen) | `dpr = 1.0`; `60 Hz` (`15.5ms`) | Lazy-baked on approach. Pauses at `0%` when hidden, offscreen, `pIn <= 0.0005` (`H2`), or scrolled past upper `38%` (`Gallery`). |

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
    ├── MainSite.tsx                        # v2 Synthwave view (+ CircularCarousel, TypingTest, hero/*, scenes/*)
    ├── terminal/                           # v1 Terminal view (TerminalSite.tsx, Console.tsx, commands.ts)
    ├── v0/                                 # v0 Historic 1f3c9bc view (V0Site.tsx, V0SynthMoon.tsx, V0TypingTest.tsx)
    └── studio/                             # v3 Studio view (active production tree)
        ├── StudioSite.tsx                  # Root scroll/overlap compositor, HeroCopyEmail & heroSentinel pause gate
        ├── HeroCopyEmail.tsx               # Hero top-left one-click copy-email utility
        ├── StudioSections.tsx              # StudioFeaturedH2 + StudioGalleryBackdrop(ArchiveM3, ExperienceP3, Awards)
        ├── studioData.ts                   # Distilled Studio data (identity, featuredWorks[4], archiveWorks[7], protoExperiences[7], protoAwards[5])
        ├── SmoothScrollDamper.tsx          # Global 0.75x wheel damper (data-no-nested-scroll fast-path + cached bounds)
        ├── CustomWindCursor.tsx            # C01 wind fluid bridge + C04 crosshair/brackets (+ windFluidWorker.ts)
        ├── FaceParticleStage.tsx           # 90k/52k particle bridge (+ worker.ts, particleEngine.ts, introTextTargets.ts)
        ├── DavidBackdrop.tsx               # Pre-rasterized Cormorant "DAVID" backdrop
        ├── CloudShader.tsx                 # Hero sky clouds behind far-mountains.webp (WebGL1, renderScale=0.75, 60Hz)
        ├── heroThemes/                     # Active Hero theme: HeroBgD02AlpineHills.tsx, types.ts
        ├── NovapharmWaveOverlay.tsx        # Synchronized wave clip-path + async-compiled WebGL2 natural meniscus shader
        ├── ScrollMonolithSection.tsx       # 580vh runway hosting AsciiKoiPondCanvas + monolithWorker
        ├── AsciiKoiPondCanvas.tsx          # Koi pond bridge (+ asciiKoiPondWorker.ts)
        ├── monolithWorker.ts               # Three.js terrarium worker
        ├── monolithScene/                  # vitrineChassis.ts, bsaEmblem3D.ts, botanicalDioramas.ts (95-line dispatcher)
        │   └── dioramas/                   # shared.ts, utTower.ts, lighthouse.ts, laurelCrown.ts, eagleScout.ts
        ├── StudioFeaturedH2.tsx            # +15deg dawn-sky sheet & horizontal kinetic velocity-skew runway
        ├── featuredH2/skyAtmosphere.ts     # Shared async toBlob kozo tile + micro-chunked sky sprites
        ├── StudioGalleryBackdrop.tsx       # Orchestrator for continuous #F7F4EC -> #FFFFFF watercolor backdrop
        ├── galleryBackdrop/                # kozoAndSkySprites.ts, watercolorMountains.ts
        ├── StudioArchiveM3.tsx             # 2-col directory + uncropped spring hover preview
        ├── StudioExperienceP3.tsx          # 40/60 index + 3D draggable career dossier deck
        ├── AwardsThrowableMedallions.tsx   # Borderless 5-stone arena (parallel awardsArenaWorker.ts + awardsMineralWorker.ts)
        ├── awards/                         # arenaTypes.ts, mineralPalettes.ts, medallionTextures.ts, cabochonGeometry.ts
        ├── ConwestEditorialSection.tsx     # Sticky 3-portrait editorial runway with tailHoldVh pinning
        ├── MonumentRidgelineFooter.tsx     # -185dvh 6-vertex mountain-wipe wrapper
        ├── RidgelineDitherFooter.tsx       # Minimal links-only evergreen ordered-dither footer (+ pulled public/icons/*.svg)
        ├── ridgeline/ridgelineEngine.ts    # Pure Bayer dither/ridge math & WebGL2 engine
        └── archive/                        # Preserved non-production experiments (excluded from runtime)
            ├── HeroFloatingGlyphs.tsx
            ├── heroThemes/                 # HeroBgD01AsciiClouds, HeroBgD03Risograph, HeroBgD05SumiePeaks, HeroBgN02Ocean
            └── footer/                     # Archived Fukibokashi footer (FukibokashiBackdropCanvas, FukibokashiVectors, SxlvxRevealFooter)
.github/workflows/ci.yml                    # Cached CI gate: typecheck, lint, build
tests/                                      # Playwright specs (content-parity, animation-lag-benchmark, geometry, scroll) & unit tests
tools/                                      # Offline Python asset generators (face-particles.py, depth.py, split-layers.py)
```

## 5. Architecture Decision Records (ADRs)

- **ADR-1 — `OffscreenCanvas` Workers over main-thread WebGL**: Isolates shader compilation, GPU pre-warming (`gl.finish()` / `compileAsync()`), binary decoding, and 60–120Hz draw calls from React hydration, font rasterization, and DOM scroll — keeping the main thread free of frame drops.
- **ADR-2 — `WorkerGlobalScope` runtime guard over `typeof window === "undefined"`**: Next.js 16 Turbopack folds `typeof window` to `"object"` inside `[app-client]` bundles, dead-code-eliminating `self.onmessage` in dual-use worker files. `typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope` survives bundling while keeping main-thread fallback imports side-effect-free.
- **ADR-3 — Cached `maxScroll` & two-level ancestor cache in `SmoothScrollDamper`**: Reading `documentElement.scrollHeight` or `getComputedStyle()` inside a 120Hz wheel/RAF loop forces synchronous layout/RecalcStyle every frame. Caching bounds via `ResizeObserver` + a `500ms` lazy staleness check and caching scrollable-ancestor lookups via a `250ms` last-target fast path + `300ms` `WeakMap` eliminates >95% of layout/style reads during scroll.
- **ADR-4 — `tailHoldVh` (`85dvh`) pinning Conwest behind `MonumentRidgelineFooter`**: Passing `MONUMENT_FOOTER_RUNWAY_DVH` (`85`) into `ConwestEditorialSection` extends its sticky hold by the exact reveal runway while `MonumentRidgelineFooter` overlaps by `-185dvh` (`100 + 85dvh`). Conwest's 3 portraits stay rock-solid with 0px drift behind the rising 6-vertex mountain mask and remain framed above the settled `50dvh` footer.
- **ADR-5 — Dual data modules (`studioData.ts` vs. `content.ts`)**: `v1` and `v2` share `app/content.ts` (full technical copy verified by `tests/content-parity.spec.ts`), whereas `v3` Studio uses distilled editorial copy in `app/components/studio/studioData.ts` sized for 4 featured plates, 7 archive rows, 7 experience dossiers, and 5 recognition stones.
