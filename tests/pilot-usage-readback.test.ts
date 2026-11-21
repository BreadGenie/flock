import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {waitForUsageEvidence} from '../scripts/pilot-usage-readback.js';

test('usage readback tolerates a timed-out request and waits for the matching receipt', async () => {
  let calls = 0;
  const result = await waitForUsageEvidence(async signal => {
    calls++;
    if (calls === 1) await delay(1000, undefined, {signal});
    return Response.json({sfu_egress: calls === 2 ? '100' : '120', watermarks: []});
  }, view => view.sfu_egress === '120', {deadlineMs: 2000, requestMs: 15, delayMs: 1});
  assert.equal(result.sfu_egress, '120');
  assert.equal(calls, 3);
});

test('usage readback reports a permanent HTTP failure immediately', async () => {
  let calls = 0;
  await assert.rejects(waitForUsageEvidence(async () => {
    calls++;
    return new Response(null, {status: 403});
  }, () => true), /HTTP 403/);
  assert.equal(calls, 1);
});

test('usage readback stops when no receipt appears by the overall deadline', async () => {
  await assert.rejects(waitForUsageEvidence(
    async () => Response.json({sfu_egress: '0', watermarks: []}),
    () => false,
    {deadlineMs: 30, requestMs: 10, delayMs: 2},
  ), /usage evidence deadline exceeded.*receipt still missing/i);
});
