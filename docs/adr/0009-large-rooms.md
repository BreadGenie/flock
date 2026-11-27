---
status: accepted
---

# Bound receiver demand and distribute large-room execution

Set the production default and maximum to 1,000 Participant Connections per Room, with up to 200 reservations and live connections per Worker by default. Distribute larger rooms across same-host Workers with demand-owned pipes and bound camera and microphone selection per receiver, and reserve UDP ports 20000–32000 for the default TURN relay pool.

Admission at 1,000 Participant Connections is verified, while media delivery at that scale remains unqualified and requires dedicated load hosts for validation.
