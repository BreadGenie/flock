# 0019 — Merge gate: known intermittent browser failures

2026-11-14. Applies to the full local gate run before merging a branch into `main`.

Every gate step still runs, in both browsers. Firefox stays in the gate: it caught
a real regression in Batch C (`health-signaling.spec.ts`, 3/10 on the branch, 10/10
on `main`). What changes is which failures block a merge.

A browser test failure in the full gate is handled in this order:

1. Retry that test once, alone, on the same build. If it passes and the test is on
   the [known intermittent list](../dev/known-intermittent.md), record the failure
   and the retry in the branch evidence and do not investigate further. It does not block.
2. If it fails again, or the test is not on the list, run the same command with
   `--repeat-each=10` on the branch and on `main` (a scratch worktree for `main`;
   never migrate the shared control site from it).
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
