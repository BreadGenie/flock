import renewal from './renewal-ab.config';

const firefox = process.env.FAULT_BROWSER === 'firefox';
export default {
  ...renewal,
  testMatch: [...renewal.testMatch, 'low-fps-layers.spec.ts'],
  use: firefox ? renewal.use : {
    ...renewal.use,
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream=fps=30',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
      ],
    },
  },
};
