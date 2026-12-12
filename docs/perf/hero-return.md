# The Hero's return on the way up

Measured on 2026-12-12, Chrome 158, headless with the real GPU (ANGLE D3D11, integrated GPU), 1440x844 at DPR 2, production build, machine shared with other agents. Scripts in `tests/perf/scroll/`: `hero-return.mjs` (down and up passes in the wheel, touchpad and "Back to top" styles, `--cycles N` repeats inside one load, `--rest MS` waits at the turn, `--trace 1` records a browser-wide trace, `--css` / `--js` try a variant without a rebuild), `flip-what.mjs` (what every thread did around the flip), `hero-metrics.mjs` (drawing layers and re-renders; `--upfrom` measures a position reached from above it), `image-stills.mjs` (`--reuse 1` keeps captures between servers).

## What the long frame is

When the wave covers the Hero, `[data-hero-covered="true"] [data-hero-layer]{visibility:hidden}` takes the Hero layers out of compositing and their tiles are freed. On the way up the layers came back at scrollY about 1010 (22% margin), one frame before the Hero shows. A trace around that flip (`data-hero-uncovered` user-timing mark, base build):

| where | what | time |
| --- | --- | --- |
| main thread (`CrRendererMain`) | style recalc, `Paint`, `Layerize`, commit in one `BeginMainFrame` | 3.2 ms |
| raster pool (`ThreadPoolForegroundWorker`) | `ImageUploadTask` for the four plates (`GpuImageDecodeCache::UploadImage`), three tasks in the first 17 ms | 2 to 3 ms each |
| GPU process main thread (`CrGpuMain`) | `RendererRasterWorker` tasks: 74 tiles (`DoEndRasterCHROMIUM`), five tasks of 2 to 5 ms back to back in the first 40 ms | 10 to 21 ms in total, 0 before the flip |
| compositor | frames right after the flip: 25 to 42 ms (`PipelineReporter`: dropped, partial), then 25 ms frames while the tiles arrive | |

All 74 raster tasks start at the flip (the same count in 6 of 6 flips); none ran before it. The GPU process main thread also executes the display compositor's draw (`SkiaOutputSurfaceImplOnGpu`), so 10 to 21 ms of raster ahead of it in the queue is the late frame; on a loaded GPU the same work stretches (a traced pass showed compositor frames of 58 and 67 ms and a page frame of 42 ms at y 979). The page's main thread is not the long part.

Not reproduced here: the 50 to 67 ms frames of the owner's real display. The page-side `requestAnimationFrame` gap in my headless passes is 17 to 33 ms (one 42 ms in a traced pass); the compositor shows the 25 to 67 ms frames above.

## Switching things one at a time (wheel, three cycles per trace, GPU raster ms and tasks in the 150 ms after the flip, compositor frames over 20 ms)

| variant | flip at y | raster after the flip | slow compositor frames at the flip |
| --- | --- | --- | --- |
| base: `visibility:hidden`, back at 22% | 1010 | 10 to 16 ms, 74 tasks, longest 4.4 ms | 6 of 6 flips |
| `opacity:0` instead of `visibility:hidden` (layers and image textures stay) | 1010 | 5 to 7 ms, 69 tasks, longest 0.5 ms | 2 of 6; drawing layers at y 3000: 64 instead of 57 |
| layers back at 60% margin (about y 1330) | 1330 | 10 to 19 ms, 60 to 72 tasks | 4 of 6 |
| layers back at 100% margin (y 1665) | 1665 | 8 to 12 ms, 41 to 44 tasks | 0 of 6 |
| layers back at 150% margin (y 2090) | 2090 | 0 to 2 ms in the 150 ms, the rest later and spread | 0 of 6 |

The raster does not go away; it has to run while the Hero zone is still above the viewport (scrollY above about 1690, where the sticky stage is not in view), where its tiles are rastered over many frames at low priority. Returning the layers at 150% (the margin the early `decode()` already used) is the first variant that puts the raster there with room to spare.

## The fix

`StudioSite.tsx`: the 150% observer that called `decode()` now also removes `data-hero-covered` when the page comes back inside it, and sets it again when the page leaves it. The 22% observer is unchanged (layers leave at y about 1010 going down). Hysteresis: going down they leave at 22%, going up they return at 150%. The covered state is still the same state, set by the same two observers, with no layout read and no new observer.

Covered attribute by position (frozen page, jumps, base against the fix; `C` covered):

```
y:      0   600  900  1100 1500 3000 2400 2000 1500 1200 1100 900  1200 1800 2300 1900 5000 900  0
base:   -   -    -    C    C    C    C    C    C    C    C    -    C    C    C    C    C    -    -
fix:    -   -    -    C    C    C    C    -    -    -    -    -    C    C    C    -    C    -    -
```

## Before and after (alternating passes; rest = time at the turn)

Longest frame inside y 1300 to 700 on the way up, in ms (page `requestAnimationFrame` gaps; the display runs at 8.3 ms). Frames over 16.7 ms counted on the way up below y 2200; stalls of 50 ms or more: none in any pass.

| pass | rest | base: longest per pass | base: frames over 16.7 | fix: longest per pass | fix: frames over 16.7 |
| --- | --- | --- | --- | --- | --- |
| wheel bursts | 3 s (3 passes) | 9 / 9 / 9 | 0 | 9 / 9 / 9 | 0 |
| touchpad stream | 3 s (3 passes) | 9 / 9 / 9 | 0 | 9 / 9 / 9 | 0 |
| Back to top | 3 s (3 passes) | 8 / 8 / 9 | 0 | 9 / 8 / 9 | 0 |
| wheel bursts | 35 s (6 passes) | 17 / 25 / 25 / 33 / 25 / 25 | 5 | 9 x 6 | 0 |
| touchpad stream | 35 s (6 passes) | 17 / 25 / 25 / 17 / 25 / 25 | 4 | 9 x 6 | 0 |
| Back to top | 35 s (6 passes) | 17 / 9 / 25 / 8 / 17 / 9 | 2 | 8, 9, 9, 8, 8, 8 | 0 |

(At a rest of 3 s the page-side gap does not show the flip; the compositor does, next table. A rest of 35 s is a visit that left the Hero cold, Chrome having released its decoded images.)

Compositor frames (`PipelineReporter`, traced passes, 6 down-and-up cycles per kind and build, rest 3 s), frames over 20 ms inside y 2200 to 1000 (the flip and, for the fix, the whole range where the layers are back):

| pass | base: over 20 ms (worst) | fix: over 20 ms (worst) |
| --- | --- | --- |
| wheel | 7 (67 ms, with a 42 ms page frame at y 979) | 0 (9 ms) |
| touchpad | 8 (42 ms) | 0 (17 ms) |
| Back to top | 0 (17 ms; 1 of 6 flips had a 25 ms frame at y 995) | 0 (9 ms) |

Cost of compositing the layers over the part of the way up (y 2200 to 1000, the same 18 cycles per build): frames over 16.7 ms on the page: 0 in the fix and 1 in the base (the flip); compositor frames over 20 ms: 0 in the fix against the base's flip frames above. One 25 ms compositor frame at y about 830 in 18 fix cycles (a wheel cycle; not traced further), none in the others.

## What it keeps

`hero-metrics.mjs`, drawing layers (`LayerTree`, `drawsContent`) and components re-rendered by the pause flip:

| | base | fix |
| --- | --- | --- |
| drawing layers at y 1500 (reached from above) | 57 | 57 |
| drawing layers at y 3000 | 57 | 57 |
| drawing layers at y 6500 | 78 | 78 |
| drawing layers at y 1500 reached from y 3000 (the way up) | 57 | 68 |
| components re-rendered by the pause flip, down and up | 15 | 15 |

The layers are composited again only from y about 2090 down to the Hero on the way up (68 against 57 at y 1500). With the Hero covered and the page below y 1010 going down, and below y 2090 going up, the counts of the earlier fix hold.

## Stills

`?freeze=5000&seed=1&loader=skip`, nine positions (down 0, 1500, 3200, 6500, 9500, bottom; up after a 40 s rest 3000, 1500, 0), base against base and base against the fix: identical except 117 pixels (largest difference 2) at the bottom, the same 117 in both comparisons; the top after scrolling down and back up differs by at most 1 level on 0 pixels.

## Not established

The real display's 50 to 67 ms frames. The raster and upload cost does not shrink; it moves out of the flip frame. A user who turns round between y 1010 and 2090 sees the layers composited for that stretch. 60 Hz and 240 Hz displays were not measured.
