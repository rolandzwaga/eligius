import {toDate} from '@operation/helper/to-date.ts';
import {describe, expect, test} from 'vitest';

describe('toDate', () => {
  test.each([
    ['2024-01-05', new Date(2024, 0, 5)],
    ['2024-03', new Date(2024, 2, 1)],
    ['2024', new Date(2024, 0, 1)],
    ['2024-01-05T10:00', new Date(2024, 0, 5, 10)],
    ['2024-01-05T10:00Z', new Date(Date.UTC(2024, 0, 5, 10))],
  ])('%s without a time zone is local', (text, expected) => {
    expect(toDate(text)).toEqual(expected);
  });

  test('a date without a time equals its local midnight', () => {
    expect(toDate('2024-01-05')).toEqual(toDate('2024-01-05T00:00'));
  });
});
