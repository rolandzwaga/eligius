import {checkShape} from '@importer/registration-shape.ts';
import {isForbiddenPropertyChainSegment} from '@operation/helper/assert-safe-property-chain.ts';
import {
  bindGsapLayer,
  getTimelineActionRun,
  isCurrentRun,
} from '@operation/helper/bind-gsap-layer.ts';
import {deepCopy} from '@operation/helper/deep-copy.ts';
import {lookupNamedEntry} from '@operation/helper/lookup-named-entry.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import {resolvePropertyValues} from '@operation/helper/resolve-property-values.ts';
import type {IOperationScope, TOperation} from '@operation/types.ts';
import {
  createChoreographyLayer,
  nameChoreographyErrors,
} from '@util/gsap/tween-layer.ts';
import {childPath} from '@util/gsap/tween-vars.ts';
import type {TChoreographyClass} from '@util/gsap/types.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';

export interface IRunChoreographyOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * The name of a choreography class that is registered under `choreographies`
   * with `EligiusResourceImporter` or `createImporter`.
   *
   * @required
   * @erased
   */
  choreography: string;
  /**
   * Settings for the choreography: its `build` gets a frozen copy of them.
   *
   * @type=ParameterType:object
   * @erased
   */
  options?: Record<string, unknown>;
  /**
   * True to play the motion also when the visitor asked for less of it. For
   * motion that is the content, such as the course of a ball; not for
   * decoration.
   *
   * @erased
   */
  keepMotion?: boolean;
}

/**
 * Shows a GSAP animation that host code builds, driven by the timeline
 * position. Use it for what the `tween` operation cannot say in JSON, such as
 * a sequence of steps.
 *
 * GSAP (https://gsap.com) is an optional peer dependency: install it with
 * `npm install gsap`. It is imported on first use.
 *
 * A choreography is a class with a `build` method that returns a GSAP tween or
 * timeline, see `IChoreography`. It is registered by name with a resource
 * importer. The time of its animation is the number of seconds since the start
 * of the timeline action whose start operations contain this operation, so a
 * pause, a seek in either direction and a loop show the right picture. An
 * animation shorter than the action rests at its end, a longer one is cut off.
 * When the action ends, everything the animation changed is given back before
 * the end operations run.
 *
 * The choreography animates the selected elements and what is inside them, and
 * nothing else animates those at the same time: when it conflicts with the
 * `tween` or the choreography of another active action, the one of the action
 * with the earlier start is shown and the conflict is reported.
 *
 * Property chains in `options` are resolved, also inside nested values.
 *
 * For a visitor who asked for reduced motion every step that moves, resizes or
 * turns something shows its end as soon as it starts, as with `tween`. A
 * choreography that has a calmer version of its own finds `reducedMotion` in
 * the context of `build` and sets `keepMotion`, so that version is played as
 * it is.
 *
 * The operation never waits. While GSAP is loading, the elements keep their
 * style, and the choreography appears once GSAP is there and the action is
 * still active. What goes wrong after the operation returned (GSAP is not
 * installed, a conflict, a `build` that fails then) is passed to the eventbus's
 * `reportError`, or logged with `console.error` when there is none.
 *
 * @param operationData
 * @returns The operation data without `choreography`, `options` and `keepMotion`
 * @throws Error prefixed with `runChoreography:` when the operation does not
 * run in a timeline action, when no choreography is registered under the name,
 * when `options` is not an object or has a key that could change a prototype,
 * or when GSAP is loaded and the choreography cannot be built
 *
 * @example
 * ```json
 * {
 *   "systemName": "runChoreography",
 *   "operationData": {
 *     "choreography": "ChartIntro",
 *     "options": {"color": "#224466"}
 *   }
 * }
 * ```
 *
 * @category Animation
 */
export const runChoreography: TOperation<
  IRunChoreographyOperationData,
  Omit<IRunChoreographyOperationData, 'choreography' | 'options' | 'keepMotion'>
> = function (operationData: IRunChoreographyOperationData) {
  const {
    selectedElement,
    choreography: name,
    options = {},
    keepMotion = false,
  } = operationData;
  const result = removeProperties(
    operationData,
    'choreography',
    'options',
    'keepMotion'
  );

  const run = getTimelineActionRun(this, 'runChoreography');
  if (!isCurrentRun(run)) {
    return result;
  }

  const Choreography = getChoreographyClass(this, name);
  const resolved: {options?: unknown} = resolvePropertyValues(
    operationData,
    this,
    {options}
  );
  const frozenOptions = copyOptions(resolved.options);

  const {action} = run;
  const elements = Object.freeze(selectedElement.toArray());
  if (elements.length === 0) {
    console.warn(
      `runChoreography: no element is selected in action '${action.name}', so there is nothing to animate`
    );
    return result;
  }

  const [element] = elements;
  const {start, end} = action.duration;
  const {services} = this;
  const isReduced = () => services.prefersReducedMotion();
  bindGsapLayer(this, run, {
    operationName: 'runChoreography',
    // build gets all of them
    claims: elements.map(selected => ({
      element: selected,
      subtree: true,
      properties: 'all',
    })),
    build: gsap =>
      createChoreographyLayer(gsap, {
        choreography: nameChoreographyErrors(name, () => new Choreography()),
        name,
        element,
        elements,
        options: frozenOptions,
        duration: end < 0 ? undefined : end - start,
        reducedMotion: isReduced(),
        isReduced: keepMotion ? undefined : isReduced,
      }),
    throwsBuildErrors: true,
  });
  return result;
};

function getChoreographyClass(
  {services}: IOperationScope,
  name: unknown
): TChoreographyClass {
  if (typeof name !== 'string' || name === '') {
    throw new Error(
      "runChoreography: needs the name of a registered choreography in 'choreography'"
    );
  }
  const entry = lookupNamedEntry(
    'runChoreography',
    name,
    systemName => services.getImport(systemName),
    'choreography'
  );
  const problem = checkShape('choreography', entry);
  if (problem) {
    throw new Error(
      `runChoreography: '${name}' is not a choreography: ${problem} Register choreography classes under choreographies.`
    );
  }
  return entry as TChoreographyClass;
}

/**
 * Copies the options, so a choreography cannot change the configuration or
 * what other operations use, and freezes the copy, because every build has to
 * get the same. Live objects (elements, class instances) are passed on as they
 * are.
 */
function copyOptions(options: unknown): Readonly<Record<string, unknown>> {
  if (!isPlainObject(options)) {
    throw new Error('runChoreography: options must be an object');
  }
  assertSafeKeys(options, 'options', new Set());
  const copy = deepCopy(options);
  freezeData(copy);
  return copy;
}

function isData(value: unknown): value is Record<string, unknown> | unknown[] {
  return Array.isArray(value) || isPlainObject(value);
}

function assertSafeKeys(
  value: unknown,
  path: string,
  checked: Set<unknown>
): void {
  if (!isData(value) || checked.has(value)) {
    return;
  }
  checked.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      assertSafeKeys(item, childPath(path, index), checked);
    });
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const keyPath = childPath(path, key);
    if (isForbiddenPropertyChainSegment(key)) {
      throw new Error(
        `runChoreography: ${keyPath}: this key is not allowed, because it could change a prototype`
      );
    }
    assertSafeKeys(child, keyPath, checked);
  }
}

function freezeData(value: unknown): void {
  if (isData(value) && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freezeData);
  }
}
