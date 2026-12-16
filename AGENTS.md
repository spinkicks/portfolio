# Agent Operating Contract — Portfolio

## Stack & Repo Conventions

- **Framework**: Next.js `16.0.7` (App Router + Turbopack), React `19.2`, TypeScript `5` (`strict: true`), Tailwind CSS `v4`, Three.js `0.187`, Framer Motion `12`.
- **Relative imports only**: `tsconfig.json` has **no** `@/*` path alias. Write every import with relative paths (`./`, `../`).
- **Multi-view root (`app/page.tsx`)**: Four views (`PortfolioView`): `studio` (default), `synthwave`, `terminal`, `v0`. Renders `v3` Studio (`app/components/studio/StudioSite.tsx`) by default; lazy-loads `v2` Synthwave (`app/components/MainSite.tsx`), `v1` Terminal (`app/components/terminal/TerminalSite.tsx`) and `v0` Original (`app/components/v0/V0Site.tsx`) via `next/dynamic` (`ssr: false`).
- **Data ownership**:
  - `v3` Studio reads `app/components/studio/studioData.ts`.
  - `v1` Terminal and `v2` Synthwave share `app/content.ts` (verified by `npm run test:parity`).
- **Removed & archived paths**: `/prototypes` has been removed. Preserved non-production experiments live under `app/components/studio/archive/` — keep them excluded from runtime imports.

## Performance Work on Studio `v3`

- **How it runs**: worst lag first, one measured fix at a time (decisions O14 and O21 in [`docs/perf/DECISIONS.md`](docs/perf/DECISIONS.md)). The goals and rules of [`PERFORMANCE_MASTER_PLAN.md`](PERFORMANCE_MASTER_PLAN.md) stand: every display's own refresh rate up to 240 Hz (G1), with full resolution and unweakened renders. Its phase order and tooling tasks are suspended.
- **The record**: each fix has one row in [`docs/perf/RUNLOG.md`](docs/perf/RUNLOG.md) with the cause, the numbers before and after, the checks run and what was left unmeasured. Read a section's rows before changing that section; add a row when you change its cost.
- **Ship check (O21)**, in this order: `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run build`, `npm run perf:budget`, `tests/studio/smoke.spec.ts` on the `studio` and `studio-phone` projects, and a measurement of the thing changed. Run `tests/studio/loader.spec.ts` only when loader **code** (`app/components/studio/loader/` logic, reveal, readiness, or prewarm) changes — and filter with `-g` to the relevant specs rather than running the full suite unless the whole lifecycle changed (for loader image swaps, `node tools/loader-pictures.mjs --check` plus `test:unit` suffices).
- **Code is the truth**: DPR and cadence values in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) describe the code today and are reductions to lift as headroom is proven (decision D6). When a doc and the code differ, correct the doc in the same change.

## Windows PowerShell 5.1 & Build Hygiene

- **Shell syntax**: Chain commands with `;` (never `&&` or `||`), inspect `$LASTEXITCODE`, and use PowerShell cmdlets (`Remove-Item -Recurse -Force`, `Get-ChildItem`).
- **Clear `.next` before restarting dev**: Next.js 16 Turbopack throws HTTP 500s on `next/font/google` when `npm run dev` boots over a production `.next` cache. Always wipe `.next` between `npm run build` and `npm run dev`:
  ```powershell
  npm run build; if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force .next }
  npm run dev
  ```
- **Scripts**: `package.json` is the list. Note that `npm run benchmark:animation-lag` probes the `v2` Synthwave view and is no gate.
- **CI** (`.github/workflows/ci.yml`): parallel `lint` (cached `.eslintcache`), `test:unit` (excluding machine-lock), and `build` (with TypeScript), followed by `perf:budget`; skips docs-only pushes via `paths-ignore`.

## Platform Invariants (Do NOT Break)

1. **Turbopack worker guard**: Always gate worker message registration with a runtime `WorkerGlobalScope` check:
   ```ts
   const isDedicatedWorker =
     typeof self !== "undefined" &&
     typeof WorkerGlobalScope !== "undefined" &&
     self instanceof WorkerGlobalScope;
   ```
   Never guard with `typeof window === "undefined"` — Next.js 16 Turbopack constant-folds `typeof window` to `"object"` inside `[app-client]` chunks and dead-code-eliminates `self.onmessage`.
2. **Next Image quality whitelist**: `next.config.ts` strictly whitelists `images.qualities: [75, 90]` (and caps `deviceSizes` at `2560`). Pass only `quality={75}` or `quality={90}` on `<Image>` (and `q=75` or `q=90` on `/_next/image`); any other quality returns HTTP 400.
3. **StrictMode `OffscreenCanvas` transfer**: `canvas.transferControlToOffscreen()` can run only once per `<canvas>`. Reuse live worker bridges via a module-level `WeakMap<HTMLCanvasElement, Bridge>` and defer `worker.terminate()` behind a `50–60ms` `!canvas.isConnected` timeout.

## Changing a Studio Section

Every rule here was paid for with a measured long frame or a lost frame rate on a 120 Hz display; the matching row in [`docs/perf/RUNLOG.md`](docs/perf/RUNLOG.md) has the evidence. Desktop scrolling is driven from the main thread, so one stalled frame anywhere freezes the scroll.

### Frame loops

- **Cached geometry only**: compute scroll and pointer kinematics from cached metrics, event coordinates and the shared scroll offset (`scrollOffset()` or `scrollOffsetAt(frameTime)` in `app/components/studio/core/scrollOffset.ts`; a `window.scrollY` read after a style write forces a style recalculation). Refresh geometry inside `ResizeObserver`, `resize` or `IntersectionObserver` callbacks. ESLint enforces it (`perf/no-layout-read-in-hot-path`).
- **Pause at 0%**: every worker, WebGL and Canvas2D loop stops when `document.hidden`, outside its `IntersectionObserver` bounds, or covered by a rising section.
  - Hero particles, clouds, fog and parallax pause once the wave clears the Hero: the sentinel observer in `StudioSite.tsx` sets `paused` in the Hero store, and `FaceParticleStage` watches the same sentinel through `visibilityTargetRef`.
  - Koi pond and terrarium pause once `StudioFeaturedH2` covers them: `featuredCoverY` in `ScrollMonolithSection.tsx` (`featuredTop + vh / 1.12`; software tier `featuredTop + vh * 0.45`).
  - `RidgelineDitherFooter` stays paused (`revealActive={false}`) until the footer reveal.
- **Scroll-time flags live outside React state**: a flag that flips while scrolling goes in a per-mount store or a data attribute read by the bindings that need it (`createHeroSignals` in `heroSignals.ts`), so a pause re-renders those bindings and nothing else.
- **Heavy graphics run in workers**: particle simulation, Three.js scenes, the wind fluid, the koi pond and mineral synthesis. On the `software` tier the koi pond, terrarium and Awards arena use their main-thread variants (`softwareKoiPond.ts`, `SoftwareVitrine3D.tsx`, `awards/softwareMineralArena.ts`).

### Compositor (GPU tiers)

- **Fade inside the layer**: draw an edge fade in the canvas or shader itself, or with a still overlay in the background colour. A CSS `mask-image`, or `opacity` below 1 on a box that holds layers, sends that box through an offscreen pass every frame (Gallery 114 to 120 fps once the masks went).
- **Rectangular clips**: `overflow: hidden` on an upright box and `clip-path: inset()` are free. A polygon `clip-path` over layers is a mask as large as the polygon's bounding box, redrawn whole on every change; the pond's wave is the one accepted case. A new curved edge gets a box only as tall as the curve.
- **A clipped box that skews or rotates around a layer of its own** carries `filter: brightness(1)` while it moves (`PLATE_SURFACE_FILTER` in `StudioFeaturedH2.tsx`), so Chrome keeps one buffer for it instead of a new one per frame.
- **Keep layer textures alive**: a covered section's layers stay composited, and a subtree scaled for an animation carries `will-change: transform` for that animation only (`scaleHeroToWindow` in `loader/controller.ts`). Chrome frees dropped or re-rastered textures in one batch five seconds later: one frame of 15 to 92 ms.
- **Cover with an opaque rectangle**: the compositor skips what an opaque upright box hides; a polygon-clipped or translucent cover hides nothing from it (the block behind the pond sheet while the wave rises).
- **Decode ahead**: Chrome drops a decoded image 30 s after its last raster, so an image that returns to view calls `img.decode()` before it shows (Hero plates on the way up).

### First use under the loader

Everything a section needs for its first frame (worker start, shader programs, large canvases, bakes, decoded images) happens before the loader releases, and the section reports it: `reportPipelineWarm(id, result)` in `loader/items.ts` for a GPU pipeline (add the id to `PipelineItemId`), `registerWarmup` in `core/warmup.ts` for main-thread preparation, `trackImageLoad` in `core/pendingImages.ts` for an image fetched ahead. The loader's `prewarm` tour then scrolls the whole page once under the cover so the browser links its own programs. Loader duration is no goal (O15); a first-use stall during a scroll is the failure.

### Tiers and test switches

- `getClientGpuTier()` returns `high`, `low` or `software` (acceleration off). On `software` the CPU redraws every canvas layer each frame, so a canvas painted once is shown as a bitmap in its parent's tiles (`softwareCanvasBitmap.ts`).
- Every layer has an id: `data-perf-layer="<id>"` on its element and `layerEnabled("<id>")` around its loop (`core/testHooks.ts`). `?without=a,b` and `?only=a` switch layers off on any build, production included; `?freeze=<ms>&seed=<n>` makes stills repeatable; `?loader=skip`, `?prewarm=off` and `?tier=<tier>` isolate the rest. Give a new layer an id: switching layers off one at a time is how each cause in the run log was found.

### Guards and measuring

- `npm run lint` holds per-file ceilings for `requestAnimationFrame` calls, scroll listeners and layout reads (`perf/ratchet`). `npm run test:unit` holds per-file counts of `will-change`, masks, `backdrop-filter`, `blur(` and infinite animations. `npm run perf:budget` holds the gzip size of the first download.
- A ceiling rises on purpose only: regenerate the lint and CSS baselines with `node eslint-rules/collect-baseline.mjs`, raise a size budget by the `$rule` in `docs/perf/baseline/budgets.json`, and name the raised entry in the run-log row.
- The guards count patterns; frame rate is measured. After changing a section, scroll it with `tests/perf/scroll/run.mjs` (usage in its header; method in section 9 of `docs/perf/scroll-diagnosis.md`) against the build before, runs interleaved, and compare stills when the change touches what is drawn. A headed run takes over the screen: start one only after the owner has said they are away. A stall of 50 ms or more counts against the site only when `tests/perf/scroll/blank-control.mjs`, run in the same session, shows none: the machine itself produces 150 ms stalls on an empty page at times.

## Design & Copy Taste Contract (Studio `v3`)

Keep every Studio section restrained, tactile, and free of decorative clutter:

- **Upright serifs**: Render display headings upright (`fontStyle: "normal"`) in `--font-harvey` (`DM Serif Display`) or `--font-cormorant` (`Cormorant Garamond`), paired with `--font-geist-sans` body text.
- **Clean editorial chrome**: Present only project titles, one-line summaries, and subtle `↗` links — omit counter badges (`01/04`), `"SCROLL →"` prompts, skill/tech tag soup, and any `"More Works"` heading above `StudioArchiveM3`.
- **Hero (`HeroBgD02AlpineHills`)**: Keep parallax strictly vertical (`Y`-only, `tx = 0px` permanently). Omit cursor spotlight or flashlight effects across the entire site.
- **Uncropped archive previews (`StudioArchiveM3`)**: Render floating hover screenshots at their natural aspect ratio (`max-w-[400px] max-h-[280px]`, routed through `/_next/image?w=828&q=75`).
- **Open mineral Recognition (`AwardsThrowableMedallions`)**: Render the 3D arena borderless directly over the misty alpine backdrop — omit any enclosing frame, interaction hint, or visible bottom legend (keep only the `sr-only` list). Keep **zero gold** on all five mineral stones (alpine basalt, celadon jade, glacier slate, moss agate, river travertine; `app/components/studio/awards/mineralPalettes.ts`, matching the five `protoAwards`).
- **Minimal links-only footer (`MonumentRidgelineFooter` + `RidgelineDitherFooter`)**: Display only `identity.name`, `identity.email`, `identity.links`, and `Back to top ↑` over the `evergreen` (`#f3f8f5`) ordered-dither ridgeline.
- **Consistent view switchers**: Preserve the shared top-right `app/components/VersionSwitcher.tsx` in all four views (`StudioSite.tsx`, `MainSite.tsx`, `TerminalSite.tsx`, `V0Site.tsx`): a single trigger (aria-label "Switch portfolio version" while closed) that expands to `v0` (the trigger itself) plus a `v1` / `v2` / `v3` list, with the current view marked `aria-current`.
- **A fix that visibly changes what is drawn** goes to the owner with stills before it ships.

## Architecture Reference

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) whenever a task touches:

- **View switching & routing**: `v3` / `v2` / `v1` / `v0` mounting, dynamic imports, and data split.
- **Scroll geometry or color seams on `/`**: negative-margin overlap stack (`-mt-[200lvh]`, `-185lvh`), `tailHoldVh`, and exact hex handoffs (`#EBF2F7 → #F7F4EC → #FFFFFF → #f3f8f5`).
- **Workers, GPU shaders or the loader**: the studio worker modules and main-thread shaders with today's DPR and cadence values, the pause and occlusion contracts, and the loading screen's readiness items and reveal.
- **Module inventory or rationale**: active vs. `archive/` studio tree and Architecture Decision Records (ADRs).
