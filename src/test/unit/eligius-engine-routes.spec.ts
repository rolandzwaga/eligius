import {TimelineAction} from '@action/index.ts';
import type {IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  createManualPositionSource,
  type ManualSource,
} from '@test/fixtures/position-source-factory.ts';
import type {TBoundary} from '@timelineproviders/types.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {ITimelineProviderInfo} from '@/types.ts';

/**
 * Route tracking of the engine: the route table built from the resolved
 * configuration, `currentRoute`, and the `routeChange` events of init,
 * playback, pause, stop, seek and switchTimeline. Every timeline gets its own
 * manual source.
 */

interface ITimelineSetup {
  uri: string;
  source: ManualSource;
  duration?: number;
  loop?: boolean;
  actions?: TimelineAction[];
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(settle => {
    resolve = settle;
  });
  return {promise, resolve};
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * A timeline action whose end operation only finishes when `release()` is
 * called.
 */
function slowEndingAction(name: string, start: number, end: number) {
  let release = () => {};
  const action = new TimelineAction(
    name,
    [],
    [
      {
        id: `${name}-end`,
        systemName: `${name}-end`,
        operationData: {},
        instance: (data: any) =>
          new Promise(resolve => {
            release = () => resolve(data);
          }),
      },
    ],
    {start, end},
    new Eventbus(),
    createMockServices()
  );
  return {action, release: () => release()};
}

function route(
  name: string,
  timelineUri: string,
  position: number
): IResolvedRoute {
  return Object.freeze({name, timelineUri, position, menu: true});
}

function createEngine(
  timelines: ITimelineSetup[],
  routes: IResolvedRoute[] | undefined
) {
  const configuration: any = {
    containerSelector: '.routes-root',
    layoutTemplate: '<div class="stage"></div>',
    initActions: [],
    timelines: timelines.map(timeline => ({
      type: 'animation',
      uri: timeline.uri,
      duration: timeline.duration ?? 60,
      selector: '.stage',
      loop: timeline.loop ?? false,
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
    byUri
  );
}

/**
 * Records routeChange (by route name) together with the transport events, in
 * one ordered log.
 */
function recordEvents(engine: EligiusEngine) {
  const log: string[] = [];
  const name = (value: IResolvedRoute | undefined) => value?.name ?? '-';
  engine.on('routeChange', (current, previous, cause, history) => {
    log.push(
      `routeChange(${name(current)},${name(previous)},${cause},${history})`
    );
  });
  engine.on('time', position => log.push(`time(${position})`));
  engine.on('pause', () => log.push('pause'));
  engine.on('stop', () => log.push('stop'));
  engine.on('initialized', () => log.push('initialized'));
  engine.on('seekStart', position => log.push(`seekStart(${position})`));
  engine.on('seekComplete', position => log.push(`seekComplete(${position})`));
  engine.on('timelineChange', uri => log.push(`timelineChange(${uri})`));
  return log;
}

function routeChanges(log: string[]) {
  return log.filter(entry => entry.startsWith('routeChange'));
}

const intro = route('intro', 'main', 0);
const chapter2 = route('chapter-2', 'main', 20);

describe('EligiusEngine routes', () => {
  beforeEach(() => {
    $('<div class="routes-root"/>').appendTo(document.body);
  });

  afterEach(() => {
    $('.routes-root').remove();
  });

  test('given a configuration with routes, when the engine is constructed and before init(), then engine.routes lists them in declaration order', () => {
    const appendix = route('appendix', 'extra', 0);
    const engine = createEngine(
      [
        {uri: 'main', source: createManualPositionSource(60)},
        {uri: 'extra', source: createManualPositionSource(30)},
      ],
      [chapter2, appendix, intro]
    );

    expect(engine.routes).toEqual([chapter2, appendix, intro]);
    expect(engine.routes[0]).toBe(chapter2);
    expect(Object.isFrozen(engine.routes)).toBe(true);
    expect(engine.currentRoute).toBeUndefined();
  });

  test("given routes intro@0 and chapter-2@20 on the first timeline, when init completes, then currentRoute is intro and routeChange(intro, undefined, 'init', 'none') fired before 'initialized'", async () => {
    const engine = createEngine(
      [{uri: 'main', source: createManualPositionSource(60)}],
      [intro, chapter2]
    );
    const log = recordEvents(engine);

    await engine.init();

    expect(engine.currentRoute).toBe(intro);
    expect(log).toEqual(['routeChange(intro,-,init,none)', 'initialized']);
  });

  test("given a started engine at 19.9, when the source reports 20, then routeChange(chapter-2, intro, 'playback', 'replace') fires once, after time", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    source.report(19.9);
    const log = recordEvents(engine);

    source.report(20);

    expect(log).toEqual([
      'time(20)',
      'routeChange(chapter-2,intro,playback,replace)',
    ]);
    expect(engine.currentRoute).toBe(chapter2);
  });

  test('given currentRoute chapter-2, when 1000 positions inside [20, 60) are reported, then no further routeChange fires', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    source.report(25);
    expect(engine.currentRoute).toBe(chapter2);
    const log = recordEvents(engine);

    for (let i = 0; i < 1000; i++) {
      source.report(20 + (i * 39.99) / 999);
    }

    expect(routeChanges(log)).toEqual([]);
    expect(engine.currentRoute).toBe(chapter2);
  });

  test('given a timeline whose first route is at 3, when the source reports 1, then currentRoute is undefined', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine(
      [{uri: 'main', source}],
      [route('later', 'main', 3)]
    );
    const log = recordEvents(engine);
    await engine.init();
    await engine.start();

    source.report(1);

    expect(engine.currentRoute).toBeUndefined();
    expect(routeChanges(log)).toEqual([]);

    source.report(3);

    expect(engine.currentRoute?.name).toBe('later');
  });

  test("given a looping timeline at 59.9 in chapter-2, when the source wraps to 0, then routeChange(intro, chapter-2, 'playback', 'replace') fires", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine(
      [{uri: 'main', source, loop: true}],
      [intro, chapter2]
    );
    await engine.init();
    await engine.start();
    source.report(59.9);
    expect(engine.currentRoute).toBe(chapter2);
    const log = recordEvents(engine);

    source.report(0);

    expect(log).toEqual([
      'time(0)',
      'routeChange(intro,chapter-2,playback,replace)',
    ]);
    expect(engine.currentRoute).toBe(intro);
  });

  test("given a playing engine at 19.95 and a paused time of 20.02, when pause() is called, then routeChange(chapter-2, intro, 'playback', 'replace') fires before pause", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    source.report(19.95);
    // a clocked source latches the exact paused time without emitting it
    const suspend = vi.mocked(source.suspend).getMockImplementation()!;
    vi.mocked(source.suspend).mockImplementation(() => {
      suspend();
      source.report(20.02);
    });
    const log = recordEvents(engine);

    engine.pause();

    expect(log).toEqual([
      'time(20.02)',
      'routeChange(chapter-2,intro,playback,replace)',
      'pause',
    ]);
  });

  test("given currentRoute chapter-2, when stop() is called, then routeChange(intro, chapter-2, 'stop', 'replace') fires after stop", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    source.report(25);
    const log = recordEvents(engine);

    await engine.stop();

    expect(log).toEqual(['stop', 'routeChange(intro,chapter-2,stop,replace)']);
    expect(engine.currentRoute).toBe(intro);
  });

  test('given chapter-2 and a natural end, when the timeline completes, then currentRoute stays chapter-2 and no routeChange fires', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    source.report(59.9);
    const log = recordEvents(engine);
    const complete = vi.fn();
    engine.on('timelineComplete', complete);
    const boundary = vi.mocked(source.onBoundaryReached).mock.calls[0][0] as (
      boundary: TBoundary
    ) => void;

    // like RafPositionSource: report the duration, emit 'end', deactivate
    source.report(60);
    boundary('end');
    source.deactivate();

    expect(complete).toHaveBeenCalledTimes(1);
    expect(engine.currentRoute).toBe(chapter2);
    expect(routeChanges(log)).toEqual([]);
  });

  test('given a routeChange listener that throws, when playback crosses a route, then later time events still fire', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    engine.on('routeChange', () => {
      throw new Error('listener failed');
    });
    const times: number[] = [];
    engine.on('time', position => times.push(position));

    source.report(20);
    source.report(21);
    source.report(22);

    expect(times).toEqual([20, 21, 22]);
    expect(engine.currentRoute).toBe(chapter2);
    expect(consoleError).toHaveBeenCalled();
  });

  test('given a time listener that calls stop() at 20, when playback reaches 20, then the route follows stop and the stale playback position does not announce chapter-2', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    engine.on('time', position => {
      if (position === 20) {
        void engine.stop();
      }
    });
    const log = recordEvents(engine);

    source.report(20);

    expect(engine.currentRoute).toBe(intro);
    expect(routeChanges(log)).toEqual([]);
  });

  test('given a configuration without routes, when playing, then routes is empty, currentRoute is undefined and no routeChange fires', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], undefined);
    const log = recordEvents(engine);
    await engine.init();
    await engine.start();

    source.report(20);
    engine.pause();
    await engine.stop();

    expect(engine.routes).toEqual([]);
    expect(engine.currentRoute).toBeUndefined();
    expect(routeChanges(log)).toEqual([]);
  });

  test("given init() called twice, when the second init completes, then the tables are rebuilt and routeChange 'init' fires again", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    const log = recordEvents(engine);
    await engine.init();

    await engine.init();

    expect(routeChanges(log)).toEqual([
      'routeChange(intro,-,init,none)',
      'routeChange(intro,-,init,none)',
    ]);
    expect(engine.currentRoute).toBe(intro);
  });

  test('given routes on two timelines, when the first timeline plays past a position that only the other timeline has a route at, then only the routes of the current timeline count', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine(
      [
        {uri: 'main', source},
        {uri: 'extra', source: createManualPositionSource(60)},
      ],
      [intro, route('appendix-2', 'extra', 10), chapter2]
    );
    const log = recordEvents(engine);
    await engine.init();
    await engine.start();

    source.report(15);

    expect(engine.currentRoute).toBe(intro);
    expect(routeChanges(log)).toEqual(['routeChange(intro,-,init,none)']);
  });

  describe('seek and switchTimeline', () => {
    const appendix = route('appendix', 'extra', 0);

    test("given currentRoute intro, when seek(25) completes, then the event log is seekStart, routeChange(chapter-2, intro, 'seek', 'replace'), seekComplete, time", async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      expect(engine.currentRoute).toBe(intro);
      const log = recordEvents(engine);

      await engine.seek(25);

      expect(log).toEqual([
        'seekStart(25)',
        'routeChange(chapter-2,intro,seek,replace)',
        'seekComplete(25)',
        'time(25)',
      ]);
      expect(engine.currentRoute).toBe(chapter2);
    });

    test("given a playing engine and an end operation that resolves after three source ticks inside chapter-2, when seek(25) settles, then exactly one routeChange fired, with cause 'seek'", async () => {
      const source = createManualPositionSource(60);
      const slow = slowEndingAction('Opening', 0, 10);
      const engine = createEngine(
        [{uri: 'main', source, actions: [slow.action]}],
        [intro, chapter2]
      );
      await engine.init();
      await engine.start();
      source.report(5);
      await flush();
      expect(slow.action.active).toBe(true);
      const log = recordEvents(engine);

      const seeking = engine.seek(25);
      await flush();
      // Opening's end operation still runs while the source keeps playing
      source.report(25.1);
      source.report(25.2);
      source.report(25.3);
      slow.release();
      await seeking;

      expect(routeChanges(log)).toEqual([
        'routeChange(chapter-2,intro,seek,replace)',
      ]);
      expect(log.indexOf('routeChange(chapter-2,intro,seek,replace)')).toBe(1);
      expect(engine.currentRoute).toBe(chapter2);
    });

    test("given timeline extra with route appendix@0, when switchTimeline('extra') completes, then routeChange(appendix, chapter-2, 'switch', 'replace') fired after timelineChange", async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source},
          {uri: 'extra', source: createManualPositionSource(30)},
        ],
        [intro, chapter2, appendix]
      );
      await engine.init();
      await engine.start();
      source.report(25);
      expect(engine.currentRoute).toBe(chapter2);
      const log = recordEvents(engine);

      await engine.switchTimeline('extra');

      expect(log).toEqual([
        'timelineChange(extra)',
        'routeChange(appendix,chapter-2,switch,replace)',
      ]);
      expect(engine.currentRoute).toBe(appendix);
    });

    test("given a timeline without routes, when switchTimeline to it completes, then routeChange(undefined, previous, 'switch', 'replace') fires", async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source},
          {uri: 'extra', source: createManualPositionSource(30)},
        ],
        [intro, chapter2]
      );
      await engine.init();
      await engine.start();
      source.report(25);
      const log = recordEvents(engine);

      await engine.switchTimeline('extra', 10);

      expect(routeChanges(log)).toEqual([
        'routeChange(-,chapter-2,switch,replace)',
      ]);
      expect(engine.currentRoute).toBeUndefined();
    });

    test('given a superseded seek, when it settles, then it emitted no routeChange', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      const seekSource = vi.mocked(source.seek).getMockImplementation()!;
      const sourceSeek = deferred();
      vi.mocked(source.seek).mockImplementationOnce(async value => {
        await sourceSeek.promise;
        return seekSource(value);
      });
      const log = recordEvents(engine);

      const first = engine.seek(25);
      await flush();
      // the source is still seeking to 25 when a later seek supersedes it
      const second = engine.seek(8);
      sourceSeek.resolve();
      await Promise.all([first, second]);

      expect(source.seek).toHaveBeenCalledWith(25);
      expect(source.seek).toHaveBeenLastCalledWith(8);
      expect(routeChanges(log)).toEqual([]);
      expect(engine.currentRoute).toBe(intro);
    });
  });
});
