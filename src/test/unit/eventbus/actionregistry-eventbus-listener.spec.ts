import type {IAction} from '@action/types.ts';
import {ActionRegistryEventbusListener} from '@eventbus/actionregistry-eventbus-listener.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {createMockAction} from '@test/fixtures/action-factory.ts';
import {describe, expect, test, vi} from 'vitest';

describe('ActionRegistryEventbusListener', () => {
  test('given an action registered for an event, when the event is handled, then the action starts with the event arguments', () => {
    // given
    const listener = new ActionRegistryEventbusListener();
    const action = createMockAction('action1');
    listener.registerAction(action as unknown as IAction, 'timeline-play');

    // test
    void listener.handleEvent('timeline-play', undefined, [1, 'two']);

    // expect
    expect(action.start).toHaveBeenCalledTimes(1);
    expect(action.startOperationData).toEqual({eventArgs: [1, 'two']});
  });

  test('given two event actions registered for the same event, when the first action mutates its operation data, then the second action starts with a clean copy', () => {
    // given
    const listener = new ActionRegistryEventbusListener();
    const action1 = createMockAction('action1');
    const action2 = createMockAction('action2');
    action1.start.mockImplementation(function (this: any, operationData: any) {
      this.startOperationData = operationData;
      operationData.selectedElement = '#a';
      operationData.eventArgs.push('leaked');
      return Promise.resolve(operationData);
    });
    listener.registerAction(action1 as unknown as IAction, 'timeline-play');
    listener.registerAction(action2 as unknown as IAction, 'timeline-play');

    // test
    void listener.handleEvent('timeline-play', undefined, ['arg']);

    // expect
    expect(action2.startOperationData).not.toBe(action1.startOperationData);
    expect(action2.startOperationData).toEqual({eventArgs: ['arg']});
  });

  test('given an action registered for an event topic, when the event is handled for that topic, then the action starts', () => {
    // given
    const listener = new ActionRegistryEventbusListener();
    const action = createMockAction('action1');
    listener.registerAction(
      action as unknown as IAction,
      'timeline-play',
      'topic'
    );

    // test
    void listener.handleEvent('timeline-play', undefined, []);
    void listener.handleEvent('timeline-play', 'topic', []);

    // expect
    expect(action.start).toHaveBeenCalledTimes(1);
  });

  test('given an event action whose start rejects, when the event is handled, then the returned promise rejects with that error', async () => {
    const listener = new ActionRegistryEventbusListener();
    const failure = new Error('event action failed');
    const action = createMockAction('failing');
    action.start.mockImplementation(() => Promise.reject(failure));
    listener.registerAction(action as unknown as IAction, 'probe');

    const result = listener.handleEvent('probe', undefined, []);

    await expect(result).rejects.toBe(failure);
  });

  test('given two event actions that both reject, when the event is handled, then both failures are reported in one AggregateError', async () => {
    const listener = new ActionRegistryEventbusListener();
    const first = createMockAction('first');
    const second = createMockAction('second');
    first.start.mockImplementation(() => Promise.reject(new Error('one')));
    second.start.mockImplementation(() => Promise.reject(new Error('two')));
    listener.registerAction(first as unknown as IAction, 'probe');
    listener.registerAction(second as unknown as IAction, 'probe');

    const error: any = await Promise.resolve(
      listener.handleEvent('probe', undefined, [])
    ).catch(e => e);

    expect(error).toBeInstanceOf(AggregateError);
    expect(error.errors.map((e: Error) => e.message)).toEqual(['one', 'two']);
    expect(error.message).toMatch(/probe/);
  });

  test('given a real Eventbus with onHandlerError, when an event action rejects, then the hook receives the error from the listener and nothing is unhandled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onHandlerError = vi.fn();
    const eventbus = new Eventbus({onHandlerError});
    const listener = new ActionRegistryEventbusListener();
    eventbus.registerEventlistener(listener);
    const failure = new Error('event action failed');
    const action = createMockAction('failing');
    action.start.mockImplementation(() => Promise.reject(failure));
    listener.registerAction(action as unknown as IAction, 'probe');

    eventbus.broadcast('probe' as any, []);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(onHandlerError).toHaveBeenCalledTimes(1);
    expect(onHandlerError).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({eventName: 'probe', source: 'listener'})
    );
  });

  test('given no registered actions, when the event is handled, then nothing is returned to watch', () => {
    const listener = new ActionRegistryEventbusListener();

    expect(listener.handleEvent('nothing', undefined, [])).toBeUndefined();
  });
});

describe('ActionRegistryEventbusListener run context', () => {
  test('given an action registered for timeline-complete, when the event is broadcast, then the action runs with automatic true', () => {
    // given
    const listener = new ActionRegistryEventbusListener();
    const action = createMockAction('next-chapter');
    listener.registerAction(action as unknown as IAction, 'timeline-complete');

    // test
    void listener.handleEvent('timeline-complete', undefined, []);

    // expect
    expect(action.start).toHaveBeenCalledWith(
      {eventArgs: []},
      {rootAction: action, automatic: true}
    );
  });

  test('given an action registered for timeline-complete with a topic, when broadcast with that topic, then automatic is still true', () => {
    // given
    const listener = new ActionRegistryEventbusListener();
    const action = createMockAction('next-chapter');
    listener.registerAction(
      action as unknown as IAction,
      'timeline-complete',
      'chapter-1'
    );

    // test
    void listener.handleEvent('timeline-complete', 'chapter-1', []);

    // expect
    expect(action.start).toHaveBeenCalledWith(
      {eventArgs: []},
      {rootAction: action, automatic: true}
    );
  });

  test('given an action registered for a non-playback event, when broadcast, then automatic is false', () => {
    // given
    const listener = new ActionRegistryEventbusListener();
    const action = createMockAction('on-click');
    listener.registerAction(action as unknown as IAction, 'some-user-event');

    // test
    void listener.handleEvent('some-user-event', undefined, ['x']);

    // expect
    expect(action.start).toHaveBeenCalledWith(
      {eventArgs: ['x']},
      {rootAction: action, automatic: false}
    );
  });

  test.each([
    'timeline-time',
    'timeline-complete',
    'timeline-firstframe',
    'timeline-restart',
    'timeline-route-change',
    'timeline-current-timeline-change',
  ])(
    "given an action registered for the playback event '%s', when broadcast through an Eventbus, then it runs with automatic true",
    eventName => {
      // given
      const eventbus = new Eventbus();
      const listener = new ActionRegistryEventbusListener();
      eventbus.registerEventlistener(listener);
      const action = createMockAction('playback');
      listener.registerAction(action as unknown as IAction, eventName);

      // test
      eventbus.broadcast(eventName as any, [] as any);

      // expect
      expect(action.start).toHaveBeenCalledTimes(1);
      expect(action.start).toHaveBeenCalledWith(
        {eventArgs: []},
        {rootAction: action, automatic: true}
      );
    }
  );
});
