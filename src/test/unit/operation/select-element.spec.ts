import type {IEventbus} from '@eventbus/types.ts';
import {
  type ISelectElementOperationData,
  selectElement,
} from '@operation/select-element.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test, vi} from 'vitest';

function createMockElement(selectedElement: any) {
  return {
    find: vi.fn().mockReturnValue(selectedElement),
  };
}

const eventbus = {} as IEventbus;

describe('selectElement', () => {
  test('should select the element based on the specified selector', () => {
    // given
    const selectedElement = {
      length: 1,
    };
    const mockElement = createMockElement(selectedElement);
    const operationData = {
      selector: '.testClass',
    } as any as ISelectElementOperationData;

    // test
    const newData = applyOperation(selectElement, operationData, {
      currentIndex: -1,
      services: createMockServices({engineRoot: mockElement as any}),
      eventbus,
      operations: [],
    }) as ISelectElementOperationData;

    // expect
    expect(newData.selectedElement).toBe(selectedElement);
    expect(mockElement.find).toHaveBeenCalledWith('.testClass');
  });

  test('should select the element based on the resolved selector', () => {
    // given
    const selectedElement = {
      length: 1,
    };
    const mockElement = createMockElement(selectedElement);
    const operationData = {
      selector: '$operationdata.customSelector',
      customSelector: '.testClass',
    } as any as ISelectElementOperationData;

    // test
    const newData = applyOperation(selectElement, operationData, {
      currentIndex: -1,
      services: createMockServices({engineRoot: mockElement as any}),
      eventbus,
      operations: [],
    }) as ISelectElementOperationData;

    // expect
    expect(newData.selectedElement).toBe(selectedElement);
    expect(mockElement.find).toHaveBeenCalledWith('.testClass');
  });

  test('should select the element based on the specified selector from the existing root', () => {
    // given
    const selectedElement = {
      length: 1,
    };
    const mockElement = createMockElement(selectedElement);
    const operationData = {
      selector: '.testClass',
      useSelectedElementAsRoot: true,
      selectedElement: mockElement as any as JQuery,
    } as any as ISelectElementOperationData;

    // test
    const newData = applyOperation(
      selectElement,
      operationData
    ) as ISelectElementOperationData;

    // expect
    expect(newData.selectedElement).toBe(selectedElement);
    expect(mockElement.find).toHaveBeenCalledWith('.testClass');
  });

  test('should remove the selector and useSelectedElementAsRoot from the operation data', () => {
    // given
    const selectedElement = {
      length: 1,
    };
    const mockElement = createMockElement(selectedElement);
    const operationData = {
      selector: '.testClass',
      useSelectedElementAsRoot: true,
      selectedElement: mockElement as any as JQuery,
    } as any as ISelectElementOperationData;

    // test
    const newData = applyOperation(
      selectElement,
      operationData
    ) as ISelectElementOperationData;

    // expect
    expect('selector' in newData).toBe(false);
    expect('useSelectedElementAsRoot' in newData).toBe(false);
  });

  test('should throw error when selector is empty string', () => {
    // given
    const operationData = {
      selector: '',
    } as ISelectElementOperationData;

    // test & expect
    expect(() => applyOperation(selectElement, operationData)).toThrow(
      'selectElement: selector is either empty or not defined.'
    );
  });

  test('should throw error when selector is undefined', () => {
    // given
    const operationData = {} as ISelectElementOperationData;

    // test & expect
    expect(() => applyOperation(selectElement, operationData)).toThrow(
      'selectElement: selector is either empty or not defined.'
    );
  });
});

describe('selectElement without an engine root', () => {
  test('given services without an engine, when selectElement runs without useSelectedElementAsRoot, then it throws instead of selecting nothing', () => {
    const operationData = {
      selector: '.title',
      useSelectedElementAsRoot: false,
    } as any as ISelectElementOperationData;

    expect(() => applyOperation(selectElement, operationData)).toThrow(
      'createDefaultScope: engine services are not available here (no engine)'
    );
  });
});
