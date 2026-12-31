import {addControllerToElement} from '@operation/add-controller-to-element.ts';
import {setElementText} from '@operation/set-element-text.ts';
import {applyOperation} from '@util/apply-operation.ts';
import $ from 'jquery';
import {describe, expect, test, vi} from 'vitest';

describe('setElementText', () => {
  test('given a text with HTML, when run, then it is shown as it is written', () => {
    const selectedElement = $('<p><b>old</b></p>');

    const result = applyOperation(setElementText, {
      selectedElement,
      text: '<img src=x onerror="alert(1)"> & more',
    });

    expect(selectedElement.children()).toHaveLength(0);
    expect(selectedElement.text()).toBe(
      '<img src=x onerror="alert(1)"> & more'
    );
    expect(result).toEqual({selectedElement});
  });

  test.each([
    [0, '0'],
    [false, 'false'],
    ['', ''],
  ])('given %j, when run, then the element shows it', (text, expected) => {
    const selectedElement = $('<p>old</p>');

    applyOperation(setElementText, {selectedElement, text});

    expect(selectedElement.text()).toBe(expected);
  });

  test('given a controller inside and one on the element, when run, then only the one inside is detached', () => {
    // given
    const createController = () => ({
      name: 'test',
      init: vi.fn(),
      attach: vi.fn(),
      detach: vi.fn(),
    });
    const [inside, outside] = [createController(), createController()];
    const selectedElement = $('<p><b>old</b></p>');
    applyOperation(addControllerToElement, {
      selectedElement: selectedElement.find('b'),
      controllerInstance: inside,
    });
    applyOperation(addControllerToElement, {
      selectedElement,
      controllerInstance: outside,
    });

    // test
    applyOperation(setElementText, {selectedElement, text: 'new'});

    // expect
    expect(inside.detach).toHaveBeenCalledTimes(1);
    expect(outside.detach).not.toHaveBeenCalled();
  });

  test('given no element or no text, when run, then it throws and changes nothing', () => {
    const selectedElement = $('<p>old</p>');

    expect(() => applyOperation(setElementText, {text: 'new'} as any)).toThrow(
      'setElementText: selectedElement is required'
    );
    expect(() =>
      applyOperation(setElementText, {selectedElement} as any)
    ).toThrow('setElementText: text is required');
    expect(selectedElement.text()).toBe('old');
  });
});
