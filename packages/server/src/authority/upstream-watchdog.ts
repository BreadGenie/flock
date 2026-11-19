import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import type {types} from 'mediasoup';
import {repoRoot} from '../paths.js';

type Resource = types.Transport | types.Producer | types.Consumer;
type Registration = {arm: (deadline: number) => Promise<void>};
const tracked = new WeakMap<types.Transport, Map<string, Registration>>();
export const upstreamWatchdogEnabled = () => process.env.JETBRIDGE_MEDIASOUP_UPSTREAM_WATCHDOG === '1';

export async function superviseWorker(worker: types.Worker, bootMs: () => number) {
  const processStat = readFileSync(`/proc/${worker.pid}/stat`, 'utf8');
  const started = processStat.slice(processStat.lastIndexOf(') ') + 2).split(' ')[19];
  const supervisor = spawn(process.env.JETBRIDGE_WATCHDOG_PYTHON ?? 'python3',
    [resolve(repoRoot, 'scripts/mediasoup-deadline-watchdog.py'), String(worker.pid), String(process.pid), started],
    {detached: true, stdio: ['pipe', 'pipe', 'inherit']});
  let sequence = 0;
  let finished = false;
  const pending = new Map<number, {resolve: () => void; reject: (error: Error) => void}>();
  const ready = new Promise<void>((resolveReady, reject) => pending.set(0, {resolve: resolveReady, reject}));

  function failed(error: Error) {
    if (finished) return;
    finished = true;
    for (const reply of pending.values()) reply.reject(error);
    pending.clear();
    supervisor.stdin.destroy();
    if (!worker.closed) worker.close();
  }
  supervisor.on('error', failed);
  supervisor.stdin.on('error', failed);
  supervisor.once('exit', () => failed(new Error('Upstream deadline watchdog exited')));
  worker.once('subprocessclose', () => failed(new Error('jetbridge_deadline_expired')));
  createInterface({input: supervisor.stdout}).on('line', line => {
    const response = JSON.parse(line) as {ready?: boolean; id?: number; error?: string};
    const id = response.ready ? 0 : response.id;
    if (id === undefined) return;
    const reply = pending.get(id);
    pending.delete(id);
    if (response.error) reply?.reject(new Error(response.error));
    else reply?.resolve();
  });

  const request = async (key: string, deadline?: number) => {
    if (finished || worker.closed) throw new Error('jetbridge_deadline_expired');
    const id = ++sequence;
    const ack = new Promise<void>((resolveAck, reject) => pending.set(id, {resolve: resolveAck, reject}));
    supervisor.stdin.write(JSON.stringify({id, key, deadline}) + '\n');
    await ack;
  };

  function watch(resources: Map<string, Registration>, resource: Resource, resourceId: string, key: string) {
    let timer: NodeJS.Timeout | undefined;
    let revision = 0;
    let armed = false;
    resources.set(resourceId, {async arm(deadline) {
      if (resource.closed) throw new Error('jetbridge_deadline_expired');
      const ticket = ++revision;
      // Close the affected object when Node is responsive. The detached
      // supervisor kills the whole Worker if the worker channel never ACKs it.
      await request(key, deadline - 20);
      if (resource.closed || ticket !== revision) return;
      armed = true;
      clearTimeout(timer);
      timer = setTimeout(() => resource.close(), Math.max(0, deadline - 75 - bootMs())).unref();
    }});
    const observer: {once(event: 'close', handler: () => void): unknown} = resource.observer;
    observer.once('close', () => {
      resources.delete(resourceId);
      clearTimeout(timer);
      // A synchronous Node close only queues a request. Keep the watchdog
      // armed until the same worker's channel has processed that close.
      if (armed || revision) void worker.dump().then(() => request(key)).catch(() => {});
    });
  }

  await ready;
  worker.observer.on('newrouter', router => {
    router.observer.on('newtransport', transport => {
      const resources = new Map<string, Registration>();
      tracked.set(transport, resources);
      watch(resources, transport, transport.id, transport.id);
      transport.observer.on('newproducer', producer => watch(resources, producer, producer.id, transport.id + ':' + producer.id));
      transport.observer.on('newconsumer', consumer => watch(resources, consumer, consumer.id, transport.id + ':' + consumer.id));
    });
  });
}

export async function armUpstreamResource(transport: types.Transport, deadline: number, stream = transport.id) {
  const resources = tracked.get(transport);
  if (!resources) throw new Error('Upstream deadline resource is not registered');
  const registration = resources.get(stream);
  if (!registration) throw new Error('jetbridge_deadline_expired');
  return registration.arm(Math.floor(deadline));
}
