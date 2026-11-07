# Draft feature request — Cumulative per-allocation relay observations

Operators who reconcile client-facing relay traffic need a stable allocation generation and an event-time observation of inner payload octets. The existing aggregate counters remain useful for infrastructure monitoring. Offer an optional, rate-bounded export that distinguishes direction, inner payload, TURN framing, and the point at which output is accepted.

Start with UDP relay and UDP client output. Report a process boot identifier and a unique allocation generation alongside the allocation tuple, an opaque authenticated correlation handle, cumulative packets and octets, direction, and observation time. Include an explicit final record when available. A consumer should be able to baseline on attachment, detect resets or gaps, and replay cumulative observations without duplicate charging. Document buffer acceptance, queue loss, process crashes, and which transports or delivery stages the exporter covers. Keep authentication secrets out of the export.

Qualify the schema with deterministic datagram sizes covering both ChannelData and data indications, permissions, skip and error outcomes, teardown, and restart. Avoid ephemeral usernames as long-lived metric labels and avoid mandatory database dependencies.
