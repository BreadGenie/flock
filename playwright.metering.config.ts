import fault from './playwright.fault.config';
import {defineConfig} from '@playwright/test';
// Same real-browser/fake-capture profile, with the synthetic meter seam selected.
export default defineConfig({...fault,testMatch:/metering\.spec\.ts/});
