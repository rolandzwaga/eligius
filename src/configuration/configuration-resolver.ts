import {Action, EndableAction, TimelineAction} from '@action/index.ts';
import type {IAction} from '@action/types.ts';
import {ConfigurationPathError} from '@configuration/configuration-path-error.ts';
import {
  assertRouteShapes,
  resolveRoutes,
} from '@configuration/route-resolution.ts';
import {
  effectiveContainerProvider,
  effectivePositionSource,
} from '@configuration/timeline-provider-overrides.ts';
import type {
  IActionConfiguration,
  IEndableActionConfiguration,
  IEngineConfiguration,
  IEventActionConfiguration,
  IOperationConfiguration,
  IResolvedActionConfiguration,
  IResolvedEndableActionConfiguration,
  IResolvedEngineConfiguration,
  IResolvedOperation,
  IResolvedTimelineConfiguration,
  ITimelineActionConfiguration,
  ITimelineConfiguration,
} from '@configuration/types.ts';
import type {ActionRegistryEventbusListener} from '@eventbus/index.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {assertMessages} from '@messages/message-declarations.ts';
import {deepCopy} from '@operation/helper/deep-copy.ts';
import {findFlowControlProblems} from '@operation/helper/flow-control-structure.ts';
import {resolvePropertyChain} from '@operation/helper/resolve-property-chain.ts';
import type {TOperationData} from '@operation/types.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import {isFunction} from '@util/guards/is-function.ts';
import {isObject} from '@util/guards/is-object.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {isString} from '@util/guards/is-string.ts';
import {childPath} from '@util/json-path.ts';
import {isDefined} from 'ts-is-present';
import type {IEngineServices} from '@/engine-services.ts';
import type {
  IConfigurationResolver,
  IConfigurationResolverOptions,
  IConfigurationWarning,
  IDuration,
  ISimpleResourceImporter,
} from '../types.ts';

type TWarn = (warning: IConfigurationWarning) => void;

/**
 * The default warning handler: writes the warning to the console.
 */
function warnToConsole(warning: IConfigurationWarning): void {
  console.warn(
    `Eligius configuration warning at ${warning.path}: ${warning.message}`
  );
}

/**
 * Takes an `IEngineConfiguration` instance and return an `IResolvedEngineConfiguration`.
 * This means all system names within the configuration will be resolved to their associated instances.
 *
 * If the given configuration includes event actions, then those will be registered in the given
 * `ActionRegistryEventbusListener`. They are registered only after the whole configuration
 * has been accepted, so a configuration that `process` rejects leaves the listener untouched.
 *
 * Every error names the JSON path of the offending value.
 *
 * @throws When an operation's `systemName` does not resolve to an operation function (including
 * controller, timeline provider, custom function and class exports of the importer). The message
 * suggests the closest operation names the importer lists, which include the custom operations
 * registered with `EligiusResourceImporter`.
 * @throws When two actions (or an action and an event action) share the same name.
 * @throws When `actions`, `initActions`, `timelines`, an action's `startOperations` or
 * `endOperations`, or a timeline's `timelineActions` is not an array, or an entry of one is not
 * an object.
 * @throws When a timeline action has no valid `duration`, or when a timeline's `type` has no
 * entry in `timelineProviderSettings` and the timeline has no `positionSource` with a `systemName`
 * of its own.
 * @throws When a timeline's `positionSource` or `containerProvider` override is not an object,
 * names a `systemName` the importer does not provide, or leaves out a setting that the provider
 * requires (for example `selector` of `ScrollPositionSource`) once it is merged over the type's
 * settings.
 * @throws When a VideoPositionSource has an 'options' key, at timelineProviderSettings.<type>.positionSource
 * or at a timeline's positionSource override (also when the override inherits VideoPositionSource from its
 * type). 4.0.0 removed the video.js player options.
 * @throws When a `template:`, `json:` or `config:` placeholder cannot be resolved.
 *
 * Control-flow blocks that are not well formed (an `endWhen` without a `when`,
 * an `endWhen` that closes a `forEach`, a `when` that is never closed, a
 * `breakForEach` outside a `forEach`) are reported as warnings through
 * {@link IConfigurationResolverOptions.onWarning}, by default on the console.
 * The interpreter runs them as before: an operation list with such a block
 * fails at runtime, or runs with the wrong scope. They become errors in the
 * next major version. `eligius/lint` reports the same shapes as errors.
 */
export class ConfigurationResolver implements IConfigurationResolver {
  private readonly _warn: TWarn;

  /**
   * @param importer - Resolves system names to operations, controllers and providers
   * @param eventbus - The eventbus the resolved actions run on
   * @param services - The services of the engine the resolved actions run in
   * @param options - Optional. `onWarning` receives the configuration
   * warnings instead of the console.
   */
  constructor(
    private importer: ISimpleResourceImporter,
    private eventbus: IEventbus,
    private services: IEngineServices,
    options: IConfigurationResolverOptions = {}
  ) {
    this._warn = options.onWarning ?? warnToConsole;
  }

  process(
    configuration: IEngineConfiguration,
    actionRegistryListener?: ActionRegistryEventbusListener
  ): [Record<string, IAction>, IResolvedEngineConfiguration] {
    // The route list and route names can never be placeholders. Checked
    // before placeholders are resolved, so the linter, which stubs json:
    // imports, reports exactly what the runtime reports.
    assertRouteShapes(configuration.routes);
    // Nor can anything in the messages
    assertMessages(configuration.messages);

    // Resolve the imported placeholders (template:, json:) first, so that a config:
    // placeholder always sees the resolved value, regardless of property order.
    const imported = new WeakSet<object>();
    resolvePlaceholders(
      configuration,
      configuration,
      this.importer,
      'import',
      imported,
      ''
    );
    resolvePlaceholders(
      configuration,
      configuration,
      this.importer,
      'config',
      imported,
      ''
    );

    if (
      !isObject(configuration.timelineProviderSettings) &&
      !(
        configuration.timelineProviderSettings === undefined &&
        everyTimelineHasOwnPositionSource(configuration.timelines)
      )
    ) {
      throw new ConfigurationPathError(
        'timelineProviderSettings',
        `Configuration incomplete: it needs to have at least one timeline provider setting at timelineProviderSettings, got ${describeValue(configuration.timelineProviderSettings)}.`
      );
    }

    const resolvedConfig: IResolvedEngineConfiguration = {
      id: configuration.id,
      engine: {...configuration.engine},
      timelineProviderSettings:
        deepCopy(configuration.timelineProviderSettings) ?? {},
      containerSelector: configuration.containerSelector,
      cssFiles: deepCopy(configuration.cssFiles),
      language: configuration.language,
      layoutTemplate: configuration.layoutTemplate,
      availableLanguages: deepCopy(configuration.availableLanguages),
      actions: resolveActions(
        configuration.actions,
        this.importer,
        this.eventbus,
        this.services,
        'actions',
        this._warn
      ),
      initActions: resolveActions(
        configuration.initActions,
        this.importer,
        this.eventbus,
        this.services,
        'initActions',
        this._warn
      ),
      timelines: resolveTimelines(
        configuration.timelines,
        this.importer,
        this.eventbus,
        this.services,
        this._warn
      ),
    };
    // Action routes resolve against the resolved timelines, so this runs
    // after them and before any event action is registered
    resolvedConfig.routes = resolveRoutes(
      configuration.routes,
      resolvedConfig.timelines
    );

    assertTimelineProviderSettings(configuration, this.importer);

    let eventActions: IEventActionRegistration[] = [];
    if (isDefined(configuration.eventActions)) {
      assertListOfObjects(configuration.eventActions, 'eventActions');
      if (actionRegistryListener) {
        eventActions = resolveEventActions(
          configuration.eventActions,
          this.importer,
          this.eventbus,
          this.services,
          this._warn
        );
      }
    }

    const actionsLookup = createActionsLookup([
      ...(resolvedConfig.actions as IAction[]).map(
        (action, index) => [action, `actions[${index}]`] as const
      ),
      ...eventActions.map(
        ({action}, index) => [action, `eventActions[${index}]`] as const
      ),
    ]);

    // Register only now that the configuration is accepted, so a rejected
    // configuration leaves no live event actions behind.
    for (const {action, eventName, eventTopic} of eventActions) {
      actionRegistryListener?.registerAction(action, eventName, eventTopic);
    }

    return [actionsLookup, resolvedConfig];
  }
}

interface IEventActionRegistration {
  action: IAction;
  eventName: string;
  eventTopic?: string;
}

/**
 * Describes a value for an error message by its kind only, so configuration
 * data never ends up in a message.
 */
function describeValue(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'an array';
  }
  switch (typeof value) {
    case 'undefined':
      return 'undefined';
    case 'object':
      return 'an object';
    case 'number':
      return Number.isFinite(value) ? String(value) : 'a non-finite number';
    case 'string':
      return 'a string';
    case 'boolean':
      return 'a boolean';
    default:
      return `a ${typeof value}`;
  }
}

function assertArray(value: unknown, path: string): asserts value is unknown[] {
  if (!Array.isArray(value)) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: expected an array, got ${describeValue(value)}.`
    );
  }
}

function assertListOfObjects(
  value: unknown,
  path: string
): asserts value is unknown[] {
  assertArray(value, path);
  value.forEach((entry, index) => {
    if (!isObject(entry)) {
      const entryPath = childPath(path, index);
      throw new ConfigurationPathError(
        entryPath,
        `Invalid configuration at ${entryPath}: expected an object, got ${describeValue(entry)}.`
      );
    }
  });
}

/**
 * Every timeline needs a position source: from the provider settings of its
 * type, or from a `positionSource` override with a `systemName` of its own.
 * Otherwise the engine silently has no position source for it.
 *
 * Overrides are checked here so a mistake fails at resolution with its JSON
 * path, not at init or on the first switch to the timeline.
 */
function assertTimelineProviderSettings(
  configuration: IEngineConfiguration,
  importer: ISimpleResourceImporter
) {
  const settings = configuration.timelineProviderSettings ?? {};
  // Every type, including types no timeline uses, so the mistake fails fast
  for (const [type, typeSettings] of Object.entries(settings)) {
    if (isObject(typeSettings) && isObject(typeSettings.positionSource)) {
      assertNoVideoOptions(
        typeSettings.positionSource,
        typeSettings.positionSource.systemName,
        `${childPath('timelineProviderSettings', type)}.positionSource`
      );
    }
  }
  configuration.timelines.forEach((timeline, index) => {
    const path = `timelines[${index}]`;
    const {type} = timeline;
    const typeSettings =
      Object.hasOwn(settings, type) && isObject(settings[type])
        ? settings[type]
        : undefined;

    assertProviderOverride(
      timeline.positionSource,
      `${path}.positionSource`,
      'position source',
      importer
    );
    assertProviderOverride(
      timeline.containerProvider,
      `${path}.containerProvider`,
      'container provider',
      importer
    );

    // Before the missing-settings checks, so an old override whose sources
    // sit inside 'options' gets the real reason
    if (isObject(timeline.positionSource)) {
      assertNoVideoOptions(
        timeline.positionSource,
        effectivePositionSource(timeline, typeSettings)?.systemName,
        `${path}.positionSource`
      );
    }

    if (!typeSettings && !isString(timeline.positionSource?.systemName)) {
      const typePath = childPath('timelineProviderSettings', type);
      throw new ConfigurationPathError(
        typePath,
        `Missing timeline provider settings at ${typePath} for ${path} (type '${type}'). Add a provider for the '${type}' timeline type, or give ${path}.positionSource a systemName of its own.`
      );
    }

    if (isDefined(timeline.positionSource)) {
      assertMergedProviderSettings(
        effectivePositionSource(timeline, typeSettings),
        `${path}.positionSource`,
        `${childPath('timelineProviderSettings', type)}.positionSource`,
        'position source'
      );
    }
    if (isDefined(timeline.containerProvider)) {
      assertMergedProviderSettings(
        effectiveContainerProvider(timeline, typeSettings),
        `${path}.containerProvider`,
        `${childPath('timelineProviderSettings', type)}.container`,
        'container provider'
      );
    }
  });
}

/**
 * True when there are timelines and every one names its own position source,
 * so the configuration needs no `timelineProviderSettings`.
 */
function everyTimelineHasOwnPositionSource(timelines: unknown): boolean {
  return (
    Array.isArray(timelines) &&
    timelines.length > 0 &&
    timelines.every(
      timeline =>
        isObject(timeline) &&
        isObject(timeline.positionSource) &&
        isString(timeline.positionSource.systemName)
    )
  );
}

/**
 * Settings that the built-in providers cannot work without. They are checked
 * for timelines that override their provider settings, after the merge.
 */
const REQUIRED_PROVIDER_SETTINGS: Record<string, readonly string[]> = {
  ScrollPositionSource: ['selector'],
  VideoPositionSource: ['selector', 'sources'],
  DomContainerProvider: ['selector'],
};

/**
 * VideoPositionSource took video.js player options under `options` until
 * 4.0.0 removed video.js. Other position sources may still take an
 * `options` key, so only the effective system name `VideoPositionSource` is
 * checked.
 *
 * @param positionSource - The settings object as written in the configuration
 * @param systemName - The effective system name (inherited for overrides without one)
 * @param path - JSON path of `positionSource`
 * @throws When a VideoPositionSource has an `options` key
 */
function assertNoVideoOptions(
  positionSource: Record<PropertyKey, unknown>,
  systemName: unknown,
  path: string
) {
  if (
    systemName !== 'VideoPositionSource' ||
    !Object.hasOwn(positionSource, 'options')
  ) {
    return;
  }
  throw new ConfigurationPathError(
    `${path}.options`,
    `Invalid configuration at ${path}.options: VideoPositionSource no longer accepts 'options' (the video.js player options were removed in 4.0.0). Put 'sources' and 'poster' directly in ${path} and delete 'options'. See the 4.0.0 migration steps in CHANGELOG.md.`
  );
}

/**
 * Checks the shape of a per-timeline provider override and that its
 * `systemName`, when given, is provided by the importer.
 */
function assertProviderOverride(
  override: unknown,
  path: string,
  kind: string,
  importer: ISimpleResourceImporter
) {
  if (!isDefined(override)) {
    return;
  }
  if (!isObject(override)) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: expected an object with ${kind} settings, got ${describeValue(override)}.`
    );
  }
  const {systemName} = override;
  if (!isDefined(systemName)) {
    return;
  }
  if (!isString(systemName)) {
    throw new ConfigurationPathError(
      `${path}.systemName`,
      `Invalid configuration at ${path}.systemName: expected the name of a ${kind} class, got ${describeValue(systemName)}.`
    );
  }

  let entry: unknown;
  try {
    entry = importer.import(systemName)?.[systemName];
  } catch {
    entry = undefined;
  }
  if (!isFunction(entry)) {
    const didYouMean = formatDidYouMean(
      findClosestNames(
        systemName,
        getImporterNames(importer, 'getProviderNames')
      )
    );
    throw new ConfigurationPathError(
      `${path}.systemName`,
      `Unknown ${kind} '${systemName}' at ${path}.systemName. ${
        didYouMean ||
        `Check the spelling, or make sure the ${kind} is available from the resource importer.`
      }`
    );
  }
  const isListedAs = (getterName: string) =>
    getImporterNames(importer, getterName).includes(systemName);
  if (!isListedAs('getProviderNames') && isListedAs('getRendererNames')) {
    throw new ConfigurationPathError(
      `${path}.systemName`,
      `Unknown ${kind} '${systemName}' at ${path}.systemName: '${systemName}' is a renderer, not a ${kind}: name it in the renderer property of a CanvasController.`
    );
  }
  if (!isListedAs('getProviderNames') && isListedAs('getChoreographyNames')) {
    throw new ConfigurationPathError(
      `${path}.systemName`,
      `Unknown ${kind} '${systemName}' at ${path}.systemName: '${systemName}' is a choreography, not a ${kind}: name it in the choreography property of the runChoreography operation.`
    );
  }
  if (
    !isListedAs('getProviderNames') &&
    (isListedAs('getOperationNames') || isListedAs('getControllerNames'))
  ) {
    throw new ConfigurationPathError(
      `${path}.systemName`,
      `Unknown ${kind} '${systemName}' at ${path}.systemName: '${systemName}' is an operation or controller, not a ${kind}.`
    );
  }
}

/**
 * Checks the settings a timeline ends up with once its override is merged
 * over the settings of its type: a `systemName`, and the settings the
 * built-in provider of that name requires.
 */
function assertMergedProviderSettings(
  merged: Record<string, unknown> | undefined,
  path: string,
  typePath: string,
  kind: string
) {
  const systemName = merged?.systemName;
  if (!merged || !isString(systemName)) {
    throw new ConfigurationPathError(
      `${path}.systemName`,
      `Missing systemName at ${path}.systemName: there are no settings at ${typePath} to merge the override over, so it has to name the ${kind} class.`
    );
  }
  const required = Object.hasOwn(REQUIRED_PROVIDER_SETTINGS, systemName)
    ? REQUIRED_PROVIDER_SETTINGS[systemName]
    : [];
  for (const key of required) {
    if (!hasRequiredSetting(merged, key)) {
      throw new ConfigurationPathError(
        `${path}.${key}`,
        `Missing setting at ${path}.${key}: '${systemName}' requires '${key}', and neither ${path} nor ${typePath} provides it.`
      );
    }
  }
}

function hasRequiredSetting(
  settings: Record<string, unknown>,
  key: string
): boolean {
  if (key === 'sources') {
    return isNonEmptyArray(settings.sources);
  }
  const value = settings[key];
  return isString(value) ? value.length > 0 : isDefined(value);
}

function isNonEmptyArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

function createActionsLookup(
  actions: (readonly [IAction, string])[]
): Record<string, IAction> {
  // Null prototype objects, so that an action named '__proto__' cannot alter the prototype
  const lookup: Record<string, IAction> = Object.create(null);
  const paths: Record<string, string> = Object.create(null);

  for (const [action, path] of actions) {
    if (Object.hasOwn(lookup, action.name)) {
      throw new ConfigurationPathError(
        `${paths[action.name]}.name`,
        `Duplicate action name '${action.name}' at ${paths[action.name]}.name and ${path}.name. Action names must be unique across actions and eventActions, rename one of them.`
      );
    }
    lookup[action.name] = action;
    paths[action.name] = path;
  }

  return lookup;
}

/**
 * Creates the event actions without registering them.
 */
function resolveEventActions(
  eventActionConfigurations: IEventActionConfiguration[],
  importer: ISimpleResourceImporter,
  eventbus: IEventbus,
  services: IEngineServices,
  warn: TWarn
): IEventActionRegistration[] {
  const resolvedConfigs =
    eventActionConfigurations.map<IResolvedActionConfiguration>(
      (config, index) =>
        resolveActionConfiguration(
          config,
          importer,
          `eventActions[${index}]`,
          warn
        )
    );

  return resolvedConfigs.map((config, index) => {
    const {eventName, eventTopic} = eventActionConfigurations[index];
    const action = new Action(
      config.name,
      config.startOperations,
      eventbus,
      services
    );
    action.id = config.id;
    return {action, eventName, eventTopic};
  });
}

function resolveTimelines(
  timelines: ITimelineConfiguration[],
  importer: ISimpleResourceImporter,
  eventbus: IEventbus,
  services: IEngineServices,
  warn: TWarn
) {
  assertListOfObjects(timelines, 'timelines');
  return timelines.map<IResolvedTimelineConfiguration>(
    (config, timelineIndex) => {
      const path = `timelines[${timelineIndex}]`;
      assertListOfObjects(config.timelineActions, `${path}.timelineActions`);
      return {
        ...config,
        // Copies, so the resolved configuration does not share the overrides
        ...(isDefined(config.positionSource) && {
          positionSource: deepCopy(config.positionSource),
        }),
        ...(isDefined(config.containerProvider) && {
          containerProvider: deepCopy(config.containerProvider),
        }),
        timelineActions: config.timelineActions.map((actionConfig, index) =>
          resolveTimelineAction(
            importer,
            eventbus,
            services,
            actionConfig,
            `${path}.timelineActions[${index}]`,
            warn,
            config.uri
          )
        ),
      };
    }
  );
}

function resolveOperation(
  importer: ISimpleResourceImporter,
  operationConfig: IOperationConfiguration<TOperationData>,
  path: string
): IResolvedOperation {
  const {systemName} = operationConfig;
  let instance: unknown;
  try {
    instance = importer.import(systemName)?.[systemName];
  } catch (error) {
    // Importers may throw for unknown names (EligiusResourceImporter does);
    // report it like a missing entry so the message keeps the JSON path.
    throw unknownOperation(importer, systemName, path, {cause: error});
  }

  if (!isFunction(instance)) {
    throw unknownOperation(importer, systemName, path);
  }

  // The importer also serves controllers, timeline providers and classes, which
  // are functions as well, but cannot be called as an operation.
  const notAnOperation = describeNonOperation(importer, systemName, instance);
  if (notAnOperation) {
    throw new ConfigurationPathError(
      `${path}.systemName`,
      `Unknown operation '${systemName}' at ${path}.systemName. ${notAnOperation}`
    );
  }

  return {
    id: operationConfig.id,
    systemName,
    operationData: deepCopy(operationConfig.operationData) ?? {},
    instance,
  };
}

/**
 * Returns why the given importer export is not an operation, or `undefined`
 * when it may be one.
 */
function describeNonOperation(
  importer: ISimpleResourceImporter,
  systemName: string,
  instance: (...args: any[]) => any
): string | undefined {
  const isListedAs = (getterName: string) =>
    getImporterNames(importer, getterName).includes(systemName);

  if (!isListedAs('getOperationNames')) {
    if (isListedAs('getControllerNames')) {
      return `'${systemName}' is a controller, not an operation: attach it with the addControllerToElement operation.`;
    }
    if (isListedAs('getProviderNames')) {
      return `'${systemName}' is a timeline provider export, not an operation: configure it in timelineProviderSettings.`;
    }
    if (isListedAs('getFunctionNames')) {
      return `'${systemName}' is a custom function, not an operation: call it with the customFunction operation ({systemName: '${systemName}'}).`;
    }
    if (isListedAs('getRendererNames')) {
      return `'${systemName}' is a renderer, not an operation: name it in the renderer property of a CanvasController.`;
    }
    if (isListedAs('getChoreographyNames')) {
      return `'${systemName}' is a choreography, not an operation: name it in the choreography property of the runChoreography operation.`;
    }
  }
  if (isClass(instance)) {
    return `'${systemName}' is a class, not an operation function.`;
  }
  return undefined;
}

function isClass(value: (...args: any[]) => any): boolean {
  return /^class[\s{]/.test(Function.prototype.toString.call(value));
}

function resolveOperations(
  importer: ISimpleResourceImporter,
  operationConfigs: IOperationConfiguration<TOperationData>[],
  path: string,
  warn: TWarn
) {
  assertListOfObjects(operationConfigs, path);
  const resolved = operationConfigs.map((operationConfig, index) =>
    resolveOperation(importer, operationConfig, `${path}[${index}]`)
  );
  for (const problem of findFlowControlProblems(
    resolved.map(operation => operation.systemName)
  )) {
    warn({
      path: `${path}[${problem.index}].systemName`,
      message: `${problem.message} This will be a configuration error in the next major version.`,
    });
  }
  return resolved;
}

function unknownOperation(
  importer: ISimpleResourceImporter,
  systemName: string,
  path: string,
  options?: ErrorOptions
) {
  const didYouMean = formatDidYouMean(
    findClosestNames(
      String(systemName),
      getImporterNames(importer, 'getOperationNames')
    )
  );
  const hint =
    didYouMean ||
    'Check the spelling, or make sure the operation is available from the resource importer.';
  return new ConfigurationPathError(
    `${path}.systemName`,
    `Unknown operation '${systemName}' at ${path}.systemName. ${hint}`,
    options
  );
}

/**
 * Calls one of the optional `IResourceImporter` name getters, an empty list when
 * the importer does not have it.
 */
function getImporterNames(
  importer: ISimpleResourceImporter,
  getterName: string
): string[] {
  const getter = (importer as unknown as Record<string, unknown>)[getterName];
  if (isFunction(getter)) {
    const names = getter.call(importer);
    return Array.isArray(names) ? names : [];
  }
  return [];
}

function resolveActionConfiguration(
  config: IActionConfiguration,
  importer: ISimpleResourceImporter,
  path: string,
  warn: TWarn
): IResolvedActionConfiguration {
  return {
    id: config.id,
    name: config.name,
    startOperations: resolveOperations(
      importer,
      config.startOperations,
      `${path}.startOperations`,
      warn
    ),
  };
}

function resolveEndableActionConfiguration(
  config: IEndableActionConfiguration,
  importer: ISimpleResourceImporter,
  path: string,
  warn: TWarn
): IResolvedEndableActionConfiguration {
  const action = resolveActionConfiguration(config, importer, path, warn);

  return {
    ...action,
    endOperations: resolveOperations(
      importer,
      config.endOperations,
      `${path}.endOperations`,
      warn
    ),
  };
}

/**
 * Validates a timeline action duration: `start` is a number >= 0, `end` is
 * optional and, when given, not lower than `start`. An `end` of -1 marks an
 * open end, like a missing `end`.
 */
function resolveDuration(duration: unknown, path: string): Required<IDuration> {
  if (!isObject(duration)) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: expected {start: number, end?: number}, got ${describeValue(duration)}.`
    );
  }
  const {start, end} = duration;
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0) {
    throw new ConfigurationPathError(
      `${path}.start`,
      `Invalid configuration at ${path}.start: expected a number >= 0, got ${describeValue(start)}.`
    );
  }
  if (!isDefined(end) || end === -1) {
    return {start, end: -1};
  }
  if (typeof end !== 'number' || !Number.isFinite(end)) {
    throw new ConfigurationPathError(
      `${path}.end`,
      `Invalid configuration at ${path}.end: expected a number or no end, got ${describeValue(end)}.`
    );
  }
  if (end < start) {
    throw new ConfigurationPathError(
      `${path}.end`,
      `Invalid configuration at ${path}.end: end (${end}) must not be lower than start (${start}).`
    );
  }
  return {start, end};
}

function resolveTimelineAction(
  importer: ISimpleResourceImporter,
  eventbus: IEventbus,
  services: IEngineServices,
  actionConfiguration: ITimelineActionConfiguration,
  path: string,
  warn: TWarn,
  timelineUri: string
) {
  const duration = resolveDuration(
    actionConfiguration.duration,
    `${path}.duration`
  );
  const resolvedConfig = resolveEndableActionConfiguration(
    actionConfiguration,
    importer,
    path,
    warn
  );

  const {id, name, endOperations, startOperations} = resolvedConfig;
  const action = new TimelineAction(
    name,
    startOperations,
    endOperations,
    duration,
    eventbus,
    services
  );
  action.id = id;
  action.timelineUri = timelineUri;
  return action;
}

function resolveActions(
  actionConfigurations: IEndableActionConfiguration[],
  importer: ISimpleResourceImporter,
  eventbus: IEventbus,
  services: IEngineServices,
  path: string,
  warn: TWarn
) {
  assertListOfObjects(actionConfigurations, path);
  const resolvedConfigs =
    actionConfigurations.map<IResolvedEndableActionConfiguration>(
      (config, index) => {
        return resolveEndableActionConfiguration(
          config,
          importer,
          `${path}[${index}]`,
          warn
        );
      }
    );

  return resolvedConfigs.map<EndableAction>(resolvedConfig => {
    const {name, endOperations, startOperations} = resolvedConfig;
    const action = new EndableAction(
      name,
      startOperations,
      endOperations,
      eventbus,
      services
    );
    action.id = resolvedConfig.id;
    return action;
  });
}

/**
 * `import` resolves the `template:` and `json:` placeholders, `config:` resolves the `config:` placeholders.
 */
type TPlaceholderPass = 'import' | 'config';

/**
 * Walks arrays and plain data objects only. Class instances, jQuery objects and
 * other non-plain values (from the TypeScript API) are kept as they are.
 */
function resolvePlaceholders(
  configFragment: Record<string, any> | any[],
  rootConfig: any,
  importer: ISimpleResourceImporter,
  pass: TPlaceholderPass,
  imported: WeakSet<object>,
  path: string
) {
  if (!isDefined(configFragment) || imported.has(configFragment)) {
    return;
  }

  if (Array.isArray(configFragment)) {
    configFragment.forEach((_item, index) => {
      resolvePlaceholder(
        index,
        configFragment,
        rootConfig,
        importer,
        pass,
        imported,
        `${path}[${index}]`
      );
    });
  } else if (isPlainObject(configFragment)) {
    Object.keys(configFragment).forEach(key => {
      resolvePlaceholder(
        key,
        configFragment,
        rootConfig,
        importer,
        pass,
        imported,
        childPath(path, key)
      );
    });
  }
}

function resolvePlaceholder(
  key: PropertyKey,
  configFragment: any,
  rootConfig: any,
  importer: ISimpleResourceImporter,
  pass: TPlaceholderPass,
  imported: WeakSet<object>,
  path: string
) {
  const configValue = configFragment[key];
  if (isString(configValue)) {
    if (pass === 'config') {
      if (configValue.startsWith('config:')) {
        configFragment[key] = resolveConfigPlaceholder(
          configValue,
          rootConfig,
          path
        );
      }
    } else if (configValue.startsWith('template:')) {
      const templateKey = configValue.substring(9, configValue.length);
      const template = importPlaceholder(
        importer,
        templateKey,
        configValue,
        path
      );
      configFragment[key] = template;
    } else if (configValue.startsWith('json:')) {
      const jsonKey = configValue.substring(5, configValue.length);
      // A copy, so the importer's own value is never rewritten when the
      // configuration is processed again
      const json = deepCopy(
        importPlaceholder(importer, jsonKey, configValue, path)
      );
      configFragment[key] = json;
      // Imported values are not walked for placeholders
      if (isPlainObject(json) || Array.isArray(json)) {
        imported.add(json);
      }
    }
  } else if (isPlainObject(configValue) || Array.isArray(configValue)) {
    resolvePlaceholders(
      configValue,
      rootConfig,
      importer,
      pass,
      imported,
      path
    );
  }
}

/**
 * Imports the value for a `template:` or `json:` placeholder. An importer that
 * throws for an unknown name gets its error wrapped, and an importer that returns
 * a record without an entry for the name is reported as an unknown name. Both
 * messages name the placeholder and its JSON path. An entry that is present but
 * `undefined` is accepted.
 */
function importPlaceholder(
  importer: ISimpleResourceImporter,
  name: string,
  placeholder: string,
  path: string
): unknown {
  let record: unknown;
  try {
    record = importer.import(name);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigurationPathError(
      path,
      `Unable to resolve placeholder '${placeholder}' at ${path}: ${reason}`,
      {cause: error}
    );
  }
  if (!isObject(record) || !Object.hasOwn(record, name)) {
    throw new ConfigurationPathError(
      path,
      `Unable to resolve placeholder '${placeholder}' at ${path}: unknown name '${name}'.`
    );
  }
  return record[name];
}

/**
 * Resolves a `config:` placeholder against the root configuration. When the target
 * is itself a `config:` placeholder, that one is followed as well.
 *
 * @throws When the property chain cannot be resolved or yields `undefined`.
 */
function resolveConfigPlaceholder(
  placeholder: string,
  rootConfig: any,
  path: string,
  visited: Set<string> = new Set()
): any {
  if (visited.has(placeholder)) {
    throw new ConfigurationPathError(
      path,
      `Circular config: placeholder '${placeholder}' at ${path} (chain: ${[...visited, placeholder].join(' -> ')})`
    );
  }
  visited.add(placeholder);

  const configProperty = placeholder.substring(7, placeholder.length);
  let value: unknown;
  try {
    value = resolvePropertyChain(configProperty, rootConfig);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigurationPathError(
      path,
      `Unable to resolve placeholder '${placeholder}' at ${path}: ${reason}`,
      {cause: error}
    );
  }
  if (value === undefined) {
    throw new ConfigurationPathError(
      path,
      `Unable to resolve placeholder '${placeholder}' at ${path}: the configuration has no value at '${configProperty}'.`
    );
  }

  if (isString(value) && value.startsWith('config:')) {
    return resolveConfigPlaceholder(value, rootConfig, path, visited);
  }
  return value;
}
