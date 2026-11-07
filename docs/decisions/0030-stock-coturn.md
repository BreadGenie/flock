# 0030 — Stock coturn, TURN session supervision and SFU egress usage

2026-11-21. Updates decisions [0002](0002-turn-public.md), [0004](0004-phase-b-authority.md) and [0005](0005-phase-c-metering.md). The stock profile uses unmodified coturn 4.19.2 built with the locked OpenSSL and libevent versions. See the [qualification and rollout record](../stock-coturn-evidence.md) for the running dev and pilot versions.

## TURN authority

When the relay is ready, the signaling gateway issues timestamped REST credentials after admission and renewal. Expiry is the earlier of grant expiry and 300 seconds from issuance, rounded down to a UTC second. Each allocation keeps the timestamp authenticated in its own username. A renewed grant requires fresh TURN credentials for a replacement allocation. Coturn advertises up to 300 seconds for each allocation or refresh. With no subsequent successful refresh, the allocation expires within 300 seconds of the last grant, subject to coturn's timers. Stock REST sessions may authenticate Refresh with a cached key past the username deadline. The allocation cap therefore provides a fallback for idle sessions. Absolute enforcement for continuously refreshed sessions requires supervision or process termination.

The stack lifecycle starts one TURN launcher per relay instance. The launcher starts one owner per generation. The owner starts one supervisor and one foreground coturn, watches both with pidfds and uses Linux parent-death signals to terminate them if the owner exits unexpectedly. The supervisor connects to the opt-in admin CLI at 127.0.0.1 via a dedicated port. Its random password and the generated coturn config reside in mode-0600 files. The configuration caps CLI output at 256 rows, above the configured allocation quotas of 192 for dev and 128 for the pilot.

The supervisor schedules an unfiltered CLI listing every 50 ms, with a 100 ms scan cadence target under normal scheduling. A delayed wakeup scans immediately. A 200 ms boottime deadline covers the listing and cancellation requests together. The supervisor validates framing, row numbering, distinct IDs, REST timestamps and the trailing row count. It sends cancellation requests as soon as the UTC second reaches the username deadline and verifies disappearance in later listings. A row still present at a later listing at least 150 ms after the first expiry listing faults the relay. Coturn publishes the session map and handles cancellation asynchronously. The healthy local wire acceptance bound is 500 ms past the REST timestamp.

A completed scan publishes one Linux boottime heartbeat to the owner. The owner gives startup two seconds to produce its first heartbeat. It drains queued heartbeats in send order before checking the boottime timer, following decision [0029](0029-gateway-media-authority.md). Two fast catch-up scans can complete within the same boottime millisecond. The owner accepts both completions and keeps the same deadline. A decreasing or future timestamp or invalid frame faults the generation. The owner allows 1,000 ms between completed scans and ends the relay if the scanner misses that bound. A subsequent heartbeat cannot clear a missed deadline. The owner still observes child exits through independent pidfds. CLI authentication failure, a timed-out exchange or an invalid listing ends the scanner, which triggers relay shutdown. An owner-only scheduling gap leaves the scanner free to cancel expired allocations.

The gateway checks the published freshness deadline and the owner, scanner
and relay process identities at credential issuance.
On supervision loss, the owner kills coturn and the scanner, ending all
relay allocations. If the owner dies, the kernel kills its children. The
launcher waits for the owner to exit, removes stale readiness and starts a
fresh owner, relay and scanner after a delay starting at 500 ms and doubling to
5 seconds across consecutive failures. A generation that lasts 30 seconds
resets the delay. The gateway resumes issuance only after the replacement
publishes a completed scan and all three process identities and the deadline
validate. The expiry rules apply independently to each generation, including
any older credential presented to a fresh relay.

2026-11-22 update. While readiness is missing, stale or invalid, protocol 1
join and renew still enforce grant, admission and media authority and return
`iceServers: []` with `relayUnavailable: true`. Direct joins and media can
continue. A relay-only SDK join fails with `turn_unavailable`. Renewals keep
their current ICE configuration and skip the credential refresh and ICE restart
until the next healthy renewal. An existing relay allocation keeps its
original credential deadline and loses media if its relay stops. A gateway
with TURN disabled returns an empty list without the flag.

Health reports `turn.status` as `ready`, `unavailable` or `disabled`,
including the current generation when ready. With gateway media authority
healthy, TURN unavailability leaves HTTP 200 and reports `turnAvailable: false`.
The stack check continues to report the degraded relay.

For a session visible in complete CLI listings with stable UTC and a scheduled owner, relay shutdown dispatch is due at most 2,550 ms after the REST timestamp if scan stalls prevent timely cancellation. A pre-expiry listing can complete up to 200 ms after expiry. The first successful post-expiry scan can then take up to another 1,000 ms. A still-present cancellation can allow up to 150 ms before a later listing must fault and up to 200 ms for a scan to publish its final heartbeat. The owner then allows up to 1,000 ms after that heartbeat. Child exit or a failed CLI exchange can bring this cutoff forward. Signal delivery, time the owner is descheduled, and queued packets can add to observed wire time. Without a functioning scanner and owner, stock coturn offers a 300-second lifetime from the last successful allocation or refresh and no finite cutoff for a session that continuously refreshes with a cached key.

## Relay restarts under host overload

2026-11-22 decision. The scan deadline stays as it is. When an overloaded host
stops the scanner or owner meeting it, the relay fails closed and restarts,
dropping the relayed calls on it. Direct calls, joins and renewals continue as
described above. Two operating rules follow:

- Size relay hosts so the scanner and owner keep getting CPU and memory. Don't
  run production relays on a host that other work can overload. Don't lengthen
  the deadline to suit an undersized host.
- Alert on every unplanned relay restart and on an unavailable relay. Read the
  `/health` body, because HTTP stays 200 during a relay outage. A changed
  `turn.generation` is a restart, including one that finished between two
  polls. `turn.status: "unavailable"` is a current outage. The launcher also
  logs `recovery scheduled` with the reason for each failed generation.

Jetbridge ships these signals and no alert delivery. The deployment's
monitoring owns delivery, as a [release gate](../handoff-gates.md).

## SFU egress usage

Each established SFU transport contributes one cumulative `bytesSent` series across direct and relayed paths. SFU sends to a TURN allocation contribute once. RTP, retransmits and transport control included by the SFU contribute to this synthetic observation. TURN wrapping, coturn's outbound bytes and independent relay traffic are outside it. The meter baselines on established connectivity and waives unobserved reconnect, rollover and close tails.

Control records the new `sfu_egress` leg with the `sfu_egress_octets` unit. Historical direct and TURN records retain their original leg and unit, including durable pending spool records. Monthly projections sum both byte definitions across the cutover. An owned rollout drains each gateway's spool before replacing it. Central consumes the existing aggregate `outbound_gb` and needs no source-specific contract or data migration.
