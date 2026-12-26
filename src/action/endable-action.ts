import {Action} from '@action/action.ts';
import type {IActionRunContext} from '@action/types.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {TOperationData} from '@operation/types.ts';
import type {IEngineServices} from '@/engine-services.ts';

export class EndableAction extends Action {
  constructor(
    name: string,
    startOperations: IResolvedOperation[],
    public endOperations: IResolvedOperation[],
    eventBus: IEventbus,
    services: IEngineServices
  ) {
    super(name, startOperations, eventBus, services);
  }

  /**
   * Runs the end operations.
   *
   * A failure is not logged here: the returned promise rejects with the
   * error (annotated with the failing operation), and the caller reports it.
   * The engine reports it through its `error` event.
   *
   * @param initOperationData - Operation data the first end operation receives
   * @param context - Who started this run; the operation scopes report it
   * as `rootAction` and `automatic`. Without one, this action is the root
   * and the run is not automatic (automatic for a `TimelineAction`).
   * @returns The operation data of the last end operation
   */
  end(
    initOperationData?: TOperationData,
    context?: IActionRunContext
  ): Promise<TOperationData> {
    if (!this.endOperations.length) {
      return Promise.resolve(initOperationData ?? {});
    }

    return this._runOperations(
      this.endOperations,
      initOperationData,
      undefined,
      context,
      'end'
    );
  }
}
