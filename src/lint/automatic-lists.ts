import {getParsedChain} from '@operation/helper/chain-cache.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {
  type IOperationList,
  isOperationConfiguration,
} from './operation-lists.ts';

/**
 * Why the engine runs an event action again on every seek or deep link, per
 * engine event name (the topic does not matter). Event actions on these
 * events are automatic runs (`PLAYBACK_EVENT_NAMES` in
 * `src/eventbus/playback-events.ts`), so their navigation replaces history,
 * but it still overrides where the user navigated.
 *
 * `timeline-complete` and `timeline-restart` are left out: they fire only
 * at the natural end or loop wrap of playback, so 'on timeline-complete,
 * navigate to the next chapter' is the documented way to chain chapters.
 */
const EVENT_REASONS: ReadonlyMap<string, string> = new Map([
  [
    'timeline-time',
    'the engine broadcasts timeline-time on every position update of playback and after every seek, deep link or navigation, so the navigation runs again each time: it pins playback to the route and overrides every navigation the user makes.',
  ],
  [
    'timeline-route-change',
    'the engine broadcasts timeline-route-change on every route change, also those of a seek, a deep link or Back, so the navigation overrides where the user navigated.',
  ],
  [
    'timeline-current-timeline-change',
    'the engine broadcasts timeline-current-timeline-change on every timeline switch, also those of a deep link, Back or a navigation to another timeline, so the navigation overrides where the user navigated.',
  ],
  [
    'timeline-firstframe',
    'the engine broadcasts timeline-firstframe every time playback starts or resumes, also after a deep link or a navigation to another timeline, so the navigation overrides where the user navigated.',
  ],
]);

/**
 * Why the engine runs a list again on every seek or deep link, or on its
 * own at init, or undefined when it does not.
 *
 * Event actions are seeded only for the engine events in
 * {@link EVENT_REASONS}; an event action on any other event runs when
 * something broadcasts it, which `findAutomaticLists` follows separately.
 */
function ownReason(list: IOperationList): string | undefined {
  switch (list.owner) {
    case 'timeline':
      return list.key === 'startOperations'
        ? 'the engine runs the start operations of a timeline action on its own, on every seek, deep link or loop into its range, so the navigation runs again each time and overrides where the user navigated.'
        : 'the engine runs the end operations of a timeline action on its own, whenever playback, a seek or a deep link leaves its range, so the navigation overrides where the user navigated.';
    case 'init':
      return list.key === 'startOperations'
        ? 'the engine runs init actions on its own when it initializes, so the navigation competes with the deep link the page was opened with.'
        : 'the engine runs the end operations of an init action only when it is destroyed, when the navigation has no effect.';
    case 'event':
      return list.eventName === undefined
        ? undefined
        : EVENT_REASONS.get(list.eventName);
    case 'lookup':
      return undefined;
  }
}

/**
 * The lists the engine runs again on every seek or deep link, or on its own
 * at init, each with the reason in words: the start and end operations of
 * timeline and init actions, event actions on the engine events that fire on
 * every seek or deep link (`timeline-time`, `timeline-route-change`,
 * `timeline-current-timeline-change`, `timeline-firstframe`) and,
 * transitively, the lists of the actions those lists request by a literal
 * `requestAction` name and then start (`startAction`) or end
 * (`endAction`), and of the event actions on an event they broadcast with
 * a literal `broadcastEvent` `eventName` (and `eventTopic`). The reason of
 * such a list names the request or broadcast and repeats the reason of the
 * list the chain started from.
 *
 * @param lists - Every operation list of the configuration
 * @returns The reason per list the engine runs on its own
 */
export function findAutomaticLists(
  lists: readonly IOperationList[]
): Map<IOperationList, string> {
  const reasons = new Map<IOperationList, string>();
  // The root reason each automatic list inherits
  const roots = new Map<IOperationList, string>();
  const queue: IOperationList[] = [];
  for (const list of lists) {
    const reason = ownReason(list);
    if (reason !== undefined) {
      reasons.set(list, reason);
      roots.set(list, reason);
      queue.push(list);
    }
  }
  const follow = (target: IOperationList, root: string, reason: string) => {
    if (!roots.has(target)) {
      roots.set(target, root);
      reasons.set(target, `${reason}, and ${root}`);
      queue.push(target);
    }
  };
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const root = roots.get(next) as string;
    for (const request of findRequests(next)) {
      for (const target of lists) {
        if (
          target.actionName === request.name &&
          target.key === request.key &&
          (target.owner === 'lookup' || target.owner === 'event')
        ) {
          follow(
            target,
            root,
            `action '${request.name}' is requested at ${request.path}`
          );
        }
      }
    }
    for (const broadcast of findBroadcasts(next)) {
      for (const target of lists) {
        if (
          target.owner === 'event' &&
          target.eventName === broadcast.eventName &&
          target.eventTopic === broadcast.eventTopic
        ) {
          follow(
            target,
            root,
            `event '${broadcast.eventName}' is broadcast at ${broadcast.path}`
          );
        }
      }
    }
  }
  return reasons;
}

interface IBroadcast {
  eventName: string;
  /** Undefined for a broadcast without a topic */
  eventTopic: string | undefined;
  /** JSON path of the broadcastEvent operation */
  path: string;
}

/**
 * The `broadcastEvent` operations of a list with a literal `eventName`, and
 * a literal `eventTopic` or none. The eventbus runs the event actions
 * registered for exactly that name and topic.
 */
function findBroadcasts(list: IOperationList): IBroadcast[] {
  const broadcasts: IBroadcast[] = [];
  list.operations.forEach((operation, index) => {
    if (
      !isOperationConfiguration(operation) ||
      operation.systemName !== 'broadcastEvent' ||
      !isPlainObject(operation.operationData)
    ) {
      return;
    }
    const {eventName, eventTopic} = operation.operationData;
    if (typeof eventName !== 'string') {
      return;
    }
    if (eventTopic !== undefined && typeof eventTopic !== 'string') {
      return;
    }
    broadcasts.push({
      eventName,
      // broadcastEvent treats an empty topic as none
      eventTopic: eventTopic || undefined,
      path: `${list.path}[${index}]`,
    });
  });
  return broadcasts;
}

interface IRequest {
  name: string;
  /** JSON path of the requestAction operation */
  path: string;
  /** The list of the requested action that runs */
  key: 'startOperations' | 'endOperations';
}

/**
 * The literal `requestAction` names of a list whose action is started or
 * ended next: the first of `startAction`, `endAction` or another
 * `requestAction` after the request decides.
 */
function findRequests(list: IOperationList): IRequest[] {
  const requests: IRequest[] = [];
  list.operations.forEach((operation, index) => {
    if (
      !isOperationConfiguration(operation) ||
      operation.systemName !== 'requestAction' ||
      !isPlainObject(operation.operationData)
    ) {
      return;
    }
    const name = operation.operationData.systemName;
    if (typeof name !== 'string' || getParsedChain(name) !== null) {
      return;
    }
    const key = findRunKey(list.operations, index + 1);
    if (key !== undefined) {
      requests.push({name, path: `${list.path}[${index}]`, key});
    }
  });
  return requests;
}

function findRunKey(
  operations: readonly unknown[],
  from: number
): 'startOperations' | 'endOperations' | undefined {
  for (let index = from; index < operations.length; index++) {
    const operation = operations[index];
    if (!isOperationConfiguration(operation)) {
      continue;
    }
    switch (operation.systemName) {
      case 'startAction':
        return 'startOperations';
      case 'endAction':
        return 'endOperations';
      case 'requestAction':
        return undefined;
      default:
        break;
    }
  }
  return undefined;
}
