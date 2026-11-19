import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

type Interval = {since: number; at: number};
type Packet = {at: number; ssrc: number; timestamp: number; marker: boolean};
type Trace = {packets: Map<string, Packet[]>};
type Classification = 'ingress' | 'egress-only' | 'downstream' | 'unavailable';
type BrowserGap = Interval & {previousRtp?: number; nextRtp?: number; progressDelta?: number};

export type LayerChange = {at: number; spatial: number | null};
export type EncodingSample = {
  at: number;
  encodings: {layer: number; ssrc: number; packets: number}[];
};

export function observeSenderEncodings() {
  const w = window as any;
  const samples: Record<string, EncodingSample[]> = {};
  let stopped = false;
  let timer: number;
  const poll = async () => {
    try {
      const camera = w.jetbridge.publications.get('camera') as
        {id: string; rtpSender?: RTCRtpSender} | undefined;
      const sender = camera?.rtpSender;
      if (!camera || !sender) return;
      const parameters = sender.getParameters().encodings;
      const at = Date.now();
      const stats = await sender.getStats();
      const encodings: EncodingSample['encodings'] = [];
      for (const row of stats.values()) {
        if (row.type !== 'outbound-rtp' || /rtx$/i.test(stats.get(row.codecId)?.mimeType ?? '')) continue;
        const layer = parameters.findIndex(({rid}) => rid !== undefined && rid === row.rid);
        if (layer >= 0 && Number.isFinite(row.ssrc) && Number.isFinite(row.packetsSent))
          encodings.push({layer, ssrc: row.ssrc, packets: row.packetsSent});
      }
      if (encodings.length) (samples[camera.id] ??= []).push({at, encodings});
    } catch {
      // A missing sample cannot establish that an encoding stopped.
    } finally {
      if (!stopped) timer = window.setTimeout(poll, 80);
    }
  };
  w.finishSenderEncodings = () => {
    stopped = true;
    clearTimeout(timer);
    return samples;
  };
  void poll();
}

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
    const [type, , id, , at, ssrc, timestamp, , marker, rtx, payload] = row.split(',');
    if (type !== 'rtp' || rtx !== '0' || Number(payload) <= 0) continue;
    const packet = {at: Number(at) + offset, ssrc: Number(ssrc), timestamp: Number(timestamp), marker: marker === '1'};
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
  kind: 'audio' | 'video', lifetime: Interval, samples: EncodingSample[] = [], layers: LayerChange[] = []) {
  const ingress = trace?.packets.get(producerId);
  const egress = consumerId && trace?.packets.get(consumerId);
  if (!ingress?.length || !egress || !egress.length) {
    return {available: false, classification: (_gap: Interval): Classification => 'unavailable', layerStop: (_gap: BrowserGap) => undefined, nativeGaps: []};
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
  const frameInterval = (gap: BrowserGap) => {
    // Match the browser's RTP frame identifiers when available. Otherwise
    // use its observed interval with a small presentation-lead estimate.
    const since = gap.previousRtp === undefined ? undefined :
      egress.findLast(packet => packet.marker && packet.timestamp === gap.previousRtp && packet.at <= gap.since);
    const at = gap.nextRtp === undefined ? undefined :
      egress.find(packet => packet.marker && packet.timestamp === gap.nextRtp && packet.at > (since?.at ?? gap.since - 70));
    return {since: since?.at ?? gap.since - (kind === 'video' ? 70 : 0),
      at: at?.at ?? gap.at - (kind === 'video' ? 70 : 0)};
  };

  const senderLayerStop = (gap: Interval) => {
    if (kind !== 'video' || elapsed(gap) <= 300) return;
    // The native layerschange notification follows the downswitch keyframe.
    // Allow for delivery of the notification and the first complete frame.
    const high = layers.findLast(change => change.at <= gap.since && change.spatial !== null)?.spatial;
    if (high == null) return;
    const downswitch = layers.find(change => change.at > gap.since &&
      change.spatial !== null && change.spatial !== high);
    if (!downswitch || downswitch.spatial == null || downswitch.spatial >= high ||
        Math.abs(downswitch.at - gap.at) > 150) return;
    const low = downswitch.spatial;

    // Two endpoint samples and all intervening samples must identify the
    // same SSRC and packet count for the upper encoding. Require the exact
    // fallback encoding to progress in both sender stats and native ingress.
    const flatFrom = gap.since + 150;
    const flatTo = gap.at - 100;
    if (flatTo <= flatFrom) return;
    const first = samples.findLastIndex(sample => sample.at <= flatFrom);
    const last = samples.findIndex(sample => sample.at >= flatTo);
    if (first < 0 || last <= first || samples[first].at < gap.since - 100 ||
        samples[last].at > gap.at + 150) return;
    const upper = samples[first].encodings.find(row => row.layer === high);
    const lower = samples[first].encodings.find(row => row.layer === low);
    if (!upper || !lower) return;
    const encoding = (sample: EncodingSample, layer: number, ssrc: number) =>
      sample.encodings.find(row => row.ssrc === ssrc && row.layer === layer);
    for (let i = first + 1; i <= last; i++) {
      if (samples[i].at - samples[i - 1].at > 250 ||
          encoding(samples[i], high, upper.ssrc)?.packets !== upper.packets ||
          !encoding(samples[i], low, lower.ssrc)) return;
    }
    if (encoding(samples[last], low, lower.ssrc)!.packets <= lower.packets) return;
    const lastUpper = ingress.findLast(packet => packet.ssrc === upper.ssrc && packet.at <= gap.at);
    if (!lastUpper || Math.abs(lastUpper.at - gap.since) > 120) return;
    const lowerPackets = ingress.filter(packet => packet.ssrc === lower.ssrc);
    if (packetGaps(lowerPackets, gap, false).some(interval => elapsed(interval) > 300)) return;
    return {from: high, to: low, upperSsrc: upper.ssrc, lowerSsrc: lower.ssrc,
      lastUpperAt: lastUpper.at, switchAt: downswitch.at};
  };

  return {
    available: true,
    classification: (gap: BrowserGap) => classify(frameInterval(gap)),
    // Exclude open tails and any browser gap that does not line up with the
    // native frame gap. This leaves downstream decoder and compositor stalls.
    layerStop(gap: BrowserGap) {
      if (!gap.progressDelta || gap.progressDelta < 1) return;
      const frameGap = frameInterval(gap);
      const nativeGap = markerGaps.find(row =>
        Math.abs(row.since - frameGap.since) <= 120 && Math.abs(row.at - frameGap.at) <= 120 &&
        Math.abs(elapsed(row) - elapsed(gap)) <= 120);
      return nativeGap && senderLayerStop(nativeGap);
    },
    nativeGaps: [...outbound, ...(markerGaps === outbound ? [] : markerGaps)]
      .filter(gap => elapsed(gap) > 300 && classify(gap) === 'egress-only')
      .filter((gap, i, gaps) => !gaps.slice(0, i).some(prior => overlap(prior, gap) >= 0.9 * elapsed(gap)))
      .map(gap => ({...gap, layerStop: senderLayerStop(gap)})),
  };
}
