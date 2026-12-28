import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';

/**
 * The placeholders of a position text, in a `format` as well as in a
 * translation:
 * - `position`, `duration`: minutes and seconds, `1:05` (`1:01:05` from an
 *   hour)
 * - `seconds`, `total`: the position and the duration in whole seconds, `65`
 * - `tenths`, `totalTenths`: the same with one decimal, `65.3`
 *
 * All are rounded down, so the position only shows the duration at the end.
 */
export interface ITimeValues extends Record<string, unknown> {
  position: string;
  duration: string;
  seconds: number;
  total: number;
  tenths: string;
  totalTenths: string;
}

const PLACEHOLDER_PATTERN = /\{\{(.*?)\}\}/g;

/**
 * @param position - The position in seconds
 * @param duration - The duration in seconds
 * @returns The values of the placeholders
 */
export function getTimeValues(position: number, duration: number): ITimeValues {
  return {
    position: toClock(position),
    duration: toClock(duration),
    seconds: floor(position, 1),
    total: floor(duration, 1),
    tenths: floor(position, 10).toFixed(1),
    totalTenths: floor(duration, 10).toFixed(1),
  };
}

/**
 * Fills the placeholders of a format.
 *
 * @param format - The text, for example `'{{position}} / {{duration}}'`
 * @param values - The values, see {@link getTimeValues}
 * @returns The text to show
 */
export function formatTime(format: string, values: ITimeValues): string {
  return format.replace(PLACEHOLDER_PATTERN, (_match, name: string) =>
    String(values[name.trim()])
  );
}

/**
 * Checks the placeholders of a format.
 *
 * @param format - The configured format
 * @param source - The controller name, for the message
 * @throws Error for an unknown placeholder, with a "did you mean" hint and the
 * known names
 */
export function assertTimeFormat(format: unknown, source: string): void {
  if (typeof format !== 'string') {
    throw new Error(
      `${source}: format must be a text such as '{{position}} / {{duration}}', got ${typeof format}`
    );
  }
  const known = Object.keys(getTimeValues(0, 0));
  for (const [, placeholder] of format.matchAll(PLACEHOLDER_PATTERN)) {
    const name = placeholder.trim();
    if (!known.includes(name)) {
      const suggestion = formatDidYouMean(findClosestNames(name, known));
      throw new Error(
        `${source}: unknown placeholder '{{${name}}}' in format '${format}'. ${
          suggestion ? `${suggestion} ` : ''
        }Known placeholders: ${known.join(', ')}`
      );
    }
  }
}

/** Rounds down to 1/`parts` second; 2.9999999 from a sum of steps is 3 */
function floor(value: number, parts: number): number {
  return Math.floor(value * parts + 1e-6) / parts;
}

function toClock(value: number): string {
  const all = floor(value, 1);
  const seconds = String(all % 60).padStart(2, '0');
  const minutes = Math.floor(all / 60) % 60;
  const hours = Math.floor(all / 3600);
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}
