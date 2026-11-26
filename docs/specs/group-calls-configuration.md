# Ordinary group rooms

The gateway admits up to 25 Participant Connections per room by default.
`JETBRIDGE_ROOM_PARTICIPANT_LIMIT` accepts integers from 2 to 25 and is forwarded
by `scripts/dev.sh start`. Invalid values stop startup before resources open.
The programmatic `testParticipantLimit` override remains available to fixtures.
An authenticated overflow join receives `room_full` and the configured maximum.
Admission overload can still return `room_busy`, which callers retry with jitter.

Each receiver hears up to three selected microphones (all other microphones
when three or fewer exist), requests up to 16 visible cameras by default, and
receives screenshares independently of its camera demand. Rooms of 25 or fewer
retain independent receiver selections under the default shared-stage threshold.

The previously qualified workload was local and used synthetic media. Repeat qualification on representative hosts before increasing these limits.
