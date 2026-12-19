import type {IFrameInfo, IFrameScheduler, TFrameHandler} from '@/types.ts';

/**
 * A frame scheduler whose frames only run when the test flushes them.
 */
export interface IManualFrameScheduler {
  scheduler: IFrameScheduler;
  /**
   * The number of callbacks waiting for the next flush.
   */
  pending(): number;
  /**
   * Runs every callback that was queued before this call with `time` as the
   * frame timestamp. Callbacks queued during the flush wait for the next one.
   *
   * @returns The number of callbacks that ran
   */
  flush(time: number): number;
  /**
   * The handles passed to `cancelFrame`, in call order.
   */
  cancelled: number[];
}

/**
 * Creates a frame scheduler driven by the test, so nothing depends on real
 * animation frames.
 */
export function createManualFrameScheduler(): IManualFrameScheduler {
  let nextHandle = 1;
  let queue = new Map<number, (time: number) => void>();
  let flushing = new Map<number, (time: number) => void>();
  const cancelled: number[] = [];

  const scheduler: IFrameScheduler = {
    requestFrame(callback) {
      const handle = nextHandle++;
      queue.set(handle, callback);
      return handle;
    },
    cancelFrame(handle) {
      cancelled.push(handle);
      queue.delete(handle);
      // a callback earlier in the running flush may cancel a later one
      flushing.delete(handle);
    },
  };

  return {
    scheduler,
    pending: () => queue.size,
    flush(time) {
      flushing = queue;
      queue = new Map();
      let count = 0;
      // Map iteration skips entries deleted before they are reached
      for (const [handle, callback] of flushing) {
        flushing.delete(handle);
        count++;
        callback(time);
      }
      return count;
    },
    cancelled,
  };
}

/**
 * A copy of one delivered frame. `progress` is left out because it reads the
 * live position of the reused frame object.
 */
export type TRecordedFrame = Omit<IFrameInfo, 'progress'>;

/**
 * Creates a frame handler that copies every frame it receives, because the
 * frame object itself is reused for every frame.
 */
export function createFrameRecorder(): {
  handler: TFrameHandler;
  frames: TRecordedFrame[];
} {
  const frames: TRecordedFrame[] = [];
  const handler: TFrameHandler = frame => {
    frames.push({
      time: frame.time,
      position: frame.position,
      deltaTime: frame.deltaTime,
      positionDelta: frame.positionDelta,
      duration: frame.duration,
      playing: frame.playing,
      cause: frame.cause,
      jump: frame.jump,
      timelineUri: frame.timelineUri,
    });
  };
  return {handler, frames};
}
