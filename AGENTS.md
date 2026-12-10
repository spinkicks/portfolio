# Agent Operating Contract — Portfolio

## Stack & Repo Conventions

- **Framework**: Next.js `16.0.7` (App Router + Turbopack), React `19.2`, TypeScript `5` (`strict: true`), Tailwind CSS `v4`, Three.js `0.187`, Framer Motion `12`.
- **Relative imports only**: `tsconfig.json` has **no** `@/*` path alias. Write every import with relative paths (`./`, `../`).
- **Multi-view root (`app/page.tsx`)**: Renders `v3` Studio (`app/components/studio/StudioSite.tsx`) by default; lazy-loads `v2` Synthwave (`app/components/MainSite.tsx`) and `v1` Terminal (`app/components/terminal/TerminalSite.tsx`) via `next/dynamic` (`ssr: false`).
- **Data ownership**:
  - `v3` Studio reads `app/components/studio/studioData.ts`.
  - `v1` Terminal and `v2` Synthwave share `app/content.ts` (verified by `npm run test:parity`).
- **Removed & archived paths**: `/prototypes` has been removed. Preserved non-production experiments live under `app/components/studio/archive/` — keep them excluded from runtime imports.

## Windows PowerShell 5.1 & Build Hygiene

- **Shell syntax**: Chain commands with `;` (never `&&` or `||`), inspect `$LASTEXITCODE`, and use PowerShell cmdlets (`Remove-Item -Recurse -Force`, `Get-ChildItem`).
- **Clear `.next` before restarting dev**: Next.js 16 Turbopack throws HTTP 500s on `next/font/google` when `npm run dev` boots over a production `.next` cache. Always wipe `.next` between `npm run build` and `npm run dev`:
  ```powershell
  npm run build; if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force .next }
  npm run dev
  ```
- **Verification scripts** (`package.json`):
  - `npm run lint` — ESLint
  - `npm run build` — production typecheck + Turbopack bundle
  - `npm run test:parity` — Playwright content parity (`tests/content-parity.spec.ts`)
  - `npm run benchmark:animation-lag` — Playwright 120Hz animation benchmark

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

## Performance Invariants (120Hz Budget)

- **Zero layout reads in hot loops**: Compute scroll and pointer kinematics strictly from cached metrics + `window.scrollY` / event coordinates. Keep `getBoundingClientRect()`, `scrollHeight`, `offsetHeight`, `getComputedStyle()`, and `elementFromPoint()` out of 120Hz `scroll`, `pointermove`, and `requestAnimationFrame` loops; refresh cached geometry only inside `ResizeObserver`, `resize`, or `IntersectionObserver`.
- **Hard `0%` offscreen & occluded pause**: Cancel every worker, WebGL shader, and Canvas2D RAF loop when `document.hidden`, outside its `IntersectionObserver` bounds, or occluded by a rising layer:
  - Hero particles, sky clouds, and valley fog pause once the Novapharm wave clears the Hero.
  - Koi Pond and 3D Terrarium pause once `StudioFeaturedH2` settles flat (`pIn >= 1.0`).
  - `RidgelineDitherFooter` stays paused (`revealActive={false}`) across Zones A–F.
- **Off-thread heavy graphics**: Keep particle simulation, 3D Three.js scenes, Navier-Stokes wind fluid, ASCII koi pond, and procedural mineral synthesis inside dedicated Web Workers, honoring each layer's DPR (`1.0–1.5`) and cadence (`60 Hz` / `30 fps` idle) caps.
- **Zero boot contention**: Defer Three.js initialization and downstream shader compiles past the Hero particle intro (`heroSettled` / `requestIdleCallback`).

## Design & Copy Taste Contract (Studio `v3`)

Keep every Studio section restrained, tactile, and free of decorative clutter:

- **Upright serifs**: Render display headings upright (`fontStyle: "normal"`) in `--font-harvey` (`DM Serif Display`) or `--font-cormorant` (`Cormorant Garamond`), paired with `--font-geist-sans` body text.
- **Clean editorial chrome**: Present only project titles, one-line summaries, and subtle `↗` links — omit counter badges (`01/04`), `"SCROLL →"` prompts, skill/tech tag soup, and any `"More Works"` heading above `StudioArchiveM3`.
- **Hero (`HeroBgD02AlpineHills`)**: Keep parallax strictly vertical (`Y`-only, `tx = 0px` permanently). Omit cursor spotlight or flashlight effects across the entire site.
- **Uncropped archive previews (`StudioArchiveM3`)**: Render floating hover screenshots at their natural aspect ratio (`max-w-[400px] max-h-[280px]`, routed through `/_next/image?w=828&q=75`).
- **Open mineral Recognition (`AwardsThrowableMedallions`)**: Render the 3D arena borderless directly over the misty alpine backdrop — omit any enclosing frame, interaction hint, or visible bottom legend (keep only the `sr-only` list). Keep **zero gold** on the four mineral stones (celadon jade, glacier slate, moss agate, river travertine).
- **Minimal links-only footer (`MonumentRidgelineFooter` + `RidgelineDitherFooter`)**: Display only `identity.name`, `identity.email`, `identity.links`, and `Back to top ↑` over the `evergreen` (`#f3f8f5`) ordered-dither ridgeline.
- **Consistent view switchers**: Preserve top-right `v1` / `v2` / `v3` switcher buttons in every view (`StudioSite`: `v2` + `v1`; `MainSite`: `v3` + `v1`; `TerminalSite`: `v3` + `v2`).

## Architecture Reference

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) whenever a task touches:

- **View switching & routing**: `v3` / `v2` / `v1` mounting, dynamic imports, and data split.
- **Scroll geometry or color seams on `/`**: negative-margin overlap stack (`-mt-[200dvh]`, `-185dvh`), `tailHoldVh`, and exact hex handoffs (`#EBF2F7 → #F7F4EC → #FFFFFF → #f3f8f5`).
- **Workers or GPU shaders**: exact table of all 5 `OffscreenCanvas` workers (+ mineral CPU worker) and main-thread shaders with DPR/Hz caps and pause/occlusion contracts.
- **Module inventory or rationale**: active vs. `archive/` studio tree and Architecture Decision Records (ADRs).
