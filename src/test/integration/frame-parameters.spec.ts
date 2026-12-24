import {ConfigurationFactory} from '@configuration/api/index.ts';
import type {IEngineConfiguration} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {
  createFrameRecorder,
  createManualFrameScheduler,
  type IManualFrameScheduler,
} from '@test/fixtures/frame-scheduler-factory.ts';
import {RafPositionSource} from '@timelineproviders/position-sources/raf-position-source.ts';
import type {ParameterRegistry} from '@util/parameter-registry.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineServices} from '@/engine-services.ts';
import {BaseController} from '@/index.ts';
import type {
  IEngineFactoryResult,
  IFrameScheduler,
  TParameterValue,
} from '@/types.ts';

/**
 * Declarative frame parameters end to end: a factory-built engine (real
 * EngineFactory, EligiusResourceImporter, ConfigurationResolver and
 * RafPositionSource) runs `animateParameter` against a host controller that
 * registers itself as a parameter target.
 *
 * Ticks come from the real `animationInterval`, driven by fake timers, a
 * mocked `performance.now` and a `requestAnimationFrame` stub that runs the
 * frame at once. Display frames come from the manual frame scheduler passed
 * as `engineOptions.frameScheduler`, so every frame runs when the test
 * flushes it, at the current fake time.
 */

const TICK = 100;
const TARGET = 'scene';
const PARAMETER = 'zoom';

interface ISceneControllerData {
  target: string;
}

/** Every value the host target received, in order. */
let writes: number[] = [];

/**
 * A host controller: registers itself as a parameter target under the name
 * its operation data gives.
 */
class SceneController extends BaseController<ISceneControllerData> {
  name = 'SceneController';

  init(operationData: ISceneControllerData): void {
    this.operationData = operationData;
  }

  attach(eventbus: IEventbus, services: IEngineServices): void {
    this.beginAttach(eventbus);
    this.addParameterTarget(services, this.operationData!.target, {
      parameterNames: [PARAMETER],
      setParameter: (_name: string, value: TParameterValue) => {
        writes.push(value as number);
      },
    });
  }
}

interface IRampOptions {
  /** Duration of the main timeline in seconds. */
  duration: number;
  loop: boolean;
  start: number;
  end: number;
  from: number;
  to: number;
  /**
   * Adds a timeline action `Scene` over the whole timeline whose end
   * operations remove the SceneController, so `stop()` unregisters the
   * parameter target.
   */
  removeSceneOnStop?: boolean;
}

/**
 * Two animation timelines on RafPositionSource: `main` with one timeline
 * action `Ramp` that animates the scene's zoom, and an empty `other`.
 */
function createConfiguration(ramp: IRampOptions) {
  const factory = new ConfigurationFactory();
  factory
    .init('en-US')
    .setContainerSelector('#frame-parameters-root')
    .setLayoutTemplate('<div id="stage"></div>')
    .addTimeline('main', 'animation', ramp.duration, ramp.loop, '#stage')
    .addTimeline('other', 'animation', 10, false, '#stage')
    .editTimelineProviderSettings()
    .addProvider('animation')
    .setPositionSourceByName('RafPositionSource', {tickInterval: TICK})
    .setContainer('#stage');

  factory
    .createInitAction('AttachScene')
    .addStartOperation('selectElement', {selector: '#stage'})
    .addStartOperation('getControllerInstance', {
      // The operation data type only lists the built-in controller names
      systemName: 'SceneController' as any,
    })
    .addStartOperation('addControllerToElement', {target: TARGET} as any);

  factory
    .createTimelineAction('main', 'Ramp')
    .addDuration(ramp.start, ramp.end)
    .addStartOperation('animateParameter', {
      target: TARGET,
      parameter: PARAMETER,
      from: ramp.from,
      to: ramp.to,
    });

  if (ramp.removeSceneOnStop) {
    factory
      .createTimelineAction('main', 'Scene')
      .addDuration(0, ramp.duration)
      .addEndOperation('selectElement', {selector: '#stage'})
      .addEndOperation('removeControllerFromElement', {
        controllerName: 'SceneController',
      });
  }

  return factory.getConfiguration();
}

/** The [2,6) ramp from 0 to 8: the value at position p is 2 * (p - 2). */
const RAMP: IRampOptions = {
  duration: 10,
  loop: false,
  start: 2,
  end: 6,
  from: 0,
  to: 8,
};

function rampValue(position: number): number {
  return 2 * (position - 2);
}

/** Lets the promise chains of dispatched actions finish. */
async function settle() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

describe('Declarative frame parameters (integration)', () => {
  let now: number;
  let manual: IManualFrameScheduler;
  /** Every frame callback the engine requested, also those cancelled. */
  let requested: Array<(time: number) => void>;
  let engineFactory: EngineFactory | undefined;
  let result: IEngineFactoryResult | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    now = 10_000; // the page has been open for 10 s
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // animationInterval anchors to document.timeline when there is one
    Object.defineProperty(document, 'timeline', {
      value: undefined,
      configurable: true,
    });
    // ticks only: the frame scheduler below delivers the display frames
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        callback(now);
        return 1;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    writes = [];
    manual = createManualFrameScheduler();
    requested = [];
    engineFactory = undefined;
    result = undefined;
    $('<div id="frame-parameters-root"></div>').appendTo(document.body);
  });

  afterEach(async () => {
    if (result) {
      await result.destroy().catch(() => {});
    }
    engineFactory?.destroy();
    $('#frame-parameters-root').remove();
    Reflect.deleteProperty(document, 'timeline');
    vi.useRealTimers();
  });

  async function createEngine(
    ramp: IRampOptions = RAMP,
    configure?: (configuration: IEngineConfiguration) => void
  ) {
    const frameScheduler: IFrameScheduler = {
      requestFrame(callback) {
        requested.push(callback);
        return manual.scheduler.requestFrame(callback);
      },
      cancelFrame(handle) {
        manual.scheduler.cancelFrame(handle);
      },
    };
    engineFactory = new EngineFactory(
      new EligiusResourceImporter({controllers: {SceneController}}),
      window,
      {engineOptions: {frameScheduler}}
    );
    const configuration = createConfiguration(ramp);
    configure?.(configuration);
    result = engineFactory.createEngine(configuration);
    await result.engine.init();
    return result;
  }

  function registry(): ParameterRegistry {
    return result!.services.getParameterRegistry() as ParameterRegistry;
  }

  /** Advances the fake clock; ticks that fall due run, then their actions. */
  async function advance(ms: number) {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
    await settle();
  }

  /** Advances whole ticks, one at a time. */
  async function advanceTicks(count: number) {
    for (let i = 0; i < count; i++) {
      await advance(TICK);
    }
  }

  /**
   * Runs the pending display frame at the current time.
   *
   * @returns The values written during that frame
   */
  function flushFrame(): number[] {
    const before = writes.length;
    manual.flush(now);
    return writes.slice(before);
  }

  test('given animateParameter in an action [2,6) and a playing engine, when frames are flushed between ticks, then the target receives strictly increasing values between ticks', async () => {
    // given
    const {engine} = await createEngine();
    await engine.start();
    await advanceTicks(20); // the Ramp starts at 2.0 and binds
    expect(registry().bindingCount).toBe(1);

    // when: five frames per tick, for one second
    const samples: Array<{tickPosition: number; values: number[]}> = [];
    samples.push({tickPosition: engine.position, values: flushFrame()});
    for (let i = 0; i < 50; i++) {
      await advance(TICK / 5);
      samples.push({tickPosition: engine.position, values: flushFrame()});
    }

    // then: every frame wrote once, and the values rise between ticks too
    expect(samples.every(sample => sample.values.length === 1)).toBe(true);
    const values = samples.map(sample => sample.values[0]);
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThan(values[i - 1]);
    }
    expect(values[0]).toBe(rampValue(2));
    expect(values.at(-1)).toBeCloseTo(rampValue(3), 9);
    // frames between two ticks (same engine position) still moved on
    const betweenTicks = samples.filter(
      sample => Math.abs(sample.tickPosition - 2.5) < 1e-9
    );
    expect(betweenTicks).toHaveLength(5);
    expect(betweenTicks.map(sample => sample.values[0])).toEqual([
      expect.closeTo(rampValue(2.5), 9),
      expect.closeTo(rampValue(2.52), 9),
      expect.closeTo(rampValue(2.54), 9),
      expect.closeTo(rampValue(2.56), 9),
      expect.closeTo(rampValue(2.58), 9),
    ]);
  });

  test('given a looping 0.5 s timeline with an action [0,0.5) that animates a parameter, when it loops 1000 times with a frame after each wrap, then the registry holds at most one binding and no wrap frame writes the to value', async () => {
    // given
    const {engine} = await createEngine({
      duration: 0.5,
      loop: true,
      start: 0,
      end: 0.5,
      from: 0,
      to: 1,
    });
    await engine.start();
    await settle();
    flushFrame();
    const bind = vi.spyOn(registry(), 'bind');

    // when
    const wrapWrites: number[][] = [];
    let maxBindings = registry().bindingCount;
    for (let wrap = 0; wrap < 1000; wrap++) {
      for (let tick = 0; tick < 4; tick++) {
        await advance(TICK);
        flushFrame();
      }
      await advance(TICK); // the wrap tick
      wrapWrites.push(flushFrame());
      maxBindings = Math.max(maxBindings, registry().bindingCount);
    }

    // then: every wrap restarted the Ramp, which bound again
    expect(bind).toHaveBeenCalledTimes(1000);
    expect(maxBindings).toBe(1);
    expect(registry().bindingCount).toBeLessThanOrEqual(1);
    expect(wrapWrites).toHaveLength(1000);
    // every wrap frame shows the start of the ramp, never its end
    expect(wrapWrites.every(values => values.length === 1)).toBe(true);
    expect(wrapWrites.flat().every(value => value === 0)).toBe(true);
    expect(writes).not.toContain(1);
  }, 60_000);

  test('given a paused engine at 3, when seek(5) and then seek(2.5) run, then the target ends at the value for 2.5 and the registry holds one binding', async () => {
    // given
    const {engine} = await createEngine();
    await engine.start();
    await advanceTicks(30);
    flushFrame();
    engine.pause();
    await settle();
    flushFrame();
    expect(engine.position).toBe(3);
    expect(writes.at(-1)).toBeCloseTo(rampValue(3), 9);

    // when
    await engine.seek(5);
    await settle();
    const afterFirstSeek = flushFrame();
    await engine.seek(2.5);
    await settle();
    flushFrame();

    // then
    expect(afterFirstSeek.at(-1)).toBeCloseTo(rampValue(5), 9);
    expect(engine.position).toBe(2.5);
    expect(writes.at(-1)).toBeCloseTo(rampValue(2.5), 9);
    expect(registry().bindingCount).toBe(1);
  });

  test('given switchTimeline to another timeline, when the next frame arrives, then nothing is written for the old timeline binding', async () => {
    // given
    const {engine} = await createEngine();
    const recorder = createFrameRecorder();
    engine.onFrame(recorder.handler);
    await engine.start();
    await advanceTicks(30);
    flushFrame();
    expect(writes.at(-1)).toBeCloseTo(rampValue(3), 9);
    expect(registry().bindingCount).toBe(1);
    const writeCount = writes.length;
    const frameCount = recorder.frames.length;

    // when
    await engine.switchTimeline('other');
    await settle();
    flushFrame();
    for (let i = 0; i < 5; i++) {
      await advance(TICK / 5);
      flushFrame();
    }

    // then: the first frame after the switch is a jump on 'other' (its
    // 'switch' cause coalesced with the 'start' of the new source, the last
    // transport cause wins), and so are all the frames after it
    expect(engine.currentTimelineUri).toBe('other');
    const after = recorder.frames.slice(frameCount);
    expect(after).toHaveLength(6);
    expect(after[0]).toMatchObject({timelineUri: 'other', jump: true});
    expect(after.every(frame => frame.timelineUri === 'other')).toBe(true);
    expect(writes).toHaveLength(writeCount);
    expect(registry().bindingCount).toBe(0);
  });

  test('given an animateParameter binding on the old timeline, when a navigation waits for a slow source, then the target keeps receiving new values', async () => {
    // given: a route on 'other', whose source only initialises when released
    const {engine} = await createEngine(RAMP, configuration => {
      configuration.routes = [
        {name: 'elsewhere', timelineUri: 'other', position: 0},
      ];
    });
    let releaseInit = () => {};
    const initGate = new Promise<void>(resolve => {
      releaseInit = resolve;
    });
    const originalInit = RafPositionSource.prototype.init;
    const init = vi
      .spyOn(RafPositionSource.prototype, 'init')
      .mockImplementation(async function (this: RafPositionSource) {
        await initGate;
        return originalInit.call(this);
      });
    await engine.start();
    await advanceTicks(30);
    flushFrame();
    expect(writes.at(-1)).toBeCloseTo(rampValue(3), 9);
    expect(registry().bindingCount).toBe(1);

    // when: the navigation waits for the source of 'other'
    const navigating = engine.navigate('elsewhere');
    await settle();
    expect(init).toHaveBeenCalledTimes(1);
    const values: number[][] = [];
    for (let i = 0; i < 10; i++) {
      await advance(TICK / 5);
      values.push(flushFrame());
    }

    // then: 'main' plays on and every frame writes the value at its position
    expect(engine.currentTimelineUri).toBe('main');
    expect(values.every(written => written.length === 1)).toBe(true);
    const ramp = values.flat();
    for (let i = 1; i < ramp.length; i++) {
      expect(ramp[i]).toBeGreaterThan(ramp[i - 1]);
    }
    expect(ramp[0]).toBeCloseTo(rampValue(3.02), 9);
    expect(ramp.at(-1)).toBeCloseTo(rampValue(3.2), 9);

    // when: the source initialises and the navigation switches
    const writeCount = writes.length;
    releaseInit();
    await navigating;
    await settle();
    flushFrame();
    await advance(TICK / 5);
    flushFrame();

    // then: nothing more is written for the binding of the old timeline
    expect(engine.currentTimelineUri).toBe('other');
    expect(writes).toHaveLength(writeCount);
    expect(registry().bindingCount).toBe(0);
  });

  test("given pause(), then the 'pause' frame writes the value for engine.position", async () => {
    // given
    const {engine} = await createEngine();
    const recorder = createFrameRecorder();
    engine.onFrame(recorder.handler);
    await engine.start();
    await advanceTicks(30);
    await advance(TICK / 5);
    flushFrame(); // at 3.02
    await advance(TICK / 5); // 3.04, between ticks; no frame yet

    // when
    engine.pause();
    const written = flushFrame();

    // then: the exact paused position, not the last tick
    expect(engine.position).toBeCloseTo(3.04, 9);
    expect(recorder.frames.at(-1)).toMatchObject({
      cause: 'pause',
      playing: false,
    });
    expect(written).toEqual([expect.closeTo(rampValue(engine.position), 9)]);
  });

  test('given a ramp that ended through a seek and a stop() whose end operations remove the target controller before the next frame, when that frame arrives, then nothing is written or warned and no binding is left', async () => {
    // given
    const warn = vi.spyOn(console, 'warn');
    const {engine} = await createEngine({...RAMP, removeSceneOnStop: true});
    await engine.start();
    await advanceTicks(30);
    flushFrame();
    engine.pause();
    await settle();
    flushFrame();
    expect(registry().bindingCount).toBe(1);
    expect(registry().find(TARGET)).toBeDefined();
    const writeCount = writes.length;

    // when: seek past the ramp (releases its binding), then stop before
    // the frame that would write the release value
    await engine.seek(7);
    await settle();
    await engine.stop();
    await settle();
    expect(registry().find(TARGET)).toBeUndefined();
    flushFrame();

    // then
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('registered yet')
    );
    expect(writes).toHaveLength(writeCount);
    expect(registry().bindingCount).toBe(0);
  });

  describe('setParameter in an action next to the ramp', () => {
    /** Adds a timeline action that sets the ramp's parameter when it starts. */
    function addFixedValue(
      configuration: IEngineConfiguration,
      start: number,
      end: number,
      value: number
    ) {
      new ConfigurationFactory(configuration)
        .createTimelineAction('main', `Fixed${value}`)
        .addDuration(start, end)
        .addStartOperation('setParameter', {
          target: TARGET,
          parameter: PARAMETER,
          value,
        });
    }

    test('given a ramp [2,6) and a setParameter from 6 on, when the engine plays through 6, then the set value stays', async () => {
      // given
      const {engine} = await createEngine(RAMP, configuration =>
        addFixedValue(configuration, 6, RAMP.duration, 99)
      );
      await engine.start();
      await advanceTicks(59);
      flushFrame();
      expect(writes.at(-1)).toBeCloseTo(rampValue(5.9), 9);

      // when: the tick at 6 ends the ramp; its frame comes a little later
      await advance(TICK);
      expect(writes.at(-1)).toBe(99);
      await advance(TICK / 5);
      flushFrame();
      await advanceTicks(3);
      flushFrame();

      // then
      expect(writes.at(-1)).toBe(99);
      expect(registry().bindingCount).toBe(0);
    });

    test('given a paused engine inside the ramp, when it seeks forwards into the setParameter action, then the set value stays', async () => {
      const {engine} = await createEngine(RAMP, configuration =>
        addFixedValue(configuration, 6, RAMP.duration, 99)
      );
      await engine.seek(4);
      await settle();
      flushFrame();
      expect(writes.at(-1)).toBeCloseTo(rampValue(4), 9);

      await engine.seek(7);
      await settle();
      flushFrame();

      expect(writes.at(-1)).toBe(99);
      expect(registry().bindingCount).toBe(0);
    });

    test('given a paused engine inside the ramp, when it seeks backwards into an earlier setParameter action, then the set value stays', async () => {
      const {engine} = await createEngine(RAMP, configuration =>
        addFixedValue(configuration, 0, 2, 55)
      );
      await engine.seek(4);
      await settle();
      flushFrame();
      expect(writes.at(-1)).toBeCloseTo(rampValue(4), 9);

      await engine.seek(1);
      await settle();
      flushFrame();

      expect(writes.at(-1)).toBe(55);
      expect(registry().bindingCount).toBe(0);
    });

    test('given a ramp that nothing follows, when the engine plays past its end, then the final value is written', async () => {
      const {engine} = await createEngine();
      await engine.start();
      await advanceTicks(59);
      flushFrame();
      await advance(TICK);
      await advance(TICK / 5);
      flushFrame();

      expect(writes.at(-1)).toBe(RAMP.to);
      expect(registry().bindingCount).toBe(0);
    });
  });

  test('given destroy(), then later frame callbacks write nothing', async () => {
    // given
    const {engine} = await createEngine();
    await engine.start();
    await advanceTicks(30);
    flushFrame();
    await advance(TICK / 5);
    expect(writes.length).toBeGreaterThan(0);
    expect(manual.pending()).toBe(1);
    const writeCount = writes.length;

    // when
    await result!.destroy();
    result = undefined;
    // every callback the engine ever requested, also the cancelled one
    requested.forEach(callback => {
      callback(now + 16);
    });
    manual.flush(now + 32);

    // then
    expect(manual.pending()).toBe(0);
    expect(manual.cancelled).toHaveLength(1);
    expect(writes).toHaveLength(writeCount);
  });
});
