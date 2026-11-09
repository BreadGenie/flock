# Native batch-6 path probe

`tools/throughput` is a standard-library Go TCP/UDP tool. Build with the checksum-verified Go 1.25.3 toolchain selected in `scripts/build-scale-receivers.sh`, with `CGO_ENABLED=0`, into `.dev/scale-batch-6/throughput`. The exact build, hashes, flags and measurements are retained in `docs/scale-batch-6-artifacts/net*.log` and the batch evidence.

The devbox runs only the native client. The experiment VM runs the copied static server binary in the owned throwaway container. TCP port 17900 carries configuration/results; eight-stream tests bind UDP 17901–17908 during each run. UDP uses 1200-byte payloads and 1 ms pacing batches. Results count payload bytes, exclude network headers, and report sender and receiver independently. These measurements describe this pacing and this host pair; they do not isolate a provider or NIC ceiling. A setup ACK prevents TCP configuration decoding from consuming bulk payload bytes.

The post-matrix `-smooth` diagnostic changes only pacing: one writer rotates through the same UDP sockets and spaces packets by the requested aggregate rate, busy-waiting on at most one core. It reports actual sends when that writer cannot reach the target. This comparison distinguishes millisecond batching from a more evenly paced path; it is still a software/host-pair experiment, not an isolated NIC specification.
