# Realtime integration contracts

> Read the [implementation plan](implementation-plan.md) and [architecture](spec.md) first. They supersede historical proposals below where recovery custody is concerned: launch uses backups and off-machine binlogs, database-commit acceptance and no separate journal cluster or per-renewal journal barrier.

Status: proposed technical realization of the agreed policies in [the map](map.md). Use the [consolidated handoff](spec.md) and [closure register](handoff-gates.md) for current status; explicitly agreed later sections supersede earlier pending wording. This specifies required behavior and owner boundaries, not implemented integrations. Read with [public contracts](contracts.md). Exact field names can change before publication; safety semantics cannot change silently.

## Credential families and custody

| Family | Issuer / holder | Permitted scope |
|---|---|---|
| Project backend credential | Realtime service / application backend | Explicit project admission, renewal, room or moderation capabilities |
| Participant grant | Realtime service / SDK | One project, room/session, subject and connection generation |
| Device enrollment proof | Endpoint key / verified by service | Fresh challenge bound to subject, project and authenticated connection |
| Fleet identity | Realtime operator / registered node | Assigned pool, node identity and observed resource generations |
| Ownership lease | Regional authority / assigned worker supervisor | One session incarnation and owner generation, bounded deadline |
| Datum write credential | Hosted Central/Atlas or configured local issuer / collector | One resource identity, write access, intended Datum audience |
| Billing producer credential | Central / realtime settlement worker | Registered service and explicitly delegated customer/project mappings |
| Deployment credential | Operator / release controller | Approved release and fleet actions, never customer media-grant issuance |

Use distinct keys/audiences and explicit algorithm allowlists. Proposed participant signing format is Ed25519 JWT with `kid`, `iss`, `aud`, `iat`, `nbf`, `exp`, `jti`, project ID, room ID, session incarnation, subject ID, connection ID/generation, capabilities, credential lineage and restriction-version references. Do not put names, emails or secrets in these claims. Private signing keys stay outside images and source control; bootstrap identity distributes scoped credentials through an authenticated channel.

The service authenticates the application's backend before trusting its subject assertion. Scope checks precede allocation. On first connection, bind the grant to the authorized connection generation; network recovery may resume only that generation under current restrictions. A second independent connection must obtain separate authority rather than replaying the same grant. An E2EE device proves possession of an enrolled key with a one-use, expiring challenge bound to the project, subject and connection. Exact crypto transcript encoding requires review before implementation.

Routine backend rotation accepts old/new credentials for up to one hour; existing participant grants retain their original expiry. Emergency revocation increments durable credential/subject/project authority versions as appropriate, blocks new grants and dispatches live enforcement. Removing a public signing key from JWKS alone is insufficient revocation while validators cache it. Stale caches can never extend grants or ownership leases beyond their bounds.

## Operation persistence and retries

Within one database transaction, authenticate scope, check expected policy version, record the stable operation identity/request digest, update desired policy and append an outbox record. The same idempotency key and digest returns the stored result; a different digest conflicts. Workers receive versioned commands containing session incarnation and owner generation. An acknowledgement names the generation and policy version actually applied.

The ninety-day operation receipt is the durable reconciliation handle. The twenty-four-hour idempotency cache is not sufficient for financial commands or for clients that retry after that period. Resource creation additionally uses a stable project-scoped application reference with uniqueness. A late retry of a destructive action must reconcile its receipt rather than create a second action implicitly.

Validate browser Origin against the project allowlist and apply matching CORS. Requests from backend/native clients still need their own credentials and scope checks. Use no wildcard origin defaults. Never treat a missing Origin header as an authenticated bypass.

## Source usage and aggregation

A source record contains schema version, source ID, boot ID, source sequence, counter generation, project/connection/session/owner generation, event-time interval, observation time, cumulative connected milliseconds and cumulative outbound bytes. Bind the producer identity to the node assignment. Store raw observations before deriving chargeable quantities. A valid signature authenticates the producer; it does not establish that its measurement is correct.

For each source/generation, exact duplicate identity+digest is a no-op; conflicting content under the same identity is quarantined. Detect sequence gaps and counter resets. Cumulative counters can recover byte increments across lost intermediate checkpoints within the same live counter generation; they cannot reconstruct an unobserved crash tail or exact period splits without boundary evidence. Use monotonic elapsed time with qualified UTC mapping; suspend/clock-change tests must establish correctness.

Measure time only for established authorized connectivity. Do not stop duration merely because signaling disconnects while media remains valid. Do not use client join/leave messages as sole evidence. Replacement generations must not overlap-charge a single logical connection; intentional separately authorized devices are independent usage.

Checkpoints are a bounded control task, never a database write per media packet. Persist before acknowledging evidence receipt. Admission configuration must declare checkpoint interval, spool byte limit, high-water mark and reserved control/audit storage. Derive limits from measured maximum active connections and record sizes; fail startup/readiness if required bounds are missing. At the high-water mark, reject new risk; exhausting evidence capacity follows the agreed waiver policy, not fictional usage reconstruction.

## Meter boundary qualification

[Mediasoup RTC statistics](https://mediasoup.org/documentation/v3/mediasoup/rtc-statistics/) expose transport byte counters alongside separate RTP, RTX and probation counters. Their presence does not prove which encrypted/control/kernel bytes are included. Pin the exact worker revision, inspect the increment sites and verify against packet capture. Never sum overlapping component and total counters.

The agreed retail boundary is attributable outbound media/data sent toward participants, once. For a direct path, the qualified SFU endpoint counter owns that interval. For an operator TURN path, the qualified participant-facing relay counter owns it, while SFU-to-TURN transfer remains internal operator cost. A path change creates an explicit accounting segment; never sum both boundary owners for the same interval. Relay credentials/allocation IDs must map to authorized connections. Session logs alone are not trusted byte counts.

Before enabling the paid GB meter, record exactly which protocol layers each path counts, how retransmission/padding/control overhead is treated, and how direct and relay paths use consistent units. Test IPv4, IPv6, UDP, TCP/TLS, path changes, allocation expiry and counter reset. Unknown overhead is excluded rather than estimated into charges. If the chosen TURN stack cannot expose attributable equivalent counters, implement and qualify that instrumentation or explicitly reopen the retail definition; do not advertise a proven meter yet.

Hard caps require authoritative spending reservations, not delayed dashboard totals. Reserve enough budget for an admitted interval using maximum authorized duration, outbound rate and tariff; workers cannot exceed their reservation without renewal. Return unused reservations only with idempotent evidence or conservatively after their enforceable deadline. Multiple regions/projects cannot spend the same remaining allowance. A strict cap cannot be promised until all relevant rate limits, stop deadlines, clock margins and outstanding reservations yield a tested bound. No numeric overshoot guarantee is established here.

## Central usage intake

Current [report_usage](/home/t3code/projects/exp/fc-bench/apps/central/central/billing/api/billing_api.py:571) derives one team from the caller credential. Current [_apply_report](/home/t3code/projects/exp/fc-bench/apps/central/central/billing/revenue/metering.py:270) skips older incremental sequences and replaces authoritative totals without an authoritative revision guard. Neither behavior is the required arbitrary-order, multi-customer finalization protocol.

Extend the existing Central service integration deliberately. Register the producer and its permitted service/customer bindings; never accept an arbitrary customer identifier merely because it arrived from a shared operator credential. A submission identifies customer, service, period, meter and event-time tariff segment, monotonic aggregate revision, integer cumulative quantity, unit and canonical payload digest. Central validates the binding against its own authoritative records.

Lock the receiver identity. A newer valid revision replaces the pending aggregate; an exact revision/digest retry returns the existing receipt; a lower revision is rejected as stale; the same revision with different data is a conflict requiring investigation. A receipt returns the accepted revision/digest and receiver identity. Unknown network outcome retries the same immutable submission. The producer keeps publication intent and receipts durably before advancing. Do not convert a timeout into a new financial operation.

Tariff segments must use event-time accepted terms, not the catalog version at ingestion. The current generic monthly key cannot silently collapse multiple tariff segments into one rate. Specify a compatible Central schema/integration change before using mid-period tariff changes for realtime. Currency, tax, monetary rounding and invoice corrections stay in Central.

## Period finalization and invoice readiness

At subscription/period creation, Central records which service producers must finalize that team's period, including a producer whose final total may be zero. Otherwise missing usage could look like no service obligation. Realtime reconciles and freezes qualified totals within the agreed target window; unresolved evidence is explicitly waived. A publication outage leaves `awaiting_publication`, not `ready`.

Proposed readiness payload:

```json
{
  "service": "realtime",
  "customer_id": "central_team_opaque",
  "period": "2026-10",
  "finalization_id": "final_opaque",
  "revision": 7,
  "meter_manifest_digest": "sha256:canonical_manifest_digest",
  "state": "final"
}
```

The manifest names every required meter/tariff segment, its acknowledged revision/digest and any explicit zero or waived gaps. Central validates all referenced receipts and atomically seals the service-period. All referenced usage is immutable thereafter except through a separate authorized correction process.

Draft generation locks the team-period readiness row and verifies all required service-period seals before snapshotting invoice lines. Finalization, correction and generation must share a documented lock order. Every scheduled/manual drafting path calls that guard. Unique live-invoice identity remains enforced. An event and retry sweep wake drafting when readiness arrives; the monthly tick alone would strand a team whose usage finalized later.

At the seventy-two-hour target, freeze supported totals and waive unresolved usage where the authoritative ledger is available. If the ledger or publication path is unavailable, keep the affected invoice held and alert the operator. Never silently bypass readiness, invent an all-zero final total or restart collection against an earlier partial draft. Another unready service also keeps the consolidated invoice pending; do not reopen the already sealed realtime period to wait for it.

Late usage after sealing is nonbillable by default. Correction workflows preserve the original invoice and financial evidence, using Central's guarded cancel/reissue, credit/refund paths as appropriate. Central alone supplies commercial delinquency directives; the realtime service maps authenticated suspension to its admission/renewal policy without clearing independent security restrictions.

## Datum ingestion and query isolation

Current Datum [metrics](/home/t3code/projects/exp/upstream/datum/datum/api/routes/v1/ingest.py:20) and [logs](/home/t3code/projects/exp/upstream/datum/datum/api/routes/v1/logs.py:26) routes permit twelve requests per minute per resource/path in each API worker, and batches up to ten thousand rows. The in-memory limiter is not a global distributed tenant quota. Configure collector cadence/batches accordingly; apply ingress-level body and aggregate limits separately. Unknown-success retries can duplicate samples; dashboards must not derive customer charges by summing raw inserts.

Producers use bounded queues with backoff/jitter and obey `Retry-After`; persistent invalid credentials/schema errors alert rather than retry indefinitely. Record dropped data and queue pressure using independent local diagnostics. Metrics prefer cumulative counters/gauges whose retry handling is explicit; traces/logs carry stable correlation IDs without assuming the server deduplicates them. Readiness/promotion checks detect stale data rather than treating silence as health.

Resource identity is supplied by the verified write token. A shared node may produce records for many projects, so `resource_id` alone is not customer isolation. Only registered collectors stamp authoritative project attribution. Customer query endpoints use a dedicated constrained service reader with parameterized fixed queries, authenticated project membership, bounded time ranges, result limits and server-owned project/resource mappings. A caller's label filter never supplies authorization. Give no customer the general Insights credential.

Introduce explicit retention/deletion support for realtime records without globally changing unrelated fleet history. Per-project diagnostics must be segregated from permanent low-cardinality fleet metrics. Finite-retention tables or verified targeted purge mechanisms are required; pick exact migration/schema before rollout. Backups and exports follow the accepted deletion schedules, and restoring data must replay deletion/hold state before reads open.

For independent installations, Datum must accept explicitly registered local issuer/key namespaces and audience. Validate issuer, key namespace, pinned algorithm, expiry and resource access together. Hosted defaults remain Central/Atlas; no arbitrary issuer auto-discovery. The operator provisions local signing keys/JWKS and rotates them without uploading keys or telemetry to FCV2.

## Required evidence and open implementation selections

Before handoff approval, assign and resolve: direct/TURN byte-layer equivalence; native-worker lease/fencing mechanism; actual database/write-failover durability; canonical grant/device-proof encoding and independent E2EE review plan; exact Datum retention schema and restricted query account; Central receiver/readiness schema and replay-safe restore; concrete metering buffer/reservation parameters; financial retention configuration; and source/version/license inventory. Runtime test gates may remain future execution work, but the design must state the implementation and pass/fail conditions rather than bury safety choices in a generic benchmark.

No source repositories were modified to implement these contracts, no live services were queried, and no billing or security guarantee has been runtime-validated by this document.

## Reviewed source findings and proposed integration detail

The [Central design report](research/central-readiness-retention-design.md) now supplies proposed receiver/seal/snapshot records, lock ordering, all-path drafting guards, correction and restore workflows, and scheduling tests. In addition to readiness, service discovery must be repaired: the inspected monthly rating path derives metered regions from VMs and can omit a service-only customer. Historical enrollment must create obligations even after cancellation; explicit zero/no-invoice receipts are distinct from absent data. A recurring durable recovery mechanism must handle delayed drafts and collection after the monthly run. Financial record retention and the precise terminal settlement event are still unverified; do not infer them from payment-log pruning.

The [Datum design report](research/datum-isolation-retention-design.md) supplies proposed finite-retention tables/routes, project-specific diagnostic resources, typed issuer profiles, bounded ingestion, fixed authorized query templates and verified deletion/restore procedures. Use its owner-specific migration and qualification matrix when refining the implementation. Its multi-project query reader relies on the trusted service for project isolation; it is not per-project database isolation. No-backup telemetry, numeric queue/query/auth limits, revocation publication and independent manifest custody remain proposals in the [API and operations decision](issues/10-api-security-operations.md), not accepted requirements. Existing fleet tables and generic Insights grants cannot substantiate the customer isolation or retention promise.

Both reports are design research only. Source revisions are pinned in them, and no runtime or production guarantees have been validated.

## Optional processing and extension contract — proposed

Packaging and managed-worker billing treatment are now accepted in the [SDK adoption decision](issues/11-sdk-suite-selfhost.md#partial-decision-first-party-processing-add-ons--agreed). That decision supersedes pending language below for those subjects only. Wire contracts and qualification choices remain proposals.

User request: independent developers must be able to add transcription, live captions, meeting minutes and other custom capabilities without changing the media engine. These recommendations are pending adoption. Native enforcement/accounting patches accepted separately are not a general-purpose plugin mechanism.

### Modules and supported interfaces

The core realtime module owns session/track discovery, scoped media publish/subscribe, identity, grants, enforcement, lifecycle notifications and bounded application data delivery. A processor is a separately deployed workload with a service identity and one scoped processing run per authorized session. It never receives a project administrative credential or internal Router/Producer objects. A processor SDK hides transport negotiation, reconnect, track generation mapping and optional decoding behind a versioned interface. Decoding and inference execute outside the SFU process. A generic application SDK can join as a bot; arbitrary server-side code is never loaded into the media worker.

Two concrete adapters establish the seam: live speech processing consumes audio and emits caption updates; durable transcription consumes audio and produces transcript artifacts. Meeting minutes is a downstream job over an authorized finalized transcript, so it need not join the room or obtain media keys. Optional publishing permits translation or voice agents only with an explicit media-publish grant. Additional capabilities reuse the same interfaces rather than adding provider-specific methods to the SFU.

For remote/customer-run processors, use authenticated WebRTC media endpoints. A managed local RTP/SRTP bridge may optimize trusted deployments, but raw PlainTransport creation, arbitrary network destinations and routing credentials are private implementation details. A bridge needs destination controls, lease enforcement, encryption and accounting qualification. Mediasoup documents external RTP consumption and production: https://mediasoup.org/documentation/v3/communication-between-client-and-server/ . This supports the mechanism, not a ready-made secure extension platform.

### Authority and lifecycle

App backend requests a run with project, room/session, processor identity, selected source tracks or an explicit future-track selector, allowed outputs, processing purpose and retention/region policy. The service issues short-lived bounded grants and enforces their intersection with project/session policy. Audio access does not imply video, screenshare, arbitrary event publication or permission to record indefinitely. Speaker names and other app metadata require separate deliberate disclosure; default to opaque subject/track identities.

Proposed run states: requested, starting, running, stopping, stopped, failed. Durable run IDs and an active-attempt generation prevent retries from creating multiple authorized workers. Track replacement and new sessions require revalidation. Stopping a run revokes subscriptions and outputs; report acceptance separately from observed media stop. App authorization, source removal, room closure, emergency holds and grant expiry apply to processors as they do other endpoints. Never allow a privileged hidden bot to evade moderation. Stop cannot erase already received content or prove an untrusted external processor deleted it.

### Results, reliability and privacy

Live output uses a small namespaced event contract, for example caption.partial and caption.final, with run/session/track identity, segment ID, revision, sequence, language, media-time range and explicit gap indicators. Producer identity is authenticated and output topics/recipients are allowlisted. Define bounded payload/rate limits. A partial update replaces the same segment; reconnect/resume detects gaps and fetches an authorized snapshot where available. This path is not an exactly-once durable transcript store. Finalized artifacts belong to the application or optional processing module, with access checks, provenance, completeness and retention. Stable artifact/job identities prevent duplicate summaries on retry.

Compute, queues and retries are isolated from media forwarding and independently autoscaled. Processor failure shows captions/transcription unavailable or partial; it does not interrupt the call. Backpressure bounds memory and reports lost intervals. A live captions run does not automatically persist raw audio or a transcript. Enabling durable capture is a separate explicit output choice. Metadata health goes to Datum; transcript text, raw media, prompts and summaries do not go into ordinary telemetry.

### E2EE

No server-side plaintext tap is possible under the accepted E2EE model. Offer either endpoint-local processing or an explicitly authorized processor endpoint admitted to the encrypted membership. A remote processor becomes a recipient trusted with plaintext: expose this fact and its operator/purpose through application notices and admission policy. It requires the same identity/key-possession and MLS qualification as other endpoints. Revocation removes it and rekeys; no plaintext fallback or retained old-key access to future media. If its E2EE implementation is unqualified, reject the extension in E2EE sessions. Results need an explicit encryption/access contract too; encrypted media does not make a plaintext caption channel or stored transcript end-to-end encrypted.

### Hosting, billing and deployment

Support customer-hosted processors first as an interface guarantee; optional managed processors can be a separate deployable offering. Independent self-hosting needs neither Suite Cloud nor an FCV2 account. Suite Cloud provisions Suite-specific defaults and app permissions as a consumer. Managed workers run on separate compute pools and follow approved region/egress policy; external provider data transfer is an explicit app/operator choice. No arbitrary customer code executes inside the hosted SFU deployment.

Meter processor connections/media separately by role for transparent attribution. The accepted managed-worker policy includes necessary internal transport in processing prices and adds no ordinary participant charge for managed workers. Customer-hosted processors require a separately documented transport tariff; exact prices remain unset. Managed inference/storage/model costs are optional line items with separate budgets. Processor limits can stop a run without stopping the meeting. Existing base-service pricing remains intact until this treatment is decided.

### Suite extraction and qualification

Inspected on 2026-10-30: Suite's `suite/meet/sfu-server/src/stt/AudioIngester.ts` owns PlainTransport consumption and FFmpeg decoding; `stt/SttClient.ts` already exposes an ISttClient speech-provider adapter; `transcription/SourceCapture.ts` takes Router/Producer directly and uploads segmented PCM with stable segment IDs and gap reporting. Reuse qualified speech segmentation/provider/output behavior, replace direct engine-object coupling with the processor interface, and move decoder/inference scheduling off media nodes. Existing caption lifecycle tests cover cleanup and E2EE-related behavior, but were not run and do not qualify the new design.

Acceptance cases: two independent app consumers; customer-hosted processor without Suite Cloud; live captions without durable storage; durable transcript plus minutes without video; revoked processor cannot receive new media; cross-project track/topic denial; worker crash/retry produces one active run and explicit gaps; E2EE processor admission/removal rekeys correctly; bounded queues under inference outage; separate billing/region/retention policies; compatible processor and core upgrades. No implementation or runtime test was performed for this proposal.

## Accepted Datum operating policy

The [API/operations decision](issues/10-api-security-operations.md#datum-isolation-backups-and-authorization--agreed) now accepts application-enforced project diagnostics access through restricted fixed queries; exclusion of disposable telemetry from backups; five-minute telemetry write tokens with bounded cache/revocation freshness and ingestion failure on stale authorization; and independent deletion markers replayed before restored data is accessible. These supersede the matching pending choices above. Specific refresh intervals, storage custody and resource limits are not implied by the agreement and remain concrete handoff selections. Durable audit, financial and case storage retains its separate backup policy.

## Accepted financial evidence anchors

The [API/operations decision](issues/10-api-security-operations.md#central-settlement-and-retention-anchors--agreed) now anchors ninety-day detailed-usage evidence retention to Central's first validated Draft-to-Open invoice transition, or an explicit reconciled terminal no-invoice receipt for a zero-charge period. Central must publish a durable queryable confirmation with the effective timestamp. Draft creation, payment and notification delivery are not the timer anchor. These supersede pending anchor language above.

Central's approved long-term compact financial retention schedule remains a paid-launch prerequisite. No automatic compact-record purge is allowed while that policy is unresolved; this is not an indefinite retention promise. Unresolved periods require an owner and explicit resolution. Correction evidence rules and a bounded held-period policy still need specification.

## Accepted SDK and migration direction

The [SDK adoption decision](issues/11-sdk-suite-selfhost.md#partial-decision-sdk-structure-and-suite-cutover--agreed) now accepts one core JS/TS SDK with React/Vue bindings, separate Meet screens, optional processing packages using the same public interfaces, feature-parity verification before Suite cutover, and per-site routing of new sessions while existing sessions finish on their original backend. It also accepts core and full-Meet-infrastructure self-host presets without Suite Cloud or an FCV2 account. Both preserve required Datum integration. Concrete compatibility, migration, install/upgrade and rollback contracts remain to be specified.

## SDK and deployment elaboration

See the [SDK migration and distribution contract](sdk-migration-distribution.md) for source-backed feature ownership, package/asset and protocol compatibility, compact/production installation distinction, upgrade/rollback, persistent per-session backend routing and legacy job custody. It is an engineering draft under the accepted SDK direction. Material add-on scope/durability decisions remain explicit; it does not claim implemented compatibility or parity.

## Accepted processing launch and source storage

The [SDK adoption decision](issues/11-sdk-suite-selfhost.md#partial-decision-processing-launch-and-source-durability--agreed) accepts replicated regional object storage for managed transcription source audio, composed Shared Stage recording first with raw tracks later, and initial exclusion of managed recording/transcription from E2EE sessions pending separate endpoint/output qualification. Compact independent self-host mode may use explicitly disclosed local-disk durability. The [migration contract](sdk-migration-distribution.md#processing-launch-choices--agreed) specifies engineering consequences and source-commit/recovery tests; it does not claim implemented replication or qualified E2EE processing.

## Atlas fencing source qualification

The reviewed [Atlas fencing report](research/atlas-media-fencing-contract.md) establishes that current power requests are asynchronous, ordinary firewall rules preserve established flows and recorded stop status does not prove irreversible execution retirement. A replacement cannot rely on those observations alone.

The proposed adapter must bind receipts to the actual VM/host/launch, persist retirement through restart/restore, deny all relevant network paths before established-flow acceptance, verify process termination and cover associated relay allocations. Fresh signed receipts do not replace permanent retirement enforcement. Unreachable or ambiguous execution requires an independently qualified infrastructure fence; unavailable proof keeps replacement blocked. Initially disabling live memory migration/snapshot resume is a recommendation awaiting adoption, not an existing Atlas capability. Independent custody and wire-security inputs must be reconciled before selecting the final protocol and numeric profiles.

## Independent custody research disposition

The reviewed [custody proposal](research/independent-recovery-custody-contract.md) distinguishes local commit, independently retained acceptance and external financial outcome. It specifies ordered compact event payloads, writer epochs, live challenged heads and explicit restore sequencing. None of this proves that every old signed copy is current; total custody rollback/loss requires external reconciliation and closed access.

Do not yet treat its separate PostgreSQL synchronous pair as the chosen topology. Cost and operational ownership are new, and making every new authority/lease depend on a fresh synchronously committed barrier means a standby/link outage eventually interrupts calls. The proposed cadence, compact-self-host downgrade and installation-lifetime metadata floors require explicit disposition. Preserve the accepted immediate security stop path and do not redefine the ten-second enforcement measurement merely to hide custody delay. Reconcile the complete protocol with the Atlas fencing and wire-security findings before adoption.

## Reconciled safety and wire draft

The [safety and recovery contract](safety-recovery-contract.md) reconciles the three focused reports and takes precedence over their conflicting illustrative encodings/frame bounds/retention proposals when drafting the final schema. It preserves immediate security stops and distinct recoverable acceptance, references standard JWS/HTTP signature mechanisms, and specifies cross-system acceptance scenarios. Custody deployment/topology and outage availability remain material pending decisions; this document does not adopt a new database pair or claim completed crypto review.
