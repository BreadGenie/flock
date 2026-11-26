---
status: accepted
---

# Defer media E2EE at launch

Keep E2EE rooms on their existing backend until Jetbridge implements and qualifies media E2EE. Session ensure and grant routes reject `e2ee_required: true` with HTTP 422 and `e2ee_unsupported` before allocations or events, and persisted E2EE-required sessions refuse admission and renewal. Keep the processing refusals in force.
