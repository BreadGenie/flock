import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'tests/scripts',testMatch:['suite-group.test.ts','pilot-login.test.ts'],workers:1,timeout:30000});
