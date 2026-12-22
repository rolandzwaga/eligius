import {EndableAction} from '@action/endable-action.ts';
import type {IActionRunContext, ITimelineAction} from '@action/types.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IOperationScope, TOperationData} from '@operation/types.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {IStrictDuration} from '../types.ts';

type TRun = () => Promise<TOperationData>;

export class TimelineAction extends EndableAction implements ITimelineAction {
  private _active: boolean = false;
  private _runId = 0;
  /** True while start or end operations of this action are running */
  private _running = false;
  /** Starts and ends called while operations were running, in call order */
  private _waiting: Array<() => void> = [];
  /**
   * Finishes the run that `_execute` is starting; handed to the operations
   * run (see `_runOperations`) so it is called the moment they settle.
   */
  private _finishPending: (() => void) | undefined;
  /**
   * The run that `_execute` is running operations for; read by
   * `_createScopeStack` so the scopes carry the run they belong to.
   */
  private _executingRunId: number | undefined;

  /**
   * The URI of the timeline this action belongs to. Set by the configuration
   * resolver; undefined for an action constructed elsewhere.
   */
  public timelineUri: string | undefined;

  /**
   * True from the moment `start()` is called until `end()` is called, whether
   * or not the action has end operations. Both transitions happen
   * synchronously, so a second dispatch of the same start or end (a seek
   * while playing, a revisited key) is a no-op.
   */
  public get active() {
    return this._active;
  }

  /**
   * True while start or end operations of this action are running, or wait
   * for earlier ones to finish. False right after `start()` or `end()` when
   * all operations completed synchronously.
   */
  public get running(): boolean {
    return this._running;
  }

  /**
   * The number of times this action has been started: 0 before the first
   * `start()`, incremented synchronously when `active` becomes true. A
   * `start()` on an active action does not change it. An end and a restart
   * within one tick (a loop wrap, two seeks) give a new value before any
   * display frame runs, even when the start operations are still queued.
   */
  public get runId(): number {
    return this._runId;
  }

  constructor(
    name: string,
    startOperations: IResolvedOperation[],
    endOperations: IResolvedOperation[],
    public duration: IStrictDuration,
    eventBus: IEventbus,
    services: IEngineServices
  ) {
    super(name, startOperations, endOperations, eventBus, services);
  }

  /**
   * Starts the action, unless it is already active.
   *
   * `active` becomes true and {@link runId} is incremented at once. When the operations of an earlier start
   * or end are still running (an asynchronous end at a loop wrap, a start
   * awaiting a fetch when its range is skipped), these start operations run
   * once those have finished, so the start and end operations of one action
   * never interleave. Otherwise they run right away.
   *
   * @param initOperationData - Operation data the first start operation receives
   * @param context - Who started this run. Without one, this action is the
   * root and the run is automatic: the engine dispatches timeline actions.
   * A `startAction` passes its caller's context on.
   * @returns The operation data of the last start operation
   */
  start(
    initOperationData?: TOperationData,
    context?: IActionRunContext
  ): Promise<TOperationData> {
    if (this._active) {
      return Promise.resolve({});
    }

    this._active = true;
    const runId = ++this._runId;
    return this._sequence(runId, () => super.start(initOperationData, context));
  }

  /**
   * Ends the action, unless it is not active.
   *
   * `active` becomes false at once. Like {@link start}, the end operations
   * wait for operations of this action that are still running.
   *
   * @param initOperationData - Operation data the first end operation receives
   * @param context - Who started this run. Without one, this action is the
   * root and the run is automatic: the engine dispatches timeline actions.
   * An `endAction` passes its caller's context on.
   * @returns The operation data of the last end operation
   */
  end(
    initOperationData?: TOperationData,
    context?: IActionRunContext
  ): Promise<TOperationData> {
    if (!this._active) {
      return Promise.resolve({});
    }

    this._active = false;
    return this._sequence(this._runId, () =>
      super.end(initOperationData, context)
    );
  }

  /**
   * @param runId - The run the operations belong to, captured when `start()`
   * or `end()` was called; the operation scopes report it as `runId`
   * @param run - Runs the operations
   */
  private _sequence(runId: number, run: TRun): Promise<TOperationData> {
    if (!this._running) {
      return this._execute(runId, run);
    }
    return new Promise<TOperationData>((resolve, reject) => {
      this._waiting.push(() => {
        this._execute(runId, run).then(resolve, reject);
      });
    });
  }

  /**
   * Runs `run`, marking the action as running until its operations settle.
   * Operations that complete synchronously finish the run synchronously, so
   * a start and end called back to back both run within the same call stack.
   */
  private _execute(runId: number, run: TRun): Promise<TOperationData> {
    let finished = false;
    const finish = () => {
      if (finished) {
        return;
      }
      finished = true;
      this._running = false;
      this._waiting.shift()?.();
    };

    this._running = true;
    this._finishPending = finish;
    this._executingRunId = runId;
    let result: Promise<TOperationData>;
    try {
      result = run();
    } catch (error) {
      result = Promise.reject(error);
    } finally {
      this._executingRunId = undefined;
    }
    if (this._finishPending === finish) {
      // No operations ran (an end without end operations)
      this._finishPending = undefined;
      finish();
    }
    return result;
  }

  /**
   * The engine dispatches timeline actions, so a run without a context is
   * automatic.
   */
  protected override _isAutomaticByDefault(): boolean {
    return true;
  }

  protected override _createScopeStack(
    operations: IResolvedOperation[],
    context?: IActionRunContext
  ): IOperationScope[] {
    const scopeStack = super._createScopeStack(operations, context);
    scopeStack[0].runId = this._executingRunId ?? this._runId;
    return scopeStack;
  }

  protected override _runOperations(
    operations: IResolvedOperation[],
    initOperationData?: TOperationData,
    onSettled?: () => void,
    context?: IActionRunContext
  ): Promise<TOperationData> {
    const finish = this._finishPending;
    this._finishPending = undefined;
    return super._runOperations(
      operations,
      initOperationData,
      () => {
        onSettled?.();
        finish?.();
      },
      context
    );
  }
}
