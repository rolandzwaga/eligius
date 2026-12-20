import type {
  IFrameInfo,
  IFrameScheduler,
  IFrameSubscriptionOptions,
  TFrameCause,
  TFrameHandler,
} from '@/types.ts';

/**
 * The causes that can be requested with {@link FrameClock.request}. The
 * clock derives `frame`, `complete` and `gap` itself.
 */
export type TFrameRequestCause = Exclude<
  TFrameCause,
  'frame' | 'complete' | 'gap'
>;

/**
 * What a {@link FrameClock} needs from its engine. Every method is called
 * from inside a frame callback, so it must be cheap and must not allocate.
 */
export interface IFrameClockHost {
  /**
   * The timeline position in seconds at the given frame timestamp, or
   * `undefined` to hold the frame.
   */
  readPosition(time: number): number | undefined;
  /**
   * True while the active position source is playing.
   */
  isPlaying(): boolean;
  /**
   * The duration of the active timeline in seconds.
   */
  duration(): number;
  /**
   * The URI of the active timeline.
   */
  timelineUri(): string;
  /**
   * The progress 0..1 of the timeline action with the given name at
   * `position`, or `undefined` when the current timeline has none.
   */
  progress(name: string, position: number): number | undefined;
}

/**
 * Options for {@link FrameClock}.
 */
export interface IFrameClockOptions {
  /**
   * Largest `deltaTime` reported for a frame, in seconds.
   */
  maxFrameDelta: number;
}

type TFramePhase = NonNullable<IFrameSubscriptionOptions['phase']>;

interface IFrameSubscriber {
  readonly handler: TFrameHandler;
  readonly phase: TFramePhase;
  readonly onlyOnChange: boolean;
  active: boolean;
  /**
   * True once the handler has been called for a frame.
   */
  received: boolean;
}

type TMutableFrameInfo = {-readonly [K in keyof IFrameInfo]: IFrameInfo[K]};

/**
 * True for the causes that replace each other when requested before a frame
 * (last wins). `subscribe` and `invalidate` never replace one of them.
 */
function isTransportCause(cause: TFrameRequestCause): boolean {
  switch (cause) {
    case 'start':
    case 'pause':
    case 'seek':
    case 'switch':
    case 'stop':
    case 'loop':
      return true;
    case 'subscribe':
    case 'invalidate':
      return false;
  }
}

/**
 * True for the causes that are always a discontinuity of the position.
 */
function isJumpCause(cause: TFrameCause): boolean {
  switch (cause) {
    case 'seek':
    case 'switch':
    case 'stop':
    case 'loop':
    case 'gap':
      return true;
    case 'frame':
    case 'start':
    case 'pause':
    case 'complete':
    case 'subscribe':
    case 'invalidate':
      return false;
  }
}

/**
 * Delivers display-rate frames to subscribers while its engine plays, and one
 * labelled frame for every requested cause.
 *
 * Internal: not exported from the package. One clock exists per engine. It
 * requests a frame while it has subscribers and is running or has a pending
 * cause, keeps at most one frame pending, and reuses one frame object for
 * every frame, so a running clock does not allocate per frame.
 *
 * Per frame the clock reads the position from its host; `undefined` holds the
 * frame (no handler runs and a pending cause is kept). The cause is the
 * pending transport cause, else `complete` when the host stopped playing
 * during a run, else `gap` when the wall-clock gap of a run exceeds
 * `maxFrameDelta`, else the pending `subscribe` or `invalidate`, else
 * `frame`. A running clock keeps no `subscribe` or `invalidate` requested
 * while it runs as a cause; it delivers the next frame to `onlyOnChange`
 * subscribers instead (see {@link FrameClock.request}).
 *
 * Handlers run in phase order (`update`, `render`, `overlay`). A handler that
 * throws is removed and reported once. After {@link FrameClock.destroy} no
 * handler is ever called.
 */
export class FrameClock {
  private _update: readonly IFrameSubscriber[] = [];
  private _render: readonly IFrameSubscriber[] = [];
  private _overlay: readonly IFrameSubscriber[] = [];
  private _count = 0;
  private _running = false;
  private _destroyed = false;
  private _pendingHandle: number | undefined;
  private _pendingCause: TFrameRequestCause | undefined;
  /**
   * Set by an `invalidate` or `subscribe` request on a running clock: the
   * next delivered frame counts as changed for `onlyOnChange` subscribers.
   */
  private _forceChange = false;
  /**
   * For a pending `start`: the position at which the source activated, or
   * `undefined` to compare the first frame's own position.
   */
  private _startPosition: number | undefined;
  /** Timestamp of the last delivered frame of the current run. */
  private _lastTime: number | undefined;
  /** Position of the last delivered frame, of any run. */
  private _lastPosition: number | undefined;
  private readonly _frame: TMutableFrameInfo;
  private readonly _maxFrameDelta: number;
  private readonly _onFrame = (time: number): void => this._runFrame(time);

  /**
   * @param _host - Supplies position, play state and progress
   * @param _scheduler - Schedules frame callbacks
   * @param options - Clock options
   */
  constructor(
    private readonly _host: IFrameClockHost,
    private readonly _scheduler: IFrameScheduler,
    options: IFrameClockOptions
  ) {
    this._maxFrameDelta = options.maxFrameDelta;
    const frame: TMutableFrameInfo = {
      time: 0,
      position: 0,
      deltaTime: 0,
      positionDelta: 0,
      duration: 0,
      playing: false,
      cause: 'frame',
      jump: false,
      timelineUri: '',
      progress: (actionName: string) =>
        this._host.progress(actionName, frame.position),
    };
    this._frame = frame;
  }

  /**
   * Adds a frame handler. While the clock is not running this requests a
   * `subscribe` frame, so the new handler can draw the resting position.
   *
   * The first subscriber after a time without any starts afresh: its first
   * frame has `deltaTime` and `positionDelta` 0. A clock that still counts
   * as running although its host stopped playing meanwhile (the `pause` or
   * `stop` request found nobody to deliver to) becomes idle, so that frame
   * is a `subscribe` frame, not a `complete` one.
   *
   * @param handler - Called once per delivered frame
   * @param options - Phase and change filter
   * @returns A function that removes the handler; calling it again does nothing
   */
  subscribe(
    handler: TFrameHandler,
    options?: IFrameSubscriptionOptions
  ): () => void {
    if (this._destroyed) {
      return () => {};
    }
    const subscriber: IFrameSubscriber = {
      handler,
      phase: options?.phase ?? 'render',
      onlyOnChange: options?.onlyOnChange ?? false,
      active: true,
      received: false,
    };
    if (this._count === 0) {
      // nobody received the frames since the last subscriber left
      this._lastTime = undefined;
      this._lastPosition = undefined;
      if (this._running && !this._host.isPlaying()) {
        this._running = false;
      }
    }
    this._setPhase(subscriber.phase, [
      ...this._getPhase(subscriber.phase),
      subscriber,
    ]);
    this._count++;
    if (this._running) {
      this._schedule();
    } else {
      this.request('subscribe');
    }
    return () => this._remove(subscriber);
  }

  /**
   * Starts or stops regular frames. Starting begins a new run, whose first
   * frame has `deltaTime` 0. Stopping cancels the pending frame unless a
   * cause is pending.
   *
   * @param running - True while the engine plays
   */
  setRunning(running: boolean): void {
    if (this._destroyed || running === this._running) {
      return;
    }
    this._running = running;
    if (running) {
      this._lastTime = undefined;
      this._schedule();
    } else if (this._pendingCause === undefined) {
      this._cancel();
    }
  }

  /**
   * Requests one frame with the given cause, also while the clock is not
   * running. Does nothing without subscribers.
   *
   * Causes requested before the next frame coalesce: `start`, `pause`,
   * `seek`, `switch`, `stop` and `loop` replace each other (the last wins);
   * on an idle clock, `subscribe` and `invalidate` are only kept when nothing
   * else is pending.
   * A held frame keeps its cause until a frame is delivered.
   *
   * While the clock is running, `subscribe` and `invalidate` do not become
   * the cause of the next frame: it stays an ordinary `frame` with its real
   * `deltaTime` (or `complete` or `gap`), so a subscriber that integrates
   * over time loses no time to it. That frame is delivered to `onlyOnChange`
   * subscribers also when the position did not move, so a request redraws
   * them on a source that is active but resting (scroll, keyboard, a stalled
   * video).
   *
   * A `start` frame is a jump when the source activated at a position other
   * than the last delivered frame's. Pass that activation position as
   * `startPosition`: a clocked source has moved on by the time the first
   * frame reads it, so that frame's own position nearly always differs.
   * Without it, the frame's own position is compared.
   *
   * @param cause - Why the frame is needed
   * @param startPosition - For `start`: the position the source activated at
   */
  request(cause: TFrameRequestCause, startPosition?: number): void {
    if (this._destroyed || this._count === 0) {
      return;
    }
    if (
      isTransportCause(cause) ||
      (!this._running && this._pendingCause === undefined)
    ) {
      this._pendingCause = cause;
      this._startPosition = cause === 'start' ? startPosition : undefined;
    } else if (this._running) {
      this._forceChange = true;
    }
    this._schedule();
  }

  /**
   * Tells the clock that its host stopped holding frames. A running clock
   * retries a held frame on every frame anyway; an idle clock only retries on
   * the next request, so this schedules the frame for a cause that a hold
   * kept pending. Does nothing when no cause is pending or a frame is
   * already scheduled.
   */
  releaseHold(): void {
    this._schedule();
  }

  /**
   * Cancels the pending frame and drops every subscriber. The clock does
   * nothing afterwards.
   */
  destroy(): void {
    if (this._destroyed) {
      return;
    }
    this._destroyed = true;
    this._running = false;
    this._pendingCause = undefined;
    this._startPosition = undefined;
    this._forceChange = false;
    this._cancel();
    for (const subscriber of this._all()) {
      subscriber.active = false;
    }
    this._update = [];
    this._render = [];
    this._overlay = [];
    this._count = 0;
  }

  private _schedule(): void {
    if (
      this._destroyed ||
      this._count === 0 ||
      this._pendingHandle !== undefined ||
      (!this._running && this._pendingCause === undefined)
    ) {
      return;
    }
    this._pendingHandle = this._scheduler.requestFrame(this._onFrame);
  }

  private _cancel(): void {
    if (this._pendingHandle !== undefined) {
      const handle = this._pendingHandle;
      this._pendingHandle = undefined;
      this._scheduler.cancelFrame(handle);
    }
  }

  private _runFrame(time: number): void {
    // a stale callback: cancelled, or fired after destroy()
    if (this._destroyed || this._pendingHandle === undefined) {
      return;
    }
    this._pendingHandle = undefined;
    let held = false;
    try {
      const position = this._host.readPosition(time);
      if (position === undefined) {
        // hold: no handler runs and the pending cause is kept
        held = true;
        return;
      }
      this._deliver(time, position);
    } finally {
      // a held frame is retried on the next frame only while running; an
      // idle hold waits for the next request
      if (!held || this._running) {
        this._schedule();
      }
    }
  }

  private _deliver(time: number, position: number): void {
    const host = this._host;
    const playing = host.isPlaying();
    const lastTime = this._lastTime;
    const lastPosition = this._lastPosition;
    const wallDelta = lastTime === undefined ? 0 : (time - lastTime) / 1000;
    const cause = this._resolveCause(playing, wallDelta);
    const startPosition = this._startPosition ?? position;
    // cleared before the handlers run, so a request they make is delivered
    // in the next frame
    this._pendingCause = undefined;
    this._startPosition = undefined;
    const forceChange = this._forceChange;
    this._forceChange = false;
    const jump =
      isJumpCause(cause) ||
      (cause === 'start' &&
        lastPosition !== undefined &&
        startPosition !== lastPosition);

    const frame = this._frame;
    // a 'frame' never has a wall delta above maxFrameDelta (that is a 'gap')
    frame.deltaTime = cause === 'frame' ? wallDelta : 0;
    frame.positionDelta =
      jump || lastPosition === undefined ? 0 : position - lastPosition;
    frame.time = time;
    frame.position = position;
    frame.duration = host.duration();
    frame.playing = playing;
    frame.cause = cause;
    frame.jump = jump;
    frame.timelineUri = host.timelineUri();
    this._lastTime = time;
    this._lastPosition = position;
    if (this._running && !playing) {
      // the source stopped: deliver this frame, then idle
      this._running = false;
    }
    const unchanged =
      !forceChange && cause === 'frame' && frame.positionDelta === 0;
    this._callPhase(this._update, unchanged);
    this._callPhase(this._render, unchanged);
    this._callPhase(this._overlay, unchanged);
  }

  /**
   * A pending transport cause wins. Otherwise a running clock reports
   * `complete` when the host stopped playing and `gap` after a long wall
   * gap, also when a `subscribe` or `invalidate` is pending, so those never
   * hide a discontinuity. An idle clock has no gaps: its last frame may be
   * long ago.
   */
  private _resolveCause(playing: boolean, wallDelta: number): TFrameCause {
    const pending = this._pendingCause;
    if (pending !== undefined && isTransportCause(pending)) {
      return pending;
    }
    if (this._running) {
      if (!playing) {
        return 'complete';
      }
      if (wallDelta > this._maxFrameDelta) {
        return 'gap';
      }
    }
    return pending ?? 'frame';
  }

  /**
   * @param unchanged - True when `onlyOnChange` subscribers that already
   * received a frame skip this one
   */
  private _callPhase(
    subscribers: readonly IFrameSubscriber[],
    unchanged: boolean
  ): void {
    for (const subscriber of subscribers) {
      // removed earlier in this frame (copy-on-write keeps it in the snapshot)
      if (!subscriber.active || this._destroyed) {
        continue;
      }
      if (unchanged && subscriber.onlyOnChange && subscriber.received) {
        continue;
      }
      subscriber.received = true;
      try {
        subscriber.handler(this._frame);
      } catch (error) {
        this._remove(subscriber);
        console.error(
          'FrameClock: a frame handler threw and was removed.',
          error
        );
      }
    }
  }

  private _remove(subscriber: IFrameSubscriber): void {
    if (!subscriber.active) {
      return;
    }
    subscriber.active = false;
    this._setPhase(
      subscriber.phase,
      this._getPhase(subscriber.phase).filter(s => s !== subscriber)
    );
    this._count--;
    if (this._count === 0) {
      // nobody is left to receive a pending cause
      this._pendingCause = undefined;
      this._startPosition = undefined;
      this._forceChange = false;
      this._cancel();
    }
  }

  private _getPhase(phase: TFramePhase): readonly IFrameSubscriber[] {
    switch (phase) {
      case 'update':
        return this._update;
      case 'render':
        return this._render;
      case 'overlay':
        return this._overlay;
    }
  }

  private _setPhase(
    phase: TFramePhase,
    subscribers: readonly IFrameSubscriber[]
  ): void {
    switch (phase) {
      case 'update':
        this._update = subscribers;
        break;
      case 'render':
        this._render = subscribers;
        break;
      case 'overlay':
        this._overlay = subscribers;
        break;
    }
  }

  private _all(): IFrameSubscriber[] {
    return [...this._update, ...this._render, ...this._overlay];
  }
}
