import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {openStallTrace} from '../packages/server/src/stall-trace.js';

test('stall tracing adds no trace listeners or native requests when disabled', async () => {
  for (const env of [{NODE_ENV: 'development'}, {NODE_ENV: 'production', JETBRIDGE_STALL_TRACE: '/unused'}]) {
    let nativeRequests = 0;
    const target = Object.assign(new EventEmitter(), {
      id: 'fixture',
      async enableTraceEvent() { nativeRequests++; },
    });
    const trace = openStallTrace(env);
    if (trace) await trace.watch(target, 123);
    assert.equal(trace, undefined);
    assert.equal(target.listenerCount('trace'), 0);
    assert.equal(nativeRequests, 0);
  }
});
