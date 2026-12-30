import type {IActionRunContext, IEndableAction} from '@action/types.ts';
import {internalResolve} from '@operation/helper/internal-resolve.ts';
import {mergeOperationData} from '@operation/helper/merge-operation-data.ts';
import type {TOperation} from '@operation/types.ts';

export interface IEndActionOperationData {
  /**
   * @dependency
   */
  actionInstance: IEndableAction;
  /**
   * @type=ParameterType:object
   * @erased
   */
  actionOperationData?: Record<string, unknown>;
}

/**
 * This operation invokes the {@link EndableAction}.end method on the specified action instance.
 *
 * The action receives its own copy of the current operation data merged with the action
 * operation data. Whatever the action's end operations add, change or remove in that copy stays
 * with the action: once it has completed, this operation continues with the operation data it
 * had before, without the `actionOperationData` property.
 *
 * The ended action runs in the caller's run context: its operations report the caller's
 * outermost action as their scope's `rootAction` and the caller's `automatic`, so a
 * `navigateToRoute` in it replaces history when the engine started the chain (playback, an
 * init action, an event action on a playback event) and pushes when user input did.
 *
 * @category Action
 */
export const endAction: TOperation<
  IEndActionOperationData,
  Omit<IEndActionOperationData, 'actionOperationData'>
> = function (operationData: IEndActionOperationData) {
  const {actionOperationData = {}, ...callerOperationData} = operationData;
  const rootAction = this.rootAction ?? this.action;
  const context: IActionRunContext | undefined = rootAction
    ? {
        rootAction,
        automatic: this.automatic ?? false,
        bySeek: this.bySeek ?? false,
        caller: this,
      }
    : undefined;

  return new Promise<Omit<IEndActionOperationData, 'actionOperationData'>>(
    (resolve, reject) => {
      const {actionInstance} = callerOperationData;
      if (!actionInstance) {
        reject(new Error('endAction: actionInstance is required'));
        return;
      }

      // The catch also rejects on errors thrown by the fulfilment handler, so the
      // returned promise always settles.
      actionInstance
        .end(
          mergeOperationData(callerOperationData, actionOperationData),
          context
        )
        .then(() => {
          internalResolve(resolve, {...callerOperationData});
        })
        .catch(reject);
    }
  );
};
