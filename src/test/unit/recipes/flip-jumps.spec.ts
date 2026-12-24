import fs from 'node:fs';
import path from 'node:path';
import {
  createFakeFlip,
  createStubJumpEngine,
  type IFakeFlip,
} from '@test/fixtures/gsap-factory.ts';
import type {Flip} from 'gsap/Flip';
import {beforeEach, describe, expect, expectTypeOf, test} from 'vitest';
import {
  createFlipJumps,
  type IFlipAnimationLike,
  type IFlipLike,
  type IJumpEngineLike,
  type IJumpLike,
} from '@/recipes/gsap/flip-jumps.ts';
import type {IEligiusEngine, IJump} from '@/types.ts';

/**
 * The Flip recipe against a hand-made engine: the recipe only knows the
 * structural interfaces it declares itself, so that it runs as copied into a
 * host project. `src/test/integration/gsap-flip-jumps.spec.ts` runs it against
 * real engines.
 */

function createRoot(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}

describe('Flip recipe (createFlipJumps)', () => {
  let fake: IFakeFlip;

  beforeEach(() => {
    fake = createFakeFlip();
  });

  describe('types', () => {
    test('given IEligiusEngine, when passed to connect, then typecheck passes', () => {
      // `any` would fit everything, so make sure the real types were resolved
      expectTypeOf<IEligiusEngine>().not.toBeAny();
      expectTypeOf<typeof Flip>().not.toBeAny();

      expectTypeOf<IEligiusEngine>().toExtend<IJumpEngineLike>();
      // and the check has teeth: an engine without frames does not fit
      expectTypeOf<
        Omit<IEligiusEngine, 'onFrame'>
      >().not.toExtend<IJumpEngineLike>();
      expectTypeOf<IJump>().toExtend<IJumpLike>();
      expectTypeOf<IJumpLike['kind']>().toEqualTypeOf<IJump['kind']>();
      expectTypeOf(createFlipJumps({Flip: fake}).connect)
        .parameter(0)
        .toEqualTypeOf<IJumpEngineLike>();
    });

    test("given GSAP's Flip, when passed as the Flip option, then typecheck passes", () => {
      expectTypeOf<typeof Flip>().toExtend<IFlipLike>();
      expectTypeOf<gsap.core.Timeline>().toExtend<IFlipAnimationLike>();
      expectTypeOf(createFlipJumps).toBeCallableWith({
        Flip: undefined as unknown as typeof Flip,
        vars: {duration: 0.5, ease: 'power2.inOut', absolute: true},
        kinds: ['seek', 'navigate', 'switch'],
        selector: '.card',
      });
    });
  });

  test('given the recipe file, then it has no import statement and names no module', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/recipes/gsap/flip-jumps.ts'),
      'utf8'
    );
    // comments may show imports in examples; the code may not have any
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

    expect(code).not.toMatch(/\bimport\b/);
    expect(code).not.toMatch(/\brequire\s*\(/);
    expect(code).not.toMatch(/\bfrom\s+['"]/);
  });

  test('given an engine root of several elements, when a jump completes, then the matches of every root are captured and flipped in order', () => {
    // given: a plain array is enough for engineRoot
    const first = createRoot('<i data-flip-id="a"></i><b></b>');
    const second = createRoot('<i data-flip-id="b"></i>');
    const stub = createStubJumpEngine([first, second]);
    createFlipJumps({Flip: fake}).connect(stub.engine);

    // when
    const jump = stub.start();
    stub.end(jump);
    stub.frame();

    // then
    const expected = [first.firstElementChild, second.firstElementChild];
    expect(fake.getState.mock.calls[0][0]).toEqual(expected);
    expect(fake.runs[0].vars.targets).toEqual(expected);
    expect(stub.engine.requestFrame).toHaveBeenCalledTimes(1);
    expect(stub.frameHandlerCount()).toBe(0);
  });

  test('given vars with targets, when the flip starts, then the newly queried targets win and the vars object is not changed', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    const vars = Object.freeze({duration: 1, targets: '.stale'});
    createFlipJumps({Flip: fake, vars}).connect(stub.engine);

    stub.end(stub.start());
    stub.frame();

    expect(fake.runs[0].vars).toEqual({
      duration: 1,
      targets: [root.firstElementChild],
    });
    expect(vars).toEqual({duration: 1, targets: '.stale'});
  });

  test('given a jumpEnd of a jump that was not captured, then it is ignored', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake}).connect(stub.engine);

    // a seek is not in the default kinds
    stub.end(stub.start('seek'));
    stub.end({id: 99, kind: 'navigate'});

    expect(fake.getState).not.toHaveBeenCalled();
    expect(stub.frameHandlerCount()).toBe(0);
    expect(stub.engine.requestFrame).not.toHaveBeenCalled();
  });

  test('given the elements are gone when the flip frame runs, then Flip.from is not called and the capture is dropped', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake}).connect(stub.engine);

    const jump = stub.start();
    root.innerHTML = '';
    stub.end(jump);
    stub.frame();

    expect(fake.getState).toHaveBeenCalledTimes(1);
    expect(fake.from).not.toHaveBeenCalled();
    expect(stub.frameHandlerCount()).toBe(0);

    // the next jump starts afresh
    root.innerHTML = '<i data-flip-id="a"></i>';
    stub.end(stub.start());
    stub.frame();
    expect(fake.getState).toHaveBeenCalledTimes(2);
    expect(fake.from).toHaveBeenCalledTimes(1);
    expect(fake.runs[0].state).toBe(fake.states[1]);
  });

  test('given a jump that gives up and another that starts before a frame, when the second completes, then the first picture is used', () => {
    // a navigation superseded behind a slow end operation ends before the
    // navigation that superseded it starts
    const root = createRoot('<i data-flip-id="a" class="before"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake}).connect(stub.engine);

    const first = stub.start();
    root.firstElementChild!.className = 'half-way';
    stub.end(first, false);
    const second = stub.start();
    root.firstElementChild!.className = 'after';
    stub.end(second);
    stub.frame();

    expect(fake.getState).toHaveBeenCalledTimes(1);
    expect(fake.states[0].elements[0].className).toBe('before');
    expect(fake.from).toHaveBeenCalledTimes(1);
    expect(fake.runs[0].targets[0].className).toBe('after');
  });

  test('given a jump that gave up, when a frame was delivered before the next jump, then the next jump takes a new picture', () => {
    const root = createRoot('<i data-flip-id="a" class="before"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake}).connect(stub.engine);

    stub.end(stub.start(), false);
    expect(stub.frameHandlerCount()).toBe(1);
    stub.frame();
    expect(fake.from).not.toHaveBeenCalled();
    expect(stub.frameHandlerCount()).toBe(0);

    root.firstElementChild!.className = 'later';
    stub.end(stub.start());
    stub.frame();

    expect(fake.getState).toHaveBeenCalledTimes(2);
    expect(fake.runs[0].state).toBe(fake.states[1]);
    expect(fake.states[1].elements[0].className).toBe('later');
  });

  test('given a superseded jump that ends after its successor started, then its end is ignored', () => {
    // two seek() calls: jumpStart(1), jumpStart(2), jumpEnd(1, false),
    // jumpEnd(2, true)
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake, kinds: ['seek']}).connect(stub.engine);

    const first = stub.start('seek');
    const second = stub.start('seek');
    stub.end(first, false);
    expect(stub.frameHandlerCount()).toBe(0);
    stub.end(second);
    stub.frame();

    expect(fake.getState).toHaveBeenCalledTimes(1);
    expect(fake.from).toHaveBeenCalledTimes(1);
  });

  test('given a jump that starts while the flip frame is pending, then no flip starts before that jump has ended', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake}).connect(stub.engine);

    stub.end(stub.start());
    const second = stub.start();
    // an engine holds its frames during a jump; the recipe does not rely on it
    stub.frame();
    expect(fake.from).not.toHaveBeenCalled();

    stub.end(second);
    stub.frame();
    expect(fake.getState).toHaveBeenCalledTimes(1);
    expect(fake.from).toHaveBeenCalledTimes(1);
    expect(stub.frameHandlerCount()).toBe(0);
  });

  test('given Flip.from throws, when the flip frame runs, then the recipe is left clean and the next jump flips', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake}).connect(stub.engine);
    fake.from.mockImplementationOnce(() => {
      throw new Error('boom');
    });

    stub.end(stub.start());
    expect(() => stub.frame()).toThrow('boom');
    expect(stub.frameHandlerCount()).toBe(0);

    stub.end(stub.start());
    stub.frame();
    expect(fake.getState).toHaveBeenCalledTimes(2);
    expect(fake.runs).toHaveLength(1);
  });

  test('given Flip.getState throws at a jumpStart, then nothing is held and the next jump flips', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    createFlipJumps({Flip: fake}).connect(stub.engine);
    fake.getState.mockImplementationOnce(() => {
      throw new Error('boom');
    });

    expect(() => stub.start()).toThrow('boom');
    stub.end(stub.last()!);
    expect(stub.frameHandlerCount()).toBe(0);

    stub.end(stub.start());
    stub.frame();
    expect(fake.runs).toHaveLength(1);
  });

  test('given one engine connected twice, when a jump completes, then one flip runs and both calls return the same disconnect', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    const flip = createFlipJumps({Flip: fake});

    const disconnect = flip.connect(stub.engine);
    const again = flip.connect(stub.engine);
    stub.end(stub.start());
    stub.frame();

    expect(again).toBe(disconnect);
    expect(stub.listenerCount()).toBe(3);
    expect(fake.from).toHaveBeenCalledTimes(1);

    disconnect();
    expect(stub.listenerCount()).toBe(0);
    // connecting again after a disconnect works
    const reconnect = flip.connect(stub.engine);
    expect(reconnect).not.toBe(disconnect);
    stub.end(stub.start());
    stub.frame();
    expect(fake.from).toHaveBeenCalledTimes(2);
  });

  test('given one recipe connected to two engines, when one is disconnected, then the other still flips', () => {
    const firstRoot = createRoot('<i data-flip-id="a"></i>');
    const secondRoot = createRoot('<i data-flip-id="b"></i>');
    const first = createStubJumpEngine([firstRoot]);
    const second = createStubJumpEngine([secondRoot]);
    const flip = createFlipJumps({Flip: fake});
    const disconnectFirst = flip.connect(first.engine);
    flip.connect(second.engine);

    first.end(first.start());
    first.frame();
    const firstFlip = fake.runs[0].animation;
    second.end(second.start());
    second.frame();
    disconnectFirst();

    // only the flip of the disconnected engine is finished
    expect(firstFlip.calls).toEqual(['progress(1)', 'kill()']);
    expect(fake.runs[1].animation.calls).toEqual([]);
    expect(fake.runs[1].vars.targets).toEqual([secondRoot.firstElementChild]);
    expect(first.listenerCount()).toBe(0);
    expect(second.listenerCount()).toBe(3);
  });

  describe('finish', () => {
    test('given flips of two engines, when finish is called, then both are at their end and later jumps still flip', () => {
      const first = createStubJumpEngine([
        createRoot('<i data-flip-id="a"></i>'),
      ]);
      const second = createStubJumpEngine([
        createRoot('<i data-flip-id="b"></i>'),
      ]);
      const flip = createFlipJumps({Flip: fake});
      for (const stub of [first, second]) {
        flip.connect(stub.engine);
        stub.end(stub.start());
        stub.frame();
      }

      flip.finish();
      flip.finish();

      for (const {animation} of fake.runs) {
        expect(animation.calls).toEqual(['progress(1)', 'kill()']);
      }
      first.end(first.start());
      first.frame();
      expect(fake.runs).toHaveLength(3);
      expect(fake.runs[2].animation.calls).toEqual([]);
    });

    test('given a picture that waits for its frame, when finish is called, then the flip still starts', () => {
      const stub = createStubJumpEngine([
        createRoot('<i data-flip-id="a"></i>'),
      ]);
      const flip = createFlipJumps({Flip: fake});
      flip.connect(stub.engine);
      stub.end(stub.start());

      flip.finish();
      stub.frame();

      expect(fake.runs).toHaveLength(1);
      expect(fake.runs[0].animation.calls).toEqual([]);
    });
  });

  test('given an engine that is destroyed, then its listeners are removed and it can be connected again', () => {
    const root = createRoot('<i data-flip-id="a"></i>');
    const stub = createStubJumpEngine([root]);
    const flip = createFlipJumps({Flip: fake});
    flip.connect(stub.engine);
    stub.end(stub.start());

    stub.destroy();

    expect(stub.listenerCount()).toBe(0);
    expect(stub.frameHandlerCount()).toBe(0);
    flip.connect(stub.engine);
    expect(stub.listenerCount()).toBe(3);
  });
});
