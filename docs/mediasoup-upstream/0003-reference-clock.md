# Preserve a Consumer's RTP reference clock after forwarding begins

Status: resolved in mediasoup 3.31.0. This draft records the regression and how
to verify the upstream fix.

## Reproduction

Use a VP8 Producer with two simulcast encodings with distinct SSRCs and
independent RTP timestamp origins. Start forwarding the lower encoding to a
Consumer while withholding that encoding's RTCP Sender Report. Send a report
for the higher encoding and make it the preferred layer while the lower
encoding remains active. Observe the Consumer's selected spatial layer and the
timestamps of forwarded RTP. Then send the missing lower-layer report.

The smallest executable fixture is the upstream worker test section
`RecalculateTargetLayers() does not switch away from the TS reference spatial
layer while it cannot tell its capture instant and its packets have been
forwarded` in `worker/test/src/RTC/TestSimulcastProducerStreamManager.cpp`. It
runs against the release's real stream manager with synthetic RTP and RTCP and a
controlled worker clock.

## Expected and observed

The Consumer keeps forwarding the lower encoding while it cannot align the
higher encoding to its active reference. Once it has both capture instants, it
selects the higher encoding and aligns the output to the established timeline.

In 3.19.19, changing the target could replace the reference after forwarding
had already begun if the old reference lacked a Sender Report. The new
encoding's independent timestamp origin could then cause a discontinuity.
In 3.31.0, `UpdateTargetLayers()` chooses the reference freely before the first
forwarded packet. After that point the stream manager aligns live encodings
from capture time or Sender Reports. If the reference stream dies and
alignment is unavailable, it projects the existing output clock to the
fallback keyframe before adopting that stream.

The proposed change is already in 3.31.0. Jetbridge drops its local reference
clock patch and uses the release's implementation. [Upstream fix](https://github.com/versatica/mediasoup/pull/2002)
