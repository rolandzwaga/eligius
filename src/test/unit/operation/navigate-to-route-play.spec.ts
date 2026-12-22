import type {IEventbus} from '@eventbus/types.ts';
import {navigateToRoute} from '@operation/navigate-to-route.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {describe, expect, test} from 'vitest';

function run(
  operationData: {routeName: string; play?: boolean},
  automatic = false
) {
  const services = createMockServices();
  const result = applyOperation(navigateToRoute, operationData, {
    currentIndex: -1,
    services,
    eventbus: {} as IEventbus,
    operations: [],
    automatic,
  });
  return {services, result};
}

describe('navigateToRoute play', () => {
  test.each([
    ['push', false],
    ['replace', true],
  ])(
    "given play: true and history '%s', when the operation runs, then both are passed on and play is erased",
    (history, automatic) => {
      const {services, result} = run({routeName: 'one', play: true}, automatic);

      expect(services.navigateToRoute.mock.calls).toEqual([
        ['one', {history, play: true}],
      ]);
      expect(result).toEqual({});
    }
  );

  test('given play: false, when the operation runs, then it navigates as without play and play is erased', () => {
    const {services, result} = run({routeName: 'one', play: false});

    expect(services.navigateToRoute.mock.calls[0]).toStrictEqual([
      'one',
      {history: 'push'},
    ]);
    expect('play' in result).toBe(false);
  });
});
