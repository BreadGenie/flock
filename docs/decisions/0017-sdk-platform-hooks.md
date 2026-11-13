# 0017 — Application-owned pre-join, processing and scheduling

Jetbridge supplies three small interfaces. Suite owns scheduling, pre-join UI,
effects and noise suppression. The approved test seams are packed packages,
authenticated gateway/control requests, local HTTP receivers and real browsers.

`Call.preview(source, deviceId?)`, `devices()` and `releasePreview()` own capture
before admission. `publish` transfers the exact live preview track into the
existing sender. Preview replacement acquires before releasing the old device.
`deviceStorage` is an optional application adapter (`get`/`set`); default is no
persistence. Missing remembered devices select the default input. MeetingSession
exposes the same actions and local tracks through React/Vue snapshots. Their UI
packages supply a borrowed `Preview` renderer, leaving the flow to applications.
Leave and framework disposal release capture, including cancelled acquisition.

`setProcessor(source, processor | undefined)` accepts an application adapter from
`(raw, context)` to `{track, dispose?}`. This uses standard MediaStreamTrack output:
canvas capture and Web Audio graphs can supply application-owned adapters,
without requiring browser-specific encoded or raw insertable stream support.
The SDK owns raw/output track lifetime; the adapter owns its graph and releases
it in dispose. Adapters must return a live same-kind track and report runtime failure through `context.onError(cause)`. Natural output
termination also triggers fallback. Runtime failure detaches the adapter; the
application may reattach once its graph is healthy. A typed `processor_failed` event reports failures and raw
capture is the fallback. Detach replaces the existing sender track, retaining
its publication identity. The configured adapter survives capture replacement,
unpublish/republish and recovery; retained live outputs are reused during ICE
repair. No effect implementation ships in production packages. Safari remains a
compatibility design target until exercised on an available Safari host.

`POST /v1/rooms/ensure` precreates a durable Room without starting a Media Session.
The caller's room ID is its external ID; an optional external_id must equal it.
Settings currently expose meeting_type (open/restricted). Existing session
ensure/get/end contracts remain authoritative. Stable operation IDs replay
creation and reject changed requests. Existing policy is never silently reset.

`POST /v1/webhooks` configures one project receiver and rotates its secret.
Secrets are encrypted at rest and never returned in receipts or logs. Each
configuration returns a key_id; receivers should overlap old/new keys during
rotation. Every new attempt signs with the current key, including older events.
A null URL disables delivery; queued rows are retained until delivery observes
that disable. Configuration is an explicit replacement, not an operation replay.

Control appends events in the same transaction as lifecycle changes. A distinct
Webhook Stream serializes sequence allocation without adding a Room lock after
an Intent lock. Webhook Event is a durable outbox separate from enforcement and
metering outboxes. Fleet-authenticated claim/ack uses 30-second leases and
exponential retries capped at five minutes; only the oldest undelivered event
per room can be claimed. HTTP runs in an independent gateway delivery loop,
with a three-second timeout and no redirect following. Receiver downtime never
holds an admission transaction. Multiple gateways share durable leases. Delivery
is at least once: receivers deduplicate event IDs. Worker crash after receipt
before acknowledgement can repeat an event.

The exact UTF-8 request body is signed as HMAC-SHA256(secret,
`timestamp + "." + body`), hex encoded. Headers are X-Jetbridge-Signature,
X-Jetbridge-Timestamp (Unix seconds), X-Jetbridge-Key-Id and
X-Jetbridge-Idempotency-Key. Receivers must compare signatures in constant time,
reject timestamps outside their replay window (recommended five minutes), and
persist processed event IDs atomically with application changes. Event payloads
include id, type, project, room, sequence and UTC timestamp; participant/lobby
payloads include session, subject, connection, role and guest. room_started marks
Media Session creation; room_ended requires durable native retirement or expiry
proof, rather than last-participant departure or accepted end. The delivery loop
also observes ending Sessions so application polling is unnecessary.

Follow-up: terminal presence transitions enqueue `participant_left` in their
transaction, including moderation acceptance and authority expiry. Room locking
orders policy reads with departures, and a stable event ID per connection and
kind deduplicates concurrent leave/end/expiry paths. This is one logical event;
HTTP delivery still has the at-least-once contract above. Joined/left metadata
uses the current Room policy role. No role-change event is added in this repair:
that would need a separate contract for changes spanning multiple connections.
Waiting presences terminate with `lobby_left` on departure, expiry, replacement,
removal, ban or end; admitted/denied retain their existing matching events.
Surviving gateway webhook loops reconcile expired presences from lost gateways;
without any gateway, events wait for the next delivery loop, as other outbox work
does. Safari remains **unqualified**; MediaStreamTrack portability is an interface
choice, not a Safari compatibility claim.

Expiry maintenance starts from enabled subscriptions using the existing project
index; each gateway must not scan all historical Intents on every delivery tick.
Terminal lobby entries retain a left tombstone so a stale admission still crosses
the authoritative ban fence before returning a stale-entry error.
