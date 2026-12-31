import {ConfigurationResolver} from '@configuration/configuration-resolver.ts';
import type {
  IEngineConfiguration,
  IMessageDeclaration,
} from '@configuration/types.ts';
import {ActionRegistryEventbusListener} from '@eventbus/actionregistry-eventbus-listener.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {deepCopy} from '@operation/helper/deep-copy.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {createUnavailableServices} from '@/engine-services.ts';
import type {IResourceImporter} from '../types.ts';
import {findAutomaticLists} from './automatic-lists.ts';
import {createLintImporter, type IPlaceholderNames} from './lint-importer.ts';
import {collectOperationLists} from './operation-lists.ts';
import {
  type ILintContext,
  isPlaceholder,
  lintMessageEventActions,
  lintOperationList,
} from './rules.ts';
import type {ILintDiagnostic, ILintOptions} from './types.ts';
import {UnknownJson} from './unknown-json.ts';

/**
 * Checks a configuration without a DOM and without running it, and returns
 * what the engine would reject or what is likely wrong.
 *
 * The real `ConfigurationResolver` runs first, with a stand-in for every
 * operation, controller and timeline provider, so every error it throws at
 * `createEngine` time is reported here with the same message and JSON path
 * (code `E001`). The structural and data-flow rules then run over every
 * operation list:
 *
 * - `E101` control-flow blocks that are not balanced or do not nest
 * - `E111` a required property that nothing provides (`W111` when the list
 *   starts with caller-owned data)
 * - `E120` a literal outside its allowed values
 * - `E130`, `E131` a `when` expression that does not parse, an unknown operand
 * - `E140` a property chain with a forbidden segment
 * - `E141` a `__proto__` key in operation data
 * - `E160` an unrecognized `setData` target, `W160` a reserved scope field
 * - `E310` a `requestAction` name that no action has
 * - `E320` a `CanvasController` `renderer` that is not in the
 *   `customRenderers` option (only checked when that option is given)
 * - `E321` a `runChoreography` `choreography` that is not in the
 *   `customChoreographies` option (only checked when that option is given)
 * - `E330` a `navigateToRoute` `routeName` that no route has
 * - `E340` a `tween` or `runChoreography` outside the start operations of a
 *   timeline action
 * - `E341` a GSAP var in the `from` or `to` of a `tween` that is refused
 *   whatever element is animated, such as a callback, or a missing `duration`
 *   in an action without an end
 * - `E342` a `tween` with neither `from` nor `to`
 * - `E350` a `sendMessage` `messageName` that is not declared in `messages`
 * - `E351` `sendMessage` arguments that do not fit the declaration
 * - `W110` a dependency on an earlier operation that no earlier operation provides
 * - `W150` a property chain in a field the operation does not resolve
 * - `W151` an `$operationdata` read of a property that nothing provides
 * - `W331` a `navigateToRoute` in a list that re-runs on every seek or
 *   deep link: a timeline action (again on every seek or deep link into or
 *   out of its range), an init action (against the deep link), or an action
 *   one of those requests by a literal `requestAction` name. Event actions,
 *   also on playback events such as `timeline-complete`, are not reported:
 *   the engine runs those as automatic runs, which replace history
 * - `W352` in a configuration with `messages`, an event action on `message`
 *   without a topic, or with a topic that is not a declared message
 *
 * Errors are certain: the engine throws, or the operation fails when it
 * runs. Warnings are likely mistakes. Data-flow warnings are only reported
 * for the operation lists that start with empty data (timeline actions and
 * init actions), and never after an operation whose effect on the data is
 * not described (a custom operation, `customFunction`, `startAction`).
 *
 * A value that comes from a placeholder is not compared with allowed values or
 * names. The value of a `json:` placeholder that the `json` option does not
 * give is unknown, and nothing is reported about it.
 *
 * The configuration is not changed.
 *
 * @param configuration - The configuration to check
 * @param options - The custom resources the host registers, so their names
 * are accepted
 * @returns The diagnostics, resolver errors first, then in document order.
 * Empty when nothing was found.
 *
 * @example
 * ```ts
 * import {lintConfiguration} from 'eligius/lint';
 *
 * const diagnostics = lintConfiguration(configuration, {
 *   customOperations: ['trackEvent'],
 * });
 * for (const {severity, code, path, message} of diagnostics) {
 *   console.log(`${severity} ${code} at ${path}: ${message}`);
 * }
 * ```
 */
export function lintConfiguration(
  configuration: IEngineConfiguration,
  options: ILintOptions = {}
): ILintDiagnostic[] {
  if (!isPlainObject(configuration)) {
    return [
      {
        code: 'E001',
        severity: 'error',
        path: '',
        message: `The configuration must be an object, got ${describeKind(configuration)}.`,
      },
    ];
  }

  const diagnostics: ILintDiagnostic[] = [];

  const importer = createLintImporter(
    options,
    collectPlaceholderNames(configuration)
  );
  const unknownJson = new UnknownJson(configuration, options.json);
  for (let retry = true; retry; ) {
    retry = false;
    try {
      // The resolver replaces placeholders in place, so it gets a copy
      const copy = deepCopy(configuration);
      unknownJson.fill(copy);
      resolve(copy, importer);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const path = extractPath(message);
      const outcome = unknownJson.handleError(path);
      if (outcome === 'report') {
        diagnostics.push({code: 'E001', severity: 'error', path, message});
      }
      retry = outcome === 'retry';
    }
  }

  const lists = collectOperationLists(configuration);
  const context: ILintContext = {
    diagnostics,
    actionNames: collectActionNames(configuration),
    routeNames: collectRouteNames(configuration),
    messages: collectMessages(configuration),
    automaticLists: findAutomaticLists(lists),
    customOperations: new Set(options.customOperations ?? []),
    customRenderers:
      options.customRenderers === undefined
        ? undefined
        : new Set(options.customRenderers),
    customChoreographies:
      options.customChoreographies === undefined
        ? undefined
        : new Set(options.customChoreographies),
  };
  for (const list of lists) {
    lintOperationList(list, context);
  }
  lintMessageEventActions(configuration, context);

  return diagnostics;
}

function resolve(
  configuration: IEngineConfiguration,
  importer: IResourceImporter
): void {
  // The resolved actions never run, so they get services that only throw
  new ConfigurationResolver(
    importer,
    new Eventbus(),
    createUnavailableServices('lintConfiguration'),
    // The structural problems are reported as E101
    {onWarning: () => {}}
  ).process(configuration, new ActionRegistryEventbusListener());
}

function describeKind(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'an array';
  }
  return typeof value === 'undefined' ? 'undefined' : `a ${typeof value}`;
}

const TOP_LEVEL_KEYS: ReadonlySet<string> = new Set([
  'id',
  'engine',
  'timelineProviderSettings',
  'containerSelector',
  'cssFiles',
  'language',
  'layoutTemplate',
  'availableLanguages',
  'initActions',
  'actions',
  'eventActions',
  'timelines',
  'routes',
  'messages',
  'locales',
]);

const pathPattern =
  /\bat ((?:[A-Za-z_$][\w$]*)(?:\.[A-Za-z_$][\w$]*|\[\d+\]|\['[^']*'\])*)/g;

/**
 * The JSON path a resolver message names: the first `at <path>` whose first
 * segment is a top-level configuration key.
 */
export function extractPath(message: string): string {
  for (const match of message.matchAll(pathPattern)) {
    const path = match[1];
    const firstSegment = path.split(/[.[]/, 1)[0];
    if (TOP_LEVEL_KEYS.has(firstSegment)) {
      return path.replace(/[.,:]$/, '');
    }
  }
  return '';
}

/** The names of the actions, or `undefined` when a placeholder may hold more */
function collectActionNames(
  configuration: IEngineConfiguration
): ReadonlySet<string> | undefined {
  const names = new Set<string>();
  for (const list of [configuration.actions, configuration.eventActions]) {
    if (isPlaceholder(list)) {
      return undefined;
    }
    if (!Array.isArray(list)) {
      continue;
    }
    for (const action of list) {
      const name = isPlainObject(action) ? action.name : undefined;
      if (isPlaceholder(action) || isPlaceholder(name)) {
        return undefined;
      }
      if (typeof name === 'string') {
        names.add(name);
      }
    }
  }
  return names;
}

/**
 * `routes[].name`. Tolerates a `routes` value that is not an array and
 * entries without a string name; the resolver reports those as `E001`.
 */
function collectRouteNames(
  configuration: IEngineConfiguration
): ReadonlySet<string> {
  const names = new Set<string>();
  const routes: unknown = configuration.routes;
  if (Array.isArray(routes)) {
    for (const route of routes) {
      if (isPlainObject(route) && typeof route.name === 'string') {
        names.add(route.name);
      }
    }
  }
  return names;
}

/**
 * The declared messages by name. Tolerates values of the wrong shape; the
 * resolver reports those as `E001`.
 */
function collectMessages(
  configuration: IEngineConfiguration
): ReadonlyMap<string, IMessageDeclaration> {
  const messages: unknown = configuration.messages;
  const declarations = isPlainObject(messages) ? messages.declarations : [];
  const byName = new Map<string, IMessageDeclaration>();
  if (Array.isArray(declarations)) {
    for (const declaration of declarations) {
      if (isPlainObject(declaration) && typeof declaration.name === 'string') {
        const {name, argumentTypes} = declaration;
        byName.set(name, {
          name,
          ...(Array.isArray(argumentTypes) && {argumentTypes}),
        });
      }
    }
  }
  return byName;
}

/**
 * The names the `template:` and `json:` placeholders of the configuration
 * ask the importer for. Walks what the resolver walks: plain objects and
 * arrays.
 */
export function collectPlaceholderNames(
  configuration: unknown
): IPlaceholderNames {
  const templates = new Set<string>();
  const json = new Set<string>();
  const visiting = new Set<object>();
  const walk = (value: unknown) => {
    if (typeof value === 'string') {
      if (value.startsWith('template:')) {
        templates.add(value.substring(9));
      } else if (value.startsWith('json:')) {
        json.add(value.substring(5));
      }
      return;
    }
    if (value === null || typeof value !== 'object' || visiting.has(value)) {
      return;
    }
    if (Array.isArray(value)) {
      visiting.add(value);
      value.forEach(walk);
      visiting.delete(value);
    } else if (isPlainObject(value)) {
      visiting.add(value);
      for (const key of Object.keys(value)) {
        walk(value[key]);
      }
      visiting.delete(value);
    }
  };
  walk(configuration);
  return {templates, json};
}
