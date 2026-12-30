import {ObservedRun} from '@action/observed-run.ts';
import type {IAction, IActionRunContext} from '@action/types.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {endForEachSystemName, forEachSystemName} from '@operation/for-each.ts';
import {deepCopy} from '@operation/helper/deep-copy.ts';
import type {IOperationScope, TOperationData} from '@operation/types.ts';
import {endWhenSystemName, whenSystemName} from '@operation/when.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {isPromise} from '@util/guards/is-promise.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {TActionPhase} from '@/types.ts';

/** The first scopes of the runs that were abandoned, see `abandonStart` */
const abandonedRuns = new WeakSet<IOperationScope>();
/** The scope of the operation that started a nested run, by the run's first scope */
const callers = new WeakMap<IOperationScope, IOperationScope>();

/** Whether a run, or a run that it was started from, was abandoned */
function isAbandoned(rootScope: IOperationScope): boolean {
  let scope: IOperationScope | undefined = rootScope;
  while (scope) {
    if (abandonedRuns.has(scope)) {
      return true;
    }
    scope = scope.parent ?? callers.get(scope);
  }
  return false;
}

export class Action implements IAction {
  public id = '';
  /**
   * Scope stack used by {@link executeOperation} when it is called without an
   * explicit stack. `start()` and `end()` each create their own stack, so
   * overlapping executions of the same action never share scopes.
   *
   * @deprecated Calling {@link executeOperation} without a scope stack is
   * deprecated; this fallback will be removed in the next major version.
   */
  protected _scopeStack: IOperationScope[] = [];
  /**
   * The configured `forEach` operation data copied when a loop starts, keyed
   * by the loop's scope. Later iterations of the same loop merge this copy
   * again instead of deep-copying the collection on every iteration.
   */
  private _loopOperationData = new WeakMap<IOperationScope, TOperationData>();

  /**
   * How to settle the start runs that wait for an asynchronous operation, by
   * their first scope. Undefined until there is one.
   */
  private _waitingStarts: Map<IOperationScope, () => void> | undefined;

  constructor(
    public name: string,
    public startOperations: IResolvedOperation[],
    protected eventbus: IEventbus,
    protected services: IEngineServices
  ) {}

  /**
   * Runs the start operations.
   *
   * A failure is not logged here: the returned promise rejects with the
   * error (annotated with the failing operation), and the caller reports it.
   * The engine reports it through its `error` event, the eventbus through
   * its `onHandlerError` option, and `init()` by rejecting.
   *
   * @param initOperationData - Operation data the first start operation receives
   * @param context - Who started this run; the operation scopes report it
   * as `rootAction` and `automatic`. Without one, this action is the root
   * and the run is not automatic (automatic for a `TimelineAction`).
   * @returns The operation data of the last start operation
   */
  start(
    initOperationData?: TOperationData,
    context?: IActionRunContext
  ): Promise<TOperationData> {
    return this._runOperations(
      this.startOperations,
      initOperationData,
      undefined,
      context
    );
  }

  /**
   * Stops the start operations that are still running. The operation they
   * wait for cannot be undone, but no operation after it runs, also not in an
   * action that they started. Their promises resolve at once.
   */
  abandonStart(): void {
    const waiting = this._waitingStarts;
    this._waitingStarts = undefined;
    waiting?.forEach((settle, rootScope) => {
      abandonedRuns.add(rootScope);
      settle();
    });
  }

  /**
   * Whether a run started without an {@link IActionRunContext} counts as
   * automatic (started by the engine rather than by user input). False for
   * a plain action: a controller or host code started it.
   */
  protected _isAutomaticByDefault(): boolean {
    return false;
  }

  /**
   * Runs the given operations with a scope stack that belongs to this
   * execution only.
   *
   * @param operations - The operations to run
   * @param initOperationData - Operation data the first operation receives
   * @param onSettled - Called the moment the operations have completed or
   * failed, before the returned promise settles. Operations that complete
   * synchronously call it synchronously.
   * @param context - Who started this run, see {@link start}
   * @param phase - Whether these are the start or the end operations
   * @returns The operation data of the last operation
   */
  protected _runOperations(
    operations: IResolvedOperation[],
    initOperationData?: TOperationData,
    onSettled?: () => void,
    context?: IActionRunContext,
    phase: TActionPhase = 'start'
  ): Promise<TOperationData> {
    const scopeStack = this._createScopeStack(operations, context);
    // Read once per run, so without an observer an operation costs one check
    // of a local variable
    const observer = this.services.operationObserver;
    const observed =
      observer === undefined
        ? undefined
        : new ObservedRun(
            observer,
            this.services,
            this,
            phase,
            scopeStack[0],
            context?.caller
          );

    const rootScope = scopeStack[0];
    if (context?.caller !== undefined) {
      callers.set(rootScope, context.caller);
    }

    return new Promise<TOperationData>((resolve, reject) => {
      let settled = false;
      const settle = () => {
        settled = true;
        this._waitingStarts?.delete(rootScope);
        onSettled?.();
      };
      this.executeOperation(
        operations,
        0,
        value => {
          settle();
          resolve(value);
        },
        reason => {
          settle();
          reject(reason);
        },
        initOperationData,
        scopeStack,
        observed
      );
      if (!settled && phase === 'start') {
        this._waitingStarts ??= new Map();
        this._waitingStarts.set(rootScope, () => {
          settle();
          resolve({});
        });
      }
    });
  }

  protected _createScopeStack(
    operations: IResolvedOperation[],
    context?: IActionRunContext
  ): IOperationScope[] {
    return [
      {
        currentIndex: -1,
        eventbus: this.eventbus,
        services: this.services,
        operations,
        action: this,
        rootAction: context?.rootAction ?? this,
        automatic: context?.automatic ?? this._isAutomaticByDefault(),
        bySeek: context?.bySeek ?? false,
      },
    ];
  }

  /**
   * @deprecated Unused: `start()` and `end()` create a scope stack for each
   * execution. Will be removed in the next major version.
   */
  protected _initializeScopeStack() {
    this._scopeStack = this._createScopeStack(this.startOperations);
  }

  private _pushScope(
    scopeStack: IOperationScope[],
    parentScope: IOperationScope
  ): IOperationScope {
    const newScope = {
      get currentIndex() {
        return parentScope.currentIndex;
      },
      set currentIndex(value: number) {
        parentScope.currentIndex = value;
      },
      get eventbus() {
        return parentScope.eventbus;
      },
      get services() {
        return parentScope.services;
      },
      get operations() {
        return parentScope.operations;
      },
      get action() {
        return parentScope.action;
      },
      get rootAction() {
        return parentScope.rootAction;
      },
      get automatic() {
        return parentScope.automatic;
      },
      get bySeek() {
        return parentScope.bySeek;
      },
      get runId() {
        return parentScope.runId;
      },
      parent: parentScope,
    };
    scopeStack.push(newScope);
    return newScope;
  }

  /**
   * Executes `operations` starting at `operationIndex`.
   *
   * Synchronous operations run in a loop, so the stack depth does not grow with
   * the number of executed operations (large `forEach` loops are safe). When an
   * operation returns a promise, execution continues once it resolves.
   *
   * `observed` reports the operations to an `IOperationObserver`; undefined
   * when there was none as the run started.
   */
  executeOperation(
    operations: IResolvedOperation[],
    operationIndex: number,
    resolve: (value?: any) => void,
    reject: (reason?: any) => void,
    previousOperationData: TOperationData | undefined = {},
    scopeStack: IOperationScope[] = this._scopeStack,
    observed?: ObservedRun
  ): void {
    let index = operationIndex;
    let operationData: TOperationData = previousOperationData ?? {};
    // The operation being executed, used to annotate errors
    let failingOperation: IResolvedOperation | undefined;
    let failingIndex = operationIndex;

    try {
      while (true) {
        let scope = scopeStack[scopeStack.length - 1];
        if (scope.newIndex !== undefined) {
          index = scope.newIndex;
          delete scope.newIndex;
        }

        scope.currentIndex = index;

        if (index >= operations.length) {
          resolve(operationData);
          return;
        }

        const operationInfo = operations[index];
        failingOperation = operationInfo;
        failingIndex = index;
        const isLoopIteration =
          operationInfo.systemName === forEachSystemName &&
          scope.owner === operationInfo;
        const configuredData =
          (isLoopIteration ? this._loopOperationData.get(scope) : undefined) ??
          copyConfiguredOperationData(
            operationInfo.operationData,
            operationInfo.systemName
          );
        const mergedOperationData = Object.assign(
          operationData,
          configuredData
        );

        if (operationInfo.systemName === whenSystemName) {
          scope = this._pushScope(scopeStack, scope);
        } else if (
          operationInfo.systemName === forEachSystemName &&
          !isLoopIteration
        ) {
          scope = this._pushScope(scopeStack, scope);
          scope.owner = operationInfo;
          this._loopOperationData.set(scope, configuredData);
        }

        if (observed !== undefined) {
          observed.before(operationInfo, index, scope, mergedOperationData);
        }

        const operationResult = operationInfo.instance.call(
          scope,
          mergedOperationData
        );

        if (
          operationInfo.systemName === endWhenSystemName ||
          (operationInfo.systemName === endForEachSystemName &&
            scope.newIndex === undefined)
        ) {
          scopeStack.pop();
        }

        index++;

        if (isPromise(operationResult)) {
          const nextIndex = index;
          const asyncOperation = operationInfo;
          const asyncIndex = index - 1;
          // Not `scope` itself: a closure over it would cost every operation of
          // the loop an allocation
          const asyncScope = scope;
          // The rejection handler annotates only this operation's own failure;
          // later operations are annotated by the executeOperation call that
          // runs them.
          operationResult
            .then(
              promisedOperationResult => {
                if (isAbandoned(scopeStack[0])) {
                  return;
                }
                if (observed !== undefined) {
                  observed.after(
                    asyncOperation,
                    asyncIndex,
                    asyncScope,
                    (promisedOperationResult as TOperationData | undefined) ??
                      {}
                  );
                }
                this.executeOperation(
                  operations,
                  nextIndex,
                  resolve,
                  reject,
                  promisedOperationResult as TOperationData,
                  scopeStack,
                  observed
                );
              },
              (error: unknown) => {
                if (isAbandoned(scopeStack[0])) {
                  return;
                }
                const annotated = withOperationContext(
                  error,
                  asyncOperation,
                  asyncIndex
                );
                observed?.failed(
                  asyncOperation,
                  asyncIndex,
                  asyncScope,
                  annotated
                );
                reject(annotated);
              }
            )
            .catch(reject);
          return;
        }

        operationData = (operationResult as TOperationData | undefined) ?? {};
        if (observed !== undefined) {
          observed.after(operationInfo, index - 1, scope, operationData);
        }
      }
    } catch (error) {
      if (!failingOperation) {
        reject(error);
        return;
      }
      const annotated = withOperationContext(
        error,
        failingOperation,
        failingIndex
      );
      observed?.failed(
        failingOperation,
        failingIndex,
        scopeStack[scopeStack.length - 1],
        annotated
      );
      reject(annotated);
    }
  }
}

/**
 * One operation on the path from the action the engine ran to the operation
 * that failed, see {@link IOperationErrorContext.operationPath}.
 */
export interface IOperationPathEntry {
  /** System name of the operation */
  systemName: string;
  /** Its index in the operation list of its action */
  index: number;
}

/**
 * An error that carries the operation it came from.
 *
 * `EligiusEngine` reads these properties to name the failing operation in its
 * `error` event.
 */
export interface IOperationErrorContext {
  /** System name of the innermost failing operation */
  operationSystemName?: string;
  /** Index of the innermost failing operation in its own action's list */
  operationIndex?: number;
  /**
   * The operations the error passed through, outermost first: every
   * `startAction` or `endAction` that called into another action, and
   * finally the failing operation itself (the same as `operationSystemName`
   * and `operationIndex`). Each entry's index is in the operation list of
   * the action the previous entry started.
   */
  operationPath?: IOperationPathEntry[];
}

/**
 * Adds the failing operation's system name and index to an error, unless an
 * inner action already did (the innermost operation is the most specific),
 * and prepends the operation to the error's path, so that every action frame
 * the error passes through adds exactly one entry, outermost first.
 * Non-Error values are wrapped in an Error that keeps their message.
 */
function withOperationContext(
  error: unknown,
  operation: IResolvedOperation,
  index: number
): Error & IOperationErrorContext {
  const annotated: Error & IOperationErrorContext =
    error instanceof Error ? error : new Error(String(error), {cause: error});
  if (annotated.operationSystemName === undefined) {
    annotated.operationSystemName = operation.systemName;
    annotated.operationIndex = index;
  }
  annotated.operationPath = [
    {systemName: operation.systemName, index},
    ...(annotated.operationPath ?? []),
  ];
  return annotated;
}

const emptyOperationData: Readonly<TOperationData> = Object.freeze({});

/**
 * Configured operation data already checked by {@link assertNoProtoKeys}.
 * Configured data is not changed after resolution, so each object is walked
 * once, not on every run of its operation.
 */
const checkedOperationData = new WeakSet<object>();

/**
 * Throws when an own `__proto__` key occurs anywhere in the configured
 * operation data (JSON.parse creates one as a normal property). Merging with
 * Object.assign would run the `__proto__` setter at the top level, and
 * operations that assign or merge nested data could do the same below it.
 * Arrays and plain objects are walked; class instances, jQuery objects and
 * DOM nodes are not.
 *
 * @throws Error naming the operation and the path of the key
 */
function assertNoProtoKeys(operationData: TOperationData, systemName: string) {
  if (checkedOperationData.has(operationData)) {
    return;
  }
  const visiting = new Set<object>();
  const walk = (value: unknown, path: string) => {
    if (value === null || typeof value !== 'object' || visiting.has(value)) {
      return;
    }
    if (Array.isArray(value)) {
      visiting.add(value);
      value.forEach((item, index) => {
        walk(item, `${path}[${index}]`);
      });
      return;
    }
    if (!isPlainObject(value)) {
      return;
    }
    visiting.add(value);
    if (Object.hasOwn(value, '__proto__')) {
      const at = path ? `${path}.__proto__` : '__proto__';
      throw new Error(
        `${systemName}: operation data must not contain a '__proto__' key (found at '${at}')`
      );
    }
    for (const key of Object.keys(value)) {
      walk(value[key], path ? `${path}.${key}` : key);
    }
  };
  walk(operationData, '');
  checkedOperationData.add(operationData);
}

/**
 * Returns the configured operation data in a form that is safe to merge into
 * the running operation data.
 *
 * Merging copies the top-level properties, so operations that delete or
 * reassign properties (such as `@erased` ones) never touch the configured
 * object. Only nested objects and arrays can be mutated through the merged
 * data, so a deep copy is made only when the configured data contains one.
 * Empty data and data holding only primitives and functions is returned as-is.
 *
 * @throws Error when the data contains a `__proto__` key at any depth
 */
function copyConfiguredOperationData(
  operationData: TOperationData | undefined,
  systemName: string
): TOperationData {
  if (!operationData) {
    return emptyOperationData;
  }
  assertNoProtoKeys(operationData, systemName);
  for (const key in operationData) {
    const value = operationData[key];
    if (
      typeof value === 'object' &&
      value !== null &&
      Object.hasOwn(operationData, key)
    ) {
      return deepCopy(operationData);
    }
  }
  return operationData;
}
