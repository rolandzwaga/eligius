import {animate} from '@operation/animate.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation, createDefaultScope} from '@util/apply-operation.ts';
import $ from 'jquery';
import {describe, expect, test, vi} from 'vitest';

function createMockElement() {
  return {
    animate: vi.fn(
      (
        _properties: any,
        _duration: number,
        easing: string | (() => void),
        callback?: () => void
      ) => {
        // Invoke callback immediately to simulate animation completion
        if (typeof easing === 'function') {
          easing();
        } else if (typeof callback === 'function') {
          callback();
        }
      }
    ),
  };
}

describe('animate', () => {
  test('should animate with easing when defined', async () => {
    // given
    const mockElement = createMockElement();

    const operationData = {
      animationEasing: 'slow',
      selectedElement: mockElement as any as JQuery,
      animationProperties: {},
      animationDuration: 5,
    };

    // test
    const data = await applyOperation(animate, operationData);

    // expect
    expect(data.selectedElement).toBe(operationData.selectedElement);
    expect(mockElement.animate).toHaveBeenCalledWith(
      {},
      5,
      'slow',
      expect.any(Function)
    );
  });

  test('should animate without easing when not defined', async () => {
    // given
    const mockElement = createMockElement();

    const operationData = {
      selectedElement: mockElement as any as JQuery,
      animationProperties: {},
      animationDuration: 5,
    };

    // test
    const data = await applyOperation(animate, operationData);

    // expect
    expect(data.selectedElement).toBe(operationData.selectedElement);
    expect(mockElement.animate).toHaveBeenCalledWith(
      {},
      5,
      expect.any(Function)
    );
  });

  test('should remove animationEasing, animationProperties and animationDuration from operation data', async () => {
    // given
    const mockElement = createMockElement();

    const operationData = {
      selectedElement: mockElement as any as JQuery,
      animationProperties: {},
      animationDuration: 5,
    };

    // test
    await applyOperation(animate, operationData);

    // expect
    expect('animationEasing' in operationData).toBe(false);
    expect('animationProperties' in operationData).toBe(false);
    expect('animationDuration' in operationData).toBe(false);
  });

  test('given selectedElement is an empty jQuery set, when animate operation is applied, then the returned promise resolves with the operation data', async () => {
    // given
    const selectedElement = $('#does-not-exist');
    const operationData = {
      selectedElement,
      animationProperties: {opacity: 0},
      animationDuration: 10,
    };

    // test
    const result = await Promise.race([
      applyOperation(animate, operationData),
      new Promise(resolve => setTimeout(() => resolve('timeout'), 100)),
    ]);

    // expect
    expect(result).not.toBe('timeout');
    expect((result as any).selectedElement).toBe(selectedElement);
  });

  describe('given a visitor who asked for reduced motion', () => {
    const apply = (reducedMotion: boolean, box: JQuery) =>
      applyOperation(
        animate,
        {
          selectedElement: box,
          animationProperties: {width: 300},
          animationDuration: 60_000,
        },
        {
          ...createDefaultScope(),
          services: createMockServices({reducedMotion}),
        }
      );

    test('when run, then the end state is there at once and the operation resolves', async () => {
      const box = $('<div style="width: 10px"></div>');

      await apply(true, box);

      expect(box[0].style.width).toBe('300px');
    });

    test('given full motion, when run, then the element is still on its way', () => {
      const box = $('<div style="width: 10px"></div>');

      void apply(false, box);

      expect(box[0].style.width).not.toBe('300px');
      box.stop();
    });
  });
});
