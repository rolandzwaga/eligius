import type {ITimelineAction} from '@action/types.ts';
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  createRecordingTweenLayer,
  type IRecordingTweenLayer,
} from '@test/fixtures/gsap-factory.ts';
import {
  getTweenRegistry,
  type ITweenBinding,
  type ITweenClaim,
} from '@util/gsap/tween-registry.ts';
import {describe, expect, test, vi} from 'vitest';

/**
 * A started action on the default timeline of `createMockServices`.
 */
function createStartedAction(start: number, end: number, name: string) {
  const action = createMockTimelineAction({start, end}, name, 'timeline');
  void action.start();
  return action;
}

function claim(
  element: Element,
  properties: string[] | 'all',
  subtree = false
): ITweenClaim {
  return {
    element,
    subtree,
    properties: properties === 'all' ? 'all' : new Set(properties),
  };
}

/**
 * A binding for the current run of `action` that builds a new recording layer
 * every time, because a binding that waited is built again.
 *
 * @param log - Receives `build <name>` and `revert <name>`, in call order
 */
function createBinding(
  action: ITimelineAction,
  claims: ITweenClaim[],
  log: string[] = []
) {
  const layers: IRecordingTweenLayer[] = [];
  const build = vi.fn(() => {
    const layer = createRecordingTweenLayer();
    const revert = layer.revert.getMockImplementation()!;
    layer.revert.mockImplementation(() => {
      log.push(`revert ${action.name}`);
      revert();
    });
    layers.push(layer);
    log.push(`build ${action.name}`);
    return layer;
  });
  const onError = vi.fn<(error: Error) => void>();
  const binding: ITweenBinding = {
    operationName: 'tween',
    action,
    runId: action.runId,
    claims,
    build,
    onError,
  };
  return {
    binding,
    layers,
    build,
    onError,
    /** Whether the binding has a layer that was not reverted */
    get built() {
      const last = layers.at(-1);
      return last !== undefined && !last.reverted;
    },
  };
}

type TEntry = ReturnType<typeof createBinding>;

function builtNames(entries: TEntry[]): string[] {
  return entries
    .filter(entry => entry.built)
    .map(entry => entry.binding.action.name)
    .sort();
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) {
    return [items];
  }
  return items.flatMap((item, index) =>
    permutations(items.filter((_, other) => other !== index)).map(rest => [
      item,
      ...rest,
    ])
  );
}

describe('tween registry: one writer per property', () => {
  describe('two actions on one property of one element', () => {
    test("given A [0,5] and B [3,8] claim 'opacity' of one element, when playback binds A then B, then only A is built and the pair is reported once", () => {
      const services = createMockServices({position: 0});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, ['opacity']),
      ]);
      registry.bind(a.binding);
      services.emitFrame({position: 3, positionDelta: 3});
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);

      registry.bind(b.binding);
      services.emitFrame({position: 4, positionDelta: 1});

      expect(a.built).toBe(true);
      expect(a.build).toHaveBeenCalledTimes(1);
      expect(a.layers[0].times).toEqual([0, 3, 4]);
      expect(b.build).not.toHaveBeenCalled();
      expect(registry.bindingCount).toBe(2);
      expect(a.onError).not.toHaveBeenCalled();
      expect(b.onError).toHaveBeenCalledTimes(1);
    });

    test('given a conflict, when it is reported, then the message names the operation, both actions, the property group and the two fixes', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'FadeIn'), [
        claim(element, ['opacity', 'transform']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'FadeOut'), [
        claim(element, ['visibility', 'opacity']),
      ]);
      registry.bind(a.binding);

      registry.bind(b.binding);

      const reported = b.onError.mock.calls[0][0];
      expect(reported).toBeInstanceOf(Error);
      expect(reported.message).toContain("'FadeIn'");
      expect(reported.message).toContain("'FadeOut'");
      expect(reported.message).toContain("'opacity'");
      expect(reported.message).not.toContain("'transform'");
      expect(reported.message).not.toContain("'visibility'");
      expect(reported.message).toContain('the same element');
      expect(reported.message).toContain('keyframes');
      expect(reported.message).toMatch(/^tween: /);
      expect(reported.message).not.toContain('choreography');
      expect(reported.message).toContain('wrapper element');
    });

    test('given the same actions, when a seek binds B before A, then B is reverted, A is built, and the built set equals the playback case', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const log: string[] = [];
      const a = createBinding(
        createStartedAction(0, 5, 'A'),
        [claim(element, ['opacity'])],
        log
      );
      const b = createBinding(
        createStartedAction(3, 8, 'B'),
        [claim(element, ['opacity'])],
        log
      );

      registry.bind(b.binding);
      registry.bind(a.binding);
      services.emitFrame({position: 4, cause: 'seek'});

      // never built at the same time: B is reverted before A is built
      expect(log).toEqual(['build B', 'revert B', 'build A']);
      expect(builtNames([a, b])).toEqual(['A']);
      expect(a.layers[0].times).toEqual([4, 4]);
      expect(b.layers[0].times).toEqual([1]);
      expect(a.onError).not.toHaveBeenCalled();
      expect(b.onError).toHaveBeenCalledTimes(1);
      expect(registry.bindingCount).toBe(2);
    });

    test('given A ends, when its cleanup runs, then B is built and rendered at the current position', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionA = createStartedAction(0, 5, 'A');
      const a = createBinding(actionA, [claim(element, ['opacity'])]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);
      registry.bind(a.binding);
      registry.bind(b.binding);
      services.emitFrame({position: 5.25, positionDelta: 2.25});

      void actionA.end();

      expect(a.layers[0].reverted).toBe(true);
      expect(b.build).toHaveBeenCalledTimes(1);
      expect(b.layers[0].times).toEqual([2.25]);
      expect(registry.bindingCount).toBe(1);

      services.emitFrame({position: 6, positionDelta: 0.75});

      expect(b.layers[0].times).toEqual([2.25, 3]);
      expect(a.layers[0].times).toEqual([3, 5]);
      // the pair was reported when it was found, and not again
      expect(b.onError).toHaveBeenCalledTimes(1);
      expect(a.onError).not.toHaveBeenCalled();
    });

    test('given a waiting binding, when frames are delivered, then only the built layer is rendered', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);
      registry.bind(b.binding);
      registry.bind(a.binding);

      services.emitFrame({position: 4, positionDelta: 1});
      services.emitFrame({position: 4, cause: 'pause', playing: false});

      expect(a.layers[0].times).toEqual([3, 4, 4]);
      expect(b.layers).toHaveLength(1);
      expect(b.layers[0].times).toEqual([0]);
    });

    test('given a waiting binding whose action ends, when its cleanup runs, then it is dropped without ever being built', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionA = createStartedAction(0, 5, 'A');
      const actionB = createStartedAction(3, 8, 'B');
      const a = createBinding(actionA, [claim(element, ['opacity'])]);
      const b = createBinding(actionB, [claim(element, ['opacity'])]);
      registry.bind(a.binding);
      registry.bind(b.binding);

      expect(actionB.addRunCleanup).toHaveBeenCalledTimes(1);

      void actionB.end();

      expect(registry.bindingCount).toBe(1);
      expect(a.built).toBe(true);
      expect(a.build).toHaveBeenCalledTimes(1);

      void actionA.end();
      services.emitFrame({position: 6, positionDelta: 3});

      expect(b.build).not.toHaveBeenCalled();
      expect(registry.bindingCount).toBe(0);
    });

    test('given the remover of a waiting binding, when called twice, then nothing is built or reverted and its run cleanup is removed', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionB = createStartedAction(3, 8, 'B');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, ['opacity']),
      ]);
      const b = createBinding(actionB, [claim(element, ['opacity'])]);
      registry.bind(a.binding);
      const removeB = registry.bind(b.binding);

      removeB();
      removeB();
      void actionB.end();

      expect(b.build).not.toHaveBeenCalled();
      expect(a.built).toBe(true);
      expect(a.build).toHaveBeenCalledTimes(1);
      expect(registry.bindingCount).toBe(1);
    });

    test('given a binding that waited and was built, when a tween of an earlier action is bound, then it waits again without a second report', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const log: string[] = [];
      const claims = () => [claim(element, ['opacity'])];
      const a = createBinding(createStartedAction(0, 5, 'A'), claims(), log);
      const b = createBinding(createStartedAction(3, 8, 'B'), claims(), log);
      const c = createBinding(createStartedAction(2, 6, 'C'), claims(), log);
      const removeA = registry.bind(a.binding);
      registry.bind(b.binding);

      removeA();
      registry.bind(c.binding);

      expect(log).toEqual([
        'build A',
        'revert A',
        'build B',
        'revert B',
        'build C',
      ]);
      expect(b.onError).toHaveBeenCalledTimes(2);
      expect(b.onError.mock.calls[0][0].message).toContain("'A'");
      expect(b.onError.mock.calls[1][0].message).toContain("'C'");
      expect(c.onError).not.toHaveBeenCalled();
    });
  });

  describe('what counts as a conflict', () => {
    test("given claims on 'opacity' and 'transform' of one element, when both are bound, then both are built", () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['transform']),
      ]);

      registry.bind(a.binding);
      registry.bind(b.binding);

      expect(builtNames([a, b])).toEqual(['A', 'B']);
      expect(a.onError).not.toHaveBeenCalled();
      expect(b.onError).not.toHaveBeenCalled();
    });

    test('given the same property of two elements, when both are bound, then both are built', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const parent = document.createElement('div');
      const child = parent.appendChild(document.createElement('span'));
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(parent, ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(child, ['opacity']),
      ]);

      registry.bind(a.binding);
      registry.bind(b.binding);

      expect(builtNames([a, b])).toEqual(['A', 'B']);
      expect(b.onError).not.toHaveBeenCalled();
    });

    test('given a subtree claim on a parent and a tween on its child, when both are bound, then they conflict', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const parent = document.createElement('div');
      const child = parent
        .appendChild(document.createElement('p'))
        .appendChild(document.createElement('span'));
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(parent, 'all', true),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(child, ['opacity']),
      ]);

      registry.bind(b.binding);
      registry.bind(a.binding);

      expect(builtNames([a, b])).toEqual(['A']);
      expect(b.onError).toHaveBeenCalledTimes(1);
      expect(b.onError.mock.calls[0][0].message).toContain("'opacity'");
      expect(b.onError.mock.calls[0][0].message).toContain('inside the other');
    });

    test('given a subtree claim on a child and a tween on its parent, when both are bound, then both are built', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const parent = document.createElement('div');
      const child = parent.appendChild(document.createElement('span'));
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(child, 'all', true),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(parent, ['opacity']),
      ]);

      registry.bind(a.binding);
      registry.bind(b.binding);

      expect(builtNames([a, b])).toEqual(['A', 'B']);
    });

    test.each([
      [
        'runChoreography',
        'runChoreography',
        "runChoreography: the choreographies of actions 'A' and 'B' both write every property of the same element. The choreography of 'A' goes first",
      ],
      [
        'runChoreography',
        'tween',
        "tween: the choreography of action 'A' and the tween of action 'B' both write every property of the same element. The choreography of 'A' goes first",
      ],
      [
        'tween',
        'runChoreography',
        "runChoreography: the tween of action 'A' and the choreography of action 'B' both write every property of the same element. The tween of 'A' goes first",
      ],
    ] as const)(
      'given a %s that goes before a %s, when the conflict is reported, then the message names the operation that waits and what each action shows',
      (winner, loser, message) => {
        const services = createMockServices({position: 3});
        const registry = getTweenRegistry(services);
        const element = document.createElement('div');
        const a = createBinding(createStartedAction(0, 5, 'A'), [
          claim(element, 'all', true),
        ]);
        const b = createBinding(createStartedAction(3, 8, 'B'), [
          claim(element, 'all', true),
        ]);

        registry.bind({...a.binding, operationName: winner});
        registry.bind({...b.binding, operationName: loser});

        const reported = b.onError.mock.calls[0][0].message;
        expect(reported.startsWith(message)).toBe(true);
        expect(reported).toContain('inside the choreography');
      }
    );

    test('given a tween and a choreography of one action, when the conflict is reported, then the message names both', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const action = createStartedAction(2, 8, 'Twice');
      const first = createBinding(action, [claim(element, ['opacity'])]);
      const second = createBinding(action, [claim(element, 'all', true)]);

      registry.bind(first.binding);
      registry.bind({...second.binding, operationName: 'runChoreography'});

      expect(second.onError.mock.calls[0][0].message).toMatch(
        /^runChoreography: the tween and the choreography of action 'Twice' both write 'opacity' of the same element/
      );
    });

    test("given two 'all' claims on one element, when both are bound, then they conflict over every property", () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, 'all'),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, 'all'),
      ]);

      registry.bind(a.binding);
      registry.bind(b.binding);

      expect(builtNames([a, b])).toEqual(['A']);
      expect(b.onError.mock.calls[0][0].message).toContain('every property');
    });

    test('given a claim without properties, when bound next to a claim on all properties, then both are built', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, 'all'),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, []),
      ]);

      registry.bind(a.binding);
      registry.bind(b.binding);

      expect(builtNames([a, b])).toEqual(['A', 'B']);
    });

    test('given several claims per binding, when one pair meets, then the bindings conflict', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const [first, second, third] = [1, 2, 3].map(() =>
        document.createElement('div')
      );
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(first, ['opacity']),
        claim(second, ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(third, ['opacity']),
        claim(second, ['transform', 'opacity']),
      ]);

      registry.bind(a.binding);
      registry.bind(b.binding);

      expect(builtNames([a, b])).toEqual(['A']);
      expect(b.onError).toHaveBeenCalledTimes(1);
    });
  });

  describe('priority', () => {
    test.each([
      ['Alpha first', ['Alpha', 'Beta']],
      ['Beta first', ['Beta', 'Alpha']],
    ])(
      'given equal start positions, when bound %s, then the action whose name sorts first is built',
      (_label, order) => {
        const services = createMockServices({position: 3});
        const registry = getTweenRegistry(services);
        const element = document.createElement('div');
        const entries = new Map(
          ['Alpha', 'Beta'].map(name => [
            name,
            createBinding(createStartedAction(2, 8, name), [
              claim(element, ['opacity']),
            ]),
          ])
        );

        for (const name of order) {
          registry.bind(entries.get(name)!.binding);
        }

        expect(builtNames([...entries.values()])).toEqual(['Alpha']);
        expect(entries.get('Beta')!.onError).toHaveBeenCalledTimes(1);
        expect(entries.get('Alpha')!.onError).not.toHaveBeenCalled();
      }
    );

    test.each([
      ['the lower id first', ['id-1', 'id-2']],
      ['the higher id first', ['id-2', 'id-1']],
    ])(
      'given equal start positions and names, when bound %s, then the action whose id sorts first is built',
      (_label, order) => {
        const services = createMockServices({position: 3});
        const registry = getTweenRegistry(services);
        const element = document.createElement('div');
        const entries = new Map(
          ['id-1', 'id-2'].map(id => {
            const action = createStartedAction(2, 8, 'Same');
            action.id = id;
            return [id, createBinding(action, [claim(element, ['opacity'])])];
          })
        );

        for (const id of order) {
          registry.bind(entries.get(id)!.binding);
        }

        expect(entries.get('id-1')!.built).toBe(true);
        expect(entries.get('id-2')!.built).toBe(false);
      }
    );

    test('given two tweens of one action on the same property, when bound, then the first one is built and the second is reported', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const action = createStartedAction(2, 8, 'Twice');
      const first = createBinding(action, [claim(element, ['opacity'])]);
      const second = createBinding(action, [claim(element, ['opacity'])]);

      registry.bind(first.binding);
      registry.bind(second.binding);

      expect(first.built).toBe(true);
      expect(second.build).not.toHaveBeenCalled();
      expect(first.onError).not.toHaveBeenCalled();
      expect(second.onError).toHaveBeenCalledTimes(1);
      expect(second.onError.mock.calls[0][0].message).toContain("'Twice'");

      void action.end();

      expect(second.build).not.toHaveBeenCalled();
      expect(registry.bindingCount).toBe(0);
    });

    test('given a start position that is lower, when the name sorts last, then the start position decides', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const early = createBinding(createStartedAction(1, 8, 'Zulu'), [
        claim(element, ['opacity']),
      ]);
      const late = createBinding(createStartedAction(2, 8, 'Alpha'), [
        claim(element, ['opacity']),
      ]);

      registry.bind(late.binding);
      registry.bind(early.binding);

      expect(builtNames([early, late])).toEqual(['Zulu']);
    });
  });

  describe('bind order', () => {
    /**
     * A [0,9] and C [4,9] each conflict with B [2,9], but not with each other.
     * D [6,9] conflicts with C.
     */
    function createChain(log: string[] = []) {
      const [ab, bc, cd] = [1, 2, 3].map(() => document.createElement('div'));
      const a = createBinding(
        createStartedAction(0, 9, 'A'),
        [claim(ab, ['opacity'])],
        log
      );
      const b = createBinding(
        createStartedAction(2, 9, 'B'),
        [claim(ab, ['opacity']), claim(bc, ['transform'])],
        log
      );
      const c = createBinding(
        createStartedAction(4, 9, 'C'),
        [claim(bc, ['transform']), claim(cd, 'all')],
        log
      );
      const d = createBinding(
        createStartedAction(6, 9, 'D'),
        [claim(cd, ['color'])],
        log
      );
      return [a, b, c, d];
    }

    test('given four actions with chained conflicts, when bound in every order, then the built set is the same', () => {
      for (const order of permutations([0, 1, 2, 3])) {
        const services = createMockServices({position: 7});
        const registry = getTweenRegistry(services);
        const entries = createChain();

        for (const index of order) {
          registry.bind(entries[index].binding);
        }

        // A wins from B, so C is free to win from D
        expect(builtNames(entries), `bind order ${order.join()}`).toEqual([
          'A',
          'C',
        ]);
        expect(registry.bindingCount).toBe(4);
      }
    });

    test('given the chain in every bind order, when the first action ends, then the built set is the same', () => {
      for (const order of permutations([0, 1, 2, 3])) {
        const services = createMockServices({position: 7});
        const registry = getTweenRegistry(services);
        const entries = createChain();
        for (const index of order) {
          registry.bind(entries[index].binding);
        }

        void entries[0].binding.action.end();

        // B takes over from C, which frees D
        expect(builtNames(entries), `bind order ${order.join()}`).toEqual([
          'B',
          'D',
        ]);
        // each pair was reported once, to the one with the lower priority
        expect(entries.map(entry => entry.onError.mock.calls.length)).toEqual([
          0, 1, 1, 1,
        ]);
      }
    });

    test('given the chain, when the first action ends, then the layers that give way are reverted before any is built and each is rendered at the current position', () => {
      const services = createMockServices({position: 7});
      const registry = getTweenRegistry(services);
      const log: string[] = [];
      const entries = createChain(log);
      for (const entry of entries) {
        registry.bind(entry.binding);
      }
      log.length = 0;

      void entries[0].binding.action.end();

      expect(log).toEqual(['revert A', 'revert C', 'build B', 'build D']);
      expect(entries[1].layers.at(-1)!.times).toEqual([5]);
      expect(entries[3].layers.at(-1)!.times).toEqual([1]);
    });
  });

  describe('bindings without a conflict', () => {
    test('given bindings on different elements, when one is removed, then no other layer is reverted or rebuilt', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const actionA = createStartedAction(0, 5, 'A');
      const a = createBinding(actionA, [
        claim(document.createElement('div'), ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(document.createElement('div'), ['opacity']),
      ]);
      const c = createBinding(createStartedAction(1, 8, 'C'), [
        claim(document.createElement('div'), 'all', true),
      ]);
      registry.bind(a.binding);
      registry.bind(b.binding);
      registry.bind(c.binding);

      void actionA.end();

      for (const entry of [b, c]) {
        expect(entry.build).toHaveBeenCalledTimes(1);
        expect(entry.layers[0].revert).not.toHaveBeenCalled();
        expect(entry.layers[0].render).toHaveBeenCalledTimes(1);
        expect(entry.onError).not.toHaveBeenCalled();
      }
    });

    test('given a hand-over between two conflicting bindings, when it happens, then a third binding on another property is left alone', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionA = createStartedAction(0, 5, 'A');
      const a = createBinding(actionA, [claim(element, ['opacity'])]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);
      const other = createBinding(createStartedAction(1, 8, 'Other'), [
        claim(element, ['transform']),
      ]);
      registry.bind(other.binding);
      registry.bind(b.binding);
      registry.bind(a.binding);

      void actionA.end();

      expect(b.built).toBe(true);
      expect(other.build).toHaveBeenCalledTimes(1);
      expect(other.layers[0].revert).not.toHaveBeenCalled();
      expect(other.layers[0].render).toHaveBeenCalledTimes(1);
    });
  });

  describe('failures', () => {
    test('given the winning binding fails to build, when bound, then the binding that gave way is built again', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);
      const failure = new Error('no such target');
      a.build.mockImplementation(() => {
        throw failure;
      });
      registry.bind(b.binding);

      registry.bind(a.binding);

      expect(a.onError).toHaveBeenCalledTimes(1);
      expect(a.onError).toHaveBeenCalledWith(failure);
      expect(b.build).toHaveBeenCalledTimes(2);
      expect(b.layers[0].reverted).toBe(true);
      expect(b.built).toBe(true);
      expect(b.layers[1].times).toEqual([1]);
      expect(registry.bindingCount).toBe(1);
    });

    test('given the built layer fails in a frame, when the frame is over, then the waiting binding is built', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);
      registry.bind(a.binding);
      registry.bind(b.binding);
      a.layers[0].render.mockImplementation(() => {
        throw new Error('render failed');
      });

      expect(() =>
        services.emitFrame({position: 4, positionDelta: 1})
      ).not.toThrow();
      services.emitFrame({position: 4.5, positionDelta: 0.5});

      expect(a.layers[0].reverted).toBe(true);
      expect(a.onError).toHaveBeenCalledTimes(1);
      expect(b.built).toBe(true);
      expect(b.layers[0].times.at(-1)).toBe(1.5);
      expect(registry.bindingCount).toBe(1);
    });

    test('given a waiting binding that fails to build, when its turn comes, then it is dropped and reported', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionA = createStartedAction(0, 5, 'A');
      const actionB = createStartedAction(3, 8, 'B');
      const a = createBinding(actionA, [claim(element, ['opacity'])]);
      const b = createBinding(actionB, [claim(element, ['opacity'])]);
      const c = createBinding(createStartedAction(4, 8, 'C'), [
        claim(element, ['opacity']),
      ]);
      const failure = new Error('no such target');
      b.build.mockImplementation(() => {
        throw failure;
      });
      registry.bind(a.binding);
      registry.bind(b.binding);
      registry.bind(c.binding);

      void actionA.end();

      expect(b.onError).toHaveBeenLastCalledWith(failure);
      expect(c.built).toBe(true);
      expect(registry.bindingCount).toBe(1);

      void actionB.end();

      expect(b.build).toHaveBeenCalledTimes(1);
      expect(c.layers[0].revert).not.toHaveBeenCalled();
    });

    test('given a position that cannot be read, when the turn of a waiting binding comes, then it is dropped and reported without throwing into the ending action', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionA = createStartedAction(0, 5, 'A');
      const a = createBinding(actionA, [claim(element, ['opacity'])]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);
      registry.bind(a.binding);
      registry.bind(b.binding);
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failure = new Error('the engine is not available');
      services.getPosition.mockImplementation(() => {
        throw failure;
      });

      void actionA.end();

      expect(log).not.toHaveBeenCalled();
      expect(a.layers[0].revert).toHaveBeenCalledTimes(1);
      expect(b.build).not.toHaveBeenCalled();
      expect(b.onError).toHaveBeenLastCalledWith(failure);
      expect(registry.bindingCount).toBe(0);
    });

    test('given a layer whose revert throws while it gives way, when a tween of an earlier action is bound, then the error is reported and the earlier tween is built', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const a = createBinding(createStartedAction(0, 5, 'A'), [
        claim(element, ['opacity']),
      ]);
      const b = createBinding(createStartedAction(3, 8, 'B'), [
        claim(element, ['opacity']),
      ]);
      registry.bind(b.binding);
      const failure = new Error('revert failed');
      b.layers[0].revert.mockImplementation(() => {
        throw failure;
      });

      expect(() => registry.bind(a.binding)).not.toThrow();

      expect(a.built).toBe(true);
      expect(b.onError).toHaveBeenCalledWith(failure);
      expect(b.build).toHaveBeenCalledTimes(1);
    });

    test('given a build that ends the action of the binding that waits for it, when bound, then that binding is dropped and never built', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionA = createStartedAction(0, 5, 'A');
      const actionB = createStartedAction(3, 8, 'B');
      const a = createBinding(actionA, [claim(element, ['opacity'])]);
      const b = createBinding(actionB, [claim(element, ['opacity'])]);
      const build = a.build.getMockImplementation()!;
      a.build.mockImplementation(() => {
        void actionB.end();
        return build();
      });
      registry.bind(b.binding);

      registry.bind(a.binding);
      void actionA.end();

      expect(b.build).toHaveBeenCalledTimes(1);
      expect(b.layers[0].revert).toHaveBeenCalledTimes(1);
      expect(a.layers[0].revert).toHaveBeenCalledTimes(1);
      expect(registry.bindingCount).toBe(0);
    });
  });

  describe('dispose', () => {
    test('given a built and a waiting binding, when the services are disposed, then the built layer is reverted and the waiting binding is never built', () => {
      const services = createMockServices({position: 3});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const actionA = createStartedAction(0, 5, 'A');
      const actionB = createStartedAction(3, 8, 'B');
      const a = createBinding(actionA, [claim(element, ['opacity'])]);
      const b = createBinding(actionB, [claim(element, ['opacity'])]);
      registry.bind(a.binding);
      registry.bind(b.binding);

      services.dispose();
      void actionA.end();
      void actionB.end();

      expect(a.layers[0].revert).toHaveBeenCalledTimes(1);
      expect(b.build).not.toHaveBeenCalled();
      expect(registry.bindingCount).toBe(0);
    });

    test('given a layer that was built again after a later bound layer, when the services are disposed, then the last built is reverted first', () => {
      const services = createMockServices({position: 4});
      const registry = getTweenRegistry(services);
      const element = document.createElement('div');
      const log: string[] = [];
      const a = createBinding(
        createStartedAction(0, 5, 'A'),
        [claim(element, ['opacity'])],
        log
      );
      const b = createBinding(
        createStartedAction(3, 8, 'B'),
        [claim(element, ['opacity'])],
        log
      );
      const other = createBinding(
        createStartedAction(1, 8, 'Other'),
        [claim(element, ['transform'])],
        log
      );
      registry.bind(b.binding);
      const removeA = registry.bind(a.binding);
      registry.bind(other.binding);
      removeA();
      log.length = 0;

      services.dispose();

      expect(log).toEqual(['revert B', 'revert Other']);
    });
  });
});
