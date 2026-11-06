# SFU UDP buffers

The shared WebRtcServer requests 8 MiB receive and send buffers by default.
`RTC_RECV_BUFFER_SIZE` and `RTC_SEND_BUFFER_SIZE` accept integer bytes from
16 KiB through 1 GiB. Invalid values fail startup before a Worker is allocated.

Deployment owners provision `net.core.rmem_max` and `net.core.wmem_max` at least
8388608, preserving any higher existing value. This repository never changes
sysctls. Recreate the listener during a planned drain/restart after provisioning;
changing a ceiling does not resize an existing socket. Verify `/health.udp` and
authorized `mediaEvidence.udp`: requested bytes, granted `receive`/`send`, socket
`drops`, and observation time. Missing `ss`/unsupported OS reports null rather
than fabricating a grant. Linux reports doubled SO_RCVBUF/SO_SNDBUF accounting;
a reported 8 MiB can mean the requested 8 MiB was clamped to a 4 MiB ceiling
and then doubled. Compare the host ceilings as well as the reported buffer.

`node scripts/udp-buffer-burst.mjs` compares two isolated owned gateways on
HTTP 7898 / UDP 50105. Each receives 10000 datagrams of 1200 bytes while its own
native worker is paused. It always resumes and closes that worker. It records
socket drops, host Udp RcvbufErrors deltas, burst time and CPU tick observations
in `.dev/batch-b-udp-burst.json`. CPU is expected to be zero while paused; this
is queue absorption evidence, not a CPU/load/call-capacity benchmark. Random
UDP payloads are rejected by the SFU after resume. Host counters are shared and
may include unrelated traffic; per-owned-socket drops are the primary evidence.

This shared devbox's ceiling is not changed. Above-request ceiling qualification,
production RTP burst latency and capacity remain deployment qualification work.
