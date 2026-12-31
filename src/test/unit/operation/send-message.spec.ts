import {sendMessage} from '@operation/send-message.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {applyOperation, createDefaultScope} from '@util/apply-operation.ts';
import {describe, expect, test} from 'vitest';

describe('sendMessage', () => {
  function run(operationData: Record<string, unknown>, bySeek?: boolean) {
    const services = createMockServices();
    const result = applyOperation(sendMessage, operationData as any, {
      ...createDefaultScope(),
      services,
      ...(bySeek !== undefined && {bySeek}),
    });
    return {calls: services.sendMessage.mock.calls, result};
  }

  test('given arguments with a property chain, when run, then the resolved arguments are sent and both properties are erased', () => {
    const {calls, result} = run({
      messageName: 'vote',
      messageArgs: ['$operationdata.choice', 2],
      choice: 'A',
    });

    expect(calls).toEqual([['vote', ['A', 2], {bySeek: false}]]);
    expect(result).toEqual({choice: 'A'});
  });

  test('given no arguments during a seek, when run, then the seek is passed on', () => {
    expect(run({messageName: 'start'}, true).calls).toEqual([
      ['start', [], {bySeek: true}],
    ]);
  });
});
