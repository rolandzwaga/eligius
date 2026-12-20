import {EngineInputAdapter} from '@adapters/engine-input-adapter.ts';
import {claimWindow, releaseWindow} from '@adapters/url-owner-registry.ts';
import type {IEngineConfiguration} from '@configuration/types.ts';
import {createManualFrameScheduler} from '@test/fixtures/frame-scheduler-factory.ts';
import {trackEventListeners} from '@test/fixtures/video-element-factory.ts';
import {DomContainerProvider} from '@timelineproviders/container-providers/dom-container-provider.ts';
import {SimplePlaylist} from '@timelineproviders/playlist/simple-playlist.ts';
import {RafPositionSource} from '@timelineproviders/position-sources/raf-position-source.ts';
import {ScrollPositionSource} from '@timelineproviders/position-sources/scroll-position-source.ts';
import {beforeEach, describe, expect, type TestContext, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactory, ISimpleResourceImporter} from '@/types.ts';

class MockImporter {
  import(name: string) {
    const modules: Record<string, any> = {
      EligiusEngine: {EligiusEngine: MockEngine},
      MockTimelineProvider: {MockTimelineProvider: MockTimelineProvider},
      RafPositionSource: {RafPositionSource},
      ScrollPositionSource: {ScrollPositionSource},
      DomContainerProvider: {DomContainerProvider},
      SimplePlaylist: {SimplePlaylist},
    };
    return modules[name] || {};
  }
}

class MockEngine {
  config: any;
  eventbus: any;
  provider: any;
  languageManager: any;
  options: any;
  destroyCalled = false;

  constructor(
    config: any,
    eventbus: any,
    provider: any,
    languageManager: any,
    _providersByUri?: any,
    _localesReady?: any,
    options?: any
  ) {
    this.config = config;
    this.eventbus = eventbus;
    this.provider = provider;
    this.languageManager = languageManager;
    this.options = options;
  }

  on(_event: string, _handler: (...args: any[]) => void): () => void {
    return () => {};
  }

  async destroy() {
    this.destroyCalled = true;
    // The real engine calls languageManager.destroy() here
    // We simulate this to test that the factory doesn't double-destroy
    this.languageManager.destroy();
  }
}

class MockTimelineProvider {}

type EngineFactorySuiteContext = {
  importer: ISimpleResourceImporter;
  windowRef: any;
  factory: IEngineFactory;
} & TestContext;

function createMockWindow(): any {
  return {
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

function withContext<T>(_ctx: unknown): asserts _ctx is T {}
describe<EngineFactorySuiteContext>('EngineFactory', () => {
  beforeEach(context => {
    withContext<EngineFactorySuiteContext>(context);

    context.importer = new MockImporter();
    context.windowRef = createMockWindow();
    context.factory = new EngineFactory(context.importer, context.windowRef);
  });
  test<EngineFactorySuiteContext>('should create factory instance', context => {
    const {factory} = context;

    expect(factory).toBeDefined();
    expect(factory.createEngine).toBeInstanceOf(Function);
    expect(factory.destroy).toBeInstanceOf(Function);
  });

  test<EngineFactorySuiteContext>('should create the engine with expected structure', context => {
    const {factory} = context;

    const config: IEngineConfiguration = {
      id: 'testEngine',
      containerSelector: 'containerSelector',
      layoutTemplate: 'layoutTemplate',
      cssFiles: [],
      availableLanguages: [],
      engine: {
        systemName: 'EligiusEngine',
      },
      actions: [],
      initActions: [],
      timelineProviderSettings: {
        animation: {
          positionSource: {systemName: 'RafPositionSource'},
        },
      },
      timelines: [
        {
          id: 'test-timeline',
          uri: 'test-uri',
          type: 'animation',
          duration: 60, // 60 seconds
          loop: false,
          selector: '.test',
          timelineActions: [],
        },
      ],
      language: 'en-US',
    };

    const result = factory.createEngine(config);

    // Verify the result contains expected properties
    expect(result).toBeDefined();
    expect(result.engine).toBeDefined();
    expect(result.eventbus).toBeDefined();
    expect(result.localeManager).toBeDefined();
    expect(result.destroy).toBeInstanceOf(Function);
  });

  describe('regression tests', () => {
    function createMinimalConfig(): IEngineConfiguration {
      return {
        id: 'testEngine',
        containerSelector: 'containerSelector',
        layoutTemplate: 'layoutTemplate',
        cssFiles: [],
        availableLanguages: [],
        engine: {
          systemName: 'EligiusEngine',
        },
        actions: [],
        initActions: [],
        timelineProviderSettings: {
          animation: {
            positionSource: {systemName: 'RafPositionSource'},
          },
        },
        timelines: [
          {
            id: 'test-timeline',
            uri: 'test-uri',
            type: 'animation',
            duration: 60,
            loop: false,
            selector: '.test',
            timelineActions: [],
          },
        ],
        language: 'en-US',
      };
    }

    describe('destroy should not double-destroy localeManager', () => {
      test<EngineFactorySuiteContext>('should not call localeManager.destroy() from factory since engine already does it', async context => {
        const {factory} = context;
        const config = createMinimalConfig();

        const result = factory.createEngine(config);

        // Spy on the localeManager's destroy method
        const destroySpy = vi.spyOn(result.localeManager, 'destroy');

        // Call the factory's destroy function
        await result.destroy();

        // localeManager.destroy() should only be called once
        // (either by engine or by factory, not both)
        expect(destroySpy).toHaveBeenCalledTimes(1);
      });
    });

    describe('import error handling', () => {
      test<EngineFactorySuiteContext>('should throw descriptive error when engine systemName import fails', context => {
        const badImporter = {
          import: (_name: string) => ({}), // Returns empty object, no matching key
        };
        const factory = new EngineFactory(badImporter, context.windowRef);
        const config = createMinimalConfig();

        expect(() => factory.createEngine(config)).toThrow(
          /Failed to import.*EligiusEngine/
        );
      });
    });

    describe('factory destroy cleanup', () => {
      test<EngineFactorySuiteContext>('given an engine with action ShowMenu and an event action, when the factory is destroyed, then its eventbus registrations are removed', context => {
        const {factory} = context;
        const config: IEngineConfiguration = {
          ...createMinimalConfig(),
          actions: [
            {
              id: 'show-menu',
              name: 'ShowMenu',
              startOperations: [],
              endOperations: [],
            },
          ],
          eventActions: [
            {
              id: 'on-trigger',
              name: 'OnTrigger',
              eventName: 'probe-trigger',
              startOperations: [],
            },
          ],
        };
        const {services} = factory.createEngine(config);
        expect(services.getAction('ShowMenu').name).toBe('ShowMenu');
        expect((factory as any)._eventRemovers.size).toBeGreaterThan(0);

        factory.destroy();

        expect((factory as any)._eventRemovers.size).toBe(0);
        expect(() => factory.destroy()).not.toThrow();
      });
    });
  });

  describe('frame scheduler', () => {
    const realEngineImporter: ISimpleResourceImporter = {
      import(name: string) {
        const modules: Record<string, any> = {
          EligiusEngine: {EligiusEngine},
          RafPositionSource: {RafPositionSource},
        };
        return modules[name] || {};
      },
    };

    function createFrameConfig(): IEngineConfiguration {
      return {
        id: 'frameEngine',
        containerSelector: '#frame-root',
        layoutTemplate: '',
        cssFiles: [],
        availableLanguages: [],
        engine: {systemName: 'EligiusEngine'},
        actions: [],
        initActions: [],
        timelineProviderSettings: {
          animation: {positionSource: {systemName: 'RafPositionSource'}},
        },
        timelines: [
          {
            id: 'frame-timeline',
            uri: 'frame-uri',
            type: 'animation',
            duration: 10,
            loop: false,
            selector: '',
            timelineActions: [],
          },
        ],
        language: 'en-US',
      };
    }

    function createFrameWindow() {
      return {
        addEventListener: () => {},
        removeEventListener: () => {},
        requestAnimationFrame: vi.fn((_callback: FrameRequestCallback) => 7),
        cancelAnimationFrame: vi.fn(),
      };
    }

    test('given a factory window with requestAnimationFrame spies, when an engine subscribes to frames, then that window requestAnimationFrame is called', async () => {
      const globalRequest = vi.fn(() => 1);
      vi.stubGlobal('requestAnimationFrame', globalRequest);
      const frameWindow = createFrameWindow();
      const factory = new EngineFactory(
        realEngineImporter,
        frameWindow as unknown as Window
      );
      const {engine, destroy} = factory.createEngine(createFrameConfig());

      engine.onFrame(() => {});

      expect(frameWindow.requestAnimationFrame).toHaveBeenCalledTimes(1);
      expect(globalRequest).not.toHaveBeenCalled();

      await destroy();
      expect(frameWindow.cancelAnimationFrame).toHaveBeenCalledWith(7);
    });

    test('given engineOptions.frameScheduler, when an engine subscribes, then that scheduler is used and the window one is not', async () => {
      const manual = createManualFrameScheduler();
      const frameWindow = createFrameWindow();
      const factory = new EngineFactory(
        realEngineImporter,
        frameWindow as unknown as Window,
        {engineOptions: {frameScheduler: manual.scheduler, maxCatchUp: 1}}
      );
      const {engine, destroy} = factory.createEngine(createFrameConfig());

      engine.onFrame(() => {});

      expect(manual.pending()).toBe(1);
      expect(frameWindow.requestAnimationFrame).not.toHaveBeenCalled();

      await destroy();
    });

    test('given a factory window without requestAnimationFrame, when an engine subscribes to frames, then it throws naming engineOptions.frameScheduler', async () => {
      const factory = new EngineFactory(
        realEngineImporter,
        createMockWindow() as unknown as Window
      );
      const {engine, destroy} = factory.createEngine(createFrameConfig());

      expect(() => engine.onFrame(() => {})).toThrow(
        'EngineFactory: the factory window has no requestAnimationFrame; pass options.engineOptions.frameScheduler'
      );

      await destroy();
    });

    test('given a factory window whose time origin is 5000 ms after the global one (an iframe), when its animation frame fires at 100, then the frame callback receives the global timestamp 5100', () => {
      // given
      const callbacks: FrameRequestCallback[] = [];
      const frameWindow = {
        ...createFrameWindow(),
        requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => {
          callbacks.push(callback);
          return callbacks.length;
        }),
        performance: {timeOrigin: performance.timeOrigin + 5000},
      };
      const factory = new EngineFactory(
        new MockImporter(),
        frameWindow as unknown as Window
      );
      const {engine} = factory.createEngine(createFrameConfig());
      const {frameScheduler} = (engine as unknown as MockEngine).options;
      const received: number[] = [];
      const onFrame = (time: number) => received.push(time);

      // when
      frameScheduler.requestFrame(onFrame);
      frameScheduler.requestFrame(onFrame);
      callbacks.forEach(callback => callback(100));

      // then
      expect(received).toHaveLength(2);
      expect(received[0]).toBeCloseTo(5100, 6);
      // one wrapper per callback, so a running clock does not allocate
      expect(callbacks[0]).toBe(callbacks[1]);
    });

    test('given a factory window with the global time origin, when a frame is requested, then the callback is passed to requestAnimationFrame unchanged', () => {
      // given
      const frameWindow = {
        ...createFrameWindow(),
        performance: {timeOrigin: performance.timeOrigin},
      };
      const factory = new EngineFactory(
        new MockImporter(),
        frameWindow as unknown as Window
      );
      const {engine} = factory.createEngine(createFrameConfig());
      const {frameScheduler} = (engine as unknown as MockEngine).options;
      const onFrame = vi.fn();

      // when
      frameScheduler.requestFrame(onFrame);

      // then
      expect(frameWindow.requestAnimationFrame).toHaveBeenCalledWith(onFrame);
    });

    test('given engine options, when the engine is created, then they reach the engine next to the window scheduler', () => {
      const factory = new EngineFactory(
        new MockImporter(),
        createFrameWindow() as unknown as Window,
        {engineOptions: {maxCatchUp: 2}}
      );

      const {engine} = factory.createEngine(createFrameConfig());

      const options = (engine as unknown as MockEngine).options;
      expect(options.maxCatchUp).toBe(2);
      expect(typeof options.frameScheduler.requestFrame).toBe('function');
      expect(typeof options.frameScheduler.cancelFrame).toBe('function');
    });
  });

  describe('routeHistory option', () => {
    const realEngineImporter: ISimpleResourceImporter = {
      import(name: string) {
        const modules: Record<string, any> = {
          EligiusEngine: {EligiusEngine},
          RafPositionSource: {RafPositionSource},
        };
        return modules[name] || {};
      },
    };

    function createRoutesConfig(): IEngineConfiguration {
      return {
        id: 'routeEngine',
        containerSelector: '#route-root',
        layoutTemplate: '',
        cssFiles: [],
        availableLanguages: [],
        engine: {systemName: 'EligiusEngine'},
        actions: [],
        initActions: [],
        timelineProviderSettings: {
          animation: {positionSource: {systemName: 'RafPositionSource'}},
        },
        timelines: [
          {
            id: 'route-timeline',
            uri: 'main',
            type: 'animation',
            duration: 60,
            loop: false,
            selector: '',
            timelineActions: [],
          },
        ],
        routes: [
          {name: 'intro', timelineUri: 'main', position: 0},
          {name: 'chapter-2', timelineUri: 'main', position: 20},
        ],
        language: 'en-US',
      };
    }

    /**
     * A window for the factory: an EventTarget with a hash, a history that
     * writes it, timers and animation frames.
     */
    function createRouteWindow(): Window {
      const location = {hash: ''};
      const history = {
        state: null as unknown,
        length: 1,
        pushState: vi.fn((_state: unknown, _unused: string, url: string) => {
          location.hash = url;
        }),
        replaceState: vi.fn((_state: unknown, _unused: string, url: string) => {
          location.hash = url;
        }),
      };
      return Object.assign(new EventTarget(), {
        location,
        history,
        setTimeout: (handler: () => void, ms?: number) =>
          setTimeout(handler, ms),
        clearTimeout: (id?: ReturnType<typeof setTimeout>) => clearTimeout(id),
        requestAnimationFrame: vi.fn(() => 1),
        cancelAnimationFrame: vi.fn(),
      }) as unknown as Window;
    }

    const urlTypes = (listeners: Array<{type: string}>) =>
      listeners
        .map(listener => listener.type)
        .filter(type => type === 'popstate' || type === 'hashchange')
        .sort();

    test('given routeHistory true and a configuration with routes, when an engine is created, then a popstate listener is on the factory window and the adapter is not inert before init()', async () => {
      // given
      const listeners = trackEventListeners();
      const win = createRouteWindow();
      const factory = new EngineFactory(realEngineImporter, win, {
        routeHistory: true,
      });

      // when
      const {destroy} = factory.createEngine(createRoutesConfig());

      // then: listening, and the window is claimed already
      expect(urlTypes(listeners.activeOn(win))).toEqual([
        'hashchange',
        'popstate',
      ]);
      const probe = {};
      expect(claimWindow(win, probe)).toBe(false);

      await destroy();
      expect(urlTypes(listeners.activeOn(win))).toEqual([]);
      expect(claimWindow(win, probe)).toBe(true);
      releaseWindow(win, probe);
    });

    test('given no routeHistory option, when an engine is created, then no popstate or hashchange listener is added', async () => {
      // given
      const listeners = trackEventListeners();
      const win = createRouteWindow();
      const factory = new EngineFactory(realEngineImporter, win);

      // when
      const {destroy} = factory.createEngine(createRoutesConfig());

      // then
      expect(urlTypes(listeners.activeOn(win))).toEqual([]);
      const probe = {};
      expect(claimWindow(win, probe)).toBe(true);
      releaseWindow(win, probe);

      await destroy();
    });

    test("given routeHistory true, when engine.destroy() is called without the returned destroy(), then the popstate listener is removed when 'destroyed' fires", async () => {
      // given
      const listeners = trackEventListeners();
      const win = createRouteWindow();
      const factory = new EngineFactory(realEngineImporter, win, {
        routeHistory: true,
      });
      const {engine} = factory.createEngine(createRoutesConfig());
      const atDestroyed: string[][] = [];
      engine.on('destroyed', () => {
        atDestroyed.push(urlTypes(listeners.activeOn(win)));
      });

      // when
      await engine.destroy();

      // then: the factory's 'destroyed' listener ran first, synchronously
      expect(atDestroyed).toEqual([[]]);
      await Promise.resolve();
      const probe = {};
      expect(claimWindow(win, probe)).toBe(true);
      releaseWindow(win, probe);
    });

    test('given routeHistory true and a later adapter whose connect() throws, when createEngine throws, then no listener and no window claim remain', () => {
      // given
      const listeners = trackEventListeners();
      const win = createRouteWindow();
      const factory = new EngineFactory(realEngineImporter, win, {
        routeHistory: true,
      });
      vi.spyOn(EngineInputAdapter.prototype, 'connect').mockImplementation(
        () => {
          throw new Error('connect failed');
        }
      );

      // when
      expect(() => factory.createEngine(createRoutesConfig())).toThrow(
        'connect failed'
      );

      // then
      expect(urlTypes(listeners.activeOn(win))).toEqual([]);
      const probe = {};
      expect(claimWindow(win, probe)).toBe(true);
      releaseWindow(win, probe);
    });

    test('given two factories with routeHistory on one window, when each creates an engine, then one console.warn is logged', async () => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const win = createRouteWindow();
      const first = new EngineFactory(realEngineImporter, win, {
        routeHistory: true,
      });
      const second = new EngineFactory(realEngineImporter, win, {
        routeHistory: {prefix: '#!/'},
      });

      // when
      const one = first.createEngine(createRoutesConfig());
      const two = second.createEngine(createRoutesConfig());

      // then
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        '[RouteHistoryAdapter] another engine already owns the URL of this window; this engine will not sync it'
      );

      await two.destroy();
      await one.destroy();
    });
  });

  describe('request-timeline-uri', () => {
    const switchImporter: ISimpleResourceImporter = {
      import(name: string) {
        const modules: Record<string, any> = {
          EligiusEngine: {EligiusEngine},
          RafPositionSource: {RafPositionSource},
        };
        return modules[name] || {};
      },
    };

    function createTwoTimelineConfig(): IEngineConfiguration {
      const timeline = (uri: string) => ({
        id: `${uri}-timeline`,
        uri,
        type: 'animation' as const,
        duration: 10,
        loop: false,
        selector: '',
        timelineActions: [],
      });
      return {
        id: 'switchEngine',
        containerSelector: '#switch-root',
        layoutTemplate: '',
        cssFiles: [],
        availableLanguages: [],
        engine: {systemName: 'EligiusEngine'},
        actions: [],
        initActions: [],
        timelineProviderSettings: {
          animation: {positionSource: {systemName: 'RafPositionSource'}},
        },
        timelines: [timeline('main'), timeline('other')],
        language: 'en-US',
      };
    }

    test('given a created engine, when request-timeline-uri is broadcast, then the engine switches timeline and no before-request-timeline-uri is broadcast', async () => {
      // given
      document.body.innerHTML = '<div id="switch-root"></div>';
      const factory = new EngineFactory(switchImporter, window);
      const {engine, eventbus, destroy} = factory.createEngine(
        createTwoTimelineConfig()
      );
      await engine.init();
      const before = vi.fn();
      eventbus.on('before-request-timeline-uri' as any, before);
      const switched = new Promise<void>(resolve => {
        engine.on('timelineChange', () => resolve());
      });

      // when
      eventbus.broadcast('request-timeline-uri', ['other']);
      await switched;

      // then
      expect(engine.currentTimelineUri).toBe('other');
      expect(before).not.toHaveBeenCalled();

      await destroy();
      factory.destroy();
    });
  });
});
