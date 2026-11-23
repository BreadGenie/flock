import type { Consumer } from 'mediasoup/types';

export function recoverVideoLayersAfterIdle(consumer: Consumer, canForward: () => boolean): void {
  if (consumer.type !== 'simulcast' && consumer.type !== 'svc') return;

  let delivered = Boolean(consumer.currentLayers);
  let idle = false;
  let retry: NodeJS.Timeout | undefined;
  let reallocating = false;

  const clearRetry = () => {
    clearTimeout(retry);
    retry = undefined;
  };
  const hasIngress = () => consumer.score.producerScores.some(score => score > 0);
  const needsAllocation = () =>
    !consumer.closed && !consumer.paused && !consumer.producerPaused &&
    !consumer.currentLayers && hasIngress() && canForward();

  const reallocate = async () => {
    if (reallocating || !needsAllocation()) return;
    reallocating = true;
    try {
      const state = await consumer.dump();
      if (!('targetSpatialLayer' in state) || state.targetSpatialLayer !== -1 || !needsAllocation()) return;

      // A new RTP burst can raise the Producer score before the allocator has
      // measured the base layer. Resume asks for another allocation with the
      // same bandwidth estimate and preferred layers.
      await consumer.pause();
      if (!consumer.closed && canForward()) await consumer.resume();
    } finally {
      reallocating = false;
    }
  };

  const scheduleRetry = (delay: number, followUpDelay?: number) => {
    retry = setTimeout(() => {
      retry = undefined;
      if (followUpDelay !== undefined) scheduleRetry(followUpDelay);
      void reallocate().catch(() => {
        if (!consumer.closed) console.warn('Video layer reallocation failed', consumer.id);
      });
    }, delay);
    retry.unref();
  };

  consumer.on('layerschange', layers => {
    if (layers) {
      delivered = true;
      clearRetry();
    }
  });
  consumer.on('score', () => {
    if (!delivered) return;
    if (!hasIngress()) {
      idle = true;
      clearRetry();
      return;
    }
    if (!idle) return;
    idle = false;

    // Give cameras an early chance to rejoin after their first rate samples.
    // Keep the later check for slower streams whose base layer is not yet priced.
    scheduleRetry(450, 1050);
  });
  consumer.observer.once('close', clearRetry);
}
