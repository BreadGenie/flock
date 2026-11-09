# 0012 — Server-side shared stage for large rooms

Status: **proposed** (2026-11-09). Not accepted; no implementation in this
batch. The user decides after reading `docs/research/shared-stage.md`.

## Proposal

For large rooms, the gateway computes one server-chosen ordered stage per
room — active speakers plus pinned/spotlighted participants plus screenshares
— versioned and epoch-gated, and projects it through each receiver's demand as
the default selection where `videoDefaults` feeds Receiver Demand today.
Personal pins stay on top within the same visible-camera budget; the recorder
takes the shared stage as scoped demand through the same seam. Stability
follows Meet #1082: slot orders per capacity, retained members keep slots,
entrants fill vacancies; personal pin or viewport changes may reset, joins do
not. Demand revisions stay fenced by source activation; audio selection,
authority/lease rules and the bounded backlog are untouched.

## Why

Independent per-receiver selections can force every shard to carry up to 49
camera representations; one common set bounds each destination shard near the
stage size, aggregates simulcast layers per Worker, and turns popular demand
changes into one versioned update. Per-receiver bandwidth does not drop (same
tiles, same Consumers); the wins are pipe representations, layer churn and
selection stability. All magnitude claims in the research doc are estimates
from batch 6, not measurements.

## Non-goals

Mandatory viewing (viewer override is decision 3 below), viewport or
recording-readiness policy in the gateway, any change to pins/recorder
budgets, audio selection, admission, authority or metering.

## Decisions required before acceptance

1. Stage size: 16 or smaller.
2. Spotlight control: server automatic, moderator override, or both.
3. Viewer override: mandatory stage or personal tiles allowed; pin interaction.
4. Recorder coupling: shared-stage rendering or independent demand.
5. Stability scope: per-capacity slot orders or set-only stability.
6. Screenshares: eager or stage members.
7. Audio: independent 3-speaker selection or stage-coupled.
8. Rollout: size threshold or all rooms.

## Acceptance sketch (not started)

New versioned stage type and epoch/version gate in the gateway; projection
through Receiver Demand defaults with red→green public-interface tests
(WebSocket demand, SDK snapshot, React/Vue bindings); recorder scoped-demand
proof; pipe-representation bounds measured at 250/500/1000 against batch 6;
no regression in the 0009 budgets (join under 3 s, switch under 1 s).
