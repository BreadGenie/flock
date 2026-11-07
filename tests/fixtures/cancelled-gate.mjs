import {test} from 'node:test';
setTimeout(() => {}, 500);
test('gate cancellation parent', {timeout: 100}, async t => {
  await t.test('gate cancellation retains the exact test name', async () => {
    await new Promise(() => {});
  });
});
