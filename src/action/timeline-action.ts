import {EndableAction} from '@action/endable-action.ts';
import type {IActionRunContext, ITimelineAction} from '@action/types.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IOperationScope, TOperationData} from '@operation/types.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {IStrictDuration, TActionPhase} from '../types.ts';

type TRun = () => Promise<TOperationData>;

/**
 * One registration of `addRunCleanup`. `cleanup` is cleared when it runs or
 * is removed, so it runs at most once and its remover knows it is done.
 */
interface IRunCleanup {
  cleanup: (() => void) | undefined;
}

/** A start or end that waits for the operations before it */
interface IWaitingRun {
  isStart: boolean;
  run: () => void;
  /** Resolves its promise without running it */
  skip: () => void;
}

function noop(): void {}

export class TimelineAction extends EndableAction implements ITimelineAction {
  private _active: boolean = false;
  private _runId = 0;
  /** True while start or end operations of this action are running */
  private _running = false;
  /** Starts and ends called while operations were running, in call order */
  private _waiting: IWaitingRun[] = [];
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
   * The cleanups of the current run, in registration order (see
   * {@link addRunCleanup}). Undefined until the first registration of a run
   * and again once the run has ended, so an action that never gets a cleanup
   * allocates nothing.
   */
  private _runCleanups: IRunCleanup[] | undefined;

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
    return this._sequence(runId, true, () =>
      super.start(initOperationData, context)
    );
  }

  /**
   * Ends the action, unless it is not active.
   *
   * `active` becomes false at once, and the cleanups of the run (see
   * {@link addRunCleanup}) are called before this method returns. Like
   * {@link start}, the end operations wait for operations of this action
   * that are still running.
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
    const runId = this._runId;
    this._runRunCleanups();
    return this._sequence(runId, false, () =>
      super.end(initOperationData, context)
    );
  }

  /**
   * Stops the start operations that are still running, so that the end
   * operations no longer wait for them (see `Action.abandonStart`). A start
   * that waits for earlier operations does not run at all, and the action is
   * then no longer active.
   */
  override abandonStart(): void {
    const firstStart = this._waiting.findIndex(({isStart}) => isStart);
    if (firstStart !== -1) {
      const skipped = this._waiting.splice(firstStart);
      this._active = false;
      this._runRunCleanups();
      skipped.forEach(({skip}) => skip());
    }
    super.abandonStart();
  }

  /**
   * Calls `cleanup` once, synchronously, the moment run `runId` ends: inside
   * {@link end}, right after `active` becomes false and before the end
   * operations, in reverse registration order. When that run is already over
   * (`runId` is not the current {@link runId}, or the action is not active),
   * `cleanup` runs at once.
   *
   * A cleanup that throws is logged with `console.error`; the other cleanups
   * and the end operations still run.
   *
   * @param runId - The run the cleanup belongs to
   * @param cleanup - Undoes what the run set up
   * @returns A function that removes the cleanup when it has not run yet,
   * and does nothing otherwise
   */
  addRunCleanup(runId: number, cleanup: () => void): () => void {
    if (runId !== this._runId || !this._active) {
      this._callRunCleanup(cleanup);
      return noop;
    }

    const entry: IRunCleanup = {cleanup};
    (this._runCleanups ??= []).push(entry);
    return () => {
      if (entry.cleanup === undefined) {
        // Already ran or removed
        return;
      }
      entry.cleanup = undefined;
      // While end() is calling the cleanups the list is detached, and the
      // cleared entry is skipped there. A later run has its own list, which
      // never holds this entry.
      const cleanups = this._runCleanups;
      const index = cleanups === undefined ? -1 : cleanups.indexOf(entry);
      if (index !== -1) {
        cleanups?.splice(index, 1);
      }
    };
  }

  /**
   * Calls the cleanups of the run that just ended, last registered first.
   * The list is detached first: a cleanup that registers another one finds
   * the action inactive (so that one runs at once), and a cleanup that
   * restarts the action gives the new run its own list.
   */
  private _runRunCleanups(): void {
    const cleanups = this._runCleanups;
    if (cleanups === undefined) {
      return;
    }
    this._runCleanups = undefined;
    for (let index = cleanups.length - 1; index >= 0; index--) {
      const entry = cleanups[index];
      const cleanup = entry.cleanup;
      if (cleanup !== undefined) {
        entry.cleanup = undefined;
        this._callRunCleanup(cleanup);
      }
    }
  }

  private _callRunCleanup(cleanup: () => void): void {
    try {
      cleanup();
    } catch (error) {
      console.error(
        `TimelineAction '${this.name}': a run cleanup threw an error`,
        error
      );
    }
  }

  /**
   * @param runId - The run the operations belong to, captured when `start()`
   * or `end()` was called; the operation scopes report it as `runId`
   * @param isStart - Whether they are the start operations
   * @param run - Runs the operations
   */
  private _sequence(
    runId: number,
    isStart: boolean,
    run: TRun
  ): Promise<TOperationData> {
    if (!this._running) {
      return this._execute(runId, run);
    }
    return new Promise<TOperationData>((resolve, reject) => {
      this._waiting.push({
        isStart,
        run: () => {
          this._execute(runId, run).then(resolve, reject);
        },
        skip: () => resolve({}),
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
      this._waiting.shift()?.run();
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
    context?: IActionRunContext,
    phase?: TActionPhase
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
      context,
      phase
    );
  }
}
