import type {IController} from '@controllers/types.js';
import type {
  EventMap,
  EventName,
  IEventbus,
  TEventbusRemover,
} from '@eventbus/types.js';
import type {TOperationData} from '@operation/types.js';
import type {IEngineServices} from '@/engine-services.ts';
import type {
  IFrameSubscriptionOptions,
  IParameterTarget,
  TFrameHandler,
} from '@/types.ts';

/**
 * Abstract base class for controllers providing standardized event listener management
 *
 * Benefits:
 * - Eliminates boilerplate event listener tracking code
 * - Automatic binding of event handlers to controller instance
 * - Handler arguments are type checked against the event's argument tuple
 * - Display-rate frame subscriptions ({@link BaseController.addFrameListener})
 *   and parameter targets ({@link BaseController.addParameterTarget})
 *   tracked and released like event listeners
 * - Centralized cleanup preventing memory leaks
 * - An attached-state guard, so a second attach never duplicates listeners
 *
 * It is exported from `eligius` and `eligius/runtime`, so host code can
 * write its own controllers and register them with
 * `new EligiusResourceImporter({controllers: {...}})` or
 * `createImporter({controllers: {...}})`. It is not a built-in controller
 * itself and cannot be named in a configuration.
 *
 * @example
 * ```typescript
 * class MyController extends BaseController<IMyOperationData> {
 *   name = 'MyController';
 *
 *   init(operationData: IMyOperationData): void {
 *     this.operationData = {...operationData};
 *   }
 *
 *   attach(eventbus: IEventbus): void {
 *     this.beginAttach(eventbus);
 *     this.addListener(eventbus, 'timeline-time', this.handleTime);
 *     // Handler automatically bound, cleanup tracked
 *   }
 *
 *   private handleTime(position: number): void {
 *     // 'this' context preserved
 *   }
 * }
 * ```
 */
export abstract class BaseController<T extends TOperationData>
  implements IController<T>
{
  // Public properties (required by IController)
  public operationData: T | null = null;
  public abstract name: string;

  // Protected state
  protected eventListeners: TEventbusRemover[] = [];
  /** True between {@link BaseController.beginAttach} and the next detach. */
  protected isAttached = false;

  /**
   * Register event listener with automatic binding and cleanup tracking
   *
   * @param eventbus - The eventbus to register with
   * @param eventName - Name of the event to listen for
   * @param handler - Event handler function (will be bound to this controller).
   * Its parameters must match the event's argument tuple.
   */
  protected addListener<E extends EventName>(
    eventbus: IEventbus,
    eventName: E,
    handler: (this: this, ...args: EventMap[E]) => void
  ): void {
    const boundHandler = handler.bind(this) as (...args: EventMap[E]) => void;
    const remover = eventbus.on(eventName, boundHandler);
    this.eventListeners.push(remover);
  }

  /**
   * Subscribe to the engine's display-rate frames with automatic binding and
   * cleanup tracking. The remover returned by `services.onFrame` joins the
   * event listeners, so {@link BaseController.detach}, and the detach that
   * {@link BaseController.beginAttach} runs when the controller is attached
   * again, remove the subscription.
   *
   * See `IEligiusEngine.onFrame` for when frames are delivered and what they
   * carry, including `frame.progress(actionName)`.
   *
   * @param services - The engine services passed to `attach`
   * @param handler - Called once per delivered frame, bound to this
   * controller. The frame object is reused, so copy the values you need to
   * keep.
   * @param options - Phase (`update`, `render`, `overlay`) and change
   * filter, passed to `services.onFrame`
   * @throws Error when the engine was destroyed or is not available yet, or
   * when there is no engine (linting), as `services.onFrame` does
   *
   * @example
   * ```typescript
   * class ScrubController extends BaseController<IScrubOperationData> {
   *   name = 'ScrubController';
   *
   *   init(operationData: IScrubOperationData): void {
   *     this.operationData = {...operationData};
   *   }
   *
   *   attach(eventbus: IEventbus, services: IEngineServices): void {
   *     this.beginAttach(eventbus);
   *     this.addFrameListener(services, this.draw, {onlyOnChange: true});
   *   }
   *
   *   private draw(frame: IFrameInfo): void {
   *     const progress = frame.progress('Intro') ?? 0;
   *     this.operationData?.selectedElement.css('opacity', progress);
   *   }
   * }
   * ```
   */
  protected addFrameListener(
    services: IEngineServices,
    handler: TFrameHandler,
    options?: IFrameSubscriptionOptions
  ): void {
    const boundHandler: TFrameHandler = handler.bind(this);
    const remover = services.onFrame(boundHandler, options);
    this.eventListeners.push(remover);
  }

  /**
   * Register an object as a parameter target of the engine's parameter
   * registry (see `IEngineServices.getParameterRegistry`), so the
   * `setParameter` and `animateParameter` operations can drive it by name.
   * The remover joins the event listeners, so {@link BaseController.detach},
   * and the detach that {@link BaseController.beginAttach} runs when the
   * controller is attached again, unregister the target.
   *
   * @param services - The engine services passed to `attach`
   * @param name - The name configuration uses to address the target; unique
   * per engine
   * @param target - The target; its `setParameter` is called synchronously,
   * during a frame for animated parameters
   * @throws Error when the name is already registered, when the target has
   * no `setParameter` method, or when the engine was destroyed or there is
   * no engine (linting)
   *
   * @example
   * ```typescript
   * class SceneController extends BaseController<ISceneOperationData> {
   *   name = 'SceneController';
   *
   *   init(operationData: ISceneOperationData): void {
   *     this.operationData = {...operationData};
   *   }
   *
   *   attach(eventbus: IEventbus, services: IEngineServices): void {
   *     this.beginAttach(eventbus);
   *     this.addParameterTarget(services, 'globe', {
   *       parameterNames: ['cameraDistance'],
   *       setParameter: (name, value) => {
   *         this.cameraDistance = value as number;
   *       },
   *     });
   *   }
   * }
   * ```
   */
  protected addParameterTarget(
    services: IEngineServices,
    name: string,
    target: IParameterTarget
  ): void {
    const remover = services.getParameterRegistry().register(name, target);
    this.eventListeners.push(remover);
  }

  /**
   * Call at the start of `attach`. When the controller is still attached, it
   * is detached first, so attaching twice replaces the previous attachment
   * instead of registering every listener (and any DOM it builds) twice.
   *
   * @param eventbus - The eventbus passed to `attach`
   */
  protected beginAttach(eventbus: IEventbus): void {
    if (this.isAttached) {
      this.detach(eventbus);
    }
    this.isAttached = true;
  }

  /**
   * Clean up all tracked event listeners
   * Prevents memory leaks by removing all registered handlers
   *
   * @param _eventbus - The eventbus (ignored, included for IController compatibility)
   */
  public detach(_eventbus: IEventbus): void {
    this.eventListeners.forEach(remover => remover());
    this.eventListeners = [];
    this.isAttached = false;
  }

  // Abstract methods (must be implemented by subclasses)
  public abstract init(operationData: T): void;
  public abstract attach(
    eventbus: IEventbus,
    services: IEngineServices
  ): Promise<any> | void;
}
