Speech detector implementation adapted from Suite's
`suite/meet/sfu-server/src/stt/SpeechDetector.ts`, read from the local reference
checkout on 2026-11-17. Suite distributes that implementation under GNU AGPL v3,
the same license as Jetbridge (see the repository `LICENSE`). The model has its
independent MIT license and pinned source manifest in
`packages/server/assets/silero-vad/`.

The decoder installer downloads imageio-ffmpeg 0.6.0's Linux x64 wheel, verifies
its SHA-256 and extracts FFmpeg 7.0.2 into ignored local development state. It
executes no Python package code. The wheel and binary hashes are pinned in the
installer. No decoder binary is distributed in this repository. Deployments
must supply and qualify their own `FFMPEG_PATH`.
