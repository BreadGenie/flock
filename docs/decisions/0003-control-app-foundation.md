# 0003 — Standalone control app foundation

Accepted for the local development foundation, 2026-11-06. Supersedes 0001's SQLite/HMAC stand-in. This is the common starting point for B and C, not completion of either phase.

## Runtime and ownership

`apps/jetbridge_control` is an independently installable Frappe app. Frappe 17 is pinned to `1bb71e74436a8837b861082cd1b0a6e2901b496d` (the read-only reference bench revision), Python 3.14; `scripts/control-bench.sh` uses uv and bench tooling. MariaDB 11.8.6 uses only `.dev/control-bench/mariadb`, its own socket and TCP 3320. Redis uses 13320 with persistence disabled. The private WSGI service uses Gunicorn on loopback 8020. All three ports are configurable. Existing Atlas/Central sites, configuration and database state are untouched. The permitted vendor MariaDB executable is reused, not its datadir. No sudo or Docker.

The service initializes a Frappe site and migrates ordinary InnoDB DocTypes; it deliberately exposes a narrow WSGI application instead of the Frappe Desk/generic document API. Redis is disposable Frappe cache only. No background queue or outbox delivery worker is required for this foundation. Outbox delivery/reconciliation belongs to B.

Backend-facing `POST /v1/grants` and `GET /v1/projects/:project/rooms/:room` remain on Node, proxied via `packages/server/src/store.ts`. Backend authentication and durable room/grant changes happen in control. Participant counts remain the gateway's local observation. Node retains WebSocket/media ownership and TURN REST credential issuance after successful admission. There is no SQLite import, database or fallback path. Existing Phase A development rooms are not imported; alpha/beta credentials are preserved by the local bootstrap. Old ignored SQLite files may be removed manually; they are never opened.

`bootstrap.py` alone creates alpha/beta and hashed backend credential records. `.dev/data/backend-{alpha,beta}.json` and `credentials.json` are 0600. The gateway reads a separate 0600 `.dev/data/fleet-secret`; backend and participant credentials cannot authenticate the private API. Backend hashes use SHA-256 over random 256-bit credentials (not human passwords). Status active/rotating permits authentication; revoked denies. Rotation/revocation workflows belong to B. This local fleet bearer over loopback is not a production transport or rotation design.

## Protocol 1 and transaction contract

Private routes are POST `/internal/v1/{issue-grant,consume-grant,room,release-connection,operation,health}`. Require `Authorization: Bearer <fleet-secret>` and `X-Jetbridge-Protocol: 1` on every request, including health. JSON bodies are limited to 16 KiB. Backend-scoped routes carry `backend_authorization`; issue carries `request`, room carries `project,room`, operation carries `operation_id`. The service derives scope from the backend credential. Grant consumption carries `token,project,room,protocol` and optional stable `operation_id`; release carries `project,connection,operation_id`. Responses are JSON; rejected authentication/scope/conflicts are 403 with `code,message`, absent resources 404, unexpected transaction failures 500. Remote deployments need authenticated encrypted transport and separately provisioned fleet credentials.

Public issue requests may supply `operation_id` and `expected_resource_version`. Without an operation id the service creates one for backward compatibility. Callers needing retry safety must preserve their operation id and query the authenticated operation endpoint before creating a replacement after an unknown outcome. Gateway admission has no automatic retry on an ambiguous control timeout. The private operation query is sufficient for foundation adapters; B owns the public observation API.

`authority/operations.py:execute` is the shared transaction primitive: project-row serialization, project-scoped stable operation id, canonical SHA-256 request digest, optional project resource-version compare, policy callback, accepted result and outbox insertion. It does **not** commit; the request boundary commits everything or rolls back everything on exception. New callbacks must not commit, enqueue external work or swallow transaction errors. Identical id/digest returns the saved outcome before version checking; changed payload/version rejects. Version checking currently uses Project.resource_version, incremented per accepted operation. B may introduce explicit resource-target versions additively. Outbox acceptance is not media enforcement.

Digest encoding v1 is Python `json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)` encoded as UTF-8, SHA-256 hex. Request digest input is `[request, expected_resource_version]`; values must remain ordinary JSON (no floats/nonfinite numbers in identity/version fields). It is server-computed, not a participant proof encoding. Composite database names use the same digest helper over typed identity arrays; project scope is always part of resource identity.

Consumption locks the project and grant, checks scope/protocol/expiry/replay, and writes `Grant.consumed_at`, `Connection Intent`, Operation and Outbox in one transaction **before** router allocation. A supplied consume operation id replays the same receipt; a new operation attempting the used grant is rejected. Connection release records durable released intent and outbox work; failed notification is logged, not represented as successful media enforcement. Crashed/failed allocation can leave an intended connection for B's reconciliation. The gateway's two-participant and single-subject memory checks remain development limits, not distributed admission guarantees.

## Fixed shared identities

DocTypes live under `jetbridge_control/control/doctype/<snake_name>/`.

| DocType | Identity / relationship |
| --- | --- |
| Project | Stable project name, resource version, status |
| Backend Credential | Secret hash identity; project, active/rotating/revoked, timestamps |
| Room | Unique `(project, room_id)`, version/status |
| Session | Unique `(project, session_id, incarnation)`; room link, version/status. Bootstrap uses room-derived stable session_id and incarnation 1 |
| Grant | Random jti, unique opaque-token hash; project/subject/endpoint/actions/session/connection/expiry/consumed_at; authoritative saved claims |
| Connection Intent | Unique `(project, connection_id)`; session/subject/endpoint/grant, status and authority expiry |
| Operation | Unique `(project, operation_id)`; digest, expected version, status/result |
| Outbox | Operation-linked durable delivery payload; foundation creates one row per operation |
| Execution Assignment | Project/session, node/worker, generation and lease expiry; schema only |
| Usage Generation | Unique `(project, source_id, boot_id, execution_generation, leg_type)`; session link; direct/turn leg |
| Usage Sequence | Unique `(generation, sequence)` with request digest; schema only |
| Usage Ledger Entry | Unique `(usage_generation, sequence)`; project/session/leg/execution generation, quantity/unit/event-time window |

Execution generations and source/boot identities are opaque immutable strings, never inferred from wall time. Execution Assignment additionally has unique `(project, session, generation)`. Sequence values are canonical unsigned decimal **strings** (no JS precision loss); quantities are decimal strings, with interpretation/validation owned by C. Event windows are UTC DATETIME values. C must validate cross-field attribution before insertion. Ledger documents reject edits/deletes through the ORM; corrections require appended records. Database administrators and raw SQL are privileged and can bypass ORM rules. No counters, billing totals, sequence acceptance, tariffs, revisions/seals or Central logic are implemented here.

## Parallel branch ownership map

The common schema and transaction primitive above are frozen interfaces. Extend additively; do not independently rename shared fields or change their meaning.

| Phase B owns | Files / extension points |
| --- | --- |
| Authority, grants, reconnect, moderation, operation enforcement/delivery | `jetbridge_control/authority/**`, including `grants.py`, `operations.py`; new authority tests `tests/test_authority_*.py` |
| Project/Backend Credential/Room/Session/Grant/Connection Intent/Operation/Outbox/Execution Assignment DocTypes | Corresponding directories under `control/doctype`; new authority DocTypes as needed |
| Gateway, native deadlines, execution leases/fencing | `packages/server/src/**` (including control adapter `store.ts` and `turn.ts`), new `packages/server/src/authority/**`, `native/**`; authority tests under `tests/` |
| Private API routing/auth and operation query | `jetbridge_control/api.py`; B adds routes for C by dispatching to C's module, without moving C logic here |
| Authority migrations | New `jetbridge_control/authority/migrations/**` and authority-specific patches; preserve `schema.py` foundation indexes |

| Phase C owns | Files / extension points |
| --- | --- |
| Counter normalization/intake, durable spool, ledger acceptance/revisions/seals | `jetbridge_control/metering/**`, new `packages/server/src/metering/**`, new `packages/metering/**`; tests `tests/test_metering_*.py` and `tests/metering*.test.ts` |
| Meter identity and append-only ledger DocTypes | `control/doctype/{usage_generation,usage_sequence,usage_ledger_entry}/**`; new metering DocTypes |
| Central adapter, enrollment, invoice readiness | `jetbridge_control/metering/central/**`; no Central repository edits in this branch |
| Metering migrations | New `jetbridge_control/metering/migrations/**` and metering-specific patches |

C calls `authority.operations.execute` as a shared dependency, without editing it; use a metering-owned acceptance callback and metering-owned outbox topic/payload. C consumes trusted session/connection/execution identity via adapters; it must not add policy to gateway entry points. B emits identity-bearing lifecycle events for C to consume, without implementing counters or changing ledger code. Native deadline changes belong to B; C adds counter work as separate source files/patches rather than editing B's deadline patch. Common `hooks.py`, `schema.py`, `api.py`, `patches.txt`, dev scripts, manifest and package scripts are integration-owner files: B integrates dispatch/hook additions requested by C. Keep each branch's substantive implementation and tests in the designated module directories so merging requires only small wiring changes.

## Validation and limitations

Commands: `./scripts/control-bench.sh init`, `./scripts/control-bench.sh migrate`, `./scripts/control-bench.sh test`, `yarn build`, `yarn test`, `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 yarn test:browser`. The Node suite now needs the control service running. Python tests exercise real MariaDB transactions, durable replay, version/payload conflict and injected rollback. Browser tests exercise the packed SDK and real worker. `./scripts/dev.sh start --public` was confirmed to start all components; then stopped and restarted with `./scripts/dev.sh start`. This is public-profile startup evidence, not a new remote media qualification.

B still owns fresh reconnect proof, restrictions, distributed admission, grant action enforcement, lease issuance/renewal, native expiry and physical fencing. C still owns all metering logic and commercial integration. Binlog archival, recovery qualification, production service authentication and fleet credential rotation are not supplied by this development bench.

Final observed results: Python **5 passed**, Node **6 passed**, Playwright **2 passed**. `yarn build`, repeat `init`, and additive `migrate` succeeded. Logs remain ignored under `.dev/{python-test,node-test,browser-test,control-init,control-reinit,control-migrate,public-start-foundation,local-start-foundation}.log`. The first browser pass exposed a scope-error message mismatch; fixed and both browser cases reran successfully.
