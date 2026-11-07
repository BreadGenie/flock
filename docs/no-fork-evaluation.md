# Running Jetbridge on upstream mediasoup

[Decision 0029](decisions/0029-gateway-media-authority.md) records the later
gateway contract. This evaluation records the earlier stopgap and experiment.

Jetbridge uses `3.31.0-jetbridge.4` as a stopgap. It keeps native authority
deadlines (0001), the bounded UDP send queue (0002) and feedback-request
authorization (0004). The experiment targets the npm package and upstream
worker from tag `3.31.0`, commit
`aaf6e3ad48853523a99d40f8bc62c8f99f752a96`. The default startup path keeps
the matched fork worker and bindings. [Control growth investigation](control-growth-evidence.md)

## Stopgap release and 5 fps qualification

Release `.4` CI passed 164 C++ cases (2,071,971 assertions) and 216 Node
tests, against the upstream baseline of 161 and 215. Both downloaded assets
matched the published checksums. The worker hash was
`a33b96b32266172c01c5e72c707f8492d66d5c851871e77ab3ac8c441b3dd9bc` on
all seven dev workers and the pilot worker after the owned restart. The
bindings archive was
`715df70363e0a8529b53a425e4448c663f7354ac692d90c55611f50afd1029b6`.
Both metering spools were drained before the rollout. The pilot remained
active and unshared with its accounts file unchanged.
[Release proof](no-fork-artifacts/release-ci.txt)
[Rollout proof](no-fork-artifacts/lifecycle.txt)

Five pairs interleaved the two downloaded release workers, using the same
Jetbridge build, Chromium fixture and 5 fps camera. Each sample observed
60 seconds after warm-up. All ten samples completed and both arms emitted
zero FIRs. The paired run overlapped the broader browser qualification on
this host. The logs record host load for each launch.

| Measure | `.3` | `.4` |
| --- | ---: | ---: |
| PLIs across five samples | 2,427 | 0 |
| PLIs per sample, median | 481 | 0 |
| Presentation gaps over 300 ms, summed across both viewers | 663 | 28 |
| Presentation gaps over 300 ms, median per sample | 126 | 2 |
| Median of the five worst presentation gaps | 833.2 ms | 333.8 ms |

The disappearance of repeated PLIs accompanied a large reduction in
presentation gaps. Some gaps remained on `.4`. The Chromium fallback case
also passed on the published worker. It observed a 1,549.9 ms gap, confirmed
the same Consumer switched from layer 1 to 0 and observed seven frames
presented after the native switch was observed.
[Paired measurements and launch load](no-fork-artifacts/low-fps-pairs.txt)

The continuity rule keeps the 300 ms window budget for renewals and scope
reductions, the 1,000 ms budget elsewhere for unexplained gaps and the 300 ms
native egress-only limit everywhere. A sender stop qualifies only when the
consumed encoding's packet counter stays flat, the lower encoding advances
and native RTP and layer-change timing match the presentation gap. A
coalesced browser callback can still match the native timing. Open browser
tails do not qualify. Proven stops outside renewal are logged and excluded
from the browser violation list.

On the published worker, the 400 ms pause triggered the renewal assertion
with a 462 ms native egress gap. The outside-window egress pause triggered
the native assertion at 517 ms while staying within the browser's 1,000 ms
budget. A confirmed in-window sender layer stop failed at up to 1,655 ms.
The same stop outside renewal passed, with observed gaps up to 1,600 ms.
[Controls against the published worker](no-fork-artifacts/gate-a9e3db1.txt)

The pre-refinement release gate recorded 97/101 Chromium passes with three
skips and one scheduled-renewal failure. The isolated scheduled retry passed.
Firefox recorded 81/84 passes with one skip. The isolated 10-person retry
failed, then its ten paired checks passed 10/10 on the branch and 9/10 on
main. The unlisted caption access failure passed alone and 10/10 on each
revision in ten matched pairs. The paired results support treating both
Firefox failures as intermittent under decision 0019.
[10-person Firefox pairs](no-fork-artifacts/firefox-group10-pairs.txt)
[Caption-access Firefox pairs](no-fork-artifacts/firefox-caption-pairs.txt)

The final code gate ran on `a03334130fd02145191c0f80cb08e21987373bf2`
after another metering drain and the owned restart with the same pinned assets.
Central status, stack readiness and the build passed. Control passed 132
tests with one skip using an owned `/dev/shm` test directory to preserve
the recording fixture's real free-space checks. Package tests passed 11/11.
Both Node runs passed 238/238. Chromium passed 98 with three skips. Firefox
passed 82 with one skip and one cold-camera first-decode failure. Crash
recovery passed 1/1. The isolated cold-camera retry passed. The ten matched
pairs gave 6/10 on the branch and 6/10 on main, so decision 0019 classifies
the cold-camera failure as an existing intermittent.
[Final code gate](no-fork-artifacts/gate.txt)
[Cold-camera Firefox pairs](no-fork-artifacts/firefox-cold-camera-pairs.txt)
[Final service and worker checks](no-fork-artifacts/postgate-health.txt)

## 0001 — Native authority and lease deadlines

Decision 0004 requires the next packet at an expired bound to be denied even
when the gateway is SIGSTOPped. Decision 0010 extends that requirement to
each publication on shared pipes and to the destination Consumer's cached
retransmissions. An unrelated live publication must continue to forward.

| Option | Guarantee kept or lost | Proof | Cost |
| --- | --- | --- | --- |
| Gateway closes with the existing conservative margin | Signaling and ordinary expiry while Node and the channel are responsive. Media can continue when Node is blocked or stopped. The close request still needs to be processed in the worker. | Existing timers and native channel barriers in `packages/server/src/index.ts`. An advance margin can cover expected normal latency. | Lowest implementation cost. No additive worker requirement. |
| Gateway closes plus a watchdog thread | A thread can act during a main event-loop stall and can kill the original Worker at its earliest missed deadline. SIGSTOP of the gateway PID stops every thread. | Linux process stop applies to the whole thread group. A separate mediasoup child can still run when only Node is stopped. | One thread per gateway is possible. Whole-Worker failure drops all resources on its slot. |
| Gateway closes plus a detached watchdog process | Can stop the Worker during gateway-only or gateway-group pause. Scheduling, signal dispatch and already queued sends are outside its guarantee. Killing the Worker also drops unexpired paths. | Experimental Python process uses a boottime timerfd and a pidfd, with per-resource supervisor acknowledgements. The authority fault outcome depends on whether the fixture requires surviving neighbours. | One process per Worker in the experiment. Needs Linux pidfds and Python with timerfd, process health wiring and a bound on collateral outages. |
| Generic opt-in worker expiry | Could retain packet-time checks, terminal expiry and isolation if the upstream feature covers Producer, Consumer, shared pipes and feedback callbacks. A transport-only timer cannot isolate a single publication on a shared pipe. | Proposed qualification uses a stopped controller, UDP activity and a live neighbour. No upstream implementation exists in the tested version. | Upstream design review and a new release. |

A healthy gateway must close each expiring object and wait for the native
channel to confirm its request before removing the supervisor's deadline. The
experiment requests local close 75 ms before the existing media bound and
arms the supervisor 20 ms before that bound. The supervisor rejects a late
extension and cannot accidentally signal a different process after PID
reuse. Its ABI uses the same Linux boottime domain for renewal and expiry.
The local thread probe advanced its heartbeat while the main event loop
was blocked, and all eight Node threads stopped together on SIGSTOP.
[Thread stop proof](no-fork-artifacts/thread-stop.txt)

A detached
supervisor has a different process group, so group SIGSTOP does not include
it. If the worker shares the gateway's group, that same SIGSTOP suspends the
worker as well. The separate supervisor can still terminate it before a
SIGCONT. Stopping the entire host or cgroup can suspend the supervisor too.
None of these process mechanisms checks the next packet inline.

A short heartbeat timeout could kill all registered Workers before their
earliest authority or lease expiry. That bounds a detected outage sooner and
raises the false-positive cost of host or Control latency. The experiment
uses per-resource deadlines without a heartbeat timeout. Responsive closes
that receive a channel acknowledgement before escalation and valid renewals
produce zero watchdog kills. A gateway that misses a bound causes one kill
per affected Worker until recovery, regardless of how many deadlines it
missed there. The first participant or publication expiry can cut a Worker
earlier than the execution lease. A sustained gateway outage can terminate
the active armed pool by the end of its last 60-second lease horizon. The
production frequency depends on deadline misses under load, so measure
misses and affected rooms per Worker before choosing this operating mode.
Current room affinity at 125 participants is a placement trigger. It does
not cap Worker sharing. Enforcing a per-worker admission cap, isolating
high-priority rooms, or running one room per worker reduces the blast radius
at the cost of ports, memory, CPU and placement capacity. A room with media
on several workers can lose cross-shard publications as well as its home
attachments. [Execution sharding decision](decisions/0010-same-host-execution-shards.md)

### Stock-worker experiment

The prototype starts with `JETBRIDGE_MEDIASOUP_UPSTREAM_WATCHDOG=1` and
`JETBRIDGE_UPSTREAM_WORKER_SHA256` set to the verified upstream binary digest.
It requires the stock 3.31.0 npm package with its worker in the package's
normal location. It uses only the public Worker factory and observer API.
The supervisor requires Linux and Python 3.13 or newer. The fork factory
and its verified assets remain the default. The build and 24 focused
authority tests passed with that default after adding the prototype. The
prototype also built with the unmodified npm package.
[Stock package and worker provenance](no-fork-artifacts/upstream-package.txt)
[Stock build](no-fork-artifacts/upstream-build.txt)
[Fork-default authority regression](no-fork-artifacts/fork-default-authority.txt)

The group-stop probe put the stock worker and its gateway in one process
group and the supervisor in a separate group. The gateway and worker both
entered the stopped state. The supervisor terminated the worker while
the gateway was still stopped. This tests process separation on this
host. It does not establish a scheduler-independent latency bound.

The existing pipe tests ran with the same assertions and the upstream
backend selected through the factory. The supervisor passed **9 of 22**
cases. All eight transport deadline cases and the delayed observer variant
stopped forwarding and rejected late renewal. All 12 stream deadline cases
lost their unexpired neighbour when the watchdog killed a shared Worker.
The unarmed pipe case forwarded RTP before arming. A gateway can reduce
that exposure by ordering setup and authorizing before connecting or
resuming where stock APIs allow it. Stock 3.31.0 has no independent native
first-use gate for a pipe transport or its streams.
[Pipe tests](no-fork-artifacts/upstream-pipe.txt)
[Process-group stop](no-fork-artifacts/upstream-group-stop.txt)

The existing endpoint-origin Node regression passed with a responsive
gateway. Late renewal was rejected and an additional assertion confirmed
that the receiving transport remained open. [Node endpoint-origin expiry](no-fork-artifacts/upstream-endpoint.txt)

The existing `RUN_AUTHORITY_FAULT` Chromium case passed on an isolated
gateway. Its subscriber received no further bytes after the bound
while its controller was stopped. The five endpoint-origin wire cases
passed **1/5**. Explicit, acknowledged revocation preserved the neighbour.
Authority expiry, source lease expiry, destination lease expiry and
destination expiry with queued feedback all stopped the expired path's
RTP, RTX and RTCP. The neighbour's counters also stopped in those four
cases, so they failed unchanged isolation assertions. These checks show
why coarse Worker termination cannot replace the worker gates under the
current contract.
[Gateway SIGSTOP](no-fork-artifacts/upstream-authority-fault.txt)
[Endpoint-origin wire cases](no-fork-artifacts/upstream-authority-wire.txt)

## 0004 — Authorization of delayed feedback

| Option | Guarantee kept or lost | Proof | Cost |
| --- | --- | --- | --- |
| Close the affected Consumer or its receiving transport | New receiver actions lose their target, but pending Producer-side PLI or FIR work can survive. | In upstream 3.31.0, the Producer's keyframe manager keeps delay and retry state by SSRC. The pending work does not store the requesting Consumer's identity. | Least disruptive to other receivers. Loses immediate cancellation of authorized-to-expired feedback. |
| Close the publishing transport, or kill its Worker | Destruction of the Producer also stops its pending timers. Other Consumers of the same origin are affected. Already transmitted feedback survives. | Upstream KeyFrameRequestManager destruction stops both pending and delay timers. Supervision of the receiver process alone cannot revoke work already queued on an origin worker. | Publishing loss and, for a Worker kill, collateral failures of unrelated rooms. |
| Upstream expiry plus requester revocation | Can keep prompt cancellation and preserve requests with an independently live requester. | Draft cases include origin and destination expiry, consumer-only closure and coalescence. | Worker feature and tests required. |

A direct-transport probe sent two Consumer requests without supplying the
requested keyframe. It observed the initial PLI before closing and awaited
a Worker channel barrier after close. A regular retry arrived roughly one
second later after either Consumer or receiver-transport close. With a
2,000 ms configured delay the probe also observed a PLI near two seconds.
Closing the publishing transport stopped both. The origin can still serve
another Consumer, so routinely closing it would not preserve receiver
isolation. [Worker feedback probe](no-fork-artifacts/upstream-feedback.txt)

[Draft upstream resource expiry and request lifetime](mediasoup-upstream/0001-resource-expiry.md)

## 0002 — Bound pending UDP sends

In unmodified 3.31.0, `UdpSocketHandle::Send` calls `uv_udp_try_send`. If that
does not send immediately, it allocates and copies a `UvSendData`, calls
`uv_udp_send`, and frees the allocation in the callback or on immediate
error. There is no pending datagram or byte bound before allocation. The
historical upstream comparison exercised the same path in a local native test.
A loopback probe extracted the unmodified send method and callback and linked
against libuv 1.51.0. It primed one pending libuv send and held the event loop
while enqueuing 4,096 additional datagrams. Both sizes queued all 4,097 without
rejecting a datagram. The 512-byte case retained 2,097,153 payload bytes and
the 4,096-byte case retained 16,777,217 bytes. The probe demonstrates the
absence of a queue cap under a forced backlog. It does not simulate external
network congestion or estimate production growth rate.
[Loopback proof](no-fork-artifacts/upstream-udp-loopback.txt)
[Unmodified worker regression evidence](mediasoup-fork-artifacts/upstream-red.log)

| Option | Guarantee kept or lost | Proof | Cost |
| --- | --- | --- | --- |
| Gateway capacity guard | Limits consumer admission and reduces congestion risk. Cannot bound the native send queue between samples or while the gateway is stopped. | Count admitted Consumers and their aggregate configured bitrate or worst-case layer budgets. Compare current RSS, native CPU and drops at short intervals. The existing `ru_maxrss` is a process high-water mark, so read current RSS separately for recovery and hysteresis. | Calibrate headroom for RTX, bursts and pipe fan-out, and reject or shed at the guard. Can deny otherwise serviceable sessions. |
| Larger kernel send buffer with the guard | Delays saturation. Does not bound the user-space fallback queue. | Check the granted buffer against the request. Linux limits and doubling apply. The fallback remains reachable when the granted capacity is exhausted. | Kernel memory per socket and possible added queuing latency. |
| Upstream UDP socket queue bound | Preserves a pre-allocation cap in the worker even when Node is stopped. | Already exercised in fork 0002. The draft exposes count and byte caps and uses the existing overflow callback. | Bounded loss under overload and coordination with upstream. |

A follow-up recovered the original batch-2 RSS time series and the queue
thresholds from a separate diagnostic retry. The original run coincided with
send-buffer pressure but has no per-allocation evidence. The retry establishes
that the fallback can grow under real media load. It cannot assign the
original run's RSS to the queue. [Fan-out memory investigation](fanout-memory-evidence.md)

A hard admission policy that
refuses that topology avoids that particular test configuration, but a
lower-rate stalled socket still has an uncapped fallback. A hard worker
memory ceiling would replace the queue guarantee with a Worker loss and
needs separate qualification. [Draft upstream UDP cap](mediasoup-upstream/0002-udp-send-queue.md)

## Coturn REST allocation expiry

The coturn patch caps allocation and refresh lifetime at the authenticated REST
username expiry and checks subsequent writes even with a cached authentication
key. Lowering the global allocation lifetime would still permit a refresh
close to expiry to extend a session. To drop the patch while keeping the
contract, qualify a native per-credential allocation/refresh bound that also
covers cached-key writes, or externally retire each allocation with a
selective enforcement mechanism proven under gateway stalls. Rotating
credentials and refreshing early helps availability but does not revoke an
old allocation. This is independent of the worker's execution lease and
retains the UTC clock, rounding and queued-output limitations in decision
0004. No coturn implementation change is proposed in this batch.

## Ordered path to zero fork patches

1. Keep the fork pinned while measuring the stock watchdog's expiry timing and
   its impact on co-located sessions. Require explicit approval before a
   deployment trades packet-level isolation for per-Worker termination.
2. Develop the upstream expiry API around resource isolation and terminal
   expiry. Include feedback cancellation and test the unchanged wire fixture
   with both expired and live publications on the same pipe.
3. Qualify conservative admission and socket sizing on the current fork.
   Pursue the small configurable native UDP queue bound upstream. Keep the
   fork's deterministic overflow behavior until a released alternative
   passes the same native regression and egress load gate.
4. Once a supported upstream release satisfies all three guarantees, run the
   authority, pipe, UDP, renewal, expiry and recovery gates against its stock
   binary and npm bindings. Remove the overlay and its pins only after that
   release qualifies. Treat TURN separately.

## Draft decision update

Continue using the fork release until packet-time expiry, requester-specific
feedback revocation and bounded native UDP fallback are qualified on stock
bindings and workers. The opt-in supervisor can explore coarse fail-closed
worker termination. Its scheduling and blast-radius limits must be recorded
as a different operating contract. The local experiment cannot change the
default or supersede decisions 0004 and 0010.

## Orchestrator gate

Reviewed on `9b120aa`.

- Release `3.31.0-jetbridge.4` contains the 0001, 0002 and 0004 ports plus build and release plumbing. 0006 and 0008 are gone. Freshly downloaded assets match both pins: worker `a33b96b3…d9bc`, bindings `715df703…29b6`. All running media workers report the worker hash.
- `yarn build` passed, and `yarn test` passed 238/238 ([log](no-fork-artifacts/orchestrator-gate/node.log)).
- The extra Chromium skip is the harness-only `low-fps-layers.spec.ts`.
- Decision 0019: the single Firefox failure, the cold-camera first-decode budget, passed its isolated retry and scored 6/10 on both revisions in ten paired runs, so it is not a regression. A 40% failure rate on main is itself an open problem.
- Stock 3.31.0 cannot yet replace 0001, 0002 or 0004 without losing a guarantee. The fork stays the default.
