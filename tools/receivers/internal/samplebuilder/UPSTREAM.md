# Bounded metadata for the native load receiver

Based on `github.com/pion/webrtc/v4 v4.1.6/pkg/media/samplebuilder`:
`samplebuilder.go` and `sampleSequenceLocation.go`. Original MIT notices and
license are retained. The complete upstream depacketization and sequence-window
algorithm stays in this package; its two full-sequence-space pointer arrays are
replaced by sparse maps, with entries deleted on release/pop. A track owns only
its active reorder window and pending samples. No dependency cache is modified.

The public constructor memory test covers 64 independent tracks, and the public
Push/Pop test preserves exact frame bytes through reordering and sequence wrap.
This is load-generator tooling, not a gateway/native-Worker modification. It
still assembles encoded frames and does not attest decoded pixels. Independent
input decoding and sampled real-browser decode remain required.

The constructor also defaults to a 500 ms RTP timestamp assembly deadline.
A single missing packet must release later complete frames at low packet rates;
`WithMaxTimeDelay` can override this tooling default. Sequence-count and wrap
handling remain unchanged. This is media time, so a stopped stream requires new
packets before it advances.
