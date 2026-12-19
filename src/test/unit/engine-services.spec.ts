import type {IAction} from '@action/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createFrameRecorder} from '@test/fixtures/frame-scheduler-factory.ts';
import $ from 'jquery';
import {describe, expect, test, vi} from 'vitest';
import {
  createUnavailableServices,
  EngineServices,
  importSystemEntry,
} from '@/engine-services.ts';
import type {IEligiusEngine, ISimpleResourceImporter} from '@/types.ts';

function createServices(
  importer: ISimpleResourceImporter = new EligiusResourceImporter()
) {
  const eventbus = new Eventbus();
  return {services: new EngineServices(importer, eventbus), eventbus};
}

const showMenu = {name: 'ShowMenu'} as IAction;

type TServicesEngine = Pick<
  IEligiusEngine,
  'engineRoot' | 'onFrame' | 'requestFrame'
>;

/**
 * An engine double whose every onFrame call returns a new remover spy.
 */
function createFrameEngine(root: JQuery<HTMLElement> = $('<div></div>')) {
  const removers: ReturnType<typeof vi.fn>[] = [];
  const onFrame = vi.fn((..._args: Parameters<TServicesEngine['onFrame']>) => {
    const remover = vi.fn();
    removers.push(remover);
    return remover;
  });
  const requestFrame = vi.fn();
  const engine: TServicesEngine = {engineRoot: root, onFrame, requestFrame};
  return {engine, onFrame, requestFrame, removers};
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
});

describe('createUnavailableServices', () => {
  test('given unavailable services, when anything is looked up, then it throws naming the context', () => {
    const services = createUnavailableServices('lintConfiguration');
    const message =
      'lintConfiguration: engine services are not available here (no engine)';

    expect(() => services.getAction('a')).toThrow(message);
    expect(() => services.getImport('a')).toThrow(message);
    expect(() => services.createInstance('a')).toThrow(message);
    expect(() => services.getEngineRoot()).toThrow(message);
  });

  test("given createUnavailableServices('lint'), when onFrame is called, then it throws naming lint", () => {
    const services = createUnavailableServices('lint');
    const message = 'lint: engine services are not available here (no engine)';

    expect(() => services.onFrame(() => {})).toThrow(message);
    expect(() => services.requestFrame()).toThrow(message);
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
