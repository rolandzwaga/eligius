/**
 * Structural copies of the part of GSAP's API that Eligius uses. gsap is an
 * optional peer dependency, so nothing in Eligius names one of its own types.
 * All of them are public (`eligius` and `eligius/runtime` export them): the
 * choreography types at the end use the others, and a host that publishes
 * declarations has to be able to name what `gsap.timeline()` returns.
 *
 * The copies are subsets: the real types are assignable to them, not the other
 * way round. `src/test/unit/util/gsap/gsap-structural-types.spec.ts` checks
 * that against the installed package.
 */

/** What a tween animates: selector text, an element, or a list of elements */
export type TGsapTarget = string | object | null;

/** Tween or timeline settings, see https://gsap.com/docs/v3/GSAP/Tween */
export type TGsapVars = Record<string, unknown>;

/** A place on a timeline: seconds, a label, or a relative position (`'<'`) */
export type TGsapPosition = number | string;

/**
 * The controls that a GSAP tween and a GSAP timeline share. A choreography's
 * `build` returns one; every tween and timeline of the `gsap` package fits.
 */
export interface IGsapAnimation {
  /**
   * Renders the animation at the given time in seconds, repeats and repeat
   * delays included.
   *
   * @param value - The time in seconds
   * @param suppressEvents - `true` to fire no callbacks
   */
  totalTime(value: number, suppressEvents?: boolean): unknown;
  /** The length in seconds, repeats and repeat delays included */
  totalDuration(): number;
  /** Pauses (`true`) or resumes (`false`) the animation */
  paused(value: boolean): unknown;
  /** Kills the animation and gives its targets their earlier inline styles */
  revert(): unknown;
  /** Stops the animation for good and leaves its targets as they are */
  kill(): unknown;
}

/** What `IGsapTimeline.add` accepts; a string is a label */
export type TGsapTimelineChild =
  | string
  | IGsapAnimation
  | (() => unknown)
  | Array<string | IGsapAnimation | (() => unknown)>;

/** A GSAP timeline: an animation that holds other animations */
export interface IGsapTimeline extends IGsapAnimation {
  /** Adds a tween from the current values to `vars` */
  to(targets: TGsapTarget, vars: TGsapVars, position?: TGsapPosition): this;
  /** Adds a tween from `vars` to the current values */
  from(targets: TGsapTarget, vars: TGsapVars, position?: TGsapPosition): this;
  /** Adds a tween from `fromVars` to `toVars`; timing keys go in `toVars` */
  fromTo(
    targets: TGsapTarget,
    fromVars: TGsapVars,
    toVars: TGsapVars,
    position?: TGsapPosition
  ): this;
  /** Adds a tween, a timeline, a label, a callback or a list of those */
  add(child: TGsapTimelineChild, position?: TGsapPosition): this;
}

/** Collects the animations created inside it, so they revert together */
export interface IGsapContext {
  /**
   * Runs `func` at once and collects the animations it creates.
   *
   * @returns what `func` returns
   */
  add<T extends (...args: any[]) => any>(func: T): ReturnType<T>;
  /** Reverts every collected animation */
  revert(): void;
}

/**
 * The part of the `gsap` object that Eligius uses. It is the default type of
 * `gsap` in an {@link IChoreographyContext}; pass `typeof gsap` from the
 * `gsap` package as the type argument to get GSAP's own, complete type.
 */
export interface IGsapCore {
  /** Creates a timeline */
  timeline(vars?: TGsapVars): IGsapTimeline;
  /**
   * Creates a context and runs `func` inside it at once.
   *
   * @param func - Creates the animations to collect. A function it returns runs
   * when the context is reverted.
   * @param scope - Selector text inside `func` only matches descendants of this
   */
  context(
    func: (context: IGsapContext) => unknown,
    scope?: Element | string | object
  ): IGsapContext;
  /**
   * Looks up an easing function.
   *
   * @returns the function, or `undefined` for an unknown name (GSAP's own
   * declaration leaves the `undefined` out)
   */
  parseEase(ease: string): ((progress: number) => number) | undefined;
}

/**
 * What a choreography gets to build its animation with.
 *
 * @typeParam TGsap - The type of `gsap`: `typeof gsap` for GSAP's own type, by
 * default the part that Eligius uses
 */
export interface IChoreographyContext<TGsap = IGsapCore> {
  /**
   * The GSAP instance that Eligius imported. Use this one instead of an import
   * of your own, and register GSAP plugins on it with `gsap.registerPlugin`.
   */
  readonly gsap: TGsap;
  /**
   * The first selected element. Selector text in `build` only matches elements
   * inside it.
   */
  readonly element: HTMLElement;
  /** All selected elements */
  readonly elements: readonly HTMLElement[];
  /** A frozen copy of the `options` in the configuration */
  readonly options: Readonly<Record<string, unknown>>;
  /**
   * The length of the timeline action in seconds, `undefined` when the action
   * has no end
   */
  readonly duration: number | undefined;
  /**
   * Whether the visitor asked for reduced motion when the animation is built.
   * Without `keepMotion` on the operation the engine takes the motion out by
   * itself; with it, `build` can return a calmer animation.
   */
  readonly reducedMotion: boolean;
}

/**
 * A GSAP animation written in host code, registered by name under
 * `choreographies` with a resource importer and driven by the timeline position.
 *
 * The time of the animation is the number of seconds since its timeline action
 * started. An animation shorter than the action rests at its end, a longer one
 * is cut off when the action ends.
 *
 * Rules for `build`:
 * - It has no side effects: it may run more than once. It runs again after a
 *   `language-change`, because a text it measured may have changed.
 * - It only animates the selected elements and what is inside them.
 * - Every tween and timeline it creates is part of the animation it returns.
 *   GSAP's own clock would move any other one, so that is an error. `gsap.set`
 *   without a delay is fine.
 * - GSAP callbacks (`onComplete`, `.call()` and so on) never fire.
 * - `clearProps`, `repeatRefresh` and `.addPause()` have no effect, because the
 *   position can move back. Everything the animation changed is given back when the action ends.
 * - No two tweens overlap in time on the same property of the same element.
 *
 * @typeParam TGsap - The type of `gsap`, see {@link IChoreographyContext}
 *
 * @example
 * ```ts
 * import type {IChoreography, IChoreographyContext} from 'eligius';
 * import type {gsap} from 'gsap';
 *
 * // an alias, because the parameter `gsap` of build hides the import
 * type TGsap = typeof gsap;
 *
 * class ChartIntro implements IChoreography<TGsap> {
 *   build({gsap, element, options}: IChoreographyContext<TGsap>) {
 *     return gsap
 *       .timeline()
 *       .from('.bar', {scaleY: 0, stagger: 0.1, duration: 0.8})
 *       .to(element, {backgroundColor: String(options.color), duration: 0.4});
 *   }
 * }
 *
 * const importer = new EligiusResourceImporter({choreographies: {ChartIntro}});
 * ```
 */
export interface IChoreography<TGsap = IGsapCore> {
  /**
   * Builds the animation.
   *
   * @param context - GSAP, the elements, the options and the action length
   * @returns the tween or timeline to show
   */
  build(context: IChoreographyContext<TGsap>): IGsapAnimation;
}

/**
 * A choreography class that can be registered under `choreographies` with a
 * resource importer. A new instance is constructed, without arguments, for
 * every animation that is built.
 *
 * Its prototype must have a `build` method (an inherited method counts, an
 * arrow-function class field does not), see {@link IChoreography}.
 */
export type TChoreographyClass = new () => IChoreography<any>;
