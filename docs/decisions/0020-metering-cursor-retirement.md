# 0020 — Retire terminal source cursors with durable identity fences

2026-11-14. Amends 0005's lifetime cursor retention, 0011's recovery custody,
and 0018's staging retirement. The cursor budget bounds live/unretired identities.
Health retains used/limit/full, and readiness still refuses a full budget.

A bounded gateway delivery sweep proposes at most 128 cursors, scanning by identity
with a wrapping continuation. Control's private, fleet-authenticated
`usage-retirement` read confirms the exact sequence is its largest ledger sequence,
with disposition `waived` and reason `unprovable_close_tail` or `gateway_restart`.
It refuses any identity with a Usage Quarantine Receipt. No receipt is inferred
from age, a transport disappearing, a locally empty queue, or a UUID looking fresh.
This also qualifies legacy cursors whose acknowledged payloads were reclaimed.

After the asynchronous confirmation, a single BEGIN IMMEDIATE / synchronous FULL
transaction rechecks the exact cursor sequence and absence from active,
restart_tails, observations (even a null staged body), deferred and pending records.
A rejected head is a pending record and therefore blocks retirement. A quarantined
source stays in cursors even after normal delivery drains its suffix. The
transaction inserts the full identity into retired_sources before deleting its
cursor. All source-entry paths (append, deferred admission, staged observation)
refuse a retired identity, including after restart. No pending payload is edited,
deleted, reordered, marked accepted or quarantined by retirement.

Identity is `(project, source_id, boot_id, execution_generation, leg_type)`.
Gateway direct sources use the native transport UUID plus UTC month, with a fresh
randomUUID boot on gateway construction; execution_generation is captured from
activated control authority, not regenerated for billing. TURN uses the native
allocation generation both in source_id and boot_id, with month rotation. These
are useful uniqueness conventions, **not a mathematical proof of non-recurrence**:
TURN log replay and caller mistakes are possible. The durable identity fence is
the proof that an old identity cannot emit again from sequence 1 locally. It is
never reclaimed merely because a process restarted. No assumption about random
collision probability substitutes for that fence.

Connection duration's connection/month source can recur after the last transport
closes. Its accumulator remains retained by 0018, but its boot identity now belongs
to one contiguous transport-presence span. On the last transport close the gateway
finishes that source and rotates the accumulator's boot UUID. Resumption retains
the cumulative counter and chronological union but emits under the fresh boot;
control's connection-wide union still excludes overlaps and the unobserved gap.
Month rotation removes the old accumulator. Expiry without a tracked transport
also releases it. This permits prompt close-tail delivery, retirement and fixture
cleanup without reopening a terminal identity. Keeping the source active until
expiry was rejected after the Central cleanup gate failed 10/10 versus main's
10/10 passes at its unchanged 30-second deadline.

Control retains its independent immutable Operation/Usage Sequence/ledger high
water. Exact retries return their saved response without new usage; changed
payloads at an old sequence conflict. A new sequence after either terminal reason
now refuses with source_closed, including in request-local batch projections.
Retirement itself writes no control state and cannot reset any high water.

Deferred promotion pauses at either the pending-record or cursor budget, retaining
the exact FIFO suffix. Neither delivery nor recovery throws solely because that
new source cannot yet obtain a cursor: they must reach the asynchronous retirement
sweep so terminal acknowledged sources can free capacity. Restart markers for
those deferred sources remain in custody. Direct new-source append still refuses
the full budget, and readiness remains false until capacity is freed.

TURN allocation sources also need a producer terminal event: a quiet source must
not stay active for the gateway lifetime. The expiry is captured from the native
log's authenticated username and never extended by connection grant renewal.
Patch 0001 clamps both allocation and cached-key refresh lifetimes to that fixed
username timestamp, and refuses client output after it. Patch 0002 assigns its
random generation once per native session and logs the same session username.
The gateway clips observations to the earlier native/connection deadline, flushes
a final known same-period counter, then calls ordinary finish after expiry even
without another log. Month-ambiguous deltas remain waived. Only after durable
staging/tail custody does it remove the live relay registry entry; acknowledgement
and all ordinary retirement guards still apply. Expired initial log records cannot
rebind, and an unexpected reused identity still fails the durable fence.

Duration expiry retains its credential handle for direct lookup; sampler work
must not scan the lifetime binding history for every live duration source.

A lost response leaves the cursor intact. A changed sequence or newly staged
observation while control responds prevents deletion. A crash before the FULL
commit leaves the cursor; a crash after it leaves the identity fence. SQLite
transaction rollback cannot expose a state with neither. Existing independent
storage and disaster recovery limitations remain; this is not physical-media
qualification or paid-meter enablement.

We chose explicit fences over eviction, higher limits, TTLs, or relying on UUIDs.
Fences contain only identities, without cumulative/sequence state, but still grow
with source history. This removes lifetime *cursor-budget* exhaustion, not lifetime
physical-storage growth. Exact permanent exclusion of arbitrary reusable names
requires retained information; disk capacity must still be operated separately.
