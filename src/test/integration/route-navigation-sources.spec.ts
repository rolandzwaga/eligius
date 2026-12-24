import type {
  IEngineConfiguration,
  IOperationConfiguration,
  ITimelineActionConfiguration,
  ITimelineConfiguration,
  ITimelineProviderSettings,
  TRouteConfiguration,
} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import type {TOperationData} from '@operation/types.ts';
import {
  emitMediaEvent,
  getVideoElement,
  type IMediaElementStubs,
  installMediaElementStubs,
  makeReady,
} from '@test/fixtures/video-element-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEligiusEngine, IEngineFactoryResult} from '@/types.ts';

/**
 * Routes on the built-in position sources other than RafPositionSource
 * (roadmap 009, increment 1.13, hypothesis H4): `engine.navigate` on a real
 * EngineFactory engine with the real EligiusResourceImporter and the real
 * VideoPositionSource, ScrollPositionSource and KeyboardStepSource. Only
 * animationInterval is mocked, so a RAF timeline plays without a clock;
 * jsdom media and scroll geometry come from the fixtures and helpers below.
 *
 * Source limitations these specs pin down (for the README, increment 1.14):
 *
 * - VideoPositionSource: the route is checked against the media duration at
 *   run time; the resolver cannot check a mediaplayer timeline, so a route
 *   beyond the media duration only fails when `navigate` runs (it rejects
 *   and changes nothing). A navigate while the video is inactive sets
 *   `currentTime` and resolves only after the media fires `seeked`. A
 *   playing engine that navigates to a video timeline reaches and announces
 *   the route before the video starts; when the browser blocks autoplay
 *   (`play()` rejects with `NotAllowedError`), `navigate` rejects with that
 *   error and the engine stays stopped at the route: the host calls
 *   `start()` again from a user gesture. Deep links never autoplay, because
 *   a navigate from a stopped engine does not start playback. While playing,
 *   the video reports its position on `timeupdate` (about 4 Hz), so a route
 *   crossed by playback is announced up to about 250 ms late.
 * - ScrollPositionSource: navigate scrolls the element instantly (top =
 *   position * (scrollHeight - clientHeight) / duration), also while the
 *   engine is stopped. Without layout (nothing to scroll, as before the
 *   content is laid out) nothing scrolls, but the engine position is pinned
 *   to the route and stays there when the engine starts, until the user
 *   scrolls. Every user scroll across a route is `'playback'`, so it
 *   replaces the history entry.
 * - KeyboardStepSource: navigate only stores the position (nothing moves).
 *   `start()` reports that position, and every key press after it, also the
 *   first, is dispatched as a step from there: actions that start and end
 *   inside one step run. Key steps across a route are `'playback'`
 *   (replace), not navigation (push).
 */
const raf = vi.hoisted(() => ({
  callback: null as ((elapsed: number) => void) | null,
}));

vi.mock('@util/animation-interval.ts', () => ({
  animationInterval: vi.fn(
    (
      _ms: number,
      _signal: AbortSignal,
      callback: (elapsed: number) => void
    ) => {
      raf.callback = callback;
    }
  ),
}));

let opId = 0;
function op(
  systemName: string,
  operationData: TOperationData = {}
): IOperationConfiguration<TOperationData> {
  opId++;
  return {id: `op-${opId}`, systemName, operationData};
}

/** A timeline action that broadcasts `probe` `<name>-start` and `<name>-end`. */
function probeAction(
  name: string,
  start: number,
  end: number
): ITimelineActionConfiguration {
  return {
    id: `action-${name}`,
    name,
    duration: {start, end},
    startOperations: [
      op('broadcastEvent', {eventName: 'probe', eventArgs: [`${name}-start`]}),
    ],
    endOperations: [
      op('broadcastEvent', {eventName: 'probe', eventArgs: [`${name}-end`]}),
    ],
  };
}

function timeline(
  uri: string,
  type: ITimelineConfiguration['type'],
  duration: number,
  timelineActions: ITimelineActionConfiguration[]
): ITimelineConfiguration {
  return {
    id: `t-${uri}`,
    uri,
    type,
    duration,
    loop: false,
    selector: '#stage',
    timelineActions,
  };
}

const VIDEO_SETTINGS: ITimelineProviderSettings = {
  positionSource: {
    systemName: 'VideoPositionSource',
    selector: '#video-container',
    sources: [{src: 'movie.mp4', type: 'video/mp4'}],
  },
};

const RAF_SETTINGS: ITimelineProviderSettings = {
  positionSource: {systemName: 'RafPositionSource', tickInterval: 100},
  container: {systemName: 'DomContainerProvider', selector: '#stage'},
};

function createConfig(
  timelines: ITimelineConfiguration[],
  routes: TRouteConfiguration[],
  timelineProviderSettings: IEngineConfiguration['timelineProviderSettings']
): IEngineConfiguration {
  return {
    id: 'route-navigation-sources',
    engine: {systemName: 'EligiusEngine'},
    timelineProviderSettings,
    containerSelector: '#engine-root',
    cssFiles: [],
    language: 'en-US',
    layoutTemplate: '<div id="stage"></div><div id="video-container"></div>',
    availableLanguages: [],
    initActions: [],
    actions: [],
    timelines,
    routes,
  };
}

/** Lets the promise chains of transport commands and actions finish. */
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

/** Records whether a promise has settled, without handling its outcome. */
function trackSettlement(promise: Promise<unknown>): {settled: boolean} {
  const state = {settled: false};
  promise.then(
    () => {
      state.settled = true;
    },
    () => {
      state.settled = true;
    }
  );
  return state;
}

/**
 * Records the transport events of an engine by name, and routeChange with
 * its route names, cause and history mode.
 */
function recordEvents(engine: IEligiusEngine): string[] {
  const log: string[] = [];
  engine.on('seekStart', () => log.push('seekStart'));
  engine.on('routeChange', (route, previous, cause, history) =>
    log.push(
      `routeChange(${route?.name},${previous?.name},${cause},${history})`
    )
  );
  return log;
}

/**
 * Gives a jsdom element a scroll geometry and a `scrollTo` (jsdom has
 * none). With layout, `scrollTo` moves the offset, clamped to the
 * scrollable range, and fires a scroll event, like an instant browser
 * scroll; without layout there is nothing to scroll and it does nothing.
 */
function makeScrollable(
  element: HTMLElement,
  scrollHeight: number,
  clientHeight: number
) {
  let scrollTop = 0;
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    value: scrollHeight,
  });
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    value: clientHeight,
  });
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value;
    },
  });
  const scrollTo = vi.fn((options: ScrollToOptions) => {
    const max = Math.max(0, scrollHeight - clientHeight);
    const top = Math.max(0, Math.min(options.top ?? scrollTop, max));
    if (top !== scrollTop) {
      scrollTop = top;
      element.dispatchEvent(new Event('scroll'));
    }
  });
  element.scrollTo = scrollTo as unknown as typeof element.scrollTo;
  return scrollTo;
}

/** Presses a key with real keydown and keyup events, as a browser would. */
function press(key: string) {
  for (const type of ['keydown', 'keyup']) {
    document.body.dispatchEvent(new KeyboardEvent(type, {key, bubbles: true}));
  }
}

describe('Route navigation on the built-in position sources (integration)', () => {
  let media: IMediaElementStubs;
  let eventbus: Eventbus;
  let factory: EngineFactory;
  let result: IEngineFactoryResult | undefined;
  let probes: string[];

  beforeEach(() => {
    media = installMediaElementStubs();
    raf.callback = null;
    $('<div id="engine-root"></div>').appendTo(document.body);
    $('<div id="scroller"></div>').appendTo(document.body);
    eventbus = new Eventbus();
    factory = new EngineFactory(new EligiusResourceImporter(), window, {
      eventbus,
    });
    probes = [];
    eventbus.on('probe' as any, (label: string) => probes.push(label));
    result = undefined;
  });

  afterEach(async () => {
    if (result) {
      await result.destroy().catch(() => {});
    }
    factory.destroy();
    $('#engine-root, #scroller').remove();
  });

  function takeProbes() {
    return probes.splice(0);
  }

  function create(config: IEngineConfiguration) {
    result = factory.createEngine(config);
    return result;
  }

  describe('VideoPositionSource', () => {
    /**
     * `movie` (mediaplayer): Opening 0 to 12, Middle 12 to 30; routes
     * `opening`@0, `middle` (the start of Middle) and `credits`@40.
     */
    function videoConfig() {
      return createConfig(
        [
          timeline('movie', 'mediaplayer', 60, [
            probeAction('Opening', 0, 12),
            probeAction('Middle', 12, 30),
          ]),
        ],
        [
          {name: 'opening', timelineUri: 'movie', position: 0},
          {name: 'middle', timelineUri: 'movie', action: 'Middle'},
          {name: 'credits', timelineUri: 'movie', position: 40},
        ],
        {mediaplayer: VIDEO_SETTINGS}
      );
    }

    /** Creates and initialises the engine; the media loads `duration`. */
    async function initVideoEngine(duration: number) {
      const created = create(videoConfig());
      const initializing = created.engine.init();
      const video = await vi.waitFor(() => getVideoElement());
      makeReady(video, {duration});
      await initializing;
      await flush();
      return {...created, video};
    }

    test("given a video timeline after canplay, when navigate to a route at 12 is called while inactive, then video.currentTime is 12 after 'seeked' and the route's actions are active", async () => {
      // given
      const {engine, video} = await initVideoEngine(60);
      expect(engine.playState).toBe('stopped');
      takeProbes();

      // when
      const navigating = engine.navigate('middle');
      const navigation = trackSettlement(navigating);
      await vi.waitFor(() => expect(video.currentTime).toBe(12));
      await flush();

      // then: the navigation waits for the media
      expect(navigation.settled).toBe(false);
      expect(takeProbes()).toEqual([]);

      emitMediaEvent(video, 'seeked');
      await navigating;
      await flush();

      expect(video.currentTime).toBe(12);
      expect(engine.position).toBe(12);
      expect(engine.currentRoute?.name).toBe('middle');
      expect(takeProbes()).toEqual(['Middle-start']);
      expect(engine.playState).toBe('stopped');
      expect(media.play).not.toHaveBeenCalled();
    });

    test('given a 30 s video and a route at 40, when navigate is called, then it rejects and nothing changed', async () => {
      // given
      const {engine, video} = await initVideoEngine(30);
      const log = recordEvents(engine);
      const routeBefore = engine.currentRoute;
      takeProbes();

      // when
      await expect(engine.navigate('credits')).rejects.toThrow(
        "EligiusEngine.navigate('credits'): route 'credits' at 40s is beyond the timeline duration of 30s of timeline 'movie'"
      );
      await flush();

      // then
      expect(log).toEqual([]);
      expect(engine.position).toBe(0);
      expect(engine.currentRoute).toBe(routeBefore);
      expect(engine.currentRoute?.name).toBe('opening');
      expect(video.currentTime).toBe(0);
      expect(takeProbes()).toEqual([]);
      expect(engine.playState).toBe('stopped');
    });

    test('given a playing animation timeline and a video timeline whose play() rejects NotAllowedError, when navigate to the video route settles, then it rejects and currentRoute is the video route', async () => {
      // given: `main` (animation, RAF) plays; `movie` (mediaplayer) has the
      // route `feature` at 8, inside Feature (5 to 20)
      const blocked = new DOMException('autoplay blocked', 'NotAllowedError');
      media.play.mockRejectedValue(blocked);
      const {engine} = create(
        createConfig(
          [
            timeline('main', 'animation', 60, [probeAction('Intro', 0, 30)]),
            timeline('movie', 'mediaplayer', 60, [
              probeAction('Feature', 5, 20),
            ]),
          ],
          [
            {name: 'intro', timelineUri: 'main', position: 0},
            {name: 'feature', timelineUri: 'movie', position: 8},
          ],
          {animation: RAF_SETTINGS, mediaplayer: VIDEO_SETTINGS}
        )
      );
      await engine.init();
      await engine.start();
      raf.callback?.(100);
      await flush();
      expect(engine.playState).toBe('playing');
      expect(engine.currentTimelineUri).toBe('main');
      expect(takeProbes()).toEqual(['Intro-start']);
      const log = recordEvents(engine);

      // when: the video loads during the navigation, then seeks to 8
      const navigating = engine.navigate('feature');
      const outcome = navigating.then(
        () => undefined,
        (error: unknown) => error
      );
      const video = await vi.waitFor(() => getVideoElement());
      makeReady(video, {duration: 60});
      await vi.waitFor(() => expect(video.currentTime).toBe(8));
      emitMediaEvent(video, 'seeked');
      const error = await outcome;
      await flush();

      // then
      expect(error).toBe(blocked);
      expect(media.play).toHaveBeenCalledTimes(1);
      expect(engine.currentTimelineUri).toBe('movie');
      expect(engine.currentRoute?.name).toBe('feature');
      expect(engine.position).toBe(8);
      expect(log).toEqual(['routeChange(feature,intro,navigate,push)']);
      expect(takeProbes()).toEqual(['Intro-end', 'Feature-start']);
      // the video could not start: the engine stays stopped at the route
      expect(engine.playState).toBe('stopped');
    });
  });

  describe('ScrollPositionSource', () => {
    /** `story` (100 s) scrolled by #scroller: Part 0 to 40, Half 50 to 70. */
    function scrollConfig() {
      return createConfig(
        [
          timeline('story', 'animation', 100, [
            probeAction('Part', 0, 40),
            probeAction('Half', 50, 70),
          ]),
        ],
        [
          {name: 'top', timelineUri: 'story', position: 0},
          {name: 'half', timelineUri: 'story', action: 'Half'},
        ],
        {
          animation: {
            positionSource: {
              systemName: 'ScrollPositionSource',
              selector: '#scroller',
            },
            container: {systemName: 'DomContainerProvider', selector: '#stage'},
          },
        }
      );
    }

    const scroller = () =>
      document.querySelector<HTMLElement>('#scroller') as HTMLElement;

    test('given a scroll timeline with scrollHeight 2000 and clientHeight 1000 over 100 s, when navigate to a route at 50 resolves, then scrollTo was called with top 500', async () => {
      // given
      const scrollTo = makeScrollable(scroller(), 2000, 1000);
      const {engine} = create(scrollConfig());
      await engine.init();
      takeProbes();

      // when
      await engine.navigate('half');
      await flush();

      // then
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({top: 500, behavior: 'instant'});
      expect(scroller().scrollTop).toBe(500);
      expect(engine.position).toBe(50);
      expect(engine.currentRoute?.name).toBe('half');
      expect(takeProbes()).toEqual(['Half-start']);
      expect(engine.playState).toBe('stopped');
    });

    test('given a scroll element without layout, when navigate to a route at 50 resolves, then engine.position is 50 and the scroll offset is unchanged', async () => {
      // given: no layout, so there is nothing to scroll
      const scrollTo = makeScrollable(scroller(), 0, 0);
      const {engine} = create(scrollConfig());
      await engine.init();
      takeProbes();

      // when
      await engine.navigate('half');
      await flush();

      // then
      expect(engine.position).toBe(50);
      expect(scroller().scrollTop).toBe(0);
      expect(scrollTo).toHaveBeenCalledWith({top: 0, behavior: 'instant'});
      expect(engine.currentRoute?.name).toBe('half');
      expect(takeProbes()).toEqual(['Half-start']);

      // and the position stays pinned to the route when the engine starts
      await engine.start();
      await flush();
      expect(engine.playState).toBe('playing');
      expect(engine.position).toBe(50);
      expect(engine.currentRoute?.name).toBe('half');
      expect(takeProbes()).toEqual([]);
    });

    test('given a route between two pixels, when a scroll snap rests on the pixel before it, then the route is current and its action has started', async () => {
      // given: 777 px over 100 s, so the route at 50 s is at 388.5 px
      makeScrollable(scroller(), 1777, 1000);
      const {engine} = create(scrollConfig());
      await engine.init();
      await engine.start();
      await flush();
      takeProbes();
      const log = recordEvents(engine);

      // when
      scroller().scrollTop = 388;
      scroller().dispatchEvent(new Event('scroll'));
      await flush();

      // then
      expect(engine.position).toBe(50);
      expect(engine.currentRoute?.name).toBe('half');
      expect(log).toEqual(['routeChange(half,top,playback,replace)']);
      expect(takeProbes()).toEqual(['Part-end', 'Half-start']);
    });

    test('given two scroll timelines with their own routes, when the engine has switched to the second, then its routes are the ones a scroll lands on', async () => {
      // given: the same scroller for both, 777 px over 100 s
      makeScrollable(scroller(), 1777, 1000);
      const config = scrollConfig();
      config.timelines.push(timeline('sequel', 'animation', 100, []));
      config.routes?.push({name: 'later', timelineUri: 'sequel', position: 70});
      const {engine} = create(config);
      await engine.init();
      await engine.start();
      await engine.switchTimeline('sequel');
      await flush();

      // when: 'half' of the first timeline is at 388.5 px
      scroller().scrollTop = 388;
      scroller().dispatchEvent(new Event('scroll'));
      const nearFirstRoute = engine.position;
      // 'later' is at 543.9 px
      scroller().scrollTop = 543;
      scroller().dispatchEvent(new Event('scroll'));

      // then
      expect(nearFirstRoute).toBeCloseTo(49.936, 3);
      expect(engine.position).toBe(70);
      expect(engine.currentRoute?.name).toBe('later');
    });
  });

  describe('stop() after a navigation while nothing plays', () => {
    function rafConfig() {
      return createConfig(
        [
          timeline('show', 'animation', 10, [
            probeAction('Intro', 0, 4),
            probeAction('Main', 4, 8),
          ]),
        ],
        [
          {name: 'intro', timelineUri: 'show', position: 0},
          {name: 'main', timelineUri: 'show', action: 'Main'},
        ],
        {animation: RAF_SETTINGS}
      );
    }

    test('given an engine that never played and stands on a route, when stop() is called, then the position is 0 and start() plays from 0', async () => {
      // given
      const {engine} = create(rafConfig());
      await engine.init();
      await engine.navigate('main');
      await flush();
      expect(engine.position).toBe(4);
      takeProbes();

      // when
      await engine.stop();

      // then
      expect(engine.position).toBe(0);
      expect(engine.currentRoute?.name).toBe('intro');
      expect(takeProbes()).toEqual(['Main-end']);

      await engine.start();
      await flush();
      expect(engine.position).toBe(0);
      expect(takeProbes()).toEqual(['Intro-start']);
    });

    test('given a timeline that has ended and was sought back, when stop() is called, then the position is 0', async () => {
      // given
      const {engine} = create(rafConfig());
      await engine.init();
      await engine.start();
      raf.callback?.(10000);
      await flush();
      expect(engine.playState).toBe('stopped');
      await engine.seek(5);
      expect(engine.position).toBe(5);

      // when
      await engine.stop();

      // then
      expect(engine.position).toBe(0);
      expect(engine.currentRoute?.name).toBe('intro');
    });
  });

  describe('KeyboardStepSource', () => {
    /**
     * `steps` (10 s, step 1): Before 0 to 5, AtFive 5 to 6, Blip 5.2 to 5.8
     * (inside one step), Six 6 to 10.
     */
    function keyboardConfig(routes: TRouteConfiguration[]) {
      return createConfig(
        [
          timeline('steps', 'animation', 10, [
            probeAction('Before', 0, 5),
            probeAction('AtFive', 5, 6),
            probeAction('Blip', 5.2, 5.8),
            probeAction('Six', 6, 10),
          ]),
        ],
        routes,
        {
          animation: {
            positionSource: {
              systemName: 'KeyboardStepSource',
              verticalMode: 'disabled',
              stepSize: 1,
            },
            container: {systemName: 'DomContainerProvider', selector: '#stage'},
          },
        }
      );
    }

    test('given a keyboard timeline with step 1 navigated to a route at 5 and started, when the right arrow is pressed, then the position is 6 and the actions covering 6 are active', async () => {
      // given
      const {engine} = create(
        keyboardConfig([
          {name: 'start', timelineUri: 'steps', position: 0},
          {name: 'five', timelineUri: 'steps', position: 5},
        ])
      );
      await engine.init();
      await engine.navigate('five');
      await flush();
      expect(engine.position).toBe(5);
      expect(takeProbes()).toEqual(['AtFive-start']);
      await engine.start();
      await flush();
      expect(engine.position).toBe(5);
      expect(takeProbes()).toEqual([]);

      // when
      press('ArrowRight');
      await flush();

      // then: the source reported 5 when it started, so the first press is
      // dispatched like any other step and Blip (inside the step) runs
      expect(engine.position).toBe(6);
      expect(takeProbes()).toEqual([
        'AtFive-end',
        'Blip-start',
        'Blip-end',
        'Six-start',
      ]);
    });

    test('given a keyboard timeline with an action at 0, when the engine starts, then the action has started once without a key press', async () => {
      const {engine} = create(keyboardConfig([]));
      await engine.init();
      expect(takeProbes()).toEqual([]);

      await engine.start();
      await flush();

      expect(engine.position).toBe(0);
      expect(takeProbes()).toEqual(['Before-start']);
    });

    test('given a started keyboard timeline, when it stops and starts again, then the action at 0 ends and starts once more', async () => {
      const {engine} = create(keyboardConfig([]));
      await engine.init();
      await engine.start();
      press('ArrowRight');
      await flush();
      takeProbes();

      await engine.stop();
      await flush();
      expect(takeProbes()).toEqual(['Before-end']);
      await engine.start();
      await flush();

      expect(engine.position).toBe(0);
      expect(takeProbes()).toEqual(['Before-start']);
    });

    test('given a paused keyboard timeline, when it resumes, then no action starts or ends again', async () => {
      const {engine} = create(keyboardConfig([]));
      await engine.init();
      await engine.start();
      press('ArrowRight');
      engine.pause();
      await flush();
      takeProbes();

      await engine.start();
      await flush();

      expect(engine.position).toBe(1);
      expect(takeProbes()).toEqual([]);
    });

    test('given a host that seeks to engine.position on start (the workaround of older Eligian bundles), when the engine starts, resumes and restarts, then every action still starts once', async () => {
      const {engine} = create(
        keyboardConfig([{name: 'start', timelineUri: 'steps', position: 0}])
      );
      await engine.init();
      const log = recordEvents(engine);
      engine.on('start', () => {
        void engine.seek(engine.position);
      });

      await engine.start();
      await flush();
      expect(takeProbes()).toEqual(['Before-start']);

      press('ArrowRight');
      engine.pause();
      await engine.start();
      await flush();
      expect(engine.position).toBe(1);
      expect(takeProbes()).toEqual([]);

      await engine.stop();
      await engine.start();
      await flush();
      expect(engine.position).toBe(0);
      expect(takeProbes()).toEqual(['Before-end', 'Before-start']);
      // the seeks ran, and moved no route
      expect(log).toEqual(['seekStart', 'seekStart', 'seekStart']);
    });

    test("given a keyboard timeline in route a at 4 with route b at 5, when the right arrow is pressed, then routeChange(b, a, 'playback', 'replace') fires", async () => {
      // given
      const {engine} = create(
        keyboardConfig([
          {name: 'a', timelineUri: 'steps', position: 4},
          {name: 'b', timelineUri: 'steps', position: 5},
        ])
      );
      await engine.init();
      await engine.navigate('a');
      await engine.start();
      await flush();
      expect(engine.currentRoute?.name).toBe('a');
      const log = recordEvents(engine);

      // when
      press('ArrowRight');
      await flush();

      // then
      expect(engine.position).toBe(5);
      expect(log).toEqual(['routeChange(b,a,playback,replace)']);

      // and a later step that stays in b reports nothing
      press('ArrowRight');
      await flush();
      expect(engine.position).toBe(6);
      expect(log).toEqual(['routeChange(b,a,playback,replace)']);
    });
  });
});
