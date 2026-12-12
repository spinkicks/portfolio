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

`StudioSite.tsx`: the cover observer stays at 22% (layers hidden from y about 1000 on the way down, back at y about 1000 on the way up). A second observer on the same sentinel with a 150% margin calls `decode()` on the four plate `<img>` elements when the page crosses scrollY about 2.5 viewports going up (not going down). The request reaches the image cache that raster reads: with it the plates are decoded at y 1830 to 2100 on a worker and there is no decode at y about 1000 when the layers return.

Superseded for the layers: the layers now return at the 150% margin together with the decode (see [`hero-return.md`](hero-return.md)), because the frame that brought them back at 22% carried 74 tiles of raster and the plates' texture uploads; the decode request is unchanged.

Earlier variant (commit 175b89c, called A in the table): cover margin 150%, layers composited again from y about 2100. Same effect on the stall, but 68 drawing layers at y 1500 instead of 57.

Tried and dropped: (1) a hidden copy of the plates repainted every 15 s to keep the cache entries fresh: the page's own raster never ran for it. (2) The same `decode()` ahead of the four project images (observer with 250% margin on each): worse, four decodes on the way up instead of two, earlier, with more late frames (21 frames over 16.7 ms on the way up in two of three passes against 1 to 3 without it). Not kept.

## Early decode against early layers (3 alternating passes each, full page, 45 s rest at the bottom)

| | 150% layers (A) | 22% layers + decode() (X) |
|---|---|---|
| Hero decodes at y about 1000 | none | none |
| Hero decodes | y 1711 to 2044, 3 of 12 followed by a late frame | y 1832 to 2105, 0 of 12 |
| stalls of 50 ms or more, up | 2 (worst 108 ms) | 1 (50 ms) |
| frames over 16.7 ms, up | 9 | 6 |
| drawing layers at y 1500 | 68 | 57 |
| drawing layers at y 3000, re-renders on the pause flip | 57, 15 | 57, 15 |

## Before and after the 150% change (commit 175b89c)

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
