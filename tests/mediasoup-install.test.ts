import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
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
    const release = join(installed, 'worker/out/Release');
    copyFileSync(join(release, 'mediasoup-worker'), join(release, 'mediasoup-worker-linux-x64'));
    appendFileSync(join(installed, 'node/lib/Transport.js'), '\n// altered bindings\n');

    const result = spawnSync('bash', ['scripts/fetch-mediasoup.sh'], {
      cwd: fixture,
      encoding: 'utf8',
      env: {
        ...process.env,
        JETBRIDGE_MEDIASOUP_SOURCE: '',
        JETBRIDGE_MEDIASOUP_RELEASE_DIR: release,
      },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /mediasoup bindings.*reinstall/i);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
