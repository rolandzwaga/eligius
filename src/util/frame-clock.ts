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
 * pending one, else `complete` when the host stopped playing during a run,
 * else `gap` when the wall-clock gap exceeds `maxFrameDelta`, else `frame`.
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
   * `subscribe` and `invalidate` are only kept when nothing else is pending.
   * A held frame keeps its cause until a frame is delivered.
   *
   * @param cause - Why the frame is needed
   */
  request(cause: TFrameRequestCause): void {
    if (this._destroyed || this._count === 0) {
      return;
    }
    if (this._pendingCause === undefined || isTransportCause(cause)) {
      this._pendingCause = cause;
    }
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
    // cleared before the handlers run, so a request they make is delivered
    // in the next frame
    this._pendingCause = undefined;
    const jump =
      isJumpCause(cause) ||
      (cause === 'start' &&
        lastPosition !== undefined &&
        position !== lastPosition);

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
    this._callPhase(this._update);
    this._callPhase(this._render);
    this._callPhase(this._overlay);
  }

  private _resolveCause(playing: boolean, wallDelta: number): TFrameCause {
    if (this._pendingCause !== undefined) {
      return this._pendingCause;
    }
    if (this._running && !playing) {
      return 'complete';
    }
    if (wallDelta > this._maxFrameDelta) {
      return 'gap';
    }
    return 'frame';
  }

  private _callPhase(subscribers: readonly IFrameSubscriber[]): void {
    const frame = this._frame;
    const unchanged = frame.cause === 'frame' && frame.positionDelta === 0;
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
