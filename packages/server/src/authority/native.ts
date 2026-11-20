import { repoRoot } from '../paths.js';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import * as mediasoup from 'mediasoup';
import {armResource, AuthoritySupervisor} from './supervisor.js';
import type { types } from 'mediasoup';

export {bootMs, createAuthorizedStream} from './supervisor.js';
const require = createRequire(import.meta.url);
const library = dirname(require.resolve('mediasoup'));
const { verifyMediasoupBindings }: { verifyMediasoupBindings(directory: string): void } =
  require(resolve(repoRoot, 'scripts/verify-mediasoup-bindings.cjs'));

export function verifyNative(): string {
  const pin = JSON.parse(readFileSync(resolve(repoRoot, 'scripts/mediasoup-release.json'), 'utf8'));
  if (mediasoup.version !== pin.version) {
    throw new Error('Install the pinned upstream mediasoup package with scripts/install.sh');
  }
  const directory = resolve(library, '../..');
  verifyMediasoupBindings(directory);
  const path = resolve(directory, 'worker/out/Release/mediasoup-worker');
  let expected = pin.worker.sha256;
  if (process.env.JETBRIDGE_MEDIASOUP_LOCAL_BUILD === '1') {
    const [commit, digest] = readFileSync(resolve(repoRoot, '.dev/mediasoup-local-build'), 'utf8').trim().split(' ');
    if (commit !== pin.commit) throw new Error('Local mediasoup build does not match the pinned fork commit');
    expected = digest;
  }
  if (!/^[a-f0-9]{64}$/.test(expected) || createHash('sha256').update(readFileSync(path)).digest('hex') !== expected) {
    throw new Error('Install the verified mediasoup worker with scripts/install.sh');
  }
  return path;
}

export async function createAuthorityWorker(settings: types.WorkerSettings = {}, supervisor?: AuthoritySupervisor) {
  const workerBin = verifyNative();
  const owner = supervisor ?? await AuthoritySupervisor.start();
  let worker: types.Worker | undefined;
  try {
    if (!owner.available) throw new Error('Media authority supervisor unavailable');
    worker = await mediasoup.createWorker({...settings, workerBin});
    if (!supervisor) worker.once('subprocessclose', () => void owner.close());
    await owner.add(worker);
    return worker;
  } catch (error) {
    worker?.close();
    if (!supervisor) await owner.close();
    throw error;
  }
}

export function deadlines(transport: types.Transport, authority: number, lease: number) {
  return armResource(transport, Math.min(authority, lease));
}

export function streamDeadlines(transport: types.Transport, streamId: string, authority: number, sourceLease: number, destinationLease: number) {
  return armResource(transport, Math.min(authority, sourceLease, destinationLease), streamId);
}

export const pipeStreamDeadlines = streamDeadlines;

// Bound outstanding channel work independently of room size. Sending a window
// together lets the Worker dispatch it in one read, rather than paying a native
// scheduling turn for every endpoint/stream. Inspect all results so a stale
// resource cannot prevent later live resources from receiving their bounds.
export async function deadlineBatch(updates: Array<()=>Promise<void>>, width=64) {
  const failures:unknown[]=[];
  for(let offset=0;offset<updates.length;offset+=width){
    const results=await Promise.allSettled(updates.slice(offset,offset+width).map(update=>Promise.resolve().then(update)));
    for(const result of results)if(result.status==='rejected')failures.push(result.reason);
  }
  if(failures.length)throw new AggregateError(failures,'Media deadline refresh failed: '+String(failures[0]));
}
