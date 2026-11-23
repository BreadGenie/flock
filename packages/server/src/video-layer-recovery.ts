import type { Consumer, WebRtcTransport } from 'mediasoup/types';

const allocationChecks = new WeakMap<WebRtcTransport, { at: number; pending: boolean }>();
const allocationCheckDelays = [350, 700, 1400];

export function watchVideoAllocation(
  consumer: Consumer,
  transport: WebRtcTransport,
  canForward: () => boolean,
): () => void {
  let timer: NodeJS.Timeout | undefined;
  let activeIngress = false;
  let revision = 0;
  const eligible = () =>
    !consumer.closed && !consumer.paused && !consumer.producerPaused &&
    !transport.closed && canForward();
  const hasHigherIngress = (target: number) => {
    const preferred = consumer.preferredLayers?.spatialLayer ?? -1;
    return consumer.score.producerScores.some((score, index) => score > 0 && index > target && index <= preferred);
  };

  const schedule = (attempt: number, expectedRevision: number) => {
    if (attempt >= allocationCheckDelays.length) return;
    timer = setTimeout(() => {
      timer = undefined;
      void check(attempt, expectedRevision).catch(() => {
        if (!consumer.closed && !transport.closed) console.warn('Video allocation recheck failed', consumer.id);
      });
    }, allocationCheckDelays[attempt]);
    timer.unref();
  };
  const check = async (attempt: number, expectedRevision: number) => {
    if (!eligible() || expectedRevision !== revision) return;
    if (!hasHigherIngress(consumer.currentLayers?.spatialLayer ?? -1)) {
      schedule(attempt + 1, expectedRevision);
      return;
    }
    const [state, [rate]] = await Promise.all([consumer.dump(), transport.getStats()]);
    if (!eligible() || expectedRevision !== revision || !('targetSpatialLayer' in state) ||
        !hasHigherIngress(state.targetSpatialLayer)) return;

    const now = performance.now();
    const last = allocationChecks.get(transport);
    if ((!last || (!last.pending && now - last.at >= 400)) &&
        (rate?.availableOutgoingBitrate ?? 0) > 1.25 * (rate?.rtpSendBitrate ?? 0)) {
      const allocation = { at: now, pending: true };
      allocationChecks.set(transport, allocation);
      // A changed priority asks stock 3.32.1 to allocate using its current
      // estimate. Restore the weight so the recheck has no lasting policy effect.
      const priority = consumer.priority;
      try {
        await consumer.setPriority(priority === 255 ? 254 : priority + 1);
        if (!consumer.closed && !transport.closed) await consumer.setPriority(priority);
      } finally {
        allocation.pending = false;
      }
    }
    if (expectedRevision === revision && eligible()) schedule(attempt + 1, expectedRevision);
  };
  const recheck = () => {
    clearTimeout(timer);
    schedule(0, ++revision);
  };
  consumer.on('score', () => {
    const hasIngress = consumer.score.producerScores.some(score => score > 0);
    if (hasIngress && !activeIngress && eligible()) recheck();
    activeIngress = hasIngress;
  });
  consumer.on('layerschange', layers => {
    if (!layers && eligible() && hasHigherIngress(-1)) recheck();
  });
  consumer.observer.once('close', () => {
    ++revision;
    clearTimeout(timer);
  });
  return recheck;
}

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
