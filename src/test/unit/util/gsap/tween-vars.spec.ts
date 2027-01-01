import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  assertTweenVars,
  findMisplacedTiming,
  findTweenEases,
  findTweenVarsProblems,
  getTweenPropertyGroups,
  hasOwnDuration,
} from '@util/gsap/tween-vars.ts';
import {gsap} from 'gsap';
import {beforeEach, describe, expect, test, vi} from 'vitest';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function collectObjects(value: unknown, found = new Set<unknown>()) {
  if (value !== null && typeof value === 'object') {
    found.add(value);
    for (const child of Object.values(value)) {
      collectObjects(child, found);
    }
  }
  return found;
}

const problemPaths = (vars: unknown) =>
  findTweenVarsProblems(vars, 'to').map(({path}) => path);

describe('tween vars', () => {
  let box: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<div id="box"></div><div id="other"></div>';
    box = document.querySelector<HTMLElement>('#box')!;
  });

  describe('findTweenVarsProblems', () => {
    test.each([
      ['cssText', {cssText: 'color: red'}],
      ['onComplete', {onComplete: 'remove'}],
      ['onclick', {onclick: 1}],
      ['x', {x: () => 100}],
      ['x', {x: undefined}],
      ['x', {x: Number.NaN}],
      ['x', {x: new Date(0)}],
    ])(
      'given an unsafe %s, when checked, then a problem is returned',
      (key, vars) => {
        expect(problemPaths(vars)).toEqual([`to.${key}`]);
      }
    );

    test('given a callback inside keyframes, a percentage keyframe or a stagger, when checked, then the full path is returned', () => {
      expect(
        problemPaths({keyframes: [{x: 1}, {x: 2, onComplete: 'a'}]})
      ).toEqual(['to.keyframes[1].onComplete']);
      expect(problemPaths({keyframes: {'50%': {onUpdate: 'a'}}})).toEqual([
        "to.keyframes['50%'].onUpdate",
      ]);
      expect(problemPaths({stagger: {each: 0.1, onStart: 'a'}})).toEqual([
        'to.stagger.onStart',
      ]);
    });

    test.each(['__proto__', 'constructor', 'prototype'])(
      'given %s at depth two, when checked, then a problem with the full path is returned',
      key => {
        const vars = JSON.parse(
          `{"stagger": {"${key}": {"x": 1}}, "keyframes": [{"${key}": 1}]}`
        );

        expect(problemPaths(vars)).toEqual([
          `to.stagger.${key}`,
          `to.keyframes[0].${key}`,
        ]);
      }
    );

    test.each([
      'onclick',
      'onClick',
      'style',
      'src',
      'srcdoc',
      'href',
      'HREF',
      'action',
      'formaction',
      'srcset',
      'poster',
      'data',
    ])('given attr.%s, when checked, then it is refused', name => {
      expect(problemPaths({attr: {[name]: 'a'}})).toEqual([`to.attr.${name}`]);
      expect(problemPaths({keyframes: {attr: [{[name]: 'a'}]}})).toEqual([
        `to.keyframes.attr[0].${name}`,
      ]);
    });

    test('given attr.xlink:href, when checked, then it is refused; given attr.cx or attr.id, then it passes', () => {
      expect(problemPaths({attr: {'xlink:href': 'a'}})).toEqual([
        "to.attr['xlink:href']",
      ]);
      expect(problemPaths({attr: {cx: 10, id: 'a'}})).toEqual([]);
    });

    test('given a random( string or stagger.from random, when checked, then it is refused with the reason', () => {
      const problems = findTweenVarsProblems(
        {
          x: 'random(-100, 100)',
          stagger: {each: 0.1, from: 'random'},
          keyframes: {y: [0, 'random(1, 2)']},
        },
        'to'
      );

      expect(problems.map(({path}) => path)).toEqual([
        'to.x',
        'to.stagger.from',
        'to.keyframes.y[1]',
      ]);
      for (const {message} of problems) {
        expect(message).toContain('random');
        expect(message).toContain('same picture');
      }
    });

    test.each([
      'paused',
      'lazy',
      'overwrite',
      'immediateRender',
      'runBackwards',
      'startAt',
      'inherit',
      'id',
      'data',
      'callbackScope',
      'repeatRefresh',
      'reversed',
      'scrollTrigger',
      'modifiers',
      'endArray',
    ])('given %s, when checked, then it is refused', key => {
      expect(problemPaths({[key]: true})).toEqual([`to.${key}`]);
      expect(problemPaths({keyframes: [{[key]: true}]})).toEqual([
        `to.keyframes[0].${key}`,
      ]);
    });

    test('given negative or infinite times, when checked, then each is refused', () => {
      expect(
        problemPaths({
          duration: -1,
          delay: Number.POSITIVE_INFINITY,
          repeatDelay: -0.5,
          stagger: -0.1,
        })
      ).toEqual(['to.duration', 'to.delay', 'to.repeatDelay', 'to.stagger']);
      expect(
        problemPaths({
          stagger: {each: -1, amount: -1},
          keyframes: [{duration: -1}],
        })
      ).toEqual([
        'to.stagger.each',
        'to.stagger.amount',
        'to.keyframes[0].duration',
      ]);
    });

    test.each([
      ['keyframes', {keyframes: 5}, 'keyframes must be a list or an object'],
      ['keyframes', {keyframes: null}, 'keyframes must be a list or an object'],
      [
        'keyframes[1]',
        {keyframes: [{x: 1}, 5]},
        'a keyframe must be an object with vars',
      ],
      ['attr', {attr: 5}, 'attr must be an object with attribute names'],
      [
        'attr',
        {attr: [{cx: 1}]},
        'attr must be an object with attribute names',
      ],
      [
        "keyframes['50%'].attr",
        {keyframes: {'50%': {attr: 5}}},
        'attr must be an object with attribute names',
      ],
      [
        'keyframes.attr',
        {keyframes: {attr: {cx: 1}}},
        'a list of values under a property',
      ],
      [
        'keyframes.attr[0]',
        {keyframes: {attr: [5]}},
        'attr must be an object with attribute names',
      ],
    ])(
      'given %s of the wrong shape, when checked, then it is refused (%j)',
      (path, vars, message) => {
        const problems = findTweenVarsProblems(vars, 'to');

        expect(problems.map(problem => problem.path)).toEqual([`to.${path}`]);
        expect(problems[0].message).toContain(message);
      }
    );

    test('given timing keys inside a percentage keyframe or next to one, when checked, then all but the eases are refused', () => {
      // GSAP takes them for properties, which changes the other tracks
      expect(
        problemPaths({
          keyframes: {
            '0%': {opacity: 0, duration: 1, easeEach: 'none'},
            '50%': {opacity: 0.5, repeat: 2, ease: 'none'},
            stagger: 1,
            ease: 'none',
            easeEach: 'none',
          },
        })
      ).toEqual([
        "to.keyframes['0%'].duration",
        "to.keyframes['0%'].easeEach",
        "to.keyframes['50%'].repeat",
        'to.keyframes.stagger',
      ]);
      expect(() =>
        assertTweenVars({keyframes: {'50%': {x: 1, repeat: 2}}}, [box], 'to')
      ).toThrow(
        "to.keyframes['50%'].repeat: this setting is not allowed at this place"
      );
    });

    test('given negative values that are not times, when checked, then they pass', () => {
      expect(problemPaths({x: -100, repeat: -1})).toEqual([]);
    });

    test('given chains that are not resolved yet, when checked, then they pass', () => {
      expect(
        problemPaths({
          duration: '$operationdata.duration',
          attr: '$operationdata.attributes',
          keyframes: '$operationdata.frames',
        })
      ).toEqual([]);
    });

    test('given vars that are not a plain object, when checked, then a problem is returned', () => {
      expect(problemPaths('x')).toEqual(['to']);
      expect(problemPaths([])).toEqual(['to']);
      expect(problemPaths(null)).toEqual(['to']);
    });

    test('given circular vars, when checked, then the cycle is refused', () => {
      const frame: Record<string, unknown> = {x: 1};
      frame.keyframes = [frame];

      expect(problemPaths({keyframes: [frame]})).toEqual([
        'to.keyframes[0].keyframes[0]',
      ]);
    });
  });

  describe('assertTweenVars', () => {
    const memberVars: [string, Record<string, unknown>][] = [
      ['remove', {remove: 1}],
      ['click', {click: 1}],
      ['replaceChildren', {replaceChildren: 'x'}],
      ['innerHTML', {innerHTML: '<b>'}],
    ];

    test.each(memberVars)(
      'given the element member %s, when asserted, then it throws and names the key path',
      (key, vars) => {
        expect(() => assertTweenVars(vars, [box], 'to')).toThrow(
          `to.${key}: tween vars animate CSS properties, CSS variables and attributes only`
        );
      }
    );

    test.each(memberVars)(
      'given the element member %s in any keyframe form, when asserted, then it throws',
      (key, vars) => {
        const value = vars[key];

        expect(() => assertTweenVars({keyframes: [vars]}, [box], 'to')).toThrow(
          `to.keyframes[0].${key}: `
        );
        expect(() =>
          assertTweenVars({keyframes: {'50%': vars}}, [box], 'to')
        ).toThrow(`to.keyframes['50%'].${key}: `);
        expect(() =>
          assertTweenVars({keyframes: {[key]: [value, value]}}, [box], 'to')
        ).toThrow(`to.keyframes.${key}: `);
      }
    );

    test.each([
      {opacity: {remove: 1}},
      {keyframes: [[{remove: 1}]]},
      {x: 'abc'},
    ])(
      'given an object keyframe that is neither a percentage nor a list, when asserted, then it throws (%j)',
      keyframes => {
        expect(() => assertTweenVars({keyframes}, [box], 'to')).toThrow(
          /^to\.keyframes[.[]\w+]?: /
        );
      }
    );

    test.each(memberVars)(
      'given %s and the real gsap, when the checked path is used, then assertTweenVars has thrown first and the element is still in the document',
      (_key, vars) => {
        expect(() => {
          const checked = assertTweenVars(vars, [box], 'to');
          gsap
            .timeline({paused: true})
            .to(box, {...checked, duration: 1})
            .totalTime(0.3, true);
        }).toThrow('to.');

        expect(document.body.contains(box)).toBe(true);
        expect(gsap.getTweensOf(box)).toEqual([]);
      }
    );

    test('given a key that findTweenVarsProblems refuses, when asserted, then the first problem is thrown', () => {
      expect(() =>
        assertTweenVars({x: 1, onStart: 'a', paused: true}, [box], 'to')
      ).toThrow('to.onStart: ');
    });

    test.each([
      ['attr', {attr: 'cx'}],
      ['keyframes', {keyframes: 'x'}],
      ['keyframes[0]', {keyframes: ['x']}],
    ])(
      'given %s with the wrong shape, when asserted, then it throws',
      (path, vars) => {
        expect(() => assertTweenVars(vars, [box], 'to')).toThrow(
          `to.${path}: `
        );
      }
    );

    test('given an unknown key such as opactiy, when asserted, then it is dropped with one warning that suggests opacity and the rest is returned', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const checked = assertTweenVars(
        {
          opactiy: 1,
          x: 10,
          keyframes: [{opactiy: 0, y: 1}, {opactiy: 1}],
        },
        [box],
        'to'
      );

      expect(checked).toEqual({x: 10, keyframes: [{y: 1}, {}]});
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('to.opactiy');
      expect(warn.mock.calls[0][0]).toContain("'opacity'");
    });

    test('given an unknown stagger key, when asserted, then it is dropped with a warning that suggests the right one', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const checked = assertTweenVars(
        {x: 1, stagger: {eahc: 0.1, from: 'end'}},
        [box],
        'to'
      );

      expect(checked).toEqual({x: 1, stagger: {from: 'end'}});
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("'each'");
    });

    test('given a CSS name that one of the elements does not know, when asserted, then it is dropped with a warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const plain = document.createElementNS('urn:test', 'plain');

      expect(assertTweenVars({color: 'red', x: 1}, [box, plain], 'to')).toEqual(
        {x: 1}
      );
      expect(warn).toHaveBeenCalledTimes(1);
    });

    test('given transforms, colours, CSS variables, staggers and both keyframe forms, when asserted, then they pass and the result shares no object with the input', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const vars = {
        x: '+=100',
        rotation: 45,
        autoAlpha: 1,
        transformOrigin: '50% 50%',
        backgroundColor: '#ff0000',
        '--progress': 1,
        attr: {cx: 10},
        duration: 2,
        ease: 'power1.inOut',
        repeat: -1,
        yoyo: true,
        stagger: {amount: 1, from: [0.5, 0.5], grid: 'auto', ease: 'none'},
        keyframes: [
          {x: 1, duration: 1, stagger: {each: 0.1}},
          {
            keyframes: {
              '0%': {scale: 1, attr: {r: 1}},
              '50%': {scale: 2, ease: 'none'},
              opacity: [0, 1, 0],
              attr: [{r: 1}, {r: 2}],
              easeEach: 'none',
            },
          },
        ],
      };
      const input = collectObjects(vars);

      const checked = assertTweenVars(
        vars,
        [box, document.querySelector('#other')!],
        'to'
      );

      expect(checked).toEqual(vars);
      expect(warn).not.toHaveBeenCalled();
      const shared = [...collectObjects(checked)].filter(it => input.has(it));
      expect(shared).toEqual([]);
    });

    test('given vendor-prefixed names in lower camel case, when asserted, then the copy has the form that GSAP can revert', () => {
      expect(
        assertTweenVars(
          {
            webkitTextStrokeWidth: '4px',
            keyframes: [{webkitFilter: 'none'}],
          },
          [box],
          'to'
        )
      ).toEqual({
        WebkitTextStrokeWidth: '4px',
        keyframes: [{WebkitFilter: 'none'}],
      });
      expect(
        assertTweenVars(
          {
            keyframes: {
              '50%': {webkitFilter: 'none'},
              webkitTextStrokeWidth: ['1px', '2px'],
            },
          },
          [box],
          'to'
        )
      ).toEqual({
        keyframes: {
          '50%': {WebkitFilter: 'none'},
          WebkitTextStrokeWidth: ['1px', '2px'],
        },
      });
    });

    test('given frozen vars, when asserted, then the copy is writable', () => {
      const vars = deepFreeze({
        x: 1,
        stagger: {each: 0.1},
        keyframes: [{y: 1}],
      });

      const checked = assertTweenVars(vars, [box], 'to');

      for (const copy of collectObjects(checked)) {
        expect(Object.isFrozen(copy)).toBe(false);
      }
      checked.x = 2;
      expect(checked.x).toBe(2);
      expect(vars.x).toBe(1);
    });
  });

  describe('findTweenEases', () => {
    test('given eases in the vars, a stagger and both forms of keyframes, when collected, then each has its path', () => {
      expect(
        findTweenEases(
          {
            ease: 'a',
            yoyoEase: true,
            easeReverse: 'b',
            stagger: {each: 0.1, ease: 'c'},
            keyframes: [{x: 1, ease: 'd'}],
          },
          'to'
        )
      ).toEqual([
        {path: 'to.ease', ease: 'a'},
        {path: 'to.easeReverse', ease: 'b'},
        {path: 'to.stagger.ease', ease: 'c'},
        {path: 'to.keyframes[0].ease', ease: 'd'},
      ]);
      expect(
        findTweenEases(
          {keyframes: {'50%': {x: 1, ease: 'a'}, easeEach: 'b', x: [1, 2]}},
          'to'
        )
      ).toEqual([
        {path: "to.keyframes['50%'].ease", ease: 'a'},
        {path: 'to.keyframes.easeEach', ease: 'b'},
      ]);
    });

    test('given an attribute named ease, when collected, then it is not an ease', () => {
      expect(findTweenEases({attr: {ease: 'a'}}, 'to')).toEqual([]);
    });
  });

  describe('findMisplacedTiming', () => {
    test('given timing settings among the from vars, when checked, then each is returned with its path', () => {
      expect(
        findMisplacedTiming({x: 1, duration: 1, ease: 'none'}).map(
          ({path}) => path
        )
      ).toEqual(['from.duration', 'from.ease']);
      expect(findMisplacedTiming({x: 1})).toEqual([]);
      expect(findMisplacedTiming('$globaldata.vars')).toEqual([]);
    });
  });

  describe('hasOwnDuration', () => {
    test.each([
      [{duration: 1}, true],
      [{keyframes: [{x: 1}, {x: 2, duration: 1}]}, true],
      [{x: 1}, false],
      [{duration: null}, false],
      [{keyframes: [{x: 1}, {x: 2}]}, false],
      [{keyframes: {'50%': {x: 1}}}, false],
    ])('given %j, when asked, then it is %s', (vars, expected) => {
      expect(hasOwnDuration(vars)).toBe(expected);
    });
  });

  describe('getTweenPropertyGroups', () => {
    const groupsOf = (key: string) => [
      ...getTweenPropertyGroups(undefined, {[key]: 1}),
    ];

    test.each([
      ['margin', 'marginLeft'],
      ['marginInline', 'marginLeft'],
      ['padding', 'padding-top'],
      ['border', 'borderColor'],
      ['border', 'borderImageSource'],
      ['borderWidth', 'borderLeftWidth'],
      ['borderLeft', 'borderColor'],
      ['borderRadius', 'borderTopLeftRadius'],
      ['background', 'backgroundColor'],
      ['backgroundPosition', 'backgroundPositionX'],
      ['inset', 'top'],
      ['font', 'fontSize'],
      ['font', 'lineHeight'],
      ['outline', 'outlineColor'],
      ['flex', 'flexGrow'],
      ['gap', 'rowGap'],
      ['gridGap', 'columnGap'],
      ['gridTemplate', 'gridTemplateColumns'],
      ['overflow', 'overflowX'],
      ['inlineSize', 'width'],
      ['webkitFilter', 'filter'],
      ['WebkitFilter', '-webkit-filter'],
      ['webkitTransform', 'x'],
      ['webkitTextStroke', 'WebkitTextStrokeWidth'],
    ])(
      'given %s and %s, when grouped, then they share a group',
      (first, second) => {
        const shared = groupsOf(first).filter(group =>
          groupsOf(second).includes(group)
        );

        expect(shared).not.toEqual([]);
      }
    );

    test.each([
      ['marginTop', 'marginLeft'],
      ['margin', 'padding'],
      ['borderTopWidth', 'borderTopColor'],
      ['borderTop', 'borderLeft'],
      ['borderRadius', 'border'],
      ['background', 'color'],
      ['overflowX', 'overflowY'],
    ])(
      'given %s and %s, when grouped, then they share no group',
      (first, second) => {
        expect(
          groupsOf(first).filter(group => groupsOf(second).includes(group))
        ).toEqual([]);
      }
    );

    test('given transform aliases, when grouped, then all give transform', () => {
      expect([
        ...getTweenPropertyGroups({x: 1, rotation: 2}, undefined),
      ]).toEqual(['transform']);
      expect([...getTweenPropertyGroups(undefined, {scale: 2})]).toEqual([
        'transform',
      ]);
      expect([
        ...getTweenPropertyGroups(undefined, {
          transform: 'none',
          translate: '1px',
          rotate: 1,
          skewX: 1,
          svgOrigin: '0 0',
          'transform-origin': '0 0',
        }),
      ]).toEqual(['transform']);
    });

    test('given autoAlpha or alpha, when grouped, then opacity is claimed, and visibility for autoAlpha', () => {
      expect([...getTweenPropertyGroups(undefined, {autoAlpha: 1})]).toEqual([
        'opacity',
        'visibility',
      ]);
      expect([...getTweenPropertyGroups(undefined, {alpha: 1})]).toEqual([
        'opacity',
      ]);
    });

    test('given from, to, attributes, CSS variables and timing keys, when grouped, then the union without the timing keys is returned', () => {
      const groups = getTweenPropertyGroups(
        {color: 'red'},
        {
          'font-size': 10,
          fontSize: 10,
          '--a-b': 1,
          attr: {cx: 1},
          duration: 1,
          ease: 'none',
          stagger: {each: 1},
        }
      );

      expect([...groups]).toEqual(['color', 'fontSize', '--a-b', 'attr:cx']);
    });

    test('given keyframes in each form, when grouped, then their keys are included', () => {
      expect([
        ...getTweenPropertyGroups(undefined, {
          keyframes: [{x: 1, duration: 1}, {color: 'red'}],
        }),
      ]).toEqual(['transform', 'color']);
      expect([
        ...getTweenPropertyGroups(undefined, {
          keyframes: {
            '0%': {autoAlpha: 0, ease: 'none'},
            width: [0, 1],
            attr: [{cx: 1}, {cy: 1}],
            easeEach: 'none',
          },
        }),
      ]).toEqual(['opacity', 'visibility', 'width', 'attr:cx', 'attr:cy']);
    });
  });

  test('given the module source, when its imports are read, then none can pull in gsap, jquery or an operation', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/util/gsap/tween-vars.ts'),
      'utf8'
    );
    const imports = [...source.matchAll(/^import .*from '(.+)';$/gm)].map(
      match => match[1]
    );

    expect(imports.sort()).toEqual([
      './css-property-groups.ts',
      '@util/dash-to-camel-case.ts',
      '@util/find-closest-names.ts',
      '@util/guards/is-plain-object.ts',
      '@util/json-path.ts',
    ]);
  });
});
