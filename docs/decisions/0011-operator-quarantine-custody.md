# 0011 — Operator quarantine of unprovable checkpoints

Accepted 2026-11-08; amends 0005's FIFO spool recovery contract. The operator
explicitly authorized this policy during Batch 6b.

## Context

An invalid historical window can occupy the head of a full spool indefinitely.
Even a waived checkpoint is rejected by ordinary window validation. Deleting it,
rewriting it, reconstructing usage, or automatically granting a waiver would
lose custody or bypass review.

## Decision

An operator may append a Usage Quarantine Receipt through
`POST /operator/v1/usage-quarantine`. The request carries the exact UTF-8 checkpoint
JSON string and a nonempty reason. `scripts/quarantine-checkpoint.py` submits a
reviewed file without editing the spool. No existing evidence is edited or deleted.
The receipt preserves those bytes, their SHA-256, canonical request digest,
source/boot/execution/leg/sequence identity, actual control rejection, authenticated
operator identity and reason. Only invalid windows, reversed windows, unbounded
liveness and windows outside authority qualify; forged attribution does not.

Credentials are separate `jbop_` bearer tokens. Provision a mode-0600
`.dev/data/metering-operators.json` mapping operator identity to SHA-256(token).
Keep the token separately, mode 0600; never place it in fleet/backend configuration.
There is no default operator, automatic provisioning, or automatic quarantine.
The fleet credential is explicitly refused, including if mistakenly provisioned.
Operator credentials cannot use fleet routes.

The receipt uses `operations.execute`, the Project lock, and the ordinary
checkpoint operation identity/digest. The WSGI boundary commits before returning.
An exact checkpoint retry then receives `accepted: true, disposition: quarantined,
quantity: 0`; only this committed acknowledgement allows the spool to advance.
A changed checkpoint at that identity conflicts. Operator replay additionally
requires identical original bytes, operator and reason.

Fleet delivery may use `POST /internal/v1/usage-checkpoints` to send up to 16
ordered checkpoints from one Project within the existing 16-KiB request limit.
Every checkpoint still passes through `operations.execute`. A savepoint isolates
the first rejected checkpoint; no subsequent checkpoint is attempted. The WSGI
boundary commits the accepted prefix before returning its receipts and the first
rejection. The spool acknowledges exactly that prefix. An unknown HTTP outcome
retains the exact pending payloads for ordinary idempotent delivery. Batching
does not authorize quarantine, skip a rejection, or alter charge calculation.

Quarantine has no ledger quantity, duration, commercial units, price or charged
baseline. Its cumulative high water is an exclusion floor: later cumulative
checkpoints cannot reconstruct that waived prefix into usage. Revisions and fleet
diagnostics include explicit zero-charge quarantine receipts. For a period sealed
before quarantine, subsequent views with fresh operation IDs attach newly appended receipts under
`quarantine_appendix` with the original `sealed_revision` and zero quantity.
The stored accounting snapshot (including its original `quarantine_receipts`),
quantity and revision hash remain unchanged. The appendix is explicitly outside
that hash. Replaying an old operation returns its exact original response; request
a new review operation to see later receipts. Both endpoint months of a cross-month window expose the receipt. Reviewers
must inspect this appendix as well as the sealed snapshot.

Restart-tail custody moves transactionally to a dedicated durable spool table
when the pending-record budget is full. No pending checkpoint or cursor is removed.
After acknowledgements free capacity, zero-charge restart tails append with the
next sequence and retire their deferred marker atomically. A malformed restart
tail also requires explicit operator review; it is never silently normalized.
The original historic spool remains untouched during implementation qualification.

## Consequences

A rejected checkpoint no longer requires loss of evidence to unblock delivery.
The operator API is powerful and must be restricted to the private control plane.
Existing database disaster-recovery and independent-storage qualifications remain
open; a receipt in control is independent of the gateway spool, not proof against
loss of both databases. No paid-meter enablement follows from this decision.

## Amendment: known fixed duration accumulator reset (2026-11-14)

The user authorized recovery of the Batch C retained dev head. The operator may
also quarantine `counter_reset_requires_generation` for the connection duration
accumulator deletion fixed by `cd241301a8e3ce30318202480c900de5b1580557`.
This is an explicit per-checkpoint review, never an intake exemption. Admission
requires authenticated operator identity and a nonempty reason attributing the
record to that defect, control reproducing the exact rejection under the Project
lock, the referenced allowlisted fixing commit, a duration source bound to the
checkpoint's connection, exact UTF-8 bytes and matching SHA-256, and a supplied
prior accepted high water (sequence, cumulative, window end) matching control.
The immutable receipt additionally stores that recovery evidence; ledger high
water and all prior usage remain unchanged. Missing/mismatched evidence refuses.
Operator retries must match the entire original recovery evidence as well.

The queued suffix remains untouched and delivers in FIFO order through ordinary
fleet intake. If another head under the defective identity decreases below the
preserved high water, delivery stops again. Each such row requires its own exact
export, review and explicit CLI request with the same admission conditions. No
generation is invented and no suffix is replayed out of order. Rows that meet
ordinary intake validation deliver normally. Every quarantine remains zero
charge, and its cumulative remains an exclusion floor. This deliberately waives
unprovable historical intervals rather than reconstructing or double billing
usage. No metering enablement or general counter-reset relaxation follows.

For this recovery pass `--recovery-evidence <reviewed.json>` to the quarantine
CLI; the JSON has `rejection_code`, `fixing_commit`, `payload_sha256`, and
`prior_high_water` with `sequence`, `cumulative`, `window_end`. Provision the dev
operator using the mode-0600 token/hash files above, never displaying the token.
