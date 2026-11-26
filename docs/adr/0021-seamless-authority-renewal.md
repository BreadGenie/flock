# Preserve allowed media across authority renewal

Consume fresh single-use authority on the same Participant Connection, close denied resources before acknowledging, and refresh TURN credentials and restart ICE on existing allowed transports without extending old allocations. Await new relay nomination where applicable and fail closed when renewal cannot complete; an in-flight sender repair may defer that direction's refresh while receipt waits for receive refresh. In paired trials 72 of 99 gaps over 300 ms began at or before SFU ingress, while native tracing also isolated selective forwarding loss.

## Consequences

Count the whole gap against 300 ms when it overlaps the grant-request-through-last-ICE-completion-plus-500-ms window, and use 1,000 ms outside it. Native egress-only gaps over 300 ms fail anywhere in the observation.
