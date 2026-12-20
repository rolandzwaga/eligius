import type {
  IEngineConfiguration,
  ITimelineConfiguration,
} from '@configuration/types.ts';
import {LabelController} from '@controllers/label-controller.ts';
import type {NavigationController} from '@controllers/navigation-controller.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryResult} from '@/types.ts';

/**
 * NavigationController added by an init action of an engine built by
 * EngineFactory with `routeHistory` (real Eventbus, adapters, services,
 * importer, LabelController and RouteHistoryAdapter on the jsdom window), so
 * the menu navigates the engine, writes the URL and follows the route the way
 * a configuration would. The engine is never started, so no ticks run.
 * jsdom fires no popstate on its own: Back is simulated by replacing the hash
 * and dispatching popstate on the window.
 */
vi.mock('@util/animation-interval.ts', () => ({
  animationInterval: vi.fn(),
}));

function timeline(uri: string): ITimelineConfiguration {
  return {
    id: uri,
    uri,
    type: 'animation',
    duration: 10,
    loop: false,
    selector: '#stage',
    timelineActions: [],
  };
}

function createConfig(): IEngineConfiguration {
  return {
    id: 'navigation-wiring',
    engine: {systemName: 'EligiusEngine'},
    timelineProviderSettings: {
      animation: {
        positionSource: {systemName: 'RafPositionSource', tickInterval: 100},
        container: {systemName: 'DomContainerProvider', selector: '#stage'},
      },
    },
    containerSelector: '#engine-root',
    cssFiles: [],
    language: 'en-US',
    layoutTemplate: '<div id="stage"></div><nav id="menu"></nav>',
    availableLanguages: [],
    locales: {'en-US': {menu: {chapter1: 'Chapter one'}}},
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
            operationData: {},
          },
        ],
        endOperations: [],
      },
    ],
    actions: [],
    timelines: [timeline('intro'), timeline('chapter-1')],
    routes: [
      {name: 'intro', timelineUri: 'intro', position: 0, label: 'Intro'},
      {
        name: 'chapter-1',
        timelineUri: 'chapter-1',
        position: 2,
        translationKey: 'menu.chapter1',
      },
    ],
  };
}

/** The hrefs of the menu anchors with aria-current='page' */
function current(): (string | null)[] {
  return $('#menu a[aria-current="page"]')
    .toArray()
    .map(a => a.getAttribute('href'));
}

/** The hrefs of the menu anchors with the current-menu-item class */
function currentClass(): (string | null)[] {
  return $('#menu a.current-menu-item')
    .toArray()
    .map(a => a.getAttribute('href'));
}

describe('NavigationController in an EngineFactory engine with routeHistory', () => {
  let eventbus: Eventbus;
  let factory: EngineFactory;
  let result: IEngineFactoryResult | undefined;
  let lengthBefore: number;

  beforeEach(() => {
    history.replaceState(null, '', '#');
    lengthBefore = history.length;
    $('<div id="engine-root"></div>').appendTo(document.body);
    eventbus = new Eventbus();
    factory = new EngineFactory(new EligiusResourceImporter(), window, {
      eventbus,
      routeHistory: true,
    });
  });

  afterEach(async () => {
    if (result) {
      await result.destroy().catch(() => {});
      result = undefined;
    }
    factory.destroy();
    $('#engine-root').remove();
    history.replaceState(null, '', '#');
  });

  async function createEngine(
    config: IEngineConfiguration = createConfig(),
    hash = '#/intro'
  ) {
    result = factory.createEngine(config);
    await result.engine.init();
    await vi.waitFor(() => expect(location.hash).toBe(hash));
    return result.engine;
  }

  /** One timeline, 'main', with the routes intro at 0 and outro at 5 */
  function createSingleTimelineConfig(): IEngineConfiguration {
    return {
      ...createConfig(),
      locales: {'en-US': {}},
      timelines: [timeline('main')],
      routes: [
        {name: 'intro', timelineUri: 'main', position: 0},
        {name: 'outro', timelineUri: 'main', position: 5},
      ],
    };
  }

  test("given routeHistory with the prefix '#!/', when the menu is rendered, then every anchor href uses that prefix", async () => {
    // given
    factory.destroy();
    factory = new EngineFactory(new EligiusResourceImporter(), window, {
      eventbus,
      routeHistory: {prefix: '#!/'},
    });

    // test
    await createEngine(createConfig(), '#!/intro');

    // expect
    expect(
      $('#menu a')
        .toArray()
        .map(a => a.getAttribute('href'))
    ).toEqual(['#!/intro', '#!/chapter-1']);
    expect(current()).toEqual(['#!/intro']);
  });

  test('given a handler registered before the menu that stops the engine on the outro route change, when the engine seeks to outro, then the menu highlights intro, the route the stopped engine is on', async () => {
    // given: registered before init, so it runs before the menu's handler
    let engineRef: IEngineFactoryResult['engine'] | undefined;
    eventbus.on('timeline-route-change', name => {
      if (name === 'outro') {
        void engineRef?.stop();
      }
    });
    const engine = await createEngine(createSingleTimelineConfig());
    engineRef = engine;
    expect(current()).toEqual(['#/intro']);

    // test
    await engine.seek(5);

    // expect
    expect(engine.currentRoute?.name).toBe('intro');
    expect(current()).toEqual(['#/intro']);
    expect(currentClass()).toEqual(['#/intro']);
  });

  test("given a second engine on the shared eventbus, when it changes its own routes, then the first engine's menu keeps highlighting the first engine's route", async () => {
    // given
    await createEngine();
    $('<div id="engine-root-b"></div>').appendTo(document.body);
    const otherFactory = new EngineFactory(
      new EligiusResourceImporter(),
      window,
      {eventbus}
    );
    const other = otherFactory.createEngine({
      ...createConfig(),
      id: 'other-engine',
      containerSelector: '#engine-root-b',
      layoutTemplate: '<div id="stage-b"></div>',
      timelineProviderSettings: {
        animation: {
          positionSource: {systemName: 'RafPositionSource', tickInterval: 100},
          container: {systemName: 'DomContainerProvider', selector: '#stage-b'},
        },
      },
      initActions: [],
      locales: {'en-US': {}},
      timelines: [{...timeline('b-main'), selector: '#stage-b'}],
      routes: [
        {name: 'chapter-1', timelineUri: 'b-main', position: 0},
        {name: 'b-end', timelineUri: 'b-main', position: 5},
      ],
    });

    try {
      // test: B reports 'chapter-1' (a name A has), then 'b-end' (one it has not)
      await other.engine.init();
      expect(current()).toEqual(['#/intro']);
      await other.engine.seek(5);

      // expect
      expect(other.engine.currentRoute?.name).toBe('b-end');
      expect(current()).toEqual(['#/intro']);
      expect(currentClass()).toEqual(['#/intro']);
    } finally {
      await other.destroy();
      otherFactory.destroy();
      $('#engine-root-b').remove();
    }
  });

  test('given an initialised engine, when the menu is rendered, then the intro anchor is highlighted and the chapter-1 label is translated', async () => {
    // test
    await createEngine();

    // expect
    expect(
      $('#menu a')
        .toArray()
        .map(a => [a.getAttribute('href'), a.textContent])
    ).toEqual([
      ['#/intro', 'Intro'],
      ['#/chapter-1', 'Chapter one'],
    ]);
    expect(current()).toEqual(['#/intro']);
    expect(currentClass()).toEqual(['#/intro']);
  });

  test('given a real engine with routeHistory, when a menu anchor is clicked, then the engine navigates, the hash is pushed and aria-current moves', async () => {
    // given
    const engine = await createEngine();
    const navigate = vi.spyOn(engine, 'navigate');

    // test
    $('#menu a[href="#/chapter-1"]').trigger('click');
    await navigate.mock.results[0]?.value;

    // expect
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('chapter-1', undefined);
    expect(engine.currentTimelineUri).toBe('chapter-1');
    expect(engine.position).toBe(2);
    expect(engine.currentRoute?.name).toBe('chapter-1');
    expect(location.hash).toBe('#/chapter-1');
    expect(history.length).toBe(lengthBefore + 1);
    expect(current()).toEqual(['#/chapter-1']);
    expect(currentClass()).toEqual(['#/chapter-1']);
  });

  test('given a navigation from the menu, when Back is simulated, then the engine returns to intro without a new entry and aria-current follows', async () => {
    // given
    const engine = await createEngine();
    const navigate = vi.spyOn(engine, 'navigate');
    $('#menu a[href="#/chapter-1"]').trigger('click');
    await navigate.mock.results[0]?.value;
    const lengthAfterPush = history.length;

    // test
    history.replaceState(null, '', '#/intro');
    window.dispatchEvent(new PopStateEvent('popstate', {state: null}));
    await vi.waitFor(() => expect(engine.currentRoute?.name).toBe('intro'));

    // expect
    expect(engine.currentTimelineUri).toBe('intro');
    expect(location.hash).toBe('#/intro');
    expect(history.length).toBe(lengthAfterPush);
    expect(current()).toEqual(['#/intro']);
  });

  test('given an engine with the menu, when it is destroyed, then the controller and its LabelController are detached', async () => {
    // given
    const labelDetach = vi.spyOn(LabelController.prototype, 'detach');
    await createEngine();
    const [controller] = $('#menu').data('eligiusEngineControllers') as [
      NavigationController,
    ];
    expect(controller.name).toBe('NavigationController');
    const detach = vi.spyOn(controller, 'detach');

    // test
    await result!.destroy();
    result = undefined;

    // expect
    expect(detach).toHaveBeenCalledTimes(1);
    expect(labelDetach).toHaveBeenCalledTimes(1);
    expect($('#menu a')).toHaveLength(0);
  });
});
