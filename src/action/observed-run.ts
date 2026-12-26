import type {IAction} from '@action/types.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import type {IOperationScope, TOperationData} from '@operation/types.ts';
import type {
  IOperationExecution,
  IOperationObserver,
  IOperationRun,
  IOperationRunCaller,
} from '@/devtools-types.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {TActionPhase} from '@/types.ts';

/** The observed run of a scope stack, by its first scope */
const observedRuns = new WeakMap<IOperationScope, IOperationRun>();

/**
 * Reports the operations of one run to the observer that was in place when
 * the run started, for as long as it still is.
 */
export class ObservedRun {
  private readonly _run: IOperationRun;

  constructor(
    private readonly _observer: IOperationObserver,
    private readonly _services: IEngineServices,
    action: IAction,
    phase: TActionPhase,
    rootScope: IOperationScope,
    caller: IOperationScope | undefined
  ) {
    this._run = {
      action,
      phase,
      rootAction: rootScope.rootAction ?? action,
      automatic: rootScope.automatic ?? false,
      actionRunId: rootScope.runId,
      caller: findCaller(caller),
    };
    observedRuns.set(rootScope, this._run);
  }

  before(
    operation: IResolvedOperation,
    index: number,
    scope: IOperationScope,
    operationData: TOperationData
  ): void {
    this._report(observer =>
      observer.beforeOperation?.(
        this._execution(operation, index, scope),
        operationData
      )
    );
  }

  after(
    operation: IResolvedOperation,
    index: number,
    scope: IOperationScope,
    operationData: TOperationData
  ): void {
    this._report(observer =>
      observer.afterOperation?.(
        this._execution(operation, index, scope),
        operationData
      )
    );
  }

  failed(
    operation: IResolvedOperation,
    index: number,
    scope: IOperationScope,
    error: Error
  ): void {
    this._report(observer =>
      observer.operationFailed?.(
        this._execution(operation, index, scope),
        error
      )
    );
  }

  private _execution(
    operation: IResolvedOperation,
    index: number,
    scope: IOperationScope
  ): IOperationExecution {
    return {run: this._run, operation, index, scope};
  }

  private _report(report: (observer: IOperationObserver) => void): void {
    if (this._services.operationObserver !== this._observer) {
      return;
    }
    try {
      report(this._observer);
    } catch (error) {
      console.error('[Action] the operation observer failed', error);
    }
  }
}

/**
 * Finds the observed run a calling `startAction` or `endAction` belongs to.
 * The caller waits for the run it starts, so its scope still points at it.
 */
function findCaller(
  caller: IOperationScope | undefined
): IOperationRunCaller | undefined {
  if (caller === undefined) {
    return undefined;
  }
  let scope = caller;
  while (scope.parent) {
    scope = scope.parent;
  }
  const run = observedRuns.get(scope);
  return run && {run, operationIndex: scope.currentIndex};
}
