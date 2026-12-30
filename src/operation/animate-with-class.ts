import {internalResolve} from '@operation/helper/internal-resolve.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';

export interface IAnimateWithClassOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * @type=ParameterType:className
   * @required
   * @erased
   */
  className: string;
  /**
   * When true (the default), the class is removed again after the animation ends
   *
   * @erased
   */
  removeClass?: boolean;
  /**
   * When true, the operation resolves on the first `animationend` event from the selected
   * element or any of its descendants. Use this for a class that only animates descendants.
   * When false (the default), only animations on the selected elements themselves are awaited.
   *
   * @erased
   */
  includeDescendants?: boolean;
}

/**
 * Extra time, in milliseconds, after the longest computed animation before the
 * operation settles anyway. Covers an `animationend` that never fires, for example
 * because the element was hidden or removed while animating.
 */
const FALLBACK_MARGIN_MS = 150;

function parseCssList(value: string | undefined): string[] {
  return (value ?? '').split(',').map(part => part.trim());
}

function parseCssTime(value: string | undefined): number {
  if (!value) {
    return 0;
  }
  const amount = Number.parseFloat(value);
  if (Number.isNaN(amount)) {
    // 'auto' and other keywords resolve to 0s for time-based animations
    return 0;
  }
  return value.endsWith('ms') ? amount : amount * 1000;
}

function parseIterationCount(value: string | undefined): number {
  if (value === 'infinite') {
    return Number.POSITIVE_INFINITY;
  }
  const count = Number.parseFloat(value ?? '');
  return Number.isNaN(count) ? 1 : count;
}

/** A CSS animation, with the time in milliseconds until it ends: Infinity for an infinite one */
interface IRunningAnimation {
  name: string;
  endTime: number;
}

/** The CSS animations of the element that take time, from its computed style. */
function getStyleAnimations(element: Element): IRunningAnimation[] {
  const view = element.ownerDocument?.defaultView;
  if (!view) {
    return [];
  }
  const style = view.getComputedStyle(element);
  const durations = parseCssList(style.animationDuration);
  const delays = parseCssList(style.animationDelay);
  const iterations = parseCssList(style.animationIterationCount);

  return parseCssList(style.animationName)
    .map((name, index) => {
      const duration = parseCssTime(durations[index % durations.length]);
      const delay = parseCssTime(delays[index % delays.length]);
      const count = parseIterationCount(iterations[index % iterations.length]);
      return {name, endTime: delay + (duration === 0 ? 0 : duration * count)};
    })
    .filter(({name, endTime}) => name !== '' && name !== 'none' && endTime > 0);
}

/** The CSS animations in the subtree now, its pseudo-elements included; undefined without support. */
function getSubtreeAnimations(selection: JQuery): Set<Animation> | undefined {
  const elements = selection.toArray();
  if (elements.some(element => typeof element.getAnimations !== 'function')) {
    return undefined;
  }
  return new Set(
    elements
      .flatMap(element => element.getAnimations({subtree: true}))
      .filter(animation => 'animationName' in animation)
  );
}

/** The end times of the animations in the subtree that the class started. */
function getStartedEndTimes(
  selection: JQuery,
  before: ReadonlySet<Animation> | undefined
): number[] {
  const animations = getSubtreeAnimations(selection);
  if (!animations) {
    return selection
      .find('*')
      .addBack()
      .toArray()
      .flatMap(getStyleAnimations)
      .map(({endTime}) => endTime);
  }
  return [...animations]
    .filter(animation => !before?.has(animation))
    .map(animation => Number(animation.effect?.getComputedTiming().endTime))
    .filter(endTime => endTime > 0);
}

/**
 * This operation adds the specified class name to the specified selected element and assumes that this
 * class triggers an animation on the selected element. It then waits for this animation to complete
 * before it resolves.
 *
 * The class must put the animation on the selected element itself: `animationend` events that bubble up
 * from descendants are ignored. With several animations on an element the operation waits for the longest
 * one that ends, and with several selected elements it waits for all of them.
 * Set `includeDescendants` to true for a class that only animates descendants; the operation then resolves
 * on the first `animationend` from the element or its subtree.
 *
 * The operation resolves immediately when the selection is empty, or when the class gives none of the
 * selected elements (with `includeDescendants`: nothing in their subtree) a CSS animation, for example
 * under `prefers-reduced-motion: reduce`. When an
 * `animationend` event never arrives, for example because the element was hidden or removed while
 * animating, it resolves shortly after the longest computed animation should have ended. An infinite
 * animation is waited for until it is ended by an `animationend` event.
 *
 * @category Animation
 */
export const animateWithClass: TOperation<
  IAnimateWithClassOperationData,
  Omit<
    IAnimateWithClassOperationData,
    'className' | 'removeClass' | 'includeDescendants'
  >
> = (operationData: IAnimateWithClassOperationData) => {
  const {selectedElement, className} = operationData;
  const removeClass = operationData.removeClass ?? true;
  const includeDescendants = operationData.includeDescendants ?? false;

  removeProperties(
    operationData,
    'className',
    'removeClass',
    'includeDescendants'
  );

  return new Promise<
    Omit<
      IAnimateWithClassOperationData,
      'className' | 'removeClass' | 'includeDescendants'
    >
  >((resolve, reject) => {
    // There is nothing that can fire animationend for an empty set
    if (selectedElement.length === 0) {
      internalResolve(resolve, {}, operationData);
      return;
    }

    let settled = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer);
      }
      selectedElement.off('animationend', handleAnimationEnd);
      if (removeClass) {
        selectedElement.removeClass(className);
      }
      internalResolve(resolve, {}, operationData);
    };

    /** Per element the animations to wait for; undefined: the first one that ends will do */
    const pending = new Map<Element, string[] | undefined>();

    function handleAnimationEnd(event: JQuery.TriggeredEvent) {
      if (includeDescendants) {
        finish();
        return;
      }
      // animationend bubbles: ignore events from descendants
      if (event.target !== event.currentTarget) {
        return;
      }
      const element = event.currentTarget as Element;
      const names = pending.get(element);
      const ended = (event.originalEvent as AnimationEvent | undefined)
        ?.animationName;
      if (names && ended !== undefined && !names.includes(ended)) {
        // Of a pseudo-element, or of an infinite animation that was stopped
        return;
      }
      names?.splice(ended === undefined ? 0 : names.indexOf(ended), 1);
      if (names?.length) {
        return;
      }
      pending.delete(element);
      if (pending.size === 0) {
        finish();
      }
    }

    try {
      const before = includeDescendants
        ? getSubtreeAnimations(selectedElement)
        : undefined;
      selectedElement.on('animationend', handleAnimationEnd);
      selectedElement.addClass(className);

      const endTimes: number[] = [];
      let waitsForInfinite = false;
      if (includeDescendants) {
        endTimes.push(...getStartedEndTimes(selectedElement, before));
        waitsForInfinite =
          endTimes.length > 0 && !endTimes.some(Number.isFinite);
      } else {
        selectedElement.each((_index, element) => {
          const animations = getStyleAnimations(element);
          const finite = animations.filter(({endTime}) =>
            Number.isFinite(endTime)
          );
          if (animations.length === 0) {
            return;
          }
          pending.set(
            element,
            finite.length > 0 ? finite.map(({name}) => name) : undefined
          );
          waitsForInfinite ||= finite.length === 0;
          endTimes.push(...animations.map(({endTime}) => endTime));
        });
      }

      if (endTimes.length === 0) {
        finish();
        return;
      }

      if (!waitsForInfinite) {
        const longest = Math.max(...endTimes.filter(Number.isFinite));
        fallbackTimer = setTimeout(finish, longest + FALLBACK_MARGIN_MS);
      }
    } catch (e) {
      settled = true;
      selectedElement.off('animationend', handleAnimationEnd);
      reject(e);
    }
  });
};
