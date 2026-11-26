# Supervise stock coturn and meter SFU egress

Use unmodified coturn 4.19.2 with an independent per-generation scanner and owner to cancel allocations at their immutable REST expiry and restart fail closed on supervision loss, since a cached key can sustain stock refresh past expiry. Keep direct joins and renewals available during relay loss, preserve current ICE on such renewals, and surface relay status and generation for alerts. Meter one cumulative SFU egress series per established transport across direct and relay paths, preserving legacy byte legs and the existing Central aggregate.

## Consequences

Budget `(receive PeerConnections + 1 send + 1 restart overlap) × advertised TURN URLs` per credential plus an aggregate reserve and enough relay ports. The healthy local wire bound is 500 ms past expiry and stall shutdown dispatch is bounded at 2,550 ms under the specified scheduler and clock assumptions. Size hosts so the owner and scanner keep their deadlines and alert on every unplanned relay restart or current unavailability.
