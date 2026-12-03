import type {IEventbus} from '@eventbus/types.ts';
import {
  formatText,
  type IFormatTextOperationData,
} from '@operation/format-text.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {beforeEach, describe, expect, test} from 'vitest';

describe('formatText', () => {
  let mockEventbus: IEventbus;

  beforeEach(() => {
    mockEventbus = {
      broadcast: () => {},
    } as any;
  });

  test('should format text to uppercase', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: 'hello world',
      transformation: 'uppercase',
      formattedText: '',
    };

    // Act
    const result = applyOperation(formatText, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formattedText).toBe('HELLO WORLD');
  });

  test('should format text to lowercase', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: 'HELLO WORLD',
      transformation: 'lowercase',
      formattedText: '',
    };

    // Act
    const result = applyOperation(formatText, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formattedText).toBe('hello world');
  });

  test('should capitalize first letter', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: 'hello world',
      transformation: 'capitalize',
      formattedText: '',
    };

    // Act
    const result = applyOperation(formatText, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formattedText).toBe('Hello world');
  });

  test('should format text to titlecase', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: 'hello world test',
      transformation: 'titlecase',
      formattedText: '',
    };

    // Act
    const result = applyOperation(formatText, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formattedText).toBe('Hello World Test');
  });

  test('should trim whitespace', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: '  hello world  ',
      transformation: 'trim',
      formattedText: '',
    };

    // Act
    const result = applyOperation(formatText, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect(result.formattedText).toBe('hello world');
  });

  test('should throw error for unknown transformation', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: 'test',
      transformation: 'unknown' as any,
      formattedText: '',
    };

    // Act & Assert
    expect(() => {
      applyOperation(formatText, operationData, {
        currentIndex: 0,
        services: createMockServices(),
        eventbus: mockEventbus,
        operations: [],
      });
    }).toThrow('formatText: unknown transformation type "unknown"');
  });

  test('should throw error if textContent not provided', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: null as any,
      transformation: 'uppercase',
      formattedText: '',
    };

    // Act & Assert
    expect(() => {
      applyOperation(formatText, operationData, {
        currentIndex: 0,
        services: createMockServices(),
        eventbus: mockEventbus,
        operations: [],
      });
    }).toThrow('formatText: textContent is required');
  });

  test('should erase transformation property', () => {
    // Arrange
    const operationData: IFormatTextOperationData = {
      textContent: 'test',
      transformation: 'uppercase',
      formattedText: '',
    };

    // Act
    applyOperation(formatText, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    // Assert
    expect('transformation' in operationData).toBe(false);
  });

  test.each([
    ["don't stop", "Don't Stop"],
    ['émile zola', 'Émile Zola'],
    ['it’s fine', 'It’s Fine'],
    ['(hello) world-wide', '(Hello) World-Wide'],
    ['3rd place', '3rd Place'],
  ])(
    'given textContent %j and transformation titlecase, when formatText runs, then formattedText is %j',
    (textContent, expected) => {
      // Arrange
      const operationData: IFormatTextOperationData = {
        textContent,
        transformation: 'titlecase',
        formattedText: '',
      };

      // Act
      const result = applyOperation(formatText, operationData, {
        currentIndex: 0,
        services: createMockServices(),
        eventbus: mockEventbus,
        operations: [],
      });

      // Assert
      expect(result.formattedText).toBe(expected);
    }
  );
});
