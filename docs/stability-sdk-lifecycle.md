# SDK lifecycle and authority

`Call` owns media lifecycle work for the React and Vue bindings. Each activation
fences asynchronous capture, subscriptions, transport callbacks and join completion.
Tracks are announced only after receiver readiness succeeds. Failed setup closes
both Consumer sides before at most three attempts (250/500ms backoff). A lost
create reply is cleaned up by producer identity before another create. Cleanup
failure closes the attachment rather than accumulating ambiguous Consumers.

`inboundStats()` adds producer/Consumer identity, packets, decoded frames and audio
energy (where the browser supplies it). Counters must advance across samples of
the same producer; a connected transport or live track is insufficient evidence.
`mediaInventory()` returns this authenticated connection's gateway resources.

Applications can opt into recovery with:

```ts
const call = new Call({
  recovery: {
    freshGrant: async reason => backend.issueFreshParticipantGrant(reason),
    recapture: true,
  },
});
call.onRecoveryChange = state => showRecoveryState(state);
```

The callback returns `{token, project, room}` and runs on the application's
backend authorization path. It must issue a new single-use grant for every call;
backend credentials never belong in the browser. `recapture: true` is explicit
consent to reacquire desired mic/camera capture after signaling loss. Screen
capture is never automatically reacquired. Without recapture consent, reconnect
restores subscriptions only. `leave()` cancels recovery and pending media work.
Terminal authorization closures do not compete with a replacement attachment.

Recovery exposes `recovering`, `media_pending`, `exhausted` and
`authority_required`; `media_pending` does not assert packet delivery. Ordinary
signaling retries are 250/500/1000/2000ms; unavailable lease takeover switches to
1/2/4/8/16/32-second fresh-authority retries. Decision 0007 remains unchanged.

The same callback supplies proactive renewal. `renew()` is also public and
single-flight. Renewal starts 30 seconds before expiry, or halfway through the
remaining lifetime for short grants. One transient retry obtains another grant.
Successful renewal retains the Participant Connection and replaces transports
using refreshed TURN credentials. Live owned capture tracks move to the new
transports without another capture prompt; denied sources are stopped. Owned,
idempotent `closeTransport` waits for native closure before replacement.
No renewal revives expired native authority. Failed renewal surfaces
`authority_required`; a fresh attachment is necessary after terminal expiry.

The local demo opts into this behavior with `?recovery=1`. Its backend still owns
all grant issuance. Direct and relay renewal qualification is recorded separately
in `stability-batch-a-evidence.md`; this document makes no production fencing claim.
