// @vitest-environment node
import {expect, test, vi} from 'vitest';

// Imports the BUILT package through its own `exports` map (npm run test:published).
// The messages entry is its own build and must load in plain Node.
vi.mock('jquery', () => {
  throw new Error('eligius/messages must not import jquery');
});

test('given the built package in Node without a DOM, when a server reads a message, then it is compared with its declaration', async () => {
  const {readMessageEnvelope} = await import('eligius/messages');
  expect(typeof window).toBe('undefined');

  expect(
    readMessageEnvelope(
      {eligius: 1, kind: 'message', name: 'vote', args: [1]},
      [{name: 'vote', argumentTypes: ['string']}]
    )
  ).toMatchObject({refused: 'it takes a string as argument 1, got a number'});
});
