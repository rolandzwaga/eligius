import type {IEventbus} from '@eventbus/types.ts';
import {setParameter} from '@operation/set-parameter.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test, vi} from 'vitest';
import {
  createUnavailableServices,
  type IEngineServices,
} from '@/engine-services.ts';
import type {IParameterTarget, TParameterValue} from '@/types.ts';

function applyWithServices(
  services: IEngineServices,
  operationData: {target: string; parameter: string; value: TParameterValue}
) {
  return applyOperation(setParameter, operationData, {
    currentIndex: -1,
    services,
    eventbus: {} as IEventbus,
    operations: [],
  });
}

function createTarget(parameterNames?: readonly string[]) {
  const target = {
    setParameter: vi.fn<IParameterTarget['setParameter']>(),
    parameterNames,
  } satisfies IParameterTarget;
  return target;
}

describe('setParameter', () => {
  test("given a registered target, when setParameter runs with parameter 'speed' and value 2, then target.setParameter('speed', 2) is called and target, parameter and value are erased", () => {
    // given
    const services = createMockServices();
    const target = createTarget();
    services.getParameterRegistry().register('scene', target);
    const operationData = {
      target: 'scene',
      parameter: 'speed',
      value: 2,
      other: 'kept',
    };

    // test
    const result = applyWithServices(services, operationData);

    // expect
    expect(target.setParameter).toHaveBeenCalledTimes(1);
    expect(target.setParameter).toHaveBeenCalledWith('speed', 2);
    expect(result).toBe(operationData);
    expect(result).toEqual({other: 'kept'});
    expect('target' in result).toBe(false);
    expect('parameter' in result).toBe(false);
    expect('value' in result).toBe(false);
  });

  test.each<[string, TParameterValue]>([
    ['color', [1, 0.5, 0]],
    ['label', 'Hello'],
    ['visible', true],
  ])(
    'given a registered target, when %s is set to %j, then the target receives that value unchanged',
    (parameter, value) => {
      // given
      const services = createMockServices();
      const target = createTarget();
      services.getParameterRegistry().register('scene', target);

      // test
      applyWithServices(services, {target: 'scene', parameter, value});

      // expect
      expect(target.setParameter).toHaveBeenCalledWith(parameter, value);
    }
  );

  test("given an unknown target, then it throws starting with 'setParameter:' and a did-you-mean hint", () => {
    // given
    const services = createMockServices();
    services.getParameterRegistry().register('scene', createTarget());

    // test
    let error: any;
    try {
      applyWithServices(services, {
        target: 'scen',
        parameter: 'speed',
        value: 2,
      });
    } catch (e) {
      error = e;
    }

    // expect
    expect(error).toBeInstanceOf(Error);
    expect(error.message.startsWith('setParameter:')).toBe(true);
    expect(error.message).toContain("'scen'");
    expect(error.message).toContain("Did you mean 'scene'?");
    expect(error.cause).toBeInstanceOf(Error);
  });

  test("given a target with parameterNames ['speed'], when parameter 'sped' is set, then it throws suggesting 'speed'", () => {
    // given
    const services = createMockServices();
    const target = createTarget(['speed']);
    services.getParameterRegistry().register('scene', target);

    // test + expect
    expect(() =>
      applyWithServices(services, {
        target: 'scene',
        parameter: 'sped',
        value: 2,
      })
    ).toThrowError(/^setParameter: .*'sped'.*Did you mean 'speed'\?/);
    expect(target.setParameter).not.toHaveBeenCalled();
  });

  test('given a target whose setParameter throws, when setParameter runs, then the error is rethrown prefixed with setParameter: and keeps the cause', () => {
    // given
    const services = createMockServices();
    const failure = new Error('speed must be positive');
    services.getParameterRegistry().register('scene', {
      setParameter: () => {
        throw failure;
      },
    });

    // test
    let error: any;
    try {
      applyWithServices(services, {
        target: 'scene',
        parameter: 'speed',
        value: -1,
      });
    } catch (e) {
      error = e;
    }

    // expect
    expect(error.message).toBe('setParameter: speed must be positive');
    expect(error.cause).toBe(failure);
  });

  test('given services without a parameter registry, when setParameter runs, then it throws prefixed with setParameter:', () => {
    // given
    const services = createUnavailableServices('a test');

    // test + expect
    expect(() =>
      applyWithServices(services, {
        target: 'scene',
        parameter: 'speed',
        value: 2,
      })
    ).toThrowError(/^setParameter: /);
  });
});
