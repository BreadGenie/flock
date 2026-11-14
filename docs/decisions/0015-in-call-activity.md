# 0015 — Session-only in-call activity

Chat, raised hands and reactions use the existing authenticated control WebSocket.
The gateway owns one Daily module per Room alongside the participant roster; all
same-host Execution Shards and Workers share it (0010). No data transport, media
publication, usage counter, database content record or metering event is added.
Cross-host Room coordination remains outside the supported execution model.

The interface is sendChat(text), setHand(raised, connection?) and react(emoji),
with one immutable DailyState snapshot. Server-stamped subject, connection and
wall-clock time prevent client identity injection. Send and fan-out require live
participant grant and execution authority. Existing moderation removes recipients
before further fan-out; command acceptance alone is not enforcement completion.

Chat accepts nonempty text up to 4096 UTF-8 bytes, five sends per ten seconds,
and retains the last 100 messages. Unknown chat fields are rejected. Reactions
accept five fixed emoji, three per five seconds, and expire after three seconds
without replay. Hands are ordered by a server sequence (ties in wall time cannot
reorder them), keyed by authenticated subject and endpoint, rebound on reconnect,
and cleared on explicit leave or enforcement. A disconnected hand remains in a
still-live Room until reconnect, explicit leave, moderation or Room retirement.
A host grant explicitly includes moderate_hands; ordinary participants cannot
lower another connection's hand. Quotas share that endpoint key across reconnect.

Room retirement discards all activity. Restart and an empty Room discard history;
this is transient live-call state, without durable recovery. UI text nodes render
chat. MeetingSession owns unread state, device selection and output routing;
React, Vue and the pilot consume that same interface. Input capture is acquired
before producer.replaceTrack, keeping transport/publication identity stable.
Output selection uses setSinkId only when supported and applies to both current
and future attached remote tracks. Device removal selects the default input/output.

Pre-approved test seams: gateway WebSocket, packed SDK, real browsers including
the authenticated isolated pilot. Evidence and qualification limits belong in
[the feature evidence](../daily-features-evidence.md).

## Batch C activity additions

`createPoll(question, options)`, `votePoll(poll, option)`, `closePoll(poll)` and
`pinChat(message | null)` share the same session state and authority fan-out.
Host/cohost policy is rechecked for create, close and pin; legacy grants require
`moderate_hands`. Guests may vote. A subject has one changeable vote per poll,
including across endpoint reconnects, and closing freezes voting. Polls use
server-generated IDs and timestamps, 2–10 distinct options, a 1,024-byte question
and 256-byte options. Room history holds at most 20 polls; only a closed poll may
be evicted. A pinned message retains its original stamped message even when the
ordinary 100-message history rolls past it. Late joiners receive polls and pin.
Creation allows three events per ten seconds; votes, closes and pins allow ten
per ten seconds at the authenticated endpoint rate key. Unknown fields reject.
React/Vue session interfaces and panels consume the same immutable SDK snapshot.
