import type {IMessageDeclaration} from '@configuration/types.ts';
import {readMessageEnvelope} from '@messages/message-envelope.ts';
import {describe, expect, test} from 'vitest';

const DECLARATIONS: IMessageDeclaration[] = [
  {name: 'vote', argumentTypes: ['string']},
];
const vote = {eligius: 1, kind: 'message', name: 'vote', args: ['A']};

describe('readMessageEnvelope', () => {
  test.each([
    [vote],
    [{...vote, from: 'phone'}],
    [{...vote, kind: 'kept', to: 'phone'}],
    [{eligius: 1, kind: 'hello', from: 'phone'}],
  ])('given %j, then it is accepted', envelope => {
    expect(readMessageEnvelope(envelope, DECLARATIONS)).toEqual(envelope);
  });

  test('given more than an envelope has, then only the envelope is passed on', () => {
    expect(
      readMessageEnvelope(
        {...vote, from: 'x'.repeat(65), extra: '<script>'},
        DECLARATIONS
      )
    ).toEqual(vote);
  });

  test.each([
    ['text', 'it is not a message of Eligius'],
    [{...vote, eligius: 2}, 'it is not a message of Eligius'],
    [{...vote, kind: 'close'}, 'its kind is not known here'],
    [{eligius: 1, kind: 'hello'}, 'it does not say who asks'],
    [{...vote, kind: 'kept'}, 'it does not say whom it is for'],
    [{...vote, name: 'constructor'}, 'it is not declared here'],
    [{...vote, name: {}}, 'it is not declared here'],
    [{...vote, args: 'A'}, 'it has no list of arguments'],
    [{...vote, args: [1]}, 'it takes a string as argument 1, got a number'],
  ])('given %j, then it is refused: %s', (data, refused) => {
    expect(readMessageEnvelope(data, DECLARATIONS)).toMatchObject({refused});
  });
});
