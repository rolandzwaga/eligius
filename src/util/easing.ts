/**
 * The names of the built-in easing functions in {@link easings}.
 *
 * The `In` variants start slowly, the `Out` variants end slowly and the
 * `InOut` variants do both. `Quad`, `Cubic`, `Sine` and `Expo` name the curve.
 */
export type TEasingName =
  | 'linear'
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutQuad'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeInSine'
  | 'easeOutSine'
  | 'easeInOutSine'
  | 'easeInExpo'
  | 'easeOutExpo'
  | 'easeInOutExpo';

const HALF_PI = Math.PI / 2;

/**
 * The built-in easing functions, by name.
 *
 * Each function maps a normalised progress `t` (0..1) to an eased progress.
 * Every function returns exactly 0 for `t = 0` and exactly 1 for `t = 1`, and
 * is non-decreasing in between, so an eased ramp starts and ends on its `from`
 * and `to` values. Values of `t` outside 0..1 are not clamped. The table is
 * frozen.
 *
 * @example
 * ```ts
 * easings.easeInQuad(0.5); // 0.25
 * easings.easeInOutCubic(0.5); // 0.5
 * ```
 */
export const easings: Readonly<Record<TEasingName, (t: number) => number>> =
  Object.freeze({
    linear: (t: number) => t,
    easeInQuad: (t: number) => t * t,
    easeOutQuad: (t: number) => 1 - (1 - t) * (1 - t),
    easeInOutQuad: (t: number) =>
      t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2,
    easeInCubic: (t: number) => t * t * t,
    easeOutCubic: (t: number) => 1 - (1 - t) ** 3,
    easeInOutCubic: (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2,
    // 1 - cos(t * PI / 2), written with sin because cos(PI / 2) is not
    // exactly 0 in floating point and would give 0.9999999999999999 at t = 1.
    easeInSine: (t: number) => 1 - Math.sin((1 - t) * HALF_PI),
    easeOutSine: (t: number) => Math.sin(t * HALF_PI),
    easeInOutSine: (t: number) => (1 - Math.cos(Math.PI * t)) / 2,
    easeInExpo: (t: number) => (t === 0 ? 0 : 2 ** (10 * t - 10)),
    easeOutExpo: (t: number) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
    easeInOutExpo: (t: number) => {
      if (t === 0 || t === 1) {
        return t;
      }
      return t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2;
    },
  });

/**
 * Interpolates linearly between two numbers, or element by element between two
 * number arrays of the same length.
 *
 * The result is exactly `from` at `t = 0` and exactly `to` at `t = 1`. Values
 * of `t` outside 0..1 extrapolate. Apply an easing to `t` first for an eased
 * ramp: `interpolateValue(from, to, easings.easeInQuad(t))`.
 *
 * For arrays the values are written into `out` when it is given (its length is
 * set to the length of `from`), so a caller that interpolates every frame can
 * reuse one buffer and allocate nothing. Without `out` a new array is returned.
 * `out` is ignored for numbers. `from` and `to` are never modified.
 *
 * @param from The value at `t = 0`.
 * @param to The value at `t = 1`.
 * @param t The interpolation factor, normally 0..1.
 * @param out Optional array that receives the result for array values.
 * @returns The interpolated number, or the array holding the interpolated values (`out` when given).
 * @throws When one of `from` and `to` is a number and the other an array, or when the arrays differ in length.
 *
 * @example
 * ```ts
 * interpolateValue(0, 10, 0.25); // 2.5
 * const buffer: number[] = [];
 * interpolateValue([0, 0], [2, 4], 0.5, buffer); // buffer is [1, 2]
 * ```
 */
export function interpolateValue(
  from: number | readonly number[],
  to: number | readonly number[],
  t: number,
  out?: number[]
): number | number[] {
  if (typeof from === 'number' && typeof to === 'number') {
    return lerp(from, to, t);
  }

  if (typeof from === 'number' || typeof to === 'number') {
    throw new Error(
      'interpolateValue: from and to must both be numbers or both be arrays'
    );
  }

  const length = from.length;
  if (to.length !== length) {
    throw new Error('interpolateValue: from and to must have the same length');
  }

  const result = out ?? [];
  result.length = length;
  for (let i = 0; i < length; i++) {
    result[i] = lerp(from[i], to[i], t);
  }
  return result;
}

/**
 * Exact at both ends: `(1 - 0) * a + 0 * b` is `a` and `0 * a + 1 * b` is `b`,
 * which `a + (b - a) * t` does not guarantee for `t = 1`.
 */
function lerp(a: number, b: number, t: number): number {
  return (1 - t) * a + t * b;
}
