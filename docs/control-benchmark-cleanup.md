# Local benchmark fixture custody and cleanup

Run `./scripts/control-bench.sh cleanup-bench --optimize` to remove completed
throughput fixtures and return their table space to the filesystem. This uses
only the owned control site under `.dev/control-bench`, preserving Central's
separate site and the pilot. It does not reset the development site.

We retain the shared site because recreating it would discard non-benchmark
projects and custody evidence. Cleanup instead requires the exact generated
`throughput-<32 hex digits>` name, only `throughput-bench` execution owners and
`bench-<integer>` rooms, no backend credential or site binding, and no pending,
deferred, active, restart-tail or retained observation evidence in any owned
SQLite spool. An unreadable spool fails closed. Retained fixtures are reported;
the operator must finish their ordinary delivery before retrying cleanup.

The benchmark holds `.dev/throughput-bench.lock` for fixture creation, sampling,
normal delivery and cleanup. The cleanup subcommand takes the same lock. Each
fixture is removed transactionally under its Project lock, including Usage
Sequence rows via the fixture's Usage Generations and all project-scoped control
rows. Project indexes on Outbox and Grant prevent broad scans from conflicting
with normal fleet writes. Transient database conflicts retry a fresh transaction
at most three times. OPTIMIZE runs only after deletion commits and rebuilds the
affected tables; ensure sufficient temporary disk space first.

The throughput benchmark cleans up in `finally` even when assertions fail; it
retains its fixture whenever pending evidence remains. Its acknowledged SQLite
spool and printed totals remain available for review. A killed benchmark leaves
fixtures for the explicit cleanup command. The local Central real-call fixture
also removes its control rows and ephemeral credential after browser teardown
and ordinary spool delivery. It requires its exact generated UUID name and its
own matching credential, refuses site bindings, and retains pending usage. Its
sealed-call report and Central rollups remain available as qualification evidence.

Node fixtures now tear down their database projects and directory after their
owned HTTP server and worker drain. `control-bench.sh cleanup-node` prunes legacy
`.dev/node-control/<12 hex>` fixtures: it requires both exact generated project
names and matching backend credential hashes, refuses site bindings, protects
live process references/owner PIDs and recent legacy directories, and retains any
pending/active/observation usage. Unknown or unreadable evidence fails closed.
Cleanup serializes per directory under a shared file lock, uses READ COMMITTED,
and retries transient transaction conflicts three times. Backend Credential's
project index keeps deletion from locking unrelated credentials. Logs report
retained reasons without credential values. Retained fixtures can be retried
only after their ordinary delivery completes.

Long-lived source cursor custody is a separate capacity budget from pending
records. `JETBRIDGE_METERING_MAX_CURSORS` configures the gateway's retained-source
limit (positive integer, at most 10,000,000; gateway default 100,000). The local
`dev.sh` profile explicitly reserves 1,000,000 after the existing dev spool reached
100,000 sources. This sizes retained identity metadata; it changes neither the
pending record/byte limits nor billing/sequence validation. Health exposes
`cursors.used`, `limit` and `full`; `check-stack.sh` refuses a full cursor budget
even with zero pending records. Size the budget before exhaustion and preserve
all existing high-water marks. Increasing a budget and restarting drains retained
observations through ordinary delivery. Never clear cursors to free capacity.
