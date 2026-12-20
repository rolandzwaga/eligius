import {
  createFrameRecorder,
  createManualFrameScheduler,
  type IManualFrameScheduler,
} from '@test/fixtures/frame-scheduler-factory.ts';
import {FrameClock, type IFrameClockHost} from '@util/frame-clock.ts';
import {ParameterRegistry} from '@util/parameter-registry.ts';
import {beforeEach, describe, expect, test, vi} from 'vitest';
import type {IFrameInfo, IFrameScheduler} from '@/types.ts';

interface IFakeHost extends IFrameClockHost {
  position: number | undefined;
  playing: boolean;
}

function createFakeHost(): IFakeHost {
  const host: IFakeHost = {
    position: 0,
    playing: true,
    readPosition: vi.fn(() => host.position),
    isPlaying: vi.fn(() => host.playing),
    duration: vi.fn(() => 60),
    timelineUri: vi.fn(() => 'main'),
    progress: vi.fn((_name: string, position: number) => position / 60),
  };
  return host;
}

describe('FrameClock', () => {
  let host: IFakeHost;
  let manual: IManualFrameScheduler;
  let clock: FrameClock;

  beforeEach(() => {
    host = createFakeHost();
    manual = createManualFrameScheduler();
    clock = new FrameClock(host, manual.scheduler, {maxFrameDelta: 0.1});
  });

  test('given no subscribers, when setRunning(true), then no frame is requested', () => {
    // when
    clock.setRunning(true);

    // then
    expect(manual.pending()).toBe(0);
  });

  test("given an idle clock, when a handler subscribes, then one frame with cause 'subscribe' is delivered", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    host.position = 4;

    // when
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // then
    expect(recorder.frames).toHaveLength(1);
    expect(recorder.frames[0]).toMatchObject({
      cause: 'subscribe',
      position: 4,
      playing: false,
      deltaTime: 0,
      positionDelta: 0,
      jump: false,
    });
    expect(manual.pending()).toBe(0);
  });

  test('given a running clock, when a handler subscribes, then its first frame has cause frame', () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);

    // when
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame']);
  });

  test('given a subscriber, when setRunning(true), then one frame is requested', () => {
    // given
    clock.subscribe(vi.fn());

    // when
    clock.setRunning(true);
    clock.setRunning(true);

    // then
    expect(manual.pending()).toBe(1);
  });

  test('given a running clock, when the first subscriber subscribes, then one frame is requested', () => {
    // given
    clock.setRunning(true);

    // when
    clock.subscribe(vi.fn());
    clock.subscribe(vi.fn());

    // then
    expect(manual.pending()).toBe(1);
  });

  test("given one subscriber and a running clock, when three frames are flushed 16 ms apart, then the handler receives three frames with cause 'frame' and deltaTime 0, 0.016 and 0.016", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);

    // when
    host.position = 1;
    manual.flush(1000);
    host.position = 1.016;
    manual.flush(1016);
    host.position = 1.032;
    manual.flush(1032);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual([
      'frame',
      'frame',
      'frame',
    ]);
    expect(recorder.frames[0].deltaTime).toBe(0);
    expect(recorder.frames[1].deltaTime).toBeCloseTo(0.016, 10);
    expect(recorder.frames[2].deltaTime).toBeCloseTo(0.016, 10);
    expect(recorder.frames[2]).toMatchObject({
      time: 1032,
      position: 1.032,
      duration: 60,
      playing: true,
      timelineUri: 'main',
    });
  });

  test("given a running clock with maxFrameDelta 0.1, when 500 ms pass between frames, then the frame has cause 'gap', jump true and deltaTime 0", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 1;
    manual.flush(1000);

    // when
    host.position = 1.5;
    manual.flush(1500);

    // then
    expect(recorder.frames[1]).toMatchObject({
      cause: 'gap',
      jump: true,
      deltaTime: 0,
      positionDelta: 0,
      position: 1.5,
    });
    expect(manual.pending()).toBe(1);
  });

  test("given a running clock with maxFrameDelta 0.1, when exactly 100 ms pass between frames, then the frame has cause 'frame' and deltaTime 0.1", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    manual.flush(1100);

    // then
    expect(recorder.frames[1]).toMatchObject({cause: 'frame', jump: false});
    expect(recorder.frames[1].deltaTime).toBeCloseTo(0.1, 10);
  });

  test('given a clock that was stopped and restarted, when a frame is flushed, then deltaTime is 0 again', () => {
    // given
    const recorder = createFrameRecorder();
    clock.subscribe(recorder.handler);
    clock.setRunning(true);
    manual.flush(1000);
    clock.setRunning(false);

    // when
    clock.setRunning(true);
    manual.flush(1050);

    // then
    expect(recorder.frames.map(f => f.deltaTime)).toEqual([0, 0]);
  });

  test('given two flushed frames, then the handler received the same frame object both times', () => {
    // given
    const received: IFrameInfo[] = [];
    clock.subscribe(frame => {
      received.push(frame);
    });
    clock.setRunning(true);

    // when
    manual.flush(1000);
    manual.flush(1016);

    // then
    expect(received).toHaveLength(2);
    expect(received[0]).toBe(received[1]);
  });

  test('given a frame, when progress is called, then the host is asked for the progress at the frame position', () => {
    // given
    let result: number | undefined;
    clock.subscribe(frame => {
      result = frame.progress('Intro');
    });
    clock.setRunning(true);
    host.position = 30;

    // when
    manual.flush(1000);

    // then
    expect(host.progress).toHaveBeenCalledWith('Intro', 30);
    expect(result).toBe(0.5);
  });

  test('given two handlers where the first throws, when two frames are flushed, then the second runs twice, the first runs once and console.error is called once', () => {
    // given
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const first = vi.fn(() => {
      throw new Error('broken');
    });
    const second = vi.fn();
    clock.subscribe(first);
    clock.subscribe(second);
    clock.setRunning(true);

    // when
    manual.flush(1000);
    manual.flush(1016);

    // then
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  test('given the only handler throws, when the frame is flushed, then no further frame is requested', () => {
    // given
    vi.spyOn(console, 'error').mockImplementation(() => {});
    clock.subscribe(() => {
      throw new Error('broken');
    });
    clock.setRunning(true);

    // when
    manual.flush(1000);

    // then
    expect(manual.pending()).toBe(0);
  });

  test('given handler A removes handler B during a frame, then B is not called in that frame', () => {
    // given
    const handlerB = vi.fn();
    let removeB: () => void = () => {};
    const handlerA = vi.fn(() => {
      removeB();
    });
    clock.subscribe(handlerA);
    removeB = clock.subscribe(handlerB);
    clock.setRunning(true);

    // when
    manual.flush(1000);

    // then
    expect(handlerA).toHaveBeenCalledTimes(1);
    expect(handlerB).not.toHaveBeenCalled();
  });

  test('given a handler subscribes during a frame, then it is first called in the next frame', () => {
    // given
    const late = vi.fn();
    let subscribed = false;
    clock.subscribe(() => {
      if (!subscribed) {
        subscribed = true;
        clock.subscribe(late);
      }
    });
    clock.setRunning(true);

    // when
    manual.flush(1000);

    // then
    expect(late).not.toHaveBeenCalled();
    manual.flush(1016);
    expect(late).toHaveBeenCalledTimes(1);
  });

  test('given the last subscriber is removed, then the pending frame is cancelled', () => {
    // given
    const remove = clock.subscribe(vi.fn());
    clock.setRunning(true);
    expect(manual.pending()).toBe(1);

    // when
    remove();

    // then
    expect(manual.pending()).toBe(0);
    expect(manual.cancelled).toHaveLength(1);
  });

  test('given a remover that was already called, when it is called again, then nothing changes', () => {
    // given
    const other = vi.fn();
    const remove = clock.subscribe(vi.fn());
    clock.subscribe(other);
    clock.setRunning(true);
    remove();

    // when
    remove();
    manual.flush(1000);

    // then
    expect(other).toHaveBeenCalledTimes(1);
    expect(manual.pending()).toBe(1);
  });

  test('given a running clock, when setRunning(false), then the pending frame is cancelled', () => {
    // given
    clock.setRunning(true);
    clock.subscribe(vi.fn());

    // when
    clock.setRunning(false);

    // then
    expect(manual.pending()).toBe(0);
  });

  test("given a running clock with a pending 'pause', when setRunning(false), then the 'pause' frame is still delivered", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    clock.request('pause');

    // when
    clock.setRunning(false);
    manual.flush(1000);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['pause']);
    expect(manual.pending()).toBe(0);
  });

  test('given a running clock whose host stops playing, when a frame is flushed, then that frame is delivered with playing false and no further frame is requested', () => {
    // given
    const recorder = createFrameRecorder();
    clock.subscribe(recorder.handler);
    clock.setRunning(true);
    manual.flush(1000);

    // when
    host.playing = false;
    manual.flush(1016);

    // then
    expect(recorder.frames).toHaveLength(2);
    expect(recorder.frames[1].playing).toBe(false);
    expect(manual.pending()).toBe(0);
  });

  test("given a running clock whose host stops playing with no pending cause, then the last frame has cause 'complete' and jump false", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 59.9;
    manual.flush(1000);

    // when
    host.position = 60;
    host.playing = false;
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'complete']);
    expect(recorder.frames[1]).toMatchObject({
      jump: false,
      deltaTime: 0,
      playing: false,
      position: 60,
    });
    expect(recorder.frames[1].positionDelta).toBeCloseTo(0.1, 10);
    expect(manual.pending()).toBe(0);
  });

  test("given a running clock whose host stops playing, when request('invalidate') was made before that frame, then the frame still has cause 'complete'", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 59.9;
    manual.flush(1000);

    // when
    host.position = 60;
    host.playing = false;
    clock.request('invalidate');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'complete']);
    expect(manual.pending()).toBe(0);
  });

  test("given a running clock with maxFrameDelta 0.1, when request('invalidate') was made and 500 ms pass, then the frame has cause 'gap' and jump true", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 1;
    manual.flush(1000);

    // when
    host.position = 1.5;
    clock.request('invalidate');
    manual.flush(1500);

    // then
    expect(recorder.frames[1]).toMatchObject({
      cause: 'gap',
      jump: true,
      deltaTime: 0,
    });
  });

  test("given a running clock that delivered a frame at t, when request('invalidate') is called and the next frame runs at t + 16 ms, then that frame has cause 'frame' and deltaTime 0.016", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.request('invalidate');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'frame']);
    expect(recorder.frames[1].deltaTime).toBeCloseTo(0.016, 10);
    expect(recorder.frames[1].jump).toBe(false);
    expect(manual.pending()).toBe(1);
  });

  test("given a running clock, when request('invalidate') is called, then no second frame is scheduled", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.request('invalidate');
    clock.request('subscribe');

    // then
    expect(manual.pending()).toBe(1);
  });

  test("given a running clock with a pending 'seek', when request('invalidate') follows, then the delivered cause is 'seek'", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.request('seek');
    clock.request('invalidate');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'seek']);
  });

  test("given a running clock, when request('invalidate') is called and the host stops playing before the frame, then a later idle request('invalidate') still delivers an 'invalidate' frame", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    manual.flush(1000);
    clock.request('invalidate');
    host.playing = false;
    manual.flush(1016);

    // when
    clock.request('invalidate');
    manual.flush(1032);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual([
      'frame',
      'complete',
      'invalidate',
    ]);
    expect(manual.pending()).toBe(0);
  });

  test("given an idle clock whose last frame was long ago, when request('invalidate') is called, then the frame has cause 'invalidate', not 'gap'", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.request('invalidate');
    manual.flush(9000);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual([
      'subscribe',
      'invalidate',
    ]);
    expect(recorder.frames[1].jump).toBe(false);
  });

  test("given a running clock whose host stops playing, when request('pause') is pending, then the transport cause 'pause' wins over 'complete'", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    host.playing = false;
    clock.request('pause');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'pause']);
    expect(manual.pending()).toBe(0);
  });

  test("given an idle clock with a subscriber, when request('seek') then request('pause') happen before one flush, then exactly one frame with cause 'pause' is delivered and nothing more is requested", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.request('seek');
    clock.request('pause');
    expect(manual.pending()).toBe(1);
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe', 'pause']);
    expect(manual.pending()).toBe(0);
  });

  test("given a pending 'stop', when request('invalidate') follows, then the delivered cause is 'stop'", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);
    clock.request('stop');

    // when
    clock.request('invalidate');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe', 'stop']);
    expect(recorder.frames[1].jump).toBe(true);
  });

  test("given a pending 'invalidate', when request('start') follows, then the delivered cause is 'start'", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);
    clock.request('invalidate');

    // when
    clock.request('start');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe', 'start']);
  });

  test("given an idle clock, when request('invalidate') is called, then exactly one frame with cause 'invalidate' is delivered", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.request('invalidate');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual([
      'subscribe',
      'invalidate',
    ]);
    expect(recorder.frames[1]).toMatchObject({jump: false, deltaTime: 0});
    expect(manual.pending()).toBe(0);
  });

  test('given no subscribers, when a cause is requested, then no frame is requested and a later subscriber gets a subscribe frame', () => {
    // given
    const recorder = createFrameRecorder();

    // when
    clock.request('seek');

    // then
    expect(manual.pending()).toBe(0);
    clock.subscribe(recorder.handler);
    manual.flush(1000);
    expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe']);
  });

  test('given a pending cause, when the last subscriber is removed, then the cause is dropped', () => {
    // given
    const recorder = createFrameRecorder();
    const remove = clock.subscribe(vi.fn());
    clock.request('seek');

    // when
    remove();
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe']);
  });

  test("given a running clock whose last subscriber left while playing, when the host pauses without subscribers and a handler subscribes, then its first frame has cause 'subscribe'", () => {
    // given
    const remove = clock.subscribe(vi.fn());
    clock.setRunning(true);
    host.position = 3;
    manual.flush(1000);
    remove();
    // the engine requests 'pause' and 'stop' without subscribers: dropped
    host.playing = false;
    clock.request('pause');

    // when
    const recorder = createFrameRecorder();
    clock.subscribe(recorder.handler);
    manual.flush(9000);

    // then
    expect(recorder.frames).toHaveLength(1);
    expect(recorder.frames[0]).toMatchObject({
      cause: 'subscribe',
      position: 3,
      playing: false,
      jump: false,
      positionDelta: 0,
      deltaTime: 0,
    });
    expect(manual.pending()).toBe(0);
  });

  test('given a stale running clock without subscribers, when a handler subscribes while paused and the host resumes, then the resume starts a new run with deltaTime 0', () => {
    // given
    const remove = clock.subscribe(vi.fn());
    clock.setRunning(true);
    manual.flush(1000);
    remove();
    host.playing = false;
    const recorder = createFrameRecorder();
    clock.subscribe(recorder.handler);
    manual.flush(9000);

    // when
    host.playing = true;
    clock.setRunning(true);
    clock.request('start', 0);
    manual.flush(9016);
    manual.flush(9032);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual([
      'subscribe',
      'start',
      'frame',
    ]);
    expect(recorder.frames[2].deltaTime).toBeCloseTo(0.016, 10);
  });

  test("given a running clock whose last subscriber left long ago, when a handler subscribes while still playing, then its first frame has cause 'frame' with positionDelta 0, not 'gap'", () => {
    // given
    const remove = clock.subscribe(vi.fn());
    clock.setRunning(true);
    host.position = 1;
    manual.flush(1000);
    remove();

    // when
    host.position = 9;
    const recorder = createFrameRecorder();
    clock.subscribe(recorder.handler);
    manual.flush(9000);
    manual.flush(9016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'frame']);
    expect(recorder.frames[0]).toMatchObject({
      jump: false,
      positionDelta: 0,
      deltaTime: 0,
      playing: true,
    });
    expect(recorder.frames[1].deltaTime).toBeCloseTo(0.016, 10);
  });

  test("given a running clock whose host stopped playing and whose frame is pending, when a second handler subscribes, then the first handler still gets the 'complete' frame", () => {
    // given
    const first = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(first.handler);
    manual.flush(1000);
    host.playing = false;

    // when
    const second = createFrameRecorder();
    clock.subscribe(second.handler);
    manual.flush(1016);

    // then
    expect(first.frames.map(f => f.cause)).toEqual(['frame', 'complete']);
    expect(second.frames.map(f => f.cause)).toEqual(['complete']);
  });

  test('given readPosition returns undefined on a running clock, when a frame is flushed, then no handler runs and another frame is requested', () => {
    // given
    const handler = vi.fn();
    clock.setRunning(true);
    clock.subscribe(handler);
    host.position = undefined;

    // when
    manual.flush(1000);

    // then
    expect(handler).not.toHaveBeenCalled();
    expect(manual.pending()).toBe(1);
  });

  test("given readPosition returns undefined on an idle clock with a pending 'seek', when a frame is flushed, then nothing more is requested and the 'seek' cause is delivered on the next request", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);
    clock.request('seek');
    host.position = undefined;

    // when
    manual.flush(1016);

    // then
    expect(recorder.frames).toHaveLength(1);
    expect(manual.pending()).toBe(0);

    host.position = 5;
    clock.request('invalidate');
    manual.flush(1032);
    expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe', 'seek']);
    expect(recorder.frames[1].position).toBe(5);
  });

  test("given an idle clock that held a pending 'stop', when the host stops holding and releaseHold() is called, then the 'stop' frame is delivered", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);
    clock.request('stop');
    host.position = undefined;
    manual.flush(1016);
    expect(manual.pending()).toBe(0);

    // when
    host.position = 0;
    clock.releaseHold();
    manual.flush(1032);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe', 'stop']);
    expect(manual.pending()).toBe(0);
  });

  test('given an idle clock with nothing pending, when releaseHold() is called, then no frame is requested', () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.releaseHold();

    // then
    expect(manual.pending()).toBe(0);
    expect(recorder.frames).toHaveLength(1);
  });

  test('given a running clock with a pending frame, when releaseHold() is called, then no second frame is requested', () => {
    // given
    clock.setRunning(true);
    clock.subscribe(vi.fn());
    expect(manual.pending()).toBe(1);

    // when
    clock.releaseHold();

    // then
    expect(manual.pending()).toBe(1);
  });

  test("given a running clock, when a 'seek' frame is delivered, then deltaTime is 0, jump is true and positionDelta is 0", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 1;
    manual.flush(1000);

    // when
    host.position = 5;
    clock.request('seek');
    manual.flush(1016);

    // then
    expect(recorder.frames[1]).toMatchObject({
      cause: 'seek',
      deltaTime: 0,
      jump: true,
      positionDelta: 0,
      position: 5,
    });
  });

  test.each(['switch', 'stop', 'loop'] as const)(
    "given a delivered frame, when a '%s' frame follows, then jump is true and positionDelta is 0",
    cause => {
      // given
      const recorder = createFrameRecorder();
      host.playing = false;
      clock.subscribe(recorder.handler);
      host.position = 3;
      manual.flush(1000);

      // when
      host.position = 0;
      clock.request(cause);
      manual.flush(1016);

      // then
      expect(recorder.frames[1]).toMatchObject({
        cause,
        jump: true,
        positionDelta: 0,
        deltaTime: 0,
      });
    }
  );

  test("given a 'pause' frame, then jump is false and positionDelta is the movement since the last frame", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 2;
    manual.flush(1000);

    // when
    host.position = 2.01;
    host.playing = false;
    clock.request('pause');
    manual.flush(1010);

    // then
    expect(recorder.frames[1]).toMatchObject({
      cause: 'pause',
      jump: false,
      deltaTime: 0,
      playing: false,
    });
    expect(recorder.frames[1].positionDelta).toBeCloseTo(0.01, 10);
    expect(manual.pending()).toBe(0);
  });

  test("given a paused frame at 2, when a 'start' frame at the same position follows, then jump is false", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    host.position = 2;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    host.playing = true;
    clock.setRunning(true);
    clock.request('start');
    manual.flush(1016);

    // then
    expect(recorder.frames[1]).toMatchObject({
      cause: 'start',
      jump: false,
      deltaTime: 0,
      positionDelta: 0,
      playing: true,
    });
    expect(manual.pending()).toBe(1);
  });

  test("given a paused frame at 2, when a 'start' frame at 3 follows, then jump is true and positionDelta is 0", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    host.position = 2;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    host.playing = true;
    host.position = 3;
    clock.setRunning(true);
    clock.request('start');
    manual.flush(1016);

    // then
    expect(recorder.frames[1]).toMatchObject({
      cause: 'start',
      jump: true,
      positionDelta: 0,
    });
  });

  test("given a 'pause' frame at 2, when request('start', 2) and the first frame reads 2.0167 (the clock ran on since activation), then jump is false and positionDelta is the movement since the pause frame", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 2;
    host.playing = false;
    clock.request('pause');
    manual.flush(1000);

    // when
    host.playing = true;
    clock.setRunning(true);
    clock.request('start', 2);
    host.position = 2.0167;
    manual.flush(5000);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['pause', 'start']);
    expect(recorder.frames[1]).toMatchObject({
      cause: 'start',
      jump: false,
      deltaTime: 0,
      position: 2.0167,
    });
    expect(recorder.frames[1].positionDelta).toBeCloseTo(0.0167, 10);
  });

  test("given a 'pause' frame at 2, when request('start', 3) (activated at a new position), then jump is true and positionDelta is 0", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    host.position = 2;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    host.playing = true;
    clock.setRunning(true);
    clock.request('start', 3);
    host.position = 3.0167;
    manual.flush(1016);

    // then
    expect(recorder.frames[1]).toMatchObject({
      cause: 'start',
      jump: true,
      positionDelta: 0,
    });
  });

  test("given request('start', 2) replaced by request('seek') before the frame, when the frame is delivered, then its cause is 'seek' with jump true", () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    host.position = 2;
    clock.subscribe(recorder.handler);
    manual.flush(1000);

    // when
    clock.request('start', 2);
    clock.request('seek');
    host.position = 5;
    manual.flush(1016);

    // then
    expect(recorder.frames[1]).toMatchObject({cause: 'seek', jump: true});
  });

  test("given no frame was delivered yet, when a 'start' frame is delivered, then jump is false", () => {
    // given
    const recorder = createFrameRecorder();
    host.position = 7;
    clock.setRunning(true);
    clock.subscribe(recorder.handler);

    // when
    clock.request('start');
    manual.flush(1000);

    // then
    expect(recorder.frames[0]).toMatchObject({
      cause: 'start',
      jump: false,
      positionDelta: 0,
    });
  });

  test('given a handler requests a cause during a frame, then that cause is delivered in the next frame', () => {
    // given
    const recorder = createFrameRecorder();
    host.playing = false;
    let requested = false;
    clock.subscribe(frame => {
      recorder.handler(frame);
      if (!requested) {
        requested = true;
        clock.request('invalidate');
      }
    });

    // when
    manual.flush(1000);
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual([
      'subscribe',
      'invalidate',
    ]);
    expect(manual.pending()).toBe(0);
  });

  test('given an onlyOnChange handler and two frames at the same position, then it is called for the first frame only', () => {
    // given
    const changes = vi.fn();
    const every = vi.fn();
    clock.setRunning(true);
    clock.subscribe(changes, {onlyOnChange: true});
    clock.subscribe(every);
    host.position = 1;

    // when
    manual.flush(1000);
    manual.flush(1016);

    // then
    expect(changes).toHaveBeenCalledTimes(1);
    expect(every).toHaveBeenCalledTimes(2);
  });

  test('given an onlyOnChange handler, when the position moves or a non-frame cause arrives, then it is called', () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler, {onlyOnChange: true});
    host.position = 1;
    manual.flush(1000);

    // when
    manual.flush(1016); // same position: skipped
    host.position = 1.016;
    manual.flush(1032); // moved
    clock.request('seek');
    manual.flush(1048); // same position, but not a 'frame' cause

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual([
      'frame',
      'frame',
      'seek',
    ]);
  });

  test("given a running clock and an onlyOnChange handler, when request('invalidate') is called at an unchanged position, then the handler is called once for the next plain 'frame' with its real deltaTime", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler, {onlyOnChange: true});
    host.position = 1;
    manual.flush(1000);

    // when
    clock.request('invalidate');
    manual.flush(1016);
    manual.flush(1032); // unchanged again: skipped

    // then
    expect(recorder.frames).toHaveLength(2);
    expect(recorder.frames[1]).toMatchObject({
      cause: 'frame',
      positionDelta: 0,
      jump: false,
    });
    expect(recorder.frames[1].deltaTime).toBeCloseTo(0.016);
  });

  test("given a running clock and an onlyOnChange handler, when request('invalidate') is made by a handler during a frame, then the handler is called in the next frame, not skipped", () => {
    // given
    const recorder = createFrameRecorder();
    let requested = false;
    clock.setRunning(true);
    clock.subscribe(
      () => {
        if (!requested) {
          requested = true;
          clock.request('invalidate');
        }
      },
      {phase: 'update'}
    );
    clock.subscribe(recorder.handler, {onlyOnChange: true});
    host.position = 1;

    // when
    manual.flush(1000); // the request is made in this frame
    manual.flush(1016);
    manual.flush(1032);

    // then
    expect(recorder.frames.map(f => f.time)).toEqual([1000, 1016]);
  });

  test("given a running clock and an every-frame handler, when request('invalidate') is called, then the frame keeps cause 'frame'", () => {
    // given
    const recorder = createFrameRecorder();
    clock.setRunning(true);
    clock.subscribe(recorder.handler);
    host.position = 1;
    manual.flush(1000);

    // when
    clock.request('invalidate');
    manual.flush(1016);

    // then
    expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'frame']);
  });

  test('given update, render and overlay handlers subscribed in reverse order, when a frame is flushed, then they run update, render, overlay', () => {
    // given
    const order: string[] = [];
    clock.subscribe(() => order.push('overlay'), {phase: 'overlay'});
    clock.subscribe(() => order.push('render'));
    clock.subscribe(() => order.push('update'), {phase: 'update'});
    clock.setRunning(true);

    // when
    manual.flush(1000);

    // then
    expect(order).toEqual(['update', 'render', 'overlay']);
  });

  test('given destroy(), when a stale frame callback fires, then no handler is called', () => {
    // given
    const callbacks: Array<(time: number) => void> = [];
    const leakyScheduler: IFrameScheduler = {
      requestFrame: callback => {
        callbacks.push(callback);
        return callbacks.length;
      },
      cancelFrame: vi.fn(),
    };
    const leakyClock = new FrameClock(host, leakyScheduler, {
      maxFrameDelta: 0.1,
    });
    const handler = vi.fn();
    leakyClock.subscribe(handler);
    leakyClock.setRunning(true);

    // when
    leakyClock.destroy();
    callbacks[0](1000);

    // then
    expect(leakyScheduler.cancelFrame).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
    expect(callbacks).toHaveLength(1);
  });

  test('given destroy(), when subscribing and running again, then no frame is requested', () => {
    // given
    clock.destroy();

    // when
    const remove = clock.subscribe(vi.fn());
    clock.setRunning(true);
    remove();

    // then
    expect(manual.pending()).toBe(0);
  });

  describe('with a ParameterRegistry', () => {
    test.each([
      {name: 'playing at rest (a scroll or keyboard source)', playing: true},
      {name: 'paused', playing: false},
    ])(
      'given an onlyOnChange handler that draws a parameter target, when set() writes the parameter ($name), then the handler is called once at the unchanged position',
      ({playing}) => {
        // given
        const registry = new ParameterRegistry({
          onFrame: (handler, options) => clock.subscribe(handler, options),
          requestFrame: () => clock.request('invalidate'),
          getTimelineUri: () => 'main',
        });
        let color = 1;
        registry.register('sketch', {
          setParameter: (_name, value) => {
            color = value as number;
          },
        });
        const drawn: number[] = [];
        clock.subscribe(() => drawn.push(color), {onlyOnChange: true});
        host.position = 3;
        host.playing = playing;
        clock.setRunning(playing);
        manual.flush(1000);
        manual.flush(1016);

        // when
        registry.set('sketch', 'color', 2);
        manual.flush(1032);
        manual.flush(1048);

        // then
        expect(drawn).toEqual([1, 2]);
      }
    );
  });
});
