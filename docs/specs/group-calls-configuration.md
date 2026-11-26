# Ordinary group rooms

The gateway admits up to 250 Participant Connections per room by default.
`JETBRIDGE_ROOM_PARTICIPANT_LIMIT` accepts integers from 2 to 250 and is forwarded
by `scripts/dev.sh start`. Invalid values stop startup before resources open.
The programmatic `testParticipantLimit` override remains available to fixtures.
An authenticated overflow join receives `room_full` and the configured maximum.
Admission overload can still return `room_busy`, which callers retry with jitter.

`JETBRIDGE_ROOM_WORKER_PARTICIPANT_LIMIT` defaults to 200 reservations and live
connections per Worker. A room can use multiple Workers, with demand-owned
pipes carrying media between them. With the default Worker limit, a deployment
needs capacity on at least two healthy Workers to admit all 250 participants.

Each receiver hears up to three selected microphones (all other microphones
when three or fewer exist), requests up to 16 visible cameras by default, and
receives screenshares independently of its camera demand. Rooms of 25 or fewer
retain independent receiver selections under the default shared-stage threshold.
Audio selection uses the current room size to apply the ordinary cadence through
25 participants.

The managed TURN defaults budget 12 allocations per credential and 3,000 total.
The default UDP relay range is 26000–29008. A smaller configured range can reduce
the concurrent relay allocation budget.
