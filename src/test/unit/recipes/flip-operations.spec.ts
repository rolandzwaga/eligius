import {Action} from '@action/index.ts';
import type {IResolvedOperation} from '@configuration/types.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {addClass, selectElement, toggleClass} from '@operation/index.ts';
import type {TOperation, TOperationData} from '@operation/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';
import {
  createFakeFlip,
  createStubJumpEngine,
  type IFakeFlip,
} from '@test/fixtures/gsap-factory.ts';
import type {Flip} from 'gsap/Flip';
import $ from 'jquery';
import {beforeEach, describe, expect, expectTypeOf, test} from 'vitest';
import {
  createFlipJumps,
  type IFlipJumps,
  type IFlipLike,
  type THostOperation,
} from '@/recipes/gsap/flip-jumps.ts';

/**
 * The operation pair of the Flip recipe, in lists run by a real `Action` next
 * to built-in operations. `src/test/integration/gsap-flip-jumps.spec.ts` runs
 * the pair in the timeline action of a real engine.
 */

type TMockServices = ReturnType<typeof createMockServices>;

describe('Flip recipe operations (captureFlipState, playFlip)', () => {
  let fake: IFakeFlip;
  let flip: IFlipJumps;
  let root: HTMLElement;
  let services: TMockServices;

  beforeEach(() => {
    fake = createFakeFlip();
    flip = createFlipJumps({Flip: fake});
    root = document.createElement('div');
    root.innerHTML =
      '<ul id="cards"><li data-flip-id="a"></li><li data-flip-id="b"></li><li class="plain"></li></ul>' +
      '<p data-flip-id="outside"></p>';
    services = createMockServices({engineRoot: $(root)});
  });

  function cards(): HTMLElement {
    return root.querySelector<HTMLElement>('#cards')!;
  }

  function flipped(): Element[] {
    return [...cards().querySelectorAll('[data-flip-id]')];
  }

  /** Runs a list and returns the operation data of its last operation */
  function run(
    ...list: Array<[instance: TOperation<any, any>, data?: TOperationData]>
  ): Promise<TOperationData> {
    const operations = list.map(
      ([instance, operationData = {}], index): IResolvedOperation => ({
        id: `operation-${index}`,
        systemName: instance.name,
        operationData,
        instance,
      })
    );
    return new Action(
      'list',
      operations,
      createMockEventbus() as any,
      services
    ).start();
  }

  test('given captureFlipState, toggleClass and playFlip in one list, when it runs, then Flip.from gets the captured state and the current targets, and flipState is gone', async () => {
    // given
    const {captureFlipState, playFlip} = flip.operations;
    const [first, second] = flipped();
    const replace: TOperation<any> = data => {
      const next = document.createElement('li');
      next.setAttribute('data-flip-id', 'b');
      second.replaceWith(next);
      return data;
    };

    // when
    const result = await run(
      [selectElement, {selector: '#cards'}],
      [captureFlipState],
      [toggleClass, {className: 'grid'}],
      [replace],
      [playFlip, {duration: 0.5, ease: 'power2.inOut'}]
    );

    // then: the picture was taken before the change, inside the selection
    expect(fake.getState).toHaveBeenCalledTimes(1);
    expect(fake.states[0].elements.map(entry => entry.element)).toEqual([
      first,
      second,
    ]);
    expect(fake.from).toHaveBeenCalledTimes(1);
    expect(fake.runs[0].state).toBe(fake.states[0]);
    expect(fake.runs[0].vars).toEqual({
      duration: 0.5,
      ease: 'power2.inOut',
      targets: flipped(),
    });
    expect(fake.runs[0].vars.targets).not.toContain(second);
    expect(cards().className).toBe('grid');
    expect(Object.keys(result)).toEqual(['selectedElement']);
  });

  test('given captureFlipState, then the state is stored under flipState and its own key is removed', async () => {
    const result = await run(
      [selectElement, {selector: '#cards'}],
      [flip.operations.captureFlipState, {selector: 'li'}]
    );

    expect(result.flipState).toBe(fake.states[0]);
    expect(fake.states[0].elements).toHaveLength(3);
    expect(result).not.toHaveProperty('selector');
  });

  test('given another element selected between the pair, when playFlip runs, then the captured selection and selector are queried again', async () => {
    const {captureFlipState, playFlip} = flip.operations;

    await run(
      [selectElement, {selector: '#cards'}],
      [captureFlipState, {selector: 'li'}],
      [selectElement, {selector: '.plain'}],
      [addClass, {className: 'big'}],
      [playFlip]
    );

    expect(fake.runs[0].vars).toEqual({
      targets: [...cards().querySelectorAll('li')],
    });
  });

  test('given a recipe with vars, when playFlip runs, then its own duration and ease win and undefined ones keep the vars', async () => {
    const {captureFlipState, playFlip} = createFlipJumps({
      Flip: fake,
      vars: {absolute: true, duration: 2, ease: 'none'},
    }).operations;

    await run(
      [selectElement, {selector: '#cards'}],
      [captureFlipState],
      [playFlip, {duration: 0.5}]
    );

    expect(fake.runs[0].vars).toEqual({
      absolute: true,
      duration: 0.5,
      ease: 'none',
      targets: flipped(),
    });
  });

  describe('nothing to flip', () => {
    test('given playFlip without a state, then it does nothing', async () => {
      const result = await run([
        flip.operations.playFlip,
        {duration: 1, ease: 'none', other: 1},
      ]);

      expect(fake.from).not.toHaveBeenCalled();
      expect(services.onDispose).not.toHaveBeenCalled();
      expect(result).toEqual({other: 1});
    });

    test('given no matching elements at the capture, then flipState is null and Flip is not called', async () => {
      const captured = await run(
        [selectElement, {selector: '#cards'}],
        [flip.operations.captureFlipState, {selector: '.missing'}]
      );
      expect(captured.flipState).toBeNull();

      await run([flip.operations.playFlip, captured]);
      expect(fake.getState).not.toHaveBeenCalled();
      expect(fake.from).not.toHaveBeenCalled();
    });

    test('given the elements are gone when playFlip runs, then Flip.from is not called', async () => {
      const empty: TOperation<any> = data => {
        cards().innerHTML = '';
        return data;
      };

      await run(
        [selectElement, {selector: '#cards'}],
        [flip.operations.captureFlipState],
        [empty],
        [flip.operations.playFlip]
      );

      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).not.toHaveBeenCalled();
    });
  });

  describe('misuse', () => {
    test('given no selectedElement, when captureFlipState runs, then it throws and names the operation', async () => {
      await expect(run([flip.operations.captureFlipState])).rejects.toThrow(
        /captureFlipState: .*selectedElement/
      );
    });

    test('given a flipState that captureFlipState did not make, when playFlip runs, then it throws and names the operation', async () => {
      await expect(
        run([flip.operations.playFlip, {flipState: {}}])
      ).rejects.toThrow(/playFlip: .*captureFlipState/);
      expect(fake.from).not.toHaveBeenCalled();
    });
  });

  describe('during a jump', () => {
    /** Runs the pair around a class change; returns the stored flipState */
    async function runPair(): Promise<unknown> {
      let stored: unknown;
      const read: TOperation<any> = data => {
        stored = data.flipState;
        return data;
      };
      await run(
        [selectElement, {selector: '#cards'}],
        [flip.operations.captureFlipState],
        [read],
        [toggleClass, {className: 'grid'}],
        [flip.operations.playFlip, {duration: 0.5}]
      );
      return stored;
    }

    test('given a jump in progress, when the list runs, then flipState is null and Flip.from is not called', async () => {
      // given: a navigation, which the recipe itself morphs
      const stub = createStubJumpEngine([root]);
      flip.connect(stub.engine);
      const jump = stub.start();
      expect(fake.getState).toHaveBeenCalledTimes(1);

      // when, then
      expect(await runPair()).toBeNull();
      expect(cards().className).toBe('grid');
      stub.end(jump);
      // the jump has ended, its flip has not started yet
      expect(await runPair()).toBeNull();
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).not.toHaveBeenCalled();

      // and only the flip of the jump runs
      stub.frame();
      expect(fake.from).toHaveBeenCalledTimes(1);

      // when the jump is over, the pair works again
      expect(await runPair()).toBe(fake.states[1]);
      expect(fake.from).toHaveBeenCalledTimes(2);
    });

    test('given a seek, which the default kinds do not morph, when the list runs before it ends, then flipState is null', async () => {
      const stub = createStubJumpEngine([root]);
      flip.connect(stub.engine);

      const jump = stub.start('seek');
      expect(await runPair()).toBeNull();
      stub.end(jump);

      expect(fake.getState).not.toHaveBeenCalled();
      expect(await runPair()).toBe(fake.states[0]);
    });

    test('given a seek that supersedes another, when the first one ends, then the jump is still in progress', async () => {
      const stub = createStubJumpEngine([root]);
      flip.connect(stub.engine);

      const first = stub.start('seek');
      const second = stub.start('seek');
      stub.end(first, false);
      expect(await runPair()).toBeNull();
      stub.end(second);
      expect(await runPair()).not.toBeNull();
    });

    test('given a jump that gave up, when the frame has dropped the picture, then the pair works again', async () => {
      const stub = createStubJumpEngine([root]);
      flip.connect(stub.engine);

      stub.end(stub.start(), false);
      expect(await runPair()).toBeNull();
      stub.frame();
      expect(await runPair()).toBe(fake.states[1]);
    });

    test('given a jump in progress, when the engine is disconnected, then the pair works again', async () => {
      const stub = createStubJumpEngine([root]);
      const disconnect = flip.connect(stub.engine);
      stub.start();

      disconnect();

      expect(await runPair()).not.toBeNull();
      expect(fake.from).toHaveBeenCalledTimes(1);
    });

    test('given two connected engines, when the other one jumps, then the pair still flips', async () => {
      const other = createStubJumpEngine([document.createElement('div')]);
      flip.connect(createStubJumpEngine([root]).engine);
      flip.connect(other.engine);

      other.start();

      expect(await runPair()).not.toBeNull();
      expect(fake.from).toHaveBeenCalledTimes(1);
    });
  });

  describe('release', () => {
    function flipOnce(): Promise<TOperationData> {
      return run(
        [selectElement, {selector: '#cards'}],
        [flip.operations.captureFlipState],
        [flip.operations.playFlip]
      );
    }

    test('given running flips, when the engine is destroyed, then they are finished and killed', async () => {
      await flipOnce();
      await flipOnce();
      expect(services.onDispose).toHaveBeenCalledTimes(1);

      services.dispose();

      for (const {animation} of fake.runs) {
        expect(animation.calls.slice(-2)).toEqual(['progress(1)', 'kill()']);
      }
    });

    test('given a running flip, when finish is called, then it is at its end and the destroyed engine leaves it alone', async () => {
      await flipOnce();

      flip.finish();
      services.dispose();

      expect(fake.runs[0].animation.calls).toEqual(['progress(1)', 'kill()']);
    });

    test('given a flip that has ended, when another one starts, then the ended one is released', async () => {
      await flipOnce();
      fake.runs[0].animation.progress(1);

      await flipOnce();
      services.dispose();

      expect(fake.runs[0].animation.killed).toBe(false);
      expect(fake.runs[1].animation.killed).toBe(true);
    });
  });

  test('given the operations, when registered with EligiusResourceImporter({operations}), then no override is needed', () => {
    const importer = new EligiusResourceImporter({operations: flip.operations});

    expect(importer.getOperationNames()).toEqual(
      expect.arrayContaining(['captureFlipState', 'playFlip'])
    );
    expect(importer.import('captureFlipState')).toEqual({
      captureFlipState: flip.operations.captureFlipState,
    });
    expect(importer.import('playFlip')).toEqual({
      playFlip: flip.operations.playFlip,
    });
  });

  test('given the types, then the operations fit TOperation and Flip still fits IFlipLike', () => {
    expectTypeOf<THostOperation>().toExtend<TOperation<any, any>>();
    expectTypeOf<typeof Flip>().toExtend<IFlipLike>();
  });
});
