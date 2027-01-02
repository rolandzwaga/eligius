import type {IAction, ITimelineAction} from '@action/types.ts';
import type {
  IEngineConfiguration,
  IResolvedEngineConfiguration,
  IResolvedRoute,
} from '@configuration/types.ts';
import type {IController, IRenderer} from '@controllers/types.ts';
import type {IEventbus, IEventbusListener} from '@eventbus/types.ts';
import type {TOperation, TOperationData} from '@operation/types.ts';
import type {
  IContainerProvider,
  IPlaylist,
  IPositionSource,
} from '@timelineproviders/types.ts';
import type {TEasingName} from '@util/easing.ts';
import type {TChoreographyClass} from '@util/gsap/types.ts';
import type {IEngineServices} from './engine-services.ts';
import type {ILocaleManager, TLanguageCode} from './locale/types.ts';

// ═══════════════════════════════════════════════════════════════════════════
// Engine Event Types
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Event map for EligiusEngine
 * Maps event names to their argument tuples
 *
 * Note: Must be a `type` alias (not `interface`) for TypedEventEmitter constraint
 */
export type EngineEvents = {
  /** Playback started */
  start: [];

  /** Playback paused */
  pause: [];

  /** Playback stopped */
  stop: [];

  /** Timeline position changed */
  time: [position: number];

  /** Duration became available */
  duration: [duration: number];

  /** Seek operation initiated */
  seekStart: [target: number, current: number, duration: number];

  /** Seek operation completed */
  seekComplete: [position: number, duration: number];

  /** Timeline switched to different URI */
  timelineChange: [uri: string];

  /** Timeline playback completed */
  timelineComplete: [];

  /** First frame of timeline rendered */
  timelineFirstFrame: [];

  /** Timeline looped/restarted */
  timelineRestart: [];

  /** Engine initialization completed */
  initialized: [];

  /** Engine destroyed */
  destroyed: [];

  /**
   * A timeline action that the engine started or ended on its own (from a
   * position update, `seek()`, `switchTimeline()`, `stop()` or
   * `request-timeline-cleanup`) failed. While nothing but forward-only
   * subscriptions listen to this event, the engine also logs the error
   * message and its cause.
   *
   * A timeline switch that a position source requested (KeyboardStepSource
   * in `timeline-switch` mode) and that failed is reported here as well,
   * with `actionId` `'timeline-change-request'`, `actionName`
   * `"switchTimeline('<uri>')"` and `phase` `'start'`.
   *
   * So is media that fails while it is the current timeline, such as a lost
   * connection, with `actionId` `'playback'`, `actionName` `"play('<uri>')"`
   * and `phase` `'start'`. The engine has paused by then.
   *
   * A canvas that is removed while its renderer is still being set up is not
   * reported: the rest of that list of operations does not run.
   */
  error: [error: IEngineActionError];

  /**
   * The current route changed: the route of the current timeline with the
   * greatest position at or before the committed position is another one
   * (see {@link IEligiusEngine.currentRoute}). Never emitted when the route
   * stays the same, so playback inside one route emits nothing, and a
   * natural end keeps the route.
   *
   * `cause` says why the route changed; `history` says what a URL
   * integration should do with it: `'none'` for `init`, `'replace'` for
   * `playback`, `seek`, `switch` and `stop`, and the navigation's own mode
   * for `navigate`.
   *
   * Playback changes are emitted after the `time` event of the position that
   * crossed the route, and before `pause` when `pause()` moved the position.
   * The `stop` change (to the route at 0) is emitted after `stop`. The `init`
   * change is emitted before `initialized`.
   */
  routeChange: [
    route: IResolvedRoute | undefined,
    previous: IResolvedRoute | undefined,
    cause: TRouteChangeCause,
    history: TRouteHistoryMode,
  ];

  /**
   * A jump is about to move the position: a `seek()`, a `navigate()`, or a
   * timeline switch (`switchTimeline()`, the `request-timeline-uri` event, a
   * keyboard timeline switch). Emitted when nothing has changed yet: the
   * current timeline's position source still stands at `jump.fromPosition`
   * and no action was ended or started, so the DOM is as it was before the
   * jump. Host code can take a picture of the layout here and animate from
   * it in {@link EngineEvents.jumpEnd | jumpEnd}.
   *
   * A seek and a navigation to a route on the current timeline emit it
   * directly before `seekStart`. A timeline switch and a navigation to a
   * route on another timeline emit it once the new timeline's source has
   * initialised and the route is known to be reachable, directly before the
   * current timeline's source is deactivated and its actions are ended.
   *
   * Every `jumpStart` is followed by exactly one `jumpEnd` with the same
   * {@link IJump} object, unless the engine is destroyed first. A jump that
   * supersedes another one may start before the superseded one ends.
   *
   * Not a jump, so not announced: a seek or navigation that does nothing (an
   * invalid position, a position beyond the duration, a call superseded
   * before its turn came), a switch to the current timeline, a switch or
   * navigation that fails before it leaves the current timeline (the new
   * timeline's source fails to initialise, the route cannot be reached),
   * playback, `pause()`, `stop()`, a loop wrap, and a position source that
   * moves by itself (scroll, keyboard steps).
   *
   * Not forwarded to the eventbus.
   */
  jumpStart: [jump: IJump];

  /**
   * The jump that {@link EngineEvents.jumpStart | jumpStart} announced is
   * over. `completed` is `true` when the jump reached its target: the actions
   * it left have finished their end operations and the start operations of
   * the actions at the target have begun (they are not awaited). End
   * operations that an earlier, superseded jump left running are not waited
   * for.
   *
   * On the current timeline (a seek, a navigation to one of its routes)
   * `seekComplete` and `time` were emitted, in that order, before this event,
   * and a display frame with cause `seek` follows. `completed` is `false`
   * when a later `seek()`, `navigate()` or `stop()` superseded the jump, a
   * timeline switch began to leave its timeline, or its position source
   * failed to seek.
   *
   * For a timeline switch (also a navigation to a route on another timeline)
   * `timelineChange` and, when the route changed, `routeChange` were emitted
   * before this event; the new timeline's source is activated after it, when
   * the engine plays, and a display frame with cause `switch` or `start`
   * follows. Later commands do not supersede a switch that has started, so
   * `completed` is `false` only when a `seek()`, `navigate()` or `stop()`
   * was called while the old timeline's end operations were still running
   * (the switch goes on without waiting for them), or when the new
   * timeline's source failed to seek.
   *
   * Nothing can be said about the DOM after a jump that did not complete.
   *
   * Emitted exactly once for every `jumpStart`, with the same {@link IJump}
   * object, and never after `destroy()`. Not forwarded to the eventbus.
   */
  jumpEnd: [jump: IJump, completed: boolean];
};

/**
 * One jump of the engine position, as the engine events `jumpStart` and
 * `jumpEnd` report it. The object is frozen, and both events of a jump carry
 * the same object, so it can be compared by identity or by `id`.
 *
 * @example
 * ```ts
 * engine.on('jumpStart', jump => {
 *   if (jump.kind === 'navigate') {
 *     console.log(`to ${jump.routeName} at ${jump.toPosition}s`);
 *   }
 * });
 * engine.on('jumpEnd', (jump, completed) => {
 *   console.log(`jump ${jump.id} ${completed ? 'arrived' : 'gave up'}`);
 * });
 * ```
 */
export interface IJump {
  /** Counts the jumps of one engine, starting at 1 */
  readonly id: number;
  /**
   * What moved the position: `'seek'` for `seek()`, `'navigate'` for
   * `navigate()` (to a route on the current timeline, also the current
   * route, or on another timeline), `'switch'` for a timeline switch that is
   * not a navigation (`switchTimeline()`, the `request-timeline-uri` event,
   * a keyboard timeline switch).
   */
  readonly kind: 'seek' | 'navigate' | 'switch';
  /** The timeline the engine was on when the jump started */
  readonly fromTimelineUri: string;
  /** The position of that timeline's source when the jump started */
  readonly fromPosition: number;
  /** The timeline the jump goes to; the same one for a seek */
  readonly toTimelineUri: string;
  /**
   * The position the jump goes to, in seconds. For kind `'switch'` it is
   * the position that was asked for (0 when none was): the switch clamps it
   * to the new timeline's duration, and a source that cannot seek starts
   * where it stands.
   */
  readonly toPosition: number;
  /** The name of the route navigated to; only for kind `'navigate'` */
  readonly routeName?: string;
}

/**
 * Why the current route changed (see the `routeChange` engine event):
 * - `'init'`: `init()` completed at the first timeline's start position;
 * - `'navigate'`: a navigation to a route;
 * - `'playback'`: the position moved while playing (including a loop wrap
 *   and the exact paused position of `pause()`);
 * - `'seek'`: a seek;
 * - `'switch'`: a timeline switch;
 * - `'stop'`: `stop()` reset the position to 0.
 */
export type TRouteChangeCause =
  'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop';

/**
 * What a URL integration should do with a route change (see the
 * `routeChange` engine event): add a history entry (`'push'`), replace the
 * current one (`'replace'`) or leave the history alone (`'none'`).
 */
export type TRouteHistoryMode = 'push' | 'replace' | 'none';

/**
 * Options of {@link IEligiusEngine.navigate}.
 */
export interface INavigateOptions {
  /**
   * The history mode the `routeChange` of this navigation reports. Defaults
   * to `'push'`, for navigation the user starts. Use `'none'` for
   * navigations that follow the URL (a deep link, Back, Forward), so a URL
   * integration does not write the address it just read.
   */
  history?: TRouteHistoryMode;
  /**
   * Play from the route whatever the play state is (stopped, paused or
   * ended), on the same or another timeline. A `pause()` or `stop()` called
   * after the navigation still wins. Defaults to `false`: the navigation
   * keeps the play state, so it never starts the engine. The URL
   * integration never sets it, so a deep link, Back and Forward never
   * autoplay.
   */
  play?: boolean;
}

/**
 * Options for a subscription made with {@link IEligiusEngine.on}.
 */
export interface IEngineEventSubscriptionOptions {
  /**
   * The handler only passes the event on (EngineEventbusAdapter broadcasts
   * `error` as `engine-error`). Such a subscription to `error` does not count
   * as handling it, so the engine still logs errors while nothing else
   * subscribes.
   */
  forwardOnly?: boolean;
}

/**
 * Why a frame was delivered.
 *
 * - `frame`: a regular frame while playing
 * - `start`: the first frame after an activation (start, resume, switch activation)
 * - `pause`, `seek`, `switch`, `stop`: the frame that follows that transport transition
 * - `loop`: a clocked position source wrapped to the start
 * - `complete`: a clocked position source ended without looping; the position is the duration
 * - `gap`: the wall-clock gap between two frames exceeded the maximum frame delta
 *   (hidden tab, long task)
 * - `subscribe`: the first frame for a new subscriber while nothing plays
 * - `invalidate`: a frame requested explicitly while nothing plays
 */
export type TFrameCause =
  | 'frame'
  | 'start'
  | 'pause'
  | 'seek'
  | 'switch'
  | 'stop'
  | 'loop'
  | 'complete'
  | 'gap'
  | 'subscribe'
  | 'invalidate';

/**
 * Describes one display frame.
 *
 * The engine reuses one object for every frame, so it is only valid during
 * the handler call. Copy the values you need to keep.
 */
export interface IFrameInfo {
  /**
   * The animation frame timestamp in milliseconds (`performance.now` timebase).
   */
  readonly time: number;
  /**
   * The timeline position in seconds, continuous between position source ticks.
   */
  readonly position: number;
  /**
   * Wall-clock seconds since the previous frame, capped at the maximum frame
   * delta. 0 for every cause except `frame`.
   */
  readonly deltaTime: number;
  /**
   * The position minus the position of the previously delivered frame.
   * 0 when {@link IFrameInfo.jump} is true.
   */
  readonly positionDelta: number;
  /**
   * The duration of the active timeline in seconds.
   */
  readonly duration: number;
  /**
   * True while the active position source is playing.
   */
  readonly playing: boolean;
  /**
   * Why this frame was delivered.
   */
  readonly cause: TFrameCause;
  /**
   * True when the position did not move continuously since the previous
   * frame: a seek, switch, stop, loop, gap, or a start from a position other
   * than the previous frame's. A resume from the paused position is no
   * jump, although the clock has moved on a little by the `start` frame.
   * Time-integrated state (particles, physics) should be reset.
   */
  readonly jump: boolean;
  /**
   * The URI of the active timeline.
   */
  readonly timelineUri: string;
  /**
   * Returns the progress 0..1 of the timeline action with the given name at
   * {@link IFrameInfo.position}, as `getActionProgress` computes it
   * (open ranges end at {@link IFrameInfo.duration}). It depends only on the
   * position, so it is correct while scrubbing and after a backward seek.
   *
   * Timeline action names need not be unique: with several actions of that
   * name on the current timeline, the one with the greatest start at or
   * before the position counts, or the first one when none has started.
   * A name that no timeline has logs one `console.warn` per name, with a
   * "did you mean" hint; a name that only another timeline has returns
   * `undefined` silently.
   *
   * @param actionName - The name of a timeline action
   * @returns The progress, or `undefined` when the current timeline has no
   * timeline action with that name
   *
   * @example
   * ```ts
   * engine.onFrame(frame => {
   *   const reveal = frame.progress('Reveal'); // 0.5 halfway through [2, 6]
   *   if (reveal !== undefined) {
   *     material.uniforms.reveal.value = reveal;
   *   }
   * });
   * ```
   */
  progress(actionName: string): number | undefined;
}

/**
 * A synchronous handler that is called once per delivered frame.
 */
export type TFrameHandler = (frame: IFrameInfo) => void;

/**
 * Options for a frame subscription.
 */
export interface IFrameSubscriptionOptions {
  /**
   * The phase in which the handler runs. In every frame the `update` handlers
   * run first, then the `render` handlers, then the `overlay` handlers.
   *
   * Defaults to `'render'`.
   */
  phase?: 'update' | 'render' | 'overlay';
  /**
   * Skip `frame` frames whose position did not change. The handler still
   * gets its first frame, every frame with another cause, and the frame after
   * a {@link IEligiusEngine.requestFrame} (which a parameter registry
   * `set()` makes), also while the timeline plays at rest.
   */
  onlyOnChange?: boolean;
}

/**
 * Schedules frame callbacks. It abstracts `requestAnimationFrame` and
 * `cancelAnimationFrame`, so tests can inject a manual scheduler.
 */
export interface IFrameScheduler {
  /**
   * Schedules `callback` for the next frame.
   *
   * @param callback - Receives the frame timestamp in milliseconds
   * @returns A handle for {@link IFrameScheduler.cancelFrame}
   */
  requestFrame(callback: (time: number) => void): number;
  /**
   * Cancels a callback scheduled with {@link IFrameScheduler.requestFrame}.
   *
   * @param handle - The handle returned by `requestFrame`
   */
  cancelFrame(handle: number): void;
}

// ═══════════════════════════════════════════════════════════════════════════
// Frame parameters
// ═══════════════════════════════════════════════════════════════════════════

/**
 * A value written to a parameter of an {@link IParameterTarget}.
 *
 * Animated parameters are numbers or number arrays. An array a target receives
 * from an animated binding is a buffer the registry reuses on every frame:
 * copy it when you need to keep it.
 */
export type TParameterValue = number | readonly number[] | string | boolean;

/**
 * An object whose parameters configuration drives by name, frame by frame: a
 * WebGL scene, a 2D sketch, an SVG morph, an audio visualiser or a controller.
 * Register it with {@link IParameterRegistry.register}.
 *
 * @example
 * ```ts
 * services.getParameterRegistry().register('globe', {
 *   parameterNames: ['cameraDistance'],
 *   setParameter: (name, value) => {
 *     scene.cameraDistance = value as number;
 *   },
 * });
 * ```
 */
export interface IParameterTarget {
  /**
   * Writes one parameter. Called synchronously, during a frame for animated
   * parameters, so it must be cheap.
   *
   * @param name - The parameter name
   * @param value - The new value
   */
  setParameter(name: string, value: TParameterValue): void;
  /**
   * The parameter names this target accepts. When given, writing any other
   * name is an error (with a "did you mean" hint); when left out, every name
   * is passed on.
   */
  readonly parameterNames?: readonly string[];
}

/**
 * One animated parameter: a ramp from `from` to `to` over the duration of one
 * run of a timeline action.
 */
export interface IParameterBindingInput {
  /**
   * The name the target was (or will be) registered under.
   */
  target: string;
  /**
   * The parameter name.
   */
  parameter: string;
  /**
   * The value at progress 0: a number, or a number array of the same length
   * as `to`.
   */
  from: number | readonly number[];
  /**
   * The value at progress 1: a number, or a number array of the same length
   * as `from`.
   */
  to: number | readonly number[];
  /**
   * The easing applied to the action progress before interpolating.
   */
  easing: TEasingName;
  /**
   * The timeline action whose progress drives the ramp.
   */
  action: ITimelineAction;
  /**
   * The run of `action` the binding belongs to: the `runId` of the operation
   * scope that makes the binding (`action.runId` when its run started). Once
   * the action ends or starts a new run, the binding is released.
   */
  runId: number;
}

/**
 * The per-engine registry of parameter targets and animated parameter
 * bindings, reached through the engine services.
 *
 * Bindings are evaluated in the `update` phase of every frame whose position
 * changed, before render handlers draw. A binding whose action run ended
 * (the action ended, or ended and restarted) is released in the next frame:
 * on the same timeline it writes the value for that frame's position once
 * (`to` after the range, `from` before it), unless an active binding drives
 * the same parameter. A binding belongs to its action's timeline: a frame of
 * another timeline (after a switch, also while the old timeline's action is
 * still ending) releases it without writing. When several active bindings
 * drive the same parameter of the same target, the one made last wins. A
 * binding whose target is not registered yet waits for it; a released binding
 * whose target is gone is dropped without writing.
 */
export interface IParameterRegistry {
  /**
   * Registers a parameter target under a name.
   *
   * @param name - The name configuration uses to address the target
   * @param target - The target
   * @returns A function that unregisters the target; calling it again does
   * nothing
   * @throws Error when the name is already registered, or when the target has
   * no `setParameter` method
   */
  register(name: string, target: IParameterTarget): () => void;
  /**
   * Returns the target registered under a name.
   *
   * @param name - The target name
   * @returns The target, or `undefined` when no target has that name
   */
  find(name: string): IParameterTarget | undefined;
  /**
   * Writes one parameter value immediately, then requests a frame (see
   * {@link IEligiusEngine.requestFrame}) so the change is drawn also while
   * the timeline is paused or its position does not move. Writes made while
   * the registry applies its animated parameters request no frame.
   *
   * A `set()` from a `render` or `overlay` frame handler requests another
   * frame each time, so a handler that calls it on every frame keeps a paused
   * engine rendering.
   *
   * A `set()` on a parameter that an active `animateParameter` binding
   * drives holds it: the binding does not overwrite the value until the
   * position next moves (`positionDelta` not 0, or a jump) or a new binding
   * of that parameter starts, whether the engine is paused or plays at rest.
   * A binding whose action has already ended never overwrites it, so a value
   * set by the action that follows a ramp stays.
   *
   * @param target - The target name
   * @param parameter - The parameter name
   * @param value - The value
   * @throws Error for an unknown target name, or for a parameter the target's
   * `parameterNames` does not list, with a "did you mean" hint. A target
   * whose `parameterNames` is empty has no parameters, so every `set()`
   * throws.
   */
  set(target: string, parameter: string, value: TParameterValue): void;
  /**
   * Animates one parameter over a run of a timeline action. The value is
   * applied in the next frame, also while the engine is paused.
   *
   * @param binding - The ramp, its action and run
   * @returns A function that removes the binding without writing; calling it
   * again does nothing
   * @throws Error for an unknown easing, or when `from` and `to` are not both
   * numbers or number arrays of the same length
   */
  bind(binding: IParameterBindingInput): () => void;
}

/**
 * Options for {@link EligiusEngine}.
 */
export interface IEligiusEngineOptions {
  /**
   * Largest forward jump of the playhead, in seconds, whose skipped actions
   * are started and ended one by one. A larger jump (a background tab that
   * becomes visible again, a scrubbed video, a dragged scrollbar) is handled
   * like a seek: the actions covering the new position are started and the
   * others ended, and actions whose whole range was skipped do not run.
   *
   * Skipped actions run in position order: a start waits until the end
   * operations of the actions skipped before it have finished. When those
   * actions take time (an `animate`, a fetch), so does the catch-up; set this
   * option to jump over them instead.
   *
   * Defaults to `Infinity`: every skipped action runs.
   */
  maxCatchUp?: number;
  /**
   * Schedules the display frames delivered through
   * {@link IEligiusEngine.onFrame}. Tests pass a manual scheduler.
   *
   * `EngineFactory` passes a scheduler over its window's
   * `requestAnimationFrame` and `cancelAnimationFrame` when this is left
   * out (see {@link IEngineFactoryOptions.engineOptions}). An engine
   * constructed directly without one uses `globalThis.requestAnimationFrame`
   * and `cancelAnimationFrame`, looked up on the first `onFrame()` call. Either
   * way, an engine that nobody subscribes to never calls them.
   */
  frameScheduler?: IFrameScheduler;
  /**
   * Largest `deltaTime` of a frame, in seconds. A larger wall-clock gap
   * between two frames while playing (a hidden tab, a long task) is
   * delivered as a `gap` frame with `deltaTime` 0. Must be a positive
   * finite number.
   *
   * Defaults to `0.1`.
   */
  maxFrameDelta?: number;
}

/**
 * The phase of an action in which an error occurred.
 */
export type TActionPhase = 'start' | 'end';

/**
 * Error reported through the engine's `error` event (and the `engine-error`
 * eventbus event) when a timeline action dispatched by the engine fails.
 *
 * The message names the action, the phase and, when the original error
 * carries it, the operation, followed by the original message.
 */
export interface IEngineActionError extends Error {
  /** Name of the failing action */
  readonly actionName: string;
  /** Id of the failing action */
  readonly actionId: string;
  /** Whether the start or the end operations failed */
  readonly phase: TActionPhase;
  /** System name of the failing operation, when known */
  readonly operationSystemName?: string;
  /** Index of the failing operation in its operation list, when known */
  readonly operationIndex?: number;
  /**
   * The operations between the failing action and the failing operation,
   * outermost first, when known. Entry 0 is an operation of the failing
   * action itself: for a failure inside a called action it is the
   * `startAction` or `endAction` that called it. Each further entry is an
   * operation of the action the previous entry started. The last entry is the
   * failing operation, the same as `operationSystemName` and
   * `operationIndex`. A direct failure has one entry.
   */
  readonly operationPath?: readonly IOperationPathEntry[];
  /** The original error */
  readonly cause: unknown;
}

/**
 * One operation on {@link IEngineActionError.operationPath}.
 */
export interface IOperationPathEntry {
  /** System name of the operation */
  readonly systemName: string;
  /** Its index in the operation list of its action */
  readonly index: number;
}

export type KeysOfType<T, U> = {
  [P in keyof T]-?: T[P] extends U | undefined ? P : never;
}[keyof T];

// ═══════════════════════════════════════════════════════════════════════════
// Engine Factory Types
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Result of creating an engine via the factory
 */
export interface IEngineFactoryResult {
  /** The engine instance */
  engine: IEligiusEngine;

  /** The locale manager instance for translations */
  localeManager: ILocaleManager;

  /**
   * The engine's eventbus: one of its own, or the eventbus passed to the
   * factory in {@link IEngineFactoryOptions.eventbus}. An eventbus of its own
   * is cleared when the engine is destroyed.
   */
  eventbus: IEventbus;

  /**
   * The engine's services, for attaching a controller by hand
   * (`controller.attach(eventbus, services)`). Every lookup throws once the
   * engine is destroyed.
   */
  services: IEngineServices;

  /**
   * Destroy everything - engine, adapters, and cleanup. Calling it again
   * returns the promise of the first call.
   */
  destroy: () => Promise<void>;
}

/**
 * Describes an object that is capable of processing the given configuration and constructing an IEligiusEngine
 * based on this configuration.
 */
export interface IEngineFactory {
  /**
   * Create a fully wired engine with adapters
   * @param configuration - Engine configuration
   * @returns Engine result with engine, language manager, eventbus, and destroy function
   */
  createEngine(configuration: IEngineConfiguration): IEngineFactoryResult;

  /**
   * Destroy the factory and its resources
   */
  destroy(): void;
}

export interface IEngineFactoryOptions {
  /**
   * An eventbus for every engine the factory creates. Without it, each
   * engine gets its own eventbus (returned as
   * {@link IEngineFactoryResult.eventbus}), so engines never answer each
   * other's requests or react to each other's commands.
   *
   * Use one live engine per eventbus: request responders such as
   * `request-current-timeline-position` are answered by the first engine that
   * registered them, and commands such as `timeline-play-request` reach every
   * engine on the bus. Lookups of actions, imports and the engine root are
   * not affected: they go through each engine's own services. The factory warns when a second engine is created on a shared
   * eventbus while another one is live.
   */
  eventbus?: IEventbus;
  /**
   * Options passed to every engine the factory creates.
   *
   * Without `frameScheduler`, the factory gives each engine a scheduler over
   * the factory window's `requestAnimationFrame` and `cancelAnimationFrame`,
   * so an engine created for an iframe runs on that iframe's frames.
   */
  engineOptions?: IEligiusEngineOptions;
  /**
   * Keyboard and window input bindings for every engine the factory
   * creates. Leave it out for the defaults: space toggles playback, and a
   * window resize broadcasts `timeline-resize`.
   *
   * @example
   * ```ts
   * // An embedded widget: no page-wide space key, no resize listener
   * new EngineFactory(importer, window, {
   *   input: {playToggle: 'k', scope: 'engineRoot', resize: false},
   * });
   * ```
   */
  input?: IEngineInputOptions;
  /**
   * The hotkey that toggles playback (hotkeys-js syntax), or `false` for
   * none. Defaults to `'space'`. `input.playToggle` wins when both are set.
   *
   * @deprecated Use {@link IEngineInputOptions.playToggle | input.playToggle}.
   */
  playToggleHotkey?: string | false;
  /**
   * Keeps the URL hash of the factory window in step with the current route
   * of every engine the factory creates (a `RouteHistoryAdapter` per
   * engine). Off by default. `true` uses the default options; an
   * {@link IRouteHistoryOptions} object sets them.
   *
   * With it, a URL such as `#/chapter-2` is a deep link: `engine.init()`
   * lands on that route after the init actions, without starting playback.
   * `engine.navigate()` adds a history entry, playback and seeks only
   * replace the current one, and Back and Forward navigate the engine.
   *
   * Only one engine per window syncs the URL: a second engine with this
   * option on the same window warns once and leaves the URL alone. An
   * engine without routes never touches the URL. Destroying the engine
   * removes every listener and leaves the URL as it is.
   *
   * @example
   * ```ts
   * const factory = new EngineFactory(new EligiusResourceImporter(), window, {
   *   routeHistory: true, // or {prefix: '#!/'} next to a #/ router
   * });
   * const {engine} = factory.createEngine(config);
   * await engine.init(); // #/chapter-2 is applied here, paused
   * await engine.start();
   * ```
   */
  routeHistory?: boolean | IRouteHistoryOptions;
  /**
   * Remembers the visitor's language in the address (`?lang=nl`) and in
   * local storage. `true` uses the defaults; see
   * {@link ILanguagePreferenceOptions}. Off by default.
   *
   * - The engine starts in the language of the address, else in the stored
   *   one, else in the configured `language`. Both `nl-NL` and `nl` are
   *   understood; a language that is not in the configured `locales` is
   *   skipped. It is set before the init actions run, so the first labels are
   *   right, and without a `language-change` event.
   * - Every later change of the language is written to both. The address is
   *   replaced, so Back does not step through languages, and its other
   *   parameters and hash stay. In the configured language it has no
   *   parameter.
   * - The option sets no `lang` attribute. That of the page (`<html>`), its
   *   title and its canonical link are up to the host.
   * - One engine per window: a second one with this option warns, and starts
   *   in its configured language.
   *
   * @example
   * ```ts
   * const factory = new EngineFactory(new EligiusResourceImporter(), window, {
   *   languagePreference: true, // or {parameter: 'language', storageKey: false}
   * });
   * ```
   */
  languagePreference?: boolean | ILanguagePreferenceOptions;
  /**
   * What happens for a visitor who asked their system for reduced motion;
   * see {@link TMotion}. Defaults to `'full'`.
   *
   * With reduced motion:
   * - `animate` shows its end state at once and resolves.
   * - In a `tween` and a choreography, what moves, grows or turns jumps to
   *   the end of its step when the step starts. Delays, keyframes and staggers
   *   keep their times, and fades and colours play as usual. `keepMotion` on
   *   the operation plays the motion for everyone.
   * - `services.prefersReducedMotion()` returns `true`, for controllers,
   *   renderers and custom operations.
   *
   * The option does not reach the stylesheet, which has its own
   * `prefers-reduced-motion` media query, nor `animateParameter`, whose
   * values often are the content: the renderer decides.
   *
   * @example
   * ```ts
   * new EngineFactory(new EligiusResourceImporter(), window, {motion: 'system'});
   * ```
   */
  motion?: TMotion;
  /**
   * How the engines the factory creates exchange the messages of their
   * configuration (`IEngineConfiguration.messages`). A configuration without
   * messages opens no channel, whatever this option says.
   *
   * Leave it out for a `BroadcastChannel` of the factory window: it reaches
   * the other windows, tabs and frames of the same browser on the same origin.
   * An {@link IMessageOptions} object gives another transport, such as a
   * server that connects several devices. `false` opens no channel, for a
   * preview or a recording: the messages are still checked, but go nowhere.
   */
  messages?: false | IMessageOptions;
}

/** See {@link IEngineFactoryOptions.messages} */
export interface IMessageOptions {
  /**
   * Opens the channel with this name. Called once per engine, when it is
   * created. When it throws, the engine warns and works on its own.
   */
  transport: (channel: string) => IMessageTransport;
}

/**
 * Carries messages between presentations.
 *
 * What it carries is a plain object of texts, numbers, booleans and arrays of
 * them, so it can go through `JSON`. It does not have to look inside.
 *
 * @example
 * ```ts
 * // a server that passes on what it receives to everyone else
 * const transport = (channel: string): IMessageTransport => {
 *   const url = `/messages/${encodeURIComponent(channel)}`;
 *   const source = new EventSource(url);
 *   return {
 *     send: data => void fetch(url, {method: 'POST', body: JSON.stringify(data)}),
 *     onReceive: handler => {
 *       source.onmessage = event => handler(JSON.parse(event.data));
 *     },
 *     close: () => source.close(),
 *   };
 * };
 * new EngineFactory(new EligiusResourceImporter(), window, {messages: {transport}});
 * ```
 */
export interface IMessageTransport {
  /**
   * Gives `data` to everyone else on the channel, in the order of the calls,
   * and not to the sender. A transport that is still connecting keeps it until
   * it can.
   */
  send(data: unknown): void;
  /** Called once: `handler` gets everything the others send from now on */
  onReceive(handler: (data: unknown) => void): void;
  /** Called once, when the engine is destroyed */
  close(): void;
}

/** See {@link IEngineServices.sendMessage} */
export interface ISendMessageOptions {
  /**
   * Whether a seek sends the message (`IOperationScope.bySeek`). It then only
   * goes out when it is declared as `kept`. Defaults to `false`.
   */
  bySeek?: boolean;
}

/**
 * How much motion an engine shows:
 * - `'system'`: what the visitor's system asks for
 *   (`prefers-reduced-motion`), also when that changes while the page is open
 * - `'full'`: all motion, whatever the visitor asked for
 * - `'reduced'`: reduced motion for everyone, for a preview or a setting on
 *   the page
 */
export type TMotion = 'system' | 'full' | 'reduced';

/**
 * Where the play toggle hotkey of an engine listens:
 * - `'document'`: while the focus is inside the engine root, or while
 *   nothing has focus. When several engines on a page bind the same key,
 *   a press while nothing has focus toggles only one of them: the engine
 *   the user last clicked or focused inside, otherwise the first one
 *   created.
 * - `'engineRoot'`: only while the focus is inside the engine root.
 *
 * In both scopes the key is left alone while the focus is on a button,
 * link or form field, or before the engine has an active timeline. An
 * `<input type="range">` only keeps the keys that move it, so space toggles
 * there too.
 */
export type TEngineInputScope = 'document' | 'engineRoot';

/**
 * Keyboard and window input bindings of a factory-created engine; see
 * {@link IEngineFactoryOptions.input}.
 */
export interface IEngineInputOptions {
  /**
   * The hotkey that toggles playback, in hotkeys-js syntax (for example
   * `'space'`, `'k'` or `'ctrl+p, command+p'`), or `false` for none.
   * Defaults to `'space'`.
   *
   * The key is bound in the hotkeys-js `'all'` scope, so it keeps working
   * whatever scope a KeyboardStepSource or the host page sets. The
   * hotkeys-js global `filter` still applies.
   *
   * A `KeyboardController` of the engine that binds the same key takes it
   * over: a press the controller handles runs its actions and does not
   * toggle playback.
   */
  playToggle?: string | false;
  /**
   * Whether a (debounced) window resize broadcasts `timeline-resize`.
   * Defaults to `true`.
   */
  resize?: boolean;
  /**
   * Where the play toggle hotkey listens; see {@link TEngineInputScope}.
   * Defaults to `'document'`.
   */
  scope?: TEngineInputScope;
}

/**
 * Options of a `RouteHistoryAdapter`, which keeps the URL hash of a window
 * in step with the current route of an engine.
 */
export interface IRouteHistoryOptions {
  /**
   * The hash prefix of route URLs: a route named `chapter-2` is written as
   * `<prefix>chapter-2`. Defaults to `'#/'`. Must start with `'#'`; use
   * another prefix (for example `'#!/'`) when the page has its own `#/` hash
   * router.
   */
  prefix?: string;
}

/**
 * Where the visitor's language is kept; see
 * {@link IEngineFactoryOptions.languagePreference}.
 */
export interface ILanguagePreferenceOptions {
  /**
   * The name of the query parameter, or `false` to leave the address alone.
   * Defaults to `'lang'`.
   */
  parameter?: string | false;
  /**
   * The key in local storage, or `false` to store nothing. Defaults to
   * `'language'`.
   */
  storageKey?: string | false;
}

/**
 * The Eligius timeline engine with explicit, testable API
 */
export interface IEligiusEngine {
  // ─────────────────────────────────────────────────────────────────────────
  // STATE (synchronous reads)
  // ─────────────────────────────────────────────────────────────────────────

  /** Current timeline position in seconds */
  readonly position: number;

  /** Timeline duration in seconds, undefined if not yet available */
  readonly duration: number | undefined;

  /** Current playback state */
  readonly playState: 'playing' | 'paused' | 'stopped';

  /** URI of the currently active timeline */
  readonly currentTimelineUri: string;

  /** Container element for the active timeline provider */
  readonly container: JQuery<HTMLElement> | undefined;

  /** Root element of the engine (container selector) */
  readonly engineRoot: JQuery<HTMLElement>;

  /**
   * Every route of the configuration, in declaration order, frozen.
   * Available from construction, before `init()`; empty without routes.
   */
  readonly routes: readonly IResolvedRoute[];

  /**
   * The route of the current timeline with the greatest position at or
   * before the committed position. Undefined before `init()` completes,
   * before the first route of the current timeline, and when the current
   * timeline has no routes. A natural end keeps the route. Changes are
   * announced with the `routeChange` event.
   */
  readonly currentRoute: IResolvedRoute | undefined;

  /**
   * Whether a {@link navigate} call has not settled yet (queued, running,
   * or superseded but not yet resolved). `RouteHistoryAdapter` reads it on
   * `initialized`: a navigation started during init (a click while init
   * actions load) wins over the initial URL hash.
   */
  readonly navigationPending: boolean;

  /**
   * Whether a {@link navigate} call with history `'push'` (the default,
   * used for user input) has not settled yet. `RouteHistoryAdapter` reads
   * it on `initialized`: only such a navigation wins over the initial URL
   * hash. An automatic navigation (history `'replace'`: a
   * `navigateToRoute` in an init action, or in an event action on the
   * engine's own `'init'` route change) does not, so the deep link still
   * runs after it.
   */
  readonly pushNavigationPending: boolean;

  // ─────────────────────────────────────────────────────────────────────────
  // EVENTS
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Subscribe to engine events
   * @param event - Event name
   * @param handler - Event handler
   * @param options - Optional subscription options
   * @returns Unsubscribe function
   */
  on<K extends keyof EngineEvents>(
    event: K,
    handler: (...args: EngineEvents[K]) => void,
    options?: IEngineEventSubscriptionOptions
  ): () => void;

  // ─────────────────────────────────────────────────────────────────────────
  // FRAMES
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Subscribe to display frames.
   *
   * While the timeline plays the handler is called once per animation frame
   * with the position between position source updates (action dispatch keeps
   * its own granularity). Every transport transition delivers one labelled
   * frame (see {@link TFrameCause}): `start` after the timeline activates,
   * `pause` at the exact paused position, `stop` at 0, `seek` at the target
   * once a seek completes and `switch` for the new timeline after
   * `timelineChange`. No frame is delivered while a seek moves the position
   * (from `seekStart` until it has settled) or between the deactivation of
   * the previous timeline and `timelineChange`. A command that only waits
   * (in the transport queue, for a source that initialises or for one that
   * activates) holds no frames. A clocked source (RAF, video) that
   * wraps delivers a `loop` frame near 0, and one that ends without looping
   * a final `complete` frame at the duration with `playing: false` (while
   * `position` is 0); frames before the wrap never pass the duration. Other
   * sources (keyboard, scroll) deliver ordinary `frame` frames for Home, End
   * and the page edges. A new subscriber while nothing plays gets one
   * `subscribe` frame at the resting position.
   * Frames are delivered on animation frames, never synchronously from a
   * transport call. Nothing is scheduled while nobody subscribes.
   *
   * The frame object is reused: copy the values you need to keep. A handler
   * that throws is removed and logged once. After `destroy()` this returns a
   * remover that does nothing, and the handler is never called.
   *
   * @param handler - Called synchronously once per delivered frame
   * @param options - Phase (`update`, `render`, `overlay`) and change filter
   * @returns A function that removes the handler; calling it again does nothing
   * @throws Error when no frame scheduler was given and the global
   * `requestAnimationFrame` is missing
   *
   * @example
   * ```ts
   * const off = engine.onFrame(frame => {
   *   if (frame.jump) {
   *     particles.reset();
   *   }
   *   scene.render(frame.position, frame.deltaTime);
   * });
   * // later
   * off();
   * ```
   */
  onFrame(
    handler: TFrameHandler,
    options?: IFrameSubscriptionOptions
  ): () => void;

  /**
   * Requests one frame for the subscribers, with cause `invalidate`, for
   * example after resizing a canvas cleared what a paused timeline drew.
   * Does nothing without subscribers or after `destroy()`.
   *
   * While the timeline plays, the next frame comes anyway: it stays an
   * ordinary `frame` with its real `deltaTime`, but `onlyOnChange`
   * subscribers receive it also when the position did not move (a scroll or
   * keyboard timeline at rest).
   */
  requestFrame(): void;

  // ─────────────────────────────────────────────────────────────────────────
  // LIFECYCLE
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Initialize the engine
   * Creates layout, initializes timeline provider, executes init actions
   * @returns The initialized position source
   */
  init(): Promise<IPositionSource>;

  /**
   * Destroy the engine
   * Cleans up resources, ends actions, removes event listeners
   */
  destroy(): Promise<void>;

  // ─────────────────────────────────────────────────────────────────────────
  // PLAYBACK COMMANDS
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Start playback
   * @throws If autoplay is blocked (video provider)
   */
  start(): Promise<void>;

  /**
   * Pause playback. Emits `pause` when the timeline was playing.
   *
   * The engine pauses at the exact paused position: clocked sources (RAF,
   * video) move to the exact paused time on suspend, instead of the last
   * position update. When the position moved, the engine dispatches up to
   * it before pausing: the start and end operations of the actions whose
   * start or end lies between the last update and the paused position run
   * synchronously at pause time (wall-clock operations such as `animate`
   * therefore begin during the pause), and `time` is emitted with the
   * paused position before `pause`. When the position did not move, no
   * `time` is emitted. While paused, `position`, the `time` listeners and
   * the started actions agree, and resuming from the same position starts
   * or ends nothing again.
   */
  pause(): void;

  /**
   * Stop playback and reset to beginning.
   *
   * Playback stops synchronously. Implementations may return a promise that
   * resolves once the active timeline actions have been ended
   * (EligiusEngine does).
   */
  stop(): void | Promise<void>;

  /**
   * Seek to a specific position
   * @param position - Target position in seconds
   * @returns Actual position after seek
   */
  seek(position: number): Promise<number>;

  // ─────────────────────────────────────────────────────────────────────────
  // TIMELINE MANAGEMENT
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Switch to a different timeline
   * @param uri - Timeline URI to switch to
   * @param position - Optional starting position
   */
  switchTimeline(uri: string, position?: number): Promise<void>;

  // ─────────────────────────────────────────────────────────────────────────
  // ROUTES
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Navigate to a route: move to its position, reported as a `routeChange`
   * with cause `'navigate'` and the history mode of `options` (default
   * `'push'`). A route on the current timeline is a seek; a route on
   * another timeline switches to it (`timelineChange`, then `routeChange`).
   * Without `options.play` a navigation never starts the engine; the play
   * state at the moment of the call decides: a stopped engine stays
   * stopped; a paused engine stays paused on the same timeline, but a
   * navigation to a route on another timeline leaves it `'stopped'` (the new
   * timeline's source is not activated); a playing engine plays on from the
   * route. One transport task, which supersedes earlier seeks and
   * navigations like {@link seek} does; a timeline switch that has started
   * is completed first. Navigating to the current route rewinds to its
   * start without a `routeChange`.
   *
   * With `options.play` the engine plays from the route whatever the play
   * state was, and emits `start` when it was not playing. A `pause()` or
   * `stop()` called after `navigate()` still wins, and a navigation that is
   * superseded does not play.
   *
   * Never await it from an operation or an init action: the navigation
   * waits for the running transport command, which waits for that
   * operation (a deadlock).
   *
   * @param name - The route name
   * @param options - The history mode to report, and whether to play
   * @returns Resolves once the route has been reached (and, when the
   * navigation plays, the source is activated); resolves without
   * effect after `destroy()` or when superseded before it ran
   * @throws Error (rejects) before `init()`, for an unknown route name
   * (with a "did you mean" hint), when the route lies beyond the duration
   * of its timeline's source at run time, or that source cannot seek and
   * the route is not at 0 (in both cases nothing changes), and with the
   * activation error when the navigation plays and the source fails to
   * activate (the route has been reached and announced then)
   *
   * @example
   * ```ts
   * nextButton.addEventListener('click', () => {
   *   engine.navigate('chapter-2').catch(console.error);
   * });
   * ```
   */
  navigate(name: string, options?: INavigateOptions): Promise<void>;
}

/**
 * Describes an object that acts as a registry for imported resources.
 *
 * The engine looks up every system name through it: the engine class,
 * operations, controllers, timeline providers, the functions that
 * `customFunction` calls, the values that `getImport` returns, and the
 * values of `template:` and `json:` placeholders.
 *
 * Most hosts do not implement it. `EligiusResourceImporter` provides all of
 * Eligius' own resources, and its constructor accepts custom operations,
 * functions, controllers, templates, JSON, renderers and choreographies (see
 * {@link IEligiusResourceRegistrations}). Implement this interface only for
 * resources that cannot be registered that way, such as a custom position
 * source, and delegate the other names to an `EligiusResourceImporter`.
 */
export interface ISimpleResourceImporter {
  /**
   * Returns the resource registered under `name`, as `{[name]: value}`.
   *
   * For a name it does not know, an importer should throw an error that names
   * it (`EligiusResourceImporter` does, with a "did you mean" hint). Returning
   * a record without a value for `name` is also accepted. The engine treats
   * both as an unknown name: the configuration resolver reports the JSON path,
   * and `customFunction` and `getImport` report the operation.
   *
   * @param name - The system name to look up
   * @returns A record whose `name` key holds the resource
   * @throws Error when `name` is unknown (recommended, not required)
   */
  import(name: string): Record<string, any>;
}

/**
 * Describes an object that acts as a registry for imported resources and
 * is able to return all of the registered operation, controller and provider names.
 *
 * The configuration resolver uses these lists to tell an operation from a
 * controller or provider export, and to suggest the closest names ("did you
 * mean") for an unknown operation name. Each list should include the custom
 * resources the importer provides.
 */
export interface IResourceImporter extends ISimpleResourceImporter {
  /**
   * @returns The system names of every operation the importer provides
   */
  getOperationNames(): string[];
  /**
   * @returns The system names of every controller the importer provides
   */
  getControllerNames(): string[];
  /**
   * @returns The system names of every timeline provider export the importer
   * provides
   */
  getProviderNames(): string[];
  /**
   * Optional. When present, the configuration resolver rejects these names as
   * an operation `systemName` and points to the `customFunction` operation.
   *
   * @returns The system names of the custom functions the importer provides
   */
  getFunctionNames?(): string[];
  /**
   * Optional. When present, the configuration resolver rejects these names as
   * an operation `systemName` and as a timeline provider `systemName`, and
   * points to the `renderer` property of a `CanvasController`.
   *
   * @returns The system names of the renderers the importer provides
   */
  getRendererNames?(): string[];
  /**
   * Optional. When present, the configuration resolver rejects these names as
   * an operation `systemName` and as a timeline provider `systemName`, and
   * points to the `choreography` property of the `runChoreography` operation.
   *
   * @returns The system names of the choreographies the importer provides
   */
  getChoreographyNames?(): string[];
}

/**
 * A controller class that can be registered with the
 * `EligiusResourceImporter`. The engine constructs a new instance, with
 * the eventbus as its only argument, each time the `getControllerInstance`
 * operation asks for it.
 *
 * Every built-in controller declares a static `configurationKeys` list. A
 * host controller may declare the same static to opt in; without it nothing
 * changes and its keys stay in the operation data.
 *
 * @example
 * ```typescript
 * class GaugeController extends BaseController<IGaugeOperationData> {
 *   static readonly configurationKeys = ['min', 'max'] as const;
 *   name = 'GaugeController';
 *
 *   init(operationData: IGaugeOperationData): void {
 *     // copy: the keys are deleted from the passed object after attach
 *     this.operationData = {...operationData};
 *   }
 *   // ...
 * }
 * ```
 */
export type TControllerClass = (new (
  ...args: any[]
) => IController<TOperationData>) & {
  /**
   * The operation data keys a configuration sets for this controller, never
   * a `@dependency` key. After a successful attach, `addControllerToElement`
   * deletes the ones the configuration set (in the configured operation data
   * of that step or an earlier one in the list) from the operation data, so
   * they do not reach later operations in the same list. A value an earlier
   * operation produced, such as `json` from `loadJson`, stays. A controller that keeps the data it
   * receives in `init` must therefore copy it. Optional: a controller
   * without it keeps the old behaviour.
   */
  readonly configurationKeys?: readonly string[];
};

/**
 * A renderer class that can be registered under `renderers` with a resource
 * importer, for the `renderer` property of a `CanvasController`. The
 * controller constructs a new instance with the engine's eventbus as its only
 * argument.
 *
 * Its prototype must have `setup`, `render` and `dispose` methods
 * (inherited methods count, arrow-function class fields do not), see
 * {@link IRenderer}.
 */
export type TRendererClass = new (eventbus: IEventbus) => IRenderer<any>;

/**
 * Custom resources to register with the `EligiusResourceImporter`, keyed
 * by system name.
 *
 * Every name has to be unique across all the maps. A name that is already
 * provided by Eligius itself (an operation, controller, timeline provider,
 * eventbus export or `EligiusEngine`) is rejected, unless `override` is `true`.
 * A renderer or choreography under a built-in name is rejected even with
 * `override`.
 *
 * @example
 * ```ts
 * const importer = new EligiusResourceImporter({
 *   operations: {trackEvent},
 *   functions: {formatPrice: data => {data.price = `€ ${data.amount}`;}},
 *   controllers: {ChartController},
 *   templates: {intro: '<div class="intro"></div>'},
 *   json: {chartData: {labels: ['a', 'b'], values: [1, 2]}},
 *   renderers: {Globe: GlobeRenderer},
 *   choreographies: {ChartIntro},
 * });
 * ```
 */
export interface IEligiusResourceRegistrations {
  /**
   * Custom operations, usable as an operation `systemName` in a
   * configuration. Each value must be an operation function (`TOperation`),
   * not a class.
   */
  operations?: Readonly<Record<string, TOperation<any, any>>>;
  /**
   * Custom functions for the `customFunction` operation. Each value must be a
   * function, not a class. `getImport` can retrieve them as well.
   */
  functions?: Readonly<Record<string, (...args: any[]) => unknown>>;
  /**
   * Custom controllers for the `getControllerInstance` and
   * `addControllerToElement` operations. Each value must be a class that
   * implements {@link IController} (`name`, `init`, `attach` and `detach`).
   */
  controllers?: Readonly<Record<string, TControllerClass>>;
  /**
   * HTML templates for `template:<name>` placeholders in a configuration. Each
   * value must be a string. `getImport` can retrieve them as well.
   */
  templates?: Readonly<Record<string, string>>;
  /**
   * Data for `json:<name>` placeholders in a configuration (the configuration
   * receives a copy). `getImport` can retrieve them as well. A value may be
   * anything that is not `undefined`, a function, a symbol or a bigint.
   */
  json?: Readonly<Record<string, unknown>>;
  /**
   * Renderer classes for the `renderer` property of a `CanvasController`.
   * Each value must be a class whose prototype has `setup`, `render` and
   * `dispose` methods (see {@link IRenderer}). Names are unique across all
   * the maps, and `override` does not apply: a renderer can never replace a
   * built-in resource.
   */
  renderers?: Readonly<Record<string, TRendererClass>>;
  /**
   * GSAP animations for the `choreography` property of the `runChoreography`
   * operation. Each value must be a class whose prototype has a `build` method
   * (see `IChoreography`). Names are unique across all the maps, and
   * `override` does not apply: a choreography can never replace a built-in
   * resource.
   */
  choreographies?: Readonly<Record<string, TChoreographyClass>>;
  /**
   * When `true`, a registered name may replace a resource that Eligius itself
   * provides, for example a custom `selectElement` operation. Defaults to
   * `false`, so a clash with a built-in name throws. It does not apply to
   * `renderers` and `choreographies`.
   */
  override?: boolean;
}

/**
 * A class the `EngineFactory` instantiates as the engine named by
 * `configuration.engine.systemName`.
 */
export type TEngineClass = new (...args: any[]) => IEligiusEngine;

/**
 * A timeline provider class: a position source, a container provider or a
 * playlist, named by `systemName` in `timelineProviderSettings` or a
 * timeline's `positionSource` / `containerProvider` override.
 */
export type TProviderClass = new (
  ...args: any[]
) => IPositionSource | IContainerProvider | IPlaylist;

/**
 * The resources a `createImporter` importer provides, keyed by system name.
 *
 * The maps are the {@link IEligiusResourceRegistrations} maps without
 * `override` (there are no built-in names to override), plus the engine and
 * timeline provider classes that the default importer provides on its own.
 * Every name has to be unique across all the maps.
 *
 * @example
 * ```ts
 * const importer = createImporter({
 *   operations: {selectElement, addClass},
 *   providers: {RafPositionSource, DomContainerProvider, SimplePlaylist},
 *   controllers: {LabelController},
 *   templates: {layout: '<div id="stage"></div>'},
 * });
 * ```
 */
export interface IImporterResources
  extends Omit<IEligiusResourceRegistrations, 'override'> {
  /**
   * Engine classes, for `configuration.engine.systemName`. Defaults to
   * `{EligiusEngine}`.
   */
  engines?: Readonly<Record<string, TEngineClass>>;
  /**
   * Position sources, container providers and playlists, for the
   * `systemName` values in `timelineProviderSettings` and the per-timeline
   * overrides.
   */
  providers?: Readonly<Record<string, TProviderClass>>;
}

/**
 * The kind of a registered resource.
 */
export type TRegisteredResourceKind =
  | 'operation'
  | 'function'
  | 'controller'
  | 'template'
  | 'json'
  | 'renderer'
  | 'choreography';

/**
 * A configuration problem that does not stop the resolver, reported through
 * {@link IConfigurationResolverOptions.onWarning}.
 */
export interface IConfigurationWarning {
  /** JSON path of the offending value, for example `actions[0].startOperations[2].systemName` */
  path: string;
  /** What is wrong and what happens at runtime */
  message: string;
}

/**
 * Options for the `ConfigurationResolver` constructor.
 */
export interface IConfigurationResolverOptions {
  /**
   * Receives every configuration warning. Without it, warnings are written
   * with `console.warn`.
   */
  onWarning?: (warning: IConfigurationWarning) => void;
}

export interface IConfigurationResolver {
  process(
    configuration: IEngineConfiguration,
    actionRegistryListener?: IEventbusListener
  ): [Record<string, IAction>, IResolvedEngineConfiguration];
}

export type TResultCallback<T> = (result: T) => void;

/**
 * Describes a duration of time expressed in a start and an optional end range with a one second interval.
 */
export interface IDuration {
  /** @unit=seconds */
  start: number;
  /** @unit=seconds */
  end?: number;
}

/**
 * Describes a duration of time expressed in a start and an end range with a one second interval.
 */
export interface IStrictDuration extends Required<IDuration> {}

/**
 * Describes the different kinds of timeline providers.
 */
export type TimelineTypes = 'animation' | 'mediaplayer';

/**
 * Contains the decomposed components for a timeline provider.
 *
 * Timeline providers are assembled from:
 * - Position source: drives timeline position (required)
 * - Container provider: manages render container (optional)
 * - Playlist: manages multi-item navigation (optional)
 */
export interface ITimelineProviderInfo {
  /** The position source driving timeline position */
  positionSource: IPositionSource;
  /** Optional container provider for DOM element management */
  containerProvider?: IContainerProvider;
  /** Optional playlist for multi-item timelines */
  playlist?: IPlaylist;
}

/**
 *
 * Container type for a width and height
 *
 */
export interface IDimensions {
  width: number;
  height: number;
}

// Re-export TLanguageCode from locale module (canonical location)
export type {TLanguageCode} from './locale/types.ts';

export interface ISubtitleCollection {
  languageCode: TLanguageCode;
  titles: ISubtitle[];
}

export interface ISubtitle {
  id: string;
  duration: IStrictDuration;
  text: string;
}

export type RequireKeys<T, K extends keyof T> = {
  [P in K]-?: T[P];
};
