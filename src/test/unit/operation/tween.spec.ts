import type {IAction} from '@action/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {type ITweenOperationData, tween} from '@operation/tween.ts';
import type {IOperationScope} from '@operation/types.ts';
import {
  createMockAction,
  createMockTimelineAction,
} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {importGsap} from '@util/gsap/gsap-loader.ts';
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

/** Lets every pending import and promise callback run */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

// Runs against the real gsap package (a devDependency).
describe('tween', () => {
  let box: HTMLElement;
  let services: ReturnType<typeof createMockServices>;
  let reportError: ReturnType<
    typeof vi.fn<NonNullable<IEventbus['reportError']>>
  >;

  beforeEach(() => {
    document.body.innerHTML =
      '<div id="root"><p id="box"></p><p id="other"></p></div>';
    box = document.querySelector<HTMLElement>('#box')!;
    services = createServices(0);
    reportError = vi.fn();
  });

  afterEach(() => {
    services.dispose();
    if (gsap.globalTimeline.getChildren().length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  function createServices(position: number) {
    return createMockServices({position, engineRoot: $('#root')});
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
    data: Record<string, unknown>,
    operation = tween
  ) {
    return applyOperation(
      operation,
      {selectedElement: $(box), ...data} as unknown as ITweenOperationData,
      createScope(action)
    );
  }

  describe('with GSAP imported', () => {
    beforeAll(async () => {
      await importGsap();
    });

    test('given only from, when run, then the element animates from it to the authored state', () => {
      run(startAction(), {from: {opacity: 0, ease: 'none'}});

      expect(box.style.opacity).toBe('0');
      services.emitFrame({position: 1, positionDelta: 1});
      expect(box.style.opacity).toBe('0.25');
    });

    test('given only to, when run, then the element animates from the authored state to it', () => {
      box.style.opacity = '0.5';

      run(startAction(), {to: {opacity: 0, ease: 'none'}});

      expect(box.style.opacity).toBe('0.5');
      services.emitFrame({position: 2, positionDelta: 2});
      expect(box.style.opacity).toBe('0.25');
    });

    test('given from and to, when run, then the element animates between the two', () => {
      run(startAction(), {
        from: {opacity: 0.2},
        to: {opacity: 0.6, ease: 'none'},
      });

      expect(box.style.opacity).toBe('0.2');
      services.emitFrame({position: 2, positionDelta: 2});
      expect(box.style.opacity).toBe('0.4');
    });

    test('given no duration, when run in a 4 second action, then the tween lasts 4 seconds', () => {
      run(startAction(2, 6), {
        from: {opacity: 0},
        to: {opacity: 1, ease: 'none'},
      });

      services.emitFrame({position: 5, positionDelta: 1});
      expect(box.style.opacity).toBe('0.75');
      services.emitFrame({position: 6, positionDelta: 1});
      expect(box.style.opacity).toBe('1');
    });

    test('given a duration, when run, then the tween lasts that long', () => {
      run(startAction(), {
        from: {opacity: 0},
        to: {opacity: 1, duration: 2, ease: 'none'},
      });

      services.emitFrame({position: 1, positionDelta: 1});

      expect(box.style.opacity).toBe('0.5');
    });

    test('given an open-ended action, when run without a duration, then it throws and asks for one', () => {
      const action = startAction(0, -1);

      expect(() => run(action, {to: {opacity: 0}})).toThrow(
        /^tween: .*'Show'.*duration/
      );
      expect(() => run(action, {from: {opacity: 0}})).toThrow(/from\.duration/);

      run(action, {from: {opacity: 0, duration: 2, ease: 'none'}});
      services.emitFrame({position: 1, positionDelta: 1});
      expect(box.style.opacity).toBe('0.5');
    });

    test('given keyframes in a list that have durations, when run in an open-ended action, then no other duration is needed', () => {
      run(startAction(0, -1), {
        to: {
          ease: 'none',
          keyframes: [
            {opacity: 0, duration: 0.5},
            {opacity: 1, duration: 0.5},
          ],
        },
      });

      services.emitFrame({position: 0.5, positionDelta: 0.5});
      expect(box.style.opacity).toBe('0');
      services.emitFrame({position: 1, positionDelta: 0.5});
      expect(box.style.opacity).toBe('1');
    });

    test('given a vendor-prefixed name in lower camel case, when the action ends, then nothing is left on the element', () => {
      const action = startAction();
      run(action, {to: {webkitTextStrokeWidth: '4px', ease: 'none'}});
      services.emitFrame({position: 2, positionDelta: 2});
      expect(box.style.cssText).toContain('2px');

      void action.end();

      expect(box.style.cssText).toBe('');
    });

    test('given a position inside the action, when run, then it returns synchronously with the tween rendered at that position', () => {
      services = createServices(3);
      const data = {selectedElement: $(box), from: {opacity: 0, ease: 'none'}};

      const result = applyOperation(
        tween,
        data,
        createScope(startAction(2, 6))
      );

      expect(result).toBe(data);
      expect(box.style.opacity).toBe('0.25');
    });

    test('given a run that ends, when end() is called, then the authored style is back', () => {
      box.style.opacity = '0.8';
      const action = startAction();
      run(action, {to: {opacity: 0}});
      services.emitFrame({position: 4, positionDelta: 4});
      expect(box.style.opacity).toBe('0');

      void action.end();

      expect(box.style.opacity).toBe('0.8');
    });

    test('given start operations of a run that is over, when run, then nothing is built', () => {
      const action = startAction();
      const scope = createScope(action, {runId: action.runId});
      void action.end();
      const data = () => ({selectedElement: $(box), from: {opacity: 0}});

      applyOperation(tween, data(), scope);
      void action.start();
      applyOperation(tween, data(), scope);

      expect(box.style.cssText).toBe('');
    });

    test('given an unknown ease, when run, then it throws with the name and its path', () => {
      const action = startAction();

      expect(() => run(action, {to: {opacity: 0, ease: 'nope'}})).toThrow(
        "tween: to.ease: unknown ease 'nope'"
      );
      expect(() =>
        run(action, {to: {keyframes: [{opacity: 0}, {x: 1, ease: 'nope'}]}})
      ).toThrow("tween: to.keyframes[1].ease: unknown ease 'nope'");
      expect(box.style.cssText).toBe('');
    });

    test('given an event action, an init action or no action, when run, then it throws and names the start operations of a timeline action', () => {
      const message =
        'tween: only works in the start operations of a timeline action';

      expect(() =>
        run(createMockAction() as unknown as IAction, {to: {opacity: 0}})
      ).toThrow(message);
      expect(() => run(undefined, {to: {opacity: 0}})).toThrow(message);
    });

    test('given neither from nor to, when run, then it throws', () => {
      expect(() => run(startAction(), {})).toThrow(/^tween: .*from.*to/);
    });

    test('given from and to with a timing key in from, when run, then it throws and names the key', () => {
      expect(() =>
        run(startAction(), {from: {opacity: 0, duration: 1}, to: {opacity: 1}})
      ).toThrow(/^tween: from\.duration: .*to/);
    });

    test('given a refused var, when run, then it throws with the operation name and the path', () => {
      expect(() =>
        run(startAction(), {to: {keyframes: [{onComplete: 'x'}]}})
      ).toThrow(/^tween: to\.keyframes\[0\]\.onComplete/);
      expect(() => run(startAction(), {to: {remove: 1}})).toThrow(
        /^tween: to\.remove/
      );
    });

    test('given a chain in to.x, when run, then the resolved value is tweened', () => {
      run(startAction(), {
        distance: {far: 40},
        to: {x: '$operationdata.distance.far', ease: 'none'},
      });

      services.emitFrame({position: 4, positionDelta: 4});

      expect(box.style.transform).toContain('40px');
    });

    test('given a chain as the whole value of from, when run, then the resolved vars are tweened', () => {
      run(startAction(), {hidden: {opacity: 0}, from: '$operationdata.hidden'});

      expect(box.style.opacity).toBe('0');
    });

    test('given an empty selection, when run, then it warns and builds nothing', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const action = startAction();

      run(action, {selectedElement: $('#missing'), to: {opacity: 0}});

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/^tween: .*'Show'/);
      expect(action.addRunCleanup).not.toHaveBeenCalled();
    });

    test('given the operation data, when run, then from and to are erased and the configured objects are unchanged', () => {
      const from = {opacity: '$operationdata.start'};
      const to = {ease: 'none', keyframes: [{opacity: 0.5}, {opacity: 1}]};
      const before = JSON.stringify({from, to});

      const result = run(startAction(), {from, to, start: 0});

      expect(Object.keys(result).sort()).toEqual(['selectedElement', 'start']);
      expect(JSON.stringify({from, to})).toBe(before);
    });

    test('given two actions that tween one property, when the second runs, then the conflict is reported once with source tween', () => {
      run(startAction(0, 4, 'First'), {to: {opacity: 0}});

      run(startAction(1, 4, 'Second'), {to: {alpha: 1}});

      expect(reportError).toHaveBeenCalledTimes(1);
      const [error, context] = reportError.mock.calls[0];
      expect((error as Error).message).toMatch(/'First'.*'Second'/);
      expect(context).toEqual({source: 'tween'});
    });

    test('given tweens of two actions on other properties of one element, when both run, then both are shown', () => {
      run(startAction(0, 4, 'First'), {from: {opacity: 0}});
      run(startAction(0, 4, 'Second'), {from: {x: 30}});

      expect(box.style.opacity).toBe('0');
      expect(box.style.transform).toContain('30px');
      expect(reportError).not.toHaveBeenCalled();
    });

    test('given an eventbus without reportError, when a conflict is reported, then it is logged', () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      run(startAction(0, 4, 'First'), {to: {opacity: 0}});

      applyOperation(
        tween,
        {selectedElement: $(box), to: {opacity: 1}},
        createScope(startAction(1, 4, 'Second'), {
          eventbus: {on: vi.fn()} as unknown as IEventbus,
        })
      );

      expect(log).toHaveBeenCalledTimes(1);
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
        import('@operation/tween.ts'),
        import('@util/gsap/gsap-loader.ts'),
      ]);
      expect(loader.getImportedGsap()).toBeUndefined();
      return {tween: operation.tween, loader};
    }

    test('given GSAP is not imported yet, when run, then it returns synchronously and the tween appears once the import resolves', async () => {
      const fresh = await importFresh();

      const result = run(
        startAction(),
        {from: {opacity: 0, ease: 'none'}},
        fresh.tween
      );
      expect(result).not.toBeInstanceOf(Promise);
      expect(box.style.cssText).toBe('');
      services.emitFrame({position: 1, positionDelta: 1});
      await fresh.loader.importGsap();
      await settle();

      expect(box.style.opacity).toBe('0.25');
      expect(reportError).not.toHaveBeenCalled();
    });

    test('given the action ended while GSAP was loading, when the import resolves, then nothing is built', async () => {
      const fresh = await importFresh();
      const action = startAction();
      run(action, {from: {opacity: 0, ease: 'nope'}}, fresh.tween);

      void action.end();
      void action.start();
      await fresh.loader.importGsap();
      await settle();

      expect(box.style.cssText).toBe('');
      expect(reportError).not.toHaveBeenCalled();
    });

    test('given the engine was destroyed while GSAP was loading, when the import resolves, then nothing is built or reported', async () => {
      const fresh = await importFresh();
      run(startAction(), {from: {opacity: 0}}, fresh.tween);

      services.dispose();
      await fresh.loader.importGsap();
      await settle();

      expect(box.style.cssText).toBe('');
      expect(reportError).not.toHaveBeenCalled();
    });

    test('given an unknown ease, when the import resolves, then it is reported and nothing is built', async () => {
      const fresh = await importFresh();

      run(startAction(), {from: {opacity: 0, ease: 'nope'}}, fresh.tween);
      await fresh.loader.importGsap();
      await settle();

      expect(box.style.cssText).toBe('');
      expect(reportError).toHaveBeenCalledTimes(1);
      expect((reportError.mock.calls[0][0] as Error).message).toBe(
        "tween: from.ease: unknown ease 'nope'"
      );
    });

    test('given GSAP cannot be imported, when run, then the operation returns, the authored style stays and the install hint is reported', async () => {
      vi.doMock('gsap', () => {
        throw new Error("Cannot find package 'gsap'");
      });
      const fresh = await importFresh();

      run(startAction(), {from: {opacity: 0}}, fresh.tween);
      await vi.waitFor(() => expect(reportError).toHaveBeenCalled());

      expect(box.style.cssText).toBe('');
      expect(reportError).toHaveBeenCalledTimes(1);
      const [error, context] = reportError.mock.calls[0];
      expect((error as Error).message).toContain('npm install gsap');
      expect(context).toEqual({source: 'tween'});
    });
  });
});
