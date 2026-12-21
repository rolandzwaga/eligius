import {TimelineAction} from '@action/timeline-action.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import {Eventbus, type IEventbus} from '@eventbus/index.ts';
import {endWhen} from '@operation/end-when.ts';
import type {IOperationScope} from '@operation/types.ts';
import {when} from '@operation/when.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {beforeEach, describe, expect, type TestContext, test, vi} from 'vitest';

function createMockOperation(
  id: string,
  returnValue?: any
): IResolvedOperation {
  return {
    id,
    systemName: `operation-${id}`,
    operationData: {},
    instance: vi.fn().mockReturnValue(returnValue ?? {}),
  };
}

function deferred() {
  let resolve!: (value?: unknown) => void;
  const promise = new Promise(r => {
    resolve = r;
  });
  return {promise, resolve};
}

function op(id: string, instance: (data: any) => any): IResolvedOperation {
  return {id, systemName: id, operationData: {}, instance};
}

type TimelineActionSuiteContext = {
  eventbus: IEventbus;
} & TestContext;

function withContext<T>(_ctx: unknown): asserts _ctx is T {}

describe<TimelineActionSuiteContext>('TimelineAction', () => {
  beforeEach(context => {
    withContext<TimelineActionSuiteContext>(context);
    context.eventbus = new Eventbus();
  });

  test<TimelineActionSuiteContext>('should create TimelineAction with duration', context => {
    // given
    const {eventbus} = context;
    const startOps = [createMockOperation('start-1')];
    const endOps = [createMockOperation('end-1')];
    const duration = {start: 0, end: 10};

    // test
    const action = new TimelineAction(
      'TestAction',
      startOps,
      endOps,
      duration,
      eventbus,
      createMockServices()
    );

    // expect
    expect(action.name).toBe('TestAction');
    expect(action.duration).toBe(duration);
    expect(action.active).toBe(false);
  });

  test<TimelineActionSuiteContext>('should set active to true when start() is called with endOperations', async context => {
    // given
    const {eventbus} = context;
    const startOps = [createMockOperation('start-1')];
    const endOps = [createMockOperation('end-1')];
    const duration = {start: 0, end: 10};

    const action = new TimelineAction(
      'TestAction',
      startOps,
      endOps,
      duration,
      eventbus,
      createMockServices()
    );

    expect(action.active).toBe(false);

    // test
    await action.start();

    // expect
    expect(action.active).toBe(true);
  });

  test<TimelineActionSuiteContext>('should set active when start() is called without endOperations, so a second dispatch cannot start it twice', async context => {
    // given
    const {eventbus} = context;
    const startOps = [createMockOperation('start-1')];
    const endOps: IResolvedOperation[] = []; // No end operations
    const duration = {start: 0, end: 10};

    const action = new TimelineAction(
      'TestAction',
      startOps,
      endOps,
      duration,
      eventbus,
      createMockServices()
    );

    // test
    await action.start();

    // expect - start-only actions are active until they are ended
    expect(action.active).toBe(true);
  });

  test<TimelineActionSuiteContext>('should return early when start() is called while already active', async context => {
    // given
    const {eventbus} = context;
    const startOp = createMockOperation('start-1');
    const startOps = [startOp];
    const endOps = [createMockOperation('end-1')];
    const duration = {start: 0, end: 10};

    const action = new TimelineAction(
      'TestAction',
      startOps,
      endOps,
      duration,
      eventbus,
      createMockServices()
    );

    // First call - should execute
    await action.start();
    expect(startOp.instance).toHaveBeenCalledTimes(1);

    // test - second call while active
    const result = await action.start();

    // expect - should return empty object and not execute again
    expect(result).toEqual({});
    expect(startOp.instance).toHaveBeenCalledTimes(1); // Still only 1 call
  });

  test<TimelineActionSuiteContext>('should set active to false when end() is called', async context => {
    // given
    const {eventbus} = context;
    const startOps = [createMockOperation('start-1')];
    const endOps = [createMockOperation('end-1')];
    const duration = {start: 0, end: 10};

    const action = new TimelineAction(
      'TestAction',
      startOps,
      endOps,
      duration,
      eventbus,
      createMockServices()
    );

    await action.start();
    expect(action.active).toBe(true);

    // test
    await action.end({});

    // expect
    expect(action.active).toBe(false);
  });

  test<TimelineActionSuiteContext>('should execute start operations with initOperationData', async context => {
    // given
    const {eventbus} = context;
    const startOp = createMockOperation('start-1', {processed: true});
    const startOps = [startOp];
    const endOps = [createMockOperation('end-1')];
    const duration = {start: 0, end: 10};

    const action = new TimelineAction(
      'TestAction',
      startOps,
      endOps,
      duration,
      eventbus,
      createMockServices()
    );

    const initData = {customData: 'test'};

    // test
    await action.start(initData);

    // expect
    expect(startOp.instance).toHaveBeenCalled();
  });

  test<TimelineActionSuiteContext>('should execute end operations and return result', async context => {
    // given
    const {eventbus} = context;
    const startOps = [createMockOperation('start-1')];
    const endOp = createMockOperation('end-1', {endResult: true});
    const endOps = [endOp];
    const duration = {start: 0, end: 10};

    const action = new TimelineAction(
      'TestAction',
      startOps,
      endOps,
      duration,
      eventbus,
      createMockServices()
    );

    await action.start();

    // test
    await action.end({initialData: true});

    // expect
    expect(endOp.instance).toHaveBeenCalled();
    expect(action.active).toBe(false);
  });

  test<TimelineActionSuiteContext>('given an action that has already ended, when end is called again, then its endOperations do not run again', async context => {
    // given
    const endOp = createMockOperation('end-1');
    const action = new TimelineAction(
      'TestAction',
      [createMockOperation('start-1')],
      [endOp],
      {start: 2, end: 5},
      context.eventbus,
      createMockServices()
    );
    await action.start();
    await action.end({});

    // test
    await action.end({});

    // expect
    expect(endOp.instance).toHaveBeenCalledTimes(1);
  });

  test<TimelineActionSuiteContext>('given an action that never started, when end is called, then its endOperations do not run', async context => {
    // given
    const endOp = createMockOperation('end-1');
    const action = new TimelineAction(
      'TestAction',
      [createMockOperation('start-1')],
      [endOp],
      {start: 2, end: 5},
      context.eventbus,
      createMockServices()
    );

    // test
    await action.end({});

    // expect
    expect(endOp.instance).not.toHaveBeenCalled();
  });

  test<TimelineActionSuiteContext>('given a start-only action that has started, when start is called again before it ends, then its startOperations run once', async context => {
    // given
    const startOp = createMockOperation('start-1');
    const action = new TimelineAction(
      'TestAction',
      [startOp],
      [],
      {start: 5, end: 10},
      context.eventbus,
      createMockServices()
    );

    // test
    await action.start();
    await action.start();

    // expect
    expect(startOp.instance).toHaveBeenCalledTimes(1);
    expect(action.active).toBe(true);
  });

  test<TimelineActionSuiteContext>('given a start-only action that has started and ended, when start is called again, then its startOperations run again', async context => {
    // given
    const startOp = createMockOperation('start-1');
    const action = new TimelineAction(
      'TestAction',
      [startOp],
      [],
      {start: 5, end: 10},
      context.eventbus,
      createMockServices()
    );
    await action.start();
    await action.end({});

    // test
    await action.start();

    // expect
    expect(startOp.instance).toHaveBeenCalledTimes(2);
  });
  describe('sequencing of start and end', () => {
    test<TimelineActionSuiteContext>('given start operations [async op awaiting a deferred, recordStart] and end operations [recordEnd], when end() is called before the deferred resolves, then recordEnd runs after recordStart', async context => {
      // given
      const log: string[] = [];
      const gate = deferred();
      const action = new TimelineAction(
        'Sequenced',
        [
          op('wait', data => gate.promise.then(() => data)),
          op('recordStart', data => {
            log.push('start');
            return data;
          }),
        ],
        [
          op('recordEnd', data => {
            log.push('end');
            return data;
          }),
        ],
        {start: 1, end: 1.1},
        context.eventbus,
        createMockServices()
      );

      // test
      const started = action.start();
      const ended = action.end();
      expect(action.active).toBe(false);
      expect(log).toEqual([]);
      gate.resolve();
      await Promise.all([started, ended]);

      // expect
      expect(log).toEqual(['start', 'end']);
    });

    test<TimelineActionSuiteContext>('given an end whose operations are still running, when start() is called again (loop wrap), then the start operations run after the end operations finished', async context => {
      // given
      const log: string[] = [];
      const gate = deferred();
      const action = new TimelineAction(
        'Wrapped',
        [
          op('recordStart', data => {
            log.push('start');
            return data;
          }),
        ],
        [
          op('fadeOut', data => gate.promise.then(() => data)),
          op('recordEnd', data => {
            log.push('end');
            return data;
          }),
        ],
        {start: 0, end: 10},
        context.eventbus,
        createMockServices()
      );
      await action.start();

      // test
      const ended = action.end();
      const restarted = action.start();
      expect(action.active).toBe(true);
      await Promise.resolve();
      expect(log).toEqual(['start']);
      gate.resolve();
      await Promise.all([ended, restarted]);

      // expect
      expect(log).toEqual(['start', 'end', 'start']);
    });

    test<TimelineActionSuiteContext>('given synchronous start and end operations, when start() and end() are called back to back, then both run synchronously', context => {
      // given
      const log: string[] = [];
      const action = new TimelineAction(
        'Sync',
        [
          op('recordStart', data => {
            log.push('start');
            return data;
          }),
        ],
        [
          op('recordEnd', data => {
            log.push('end');
            return data;
          }),
        ],
        {start: 0, end: 1},
        context.eventbus,
        createMockServices()
      );

      // test
      void action.start();
      void action.end();

      // expect
      expect(log).toEqual(['start', 'end']);
    });

    test<TimelineActionSuiteContext>('given a start that fails asynchronously, when end() was queued behind it, then the end still runs and only the start rejects', async context => {
      // given
      const log: string[] = [];
      const action = new TimelineAction(
        'Failing',
        [op('fail', () => Promise.reject(new Error('boom')))],
        [
          op('recordEnd', data => {
            log.push('end');
            return data;
          }),
        ],
        {start: 0, end: 1},
        context.eventbus,
        createMockServices()
      );

      // test
      const started = action.start();
      const ended = action.end();

      // expect
      await expect(started).rejects.toThrow('boom');
      await expect(ended).resolves.toBeDefined();
      expect(log).toEqual(['end']);
    });

    test<TimelineActionSuiteContext>('given a start-only action whose start is still running, when end() and start() are queued behind it, then the queue drains and every promise settles', async context => {
      // given
      const gate = deferred();
      const startOp = vi.fn((data: any) => gate.promise.then(() => data));
      const action = new TimelineAction(
        'StartOnly',
        [op('wait', startOp)],
        [],
        {start: 0, end: 1},
        context.eventbus,
        createMockServices()
      );

      // test
      const first = action.start();
      const ended = action.end();
      const second = action.start();
      gate.resolve();
      await Promise.all([first, ended, second]);

      // expect
      expect(startOp).toHaveBeenCalledTimes(2);
      expect(action.active).toBe(true);
    });
  });

  describe('runId', () => {
    function createAction(
      eventbus: IEventbus,
      startOps: IResolvedOperation[] = [createMockOperation('start-1')]
    ) {
      return new TimelineAction(
        'RunAction',
        startOps,
        [createMockOperation('end-1')],
        {start: 0, end: 10},
        eventbus,
        createMockServices()
      );
    }

    test<TimelineActionSuiteContext>('given a new TimelineAction, then runId is 0', context => {
      // given
      const action = createAction(context.eventbus);

      // expect
      expect(action.runId).toBe(0);
    });

    test<TimelineActionSuiteContext>('given a new TimelineAction, when start() is called, then runId is 1 synchronously', async context => {
      // given
      const action = createAction(context.eventbus);

      // test
      const started = action.start();

      // expect
      expect(action.runId).toBe(1);
      await started;
    });

    test<TimelineActionSuiteContext>('given an active action, when end() and start() are called back to back, then runId is 2 and active is true', async context => {
      // given
      const action = createAction(context.eventbus);
      await action.start();

      // test
      const ended = action.end();
      const restarted = action.start();

      // expect
      expect(action.runId).toBe(2);
      expect(action.active).toBe(true);
      await Promise.all([ended, restarted]);
    });

    test<TimelineActionSuiteContext>('given an active action, when start() is called again, then runId does not change', async context => {
      // given
      const action = createAction(context.eventbus);
      await action.start();

      // test
      await action.start();

      // expect
      expect(action.runId).toBe(1);
    });

    test<TimelineActionSuiteContext>('given an action whose start operations are still running, when end() and start() are queued behind them, then runId is 2 before the queued operations run', async context => {
      // given
      const gate = deferred();
      const startOp = vi.fn((data: any) => gate.promise.then(() => data));
      const action = createAction(context.eventbus, [op('wait', startOp)]);
      const first = action.start();

      // test
      const ended = action.end();
      const second = action.start();

      // expect
      expect(action.runId).toBe(2);
      expect(startOp).toHaveBeenCalledTimes(1);
      gate.resolve();
      await Promise.all([first, ended, second]);
      expect(action.runId).toBe(2);
    });

    test<TimelineActionSuiteContext>('given a run superseded while its start operations wait, when the queued operations of both runs execute, then each scope reports the runId of its own run', async context => {
      // given
      const gate = deferred();
      const seen: Array<number | undefined> = [];
      const action = createAction(context.eventbus, [
        op('wait', data => gate.promise.then(() => data)),
        op('record', function (this: IOperationScope, data: any) {
          seen.push(this.runId);
          return data;
        }),
      ]);
      const first = action.start();
      const ended = action.end();
      const second = action.start();

      // test
      gate.resolve();
      await Promise.all([first, ended, second]);

      // expect: run 1 still reports 1, although runId was 2 when it resumed
      expect(seen).toEqual([1, 2]);
    });

    test<TimelineActionSuiteContext>('given an operation inside a when block, when the action starts, then the nested scope reports the runId of the run', async context => {
      // given
      const seen: Array<number | undefined> = [];
      const action = createAction(context.eventbus, [
        {
          id: 'when',
          systemName: 'when',
          operationData: {expression: '1==1'},
          instance: when as any,
        },
        op('record', function (this: IOperationScope, data: any) {
          seen.push(this.runId);
          return data;
        }),
        {
          id: 'end-when',
          systemName: 'endWhen',
          operationData: {},
          instance: endWhen as any,
        },
      ]);

      // test
      await action.start();
      await action.end();
      await action.start();

      // expect
      expect(seen).toEqual([1, 2]);
    });

    test<TimelineActionSuiteContext>('given an inactive action, when end() is called, then runId does not change', async context => {
      // given
      const action = createAction(context.eventbus);
      await action.start();
      await action.end();

      // test
      await action.end();

      // expect
      expect(action.runId).toBe(1);
    });
  });
});

describe('TimelineAction run context', () => {
  function recorder(seen: unknown[]): IResolvedOperation {
    return op('record', function (this: IOperationScope, data: any) {
      seen.push(this.automatic);
      return data;
    });
  }

  test('given a timeline action started and ended without a run context, when its operations run, then the scopes are automatic (the engine dispatches it)', async () => {
    // given
    const seen: unknown[] = [];
    const action = new TimelineAction(
      'chapter',
      [recorder(seen)],
      [recorder(seen)],
      {start: 0, end: 1},
      new Eventbus(),
      createMockServices()
    );

    // test
    await action.start();
    await action.end();

    // expect
    expect(seen).toEqual([true, true]);
  });

  test('given a timeline action started by a user-input action (run context not automatic), when its operations run, then the scopes are not automatic', async () => {
    // given
    const seen: unknown[] = [];
    const action = new TimelineAction(
      'chapter',
      [recorder(seen)],
      [recorder(seen)],
      {start: 0, end: 1},
      new Eventbus(),
      createMockServices()
    );
    const button = {} as TimelineAction;

    // test
    await action.start({}, {rootAction: button, automatic: false});
    await action.end({}, {rootAction: button, automatic: false});

    // expect
    expect(seen).toEqual([false, false]);
  });
});
