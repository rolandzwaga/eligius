import type {IAction, ITimelineAction} from '@action/types.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';
import type {TEasingName} from '@util/easing.ts';

export interface IAnimateParameterOperationData {
  /**
   * The name the parameter target was (or will be) registered under.
   *
   * @required
   * @erased
   */
  target: string;
  /**
   * The name of the parameter to animate on the target.
   *
   * @required
   * @erased
   */
  parameter: string;
  /**
   * The value at the start of the action.
   *
   * @required
   * @erased
   */
  from: number | number[];
  /**
   * The value at the end of the action.
   *
   * @required
   * @erased
   */
  to: number | number[];
  /**
   * The easing applied to the action progress. Defaults to `'linear'`.
   *
   * @erased
   */
  easing?: TEasingName;
}

/**
 * Animates a parameter of a parameter target over the timeline action this
 * operation runs in, through the engine's parameter registry
 * (`this.services.getParameterRegistry().bind`).
 *
 * Every display frame whose position changed, the registry computes the
 * action's progress (0 at its start, 1 at its end) from the timeline
 * position, applies `easing` and writes the value between `from` and `to` to
 * the target. The value depends only on the position, so scrubbing, backward
 * seeks and pauses show the right value. `from` and `to` are both numbers, or
 * number arrays of the same length that are interpolated element by element.
 *
 * The binding belongs to the run of the action whose start operations made it
 * (`this.runId`, else the action's `runId`). When the action ends or starts
 * again (a loop wrap, a seek), the binding writes the value for the current
 * position once and is released, so it never leaks into a later run. A
 * binding made late by a run that was already superseded is released at the
 * next frame, without overwriting the binding of the current run.
 * Because the binding starts when the action's start operations run, up to
 * one dispatch interval at the start of the ramp is skipped, never replayed.
 *
 * The target may be registered after the binding is made: until it exists,
 * the binding waits.
 *
 * @param operationData
 * @returns The operation data without `target`, `parameter`, `from`, `to`
 * and `easing`
 * @throws Error prefixed with `animateParameter:` when the operation does not
 * run in a timeline action (it runs in an event action, an init action or
 * through `createDefaultScope`), when `from` and `to` are not both numbers or
 * number arrays of the same length, when `easing` is unknown (with a "did you
 * mean" hint), or when the services have no parameter registry.
 *
 * @example
 * ```json
 * {
 *   "systemName": "animateParameter",
 *   "operationData": {
 *     "target": "scene",
 *     "parameter": "cameraZ",
 *     "from": 10,
 *     "to": 2,
 *     "easing": "easeInOutCubic"
 *   }
 * }
 * ```
 *
 * @category Animation
 */
export const animateParameter: TOperation<
  IAnimateParameterOperationData,
  Omit<
    IAnimateParameterOperationData,
    'target' | 'parameter' | 'from' | 'to' | 'easing'
  >
> = function (operationData: IAnimateParameterOperationData) {
  const {target, parameter, from, to, easing} = operationData;

  const result = removeProperties(
    operationData,
    'target',
    'parameter',
    'from',
    'to',
    'easing'
  );

  const action = this.action;
  if (!isTimelineAction(action)) {
    throw new Error(
      'animateParameter: only works in the start operations of a timeline action'
    );
  }

  try {
    this.services.getParameterRegistry().bind({
      target,
      parameter,
      from,
      to,
      easing: easing ?? 'linear',
      action,
      // the run these start operations belong to, which is older than
      // action.runId when they were queued behind a superseded run
      runId: this.runId ?? action.runId,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`animateParameter: ${reason}`, {cause: error});
  }

  return result;
};

function isTimelineAction(
  action: IAction | undefined
): action is ITimelineAction {
  if (!action) {
    return false;
  }
  const {duration, runId} = action as Partial<ITimelineAction>;
  return (
    typeof duration === 'object' &&
    duration !== null &&
    typeof runId === 'number'
  );
}
