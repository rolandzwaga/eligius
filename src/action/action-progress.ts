import type {IStrictDuration} from '@/types.ts';

/**
 * Computes the normalised progress (0..1) of a timeline action's range at a timeline position.
 *
 * The result depends only on the position, so it is correct while scrubbing and after a
 * backward seek. Action ranges are half-open for dispatch, but the progress reaches exactly 1
 * at the end of the range and stays 1 after it.
 *
 * Rules:
 * - a `NaN` position gives 0;
 * - a position before `start` gives 0;
 * - a zero-length range (`end === start`) gives 1 from `start` on;
 * - an open range (`end < 0`) ends at `timelineDuration`, and gives 0 when `timelineDuration`
 *   is not finite or not greater than `start`;
 * - otherwise `(position - start) / (end - start)`, clamped to 0..1.
 *
 * @param range The start and end of the action, in seconds. A negative end means "until the end of the timeline".
 * @param position The timeline position, in seconds.
 * @param timelineDuration The duration of the timeline, in seconds. Only used for open ranges.
 * @returns The progress, between 0 and 1 inclusive.
 *
 * @example
 * ```ts
 * getActionProgress({start: 2, end: 4}, 3, 10); // 0.5
 * getActionProgress({start: 2, end: -1}, 6, 10); // 0.5, the range ends at 10
 * ```
 */
export function getActionProgress(
  range: IStrictDuration,
  position: number,
  timelineDuration: number
): number {
  const {start} = range;
  if (Number.isNaN(position) || position < start) {
    return 0;
  }

  let end = range.end;
  if (end < 0) {
    if (!Number.isFinite(timelineDuration) || timelineDuration <= start) {
      return 0;
    }
    end = timelineDuration;
  }

  if (end <= start) {
    return 1;
  }

  return Math.min((position - start) / (end - start), 1);
}
