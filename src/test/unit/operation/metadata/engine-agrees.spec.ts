import {CanvasController} from '@controllers/canvas-controller.ts';
import {LanguageController} from '@controllers/language-controller.ts';
import * as controllers from '@controllers/metadata/index.ts';
import {ScrubberController} from '@controllers/scrubber-controller.ts';
import {animate} from '@operation/animate.ts';
import {compareDate} from '@operation/compare-date.ts';
import {getFormData} from '@operation/get-form-data.ts';
import {getTextContent} from '@operation/get-text-content.ts';
import * as operations from '@operation/metadata/index.ts';
import type {
  IOperationMetadata,
  TNumberMetadata,
  TValueShape,
} from '@operation/metadata/types.ts';
import {setElementContent} from '@operation/set-element-content.ts';
import {setElementText} from '@operation/set-element-text.ts';
import {setFocus} from '@operation/set-focus.ts';
import {splitString} from '@operation/split-string.ts';
import {substringText} from '@operation/substring-text.ts';
import {validateForm} from '@operation/validate-form.ts';
import {wait} from '@operation/wait.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {findTweenVarsProblems} from '@util/gsap/tween-vars.ts';
import $ from 'jquery';
import {afterEach, describe, expect, test, vi} from 'vitest';

/** What the tags in the source say, against what the engine does. */

const TAGS =
  'a abbr address area article aside audio b base bdi bdo blockquote br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr i iframe img input ins kbd label legend li link main map mark menu meta meter nav object ol optgroup option output p picture pre progress q s samp section select small source span strong sub summary sup table tbody td textarea tfoot th thead time tr track u ul var video wbr'.split(
    ' '
  );

type TMetadata = () => Pick<
  IOperationMetadata<unknown>,
  'element' | 'properties' | 'outputProperties'
>;
const all = Object.entries({...operations, ...controllers}) as unknown as [
  string,
  TMetadata,
][];
const element = (tag: string) => document.createElement(tag);
const run = (operation: unknown, data: object): any =>
  applyOperation(operation as any, data as any);

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the kind of element', () => {
  const matches = (name: string, node: HTMLElement) =>
    $(node).is(
      all.find(([each]) => each === name)?.[1]().element?.selector ?? '*'
    );

  test('every one that is described is tried', () => {
    const names = all.filter(([, get]) => get().element).map(([name]) => name);
    expect(names.sort()).toEqual([
      'LanguageController',
      'ScrubberController',
      'getFormData',
      'getTextContent',
      'setElementContent',
      'setElementText',
      'setFocus',
      'setFormValue',
      'toggleFormElement',
      'validateForm',
    ]);
  });

  test.each([
    ['getFormData', getFormData],
    ['validateForm', validateForm],
  ])('%s throws for every other element', (name, operation) => {
    for (const tag of TAGS) {
      const act = () => run(operation, {selectedElement: $(element(tag))});
      if (matches(name, element(tag))) {
        expect(act).not.toThrow();
      } else {
        expect(act, tag).toThrow(/must be a form/);
      }
    }
  });

  test.each([
    ['setFormValue', 'value'],
    ['toggleFormElement', 'disabled'],
  ])('%s asks for the elements that have a %s', (name, property) => {
    // A browser also switches these two off; jsdom has no such property for them
    const elsewhere = property === 'disabled' ? ['link', 'style'] : [];
    for (const tag of TAGS) {
      expect(matches(name, element(tag)), tag).toBe(
        property in element(tag) || elsewhere.includes(tag)
      );
    }
  });

  test.each([
    // A colgroup can only have elements `col`
    [
      'setElementContent',
      setElementContent,
      (tag: string) => ({template: tag === 'colgroup' ? '<col>' : 'text'}),
    ],
    ['setElementText', setElementText, () => ({text: 'text'})],
  ] as const)(
    '%s shows nothing in another element',
    (name, operation, dataOf) => {
      for (const tag of TAGS) {
        const node = element(tag);
        const before = node.outerHTML;
        run(operation, {selectedElement: $(node), ...dataOf(tag)});
        expect(node.outerHTML !== before, tag).toBe(matches(name, node));
      }
    }
  );

  test('getTextContent finds nothing in an element that cannot have text', () => {
    for (const tag of TAGS.filter(
      each => !matches('getTextContent', element(each))
    )) {
      document.body.innerHTML = `<${tag}>text`;
      const selectedElement = $(
        // The parser leaves out a `col` outside a table
        (document.body.firstElementChild as HTMLElement | null) ?? element(tag)
      );
      expect(run(getTextContent, {selectedElement}).textContent, tag).toBe('');
    }
  });

  test('setFocus: what takes the focus is described', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const nodes = TAGS.flatMap(tag => {
      const withTabindex = element(tag);
      withTabindex.setAttribute('tabindex', '-1');
      const withAddress = element(tag);
      withAddress.setAttribute('href', '#');
      return [element(tag), withTabindex, withAddress];
    });
    for (const node of nodes) {
      document.body.append(node);
      run(setFocus, {selectedElement: $(node)});
      if (document.activeElement === node) {
        expect(matches('setFocus', node), node.outerHTML).toBe(true);
      }
      node.remove();
    }
    expect(warning).toHaveBeenCalled();
    warning.mockRestore();
  });

  const attach = (controller: any, node: HTMLElement) => () => {
    controller.init({selectedElement: $(node)});
    controller.attach(createMockEventbus(), {} as any);
  };

  test('ScrubberController throws for everything that is no slider', () => {
    const inputs = ['text', 'number', 'checkbox'].map(type =>
      Object.assign(element('input'), {type})
    );
    for (const node of [...TAGS.map(element), ...inputs]) {
      expect(matches('ScrubberController', node), node.outerHTML).toBe(false);
      expect(attach(new ScrubberController(), node)).toThrow(/must be an/);
    }
    const slider = Object.assign(element('input'), {type: 'range'});
    expect(matches('ScrubberController', slider)).toBe(true);
  });

  test('LanguageController throws for an element without language buttons', () => {
    for (const html of ['', '<button>x</button>', '<button value="">x']) {
      const node = Object.assign(element('div'), {innerHTML: html});
      expect(matches('LanguageController', node), html).toBe(false);
      expect(attach(new LanguageController(), node)).toThrow(/no language/);
    }
    const menu = Object.assign(element('div'), {
      innerHTML: '<button value="nl-NL">x</button>',
    });
    expect(matches('LanguageController', menu)).toBe(true);
  });
});

describe('the limits of numbers', () => {
  const split = (limit?: number) =>
    run(splitString, {textContent: 'a,b,c', delimiter: ',', limit}).resultArray;
  const part = (start: number, end?: number) =>
    run(substringText, {textContent: 'hello', start, end}).substring;
  const errors = (rules: object) =>
    run(validateForm, {
      selectedElement: $('<form><input name="n" value="abc"></form>'),
      validationRules: {n: rules},
    }).validationErrors;
  const init = (controller: {init(data: any): void}, data: object) => () =>
    controller.init({selectedElement: $('<p>'), ...data});
  const tween = (vars: object) => () => {
    const [problem] = findTweenVarsProblems(vars, 'to');
    if (problem) {
      throw new Error(problem.message);
    }
  };

  /** Per limit: what throws outside it, and what does not at its edge */
  const THROWS: Record<string, readonly (readonly [() => unknown, boolean])[]> =
    {
      'compareDate.date1': [
        [() => run(compareDate, {date1: 8.65e15, date2: 0}), true],
        [() => run(compareDate, {date1: 8.64e15, date2: 0}), false],
      ],
      'compareDate.date2': [
        [() => run(compareDate, {date1: 0, date2: -8.65e15}), true],
        [() => run(compareDate, {date1: 0, date2: -8.64e15}), false],
      ],
      'CanvasController.maxPixelRatio': [
        [init(new CanvasController(), {renderer: 'r', maxPixelRatio: 0}), true],
        [
          init(new CanvasController(), {renderer: 'r', maxPixelRatio: 1}),
          false,
        ],
      ],
      'ScrubberController.step': [
        [init(new ScrubberController(), {step: 0}), true],
        [init(new ScrubberController(), {step: 0.1}), false],
      ],
      'ScrubberController.pageStep': [
        [init(new ScrubberController(), {pageStep: 0}), true],
        [init(new ScrubberController(), {pageStep: 0.1}), false],
      ],
      ...Object.fromEntries(
        ['from', 'to'].flatMap(side =>
          ['duration', 'delay', 'repeatDelay'].map(key => [
            `tween.${side}.${key}`,
            [
              [tween({[key]: -1}), true],
              [tween({[key]: 0}), false],
            ] as const,
          ])
        )
      ),
    };

  test.each(Object.entries(THROWS))('%s throws', (_id, calls) => {
    for (const [call, throws] of calls) {
      if (throws) {
        expect(call).toThrow();
      } else {
        expect(call).not.toThrow();
      }
    }
  });

  /** Per limit: a number outside it, and the same outcome in another way */
  const SAME: Record<string, readonly [unknown, unknown]> = {
    'splitString.limit': [split(-1), split()],
    'substringText.start': [part(-5, 2), part(0, 2)],
    'substringText.end': [part(2, -1), part(0, 2)],
    'validateForm.validationRules.maxLength': [errors({maxLength: 0}), {}],
    'validateForm.validationRules.minLength': [errors({minLength: -1}), {}],
  };

  test.each(Object.entries(SAME))(
    '%s goes on with something else',
    (_id, [outside, other]) => {
      expect(outside).toEqual(other);
    }
  );

  test('a time outside the limits is over at once', async () => {
    const waited = run(wait, {milliseconds: -5});
    const animated = run(animate, {
      selectedElement: $('<p>'),
      animationProperties: {width: 5},
      animationDuration: -5,
    });
    await expect(Promise.all([waited, animated])).resolves.toBeDefined();
  });

  const numbersIn = (shape: TValueShape | undefined): [string, any][] => {
    if (typeof shape !== 'object') {
      return [];
    }
    if ('fields' in shape) {
      return Object.entries(shape.fields).flatMap(
        ([name, field]): [string, any][] =>
          field.number
            ? [[`.${name}`, field.number]]
            : numbersIn(field.shape).map(([path, number]) => [
                `.${name}${path}`,
                number,
              ])
      );
    }
    if ('valuesOf' in shape) {
      return numbersIn(shape.valuesOf);
    }
    if ('items' in shape) {
      return numbersIn(shape.items);
    }
    return 'anyOf' in shape ? shape.anyOf.flatMap(numbersIn) : [];
  };

  test('every one that is described is tried', () => {
    const limits = all.flatMap(([owner, get]) =>
      Object.entries(get().properties ?? {}).flatMap(([name, property]) => {
        const {number, shape} = property as {
          number?: TNumberMetadata;
          shape?: TValueShape;
        };
        return [['', number] as const, ...numbersIn(shape)]
          .filter(([, each]) => each?.otherwise)
          .map(([path]) => `${owner}.${name}${path}`);
      })
    );
    // jsdom does not scroll, and has no limit of 32 bits for a timer
    const elsewhere = [
      'animate.animationDuration',
      'scrollToPosition.y',
      'wait.milliseconds',
    ];
    expect(limits.sort()).toEqual(
      [...Object.keys(THROWS), ...Object.keys(SAME), ...elsewhere].sort()
    );
  });
});
