import type {
  IEngineConfiguration,
  IOperationConfiguration,
} from '@configuration/types.ts';
import type {TOperationData} from '@operation/types.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';

/**
 * Where an operation list sits in the configuration: in an init action, a
 * lookup action (`actions`), an event action or a timeline action.
 */
export type TOperationListOwner = 'init' | 'lookup' | 'event' | 'timeline';

/**
 * One list of operations of a configuration, with its JSON path.
 */
export interface IOperationList {
  operations: readonly unknown[];
  /** For example `timelines[0].timelineActions[1].startOperations` */
  path: string;
  /**
   * True when the engine starts the list with an empty operation data
   * object: the start and end operations of timeline actions and init
   * actions. Lookup actions (`actions`) receive the caller's data through
   * `startAction` and `endAction`, and event actions start with the event's
   * `eventArgs`, so their initial data is not known.
   */
  startsEmpty: boolean;
  /** The kind of action the list belongs to */
  owner: TOperationListOwner;
  /** Whether the list holds the action's start or end operations */
  key: 'startOperations' | 'endOperations';
  /** True for a timeline action whose `duration` has no end */
  openEnded?: boolean;
  /** The action's `name`, when it is a string */
  actionName?: string;
  /** The `eventName` of an event action, when it is a string */
  eventName?: string;
  /**
   * The `eventTopic` of an event action, when it is a non-empty string (the
   * engine registers the action under `<eventName>:<eventTopic>` then)
   */
  eventTopic?: string;
}

/**
 * True when `value` is shaped like an operation configuration: a plain
 * object with a string `systemName`.
 */
export function isOperationConfiguration(
  value: unknown
): value is IOperationConfiguration<TOperationData> {
  return isPlainObject(value) && typeof value.systemName === 'string';
}

/** The resolver takes a missing end and -1 for an open end */
function hasOpenEnd(duration: unknown): boolean {
  return (
    isPlainObject(duration) && (duration.end == null || duration.end === -1)
  );
}

/**
 * Collects every operation list of the configuration in document order.
 * Values that are not arrays are skipped; the resolver reports those.
 */
export function collectOperationLists(
  configuration: IEngineConfiguration
): IOperationList[] {
  const lists: IOperationList[] = [];
  const add = (
    action: Record<string, unknown>,
    path: string,
    key: 'startOperations' | 'endOperations',
    owner: TOperationListOwner
  ) => {
    if (Array.isArray(action[key])) {
      const {name, eventName, eventTopic} = action;
      lists.push({
        operations: action[key] as unknown[],
        path: `${path}.${key}`,
        startsEmpty: owner === 'init' || owner === 'timeline',
        owner,
        key,
        ...(owner === 'timeline' &&
          hasOpenEnd(action.duration) && {openEnded: true}),
        ...(typeof name === 'string' && {actionName: name}),
        ...(typeof eventName === 'string' && {eventName}),
        ...(typeof eventTopic === 'string' &&
          eventTopic.length > 0 && {eventTopic}),
      });
    }
  };
  const addAction = (
    action: unknown,
    path: string,
    owner: TOperationListOwner
  ) => {
    if (!isPlainObject(action)) {
      return;
    }
    add(action, path, 'startOperations', owner);
    if (owner !== 'event') {
      add(action, path, 'endOperations', owner);
    }
  };
  const each = (
    items: unknown,
    path: string,
    visit: (item: unknown, itemPath: string) => void
  ) => {
    if (Array.isArray(items)) {
      items.forEach((item, index) => visit(item, `${path}[${index}]`));
    }
  };

  each(configuration.initActions, 'initActions', (action, path) =>
    addAction(action, path, 'init')
  );
  each(configuration.actions, 'actions', (action, path) =>
    addAction(action, path, 'lookup')
  );
  each(configuration.eventActions, 'eventActions', (action, path) =>
    addAction(action, path, 'event')
  );
  each(configuration.timelines, 'timelines', (timeline, path) => {
    if (isPlainObject(timeline)) {
      each(timeline.timelineActions, `${path}.timelineActions`, (action, p) =>
        addAction(action, p, 'timeline')
      );
    }
  });
  return lists;
}
