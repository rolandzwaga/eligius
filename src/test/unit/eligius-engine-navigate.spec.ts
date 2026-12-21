import {EndableAction, TimelineAction} from '@action/index.ts';
import type {IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  createManualPositionSource,
  type ManualSource,
} from '@test/fixtures/position-source-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {ITimelineProviderInfo} from '@/types.ts';

/**
 * `engine.navigate(name)`: one transport task that reports the route with
 * cause `navigate` and the requested history mode and keeps the play state.
 * On the current timeline it seeks to the route's position and is
 * superseded like a seek; on another timeline it switches there, activating
 * the new source only when the engine was playing at call time.
 */

interface ITimelineSetup {
  uri: string;
  source: ManualSource;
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

function route(
  name: string,
  timelineUri: string,
  position: number
): IResolvedRoute {
  return Object.freeze({name, timelineUri, position, menu: true});
}

/** An operation that appends `entry` to `log` and passes the data on */
function logOperation(log: string[], entry: string) {
  return {
    id: entry,
    systemName: entry,
    operationData: {},
    instance: (data: any) => {
      log.push(entry);
      return data;
    },
  };
}

/** A timeline action that logs `start <name>` and `end <name>` */
function loggingAction(
  log: string[],
  name: string,
  start: number,
  end: number
) {
  return new TimelineAction(
    name,
    [logOperation(log, `start ${name}`)],
    [logOperation(log, `end ${name}`)],
    {start, end},
    new Eventbus(),
    createMockServices()
  );
}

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

function createEngine(
  timelines: ITimelineSetup[],
  routes: IResolvedRoute[],
  initActions: EndableAction[] = []
) {
  const configuration: any = {
    containerSelector: '.navigate-root',
    layoutTemplate: '<div class="stage"></div>',
    initActions,
    timelines: timelines.map(timeline => ({
      type: 'animation',
      uri: timeline.uri,
      duration: 60,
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
    byUri
  );
}

/**
 * Records routeChange (by route name) together with the transport events, in
 * one ordered log.
 */
function recordEvents(engine: EligiusEngine, log: string[] = []) {
  const name = (value: IResolvedRoute | undefined) => value?.name ?? '-';
  engine.on('routeChange', (current, previous, cause, history) => {
    log.push(
      `routeChange(${name(current)},${name(previous)},${cause},${history})`
    );
  });
  engine.on('time', position => log.push(`time(${position})`));
  engine.on('start', () => log.push('start'));
  engine.on('pause', () => log.push('pause'));
  engine.on('stop', () => log.push('stop'));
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

describe('EligiusEngine.navigate on the current timeline', () => {
  beforeEach(() => {
    $('<div class="navigate-root"/>').appendTo(document.body);
  });

  afterEach(() => {
    $('.navigate-root').remove();
  });

  test("given an initialised, not started engine, when navigate('chapter-2') resolves, then the source is at 20, the actions covering 20 were started, playState is still 'stopped' and routeChange(chapter-2, intro, 'navigate', 'push') fired", async () => {
    const source = createManualPositionSource(60);
    const actionLog: string[] = [];
    const chapterTwo = loggingAction(actionLog, 'ChapterTwo', 20, 40);
    const opening = loggingAction(actionLog, 'Opening', 0, 10);
    const engine = createEngine(
      [{uri: 'main', source, actions: [opening, chapterTwo]}],
      [intro, chapter2]
    );
    await engine.init();
    const log = recordEvents(engine);

    await engine.navigate('chapter-2');

    expect(source.getPosition()).toBe(20);
    expect(engine.position).toBe(20);
    expect(chapterTwo.active).toBe(true);
    expect(opening.active).toBe(false);
    expect(actionLog).toEqual(['start ChapterTwo']);
    expect(engine.playState).toBe('stopped');
    expect(routeChanges(log)).toEqual([
      'routeChange(chapter-2,intro,navigate,push)',
    ]);
    expect(engine.currentRoute).toBe(chapter2);
  });

  test("given a paused engine, when navigate('chapter-2') on the current timeline resolves, then the source is at 20 and playState is still 'paused'", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    engine.pause();

    await engine.navigate('chapter-2');

    expect(source.getPosition()).toBe(20);
    expect(engine.currentRoute).toBe(chapter2);
    expect(source.state).toBe('suspended');
    expect(engine.playState).toBe('paused');
  });

  test('given navigate on the current timeline, when it completes, then the event log is seekStart, routeChange, seekComplete, time', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    const log = recordEvents(engine);

    await engine.navigate('chapter-2');

    expect(log).toEqual([
      'seekStart(20)',
      'routeChange(chapter-2,intro,navigate,push)',
      'seekComplete(20)',
      'time(20)',
    ]);
  });

  test("given options {history: 'none'}, when navigate completes, then routeChange carries cause 'navigate' and history 'none'", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    const log = recordEvents(engine);

    await engine.navigate('chapter-2', {history: 'none'});

    expect(routeChanges(log)).toEqual([
      'routeChange(chapter-2,intro,navigate,none)',
    ]);
  });

  test("given a playing engine and a slow async end operation while the source keeps ticking inside the target route, when navigate settles, then the only routeChange is the 'navigate' one", async () => {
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

    const navigating = engine.navigate('chapter-2');
    await flush();
    // Opening's end operation still runs while the source keeps playing
    source.report(20.1);
    source.report(20.2);
    source.report(20.3);
    slow.release();
    await navigating;

    expect(routeChanges(log)).toEqual([
      'routeChange(chapter-2,intro,navigate,push)',
    ]);
    expect(engine.playState).toBe('playing');
    expect(engine.currentRoute).toBe(chapter2);
  });

  test("given an engine before init, when navigate is called, then it rejects with 'call init() first'", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    const log = recordEvents(engine);

    await expect(engine.navigate('chapter-2')).rejects.toThrow(
      "EligiusEngine.navigate('chapter-2'): the engine is not initialised, call init() first"
    );
    expect(source.seek).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });

  test("given route 'chapter-2', when navigate('chapter-3') is called, then it rejects with \"Did you mean 'chapter-2'\" and nothing is scheduled", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    const log = recordEvents(engine);
    // a seek in flight must not be superseded by the rejected navigation
    const sourceSeek = deferred();
    const seekSource = vi.mocked(source.seek).getMockImplementation()!;
    vi.mocked(source.seek).mockImplementationOnce(async value => {
      await sourceSeek.promise;
      return seekSource(value);
    });
    const seeking = engine.seek(5);

    const navigating = engine.navigate('chapter-3');
    sourceSeek.resolve();

    await expect(navigating).rejects.toThrow(
      "EligiusEngine.navigate('chapter-3'): unknown route. Did you mean 'chapter-2'? Known routes: 'intro', 'chapter-2'"
    );
    await expect(seeking).resolves.toBe(5);
    expect(source.seek).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['seekStart(5)', 'seekComplete(5)', 'time(5)']);
  });

  test('given the engine at 25 inside chapter-2, when navigate(chapter-2) completes, then the position is 20, the active ChapterTwo action was not restarted and no routeChange fired', async () => {
    const source = createManualPositionSource(60);
    const actionLog: string[] = [];
    const chapterTwo = loggingAction(actionLog, 'ChapterTwo', 20, 40);
    const engine = createEngine(
      [{uri: 'main', source, actions: [chapterTwo]}],
      [intro, chapter2]
    );
    await engine.init();
    await engine.seek(25);
    expect(chapterTwo.active).toBe(true);
    actionLog.length = 0;
    const log = recordEvents(engine);

    await engine.navigate('chapter-2');

    expect(engine.position).toBe(20);
    expect(chapterTwo.active).toBe(true);
    expect(actionLog).toEqual([]);
    expect(routeChanges(log)).toEqual([]);
    expect(engine.currentRoute).toBe(chapter2);
  });

  test('given two actions starting at 20 and one ending at 20, when navigate to the route at 20 completes, then the ending one was ended first and both starting ones were started in configuration order', async () => {
    const source = createManualPositionSource(60);
    const actionLog: string[] = [];
    const first = loggingAction(actionLog, 'First', 20, 30);
    const ending = loggingAction(actionLog, 'Ending', 10, 20);
    const second = loggingAction(actionLog, 'Second', 20, 40);
    const engine = createEngine(
      [{uri: 'main', source, actions: [first, ending, second]}],
      [intro, chapter2]
    );
    await engine.init();
    await engine.seek(15);
    expect(ending.active).toBe(true);
    actionLog.length = 0;

    await engine.navigate('chapter-2');
    await flush();

    expect(actionLog).toEqual(['end Ending', 'start First', 'start Second']);
    expect(ending.active).toBe(false);
    expect(first.active).toBe(true);
    expect(second.active).toBe(true);
  });

  test('given the engine at 0 and navigate(chapter-2) then navigate(intro) in the same tick, when both settle, then the position is 0 and no routeChange fired', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    const log = recordEvents(engine);

    const first = engine.navigate('chapter-2');
    const second = engine.navigate('intro');
    await Promise.all([first, second]);

    expect(engine.position).toBe(0);
    expect(source.getPosition()).toBe(0);
    expect(routeChanges(log)).toEqual([]);
    expect(engine.currentRoute).toBe(intro);
  });

  test("given navigate(chapter-2) then seek(5) in the same tick, when both settle, then the position is 5 and no 'navigate' routeChange fired", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    const log = recordEvents(engine);

    const navigating = engine.navigate('chapter-2');
    const seeking = engine.seek(5);
    await Promise.all([navigating, seeking]);

    expect(engine.position).toBe(5);
    expect(
      routeChanges(log).filter(entry => entry.includes('navigate'))
    ).toEqual([]);
    expect(engine.currentRoute).toBe(intro);
  });

  test('given a route at 12 and a source duration of 10, when navigate runs, then it rejects naming the route and the duration and the engine is unchanged', async () => {
    const source = createManualPositionSource(10);
    const engine = createEngine(
      [{uri: 'main', source}],
      [intro, route('late', 'main', 12)]
    );
    await engine.init();
    await engine.seek(3);
    const log = recordEvents(engine);

    await expect(engine.navigate('late')).rejects.toThrow(
      /route 'late' at 12s is beyond the timeline duration of 10s/
    );
    expect(engine.position).toBe(3);
    expect(source.seek).toHaveBeenCalledTimes(1);
    expect(engine.currentRoute).toBe(intro);
    expect(engine.playState).toBe('stopped');
    expect(log).toEqual([]);
  });

  test('given a non-seekable source and a route at 5, when navigate is called, then it rejects and the engine is unchanged', async () => {
    const source = createManualPositionSource(60);
    delete (source as any).seek;
    const engine = createEngine(
      [{uri: 'main', source}],
      [intro, route('five', 'main', 5)]
    );
    await engine.init();
    const log = recordEvents(engine);

    await expect(engine.navigate('five')).rejects.toThrow(
      /route 'five' at 5s cannot be reached: the position source of timeline 'main' cannot seek/
    );
    expect(engine.position).toBe(0);
    expect(engine.currentRoute).toBe(intro);
    expect(log).toEqual([]);
  });

  test("given navigate called from an 'initialized' listener and start() called after awaiting init(), when both settle, then the init actions finished before the seek and the seek happened before activation", async () => {
    const source = createManualPositionSource(60);
    const log: string[] = [];
    const initAction = new EndableAction(
      'Setup',
      [logOperation(log, 'init action')],
      [],
      new Eventbus(),
      createMockServices()
    );
    const engine = createEngine(
      [{uri: 'main', source}],
      [intro, chapter2],
      [initAction]
    );
    recordEvents(engine, log);
    vi.mocked(source.activate).mockImplementation(async () => {
      log.push('activate');
    });
    let navigating: Promise<void> | undefined;
    engine.on('initialized', () => {
      navigating = engine.navigate('chapter-2', {history: 'none'});
    });

    await engine.init();
    const starting = engine.start();
    await Promise.all([navigating, starting]);

    expect(log.indexOf('init action')).toBeLessThan(
      log.indexOf('seekStart(20)')
    );
    expect(log.indexOf('seekComplete(20)')).toBeLessThan(
      log.indexOf('activate')
    );
    expect(log).toContain('routeChange(chapter-2,intro,navigate,none)');
    expect(engine.position).toBe(20);
  });

  test('given a playing engine whose source reaches its natural end in the same callback that dispatches the action calling navigate, when navigate to a route on the current timeline settles, then the source plays from the route', async () => {
    let navigating: Promise<void> | undefined;
    let engine!: EligiusEngine;
    const source = createManualPositionSource(60);
    const actionLog: string[] = [];
    const chapterTwo = loggingAction(actionLog, 'ChapterTwo', 20, 40);
    const finale = new TimelineAction(
      'Finale',
      [
        {
          id: 'go-to-chapter-2',
          systemName: 'goToChapterTwo',
          operationData: {},
          instance: (data: any) => {
            navigating = engine.navigate('chapter-2');
            return data;
          },
        },
      ],
      [],
      {start: 60, end: -1},
      new Eventbus(),
      createMockServices()
    );
    engine = createEngine(
      [{uri: 'main', source, actions: [chapterTwo, finale]}],
      [intro, chapter2]
    );
    await engine.init();
    await engine.start();
    // Like RafPositionSource: the source reports its final position, then
    // deactivates itself (and resets its position) in the same callback.
    source.onPosition(position => {
      if (position === 60) {
        source.deactivate();
      }
    });
    const log = recordEvents(engine);

    source.report(60);
    expect(navigating).toBeDefined();
    expect(source.state).toBe('inactive');
    await navigating;

    expect(source.getPosition()).toBe(20);
    expect(engine.position).toBe(20);
    expect(source.state).toBe('active');
    expect(engine.playState).toBe('playing');
    expect(engine.currentRoute).toBe(chapter2);
    expect(chapterTwo.active).toBe(true);
    expect(log).toContain('seekComplete(20)');
    expect(log).not.toContain('seekComplete(0)');
    // 60 lies in chapter-2, so navigating there rewinds without a change
    expect(routeChanges(log)).toEqual([
      'routeChange(chapter-2,intro,playback,replace)',
    ]);
  });

  test('given a stopped engine whose source ended naturally before navigate was called, when navigate to a route on the current timeline settles, then the source is not activated', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.start();
    source.deactivate();
    vi.mocked(source.activate).mockClear();

    await engine.navigate('chapter-2');

    expect(source.getPosition()).toBe(20);
    expect(source.activate).not.toHaveBeenCalled();
    expect(engine.playState).toBe('stopped');
  });

  test('given navigate called, when it is pending and when it has settled, then navigationPending is true and then false', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    expect(engine.navigationPending).toBe(false);
    const initializing = engine.init();

    const navigating = engine.navigate('chapter-2');
    expect(engine.navigationPending).toBe(true);
    await initializing;
    expect(engine.navigationPending).toBe(true);
    await navigating;

    expect(engine.navigationPending).toBe(false);
    await expect(engine.navigate('nope')).rejects.toThrow('unknown route');
    expect(engine.navigationPending).toBe(false);
  });

  test("given navigate calls with history 'replace' and 'none' during init, when they are pending, then navigationPending is true but pushNavigationPending stays false", async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    const initializing = engine.init();

    const replacing = engine.navigate('chapter-2', {history: 'replace'});
    const following = engine.navigate('intro', {history: 'none'});

    expect(engine.navigationPending).toBe(true);
    expect(engine.pushNavigationPending).toBe(false);
    await initializing;
    await Promise.all([replacing, following]);
    expect(engine.navigationPending).toBe(false);
    expect(engine.pushNavigationPending).toBe(false);
  });

  test('given a navigate call with the default history during init, when it is pending and when it has settled, then pushNavigationPending is true and then false', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    expect(engine.pushNavigationPending).toBe(false);
    const initializing = engine.init();

    const navigating = engine.navigate('chapter-2');
    expect(engine.pushNavigationPending).toBe(true);
    await initializing;
    expect(engine.pushNavigationPending).toBe(true);
    await navigating;

    expect(engine.pushNavigationPending).toBe(false);
    await expect(engine.navigate('nope')).rejects.toThrow('unknown route');
    expect(engine.pushNavigationPending).toBe(false);
  });

  test('given a destroyed engine, when navigate is called, then it resolves and nothing is emitted', async () => {
    const source = createManualPositionSource(60);
    const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
    await engine.init();
    await engine.destroy();
    const log = recordEvents(engine);

    await expect(engine.navigate('chapter-2')).resolves.toBeUndefined();
    await expect(engine.navigate('nope')).resolves.toBeUndefined();
    expect(log).toEqual([]);
  });
});

const appendix = route('appendix', 'extra', 0);

/** An engine with timelines main (routes intro, chapter-2) and extra */
function createTwoTimelineEngine(
  options: {
    mainActions?: TimelineAction[];
    extraDuration?: number;
    extraRoutes?: IResolvedRoute[];
  } = {}
) {
  const main = createManualPositionSource(60);
  const extra = createManualPositionSource(options.extraDuration ?? 60);
  const engine = createEngine(
    [
      {uri: 'main', source: main, actions: options.mainActions},
      {uri: 'extra', source: extra},
    ],
    [intro, chapter2, ...(options.extraRoutes ?? [appendix])]
  );
  return {engine, main, extra};
}

describe('EligiusEngine.navigate across timelines', () => {
  beforeEach(() => {
    $('<div class="navigate-root"/>').appendTo(document.body);
  });

  afterEach(() => {
    $('.navigate-root').remove();
  });

  test("given a stopped engine on main, when navigate('appendix') on extra resolves, then timelineChange fired, extra's source was not activated and routeChange(appendix, intro, 'navigate', 'push') fired after timelineChange", async () => {
    const {engine, extra} = createTwoTimelineEngine();
    await engine.init();
    const log = recordEvents(engine);

    await engine.navigate('appendix');

    expect(log).toEqual([
      'timelineChange(extra)',
      'routeChange(appendix,intro,navigate,push)',
    ]);
    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.currentRoute).toBe(appendix);
    expect(extra.activate).not.toHaveBeenCalled();
    expect(extra.state).toBe('inactive');
    expect(engine.playState).toBe('stopped');
  });

  test("given a playing engine on main, when navigate('appendix') resolves, then extra's source is active", async () => {
    const {engine, main, extra} = createTwoTimelineEngine();
    await engine.init();
    await engine.start();

    await engine.navigate('appendix');

    expect(engine.currentTimelineUri).toBe('extra');
    expect(main.state).toBe('inactive');
    expect(extra.state).toBe('active');
    expect(engine.playState).toBe('playing');
  });

  test("given a paused engine on main, when navigate('appendix') on extra resolves, then main is deactivated, extra's source was not activated and playState is 'stopped'", async () => {
    const {engine, main, extra} = createTwoTimelineEngine();
    await engine.init();
    await engine.start();
    engine.pause();
    expect(engine.playState).toBe('paused');

    await engine.navigate('appendix');

    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.currentRoute).toBe(appendix);
    expect(main.state).toBe('inactive');
    expect(extra.activate).not.toHaveBeenCalled();
    expect(extra.state).toBe('inactive');
    expect(engine.playState).toBe('stopped');
  });

  test("given a playing engine and pause() called right after navigate('appendix'), when it settles, then extra's source is not active", async () => {
    const {engine, extra} = createTwoTimelineEngine();
    await engine.init();
    await engine.start();

    const navigating = engine.navigate('appendix');
    engine.pause();
    await navigating;

    expect(engine.currentTimelineUri).toBe('extra');
    expect(extra.activate).not.toHaveBeenCalled();
    expect(extra.state).toBe('inactive');
  });

  test('given a playing engine whose source reaches its natural end in the same callback that dispatches the action calling navigate, when navigate to another timeline settles, then the new source is active', async () => {
    let navigating: Promise<void> | undefined;
    let engine!: EligiusEngine;
    const finale = new TimelineAction(
      'Finale',
      [
        {
          id: 'go-to-appendix',
          systemName: 'goToAppendix',
          operationData: {},
          instance: (data: any) => {
            navigating = engine.navigate('appendix');
            return data;
          },
        },
      ],
      [],
      {start: 60, end: -1},
      new Eventbus(),
      createMockServices()
    );
    const setup = createTwoTimelineEngine({mainActions: [finale]});
    engine = setup.engine;
    const {main, extra} = setup;
    await engine.init();
    await engine.start();
    // Like RafPositionSource: the source reports its final position, then
    // deactivates itself in the same callback.
    main.onPosition(position => {
      if (position === 60) {
        main.deactivate();
      }
    });

    main.report(60);
    expect(navigating).toBeDefined();
    expect(main.state).toBe('inactive');
    await navigating;

    expect(engine.currentTimelineUri).toBe('extra');
    expect(extra.state).toBe('active');
  });

  test("given extra's source left at 3 earlier, when navigate to the route at 0 on extra resolves, then extra's source was seeked to 0", async () => {
    const {engine, extra} = createTwoTimelineEngine();
    await engine.init();
    // not active, so this only moves it
    extra.report(3);

    await engine.navigate('appendix');

    expect(extra.seek).toHaveBeenCalledWith(0);
    expect(extra.getPosition()).toBe(0);
    expect(engine.position).toBe(0);
  });

  test("given extra's source duration 10 and a route at 12 on extra, when navigate is called, then it rejects and main is still current with its actions active", async () => {
    const actionLog: string[] = [];
    const opening = loggingAction(actionLog, 'Opening', 0, 30);
    const {engine, main, extra} = createTwoTimelineEngine({
      mainActions: [opening],
      extraDuration: 10,
      extraRoutes: [route('late', 'extra', 12)],
    });
    await engine.init();
    await engine.seek(5);
    expect(opening.active).toBe(true);
    const log = recordEvents(engine);

    await expect(engine.navigate('late')).rejects.toThrow(
      /route 'late' at 12s is beyond the timeline duration of 10s of timeline 'extra'/
    );

    expect(engine.currentTimelineUri).toBe('main');
    expect(engine.position).toBe(5);
    expect(opening.active).toBe(true);
    expect(main.deactivate).not.toHaveBeenCalled();
    expect(extra.seek).not.toHaveBeenCalled();
    expect(engine.currentRoute).toBe(intro);
    expect(log).toEqual([]);
  });

  test('given a non-seekable source on extra and a route at 5 on it, when navigate is called, then it rejects and main is still current', async () => {
    const {engine, main, extra} = createTwoTimelineEngine({
      extraRoutes: [route('five', 'extra', 5)],
    });
    delete (extra as any).seek;
    await engine.init();

    await expect(engine.navigate('five')).rejects.toThrow(
      /route 'five' at 5s cannot be reached: the position source of timeline 'extra' cannot seek/
    );

    expect(engine.currentTimelineUri).toBe('main');
    expect(main.deactivate).not.toHaveBeenCalled();
  });

  test('given switchTimeline(extra) queued, when navigate to a route on main is called before it runs, then the engine ends on main at the route', async () => {
    const {engine} = createTwoTimelineEngine();
    await engine.init();
    const log = recordEvents(engine);

    const switching = engine.switchTimeline('extra');
    const navigating = engine.navigate('chapter-2');
    await Promise.all([switching, navigating]);

    expect(engine.currentTimelineUri).toBe('main');
    expect(engine.position).toBe(20);
    expect(engine.currentRoute).toBe(chapter2);
    expect(routeChanges(log)).toEqual([
      'routeChange(appendix,intro,switch,replace)',
      'routeChange(chapter-2,appendix,navigate,push)',
    ]);
  });

  test("given a cross-timeline navigate with history 'none' whose provider preparation is deferred and a second navigate with history 'none' called meanwhile, when both settle, then every routeChange carries history 'none'", async () => {
    const {engine, extra} = createTwoTimelineEngine();
    const preparation = deferred();
    vi.mocked(extra.init).mockReturnValueOnce(preparation.promise);
    await engine.init();
    const log = recordEvents(engine);

    const first = engine.navigate('appendix', {history: 'none'});
    await flush();
    const second = engine.navigate('chapter-2', {history: 'none'});
    preparation.resolve();
    await Promise.all([first, second]);

    expect(routeChanges(log)).toEqual([
      'routeChange(appendix,intro,navigate,none)',
      'routeChange(chapter-2,appendix,navigate,none)',
    ]);
    expect(engine.currentTimelineUri).toBe('main');
    expect(engine.position).toBe(20);
  });

  test("given a playing engine and extra's source activate rejecting NotAllowedError, when navigate('appendix') settles, then it rejects, currentRoute is appendix and routeChange 'navigate' had fired", async () => {
    const {engine, extra} = createTwoTimelineEngine();
    vi.mocked(extra.activate).mockRejectedValueOnce(
      new DOMException('play() was blocked', 'NotAllowedError')
    );
    await engine.init();
    await engine.start();
    const log = recordEvents(engine);

    await expect(engine.navigate('appendix')).rejects.toThrow(
      'play() was blocked'
    );

    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.currentRoute).toBe(appendix);
    expect(routeChanges(log)).toEqual([
      'routeChange(appendix,intro,navigate,push)',
    ]);
  });

  test('given an initialised engine navigated to appendix on extra, when start() is called, then extra plays from the route (not timelines[0])', async () => {
    const epilogue = route('epilogue', 'extra', 4);
    const {engine, main, extra} = createTwoTimelineEngine({
      extraRoutes: [appendix, epilogue],
    });
    await engine.init();
    await engine.navigate('epilogue');

    await engine.start();

    expect(engine.currentTimelineUri).toBe('extra');
    expect(extra.state).toBe('active');
    expect(main.activate).not.toHaveBeenCalled();
    expect(engine.position).toBe(4);
    expect(engine.playState).toBe('playing');
    expect(engine.currentRoute).toBe(epilogue);
  });

  test('given start() called on a stopped engine and navigate(appendix) in the same tick, when both settle, then extra plays', async () => {
    const {engine, extra} = createTwoTimelineEngine();
    await engine.init();

    const starting = engine.start();
    const navigating = engine.navigate('appendix');
    await Promise.all([starting, navigating]);

    expect(engine.currentTimelineUri).toBe('extra');
    expect(extra.state).toBe('active');
  });

  test('given a playing engine on main that has reached its natural end, when navigate(appendix) resolves, then extra is not activated', async () => {
    const {engine, main, extra} = createTwoTimelineEngine();
    await engine.init();
    await engine.start();
    // the source ended on its own, without pause() or stop()
    main.deactivate();

    await engine.navigate('appendix');

    expect(engine.currentTimelineUri).toBe('extra');
    expect(extra.activate).not.toHaveBeenCalled();
  });

  test("given switchTimeline('extra') on a paused engine, when it resolves, then extra is activated as before", async () => {
    const {engine, extra} = createTwoTimelineEngine();
    await engine.init();
    await engine.start();
    engine.pause();

    await engine.switchTimeline('extra');

    expect(extra.activate).toHaveBeenCalledTimes(1);
    expect(extra.state).toBe('active');
  });
});
