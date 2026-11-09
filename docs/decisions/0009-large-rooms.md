# 0009 — Large rooms use bounded receiver demand and distributed execution

Status: proposed, 2026-11-06. Target: about 1000 Participant Connections in one
Room. This is a design and measurement slice, not permission to remove the
production two-peer cap or a capacity qualification. Preserve decisions
0003–0008. This proposes replacing only the smaller qualification envelope and
single-Worker session placement in docs/spec.md; its production safety, regional
placement and release gates remain prerequisites. Measurements and their limits are in [the evidence](../scale-baseline-evidence.md).

## Workload and alternatives

Use bounded audio selection and visible-camera demand before adding Workers.
An all-to-all room multiplies publisher and receiver costs; sharding alone does
not fix that. A single broadcast mixer would simplify receivers but changes
E2EE, processing authority and audio semantics; do not introduce one implicitly.

Proposed qualification workload (all quantities here are **design assumptions,
not measurements**): 1000 connected participants, 8 concurrent microphone
publishers, 25 concurrent camera publishers, at most 25 visible remote cameras
per receiver including personal pins, one eager screenshare, one recorder.
Qualify a second case with 1000 open microphones and sparse speech; detection
cost follows open publishers even when forwarding is bounded. Audio/video
publishers are not necessarily the same connections. Also qualify receive-only
participants with no publications and TURN-only participants separately.

A planning estimate at 4 selected 40 kbit/s audio streams, 25 selected 150 kbit/s
camera layers and one 1 Mbit/s screen is 4.91 Mbit/s per receiver, 4.91 Gbit/s
for 1000 receivers before protocol overhead, RTX, pipes and reserve. These are
illustrative bitrate assumptions, **not measured bandwidth**. Full-resolution
pins can dominate this estimate. No host count or peers-per-Worker default is
justified by the silence-RTP baseline.

## Deep modules and ownership

Keep durable policy, membership intent, grants, moderation Operations/outbox,
Execution Assignments and usage truth in the 0003 control app. Node owns
signaling and media execution. SDK core owns lifecycle; React/Vue are adapters.

- **Room Execution** is a deep module in gateway/controller. Its interface is
  `admit(proof)`, `subscribe(connection, demandRevision)`, `apply(operation)` and
  `snapshot(cursor)`. Results include committed identities and explicit pending,
  denied or replacement-unavailable outcomes. Placement, Router inventories,
  pipe reference counts, readiness rollback and terminal cleanup stay inside.
  Tests cross this interface with real media; internal placement adapters vary
  between single-host Workers and remote hosts. Avoid a public Router API.
- **Receiver Demand** is a deep module with `replace(connection, revision,
  selection)` and an immutable expected-media projection. It owns visible-camera
  bounds, pin/recorder precedence, audio selection, layer aggregation and all
  transitions. It cannot confer publication authority. Transport stats and SDK
  health consume its projection, rather than guessing expectation from presence.
- **Room Projection** has `snapshot(cursor?)` and ordered changes. It owns
  participant-list deltas, shared conversational ranking and gap recovery.
  Presentation policy stays in browser/recorder; no server viewport state for
  every personal pin combination. Stable slots follow Meet #1080/#1082.

These seams concentrate lifecycle knowledge and let a failed-worker test exercise
admission, demand, cleanup and receipts together. Do not add pass-through public
managers for every mediasoup method. Existing ownership schemas change additively;
new multi-assignment protocols must negotiate capability before use.

## One room across Workers, then hosts

Each Participant Connection has one home Worker and its WebRTC transports,
Producers and endpoint Consumers live there. A Worker owns a Router for its
portion of the Media Session, not a separate conversation identity. Keep an
origin publication identity stable across remote representations; never authorize
by a caller-supplied Router or pipe Producer id. Source replacement has a fresh
activation identity and fences outstanding demand/readiness callbacks.

Within one host use `router.pipeToRouter` between **different Workers**, with
`keepId: true`, SCTP disabled, reference-counted per source/destination pair.
The source side owns pipe Consumer lifetime; destination owns its pipe Producer
and endpoint Consumers. One pair can carry several publications; close the pair
only after its final representation/reference closes. Serialize creation and
release against source closure; stale completion closes newly allocated objects.
No Worker per participant, no room-wide mesh of redundant source copies.

Across hosts use explicitly paired PipeTransports: each gateway allocates its
local half and exchanges authenticated, generation-bound tuple/SRTP/RTP
parameters over fleet control. Connect both halves, create source pipe Consumer,
then destination Producer from returned RTP parameters; acknowledge readiness
before endpoint Consumers resume. Remote `pipeToRouter` with an in-process Router
object is not a distributed protocol. Encrypt cross-host media with SRTP; pin
permitted addresses and execution identities, rotate on replacement. RTX and
loss recovery must be qualified on the pipe path; a pipe can carry all source
encodings, so account for that cost. Start with direct origin-to-demanded-shard
paths. A relay tree is a later measured optimization, not an implicit extra hop.

Reference: [mediasoup pipe transport documentation](https://mediasoup.org/documentation/v3/mediasoup/api/),
checked against installed 3.19.19 `Router.js`/`PipeTransport.js`. Only same-host
`pipeToRouter` accepts Router objects; PipeTransports support separate hosts.
The pinned native patch currently gates **WebRtcTransport only**. Plain/pipe
transports are not a safe extension of 0004: add native fail-closed pipe gates
before enabling distributed execution. A Node timer is insufficient.

## Active-speaker audio and receive health

Propose forwarding up to **4 remote speakers per receiver**; a sender excludes
itself and can use the next ranked candidate. Observe open microphone levels on
the home Router, send bounded level summaries to a versioned room selector,
and pipe only selected sources to shards that need them. Observers must see
unforwarded sources so new speakers can enter. Never pipe every microphone merely
to centralize observation. A coordinator failure freezes selection only within
its authority; it cannot extend Worker leases.

Initial policy to qualify: 200ms level windows, a challenger at least 6dB above
the weakest selected speaker for 300ms, minimum 1s residence and 800ms silence
hangover. These are **proposed tuning values**, not measured thresholds. VAD,
noise and rapid interruptions require intelligibility tests; do not rank muted
or unauthorized publications. A moderator's explicit featured speaker occupies
one slot only if allowed; define its product semantics before shipping.

Receiver Demand emits `(publication activation, selection revision, reason,
expected state)` where state is `selected`, `policy-paused`, `source-paused`,
`pending` or `closed`. On deselection mark policy-paused before pausing/closing
Consumer and cancel its B/C receive-health repair timer. Presence or a live
Producer is not expectation of forwarding. On reselection use paused-start
readiness, then a fresh stats baseline and startup budget after resume ack.
Only selected, ready media contributes to stall windows. Reject old stats,
repair completions and readiness acks by activation/revision. Reset packet,
energy and video-decode baselines after switch. Audio silence must not itself
trigger a stall; retain the batch B activity signal. Inject one receiver-only
blackhole while other receivers retain the same selected source, and separately
prove deselection causes no repair. Publisher outbound health remains independent
of whether anyone selected that publisher.

## Video, pins, recording and screens

Core accepts a complete versioned visible-camera selection with requested
spatial/temporal layers. A higher revision replaces the previous selection;
stale updates are ignored, bounds validated, hidden camera Consumers removed.
Bounded shared ranking determines defaults; personal pins override presentation
within the same budget. Exclude self from remote demand. Recorder has explicit
scoped demand for its Shared Stage, no hidden all-camera subscription.

Aggregate maximum **requested**, not currently received, layer across all live
endpoint and recorder demand including remote shards. One source/destination
pipe reference represents many Consumers and must not multiply publisher demand.
Immediate upshift, fresh keyframe and 3s downshift hysteresis follow Meet #1107.
Retain a tiny always-on base layer at the publisher even with zero camera demand;
no hidden endpoint Consumer is needed for that layer. Serialize sender updates,
refresh demand after publish/reconnect, verify actual RTCRtpSender encodings
rather than trusting cached library state, and restore full quality if optional
layer control fails. Version demand by source
activation and reject delayed caps. Unknown preferences bootstrap at the highest
negotiated layer to avoid self-locking at low quality. Suppression is opt-in for
qualified simulcast only. VP8 simulcast is the first qualification profile; SVC
requires codec/scalability-mode dependency-aware tests before suppression, and
unsupported Safari/Firefox profiles fall back to normal publication rather than
claiming sender-layer control. Bound refresh/keyframe requests during mass pins.

Screens remain eager and outside camera visibility selection, subject to explicit
publish/subscribe authority. Proposed one concurrent screenshare; screen/audio
pair lifecycle is fenced together. Preserve content detail via a separate bitrate
budget; specify measured text legibility/fps requirements before admission of
multiple screens. Recorder readiness requires audio progression, decoded selected
video and a committed layout frame; it reports explicit gaps after interruption.

## Admission, moderation and signaling

Replace global admission serialization with per-Room intent serialization and
bounded control concurrency. Before media allocation, atomically consume grant,
reserve capacity and bind Participant Connection to home execution generation.
Recheck after asynchronous placement. Join storms get typed overload/retry-after,
not an unbounded queue; unused consumed proofs and failed reservations release
idempotently. Current 10s join auth timeout needs measured queue-aware handling.
Measure grant/consume/activate/lease DB latency, project-lock contention and
control-app CPU/RAM, not just Worker CPU. Participant renewal must be jittered
without extending five-minute authority; batch transport updates safely within
the sixty-second lease horizon, backpressure before expiry.

Initial roster snapshot is paginated/cursor-bound, followed by bounded ordered
add/update/remove deltas. Joining must not broadcast a full list to every peer.
A cursor gap triggers a new snapshot plus buffered deltas; never apply an old
snapshot over newer presence. Slow sockets have bounded byte/age queues and
explicit resync/disconnect. Coalesce levels/ranking; do not broadcast all levels
per packet. Shared state fan-out is linear per change; 1000 joins still requires
bounded aggregate fan-out. Measure serialization bytes, event-loop delay and WS
queue high water. Moderation is durable policy plus per-assignment delivery;
aggregate enforced receipt only after every affected native execution barrier.
Unreachable assignment means pending/unknown, not successful removal.

## Authority, metering and failure domains

0004/0007 hold **per Worker**: every endpoint transport has participant authority
and its owning execution lease, conservative native request-start deadlines,
terminal expiry and no late revival. Extend assignments to several active shards
with an explicit shard key; current one-owner lease schema cannot be reused as
if every Worker were the same execution. A generation includes host/boot/Worker
identity. Pipes need both source-publication authority and both execution lease
bounds; multiplexed transport deadlines alone cannot cover per-publication
revocation. Gate individual pipe streams and endpoint egress natively. Renewals
never outrun the minimum relevant bound. Local expiry-plus-5s takeover in 0007
is not permission for unqualified cross-host clock skew or snapshot restore:
require Atlas-qualified fencing/clock profile or replacement stays unavailable.

0005/0006 endpoint meter identities remain per home Worker, boot, execution,
Participant Connection and path. Pipe traffic is separately labeled internal
fleet traffic, never added to participant delivery or TURN output. Migration
starts a new meter generation with conservative baseline and waived uncertain
tails; never combine counters across Workers. Control stores checkpoint/spool
manifests for every shard; retirement/seal needs all sources or an explicit waiver.
Measure spool volume and DB write amplification; stale telemetry is not zero.

A Worker death interrupts its home connections and publications; remote Consumers
of those publications close or show unavailable, while unaffected sources and
home Workers continue. A host death removes all its Workers and pipe halves.
The current process-wide `worker died -> exit` must become per-execution cleanup.
No transparent producer migration: clients obtain fresh authority and republish.
Restore only after stop proof or qualified deadline expiry; fence old pipe media,
old callbacks and stale roster events. Reserve enough capacity for the largest
admitted host failure, or reject replacements explicitly. Coordinator loss uses
fresh snapshot/version and fenced leadership; it does not reset authority.
Recorder loss interrupts recording, not human media. Test SIGKILL of one Worker,
one gateway and an entire host plus partition/late renewal independently.

## SDK, React and Vue interface

Extend one core MeetingSession with `setReceiverDemand(revision, selection)`,
`setPins(ids)` and immutable snapshots of selection reasons, active speakers,
shared ranking version, subscription pending/paused/ready state, current requested
and delivered layer, capacity rejection and retry guidance. The SDK negotiates
capabilities and keeps activation/revision fencing inside its implementation.
Expose paged participant iteration/deltas so UI need not rerender a full roster
on level changes. Bindings adapt the same core snapshot/subscription seam; no
second authority, detector or transport implementation. Virtualize rosters and
large grids. Recorder uses the same selection semantics with scoped credentials;
application moderation credentials remain backend-only.

## Open decisions and exclusions

Confirm with the user: room concurrency; 1000 open mics versus 8 admitted speakers;
maximum publishers and camera slots including pins/recorder; forwarded audio count
and interruption semantics; resolution/fps/bitrate, devices and browser versions;
screen concurrency/detail; recorder layout/raw-track requirements; acceptable
join/media startup, switch and failure recovery latency/loss; sustained hold and
failure reserve; hosting topology/NIC/region/TURN fraction and processor budget;
moderator/pinned-speaker behavior; overload UX; E2EE compatibility and clock/fencing
profile. Proposed thresholds throughout this ADR remain assumptions until confirmed.

Out of scope: full implementation, production cap removal, a 1000-browser quality
claim, paid meter qualification, Suite changes, new mixer/transcoder, raw all-track
recording, new E2EE design, live VM migration, seamless failover, deployment/SLA.
The local/remote native probe is not a substitute for independent generators and
real selected-camera decode tests. Meet's six-peer correctness and failed larger
runs are precedent for test design, not Jetbridge capacity evidence.

Read-only references: Suite worktree `1c667e8f4`,
`suite/meet/docs/capacity/multi-router-qualification.md`, sharding ADR 0014;
`origin/develop: suite/meet/sfu-server/src/mediasoup/CameraLayerDemand.ts` (#1107,
5848cf749), `suite/meet/docs/adr/0011-project-the-recorded-shared-stage.md`
(#1080 5ec282752, #1082 25c74348f). No Suite files were modified.

## Workload decisions (user, 2026-11-06)

Confirmed by the user; these replace the corresponding assumptions above.

- **Microphones:** anyone may unmute; the SFU forwards only the **3 loudest** active speakers to each receiver, with switching hysteresis.
- **Cameras:** up to **49 cameras on** at once; each receiver sees up to **25**, plus pins and the recorder.
- **Camera quality:** match Meet: capture **720p at 30 fps** on desktop (640×360 at 24 fps on mobile), three simulcast layers at about 120 kbps (¼ scale), 500 kbps (½ scale) and 1.8 Mbps (full). Meet reference: `origin/develop` `frontend/src/apps/meet/composables/useMediaControls.ts` `getCameraVideoConstraints`, `utils/media/encodings.ts`. The user's 1080p rule ("1080p if Meet does it, otherwise 720p") resolves to 720p because Meet's cameras are 720p.
- **Screenshares:** **multiple concurrent screenshares** are allowed. Each is an additional video source of its participant, handled like a camera by receiver demand (visible/pinned), as in Meet. Screens use Meet's settings: up to **1080p at 10–20 fps**, about 4 Mbps, one high-detail layer.
- **Latency:** join under 3 s, active-speaker switch under 1 s, media recovery under 10 s.
- **Browsers:** current Chromium, Firefox and Safari, desktop first.
- **Deployment:** one region, one 1000-participant room at a time to start.

## Visible-camera cap revised (user, 2026-11-09)

Scale batch 6 measured about 8.1 Mbit/s per receiver for the original shape (25 visible thumbnails, a pin and two screenshares), about 8 Gbit/s at 1000 receivers against a measured media-host ceiling of about 5.6–6.8 Gbit/s (TCP), with every Worker near one core from 250 participants. The user reduced the default to **16 visible cameras per receiver**, plus pins and the recorder; screenshares are unchanged. The user also asked to evaluate Meet's shared stage as a model for large rooms, so that most receivers watch the same server-chosen set instead of independent selections.
