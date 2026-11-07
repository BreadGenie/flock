import fault from './playwright.fault.config';
import {defineConfig} from '@playwright/test';
// Isolated feature qualification only; it does not replace the normal stack gate.
export default defineConfig({
 ...fault,
 testMatch:/(?:daily-features|central-local|metering)\.spec\.ts/,
 webServer:[
  ...fault.webServer as {command:string;cwd:string;url:string;reuseExistingServer:boolean}[],
 ].map((server,index)=>({...server,env:{DEMO_PORT:String(7892+index)}})),
});
