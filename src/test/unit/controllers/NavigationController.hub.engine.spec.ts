import type {
  IEngineConfiguration,
  ITimelineConfiguration,
} from '@configuration/types.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import type {TOperation, TOperationData} from '@operation/types.ts';
import {animationInterval} from '@util/animation-interval.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryResult} from '@/types.ts';

/**
 * A hub menu on a real factory engine: the timeline `hub` has duration 0, so
 * it ends on its first tick and the engine is stopped when a card is
 * clicked. The controller gets its settings from the configuration, with
 * `itemTemplate` as a `template:` placeholder.
 */
vi.mock('@util/animation-interval.ts', () => ({
  animationInterval: vi.fn(),
}));

function timeline(uri: string, duration: number): ITimelineConfiguration {
  return {
    id: uri,
    uri,
    type: 'animation',
    duration,
    loop: false,
    selector: '#stage',
    timelineActions: [],
  };
}

describe('NavigationController on a finished hub', () => {
  let factory: EngineFactory;
  let result: IEngineFactoryResult | undefined;
  let dataAfterAttach: TOperationData;

  beforeEach(() => {
    history.replaceState(null, '', '#');
    $('<div id="engine-root"></div>').appendTo(document.body);
    const recordData: TOperation = operationData => {
      dataAfterAttach = {...operationData};
      return operationData;
    };
    factory = new EngineFactory(
      new EligiusResourceImporter({
        operations: {recordData},
        templates: {card: '<li><a data-route-link data-route-label></a></li>'},
      }),
      window,
      {routeHistory: true}
    );
  });

  afterEach(async () => {
    await result?.destroy();
    result = undefined;
    factory.destroy();
    $('#engine-root').remove();
    history.replaceState(null, '', '#');
  });

  /** An engine whose hub has played to its end */
  async function createFinishedHub(settings: TOperationData, menu = '') {
    const configuration: IEngineConfiguration = {
      id: 'hub',
      engine: {systemName: 'EligiusEngine'},
      timelineProviderSettings: {
        animation: {
          positionSource: {systemName: 'RafPositionSource'},
          container: {systemName: 'DomContainerProvider', selector: '#stage'},
        },
      },
      containerSelector: '#engine-root',
      cssFiles: [],
      language: 'en-US',
      layoutTemplate: `<div id="stage"></div><ul id="menu">${menu}</ul>`,
      availableLanguages: [],
      initActions: [
        {
          id: 'init-menu',
          name: 'AddMenu',
          startOperations: [
            {
              id: 'select-menu',
              systemName: 'selectElement',
              operationData: {selector: '#menu'},
            },
            {
              id: 'get-navigation',
              systemName: 'getControllerInstance',
              operationData: {systemName: 'NavigationController'},
            },
            {
              id: 'add-navigation',
              systemName: 'addControllerToElement',
              operationData: settings,
            },
            {id: 'record', systemName: 'recordData', operationData: {}},
          ],
          endOperations: [],
        },
      ],
      actions: [],
      timelines: [timeline('hub', 0), timeline('one', 10)],
      routes: [
        {name: 'hub', timelineUri: 'hub', position: 0, menu: false},
        {name: 'one', timelineUri: 'one', position: 0},
      ],
    };
    result = factory.createEngine(configuration);
    const {engine} = result;
    await engine.init();
    await engine.start();
    // the first tick of the hub, at its end
    vi.mocked(animationInterval).mock.lastCall![2](100);
    expect(engine.playState).toBe('stopped');
    return engine;
  }

  async function clickItem(selector: string) {
    const engine = result!.engine;
    const navigate = vi.spyOn(engine, 'navigate');
    $(selector).trigger('click');
    expect(navigate).toHaveBeenCalledTimes(1);
    await navigate.mock.results[0].value;
  }

  test.each([
    ['the default list', {}, '', '#menu a'],
    ['an itemTemplate', {itemTemplate: 'template:card'}, '', '#menu > li > a'],
    [
      'existing markup',
      {},
      '<li data-route="one">One</li>',
      '#menu [data-route="one"]',
    ],
  ])(
    'given %s with play: true, when the item of route one is clicked, then timeline one plays',
    async (_form, settings, markup, selector) => {
      const engine = await createFinishedHub({...settings, play: true}, markup);

      await clickItem(selector);

      expect(engine.currentTimelineUri).toBe('one');
      expect(engine.playState).toBe('playing');
      expect(location.hash).toBe('#/one');
      expect($(selector).attr('aria-current')).toBe('page');
    }
  );

  test('given a menu without play, when the item of route one is clicked, then timeline one is reached and stopped', async () => {
    const engine = await createFinishedHub({});

    await clickItem('#menu a');

    expect(engine.currentTimelineUri).toBe('one');
    expect(engine.playState).toBe('stopped');
  });

  test('given a chapter opened with play and then stopped, when Back is simulated, then the engine returns to the hub without playing', async () => {
    // given
    const engine = await createFinishedHub({play: true});
    await clickItem('#menu a');
    await engine.stop();

    // when
    history.replaceState(null, '', '#/hub');
    window.dispatchEvent(new PopStateEvent('popstate', {state: null}));
    await vi.waitFor(() => expect(engine.currentTimelineUri).toBe('hub'));

    // then
    expect(engine.navigate).toHaveBeenLastCalledWith('hub', {history: 'none'});
    expect(engine.playState).toBe('stopped');
  });

  test('given play, itemTemplate and currentClass in the configuration, when the controller is attached, then none of them reaches the next operation', async () => {
    await createFinishedHub({
      play: true,
      itemTemplate: 'template:card',
      currentClass: 'active',
    });

    expect(dataAfterAttach).not.toHaveProperty('play');
    expect(dataAfterAttach).not.toHaveProperty('itemTemplate');
    expect(dataAfterAttach).not.toHaveProperty('currentClass');
    expect(dataAfterAttach).toHaveProperty('selectedElement');
  });
});
