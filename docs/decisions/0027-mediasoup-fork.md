# 0027 — Pin a tested mediasoup fork release

Jetbridge uses stock upstream mediasoup 3.32.2 Node bindings and the Linux
x64 worker from the private `BreadGenie/mediasoup` repository. The only
Worker patch is 0002, the bounded UDP send queue. [Decision
0029](0029-gateway-media-authority.md) describes the gateway and supervisor
that replace the deadline and feedback patches.

## Installation

Yarn locks the upstream npm package. The installer skips the package's
Worker download and replaces only the worker binary with the matching
release asset. The release pin records the Worker SHA-256 and fork commit.
The gateway uses the public `createWorker` factory with the verified binary
path, including on Worker replacement. A development source build uses an
explicit startup setting and records the build hash and checked-out commit.

## Release and update policy

1. Fetch upstream tags and start `jetbridge/<upstream-version>` at the selected
   tag. Replay the bounded UDP queue patch and release workflow. Keep the
   upstream channel schema and Node bindings.
2. Run the upstream C++ and Node suites against the unmodified release and
   the fork. Tag the fork `<upstream-version>-jetbridge.<revision>`.
3. The Ubuntu 24.04 x64 release workflow runs both suites and publishes the
   tested Worker binary and SHA-256 file to the private repository.
4. Verify the downloaded digest, update the Jetbridge Worker pin and npm
   lockfile, and qualify the pair before an owned service rollout.

## Historical release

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
option. Upstream covers the reference and fallback clocks.

The fork retains mediasoup's ISC license and notices. Jetbridge continues
under AGPL-3.0-or-later.
