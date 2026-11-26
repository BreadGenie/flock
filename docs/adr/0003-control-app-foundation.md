---
status: accepted
---

# Standalone Control owns durable authority

Use a standalone Frappe app on Jetbridge-owned MariaDB with a private protocol-1 WSGI API and disposable Redis cache, replacing the local SQLite authority store. Gateway owns WebSocket, media, and TURN issuance, while Control derives project scope from backend credentials and commits scoped operations, grant consumption and Connection Intent before allocation, with replay keyed by stable operation ID and canonical request digest. Keep shared DocType identities and the transaction interface additive so authority and metering can evolve independently.

## Consequences

- Authority owns grants, project policy, operations, enforcement, leases and native deadlines under Control's `authority/` and the gateway, including private API routing.
- Metering owns usage identities, checkpoints, durable delivery, ledger and the Central adapter under Control's and the gateway's `metering/`. It uses the shared `authority.operations.execute` transaction and trusted lifecycle identities.
- Shared schemas, migrations/hooks, entry-point dispatch and release wiring are integration points. Keep database commits at the request boundary and apply changes additively.
