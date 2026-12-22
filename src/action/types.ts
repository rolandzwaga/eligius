import type {IResolvedOperation} from '@configuration/types.ts';
import type {TOperationData} from '@operation/types.ts';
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
}
