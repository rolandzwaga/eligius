import type {IEndableAction, ITimelineAction} from '@action/types.ts';
import type * as controllers from '@controllers/index.ts';
import type * as operations from '@operation/index.ts';
import type {TOperation, TOperationData} from '@operation/types.ts';
import type {ILocalesConfiguration} from '../locale/types.ts';
import type {IDuration, TimelineTypes, TLanguageCode} from '../types.ts';

/**
 * Represents a language option for the available languages list.
 * Used for UI elements like language selection dropdowns.
 */
export interface ILabel {
  id: string;
  languageCode: TLanguageCode;
  label: string;
}

export type Controllers = typeof controllers;
export type TControllerName = keyof Controllers;
export type TControllerType = Controllers[TControllerName];
export type GetControllerByName<T extends TControllerName> = Controllers[T];

export type Operations = typeof operations;
export type TOperationName = keyof Operations;
export type TOperationType = Operations[TOperationName];
export type GetOperationByName<T extends TOperationName> = Operations[T];

export type ExtractOperationDataType<P> =
  P extends TOperation<infer T, any> ? T : never;

/**
 * Engine identification information.
 */
export interface IEngineInfo {
  /** Name of the engine system to use */
  systemName: string;
}

/**
 * Provider settings indexed by timeline type.
 * Allows different configurations for 'animation' vs 'mediaplayer' timelines.
 * A single timeline can override them with its own `positionSource` and
 * `containerProvider` (see {@link ITimelineConfiguration.positionSource}).
 */
export type TTimelineProviderSettings = Partial<
  Record<TimelineTypes, ITimelineProviderSettings>
>;

/**
 * Root configuration for the Eligius timeline engine.
 *
 * This is the main configuration object passed to `EngineFactory.createEngine()`.
 * It defines all aspects of the engine: timelines, actions, language settings, and more.
 *
 * @example
 * ```typescript
 * const config: IEngineConfiguration = {
 *   id: '123e4567-e89b-12d3-a456-426614174000',
 *   engine: { systemName: 'EligiusEngine' },
 *   containerSelector: '#eligius-container',
 *   cssFiles: ['styles/main.css'],
 *   language: 'en-US',
 *   layoutTemplate: '<div class="container"></div>',
 *   availableLanguages: [{ id: 'en', languageCode: 'en-US', label: 'English' }],
 *   initActions: [],
 *   actions: [],
 *   timelines: []
 * };
 * ```
 */
export interface IEngineConfiguration {
  /** Unique identifier for the configuration (UUID format) */
  id: string;
  /** Engine identification info */
  engine: IEngineInfo;
  /** Optional settings for timeline providers by type */
  timelineProviderSettings?: TTimelineProviderSettings;
  /** CSS selector for the main container element */
  containerSelector: string;
  /** Array of CSS file paths to load */
  cssFiles: string[];
  /** Default language code (IETF language tag) */
  language: TLanguageCode;
  /** HTML template for the layout (inline HTML or template reference) */
  layoutTemplate: string;
  /** List of available languages for the application */
  availableLanguages: ILabel[];
  /** Actions to execute during engine initialization */
  initActions: IEndableActionConfiguration[];
  /** Reusable action templates */
  actions: IEndableActionConfiguration[];
  /** Optional actions triggered by events */
  eventActions?: IEventActionConfiguration[];
  /** Timeline configurations */
  timelines: ITimelineConfiguration[];
  /**
   * Optional named places in the presentation, each at the start of a
   * timeline action or at a fixed position on a timeline. Route names are
   * unique and are what a URL hash points to (`#/<name>`).
   */
  routes?: TRouteConfiguration[];
  /**
   * Optional messages that this presentation exchanges with others, see
   * {@link IMessagesConfiguration}.
   */
  messages?: IMessagesConfiguration;
  /** Locale configuration for rosetta-based translations */
  locales?: ILocalesConfiguration;
}

export interface IResolvedEngineConfiguration {
  id: string;
  engine: IEngineInfo;
  timelineProviderSettings: TTimelineProviderSettings;
  containerSelector: string;
  cssFiles: string[];
  language: TLanguageCode;
  layoutTemplate: string;
  availableLanguages: ILabel[];
  initActions: IEndableAction[];
  actions: IEndableAction[];
  timelines: IResolvedTimelineConfiguration[];
  /**
   * The routes with their positions resolved, in declaration order.
   * Optional so that a hand-built resolved configuration needs no routes;
   * `ConfigurationResolver` always sets it (an empty array without routes).
   */
  routes?: IResolvedRoute[];
}

export interface IResolvedActionConfiguration {
  id: string;
  name: string;
  startOperations: IResolvedOperation[];
}

export interface IResolvedEndableActionConfiguration
  extends IResolvedActionConfiguration {
  endOperations: IResolvedOperation[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Message Configuration Types
// ─────────────────────────────────────────────────────────────────────────────

/** The types a message argument can have; every transport can carry them */
export type TMessageArgumentType = 'string' | 'number' | 'boolean';

/** The value of a message argument */
export type TMessageArgument = string | number | boolean;

/**
 * One message that a presentation sends, receives or both.
 */
export interface IMessageDeclaration {
  /** Unique among the declarations */
  name: string;
  /** The type of each argument, in order. Leave it out for no arguments */
  argumentTypes?: TMessageArgumentType[];
  /**
   * Whether the message says how things are, such as the current question,
   * instead of that something happened, such as a vote. A presentation that
   * opens later receives the last one, as long as the one that sent it is
   * open. Defaults to `false`.
   */
  kept?: boolean;
}

/**
 * The messages a presentation exchanges with the other presentations on the
 * same channel. The `sendMessage` operation sends one, and an event action
 * with `eventName: 'message'` and the name of the message as its `eventTopic`
 * runs when one arrives.
 *
 * Every presentation on the channel declares the messages it sends and
 * receives. One that arrives and does not fit is dropped with a warning.
 *
 * @example
 * ```json
 * {
 *   "channel": "quiz-night",
 *   "declarations": [
 *     {"name": "vote", "argumentTypes": ["string"]},
 *     {"name": "question", "argumentTypes": ["number"], "kept": true}
 *   ]
 * }
 * ```
 */
export interface IMessagesConfiguration {
  /**
   * The name of the channel. Everything with this name on the same origin
   * hears each other, so give two talks two names.
   */
  channel: string;
  /** The messages this presentation knows */
  declarations: IMessageDeclaration[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Route Configuration Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The properties every route has. A route is a named, addressable place in a
 * linear presentation: a position on a timeline.
 */
export interface IRouteConfigurationBase {
  /**
   * URL-safe, unique name: a letter or digit, then letters, digits, `.`,
   * `_`, `~` or `-`. Shown in a URL hash as `#/<name>`.
   */
  name: string;
  /** The uri of the timeline the route lies on. */
  timelineUri: string;
  /**
   * Menu text for the route, used when there is no `translationKey`. A menu
   * shows the route name when neither is set.
   */
  label?: string;
  /**
   * Dot-notation key into the `locales` for the route's menu text. Wins over
   * `label`.
   */
  translationKey?: string;
  /**
   * Whether a menu built from the routes lists this route. Default `true`;
   * `false` keeps the route addressable by URL and `navigate()` but out of
   * the menu.
   */
  menu?: boolean;
}

/**
 * A route at the start of a named timeline action (recommended: it follows
 * the action when its timing is edited).
 *
 * @example
 * ```json
 * {"name": "chapter-2", "timelineUri": "main", "action": "Chapter2"}
 * ```
 */
export interface IActionRouteConfiguration extends IRouteConfigurationBase {
  /**
   * Name of exactly one timeline action on that timeline, not zero-length.
   * The route lies at the action's `duration.start`.
   */
  action: string;
  position?: never;
}

/**
 * A route at a fixed position on a timeline (fallback, for places that no
 * timeline action starts at).
 *
 * @example
 * ```json
 * {"name": "epilogue", "timelineUri": "main", "position": 90}
 * ```
 */
export interface IPositionRouteConfiguration extends IRouteConfigurationBase {
  /** The route's position on the timeline, in seconds. */
  position: number;
  action?: never;
}

/**
 * A route in the configuration: either at the start of a timeline action or
 * at a fixed position. Exactly one of `action` and `position` is set.
 */
export type TRouteConfiguration =
  IActionRouteConfiguration | IPositionRouteConfiguration;

/**
 * A route after resolution: its position is absolute, also for an action
 * route. Resolved routes are frozen.
 */
export interface IResolvedRoute {
  /** The route's name, as configured. */
  readonly name: string;
  /** The uri of the timeline the route lies on. */
  readonly timelineUri: string;
  /** Seconds; for an action route, the action's `duration.start`. */
  readonly position: number;
  /** Menu text, as configured; absent when not configured. */
  readonly label?: string;
  /** Dot-notation locale key for the menu text; absent when not configured. */
  readonly translationKey?: string;
  /** Whether a menu lists the route; `true` unless configured `false`. */
  readonly menu: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Position Source Configuration Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Configuration for a position source.
 *
 * Position sources drive timeline position. They are resolved dynamically
 * via the resource importer using the `systemName` property.
 *
 * Built-in position sources:
 * - `RafPositionSource`: RAF-based, drives timeline by elapsed time
 * - `ScrollPositionSource`: Scroll-based, drives timeline by scroll position
 * - `VideoPositionSource`: native HTML video element, drives timeline by media playback
 *
 * @example
 * ```typescript
 * // RAF-based position source
 * const rafConfig: IPositionSourceConfig = {
 *   systemName: 'RafPositionSource',
 *   tickInterval: 100,
 * };
 *
 * // Scroll-based position source
 * const scrollConfig: IPositionSourceConfig = {
 *   systemName: 'ScrollPositionSource',
 *   selector: '.scroll-container',
 * };
 *
 * // Video-based position source
 * const videoConfig: IPositionSourceConfig = {
 *   systemName: 'VideoPositionSource',
 *   selector: '#video-player',
 *   sources: [{src: '/intro.mp4', type: 'video/mp4'}],
 *   poster: '/poster.jpg',
 * };
 * ```
 */
export interface IPositionSourceConfig {
  /**
   * Name of the position source class to instantiate.
   * Resolved via the resource importer.
   *
   * Built-in options: 'RafPositionSource', 'ScrollPositionSource', 'VideoPositionSource'
   */
  systemName: string;

  /**
   * CSS selector for sources that need a DOM element (scroll, video).
   */
  selector?: string;

  /**
   * Interval between position updates in milliseconds (RAF sources).
   *
   * The default of 100 ms matches the 0.1 second precision at which actions
   * are keyed. A larger interval emits fewer position updates (less work per
   * second), but actions then start and end up to one interval late. Earlier
   * releases defaulted to 1000.
   *
   * @default 100
   */
  tickInterval?: number;

  /**
   * Media to load (video sources), each with its URL and MIME type, in order
   * of preference. `VideoPositionSource` requires a non-empty list of
   * browser-playable media files (video or audio, for example MP4, WebM or
   * MP3).
   */
  sources?: Array<{src: string; type: string}>;

  /**
   * Optional poster image URL (video sources).
   */
  poster?: string;

  /**
   * Caption files of `VideoPositionSource` (WebVTT), one per language. The one
   * for the engine's language is used; see `VideoTrack`.
   */
  tracks?: Array<{src: string; srclang: string; label?: string}>;

  /**
   * True to show the captions of `tracks` from the start. A
   * `CaptionsToggleController` switches them on and off.
   *
   * @default false
   */
  showCaptions?: boolean;

  /**
   * Milliseconds `VideoPositionSource` waits for a source to become playable
   * before `init()` rejects. `0` disables the limit.
   *
   * @default 30000
   */
  loadTimeout?: number;

  /**
   * Additional configuration options passed to the position source constructor.
   * Use this for custom position source implementations.
   * `VideoPositionSource` rejects an `options` key (removed in 4.0.0).
   */
  [key: string]: unknown;
}

// ─────────────────────────────────────────────────────────────────────────────
// Container Provider Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Configuration for a container provider.
 *
 * Container providers manage DOM elements where timeline content is rendered.
 * They are resolved dynamically via the resource importer using `systemName`.
 *
 * Built-in container providers:
 * - `DomContainerProvider`: Manages a DOM element by selector
 *
 * @example
 * ```typescript
 * const config: IContainerProviderConfig = {
 *   systemName: 'DomContainerProvider',
 *   selector: '#render-area',
 * };
 * ```
 */
export interface IContainerProviderConfig {
  /**
   * Name of the container provider class to instantiate.
   * Resolved via the resource importer.
   *
   * Built-in options: 'DomContainerProvider'
   */
  systemName: string;

  /** CSS selector for the container element */
  selector: string;

  /**
   * Additional configuration options passed to the container provider constructor.
   * Use this for custom container provider implementations.
   */
  [key: string]: unknown;
}

// ─────────────────────────────────────────────────────────────────────────────
// Playlist Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Configuration for a playlist.
 *
 * Playlists manage collections of items (e.g., video chapters) that can be
 * selected and navigated. They are resolved dynamically via the resource
 * importer using `systemName`.
 *
 * Built-in playlists:
 * - `SimplePlaylist`: Basic playlist with array of items
 *
 * @typeParam TItem - The type of items in the playlist
 *
 * @example
 * ```typescript
 * const config: IPlaylistConfig = {
 *   systemName: 'SimplePlaylist',
 *   items: [{ uri: '/video1.mp4' }, { uri: '/video2.mp4' }],
 *   identifierKey: 'uri',
 * };
 * ```
 */
export interface IPlaylistConfig<TItem = unknown> {
  /**
   * Name of the playlist class to instantiate.
   * Resolved via the resource importer.
   *
   * Built-in options: 'SimplePlaylist'
   */
  systemName: string;

  /** The items in the playlist */
  items: TItem[];

  /**
   * Property key used to identify items.
   * Used when selecting items by identifier (e.g., 'uri', 'id', 'chapterId').
   */
  identifierKey: string;

  /**
   * Additional configuration options passed to the playlist constructor.
   * Use this for custom playlist implementations.
   */
  [key: string]: unknown;
}

// ─────────────────────────────────────────────────────────────────────────────
// Timeline Provider Settings
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Settings for a timeline provider.
 *
 * Timeline providers are assembled from decomposed components:
 * - Position source: drives timeline position (required)
 * - Container provider: manages render container (optional)
 * - Playlist: manages multi-item navigation (optional)
 *
 * All components are resolved dynamically via the resource importer using
 * the `systemName` property, allowing custom implementations.
 *
 * @example
 * ```typescript
 * const settings: ITimelineProviderSettings = {
 *   positionSource: { systemName: 'RafPositionSource', tickInterval: 100 },
 *   container: { systemName: 'DomContainerProvider', selector: '#render-area' },
 * };
 * ```
 */
export interface ITimelineProviderSettings {
  /** Configuration for the position source */
  positionSource: IPositionSourceConfig;
  /** Optional container provider configuration */
  container?: IContainerProviderConfig;
  /** Optional playlist configuration */
  playlist?: IPlaylistConfig;
}

export interface IResolvedTimelineConfiguration {
  id: string;
  uri: string;
  type: TimelineTypes;
  duration: number;
  loop: boolean;
  selector: string;
  timelineActions: ITimelineAction[];
  /**
   * Optional container selector for the timeline.
   * Defaults to the timeline selector if not specified.
   */
  container?: string;
  /** See {@link ITimelineConfiguration.positionSource} */
  positionSource?: Partial<IPositionSourceConfig>;
  /** See {@link ITimelineConfiguration.containerProvider} */
  containerProvider?: Partial<IContainerProviderConfig>;
}

/**
 * Configuration for a single timeline.
 *
 * A timeline represents a time-based sequence of actions that can be played,
 * paused, and seeked. Multiple timelines can exist in a configuration.
 *
 * @example
 * ```typescript
 * const timeline: ITimelineConfiguration = {
 *   id: 'main-timeline',
 *   uri: 'timeline://main',
 *   type: 'animation',
 *   duration: 60,
 *   loop: false,
 *   selector: '#timeline-container',
 *   timelineActions: []
 * };
 * ```
 */
export interface ITimelineConfiguration {
  /** Unique identifier for the timeline */
  id: string;
  /** URI for timeline identification and switching */
  uri: string;
  /**
   * Timeline type: 'animation' or 'mediaplayer'. Selects the provider
   * settings in `timelineProviderSettings`, which `positionSource` and
   * `containerProvider` can override for this timeline.
   */
  type: TimelineTypes;
  /** Duration in seconds */
  duration: number;
  /** Whether the timeline should loop when complete */
  loop: boolean;
  /** CSS selector for the timeline's target element */
  selector: string;
  /** Actions to execute at specific timeline positions */
  timelineActions: ITimelineActionConfiguration[];
  /**
   * Optional container selector for the timeline.
   * Defaults to the timeline selector if not specified.
   * Used by position sources that don't have an intrinsic container.
   */
  container?: string;
  /**
   * Optional position source settings for this timeline only, merged over
   * `timelineProviderSettings[type].positionSource`.
   *
   * - Leave out `systemName` (or repeat the type's) to change single
   *   settings, for example only the `selector` of a scroll timeline. The
   *   other settings of the type still apply.
   * - Name a different `systemName` to give this timeline another kind of
   *   source, for example a `ScrollPositionSource` chapter in a
   *   configuration whose animation timelines use `RafPositionSource`. The
   *   type's position source settings are then not used, and when every
   *   timeline of a type does this, the type needs no
   *   `timelineProviderSettings` entry.
   *
   * A source that renders its own container (`VideoPositionSource`) is
   * shared by every timeline of the type with the same effective settings,
   * so only an override that changes the video settings creates a second
   * video element. Other sources are created once per timeline, as without an
   * override.
   *
   * @example
   * ```json
   * {"positionSource": {"systemName": "ScrollPositionSource", "selector": "#chapter-2"}}
   * ```
   */
  positionSource?: Partial<IPositionSourceConfig>;
  /**
   * Optional container provider settings for this timeline only, merged over
   * `timelineProviderSettings[type].container` by the same rules as
   * `positionSource`. Timelines with the same effective settings share
   * one container provider.
   */
  containerProvider?: Partial<IContainerProviderConfig>;
}

/**
 * Configuration for an operation within an action.
 *
 * Operations are atomic functions that perform specific tasks
 * (DOM manipulation, data operations, etc.).
 *
 * @typeParam T - The operation data type
 */
export interface IOperationConfiguration<T extends TOperationData> {
  /** Unique identifier for the operation */
  id: string;
  /** Name of the operation to execute (e.g., 'selectElement', 'animateWithClass') */
  systemName: string;
  /** Optional data passed to the operation */
  operationData?: T;
}

/**
 * Base configuration for an action.
 *
 * Actions are named sequences of operations that execute together.
 */
export interface IActionConfiguration {
  /** Unique identifier for the action */
  id: string;
  /** Human-readable name for the action */
  name: string;
  /** Operations to execute when the action starts */
  startOperations: IOperationConfiguration<TOperationData>[];
}

/**
 * Configuration for an action that has both start and end operations.
 *
 * Endable actions execute startOperations when triggered and
 * endOperations when completed or reversed.
 */
export interface IEndableActionConfiguration extends IActionConfiguration {
  /** Operations to execute when the action ends */
  endOperations: IOperationConfiguration<TOperationData>[];
}

/**
 * Configuration for a timeline-bound action with duration.
 *
 * Timeline actions execute at specific time ranges within a timeline.
 */
export interface ITimelineActionConfiguration
  extends IEndableActionConfiguration {
  /** Time range when this action is active (start/end in seconds) */
  duration: IDuration;
}

/**
 * Configuration for an event-triggered action.
 *
 * Event actions execute in response to eventbus events.
 */
export interface IEventActionConfiguration extends IActionConfiguration {
  /** Name of the event that triggers this action */
  eventName: string;
  /** Optional event topic for filtering (defaults to global topic) */
  eventTopic?: string;
}

export interface IResolvedOperation {
  id: string;
  systemName: string;
  operationData: TOperationData;
  instance: TOperation<any>;
}
