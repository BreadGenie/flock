# 0027 — Pin a tested mediasoup fork release

Jetbridge uses the Linux x64 mediasoup worker and the matching Node bindings
from the private `BreadGenie/mediasoup` repository. Upstream version 3.31.0
already preserves a live simulcast clock and projects it across a fallback
when the reference dies. Jetbridge uses the upstream 250 ms minimum audio
observation interval.

## Installation and authority

Yarn locks the upstream `mediasoup` npm package at the same version as the
fork. The installer skips its worker postinstall and overlays the package's
`node/lib` with the complete Node output from the fork release. This keeps
dependency resolution in the normal lockfile and gives both sides of the
worker channel bindings generated from one FlatBuffers schema. The worker
and bindings are separate assets with independent SHA-256 pins. The artifact
manifest records their release and fork commit.

All Jetbridge gateway Workers use the fork's managed factory with the
verified binary path. The factory requires Linux boottime authority gates
for WebRTC and pipe traffic from creation. Even with valid signaling, packet
delivery requires an armed, live transport and, where required, live
Publication bounds. An expired resource cannot be revived. Queued feedback
retains the windows of its actual requesting Consumers, with immediate
revocation on close. Existing conservative boottime margins stay in the
gateway. This carries forward the fail-closed contract in decision 0004.

The ordinary mediasoup factory remains available to upstream applications and
tests. The gateway checks for the fork's factory at startup and passes its
verified binary explicitly, including after a Worker failure. Its default
hash comes from the source-controlled release pin. A development source build
uses a separate explicit startup setting and records the build hash and
checked-out commit locally.

## Release and update policy

1. Fetch tags from upstream and push the required upstream release tags to
   the private repository. Create `jetbridge/<upstream-version>` at the exact
   selected tag.
2. Replay the native changes as separate commits. Keep schema additions
   append-only for that upstream version and regenerate both bindings.
   Compare behavior with upstream and drop overlapping changes after
   exercising the relevant regression fixture. Test the unmodified release
   as a baseline and the fork with the same worker and Node test suites.
3. Tag the fork commit `<upstream-version>-jetbridge.<revision>`. The Ubuntu
   24.04 x64 workflow runs both suites, packages the tested worker and Node
   bindings, and publishes their SHA-256 file. If a tag fails, create a new
   revision tag after fixing the failure.
4. Update the Jetbridge patch-free install pin with the repository, tag,
   commit and both digests. Run the paired media and local gates before
   installing the release through the owned service lifecycle.

Release `3.31.0-jetbridge.4` retains native deadlines (0001), the bounded UDP
send queue (0002) and feedback-request authorization (0004). It removes the
150 ms enhancement-layer inactivity interval (0006) and the early fallback
keyframe retry (0008), restoring upstream's 1,500 ms interval and ordinary
retry behavior. The early retry was introduced for the shortened inactivity
path. The restored timeout and ordinary retry are qualified by the fallback
tests, including loss of the initial request. A 120-second Chromium steady
camera run at 5 fps on the 150 ms build produced 985 PLIs and 276 presentation
gaps over 300 ms. Five subsequent paired 60-second samples emitted 2,427
PLIs on `.3` and zero on `.4`. Deliberate unpublish already sends
`producerClosed`, which lets the viewer cover the tile. The existing-Consumer
fallback test allows up to 2,000 ms for an unsignalled layer stop.
[Low-fps timing evidence](../low-fps-layers-evidence.md)
[Paired release measurements](../no-fork-artifacts/low-fps-pairs.txt)

The UDP send-queue limit remains a candidate for a configurable upstream
option. Native authority and feedback-window ownership implement Jetbridge
execution policy. Upstream 3.31.0 covers the reference and fallback clocks.

The fork retains mediasoup's ISC license and notices. Jetbridge continues
under AGPL-3.0-or-later.
