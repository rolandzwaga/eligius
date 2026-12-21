import {Action} from '@action/action.ts';
import {EndableAction} from '@action/endable-action.ts';
import {TimelineAction} from '@action/timeline-action.ts';
import type {IAction} from '@action/types.ts';
import type {
  IEngineConfiguration,
  IResolvedOperation,
  IResolvedRoute,
} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {endAction} from '@operation/end-action.ts';
import {endWhen} from '@operation/end-when.ts';
import {navigateToRoute} from '@operation/navigate-to-route.ts';
import {startAction} from '@operation/start-action.ts';
import type {TOperation, TOperationData} from '@operation/types.ts';
import {when} from '@operation/when.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createManualFrameScheduler} from '@test/fixtures/frame-scheduler-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {IEngineFactoryResult} from '@/types.ts';

const routes: readonly IResolvedRoute[] = [
  Object.freeze({
    name: 'intro',
    timelineUri: 'main',
    position: 0,
    menu: true,
  }),
  Object.freeze({
    name: 'appendix',
    timelineUri: 'main',
    position: 40,
    menu: true,
  }),
];

function resolved(
  systemName: string,
  instance: TOperation<any, any>,
  operationData: TOperationData = {}
): IResolvedOperation {
  return {id: `${systemName}-id`, systemName, operationData, instance};
}

/** An operation that puts `action` in the data, as requestAction would. */
function provideAction(action: IAction): TOperation {
  return operationData => {
    operationData.actionInstance = action;
    return operationData;
  };
}

function applyInScope(
  services: IEngineServices,
  operationData: {routeName: string},
  action?: IAction,
  automatic?: boolean
) {
  return applyOperation(navigateToRoute, operationData, {
    currentIndex: -1,
    services,
    eventbus: {} as IEventbus,
    operations: [],
    action,
    rootAction: action,
    automatic,
  });
}

describe('navigateToRoute', () => {
  test("given routeName 'appendix' in a plain action scope, when the operation runs, then services.navigateToRoute('appendix', {history: 'push'}) was called and routeName is erased", () => {
    // given
    const services = createMockServices({routes});
    const action = new Action('Button', [], {} as IEventbus, services);
    const operationData = {routeName: 'appendix'};

    // when
    const result = applyInScope(services, operationData, action);

    // then
    expect(services.navigateToRoute).toHaveBeenCalledTimes(1);
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'push',
    });
    expect('routeName' in result).toBe(false);
  });

  test("given a scope without an action, when the operation runs, then navigateToRoute is called with history 'push'", () => {
    // given
    const services = createMockServices({routes});

    // when
    applyInScope(services, {routeName: 'intro'});

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('intro', {
      history: 'push',
    });
  });

  test("given a scope with automatic true in an event action, when navigateToRoute runs, then it navigates with history 'replace'", () => {
    // given
    const services = createMockServices({routes});
    const action = new Action('OnComplete', [], {} as IEventbus, services);

    // when
    applyInScope(services, {routeName: 'appendix'}, action, true);

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'replace',
    });
  });

  test("given a timeline action the engine dispatches (no run context), when its start operations run navigateToRoute, then history is 'replace'", async () => {
    // given
    const services = createMockServices({routes});
    const action = new TimelineAction(
      'Chapter',
      [resolved('navigateToRoute', navigateToRoute, {routeName: 'appendix'})],
      [],
      {start: 0, end: 10},
      {} as IEventbus,
      services
    );

    // when
    await action.start();

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'replace',
    });
  });

  test("given an action started by a DOMEventListenerController-style call (no context), when navigateToRoute runs, then history is 'push'", async () => {
    // given
    const services = createMockServices({routes});
    const action = new Action(
      'OnClick',
      [resolved('navigateToRoute', navigateToRoute, {routeName: 'appendix'})],
      {} as IEventbus,
      services
    );

    // when: what DOMEventListenerController and KeyboardController do
    await action.start({eventArgs: []});

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'push',
    });
  });

  test("given an automatic event action that startAction's a lookup action containing navigateToRoute, when it runs, then history is 'replace'", async () => {
    // given
    const services = createMockServices({routes});
    const eventbus = {} as IEventbus;
    const lookup = new Action(
      'NextChapter',
      [resolved('navigateToRoute', navigateToRoute, {routeName: 'appendix'})],
      eventbus,
      services
    );
    const eventAction = new Action(
      'OnComplete',
      [
        resolved('provideLookup', provideAction(lookup)),
        resolved('startAction', startAction),
      ],
      eventbus,
      services
    );

    // when: as ActionRegistryEventbusListener starts it for timeline-complete
    await eventAction.start(
      {eventArgs: []},
      {rootAction: eventAction, automatic: true}
    );

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'replace',
    });
  });

  test("given a user-input action that starts a timeline action through startAction, when the timeline action runs navigateToRoute, then history is 'push'", async () => {
    // given
    const services = createMockServices({routes});
    const eventbus = {} as IEventbus;
    const chapter = new TimelineAction(
      'Chapter',
      [resolved('navigateToRoute', navigateToRoute, {routeName: 'appendix'})],
      [],
      {start: 0, end: 10},
      eventbus,
      services
    );
    const button = new Action(
      'OnClick',
      [
        resolved('provideChapter', provideAction(chapter)),
        resolved('startAction', startAction),
      ],
      eventbus,
      services
    );

    // when
    await button.start();

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'push',
    });
  });

  test("given a timeline action whose start operations run a lookup action through startAction, when the lookup action runs navigateToRoute inside a when block, then navigateToRoute is called with history 'replace'", async () => {
    // given: playback starts the lookup action indirectly
    const services = createMockServices({routes});
    const eventbus = {} as IEventbus;
    const lookup = new Action(
      'BackToIntro',
      [
        resolved('when', when, {expression: 'true'}),
        resolved('navigateToRoute', navigateToRoute, {routeName: 'intro'}),
        resolved('endWhen', endWhen),
      ],
      eventbus,
      services
    );
    const timelineAction = new TimelineAction(
      'Chapter',
      [
        resolved('provideLookup', provideAction(lookup)),
        resolved('startAction', startAction),
      ],
      [],
      {start: 50, end: 51},
      eventbus,
      services
    );

    // when
    await timelineAction.start();

    // then
    expect(services.navigateToRoute).toHaveBeenCalledTimes(1);
    expect(services.navigateToRoute).toHaveBeenCalledWith('intro', {
      history: 'replace',
    });
  });

  test("given a timeline action whose end operations end a lookup action through endAction, when the lookup end operations run navigateToRoute, then navigateToRoute is called with history 'replace'", async () => {
    // given
    const services = createMockServices({routes});
    const eventbus = {} as IEventbus;
    const lookup = new EndableAction(
      'LeaveChapter',
      [],
      [resolved('navigateToRoute', navigateToRoute, {routeName: 'appendix'})],
      eventbus,
      services
    );
    const timelineAction = new TimelineAction(
      'Chapter',
      [],
      [
        resolved('provideLookup', provideAction(lookup)),
        resolved('endAction', endAction),
      ],
      {start: 50, end: 51},
      eventbus,
      services
    );
    await timelineAction.start();

    // when
    await timelineAction.end();

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'replace',
    });
  });

  test("given a timeline action that starts a lookup action which starts a second one, when the second runs navigateToRoute, then the history is 'replace'", async () => {
    // given
    const services = createMockServices({routes});
    const eventbus = {} as IEventbus;
    const inner = new Action(
      'Inner',
      [resolved('navigateToRoute', navigateToRoute, {routeName: 'intro'})],
      eventbus,
      services
    );
    const outer = new Action(
      'Outer',
      [
        resolved('provideLookup', provideAction(inner)),
        resolved('startAction', startAction),
      ],
      eventbus,
      services
    );
    const timelineAction = new TimelineAction(
      'Chapter',
      [
        resolved('provideLookup', provideAction(outer)),
        resolved('startAction', startAction),
      ],
      [],
      {start: 0, end: 1},
      eventbus,
      services
    );

    // when
    await timelineAction.start();

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('intro', {
      history: 'replace',
    });
  });

  test("given an event action that runs a lookup action through startAction, when the lookup action runs navigateToRoute, then navigateToRoute is called with history 'push'", async () => {
    // given
    const services = createMockServices({routes});
    const eventbus = {} as IEventbus;
    const lookup = new Action(
      'GoToAppendix',
      [resolved('navigateToRoute', navigateToRoute, {routeName: 'appendix'})],
      eventbus,
      services
    );
    const eventAction = new Action(
      'OnClick',
      [
        resolved('provideLookup', provideAction(lookup)),
        resolved('startAction', startAction),
      ],
      eventbus,
      services
    );

    // when
    await eventAction.start();

    // then
    expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {
      history: 'push',
    });
  });

  test('given the operation runs, when services.navigateToRoute returns, then the operation returns the data synchronously, not a promise', () => {
    // given
    const services = createMockServices({routes});

    // when
    const result = applyInScope(services, {routeName: 'intro'});

    // then
    expect(result).not.toBeInstanceOf(Promise);
  });

  test('given an unknown routeName, when the operation runs, then it throws naming navigateToRoute and the route', () => {
    // given
    const services = createMockServices({routes});
    const cause = new Error(
      "EngineServices.navigateToRoute('apendix'): unknown route. Did you mean 'appendix'?"
    );
    services.navigateToRoute.mockImplementation(() => {
      throw cause;
    });

    // when
    let thrown: unknown;
    try {
      applyInScope(services, {routeName: 'apendix'});
    } catch (error) {
      thrown = error;
    }

    // then
    expect(thrown).toBeInstanceOf(Error);
    const error = thrown as Error;
    expect(error.message).toMatch(/^navigateToRoute: /);
    expect(error.message).toContain("'apendix'");
    expect(error.message).toContain("Did you mean 'appendix'?");
    expect(error.cause).toBe(cause);
  });
});

describe('navigateToRoute on a real factory engine', () => {
  let factory: EngineFactory | undefined;
  let result: IEngineFactoryResult | undefined;

  beforeEach(() => {
    $('<div id="navigate-to-route-root"></div>').appendTo(document.body);
  });

  afterEach(async () => {
    await result?.destroy().catch(() => {});
    factory?.destroy();
    result = undefined;
    factory = undefined;
    $('#navigate-to-route-root').remove();
  });

  function createConfiguration(): IEngineConfiguration {
    return {
      id: 'navigate-to-route',
      engine: {systemName: 'EligiusEngine'},
      timelineProviderSettings: {
        animation: {
          positionSource: {systemName: 'RafPositionSource'},
          container: {systemName: 'DomContainerProvider', selector: '#stage'},
        },
      },
      containerSelector: '#navigate-to-route-root',
      cssFiles: [],
      language: 'en-US',
      layoutTemplate: '<div id="stage"></div>',
      availableLanguages: [],
      initActions: [
        {
          id: 'init-navigate',
          name: 'JumpToAppendix',
          startOperations: [
            {
              id: 'init-navigate-op',
              systemName: 'navigateToRoute',
              operationData: {routeName: 'appendix'},
            },
          ],
          endOperations: [],
        },
      ],
      actions: [],
      timelines: [
        {
          id: 't-main',
          uri: 'main',
          type: 'animation',
          duration: 60,
          loop: false,
          selector: '#stage',
          timelineActions: [],
        },
      ],
      routes: [
        {name: 'intro', timelineUri: 'main', position: 0},
        {name: 'appendix', timelineUri: 'main', position: 40},
      ],
    };
  }

  test('given an init action running navigateToRoute on a real factory engine, when init is awaited, then init does not deadlock and the engine ends at the route', async () => {
    // given
    factory = new EngineFactory(new EligiusResourceImporter(), window, {
      engineOptions: {frameScheduler: createManualFrameScheduler().scheduler},
    });
    result = factory.createEngine(createConfiguration());
    const {engine} = result;
    const arrived = new Promise<void>(resolve => {
      engine.on('routeChange', (route, _previous, cause) => {
        if (route?.name === 'appendix' && cause === 'navigate') {
          resolve();
        }
      });
    });

    // when
    await engine.init();
    await arrived;

    // then
    expect(engine.currentRoute?.name).toBe('appendix');
    expect(engine.position).toBe(40);
    expect(engine.playState).toBe('stopped');
  });

  test("given an init action with navigateToRoute, when init runs, then the navigation uses history 'replace'", async () => {
    // given
    factory = new EngineFactory(new EligiusResourceImporter(), window, {
      engineOptions: {frameScheduler: createManualFrameScheduler().scheduler},
    });
    result = factory.createEngine(createConfiguration());
    const {engine} = result;
    const navigate = vi.spyOn(engine, 'navigate');

    // when
    await engine.init();

    // then
    expect(navigate).toHaveBeenCalledWith('appendix', {history: 'replace'});
  });

  test('given an init action whose end operations read this.automatic, when the engine is destroyed, then the end operations run automatic', async () => {
    // given
    const seen: unknown[] = [];
    const recordAutomatic: TOperation = function (operationData) {
      seen.push(this.automatic);
      return operationData;
    };
    factory = new EngineFactory(
      new EligiusResourceImporter({operations: {recordAutomatic}}),
      window,
      {engineOptions: {frameScheduler: createManualFrameScheduler().scheduler}}
    );
    const configuration = createConfiguration();
    configuration.initActions = [
      {
        id: 'init-record',
        name: 'Record',
        startOperations: [
          {
            id: 'record-start',
            systemName: 'recordAutomatic',
            operationData: {},
          },
        ],
        endOperations: [
          {id: 'record-end', systemName: 'recordAutomatic', operationData: {}},
        ],
      },
    ];
    result = factory.createEngine(configuration);
    await result.engine.init();

    // when
    await result.destroy();

    // then
    expect(seen).toEqual([true, true]);
  });
});
