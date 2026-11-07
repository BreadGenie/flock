import { repoRoot } from '../paths.js';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const library = dirname(require.resolve('mediasoup'));
const { SetDeadlinesRequest } = require(resolve(library,'fbs/transport/set-deadlines-request.js'));
const fbs = require(resolve(library,'fbs/request.js'));
// Linux CLOCK_BOOTTIME, same host as the child worker. Subtract one /proc tick
// plus conservative scheduling/rounding margin. No absolute UTC in the worker.
export const bootMs = () => Math.floor(Number(readFileSync('/proc/uptime','utf8').split(' ')[0])*1000);
export function verifyNative() {
  const path = resolve(library,'../../worker/out/Release/mediasoup-worker');
  const expected = readFileSync(resolve(repoRoot,'.dev/native-worker.sha256'),'utf8').split(' ')[0];
  if (createHash('sha256').update(readFileSync(path)).digest('hex') !== expected) throw new Error('Build pinned native deadlines with scripts/build-mediasoup.sh');
}
export async function deadlines(transport: any, authority: number, lease: number) {
  const builder = transport.channel.bufferBuilder;
  const offset = SetDeadlinesRequest.createSetDeadlinesRequest(builder, BigInt(Math.floor(authority)), BigInt(Math.floor(lease)), 0n, 0);
  await transport.channel.request(fbs.Method.TRANSPORT_SET_DEADLINES, fbs.Body.Transport_SetDeadlinesRequest, offset, transport.id);
}
// A shared pipe's transport lease never grants a Publication authority. Each
// representation is bounded by its origin authority and both owning executions.
export async function streamDeadlines(transport: any, streamId: string, authority: number, sourceLease: number, destinationLease: number) {
  const builder = transport.channel.bufferBuilder;
  const id = builder.createString(streamId);
  const offset = SetDeadlinesRequest.createSetDeadlinesRequest(builder,
    BigInt(Math.floor(authority)), BigInt(Math.floor(sourceLease)), BigInt(Math.floor(destinationLease)), id);
  await transport.channel.request(fbs.Method.TRANSPORT_SET_DEADLINES, fbs.Body.Transport_SetDeadlinesRequest, offset, transport.id);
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
