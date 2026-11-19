# 0005 — Phase C synthetic metering and explicit Central adapter

Decision 0028 supersedes this decision’s checkpoint receipt, Outbox, and detailed-evidence retention implementation. See [decision 0028](0028-control-delivery-and-usage-retention.md).

Development first slice, 2026-11-06, extending 0003/0004. Keep append-only evidence in MariaDB and retryable checkpoints in a gateway-owned SQLite WAL spool. Use a separate pinned coturn observation patch because this build has no Redis, Prometheus or database accounting backend and its stock chunk counters include incompatible layers. These are synthetic observations, not approval for paid metering or completion of Phase C's production exit gates.

The module interfaces are private `usage-checkpoint`, `usage-revision`, `usage-seal`, and diagnostic `usage-evidence`, all behind protocol-1 fleet authentication. Acceptance calls the unchanged `authority.operations.execute`; its metering-owned callback writes Usage Generation, Usage Sequence and Usage Ledger Entry atomically with Operation and a `usage_checkpoint` outbox topic. Revisions/seals use `usage_revision`/`usage_seal` topics. No callback commits or contacts Central. The existing authority delivery poll excludes these topics.

## Identity, checkpoints and finality

At transport creation, the gateway captures the control-returned Participant Connection and grant jti, plus the successfully activated Execution Assignment generation. Intake resolves the Connection Intent, Media Session (including its incarnation through the immutable Session link) and Execution Assignment from the control database. Project/session/connection/generation mismatch rejects. Participant-supplied billing labels are never used. Historical checkpoints can arrive after release/retirement; their event window must end within the saved grant authority expiry. This trusts the authenticated fleet observation, not a browser statement.

A Usage Generation uses the frozen `(project, source_id, boot_id, execution_generation, leg_type)` identity and additionally binds its Participant Connection. Sequence and cumulative octets are canonical uint64 decimal strings. Project serialization protects first-use races. The largest accepted sequence supplies the cumulative high water; lower sequences append zero quantity, identical retries return the saved operation result, changed payloads reject, and decreasing counters require a fresh generation. Each ledger entry retains the cumulative observation as well as its incremental quantity. Never add raw RTP/component bytes to transport totals.

`usage-revision` snapshots a UTC month and rates its ledger sum using arbitrary `synthetic-v1` units: 0.000000003 per octet, Decimal arithmetic, no currency or actual price. `usage-seal` freezes that revision under the same project lock. Later evidence appends waived zero-charge records and cannot alter the seal. Repeating a seal or reading a later revision returns the frozen result. Cross-month windows reject. The gateway rotates period-specific source identities, discarding the ambiguous transition delta instead of prorating it. This is not the full tariff-segment/customer-binding/correction protocol.

## Byte source and path ownership

Direct observations use mediasoup 3.19.19 WebRTC transport `bytesSent`. The module baselines only after DTLS connectivity, uses integer deltas, and discards an interval spanning a selected-tuple epoch change. Integers outside JS's exact range are waived. This includes SRTP/SRTCP headers and encryption expansion, retransmission, padding and established transport control; it excludes IP/UDP headers. It measures engine-accounted sends, not client playback or independently proven UDP completion.

`native/coturn/0002-metering-observations.patch` is separate from the untouched Phase B expiry patch and targets coturn 4.18.0. It carries the exact inner datagram length from the permission-checked peer-input path into the client write. Only non-skipped, non-error UDP client writes increment a uint64 per-allocation cumulative observation. TURN replies, pre-permission input, ChannelData/Data-indication wrapping and stream output are excluded. Each allocation receives a random 128-bit generation; logs include that generation, native allocation ID, authenticated username handle, relay tuple and cumulative octets. No database/publisher backend is needed.

The log handle selects an existing control-derived binding by jti, never a project parsed from the username. Initial eligibility additionally requires the exact relay tuple selected by an established transport of that Participant Connection. Speculative/pre-establishment allocations are excluded. Once bound, an old allocation retains ownership of late output after a path switch. SFU output into the dedicated local TURN port range is excluded, including before the allocation's first observation, so it is never added to the participant-facing TURN leg. Unknown/transition intervals are conservatively omitted. An unrelated direct client whose port falls in this reserved range can be undercounted; it cannot inflate charges.

Trust limit: logs are locally trusted observations, not fsynced native evidence. Coturn's socket abstraction can queue UDP sends and stock mediasoup stats can include unsuccessful attempts. These counters therefore do **not** establish the research proposal's successful-completion guarantee under injected I/O failure. IPv4 UDP in the local profile is the only qualified relay observation path. TCP/TLS, IPv6, mobility, shared/multiplex relay ports and external TURN topology are not enabled as qualified meters. Retail activation remains blocked on completion instrumentation and fault vectors; see follow-up 01.

## Spool and crash policy

SQLite uses WAL and synchronous FULL. Append commits the checkpoint and decimal sequence cursor before returning; delivery acknowledges only `accepted: true` from control. A lost response preserves the exact payload/sequence for retry. A transaction rollback, reordered upload or retry cannot increase the supported cumulative total. Acknowledged records are reclaimed on subsequent append; cursors and latest active source records survive. Reopening the gateway records explicit zero-charge `gateway_restart` tails, and closed sources record `unprovable_close_tail`. Neither estimates a missing byte quantity. Already durable pending checkpoints remain replayable.

The poll cadence is 500ms, pending-record capacity is 100,000, and file/active-source limits, admission high water and independent supervision are not yet qualified. Spool errors are logged and do not delay security enforcement. An interval that could not be persisted is not reconstructed into a charge. Local disk loss, SQLite filesystem durability qualification, Node-only versus whole-machine fault coverage, source registry recovery and control database restore fencing remain follow-up 02. This slice has no claim of zero-loss or hard spending caps.

## Central: current contract versus proposals

Read-only source: installed `fc-bench/apps/central/central/billing/api/billing_api.py` and `central/billing/revenue/metering.py`. The adapter sends only `service`, `quantity`, `cluster`, `sequence`, `period` to `report_usage` and authenticates with `X-Pilot-Token`. Enrollment uses `subscribe_service(plan, cluster)`, with no VM requirement. It is explicit and never invoked automatically by the gateway. No request was made to local Central and no Team, credentials, subscription, invoice or payment was created.

Authoritative families replace period totals and refuse lowering them through this route; they have no revision-order guard. Incremental families apply a delta only for an advancing sequence; a later delta can permanently skip an earlier one. Callers must serialize durable publication, retry an unknown outcome with the exact request, and never replace it with a new incremental sequence. The adapter distinguishes recorded, unrecorded and unknown. Payment checkout polling recognizes `paid`; it does not initiate collection or imply invoice finality. Outages remain unknown. The live test requires `JETBRIDGE_CENTRAL_LIVE=1` plus explicit environment credentials and payload, and was left unexecuted.

`FakeCentral` models the existing enrollment/report/payment contract including per-service/cluster/period deduplication and commit-before-response-loss. `central/proposal.py:InvoiceGate` is a separately named executable proposal fixture: it holds drafting until all declared services seal, accepts explicit zero usage, freezes a synthetic invoice snapshot and holds unknown/pending payment. It is **not** a claim that real Central implements this behavior. `Central.readiness` returns unsupported and held without a network call.

Proposals for the Central repository, **not edits here**:

- Authenticated historical producer/service/customer bindings and service-only invoice discovery independent of VMs; retain event-time realtime Project attribution locally.
- Revision/digest receipts and immutable period seals with explicit complete meter manifests. Existing `report_usage` has no realtime Project, Media Session, Participant Connection, leg, execution generation or seal arguments.
- Shared all-service pre-draft gate across monthly, manual, subscription, reissue and document insertion paths; exact immutable invoice snapshots; durable wake/sweep and delayed collection. No fabricated readiness when publication is unavailable at 72 hours.
- Payment-aware downward corrections, receipt queries, independently recoverable restore fences and effective finalization/no-invoice anchors. Do not turn payment success or usage acknowledgement into invoice finality.
- Approved financial retention/minimization/hold policy and a 90-day detailed-evidence timer anchored to effective finalization. Existing payment/projection cleanup does not establish it.

Full Central publication custody, customer-to-Team enrollment, and invoice correctness on real Central remain unverified and blocked on those changes (follow-up 03). Independent self-hosting retains local metering without any Central credential.

## Shared-file wiring

- `jetbridge_control/api.py`: one dispatch branch for four fleet-only usage methods; all substantive logic remains in metering.
- `packages/server/src/index.ts`: import/create the metering module, track a newly authorized transport with saved control identity, and close it during gateway shutdown. No authority policy changes.
- `tests/integration.test.ts`: fresh room per run so retained stale Execution Assignments do not poison a repeated fixed fixture; no forced retirement or authority bypass.
- `scripts/manifest.mjs`: Phase C release label, both coturn patch paths, and Phase C decision/evidence source inventory.
- `artifacts/manifest.json`: regenerated local source and binary provenance.

Usage DocTypes and new tests/modules/native patch are metering-owned. No edits to authority modules, Phase B native patches, schema.py, hooks.py, patches.txt, package scripts, Central or unrelated benches. Evidence and remaining qualification gates are in `docs/phase-c-evidence.md` and `.scratch/phase-c-followups/issues/`.

## Batch 2 additive duration leg

The approved duration semantics in spec.md and billing issue 09 supersede this
ADR's octets-only first slice. A `duration` Usage Generation records
`connected_milliseconds`; the legacy revision `quantity` remains octets.
Revisions add `connected_milliseconds` and `commercial_units` (decimal GB and
connection minutes). These units never share a summed quantity. Price remains
synthetic; Central owns tariffs and corrections.

The gateway samples native DTLS connected plus ICE connected/completed state and
selected tuple, including muted established transports. First establishment is a
baseline; only consecutive samples at most 1000ms apart contribute. A delayed
sampler waives its gap, and authority expiry clamps the endpoint. Native ICE
consent has mediasoup's finite 30-second default; the observation cadence adds
at most one sampling interval to detecting that native disconnect. This is
bounded liveness evidence, not proof of continuous packet reception. Closed,
failed-setup and disconnected transports contribute no new intervals. Renewal
updates the saved deadline after control and native acceptance.

The ledger serializes interval union by Project and Participant Connection across
transport/source generations, excluding already measured overlaps, authority
violations and sealed-period evidence. Milliseconds are exact integers; conversion
occurs only after period aggregation. The UTC month-transition gap and unknown
crash tails remain waived. Operational capacity, tariff-boundary qualification
and correction custody remain tracked work, not paid-launch approval.
