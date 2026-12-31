import type {IAction} from '@action/types.ts';
import type {IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createFrameRecorder} from '@test/fixtures/frame-scheduler-factory.ts';
import $ from 'jquery';
import {describe, expect, test, vi} from 'vitest';
import {
  createUnavailableServices,
  EngineServices,
  importSystemEntry,
} from '@/engine-services.ts';
import type {
  IEligiusEngine,
  IFrameInfo,
  IParameterRegistry,
  ISimpleResourceImporter,
  TFrameHandler,
} from '@/types.ts';

function createServices(
  importer: ISimpleResourceImporter = new EligiusResourceImporter()
) {
  const eventbus = new Eventbus();
  return {services: new EngineServices(importer, eventbus), eventbus};
}

const showMenu = {name: 'ShowMenu'} as IAction;

type TServicesEngine = Pick<
  IEligiusEngine,
  | 'engineRoot'
  | 'onFrame'
  | 'requestFrame'
  | 'position'
  | 'currentTimelineUri'
  | 'routes'
  | 'currentRoute'
  | 'navigate'
>;

const routes: readonly IResolvedRoute[] = Object.freeze([
  Object.freeze({
    name: 'intro',
    timelineUri: 'main',
    position: 0,
    menu: true,
  }),
  Object.freeze({
    name: 'chapter-2',
    timelineUri: 'main',
    position: 20,
    menu: true,
  }),
]);

/**
 * An engine double whose every onFrame call returns a new remover spy and
 * records the handler, on timeline 'main' at 3.5 s, with the routes 'intro'
 * and 'chapter-2'.
 */
function createFrameEngine(
  root: JQuery<HTMLElement> = $('<div></div>'),
  navigate: TServicesEngine['navigate'] = vi.fn(() => Promise.resolve())
) {
  const removers: ReturnType<typeof vi.fn>[] = [];
  const handlers: TFrameHandler[] = [];
  const onFrame = vi.fn((...args: Parameters<TServicesEngine['onFrame']>) => {
    handlers.push(args[0]);
    const remover = vi.fn();
    removers.push(remover);
    return remover;
  });
  const requestFrame = vi.fn();
  const engine: TServicesEngine = {
    engineRoot: root,
    onFrame,
    requestFrame,
    position: 3.5,
    currentTimelineUri: 'main',
    routes,
    currentRoute: routes[1],
    navigate,
  };
  return {engine, onFrame, requestFrame, removers, handlers, navigate};
}

/**
 * A frame for the engine double's handlers.
 */
function createFrame(partial: Partial<IFrameInfo>): IFrameInfo {
  return {
    time: 0,
    position: 0,
    deltaTime: 0,
    positionDelta: 0,
    duration: 20,
    playing: true,
    cause: 'frame',
    jump: false,
    timelineUri: 'main',
    progress: () => undefined,
    ...partial,
  };
}

/**
 * Binds parameter 'p' of target 'x' from 0 to 100 over a started action
 * with the range 0..10.
 */
function bindRamp(registry: IParameterRegistry) {
  const action = createMockTimelineAction({start: 0, end: 10});
  void action.start();
  const remove = registry.bind({
    target: 'x',
    parameter: 'p',
    from: 0,
    to: 100,
    easing: 'linear',
    action,
    runId: action.runId,
  });
  return {action, remove};
}

describe('EngineServices', () => {
  test('given supplied actions, when a known action is looked up, then it is returned', () => {
    const {services} = createServices();
    services.setActions({ShowMenu: showMenu});

    expect(services.getAction('ShowMenu')).toBe(showMenu);
  });

  test('given supplied actions, when a misspelled action is looked up, then it throws with a did-you-mean hint', () => {
    const {services} = createServices();
    services.setActions({ShowMenu: showMenu});

    expect(() => services.getAction('ShowMneu')).toThrow(
      "Unknown action 'ShowMneu'. Did you mean 'ShowMenu'?"
    );
  });

  test('given supplied actions, when an inherited property name is looked up, then it throws instead of returning it', () => {
    const {services} = createServices();
    services.setActions({ShowMenu: showMenu});

    expect(() => services.getAction('toString')).toThrow(
      "Unknown action 'toString'"
    );
  });

  test('given no actions were supplied yet, when an action is looked up, then it throws saying they are not available yet', () => {
    const {services} = createServices();

    expect(() => services.getAction('ShowMenu')).toThrow(
      'EngineServices: the actions are not available yet'
    );
  });

  test('given an importer with a registered function, when it is imported, then the function is returned', () => {
    const greet = () => 'hello';
    const {services} = createServices(
      new EligiusResourceImporter({functions: {greet}})
    );

    expect(services.getImport('greet')).toBe(greet);
  });

  test('given a registered controller class, when an instance is created, then it is constructed with the engine eventbus', () => {
    class Probe {
      constructor(public eventbus: unknown) {}
    }
    const {services, eventbus} = createServices({
      import: (name: string) => ({[name]: Probe}),
    } as any);

    const instance = services.createInstance<Probe>('Probe');

    expect(instance).toBeInstanceOf(Probe);
    expect(instance.eventbus).toBe(eventbus);
  });

  test('given a supplied engine, when the engine root is requested, then the engine root is returned', () => {
    const {services} = createServices();
    const root = $('<div></div>');
    services.setEngine(createFrameEngine(root).engine);

    expect(services.getEngineRoot()).toBe(root);
  });

  test('given no engine was supplied yet, when the engine root is requested, then it throws saying it is not available yet', () => {
    const {services} = createServices();

    expect(() => services.getEngineRoot()).toThrow(
      'EngineServices: the engine is not available yet'
    );
  });

  test('given disposed services, when anything is looked up, then every lookup throws that the engine was destroyed', () => {
    const {services} = createServices(
      new EligiusResourceImporter({functions: {greet: () => {}}})
    );
    services.setActions({ShowMenu: showMenu});
    services.setEngine(createFrameEngine().engine);

    services.dispose();

    const destroyed = 'EngineServices: the engine was destroyed';
    expect(() => services.getAction('ShowMenu')).toThrow(destroyed);
    expect(() => services.getImport('greet')).toThrow(destroyed);
    expect(() => services.createInstance('LabelController')).toThrow(destroyed);
    expect(() => services.getEngineRoot()).toThrow(destroyed);
  });

  test('given services with an engine, when onFrame(handler) is called, then engine.onFrame receives the handler and its remover is returned', () => {
    const {services} = createServices();
    const {engine, onFrame, removers} = createFrameEngine();
    services.setEngine(engine);
    const handler = () => {};
    const options = {phase: 'update' as const, onlyOnChange: true};

    const remove = services.onFrame(handler, options);

    expect(onFrame).toHaveBeenCalledWith(handler, options);
    expect(removers[0]).not.toHaveBeenCalled();
    remove();
    expect(removers[0]).toHaveBeenCalledTimes(1);
    remove();
    expect(removers[0]).toHaveBeenCalledTimes(1);
  });

  test('given services with an engine, when requestFrame() is called, then the engine requests a frame', () => {
    const {services} = createServices();
    const {engine, requestFrame} = createFrameEngine();
    services.setEngine(engine);

    services.requestFrame();

    expect(requestFrame).toHaveBeenCalledTimes(1);
  });

  test('given 1000 subscribe and unsubscribe cycles, then the tracked remover set is empty', () => {
    const {services} = createServices();
    const {engine, removers} = createFrameEngine();
    services.setEngine(engine);

    for (let i = 0; i < 1000; i++) {
      services.onFrame(() => {})();
    }

    expect((services as any)._frameRemovers.size).toBe(0);
    expect(removers).toHaveLength(1000);
    expect(removers.every(remover => remover.mock.calls.length === 1)).toBe(
      true
    );
  });

  test('given two live subscriptions, when dispose() is called, then both removers ran', () => {
    const {services} = createServices();
    const {engine, removers} = createFrameEngine();
    services.setEngine(engine);
    const removeFirst = services.onFrame(() => {});
    services.onFrame(() => {});

    services.dispose();

    expect(removers).toHaveLength(2);
    expect(removers[0]).toHaveBeenCalledTimes(1);
    expect(removers[1]).toHaveBeenCalledTimes(1);
    // the caller's remover does nothing more after dispose
    removeFirst();
    expect(removers[0]).toHaveBeenCalledTimes(1);
  });

  test('given disposed services, when onFrame or requestFrame is called, then it throws the engine was destroyed', () => {
    const {services} = createServices();
    const {engine, onFrame, requestFrame} = createFrameEngine();
    services.setEngine(engine);

    services.dispose();

    const destroyed = 'EngineServices: the engine was destroyed';
    expect(() => services.onFrame(() => {})).toThrow(destroyed);
    expect(() => services.requestFrame()).toThrow(destroyed);
    expect(onFrame).not.toHaveBeenCalled();
    expect(requestFrame).not.toHaveBeenCalled();
  });

  test('given no engine was supplied yet, when onFrame or requestFrame is called, then it throws saying the engine is not available yet', () => {
    const {services} = createServices();
    const notYet = 'EngineServices: the engine is not available yet';

    expect(() => services.onFrame(() => {})).toThrow(notYet);
    expect(() => services.requestFrame()).toThrow(notYet);
  });

  test('given services, when getParameterRegistry() is called twice, then the same registry is returned', () => {
    const {services} = createServices();

    const first = services.getParameterRegistry();

    expect(services.getParameterRegistry()).toBe(first);
  });

  test("given two engines' services, when one registers target 'x', then the other cannot find it", () => {
    const {services: first} = createServices();
    const {services: second} = createServices();

    first.getParameterRegistry().register('x', {setParameter: () => {}});

    expect(first.getParameterRegistry().find('x')).toBeDefined();
    expect(second.getParameterRegistry().find('x')).toBeUndefined();
  });

  test('given disposed services, when getParameterRegistry() is called, then it throws the engine was destroyed', () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);
    services.getParameterRegistry();

    services.dispose();

    expect(() => services.getParameterRegistry()).toThrow(
      'EngineServices: the engine was destroyed'
    );
  });

  test('given a binding, when it is made, then the registry subscribes through the services in the update phase', () => {
    const {services} = createServices();
    const {engine, onFrame} = createFrameEngine();
    services.setEngine(engine);

    bindRamp(services.getParameterRegistry());

    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(onFrame).toHaveBeenCalledWith(expect.any(Function), {
      phase: 'update',
    });
    expect((services as any)._frameRemovers.size).toBe(1);
  });

  test('given a binding and a target, when an engine frame arrives, then the target receives the value', () => {
    const {services} = createServices();
    const {engine, handlers} = createFrameEngine();
    services.setEngine(engine);
    const target = {setParameter: vi.fn()};
    const registry = services.getParameterRegistry();
    registry.register('x', target);
    bindRamp(registry);

    handlers[0](createFrame({position: 5, positionDelta: 0.1}));

    expect(target.setParameter).toHaveBeenLastCalledWith('p', 50);
  });

  test("given a binding made on the engine's current timeline, when its action ended, then a frame of that timeline writes the final value and a frame of another timeline writes nothing", () => {
    const write = (frameUri: string) => {
      const {services} = createServices();
      const {engine, handlers} = createFrameEngine();
      services.setEngine(engine);
      const target = {setParameter: vi.fn()};
      const registry = services.getParameterRegistry();
      registry.register('x', target);
      const {action} = bindRamp(registry);
      void action.end();
      handlers[0](createFrame({position: 12, timelineUri: frameUri}));
      return target.setParameter.mock.calls;
    };

    expect(write('main')).toEqual([['p', 100]]);
    expect(write('other')).toEqual([]);
  });

  test('given the last binding is removed, when it is removed, then the services remove the frame subscription', () => {
    const {services} = createServices();
    const {engine, removers} = createFrameEngine();
    services.setEngine(engine);

    const {remove} = bindRamp(services.getParameterRegistry());
    remove();

    expect(removers[0]).toHaveBeenCalledTimes(1);
    expect((services as any)._frameRemovers.size).toBe(0);
  });

  test('given a registry with a target and a binding, when dispose() is called, then the frame subscription is removed and the target is gone', () => {
    const {services} = createServices();
    const {engine, removers} = createFrameEngine();
    services.setEngine(engine);
    const registry = services.getParameterRegistry();
    const target = {setParameter: vi.fn()};
    registry.register('x', target);
    bindRamp(registry);

    services.dispose();

    expect(removers).toHaveLength(1);
    expect(removers[0]).toHaveBeenCalledTimes(1);
    expect(registry.find('x')).toBeUndefined();
    expect(target.setParameter).not.toHaveBeenCalled();
  });

  test("given an engine with routes, when getRoutes is called, then the engine's routes are returned", () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);

    expect(services.getRoutes()).toBe(routes);
  });

  test("given an engine whose current route is chapter-2, when getCurrentRoute is called, then the engine's current route is returned", () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);

    expect(services.getCurrentRoute()).toBe(routes[1]);
  });

  test('given an engine before its first route, when getCurrentRoute is called, then undefined is returned', () => {
    const {services} = createServices();
    services.setEngine({
      ...createFrameEngine().engine,
      currentRoute: undefined,
    });

    expect(services.getCurrentRoute()).toBeUndefined();
  });

  test('given an engine whose current route changes, when getCurrentRoute is called again, then it reads the engine each time', () => {
    const {services} = createServices();
    const engine: {-readonly [K in keyof TServicesEngine]: TServicesEngine[K]} =
      {...createFrameEngine().engine};
    services.setEngine(engine);
    expect(services.getCurrentRoute()).toBe(routes[1]);

    engine.currentRoute = routes[0];

    expect(services.getCurrentRoute()).toBe(routes[0]);
  });

  test("given services with an engine, when navigateToRoute('b', {history: 'replace'}) is called, then engine.navigate('b', {history: 'replace'}) was started and the call returned undefined synchronously", () => {
    const {services} = createServices();
    const navigate = vi.fn(() => new Promise<void>(() => {}));
    services.setEngine(createFrameEngine(undefined, navigate).engine);

    const result = services.navigateToRoute('chapter-2', {history: 'replace'});

    expect(result).toBeUndefined();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('chapter-2', {history: 'replace'});
  });

  test('given an unknown route name, when navigateToRoute is called, then it throws synchronously with Did you mean', () => {
    const {services} = createServices();
    const {engine, navigate} = createFrameEngine();
    services.setEngine(engine);

    expect(() => services.navigateToRoute('chapter2')).toThrow(
      "EngineServices.navigateToRoute('chapter2'): unknown route. Did you mean 'chapter-2'? Known routes: 'intro', 'chapter-2'"
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  test('given an engine without routes, when navigateToRoute is called, then it throws saying there are none', () => {
    const {services} = createServices();
    services.setEngine({...createFrameEngine().engine, routes: []});

    expect(() => services.navigateToRoute('intro')).toThrow(
      "EngineServices.navigateToRoute('intro'): unknown route. Known routes: (none)"
    );
  });

  test("given navigate rejecting, when navigateToRoute was called, then engine-command-error ['navigate', error] is broadcast and nothing throws", async () => {
    const {services, eventbus} = createServices();
    const error = new Error('blocked');
    const navigate = vi.fn(() => Promise.reject(error));
    services.setEngine(createFrameEngine(undefined, navigate).engine);
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const broadcasts: unknown[][] = [];
    eventbus.on('engine-command-error', (command, reason) => {
      broadcasts.push([command, reason]);
    });

    expect(() => services.navigateToRoute('intro')).not.toThrow();
    await vi.waitFor(() => expect(broadcasts).toHaveLength(1));

    expect(broadcasts[0]).toEqual(['navigate', error]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]).toContain(error);
  });

  test("given services without a route hash prefix, when getRouteHref('chapter-2') is called, then '#/chapter-2' is returned", () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);

    expect(services.getRouteHref('chapter-2')).toBe('#/chapter-2');
  });

  test("given the route hash prefix '#!/', when getRouteHref('chapter-2') is called, then '#!/chapter-2' is returned", () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);

    services.setRouteHashPrefix('#!/');

    expect(services.getRouteHref('chapter-2')).toBe('#!/chapter-2');
    expect(services.getRouteHref('intro')).toBe('#!/intro');
  });

  test('given an unknown route name, when getRouteHref is called, then it throws with Did you mean', () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);

    expect(() => services.getRouteHref('chapter2')).toThrow(
      "EngineServices.getRouteHref('chapter2'): unknown route. Did you mean 'chapter-2'? Known routes: 'intro', 'chapter-2'"
    );
  });

  test('given no engine was supplied yet, when getRoutes or navigateToRoute is called, then it throws saying the engine is not available yet', () => {
    const {services} = createServices();
    const notYet = 'EngineServices: the engine is not available yet';

    expect(() => services.getRoutes()).toThrow(notYet);
    expect(() => services.getCurrentRoute()).toThrow(notYet);
    expect(() => services.getRouteHref('intro')).toThrow(notYet);
    expect(() => services.navigateToRoute('intro')).toThrow(notYet);
  });

  test('given disposed services, when navigateToRoute is called, then it throws like the other lookups', () => {
    const {services} = createServices();
    const {engine, navigate} = createFrameEngine();
    services.setEngine(engine);

    services.dispose();

    const destroyed = 'EngineServices: the engine was destroyed';
    expect(() => services.navigateToRoute('intro')).toThrow(destroyed);
    expect(() => services.getRoutes()).toThrow(destroyed);
    expect(() => services.getCurrentRoute()).toThrow(destroyed);
    expect(() => services.getRouteHref('intro')).toThrow(destroyed);
    expect(navigate).not.toHaveBeenCalled();
  });

  test('given an engine at 3.5 s, when getPosition is called, then it returns 3.5', () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);

    expect(services.getPosition()).toBe(3.5);
  });

  test('given an engine whose position moves, when getPosition is called again, then it reads the engine each time', () => {
    const {services} = createServices();
    const engine: {-readonly [K in keyof TServicesEngine]: TServicesEngine[K]} =
      {...createFrameEngine().engine};
    services.setEngine(engine);
    expect(services.getPosition()).toBe(3.5);

    engine.position = 0;

    expect(services.getPosition()).toBe(0);
  });

  test('given no engine was supplied yet, when getPosition is called, then it throws saying the engine is not available yet', () => {
    const {services} = createServices();

    expect(() => services.getPosition()).toThrow(
      'EngineServices: the engine is not available yet'
    );
  });

  test('given no engine was supplied yet, when onDispose is called and the services are disposed, then the callback runs', () => {
    const {services} = createServices();
    const callback = vi.fn();
    services.onDispose(callback);

    services.dispose();

    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('given onDispose callbacks, when the services are disposed, then each runs once and a throwing one does not stop the others', () => {
    const {services} = createServices();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const error = new Error('cleanup failed');
    const calls: string[] = [];
    services.onDispose(() => calls.push('first'));
    services.onDispose(() => {
      calls.push('throwing');
      throw error;
    });
    services.onDispose(() => calls.push('last'));
    expect(calls).toEqual([]);

    expect(() => services.dispose()).not.toThrow();
    services.dispose();

    expect(calls).toEqual(['first', 'throwing', 'last']);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]).toContain(error);
  });

  test('given a removed callback, when the services are disposed, then it does not run', () => {
    const {services} = createServices();
    const removed = vi.fn();
    const kept = vi.fn();
    const remove = services.onDispose(removed);
    services.onDispose(kept);

    remove();
    remove();
    services.dispose();

    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  test('given one function registered twice, when one registration is removed, then it still runs once', () => {
    const {services} = createServices();
    const callback = vi.fn();
    const remove = services.onDispose(callback);
    services.onDispose(callback);

    remove();
    services.dispose();

    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('given a callback that removes a later one, when the services are disposed, then the removed one does not run', () => {
    const {services} = createServices();
    const later = vi.fn();
    services.onDispose(() => removeLater());
    const removeLater = services.onDispose(later);

    services.dispose();

    expect(later).not.toHaveBeenCalled();
  });

  test('given an onDispose callback, when it runs, then every lookup already throws and the parameter registry is not disposed yet', () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);
    const registry = services.getParameterRegistry();
    registry.register('x', {setParameter: () => {}});
    let lookup: unknown;
    let targetFound: boolean | undefined;
    services.onDispose(() => {
      targetFound = registry.find('x') !== undefined;
      try {
        services.getPosition();
      } catch (error) {
        lookup = error;
      }
    });

    services.dispose();

    expect(targetFound).toBe(true);
    expect(lookup).toEqual(
      new Error('EngineServices: the engine was destroyed')
    );
    expect(registry.find('x')).toBeUndefined();
  });

  test('given an onDispose callback that removes its frame subscription, when the services are disposed, then the engine remover runs once', () => {
    const {services} = createServices();
    const {engine, removers} = createFrameEngine();
    services.setEngine(engine);
    services.onDispose(services.onFrame(() => {}));

    services.dispose();

    expect(removers[0]).toHaveBeenCalledTimes(1);
  });

  test('given disposed services, when getPosition or onDispose is called, then it throws', () => {
    const {services} = createServices();
    services.setEngine(createFrameEngine().engine);
    const callback = vi.fn();

    services.dispose();

    const destroyed = 'EngineServices: the engine was destroyed';
    expect(() => services.getPosition()).toThrow(destroyed);
    expect(() => services.onDispose(callback)).toThrow(destroyed);
    expect(() => services.sendMessage('vote')).toThrow(destroyed);
    expect(callback).not.toHaveBeenCalled();
  });
});

describe('sendMessage of EngineServices', () => {
  test('given a sender, when a message is sent, then the sender gets it; without one it throws', () => {
    const {services} = createServices();
    expect(() => services.sendMessage('vote')).toThrow(
      "there is no message named 'vote': the configuration declares no messages."
    );

    const send = vi.fn();
    services.setMessageSender({send});
    services.sendMessage('vote', ['A'], {bySeek: true});
    services.sendMessage('start');

    expect(send.mock.calls).toEqual([
      ['vote', ['A'], {bySeek: true}],
      ['start', [], undefined],
    ]);
  });
});

describe('createUnavailableServices', () => {
  test('given unavailable services, when asked for reduced motion, then the answer is false', () => {
    const services = createUnavailableServices('lintConfiguration');

    expect(services.prefersReducedMotion()).toBe(false);
  });

  test('given unavailable services, when anything is looked up, then it throws naming the context', () => {
    const services = createUnavailableServices('lintConfiguration');
    const message =
      'lintConfiguration: engine services are not available here (no engine)';

    expect(() => services.getAction('a')).toThrow(message);
    expect(() => services.getImport('a')).toThrow(message);
    expect(() => services.createInstance('a')).toThrow(message);
    expect(() => services.getEngineRoot()).toThrow(message);
    expect(() => services.getParameterRegistry()).toThrow(message);
  });

  test("given createUnavailableServices('lint'), when onFrame is called, then it throws naming lint", () => {
    const services = createUnavailableServices('lint');
    const message = 'lint: engine services are not available here (no engine)';

    expect(() => services.onFrame(() => {})).toThrow(message);
    expect(() => services.requestFrame()).toThrow(message);
  });

  test('given createUnavailableServices, when getRoutes, getCurrentRoute or navigateToRoute is called, then it throws naming the context', () => {
    const services = createUnavailableServices('lintConfiguration');
    const message =
      'lintConfiguration: engine services are not available here (no engine)';

    expect(() => services.getRoutes()).toThrow(message);
    expect(() => services.getCurrentRoute()).toThrow(message);
    expect(() => services.getRouteHref('intro')).toThrow(message);
    expect(() => services.navigateToRoute('intro')).toThrow(message);
  });

  test('given createUnavailableServices, when getPosition or onDispose is called, then it throws naming the context', () => {
    const services = createUnavailableServices('lintConfiguration');
    const message =
      'lintConfiguration: engine services are not available here (no engine)';

    expect(() => services.getPosition()).toThrow(message);
    expect(() => services.onDispose(() => {})).toThrow(message);
  });
});

describe('createMockServices', () => {
  test('given createMockServices(), when emitFrame({position: 2}) is called, then handlers subscribed with onFrame receive a frame at 2', () => {
    const services = createMockServices();
    const recorder = createFrameRecorder();
    services.onFrame(recorder.handler);

    services.emitFrame({position: 2});

    expect(services.onFrame).toHaveBeenCalledWith(recorder.handler);
    expect(recorder.frames).toHaveLength(1);
    expect(recorder.frames[0]).toMatchObject({position: 2, jump: false});
  });

  test('given handlers in every phase, when a frame is emitted, then they run update, render, overlay', () => {
    const services = createMockServices();
    const order: string[] = [];
    services.onFrame(() => order.push('overlay'), {phase: 'overlay'});
    services.onFrame(() => order.push('render'));
    services.onFrame(() => order.push('update'), {phase: 'update'});

    services.emitFrame();

    expect(order).toEqual(['update', 'render', 'overlay']);
  });

  test('given a removed handler, when a frame is emitted, then it is not called', () => {
    const services = createMockServices();
    const handler = vi.fn();
    const remove = services.onFrame(handler);

    remove();
    services.emitFrame({position: 1});

    expect(handler).not.toHaveBeenCalled();
  });

  test('given an onlyOnChange handler, when an unchanged frame follows, then it is skipped', () => {
    const services = createMockServices();
    const handler = vi.fn();
    services.onFrame(handler, {onlyOnChange: true});

    services.emitFrame({position: 1, positionDelta: 1});
    services.emitFrame({position: 1, positionDelta: 0});
    services.emitFrame({position: 1, positionDelta: 0, cause: 'seek'});

    expect(handler).toHaveBeenCalledTimes(2);
  });

  test('given a frame with progress, when a handler reads it, then the given progress answers', () => {
    const services = createMockServices();
    let progress: number | undefined;
    services.onFrame(frame => {
      progress = frame.progress('Reveal');
    });

    services.emitFrame({
      progress: name => (name === 'Reveal' ? 0.5 : undefined),
    });

    expect(progress).toBe(0.5);
  });

  test('given createMockServices(), when a target is registered, a binding added and emitFrame called, then the target receives the value', () => {
    const services = createMockServices();
    const target = {setParameter: vi.fn()};
    const registry = services.getParameterRegistry();
    registry.register('x', target);
    bindRamp(registry);

    services.emitFrame({position: 5, positionDelta: 0.1, duration: 20});

    expect(target.setParameter).toHaveBeenLastCalledWith('p', 50);
  });

  test('given createMockServices(), when getParameterRegistry() is called twice, then the same registry is returned', () => {
    const services = createMockServices();

    expect(services.getParameterRegistry()).toBe(
      services.getParameterRegistry()
    );
  });

  test("given createMockServices({currentTimelineUri: 'other'}), when a released binding meets a default frame, then the frame is on that timeline and the final value is written", () => {
    const services = createMockServices({currentTimelineUri: 'other'});
    const target = {setParameter: vi.fn()};
    const registry = services.getParameterRegistry();
    registry.register('x', target);
    const {action} = bindRamp(registry);
    void action.end();

    const frame = services.emitFrame({position: 12, duration: 20});

    expect(frame.timelineUri).toBe('other');
    expect(target.setParameter.mock.calls).toEqual([['p', 100]]);
  });

  test('given createMockServices(), when a binding is made, then the registry subscribes through the onFrame mock', () => {
    const services = createMockServices();

    bindRamp(services.getParameterRegistry());

    expect(services.onFrame).toHaveBeenCalledWith(expect.any(Function), {
      phase: 'update',
    });
  });
});

describe('createMockServices routes', () => {
  test('given createMockServices({routes}), when getRoutes is called, then the given routes are returned', () => {
    const services = createMockServices({routes});

    expect(services.getRoutes()).toBe(routes);
    expect(services.getRoutes).toHaveBeenCalledTimes(1);
  });

  test('given createMockServices(), when getRoutes is called, then an empty list is returned', () => {
    expect(createMockServices().getRoutes()).toEqual([]);
  });

  test('given createMockServices({currentRoute}), when getCurrentRoute is called, then the given route is returned', () => {
    const services = createMockServices({routes, currentRoute: routes[1]});

    expect(services.getCurrentRoute()).toBe(routes[1]);
    expect(services.getCurrentRoute).toHaveBeenCalledTimes(1);
  });

  test('given createMockServices(), when getCurrentRoute is called, then undefined is returned', () => {
    expect(createMockServices().getCurrentRoute()).toBeUndefined();
  });

  test("given createMockServices(), when getRouteHref('intro') is called, then '#/intro' is returned", () => {
    const services = createMockServices({routes});

    expect(services.getRouteHref('intro')).toBe('#/intro');
    expect(services.getRouteHref).toHaveBeenCalledWith('intro');
  });

  test("given createMockServices({routeHashPrefix: '#!/'}), when getRouteHref('intro') is called, then '#!/intro' is returned", () => {
    const services = createMockServices({routes, routeHashPrefix: '#!/'});

    expect(services.getRouteHref('intro')).toBe('#!/intro');
  });

  test('given createMockServices(), when navigateToRoute is called, then the call is recorded and returns undefined', () => {
    const services = createMockServices({routes});

    expect(
      services.navigateToRoute('intro', {history: 'push'})
    ).toBeUndefined();
    expect(services.navigateToRoute).toHaveBeenCalledWith('intro', {
      history: 'push',
    });
  });
});

describe('importSystemEntry', () => {
  test('given an importer whose record lacks the name, when it is imported, then it throws naming the missing export', () => {
    const importer = {import: () => ({})};

    expect(() => importSystemEntry(importer, 'thing')).toThrow(
      "Failed to import 'thing': module does not export 'thing'"
    );
  });

  test('given registered falsy values, when they are imported, then they are returned', () => {
    const importer = {import: (name: string) => ({[name]: 0})};

    expect(importSystemEntry(importer, 'zero')).toBe(0);
  });
});
