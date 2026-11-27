---
status: accepted
---

# Place joins by Worker video load and CPU

Extend [ADR 0010](0010-same-host-execution-shards.md) by placing new Rooms on the eligible Worker with the fewest active video Consumers, including pipe Consumers. Keep joins on the Room's eligible home until its smoothed CPU exceeds the configurable 70%-of-one-core default, then prefer the least-loaded eligible non-busy Worker already hosting the Room before opening a Router on another eligible non-busy Worker, with hysteresis and the original placement as a fallback when all eligible Workers are busy. Keep existing Participants in place and preserve the Worker cap and `room_full` behavior.
