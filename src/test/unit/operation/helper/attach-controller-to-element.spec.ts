import {attachControllerToElement} from '@operation/helper/attach-controller-to-element.ts';
import {getElementControllers} from '@operation/helper/get-element-data.ts';
import $ from 'jquery';
import {describe, expect, test, vi} from 'vitest';

const createController = (name: string) => ({
  name,
  init: vi.fn(),
  attach: vi.fn(),
  detach: vi.fn(),
});

describe('attachControllerToElement', () => {
  test('should attach the given controller to the given element', () => {
    const element = $('<div/>');
    const controller = createController('A');

    attachControllerToElement(element, controller);

    expect(getElementControllers(element)).toEqual([controller]);
  });

  test('given a selection of which one element has a controller, when another is attached, then each element has its own list and nothing is lost', () => {
    const first = $('<div/>');
    const second = $('<div/>');
    const [a, b, c] = ['A', 'B', 'C'].map(createController);

    attachControllerToElement(second, a);
    attachControllerToElement(first.add(second), b);
    attachControllerToElement(first, c);

    expect(getElementControllers(first)).toEqual([b, c]);
    expect(getElementControllers(second)).toEqual([a, b]);
  });
});
