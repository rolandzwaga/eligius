import type {ITimelineAction} from '@action/types.ts';
import {vi} from 'vitest';
import type {IStrictDuration} from '@/types.ts';

/**
 * Creates a mock action for testing controllers
 * Implements the IAction interface with vi.fn() mocks
 */
export function createMockAction(actionName = 'mockAction') {
  return {
    name: actionName,
    startOperationData: undefined as any,
    endOperationData: undefined as any,
    start: vi.fn(function (this: any, operationData: any) {
      this.startOperationData = operationData;
      return Promise.resolve(operationData);
    }),
    end: vi.fn(function (this: any, operationData: any) {
      this.endOperationData = operationData;
      return Promise.resolve(operationData);
    }),
  };
}

/**
 * A mock timeline action, see {@link createMockTimelineAction}.
 */
export type TMockTimelineAction = ITimelineAction & {
  start: ReturnType<typeof vi.fn<ITimelineAction['start']>>;
  end: ReturnType<typeof vi.fn<ITimelineAction['end']>>;
  addRunCleanup: ReturnType<typeof vi.fn<ITimelineAction['addRunCleanup']>>;
};

/** One registration of the mock's `addRunCleanup`, cleared once it is done */
interface IMockRunCleanup {
  cleanup: (() => void) | undefined;
}

/**
 * Creates a mock timeline action without operations. `start()` and `end()`
 * follow the real `TimelineAction` rules: `start()` on an inactive action sets
 * `active` and increments `runId` synchronously, `end()` on an active action
 * clears `active`, and both are no-ops otherwise. Both are `vi.fn()` mocks that
 * resolve with the operation data they receive.
 *
 * `addRunCleanup(runId, cleanup)`, also a `vi.fn()` mock, follows the real
 * rules as well: `end()` on an active action calls the cleanups of the run
 * synchronously, once, last registered first; a cleanup for a run that is
 * over (another `runId`, or an inactive action) runs at once; the returned
 * remover drops a cleanup that has not run; a throwing cleanup is logged with
 * `console.error` and the others still run.
 *
 * @param duration - The action's duration, `{start: 0, end: 10}` by default
 * @param name - The action's name
 * @param timelineUri - The URI of the action's timeline; left out by default,
 * like an action that was not created by the configuration resolver
 * @returns The mock action, inactive with `runId` 0
 */
export function createMockTimelineAction(
  duration: IStrictDuration = {start: 0, end: 10},
  name = 'mockTimelineAction',
  timelineUri?: string
): TMockTimelineAction {
  let active = false;
  let runId = 0;
  // The registrations of the current run, in registration order
  let runCleanups: IMockRunCleanup[] = [];
  const callRunCleanup = (cleanup: () => void) => {
    try {
      cleanup();
    } catch (error) {
      console.error(
        `TimelineAction '${name}': a run cleanup threw an error`,
        error
      );
    }
  };
  return {
    id: name,
    name,
    startOperations: [],
    endOperations: [],
    duration,
    ...(timelineUri !== undefined && {timelineUri}),
    get active() {
      return active;
    },
    get runId() {
      return runId;
    },
    start: vi.fn<ITimelineAction['start']>(operationData => {
      if (!active) {
        active = true;
        runId++;
      }
      return Promise.resolve(operationData ?? {});
    }),
    end: vi.fn<ITimelineAction['end']>(operationData => {
      if (active) {
        active = false;
        const endedRunCleanups = runCleanups;
        runCleanups = [];
        for (let index = endedRunCleanups.length - 1; index >= 0; index--) {
          const entry = endedRunCleanups[index];
          const cleanup = entry.cleanup;
          if (cleanup !== undefined) {
            entry.cleanup = undefined;
            callRunCleanup(cleanup);
          }
        }
      }
      return Promise.resolve(operationData ?? {});
    }),
    addRunCleanup: vi.fn<ITimelineAction['addRunCleanup']>(
      (cleanupRunId, cleanup) => {
        if (cleanupRunId !== runId || !active) {
          callRunCleanup(cleanup);
          return () => {};
        }
        const entry: IMockRunCleanup = {cleanup};
        runCleanups.push(entry);
        return () => {
          entry.cleanup = undefined;
        };
      }
    ),
  };
}
