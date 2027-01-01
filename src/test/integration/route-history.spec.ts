import type {
  IEngineConfiguration,
  ITimelineActionConfiguration,
} from '@configuration/types.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {createManualFrameScheduler} from '@test/fixtures/frame-scheduler-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryResult} from '@/types.ts';

/**
 * Route history end to end: a factory-built engine (real EngineFactory,
 * EligiusResourceImporter, ConfigurationResolver, RafPositionSource and
 * RouteHistoryAdapter) on the jsdom window, with its real history and hash.
 *
 * Ticks come from the real `animationInterval`, driven by fake timers, a
 * mocked `performance.now` and a `requestAnimationFrame` stub that runs the
 * tick at once. Display frames come from the manual frame scheduler passed
 * as `engineOptions.frameScheduler`. jsdom fires no popstate on its own, so
 * Back and Forward are simulated: the hash is replaced, then a popstate is
 * dispatched on the window.
 */

const TICK = 100;

/**
 * A timeline action that marks its element with a class while it is active.
 */
function markingAction(
  name: string,
  start: number,
  end: number,
  selector: string,
  className: string
): ITimelineActionConfiguration {
  return {
    id: `action-${name}`,
    name,
    duration: {start, end},
    startOperations: [
      {
        id: `${name}-start-select`,
        systemName: 'selectElement',
        operationData: {selector},
      },
      {
        id: `${name}-start-add`,
        systemName: 'addClass',
        operationData: {className},
      },
    ],
    endOperations: [
      {
        id: `${name}-end-select`,
        systemName: 'selectElement',
        operationData: {selector},
      },
      {
        id: `${name}-end-remove`,
        systemName: 'removeClass',
        operationData: {className},
      },
    ],
  };
}

/**
 * `intro`@0 and `chapter-2` (the start of ChapterTwo, 20) on `main` (60 s),
 * and `appendix`@0 on `extra` (30 s).
 */
function createConfiguration(): IEngineConfiguration {
  return {
    id: 'route-history',
    engine: {systemName: 'EligiusEngine'},
    timelineProviderSettings: {
      animation: {
        positionSource: {systemName: 'RafPositionSource', tickInterval: TICK},
        container: {systemName: 'DomContainerProvider', selector: '#stage'},
      },
    },
    containerSelector: '#route-history-root',
    cssFiles: [],
    language: 'en-US',
    layoutTemplate: '<div id="stage"></div><div id="extra-stage"></div>',
    availableLanguages: [],
    initActions: [],
    actions: [],
    timelines: [
      {
        id: 't-main',
        uri: 'main',
        type: 'animation',
        duration: 60,
        loop: false,
        selector: '#stage',
        timelineActions: [
          markingAction('Intro', 0, 20, '#stage', 'intro'),
          markingAction('ChapterTwo', 20, 60, '#stage', 'chapter-two'),
        ],
      },
      {
        id: 't-extra',
        uri: 'extra',
        type: 'animation',
        duration: 30,
        loop: false,
        selector: '#extra-stage',
        timelineActions: [
          markingAction('Appendix', 0, 30, '#extra-stage', 'appendix'),
        ],
      },
    ],
    routes: [
      {name: 'intro', timelineUri: 'main', position: 0},
      {name: 'chapter-2', timelineUri: 'main', action: 'ChapterTwo'},
      {name: 'appendix', timelineUri: 'extra', position: 0},
    ],
  };
}

/** Lets the promise chains of transport commands and actions finish. */
async function settle() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

/** Simulates Back or Forward to an entry with `hash`. */
function traverseTo(hash: string) {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new PopStateEvent('popstate', {state: null}));
}

const hashOf = (url: unknown) =>
  new URL(String(url), window.location.href).hash;

describe('Route history (integration)', () => {
  let now: number;
  let factories: EngineFactory[];
  let results: IEngineFactoryResult[];
  let lengthBefore: number;

  beforeEach(() => {
    vi.useFakeTimers();
    now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // animationInterval anchors to document.timeline when there is one
    Object.defineProperty(document, 'timeline', {
      value: undefined,
      configurable: true,
    });
    // ticks only: the manual frame scheduler delivers the display frames
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        callback(now);
        return 1;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    history.replaceState(null, '', '#');
    lengthBefore = history.length;
    factories = [];
    results = [];
    $('<div id="route-history-root"></div>').appendTo(document.body);
  });

  afterEach(async () => {
    for (const result of results) {
      await result.destroy().catch(() => {});
    }
    for (const factory of factories) {
      factory.destroy();
    }
    $('#route-history-root').remove();
    Reflect.deleteProperty(document, 'timeline');
    history.replaceState(null, '', '#');
    vi.useRealTimers();
  });

  function createEngine(
    configure?: (configuration: IEngineConfiguration) => void
  ): IEngineFactoryResult {
    const factory = new EngineFactory(new EligiusResourceImporter(), window, {
      routeHistory: true,
      engineOptions: {frameScheduler: createManualFrameScheduler().scheduler},
    });
    factories.push(factory);
    const configuration = createConfiguration();
    configure?.(configuration);
    const result = factory.createEngine(configuration);
    results.push(result);
    return result;
  }

  /** Advances the fake clock; ticks that fall due run, then their actions. */
  async function advance(ms: number) {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
    await settle();
  }

  async function advanceTicks(count: number) {
    for (let i = 0; i < count; i++) {
      await advance(TICK);
    }
  }

  const stageHas = (className: string) => $('#stage').hasClass(className);

  test("given '#/chapter-2' before createEngine, when await init() resolves, then the position is 20, ChapterTwo is active, the play state is 'stopped', the hash is '#/chapter-2' and history.length is unchanged", async () => {
    // given
    history.replaceState(null, '', '#/chapter-2');
    const {engine} = createEngine();

    // when
    await engine.init();
    // The deep link is the transport command right after init: init()
    // resolves first, and a command scheduled now runs after the deep link.
    // No clock time passes here, only promise callbacks.
    await settle();

    // then
    expect(engine.currentTimelineUri).toBe('main');
    expect(engine.position).toBe(20);
    expect(engine.currentRoute?.name).toBe('chapter-2');
    expect(stageHas('chapter-two')).toBe(true);
    expect(stageHas('intro')).toBe(false);
    expect(engine.playState).toBe('stopped');
    expect(location.hash).toBe('#/chapter-2');
    expect(history.length).toBe(lengthBefore);
  });

  test("given '#/appendix' and engine.init().then(() => engine.start()), when it settles, then extra plays from the appendix route", async () => {
    // given
    history.replaceState(null, '', '#/appendix');
    const {engine} = createEngine();

    // when
    await engine.init().then(() => engine.start());
    await settle();
    await advanceTicks(5);

    // then
    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.playState).toBe('playing');
    expect(engine.currentRoute?.name).toBe('appendix');
    expect(engine.position).toBeCloseTo(0.5, 9);
    expect($('#extra-stage').hasClass('appendix')).toBe(true);
    expect(stageHas('intro')).toBe(false);
    expect(location.hash).toBe('#/appendix');
    expect(history.length).toBe(lengthBefore);
  });

  test("given a started engine in intro, when playback crosses 20, then the hash becomes '#/chapter-2' and history.length is unchanged", async () => {
    // given
    const {engine} = createEngine();
    await engine.init();
    await settle();
    // the empty hash was tagged with the current route
    expect(location.hash).toBe('#/intro');
    await engine.start();
    await advanceTicks(199);
    expect(engine.position).toBeCloseTo(19.9, 9);
    expect(location.hash).toBe('#/intro');

    // when
    await advanceTicks(1);

    // then
    expect(engine.position).toBeCloseTo(20, 9);
    expect(engine.currentRoute?.name).toBe('chapter-2');
    expect(location.hash).toBe('#/chapter-2');
    expect(history.length).toBe(lengthBefore);
  });

  test("given an event action on 'timeline-route-change' that stops the engine when chapter-2 begins, when playback crosses 20, then the hash names the current route, also after the replace interval", async () => {
    // given: the event action runs inside the engine's routeChange emit, so
    // the stop's own route change reaches the adapter before the outer one
    const {engine} = createEngine(configuration => {
      configuration.eventActions = [
        {
          id: 'stop-at-chapter-2',
          name: 'StopAtChapterTwo',
          eventName: 'timeline-route-change',
          startOperations: [
            {
              id: 'stop-when',
              systemName: 'when',
              operationData: {
                expression: "$operationdata.eventArgs[0] == 'chapter-2'",
              },
            },
            {
              id: 'stop-broadcast',
              systemName: 'broadcastEvent',
              operationData: {
                eventName: 'timeline-stop-request',
                eventArgs: [],
              },
            },
            {id: 'stop-end-when', systemName: 'endWhen', operationData: {}},
          ],
        },
      ];
    });
    await engine.init();
    await settle();
    expect(location.hash).toBe('#/intro');
    await engine.start();
    await advanceTicks(199);

    // when
    await advanceTicks(1);

    // then
    expect(engine.playState).toBe('stopped');
    expect(engine.currentRoute?.name).toBe('intro');
    expect(location.hash).toBe('#/intro');
    await advance(1000);
    expect(location.hash).toBe('#/intro');
    expect(history.length).toBe(lengthBefore);
  });

  test("given the engine in chapter-2, when navigate('appendix') resolves, then the hash is '#/appendix' and history.length grew by 1", async () => {
    // given
    history.replaceState(null, '', '#/chapter-2');
    const {engine} = createEngine();
    await engine.init();
    await settle();
    expect(engine.currentRoute?.name).toBe('chapter-2');

    // when
    await engine.navigate('appendix');

    // then
    expect(engine.currentTimelineUri).toBe('extra');
    expect(location.hash).toBe('#/appendix');
    expect(history.length).toBe(lengthBefore + 1);
  });

  test("given the hash replaced with '#/chapter-2' and a popstate dispatched, when it settles, then currentTimelineUri is 'main', the position is 20 and the play state is kept", async () => {
    // given: playing on extra
    history.replaceState(null, '', '#/appendix');
    const {engine} = createEngine();
    await engine.init();
    await settle();
    await engine.start();
    await advanceTicks(3);
    expect(engine.currentTimelineUri).toBe('extra');
    const navigate = vi.spyOn(engine, 'navigate');

    // when
    traverseTo('#/chapter-2');
    await settle();

    // then
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('chapter-2', {history: 'none'});
    expect(engine.currentTimelineUri).toBe('main');
    expect(engine.position).toBe(20);
    expect(engine.playState).toBe('playing');
    expect(stageHas('chapter-two')).toBe(true);
    expect(location.hash).toBe('#/chapter-2');
    expect(history.length).toBe(lengthBefore);
  });

  test('given navigate, then a scrub back into intro, when Back to the intro entry is simulated, then the engine rewinds to 0', async () => {
    // given
    const {engine} = createEngine();
    await engine.init();
    await settle();
    await engine.navigate('chapter-2');
    expect(location.hash).toBe('#/chapter-2');
    expect(history.length).toBe(lengthBefore + 1);
    await engine.seek(5);
    expect(engine.currentRoute?.name).toBe('intro');
    expect(location.hash).toBe('#/intro');

    // when
    traverseTo('#/intro');
    await settle();

    // then
    expect(engine.position).toBe(0);
    expect(engine.currentRoute?.name).toBe('intro');
    expect(stageHas('intro')).toBe(true);
    expect(location.hash).toBe('#/intro');
    expect(history.length).toBe(lengthBefore + 1);
  });

  test("given a playing engine and a 'timelineComplete' listener that calls navigate('chapter-2'), when main reaches its natural end, then the engine plays on from 20 in chapter-2", async () => {
    // given
    const {engine} = createEngine();
    await engine.init();
    await settle();
    engine.on('timelineComplete', () => {
      void engine.navigate('chapter-2');
    });
    await engine.start();
    await engine.seek(59.8);
    await settle();

    // when: the end tick, then three more
    await advanceTicks(2);
    await settle();
    await advanceTicks(3);

    // then
    expect(engine.playState).toBe('playing');
    expect(engine.position).toBeCloseTo(20.3, 9);
    expect(engine.currentRoute?.name).toBe('chapter-2');
    expect(stageHas('chapter-two')).toBe(true);
    expect(stageHas('intro')).toBe(false);
    expect(location.hash).toBe('#/chapter-2');
  });

  test("given '#/chapter-2' and navigate('appendix') called before init() resolves, when both settle, then the engine is on appendix, the initial entry was replaced with the init route and '#/appendix' was pushed", async () => {
    // given
    history.replaceState(null, '', '#/chapter-2');
    const {engine} = createEngine();
    const writes: string[] = [];
    const replaceState = history.replaceState.bind(history);
    const pushState = history.pushState.bind(history);
    vi.spyOn(history, 'replaceState').mockImplementation((state, _, url) => {
      writes.push(`replace ${hashOf(url)}`);
      replaceState(state, '', url);
    });
    vi.spyOn(history, 'pushState').mockImplementation((state, _, url) => {
      writes.push(`push ${hashOf(url)}`);
      pushState(state, '', url);
    });

    // when: a click during init, before the deep link is read
    const initializing = engine.init();
    const navigating = engine.navigate('appendix');
    await initializing;
    await navigating;
    await settle();

    // then
    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.currentRoute?.name).toBe('appendix');
    expect(location.hash).toBe('#/appendix');
    expect(history.length).toBe(lengthBefore + 1);
    expect(writes).toEqual(['replace #/intro', 'push #/appendix']);
  });

  test('given a destroyed engine, when popstate is dispatched, then nothing navigates and the hash is unchanged, and a new engine can claim the window', async () => {
    // given
    const warn = vi.spyOn(console, 'warn');
    const first = createEngine();
    await first.engine.init();
    await settle();
    const navigate = vi.spyOn(first.engine, 'navigate');
    await first.destroy();

    // when
    traverseTo('#/chapter-2');
    await settle();
    await advance(1000);

    // then
    expect(navigate).not.toHaveBeenCalled();
    expect(location.hash).toBe('#/chapter-2');
    expect(history.length).toBe(lengthBefore);

    // and a new engine owns the window: it follows the deep link
    const second = createEngine();
    await second.engine.init();
    await settle();
    expect(second.engine.position).toBe(20);
    expect(second.engine.currentRoute?.name).toBe('chapter-2');
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('already owns the URL')
    );
  });

  test('given an event action on timeline-complete that navigates to the next chapter on another timeline, when chapter 1 ends, then the URL is replaced (no pushState) and history length is unchanged', async () => {
    // given: chaining chapters the documented way
    const {engine} = createEngine(configuration => {
      configuration.eventActions = [
        {
          id: 'next-chapter',
          name: 'NextChapter',
          eventName: 'timeline-complete',
          startOperations: [
            {
              id: 'next-chapter-navigate',
              systemName: 'navigateToRoute',
              operationData: {routeName: 'appendix'},
            },
          ],
        },
      ];
    });
    await engine.init();
    await settle();
    expect(location.hash).toBe('#/intro');
    const writes: string[] = [];
    const replaceState = history.replaceState.bind(history);
    const pushState = history.pushState.bind(history);
    vi.spyOn(history, 'replaceState').mockImplementation((state, _, url) => {
      writes.push(`replace ${hashOf(url)}`);
      replaceState(state, '', url);
    });
    const push = vi
      .spyOn(history, 'pushState')
      .mockImplementation((state, _, url) => {
        writes.push(`push ${hashOf(url)}`);
        pushState(state, '', url);
      });
    await engine.start();
    await engine.seek(59.8);
    await settle();

    // when: the end tick, then a few more past the replace interval
    await advanceTicks(2);
    await settle();
    await advanceTicks(5);

    // then: navigateToRoute ran synchronously inside the end callback, so
    // the next chapter plays on
    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.playState).toBe('playing');
    expect(engine.position).toBeCloseTo(0.5, 9);
    expect(engine.currentRoute?.name).toBe('appendix');
    expect($('#extra-stage').hasClass('appendix')).toBe(true);
    expect(location.hash).toBe('#/appendix');
    expect(push).not.toHaveBeenCalled();
    expect(writes).toContain('replace #/appendix');
    expect(history.length).toBe(lengthBefore);
  });

  test("given an event action on timeline-complete that waits before it navigates to the next chapter on another timeline, when chapter 1 ends, then the next chapter is reached but stays 'stopped' (the documented constraint)", async () => {
    // given: an asynchronous operation before navigateToRoute, so the
    // source has deactivated itself after its natural end by the time the
    // navigation takes the play state
    const {engine} = createEngine(configuration => {
      configuration.eventActions = [
        {
          id: 'next-chapter',
          name: 'NextChapter',
          eventName: 'timeline-complete',
          startOperations: [
            {
              id: 'next-chapter-wait',
              systemName: 'wait',
              operationData: {milliseconds: 50},
            },
            {
              id: 'next-chapter-navigate',
              systemName: 'navigateToRoute',
              operationData: {routeName: 'appendix'},
            },
          ],
        },
      ];
    });
    await engine.init();
    await settle();
    await engine.start();
    await engine.seek(59.8);
    await settle();

    // when
    await advanceTicks(2);
    await settle();
    await advanceTicks(5);

    // then
    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.currentRoute?.name).toBe('appendix');
    expect(engine.playState).toBe('stopped');
    expect(engine.position).toBe(0);
    expect(location.hash).toBe('#/appendix');
  });

  test("given '#/appendix' and an event action on timeline-route-change that skips intro by navigating to chapter-2, when await init() settles, then the deep link wins: the engine is on appendix and the hash is '#/appendix'", async () => {
    // given: the action runs on the engine's own 'init' route change, before
    // the adapter reads the hash, and queues an automatic (replace)
    // navigation
    history.replaceState(null, '', '#/appendix');
    const warn = vi.spyOn(console, 'warn');
    const {engine} = createEngine(configuration => {
      configuration.eventActions = [
        {
          id: 'skip-intro',
          name: 'SkipIntro',
          eventName: 'timeline-route-change',
          startOperations: [
            {
              id: 'skip-intro-when',
              systemName: 'when',
              operationData: {
                expression: "$operationdata.eventArgs[0] == 'intro'",
              },
            },
            {
              id: 'skip-intro-navigate',
              systemName: 'navigateToRoute',
              operationData: {routeName: 'chapter-2'},
            },
            {
              id: 'skip-intro-end-when',
              systemName: 'endWhen',
              operationData: {},
            },
          ],
        },
      ];
    });
    const push = vi.spyOn(history, 'pushState');

    // when
    await engine.init();
    await settle();
    await advance(1000);

    // then
    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.currentRoute?.name).toBe('appendix');
    expect($('#extra-stage').hasClass('appendix')).toBe(true);
    expect(location.hash).toBe('#/appendix');
    expect(push).not.toHaveBeenCalled();
    expect(history.length).toBe(lengthBefore);
    expect(warn).not.toHaveBeenCalled();
  });
});
