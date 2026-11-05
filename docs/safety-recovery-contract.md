# Safety and recovery contract reconciliation

> Current launch recovery uses MariaDB backups and off-machine binlogs. The [implementation plan](implementation-plan.md) governs recovery and database acceptance; historical independent-custody research is not a launch requirement.

Status: parent-reviewed engineering draft, 2026-10-30. This reconciles [Atlas fencing](research/atlas-media-fencing-contract.md), [independent custody](research/independent-recovery-custody-contract.md) and [wire security](research/wire-security-protocol-contract.md). The reports remain source/design evidence; this document identifies proposed normative choices and unresolved material decisions. It does not authorize implementation or assert reviewed cryptography/runtime guarantees. Accepted policies remain in the [API/security decision](issues/10-api-security-operations.md) and [infrastructure decision](issues/08-scalability-infrastructure.md).

## What is established

Current Atlas stop/status/firewall/provider primitives do not prove irreversible nonforwarding of an old execution. The stronger adapter must be implemented and tested. Current Suite device registration uploads/replaces a public key under app authentication without the fresh possession challenge proposed here; current participant authentication also accepts query tokens and uses a shared secret. These observations justify new profiles, not a claim that every current Suite authentication path is insecure. Central references in the wire report are from `upstream/central`, whereas billing/custody reports inspect `fc-bench/apps/central`; do not combine their behavior as if they were one installed revision.

The reports provide concrete mechanisms for scoped key families, durable one-use authority, explicit reconnect, exact callback signatures, terminal execution retirement and independent recovery facts. None establishes freshness if every trusted custody copy and its serving keys are restored backwards together. That loss of authoritative evidence must remain a closed recovery state.

## Execution and authority lifecycle

Proposed hosted initial workload profile uses cold launches and drained replacements. Disable live memory migration and memory-snapshot resume for registered media/TURN execution until separately qualified. This restriction must be enforced at every supported Atlas/Metal restart/migration/restore path, not merely documented in a scheduler. This is the initial engineering qualification scope; no live-migration capability is promised.

Each execution has immutable installation, region, VM incarnation, actual host, host boot and host-issued launch identity, worker instance and assignment generation. Guest boot identity is not sufficient because a memory snapshot can duplicate it. Owner and allocation authority bind to this execution and cannot be reinstalled on a different launch.

A native worker starts closed. Renewal carries a one-use nonce and native request-start time; a signed reply echoes bindings, nonce and sequence. Its deadline is no later than request-start plus the accepted sixty seconds and the conservatively mapped absolute authority expiry. A delayed reply cannot create a fresh sixty seconds. Timers and per-send checks both enforce the earlier of owner expiry, participant expiry plus permitted grace, policy denial and any qualified budget deadline. Queue bounds and clock uncertainty are explicit signed deployment-profile fields; missing values prevent readiness.

Retirement persists intent, blocks renewal, installs terminal restart/network gates and obtains generation-bound proof. Replacement requires coverage of every old placement and affected relay allocation. A trusted host fence verifies process-tree exit and unconditional network deny before established-flow acceptance; a partitioned or ambiguous host requires a qualified independent infrastructure fence. Unknown evidence never becomes success. Retirement remains terminal after receipt expiry or reboot. Current queued/in-flight network bytes are outside the promise of recall.

No step waits on billing flush or callback delivery before stopping unsafe media. Lost final counters produce explicit nonbillable gaps. A database generation alone does not stop a VM, and a stopped VM alone does not prove that the financial ledger is complete.

## Recommended wire profile

Use existing standard primitives with purpose-specific validators rather than a single generic token parser. The proposed new profile uses fully specified JOSE `Ed25519` from [RFC 9864](https://www.rfc-editor.org/rfc/rfc9864.html), JWS/JWT, canonical JCS proof payloads and RFC 7638 thumbprints. Existing hosted `EdDSA` contracts stay in explicitly configured legacy validators pinned to Ed25519 keys. Library support and exact byte fixtures must be qualified; no header rewriting or algorithm fallback is allowed.

Separate backend, participant, enrollment, MLS membership, bootstrap, node, lease, processing, telemetry, webhook, authority-state, billing and deployment families. Each verifier pins issuer/audience/type/key family and configured JWKS source. Caller-supplied key URLs are rejected. A self-host installation creates its own roots without Central or Suite enrollment. Possession proof does not remove trust in app authentication or delivered browser JavaScript.

Enrollment uses an app-authorized candidate key and fresh one-use challenge. Media admission uses a separately issued endpoint-bound grant and channel/session-specific proof. The proof binds the full grant digest, project/subject/device, connection/session generations, channel/gateway boot, purpose, nonce and operation digest. E2EE additionally binds KeyPackage, sender/frame key and membership revision. Private keys remain endpoint-owned. New enrollment cannot silently inherit human verification.

Consume authorization/challenge and persist connection intent atomically under ordered locks and unique constraints before allocation. Failed or duplicate proofs cannot allocate another connection. After a lost receipt, query the prior operation; do not clear a consumed marker. Reconnect uses fresh authorized resume proof and fences old signaling attachment. Media transport replacement additionally needs old-transport stop/expiry evidence. Lost MLS state requires fresh membership recovery, not reuse of the consumed package. The extra application-availability requirement of freshly obtaining resume authority must be tested and documented; no silent fallback to a consumed join grant.

Backend operations use stable pre-registered server operation identities, expected resource versions and request digests. Registration is a no-effect reservation and may be prefetched. It avoids executing an unknown old operation after receipt purge. Reconciliation after an unknown outcome never transparently allocates another consequential operation. Exact routes/fields remain unpublished and must fit FCV2 conventions.

## Cross-report corrections for the canonical schema

| Issue | Reconciled draft requirement |
| --- | --- |
| Counter representation | Authority epochs, sequence numbers, generations, policy/resource versions and byte/duration counters use canonical unsigned decimal strings throughout external security/custody/fence schemas. `v` and bounded durations/JWT NumericDate remain validated JSON integers. Reject signs, leading zeros except `0`, overflow and booleans. Update the wire report's illustrative numeric counters when producing actual schemas; do not rely on JavaScript Number for long-lived identities. |
| Closed schemas versus additive compatibility | Select a negotiated schema/profile version before parsing its security-bearing body. Strictly validate that selected schema, including known optional extensions; unknown critical authority fields fail. Additive changes require an explicit compatible schema definition, not arbitrary ignored capability fields. Test the advertised client/server edges. |
| Authenticate-frame limit | Eight-KiB token maximum plus JSON wrapper cannot fit an eight-KiB whole frame in every case. Proposed whole authenticate/proof-frame cap is sixteen KiB, with individual compact token/proof caps of eight KiB and distinct MLS package handling. Reject oversized input before allocation; include exact boundary fixtures. |
| Database acceptance | Persist policy and outbox in one transaction. Acceptance means local durable commit; asynchronous archive completion is not a command stage or zero-loss promise. Measure enforcement from commit and end-to-end request latency. |
| Repeated webhook attempt retention | The seven-day sender history/manual retry window remains event-time anchored. The wire report's extra seven days after last permitted attempt is not adopted as extra payload retention. Receiver keeps minimal dedup/replay identity through the last permitted attempt plus its maximum signature validity and qualified skew, then removes it; longer-lived business identity belongs to artifact/financial lifecycle. Full event bodies follow the agreed history window. The small residual replay-retention margin must be explicitly documented. |
| First-byte delivery at retry deadline | Start no automatic attempt after event time +24h and no manual attempt after +7d. In-flight attempts are bounded by their signed expiry/timeout. Receivers must validate attempt/event consistency and cannot manufacture a new retry window from occurrence or reception time. |
| Upstream versus installed Central | Reuse namespace patterns as context only. Adapt the actual selected Central checkout explicitly; current bootstrap examples are not the new validator or billing receipt implementation. |
| Recovery freshness | Signatures alone do not prove a restored database is current. Isolate restore, fence old writers/owners, replay the verified binlog chain and reconcile missing history before re-enabling authority. |

## Signed callback and rotation contract

Propose [RFC 9421 HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421.html), Ed25519, with RFC 9530 Content-Digest over exact body bytes. Cover method, registered destination URI, content type/digest and event/delivery/subscription identities. Use immutable event body and a new signed delivery identity/nonce/time per retry. Never put bearer grants in callback URLs. Enforce HTTPS, controlled target registration and SSRF checks; redirects are not followed.

Receiver verifies current trusted issuer/key status, exact signed components, digest, time, project/subscription binding, then durably records inbox/work before acknowledgement. Duplicate event/digest does not repeat business effects; conflicting reuse is quarantined. An event gap triggers authoritative resource reconciliation. A signed callback is not the authoritative financial outcome or evidence that media enforcement completed.

Keep the adopted automatic retry and manual history windows. The wire report supplies concrete retry schedules and timeouts as engineering defaults to qualify. Finalization callbacks reference immutable invoice/no-invoice receipts and original effective time; durable query recovery survives webhook-history expiry. No missed notification changes the ninety-day financial-evidence anchor.

Routine rotation prepublishes new public keys and stops old private-key issuance while preserving verification through existing authority lifetime. Emergency revocation changes durable lineage/key state, pushes native stop and rejects affected future authority. JWKS removal alone does not revoke cached grants. Fetch failure never re-ages stale keys. Participant, fleet, telemetry and webhook freshness are distinct profiles; do not copy telemetry settings into media authority or break legacy seven-day host tokens silently.

## Recovery contract

Use the [binlog recovery runbook](implementation-plan.md#recovery-and-upgrades). There is no separate custody cluster, synchronous external acceptance step or per-renewal journal barrier. Archive lag and missing-tail exposure are monitored against the agreed recovery target. Hold uncertain restored scopes closed; neither a fresh signature nor an old marker establishes that lost history is complete. Keep native leases and real infrastructure fencing independent of archive health.

## Consolidated acceptance scenarios

1. Race two first joins/challenge consumes, lose the response and reconnect through another gateway. Exactly one logical connection is admitted; fresh resume cannot duplicate transports or extend revoked authority.
2. Swap each issuer/type/audience/project/session/device/frame key/KeyPackage/nonce/channel/boot field independently. No cross-family authority or private key disclosure; invalid proof makes no allocation.
3. Stall Node, freeze native execution, suspend/restore a VM and delay renewal responses. Native deadlines never restart from receipt time; ambiguous execution blocks replacement until complete infrastructure proof.
4. Race migration/start/network ensure against retirement, including both source and destination. Old launch remains terminal and relay coverage is complete; status/404 does not substitute for proof.
5. Crash before/after policy/outbox commit, binlog archival and native enforcement. Receipts identify durable database acceptance; recovery exposes missing-tail risk rather than claiming independently confirmed custody. Measure enforcement from commit.
6. Restore an old application DB with old replay markers and an old signed security snapshot. New readiness requires fenced writers, binlog-chain verification and explicit reconciliation. An unrecoverable archive gap remains closed pending resolution, not a passing nonce test.
7. Lose payment dispatch acknowledgement or restore Central before its outcome record. Retained intent remains unknown until gateway reconciliation; no new idempotency key or alternate payment method is invented.
8. Deliver signed callbacks with modified body, wrong target URI, replayed nonce, reordered event, rotated/revoked key and last-window retry. Inbox dedup prevents duplicate artifacts; receipt queries recover after notification expiry; retention margins remain bounded.
9. Remove an E2EE member while commits/key packages are concurrent or the crypto worker fails. Media enforcement, MLS membership and post-removal media keys agree under independent review; affected sending remains paused rather than falling back.
10. Fail binlog archival and then the database host. Demonstrate lag/gap detection, truthful last recoverable position and closed recovery of uncertain scopes. Archive failure alone must not introduce a new call-renewal dependency.

Pin shared Python/Node/browser/native schema fixtures and independent expected bytes for all wire cases. Run traffic/fencing tests against actual qualified infrastructure and artifacts. No runtime tests were executed in this reconciliation.
