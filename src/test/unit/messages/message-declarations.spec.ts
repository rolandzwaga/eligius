import {
  assertMessages,
  findArgumentsProblem,
  MAX_MESSAGE_TEXT_LENGTH,
} from '@messages/message-declarations.ts';
import {describe, expect, test} from 'vitest';

describe('assertMessages', () => {
  test.each([
    ['nothing', undefined],
    ['no declarations', {channel: 'quiz', declarations: []}],
    [
      'two messages',
      {
        channel: 'quiz',
        declarations: [
          {name: 'vote', argumentTypes: ['string', 'number', 'boolean']},
          {name: 'question', kept: true},
        ],
      },
    ],
  ])('given %s, when checked, then it is accepted', (_, messages) => {
    expect(() => assertMessages(messages)).not.toThrow();
  });

  test.each([
    ['json:messages', 'at messages: expected an object'],
    [{declarations: []}, 'at messages.channel'],
    [{channel: '', declarations: []}, 'at messages.channel'],
    [{channel: 'quiz'}, 'at messages.declarations: expected an array'],
    [{channel: 'quiz', declarations: ['vote']}, 'at messages.declarations[0]:'],
    [
      {channel: 'quiz', declarations: [{name: ''}]},
      'at messages.declarations[0].name',
    ],
    [
      {channel: 'quiz', declarations: [{name: 'a', argumentTypes: 'string'}]},
      'at messages.declarations[0].argumentTypes: expected an array',
    ],
    [
      {
        channel: 'quiz',
        declarations: [{name: 'a', argumentTypes: ['string', 'object']}],
      },
      "at messages.declarations[0].argumentTypes[1]: expected 'string', 'number' or 'boolean'",
    ],
    [
      {channel: 'quiz', declarations: [{name: 'a', kept: 'yes'}]},
      'at messages.declarations[0].kept',
    ],
    [
      {channel: 'quiz', declarations: [{name: 'a'}, {name: 'a'}]},
      "Duplicate message name 'a' at messages.declarations[0].name and messages.declarations[1].name",
    ],
  ])(
    'given %j, when checked, then it throws naming the path',
    (messages, expected) => {
      expect(() => assertMessages(messages)).toThrow(expected);
    }
  );
});

describe('findArgumentsProblem', () => {
  const declaration = {
    name: 'answer',
    argumentTypes: ['string' as const, 'number' as const],
  };

  test.each([
    [['a', 1], undefined],
    [['a'], 'takes 2 arguments, got 1'],
    [['a', 1, 2], 'takes 2 arguments, got 3'],
    [[1, 1], 'takes a string as argument 1, got a number'],
    [['a', null], 'takes a number as argument 2, got null'],
    [['a', [1]], 'takes a number as argument 2, got an array'],
    [['a', {}], 'takes a number as argument 2, got an object'],
    [['a', Number.NaN], 'takes a finite number as argument 2'],
    [['x'.repeat(MAX_MESSAGE_TEXT_LENGTH), 1], undefined],
    [
      ['x'.repeat(MAX_MESSAGE_TEXT_LENGTH + 1), 1],
      'takes at most 10000 characters as argument 1, got 10001',
    ],
  ])(
    'given arguments (case %#), when compared, then the problem is told without the value',
    (args, expected) => {
      expect(findArgumentsProblem(declaration, args)).toBe(expected);
    }
  );

  test('given a message without argument types, when it gets an argument, then that is a problem', () => {
    expect(findArgumentsProblem({name: 'start'}, [])).toBeUndefined();
    expect(findArgumentsProblem({name: 'start'}, ['a'])).toBe(
      'takes 0 arguments, got 1'
    );
  });
});
