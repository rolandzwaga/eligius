import {deepCopy} from '@operation/helper/deep-copy.ts';
import {CALM_OFFSET_S, calmAnimation, hasMotion} from './calm-animation.ts';
import {recordInlineStyles} from './inline-styles.ts';
import {recordSubtrees} from './subtree-state.ts';
import {createTurningPoints, type TTurningPoints} from './turning-points.ts';
import type {ITweenLayer} from './tween-registry.ts';
import {getTweenPropertyGroups, hasOwnDuration} from './tween-vars.ts';
import type {
  IChoreography,
  IChoreographyContext,
  IGsapAnimation,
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
  /**
   * Asked at every render: while it returns true, what moves jumps to the end
   * of its step as soon as the step starts. Without it everything moves.
   */
  isReduced?: () => boolean;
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
  const {targets, from, to, scope, isReduced} = settings;
  const groups = getTweenPropertyGroups(from, to);
  const styles = recordInlineStyles(targets, groups);
  let built: IBuiltTimeline | undefined;

  const build = () => {
    built = buildTimeline(gsap, scope, timeline => {
      addTween(timeline, settings);
    });
  };
  const revert = () => {
    try {
      built?.context?.revert();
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
  return createLayer(built, revert, {isReduced});
}

/** What {@link createChoreographyLayer} builds */
export interface IChoreographyLayerSettings
  extends Omit<IChoreographyContext, 'gsap'> {
  /** The instance of the registered class */
  choreography: IChoreography;
  /** The registered name, for messages */
  name: string;
  /** See {@link ITweenLayerSettings.isReduced} */
  isReduced?: () => boolean;
}

/**
 * Creates a paused GSAP timeline with the animation that a choreography
 * builds, which shows whatever time it is asked to render.
 *
 * Like a tween layer it reads every start value while it is created, so a time
 * looks the same however it is reached. What would break that has no effect
 * in the animation: callbacks never fire (also not when it is reverted), a
 * pause on the timeline does not stop it, `clearProps` clears nothing and
 * `repeatRefresh` refreshes nothing.
 *
 * Reverting the layer gives the elements, and everything inside them, the
 * inline styles and attributes back that the animation changed, also those
 * that `build` set at once. What other code wrote to other properties and
 * attributes in the meantime stays.
 *
 * @param gsap - The imported GSAP instance
 * @param settings - The choreography, its name and what its `build` receives
 * @returns The layer, showing time 0
 * @throws Error with the name of the choreography when `build` throws, does
 * not return an animation or leaves one out of it that runs by itself, after
 * everything it did is reverted
 */
export function createChoreographyLayer(
  gsap: IGsapCore,
  {choreography, name, isReduced, ...settings}: IChoreographyLayerSettings
): ITweenLayer {
  const {element, elements} = settings;
  const state = recordSubtrees([element, ...elements]);
  let built: IBuiltTimeline | undefined;

  const build = () => {
    built = buildTimeline(
      gsap,
      element,
      (timeline, context) => {
        let animation: IGsapAnimation;
        try {
          animation = buildChoreography(name, () =>
            choreography.build({gsap, ...settings})
          );
        } finally {
          // Also when it failed: the revert would call some of the callbacks
          for (const created of findAnimations(context)) {
            makeReversible(created);
          }
        }
        animation.paused(false);
        timeline.add(animation, 0);
        assertNoneRunsByItself(gsap, name, context);
      },
      state.claimChanges,
      render => nameChoreographyErrors(name, render)
    );
  };
  const claimAnimations = () => {
    const context = built?.context;
    for (const {vars, targets} of context ? findAnimations(context) : []) {
      for (const target of targets()) {
        state.claimVars(target, vars);
      }
    }
  };
  const revert = () => {
    try {
      claimAnimations();
    } finally {
      state.restore(() => built?.context?.revert());
      // for a tween of the page itself that follows
      expireTransforms(state.getTransformedElements());
    }
  };

  const expired = expireTransforms(state.elements);
  state.keepWhile(build, () => isReverting(gsap));
  claimAnimations();
  // GSAP did not read these again. If it did that later, a running animation
  // of the page would go on from other values than it writes
  const transformed = new Set(state.getTransformedElements());
  keepTransforms(expired.filter(element => !transformed.has(element)));
  return createLayer(built, revert, {rewinds: true, isReduced});
}

/**
 * Runs the `build` of a choreography, its constructor or the first renders of
 * what it built, and names the choreography in what that throws.
 */
export function nameChoreographyErrors<T>(name: string, run: () => T): T {
  try {
    return run();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `runChoreography: choreography '${name}' could not be built: ${reason}`,
      {cause: error}
    );
  }
}

function buildChoreography(name: string, build: () => unknown): IGsapAnimation {
  const animation = nameChoreographyErrors(name, build);
  if (!isAnimation(animation)) {
    throw new Error(
      `runChoreography: choreography '${name}' did not return a GSAP animation: its 'build' method must return the tween or timeline it creates`
    );
  }
  return animation;
}

function isAnimation(value: unknown): value is IGsapAnimation {
  const animation = value as Partial<IGsapAnimation> | null | undefined;
  return (
    typeof animation?.totalTime === 'function' &&
    typeof animation.totalDuration === 'function' &&
    typeof animation.paused === 'function' &&
    typeof animation.revert === 'function'
  );
}

/**
 * GSAP's own clock moves an animation that is not part of the result, whatever
 * the engine does. A set without a delay is done already, and a paused
 * animation can be moved by one in the result.
 */
function assertNoneRunsByItself(
  gsap: IGsapCore,
  name: string,
  context: IGsapContext
): void {
  const {globalTimeline} = gsap as {globalTimeline?: unknown};
  for (const {animation} of findAnimations(context)) {
    if (animation.totalDuration() === 0 && animation.delay() === 0) {
      continue;
    }
    let ancestor: ICreatedAnimation['animation'] | null | undefined = animation;
    while (ancestor && ancestor !== globalTimeline && !ancestor.paused()) {
      ancestor = ancestor.parent;
    }
    if (ancestor && ancestor === globalTimeline) {
      throw new Error(
        `runChoreography: choreography '${name}' created an animation that is not part of the one it returned, so it would not follow the timeline position: add every tween and timeline to the returned timeline`
      );
    }
  }
}

/** A timeline that {@link buildTimeline} built, or as far as it came */
interface IBuiltTimeline {
  context: IGsapContext | undefined;
  timeline: IGsapTimeline | undefined;
  /** The times a render must not jump over */
  getTurningPoints: TTurningPoints | undefined;
  /** What was thrown; the context still has to be reverted then */
  failure: {error: unknown} | undefined;
}

/**
 * Creates a paused timeline in a context, fills it and renders its end and its
 * start, without callbacks.
 *
 * @param gsap - The imported GSAP instance
 * @param scope - Selector text only matches elements inside this one
 * @param fill - Adds the animations to the timeline
 * @param onStep - Called after filling, also when that failed, and after each
 * of the two renders
 * @param guard - Runs the two renders, which call function-based values; it
 * can say in an error what was rendered
 */
function buildTimeline(
  gsap: IGsapCore,
  scope: Element,
  fill: (timeline: IGsapTimeline, context: IGsapContext) => void,
  onStep?: () => void,
  guard: (render: () => void) => void = render => render()
): IBuiltTimeline {
  const built: IBuiltTimeline = {
    context: undefined,
    timeline: undefined,
    getTurningPoints: undefined,
    failure: undefined,
  };
  built.context = gsap.context(context => {
    // A function that throws would leave its context open, and GSAP would
    // add every animation the page creates afterwards to it
    try {
      built.timeline = gsap.timeline({paused: true});
      fill(built.timeline, context);
    } catch (error) {
      built.failure = {error};
    }
  }, scope);
  onStep?.();

  const {timeline} = built;
  if (built.failure === undefined && timeline !== undefined) {
    try {
      // GSAP reads the start values of a tween at its first render past its
      // start. Rendering the end does that for every part now: later the
      // elements may have changed, and a part that was rendered once leaves
      // other inline styles behind than one that never was.
      guard(() => {
        built.getTurningPoints = createTurningPoints(timeline);
        const end = timeline.totalDuration();
        renderOnTheWay(built, 0, end);
        onStep?.();
        renderOnTheWay(built, end, 0);
        onStep?.();
      });
    } catch (error) {
      built.failure = {error};
    }
  }
  return built;
}

/**
 * Renders a time, and the turning points on the way to it first. They are part
 * of what playback shows, see {@link createTurningPoints}.
 *
 * @param built - The timeline to render
 * @param shown - The time it shows now
 * @param time - The time to show
 */
function renderOnTheWay(
  {timeline, getTurningPoints}: IBuiltTimeline,
  shown: number,
  time: number
): void {
  for (const turn of getTurningPoints?.(shown, time) ?? []) {
    timeline?.totalTime(turn, true);
  }
  timeline?.totalTime(time, true);
}

interface ILayerOptions {
  /**
   * True to go back in time by way of the start. A `fromTo` that begins after
   * a gap leaves its from values behind when GSAP goes back to before it, over
   * what an earlier step on the same property ended with. Going forwards from
   * the start shows the end of that earlier step.
   */
  rewinds?: boolean;
  /** See {@link ITweenLayerSettings.isReduced} */
  isReduced?: () => boolean;
}

/**
 * @param built - The timeline to render
 * @param revert - Reverts it; called once, at once when the build failed
 * @param options - How to render it
 * @throws What the build threw
 */
function createLayer(
  built: IBuiltTimeline | undefined,
  revert: () => void,
  {rewinds = false, isReduced}: ILayerOptions = {}
): ITweenLayer {
  if (built?.failure !== undefined) {
    revert();
    throw built.failure.error;
  }
  if (isReduced !== undefined && built?.context !== undefined) {
    for (const {animation, vars, targets} of findAnimations(built.context)) {
      // Not a timeline: its ease says when the steps inside it start
      if (targets().length > 0 && hasMotion(vars)) {
        calmAnimation(animation, isReduced);
      }
    }
  }
  let current = built;
  let shown = 0;
  return {
    render(position: number): void {
      if (current !== undefined && Number.isFinite(position)) {
        const time = isReduced?.() ? position + CALM_OFFSET_S : position;
        if (rewinds && time < shown) {
          renderOnTheWay(current, shown, 0);
          shown = 0;
        }
        renderOnTheWay(current, shown, time);
        shown = time;
      }
    },
    revert(): void {
      if (current !== undefined) {
        current = undefined;
        revert();
      }
    },
  };
}

/**
 * GSAP's own plugins ask this too. It is not in GSAP's type declarations.
 *
 * @returns Whether GSAP is reverting an animation now
 */
function isReverting(gsap: IGsapCore): boolean {
  const {core} = gsap as {core?: {reverting?: () => unknown}};
  return Boolean(core?.reverting?.());
}

/** An animation that was created inside a context */
interface ICreatedAnimation {
  /** The GSAP object */
  animation: {
    vars: TGsapVars;
    data?: unknown;
    parent?: ICreatedAnimation['animation'] | null;
    paused(): boolean;
    delay(): number;
    totalDuration(): number;
  };
  vars: TGsapVars;
  /** What a tween animates; empty for a timeline */
  targets: () => readonly unknown[];
}

/**
 * Lists the tweens and timelines that were created inside a context or a
 * context in that one, with those that GSAP created itself (for a `stagger`
 * or `keyframes`).
 */
function findAnimations(context: IGsapContext): ICreatedAnimation[] {
  const created: ICreatedAnimation[] = [];
  const {data} = context as {data?: unknown};
  for (const entry of Array.isArray(data) ? data : []) {
    if (typeof entry?.vars === 'object' && entry.vars !== null) {
      created.push({
        animation: entry,
        vars: entry.vars,
        targets: () =>
          typeof entry.targets === 'function' ? entry.targets() : [],
      });
    } else if (Array.isArray(entry?.data)) {
      created.push(...findAnimations(entry));
    }
  }
  return created;
}

/** The vars that must not have an effect when the engine drives the time */
const IRREVERSIBLE_VARS = [
  'onStart',
  'onUpdate',
  'onComplete',
  'onRepeat',
  'onReverseComplete',
  'onInterrupt',
  'clearProps',
  'repeatRefresh',
];

/**
 * Takes out of an animation what would make a picture depend on how it was
 * reached. Suppressing the callbacks of a render is not enough: GSAP still
 * calls some of them when it reverts.
 */
function makeReversible({animation, vars}: ICreatedAnimation): void {
  if (IRREVERSIBLE_VARS.some(key => key in vars)) {
    // a copy, because the vars can be a constant of the host
    const kept = {...vars};
    for (const key of IRREVERSIBLE_VARS) {
      delete kept[key];
    }
    animation.vars = kept;
  }
  if (animation.data === 'isPause') {
    // from addPause(): GSAP does not render past an animation marked like this
    animation.data = undefined;
  }
}

/**
 * Makes GSAP read the transforms of the elements again. It keeps them on the
 * element, and after a revert it goes on using them when the element has an
 * inline transform, even if that has changed since.
 *
 * @returns The elements whose transform GSAP would not have read again
 */
function expireTransforms(targets: readonly Element[]): Element[] {
  return targets.filter(target => {
    const cache = getTransformCache(target);
    if (!cache || cache.uncache) {
      return false;
    }
    cache.uncache = 1;
    return true;
  });
}

/** Undoes {@link expireTransforms} for elements GSAP has not read again */
function keepTransforms(targets: readonly Element[]): void {
  for (const target of targets) {
    const cache = getTransformCache(target);
    if (cache) {
      cache.uncache = 0;
    }
  }
}

function getTransformCache(
  target: Element
): Record<string, unknown> | undefined {
  const cache = (target as {_gsap?: Record<string, unknown>})._gsap;
  return cache?.renderTransform ? cache : undefined;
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
