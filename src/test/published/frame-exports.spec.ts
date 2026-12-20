import * as main from 'eligius';
import * as runtime from 'eligius/runtime';
import {describe, expect, test} from 'vitest';

/**
 * Runs against the BUILT package (`npm run test:published`, which builds first).
 * Phase 1 of spec 008 (frame clock and action progress) makes these runtime
 * values public: hosts compute progress with `getActionProgress`, check custom
 * sources with `isFramePositionSource` and write frame-driven controllers by
 * extending `BaseController`. Phase 2 adds the easing helpers, phase 3 the
 * built-in canvas controllers and the `renderers` registration kind. Both
 * entries must export them, as the very same objects.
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

describe('frame parameter exports', () => {
  test('given the built package, then easings and interpolateValue are present in both entries', () => {
    expect(typeof main.easings).toBe('object');
    expect(runtime.easings).toBe(main.easings);
    expect(Object.isFrozen(main.easings)).toBe(true);
    expect(main.easings.linear(0.25)).toBe(0.25);
    expect(main.easings.easeInOutCubic(1)).toBe(1);

    expect(typeof main.interpolateValue).toBe('function');
    expect(runtime.interpolateValue).toBe(main.interpolateValue);
    expect(main.interpolateValue(0, 10, 0.5)).toBe(5);
    expect(runtime.interpolateValue([0, 2], [10, 4], 0.5)).toEqual([5, 3]);
  });
});

describe('canvas rendering exports', () => {
  test('given the built package, when importing eligius and eligius/runtime, then CanvasController and PinnedLabelController are the same classes in both, and both have configurationKeys', () => {
    expect(typeof main.CanvasController).toBe('function');
    expect(runtime.CanvasController).toBe(main.CanvasController);
    expect(typeof main.PinnedLabelController).toBe('function');
    expect(runtime.PinnedLabelController).toBe(main.PinnedLabelController);

    expect(main.CanvasController.configurationKeys).toEqual([
      'renderer',
      'target',
      'rendererOptions',
      'maxPixelRatio',
      'renderWhenHidden',
    ]);
    expect(main.PinnedLabelController.configurationKeys).toEqual([
      'target',
      'anchor',
      'translationKey',
    ]);
    expect(new main.CanvasController()).toBeInstanceOf(main.BaseController);
    expect(new runtime.PinnedLabelController()).toBeInstanceOf(
      runtime.BaseController
    );
  });

  test('given createImporter from eligius/runtime with renderers {Globe}, then getRendererNames() is [Globe] and import(Globe) returns the class', () => {
    class Globe implements runtime.IRenderer {
      setup(): void {}
      render(): void {}
      dispose(): void {}
    }

    const importer = runtime.createImporter({renderers: {Globe}});

    expect(importer.getRendererNames?.()).toEqual(['Globe']);
    expect(importer.getControllerNames()).toEqual([]);
    expect(importer.import('Globe')).toEqual({Globe});
    expect(importer.import('Globe').Globe).toBe(Globe);
  });
});
