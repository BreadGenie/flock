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

/** Native receive stats can disappear/reset between an offer and its answer.
 * An epoch ends at the completed answer, rather than halfway through negotiation. */
export async function observeReceiveEpochs(context:BrowserContext) {
  await context.addInitScript(()=>{
    const w=window as any;
    w.receiveNegotiations=new Set<RTCPeerConnection>();
    const remote=RTCPeerConnection.prototype.setRemoteDescription;
    RTCPeerConnection.prototype.setRemoteDescription=async function(...args){
      if(args[0]?.type==='offer')w.receiveNegotiations.add(this);
      await remote.apply(this,args);
    };
    const local=RTCPeerConnection.prototype.setLocalDescription;
    RTCPeerConnection.prototype.setLocalDescription=async function(...args){
      await local.apply(this,args);
      if(this.localDescription?.type==='answer'){
        w.receiveEpoch=(w.receiveEpoch??0)+1;
        w.receiveAnsweredAt=Date.now();
        w.receiveNegotiations.delete(this);
      }
    };
  });
}

/** Finish a native stats read in one settled receive SDP epoch. This only waits
 * for observability, never retries a progression assertion or substitutes counters.
 * The 1500ms read budget matches the SDK's bounded native stats reads. */
export async function sampleInbound(page:import('@playwright/test').Page) {
  return page.evaluate(async()=>{
    const w=window as any,deadline=Date.now()+1500;
    do {
      const epoch=w.receiveEpoch??0;
      const pending=()=>[...(w.receiveNegotiations??[])].some((pc:any)=>pc.signalingState!=='closed');
      const rows=await w.jetbridge.inboundStats();
      if(!pending() && epoch===(w.receiveEpoch??0)){
        // Firefox can publish the answer before the first audio RTP report.
        const warming=Date.now()-w.receiveAnsweredAt<1500 && !rows.some((r:any)=>r.kind==='audio'&&r.bytesReceived>0);
        if(!warming)return rows.map((r:any)=>({...r,receiveEpoch:epoch}));
      }
      await new Promise(r=>setTimeout(r,20));
    } while(Date.now()<deadline);
    throw Error('Native receive stats did not settle within 1500ms');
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
