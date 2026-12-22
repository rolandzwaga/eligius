import type {IResolvedRoute} from '@configuration/types.ts';
import {LabelController} from '@controllers/label-controller.ts';
import {NavigationController} from '@controllers/navigation-controller.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {
  createMockServices,
  type IMockServicesOptions,
} from '@test/fixtures/engine-services-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

function route(
  name: string,
  position: number,
  extra: Partial<IResolvedRoute> = {}
): IResolvedRoute {
  return {name, timelineUri: 'main', position, menu: true, ...extra};
}

const ROUTES: readonly IResolvedRoute[] = [
  route('intro', 0, {label: 'Introduction'}),
  route('hidden', 5, {menu: false}),
  route('chapter-2', 10),
];

/** The jQuery event handlers bound to an element, if any */
function boundEvents(element: Element): Record<string, unknown> | undefined {
  return ($ as unknown as {_data(el: Element, key: string): any})._data(
    element,
    'events'
  );
}

function listenerCount(controller: NavigationController): number {
  return (controller as unknown as {eventListeners: unknown[]}).eventListeners
    .length;
}

function click(anchor: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  anchor.dispatchEvent(event);
  return event;
}

function keydown(anchor: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  anchor.dispatchEvent(event);
  return event;
}

describe('NavigationController', () => {
  let controller: NavigationController;
  let eventbus: IEventbus;
  let container: JQuery;

  beforeEach(() => {
    document.body.innerHTML = '<div id="menu"></div>';
    container = $('#menu');
    controller = new NavigationController();
    eventbus = createMockEventbus();
  });

  afterEach(() => {
    controller.detach(eventbus);
    document.body.innerHTML = '';
  });

  function attach(
    routes: readonly IResolvedRoute[] = ROUTES,
    options: Omit<IMockServicesOptions, 'routes'> = {}
  ) {
    const services = createMockServices({routes, ...options});
    controller.init({selectedElement: container});
    controller.attach(eventbus, services);
    return services;
  }

  function anchors(): HTMLAnchorElement[] {
    return container.find('a').toArray() as HTMLAnchorElement[];
  }

  describe('init', () => {
    test('given operation data, when init is called, then the controller keeps a copy', () => {
      // given
      const operationData = {selectedElement: container};

      // test
      controller.init(operationData);

      // expect
      expect(controller.operationData).toEqual(operationData);
      expect(controller.operationData).not.toBe(operationData);
    });

    test('given NavigationController, then its configuration keys are play, itemTemplate and currentClass', () => {
      expect(NavigationController.configurationKeys).toEqual([
        'play',
        'itemTemplate',
        'currentClass',
      ]);
    });
  });

  describe('rendering', () => {
    test('given three routes with one menu:false, when attached, then two anchors with href #/name are rendered in route order', () => {
      // test
      attach();

      // expect
      expect(anchors().map(a => a.getAttribute('href'))).toEqual([
        '#/intro',
        '#/chapter-2',
      ]);
      expect(container.find('ul > li > a')).toHaveLength(2);
    });

    test("given services whose route hrefs use the prefix '#!/', when attached, then every anchor has the href services.getRouteHref returns", () => {
      // test
      const services = attach(ROUTES, {routeHashPrefix: '#!/'});

      // expect
      expect(anchors().map(a => a.getAttribute('href'))).toEqual([
        '#!/intro',
        '#!/chapter-2',
      ]);
      expect(services.getRouteHref).toHaveBeenCalledWith('intro');
      expect(services.getRouteHref).toHaveBeenCalledWith('chapter-2');
    });

    test('given a route with a label and one without, when attached, then the label or else the name is the anchor text', () => {
      // test
      attach();

      // expect
      expect(anchors().map(a => a.textContent)).toEqual([
        'Introduction',
        'chapter-2',
      ]);
    });

    test('given a label with markup, when attached, then it is rendered as text', () => {
      // test
      attach([route('intro', 0, {label: '<b>Intro</b>'})]);

      // expect
      expect(anchors()[0].textContent).toBe('<b>Intro</b>');
      expect(container.find('b')).toHaveLength(0);
    });

    test('given no routes, when attached, then an empty list is rendered', () => {
      // test
      attach([]);

      // expect
      expect(container.find('ul')).toHaveLength(1);
      expect(anchors()).toEqual([]);
    });

    test('given no selected element, when attached, then nothing is rendered and the routes are not read', () => {
      // given
      const services = createMockServices({routes: ROUTES});
      controller.init({selectedElement: undefined as unknown as JQuery});

      // test
      controller.attach(eventbus, services);

      // expect
      expect(services.getRoutes).not.toHaveBeenCalled();
      expect(document.querySelector('ul')).toBeNull();
    });

    test('given an attached controller, when attached again, then one menu is rendered', () => {
      // given
      attach();

      // test
      attach();

      // expect
      expect(container.find('ul')).toHaveLength(1);
      expect(anchors()).toHaveLength(2);
    });
  });

  describe('navigation', () => {
    test('given a click on an anchor, when handled, then the default is prevented and navigateToRoute(name) is called', () => {
      // given
      const services = attach();

      // test
      const event = click(anchors()[1]);

      // expect
      expect(event.defaultPrevented).toBe(true);
      expect(services.navigateToRoute).toHaveBeenCalledTimes(1);
      expect(services.navigateToRoute).toHaveBeenCalledWith('chapter-2');
    });

    test.each<[string, MouseEventInit]>([
      ['Ctrl', {ctrlKey: true}],
      ['Meta (Cmd)', {metaKey: true}],
      ['Shift', {shiftKey: true}],
      ['Alt', {altKey: true}],
      ['middle button', {button: 1}],
    ])(
      'given a %s click on an anchor, when handled, then the default is kept for the browser and nothing navigates',
      (_name, init) => {
        // given
        const services = attach();

        // test
        const event = click(anchors()[1], init);

        // expect
        expect(event.defaultPrevented).toBe(false);
        expect(services.navigateToRoute).not.toHaveBeenCalled();
      }
    );

    test('given a jQuery-triggered click without a button, when handled, then it navigates like a primary click', () => {
      // given
      const services = attach();

      // test
      $(anchors()[1]).trigger('click');

      // expect
      expect(services.navigateToRoute).toHaveBeenCalledWith('chapter-2');
    });

    test('given Space on a focused anchor, when handled, then navigateToRoute(name) is called', () => {
      // given
      const services = attach();
      const anchor = anchors()[0];
      anchor.focus();

      // test
      const event = keydown(anchor, ' ');

      // expect
      expect(document.activeElement).toBe(anchor);
      expect(event.defaultPrevented).toBe(true);
      expect(services.navigateToRoute).toHaveBeenCalledWith('intro');
    });

    test('given another key on an anchor, when handled, then nothing navigates and the default is kept', () => {
      // given
      const services = attach();

      // test
      const event = keydown(anchors()[0], 'a');

      // expect
      expect(event.defaultPrevented).toBe(false);
      expect(services.navigateToRoute).not.toHaveBeenCalled();
    });

    test('given navigateToRoute throws, when an anchor is clicked, then the error is reported through the eventbus and nothing throws', () => {
      // given
      const services = attach();
      const failure = new Error('unknown route');
      services.navigateToRoute.mockImplementation(() => {
        throw failure;
      });

      // test
      const event = click(anchors()[0]);

      // expect
      expect(event.defaultPrevented).toBe(true);
      expect(eventbus.reportError).toHaveBeenCalledTimes(1);
      const [error, context] = vi.mocked(eventbus.reportError!).mock.calls[0];
      expect(context).toEqual({source: 'NavigationController'});
      expect((error as Error).message).toContain('intro');
      expect((error as Error).cause).toBe(failure);
    });

    test('given an eventbus without reportError and navigateToRoute throws, when an anchor is clicked, then the error is logged', () => {
      // given
      delete (eventbus as Partial<IEventbus>).reportError;
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const services = attach();
      services.navigateToRoute.mockImplementation(() => {
        throw new Error('unknown route');
      });

      // test
      click(anchors()[0]);

      // expect
      expect(consoleError).toHaveBeenCalledTimes(1);
    });
  });

  describe('highlight', () => {
    const MENU: readonly IResolvedRoute[] = [
      route('intro', 0),
      route('chapter-2', 10),
      route('hidden', 15, {menu: false}),
      route('appendix', 20),
    ];

    /** The hrefs of the anchors with aria-current and with the class */
    function highlighted() {
      return {
        ariaCurrent: anchors()
          .filter(a => a.hasAttribute('aria-current'))
          .map(a => [a.getAttribute('href'), a.getAttribute('aria-current')]),
        currentClass: anchors()
          .filter(a => a.classList.contains('current-menu-item'))
          .map(a => a.getAttribute('href')),
      };
    }

    test('given the current route chapter-2, when attached, then only the chapter-2 anchor has aria-current=page', () => {
      // test
      const services = attach(MENU, {currentRoute: MENU[1]});

      // expect
      expect(services.getCurrentRoute).toHaveBeenCalledTimes(1);
      expect(highlighted()).toEqual({
        ariaCurrent: [['#/chapter-2', 'page']],
        currentClass: ['#/chapter-2'],
      });
    });

    test('given no current route, when attached, then no anchor is highlighted', () => {
      // test
      attach(MENU);

      // expect
      expect(highlighted()).toEqual({ariaCurrent: [], currentClass: []});
    });

    test("given timeline-route-change ['appendix', 'chapter-2', 'navigate'], when broadcast, then the highlight moves to appendix", () => {
      // given
      const services = attach(MENU, {currentRoute: MENU[1]});

      // test
      services.getCurrentRoute.mockReturnValue(MENU[3]);
      eventbus.broadcast('timeline-route-change', [
        'appendix',
        'chapter-2',
        'navigate',
      ]);

      // expect
      expect(highlighted()).toEqual({
        ariaCurrent: [['#/appendix', 'page']],
        currentClass: ['#/appendix'],
      });
    });

    test('given a route change to a route not in the menu, when it fires, then no anchor is highlighted', () => {
      // given
      const services = attach(MENU, {currentRoute: MENU[1]});

      // test
      services.getCurrentRoute.mockReturnValue(MENU[2]);
      eventbus.broadcast('timeline-route-change', [
        'hidden',
        'chapter-2',
        'playback',
      ]);

      // expect
      expect(highlighted()).toEqual({ariaCurrent: [], currentClass: []});
    });

    test('given a route change to undefined, when it fires, then no anchor is highlighted', () => {
      // given
      const services = attach(MENU, {currentRoute: MENU[0]});

      // test
      services.getCurrentRoute.mockReturnValue(undefined);
      eventbus.broadcast('timeline-route-change', [undefined, 'intro', 'stop']);

      // expect
      expect(highlighted()).toEqual({ariaCurrent: [], currentClass: []});
    });

    test('given a route change back into the menu after one out of it, when it fires, then exactly that anchor is highlighted', () => {
      // given
      const services = attach(MENU, {currentRoute: MENU[0]});
      services.getCurrentRoute.mockReturnValue(MENU[2]);
      eventbus.broadcast('timeline-route-change', [
        'hidden',
        'intro',
        'playback',
      ]);

      // test
      services.getCurrentRoute.mockReturnValue(MENU[1]);
      eventbus.broadcast('timeline-route-change', [
        'chapter-2',
        'hidden',
        'seek',
      ]);

      // expect
      expect(highlighted()).toEqual({
        ariaCurrent: [['#/chapter-2', 'page']],
        currentClass: ['#/chapter-2'],
      });
    });

    test("given a stale timeline-route-change naming 'appendix' while the engine's current route is intro, when it fires, then intro stays highlighted", () => {
      // given: a listener that ran first moved the engine back to intro (a
      // nested stop), and the outer, older broadcast arrives afterwards
      const services = attach(MENU, {currentRoute: MENU[0]});

      // test
      eventbus.broadcast('timeline-route-change', [
        'appendix',
        'chapter-2',
        'playback',
      ]);

      // expect
      expect(highlighted()).toEqual({
        ariaCurrent: [['#/intro', 'page']],
        currentClass: ['#/intro'],
      });
      expect(services.getCurrentRoute).toHaveBeenCalledTimes(2);
    });

    test("given another engine's route changes on a shared eventbus, when they fire, then the highlight keeps this engine's current route", () => {
      // given
      attach(MENU, {currentRoute: MENU[1]});

      // test: another engine reports its own routes, one with a name of ours
      eventbus.broadcast('timeline-route-change', ['intro', undefined, 'init']);
      eventbus.broadcast('timeline-route-change', [
        'elsewhere',
        'intro',
        'playback',
      ]);

      // expect
      expect(highlighted()).toEqual({
        ariaCurrent: [['#/chapter-2', 'page']],
        currentClass: ['#/chapter-2'],
      });
    });

    test('given services that throw because the engine was destroyed, when timeline-route-change fires, then nothing throws and the highlight is kept', () => {
      // given
      const services = attach(MENU, {currentRoute: MENU[1]});
      services.getCurrentRoute.mockImplementation(() => {
        throw new Error('EngineServices: the engine was destroyed');
      });

      // test
      eventbus.broadcast('timeline-route-change', [
        'appendix',
        'chapter-2',
        'navigate',
      ]);

      // expect
      expect(highlighted()).toEqual({
        ariaCurrent: [['#/chapter-2', 'page']],
        currentClass: ['#/chapter-2'],
      });
    });

    test('given a detached controller, when timeline-route-change is broadcast, then no listener is left to handle it', () => {
      // given
      attach(MENU, {currentRoute: MENU[0]});
      controller.detach(eventbus);

      // test
      eventbus.broadcast('timeline-route-change', [
        'appendix',
        'intro',
        'navigate',
      ]);

      // expect
      expect(listenerCount(controller)).toBe(0);
      expect(container.find('a')).toHaveLength(0);
    });

    test('given getCurrentRoute throws, when attached, then the attach throws and detach removes the menu', () => {
      // given
      const services = createMockServices({routes: MENU});
      services.getCurrentRoute.mockImplementation(() => {
        throw new Error('engine destroyed');
      });
      controller.init({selectedElement: container});

      // test
      expect(() => controller.attach(eventbus, services)).toThrow(
        'engine destroyed'
      );
      controller.detach(eventbus);

      // expect
      expect(container.find('ul')).toHaveLength(0);
      expect(listenerCount(controller)).toBe(0);
    });
  });

  describe('translated labels', () => {
    const TRANSLATED: readonly IResolvedRoute[] = [
      route('intro', 0, {label: 'Intro', translationKey: 'menu.intro'}),
      route('chapter-2', 10, {label: 'Chapter 2'}),
    ];
    const translations: Record<string, string> = {
      'menu.intro': 'Inleiding',
    };

    beforeEach(() => {
      eventbus.onRequest(
        'request-translation',
        (key: string) => translations[key]
      );
    });

    test('given a route with a translationKey, when attached, then a LabelController renders its text and is detached on detach', () => {
      // given
      const detachSpy = vi.spyOn(LabelController.prototype, 'detach');

      // test
      const services = attach(TRANSLATED, {imports: {LabelController}});

      // expect
      expect(services.createInstance).toHaveBeenCalledTimes(1);
      expect(services.createInstance).toHaveBeenCalledWith('LabelController');
      expect(anchors().map(a => a.textContent)).toEqual([
        'Inleiding',
        'Chapter 2',
      ]);
      expect(eventbus.request).toHaveBeenCalledWith(
        'request-translation',
        'menu.intro'
      );

      // test
      controller.detach(eventbus);

      // expect
      expect(detachSpy).toHaveBeenCalledTimes(1);
      expect(detachSpy).toHaveBeenCalledWith(eventbus);
    });

    test('given a translated label, when language-change is broadcast, then the anchor text is translated again', () => {
      // given
      attach(TRANSLATED, {imports: {LabelController}});
      translations['menu.intro'] = 'Introduction';

      // test
      eventbus.broadcast('language-change', ['en-US']);

      // expect
      expect(anchors()[0].textContent).toBe('Introduction');
      translations['menu.intro'] = 'Inleiding';
    });

    test('given a translated label, when the anchor is clicked, then the route is navigated', () => {
      // given
      const services = attach(TRANSLATED, {imports: {LabelController}});

      // test
      click(anchors()[0]);

      // expect
      expect(services.navigateToRoute).toHaveBeenCalledWith('intro');
    });

    test('given an attached controller with a translated label, when attached again, then the first LabelController is detached and one remains', () => {
      // given
      const detachSpy = vi.spyOn(LabelController.prototype, 'detach');
      attach(TRANSLATED, {imports: {LabelController}});

      // test
      attach(TRANSLATED, {imports: {LabelController}});
      eventbus.broadcast('language-change', ['en-US']);

      // expect
      expect(detachSpy).toHaveBeenCalledTimes(1);
      expect(
        vi
          .mocked(eventbus.request)
          .mock.calls.filter(([name]) => name === 'request-translation')
      ).toHaveLength(3);
    });

    test('given a LabelController whose attach throws, when the controller is detached, then that LabelController is detached too', () => {
      // given
      const detachSpy = vi.spyOn(LabelController.prototype, 'detach');
      vi.spyOn(LabelController.prototype, 'attach').mockImplementation(() => {
        throw new Error('label attach failed');
      });
      const services = createMockServices({
        routes: TRANSLATED,
        imports: {LabelController},
      });
      controller.init({selectedElement: container});
      expect(() => controller.attach(eventbus, services)).toThrow(
        'label attach failed'
      );

      // test
      controller.detach(eventbus);

      // expect
      expect(detachSpy).toHaveBeenCalledTimes(1);
      expect(container.find('ul')).toHaveLength(0);
    });

    test('given routes without a translationKey, when attached, then no LabelController is created', () => {
      // test
      const services = attach(ROUTES);

      // expect
      expect(services.createInstance).not.toHaveBeenCalled();
    });
  });

  describe('detach', () => {
    test('given detach called twice and after a failed attach, when run, then nothing throws and no listener remains', () => {
      // given: an attached menu, detached twice
      attach();
      const renderedAnchors = anchors();
      controller.detach(eventbus);
      expect(() => controller.detach(eventbus)).not.toThrow();

      // then the menu and its handlers are gone
      expect(container.find('ul')).toHaveLength(0);
      for (const anchor of renderedAnchors) {
        expect(boundEvents(anchor)).toBeUndefined();
      }
      expect(listenerCount(controller)).toBe(0);

      // given: an attach that fails while reading the routes
      const services = createMockServices();
      services.getRoutes.mockImplementation(() => {
        throw new Error('engine destroyed');
      });
      controller.init({selectedElement: container});
      expect(() => controller.attach(eventbus, services)).toThrow(
        'engine destroyed'
      );

      // test
      expect(() => controller.detach(eventbus)).not.toThrow();
      expect(() => controller.detach(eventbus)).not.toThrow();

      // expect
      expect(container.find('ul')).toHaveLength(0);
      expect(listenerCount(controller)).toBe(0);
    });

    test('given a detached controller, when a removed anchor is clicked, then nothing navigates', () => {
      // given
      const services = attach();
      const anchor = anchors()[0];
      controller.detach(eventbus);

      // test
      click(anchor);

      // expect
      expect(services.navigateToRoute).not.toHaveBeenCalled();
    });
  });
});
