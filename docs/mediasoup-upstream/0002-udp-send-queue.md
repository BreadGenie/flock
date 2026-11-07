# Allow a bound on pending UDP sends

Status: not filed upstream. Jetbridge dropped the patch in [decision 0027](../decisions/0027-mediasoup-fork.md).

When `uv_udp_try_send()` cannot send immediately, the Worker copies the
datagram into an allocation for `uv_udp_send()`. While libuv has a pending send
on a socket, further try-sends can return `UV_EAGAIN` before reaching the
kernel. Stock 3.31.0 sets no byte or datagram limit on those allocations.

Consider an optional per-socket byte and datagram limit checked before the
fallback allocation. On overflow, report failure through the existing send
callback. Keep the synchronous send unchanged. Jetbridge's implementation uses
1 MiB or 1,024 datagrams. A Worker test can prime one pending request and vary
payload size to exercise each limit independently.

[Queue behavior and local reproduction](../fanout-memory-evidence.md)
