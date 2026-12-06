<div align="center" markdown="1">

<h1>Flock</h1>

**Realtime Calls For Frappe Cloud Apps**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Pull request CI](https://github.com/BreadGenie/flock/actions/workflows/unit-tests.yml/badge.svg)](https://github.com/BreadGenie/flock/actions/workflows/unit-tests.yml)

[Developer Guide](docs/developers/README.md) - [Quickstart](docs/developers/quickstart.md) - [SDK Reference](docs/developers/sdk-reference.md) - [Development](docs/development.md)

</div>

## Flock

Flock is an open-source realtime media platform for FCV2 (Atlas, Central). It runs a mediasoup SFU, a Frappe control app on MariaDB that owns projects, rooms and admission, and Tern, a stock coturn TURN relay. Apps add audio, video and screen sharing with Finch, the browser SDK for plain TypeScript, React and Vue. Suite Meet will be built on these primitives.

> [!WARNING]
> Flock is **alpha** and runs on one machine for local development. Finch packages are not on npm yet, and the backend API (protocol 1) has no compatibility promise.

### Motivation

Suite Meet needs calls, but so do other apps, and they shouldn't have to install Suite to get them. Flock is an independently usable realtime service: any app brings its own identity and policy, gets project-scoped credentials and quotas, and admits users with single-use grants from its own backend. Hosted and self-hosted deployments share the same engine and security rules. Recording and speech processing are optional workers, so core-only users never run them.

### Key Features

- **Your Backend Decides Who Joins**: The browser never sees project credentials. Your server authenticates the user and exchanges a Bearer credential for a single-use grant that lasts at most five minutes.
- **Large Rooms**: Up to 1,000 participants per room, spread across same-host mediasoup Workers with load-aware placement. Large rooms switch to a 16-camera shared stage driven by speakers and moderator spotlight.
- **Meeting Essentials**: Screen sharing, chat, raised hands, reactions, polls, roles, lobby and guest admission, and session-local room data.
- **Recording, Transcription and Live Captions**: Durable processing jobs record the shared stage and produce transcripts. Captions stream live to entitled participants.
- **Resilient Connections**: Signaling resumes on the same connection for 75 seconds after a socket drops, and authority renewal keeps media flowing. TURN relays over UDP, TCP and TLS when direct UDP is blocked.
- **Framework SDKs and UI Kits**: `@finch/core` plus thin React and Vue bindings, with ready-made meeting components in `@finch/react-ui` and `@finch/vue-ui`.

### Under the Hood

- [mediasoup](https://mediasoup.org): The SFU that forwards media between participants.
- [Frappe Framework](https://github.com/frappe/frappe): The control app for projects, rooms, grants, metering and processing jobs.
- [coturn](https://github.com/coturn/coturn): The TURN server behind Tern.
- [mediasoup-client](https://github.com/versatica/mediasoup-client): WebRTC transport in the Finch SDK.

### Repository Layout

| Path | Contents |
| :--- | :------- |
| `packages/server` | Node gateway: signaling, mediasoup Workers, placement |
| `apps/flock_control` | Frappe control app |
| `packages/core`, `react`, `vue`, `react-ui`, `vue-ui` | Finch SDK packages |
| `workers/` | Recording and transcription workers |
| `examples/` | Two-person, React and Vue meeting apps |
| `docs/` | [Specs](docs/specs/), [ADRs](docs/adr/) and the [glossary](GLOSSARY.md) |

## Getting Started (Development)

### Prerequisites

Linux x64, Node **24.21.0**, Yarn **1.22.22**, uv with Python 3.14, MariaDB 11.8 and Redis. Flock runs as native processes; it needs no Docker or sudo. All state stays in the gitignored `.dev/` directory.

### Local Setup

1. Install dependencies, the pinned mediasoup Worker, and build the SDK:
    ```sh
    ./scripts/install.sh
    ```
1. Start the control bench, gateway and demo:
    ```sh
    ./scripts/dev.sh start
    ./scripts/dev.sh status
    ```
1. Open [http://127.0.0.1:7881](http://127.0.0.1:7881) in two browser tabs. Use the same room and different identities, click **Join** in each, then **Camera** and **Mic**.
1. Stop everything when done:
    ```sh
    ./scripts/dev.sh stop
    ```

To build your own app against the local stack, follow the [quickstart](docs/developers/quickstart.md).

### Tests

```sh
yarn test                                                  # Node integration (stack running)
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 yarn test:browser
./scripts/control-bench.sh test                            # control app (Python)
```

Ports, TURN and public tunnels, configuration variables, CI jobs and the mediasoup pin are in [Development](docs/development.md).

## Learn More

1. [Developer guide](docs/developers/README.md): grant flow, backend API, SDK reference, errors and limits.
1. [Service spec](docs/specs/spec.md) and [public contracts](docs/specs/contracts.md).
1. [Architecture decisions](docs/adr/).
1. [Glossary](GLOSSARY.md): Project, Room, Media Session, Subject, Grant and Participant Connection.

## License

[GNU Affero General Public License v3.0 or later](LICENSE).

<br>
<br>
<div align="center">
	<a href="https://frappe.io" target="_blank">
		<picture>
			<source media="(prefers-color-scheme: light)" srcset="https://frappe.io/files/Frappe-black.png">
			<source media="(prefers-color-scheme: dark)" srcset="https://frappe.io/files/Frappe-white.png">
			<img src="https://frappe.io/files/Frappe-black.png" alt="Frappe Technologies" height="28"/>
		</picture>
	</a>
</div>
