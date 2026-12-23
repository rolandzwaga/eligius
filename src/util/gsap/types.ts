/**
 * Structural copies of the part of GSAP's API that Eligius uses. gsap is an
 * optional peer dependency, so nothing in Eligius names one of its own types.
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

/** The controls that a tween and a timeline share */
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

/** The `gsap` object */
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
