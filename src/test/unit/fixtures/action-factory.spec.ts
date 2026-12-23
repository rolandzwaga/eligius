import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {describe, expect, test, vi} from 'vitest';

describe('createMockTimelineAction', () => {
  describe('active and runId', () => {
    test('given a new mock, then it is inactive with runId 0', () => {
      // given
      const action = createMockTimelineAction();

      // expect
      expect(action.active).toBe(false);
      expect(action.runId).toBe(0);
    });

    test('given a new mock, when start() is called twice and end() once, then runId is 1 and it is inactive', () => {
      // given
      const action = createMockTimelineAction();

      // test
      void action.start();
      void action.start();
      const runIdWhileActive = action.runId;
      const activeAfterStart = action.active;
      void action.end();

      // expect
      expect(runIdWhileActive).toBe(1);
      expect(activeAfterStart).toBe(true);
      expect(action.active).toBe(false);
      expect(action.runId).toBe(1);
    });

    test('given operation data, when start() and end() are called, then they resolve with it', async () => {
      // given
      const action = createMockTimelineAction();

      // test
      const started = await action.start({a: 1});
      const ended = await action.end({b: 2});

      // expect
      expect(started).toEqual({a: 1});
      expect(ended).toEqual({b: 2});
    });
  });

  describe('given createMockTimelineAction, when end() is called, then registered cleanups follow the same rules', () => {
    test('given two cleanups for the current run, when end() is called, then they ran in reverse registration order before end() returned, with active false', () => {
      // given
      const log: string[] = [];
      const seenActive: boolean[] = [];
      const action = createMockTimelineAction();
      void action.start();
      action.addRunCleanup(action.runId, () => {
        seenActive.push(action.active);
        log.push('first');
      });
      action.addRunCleanup(action.runId, () => log.push('second'));

      // test
      void action.end();

      // expect
      expect(log).toEqual(['second', 'first']);
      expect(seenActive).toEqual([false]);
    });

    test('given a cleanup that has run, when the mock is ended again, restarted and ended, then it does not run again', () => {
      // given
      const cleanup = vi.fn();
      const action = createMockTimelineAction();
      void action.start();
      action.addRunCleanup(action.runId, cleanup);

      // test
      void action.end();
      void action.end();
      void action.start();
      void action.end();

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a mock that never started, when a cleanup is added, then it runs at once', () => {
      // given
      const cleanup = vi.fn();
      const action = createMockTimelineAction();

      // test
      action.addRunCleanup(action.runId, cleanup);

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a mock that has ended, when a cleanup is added for the ended run, then it runs at once', () => {
      // given
      const cleanup = vi.fn();
      const action = createMockTimelineAction();
      void action.start();
      void action.end();

      // test
      action.addRunCleanup(1, cleanup);

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a restarted mock, when a cleanup is added with the previous runId, then it runs at once and not when the new run ends', () => {
      // given
      const cleanup = vi.fn();
      const action = createMockTimelineAction();
      void action.start();
      void action.end();
      void action.start();

      // test
      action.addRunCleanup(1, cleanup);
      void action.end();

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a cleanup that ran at once, when its remover is called, then nothing happens', () => {
      // given
      const cleanup = vi.fn();
      const action = createMockTimelineAction();

      // test
      const remove = action.addRunCleanup(action.runId, cleanup);
      remove();
      void action.start();
      void action.end();

      // expect
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    test('given a removed cleanup, when end() is called, then it does not run and the others do', () => {
      // given
      const log: string[] = [];
      const action = createMockTimelineAction();
      void action.start();
      action.addRunCleanup(action.runId, () => log.push('first'));
      const remove = action.addRunCleanup(action.runId, () =>
        log.push('second')
      );
      action.addRunCleanup(action.runId, () => log.push('third'));

      // test
      remove();
      remove();
      void action.end();

      // expect
      expect(log).toEqual(['third', 'first']);
    });

    test('given a cleanup that removes one that has not run yet, when end() is called, then that one does not run', () => {
      // given
      const log: string[] = [];
      const action = createMockTimelineAction();
      void action.start();
      const removeFirst = action.addRunCleanup(action.runId, () =>
        log.push('first')
      );
      action.addRunCleanup(action.runId, () => {
        log.push('second');
        removeFirst();
      });

      // test
      void action.end();

      // expect
      expect(log).toEqual(['second']);
    });

    test('given a remover kept from an earlier run, when it is called during a later run, then the cleanups of the later run still run', () => {
      // given
      const cleanup = vi.fn();
      const action = createMockTimelineAction();
      void action.start();
      const removeOld = action.addRunCleanup(action.runId, cleanup);
      void action.end();
      void action.start();
      action.addRunCleanup(action.runId, cleanup);

      // test
      removeOld();
      void action.end();

      // expect
      expect(cleanup).toHaveBeenCalledTimes(2);
    });

    test('given one cleanup throws, when end() is called, then the others run, the error is logged and end() resolves', async () => {
      // given
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const log: string[] = [];
      const failure = new Error('boom');
      const action = createMockTimelineAction(undefined, 'intro');
      void action.start();
      action.addRunCleanup(action.runId, () => log.push('first'));
      action.addRunCleanup(action.runId, () => {
        throw failure;
      });
      action.addRunCleanup(action.runId, () => log.push('third'));

      // test
      const ended = action.end({kept: true});

      // expect
      await expect(ended).resolves.toEqual({kept: true});
      expect(log).toEqual(['third', 'first']);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError.mock.calls[0]).toContain(failure);
      expect(String(consoleError.mock.calls[0][0])).toContain('intro');
    });

    test('given an end and a restart back to back, when the new run registers a cleanup, then the old cleanup has run and the new one has not', () => {
      // given
      const oldCleanup = vi.fn();
      const newCleanup = vi.fn();
      const action = createMockTimelineAction();
      void action.start();
      action.addRunCleanup(action.runId, oldCleanup);

      // test
      void action.end();
      void action.start();
      action.addRunCleanup(action.runId, newCleanup);

      // expect
      expect(oldCleanup).toHaveBeenCalledTimes(1);
      expect(newCleanup).not.toHaveBeenCalled();
      void action.end();
      expect(newCleanup).toHaveBeenCalledTimes(1);
    });

    test('given a registered cleanup, then addRunCleanup is a mock that recorded the call', () => {
      // given
      const cleanup = vi.fn();
      const action = createMockTimelineAction();
      void action.start();

      // test
      action.addRunCleanup(1, cleanup);

      // expect
      expect(action.addRunCleanup).toHaveBeenCalledWith(1, cleanup);
      expect(cleanup).not.toHaveBeenCalled();
    });
  });
});
