import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

type Interval = {since: number; at: number};
type Packet = {at: number; timestamp: number; marker: boolean};
type Trace = {packets: Map<string, Packet[]>};
type Classification = 'ingress' | 'egress-only' | 'downstream' | 'unavailable';

export type IceRestart = {started: number; completed?: number; pc: number};

// The SDK updates configuration for each existing PeerConnection immediately
// before requesting its fresh ICE parameters. Observe the native negotiation
// and nominated pair without sending credentials or addresses out of the page.
export function observeRenewalIce() {
  const w = window as any;
  const restarts: IceRestart[] = [];
  w.renewalIce = restarts;
  const fragment = (description: RTCSessionDescription | null) =>
    description?.sdp.match(/^a=ice-ufrag:(\S+)/m)?.[1];
  const connected = (pc: RTCPeerConnection) =>
    pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed';
  const native = RTCPeerConnection.prototype.setConfiguration;

  RTCPeerConnection.prototype.setConfiguration = function (config) {
    native.call(this, config);
    const pc = this;
    const previous = fragment(pc.currentRemoteDescription);
    if (!previous) return;
    const restart: IceRestart = {started: Date.now(), pc: w.peers.indexOf(pc)};
    restarts.push(restart);
    const check = async () => {
      if (pc.signalingState === 'closed' || Date.now() - restart.started > 7000) return;
      const remote = fragment(pc.currentRemoteDescription);
      if (remote && remote !== previous && pc.signalingState === 'stable' && connected(pc)) {
        const local = fragment(pc.currentLocalDescription);
        try {
          const stats = await pc.getStats();
          const rows = [...stats.values()];
          const transport = rows.find(row => row.type === 'transport' && row.selectedCandidatePairId);
          const pair = transport ? stats.get(transport.selectedCandidatePairId) :
            rows.find(row => row.type === 'candidate-pair' && row.selected) ??
            rows.find(row => row.type === 'candidate-pair' && row.nominated && row.state === 'succeeded');
          const candidate = pair && stats.get(pair.localCandidateId);
          if (pair?.state === 'succeeded' && candidate && connected(pc) &&
              fragment(pc.currentRemoteDescription) === remote &&
              (!candidate.usernameFragment || candidate.usernameFragment === local)) {
            restart.completed = Date.now();
            return;
          }
        } catch {
          // A snapshot racing renegotiation can be incomplete.
        }
      }
      window.setTimeout(check, 25);
    };
    void check();
  };
}

export function readStallTrace(path: string): Trace {
  const rows = gunzipSync(readFileSync(path)).toString().trim().split('\n');
  const [clock, mono, epoch] = rows[0].split(',');
  if (clock !== 'clock' || !Number.isFinite(Number(mono)) || !Number.isFinite(Number(epoch)) ||
      rows.at(-1) !== 'end,0,0,0') throw new Error('Incomplete native packet trace');
  const offset = Number(epoch) - Number(mono);
  const packets = new Map<string, Packet[]>();
  for (const row of rows) {
    const [type, , id, , at, , timestamp, , marker, rtx, payload] = row.split(',');
    if (type !== 'rtp' || rtx !== '0' || Number(payload) <= 0) continue;
    const packet = {at: Number(at) + offset, timestamp: Number(timestamp), marker: marker === '1'};
    const prior = packets.get(id);
    if (prior) prior.push(packet);
    else packets.set(id, [packet]);
  }
  for (const stream of packets.values()) stream.sort((a, b) => a.at - b.at);
  return {packets};
}

const overlap = (a: Interval, b: Interval) => Math.min(a.at, b.at) - Math.max(a.since, b.since);
export const inRenewal = (gap: Interval, windows: Interval[]) => windows.some(window => overlap(gap, window) >= 0);
const elapsed = (gap: Interval) => gap.at - gap.since;

function packetGaps(packets: Packet[], interval: Interval, markersOnly: boolean) {
  const gaps: Interval[] = [];
  let since = interval.since;
  for (const packet of packets) {
    if (packet.at <= since || (markersOnly && !packet.marker)) continue;
    if (packet.at >= interval.at) break;
    gaps.push({since, at: packet.at});
    since = packet.at;
  }
  gaps.push({since, at: interval.at});
  return gaps;
}

function largestOverlap(gaps: Interval[], interval: Interval) {
  return gaps.reduce((largest, candidate) => Math.max(largest, overlap(candidate, interval)), 0);
}

export function observeTrack(trace: Trace | undefined, producerId: string, consumerId: string | undefined,
  kind: 'audio' | 'video', lifetime: Interval) {
  const ingress = trace?.packets.get(producerId);
  const egress = consumerId && trace?.packets.get(consumerId);
  if (!ingress?.length || !egress || !egress.length) {
    return {available: false, classification: (_gap: Interval): Classification => 'unavailable', nativeGaps: []};
  }

  const inbound = packetGaps(ingress, lifetime, false);
  const outbound = packetGaps(egress, lifetime, false);
  const markerGaps = kind === 'video' && egress.some(packet => packet.marker)
    ? packetGaps(egress, lifetime, true) : outbound;
  const classify = (gap: Interval): Classification => {
    if (largestOverlap(inbound, gap) >= elapsed(gap) * 0.6) return 'ingress';
    return Math.max(largestOverlap(outbound, gap), largestOverlap(markerGaps, gap)) >= elapsed(gap) * 0.6
      ? 'egress-only' : 'downstream';
  };
  return {
    available: true,
    classification(gap: Interval & {previousRtp?: number; nextRtp?: number}) {
      // Match the browser's RTP frame identifiers when available. Otherwise
      // use its observed interval with a small presentation-lead estimate.
      const since = egress.findLast(packet => packet.marker && packet.timestamp === gap.previousRtp && packet.at <= gap.since);
      const at = egress.find(packet => packet.marker && packet.timestamp === gap.nextRtp && packet.at > (since?.at ?? gap.since - 70));
      return classify({since: since?.at ?? gap.since - (kind === 'video' ? 70 : 0),
        at: at?.at ?? gap.at - (kind === 'video' ? 70 : 0)});
    },
    nativeGaps: [...outbound, ...(markerGaps === outbound ? [] : markerGaps)]
      .filter(gap => elapsed(gap) > 300 && classify(gap) === 'egress-only')
      .filter((gap, i, gaps) => !gaps.slice(0, i).some(prior => overlap(prior, gap) >= 0.9 * elapsed(gap))),
  };
}
