# 0031 — Defer Jetbridge media E2EE

Accepted 2026-11-22. Jetbridge media E2EE is deferred from the launch promise.
Suite Meet keeps E2EE rooms on its own SFU until Jetbridge implements and
qualifies media E2EE. This amends the launch requirements in [the service spec](../spec.md) and [the launch contract](../issues/04-launch-contract.md).

The public session ensure and grant routes reject `e2ee_required: true` with
HTTP 422 and `e2ee_unsupported` before allocating anything or emitting events.
Persisted sessions that require E2EE refuse media admission and renewal.
The existing server-side processing refusals still apply.
