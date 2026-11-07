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

Configure automatic recovery once at the application authorization seam:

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
Successful renewal retains the Participant Connection and its transports,
refreshes the ICE servers and restarts ICE on those transports. Denied sources
are stopped and newly authorized directions can open.

When the configured relay is unavailable, protocol 1 join and renew replies
include `iceServers: []` and `relayUnavailable: true`. The SDK can join over
direct paths. An application that sets `iceTransportPolicy: "relay"` receives
`turn_unavailable` immediately. Renewal extends grant authority while keeping
the previous ICE servers without restarting ICE. Existing relay credentials
retain their own expiry. The next healthy renewal refreshes ICE normally.
Older SDKs apply the empty list and restart ICE. On a relayed session they may
end the call with `ice_refresh_failed` if no fresh relay path is selected within
five seconds.
No renewal revives expired native authority. Failed renewal surfaces
`authority_required`; a fresh attachment is necessary after terminal expiry.

The local demo opts into this behavior with `?recovery=1`. Its backend still owns
all grant issuance. Direct and relay renewal qualification is recorded separately
in `stability-batch-a-evidence.md`; this document makes no production fencing claim.

## Media health and bounded repair

`mediaHealth()` reports exact Producer/Consumer IDs, typed `MediaHealthState`,
attempt counts and `expectedActivity` (`active` or `unknown`). This is separate
from signaling state. Core owns the sampler and repair ladder; framework bindings
continue to expose core errors. `onError` receives `JetbridgeError` with code
`media_recovery_exhausted` when a path gives up. Applications should show that
terminal error; the engine does not restart an exhausted ladder indefinitely. Joined state alone is not health.

Video source activity uses changes in a private 16×16 captured-track pixel sample,
not outbound RTP, encoding counts or frame timestamps. No pixels are exported or
retained in reports. Static or unavailable capture, rejected probe playback,
missing/reset counters and hidden documents cannot establish a stall. Sampling
is conservative: small or periodic motion may remain unknown. It does not prove
camera/display provenance or physically visible content. Audio retains its source
energy meter. Receivers require positive exact-Producer ingress evidence. A
natively muted receiver supplies independent no-delivery evidence before its
first RTP report; missing stats alone do not.

After three eligible flat samples and the startup grace, send repair tries track
reattachment, send ICE restart, republication of the owned track, then one send
transport replacement. Video receive repair requests an owned keyframe, recreates
the Consumer at most twice, then replaces the receive transport once. Audio uses
three Consumer recreations before that transport replacement. Replacements reuse
current authority and owned tracks, without capture prompts. The opposite
transport is retained. Other paths sharing the replaced transport are recreated,
so this does not promise uninterrupted media on that direction.

The next three eligible flat samples after the ladder produce typed exhaustion;
there is no automatic infinite reconnect loop. Three successive progress samples
are needed to clear degradation. Counter decreases require fresh positive
progress before becoming eligible again. Missing evidence stays unknown.
Visibility changes preserve attempt budgets; renewal creates a fenced media
activation. A late repair may not stop a track transferred to renewed authority.

Inventory polling reconciles both lost publication and lost closure events.
`exportDiagnostics([{producerId, playRejected, paused, readyState}])` accepts only
application-supplied playback metadata: playback rejection and actual media loss
are different observations. RTP and decode may continue while an element cannot
play. See [batch C evidence](stability-batch-c-evidence.md) for measured local
bounds; polling is not a real-time scheduling guarantee.

## MeetingSession integration

`new MeetingSession({recovery:{freshGrant,recapture:true}})` configures the same
Call recovery engine. An existing exclusive Call remains supported. Snapshots
expose recovery state, per-path media health and reconciled current local tracks;
React/Vue UI display these independently of blocked element playback. Freeze the
backend request identity for each activation; the examples capture room/subject
at Join. Core rejects reconnect/renew grants targeting another project or room.
The signaling endpoint remains fixed for recovery. Leave cancels pending work.

`selectDevice` uses core `replaceInput`: acquire/validate, replace the existing
Producer track, then stop the old input. Acquisition/native rejection and
successful rollback preserve the working publication. Capture transferred to
retained or newer publication ownership cannot be stopped by obsolete work;
retained ownership lasts through republish commit. If rollback itself fails,
core visibly removes/closes the broken publication and reports a terminal input error. The
original live track remains retained until an ordinary source enable or unpublish/Leave;
unpublish/Leave stops it. Failed server retirement disposes the call. Retained
capture is not presented as a working publication. No automatic retry is added.
Preview reuse and automatic unplug recovery remain deferred. Failed native rollback
cannot use the existing health ladder after its Producer is retired. Automatically
republishing here would need new coordination with newer device/mute intents;
this batch does not introduce that engine. The error is honest and no repair API
is required or added. It does not claim that retained capture is being sent.

Playback attachments return only detach. Core retries blocked play synchronously
on trusted document pointer/keyboard input and paused/blocked elements on visible
resume, pageshow and visibility change. One document listener set serves both
bindings; one pending play per attachment collapses bursts. Detach, replacement
and track end release listeners and fence delayed completions. There is no timer
or capture/signaling work in playback recovery, no audio muting workaround and no
promise to bypass browser policy. `onBlocked` remains a passive core observation
of NotAllowedError; a resolved play clears it. React `useTrack(track)` returns a
ref; Vue `useTrack(element,track)` owns teardown with no return facade.
`usePlaybackTrack`, attachment `.retry()` and Enable playback buttons are removed
intentionally before release. Default Meeting UI shows connection state, a plain
Reconnecting notice during recovery, and errors; raw health rows remain diagnostic
snapshot data rather than default product fields. The examples already use the
single `recovery: {freshGrant, recapture:true}` config, pinned to Join identity;
applications provide authorization, not media repair orchestration. See [scoped evidence](small-meeting-session-evidence.md)
for actual qualification and the open Firefox direct-renewal gate.
