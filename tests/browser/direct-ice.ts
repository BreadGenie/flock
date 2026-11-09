import type {BrowserContext} from '@playwright/test';
/** Test-only no-TURN transport fixture, applied to every initial/renewed PC.
 * Production still receives and uses the server's unchanged TURN credentials. */
export async function directIce(context:BrowserContext){
 await context.addInitScript(()=>{
  const Native=window.RTCPeerConnection;
  (window as any).directIceConfigurations=[];
  window.RTCPeerConnection=class extends Native {
   constructor(config?:RTCConfiguration){
    super({...config,iceServers:[]});
    (window as any).directIceConfigurations.push(this.getConfiguration());
   }
   setConfiguration(config:RTCConfiguration){super.setConfiguration({...config,iceServers:[]});}
  };
 });
}
