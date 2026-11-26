# Pin stock mediasoup without a fork

Ship matching unmodified mediasoup 3.32.1 Node bindings and the verified Linux x64 Worker, with gateway/supervisor deadlines, a hard per-Worker admission cap and stock feedback and audio timing replacing the local patches. Keep Firefox audio and video on separate receive transports and use a transport-scoped allocation recheck for resumed layered video or raised demand, because unchanged-SDK five-second same-Consumer decode passed 5/5 on 3.31.0 and 0/5 on 3.32.1. Shortening enhancement-layer inactivity to 150 ms had increased PLIs and low-frame-rate gaps, so retain stock timing and qualify Worker updates with matched runs.

## Consequences

Use priority change and restore for the recheck, allowing 450 ms for rates to settle, a one-second cooldown per receive transport and one follow-up per unresolved idle edge. Shared Firefox receive keeps stock behavior. Deploy split-capable SDK bundles together with the gateway and size TURN for the additional receive PeerConnection under [ADR 0030](0030-stock-coturn.md).
