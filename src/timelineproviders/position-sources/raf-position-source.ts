import {BasePositionSource} from '@timelineproviders/position-sources/base-position-source.ts';
import type {
  IFramePositionSource,
  ISeekable,
} from '@timelineproviders/types.ts';
import {animationInterval} from '@util/animation-interval.ts';

/**
 * Configuration for RafPositionSource.
 */
export interface RafPositionSourceConfig {
  /**
   * Total duration in seconds.
   */
  duration: number;

  /**
   * Interval between position ticks in milliseconds.
   *
   * The default of 100 ms matches the 0.1 s precision at which actions are
   * keyed. A larger interval emits fewer position updates, but actions then
   * start and end up to one interval late, and a duration that is not a
   * multiple of the interval is reported on the tick after it.
   *
   * @default 100 (0.1 second)
   */
  tickInterval?: number;
}

/**
 * Default interval between position ticks, in milliseconds.
 */
const DEFAULT_TICK_INTERVAL = 100;

/**
 * RequestAnimationFrame-based position source.
 *
 * Uses the `animationInterval` utility to emit position updates at a regular
 * interval (default: 100 ms). Position values are elapsed seconds, quantised
 * to the tick interval.
 *
 * Implements `IPositionSource` (via `BasePositionSource`), `ISeekable` and
 * `IFramePositionSource`: `getFramePosition(frameTime)` reports the
 * unquantised position between ticks for code that draws every frame.
 * `suspend()` latches that unquantised position (whole milliseconds, below
 * the duration) without emitting it, so a pause holds the exact paused time.
 *
 * @example
 * ```typescript
 * const source = new RafPositionSource({ duration: 60 });
 * await source.init();
 *
 * source.onPosition((position) => {
 *   console.log(`Position: ${position}s`);
 * });
 *
 * source.onBoundaryReached((boundary) => {
 *   if (boundary === 'end') {
 *     console.log('Timeline complete');
 *   }
 * });
 *
 * await source.activate();
 *
 * // Seek to 30 seconds
 * await source.seek(30);
 * ```
 */
export class RafPositionSource
  extends BasePositionSource
  implements ISeekable, IFramePositionSource
{
  // ─────────────────────────────────────────────────────────────────────────
  // State
  // ─────────────────────────────────────────────────────────────────────────

  private readonly _tickInterval: number;
  private _abortController: AbortController | null = null;
  /**
   * Position (in seconds) the source had when the current ticking session
   * started. Each tick adds the session's elapsed time to this value, so
   * resuming after suspend or seeking continues from the right place.
   */
  private _sessionStartPosition = 0;
  /**
   * Elapsed time (in milliseconds, as reported by animationInterval) at which
   * the current loop iteration began. Set to the wrap tick's grid point on
   * loop wrap.
   */
  private _sessionElapsedOffset = 0;
  /**
   * Absolute timestamp (in milliseconds, on the animation frame time scale)
   * at which the current ticking session started: the start animationInterval
   * returned, or performance.now() when it returned none.
   */
  private _sessionStartTime = 0;

  // ─────────────────────────────────────────────────────────────────────────
  // Constructor
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Create a new RAF-based position source.
   *
   * @param config - Configuration options
   */
  constructor(config: RafPositionSourceConfig) {
    super(config.duration);
    this._tickInterval = config.tickInterval ?? DEFAULT_TICK_INTERVAL;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // BasePositionSource Implementation
  // ─────────────────────────────────────────────────────────────────────────

  protected doInit(): Promise<void> {
    // RAF-based source requires no async initialization
    return Promise.resolve();
  }

  protected doDestroy(): void {
    this._abortTicking();
  }

  protected startTicking(): void {
    // Anchor the session before emitting the initial position: a position
    // callback may pause (or seek, or stop) the source synchronously, and the
    // pause latch must measure against this session, not the previous one.
    // A nested transition aborts or replaces this session itself.
    this._startSession();
    this.setPosition(this.getPosition());
  }

  protected stopTicking(): void {
    // suspend() sets the state before calling this; deactivate() and destroy()
    // call it while still active, and must not latch.
    if (this.state === 'suspended') {
      this._latchPausePosition();
    }
    this._abortTicking();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // ISeekable Implementation
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Seek to a specific position.
   *
   * Position is clamped to the valid range [0, duration].
   *
   * @param position - Target position in seconds
   * @returns Actual position after seek (may be clamped)
   */
  async seek(position: number): Promise<number> {
    if (this.isDestroyed) {
      return this.getPosition();
    }

    // Clamp position to valid range
    const clampedPosition = Math.max(0, Math.min(position, this.getDuration()));

    // Update position (setPosition will emit callback if active)
    this.setPosition(clampedPosition);

    // While ticking, restart the session so the clock is anchored to the new
    // position instead of the next tick overwriting it.
    if (this.state === 'active') {
      this._startSession();
    }

    return clampedPosition;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // IFramePositionSource Implementation
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Get the unquantised position at an animation frame time.
   *
   * While active, the position follows the session clock continuously
   * instead of the tick grid, never below the last reported position and
   * never above the duration. Otherwise it is `getPosition()`.
   *
   * @param frameTime - Animation frame timestamp in milliseconds
   * @returns Position in seconds at `frameTime`
   */
  getFramePosition(frameTime: number): number {
    if (this.state !== 'active') {
      return this.getPosition();
    }
    return this._continuousPosition(frameTime);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Private Methods
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Start a ticking session anchored at the current position.
   */
  private _startSession(): void {
    // Never leave an earlier session's interval running alongside this one
    this._abortTicking();
    this._sessionStartPosition = this.getPosition();
    this._sessionElapsedOffset = 0;

    // Create new abort controller for this ticking session
    this._abortController = new AbortController();

    // Start the animation interval and anchor the frame position to the
    // timestamp its elapsed times are measured from
    const start = animationInterval(
      this._tickInterval,
      this._abortController.signal,
      this._onTick.bind(this)
    );
    this._sessionStartTime = start ?? performance.now();
  }

  /**
   * Position at an absolute frame time, extrapolated from the session anchor
   * and clamped to [last reported position, duration].
   *
   * There is deliberately no upper clamp at the next tick: a frame callback
   * usually runs before the tick's own animation frame in the same display
   * frame, and such a clamp would freeze one frame per tick.
   *
   * @param frameTime - Animation frame timestamp in milliseconds
   * @returns Position in seconds
   */
  private _continuousPosition(frameTime: number): number {
    const elapsed =
      frameTime - this._sessionStartTime - this._sessionElapsedOffset;
    const position = this._sessionStartPosition + elapsed / 1000;
    return Math.min(Math.max(position, this.getPosition()), this.getDuration());
  }

  /**
   * Latch the exact pause position: the session clock position now, rounded
   * to whole milliseconds and kept below the duration, so pausing never
   * completes the timeline without an 'end' boundary. It never moves the
   * position backward, and leaves it alone when the clock has not advanced
   * past it (so a sub-millisecond seek position is not rounded). Not emitted,
   * because the source is no longer active.
   */
  private _latchPausePosition(): void {
    const continuous = this._continuousPosition(performance.now());
    if (continuous <= this.getPosition()) {
      return;
    }
    const positionMs = Math.round(continuous * 1000);
    const latched = Math.min(positionMs / 1000, this.getDuration() - 0.001);
    if (latched > this.getPosition()) {
      this.setPosition(latched);
    }
  }

  /**
   * Handle a tick from animationInterval.
   *
   * The elapsed parameter is the time since the current ticking session
   * started. Position is the session start position plus the elapsed time,
   * rounded to the nearest tick.
   *
   * Rounding (not flooring) is required: animationInterval aligns its
   * schedule with `Math.round(elapsed / ms)`, and a frame's timestamp can
   * land slightly before the boundary it was scheduled for. Flooring would
   * report such a frame as the previous tick while the scheduler moves on to
   * the tick after next, so one position would be skipped.
   *
   * @param elapsed - Elapsed time in milliseconds from animationInterval
   */
  private _onTick(elapsed: number): void {
    // Skip if not active (safety check)
    if (this.state !== 'active') {
      return;
    }

    // Round the elapsed time to the nearest tick boundary in milliseconds,
    // add the session start position, then convert to seconds. Working in
    // integer milliseconds avoids float drift such as 0.1 + 0.2.
    const elapsedThisIteration = elapsed - this._sessionElapsedOffset;
    const ticksElapsed = Math.round(elapsedThisIteration / this._tickInterval);
    const positionMs =
      Math.round(this._sessionStartPosition * 1000) +
      ticksElapsed * this._tickInterval;
    const newPosition = positionMs / 1000;
    const duration = this.getDuration();

    // Check if we've reached or exceeded the end
    if (newPosition >= duration) {
      // Report the final position while still active, so actions keyed at
      // the duration run before the end boundary (and also when looping).
      const session = this._abortController;
      this.setPosition(duration);
      this.emitBoundary('end');

      if (this.getPosition() !== duration) {
        // A callback stopped the source or seeked it: it goes on from there
        return;
      }

      if (this.loop) {
        if (this.state !== 'active') {
          // An 'end' listener paused or destroyed the source
          return;
        }
        // Next iteration starts at 0 from this tick onwards. Anchor it to
        // the scheduler's tick grid, not to this frame's jittered timestamp,
        // or every tick of the next iteration inherits this frame's jitter.
        // A session that a callback started (pause and resume) begins now.
        this._sessionElapsedOffset =
          session === this._abortController
            ? Math.round(elapsed / this._tickInterval) * this._tickInterval
            : 0;
        this._sessionStartPosition = 0;
        // Reset to start and emit start boundary
        this.setPosition(0);
        this.emitBoundary('start');
      } else {
        this.deactivate();
      }
    } else {
      // Normal position update
      this.setPosition(newPosition);
    }
  }

  /**
   * Abort the current ticking session.
   */
  private _abortTicking(): void {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
  }
}
