// @vitest-environment node
import {
  getElementDimensions,
  tween,
  validateForm,
} from '@operation/metadata/index.ts';
import {Project} from 'ts-morph';
import {describe, expect, test} from 'vitest';
import {getShapeFromProperty} from '@/tools/code-generator/value-shape.ts';

const project = new Project({
  useInMemoryFileSystem: true,
  compilerOptions: {strict: true},
});
let fileIndex = 0;

function shapeOf(type: string, docs = '', more = '') {
  const source = `${more}\nexport interface ITest {\n${docs} value?: ${type}; }`;
  return getShapeFromProperty(
    project
      .createSourceFile(`shape${fileIndex++}.ts`, source)
      .getInterfaceOrThrow('ITest')
      .getPropertyOrThrow('value')
  );
}

describe('getShapeFromProperty', () => {
  test.each([
    'string',
    'boolean',
    "'a' | 'b'",
    'unknown[]',
    'Record<string, unknown>',
    'object',
    'Map<string, string>',
    '() => void',
  ])('given %s, then there is no more to say than its type does', type => {
    expect(shapeOf(type)).toBeUndefined();
  });

  test.each([
    ['string[]', {items: 'string'}],
    ['(number | string)[]', {items: {anyOf: ['string', 'number']}}],
    ["('a' | 'b')[]", {items: {values: ['a', 'b']}}],
    ['Record<string, string>', {valuesOf: 'string'}],
    [
      '{\n/** @unit=pixels */ width: number; unit?: string}',
      {
        fields: {
          width: {shape: 'number', number: {unit: 'pixels'}},
          unit: {shape: 'string', optional: true},
        },
      },
    ],
    [
      '{pattern: string | RegExp; other: unknown}',
      {fields: {pattern: {shape: 'string'}, other: {shape: 'any'}}},
    ],
  ])('given %s, then it says what is in it', (type, shape) => {
    expect(shapeOf(type)).toEqual(shape);
  });

  test('given any value, then it is not taken for an object', () => {
    expect(shapeOf('any')).toBe('any');
    expect(shapeOf('unknown')).toBe('any');
    expect(shapeOf('any', '/** @type=ParameterType:string */')).toBeUndefined();
  });

  test('given a type that has itself in it, then it ends', () => {
    const more = 'interface INode { name: string; children: INode[] }';
    expect(shapeOf('INode', '', more)).toEqual({
      fields: {name: {shape: 'string'}, children: {shape: 'any'}},
    });
  });

  test('given a @shape tag, then the interface describes an object that is open', () => {
    const more =
      'interface IVars {\n/** @unit=seconds\n@atLeast=0\n@otherwise=throws */ delay?: number; [key: string]: unknown }';
    expect(
      shapeOf('Record<string, unknown>', '/** @shape=IVars */', more)
    ).toEqual({
      fields: {
        delay: {
          shape: 'number',
          number: {unit: 'seconds', minimum: 0, otherwise: 'throws'},
          optional: true,
        },
      },
      open: true,
    });
  });
});

describe('the metadata', () => {
  test('describes what operations take and leave', () => {
    expect(getElementDimensions().outputProperties?.dimensions).toMatchObject({
      shape: {
        fields: {width: {shape: 'number'}, height: {shape: 'number'}},
      },
    });
    expect(validateForm().properties?.validationRules).toMatchObject({
      shape: {valuesOf: {fields: {pattern: {shape: 'string'}}}},
    });
    expect(tween().properties?.to).toMatchObject({
      shape: {fields: {delay: {shape: 'number'}}, open: true},
    });
  });
});
