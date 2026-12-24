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

describe('TimelineAction run cleanup', () => {
  function recordOp(log: string[], entry: string): IResolvedOperation {
    return op(entry, data => {
      log.push(entry);
      return data;
    });
  }

  function createAction(
    startOps: IResolvedOperation[] = [],
    endOps: IResolvedOperation[] = []
  ) {
    return new TimelineAction(
      'CleanupAction',
      startOps,
      endOps,
      {start: 0, end: 10},
      new Eventbus(),
      createMockServices()
    );
  }

  test('given a cleanup for the current run, when end() is called, then it ran before end() returned and before the first end operation', async () => {
    // given
    const log: string[] = [];
    const seenActive: boolean[] = [];
    const action = createAction(
      [recordOp(log, 'start')],
      [recordOp(log, 'end-1'), recordOp(log, 'end-2')]
    );
    await action.start();
    action.addRunCleanup(action.runId, () => {
      seenActive.push(action.active);
      log.push('cleanup');
    });
    expect(log).toEqual(['start']);

    // test
    const ended = action.end();
    const logWhenEndReturned = [...log];
    await ended;

    // expect
    expect(logWhenEndReturned.slice(0, 2)).toEqual(['start', 'cleanup']);
    expect(log).toEqual(['start', 'cleanup', 'end-1', 'end-2']);
    expect(seenActive).toEqual([false]);
  });

  test('given asynchronous end operations, when end() is called, then the cleanup has run before end() returned, while the end operations are still running', async () => {
    // given
    const log: string[] = [];
    const gate = deferred();
    const action = createAction(
      [],
      [
        op('fadeOut', data => gate.promise.then(() => data)),
        recordOp(log, 'end'),
      ]
    );
    await action.start();
    action.addRunCleanup(action.runId, () => log.push('cleanup'));

    // test
    const ended = action.end();

    // expect
    expect(log).toEqual(['cleanup']);
    expect(action.running).toBe(true);
    gate.resolve();
    await ended;
    expect(log).toEqual(['cleanup', 'end']);
  });

  test('given asynchronous start operations still running, when end() is called, then the cleanup runs at once and the end operations still wait for the start operations', async () => {
    // given
    const log: string[] = [];
    const gate = deferred();
    const action = createAction(
      [
        op('wait', data => gate.promise.then(() => data)),
        recordOp(log, 'start'),
      ],
      [recordOp(log, 'end')]
    );
    const started = action.start();
    action.addRunCleanup(action.runId, () => log.push('cleanup'));

    // test
    const ended = action.end();

    // expect: the cleanup ran inside end(), nothing else has run yet
    expect(log).toEqual(['cleanup']);
    await Promise.resolve();
    expect(log).toEqual(['cleanup']);
    gate.resolve();
    await Promise.all([started, ended]);
    expect(log).toEqual(['cleanup', 'start', 'end']);
  });

  test('given two cleanups, when the action ends, then they run in reverse registration order, once', async () => {
    // given
    const log: string[] = [];
    const action = createAction();
    await action.start();
    action.addRunCleanup(action.runId, () => log.push('first'));
    action.addRunCleanup(action.runId, () => log.push('second'));

    // test
    await action.end();
    await action.end();
    await action.start();
    await action.end();

    // expect
    expect(log).toEqual(['second', 'first']);
  });

  test('given one function registered twice, when the action ends, then it runs twice', async () => {
    // given
    const cleanup = vi.fn();
    const action = createAction();
    await action.start();
    action.addRunCleanup(action.runId, cleanup);
    action.addRunCleanup(action.runId, cleanup);

    // test
    await action.end();

    // expect
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  describe('given a run that is over or a stale runId, when a cleanup is added, then it runs at once', () => {
    test('given an action that never started (runId 0)', () => {
      // given
      const action = createAction();
      const cleanup = vi.fn();

      // test
      action.addRunCleanup(action.runId, cleanup);

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given an action that has ended, with the runId of the ended run', async () => {
      // given
      const action = createAction();
      await action.start();
      await action.end();
      const cleanup = vi.fn();

      // test
      action.addRunCleanup(1, cleanup);

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a restarted action, with the runId of the previous run', async () => {
      // given
      const action = createAction();
      await action.start();
      await action.end();
      await action.start();
      const cleanup = vi.fn();

      // test
      action.addRunCleanup(1, cleanup);

      // expect: run at once and not again when run 2 ends
      expect(cleanup).toHaveBeenCalledTimes(1);
      await action.end();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given an active action, with a runId it has not reached', async () => {
      // given
      const action = createAction();
      await action.start();
      const cleanup = vi.fn();

      // test
      action.addRunCleanup(2, cleanup);

      // expect: never kept for run 2
      expect(cleanup).toHaveBeenCalledTimes(1);
      await action.end();
      await action.start();
      await action.end();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a cleanup that ran at once, when its remover is called, then nothing happens', async () => {
      // given
      const action = createAction();
      const cleanup = vi.fn();
      const remove = action.addRunCleanup(action.runId, cleanup);

      // test
      remove();
      await action.start();
      await action.end();

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a cleanup that throws when it runs at once, then the error is logged and not thrown', () => {
      // given
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const action = createAction();
      const failure = new Error('boom');

      // test
      const add = () =>
        action.addRunCleanup(action.runId, () => {
          throw failure;
        });

      // expect
      expect(add).not.toThrow();
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError.mock.calls[0]).toContain(failure);
      expect(String(consoleError.mock.calls[0][0])).toContain('CleanupAction');
    });

    test('given a cleanup that adds another cleanup for the run that is ending, then that one runs at once, inside end()', async () => {
      // given
      const log: string[] = [];
      const action = createAction([], [recordOp(log, 'end')]);
      await action.start();
      action.addRunCleanup(action.runId, () => {
        log.push('outer');
        action.addRunCleanup(action.runId, () => log.push('inner'));
      });

      // test
      await action.end();

      // expect
      expect(log).toEqual(['outer', 'inner', 'end']);
    });
  });

  describe('given a removed cleanup, when the action ends, then it does not run', () => {
    test('given one of three cleanups removed', async () => {
      // given
      const log: string[] = [];
      const action = createAction();
      await action.start();
      action.addRunCleanup(action.runId, () => log.push('first'));
      const remove = action.addRunCleanup(action.runId, () =>
        log.push('second')
      );
      action.addRunCleanup(action.runId, () => log.push('third'));

      // test
      remove();
      remove();
      await action.end();

      // expect
      expect(log).toEqual(['third', 'first']);
    });

    test('given one function registered twice and the second registration removed, then the first still runs, in its own place', async () => {
      // given
      const log: string[] = [];
      const twice = () => log.push('twice');
      const action = createAction();
      await action.start();
      action.addRunCleanup(action.runId, twice);
      action.addRunCleanup(action.runId, () => log.push('between'));
      const remove = action.addRunCleanup(action.runId, twice);

      // test
      remove();
      await action.end();

      // expect
      expect(log).toEqual(['between', 'twice']);
    });

    test('given a cleanup that removes one that has not run yet, then that one does not run', async () => {
      // given
      const log: string[] = [];
      const action = createAction();
      await action.start();
      const removeFirst = action.addRunCleanup(action.runId, () =>
        log.push('first')
      );
      action.addRunCleanup(action.runId, () => {
        log.push('second');
        removeFirst();
      });

      // test
      await action.end();

      // expect
      expect(log).toEqual(['second']);
    });

    test('given a remover kept from an earlier run, when it is called during a later run, then the cleanups of the later run still run', async () => {
      // given
      const cleanup = vi.fn();
      const action = createAction();
      await action.start();
      const removeOld = action.addRunCleanup(action.runId, cleanup);
      await action.end();
      await action.start();
      action.addRunCleanup(action.runId, cleanup);

      // test
      removeOld();
      await action.end();

      // expect: once for each run
      expect(cleanup).toHaveBeenCalledTimes(2);
    });
  });

  test('given one cleanup throws, when the action ends, then the others run and the error is logged', async () => {
    // given
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const log: string[] = [];
    const failure = new Error('boom');
    const action = createAction([], [recordOp(log, 'end')]);
    await action.start();
    action.addRunCleanup(action.runId, () => log.push('first'));
    action.addRunCleanup(action.runId, () => {
      throw failure;
    });
    action.addRunCleanup(action.runId, () => log.push('third'));

    // test
    const result = action.end({kept: true});

    // expect
    await expect(result).resolves.toEqual({kept: true});
    expect(log).toEqual(['third', 'first', 'end']);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]).toContain(failure);
    expect(String(consoleError.mock.calls[0][0])).toContain('CleanupAction');
  });

  test("given an end and a restart in one tick, when the new run registers a cleanup, then the old run's cleanup has run and the new one has not", async () => {
    // given
    const gate = deferred();
    const oldCleanup = vi.fn();
    const newCleanup = vi.fn();
    const action = createAction(
      [],
      [op('fadeOut', data => gate.promise.then(() => data))]
    );
    await action.start();
    action.addRunCleanup(action.runId, oldCleanup);

    // test: the end operations of run 1 are still running when run 2 starts
    const ended = action.end();
    const restarted = action.start();
    action.addRunCleanup(action.runId, newCleanup);

    // expect
    expect(action.runId).toBe(2);
    expect(oldCleanup).toHaveBeenCalledTimes(1);
    expect(newCleanup).not.toHaveBeenCalled();
    gate.resolve();
    await Promise.all([ended, restarted]);
    expect(newCleanup).not.toHaveBeenCalled();
    await action.end();
    expect(oldCleanup).toHaveBeenCalledTimes(1);
    expect(newCleanup).toHaveBeenCalledTimes(1);
  });

  test('given a start operation that registers a cleanup with its scope runId, when its run was superseded while it waited, then the cleanup runs at once and not when the later run ends', async () => {
    // given
    const gate = deferred();
    const log: string[] = [];
    const action = createAction([
      op('wait', data => gate.promise.then(() => data)),
      op('register', function (this: IOperationScope, data: any) {
        const runId = this.runId as number;
        action.addRunCleanup(runId, () => log.push(`cleanup-${runId}`));
        log.push(`registered-${runId}`);
        return data;
      }),
    ]);
    const first = action.start();
    const ended = action.end();
    const second = action.start();

    // test
    gate.resolve();
    await Promise.all([first, ended, second]);

    // expect: run 1 was over when its operation registered
    expect(log).toEqual(['cleanup-1', 'registered-1', 'registered-2']);
    await action.end();
    expect(log).toEqual([
      'cleanup-1',
      'registered-1',
      'registered-2',
      'cleanup-2',
    ]);
  });

  test('given an action without cleanups, when it starts and ends, then the order of operations is unchanged', async () => {
    // given
    const log: string[] = [];
    const gate = deferred();
    const action = createAction(
      [
        op('wait', data => gate.promise.then(() => data)),
        recordOp(log, 'start'),
      ],
      [recordOp(log, 'end')]
    );

    // test
    const first = action.start({from: 'start'});
    const ended = action.end({from: 'end'});
    const second = action.start();
    expect(log).toEqual([]);
    gate.resolve();
    const results = await Promise.all([first, ended, second]);
    void action.end();

    // expect
    expect(results[0]).toEqual({from: 'start'});
    expect(results[1]).toEqual({from: 'end'});
    expect(log).toEqual(['start', 'end', 'start', 'end']);
    expect(action.active).toBe(false);
  });

  test('given an action without cleanups, when it starts and ends, then console.error is not called', async () => {
    // given
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const action = createAction();

    // test
    await action.start();
    await action.end();

    // expect
    expect(consoleError).not.toHaveBeenCalled();
  });
});
