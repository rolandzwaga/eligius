import {Action} from '@action/index.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {breakForEach} from '@operation/break-for-each.ts';
import {continueForEach} from '@operation/continue-for-each.ts';
import {endForEach} from '@operation/end-for-each.ts';
import {
  endForEachSystemName,
  forEach,
  forEachSystemName,
  type IForEachOperationData,
} from '@operation/for-each.ts';
import {
  endWhen,
  type IOperationScope,
  setVariable,
  type TOperationData,
  when,
} from '@operation/index.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {beforeEach, describe, expect, type TestContext, test, vi} from 'vitest';

type ForEachLoopContext = {action: Action} & TestContext;

function withContext<T>(_ctx: unknown): asserts _ctx is T {}
describe<ForEachLoopContext>('Start and end a for each loop', () => {
  beforeEach(context => {
    withContext<ForEachLoopContext>(context);
    vi.stubGlobal('cancelAnimationFrame', () => {});

    const eventBus = new Eventbus();
    context.action = new Action('test', [], eventBus, createMockServices());
  });
  test<ForEachLoopContext>('should loop the given operation 10 times', async context => {
    const {action} = context;

    const testCollection = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const op1 = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      },
      instance: forEach,
    };
    const op2 = {
      id: 'id2',
      systemName: 'systemNam2',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return op;
      },
    };
    const op3 = {
      id: 'id3',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op2);
    action.startOperations.push(op3);

    // test
    const operationData = (await action.start()) as TOperationData;
    // expect
    expect(operationData.newCollection.length).toBe(testCollection.length);
    operationData.newCollection.forEach((letter: string, index: number) => {
      expect(letter).toBe(testCollection[index]);
    });
  });
  test<ForEachLoopContext>('should loop the given async operation 10 times', async context => {
    const {action} = context;

    const testCollection = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const op1 = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      },
      instance: forEach,
    };
    const op2 = {
      id: 'id2',
      systemName: 'systemNam2',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return new Promise(resolve => {
          setTimeout(() => {
            resolve(op);
          }, 10);
        });
      },
    };
    const op3 = {
      id: 'id3',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op2);
    action.startOperations.push(op3);

    // test
    const operationData = await action.start();
    // expect
    expect(operationData.newCollection.length).toBe(testCollection.length);
    operationData.newCollection.forEach((letter: string, index: number) => {
      expect(letter).toBe(testCollection[index]);
    });
  });
  test<ForEachLoopContext>('should skip the loop for an empty collection', async context => {
    const {action} = context;

    const testCollection: any[] = [];
    const op1 = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      },
      instance: forEach,
    };
    const op2 = {
      id: 'id2',
      systemName: 'systemNam2',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return op;
      },
    };
    const op3 = {
      id: 'id3',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    const op4 = {
      id: 'id4',
      systemName: 'systemNam4',
      operationData: {test: true},
      instance: (op: any) => op,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op2);
    action.startOperations.push(op3);
    action.startOperations.push(op4);

    // test
    const operationData = await action.start();
    // expect
    expect(operationData.newCollection).toBeUndefined();
    expect(operationData.test).toBe(true);
  });
  test<ForEachLoopContext>('should skip the loop for a null collection', async context => {
    const {action} = context;

    const testCollection: any[] | null = null;
    const op1: IResolvedOperation = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      } as unknown as IForEachOperationData,
      instance: forEach,
    };
    const op2: IResolvedOperation = {
      id: 'id2',
      systemName: 'systemNam2',
      operationData: {} as any,
      instance: function (this: IOperationScope, op) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return op;
      },
    };
    const op3: IResolvedOperation = {
      id: 'id3',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    const op4: IResolvedOperation = {
      id: 'id4',
      systemName: 'systemNam4',
      operationData: {test: true},
      instance: op => op,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op2);
    action.startOperations.push(op3);
    action.startOperations.push(op4);

    // test
    const operationData = await action.start();
    // expect
    expect(operationData.newCollection).toBeUndefined();
    expect(operationData.test).toBe(true);
  });
  test<ForEachLoopContext>('should correctly handle nested loops', async context => {
    const {action} = context;

    const testCollection = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const nestedTestCollection = ['k', 'l'];
    const op1 = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      },
      instance: forEach,
    };
    const op2 = {
      id: 'id2',
      systemName: 'systemNam2',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return op;
      },
    };
    const op3 = {
      id: 'id3',
      systemName: forEachSystemName,
      operationData: {
        collection: nestedTestCollection,
      },
      instance: forEach,
    };
    const op4 = {
      id: 'id4',
      systemName: 'systemNam2',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.newNestedCollection) {
          op.newNestedCollection = [];
        }
        op.newNestedCollection.push(this.currentItem);
        return op;
      },
    };
    const op5 = {
      id: 'id5',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    const op6 = {
      id: 'id6',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op2);
    action.startOperations.push(op3);
    action.startOperations.push(op4);
    action.startOperations.push(op5);
    action.startOperations.push(op6);

    // test
    const operationData = (await action.start()) as TOperationData;
    // expect
    expect(operationData.newCollection.length).toBe(testCollection.length);
    operationData.newCollection.forEach((letter: string, index: number) => {
      expect(letter).toBe(testCollection[index]);
    });
    expect(operationData.newNestedCollection.length).toBe(20);
  });
  test<ForEachLoopContext>('should correctly handle nested loops with nested when/otherwise blocks', async context => {
    const {action} = context;

    const testCollection = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const nestedTestCollection = ['k', 'l'];
    const op1 = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      },
      instance: forEach,
    };
    const op2 = {
      id: 'id2',
      systemName: 'systemNam2',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return op;
      },
    };
    const op3 = {
      id: 'id3',
      systemName: forEachSystemName,
      operationData: {
        collection: nestedTestCollection,
      },
      instance: forEach,
    };
    const op4 = {
      id: 'id4',
      systemName: 'systemNam2',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.newNestedCollection) {
          op.newNestedCollection = [];
        }
        op.newNestedCollection.push(this.currentItem);
        op.parentItem = this.parent?.currentItem;
        return op;
      },
    };
    const op5 = {
      id: 'id5',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    const op6 = {
      id: 'id6',
      systemName: 'when',
      operationData: {expression: '1==1'},
      instance: when,
    };
    const op7 = {
      id: 'id7',
      systemName: 'systemName3',
      operationData: {},
      instance: (op: any) => {
        op.nestedWhen = true;
        return op;
      },
    };
    const op8 = {
      id: 'id8',
      systemName: 'endWhen',
      operationData: {},
      instance: endWhen,
    };
    const op9 = {
      id: 'id9',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op2);
    action.startOperations.push(op3);
    action.startOperations.push(op4);
    action.startOperations.push(op5);
    action.startOperations.push(op6);
    action.startOperations.push(op7);
    action.startOperations.push(op8);
    action.startOperations.push(op9);

    // test
    const operationData = (await action.start()) as TOperationData;
    // expect
    expect(operationData.newCollection.length).toBe(testCollection.length);
    operationData.newCollection.forEach((letter: string, index: number) => {
      expect(letter).toBe(testCollection[index]);
    });
    expect(operationData.newNestedCollection.length).toBe(20);
    expect(operationData.nestedWhen).toBe(true);
    expect(operationData.parentItem).toBe(
      testCollection[testCollection.length - 1]
    );
  });

  test<ForEachLoopContext>('should handle continue in loop', async context => {
    const {action} = context;

    const testCollection = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const op1: IResolvedOperation = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      } as unknown as IForEachOperationData,
      instance: forEach,
    };
    let loopCounter = 0;
    const op: IResolvedOperation = {
      id: 'id_',
      systemName: 'loopCounter',
      operationData: {} as TOperationData,
      instance: data => {
        loopCounter++;
        return data;
      },
    };
    const op2: IResolvedOperation = {
      id: 'id2',
      systemName: 'continueforEach',
      operationData: {} as TOperationData,
      instance: continueForEach,
    };
    const op3: IResolvedOperation = {
      id: 'id3',
      systemName: 'systemNam2',
      operationData: {} as any,
      instance: function (this: IOperationScope, op) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return op;
      },
    };
    const op4: IResolvedOperation = {
      id: 'id4',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    const op5: IResolvedOperation = {
      id: 'id5',
      systemName: 'systemNam4',
      operationData: {test: true},
      instance: op => op,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op);
    action.startOperations.push(op2);
    action.startOperations.push(op3);
    action.startOperations.push(op4);
    action.startOperations.push(op5);

    // test
    const operationData = await action.start();
    // expect
    expect(loopCounter).toBe(10);
    expect(operationData.newCollection).toBeUndefined();
    expect(operationData.test).toBe(true);
  });

  test<ForEachLoopContext>('should handle break in loop', async context => {
    const {action} = context;

    const testCollection = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const op1: IResolvedOperation = {
      id: 'id1',
      systemName: forEachSystemName,
      operationData: {
        collection: testCollection,
      } as unknown as IForEachOperationData,
      instance: forEach,
    };
    let loopCounter = 0;
    const op: IResolvedOperation = {
      id: 'id_',
      systemName: 'loopCounter',
      operationData: {} as TOperationData,
      instance: data => {
        loopCounter++;
        return data;
      },
    };
    const op2: IResolvedOperation = {
      id: 'id2',
      systemName: 'breakforEach',
      operationData: {} as TOperationData,
      instance: breakForEach,
    };
    const op3: IResolvedOperation = {
      id: 'id3',
      systemName: 'systemNam2',
      operationData: {} as any,
      instance: function (this: IOperationScope, op) {
        if (!op.newCollection) {
          op.newCollection = [];
        }
        op.newCollection.push(this.currentItem);
        return op;
      },
    };
    const op4: IResolvedOperation = {
      id: 'id4',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    const op5: IResolvedOperation = {
      id: 'id5',
      systemName: 'systemNam4',
      operationData: {test: true},
      instance: op => op,
    };
    action.startOperations.push(op1);
    action.startOperations.push(op);
    action.startOperations.push(op2);
    action.startOperations.push(op3);
    action.startOperations.push(op4);
    action.startOperations.push(op5);

    // test
    const operationData = await action.start();
    // expect
    expect(loopCounter).toBe(1);
    expect(operationData.newCollection).toBeUndefined();
    expect(operationData.test).toBe(true);
  });

  test<ForEachLoopContext>('should loop over a collection held in a scope variable', async context => {
    const {action} = context;

    // setVariable writes to the base scope; forEach runs in a pushed child scope
    // and reads `$scope.variables.items` back — which only works once $scope
    // resolution walks up to the parent scope that actually holds `variables`.
    const setItems: IResolvedOperation = {
      id: 'set',
      systemName: 'setVariable',
      operationData: {name: 'items', value: ['a', 'b', 'c']},
      instance: setVariable,
    };
    const loop: IResolvedOperation = {
      id: 'loop',
      systemName: forEachSystemName,
      operationData: {
        collection: '$scope.variables.items',
      } as IForEachOperationData,
      instance: forEach,
    };
    const collect: IResolvedOperation = {
      id: 'collect',
      systemName: 'collect',
      operationData: {},
      instance: function (this: IOperationScope, op: any) {
        if (!op.seen) op.seen = [];
        op.seen.push(this.currentItem);
        return op;
      },
    };
    const end: IResolvedOperation = {
      id: 'end',
      systemName: endForEachSystemName,
      operationData: {},
      instance: endForEach,
    };
    action.startOperations.push(setItems, loop, collect, end);

    // test
    const operationData = (await action.start()) as TOperationData;

    // expect: the loop iterated over the variable's collection
    expect(operationData.seen).toEqual(['a', 'b', 'c']);
  });
});
