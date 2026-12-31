import type {IAction} from '@action/types.ts';
import type {
  IEngineConfiguration,
  IResolvedOperation,
  TMessageArgument,
} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IOperationScope, TOperationData} from '@operation/types.ts';
import type {IEngineServices} from './engine-services.ts';
import type {ILocaleManager} from './locale/types.ts';
import type {IEligiusEngine, TActionPhase} from './types.ts';

/**
 * One execution of the start or end operations of an action, as reported to
 * an {@link IOperationObserver}. Every execution has its own object, which is
 * the same in every report about it, so it can be used as a key.
 */
export interface IOperationRun {
  /** The action whose operations run */
  readonly action: IAction;
  /** Whether these are the start or the end operations */
  readonly phase: TActionPhase;
  /** The outermost action, see `IOperationScope.rootAction` */
  readonly rootAction: IAction;
  /** Whether the engine started the outermost run, see `IOperationScope.automatic` */
  readonly automatic: boolean;
  /** For a timeline action: which of its runs this is, see `IOperationScope.runId` */
  readonly actionRunId?: number;
  /**
   * The `startAction` or `endAction` that started this execution. Undefined
   * when the engine, an event, a controller or host code did, and when the
   * calling execution is not observed itself.
   */
  readonly caller?: IOperationRunCaller;
}

/** The operation that started another action's operations. */
export interface IOperationRunCaller {
  /** The execution the calling operation belongs to */
  readonly run: IOperationRun;
  /** Index of the calling operation in its own operation list */
  readonly operationIndex: number;
}

/**
 * The operation a report of an {@link IOperationObserver} is about. The
 * operations of one {@link IOperationRun} never overlap; those of different
 * runs can.
 */
export interface IOperationExecution {
  readonly run: IOperationRun;
  readonly operation: IResolvedOperation;
  /** Index of the operation in its operation list */
  readonly index: number;
  /**
   * The operation's scope, with the loop bookkeeping of a `forEach`. It is
   * live: read what you need during the call and do not change it.
   */
  readonly scope: IOperationScope;
}

/**
 * Watches every operation an engine runs. Meant for developer tools.
 *
 * Assign it to `services.operationObserver` to start and set that to
 * `undefined` to stop. An action execution is observed when the observer was
 * in place before its first operation; one that is already running is not
 * picked up halfway. After the observer is removed or replaced it receives
 * nothing more.
 *
 * The methods are called synchronously and their return value is ignored. One
 * that throws is logged with `console.error`; the operations continue.
 *
 * The operation data is the live object that the operations share and change.
 * Copy what you want to keep, during the call.
 */
export interface IOperationObserver {
  /**
   * Called right before an operation runs.
   *
   * @param execution - The operation
   * @param operationData - What it receives, its configured data included
   */
  beforeOperation?(
    execution: IOperationExecution,
    operationData: TOperationData
  ): void;
  /**
   * Called when an operation has completed: directly after a synchronous one,
   * and once its promise resolves for an asynchronous one.
   *
   * @param execution - The operation
   * @param operationData - What the next operation starts with
   */
  afterOperation?(
    execution: IOperationExecution,
    operationData: TOperationData
  ): void;
  /**
   * Called instead of {@link afterOperation} when an operation throws or
   * rejects. A failure inside a called action is reported for the failing
   * operation first and then for every `startAction` or `endAction` on the
   * way out. {@link beforeOperation} was not called when the configured
   * operation data itself was refused.
   *
   * @param execution - The operation
   * @param error - The error
   */
  operationFailed?(execution: IOperationExecution, error: Error): void;
}

/** A message that did not get through, as reported to an {@link IMessageObserver}. */
export interface IDroppedMessage {
  /** Whether this engine did not send it, or did not accept it */
  readonly direction: 'send' | 'receive';
  /** Why, in English */
  readonly reason: string;
  /** Undefined when what arrived has no name */
  readonly name?: string;
  /**
   * What came along. For a message that arrived this is whatever the other
   * side put there: do not trust its shape
   */
  readonly args?: unknown;
}

/**
 * Watches the messages of an engine to and from other presentations; see
 * `IEngineConfiguration.messages`. Meant for developer tools.
 *
 * Assign it to `services.messageObserver` to start and set that to `undefined`
 * to stop. A message that arrives and is accepted is not reported here: it is
 * the event `message` on the eventbus. One that is sent with a wrong name or
 * wrong arguments is not either: that throws.
 *
 * The methods are called synchronously. One that throws is logged with
 * `console.error`; the messages continue.
 */
export interface IMessageObserver {
  /** Called when a message goes to the channel */
  messageSent?(name: string, args: readonly TMessageArgument[]): void;
  /** Called when a message does not go out, or arrives and is not accepted */
  messageDropped?(message: IDroppedMessage): void;
}

/** What `EngineFactory.createEngine` hands to an {@link IDevtoolsHook}. */
export interface IDevtoolsEngine {
  /** Raised when a change of this interface breaks existing tools */
  readonly protocolVersion: 1;
  readonly engine: IEligiusEngine;
  readonly eventbus: IEventbus;
  readonly localeManager: ILocaleManager;
  /**
   * Set `services.operationObserver` to watch the operations, and
   * `services.messageObserver` to watch the messages
   */
  readonly services: IEngineServices;
  /** The configuration `createEngine` was called with; do not change it */
  readonly configuration: IEngineConfiguration;
}

/**
 * The hook a developer tool installs as `window.__ELIGIUS_DEVTOOLS_HOOK__`
 * before the page creates its engine. Without it, nothing is registered.
 */
export interface IDevtoolsHook {
  /**
   * Called once per engine, at the end of `EngineFactory.createEngine`, so
   * before `engine.init()`. The engine emits `destroyed` when it is gone. An
   * error thrown here is logged with `console.error`; the engine is created
   * all the same.
   *
   * @param registration - The engine and what belongs to it
   */
  registerEngine(registration: IDevtoolsEngine): void;
}
