# 0004 — Phase B local authority and native packet gates

Decision 0028 limits new Outbox rows to the enforcement topics. Synchronous commands keep their accepted Operation receipt. See [decision 0028](0028-control-delivery-and-usage-retention.md).

Development implementation, 2026-11-06. Extends 0003 additively. E2EE,
Datum, metering, Suite and production Atlas qualification remain outside this slice.

Participant grants remain opaque, single-use, backend-issued protocol-1 bearer
proofs. They bind project, room/session/incarnation, subject, endpoint, connection,
actions and at most 300 seconds. Fresh issuance is required for reconnect and
renewal. `renew` consumes a new grant against the existing active connection;
identity mismatch, restriction, expired old authority and reused grants reject.
This local proof profile is not the proposed endpoint-key possession/challenge
profile from the wire-security research. That profile and independent review
remain follow-up work; bearer theft is not solved here.

Actions are `publish_audio`, `publish_video`, `publish_screen`, `subscribe`.
Omission gives all four for compatibility. The gateway checks publication and
subscription operations. RTP cannot attest camera versus display provenance.
The unchanged packed SDK supplies no source assertion, so unlabeled video
conservatively requires both video and screen permission. This intentionally
limits video-only grants; a future SDK source assertion would label permission,
not cryptographically attest capture provenance.

Reconnect consumes current authorization, closes the old socket/transports and
waits for a native channel barrier before activating the new attachment. Room,
session and incarnation identities retain 0003 semantics. Connection identity
changes on replacement, remains stable across renewal. A failed allocation
leaves an intended row until reconciliation expires it; ambiguous consumption
is never retried automatically.

Moderation `POST /v1/moderation` takes `kind` (`remove_participant`, `ban_subject`,
`end_room`), `room`, optional `subject`, mandatory `operation_id`, optional
`expected_resource_version`. Backend authentication derives project scope.
`GET /v1/operations/:operation_id` reports database acceptance separately from
outbox delivery and its enforcement receipt. All commands use
`authority.operations.execute`; bans and room end persist in the same transaction
as affected intent revocations and outbox work. Bans apply to existing unused
grants as well as issuance/renewal. Remove alone allows fresh backend admission.

The gateway polls the durable outbox every second, closes targets, obtains a
native channel barrier and ACKs. Local ACK failures retry idempotently. Crash
before ACK redelivers. After a crash, absence of peers does not fabricate native
stop evidence: such rows stay pending for reconciliation/operator resolution.
Reconciliation expires intended/active database rows at authority expiry; it does
not manufacture an enforcement receipt. This is safe but not fully automatic
post-crash receipt recovery. Pending reads are bounded to 100 rows; a production
claim/partition/backoff worker and historical-row archival remain necessary.

Execution Assignment leases last 60 seconds and renew through control, normally
at 20 seconds. Request-start boottime bounds the native deadline; delayed control
responses cannot start a fresh 60 seconds. A different generation is rejected
while a prior assignment is not retired, even after lease expiry. Clean native
router close plus channel barrier permits trusted fleet retirement; unexpected
process loss does not. Retired generations cannot renew. The control fleet
bearer is trusted and private; it is not a production signed lease validator.

The mechanism below records the original design. [Decision 0029](0029-gateway-media-authority.md) supersedes its native expiry contract. [Decision 0027](0027-mediasoup-fork.md) covers Worker installation.

## Native mechanism and qualification boundary

`native/mediasoup/0001-native-deadlines.patch` targets mediasoup **3.19.19**, ISC.
`scripts/build-mediasoup.sh` applies it idempotently and source-builds the worker.
`install.sh` invokes the build. Startup verifies the built worker hash stored by
that build, preventing accidental use of an upstream unpatched binary. The
manifest records version, license, patch and binary digests. The hash file is
local build evidence, not an artifact signature or a hostile-host trust anchor.

The smallest additive channel extension appends authority/lease uint64 fields
to `SetMaxIncomingBitrateRequest`; a deadline-only message does not change
bitrate. A pinned gateway adapter writes these fields directly with FlatBuffers.
Native WebRTC transports start closed. Each RTP/RTCP ingress and egress, and SCTP
egress, checks both deadlines against Linux `CLOCK_BOOTTIME`, not a Node timer.
Native update rejects a previously armed expired transport, a past deadline or a
horizon beyond 300/60 seconds. No renewal can revive a dead transport. The local
gateway disables SCTP/data transports; other mediasoup transport types are not
exposed or qualified by this profile.

The C++ worker is a separate process. SIGSTOP of Node neither stops its clock nor
its packet checks. Linux boottime includes suspend. `/proc/uptime` gives Node the
same host time domain; the adapter subtracts 100ms conservatively. A stalled Node
cannot send fresh lease/authority updates, so the next packet at either deadline
is denied. No timer callback is needed to cease forwarding; resources are cleaned
when Node resumes. Bytes already submitted to kernel/network queues cannot be
recalled. This is a loopback UDP qualification, not a bound on arbitrary queued
TCP/TLS output, VM snapshot restore, hostile clock/host changes or live migration.

## TURN

`native/coturn/0001-rest-allocation-expiry.patch` targets pinned coturn 4.18.0
(BSD-3-Clause; existing source manifest). This dedicated REST-only profile clamps
allocation and refresh lifetimes to the authenticated username timestamp and
rejects new expired allocations even when an auth key is cached. Participant
writes for valid allocations check timestamp expiry (authentication error
responses for rejected allocations remain observable). Mobility/TCP relay are not enabled in the local
configuration. `max-allocate-lifetime=300` remains a ceiling, not the mechanism.
Renewing SFU authority does not extend old TURN credentials; clients must obtain
fresh credentials/allocation or change path. Unpatched coturn is not sufficient.

Residual: coturn uses host UTC and its native allocation timer, with second-level
rounding; already queued kernel/TCP/TLS bytes cannot be recalled. This patch does
not bind relay allocations to an SFU execution lease or deliver immediate
moderation revocation. Authority expiration is bounded locally, but comprehensive
composite owner-lease/relay fencing and clock-step/suspend/refresh fault
qualification remain follow-up gates. Do not claim production TURN enforcement.

## Atlas

`authority/fencing.ts` defines binding, retirement and coverage receipt checks.
Executable fakes require fresh nonce, exact execution binding, terminal retirement,
restart deny, network deny, and every SFU placement and relay. A partitioned fake
returns unknown; replacement remains unavailable. The fake is not an Atlas client
or a signing implementation. There is no production fence provider or remote
contact in this branch. Ordinary stop/status acknowledgements are insufficient.

The SDK is kept outside Phase B's file ownership: raw signaling clients observe
`authorityClosed.reason` and the WebSocket close reason. The existing packed SDK
still maps close code 4003 to `grant_expired`; exposing the more specific reason
and a public renewal helper in that SDK is a follow-up integration change. Action
changes at renewal close existing transports before acknowledging the new grant;
raw clients receive `authorityChanged` and must recreate transports. This avoids
retaining publications/subscriptions under reduced permissions.

## Hardening amendments (2026-11-06)

Decision 0007 supersedes the blanket post-expiry replacement refusal for the
qualified local profile. Hardening batch 1 also replaces the bitrate overload
with appended `TRANSPORT_SET_DEADLINES` / `Transport_SetDeadlinesRequest` schema
entries. Both C++ and JavaScript bindings are generated with the pinned flatc by
`build-mediasoup.sh`; existing enum/union identities remain stable. The adapter
uses the generated table constructor. Bitrate requests carry no deadline fields.
Fail-closed packet gates and terminal expiry semantics are unchanged.

The packed SDK now exposes `removed`, `banned`, `room_ended`,
`authority_expired`, `attachment_replaced`, and `replacement_unavailable` through
`AuthorizationError.code` on closure; unknown 4003 reasons use `authority_closed`.
