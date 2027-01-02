import {ConfigurationResolver} from '@configuration/configuration-resolver.ts';
import type {
  IEngineConfiguration,
  IEventActionConfiguration,
} from '@configuration/types.ts';
import {ActionRegistryEventbusListener, Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import type {IChoreographyContext} from '@util/gsap/types.ts';
import {beforeEach, describe, expect, type TestContext, test, vi} from 'vitest';
import type {
  IResourceImporter,
  ISimpleResourceImporter,
} from '../../../types.ts';

function createMockImporter() {
  const lookup: Record<string, any> = {};
  return {
    lookup,
    // Unregistered names resolve to a dummy operation function
    import: vi.fn((name: string) => {
      return Object.hasOwn(lookup, name)
        ? {[name]: lookup[name]}
        : {[name]: () => {}};
    }),
    addEntry(name: string, value: any) {
      lookup[name] = value;
    },
  };
}

function createMockActionRegistryListener() {
  return {
    eventAction: undefined as any,
    eventName: '',
    eventTopic: undefined as string | undefined,
    registerAction: vi.fn(function (
      this: any,
      eventAction: any,
      eventName: string,
      eventTopic?: string
    ) {
      this.eventAction = eventAction;
      this.eventName = eventName;
      this.eventTopic = eventTopic;
    }),
  };
}

function createTestConfig(): IEngineConfiguration {
  return {
    id: 'testId',
    engine: {systemName: 'TestEngine'},
    timelineProviderSettings: {} as any,
    containerSelector: 'containerSelector',
    language: 'nl-NL',
    layoutTemplate: 'layoutTemplate',
    cssFiles: [],
    availableLanguages: [],
    initActions: [],
    actions: [],
    eventActions: undefined,
    timelines: [],
  };
}

type ConfigurationResolverSuiteContext = {
  importer: ReturnType<typeof createMockImporter>;
  eventbus: Eventbus;
} & TestContext;

describe<ConfigurationResolverSuiteContext>('ConfigurationResolver', () => {
  beforeEach<ConfigurationResolverSuiteContext>(context => {
    context.importer = createMockImporter();
    context.eventbus = createMockEventbus() as Eventbus;
  });
  test<ConfigurationResolverSuiteContext>('should create', context => {
    // given
    const {importer, eventbus} = context;
    // test
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // expect
    expect(resolver).not.toBeNull();
  });
  test<ConfigurationResolverSuiteContext>('should initialize event actions', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.eventActions = [
      {
        id: 'test',
        name: 'TestAction',
        eventName: 'testEvent',
        eventTopic: 'testTopic',
        startOperations: [
          {
            id: 'test',
            systemName: 'selectElement',
            operationData: {
              selector: '#progress',
            },
          },
        ],
      },
    ];
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );
    const registry = createMockActionRegistryListener();

    // test
    resolver.process(config, registry as any);

    // expect
    expect(registry.eventAction).not.toBeUndefined();
    expect(registry.eventName).toBe('testEvent');
    expect(registry.eventAction?.id).toBe('test');
    expect(registry.eventTopic).toBe('testTopic');
  });
  test<ConfigurationResolverSuiteContext>('should initialize initActions', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.initActions = [
      {
        id: 'test',
        name: 'TestAction',
        startOperations: [
          {
            id: 'test',
            systemName: 'selectElement',
            operationData: {
              selector: '#progress',
            },
          },
        ],
        endOperations: [
          {
            id: 'test2',
            systemName: 'removeElement',
            operationData: {
              selector: '#progress',
            },
          },
        ],
      },
    ];
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    const [, processedConfig] = resolver.process(config);

    // expect
    const actionConfig = config.initActions[0];
    const resolvedAction = processedConfig.initActions[0];

    expect(resolvedAction).not.toBeUndefined();
    expect(resolvedAction.id).toBe(actionConfig.id);
    expect(resolvedAction.name).toBe(actionConfig.name);
    expect(resolvedAction.startOperations.length).toBe(
      actionConfig.startOperations.length
    );
    expect(resolvedAction.endOperations.length).toBe(
      actionConfig.endOperations.length
    );

    let operationConfig = actionConfig.startOperations[0];
    let resolvedOperation = resolvedAction.startOperations[0];

    expect(resolvedOperation.instance).not.toBeUndefined();
    expect(resolvedOperation.id).toBe(operationConfig.id);
    expect(resolvedOperation.systemName).toBe(operationConfig.systemName);
    expect(resolvedOperation.operationData).toEqual(
      operationConfig.operationData
    );

    operationConfig = actionConfig.endOperations[0];
    resolvedOperation = resolvedAction.endOperations[0];

    expect(resolvedOperation.instance).not.toBeUndefined();
    expect(resolvedOperation.id).toBe(operationConfig.id);
    expect(resolvedOperation.systemName).toBe(operationConfig.systemName);
    expect(resolvedOperation.operationData).toEqual(
      operationConfig.operationData
    );
  });
  test<ConfigurationResolverSuiteContext>('should initialize actions', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.actions = [
      {
        id: 'test',
        name: 'TestAction',
        startOperations: [
          {
            id: 'test',
            systemName: 'selectElement',
            operationData: {
              selector: '#progress',
            },
          },
        ],
        endOperations: [
          {
            id: 'test2',
            systemName: 'removeElement',
            operationData: {
              selector: '#progress',
            },
          },
        ],
      },
    ];
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    const [actionsLookup, processedConfig] = resolver.process(config);

    // expect
    const resolvedAction = actionsLookup['TestAction'];
    expect(resolvedAction).not.toBeNull();
    expect(processedConfig.actions).not.toBeUndefined();
    expect(processedConfig.actions[0]).not.toBeUndefined();
    expect(
      processedConfig.actions[0].startOperations[0].instance
    ).not.toBeUndefined();
    expect(
      processedConfig.actions[0].endOperations[0].instance
    ).not.toBeUndefined();
  });
  test<ConfigurationResolverSuiteContext>('should initialize timeline actions', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    // Every timeline type needs provider settings
    config.timelineProviderSettings = {
      animation: {positionSource: {systemName: 'RafPositionSource'}},
    };
    config.timelines = [
      {
        id: '111-222-333-444',
        uri: 'uri',
        type: 'animation',
        duration: 100,
        loop: false,
        selector: '#selector',
        timelineActions: [
          {
            id: 'test',
            name: 'TestAction',
            duration: {
              start: 10,
              end: 15,
            },
            startOperations: [
              {
                id: 'test',
                systemName: 'selectElement',
                operationData: {
                  selector: '#progress',
                },
              },
            ],
            endOperations: [
              {
                id: 'test2',
                systemName: 'removeElement',
                operationData: {
                  selector: '#progress',
                },
              },
            ],
          },
        ],
      },
    ];
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    const [, processedConfig] = resolver.process(config);

    // expect
    const timeline = config.timelines[0];
    const resolvedTimeline = processedConfig.timelines[0];

    expect(timeline.id).toBe(resolvedTimeline.id);
    expect(timeline.uri).toBe(resolvedTimeline.uri);
    expect(timeline.type).toBe(resolvedTimeline.type);
    expect(timeline.duration).toBe(resolvedTimeline.duration);
    expect(timeline.loop).toBe(resolvedTimeline.loop);
    expect(timeline.selector).toBe(resolvedTimeline.selector);

    const actionConfig = timeline.timelineActions[0];
    const resolvedAction: any = resolvedTimeline.timelineActions[0];
    expect(resolvedAction).not.toBeNull();
    expect(resolvedAction.eventbus).toBe(eventbus);
    expect(resolvedAction.id).toBe(actionConfig.id);
    expect(resolvedAction.name).toBe(actionConfig.name);
    expect(resolvedAction.timelineUri).toBe(timeline.uri);
  });
  test<ConfigurationResolverSuiteContext>('given a configuration with routes, when processed, then resolvedConfiguration.routes holds absolute positions', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.timelineProviderSettings = {
      animation: {positionSource: {systemName: 'RafPositionSource'}},
    };
    config.timelines = [
      {
        id: 'main-id',
        uri: 'main',
        type: 'animation',
        duration: 100,
        loop: false,
        selector: '#selector',
        timelineActions: [
          {
            id: 'chapter-2-id',
            name: 'Chapter2',
            duration: {start: 42.5, end: 60},
            startOperations: [],
            endOperations: [],
          },
        ],
      },
    ];
    config.routes = [
      {name: 'chapter-2', timelineUri: 'main', action: 'Chapter2'},
      {name: 'epilogue', timelineUri: 'main', position: 90},
    ];
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    const [, processedConfig] = resolver.process(config);

    // expect
    expect(processedConfig.routes).toEqual([
      {name: 'chapter-2', timelineUri: 'main', position: 42.5, menu: true},
      {name: 'epilogue', timelineUri: 'main', position: 90, menu: true},
    ]);
  });
  test<ConfigurationResolverSuiteContext>('given a configuration without routes, when processed, then resolvedConfiguration.routes is empty', context => {
    // given
    const {importer, eventbus} = context;
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    const [, processedConfig] = resolver.process(createTestConfig());

    // expect
    expect(processedConfig.routes).toEqual([]);
  });
  test<ConfigurationResolverSuiteContext>("given routes 'json:routes', when processed, then it throws at routes before placeholders are resolved", context => {
    // given
    const {importer, eventbus} = context;
    importer.addEntry('routes', [
      {name: 'intro', timelineUri: 'main', position: 0},
    ]);
    const config = createTestConfig();
    (config as any).routes = 'json:routes';
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test + expect
    expect(() => resolver.process(config)).toThrowError(
      /^Invalid configuration at routes: expected an array of routes, got a string\. The list itself cannot be a json: or config: placeholder/
    );
    expect(importer.import).not.toHaveBeenCalledWith('routes');
    expect(config.routes).toBe('json:routes');
  });
  test<ConfigurationResolverSuiteContext>('given an invalid route and event actions, when processed, then it throws and no event action was registered', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.timelineProviderSettings = {
      animation: {positionSource: {systemName: 'RafPositionSource'}},
    };
    config.timelines = [
      {
        id: 'main-id',
        uri: 'main',
        type: 'animation',
        duration: 100,
        loop: false,
        selector: '#selector',
        timelineActions: [],
      },
    ];
    config.routes = [{name: 'intro', timelineUri: 'mian', position: 0}];
    config.eventActions = [
      {id: 'evt', name: 'Evt', eventName: 'evt', startOperations: []},
    ];
    const registry = createMockActionRegistryListener();
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    expect(() => resolver.process(config, registry as any)).toThrowError(
      "Invalid configuration at routes[0].timelineUri: no timeline has uri 'mian'. Did you mean 'main'?"
    );

    // expect
    expect(registry.registerAction).not.toHaveBeenCalled();
  });
  test<ConfigurationResolverSuiteContext>('given a route name with a placeholder, when processed, then it throws at routes[0].name and the placeholder is not resolved', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.routes = [{name: 'config:id', timelineUri: 'main', position: 0}];
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test + expect
    expect(() => resolver.process(config)).toThrowError(
      /^Invalid configuration at routes\[0\]\.name: 'config:id' is not a valid route name\./
    );
  });
  test<ConfigurationResolverSuiteContext>('should resolve config: properties', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.id = 'config:engine.systemName';
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    const [, processedConfig] = resolver.process(config);

    // expect
    expect(processedConfig.id).toBe(config.engine.systemName);
  });

  test<ConfigurationResolverSuiteContext>('should resolve json: properties', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.id = 'json:test';
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );
    importer.addEntry('test', {
      test: 'testValue',
    });

    // test
    resolver.process(config);

    // expect
    expect((config.id as any).test).toBe('testValue');
  });

  test<ConfigurationResolverSuiteContext>('should resolve template: properties', context => {
    // given
    const {importer, eventbus} = context;
    const config = createTestConfig();
    config.layoutTemplate = 'template:test';

    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );
    importer.addEntry('test', '<div>This is my template</div>');

    // test
    resolver.process(config);

    // expect
    expect(config.layoutTemplate).toBe('<div>This is my template</div>');
  });

  describe<ConfigurationResolverSuiteContext>('unknown operations', () => {
    function createActionWithOperation(systemName: string) {
      return {
        id: 'action-id',
        name: 'TestAction',
        startOperations: [
          {
            id: 'op-id',
            systemName,
            operationData: {selector: '#progress'},
          },
        ],
        endOperations: [],
      } as any;
    }

    test<ConfigurationResolverSuiteContext>('given a config whose action startOperation has systemName selectElemnt, when process is called, then it throws naming the operation, its JSON path and the closest known name', context => {
      // given
      const {importer, eventbus} = context;
      importer.addEntry('selectElemnt', undefined);
      const resourceImporter = {
        ...importer,
        import: importer.import,
        getOperationNames: () => ['selectElement', 'removeElement', 'when'],
      };
      const config = createTestConfig();
      config.actions = [createActionWithOperation('selectElemnt')];
      const resolver = new ConfigurationResolver(
        resourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unknown operation 'selectElemnt' at actions[0].startOperations[0].systemName. Did you mean 'selectElement'?"
      );
    });

    test<ConfigurationResolverSuiteContext>('given an unknown end operation in a timeline action, when process is called, then the error names the timeline action JSON path', context => {
      // given
      const {importer, eventbus} = context;
      importer.addEntry('doesNotExist', undefined);
      const config = createTestConfig();
      const timelineAction = {
        ...createActionWithOperation('selectElement'),
        duration: {start: 0, end: 1},
        endOperations: [
          {id: 'a', systemName: 'removeElement', operationData: {}},
          {id: 'b', systemName: 'doesNotExist', operationData: {}},
        ],
      };
      config.timelines = [
        {
          id: 't1',
          uri: 'uri',
          type: 'animation',
          duration: 10,
          loop: false,
          selector: '#sel',
          timelineActions: [timelineAction, timelineAction],
        },
      ];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unknown operation 'doesNotExist' at timelines[0].timelineActions[0].endOperations[1].systemName. Check the spelling, or make sure the operation is available from the resource importer."
      );
    });

    test<ConfigurationResolverSuiteContext>('given an unknown operation in an init action, when process is called, then the error names the initActions path', context => {
      // given
      const {importer, eventbus} = context;
      importer.addEntry('nope', {});
      const config = createTestConfig();
      config.initActions = [
        createActionWithOperation('selectElement'),
        createActionWithOperation('nope'),
      ];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        /at initActions\[1\]\.startOperations\[0\]\.systemName/
      );
    });

    test<ConfigurationResolverSuiteContext>('given an unknown operation in an event action, when process is called, then the error names the eventActions path', context => {
      // given
      const {importer, eventbus} = context;
      importer.addEntry('nope', undefined);
      const config = createTestConfig();
      config.eventActions = [
        {
          ...createActionWithOperation('nope'),
          eventName: 'evt',
        },
      ];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() =>
        resolver.process(config, createMockActionRegistryListener() as any)
      ).toThrowError(/at eventActions\[0\]\.startOperations\[0\]\.systemName/);
    });

    test<ConfigurationResolverSuiteContext>('given an importer that throws for unknown names, when process is called with a misspelled operation, then the resolver error names the JSON path and keeps the importer error as cause', context => {
      // given
      const {eventbus} = context;
      const importerError = new Error("unknown system name 'selectElemnt'");
      const throwingImporter = {
        import: (name: string) => {
          if (name === 'selectElemnt') {
            throw importerError;
          }
          return {[name]: () => {}};
        },
        getOperationNames: () => ['selectElement'],
      };
      const config = createTestConfig();
      config.actions = [createActionWithOperation('selectElemnt')];
      const resolver = new ConfigurationResolver(
        throwingImporter,
        eventbus,
        createMockServices()
      );

      // test
      let error: any;
      try {
        resolver.process(config);
      } catch (e) {
        error = e;
      }

      // expect
      expect(error.message).toBe(
        "Unknown operation 'selectElemnt' at actions[0].startOperations[0].systemName. Did you mean 'selectElement'?"
      );
      expect(error.cause).toBe(importerError);
    });
  });

  describe<ConfigurationResolverSuiteContext>('unknown placeholder imports', () => {
    function createThrowingImporter() {
      return {
        import: (name: string): Record<string, any> => {
          throw new Error(`unknown system name '${name}'`);
        },
      };
    }

    test<ConfigurationResolverSuiteContext>('given an importer that throws for an unknown template, when process is called, then the error names the placeholder and keeps the importer message', context => {
      // given
      const {eventbus} = context;
      const config = createTestConfig();
      config.layoutTemplate = 'template:mian';
      const resolver = new ConfigurationResolver(
        createThrowingImporter(),
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unable to resolve placeholder 'template:mian' at layoutTemplate: unknown system name 'mian'"
      );
    });

    test<ConfigurationResolverSuiteContext>('given an importer that throws for an unknown json import, when process is called, then the error names the placeholder', context => {
      // given
      const {eventbus} = context;
      const config = createTestConfig();
      config.id = 'json:data';
      const resolver = new ConfigurationResolver(
        createThrowingImporter(),
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        /^Unable to resolve placeholder 'json:data' at id: /
      );
    });
  });

  describe<ConfigurationResolverSuiteContext>('duplicate action names', () => {
    function createAction(id: string, name: string) {
      return {id, name, startOperations: [], endOperations: []} as any;
    }

    test<ConfigurationResolverSuiteContext>('given two actions configured with the same name, when process is called, then it throws naming the duplicate name and both JSON paths', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.actions = [
        createAction('1', 'Show'),
        createAction('2', 'Hide'),
        createAction('3', 'Show'),
      ];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Duplicate action name 'Show' at actions[0].name and actions[2].name"
      );
    });

    test<ConfigurationResolverSuiteContext>('given an event action with the same name as an action, when process is called, then it throws naming both JSON paths', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.actions = [createAction('1', 'Show')];
      config.eventActions = [{...createAction('2', 'Show'), eventName: 'evt'}];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() =>
        resolver.process(config, createMockActionRegistryListener() as any)
      ).toThrowError(
        "Duplicate action name 'Show' at actions[0].name and eventActions[0].name"
      );
    });

    test<ConfigurationResolverSuiteContext>('given actions with unique names, when process is called, then the lookup contains every action', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.actions = [createAction('1', 'Show'), createAction('2', 'Hide')];
      config.eventActions = [{...createAction('3', 'Evt'), eventName: 'evt'}];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      const [lookup] = resolver.process(
        config,
        createMockActionRegistryListener() as any
      );

      // expect
      expect(Object.keys(lookup)).toEqual(['Show', 'Hide', 'Evt']);
    });
  });

  describe<ConfigurationResolverSuiteContext>('placeholder order', () => {
    test<ConfigurationResolverSuiteContext>('given config with id config:layoutTemplate declared before layoutTemplate template:main, when process is called, then resolved id equals the imported template html', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.id = 'config:layoutTemplate';
      config.layoutTemplate = 'template:main';
      importer.addEntry('main', '<div>main</div>');
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      const [, processedConfig] = resolver.process(config);

      // expect
      expect(processedConfig.id).toBe('<div>main</div>');
      expect(processedConfig.layoutTemplate).toBe('<div>main</div>');
    });

    test<ConfigurationResolverSuiteContext>('given a config: placeholder that points at another config: placeholder declared later, when process is called, then both resolve to the final value', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.id = 'config:containerSelector';
      config.containerSelector = 'config:engine.systemName';
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      const [, processedConfig] = resolver.process(config);

      // expect
      expect(processedConfig.id).toBe('TestEngine');
      expect(processedConfig.containerSelector).toBe('TestEngine');
    });

    test<ConfigurationResolverSuiteContext>('given two config: placeholders that point at each other, when process is called, then it throws a circular placeholder error', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.id = 'config:containerSelector';
      config.containerSelector = 'config:id';
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        /Circular config: placeholder/
      );
    });
  });
  describe<ConfigurationResolverSuiteContext>('non-operation exports', () => {
    function createTimelineWithOperation(systemName: string): any {
      return {
        id: 't1',
        uri: 'uri',
        type: 'animation',
        duration: 10,
        loop: false,
        selector: '#sel',
        timelineActions: [
          {
            id: 'a1',
            name: 'A',
            duration: {start: 0, end: 1},
            startOperations: [{id: 'o1', systemName, operationData: {}}],
            endOperations: [],
          },
        ],
      };
    }

    test<ConfigurationResolverSuiteContext>('given a timeline action whose startOperations contains systemName LabelController, when process is called with EligiusResourceImporter, then it throws naming the JSON path and pointing at addControllerToElement', context => {
      // given
      const {eventbus} = context;
      const config = createTestConfig();
      config.timelineProviderSettings = {
        animation: {positionSource: {systemName: 'RafPositionSource'}},
      };
      config.timelines = [createTimelineWithOperation('LabelController')];
      const resolver = new ConfigurationResolver(
        new EligiusResourceImporter(),
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unknown operation 'LabelController' at timelines[0].timelineActions[0].startOperations[0].systemName. 'LabelController' is a controller, not an operation: attach it with the addControllerToElement operation."
      );
    });

    test<ConfigurationResolverSuiteContext>('given an importer without name lists that returns a class for an operation name, when process is called, then it throws naming the JSON path', context => {
      // given
      const {importer, eventbus} = context;
      importer.addEntry('SomeClass', class SomeClass {});
      const config = createTestConfig();
      config.actions = [
        {
          id: 'a',
          name: 'A',
          startOperations: [{id: 'o', systemName: 'SomeClass'}],
          endOperations: [],
        },
      ];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unknown operation 'SomeClass' at actions[0].startOperations[0].systemName. 'SomeClass' is a class, not an operation function."
      );
    });
  });

  describe<ConfigurationResolverSuiteContext>('structural validation', () => {
    function createTimeline(timelineAction: any): any {
      return {
        id: 't1',
        uri: 'uri',
        type: 'animation',
        duration: 10,
        loop: false,
        selector: '#sel',
        timelineActions: [timelineAction],
      };
    }

    function createResolver(context: ConfigurationResolverSuiteContext) {
      return new ConfigurationResolver(
        context.importer as unknown as ISimpleResourceImporter,
        context.eventbus,
        createMockServices()
      );
    }

    function createValidConfig() {
      const config = createTestConfig();
      config.timelineProviderSettings = {
        animation: {positionSource: {systemName: 'RafPositionSource'}},
      };
      return config;
    }

    test<ConfigurationResolverSuiteContext>('given a timeline action configuration without a duration, when process is called, then it throws an error naming timelines[0].timelineActions[0].duration', context => {
      // given
      const config = createValidConfig();
      config.timelines = [
        createTimeline({
          id: 'a',
          name: 'Intro',
          startOperations: [],
          endOperations: [],
        }),
      ];

      // test + expect
      expect(() => createResolver(context).process(config)).toThrowError(
        'Invalid configuration at timelines[0].timelineActions[0].duration: expected {start: number, end?: number}, got undefined.'
      );
    });

    test<ConfigurationResolverSuiteContext>('given a timeline action whose duration end is lower than its start, when process is called, then it throws naming the end', context => {
      // given
      const config = createValidConfig();
      config.timelines = [
        createTimeline({
          id: 'a',
          name: 'Intro',
          duration: {start: 5, end: 2},
          startOperations: [],
          endOperations: [],
        }),
      ];

      // test + expect
      expect(() => createResolver(context).process(config)).toThrowError(
        'Invalid configuration at timelines[0].timelineActions[0].duration.end: end (2) must not be lower than start (5).'
      );
    });

    test<ConfigurationResolverSuiteContext>('given a timeline action with a negative start, when process is called, then it throws naming the start', context => {
      // given
      const config = createValidConfig();
      config.timelines = [
        createTimeline({
          id: 'a',
          name: 'Intro',
          duration: {start: -1},
          startOperations: [],
          endOperations: [],
        }),
      ];

      // test + expect
      expect(() => createResolver(context).process(config)).toThrowError(
        'Invalid configuration at timelines[0].timelineActions[0].duration.start: expected a number >= 0, got -1.'
      );
    });

    test<ConfigurationResolverSuiteContext>('given a timeline action with an open end of -1 or no end, when process is called, then it resolves', context => {
      // given
      const config = createValidConfig();
      const timeline = createTimeline({
        id: 'a',
        name: 'Intro',
        duration: {start: 0, end: -1},
        startOperations: [],
        endOperations: [],
      });
      timeline.timelineActions.push({
        id: 'b',
        name: 'Outro',
        duration: {start: 0},
        startOperations: [],
        endOperations: [],
      });
      config.timelines = [timeline];

      // test
      const [, resolved] = createResolver(context).process(config);

      // expect
      expect(resolved.timelines[0].timelineActions.length).toBe(2);
    });

    test<ConfigurationResolverSuiteContext>('given an action without startOperations, when process is called, then it throws naming actions[0].startOperations', context => {
      // given
      const config = createValidConfig();
      config.actions = [{id: 'a', name: 'A', endOperations: []} as any];

      // test + expect
      expect(() => createResolver(context).process(config)).toThrowError(
        'Invalid configuration at actions[0].startOperations: expected an array, got undefined.'
      );
    });

    test<ConfigurationResolverSuiteContext>('given an init action without endOperations, when process is called, then it throws naming initActions[0].endOperations', context => {
      // given
      const config = createValidConfig();
      config.initActions = [{id: 'a', name: 'A', startOperations: []} as any];

      // test + expect
      expect(() => createResolver(context).process(config)).toThrowError(
        'Invalid configuration at initActions[0].endOperations: expected an array, got undefined.'
      );
    });

    test<ConfigurationResolverSuiteContext>('given a configuration without actions and a timeline without timelineActions, when process is called, then it throws naming the missing list', context => {
      // given
      const withoutActions = createValidConfig();
      delete (withoutActions as any).actions;
      const withoutTimelineActions = createValidConfig();
      withoutTimelineActions.timelines = [
        {...createTimeline({}), timelineActions: undefined},
      ];

      // test + expect
      expect(() =>
        createResolver(context).process(withoutActions)
      ).toThrowError(
        'Invalid configuration at actions: expected an array, got undefined.'
      );
      expect(() =>
        createResolver(context).process(withoutTimelineActions)
      ).toThrowError(
        'Invalid configuration at timelines[0].timelineActions: expected an array, got undefined.'
      );
    });

    test<ConfigurationResolverSuiteContext>('given eventActions that is not an array, when process is called, then it throws naming eventActions', context => {
      // given
      const config = createValidConfig();
      config.eventActions = {} as any;

      // test + expect
      expect(() =>
        createResolver(context).process(
          config,
          createMockActionRegistryListener() as any
        )
      ).toThrowError(
        'Invalid configuration at eventActions: expected an array, got an object.'
      );
    });

    test<ConfigurationResolverSuiteContext>('given a mediaplayer timeline and provider settings for animation only, when process is called, then it throws naming the missing provider settings', context => {
      // given
      const config = createValidConfig();
      config.timelines = [
        {...createTimeline({}), type: 'mediaplayer', timelineActions: []},
      ];

      // test + expect
      expect(() => createResolver(context).process(config)).toThrowError(
        "Missing timeline provider settings at timelineProviderSettings.mediaplayer for timelines[0] (type 'mediaplayer')."
      );
    });

    test<ConfigurationResolverSuiteContext>('given timelineProviderSettings that is not an object, when process is called, then it throws naming timelineProviderSettings', context => {
      // given
      const config = createValidConfig();
      config.timelineProviderSettings = undefined;

      // test + expect
      expect(() => createResolver(context).process(config)).toThrowError(
        /^Configuration incomplete: it needs to have at least one timeline provider setting at timelineProviderSettings/
      );
    });
  });

  describe<ConfigurationResolverSuiteContext>('event action registration', () => {
    test<ConfigurationResolverSuiteContext>('given action Show and eventAction Show, when process throws for the duplicate name, then the event action is not registered', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.actions = [
        {id: '1', name: 'Show', startOperations: [], endOperations: []},
      ];
      config.eventActions = [
        {id: '2', name: 'Show', eventName: 'lang-changed', startOperations: []},
      ];
      const registry = createMockActionRegistryListener();
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      expect(() => resolver.process(config, registry as any)).toThrowError(
        /Duplicate action name 'Show'/
      );

      // expect
      expect(registry.registerAction).not.toHaveBeenCalled();
    });

    test<ConfigurationResolverSuiteContext>('given a valid event action, when process is called, then it is registered once with its event name and topic', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.eventActions = [
        {
          id: '2',
          name: 'OnLang',
          eventName: 'lang-changed',
          eventTopic: 'topic',
          startOperations: [],
        },
      ];
      const registry = createMockActionRegistryListener();
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      const [lookup] = resolver.process(config, registry as any);

      // expect
      expect(registry.registerAction).toHaveBeenCalledTimes(1);
      expect(registry.registerAction).toHaveBeenCalledWith(
        lookup.OnLang,
        'lang-changed',
        'topic'
      );
    });
  });

  describe<ConfigurationResolverSuiteContext>('placeholder errors', () => {
    test<ConfigurationResolverSuiteContext>('given an importer that returns an empty record for an unknown template, when process is called with layoutTemplate template:mian, then it throws naming the placeholder and the JSON path', context => {
      // given
      const {eventbus} = context;
      const config = createTestConfig();
      config.layoutTemplate = 'template:mian';
      const resolver = new ConfigurationResolver(
        {import: () => ({})},
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unable to resolve placeholder 'template:mian' at layoutTemplate: unknown name 'mian'."
      );
    });

    test<ConfigurationResolverSuiteContext>('given an importer that returns an empty record for a json import inside an operation, when process is called, then the error names the operation data path', context => {
      // given
      const {eventbus} = context;
      const config = createTestConfig();
      config.actions = [
        {
          id: 'a',
          name: 'A',
          startOperations: [
            {
              id: 'o',
              systemName: 'setData',
              operationData: {properties: 'json:missing'},
            },
          ],
          endOperations: [],
        },
      ];
      const resolver = new ConfigurationResolver(
        {import: () => ({})},
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unable to resolve placeholder 'json:missing' at actions[0].startOperations[0].operationData.properties: unknown name 'missing'."
      );
    });

    test<ConfigurationResolverSuiteContext>('given operation data holding a class instance with a placeholder-like string, when process is called, then the instance is not walked or rewritten', context => {
      // given
      const {eventbus} = context;
      class Widget {
        label = 'template:widget';
      }
      const widget = new Widget();
      const config = createTestConfig();
      config.actions = [
        {
          id: 'a',
          name: 'A',
          startOperations: [
            {
              id: 'o',
              systemName: 'setData',
              operationData: {properties: {widget, title: 'template:title'}},
            },
          ],
          endOperations: [],
        },
      ];
      const importer = {
        import: vi.fn((name: string) =>
          name === 'setData'
            ? {setData: (data: any) => data}
            : {[name]: `<p>${name}</p>`}
        ),
      };
      const resolver = new ConfigurationResolver(
        importer as any,
        eventbus,
        createMockServices()
      );

      // test
      const [, resolved] = resolver.process(config);

      // expect
      const properties = (
        resolved.actions[0].startOperations[0].operationData as any
      ).properties;
      expect(properties.title).toBe('<p>title</p>');
      expect(properties.widget).toBe(widget);
      expect(widget.label).toBe('template:widget');
      expect(importer.import).not.toHaveBeenCalledWith('widget');
    });

    test<ConfigurationResolverSuiteContext>('given an importer that registers a template with an undefined value, when process is called, then the placeholder resolves to undefined without an error', context => {
      // given
      const {eventbus} = context;
      const config = createTestConfig();
      config.layoutTemplate = 'template:empty';
      const resolver = new ConfigurationResolver(
        {import: (name: string) => ({[name]: undefined})},
        eventbus,
        createMockServices()
      );

      // test
      const [, resolved] = resolver.process(config);

      // expect
      expect(resolved.layoutTemplate).toBeUndefined();
    });

    test<ConfigurationResolverSuiteContext>('given a config: placeholder whose last segment does not exist, when process is called, then it throws naming the placeholder and the JSON path', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.containerSelector = 'config:engine.systemNam';
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test + expect
      expect(() => resolver.process(config)).toThrowError(
        "Unable to resolve placeholder 'config:engine.systemNam' at containerSelector: the configuration has no value at 'engine.systemNam'."
      );
    });

    test<ConfigurationResolverSuiteContext>('given a config: placeholder with a missing intermediate segment inside an array, when process is called, then it throws naming the placeholder and the JSON path and keeps the cause', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.cssFiles = ['a.css', 'config:missing.file'];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      let error: any;
      try {
        resolver.process(config);
      } catch (e) {
        error = e;
      }

      // expect
      expect(error.message).toMatch(
        /^Unable to resolve placeholder 'config:missing\.file' at cssFiles\[1\]: .*'missing\.file' cannot be resolved/i
      );
      expect(error.cause).toBeInstanceOf(Error);
    });
  });

  describe<ConfigurationResolverSuiteContext>('input ownership', () => {
    test<ConfigurationResolverSuiteContext>('given a configuration, when process is called, then the resolved cssFiles is a copy of the input list', context => {
      // given
      const {importer, eventbus} = context;
      const config = createTestConfig();
      config.cssFiles = ['a.css'];
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      const [, resolved] = resolver.process(config);

      // expect
      expect(resolved.cssFiles).toEqual(['a.css']);
      expect(resolved.cssFiles).not.toBe(config.cssFiles);
    });

    test<ConfigurationResolverSuiteContext>('given a json: placeholder on an untyped extra key, when processed, then it is resolved (moved test)', context => {
      // given
      // The value contains placeholder strings, and the configuration is
      // processed twice: the importer-owned value is never rewritten
      const {importer, eventbus} = context;
      const owned = {html: 'template:other', id: 'config:engine.systemName'};
      importer.addEntry('data', owned);
      importer.addEntry('other', '<p>other</p>');
      const config = createTestConfig();
      (config as any).extraData = 'json:data';
      const resolver = new ConfigurationResolver(
        importer as unknown as ISimpleResourceImporter,
        eventbus,
        createMockServices()
      );

      // test
      resolver.process(config);
      // The first pass replaces the placeholder with a copy of the import,
      // which the second pass may change
      const resolvedOnce = structuredClone((config as any).extraData);
      const isCopy = (config as any).extraData !== owned;
      resolver.process(config);

      // expect
      expect(resolvedOnce).toEqual(owned);
      expect(isCopy).toBe(true);
      expect(owned).toEqual({
        html: 'template:other',
        id: 'config:engine.systemName',
      });
    });
  });
});

describe('ConfigurationResolver with registered resources', () => {
  function createConfigWithOperation(
    systemName: string,
    operationData: Record<string, unknown> = {}
  ): IEngineConfiguration {
    const config = createTestConfig();
    config.actions = [
      {
        id: 'action-id',
        name: 'TestAction',
        startOperations: [{id: 'op-id', systemName, operationData}],
        endOperations: [],
      },
    ];
    return config;
  }

  class CustomController {
    name = 'CustomController';
    init() {}
    attach() {}
    detach() {}
  }

  test('given a registered operation, when a configuration uses it, then the resolved operation is the registered function', () => {
    // given
    const trackEvent = (operationData: any) => operationData;
    const importer = new EligiusResourceImporter({operations: {trackEvent}});
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test
    const [, resolved] = resolver.process(
      createConfigWithOperation('trackEvent', {category: 'intro'})
    );

    // expect
    const [operation] = (resolved.actions[0] as any).startOperations;
    expect(operation.instance).toBe(trackEvent);
    expect(operation.operationData).toEqual({category: 'intro'});
  });

  test('given a misspelled registered operation name, when process is called, then the did-you-mean hint suggests the registered operation', () => {
    // given
    const importer = new EligiusResourceImporter({
      operations: {trackAnalyticsEvent: (data: any) => data},
    });
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test + expect
    expect(() =>
      resolver.process(createConfigWithOperation('trackAnalyticEvent'))
    ).toThrowError(
      "Unknown operation 'trackAnalyticEvent' at actions[0].startOperations[0].systemName. Did you mean 'trackAnalyticsEvent'?"
    );
  });

  test('given a registered function used as an operation systemName, when process is called, then it throws pointing at customFunction', () => {
    // given
    const importer = new EligiusResourceImporter({
      functions: {formatPrice: () => undefined},
    });
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test + expect
    expect(() =>
      resolver.process(createConfigWithOperation('formatPrice'))
    ).toThrowError(
      "Unknown operation 'formatPrice' at actions[0].startOperations[0].systemName. 'formatPrice' is a custom function, not an operation: call it with the customFunction operation ({systemName: 'formatPrice'})."
    );
  });

  test('given a registered controller used as an operation systemName, when process is called, then it throws pointing at addControllerToElement', () => {
    // given
    const importer = new EligiusResourceImporter({
      controllers: {CustomController},
    });
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test + expect
    expect(() =>
      resolver.process(createConfigWithOperation('CustomController'))
    ).toThrowError(
      "Unknown operation 'CustomController' at actions[0].startOperations[0].systemName. 'CustomController' is a controller, not an operation: attach it with the addControllerToElement operation."
    );
  });

  test('given an importer listing renderer Globe, when an operation has systemName Globe, then it throws naming the JSON path and that Globe is a renderer', () => {
    // given
    class Globe {
      setup() {}
      render() {}
      dispose() {}
    }
    const importer = new EligiusResourceImporter({renderers: {Globe}});
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test + expect
    expect(() =>
      resolver.process(createConfigWithOperation('Globe'))
    ).toThrowError(
      "Unknown operation 'Globe' at actions[0].startOperations[0].systemName. 'Globe' is a renderer, not an operation: name it in the renderer property of a CanvasController."
    );
  });

  test('given a hand-written importer listing renderer Globe, when an operation has systemName Globe, then it throws that Globe is a renderer', () => {
    // given
    class Globe {
      setup() {}
      render() {}
      dispose() {}
    }
    const defaults = new EligiusResourceImporter();
    const importer: IResourceImporter = {
      getOperationNames: () => defaults.getOperationNames(),
      getControllerNames: () => defaults.getControllerNames(),
      getProviderNames: () => defaults.getProviderNames(),
      getRendererNames: () => ['Globe'],
      import: (name: string) =>
        name === 'Globe' ? {Globe} : defaults.import(name),
    };
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test + expect
    expect(() =>
      resolver.process(createConfigWithOperation('Globe'))
    ).toThrowError(
      "'Globe' is a renderer, not an operation: name it in the renderer property of a CanvasController."
    );
  });

  test('given an importer listing choreography ChartIntro, when an operation has systemName ChartIntro, then it throws naming the JSON path and pointing to runChoreography', () => {
    // given
    class ChartIntro {
      build({gsap}: IChoreographyContext) {
        return gsap.timeline();
      }
    }
    const importer = new EligiusResourceImporter({
      choreographies: {ChartIntro},
    });
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test + expect
    expect(() =>
      resolver.process(createConfigWithOperation('ChartIntro'))
    ).toThrowError(
      "Unknown operation 'ChartIntro' at actions[0].startOperations[0].systemName. 'ChartIntro' is a choreography, not an operation: name it in the choreography property of the runChoreography operation."
    );
  });

  test('given a hand-written importer without getRendererNames, when an operation names a class it provides, then it throws that it is a class', () => {
    // given: getRendererNames is optional, this importer leaves it out
    class Globe {
      setup() {}
      render() {}
      dispose() {}
    }
    const defaults = new EligiusResourceImporter();
    const importer: IResourceImporter = {
      getOperationNames: () => defaults.getOperationNames(),
      getControllerNames: () => defaults.getControllerNames(),
      getProviderNames: () => defaults.getProviderNames(),
      import: (name: string) =>
        name === 'Globe' ? {Globe} : defaults.import(name),
    };
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );

    // test + expect
    expect(() =>
      resolver.process(createConfigWithOperation('Globe'))
    ).toThrowError(
      "Unknown operation 'Globe' at actions[0].startOperations[0].systemName. 'Globe' is a class, not an operation function."
    );
  });

  test('given a registered template and JSON value, when the configuration has template: and json: placeholders, then they are replaced, the JSON with a copy', () => {
    // given
    const settings = {colors: ['red', 'green']};
    const importer = new EligiusResourceImporter({
      templates: {layout: '<div id="stage"></div>'},
      json: {settings},
    });
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );
    const config = createConfigWithOperation('log', {
      logValue: 'json:settings',
    });
    config.layoutTemplate = 'template:layout';

    // test
    const [, resolved] = resolver.process(config);

    // expect
    expect(resolved.layoutTemplate).toBe('<div id="stage"></div>');
    const [operation] = (resolved.actions[0] as any).startOperations;
    expect(operation.operationData.logValue).toEqual(settings);
    expect(operation.operationData.logValue).not.toBe(settings);
  });

  test('given a misspelled json: placeholder, when process is called, then it throws naming the placeholder and suggesting the registered name', () => {
    // given
    const importer = new EligiusResourceImporter({json: {settings: {}}});
    const resolver = new ConfigurationResolver(
      importer,
      createMockEventbus(),
      createMockServices()
    );
    const config = createTestConfig();
    config.containerSelector = 'json:setings';

    // test + expect
    expect(() => resolver.process(config)).toThrowError(
      "Unable to resolve placeholder 'json:setings' at containerSelector: EligiusResourceImporter: unknown system name 'setings'. Did you mean 'settings'?"
    );
  });
});

describe('ConfigurationResolver per-timeline provider overrides', () => {
  function timeline(overrides: Record<string, unknown> = {}): any {
    return {
      id: 't1',
      uri: 't1',
      type: 'animation',
      duration: 10,
      loop: false,
      selector: '#sel',
      timelineActions: [],
      ...overrides,
    };
  }

  function createConfig(timelines: any[]): IEngineConfiguration {
    const config = createTestConfig();
    config.timelineProviderSettings = {
      animation: {
        positionSource: {systemName: 'RafPositionSource'},
        container: {systemName: 'DomContainerProvider', selector: '#stage'},
      },
    };
    config.timelines = timelines;
    return config;
  }

  function process(config: IEngineConfiguration) {
    return new ConfigurationResolver(
      new EligiusResourceImporter(),
      createMockEventbus() as Eventbus,
      createMockServices()
    ).process(config);
  }

  test('given a valid positionSource override, when process is called, then the resolved timeline carries a copy of it', () => {
    const positionSource = {
      systemName: 'ScrollPositionSource',
      selector: '#chapter',
    };
    const config = createConfig([timeline({positionSource})]);

    const [, resolved] = process(config);

    expect(resolved.timelines[0].positionSource).toEqual(positionSource);
    expect(resolved.timelines[0].positionSource).not.toBe(positionSource);
  });

  test('given a timeline without overrides, when process is called, then the resolved timeline has no override properties', () => {
    const [, resolved] = process(createConfig([timeline()]));

    expect(resolved.timelines[0]).not.toHaveProperty('positionSource');
    expect(resolved.timelines[0]).not.toHaveProperty('containerProvider');
  });

  test('given a positionSource override with a misspelt systemName, when process is called, then it throws naming the JSON path and the closest name', () => {
    const config = createConfig([
      timeline(),
      timeline({
        uri: 't2',
        positionSource: {systemName: 'ScrolPositionSource', selector: '#a'},
      }),
    ]);

    expect(() => process(config)).toThrowError(
      "Unknown position source 'ScrolPositionSource' at timelines[1].positionSource.systemName. Did you mean 'ScrollPositionSource'"
    );
  });

  test('given a containerProvider override with an unknown systemName, when process is called, then it throws naming the JSON path', () => {
    const config = createConfig([
      timeline({containerProvider: {systemName: 'NoSuchProvider'}}),
    ]);

    expect(() => process(config)).toThrowError(
      /^Unknown container provider 'NoSuchProvider' at timelines\[0\]\.containerProvider\.systemName\./
    );
  });

  test('given a positionSource override naming an operation, when process is called, then it throws naming the JSON path', () => {
    const config = createConfig([
      timeline({positionSource: {systemName: 'addClass'}}),
    ]);

    expect(() => process(config)).toThrowError(
      "Unknown position source 'addClass' at timelines[0].positionSource.systemName: 'addClass' is an operation or controller, not a position source."
    );
  });

  test('given a positionSource override naming a registered renderer, when process is called, then it throws that the name is a renderer', () => {
    class Globe {
      setup() {}
      render() {}
      dispose() {}
    }
    const config = createConfig([
      timeline({positionSource: {systemName: 'Globe'}}),
    ]);
    const resolver = new ConfigurationResolver(
      new EligiusResourceImporter({renderers: {Globe}}),
      createMockEventbus() as Eventbus,
      createMockServices()
    );

    expect(() => resolver.process(config)).toThrowError(
      "Unknown position source 'Globe' at timelines[0].positionSource.systemName: 'Globe' is a renderer, not a position source: name it in the renderer property of a CanvasController."
    );
  });

  test('given a positionSource override naming a registered choreography, when process is called, then it throws pointing to runChoreography', () => {
    class ChartIntro {
      build({gsap}: IChoreographyContext) {
        return gsap.timeline();
      }
    }
    const config = createConfig([
      timeline({positionSource: {systemName: 'ChartIntro'}}),
    ]);
    const resolver = new ConfigurationResolver(
      new EligiusResourceImporter({choreographies: {ChartIntro}}),
      createMockEventbus() as Eventbus,
      createMockServices()
    );

    expect(() => resolver.process(config)).toThrowError(
      "Unknown position source 'ChartIntro' at timelines[0].positionSource.systemName: 'ChartIntro' is a choreography, not a position source: name it in the choreography property of the runChoreography operation."
    );
  });

  test('given a positionSource override that is not an object, when process is called, then it throws naming the JSON path', () => {
    const config = createConfig([timeline({positionSource: 'scroll'})]);

    expect(() => process(config)).toThrowError(
      'Invalid configuration at timelines[0].positionSource: expected an object with position source settings, got a string.'
    );
  });

  test('given a positionSource systemName that is not a string, when process is called, then it throws naming the JSON path', () => {
    const config = createConfig([timeline({positionSource: {systemName: 42}})]);

    expect(() => process(config)).toThrowError(
      'Invalid configuration at timelines[0].positionSource.systemName: expected the name of a position source class, got 42.'
    );
  });

  test('given a ScrollPositionSource override without a selector, when process is called, then it throws naming the missing setting', () => {
    const config = createConfig([
      timeline({positionSource: {systemName: 'ScrollPositionSource'}}),
    ]);

    expect(() => process(config)).toThrowError(
      "Missing setting at timelines[0].positionSource.selector: 'ScrollPositionSource' requires 'selector', and neither timelines[0].positionSource nor timelineProviderSettings.animation.positionSource provides it."
    );
  });

  test('given a mediaplayer override that only changes the poster, when the type settings provide selector and sources, then process accepts it', () => {
    const config = createConfig([
      timeline({type: 'mediaplayer', positionSource: {poster: '/b.jpg'}}),
    ]);
    config.timelineProviderSettings = {
      mediaplayer: {
        positionSource: {
          systemName: 'VideoPositionSource',
          selector: '#video',
          sources: [{src: '/a.mp4', type: 'video/mp4'}],
        },
      },
    };

    const [, resolved] = process(config);

    expect(resolved.timelines[0].positionSource).toEqual({poster: '/b.jpg'});
  });

  test('given a VideoPositionSource override with an empty sources list, when process is called, then it throws naming sources', () => {
    const config = createConfig([
      timeline({
        positionSource: {
          systemName: 'VideoPositionSource',
          selector: '#video',
          sources: [],
        },
      }),
    ]);

    expect(() => process(config)).toThrowError(
      /^Missing setting at timelines\[0\]\.positionSource\.sources: 'VideoPositionSource' requires 'sources'/
    );
  });

  function optionsRemovedMessage(path: string): string {
    return `Invalid configuration at ${path}.options: VideoPositionSource no longer accepts 'options' (the video.js player options were removed in 4.0.0). Put 'sources' and 'poster' directly in ${path} and delete 'options'. See the 4.0.0 migration steps in CHANGELOG.md.`;
  }

  const videoTypeSettings = () => ({
    mediaplayer: {
      positionSource: {
        systemName: 'VideoPositionSource',
        selector: '#video',
        sources: [{src: '/a.mp4', type: 'video/mp4'}],
      },
    },
  });

  test('given a VideoPositionSource override with sources only in options, when process is called, then it throws the options message naming timelines[0].positionSource.options instead of a missing sources setting', () => {
    const config = createConfig([
      timeline({
        positionSource: {
          systemName: 'VideoPositionSource',
          selector: '#video',
          options: {sources: [{src: '/a.mp4', type: 'video/mp4'}]},
        },
      }),
    ]);

    expect(() => process(config)).toThrowError(
      optionsRemovedMessage('timelines[0].positionSource')
    );
  });

  test('given mediaplayer type settings whose VideoPositionSource has options, when process is called, then it throws naming timelineProviderSettings.mediaplayer.positionSource.options', () => {
    const config = createConfig([timeline({type: 'mediaplayer'})]);
    config.timelineProviderSettings = videoTypeSettings();
    (
      config.timelineProviderSettings!.mediaplayer!.positionSource as any
    ).options = {controls: true};

    expect(() => process(config)).toThrowError(
      optionsRemovedMessage(
        'timelineProviderSettings.mediaplayer.positionSource'
      )
    );
  });

  test('given a VideoPositionSource type that no timeline uses has options, when process is called, then it still throws naming its path', () => {
    const config = createConfig([timeline()]);
    config.timelineProviderSettings = {
      ...config.timelineProviderSettings,
      ...videoTypeSettings(),
    };
    (
      config.timelineProviderSettings!.mediaplayer!.positionSource as any
    ).options = {};

    expect(() => process(config)).toThrowError(
      optionsRemovedMessage(
        'timelineProviderSettings.mediaplayer.positionSource'
      )
    );
  });

  test('given an override without systemName that adds options over a VideoPositionSource type, when process is called, then it throws naming the override path', () => {
    const config = createConfig([
      timeline({type: 'mediaplayer', positionSource: {options: {muted: true}}}),
    ]);
    config.timelineProviderSettings = videoTypeSettings();

    expect(() => process(config)).toThrowError(
      optionsRemovedMessage('timelines[0].positionSource')
    );
  });

  test('given an override naming RafPositionSource with options over a VideoPositionSource type, when process is called, then it is accepted', () => {
    const config = createConfig([
      timeline({
        type: 'mediaplayer',
        positionSource: {systemName: 'RafPositionSource', options: {}},
      }),
    ]);
    config.timelineProviderSettings = videoTypeSettings();

    expect(() => process(config)).not.toThrow();
  });

  test('given a RafPositionSource type setting with an options key, when process is called, then it is accepted', () => {
    const config = createConfig([timeline()]);
    (
      config.timelineProviderSettings!.animation!.positionSource as any
    ).options = {fps: 30};

    expect(() => process(config)).not.toThrow();
  });

  test('given a VideoPositionSource override with sources and poster at the top level, when process is called, then it is accepted', () => {
    const config = createConfig([
      timeline({
        positionSource: {
          systemName: 'VideoPositionSource',
          selector: '#video',
          sources: [{src: '/a.mp4', type: 'video/mp4'}],
          poster: '/a.jpg',
        },
      }),
    ]);

    expect(() => process(config)).not.toThrow();
  });

  test('given the error for a removed options key, when its message is read, then it contains no configuration values', () => {
    const config = createConfig([
      timeline({
        positionSource: {
          systemName: 'VideoPositionSource',
          selector: '#video',
          sources: [{src: '/a.mp4', type: 'video/mp4'}],
          options: {token: 'tok-123'},
        },
      }),
    ]);

    let message = '';
    try {
      process(config);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/no longer accepts 'options'/);
    expect(message).not.toContain('tok-123');
  });

  test('given a timeline type without provider settings and an override with a systemName, when process is called, then it is accepted', () => {
    const config = createConfig([
      timeline(),
      timeline({
        uri: 't2',
        type: 'mediaplayer',
        positionSource: {systemName: 'RafPositionSource'},
      }),
    ]);

    expect(() => process(config)).not.toThrow();
  });

  test('given a timeline type without provider settings and an override without a systemName, when process is called, then it throws naming the missing settings and the alternative', () => {
    const config = createConfig([
      timeline({type: 'mediaplayer', positionSource: {selector: '#a'}}),
    ]);

    expect(() => process(config)).toThrowError(
      "Missing timeline provider settings at timelineProviderSettings.mediaplayer for timelines[0] (type 'mediaplayer'). Add a provider for the 'mediaplayer' timeline type, or give timelines[0].positionSource a systemName of its own."
    );
  });

  test('given a containerProvider override without a systemName and no type container, when process is called, then it throws naming the systemName path', () => {
    const config = createConfig([
      timeline({containerProvider: {selector: '#a'}}),
    ]);
    config.timelineProviderSettings = {
      animation: {positionSource: {systemName: 'RafPositionSource'}},
    };

    expect(() => process(config)).toThrowError(
      'Missing systemName at timelines[0].containerProvider.systemName: there are no settings at timelineProviderSettings.animation.container to merge the override over, so it has to name the container provider class.'
    );
  });

  test('given a DomContainerProvider override with an empty selector, when process is called, then it throws naming the selector', () => {
    const config = createConfig([
      timeline({containerProvider: {selector: ''}}),
    ]);

    expect(() => process(config)).toThrowError(
      /^Missing setting at timelines\[0\]\.containerProvider\.selector: 'DomContainerProvider' requires 'selector'/
    );
  });

  test('given no timelineProviderSettings and every timeline naming its own position source, when process is called, then it is accepted with empty provider settings', () => {
    const config = createConfig([
      timeline({positionSource: {systemName: 'RafPositionSource'}}),
    ]);
    config.timelineProviderSettings = undefined;

    const [, resolved] = process(config);

    expect(resolved.timelineProviderSettings).toEqual({});
  });

  test('given no timelineProviderSettings and a timeline without its own position source, when process is called, then it still throws the incomplete configuration error', () => {
    const config = createConfig([
      timeline({positionSource: {systemName: 'RafPositionSource'}}),
      timeline({uri: 't2'}),
    ]);
    config.timelineProviderSettings = undefined;

    expect(() => process(config)).toThrowError(
      /^Configuration incomplete: it needs to have at least one timeline provider setting at timelineProviderSettings/
    );
  });
});

describe('ConfigurationResolver event actions without an eventName', () => {
  test('given an event action without eventName, when process is called with a real listener on a real eventbus, then it is in the lookup and no broadcast starts it', async () => {
    // given
    const eventbus = new Eventbus();
    const listener = new ActionRegistryEventbusListener();
    eventbus.registerEventlistener(listener);
    const importer = createMockImporter();
    const config = createTestConfig();
    config.eventActions = [
      {
        id: 'evt-1',
        name: 'StartedByName',
        startOperations: [{id: 'op-1', systemName: 'log', operationData: {}}],
      } as unknown as IEventActionConfiguration,
    ];
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      eventbus,
      createMockServices()
    );

    // test
    const [lookup] = resolver.process(config, listener);
    const start = vi.spyOn(lookup.StartedByName, 'start');
    eventbus.broadcast('language-change', ['nl-NL']);
    eventbus.broadcast('timeline-play-request', []);

    // expect
    expect(lookup.StartedByName.name).toBe('StartedByName');
    expect(start).not.toHaveBeenCalled();
  });
});

describe('ConfigurationResolver input isolation', () => {
  function createConfigWithEverything(): IEngineConfiguration {
    const config = createTestConfig();
    config.timelineProviderSettings = {
      animation: {
        positionSource: {systemName: 'RafPositionSource'},
        container: {systemName: 'DomContainerProvider', selector: '#tl'},
      },
    };
    config.actions = [
      {
        id: 'a-1',
        name: 'Show',
        startOperations: [
          {
            id: 'op-1',
            systemName: 'selectElement',
            operationData: {selector: '#title', nested: {list: [1, 2]}},
          },
        ],
        endOperations: [],
      },
    ];
    config.timelines = [
      {
        id: 'tl-1',
        uri: 'main',
        type: 'animation',
        duration: 10,
        loop: false,
        selector: '#tl',
        positionSource: {systemName: 'RafPositionSource', fps: 30} as any,
        timelineActions: [
          {
            id: 'ta-1',
            name: 'Intro',
            duration: {start: 0, end: 2},
            startOperations: [
              {
                id: 'op-2',
                systemName: 'selectElement',
                operationData: {selector: '#intro'},
              },
            ],
            endOperations: [],
          },
        ],
      },
    ];
    return config;
  }

  test('given a configuration without placeholders, when process is called, then the input configuration is structurally unchanged', () => {
    // given
    const importer = createMockImporter();
    const config = createConfigWithEverything();
    const before = structuredClone(config);
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      createMockEventbus() as Eventbus,
      createMockServices()
    );

    // test
    resolver.process(config);

    // expect
    expect(config).toEqual(before);
  });

  test('given a resolved configuration, when its operation data, provider settings and overrides are mutated, then the input configuration does not change', () => {
    // given
    const importer = createMockImporter();
    const config = createConfigWithEverything();
    const before = structuredClone(config);
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      createMockEventbus() as Eventbus,
      createMockServices()
    );
    const [lookup, resolved] = resolver.process(config);

    // test
    const showData = (lookup.Show as any).startOperations[0].operationData;
    showData.selector = '#changed';
    showData.nested.list.push(3);
    const introData = (resolved.timelines[0].timelineActions[0] as any)
      .startOperations[0].operationData;
    introData.selector = '#changed';
    (resolved.timelineProviderSettings as any).animation.container.selector =
      '#changed';
    (resolved.timelines[0].positionSource as any).fps = 60;

    // expect
    expect(config).toEqual(before);
  });

  test('given one configuration processed twice, when the first result is mutated, then the second result is not affected', () => {
    // given
    const importer = createMockImporter();
    const config = createConfigWithEverything();
    const resolver = new ConfigurationResolver(
      importer as unknown as ISimpleResourceImporter,
      createMockEventbus() as Eventbus,
      createMockServices()
    );
    const [firstLookup] = resolver.process(config);

    // test
    (firstLookup.Show as any).startOperations[0].operationData.selector =
      '#changed';
    const [secondLookup] = resolver.process(config);

    // expect
    expect(
      (secondLookup.Show as any).startOperations[0].operationData.selector
    ).toBe('#title');
  });
});
