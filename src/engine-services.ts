import type {IAction} from '@action/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import {ParameterRegistry} from '@util/parameter-registry.ts';
import type {
  IEligiusEngine,
  IFrameSubscriptionOptions,
  IParameterRegistry,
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
}

/**
 * The parts of the engine that {@link EngineServices} delegates to.
 */
type TServicesEngine = Pick<
  IEligiusEngine,
  'engineRoot' | 'onFrame' | 'requestFrame' | 'currentTimelineUri'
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
  private _actions: Record<string, IAction> | undefined;
  private _engine: TServicesEngine | undefined;
  /**
   * The engine removers of the frame subscriptions made through these
   * services that are still in place; {@link dispose} runs them.
   */
  private readonly _frameRemovers = new Set<() => void>();
  private _parameterRegistry: ParameterRegistry | undefined;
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
   * Supplies the engine whose root {@link getEngineRoot} returns, whose
   * frames {@link onFrame} and {@link requestFrame} reach, and whose current
   * timeline the parameter registry records for its bindings.
   *
   * @param engine - The engine these services belong to
   */
  setEngine(engine: TServicesEngine): void {
    this._engine = engine;
  }

  /**
   * Disposes the parameter registry (its targets and bindings are dropped
   * without writing), removes the frame subscriptions still in place and
   * releases the actions and the engine. Every lookup throws afterwards.
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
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
 * that context.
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
