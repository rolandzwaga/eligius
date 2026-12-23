import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {ITimelineAction} from '@action/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createRecordingTweenLayer} from '@test/fixtures/gsap-factory.ts';
import {
  getTweenRegistry,
  type ITweenBinding,
} from '@util/gsap/tween-registry.ts';
import {describe, expect, type Mock, test, vi} from 'vitest';

/**
 * A started action on the default timeline of `createMockServices`.
 */
function createStartedAction(
  start: number,
  end: number,
  name = 'Intro',
  timelineUri: string | undefined = 'timeline'
) {
  const action = createMockTimelineAction({start, end}, name, timelineUri);
  void action.start();
  return action;
}

/**
 * A binding for the current run of `action` that builds one recording layer.
 */
function createBinding(action: ITimelineAction) {
  const layer = createRecordingTweenLayer();
  const build = vi.fn(() => layer);
  const onError = vi.fn<(error: Error) => void>();
  const binding: ITweenBinding = {
    operationName: 'tween',
    action,
    runId: action.runId,
    claims: [],
    build,
    onError,
  };
  return {binding, layer, build, onError};
}

/**
 * Makes a mock that returns a remover (`onFrame`, `addRunCleanup`) return a
 * spy around it, so a spec can tell that the remover was called.
 *
 * @returns The removers the mock returned from now on, in call order
 */
function spyOnRemovers(
  mock: Mock<(...args: any[]) => any>
): Mock<() => void>[] {
  const removers: Mock<() => void>[] = [];
  const original = mock.getMockImplementation()!;
  mock.mockImplementation((...args: unknown[]) => {
    const remover = vi.fn<() => void>(original(...args));
    removers.push(remover);
    return remover;
  });
  return removers;
}

describe('tween registry', () => {
  describe('getTweenRegistry', () => {
    test('given one services object, when asked twice, then the same registry is returned', () => {
      const services = createMockServices();

      const registry = getTweenRegistry(services);

      expect(getTweenRegistry(services)).toBe(registry);
      expect(services.onDispose).toHaveBeenCalledTimes(1);
    });

    test('given two services objects, when asked, then each has its own registry', () => {
      const first = getTweenRegistry(createMockServices());
      const second = getTweenRegistry(createMockServices());

      expect(second).not.toBe(first);
    });

    test('given a registry without bindings, when created, then it has not subscribed to frames', () => {
      const services = createMockServices();

      getTweenRegistry(services);

      expect(services.onFrame).not.toHaveBeenCalled();
    });
  });

  describe('bind', () => {
    test('given a position inside the action, when bound, then the layer is rendered at position minus start before bind returns, without a frame', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      const {binding, layer, build, onError} = createBinding(action);

      getTweenRegistry(services).bind(binding);

      expect(build).toHaveBeenCalledTimes(1);
      expect(layer.times).toEqual([3]);
      expect(layer.reverted).toBe(false);
      expect(services.requestFrame).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
    });

    test('given a registry that has frames already, when another layer is built, then a frame is requested', () => {
      // after a natural end the position is 0 while the frames rest at the end
      const services = createMockServices({position: 5});
      const registry = getTweenRegistry(services);
      registry.bind(createBinding(createStartedAction(0, 10)).binding);
      expect(services.requestFrame).not.toHaveBeenCalled();

      registry.bind(createBinding(createStartedAction(2, 10, 'Next')).binding);

      expect(services.requestFrame).toHaveBeenCalledTimes(1);
    });

    test.each([
      ['before the action start', 1, 0],
      ['at the action start', 2, 0],
      ['at the action end', 10, 8],
      ['past the action end', 14, 8],
    ])(
      'given a position %s, when bound, then the time is clamped to the action',
      (_label, position, expected) => {
        const services = createMockServices({position});
        const {binding, layer} = createBinding(createStartedAction(2, 10));

        getTweenRegistry(services).bind(binding);

        expect(layer.times).toEqual([expected]);
      }
    );

    test('given a run that is already over, when bound, then nothing is built', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      const {binding, build, onError} = createBinding(action);
      void action.end();

      const remove = getTweenRegistry(services).bind(binding);

      expect(build).not.toHaveBeenCalled();
      expect(action.addRunCleanup).not.toHaveBeenCalled();
      expect(services.onFrame).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
      expect(() => remove()).not.toThrow();
    });

    test('given an action that was restarted, when a binding of the earlier run is bound, then nothing is built', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      const {binding, build} = createBinding(action);
      void action.end();
      void action.start();

      getTweenRegistry(services).bind(binding);

      expect(action.active).toBe(true);
      expect(build).not.toHaveBeenCalled();
      expect(services.onFrame).not.toHaveBeenCalled();
    });

    test('given an action that never started, when bound, then nothing is built', () => {
      const services = createMockServices();
      const action = createMockTimelineAction({start: 0, end: 10});
      const {binding, build} = createBinding(action);

      getTweenRegistry(services).bind(binding);

      expect(build).not.toHaveBeenCalled();
    });

    test('given a build that throws, when bound, then the error goes to onError and nothing is kept', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      const {binding, build, onError} = createBinding(action);
      const failure = new Error('no such target');
      build.mockImplementation(() => {
        throw failure;
      });

      const remove = getTweenRegistry(services).bind(binding);

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(failure);
      expect(action.addRunCleanup).not.toHaveBeenCalled();
      expect(services.onFrame).not.toHaveBeenCalled();
      expect(() => remove()).not.toThrow();
    });

    test('given a build that throws something that is not an Error, when bound, then onError receives an Error with the value as cause', () => {
      const services = createMockServices({position: 5});
      const {binding, build, onError} = createBinding(
        createStartedAction(2, 10)
      );
      build.mockImplementation(() => {
        throw 'not an error';
      });

      getTweenRegistry(services).bind(binding);

      const reported = onError.mock.calls[0][0];
      expect(reported).toBeInstanceOf(Error);
      expect(reported.message).toBe('not an error');
      expect(reported.cause).toBe('not an error');
    });

    test('given a first render that throws, when bound, then the layer is reverted, reported once and not kept', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      const {binding, layer, onError} = createBinding(action);
      const failure = new Error('render failed');
      layer.render.mockImplementation(() => {
        throw failure;
      });

      getTweenRegistry(services).bind(binding);
      services.emitFrame({position: 6, positionDelta: 1});

      expect(layer.revert).toHaveBeenCalledTimes(1);
      expect(layer.render).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(failure);
      expect(action.addRunCleanup).not.toHaveBeenCalled();
      expect(services.onFrame).not.toHaveBeenCalled();
    });

    test('given an onError that throws, when a build fails, then bind does not throw and the failure is logged', () => {
      const services = createMockServices({position: 5});
      const {binding, build, onError} = createBinding(
        createStartedAction(2, 10)
      );
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      build.mockImplementation(() => {
        throw new Error('no such target');
      });
      onError.mockImplementation(() => {
        throw new Error('handler failed');
      });

      expect(() => getTweenRegistry(services).bind(binding)).not.toThrow();

      expect(log).toHaveBeenCalledTimes(1);
      expect(String(log.mock.calls[0][0])).toContain("'Intro'");
    });

    test('given two bindings, when bound, then the registry subscribes one handler in the update phase', () => {
      const services = createMockServices({position: 5});
      const registry = getTweenRegistry(services);

      registry.bind(createBinding(createStartedAction(2, 10, 'A')).binding);
      registry.bind(createBinding(createStartedAction(4, 8, 'B')).binding);

      expect(services.onFrame).toHaveBeenCalledTimes(1);
      expect(services.onFrame).toHaveBeenCalledWith(expect.any(Function), {
        phase: 'update',
      });
    });

    test('given a bound layer, when bound, then its remover is registered as a cleanup of the run', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      void action.end();
      void action.start();
      const {binding} = createBinding(action);

      const remove = getTweenRegistry(services).bind(binding);

      expect(action.addRunCleanup).toHaveBeenCalledTimes(1);
      expect(action.addRunCleanup).toHaveBeenCalledWith(2, remove);
    });

    test('given a frame subscription that fails, when bound, then the layer is reverted and the error is thrown', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      const cleanupRemovers = spyOnRemovers(action.addRunCleanup);
      const {binding, layer} = createBinding(action);
      services.onFrame.mockImplementation(() => {
        throw new Error('the engine is not available yet');
      });

      expect(() => getTweenRegistry(services).bind(binding)).toThrow(
        'the engine is not available yet'
      );

      expect(layer.revert).toHaveBeenCalledTimes(1);
      expect(cleanupRemovers[0]).toHaveBeenCalledTimes(1);
    });

    test('given a build that ends its own action, when bound, then the layer is reverted at once and the registry does not subscribe', () => {
      const services = createMockServices({position: 5});
      const action = createStartedAction(2, 10);
      const {binding, layer, build} = createBinding(action);
      build.mockImplementation(() => {
        void action.end();
        return layer;
      });
      const registry = getTweenRegistry(services);

      const remove = registry.bind(binding);

      expect(layer.revert).toHaveBeenCalledTimes(1);
      expect(registry.bindingCount).toBe(0);
      expect(services.onFrame).not.toHaveBeenCalled();
      expect(() => remove()).not.toThrow();
      expect(layer.revert).toHaveBeenCalledTimes(1);
    });

    test('given a position that cannot be read, when bound, then the error is thrown before anything is built', () => {
      const services = createMockServices();
      const {binding, build} = createBinding(createStartedAction(2, 10));
      services.getPosition.mockImplementation(() => {
        throw new Error('the engine is not available yet');
      });

      expect(() => getTweenRegistry(services).bind(binding)).toThrow(
        'the engine is not available yet'
      );

      expect(build).not.toHaveBeenCalled();
    });
  });

  describe('frames', () => {
    test('given a bound layer, when a frame moves the position, then the layer is rendered at the frame position minus start', () => {
      const services = createMockServices({position: 3});
      const {binding, layer} = createBinding(createStartedAction(2, 6));
      getTweenRegistry(services).bind(binding);

      services.emitFrame({position: 3.5, positionDelta: 0.5});
      services.emitFrame({position: 2.25, positionDelta: -1.25});

      expect(layer.times).toEqual([1, 1.5, 0.25]);
    });

    test('given a bound layer, when a frame moves past the action end before the end is dispatched, then the time is clamped to the action length', () => {
      const services = createMockServices({position: 3});
      const action = createStartedAction(2, 6);
      const {binding, layer} = createBinding(action);
      getTweenRegistry(services).bind(binding);

      services.emitFrame({position: 7.5, positionDelta: 4.5});

      expect(action.active).toBe(true);
      expect(layer.times).toEqual([1, 4]);
      expect(layer.reverted).toBe(false);
    });

    test('given a bound layer, when a frame is before the action start, then the time is 0', () => {
      const services = createMockServices({position: 3});
      const {binding, layer} = createBinding(createStartedAction(2, 6));
      getTweenRegistry(services).bind(binding);

      services.emitFrame({position: 0.5, positionDelta: -2.5});

      expect(layer.times).toEqual([1, 0]);
    });

    test('given a plain frame at an unchanged position, when delivered, then nothing is rendered; given a seek frame at an unchanged position, then the layer is rendered', () => {
      const services = createMockServices({position: 3});
      const {binding, layer} = createBinding(createStartedAction(2, 6));
      getTweenRegistry(services).bind(binding);

      services.emitFrame({position: 3});

      expect(layer.times).toEqual([1]);

      services.emitFrame({position: 3, cause: 'seek'});

      expect(layer.times).toEqual([1, 1]);
    });

    test('given a layer bound at the position of the last source update, when the first frame is a plain one without a delta at a later position, then the layer is rendered once for that position', () => {
      // The frame clock gives the first frame after a time without
      // subscribers no delta, whatever its position is
      const services = createMockServices({position: 3});
      const {binding, layer} = createBinding(createStartedAction(2, 6));
      getTweenRegistry(services).bind(binding);

      services.emitFrame({position: 3.4});
      services.emitFrame({position: 3.4});

      expect(layer.times).toEqual([1, expect.closeTo(1.4, 9)]);
    });

    test('given two layers of which one shows the frame position, when a plain frame without a delta arrives, then only the other one is rendered', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const first = createBinding(createStartedAction(2, 6, 'First'));
      registry.bind(first.binding);
      services.emitFrame({position: 3.5, positionDelta: 0.5});
      // bound for the last source update, as a start operation is
      services.getPosition.mockReturnValue(3);
      const second = createBinding(createStartedAction(2, 6, 'Second'));
      registry.bind(second.binding);

      services.emitFrame({position: 3.5});

      expect(first.layer.times).toEqual([1, 1.5]);
      expect(second.layer.times).toEqual([1, 1.5]);
    });

    test('given a frame past the action end without a delta, when it is delivered twice, then the clamped time is rendered once', () => {
      const services = createMockServices({position: 3});
      const {binding, layer} = createBinding(createStartedAction(2, 6));
      getTweenRegistry(services).bind(binding);

      services.emitFrame({position: 8});
      services.emitFrame({position: 9});

      expect(layer.times).toEqual([1, 4]);
    });

    test.each([
      'start',
      'pause',
      'seek',
      'switch',
      'stop',
      'loop',
      'complete',
      'gap',
      'subscribe',
      'invalidate',
    ] as const)(
      'given a %s frame at an unchanged position, when delivered, then the layer is rendered',
      cause => {
        const services = createMockServices({position: 3});
        const {binding, layer} = createBinding(createStartedAction(2, 6));
        getTweenRegistry(services).bind(binding);

        services.emitFrame({position: 3, cause, playing: false});

        expect(layer.times).toEqual([1, 1]);
      }
    );

    test('given a frame of another timeline, when delivered, then nothing is rendered', () => {
      const services = createMockServices({position: 3});
      const {binding, layer} = createBinding(createStartedAction(2, 6));
      getTweenRegistry(services).bind(binding);

      services.emitFrame({
        position: 4,
        positionDelta: 1,
        timelineUri: 'other',
      });
      services.emitFrame({position: 4, cause: 'switch', timelineUri: 'other'});

      expect(layer.times).toEqual([1]);
      expect(layer.reverted).toBe(false);

      services.emitFrame({position: 5, positionDelta: 1});

      expect(layer.times).toEqual([1, 3]);
    });

    test('given an action without a timeline, when a frame of any timeline moves the position, then the layer is rendered', () => {
      const services = createMockServices({position: 3});
      const action = createMockTimelineAction({start: 2, end: 6}, 'Loose');
      void action.start();
      const {binding, layer} = createBinding(action);
      getTweenRegistry(services).bind(binding);

      services.emitFrame({
        position: 4,
        positionDelta: 1,
        timelineUri: 'other',
      });
      services.emitFrame({position: 4, timelineUri: 'other'});

      expect(layer.times).toEqual([1, 2]);
    });

    test('given an open-ended action, when a frame is far past its start, then the time is not clamped', () => {
      const services = createMockServices({position: 3});
      const {binding, layer} = createBinding(createStartedAction(2, -1));
      getTweenRegistry(services).bind(binding);

      services.emitFrame({position: 1000, positionDelta: 997});

      expect(layer.times).toEqual([1, 998]);
    });

    test('given layers of two actions, when a frame is delivered, then each is rendered with its own time, in bind order', () => {
      const services = createMockServices({position: 5});
      const registry = getTweenRegistry(services);
      const first = createBinding(createStartedAction(2, 10, 'A'));
      const second = createBinding(createStartedAction(4, 6, 'B'));
      const order: string[] = [];
      registry.bind(first.binding);
      registry.bind(second.binding);
      first.layer.render.mockImplementation(() => void order.push('A'));
      second.layer.render.mockImplementation(() => void order.push('B'));

      services.emitFrame({position: 9, positionDelta: 4});

      expect(order).toEqual(['A', 'B']);
      expect(first.layer.render).toHaveBeenLastCalledWith(7);
      expect(second.layer.render).toHaveBeenLastCalledWith(2);
    });

    test('given a render that throws, when a frame is delivered, then the layer is reverted, dropped and reported once', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const action = createStartedAction(2, 6, 'A');
      const cleanupRemovers = spyOnRemovers(action.addRunCleanup);
      const failing = createBinding(action);
      const healthy = createBinding(createStartedAction(2, 6, 'B'));
      registry.bind(failing.binding);
      registry.bind(healthy.binding);
      const failure = new Error('render failed');
      failing.layer.render.mockImplementation(() => {
        throw failure;
      });

      expect(() =>
        services.emitFrame({position: 4, positionDelta: 1})
      ).not.toThrow();
      services.emitFrame({position: 5, positionDelta: 1});
      void action.end();

      expect(failing.layer.render).toHaveBeenCalledTimes(2);
      expect(failing.layer.revert).toHaveBeenCalledTimes(1);
      expect(failing.onError).toHaveBeenCalledTimes(1);
      expect(failing.onError).toHaveBeenCalledWith(failure);
      expect(registry.bindingCount).toBe(1);
      expect(cleanupRemovers[0]).toHaveBeenCalledTimes(1);
      // the other layer is rendered in the failing frame and afterwards
      expect(healthy.layer.times).toEqual([1, 2, 3]);
      expect(healthy.onError).not.toHaveBeenCalled();
    });

    test('given a render and a revert that both throw, when a frame is delivered, then only the render error is reported', () => {
      const services = createMockServices({position: 3});
      const {binding, layer, onError} = createBinding(
        createStartedAction(2, 6)
      );
      getTweenRegistry(services).bind(binding);
      const failure = new Error('render failed');
      layer.render.mockImplementation(() => {
        throw failure;
      });
      layer.revert.mockImplementation(() => {
        throw new Error('revert failed');
      });

      expect(() =>
        services.emitFrame({position: 4, positionDelta: 1})
      ).not.toThrow();

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(failure);
    });

    test('given a failing render and an onError that throws, when a frame is delivered, then the frame handler does not throw and the other layers are rendered', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const failing = createBinding(createStartedAction(2, 6, 'A'));
      const healthy = createBinding(createStartedAction(2, 6, 'B'));
      registry.bind(failing.binding);
      registry.bind(healthy.binding);
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      failing.layer.render.mockImplementation(() => {
        throw new Error('render failed');
      });
      failing.onError.mockImplementation(() => {
        throw new Error('handler failed');
      });

      expect(() =>
        services.emitFrame({position: 4, positionDelta: 1})
      ).not.toThrow();

      expect(healthy.layer.times).toEqual([1, 2]);
      expect(log).toHaveBeenCalledTimes(1);
    });

    test('given a layer whose render removes another binding, when a frame is delivered, then the removed layer is reverted and not rendered', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const first = createBinding(createStartedAction(2, 6, 'A'));
      const second = createBinding(createStartedAction(2, 6, 'B'));
      const third = createBinding(createStartedAction(2, 6, 'C'));
      registry.bind(first.binding);
      const removeSecond = registry.bind(second.binding);
      registry.bind(third.binding);
      first.layer.render.mockImplementation(() => removeSecond());

      services.emitFrame({position: 4, positionDelta: 1});
      services.emitFrame({position: 5, positionDelta: 1});

      expect(second.layer.times).toEqual([1]);
      expect(second.layer.revert).toHaveBeenCalledTimes(1);
      expect(third.layer.times).toEqual([1, 2, 3]);
    });
  });

  describe('release', () => {
    test('given the action ends, when end() returns, then the layer is reverted and no frame was needed', () => {
      const services = createMockServices({position: 3});
      const action = createStartedAction(2, 6);
      const frameRemovers = spyOnRemovers(services.onFrame);
      const {binding, layer} = createBinding(action);
      const registry = getTweenRegistry(services);
      registry.bind(binding);

      expect(registry.bindingCount).toBe(1);

      void action.end();

      expect(layer.revert).toHaveBeenCalledTimes(1);
      expect(registry.bindingCount).toBe(0);
      expect(frameRemovers[0]).toHaveBeenCalledTimes(1);

      services.emitFrame({position: 7, positionDelta: 4});

      expect(layer.times).toEqual([1]);
    });

    test('given the action ends and starts again, when frames follow, then the layer of the earlier run stays reverted', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const action = createStartedAction(2, 6);
      const earlier = createBinding(action);
      registry.bind(earlier.binding);

      void action.end();
      void action.start();
      const later = createBinding(action);
      registry.bind(later.binding);
      services.emitFrame({position: 4, positionDelta: 1});

      expect(earlier.layer.times).toEqual([1]);
      expect(earlier.layer.revert).toHaveBeenCalledTimes(1);
      expect(later.layer.times).toEqual([1, 2]);
      expect(later.layer.reverted).toBe(false);
    });

    test('given a remover, when called twice, then the layer is reverted once and its run cleanup is removed', () => {
      const services = createMockServices({position: 3});
      const action = createStartedAction(2, 6);
      const cleanupRemovers = spyOnRemovers(action.addRunCleanup);
      const {binding, layer} = createBinding(action);
      const remove = getTweenRegistry(services).bind(binding);

      remove();
      remove();
      void action.end();

      expect(layer.revert).toHaveBeenCalledTimes(1);
      expect(cleanupRemovers[0]).toHaveBeenCalledTimes(1);
    });

    test('given the last binding is removed, when frames follow, then the registry is unsubscribed', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const frameRemovers = spyOnRemovers(services.onFrame);
      const first = createBinding(createStartedAction(2, 6, 'A'));
      const second = createBinding(createStartedAction(2, 6, 'B'));
      const removeFirst = registry.bind(first.binding);
      const removeSecond = registry.bind(second.binding);

      removeFirst();
      services.emitFrame({position: 4, positionDelta: 1});

      expect(frameRemovers).toHaveLength(1);
      expect(frameRemovers[0]).not.toHaveBeenCalled();
      expect(first.layer.times).toEqual([1]);
      expect(second.layer.times).toEqual([1, 2]);

      removeSecond();
      services.emitFrame({position: 5, positionDelta: 1});

      expect(frameRemovers[0]).toHaveBeenCalledTimes(1);
      expect(second.layer.times).toEqual([1, 2]);
    });

    test('given the registry unsubscribed, when a layer is bound again, then it subscribes again', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      registry.bind(createBinding(createStartedAction(2, 6, 'A')).binding)();
      const {binding, layer} = createBinding(createStartedAction(2, 6, 'B'));

      registry.bind(binding);
      services.emitFrame({position: 4, positionDelta: 1});

      expect(services.onFrame).toHaveBeenCalledTimes(2);
      expect(layer.times).toEqual([1, 2]);
    });

    test('given the last layer fails in a frame, when the frame is over, then the registry is unsubscribed', () => {
      const services = createMockServices({position: 3});
      const frameRemovers = spyOnRemovers(services.onFrame);
      const {binding, layer} = createBinding(createStartedAction(2, 6));
      getTweenRegistry(services).bind(binding);
      layer.render.mockImplementation(() => {
        throw new Error('render failed');
      });

      services.emitFrame({position: 4, positionDelta: 1});

      expect(frameRemovers[0]).toHaveBeenCalledTimes(1);
    });

    test('given a revert that throws, when the action ends, then the error goes to onError and the binding is gone', () => {
      const services = createMockServices({position: 3});
      const action = createStartedAction(2, 6);
      const frameRemovers = spyOnRemovers(services.onFrame);
      const {binding, layer, onError} = createBinding(action);
      getTweenRegistry(services).bind(binding);
      const failure = new Error('revert failed');
      layer.revert.mockImplementation(() => {
        throw failure;
      });

      void action.end();

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(failure);
      expect(frameRemovers[0]).toHaveBeenCalledTimes(1);
    });
  });

  describe('rebuild', () => {
    /** Two bound actions at position 5; `log` tells what happened since */
    function createTwoLayers() {
      const services = createMockServices({position: 5});
      const registry = getTweenRegistry(services);
      const log: string[] = [];
      const bind = (name: string, start: number) => {
        const created = createBinding(createStartedAction(start, 10, name));
        created.build.mockImplementation(() => {
          log.push(`build ${name}`);
          const layer = createRecordingTweenLayer();
          vi.spyOn(layer, 'render').mockImplementation(time => {
            log.push(`render ${name} ${time}`);
          });
          vi.spyOn(layer, 'revert').mockImplementation(() => {
            log.push(`revert ${name}`);
          });
          return layer;
        });
        registry.bind(created.binding);
        return created;
      };
      const first = bind('A', 1);
      const second = bind('B', 2);
      log.length = 0;
      services.requestFrame.mockClear();
      return {services, registry, log, first, second};
    }

    test('given two layers, when a rebuild is asked twice, then the next frame reverts them, the last built first, and builds each once for its position', () => {
      const {services, registry, log} = createTwoLayers();

      registry.rebuild();
      registry.rebuild();
      expect(log).toEqual([]);
      expect(services.requestFrame).toHaveBeenCalled();

      // a plain frame without a delta, as while nothing moves
      services.emitFrame({position: 6});
      services.emitFrame({position: 6, positionDelta: 0});

      expect(log.filter(entry => !entry.startsWith('render'))).toEqual([
        'revert B',
        'revert A',
        'build A',
        'build B',
      ]);
      expect(log).toContain('render A 5');
      expect(log).toContain('render B 4');
    });

    test('given no bindings, when a rebuild is asked, then no frame is requested', () => {
      const services = createMockServices({position: 5});

      getTweenRegistry(services).rebuild();

      expect(services.requestFrame).not.toHaveBeenCalled();
    });

    test('given a build that fails the second time, when rebuilt, then it is reported once and the other layer stays', () => {
      const {services, registry, first, second} = createTwoLayers();
      const error = new Error('no title');
      first.build.mockImplementation(() => {
        throw error;
      });

      registry.rebuild();
      services.emitFrame({position: 6});

      expect(first.onError).toHaveBeenCalledExactlyOnceWith(error);
      expect(second.onError).not.toHaveBeenCalled();
      expect(registry.bindingCount).toBe(1);
    });

    test('given two bindings in conflict, when rebuilt, then the same one is shown and nothing is reported again', () => {
      const services = createMockServices({position: 5});
      const registry = getTweenRegistry(services);
      const element = document.createElement('p');
      const claims = [{element, subtree: true, properties: 'all' as const}];
      const shown = createBinding(createStartedAction(1, 10, 'A'));
      const waiting = createBinding(createStartedAction(2, 10, 'B'));
      registry.bind({...shown.binding, claims});
      registry.bind({...waiting.binding, claims});
      waiting.onError.mockClear();

      registry.rebuild();
      services.emitFrame({position: 6});

      expect(shown.build).toHaveBeenCalledTimes(2);
      expect(waiting.build).not.toHaveBeenCalled();
      expect(waiting.onError).not.toHaveBeenCalled();
    });

    test('given a followed eventbus, when the language changes, then the layers are rebuilt until the services are disposed', () => {
      const {services, registry, log} = createTwoLayers();
      const eventbus = new Eventbus();
      registry.followLanguage(eventbus);
      registry.followLanguage(eventbus);

      eventbus.broadcast('language-change', ['nl-NL']);
      services.emitFrame({position: 6});
      expect(log.filter(entry => entry === 'build A')).toHaveLength(1);

      services.dispose();
      services.requestFrame.mockClear();
      eventbus.broadcast('language-change', ['en-US']);
      expect(services.requestFrame).not.toHaveBeenCalled();
    });
  });

  describe('dispose', () => {
    test('given bound layers, when the services are disposed, then every layer is reverted and a later bind does nothing', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const frameRemovers = spyOnRemovers(services.onFrame);
      const first = createBinding(createStartedAction(2, 6, 'A'));
      const second = createBinding(createStartedAction(2, 6, 'B'));
      registry.bind(first.binding);
      registry.bind(second.binding);

      services.dispose();

      expect(first.layer.revert).toHaveBeenCalledTimes(1);
      expect(second.layer.revert).toHaveBeenCalledTimes(1);
      expect(registry.bindingCount).toBe(0);
      expect(frameRemovers[0]).toHaveBeenCalledTimes(1);

      const later = createBinding(createStartedAction(2, 6, 'C'));
      const remove = registry.bind(later.binding);
      services.emitFrame({position: 4, positionDelta: 1});

      expect(later.build).not.toHaveBeenCalled();
      expect(services.onFrame).toHaveBeenCalledTimes(1);
      expect(first.layer.times).toEqual([1]);
      expect(() => remove()).not.toThrow();
    });

    test('given layers bound one after another, when the services are disposed, then the last bound is reverted first', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const first = createBinding(createStartedAction(2, 6, 'A'));
      const second = createBinding(createStartedAction(2, 6, 'B'));
      const order: string[] = [];
      first.layer.revert.mockImplementation(() => void order.push('A'));
      second.layer.revert.mockImplementation(() => void order.push('B'));
      registry.bind(first.binding);
      registry.bind(second.binding);

      services.dispose();

      expect(order).toEqual(['B', 'A']);
    });

    test('given a revert that throws, when the services are disposed, then the other layers are still reverted and the error is reported', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const first = createBinding(createStartedAction(2, 6, 'A'));
      const second = createBinding(createStartedAction(2, 6, 'B'));
      registry.bind(first.binding);
      registry.bind(second.binding);
      const failure = new Error('revert failed');
      second.layer.revert.mockImplementation(() => {
        throw failure;
      });

      services.dispose();

      expect(first.layer.revert).toHaveBeenCalledTimes(1);
      expect(second.onError).toHaveBeenCalledWith(failure);
    });

    test('given disposed services, when the actions end afterwards, then no layer is reverted twice', () => {
      const services = createMockServices({position: 3});
      const action = createStartedAction(2, 6);
      const cleanupRemovers = spyOnRemovers(action.addRunCleanup);
      const {binding, layer} = createBinding(action);
      const remove = getTweenRegistry(services).bind(binding);

      services.dispose();
      void action.end();
      remove();

      expect(layer.revert).toHaveBeenCalledTimes(1);
      expect(cleanupRemovers[0]).toHaveBeenCalledTimes(1);
    });
  });

  test('given the module source, when its imports are read, then gsap is not among them and nothing is imported at run time', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/util/gsap/tween-registry.ts'),
      'utf8'
    );
    const imports = [...source.matchAll(/^(import .*|\} )from '(.+)';$/gm)];

    expect(imports.map(match => match[2]).sort()).toEqual([
      '@/engine-services.ts',
      '@/types.ts',
      '@action/types.ts',
      '@eventbus/types.ts',
    ]);
    // every import is a type import, so the module pulls in nothing at all
    expect(
      [...source.matchAll(/^import (?!type )/gm)].map(match => match[0])
    ).toEqual([]);
    expect(source).not.toMatch(/\bimport\(/);
  });
});
