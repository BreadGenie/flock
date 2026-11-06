# Scale probes

Run from the repo root after `yarn build`. `scripts/scale-evidence.sh LOG COMMAND...`
records command/status/provenance. `scripts/scale-load.sh` runs increasing native
receiver counts. Each receiver owns a UDP socket/PlainTransport, consuming all
four Opus-silence sources. No browsers/encoders, ICE, SRTP, TURN, authority,
metering or control are simulated by that probe. This is a lower-cost data-plane
baseline, never a claim that the current application supports those participants.
`N=100 python3 scripts/scale-admission.py` measures the unchanged
control/gateway path with the programmatic test-only cap override, no media.
The deployment entry point always retains its default two-peer cap.

`N`, `PUBLISHERS`, `SECONDS`, `BURST`, `BUFFER` configure the native probe.
BURST sends that many packets per publisher per 20ms tick. RTP contains valid
Opus silence, increasing sequence/timestamps and unique source identities.
Every endpoint must receive every source and advance actual packets; correlated
RTP timestamps measure colocated send-to-receive latency. No speech quality,
video decode, network WAN delay or sustained throughput promise follows.
Raw host counters include unrelated traffic; endpoint bytes exclude UDP/IP and
RTCP. Linux socket grants must be probed separately; a requested buffer is not
an actual grant. CPU is one-core percent, RSS is Worker high-water KiB.

Pressure checks reject local memory `some avg10 >= 1` or CPU `some avg10 >= 50`.
These are abort budgets, not capacity thresholds. Keep load bounded and stop
escalation if pressure rises. A failed probe is unqualified, not a saturation
point. Workers and sockets close in finally; no load server persists.

For real browser quality use the existing `tests/browser/media.spec.ts` and
`video-receive-health.spec.ts` against the local dev stack. Browser evidence
remains a separate small-scale check, never extrapolated to the native N count.

The admission supervisor samples pressure outside the busy Node event loop and
stops its owned process group on pressure growth or the wall-clock budget. The
first unsupervised target-count attempt exhausted the Node heap; retain that
failure rather than rerun it on the shared devbox. Do not run gates during load.
