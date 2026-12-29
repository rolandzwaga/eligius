import type {IAction} from '@action/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {
  type IRunChoreographyOperationData,
  runChoreography,
} from '@operation/run-choreography.ts';
import {tween} from '@operation/tween.ts';
import type {IOperationScope} from '@operation/types.ts';
import {
  createMockAction,
  createMockTimelineAction,
} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {importGsap} from '@util/gsap/gsap-loader.ts';
import type {IChoreography, IChoreographyContext} from '@util/gsap/types.ts';
import {gsap} from 'gsap';
import $ from 'jquery';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest';

type TContext = IChoreographyContext<typeof gsap>;

/** Lets every pending import and promise callback run */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const FADE = {opacity: 1, duration: 4, ease: 'none'};

// Runs against the real gsap package (a devDependency).
describe('runChoreography', () => {
  let chart: HTMLElement;
  let bar: HTMLElement;
  let services: ReturnType<typeof createMockServices>;
  let reportError: ReturnType<
    typeof vi.fn<NonNullable<IEventbus['reportError']>>
  >;
  let build: ReturnType<typeof vi.fn<IChoreography<typeof gsap>['build']>>;
  let instances: number;

  beforeEach(() => {
    document.body.innerHTML =
      '<p class="bar" id="outside"></p><div id="chart"><p class="bar"></p></div><div id="second"></div>';
    chart = document.querySelector<HTMLElement>('#chart')!;
    bar = chart.querySelector<HTMLElement>('.bar')!;
    reportError = vi.fn();
    instances = 0;
    build = vi.fn(({gsap}: TContext) =>
      gsap.timeline().fromTo('.bar', {opacity: 0}, FADE)
    );
    services = createServices(0);
  });

  afterEach(() => {
    services.dispose();
    if (gsap.globalTimeline.getChildren().length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  function createServices(position: number) {
    class Intro implements IChoreography<typeof gsap> {
      constructor() {
        instances++;
      }
      build(context: TContext) {
        return build(context);
      }
    }
    return createMockServices({
      position,
      engineRoot: $(document.body),
      imports: {Intro, helper: () => 1},
    });
  }

  function startAction(start = 0, end = 4, name = 'Show') {
    const action = createMockTimelineAction({start, end}, name, 'timeline');
    void action.start();
    return action;
  }

  function createScope(
    action: IAction | undefined,
    scope: Partial<IOperationScope> = {}
  ): IOperationScope {
    return {
      currentIndex: -1,
      services,
      eventbus: {reportError, on: vi.fn()} as unknown as IEventbus,
      operations: [],
      action,
      ...scope,
    };
  }

  function run(
    action: IAction | undefined,
    data: Record<string, unknown> = {},
    operation = runChoreography
  ) {
    return applyOperation(
      operation,
      {
        selectedElement: $(chart),
        choreography: 'Intro',
        ...data,
      } as unknown as IRunChoreographyOperationData,
      createScope(action)
    );
  }

  describe('with GSAP imported', () => {
    beforeAll(async () => {
      await importGsap();
    });

    test('given a registered class, when run, then build gets the imported gsap, the first selected element, all elements, a frozen copy of options and the action length', () => {
      const second = document.querySelector<HTMLElement>('#second')!;
      const options = {color: 'red', sizes: [{height: 1}]};

      run(startAction(2, 5), {selectedElement: $([chart, second]), options});

      expect(build).toHaveBeenCalledTimes(1);
      const [context] = build.mock.calls[0];
      expect(context.gsap).toBe(gsap);
      expect(context.element).toBe(chart);
      expect(context.elements).toEqual([chart, second]);
      expect(context.duration).toBe(3);
      expect(context.options).toEqual(options);
      expect(context.options).not.toBe(options);
      const sizes = context.options.sizes as typeof options.sizes;
      expect(Object.isFrozen(context.options)).toBe(true);
      expect(Object.isFrozen(sizes)).toBe(true);
      expect(Object.isFrozen(sizes[0])).toBe(true);
      expect(Object.isFrozen(options.sizes[0])).toBe(false);
    });

    test('given reduced motion, when run, then build is told and what moves jumps to its end; with keepMotion it moves', () => {
      services = createServices(1);
      services.prefersReducedMotion.mockReturnValue(true);
      build.mockImplementation(({element}) =>
        gsap.fromTo(
          element,
          {width: '0px'},
          {width: '100px', duration: 4, ease: 'none'}
        )
      );
      const action = startAction();

      run(action);
      expect(build.mock.calls[0][0].reducedMotion).toBe(true);
      expect(chart.style.width).toBe('100px');
      void action.end();

      const result = run(startAction(), {keepMotion: true});
      expect(build.mock.calls[1][0].reducedMotion).toBe(true);
      expect(chart.style.width).toBe('25px');
      expect(result).not.toHaveProperty('keepMotion');
    });

    test('given an open-ended action and no options, when run, then the duration is undefined and the options are empty', () => {
      run(startAction(2, -1));

      const [context] = build.mock.calls[0];
      expect(context.duration).toBeUndefined();
      expect(context.options).toEqual({});
    });

    test('given selector text in build, when run, then only elements inside the selected element match', () => {
      run(startAction());

      expect(bar.style.opacity).toBe('0');
      expect(document.querySelector('#outside')?.outerHTML).toBe(
        '<p class="bar" id="outside"></p>'
      );
    });

    test('given frames, when the position changes, then the choreography follows the seconds since the action start', () => {
      services = createServices(3);

      run(startAction(2, 6));

      expect(bar.style.opacity).toBe('0.25');
      services.emitFrame({position: 5, positionDelta: 2});
      expect(bar.style.opacity).toBe('0.75');
      services.emitFrame({position: 4, positionDelta: -1});
      expect(bar.style.opacity).toBe('0.5');
    });

    test('given a timeline with call() and onComplete, when scrubbed both ways, then no callback fires', () => {
      const callback = vi.fn();
      build.mockImplementation(({gsap}) =>
        gsap
          .timeline({onComplete: callback, onUpdate: callback})
          .call(callback)
          .to('.bar', {opacity: 0, duration: 1, onComplete: callback})
          .call(callback)
      );
      const action = startAction();
      run(action);

      for (const position of [0.5, 2, 0.2, 0, 3]) {
        services.emitFrame({position, positionDelta: 1});
      }
      void action.end();

      expect(callback).not.toHaveBeenCalled();
    });

    test('given an unknown name, when run, then it throws with a did-you-mean', () => {
      const importer = new EligiusResourceImporter({
        choreographies: {
          ChartIntro: class {
            build() {
              return gsap.timeline();
            }
          },
        },
      });
      services.getImport.mockImplementation(
        name => importer.import(name)[name]
      );

      expect(() => run(startAction(), {choreography: 'ChartIntor'})).toThrow(
        /^runChoreography: could not retrieve choreography 'ChartIntor'.*ChartIntro/
      );
    });

    test('given a name of something else, when run, then it throws and says where to register a choreography', () => {
      expect(() => run(startAction(), {choreography: 'helper'})).toThrow(
        /^runChoreography: 'helper' is not a choreography: .*choreographies/
      );
    });

    test.each([[undefined], [''], [{}]])(
      'given %j as the name, when run, then it throws and asks for one',
      choreography => {
        expect(() => run(startAction(), {choreography})).toThrow(
          /^runChoreography: .*'choreography'/
        );
      }
    );

    test('given build throws after creating a tween, when run, then the element is restored and the error names the choreography', () => {
      const authored = chart.outerHTML;
      build.mockImplementation(({gsap}) => {
        gsap.from('.bar', {opacity: 0, x: 10});
        throw new Error('no data');
      });
      const action = startAction();

      expect(() => run(action)).toThrow(
        "runChoreography: choreography 'Intro' could not be built: no data"
      );

      expect(chart.outerHTML).toBe(authored);
      expect(reportError).not.toHaveBeenCalled();
      services.emitFrame({position: 1, positionDelta: 1});
      expect(chart.outerHTML).toBe(authored);
    });

    test('given a value function that throws while GSAP renders, when run, then the element is restored and the error names the choreography', () => {
      const authored = chart.outerHTML;
      build.mockImplementation(({gsap}) =>
        gsap
          .timeline()
          .to('.bar', {opacity: 0})
          .to('.bar', {
            x: () => {
              throw new Error('no width');
            },
          })
      );

      expect(() => run(startAction())).toThrow(
        "runChoreography: choreography 'Intro' could not be built: no width"
      );

      expect(chart.outerHTML).toBe(authored);
    });

    test('given a constructor that throws, when run, then the error names the choreography', () => {
      services.getImport.mockReturnValue(
        class {
          constructor() {
            throw new Error('no canvas');
          }
          build() {}
        }
      );

      expect(() => run(startAction())).toThrow(
        "runChoreography: choreography 'Intro' could not be built: no canvas"
      );
    });

    test('given build returns undefined, when run, then it throws and explains the contract', () => {
      build.mockReturnValue(undefined as any);

      expect(() => run(startAction())).toThrow(
        /^runChoreography: choreography 'Intro' did not return a GSAP animation/
      );
    });

    test('given the action ends, when end() returns, then the choreography is reverted and gsap.globalTimeline has no children', () => {
      const authored = chart.outerHTML;
      const action = startAction();
      run(action);
      services.emitFrame({position: 2, positionDelta: 2});
      expect(bar.style.opacity).toBe('0.5');

      void action.end();

      expect(chart.outerHTML).toBe(authored);
      expect(gsap.globalTimeline.getChildren()).toEqual([]);
    });

    test('given an action that runs twice, when run, then every run has a new instance', () => {
      const action = startAction();
      run(action);
      void action.end();
      void action.start();

      run(action);

      expect(instances).toBe(2);
    });

    test('given start operations of a run that is over, when run, then nothing is built', () => {
      const action = startAction();
      const scope = createScope(action, {runId: action.runId});
      void action.end();
      void action.start();

      applyOperation(
        runChoreography,
        {selectedElement: $(chart), choreography: 'Intro'},
        scope
      );

      expect(build).not.toHaveBeenCalled();
    });

    test('given an event action or no action, when run, then it throws and names the start operations of a timeline action', () => {
      const message =
        'runChoreography: only works in the start operations of a timeline action';

      expect(() => run(createMockAction() as unknown as IAction)).toThrow(
        message
      );
      expect(() => run(undefined)).toThrow(message);
    });

    test('given an empty selection, when run, then it warns and builds nothing', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      run(startAction(), {selectedElement: $('#missing')});

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/^runChoreography: .*'Show'/);
      expect(build).not.toHaveBeenCalled();
    });

    test('given chains in options, when run, then build gets the resolved values and live objects by reference', () => {
      const link = document.createElement('a');

      run(startAction(), {
        theme: {main: 'blue'},
        link,
        options: {
          color: '$operationdata.theme.main',
          parts: ['$operationdata.theme'],
          link: '$operationdata.link',
        },
      });

      const {options} = build.mock.calls[0][0];
      expect(options).toEqual({color: 'blue', parts: [{main: 'blue'}], link});
      expect(options.link).toBe(link);
      expect(Object.isFrozen(link)).toBe(false);
    });

    test.each([
      ['{"__proto__": {"a": 1}}', /options\.__proto__/],
      ['{"list": [{"constructor": 1}]}', /options\.list\[0\]\.constructor/],
      ['{"a-b": {"prototype": 1}}', /options\['a-b'\]\.prototype/],
    ])(
      'given the options %s, when run, then it throws and names the key',
      (json, path) => {
        const options = JSON.parse(json);
        const attempt = () => run(startAction(), {options});

        expect(attempt).toThrow(path);
        expect(attempt).toThrow(/^runChoreography: .*prototype/);
        expect(build).not.toHaveBeenCalled();
      }
    );

    test.each([[null], ['text'], [[1]], [5]])(
      'given %j as options, when run, then it throws',
      options => {
        expect(() => run(startAction(), {options})).toThrow(
          /^runChoreography: options must be an object/
        );
      }
    );

    test('given options that contain themselves, when run, then build gets a frozen copy that does too', () => {
      const loop: Record<string, unknown> = {};
      loop.self = loop;

      run(startAction(), {loop, options: {loop: '$operationdata.loop'}});

      const copy = build.mock.calls[0][0].options.loop as typeof loop;
      expect(copy).not.toBe(loop);
      expect(copy.self).toBe(copy);
      expect(Object.isFrozen(copy)).toBe(true);
    });

    test('given the operation data, when run, then choreography and options are erased', () => {
      const result = run(startAction(), {options: {a: 1}, other: 2});

      expect(Object.keys(result).sort()).toEqual(['other', 'selectedElement']);
    });

    test('given a tween of an earlier action inside the element, when run, then the conflict is reported with source runChoreography and the choreography is built when that action ends', () => {
      const first = startAction(0, 4, 'First');
      applyOperation(
        tween,
        {selectedElement: $(bar), to: {x: 5}},
        createScope(first)
      );

      run(startAction(1, 4, 'Second'));

      expect(build).not.toHaveBeenCalled();
      expect(reportError).toHaveBeenCalledTimes(1);
      const [error, context] = reportError.mock.calls[0];
      expect((error as Error).message).toMatch(
        /^runChoreography: the tween of action 'First' and the choreography of action 'Second' both write /
      );
      expect((error as Error).message).toContain('inside the choreography');
      expect(context).toEqual({source: 'runChoreography'});

      void first.end();
      expect(build).toHaveBeenCalledTimes(1);
      expect(bar.style.opacity).toBe('0');
    });

    test('given a tween on the second selected element, when both actions are active and end one after the other, then the conflict is reported and every element is given back', () => {
      const second = document.querySelector<HTMLElement>('#second')!;
      second.style.opacity = '0.8';
      build.mockImplementation(({gsap, elements}) =>
        gsap.to([...elements], {opacity: 0, duration: 5, ease: 'none'})
      );
      const first = startAction(0, 5, 'First');
      run(first, {selectedElement: $([chart, second])});
      services.emitFrame({position: 3, positionDelta: 3});
      const other = startAction(3, 8, 'Second');

      applyOperation(
        tween,
        {selectedElement: $(second), to: {opacity: 1}},
        createScope(other)
      );

      expect(reportError).toHaveBeenCalledTimes(1);
      expect(Number(second.style.opacity)).toBeCloseTo(0.32);
      void first.end();
      void other.end();
      expect(second.outerHTML).toBe(
        '<div id="second" style="opacity: 0.8;"></div>'
      );
    });

    test('given two choreographies whose first elements differ, when they share another selected element, then only the first one is built', () => {
      const [outside, second] = ['#outside', '#second'].map(
        selector => document.querySelector<HTMLElement>(selector)!
      );
      run(startAction(0, 4, 'First'), {selectedElement: $([chart, second])});

      run(startAction(1, 4, 'Second'), {
        selectedElement: $([outside, second]),
      });

      expect(build).toHaveBeenCalledTimes(1);
      expect(reportError).toHaveBeenCalledTimes(1);
      expect((reportError.mock.calls[0][0] as Error).message).toMatch(
        /^runChoreography: the choreographies of actions 'First' and 'Second' both write every property /
      );
    });

    test('given a choreography that waited, when it cannot be built later, then the error is reported once and nothing is thrown', () => {
      build.mockImplementation(() => {
        throw new Error('no data');
      });
      const first = startAction(0, 4, 'First');
      applyOperation(
        tween,
        {selectedElement: $(bar), to: {x: 5}},
        createScope(first)
      );
      run(startAction(1, 4, 'Second'));
      reportError.mockClear();

      void first.end();

      expect(reportError).toHaveBeenCalledTimes(1);
      expect((reportError.mock.calls[0][0] as Error).message).toContain(
        "choreography 'Intro'"
      );
    });
  });

  // A fresh copy of the operation and the loader, which has imported nothing
  describe('without GSAP imported', () => {
    beforeEach(() => {
      vi.resetModules();
    });

    afterEach(() => {
      vi.doUnmock('gsap');
    });

    async function importFresh() {
      const [operation, loader] = await Promise.all([
        import('@operation/run-choreography.ts'),
        import('@util/gsap/gsap-loader.ts'),
      ]);
      expect(loader.getImportedGsap()).toBeUndefined();
      return {runChoreography: operation.runChoreography, loader};
    }

    test('given GSAP is not imported yet, when run, then it returns synchronously and the choreography appears once the import resolves', async () => {
      const fresh = await importFresh();

      const result = run(startAction(), {}, fresh.runChoreography);
      expect(result).not.toBeInstanceOf(Promise);
      expect(build).not.toHaveBeenCalled();
      services.emitFrame({position: 1, positionDelta: 1});
      await fresh.loader.importGsap();
      await settle();

      expect(bar.style.opacity).toBe('0.25');
      expect(reportError).not.toHaveBeenCalled();
    });

    test('given GSAP is not imported yet, when the name or the options are wrong, then it throws synchronously', async () => {
      const fresh = await importFresh();

      expect(() =>
        run(startAction(), {choreography: 'Nope'}, fresh.runChoreography)
      ).toThrow(/^runChoreography: .*'Nope'/);
      expect(() =>
        run(startAction(), {options: 5}, fresh.runChoreography)
      ).toThrow(/^runChoreography: options/);
    });

    test('given the action ended while GSAP was loading, when the import resolves, then nothing is built', async () => {
      const fresh = await importFresh();
      const action = startAction();
      run(action, {}, fresh.runChoreography);

      void action.end();
      void action.start();
      await fresh.loader.importGsap();
      await settle();

      expect(build).not.toHaveBeenCalled();
      expect(reportError).not.toHaveBeenCalled();
    });

    test('given build throws, when the import resolves, then the error is reported once', async () => {
      const fresh = await importFresh();
      build.mockImplementation(() => {
        throw new Error('no data');
      });

      run(startAction(), {}, fresh.runChoreography);
      await fresh.loader.importGsap();
      await settle();

      expect(reportError).toHaveBeenCalledTimes(1);
      const [error, context] = reportError.mock.calls[0];
      expect((error as Error).message).toContain("choreography 'Intro'");
      expect(context).toEqual({source: 'runChoreography'});
    });

    test('given GSAP cannot be imported, when run, then the operation returns and the install hint is reported', async () => {
      vi.doMock('gsap', () => {
        throw new Error("Cannot find package 'gsap'");
      });
      const fresh = await importFresh();

      run(startAction(), {}, fresh.runChoreography);
      await vi.waitFor(() => expect(reportError).toHaveBeenCalled());

      expect(reportError).toHaveBeenCalledTimes(1);
      const [error, context] = reportError.mock.calls[0];
      expect((error as Error).message).toContain('npm install gsap');
      expect(context).toEqual({source: 'runChoreography'});
    });
  });
});
