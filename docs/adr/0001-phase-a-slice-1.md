---
status: superseded by ADR-0003
---

# Local direct-call foundation

The initial development slice put control and direct UDP media in Node with SQLite and a local signer, kept browser lifecycle in an inert-on-import SDK, and used a separate demo backend to exercise project-scoped admission against a packed SDK. Grants were locally signed, single-use, and limited to five minutes, with process-local replay and a two-connection room cap for the loopback Chromium qualification. [ADR 0003](0003-control-app-foundation.md) replaced the SQLite and signer stand-in.
