# 0022 — Authorized, session-local room data

2026-11-17. Jetbridge supplies one room-data module over authenticated signaling.
Suite owns collaboration policy and presentation. The existing Daily interface
predates this decision and remains for compatibility; new collaboration uses
room data. Its removal is a separate migration, not an additional product layer.

The interface is configure(channel, policy), write(envelope), snapshot and
replay(sequence). Current grant identity supplies sender, connection and expiry;
the server assigns UUID, timestamp and monotonically increasing session sequence.
A client ID is opaque correlation only. Targeted append delivery uses subject
identity; invisible deltas still advance the sequence without revealing content.
Snapshots and replay apply the same visibility filter.

`read_data`, `send_data` and `manage_data` are explicit backend-issued grant
actions. Configuration additionally requires the current host/cohost role.
Channels default to unavailable. Policies choose append history or keyed state,
all/host/self writes, guest eligibility, optional allowed values and write-once
state. Presence-owned self state can be cleared on departure without deleting durable-for-session ballots. Self keys use authenticated subject identity; only a current host/cohost
with manage authority may remove someone else's self state. Closed channels
refuse all writes. Configure and write run synchronously after authority checks,
so permission changes cannot interleave within a mutation. The gateway's existing
removal, lease and decision 0021 renewal gates apply; current role changes apply
before subsequent mutations. Expanding authority requires a fresh grant.

This is a deep module at the authenticated signaling seam: bounds, identity,
ordering, visibility and replay are hidden behind the same small interface for
every application. No chat/poll vocabulary appears in its enforcement logic.
Suite maps chat to an append channel (2,000 characters, client ID echo), pins to
host state, hands to self state, reactions to short-lived presentation of append
events, and polls to host metadata plus one write-once self ballot channel per
poll. Suite validates questions/options, derives tallies and closes ballots by
closing their channel. Host-only chat changes the chat channel write policy.
These are application decisions, not separate platform feature methods.

All state is in process memory, never durable storage. It survives replacement
attachments and empty-room reconnects within the running gateway's session.
Session-end delivery clears its cache; a gateway restart loses data explicitly.
This matches legacy ephemeral storage, while extending empty-room lifetime to
the session. Limits: 32 channels/session, 200 entries/channel, 8 KiB/value,
96 KiB total retained entries, 16 KiB aggregate policy, 512 replay deltas,
16 deltas/page, 30 mutations/subject/10 seconds, 64 cached data sessions/gateway.
Stale replay cursors require a fresh snapshot; retained history is bounded,
so evicted messages cannot be promised after an arbitrarily long disconnect.
The SDK replaces a snapshot then serially applies replay, including notices that
arrive during reconciliation, and discards old-generation results after reset.
Append client IDs deduplicate within the 512-delta replay window; reusing an ID with different content fails.
It publishes roomData snapshots through MeetingSession and existing React/Vue
snapshot bindings.

No additional billable meter is introduced. Existing connection duration and
network usage accounting remains authoritative; data mutation counts are not
priced. No credentials, contents or new usage spool rows are emitted.

E2EE variants are outside this decision. Suite's existing admission rejects
E2EE rooms before grant issuance. This interface does not implement an encrypted
profile and must not be used to bypass that admission policy. No existing E2EE
room or legacy encryption handler is changed.

Deliberate differences: oversized chat is truncated by Suite to 2,000 characters
(the primitive rejects out-of-policy values); guests cannot vote; repeat ballots
are refused as in legacy rather than changing votes as Daily did. Reaction
presentation lasts three seconds and accepts the existing UI's five choices.
The primitive adds explicit data grants and bounded rate/size limits. A poll
consumes one channel for its lifetime, so channel exhaustion is reported rather
than deleting ballots or silently overwriting previous polls. The pilot's total
retained poll metadata is capped at ten. Broader retention and encryption remain
separate work.
