# Allow worker-enforced expiry of transport and consumer resources

A controller can currently close an object when a timer expires. A delayed
controller can leave an existing native media path forwarding. An optional,
local worker deadline would let the controller place an upper bound on that
path. Existing resources without a configured deadline would keep their
present behavior.

Add an opt-in transport deadline and an independent Consumer deadline. Support
an independent Producer bound for relayed streams on a shared transport, so an
expired source does not affect other streams. A resource can start with an
expiry supplied at creation, or in a state that requires an explicit first
arming. A controller already using host boottime can supply an absolute
expiry in that clock domain. An alternative API can take a bounded duration
provided its acceptance semantics account for channel latency. Keep the clock
and suspend behavior explicit.

Check the active bound on the worker's RTP and RTCP dispatch paths, including
retransmission, padding and delayed requests. Once a resource expires, reject
any extension and make the transition observable. A controller can issue
renewal ahead of expiry and receive success only after the worker applies it.
Already submitted socket data is outside the deadline's scope.

A delayed keyframe request can outlive the Consumer that initiated it while
its Producer continues serving other Consumers. Associate queued requests
with live requesting resources and recheck them at callback execution. An
origin request can have different lifetime rules. When several Consumers
coalesce a request, closing one cancels only its own interest. Test both
consumer-only closure and closure of the publishing transport.

An isolated UDP test should stop the controller after establishing both paths
through a shared transport. The test should exercise RTP, cached
retransmission and independently induced feedback for the expiring resource
and a live neighbour. It should confirm that only the expired path stops
when the deadline passes, even if no controller callback runs, then reject a
late extension. Also test the opt-in creation gate, lease shortening,
explicit close and a still-authorized coalesced feedback request. The worker
deadline is a generic local mechanism. Authentication and policy remain in the
controller.
