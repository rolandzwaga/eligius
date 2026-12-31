import {
  CaptionsEventbusAdapter,
  EngineEventbusAdapter,
  EngineInputAdapter,
  type IAdapter,
  LocaleEventbusAdapter,
  MessageAdapter,
  RouteHistoryAdapter,
} from '@adapters/index.ts';
import {LanguagePreference} from '@adapters/language-preference.ts';
import {ConfigurationResolver} from '@configuration/configuration-resolver.ts';
import {
  effectiveContainerProvider,
  effectivePositionSource,
  overridesContainerProvider,
  overridesPositionSource,
  providerConfigKey,
} from '@configuration/timeline-provider-overrides.ts';
import type {
  IEngineConfiguration,
  IPositionSourceConfig,
  IResolvedEngineConfiguration,
  IResolvedTimelineConfiguration,
  ITimelineProviderSettings,
} from '@configuration/types.ts';
import {
  ActionRegistryEventbusListener,
  Eventbus,
  type IEventbus,
  type TEventbusRemover,
} from '@eventbus/index.ts';
import {createBroadcastChannelTransport} from '@messages/broadcast-channel-transport.ts';
import {clearChainCache} from '@operation/helper/chain-cache.ts';
import {clearExpressionCache} from '@operation/helper/expression-cache.ts';
import {clearGlobals} from '@operation/helper/globals.ts';
import {clearJsonCache} from '@operation/load-json.ts';
import type {
  IContainerProvider,
  IPlaylist,
  IPositionSource,
} from '@timelineproviders/types.ts';
import {EngineServices, importSystemEntry} from '@/engine-services.ts';
import type {IDevtoolsEngine, IDevtoolsHook} from './devtools-types.ts';
import {LocaleLoader} from './locale/locale-loader.ts';
import {LocaleManager} from './locale/locale-manager.ts';
import {
  type ILocaleReference,
  type ILocalesConfiguration,
  isLocaleReference,
  type TLanguageCode,
} from './locale/types.ts';
import type {
  IEligiusEngine,
  IEligiusEngineOptions,
  IEngineFactory,
  IEngineFactoryOptions,
  IEngineFactoryResult,
  IFrameScheduler,
  IMessageTransport,
  ISimpleResourceImporter,
  ITimelineProviderInfo,
  TimelineTypes,
  TMotion,
} from './types.ts';

/**
 * Number of engines created by any factory whose destroy() has not run yet.
 * The global data store (see globals.ts) and the loadJson cache are
 * module-wide, so they are cleared only when this drops to zero.
 */
let liveEngineCount = 0;

/**
 * How long one external (`$ref`) locale file may take to load before
 * engine.init() rejects, in milliseconds.
 */
const LOCALE_LOAD_TIMEOUT_MS = 30000;

/**
 * @param motion - The `motion` option
 * @param windowRef - Its media query is asked for `'system'`
 * @returns Whether motion has to be left out at this moment
 * @throws Error for an unknown value: it would play all motion for a visitor
 * who cannot stand it, without a word
 */
function createMotionPreference(
  motion: TMotion = 'full',
  windowRef: Window
): () => boolean {
  switch (motion) {
    case 'full':
      return () => false;
    case 'reduced':
      return () => true;
    case 'system': {
      // Live: `matches` follows the setting of the visitor
      const query = windowRef.matchMedia?.('(prefers-reduced-motion: reduce)');
      return () => query?.matches ?? false;
    }
    default:
      throw new Error(
        `EngineFactory: unknown motion '${String(motion)}': use 'system', 'full' or 'reduced'`
      );
  }
}

type TDevtoolsWindow = Window & {__ELIGIUS_DEVTOOLS_HOOK__?: IDevtoolsHook};

/**
 * The EngineFactory is used to create and initialize an {@link IEligiusEngine} instance.
 *
 * It prepares a resolved configuration and creates the engine based on the class defined in the configuration.
 *
 * @example Loading a configuration and creating an IEligiusEngine instance
 * ```ts
 * import { IEngineConfiguration, EngineFactory, EligiusResourceImporter } from 'eligius';
 * import * as engineConfig from './my-eligius-config.json';
 *
 * const factory = new EngineFactory(new EligiusResourceImporter(), window);
 *
 * const { engine } = factory.createEngine((engineConfig as unknown) as IEngineConfiguration);
 *
 * engine.init().then(()=> {console.log('Eligius engine ready for business');});
 * ```
 */
export class EngineFactory implements IEngineFactory {
  /** The eventbus from the options, shared by every engine; see `options` */
  private _sharedEventbus: IEventbus | undefined;
  /**
   * Every eventbus registration the factory made that is still in place.
   * An engine's destroy() removes its own; factory.destroy() the rest.
   */
  private _eventRemovers: Set<TEventbusRemover> = new Set();
  /** Live engines on the shared eventbus */
  private _liveSharedEngines = 0;
  private _importer: ISimpleResourceImporter;
  private _windowRef: Window;
  private _options: IEngineFactoryOptions | undefined;
  private _windowFrameScheduler: IFrameScheduler | undefined;
  /** Follows the `motion` option */
  private readonly _isMotionReduced: () => boolean;

  /**
   * @param importer - Resolves system names (engine, operations, controllers,
   * providers) to their implementations
   * @param windowRef - The window the engines run in
   * @param options - Optional settings. Without `options.eventbus` every
   * engine gets its own eventbus; see {@link IEngineFactoryOptions.eventbus}.
   * @throws Error when `options.motion` is not one of its three values
   */
  constructor(
    importer: ISimpleResourceImporter,
    windowRef: Window,
    options?: IEngineFactoryOptions
  ) {
    this._importer = importer;
    this._windowRef = windowRef;
    this._options = options;
    this._sharedEventbus = options?.eventbus;
    this._isMotionReduced = createMotionPreference(options?.motion, windowRef);
  }

  /**
   * Destroys the factory and cleans up all registered request handlers.
   */
  destroy() {
    const removers = [...this._eventRemovers];
    this._eventRemovers.clear();
    removers.forEach(remove => remove());
  }

  private _importSystemEntry(systemName: string): any {
    return importSystemEntry(this._importer, systemName);
  }

  /**
   * The frame scheduler over the factory window, shared by the engines this
   * factory creates without `engineOptions.frameScheduler`.
   */
  private _getWindowFrameScheduler(): IFrameScheduler {
    this._windowFrameScheduler ??= createWindowFrameScheduler(this._windowRef);
    return this._windowFrameScheduler;
  }

  /**
   * Creates a fully wired engine with adapters and event handlers.
   *
   * This method:
   * - Resolves the configuration
   * - Creates timeline providers
   * - Instantiates the engine and locale manager
   * - Creates and connects adapters for eventbus integration
   *
   * Unless the factory was given an eventbus, the engine gets an eventbus of
   * its own, so several live engines from one factory do not answer each
   * other's requests or react to each other's commands. When this method
   * throws, nothing it registered is left on the eventbus and pending
   * external locale loads are aborted.
   *
   * External (`$ref`) locales are loaded with a 30 second timeout per file.
   * Destroying the engine (through the returned `destroy()` or
   * `engine.destroy()`) aborts loads that are still pending, disconnects the
   * adapters and removes the engine's eventbus registrations.
   *
   * Each engine gets its own {@link EngineServices}: its actions and
   * operations look up actions, imports and the engine root there, never on
   * the eventbus, so they always resolve against their own engine.
   *
   * With {@link IEngineFactoryOptions.routeHistory}, the engine also gets a
   * {@link RouteHistoryAdapter} on the factory window, connected here (so it
   * listens to Back and Forward before `init()`) and disconnected when the
   * engine is destroyed.
   *
   * @param configuration - The engine configuration
   * @returns Engine result with engine, locale manager, eventbus, and destroy function
   * @throws Error when the configuration cannot be resolved or a provider
   * cannot be created
   */
  createEngine(configuration: IEngineConfiguration): IEngineFactoryResult {
    const {systemName} = configuration.engine;
    const EngineClass = this._importSystemEntry(systemName);

    const ownsEventbus = !this._sharedEventbus;
    const eventbus = this._sharedEventbus ?? new Eventbus();
    if (!ownsEventbus && this._liveSharedEngines > 0) {
      console.warn(
        '[EngineFactory] Creating a second live engine on a shared eventbus: requests such as request-current-timeline-position are answered by the first engine and commands reach both. Use a factory without options.eventbus to give each engine its own eventbus.'
      );
    }
    const services = new EngineServices(this._importer, eventbus);
    services.setMotionPreference(this._isMotionReduced);

    // Registrations that belong to this engine. The returned destroy() removes
    // them; they are also tracked factory-wide, so factory.destroy() still
    // removes them if the engine is never destroyed.
    const engineRemovers: TEventbusRemover[] = [];
    const addEngineRemover = (remover: TEventbusRemover) => {
      engineRemovers.push(remover);
      this._eventRemovers.add(remover);
    };
    // Aborts this engine's pending external locale loads.
    const localeLoads = new AbortController();
    const removeEngineRegistrations = () => {
      const removers = engineRemovers.splice(0);
      removers.forEach(remove => {
        this._eventRemovers.delete(remove);
        remove();
      });
      if (ownsEventbus) {
        eventbus.clear();
      }
    };

    let engineInstance: IEligiusEngine;
    let localeManager: LocaleManager;
    let adapters: IAdapter[] = [];
    let released = false;
    // Undoes what a successful createEngine set up, once, whether the engine
    // is destroyed through the returned destroy() or engine.destroy().
    const releaseEngine = () => {
      if (released) {
        return;
      }
      released = true;
      adapters.forEach(adapter => adapter.disconnect());
      removeEngineRegistrations();
      services.dispose();
      liveEngineCount--;
      if (!ownsEventbus) {
        this._liveSharedEngines--;
      }
      // The global data store is shared by every engine on the page,
      // so only clear it once no engine is left to use it.
      if (liveEngineCount === 0) {
        clearGlobals();
        clearJsonCache();
        clearExpressionCache();
        clearChainCache();
      }
    };
    let engineInputAdapter: EngineInputAdapter;
    let routeHistoryAdapter: RouteHistoryAdapter | undefined;
    let languagePreference: LanguagePreference | undefined;
    let messageAdapter: MessageAdapter | undefined;
    try {
      // Resolve first: it throws on unknown names and duplicate actions, and
      // nothing is registered on the eventbus yet.
      const actionRegistryListener = configuration.eventActions?.length
        ? new ActionRegistryEventbusListener()
        : undefined;
      const resolver = new ConfigurationResolver(
        this._importer,
        eventbus,
        services
      );
      const [actionLookup, resolvedConfiguration] = resolver.process(
        configuration,
        actionRegistryListener
      );
      services.setActions(actionLookup);

      const timelineProviders = this._createTimelineProviders(
        resolvedConfiguration
      );
      const timelineProvidersByUri = this.createTimelineProvidersByUri(
        resolvedConfiguration,
        timelineProviders
      );

      if (actionRegistryListener) {
        addEngineRemover(
          eventbus.registerEventlistener(actionRegistryListener)
        );
      }

      // Initialize locale manager with locales from configuration
      const {language, locales} = configuration;
      languagePreference = this._createLanguagePreference(configuration);
      localeManager = new LocaleManager({
        defaultLocale: language as TLanguageCode,
        locale: languagePreference?.chooseFirst(),
      });
      languagePreference?.follow(localeManager);

      // Load inline locales now; external ($ref) locales load in the
      // background and engine.init() waits for them.
      const localesReady = this._loadLocales(
        localeManager,
        locales,
        localeLoads.signal
      );

      const engineOptions = this._options?.engineOptions;
      const options: IEligiusEngineOptions = {
        ...engineOptions,
        frameScheduler:
          engineOptions?.frameScheduler ?? this._getWindowFrameScheduler(),
      };
      engineInstance = new EngineClass(
        resolvedConfiguration,
        eventbus,
        timelineProviders,
        localeManager,
        timelineProvidersByUri,
        localesReady,
        options
      );
      services.setEngine(engineInstance);

      // Create and connect adapters
      engineInputAdapter = new EngineInputAdapter(
        engineInstance,
        eventbus,
        this._windowRef,
        {
          playToggleHotkey: this._options?.playToggleHotkey,
          ...this._options?.input,
        }
      );
      const routeHistory = this._options?.routeHistory;
      if (routeHistory) {
        routeHistoryAdapter = new RouteHistoryAdapter(
          engineInstance,
          this._windowRef,
          routeHistory === true ? undefined : routeHistory
        );
        // Menu links (services.getRouteHref) use the hash the URL follows
        services.setRouteHashPrefix(routeHistoryAdapter.prefix);
      }
      if (configuration.messages !== undefined) {
        messageAdapter = new MessageAdapter(
          engineInstance,
          eventbus,
          configuration.messages,
          this._messageTransport(),
          () => services.messageObserver
        );
        services.setMessageSender(messageAdapter);
      }
      adapters = [
        new EngineEventbusAdapter(engineInstance, eventbus),
        new LocaleEventbusAdapter(localeManager, eventbus, engineInstance),
        new CaptionsEventbusAdapter(
          engineInstance,
          eventbus,
          localeManager,
          timelineProvidersByUri
        ),
        ...(routeHistoryAdapter ? [routeHistoryAdapter] : []),
        ...(messageAdapter ? [messageAdapter] : []),
        engineInputAdapter,
      ];
      adapters.forEach(adapter => adapter.connect());
      // Also when the engine is destroyed without the returned destroy().
      // The key bindings and the URL listeners go too, so a destroyed engine
      // keeps no hotkey and follows no Back press. The rest is released once
      // the other 'destroyed' listeners have run.
      engineInstance.on('destroyed', () => {
        localeLoads.abort();
        engineInputAdapter.disconnect();
        routeHistoryAdapter?.disconnect();
        languagePreference?.disconnect();
        messageAdapter?.disconnect();
        queueMicrotask(releaseEngine);
      });
    } catch (error) {
      localeLoads.abort();
      languagePreference?.disconnect();
      adapters.forEach(adapter => adapter.disconnect());
      removeEngineRegistrations();
      services.dispose();
      throw error;
    }

    liveEngineCount++;
    if (!ownsEventbus) {
      this._liveSharedEngines++;
    }

    let destroyPromise: Promise<void> | undefined;
    const destroyEngine = async () => {
      // Stop external input first, so no key press restarts playback and no
      // Back press navigates.
      engineInputAdapter.disconnect();
      routeHistoryAdapter?.disconnect();
      languagePreference?.disconnect();
      // The end operations can still send a message, but nothing reacts to one
      messageAdapter?.stopReceiving();
      // A pending locale load must not resume after destroy.
      localeLoads.abort();

      try {
        // Destroy the engine while the eventbus adapters and the services
        // are still live: end operations may need request responders (for
        // example 'request-translation') and the engine root.
        // engineInstance.destroy() also destroys the localeManager.
        await engineInstance.destroy();
      } finally {
        releaseEngine();
      }
    };

    this._registerWithDevtools({
      protocolVersion: 1,
      engine: engineInstance,
      eventbus,
      localeManager,
      services,
      configuration,
    });

    // Return the factory result
    return {
      engine: engineInstance,
      localeManager,
      eventbus,
      services,
      destroy: () => {
        // Calling it again returns the first call's promise.
        destroyPromise ??= destroyEngine();
        return destroyPromise;
      },
    };
  }

  /** What opens the channel of an engine, `undefined` for no channel */
  private _messageTransport():
    | ((channel: string) => IMessageTransport)
    | undefined {
    const option = this._options?.messages;
    if (option === false) {
      return undefined;
    }
    return (
      option?.transport ??
      (channel => createBroadcastChannelTransport(this._windowRef, channel))
    );
  }

  private _createLanguagePreference({
    language,
    locales,
  }: IEngineConfiguration): LanguagePreference | undefined {
    const option = this._options?.languagePreference;
    if (!option) {
      return undefined;
    }
    return new LanguagePreference(
      this._windowRef,
      {
        configured: language as TLanguageCode,
        available: Object.keys(locales ?? {}) as TLanguageCode[],
      },
      option === true ? undefined : option
    );
  }

  /**
   * Hands a new engine to the developer tools, when they put their hook on
   * the factory window (see {@link IDevtoolsHook}).
   *
   * @param registration - The engine and what belongs to it
   */
  private _registerWithDevtools(registration: IDevtoolsEngine): void {
    const {__ELIGIUS_DEVTOOLS_HOOK__: hook} = this
      ._windowRef as TDevtoolsWindow;
    if (hook === undefined) {
      return;
    }
    try {
      hook.registerEngine(registration);
    } catch (error) {
      console.error('[EngineFactory] the devtools hook failed', error);
    }
  }

  /**
   * Loads the configured locales into the locale manager.
   *
   * Inline locale data is loaded synchronously. Entries that reference an
   * external file (`{$ref: '...'}`) are fetched with {@link LocaleLoader},
   * with a timeout per file and `signal` to abort them.
   *
   * @param localeManager - The manager to load the locales into
   * @param locales - The configured locales
   * @param signal - Aborts the external loads; once aborted, nothing more is
   * loaded into the manager
   * @returns A promise that settles when the external locales are loaded, or
   * undefined when there are none. It rejects with an error naming the locale
   * that failed.
   */
  private _loadLocales(
    localeManager: LocaleManager,
    locales: ILocalesConfiguration | undefined,
    signal: AbortSignal
  ): Promise<void> | undefined {
    if (!locales) {
      return undefined;
    }

    const references = new Map<TLanguageCode, ILocaleReference>();
    for (const [locale, entry] of Object.entries(locales)) {
      if (isLocaleReference(entry)) {
        references.set(locale as TLanguageCode, entry);
      } else {
        localeManager.loadLocale(locale as TLanguageCode, entry);
      }
    }

    if (references.size === 0) {
      return undefined;
    }

    const loader = new LocaleLoader({
      timeoutMs: LOCALE_LOAD_TIMEOUT_MS,
      signal,
    });
    const loads = [...references].map(([locale, reference]) =>
      loader.load(locale, reference).then(
        result => {
          if (signal.aborted) {
            throw new Error(
              `[EngineFactory] Loading locale '${locale}' was aborted because the engine was destroyed`
            );
          }
          localeManager.loadLocale(result.locale, result.data);
        },
        (error: unknown) => {
          const message =
            error instanceof Error ? error.message : String(error);
          throw new Error(
            `[EngineFactory] Failed to load locale '${locale}' from '${reference.$ref}': ${message}`,
            {cause: error}
          );
        }
      )
    );
    const ready = Promise.all(loads).then(() => undefined);
    // An engine that is never initialised must not cause an unhandled
    // rejection; init() still receives the rejection through `ready`.
    ready.catch(() => {});
    return ready;
  }

  private _createTimelineProviders(
    configuration: IResolvedEngineConfiguration
  ): Record<TimelineTypes, ITimelineProviderInfo> {
    // Delegate to the new config-driven method
    return this.createTimelineProvidersForConfig(configuration);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Config-Driven Factory Methods
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Creates a position source for a specific timeline based on configuration.
   *
   * The position source class is resolved dynamically via the resource importer
   * using the `systemName` property from the configuration.
   *
   * @param timeline - The resolved timeline configuration
   * @param settings - The timeline provider settings containing position source config
   * @returns A configured position source
   * @throws Error if the position source class cannot be resolved
   */
  createPositionSourceForTimeline(
    timeline: IResolvedEngineConfiguration['timelines'][number],
    settings: ITimelineProviderSettings
  ): IPositionSource {
    const config = settings.positionSource;
    const {systemName, ...options} = config;

    const PositionSourceClass = this._importSystemEntry(systemName);

    // Merge timeline-specific values with config options
    const constructorConfig = {
      ...options,
      duration: timeline.duration,
    };

    return new PositionSourceClass(constructorConfig);
  }

  /**
   * Creates a container provider based on timeline provider settings.
   *
   * The container provider class is resolved dynamically via the resource importer
   * using the `systemName` property from the configuration.
   *
   * @param settings - The timeline provider settings
   * @returns A container provider, or undefined if not configured
   * @throws Error if the container provider class cannot be resolved
   */
  createContainerProviderForTimeline(
    settings: ITimelineProviderSettings
  ): IContainerProvider | undefined {
    if (!settings.container) {
      return undefined;
    }

    const {systemName, ...options} = settings.container;
    const ContainerProviderClass = this._importSystemEntry(systemName);

    return new ContainerProviderClass(options);
  }

  /**
   * Creates a playlist based on timeline provider settings.
   *
   * The playlist class is resolved dynamically via the resource importer
   * using the `systemName` property from the configuration.
   *
   * @param settings - The timeline provider settings
   * @returns A playlist, or undefined if not configured
   * @throws Error if the playlist class cannot be resolved
   */
  createPlaylistForTimeline(
    settings: ITimelineProviderSettings
  ): IPlaylist | undefined {
    if (!settings.playlist) {
      return undefined;
    }

    const {systemName, ...options} = settings.playlist;
    const PlaylistClass = this._importSystemEntry(systemName);

    return new PlaylistClass(options);
  }

  /**
   * Assembles a complete ITimelineProviderInfo from timeline and settings.
   *
   * This is the main entry point for creating provider info with the new
   * configuration-driven architecture.
   *
   * @param timeline - The resolved timeline configuration
   * @param settings - The timeline provider settings
   * @returns A complete timeline provider info with all components
   */
  createTimelineProviderInfo(
    timeline: IResolvedEngineConfiguration['timelines'][number],
    settings: ITimelineProviderSettings
  ): ITimelineProviderInfo {
    return {
      positionSource: this.createPositionSourceForTimeline(timeline, settings),
      containerProvider: this.createContainerProviderForTimeline(settings),
      playlist: this.createPlaylistForTimeline(settings),
    };
  }

  /**
   * Creates timeline providers for all configured timeline types using the new
   * configuration-driven architecture.
   *
   * This method iterates over timelineProviderSettings and creates a
   * ITimelineProviderInfo for each configured timeline type by:
   * 1. Finding the first timeline that matches the type, skipping timelines
   *    whose `positionSource` override changes the type's settings (when
   *    every timeline of the type has one, the first timeline is used)
   * 2. Using the timeline's duration for the position source
   * 3. Assembling components from the settings
   *
   * @param configuration - The resolved engine configuration
   * @returns A record of timeline types to their provider info
   * @throws Error if a provider setting has no matching timeline in config
   */
  createTimelineProvidersForConfig(
    configuration: IResolvedEngineConfiguration
  ): Record<TimelineTypes, ITimelineProviderInfo> {
    const {timelineProviderSettings, timelines} = configuration;

    const result = Object.entries(timelineProviderSettings ?? {}).reduce<
      Record<TimelineTypes, ITimelineProviderInfo>
    >(
      (acc, [timelineType, settings]) => {
        if (!settings) {
          return acc;
        }

        // The first timeline of this type that uses the type's position
        // source settings unchanged
        const matchingTimeline = representativeTimeline(
          timelines,
          timelineType as TimelineTypes,
          settings
        );
        if (!matchingTimeline) {
          throw new Error(
            `Timeline provider settings for '${timelineType}' has no matching timeline in configuration`
          );
        }

        acc[timelineType as TimelineTypes] = this.createTimelineProviderInfo(
          matchingTimeline,
          settings
        );
        return acc;
      },
      {} as Record<TimelineTypes, ITimelineProviderInfo>
    );

    return result;
  }

  /**
   * Creates the timeline provider for every timeline, keyed by timeline URI.
   *
   * The first timeline of each type reuses the provider created for that type
   * by {@link createTimelineProvidersForConfig}. Every other timeline gets its
   * own position source, constructed with its own duration, and shares the
   * type's container provider and playlist.
   *
   * A timeline whose `positionSource` or `containerProvider` override changes
   * the settings of its type gets that component built from the merged
   * settings (see `ITimelineConfiguration.positionSource`). The
   * components it does not override, and the playlist, come from its type.
   *
   * Position sources that render their own DOM container (they implement
   * `IContainerProvider`, like VideoPositionSource) take their duration from
   * the media rather than from the timeline. They are shared by all timelines
   * of a type with the same effective settings, so switching timelines does
   * not create a second video element; a timeline whose override changes the
   * video settings gets a video element of its own. Overridden container
   * providers are shared the same way.
   *
   * @param configuration - The resolved engine configuration
   * @param providersByType - The providers created per timeline type
   * @returns A record of timeline URIs to their provider info
   * @throws Error when a position source or container provider cannot be
   * imported, or an overridden position source has no `systemName`
   */
  createTimelineProvidersByUri(
    configuration: IResolvedEngineConfiguration,
    providersByType: Record<TimelineTypes, ITimelineProviderInfo>
  ): Record<string, ITimelineProviderInfo> {
    const {timelineProviderSettings, timelines} = configuration;
    const result: Record<string, ITimelineProviderInfo> = {};
    const sharedSources = new Map<string, IPositionSource>();
    const sharedContainers = new Map<string, IContainerProvider | undefined>();

    timelines?.forEach(timeline => {
      const typeProvider: ITimelineProviderInfo | undefined =
        providersByType[timeline.type];
      const settings = timelineProviderSettings?.[timeline.type];
      const ownSource = overridesPositionSource(timeline, settings);
      const ownContainer = overridesContainerProvider(timeline, settings);

      const typeInfo =
        !ownSource && typeProvider && settings
          ? this._typeProviderInfo(timeline, timelines, settings, typeProvider)
          : undefined;
      if (!ownSource && !ownContainer) {
        if (typeInfo) {
          result[timeline.uri] = typeInfo;
        }
        return;
      }

      const positionSource = ownSource
        ? this._overriddenPositionSource(timeline, settings, sharedSources)
        : typeInfo?.positionSource;
      if (!positionSource) {
        return;
      }

      result[timeline.uri] = {
        positionSource,
        containerProvider: ownContainer
          ? this._overriddenContainerProvider(
              timeline,
              settings,
              sharedContainers
            )
          : typeProvider?.containerProvider,
        playlist: typeProvider?.playlist,
      };
    });

    return result;
  }

  /**
   * The provider of a timeline that uses the settings of its type: the type
   * provider itself for the timeline it was created for and for sources with
   * their own container, otherwise a new position source with the timeline's
   * duration next to the type's container provider and playlist.
   */
  private _typeProviderInfo(
    timeline: IResolvedTimelineConfiguration,
    timelines: IResolvedTimelineConfiguration[],
    settings: ITimelineProviderSettings,
    typeProvider: ITimelineProviderInfo
  ): ITimelineProviderInfo {
    if (
      representativeTimeline(timelines, timeline.type, settings) === timeline ||
      hasIntrinsicContainer(typeProvider.positionSource)
    ) {
      return typeProvider;
    }
    return {
      positionSource: this.createPositionSourceForTimeline(timeline, settings),
      containerProvider: typeProvider.containerProvider,
      playlist: typeProvider.playlist,
    };
  }

  /**
   * Creates the position source of a timeline from its override merged over
   * the type's settings. Sources with their own container are shared by the
   * timelines of a type with the same merged settings.
   */
  private _overriddenPositionSource(
    timeline: IResolvedTimelineConfiguration,
    settings: ITimelineProviderSettings | undefined,
    sharedSources: Map<string, IPositionSource>
  ): IPositionSource {
    const config = effectivePositionSource(timeline, settings);
    if (!config || typeof config.systemName !== 'string') {
      throw new Error(
        `Timeline '${timeline.uri}' has a positionSource override without a systemName, and there are no timelineProviderSettings.${timeline.type} to merge it over.`
      );
    }
    const timelineSettings: ITimelineProviderSettings = {
      positionSource: config as IPositionSourceConfig,
    };
    const SourceClass = this._importSystemEntry(config.systemName);
    if (!isIntrinsicContainerClass(SourceClass)) {
      return this.createPositionSourceForTimeline(timeline, timelineSettings);
    }

    const key = `${timeline.type}:${providerConfigKey(config)}`;
    let source = sharedSources.get(key);
    if (!source) {
      source = this.createPositionSourceForTimeline(timeline, timelineSettings);
      sharedSources.set(key, source);
    }
    return source;
  }

  /**
   * Creates the container provider of a timeline from its override merged
   * over the type's settings, shared by the timelines of a type with the
   * same merged settings.
   */
  private _overriddenContainerProvider(
    timeline: IResolvedTimelineConfiguration,
    settings: ITimelineProviderSettings | undefined,
    sharedContainers: Map<string, IContainerProvider | undefined>
  ): IContainerProvider | undefined {
    const config = effectiveContainerProvider(timeline, settings);
    const key = `${timeline.type}:${providerConfigKey(config)}`;
    if (!sharedContainers.has(key)) {
      sharedContainers.set(
        key,
        this.createContainerProviderForTimeline({
          container: config,
        } as ITimelineProviderSettings)
      );
    }
    return sharedContainers.get(key);
  }
}

/**
 * A frame scheduler over the given window's `requestAnimationFrame` and
 * `cancelAnimationFrame`, so an engine in an iframe runs on that iframe's
 * frames. Both are looked up on every call, not captured.
 *
 * Frame timestamps are converted to the time origin of the global
 * `performance`, which `RafPositionSource` anchors its clock to (through
 * `document.timeline` or `performance.now()`). An iframe's timestamps count
 * from the iframe's own time origin; unconverted, the source would compute
 * every frame position against the wrong anchor. When both origins are the
 * same, callbacks are passed on unchanged.
 *
 * @param windowRef - The window whose animation frames to use
 * @returns The scheduler
 */
function createWindowFrameScheduler(windowRef: Window): IFrameScheduler {
  const offset = timeOriginOffset(windowRef);
  // one wrapper per callback: the frame clock passes the same callback for
  // every frame, so a running clock does not allocate
  const wrappers = new WeakMap<FrameRequestCallback, FrameRequestCallback>();
  const convert = (callback: FrameRequestCallback): FrameRequestCallback => {
    if (offset === 0) {
      return callback;
    }
    let wrapper = wrappers.get(callback);
    if (!wrapper) {
      wrapper = time => callback(time + offset);
      wrappers.set(callback, wrapper);
    }
    return wrapper;
  };
  return {
    requestFrame: callback => {
      if (typeof windowRef.requestAnimationFrame !== 'function') {
        throw new Error(
          'EngineFactory: the factory window has no requestAnimationFrame; pass options.engineOptions.frameScheduler'
        );
      }
      return windowRef.requestAnimationFrame(convert(callback));
    },
    cancelFrame: handle => {
      windowRef.cancelAnimationFrame?.(handle);
    },
  };
}

/**
 * Milliseconds to add to a timestamp of the given window's animation frames
 * to put it on the time scale of the global `performance.now()`. 0 when
 * either time origin is unknown.
 */
function timeOriginOffset(windowRef: Window): number {
  const own = (windowRef as Partial<Window>).performance?.timeOrigin;
  const global = globalThis.performance?.timeOrigin;
  if (
    typeof own !== 'number' ||
    typeof global !== 'number' ||
    !Number.isFinite(own) ||
    !Number.isFinite(global)
  ) {
    return 0;
  }
  return own - global;
}

function hasIntrinsicContainer(source: IPositionSource): boolean {
  const candidate = source as Partial<IContainerProvider>;
  return (
    typeof candidate.getContainer === 'function' &&
    typeof candidate.onContainerReady === 'function'
  );
}

/**
 * Whether instances of the position source class render their own container,
 * judged from its prototype so no instance is needed.
 */
function isIntrinsicContainerClass(SourceClass: unknown): boolean {
  const prototype = (SourceClass as {prototype?: unknown})?.prototype;
  return (
    typeof prototype === 'object' &&
    prototype !== null &&
    hasIntrinsicContainer(prototype as IPositionSource)
  );
}

/**
 * The timeline the provider of a type is created for: the first timeline of
 * the type that uses the type's position source settings unchanged, or the
 * first timeline of the type when every one of them overrides them.
 */
function representativeTimeline(
  timelines: IResolvedTimelineConfiguration[],
  type: TimelineTypes,
  settings: ITimelineProviderSettings
): IResolvedTimelineConfiguration | undefined {
  const ofType = timelines.filter(t => t.type === type);
  return (
    ofType.find(t => !overridesPositionSource(t, settings)) ?? ofType.at(0)
  );
}
