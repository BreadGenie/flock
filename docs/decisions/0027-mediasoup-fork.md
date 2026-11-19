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

The UDP send-queue limit and the enhancement-layer inactivity interval are
candidates for configurable upstream options. The scoped retry may also be
proposed once its impact is qualified. Native authority and feedback-window
ownership implement Jetbridge-specific execution policy. The reference-clock
and fallback-clock changes were covered by upstream 3.31.0.

The fork retains mediasoup's ISC license and notices. Jetbridge continues
under AGPL-3.0-or-later.
