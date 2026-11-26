---
status: proposed
---

# Bound receiver demand and distribute large-room execution

Design for roughly 1,000 participants using bounded visible-camera and active-speaker demand, personal pins, concurrent screen sharing, independently owned recording demand and demand-owned representations across shards, with admission, moderation, leases, metering and delivery still scoped by authority. Validate join under three seconds and selection switches under one second before extending production limits or permitting cross-host placement. The original 25-thumbnail, pin and two-screen workload measured about 8.1 Mbit/s per receiver, which projects to 8 Gbit/s at 1,000 against a measured 5.6–6.8 Gbit/s TCP ceiling on the load host.

## Consequences

- The workload allows anyone to unmute with selection of the three loudest microphones, up to 49 simultaneous cameras, 16 visible cameras per receiver plus pins and the recorder, and concurrent receiver-selected screens. [ADR 0012](0012-shared-stage.md) sets the later shared-stage selection rules.
- Target 720p at 30 fps on desktop and 640×360 at 24 fps on mobile, with approximate camera layers of 120, 500 and 1,800 kbit/s. Target up to 1080p at 10–20 fps and about 4 Mbit/s for screen sharing.
- Target media recovery under ten seconds, current Chromium, Firefox and Safari with desktop first, and one region with one large room at a time.
