# 0016 — Durable roles and admission before media allocation

The control app owns Room admission policy, Subject roles and endpoint-scoped
waiting decisions. Grants assert host, cohost, member or guest, plus a validated
display name. Backend credentials alone may assert initial roles; participant
messages cannot. Role changes resolve against control's current Room policy,
rather than a client-supplied role or a cached grant. The gateway never creates
a participant for a waiter. Its existing admit transaction checks admission
again under the Room lock, alongside bans, endpoint closure and Session lifecycle.

The small admission interface is enter, snapshot, decide, set-role and leave.
The existing Operation/Outbox transaction records decisions. Snapshot entries carry
opaque revisions; decide requires those revisions and the active Session, so a
stale admit cannot undo a denial, ban or endpoint closure. Polling entry never
consumes a grant or creates a Connection Intent. SDK joining waits at this seam
before starting its media admission budget. Waiting ends on disconnect or grant
expiry. A denial remains terminal for that Subject/endpoint in the Session.

Reference inspected: the isolated pilot snapshot's guest_access.py,
api/meeting.py, doctype/meet_room/meet_room.py, internal_sdk.py and InternalSDK.vue.
Meet's room setting is open/restricted, not a separate guest-only lobby setting.
Open permits direct entry; restricted requires approval except for the owner or
previously approved signed-in members. Restricted guests receive a pending lease,
with a separate guest session proof and no media token. Signed-in waiters can get
a presence-preview token, but restricted unapproved users cannot preview the roster.
The host and cohosts get named requests and waiting-count notifications and may
approve/reject one or all. Signed-in rejection also bans the user; guest leases
use terminal state and generation checks. Only the owner can promote a currently
joined signed-in member; guests cannot be promoted. Existing cohosts cannot be
removed through the ordinary member-removal path. No inspected code automatically
admits waiters or ends the room when the owner leaves: pending requests remain for
a returning host or cohost. Guests use a link, validated display name and retained
session proof without Suite login.

The prior pilot rejected guests and unapproved members. Its guest interface now
uses Meet guest leases and validates the session proof for every subsequent grant.
Signed-in grant issuance may reach the lobby before approval. Only a trusted
backend may assert retained signed-in approval. Live Jetbridge role and admission
decisions are authoritative for this adapter. The blocker follow-up projects
current roles and approvals into Suite's member/cohost tables at permission
checks. Both host/cohost predicates and cohost-list reads consult authenticated
control policy and fail closed on authority failure. This direction preserves
the live socket decision fence; making Suite authoritative would leave existing
socket commands and delayed adapter writes as competing policy owners. Older
Suite admission and promotion methods cross the same control transactions via a
backend-authenticated actor identity, never an asserted role. Guest status reads
reconcile durable admission/denial into the retained Meet lease with its existing
proof and generation checks. These projections do not grant independent authority.
Signed-in admission is retained for the Subject; signed-in denial blocks further
entry for the Subject. Guest admission survives fresh grants for the same Session/Subject/endpoint;
each grant still crosses expiry, ban and endpoint-closure fences. Terminal denial
is retained for the guest identity.

Pre-approved test seams: gateway WebSocket, control API, packed SDK and real
browsers. Actual qualification is recorded in ../guests-lobby-evidence.md.

Issuance advertises lobbyProtocol=1. SDKs negotiate the waiting interface only
with that advertisement, retaining the existing bounded join behaviour with
older signaling peers. The gateway checks control admission even when clients
omit or forge the advertisement; it is capability negotiation, not authority.


Waiting-list changes now invalidate the host/cohost view over signaling. The SDK
exposes the event through the meeting snapshot; the pilot loads the named list
on invalidation and keeps a ten-second fallback poll. Notification carries no
waiting names or admission authority. Policy reads follow the same Room-before-
Session lock order as participant commands.
