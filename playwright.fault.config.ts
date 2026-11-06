import base from './playwright.config';
import {defineConfig} from '@playwright/test';
export default defineConfig({
 ...base,
 testMatch: /(?:receive-health|media-health|activation|lifecycle|readiness|publication|recovery|recovery-crash|renewal)\.spec\.ts/,
 use: {
  ...base.use,
  browserName: process.env.FAULT_BROWSER === 'firefox' ? 'firefox' : 'chromium',
  launchOptions: process.env.FAULT_BROWSER === 'firefox' ? {
   firefoxUserPrefs: {'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true,'media.autoplay.default':0,'media.peerconnection.ice.loopback':true},
  } : base.use?.launchOptions,
 },
});
