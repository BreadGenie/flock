# 0018 — Durable observations with fewer delivery checkpoints

2026-11-14. Amends the sampling/delivery details of 0005; preserves 0011 custody.

Native DTLS/ICE connectivity and counter observations remain at 500 ms. The
spool commits observations with SQLite FULL durability on every tick. It stages
cumulative byte observations and contiguous duration windows by immutable source
identity, then transfers them atomically into its normal deferred FIFO. The first
four checkpoints publish immediately, followed by byte checkpoints about every four seconds and duration
checkpoints about every nine seconds. Media activation temporarily publishes byte observations every 500 ms for five
seconds, without changing steady-state generation. Explicit transport state
changes publish staged observations immediately, without taking extra native reads;
close, month rotation and restart publish partial windows before their existing
zero-charge tails. No pending delivery record is rewritten or skipped.

A longer duration checkpoint carries every observation endpoint in `observations`.
Control requires matching window endpoints, strictly increasing points, each gap
at most one second, at most 32 points and at most ten seconds overall. Legacy
checkpoints without observations still have the original one-second bound.
Noncontiguous intervals are separate checkpoints. Failed setup, authority expiry,
ICE restart baselines and unobserved gaps keep their existing exclusions.

The gateway unions observed transport intervals for one Participant Connection
before staging duration; control independently retains its serialized interval
union across all generations. Cumulative octets and exact integer milliseconds
remain separate quantities. The control ledger, revisions, local Central numeric
publication and reconciliation consume exact quantities/event windows, not a
checkpoint count. Synthetic prices, sealed quantities and revision hashes do not
change. Quarantine still retains exact checkpoint bytes/digests and excludes its
cumulative prefix; coalescing gives no permission to quarantine or repair rows.

The observation table is bounded by the existing active-source limit. Source
retirement removes its staging entry; source cursors remain durable. Physical
storage and independent native custody qualification remain open follow-ups.

This trades larger authenticated checkpoint payloads for fewer ledger operations,
while preserving the native observation cadence and existing five-second live
watermark budget. A plain longer native timer was rejected: it would invalidate
bounded liveness and lose state-transition evidence. The capacity benchmark models
two byte sources plus one duration source per Participant Connection, including
startup and final partial windows in its timed delivery records. Capacity results
and qualification limits are recorded in batch-c-evidence.md.

Connection duration accumulators survive temporary zero-transport periods. A
replacement transport must continue the same cumulative high water when it uses
the same connection/month/boot source identity. Full restart uses a fresh boot.


Within a sampler pass, contiguous native transport intervals are unioned into
one Participant Connection observation, retaining the earliest eligible start,
latest observed end and exact cumulative union duration. Unobserved gaps remain
separate windows. Two transports therefore cannot double the endpoint density
for a single connection sampling pass. The native cadence remains 500 ms and
the benchmark models this post-union observation every pass.

As a defensive bound, a duration window also flushes upon reaching 32 observation
points, before the ordinary nine-second target if necessary. This preserves
every connection observation endpoint and exact millisecond totals without
relaxing control's 32-point, one-second-gap or ten-second-window bounds.
