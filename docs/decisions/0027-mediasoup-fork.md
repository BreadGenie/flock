# 0027 — Use stock mediasoup with no fork

Jetbridge pins the unmodified upstream mediasoup 3.31.0 Node bindings and
Worker. The gateway and independent supervisor enforce deadlines and close
expired media resources under [decision 0029](0029-gateway-media-authority.md).

| Patch | Reason for dropping it |
| --- | --- |
| 0001 native resource deadlines | Gateway and supervisor enforcement under decision 0029. |
| 0002 bounded UDP send queue | Hard per-Worker admission cap under decision 0010. The owner chose 200 receivers as the production default. |
| 0004 feedback authorization | Decision 0029 accepts bounded outstanding stock PLI/FIR feedback after close. |
| 0005 faster audio observation | The gateway and tests use the upstream 250 ms minimum. |
| 0006 early enhancement-layer inactivity | The 150 ms timeout generated frequent PLIs and presentation gaps at low frame rates. Release .4 restored the upstream 1,500 ms interval. |
| 0008 early fallback keyframe retry | Release .4 restored the upstream retry when it removed the shortened inactivity path. |

[Earlier patch inventory](../mediasoup-fork-evidence.md) ·
[Low-fps timing evidence](../low-fps-layers-evidence.md)

The four-core load host queued about 34 MB at 125 viewers without egress
budgets. Trials using 256 Consumers and estimated 128–192 Mbit/s budgets
showed no queueing in the measured profiles. This is machine-specific context
for dropping 0002. The owner selected the 200-receiver default independently.
Jetbridge accepts the risk that a cap set too high for the hardware and media
mix can bring back unbounded UDP send queueing. The cap bounds Participant
Connections and concurrent reservations, with multiple media Consumers possible
per connection. The separate WebRtcServer startup check records the socket
buffers granted by the kernel and warns or refuses according to policy.
[Placement policy](0010-same-host-execution-shards.md) ·
[UDP buffers](../udp-buffers.md) ·
[Qualification](../no-fork-evidence.md)

Stock 3.31.0 preserved the original Consumer through Chromium brief sender pause
recovery in five of five earlier trials. Stock 3.32.2 failed all five on the
same gateway and fixture. [Matched continuity evidence](../no-native-authority-evidence.md#stock-worker-version-comparison)

## Installation and updates

Yarn locks the upstream npm package. The installer skips npm's Worker download
and fetches the official Linux x64 kernel-6 Worker archive from the upstream
release. The pin selects the same asset on kernel 6 and kernel 7 so the gateway
and deployments all verify the previously qualified binary SHA-256
`a1010026e5ea8a46d00a08fa4c853a6b222c177a1adbd14d14a65604a5474a82`.
The gateway uses the public `createWorker` factory and verifies the binary
before startup and replacement.

To update, verify the new Yarn integrity value and derive the bindings digest
from the unpacked upstream package directory:

```bash
{ find ./node/lib -type f -print0; printf './package.json\0'; } |
  LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum
```

Record the official archive name and the extracted Worker's SHA-256 in the pin.
Run the local gate and qualify the Worker and bindings together before an owned
service rollout. Mediasoup retains its ISC license and notices. Jetbridge
continues under AGPL-3.0-or-later.
