import type {IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {beforeEach, describe, expect, type TestContext, test, vi} from 'vitest';
import {EngineEventbusAdapter} from '../../../adapters/engine-eventbus-adapter.ts';
import type {
  IEligiusEngine,
  IEngineActionError,
  TRouteChangeCause,
  TRouteHistoryMode,
} from '../../../types.ts';
import {createMockEventbus} from '../../fixtures/eventbus-factory.ts';

type EngineEventHandlers = {
  start: () => void;
  pause: () => void;
  stop: () => void;
  time: (position: number) => void;
  seekStart: (target: number, current: number, duration: number) => void;
  seekComplete: (position: number, duration: number) => void;
  timelineChange: (uri: string) => void;
  timelineComplete: () => void;
  timelineFirstFrame: () => void;
  timelineRestart: () => void;
  duration: (duration: number) => void;
  error: (error: IEngineActionError) => void;
  routeChange: (
    route: IResolvedRoute | undefined,
    previous: IResolvedRoute | undefined,
    cause: TRouteChangeCause,
    history: TRouteHistoryMode
  ) => void;
};

/**
 * Creates a mock engine.on implementation that captures all registered handlers.
 * This avoids brittle per-test mockImplementation patterns.
 */
function createEngineEventCapture(): {
  handlers: EngineEventHandlers;
  mockOnImpl: (event: string, handler: (...args: any[]) => void) => () => void;
} {
  const handlers: EngineEventHandlers = {
    start: () => {},
    pause: () => {},
    stop: () => {},
    time: () => {},
    seekStart: () => {},
    seekComplete: () => {},
    timelineChange: () => {},
    timelineComplete: () => {},
    timelineFirstFrame: () => {},
    timelineRestart: () => {},
    duration: () => {},
    error: () => {},
    routeChange: () => {},
  };

  const mockOnImpl = (
    event: string,
    handler: (...args: any[]) => void
  ): (() => void) => {
    if (event in handlers) {
      handlers[event as keyof EngineEventHandlers] = handler as any;
    }
    return vi.fn();
  };

  return {handlers, mockOnImpl};
}

type AdapterSuiteContext = {
  engine: IEligiusEngine;
  eventbus: IEventbus;
  adapter: EngineEventbusAdapter;
} & TestContext;

function withContext<T>(_ctx: unknown): asserts _ctx is T {}

describe<AdapterSuiteContext>('EngineEventbusAdapter', () => {
  beforeEach(context => {
    withContext<AdapterSuiteContext>(context);

    // Create mock engine with pure API
    context.engine = {
      position: 5,
      duration: 100,
      playState: 'stopped',
      currentTimelineUri: 'timeline-1',
      container: undefined,
      engineRoot: {} as JQuery<HTMLElement>,
      routes: [],
      currentRoute: undefined,
      navigationPending: false,
      pushNavigationPending: false,
      navigate: vi.fn(() => Promise.resolve()),
      on: vi.fn(() => vi.fn()),
      onFrame: vi.fn(() => vi.fn()),
      requestFrame: vi.fn(),
      init: vi.fn(() => Promise.resolve({} as any)),
      destroy: vi.fn(() => Promise.resolve()),
      start: vi.fn(() => Promise.resolve()),
      pause: vi.fn(),
      stop: vi.fn(),
      seek: vi.fn((pos: number) => Promise.resolve(pos)),
      switchTimeline: vi.fn(() => Promise.resolve()),
    };

    context.eventbus = createMockEventbus();
    context.adapter = new EngineEventbusAdapter(
      context.engine,
      context.eventbus
    );
  });

  describe('constructor', () => {
    test<AdapterSuiteContext>('should create an instance', context => {
      expect(context.adapter).toBeDefined();
    });
  });

  describe('connect()', () => {
    test<AdapterSuiteContext>('should subscribe to engine events', context => {
      const {adapter, engine} = context;

      adapter.connect();

      expect(engine.on).toHaveBeenCalledWith('start', expect.any(Function));
      expect(engine.on).toHaveBeenCalledWith('pause', expect.any(Function));
      expect(engine.on).toHaveBeenCalledWith('stop', expect.any(Function));
      expect(engine.on).toHaveBeenCalledWith('time', expect.any(Function));
      expect(engine.on).toHaveBeenCalledWith('seekStart', expect.any(Function));
      expect(engine.on).toHaveBeenCalledWith(
        'seekComplete',
        expect.any(Function)
      );
      expect(engine.on).toHaveBeenCalledWith(
        'timelineChange',
        expect.any(Function)
      );
      expect(engine.on).toHaveBeenCalledWith(
        'timelineComplete',
        expect.any(Function)
      );
      expect(engine.on).toHaveBeenCalledWith(
        'timelineFirstFrame',
        expect.any(Function)
      );
      expect(engine.on).toHaveBeenCalledWith(
        'timelineRestart',
        expect.any(Function)
      );
      expect(engine.on).toHaveBeenCalledWith('duration', expect.any(Function));
    });

    test<AdapterSuiteContext>('should register eventbus listeners', context => {
      const {adapter, eventbus} = context;

      adapter.connect();

      expect(eventbus.on).toHaveBeenCalledWith(
        'timeline-play-request',
        expect.any(Function)
      );
      expect(eventbus.on).toHaveBeenCalledWith(
        'timeline-pause-request',
        expect.any(Function)
      );
      expect(eventbus.on).toHaveBeenCalledWith(
        'timeline-stop-request',
        expect.any(Function)
      );
      expect(eventbus.on).toHaveBeenCalledWith(
        'timeline-seek-request',
        expect.any(Function)
      );
      expect(eventbus.on).toHaveBeenCalledWith(
        'timeline-play-toggle-request',
        expect.any(Function)
      );
      expect(eventbus.on).toHaveBeenCalledWith(
        'request-timeline-uri',
        expect.any(Function)
      );
      // State query responders use onRequest
      expect(eventbus.onRequest).toHaveBeenCalledWith(
        'request-current-timeline-position',
        expect.any(Function)
      );
      expect(eventbus.onRequest).toHaveBeenCalledWith(
        'timeline-duration-request',
        expect.any(Function)
      );
      expect(eventbus.onRequest).toHaveBeenCalledWith(
        'timeline-container-request',
        expect.any(Function)
      );
      expect(eventbus.onRequest).toHaveBeenCalledWith(
        'timeline-request-current-timeline',
        expect.any(Function)
      );
    });
  });

  describe('disconnect()', () => {
    test<AdapterSuiteContext>('should remove all listeners', context => {
      const {adapter, engine} = context;
      const unsubscribers: Array<() => void> = [];
      (engine.on as any).mockImplementation(() => {
        const unsub = vi.fn();
        unsubscribers.push(unsub);
        return unsub;
      });

      adapter.connect();
      adapter.disconnect();

      // All engine event unsubscribers should have been called
      unsubscribers.forEach(unsub => {
        expect(unsub).toHaveBeenCalled();
      });
    });
  });

  describe('eventbus → engine command forwarding', () => {
    test<AdapterSuiteContext>('timeline-play-request should call engine.start()', context => {
      const {adapter, engine, eventbus} = context;
      adapter.connect();

      eventbus.broadcast('timeline-play-request', []);

      expect(engine.start).toHaveBeenCalled();
    });

    test<AdapterSuiteContext>('timeline-pause-request should call engine.pause()', context => {
      const {adapter, engine, eventbus} = context;
      adapter.connect();

      eventbus.broadcast('timeline-pause-request', []);

      expect(engine.pause).toHaveBeenCalled();
    });

    test<AdapterSuiteContext>('timeline-stop-request should call engine.stop()', context => {
      const {adapter, engine, eventbus} = context;
      adapter.connect();

      eventbus.broadcast('timeline-stop-request', []);

      expect(engine.stop).toHaveBeenCalled();
    });

    test<AdapterSuiteContext>('timeline-seek-request should call engine.seek()', context => {
      const {adapter, engine, eventbus} = context;
      adapter.connect();

      eventbus.broadcast('timeline-seek-request', [25]);

      expect(engine.seek).toHaveBeenCalledWith(25);
    });

    test<AdapterSuiteContext>('timeline-play-toggle-request should call pause when playing', context => {
      const {adapter, engine, eventbus} = context;
      (engine as any).playState = 'playing';
      adapter.connect();

      eventbus.broadcast('timeline-play-toggle-request', []);

      expect(engine.pause).toHaveBeenCalled();
      expect(engine.start).not.toHaveBeenCalled();
    });

    test<AdapterSuiteContext>('timeline-play-toggle-request should call start when paused', context => {
      const {adapter, engine, eventbus} = context;
      (engine as any).playState = 'paused';
      adapter.connect();

      eventbus.broadcast('timeline-play-toggle-request', []);

      expect(engine.start).toHaveBeenCalled();
      expect(engine.pause).not.toHaveBeenCalled();
    });

    test<AdapterSuiteContext>('request-timeline-uri should call engine.switchTimeline()', context => {
      const {adapter, engine, eventbus} = context;
      adapter.connect();

      eventbus.broadcast('request-timeline-uri', ['new-timeline', 10]);

      expect(engine.switchTimeline).toHaveBeenCalledWith('new-timeline', 10);
    });
  });

  describe('eventbus → engine state queries', () => {
    test<AdapterSuiteContext>('request-current-timeline-position should return engine.position', context => {
      const {adapter, eventbus} = context;
      adapter.connect();

      const result = eventbus.request<number>(
        'request-current-timeline-position'
      );

      expect(result).toBe(5);
    });

    test<AdapterSuiteContext>('timeline-duration-request should return engine.duration', context => {
      const {adapter, eventbus} = context;
      adapter.connect();

      const result = eventbus.request<number>('timeline-duration-request');

      expect(result).toBe(100);
    });

    describe('timeline-play-state-request', () => {
      /** Connects and returns a way to emit engine events and to ask */
      function connect(context: AdapterSuiteContext) {
        const {handlers, mockOnImpl} = createEngineEventCapture();
        (context.engine.on as any).mockImplementation(mockOnImpl);
        context.adapter.connect();
        return {
          handlers,
          setPlayState(playState: IEligiusEngine['playState']) {
            (context.engine as any).playState = playState;
          },
          ask: () => context.eventbus.request('timeline-play-state-request'),
        };
      }

      test.each(['playing', 'paused', 'stopped'] as const)(
        'given an engine that is %s, then it answers that',
        playState => {
          const context = {} as AdapterSuiteContext;
          context.engine = {
            playState,
            on: vi.fn(() => vi.fn()),
          } as unknown as IEligiusEngine;
          context.eventbus = createMockEventbus();
          context.adapter = new EngineEventbusAdapter(
            context.engine,
            context.eventbus
          );

          expect(connect(context).ask()).toBe(playState);
        }
      );

      test<AdapterSuiteContext>('given a timeline that ends, then it answers playing during timelineComplete and ended once the engine has stopped', context => {
        const {handlers, setPlayState, ask} = connect(context);
        setPlayState('playing');

        handlers.timelineComplete();
        expect(ask()).toBe('playing');

        setPlayState('stopped');
        expect(ask()).toBe('ended');
      });

      test<AdapterSuiteContext>('given a timeline that has ended, when it is sought, stopped, left or started, then it no longer answers ended', context => {
        const {handlers, ask} = connect(context);
        const leave: Array<() => void> = [
          () => handlers.seekStart(1, 0, 10),
          () => handlers.stop(),
          () => handlers.timelineChange('other'),
          () => handlers.timelineFirstFrame(),
          () => handlers.timelineRestart(),
        ];

        for (const event of leave) {
          handlers.timelineComplete();
          expect(ask()).toBe('ended');
          event();
          expect(ask()).toBe('stopped');
        }
      });
    });

    test<AdapterSuiteContext>('timeline-container-request should return engine.container', context => {
      const {adapter, eventbus, engine} = context;
      const mockContainer = {} as JQuery<HTMLElement>;
      (engine as any).container = mockContainer;
      adapter.connect();

      const result = eventbus.request<JQuery<HTMLElement>>(
        'timeline-container-request'
      );

      expect(result).toBe(mockContainer);
    });

    test<AdapterSuiteContext>('timeline-request-current-timeline should return engine.currentTimelineUri', context => {
      const {adapter, eventbus} = context;
      adapter.connect();

      const result = eventbus.request<string>(
        'timeline-request-current-timeline'
      );

      expect(result).toBe('timeline-1');
    });
  });

  describe('engine → eventbus event forwarding', () => {
    test<AdapterSuiteContext>('engine start event should broadcast timeline-play', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.start();

      expect(eventbus.broadcast).toHaveBeenCalledWith('timeline-play', []);
    });

    test<AdapterSuiteContext>('engine pause event should broadcast timeline-pause', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.pause();

      expect(eventbus.broadcast).toHaveBeenCalledWith('timeline-pause', []);
    });

    test<AdapterSuiteContext>('engine stop event should broadcast timeline-stop', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.stop();

      expect(eventbus.broadcast).toHaveBeenCalledWith('timeline-stop', []);
    });

    test<AdapterSuiteContext>('engine time event should broadcast timeline-time', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.time(42);

      expect(eventbus.broadcast).toHaveBeenCalledWith('timeline-time', [42]);
    });

    test<AdapterSuiteContext>('engine seekStart event should broadcast timeline-seek', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.seekStart(30, 10, 100);

      expect(eventbus.broadcast).toHaveBeenCalledWith(
        'timeline-seek',
        [30, 10, 100]
      );
    });

    test<AdapterSuiteContext>('engine seekComplete event should broadcast timeline-seeked', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.seekComplete(30, 100);

      expect(eventbus.broadcast).toHaveBeenCalledWith(
        'timeline-seeked',
        [30, 100]
      );
    });

    test<AdapterSuiteContext>('engine timelineChange event should broadcast timeline-current-timeline-change', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.timelineChange('new-timeline');

      expect(eventbus.broadcast).toHaveBeenCalledWith(
        'timeline-current-timeline-change',
        ['new-timeline']
      );
    });

    test<AdapterSuiteContext>('engine timelineComplete event should broadcast timeline-complete', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.timelineComplete();

      expect(eventbus.broadcast).toHaveBeenCalledWith('timeline-complete', []);
    });

    test<AdapterSuiteContext>('engine timelineFirstFrame event should broadcast timeline-firstframe', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.timelineFirstFrame();

      expect(eventbus.broadcast).toHaveBeenCalledWith(
        'timeline-firstframe',
        []
      );
    });

    test<AdapterSuiteContext>('engine timelineRestart event should broadcast timeline-restart', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.timelineRestart();

      expect(eventbus.broadcast).toHaveBeenCalledWith('timeline-restart', []);
    });

    test<AdapterSuiteContext>('engine duration event should broadcast timeline-duration', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.duration(120);

      // The adapter wraps duration in a function for the eventbus callback pattern
      expect(eventbus.broadcast).toHaveBeenCalledWith('timeline-duration', [
        expect.any(Function),
      ]);
      // Verify the function returns the correct duration
      const broadcastCall = (eventbus.broadcast as any).mock.calls.find(
        (call: any[]) => call[0] === 'timeline-duration'
      );
      expect(broadcastCall[1][0]()).toBe(120);
    });

    test<AdapterSuiteContext>('given a connected adapter, when the engine emits error, then engine-error is broadcast once with the error', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);
      const error = Object.assign(new Error('boom'), {
        actionName: 'Failing',
        actionId: 'failing-id',
        phase: 'start',
        cause: new Error('boom'),
      }) as IEngineActionError;

      adapter.connect();
      handlers.error(error);

      const calls = (eventbus.broadcast as any).mock.calls.filter(
        (call: any[]) => call[0] === 'engine-error'
      );
      expect(calls).toEqual([['engine-error', [error]]]);
    });
  });
  describe('engine routeChange → timeline-route-change', () => {
    const routeA: IResolvedRoute = Object.freeze({
      name: 'a',
      timelineUri: 'timeline-1',
      position: 0,
      menu: true,
    });
    const routeB: IResolvedRoute = Object.freeze({
      name: 'b',
      timelineUri: 'timeline-1',
      position: 10,
      menu: true,
    });

    function routeChangeBroadcasts(eventbus: IEventbus): unknown[][] {
      return (eventbus.broadcast as any).mock.calls.filter(
        (call: any[]) => call[0] === 'timeline-route-change'
      );
    }

    test<AdapterSuiteContext>("given a connected adapter, when the engine emits routeChange(b, a, 'playback', 'replace'), then timeline-route-change is broadcast with ['b', 'a', 'playback']", context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.routeChange(routeB, routeA, 'playback', 'replace');

      expect(routeChangeBroadcasts(eventbus)).toEqual([
        ['timeline-route-change', ['b', 'a', 'playback']],
      ]);
    });

    test<AdapterSuiteContext>('given a route change to undefined, when forwarded, then the first argument is undefined', context => {
      const {adapter, engine, eventbus} = context;
      const {handlers, mockOnImpl} = createEngineEventCapture();
      (engine.on as any).mockImplementation(mockOnImpl);

      adapter.connect();
      handlers.routeChange(undefined, routeA, 'stop', 'replace');

      expect(routeChangeBroadcasts(eventbus)).toEqual([
        ['timeline-route-change', [undefined, 'a', 'stop']],
      ]);
    });

    test<AdapterSuiteContext>('given a disconnected adapter, when routeChange fires, then nothing is broadcast', context => {
      const {adapter, engine, eventbus} = context;
      const listeners = new Map<string, Set<(...args: any[]) => void>>();
      (engine.on as any).mockImplementation(
        (event: string, handler: (...args: any[]) => void) => {
          let handlers = listeners.get(event);
          if (!handlers) {
            handlers = new Set();
            listeners.set(event, handlers);
          }
          handlers.add(handler);
          return () => handlers.delete(handler);
        }
      );

      adapter.connect();
      expect(listeners.get('routeChange')?.size).toBe(1);
      adapter.disconnect();
      for (const handler of listeners.get('routeChange') ?? []) {
        handler(routeB, routeA, 'navigate', 'push');
      }

      expect(listeners.get('routeChange')?.size).toBe(0);
      expect(routeChangeBroadcasts(eventbus)).toEqual([]);
    });
  });

  describe('idempotent connect and failure reporting', () => {
    test<AdapterSuiteContext>('given a connected adapter, when connect() is called again, then a command reaches the engine once', context => {
      const {adapter, engine, eventbus} = context;

      adapter.connect();
      adapter.connect();
      eventbus.broadcast('timeline-play-request', []);

      expect(engine.start).toHaveBeenCalledTimes(1);
    });

    test<AdapterSuiteContext>('given an adapter that was disconnected, when connect() is called again, then commands reach the engine again', context => {
      const {adapter, engine, eventbus} = context;

      adapter.connect();
      adapter.disconnect();
      adapter.connect();
      eventbus.broadcast('timeline-play-request', []);

      expect(engine.start).toHaveBeenCalledTimes(1);
    });

    test<AdapterSuiteContext>('given a start() that rejects, when timeline-play-request is broadcast, then engine-command-error is broadcast with the command and the error', async context => {
      const {adapter, engine, eventbus} = context;
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const blocked = new Error('autoplay blocked');
      (engine.start as any).mockImplementation(() => Promise.reject(blocked));
      const commandErrors = vi.fn();
      eventbus.on('engine-command-error' as any, commandErrors);
      adapter.connect();

      eventbus.broadcast('timeline-play-request', []);
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(commandErrors).toHaveBeenCalledWith('start', blocked);
    });

    test<AdapterSuiteContext>('given a connected adapter, when it subscribes to the engine error event, then the subscription is forward-only', context => {
      const {adapter, engine} = context;

      adapter.connect();

      expect(engine.on).toHaveBeenCalledWith('error', expect.any(Function), {
        forwardOnly: true,
      });
    });
  });
});

describe('EngineEventbusAdapter rejected seek and switchTimeline commands', () => {
  function createRejectingEngine(error: Error): IEligiusEngine {
    return {
      position: 5,
      duration: 100,
      playState: 'stopped',
      currentTimelineUri: 'timeline-1',
      container: undefined,
      engineRoot: {} as JQuery<HTMLElement>,
      routes: [],
      currentRoute: undefined,
      navigationPending: false,
      pushNavigationPending: false,
      navigate: vi.fn(() => Promise.resolve()),
      on: vi.fn(() => vi.fn()),
      onFrame: vi.fn(() => vi.fn()),
      requestFrame: vi.fn(),
      init: vi.fn(() => Promise.resolve({} as any)),
      destroy: vi.fn(() => Promise.resolve()),
      start: vi.fn(() => Promise.resolve()),
      pause: vi.fn(),
      stop: vi.fn(),
      seek: vi.fn(() => Promise.reject(error)),
      switchTimeline: vi.fn(() => Promise.reject(error)),
    };
  }

  test('given an engine whose seek() rejects, when timeline-seek-request is broadcast on a real eventbus, then the failure is logged and engine-command-error carries seek and the error', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const failure = new Error('seek failed');
    const engine = createRejectingEngine(failure);
    const eventbus = new Eventbus();
    const commandErrors = vi.fn();
    eventbus.on('engine-command-error', commandErrors);
    const adapter = new EngineEventbusAdapter(engine, eventbus);
    adapter.connect();

    eventbus.broadcast('timeline-seek-request', [12.5]);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(engine.seek).toHaveBeenCalledWith(12.5);
    expect(commandErrors).toHaveBeenCalledTimes(1);
    expect(commandErrors).toHaveBeenCalledWith('seek', failure);
    expect(consoleError).toHaveBeenCalledWith(
      '[EngineEventbusAdapter] engine.seek() failed',
      failure
    );
    adapter.disconnect();
  });

  test('given an engine whose switchTimeline() rejects, when request-timeline-uri is broadcast on a real eventbus, then engine-command-error carries switchTimeline and the error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('unknown timeline');
    const engine = createRejectingEngine(failure);
    const eventbus = new Eventbus();
    const commandErrors = vi.fn();
    eventbus.on('engine-command-error', commandErrors);
    const adapter = new EngineEventbusAdapter(engine, eventbus);
    adapter.connect();

    eventbus.broadcast('request-timeline-uri', ['missing-timeline', 4]);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(engine.switchTimeline).toHaveBeenCalledWith('missing-timeline', 4);
    expect(commandErrors).toHaveBeenCalledTimes(1);
    expect(commandErrors).toHaveBeenCalledWith('switchTimeline', failure);
    adapter.disconnect();
  });
});
