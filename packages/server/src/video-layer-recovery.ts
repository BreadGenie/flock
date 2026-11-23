import type { Consumer } from 'mediasoup/types';

export function recoverVideoLayersAfterIdle(consumer: Consumer, canForward: () => boolean): void {
  if (consumer.type !== 'simulcast' && consumer.type !== 'svc') return;

  let delivered = Boolean(consumer.currentLayers);
  let idle = false;
  let retry: NodeJS.Timeout | undefined;

  const clearRetry = () => {
    clearTimeout(retry);
    retry = undefined;
  };
  const hasIngress = () => consumer.score.producerScores.some(score => score > 0);
  const needsAllocation = () =>
    !consumer.closed && !consumer.paused && !consumer.producerPaused &&
    !consumer.currentLayers && hasIngress() && canForward();

  const reallocate = async () => {
    if (!needsAllocation()) return;
    const state = await consumer.dump();
    if (!('targetSpatialLayer' in state) || state.targetSpatialLayer !== -1 || !needsAllocation()) return;

    // A new RTP burst can raise the Producer score before the allocator has a
    // measured bitrate for its base layer. Resume asks for a fresh allocation
    // with the same bandwidth estimate and preferred layers.
    await consumer.pause();
    if (!consumer.closed && canForward()) await consumer.resume();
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

    // Give the normal allocation and the resumed bitrate samples time to land.
    retry = setTimeout(() => {
      retry = undefined;
      void reallocate().catch(() => {
        if (!consumer.closed) console.warn('Video layer reallocation failed', consumer.id);
      });
    }, 1500);
    retry.unref();
  });
  consumer.observer.once('close', clearRetry);
}
