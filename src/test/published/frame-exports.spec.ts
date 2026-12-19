import * as main from 'eligius';
import * as runtime from 'eligius/runtime';
import {describe, expect, test} from 'vitest';

/**
 * Runs against the BUILT package (`npm run test:published`, which builds first).
 * Phase 1 of spec 008 (frame clock and action progress) makes these runtime
 * values public: hosts compute progress with `getActionProgress`, check custom
 * sources with `isFramePositionSource` and write frame-driven controllers by
 * extending `BaseController`. Both entries must export them, as the very same
 * objects.
 */

describe('frame clock exports', () => {
  test('given the built package, when importing eligius and eligius/runtime, then getActionProgress is a function in both', () => {
    expect(typeof main.getActionProgress).toBe('function');
    expect(typeof runtime.getActionProgress).toBe('function');
    expect(runtime.getActionProgress).toBe(main.getActionProgress);
  });

  test('given the built package, when importing eligius and eligius/runtime, then isFramePositionSource is a function in both', () => {
    expect(typeof main.isFramePositionSource).toBe('function');
    expect(typeof runtime.isFramePositionSource).toBe('function');
    expect(runtime.isFramePositionSource).toBe(main.isFramePositionSource);
  });

  test('given the built package, when importing eligius and eligius/runtime, then BaseController is a function in both', () => {
    expect(typeof main.BaseController).toBe('function');
    expect(typeof runtime.BaseController).toBe('function');
    expect(runtime.BaseController).toBe(main.BaseController);
  });

  test('given the built package, when getActionProgress is called, then it reports progress from the position alone', () => {
    expect(main.getActionProgress({start: 2, end: 6}, 4, 10)).toBe(0.5);
    expect(runtime.getActionProgress({start: 2, end: 4}, 4, 10)).toBe(1);
  });

  test('given the built package, when isFramePositionSource checks a source with and without getFramePosition, then only the clocked one passes', () => {
    const plain = {getPosition: () => 0};
    const clocked = {...plain, getFramePosition: () => 0};
    expect(
      main.isFramePositionSource(plain as unknown as main.IPositionSource)
    ).toBe(false);
    expect(
      runtime.isFramePositionSource(clocked as unknown as main.IPositionSource)
    ).toBe(true);
  });
});
