# Use durable Rooms with successive Media Sessions

Keep the Room as durable policy and serialize ensure, admission, ending and successor creation under the Room lock, fencing each live call by explicit session identity and incarnation. An ending session blocks replacement until all old execution is proven retired or past the local lease safety window, and retries preserve their operation and session identity. Adopt legacy incarnation 1 in place and keep its compatibility path limited to that incarnation. See the [session contract](../specs/live-session-lifecycle.md).
