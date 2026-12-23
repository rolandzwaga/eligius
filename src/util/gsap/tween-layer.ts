import {deepCopy} from '@operation/helper/deep-copy.ts';
import {recordInlineStyles} from './inline-styles.ts';
import type {ITweenLayer} from './tween-registry.ts';
import {getTweenPropertyGroups, hasOwnDuration} from './tween-vars.ts';
import type {
  IGsapContext,
  IGsapCore,
  IGsapTimeline,
  TGsapVars,
} from './types.ts';

/** What {@link createTweenLayer} animates */
export interface ITweenLayerSettings {
  /** The elements to animate */
  targets: Element[];
  /** The vars to animate from; checked with `assertTweenVars` */
  from?: Readonly<Record<string, unknown>>;
  /** The vars to animate to; checked with `assertTweenVars` */
  to?: Readonly<Record<string, unknown>>;
  /** The duration in seconds of vars that do not say how long they last */
  fillDuration?: number;
  /** Selector text only matches elements inside this one */
  scope: Element;
}

/**
 * Creates a paused GSAP timeline with one tween, which shows whatever time it
 * is asked to render. GSAP's own clock never moves it, and it fires no
 * callbacks.
 *
 * Every part of the tween reads its start values while the layer is created,
 * also a part that starts later (a `delay`, a `stagger`, a later keyframe).
 * So what a time looks like does not depend on the times rendered before it,
 * nor on what happened to the elements since the layer was created. Reverting
 * the layer gives the elements the inline styles they had before it.
 *
 * `to` alone is `gsap.to`, `from` alone is `gsap.from`, and both are
 * `gsap.fromTo`. The given vars are copied, because GSAP writes to its vars, so
 * the same settings can be used for another layer.
 *
 * @param gsap - The imported GSAP instance
 * @param settings - The elements, the vars and the fallback duration
 * @returns The layer, showing time 0
 * @throws What GSAP throws while it builds the tween, after everything that was
 * created is reverted
 */
export function createTweenLayer(
  gsap: IGsapCore,
  settings: ITweenLayerSettings
): ITweenLayer {
  const {targets, from, to, scope} = settings;
  const groups = getTweenPropertyGroups(from, to);
  const styles = recordInlineStyles(targets, groups);
  let timeline: IGsapTimeline | undefined;
  let context: IGsapContext | undefined;
  let failure: {error: unknown} | undefined;

  const build = () => {
    context = gsap.context(() => {
      // A function that throws would leave its context open, and GSAP would
      // add every animation the page creates afterwards to it
      try {
        timeline = gsap.timeline({paused: true});
        addTween(timeline, settings);
      } catch (error) {
        failure = {error};
      }
    }, scope);

    if (failure === undefined) {
      try {
        // GSAP reads the start values of a tween at its first render past its
        // start. Rendering the end does that for every part now: later the
        // elements may have changed, and a part that was rendered once leaves
        // other inline styles behind than one that never was.
        timeline?.totalTime(timeline.totalDuration(), true);
        timeline?.totalTime(0, true);
      } catch (error) {
        failure = {error};
      }
    }
  };
  const revert = () => {
    try {
      context?.revert();
    } finally {
      styles.restore();
      if (groups.has('transform')) {
        // for a tween of the page itself that follows
        expireTransforms(targets);
      }
    }
  };

  if (groups.has('transform')) {
    expireTransforms(targets);
  }
  if (to === undefined) {
    styles.keepWhile(build);
  } else {
    build();
  }
  if (failure !== undefined) {
    revert();
    throw failure.error;
  }

  return {
    render(time: number): void {
      if (Number.isFinite(time)) {
        timeline?.totalTime(time, true);
      }
    },
    revert(): void {
      if (timeline !== undefined) {
        timeline = undefined;
        revert();
      }
    },
  };
}

/**
 * Makes GSAP read the transforms of the elements again. It keeps them on the
 * element, and after a revert it goes on using them when the element has an
 * inline transform, even if that has changed since.
 */
function expireTransforms(targets: Element[]): void {
  for (const target of targets) {
    const cache = (target as {_gsap?: Record<string, unknown>})._gsap;
    if (cache?.renderTransform) {
      cache.uncache = 1;
    }
  }
}

function addTween(
  timeline: IGsapTimeline,
  {targets, from, to, fillDuration}: ITweenLayerSettings
): void {
  if (to === undefined) {
    timeline.from(targets, prepareVars(from ?? {}, fillDuration));
  } else if (from === undefined) {
    timeline.to(targets, prepareVars(to, fillDuration));
  } else {
    timeline.fromTo(targets, deepCopy(from), prepareVars(to, fillDuration));
  }
}

/**
 * Copies the vars that hold the timing. `lazy` would postpone writes to GSAP's
 * next tick. `overwrite` would kill tweens of others on the same elements,
 * which the tween registry prevents already.
 */
function prepareVars(
  vars: Readonly<Record<string, unknown>>,
  fillDuration: number | undefined
): TGsapVars {
  const prepared: TGsapVars = {
    ...deepCopy(vars),
    lazy: false,
    overwrite: false,
  };
  if (fillDuration !== undefined && !hasOwnDuration(vars)) {
    prepared.duration = fillDuration;
  }
  return prepared;
}
