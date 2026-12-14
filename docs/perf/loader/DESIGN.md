# Loader design

The loading screen for Studio `v3`. It replaces `StudioEntryCurtain`. Owner decisions D13 to D18 and D34 to D36 in [`../DECISIONS.md`](../DECISIONS.md) are binding. Reference for feel: `https://aday.daikifujita.com/`.

## What the visitor sees

1. A flat paper screen (`#F7F4EC`). In the center, one small landscape picture. Above its top-left corner, the label **David Ordonez**. Above its top-right corner, a counter.
2. The counter climbs from `00 / 60 fps` to `60 / 60 fps` as the site actually loads. It shows every whole number on the way. There is no progress bar.
3. The picture changes to a new landscape every 0.75 seconds: a hard cut, no fade, as in the reference.
4. When the counter reaches `60`, the picture on screen finishes its 0.75-second slot, then the window cuts to the Hero background as the next picture of the sequence: sky, clouds, far mountains, hills, foreground ridge and fog. No particle face, no "DAVID", no buttons.
5. The Hero background holds for 0.75 seconds like any other picture, then the picture's rectangle grows from the center until it fills the screen. The label and counter fade out as it starts to grow.
6. The picture is now the Hero. The particle intro, "DAVID" and the buttons arrive as they do today.

## Layout

| Element | Desktop (768 px and wider) | Phone (up to 767 px) |
| --- | --- | --- |
| Picture window | 16:9, width `clamp(240px, 22vw, 420px)`, centered | 16:9, width `min(64vw, 320px)`, centered |
| Label | Top-left of the window, 10 px above it | Same |
| Counter | Top-right of the window, 10 px above it | Same |
| Background | Flat `#F7F4EC`, full screen | Same |

- Label and counter: `--font-geist-sans`, 11 px desktop and 10 px phone, letter-spacing `0.08em`, color `#13202E` at 72% opacity. No serif, no italics.
- The label text comes from `identity.name` in `studioData.ts`.
- Counter text: the current value as two digits with tabular numerals, then ` / 60 fps`. Example: `37 / 60 fps`. Only the first two digits change.
- Nothing else is on screen: no logo, no bar, no spinner, no percent sign.

## Counter

- The target value is `floor(60 × progress)`, where `progress` comes from the preload orchestrator (P3-01) and only ever increases.
- The displayed value steps toward the target one whole number at a time: at most one step per displayed frame and at most 90 steps per second at 60 frames per second and above, so a cached repeat visit runs `00` to `60` in one second on a 60 Hz screen and two thirds of a second on faster screens. Below 60 frames per second a frame takes as many steps as wall-clock time calls for: while the counter is chasing its target it never reads more than one step behind 60 steps per second, so `00` to `60` takes about a second of real time whatever the frame rate (a browser at 5 frames per second shows 01, 11, 23, 35, 47, 59, 60 on successive frames, not 40 seconds of single steps). It never goes down, and time spent caught up with the target is not banked.
- It shows `60` only when the orchestrator reports ready: every pipeline loaded, warmed and parked (P3-02). There is no timeout. If a pipeline fails, the orchestrator marks it failed and continues, and the loader still finishes.

## Pictures

- Eight generated landscape photographs (P3-03), shown in a fixed order and looped if loading outlasts them.
- Each stays for 0.75 seconds (updated from 0.5 s in owner decision O17; originally 1.5 seconds). Picture 1 is visible on the first paint.
- Style: photographic, the same soft dawn light and haze as the Hero plates in `public/hero/d02/`, muted greens and blue-greys, low contrast, no people, animals in the foreground, buildings, roads, text or borders.
- Subjects are new, not the Hero's rolling hills, and echo the rest of the site:

| # | Subject | Echoes |
| --- | --- | --- |
| 1 | Still alpine lake, mist lifting off the water | Koi pond |
| 2 | Pine ridge fading into layered fog | Gallery pines and fog |
| 3 | Cloud sea below a line of peaks | Hero clouds |
| 4 | River bend through a wide meadow | Footer ridgeline |
| 5 | Terraced green slopes in haze | Hero hills, new form |
| 6 | Single far mountain behind receding haze layers | Watercolor mountains |
| 7 | Shallow stream over smooth pale stones | Mineral stones |
| 8 | Reeds at the edge of a pond at first light | Koi pond |

- Generated at 16:9 and at least 1260 px wide (three times the largest window), wider if the generator allows. Sources are kept under `docs/perf/loader/source/`. Served from `public/loader/` at the window's displayed size for 1x, 2x and 3x screens, as AVIF with a WebP fallback.
- Budget: the eight AVIF files at 2x total at most 300 KB. The WebP fallback set may total up to 420 KB. Picture 1 is preloaded in the document head. Pictures 2 to 8 are fetched in order by the loader itself, each decoded before it is shown. A picture that is not decoded in time is skipped, never shown half-loaded.

## The final picture and the expansion

- The final picture is not an image file. It is the real Hero background stack, already mounted full-size behind the loader and shown through the window scaled down to cover it. What the visitor sees in the window is exactly what the Hero will be, including the live clouds and fog.
- The particle canvas, the "DAVID" layer, the buttons and the version switcher stay hidden until the expansion ends.
- Sequence once the counter shows `60`:

| Step | Duration |
| --- | --- |
| The picture on screen finishes its 0.75-second slot (decision O17: no picture is cut short). With a single still picture (reduced motion) there is nothing to wait for | 0 to 750 ms |
| Hard cut to the Hero background | On the next picture beat |
| Hold: one picture slot | 750 ms |
| Window grows to the full screen; label and counter fade in the first 200 ms | 1100 ms, ease `cubic-bezier(0.76, 0, 0.24, 1)` |
| Loader unmounts; Hero intro starts; buttons and switcher fade in over 500 ms | Next frame |

- The window grows as a rectangle with square corners. Its 16:9 shape becomes the screen's shape during the growth, and the Hero inside scales up to its natural size.
- Unmounting the loader changes zero pixels: the last frame of the expansion is identical to the Hero background without the loader. The particle intro, "DAVID" and the buttons start after that frame.
- The expansion animates `transform` and `opacity` only. No layout property changes and no per-frame JavaScript layout reads.
- During the hold and the expansion, only the Hero background renders. Everything else that was warmed is parked at zero cost until the expansion ends.

## Fast and slow loads

| Case | What happens |
| --- | --- |
| Cached repeat visit | The same sequence as a first visit (decision O17; it used to be picture 1 only): pictures every 0.75 seconds, taken from the browser cache, then the Hero background on the beat, hold, expand. |
| Typical first visit | Two to four pictures, then the Hero background. |
| Slow connection | Pictures keep looping at 0.75 seconds each until loading completes. No cap. |

## Notices

One line of text, centered below the picture window, same type as the label. At most one notice shows. Wording uses "looks" and "may", because detection is not certain.

| Condition | Line | Actions |
| --- | --- | --- |
| Graphics acceleration looks turned off (software renderer detected; rules in P3-05) | "Graphics acceleration looks turned off. The site will run in a lighter mode." | "How to turn it on" expands the steps for the visitor's browser. "Dismiss" hides it and is remembered. |
| The browser gives no 3D graphics at all | "3D graphics look unavailable in this browser. The site will run in a lighter mode." | Same two actions. |
| Browser cannot run the Hero particles (iOS 16 and older) | "This browser is out of date. Update it, or use a newer device, for the full site." | "Dismiss". |

- A notice does not delay loading. It fades with the label in the first 200 ms of the expansion.
- One exception: if the visitor has opened the steps, the expansion waits until they close the steps or dismiss the notice. They asked to read it.
- The notice and its buttons are reachable by keyboard and screen readers. They sit outside the loader's hidden region.
- Silent when the renderer name is masked by the browser, on real hardware however weak, with reduced motion requested, or after a previous dismissal.

## Reduced motion

With `prefers-reduced-motion: reduce`: one picture, no flipping; the counter still counts; at `60` the loader cross-fades to the Hero in 300 ms with no expansion.

## Accessibility and robustness

- The loader's decorative parts are `aria-hidden`. One live region announces "Loading" and then "Loaded".
- Page scroll is locked while the loader is up and released when it unmounts, with scroll position at the top.
- With JavaScript disabled, the loader never renders and the static Hero shows.
- The loader's own code and picture 1 are in the initial HTML and CSS. It must paint before any Studio chunk loads.

## Done means

- Matches this document on `native`, `phone-emu` and `software` profiles, verified by screenshots at fixed times with pinned loading progress (`?loader=`).
- Unmounting the loader changes zero pixels (frozen clock, particles excluded).
- Long animation frames from first paint to the end of the expansion on the `weak-cpu` profile are measured and recorded. The target is zero. Any that remain are listed with their cause.
- After the expansion, goal G5 of the master plan holds.
