# Keep in-call activity session-local

Use the authenticated signaling WebSocket and one gateway-owned state for chat, hands, reactions, polls and pinned chat across same-host shards. Live authority gates sends and fan-out, host policy gates moderation, and endpoint and subject identities fence reconnect, rate limits and polling votes. Keep bounded transient history only for the live call, with one immutable SDK snapshot and no usage or durable content records.
