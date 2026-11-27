# Ordinary group rooms

The gateway admits up to 1,000 Participant Connections per room by default.
`JETBRIDGE_ROOM_PARTICIPANT_LIMIT` accepts integers from 2 to 1,000 and is forwarded
by `scripts/dev.sh start`. Invalid values stop startup before resources open.
The programmatic `testParticipantLimit` override remains available to fixtures.
An authenticated overflow join receives `room_full`. The room-capacity error
includes the configured maximum.
Admission overload can still return `room_busy`, which callers retry with jitter.

`JETBRIDGE_ROOM_WORKER_PARTICIPANT_LIMIT` defaults to 200 reservations and live
connections per Worker. A room can use multiple Workers, with demand-owned
pipes carrying media between them. With the default Worker limit, a deployment
needs capacity on at least five healthy Workers to admit all 1,000 participants.

[ADR 0032](../adr/0032-load-aware-worker-placement.md) extends
[ADR 0010](../adr/0010-same-host-execution-shards.md). A new room starts on the
healthy Worker below its participant cap with the fewest active video Consumers,
including pipe Consumers. Participant count breaks ties. Subsequent joins stay on
the room's eligible home unless it is busy. They then prefer the eligible
non-busy Worker already hosting a Router for the room with the least video load,
or open a Router on the least-loaded eligible non-busy Worker. If every eligible
Worker is busy, joins prefer the existing home and use participant counts when
opening a Router. Existing connections stay on their assigned Workers.

`JETBRIDGE_WORKER_BUSY_CPU_PERCENT` defaults to 70 and accepts numbers greater
than 0 and at most 100. The gateway samples each Worker's resource usage every
250 ms and smooths its CPU rate as a percentage of one core. A Worker becomes
busy above the threshold and recovers below 90% of that threshold (63% of one
core at the default). `scripts/dev.sh start` forwards the setting.

Each receiver hears up to three selected microphones (all other microphones
when three or fewer exist), requests up to 16 visible cameras by default, and
receives screenshares independently of its camera demand. Rooms of 25 or fewer
retain independent receiver selections under the default shared-stage threshold.
Audio selection uses the current room size to apply the ordinary cadence through
25 participants.

The managed TURN defaults budget 12 allocations per credential and 12,000 total.
The default UDP relay range is 20000–32000, below Linux’s default ephemeral
range starting at 32768. A smaller configured range can reduce
the concurrent relay allocation budget.
