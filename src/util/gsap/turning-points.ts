import type {IGsapAnimation} from './types.ts';

/**
 * Lists the turning points on the way from one time to another, in the order
 * in which they are passed: the moments at which a repeating animation
 * somewhere inside a timeline goes from one iteration to the next.
 *
 * @param from - A time of the timeline in seconds
 * @param to - A later or an earlier time
 * @returns The times, without `from` and `to`. Valid until the
 * next call
 */
export type TTurningPoints = (from: number, to: number) => readonly number[];

/** What GSAP animations have on top of {@link IGsapAnimation} */
interface IClockedAnimation {
  vars?: {yoyoEase?: unknown; easeReverse?: unknown};
  /** What a tween with a `stagger` or `keyframes` plays */
  timeline?: IClockedAnimation;
  getChildren?(
    nested: boolean,
    tweens: boolean,
    timelines: boolean
  ): IClockedAnimation[];
  startTime(): number;
  timeScale(): number;
  duration(): number;
  totalDuration(): number;
  repeat(): number;
  repeatDelay(): number;
  yoyo(): boolean;
}

/** An animation that has turning points itself, or contains one that has */
interface ITurningAnimation {
  /** Where it starts in its parent */
  start: number;
  /** Its own seconds for each second of its parent; negative when reversed */
  scale: number;
  /** The length of one iteration */
  duration: number;
  /** The length of one iteration and the delay after it */
  cycle: number;
  /** The length with all repeats */
  total: number;
  /** The number of iterations after the first one, possibly infinite */
  repeat: number;
  yoyo: boolean;
  /** Whether the beginning of an iteration counts */
  turns: boolean;
  children: ITurningAnimation[];
}

/** Seconds, a little more than what GSAP rounds times to */
const JUST_AFTER = 1e-6;

/**
 * Prepares {@link TTurningPoints} for an animation that is complete.
 *
 * When GSAP renders a tween with a stagger or keyframes past a point where it
 * turns, it does not visit that point. With `yoyo`, a jump from before the
 * tween to after it does not even start the parts, so what they end on is not
 * written. An animation with a `yoyoEase` picks its ease from the direction
 * it was last rendered in. So a jump shows what playback shows only when it
 * stops at the turning points on its way.
 *
 * Of an animation that repeats often only the last two turning points are
 * listed: a whole iteration writes everything the animation can write.
 *
 * @param animation - The timeline
 * @returns The function that lists the turning points
 */
export function createTurningPoints(animation: IGsapAnimation): TTurningPoints {
  const root = describeAnimation(animation as unknown as IClockedAnimation);
  const times: number[] = [];
  return (from, to) => {
    times.length = 0;
    if (root === undefined) {
      return times;
    }
    const low = Math.min(from, to);
    const high = Math.min(Math.max(from, to), root.total);
    if (high > low) {
      collect(root, low, high, 0, 1, to > from, times);
    }
    if (times.length === 0) {
      return times;
    }
    return times
      .filter(time => time > low && time < high)
      .sort((one, other) => (to > from ? one - other : other - one));
  };
}

function describeAnimation(
  animation: IClockedAnimation,
  scale = animation.timeScale()
): ITurningAnimation | undefined {
  const {timeline, vars} = animation;
  const duration = animation.duration();
  if (duration === 0 || scale === 0) {
    return undefined;
  }

  const children: ITurningAnimation[] = [];
  const add = (child: ITurningAnimation | undefined) => {
    if (child !== undefined) {
      children.push(child);
    }
  };
  if (timeline) {
    // The tween stretches it to its own duration
    add(describeAnimation(timeline, timeline.duration() / duration));
  }
  const nested = animation.getChildren?.(false, true, true);
  for (const child of nested ?? []) {
    add(describeAnimation(child));
  }

  const repeat = animation.repeat();
  const turns =
    repeat !== 0 &&
    Boolean(timeline || nested || vars?.yoyoEase || vars?.easeReverse);
  if (!turns && children.length === 0) {
    return undefined;
  }
  return {
    start: animation.startTime(),
    scale,
    duration,
    cycle: duration + animation.repeatDelay(),
    total: animation.totalDuration(),
    repeat: repeat < 0 ? Number.POSITIVE_INFINITY : repeat,
    yoyo: animation.yoyo(),
    turns,
    children,
  };
}

/**
 * Adds the turning points of an animation between two of its own times.
 *
 * @param offset - The time of the whole timeline at time 0 of the animation
 * @param rate - The seconds of the whole timeline for each second of the
 * animation; negative when it goes back
 * @param ascending - Whether the time of the whole timeline goes up
 */
function collect(
  {cycle, duration, repeat, yoyo, turns, children}: ITurningAnimation,
  low: number,
  high: number,
  offset: number,
  rate: number,
  ascending: boolean,
  times: number[]
): void {
  let first = Math.min(Math.floor(low / cycle), repeat);
  let last = Math.min(Math.floor(high / cycle), repeat);
  if (rate > 0 === ascending) {
    first = Math.max(first, last - 1);
  } else {
    last = Math.min(last, first + 1);
  }

  if (turns) {
    const add = (time: number) => {
      if (time >= low && time <= high) {
        times.push(offset + rate * time);
      }
    };
    const end = Math.min(last + 1, repeat);
    for (let turn = Math.max(first, 1); turn <= end; turn++) {
      add(turn * cycle);
      if (!yoyo) {
        // It jumps back to its start, and the turn itself shows the end
        add(turn * cycle + JUST_AFTER);
      }
    }
  }

  for (let iteration = first; iteration <= last; iteration++) {
    const begin = iteration * cycle;
    const backwards = yoyo && iteration % 2 === 1;
    const near = clamp(low - begin, duration);
    const far = clamp(high - begin, duration);
    // The time of the whole timeline at time 0 of what the iteration plays
    const zero = offset + rate * (backwards ? begin + duration : begin);
    const direction = backwards ? -rate : rate;
    for (const child of children) {
      const {start, scale, total} = child;
      const base = scale < 0 ? total : 0;
      const one = base + ((backwards ? duration - near : near) - start) * scale;
      const other = base + ((backwards ? duration - far : far) - start) * scale;
      const childLow = clamp(Math.min(one, other), total);
      const childHigh = clamp(Math.max(one, other), total);
      if (childHigh > childLow) {
        collect(
          child,
          childLow,
          childHigh,
          zero + direction * (start - base / scale),
          direction / scale,
          ascending,
          times
        );
      }
    }
  }
}

function clamp(time: number, length: number): number {
  return Math.min(Math.max(time, 0), length);
}
