# Native receive rig

Build from the repository root with `./scripts/build-scale-receivers.sh`.
Go 1.25.3 (Linux amd64 archive SHA-256 checked on installation), Pion 4.1.6,
and all direct/transitive modules are pinned in go.mod/go.sum. Toolchain, module
cache, build cache and executable stay under `.dev/scale-batch-2/`.

Go/Pion was chosen over Rust/webrtc-rs because its ICE UDP mux, WebRTC transport,
RTP depacketizers and sample builder provide the required receive path in one
stack. This choice is an implementation decision, not a measured language speed
comparison. One process owns all receivers, with a distinct UDP socket for each independent
ICE/DTLS/SRTP association. A shared client socket cannot distinguish several DTLS
associations toward the same mediasoup server tuple; the two-receiver smoke
rejects that earlier mux design. Each participant uses one receive transport
and one PeerConnection with one recvonly transceiver per subscribed publication.

The CLI is the external seam:

```
.dev/scale-batch-2/receivers -url http://127.0.0.1:7898 -room ROOM -n 100 -burst 20 -hold 10s
```

The isolated test host provides `/grant` and proxies `/signal`; credentials never
leave the devbox. Only loopback, the devbox private NAT address, and the named
remote generator may use it. `native-host.ts` enables only the existing programmatic
test participant override; it does not change the production two-participant cap.
The source fixture sends synthetic audio and a moving 720p30 three-layer VP8 camera.
Use `PUBLISHERS=3` for several independent publishers.

Each receiver uses the actual protocol-1 join/createTransport/connectTransport/
consume/resume exchange. SDP adapts mediasoup's ORTC parameters to Pion. ICE is
UDP-only and the remote media path has no SSH forwarding. The implementation is
currently scoped to Opus/VP8, IPv4 and this test profile. It is not an SDK replacement.

JSON output reports mint/join/ready timings, signaling-method durations, first RTP
from mint start, packet/byte/payload/timestamp progression, sequence discontinuities,
SSRC, RTP progression by VP8 temporal layer, complete VP8 samples, keyframes and
frame counts/fps per delivered resolution. Hold frame/packet deltas start
after the last receiver joins. VP8 sample assembly checks depacketization rather
than decoding pixels; it cannot attest visual quality. Sequence discontinuities
include reordering and are not equivalent to permanent loss. There is no exact
sender sequence correlation, forced spatial-layer selection control, audio decode/energy
proof or congestion-controller qualification. A successful exit proves the encoded
progress checks only; the caller must evaluate reported hold fps/dimensions and
loss against the workload. It must not treat exit zero as a capacity qualification.

`scale-native-row.sh` rejects competing Meet/Playwright processes and CPU PSI over
5 before starting. Run it through the existing pressure-aware supervisor. The
remote runner records host pressure/process counters, NIC and UDP counters and
aborts its owned client at CPU PSI over 50 or memory PSI over 0.1. It creates one
owned `/tmp/jetbridge-batch2.*` directory, runs the locally built binary, removes it
in its exit trap and prints sysctl/container/image/tmp inventories. It makes no
remote sysctl changes, package installs, container pulls or service changes.
