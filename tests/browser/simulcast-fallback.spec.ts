import {expect, test} from '@playwright/test';

test('a stalled high camera layer falls back while lower RTP stays live', async ({browser}) => {
  const context = await browser.newContext({
    permissions: browser.browserType().name() === 'firefox' ? [] : ['camera', 'microphone'],
  });
  const demo = process.env.SEAMLESS_DEMO ?? 'http://127.0.0.1:7881';
  const room = 'simulcast-fallback-' + Date.now();
  try {
    const sender = await context.newPage();
    const receiver = await context.newPage();
    await sender.addInitScript(() => {
      const pcs: RTCPeerConnection[] = [];
      (window as any).fallbackPeers = pcs;
      window.RTCPeerConnection = new Proxy(RTCPeerConnection, {
        construct(target, args: [RTCConfiguration]) {
          const pc = new target(...args);
          pcs.push(pc);
          return pc;
        },
      });
    });
    for (const [page, subject] of [[sender, 'sender'], [receiver, 'receiver']] as const) {
      await page.goto(demo);
      await page.locator('#room').fill(room);
      await page.locator('#subject').fill(subject);
      await page.locator('#join').click();
      await expect(page.locator('#status')).toHaveText('joined');
    }
    await sender.evaluate(() => (window as any).jetbridge.publishCamera());
    const producer = await sender.evaluate(async () => {
      const inventory = await (window as any).jetbridge.mediaInventory();
      return inventory.producers.find((row: any) => row.kind === 'video').id as string;
    });
    const nativeLayer = () => receiver.evaluate(async id => {
      const inventory = await (window as any).jetbridge.mediaInventory();
      return inventory.consumers.find((row: any) => row.producerId === id);
    }, producer);
    await expect.poll(async () => (await nativeLayer())?.currentLayers?.spatialLayer,
      {timeout: 12000}).toBe(2);
    const before = await nativeLayer();

    await receiver.evaluate(id => {
      const video = document.getElementById(id) as HTMLVideoElement;
      const frames: {at: number; width: number; rtpTimestamp?: number}[] = [];
      (window as any).fallbackFrames = frames;
      const observe: VideoFrameRequestCallback = (_now, frame) => {
        frames.push({at: performance.timeOrigin + frame.presentationTime,
          width: frame.width, rtpTimestamp: frame.rtpTimestamp});
        video.requestVideoFrameCallback(observe);
      };
      video.requestVideoFrameCallback(observe);
    }, producer);
    await expect.poll(() => receiver.evaluate(() => (window as any).fallbackFrames.length)).toBeGreaterThan(3);
    const until = await sender.evaluate(async () => {
      const rtcSender = ((window as any).fallbackPeers as RTCPeerConnection[])
        .flatMap(pc => pc.getSenders()).find(track => track.track?.kind === 'video')!;
      const parameters = rtcSender.getParameters();
      const high = parameters.encodings.at(-1)!;
      if (parameters.encodings.length < 2 || !high.active) throw Error('Expected a live high encoding');
      high.active = false;
      const start = Date.now();
      await rtcSender.setParameters(parameters);
      return {start, done: Date.now()};
    });
    await expect.poll(async () => (await nativeLayer())?.currentLayers?.spatialLayer,
      {timeout: 5000, intervals: [25, 50]}).toBeLessThan(2);
    const after = await nativeLayer();
    await expect.poll(() => receiver.evaluate(({done}) =>
      (window as any).fallbackFrames.filter((frame: {at: number}) => frame.at > done).length, until),
    {timeout: 5000}).toBeGreaterThan(5);
    const frames = await receiver.evaluate(() => (window as any).fallbackFrames as {at: number}[]);
    const first = frames.findLastIndex(frame => frame.at <= until.start);
    expect(first).toBeGreaterThanOrEqual(0);
    const transition = frames.slice(first);
    const worst = Math.max(...transition.slice(1).map((frame, i) => frame.at - transition[i].at));
    console.log('SIMULCAST_FALLBACK_PROOF', JSON.stringify({until, before, after, worst, frames: transition}));
    expect(after.id).toBe(before.id);
    expect(worst).toBeLessThanOrEqual(300);
  } finally {
    await context.close();
  }
});
