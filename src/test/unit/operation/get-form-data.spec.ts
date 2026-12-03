import type {IEventbus} from '@eventbus/types.ts';
import {
  getFormData,
  type IGetFormDataOperationData,
} from '@operation/get-form-data.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test} from 'vitest';

describe('getFormData', () => {
  let mockEventbus: IEventbus;

  beforeEach(() => {
    document.body.innerHTML = '';

    // Mock eventbus
    mockEventbus = {
      broadcast: () => {},
    } as any;
  });

  test('should extract form field values into object', () => {
    // Arrange
    document.body.innerHTML = `
      <form id="testForm">
        <input name="email" value="test@example.com" />
        <input name="age" value="25" />
        <select name="country">
          <option value="us" selected>United States</option>
        </select>
      </form>
    `;

    const $form = $(document).find('#testForm');
    const operationData: IGetFormDataOperationData = {
      selectedElement: $form as any,
    };

    // Act
    const result = applyOperation(getFormData, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formData).toEqual({
      email: 'test@example.com',
      age: '25',
      country: 'us',
    });
  });

  test('should throw error if selectedElement is not provided', () => {
    // Arrange
    const operationData: IGetFormDataOperationData = {} as any;

    // Act & Assert
    expect(() => {
      applyOperation(getFormData, operationData, {
        currentIndex: 0,
        services: createMockServices(),
        eventbus: mockEventbus,
        operations: [],
      });
    }).toThrow('getFormData: selectedElement is required');
  });

  test('should throw error if selectedElement is not a form', () => {
    // Arrange
    document.body.innerHTML = '<div id="notForm"></div>';
    const $div = $(document).find('#notForm');
    const operationData: IGetFormDataOperationData = {
      selectedElement: $div as any,
    };

    // Act & Assert
    expect(() => {
      applyOperation(getFormData, operationData, {
        currentIndex: 0,
        services: createMockServices(),
        eventbus: mockEventbus,
        operations: [],
      });
    }).toThrow('getFormData: selectedElement must be a form element');
  });

  test('should handle empty form', () => {
    // Arrange
    document.body.innerHTML = '<form id="emptyForm"></form>';
    const $form = $(document).find('#emptyForm');
    const operationData: IGetFormDataOperationData = {
      selectedElement: $form as any,
    };

    // Act
    const result = applyOperation(getFormData, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formData).toEqual({});
  });

  test('should handle checkboxes and radio buttons', () => {
    // Arrange
    document.body.innerHTML = `
      <form id="testForm">
        <input type="checkbox" name="subscribe" value="yes" checked />
        <input type="radio" name="gender" value="male" checked />
      </form>
    `;

    const $form = $(document).find('#testForm');
    const operationData: IGetFormDataOperationData = {
      selectedElement: $form as any,
    };

    // Act
    const result = applyOperation(getFormData, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formData).toEqual({
      subscribe: 'yes',
      gender: 'male',
    });
  });

  test('should handle multiple values for same name', () => {
    // Arrange
    document.body.innerHTML = `
      <form id="testForm">
        <input type="checkbox" name="interests" value="sports" checked />
        <input type="checkbox" name="interests" value="music" checked />
        <input name="name" value="John" />
      </form>
    `;

    const $form = $(document).find('#testForm');
    const operationData: IGetFormDataOperationData = {
      selectedElement: $form as any,
    };

    // Act
    const result = applyOperation(getFormData, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formData!.name).toBe('John');
    // jQuery serializeArray handles multiple values by creating array or taking last value
    expect(result.formData!.interests).toBeDefined();
  });

  test('given a form with an input named "constructor" valued "x" and an input named "__proto__" valued "z", when getFormData runs, then formData.constructor equals "x" and Object.hasOwn(formData, "__proto__") is true with value "z"', () => {
    // Arrange
    document.body.innerHTML = `
      <form id="testForm">
        <input name="constructor" value="x" />
        <input name="__proto__" value="z" />
        <input name="toString" value="y" />
      </form>
    `;

    // Act
    const result = applyOperation(
      getFormData,
      {selectedElement: $('#testForm')},
      {
        currentIndex: 0,
        eventbus: mockEventbus,
        services: createMockServices(),
        operations: [],
      }
    );

    // Assert
    const formData = result.formData!;
    expect(formData.constructor).toBe('x');
    expect(formData.toString).toBe('y');
    expect(Object.hasOwn(formData, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(formData, '__proto__')?.value).toBe(
      'z'
    );
    expect(Object.getPrototypeOf(formData)).toBe(Object.prototype);
  });

  test('given two checked checkboxes with the same name, when getFormData runs, then their values are collected in an array', () => {
    // Arrange
    document.body.innerHTML = `
      <form id="testForm">
        <input type="checkbox" name="interests" value="sports" checked />
        <input type="checkbox" name="interests" value="music" checked />
        <input type="checkbox" name="interests" value="art" checked />
      </form>
    `;

    // Act
    const result = applyOperation(
      getFormData,
      {selectedElement: $('#testForm')},
      {
        currentIndex: 0,
        eventbus: mockEventbus,
        services: createMockServices(),
        operations: [],
      }
    );

    // Assert
    expect(result.formData!.interests).toEqual(['sports', 'music', 'art']);
  });
});
