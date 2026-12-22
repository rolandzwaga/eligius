import type {IResolvedRoute} from '@configuration/types.ts';
import {LabelController} from '@controllers/label-controller.ts';
import {
  type INavigationControllerOperationData,
  NavigationController,
} from '@controllers/navigation-controller.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

/**
 * NavigationController with the author's own markup: elements with a
 * `data-route` attribute, or an `itemTemplate`; and its `play` and
 * `currentClass` settings.
 */

function route(
  name: string,
  position: number,
  extra: Partial<IResolvedRoute> = {}
): IResolvedRoute {
  return {name, timelineUri: 'main', position, menu: true, ...extra};
}

const ROUTES: readonly IResolvedRoute[] = [
  route('intro', 0, {label: 'Introduction'}),
  route('hidden', 5, {menu: false, label: 'Hidden'}),
  route('chapter-2', 10),
  route('credits', 20, {label: 'Credits', translationKey: 'menu.credits'}),
];

const TEMPLATE =
  '<li class="card"><span data-route-index></span><a data-route-link data-route-label></a></li>';

function click(element: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  element.dispatchEvent(event);
  return event;
}

function keydown(element: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  element.dispatchEvent(event);
  return event;
}

describe('NavigationController with author markup', () => {
  let controller: NavigationController;
  let eventbus: IEventbus;
  let menu: HTMLElement;
  let translations: Record<string, string>;

  beforeEach(() => {
    document.body.innerHTML = '<ul id="menu"></ul>';
    menu = document.getElementById('menu')!;
    controller = new NavigationController();
    eventbus = createMockEventbus();
    translations = {'menu.credits': 'Aftiteling'};
    eventbus.onRequest(
      'request-translation',
      (key: string) => translations[key]
    );
  });

  afterEach(() => {
    controller.detach(eventbus);
    document.body.innerHTML = '';
  });

  function attach(
    settings: Omit<INavigationControllerOperationData, 'selectedElement'> = {},
    currentRoute?: IResolvedRoute
  ) {
    const services = createMockServices({
      routes: ROUTES,
      currentRoute,
      imports: {LabelController},
    });
    controller.init({selectedElement: $(menu), ...settings});
    controller.attach(eventbus, services);
    return services;
  }

  const get = (selector: string) => menu.querySelector(selector)!;

  function moveTo(
    services: ReturnType<typeof attach>,
    current: IResolvedRoute | undefined
  ) {
    services.getCurrentRoute.mockReturnValue(current);
    eventbus.broadcast('timeline-route-change', [
      current?.name,
      undefined,
      'navigate',
    ]);
  }

  describe('existing markup', () => {
    test('given elements with data-route, when attached, then nothing is rendered and only label slots get text', () => {
      // given
      menu.innerHTML =
        '<li data-route="intro"><span>01</span> <b data-route-label></b></li>' +
        '<li data-route="chapter-2"><b data-route-label>old</b></li>' +
        '<li data-route="credits"><span>03</span> <b>My own text</b></li>';

      // when
      const services = attach();

      // then
      expect(menu.children).toHaveLength(3);
      expect(menu.querySelector('ul, a')).toBeNull();
      expect([...menu.children].map(item => item.textContent)).toEqual([
        '01 Introduction',
        'chapter-2',
        '03 My own text',
      ]);
      expect(services.createInstance).not.toHaveBeenCalled();
    });

    test('given data-route elements and an itemTemplate, when attached, then the existing markup is used', () => {
      menu.innerHTML = '<li data-route="intro">x</li>';

      attach({itemTemplate: TEMPLATE});

      expect(menu.children).toHaveLength(1);
      expect(menu.querySelector('.card')).toBeNull();
    });

    test('given a label with markup, when attached, then the slot shows it as text', () => {
      menu.innerHTML = '<li data-route="x"><b data-route-label></b></li>';
      const services = createMockServices({
        routes: [route('x', 0, {label: '<i>X</i>'})],
      });
      controller.init({selectedElement: $(menu)});

      controller.attach(eventbus, services);

      expect(get('b').textContent).toBe('<i>X</i>');
      expect(menu.querySelector('i')).toBeNull();
    });

    test('given a data-route element that is its own label slot, when attached, then it gets the text', () => {
      menu.innerHTML = '<li><a data-route="intro" data-route-label></a></li>';

      attach();

      expect(get('a').textContent).toBe('Introduction');
    });

    test('given a route with a translationKey, when attached, then its slot is translated and follows language-change', () => {
      // given
      menu.innerHTML = '<li data-route="credits"><b data-route-label></b></li>';
      attach();
      expect(get('b').textContent).toBe('Aftiteling');

      // when
      translations['menu.credits'] = 'Credits';
      eventbus.broadcast('language-change', ['en-US']);

      // then
      expect(get('b').textContent).toBe('Credits');
    });

    test('given a menu:false route in data-route, when it is clicked, then it navigates there', () => {
      menu.innerHTML = '<li data-route="hidden"><b data-route-label></b></li>';
      const services = attach();

      click(get('li'));

      expect(get('b').textContent).toBe('Hidden');
      expect(services.navigateToRoute.mock.calls).toEqual([['hidden']]);
    });

    test('given several elements for one route, when it is current, then all are highlighted, and none after it is left', () => {
      // given
      menu.innerHTML =
        '<li data-route="intro">a</li><li data-route="chapter-2">b</li><li data-route="intro">c</li>';

      // when
      const services = attach({}, ROUTES[0]);

      // then
      const highlighted = () =>
        [
          ...menu.querySelectorAll('[aria-current="page"].current-menu-item'),
        ].map(item => item.textContent);
      expect(highlighted()).toEqual(['a', 'c']);

      // when
      moveTo(services, ROUTES[2]);

      // then
      expect(highlighted()).toEqual(['b']);
      expect(menu.querySelectorAll('.current-menu-item')).toHaveLength(1);
      expect(menu.querySelectorAll('[aria-current]')).toHaveLength(1);
    });

    test("given a highlight in the author's markup on another item, when attached, then only the current route's item is highlighted, and detach gives it back", () => {
      menu.innerHTML =
        '<li data-route="intro">a</li><li data-route="chapter-2" class="x current-menu-item" aria-current="true">b</li>';
      const before = menu.innerHTML;

      attach({}, ROUTES[0]);

      expect(menu.querySelectorAll('.current-menu-item')).toHaveLength(1);
      expect(menu.querySelectorAll('[aria-current]')).toHaveLength(1);

      controller.detach(eventbus);

      expect(menu.innerHTML).toBe(before);
    });

    test('given an unknown route name, when attached, then it throws with a did-you-mean hint and nothing was changed', () => {
      // given
      menu.innerHTML =
        '<li data-route="intro"><b data-route-label>old</b></li><li data-route="chaptr-2"></li>';
      const before = menu.innerHTML;

      // when, then
      expect(() => attach()).toThrow(
        `NavigationController: data-route="chaptr-2" names an unknown route. Did you mean 'chapter-2'? Known routes: 'intro', 'hidden', 'chapter-2', 'credits'`
      );
      expect(menu.innerHTML).toBe(before);
    });
  });

  describe('elements of existing markup', () => {
    test('given an <a>, when attached, then it gets the route href and neither role nor tabindex, and handles clicks and Space like the default menu', () => {
      // given
      menu.innerHTML = '<a data-route="intro" href="/old">x</a>';
      const services = attach();
      const anchor = get('a');

      // then
      expect(anchor.getAttribute('href')).toBe('#/intro');
      expect(anchor.hasAttribute('role')).toBe(false);
      expect(anchor.hasAttribute('tabindex')).toBe(false);

      // when, then
      expect(click(anchor, {ctrlKey: true}).defaultPrevented).toBe(false);
      expect(click(anchor, {button: 1}).defaultPrevented).toBe(false);
      expect(services.navigateToRoute).not.toHaveBeenCalled();
      expect(click(anchor).defaultPrevented).toBe(true);
      expect(keydown(anchor, ' ').defaultPrevented).toBe(true);
      expect(keydown(anchor, 'Enter').defaultPrevented).toBe(false);
      expect(services.navigateToRoute).toHaveBeenCalledTimes(2);
    });

    test('given a <button>, when attached, then it gets no attributes, only its click navigates and its keys are left to the browser', () => {
      // given
      menu.innerHTML = '<button data-route="intro">x</button>';
      const before = menu.innerHTML;
      const services = attach();
      const button = get('button');

      // then
      expect(menu.innerHTML).toBe(before);

      // when, then
      expect(keydown(button, ' ').defaultPrevented).toBe(false);
      expect(keydown(button, 'Enter').defaultPrevented).toBe(false);
      expect(services.navigateToRoute).not.toHaveBeenCalled();
      expect(click(button).defaultPrevented).toBe(true);
      expect(services.navigateToRoute).toHaveBeenCalledTimes(1);
    });

    test('given another element, when attached, then it gets role=link and tabindex=0, and click, Enter and Space navigate', () => {
      // given
      menu.innerHTML = '<li data-route="intro">x</li>';
      const services = attach();
      const item = get('li');

      // then
      expect(item.getAttribute('role')).toBe('link');
      expect(item.getAttribute('tabindex')).toBe('0');

      // when, then
      for (const trigger of [
        () => click(item),
        () => keydown(item, 'Enter'),
        () => keydown(item, ' '),
      ]) {
        services.navigateToRoute.mockClear();
        expect(trigger().defaultPrevented).toBe(true);
        expect(services.navigateToRoute.mock.calls).toEqual([['intro']]);
      }
      services.navigateToRoute.mockClear();
      expect(keydown(item, 'x').defaultPrevented).toBe(false);
      expect(services.navigateToRoute).not.toHaveBeenCalled();
    });

    test.each([
      ['role', 'role="menuitem"', 'menuitem', '0'],
      ['tabindex', 'tabindex="-1"', 'link', '-1'],
    ])(
      "given an author's %s, when attached, then it is kept, the other attribute is added and the keys work",
      (_name, attribute, role, tabindex) => {
        menu.innerHTML = `<li data-route="intro" ${attribute}>x</li>`;
        const services = attach();
        const item = get('li');

        keydown(item, 'Enter');

        expect(item.getAttribute('role')).toBe(role);
        expect(item.getAttribute('tabindex')).toBe(tabindex);
        expect(services.navigateToRoute).toHaveBeenCalledTimes(1);
      }
    );

    test('given a handled key on another element, when it bubbles, then document handlers such as the play toggle do not get it', () => {
      menu.innerHTML = '<li data-route="intro" role="menuitem">x</li>';
      attach();
      const onKeydown = vi.fn();
      document.addEventListener('keydown', onKeydown);

      keydown(get('li'), ' ');
      keydown(get('li'), 'x');

      document.removeEventListener('keydown', onKeydown);
      expect(onKeydown.mock.calls.map(([event]) => event.key)).toEqual(['x']);
    });

    test("given the author's own link and field inside an item, when they are used, then nothing navigates and their defaults are kept", () => {
      // given
      menu.innerHTML =
        '<li data-route="intro"><i>x</i><a href="#notes">Notes</a><input></li>';
      const services = attach();

      // when, then
      expect(click(get('a')).defaultPrevented).toBe(false);
      expect(click(get('input')).defaultPrevented).toBe(false);
      expect(keydown(get('input'), ' ').defaultPrevented).toBe(false);
      expect(services.navigateToRoute).not.toHaveBeenCalled();
      click(get('i'));
      expect(services.navigateToRoute).toHaveBeenCalledTimes(1);
    });

    test('given an item inside another item, when the inner one is clicked, then only it navigates and each fills its own slots', () => {
      menu.innerHTML =
        '<li data-route="intro"><b data-route-label></b><span data-route="chapter-2"><b data-route-label></b></span></li>';
      const services = attach();

      click(get('span b'));

      expect(services.navigateToRoute.mock.calls).toEqual([['chapter-2']]);
      expect(get('li > b').textContent).toBe('Introduction');
      expect(get('span > b').textContent).toBe('chapter-2');
    });
  });

  describe('detaching existing markup', () => {
    const MARKUP =
      '<li class="card" data-route="intro"><b data-route-label="">Old <i>text</i></b></li>' +
      '<li data-route="chapter-2" role="menuitem" tabindex="-1"></li>' +
      '<li><a data-route="credits" data-route-label="" href="/old">c</a></li>' +
      '<li><button data-route="intro">b</button></li>';

    test('given attached markup, when detached, then the markup is exactly what it was and nothing navigates', () => {
      // given
      menu.innerHTML = MARKUP;
      const elements = [...menu.querySelectorAll('*')];
      const services = attach({}, ROUTES[0]);
      expect(menu.innerHTML).not.toBe(MARKUP);
      moveTo(services, ROUTES[2]);

      // when
      controller.detach(eventbus);

      // then
      expect(menu.innerHTML).toBe(MARKUP);
      expect([...menu.querySelectorAll('*')]).toEqual(elements);
      for (const element of elements) {
        click(element);
        keydown(element, 'Enter');
        keydown(element, ' ');
      }
      expect(services.navigateToRoute).not.toHaveBeenCalled();
    });

    test("given the author's handlers on an item and in its slot, when attached and detached, then they still run", () => {
      // given
      menu.innerHTML = MARKUP;
      const onItem = vi.fn();
      const onSlotContent = vi.fn();
      $(menu).find('li').first().on('click', onItem);
      $(menu).find('i').on('click', onSlotContent);

      // when
      attach();
      controller.detach(eventbus);
      click(get('i'));

      // then
      expect(onItem).toHaveBeenCalledTimes(1);
      expect(onSlotContent).toHaveBeenCalledTimes(1);
    });

    test('given a class added by other code while attached, when detached, then it is kept', () => {
      menu.innerHTML = '<li data-route="intro">x</li>';
      attach({}, ROUTES[0]);
      get('li').classList.add('visible');

      controller.detach(eventbus);

      expect(get('li').className).toBe('visible');
    });

    test('given a detached controller, when attached again, and then a third time without a detach, then it works once per click', () => {
      // given
      menu.innerHTML = MARKUP;
      attach();
      controller.detach(eventbus);

      // when
      attach();
      const services = attach({}, ROUTES[0]);
      click(get('li'));

      // then
      expect(services.navigateToRoute).toHaveBeenCalledTimes(1);
      expect(get('b').textContent).toBe('Introduction');
      controller.detach(eventbus);
      expect(menu.innerHTML).toBe(MARKUP);
    });

    test('given an attach that fails on a label, when detached, then the markup is restored', () => {
      menu.innerHTML = MARKUP;
      vi.spyOn(LabelController.prototype, 'attach').mockImplementation(() => {
        throw new Error('label attach failed');
      });
      expect(() => attach({}, ROUTES[0])).toThrow('label attach failed');

      controller.detach(eventbus);

      expect(menu.innerHTML).toBe(MARKUP);
    });
  });

  describe('itemTemplate', () => {
    test('given an itemTemplate, when attached, then one copy per menu route is appended directly to the element, in route order', () => {
      // given
      menu.innerHTML = '<li id="own">Own</li>';

      // when
      attach({itemTemplate: `\n  <!-- card -->${TEMPLATE}\n`});

      // then
      expect(
        [...menu.children].map(item => [
          item.className,
          item.querySelector('span')?.textContent,
          item.querySelector('a')?.getAttribute('href'),
          item.querySelector('a')?.textContent,
        ])
      ).toEqual([
        ['', undefined, undefined, undefined],
        ['card', '1', '#/intro', 'Introduction'],
        ['card', '2', '#/chapter-2', 'chapter-2'],
        ['card', '3', '#/credits', 'Aftiteling'],
      ]);

      // when
      controller.detach(eventbus);

      // then
      expect(menu.innerHTML).toBe('<li id="own">Own</li>');
    });

    test('given data-route-link inside the item, when used, then only it navigates; aria-current goes on it and the class on it and the root', () => {
      // given
      const services = attach({itemTemplate: TEMPLATE}, ROUTES[2]);
      const [first, second] = menu.children;

      // then
      expect(second.className).toBe('card current-menu-item');
      expect(second.hasAttribute('aria-current')).toBe(false);
      expect(second.hasAttribute('role')).toBe(false);
      const link = second.querySelector('a')!;
      expect(link.className).toBe('current-menu-item');
      expect(link.getAttribute('aria-current')).toBe('page');

      // when, then
      click(first.querySelector('span')!);
      expect(services.navigateToRoute).not.toHaveBeenCalled();
      click(first.querySelector('a')!);
      expect(services.navigateToRoute.mock.calls).toEqual([['intro']]);

      // when
      moveTo(services, ROUTES[0]);

      // then
      expect(first.className).toBe('card current-menu-item');
      expect(second.className).toBe('card');
      expect(link.hasAttribute('aria-current')).toBe(false);
    });

    test('given no data-route-link, when attached, then the root is the element to activate', () => {
      const services = attach(
        {itemTemplate: '<li data-route-label></li>'},
        ROUTES[0]
      );
      const item = menu.children[0];

      keydown(item, 'Enter');

      expect(item.getAttribute('role')).toBe('link');
      expect(item.getAttribute('aria-current')).toBe('page');
      expect(item.textContent).toBe('Introduction');
      expect(services.navigateToRoute.mock.calls).toEqual([['intro']]);
    });

    test('given a table row as template, when attached, then rows are appended', () => {
      document.body.innerHTML = '<table><tbody id="menu"></tbody></table>';
      menu = document.getElementById('menu')!;

      attach({itemTemplate: '<tr><td data-route-label></td></tr>'});

      expect(menu.querySelectorAll('tr > td')).toHaveLength(3);
    });

    test('given a label and a name with markup, when attached, then they are set as text', () => {
      const services = createMockServices({
        routes: [route('<i>n</i>', 0), route('x', 1, {label: '<i>X</i>'})],
      });
      controller.init({
        selectedElement: $(menu),
        itemTemplate: '<li data-route-label></li>',
      });

      controller.attach(eventbus, services);

      expect(menu.querySelector('i')).toBeNull();
      expect(menu.textContent).toBe('<i>n</i><i>X</i>');
    });

    test.each([
      ['', 'got 0'],
      ['just text', 'got 0 and text outside an element'],
      ['<li></li><li></li>', 'got 2'],
      ['1. <li></li>', 'got 1 and text outside an element'],
    ])(
      'given the itemTemplate %j, when attached, then it throws and nothing is rendered',
      (itemTemplate, got) => {
        expect(() => attach({itemTemplate})).toThrow(
          `NavigationController: itemTemplate must have exactly one root element, ${got}`
        );
        expect(menu.innerHTML).toBe('');
      }
    );
  });

  describe('currentClass and play', () => {
    const FORMS: [string, string, string | undefined][] = [
      ['the default list', '', undefined],
      ['an itemTemplate', '', TEMPLATE],
      ['existing markup', '<li data-route="intro">x</li>', undefined],
    ];

    test.each(FORMS)(
      'given %s and a currentClass, when attached, then that class is used instead of the default',
      (_form, markup, itemTemplate) => {
        menu.innerHTML = markup;

        attach({itemTemplate, currentClass: 'active bold'}, ROUTES[0]);

        expect(get('[aria-current]').className).toBe('active bold');
        expect(menu.querySelector('.current-menu-item')).toBeNull();
      }
    );

    test('given the default list, when attached, then the list item gets no class', () => {
      attach({}, ROUTES[0]);

      expect(get('li').hasAttribute('class')).toBe(false);
    });

    test.each(FORMS)(
      'given %s and play: true, when an item is activated, then navigateToRoute gets play: true',
      (_form, markup, itemTemplate) => {
        menu.innerHTML = markup;
        const services = attach({itemTemplate, play: true});
        const item = get('a, [data-route]');

        click(item);
        keydown(item, ' ');

        expect(services.navigateToRoute.mock.calls).toEqual([
          ['intro', {play: true}],
          ['intro', {play: true}],
        ]);
      }
    );

    test.each(FORMS)(
      'given %s and an activation that throws, when an item is clicked, then the error is reported',
      (_form, markup, itemTemplate) => {
        menu.innerHTML = markup;
        const services = attach({itemTemplate});
        const failure = new Error('destroyed');
        services.navigateToRoute.mockImplementation(() => {
          throw failure;
        });

        click(get('a, [data-route]'));

        expect(eventbus.reportError).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({cause: failure}),
          {source: 'NavigationController'}
        );
      }
    );
  });
});
