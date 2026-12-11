# <ID> — <Title>

| | |
| --- | --- |
| Phase | <0–6> |
| Depends on | <task IDs, or "none"> |
| Visual class | <A pixel-identical / B indistinguishable / C approved change / none (no rendering change)> |
| Touches | <every file or folder this task edits or creates> |
| Must not touch | <files owned by tasks that may run at the same time> |

## Why

<The problem in two to five sentences, with the evidence: file and line as of the commit named, and the audit report it came from. State whether the evidence is measured or read from code.>

## Change

<What to build, concretely enough that an agent who has never seen the repo can do it without asking: the mechanism, the files, the names of new modules and exports, and how the change connects to existing code. Use numbered steps where order matters.>

## Out of scope

<What this task must leave alone, and which later task picks it up.>

## Acceptance checks

<Checks specific to this task, each a command or a test with its expected result. The standard gates below always apply and are not repeated.>

## Proof to record

<What goes into `docs/perf/proofs/<ID>.md`: the before and after numbers per profile and anchor, the visual identity result, and for Phase 4 the floor proof.>

## Risks and traps

<Known ways this goes wrong in this codebase, and how to tell.>

---

Standard gates for every task (see the master plan, Section 6): `npm run typecheck`, `npm run lint`, `npm run build` then delete `.next`, the structural tests, the visual identity check for the declared class, and the benchmark delta on the affected anchors. Commit as `<ID>: <summary>` on `perf/studio-v3` and push.
