# Framework bindings share one core meeting session

Status: accepted for the first Phase D slice, 2026-11-06.

Use four independent packages: headless `@jetbridge/react` and `@jetbridge/vue`,
plus `@jetbridge/react-ui` and `@jetbridge/vue-ui`. A combined package would make
framework peer resolution and tree shaking part of every consumer's interface.
Separate packages keep framework ownership explicit and CSS opt-in.

The deep module is core's `MeetingSession`: one exclusive `Call` owner, immutable
snapshots, subscription cleanup, local/remote track reconciliation, explicit
activation and visible operation errors. Bindings adapt that seam to their
framework; neither implements signaling, ICE recovery, authorization or crypto.
The original `Call` interface remains available. A participant represents a
Participant Connection, keyed by connection id, with an application-asserted
Subject. Presence is independent of publication, so receive-only participants
remain visible. Additive signaling presence/producer metadata stays authenticated
to the admitted Room. No application moderation controls or credentials enter UI.

Public interface:

- React: `MeetingProvider`, `useMeeting()` returning `{session,snapshot}`,
  `useTrack(track)` returning a playback ref.
- Vue: `createMeetingPlugin(session?)` per app, or `provideMeeting(session?)`
  per subtree; `useMeeting()` returning `{session,snapshot: ShallowRef}`;
  `useTrack(elementRef,trackRef)`.
- Both re-export `MeetingSession` and snapshot/participant/remote-track types.
  The optional session argument is initial-only and exclusively owned. Never
  share it across providers/apps or mutate its underlying Call callbacks.
  React unmount, Vue subtree unmount and plugin app unmount leave their session.
  SSR never activates; join is an explicit browser action.
- Session: `getSnapshot`, `subscribe`, `join(url,grant)`, `leave`,
  `setSource(source,enabled,deviceId?)`, `selectDevice`, `devices`,
  `restartIce`, `inboundStats`, `reportError`. Errors retain their original
  typed class/code; action promises reject as well as updating notices.
- Snapshot: connection state, participant connections, local tracks by source,
  remote tracks by publication/connection, last error (including closure code).
  No active-speaker signal exists in this core release.
- UI: `Meeting`, `ParticipantTile`, `Track`, `Toolbar`, `DeviceChooser`,
  `Notice`, `defaultStrings`, `Strings`. Partial strings override defaults,
  including a notice formatter for typed errors. React's `layout(tiles)` and
  Vue's `layout` slot replace layout. Smaller exports allow complete custom
  compositions. Only explicit clicks enumerate devices or publish tracks.
  `@jetbridge/<framework>-ui/style.css` is optional scoped CSS, with no reset.

Both examples are outside Yarn workspaces. They install npm-packed files, have
independent lockfiles/builds, and each backend alone mints grants using the local
project credential. Ports 7892/7893 are loopback-only and avoid existing ports.
All client packages are version 0.1.0 in this development release train; exact
framework versions and tarball digests live in the generated release manifest.
No registry release or N-1 compatibility qualification is implied.

This is not full Meet parity. Captions and collaboration can be composed beside
tiles through the layout extension or custom composition; no fabricated transport
or data interface is introduced ahead of the core contract. Processing, Shared
Stage projection, recording, Suite identity/lobby/roles, scheduling/Calendar,
Drive delivery, effects, E2EE enrollment and operator UI remain follow-ups.
The bounded session batch adds recovery configuration/state, transactional input
replacement and core-owned automatic element playback. The pre-release retry facade and
Enable playback buttons were intentionally removed; useTrack remains the playback
primitive. See `../automatic-meeting-primitives-evidence.md`. Speaker selection, preview reuse
and broader qualification remain open; see `../small-meeting-session-evidence.md`.
See ../../.scratch/phase-d/issues/01-meet-parity.md.
