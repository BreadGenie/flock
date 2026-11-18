import faults from '../playwright.fault.config';

export default {
  ...faults,
  testDir: '../tests/browser',
  testMatch: 'seamless-renewal.spec.ts',
  webServer: [],
  reporter: [['list']],
};
