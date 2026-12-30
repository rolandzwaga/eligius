import type {IAction} from '@action/types.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/index.ts';
import type {IEngineServices} from '@/engine-services.ts';

export type TOperationData = Record<string, any>;

export type TOperationResult<T = TOperationData> = Promise<T> | T;

export interface IOperationScope {
  /**
   * When inside a loop, this is the current iteration of said loop
   */
  loopIndex?: number;
  /**
   * The number of iterations for the current loop
   */
  loopLength?: number;
  /**
   * The start index of the loop within the total number of operations
   */
  loopStartIndex?: number;
  /**
   * The end index of the loop within the total number of operations
   */
  loopEndIndex?: number;
  /**
   * Set this index to change the current item in the main operations loop
   */
  newIndex?: number;
  /**
   * The current index with in the main operations loop
   */
  currentIndex: number;
  /**
   * The eventbus instance shared amongst actions and operations
   */
  eventbus: IEventbus;
  /**
   * The services of the engine this operation runs in: looks up actions,
   * registered imports and classes, and the engine root
   */
  services: IEngineServices;
  /**
   * The list of operations that is currently being executed
   */
  operations: IResolvedOperation[];
  /**
   * The action whose operations are running. Scopes pushed for `when` and
   * `forEach` blocks report the same action. Undefined when an operation
   * runs outside an action, such as through `applyOperation` with
   * `createDefaultScope`. For a timeline action it is an `ITimelineAction`,
   * which carries `duration`, `active` and `runId`.
   */
  action?: IAction;
  /**
   * The outermost action of this execution: the action that the engine, an
   * event or a controller started. When `startAction` or `endAction` runs
   * another action, that action's scopes report the caller's `rootAction`.
   * Otherwise it is the same as {@link action}. Scopes pushed for `when`
   * and `forEach` blocks report the same value. Undefined when
   * {@link action} is.
   */
  rootAction?: IAction;
  /**
   * True when the engine itself started the outermost run of this
   * execution: a timeline action it dispatches (playback, a seek, a deep
   * link), an init action at init or destroy, or an event action on an event
   * the engine broadcasts during playback (`timeline-complete`,
   * `timeline-route-change`, ...). False when user input or host code
   * started it (a `DOMEventListenerController`, a `KeyboardController`, a
   * direct `action.start()`). `startAction` and `endAction` pass it on
   * to the action they run, and scopes pushed for `when` and `forEach`
   * blocks report the same value. `navigateToRoute` replaces the current
   * history entry when it is true and pushes one otherwise. Every scope an
   * action creates sets it; a hand-built scope may leave it out, which reads
   * as false.
   */
  readonly automatic?: boolean;
  /**
   * True when the outermost run of this execution was started by a seek: the
   * engine starts and ends the timeline actions that the new position asks
   * for, for example while the viewer drags a scrubber. False for playback, a
   * navigation to a route, a timeline change and user input. `startAction`
   * and `endAction` pass it on, and scopes pushed for `when` and `forEach`
   * blocks report the same value. For operations that act on the viewer
   * rather than on the page, such as `setFocus`: a seek must not take the
   * focus from the control that caused it. A hand-built scope may leave it
   * out, which reads as false.
   */
  readonly bySeek?: boolean;
  /**
   * The run of a timeline action these operations belong to: the action's
   * `runId` at the moment `start()` or `end()` was called. It can differ from
   * the action's current `runId` when this run's operations were queued or
   * are still awaiting something while the action ended and started again
   * (a scrub, a loop wrap). Scopes pushed for `when` and `forEach` blocks
   * report the same value. Undefined outside a timeline action.
   */
  runId?: number;
  /**
   * The result of the last when evaluation, if any
   */
  whenEvaluation?: boolean;
  /**
   *
   */
  owner?: any;
  /**
   *
   */
  currentItem?: any;
  /**
   *
   */
  parent?: IOperationScope;

  /**
   *
   */
  variables?: Record<string, unknown>;
}

export type TOperation<T extends TOperationData = TOperationData, RT = T> = (
  this: IOperationScope,
  operationData: T
) => TOperationResult<RT>;

export type ExtractOperationData<T extends TOperation<TOperationData>> =
  T extends TOperation<infer K> ? K : never;
export type ExtractReturnedOperationData<
  T extends TOperation<TOperationData, TOperationData>,
> =
  T extends TOperation<any, infer K>
    ? unknown extends K
      ? ExtractOperationData<T>
      : K
    : never;
