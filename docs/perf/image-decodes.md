# Image decodes during scroll

Measured on 2026-12-12, Chrome 158, headless with the real GPU (ANGLE D3D11), 1440x844 at DPR 2, production build, one scroll down the whole page and back up at a human pace (the repository's touchpad stream). Scripts in `tests/perf/scroll/`: `decode-trace.mjs` (records the trace and the page's frame log), `decode-sum.mjs` (every decode with its URL, scroll position, direction, thread and late frame; raster bursts), `frames-sum.mjs` (frames over 16.7 ms and stalls, down and up), `hero-metrics.mjs` (layers that draw content with the Hero covered; components re-rendered by the pause flip), `image-stills.mjs` (frozen stills before and after a long rest). Machine shared with other agents: single timings are noisy.

## What decodes during a scroll

Everything the page shows is decoded before the scroll starts (the loader and the warm-up bring in the Hero plates, the four project images, the three editorial photos). On the way down, on a first visit and on a warm profile, nothing is decoded late (no lazy image arrives during the scroll); only one decode happens, of 2 to 7 ms, at y about 3200 (Projects sheet entry): a decode with no `PaintImage` (a canvas or a generated paper-tile background), too short to matter, not changed.

On the way up, after more than 30 s away:

| image | where | decode (ms, loaded machine, traced) | cause |
|---|---|---|---|
| `/hero/d02/sky-dawn.webp`, `far-mountains.webp`, `mid-emerald-hills.webp`, `fg-emerald-ridge.webp` (1920x1080 WebP, painted 1500x844) | y 1000 (before the fix), y 1700 to 2050 (after) | 15 to 530 each, 160 to 750 total, worker thread `ThreadPoolForegroundWorker` | decoded data purged by Chrome; decoded again when the Hero returns |
| `/_next/image?url=/projects/{virgil,alta,astronom,subwoofercentral}.png&w=1920&q=90` | y 3500 to 7500 | 23 to 87 each, one at a time, background (one late frame of 17 ms in 6 runs) | same purge |

## Why

Chrome's compositor image cache (`GpuImageDecodeCache`) frees a decoded image that no raster task has used for 30 s (a purge every 30 s of entries older than 30 s). Proved by changing only the time spent away: a pass that turns round at y 3000 or 6500 after 25 s decodes nothing on the way back; a turn at y 3000 after a 45 s rest decodes the four plates and the Projects images again. It is independent of `visibility: hidden`: with the Hero layers forced visible (`[data-hero-covered] [data-hero-layer]{visibility:visible !important}`) the plates are decoded again just the same, at y 1800 to 1930 instead of 1000.

What the Hero cover rule changed is when the decode becomes urgent. With the layers hidden until y 1013 the four decodes started when the Hero returned to compositing, inside the commit that showed it: one commit waited on them (gaps of 125 to 250 ms in traced runs at y 972 to 1012; the 58 to 67 ms stall of the untraced run). Without the rule, tiles entered the compositor's raster range about a viewport earlier and the decode ran off the critical path.

Not the cause: `key` remounts, `srcset` switches (the plates are `unoptimized`, one URL), `content-visibility` (not used), canvas redraws.

## Fix

`StudioSite.tsx`: the cover observer's root margin goes from 22% to 150% (`HERO_COVER_MARGIN_PCT`), so the Hero layers return to compositing at scrollY about 2.5 viewports instead of 1.2. The decode now runs while the visitor still has about a screen and a half to scroll. The layers are hidden below that, so drawing layers with the Hero covered (y 3000: 57, y 6500: 78) and the re-renders on the pause flip (15 components, one commit) are unchanged.

Tried and dropped: keeping the plates' cache entries alive with a hidden 1 px (and then full-viewport) copy of the same images repainted every 15 s. The page's own raster never ran for it (no raster task in 70 s of rest; why was not established), the plates were still decoded on return, so it was removed.

## Before and after

Three alternating pairs, each a fresh-profile pass and then a warm-profile pass on the same profile (6 passes per build, `decode-trace.mjs` with the timeline and cc categories). Frame counts come from the traced runs, so they are inflated by the tracing in both builds.

| | before (6 passes) | after (6 passes) |
|---|---|---|
| Hero plate decodes at the Hero's return (4 each) | in 5 of 6 passes, at y 985 to 1012, all 20 decodes followed by a late frame (gaps 125, 900, 183, 250, 350 ms) | in 5 of 6 passes, at y 1710 to 2054; 3 of 20 followed by a late frame (17 to 33 ms) |
| stalls of 50 ms or more on the way up | 10 | 2 (50 and 175 ms) |
| frames over 16.7 ms on the way up | 62 | 23 |
| frames over 16.7 ms on the way down | 80 | 98 (not related to the change; same code) |
| stalls of 50 ms or more on the way down | 10 | 10 |
| decode time during the scroll, down / up (total of 6) | 18 ms / 1795 ms | 20 ms / 1407 ms |

The decodes are still there; they moved off the critical path. One pass of each build (the quick warm pass) was fast enough to stay inside the 30 s and decoded nothing.
