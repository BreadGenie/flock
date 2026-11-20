# 0029 — Gateway media authority with an independent supervisor

2026-11-19. Supersedes the mediasoup deadline and feedback gates in decisions
[0004](0004-phase-b-authority.md) and [0010](0010-same-host-execution-shards.md).
Grant validation, scope, moderation receipts, assignment fencing, lease
durations, and TURN allocation expiry retain their existing contracts.

## Responsive gateway

The gateway schedules individual closes for expired transports, Producers,
Consumers, and pipe representations. A Transport close also closes its dependent
streams. A publication expiry on a shared pipe or receive transport closes the
expired stream and leaves unrelated live publications intact. An expired resource
cannot be extended or reopened. Renewal within the live window preserves the
resources allowed by decision [0021](0021-seamless-authority-renewal.md).

The gateway converts the grant's UTC expiration or the lease request-start time
to the local Linux boottime domain with the existing 100 ms advance margin.
It starts each resource close 75 ms before that conservative deadline. It keeps
the deadline registered until a request on the same ordered Worker channel
confirms that the earlier close was processed. The supervisor escalates 20 ms
before the conservative deadline if that confirmation is missing. This leaves
55 ms for gateway dispatch, Worker channel close, and supervisor update.
Readings from `/proc/uptime` round down to the nearest 10 ms.

Pipe creation checks the origin's authority, both assignment leases, and
receiver demand before allocating a forwarding stream. Before it connects the
empty transport pair it arms both transports. It records the publication
deadline before asking the Worker to create either pipe stream. This also
covers the native allocation while its creation response is in flight.
The destination endpoint Consumer is created paused, armed for the origin's
authority and both leases, then resumed by the normal readiness protocol.

## Gateway pause and supervisor failure

Each gateway owns one detached Python supervisor. A gateway thread handles
the supervisor's pipe and sends a process heartbeat every 100 ms. The
gateway event loop sends the earliest pending deadline whenever a Worker's
minimum changes. The supervisor uses a Linux boottime timerfd and Worker
pidfds, opened after verifying parent PID and process start time.

The supervisor sends SIGKILL to a Worker with an overdue close, or to active
Workers after 1,000 ms without a process heartbeat. The heartbeat cadence
uses the 100 ms conservative shift, and the timeout allows ten intervals,
matching the one-second authority poll interval. Gateway SIGSTOP pauses
all its threads. If only the gateway event loop stalls, the supervisor
still terminates the Worker with the first unconfirmed close. This lets
live resources on other Workers survive event-loop scheduling gaps.

The absolute deadline remains an independent cutoff, including when it
falls before the heartbeat timeout. Late heartbeats or deadline updates
cannot clear a missed bound. The supervisor drains queued messages in
boottime send order before checking current time, so a late supervisor
wakeup can still recognize timely heartbeats and close confirmations.

These are local escalation times under normal Linux scheduling. Signal
delivery, time the task is not scheduled, and already queued kernel or
network packets can delay observed media cessation. Process-group isolation
lets the supervisor run during a gateway-only or gateway-process-group stop.
A host or cgroup freeze can also stop the supervisor. After host resume,
boottime includes the intervening time. This contract has no packet-time
enforcement or scheduler-independent latency guarantee.

A missed heartbeat or close acknowledgement can drop every Media Session
shard on an affected Worker. Decision [0010](0010-same-host-execution-shards.md)
keeps a Room's Home Worker placement together until its 125-participant
affinity threshold and starts new Rooms on the least-loaded Worker. This
limits the scope to the Workers with overdue authority, although 125 is a
placement trigger and does not cap the number of affected Rooms.
A Room with shards on multiple Workers can lose a shard and its remote
publications. Idle Workers without pending deadlines survive a missed
heartbeat. Recovery uses the existing independent Worker stop proof and
retries a transient Control retirement failure before creating a replacement.

If the supervisor exits, the heartbeat thread fails, or their pipe fails, the gateway latches authority
unavailable, refuses admission and renewal, attempts to close its Workers
and disconnects active participants. Health answers 503 until the gateway
is restarted. Normal owned shutdown closes Workers and then joins the
supervisor. If the gateway crashes, supervisor input EOF causes it to
terminate any remaining registered Workers.

## Feedback after close

Stock mediasoup can deliver PLI or FIR already queued at the publisher
up to 2 seconds after the requesting Consumer closes. Jetbridge accepts
the stock 1-second retry and, when a delay is configured, at most another
1 second of configured deferral. Jetbridge's normal Producers do not set a
keyframe request delay. Feedback already submitted to the network has the
same queuing limits as other packets. No media may reach the closed viewer
after close is confirmed, apart from packets already queued before closure.
