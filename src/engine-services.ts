import type {IAction} from '@action/types.ts';
import type {IResolvedRoute} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {unknownMessage} from '@messages/message-declarations.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import {ParameterRegistry} from '@util/parameter-registry.ts';
import type {IMessageObserver, IOperationObserver} from './devtools-types.ts';
import type {
  IEligiusEngine,
  IFrameSubscriptionOptions,
  INavigateOptions,
  IParameterRegistry,
  ISendMessageOptions,
  ISimpleResourceImporter,
  TFrameHandler,
} from './types.ts';

/**
 * Engine internals that actions, operations and controllers look up by name.
 *
 * Every engine has its own services object. Operations reach it as
 * `this.services` (see `IOperationScope`), controllers receive it in
 * `attach(eventbus, services)`. Because it belongs to one engine, a lookup
 * always answers for that engine, also when several engines share an
 * eventbus.
 */
export interface IEngineServices {
  /**
   * Watches every operation of this engine while it is set; for developer
   * tools, see {@link IOperationObserver}. Without one, operations run at full
   * speed. It is removed when the engine is destroyed.
   */
  operationObserver?: IOperationObserver;
  /**
   * Watches the messages to and from other presentations while it is set; for
   * developer tools, see {@link IMessageObserver}. It is removed when the
   * engine is destroyed.
   */
  messageObserver?: IMessageObserver;
  /**
   * Returns the configured action (from `actions` or `eventActions`) with
   * this name.
   *
   * @param systemName - The action name
   * @returns The action
   * @throws Error for an unknown name, with a "did you mean" hint
   */
  getAction(systemName: string): IAction;
  /**
   * Returns what the resource importer provides under this name: a custom
   * function, registered JSON or template, or any built-in export.
   *
   * @param systemName - The registered name
   * @returns The registered entry; registered JSON may be `0`, `''` or `false`
   * @throws Error when nothing is registered under the name (the importer's
   * "did you mean" hint is kept)
   */
  getImport(systemName: string): unknown;
  /**
   * Creates a new instance of the class the resource importer provides under
   * this name (a controller, for example), constructed with the engine's
   * eventbus.
   *
   * @param systemName - The registered class name
   * @returns The new instance
   * @throws Error when nothing is registered under the name, or when it is not
   * a class
   */
  createInstance<T = unknown>(systemName: string): T;
  /**
   * Returns the engine's root element (its container selector). From
   * `engine.init()` until `engine.destroy()` this is the same jQuery instance.
   *
   * @returns The engine root
   */
  getEngineRoot(): JQuery<HTMLElement>;
  /**
   * Subscribes to the engine's display frames; see
   * {@link IEligiusEngine.onFrame} for when frames are delivered and what they
   * carry. Subscriptions still in place when the engine is destroyed are
   * removed then.
   *
   * @param handler - Called synchronously once per delivered frame; the frame
   * object is reused, so copy the values you need to keep
   * @param options - Phase (`update`, `render`, `overlay`) and change filter
   * @returns A function that removes the handler; calling it again does nothing
   * @throws Error when the engine was destroyed or is not available yet, or
   * when there is no engine (linting)
   *
   * @example
   * ```ts
   * attach(eventbus: IEventbus, services: IEngineServices) {
   *   this.off = services.onFrame(frame => this.draw(frame.position));
   * }
   * ```
   */
  onFrame(
    handler: TFrameHandler,
    options?: IFrameSubscriptionOptions
  ): () => void;
  /**
   * Requests one frame for the engine's frame subscribers, for example after
   * a resize cleared a canvas while the timeline is paused; see
   * {@link IEligiusEngine.requestFrame}. While the timeline plays, the next
   * frame comes anyway as a plain `frame`, delivered to `onlyOnChange`
   * subscribers also at an unchanged position.
   *
   * @throws Error when the engine was destroyed or is not available yet, or
   * when there is no engine (linting)
   */
  requestFrame(): void;
  /**
   * Returns the engine's parameter registry: the parameter targets that
   * controllers and host code registered, and the animated parameter bindings
   * of the `animateParameter` operation. Every engine has its own registry,
   * created on the first call; later calls return the same one. Its frame
   * subscription goes through {@link onFrame}, so it ends when the engine is
   * destroyed, and so do its targets and bindings.
   *
   * @returns The registry of this engine
   * @throws Error when the engine was destroyed, or when there is no engine
   * (linting)
   *
   * @example
   * ```ts
   * attach(eventbus: IEventbus, services: IEngineServices) {
   *   this.unregister = services.getParameterRegistry().register('globe', {
   *     parameterNames: ['cameraDistance'],
   *     setParameter: (name, value) => this.scene.set(name, value),
   *   });
   * }
   * ```
   */
  getParameterRegistry(): IParameterRegistry;
  /**
   * Returns the engine's resolved routes, in configuration order; see
   * {@link IEligiusEngine.routes}.
   *
   * @returns The routes, empty when the configuration has none
   * @throws Error when the engine was destroyed or is not available yet, or
   * when there is no engine (linting)
   */
  getRoutes(): readonly IResolvedRoute[];
  /**
   * Returns the engine's current route at this moment; see
   * {@link IEligiusEngine.currentRoute}. To follow later changes, listen to
   * the `timeline-route-change` eventbus event and call this again: the
   * route name in the event can be stale (a listener that ran first stopped
   * or moved the engine), and on an eventbus that several engines share it
   * can come from another engine.
   *
   * @returns The current route (one of {@link getRoutes}), or `undefined`
   * before the first route of the current timeline, on a timeline without
   * routes, and before `init()` has committed a position
   * @throws Error when the engine was destroyed or is not available yet, or
   * when there is no engine (linting)
   *
   * @example
   * ```ts
   * attach(eventbus: IEventbus, services: IEngineServices) {
   *   const update = () => this.highlight(services.getCurrentRoute()?.name);
   *   update();
   *   this.addListener(eventbus, 'timeline-route-change', update);
   * }
   * ```
   */
  getCurrentRoute(): IResolvedRoute | undefined;
  /**
   * Returns the URL hash of the named route, for the `href` of a link to it:
   * the hash prefix of the engine's URL integration
   * (`IRouteHistoryOptions.prefix` when `EngineFactory` was given
   * `routeHistory`, `'#/'` otherwise) followed by the name. Opening that link
   * in a new tab, or copying it, gives a deep link to the route.
   *
   * @param name - The route name, from `routes[].name` in the configuration
   * @returns The hash, for example `'#/chapter-2'`, or `'#!/chapter-2'` with
   * the prefix `'#!/'`
   * @throws Error for an unknown route name, with a "did you mean" hint and
   * the known names; when the engine was destroyed or is not available yet,
   * or when there is no engine (linting)
   *
   * @example
   * ```ts
   * const anchor = $('<a/>').attr('href', services.getRouteHref('chapter-2'));
   * ```
   */
  getRouteHref(name: string): string;
  /**
   * Starts {@link IEligiusEngine.navigate} to the named route and returns at
   * once, without the navigation's promise: an init action that awaited it
   * would wait for the transport queue it runs in, and never finish. A
   * rejected navigation (a blocked autoplay, for example) is logged with
   * `console.error` and broadcast on the engine's eventbus as
   * `engine-command-error` (`['navigate', error]`).
   *
   * @param name - The route name, from `routes[].name` in the configuration
   * @param options - The history mode the route change reports (defaults to
   * `'push'`), and `play` to play from the route whatever the play state is
   * @throws Error synchronously for an unknown route name, with a "did you
   * mean" hint and the known names; when the engine was destroyed or is not
   * available yet, or when there is no engine (linting)
   *
   * @example
   * ```ts
   * attach(eventbus: IEventbus, services: IEngineServices) {
   *   this.addListener(this.button, 'click', () =>
   *     services.navigateToRoute('chapter-2')
   *   );
   * }
   * ```
   */
  navigateToRoute(name: string, options?: INavigateOptions): void;
  /**
   * Returns the engine's position at this moment, in seconds; see
   * {@link IEligiusEngine.position}. Use it to draw the first picture without
   * waiting for a frame. In a frame handler, use the position of the frame:
   * it is continuous between two updates of the position source, and this one
   * is not.
   *
   * @returns The position; 0 while no timeline is active (before `init()`)
   * @throws Error when the engine was destroyed or is not available yet, or
   * when there is no engine (linting)
   *
   * @example
   * ```ts
   * attach(eventbus: IEventbus, services: IEngineServices) {
   *   this.draw(services.getPosition());
   *   this.addFrameListener(services, frame => this.draw(frame.position));
   * }
   * ```
   */
  getPosition(): number;
  /**
   * Registers a function that releases what belongs to this engine and has no
   * `detach` of its own, such as a registry kept per services object. It is
   * called once, when these services are disposed: after the engine was
   * destroyed, or when creating the engine failed. The callbacks run in
   * registration order; one that throws is logged with `console.error` and
   * the others still run. Every lookup on the services already throws by then,
   * so keep what the callback needs; removers returned earlier (by
   * {@link onFrame}, for example) can still be called.
   *
   * @param callback - Called once, synchronously, without arguments
   * @returns A function that removes the callback when it has not run yet;
   * calling it again does nothing
   * @throws Error when the engine was destroyed, or when there is no engine
   * (linting)
   *
   * @example
   * ```ts
   * const registries = new WeakMap<IEngineServices, SceneRegistry>();
   *
   * function getSceneRegistry(services: IEngineServices): SceneRegistry {
   *   let registry = registries.get(services);
   *   if (!registry) {
   *     const created = new SceneRegistry();
   *     services.onDispose(() => created.dispose());
   *     registries.set(services, created);
   *     registry = created;
   *   }
   *   return registry;
   * }
   * ```
   */
  onDispose(callback: () => void): () => void;
  /**
   * Whether this engine has to do without motion: the `motion` option of
   * `EngineFactory` says so, or with `motion: 'system'` the visitor's own
   * setting does. Ask at the moment something is about to move, because the
   * visitor can change the setting while the page is open. Controllers,
   * renderers and custom operations that move something should follow it. It
   * is about what moves, grows, turns or scrolls; a fade is fine.
   *
   * @returns True to leave out motion. Unlike the lookups it never throws:
   * without an engine, and after it was destroyed, the answer is `false`
   *
   * @example
   * ```ts
   * draw({position}: IFrameInfo) {
   *   this.globe.rotation = this.services.prefersReducedMotion() ? 0 : position / 10;
   * }
   * ```
   */
  prefersReducedMotion(): boolean;
  /**
   * Sends a message to the other presentations on the channel, see
   * `IEngineConfiguration.messages`. The `sendMessage` operation, controllers
   * and custom operations use it. This engine does not get the message.
   *
   * @param name - The name of a declared message
   * @param args - The arguments. Defaults to none
   * @param options - Whether a seek sends it; an operation passes `bySeek` of
   * its scope
   * @throws Error when the message is not declared, when the arguments do not
   * fit the declaration, or when the engine is destroyed
   *
   * @example
   * ```ts
   * this.services.sendMessage('vote', ['A']);
   * ```
   */
  sendMessage(
    name: string,
    args?: readonly unknown[],
    options?: ISendMessageOptions
  ): void;
}

/** Sends the messages of {@link EngineServices}, a `MessageAdapter` */
interface IMessageSender {
  send(
    name: string,
    args: readonly unknown[],
    options?: ISendMessageOptions
  ): void;
}

/**
 * The parts of the engine that {@link EngineServices} delegates to.
 */
type TServicesEngine = Pick<
  IEligiusEngine,
  | 'engineRoot'
  | 'onFrame'
  | 'requestFrame'
  | 'position'
  | 'currentTimelineUri'
  | 'routes'
  | 'currentRoute'
  | 'navigate'
>;

/**
 * The services of one engine, created by `EngineFactory.createEngine`.
 *
 * The configuration resolver hands it to every action it creates, before the
 * action lookup and the engine exist; the factory supplies both once they do
 * ({@link setActions}, {@link setEngine}). After {@link dispose} every lookup
 * throws, so a destroyed engine's actions cannot reach its resources.
 */
export class EngineServices implements IEngineServices {
  operationObserver: IOperationObserver | undefined = undefined;
  messageObserver: IMessageObserver | undefined = undefined;
  private _actions: Record<string, IAction> | undefined;
  private _engine: TServicesEngine | undefined;
  /**
   * The engine removers of the frame subscriptions made through these
   * services that are still in place; {@link dispose} runs them.
   */
  private readonly _frameRemovers = new Set<() => void>();
  /**
   * The registrations of {@link onDispose}; objects, so that a function
   * registered twice has two.
   */
  private readonly _disposeCallbacks = new Set<{callback: () => void}>();
  private _parameterRegistry: ParameterRegistry | undefined;
  /** The `RouteHistoryAdapter` default, also without one */
  private _routeHashPrefix = '#/';
  private _isMotionReduced = () => false;
  private _messageSender: IMessageSender | undefined;
  private _disposed = false;

  /**
   * @param importer - Provides the registered functions, classes and data
   * @param eventbus - The engine's eventbus, passed to created instances
   */
  constructor(
    private readonly importer: ISimpleResourceImporter,
    private readonly eventbus: IEventbus
  ) {}

  /**
   * Supplies the resolved actions that {@link getAction} looks up.
   *
   * @param actions - The action lookup, by name
   */
  setActions(actions: Record<string, IAction>): void {
    this._actions = actions;
  }

  /**
   * Supplies the engine whose root {@link getEngineRoot} and position
   * {@link getPosition} return, whose frames {@link onFrame} and
   * {@link requestFrame} reach, and whose current timeline the parameter
   * registry records for its bindings.
   *
   * @param engine - The engine these services belong to
   */
  setEngine(engine: TServicesEngine): void {
    this._engine = engine;
  }

  /**
   * Sets the hash prefix {@link getRouteHref} puts before a route name; the
   * factory passes the prefix of the engine's `RouteHistoryAdapter`. Without
   * a call it is `'#/'`.
   *
   * @param prefix - The hash prefix, for example `'#!/'`
   */
  setRouteHashPrefix(prefix: string): void {
    this._routeHashPrefix = prefix;
  }

  /**
   * Sets what {@link prefersReducedMotion} answers with; without a call it is
   * `false`.
   *
   * @param isMotionReduced - Asked at every call
   */
  setMotionPreference(isMotionReduced: () => boolean): void {
    this._isMotionReduced = isMotionReduced;
  }

  /**
   * Sets what {@link sendMessage} sends with. Without a call the configuration
   * has no messages.
   *
   * @param sender - The engine's `MessageAdapter`
   */
  setMessageSender(sender: IMessageSender): void {
    this._messageSender = sender;
  }

  /**
   * Runs the {@link onDispose} callbacks, disposes the parameter registry
   * (its targets and bindings are dropped without writing), removes the frame
   * subscriptions still in place and releases the actions and the engine.
   * Every lookup throws from the first callback on.
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    this.operationObserver = undefined;
    this.messageObserver = undefined;
    this._runDisposeCallbacks();
    this._parameterRegistry?.dispose();
    this._parameterRegistry = undefined;
    this._actions = undefined;
    this._engine = undefined;
    const removers = [...this._frameRemovers];
    this._frameRemovers.clear();
    for (const remove of removers) {
      remove();
    }
  }

  getAction(systemName: string): IAction {
    const actions = this._require(this._actions, 'the actions are');
    if (Object.hasOwn(actions, systemName)) {
      return actions[systemName];
    }
    throw new Error(unknownActionMessage(systemName, Object.keys(actions)));
  }

  getImport(systemName: string): unknown {
    this._assertLive();
    return importSystemEntry(this.importer, systemName);
  }

  createInstance<T = unknown>(systemName: string): T {
    const ctor = this.getImport(systemName) as new (eventbus: IEventbus) => T;
    return new ctor(this.eventbus);
  }

  getEngineRoot(): JQuery<HTMLElement> {
    return this._require(this._engine, 'the engine is').engineRoot;
  }

  onFrame(
    handler: TFrameHandler,
    options?: IFrameSubscriptionOptions
  ): () => void {
    const engine = this._require(this._engine, 'the engine is');
    const remove = engine.onFrame(handler, options);
    this._frameRemovers.add(remove);
    return () => {
      // after dispose() the set is empty, so this does nothing
      if (this._frameRemovers.delete(remove)) {
        remove();
      }
    };
  }

  requestFrame(): void {
    this._require(this._engine, 'the engine is').requestFrame();
  }

  getParameterRegistry(): IParameterRegistry {
    this._assertLive();
    this._parameterRegistry ??= new ParameterRegistry({
      onFrame: (handler, options) => this.onFrame(handler, options),
      requestFrame: () => this.requestFrame(),
      getTimelineUri: () =>
        this._require(this._engine, 'the engine is').currentTimelineUri,
    });
    return this._parameterRegistry;
  }

  getRoutes(): readonly IResolvedRoute[] {
    return this._require(this._engine, 'the engine is').routes;
  }

  getCurrentRoute(): IResolvedRoute | undefined {
    return this._require(this._engine, 'the engine is').currentRoute;
  }

  getRouteHref(name: string): string {
    const {routes} = this._require(this._engine, 'the engine is');
    if (!routes.some(route => route.name === name)) {
      throw new Error(unknownRouteMessage('getRouteHref', name, routes));
    }
    return this._routeHashPrefix + name;
  }

  navigateToRoute(name: string, options?: INavigateOptions): void {
    const engine = this._require(this._engine, 'the engine is');
    const {routes} = engine;
    if (!routes.some(route => route.name === name)) {
      throw new Error(unknownRouteMessage('navigateToRoute', name, routes));
    }
    // never returned: an init action awaiting it would deadlock the queue
    void engine.navigate(name, options).catch(error => {
      console.error(
        `[EngineServices] navigateToRoute('${name}'): engine.navigate() failed`,
        error
      );
      this.eventbus.broadcast('engine-command-error', ['navigate', error]);
    });
  }

  getPosition(): number {
    return this._require(this._engine, 'the engine is').position;
  }

  onDispose(callback: () => void): () => void {
    this._assertLive();
    const registration = {callback};
    this._disposeCallbacks.add(registration);
    return () => {
      this._disposeCallbacks.delete(registration);
    };
  }

  prefersReducedMotion(): boolean {
    return !this._disposed && this._isMotionReduced();
  }

  sendMessage(
    name: string,
    args: readonly unknown[] = [],
    options?: ISendMessageOptions
  ): void {
    this._assertLive();
    if (this._messageSender === undefined) {
      throw new Error(unknownMessage(name, undefined));
    }
    this._messageSender.send(name, args, options);
  }

  private _runDisposeCallbacks(): void {
    // the live set, so a callback that an earlier one removed is skipped;
    // none can be added, because onDispose() throws by now
    for (const {callback} of this._disposeCallbacks) {
      try {
        callback();
      } catch (error) {
        console.error('[EngineServices] an onDispose callback failed', error);
      }
    }
    this._disposeCallbacks.clear();
  }

  private _assertLive(): void {
    if (this._disposed) {
      throw new Error('EngineServices: the engine was destroyed');
    }
  }

  private _require<T>(value: T | undefined, what: string): T {
    this._assertLive();
    if (value === undefined) {
      throw new Error(
        `EngineServices: ${what} not available yet; EngineFactory supplies it once the engine is created`
      );
    }
    return value;
  }
}

/**
 * Creates services for a context that has no engine, such as linting or a
 * scope made by `createDefaultScope`. Every lookup throws an error naming
 * that context; `prefersReducedMotion` answers `false`.
 *
 * @param context - Who created the services, for the error message
 * @returns Services whose every lookup throws
 */
export function createUnavailableServices(context: string): IEngineServices {
  const unavailable = (): never => {
    throw new Error(
      `${context}: engine services are not available here (no engine)`
    );
  };
  return {
    getAction: unavailable,
    getImport: unavailable,
    createInstance: unavailable,
    getEngineRoot: unavailable,
    onFrame: unavailable,
    requestFrame: unavailable,
    getParameterRegistry: unavailable,
    getRoutes: unavailable,
    getCurrentRoute: unavailable,
    getRouteHref: unavailable,
    navigateToRoute: unavailable,
    getPosition: unavailable,
    onDispose: unavailable,
    prefersReducedMotion: () => false,
    sendMessage: unavailable,
  };
}

/**
 * Returns the entry the importer provides under `systemName`.
 *
 * @param importer - The resource importer
 * @param systemName - The registered name
 * @returns The entry; registered JSON and templates may be `0`, `''` or `false`
 * @throws Error when the importer throws or provides nothing under the name
 */
export function importSystemEntry(
  importer: ISimpleResourceImporter,
  systemName: string
): any {
  const module = importer.import(systemName);
  const entry = module?.[systemName];
  if (entry === undefined) {
    throw new Error(
      `Failed to import '${systemName}': module does not export '${systemName}'`
    );
  }
  return entry;
}

function unknownActionMessage(name: string, knownNames: string[]): string {
  const suggestion = formatDidYouMean(findClosestNames(name, knownNames));
  return `Unknown action '${name}'. ${
    suggestion || 'Check the action name in the configuration.'
  }`;
}

function unknownRouteMessage(
  method: 'getRouteHref' | 'navigateToRoute',
  name: string,
  routes: readonly IResolvedRoute[]
): string {
  const known = routes.map(route => route.name);
  const suggestion = formatDidYouMean(findClosestNames(name, known));
  return `EngineServices.${method}('${name}'): unknown route. ${
    suggestion ? `${suggestion} ` : ''
  }Known routes: ${
    known.length
      ? known.map(routeName => `'${routeName}'`).join(', ')
      : '(none)'
  }`;
}
