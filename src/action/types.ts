import type {IResolvedOperation} from '@configuration/types.ts';
import type {TOperationData} from '@operation/types.ts';
import type {IStrictDuration} from '../types.ts';

export interface IAction {
  id: string;
  name: string;
  startOperations: IResolvedOperation[];
  start(initOperationData?: TOperationData): Promise<TOperationData>;
}

export interface IEndableAction extends IAction {
  endOperations: IResolvedOperation[];
  end(initOperationData?: TOperationData): Promise<TOperationData>;
}

export interface ITimelineAction extends IEndableAction {
  get active(): boolean;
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
