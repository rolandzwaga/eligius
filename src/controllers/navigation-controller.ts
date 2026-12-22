import type {IResolvedRoute} from '@configuration/types.ts';
import {BaseController} from '@controllers/base-controller.ts';
import type {LabelController} from '@controllers/label-controller.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import $ from 'jquery';
import type {IEngineServices} from '@/engine-services.ts';

export interface INavigationControllerOperationData {
  /**
   * The element the menu is rendered in, or that contains the elements with
   * a `data-route` attribute
   *
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * Play from the route when a menu item is activated, whatever the play
   * state is (stopped, paused or ended). Defaults to `false`: the
   * navigation keeps the play state.
   */
  play?: boolean;
  /**
   * The HTML of one menu item, with exactly one root element. One copy per
   * route is appended to the selected element, instead of the default list.
   * In it `data-route-link` marks the element to activate (default: the
   * root element), `data-route-label` the elements that get the route's text
   * and `data-route-index` those that get its position in the menu, from 1.
   * Ignored when the selected element contains elements with a `data-route`
   * attribute. The HTML is trusted: only use markup from the configuration
   * or the resource importer.
   *
   * @type=ParameterType:htmlContent
   */
  itemTemplate?: string;
  /**
   * The class of the current route's menu item. Defaults to
   * `current-menu-item`.
   *
   * @type=ParameterType:className
   */
  currentClass?: string;
}

const REPORT_SOURCE = 'NavigationController';
const DEFAULT_CURRENT_CLASS = 'current-menu-item';
const ROUTE_SELECTOR = '[data-route]';
const LINK_SELECTOR = '[data-route-link]';
const LABEL_SELECTOR = '[data-route-label]';
const INDEX_SELECTOR = '[data-route-index]';

/**
 * Elements inside a menu item that keep their own clicks: other menu items,
 * and the links, buttons and fields an author puts in a card.
 */
const INTERACTIVE_SELECTOR = `${ROUTE_SELECTOR}, a[href], button, input, select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"]`;

/** One element that navigates to a route */
interface IMenuItem {
  readonly routeName: string;
  /** The element to activate, which gets `aria-current` */
  readonly link: Element;
  /** The item's outermost element; the same as `link` in most menus */
  readonly root: Element;
}

/** An element that shows a route's text */
interface ILabelSlot {
  readonly route: IResolvedRoute;
  readonly slot: Element;
}

/**
 * Makes a menu of the engine's routes in the selected element, from the
 * author's own `data-route` elements, from an `itemTemplate`, or as a
 * `ul > li > a` list.
 *
 * 1. **Existing markup.** When the selected element has descendants with a
 *    `data-route="<route name>"` attribute, nothing is rendered and those
 *    elements are the menu items. Several elements may name the same route,
 *    and a route with `menu: false` may be named too.
 * 2. **`itemTemplate`.** One copy of this HTML per route that is not
 *    configured with `menu: false`, in route order, appended directly to the
 *    selected element.
 * 3. **The default list.** A `ul > li > a` list with one anchor per route
 *    that is not configured with `menu: false`, in route order.
 *
 * An item's text is the route's `label`, or else its name. A route with a
 * `translationKey` gets its text from an internal `LabelController` instead
 * (created with `services.createInstance('LabelController')`), which
 * translates the key, renders it again after a `language-change` and
 * sanitises it. In existing markup and in an `itemTemplate` only elements
 * with a `data-route-label` attribute get the text, replacing their content;
 * without one the author's content is left alone. Labels, names and hrefs
 * are only ever set as text and attribute values. The `itemTemplate` itself
 * is trusted, like the template of `setElementContent`; scripts in it do not
 * run, but inline event handlers do.
 *
 * An `<a>` item gets the href `services.getRouteHref(name)`:
 * `#/<route name>`, or with `IEngineFactoryOptions.routeHistory` the hash
 * prefix the URL uses (`#!/<route name>` with the prefix `'#!/'`), so opening
 * it in a new tab, or copying its link, gives a deep link. A `<button>` or `<input>`
 * is left as it is. Any other element gets `role="link"` and `tabindex="0"`,
 * each only when the author did not set that attribute.
 *
 * Activating an item (a click, Enter or Space) prevents the default and
 * calls `services.navigateToRoute(name)`, so the engine navigates with
 * history `'push'`; with `routeHistory` that pushes the URL. With
 * `play: true` the engine also plays from the route, whatever the play state was. A
 * click on an `<a>` with a modifier key or another button is left to the
 * browser (open in a new tab or window), and a click on a link, button or
 * field inside a larger item is left to that element. A navigation that
 * throws is reported through the eventbus's `reportError` (source
 * `'NavigationController'`), or logged with `console.error` when the
 * eventbus has none.
 *
 * Every item of the current route has `aria-current="page"` and the class
 * `currentClass` (default `current-menu-item`); no other item has either.
 * When the element to activate is not the root of an `itemTemplate`, the
 * root gets the class too. The highlight shows
 * `services.getCurrentRoute()`: on attach and again on every
 * `timeline-route-change` eventbus event. The event is only a trigger, so a
 * stale event (a listener that ran first stopped or moved the engine) or one
 * from another engine on a shared eventbus never moves the highlight off the
 * engine's own route. When the current route is undefined or not in the
 * menu, no item is highlighted.
 *
 * The routes and the markup are read once, on attach. Detach removes what
 * was rendered and detaches the label controllers. Existing markup is never
 * removed: detach gives it back the attributes, class and slot content it
 * had.
 *
 * @example
 * ```json
 * {
 *   "systemName": "getControllerInstance",
 *   "operationData": {"systemName": "NavigationController"}
 * }
 * ```
 * followed by `addControllerToElement` with a `selectedElement` from
 * `selectElement`, and for instance this operation data:
 * ```json
 * {
 *   "play": true,
 *   "itemTemplate": "<li><span data-route-index></span><a data-route-link data-route-label></a></li>",
 *   "currentClass": "active"
 * }
 * ```
 */
export class NavigationController extends BaseController<INavigationControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'play',
    'itemTemplate',
    'currentClass',
  ] as const satisfies readonly (keyof INavigationControllerOperationData)[];

  name: string = 'NavigationController';
  private _eventbus: IEventbus | null = null;
  private _services: IEngineServices | null = null;
  private _currentClass = DEFAULT_CURRENT_CLASS;
  private _items: IMenuItem[] = [];
  /** The highlighted items */
  private _currentItems: IMenuItem[] = [];
  /** The elements this controller rendered, removed on detach */
  private _rendered: JQuery[] = [];
  /** Undoes the changes to the items; run in reverse order on detach */
  private _undo: (() => void)[] = [];
  /** The label controllers of translated items, tracked before attach */
  private _labels: LabelController[] = [];

  init(operationData: INavigationControllerOperationData) {
    this.operationData = {...operationData};
  }

  /**
   * Uses the elements with a `data-route` attribute, or renders the menu
   * from `services.getRoutes()`; highlights the items of
   * `services.getCurrentRoute()`, starts following `timeline-route-change`
   * and attaches a `LabelController` for every text of a route with a
   * `translationKey`. Does nothing without a selected element.
   *
   * @param eventbus - The engine's eventbus: route changes, translations and
   * navigation errors
   * @param services - The engine's services: the routes, their hrefs, the
   * current route, the label controllers and the navigation
   * @throws Error when a `data-route` attribute names an unknown route (with
   * a "did you mean" hint) or `itemTemplate` does not have exactly one root
   * element; in both cases nothing was changed. Also whatever
   * `services.getRoutes()`, `services.getRouteHref()` or
   * `services.getCurrentRoute()` throws, for instance after the engine was
   * destroyed, and whatever creating or attaching a `LabelController` throws
   * (when the importer has no `LabelController`, for instance). Detach cleans
   * up after a failed attach.
   */
  attach(eventbus: IEventbus, services: IEngineServices) {
    const container = this.operationData?.selectedElement;
    if (!container) {
      return;
    }

    this.beginAttach(eventbus);
    this._eventbus = eventbus;
    this._services = services;
    this._currentClass =
      this.operationData?.currentClass ?? DEFAULT_CURRENT_CLASS;

    const routes = services.getRoutes();
    const itemTemplate = this.operationData?.itemTemplate;
    const existing = container.find(ROUTE_SELECTOR).toArray();
    const labels = existing.length
      ? this._useMarkup(existing, routes, services)
      : itemTemplate === undefined
        ? this._renderList(container, routes, services)
        : this._renderTemplate(container, itemTemplate, routes, services);

    this._highlight(services.getCurrentRoute()?.name);
    this.addListener(eventbus, 'timeline-route-change', this._onRouteChange);

    for (const {route, slot} of labels) {
      if (route.translationKey !== undefined) {
        this._addLabel(slot, route.translationKey, eventbus, services);
      }
    }
  }

  /**
   * Removes the rendered menu, or gives existing markup back what it had,
   * with the handlers; stops following route changes and detaches the label
   * controllers. Safe to call more than once and after an attach that failed
   * partway: every step runs, and the first error is rethrown.
   *
   * @param eventbus - The engine's eventbus
   * @throws The first error a step threw
   */
  detach(eventbus: IEventbus) {
    const errors: unknown[] = [];
    try {
      super.detach(eventbus);
    } catch (error) {
      errors.push(error);
    }

    const labels = this._labels;
    this._labels = [];
    for (const label of labels) {
      try {
        label.detach(eventbus);
      } catch (error) {
        errors.push(error);
      }
    }

    this._highlight(undefined);
    this._items = [];
    const undo = this._undo;
    this._undo = [];
    for (const step of undo.reverse()) {
      step();
    }
    const rendered = this._rendered;
    this._rendered = [];
    for (const element of rendered) {
      element.remove();
    }
    this._eventbus = null;
    this._services = null;

    if (errors.length) {
      throw errors[0];
    }
  }

  /**
   * Makes the author's `data-route` elements the menu items. Every route
   * name is checked before the first element is changed.
   *
   * @returns The elements that got a route's text
   */
  private _useMarkup(
    elements: Element[],
    routes: readonly IResolvedRoute[],
    services: IEngineServices
  ): ILabelSlot[] {
    const byName = new Map(routes.map(route => [route.name, route]));
    const items = elements.map(element => {
      const name = element.getAttribute('data-route') ?? '';
      const route = byName.get(name);
      if (!route) {
        throw new Error(unknownRouteMessage(name, [...byName.keys()]));
      }
      return {element, route};
    });
    return items.flatMap(({element, route}) =>
      this._addItem(
        route,
        element,
        element,
        // a slot in an item inside this one belongs to that item
        withSelf(element, LABEL_SELECTOR).filter(
          slot => slot.closest(ROUTE_SELECTOR) === element
        ),
        services
      )
    );
  }

  /**
   * Appends one copy of the item template per menu route to the selected
   * element. The template is checked before anything is appended.
   *
   * @returns The elements that got a route's text
   */
  private _renderTemplate(
    container: JQuery,
    itemTemplate: string,
    routes: readonly IResolvedRoute[],
    services: IEngineServices
  ): ILabelSlot[] {
    const template = parseItemTemplate(itemTemplate);
    return container.toArray().flatMap(host =>
      routes.filter(isMenuRoute).flatMap((route, index) => {
        const root = host.ownerDocument.importNode(template, true);
        for (const slot of withSelf(root, INDEX_SELECTOR)) {
          slot.textContent = String(index + 1);
        }
        const slots = this._addItem(
          route,
          root,
          withSelf(root, LINK_SELECTOR)[0] ?? root,
          withSelf(root, LABEL_SELECTOR),
          services
        );
        this._rendered.push($(root as HTMLElement));
        host.appendChild(root);
        return slots;
      })
    );
  }

  /**
   * Appends the default `ul > li > a` list to the selected element.
   *
   * @returns The anchors, which got the routes' texts
   */
  private _renderList(
    container: JQuery,
    routes: readonly IResolvedRoute[],
    services: IEngineServices
  ): ILabelSlot[] {
    const ul = $('<ul/>');
    const slots = routes.filter(isMenuRoute).flatMap(route => {
      const anchor = $('<a/>');
      ul.append($('<li/>').append(anchor));
      const [link] = anchor.toArray();
      return this._addItem(route, link, link, [link], services);
    });
    this._rendered.push(ul);
    container.append(ul);
    return slots;
  }

  /**
   * Makes one element navigate to a route and fills its label slots. The
   * href and label are only ever set as an attribute value and as text,
   * never parsed as HTML. Every change is recorded in `_undo`.
   */
  private _addItem(
    route: IResolvedRoute,
    root: Element,
    link: Element,
    slots: Element[],
    services: IEngineServices
  ): ILabelSlot[] {
    const {name, label} = route;
    if (link.localName === 'a') {
      // Link semantics (focusable, activated by Enter) and the deep link;
      // the handlers prevent the navigation itself
      this._setAttribute(link, 'href', services.getRouteHref(name));
      this._onAnchor(link, name);
    } else if (link.matches('button, input')) {
      // The browser fires a click for Enter and Space
      this._onClick(link, name);
    } else {
      if (!link.hasAttribute('role')) {
        this._setAttribute(link, 'role', 'link');
      }
      if (!link.hasAttribute('tabindex')) {
        this._setAttribute(link, 'tabindex', '0');
      }
      this._onClick(link, name);
      this._onKeys(link, name);
    }

    this._clearCurrent(link);
    if (root !== link) {
      this._clearCurrent(root);
    }

    for (const slot of slots) {
      // Native calls: jQuery would drop the data and handlers of the
      // author's nodes, which detach puts back
      const nodes = [...slot.childNodes];
      slot.replaceChildren(label ?? name);
      this._undo.push(() => slot.replaceChildren(...nodes));
    }

    this._items.push({routeName: name, link, root});
    return slots.map(slot => ({route, slot}));
  }

  private _onAnchor(link: Element, name: string) {
    this._on(link, 'click', event => {
      if (
        // New tab or window: the browser opens the href, a deep link
        opensElsewhere(event) ||
        isInsideNested(event, link, ROUTE_SELECTOR)
      ) {
        return;
      }
      event.preventDefault();
      this._navigate(name);
    });
    this._on(link, 'keydown', event => {
      if (isSpace(event) && !isInsideNested(event, link, ROUTE_SELECTOR)) {
        event.preventDefault();
        this._navigate(name);
      }
    });
  }

  private _onClick(link: Element, name: string) {
    this._on(link, 'click', event => {
      if (isInsideNested(event, link, INTERACTIVE_SELECTOR)) {
        return;
      }
      event.preventDefault();
      this._navigate(name);
    });
  }

  private _onKeys(link: Element, name: string) {
    this._on(link, 'keydown', event => {
      // Keys pressed in a field or button inside the item are its own
      if (event.target !== link || !(event.key === 'Enter' || isSpace(event))) {
        return;
      }
      event.preventDefault();
      // The play toggle leaves Space to links and buttons only, and an
      // author's own role makes this neither: it would pause the engine
      event.stopPropagation();
      this._navigate(name);
    });
  }

  private _on(
    element: Element,
    eventName: string,
    handler: (event: JQuery.TriggeredEvent) => void
  ) {
    const target = $(element as HTMLElement);
    target.on(eventName, handler);
    this._undo.push(() => target.off(eventName, handler));
  }

  private _setAttribute(element: Element, name: string, value: string) {
    this._undo.push(restoreAttribute(element, name));
    element.setAttribute(name, value);
  }

  /**
   * Removes a highlight the author's markup already has, so that only the
   * current route's items show one. Undoing this gives it back.
   */
  private _clearCurrent(element: Element) {
    const target = $(element as HTMLElement);
    const currentClass = this._currentClass;
    const hadClassAttribute = element.hasAttribute('class');
    const hadClasses = currentClass
      .split(/\s+/)
      .filter(name => name && element.classList.contains(name))
      .join(' ');
    const restoreAriaCurrent = restoreAttribute(element, 'aria-current');
    this._undo.push(() => {
      restoreAriaCurrent();
      target.removeClass(currentClass).addClass(hadClasses);
      if (!hadClassAttribute && element.classList.length === 0) {
        element.removeAttribute('class');
      }
    });
    target.removeClass(currentClass);
    element.removeAttribute('aria-current');
  }

  /**
   * The `timeline-route-change` handler. Its arguments are ignored: the
   * route name in the event can be stale (a listener that ran first stopped
   * the engine, and its nested change was already shown) or come from
   * another engine on a shared eventbus, so the highlight follows this
   * engine's current route. Services that throw (the engine was destroyed)
   * leave the highlight as it is.
   */
  private _onRouteChange() {
    const services = this._services;
    if (!services) {
      return;
    }
    let routeName: string | undefined;
    try {
      routeName = services.getCurrentRoute()?.name;
    } catch {
      return;
    }
    this._highlight(routeName);
  }

  /**
   * Moves the highlight to the items of the named route, or removes it when
   * the route is undefined or not in the menu.
   */
  private _highlight(routeName: string | undefined) {
    for (const {link, root} of this._currentItems) {
      $([link, root] as HTMLElement[]).removeClass(this._currentClass);
      link.removeAttribute('aria-current');
    }
    this._currentItems = this._items.filter(
      item => item.routeName === routeName
    );
    for (const {link, root} of this._currentItems) {
      $([link, root] as HTMLElement[]).addClass(this._currentClass);
      link.setAttribute('aria-current', 'page');
    }
  }

  /**
   * Renders a slot's text through a new `LabelController`. It is tracked
   * before its attach, so detach also releases one whose attach failed.
   */
  private _addLabel(
    slot: Element,
    translationKey: string,
    eventbus: IEventbus,
    services: IEngineServices
  ) {
    const label = services.createInstance<LabelController>('LabelController');
    label.init({selectedElement: $(slot as HTMLElement), translationKey});
    this._labels.push(label);
    label.attach(eventbus);
  }

  private _navigate(name: string) {
    const services = this._services;
    if (!services) {
      return;
    }
    try {
      if (this.operationData?.play === true) {
        services.navigateToRoute(name, {play: true});
      } else {
        services.navigateToRoute(name);
      }
    } catch (error) {
      this._report(name, error);
    }
  }

  private _report(name: string, error: unknown) {
    const wrapped = new Error(
      `${REPORT_SOURCE}: navigating to route '${name}' failed`,
      {cause: error}
    );
    const eventbus = this._eventbus;
    if (eventbus?.reportError) {
      eventbus.reportError(wrapped, {source: REPORT_SOURCE});
    } else {
      console.error(wrapped);
    }
  }
}

function isMenuRoute(route: IResolvedRoute): boolean {
  return route.menu !== false;
}

/** The element itself and its descendants that match, in document order */
function withSelf(element: Element, selector: string): Element[] {
  const matches = [...element.querySelectorAll(selector)];
  return element.matches(selector) ? [element, ...matches] : matches;
}

/** @returns A function that gives the attribute the value it has now */
function restoreAttribute(element: Element, name: string): () => void {
  const value = element.getAttribute(name);
  return () => {
    if (value === null) {
      element.removeAttribute(name);
    } else {
      element.setAttribute(name, value);
    }
  };
}

/**
 * Parses the item template in a `<template>` element, so table rows and list
 * items need no parent. The HTML is trusted, but its scripts do not run.
 *
 * @throws Error unless the HTML has exactly one root element, with only
 * white space and comments around it
 */
function parseItemTemplate(html: string): Element {
  const template = document.createElement('template');
  template.innerHTML = html;
  const {content} = template;
  const {length} = content.children;
  const hasText = [...content.childNodes].some(
    node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()
  );
  if (length !== 1 || hasText) {
    throw new Error(
      `${REPORT_SOURCE}: itemTemplate must have exactly one root element, got ${length}${hasText ? ' and text outside an element' : ''}`
    );
  }
  return content.children[0];
}

function unknownRouteMessage(name: string, known: string[]): string {
  const suggestion = formatDidYouMean(findClosestNames(name, known));
  return `${REPORT_SOURCE}: data-route="${name}" names an unknown route. ${
    suggestion ? `${suggestion} ` : ''
  }Known routes: ${
    known.length
      ? known.map(routeName => `'${routeName}'`).join(', ')
      : '(none)'
  }`;
}

/**
 * Whether the event comes from an element inside `link` that matches the
 * selector, and so handles the event itself.
 */
function isInsideNested(
  event: JQuery.TriggeredEvent,
  link: Element,
  selector: string
): boolean {
  const nested = (event.target as Element).closest(selector);
  return nested !== null && nested !== link && link.contains(nested);
}

function isSpace(event: JQuery.TriggeredEvent): boolean {
  return event.key === ' ' || event.key === 'Spacebar';
}

/**
 * Whether the browser opens this click's link elsewhere (a new tab or
 * window, a download): a modifier key, or a button other than the primary
 * one. A click jQuery triggers has no button, and counts as primary.
 */
function opensElsewhere(event: JQuery.TriggeredEvent): boolean {
  return (
    event.ctrlKey === true ||
    event.metaKey === true ||
    event.shiftKey === true ||
    event.altKey === true ||
    (event.button ?? 0) !== 0
  );
}
