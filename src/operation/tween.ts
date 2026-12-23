import type {ITimelineAction} from '@action/types.ts';
import {isTimelineAction} from '@operation/helper/is-timeline-action.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import {resolvePropertyValues} from '@operation/helper/resolve-property-values.ts';
import type {IOperationScope, TOperation} from '@operation/types.ts';
import {getImportedGsap, importGsap} from '@util/gsap/gsap-loader.ts';
import {createTweenLayer} from '@util/gsap/tween-layer.ts';
import {getTweenRegistry} from '@util/gsap/tween-registry.ts';
import {
  assertTweenVars,
  findMisplacedTiming,
  findTweenEases,
  getTweenPropertyGroups,
  hasOwnDuration,
} from '@util/gsap/tween-vars.ts';
import type {IGsapCore} from '@util/gsap/types.ts';

export interface ITweenOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * The GSAP vars to animate from. Without `to` the elements animate from
   * these values to the style they have, and the timing settings (`duration`,
   * `delay`, `ease`, ...) go here.
   *
   * @type=ParameterType:object
   * @erased
   */
  from?: Record<string, unknown>;
  /**
   * The GSAP vars to animate to, including the timing settings (`duration`,
   * `delay`, `ease`, ...).
   *
   * @type=ParameterType:object
   * @erased
   */
  to?: Record<string, unknown>;
}

/** The checked settings of one `tween` */
interface ITweenSettings {
  elements: Element[];
  from: Record<string, unknown> | undefined;
  to: Record<string, unknown> | undefined;
}

/**
 * Animates the selected elements with GSAP, driven by the timeline position.
 *
 * GSAP (https://gsap.com) is an optional peer dependency: install it with
 * `npm install gsap`. It is imported on first use.
 *
 * The time of the tween is the number of seconds since the start of the
 * timeline action whose start operations contain this operation. It depends on
 * the position only, so a pause, a seek in either direction and a loop show
 * the right picture. The tween exists while its action is active: when the
 * action ends, the elements get the style they had before it, before the end
 * operations run.
 *
 * Give `from` to animate towards the style of the elements, `to` to animate
 * away from it, or both. With both, the timing settings belong in `to`.
 * Without a `duration` the tween lasts as long as its action, not counting a
 * `delay`, a `repeat` or a `stagger`; an action without an end needs a
 * `duration`. A list of keyframes of which at least one has a `duration` lasts
 * as long as its keyframes together. The vars are plain data: timing settings,
 * GSAP's names for
 * transforms (`x`, `scale`, `rotation`, ...), `autoAlpha`, CSS properties, CSS
 * variables and `attr`. Callbacks, plugins and members of the element are
 * refused, and an unknown name is skipped with a warning. Property chains
 * are resolved, also inside nested vars.
 *
 * Only one tween at a time writes a property of an element. When the tweens of
 * two active actions want the same one, that of the action with the earlier
 * start is shown and the conflict is reported.
 *
 * The operation never waits. While GSAP is loading, the elements keep their
 * style, and the tween appears once GSAP is there and the action is still
 * active. What goes wrong after the operation returned (GSAP is not installed,
 * a conflict) is passed to the eventbus's `reportError`, or logged with
 * `console.error` when there is none.
 *
 * @param operationData
 * @returns The operation data without `from` and `to`
 * @throws Error prefixed with `tween:` when the operation does not run in a
 * timeline action, when `from` and `to` are both missing, when a var is refused
 * (with its path), when `from` has a timing setting although `to` is given,
 * when an action without an end has no `duration`, or when GSAP is loaded and
 * does not know an ease
 *
 * @example
 * ```json
 * {
 *   "systemName": "tween",
 *   "operationData": {
 *     "from": {"autoAlpha": 0, "y": 40, "duration": 0.6, "ease": "power2.out"}
 *   }
 * }
 * ```
 *
 * @category Animation
 */
export const tween: TOperation<
  ITweenOperationData,
  Omit<ITweenOperationData, 'from' | 'to'>
> = function (operationData: ITweenOperationData) {
  const {selectedElement, from, to} = operationData;
  const result = removeProperties(operationData, 'from', 'to');

  const action = this.action;
  if (!isTimelineAction(action)) {
    throw new Error(
      'tween: only works in the start operations of a timeline action'
    );
  }
  // older than action.runId when these operations were queued behind a
  // superseded run
  const runId = this.runId ?? action.runId;
  if (!isCurrentRun(action, runId)) {
    return result;
  }
  if (from === undefined && to === undefined) {
    throw new Error("tween: needs 'from', 'to' or both");
  }

  const vars = resolvePropertyValues(operationData, this, {
    ...(from !== undefined && {from}),
    ...(to !== undefined && {to}),
  });
  assertTimingInTo(vars);

  const elements = selectedElement.toArray();
  if (elements.length === 0) {
    console.warn(
      `tween: no element is selected in action '${action.name}', so there is nothing to animate`
    );
    return result;
  }

  const settings: ITweenSettings = {
    elements,
    from:
      'from' in vars
        ? assertTweenVars(vars.from, elements, 'tween: from')
        : undefined,
    to:
      'to' in vars
        ? assertTweenVars(vars.to, elements, 'tween: to')
        : undefined,
  };
  assertDuration(action, settings);

  const bind = createBinder(this, action, runId, settings);
  const gsap = getImportedGsap();
  if (gsap) {
    assertEases(gsap, settings);
    bind(gsap);
    return result;
  }

  // Not awaited: that would hold up the end operations, a seek and destroy()
  const onError = createErrorHandler(this);
  void importGsap()
    .then(loaded => {
      if (isCurrentRun(action, runId)) {
        assertEases(loaded, settings);
        bind(loaded);
      }
    })
    .catch(onError);
  return result;
};

function isCurrentRun(action: ITimelineAction, runId: number): boolean {
  return action.active && action.runId === runId;
}

/**
 * GSAP ignores the timing of the `from` vars when there are `to` vars.
 */
function assertTimingInTo({
  from,
  to,
}: Pick<ITweenOperationData, 'from' | 'to'>): void {
  if (to === undefined) {
    return;
  }
  const [problem] = findMisplacedTiming(from);
  if (problem) {
    throw new Error(`tween: ${problem.path}: ${problem.message}`);
  }
}

function assertDuration(
  {name, duration}: ITimelineAction,
  {from, to}: ITweenSettings
): void {
  if (duration.end < 0 && !hasOwnDuration(to ?? from ?? {})) {
    throw new Error(
      `tween: action '${name}' has no end, so the tween needs a ${to ? 'to' : 'from'}.duration in seconds`
    );
  }
}

/**
 * GSAP replaces an unknown ease with its default without a word.
 */
function assertEases(gsap: IGsapCore, {from, to}: ITweenSettings): void {
  const eases = [
    ...(from ? findTweenEases(from, 'from') : []),
    ...(to ? findTweenEases(to, 'to') : []),
  ];
  for (const {path, ease} of eases) {
    if (gsap.parseEase(ease) === undefined) {
      throw new Error(`tween: ${path}: unknown ease '${ease}'`);
    }
  }
}

/**
 * Looks up everything that needs the engine now, because it may be destroyed
 * by the time GSAP is loaded.
 *
 * @returns A function that shows the tween for as long as the run lasts
 */
function createBinder(
  scope: IOperationScope,
  action: ITimelineAction,
  runId: number,
  {elements, from, to}: ITweenSettings
): (gsap: IGsapCore) => void {
  const {services} = scope;
  const registry = getTweenRegistry(services);
  const root = services.getEngineRoot()[0];
  const properties = getTweenPropertyGroups(from, to);
  const {start, end} = action.duration;
  const fillDuration = end < 0 ? undefined : end - start;

  return gsap => {
    registry.bind({
      action,
      runId,
      claims: elements.map(element => ({element, subtree: false, properties})),
      build: () =>
        createTweenLayer(gsap, {
          targets: elements,
          from,
          to,
          fillDuration,
          scope: root,
        }),
      onError: createErrorHandler(scope),
    });
  };
}

/**
 * The eventbus logs what is reported to it, so the error is logged here only
 * when the eventbus cannot take it.
 */
function createErrorHandler({
  eventbus,
}: IOperationScope): (error: unknown) => void {
  return error => {
    if (eventbus.reportError) {
      eventbus.reportError(error, {source: 'tween'});
    } else {
      console.error('tween:', error);
    }
  };
}
