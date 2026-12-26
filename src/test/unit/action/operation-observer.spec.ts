import {Action} from '@action/action.ts';
import {EndableAction} from '@action/endable-action.ts';
import {TimelineAction} from '@action/timeline-action.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {endAction} from '@operation/end-action.ts';
import {endForEach} from '@operation/end-for-each.ts';
import {endWhen} from '@operation/end-when.ts';
import {forEach} from '@operation/for-each.ts';
import {startAction} from '@operation/start-action.ts';
import {when} from '@operation/when.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {beforeEach, describe, expect, test, vi} from 'vitest';
import type {
  IOperationExecution,
  IOperationObserver,
  IOperationRun,
} from '@/devtools-types.ts';
import type {IEngineServices} from '@/engine-services.ts';

function op(
  systemName: string,
  instance: (...args: any[]) => any,
  operationData: Record<string, unknown> = {}
): IResolvedOperation {
  return {id: systemName, systemName, operationData, instance} as any;
}

const pass = (data: any) => data;
const later = (data: any) => Promise.resolve(data);
/** `requestAction` stand-in: puts the callee on the operation data */
const request = (callee: Action) => (data: any) => ({
  ...data,
  actionInstance: callee,
});

describe('operation observer', () => {
  let services: IEngineServices;
  let eventbus: Eventbus;
  let log: string[];
  let runs: IOperationRun[];

  /** Logs `<report> <action>.<phase>[<index>] <operation>` */
  function createRecorder(): Required<IOperationObserver> {
    const record =
      (report: string) =>
      ({run, index, operation}: IOperationExecution) => {
        if (!runs.includes(run)) {
          runs.push(run);
        }
        log.push(
          `${report} ${run.action.name}.${run.phase}[${index}] ${operation.systemName}`
        );
      };
    return {
      beforeOperation: vi.fn(record('before')),
      afterOperation: vi.fn(record('after')),
      operationFailed: vi.fn(record('failed')),
    };
  }

  beforeEach(() => {
    services = createMockServices();
    eventbus = new Eventbus();
    log = [];
    runs = [];
  });

  test('given no observer, when an action runs, then the result is that of its operations', async () => {
    const action = new Action(
      'plain',
      [op('one', data => ({...data, one: 1})), op('two', later)],
      eventbus,
      services
    );

    await expect(action.start({start: 0})).resolves.toEqual({start: 0, one: 1});
  });

  test('given synchronous and asynchronous operations, when the action runs, then each is reported before and after it, in order', async () => {
    services.operationObserver = createRecorder();
    const action = new Action(
      'mixed',
      [op('sync', pass), op('async', later), op('last', pass)],
      eventbus,
      services
    );

    await action.start();

    expect(log).toEqual([
      'before mixed.start[0] sync',
      'after mixed.start[0] sync',
      'before mixed.start[1] async',
      'after mixed.start[1] async',
      'before mixed.start[2] last',
      'after mixed.start[2] last',
    ]);
    expect(runs).toHaveLength(1);
  });

  test('given an operation that changes the data, when it runs, then before has its configured data and after has its result', async () => {
    const seen: unknown[] = [];
    services.operationObserver = {
      beforeOperation: (_, data) => seen.push({...data}),
      afterOperation: (_, data) => seen.push({...data}),
    };
    const action = new Action(
      'data',
      [
        op('erase', ({selector, ...rest}) => ({...rest, found: selector}), {
          selector: '#box',
        }),
        op('nothing', () => undefined),
        op('nothingLater', () => Promise.resolve(undefined)),
      ],
      eventbus,
      services
    );

    await action.start({kept: true});

    expect(seen).toEqual([
      {kept: true, selector: '#box'},
      {kept: true, found: '#box'},
      {kept: true, found: '#box'},
      {},
      {},
      {},
    ]);
  });

  test('given an endable action, when it starts and ends, then its two runs have their own phase', async () => {
    services.operationObserver = createRecorder();
    const action = new EndableAction(
      'both',
      [op('show', pass)],
      [op('hide', pass)],
      eventbus,
      services
    );

    await action.start();
    await action.end();

    expect(runs.map(run => run.phase)).toEqual(['start', 'end']);
  });

  test('given a timeline action, when it is restarted, then its runs carry the phase and the run they belong to', async () => {
    services.operationObserver = createRecorder();
    const action = new TimelineAction(
      'timed',
      [op('show', pass)],
      [op('hide', pass)],
      {start: 0, end: 1},
      eventbus,
      services
    );

    await action.start();
    await action.end();
    await action.start();

    expect(
      runs.map(({phase, actionRunId, automatic, rootAction}) => ({
        phase,
        actionRunId,
        automatic,
        isRoot: rootAction === action,
      }))
    ).toEqual([
      {phase: 'start', actionRunId: 1, automatic: true, isRoot: true},
      {phase: 'end', actionRunId: 1, automatic: true, isRoot: true},
      {phase: 'start', actionRunId: 2, automatic: true, isRoot: true},
    ]);
  });

  test('given a loop, when it runs, then every iteration is reported with its loop index', async () => {
    const iterations: Array<number | undefined> = [];
    services.operationObserver = {
      beforeOperation: ({operation, scope}) => {
        if (operation.systemName === 'body') {
          iterations.push(scope.loopIndex);
        }
      },
    };
    const action = new Action(
      'loop',
      [
        op('forEach', forEach, {collection: ['a', 'b', 'c']}),
        op('body', pass),
        op('endForEach', endForEach),
      ],
      eventbus,
      services
    );

    await action.start();

    expect(iterations).toEqual([0, 1, 2]);
  });

  test('given a when block that does not match, when it runs, then the skipped operation is not reported', async () => {
    services.operationObserver = createRecorder();
    const action = new Action(
      'choice',
      [
        op('when', when, {expression: '1==2'}),
        op('skipped', pass),
        op('endWhen', endWhen),
        op('last', pass),
      ],
      eventbus,
      services
    );

    await action.start();

    expect(log.filter(line => line.includes('skipped'))).toEqual([]);
    expect(log.at(-1)).toBe('after choice.start[3] last');
  });

  test('given a startAction and an endAction inside a when block, when they run, then the called runs name the calling operation', async () => {
    services.operationObserver = createRecorder();
    const inner = new EndableAction(
      'inner',
      [op('wait', later), op('show', pass)],
      [op('hide', pass)],
      eventbus,
      services
    );
    const outer = new Action(
      'outer',
      [
        op('requestAction', request(inner)),
        op('when', when, {expression: '1==1'}),
        op('startAction', startAction),
        op('endAction', endAction),
        op('endWhen', endWhen),
      ],
      eventbus,
      services
    );

    await outer.start();

    const [outerRun, startRun, endRun] = runs;
    expect(outerRun.caller).toBeUndefined();
    expect(startRun.caller).toEqual({run: outerRun, operationIndex: 2});
    expect(startRun.caller?.run).toBe(outerRun);
    expect(startRun.rootAction).toBe(outer);
    expect(endRun.caller).toEqual({run: outerRun, operationIndex: 3});
    expect(endRun.phase).toBe('end');
  });

  test('given two overlapping runs of one action, when they are reported, then each has its own run object', async () => {
    services.operationObserver = createRecorder();
    const action = new Action(
      'twice',
      [op('wait', later), op('last', pass)],
      eventbus,
      services
    );

    await Promise.all([action.start(), action.start()]);

    expect(runs).toHaveLength(2);
    expect(log).toHaveLength(8);
  });

  test.each([
    [
      'throws',
      () => {
        throw new Error('Nope');
      },
    ],
    ['rejects', () => Promise.reject(new Error('Nope'))],
  ])(
    'given an operation in a called action that %s, when it runs, then the failure is reported from the inside out and the action still rejects',
    async (_, failing) => {
      const failures: Error[] = [];
      const recorder = createRecorder();
      services.operationObserver = {
        ...recorder,
        operationFailed: (execution, failure) => {
          failures.push(failure);
          recorder.operationFailed(execution, failure);
        },
      };
      const inner = new Action(
        'inner',
        [op('failing', failing)],
        eventbus,
        services
      );
      const outer = new Action(
        'outer',
        [op('requestAction', request(inner)), op('startAction', startAction)],
        eventbus,
        services
      );

      const error = await outer.start().catch(e => e);

      expect(error.message).toBe('Nope');
      expect(log.slice(-2)).toEqual([
        'failed inner.start[0] failing',
        'failed outer.start[1] startAction',
      ]);
      expect(failures).toEqual([error, error]);
    }
  );

  test('given configured data that is refused, when the action runs, then the failure is reported without a before', async () => {
    services.operationObserver = createRecorder();
    const action = new Action(
      'refused',
      [op('setData', pass, JSON.parse('{"__proto__": {}}'))],
      eventbus,
      services
    );

    await expect(action.start()).rejects.toThrow('__proto__');

    expect(log).toEqual(['failed refused.start[0] setData']);
  });

  test('given an observer that throws, when the action runs, then it is logged and the action completes', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const failure = new Error('tool bug');
    services.operationObserver = {
      beforeOperation: () => {
        throw failure;
      },
    };
    const action = new Action(
      'sturdy',
      [op('one', data => ({...data, one: 1}))],
      eventbus,
      services
    );

    await expect(action.start()).resolves.toEqual({one: 1});

    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      '[Action] the operation observer failed',
      failure
    );
  });

  test('given an observer that is removed during a run, when the run goes on, then it receives nothing more', async () => {
    services.operationObserver = createRecorder();
    const action = new Action(
      'stopped',
      [
        op('stop', data => {
          services.operationObserver = undefined;
          return data;
        }),
        op('last', pass),
      ],
      eventbus,
      services
    );

    await action.start();

    expect(log).toEqual(['before stopped.start[0] stop']);
  });

  test('given an observer that is set during a run, when that run starts another action, then only the new run is reported, without a caller', async () => {
    const inner = new Action('inner', [op('show', pass)], eventbus, services);
    const outer = new Action(
      'outer',
      [
        op('record', data => {
          services.operationObserver = createRecorder();
          return data;
        }),
        op('requestAction', request(inner)),
        op('startAction', startAction),
      ],
      eventbus,
      services
    );

    await outer.start();

    expect(log).toEqual([
      'before inner.start[0] show',
      'after inner.start[0] show',
    ]);
    expect(runs[0].caller).toBeUndefined();
  });
});
