import type {IEngineConfiguration} from '@configuration/types.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import type {IDevtoolsEngine} from '@/devtools-types.ts';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryResult} from '@/types.ts';

function createConfig(): IEngineConfiguration {
  return {
    id: 'devtools-hook',
    engine: {systemName: 'EligiusEngine'},
    containerSelector: '#root',
    language: 'en-US',
    layoutTemplate: '<div id="stage"></div>',
    availableLanguages: [
      {id: 'lang-1', languageCode: 'en-US', label: 'English'},
    ],
    initActions: [
      {
        id: 'init-1',
        name: 'init',
        startOperations: [
          {
            id: 'op-select',
            systemName: 'selectElement',
            operationData: {selector: '#stage'},
          },
          {
            id: 'op-class',
            systemName: 'addClass',
            operationData: {className: 'ready'},
          },
        ],
        endOperations: [],
      },
    ],
    actions: [],
    eventActions: [],
    timelines: [
      {
        id: 'main',
        uri: 'main',
        type: 'animation',
        duration: 10,
        loop: false,
        selector: '#stage',
        timelineActions: [],
      },
    ],
    timelineProviderSettings: {
      animation: {
        positionSource: {systemName: 'RafPositionSource'},
        container: {systemName: 'DomContainerProvider', selector: '#stage'},
      },
    },
  } as unknown as IEngineConfiguration;
}

describe('devtools hook', () => {
  const results: IEngineFactoryResult[] = [];

  function create(configuration = createConfig()): IEngineFactoryResult {
    const result = new EngineFactory(
      new EligiusResourceImporter(),
      window
    ).createEngine(configuration);
    results.push(result);
    return result;
  }

  beforeEach(() => {
    $('<div id="root"></div>').appendTo(document.body);
  });

  afterEach(async () => {
    for (const result of results.splice(0)) {
      await result.destroy();
    }
    $('#root').remove();
  });

  test('given no hook, when an engine is created and initialised, then it works and observes nothing', async () => {
    const {engine, services} = create();

    await engine.init();

    expect(services.operationObserver).toBeUndefined();
    expect($('#stage').hasClass('ready')).toBe(true);
  });

  test('given a hook, when an engine is created, then the hook receives it before init', () => {
    const registerEngine = vi.fn();
    vi.stubGlobal('__ELIGIUS_DEVTOOLS_HOOK__', {registerEngine});
    const configuration = createConfig();

    const {engine, eventbus, localeManager, services} = create(configuration);

    expect(registerEngine).toHaveBeenCalledTimes(1);
    const registration: IDevtoolsEngine = registerEngine.mock.calls[0][0];
    expect(registration.protocolVersion).toBe(1);
    expect(registration.engine).toBe(engine);
    expect(registration.eventbus).toBe(eventbus);
    expect(registration.localeManager).toBe(localeManager);
    expect(registration.services).toBe(services);
    expect(registration.configuration).toBe(configuration);
    expect($('#stage')).toHaveLength(0);
  });

  test('given a hook that sets an observer, when the engine initialises, then the operations of the init actions are observed', async () => {
    const seen: string[] = [];
    vi.stubGlobal('__ELIGIUS_DEVTOOLS_HOOK__', {
      registerEngine: ({services}: IDevtoolsEngine) => {
        services.operationObserver = {
          afterOperation: ({run, operation}) =>
            seen.push(`${run.action.id} ${operation.id}`),
        };
      },
    });

    await create().engine.init();

    expect(seen).toEqual(['init-1 op-select', 'init-1 op-class']);
  });

  test('given two engines, when only one is observed, then the operations of the other are not reported', async () => {
    const first = create();
    const second = create();
    const beforeOperation = vi.fn();
    first.services.operationObserver = {beforeOperation};

    await second.engine.init();

    expect(beforeOperation).not.toHaveBeenCalled();
  });

  test('given an observed engine, when it is destroyed, then its observer is removed', async () => {
    const {engine, services, destroy} = create();
    services.operationObserver = {beforeOperation: vi.fn()};
    await engine.init();

    await destroy();

    expect(services.operationObserver).toBeUndefined();
  });

  test('given a hook that throws, when an engine is created, then the error is logged and the engine works', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const failure = new Error('tool bug');
    vi.stubGlobal('__ELIGIUS_DEVTOOLS_HOOK__', {
      registerEngine: () => {
        throw failure;
      },
    });

    await create().engine.init();

    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      '[EngineFactory] the devtools hook failed',
      failure
    );
    expect($('#stage').hasClass('ready')).toBe(true);
  });
});
