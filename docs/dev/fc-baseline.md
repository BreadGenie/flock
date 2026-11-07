# Local Atlas / Central baseline

Verified 2026-11-05, about 20:20 UTC. Five core services are running on loopback and are left running. Central ping passes. Atlas's unauthenticated ping is deliberately forbidden; its public API docs and JWKS pass. This is a local control-plane baseline, not a working Metal/VM deployment.

## Lifecycle

The executable [fc-baseline.sh](../../scripts/fc-baseline.sh) contains the exact process argument arrays, working directories and environment adjustments. It launches existing installations only; it never edits bench files, installs dependencies, migrates, enrolls, patches or provisions anything. Normal service startup/runtime writes (database recovery/temp files, Frappe logs/cache and request error logs) still occur in the existing runtime.

Commands executed to start and inspect, runnable from any directory:

```sh
/home/t3code/projects/jetbridge/scripts/fc-baseline.sh start
/home/t3code/projects/jetbridge/scripts/fc-baseline.sh status
```

To stop only this script's processes, in reverse dependency order:

```sh
/home/t3code/projects/jetbridge/scripts/fc-baseline.sh stop
```

Stop is provided but was **not executed**, to leave this baseline running. It sends SIGTERM to recorded process groups, checks PID/start-time/executable identity, waits up to 30 seconds per service, and never escalates to SIGKILL. Start refuses an occupied, unowned port rather than taking over or stopping its process. Repeated start on the running baseline was verified to preserve PIDs. Status reports process ownership and listeners, not application health; use the probes below for health. Children run in detached sessions and survive the launcher exiting.

All launcher-created logs, ownership/PID records, Redis persistence and the MariaDB socket are under `/home/t3code/projects/jetbridge/.dev/fc-baseline/`, which is gitignored. Ownership records are `<service>.json` (PID, start time and resolved executable). Service stdout/stderr is appended to `<service>.log`; sanitized HTTP/Redis observations are in `health.json`. Lifecycle operations use `lifecycle.lock`. The script does not use `fc-services.py start`, since that also starts prohibited tunnels/router processes.

### Differences from the existing launcher

Based on `/home/t3code/projects/exp/scripts/fc-services.py` and `/home/t3code/projects/exp/docs/fc-ci-local-setup.md`:

- MariaDB uses the same bundled 11.8.6 binary, existing `fc-bench/mysql-11.8` datadir, loopback port 3308, charset/collation and 256 MiB InnoDB buffer pool. Only socket and PID paths move to Jetbridge. Existing sites connect by TCP, so no site configuration change is needed.
- Redis reads the same `config/redis_cache.conf` and `config/redis_queue.conf`, including their existing ACL references, without reading ACL contents ourselves. Command-line overrides relocate `dir` and `pidfile` to Jetbridge, keep the processes in the foreground, and log to redirected stdout. Queue snapshots now belong to this baseline directory; old bench-directory snapshots are neither loaded nor changed. Existing Redis RDB files were not copied. Cache retains the configured disabled snapshots; queue retains its configured/default persistence behavior.
- Redis's existing executable is pinned to `/home/t3code/.local/opt/system/usr/bin/redis-server`. Only Redis receives `LD_LIBRARY_PATH=/home/t3code/.local/opt/system/usr/lib/x86_64-linux-gnu`, because its already-installed `liblzf.so.1` is outside the default loader path. No library was installed or modified.
- Web processes use the same bench Python, `-m frappe.utils.bench_helper frappe --site SITE serve --host 127.0.0.1 --port PORT --noreload`, with `cwd=fc-bench/sites`. Database and Redis use `cwd=fc-bench`.
- Proxy environment variables (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and lowercase forms) are removed from child environments. `NO_PROXY`/`no_proxy` includes the two loopback names and both site hosts. In particular no router-based `HTTPS_PROXY` is added. This is not an outbound firewall: future application calls could still contact remote services directly.
- Worker and scheduler are omitted: neither is needed for the verified synchronous HTTP surfaces, and running them could execute existing queued/scheduled infrastructure work. Socket.IO, asset watch, Runway controller, SSH tunnels, SOCKS proxy and Metal control router are omitted.

No file under `exp/fc-bench`, `exp/runway`, `exp/central-runway` or `exp/scripts` was manually edited. No credentials were read or printed. No authenticated mutation or remote-host command was issued. No sudo, Docker, migrations, enrollment helpers or application patches were used. No Git commit was made.

## Runtime identity and health

| Service | PID at verification | Listener | Result |
| --- | --- | --- | --- |
| MariaDB | 9465 | 127.0.0.1:3308 | 11.8.6 ready for connections; TCP handshake/auth rejection verified |
| Redis cache | 9480 | 127.0.0.1:13002 | RESP `PING` returns `+PONG` |
| Redis queue | 9486 | 127.0.0.1:11002 | RESP `PING` returns `+PONG` |
| Atlas web | 9010 | 127.0.0.1:8002 | Public docs/JWKS 200; guest ping 403 |
| Central web | 9056 | 127.0.0.1:8003 | Ping 200, `{"message":"pong"}` |

Identity was checked through `ps`, `/proc/PID/exe`, process start times and `ss -ltnp`, rather than trusting a port alone. MariaDB resolves to `fc-bench/vendor/mariadb-11.8.6-linux-systemd-x86_64/bin/mariadbd`. Both web processes execute the bench Python command above; the interpreter resolves to `/home/t3code/.local/share/uv/python/cpython-3.14.7-linux-x86_64-gnu/bin/python3.14`.

The installed `redis-server` is a symlink to `redis-check-rdb` in the same directory (a shared Redis executable). `/proc/PID/exe` therefore reports `redis-check-rdb`; this is expected for this installation. `redis-server --version` with the local library path reports Redis 7.0.15, both running process names are `redis-server`, and both answer the Redis protocol.

The exact requested ping probes were run after database startup (with `--noproxy '*'` to ensure loopback routing):

```sh
curl --noproxy '*' -H 'Host: atlas.localhost' http://127.0.0.1:8002/api/method/ping
curl --noproxy '*' -H 'Host: central.localhost' http://127.0.0.1:8003/api/method/ping
```

Atlas returns HTTP 403 `PermissionError`, **not pong**. This is explained by `fc-bench/apps/atlas/atlas/auth/request.py`: guest paths exclude ping, while `/api/atlas/docs` and `/api/atlas/jwks.json` are allowed. Both public routes returned 200. No authentication bypass, credential retrieval or configuration change was attempted to force a pong.

MariaDB logs say `ready for connections`, version `11.8.6-MariaDB`. A passwordless root TCP probe using bundled `mariadb-admin --no-defaults --protocol=tcp --host=127.0.0.1 --port=3308 --user=root --skip-password ping` reached the server and received `Access denied ... (using password: NO)`. A read-only `SELECT VERSION(), 1` with the same connection options was likewise denied. Standalone authenticated SQL is therefore **not verified**; Central's successful Frappe ping and Atlas's application-level authorization response demonstrate their existing database connections work. No passwords or site-config secrets were inspected to perform the check.

### Startup observations

Initial web probes returned 500 while the database/Redis processes were unavailable; probes after startup returned the results above. Initial Redis starts failed with missing `liblzf.so.1`; `ldd` isolated that missing dependency and an existing local library path resolved it via the launcher environment only.

An initial draft of the Jetbridge launcher also added `--upgrade=NONE` to MariaDB. This server rejected it as an unknown variable and exited. That unsupported flag was removed from the new script; it is absent from the final invocation. The next startup with the existing launcher's database arguments succeeded. No datadir/version compatibility failure was observed, and no datadir replacement, restore, upgrade command or migration was performed. Logs retain the failed attempt and successful startup for review.

Both Redis instances warn that memory overcommit is disabled and background saving/replication may fail under memory pressure. No sysctl or host configuration was changed. MariaDB also logs aborted unauthenticated connections from port probes; these do not indicate a startup failure.

At final inspection there were no listeners on 19080, 19082, 19091, 19092 or 18002 and no matching Metal router/tunnel or Runway controller process. No remote health probes were made.

## API surfaces usable without Metal tunnels

Runtime checks used unauthenticated GET requests only. Protected-route responses prove reachability/auth enforcement, **not** successful authenticated business operations or existing catalog/Team/Project data.

| Surface | Observed result | Meaning |
| --- | --- | --- |
| Central `/api/method/ping` | 200 pong | Local web/database health |
| Atlas `/api/atlas/docs` and `/api/atlas/jwks.json` | 200 | Local API discovery and public signing-key publication |
| Central `/api/method/central.api.pilot.heartbeat` | 401 AuthenticationError | Pilot route is reachable; valid Pilot credential required |
| Central `/api/method/central.billing.api.dashboard.projects.list_projects` | 403 PermissionError | Local Project route is reachable; authorized user/Team required |
| Central `/api/method/central.billing.api.billing_api.list_service_plans` | 401 AuthenticationError | Metering/catalog module is reachable; Pilot credential required |

**Tenants:** installed Central allocates an integer `Team.tenant_id` locally (`central/identity/doctype/team/tenant.py` and `team.py`). Creating a Team/tenant identity is conceptually a local database operation rather than a Metal VM operation. It was not attempted or authorized here; do not interpret the missing tunnel as making all identity APIs unavailable. No separate Atlas tenant-creation REST route was established in this inspection.

**VMs:** Atlas exposes VM APIs and locally stored VM listings; `atlas/api/routes/virtual_machines.py:list_virtual_machines` explicitly states that listing does not contact the host. Central's `AtlasClient.for_team` requires `server:view` (or the requested capability), resolves the Team's tenant, and uses signed regional credentials. These local control-plane paths could support read-only integration with valid credentials and correct regional configuration. Creating/starting usable VMs still needs healthy reachable Metal, image/artifact transport, placement capacity and background reconciliation; none is provided or verified by this baseline. Do not call VM creation as a health check: even an ultimately unsuccessful operation can persist intents and queue work. Workers/scheduler are stopped, and the configured reverse artifact path on 18002 is absent.

## Realistic Jetbridge integration

1. **User/Team/Project adapter:** use an explicitly supplied Central service-user API key/secret with standard Frappe `Authorization: token <api_key>:<api_secret>` and least-privilege Team capabilities. Existing credential material was not retrieved or validated. User authentication does not grant Team access automatically. `central/api/teams.py` provides guarded Team member/role reads; normal permission-checked Frappe Team resource reads are another potential adapter surface. `central.billing.api.dashboard.projects.list_projects` resolves Team access with `billing:view`. These source-verified database-backed reads need no Metal tunnel, but authenticated responses and actual records remain unverified.
2. **Service/Pilot adapter:** existing `X-Pilot-Token` authentication resolves a Team-bound, active, unexpired Pilot Credential, optionally linked to a server/audience (`central/api/pilot.py`, `central/infrastructure/doctype/pilot_credential/pilot_credential.py`). A Frappe user API key is a different credential and does not replace this header on Pilot-protected endpoints. Even valid Pilot GETs stamp `last_used_at`, so none were attempted under the no-data-change scope. Do not run enrollment or mint/rotate credentials as part of baseline startup.
3. **Metering adapter:** `/api/method/central.billing.api.billing_api.*` is the local HTTP family implemented in `central/billing/api/billing_api.py`. GETs include `list_service_plans`, `get_service_subscription`, `check_service_allowance`; POSTs include `subscribe_service` and `report_usage(service, quantity, cluster=None, sequence=0, period=None)`. These use Pilot credentials and derive Team from the credential. Subscription requires billing setup/catalog state; reporting requires an existing subscribed service/open billing context. Such billing operations do not inherently require VM provisioning, but were not exercised or prepared. `report_usage` replaces period totals for authoritative families and accumulates advancing-sequence deltas for incremental families. Keep a durable Jetbridge usage ledger/sequence and retry policy; this is not a complete per-session media accounting contract.
4. **Independent media development:** run Jetbridge's SFU/signaling and its own project/room/session authorization locally. Central billing Projects group costs within a Team; Pilot credentials are Team-scoped. Neither supplies Jetbridge project isolation or participant join grants. Team/Project identity mapping and a later usage adapter are realistic uses of this baseline. Deploying the SFU into Atlas VMs, testing regional UDP/public networking, remote image downloads, and end-to-end Runway workflows are outside it.

Read the existing recon at `docs/research/runway-dev-recon.md` section 1 and the historical setup notes before extending this baseline. This report separates live checks from source-derived possibilities; it does not claim enrollment, credentials, subscriptions, prices, remote Metal or VM execution have been validated.
