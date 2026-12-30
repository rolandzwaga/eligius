/**
 * How long after its start a step has to be rendered to count as started. At
 * its very start GSAP shows the same as before it, so without this a paused
 * engine on that position would show the element before its entrance.
 */
export const CALM_OFFSET_S = 0.001;

/** An animation as GSAP keeps it; the eases are not in its declarations */
interface IEasedAnimation {
  /** The ease, read when the animation is initialised */
  _ease?: TEase;
  /** The ease of the way back, for `yoyoEase` and `easeReverse` */
  _rEase?: TEase;
}

type TEase = (progress: number) => number;

/** Vars that say how an animation runs, not what it changes */
const SETTING_KEYS: ReadonlySet<string> = new Set([
  'callbackScope',
  'data',
  'defaults',
  'delay',
  'duration',
  'ease',
  'easeEach',
  'easeReverse',
  'id',
  'immediateRender',
  'inherit',
  'keyframes',
  'lazy',
  'overwrite',
  'parent',
  'paused',
  'repeat',
  'repeatDelay',
  'repeatRefresh',
  'reversed',
  'runBackwards',
  'stagger',
  'startAt',
  'stringFilter',
  'yoyo',
  'yoyoEase',
]);

/** What fades or changes colour, and nothing else */
const CALM_KEY_PATTERN =
  /^(?:opacity|alpha|autoAlpha|visibility|fill|stroke|color|[a-z]\w*Color)$/;

/**
 * Tells whether vars move, resize, turn or redraw something. A name this does
 * not know counts as motion.
 *
 * @param vars - The vars of one GSAP tween
 */
export function hasMotion(vars: Readonly<Record<string, unknown>>): boolean {
  return Object.keys(vars).some(
    key => !SETTING_KEYS.has(key) && !/^on[A-Z]/.test(key) && !isCalmKey(key)
  );
}

function isCalmKey(key: string): boolean {
  return CALM_KEY_PATTERN.test(key);
}

/**
 * Lets an animation jump instead of move while `isReduced` says so: as soon as
 * it has started it shows its end. Its delay, its length and its repeats stay
 * as they are, so what follows it starts at the same time.
 *
 * @param animation - A GSAP tween that has rendered already: GSAP reads the
 * ease from the vars at the first render
 * @param isReduced - Asked at every render
 */
export function calmAnimation(
  animation: object,
  isReduced: () => boolean
): void {
  const eased = animation as IEasedAnimation;
  const {_ease: ease, _rEase: reverseEase} = eased;
  if (typeof ease === 'function') {
    eased._ease = progress =>
      isReduced() ? Number(progress > 0) : ease(progress);
  }
  if (typeof reverseEase === 'function') {
    // GSAP measures the way back from where it turned: 1 is the start
    eased._rEase = progress =>
      isReduced() ? Number(progress >= 1) : reverseEase(progress);
  }
}
