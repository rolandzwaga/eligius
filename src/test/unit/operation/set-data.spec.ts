import {Action} from '@action/action.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {endForEach} from '@operation/end-for-each.ts';
import {
  endForEachSystemName,
  forEach,
  forEachSystemName,
} from '@operation/for-each.ts';
import {getGlobals} from '@operation/helper/globals.ts';
import {setGlobal} from '@operation/helper/set-global.ts';
import {
  type IOperationScope,
  setData,
  setOperationData,
  setVariable,
} from '@operation/index.ts';
import type {ISetDataOperationData} from '@operation/set-data.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {afterAll, describe, expect, test} from 'vitest';

describe('setData', () => {
  afterAll(() => {
    setGlobal('globalTarget', undefined);
  });
  test('should set the data', () => {
    // given
    const operationData: ISetDataOperationData & Record<string, any> = {
      properties: {
        '$scope.newIndex': '$operationdata.testValue',
        '$operationdata.testTarget': '$scope.currentItem',
        '$globaldata.globalTarget': '$operationdata.testGlobalValue',
      },
      testTarget: undefined,
      testGlobalValue: 'bar',
      testValue: 100,
    };
    const scope = {
      currentItem: 'foo',
      newIndex: 0,
    } as IOperationScope;

    // test
    const newData = applyOperation(setData, operationData, scope) as Record<
      string,
      any
    >;

    // given
    expect(newData.testTarget).toBe('foo');
    expect(scope.newIndex).toBe(100);
    expect(getGlobals('globalTarget')).toBe('bar');
  });
  test('should set complex data', () => {
    // given
    const operationData: ISetDataOperationData & Record<string, any> = {
      properties: {
        '$scope.currentItem.value': '$operationdata.testValue',
        '$operationdata.testTarget.value': 'foo',
      },
      testTarget: {
        value: undefined,
      },
      testValue: 100,
    };
    const scope = {
      currentItem: {
        value: 'foo',
      },
      newIndex: 0,
    } as IOperationScope;

    // test
    const newData = applyOperation(setData, operationData, scope) as Record<
      string,
      any
    >;

    // given
    expect(newData.testTarget.value).toBe('foo');
    expect(scope.currentItem.value).toBe(100);
  });

  test.each([
    ['$operationdata.__proto__.polluted', '__proto__'],
    ['$globaldata.__proto__.polluted', '__proto__'],
    ['$globaldata.constructor.prototype.polluted', 'constructor'],
    ['$operationdata.constructor.prototype.polluted', 'constructor'],
    ['$scope.__proto__.polluted', '__proto__'],
  ])(
    'given setData with properties {%s: yes}, when the operation runs, then it throws and Object.prototype is not polluted',
    (target, segment) => {
      // given
      const operationData = {
        properties: {[target]: 'yes'},
      } as ISetDataOperationData;

      // test & expect
      expect(() =>
        applyOperation(setData, operationData, {} as IOperationScope)
      ).toThrow(
        `setData: property chain '${target}' contains forbidden segment '${segment}'`
      );
      expect(({} as any).polluted).toBeUndefined();
    }
  );

  test('given setData targeting a final __proto__ property, when the operation runs, then it throws and does not replace the prototype', () => {
    // given
    const target = {};
    const operationData = {
      properties: {'$operationdata.target.__proto__': '$operationdata.evil'},
      target,
      evil: {polluted: 'yes'},
    } as ISetDataOperationData & Record<string, any>;

    // test & expect
    expect(() =>
      applyOperation(setData, operationData, {} as IOperationScope)
    ).toThrow(
      "setData: property chain '$operationdata.target.__proto__' contains forbidden segment '__proto__'"
    );
    expect((target as any).polluted).toBeUndefined();
  });

  test('given a variable set with setVariable before a forEach loop, when setData writes $scope.variables.sum inside the loop body, then the action resolves and the outer scope variables.sum holds the last item', async () => {
    // given
    const op = (systemName: string, instance: any, operationData = {}) => ({
      id: systemName,
      systemName,
      operationData,
      instance,
    });
    const action = new Action(
      'test',
      [
        op('setVariable', setVariable, {name: 'sum', value: 0}),
        op(forEachSystemName, forEach, {collection: [1, 2]}),
        op('setData', setData, {
          properties: {'$scope.variables.sum': '$scope.currentItem'},
        }),
        op(endForEachSystemName, endForEach),
        op('setOperationData', setOperationData, {
          properties: {sum: '$scope.variables.sum'},
        }),
      ],
      new Eventbus(),
      createMockServices()
    );

    // test
    const result = await action.start();

    // expect
    expect(result.sum).toBe(2);
  });

  test.each([
    'automatic',
    'bySeek',
    'rootAction',
    'action',
    'runId',
    'services',
  ])(
    "given setData targeting the run context field '$scope.%s', when it runs, then it throws and the scope keeps its value",
    field => {
      // given
      const original = {kept: true};
      const scope = {[field]: original} as unknown as IOperationScope;
      const operationData = {
        properties: {[`$scope.${field}`]: false},
      } as ISetDataOperationData;

      // test & expect
      expect(() => applyOperation(setData, operationData, scope)).toThrow(
        `setData: cannot write '$scope.${field}': the run context (action, rootAction, automatic, bySeek, runId, services) is read-only. Use $scope.variables.${field} for your own value.`
      );
      expect((scope as any)[field]).toBe(original);
    }
  );

  test("given setData writing '$scope.variables.automatic', when it runs, then the variable is set (only the run context field itself is refused)", () => {
    // given
    const scope = {variables: {}} as IOperationScope;
    const operationData = {
      properties: {'$scope.variables.automatic': false},
    } as ISetDataOperationData;

    // test
    applyOperation(setData, operationData, scope);

    // expect
    expect(scope.variables).toEqual({automatic: false});
  });

  test('given a target whose parent does not resolve to an object, when setData runs, then it throws naming setData and the target', () => {
    // given
    const operationData = {
      properties: {'$scope.variables.sum': 1},
    } as ISetDataOperationData;

    // test & expect
    expect(() =>
      applyOperation(setData, operationData, {} as IOperationScope)
    ).toThrow(
      "setData: cannot write '$scope.variables.sum': '$scope.variables' does not resolve to an object"
    );
  });

  test('given a target that ends in an index, when setData runs, then that item is written', () => {
    const variables = {items: [1, 2]} as Record<string, any>;

    applyOperation(
      setData,
      {properties: {'$scope.variables.items[0]': 9} as any},
      {
        currentIndex: -1,
        eventbus: new Eventbus(),
        services: createMockServices(),
        operations: [],
        variables,
      }
    );

    expect(variables).toEqual({items: [9, 2]});
  });

  test('given a forbidden segment after an index, when setData runs, then it throws', () => {
    expect(() =>
      applyOperation(setData, {
        properties: {'$operationdata.items[0].__proto__': 9} as any,
      })
    ).toThrow('forbidden segment');
  });
});
