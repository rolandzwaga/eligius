import type {IResolvedOperation} from '@configuration/types.ts';
import type {IOperationScope, TOperationData} from '@operation/types.ts';
import type {IStrictDuration} from '../types.ts';

/**
 * Who started a run of an action's operations. The operation scopes of the
 * run report both fields (`IOperationScope.rootAction` and
 * `IOperationScope.automatic`).
 *
 * Without a run context, the action is its own root and the run is automatic
 * only for a `TimelineAction` (the engine dispatches it); every other action
 * run without a context is taken as started by user input (a
 * `DOMEventListenerController`, a `KeyboardController`, host code).
 *
 * @example
 * ```ts
 * // what the eventbus listener does for an event action on timeline-complete
 * await action.start({eventArgs: []}, {rootAction: action, automatic: true});
 * ```
 */
export interface IActionRunContext {
  /**
   * The outermost action of the run: the action that the engine, an event or
   * a controller started. `startAction` and `endAction` pass the caller's
   * root action on, so the operations of a lookup action know who started
   * the chain.
   */
  rootAction: IAction;
  /**
   * True when the engine itself started the outermost run: a timeline action
   * it dispatches, an init action at init or destroy, or an event action on
   * an event the engine broadcasts during playback (`timeline-complete`,
   * `timeline-route-change`, ...). `navigateToRoute` replaces the current
   * history entry in such a run and pushes one otherwise.
   */
  automatic: boolean;
  /**
   * True when a seek starts or ends the outermost action of the run, because
   * the position it lands on is inside or outside that action. Not set for
   * playback, a navigation to a route or a timeline change. `setFocus` leaves
   * the focus where it is in such a run.
   */
  bySeek?: boolean;
  /**
   * The scope of the `startAction` or `endAction` that starts the run.
   * An `IOperationObserver` is told about it, and the run stops when the run
   * of its caller is abandoned; the operations of the run do not see it.
   */
  caller?: IOperationScope;
}

export interface IAction {
  id: string;
  name: string;
  startOperations: IResolvedOperation[];
  /**
   * @param initOperationData - Operation data the first start operation receives
   * @param context - Who started this run, see {@link IActionRunContext}.
   * Defaults to this action as the root, automatic only for a timeline
   * action.
   */
  start(
    initOperationData?: TOperationData,
    context?: IActionRunContext
  ): Promise<TOperationData>;
  /**
   * Stops start operations that are still running: no operation runs after
   * the one they wait for. `EligiusEngine.destroy()` calls it, so that it does
   * not wait for them; without it, it does.
   */
  abandonStart?(): void;
}

export interface IEndableAction extends IAction {
  endOperations: IResolvedOperation[];
  /**
   * @param initOperationData - Operation data the first end operation receives
   * @param context - Who started this run, see {@link IActionRunContext}.
   * Defaults to this action as the root, automatic only for a timeline
   * action.
   */
  end(
    initOperationData?: TOperationData,
    context?: IActionRunContext
  ): Promise<TOperationData>;
}

export interface ITimelineAction extends IEndableAction {
  get active(): boolean;
  /**
   * Whether start or end operations of this action are still running. When a
   * forward jump skips an action that has end operations, the engine starts
   * later actions right away if this is `false` after `end()`; otherwise
   * (also when it is not implemented) they wait for the promise `end()`
   * returned.
   */
  readonly running?: boolean;
  duration: IStrictDuration;
  /**
   * Counts the runs of this action: 0 before the first start, incremented
   * synchronously in `start()` the moment `active` becomes true. An action
   * that is ended and restarted within one tick (a loop wrap, two seeks)
   * therefore has a new `runId` before any display frame runs, so anything
   * keyed on a run (such as a parameter binding) can tell the runs apart.
   */
  readonly runId: number;
  /**
   * The URI of the timeline the action belongs to, set by the configuration
   * resolver. Parameter bindings made by the action are tied to this
   * timeline, so they never write while another timeline is current.
   * Undefined for an action that was not created by the resolver; a binding
   * then records the timeline that is current when it is made.
   */
  readonly timelineUri?: string;
  /**
   * Calls `cleanup` once, synchronously, the moment run `runId` ends: inside
   * `end()`, right after `active` becomes false and before the end
   * operations. So it has run when `end()` returns, also when the end
   * operations are asynchronous or wait for start operations that are still
   * running, and the end operations see what it restored.
   *
   * When that run is already over (`runId` is not the current {@link runId},
   * or the action is not active), `cleanup` runs at once. A start operation
   * that waited for something can therefore register with the `runId` of its
   * scope without checking whether its run was ended in the meantime.
   *
   * The cleanups of a run are called in reverse registration order. One that
   * throws is logged with `console.error` and the others still run; nothing
   * is thrown into the caller of `end()` or of this method.
   *
   * @param runId - The run the cleanup belongs to: `runId` of the operation
   * scope, or {@link runId} read while the action was active
   * @param cleanup - Undoes what the run set up. It must not rely on the end
   * operations having run
   * @returns A function that removes the cleanup when it has not run yet,
   * and does nothing otherwise
   *
   * @example
   * ```ts
   * // in a start operation of a timeline action
   * const subscription = source.subscribe(update);
   * action.addRunCleanup(this.runId, () => subscription.unsubscribe());
   * ```
   */
  addRunCleanup(runId: number, cleanup: () => void): () => void;
}
