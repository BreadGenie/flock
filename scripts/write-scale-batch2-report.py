#!/usr/bin/env python3
"""Format captured measurements; never fill an unobserved field with zero."""
import json,re
from pathlib import Path
root=Path('docs/scale-batch-2-artifacts')
def load(name):
 out={}
 for line in (root/name).read_text().splitlines():
  try:r=json.loads(line)
  except ValueError:continue
  if isinstance(r,dict) and 'artifact' in r:out[r['artifact']]=r
 return out
summary=load('recovered-twcc-summaries-v2.log');resources=load('recovered-twcc-resources-v2.log');senders=load('recovered-twcc-senders-v2.log');observed=load('recovered-twcc-observations-v3.log')
rows=[dict(summary=s,resources=resources[k],senders=senders[k],observations=observed[k]) for k,s in summary.items()]
Path('docs/scale-batch-2-summary.json').write_text(json.dumps(rows,indent=2)+'\n')
def num(x,d=3):return '—' if x is None else f'{x:.{d}f}'
def name(row):
 o=row['observations'];return f"{o['publishers']} pub / {o['requested']}"+(' storm' if 'storm' in o['artifact'] else '')
def link(row):return f"[{name(row)}](scale-batch-2-artifacts/{Path(row['summary']['artifact']).name})"
def triple(d,scale=1):return '—' if d is None else '/'.join(num(d[k]/scale) for k in ('p50','p95','max'))
def first(d):return '—' if d is None else f"{num(d['p95']/1000)} ({d['n']})"
def table(headers,lines):return '\n'.join(['| '+' | '.join(headers)+' |','| '+' | '.join(['---']*len(headers))+' |']+['| '+' | '.join(map(str,line))+' |' for line in lines])+'\n'
text='''# Scale batch 2 evidence

**The requested grid and storm were measured; capacity qualification failed.**
This is an encoded-media load qualification attempt, not permission to raise the
production cap. The native rig submitted 1000 real WebRTC receiver attempts in one
process. Successful signaling joins, completed ICE/DTLS and advancing media are
reported separately below. Do not describe the failed targets as 1000 healthy receivers.

The user opened the quiet window on 2026-11-07. Every retained final row starts with
`python3 scripts/scale-quiet.py`, recording no competing Meet/Playwright/vitest/
Chromium process, CPU PSI avg10 at most 5 and memory PSI at most 0.1. Those are rig
safety thresholds, not product SLAs. The pressure supervisor owns only its new
process group; it stops on CPU PSI above 50, memory PSI growth above 0.1, deadline,
or a new competing Meet runner. The remote guard uses the same 50/0.1 thresholds.
Rejected and superseded attempts are retained; none is silently promoted to a pass.

## Proof register and interpretation

Every raw log contains exact `HOST`, `SHA`, shell-escaped `COMMAND`, output and
`EXIT`. The launcher/SFU/control host is `suhail-s-devbox`; nested SSH execution
prints generator host `runway-shenanigans` (103.48.90.155). The outer HOST is not
misrepresented as the remote host. The final tables are direct formatting of the
JSON result lines in [recovered-twcc-summaries-v2.log](scale-batch-2-artifacts/recovered-twcc-summaries-v2.log),
[recovered-twcc-observations-v3.log](scale-batch-2-artifacts/recovered-twcc-observations-v3.log),
[recovered-twcc-resources-v2.log](scale-batch-2-artifacts/recovered-twcc-resources-v2.log)
and [recovered-twcc-senders-v2.log](scale-batch-2-artifacts/recovered-twcc-senders-v2.log). Those files record
the exact summarizer commands, source SHA and exit codes. Raw per-receiver records
remain in each linked row. Pre-commit build captures identify base HEAD plus the
working tree committed next; they are not represented as clean-checkout builds.
The TWCC receiver build used base 2d0cfaa plus the changes committed in 9d4d43d.
Its actual VCS/module information is retained in receiver-build-metadata-twcc.log,
and executable hashes are authoritative. [commands.tsv](scale-batch-2-artifacts/commands.tsv) indexes the exact command,
exit, source SHA and digest of every evidence log except the index-writing capture itself. Unrounded combined data is in
[scale-batch-2-summary.json](scale-batch-2-summary.json).

Percentiles use sorted index floor(n×q), capped at n−1; they are not interpolated.
Display rounding is not an estimate. Ready time starts before grant mint and ends
after consumer resume ACKs; it does not attest first RTP or decode. First-RTP
percentiles are conditional on receiving packets and explicitly show sample count.
A completed hold is not automatically a quality pass. Exit 0 checks encoded
progress; exit 2 preserves admission/media failures. No full-workload/Safari,
paid-meter, exact sender-loss or isolated Worker saturation qualification is claimed.

Final source provenance (the linked log contains the full exact command):

'''
text+=table(['Row','Source SHA','Exit','Quiet CPU / memory avg10'],[[link(r),r['observations']['provenance']['SHA'][0],'/'.join(r['observations']['provenance']['EXIT']),f"{r['observations']['quiet']['pressure']['cpu']} / {r['observations']['quiet']['pressure']['memory']}"] for r in rows])
text+='''
The final matrix uses receiver commit 9d4d43d with transport-cc negotiated,
received video sequence extensions counted, and emitted feedback independently
observed at the Pion RTCP writer. The earlier grid-final/grid-split rows omitted
that negotiation. They are **legacy feedback-profile diagnostics**, not final
browser-equivalent congestion evidence. Their raw values remain unchanged in
legacy summary files. The full grid, storm and all six gates were repeated after
the correction. The app's authority/native queue fixes are at 2d0cfaa and earlier;
no transaction, lease or production cap was relaxed.

Collector serialization changes were made after the measured rows and gates;
they do not alter product/receiver code. Syntax checks and a local collector
fixture cover these changes; the remote logging revision was not load-rerun.
A collector audit found stdout/stderr interleaving: large resource records could
interrupt receiver records, and exact Pion error diagnostics could split JSON.
The raw files are unchanged. scripts/scale_records.py removes literal CR/LF
framing, extracts complete supervisor JSON, and removes only the exact timestamped
Pion `Incoming unhandled RTP ssrc(1234)` diagnostic. It then parses complete JSON
objects without reconstructing numeric fields. Recovered observations include
raw/normalized hashes and exact object spans/hashes for audit. All rows require
recovered path count to equal the receiver's final path count and join/error count
to equal requested attempts. The final 1000-receiver rows recover one and thirteen
records respectively; initial failed recovery is retained in
recovered-twcc-observations.log (EXIT=1), v2 recovered the path count but exposed a diagnostic inside a JSON field name.
The final v3 recovery handles both exact EOF and codec-not-found diagnostics,
validates mandatory native health fields, and passes all counts (EXIT=0).
recovered-twcc-summaries.log (EXIT=1) retains the intermediate schema failure;
the final summaries/resources/senders use the -v2 artifacts (EXIT=0).
Earlier line-parser summaries remain as twcc-*.log and are superseded. Future
collection serializes child lines against supervisor samples and separates remote
receiver JSON/stderr from resource stdout. collector-serialization-final.log verifies
40 records of 100000 payload bytes alongside supervisor samples (EXIT=0).

Raw command lines retain capture-helper trailing spaces verbatim; source-only
diff checks exclude those immutable raw artifacts.

## Workload, rig and direct path

One publisher, then three publishers, each with synthetic 440 Hz audio and a
moving 1280×720 canvas captured at 30 fps. VP8 simulcast caps are configured at
120000/500000/1800000 bit/s (quarter/half/full resolution), not asserted achieved
bitrates. Every admitted receiver subscribes to every publication. The steady
join burst is 20; the storm requests 1000 with burst 100. Holds are 10 seconds,
after a three-second settle interval. This is not the full 49-camera/25-visible,
three-loudest-audio/multiple-screen workload of decision 0009.

Go 1.25.3 and Pion WebRTC v4.1.6 are pinned, including transitive go.mod/go.sum
checksums. The official Go archive SHA-256 is
0335f314b6e7bfe08c3d0cfaa7c19db961b7b99fb20be62b0a826c992ad14e0f.
`./scripts/build-scale-receivers.sh` builds only under `.dev/scale-batch-2/`;
[measurement-build.log](scale-batch-2-artifacts/measurement-build.log) and
[connection-state-build.log](scale-batch-2-artifacts/connection-state-build.log)
retain toolchain, module verification and executable digests, EXIT=0.
Go/Pion was chosen for its available ICE, WebRTC, RTP and VP8 assembly facilities,
not from an unperformed language speed comparison. The CLI is the external seam;
ORTC-to-SDP translation and lifecycle stay inside it. Each receiver has its own
UDP tuple and PeerConnection in one process, with one recv transport and one
transceiver per source. A shared client UDP socket was rejected by the earlier
two-receiver smoke, then corrected (bd64461).

The client uses the actual protocol-1 grant/join/createTransport/connectTransport/
consume/resume exchange and real ICE/DTLS/SRTP. It verifies audio payload and
RTP timestamp/sequence progression, VP8 temporal-layer progression, keyframes and
complete depacketized frames by observed resolution. Frame assembly is not pixel
decode. Temporal layers and delivered resolutions do not establish forced receipt
of every spatial layer. Exact sender correlation, audio energy/intelligibility,
independent decode and spatial-demand qualification remain issue 08. The final
profile negotiates video transport-wide CC at the pinned router's extension ID 5;
audio has no outgoing TWCC extension in that router profile. Feedback counters
are per PeerConnection and repeated on its path records; totals deduplicate by
receiver. They prove report emission, not that every report arrived at the SFU.
Two live video paths in twcc-smoke-4.log received transport-sequence headers and
emitted reports; twcc-green.log verifies both (EXIT=0). The legacy observation
check is red (twcc-red.log, EXIT=1). Earlier mismatched extension attempts are
retained in twcc-smoke{,-2,-3}.log and are setup failures, not scale results.

The devbox listener is 172.16.0.2 with announced address 103.48.90.246, using
Jetbridge's programmatic port options/public-profile address environment:
probe HTTP 7898, media UDP 50109 and loopback gateway 7899. The final 100-receiver raw row records `DIRECT_HTTP_ROOM`, TCP LISTEN on
7898 and UDP UNCONN on 172.16.0.2:50109, plus connected real-media paths;
these are the port-open observations. No SSH forwarding,
TURN path, cloudflared tunnel, host firewall or system service change is used.
Only loopback, the devbox NAT address and the named generator may use the probe
HTTP/WS surface. Production remains capped at two; only testParticipantLimit is
raised, to allow 1000 receivers plus up to four publishers (1004 total).

The one-publisher source is local. Three local browser sources exceeded the
CPU-pressure guard at 100 receivers, so the valid three-publisher profile uses
two local sources and one remote source. This is explicit placement, not an
isolated SFU/NIC comparison. The remote source uses an owned throwaway Docker
container pinned to mcr.microsoft.com/playwright@sha256:
6446946a1d9fd62d9ae501312a2d76a43ee688542b21622056a372959b65d63d.
Its HTTP/WS loopback proxy on 127.0.0.1:17898 connects directly to the devbox;
media still uses direct UDP. Browser versions are logged as
PUBLISHER_BROWSER_VERSION. No host package installation occurs. Existing
credentials are symlinked into owned per-row local data directories; their
metering spools are retained, including pending records.

## Scale and startup results

Join-to-ready p50/p95/max in seconds. RTP columns show p95 seconds and successful
path count n; missing paths are excluded from those conditional distributions.

'''
text+=table(['Row','Joined / requested','Ready p50/p95/max s','Audio first RTP p95 s (n)','Video first RTP p95 s (n)'],[[link(r),f"{r['observations']['joined']}/{r['observations']['requested']}",triple(r['summary']['joinMs']['readyMs'],1000),first(r['summary']['firstRtpMs']['audio']),first(r['summary']['firstRtpMs']['video'])] for r in rows])
text+='''
Media/connection state is observed after the hold. Connected and all-paths-advancing
receiver counts are out of joined receivers. FPS includes zero-media failures;
resolutions are the last keyframe dimensions, not a claim of full-interval 720p.
Raw `resolutions` maps retain interval frame counts/fps per delivered dimension.

'''
text+=table(['Row','Connected / joined','All paths advancing / joined','Held packet paths / admitted paths','Video fps min/median/max','Last dimensions','Video paths without keyframe'],[[link(r),f"{r['observations']['receiversConnected']}/{r['observations']['joined']}",f"{r['observations']['receiversAllPathsAdvancing']}/{r['observations']['joined']}",f"{r['observations']['pathsWithHoldPackets']}/{r['observations']['expectedAdmittedPaths']}",'/'.join(num(r['summary']['media']['videoHoldFps'][k],2) for k in ('min','p50','max')),','.join(r['summary']['media']['videoDimensions']),r['summary']['media']['videoWithoutKeyframe']] for r in rows])
text+='''
RTP sequence discontinuities are retained for every receiver and summarized in
recovered-twcc-summaries-v2.log. They include reordering, retransmission and layer-switch
behavior and are not equated to permanent loss. No loss budget was invented.
The user target is 720p30 and join under three seconds; completed 1000 joins alone
cannot pass either. The one-publisher 250 row stays below three seconds, while 500 has
a 3.202-second p95. The larger rows show failed/connecting handshakes, missing RTP,
spatial degradation and/or inadequate complete-frame rate.

## Resource attribution

CPU mean/peak is percent of **one core**, derived from matching-PID /proc CPU-tick
changes and monotonic sample intervals. Host CPU count is four. RSS is sampled
peak KiB, not allocator high-water; aggregate control/publisher RSS can double-count
shared pages. Means cover the observed row sampling span, including startup and
cleanup, not a separately isolated steady-state hold. Full database, publisher
and generator process counters remain in recovered-twcc-resources-v2.log.

'''
def cpu(d,k):return f"{num(d['cpuMeanPctOneCore'].get(k),1)}/{num(d['cpuPeakPctOneCore'].get(k),1)}"
text+=table(['Row','Gateway CPU mean/peak %','Worker CPU mean/peak %','Control CPU mean/peak %','Peak RSS KiB gateway/worker/control'],[[link(r),cpu(r['resources']['local'],'gateway'),cpu(r['resources']['local'],'worker'),cpu(r['resources']['local'],'control'),'/'.join(str(r['resources']['local']['peakRssKiB'].get(k,'—')) for k in ('gateway','worker','control'))] for r in rows])
text+='''
NIC rates are host eth0 counter deltas, including protocol/control/SSH overhead;
they are not application bitrate or a provider bandwidth SLA. UDP buffer-error
counters are kernel events, not a count of distinct permanently lost RTP packets.
Owned socket drops refer specifically to devbox UDP 50109. The generator's
publisher CPU is separate from its receiver process; host PSI covers both.

'''
text+=table(['Row','Devbox TX mean/peak Mbit/s','Owned UDP receive drops','Host UDP receive/send buffer errors','Generator receiver CPU mean/peak %','Generator peak RSS KiB','Generator CPU PSI max'],[[link(r),f"{num(r['resources']['local']['eth0MeanMbps']['tx'],1)}/{num(r['resources']['local']['eth0PeakMbps']['tx'],1)}",r['resources']['local']['ownedUdp50109DropsDelta'],f"{r['resources']['local']['udpHostDelta']['RcvbufErrors']}/{r['resources']['local']['udpHostDelta']['SndbufErrors']}",cpu(r['resources']['remote'],'receiver'),r['resources']['remote']['peakRssKiB']['receiver'],r['resources']['remote']['maxPressure']['cpu']] for r in rows])
text+='\nPublisher encoding CPU is reported separately so co-located browser work is not mislabeled as SFU CPU.\n\n'
text+=table(['Row','Local publisher CPU mean/peak %','Remote publisher CPU mean/peak %'],[[link(r),cpu(r['resources']['local'],'publisher'),cpu(r['resources']['remote'],'publisher')] for r in rows])
text+='\nThe final observed encoder interval is not necessarily the entire hold. This table makes source backoff explicit; per-RID frames, bytes, dimensions and exact interval timestamps remain in recovered-twcc-senders-v2.log. A zero full-layer fps means the configured 720p30 source was not actually maintaining that layer.\n\n'
sourceRows=[]
for r in rows:
 video=[x for x in r['senders']['lastIntervals'] if x['kind']=='video'];full=[x['encodedFps'] for x in video if x['rid']=='r2']
 sourceRows.append([link(r),'/'.join(num(x,1) for x in (min(full),max(full))) if full else '—',num(sum(x['achievedBps'] for x in r['senders']['lastIntervals'])/1e6,3),','.join(sorted({x['qualityLimitationReason'] or 'unreported' for x in video}))])
text+=table(['Row','Full-layer encoded fps min/max across publishers','Sum achieved source audio+video Mbit/s','Encoder limitation reasons'],sourceRows)
text+='''
The original resource summarizer hit a zombie receiver sample without VmRSS
(final-resources.log, EXIT=1). The corrected version excludes and counts those
samples, and reports unavailable fields as null rather than healthy zeros.
recovered-twcc-resources-v2.log records the successful rerun and excluded counts. Socket-drop deltas, like CPU/RSS, are
limited to the observed sampling span and are not asserted allocator/lifetime maxima.
Actual per-RID achieved encoder bitrate/fps/dimensions and limitation reason,
using the last two observed stats for each source SSRC, are in recovered-twcc-senders-v2.log.
Do not substitute the configured simulcast caps for those achieved rates.

## Join attribution and storm fix

Per-join control Server-Timing spans WSGI handling through commit/cleanup;
project_lock is accumulated locking-SQL wall time, including query/round-trip
overhead and lock waiting. It is not a pure MariaDB wait counter. Gateway control
elapsed also includes private HTTP/Gunicorn scheduling. The project lock covers
room policy; no new room lock or changed transaction isolation is implied.

For the actual one-publisher/250 join at the ready-p95 index (receiver 126),
ready was 2637.662 ms: mint 80.843 ms, signaling reply 2312.481 ms, and the
remaining socket/media setup 244.338 ms. Within that signaling span, the queue
was 2166.922 ms, consume HTTP 70.365 ms (lock SQL 12.650 ms), and activation
HTTP 41.562 ms (lock SQL 0.564 ms). Transport creation was 30.704 ms; first
consumer ACK arrived at 2594.509 ms, first audio at 2792.072 ms, and first video
at 2985.269 ms. These correlated raw values are in the observations file.

Stage p95 values below describe separate distributions and **must not be added**:

'''
text+=table(['Row','Mint ms','Gateway queue ms','Consume HTTP ms','Consume lock SQL ms','Activate HTTP ms','Activate lock SQL ms'],[[link(r),num(r['summary']['joinMs']['grantMs']['p95']),num(r['summary']['queueMs']['p95']),num(r['summary']['consumeMs']['p95']),num(r['summary']['consumeLockAcquisitionMs']['p95']),num(r['summary']['activateMs']['p95']),num(r['summary']['activateLockAcquisitionMs']['p95'])] for r in rows])
text+='''
recovered-twcc-observations-v3.log also emits one actual join at each row's p95 ready index,
with correlated grant, signaling reply, queue, consume, activate, transport creation,
first consumer ACK and first RTP. Its socketAndMediaRemainderMs is ready minus mint
minus join reply and includes WS establishment plus client/media setup.

The historical batch 1 250-receiver p95 was 13322 ms
([canonical raw log](scale-batch-1-artifacts/webrtc-sampled-grid.log),
[exact command and summary](scale-batch-1-evidence.md)).
That was a rig-observed end-to-end duration under a browser-per-receiver profile
and an SSH TCP media path. The current native/direct-UDP 250 row is reproduced and
attributed above: queueing dominates, rather than a multi-second lock acquisition.
The missing historical per-stage traces cannot be reconstructed: the old 13 seconds
cannot honestly be divided into exact browser, tunnel, DB and gateway contributions.
The difference between the two runs is not presented as a single-variable speedup.
Issue 12 records that remaining attribution gap and the independent Worker/NIC
isolation needed before claiming an SFU-only ceiling.

The legacy 100-way storm produced seven joins, 962 room_busy replies and 31 socket
join timeouts (storm-final-p1-n1000-b100.log, EXIT=2). After the queue-wait fix,
the same legacy profile produced 38 joins, 962 typed overload replies and zero
socket join timeouts (storm-fixed-p1-n1000-b100.log, EXIT=2). The public regression
proves an expired queued proof remains usable and cannot allocate later.
The final TWCC storm is shown in the tables and raw error counts above; its
percentiles are conditional on admitted joins. The rig does not automatically
retry this deliberate overload test.

The five-second queue deadline expires only unstarted admissions, retains bounded
reservations until the chain drains and skips expired/closed entries before grant
consumption. It does not cancel an in-flight consume/activate outcome. This Node
backpressure timer is not a native security deadline; native boottime authority
and lease enforcement are preserved.

## Product fixes and red → green

All seams are the pre-confirmed public signaling/control or actual load-observation
interfaces. No authority deadline, lease, project-lock, isolation or production
participant limit was relaxed.

'''
pairs=[('Bound pending room admissions to 32','node_modules/.bin/tsx --test tests/admission-backpressure.test.ts','storm-red.log','storm-green.log','timeout → room_busy'),('Private control transaction/lock timing','node_modules/.bin/tsx --test tests/control-timing.test.ts','timing-red.log','timing-green.log','missing header → measured Server-Timing'),('Test-profile correlated join timing, absent in production','node_modules/.bin/tsx --test tests/join-timing.test.ts','join-timing-red.log','join-timing-green.log','missing scaleTiming → per-join stages'),('Existing test cap accepts publishers beside 1000 receivers','node_modules/.bin/tsx --test tests/scale-config.test.ts','cap-red.log','cap-green.log','1004 rejected → startup accepted (not 1004 joins)'),('Queued expiry leaves proof usable and cannot allocate later','node_modules/.bin/tsx --test tests/admission-wait.test.ts','admission-wait-red.log','admission-wait-green.log','timeout → room_busy; proof reused; old socket not_joined'),('Native memory regression on real load','python3 scripts/assert-scale-worker-budget.py LOG 262144','native-memory-red.log','native-memory-green.log','3522332 KiB → 74096 KiB observed')]
text+=table(['Change','Exact test command','Red (EXIT=1)','Green (EXIT=0)','Raw signal'],[[a,'`'+b+'`',f'[{c}](scale-batch-2-artifacts/{c})',f'[{d}](scale-batch-2-artifacts/{d})',e] for a,b,c,d,e in pairs])
text+='''
The original 500 run hit local memory PSI 0.18 before completing its hold
(grid-p1-n500.log, EXIT=1), with Worker sampled RSS 3522332 KiB. A tagged temporary
native diagnostic observed 16777501 bytes/15491 datagrams, then 33554659 bytes/
31368 datagrams queued in libuv (native-queue-diagnostic-retry.log, EXIT=2).
Its exact temporary patch and binary digests are retained in
native-diagnostic-patch.log/native-diagnostic-digests.log; [DEBUG-scale-udp] is
removed from final source. This is direct evidence of unbounded queue growth.

The final 0002-udp-send-queue.patch bounds the libuv fallback at 1048576 bytes or
1024 datagrams, reports failure through the existing callback and emits a
rate-limited native_udp_send_queue_full warning. The rejected datagram does not increment UdpSocketHandle.sentBytes, but upstream
WebRtcTransport still invokes DataSent(len) unconditionally after Send(). Thus
transport bytesSent retains attempted-send accounting and must not be described
as proven submission/delivery under overload. native-send-counter-seam.log captures
the source; issue 13 requires metering-owned qualification before any charging
claim. No incorrect invoice is asserted here. It does not change the bounded io_uring path, kernel queue,
authority or lease gates. The patch is included in the build and source manifest.
native-queue-bounded-build.log records EXIT=0. Queue-counter negative/positive
regression **replays**, not a claim that their checker preceded implementation,
are native-queue-replay-red.log (EXIT=1) and native-queue-replay-green.log (EXIT=0).
The RSS regression checker did precede the product patch. Its 262144 KiB bound is
a regression guard, not a new product capacity budget. Fresh per-execution spool
isolation was also introduced between the original RSS failure and the green run;
therefore that RSS ratio is not claimed as an isolated queue-patch speed/memory
improvement. The queue counter evidence identifies the defect independently.
Bounding memory does not make congested media healthy.

## Where it breaks and what remains

All-path encoded progression holds through 500 receivers with one publisher
and 250 with three publishers. It fails at 1000 with one publisher and 500 with
three publishers. Full 720p30 qualification fails earlier: even the one-publisher
100 row has a median complete-frame rate near 15 fps. Congested rows include
native send-queue overflow, UDP buffer errors, failed/incomplete ICE/DTLS, missing
media paths and spatial/fps degradation. Join queueing also exceeds the confirmed
three-second budget. The three-publisher profile degrades earlier. This establishes failure of this host/path/workload,
not a provider bandwidth guarantee or an independently isolated SFU-only ceiling.
The encoder table shows bandwidth-limited source backoff, including inactive full
layers; therefore the higher-count rows do not maintain the confirmed offered
720p30 workload. This is an observed failure, not a constant-offered-load ceiling.
Generator CPU, local browser encoding, SFU event-loop/native I/O, kernel/socket
queues and WAN/NAT are measured separately where possible; exact packet-cause
correlation and an identical-load network ceiling experiment remain unproven.

Three co-located browser publishers first stopped at local CPU PSI 51.31 with
remote PSI below 9 (grid-final-p3-n100.log, EXIT=1); no larger attempt for that
placement was treated as valid. The split source placement removes that rejected
profile from the final table. Its first 100/250 attempts failed before load because
a plain bind preflight mistook TIME_WAIT for a live listener. The successful smoke
and remote-loopback-port-diagnosis.log distinguish that from an existing service.
The SO_REUSEADDR correction is retained; those superseded small rows are the v3 artifacts. The primary results are the TWCC rows.
The superseded runner was stopped after its completed 500/1000 rows; an accidental
repeat while its script was being revised was cancelled, only after PID/cwd/argv
ownership verification (stop-superseded-matrix.log, grid-split-v2-p3-n100.log EXIT=130).
superseded-run-cleanup.log independently verifies no remaining owned listeners,
containers, images or temporary directory. No unrelated process was stopped.

A restart also exposed the historic probe spool at 100000 pending records,
43941712 bytes and 227 active identities, with a first pending window whose end
precedes its start (historic-probe-spool.log, EXIT=0). Spool.recover then failed
metering_spool_full before signaling (native-queue-diagnostic.log, EXIT=1).
No pending record was removed. Fresh row directories retain their own spools and
still submit to real control. Safe historic reconciliation is issue 10; fixture
isolation is not a product metering fix or qualification.

Earlier implementation/smoke failures and preliminary gate failures remain
available: invalid scientific SDP priority, duplicate receive transport, shared
client tuple, insecure publisher origin, summary parsing errors, misplaced renewal
trace and a test-listener collision. The final traces/builds/tests supersede those
failures; none is erased. Issues 01/02 stay open; 08/10/11/12/13 record remaining
receiver, custody, congestion/control and attribution qualification work.

## Final sequential gates

The exact requested sequence is run by ./scripts/scale-batch-2-gates.sh under the
pressure-aware supervisor, after the measurements. The owned dev gateway is
reloaded after build/packages so browser gates use the built implementation;
local Central and the unrelated baseline services are preserved. No assertion,
timeout or configured skip is relaxed. App implementation is 2d0cfaa; corrected receiver implementation is 9d4d43d.
Later commits add reporting/evidence and collector serialization only; the measured product/receiver code remains unchanged.

'''
gates=[('control','./scripts/control-bench.sh test'),('build','yarn build'),('packages','yarn test:packages'),('node','yarn test'),('browser','PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 RUN_AUTHORITY_FAULT=1 JETBRIDGE_CENTRAL_LIVE=1 yarn test:browser'),('firefox','./scripts/firefox-faults.sh')]
gateRows=[]
for key,command in gates:
 p=root/('gate-'+key+'.log')
 if not p.exists():gateRows.append([f'`{command}`','pending','—',p.name]);continue
 raw=p.read_text();exit=re.findall(r'^EXIT=(.*)$',raw,re.M)
 signals=[l.strip() for l in raw.splitlines() if re.search(r'\d+ passed|\d+ skipped|ℹ (tests|pass|fail)|^Done in',l)]
 gateRows.append([f'`{command}`','; '.join(signals[-6:]) if exit else 'running',exit[-1] if exit else '—',f'[{p.name}](scale-batch-2-artifacts/{p.name})'])
text+=table(['Exact command','Raw result lines','Exit','Artifact'],gateRows)
text+='''
## Cleanup, ownership and final state

All SSH uses the specified key and generator, with no -L/-R forwarding.
Every remote run creates one owned /tmp/jetbridge-batch2.* directory, removes its
container and any newly pulled image, removes that directory, restores its owned
shell descriptor limit, then prints sysctl/docker/image/tmp inventories. The
original soft descriptor limit is 1024, the owned process run limit 8192, restored
to 1024. No sysctl changes were needed: rmem_max and wmem_max remain 4194304 before
and after. No remote package install, system service change or reboot occurred.
Docker containers/images before and after are empty/zero; the original /tmp
entries are snap-private-tmp and the existing chrony/systemd-logind private dirs.
These are read-only inventories of existing state; only explicitly owned resources
were removed. Interrupted-run cleanup is independently checked as well.

pre-gate-cleanup-twcc.log contains the post-load local stack/Central status, absence
of probe listeners and the remote inventory (EXIT=0). Final cleanup/current state
and external port probes are retained in final-state-twcc.log and final-ports-closed-twcc.log.
The external generator must report ConnectionRefusedError for TCP 7898 and UDP
50109 after shutdown; no-listener checks also cover gateway 7899 and remote
loopback proxy 17898. This is listener/NAT reachability proof, not a firewall-rule
claim. The normal dev stack and owned local Central remain running. No push or
merge is performed. See final git status/head evidence and the final handback SHA.
'''
Path('docs/scale-batch-2-evidence.md').write_text(text)
print('WROTE docs/scale-batch-2-evidence.md docs/scale-batch-2-summary.json')
