import {ConfigurationFactory} from '@configuration/api/index.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {createManualFrameScheduler} from '@test/fixtures/frame-scheduler-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryResult} from '@/types.ts';

const mocks = vi.hoisted(() => ({attempts: 0}));

vi.mock('gsap', () => {
  mocks.attempts++;
  throw new Error("Cannot find package 'gsap'");
});

const TICK = 100;

/**
 * A page without GSAP: a factory-built engine (real EngineFactory, importer,
 * resolver and RafPositionSource) whose init action runs `loadGsap` and whose
 * timeline action [0.5, 2) runs `tween`. Ticks come from fake timers and a
 * mocked `performance.now`, as in frame-parameters.spec.ts.
 */
describe('GSAP is not installed (integration)', () => {
  let now: number;
  let engineFactory: EngineFactory | undefined;
  let result: IEngineFactoryResult | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // animationInterval anchors to document.timeline when there is one
    Object.defineProperty(document, 'timeline', {
      value: undefined,
      configurable: true,
    });
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        callback(now);
        return 1;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    mocks.attempts = 0;
    $('<div id="gsap-missing-root"></div>').appendTo(document.body);
  });

  afterEach(async () => {
    await result?.destroy();
    engineFactory?.destroy();
    result = undefined;
    engineFactory = undefined;
    $('#gsap-missing-root').remove();
    Reflect.deleteProperty(document, 'timeline');
    vi.useRealTimers();
  });

  function createConfiguration() {
    const factory = new ConfigurationFactory();
    factory
      .init('en-US')
      .setContainerSelector('#gsap-missing-root')
      .setLayoutTemplate(
        '<div id="stage"><p id="box" style="opacity: 0.8"></p></div>'
      )
      .addTimeline('main', 'animation', 10, false, '#stage')
      .editTimelineProviderSettings()
      .addProvider('animation')
      .setPositionSourceByName('RafPositionSource', {tickInterval: TICK})
      .setContainer('#stage');
    factory.createInitAction('LoadGsap').addStartOperation('loadGsap', {});
    factory
      .createTimelineAction('main', 'Show')
      .addDuration(0.5, 2)
      .addStartOperation('selectElement', {selector: '#box'})
      .addStartOperation('tween', {from: {opacity: 0}})
      .addStartOperation('addClass', {className: 'shown'});
    return factory.getConfiguration();
  }

  /** Advances whole ticks and lets the imports they started settle. */
  async function advanceTicks(count: number) {
    for (let i = 0; i < count; i++) {
      now += TICK;
      await vi.advanceTimersByTimeAsync(TICK);
      await vi.dynamicImportSettled();
    }
  }

  test('given gsap cannot be imported and loadGsap in initActions, when engine.init() and start() are awaited, then both resolve, the timeline plays, the tweened element keeps its authored style and one error per load attempt is reported', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onHandlerError = vi.fn();
    const onEngineError = vi.fn();
    engineFactory = new EngineFactory(new EligiusResourceImporter(), window, {
      eventbus: new Eventbus({onHandlerError}),
      engineOptions: {frameScheduler: createManualFrameScheduler().scheduler},
    });
    result = engineFactory.createEngine(createConfiguration());
    const {engine} = result;
    engine.on('error', onEngineError);

    await engine.init();

    const reporters = () =>
      onHandlerError.mock.calls.map(([, context]) => context.reporter);
    expect(reporters()).toEqual(['loadGsap']);
    expect(mocks.attempts).toBe(1);

    await engine.start();
    await advanceTicks(10);

    expect(engine.playState).toBe('playing');
    expect(engine.position).toBeCloseTo(1, 9);
    const box = document.querySelector<HTMLElement>('#box')!;
    // The operation after the tween ran, so the tween did not break its action
    expect(box.classList.contains('shown')).toBe(true);
    expect(box.style.cssText).toBe('opacity: 0.8;');
    // The tween tried once more, because a failed load is not cached
    expect(mocks.attempts).toBe(2);
    expect(reporters()).toEqual(['loadGsap', 'tween']);
    expect(log).toHaveBeenCalledTimes(2);
    for (const [error] of onHandlerError.mock.calls) {
      expect(error.message).toContain('npm install gsap');
    }
    expect(onEngineError).not.toHaveBeenCalled();
  });
});
