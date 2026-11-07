# FCV2 realtime implementation plan

Status: consolidated engineering plan, 2026-10-30. This implements the direction in the [architecture](spec.md); it does not authorize deployment or establish production readiness. Owners below are responsible components, not assigned people. No dates or effort estimates are implied. Start with a narrow independent call and retire risk before moving Suite traffic.

## Architecture boundaries

One standalone Frappe control app owns durable realtime state in MariaDB. A separate Node gateway and native mediasoup workers execute media. Redis coordinates disposable work; it is not authoritative policy or billing storage. A regional controller operates the Atlas media and TURN fleet. Runway/CI builds and releases artifacts; it does not schedule rooms.

Suite Meet and independent applications use the same SDK and service API. Application backends own identity, roles and admission decisions. The service issues final bounded grants and enforces restrictions. Suite Cloud only provisions Suite projects and packaging; it is not a prerequisite for the SDK, SFU or self-hosting. Suite SaaS uses one operator team with a separate project for each site/environment.

Recording, live speech, batch transcription and downstream intelligence are optional workers governed by one processing control module. They use scoped processor contracts, never in-process SFU plugins. Datum is operational telemetry; the MariaDB usage ledger is billing truth. Central owns hosted enrollment, prices, invoices and collections. Backups plus off-machine binlogs provide database recovery; no separate recovery-journal cluster or journal check is required for renewal.

## Deliverable boundaries

Use one independently buildable realtime workspace for the control app, gateway/controller, SDK packages, processor contracts, deployment profiles and contract fixtures. Maintain native mediasoup/coturn changes as pinned patch sets with upstream version and license records. Keep Suite, Suite Cloud, Central, Atlas and Datum changes in their owning repositories. This is a logical layout; repository creation and public registry names are execution setup, not a new architecture decision.

| Deliverable | Contract |
| --- | --- |
| Control app | Projects, rooms, sessions, restrictions, grants, operations/outbox, usage ledger and processing control; MariaDB migrations |
| Media gateway and controller | Authenticated signaling, execution assignments, placement, bounded leases, drain and release state |
| Native media and relay artifacts | Independently enforced deadlines, attributable counters, execution identities and stop evidence |
| Core JS/TS SDK | Session/device/track lifecycle, publications/subscriptions, auth callback, operation observation, negotiated E2EE; no Suite imports |
| React and Vue packages | Bindings to the same core lifecycle; no second connection or crypto implementation |
| Meeting UI and collaboration | Reusable controls and optional chat/reactions/polls; application policy stays outside the SFU |
| Processing client/runtime | Scoped run lifecycle, bounded track access, cancellation, output references and attempt identity |
| First-party workers | Shared Stage composition, live speech and existing batch transcript behavior with pinned adapters |
| Distribution | Immutable images, packed SDKs, schema/profile manifest, local issuer bootstrap, core and full-Meet-infrastructure presets |

Each release manifest records exact source revisions including working-tree patches, artifact digests, licenses, schema versions, protocol capabilities, tested SDK/server pairs and rollback predecessor. Do not substitute the current upstream version for Suite's inspected dependency without testing. Versions are pinned when building the first release candidate; a research checkout hash is not a deployed version.

## Contracts to implement

### Commands and authority

A consequential operation uses a stable operation identity, project scope, request digest and expected resource version. Persist policy/result and outbox atomically. Duplicate identity and identical digest return the existing outcome; conflicting payload is rejected. Unknown outcomes are queried before creating another operation. The [wire draft](safety-recovery-contract.md) provides purpose-specific proof, replay and callback profiles; convert it into versioned schemas and byte fixtures before exposing endpoints.

Receipts distinguish database acceptance, media enforcement and E2EE completion. Database acceptance is a committed transaction, not a promise that asynchronous off-machine archival has completed. Measure reachable enforcement from that commit, not from a later notification. Archive lag is operational health, not an extra receipt stage.

Grants bind project, subject, endpoint, allowed actions, session/connection identity and expiry. Separate backend, participant, operator, fleet, processor and telemetry credentials. Consumption and connection intent commit together before allocation. Reconnect requires current authorization and fresh proof; replacement must exclude the old attachment/owner. Never expose backend credentials to browsers or put bearer grants in URLs.

Keep the accepted five-minute participant authority, sixty-second owner lease and native enforcement boundaries. A database outage can prevent renewal; a Datum or binlog-archiver outage alone adds no new media kill switch. Database recovery is a separate closed maintenance state. Atlas fencing is still necessary: database recovery cannot physically stop an old worker.

### Datum

Implement dedicated realtime diagnostics/traces schemas and issuer profiles from the [Datum report](research/datum-isolation-retention-design.md). Adopt its bounded collector/query defaults as initial engineering configuration, subject to load qualification. Preserve the five-minute write-token lifetime, renewal at four minutes, key refresh every sixty seconds and hard staleness at 120 seconds from the last successful refresh. Revocation and resource assignment use the report's separate bounded profile; failed refresh never makes state fresh.

Collectors derive project assignment from trusted session state, not client labels. Keep fleet observations separate, strip sensitive content and restrict diagnostic queries to server-resolved project resources. Datum stays write-only; the realtime API owns restricted reads. Retain traces seven days and diagnostics thirty days, with no disposable telemetry backups. Audit and billing records remain in their separately durable owners. Queues have byte/age limits and drop counters; missing observations appear as stale, not zero. Local self-host issuers need no Central identity.

### Billing and processing

Keep event-time project/tariff attribution, generation/sequence identities, direct/TURN segmentation and immutable usage revisions. Adopt the [Central report](research/central-readiness-retention-design.md) as the migration starting point: historical service obligations, all-service readiness, immutable invoice snapshots, durable scheduling and effective finalization receipts. Every drafting entry point must use the gate. Finalization callbacks are hints backed by an authenticated receipt query; replay or missed delivery cannot restart retention.

Processing jobs carry immutable source/configuration/output identity and separate attempts. Commit source only after the selected regional store confirms required durability. Publish usable artifacts idempotently; retain original job ownership through retries and Suite migration. A failed video output cannot discard a usable paired transcript. Cancellation/deletion checks precede publication. A custom processor receives only declared tracks/outputs; model-provider credentials and storage credentials never go to meeting clients.

### Recovery and upgrades

Use the same main-database transaction to persist bans/deletion intents and their delivery work. Archive binlogs off-machine continuously and retain a complete chain from retained backups. Keep archive inventory, coordinates/checksums and access separate enough that loss of the database host does not destroy both. Define storage limits and alerts; do not delete unarchived logs silently. Backup/log retention must respect the accepted thirty-five-day backup ceiling and disclosed financial exceptions.

Recovery procedure: isolate the restored deployment; fence old database writers and media owners; prepare the backup and replay the verified continuous binlog chain; record the last recoverable position/time and possible missing interval; invalidate uncertain authority and reconcile restrictions/deletions, unfinished jobs and external payments; verify purge and project access before reopening. A fresh deployment identity alone is not fencing. Unknown bans/deletions in a lost tail cannot be invented: hold affected scope pending explicit operator resolution. Waive unsubstantiated usage; query the payment provider before retrying an uncertain charge.

Target archive lag is at most five minutes and a recoverable-database restore drill at most one hour, without a zero-loss or regional-disaster guarantee. Monitor and drill these targets. Keep the archive off the call-renewal path. Restores do not serve as routine software rollback.

Use new-session canaries, additive migrations and the accepted twenty-four-hour drain for updates. Rollback changes new-session placement to a compatible predecessor; existing sessions and jobs retain their routes. Drop schema only after old consumers and the rollback window are retired. Initial release qualification covers cold launches and drained replacement. Live-memory migration/snapshot resume remains unsupported until safe lifecycle enforcement is demonstrated; do not add transparent migration to the launch promise.

## Implementation phases

### Phase A Independent call and reproducible foundations

Owners: realtime and SDK. Create the workspace/artifact manifest, core resource migrations, local bootstrap and version negotiation. Build an independent example app with its own backend identity, two endpoints, camera/audio/screenshare, join/leave and explicit authorization errors. Package the core SDK and consume the packed artifact from outside the workspace. Add baseline bounded Datum observations and required TURN paths.

Exit: a clean installation makes a direct and relayed call without Suite, Suite Cloud or a Central account; another project cannot join/read its resources; SSR/import does not capture devices or open sockets. This is a development slice, not production readiness.

### Phase B Authority and native enforcement

Owners: realtime security, media and Atlas. Implement durable operations/outbox, grants/enrollment/reconnect, scoped moderation, native deadlines and the concrete execution/fencing adapter. Convert the [Atlas contract](research/atlas-media-fencing-contract.md) into a narrow adapter and executable fixtures. Start with one qualified provider/path; ambiguous stop means no replacement. Implement ordinary E2EE and independent review of identity/membership binding before enabling it for customers.

Exit: a stalled Node process cannot extend forwarding; delayed renewal cannot revive expired authority; remove/ban/end semantics are observable; replay and cross-project proofs fail; a partitioned old owner cannot coexist with its replacement. E2EE removal pauses/rekeys without plaintext fallback. If the platform cannot supply fencing proof, replacement remains unavailable—do not label it seamless failover.

### Phase C Metering and Central integration

Owners: relay, billing and Central. Implement normalized direct/TURN counters, durable attributed ledger/spool, revision/seal APIs, service-only enrollment and all invoice readiness paths. Test with synthetic tariffs; production prices are not needed to implement accounting. Preserve the accepted distinction between ordinary budgets and a qualified hard cap.

Exit: switching network paths counts each eligible leg once; duplicates/reordering/resets/crashes cannot inflate charges; unprovable tails are waived; a service-only customer receives the correct invoice; delayed/unknown payment outcomes cannot cause duplicate charges. Reconcile ledger quantities with known traffic fixtures and Central snapshots.

### Phase D Optional processing and full Meet integration

Owners: processing, Suite and Suite Cloud. Build separate Shared Stage, live-speech and batch pools through the public processor interface. Preserve the [Suite feature inventory](sdk-migration-distribution.md), Original Transcript behavior, Room Owner Drive access and independent output choices. Add React/Vue/UI packages and a second independent example consuming processing. Suite Cloud provisions per-site/environment projects using scoped credentials.

Exit: full Meet parity inventory passes; captions and compatible transcript persistence share work without duplicate inference charge; worker failure does not stop the call; lost uncommitted source produces explicit gaps; committed managed source survives the qualified storage failure; cancellation and duplicate callbacks cannot resurrect artifacts. Managed E2EE processing stays disabled. Raw-track output does not block initial cutover.

### Phase E Deployment and operational qualification

Owners: release, Atlas, Datum and operators. Package both installation presets, configure private/local issuer bootstrap, regional storage, backups and binlog archiving. Implement canary, drain, rollback, capacity-based admission and reserve-aware scaling. Publish operating dashboards for saturation, authority failures, TURN usage, meter gaps, processing backlog, stale telemetry and archive lag. Each alert needs an operator action and owner.

Exit: the declared workload/endurance and direct/TURN network matrix pass; measured reserve accommodates the largest admitted node failure; restore and missing-binlog drills behave honestly; upgrade/rollback preserves session/job routing; Datum outage does not terminate calls. Verify actual failure domains and cold-start times. Publish measured limits only.

### Phase F Site migration and controlled beta

Owners: Suite and service operators. Run feature acceptance against the existing backend, then enable the new backend for new sessions on selected sites. Persist the chosen route per session. Existing sessions and pending jobs finish on their original owner. Roll back new-session selection without rewriting active routes, identities, Calendar links or artifacts.

Exit: joining late and reconnecting follow the original session route; no silent fallback/double connection; operators can diagnose and reconcile partial jobs and invoices. Limit the beta to a qualified region and admitted workloads; no SLA claim. Independent self-host and non-Suite acceptance journeys must also pass.

### Phase G Paid release

Owners: commercial, Central records owner, security and service operations. Approve actual connection/GB and processing/storage rates, allowances, custom-processor transport treatment, rounding/dispute terms and compact-financial retention. Finish applicable independent security review and all blocking release evidence. Publish supported versions, limits, retention and operational responsibilities.

Exit: reviewed rate cards and retention policy plus the signed release evidence bundle. If a feature fails qualification, keep that feature unavailable or hold release; do not reduce an accepted safety promise silently.

## Dependencies and parallel work

A precedes the end-to-end B and C tests. B and C can proceed concurrently once their common identity/operation schemas are fixed. D uses B's processor authority and C's metering identity; UI extraction can start earlier. Deployment tooling and recovery work in E can start alongside B/C, but E cannot pass until all selected components are integrated. F follows parity and operational qualification. G follows beta evidence and commercial approval. These are dependency gates, not estimated calendar durations.

## Evidence and completion

For every gate retain artifact digests, configuration, workload, expected behavior, observed result and failure logs. Unit tests cover deterministic rules; integration/fault tests cover real transaction, packet and process boundaries. Benchmark results set capacity fields, never guessed numeric defaults. See the [release evidence register](handoff-gates.md) for the detailed failure matrix.

The first implementation work item is Phase A's independent call. Before code begins, assign component owners and pin the initial release manifest. Exact route spelling, repository/registry names and library patch versions are engineering setup; changing isolation, acknowledged durability, pricing, external data processing or user-visible guarantees requires revisiting the owning decision. The planning map remains open for final handoff acceptance; no source implementation or runtime qualification is claimed here.
