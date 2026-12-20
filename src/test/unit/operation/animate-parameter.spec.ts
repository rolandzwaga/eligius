import {TimelineAction} from '@action/timeline-action.ts';
import type {IAction} from '@action/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {
  animateParameter,
  type IAnimateParameterOperationData,
} from '@operation/animate-parameter.ts';
import {
  createMockTimelineAction,
  type TMockTimelineAction,
} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import type {ParameterRegistry} from '@util/parameter-registry.ts';
import {describe, expect, type Mock, test, vi} from 'vitest';
import type {IParameterTarget, TParameterValue} from '@/types.ts';

type TTarget = IParameterTarget & {
  setParameter: Mock<(name: string, value: TParameterValue) => void>;
};

function createTarget(): TTarget {
  return {
    setParameter: vi.fn<(name: string, value: TParameterValue) => void>(),
  };
}

async function setup(duration = {start: 0, end: 4}) {
  const services = createMockServices();
  const target = createTarget();
  services.getParameterRegistry().register('scene', target);
  const action = createMockTimelineAction(duration);
  await action.start();
  return {services, target, action};
}

function apply(
  services: ReturnType<typeof createMockServices>,
  action: IAction | undefined,
  operationData: IAnimateParameterOperationData & Record<string, unknown>
) {
  return applyOperation(animateParameter, operationData, {
    currentIndex: -1,
    services,
    eventbus: {} as IEventbus,
    operations: [],
    action,
  });
}

function emitAt(
  services: ReturnType<typeof createMockServices>,
  position: number
) {
  return services.emitFrame({position, duration: 20, positionDelta: 1});
}

describe('animateParameter', () => {
  test('given an active timeline action [0,4) and a registered target, when animateParameter runs and a frame at 1 is emitted, then the target receives from + 0.25 * (to - from)', async () => {
    // given
    const {services, target, action} = await setup();

    // test
    apply(services, action, {
      target: 'scene',
      parameter: 'speed',
      from: 10,
      to: 30,
    });
    emitAt(services, 1);

    // expect
    expect(target.setParameter).toHaveBeenCalledTimes(1);
    expect(target.setParameter).toHaveBeenCalledWith('speed', 15);
  });

  test("given easing 'easeInQuad', when a frame at 2 of [0,4) is emitted, then the target receives from + 0.25 * (to - from)", async () => {
    // given
    const {services, target, action} = await setup();

    // test
    apply(services, action, {
      target: 'scene',
      parameter: 'speed',
      from: 10,
      to: 30,
      easing: 'easeInQuad',
    });
    emitAt(services, 2);

    // expect
    expect(target.setParameter).toHaveBeenCalledWith('speed', 15);
  });

  test('given from and to arrays, when a frame at 2 of [0,4) is emitted, then the target receives the element-wise midpoint', async () => {
    // given
    const {services, target, action} = await setup();

    // test
    apply(services, action, {
      target: 'scene',
      parameter: 'color',
      from: [0, 10],
      to: [4, 20],
    });
    emitAt(services, 2);

    // expect
    expect(target.setParameter).toHaveBeenCalledWith('color', [2, 15]);
  });

  test('given operation data with other keys, when animateParameter runs, then target, parameter, from, to and easing are erased and the rest is returned', async () => {
    // given
    const {services, action} = await setup();
    const operationData = {
      target: 'scene',
      parameter: 'speed',
      from: 0,
      to: 1,
      easing: 'linear' as const,
      other: 'kept',
    };

    // test
    const result = apply(services, action, operationData);

    // expect
    expect(result).toBe(operationData);
    expect(result).toEqual({other: 'kept'});
  });

  test('given a binding made after its action already ended (a late start chain), when the next frame is emitted, then the target receives the value for that position once and the binding is released', async () => {
    // given
    const {services, target, action} = await setup();
    await action.end();

    // test
    apply(services, action, {
      target: 'scene',
      parameter: 'speed',
      from: 0,
      to: 8,
    });
    emitAt(services, 3);
    emitAt(services, 3.5);

    // expect
    expect(target.setParameter).toHaveBeenCalledTimes(1);
    expect(target.setParameter).toHaveBeenCalledWith('speed', 6);
  });

  test('given a scope without an action (createDefaultScope), when animateParameter runs, then it throws naming animateParameter', () => {
    // given
    const services = createMockServices();

    // test + expect
    expect(() =>
      apply(services, undefined, {
        target: 'scene',
        parameter: 'speed',
        from: 0,
        to: 1,
      })
    ).toThrowError(
      'animateParameter: only works in the start operations of a timeline action'
    );
  });

  test('given the scope of an event action (no duration or runId), when animateParameter runs, then it throws naming animateParameter', () => {
    // given
    const services = createMockServices();
    const eventAction: IAction = {
      id: 'event',
      name: 'event',
      startOperations: [],
      start: () => Promise.resolve({}),
    };

    // test + expect
    expect(() =>
      apply(services, eventAction, {
        target: 'scene',
        parameter: 'speed',
        from: 0,
        to: 1,
      })
    ).toThrowError(
      'animateParameter: only works in the start operations of a timeline action'
    );
    expect(services.getParameterRegistry).not.toHaveBeenCalled();
  });

  test('given from [0,0] and to [1], when animateParameter runs, then it throws about equal lengths', async () => {
    // given
    const {services, action} = await setup();

    // test + expect
    expect(() =>
      apply(services, action, {
        target: 'scene',
        parameter: 'color',
        from: [0, 0],
        to: [1],
      })
    ).toThrowError(/^animateParameter: .*same length/);
  });

  test.each<[string, unknown, unknown]>([
    ['a number and an array', 0, [1]],
    ['a string', '0', 1],
    ['an array with a string', [0, 'x'], [1, 2]],
  ])(
    'given from and to that are %s, when animateParameter runs, then it throws prefixed with animateParameter:',
    async (_label, from, to) => {
      // given
      const {services, action} = await setup();

      // test + expect
      expect(() =>
        apply(services, action, {
          target: 'scene',
          parameter: 'speed',
          from: from as number,
          to: to as number,
        })
      ).toThrowError(/^animateParameter: .*numbers or number arrays/);
    }
  );

  test('given an unknown easing, when animateParameter runs, then it throws prefixed with animateParameter: and a did-you-mean hint', async () => {
    // given
    const {services, action} = await setup();

    // test + expect
    expect(() =>
      apply(services, action, {
        target: 'scene',
        parameter: 'speed',
        from: 0,
        to: 1,
        easing: 'easeInQuadd' as 'easeInQuad',
      })
    ).toThrowError(/^animateParameter: .*Did you mean 'easeInQuad'\?/);
  });

  test('given a binding for an action run, when the action restarts (new runId), then the old binding writes no more values', async () => {
    // given
    const {services, target, action} = await setup();
    apply(services, action, {
      target: 'scene',
      parameter: 'speed',
      from: 0,
      to: 4,
    });
    emitAt(services, 1);
    await action.end();
    await (action as TMockTimelineAction).start();
    target.setParameter.mockClear();

    // test
    emitAt(services, 2);
    emitAt(services, 3);

    // expect: one release write for the frame at 2, nothing after
    expect(target.setParameter).toHaveBeenCalledTimes(1);
    expect(target.setParameter).toHaveBeenCalledWith('speed', 2);
  });
});

describe('animateParameter in a TimelineAction', () => {
  test('given a run superseded while an async start operation waits, when its animateParameter finally runs, then that binding belongs to the old run and is released, so only the current run drives the parameter', async () => {
    // given
    const services = createMockServices();
    const target = createTarget();
    services.getParameterRegistry().register('scene', target);
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    let calls = 0;
    const action = new TimelineAction(
      'ramp',
      [
        {
          id: 'wait',
          systemName: 'wait',
          operationData: {},
          // only the first run waits
          instance: (data: any) =>
            calls++ === 0 ? gate.then(() => data) : data,
        },
        {
          id: 'animate',
          systemName: 'animateParameter',
          operationData: {target: 'scene', parameter: 'speed', from: 0, to: 4},
          instance: animateParameter as any,
        },
      ],
      [],
      {start: 0, end: 4},
      {} as IEventbus,
      services
    );
    const first = action.start();
    const ended = action.end();
    const second = action.start();

    // test
    release();
    await Promise.all([first, ended, second]);
    emitAt(services, 1);
    emitAt(services, 2);

    // expect: one binding for the current run, written once per frame
    expect(
      (services.getParameterRegistry() as ParameterRegistry).bindingCount
    ).toBe(1);
    expect(target.setParameter).toHaveBeenCalledTimes(2);
    expect(target.setParameter).toHaveBeenLastCalledWith('speed', 2);
  });
});
