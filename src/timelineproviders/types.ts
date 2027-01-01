/**
 * Position source state.
 * - `active`: Source is emitting position updates
 * - `suspended`: Source is paused, position preserved
 * - `inactive`: Source is stopped, position reset to initial state
 */
export type TSourceState = 'active' | 'suspended' | 'inactive';

/**
 * Boundary type for position source events.
 * - `start`: Position reached the beginning (e.g., after reverse or loop)
 * - `end`: Position reached the end of duration
 */
export type TBoundary = 'start' | 'end';

// ─────────────────────────────────────────────────────────────────────────────
// IPositionSource
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Core interface for timeline position sources.
 *
 * A position source provides the current position within a timeline and emits
 * position updates. The source of position can vary: elapsed time (RAF),
 * media playback (video), scroll position, mouse position, external data, etc.
 *
 * @example
 * ```typescript
 * // RAF-based position source
 * const source = new RafPositionSource(config);
 * await source.init();
 *
 * source.onPosition((position) => {
 *   console.log(`Current position: ${position}`);
 * });
 *
 * source.onBoundaryReached((boundary) => {
 *   if (boundary === 'end') console.log('Reached end');
 * });
 *
 * await source.activate();
 * ```
 */
export interface IPositionSource {
  // ───────────────────────────────────────────────────────────────────────────
  // STATE
  // ───────────────────────────────────────────────────────────────────────────

  /** Current state of the position source */
  readonly state: TSourceState;

  /**
   * Whether to loop when reaching the end boundary.
   *
   * When `true`, the source resets to position 0 and continues.
   * When `false`, the source emits `'end'` boundary and deactivates.
   *
   * For sources where looping is not applicable (e.g., mouse position),
   * this property has no effect.
   */
  loop: boolean;

  // ───────────────────────────────────────────────────────────────────────────
  // LIFECYCLE
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Initialize the position source.
   *
   * Performs any async setup required before the source can be activated.
   * For example: loading media, binding event listeners, establishing connections.
   *
   * @throws If initialization fails (e.g., media load error, connection refused)
   */
  init(): Promise<void>;

  /**
   * Destroy the position source and release all resources.
   *
   * After calling destroy, the source cannot be reused.
   * Removes event listeners, closes connections, clears timers.
   */
  destroy(): void;

  // ───────────────────────────────────────────────────────────────────────────
  // TRANSPORT
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Activate the position source to begin emitting position updates.
   *
   * Transitions state from `inactive` or `suspended` to `active`.
   *
   * @throws (rejects) If activation fails (e.g., autoplay blocked, permission
   * denied), and after {@link destroy} has been called: a destroyed source
   * cannot be activated again
   */
  activate(): Promise<void>;

  /**
   * Suspend the position source, keeping its position for later resumption.
   *
   * Transitions state from `active` to `suspended`, and position updates
   * stop. A clocked source may move its position forward to the exact paused
   * time during `suspend()` (as `RafPositionSource` and
   * `VideoPositionSource` do) instead of keeping the last emitted position.
   * That position is not emitted: a source never emits while suspended. The
   * engine reads `getPosition()` right after `suspend()` and dispatches the
   * timeline actions up to it, so `engine.position` and the started actions
   * reflect the exact paused time. On the next `activate()` a source should
   * emit the position it holds before any new one, so the engine sees the
   * unchanged position and starts or ends nothing again.
   */
  suspend(): void;

  /**
   * Deactivate the position source and reset to initial state.
   *
   * Transitions state to `inactive`.
   * Position is reset (typically to 0), also when the source is inactive
   * already: a seek can have moved it since.
   */
  deactivate(): void;

  // ───────────────────────────────────────────────────────────────────────────
  // POSITION
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Get the current position.
   *
   * @returns Current position in seconds (or source-specific units)
   */
  getPosition(): number;

  /**
   * Get the total duration.
   *
   * @returns Duration in seconds (or source-specific units), or `Infinity` for unbounded sources
   */
  getDuration(): number;

  /**
   * Tells the source where the routes of its timeline are.
   *
   * Optional, for sources that cannot hit every position exactly: a scroll
   * offset that rests on a route is rounded to a whole pixel, so the position
   * calculated from it can lie just before the route. `ScrollPositionSource`
   * uses this to report exactly the route's position there. The engine calls
   * it each time a timeline becomes the current one, before the source is
   * sought or activated.
   *
   * @param positions - Route positions in seconds, ascending; empty for a
   * timeline without routes
   */
  setRoutePositions?(positions: readonly number[]): void;

  // ───────────────────────────────────────────────────────────────────────────
  // EVENTS
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Register a callback for position updates.
   *
   * Called whenever the position changes while the source is active.
   * Frequency depends on the source type (e.g., RAF tick, video timeupdate).
   *
   * @param callback - Function receiving the current position
   * @returns A function that unregisters the callback. The built-in implementations always return one; custom implementations written for earlier versions may return nothing, so callers must handle `undefined`.
   */
  onPosition(callback: (position: number) => void): (() => void) | void;

  /**
   * Register a callback for boundary events.
   *
   * Called when position reaches a boundary (start or end).
   * For looping sources, `'end'` is emitted before reset.
   *
   * @param callback - Function receiving the boundary type
   * @returns A function that unregisters the callback. The built-in implementations always return one; custom implementations written for earlier versions may return nothing, so callers must handle `undefined`.
   */
  onBoundaryReached(
    callback: (boundary: TBoundary) => void
  ): (() => void) | void;

  /**
   * Register a callback for when the source becomes active.
   *
   * Called once each time the source transitions to the `active` state.
   * This is equivalent to "first frame" semantics - for RAF sources it's
   * the first tick, for video sources it's when playback actually starts.
   *
   * @param callback - Function called when source becomes active
   * @returns A function that unregisters the callback. The built-in implementations always return one; custom implementations written for earlier versions may return nothing, so callers must handle `undefined`.
   */
  onActivated(callback: () => void): (() => void) | void;

  /**
   * Register a callback for playback that stopped outside the source: the
   * browser or the user paused the media, or the media failed.
   *
   * Optional; only a source that plays something it does not fully control
   * needs it. The engine then pauses, and reports `error` through its
   * `error` event. Not called for a stop that the source itself asked for,
   * nor at the natural end.
   *
   * @param callback - Function receiving the failure, or nothing for a pause
   * @returns A function that unregisters the callback
   */
  onInterrupted?(callback: (error?: Error) => void): () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// ISeekable
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Interface for position sources that support seeking to arbitrary positions.
 *
 * Not all position sources are seekable. For example:
 * - Seekable: RAF, video, scroll (programmatic), step-based
 * - Not seekable: mouse position, external WebSocket, live streams
 *
 * @example
 * ```typescript
 * if (isSeekable(source)) {
 *   const actualPosition = await source.seek(30.5);
 *   console.log(`Seeked to: ${actualPosition}`);
 * }
 * ```
 */
export interface ISeekable {
  /**
   * Seek to a specific position.
   *
   * @param position - Target position in seconds (or source-specific units)
   * @returns Actual position after seek (may differ from requested if clamped)
   */
  seek(position: number): Promise<number>;
}

/**
 * Type guard to check if a position source is seekable.
 *
 * @param source - Position source to check
 * @returns `true` if source implements ISeekable
 */
export function isSeekable(
  source: IPositionSource
): source is IPositionSource & ISeekable {
  return 'seek' in source && typeof (source as ISeekable).seek === 'function';
}

// ─────────────────────────────────────────────────────────────────────────────
// IFramePositionSource
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Interface for clocked position sources that can report their position at an
 * arbitrary animation frame time, between their own position updates.
 *
 * A source's `onPosition` updates drive action dispatch and may be coarse
 * (`RafPositionSource` ticks every 100 ms by default). Code that draws every
 * display frame reads `getFramePosition(frameTime)` instead, which follows
 * the source's clock continuously. Sources without a clock of their own
 * (scroll, keyboard) do not implement it; callers fall back to
 * `getPosition()`.
 *
 * @example
 * ```typescript
 * requestAnimationFrame(time => {
 *   const position = isFramePositionSource(source)
 *     ? source.getFramePosition(time)
 *     : source.getPosition();
 *   render(position);
 * });
 * ```
 */
export interface IFramePositionSource {
  /**
   * Get the position at an animation frame time.
   *
   * While the source is not active this returns `getPosition()`. While it is
   * active the result is never below `getPosition()` and never above
   * `getDuration()`.
   *
   * @param frameTime - Animation frame timestamp in milliseconds, on the
   * `requestAnimationFrame` / `performance.now()` time scale
   * @returns Position in seconds (or source-specific units) at `frameTime`
   */
  getFramePosition(frameTime: number): number;
}

/**
 * Type guard to check if a position source reports frame positions.
 *
 * @param source - Position source to check
 * @returns `true` if source implements IFramePositionSource
 */
export function isFramePositionSource(
  source: IPositionSource
): source is IPositionSource & IFramePositionSource {
  return (
    'getFramePosition' in source &&
    typeof (source as IFramePositionSource).getFramePosition === 'function'
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ICaptionSource
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Whether a position source shows its captions. `unavailable` when it has
 * none.
 */
export type TCaptionsState = 'showing' | 'hidden' | 'unavailable';

/**
 * Interface for position sources with captions of their own, such as the
 * `<track>` elements of `VideoPositionSource`.
 *
 * An engine passes its language to every such source and lets the
 * `captions-toggle-request` event switch the captions on and off, so the
 * choice also holds for the next timeline.
 */
export interface ICaptionSource {
  /** Whether the captions are on the screen */
  readonly captionsState: TCaptionsState;

  /** Shows or hides the captions; also before `init()` */
  setCaptionsShown(shown: boolean): void;

  /**
   * Chooses the captions of a language; also before `init()`.
   *
   * @param language - A language code such as `nl-NL`
   */
  setCaptionsLanguage(language: string): void;
}

/**
 * Type guard to check if a position source has captions of its own.
 *
 * @param source - Position source to check
 * @returns True if the source implements ICaptionSource
 */
export function isCaptionSource(
  source: IPositionSource
): source is IPositionSource & ICaptionSource {
  return (
    typeof (source as Partial<ICaptionSource>).setCaptionsShown === 'function'
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// IPlaylist
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Interface for managing a collection of timeline items.
 *
 * A playlist allows switching between multiple timeline configurations
 * (e.g., multiple videos, multiple animation sequences).
 *
 * @typeParam TItem - Type of playlist items (default: unknown)
 *
 * @example
 * ```typescript
 * playlist.onItemChange((item) => {
 *   console.log(`Switched to: ${item.uri}`);
 * });
 *
 * playlist.selectItem('chapter-2');
 * ```
 */
export interface IPlaylist<TItem = unknown> {
  /** Currently active playlist item */
  readonly currentItem: TItem;

  /** All items in the playlist */
  readonly items: readonly TItem[];

  /**
   * Select a playlist item by identifier.
   *
   * @param identifier - Unique identifier for the item (e.g., URI, ID)
   * @throws If no item matches the identifier
   */
  selectItem(identifier: string): void;

  /**
   * Optional: whether an item with the given identifier exists, without
   * changing the selection. When a playlist implements it, the engine checks
   * the timeline URI with it before a timeline switch deactivates the
   * current timeline, so an unknown identifier cannot stop a switch halfway.
   *
   * @param identifier - Identifier to look up
   * @returns true when `selectItem(identifier)` would succeed
   */
  hasItem?(identifier: string): boolean;

  /**
   * Register a callback for item changes.
   *
   * Called whenever the current item changes via `selectItem()`.
   *
   * @param callback - Function receiving the new current item
   * @returns A function that unregisters the callback. The built-in implementations always return one; custom implementations written for earlier versions may return nothing, so callers must handle `undefined`.
   */
  onItemChange(callback: (item: TItem) => void): (() => void) | void;
}

// ─────────────────────────────────────────────────────────────────────────────
// IContainerProvider
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Interface for providing the DOM container where content is rendered.
 *
 * The container is where operations render their output (elements, animations, etc.).
 * For some sources (video), the container is intrinsic. For others (WebSocket),
 * the container is a separate concern configured independently.
 *
 * @example
 * ```typescript
 * containerProvider.onContainerReady(() => {
 *   const $container = containerProvider.getContainer();
 *   $container?.append('<div class="content">Loaded!</div>');
 * });
 * ```
 */
export interface IContainerProvider {
  /**
   * Optional asynchronous initialisation, for example resolving the container
   * element. The engine awaits it before the provider's timeline is first
   * activated.
   *
   * @throws If the container cannot be resolved
   */
  init?(): Promise<void>;

  /**
   * Optional cleanup. The engine calls it once when it is destroyed.
   */
  destroy?(): void;

  /**
   * Get the container element.
   *
   * @returns jQuery-wrapped container element, or `undefined` if not available
   */
  getContainer(): JQuery<HTMLElement> | undefined;

  /**
   * Register a callback for when the container is ready.
   *
   * Called once when the container becomes available and ready for content.
   * For video sources, this corresponds to the first frame.
   * For DOM containers, this is called after the element is found/created.
   *
   * @param callback - Function called when container is ready
   */
  onContainerReady(callback: () => void): void;
}
