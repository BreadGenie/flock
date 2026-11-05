# Jetbridge

Realtime media platform service for FCV2 (Atlas, Central): an SFU plus TURN with project-scoped access and SDKs. Suite Meet will eventually be built on these primitives.

Status: planning complete, Phase A (independent two-person call) starting.

- Architecture: [docs/spec.md](docs/spec.md)
- Implementation plan: [docs/implementation-plan.md](docs/implementation-plan.md)
- Release gates: [docs/handoff-gates.md](docs/handoff-gates.md)
- Dev environment survey: [docs/research/runway-dev-recon.md](docs/research/runway-dev-recon.md)

## Ground rules

- Self-contained: the dev stack runs as native processes from this repo, on its own ports.
- Never modify the existing Runway/Atlas/Central checkouts or their config (`~/projects/exp/fc-bench`, `~/projects/exp/runway`). Integrate through adapters; upstream changes go to their owning repos with approval.
