# 0021 — Preserve authorized media across authority renewal

2026-11-17. Amends decision 0004's transport reconstruction contract.
[Decision 0029](0029-gateway-media-authority.md) moves deadline enforcement to
the gateway and its supervisor.
The previous renewal ended every Publication Activation and receive track even
when permissions were unchanged, interrupting otherwise healthy calls.

Scheduled and explicit `renew` consume fresh, single-use authority on the existing
Participant Connection. Successful renewal preserves permitted Publication Activations and their
transport IDs, Producer IDs and Consumer IDs. The SDK
updates ICE servers with the new TURN credentials, then restarts ICE on the same
transports. The gateway supplies fresh ICE parameters through `restartIce`; it
does not need a new WebRTC transport or DTLS association. Old TURN allocations
retain their original credential expiry; renewal never extends that expiry.

The gateway applies the new actions before extending native authority deadlines.
It closes each denied Producer (audio, screen, or camera), and closes subscriptions
if subscribe permission is removed, completing the native barrier before the
renewal acknowledgement. Camera retains the existing conservative requirement
for both publish_video and publish_screen. Allowed sources and subscriptions
continue. Control still enforces subject, endpoint, room, session/incarnation,
revocation, role policy and grant replay before consumption. An expired native
resource cannot be revived. Execution lease and origin stream gates remain in
force and continue to refresh independently.

Renewal does not invalidate the transport callback generation. Pending input
replacement retains its previous cancellation semantics; an already pending
first publication keeps its intent and is subject to the new server policy.
Permission expansion may create a previously absent direction, without replacing
an existing direction. Local tracks denied by the new policy are stopped.

Media reconstruction remains necessary for a replacement attachment, reconnect,
Worker failure, or an exhausted transport's bounded direction repair. Ordinary
credential rotation is not an activation boundary. Failure to complete renewal
remains fail closed; there is no stale-credential grace or native expiry bypass.

The pinned mediasoup-client 3.18.8 Firefox120 handler rejects ICE-server updates
unconditionally. The SDK's handler-factory adapter uses native
RTCPeerConnection.setConfiguration on that handler's existing peer connection.
This is a dependency-specific adapter, qualified by the browser renewal tests;
its `_pc` access must be rechecked when upgrading the dependency. Browsers without
native setConfiguration fail closed rather than silently retain stale TURN data.

An already in-flight native sender repair can hold the transport's serialized
operation queue. Renewal acknowledges authority after receive-side ICE refresh
without waiting for that blocked sender queue; its credential update remains
queued on the same transport and completes when the repair releases it. Deferred
errors are fenced to the same call generation and close the call. This does not
extend old TURN allocations or claim recovery of an already faulty source.
Healthy renewals await both credential refreshes normally.
The deferred send refresh waits for the complete detach/reattach repair, rather
than interleaving ICE between its two native operations. When renewal overlaps
that repair, it also restores the faulty video's native encoding-active flags
using the latest receiver demand. The previous reconstruction implicitly reset
those flags; healthy sources need no such reset.
For a selected relay path, ordinary renewal waits for a new selected local ICE
candidate generation after restart. SDP completion alone does not prove that the
new allocation has been nominated. The old path continues forwarding during the
bounded nomination wait; a failed refresh closes the call rather than silently
claiming rollover while still using the old relay allocation.

Preserved transports retain their native checkpoint identities. Each fresh grant
also registers an authenticated metering alias for new TURN allocations, which
carry that grant's new jti in their username. Without this alias the adapter
would ignore those new allocation observations. The old allocation's native
username expiry remains immutable and is not extended by the alias.

## Continuity criterion

Apply the 300 ms budget to every tracked receive gap that overlaps a renewal
window, including permission reductions. Start each window at the grant
request, or at the renewal request when no grant request is observed. End it
500 ms after the existing transports finish ICE and report a selected pair in
the connected or completed state. A gap can begin before that window or end
after it. Its full duration counts when it overlaps the window. Outside all
renewal windows, the tracked-gap budget is 1,000 ms. Record an outside-window
presentation gap separately when sender packet counters for the consumed
encoding stay flat, a lower encoding continues to send and the native trace
confirms that the same Consumer switches down and resumes. The native frame
gap must account for the presentation gap. An overlapping renewal window
always retains its 300 ms budget, even for a proven sender layer stop.

The development and test renewal fixture captures native Producer and Consumer
RTP by default. An egress-only gap over 300 ms fails anywhere in the
observation. The spec logs gaps over 150 ms with their window and source
classification. When capture is unavailable, it reports that and applies the
two browser budgets. In the paired devbox investigation, 72 of 99 observed gaps
over 300 ms began at or before SFU ingress, and the no-renewal control also
missed the absolute budget. The native trace also isolated a selective
forwarding blackout. [Stall-source evidence](../stall-source-evidence.md)
