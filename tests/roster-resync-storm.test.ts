import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WebSocketServer, WebSocket} from 'ws';
import {Call} from '@jetbridge/sdk-core';

// A join storm keeps marking the roster dirty for minutes. The client must
// converge with a bounded number of snapshot page walks, not pump snapshots
// for as long as summaries flow.
test('roster resync stays bounded during a summary storm', async () => {
  let snapshots = 0, deltas = 0;
  let cursor = 0;
  const members: any[] = [{connection: 'self', subject: 'self'}];
  const wss = new WebSocketServer({port: 7961});
  const stop = new Promise<void>((resolve) => setTimeout(resolve, 4000));
  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (raw: Buffer) => {
      const m = JSON.parse(String(raw));
      const reply = (result: any) => setTimeout(() => ws.send(JSON.stringify({id: m.id, result})), 5);
      if (m.method === 'join') {
        reply({participants: [{connection: 'self', subject: 'self', local: true}], rosterProtocol: 1, receiverDemandProtocol: 1, receiverDemandRevision: 1, maxVisibleCameras: 16, actions: [], producers: [], expires_at: Math.floor(Date.now() / 1000) + 300, connection: 'self', protocol: 1});
        return;
      }
      if (m.method === 'rosterSnapshot') {
        snapshots++;
        reply({items: members, cursor, next: null});
        return;
      }
      if (m.method === 'rosterDeltas') {
        deltas++;
        reply({items: [], cursor: m.data.cursor, more: false});
        return;
      }
      reply({});
    });
    // Continuous summaries for longer than the test: the storm does not stop.
    (async () => {
      for (let i = 0; i < 600; i++) {
        if (ws.readyState !== WebSocket.OPEN) return;
        cursor++;
        members.push({connection: 'c' + i, subject: 'm-' + i});
        ws.send(JSON.stringify({event: 'rosterSummary', data: {cursor, count: members.length, recent: []}}));
        await new Promise((r) => setTimeout(r, 5));
      }
    })();
  });
  const call = new Call() as any;
  let last: any[] = [];
  call.onParticipants = (p: any[]) => { last = p; };
  try {
    await call.connect('ws://127.0.0.1:7961/signal');
    await call.join({token: 't', project: 'p', room: 'r'});
    await stop;
    console.log('RESYNC_STORM', JSON.stringify({snapshots, deltas, lastSize: last.length, rosterCount: call.rosterCount}));
    assert.ok(snapshots <= 10, `bounded snapshot walks, got ${snapshots}`);
    assert.ok(call.rosterCount >= 400, `converges near the storm tip, got ${call.rosterCount}`);
  } finally {
    await call.leave().catch(() => {});
    wss.close();
  }
});
