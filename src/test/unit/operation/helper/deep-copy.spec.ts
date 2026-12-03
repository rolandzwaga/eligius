import {Action} from '@action/action.ts';
import {ConfigurationFactory} from '@configuration/api/index.ts';
import {LabelController} from '@controllers/label-controller.ts';
import {deepCopy} from '@operation/helper/deep-copy.ts';
import {mapArray} from '@operation/map-array.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import $ from 'jquery';
import {describe, expect, test} from 'vitest';

describe('deepCopy', () => {
  test('given nested plain data, when it is copied, then the copy is equal but shares no objects with the original', () => {
    const original = {a: 1, nested: {b: [1, {c: 'x'}]}, d: new Date(0)};

    const copy = deepCopy(original);

    expect(copy).toEqual(original);
    expect(copy).not.toBe(original);
    expect(copy.nested).not.toBe(original.nested);
    expect(copy.nested.b).not.toBe(original.nested.b);
    expect(copy.nested.b[1]).not.toBe(original.nested.b[1]);
    expect(copy.d).not.toBe(original.d);
    expect(copy.d.getTime()).toBe(0);
  });

  test('given function-valued properties, when they are copied, then the functions are kept by reference instead of throwing DataCloneError', () => {
    const mapFunction = (x: number) => x * 2;
    const original = {mapFunction, nested: {list: [mapFunction]}};

    const copy = deepCopy(original);

    expect(copy.mapFunction).toBe(mapFunction);
    expect(copy.nested.list[0]).toBe(mapFunction);
    expect(copy.nested).not.toBe(original.nested);
  });

  test('given jQuery and DOM node values, when they are copied, then they are kept by reference', () => {
    const element = document.createElement('div');
    const selectedElement = $(element);
    const original = {selectedElement, element};

    const copy = deepCopy(original);

    expect(copy.selectedElement).toBe(selectedElement);
    expect(copy.element).toBe(element);
  });

  test('given a cyclic structure, when it is copied, then the cycle is preserved in the copy', () => {
    const original: any = {name: 'root'};
    original.self = original;

    const copy = deepCopy(original);

    expect(copy).not.toBe(original);
    expect(copy.self).toBe(copy);
  });

  test('given an own __proto__ key from parsed JSON, when it is copied, then it stays an own data property and does not change the prototype', () => {
    const original = JSON.parse('{"__proto__": {"polluted": "yes"}}');

    const copy = deepCopy(original);

    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect(copy.polluted).toBeUndefined();
    expect(({} as any).polluted).toBeUndefined();
  });

  test('given null, undefined and primitives, when they are copied, then they are returned as-is', () => {
    expect(deepCopy(null)).toBeNull();
    expect(deepCopy(undefined)).toBeUndefined();
    expect(deepCopy(5)).toBe(5);
    expect(deepCopy('s')).toBe('s');
  });

  test('given a ConfigurationFactory init action with a mapArray start operation whose mapFunction is a function, when the configuration is built and the action is run, then it does not throw and mappedArray contains the mapped values', async () => {
    // given
    const factory = new ConfigurationFactory();
    factory.init('en-US');
    factory
      .createInitAction('MapNumbers')
      .addStartOperationByType(mapArray, {
        arrayData: [1, 2, 3],
        mapFunction: (x: number) => x * 2,
      } as any)
      .next()
      .end();

    // test
    const configuration = factory.getConfiguration();
    const operationConfig = configuration.initActions[0].startOperations[0];
    const action = new Action(
      'MapNumbers',
      [
        {
          id: operationConfig.id,
          systemName: operationConfig.systemName,
          operationData: operationConfig.operationData ?? {},
          instance: mapArray,
        },
      ],
      createMockEventbus(),
      createMockServices()
    );
    const result = await action.start();

    // expect
    expect(result.mappedArray).toEqual([2, 4, 6]);
  });
});

describe('deepCopy class instances', () => {
  test('given a controller instance with registered listener removers, when it is copied, then the same instance is returned instead of throwing DataCloneError', () => {
    // given
    const controller = new LabelController();
    (controller as any).eventListeners = [() => {}];

    // test
    const copy = deepCopy({controller});

    // expect
    expect(copy.controller).toBe(controller);
  });

  test('given a class instance without function fields, when it is copied, then it keeps its prototype and methods', () => {
    // given
    class Point {
      constructor(public x: number) {}
      double() {
        return this.x * 2;
      }
    }
    const point = new Point(2);

    // test
    const copy = deepCopy({point});

    // expect
    expect(copy.point).toBe(point);
    expect(copy.point.double()).toBe(4);
  });

  test('given Map, Set and RegExp values, when they are copied, then they are cloned', () => {
    // given
    const original = {map: new Map([['a', 1]]), set: new Set([1]), re: /x/g};

    // test
    const copy = deepCopy(original);

    // expect
    expect(copy.map).not.toBe(original.map);
    expect(copy.map.get('a')).toBe(1);
    expect(copy.set).not.toBe(original.set);
    expect(copy.re).not.toBe(original.re);
    expect(copy.re.source).toBe('x');
  });
});
