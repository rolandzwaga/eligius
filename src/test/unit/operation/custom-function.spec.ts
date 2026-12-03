import {Action} from '@action/action.ts';
import {Eventbus, type IEventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/eligius-resource-importer.ts';
import {customFunction} from '@operation/custom-function.ts';
import {endForEach} from '@operation/end-for-each.ts';
import {endWhen} from '@operation/end-when.ts';
import {
  endForEachSystemName,
  forEach,
  forEachSystemName,
} from '@operation/for-each.ts';
import type {IOperationScope, TOperation} from '@operation/index.ts';
import {setVariable} from '@operation/set-variable.ts';
import {when} from '@operation/when.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test, vi} from 'vitest';
import {EngineServices, type IEngineServices} from '@/engine-services.ts';

const eventbus = {} as IEventbus;

function applyWithServices(services: IEngineServices, systemName: string) {
  return applyOperation(
    customFunction,
    {systemName},
    {currentIndex: -1, eventbus, services, operations: []}
  );
}

/** Services backed by a real importer, as an engine creates them */
function servicesFor(importer: EligiusResourceImporter) {
  return new EngineServices(importer, new Eventbus());
}

/** Services whose getImport returns `value` for every name */
function servicesReturning(value: unknown) {
  const services = createMockServices();
  services.getImport.mockImplementation(() => value);
  return services;
}

describe('customFunction with an unknown systemName', () => {
  test('given getImport answers undefined, when customFunction is applied, then it throws naming the operation and the missing name', () => {
    expect(() =>
      applyWithServices(servicesReturning(undefined), 'missingFn')
    ).toThrowError(
      "customFunction: no function registered for systemName 'missingFn'. Check the spelling, or make sure the resource importer provides it."
    );
  });

  test('given getImport throws, when customFunction is applied, then it throws naming the operation and the name, keeping the lookup message and cause', () => {
    // given
    const lookupError = new Error("Did you mean 'myFn'?");
    const services = createMockServices();
    services.getImport.mockImplementation(() => {
      throw lookupError;
    });

    // test
    let error: any;
    try {
      applyWithServices(services, 'myFm');
    } catch (e) {
      error = e;
    }

    // expect
    expect(error.message).toBe(
      "customFunction: could not retrieve function 'myFm'. Did you mean 'myFn'?"
    );
    expect(error.cause).toBe(lookupError);
  });

  test('given the systemName resolves to a value that is not a function, when customFunction is applied, then it throws naming the operation and the name', () => {
    expect(() =>
      applyWithServices(servicesReturning({notAFunction: true}), 'notFn')
    ).toThrowError(
      "customFunction: systemName 'notFn' does not resolve to a function."
    );
  });

  test('given engine services with the EligiusResourceImporter and a misspelled systemName, when customFunction is applied, then it throws suggesting the closest registered name', () => {
    const services = servicesFor(new EligiusResourceImporter());

    expect(() => applyWithServices(services, 'selectElemnt')).toThrowError(
      "customFunction: could not retrieve function 'selectElemnt'. EligiusResourceImporter: unknown system name 'selectElemnt'. Did you mean 'selectElement'?"
    );
  });

  test('given an EligiusResourceImporter with a registered function, when customFunction is applied with its name, then the function is called with the operation data', async () => {
    // given
    const formatPrice = vi.fn((operationData: any) => {
      operationData.price = `EUR ${operationData.amount}`;
    });
    const services = servicesFor(
      new EligiusResourceImporter({functions: {formatPrice}})
    );

    // test
    const result: any = await applyOperation(
      customFunction,
      {systemName: 'formatPrice', amount: 5} as any,
      {currentIndex: -1, eventbus, services, operations: []}
    );

    // expect
    expect(formatPrice).toHaveBeenCalledTimes(1);
    expect(result).toEqual({amount: 5, price: 'EUR 5'});
  });

  test('given an EligiusResourceImporter with a registered function and a misspelled systemName, when customFunction is applied, then it throws suggesting the registered name', () => {
    const services = servicesFor(
      new EligiusResourceImporter({functions: {formatPrice: () => {}}})
    );

    expect(() => applyWithServices(services, 'formatPrise')).toThrowError(
      "customFunction: could not retrieve function 'formatPrise'. EligiusResourceImporter: unknown system name 'formatPrise'. Did you mean 'formatPrice'?"
    );
  });

  test('given an EligiusResourceImporter with a registered template, when customFunction is applied with its name, then it throws because the template is not a function', () => {
    const services = servicesFor(
      new EligiusResourceImporter({templates: {intro: '<p></p>'}})
    );

    expect(() => applyWithServices(services, 'intro')).toThrowError(
      "customFunction: systemName 'intro' does not resolve to a function."
    );
  });

  test('given an unknown systemName inside an action, when the action starts, then the start promise rejects with the customFunction error', async () => {
    // given
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const action = new Action(
      'test',
      [
        {
          id: 'op',
          systemName: 'customFunction',
          operationData: {systemName: 'missingFn'},
          instance: customFunction as any,
        },
      ],
      eventbus,
      servicesReturning(undefined)
    );

    // test + expect
    await expect(action.start()).rejects.toThrowError(
      /customFunction: no function registered for systemName 'missingFn'/
    );
  });
});

describe('customFunction', () => {
  test('should resolve and execute the specified function', async () => {
    // given
    const operationData = {
      systemName: 'testName',
    };

    let called = false;
    const services = servicesReturning(function (
      this: IOperationScope,
      opData: TOperation
    ) {
      called = true;
      expect(opData).toBe(operationData);
      expect(this.eventbus).toBe(eventbus);
      expect(this.services).toBe(services);
    });

    // test
    await applyOperation(customFunction, operationData, {
      currentIndex: -1,
      services,
      eventbus,
      operations: [],
    });

    // expect
    expect(called).toBe(true);
    expect(services.getImport).toHaveBeenCalledWith('testName');
  });

  test('should resolve and execute the specified function that itself returns a promise', async () => {
    // given
    const operationData = {
      systemName: 'testName',
    };
    let called = false;
    const services = servicesReturning(function (
      this: IOperationScope,
      opData: TOperation
    ) {
      return new Promise<void>(resolve => {
        called = true;
        expect(opData).toBe(operationData);
        expect(this.eventbus).toBe(eventbus);
        resolve();
      });
    });

    // test
    const result = await applyOperation(customFunction, operationData, {
      currentIndex: -1,
      services,
      eventbus,
      operations: [],
    });

    // expect
    expect(called).toBe(true);
    return result;
  });

  test('should remove the systemName property from the operation data', async () => {
    // given
    const operationData = {
      systemName: 'testName',
    };
    const services = servicesReturning(() => Promise.resolve());

    // test
    const result = await applyOperation(customFunction, operationData, {
      currentIndex: -1,
      services,
      eventbus,
      operations: [],
    });

    // expect
    expect('systemName' in result).toBe(false);
    return result;
  });

  test('given a custom function that synchronously returns its operationData object, when customFunction is applied, then it returns the operation data (systemName removed) instead of rejecting', async () => {
    // given
    const operationData: Record<string, any> = {
      systemName: 'double',
      x: 2,
    };
    const services = servicesReturning(function (d: Record<string, any>) {
      d.x = d.x * 2;
      return d;
    });

    // test
    const result = await applyOperation(customFunction, operationData as any, {
      currentIndex: -1,
      services,
      eventbus,
      operations: [],
    });

    // expect
    expect(result).toEqual({x: 4});
  });

  test('given a custom function that returns a non-object truthy value, when customFunction is applied, then the operation data is returned', async () => {
    // given
    const operationData = {systemName: 'truthy', y: 1};

    // test
    const result = await applyOperation(customFunction, operationData as any, {
      currentIndex: -1,
      services: servicesReturning(() => 42),
      eventbus,
      operations: [],
    });

    // expect
    expect(result).toEqual({y: 1});
  });
});

describe('customFunction this inside nested blocks', () => {
  const op = (systemName: string, instance: any, operationData = {}) => ({
    id: systemName,
    systemName,
    operationData,
    instance,
  });

  test('given a customFunction inside a when block inside a forEach over [1,2], when the action starts, then the function sees this.currentItem 1 and 2 and this.loopIndex 0 and 1', async () => {
    // given
    const seen: unknown[][] = [];
    const services = servicesReturning(function (this: IOperationScope) {
      seen.push([
        this.currentItem,
        this.loopIndex,
        (this.variables as any)?.label,
      ]);
    });
    const action = new Action(
      'test',
      [
        op('setVariable', setVariable, {name: 'label', value: 'outer'}),
        op(forEachSystemName, forEach, {collection: [1, 2]}),
        op('when', when, {expression: '1==1'}),
        op('customFunction', customFunction, {systemName: 'fn'}),
        op('endWhen', endWhen),
        op(endForEachSystemName, endForEach),
      ],
      new Eventbus(),
      services
    );

    // test
    await action.start();

    // expect
    expect(seen).toEqual([
      [1, 0, 'outer'],
      [2, 1, 'outer'],
    ]);
  });

  test('given a customFunction inside a when block, when it assigns to this, then the assignment lands on the block scope', async () => {
    // given
    let blockScope: IOperationScope | undefined;
    const services = servicesReturning(function (this: IOperationScope) {
      (this as any).marker = 'set';
    });
    const action = new Action(
      'test',
      [
        op('when', when, {expression: '1==1'}),
        op('customFunction', customFunction, {systemName: 'fn'}),
        op('capture', function (this: IOperationScope, data: any) {
          blockScope = this;
          return data;
        }),
        op('endWhen', endWhen),
      ],
      new Eventbus(),
      services
    );

    // test
    await action.start();

    // expect
    expect((blockScope as any).marker).toBe('set');
    expect((blockScope?.parent as any).marker).toBeUndefined();
  });

  test('given a customFunction inside a when block, when it reads this.services, then it gets the action services through the block scope', async () => {
    // given
    let seen: IEngineServices | undefined;
    const services = servicesReturning(function (this: IOperationScope) {
      seen = this.services;
    });
    const action = new Action(
      'test',
      [
        op('when', when, {expression: '1==1'}),
        op('customFunction', customFunction, {systemName: 'fn'}),
        op('endWhen', endWhen),
      ],
      new Eventbus(),
      services
    );

    // test
    await action.start();

    // expect
    expect(seen).toBe(services);
  });
});
