# 0007 — Local lease expiry takeover

2026-11-06. Amends 0004's blanket refusal of replacement after ambiguous gateway
loss, following the decision in phase-b-followups issue 08. A different Execution
Assignment generation may take over at old lease expiry plus **5 seconds**. The
project transaction lock covers both retiring all expired assignments and inserting
the replacement. Retired generations cannot renew. Before that point the gateway
closes signaling with `replacement_unavailable`, releasing its unused router.

The margin allows up to five seconds of combined control/native host clock skew
and scheduling uncertainty beyond the already conservative native request-start
bound (100ms early). It is a local deployment assumption, not measured distributed
clock qualification. Native authority and lease gates must remain fail closed.
The local same-host profile has a common host clock; unsupported VM restore,
clock manipulation, migration and remote host uncertainty still require the fencing
qualification in the Atlas research contract. This decision does not qualify those
profiles, fabricate moderation enforcement receipts, or recall queued packets.
