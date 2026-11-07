# 0010 — Same-host execution shards and demand-owned representations

Development implementation, 2026-11-07. Extends 0003/0004/0007/0009 additively.
[Decision 0029](0029-gateway-media-authority.md) supersedes the native pipe
and publication gates described here.

A Media Session retains one membership, publication inventory and demand model.
Each Participant Connection reserves the healthy Home Worker hosting the most
of its Media Session's participants, including pending reservations. The
`JETBRIDGE_ROOM_WORKER_PARTICIPANT_LIMIT` startup setting hard-caps the total
reservations and live Participant Connections across all rooms on each Worker.
The owner chose 200 receivers per Worker as the production default. Workers
with capacity accept spillover and new Media Sessions in least-loaded order,
with ties broken by Worker index. The join returns `room_full` when all healthy
Workers are full. Departure and failed allocation release each reservation once.
Recovery uses the same policy and excludes dead Workers immediately. Existing
shards keep their participants and remote demand uses the existing pipes.

The earlier four-core load-host trial queued about 34 MB at 125 unbudgeted
viewers. Trials with 256 Consumers and estimated egress limits of 128–192 Mbit/s
showed no queueing in the tested runs. These measurements describe those hosts
and profiles. The owner chose the default independently of them. Receiver
count limits placements and a high configured cap can bring back unbounded
queueing, as described in [decision 0027](0027-mediasoup-fork.md).

Each Worker owns one Router and one independent protocol-2 Execution Assignment
for its portion of that Media Session. Generations remain immutable random
identities. The additive shard key scopes exclusion and takeover, while legacy
session-wide owners conflict with every shard until safely retired. A shared
opaque cohort identity binds those shards to one coordination incarnation. A
new cohort must wait for every prior-cohort shard bound plus the original
five-second margin, or qualified native stop proof. Choosing an unused shard
cannot bypass takeover fencing. Worker replacement keeps the current cohort.
 Private health advertises support before the gateway uses protocol 2.

Production defaults to available CPU cores minus one, minimum one, configurable
with JETBRIDGE_WORKERS. This leaves a core for signaling/control on this four-core
host; measurements may justify a different deployment setting. It is not an
admission or capacity promise. WebRtcServer ports are RTC_PORT plus Worker index,
validated outside TURN and the isolated fixture block. Internal UDP sockets use
RTC_MIN_PORT/RTC_MAX_PORT, default 51000–51999. Explicit programmatic fixtures
retain their one-Worker default; executable fixtures use --fixture-ports.

RoomPipes owns one bidirectional transport pair per demanded shard pair and one
publication representation per activation/destination. Several selected endpoint
Consumers share its demand references. Pending creation counts as ownership, so
last-reference release cannot close a pair underneath another pending creation.
Stale completion closes its allocations. The gateway allocates the pair directly
rather than using the library's cached pipeToRouter helper, because it must arm
both native transport gates before creating and authorizing individual streams,
retain access to their deadlines, and close the pair at zero demand. SCTP and
pipe RTX are disabled; media is same-host loopback UDP. No cross-host protocol or
wire-profile qualification is implied.

Native publication gates carry the origin authority and both execution lease
bounds. Destination endpoint Consumers are also armed with those bounds before
readiness, including their native retransmission egress. A live recipient's
transport cannot extend origin authority. Renewal refreshes representations only
after current authority/lease validation. Terminal native expiry cannot revive.

Local audio Consumers retain the warm-pool behavior. A remote deselection closes
its endpoint Consumer and releases the pipe reference; retaining that Consumer
would retain its native pipe Producer and transport after demand ended. Remote
reselection therefore performs fresh readiness with a new Consumer identity,
while the offered publication activation remains stable. Continuously selected
media on other receivers keeps its exact identities. Camera demand releases
representations the same way. Pipes never enter endpoint metering.

A native Worker death excludes its slot immediately. Replacement retirement
requires independent PID/start-time termination proof, not an error callback
alone. Only its home participants disconnect through the existing fresh-proof
recovery path; origin publications on it disappear from other receivers. The
Worker is recreated on its assigned port. Ambiguous gateway loss still requires
0007's lease expiry plus five-second margin. Missing control or stop proof keeps
replacement unavailable. No transparent producer migration or host-failure
capacity promise is made.

Health and participant diagnostics report native CPU interval/cumulative values,
peak RSS, resource counts, endpoint socket grants/drops and separately identified
pipe counts/sockets. Unavailable observations remain null. Internal pipe traffic
is not participant delivery or TURN output.

Qualification and remaining wire-profile limits are in
[batch 5 evidence](../scale-batch-5-evidence.md) and issue 25.
