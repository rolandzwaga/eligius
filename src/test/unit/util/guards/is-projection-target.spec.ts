import {isProjectionTarget} from '@util/guards/is-projection-target.ts';
import {describe, expect, test} from 'vitest';

describe('isProjectionTarget', () => {
  test('given an object with setParameter, project and projectionVersion, when isProjectionTarget is called, then it returns true', () => {
    // given
    const target = {
      element: document.createElement('div'),
      projectionVersion: 0,
      setParameter: () => {},
      project: () => false,
    };

    // test + expect
    expect(isProjectionTarget(target)).toBe(true);
  });

  test('given a plain parameter target, when isProjectionTarget is called, then it returns false', () => {
    // given
    const target = {parameterNames: ['x'], setParameter: () => {}};

    // test + expect
    expect(isProjectionTarget(target)).toBe(false);
  });

  test.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['a string', 'globe'],
    [
      'an object whose projectionVersion is a string',
      {projectionVersion: '1', setParameter: () => {}, project: () => false},
    ],
    [
      'an object whose project is not a function',
      {projectionVersion: 1, setParameter: () => {}, project: true},
    ],
    [
      'an object without setParameter',
      {projectionVersion: 1, project: () => false},
    ],
  ])(
    'given %s, when isProjectionTarget is called, then it returns false',
    (_label, value) => {
      expect(isProjectionTarget(value)).toBe(false);
    }
  );
});
