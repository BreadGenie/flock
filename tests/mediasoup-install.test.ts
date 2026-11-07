import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));

test('fetch-mediasoup refuses altered bindings with the pinned npm version', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'jetbridge-mediasoup-install-'));
  try {
    const installed = join(fixture, 'node_modules/mediasoup');
    cpSync(join(root, 'node_modules/mediasoup'), installed, { recursive: true, dereference: true });
    cpSync(join(root, 'scripts'), join(fixture, 'scripts'), { recursive: true });
    appendFileSync(join(installed, 'node/lib/Transport.js'), '\n// altered bindings\n');

    const result = spawnSync('bash', ['scripts/fetch-mediasoup.sh'], {
      cwd: fixture,
      encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /mediasoup bindings.*reinstall/i);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
