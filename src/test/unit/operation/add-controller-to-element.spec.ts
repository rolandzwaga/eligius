import {Action} from '@action/action.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import {BaseController} from '@controllers/base-controller.ts';
import {CanvasController} from '@controllers/canvas-controller.ts';
import {LabelController} from '@controllers/label-controller.ts';
import {LottieController} from '@controllers/lottie-controller.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {addControllerToElement} from '@operation/add-controller-to-element.ts';
import {getControllerInstance} from '@operation/get-controller-instance.ts';
import {detachControllersWithin} from '@operation/helper/detach-controllers-within.ts';
import {getElementControllers} from '@operation/helper/get-element-data.ts';
import {loadJson} from '@operation/load-json.ts';
import type {TOperation, TOperationData} from '@operation/types.ts';
import {
  createRecordingRendererClass,
  installFakeContexts,
} from '@test/fixtures/canvas-factory.ts';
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

    test('given a CanvasController whose renderer setup rejects, when the operation runs, then it rejects with the setup error, dispose ran once, the controller is not registered, no canvas remains and the CanvasController keys are still in the data', async () => {
      // given
      installFakeContexts();
      const setupError = new Error('shader did not compile');
      const Globe = createRecordingRendererClass();
      Globe.prototype.setup = function () {
        return Promise.reject(setupError);
      };
      const services = createMockServices({imports: {Globe}});
      const selectedElement = $('#target');
      const controller = new CanvasController();
      const operationData = {
        selectedElement,
        controllerInstance: controller,
        renderer: 'Globe',
        target: 'globe',
        rendererOptions: {a: 1},
        maxPixelRatio: 1,
        renderWhenHidden: true,
      };

      // test
      const result = applyOperation(addControllerToElement, operationData, {
        ...createDefaultScope(),
        // a real eventbus: the controller listens to timeline-resize where
        // jsdom has no ResizeObserver
        eventbus: new Eventbus(),
        services,
      }) as unknown as Promise<unknown>;

      // expect
      await expect(result).rejects.toBe(setupError);
      expect(Globe.instances).toHaveLength(1);
      expect(Globe.instances[0].spies.dispose).toHaveBeenCalledTimes(1);
      expect(getElementControllers(selectedElement) ?? []).toEqual([]);
      expect(selectedElement[0].querySelector('canvas')).toBeNull();
      expect(operationData).toEqual(
        expect.objectContaining({
          renderer: 'Globe',
          target: 'globe',
          rendererOptions: {a: 1},
          maxPixelRatio: 1,
          renderWhenHidden: true,
        })
      );
    });
  });

  describe('configuration keys', () => {
    class KeyedController {
      static readonly configurationKeys = ['a', 'b'] as const;
      name = 'KeyedController';
      init = vi.fn();
      attach = vi.fn((): Promise<void> | void => undefined);
      detach = vi.fn();
    }

    class UnkeyedController {
      name = 'UnkeyedController';
      init = vi.fn();
      attach = vi.fn();
      detach = vi.fn();
    }

    beforeEach(() => {
      document.body.innerHTML = '<div id="target"></div>';
    });

    test('given a controller class with configurationKeys a and b, when the operation succeeds, then a and b are erased and every other key stays', () => {
      // given
      const controller = new KeyedController();
      const selectedElement = $('#target');
      const operationData = {
        selectedElement,
        controllerInstance: controller,
        a: 1,
        b: 2,
        c: 3,
      };

      // test
      const data = applyOperation(
        addControllerToElement,
        operationData
      ) as Record<string, unknown>;

      // expect
      expect(data.c).toBe(3);
      expect(data.selectedElement).toBe(selectedElement);
      expect(data.controllerInstance).toBe(controller);
      expect('a' in data).toBe(false);
      expect('b' in data).toBe(false);
    });

    test('given a keyed controller whose attach returns a pending promise, when the operation runs, then a and b stay until the promise resolves and are gone afterwards', async () => {
      // given
      let resolveAttach: () => void = () => {};
      const controller = new KeyedController();
      controller.attach.mockImplementation(
        () =>
          new Promise<void>(resolve => {
            resolveAttach = resolve;
          })
      );
      const operationData: Record<string, unknown> = {
        selectedElement: $('#target'),
        controllerInstance: controller,
        a: 1,
        b: 2,
        c: 3,
      };

      // test
      const result = applyOperation(
        addControllerToElement,
        operationData as any
      ) as unknown as Promise<Record<string, unknown>>;
      expect(operationData.a).toBe(1);
      expect(operationData.b).toBe(2);
      resolveAttach();
      const data = await result;

      // expect
      expect('a' in data).toBe(false);
      expect('b' in data).toBe(false);
      expect(data.c).toBe(3);
    });

    test('given a controller class without configurationKeys, when the operation succeeds, then every key stays', () => {
      // given
      const operationData = {
        selectedElement: $('#target'),
        controllerInstance: new UnkeyedController(),
        a: 1,
        b: 2,
        c: 3,
      };

      // test
      const data = applyOperation(
        addControllerToElement,
        operationData
      ) as Record<string, unknown>;

      // expect
      expect(data).toEqual(expect.objectContaining({a: 1, b: 2, c: 3}));
    });

    test('given a keyed controller whose attach throws, when the operation runs, then it throws and a and b are still in the data', () => {
      // given
      const controller = new KeyedController();
      controller.attach.mockImplementation(() => {
        throw new Error('attach failed');
      });
      const operationData: Record<string, unknown> = {
        selectedElement: $('#target'),
        controllerInstance: controller,
        a: 1,
        b: 2,
      };

      // test & expect
      expect(() =>
        applyOperation(addControllerToElement, operationData as any)
      ).toThrow('attach failed');
      expect(operationData.a).toBe(1);
      expect(operationData.b).toBe(2);
    });

    test('given two LabelControllers run in sequence on one accumulating data object, the first with attributeName title and the second without, when both attach, then the second has no attributeName and writes its text as HTML', () => {
      // given
      document.body.innerHTML = '<div id="first"></div><div id="second"></div>';
      const eventbus = new Eventbus();
      eventbus.onRequest('request-translation', (key: string) => `text ${key}`);
      const scope = {...createDefaultScope(), eventbus};
      const first = new LabelController();
      const second = new LabelController();
      const operationData: Record<string, unknown> = {};

      // test
      Object.assign(operationData, {
        selectedElement: $('#first'),
        controllerInstance: first,
        translationKey: 'one',
        attributeName: 'title',
      });
      applyOperation(addControllerToElement, operationData as any, scope);
      Object.assign(operationData, {
        selectedElement: $('#second'),
        controllerInstance: second,
        translationKey: 'two',
      });
      applyOperation(addControllerToElement, operationData as any, scope);

      // expect
      expect(first.operationData?.attributeName).toBe('title');
      expect($('#first').attr('title')).toBe('text one');
      expect(second.operationData?.attributeName).toBeUndefined();
      expect($('#second').html()).toBe('text two');
      expect($('#second').attr('title')).toBeUndefined();
    });

    test("given two LottieControllers run in sequence on one accumulating data object, the first with target 'intro' and the second without, when both attach, then only 'intro' is registered and the second attach does not throw", async () => {
      // given
      document.body.innerHTML = '<div id="first"></div><div id="second"></div>';
      const services = createMockServices();
      const register = vi.spyOn(services.getParameterRegistry(), 'register');
      const scope = {...createDefaultScope(), services};
      const first = new LottieController();
      const second = new LottieController();
      const operationData: Record<string, unknown> = {};

      // test
      Object.assign(operationData, {
        selectedElement: $('#first'),
        controllerInstance: first,
        animationData: {layers: []},
        target: 'intro',
      });
      await applyOperation(addControllerToElement, operationData as any, scope);
      Object.assign(operationData, {
        selectedElement: $('#second'),
        controllerInstance: second,
        animationData: {layers: []},
      });
      const secondAttach = applyOperation(
        addControllerToElement,
        operationData as any,
        scope
      );

      // expect
      await expect(secondAttach).resolves.toBeDefined();
      expect(register).toHaveBeenCalledTimes(1);
      expect(register).toHaveBeenCalledWith('intro', expect.anything());
      expect(second.operationData?.target).toBeUndefined();
    });

    describe('in an action', () => {
      const loadedJson = {entries: ['one', 'two']};
      const configuredJson = {entries: ['configured']};

      /**
       * Test-local controllers that declare `json` as a configuration key, so
       * the erase rules of addControllerToElement are tested without a
       * built-in controller that reads json.
       */
      class FirstJsonController {
        static readonly configurationKeys = ['json'] as const;
        name = 'FirstJsonController';
        json: unknown;
        init(operationData: TOperationData) {
          this.json = operationData.json;
        }
        attach() {}
        detach() {}
      }

      class SecondJsonController {
        static readonly configurationKeys = ['json'] as const;
        name = 'SecondJsonController';
        json: unknown;
        init(operationData: TOperationData) {
          this.json = operationData.json;
        }
        attach() {}
        detach() {}
      }

      function operation(
        systemName: string,
        instance: TOperation<any>,
        operationData: TOperationData = {}
      ): IResolvedOperation {
        return {id: systemName, systemName, operationData, instance};
      }

      const selectMenu: TOperation<TOperationData> = operationData => {
        operationData.selectedElement = $('#menu');
        return operationData;
      };

      let controllers: Array<FirstJsonController | SecondJsonController>;
      let eventbus: Eventbus;

      beforeEach(() => {
        document.body.innerHTML = '<div id="menu"></div>';
        controllers = [];
        eventbus = new Eventbus();
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => ({
            ok: true,
            json: async () => structuredClone(loadedJson),
          }))
        );
      });

      function createServices() {
        const services = createMockServices({
          imports: {FirstJsonController, SecondJsonController},
        });
        const create = services.createInstance.getMockImplementation();
        services.createInstance.mockImplementation((name: string) => {
          const instance = create?.(name) as
            | FirstJsonController
            | SecondJsonController;
          controllers.push(instance);
          return instance;
        });
        return services;
      }

      test('given loadJson followed by two controllers with configurationKeys json, when both attach, then the loaded json reaches both and stays in the data', async () => {
        // given
        const action = new Action(
          'init',
          [
            operation('loadJson', loadJson, {url: '/data.json'}),
            operation('selectMenu', selectMenu),
            operation('getControllerInstance', getControllerInstance, {
              systemName: 'FirstJsonController',
            }),
            operation('addControllerToElement', addControllerToElement),
            operation('getControllerInstance', getControllerInstance, {
              systemName: 'SecondJsonController',
            }),
            operation('addControllerToElement', addControllerToElement),
          ],
          eventbus,
          createServices()
        );

        // test
        const data = await action.start();

        // expect
        const [first, second] = controllers;
        expect(first).toBeInstanceOf(FirstJsonController);
        expect(second).toBeInstanceOf(SecondJsonController);
        expect(first?.json).toEqual(loadedJson);
        expect(second?.json).toEqual(loadedJson);
        expect(data.json).toEqual(loadedJson);
      });

      test('given json configured on the first of two controllers with configurationKeys json, when both attach, then the json is erased after the first controller and the second receives none', async () => {
        // given
        const action = new Action(
          'init',
          [
            operation('selectMenu', selectMenu),
            operation('getControllerInstance', getControllerInstance, {
              systemName: 'FirstJsonController',
            }),
            operation('addControllerToElement', addControllerToElement, {
              json: configuredJson,
            }),
            operation('getControllerInstance', getControllerInstance, {
              systemName: 'SecondJsonController',
            }),
            operation('addControllerToElement', addControllerToElement),
          ],
          eventbus,
          createServices()
        );

        // test
        const data = await action.start();

        // expect
        const [first, second] = controllers;
        expect(first?.json).toEqual(configuredJson);
        expect(second?.json).toBeUndefined();
        expect('json' in data).toBe(false);
      });

      test('given json configured on a step before addControllerToElement, when the action runs, then json is erased after the controller attached', async () => {
        // given
        const action = new Action(
          'init',
          [
            operation('selectMenu', selectMenu, {json: configuredJson}),
            operation('getControllerInstance', getControllerInstance, {
              systemName: 'FirstJsonController',
            }),
            operation('addControllerToElement', addControllerToElement),
          ],
          eventbus,
          createServices()
        );

        // test
        const data = await action.start();

        // expect
        expect(controllers[0]?.json).toEqual(configuredJson);
        expect('json' in data).toBe(false);
      });
    });
  });
});
