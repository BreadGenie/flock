import { defineConfig } from '@playwright/test';
export default defineConfig({
 testDir:'./tests/browser',outputDir:'../tmp/browser',workers:1,reporter:'list',
 use:{browserName:'chromium',headless:true,launchOptions:{args:[
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required','--auto-select-desktop-capture-source=Entire screen',
 ]}},
});
