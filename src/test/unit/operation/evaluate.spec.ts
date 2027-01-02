import {evaluate} from '@operation/evaluate.ts';
import {setGlobals} from '@operation/helper/globals.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test} from 'vitest';

const run = (operationData: any) => applyOperation(evaluate, operationData);

describe('evaluate', () => {
  test('given expressions, when it runs, then their values are in the operation data and the expressions are not', () => {
    setGlobals({points: 4});
    expect(
      run({
        kept: 'x',
        expressions: {
          next: '$globaldata.points + 1',
          label: "'Score: ' ~ $globaldata.points + 1",
          won: '$globaldata.points >= 10',
          copy: '$operationdata.kept',
        },
      })
    ).toEqual({
      kept: 'x',
      next: 5,
      label: 'Score: 5',
      won: false,
      copy: 'x',
    });
  });

  test('given names that other expressions read, when it runs, then every expression sees the values from before', () => {
    expect(
      run({
        a: 1,
        b: 2,
        expressions: {a: '$operationdata.b', b: '$operationdata.a'},
      })
    ).toEqual({a: 2, b: 1});
  });

  test.each([
    [undefined, 'evaluate: expressions must be an object'],
    [['1'], 'evaluate: expressions must be an object'],
    [
      {a: '1', b: '1 +'},
      "evaluate: unexpected end of expression at position 3 in expression '1 +'.",
    ],
    [{a: 1}, 'evaluate: expression must be a string, received number.'],
    [
      {constructor: '1'},
      "evaluate: a value cannot have the name 'constructor'",
    ],
  ])(
    'given the expressions %o, when it runs, then it throws and changes nothing',
    (expressions, message) => {
      const operationData = {expressions};
      expect(() => run(operationData)).toThrow(message);
      expect(operationData).toEqual({expressions});
    }
  );
});
