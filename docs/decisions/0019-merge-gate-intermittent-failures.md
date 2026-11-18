# 0019 — Merge gate: known intermittent browser failures

2026-11-14. Applies to the full local gate run before merging a branch into `main`.

Every gate step still runs, in both browsers. Firefox stays in the gate: it caught
a real regression in Batch C (`health-signaling.spec.ts`, 3/10 on the branch, 10/10
on `main`). What changes is which failures block a merge.

A browser test failure in the full gate is handled in this order:

1. Retry that test once, alone, on the same build. If it passes and the test is on
   the [known intermittent list](../dev/known-intermittent.md), record the failure
   and the retry in the branch evidence and do not investigate further. It does not block.
2. If it fails again, or the test is not on the list, run ten pairs of the
   same case on the branch and on `main`. Run the two revisions one at a
   time on the same fixture and interleave them A, B, A, B. Keep the ports,
   worker profile, Control, TURN, and browser settings the same. Record host
   load for each run. Build older revisions in scratch worktrees and never
   migrate the shared Control site from them.
3. It blocks the merge only if the branch is clearly worse than `main` in that
   paired run (for example 3/10 against 10/10). Then it is a regression and gets
   diagnosed and fixed before merge.
4. If the branch and `main` fail at similar rates, it is an existing intermittent
   failure. Add it to the list with both repeat counts, and merge.

Failures outside the browser suites (control tests, package tests, Node tests,
crash recovery, spool not draining, a stack or pilot left unhealthy) block as
before. Test budgets are never relaxed to get a pass.

Entries leave the list only when someone fixes the cause and shows at least 20
consecutive passes. Fixing an entry is separate work, scheduled on purpose, not
part of a feature batch's gate.

For renewal, use `./scripts/renewal-ab.py <branch> <main> --runs 10 --label <batch>`
and select the affected browser and case. With the same two revisions, the
matched scheduled-renewal comparison was 16/20 versus 10/20. The historical
live-stack-first comparison was 13/20 versus 13/20. Matching and interleaving
removes the fixed assignment of different infrastructure to each revision.
[Method and raw results](../renewal-gap-evidence.md)

Qualify renewal timing with `scripts/renewal-ab.py --paired-control` on the
same infrastructure. Interleave each scheduled renewal or permission-reduction
case with a duration-matched no-renewal control using the same gateway build,
native Worker, browser, Control and TURN. Record host load for both arms.
