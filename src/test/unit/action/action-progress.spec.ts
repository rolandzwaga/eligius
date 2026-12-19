import {getActionProgress} from '@action/action-progress.ts';
import {describe, expect, test} from 'vitest';

describe('getActionProgress', () => {
  const range = {start: 2, end: 4};

  test('given range [2,4], when position is 3, then progress is 0.5', () => {
    expect(getActionProgress(range, 3, 10)).toBe(0.5);
  });

  test('given range [2,4], when position is 1, then progress is 0', () => {
    expect(getActionProgress(range, 1, 10)).toBe(0);
  });

  test('given range [2,4], when position is 2, then progress is 0', () => {
    expect(getActionProgress(range, 2, 10)).toBe(0);
  });

  test('given range [2,4], when position is 4, then progress is 1', () => {
    expect(getActionProgress(range, 4, 10)).toBe(1);
  });

  test('given range [2,4], when position is 10, then progress is 1', () => {
    expect(getActionProgress(range, 10, 10)).toBe(1);
  });

  test('given zero-length range [2,2], when position is 1.99, then progress is 0', () => {
    expect(getActionProgress({start: 2, end: 2}, 1.99, 10)).toBe(0);
  });

  test('given zero-length range [2,2], when position is 2, then progress is 1', () => {
    expect(getActionProgress({start: 2, end: 2}, 2, 10)).toBe(1);
  });

  test('given zero-length range [2,2], when position is 3, then progress is 1', () => {
    expect(getActionProgress({start: 2, end: 2}, 3, 10)).toBe(1);
  });

  test('given open range [2,-1] and timeline duration 10, when position is 6, then progress is 0.5', () => {
    expect(getActionProgress({start: 2, end: -1}, 6, 10)).toBe(0.5);
  });

  test('given open range [2,-1] and timeline duration 10, when position is 10, then progress is 1', () => {
    expect(getActionProgress({start: 2, end: -1}, 10, 10)).toBe(1);
  });

  test('given open range [2,-1] and timeline duration Infinity, when position is 6, then progress is 0', () => {
    expect(getActionProgress({start: 2, end: -1}, 6, Infinity)).toBe(0);
  });

  test('given open range [2,-1] and timeline duration NaN, when position is 6, then progress is 0', () => {
    expect(getActionProgress({start: 2, end: -1}, 6, Number.NaN)).toBe(0);
  });

  test('given open range [2,-1] and timeline duration 2, when position is 6, then progress is 0', () => {
    expect(getActionProgress({start: 2, end: -1}, 6, 2)).toBe(0);
  });

  test('given range [2,4], when position is NaN, then progress is 0', () => {
    expect(getActionProgress(range, Number.NaN, 10)).toBe(0);
  });

  test('given zero-length range [2,2], when position is NaN, then progress is 0', () => {
    expect(getActionProgress({start: 2, end: 2}, Number.NaN, 10)).toBe(0);
  });
});
