import {endForEach} from '@operation/end-for-each.ts';
import type {IOperationScope} from '@operation/index.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test} from 'vitest';

describe('endForEach', () => {
  test('should return the operation data', () => {
    // given
    const context: IOperationScope = {
      currentIndex: -1,
      services: createMockServices(),
      eventbus: {} as any,
      operations: [],
    };
    const operationData = {};

    // test
    const result = applyOperation(endForEach, operationData, context);

    // expect
    expect(result).toBe(operationData);
  });
  test('should increment loopIndex and restart the newIndex when the current is lower than the loopLength', () => {
    // given
    const context: IOperationScope = {
      currentIndex: -1,
      loopIndex: 1,
      loopLength: 10,
      loopStartIndex: 5,
      newIndex: 10,
      eventbus: {} as any,
      services: createMockServices(),
      operations: [],
    };
    const operationData = {};

    // test
    applyOperation(endForEach, operationData, context);

    // expect
    expect(context.loopIndex).toBe(2);
    expect(context.loopLength).toBe(10);
    expect(context.loopStartIndex).toBe(5);
    expect(context.newIndex).toBe(5);
  });
});
