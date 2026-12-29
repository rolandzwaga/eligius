import type {IEventbus} from '@eventbus/types.ts';
import {type ISetFocusOperationData, setFocus} from '@operation/set-focus.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test, vi} from 'vitest';

describe('setFocus', () => {
  let mockEventbus: IEventbus;

  beforeEach(() => {
    document.body.innerHTML = '';
    mockEventbus = {broadcast: () => {}} as any;
  });

  test('should set focus to element', () => {
    document.body.innerHTML = '<input id="test" type="text" />';
    const $input = $(document).find('#test');
    let focusCalled = false;
    ($input[0] as any).focus = () => {
      focusCalled = true;
    };

    const operationData: ISetFocusOperationData = {
      selectedElement: $input as any,
    };

    applyOperation(setFocus, operationData, {
      currentIndex: 0,
      services: createMockServices(),
      eventbus: mockEventbus,
      operations: [],
    });

    expect(focusCalled).toBe(true);
  });

  test('should throw error if selectedElement not provided', () => {
    const operationData: ISetFocusOperationData = {
      selectedElement: null as any,
    };

    expect(() => {
      applyOperation(setFocus, operationData, {
        currentIndex: 0,
        services: createMockServices(),
        eventbus: mockEventbus,
        operations: [],
      });
    }).toThrow('selectedElement is required');
  });

  function focus(
    html: string,
    data: Partial<ISetFocusOperationData> = {},
    bySeek = false
  ) {
    document.body.innerHTML = html;
    const selectedElement = $(document.body).children().first();
    const result = applyOperation(
      setFocus,
      {selectedElement, ...data},
      {
        currentIndex: 0,
        services: createMockServices(),
        eventbus: mockEventbus,
        operations: [],
        bySeek,
      }
    );
    return {element: selectedElement[0], result};
  }

  test('given a run that a seek started, when the operation runs, then the focus stays where it is without a warning', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // test
    const {element} = focus('<button>Next</button>', {}, true);

    // expect
    expect(document.activeElement).not.toBe(element);
    expect(warn).not.toHaveBeenCalled();
  });

  test.each([
    [undefined, false],
    [false, false],
    [true, true],
  ])(
    'given preventScroll %s, when the operation runs, then the browser is told %s and the setting is erased',
    (preventScroll, expected) => {
      // given
      const spy = vi.spyOn(HTMLElement.prototype, 'focus');

      // test
      const {element, result} = focus('<button>Next</button>', {preventScroll});

      // expect
      expect(spy).toHaveBeenCalledWith({preventScroll: expected});
      expect(document.activeElement).toBe(element);
      expect(Object.keys(result as object)).toEqual(['selectedElement']);
    }
  );

  test.each([
    ['a heading without a tabindex', '<h1 id="title">One</h1>'],
    ['a disabled button', '<button id="title" disabled>One</button>'],
  ])(
    'given %s, when the operation runs, then a warning names the element',
    (_name, html) => {
      // given
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // test
      focus(html);

      // expect
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(
        /^setFocus: <(h1|button) id="title"> did not take the focus/
      );
    }
  );

  test('given a heading with tabindex -1, when the operation runs, then it has the focus without a warning', () => {
    // given
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // test
    const {element} = focus('<h1 tabindex="-1">One</h1>');

    // expect
    expect(document.activeElement).toBe(element);
    expect(warn).not.toHaveBeenCalled();
  });
});
