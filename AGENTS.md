# Agent Operating Contract — Portfolio

## Stack & Repo Conventions

- **Framework**: Next.js `16.0.7` (App Router + Turbopack), React `19.2`, TypeScript `5` (`strict: true`), Tailwind CSS `v4`, Three.js `0.187`, Framer Motion `12`.
- **Relative imports only**: `tsconfig.json` has **no** `@/*` path alias. Write every import with relative paths (`./`, `../`).
- **Multi-view root (`app/page.tsx`)**: Four views (`PortfolioView`): `studio` (default), `synthwave`, `terminal`, `v0`. Renders `v3` Studio (`app/components/studio/StudioSite.tsx`) by default; lazy-loads `v2` Synthwave (`app/components/MainSite.tsx`), `v1` Terminal (`app/components/terminal/TerminalSite.tsx`) and `v0` Original (`app/components/v0/V0Site.tsx`) via `next/dynamic` (`ssr: false`).
- **Data ownership**:
  - `v3` Studio reads `app/components/studio/studioData.ts`.
  - `v1` Terminal and `v2` Synthwave share `app/content.ts` (verified by `npm run test:parity`).
- **Removed & archived paths**: `/prototypes` has been removed. Preserved non-production experiments live under `app/components/studio/archive/` — keep them excluded from runtime imports.

## Performance plan precedence

- [`PERFORMANCE_MASTER_PLAN.md`](PERFORMANCE_MASTER_PLAN.md) governs all performance work on Studio `v3` until its task P6-04 rewrites this file. Where this file or [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) disagrees with the plan, the plan wins (Rule R8).
- **Superseded today**: fixed 60 Hz / 30 fps cadence caps; DPR caps as a permanent rule (they are existing reductions, to be lifted as headroom is proven, decision D6); "defer Three.js past the Hero intro" (replaced by the loader, P3-01..P3-06); and any number in `docs/ARCHITECTURE.md` that conflicts with the code.
- **Still binding**: the platform invariants below (worker guard, image qualities, `OffscreenCanvas` transfer), relative imports, the PowerShell rules, and the design and copy contract. These are master-plan Rule R4.
- **Links**: [master plan](PERFORMANCE_MASTER_PLAN.md), [`docs/perf/DECISIONS.md`](docs/perf/DECISIONS.md), [`docs/perf/MEASUREMENT.md`](docs/perf/MEASUREMENT.md), [`docs/perf/tasks/INDEX.md`](docs/perf/tasks/INDEX.md).

## Windows PowerShell 5.1 & Build Hygiene

- **Shell syntax**: Chain commands with `;` (never `&&` or `||`), inspect `$LASTEXITCODE`, and use PowerShell cmdlets (`Remove-Item -Recurse -Force`, `Get-ChildItem`).
- **Clear `.next` before restarting dev**: Next.js 16 Turbopack throws HTTP 500s on `next/font/google` when `npm run dev` boots over a production `.next` cache. Always wipe `.next` between `npm run build` and `npm run dev`:
  ```powershell
  npm run build; if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force .next }
  npm run dev
  ```
- **Verification scripts** (`package.json`):
  - `npm run typecheck` — `tsc --noEmit -p` with `tsconfig.typecheck.json`, which excludes `tests/`; CI runs it (`.github/workflows/ci.yml`, "Typecheck" step) before lint and build
  - `npm run lint` — ESLint
  - `npm run build` — production typecheck + Turbopack bundle
  - `npm run test:parity` — Playwright content parity (`tests/content-parity.spec.ts`)
  - `npm run benchmark:animation-lag` — manual probe of the `v2` Synthwave view at 1440×900 (`tests/animation-lag-benchmark.spec.ts`); not a gate, not a 120 Hz measurement, and its selectors are stale until P0-02. Studio `v3` is measured by the Phase 0 harness (`perf:bench`, P0-06)
  - The three unit files `tests/*.test.ts` run under the Playwright runner; no script runs them yet (P0-09 adds `test:unit`).
  - Phase 0 adds `perf:serve`, `test:studio`, `test:unit`, `test:visual`, `gates` and the `perf:*` scripts (names in [`docs/perf/tasks/CONVENTIONS.md`](docs/perf/tasks/CONVENTIONS.md)); use them once they exist in `package.json`.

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

## Performance Invariants

The frame budget is goal G1 in [`PERFORMANCE_MASTER_PLAN.md`](PERFORMANCE_MASTER_PLAN.md) (each display's own refresh rate, up to 240 Hz).

- **Zero layout reads in hot loops**: Compute scroll and pointer kinematics strictly from cached metrics + `window.scrollY` / event coordinates. Keep `getBoundingClientRect()`, `scrollHeight`, `offsetHeight`, `getComputedStyle()`, and `elementFromPoint()` out of `scroll`, `pointermove`, and `requestAnimationFrame` loops; refresh cached geometry only inside `ResizeObserver`, `resize`, or `IntersectionObserver`.
- **Hard `0%` offscreen & occluded pause**: Cancel every worker, WebGL shader, and Canvas2D RAF loop when `document.hidden`, outside its `IntersectionObserver` bounds, or occluded by a rising layer:
  - Hero particles, sky clouds, and valley fog pause once the Novapharm wave clears the Hero. Implemented by the `heroSentinelRef` `IntersectionObserver` on the `h-[98lvh]` sentinel (`app/components/studio/StudioSite.tsx`, effect at lines 81-107, sentinel at line 123), which drives `heroPaused` for the fog, parallax and clouds; `FaceParticleStage` observes the same sentinel through `visibilityTargetRef`.
  - Koi Pond and 3D Terrarium pause once `StudioFeaturedH2` settles flat (`pIn >= 1.0`). The cover point is computed in `app/components/studio/ScrollMonolithSection.tsx` (lines 570-580), not in `StudioFeaturedH2`: `featuredCoverY = featuredTop + vh / 1.12` with the loops active while `scrollY < featuredCoverY + 2` (software tier: `featuredTop + vh * 0.45`).
  - `RidgelineDitherFooter` stays paused (`revealActive={false}`) across Zones A–F.
- **Off-thread heavy graphics**: Keep particle simulation, 3D Three.js scenes, Navier-Stokes wind fluid, ASCII koi pond, and procedural mineral synthesis inside dedicated Web Workers. Per-layer DPR and cadence values are listed in `docs/ARCHITECTURE.md` §3; they describe the code today and are not rules (see "Performance plan precedence"). On the `software` tier the koi pond, terrarium and Awards arena run on the main thread instead (`app/components/studio/softwareKoiPond.ts`, `app/components/studio/SoftwareVitrine3D.tsx`, `app/components/studio/awards/softwareMineralArena.ts`).
- **Zero boot contention** *(superseded by the plan: the loader, P3-01..P3-06, replaces this rule)*: until the loader lands, the code defers Three.js and the koi pond until `heroSettled`, the first scroll, or a 2600 ms timer (`app/components/studio/ScrollMonolithSection.tsx` lines 329, 352-355; the software tier waits for real scroll and has no timer).

## Design & Copy Taste Contract (Studio `v3`)

Keep every Studio section restrained, tactile, and free of decorative clutter:

- **Upright serifs**: Render display headings upright (`fontStyle: "normal"`) in `--font-harvey` (`DM Serif Display`) or `--font-cormorant` (`Cormorant Garamond`), paired with `--font-geist-sans` body text.
- **Clean editorial chrome**: Present only project titles, one-line summaries, and subtle `↗` links — omit counter badges (`01/04`), `"SCROLL →"` prompts, skill/tech tag soup, and any `"More Works"` heading above `StudioArchiveM3`.
- **Hero (`HeroBgD02AlpineHills`)**: Keep parallax strictly vertical (`Y`-only, `tx = 0px` permanently). Omit cursor spotlight or flashlight effects across the entire site.
- **Uncropped archive previews (`StudioArchiveM3`)**: Render floating hover screenshots at their natural aspect ratio (`max-w-[400px] max-h-[280px]`, routed through `/_next/image?w=828&q=75`).
- **Open mineral Recognition (`AwardsThrowableMedallions`)**: Render the 3D arena borderless directly over the misty alpine backdrop — omit any enclosing frame, interaction hint, or visible bottom legend (keep only the `sr-only` list). Keep **zero gold** on all five mineral stones (alpine basalt, celadon jade, glacier slate, moss agate, river travertine; `app/components/studio/awards/mineralPalettes.ts`, matching the five `protoAwards`).
- **Minimal links-only footer (`MonumentRidgelineFooter` + `RidgelineDitherFooter`)**: Display only `identity.name`, `identity.email`, `identity.links`, and `Back to top ↑` over the `evergreen` (`#f3f8f5`) ordered-dither ridgeline.
- **Consistent view switchers**: Preserve the shared top-right `app/components/VersionSwitcher.tsx` in all four views: a single trigger (aria-label "Switch portfolio version" while closed) that expands to `v0` (the trigger itself) plus a `v1` / `v2` / `v3` list, with the current view marked `aria-current`. Mounted in `app/components/studio/StudioSite.tsx` (line 154), `app/components/MainSite.tsx` (line 154), `app/components/terminal/TerminalSite.tsx` (line 132) and `app/components/v0/V0Site.tsx` (line 178).

## Architecture Reference

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) whenever a task touches:

- **View switching & routing**: `v3` / `v2` / `v1` / `v0` mounting, dynamic imports, and data split.
- **Scroll geometry or color seams on `/`**: negative-margin overlap stack (`-mt-[200lvh]`, `-185lvh`), `tailHoldVh`, and exact hex handoffs (`#EBF2F7 → #F7F4EC → #FFFFFF → #f3f8f5`).
- **Workers or GPU shaders**: the seven studio worker modules (eight `new Worker(` sites) and the main-thread shaders, with today's DPR and cadence values and pause/occlusion contracts.
- **Module inventory or rationale**: active vs. `archive/` studio tree and Architecture Decision Records (ADRs).
