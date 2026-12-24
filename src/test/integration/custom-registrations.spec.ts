import {ConfigurationFactory} from '@configuration/api/index.ts';
import type {
  ICanvasSize,
  IController,
  IRenderer,
  IRendererContext,
} from '@controllers/types.ts';
import {Eventbus, type IEventbus} from '@eventbus/index.ts';
import {
  createImporter as createMinimalImporter,
  EligiusResourceImporter,
} from '@importer/index.ts';
import type {IOperationScope, TOperation} from '@operation/types.ts';
import {importGsap} from '@util/gsap/gsap-loader.ts';
import type {IChoreography, IChoreographyContext} from '@util/gsap/types.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import {EngineServices, type IEngineServices} from '@/engine-services.ts';
import {BaseController} from '@/index.ts';
import type {
  IEngineFactoryResult,
  IFrameInfo,
  TRendererClass,
} from '@/types.ts';

/**
 * Custom operations, functions, controllers, templates and JSON registered with
 * the EligiusResourceImporter, authored with the fluent API and run by a
 * factory-built engine (real Eventbus, adapters and RafPositionSource; only
 * animationInterval is mocked so the RAF clock is driven by hand).
 */
const raf = vi.hoisted(() => ({
  callback: null as ((elapsed: number) => void) | null,
  signal: null as AbortSignal | null,
}));

vi.mock('@util/animation-interval.ts', () => ({
  animationInterval: vi.fn(
    (_ms: number, signal: AbortSignal, callback: (elapsed: number) => void) => {
      raf.callback = callback;
      raf.signal = signal;
    }
  ),
}));

function tick(elapsedMs: number) {
  if (raf.signal && !raf.signal.aborted) {
    raf.callback?.(elapsedMs);
  }
}

interface IRecordCallOperationData {
  label: string;
  settings?: unknown;
}

describe('Custom registrations through EngineFactory (integration)', () => {
  let calls: Array<{label: string; settings: unknown; hasEventbus: boolean}>;
  let functionCalls: Array<{label: unknown; hasEventbus: boolean}>;
  let attached: IEventbus[];
  let eventbus: Eventbus;
  let engineFactory: EngineFactory;
  let result: IEngineFactoryResult | undefined;

  const settings = {colors: ['red', 'green'], speed: 2};

  const recordCall: TOperation<IRecordCallOperationData> = function (
    this: IOperationScope,
    operationData
  ) {
    calls.push({
      label: operationData.label,
      settings: operationData.settings,
      hasEventbus: Boolean(this.eventbus),
    });
    return operationData;
  };

  function markStage(this: IOperationScope, operationData: {label?: string}) {
    functionCalls.push({
      label: operationData.label,
      hasEventbus: Boolean(this.eventbus),
    });
    $('#stage').attr('data-marked', 'yes');
  }

  class CounterController implements IController<Record<string, unknown>> {
    name = 'CounterController';
    init() {}
    attach(bus: IEventbus) {
      attached.push(bus);
    }
    detach() {}
  }

  function createImporter() {
    return new EligiusResourceImporter({
      operations: {recordCall},
      functions: {markStage},
      controllers: {CounterController},
      templates: {layout: '<div id="stage"></div>'},
      json: {settings},
    });
  }

  function createConfiguration() {
    const factory = new ConfigurationFactory(undefined, {
      customOperations: ['recordCall'],
    });
    factory
      .init('en-US')
      .setContainerSelector('#engine-root')
      .setLayoutTemplate('template:layout')
      .addTimeline('main', 'animation', 10, false, '#stage')
      .editTimelineProviderSettings()
      .addProvider('animation')
      .setPositionSourceByName('RafPositionSource', {tickInterval: 100})
      .setContainer('#stage');

    factory
      .createInitAction('Setup')
      .addStartOperation('recordCall', {
        label: 'init',
        settings: 'json:settings',
      })
      .addStartOperation('customFunction', {systemName: 'markStage'})
      .addStartOperation('selectElement', {selector: '#stage'})
      .addStartOperation('getControllerInstance', {
        // The operation data type only lists the built-in controller names
        systemName: 'CounterController' as any,
      })
      .addStartOperation('addControllerToElement', {});

    factory
      .createTimelineAction('main', 'Intro')
      .addDuration(0.2, 1)
      .addStartOperation('recordCall', {label: 'intro-start'})
      .addEndOperation('recordCall', {label: 'intro-end'});

    return factory.getConfiguration();
  }

  beforeEach(() => {
    raf.callback = null;
    raf.signal = null;
    calls = [];
    functionCalls = [];
    attached = [];
    $('<div id="engine-root"></div>').appendTo(document.body);
    eventbus = new Eventbus();
    engineFactory = new EngineFactory(createImporter(), window, {eventbus});
    result = undefined;
  });

  afterEach(async () => {
    if (result) {
      await result.destroy().catch(() => {});
    }
    engineFactory.destroy();
    $('#engine-root').remove();
  });

  test('given a fluent configuration with a registered operation, function, controller, template: and json: placeholder, when the engine runs, then each registered resource is used', async () => {
    // given
    const configuration = createConfiguration();

    // test
    result = engineFactory.createEngine(configuration);
    await result.engine.init();

    // expect: init action ran the registered operation, function and controller
    expect($('#engine-root #stage').length).toBe(1);
    expect(calls).toEqual([{label: 'init', settings, hasEventbus: true}]);
    expect(calls[0].settings).not.toBe(settings);
    expect(functionCalls).toEqual([{label: 'init', hasEventbus: true}]);
    expect($('#stage').attr('data-marked')).toBe('yes');
    expect(attached).toEqual([eventbus]);

    // test: the timeline action with the registered operation
    await result.engine.start();
    tick(300);
    expect(calls.map(call => call.label)).toEqual(['init', 'intro-start']);
    tick(1200);
    expect(calls.map(call => call.label)).toEqual([
      'init',
      'intro-start',
      'intro-end',
    ]);
  });

  test('given a configuration with a misspelled registered operation, when the engine is created, then it throws suggesting the registered name', () => {
    // given
    const configuration = createConfiguration();
    configuration.initActions[0].startOperations[0].systemName = 'recordCal';

    // test + expect
    expect(() => engineFactory.createEngine(configuration)).toThrowError(
      "Unknown operation 'recordCal' at initActions[0].startOperations[0].systemName. Did you mean 'recordCall'?"
    );
  });

  test('given registered json entries with falsy values, when the engine services import them, then 0, empty string and false are returned instead of failing', () => {
    const services = new EngineServices(
      new EligiusResourceImporter({json: {zero: 0, empty: '', off: false}}),
      new Eventbus()
    );

    expect(services.getImport('zero')).toBe(0);
    expect(services.getImport('empty')).toBe('');
    expect(services.getImport('off')).toBe(false);
    expect(() => services.getImport('missing')).toThrow();
  });

  test('given a host class extending BaseController, when it is registered under controllers, then registration succeeds', () => {
    // given: only init and attach are its own; detach is inherited
    class HostFrameController extends BaseController<Record<string, unknown>> {
      name = 'HostFrameController';
      init(operationData: Record<string, unknown>) {
        this.operationData = operationData;
      }
      attach(bus: IEventbus, services: IEngineServices) {
        this.beginAttach(bus);
        this.addFrameListener(services, () => {});
      }
    }

    // test
    const importer = new EligiusResourceImporter({
      controllers: {HostFrameController},
    });

    // expect
    expect(importer.getControllerNames()).toContain('HostFrameController');
    expect(importer.import('HostFrameController')).toEqual({
      HostFrameController,
    });
  });

  test('given the default importer, when its controller names are listed, then BaseController is not a built-in controller', () => {
    const names = new EligiusResourceImporter().getControllerNames();

    expect(names).not.toContain('BaseController');
    expect(names).toContain('LabelController');
  });

  test('given a renderer class whose setup, render and dispose are inherited from a base class, when it is registered under renderers, then registration succeeds', () => {
    // given: the subclass declares only an optional hook of its own
    abstract class BaseRenderer implements IRenderer<WebGL2RenderingContext> {
      readonly contextType = 'webgl2' as const;
      setup(_context: IRendererContext<WebGL2RenderingContext>): void {}
      render(_frame: IFrameInfo): void {}
      dispose(): void {}
    }
    class GlobeRenderer extends BaseRenderer {
      resize(_size: Readonly<ICanvasSize>): void {}
    }
    const renderers: Record<string, TRendererClass> = {Globe: GlobeRenderer};

    // test
    const importer = new EligiusResourceImporter({renderers});
    const minimal = createMinimalImporter({renderers});

    // expect
    expect(importer.getRendererNames()).toEqual(['Globe']);
    expect(importer.import('Globe')).toEqual({Globe: GlobeRenderer});
    expect(minimal.getRendererNames?.()).toEqual(['Globe']);
    expect(minimal.import('Globe')).toEqual({Globe: GlobeRenderer});
  });

  test('given choreographies next to the other registration maps, when an engine is created, then every kind resolves', async () => {
    // given: a choreography that moves the stage with the action
    await importGsap();
    class StageIntro implements IChoreography {
      build({gsap, element, options, duration}: IChoreographyContext) {
        return gsap
          .timeline()
          .to(element, {opacity: options.opacity, duration, ease: 'none'});
      }
    }
    class GlobeRenderer implements IRenderer<WebGL2RenderingContext> {
      readonly contextType = 'webgl2' as const;
      setup(): void {}
      render(): void {}
      dispose(): void {}
    }
    const importer = new EligiusResourceImporter({
      operations: {recordCall},
      functions: {markStage},
      controllers: {CounterController},
      templates: {layout: '<div id="stage"></div>'},
      json: {settings},
      renderers: {Globe: GlobeRenderer},
      choreographies: {StageIntro},
    });
    const configuration = createConfiguration();
    configuration.timelines[0].timelineActions.push({
      id: 'stage-intro',
      name: 'StageIntro',
      duration: {start: 2, end: 6},
      startOperations: [
        {
          id: 'select-stage',
          systemName: 'selectElement',
          operationData: {selector: '#stage'},
        },
        {
          id: 'run-intro',
          systemName: 'runChoreography',
          operationData: {choreography: 'StageIntro', options: {opacity: 0}},
        },
      ],
      endOperations: [],
    });
    const factory = new EngineFactory(importer, window, {eventbus});

    try {
      // test
      result = factory.createEngine(configuration);
      const {engine, services} = result;
      await engine.init();
      await engine.seek(3);

      // expect: operation, json, function, controller and template were used
      expect(calls).toEqual([{label: 'init', settings, hasEventbus: true}]);
      expect(functionCalls).toHaveLength(1);
      expect(attached).toEqual([eventbus]);
      const stage = document.querySelector<HTMLElement>('#engine-root #stage')!;
      // the choreography at 1 of its 4 seconds
      expect(stage.style.opacity).toBe('0.75');
      expect(services.getImport('Globe')).toBe(GlobeRenderer);
      expect(services.getImport('StageIntro')).toBe(StageIntro);

      // and each name is listed under its own kind only
      expect(importer.getChoreographyNames()).toEqual(['StageIntro']);
      expect(importer.getRendererNames()).toEqual(['Globe']);
      expect(importer.getOperationNames()).not.toContain('StageIntro');
      expect(importer.getControllerNames()).not.toContain('StageIntro');

      // test: the action ends
      await engine.seek(7);
      expect(stage.style.opacity).toBe('');
    } finally {
      await result?.destroy();
      result = undefined;
      factory.destroy();
    }
  });
});
