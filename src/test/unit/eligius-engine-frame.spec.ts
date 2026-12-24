import {TimelineAction} from '@action/index.ts';
import type {IResolvedOperation, IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  createFrameRecorder,
  createManualFrameScheduler,
  type IManualFrameScheduler,
} from '@test/fixtures/frame-scheduler-factory.ts';
import type {
  IFramePositionSource,
  IPositionSource,
  ISeekable,
  TBoundary,
  TSourceState,
} from '@timelineproviders/types.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {
  IEligiusEngineOptions,
  IFrameInfo,
  ITimelineProviderInfo,
} from '@/types.ts';

/**
 * The engine frame API (`onFrame`, `requestFrame`) driven by a manual frame
 * scheduler and a manual position source, so every frame and every position
 * update happens exactly when the test says.
 */

type FrameSource = IPositionSource & {
  report(position: number): void;
  getFramePosition?: IFramePositionSource['getFramePosition'];
  seek?: ISeekable['seek'];
  /** Lets every seek that waits because of `holdSeeks` finish */
  releaseSeeks(): void;
  /** Lets an init() that waits because of `holdInit` resolve */
  releaseInit(): void;
  /** Makes an init() that waits because of `holdInit` reject */
  rejectInit(error: Error): void;
  /** From now on activate() only activates once releaseActivations() is called */
  holdActivations(): void;
  /** Lets every waiting activate() finish, and later ones run at once */
  releaseActivations(): void;
  /** Emits a boundary to the registered listeners, in any state */
  emitBoundary(boundary: TBoundary): void;
  /**
   * Reaches the end in one tick, like RafPositionSource: reports the
   * duration and emits 'end', then reports 0 and emits 'start' when looping,
   * or deactivates when not.
   */
  finish(loop: boolean): void;
};

interface IFrameSourceOptions {
  duration?: number;
  /** Adds getFramePosition with this implementation */
  framePosition?: (time: number) => number;
  /** Position the source moves to on suspend, without emitting it */
  latch?: number;
  /** activate() rejects with this error without activating */
  rejectActivation?: Error;
  /** Adds seek(), which moves the position and emits it while active */
  seekable?: boolean;
  /** seek() only moves the position once releaseSeeks() is called */
  holdSeeks?: boolean;
  /** init() only settles once releaseInit() or rejectInit() is called */
  holdInit?: boolean;
}

/**
 * A position source that reports whatever positions the test feeds it. It
 * emits its position and then fires onActivated on activate, like
 * BasePositionSource.
 */
function createFrameSource(options: IFrameSourceOptions = {}): FrameSource {
  const {
    duration = 10,
    framePosition,
    latch,
    rejectActivation,
    seekable = false,
    holdSeeks = false,
    holdInit = false,
  } = options;
  const positionCallbacks: Array<(position: number) => void> = [];
  let heldSeeks: Array<() => void> = [];
  let heldActivations: Array<() => void> = [];
  let holdingActivations = false;
  let settleInit = {resolve: () => {}, reject: (_error: Error) => {}};
  const initialized = new Promise<void>((resolve, reject) => {
    settleInit = {resolve, reject};
  });
  const activatedCallbacks: Array<() => void> = [];
  const boundaryCallbacks: Array<(boundary: TBoundary) => void> = [];
  let state: TSourceState = 'inactive';
  let position = 0;
  const emit = (value: number) => {
    positionCallbacks.forEach(callback => callback(value));
  };
  const source: FrameSource = {
    get state() {
      return state;
    },
    loop: false,
    init: vi.fn(() => (holdInit ? initialized : Promise.resolve())),
    destroy: vi.fn(() => {
      state = 'inactive';
    }),
    activate: vi.fn(async () => {
      if (rejectActivation) {
        throw rejectActivation;
      }
      if (holdingActivations) {
        await new Promise<void>(resolve => heldActivations.push(resolve));
      }
      if (state === 'active') {
        return;
      }
      state = 'active';
      emit(position);
      activatedCallbacks.forEach(callback => callback());
    }),
    suspend: vi.fn(() => {
      if (state === 'active') {
        state = 'suspended';
        if (latch !== undefined) {
          position = latch;
        }
      }
    }),
    deactivate: vi.fn(() => {
      state = 'inactive';
      position = 0;
    }),
    getPosition: () => position,
    getDuration: () => duration,
    onPosition: vi.fn(callback => {
      positionCallbacks.push(callback);
      return () => {};
    }),
    onBoundaryReached: vi.fn(callback => {
      boundaryCallbacks.push(callback);
      return () => {};
    }),
    onActivated: vi.fn(callback => {
      activatedCallbacks.push(callback);
      return () => {};
    }),
    report(value: number) {
      position = value;
      if (state === 'active') {
        emit(value);
      }
    },
    releaseSeeks() {
      const held = heldSeeks;
      heldSeeks = [];
      held.forEach(release => release());
    },
    releaseInit() {
      settleInit.resolve();
    },
    rejectInit(error: Error) {
      settleInit.reject(error);
    },
    holdActivations() {
      holdingActivations = true;
    },
    releaseActivations() {
      holdingActivations = false;
      const held = heldActivations;
      heldActivations = [];
      held.forEach(release => release());
    },
    emitBoundary(boundary: TBoundary) {
      boundaryCallbacks.forEach(callback => callback(boundary));
    },
    finish(loop: boolean) {
      source.report(duration);
      source.emitBoundary('end');
      if (loop) {
        source.report(0);
        source.emitBoundary('start');
      } else {
        source.deactivate();
      }
    },
  };
  if (seekable) {
    source.seek = vi.fn(async (value: number) => {
      if (holdSeeks) {
        await new Promise<void>(resolve => heldSeeks.push(resolve));
      }
      position = value;
      if (state === 'active') {
        emit(value);
      }
      return value;
    });
  }
  if (framePosition) {
    source.getFramePosition = vi.fn((time: number) =>
      state === 'active' ? framePosition(time) : position
    );
  }
  return source;
}

interface ITimelineSetup {
  uri: string;
  source: IPositionSource;
  actions?: TimelineAction[];
}

/**
 * An engine with one timeline per setup, each with its own provider info
 * (two setups may share one source object).
 */
function createTimelinesEngine(
  timelines: ITimelineSetup[],
  options: IEligiusEngineOptions = {},
  routes: IResolvedRoute[] = []
) {
  const configuration: any = {
    containerSelector: '.frame-root',
    layoutTemplate: '<div class="stage"></div>',
    initActions: [],
    timelines: timelines.map(timeline => ({
      type: 'animation',
      uri: timeline.uri,
      duration: timeline.source.getDuration(),
      selector: '.stage',
      loop: false,
      timelineActions: timeline.actions ?? [],
    })),
    routes,
  };
  const byUri: Record<string, ITimelineProviderInfo> = {};
  timelines.forEach(timeline => {
    byUri[timeline.uri] = {positionSource: timeline.source};
  });
  const localeManager = {destroy: vi.fn()} as unknown as ILocaleManager;
  return new EligiusEngine(
    configuration,
    new Eventbus(),
    {animation: byUri[timelines[0].uri]} as any,
    localeManager,
    byUri,
    undefined,
    options
  );
}

function createEngine(
  source: IPositionSource,
  options: IEligiusEngineOptions = {},
  actions: TimelineAction[] = []
) {
  return createTimelinesEngine([{uri: 'main', source, actions}], options);
}

function route(
  name: string,
  timelineUri: string,
  position: number
): IResolvedRoute {
  return Object.freeze({name, timelineUri, position, menu: true});
}

function op(id: string, instance: (data: any) => any): IResolvedOperation {
  return {id, systemName: id, operationData: {}, instance};
}

/**
 * A timeline action whose end operation only finishes when `release()` is
 * called.
 */
function slowEndingAction(name: string, start: number, end: number) {
  let release = () => {};
  const action = new TimelineAction(
    name,
    [op(`${name}-start`, data => data)],
    [
      op(
        `${name}-end`,
        data =>
          new Promise(resolve => {
            release = () => resolve(data);
          })
      ),
    ],
    {start, end},
    new Eventbus(),
    createMockServices()
  );
  return {action, release: () => release()};
}

/** Lets every pending promise callback run */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('EligiusEngine frames', () => {
  let manual: IManualFrameScheduler;

  beforeEach(() => {
    manual = createManualFrameScheduler();
    $('<div class="frame-root"/>').appendTo(document.body);
  });

  afterEach(() => {
    $('.frame-root').remove();
  });

  describe('play', () => {
    test("given an engine with a subscriber, when start() resolves and the source fires onActivated, then the next frame has cause 'start', playing true and deltaTime 0", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      manual.flush(1000); // the resting 'subscribe' frame

      // when
      await engine.start();
      manual.flush(1016);

      // then
      expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe', 'start']);
      expect(recorder.frames[1]).toMatchObject({
        playing: true,
        deltaTime: 0,
        timelineUri: 'main',
        duration: 10,
      });
      expect(manual.pending()).toBe(1);
    });

    test('given a playing engine whose source implements getFramePosition, when frames are flushed, then frame.position equals getFramePosition(frameTime)', async () => {
      // given
      const source = createFrameSource({framePosition: time => time / 1000});
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();

      // when
      manual.flush(1000);
      manual.flush(1016);
      manual.flush(1033);

      // then
      expect(recorder.frames.map(f => f.position)).toEqual([1, 1.016, 1.033]);
      expect(source.getFramePosition).toHaveBeenCalledWith(1016);
      expect(recorder.frames[2]).toMatchObject({cause: 'frame', playing: true});
      expect(recorder.frames[2].deltaTime).toBeCloseTo(0.017, 10);
    });

    test('given a source without getFramePosition, when frames are flushed, then frame.position equals getPosition()', async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      manual.flush(1000);

      // when
      source.report(2.5);
      manual.flush(1016);

      // then
      expect(recorder.frames[1]).toMatchObject({cause: 'frame', position: 2.5});
    });

    test("given a playing engine, when the first subscriber subscribes, then its first frame has cause 'frame' and playing true", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      await engine.start();
      source.report(1);

      // when
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      manual.flush(1000);
      manual.flush(1016);

      // then
      expect(recorder.frames.map(f => f.cause)).toEqual(['frame', 'frame']);
      expect(recorder.frames[0]).toMatchObject({playing: true, position: 1});
    });

    test('given no subscribers, when the engine plays, pauses and stops, then the scheduler requestFrame is never called', async () => {
      // given
      const requestFrame = vi.spyOn(manual.scheduler, 'requestFrame');
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();

      // when
      await engine.start();
      source.report(1);
      engine.pause();
      engine.requestFrame();
      await engine.start();
      await engine.stop();

      // then
      expect(requestFrame).not.toHaveBeenCalled();
    });

    test('given a subscriber that unsubscribed, when the engine plays, then no frame is requested', async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const handler = vi.fn();
      const remove = engine.onFrame(handler);
      remove();

      // when
      await engine.start();
      manual.flush(1000);

      // then
      expect(handler).not.toHaveBeenCalled();
      expect(manual.pending()).toBe(0);
    });

    test("given a rejected activation (autoplay blocked), when start() rejects, then no 'start' frame is delivered", async () => {
      // given
      const source = createFrameSource({
        rejectActivation: new Error('autoplay blocked'),
      });
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      manual.flush(1000);

      // when
      await expect(engine.start()).rejects.toThrow('autoplay blocked');
      manual.flush(1016);

      // then
      expect(recorder.frames.map(f => f.cause)).toEqual(['subscribe']);
      expect(manual.pending()).toBe(0);
    });
  });

  describe('pause, stop and requestFrame', () => {
    test("given a playing engine, when pause() is called, then the next frame has cause 'pause', playing false and position equal to engine.position, and no further frame is requested", async () => {
      // given
      const source = createFrameSource({
        framePosition: time => 3 + (time - 1000) / 1000,
        latch: 3.04,
      });
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      source.report(3);
      manual.flush(1000);
      manual.flush(1016);

      // when
      engine.pause();
      manual.flush(1033);

      // then
      expect(engine.position).toBe(3.04);
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'pause',
        playing: false,
        position: engine.position,
        deltaTime: 0,
        jump: false,
      });
      expect(manual.pending()).toBe(0);
    });

    test("given a playing engine, when stop() is called, then one frame with cause 'stop', position 0 and playing false is delivered", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      source.report(4);
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      await engine.stop();
      manual.flush(1016);
      manual.flush(1033);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'stop',
        position: 0,
        playing: false,
        jump: true,
      });
      expect(manual.pending()).toBe(0);
    });

    test("given a paused engine, when requestFrame() is called, then one frame with cause 'invalidate' at engine.position is delivered", async () => {
      // given
      const source = createFrameSource({latch: 2.5});
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      engine.pause();
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      engine.requestFrame();
      manual.flush(1016);
      manual.flush(1033);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'invalidate',
        position: engine.position,
        playing: false,
      });
      expect(engine.position).toBe(2.5);
    });

    test("given a paused clocked source, when start() resumes it and the first frame reads the clock a frame after activation, then the 'start' frame has jump false", async () => {
      // given (a source like RafPositionSource: the frame position runs on
      // from the activation anchor, so the first frame is past the latch)
      const anchor = {position: 0, time: 1000};
      const source = createFrameSource({
        latch: 3.04,
        framePosition: time => anchor.position + (time - anchor.time) / 1000,
      });
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      anchor.position = 3;
      anchor.time = 1000;
      source.report(3);
      manual.flush(1000);
      manual.flush(1016);
      engine.pause();
      manual.flush(1033);
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'pause',
        position: 3.04,
      });

      // when
      anchor.position = 3.04;
      anchor.time = 5000;
      await engine.start();
      manual.flush(5017);

      // then
      const frame = recorder.frames.at(-1);
      expect(frame).toMatchObject({cause: 'start', jump: false, deltaTime: 0});
      expect(frame?.position).toBeCloseTo(3.057, 10);
      expect(frame?.positionDelta).toBeCloseTo(0.017, 10);
    });

    test("given a subscriber that left during playback, when the engine pauses without subscribers and a handler subscribes, then its first frame has cause 'subscribe', not 'complete'", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const remove = engine.onFrame(vi.fn());
      manual.flush(1000);
      await engine.start();
      source.report(3);
      manual.flush(1016);
      manual.flush(1033);
      remove();
      engine.pause();

      // when
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      manual.flush(9000);

      // then
      expect(recorder.frames).toHaveLength(1);
      expect(recorder.frames[0]).toMatchObject({
        cause: 'subscribe',
        position: 3,
        playing: false,
      });
      expect(manual.pending()).toBe(0);
    });

    test("given a subscriber added before init(), when the frame before init is held and init() resolves, then one 'subscribe' frame at the resting position is delivered", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      const initialized = engine.init();
      manual.flush(1000); // no active source yet: held
      expect(recorder.frames).toHaveLength(0);

      // when
      await initialized;
      manual.flush(1016);

      // then
      expect(recorder.frames).toHaveLength(1);
      expect(recorder.frames[0]).toMatchObject({
        cause: 'subscribe',
        position: 0,
        playing: false,
      });
      expect(manual.pending()).toBe(0);
    });

    test('given an engine without subscribers, when requestFrame() is called, then nothing is scheduled', async () => {
      // given
      const requestFrame = vi.spyOn(manual.scheduler, 'requestFrame');
      const engine = createEngine(createFrameSource(), {
        frameScheduler: manual.scheduler,
      });
      await engine.init();

      // when
      engine.requestFrame();

      // then
      expect(requestFrame).not.toHaveBeenCalled();
    });
  });

  describe('seek', () => {
    test("given a playing engine whose source seek is deferred, when frames are flushed during the seek, then no handler runs; when it resolves, then the next frame has cause 'seek' at the target with jump true", async () => {
      // given
      const source = createFrameSource({seekable: true, holdSeeks: true});
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      source.report(1);
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      const seeking = engine.seek(5);
      manual.flush(1016);
      manual.flush(1033);

      // then
      expect(recorder.frames).toHaveLength(before);
      expect(manual.pending()).toBe(1);

      // when
      source.releaseSeeks();
      await seeking;
      manual.flush(1050);
      manual.flush(1066);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(2);
      expect(after[0]).toMatchObject({
        cause: 'seek',
        position: 5,
        jump: true,
        playing: true,
        deltaTime: 0,
        positionDelta: 0,
      });
      expect(after[1]).toMatchObject({cause: 'frame', position: 5});
    });

    test("given a playing engine and an action whose end operation is async, when seek() ends it, then no frame is delivered until 'seekComplete' and the first frame after it has cause 'seek'", async () => {
      // given
      const {action, release} = slowEndingAction('Slow', 0.5, 3);
      const source = createFrameSource({seekable: true});
      const engine = createEngine(source, {frameScheduler: manual.scheduler}, [
        action,
      ]);
      const log: string[] = [];
      engine.on('seekComplete', () => log.push('seekComplete'));
      await engine.init();
      engine.onFrame(frame => {
        log.push(`frame:${frame.cause}:${frame.position}`);
      });
      await engine.start();
      source.report(1);
      manual.flush(1000);
      const before = log.length;

      // when
      const seeking = engine.seek(5);
      await settle();
      manual.flush(1016);
      manual.flush(1033);

      // then
      expect(source.getPosition()).toBe(5);
      expect(log.slice(before)).toEqual([]);

      // when
      release();
      await seeking;
      manual.flush(1050);

      // then
      expect(log.slice(before)).toEqual(['seekComplete', 'frame:seek:5']);
    });

    test("given a paused engine, when seek(5) completes, then exactly one frame with cause 'seek', playing false and position 5 is delivered", async () => {
      // given
      const source = createFrameSource({seekable: true});
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      source.report(3);
      engine.pause();
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      await engine.seek(5);
      manual.flush(1016);
      manual.flush(1033);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'seek',
        playing: false,
        position: 5,
        jump: true,
      });
      expect(manual.pending()).toBe(0);
    });

    test("given seek(5) superseded by seek(7), when both settle, then only a 'seek' frame at 7 is delivered", async () => {
      // given
      const source = createFrameSource({seekable: true, holdSeeks: true});
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      source.report(1);
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      const first = engine.seek(5);
      const second = engine.seek(7);
      manual.flush(1016);
      source.releaseSeeks(); // the source reaches 5; seek(5) is superseded
      await settle();
      expect(source.seek).toHaveBeenLastCalledWith(7);
      manual.flush(1033);
      source.releaseSeeks();
      await Promise.all([first, second]);
      manual.flush(1050);
      manual.flush(1066);

      // then
      const after = recorder.frames.slice(before);
      expect(after.map(f => f.cause)).toEqual(['seek', 'frame']);
      expect(after[0]).toMatchObject({position: 7, jump: true});
      expect(after.some(f => f.position === 5)).toBe(false);
    });

    test("given a paused engine with a deferred seek, when stop() is called during the seek, then no frame is delivered until the seek settles and then one 'stop' frame is", async () => {
      // given
      const source = createFrameSource({seekable: true, holdSeeks: true});
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      source.report(3);
      engine.pause();
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      const seeking = engine.seek(5);
      const stopping = engine.stop();
      manual.flush(1016);

      // then
      expect(recorder.frames).toHaveLength(before);
      expect(manual.pending()).toBe(0);

      // when
      source.releaseSeeks();
      await Promise.all([seeking, stopping]);
      manual.flush(1033);
      manual.flush(1050);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'stop',
        playing: false,
        jump: true,
        position: engine.position,
      });
    });
  });

  describe('switchTimeline', () => {
    test("given a playing engine on 'a', when switchTimeline('b', 2) completes and the new source activates, then the frames report timelineUri 'b', the first has cause 'switch' or 'start' and none reports timeline 'a' at position 0", async () => {
      // given
      const {action, release} = slowEndingAction('Outro', 0, 5);
      const a = createFrameSource();
      const b = createFrameSource({seekable: true});
      const engine = createTimelinesEngine(
        [
          {uri: 'a', source: a, actions: [action]},
          {uri: 'b', source: b},
        ],
        {frameScheduler: manual.scheduler}
      );
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      a.report(3);
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      const switching = engine.switchTimeline('b', 2);
      await settle(); // 'a' is deactivated, Outro's end operation runs
      manual.flush(1016);
      manual.flush(1033);
      release();
      await switching;
      manual.flush(1050);
      manual.flush(1066);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(2);
      expect(after.every(f => f.timelineUri === 'b')).toBe(true);
      expect(['switch', 'start']).toContain(after[0].cause);
      expect(after[0]).toMatchObject({position: 2, jump: true});
      expect(after[1]).toMatchObject({cause: 'frame', playing: true});
      expect(
        recorder.frames.some(f => f.timelineUri === 'a' && f.position === 0)
      ).toBe(false);
    });

    test("given switchTimeline('b') followed by pause() before activation, when the switch completes, then exactly one frame with cause 'switch' and playing false is delivered", async () => {
      // given
      const a = createFrameSource();
      const b = createFrameSource();
      const engine = createTimelinesEngine(
        [
          {uri: 'a', source: a},
          {uri: 'b', source: b},
        ],
        {frameScheduler: manual.scheduler}
      );
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      a.report(3);
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      const switching = engine.switchTimeline('b');
      engine.pause();
      await switching;
      manual.flush(1016);
      manual.flush(1033);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'switch',
        playing: false,
        timelineUri: 'b',
        position: 0,
        jump: true,
      });
      expect(manual.pending()).toBe(0);
    });

    test('given two timelines sharing one source object, when switching between them, then frames continue with the new timelineUri', async () => {
      // given
      const {action, release} = slowEndingAction('Outro', 0, 5);
      const shared = createFrameSource();
      const engine = createTimelinesEngine(
        [
          {uri: 'a', source: shared, actions: [action]},
          {uri: 'b', source: shared},
        ],
        {frameScheduler: manual.scheduler}
      );
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      shared.report(3);
      manual.flush(1000);
      const before = recorder.frames.length;

      // when
      const switching = engine.switchTimeline('b');
      await settle();
      manual.flush(1016);
      release();
      await switching;
      manual.flush(1033);
      manual.flush(1050);

      // then
      const after = recorder.frames.slice(before);
      expect(after.map(f => f.cause)).toEqual(['start', 'frame']);
      expect(after.every(f => f.timelineUri === 'b' && f.playing)).toBe(true);
      expect(manual.pending()).toBe(1);
    });

    test('given a subscriber added while a switch awaits old end operations, when the switch completes, then its first frame reports the new timeline', async () => {
      // given
      const {action, release} = slowEndingAction('Outro', 0, 5);
      const a = createFrameSource();
      const b = createFrameSource();
      const engine = createTimelinesEngine(
        [
          {uri: 'a', source: a, actions: [action]},
          {uri: 'b', source: b},
        ],
        {frameScheduler: manual.scheduler}
      );
      await engine.init();
      await engine.start();
      a.report(3);
      const switching = engine.switchTimeline('b');
      await settle(); // the switch waits for Outro's end operation

      // when
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      manual.flush(1000);
      release();
      await switching;
      manual.flush(1016);

      // then
      expect(recorder.frames.length).toBeGreaterThan(0);
      expect(recorder.frames[0]).toMatchObject({
        timelineUri: 'b',
        cause: 'start',
        playing: true,
      });
      expect(recorder.frames.every(f => f.timelineUri === 'b')).toBe(true);
    });
  });

  describe('frames while a command waits', () => {
    /**
     * A playing engine on 'a' at position 1 with a subscriber. Both sources
     * can seek. Routes: 'a-five' at 5 on 'a', 'b-two' at 2 on 'b' and
     * 'b-far' at 20 on 'b', beyond its duration of 10.
     */
    async function createNavigationEngine(
      aOptions: IFrameSourceOptions = {},
      bOptions: IFrameSourceOptions = {},
      actions: TimelineAction[] = []
    ) {
      const a = createFrameSource({seekable: true, ...aOptions});
      const b = createFrameSource({seekable: true, ...bOptions});
      const engine = createTimelinesEngine(
        [
          {uri: 'a', source: a, actions},
          {uri: 'b', source: b},
        ],
        {frameScheduler: manual.scheduler},
        [
          route('a-five', 'a', 5),
          route('b-two', 'b', 2),
          route('b-far', 'b', 20),
        ]
      );
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      a.report(1);
      manual.flush(1000);
      return {a, b, engine, recorder, before: recorder.frames.length};
    }

    test("given a playing timeline and a navigate() to a route whose source has not finished init(), when frames are flushed, then 'frame' frames of the old timeline keep arriving with advancing positions", async () => {
      // given
      const {a, b, engine, recorder, before} = await createNavigationEngine(
        {},
        {holdInit: true}
      );

      // when
      const navigating = engine.navigate('b-two');
      await settle();
      a.report(1.5);
      manual.flush(1016);
      a.report(2);
      manual.flush(1033);

      // then
      expect(engine.currentTimelineUri).toBe('a');
      expect(recorder.frames.slice(before)).toMatchObject([
        {cause: 'frame', timelineUri: 'a', position: 1.5, playing: true},
        {cause: 'frame', timelineUri: 'a', position: 2, playing: true},
      ]);

      b.releaseInit();
      await navigating;
    });

    test("given that source then initialises, when the switch runs, then no frame arrives between the old source's deactivation and timelineChange and the next frame has cause 'switch' at the route", async () => {
      // given: the new source seeks slowly and its activation waits
      const {a, b, engine, recorder} = await createNavigationEngine(
        {},
        {holdInit: true, holdSeeks: true}
      );
      b.holdActivations();
      const timelineChange = vi.fn();
      engine.on('timelineChange', timelineChange);
      const navigating = engine.navigate('b-two');
      await settle();
      a.report(1.5);
      manual.flush(1016);
      const before = recorder.frames.length;
      expect(a.deactivate).not.toHaveBeenCalled();

      // when: the source initialises, so the switch deactivates 'a'
      b.releaseInit();
      await settle();
      manual.flush(1033);
      manual.flush(1050);

      // then
      expect(a.deactivate).toHaveBeenCalled();
      expect(timelineChange).not.toHaveBeenCalled();
      expect(recorder.frames).toHaveLength(before);

      // when: the new source reaches the route
      b.releaseSeeks();
      await settle();
      manual.flush(1066);
      manual.flush(1083);

      // then
      expect(timelineChange).toHaveBeenCalledWith('b');
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'switch',
        timelineUri: 'b',
        position: 2,
        jump: true,
        playing: false,
      });

      b.releaseActivations();
      await navigating;
    });

    test("given a navigate() on a playing engine whose new source's activate() does not resolve yet, when frames are flushed, then one 'switch' frame at the route has been delivered before the activation resolves", async () => {
      // given
      const {b, engine, recorder, before} = await createNavigationEngine();
      b.holdActivations();
      let settled = false;

      // when
      const navigating = engine.navigate('b-two').then(() => {
        settled = true;
      });
      await settle();
      manual.flush(1016);
      manual.flush(1033);

      // then
      expect(settled).toBe(false);
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'switch',
        timelineUri: 'b',
        position: 2,
        jump: true,
        playing: false,
      });

      // when
      b.releaseActivations();
      await navigating;
      manual.flush(1050);

      // then
      expect(recorder.frames.slice(before).map(f => f.cause)).toEqual([
        'switch',
        'start',
      ]);
      expect(recorder.frames.at(-1)).toMatchObject({
        timelineUri: 'b',
        playing: true,
      });
    });

    test("given a same-timeline navigate() with play from a paused engine whose activate() does not resolve yet, then the 'seek' frame at the route has been delivered", async () => {
      // given
      const {a, engine, recorder} = await createNavigationEngine();
      engine.pause();
      manual.flush(1016);
      const before = recorder.frames.length;
      a.holdActivations();
      let settled = false;

      // when
      const navigating = engine.navigate('a-five', {play: true}).then(() => {
        settled = true;
      });
      await settle();
      manual.flush(1033);
      manual.flush(1050);

      // then
      expect(settled).toBe(false);
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'seek',
        timelineUri: 'a',
        position: 5,
        jump: true,
        playing: false,
      });

      // when
      a.releaseActivations();
      await navigating;
      manual.flush(1066);

      // then
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'start',
        position: 5,
        playing: true,
      });
    });

    test('given a seek() queued behind a slow transport command, when frames are flushed before its seekStart, then they are delivered', async () => {
      // given
      const {a, b, engine, recorder, before} = await createNavigationEngine(
        {},
        {holdInit: true}
      );
      const seekStart = vi.fn();
      engine.on('seekStart', seekStart);

      // when: the switch waits for the source of 'b', the seek for the switch
      const switching = engine.switchTimeline('b');
      const seeking = engine.seek(5);
      await settle();
      a.report(1.5);
      manual.flush(1016);
      a.report(2);
      manual.flush(1033);

      // then
      expect(seekStart).not.toHaveBeenCalled();
      expect(recorder.frames.slice(before)).toMatchObject([
        {cause: 'frame', timelineUri: 'a', position: 1.5},
        {cause: 'frame', timelineUri: 'a', position: 2},
      ]);

      b.releaseInit();
      await Promise.all([switching, seeking]);
    });

    test("given a playing engine and a same-timeline navigate() that ends an action with an asynchronous end operation, when frames are flushed, then none is delivered until 'seekComplete' and the first one after it has cause 'seek'", async () => {
      // given
      const {action, release} = slowEndingAction('Slow', 0.5, 3);
      const {engine, recorder, before} = await createNavigationEngine({}, {}, [
        action,
      ]);
      const seekComplete = vi.fn();
      engine.on('seekComplete', seekComplete);

      // when
      const navigating = engine.navigate('a-five');
      await settle();
      manual.flush(1016);
      manual.flush(1033);

      // then
      expect(seekComplete).not.toHaveBeenCalled();
      expect(recorder.frames).toHaveLength(before);

      // when
      release();
      await navigating;
      manual.flush(1050);

      // then
      expect(seekComplete).toHaveBeenCalledTimes(1);
      expect(recorder.frames.slice(before)).toMatchObject([
        {cause: 'seek', position: 5, jump: true, playing: true},
      ]);
    });

    describe('after a natural end', () => {
      /**
       * An engine on a clocked source 'a' that ended on its own (the
       * 'complete' frame at its duration of 10 was delivered), with a second
       * timeline 'b' whose source has not finished init().
       */
      async function createEndedEngine() {
        const a = createFrameSource({
          seekable: true,
          framePosition: time => time / 1000,
        });
        const b = createFrameSource({seekable: true, holdInit: true});
        const engine = createTimelinesEngine(
          [
            {uri: 'a', source: a},
            {uri: 'b', source: b},
          ],
          {frameScheduler: manual.scheduler},
          [route('b-two', 'b', 2)]
        );
        await engine.init();
        const recorder = createFrameRecorder();
        engine.onFrame(recorder.handler);
        await engine.start();
        manual.flush(1000);
        a.finish(false);
        manual.flush(1016);
        expect(recorder.frames.at(-1)).toMatchObject({
          cause: 'complete',
          position: 10,
        });
        return {a, b, engine, recorder, before: recorder.frames.length};
      }

      test('given a source that ended naturally, when navigate() waits for a slow source and requestFrame() is called, then the frame shows the duration, not 0', async () => {
        // given
        const {b, engine, recorder, before} = await createEndedEngine();

        // when
        const navigating = engine.navigate('b-two');
        await settle();
        engine.requestFrame();
        manual.flush(1033);

        // then
        const after = recorder.frames.slice(before);
        expect(after).toHaveLength(1);
        expect(after[0]).toMatchObject({
          cause: 'invalidate',
          timelineUri: 'a',
          position: 10,
          playing: false,
        });

        // when: the source initialises and the switch runs
        b.releaseInit();
        await navigating;
        manual.flush(1050);

        // then
        expect(recorder.frames.at(-1)).toMatchObject({
          cause: 'switch',
          timelineUri: 'b',
          position: 2,
        });
      });

      test("given a source that ended naturally, when seek(3) completes, then the 'seek' frame shows 3, not the duration", async () => {
        // given
        const {engine, recorder, before} = await createEndedEngine();

        // when
        await engine.seek(3);
        manual.flush(1033);

        // then
        expect(recorder.frames.slice(before)).toMatchObject([
          {cause: 'seek', timelineUri: 'a', position: 3, playing: false},
        ]);
      });
    });

    describe('a seek superseded after its source moved', () => {
      /**
       * A playing engine on 'a' at 1 whose seek(5) moved the source to 5 and
       * was then found superseded by `navigate(routeName)`, so nothing was
       * reconciled for 5.
       */
      async function createSupersededSeek(
        routeName: string,
        bOptions: IFrameSourceOptions = {}
      ) {
        const context = await createNavigationEngine(
          {holdSeeks: true},
          bOptions
        );
        const {a, engine} = context;
        const seeking = engine.seek(5);
        const navigating = engine.navigate(routeName);
        // handled here; the tests await or assert it later
        navigating.catch(() => {});
        a.releaseSeeks();
        await seeking;
        expect(a.getPosition()).toBe(5);
        return {...context, navigating};
      }

      test('given a seek superseded after its source moved, by a navigation that waits for a slow source, when frames are flushed, then none shows the uncommitted position', async () => {
        // given
        const {b, engine, recorder, before, navigating} =
          await createSupersededSeek('b-two', {holdInit: true});
        await settle();

        // when
        manual.flush(1016);
        engine.requestFrame();
        manual.flush(1033);

        // then
        expect(engine.position).toBe(5);
        expect(recorder.frames).toHaveLength(before);

        // when: the source initialises and the switch commits its position
        b.releaseInit();
        await navigating;
        manual.flush(1050);
        manual.flush(1066);

        // then
        const after = recorder.frames.slice(before);
        expect(after.length).toBeGreaterThan(0);
        expect(after.every(f => f.timelineUri === 'b')).toBe(true);
        expect(after[0]).toMatchObject({position: 2, jump: true});
      });

      test('given that superseding navigation rejects, when it has settled, then frames are delivered again', async () => {
        // given
        const {a, b, recorder, before, navigating} = await createSupersededSeek(
          'b-two',
          {holdInit: true}
        );
        await settle();
        manual.flush(1016);
        expect(recorder.frames).toHaveLength(before);

        // when
        b.rejectInit(new Error('load failed'));
        await expect(navigating).rejects.toThrow('load failed');
        a.report(5.5);
        manual.flush(1033);
        a.report(6);
        manual.flush(1050);

        // then
        expect(recorder.frames.slice(before)).toMatchObject([
          {cause: 'frame', timelineUri: 'a', position: 5.5, playing: true},
          {cause: 'frame', timelineUri: 'a', position: 6, playing: true},
        ]);
      });

      test('given that superseding navigation names a route beyond the duration, when it has rejected, then frames are delivered again', async () => {
        // given
        const {a, recorder, before, navigating} =
          await createSupersededSeek('b-far');

        // when
        await expect(navigating).rejects.toThrow(
          'beyond the timeline duration'
        );
        a.report(5.5);
        manual.flush(1016);

        // then
        expect(recorder.frames.slice(before)).toMatchObject([
          {cause: 'frame', timelineUri: 'a', position: 5.5},
        ]);
      });

      test("given a paused engine and a frame requested during that hold, when the superseding navigation rejects, then the 'invalidate' frame is delivered without another request", async () => {
        // given
        const context = await createNavigationEngine(
          {holdSeeks: true},
          {holdInit: true}
        );
        const {a, b, engine, recorder} = context;
        engine.pause();
        manual.flush(1016);
        const before = recorder.frames.length;
        const seeking = engine.seek(5);
        const navigating = engine.navigate('b-two');
        navigating.catch(() => {});
        a.releaseSeeks();
        await seeking;
        await settle();
        engine.requestFrame();
        manual.flush(1033);
        expect(recorder.frames).toHaveLength(before);
        expect(manual.pending()).toBe(0);

        // when
        b.rejectInit(new Error('load failed'));
        await expect(navigating).rejects.toThrow('load failed');
        manual.flush(1050);

        // then
        expect(recorder.frames.slice(before)).toMatchObject([
          {cause: 'invalidate', timelineUri: 'a', playing: false},
        ]);
        expect(manual.pending()).toBe(0);
      });
    });

    describe('destroy during a hold', () => {
      type TNavigationContext = Awaited<
        ReturnType<typeof createNavigationEngine>
      >;

      interface IHoldScenario {
        name: string;
        a?: IFrameSourceOptions;
        b?: IFrameSourceOptions;
        /** Starts the commands that leave the engine holding frames */
        hold(context: TNavigationContext): Promise<unknown>[];
      }

      const scenarios: IHoldScenario[] = [
        {
          name: 'a seek whose source has not reached the target',
          a: {holdSeeks: true},
          hold: ({engine}) => [engine.seek(5)],
        },
        {
          name: 'a navigation whose switch waits for the new source to seek',
          b: {holdSeeks: true},
          hold: ({engine}) => [engine.navigate('b-two')],
        },
        {
          name: 'a seek superseded after its source moved, by a navigation that waits for a slow source',
          a: {holdSeeks: true},
          b: {holdInit: true},
          hold: ({a, engine}) => {
            const commands = [engine.seek(5), engine.navigate('b-two')];
            a.releaseSeeks();
            return commands;
          },
        },
      ];

      test.each(scenarios)(
        'given destroy() during $name, when the commands settle and frames are flushed, then no handler runs afterwards',
        async scenario => {
          // given
          const context = await createNavigationEngine(scenario.a, scenario.b);
          const {a, b, engine, recorder, before} = context;
          const commands = scenario
            .hold(context)
            .map(command => command.catch(() => {}));
          await settle();
          engine.requestFrame();
          manual.flush(1016);
          expect(recorder.frames).toHaveLength(before);

          // when
          await engine.destroy();
          a.releaseSeeks();
          b.releaseSeeks();
          b.releaseInit();
          await Promise.all(commands);
          await settle();
          manual.flush(1033);
          engine.requestFrame();
          manual.flush(1050);

          // then
          expect(recorder.frames).toHaveLength(before);
          expect(manual.pending()).toBe(0);
        }
      );
    });
  });

  describe('loop and natural end', () => {
    /**
     * A clocked source (like RafPositionSource) whose frame position runs on
     * from the last tick, unclamped. `tick` reports a position and anchors
     * the frame position to it.
     */
    function createClockedSource(duration: number, latch?: number) {
      const anchor = {position: 0, time: 1000};
      const source = createFrameSource({
        duration,
        latch,
        framePosition: time => anchor.position + (time - anchor.time) / 1000,
      });
      const tick = (position: number, time: number) => {
        anchor.position = position;
        anchor.time = time;
        source.report(position);
      };
      return {source, anchor, tick};
    }

    /** A playing engine near the end, with a subscriber */
    async function createEndingEngine(duration = 10, latch?: number) {
      const clocked = createClockedSource(duration, latch);
      const engine = createEngine(clocked.source, {
        frameScheduler: manual.scheduler,
      });
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      clocked.tick(duration - 0.1, 1000);
      await engine.start();
      manual.flush(1000);
      manual.flush(1050);
      return {...clocked, engine, recorder};
    }

    test("given a looping clocked source that reports duration, 0, 'end' and 'start' in one tick, when the next frame is flushed, then its cause is 'loop', jump is true and the position is near 0", async () => {
      // given
      const {source, anchor, recorder} = await createEndingEngine();

      // when
      source.finish(true);
      anchor.position = 0;
      anchor.time = 1100;
      manual.flush(1116);

      // then
      const frame = recorder.frames.at(-1);
      expect(frame).toMatchObject({
        cause: 'loop',
        jump: true,
        playing: true,
        deltaTime: 0,
        positionDelta: 0,
      });
      expect(frame?.position).toBeCloseTo(0.016, 10);
      expect(manual.pending()).toBe(1);
    });

    test('given a frame computed in the same rAF before the wrap tick, then its position is at most the duration', async () => {
      // given
      const {recorder} = await createEndingEngine();

      // when (the wrap tick of this display frame has not run yet)
      manual.flush(1116);

      // then
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'frame',
        position: 10,
      });
    });

    test("given a non-looping clocked source that emits 'end' and deactivates, when the next frame is flushed, then its cause is 'complete', playing is false, the position equals the duration, engine.position is 0 and no further frame is requested", async () => {
      // given
      const {source, engine, recorder} = await createEndingEngine();
      const before = recorder.frames.length;

      // when
      source.finish(false);
      manual.flush(1066);
      manual.flush(1083);

      // then
      const after = recorder.frames.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        cause: 'complete',
        playing: false,
        position: 10,
        duration: 10,
        jump: false,
      });
      expect(engine.position).toBe(0);
      expect(manual.pending()).toBe(0);
    });

    test("given a looping timeline that wrapped, when pause() is called at 12.3, then the 'pause' frame reports 12.3", async () => {
      // given
      const {source, anchor, tick, engine, recorder} = await createEndingEngine(
        20,
        12.3
      );
      source.finish(true);
      anchor.position = 0;
      anchor.time = 1100;
      manual.flush(1116);
      tick(12.2, 13300);
      manual.flush(13316);

      // when
      engine.pause();
      manual.flush(13333);

      // then
      expect(engine.position).toBe(12.3);
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'pause',
        position: 12.3,
        playing: false,
      });
    });

    test("given a keyboard-like source without getFramePosition that emits 'end' and stays active, then the next frame has cause 'frame' and playing true", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      source.report(2);
      manual.flush(1000);

      // when (End, then Home)
      source.report(10);
      source.emitBoundary('end');
      manual.flush(1016);
      source.report(0);
      source.emitBoundary('start');
      manual.flush(1033);

      // then
      expect(recorder.frames.slice(-2)).toMatchObject([
        {cause: 'frame', playing: true, position: 10, positionDelta: 8},
        {cause: 'frame', playing: true, position: 0, positionDelta: -10},
      ]);
      expect(manual.pending()).toBe(1);
    });

    test("given a 'complete' frame, when start() is called, then the next frame has cause 'start' at the activated position", async () => {
      // given
      const {source, anchor, engine, recorder} = await createEndingEngine();
      source.finish(false);
      manual.flush(1066);
      anchor.position = 0;
      anchor.time = 2000;

      // when
      await engine.start();
      manual.flush(2000);

      // then
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'start',
        position: 0,
        playing: true,
      });
      expect(engine.position).toBe(0);
    });

    test("given a 'complete' frame, when stop() is called, then the 'stop' frame reports 0", async () => {
      // given
      const {source, engine, recorder} = await createEndingEngine();
      source.finish(false);
      manual.flush(1066);

      // when
      await engine.stop();
      manual.flush(1083);

      // then
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'stop',
        position: 0,
        playing: false,
      });
    });

    test("given a 'complete' frame, when requestFrame() is called, then the 'invalidate' frame still shows the duration", async () => {
      // given
      const {source, engine, recorder} = await createEndingEngine();
      source.finish(false);
      manual.flush(1066);

      // when
      engine.requestFrame();
      manual.flush(1083);

      // then
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'invalidate',
        position: 10,
        playing: false,
      });
    });

    test("given a clocked source whose 'end' listener paused it, when the source emits 'start', then the next frame has cause 'pause', not 'loop'", async () => {
      // given
      const {source, engine, recorder} = await createEndingEngine();
      engine.on('timelineComplete', () => engine.pause());

      // when (RafPositionSource emits 'start' even after a pause in 'end')
      source.report(10);
      source.emitBoundary('end');
      source.emitBoundary('start');
      manual.flush(1066);

      // then
      expect(recorder.frames.at(-1)).toMatchObject({
        cause: 'pause',
        playing: false,
      });
    });
  });

  describe('progress', () => {
    /** A timeline action without operations */
    function timelineAction(name: string, start: number, end: number) {
      return new TimelineAction(
        name,
        [],
        [],
        {start, end},
        new Eventbus(),
        createMockServices()
      );
    }

    /**
     * A handler that records, per delivered frame, its cause and the
     * progress of every given name (progress reads the live frame, so it is
     * read inside the handler).
     */
    function recordProgress(names: string[]) {
      const frames: Array<{
        cause: string;
        progress: Array<number | undefined>;
      }> = [];
      return {
        frames,
        handler: (frame: IFrameInfo) => {
          frames.push({
            cause: frame.cause,
            progress: names.map(name => frame.progress(name)),
          });
        },
      };
    }

    test("given action 'Reveal' [2,6] on the current timeline, when a frame at position 4 is delivered, then frame.progress('Reveal') is 0.5", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler}, [
        timelineAction('Reveal', 2, 6),
      ]);
      await engine.init();
      const recorder = recordProgress(['Reveal']);
      engine.onFrame(recorder.handler);
      await engine.start();

      // when
      source.report(4);
      manual.flush(1000);

      // then
      expect(recorder.frames.at(-1)?.progress).toEqual([0.5]);
    });

    test('given action [2,4] and a frame at exactly 4 (the action has already ended), then progress is 1', async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler}, [
        timelineAction('Reveal', 2, 4),
      ]);
      await engine.init();
      const recorder = recordProgress(['Reveal']);
      engine.onFrame(recorder.handler);
      await engine.start();

      // when
      source.report(4);
      manual.flush(1000);

      // then
      expect(recorder.frames.at(-1)?.progress).toEqual([1]);
    });

    test("given two actions named 'Pulse' at [1,2] and [5,6], when frames at 0.5, 3 and 5.5 are delivered, then progress is 0, 1 and 0.5", async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler}, [
        timelineAction('Pulse', 5, 6),
        timelineAction('Pulse', 1, 2),
      ]);
      await engine.init();
      const recorder = recordProgress(['Pulse']);
      engine.onFrame(recorder.handler);
      await engine.start();

      // when
      source.report(0.5);
      manual.flush(1000);
      source.report(3);
      manual.flush(1016);
      source.report(5.5);
      manual.flush(1033);

      // then
      expect(recorder.frames.map(frame => frame.progress[0])).toEqual([
        0, 1, 0.5,
      ]);
    });

    test("given 'Intro' exists only on timeline 'b' and the engine is on 'a', then frame.progress('Intro') is undefined and nothing is logged", async () => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const a = createFrameSource();
      const b = createFrameSource();
      const engine = createTimelinesEngine(
        [
          {uri: 'a', source: a, actions: [timelineAction('Main', 0, 5)]},
          {uri: 'b', source: b, actions: [timelineAction('Intro', 0, 5)]},
        ],
        {frameScheduler: manual.scheduler}
      );
      await engine.init();
      a.report(2);
      const recorder = recordProgress(['Intro', 'Main']);

      // when
      engine.onFrame(recorder.handler);
      manual.flush(1000);

      // then
      expect(recorder.frames).toEqual([
        {cause: 'subscribe', progress: [undefined, 0.4]},
      ]);
      expect(warn).not.toHaveBeenCalled();
    });

    test("given a switch to timeline 'b' at 1 followed by pause(), when the next frame is delivered, then names resolve on 'b'", async () => {
      // given
      const a = createFrameSource();
      const b = createFrameSource({seekable: true});
      const engine = createTimelinesEngine(
        [
          {uri: 'a', source: a, actions: [timelineAction('Main', 0, 5)]},
          {uri: 'b', source: b, actions: [timelineAction('Intro', 0, 4)]},
        ],
        {frameScheduler: manual.scheduler}
      );
      await engine.init();
      const recorder = recordProgress(['Intro', 'Main']);
      engine.onFrame(recorder.handler);
      manual.flush(1000);

      // when
      await engine.switchTimeline('b', 1);
      engine.pause();
      manual.flush(1016);

      // then
      expect(recorder.frames.at(-1)).toEqual({
        cause: 'pause',
        progress: [0.25, undefined],
      });
    });

    test('given a name on no timeline, when progress is asked twice, then it is undefined and console.warn is called once with a suggestion', async () => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler}, [
        timelineAction('Reveal', 2, 6),
      ]);
      await engine.init();
      const recorder = recordProgress(['Reveel', 'Reveel']);

      // when
      engine.onFrame(recorder.handler);
      manual.flush(1000);
      engine.requestFrame();
      manual.flush(1016);

      // then
      expect(recorder.frames.map(frame => frame.progress)).toEqual([
        [undefined, undefined],
        [undefined, undefined],
      ]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("'Reveel'");
      expect(warn.mock.calls[0][0]).toContain("Did you mean 'Reveal'?");
    });

    test("given a paused engine at 3.5, when seek(2.5) completes for action [2,4], then the 'seek' frame reports 0.25", async () => {
      // given
      const source = createFrameSource({seekable: true});
      const engine = createEngine(source, {frameScheduler: manual.scheduler}, [
        timelineAction('Reveal', 2, 4),
      ]);
      await engine.init();
      await engine.start();
      source.report(3.5);
      engine.pause();
      const recorder = recordProgress(['Reveal']);
      engine.onFrame(recorder.handler);
      manual.flush(1000);

      // when
      await engine.seek(2.5);
      manual.flush(1016);

      // then
      expect(recorder.frames).toEqual([
        {cause: 'subscribe', progress: [0.75]},
        {cause: 'seek', progress: [0.25]},
      ]);
    });
  });

  describe('destroy', () => {
    test('given a pending frame, when destroy() is called, then the frame is cancelled and no handler runs again', async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {frameScheduler: manual.scheduler});
      await engine.init();
      const handler = vi.fn();
      engine.onFrame(handler);
      await engine.start();
      manual.flush(1000);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(manual.pending()).toBe(1);

      // when
      const destroying = engine.destroy();
      expect(manual.pending()).toBe(0);
      expect(manual.cancelled).toHaveLength(1);
      await destroying;
      manual.flush(1016);
      engine.requestFrame();
      manual.flush(1033);

      // then
      expect(handler).toHaveBeenCalledTimes(1);
      expect(manual.pending()).toBe(0);
    });

    test('given a destroyed engine, when onFrame is called, then it returns a function and the handler is never called', async () => {
      // given
      const requestFrame = vi.spyOn(manual.scheduler, 'requestFrame');
      const engine = createEngine(createFrameSource(), {
        frameScheduler: manual.scheduler,
      });
      await engine.init();
      await engine.destroy();
      const handler = vi.fn();

      // when
      const remove = engine.onFrame(handler);
      manual.flush(1000);

      // then
      expect(remove).toBeTypeOf('function');
      expect(() => remove()).not.toThrow();
      expect(handler).not.toHaveBeenCalled();
      expect(requestFrame).not.toHaveBeenCalled();
    });
  });

  describe('options', () => {
    test.each([
      0,
      -0.1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '0.1' as unknown as number,
    ])(
      'given maxFrameDelta %s, when the engine is constructed, then it throws naming options.maxFrameDelta',
      maxFrameDelta => {
        expect(() =>
          createEngine(createFrameSource(), {maxFrameDelta})
        ).toThrow(/options\.maxFrameDelta/);
      }
    );

    test('given maxFrameDelta 0.05, when 80 ms pass between two frames, then the frame has cause gap', async () => {
      // given
      const source = createFrameSource();
      const engine = createEngine(source, {
        frameScheduler: manual.scheduler,
        maxFrameDelta: 0.05,
      });
      await engine.init();
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      await engine.start();
      manual.flush(1000);

      // when
      manual.flush(1080);

      // then
      expect(recorder.frames.map(f => f.cause)).toEqual(['start', 'gap']);
    });

    test('given no frameScheduler, when an engine is constructed and plays without subscribers, then requestAnimationFrame is never touched', async () => {
      // given
      const raf = vi.fn(() => 1);
      vi.stubGlobal('requestAnimationFrame', raf);
      const source = createFrameSource();

      // when
      const engine = createEngine(source);
      await engine.init();
      await engine.start();

      // then
      expect(raf).not.toHaveBeenCalled();
    });

    test('given no frameScheduler, when a handler subscribes, then the global requestAnimationFrame schedules the frame and cancelAnimationFrame cancels it', async () => {
      // given
      const callbacks: Array<(time: number) => void> = [];
      const raf = vi.fn((callback: (time: number) => void) => {
        callbacks.push(callback);
        return callbacks.length;
      });
      const caf = vi.fn();
      vi.stubGlobal('requestAnimationFrame', raf);
      vi.stubGlobal('cancelAnimationFrame', caf);
      const engine = createEngine(createFrameSource());
      await engine.init();
      const handler = vi.fn();

      // when
      const remove = engine.onFrame(handler);
      callbacks[0](1000);
      engine.requestFrame();
      remove();

      // then
      expect(raf).toHaveBeenCalledTimes(2);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler.mock.calls[0][0]).toMatchObject({cause: 'subscribe'});
      expect(caf).toHaveBeenCalledWith(2);
    });
  });
});
