# 0023 — Live-caption processing

2026-11-17. Jetbridge uses an ephemeral live-speech processor for captions.
Suite owns the captions presentation and supplies the meeting title as trusted
grant metadata.

The room opens one per-Producer tap when its first authorized subscriber enables
captions. The tap consumes the Producer from its owning shard over a loopback
PlainTransport to FFmpeg. It yields 24 kHz PCM16 mono in 100 ms frames with a
start time and sample offsets. Recording can subscribe to that same tap and
own its own queue, durability and lifetime. The current captions runtime closes
the tap when its attempt ends. A capture consumer would share ownership while
attached. It would need its own storage acknowledgements and gap manifests.
There are at most 32 taps per gateway. Subscribers have two-second queues.
Transport, process, socket, timers and temporary files are disposed on
unpublish, loss of authority, last subscriber off or room end. The probed UDP
port is released before FFmpeg binds it. A bind collision fails that attempt.

The public processing interface consists of a scoped native audio source and a
cancellable attempt with text, status and sample observations. The implementation
uses the established caption server WebSocket protocol. The pinned Silero model
gates audio locally, with 300 ms pre-roll, a 600 ms tail, a 1.2 s DTX idle timeout
and a 60 s utterance limit. The server expiry is honored and quiet sessions ping
when advertised. The processor refreshes the bounded speaker-first names and title
at utterance boundaries. It selects the existing vocabulary by version.
Connection or capacity failures release resources and retry with delay and
jitter. The original audio is discarded on attempt replacement. Socket, text,
commit and native queues are bounded. Signaling drops caption text before
caption output can exhaust its shared socket buffer.

Delivery uses dedicated authenticated signaling events. Partial text is
replaceable and has no history or replay contract, so it does not use room data.
Jetbridge stamps connection, subject and display name from the Producer's owner
and qualifies item IDs by processing attempt. Recipients need current live
authority, the backend-issued `use_captions` action and an enabled toggle.
Session encryption policy is fixed at session creation and read from control
claims. Captions are refused when that policy requires E2EE. This policy check
does not implement encrypted media. Removal, demotion, expiry and renewal that
withdraws the action clear delivery eligibility. Legacy has no host room-wide
disable in the caption handler. On a replacement attachment a participant can
enable captions again.

A `caption` usage leg records exact mono PCM samples handed to the processor
WebSocket, once per stream regardless of subscriber count. It measures the local
send observation and does not assert remote inference success. The scope binds
to the speaker's control-authorized Participant Connection and Execution
Assignment. Attempt and month are distinct sources. The spool persists
cumulative observations and terminal records, uses cursor retries and retires
sources after the ledger terminal receipt. Control reports caption seconds
(samples ÷ 24,000) separately from connectivity and octets. The existing
synthetic octet tariff does not apply to caption samples.
