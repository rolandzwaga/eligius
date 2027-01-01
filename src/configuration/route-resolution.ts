// DOM-free: this module is reachable from ConfigurationResolver, and so from
// eligius/lint. It imports types and DOM-free helpers only.
import type {ITimelineAction} from '@action/types.ts';
import {ConfigurationPathError} from '@configuration/configuration-path-error.ts';
import type {
  IResolvedRoute,
  IResolvedTimelineConfiguration,
} from '@configuration/types.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {isString} from '@util/guards/is-string.ts';

/**
 * Route names stand in a URL hash unencoded: unreserved URL characters only,
 * starting with a letter or digit. This also rejects placeholder strings
 * (`json:`, `config:`, `template:`) and `__proto__`.
 */
const ROUTE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;

const ROUTE_NAME_RULE =
  "A route name starts with a letter or digit and contains only letters (A-Z, a-z), digits (0-9), '.', '_', '~' and '-', so it can stand in a URL hash unencoded.";

/**
 * Checks the raw shape of the configured routes. Runs BEFORE placeholder
 * resolution, so the linter (which stubs `json:` placeholders) reports exactly
 * what the runtime reports: the list itself and the route names can never be
 * placeholders.
 *
 * @param routes - The `routes` of the configuration, `undefined` when absent
 * @throws When `routes` is not an array, a route is not a plain object, or a
 * route name is not a string matching `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/`,
 * naming the JSON path
 */
export function assertRouteShapes(routes: unknown): void {
  if (routes === undefined) {
    return;
  }
  if (!Array.isArray(routes)) {
    throw new ConfigurationPathError(
      'routes',
      `Invalid configuration at routes: expected an array of routes, got ${describeValue(routes)}. The list itself cannot be a json: or config: placeholder; placeholders are only supported inside a route.`
    );
  }
  routes.forEach((route: unknown, index) => {
    const path = `routes[${index}]`;
    if (!isPlainObject(route)) {
      throw new ConfigurationPathError(
        path,
        `Invalid configuration at ${path}: expected a route object {name, timelineUri, action or position}, got ${describeValue(route)}.`
      );
    }
    const {name} = route;
    if (!isString(name)) {
      throw new ConfigurationPathError(
        `${path}.name`,
        `Invalid configuration at ${path}.name: expected a route name, got ${describeValue(name)}. ${ROUTE_NAME_RULE}`
      );
    }
    if (!ROUTE_NAME_PATTERN.test(name)) {
      throw new ConfigurationPathError(
        `${path}.name`,
        `Invalid configuration at ${path}.name: '${name}' is not a valid route name. ${ROUTE_NAME_RULE}`
      );
    }
  });
}

/**
 * Validates the configured routes and resolves them against the resolved
 * timelines: an action route lies at the `duration.start` of its timeline
 * action, a position route keeps its position.
 *
 * Runs after the placeholders and the timelines are resolved, and after
 * {@link assertRouteShapes}. Every result is a new frozen object with only
 * `name`, `timelineUri`, `position` and `menu` (`true` unless configured
 * `false`), plus `label` and `translationKey` when configured, in
 * declaration order.
 *
 * @param routes - The `routes` of the configuration, `undefined` when absent
 * @param timelines - The resolved timelines
 * @returns The resolved routes; empty when there are none
 * @throws When a route name is used twice, a route names an unknown timeline,
 * has both or neither of `action` and `position`, names a missing, ambiguous
 * or zero-length timeline action, has a position that is not a number >= 0,
 * lies past the end of a non-mediaplayer timeline, shares its position on
 * its timeline with an earlier route, has a `label` or `translationKey` that
 * is not a string, or a `menu` that is not a boolean; the message names the
 * JSON path
 */
export function resolveRoutes(
  routes: unknown,
  timelines: readonly IResolvedTimelineConfiguration[]
): IResolvedRoute[] {
  if (routes === undefined) {
    return [];
  }

  const timelinesByUri = new Map(
    timelines.map(timeline => [timeline.uri, timeline])
  );
  // Maps, so names like __proto__ or constructor never touch a prototype
  const indexByName = new Map<string, number>();
  const indexByPosition = new Map<string, Map<number, number>>();

  return (routes as Record<string, unknown>[]).map((route, index) => {
    const path = `routes[${index}]`;
    const name = route.name as string;

    const firstIndex = indexByName.get(name);
    if (firstIndex !== undefined) {
      throw new ConfigurationPathError(
        `routes[${firstIndex}].name`,
        `Duplicate route name '${name}' at routes[${firstIndex}].name and ${path}.name. Route names must be unique, rename one of them.`
      );
    }
    indexByName.set(name, index);

    const timeline = findTimeline(route.timelineUri, timelinesByUri, path);
    const position = resolvePosition(route, name, timeline, path);

    let positions = indexByPosition.get(timeline.uri);
    if (!positions) {
      positions = new Map();
      indexByPosition.set(timeline.uri, positions);
    }
    const sharedIndex = positions.get(position);
    if (sharedIndex !== undefined) {
      // assertRouteShapes made every name a string
      const sharedName = (routes as Record<string, unknown>[])[sharedIndex]
        .name as string;
      throw new ConfigurationPathError(
        path,
        `Invalid configuration at ${path}: route '${name}' lies at position ${position} on timeline '${timeline.uri}', like route '${sharedName}' at routes[${sharedIndex}]. Two routes on one timeline cannot share a position; remove one of them or move it.`
      );
    }
    positions.set(position, index);

    const {label, translationKey, menu} = route;
    const resolved: {
      -readonly [K in keyof IResolvedRoute]: IResolvedRoute[K];
    } = {name, timelineUri: timeline.uri, position, menu: true};
    if (label !== undefined) {
      resolved.label = assertString(label, `${path}.label`);
    }
    if (translationKey !== undefined) {
      resolved.translationKey = assertString(
        translationKey,
        `${path}.translationKey`
      );
    }
    if (menu !== undefined) {
      if (typeof menu !== 'boolean') {
        throw new ConfigurationPathError(
          `${path}.menu`,
          `Invalid configuration at ${path}.menu: expected true or false, got ${describeValue(menu)}.`
        );
      }
      resolved.menu = menu;
    }
    return Object.freeze(resolved);
  });
}

function assertString(value: unknown, path: string): string {
  if (!isString(value)) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: expected a string, got ${describeValue(value)}.`
    );
  }
  return value;
}

function findTimeline(
  timelineUri: unknown,
  timelinesByUri: ReadonlyMap<string, IResolvedTimelineConfiguration>,
  path: string
): IResolvedTimelineConfiguration {
  if (!isString(timelineUri)) {
    throw new ConfigurationPathError(
      `${path}.timelineUri`,
      `Invalid configuration at ${path}.timelineUri: expected the uri of a timeline, got ${describeValue(timelineUri)}.`
    );
  }
  const timeline = timelinesByUri.get(timelineUri);
  if (!timeline) {
    const didYouMean = formatDidYouMean(
      findClosestNames(timelineUri, [...timelinesByUri.keys()])
    );
    throw new ConfigurationPathError(
      `${path}.timelineUri`,
      `Invalid configuration at ${path}.timelineUri: no timeline has uri '${timelineUri}'. ${
        didYouMean || 'Use the uri of one of the timelines.'
      }`
    );
  }
  return timeline;
}

function resolvePosition(
  route: Record<string, unknown>,
  name: string,
  timeline: IResolvedTimelineConfiguration,
  path: string
): number {
  const hasAction = route.action !== undefined;
  const hasPosition = route.position !== undefined;
  if (hasAction === hasPosition) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: route '${name}' has ${
        hasAction
          ? 'both an action and a position'
          : 'neither an action nor a position'
      }. Give it one of them: action (the name of a timeline action on timeline '${timeline.uri}') or position (seconds).`
    );
  }

  if (hasAction) {
    const action = findRouteAction(route.action, timeline, `${path}.action`);
    assertWithinDuration(
      action.duration.start,
      timeline,
      `${path}.action`,
      `timeline action '${action.name}' starts at ${action.duration.start},`
    );
    return action.duration.start;
  }

  const {position} = route;
  if (
    typeof position !== 'number' ||
    !Number.isFinite(position) ||
    position < 0
  ) {
    throw new ConfigurationPathError(
      `${path}.position`,
      `Invalid configuration at ${path}.position: expected a number of seconds >= 0, got ${describeValue(position)}.`
    );
  }
  assertWithinDuration(
    position,
    timeline,
    `${path}.position`,
    `position ${position} is`
  );
  return position;
}

function findRouteAction(
  actionName: unknown,
  timeline: IResolvedTimelineConfiguration,
  path: string
): ITimelineAction {
  if (!isString(actionName)) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: expected the name of a timeline action, got ${describeValue(actionName)}.`
    );
  }
  const matches = timeline.timelineActions.filter(
    timelineAction => timelineAction.name === actionName
  );
  if (!matches.length) {
    const knownNames = [
      ...new Set(timeline.timelineActions.map(action => action.name)),
    ];
    const didYouMean = formatDidYouMean(
      findClosestNames(actionName, knownNames)
    );
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: no timeline action named '${actionName}' on timeline '${timeline.uri}'. ${
        didYouMean || 'Check the spelling, or route to a position instead.'
      }`
    );
  }
  if (matches.length > 1) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: the name '${actionName}' is ambiguous, ${matches.length} timeline actions on timeline '${timeline.uri}' have it. Rename the actions so the name is unique, or route to a position instead.`
    );
  }
  const [action] = matches;
  const {start, end} = action.duration;
  if (start === end) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: timeline action '${actionName}' on timeline '${timeline.uri}' has zero length (start and end are both ${start}), so a seek to its start never starts it. Give the action an end after its start, or route to a position instead.`
    );
  }
  return action;
}

/**
 * Mediaplayer durations are only known at run time (from the media), so
 * they are not checked here.
 */
function assertWithinDuration(
  position: number,
  timeline: IResolvedTimelineConfiguration,
  path: string,
  subject: string
) {
  if (
    timeline.type !== 'mediaplayer' &&
    Number.isFinite(timeline.duration) &&
    position > timeline.duration
  ) {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: ${subject} past the end of timeline '${timeline.uri}' (duration ${timeline.duration}).`
    );
  }
}

/**
 * Describes a value for an error message by its kind, and a finite number by
 * its value, so other configuration data never ends up in a message.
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
