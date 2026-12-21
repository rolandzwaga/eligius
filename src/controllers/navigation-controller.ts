import {BaseController} from '@controllers/base-controller.ts';
import type {LabelController} from '@controllers/label-controller.ts';
import type {IEventbus} from '@eventbus/types.ts';
import $ from 'jquery';
import type {IEngineServices} from '@/engine-services.ts';

export interface INavigationControllerOperationData {
  /**
   * The element the menu is rendered in
   *
   * @dependency
   */
  selectedElement: JQuery;
}

const REPORT_SOURCE = 'NavigationController';
const CURRENT_CLASS = 'current-menu-item';

/**
 * Renders a menu of the engine's routes in the selected element: a
 * `ul > li > a` list, in route order, with one anchor per route that is not
 * configured with `menu: false`.
 *
 * Each anchor has the href `services.getRouteHref(name)`: `#/<route name>`,
 * or with `IEngineFactoryOptions.routeHistory` the hash prefix the URL uses
 * (`#!/<route name>` with the prefix `'#!/'`), so opening an anchor in a new
 * tab, or copying its link, gives a deep link. Its text is the route's
 * `label`, or else its name. A route with a `translationKey` gets its text
 * from an internal `LabelController` instead (created with
 * `services.createInstance('LabelController')`), which translates the key,
 * renders it again after a `language-change` and sanitises it.
 *
 * Activating an anchor (a primary-button click without Ctrl, Cmd, Shift or
 * Alt, which the browser also fires for Enter, or Space) prevents the
 * default and calls `services.navigateToRoute(name)`, so the engine
 * navigates with history `'push'`; with `routeHistory` that pushes the URL.
 * A click with a modifier key or another button is left to the browser (open
 * in a new tab or window). A navigation that throws is reported through the
 * eventbus's `reportError` (source `'NavigationController'`), or logged with
 * `console.error` when the eventbus has none.
 *
 * The anchor of the current route has `aria-current="page"` and the class
 * `current-menu-item`; no other anchor has either. The highlight shows
 * `services.getCurrentRoute()`: on attach and again on every
 * `timeline-route-change` eventbus event. The event is only a trigger, so a
 * stale event (a listener that ran first stopped or moved the engine) or one
 * from another engine on a shared eventbus never moves the highlight off the
 * engine's own route. When the current route is undefined or not in the
 * menu, no anchor is highlighted.
 *
 * The menu is read once, on attach. Detach removes it with its handlers and
 * detaches the label controllers.
 *
 * @example
 * ```json
 * {
 *   "systemName": "getControllerInstance",
 *   "operationData": {"systemName": "NavigationController"}
 * }
 * ```
 * followed by `addControllerToElement` with a `selectedElement` from
 * `selectElement`.
 */
export class NavigationController extends BaseController<INavigationControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`). The
   * menu comes from the engine's routes, so there are none.
   */
  static readonly configurationKeys =
    [] as const satisfies readonly (keyof INavigationControllerOperationData)[];

  name: string = 'NavigationController';
  private _eventbus: IEventbus | null = null;
  private _services: IEngineServices | null = null;
  private _menuElement: JQuery | null = null;
  /** The menu anchors by route name */
  private readonly _anchors = new Map<string, JQuery>();
  /** The highlighted anchor, if any */
  private _currentAnchor: JQuery | null = null;
  /** The label controllers of translated anchors, tracked before attach */
  private _labels: LabelController[] = [];

  init(operationData: INavigationControllerOperationData) {
    this.operationData = {...operationData};
  }

  /**
   * Renders the menu from `services.getRoutes()` with the hrefs of
   * `services.getRouteHref()`, highlights the anchor of
   * `services.getCurrentRoute()`, starts following `timeline-route-change`
   * and attaches a `LabelController` to every anchor whose route has a
   * `translationKey`. Does nothing without a selected element.
   *
   * @param eventbus - The engine's eventbus: route changes, translations and
   * navigation errors
   * @param services - The engine's services: the routes, their hrefs, the
   * current route, the label controllers and the navigation
   * @throws whatever `services.getRoutes()`, `services.getRouteHref()` or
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

    const menuRoutes = services
      .getRoutes()
      .filter(route => route.menu !== false);
    const ul = $('<ul/>');
    for (const route of menuRoutes) {
      const anchor = this._createAnchor(
        route.name,
        route.label,
        services.getRouteHref(route.name)
      );
      this._anchors.set(route.name, anchor);
      ul.append($('<li/>').append(anchor));
    }
    container.append(ul);
    this._menuElement = ul;

    this._highlight(services.getCurrentRoute()?.name);
    this.addListener(eventbus, 'timeline-route-change', this._onRouteChange);

    for (const route of menuRoutes) {
      if (route.translationKey !== undefined) {
        this._addLabel(
          this._anchors.get(route.name)!,
          route.translationKey,
          eventbus,
          services
        );
      }
    }
  }

  /**
   * Removes the menu and its handlers, stops following route changes and
   * detaches the label controllers. Safe to call more than once and after an
   * attach that failed partway: every step runs, and the first error is
   * rethrown.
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

    // Removing the menu also unbinds its jQuery click and keydown handlers
    this._menuElement?.remove();
    this._menuElement = null;
    this._anchors.clear();
    this._currentAnchor = null;
    this._eventbus = null;
    this._services = null;

    if (errors.length) {
      throw errors[0];
    }
  }

  /**
   * Creates the anchor for one route. The href and label are only ever set as
   * an attribute value and as text, never parsed as HTML. The fragment href
   * gives the anchor link semantics (focusable, activated by Enter) and is
   * the route's deep link; the handlers prevent the navigation itself, except
   * for a click the browser opens elsewhere (modifier key, other button).
   */
  private _createAnchor(
    name: string,
    label: string | undefined,
    href: string
  ): JQuery {
    const anchor = $('<a/>')
      .attr('href', href)
      .text(label ?? name);
    anchor.on('click', (event: JQuery.TriggeredEvent) => {
      if (opensElsewhere(event)) {
        // New tab or window: the browser opens the href, a deep link
        return;
      }
      event.preventDefault();
      this._navigate(name);
    });
    anchor.on('keydown', (event: JQuery.TriggeredEvent) => {
      if (event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault();
        this._navigate(name);
      }
    });
    return anchor;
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
   * Moves the highlight to the anchor of the named route, or removes it when
   * the route is undefined or not in the menu.
   */
  private _highlight(routeName: string | undefined) {
    this._currentAnchor?.removeClass(CURRENT_CLASS).removeAttr('aria-current');
    const anchor =
      routeName === undefined ? undefined : this._anchors.get(routeName);
    this._currentAnchor = anchor ?? null;
    anchor?.addClass(CURRENT_CLASS).attr('aria-current', 'page');
  }

  /**
   * Renders the anchor's text through a new `LabelController`. It is tracked
   * before its attach, so detach also releases one whose attach failed.
   */
  private _addLabel(
    anchor: JQuery,
    translationKey: string,
    eventbus: IEventbus,
    services: IEngineServices
  ) {
    const label = services.createInstance<LabelController>('LabelController');
    label.init({selectedElement: anchor, translationKey});
    this._labels.push(label);
    label.attach(eventbus);
  }

  private _navigate(name: string) {
    const services = this._services;
    if (!services) {
      return;
    }
    try {
      services.navigateToRoute(name);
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
