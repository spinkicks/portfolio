> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## Zones 3–4 performance audit (Projects, gallery backdrop, Archive, Experience). Read-only; nothing in the repo was changed.

### 1. Verdict
Per-scroll JavaScript in this area is small. Most of the cost is in the compositor/GPU and in main-thread canvas baking. `StudioGalleryBackdrop` runs 12 infinite CSS fog animations, and 9 of them sit inside `mask-image` subtrees. Any visible part of the gallery therefore likely forces masked full-width surfaces to be redrawn on every vsync, even when the visitor is idle. That cost grows with refresh rate, which fits the reports from iGPU desktops at 144 Hz+, phones at 120 Hz, and software compositing. The second cost is the procedural watercolor bake: about 28k ellipse fills and about 25 full-canvas gradient fills, run on the main thread 420px before the gallery, one task per frame. On desktop the wheel damper makes page scrolling itself main-thread, so every one of those tasks is a scroll hitch. The third cost is GPU memory: layers are promoted everywhere and device pixel ratio (DPR) is not capped. Phones also have a real touch-latching bug.

### 2. Findings, ranked by expected impact

| # | Finding | Evidence | Hurts | Confidence | Fix sketch (look kept) | Effort / visual risk | Scope |
|---|---|---|---|---|---|---|---|
| 1 | 6 fog bands × 2 canvases = 12 `infinite` transform animations (68/78/96 s). They are paused only when the whole gallery root is off screen (`rootMargin 0`). So all of them tick, and masked bands redraw, while any of Archive, Experience or Awards is visible. Drift is ~21 px/s, about 0.15 px per frame at 144 Hz, so whole-band damage is spent on sub-pixel motion. | `watercolorMountains.ts:557-605`; `StudioGalleryBackdrop.tsx:277-286`; `kozoAndSkySprites.ts:957-962` | iGPU, phones, high refresh | Likely (needs measurement) | One shared ambient-motion clock: cap drift at ≤30 Hz with `steps()` timing, giving no compositor damage between steps. Pause each band with its own `IntersectionObserver`. On low tier or phones, use a stepped or static variant. | S / none | Agnostic |
| 2 | 7 `mask-image` uses. 5 of them wrap composited or animated content: sky (60 Hz canvas, `:530`); seam1, full width × 500–580 (3 parallax layers + 4 fog, `:546`); exp, full width × 580–780 (`:565`); exp-fog lateral mask nested inside the exp mask (`:581`); bottom, full width × 580–700 (`:589`). Each needs an offscreen render pass plus a mask pass on every frame while scrolling or while fog moves (about 13–18 MB per surface at DPR 2). Ground and paper masks (`:511`, `:521`, full gallery height) are static and cost raster once only. | `StudioGalleryBackdrop.tsx:131-146, 511-589` | iGPU, HW-accel off (CPU compositing), phones | Likely | Sky: bake the `SKY_ZONE_MASK` fade into per-sprite `globalAlpha` from document Y; the renderer already computes `ridgeClearanceFade`. Anchors: bake the top/bottom fades into each canvas, padded for the maximum parallax travel (±132px), or move the fog bands outside the mask. Rule: no `mask`/`filter`/`blend` on an ancestor of anything that animates. | Sky: S / none. Anchors: M / needs tuning | Agnostic rule |
| 3 | Main-thread bake of 8 watercolor canvases (≤960 px backing) and 12 fog strips, one per animation frame (RAF), starting 420px before the gallery. Pine counts: 53 + 58 + 25 + 19 + 16 + 30 pines, about 28k ellipse fills, each with save/rotate/restore and an `rgba()` string parse. Each ridge adds about 25 near-full-canvas gradient, composite and `drawImage` passes. Estimated 5–40 ms per task. Deferral is wheel-only once the backdrop is in view (cap 240 ms). Touch scrolling is not deferred there. The paint callbacks also call `getBoundingClientRect` / `clientWidth` inside requestAnimationFrame (RAF). The scratch canvas (about 2.3 MB) is held for the whole session. | `StudioGalleryBackdrop.tsx:206-239`; `watercolorMountains.ts:37, 107-232, 298-386, 486, 700`; `kozoAndSkySprites.ts:552-556` | Phones, weak CPUs, desktop with the damper | Proven work volume; timing needs measurement | Shared bake worker: same painter code on an `OffscreenCanvas` in a worker, transferred as an `ImageBitmap` to a `bitmaprenderer` canvas. Bake during the loader or idle time, and cache bitmaps at module level. | M / none | Agnostic |
| 4 | Layer memory. The Projects code writes literal `translate3d(0, 0, 0)` at rest for plate, image layer, caption and description line. That promotes 16 layers even when `will-change` is off, including the software tier, which defeats the toggle at `:189-213`. Plate and image are two full 880×550 layers per card: about 7.7 MB each at DPR 2, about 62 MB for 4 cards if all are rastered. The tilting sheet layer is 116vw × 132lvh (about 31.7 MB at DPR 2 on a 1440-wide desktop) or 116vw × 135lvh (about 16 MB on a 412px phone). The track is about 4,000px wide. Experience has 7 card layers with `will-change` set permanently, roughly 600×470 each including shadow: about 31 MB at DPR 2 and about 33 MB at DPR 2.6, with about 6× stacked overdraw. | `StudioFeaturedH2.tsx:591, 604, 615, 623, 684, 1036-1048`; `StudioExperienceP3.tsx:1319` | Phones, iGPU, software | Proven promotion; sizes need measurement | Write `none` for identity transforms. Use one layer per card (move image lag/scale onto the plate, or drop the plate layer). Experience: `will-change` only while the physics loop runs. | S / none | Agnostic rule |
| 5 | Decode stall on first reveal. Plates are `quality={90}` and `sizes="(max-width:767px) 84vw, 880px"`, so a DPR 2 screen gets the 1920w file, about 8 MB decoded per plate. They are fetched eagerly about 2.2 s into the Hero intro, but stay `visibility:hidden` until the sheet appears, so decode happens at first paint during the koi → Projects transition. Archive previews are fetched with `new Image()` and never `decode()`d, and the keyed `<img>` remounts on every hover. | `StudioFeaturedH2.tsx:71, 1117-1126`; `StudioArchiveM3.tsx:224-250, 750` | All, worst on phones and desktop | Likely | Shared predecode: call `decode()` in `onLoad` while still hidden, and on the Archive warm images. Hook this into the preload orchestrator instead of the fixed 2200 ms timer. | S / none | Agnostic |
| 6 | Mixed cadence on the gallery sky canvas. It is sticky, but its sprites are scroll-linked (`-localScroll`) and drawn only when 15.5 ms have passed. At 144 Hz that is 48 Hz while the page scrolls at 144 Hz, so it judders. The loop also runs continuously while idle. The Projects sky freezes during scroll (`scrollRafId===0` gate), then its `parallaxX` jumps on settle (about 0.022 × horizontal travel, for example about 11 px). The architecture doc says both canvases run at 15.5 ms; the Projects one is actually 32 ms. | `kozoAndSkySprites.ts:499, 1012-1033, 749-777`; `StudioFeaturedH2.tsx:255, 380, 397`; `skyAtmosphere.ts:15` | High refresh | Proven from code | Draw on every frame while scroll is active and throttle only idle drift, using an integer frame divider. | S / none | Agnostic scheduler |
| 7 | Experience cycling repaints card layers on every frame. Veil and content opacity are written to non-composited children: 2 invalidations per card, up to 7 cards, for about 0.3–0.5 s per reorder. Hovering down the index list reorders on each `pointerenter`. The index dash animates with `transition-all` on width/margin, which is a layout animation. | `StudioExperienceP3.tsx:389-405, 1204-1209, 1218-1222` | HW-accel off, iGPU | Likely | Promote veil and content only while the spring runs; transition the dash with transform instead. | S / none | Bespoke |
| 8 | Non-passive `touchmove` on the 310–368px deck. Every vertical swipe that starts on the deck waits for the main thread before scrolling. `touch-pan-y` already blocks horizontal browser panning, so `preventDefault` is redundant. | `StudioExperienceP3.tsx:894, 949, 1261` | Phones | Proven | Make it passive and align the 1.15 intent ratio to 1.0. | S / none | Agnostic rule |
| 9 | The gallery parallax writes all 8 transforms on every frame with no dedupe, including slots far off screen. | `StudioGalleryBackdrop.tsx:360-367, 397-431` | Minor | Proven | Dedupe the writes and skip slots that are off screen. | S / none | Bespoke |

**JS per scroll frame (question 2):**
- Projects: 1 passive scroll listener and 1 RAF, with no layout reads. Desktop does at most about 17 deduped style writes per frame (sheet, track, and 5 per visible card); mobile does 1 (sheet tilt).
- Gallery: 3 scroll listeners and 1 parallax RAF with 8 writes.
- Archive: 1 trivial listener.
- No React `setState` runs in scroll handlers. Archive calls 3 `setState`s on each cell `pointerenter`, which re-renders 7 cells; that is acceptable.

**Canvas memory (question 3):**
- Gallery sky canvas: viewport-sized at DPR 1, about 5.2 MB on desktop and 1.5 MB on a phone.
- Projects sky canvas: about 2.9 MB.
- 8 watercolor canvases: about 17 MB.
- 12 fog strips: about 3.5 MB.

**Images (question 4):** Source plates are 2.4–3.6 MB PNGs at 2880px wide (`virgil.png`, `utmap.png`). Both paths go through `/_next/image`; the raw PNG is used only as an error fallback.

**`framer-motion` (question 5):** there are zero imports under `app/components/studio`.

**Archive hover (question 6):** spring RAF only, no per-move layout reads. One exception: `offsetWidth` is read when image dimensions aren't cached (`:357-360`).

**Phones (question 7):**
- The Projects runway becomes a native `overflow-x-auto snap-x snap-mandatory overscroll-x-contain touch-auto` rail (`:1081`).
- Experience margins are hidden below 1024px, which leaves 6 ridge canvases and 10 fog canvases.
- The deck fan is scaled to 0.34.
- The Archive preview is hidden.
- `gpuTier` rates almost all phones and every Intel UHD as `high` or `low`, and `low` changes nothing in these zones. Only `software` degrades anything.

### Question 8: Android "can't scroll up" bug, root cause
The damper is not involved: it returns early when `(any-pointer: fine)` is false (`SmoothScrollDamper.tsx:126-129`). There is no `preventDefault` or pointer capture in Projects.

The mechanism: touch scroll deltas are projected into the local axes of the scroller under the finger. The rail lives inside the sheet rotated by `rotate(15deg)`, so a vertical swipe `dy` becomes local `(dy·sin15°, dy·cos15°)`, which is about 0.26 `dy` along the rail's x axis. If the rail can still scroll in that x direction, Chrome latches the whole gesture to the rail. The vertical part is then dropped, because `overflow-y-hidden` and latching do not chain mid-gesture. `snap-mandatory` springs the roughly 26% sideways travel back to the same card, so to the user nothing happens.

- Which direction fails depends on `scrollLeft`. At `scrollLeft = 0`, a swipe up (page scroll down) is the one that latches. After the visitor has swiped to a later card, the page-up direction latches. Once the sheet is flat, the projected x component is 0, which matches "only while tilted".
- Cleanest fix: in `setSheetState`, when `activeTilt` (or `!visible`) changes, set the rail's `style.overflowX = "hidden"`. This needs a ref on the `:1081` div. Overflow `hidden` is not user-scrollable, so it never latches, and it keeps `scrollLeft` and snap. Desktop is unchanged because it is already `md:overflow-visible`.
- `touch-action: pan-y` alone is unreliable, because projection happens after the touch-action filter.

### Question 9: Resize and mobile URL bar
- Gallery sky canvas: sets `canvas.height = innerHeight` on every URL-bar resize. Each time it reallocates the backing store and repaints, and the bitmap is stretched into an `h-lvh` box, a 7–14% vertical stretch (`kozoAndSkySprites.ts:968, 983`; `StudioGalleryBackdrop.tsx:537`).
- Gallery parallax: snaps by about 4–6 px on each URL-bar change (`:433-436`).
- Projects `measure()`: forces one layout per resize. This is mitigated by the 150px `stableVh` hysteresis (`:863-870`).
- Fix: size from the sticky box through a ResizeObserver, which is stable at lvh.

### 3. Plan claims checked
- **mask-image baking:** Partly right. 7 masks are confirmed in `StudioGalleryBackdrop`. Only the sky mask bakes trivially. The two full-height static masks are low value. The three anchor masks wrap moving layers, so baking them needs tuning.
- **will-change discipline:** Partly right. Projects toggles `will-change` correctly, but its identity `translate3d` writes defeat it. Experience is permanently promoted. Gallery and Archive toggle correctly.
- **framer-motion audit:** Wrong for v3. There are no imports in the studio code; it is only in `MainSite`, `hero/Chrome`, `scenes/*` and `v0`, all dynamically loaded. Removing it saves nothing on `/`.
- **Scroll-chaining root cause:** Confirmed in substance. It is scroll latching to the rail's local x axis, not "snap capture". `overscroll-x-contain` is irrelevant, and the direction depends on `scrollLeft`.

### 4. What reading the code couldn't settle, and the measurement for each
1. **Fog and mask GPU cost.** On an Intel UHD at 144 Hz, idle in Zone 4, take a Perfetto trace (cc/viz categories, GPU process frame time). Compare against the same trace after running `document.querySelector('.sgb-root').classList.add('sgb-paused')`, and again with the masks removed through a DevTools style override. Repeat with `--disable-gpu-compositing`.
2. **Bake durations.** DevTools Performance with 4× CPU throttle plus a long-animation-frame (LoAF) observer. Look for `renderNow`, `paintPineGroves` and `paintSeamlessFogStrip` while touch-scrolling into the gallery with 412×915 emulation.
3. **Rastered layer memory.** DevTools Layers panel at the middle of the Projects runway and at Experience, at DPR 2 and at DPR 2.625. Confirm whether both plate and image layers are rastered for all 4 cards.
4. **Decode stall.** Look for "Decode Image" on the raster threads and for dropped frames at the first `pIn > 0`. Use an Android remote trace, compared with and without `decode()` predecode.
5. **Touch bug.** On an Android device, or with Playwright CDP `Input.synthesizeScrollGesture` at a card while `pIn` is about 0.5: log `rail.scrollLeft` against `scrollY` for both directions, at `scrollLeft` 0 and above 0. Then repeat with the overflow toggle.
6. **Experience repaint.** Turn on paint flashing and sweep the pointer down the index list.