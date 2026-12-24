import type {IAction, ITimelineAction} from '@action/types.ts';

/**
 * Checks whether the action an operation runs in is a timeline action, which
 * has a place on the timeline and counts its runs.
 *
 * @param action - The `action` of the operation scope
 * @returns True for a timeline action; false for an event action, an init
 * action or no action
 */
export function isTimelineAction(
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
