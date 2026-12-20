import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';
import type {INavigateOptions} from '@/types.ts';

export interface INavigateToRouteOperationData {
  /**
   * The name of a route in the configuration's `routes`.
   *
   * @type=ParameterType:string
   * @required
   * @erased
   */
  routeName: string;
}

const PUSH: INavigateOptions = Object.freeze({history: 'push'});
const REPLACE: INavigateOptions = Object.freeze({history: 'replace'});

/**
 * This operation navigates the engine to the route named `routeName`: it
 * switches timeline when the route is on another one, then seeks to the
 * route's position, keeping the play state.
 *
 * The navigation is started, not awaited: the operation returns at once, so
 * an init action or a timeline action that runs it never waits for the
 * transport command it queued (which would deadlock). A navigation that
 * fails later is logged and broadcast as `engine-command-error` with
 * `['navigate', error]`.
 *
 * When the engine itself started the run (the scope's `automatic`), the
 * navigation replaces the current history entry: a timeline action, an init
 * action, or an event action on an event the engine broadcasts during
 * playback (`timeline-complete`, `timeline-route-change`,
 * `timeline-time`, `timeline-firstframe`, `timeline-restart`,
 * `timeline-current-timeline-change`), and any action those run through
 * `startAction` or `endAction`. So an event action on
 * `timeline-complete` that navigates to the next chapter chains chapters
 * without adding a history entry per chapter. When user input started it
 * (an action run by a DOMEventListenerController or KeyboardController, or
 * host code), it pushes a new entry, so Back returns to where the user was.
 *
 * Host code that broadcasts one of those playback event names itself counts
 * as playback too, and only those names count: an event action on a custom
 * event pushes, also when a timeline action broadcasts that event with
 * `broadcastEvent`. Two event actions on `timeline-route-change` that
 * navigate to each other's routes loop forever, and so does one on
 * `timeline-time` (the navigation's own seek broadcasts it again).
 *
 * In an event action on `timeline-complete`, run `navigateToRoute` before
 * any asynchronous operation (`animateWithClass`, `wait`, `loadJson`): the
 * navigation keeps the play state it finds when it runs, and a RAF or video
 * source stops itself right after it reports its end, so a navigation after
 * such an operation reaches the next chapter but leaves it stopped.
 *
 * @throws Error naming navigateToRoute and the route when no route with that
 * name exists (with a "did you mean" hint), or when the engine services are
 * not available.
 *
 * @category Action
 */
export const navigateToRoute: TOperation<
  INavigateToRouteOperationData,
  Omit<INavigateToRouteOperationData, 'routeName'>
> = function (operationData: INavigateToRouteOperationData) {
  const {routeName} = operationData;

  const result = removeProperties(operationData, 'routeName');

  const options = this.automatic ? REPLACE : PUSH;

  try {
    this.services.navigateToRoute(routeName, options);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `navigateToRoute: cannot navigate to route '${routeName}'. ${reason}`,
      {cause: error}
    );
  }

  return result;
};
