import {getActionProgress} from '@action/action-progress.ts';
import type {
  IAction,
  IActionRunContext,
  IEndableAction,
  ITimelineAction,
} from '@action/types.ts';
import type {
  IResolvedEngineConfiguration,
  IResolvedRoute,
  IResolvedTimelineConfiguration,
} from '@configuration/types.ts';
import {DetachedDuringAttachError} from '@controllers/helper/detached-during-attach-error.ts';
import type {
  EventName,
  IEventbus,
  TEventbusRemover,
  TEventHandler,
} from '@eventbus/types.ts';
import {detachControllersWithin} from '@operation/helper/detach-controllers-within.ts';
import {
  type IContainerProvider,
  type IPlaylist,
  type IPositionSource,
  type ISeekable,
  isFramePositionSource,
  type TBoundary,
} from '@timelineproviders/types.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import {FrameClock, type IFrameClockHost} from '@util/frame-clock.ts';
import {TypedEventEmitter} from '@util/typed-event-emitter.ts';
import $ from 'jquery';
import type {ILocaleManager} from './locale/types.ts';
import type {
  EngineEvents,
  IEligiusEngine,
  IEligiusEngineOptions,
  IEngineActionError,
  IEngineEventSubscriptionOptions,
  IFrameScheduler,
  IFrameSubscriptionOptions,
  IJump,
  INavigateOptions,
  IOperationPathEntry,
  ITimelineProviderInfo,
  TActionPhase,
  TFrameHandler,
  TimelineTypes,
  TResultCallback,
  TRouteChangeCause,
  TRouteHistoryMode,
} from './types.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Error emitted through the engine's `error` event when a timeline action that
 * the engine started or ended on its own fails.
 *
 * The original error is kept as `cause`. When it carries
 * `operationSystemName` and `operationIndex` properties, they are copied, and
 * the message names the operation.
 *
 * @example
 * ```typescript
 * engine.on('error', error => {
 *   reportToMonitoring(error.message, error.cause);
 * });
 * // error.message: "Error in action start 'ShowTitle': ..."
 * ```
 */
export class EngineActionError extends Error implements IEngineActionError {
  readonly actionName: string;
  readonly actionId: string;
  readonly phase: TActionPhase;
  readonly operationSystemName?: string;
  readonly operationIndex?: number;
  readonly operationPath?: readonly IOperationPathEntry[];
  readonly cause: unknown;

  /**
   * @param action - The failing action
   * @param phase - Whether its start or its end operations failed
   * @param cause - The original error
   */
  constructor(
    action: Pick<IAction, 'id' | 'name'>,
    phase: TActionPhase,
    cause: unknown
  ) {
    const {operationSystemName, operationIndex, operationPath} =
      readOperationContext(cause);
    const operation =
      operationSystemName === undefined
        ? ''
        : ` at operation '${operationSystemName}'${
            operationIndex === undefined ? '' : ` (index ${operationIndex})`
          }`;
    // For a failure inside a called action, name the calls that led there
    const callers =
      operationPath && operationPath.length > 1
        ? `, reached through ${operationPath
            .slice(0, -1)
            .map(entry => `'${entry.systemName}' (index ${entry.index})`)
            .join(' > ')}`
        : '';
    super(
      `Error in action ${phase} '${action.name}'${operation}${callers}: ${describeCause(cause)}`
    );
    this.name = 'EngineActionError';
    this.actionName = action.name;
    this.actionId = action.id;
    this.phase = phase;
    this.operationSystemName = operationSystemName;
    this.operationIndex = operationIndex;
    this.operationPath = operationPath;
    this.cause = cause;
  }
}

function readOperationContext(cause: unknown): {
  operationSystemName?: string;
  operationIndex?: number;
  operationPath?: readonly IOperationPathEntry[];
} {
  if (cause === null || typeof cause !== 'object') {
    return {};
  }
  const {operationSystemName, operationIndex, operationPath} = cause as Record<
    string,
    unknown
  >;
  return {
    operationSystemName:
      typeof operationSystemName === 'string' ? operationSystemName : undefined,
    operationIndex:
      typeof operationIndex === 'number' ? operationIndex : undefined,
    operationPath: readOperationPath(operationPath),
  };
}

/**
 * A frozen copy of a well-formed operation path, or undefined for anything
 * else, so the engine error never shares or trusts the cause's array.
 */
function readOperationPath(
  value: unknown
): readonly IOperationPathEntry[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    return undefined;
  }
  const entries: IOperationPathEntry[] = [];
  for (const entry of value) {
    if (
      entry === null ||
      typeof entry !== 'object' ||
      typeof entry.systemName !== 'string' ||
      typeof entry.index !== 'number'
    ) {
      return undefined;
    }
    entries.push(
      Object.freeze({systemName: entry.systemName, index: entry.index})
    );
  }
  return Object.freeze(entries);
}

function describeCause(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

// ─────────────────────────────────────────────────────────────────────────────
// Type Guards
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Type guard to check if a position source supports seeking.
 */
function isSeekable(
  source: IPositionSource
): source is IPositionSource & ISeekable {
  return 'seek' in source && typeof (source as ISeekable).seek === 'function';
}

/**
 * Maps position source state to engine play state.
 */
function mapSourceStateToPlayState(
  sourceState: IPositionSource['state']
): 'playing' | 'paused' | 'stopped' {
  switch (sourceState) {
    case 'active':
      return 'playing';
    case 'suspended':
      return 'paused';
    case 'inactive':
      return 'stopped';
  }
}

type ActionMethod =
  | (IEndableAction['start'] & ActionMethodMetadata)
  | (IEndableAction['end'] & ActionMethodMetadata);

interface ActionMethodMetadata {
  id: string;
  isStart: boolean;
  startPosition?: number;
}

/**
 * A start or end of a timeline action at a position on the timeline.
 */
interface IScheduledActionEvent {
  position: number;
  isStart: boolean;
  /**
   * Order among events at the same position: ends (0) before starts (1), so an
   * action ending at 5 is ended before one starting at 5 is started. The end
   * of a zero-length action (2) comes after its own start.
   */
  order: 0 | 1 | 2;
  action: ITimelineAction;
}

/**
 * A start, or the end of a skipped range, that a position update, seek or
 * switch decided on but has not run yet: it is queued in position order and
 * may wait for ends to finish.
 */
interface IPendingStep {
  action: ITimelineAction;
  phase: TActionPhase;
  /** Whether a seek asked for this step, see `IActionRunContext.bySeek` */
  bySeek: boolean;
}

const noop = () => {};
const resolved: Promise<void> = Promise.resolve();

/**
 * The run context of an action the engine itself starts or ends without
 * being a timeline action (init actions): its own root, automatic, so a
 * `navigateToRoute` in it replaces history.
 */
function automaticRun(action: IAction): IActionRunContext {
  return {rootAction: action, automatic: true};
}

/**
 * The run context of a timeline action that a seek starts or ends.
 */
function seekRun(action: IAction): IActionRunContext {
  return {rootAction: action, automatic: true, bySeek: true};
}

/** Default of {@link IEligiusEngineOptions.maxFrameDelta}, in seconds */
const DEFAULT_MAX_FRAME_DELTA = 0.1;

/**
 * A frame scheduler over the global `requestAnimationFrame` and
 * `cancelAnimationFrame`. Both are looked up on every call, not captured.
 *
 * @throws Error when the global `requestAnimationFrame` is missing (Node)
 */
function createGlobalFrameScheduler(): IFrameScheduler {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    throw new Error(
      'EligiusEngine.onFrame: requestAnimationFrame is not available; pass options.frameScheduler'
    );
  }
  return {
    requestFrame: callback => globalThis.requestAnimationFrame(callback),
    cancelFrame: handle => globalThis.cancelAnimationFrame(handle),
  };
}

/**
 * A position source that asks the engine to switch to the previous or next
 * timeline, like KeyboardStepSource in `timeline-switch` mode.
 */
interface ITimelineChangeRequester {
  onTimelineChangeRequest(
    callback: (direction: 'prev' | 'next') => void
  ): (() => void) | void;
}

/**
 * A position source that binds keys and leaves the keys that a
 * KeyboardController of its engine handles to that controller, like
 * KeyboardStepSource.
 */
interface IEngineRootReceiver {
  setEngineRoot(getRoot: () => Element | undefined): void;
}

/**
 * `actionId` of the error the engine emits when a timeline switch that a
 * position source requested fails.
 */
const TIMELINE_CHANGE_REQUEST_ID = 'timeline-change-request';
/** `actionId` of the error of a source whose playback failed */
const PLAYBACK_ID = 'playback';

interface ISignal {
  promise: Promise<void>;
  resolve: () => void;
}

function createSignal(): ISignal {
  let resolve: () => void = noop;
  const promise = new Promise<void>(settle => {
    resolve = settle;
  });
  return {promise, resolve};
}

/**
 * How a transport step reports the route it moves to: the cause and history
 * mode of the `routeChange` it emits.
 */
interface IRouteUpdate {
  readonly cause: TRouteChangeCause;
  readonly history: TRouteHistoryMode;
  /**
   * Cause `'navigate'`: the route navigated to, for the jump events and the
   * reachability check of a route on another timeline
   */
  readonly route?: IResolvedRoute;
}

/** The route update of a public `seek()` */
const SEEK_ROUTE_UPDATE: IRouteUpdate = Object.freeze({
  cause: 'seek',
  history: 'replace',
});

/**
 * How `_switchTimeline` runs. Mode `'switch'` (public `switchTimeline()`,
 * `request-timeline-uri`, keyboard timeline switches) activates the new
 * timeline unless a start, pause, stop or destroy came after the call. Mode
 * `'navigate'` (a cross-timeline `navigate()`) checks that `route` can be
 * reached before it leaves the current timeline, seeks the new source to
 * the route also at 0, and activates it only when `resume` is true.
 */
interface ISwitchOptions extends IRouteUpdate {
  readonly mode: 'switch' | 'navigate';
  /**
   * Mode `'navigate'`: whether to play from the route. True when the engine
   * played when navigate() was called, or with the `play` option.
   */
  readonly resume?: boolean;
  /**
   * Mode `'navigate'`: emit `start` once the route plays, because the
   * navigation started an engine that was not playing.
   */
  readonly announceStart?: boolean;
  /**
   * Mode `'navigate'` with the `play` option: the halt token at the call. A
   * later pause() or stop() changes it, and the navigation does not play.
   */
  readonly haltToken?: number;
}

/** The options of a public `switchTimeline()` */
const SWITCH_OPTIONS: ISwitchOptions = Object.freeze({
  cause: 'switch',
  history: 'replace',
  mode: 'switch',
});

/** The part of a seek that other commands wait for, see `seek()` */
interface ISeekStep {
  source: IPositionSource;
  duration: number;
  /** Settles when the seek's starts have begun */
  reconciled: Promise<void>;
  /** The jump `jumpStart` announced; `_finishSeek` ends it */
  jump: IJump;
  /** `_switchCount` when the seek ran, see `_isCutOffBySwitch` */
  switchCount: number;
  /** Resolves when a switch begins to leave the timeline after the seek ran */
  switchStarted: Promise<void>;
}

/**
 * The end of an action's range. The configuration marks an open-ended range
 * with a negative end; it is read as Infinity without changing the action.
 */
function actionEnd(action: ITimelineAction): number {
  const {end} = action.duration;
  return end < 0 ? Infinity : end;
}

/**
 * Whether the action is in effect at the given position. Ranges are
 * half-open, `[start, end)`, so an action is ended exactly when the playhead
 * reaches its end, which matches what the position callback does.
 */
function coversPosition(action: ITimelineAction, position: number) {
  return action.duration.start <= position && position < actionEnd(action);
}

/**
 * Index of the first event whose position is greater than `position`.
 */
function upperBound(events: IScheduledActionEvent[], position: number) {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (events[middle].position <= position) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * The routes of one timeline, sorted by position, with their positions in a
 * parallel array for the binary search.
 */
interface IRouteTable {
  positions: number[];
  routes: IResolvedRoute[];
}

/**
 * Index of the last position that is less than or equal to `position`, or
 * -1 when every position is greater (or `position` is NaN).
 */
function lastIndexAtOrBefore(positions: number[], position: number): number {
  let low = 0;
  let high = positions.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (positions[middle] <= position) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low - 1;
}

/**
 * Whether `index` (as returned by {@link lastIndexAtOrBefore}) is still the
 * answer for `position`: `positions[index] <= position < positions[index +
 * 1]`, or `position < positions[0]` for -1.
 */
function bracketsPosition(
  positions: number[],
  index: number,
  position: number
): boolean {
  if (index >= 0 && !(positions[index] <= position)) {
    return false;
  }
  const next = index + 1;
  return next >= positions.length || position < positions[next];
}

function invoke<T>(task: () => Promise<T>): Promise<T> {
  try {
    return task();
  } catch (error) {
    return Promise.reject(error);
  }
}

/**
 * The Eligius timeline engine with explicit, testable API.
 *
 * This engine is responsible for starting and stopping the given timeline provider
 * and triggering the actions associated with positions along the timeline.
 *
 * The engine reports its state through its own event emitter (see
 * {@link EngineEvents}). Mapping those events to eventbus broadcasts, and
 * eventbus commands such as `timeline-play-request` to engine calls, is done
 * by {@link EngineEventbusAdapter}, which {@link EngineFactory.createEngine}
 * connects. An engine constructed directly needs that adapter connected to be
 * driven through the eventbus.
 *
 * Transport commands are serialised: `init()`, `start()`, `seek()`,
 * `switchTimeline()` and the action cleanup of `stop()` run one after the
 * other, in call order; a command called while another one runs waits for
 * it. A later `seek()`, `stop()` or `destroy()` supersedes a `seek()` that
 * has not finished. A later `pause()`, `stop()` or `destroy()` cancels a
 * `start()` that has not activated the timeline yet, and keeps a pending
 * `switchTimeline()` from starting playback. `pause()` and the synchronous
 * part of `stop()` take effect at once. After `destroy()`, pending commands
 * do nothing more and new ones are ignored; a pending `init()` rejects.
 */
export class EligiusEngine implements IEligiusEngine {
  /**
   * Per timeline URI, every start and end of its timeline actions, sorted once
   * by position. Position updates process the slice between the previous and
   * the current position with a binary search, so tick cost does not depend on
   * the number of actions.
   */
  private _timelineSchedules: Map<string, IScheduledActionEvent[]> = new Map();
  private _timelineLookupCache: Map<string, IResolvedTimelineConfiguration> =
    new Map();
  private _eventbusRemovers: TEventbusRemover[] = [];
  private _currentTimelineUri: string = '';

  // Decomposed timeline provider components
  private _activePositionSource: IPositionSource | undefined = undefined;
  private _activeContainerProvider: IContainerProvider | undefined = undefined;
  private _activePlaylist: IPlaylist | undefined = undefined;
  /** The engine root, looked up once when the layout is created */
  private _engineRoot: JQuery<HTMLElement> | undefined = undefined;

  /** Position sources whose callbacks are registered */
  private _wiredSources: Set<IPositionSource> = new Set();
  /** Removes registrations on sources that destroy() must undo */
  private _sourceRemovers: Array<() => void> = [];
  /** Position sources whose init() succeeded */
  private _preparedSources: Set<IPositionSource> = new Set();
  /** Container providers whose init() succeeded */
  private _preparedContainers: Set<IContainerProvider> = new Set();
  /**
   * Sources and container providers whose init() has not settled yet.
   * destroy() leaves them alone; they are destroyed when init() settles.
   */
  private _initializing: Set<object> = new Set();
  /** Init actions whose start resolved, in start order */
  private _startedInitActions: Set<IEndableAction> = new Set();

  private _lastPosition: number = -1;
  /**
   * Set just before a source is activated. The first position it reports is
   * then reconciled like a seek instead of dispatched as an interval from the
   * previous position: a scroll container scrolled while its timeline was not
   * playing would otherwise start and end every action between the previous
   * position and its offset.
   */
  private _reconcileNextPosition = false;
  /** Position updates are ignored while a seek is in progress */
  private _seekDepth = 0;
  /**
   * Seeks (of `seek()` and of a `navigate()` on the current timeline) that
   * are moving the position: from directly before `seekStart` until
   * `_finishSeek` has settled, or until the seek gives up after
   * `seekStart`. Frames are held while it is above 0: `seekComplete` waits
   * for the end operations of the actions the seek ended while a clocked
   * source already runs at the target. A seek that is still queued, or that
   * returns before `seekStart`, is not counted.
   */
  private _pendingSeeks = 0;
  /**
   * The `seek()` and `navigate()` calls that have not settled yet, queued
   * ones included. Holds no frames by itself; see {@link _uncommittedSeek}.
   */
  private _unsettledSeeks = 0;
  /**
   * True while the source stands at the target of a seek that was superseded
   * after the source moved and before the position was committed: no action
   * was reconciled for that position. Frames are held until the seek,
   * navigation or switch that follows commits a position, a `stop()` resets
   * the source, or no `seek()` or `navigate()` call is left unsettled
   * (the superseding command rejected or gave up), so the hold always ends.
   */
  private _uncommittedSeek = false;
  /**
   * True from the deactivation of the previous source until `timelineChange`
   * (or until a switch gives up). Frames are held meanwhile, so none reports
   * the old timeline at its reset position.
   */
  private _switching = false;
  /**
   * The number of switches that started to leave their timeline. A seek whose
   * end operations are still running compares it, see `_isCutOffBySwitch`.
   */
  private _switchCount = 0;
  /**
   * Resolved when a switch begins to leave the timeline: ends the wait of the
   * last seek for its end operations. One per seek, because a promise that
   * lives as long as the engine would collect a reaction for every seek.
   */
  private _seekCutOff: ISignal | undefined;
  /**
   * The duration a clocked source reported at its `'end'` boundary, until it
   * loops, activates again, or a seek, stop, switch or pause follows. While
   * the source is inactive, frames show this position: the `'complete'`
   * frame of a natural end is at the duration while `position` is 0.
   */
  private _endedAt: number | undefined = undefined;
  /**
   * The position of the active source when the engine last activated it.
   * The `'start'` frame is a jump only when this differs from the last
   * delivered frame: a clocked source has moved on by the first frame.
   */
  private _activationPosition: number | undefined = undefined;
  /** Settles when the last scheduled transport command has settled */
  private _transportTail: Promise<void> = resolved;
  /** Transport commands scheduled and not settled yet */
  private _transportPending = 0;
  /**
   * Incremented by seek(), stop() and destroy() (see `_bumpPositionToken`).
   * A seek that sees another value after an await has been superseded.
   */
  private _positionToken = 0;
  /** Resolved and replaced whenever `_positionToken` changes */
  private _positionTokenChanged: ISignal = createSignal();
  /**
   * Incremented by start(), pause(), stop() and destroy(). A pending start()
   * or switchTimeline() only starts playback while it is unchanged.
   */
  private _playToken = 0;
  /**
   * Incremented by every pause() and stop(), also before the first timeline
   * has a position source, when they do nothing else. A `navigate()` with
   * `play` only plays while it is unchanged.
   */
  private _haltToken = 0;
  /**
   * The play token of a `start()` that is scheduled and has not run yet.
   * A `navigate()` called meanwhile counts as called while playing.
   */
  private _scheduledStartToken: number | undefined = undefined;
  /**
   * The switch that is running, and the play token it was called with. While
   * it leaves a timeline no source is active; a `navigate()` called meanwhile
   * counts as called while playing when the switch will resume playback.
   */
  private _runningSwitch:
    | {readonly playToken: number; readonly options: ISwitchOptions}
    | undefined = undefined;
  /**
   * How often the actions of a timeline were brought in line with a position,
   * per timeline URI. An earlier command that still ends the actions of that
   * timeline one by one stops when it changes: the later one has decided
   * which of them stay.
   */
  private _reconciliations: Map<string, number> = new Map();
  /** `navigate()` calls that have not settled; see {@link navigationPending} */
  private _pendingNavigations = 0;
  /**
   * The unsettled `navigate()` calls with history `'push'`; see
   * {@link pushNavigationPending}
   */
  private _pendingPushNavigations = 0;
  private _initCalled = false;
  private _destroyed = false;
  private _destroyPromise: Promise<void> | undefined = undefined;
  /**
   * Starts waiting for ends to settle. Seeking, stopping, switching, cleanup
   * and destroy clear it, which cancels them.
   */
  private _pendingStarts: Map<ITimelineAction, IPendingStep> = new Map();
  /**
   * Ends of skipped ranges that have not run yet: the playhead passed the end
   * of an action whose start was still pending. Cleared together with
   * {@link _pendingStarts}; an entry is also dropped when the playhead moves
   * back before that end.
   */
  private _pendingEnds: Map<ITimelineAction, IPendingStep> = new Map();
  /**
   * Settles when the last batch of steps that waited for ends has run.
   * Later batches wait for it, so starts run in timeline order. Undefined
   * when no batch is waiting.
   */
  private _startGate: Promise<void> | undefined = undefined;
  /** Live `error` subscriptions, to log errors nobody listens to */
  private _errorSubscriptions: Set<object> = new Set();
  private _emitter = new TypedEventEmitter<EngineEvents>();
  /** See {@link IEligiusEngineOptions.maxCatchUp} */
  private readonly _maxCatchUp: number;
  /** See {@link IEligiusEngineOptions.maxFrameDelta} */
  private readonly _maxFrameDelta: number;
  /** See {@link IEligiusEngineOptions.frameScheduler} */
  private readonly _frameScheduler: IFrameScheduler | undefined;
  /** Created on the first onFrame() call */
  private _frameClock: FrameClock | undefined = undefined;
  /**
   * Per timeline URI, its timeline actions by name, each list sorted by
   * start (names are not unique). Built on the first `frame.progress()`
   * lookup for that timeline.
   */
  private _progressIndex: Map<string, Map<string, ITimelineAction[]>> =
    new Map();
  /** The timeline action names of every timeline, built on first need */
  private _allTimelineActionNames: Set<string> | undefined = undefined;
  /** Names `frame.progress()` already warned about */
  private _warnedProgressNames: Set<string> = new Set();
  /** Every configured route in declaration order, frozen in the constructor */
  private readonly _routes: readonly IResolvedRoute[];
  /** The routes by name, built in `_createTimelineLookup` */
  private _routesByName: Map<string, IResolvedRoute> = new Map();
  /**
   * Per timeline URI, its routes sorted by position, built in
   * `_createTimelineLookup`. Timelines without routes have no entry.
   */
  private _routeTables: Map<string, IRouteTable> = new Map();
  /** See {@link currentRoute} */
  private _currentRoute: IResolvedRoute | undefined = undefined;
  /** The table `_routeIndex` belongs to */
  private _routeIndexTable: IRouteTable | undefined = undefined;
  /**
   * Index of the current route in `_routeIndexTable`, -1 before its first
   * route. Lets a position update inside the same route skip the search.
   */
  private _routeIndex = -1;
  /** The id of the last jump announced with `jumpStart` */
  private _jumpCount = 0;
  /**
   * The jumps announced with `jumpStart` whose `jumpEnd` has not been
   * emitted yet. {@link _endJump} removes a jump before it emits, so a jump
   * ends once; `destroy()` clears it.
   */
  private _openJumps: Set<IJump> = new Set();

  // ─────────────────────────────────────────────────────────────────────────
  // STATE (synchronous reads) - IEligiusEngine interface
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Current timeline position in seconds (supports fractional values); 0
   * when no timeline is active (before init() and after destroy())
   */
  get position(): number {
    return this._activePositionSource?.getPosition() ?? 0;
  }

  /** Timeline duration in seconds, undefined if not yet available */
  get duration(): number | undefined {
    return this._activePositionSource?.getDuration();
  }

  /** Current playback state (derived from position source state) */
  get playState(): 'playing' | 'paused' | 'stopped' {
    if (!this._activePositionSource) {
      return 'stopped';
    }
    return mapSourceStateToPlayState(this._activePositionSource.state);
  }

  /** URI of the currently active timeline */
  get currentTimelineUri(): string {
    return this._currentTimelineUri;
  }

  /** Container element for the active timeline provider */
  get container(): JQuery<HTMLElement> | undefined {
    return this._activeContainerProvider?.getContainer();
  }

  /**
   * Root element of the engine (container selector). From init() until
   * destroy() the same jQuery instance is returned.
   */
  get engineRoot(): JQuery<HTMLElement> {
    return this._engineRoot ?? $(this.configuration.containerSelector);
  }

  /**
   * Every configured route, in declaration order (frozen). Available from
   * construction, so adapters that connect before init() can read it.
   */
  get routes(): readonly IResolvedRoute[] {
    return this._routes;
  }

  /**
   * The route of the current timeline with the greatest position at or
   * before the committed position; undefined before init() completes,
   * before the timeline's first route and on timelines without routes. A
   * natural end keeps the route. Changes are emitted as `routeChange`.
   */
  get currentRoute(): IResolvedRoute | undefined {
    return this._currentRoute;
  }

  /**
   * Whether a `navigate()` call has not settled yet (queued, running, or
   * superseded but not yet resolved). The route history adapter reads it on
   * `initialized`, so a navigation started during init wins over the
   * initial URL hash.
   */
  get navigationPending(): boolean {
    return this._pendingNavigations > 0;
  }

  /**
   * Whether a `navigate()` call with history `'push'` (the default, used
   * for user input) has not settled yet. The route history adapter reads it
   * on `initialized`: such a navigation (a click while init actions load)
   * wins over the initial URL hash. Navigations with history `'replace'`
   * or `'none'` (a `navigateToRoute` in an init action or in an event
   * action on the engine's own `'init'` route change) do not: the deep
   * link still runs after them.
   */
  get pushNavigationPending(): boolean {
    return this._pendingPushNavigations > 0;
  }

  /**
   * @param configuration - The resolved engine configuration
   * @param eventbus - The eventbus, used for the callback-style state queries
   * @param timelineProviders - Timeline providers per timeline type
   * @param localeManager - The locale manager, destroyed with the engine
   * @param timelineProvidersByUri - Optional timeline providers per timeline
   * URI. When a timeline's URI has an entry it is used instead of the
   * provider for its type, so timelines of the same type can each have their
   * own position source (and duration).
   * @param localesReady - Optional promise that settles when externally
   * referenced (`$ref`) locales have been loaded into the locale manager.
   * {@link init} waits for it before running init actions, so labels can be
   * translated, and rejects if loading failed.
   * @param options - Optional engine options
   * @throws Error when an option is invalid
   */
  constructor(
    private configuration: IResolvedEngineConfiguration,
    private eventbus: IEventbus,
    private timelineProviders: Record<TimelineTypes, ITimelineProviderInfo>,
    private localeManager: ILocaleManager,
    private timelineProvidersByUri?: Record<string, ITimelineProviderInfo>,
    private localesReady?: Promise<void>,
    options?: IEligiusEngineOptions
  ) {
    const maxCatchUp = options?.maxCatchUp ?? Infinity;
    if (typeof maxCatchUp !== 'number' || !(maxCatchUp > 0)) {
      throw new Error(
        `EligiusEngine: options.maxCatchUp must be a positive number of seconds, got ${String(maxCatchUp)}`
      );
    }
    this._maxCatchUp = maxCatchUp;

    const maxFrameDelta = options?.maxFrameDelta ?? DEFAULT_MAX_FRAME_DELTA;
    if (
      typeof maxFrameDelta !== 'number' ||
      !Number.isFinite(maxFrameDelta) ||
      !(maxFrameDelta > 0)
    ) {
      throw new Error(
        `EligiusEngine: options.maxFrameDelta must be a positive finite number of seconds, got ${String(maxFrameDelta)}`
      );
    }
    this._maxFrameDelta = maxFrameDelta;
    this._frameScheduler = options?.frameScheduler;
    this._routes = Object.freeze([...(configuration.routes ?? [])]);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // EVENTS - IEligiusEngine interface
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Subscribe to engine events.
   *
   * Errors of timeline actions that the engine starts or ends on its own are
   * reported through the `error` event; while it has no subscribers they are
   * logged with `console.error` instead. A subscription made with
   * `{forwardOnly: true}` (EngineEventbusAdapter makes one to broadcast
   * `engine-error`) does not count as a subscriber.
   *
   * @param event - Event name
   * @param handler - Event handler
   * @param options - Optional subscription options
   * @returns Unsubscribe function
   */
  on<K extends keyof EngineEvents>(
    event: K,
    handler: (...args: EngineEvents[K]) => void,
    options?: IEngineEventSubscriptionOptions
  ): () => void {
    const unsubscribe = this._emitter.on(event, handler);
    if (event !== 'error' || options?.forwardOnly) {
      return unsubscribe;
    }

    const subscription = {};
    this._errorSubscriptions.add(subscription);
    return () => {
      this._errorSubscriptions.delete(subscription);
      unsubscribe();
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // FRAMES - IEligiusEngine interface
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Subscribe to display frames; see {@link IEligiusEngine.onFrame}.
   *
   * The first call creates the engine's frame clock and, without
   * {@link IEligiusEngineOptions.frameScheduler}, looks up the global
   * `requestAnimationFrame`. Clocked sources (RAF, video) report the position
   * at the frame time through `getFramePosition`; other sources report
   * `getPosition()`.
   *
   * @param handler - Called synchronously once per delivered frame
   * @param options - Phase and change filter
   * @returns A function that removes the handler; a no-op after `destroy()`
   * @throws Error when no frame scheduler was given and the global
   * `requestAnimationFrame` is missing
   */
  onFrame(
    handler: TFrameHandler,
    options?: IFrameSubscriptionOptions
  ): () => void {
    if (this._destroyed) {
      return noop;
    }
    return this._getFrameClock().subscribe(handler, options);
  }

  /**
   * Requests one `invalidate` frame for the subscribers; see
   * {@link IEligiusEngine.requestFrame}. While playing, the next frame comes
   * anyway as a plain `frame`, delivered to `onlyOnChange` subscribers also
   * at an unchanged position. Does nothing without subscribers or after
   * `destroy()`.
   */
  requestFrame(): void {
    if (this._destroyed) {
      return;
    }
    this._frameClock?.request('invalidate');
  }

  private _getFrameClock(): FrameClock {
    if (this._frameClock) {
      return this._frameClock;
    }
    const scheduler = this._frameScheduler ?? createGlobalFrameScheduler();
    const clock = new FrameClock(this._createFrameClockHost(), scheduler, {
      maxFrameDelta: this._maxFrameDelta,
    });
    this._frameClock = clock;
    // created during playback: frames run from the first subscriber on
    if (this._activePositionSource?.state === 'active') {
      clock.setRunning(true);
    }
    return clock;
  }

  /**
   * The engine side of the frame clock. Created once; its methods are called
   * every frame and do not allocate.
   */
  private _createFrameClockHost(): IFrameClockHost {
    return {
      readPosition: time => {
        const source = this._activePositionSource;
        if (!source || this._isHoldingFrames()) {
          return undefined;
        }
        if (source.state === 'inactive' && this._endedAt !== undefined) {
          // a natural end: the timeline rests at its duration
          return this._endedAt;
        }
        if (!isFramePositionSource(source)) {
          return source.getPosition();
        }
        // A frame before the wrap tick of the same display frame runs past
        // the duration; it shows the duration until the source wraps.
        const position = source.getFramePosition(time);
        const duration = source.getDuration();
        // a duration that is not known yet (NaN) does not cap
        return Number.isNaN(duration) ? position : Math.min(position, duration);
      },
      isPlaying: () => this._activePositionSource?.state === 'active',
      duration: () => this._activePositionSource?.getDuration() ?? 0,
      timelineUri: () => this._currentTimelineUri,
      progress: (name, position) => this._getFrameProgress(name, position),
    };
  }

  /**
   * The progress of the timeline action called `name` on the current
   * timeline at `position`. With several actions of that name, the one with
   * the greatest start at or before `position` counts, or the first one
   * when none has started. Runs every frame: after the index of the
   * timeline is built, a lookup does not allocate.
   *
   * @returns The progress, or `undefined` when the current timeline has no
   * action with that name (warned once per name when no timeline has one)
   */
  private _getFrameProgress(name: string, position: number) {
    const actions = this._getProgressIndex(this._currentTimelineUri).get(name);
    if (!actions) {
      this._warnUnknownProgressName(name);
      return undefined;
    }
    let action = actions[0];
    for (let i = 1; i < actions.length; i++) {
      if (actions[i].duration.start > position) {
        break;
      }
      action = actions[i];
    }
    const duration = this._activePositionSource?.getDuration() ?? 0;
    return getActionProgress(action.duration, position, duration);
  }

  private _getProgressIndex(uri: string): Map<string, ITimelineAction[]> {
    let index = this._progressIndex.get(uri);
    if (index) {
      return index;
    }
    index = new Map();
    for (const action of this._getTimelineActionsForUri(uri)) {
      const named = index.get(action.name);
      if (named) {
        named.push(action);
      } else {
        index.set(action.name, [action]);
      }
    }
    // Array.prototype.sort is stable: equal starts keep configuration order
    for (const named of index.values()) {
      named.sort((a, b) => a.duration.start - b.duration.start);
    }
    this._progressIndex.set(uri, index);
    return index;
  }

  /**
   * Warns once per name that no timeline has a timeline action called
   * `name`. A name that only another timeline has is not a mistake: it
   * returns `undefined` silently.
   */
  private _warnUnknownProgressName(name: string) {
    if (this._warnedProgressNames.has(name)) {
      return;
    }
    if (!this._allTimelineActionNames) {
      const names = new Set<string>();
      for (const timeline of this._timelineLookupCache.values()) {
        for (const action of timeline.timelineActions) {
          names.add(action.name);
        }
      }
      this._allTimelineActionNames = names;
    }
    if (this._allTimelineActionNames.has(name)) {
      return;
    }
    this._warnedProgressNames.add(name);
    const suggestion = formatDidYouMean(
      findClosestNames(name, [...this._allTimelineActionNames])
    );
    console.warn(
      `EligiusEngine: frame.progress('${name}'): no timeline has a timeline action with this name; it returns undefined.${suggestion ? ` ${suggestion}` : ''}`
    );
  }

  /**
   * True while the position the source reports does not match the actions
   * that were dispatched or reconciled for it: a seek is moving the position
   * (from `seekStart` until it has settled), a source is seeking, a switch
   * has deactivated the previous source and not announced the new timeline
   * yet, or a superseded seek left the source at a position nothing was
   * reconciled for. A command that is only queued, a source that is still
   * initialising and a source that is activating hold nothing: the timeline
   * on screen keeps its frames meanwhile.
   */
  private _isHoldingFrames(): boolean {
    return (
      this._pendingSeeks > 0 ||
      this._seekDepth > 0 ||
      this._switching ||
      this._uncommittedSeek
    );
  }

  /**
   * Called whenever a hold may have ended (a seek settled or gave up, a
   * switch ended, a `seek()` or `navigate()` call settled): delivers a
   * frame cause that a hold kept pending while the clock was idle.
   */
  private _releaseFrameHold(): void {
    if (!this._isHoldingFrames()) {
      this._frameClock?.releaseHold();
    }
  }

  /**
   * Ends the frame hold of one seek, started in `_seekSourceAndReconcile`.
   */
  private _endSeekHold(): void {
    this._pendingSeeks--;
    this._releaseFrameHold();
  }

  /**
   * Called when a `seek()` or `navigate()` call has settled, however it
   * ended. Once none is left, nothing can commit the position a superseded
   * seek left behind, so that hold ends too.
   */
  private _settleSeekCall(): void {
    this._unsettledSeeks--;
    if (this._unsettledSeeks === 0) {
      this._uncommittedSeek = false;
    }
    this._releaseFrameHold();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PLAYBACK COMMANDS - IEligiusEngine interface
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Start playback.
   *
   * Waits for transport commands called earlier (for example the action
   * cleanup of `stop()`). Emits `start` once the timeline plays; not when it
   * already did, or when `pause()`, `stop()` or `destroy()` came first.
   *
   * @throws If autoplay is blocked (video provider)
   */
  start(): Promise<void> {
    if (this._destroyed) {
      return resolved;
    }
    const token = ++this._playToken;
    this._scheduledStartToken = token;
    return this._schedule(() => this._start(token));
  }

  private async _start(token: number): Promise<void> {
    if (this._scheduledStartToken === token) {
      this._scheduledStartToken = undefined;
    }
    const source = this._activePositionSource;
    if (
      !source ||
      this._destroyed ||
      token !== this._playToken ||
      source.state === 'active'
    ) {
      return;
    }

    this._reconcileNextPosition = true;
    this._activationPosition = source.getPosition();
    await source.activate();
    this._announceStart(source);
  }

  /**
   * Emits `start` when the source plays: activate() also resolves when a
   * pause(), stop() or destroy() superseded it.
   */
  private _announceStart(source: IPositionSource): void {
    if (
      !this._destroyed &&
      source === this._activePositionSource &&
      this.playState === 'playing'
    ) {
      this._emitter.emit('start');
    }
  }

  /**
   * Pause playback. Emits `pause` when the timeline was playing. A `start()`
   * that has not activated the timeline yet is cancelled.
   *
   * Clocked sources (RAF, video) move to the exact paused time on suspend
   * without emitting it. The engine then dispatches up to that position, so
   * the actions whose start or end lies between the last tick and the paused
   * time are started or ended now, and emits `time` before `pause`. While
   * paused, `position`, the `time` listeners and the started actions agree,
   * and resuming from the same position starts or ends nothing again.
   */
  pause(): void {
    this._haltToken++;
    // Before the check: during init there is no source yet, but a start()
    // can be waiting
    this._playToken++;
    const source = this._activePositionSource;
    if (!source || this._destroyed) {
      return;
    }

    if (source.state !== 'active') {
      return;
    }
    this._endedAt = undefined;
    source.suspend();
    this._onTimeHandler(source.getPosition());
    this._emitter.emit('pause');
    this._frameClock?.request('pause');
  }

  /**
   * Stop playback and reset to the beginning.
   *
   * The position source is deactivated and the 'stop' event is emitted
   * synchronously; a pending `start()` or `seek()` is cancelled. The active
   * timeline actions are then ended, after transport commands called
   * earlier; the returned promise resolves when their end operations have
   * finished, or earlier when a later `seek()` or `stop()` takes over.
   * Called while `switchTimeline()` or `navigate()` changes the timeline, it
   * resets the new timeline: that change still completes.
   * A `start()` called after `stop()` waits for it. Errors in end
   * operations are reported through the `error` event, not rethrown.
   */
  stop(): Promise<void> {
    this._haltToken++;
    // Also when there is no source yet, see pause()
    this._playToken++;
    const source = this._activePositionSource;
    if (!source || this._destroyed) {
      return resolved;
    }

    const token = this._bumpPositionToken();
    this._endedAt = undefined;
    // the source is reset: a superseded seek's position is gone with it
    this._uncommittedSeek = false;
    source.deactivate();
    this._lastPosition = -1;
    this._cancelPendingStarts();
    this._emitter.emit('stop');
    this._updateRoute(0, 'stop', 'replace');
    this._frameClock?.request('stop');

    return this._schedule(() => {
      this._resetMovedTimeline();
      return this._waitUnlessSuperseded(
        this._endActiveActionsReporting(),
        token
      );
    });
  }

  /**
   * The queued part of `stop()`: a command that was still running at the call
   * (a timeline switch) has moved the timeline since. Resets it as `stop()`
   * did with the one that was current then, so that the next `start()` begins
   * at the beginning and starts its actions.
   */
  private _resetMovedTimeline(): void {
    if (this._destroyed || this._lastPosition === -1) {
      return;
    }
    this._activePositionSource?.deactivate();
    this._lastPosition = -1;
    this._cancelPendingStarts();
    this._updateRoute(0, 'stop', 'replace');
  }

  /**
   * Seek to a specific position.
   *
   * Ends the active actions that do not cover the position and, once those
   * ends have finished, starts the ones that do. The returned promise
   * resolves when the starts have begun; it does not wait for start
   * operations to finish. Failing actions are reported through the `error`
   * event. Other commands only wait for the source to seek, not for the
   * end operations. A later `seek()` or `stop()` supersedes this one: it
   * then resolves with the position at that moment without emitting
   * `seekComplete`, and its starts that had not run yet are dropped. When a
   * `switchTimeline()` leaves the timeline before the seek's starts have
   * begun, it resolves with the position at that moment (the new timeline's
   * once that is current), also without emitting `seekComplete`.
   *
   * Display frames ({@link onFrame}) are held from `seekStart` until the
   * seek settles, so not while the seek waits for transport commands called
   * earlier. A seek that emits `seekComplete` then delivers one frame with
   * cause `seek` at the target, also while paused. When the seek is
   * superseded after its source moved and before the actions were reconciled
   * for the target, frames stay held until the command that superseded it
   * has committed a position, stopped the timeline or settled.
   *
   * Once the source has reached the target, {@link currentRoute} follows it:
   * a different route emits `routeChange` (cause `seek`, history `replace`)
   * before the actions are reconciled, so before `seekComplete`. A superseded
   * seek that did not reach its target changes no route.
   *
   * A seek that moves the position is a jump: `jumpStart` is emitted directly
   * before `seekStart`, while nothing has changed yet, and `jumpEnd` after
   * `time` (completed), or when the seek was superseded or its source failed
   * to seek (not completed). See {@link IJump}.
   *
   * @param position - Target position in seconds
   * @returns Actual position after seek
   */
  seek(position: number): Promise<number> {
    if (this._destroyed || !Number.isFinite(position) || position < 0) {
      return Promise.resolve(this.position);
    }
    const source = this._activePositionSource;
    if (source && position > source.getDuration()) {
      return Promise.resolve(source.getPosition());
    }

    const token = this._bumpPositionToken();
    // Starts still waiting (including those of a seek this one supersedes)
    // are replaced by this seek's reconciliation.
    this._cancelPendingStarts();
    // Frames are not held yet: the hold starts with seekStart, when the
    // task runs (see _seekSourceAndReconcile).
    this._unsettledSeeks++;
    return this._schedule(() => this._seekSourceAndReconcile(position, token))
      .then(step => (step ? this._finishSeek(step, token) : this.position))
      .finally(() => this._settleSeekCall());
  }

  /**
   * The part of a seek after `_seekSourceAndReconcile`: waits for the starts
   * to begin (unless superseded), then emits `seekComplete`, requests the
   * `'seek'` frame and emits `time` and `jumpEnd` (completed). A seek that
   * was superseded, or whose timeline a switch left, emits `jumpEnd` (not
   * completed) only. Ends the frame hold of the seek, however it settles.
   *
   * @returns The position after the seek
   */
  private async _finishSeek(step: ISeekStep, token: number): Promise<number> {
    try {
      // A switch does not wait for the end operations of this seek. It ends
      // the wait, or the hold would freeze the frames of the new timeline
      // until those operations have finished.
      await this._waitUnlessSuperseded(
        Promise.race([step.reconciled, step.switchStarted]),
        token
      );
      if (!this._destroyed && this._isCutOffBySwitch(step)) {
        return this.position;
      }
      const finalPosition = step.source.getPosition();
      if (!this._isSuperseded(token)) {
        this._emitter.emit('seekComplete', finalPosition, step.duration);
        // delivered once this seek's hold is released below
        this._frameClock?.request('seek');
        this._emitter.emit('time', finalPosition);
        this._endJump(step.jump, true);
      }
      return finalPosition;
    } finally {
      // Superseded, or a switch left the timeline: the jump gave up. Does
      // nothing for a jump that ended above.
      this._endJump(step.jump, false);
      this._endSeekHold();
    }
  }

  /**
   * Whether a timeline switch began to leave the timeline after the seek
   * reached its target. The switch resets the source and drops the starts of
   * the seek at once, but it only replaces the source when the end operations
   * of the timeline have finished, and a later switch may come back to it: so
   * the source does not tell.
   */
  private _isCutOffBySwitch(step: ISeekStep): boolean {
    return step.switchCount !== this._switchCount;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // ROUTES - IEligiusEngine interface
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Navigate to a route: move to its position, reported as a `routeChange`
   * with cause `'navigate'` and the history mode of `options` (default
   * `'push'`).
   *
   * One transport task, scheduled like {@link seek}: it supersedes earlier
   * seeks and navigations that have not started yet, and a later seek,
   * navigation or `stop()` supersedes it (it then resolves without effect).
   * Without `options.play` a navigation never starts the engine: a stopped
   * engine stays stopped; a paused engine stays paused on the same timeline,
   * but a navigation to a route on another timeline leaves it `'stopped'`
   * (the new timeline's source is not activated); a playing engine (or one
   * whose `start()` is still queued) plays on from the route. The play state
   * is taken when `navigate()` is called (an engine that is changing to
   * another timeline, to play on there, is playing); a `start()`, `pause()` or `stop()`
   * called later decides instead. So a navigation
   * called while playing from the end callbacks of a source that then ends
   * on its own (`timelineComplete`, an action at the end) plays on from the
   * route. The task never runs inside the call, not even on an idle engine,
   * so such a source has deactivated itself before the task seeks it.
   *
   * With `options.play` the engine plays from the route whatever the play
   * state was, on the same or another timeline, and emits `start` when it
   * was not playing. A `pause()` or `stop()` called after `navigate()` still
   * wins, and a navigation that is superseded does not play.
   *
   * When the task runs, a route on the current timeline is a seek. The
   * route is committed before the actions are reconciled, so the event
   * order is `jumpStart`, `seekStart`, `routeChange`, `seekComplete`, `time`,
   * `jumpEnd`, and source ticks that arrive while slow end operations settle
   * do not announce the route again. Navigating to the current route rewinds
   * to its start without a `routeChange` (the jump events are emitted, with
   * kind `'navigate'` and the route name, see {@link IJump}), and an active
   * action covering the start is not restarted.
   *
   * A route on another timeline is a timeline switch: once the new
   * timeline's source has initialised and the route is known to be
   * reachable, `jumpStart` is emitted (kind `'navigate'`, with the route
   * name), the current timeline is deactivated and its actions ended,
   * the new source is seeked to the route (also to 0, when it was left
   * elsewhere), `timelineChange` and then `routeChange` are emitted, the
   * actions covering the route are started, `jumpEnd` is emitted, and the
   * new source is activated only when the engine was playing or with
   * `options.play`. A switch that has started is
   * not superseded by a later navigation: it completes, reports its own
   * route, and the later navigation runs after it.
   *
   * Display frames ({@link onFrame}) are held only while the position
   * moves. On the current timeline that is from `seekStart` until the seek
   * has settled, like {@link seek}; the `seek` frame at the route is then
   * delivered, also when the activation that `options.play` asks for has
   * not resolved yet. For a route on another timeline it is from the
   * deactivation of the current timeline until `timelineChange`, like
   * {@link switchTimeline}. Frames are not held while the navigation waits
   * in the queue, while the new timeline's source initialises (the current
   * timeline keeps playing and drawing meanwhile), or while a source
   * activates.
   *
   * Never await it from an operation or an init action: the navigation
   * waits for the running transport command, which waits for that
   * operation (a deadlock).
   *
   * @param name - The route name
   * @param options - The history mode to report, and whether to play
   * @returns Resolves once the seek has settled (and, when the navigation
   * plays, the source is activated); resolves without effect
   * after `destroy()` or when superseded before it ran
   * @throws Error (rejects) before `init()`, for an unknown route name
   * (with a "did you mean" hint), when the route lies beyond the duration of
   * its timeline's source at run time, or that source cannot seek and the
   * route is not at 0 (in both cases nothing changes), and with the
   * activation error when the navigation plays and the source fails to
   * activate (autoplay blocked: the route has been reached and announced by
   * then)
   *
   * @example
   * ```ts
   * nextButton.addEventListener('click', () => {
   *   engine.navigate('chapter-2').catch(console.error);
   * });
   * ```
   */
  navigate(name: string, options?: INavigateOptions): Promise<void> {
    if (this._destroyed) {
      return resolved;
    }
    if (!this._initCalled) {
      return Promise.reject(
        new Error(
          `EligiusEngine.navigate('${name}'): the engine is not initialised, call init() first`
        )
      );
    }
    const route = this._routesByName.get(name);
    if (!route) {
      return Promise.reject(this._unknownRouteError(name));
    }

    // The play state is decided now, not when the task runs: a source that
    // ends naturally deactivates itself in the callback that may have called
    // this. A start() still waiting in the queue counts as playing, and so
    // does a switch that will play on once it has left its timeline.
    const running = this._runningSwitch;
    const playing =
      this.playState === 'playing' ||
      this._scheduledStartToken === this._playToken ||
      (running !== undefined &&
        this._mayPlay(running.playToken, running.options));
    const play = options?.play === true;
    const switchOptions: ISwitchOptions = {
      cause: 'navigate',
      history: options?.history ?? 'push',
      mode: 'navigate',
      resume: playing || play,
      announceStart: play && !playing,
      haltToken: play ? this._haltToken : undefined,
      route,
    };
    const playToken = this._playToken;
    const token = this._bumpPositionToken();
    // Starts still waiting are not cancelled yet: the navigation may turn out
    // to be impossible, and then nothing changes. The task cancels them when
    // it moves the position. Frames are not held yet, and a natural end keeps showing its
    // duration: the hold starts when the task moves the position (seekStart
    // on this timeline, the deactivation of this timeline for another one).
    this._unsettledSeeks++;
    this._pendingNavigations++;
    const push = switchOptions.history === 'push';
    if (push) {
      this._pendingPushNavigations++;
    }
    return this._schedule(() =>
      this._navigate(route, token, playToken, switchOptions)
    ).finally(() => {
      this._pendingNavigations--;
      if (push) {
        this._pendingPushNavigations--;
      }
      this._settleSeekCall();
    });
  }

  /**
   * The navigate task. Decides at run time between a seek on the current
   * timeline and a switch to the route's timeline. A switch that has
   * started is not superseded: it completes and reports its own route.
   */
  private async _navigate(
    route: IResolvedRoute,
    token: number,
    playToken: number,
    options: ISwitchOptions
  ): Promise<void> {
    // Never run inside the caller, which _schedule would do on an idle
    // queue: a source that ends naturally (RAF, video) calls back
    // (timelineComplete, the actions at its end) before it deactivates
    // itself, and that deactivation would reset a seek made here.
    await resolved;
    const source = this._activePositionSource;
    if (!source || this._isSuperseded(token)) {
      return;
    }
    if (options.announceStart && this.playState === 'playing') {
      // An earlier command started the engine while this one was queued
      options = {...options, announceStart: false};
    }
    if (route.timelineUri !== this._currentTimelineUri) {
      const timelineConfig = this._timelineLookupCache.get(route.timelineUri);
      if (!timelineConfig) {
        throw new Error(
          `EligiusEngine.navigate('${route.name}'): route '${route.name}' is on timeline '${route.timelineUri}', which is not configured`
        );
      }
      await this._switchTimeline(
        timelineConfig,
        route.position,
        playToken,
        options
      );
      return;
    }

    this._assertRouteReachable(route, source);
    const step = await this._seekSourceAndReconcile(
      route.position,
      token,
      options
    );
    if (!step) {
      return;
    }
    // The frame hold of the seek ends here, before the activation: the
    // 'seek' frame at the route does not wait for a slow activate().
    await this._finishSeek(step, token);
    // A source that ended naturally after navigate() was called while
    // playing (the call came from its end callback) plays on from the route,
    // and so does a paused or stopped one with the play option.
    if (
      this._mayPlay(playToken, options) &&
      !this._isSuperseded(token) &&
      step.source === this._activePositionSource &&
      step.source.state !== 'active'
    ) {
      this._reconcileNextPosition = true;
      this._activationPosition = step.source.getPosition();
      await step.source.activate();
      if (options.announceStart) {
        this._announceStart(step.source);
      }
    }
  }

  /**
   * Whether a switch or navigation still has to play once it has reached its
   * position: nothing called since then decided otherwise.
   */
  private _mayPlay(playToken: number, options: ISwitchOptions): boolean {
    return (
      !this._destroyed &&
      playToken === this._playToken &&
      (options.mode === 'switch' || options.resume === true) &&
      (options.haltToken === undefined || options.haltToken === this._haltToken)
    );
  }

  /**
   * Throws when `source` cannot reach the route: the route lies beyond its
   * duration, or the source cannot seek and the route is not at 0.
   */
  private _assertRouteReachable(
    route: IResolvedRoute,
    source: IPositionSource
  ): void {
    const duration = source.getDuration();
    if (route.position > duration) {
      throw new Error(
        `EligiusEngine.navigate('${route.name}'): route '${route.name}' at ${route.position}s is beyond the timeline duration of ${duration}s of timeline '${route.timelineUri}'`
      );
    }
    if (route.position > 0 && !isSeekable(source)) {
      throw new Error(
        `EligiusEngine.navigate('${route.name}'): route '${route.name}' at ${route.position}s cannot be reached: the position source of timeline '${route.timelineUri}' cannot seek`
      );
    }
  }

  private _unknownRouteError(name: string) {
    const known = [...this._routesByName.keys()];
    const suggestion = formatDidYouMean(findClosestNames(name, known));
    return new Error(
      `EligiusEngine.navigate('${name}'): unknown route. ${
        suggestion ? `${suggestion} ` : ''
      }Known routes: ${
        known.length
          ? known.map(routeName => `'${routeName}'`).join(', ')
          : '(none)'
      }`
    );
  }

  /**
   * The part of a seek that other transport commands wait for: seeking the
   * source and deciding which actions to end and start. Resolves with the
   * reconciliation still running, or undefined when the seek did not happen.
   * The route at the target is updated before the reconciliation starts, so
   * no position update dispatched while it settles reports the route first.
   *
   * The frame hold of the seek starts here, directly before `seekStart`: a
   * seek that returns earlier holds nothing. A returned step keeps the hold
   * until `_finishSeek` ends it; when no step is returned (superseded while
   * the source seeked, or the source failed to seek) it has ended already.
   *
   * The jump starts here too: `jumpStart` is emitted directly before the
   * hold and `seekStart`, while the source and the actions are untouched. A
   * returned step carries the jump for `_finishSeek` to end; when no step is
   * returned after `jumpStart`, `jumpEnd` (not completed) was emitted.
   */
  private async _seekSourceAndReconcile(
    position: number,
    token: number,
    route: IRouteUpdate = SEEK_ROUTE_UPDATE
  ): Promise<ISeekStep | undefined> {
    const source = this._activePositionSource;
    if (!source || this._isSuperseded(token)) {
      return undefined;
    }
    const currentPosition = source.getPosition();
    const duration = source.getDuration();
    if (position > duration) {
      return undefined;
    }

    const navigating = route.cause === 'navigate';
    const jump = this._startJump(
      navigating ? 'navigate' : 'seek',
      currentPosition,
      this._currentTimelineUri,
      position,
      navigating ? route.route?.name : undefined
    );
    if (this._isSuperseded(token)) {
      // A jumpStart listener destroyed the engine, or called seek(),
      // navigate() or stop(): nothing was touched, so nothing is seeked.
      this._endJump(jump, false);
      return undefined;
    }

    // The position moves from here on. A natural end stops showing its
    // duration now, not at the call: until this point the timeline rested.
    this._pendingSeeks++;
    this._endedAt = undefined;
    let step: ISeekStep | undefined;
    try {
      this._emitter.emit('seekStart', position, currentPosition, duration);
      this._cancelPendingStarts();

      await this._seekSource(source, position);
      if (this._isSuperseded(token)) {
        // The source may stand at the target, with the actions of the
        // previous position. Another seek() or navigate() call is unsettled
        // (the one that superseded this seek): frames stay held until it
        // commits a position or settles. After a stop() or destroy() none
        // is needed: the source was reset, or no frame is delivered.
        this._uncommittedSeek =
          !this._destroyed && isSeekable(source) && this._unsettledSeeks > 1;
        return undefined;
      }
      // The seek target is reconciled below; the position update the source
      // emits for it (now, or when it resumes) must not dispatch actions
      // again.
      this._lastPosition = position;
      this._uncommittedSeek = false;
      this._updateRoute(position, route.cause, route.history);
      const reconciled = this._reconcileActions(
        this._currentTimelineUri,
        position,
        !navigating
      );
      this._seekCutOff = createSignal();
      step = {
        source,
        duration,
        reconciled,
        jump,
        switchCount: this._switchCount,
        switchStarted: this._seekCutOff.promise,
      };
      return step;
    } finally {
      if (!step) {
        // superseded while the source seeked, or the source failed to seek
        this._endJump(jump, false);
        this._endSeekHold();
      }
    }
  }

  /**
   * Creates the next jump from the current timeline and emits `jumpStart`.
   * Called while nothing has changed yet. A listener may destroy the engine
   * or call a transport command: the caller checks that afterwards and ends
   * the jump with {@link _endJump} whatever happens.
   *
   * @param kind - What moves the position
   * @param fromPosition - The position of the current source
   * @param toTimelineUri - The timeline the jump goes to
   * @param toPosition - The position the jump goes to
   * @param routeName - The route navigated to, for kind `'navigate'`
   * @returns The frozen jump
   */
  private _startJump(
    kind: IJump['kind'],
    fromPosition: number,
    toTimelineUri: string,
    toPosition: number,
    routeName?: string
  ): IJump {
    const jump: IJump = Object.freeze({
      id: ++this._jumpCount,
      kind,
      fromTimelineUri: this._currentTimelineUri,
      fromPosition,
      toTimelineUri,
      toPosition,
      ...(routeName === undefined ? undefined : {routeName}),
    });
    this._openJumps.add(jump);
    this._emitter.emit('jumpStart', jump);
    return jump;
  }

  /**
   * Emits `jumpEnd` for a jump that {@link _startJump} announced: at most
   * once per jump, and never after `destroy()`.
   *
   * @param jump - The jump to end
   * @param completed - Whether the jump reached its target
   */
  private _endJump(jump: IJump, completed: boolean): void {
    if (!this._openJumps.delete(jump) || this._destroyed) {
      return;
    }
    this._emitter.emit('jumpEnd', jump, completed);
  }

  private _isSuperseded(positionToken: number) {
    return this._destroyed || positionToken !== this._positionToken;
  }

  /**
   * Increments the position token, which supersedes running seeks and
   * releases the waits of `_waitUnlessSuperseded`.
   *
   * @returns The new token
   */
  private _bumpPositionToken(): number {
    this._positionToken++;
    const changed = this._positionTokenChanged;
    this._positionTokenChanged = createSignal();
    changed.resolve();
    return this._positionToken;
  }

  /**
   * Waits for `work`, unless the position token changes first (a later
   * seek, stop or destroy), so a slow or hung end operation cannot hold up
   * the commands that follow.
   */
  private _waitUnlessSuperseded(
    work: Promise<void>,
    token: number
  ): Promise<void> {
    if (this._isSuperseded(token)) {
      return resolved;
    }
    return Promise.race([work, this._positionTokenChanged.promise]);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // TIMELINE MANAGEMENT - IEligiusEngine interface
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Switch to a different timeline.
   *
   * First initialises the new timeline's position source and container
   * provider on first use. If that fails, the current timeline is left as it
   * was and the promise rejects, so a later call retries. Then it ends the
   * active actions of the current timeline, activates the new timeline,
   * seeks it to `position`, emits `timelineChange`, starts the actions that
   * cover that position and starts playback (unless `pause()` or `stop()`
   * was called after this call). The returned promise resolves when
   * playback has started; it does not wait for start operations to finish.
   * Failing actions are reported through the `error` event. Concurrent
   * calls are processed one after the other. Switching to the current
   * timeline does nothing.
   *
   * Display frames ({@link onFrame}) are held from the deactivation of the
   * current timeline until `timelineChange`, which is followed by one frame
   * with cause `switch` for the new timeline (or `start`, when it activates
   * before that frame runs).
   *
   * After `timelineChange`, {@link currentRoute} becomes the new timeline's
   * route at the start position (undefined when it has none there); a
   * different route emits `routeChange` (cause `switch`, history `replace`)
   * before the actions covering that position are started.
   *
   * A switch that leaves the current timeline is a jump (kind `'switch'`):
   * `jumpStart` is emitted once the new timeline's source has initialised,
   * directly before the current timeline is deactivated, and `jumpEnd` when
   * the actions covering the start position have been started, before
   * playback starts. `jumpEnd` reports not completed when the new source
   * failed to seek, or when a `seek()`, `navigate()` or `stop()` was called
   * while the current timeline's end operations were still running. See
   * {@link IJump}.
   *
   * @param uri - Timeline URI to switch to
   * @param position - The starting position. Left out, the timeline starts at
   * 0, or, for a scroll source, where its element is scrolled to
   * @throws Error (rejects) when the engine is not initialised or no timeline
   * has the URI
   */
  switchTimeline(uri: string, position?: number): Promise<void> {
    if (this._destroyed) {
      return resolved;
    }
    if (!this._initCalled) {
      return Promise.reject(
        new Error(
          `EligiusEngine.switchTimeline('${uri}'): the engine is not initialised, call init() first`
        )
      );
    }
    const timelineConfig = this._timelineLookupCache.get(uri);
    if (!timelineConfig) {
      return Promise.reject(this._unknownTimelineError(uri));
    }

    const playToken = this._playToken;
    return this._schedule(() =>
      this._switchTimeline(timelineConfig, position, playToken)
    );
  }

  private _unknownTimelineError(uri: string) {
    const known = [...this._timelineLookupCache.keys()];
    const suggestion = formatDidYouMean(findClosestNames(uri, known));
    return new Error(
      `EligiusEngine.switchTimeline('${uri}'): unknown timeline URI. ${
        suggestion ? `${suggestion} ` : ''
      }Known timelines: ${known.map(name => `'${name}'`).join(', ')}`
    );
  }

  private async _switchTimeline(
    timelineConfig: IResolvedTimelineConfiguration,
    position: number | undefined,
    playToken: number,
    options: ISwitchOptions = SWITCH_OPTIONS
  ): Promise<void> {
    this._runningSwitch = {playToken, options};
    try {
      await this._runSwitch(timelineConfig, position, playToken, options);
    } finally {
      this._runningSwitch = undefined;
    }
  }

  private async _runSwitch(
    timelineConfig: IResolvedTimelineConfiguration,
    position: number | undefined,
    playToken: number,
    options: ISwitchOptions
  ): Promise<void> {
    const previousSource = this._activePositionSource;
    if (
      this._destroyed ||
      !previousSource ||
      this._currentTimelineUri === timelineConfig.uri
    ) {
      return;
    }

    const providerInfo = this._getProviderInfo(timelineConfig);
    if (!providerInfo?.positionSource) {
      throw new Error(
        `EligiusEngine.switchTimeline('${timelineConfig.uri}'): no timeline provider configured for type '${timelineConfig.type}'`
      );
    }
    const source = providerInfo.positionSource;
    const {playlist} = providerInfo;
    if (playlist?.hasItem && !playlist.hasItem(timelineConfig.uri)) {
      throw new Error(
        `EligiusEngine.switchTimeline('${timelineConfig.uri}'): the timeline's playlist has no item '${timelineConfig.uri}'`
      );
    }

    // Initialise first: when that fails (a video that does not load) the
    // current timeline keeps running and a later switch retries.
    await this._prepareProvider(providerInfo);
    if (this._destroyed) {
      return;
    }
    const navigating = options.mode === 'navigate';
    if (navigating && options.route) {
      // Checked before anything changes: a navigation that cannot reach its
      // route leaves the current timeline running.
      this._assertRouteReachable(options.route, source);
    }

    // The jump starts here, while the current timeline is untouched: its
    // source stands where it was and none of its actions was ended.
    const jump = this._startJump(
      navigating ? 'navigate' : 'switch',
      previousSource.getPosition(),
      timelineConfig.uri,
      position ?? 0,
      navigating ? options.route?.name : undefined
    );
    if (this._destroyed) {
      // a jumpStart listener destroyed the engine
      return;
    }

    const previousUri = this._currentTimelineUri;
    // Frames are held until timelineChange: none may show the old timeline
    // at its reset position, or the new one before it is seeked. The clock
    // runs again when the new source activates.
    this._switching = true;
    this._switchCount++;
    this._seekCutOff?.resolve();
    this._seekCutOff = undefined;
    this._endedAt = undefined;
    // the previous source is reset: a superseded seek's position goes with it
    this._uncommittedSeek = false;
    this._frameClock?.setRunning(false);
    // Whether the old timeline's end operations finished before the new
    // timeline took over. A seek(), navigate() or stop() called meanwhile
    // cuts that wait short: the switch goes on, but those operations may
    // still be running, so its jump has not completed.
    let endsSettled = false;
    try {
      previousSource.deactivate();
      this._lastPosition = -1;
      this._cancelPendingStarts();
      const ends = this._endActiveActionsReporting(previousUri);
      // registered before the wait below, so it has run when the wait is over
      void ends.then(() => {
        endsSettled = true;
      });
      await this._waitUnlessSuperseded(ends, this._positionToken);
      if (this._destroyed) {
        return;
      }

      this._activePositionSource = source;
      this._activeContainerProvider = providerInfo.containerProvider;
      this._activePlaylist = providerInfo.playlist;
      this._currentTimelineUri = timelineConfig.uri;
      source.loop = timelineConfig.loop;
      this._passRoutePositions(source, timelineConfig.uri);
      this._activePlaylist?.selectItem(timelineConfig.uri);

      let target = source.getPosition();
      if (navigating) {
        // The route position was checked above. Always seek: a scroll source
        // reports 0 while its element is still scrolled.
        target = position ?? 0;
        await this._seekSource(source, target);
        if (this._destroyed) {
          return;
        }
      } else if (
        position !== undefined &&
        position >= 0 &&
        Number.isFinite(position) &&
        isSeekable(source)
      ) {
        const duration = source.getDuration();
        target =
          Number.isFinite(duration) && duration > 0
            ? Math.min(position, duration)
            : position;
        await this._seekSource(source, target);
        if (this._destroyed) {
          return;
        }
      }

      // The new timeline is active now, so listeners that query the engine
      // get its source, container, duration and position.
      this._switching = false;
      this._emitter.emit('timelineChange', timelineConfig.uri);
      this._frameClock?.request('switch');

      // Start the actions covering the start position here, so the position
      // update that activation emits does not dispatch them a second time.
      this._lastPosition = target;
      this._updateRoute(target, options.cause, options.history);
      await this._reconcileActions(timelineConfig.uri, target);
      // The starts have begun; the source is activated after this. Emits
      // nothing when the engine was destroyed meanwhile.
      this._endJump(jump, endsSettled);
    } finally {
      // the switch gave up early (destroyed, or the source seek failed)
      if (this._switching) {
        this._switching = false;
        this._releaseFrameHold();
      }
      // Not completed. Does nothing for a jump that ended above, or after
      // destroy().
      this._endJump(jump, false);
    }

    if (!this._mayPlay(playToken, options)) {
      return;
    }
    this._reconcileNextPosition = true;
    this._activationPosition = source.getPosition();
    await source.activate();
    if (options.announceStart) {
      this._announceStart(source);
    }
  }

  /**
   * Initializes the engine by creating the HTML layout and the first time line
   * by executing its initActions.
   *
   * @returns The position source of the first timeline
   * @throws Error when the container selector matches nothing (synchronously)
   * @throws Error (rejects) when there are no timelines or no provider for the
   * first timeline, when its source fails to initialise, an init action
   * fails or external locales fail to load, and when the engine is destroyed
   * before init completes
   */
  init(): Promise<IPositionSource> {
    if (this._destroyed) {
      return Promise.reject(
        new Error('EligiusEngine.init(): the engine has been destroyed')
      );
    }

    this._createLayoutTemplate();

    this._removeEventbusListeners();
    this._addEventbusListeners();

    const {timelines} = this.configuration;

    this._currentTimelineUri = timelines?.[0]?.uri ?? '';

    this._createTimelineLookup();
    this._initCalled = true;

    return this._schedule(() => this._initialize());
  }

  private async _initialize(): Promise<IPositionSource> {
    if (this.localesReady) {
      await this.localesReady;
      this._throwIfDestroyed('init()');
    }
    return this._initializeTimelineProvider();
  }

  private _throwIfDestroyed(method: string) {
    if (this._destroyed) {
      throw new Error(
        `EligiusEngine.${method}: the engine was destroyed before it completed`
      );
    }
  }

  private _createLayoutTemplate() {
    const {containerSelector} = this.configuration;
    const container = $(containerSelector);

    if (!container?.length) {
      throw new Error(`Container selector not found: ${containerSelector}`);
    }
    this._engineRoot = container;

    const {layoutTemplate} = this.configuration;

    if (layoutTemplate?.length) {
      // html() drops the jQuery data of the replaced elements, so controllers
      // still attached to them would stay subscribed to the eventbus.
      const errors = detachControllersWithin(
        container.children(),
        this.eventbus
      );
      errors.forEach(error => {
        console.error(
          'EligiusEngine.init(): detaching a controller from the replaced layout failed',
          error
        );
      });
      container.html(layoutTemplate);
    } else {
      console.warn('layoutTemplate is empty, unable to create layout');
    }
  }

  private async _initializeTimelineProvider(): Promise<IPositionSource> {
    if (!this.configuration.timelines?.length) {
      throw new Error('No timelines present');
    }

    const firstTimeline = this.configuration.timelines[0];
    const providerSettings = this._getProviderInfo(firstTimeline);

    if (!providerSettings) {
      throw new Error(
        `No timeline provider configured for type ${firstTimeline.type}`
      );
    }

    if (!providerSettings.positionSource) {
      throw new Error('NO ACTIVE POSITION SOURCE');
    }

    this._lastPosition = -1;
    await this._prepareProvider(providerSettings);
    this._throwIfDestroyed('init()');
    this._activePositionSource = providerSettings.positionSource;
    this._activeContainerProvider = providerSettings.containerProvider;
    this._activePlaylist = providerSettings.playlist;
    providerSettings.positionSource.loop = firstTimeline.loop;
    this._passRoutePositions(
      providerSettings.positionSource,
      firstTimeline.uri
    );
    // a frame subscribed before init was held for want of a source
    this._releaseFrameHold();

    for (const action of this.configuration.initActions ?? []) {
      await action.start(undefined, automaticRun(action));
      if (this._destroyed) {
        // destroy() only ended the init actions that had started before
        await this._runActionMethod(action, 'end', automaticRun(action));
        this._throwIfDestroyed('init()');
      }
      this._startedInitActions.add(action);
    }
    this._updateRoute(
      providerSettings.positionSource.getPosition(),
      'init',
      'none'
    );
    this._emitter.emit('initialized');
    return providerSettings.positionSource;
  }

  /**
   * Tells a source where the routes of the timeline it is about to drive are.
   * Timelines can share a source, so this runs each time one becomes current.
   */
  private _passRoutePositions(source: IPositionSource, uri: string) {
    source.setRoutePositions?.(this._routeTables.get(uri)?.positions ?? []);
  }

  private _getProviderInfo(
    timeline: IResolvedTimelineConfiguration
  ): ITimelineProviderInfo | undefined {
    return (
      this.timelineProvidersByUri?.[timeline.uri] ??
      this.timelineProviders?.[timeline.type]
    );
  }

  /**
   * Initialises the provider's position source and container provider the
   * first time they are used, registering the engine callbacks on the
   * source. A failed init is not remembered, so the next use retries it.
   */
  private async _prepareProvider(providerInfo: ITimelineProviderInfo) {
    await this._prepareSource(providerInfo.positionSource);
    if (this._destroyed) {
      return;
    }
    await this._prepareContainer(
      providerInfo.containerProvider,
      providerInfo.positionSource
    );
  }

  private async _prepareSource(source: IPositionSource) {
    if (this._preparedSources.has(source)) {
      return;
    }
    this._wireSource(source);
    await this._initializeComponent(source, () => source.init());
    if (!this._destroyed) {
      this._preparedSources.add(source);
    }
  }

  /**
   * Registers the engine callbacks on a source, once per source.
   */
  private _wireSource(source: IPositionSource) {
    if (this._wiredSources.has(source)) {
      return;
    }
    this._wiredSources.add(source);

    // Sources stay registered after a switch, so every callback ignores
    // events from sources that are not the active one.
    source.onPosition(position => {
      if (source === this._activePositionSource) {
        this._onTimeHandler(position);
      }
    });
    source.onBoundaryReached(boundary => {
      if (source !== this._activePositionSource) {
        return;
      }
      this._onBoundaryFrame(source, boundary);
      if (boundary === 'end') {
        this._onCompleteCallback();
      } else if (boundary === 'start') {
        this._onRestartCallback();
      }
    });
    source.onActivated(() => {
      if (source === this._activePositionSource) {
        this._onFirstFrameCallback();
      }
    });
    source.onInterrupted?.(error => {
      if (this._destroyed || source !== this._activePositionSource) {
        return;
      }
      if (source.state === 'active') {
        this.pause();
      }
      if (error) {
        this._reportActionError(
          {id: PLAYBACK_ID, name: `play('${this._currentTimelineUri}')`},
          'start',
          error
        );
      }
    });
    this._wireTimelineChangeRequests(source);
    this._wireEngineRoot(source);
  }

  /**
   * Sources that bind keys (KeyboardStepSource) get the engine root, so they
   * leave a key to a KeyboardController of this engine that handles it.
   */
  private _wireEngineRoot(source: IPositionSource) {
    const receiver = source as Partial<IEngineRootReceiver>;
    if (typeof receiver.setEngineRoot === 'function') {
      receiver.setEngineRoot(() => this._engineRoot?.[0]);
    }
  }

  /**
   * Sources that ask for timeline changes (KeyboardStepSource in
   * `timeline-switch` mode) switch to the previous or next configured
   * timeline, from its start. Requests at the first or the last timeline do
   * nothing. A failed switch is reported through the `error` event.
   */
  private _wireTimelineChangeRequests(source: IPositionSource) {
    const requester = source as Partial<ITimelineChangeRequester>;
    if (
      typeof requester.onTimelineChangeRequest !== 'function' ||
      (this.configuration.timelines?.length ?? 0) < 2
    ) {
      // With a single timeline Up/Down keep their default behaviour.
      return;
    }
    const remover = requester.onTimelineChangeRequest(direction => {
      if (this._destroyed || source !== this._activePositionSource) {
        return;
      }
      const uris = (this.configuration.timelines ?? []).map(
        timeline => timeline.uri
      );
      const index = uris.indexOf(this._currentTimelineUri);
      const target = index + (direction === 'next' ? 1 : -1);
      if (index === -1 || target < 0 || target >= uris.length) {
        return;
      }
      const uri = uris[target];
      this.switchTimeline(uri).catch(error => {
        this._reportActionError(
          {id: TIMELINE_CHANGE_REQUEST_ID, name: `switchTimeline('${uri}')`},
          'start',
          error
        );
      });
    });
    if (typeof remover === 'function') {
      this._sourceRemovers.push(remover);
    }
  }

  private async _prepareContainer(
    containerProvider: IContainerProvider | undefined,
    source: IPositionSource
  ) {
    if (
      !containerProvider ||
      (containerProvider as unknown) === source ||
      this._preparedContainers.has(containerProvider)
    ) {
      return;
    }
    await this._initializeComponent(containerProvider, async () => {
      await containerProvider.init?.();
    });
    if (!this._destroyed) {
      this._preparedContainers.add(containerProvider);
    }
  }

  /**
   * Runs a component's init(). When the engine was destroyed meanwhile,
   * destroy() skipped the component, so it is destroyed here.
   */
  private async _initializeComponent(
    component: {destroy?(): void},
    init: () => Promise<void>
  ) {
    this._initializing.add(component);
    try {
      await init();
    } finally {
      this._initializing.delete(component);
      if (this._destroyed) {
        try {
          component.destroy?.();
        } catch (error) {
          console.error(
            'EligiusEngine: destroying a component that finished initialising after destroy() failed',
            error
          );
        }
      }
    }
  }

  /**
   * Turns the boundaries of a playing clocked source (RAF, video) into frame
   * causes: `'end'` records the duration for the `'complete'` frame of a
   * natural end, and the `'start'` that follows it on a wrap requests a
   * `'loop'` frame. Input-driven sources (keyboard, scroll) emit boundaries
   * for Home, End and the page edges while they keep playing; their frames
   * stay ordinary `'frame'` frames.
   */
  private _onBoundaryFrame(source: IPositionSource, boundary: TBoundary) {
    if (source.state !== 'active' || !isFramePositionSource(source)) {
      return;
    }
    if (boundary === 'end') {
      this._endedAt = source.getDuration();
    } else {
      this._endedAt = undefined;
      this._frameClock?.request('loop');
    }
  }

  private _onCompleteCallback() {
    // playState is now derived from position source state
    this._emitter.emit('timelineComplete');
  }

  private _onFirstFrameCallback() {
    // the active source activated: frames run again, starting with 'start'
    this._endedAt = undefined;
    // the position the source activated at, not the one the first frame
    // reads: a clocked source has moved on by then, also on a plain resume
    const activationPosition =
      this._activationPosition ?? this._activePositionSource?.getPosition();
    this._activationPosition = undefined;
    const clock = this._frameClock;
    if (clock) {
      clock.setRunning(true);
      clock.request('start', activationPosition);
    }
    this._emitter.emit('timelineFirstFrame');

    const duration = this._activePositionSource?.getDuration();
    if (duration !== undefined) {
      this._emitter.emit('duration', duration);
    }
  }

  private _onRestartCallback() {
    this._emitter.emit('timelineRestart');
  }

  /**
   * Cleans up all the necessary parts that the engine initialized.
   * - It cancels the pending display frame and drops every `onFrame`
   *   subscriber, before anything else.
   * - It stops the active position source and cancels pending commands.
   * - It stops start operations that are still running: a `wait` or an
   *   `animate` is not waited for, and the operations after it do not run.
   * - It ends the currently active timeline actions and the init actions
   *   that started, and waits for their end operations.
   * - It detaches the controllers still attached to elements inside the
   *   engine root (those that no end operation removed).
   * - It removes all its eventbus listeners.
   * - It destroys all of its position sources and container providers.
   * - It empties the HTML element indicated by the containerSelector configuration property.
   *
   * Every step runs even when an earlier one fails. Errors are rethrown at
   * the end (an AggregateError when there is more than one). Calling it
   * again returns the same promise; the teardown runs once.
   */
  destroy(): Promise<void> {
    this._destroyPromise ??= this._destroy();
    return this._destroyPromise;
  }

  private async _destroy() {
    // Pending commands check this after every await and do nothing more.
    this._destroyed = true;
    // Cancels the pending frame and drops every frame subscriber.
    this._frameClock?.destroy();
    this._uncommittedSeek = false;
    // no jumpEnd follows a destroy
    this._openJumps.clear();
    this._playToken++;
    this._bumpPositionToken();

    const errors: unknown[] = [];
    const attempt = (step: () => void) => {
      try {
        step();
      } catch (error) {
        errors.push(error);
      }
    };

    // Stop the clock first, so no tick starts actions while others end.
    const activeSource = this._activePositionSource;
    attempt(() => activeSource?.deactivate());
    this._cancelPendingStarts();

    // A long wait or animation in a start block must not hold up the end
    // operations and the rest of the clean-up.
    for (const {timelineActions} of this.configuration.timelines) {
      timelineActions.forEach(action => action.abandonStart?.());
    }
    this.configuration.initActions?.forEach(action => action.abandonStart?.());

    await this._endActionsSettled(
      this._getActiveActions(this._getTimelineActionsForCurrentTimeline()),
      errors
    );
    const initActions = [...this._startedInitActions].reverse();
    this._startedInitActions.clear();
    await this._endActionsSettled(initActions, errors, true);

    // After the end operations, so a removeControllerFromElement in them
    // still finds its controller.
    attempt(() => {
      errors.push(
        ...detachControllersWithin(
          $(this.configuration.containerSelector),
          this.eventbus
        )
      );
    });

    attempt(() => this.localeManager.destroy());

    const sourceRemovers = this._sourceRemovers.splice(0);
    sourceRemovers.forEach(remove => {
      attempt(remove);
    });

    this._activePositionSource = undefined;
    this._activeContainerProvider = undefined;
    this._activePlaylist = undefined;
    attempt(() => this._removeEventbusListeners());

    // Components still initialising are destroyed when their init settles.
    const providers = this._allProviderInfos();
    const sources = new Set(providers.map(info => info.positionSource));
    sources.forEach(source => {
      if (source && !this._initializing.has(source)) {
        attempt(() => source.destroy());
      }
    });
    new Set(providers.map(info => info.containerProvider)).forEach(
      containerProvider => {
        if (
          containerProvider &&
          !sources.has(containerProvider as unknown as IPositionSource) &&
          !this._initializing.has(containerProvider)
        ) {
          attempt(() => containerProvider.destroy?.());
        }
      }
    );
    this._preparedSources.clear();
    this._preparedContainers.clear();

    attempt(() => {
      const {containerSelector} = this.configuration;
      $(containerSelector).empty();
    });
    this._engineRoot = undefined;

    attempt(() => this._emitter.emit('destroyed'));
    this._emitter.removeAllListeners();
    this._errorSubscriptions.clear();

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(errors, 'Errors while destroying the engine');
    }
  }

  private _allProviderInfos(): ITimelineProviderInfo[] {
    return [
      ...Object.values(this.timelineProviders ?? {}),
      ...Object.values(this.timelineProvidersByUri ?? {}),
    ].filter(Boolean) as ITimelineProviderInfo[];
  }

  /**
   * @param automatic - Pass an automatic run context (init actions); timeline
   * actions are automatic without one
   */
  private async _endActionsSettled(
    actions: IEndableAction[],
    errors: unknown[],
    automatic = false
  ) {
    for (const action of actions) {
      try {
        await (automatic
          ? action.end(undefined, automaticRun(action))
          : action.end());
      } catch (error) {
        errors.push(error);
      }
    }
  }

  /**
   * Runs `task` once the transport commands scheduled before it have
   * settled. When none is pending it runs right away, synchronously up to
   * its first await, so `start()` on an idle engine activates the source
   * before it returns.
   */
  private _schedule<T>(task: () => Promise<T>): Promise<T> {
    const previous = this._transportTail;
    const idle = this._transportPending === 0;
    let release: () => void = noop;
    this._transportTail = new Promise<void>(resolve => {
      release = resolve;
    });
    this._transportPending++;

    const run = idle ? invoke(task) : previous.then(task);
    const settle = () => {
      this._transportPending--;
      release();
    };
    run.then(settle, settle);
    return run;
  }

  private _addEventListener(
    eventName: string,
    eventHandler: TEventHandler,
    eventTopic?: string
  ) {
    this._eventbusRemovers.push(
      this.eventbus.on(eventName as EventName, eventHandler, eventTopic)
    );
  }

  private _removeEventbusListeners() {
    const removers = this._eventbusRemovers;
    this._eventbusRemovers = [];
    removers.forEach(remover => remover());
  }

  /**
   * Registers the callback-style eventbus queries (`broadcast(name,
   * [resultCallback])`). Playback commands (`timeline-play-request` and so
   * on) and state broadcasts are owned by EngineEventbusAdapter.
   */
  private _addEventbusListeners() {
    this._addEventListener(
      'request-current-timeline-position',
      this._handleRequestTimelinePosition.bind(this)
    );
    this._addEventListener(
      'request-timeline-cleanup',
      this._handleTimelineComplete.bind(this)
    );
    this._addEventListener(
      'timeline-request-current-timeline',
      this._requestCurrentTimeline.bind(this)
    );
    this._addEventListener(
      'timeline-container-request',
      this._containerRequest.bind(this)
    );
    this._addEventListener(
      'timeline-duration-request',
      this._durationRequest.bind(this)
    );
  }

  private _durationRequest(callBack: TResultCallback<number | undefined>) {
    callBack(this.duration);
  }

  private _containerRequest(
    callBack: TResultCallback<JQuery<HTMLElement> | undefined>
  ) {
    callBack(this.container);
  }

  private _createTimelineLookup() {
    this._timelineSchedules = new Map();
    this._timelineLookupCache = new Map();
    this._progressIndex = new Map();
    this._allTimelineActionNames = undefined;
    this._createRouteTables();

    if (!this.configuration.timelines) {
      return;
    }

    this.configuration.timelines.forEach(timelineInfo => {
      // Populate timeline lookup cache for O(1) access
      this._timelineLookupCache.set(timelineInfo.uri, timelineInfo);
      this._timelineSchedules.set(
        timelineInfo.uri,
        EligiusEngine._createSchedule(timelineInfo.timelineActions)
      );
    });
  }

  /**
   * Builds the route lookups: by name, and per timeline sorted by position.
   * Resets the current route and the cached index; init() emits the route
   * at the start position afterwards.
   */
  private _createRouteTables() {
    this._routesByName = new Map();
    this._routeTables = new Map();
    this._currentRoute = undefined;
    this._routeIndexTable = undefined;
    this._routeIndex = -1;

    const byTimeline = new Map<string, IResolvedRoute[]>();
    for (const route of this._routes) {
      this._routesByName.set(route.name, route);
      const routes = byTimeline.get(route.timelineUri);
      if (routes) {
        routes.push(route);
      } else {
        byTimeline.set(route.timelineUri, [route]);
      }
    }
    for (const [uri, routes] of byTimeline) {
      // Array.prototype.sort is stable: equal positions keep declaration order
      routes.sort((a, b) => a.position - b.position);
      this._routeTables.set(uri, {
        positions: routes.map(route => route.position),
        routes,
      });
    }
  }

  /**
   * Builds the sorted start and end events of a timeline. The actions are
   * only read; an open-ended range (negative end) gets no end event.
   */
  private static _createSchedule(
    timelineActions: ITimelineAction[]
  ): IScheduledActionEvent[] {
    const events: IScheduledActionEvent[] = [];

    timelineActions.forEach(action => {
      const {start} = action.duration;
      const end = actionEnd(action);

      events.push({position: start, isStart: true, order: 1, action});
      if (Number.isFinite(end)) {
        events.push({
          position: end,
          isStart: false,
          order: end === start ? 2 : 0,
          action,
        });
      }
    });

    // Array.prototype.sort is stable, so starts at the same position keep
    // their configuration order.
    return events.sort((a, b) => {
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      if (a.order !== b.order) {
        return a.order - b.order;
      }
      return a.isStart
        ? 0
        : sortActionsHighestStartPositionFirst(a.action, b.action);
    });
  }

  /**
   * @deprecated Left over from the removed per-position dispatch; the engine
   * does not use it. Will be removed in the next major version.
   */
  static sortTimelines(timelines: Record<number, ActionMethod[]>[]) {
    timelines.forEach(timelineActions => {
      Object.keys(timelineActions).forEach(key => {
        const numericKey = Number(key);
        timelineActions[numericKey] = EligiusEngine.sortActionsPerPosition(
          timelineActions[numericKey]
        );
      });
    });
  }

  /**
   * @deprecated Left over from the removed per-position dispatch; the engine
   * does not use it. Will be removed in the next major version.
   */
  static sortActionsPerPosition(actions: ActionMethod[]) {
    const [startMethods, endMethods] = actions.reduce(
      (acc, item) => {
        if (item.isStart) {
          acc[0].push(item);
        } else {
          acc[1].push(item);
        }
        return acc;
      },
      [[], []] as [ActionMethod[], ActionMethod[]]
    );
    return [
      ...endMethods.sort(sortActionMethodsHighestStartPositionFirst),
      ...startMethods,
    ];
  }

  private _getActiveActions(allActions: ITimelineAction[]) {
    const actions = allActions.filter(action => action.active);
    return actions.sort(sortActionsHighestStartPositionFirst);
  }

  /**
   * Answers with {@link position}, like the `request()` responder of
   * EngineEventbusAdapter does: 0 when no timeline is active.
   */
  private _handleRequestTimelinePosition(
    resultCallback: TResultCallback<number>
  ) {
    resultCallback(this.position);
  }

  private _handleTimelineComplete() {
    this._cancelPendingStarts();
    void this._endActiveActionsReporting();
  }

  /**
   * Ends every active action of the given timeline (the current one by
   * default), highest start position first, reporting failures through the
   * `error` event. The returned promise never rejects.
   *
   * Stops when a later command reconciles the timeline while the end
   * operations of an action run: what is still active then belongs there.
   */
  private async _endActiveActionsReporting(
    uri: string = this._currentTimelineUri
  ): Promise<void> {
    const actions = this._getActiveActions(this._getTimelineActionsForUri(uri));
    const reconciliations = this._reconciliations.get(uri);
    for (const action of actions) {
      if (this._reconciliations.get(uri) !== reconciliations) {
        return;
      }
      await this._runActionMethod(action, 'end');
    }
  }

  /** Starts or ends a timeline action, for a seek or for anything else */
  private _dispatchAction(
    action: ITimelineAction,
    phase: TActionPhase,
    bySeek: boolean
  ): Promise<void> {
    return this._runActionMethod(
      action,
      phase,
      bySeek ? seekRun(action) : undefined
    );
  }

  /**
   * Calls the start or end of an action that the engine dispatches on its
   * own, routing a failure to the `error` event. The returned promise never
   * rejects. A controller that went away while it was still attaching is no
   * failure (see {@link DetachedDuringAttachError}).
   *
   * @param context - The run context; timeline actions need none (they are
   * automatic by default) unless a seek asks for the run, init actions get
   * {@link automaticRun}
   */
  private _runActionMethod(
    action: IEndableAction,
    phase: TActionPhase,
    context?: IActionRunContext
  ): Promise<void> {
    try {
      const run = context ? action[phase](undefined, context) : action[phase]();
      return Promise.resolve(run).then(noop, error =>
        this._reportActionError(action, phase, error)
      );
    } catch (error) {
      this._reportActionError(action, phase, error);
      return resolved;
    }
  }

  /**
   * Emits the failure through the `error` event; while nothing but
   * forward-only subscriptions listen, it is also logged with its cause, so
   * the original stack is kept.
   */
  private _reportActionError(
    action: Pick<IAction, 'id' | 'name'>,
    phase: TActionPhase,
    cause: unknown
  ) {
    if (cause instanceof DetachedDuringAttachError) {
      return;
    }
    const error = new EngineActionError(action, phase, cause);
    this._emitter.emit('error', error);
    if (this._errorSubscriptions.size === 0) {
      console.error(error.message, cause);
    }
  }

  private _getTimelineActionsForCurrentTimeline() {
    return this._getTimelineActionsForUri(this._currentTimelineUri);
  }

  private _requestCurrentTimeline(resultCallback: TResultCallback<string>) {
    resultCallback(this._currentTimelineUri);
  }

  private _getTimelineActionsForUri(uri: string): ITimelineAction[] {
    const info = this._timelineLookupCache.get(uri);
    return info?.timelineActions ?? [];
  }

  /**
   * Seeks the source (when it is seekable) without dispatching the position
   * updates it emits while seeking; the caller reconciles the actions.
   */
  private async _seekSource(source: IPositionSource, position: number) {
    if (!isSeekable(source)) {
      return;
    }

    this._seekDepth++;
    try {
      await source.seek(position);
    } finally {
      this._seekDepth--;
    }
  }

  private _onTimeHandler(position: number) {
    if (Number.isNaN(position) || this._seekDepth > 0) {
      return;
    }
    if (this._reconcileNextPosition) {
      this._reconcileNextPosition = false;
      if (this._lastPosition !== position) {
        this._lastPosition = position;
        void this._reconcileActions(this._currentTimelineUri, position);
        this._emitter.emit('time', position);
        this._updatePlaybackRoute(position);
      }
      return;
    }
    if (this._lastPosition === position) {
      return;
    }

    const previousPosition = this._lastPosition;
    this._lastPosition = position;
    this._dispatchActionsBetween(previousPosition, position);
    this._emitter.emit('time', position);
    this._updatePlaybackRoute(position);
  }

  /**
   * Updates the route after the `time` event of a position update, unless a
   * `time` listener moved the engine on meanwhile (stop, seek, destroy): the
   * route then follows that command, not this stale position.
   */
  private _updatePlaybackRoute(position: number) {
    if (!this._destroyed && this._lastPosition === position) {
      this._updateRoute(position, 'playback', 'replace');
    }
  }

  /**
   * Makes the route of the current timeline at `position` the current route
   * and emits `routeChange` when that is another route object. Runs on every
   * position update: while the cached index still brackets the position it
   * does not search, and unless the route changes it allocates nothing.
   */
  private _updateRoute(
    position: number,
    cause: TRouteChangeCause,
    history: TRouteHistoryMode
  ) {
    const table = this._routeTables.get(this._currentTimelineUri);
    let index = -1;
    if (table) {
      const {positions} = table;
      index =
        table === this._routeIndexTable &&
        bracketsPosition(positions, this._routeIndex, position)
          ? this._routeIndex
          : lastIndexAtOrBefore(positions, position);
    }
    this._routeIndexTable = table;
    this._routeIndex = index;

    const route = table && index >= 0 ? table.routes[index] : undefined;
    const previous = this._currentRoute;
    if (route === previous) {
      return;
    }
    this._currentRoute = route;
    this._emitter.emit('routeChange', route, previous, cause, history);
  }

  /**
   * Dispatches the timeline actions whose start or end lies between the
   * previous and the current position.
   *
   * Moving forward, every start and end in `(from, to]` is processed in
   * position order, so skipped frames and coarse sources (video timeupdate,
   * scroll, keyboard steps) never miss an action. A forward jump larger than
   * `maxCatchUp` is reconciled like a seek instead. Moving backward, the
   * actions whose range no longer covers the position are ended and the ones
   * that cover it again are started, like a seek. Actions track their own
   * `active` state, so revisiting a key never runs a start or end twice.
   *
   * The actions that were already active are ended before any start: when
   * the update ends actions, or starts of an earlier update are still
   * waiting, its starts wait (as pending starts) until those have run. The
   * starts, and the ends of actions whose start and end both lie in the
   * update (a skipped or zero-length range), then run in position order, see
   * {@link _runPendingSteps}. Nothing is awaited here, and nothing is
   * allocated when the update crosses no start or end. Failures are reported
   * through the `error` event.
   */
  private _dispatchActionsBetween(from: number, to: number) {
    const events = this._timelineSchedules.get(this._currentTimelineUri);
    if (!events?.length) {
      return;
    }

    const forward = to > from;
    if (!forward) {
      this._countReconciliation(this._currentTimelineUri);
    }
    const low = upperBound(events, forward ? from : to);
    const high = upperBound(events, forward ? to : from);
    if (low === high) {
      return;
    }

    if (forward && to - from > this._maxCatchUp) {
      void this._reconcileActions(this._currentTimelineUri, to);
      return;
    }

    const pending = this._pendingStarts;
    const ends: ITimelineAction[] = [];
    const steps: IPendingStep[] = [];

    if (forward) {
      for (let i = low; i < high; i++) {
        const {action, isStart} = events[i];
        if (isStart) {
          if (!action.active && !pending.has(action)) {
            this._addPendingStep(action, 'start', steps);
            if (actionEnd(action) === action.duration.start) {
              // Ends before the next start at the same position
              this._addPendingStep(action, 'end', steps);
            }
          }
        } else if (action.active) {
          ends.push(action);
        } else if (pending.has(action) && !this._pendingEnds.has(action)) {
          this._addPendingStep(action, 'end', steps);
        }
      }
    } else {
      const toStart: ITimelineAction[] = [];
      for (let i = high - 1; i >= low; i--) {
        const {action, isStart} = events[i];
        // Back before its end (or its start, which ends it below)
        this._pendingEnds.delete(action);
        if (isStart) {
          if (action.active) {
            ends.push(action);
          } else {
            // Back before its start: a start that is still waiting is dropped.
            pending.delete(action);
          }
        } else if (
          !action.active &&
          !pending.has(action) &&
          action.duration.start <= to
        ) {
          toStart.push(action);
        }
      }
      toStart
        .sort((a, b) => a.duration.start - b.duration.start)
        .forEach(action => this._addPendingStep(action, 'start', steps));
    }

    void this._runEndsThenSteps(ends, steps);
  }

  private _addPendingStep(
    action: ITimelineAction,
    phase: TActionPhase,
    steps: IPendingStep[],
    bySeek = false
  ) {
    const step: IPendingStep = {action, phase, bySeek};
    this._pendingSteps(phase).set(action, step);
    steps.push(step);
  }

  private _pendingSteps(phase: TActionPhase) {
    return phase === 'start' ? this._pendingStarts : this._pendingEnds;
  }

  /**
   * Ends the given actions, and runs the given pending steps once those
   * ends and every earlier batch of waiting steps have settled; right away
   * when there is nothing to wait for. The returned promise settles when the
   * steps have been run (not when their operations finish) and never
   * rejects.
   */
  private _runEndsThenSteps(
    ends: ITimelineAction[],
    steps: IPendingStep[],
    bySeek = false
  ): Promise<void> {
    const waitFor: Promise<void>[] = [];
    for (const action of ends) {
      waitFor.push(this._dispatchAction(action, 'end', bySeek));
    }
    if (steps.length && this._startGate) {
      waitFor.push(this._startGate);
    }

    let done: Promise<void> | undefined;
    if (!waitFor.length) {
      done = this._runPendingSteps(steps);
      if (!done) {
        return resolved;
      }
    } else {
      const settled = Promise.all(waitFor).then(noop);
      if (!steps.length) {
        return settled;
      }
      done = settled.then(() => this._runPendingSteps(steps));
    }

    const gate: Promise<void> = done.then(() => {
      if (this._startGate === gate) {
        this._startGate = undefined;
      }
    });
    this._startGate = gate;
    return gate;
  }

  /**
   * Cancels the starts that are waiting for ends, the ends of skipped ranges
   * that wait with them, and the ordering of later starts behind them.
   */
  private _cancelPendingStarts() {
    this._pendingStarts.clear();
    this._pendingEnds.clear();
    this._startGate = undefined;
  }

  /**
   * Runs the given steps, from index `from` on, that are still pending;
   * seeking, stopping, switching, cleanup, destroy or a later update may have
   * cancelled them.
   *
   * The steps are in position order. A start waits until the ends before it
   * have finished, so the end operations of a skipped action (which run after
   * its own, possibly asynchronous, start operations) never undo what a later
   * action does. It does not wait for an action without end operations, for
   * one that finished synchronously, or for a zero-length action at its own
   * position: without asynchronous operations every step runs in this call.
   *
   * @returns A promise that settles when the last step has been run, or
   * undefined when every step ran in this call
   */
  private _runPendingSteps(
    steps: IPendingStep[],
    from = 0
  ): Promise<void> | undefined {
    const unfinishedEnds: Promise<void>[] = [];
    /** Lowest start position of the actions in `unfinishedEnds` */
    let unfinishedSince = Infinity;
    for (let i = from; i < steps.length; i++) {
      const step = steps[i];
      const {action, phase, bySeek} = step;
      if (this._pendingSteps(phase).get(action) !== step) {
        continue;
      }
      if (phase === 'start') {
        if (action.duration.start > unfinishedSince) {
          return Promise.all(unfinishedEnds).then(() =>
            this._runPendingSteps(steps, i)
          );
        }
        this._pendingStarts.delete(action);
        void this._dispatchAction(action, 'start', bySeek);
        continue;
      }

      this._pendingEnds.delete(action);
      // Still pending when a start operation moved the playhead (a pause that
      // latches the position) while the batch of this start is running.
      if (this._pendingStarts.delete(action)) {
        void this._dispatchAction(action, 'start', bySeek);
      }
      const ended = this._dispatchAction(action, 'end', bySeek);
      if (action.endOperations.length && action.running !== false) {
        unfinishedEnds.push(ended);
        unfinishedSince = Math.min(unfinishedSince, action.duration.start);
      }
    }
    return undefined;
  }

  /**
   * Brings the actions of a timeline in line with a position: ends the active
   * actions that do not cover it and, once those ends have finished, starts
   * the inactive ones that do. The `active` flags change synchronously, so
   * position updates that arrive meanwhile see the reconciled state. The
   * returned promise settles once the starts have begun and never rejects;
   * failures are reported through the `error` event.
   *
   * @param bySeek - Whether a seek asks for it, rather than playback, a
   * navigation or a timeline change; the runs report it as `bySeek`
   */
  private _reconcileActions(
    uri: string,
    position: number,
    bySeek = false
  ): Promise<void> {
    this._countReconciliation(uri);
    const timelineActions = this._getTimelineActionsForUri(uri);
    const ends = this._getActiveActions(timelineActions).filter(
      action => !coversPosition(action, position)
    );
    const skippedEnds: IPendingStep[] = [];
    const starts: IPendingStep[] = [];
    for (const action of timelineActions) {
      const covered = coversPosition(action, position);
      if (!this._pendingStarts.has(action)) {
        // An active action is ended above, or stays active
        this._pendingEnds.delete(action);
        if (!action.active && covered) {
          this._addPendingStep(action, 'start', starts, bySeek);
        }
      } else if (covered) {
        this._pendingEnds.delete(action);
      } else if (!this._pendingEnds.has(action)) {
        this._addPendingStep(action, 'end', skippedEnds, bySeek);
      }
    }
    return this._runEndsThenSteps(ends, [...skippedEnds, ...starts], bySeek);
  }

  /** See {@link _reconciliations} */
  private _countReconciliation(uri: string) {
    this._reconciliations.set(uri, (this._reconciliations.get(uri) ?? 0) + 1);
  }
}

const sortActionsHighestStartPositionFirst = (
  a: ITimelineAction,
  b: ITimelineAction
) => b.duration.start - a.duration.start;

const sortActionMethodsHighestStartPositionFirst = (
  a: ActionMethod,
  b: ActionMethod
) => {
  if (a.startPosition === undefined || b.startPosition === undefined) {
    return 0;
  }
  return b.startPosition - a.startPosition;
};
