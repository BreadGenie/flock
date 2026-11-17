# 0023 — Live-caption processing foundation

2026-11-17. **Partial implementation; room integration is not enabled.**
This record distinguishes implemented interfaces from the remaining design.
It does not mark Phase D live captions complete.

The AudioTap interface opens a per-Producer PlainTransport and paused Consumer,
starts one local FFmpeg decoder, then resumes native forwarding. Output is
24 kHz PCM16 mono in 100 ms frames. One decode feeds independently bounded
subscribers. Each subscription has a two-second queue; overflow detaches that
subscriber and calls its failure callback. Native setup is cancellation-safe;
producer closure stops the decoder and native transport. Close is idempotent,
waits for process termination, escalates to SIGKILL after one second, and removes
its private SDP directory. There are at most 32 concurrent taps per process.
PlainTransport follows the inspected legacy path and avoids adding an Opus
codec dependency. A loopback port is probed and released before FFmpeg binds it,
as in legacy; that small bind race remains a qualification limitation.

A future source-capture subscriber can attach to the same tap without another
decode. Tap startedAt plus per-frame sample offsets provide a shared local clock.
This interface alone does not provide durable capture, gap manifests or storage
acknowledgements. A future capture subscriber must own those contracts, and its
lifetime must be independent of the final caption subscriber.

SpeechGate uses the pinned legacy Silero model and CPU runtime, with causal
24→16 kHz VAD resampling. Only the detector is resampled. It retains 300 ms
pre-roll, sends a bounded 600 ms silence tail, finalizes on 1.2 seconds of DTX
inactivity, and caps utterances at 60 seconds. It is serialized by the tap's
bounded queue. This differs from legacy's minimum-tail hysteresis and needs
real-speech qualification before activation.

CaptionProcessor is a public ephemeral processor-attempt interface: connect,
append, commit, close, text/status callbacks and accepted sample observations.
It speaks the existing server protocol. Speech hints come from the caller;
they must be validated from authoritative room metadata before integration.
It limits socket buffering, text state, input chunk size and outstanding commits;
commit acknowledgement and handshake timeouts terminate failed attempts.
Capacity, expiry, disconnect and overload are explicit statuses. Keepalive is
sent only when health advertises support. Attempt replacement drops old audio;
there is no retry replay that could duplicate audio processing.

Proposed delivery is a dedicated ephemeral signaling event, rather than room
data: partial text is replaceable and has no replay/history guarantee. A future
room coordinator must derive speaker identity from the Producer owner's current
authority and deliver only to current, enabled caption subscribers. It must check
an explicit caption grant on every toggle, recheck on delivery, and synchronously
remove subscribers on removal, demotion/renewal restrictions and expiry. Legacy
has no host room-wide disable in its STT handler, so none is required for parity.
E2EE refusal must use authoritative fixed-session policy, never a toggle payload.
These checks and the coordinator are **not implemented** by this foundation.

Accepted sample observations are not billing. Future integration must add an
independent caption processing leg to control's ledger/revisions, checkpoint
sample counts through the existing spool, rotate month/attempt source identities,
and finish/retire them under decisions 0011/0018/0020. It must count the single
speaker stream regardless of subscriber count. Existing duration/octet units
cannot be reused for samples. No metering schema or billing behavior changes in
this commit, and the foundation must not be exposed as a billable feature yet.

The gateway currently has no public server-side processor runtime. This attempt
interface is a foundation, not a claim that scoped processing runs, pool placement
or the Phase D public processing control contract have been completed.
