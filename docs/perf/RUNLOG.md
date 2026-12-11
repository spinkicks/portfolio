# Run log

Where the run stands. The orchestrator keeps this current; proofs for each task are in [`proofs/`](proofs/), held items in `held/`.

"Verified" means a second agent re-ran the checks from a clean checkout and tried to break the work.

## Phase 0

| Task | State | Commits | Verified |
| --- | --- | --- | --- |
| P0-01 docs correction | Done, pushed | `f85d7bd` | Checks re-run by the orchestrator |
| P0-02 test server, lock, gates | Done, pushed | `4c9c6cf` | Pass with follow-ups |
| P0-02 lock hardening | Round 3 (redesign, ruling O12) committed on `perf/lane-0-lock` as `90ea812`, not merged: the lock is a listening socket on a loopback port, crash cleanup is a Windows job object, and no process is ever stopped by an ID read from a file or a listing. Under verification (round 3) | `c59b12c`, `31972eb` | Round 1 FAILED (two kill-safety defects under PID reuse). Round 2 FAILED (a kill during the tree walk can hit a reused PID; a suspended waiter blocks everyone; waiting started 62 PowerShell processes a minute) |
| P0-03 frame registry | Done, pushed | `2df8ec2`, `351322e`, `a628a86` (merge `57691c1`) | Pass with follow-ups (twice) |
| P0-05 test switches | Done, pushed | `b9af5c3`, `6b07853` | Pass with follow-ups |
| P0-05 follow-up 2 | Committed on `perf/lane-0-hooks`, not merged. Two size budgets missed (worker files 4,318 B over, first download +156 B); ruling waits for the verifier's per-visitor figures | `5be422f` | The verifier ended without a report; asked again |
| P0-04 diagnostics overlay | Done, pushed | `d996929` (merge `1df1db2`) | Pass with follow-ups |
| P0-03 follow-up 2 and P0-04 follow-ups (items 1 to 3 and 9 below) | Committed on `perf/lane-0-registry-2`, not merged | `6297495`, `ba6d913` | In progress |
| P0-06 benchmark harness | Partly done on `perf/lane-0-harness`, not merged. The harness exists and its power-restore check passes, but no timing run was accepted: the machine was never quiet (13 to 44% background CPU against a 10% limit). Calibration, the noise floor and four self-test checks are held in `held/P0-06.md`. A crash-proof power restore is being added | `565447c` | Code review: NOT YET TRUSTWORTHY for frame metrics and comparisons (power handling mostly sound). Required fixes sent back |
| P0-09 static guards | Done, pushed | `39d45d4` (merge `f35ce0d`) | Pass with follow-ups |
| P0-09 follow-up (ruling O11) | Committed on `perf/lane-0-guards`, not merged. A second commit scoping Tailwind to application sources is in progress | `6b0c628` | In progress |
| P0-07 visual baselines | Waits for P0-06 | | |
| P0-08 structural tests | Waits for P0-06 | | |
| P0-10 baseline report | Waits for all of the above | | |
| P0-11 CI wiring | Waits for P0-10 | | |

## Order of work from here

Measurement needs the machine to itself, so the rest of Phase 0 runs mostly one task at a time:

1. Finish and merge what is in flight (test switches, registry and overlay fixes, guards follow-up, lock redesign).
2. Quiet window: P0-06 calibration, noise floor and self-test, alone. Then its independent verification, alone.
3. P0-07 visual baselines and P0-08 structural tests.
4. P0-10 baseline report, alone (8 to 12 hours).
5. P0-11 CI wiring.

After every agent report the orchestrator reads the processor cap with `powercfg` and confirms it is 100% on AC and on battery.

## Findings so far

- **Cold start-up gap.** 2.1 to 2.4 s with no particle frames on a cold load (item 4 below).
- **The monolith shows about 90 presented frames per second on the 120 Hz display.** Most likely not jank: the koi pond and the terrarium each draw at about 60 Hz by a deliberate cap, and two such streams out of phase give that figure. To be settled by per-producer measurement (P0-06 ruling M1).
- **Tailwind scans `tests/`, `docs/` and `eslint-rules/`.** Class-like text there can change the shipped CSS or break the build. Being fixed in the P0-09 lane.
- **The bundler publishes the raw worker sources** as `static/media` files (9 files, about 287 KB). No speed cost; listed for the owner in P6-03.
- **Two hot-path layout reads had no owning task**; assigned to P1-16 and P1-18.

## Open follow-ups

These must close before Phase 0 ends.

1. **Registry, worker start-up.** Under `?perf` each worker loads its registry chunk with a blocking `importScripts` (`core/perfWorker.ts`, the `import("./perfWorkerApi")` call), so worker start-up time includes the chunk fetch, and a request that never answers stalls the worker. Fix: load it only after the worker's own start-up has finished and its ready message is out. In progress, stacked on the P0-04 commit because both touch `core/perf*.ts`.
2. **Registry, hung request.** If the main-thread registry chunk request hangs instead of failing, `__perf.ready` never settles and the event queue fills to its cap (`core/perfProbe.ts`). Add a timeout. Same task as item 1.
3. **Registry, minor.** A tick that straddles `reset()` keeps one tick and its cost. Same task.
4. **Cold start-up gap (first performance finding).** On a cold load the particle worker shows 2.1 to 2.4 s with no frames (48 to 66 ms when warm). The implementer's trace shows the GPU process in one long flush while the koi worker links its first shader and the terrarium and main thread create contexts. Not caused by the registry. Being confirmed by a verifier; P0-10 measures it properly and the loader tasks (P3-01 to P3-06) and Phase 1 own the fix.
5. **Guards.** Ruling O11: budget headroom drops from 5% to the larger of 1,024 B or 0.5%; raises need a recorded reason; the hot-path rule must follow calls (it misses 14 real hot-path reads in 8 files and its 2 current findings are false); the CSS patterns must cover Tailwind and shorthand forms. In progress.
6. **After the hardened lock merges.** Remove landed scripts from `tests/perf/pending-scripts.json` (`test:unit`, `perf:budget`, the `perf:*` scripts), and regenerate the lint and CSS baselines after each lane merge with `node eslint-rules/collect-baseline.mjs`.
7. **Lock.** Every checkout still runs the first lock (`4c9c6cf`): it never stops any process, has a rare takeover race between two holders, does not serve waiters in arrival order, and leaves processes behind after a hard kill. Round 3 replaces it. Until then, benchmarks that need a quiet machine run alone.
9. **Overlay.** From its verification: a synchronous clipboard failure is uncaught; a 150 ms stall is nearly invisible in the panel; loops that run only during input read as jank; the "over" zone wording is sometimes inverted; the first updates after load cost 14 to 19 ms; phone landscape gets small buttons; the listener count varies between loads (a registry counting issue). In progress with item 1.
10. **Benchmark harness (P0-06).** Review rulings M1 to M7, to be written into `MEASUREMENT.md` by the harness lane: smoothness per producer, never one page-wide frame count; frame cost per thread and per frame plus GPU time; comparisons refused when conditions differ; commits compared interleaved in one session; a sentinel workload as the quiet-machine gate; browsers launched without Playwright's rendering-related defaults; browser version recorded and cross-version comparisons refused.
8. **`CONVENTIONS.md`.** Add the names from P0-09 and the hardened lock when they merge.

## Checkouts

All beside the repository, under `portfolio-worktrees/`. Local lane branches are not pushed.

| Folder | Branch | Use |
| --- | --- | --- |
| (repository) | `perf/studio-v3` | Integration only: merges and documentation |
| `wt-a` | `perf/lane-0-registry-2` | P0-03 follow-up 2 (branch `perf/lane-0-overlay` holds P0-04) |
| `wt-b` | `perf/lane-0-harness` | P0-06 |
| `wt-c` | `perf/lane-0-guards` | P0-09 |
| `lane-0-lock` | `perf/lane-0-lock` | Lock hardening |
| `verify-2` | detached (branch `perf/lane-0-hooks` holds P0-05 follow-up 2) | Verification (P0-09 follow-up) |
| `verify` | detached | Verification (P0-05 follow-up 2) |
| `verify-3` | detached | Verification (registry and overlay follow-ups) |
| `verify-4` | detached | Verification (lock round 3) |
