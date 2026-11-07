# 0025 — Durable meeting transcription

The capture identity and its source-capture run share an ID. A separate
batch-transcription run references that identity and owns the Original
Transcript. A future video output can reference the same capture and define
its own publication and deletion fences. Jetbridge owns capture and inference.
Suite retains Room Owner assignment, Drive publication and participant notices.

## Interfaces

The gateway authorizes start and stop against a current host or cohost
attachment. Control serializes admission by project and Room and rejects
inactive and E2EE sessions. The gateway broadcasts the capture state and
supplies the same state during Join. The Media Session's encryption policy is
fixed at creation. The last participant leaving, an explicit stop, authority
ending the session, and the four-hour cap close the capture. A missed gateway
lease closes an interrupted capture and queues its retained audio. A subsequent
explicit start creates a new capture.

The capture module receives 24 kHz mono PCM from a scoped audio consumer on the
authorized Producer's home shard. A separate local process decodes each scoped
RTP feed so the gateway process stays free of decode modules. Each speaker has
a separate timeline. Control
commits PCM, hash, participant attribution and offsets in the same MariaDB
transaction. The gateway bounds its pending segments and records loss when a
source or the capture is interrupted. Recovery conservatively marks the
unconfirmed tail, which can overlap already committed audio. This deployment's
DB disk is the source durability seam. Replicated source storage and independent
video output lifetimes require further qualification.

Default admission reserves up to 128 MiB per capture, supports two active captures
per project, and limits retained plus reserved source bytes to 512 MiB per project
and 1 GiB globally. The storage free-space floor is 9 GiB. A capture that uses its
reservation stops with a marked gap. These limits are pilot defaults and can
end high speaker-count captures before the four-hour cap.

The shared worker pool takes the oldest ready item from the project least
recently served. The job's model pins, title and vocabulary are frozen before
capture. Participant hints collect up to 100 names while capture is active.
The worker authenticates with a pool key and presents its expiring attempt
credential at a scoped source URL. Replacement attempts get distinct
credentials and reuse the durable recognition checkpoints. Completion,
retry and publication require the current lease. Three retries precede final
partial or failed publication when applicable.

Control creates the structured and text artifact together and writes the signed
completion event into the lifecycle webhook outbox in the same transaction.
The pilot commits owner-private Drive publication and the queued owner email
before acknowledging delivery. Both the result and the application delivery
have a single durable identity. Successful and partial audio is purged after
acknowledgement. Failed-job audio expires seven days after failure. The
Original Transcript remains independent of source retention.

The worker marks each source for which it ran inference. A checkpoint emits a
stable, attributed sample count through a durable handoff to the metering spool.
The cursor and terminal observation use the existing retirement contract.
Operational health exposes aggregate queue depth, queued audio, oldest job age,
completed source rate, retries, failures and healthy workers.
