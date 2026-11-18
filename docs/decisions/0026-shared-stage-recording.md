# 0026 — Shared Stage recording

A host or cohost starts one Capture with a fixed choice of video, transcription,
or both. The SDK's existing transcription-only interface still starts the
same source-capture module. Control validates the choices, reserves each
selected output atomically, and rejects admission for encrypted sessions or
when either selected output has insufficient capacity or storage. The
Capture ID and gateway clock anchor both outputs. A video startup waits for
the recorder's first frame and MediaRecorder launch before announcing capture
to the Room. The recording event also carries the media start offset. A stop,
four-hour limit, final participant departure or gateway expiry ends capture.
Loss of an individual output interrupts that output. Recoverable media from
the other output remains eligible for delivery.

The recorder is a user service on the same devbox as Control and the gateway.
Its only media authority is a short-lived Processing Run attempt grant.
Control binds it to one Capture and live Media Session, and allows one
attachment. The gateway accepts it on a separate receive-only WebSocket
protocol. It never admits a Participant Connection, uses human capacity,
generates presence or obtains room-data, chat, publication or moderation
authority. The gateway chooses producers from the authorized Shared Stage
and exposes its current roster, camera order, screen shares, spotlight and
active speaker. It attaches all authorized audio. Native deadlines bound
consumers to the recorder lease and the publisher's current authority.
Detached finalization can continue after the Media Session ends.

The worker runs Chromium with an in-browser 1280×720 canvas and 30 fps
capture stream. Web Audio mixes incoming tracks into that stream. It runs
without a virtual display, an audio daemon, system packages, sudo or a remote
GPU deployment. The default page renders named camera or avatar tiles,
speaker highlighting and the first screen share with a participant sidebar.
The worker's Chromium launch and capture pipeline are independent of the
participant browser.

## Renderer interface v1

An application can supply a page URL keyed by Project in an operator-owned
JSON file. Use HTTPS or loopback HTTP. The browser isolates captures in
separate contexts, loads assets from the configured origin and keeps
the Processing Run credential in the worker process. This is a trusted
media application. The worker injects the receive and capture runtime.
An application page may register `window.jetbridgeRenderer = {version: 1, draw}`.
Its synchronous `draw(context, {snapshot, videos})` receives the 2D canvas
context and current projection. `snapshot` has `version`, `revision`,
`observedMs`, `members` (connection and name), `stage` (ordered camera IDs),
`spotlight`, `activeSpeaker` and authorized `publications` (ID, connection,
kind, source and shard). `videos` maps publication IDs to browser video
elements. The runtime owns frame cadence and the audio mix.

The worker reads full ordered snapshots, so a snapshot replaces every
previous selection. Startup attaches current media, waits for decoded
initial video, draws the initial scene, waits one animation frame, then
starts MediaRecorder and reports readiness. A projection failure ends
that recording epoch. Call controls, moderation, private notifications,
polls and historical chat never enter the projection. Public chat,
reactions, raised hands, the timer and Suite's exact layout are deferred
until its renderer bundle is integrated.

## Durability, publication and accounting

Chromium writes VP8/Opus WebM chunks. Media is flushed before the append-only
segment journal commits each byte range. Recovery reads through the last
complete journal record. The first attempt owns live collection. A replacement
attempt finalizes committed source as Partial with a gap, or reports Failed if
there is no usable media. Finalization runs the pinned FFmpeg and verifies
H.264/AAC, 720p and 30 fps with ffprobe before publishing the faststart MP4.
The attempt produces a distinct temporary output and Control accepts terminal
publication only from the current lease. Retrying publication returns the
existing outcome. Each output has its own signed webhook stream. Project
backend credentials authorize MP4 download, delivery acknowledgement and
deletion. Participant and worker credentials do not authorize downloads.

A deployment reserves twice the per-capture byte allowance, including space
for source and finalization. The pilot defaults are one recording at a time,
512 MiB per capture, a 4 GiB storage quota and a 9 GiB free-space floor.
Recording workers share the local storage root with their Control deployment.
Dev and pilot use different roots on the same host. A filesystem lock admits
one process per root. Only live runs hold the full reservation. Terminal
runs count the bytes of the files still on disk. Each worker has a two-CPU
quota and a 2 GiB memory ceiling. Source and uncommitted outputs are retained
until successful or partial delivery acknowledgement. Failed sources expire
after seven days. The published MP4 counts against retained storage until
explicit deletion. Cleanup leaves the other selected output and its sources
available. Health reports aggregate counts for each deployment.

One terminal recording duration observation per composed output enters the
existing durable spool and ledger. Its stable source binds to the authorized
host connection at capture admission. Duration is measured in milliseconds
and reported separately as composed seconds. Retries reuse the same source
identity, and a failed run with no composed artifact creates no recording
charge. The pilot attributes the completed duration to the UTC month of the
capture start. A separate pricing decision is required for commercial rates.
