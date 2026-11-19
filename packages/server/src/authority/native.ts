import { repoRoot } from '../paths.js';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import * as mediasoup from 'mediasoup';
import { armUpstreamResource, superviseWorker, upstreamWatchdogEnabled } from './upstream-watchdog.js';
import type { types } from 'mediasoup';

type ForkBindings = {
  createJetbridgeWorker?: (binary: string, settings?: types.WorkerSettings) => Promise<types.Worker>;
};
type ForkTransport = types.Transport & {
  setJetbridgeDeadlines(authority: bigint, lease: bigint, destinationLease?: bigint, streamId?: string): Promise<void>;
};
const fork = mediasoup as typeof mediasoup & ForkBindings;
const require = createRequire(import.meta.url);
const library = dirname(require.resolve('mediasoup'));

// Linux CLOCK_BOOTTIME, same host as the child worker.
export const bootMs = () => Math.floor(Number(readFileSync('/proc/uptime','utf8').split(' ')[0])*1000);

export function verifyNative(): string {
  const pin = JSON.parse(readFileSync(resolve(repoRoot, 'scripts/mediasoup-release.json'), 'utf8'));
  if (upstreamWatchdogEnabled()) {
    if (mediasoup.version !== pin.version || typeof fork.createJetbridgeWorker === 'function')
      throw new Error('Install the unmodified upstream npm package to use the expiry watchdog');
    const path = resolve(library, '../../worker/out/Release/mediasoup-worker');
    const expected = process.env.JETBRIDGE_UPSTREAM_WORKER_SHA256 ?? '';
    if (!/^[a-f0-9]{64}$/.test(expected) || createHash('sha256').update(readFileSync(path)).digest('hex') !== expected)
      throw new Error('Set JETBRIDGE_UPSTREAM_WORKER_SHA256 to the stock worker digest');
    return path;
  }
  if (mediasoup.version !== pin.version || typeof fork.createJetbridgeWorker !== 'function') {
    throw new Error('Install the pinned mediasoup Node bindings with scripts/install.sh');
  }

  const path = resolve(library, '../../worker/out/Release/mediasoup-worker');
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

export async function createAuthorityWorker(settings: types.WorkerSettings = {}) {
  const workerBin = verifyNative();
  if (!upstreamWatchdogEnabled()) return fork.createJetbridgeWorker!(workerBin, settings);
  const worker = await mediasoup.createWorker({...settings, workerBin});
  try {
    await superviseWorker(worker, bootMs);
    return worker;
  } catch (error) {
    worker.close();
    throw error;
  }
}

const deadlineMs = (value: number) => BigInt(Math.floor(value));

export function deadlines(transport: types.Transport, authority: number, lease: number) {
  if (upstreamWatchdogEnabled()) return armUpstreamResource(transport, Math.min(authority, lease));
  return (transport as ForkTransport).setJetbridgeDeadlines(deadlineMs(authority), deadlineMs(lease));
}
// A shared pipe's transport lease never grants a Publication authority. Each
// representation is bounded by its origin authority and both owning executions.
export function streamDeadlines(transport: types.Transport, streamId: string, authority: number, sourceLease: number, destinationLease: number) {
  if (upstreamWatchdogEnabled())
    return armUpstreamResource(transport, Math.min(authority, sourceLease, destinationLease), streamId);
  return (transport as ForkTransport).setJetbridgeDeadlines(deadlineMs(authority), deadlineMs(sourceLease), deadlineMs(destinationLease), streamId);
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
  if(failures.length)throw new AggregateError(failures,'Native deadline refresh failed: '+String(failures[0]));
}
