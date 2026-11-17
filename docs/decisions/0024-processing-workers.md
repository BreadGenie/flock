# 0024 — Processing control and live-speech workers

2026-11-17. Amends [0023](0023-live-caption-processing.md). Caption processing
runs outside the gateway. Participant grants, the SDK toggle, attributed
partials and finals, and status events retain their existing contracts.

## Control

The control app owns an immutable Processing Run identity, kind, project,
Media Session, input configuration and output references. Live speech declares
an ephemeral caption output. The gateway opens demand on the first authorized
toggle and releases it when the last subscriber leaves or loses authority.
Control admits one live speech run per session and a maximum of 32 active
runs per processing pool. Its admission checks the active session and E2EE
policy. The gateway applies participant authority continuously to both input
and output. It cuts local access immediately on cancellation.

A run moves from `queued` to `running` on claim. Each claim creates an immutable
attempt ID and ordinal and a new random credential. Control stores a hash of
the credential. A three-second worker lease renews on heartbeat independently
of the gateway's eight-second demand lease. A missed worker lease marks the
attempt `lost` and the run `retry_wait`, with backoff from 300 ms to 2 s before
the next claim. Cancellation marks the run and any running attempt
`cancelled`. Control checks current session state on claim, touch, verification
and heartbeat. Run admission and transitions serialize within the pool and
commit with their audit events. Gateway demand, attempt identity and lease
expiry fence late output even if cleanup has yet to finish.

A worker uses its pool credential only for claim and heartbeat. The gateway
uses its separate fleet credential to register, renew demand, verify and
cancel. The worker opens a dedicated WebSocket by presenting the run ID,
attempt ID and attempt credential in request headers. The gateway checks
this tuple with Control before allocating media. It accepts one connection
per attempt and mirrors the authoritative lease using a conservative local
monotonic deadline. A worker can consume the tracks announced on that
connection. There is no producer-selection method. The gateway chooses
current audio Producers from the run's Media Session. Each Producer must
still have publication authority and the room must still have an authorized
subscriber. The worker returns status, attributed-by-stream text and monotone
sample counts over the same connection. The gateway maps local stream numbers
to trusted speaker identity and stamps caption IDs with the attempt ID.
The existing subscriber backpressure policy still applies.

## Track transport and ownership

A mediasoup DirectTransport and paused Consumer expose Opus RTP from each
authorized Producer's home shard. The gateway forwards packet bytes with a
four-byte connection-local stream number. The worker acknowledges each track
when its decoder can receive packets. Cross-host access requires WSS via a
private TLS reverse proxy and HTTPS for worker calls to Control. Cleartext
is restricted to loopback. The processing listener is separate from signaling
and the worker has no signaling credential. This reuses mediasoup's native
consumer selection while avoiding an additional SRTP key exchange and callback
listener on the worker. It pays for the bounded IPC copy and exposes captions
to TCP head-of-line delay on impaired cross-host links.

There are at most 32 live taps per gateway and 32 decoders per worker.
The gateway bounds RTP packet sizes and outbound queue bytes. Both sides
terminate a backlogged attempt. Closing a track or attempt releases its
Consumer, DirectTransport, worker loopback UDP socket, decoder, VAD and caption
socket. The worker runs FFmpeg with a Linux parent-death signal and passes SDP
through a pipe so a process kill leaves neither a running decoder nor an SDP
file. The local UDP port probe and decoder bind still have a short race.
Upstream errors and session expiry use the existing independent per-speaker
retry policy inside the attempt. Worker loss starts a fresh attempt without
replaying audio.

## Metering and later kinds

The worker measures mono PCM samples handed to the caption server socket after
VAD, preserving decision 0023's billable observation. RTP time would include
silence and would change the quantity. The gateway accepts monotone sample
counts from the current stream and attempt, attributes the delta from the
speaker's current grant and submits it to the existing durable metering spool.
There is one usage leg per speaker stream and room attempt, split at UTC month
boundaries. Duplicate cumulative callbacks add zero. Subscriber count does
not enter measurement. A new attempt owns a new leg and starts with fresh
audio. The existing cursor, terminal receipt and retirement rules apply.
A hard failure can lose a final in-flight sample observation. The lost
attempt audit records the discontinuity and absent samples are not billed.

A recording run can declare scoped track inputs and managed output references
in the same immutable configuration. Its adapter can acknowledge committed
segments and record gaps before publishing a manifest. Batch transcription
can declare a committed recording as its input and a transcript as its
output, using the same lease, attempt, cancel and fenced publication contract
without a live gateway connection. Both kinds need storage durability,
retention and idempotent publish adapters. Live-speech persistence can later
share the same inference output instead of running a second inference leg.
