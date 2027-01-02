import {
  CanvasController,
  type ICanvasControllerOperationData,
} from '@controllers/canvas-controller.ts';
import {LabelController} from '@controllers/label-controller.ts';
import {CanvasController as canvasControllerMetadata} from '@controllers/metadata/canvas-controller.ts';
import type {IProjectedPoint, IProjectionTarget} from '@controllers/types.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {addControllerToElement} from '@operation/add-controller-to-element.ts';
import {removeControllerFromElement} from '@operation/remove-controller-from-element.ts';
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {
  createRecordingRendererClass,
  fireContextLost,
  fireContextRestored,
  type IFakeWebGLContext,
  type IRecordingRendererOptions,
  installFakeContexts,
  setElementSize,
} from '@test/fixtures/canvas-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  stubIntersectionObserver,
  stubMatchMedia,
  stubResizeObserver,
} from '@test/fixtures/observer-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {isProjectionTarget} from '@util/guards/is-projection-target.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test, vi} from 'vitest';

function createOperationData(
  overrides: Record<string, unknown> = {}
): ICanvasControllerOperationData {
  return {
    selectedElement: $('#stage'),
    renderer: 'Globe',
    ...overrides,
  } as ICanvasControllerOperationData;
}

describe('CanvasController', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="stage"></div>';
  });

  describe('metadata', () => {
    test('given the generated metadata CanvasController(), then its properties, their order, types and dependent properties are locked', () => {
      // given
      const metadata = canvasControllerMetadata();

      // expect
      expect(Object.keys(metadata.properties ?? {})).toEqual([
        'renderer',
        'target',
        'rendererOptions',
        'maxPixelRatio',
        'renderWhenHidden',
      ]);
      expect(metadata.properties?.renderer).toEqual({
        type: 'ParameterType:string',
        required: true,
      });
      expect(metadata.properties?.target).toEqual({
        type: 'ParameterType:string',
      });
      expect(metadata.properties?.rendererOptions).toEqual({
        type: 'ParameterType:object',
      });
      expect(metadata.properties?.maxPixelRatio).toEqual({
        type: 'ParameterType:number',
        number: {unit: 'none', above: 0, otherwise: 'throws'},
      });
      expect(metadata.properties?.renderWhenHidden).toEqual({
        type: 'ParameterType:boolean',
      });
      expect(metadata.dependentProperties).toEqual(['selectedElement']);
    });

    test('given the class, then its configurationKeys are the metadata property names and its name is CanvasController', () => {
      expect([...CanvasController.configurationKeys]).toEqual([
        'renderer',
        'target',
        'rendererOptions',
        'maxPixelRatio',
        'renderWhenHidden',
      ]);
      expect(new CanvasController().name).toBe('CanvasController');
    });
  });

  describe('init', () => {
    test.each([
      ['without renderer', {renderer: undefined}],
      ["with renderer ''", {renderer: ''}],
      ['with a numeric renderer', {renderer: 42}],
    ])(
      'given operation data %s, when init runs, then it throws naming renderer',
      (_label, overrides) => {
        // given
        const controller = new CanvasController();

        // test + expect
        expect(() =>
          controller.init(createOperationData(overrides))
        ).toThrowError(/^CanvasController: renderer /);
        expect(controller.operationData).toBeNull();
      }
    );

    test.each([0, -1, Number.POSITIVE_INFINITY, Number.NaN, '2'])(
      'given maxPixelRatio %o, when init runs, then it throws naming maxPixelRatio',
      maxPixelRatio => {
        // given
        const controller = new CanvasController();

        // test + expect
        expect(() =>
          controller.init(createOperationData({maxPixelRatio}))
        ).toThrowError(/^CanvasController: maxPixelRatio /);
      }
    );

    test.each([[[1, 2]], ['options'], [null], [new Map()]])(
      'given rendererOptions %o, when init runs, then it throws naming rendererOptions',
      rendererOptions => {
        // given
        const controller = new CanvasController();

        // test + expect
        expect(() =>
          controller.init(createOperationData({rendererOptions}))
        ).toThrowError(/^CanvasController: rendererOptions /);
      }
    );

    test.each([[''], [5]])(
      'given target %o, when init runs, then it throws naming target',
      target => {
        // given
        const controller = new CanvasController();

        // test + expect
        expect(() =>
          controller.init(createOperationData({target}))
        ).toThrowError(/^CanvasController: target /);
      }
    );

    test('given valid data, when init runs and the original object is changed afterwards, then the controller keeps the copied values with the defaults', () => {
      // given
      const controller = new CanvasController();
      const operationData = createOperationData();

      // test
      controller.init(operationData);
      operationData.renderer = 'Other';
      operationData.maxPixelRatio = 5;
      delete (operationData as Partial<ICanvasControllerOperationData>)
        .selectedElement;

      // expect
      expect(controller.operationData).not.toBe(operationData);
      expect(controller.operationData).toEqual({
        selectedElement: expect.anything(),
        renderer: 'Globe',
        rendererOptions: {},
        maxPixelRatio: 2,
        renderWhenHidden: false,
      });
      expect(controller.operationData?.target).toBeUndefined();
    });

    test('given every property, when init runs, then the given values are kept', () => {
      // given
      const controller = new CanvasController();
      const rendererOptions = {a: 1};

      // test
      controller.init(
        createOperationData({
          target: 'globe',
          rendererOptions,
          maxPixelRatio: 1.5,
          renderWhenHidden: true,
        })
      );

      // expect
      expect(controller.operationData).toEqual(
        expect.objectContaining({
          renderer: 'Globe',
          target: 'globe',
          rendererOptions: {a: 1},
          maxPixelRatio: 1.5,
          renderWhenHidden: true,
        })
      );
    });

    test('given rendererOptions created with Object.create(null), when init runs, then they are accepted', () => {
      // given
      const controller = new CanvasController();
      const rendererOptions = Object.create(null) as Record<string, unknown>;
      rendererOptions.a = 1;

      // test + expect
      expect(() =>
        controller.init(createOperationData({rendererOptions}))
      ).not.toThrow();
    });
  });

  describe('addControllerToElement', () => {
    test('given valid data, when addControllerToElement runs and the attach resolves, then the CanvasController keys are erased and selectedElement stays', async () => {
      // given
      installFakeContexts();
      const Globe = createRecordingRendererClass();
      const eventbus = new Eventbus();
      const selectedElement = $('#stage');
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
      const data = (await applyOperation(
        addControllerToElement,
        operationData,
        {
          currentIndex: -1,
          operations: [],
          eventbus,
          services: createMockServices({imports: {Globe}}),
        }
      )) as Record<string, unknown>;

      // expect
      for (const key of [
        'renderer',
        'target',
        'rendererOptions',
        'maxPixelRatio',
        'renderWhenHidden',
      ]) {
        expect(key in data).toBe(false);
      }
      expect(data.selectedElement).toBe(selectedElement);
      expect(controller.operationData?.renderer).toBe('Globe');

      controller.detach(eventbus);
      expect(selectedElement[0].querySelector('canvas')).toBeNull();
    });
  });

  describe('lifecycle', () => {
    function setup(
      rendererOptions: IRecordingRendererOptions = {},
      data: Record<string, unknown> = {}
    ) {
      const contexts = installFakeContexts();
      const Globe = createRecordingRendererClass(rendererOptions);
      const services = createMockServices({imports: {Globe}});
      const eventbus = new Eventbus();
      const controller = new CanvasController();
      controller.init(createOperationData(data));
      const host = document.getElementById('stage') as HTMLElement;
      return {contexts, Globe, services, eventbus, controller, host};
    }

    function canvasesIn(host: HTMLElement): HTMLCanvasElement[] {
      return [...host.querySelectorAll('canvas')];
    }

    test("given renderer 'Globe' provided through the services and rendererOptions {a: 1}, when attached, then the host's first child is the canvas and setup received the canvas, the fake context, the options, the services, the eventbus and an unaborted signal", async () => {
      // given
      const contextAttributes = {alpha: false};
      const {contexts, Globe, services, eventbus, controller, host} = setup(
        {contextAttributes},
        {rendererOptions: {a: 1}}
      );
      host.innerHTML = '<span class="label">label</span>';

      // test
      await controller.attach(eventbus, services);

      // expect
      const canvas = host.firstElementChild as HTMLCanvasElement;
      expect(canvas.tagName).toBe('CANVAS');
      expect(canvas.classList.contains('eligius-canvas')).toBe(true);
      expect(canvas.style.position).toBe('absolute');
      expect(canvas.style.left).toBe('0px');
      expect(canvas.style.top).toBe('0px');
      expect(canvas.style.width).toBe('100%');
      expect(canvas.style.height).toBe('100%');
      expect(canvas.style.display).toBe('block');
      expect(contexts.getContextSpy).toHaveBeenCalledTimes(1);
      expect(contexts.getContextSpy).toHaveBeenCalledWith(
        'webgl2',
        contextAttributes
      );
      const renderer = Globe.instances[0];
      expect(Globe.instances).toHaveLength(1);
      expect(renderer.eventbus).toBe(eventbus);
      expect(controller.renderer).toBe(renderer);
      expect(controller.canvas).toBe(canvas);
      expect(renderer.spies.setup).toHaveBeenCalledTimes(1);
      const context = renderer.spies.setup.mock.calls[0][0];
      expect(context.canvas).toBe(canvas);
      expect(context.context).toBe(contexts.contextFor(canvas, 'webgl2'));
      expect(context.contextType).toBe('webgl2');
      expect(context.options).toEqual({a: 1});
      expect(context.services).toBe(services);
      expect(context.eventbus).toBe(eventbus);
      expect(context.signal.aborted).toBe(false);

      // cleanup
      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
      expect(host.querySelector('.label')).not.toBeNull();
      expect(context.signal.aborted).toBe(true);
      expect(controller.renderer).toBeNull();
      expect(controller.canvas).toBeNull();
    });

    test("given a renderer declaring contextType '2d', when attached, then setup receives the fake 2D context", async () => {
      // given
      const {contexts, Globe, services, eventbus, controller, host} = setup({
        contextType: '2d',
      });

      // test
      await controller.attach(eventbus, services);

      // expect
      const context = Globe.instances[0].spies.setup.mock.calls[0][0];
      expect(context.contextType).toBe('2d');
      expect(context.context).toBe(contexts.contextFor(context.canvas, '2d'));
      expect(contexts.getContextSpy).toHaveBeenCalledWith('2d', undefined);

      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test("given a renderer declaring contextType 'none', when attached, then getContext is never called and setup receives context null", async () => {
      // given
      const {contexts, Globe, services, eventbus, controller, host} = setup({
        contextType: 'none',
      });

      // test
      await controller.attach(eventbus, services);

      // expect
      expect(contexts.getContextSpy).not.toHaveBeenCalled();
      const context = Globe.instances[0].spies.setup.mock.calls[0][0];
      expect(context.context).toBeNull();
      expect(context.contextType).toBe('none');
      expect(canvasesIn(host)).toHaveLength(1);

      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test("given a renderer declaring contextType 'webgpu', when attached, then attach rejects listing 2d, webgl, webgl2 and none", async () => {
      // given
      const {contexts, Globe, services, eventbus, controller, host} = setup({
        contextType: 'webgpu' as never,
      });

      // test
      const error = await controller
        .attach(eventbus, services)
        .then(() => undefined)
        .catch((e: unknown) => e);

      // expect
      expect(error).toBeInstanceOf(Error);
      const {message} = error as Error;
      expect(message).toMatch(/^CanvasController: /);
      for (const name of ["'2d'", "'webgl'", "'webgl2'", "'none'"]) {
        expect(message).toContain(name);
      }
      expect(contexts.getContextSpy).not.toHaveBeenCalled();
      expect(Globe.instances[0].spies.setup).not.toHaveBeenCalled();

      controller.detach(eventbus);
      expect(Globe.instances[0].spies.dispose).not.toHaveBeenCalled();
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test("given getContext returns null, when attached, then attach rejects naming 'webgl2' and 'Globe' and the host has no canvas", async () => {
      // given
      const {contexts, Globe, services, eventbus, controller, host} = setup();
      contexts.failNext('webgl2');

      // test + expect
      await expect(controller.attach(eventbus, services)).rejects.toThrowError(
        "CanvasController: could not create a 'webgl2' context for renderer 'Globe'. The browser or device may not support it."
      );
      expect(canvasesIn(host)).toHaveLength(0);
      expect(Globe.instances[0].spies.setup).not.toHaveBeenCalled();

      controller.detach(eventbus);
      expect(Globe.instances[0].spies.dispose).not.toHaveBeenCalled();
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test("given renderer 'LabelController', when attached, then attach rejects with \"CanvasController: 'LabelController' is not a renderer\" and no LabelController was constructed", async () => {
      // given
      installFakeContexts();
      let constructed = 0;
      class CountingLabelController extends LabelController {
        constructor() {
          super();
          constructed++;
        }
      }
      const services = createMockServices({
        imports: {LabelController: CountingLabelController},
      });
      const eventbus = new Eventbus();
      const controller = new CanvasController();
      controller.init(createOperationData({renderer: 'LabelController'}));
      const host = document.getElementById('stage') as HTMLElement;

      // test + expect
      await expect(controller.attach(eventbus, services)).rejects.toThrowError(
        "CanvasController: 'LabelController' is not a renderer: must implement IRenderer: it has no 'setup' method. Register renderer classes under renderers."
      );
      expect(constructed).toBe(0);

      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test("given renderer 'Glob' that nothing provides, when attached, then attach rejects starting with \"CanvasController: could not retrieve renderer 'Glob'.\"", async () => {
      // given
      const {services, eventbus, controller, host} = setup(
        {},
        {renderer: 'Glob'}
      );

      // test + expect
      await expect(controller.attach(eventbus, services)).rejects.toThrowError(
        /^CanvasController: could not retrieve renderer 'Glob'\. /
      );

      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given a host whose computed position is static, when attached and then detached, then the host was position relative while attached and its original inline position is restored', async () => {
      // given
      const {services, eventbus, controller, host} = setup();
      host.style.position = 'static';

      // test
      await controller.attach(eventbus, services);

      // expect
      expect(host.style.position).toBe('relative');

      controller.detach(eventbus);
      expect(host.style.position).toBe('static');
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given a host without an inline position, when attached and then detached, then it is position relative while attached and has no inline position afterwards', async () => {
      // given
      const {services, eventbus, controller, host} = setup();

      // test
      await controller.attach(eventbus, services);

      // expect
      expect(host.style.position).toBe('relative');
      controller.detach(eventbus);
      expect(host.style.position).toBe('');
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given a host positioned absolute, when attached and then detached, then its inline position is never changed', async () => {
      // given
      const {services, eventbus, controller, host} = setup();
      host.style.position = 'absolute';

      // test
      await controller.attach(eventbus, services);

      // expect
      expect(host.style.position).toBe('absolute');
      controller.detach(eventbus);
      expect(host.style.position).toBe('absolute');
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given canvas clientWidth 400, clientHeight 300 and devicePixelRatio 3, when attached, then the backing store is 800 by 600 and setup received the size with pixelRatio 2', async () => {
      // given
      const {Globe, services, eventbus, controller, host} = setup();
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
      vi.stubGlobal('devicePixelRatio', 3);

      // test
      await controller.attach(eventbus, services);

      // expect
      const canvas = controller.canvas as HTMLCanvasElement;
      expect(canvas.width).toBe(800);
      expect(canvas.height).toBe(600);
      expect(Globe.instances[0].spies.setup.mock.calls[0][0].size).toEqual({
        width: 800,
        height: 600,
        cssWidth: 400,
        cssHeight: 300,
        pixelRatio: 2,
      });

      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given a canvas without layout, when attached, then the backing store is 1 by 1', async () => {
      // given
      const {services, eventbus, controller, host} = setup();

      // test
      await controller.attach(eventbus, services);

      // expect
      const canvas = controller.canvas as HTMLCanvasElement;
      expect(canvas.width).toBe(1);
      expect(canvas.height).toBe(1);

      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test("given a pending setup, when detach runs and setup then resolves, then dispose runs once after setup settled, the attach promise rejects with 'detached before renderer setup finished' and the signal was aborted", async () => {
      // given
      const {Globe, services, eventbus, controller, host} = setup({
        deferredSetup: true,
      });
      const outcome = controller
        .attach(eventbus, services)
        .then(() => undefined)
        .catch((e: unknown) => e);
      const renderer = Globe.instances[0];
      const {signal} = renderer.spies.setup.mock.calls[0][0];

      // test
      controller.detach(eventbus);

      // expect
      expect(signal.aborted).toBe(true);
      expect(canvasesIn(host)).toHaveLength(0);
      expect(renderer.spies.dispose).not.toHaveBeenCalled();

      renderer.setupDeferred?.resolve();
      const error = await outcome;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(
        'CanvasController: detached before renderer setup finished'
      );
      expect(renderer.spies.dispose).toHaveBeenCalledTimes(1);
      expect(Globe.calls.map(call => call.method)).toEqual([
        'setup',
        'dispose',
      ]);
      expect(controller.renderer).toBeNull();
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given a pending setup, when attach is called again, then the first attach resolves without error, its renderer is disposed once and only one canvas remains', async () => {
      // given
      const {Globe, services, eventbus, controller, host} = setup({
        deferredSetup: true,
      });
      const first = controller.attach(eventbus, services);
      const firstRenderer = Globe.instances[0];

      // test
      const second = controller.attach(eventbus, services);
      const secondRenderer = Globe.instances[1];
      firstRenderer.setupDeferred?.resolve();
      secondRenderer.setupDeferred?.resolve();

      // expect
      await expect(first).resolves.toBeUndefined();
      await expect(second).resolves.toBeUndefined();
      expect(firstRenderer.spies.dispose).toHaveBeenCalledTimes(1);
      expect(secondRenderer.spies.dispose).not.toHaveBeenCalled();
      expect(canvasesIn(host)).toHaveLength(1);
      expect(controller.renderer).toBe(secondRenderer);
      expect(controller.canvas).toBe(canvasesIn(host)[0]);

      controller.detach(eventbus);
      expect(secondRenderer.spies.dispose).toHaveBeenCalledTimes(1);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given an attached webgl2 controller, when detach runs twice, then dispose, loseContext and the canvas removal each happen once', async () => {
      // given
      const {contexts, Globe, services, eventbus, controller, host} = setup();
      await controller.attach(eventbus, services);
      const canvas = controller.canvas as HTMLCanvasElement;
      const fake = contexts.contextFor(canvas, 'webgl2') as IFakeWebGLContext;
      const remove = vi.spyOn(canvas, 'remove');

      // test
      controller.detach(eventbus);
      controller.detach(eventbus);

      // expect
      expect(Globe.instances[0].spies.dispose).toHaveBeenCalledTimes(1);
      expect(fake.loseContextExtension.loseContext).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test.each(['2d', 'none'] as const)(
      "given contextType '%s', when detached, then loseContext is never called",
      async contextType => {
        // given
        const {Globe, services, eventbus, controller, host} = setup({
          contextType,
        });
        await controller.attach(eventbus, services);
        const canvas = controller.canvas as HTMLCanvasElement;
        // a WebGL context the controller did not create is left alone
        const other = canvas.getContext(
          'webgl2'
        ) as unknown as IFakeWebGLContext;

        // test
        controller.detach(eventbus);

        // expect
        expect(other.loseContextExtension.loseContext).not.toHaveBeenCalled();
        expect(Globe.instances[0].spies.dispose).toHaveBeenCalledTimes(1);
        expect(canvasesIn(host)).toHaveLength(0);
      }
    );

    test('given dispose throws, when detached, then the canvas is removed, loseContext ran and detach rethrows the dispose error', async () => {
      // given
      const {contexts, Globe, services, eventbus, controller, host} = setup();
      host.style.position = 'static';
      await controller.attach(eventbus, services);
      const canvas = controller.canvas as HTMLCanvasElement;
      const fake = contexts.contextFor(canvas, 'webgl2') as IFakeWebGLContext;
      const disposeError = new Error('dispose failed');
      Globe.instances[0].spies.dispose.mockImplementation(() => {
        throw disposeError;
      });

      // test + expect
      expect(() => controller.detach(eventbus)).toThrow(disposeError);
      expect(fake.loseContextExtension.loseContext).toHaveBeenCalledTimes(1);
      expect(canvasesIn(host)).toHaveLength(0);
      expect(host.style.position).toBe('static');
      expect(controller.renderer).toBeNull();
      expect(() => controller.detach(eventbus)).not.toThrow();
    });

    test('given dispose and loseContext both throw, when detached, then detach throws an AggregateError with both errors and still removes the canvas', async () => {
      // given
      const {contexts, Globe, services, eventbus, controller, host} = setup();
      await controller.attach(eventbus, services);
      const canvas = controller.canvas as HTMLCanvasElement;
      const fake = contexts.contextFor(canvas, 'webgl2') as IFakeWebGLContext;
      const disposeError = new Error('dispose failed');
      const loseError = new Error('lose failed');
      Globe.instances[0].spies.dispose.mockImplementation(() => {
        throw disposeError;
      });
      fake.loseContextExtension.loseContext.mockImplementation(() => {
        throw loseError;
      });

      // test
      let thrown: unknown;
      try {
        controller.detach(eventbus);
      } catch (error) {
        thrown = error;
      }

      // expect
      expect(thrown).toBeInstanceOf(AggregateError);
      expect((thrown as AggregateError).errors).toEqual([
        disposeError,
        loseError,
      ]);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given a setup that rejects, when attached and then detached, then attach rejects with the setup error and dispose runs once after detach', async () => {
      // given
      const {Globe, services, eventbus, controller, host} = setup({
        deferredSetup: true,
      });
      const attaching = controller.attach(eventbus, services);
      const renderer = Globe.instances[0];
      const setupError = new Error('shader did not compile');

      // test
      renderer.setupDeferred?.reject(setupError);

      // expect
      await expect(attaching).rejects.toBe(setupError);
      expect(renderer.spies.dispose).not.toHaveBeenCalled();
      controller.detach(eventbus);
      expect(renderer.spies.dispose).toHaveBeenCalledTimes(1);
      expect(canvasesIn(host)).toHaveLength(0);
    });

    test('given no selected element, when attached, then attach rejects', async () => {
      // given
      const {services, eventbus, controller, host} = setup(
        {},
        {selectedElement: $('#missing')}
      );

      // test + expect
      await expect(controller.attach(eventbus, services)).rejects.toThrowError(
        'CanvasController: no element selected'
      );
      controller.detach(eventbus);
      expect(canvasesIn(host)).toHaveLength(0);
    });
  });

  describe('frames, redraw and projection target', () => {
    function setup(
      rendererOptions: IRecordingRendererOptions = {},
      data: Record<string, unknown> = {},
      eventbus: IEventbus = new Eventbus()
    ) {
      installFakeContexts();
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
      const Globe = createRecordingRendererClass(rendererOptions);
      const services = createMockServices({imports: {Globe}});
      const controller = new CanvasController();
      controller.init(createOperationData(data));
      const host = document.getElementById('stage') as HTMLElement;
      return {Globe, services, eventbus, controller, host};
    }

    async function attached(
      rendererOptions: IRecordingRendererOptions = {},
      data: Record<string, unknown> = {},
      eventbus?: IEventbus
    ) {
      const context = setup(rendererOptions, data, eventbus);
      await context.controller.attach(context.eventbus, context.services);
      const renderer = context.Globe.instances[0];
      return {...context, renderer};
    }

    function findTarget(
      services: ReturnType<typeof createMockServices>,
      name = 'globe'
    ): IProjectionTarget {
      const target = services.getParameterRegistry().find(name);
      if (!isProjectionTarget(target)) {
        throw new Error(`no projection target '${name}'`);
      }
      return target;
    }

    function createPoint(): IProjectedPoint {
      return {x: Number.NaN, y: Number.NaN, visible: true};
    }

    test("given an attached controller, when emitFrame({cause: 'frame', positionDelta: 0.016}) runs, then render receives that frame", async () => {
      // given
      const {services, eventbus, controller, host, renderer} = await attached();

      // test
      const frame = services.emitFrame({cause: 'frame', positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);
      expect(renderer.spies.render).toHaveBeenCalledWith(frame);

      controller.detach(eventbus);
      expect(host.querySelector('canvas')).toBeNull();
    });

    test("given a rendered frame, when a 'frame' frame with positionDelta 0 follows, then render is not called again", async () => {
      // given
      const {services, eventbus, controller, renderer} = await attached();
      services.emitFrame({positionDelta: 0.016});

      // test
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test("given continuous true and a rendered frame, when a 'frame' frame with positionDelta 0 follows, then render is called again", async () => {
      // given
      const {services, eventbus, controller, renderer} = await attached({
        continuous: true,
      });
      services.emitFrame({positionDelta: 0.016});

      // test
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test.each(['pause', 'seek', 'invalidate'] as const)(
      "given a rendered frame, when a '%s' frame with positionDelta 0 follows, then render runs",
      async cause => {
        // given
        const {services, eventbus, controller, renderer} = await attached();
        services.emitFrame({positionDelta: 0.016});

        // test
        const frame = services.emitFrame({cause, positionDelta: 0});

        // expect
        expect(renderer.spies.render).toHaveBeenCalledTimes(2);
        expect(renderer.spies.render).toHaveBeenLastCalledWith(frame);

        controller.detach(eventbus);
      }
    );

    test('given a pending setup, when setup resolves, then services.requestFrame was called once after setup and not before, and the first unchanged frame renders', async () => {
      // given
      const {Globe, services, eventbus, controller} = setup({
        deferredSetup: true,
      });
      const attaching = controller.attach(eventbus, services);
      const renderer = Globe.instances[0];
      services.emitFrame({positionDelta: 0.016});
      expect(services.requestFrame).not.toHaveBeenCalled();
      expect(renderer.spies.render).not.toHaveBeenCalled();

      // test
      renderer.setupDeferred?.resolve();
      await attaching;

      // expect
      expect(services.requestFrame).toHaveBeenCalledTimes(1);
      services.emitFrame({cause: 'invalidate'});
      services.emitFrame({positionDelta: 0});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given a canvas of CSS size 0 by 0, when changed frames arrive, then render is not called', async () => {
      // given
      installFakeContexts();
      const Globe = createRecordingRendererClass();
      const services = createMockServices({imports: {Globe}});
      const eventbus = new Eventbus();
      const controller = new CanvasController();
      controller.init(createOperationData());
      await controller.attach(eventbus, services);

      // test
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({cause: 'seek'});

      // expect
      expect(Globe.instances[0].spies.render).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test("given target 'globe' and parameterNames ['cameraDistance'], when registry.set('globe', 'cameraDistance', 4) runs and a 'frame' frame with positionDelta 0 follows, then renderer.setParameter received ('cameraDistance', 4) and render runs once", async () => {
      // given
      const {services, eventbus, controller, renderer} = await attached(
        {parameterNames: ['cameraDistance']},
        {target: 'globe'}
      );
      services.emitFrame({positionDelta: 0.016});
      renderer.spies.render.mockClear();

      // test
      services.getParameterRegistry().set('globe', 'cameraDistance', 4);
      services.emitFrame({positionDelta: 0});
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.setParameter).toHaveBeenCalledWith(
        'cameraDistance',
        4
      );
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test("given an animateParameter-style binding on 'globe', when a frame is emitted, then setParameter is called before render in that frame", async () => {
      // given
      const {Globe, services, eventbus, controller} = await attached(
        {parameterNames: ['cameraDistance']},
        {target: 'globe'}
      );
      const action = createMockTimelineAction({start: 0, end: 10});
      await action.start();
      services.getParameterRegistry().bind({
        target: 'globe',
        parameter: 'cameraDistance',
        from: 0,
        to: 10,
        easing: 'linear',
        action,
        runId: action.runId,
      });
      Globe.calls.length = 0;

      // test
      services.emitFrame({position: 5, positionDelta: 0.016, duration: 20});

      // expect
      const methods = Globe.calls.map(call => call.method);
      expect(methods).toEqual(['setParameter', 'render']);
      expect(Globe.calls[0].args[0]).toBe('cameraDistance');

      controller.detach(eventbus);
    });

    test("given a renderer without setParameter, when registry.set('globe', 'x', 1) runs, then it throws \"Parameter target 'globe' has no parameters.\"", async () => {
      // given
      const {services, eventbus, controller} = await attached(
        {omit: ['setParameter']},
        {target: 'globe'}
      );

      // test + expect
      expect(() =>
        services.getParameterRegistry().set('globe', 'x', 1)
      ).toThrow("Parameter target 'globe' has no parameters.");
      expect(findTarget(services).parameterNames).toEqual([]);

      controller.detach(eventbus);
    });

    test("given target 'globe' and a pending setup, then registry.find('globe') is undefined until setup resolves", async () => {
      // given
      const {Globe, services, eventbus, controller} = setup(
        {deferredSetup: true},
        {target: 'globe'}
      );
      const attaching = controller.attach(eventbus, services);

      // expect
      expect(services.getParameterRegistry().find('globe')).toBeUndefined();

      // test
      Globe.instances[0].setupDeferred?.resolve();
      await attaching;

      // expect
      expect(services.getParameterRegistry().find('globe')).toBeDefined();

      controller.detach(eventbus);
    });

    test("given target 'globe', then isProjectionTarget(registry.find('globe')) is true, its element is the host, and project forwards [1, 2, 3] and the string 'ISS' unchanged with the same out object to renderer.project", async () => {
      // given
      const {services, eventbus, controller, host, renderer} = await attached(
        {anchors: {ISS: [5, 6]}},
        {target: 'globe'}
      );
      const target = services.getParameterRegistry().find('globe');
      const point = [1, 2, 3] as const;
      const out = createPoint();

      // expect
      expect(isProjectionTarget(target)).toBe(true);
      const projectionTarget = target as IProjectionTarget;
      expect(projectionTarget.element).toBe(host);

      // test
      expect(projectionTarget.project(point, out)).toBe(true);
      expect(projectionTarget.project('ISS', out)).toBe(true);

      // expect
      expect(renderer.spies.project).toHaveBeenCalledTimes(2);
      expect(renderer.spies.project.mock.calls[0][0]).toBe(point);
      expect(renderer.spies.project.mock.calls[0][1]).toBe(out);
      expect(renderer.spies.project.mock.calls[1][0]).toBe('ISS');
      expect(renderer.spies.project.mock.calls[1][1]).toBe(out);
      expect(out).toEqual({x: 5, y: 6, visible: true});

      controller.detach(eventbus);
    });

    test("given a renderer whose project returns false for 'Mars', then the target's project('Mars', out) returns false", async () => {
      // given
      const {services, eventbus, controller} = await attached(
        {anchors: {ISS: [5, 6]}},
        {target: 'globe'}
      );

      // test + expect
      expect(findTarget(services).project('Mars', createPoint())).toBe(false);

      controller.detach(eventbus);
    });

    test("given a renderer without project, then the target's project returns false", async () => {
      // given
      const {services, eventbus, controller} = await attached(
        {omit: ['project']},
        {target: 'globe'}
      );

      // test + expect
      expect(findTarget(services).project([0, 0, 0], createPoint())).toBe(
        false
      );

      controller.detach(eventbus);
    });

    test.each([
      [-1, 10],
      [401, 10],
      [10, -1],
      [10, 301],
    ])(
      'given a projected point (%d, %d) outside the 400 by 300 canvas, then the target project returns true with visible false',
      async (x, y) => {
        // given
        const {services, eventbus, controller} = await attached(
          {
            projector: (_anchor, out) => {
              out.x = x;
              out.y = y;
              out.visible = true;
              return true;
            },
          },
          {target: 'globe'}
        );
        const out = createPoint();

        // test
        const result = findTarget(services).project('ISS', out);

        // expect
        expect(result).toBe(true);
        expect(out.visible).toBe(false);

        controller.detach(eventbus);
      }
    );

    test.each([
      [0, 0],
      [400, 300],
    ])(
      'given a projected point (%d, %d) on the edge of the 400 by 300 canvas, then it stays visible',
      async (x, y) => {
        // given
        const {services, eventbus, controller} = await attached(
          {
            projector: (_anchor, out) => {
              out.x = x;
              out.y = y;
              out.visible = true;
              return true;
            },
          },
          {target: 'globe'}
        );
        const out = createPoint();

        // test
        const result = findTarget(services).project('ISS', out);

        // expect
        expect(result).toBe(true);
        expect(out).toEqual({x, y, visible: true});

        controller.detach(eventbus);
      }
    );

    test("given a rendered frame, then the target's projectionVersion increased by one; given a skipped frame, then it is unchanged", async () => {
      // given
      const {services, eventbus, controller} = await attached(
        {},
        {target: 'globe'}
      );
      const target = findTarget(services);
      const before = target.projectionVersion;

      // test
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(target.projectionVersion).toBe(before + 1);

      // test
      services.emitFrame({positionDelta: 0});

      // expect
      expect(target.projectionVersion).toBe(before + 1);

      controller.detach(eventbus);
    });

    test("given render threw and is suspended on a playing clock, when registry.set writes a parameter, then the next plain 'frame' frame tries render again", async () => {
      // given
      const eventbus = new Eventbus();
      vi.spyOn(eventbus, 'reportError').mockImplementation(() => {});
      const {services, controller, renderer} = await attached(
        {parameterNames: ['cameraDistance']},
        {target: 'globe'},
        eventbus
      );
      renderer.spies.render.mockImplementationOnce(() => {
        throw new Error('texture not uploaded yet');
      });
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({positionDelta: 0.016});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      // test: a running clock delivers the requested frame as 'frame'
      services.getParameterRegistry().set('globe', 'cameraDistance', 4);
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(3);

      controller.detach(eventbus);
    });

    test('given render keeps throwing, when retries keep failing, then the error is reported once until a render succeeds, and a throw after that success is reported again', async () => {
      // given
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {services, controller, renderer} = await attached(
        {parameterNames: ['cameraDistance']},
        {target: 'globe'},
        eventbus
      );
      renderer.spies.render.mockImplementation(() => {
        throw new Error('draw failed');
      });

      // test: an animated parameter writes on every frame
      for (let index = 0; index < 10; index++) {
        services.getParameterRegistry().set('globe', 'cameraDistance', index);
        services.emitFrame({positionDelta: 0.016});
      }

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(10);
      expect(reportError).toHaveBeenCalledTimes(1);

      // test
      renderer.spies.render.mockImplementationOnce(() => {});
      services.emitFrame({cause: 'seek'});
      services.emitFrame({cause: 'seek'});

      // expect
      expect(reportError).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test("given render throws on two consecutive changed 'frame' frames, then render was called once and reportError once; when a 'seek' frame follows, then render is called again", async () => {
      // given
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {services, controller, renderer} = await attached(
        {},
        {target: 'globe'},
        eventbus
      );
      const renderError = new Error('draw failed');
      renderer.spies.render.mockImplementation(() => {
        throw renderError;
      });
      const before = findTarget(services).projectionVersion;

      // test
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);
      expect(reportError).toHaveBeenCalledTimes(1);
      const [reported, context] = reportError.mock.calls[0];
      expect((reported as Error).message).toBe(
        "CanvasController: renderer 'Globe' threw in render"
      );
      expect((reported as Error).cause).toBe(renderError);
      expect(context).toEqual({source: 'CanvasController'});
      expect(findTarget(services).projectionVersion).toBe(before);

      // test
      services.emitFrame({cause: 'seek', positionDelta: 0});

      // expect: tried again, still failing, not reported again
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);
      expect(reportError).toHaveBeenCalledTimes(1);

      // test
      renderer.spies.render.mockImplementation(() => {});
      services.emitFrame({cause: 'seek'});
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(4);
      expect(reportError).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given an eventbus without reportError, when render throws, then console.error is called once', async () => {
      // given
      const eventbus = new Eventbus();
      (eventbus as {reportError?: unknown}).reportError = undefined;
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const {services, controller, renderer} = await attached({}, {}, eventbus);
      renderer.spies.render.mockImplementation(() => {
        throw new Error('draw failed');
      });

      // test
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect((consoleError.mock.calls[0][0] as Error).message).toBe(
        "CanvasController: renderer 'Globe' threw in render"
      );

      controller.detach(eventbus);
    });

    test("given target 'globe' already registered by another controller, when attached through addControllerToElement, then the operation rejects naming 'globe', dispose ran and no canvas remains", async () => {
      // given
      installFakeContexts();
      const Globe = createRecordingRendererClass();
      const services = createMockServices({imports: {Globe}});
      services
        .getParameterRegistry()
        .register('globe', {setParameter: () => {}});
      const eventbus = new Eventbus();
      const controller = new CanvasController();
      const host = document.getElementById('stage') as HTMLElement;

      // test
      const outcome = Promise.resolve(
        applyOperation(
          addControllerToElement,
          {
            selectedElement: $('#stage'),
            controllerInstance: controller,
            renderer: 'Globe',
            target: 'globe',
          },
          {currentIndex: -1, operations: [], eventbus, services}
        )
      );

      // expect
      await expect(outcome).rejects.toThrowError(/'globe'/);
      expect(Globe.instances[0].spies.dispose).toHaveBeenCalledTimes(1);
      expect(host.querySelector('canvas')).toBeNull();
    });

    test("given a detached controller, then registry.find('globe') is undefined and frames no longer call render", async () => {
      // given
      const {services, eventbus, controller, host, renderer} = await attached(
        {},
        {target: 'globe'}
      );

      // test
      controller.detach(eventbus);
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({cause: 'seek'});

      // expect
      expect(services.getParameterRegistry().find('globe')).toBeUndefined();
      expect(renderer.spies.render).not.toHaveBeenCalled();
      expect(host.querySelector('canvas')).toBeNull();
    });

    test('given a projection target kept after detach, when project runs, then it returns true with visible false without asking the renderer', async () => {
      // given
      const {services, eventbus, controller, renderer} = await attached(
        {},
        {target: 'globe'}
      );
      const target = findTarget(services);
      controller.detach(eventbus);
      const out = createPoint();

      // test
      const result = target.project('ISS', out);

      // expect
      expect(result).toBe(true);
      expect(out.visible).toBe(false);
      expect(renderer.spies.project).not.toHaveBeenCalled();
    });

    test('given services whose requestFrame throws because the engine was destroyed, when setup resolves, then attach still resolves', async () => {
      // given
      const {services, eventbus, controller} = setup();
      services.requestFrame.mockImplementation(() => {
        throw new Error('The engine was destroyed.');
      });

      // test + expect
      await expect(
        controller.attach(eventbus, services)
      ).resolves.toBeUndefined();

      controller.detach(eventbus);
    });

    test("given an attached controller with target 'globe', when detached, then requestFrame is called once, after 'globe' was unregistered, so pinned labels hide also while the engine is paused", async () => {
      // given
      const {services, eventbus, controller} = await attached(
        {},
        {target: 'globe'}
      );
      services.requestFrame.mockClear();
      const registeredWhenRequested: boolean[] = [];
      services.requestFrame.mockImplementation(() => {
        registeredWhenRequested.push(
          services.getParameterRegistry().find('globe') !== undefined
        );
      });

      // test
      controller.detach(eventbus);

      // expect
      expect(services.requestFrame).toHaveBeenCalledTimes(1);
      expect(registeredWhenRequested).toEqual([false]);

      // a second detach has nothing left to release
      controller.detach(eventbus);
      expect(services.requestFrame).toHaveBeenCalledTimes(1);
    });

    test('given services whose requestFrame throws because the engine was destroyed, when detached, then detach does not throw and the canvas is removed', async () => {
      // given
      const {services, eventbus, controller, host} = await attached(
        {},
        {target: 'globe'}
      );
      services.requestFrame.mockImplementation(() => {
        throw new Error('The engine was destroyed.');
      });

      // test + expect
      expect(() => controller.detach(eventbus)).not.toThrow();
      expect(host.querySelector('canvas')).toBeNull();
    });
  });

  describe('resize and device pixel ratio', () => {
    function setup(
      rendererOptions: IRecordingRendererOptions = {},
      data: Record<string, unknown> = {},
      eventbus: IEventbus = new Eventbus()
    ) {
      installFakeContexts();
      const Globe = createRecordingRendererClass(rendererOptions);
      const services = createMockServices({imports: {Globe}});
      const controller = new CanvasController();
      controller.init(createOperationData(data));
      const host = document.getElementById('stage') as HTMLElement;
      return {Globe, services, eventbus, controller, host};
    }

    async function attached(
      rendererOptions: IRecordingRendererOptions = {},
      data: Record<string, unknown> = {},
      eventbus?: IEventbus
    ) {
      const context = setup(rendererOptions, data, eventbus);
      await context.controller.attach(context.eventbus, context.services);
      const renderer = context.Globe.instances[0];
      const canvas = context.controller.canvas as HTMLCanvasElement;
      return {...context, renderer, canvas};
    }

    function findTarget(
      services: ReturnType<typeof createMockServices>,
      name = 'globe'
    ): IProjectionTarget {
      const target = services.getParameterRegistry().find(name);
      if (!isProjectionTarget(target)) {
        throw new Error(`no projection target '${name}'`);
      }
      return target;
    }

    test('given an attached controller and a ResizeObserver, when the canvas becomes 500 by 250 at devicePixelRatio 2, the observer triggers and the requested frame arrives, then the canvas is 1000 by 500, renderer.resize receives the same size object, projectionVersion increased and requestFrame was called', async () => {
      // given
      const resize = stubResizeObserver();
      vi.stubGlobal('devicePixelRatio', 2);
      const {services, eventbus, controller, renderer, canvas} = await attached(
        {},
        {target: 'globe'}
      );
      const setupSize = renderer.spies.setup.mock.calls[0][0].size;
      const target = findTarget(services);
      const versionBefore = target.projectionVersion;
      services.requestFrame.mockClear();
      expect(resize.instances).toHaveLength(1);
      expect(resize.instances[0].observe).toHaveBeenCalledWith(canvas);

      // test
      setElementSize(canvas, 500, 250);
      resize.trigger(canvas, {width: 500, height: 250});
      services.emitFrame({cause: 'invalidate', positionDelta: 0});

      // expect
      expect(canvas.width).toBe(1000);
      expect(canvas.height).toBe(500);
      expect(renderer.spies.resize).toHaveBeenCalledTimes(1);
      expect(renderer.spies.resize.mock.calls[0][0]).toBe(setupSize);
      expect(setupSize).toEqual({
        width: 1000,
        height: 500,
        cssWidth: 500,
        cssHeight: 250,
        pixelRatio: 2,
      });
      expect(target.projectionVersion).toBeGreaterThan(versionBefore);
      expect(services.requestFrame).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given the observer triggers with an unchanged size, then canvas.width is not assigned and resize is not called', async () => {
      // given
      const resize = stubResizeObserver();
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      setElementSize(canvas, 500, 250);
      resize.trigger(canvas, {width: 500, height: 250});
      services.emitFrame({cause: 'invalidate'});
      renderer.spies.resize.mockClear();
      services.requestFrame.mockClear();
      const widthSetter = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set');
      const heightSetter = vi.spyOn(
        HTMLCanvasElement.prototype,
        'height',
        'set'
      );

      // test
      resize.trigger(canvas, {width: 500, height: 250});
      services.emitFrame({cause: 'invalidate'});

      // expect
      expect(widthSetter).not.toHaveBeenCalled();
      expect(heightSetter).not.toHaveBeenCalled();
      expect(renderer.spies.resize).not.toHaveBeenCalled();
      expect(services.requestFrame).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test('given only the width changes, when the observer triggers, then canvas.height is not assigned', async () => {
      // given
      const resize = stubResizeObserver();
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      setElementSize(canvas, 500, 250);
      resize.trigger(canvas, {width: 500, height: 250});
      services.emitFrame({cause: 'invalidate'});
      const heightSetter = vi.spyOn(
        HTMLCanvasElement.prototype,
        'height',
        'set'
      );

      // test
      setElementSize(canvas, 600, 250);
      resize.trigger(canvas, {width: 600, height: 250});
      services.emitFrame({cause: 'invalidate'});

      // expect
      expect(canvas.width).toBe(600);
      expect(heightSetter).not.toHaveBeenCalled();
      expect(renderer.spies.resize).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test('given a rendered canvas, when the observer reports a new size, then the callback assigns no backing store and calls no resize, and the next frame assigns it and calls resize right before render', async () => {
      // given
      const resize = stubResizeObserver();
      const {Globe, services, eventbus, controller, renderer, canvas} =
        await attached();
      setElementSize(canvas, 400, 300);
      resize.trigger(canvas, {width: 400, height: 300});
      services.emitFrame({cause: 'invalidate'});
      Globe.calls.length = 0;
      services.requestFrame.mockClear();
      const widthSetter = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set');
      let widthAtResize = 0;
      renderer.spies.resize.mockImplementation(() => {
        widthAtResize = canvas.width;
      });

      // test
      setElementSize(canvas, 500, 300);
      resize.trigger(canvas, {width: 500, height: 300});

      // expect: assigning canvas.width clears it, and an observer callback
      // runs after the frame's drawing, so the browser would paint it blank
      expect(widthSetter).not.toHaveBeenCalled();
      expect(canvas.width).toBe(400);
      expect(Globe.calls).toEqual([]);
      expect(services.requestFrame).toHaveBeenCalledTimes(1);

      // test
      services.emitFrame({cause: 'invalidate', positionDelta: 0});

      // expect
      expect(widthSetter).toHaveBeenCalledTimes(1);
      expect(canvas.width).toBe(500);
      expect(widthAtResize).toBe(500);
      expect(Globe.calls.map(call => call.method)).toEqual([
        'resize',
        'render',
      ]);

      controller.detach(eventbus);
    });

    test('given the ResizeObserver triggers with a new size while setup is pending, when setup resolves, then the size object passed to setup shows the new size and resize is called exactly once after setup', async () => {
      // given
      const resize = stubResizeObserver();
      const {Globe, services, eventbus, controller} = setup({
        deferredSetup: true,
      });
      const attaching = controller.attach(eventbus, services);
      const renderer = Globe.instances[0];
      const canvas = controller.canvas as HTMLCanvasElement;
      const setupSize = renderer.spies.setup.mock.calls[0][0].size;

      // test
      setElementSize(canvas, 300, 200);
      resize.trigger(canvas, {width: 300, height: 200});
      setElementSize(canvas, 320, 240);
      resize.trigger(canvas, {width: 320, height: 240});

      // expect
      expect(setupSize).toEqual({
        width: 320,
        height: 240,
        cssWidth: 320,
        cssHeight: 240,
        pixelRatio: 1,
      });
      expect(canvas.width).toBe(320);
      expect(renderer.spies.resize).not.toHaveBeenCalled();

      // test
      renderer.setupDeferred?.resolve();
      await attaching;

      // expect
      expect(renderer.spies.resize).toHaveBeenCalledTimes(1);
      expect(renderer.spies.resize.mock.calls[0][0]).toBe(setupSize);
      services.emitFrame({cause: 'invalidate'});
      expect(Globe.calls.map(call => call.method)).toEqual([
        'setup',
        'resize',
        'render',
      ]);

      controller.detach(eventbus);
    });

    test('given the size during setup ends up equal to the size before setup, when setup resolves, then resize is not called', async () => {
      // given
      const resize = stubResizeObserver();
      const {Globe, services, eventbus, controller} = setup({
        deferredSetup: true,
      });
      const attaching = controller.attach(eventbus, services);
      const renderer = Globe.instances[0];
      const canvas = controller.canvas as HTMLCanvasElement;
      setElementSize(canvas, 300, 200);
      resize.trigger(canvas, {width: 300, height: 200});
      setElementSize(canvas, 0, 0);
      resize.trigger(canvas, {width: 0, height: 0});

      // test
      renderer.setupDeferred?.resolve();
      await attaching;

      // expect
      expect(renderer.spies.resize).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test('given no ResizeObserver on the window, when timeline-resize is broadcast after the canvas grew, then the canvas is measured again', async () => {
      // given
      vi.stubGlobal('ResizeObserver', undefined);
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      setElementSize(canvas, 640, 360);

      // test
      eventbus.broadcast('timeline-resize', []);
      services.emitFrame({cause: 'invalidate'});

      // expect
      expect(canvas.width).toBe(640);
      expect(canvas.height).toBe(360);
      expect(renderer.spies.resize).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given a ResizeObserver on the window, when timeline-resize is broadcast, then the controller does not listen to it', async () => {
      // given
      stubResizeObserver();
      const {eventbus, controller, renderer, canvas} = await attached();
      setElementSize(canvas, 640, 360);

      // test
      eventbus.broadcast('timeline-resize', []);

      // expect
      expect(canvas.width).toBe(1);
      expect(renderer.spies.resize).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test("given matchMedia, when the pixel ratio changes from 1 to 2, then the backing size doubles, the old query's listener was removed and a listener on '(resolution: 2dppx)' was added", async () => {
      // given
      stubResizeObserver();
      const media = stubMatchMedia({pixelRatio: 1});
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      expect(canvas.width).toBe(400);
      const queryFor = (media_: string) =>
        media.queries().find(query => query.media === media_);
      const oneDppx = queryFor('(resolution: 1dppx)');
      expect(oneDppx?.listeners()).toHaveLength(1);

      // test
      media.setPixelRatio(2);
      services.emitFrame({cause: 'invalidate'});

      // expect
      expect(canvas.width).toBe(800);
      expect(canvas.height).toBe(600);
      expect(renderer.spies.resize).toHaveBeenCalledTimes(1);
      expect(renderer.spies.resize.mock.calls[0][0]).toEqual(
        expect.objectContaining({pixelRatio: 2, width: 800, height: 600})
      );
      expect(oneDppx?.listeners()).toHaveLength(0);
      expect(oneDppx?.removeEventListener).toHaveBeenCalled();
      expect(queryFor('(resolution: 2dppx)')?.listeners()).toHaveLength(1);

      // test
      media.setPixelRatio(3);
      services.emitFrame({cause: 'invalidate'});

      // expect: capped at maxPixelRatio 2, so the backing store keeps its size
      expect(canvas.width).toBe(800);
      expect(renderer.spies.resize).toHaveBeenCalledTimes(1);
      expect(queryFor('(resolution: 2dppx)')?.listeners()).toHaveLength(0);
      expect(queryFor('(resolution: 3dppx)')?.listeners()).toHaveLength(1);

      controller.detach(eventbus);
    });

    test("given a paused, rendered canvas, when a resize happens, then the next 'invalidate' frame renders although positionDelta is 0", async () => {
      // given
      const resize = stubResizeObserver();
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      setElementSize(canvas, 400, 300);
      resize.trigger(canvas, {width: 400, height: 300});
      services.emitFrame({cause: 'pause', positionDelta: 0});
      renderer.spies.render.mockClear();
      services.requestFrame.mockClear();

      // test
      setElementSize(canvas, 500, 300);
      resize.trigger(canvas, {width: 500, height: 300});

      // expect
      expect(services.requestFrame).toHaveBeenCalledTimes(1);
      services.emitFrame({cause: 'invalidate', positionDelta: 0});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test("given a paused, rendered canvas, when a resize happens, then even a plain 'frame' frame with positionDelta 0 renders once", async () => {
      // given
      const resize = stubResizeObserver();
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      setElementSize(canvas, 400, 300);
      resize.trigger(canvas, {width: 400, height: 300});
      services.emitFrame({cause: 'pause', positionDelta: 0});
      renderer.spies.render.mockClear();

      // test
      setElementSize(canvas, 500, 300);
      resize.trigger(canvas, {width: 500, height: 300});
      services.emitFrame({positionDelta: 0});
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given render is suspended after an error, when a resize happens, then the next plain frame tries render again', async () => {
      // given
      const resize = stubResizeObserver();
      const eventbus = new Eventbus();
      vi.spyOn(eventbus, 'reportError').mockImplementation(() => {});
      const {services, controller, renderer, canvas} = await attached(
        {},
        {},
        eventbus
      );
      setElementSize(canvas, 400, 300);
      resize.trigger(canvas, {width: 400, height: 300});
      renderer.spies.render.mockImplementationOnce(() => {
        throw new Error('draw failed');
      });
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({positionDelta: 0.016});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      // test
      setElementSize(canvas, 500, 300);
      resize.trigger(canvas, {width: 500, height: 300});
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test('given resize throws on every call, when the canvas is resized twice, then the error is reported once and nothing throws', async () => {
      // given
      const resize = stubResizeObserver();
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {services, controller, renderer, canvas} = await attached(
        {},
        {},
        eventbus
      );
      const resizeError = new Error('resize failed');
      renderer.spies.resize.mockImplementation(() => {
        throw resizeError;
      });

      // test
      setElementSize(canvas, 400, 300);
      resize.trigger(canvas, {width: 400, height: 300});
      expect(() =>
        services.emitFrame({cause: 'invalidate', positionDelta: 0})
      ).not.toThrow();
      setElementSize(canvas, 500, 300);
      resize.trigger(canvas, {width: 500, height: 300});
      services.emitFrame({cause: 'invalidate', positionDelta: 0});

      // expect
      expect(renderer.spies.resize).toHaveBeenCalledTimes(2);
      expect(reportError).toHaveBeenCalledTimes(1);
      const [reported, context] = reportError.mock.calls[0];
      expect((reported as Error).message).toBe(
        "CanvasController: renderer 'Globe' threw in resize"
      );
      expect((reported as Error).cause).toBe(resizeError);
      expect(context).toEqual({source: 'CanvasController'});
      expect(canvas.width).toBe(500);
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test('given a canvas of CSS size 0 by 0, when changed frames arrive, then render is not called; when the observer reports 200 by 100, then the next frame renders', async () => {
      // given
      const resize = stubResizeObserver();
      const {services, eventbus, controller, renderer, canvas} =
        await attached();

      // test
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({cause: 'seek'});

      // expect
      expect(renderer.spies.render).not.toHaveBeenCalled();

      // test
      setElementSize(canvas, 200, 100);
      resize.trigger(canvas, {width: 200, height: 100});
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given 100 emitted frames, then the canvas clientWidth getter is never read during a frame', async () => {
      // given
      const resize = stubResizeObserver();
      stubMatchMedia();
      const {services, eventbus, controller, renderer, canvas} = await attached(
        {continuous: true},
        {target: 'globe'}
      );
      setElementSize(canvas, 400, 300);
      resize.trigger(canvas, {width: 400, height: 300});
      const widthGetter = vi.spyOn(canvas, 'clientWidth', 'get');
      const heightGetter = vi.spyOn(canvas, 'clientHeight', 'get');
      const target = findTarget(services);

      // test
      for (let index = 0; index < 100; index++) {
        services.emitFrame({
          position: index * 0.016,
          positionDelta: 0.016,
        });
        target.project([0, 0, 0], {x: 0, y: 0, visible: true});
      }

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(100);
      expect(widthGetter).not.toHaveBeenCalled();
      expect(heightGetter).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test('given services that were disposed, when the ResizeObserver triggers, then nothing throws', async () => {
      // given
      const resize = stubResizeObserver();
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      services.requestFrame.mockImplementation(() => {
        throw new Error('The engine was destroyed.');
      });

      // test
      setElementSize(canvas, 400, 300);

      // expect
      expect(() =>
        resize.trigger(canvas, {width: 400, height: 300})
      ).not.toThrow();
      services.emitFrame({cause: 'invalidate'});
      expect(renderer.spies.resize).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given detach, then the ResizeObserver was disconnected, no matchMedia listener remains and timeline-resize no longer measures', async () => {
      // given
      const resize = stubResizeObserver();
      const media = stubMatchMedia();
      const {eventbus, controller, renderer, canvas} = await attached();
      setElementSize(canvas, 400, 300);

      // test
      controller.detach(eventbus);

      // expect
      expect(resize.instances).toHaveLength(1);
      expect(resize.instances[0].disconnect).toHaveBeenCalledTimes(1);
      expect(resize.instances[0].targets.size).toBe(0);
      expect(media.queries().length).toBeGreaterThan(0);
      expect(
        media.queries().every(query => query.listeners().length === 0)
      ).toBe(true);

      // test
      const widthGetter = vi.spyOn(canvas, 'clientWidth', 'get');
      eventbus.broadcast('timeline-resize', []);
      media.setPixelRatio(2);

      // expect
      expect(widthGetter).not.toHaveBeenCalled();
      expect(renderer.spies.resize).not.toHaveBeenCalled();
    });

    test('given no ResizeObserver, when detached, then timeline-resize no longer measures', async () => {
      // given
      vi.stubGlobal('ResizeObserver', undefined);
      const {eventbus, controller, renderer, canvas} = await attached();
      setElementSize(canvas, 400, 300);
      const widthGetter = vi.spyOn(canvas, 'clientWidth', 'get');

      // test
      controller.detach(eventbus);
      eventbus.broadcast('timeline-resize', []);

      // expect
      expect(widthGetter).not.toHaveBeenCalled();
      expect(renderer.spies.resize).not.toHaveBeenCalled();
    });

    test('given a pending setup, when detach runs and the observer then triggers, then nothing is measured and resize is never called', async () => {
      // given
      const resize = stubResizeObserver();
      const {Globe, services, eventbus, controller} = setup({
        deferredSetup: true,
      });
      const attaching = controller
        .attach(eventbus, services)
        .catch(() => undefined);
      const renderer = Globe.instances[0];
      const canvas = controller.canvas as HTMLCanvasElement;

      // test
      controller.detach(eventbus);
      setElementSize(canvas, 400, 300);
      resize.trigger(canvas, {width: 400, height: 300});
      renderer.setupDeferred?.resolve();
      await attaching;

      // expect
      expect(resize.instances[0].disconnect).toHaveBeenCalledTimes(1);
      expect(renderer.spies.resize).not.toHaveBeenCalled();
    });
  });

  describe('off screen, context loss and long runs', () => {
    function setup(
      rendererOptions: IRecordingRendererOptions = {},
      data: Record<string, unknown> = {},
      eventbus: IEventbus = new Eventbus()
    ) {
      const contexts = installFakeContexts();
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
      const Globe = createRecordingRendererClass(rendererOptions);
      const services = createMockServices({imports: {Globe}});
      const controller = new CanvasController();
      controller.init(createOperationData(data));
      const host = document.getElementById('stage') as HTMLElement;
      return {contexts, Globe, services, eventbus, controller, host};
    }

    async function attached(
      rendererOptions: IRecordingRendererOptions = {},
      data: Record<string, unknown> = {},
      eventbus?: IEventbus
    ) {
      const context = setup(rendererOptions, data, eventbus);
      await context.controller.attach(context.eventbus, context.services);
      const renderer = context.Globe.instances[0];
      const canvas = context.controller.canvas as HTMLCanvasElement;
      return {...context, renderer, canvas};
    }

    function findTarget(
      services: ReturnType<typeof createMockServices>,
      name = 'globe'
    ): IProjectionTarget {
      const target = services.getParameterRegistry().find(name);
      if (!isProjectionTarget(target)) {
        throw new Error(`no projection target '${name}'`);
      }
      return target;
    }

    function createDeferred() {
      let resolve!: () => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return {promise, resolve, reject};
    }

    function flushPromises(): Promise<void> {
      return new Promise(resolve => setTimeout(resolve, 0));
    }

    test('given an IntersectionObserver reporting not intersecting, when changed frames arrive, then render is not called', async () => {
      // given
      const intersection = stubIntersectionObserver();
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      expect(intersection.instances).toHaveLength(1);
      expect(intersection.instances[0].observe).toHaveBeenCalledWith(canvas);

      // test
      intersection.setIntersecting(canvas, false);
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({cause: 'seek', positionDelta: 0.5});

      // expect
      expect(renderer.spies.render).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test('given an off-screen canvas, when it becomes intersecting, then requestFrame is called and the next unchanged frame renders', async () => {
      // given
      const intersection = stubIntersectionObserver();
      const {services, eventbus, controller, renderer, canvas} = await attached(
        {},
        {target: 'globe'}
      );
      services.emitFrame({positionDelta: 0.016});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);
      intersection.setIntersecting(canvas, false);
      services.emitFrame({positionDelta: 0.016});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);
      services.requestFrame.mockClear();
      const versionBefore = findTarget(services).projectionVersion;

      // test
      intersection.setIntersecting(canvas, true);

      // expect
      expect(services.requestFrame).toHaveBeenCalledTimes(1);
      expect(findTarget(services).projectionVersion).toBeGreaterThan(
        versionBefore
      );
      services.emitFrame({positionDelta: 0});
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);
      services.emitFrame({positionDelta: 0});
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test("given render threw and is suspended on a playing clock, when the canvas goes off screen and comes back, then the next plain 'frame' frame tries render again", async () => {
      // given
      const intersection = stubIntersectionObserver();
      const eventbus = new Eventbus();
      vi.spyOn(eventbus, 'reportError').mockImplementation(() => {});
      const {services, controller, renderer, canvas} = await attached(
        {},
        {},
        eventbus
      );
      renderer.spies.render.mockImplementationOnce(() => {
        throw new Error('draw failed');
      });
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({positionDelta: 0.016});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      // test
      intersection.setIntersecting(canvas, false);
      intersection.setIntersecting(canvas, true);
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test('given renderWhenHidden true, then no IntersectionObserver is created and frames render', async () => {
      // given
      const intersection = stubIntersectionObserver();
      const {services, eventbus, controller, renderer} = await attached(
        {},
        {renderWhenHidden: true}
      );

      // test
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(intersection.instances).toHaveLength(0);
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test("given a webgl2 canvas, when webglcontextlost fires, then the event is defaultPrevented, contextLost was called, later frames do not render and the target's project reports visible false", async () => {
      // given
      const {services, eventbus, controller, renderer, canvas} = await attached(
        {},
        {target: 'globe'}
      );
      const target = findTarget(services);
      const versionBefore = target.projectionVersion;

      // test
      const event = fireContextLost(canvas, 'webgl2');
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({cause: 'seek', positionDelta: 0.5});
      const out: IProjectedPoint = {x: 1, y: 1, visible: true};
      const result = target.project('ISS', out);

      // expect
      expect(event.defaultPrevented).toBe(true);
      expect(renderer.spies.contextLost).toHaveBeenCalledTimes(1);
      expect(renderer.spies.render).not.toHaveBeenCalled();
      expect(result).toBe(true);
      expect(out.visible).toBe(false);
      expect(renderer.spies.project).not.toHaveBeenCalled();
      expect(target.projectionVersion).toBeGreaterThan(versionBefore);

      controller.detach(eventbus);
    });

    test("given a paused engine and a rendered canvas with target 'globe', when the webgl2 context is lost, then a frame is requested, that frame does not render and the target reports anchors not visible", async () => {
      // given
      const {services, eventbus, controller, renderer, canvas} = await attached(
        {},
        {target: 'globe'}
      );
      services.emitFrame({cause: 'pause', positionDelta: 0});
      services.requestFrame.mockClear();
      const target = findTarget(services);
      const versionBefore = target.projectionVersion;

      // test
      fireContextLost(canvas, 'webgl2');

      // expect
      expect(services.requestFrame).toHaveBeenCalledTimes(1);

      // test
      const out: IProjectedPoint = {x: 1, y: 1, visible: true};
      services.emitFrame({cause: 'invalidate', positionDelta: 0});
      target.project('ISS', out);

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);
      expect(target.projectionVersion).toBeGreaterThan(versionBefore);
      expect(out.visible).toBe(false);

      controller.detach(eventbus);
    });

    test('given a lost webgl2 context, when the canvas is resized before the restore event and again while an async contextRestored is pending, then resize is called once with the final size after contextRestored resolved and before the next render', async () => {
      // given
      const resize = stubResizeObserver();
      const {Globe, services, eventbus, controller, renderer, canvas} =
        await attached();
      services.emitFrame({positionDelta: 0.016});
      const restored = createDeferred();
      renderer.spies.contextRestored.mockImplementation(() => restored.promise);
      fireContextLost(canvas, 'webgl2');
      Globe.calls.length = 0;

      // test
      setElementSize(canvas, 500, 300);
      resize.trigger(canvas, {width: 500, height: 300});
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      setElementSize(canvas, 600, 450);
      resize.trigger(canvas, {width: 600, height: 450});

      // expect
      expect(canvas.width).toBe(600);
      expect(renderer.spies.resize).not.toHaveBeenCalled();

      // test
      restored.resolve();
      await flushPromises();
      services.emitFrame({cause: 'invalidate'});

      // expect
      expect(Globe.calls.map(call => call.method)).toEqual([
        'contextRestored',
        'resize',
        'render',
      ]);
      expect(renderer.spies.resize.mock.calls[0][0]).toEqual({
        width: 600,
        height: 450,
        cssWidth: 600,
        cssHeight: 450,
        pixelRatio: 1,
      });

      controller.detach(eventbus);
    });

    test('given a lost webgl2 context and a renderer without contextRestored, when the canvas is resized while the repeated setup is pending, then resize is called once after that setup', async () => {
      // given
      const resize = stubResizeObserver();
      const {Globe, services, eventbus, controller} = setup({
        omit: ['contextRestored'],
        deferredSetup: true,
      });
      const attaching = controller.attach(eventbus, services);
      const renderer = Globe.instances[0];
      renderer.setupDeferred?.resolve();
      await attaching;
      const canvas = controller.canvas as HTMLCanvasElement;
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      Globe.calls.length = 0;

      // test
      setElementSize(canvas, 600, 450);
      resize.trigger(canvas, {width: 600, height: 450});
      renderer.setupDeferred?.resolve();
      await flushPromises();
      services.emitFrame({cause: 'invalidate'});

      // expect
      expect(Globe.calls.map(call => call.method)).toEqual([
        'resize',
        'render',
      ]);

      controller.detach(eventbus);
    });

    test('given an animateParameter binding on a renderer without contextRestored, when update frames arrive while the repeated setup of a context restore is pending, then nothing reaches the disposed renderer, the binding survives and the restore replays the latest value before rendering', async () => {
      // given
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const {Globe, services, eventbus, controller} = setup(
        {
          omit: ['contextRestored'],
          deferredSetup: true,
          parameterNames: ['cameraDistance'],
        },
        {target: 'globe'}
      );
      const attaching = controller.attach(eventbus, services);
      const renderer = Globe.instances[0];
      renderer.setupDeferred?.resolve();
      await attaching;
      const canvas = controller.canvas as HTMLCanvasElement;
      const action = createMockTimelineAction({start: 0, end: 10});
      await action.start();
      services.getParameterRegistry().bind({
        target: 'globe',
        parameter: 'cameraDistance',
        from: 0,
        to: 10,
        easing: 'linear',
        action,
        runId: action.runId,
      });
      services.emitFrame({position: 2, positionDelta: 0.016, duration: 20});
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      expect(renderer.spies.setup).toHaveBeenCalledTimes(2);
      // uniform locations were cleared by dispose
      renderer.spies.setParameter.mockImplementation(() => {
        throw new Error('uniforms were disposed');
      });
      renderer.spies.setParameter.mockClear();
      Globe.calls.length = 0;

      // test
      services.emitFrame({position: 3, positionDelta: 0.016, duration: 20});
      services.emitFrame({position: 4, positionDelta: 0.016, duration: 20});

      // expect
      expect(renderer.spies.setParameter).not.toHaveBeenCalled();

      // test
      renderer.spies.setParameter.mockImplementation(() => {});
      renderer.setupDeferred?.resolve();
      await flushPromises();
      services.emitFrame({position: 5, positionDelta: 0.016, duration: 20});

      // expect
      expect(Globe.calls.map(call => call.method)).toEqual([
        'setParameter',
        'setParameter',
        'render',
      ]);
      expect(Globe.calls[0].args).toEqual(['cameraDistance', 4]);
      expect(Globe.calls[1].args).toEqual(['cameraDistance', 5]);
      expect(consoleError).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test('given a value written with registry.set on a renderer without contextRestored, when the context is lost and restored, then the repeated setup is followed by setParameter with that value and a render', async () => {
      // given
      const {Globe, services, eventbus, controller, canvas} = await attached(
        {omit: ['contextRestored'], parameterNames: ['cameraDistance']},
        {target: 'globe'}
      );
      services.getParameterRegistry().set('globe', 'cameraDistance', 4);
      services.emitFrame({cause: 'invalidate'});
      Globe.calls.length = 0;

      // test
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.emitFrame({cause: 'invalidate'});

      // expect
      expect(Globe.calls.map(call => call.method)).toEqual([
        'contextLost',
        'dispose',
        'setup',
        'setParameter',
        'render',
      ]);
      expect(Globe.calls[3].args).toEqual(['cameraDistance', 4]);

      controller.detach(eventbus);
    });

    test('given a lost webgl2 context and a renderer with an async contextRestored, when webglcontextrestored fires, then render stays skipped until contextRestored resolves, then requestFrame is called and frames render again', async () => {
      // given
      const {contexts, services, eventbus, controller, renderer, canvas} =
        await attached();
      const restored = createDeferred();
      renderer.spies.contextRestored.mockImplementation(() => restored.promise);
      fireContextLost(canvas, 'webgl2');

      // test
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.contextRestored).toHaveBeenCalledTimes(1);
      const restoredContext = renderer.spies.contextRestored.mock.calls[0][0];
      expect(restoredContext.canvas).toBe(canvas);
      expect(restoredContext.context).toBe(
        contexts.contextFor(canvas, 'webgl2')
      );
      expect(renderer.spies.render).not.toHaveBeenCalled();

      // test
      services.requestFrame.mockClear();
      restored.resolve();
      await flushPromises();

      // expect
      expect(services.requestFrame).toHaveBeenCalledTimes(1);
      services.emitFrame({cause: 'invalidate'});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);
      services.emitFrame({positionDelta: 0.016});
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);
      expect(renderer.spies.dispose).not.toHaveBeenCalled();

      controller.detach(eventbus);
      expect(renderer.spies.dispose).toHaveBeenCalledTimes(1);
    });

    test('given a lost webgl2 context and a renderer without contextRestored, when the context is restored, then dispose and then setup run again with the same canvas and context, and after detach the setup and dispose counts are equal', async () => {
      // given
      const {
        Globe,
        contexts,
        services,
        eventbus,
        controller,
        renderer,
        canvas,
      } = await attached({omit: ['contextRestored']});
      fireContextLost(canvas, 'webgl2');

      // test
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();

      // expect
      expect(Globe.calls.map(call => call.method)).toEqual([
        'setup',
        'contextLost',
        'dispose',
        'setup',
      ]);
      const [first, second] = renderer.spies.setup.mock.calls;
      expect(second[0].canvas).toBe(canvas);
      expect(second[0].context).toBe(contexts.contextFor(canvas, 'webgl2'));
      expect(second[0]).toBe(first[0]);
      services.emitFrame({positionDelta: 0});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      // test
      controller.detach(eventbus);

      // expect
      expect(renderer.spies.setup).toHaveBeenCalledTimes(2);
      expect(renderer.spies.dispose).toHaveBeenCalledTimes(2);
    });

    test("given contextType 'none' and a renderer without contextRestored, when the context is lost and restored, then dispose is not called and rendering resumes", async () => {
      // given
      const {services, eventbus, controller, renderer, canvas} = await attached(
        {contextType: 'none', omit: ['contextRestored']}
      );

      // test
      const event = fireContextLost(canvas, 'webgl2');
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(event.defaultPrevented).toBe(true);
      expect(renderer.spies.contextLost).toHaveBeenCalledTimes(1);
      expect(renderer.spies.render).not.toHaveBeenCalled();

      // test
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.dispose).not.toHaveBeenCalled();
      expect(renderer.spies.setup).toHaveBeenCalledTimes(1);
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
      expect(renderer.spies.dispose).toHaveBeenCalledTimes(1);
    });

    test("given contextType 'none' and a renderer with contextRestored, when the context is restored, then contextRestored receives context null", async () => {
      // given
      const {eventbus, controller, renderer, canvas} = await attached({
        contextType: 'none',
      });
      fireContextLost(canvas, 'webgl2');

      // test
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();

      // expect
      expect(renderer.spies.contextRestored).toHaveBeenCalledTimes(1);
      expect(
        renderer.spies.contextRestored.mock.calls[0][0].context
      ).toBeNull();
      expect(renderer.spies.dispose).not.toHaveBeenCalled();

      controller.detach(eventbus);
    });

    test("given a '2d' canvas, when contextlost fires, then the event is not defaultPrevented (canceling it stops the browser from restoring) and render stops until contextrestored fires", async () => {
      // given
      const {services, eventbus, controller, renderer, canvas} = await attached(
        {contextType: '2d'}
      );
      services.emitFrame({positionDelta: 0.016});

      // test
      const event = fireContextLost(canvas, '2d');
      services.emitFrame({positionDelta: 0.016});
      fireContextLost(canvas, 'webgl2');

      // expect
      expect(event.defaultPrevented).toBe(false);
      expect(renderer.spies.contextLost).toHaveBeenCalledTimes(1);
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      // test
      fireContextRestored(canvas, '2d');
      await flushPromises();
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.contextRestored).toHaveBeenCalledTimes(1);
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test('given a renderer whose render threw (suspended), when the context is restored, then rendering resumes', async () => {
      // given
      const eventbus = new Eventbus();
      vi.spyOn(eventbus, 'reportError').mockImplementation(() => {});
      const {services, controller, renderer, canvas} = await attached(
        {},
        {},
        eventbus
      );
      renderer.spies.render.mockImplementationOnce(() => {
        throw new Error('draw failed');
      });
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({positionDelta: 0.016});
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      // test
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(2);

      controller.detach(eventbus);
    });

    test('given a pending contextRestored, when detach runs, then no frame renders afterwards and dispose runs exactly once after contextRestored settled', async () => {
      // given
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      const restored = createDeferred();
      renderer.spies.contextRestored.mockImplementation(() => restored.promise);
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.requestFrame.mockClear();

      // test
      controller.detach(eventbus);

      // expect: detach itself requests one frame for the pinned labels
      expect(renderer.spies.dispose).not.toHaveBeenCalled();
      expect(services.requestFrame).toHaveBeenCalledTimes(1);
      services.requestFrame.mockClear();

      // test
      restored.resolve();
      await flushPromises();
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({cause: 'seek'});

      // expect
      expect(renderer.spies.dispose).toHaveBeenCalledTimes(1);
      expect(renderer.spies.render).not.toHaveBeenCalled();
      expect(services.requestFrame).not.toHaveBeenCalled();
      expect(canvas.isConnected).toBe(false);
    });

    test('given contextRestored rejects, then the error is reported once and frames keep skipping render', async () => {
      // given
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {services, controller, renderer, canvas} = await attached(
        {},
        {},
        eventbus
      );
      const restoreError = new Error('upload failed');
      renderer.spies.contextRestored.mockRejectedValue(restoreError);
      fireContextLost(canvas, 'webgl2');

      // test
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.emitFrame({positionDelta: 0.016});
      services.emitFrame({cause: 'seek'});

      // expect
      expect(reportError).toHaveBeenCalledTimes(1);
      const [reported, context] = reportError.mock.calls[0];
      expect((reported as Error).message).toBe(
        "CanvasController: renderer 'Globe' threw in contextRestored"
      );
      expect((reported as Error).cause).toBe(restoreError);
      expect(context).toEqual({source: 'CanvasController'});
      expect(renderer.spies.render).not.toHaveBeenCalled();

      controller.detach(eventbus);
      expect(renderer.spies.dispose).toHaveBeenCalledTimes(1);
    });

    test('given contextLost throws, when the context is lost, then the error is reported once, the event is still defaultPrevented and rendering resumes after the restore', async () => {
      // given
      const eventbus = new Eventbus();
      const reportError = vi
        .spyOn(eventbus, 'reportError')
        .mockImplementation(() => {});
      const {services, controller, renderer, canvas} = await attached(
        {},
        {},
        eventbus
      );
      renderer.spies.contextLost.mockImplementation(() => {
        throw new Error('lost failed');
      });

      // test
      const event = fireContextLost(canvas, 'webgl2');

      // expect
      expect(event.defaultPrevented).toBe(true);
      expect(reportError).toHaveBeenCalledTimes(1);
      expect((reportError.mock.calls[0][0] as Error).message).toBe(
        "CanvasController: renderer 'Globe' threw in contextLost"
      );

      // test
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.emitFrame({positionDelta: 0});

      // expect
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given a context lost again while contextRestored is pending, when that restore resolves, then frames keep skipping until the next restore finished', async () => {
      // given
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      const first = createDeferred();
      renderer.spies.contextRestored.mockImplementationOnce(
        () => first.promise
      );
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();

      // test
      fireContextLost(canvas, 'webgl2');
      first.resolve();
      await flushPromises();
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.render).not.toHaveBeenCalled();

      // test
      fireContextRestored(canvas, 'webgl2');
      await flushPromises();
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.contextRestored).toHaveBeenCalledTimes(2);
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given a restore that arrives while contextRestored is still pending, when the first restore resolves, then contextRestored runs again and rendering resumes', async () => {
      // given
      const {services, eventbus, controller, renderer, canvas} =
        await attached();
      const first = createDeferred();
      renderer.spies.contextRestored.mockImplementationOnce(
        () => first.promise
      );
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');

      // test
      first.resolve();
      await flushPromises();
      services.emitFrame({positionDelta: 0.016});

      // expect
      expect(renderer.spies.contextRestored).toHaveBeenCalledTimes(2);
      expect(renderer.spies.render).toHaveBeenCalledTimes(1);

      controller.detach(eventbus);
    });

    test('given detach, then a later webglcontextlost calls nothing and the IntersectionObserver was disconnected', async () => {
      // given
      const intersection = stubIntersectionObserver();
      const {eventbus, controller, renderer, canvas} = await attached();

      // test
      controller.detach(eventbus);
      const event = fireContextLost(canvas, 'webgl2');
      fireContextRestored(canvas, 'webgl2');
      intersection.setIntersecting(canvas, false);
      await flushPromises();

      // expect
      expect(event.defaultPrevented).toBe(false);
      expect(renderer.spies.contextLost).not.toHaveBeenCalled();
      expect(renderer.spies.contextRestored).not.toHaveBeenCalled();
      expect(renderer.spies.setup).toHaveBeenCalledTimes(1);
      expect(intersection.instances[0].disconnect).toHaveBeenCalledTimes(1);
      expect(intersection.instances[0].targets.size).toBe(0);
    });

    test("given 1000 attach and detach cycles with target 'globe', then the host has no canvas, the mock services hold no frame subscriber, registry.find('globe') is undefined, every ResizeObserver and IntersectionObserver was disconnected, no matchMedia listener remains and loseContext was called as often as getContext", async () => {
      // given
      const resize = stubResizeObserver();
      const intersection = stubIntersectionObserver();
      const media = stubMatchMedia();
      const {contexts, Globe, services, eventbus, host} = setup();
      const subscribe = services.onFrame.getMockImplementation();
      let activeSubscribers = 0;
      services.onFrame.mockImplementation((handler, options) => {
        const remove = subscribe?.(handler, options) ?? (() => {});
        activeSubscribers++;
        let removed = false;
        return () => {
          if (!removed) {
            removed = true;
            activeSubscribers--;
          }
          remove();
        };
      });
      const cycles = 1000;

      // test
      for (let i = 0; i < cycles; i++) {
        await applyOperation(
          addControllerToElement,
          {
            selectedElement: $('#stage'),
            controllerInstance: new CanvasController(),
            renderer: 'Globe',
            target: 'globe',
          },
          {currentIndex: -1, operations: [], eventbus, services}
        );
        services.emitFrame({positionDelta: 0.016});
        await applyOperation(
          removeControllerFromElement,
          {selectedElement: $('#stage'), controllerName: 'CanvasController'},
          {currentIndex: -1, operations: [], eventbus, services}
        );
      }

      // expect
      expect(host.querySelector('canvas')).toBeNull();
      expect(activeSubscribers).toBe(0);
      expect(services.getParameterRegistry().find('globe')).toBeUndefined();
      expect(resize.instances).toHaveLength(cycles);
      expect(
        resize.instances.every(
          observer =>
            observer.disconnect.mock.calls.length === 1 &&
            observer.targets.size === 0
        )
      ).toBe(true);
      expect(intersection.instances).toHaveLength(cycles);
      expect(
        intersection.instances.every(
          observer =>
            observer.disconnect.mock.calls.length === 1 &&
            observer.targets.size === 0
        )
      ).toBe(true);
      expect(
        media.queries().every(query => query.listeners().length === 0)
      ).toBe(true);
      const created = contexts.getContextSpy.mock.results.map(
        result => result.value as IFakeWebGLContext
      );
      expect(created).toHaveLength(cycles);
      const loseContextCalls = created.reduce(
        (sum, fake) =>
          sum + fake.loseContextExtension.loseContext.mock.calls.length,
        0
      );
      expect(loseContextCalls).toBe(cycles);
      expect(
        Globe.instances.every(r => r.spies.dispose.mock.calls.length === 1)
      ).toBe(true);
    });
  });
});
