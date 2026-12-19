import {BaseController} from '@controllers/base-controller.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {addControllerToElement} from '@operation/add-controller-to-element.ts';
import {detachControllersWithin} from '@operation/helper/detach-controllers-within.ts';
import {getElementControllers} from '@operation/helper/get-element-data.ts';
import type {TOperationData} from '@operation/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation, createDefaultScope} from '@util/apply-operation.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test, vi} from 'vitest';

function createMockElement() {
  const storedData: any[] = [];
  return {
    data: vi.fn((name: string, list?: any[]) => {
      if (list) {
        storedData.push(...list);
      }
      return storedData;
    }),
  };
}

function createMockController(returnPromise?: Promise<any>) {
  return {
    init: vi.fn(),
    attach: vi.fn().mockReturnValue(returnPromise),
    eventbus: undefined as any,
  };
}

describe('addControllerToElement', () => {
  test('should attach the controller without a promise result', () => {
    // given
    const mockController = createMockController();
    const operationData = {
      selectedElement: createMockElement(),
      controllerInstance: mockController,
    };
    const eventbus = {} as any;
    const services = createMockServices();

    // test
    const data = applyOperation(addControllerToElement, operationData, {
      currentIndex: -1,
      services,
      eventbus,
      operations: [],
    });

    // expect
    expect(data).toBe(operationData);
    expect(mockController.attach).toHaveBeenCalledWith(eventbus, services);
  });

  test('should attach the controller with a promise result', async () => {
    // given
    const promise = Promise.resolve();
    const mockController = createMockController(promise);

    const operationData = {
      selectedElement: createMockElement(),
      controllerInstance: mockController,
    };

    // test
    const data = await applyOperation(addControllerToElement, operationData);

    // expect
    expect(data).toBe(operationData);
    expect(mockController.attach).toHaveBeenCalled();
  });

  describe('registration on the element', () => {
    function createController(attach: () => any) {
      return {
        name: 'TestController',
        init: vi.fn(),
        attach: vi.fn(attach),
        detach: vi.fn(),
      };
    }

    beforeEach(() => {
      document.body.innerHTML = '<div id="target"></div>';
    });

    test('given a controller whose init throws, when addControllerToElement runs, then the controller is not registered on the element', () => {
      // given
      const controller = createController(() => undefined);
      controller.init.mockImplementation(() => {
        throw new Error('init failed');
      });

      // test & expect
      expect(() =>
        applyOperation(addControllerToElement, {
          selectedElement: $('#target'),
          controllerInstance: controller,
        })
      ).toThrow('init failed');
      expect(getElementControllers($('#target')) ?? []).toEqual([]);
    });

    test('given a controller whose attach throws, when addControllerToElement runs, then the controller is not registered and detaching the element does not detach it again', () => {
      // given
      const controller = createController(() => {
        throw new Error('attach failed');
      });

      // test
      expect(() =>
        applyOperation(addControllerToElement, {
          selectedElement: $('#target'),
          controllerInstance: controller,
        })
      ).toThrow('attach failed');

      // expect
      expect(getElementControllers($('#target')) ?? []).toEqual([]);
      expect(controller.detach).toHaveBeenCalledTimes(1);
      detachControllersWithin($('#target'), {} as any);
      expect(controller.detach).toHaveBeenCalledTimes(1);
    });

    test('given a controller whose attach throws, when addControllerToElement runs, then the controller is detached with the scope eventbus', () => {
      // given
      const controller = createController(() => {
        throw new Error('attach failed');
      });
      const scope = createDefaultScope();

      // test
      expect(() =>
        applyOperation(
          addControllerToElement,
          {selectedElement: $('#target'), controllerInstance: controller},
          scope
        )
      ).toThrow('attach failed');

      // expect
      expect(controller.detach).toHaveBeenCalledWith(scope.eventbus);
    });

    test('given a controller whose async attach rejects, when addControllerToElement runs, then it is detached once the promise rejects and not before', async () => {
      // given
      let rejectAttach: (error: Error) => void = () => {};
      const controller = createController(
        () =>
          new Promise((_resolve, reject) => {
            rejectAttach = reject;
          })
      );
      const scope = createDefaultScope();

      // test
      const result = applyOperation(
        addControllerToElement,
        {selectedElement: $('#target'), controllerInstance: controller},
        scope
      ) as unknown as Promise<unknown>;
      expect(controller.detach).not.toHaveBeenCalled();
      rejectAttach(new Error('attach failed'));

      // expect
      await expect(result).rejects.toThrow('attach failed');
      expect(controller.detach).toHaveBeenCalledTimes(1);
      expect(controller.detach).toHaveBeenCalledWith(scope.eventbus);
    });

    test('given a failed attach whose cleanup detach also throws, when addControllerToElement runs, then the attach error propagates and the detach error is logged', () => {
      // given
      const controller = createController(() => {
        throw new Error('attach failed');
      });
      controller.detach.mockImplementation(() => {
        throw new Error('detach failed');
      });
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      // test & expect
      expect(() =>
        applyOperation(addControllerToElement, {
          selectedElement: $('#target'),
          controllerInstance: controller,
        })
      ).toThrow('attach failed');
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(String(consoleError.mock.calls[0][0])).toContain('TestController');
    });

    test('given a BaseController that registers a listener and then fails in attach, when addControllerToElement runs, then the listener is removed', () => {
      // given
      const eventbus = new Eventbus();
      const handled = vi.fn();
      class FailingController extends BaseController<TOperationData> {
        name = 'FailingController';
        init(operationData: TOperationData): void {
          this.operationData = operationData;
        }
        attach(bus: IEventbus): void {
          this.beginAttach(bus);
          this.addListener(bus, 'timeline-time', handled);
          throw new Error('attach failed');
        }
      }
      const scope = {...createDefaultScope(), eventbus};

      // test
      expect(() =>
        applyOperation(
          addControllerToElement,
          {
            selectedElement: $('#target'),
            controllerInstance: new FailingController(),
          },
          scope
        )
      ).toThrow('attach failed');
      eventbus.broadcast('timeline-time', [1]);

      // expect
      expect(handled).not.toHaveBeenCalled();
    });

    test('given a controller whose async attach rejects, when addControllerToElement runs, then it is registered while pending and removed when the promise rejects', async () => {
      // given
      let rejectAttach: (error: Error) => void = () => {};
      const controller = createController(
        () =>
          new Promise((_resolve, reject) => {
            rejectAttach = reject;
          })
      );

      // test
      const result = applyOperation(addControllerToElement, {
        selectedElement: $('#target'),
        controllerInstance: controller,
      }) as unknown as Promise<unknown>;
      expect(getElementControllers($('#target'))).toEqual([controller]);
      rejectAttach(new Error('lottie-web missing'));

      // expect
      await expect(result).rejects.toThrow('lottie-web missing');
      expect(getElementControllers($('#target'))).toEqual([]);
    });

    test('given a controller whose async attach resolves, when addControllerToElement runs, then it stays registered', async () => {
      // given
      const controller = createController(() => Promise.resolve({}));

      // test
      await applyOperation(addControllerToElement, {
        selectedElement: $('#target'),
        controllerInstance: controller,
      });

      // expect
      expect(getElementControllers($('#target'))).toEqual([controller]);
    });

    test('given a controller whose sync attach succeeds, when addControllerToElement runs, then it is registered after init and attach', () => {
      // given
      const order: string[] = [];
      const selectedElement = $('#target');
      const controller = createController(() => {
        order.push(
          `attach:${(getElementControllers(selectedElement) ?? []).length}`
        );
      });
      controller.init.mockImplementation(() => {
        order.push('init');
      });

      // test
      applyOperation(addControllerToElement, {
        selectedElement,
        controllerInstance: controller,
      });

      // expect
      expect(order).toEqual(['init', 'attach:0']);
      expect(getElementControllers(selectedElement)).toEqual([controller]);
    });
  });
});
