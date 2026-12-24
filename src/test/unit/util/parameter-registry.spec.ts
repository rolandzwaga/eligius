import {
  createMockTimelineAction,
  type TMockTimelineAction,
} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import type {TEasingName} from '@util/easing.ts';
import {ParameterRegistry} from '@util/parameter-registry.ts';
import {beforeEach, describe, expect, type Mock, test, vi} from 'vitest';
import type {
  IFrameInfo,
  IFrameSubscriptionOptions,
  IParameterTarget,
  TFrameHandler,
  TParameterValue,
} from '@/types.ts';

type TTarget = IParameterTarget & {
  setParameter: Mock<(name: string, value: TParameterValue) => void>;
};

function createTarget(parameterNames?: readonly string[]): TTarget {
  return {
    setParameter: vi.fn<(name: string, value: TParameterValue) => void>(),
    ...(parameterNames ? {parameterNames} : {}),
  };
}

interface ITestContext {
  registry: ParameterRegistry;
  services: ReturnType<typeof createMockServices>;
  onFrame: Mock<
    (handler: TFrameHandler, options?: IFrameSubscriptionOptions) => () => void
  >;
  removers: Mock<() => void>[];
  requestFrame: Mock<() => void>;
  timelineUri: {value: string};
  emitFrame(partial?: Partial<IFrameInfo>): IFrameInfo;
}

function setup(): ITestContext {
  const services = createMockServices();
  const removers: Mock<() => void>[] = [];
  const onFrame = vi.fn(
    (handler: TFrameHandler, options?: IFrameSubscriptionOptions) => {
      const remover = vi.fn(services.onFrame(handler, options));
      removers.push(remover);
      return remover;
    }
  );
  const requestFrame = vi.fn();
  const timelineUri = {value: 'timeline'};
  const registry = new ParameterRegistry({
    onFrame,
    requestFrame,
    getTimelineUri: () => timelineUri.value,
  });
  return {
    registry,
    services,
    onFrame,
    removers,
    requestFrame,
    timelineUri,
    emitFrame: partial =>
      services.emitFrame({duration: 20, cause: 'frame', ...partial}),
  };
}

async function startAction(
  duration = {start: 0, end: 10}
): Promise<TMockTimelineAction> {
  const action = createMockTimelineAction(duration);
  await action.start();
  return action;
}

function bindTo(
  ctx: ITestContext,
  action: TMockTimelineAction,
  overrides: {
    target?: string;
    parameter?: string;
    from?: number | readonly number[];
    to?: number | readonly number[];
    easing?: TEasingName;
  } = {}
) {
  return ctx.registry.bind({
    target: 't',
    parameter: 'p',
    from: 0,
    to: 10,
    easing: 'linear',
    action,
    runId: action.runId,
    ...overrides,
  });
}

describe('ParameterRegistry', () => {
  let ctx: ITestContext;

  beforeEach(() => {
    ctx = setup();
  });

  describe('register, find and set', () => {
    test('given a registered target, when found by name, then it is returned', () => {
      const target = createTarget();
      ctx.registry.register('t', target);

      expect(ctx.registry.find('t')).toBe(target);
      expect(ctx.registry.find('other')).toBeUndefined();
    });

    test('given register(x) twice, then the second throws naming x', () => {
      ctx.registry.register('x', createTarget());

      expect(() => ctx.registry.register('x', createTarget())).toThrow(/'x'/);
    });

    test('given a target without setParameter, when registered, then it throws', () => {
      expect(() =>
        ctx.registry.register('x', {} as unknown as IParameterTarget)
      ).toThrow(/setParameter/);
    });

    test('given a registered target, when its remover is called twice, then it is unregistered and a new target can use the name', () => {
      const off = ctx.registry.register('x', createTarget());
      off();
      const other = createTarget();
      ctx.registry.register('x', other);
      off();

      expect(ctx.registry.find('x')).toBe(other);
    });

    test('given a registered target, when set() is called, then setParameter receives the value', () => {
      const target = createTarget();
      ctx.registry.register('t', target);

      ctx.registry.set('t', 'speed', 2);

      expect(target.setParameter).toHaveBeenCalledWith('speed', 2);
    });

    test('given a target named globe, when set() names glob, then it throws suggesting globe', () => {
      ctx.registry.register('globe', createTarget());

      expect(() => ctx.registry.set('glob', 'p', 1)).toThrow(
        /'glob'.*Did you mean 'globe'\?/
      );
    });

    test("given a target with parameterNames ['a'], when set('t', 'b', 1) is called, then it throws suggesting 'a'", () => {
      const target = createTarget(['a']);
      ctx.registry.register('t', target);

      expect(() => ctx.registry.set('t', 'b', 1)).toThrow(
        /'b'.*Did you mean 'a'\?/
      );
      expect(target.setParameter).not.toHaveBeenCalled();
    });

    test("given a target with parameterNames [], when set('t', 'x', 1) is called, then it throws \"Parameter target 't' has no parameters.\"", () => {
      const target = createTarget([]);
      ctx.registry.register('t', target);

      expect(() => ctx.registry.set('t', 'x', 1)).toThrow(
        "Parameter target 't' has no parameters."
      );
      expect(target.setParameter).not.toHaveBeenCalled();
      expect(ctx.requestFrame).not.toHaveBeenCalled();
    });

    test('given a registered target and no frame in progress, when set() writes a value, then requestFrame is called once, after setParameter', () => {
      const target = createTarget();
      ctx.registry.register('t', target);

      ctx.registry.set('t', 'p', 1);

      expect(ctx.requestFrame).toHaveBeenCalledOnce();
      expect(target.setParameter).toHaveBeenCalledOnce();
      expect(target.setParameter.mock.invocationCallOrder[0]).toBeLessThan(
        ctx.requestFrame.mock.invocationCallOrder[0]
      );
    });

    test('given a target whose setParameter throws, when set() is called, then requestFrame is not called', () => {
      const target = createTarget();
      target.setParameter.mockImplementation(() => {
        throw new Error('boom');
      });
      ctx.registry.register('t', target);

      expect(() => ctx.registry.set('t', 'p', 1)).toThrow('boom');
      expect(ctx.requestFrame).not.toHaveBeenCalled();
    });

    test('given a binding whose target forwards each write to registry.set on a second target, when a frame is emitted, then that set does not call requestFrame', async () => {
      const second = createTarget();
      ctx.registry.register('second', second);
      const forwarding = createTarget();
      forwarding.setParameter.mockImplementation((name, value) =>
        ctx.registry.set('second', name, value)
      );
      ctx.registry.register('t', forwarding);
      bindTo(ctx, await startAction());
      ctx.requestFrame.mockClear();

      ctx.emitFrame({position: 5, positionDelta: 0.1});

      expect(second.setParameter).toHaveBeenCalledExactlyOnceWith('p', 5);
      expect(ctx.requestFrame).not.toHaveBeenCalled();
    });
  });

  describe('bind', () => {
    test('given a target and a binding 0 to 10 over [0,10) with linear easing, when a frame at 5 is emitted, then setParameter receives 5', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction());

      ctx.emitFrame({position: 5, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 5);
    });

    test('given a binding with easing easeInQuad, when a frame at 5 of [0,10) arrives, then setParameter receives 2.5', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction(), {easing: 'easeInQuad'});

      ctx.emitFrame({position: 5, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledWith('p', 2.5);
    });

    test('given an array binding, when two frames arrive, then the target receives the same reused array with the interpolated values', async () => {
      const values: number[][] = [];
      const arrays: unknown[] = [];
      ctx.registry.register('t', {
        setParameter: (_name, value) => {
          arrays.push(value);
          values.push([...(value as number[])]);
        },
      });
      const from = [0, 0];
      const to = [2, 4];
      bindTo(ctx, await startAction(), {from, to});

      ctx.emitFrame({position: 5, positionDelta: 0.1});
      ctx.emitFrame({position: 10 * 0.25, positionDelta: 0.1});

      expect(values).toEqual([
        [1, 2],
        [0.5, 1],
      ]);
      expect(arrays[0]).toBe(arrays[1]);
      expect(from).toEqual([0, 0]);
      expect(to).toEqual([2, 4]);
    });

    test("given no bindings, when a binding is added and later removed, then onFrame was subscribed once with phase 'update' and its remover was called once", async () => {
      const off = bindTo(ctx, await startAction());
      off();
      off();

      expect(ctx.onFrame).toHaveBeenCalledOnce();
      expect(ctx.onFrame.mock.calls[0][1]).toEqual({phase: 'update'});
      expect(ctx.removers).toHaveLength(1);
      expect(ctx.removers[0]).toHaveBeenCalledOnce();
      expect(ctx.registry.bindingCount).toBe(0);
    });

    test('given two bindings, when the first is removed, then the frame subscription stays until the second is removed', async () => {
      const action = await startAction();
      const off1 = bindTo(ctx, action);
      const off2 = bindTo(ctx, action, {parameter: 'q'});

      off1();
      expect(ctx.removers[0]).not.toHaveBeenCalled();
      off2();

      expect(ctx.onFrame).toHaveBeenCalledOnce();
      expect(ctx.removers[0]).toHaveBeenCalledOnce();
    });

    test('given a removed binding, when a frame arrives, then nothing is written', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action, {parameter: 'q'});
      const off = bindTo(ctx, action);
      off();

      ctx.emitFrame({position: 5, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('q', 5);
    });

    test('given bind() while nothing plays, then requestFrame is called', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action, {parameter: 'first'});
      ctx.emitFrame({position: 3, cause: 'pause', playing: false});
      ctx.requestFrame.mockClear();

      bindTo(ctx, action);

      expect(ctx.requestFrame).toHaveBeenCalledOnce();
    });

    test('given the first binding, when it subscribes to frames, then requestFrame is not called because the new subscription gets a frame', async () => {
      bindTo(ctx, await startAction());

      expect(ctx.onFrame).toHaveBeenCalledOnce();
      expect(ctx.requestFrame).not.toHaveBeenCalled();
    });

    test('given frames that are playing, when bind() is called, then requestFrame is not called', async () => {
      ctx.registry.register('t', createTarget());
      const action = await startAction();
      bindTo(ctx, action, {parameter: 'first'});
      ctx.emitFrame({position: 3, positionDelta: 0.1, playing: true});

      bindTo(ctx, action);

      expect(ctx.requestFrame).not.toHaveBeenCalled();
    });

    test('given an unknown easing, when bound, then it throws naming the easing', async () => {
      const action = await startAction();

      expect(() =>
        bindTo(ctx, action, {easing: 'easeInOutQuart' as TEasingName})
      ).toThrow(/'easeInOutQuart'/);
      expect(ctx.onFrame).not.toHaveBeenCalled();
    });

    test('given from [0,0] and to [1], when bound, then it throws about equal lengths', async () => {
      const action = await startAction();

      expect(() => bindTo(ctx, action, {from: [0, 0], to: [1]})).toThrow(
        /same length/
      );
    });

    test('given from 0 and to [1], when bound, then it throws', async () => {
      const action = await startAction();

      expect(() => bindTo(ctx, action, {from: 0, to: [1]})).toThrow(
        /numbers or number arrays/
      );
    });
  });

  describe('run-keyed release', () => {
    test('given a binding whose action was ended and restarted before a frame (runId changed), when the next frame arrives, then the old binding is dropped and only the new binding writes', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action, {from: 100, to: 200});
      await action.end();
      await action.start();
      bindTo(ctx, action);

      ctx.emitFrame({position: 0.5, cause: 'loop', jump: true});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 0.5);
      expect(ctx.registry.bindingCount).toBe(1);
    });

    test('given 1000 end-and-restart cycles each followed by a re-bind and a frame, then the registry holds one binding', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action);
      ctx.emitFrame({position: 0, cause: 'start'});

      for (let i = 0; i < 1000; i++) {
        await action.end();
        await action.start();
        bindTo(ctx, action);
        ctx.emitFrame({position: 0.05, cause: 'loop', jump: true});
      }

      expect(ctx.registry.bindingCount).toBe(1);
      expect(ctx.onFrame).toHaveBeenCalledOnce();
      expect(target.setParameter).not.toHaveBeenCalledWith('p', 10);
    });

    test('given a binding whose action ended on the same timeline at position 12 for range [0,10), when the next frame arrives, then setParameter receives the to value once and the binding is dropped', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action);
      await action.end();

      ctx.emitFrame({position: 12, positionDelta: 0.1});
      ctx.emitFrame({position: 12.1, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 10);
      expect(ctx.registry.bindingCount).toBe(0);
      expect(ctx.removers[0]).toHaveBeenCalledOnce();
    });

    test('given a released binding whose target was unregistered before the next frame, when that frame arrives, then nothing is written, nothing is logged and the binding is dropped', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const target = createTarget();
      const unregister = ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action);
      ctx.emitFrame({position: 5, positionDelta: 0.1});
      target.setParameter.mockClear();
      await action.end();
      unregister();

      ctx.emitFrame({position: 10, positionDelta: 0.1});

      expect(target.setParameter).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      expect(ctx.registry.bindingCount).toBe(0);
      expect(ctx.removers[0]).toHaveBeenCalledOnce();
    });

    test('given a released binding of an unregistered target that logged nothing, when a later active binding of that target waits for it, then that binding still warns once', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const unregister = ctx.registry.register('t', createTarget());
      const first = await startAction();
      bindTo(ctx, first);
      await first.end();
      unregister();
      ctx.emitFrame({position: 10, positionDelta: 0.1});

      bindTo(ctx, await startAction({start: 10, end: 20}));
      ctx.emitFrame({position: 11, positionDelta: 0.1});

      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain('registered yet');
    });

    test('given a binding whose action ended through a backward seek, when the seek frame arrives before the range, then setParameter receives the from value', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction({start: 4, end: 8});
      bindTo(ctx, action);
      await action.end();

      ctx.emitFrame({position: 1, cause: 'seek', jump: true});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 0);
    });

    test('given a binding whose action ended through a switch, when the next frame has another timelineUri, then nothing is written and the binding is dropped', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action);
      await action.end();

      ctx.emitFrame({
        position: 0,
        cause: 'switch',
        jump: true,
        timelineUri: 'other',
      });

      expect(target.setParameter).not.toHaveBeenCalled();
      expect(ctx.registry.bindingCount).toBe(0);
    });

    test('given a binding made while the action was already inactive, when the next frame arrives, then it writes the value for that position once and is dropped', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      await action.end();
      bindTo(ctx, action);

      ctx.emitFrame({position: 11, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 10);
      expect(ctx.registry.bindingCount).toBe(0);
    });

    test('given an active earlier binding A [0,10] 0->1 and a later binding B [2,4] 5->6 on one parameter, when B ends and a seek frame at 4.5 arrives, then A writes 0.45 and B writes nothing', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const a = await startAction({start: 0, end: 10});
      bindTo(ctx, a, {from: 0, to: 1});
      const b = await startAction({start: 2, end: 4});
      bindTo(ctx, b, {from: 5, to: 6});
      ctx.emitFrame({position: 3, positionDelta: 0.1});
      expect(target.setParameter).toHaveBeenLastCalledWith('p', 5.5);
      target.setParameter.mockClear();

      // test
      await b.end();
      ctx.emitFrame({position: 4.5, cause: 'seek', jump: true, playing: false});
      ctx.emitFrame({position: 4.5, positionDelta: 0, playing: false});

      // expect: the active binding is the only driver; B's terminal 6 never shows
      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 0.45);
      expect(ctx.registry.bindingCount).toBe(1);
    });

    test("given a later binding B that ends while an earlier binding A stays active, when the pause frame arrives, then A's value is written last", async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const a = await startAction({start: 0, end: 10});
      bindTo(ctx, a, {from: 0, to: 1});
      const b = await startAction({start: 2, end: 4});
      bindTo(ctx, b, {from: 5, to: 6});
      ctx.emitFrame({position: 3.5, positionDelta: 0.1});

      // test
      await b.end();
      ctx.emitFrame({position: 4.5, cause: 'pause', playing: false});
      ctx.emitFrame({position: 4.5, positionDelta: 0, playing: false});

      // expect
      expect(target.setParameter).toHaveBeenLastCalledWith('p', 0.45);
      expect(target.setParameter).not.toHaveBeenCalledWith('p', 6);
    });

    test("given an earlier binding B that ends while a later binding A stays active, when a 'frame' frame with positionDelta 0 arrives, then B's release value is not written over A", async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const b = await startAction({start: 2, end: 4});
      bindTo(ctx, b, {from: 5, to: 6});
      const a = await startAction({start: 0, end: 10});
      bindTo(ctx, a, {from: 0, to: 1});
      ctx.emitFrame({position: 3, positionDelta: 0.1});
      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 0.3);
      target.setParameter.mockClear();

      // test
      await b.end();
      ctx.emitFrame({position: 3, positionDelta: 0});

      // expect
      expect(target.setParameter).not.toHaveBeenCalled();
      expect(ctx.registry.bindingCount).toBe(1);
    });

    test('given an active binding of timeline main, when a frame of another timeline arrives, then nothing is written and the binding is dropped', async () => {
      ctx.timelineUri.value = 'main';
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = createMockTimelineAction({start: 0, end: 10}, 'q', 'main');
      await action.start();
      bindTo(ctx, action);
      ctx.emitFrame({position: 5, positionDelta: 0.1, timelineUri: 'main'});
      target.setParameter.mockClear();

      // test: the switch committed while the action is still active
      ctx.emitFrame({
        position: 3,
        cause: 'switch',
        jump: true,
        timelineUri: 'other',
      });
      ctx.emitFrame({position: 3.1, positionDelta: 0.1, timelineUri: 'other'});
      await action.end();
      ctx.emitFrame({position: 3.2, positionDelta: 0.1, timelineUri: 'other'});

      // expect
      expect(target.setParameter).not.toHaveBeenCalled();
      expect(ctx.registry.bindingCount).toBe(0);
    });

    test("given an action of timeline main bound while the engine's current timeline is other, when the action ends and a frame of main arrives, then the release writes for main", async () => {
      ctx.timelineUri.value = 'other';
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = createMockTimelineAction({start: 0, end: 10}, 'q', 'main');
      await action.start();
      bindTo(ctx, action);
      await action.end();

      // test
      ctx.emitFrame({position: 12, positionDelta: 0.1, timelineUri: 'main'});

      // expect: the binding belongs to the action's own timeline
      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 10);
    });

    test("given an action of timeline main bound while the engine's current timeline is other, when a frame of other arrives, then nothing is written", async () => {
      ctx.timelineUri.value = 'other';
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = createMockTimelineAction({start: 0, end: 10}, 'q', 'main');
      await action.start();
      bindTo(ctx, action);

      // test
      ctx.emitFrame({position: 5, positionDelta: 0.1, timelineUri: 'other'});

      // expect
      expect(target.setParameter).not.toHaveBeenCalled();
      expect(ctx.registry.bindingCount).toBe(0);
    });

    test('given a binding made on timeline main, when the timeline uri was read at bind time, then a later frame of main writes on release', async () => {
      ctx.timelineUri.value = 'main';
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action);
      await action.end();

      ctx.emitFrame({position: 12, positionDelta: 0.1, timelineUri: 'main'});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 10);
    });
  });

  describe('evaluation', () => {
    test("given a frame with cause 'frame' and positionDelta 0 after the first evaluation, then nothing is written", async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction());
      ctx.emitFrame({position: 5, positionDelta: 0.1});
      target.setParameter.mockClear();

      ctx.emitFrame({position: 5, positionDelta: 0});

      expect(target.setParameter).not.toHaveBeenCalled();
    });

    test("given a fresh binding, when a frame with cause 'frame' and positionDelta 0 arrives, then it is evaluated", async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction());

      ctx.emitFrame({position: 5, positionDelta: 0});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 5);
    });

    test("given an evaluated binding, when an 'invalidate' frame with positionDelta 0 arrives, then it is evaluated again", async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction());
      ctx.emitFrame({position: 5, positionDelta: 0.1});
      target.setParameter.mockClear();

      ctx.emitFrame({position: 5, cause: 'invalidate', playing: false});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 5);
    });

    describe('set() on an animated parameter', () => {
      test.each([
        {
          name: 'paused (an invalidate frame)',
          frame: {cause: 'invalidate', playing: false},
        },
        {
          name: 'playing at rest (a plain frame)',
          frame: {cause: 'frame', playing: true},
        },
      ] as const)(
        'given an evaluated binding and a set() on its parameter, when the next frame arrives with the position unchanged ($name), then the set value is kept',
        async ({frame}) => {
          const target = createTarget();
          ctx.registry.register('t', target);
          bindTo(ctx, await startAction());
          ctx.emitFrame({position: 5, positionDelta: 0.1});
          ctx.registry.set('t', 'p', 99);
          target.setParameter.mockClear();

          ctx.emitFrame({position: 5, positionDelta: 0, ...frame});

          expect(target.setParameter).not.toHaveBeenCalled();
        }
      );

      test('given a set() on an animated parameter while paused, when the position then moves, then the binding writes again', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        bindTo(ctx, await startAction());
        ctx.emitFrame({position: 5, positionDelta: 0.1});
        ctx.registry.set('t', 'p', 99);
        ctx.emitFrame({position: 5, cause: 'invalidate', playing: false});
        target.setParameter.mockClear();

        ctx.emitFrame({position: 6, positionDelta: 1});

        expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 6);
      });

      test('given a set() on an animated parameter, when a seek frame arrives at the same position, then the binding writes again', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        bindTo(ctx, await startAction());
        ctx.emitFrame({position: 5, positionDelta: 0.1});
        ctx.registry.set('t', 'p', 99);
        target.setParameter.mockClear();

        ctx.emitFrame({position: 5, cause: 'seek', jump: true, playing: false});

        expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 5);
      });

      test('given a set() on another parameter of the target, when an invalidate frame arrives, then the animated parameter is evaluated again', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        bindTo(ctx, await startAction());
        ctx.emitFrame({position: 5, positionDelta: 0.1});
        ctx.registry.set('t', 'q', 99);
        target.setParameter.mockClear();

        ctx.emitFrame({position: 5, cause: 'invalidate', playing: false});

        expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 5);
      });

      test('given a set() on an animated parameter while paused, when its action ends without the position moving, then no release value overwrites it', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        const action = await startAction();
        bindTo(ctx, action);
        ctx.emitFrame({position: 5, positionDelta: 0.1});
        ctx.registry.set('t', 'p', 99);
        await action.end();
        target.setParameter.mockClear();

        ctx.emitFrame({position: 5, cause: 'invalidate', playing: false});

        expect(target.setParameter).not.toHaveBeenCalled();
        expect(ctx.registry.bindingCount).toBe(0);
      });

      test('given a set() on an animated parameter, when a new binding of that parameter starts, then the new binding writes', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        bindTo(ctx, await startAction());
        ctx.emitFrame({position: 5, positionDelta: 0.1});
        ctx.registry.set('t', 'p', 99);
        bindTo(ctx, await startAction(), {from: 100, to: 200});
        target.setParameter.mockClear();

        ctx.emitFrame({position: 5, cause: 'invalidate', playing: false});

        expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 150);
      });

      test.each([
        {
          name: 'playback moved on',
          frame: {position: 10.005, positionDelta: 0.1},
        },
        {
          name: 'a seek forwards',
          frame: {position: 15, cause: 'seek', jump: true, playing: false},
        },
        {
          name: 'a seek backwards',
          frame: {position: 0, cause: 'seek', jump: true, playing: false},
        },
      ] as const)(
        'given a set() after the action of the binding ended, when the next frame arrives ($name), then no release value overwrites it',
        async ({frame}) => {
          const target = createTarget();
          ctx.registry.register('t', target);
          const action = await startAction();
          bindTo(ctx, action);
          ctx.emitFrame({position: 9.9, positionDelta: 0.1});
          await action.end();
          ctx.registry.set('t', 'p', 99);

          ctx.emitFrame(frame);

          expect(target.setParameter).toHaveBeenLastCalledWith('p', 99);
          expect(ctx.registry.bindingCount).toBe(0);
        }
      );

      test('given a set() while the action of the binding runs, when a frame arrives after the action ended and the position moved, then the final value is written', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        const action = await startAction();
        bindTo(ctx, action);
        ctx.emitFrame({position: 5, positionDelta: 0.1});
        ctx.registry.set('t', 'p', 99);
        await action.end();
        target.setParameter.mockClear();

        ctx.emitFrame({position: 10.005, positionDelta: 5.005});

        expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 10);
      });

      test('given two ramps of which one ended before a set() and the other after it, when the next frame arrives, then the ramp that ended last writes its final value', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        const long = await startAction({start: 0, end: 10});
        const short = await startAction({start: 0, end: 9});
        bindTo(ctx, long);
        bindTo(ctx, short, {from: 100, to: 200});
        ctx.emitFrame({position: 8.9, positionDelta: 0.1});
        await short.end();
        ctx.registry.set('t', 'p', 99);
        await long.end();
        target.setParameter.mockClear();

        ctx.emitFrame({position: 10.005, positionDelta: 1.105});

        expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 10);
      });

      test('given a set() on another parameter after the action ended, when the next frame arrives, then the final value is written', async () => {
        const target = createTarget();
        ctx.registry.register('t', target);
        const action = await startAction();
        bindTo(ctx, action);
        ctx.emitFrame({position: 9.9, positionDelta: 0.1});
        await action.end();
        ctx.registry.set('t', 'q', 99);

        ctx.emitFrame({position: 10.005, positionDelta: 0.105});

        expect(target.setParameter).toHaveBeenLastCalledWith('p', 10);
      });
    });

    test('given two active bindings on the same target and parameter, when a frame arrives, then setParameter is called once with the later binding value', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction(), {from: 100, to: 200});
      bindTo(ctx, await startAction());

      ctx.emitFrame({position: 5, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 5);
    });

    test('given two bindings on different parameters, when a frame arrives, then both write', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      const action = await startAction();
      bindTo(ctx, action, {parameter: 'a'});
      bindTo(ctx, action, {parameter: 'b', to: 20});

      ctx.emitFrame({position: 5, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledTimes(2);
      expect(target.setParameter).toHaveBeenCalledWith('a', 5);
      expect(target.setParameter).toHaveBeenCalledWith('b', 10);
    });

    test('given a binding whose target registers later, when the next frame arrives, then writes start', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      bindTo(ctx, await startAction());
      ctx.emitFrame({position: 2, positionDelta: 0.1});
      ctx.emitFrame({position: 3, positionDelta: 0.1});
      const target = createTarget();
      ctx.registry.register('t', target);

      ctx.emitFrame({position: 4, positionDelta: 0.1});

      expect(target.setParameter).toHaveBeenCalledExactlyOnceWith('p', 4);
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain("'t'");
    });

    test('given a paused engine and a binding whose target is missing, when the target registers, then requestFrame is called', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      bindTo(ctx, await startAction());
      ctx.emitFrame({position: 2, cause: 'pause', playing: false});
      ctx.requestFrame.mockClear();

      ctx.registry.register('unrelated', createTarget());
      expect(ctx.requestFrame).not.toHaveBeenCalled();
      ctx.registry.register('t', createTarget());

      expect(ctx.requestFrame).toHaveBeenCalledOnce();
    });

    test('given a target with parameterNames that lack the bound parameter, when a frame arrives, then the binding is dropped with one console.error', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const target = createTarget(['speed']);
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction(), {parameter: 'sped'});

      ctx.emitFrame({position: 2, positionDelta: 0.1});
      ctx.emitFrame({position: 3, positionDelta: 0.1});

      expect(target.setParameter).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledOnce();
      expect(String(error.mock.calls[0][0])).toContain("Did you mean 'speed'?");
      expect(ctx.registry.bindingCount).toBe(0);
    });

    test('given a target whose setParameter throws, when a frame arrives, then the binding is dropped with one console.error and other bindings still write', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      ctx.registry.register('bad', {
        setParameter: () => {
          throw new Error('boom');
        },
      });
      const good = createTarget();
      ctx.registry.register('t', good);
      const action = await startAction();
      bindTo(ctx, action, {target: 'bad'});
      bindTo(ctx, action);

      ctx.emitFrame({position: 2, positionDelta: 0.1});
      ctx.emitFrame({position: 3, positionDelta: 0.1});

      expect(error).toHaveBeenCalledOnce();
      expect(good.setParameter).toHaveBeenCalledTimes(2);
      expect(ctx.registry.bindingCount).toBe(1);
    });

    test('given open range [5,-1) on a timeline of 20, when a frame at 12.5 arrives, then the value uses the timeline duration', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction({start: 5, end: -1}));

      ctx.emitFrame({position: 12.5, positionDelta: 0.1, duration: 20});

      expect(target.setParameter).toHaveBeenCalledWith('p', 5);
    });
  });

  describe('dispose', () => {
    test('given dispose(), then later frames write nothing', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction());

      ctx.registry.dispose();
      ctx.emitFrame({position: 5, positionDelta: 0.1});

      expect(target.setParameter).not.toHaveBeenCalled();
      expect(ctx.removers[0]).toHaveBeenCalledOnce();
      expect(ctx.registry.bindingCount).toBe(0);
      expect(ctx.registry.find('t')).toBeUndefined();
    });

    test('given a captured frame handler, when it runs after dispose(), then nothing is written', async () => {
      const target = createTarget();
      ctx.registry.register('t', target);
      bindTo(ctx, await startAction());
      const handler = ctx.onFrame.mock.calls[0][0];

      ctx.registry.dispose();
      handler(ctx.services.emitFrame({position: 5, positionDelta: 0.1}));

      expect(target.setParameter).not.toHaveBeenCalled();
    });

    test('given a disposed registry, when bind() and register() are called, then nothing subscribes or registers', async () => {
      ctx.registry.dispose();

      bindTo(ctx, await startAction())();
      ctx.registry.register('t', createTarget())();

      expect(ctx.onFrame).not.toHaveBeenCalled();
      expect(ctx.registry.find('t')).toBeUndefined();
    });
  });
});
