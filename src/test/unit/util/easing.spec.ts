import {easings, interpolateValue, type TEasingName} from '@util/easing.ts';
import {describe, expect, test} from 'vitest';

const easingNames: TEasingName[] = [
  'linear',
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInSine',
  'easeOutSine',
  'easeInOutSine',
  'easeInExpo',
  'easeOutExpo',
  'easeInOutExpo',
];

describe('easings', () => {
  test('given the easings table, when its keys are listed, then it has exactly the documented names', () => {
    expect(Object.keys(easings).sort()).toEqual([...easingNames].sort());
  });

  test.each(easingNames)(
    'given %s, when evaluated at 0 and 1, then it returns 0 and 1',
    name => {
      expect(easings[name](0)).toBe(0);
      expect(easings[name](1)).toBe(1);
    }
  );

  test.each(easingNames)(
    'given %s, when evaluated between 0 and 1, then it is non-decreasing and stays within 0..1',
    name => {
      let previous = 0;
      for (let i = 1; i <= 100; i++) {
        const value = easings[name](i / 100);
        expect(value).toBeGreaterThanOrEqual(previous);
        expect(value).toBeLessThanOrEqual(1);
        previous = value;
      }
    }
  );

  test('given easeInOutCubic, when evaluated at 0.5, then it returns 0.5', () => {
    expect(easings.easeInOutCubic(0.5)).toBe(0.5);
  });

  test('given easeInQuad, when evaluated at 0.5, then it returns 0.25', () => {
    expect(easings.easeInQuad(0.5)).toBe(0.25);
  });

  test('given easeOutQuad, when evaluated at 0.5, then it returns 0.75', () => {
    expect(easings.easeOutQuad(0.5)).toBe(0.75);
  });

  test('given linear, when evaluated at 0.3, then it returns 0.3', () => {
    expect(easings.linear(0.3)).toBe(0.3);
  });

  test('given the easings table, when a property is assigned, then it throws because the table is frozen', () => {
    expect(() => {
      (easings as Record<string, (t: number) => number>).linear = t => t * 2;
    }).toThrow();
  });
});

describe('interpolateValue', () => {
  test('given numbers 2 and 6, when t is 0.25, then it returns 3', () => {
    expect(interpolateValue(2, 6, 0.25)).toBe(3);
  });

  test('given numbers 0.1 and 0.3, when t is 0 and 1, then it returns from and to exactly', () => {
    expect(interpolateValue(0.1, 0.3, 0)).toBe(0.1);
    expect(interpolateValue(0.1, 0.3, 1)).toBe(0.3);
  });

  test('given from [0,0], to [2,4], t 0.5 and an out array, then out is [1,2] and the same array is returned', () => {
    const out: number[] = [];

    const result = interpolateValue([0, 0], [2, 4], 0.5, out);

    expect(out).toEqual([1, 2]);
    expect(result).toBe(out);
  });

  test('given arrays and no out array, when interpolated, then it returns a new array and leaves from and to unchanged', () => {
    const from = [0, 10];
    const to = [10, 20];

    const result = interpolateValue(from, to, 0.5);

    expect(result).toEqual([5, 15]);
    expect(result).not.toBe(from);
    expect(result).not.toBe(to);
    expect(from).toEqual([0, 10]);
    expect(to).toEqual([10, 20]);
  });

  test('given an out array longer than the inputs, when interpolated, then out is truncated to the input length', () => {
    const out = [9, 9, 9, 9];

    interpolateValue([0, 0], [2, 4], 1, out);

    expect(out).toEqual([2, 4]);
  });

  test('given arrays of different length, then it throws naming interpolateValue', () => {
    expect(() => interpolateValue([0, 0], [1, 2, 3], 0.5)).toThrow(
      'interpolateValue: from and to must have the same length'
    );
  });

  test('given a number and an array, then it throws naming interpolateValue', () => {
    expect(() => interpolateValue(0, [1, 2], 0.5)).toThrow(
      'interpolateValue: from and to must both be numbers or both be arrays'
    );
  });
});
