# Scroll path code review (Studio v3)

Read-only review of why scrolling feels laggy. Nothing was run or measured; every cost below is read from code at the tip of `perf/studio-v3` (line numbers from that commit) and is a hypothesis until measured. Paths are under `app/components/studio/` unless noted. Reference setup assumed: 1440x844 CSS px window, DPR 2 (about 4.9M device px per full-window layer), 120 Hz, integrated GPU, usually a precision touchpad. Brief names (P1-01 and so on) refer to `docs/perf/tasks/`.

## 1. Mechanics: scroll is JS-driven

**Native vs JS.** Desktop scroll is not native. `SmoothScrollDamper.tsx` registers `wheel` on `window` with `{ passive: false }` (`:429`) and calls `e.preventDefault()` on every vertical, non-zoom wheel event (`:348`). The browser therefore never scrolls on the compositor thread; each frame's position is a main-thread `window.scrollTo({ behavior: "instant" })` (`writeScrollY` `:240-250`, `window.scrollTo` is also monkey-patched `:268-276`). A main-thread or GPU stall freezes the page itself (brief P4-10, audit 05 finding 10). The damper is bypassed only when `(any-pointer: fine)` is false, on the software tier, or with `?without=damper` (`:129-134`). The scrollbar is hidden (`app/globals.css`, `* { scrollbar-width: none }`), so a visitor cannot fall back to native scroll by dragging it.

**Order of work per wheel event and per frame.**
1. Wheel event (coalesced by Chrome to at most one per frame): resolve the scrollable ancestor (cached, effectively skipped under `data-no-nested-scroll`, `:166-233`), then `targetY = clamp(targetY + deltaY * 0.75)` (`WHEEL_SCALE`, `:25`, `:363`). Max scroll comes from a cache refreshed on resize/ResizeObserver or after 5 s (`measureMaxScroll` `:157-164`; the file header says 500 ms, the constant is `MAX_SCROLL_STALE_MS = 5000`), so no per-event layout read.
2. rAF `tick` (`:278-321`): detect an external scroll, compute `dt` clamped to 1 ms..50 ms (`:294-297`), `alpha = 1 - exp(-dt * 12)` (`DAMP_RATE`, `:26`, `:305`), `scrollTo`, then read `window.scrollY` back (`:249`). The read-back after the write can force style and layout if anything is dirty.
3. Next frame: the browser dispatches one `scroll` event. About 13 passive scroll listeners run (counts in `eslint-rules/perf-ratchet-baseline.json`: hero 2, monolith 2, gallery 2 plus sky 1, cloud 1, wave 1, H2 1, editorial 1, footer 1, wind 1, damper 1). Several wake a rAF loop that runs after the damper in the same frame.
4. rAF callbacks in registration order: continuous loops (hero parallax, cloud, fog, wave) and woken loops (H2 `scrollTick`, gallery parallax, editorial, footer).

**Touchpad vs wheel.** A precision touchpad already delivers OS-inertia small deltas. The damper accumulates them (`targetY += delta * 0.75`), so easing does not restart per event, but it adds a second low-pass filter with time constant about 83 ms on top of OS inertia, and scales every delta by 0.75. A notched wheel is smoothed as intended. Unevenness risks: the first frame after idle uses `dt = 1/60` even at 120 Hz (`:294-297`); the exponential tail below `SETTLE_EPSILON = 0.35` (`:27`, `:308`) lasts about 0.5 s and keeps every listener and rAF loop awake for sub-pixel movement; `dt` is clamped at 50 ms so a long stall under-corrects.

**Stacked smoothing.** Besides the damper (lambda 12), the hero parallax has its own lerp (`heroThemes/HeroBgD02AlpineHills.tsx:348`, lambda 7.5), the Projects sheet has glide lambda 26 plus velocity lambda 16.5 plus a skew spring (`StudioFeaturedH2.tsx:760-866`), the gallery parallax has lambda 11.5 (`StudioGalleryBackdrop.tsx:418-423`). Each adds latency and, because they run at different rates, relative jitter between layers.

**Possible stale-frame hypothesis.** Continuous loops that were registered before the damper wakes (for example `NovapharmWaveOverlay.tsx:704` reading `window.scrollY` inside its always-on rAF) may read the previous frame's scroll value while woken loops read the new one. Needs measurement.

## 2. Per-frame main-thread work by zone

Cost classes: LR layout read, SW style write, RS React state update, MC main-thread canvas/WebGL draw, WM worker message, AL per-frame allocation.

| Zone | Per frame while scrolling |
|---|---|
| Whole page | Damper `tick`: SW (`scrollTo`) plus LR (`scrollY` readback) (`SmoothScrollDamper.tsx:240-250`). |
| Hero, 0 to 0.98 lvh | Parallax rAF writes 4 `translate3d(...) scale(...)` strings (`HeroBgD02AlpineHills.tsx:298-304`), reads `scrollY`; cloud loop re-arms rAF every frame and reads `scrollY` in `canRender()` (`CloudShader.tsx:781-791`, `:912-950`), draws every 32 ms (`:46`) as MC; fog draws every 32 ms (`HeroBg:31`, canvas 461x92); particle pointer messages are WM per `pointermove` (`FaceParticleStage.tsx:363-370`). |
| Wave sweep, 0 to 0.96 vh | `renderFrame` runs a vsync-rate rAF for the whole sweep and keeps running after scrolling stops (`NovapharmWaveOverlay.tsx:700-808`, `:802-806`): MC WebGL2 at 1080x633, AL and SW of a 51-vertex polygon string plus `target.style.clipPath = polygon(...)` on the sheet (`:776-793`), `pointerEvents` write (`:769`), `scrollY` read (`:704`). |
| Koi and terrarium | `ScrollMonolithSection.updateScroll` per scroll event (`:528-549`); WM `{type:"scroll"}` whenever the angle changes by more than 0.0005 (`:495-499`, `:545-548`); `setVisible` calls `setPondActive` on every event (`:519-526`) but React bails out unless the value changed. Both worker scenes draw at about 60 Hz (see section 5). |
| Projects (H2) | `scrollTick` rAF: SW string transforms with a per-element cache (`StudioFeaturedH2.tsx:616-725`, `:727-757`), `scrollY` through `getScrollKinematics` (`:234-243`). Atmosphere Canvas2D paused while the scroll loop runs (`:404`, `:424`). |
| Archive, Experience, Awards | No scroll listener on Archive (hover only, `StudioArchiveM3.tsx:283-304`) or Experience. Awards: IO plus pointer only. |
| Gallery backdrop | Parallax rAF writes all 8 slot transforms every frame with no dedupe (`StudioGalleryBackdrop.tsx:367-374`, `:429-435`); sky Canvas2D at 1440x844, DPR 1, 15.5 ms cadence (`galleryBackdrop/kozoAndSkySprites.ts:504`, `:1018`), reads `scrollY` in `renderSkyFrame` (`:1045`); paint queue, one bake job per rAF (`:506+`), each 5 to 40 ms by audit 03, deferred only 95 ms after wheel (`StudioGalleryBackdrop.tsx:229-252`, `kozoAndSkySprites.ts:611-632`). |
| Editorial | One rAF scheduled on progress change; about 14 transform/opacity writes (`ConwestEditorialSection.tsx:188-287`). |
| Footer | `syncReveal` writes `clipPath = computeMonumentPolygon(m)` (6 points), veil opacity and parallax transform (`MonumentRidgelineFooter.tsx:147-228`, `:214`). |

No layout read sits in a per-frame path except the damper readback and the `scrollY` reads above. `getBoundingClientRect` and `offsetHeight` calls are in ResizeObserver, resize or IntersectionObserver paths (`ScrollMonolithSection.tsx:574-590`, `kozoAndSkySprites.ts:1024`); one of those, the sky `measure()`, runs on IO flips mid-scroll (`setSkyInView`, `setBackdropInView`, `:1191-1201`).

## 3. React

No per-frame React rendering was found. Scroll-triggered state flips and what each re-renders:

- `StudioSite.tsx:44-47` holds `heroParticlesReady`, `heroVisualsReady`, `settled`, `heroPaused`. `setHeroPaused` is called from the 98 lvh sentinel IntersectionObserver (`:90-116`, `:95`), so the hero leaving the screen mid-scroll re-renders the whole page tree (damper, wind cursor, hero, monolith zone, every section, editorial, footer). There is no `React.memo` anywhere under `app/components/studio` (`git grep`), so children are rebuilt, and the hero parallax effect depends on `[paused]` so it tears down and re-adds its listeners (`HeroBg:456`). This is the single largest mid-scroll render. Brief P1-01.
- `ScrollMonolithSection.tsx:331-332`: `setPondActive` and `setEarlyScrolled` flip once or twice and re-render the monolith subtree (koi, terrarium, wave mount points). Brief P1-19 (move scroll state to refs).
- `StudioGalleryBackdrop.tsx:198-220`: `setAssetsReady` flips from an IO with `rootMargin: "420px"` (`:220`) and re-renders the gallery including its children Archive, Experience and the lazy Awards, about 420 px before arrival.
- `StudioFeaturedH2.tsx:74-76`, `:1011`, `:1029`: `setWarmImages` re-renders that component only.
- `MonumentRidgelineFooter.tsx:73`, `:107-110`: `setRevealActive` re-renders the footer once; `RidgelineDitherFooter` `setInView` likewise.

## 4. Compositing and painting

- **Hero zone layer count.** About 10 full-window layers can be live at once: 4 parallax plates (permanent `will-change: transform`, `HeroBg:911`, `:953`, `:978`, `:1009`), David backdrop (`opacity: 0.0001`, `willChange: opacity`, `translateZ(0)`, `contain: strict`, kept drawn; `DavidBackdrop.tsx:32`), particle canvas (`FaceParticleStage.tsx:696`), cloud canvas, fog canvas, wind canvas (`CustomWindCursor.tsx:1084-1085`, `fixed inset-0 z-[9998]`, opacity .76), wave canvas (`NovapharmWaveOverlay.tsx:943`), the clipped sheet, koi and terrarium. At 4.9M device px each that is about 49M px blended per frame; at 120 Hz and roughly 12 B per blended pixel that is on the order of 70 GB/s against an integrated GPU's shared memory bandwidth. This is an estimate; audit 01 puts the hero at 6.5 to 7.5 viewport-equivalents.
- **Per-frame `clip-path: polygon()`** on the monolith sheet (`NovapharmWaveOverlay.tsx:791-793`; sheet at `ScrollMonolithSection.tsx:733-740`) is not a rect, so the sheet probably needs a mask render surface over two composited worker canvases (koi, terrarium). The sheet's `contain: layout style paint` wrapper (`:748-758`) does not avoid this. Brief P4-05.
- **After the hero is covered**, the plates, particle canvas, wind canvas and David layer stay composited. Whether Chrome culls fully occluded layers is unknown. Brief P1-04.
- **Masks over moving content.** Cloud canvas `mask-image` horizon fade (`CloudShader.tsx:58`, `:1199-1204`, brief P1-02); 7 gradient masks in the gallery (`StudioGalleryBackdrop.tsx:123-156`, `:529-607`) wrapping 8 parallax layers, a 60 Hz sky and animated fog.
- **Infinite CSS animations.** 12 fog `translate3d` animations (68, 78, 96 s) on `w-[200%]` canvases inside masks (`galleryBackdrop/watercolorMountains.ts:556-605`), `will-change: transform` while `.sgb-root:not(.sgb-paused)`, and `sgb-paused` toggled only by whole-root visibility (`kozoAndSkySprites.ts:~1010-1015`), so all bands animate while any part of the gallery is visible. Brief P1-12, P4-12.
- **Permanent will-change.** 4 hero plates; 7 Experience cards (`StudioExperienceP3.tsx:1337-1339`); about 14 Editorial layers (`ConwestEditorialSection.tsx:386`, `:402`, `:416`, `:424`, `:435`); footer clip and veil (`MonumentRidgelineFooter.tsx:363`, `:374`, `:384`). Projects promotes 16 layers through identity `translate3d(0,0,0)` at rest (`StudioFeaturedH2.tsx:624`, `:637`, `:649`, `:657`). Brief P1-10, P4-11.
- **Large shadow.** H2 sheet `shadow-[0_-18px_48px_rgba(0,0,0,0.28)]` on a `h-[135lvh] w-[116vw]` rotated sheet (`StudioFeaturedH2.tsx:1112`, `:1121`) is rasterised once but re-composited every frame it tilts.
- **Blend modes, filters.** `backdrop-filter: blur(4px)` only on the tiny altimeter (`RidgelineDitherFooter.tsx:261`). Wind canvas at opacity .76 over everything stays a translucent full-window layer even after the fluid sleeps (audit 05 finding 13, brief P1-18).

## 5. Canvases and workers (1440x844, DPR 2)

| Canvas | Backing size | Cap | Cadence | Runs while covered or off-screen |
|---|---|---|---|---|
| Hero particles (worker) | 2160x1266 | DPR cap 1.5 high tier (`particleEngine.ts:968`) | uncapped while not idle, 32 ms idle (`worker.ts:123-134`; idle after 2.2 s, `particleEngine.ts:892`) | stopped by `visibility` messages from the 98 lvh sentinel (`FaceParticleStage.tsx:412-421`) |
| Cloud (main, WebGL1) | about 691x284 | width 960, scale min(req, 0.48) | 32 ms (`CloudShader.tsx:46`) | occluded past 0.95 vh scroll (`:781-791`), but rAF still re-armed |
| Fog (main, WebGL2) | 461x92 | none | 32 ms (`HeroBg:31`) | gated at scrollY > 0.4 vh (`HeroBg:34`, `:858`) |
| Wave (main, WebGL2) | 1080x633 | scale 0.75 (0.6 low) (`NovapharmWaveOverlay.tsx:506-508`) | vsync, continuous during sweep (`:700-808`) | does not park when scrolling stops mid-sweep |
| Koi (worker) | about 1800x1055 | DPR 1.25 (`AsciiKoiPondCanvas.tsx:62`) | 15.5 ms, so 60 Hz on a 120 Hz screen (`:1452`) | starts at scrollY >= 4 px (`ScrollMonolithSection.tsx:571`, `:524-531`), long before the wave reveals it; stops at the cover point (`:587`) |
| Terrarium (worker) | about 975x908, MSAA on high (`monolithWorker.ts:446`) | DPR 1.25 (`:200`) | 15.5 ms (`:245`) | same range as koi |
| H2 atmosphere (2D) | about 1080x633 | scale 0.75 | 32 ms (`ATMOS_MIN_INTERVAL_MS`) | paused while the scroll loop runs |
| Gallery sky (2D) | 1440x844 | DPR 1 (`kozoAndSkySprites.ts:1018`) | 15.5 ms (`:504`) | IO-gated; parallax inside it steps at 60 Hz |
| Gallery fog and ridge canvases | up to 960 wide, about 20 canvases | none | CSS animated | whole-root gate only |
| Awards (worker, Three.js) | up to about 1980x510, MSAA on high (`awardsArenaWorker.ts:349`) | `MAX_RENDER_DPR = 1.5` | IO-gated (`AwardsThrowableMedallions.tsx:1072-1086`) | init at 700 px prewarm margin (`:32-33`, `:1056-1066`) |
| Footer (WebGL2, main) | n/a | none | 32 ms idle, full when active (`RidgelineDitherFooter.tsx:976-987`) | context created at mount (`:417`); loop only when `revealActive` |
| Wind (worker) | 1080x633 | display scale 0.75 (`windFluidWorker.ts:744`) | 60 Hz sim, sleeps after 1.8 s | canvas layer persists when asleep |

Up to about 9 GL contexts are alive by the Awards section and none is released. The Arc-class integrated GPU classifies as the `high` tier (`gpuTier.ts:12-15` only matches older Intel and low-end parts as low), so the caps above are the high-tier values and the 60 Hz quantisation (15.5 ms throttles) applies on a 120 Hz display.

**First-time work that can land mid-scroll:** wave program link at first scroll if the 2.2 s prewarm has not run (`NovapharmWaveOverlay.tsx:829-832`, `:895-904`); koi and terrarium init and bitmap generation at first scroll or the 2.6 s timer (`ScrollMonolithSection.tsx:337-372`); gallery watercolor and kozo tile bakes starting 420 px before the gallery (`StudioGalleryBackdrop.tsx:220`), 5 to 40 ms main-thread tasks each; Awards worker init (PMREM bake, mineral synthesis, about 70 MB of texture upload, `compileAsync` at `awardsArenaWorker.ts:1677`) at 700 px prewarm; gallery `measure()` on IO flips. Briefs P1-16, P4-12, P3-02 (loader warm-up).

## 6. Other findings

- No escape from the damper: hidden scrollbar plus non-passive wheel. Brief P4-16 and decision D12 keep the damper; the fix is to remove stalls, not the smoothing.
- Ordering: loops read `scrollY` at the top of their rAF after earlier loops wrote styles, which can trigger repeated style recalc per frame. One shared per-frame snapshot (brief P2-04 `core/scrollHub`) removes the interleaving.
- 60 Hz stepping: gallery sky parallax (15.5 ms) and koi/terrarium (15.5 ms) present at half the display rate while the page scrolls at 120 Hz, which reads as judder against smooth layers. Brief P4-01 (compute then blend).
- Per-event worker traffic: `pointermove` to particle worker (`FaceParticleStage.tsx:363-370`), scroll angle to monolith worker (`ScrollMonolithSection.tsx:545-548`). Brief P1-19.
- Non-passive touch listeners (touch only, not the desktop path): `FaceParticleStage.tsx:245`, `StudioExperienceP3.tsx:966`, `RidgelineDitherFooter.tsx:1221`.
- Wind cursor scroll handler is cheap (`CustomWindCursor.tsx:930-948`: 140 ms settle timer, no `elementFromPoint` during scroll).
- Doc drift: the damper header says 500 ms, constant is 5000; `docs/perf/tasks/P4-10.md` quotes older line numbers.

## Needs measurement

GPU ms per layer; whether Chrome culls the covered hero; true cost of the polygon clip surface and mask surfaces; damper feel against native on a precision touchpad; whether the Awards init stalls the GPU process; whether H2 tiles checkerboard; whether `scrollY` readback forces style recalc in practice; fractional scroll snapping at DPR 2; whether continuous loops read a stale `scrollY`.
