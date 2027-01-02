// @vitest-environment node
import * as controllers from '@controllers/metadata/index.ts';
import * as operations from '@operation/metadata/index.ts';
import type {
  IOperationMetadata,
  TValueShape,
} from '@operation/metadata/types.ts';
import {describe, expect, test} from 'vitest';
import {
  getElementMetadata,
  getNumberMetadata,
  toTags,
} from '@/tools/code-generator/number-metadata.ts';

const numberOf = (tags: Record<string, string>) =>
  getNumberMetadata(toTags(Object.entries(tags)), 'size');
const elementOf = (tags: Record<string, string>) =>
  getElementMetadata(toTags(Object.entries(tags)));

describe('getNumberMetadata', () => {
  test('given tags, then it has the unit and the limits', () => {
    expect(numberOf({unit: '=none'})).toEqual({unit: 'none'});
    expect(
      numberOf({
        unit: '=pixels',
        atLeast: '=0',
        atMost: '= 8.64e15',
        otherwise: '=another value',
      })
    ).toEqual({
      unit: 'pixels',
      minimum: 0,
      maximum: 8.64e15,
      otherwise: 'another value',
    });
    expect(
      numberOf({unit: '=seconds', above: '=0', otherwise: '=throws'})
    ).toEqual({unit: 'seconds', above: 0, otherwise: 'throws'});
  });

  test.each([
    ['no unit', {}, /'size' .* needs a tag @unit/],
    ['a unit that does not exist', {unit: '=miles'}, /needs a tag @unit/],
    [
      'a limit that is no number',
      {unit: '=none', atLeast: '=low'},
      /@atLeast=low/,
    ],
    ['an empty limit', {unit: '=none', above: '='}, /@above=/],
    ['limits alone', {unit: '=none', atLeast: '=0'}, /need a tag @otherwise/],
  ])('given %s, then it throws', (_what, tags, message) => {
    expect(() => numberOf(tags as Record<string, string>)).toThrow(message);
  });
});

describe('getElementMetadata', () => {
  test('given both tags, a selector may have an = of its own', () => {
    expect(
      elementOf({element: '=input[type="range" i]', otherwise: '=throws'})
    ).toEqual({selector: 'input[type="range" i]', otherwise: 'throws'});
    expect(elementOf({})).toBeUndefined();
  });

  test('given one tag without the other, then it throws', () => {
    expect(() => elementOf({element: '=form'})).toThrow(/@otherwise/);
    expect(() => elementOf({otherwise: '=throws'})).toThrow(/@element/);
    expect(() =>
      elementOf({element: '=form', otherwise: '=another value'})
    ).toThrow(/@otherwise/);
  });
});

describe('the metadata', () => {
  /** The places in a shape that can be a number and do not say of what */
  const silent = (
    shape: TValueShape | undefined,
    described: boolean
  ): string[] => {
    if (shape === 'number') {
      return described ? [] : [''];
    }
    if (typeof shape !== 'object') {
      return [];
    }
    if ('fields' in shape) {
      return Object.entries(shape.fields).flatMap(([name, field]) =>
        silent(field.shape, !!field.number).map(path => `.${name}${path}`)
      );
    }
    if ('valuesOf' in shape) {
      return silent(shape.valuesOf, described);
    }
    if ('items' in shape) {
      return silent(shape.items, described);
    }
    return 'anyOf' in shape
      ? shape.anyOf.flatMap(each => silent(each, described))
      : [];
  };

  test('says of every number what it means', () => {
    const all = Object.entries({...operations, ...controllers}) as unknown as [
      string,
      () => IOperationMetadata<unknown>,
    ][];
    const without = all.flatMap(([owner, get]) => {
      const {properties, outputProperties} = get();
      return Object.entries({...properties, ...outputProperties}).flatMap(
        ([name, property]) => {
          const text = JSON.stringify(property);
          const {number, shape} = property as {
            number?: object;
            shape?: TValueShape;
          };
          const itself =
            text.includes('ParameterType:number') && !number ? [''] : [];
          return [...itself, ...silent(shape, !!number)].map(
            path => `${owner}.${name}${path}`
          );
        }
      );
    });
    expect(without).toEqual([]);
  });
});
