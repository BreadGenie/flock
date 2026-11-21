# Jetbridge

Realtime media platform service for FCV2 (Atlas, Central): an SFU plus TURN with project-scoped access and SDKs. Suite Meet will eventually be built on these primitives.

## TURN and public development call

Build pinned native dependencies without sudo (logs/builds stay in `.dev/`):

```bash
./scripts/build-coturn.sh >.dev/build-coturn.log 2>&1
./scripts/dev.sh stop
./scripts/dev.sh start --public
cat .dev/public-url
```

Open the printed HTTPS URL from two browsers, use the same room and different subjects, Join, Camera and Mic. Direct media targets **103.48.90.246 UDP 50000 + home Worker index** (50000–50002 with the default three Workers on this four-core host). Append `?ice=relay&turn=udp` or `?ice=relay&turn=tcp` to force TURN. TLS uses `turn=tls` but the generated self-signed certificate is not suitable for ordinary browser trust. The tunnel carries demo/signaling only; media still needs reachable inbound ports. This is a public synthetic demo with open alpha admission: anyone knowing its URL can request a demo grant. Use synthetic media and stop it when finished.

`./scripts/dev.sh start` keeps the loopback media profile and starts stock TURN and its expiry supervisor if built. SDK clients can use `new Call({iceTransportPolicy:'relay', turnTransport:'udp'})`; iceServers arrive only in authenticated join responses. Diagnostics: `await window.jetbridge.selectedCandidates()` and `await window.jetbridge.inboundStats()`.
Media lifecycle, opt-in recovery and renewal: [SDK lifecycle](docs/stability-sdk-lifecycle.md). Qualification: [stability batch A evidence](docs/stability-batch-a-evidence.md).


Additional environment configuration: `PUBLIC_IP` (103.48.90.246), `TURN_LISTEN_IP` (172.16.0.2 public / 127.0.0.1 local), `TURN_PORT` (3478 UDP/TCP), `TURN_TLS_PORT` (5349 TLS), `TURN_CLI_PORT` (5766 loopback), `TURN_MIN_PORT`/`TURN_MAX_PORT` (50200/50400 UDP relay), `TURN_URLS` (comma-separated URLs), `CLOUDFLARED_BIN` (installed executable or detected T3 tool), `TUNNEL_METRICS_PORT` (7890 loopback), `BUILD_JOBS` (4). Media bind/announced IP overrides below still apply. Public inbound NAT must preserve the listener and relay ports. All secrets, keys and generated configuration remain ignored under `.dev/`; TURN secret/key/config are mode 0600. Logs/PIDs also include `turn` and `tunnel`.

Reproduction and honest reachability limits: [TURN/public evidence](docs/turn-public-evidence.md). Build provenance, peer allow rule, certificate behavior and security limitations: [decision 0002](docs/decisions/0002-turn-public.md).

## Local direct call

First slice of Phase A. Independent Node/mediasoup gateway, core browser SDK, and a demo with its own admission backend. No Suite, Central, Atlas, Docker or sudo required. This is a local development call, not the full Phase A release or a production service.

Initialize the control bench once with `./scripts/control-bench.sh init` (uv, Python 3.14, MariaDB 11.8 and Redis required). `dev.sh start` also initializes it when absent. Run migrations with `./scripts/control-bench.sh migrate` and Python tests with `./scripts/control-bench.sh test`. The independent MariaDB datadir/socket and Frappe site stay in `.dev/control-bench/`. Configuration: `CONTROL_PORT=8020`, `CONTROL_DB_PORT=3320`, `CONTROL_REDIS_PORT=13320`, `CONTROL_MARIADB_HOME` (binary distribution path), `CONTROL_REDIS_LIBS` (optional shared-library path), `CONTROL_URL` (gateway target). Stop before changing ports; rerun init to update Redis config, and update the private site config if changing an existing database port. No other bench state is reused.

From this directory, using Node **24.21.0** and Yarn **1.22.22**:

```bash
./scripts/install.sh
./scripts/dev.sh start
./scripts/dev.sh status
```

Open **http://127.0.0.1:7881** in two browser tabs. Use the same room and different identities, click Join in each, then Camera and Mic. Remote tracks play automatically when browser policy allows; interact with the page to enable audio if necessary. Share screen / Stop sharing and Leave are explicit controls. Rejoin requests a fresh grant. Grants expire after at most five minutes. Raw signaling `renew` consumes a fresh backend-issued grant while old authority is still live; the demo does not automatically renew. Native packet gates also enforce sixty-second owner leases independently of Node. See [Phase B decision](docs/decisions/0004-phase-b-authority.md) for qualification limits.

```bash
yarn test
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 yarn test:browser
./scripts/dev.sh stop
```

`yarn test` uses HTTP 7888 and UDP 50099 (override `TEST_SERVER_PORT` / `TEST_RTC_PORT`) and checks grant verification/scope, a real worker/gateway's cross-project join/read/signaling and expiry behavior, and **installed packed SDK** SSR inertness. `yarn test:browser` requires the stack running. It uses Chromium fake devices, verifies increasing inbound audio/video RTP bytes on both clients, screen-track delivery/removal, leave/rejoin and typed authorization errors. On this Ubuntu 26.04 host, Playwright 1.58.2 does not recognize the platform. Install its pinned browser with `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 yarn playwright install chromium` and use the same override for the test command above. This exercises the Ubuntu 24.04 browser artifact locally; it is not broad Ubuntu 26.04 qualification. On a natively supported host, omit the override. Report missing OS dependencies instead of using sudo.

Logs and PIDs are `.dev/{server,demo}.{log,pid}`. Durable state lives in the standalone Frappe/MariaDB control bench under `.dev/control-bench/`; generated local credentials are in `.dev/data/`. Preserve both across restarts. Do not commit or serve credentials. The local demo admission policy grants alpha membership to any local visitor: replace this with application user authentication before using real users.

Configuration is inherited by `scripts/dev.sh`:

| Variable                        | Default                                       |
| ------------------------------- | --------------------------------------------- |
| `SERVER_PORT`                   | 7880 (loopback HTTP/WebSocket)                |
| `DEMO_PORT`                     | 7881 (loopback demo backend/static page)      |
| `RTC_PORT`                      | 50000 (Worker 0; other Workers use base + index) |
| `JETBRIDGE_WORKERS`             | available CPU cores minus one, minimum one |
| `RTC_MIN_PORT` / `RTC_MAX_PORT` | 51000 / 51999 (internal loopback pipe sockets) |
| `RTC_LISTEN_IP`                 | 127.0.0.1                                     |
| `RTC_ANNOUNCED_IP`              | 127.0.0.1                                     |
| `JETBRIDGE_DATA_DIR`            | repository `.dev/data`                        |
| `JETBRIDGE_CREDENTIALS`         | data directory `backend-alpha.json`           |

Keep the ports distinct. Each Worker has one UDP WebRtcServer and advertises its assigned base-plus-index port; make every configured endpoint port reachable. Production endpoint ports reject the TURN relay range 50200–50400 and isolated fixture block 50090–50199. Internal demand-owned pipes bind loopback sockets in the auxiliary range. Participant reservations choose the least-loaded healthy Worker; the default leaves a core for signaling/control and does not establish capacity. Ordinary production rooms default to 25 participants; `JETBRIDGE_ROOM_PARTICIPANT_LIMIT` accepts an integer from 2 to 25. The next join receives `room_full`. See [group-call qualification](docs/group-calls-evidence.md) for the measured workload and limits. See [same-host execution](docs/decisions/0010-same-host-execution-shards.md) and [batch 5 evidence](docs/scale-batch-5-evidence.md). Changing public addresses alone does not qualify a remote call; HTTPS/WSS, NAT and firewall qualification for the public profile is recorded separately in the TURN/public evidence.

The SDK workspace is compiled and **npm packed** to `artifacts/jetbridge-sdk-core-0.1.0.tgz`. The demo is deliberately excluded from Yarn workspaces, has its own package-lock, and installs this file rather than a workspace link. Rebuild with `yarn setup`. After changing SDK source, explicitly refresh the example's packed dependency and lock with `npm --prefix examples/two-person install --force ./artifacts/jetbridge-sdk-core-0.1.0.tgz`, then rebuild the example. Record artifacts with `node scripts/manifest.mjs` after validation.

The Linux x64 install keeps the upstream npm bindings and downloads the pinned Worker
from the private mediasoup fork. Use GitHub CLI authentication with read access
to the repository. For an offline install, cache the verified assets in
`.dev/mediasoup-release/<tag>` or set `JETBRIDGE_MEDIASOUP_RELEASE_DIR` to the
directory containing them. The installer checks the Worker digest before installing. The gateway supervisor
uses Linux pidfds and requires Python 3.13 or later.

To build from source offline, prepare a clean checkout of the fork at the
commit in `scripts/mediasoup-release.json` while you have network access. Run
the fork's development build once to populate npm, Meson subprojects, and the
worker's Python build tools. Retain those caches, the Jetbridge Yarn and demo
npm caches, a pip-capable Python, and the C/C++ compiler. Then install and start
the local stack with:

```bash
JETBRIDGE_MEDIASOUP_SOURCE=/path/to/mediasoup-fork PYTHON=/path/to/python ./scripts/install.sh
JETBRIDGE_MEDIASOUP_LOCAL_BUILD=1 ./scripts/dev.sh start
```

Use the same local-build setting for tests that start a gateway. An ordinary
install takes the release asset path and restores release-hash verification.
See [decision 0027](docs/decisions/0027-mediasoup-fork.md) for the release policy.

The control app issues opaque single-use grants using protocol 1. Backend `POST /v1/grants` derives project from its Bearer credential; `GET /v1/projects/:project/rooms/:room` requires a credential belonging to that project. Browser WebSocket `/signal` accepts a single-use grant in a `join` message, never in the URL. Every signaling resource resolves through the connection's authenticated room and ownership maps.

See [the slice decision](docs/decisions/0001-phase-a-slice-1.md) for deviations and remaining architectural work, and [the manifest](artifacts/manifest.json) for exact pins/digests. Existing architecture documents remain the source of the full service requirements.

Architecture references: [spec](docs/spec.md), [implementation plan](docs/implementation-plan.md), [release gates](docs/handoff-gates.md), [environment survey](docs/research/runway-dev-recon.md), [local Atlas/Central baseline](docs/dev/fc-baseline.md) (`scripts/fc-baseline.sh start|stop|status`).

Repository boundary: never modify the existing Runway/Atlas/Central checkouts or their configuration (`~/projects/exp/fc-bench`, `~/projects/exp/runway`), or Suite. Integrate through adapters in their owning repositories when separately authorized.

Control API, fixed shared identities and parallel Phase B/C ownership: [decision 0003](docs/decisions/0003-control-app-foundation.md). The Node test suite requires the control bench running.
