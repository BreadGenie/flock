import assert from 'node:assert/strict';
import {test} from 'node:test';
import {observeTrack, type EncodingSample, type ScreenPath} from './browser/renewal-continuity.js';

const gap = {since: 1035, at: 1435, previousRtp: 90000, nextRtp: 126000, progressDelta: 1};
const lifetime = {since: 900, at: 1500};
const producer = [
  {at: 1000, ssrc: 1, timestamp: 90000, sequence: 65535, marker: true},
  {at: 1400, ssrc: 1, timestamp: 126000, sequence: 0, marker: true},
];
const consumer = producer.map(packet => ({...packet, at: packet.at + 5, ssrc: 2}));
const encodings: EncodingSample[] = [1050, 1130, 1210, 1290, 1370].map((at, i) => ({
  at, sampledAt: at + 2, encodings: [{layer: 0, ssrc: 1, packets: 200,
    framesEncoded: 50, framesSent: 50, captureFrames: 100 + i, sourceId: 0}],
}));
const path: ScreenPath = {
  samples: [965, 1045, 1125, 1205, 1285, 1365, 1445].map(at => ({
    at, sampledAt: at + 2, pc: 0, pair: 0, revision: 0,
  })),
  restarts: [],
};
const observe = (samples = encodings, ingress = producer, egress = consumer) =>
  observeTrack({packets: new Map([['in', ingress], ['out', egress]])}, 'in', 'out', 'video', lifetime, samples);

test('attributes a matched screen encoder pause while capture advances', () => {
  const previousFragment = {...consumer[0], sequence: 65534, marker: false};
  const duplicated = [previousFragment, ...consumer.flatMap(packet => [packet, {...packet}])];
  const result = observe(encodings, producer, duplicated).screenGap(gap, path, path);
  assert.equal(result?.encoderDrop, true);
  assert.equal(result?.inputMs, 400);
  assert.equal(result?.additionalMs, 0);
  assert.equal(observe().screenGap({...gap, at: gap.at + 25}, path, {
    ...path, samples: [...path.samples, {...path.samples.at(-1)!, at: 1525, sampledAt: 1527}],
  })?.additionalMs, 25);
});

test('keeps the full screen gap when the capture source pauses', () => {
  const samples = encodings.map(sample => ({...sample,
    encodings: sample.encodings.map(row => ({...row, captureFrames: 100}))}));
  assert.equal(observe(samples).screenGap(gap, path, path)?.encoderDrop ?? false, false);
});

test('keeps the full screen gap during ICE negotiation or a path change in either direction', () => {
  const changing = {...path, samples: path.samples.map(sample => sample.at >= 1200 ?
    {...sample, pair: 1, revision: 1} : sample)};
  const restarting = {...path, restarts: [{pc: 0, started: 1200, completed: 1310}]};
  assert.equal(observe().screenGap(gap, path, changing)?.encoderDrop, false);
  assert.equal(observe().screenGap(gap, restarting, path)?.encoderDrop, false);
});

test('keeps the full gap when evidence is missing or counters advance', () => {
  assert.equal(observe().screenGap({...gap, previousRtp: undefined}, path, path), undefined);
  assert.equal(observe(encodings.slice(0, 2)).screenGap(gap, path, path)?.encoderDrop ?? false, false);
  for (const counter of ['framesEncoded', 'framesSent', 'packets'] as const) {
    const samples = encodings.map((sample, i) => ({...sample,
      encodings: sample.encodings.map(row => ({...row, [counter]: row[counter]! + i}))}));
    assert.equal(observe(samples).screenGap(gap, path, path)?.encoderDrop ?? false, false);
  }
});

test('preserves the native egress-only failure when the sender produced missing frames', () => {
  const ingress = [producer[0], ...[1080, 1160, 1240, 1320].map((at, i) =>
    ({at, ssrc: 1, timestamp: 97200 + i * 7200, sequence: 100 + i, marker: true})), producer[1]];
  const observation = observe(encodings, ingress);
  assert.equal(observation.screenGap(gap, path, path)?.encoderDrop ?? false, false);
  assert.ok(observation.nativeGaps.some(row => row.at - row.since > 300 && !row.layerStop));
  ingress[1].marker = false;
  assert.equal(observe(encodings, ingress).screenGap(gap, path, path)?.encoderDrop ?? false, false);
});

test('keeps the full gap without all packets for a matched frame', () => {
  const incomplete = [producer[0], {...producer[1], sequence: 1}];
  const result = observe(encodings, incomplete).screenGap(gap, path, path);
  assert.equal(result?.encoderDrop, false);
  assert.equal(result?.additionalMs, 0);
});
