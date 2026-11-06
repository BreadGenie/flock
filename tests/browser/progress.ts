/** Retry only the recovery condition. An unaffected-path assertion must fail the
 * test immediately, never be swallowed by a polling assertion's retry loop. */
export async function progressUntil(
  timeout: number,
  window: () => Promise<void>,
  recovered: () => Promise<boolean>,
) {
  const deadline = Date.now() + timeout;
  do {
    await window();
    if (await recovered()) return;
  } while (Date.now() < deadline);
  throw new Error(`Media did not recover or give up within ${timeout}ms`);
}

import {expect, type BrowserContext} from '@playwright/test';

/** Firefox restarts counters, retaining stats IDs, when its receive SDP changes. */
export async function observeReceiveEpochs(context:BrowserContext) {
  await context.addInitScript(()=>{
    const remote=RTCPeerConnection.prototype.setRemoteDescription;
    RTCPeerConnection.prototype.setRemoteDescription=async function(...args){
      await remote.apply(this,args);
      if(args[0]?.type==='offer')(window as any).receiveEpoch=((window as any).receiveEpoch??0)+1;
    };
  });
}

export function expectMediaProgress(before:any, after:any) {
  expect(after,`exact Producer ${before.producerId}`).toBeTruthy();
  expect(after.producerId).toBe(before.producerId);
  expect(after.consumerId).toBe(before.consumerId);
  if(after.bytesReceived<before.bytesReceived){
    // Positive packets in the new native epoch prove delivery after the
    // SDP change, inside this window. A zero/missing counter cannot pass.
    expect(after.receiveEpoch).toBeGreaterThan(before.receiveEpoch);
    expect(after.bytesReceived).toBeGreaterThan(0);
    expect(after.packetsReceived).toBeGreaterThan(0);
    // Audio energy may still be unavailable/zero while the new jitter buffer
    // warms. RTP progression is asserted here; no audibility claim is made.
    if(before.kind==='video')expect(after.framesDecoded).toBeGreaterThan(0);
  }else{
    expect(after.bytesReceived).toBeGreaterThan(before.bytesReceived);
    if(before.kind==='video')expect(after.framesDecoded).toBeGreaterThan(before.framesDecoded);
  }
}
