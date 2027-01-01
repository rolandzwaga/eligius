import {modifyDimensions} from '@operation/helper/modify-dimensions.ts';
import {beforeEach, describe, expect, type TestContext, test} from 'vitest';
import type {IDimensions} from '../../../../types.ts';

type ModifyDimensionsSuiteContext = {dimensions: IDimensions} & TestContext;
// ADDING
// SUBTRACTING
// DIVIDING
// MULTIPLYING
// RATIOS

function withContext<T>(_ctx: unknown): asserts _ctx is T {}
describe<ModifyDimensionsSuiteContext>('modifyDimensions', () => {
  beforeEach(context => {
    withContext<ModifyDimensionsSuiteContext>(context);

    context.dimensions = {
      width: 200,
      height: 300,
    };
  });
  test<ModifyDimensionsSuiteContext>('should modify the height and width by adding 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+100');

    // expect
    expect(modifiedDimension.width).toBe(300);
    expect(modifiedDimension.height).toBe(400);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height by adding 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+100h');

    // expect
    expect(modifiedDimension.width).toBe(200);
    expect(modifiedDimension.height).toBe(400);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width by adding 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+100w');

    // expect
    expect(modifiedDimension.width).toBe(300);
    expect(modifiedDimension.height).toBe(300);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height and width by adding 50%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+50%');

    // expect
    expect(modifiedDimension.width).toBe(300);
    expect(modifiedDimension.height).toBe(450);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height by adding 50%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+50h%');

    // expect
    expect(modifiedDimension.width).toBe(200);
    expect(modifiedDimension.height).toBe(450);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width by adding 50%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+50w%');

    // expect
    expect(modifiedDimension.width).toBe(300);
    expect(modifiedDimension.height).toBe(300);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height and width by subtracting 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '-100');

    // expect
    expect(modifiedDimension.width).toBe(100);
    expect(modifiedDimension.height).toBe(200);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height and width by dividing by 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '/100');

    // expect
    expect(modifiedDimension.width).toBe(2);
    expect(modifiedDimension.height).toBe(3);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height by dividing by 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '/100h');

    // expect
    expect(modifiedDimension.width).toBe(200);
    expect(modifiedDimension.height).toBe(3);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width by dividing by 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '/100w');

    // expect
    expect(modifiedDimension.width).toBe(2);
    expect(modifiedDimension.height).toBe(300);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height and width by dividing by 50%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '/50%');

    // expect
    expect(modifiedDimension.width).toBe(2);
    expect(modifiedDimension.height).toBe(2);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height by dividing by 50%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '/50h%');

    // expect
    expect(modifiedDimension.width).toBe(200);
    expect(modifiedDimension.height).toBe(2);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width by dividing by 50%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '/50w%');

    // expect
    expect(modifiedDimension.width).toBe(2);
    expect(modifiedDimension.height).toBe(300);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height and width by multiplying by 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '*100');

    // expect
    expect(modifiedDimension.width).toBe(20000);
    expect(modifiedDimension.height).toBe(30000);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height by multiplying by 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '*100h');

    // expect
    expect(modifiedDimension.width).toBe(200);
    expect(modifiedDimension.height).toBe(30000);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width by multiplying by 100', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '*100w');

    // expect
    expect(modifiedDimension.width).toBe(20000);
    expect(modifiedDimension.height).toBe(300);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width and height by multiplying by 100%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '*100%');

    // expect
    expect(modifiedDimension.width).toBe(40000);
    expect(modifiedDimension.height).toBe(90000);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width by multiplying by 100%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '*100w%');

    // expect
    expect(modifiedDimension.width).toBe(40000);
    expect(modifiedDimension.height).toBe(300);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height by multiplying by 100%', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '*100h%');

    // expect
    expect(modifiedDimension.width).toBe(200);
    expect(modifiedDimension.height).toBe(90000);
  });
  test<ModifyDimensionsSuiteContext>('should modify the height by a ratio of 8-1 to the width', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+0|h[ar=8-1]');

    // expect
    expect(modifiedDimension.width).toBe(200);
    expect(modifiedDimension.height).toBe(25);
  });
  test<ModifyDimensionsSuiteContext>('should modify the width by a ratio of 8-1 to the height', context => {
    // test
    const {dimensions} = context;
    const modifiedDimension = modifyDimensions(dimensions, '+0|w[ar=8-1]');

    // expect
    expect(modifiedDimension.width).toBe(2400);
    expect(modifiedDimension.height).toBe(300);
  });
  test<ModifyDimensionsSuiteContext>('should throw an error when the modifer has wrongly formatted ratio modifers', context => {
    // test
    const {dimensions} = context;

    expect(() => modifyDimensions(dimensions, '+0|w[ar=8-]')).toThrow(
      "modifyDimensions: invalid modifier '+0|w[ar=8-]': expected two ratios, as in 'ar=8-1', but got 'ar=8-'."
    );
  });
});

describe('modifyDimensions with decimals', () => {
  test.each([
    ['*0.5', {width: 100, height: 150}],
    ['/0.5', {width: 400, height: 600}],
    ['+10.5', {width: 210.5, height: 310.5}],
    ['-10.5', {width: 189.5, height: 289.5}],
    ['*1.5h', {width: 200, height: 450}],
    ['-12.5%', {width: 175, height: 262.5}],
    ['+0.5h|w[ar=2-1]', {width: 601, height: 300.5}],
  ])('given modifier %s, then the decimals count', (modifier, expected) => {
    expect(modifyDimensions({width: 200, height: 300}, modifier)).toEqual(
      expected
    );
  });
});

describe('modifyDimensions invalid modifiers', () => {
  const dimensions = {width: 200, height: 300};

  test.each([
    ['x100', "unknown operator 'x', expected one of + - / *"],
    ['+abc', 'the amount is not a number'],
    ['+Infinity', 'the amount is not a number'],
    [
      '+0|w[8-1]',
      "ratio modifier 'w[8-1]' must look like 'h[ar=8-1]' or 'w[ar=8-1]'",
    ],
    ['+0|q[ar=8-1]', "ratio modifier 'q[ar=8-1]' must look like"],
    ['+0|h[ar=a-1]', "expected two ratios, as in 'ar=8-1', but got 'ar=a-1'"],
  ])(
    'given modifier %s, when it is applied, then it throws naming modifyDimensions and the modifier',
    (modifier, reason) => {
      expect(() => modifyDimensions(dimensions, modifier)).toThrow(
        `modifyDimensions: invalid modifier '${modifier}': ${reason}`
      );
    }
  );
});
