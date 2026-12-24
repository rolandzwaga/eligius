import {createStubJumpEngine} from '@test/fixtures/gsap-factory.ts';
import {gsap} from 'gsap';
import {Flip} from 'gsap/Flip';
import {afterEach, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {createFlipJumps} from '@/recipes/gsap/flip-jumps.ts';

/**
 * What the Flip recipe leaves behind in the inline styles, with GSAP's real
 * Flip. Flip needs layout to look right, but not to write and restore styles:
 * a fixed box per element is enough here. The browser checklist
 * (`specs/010-gsap-integration/browser-checklist.md`) covers the rest.
 */
describe('Flip recipe and inline styles', () => {
  let root: HTMLElement;
  /** The timelines `Flip.from` returned */
  let flips: gsap.core.Timeline[];
  /** The `getState` calls, with the inline `translate` at the call */
  let measured: Array<{targets: Element[]; translates: string[]}>;
  /** Flip as the recipe gets it, with a duration and without the ticker */
  const recordingFlip = {
    getState(targets: Element[]) {
      measured.push({
        targets,
        translates: targets.map(
          target => (target as HTMLElement).style.translate
        ),
      });
      return Flip.getState(targets);
    },
    killFlipsOf: (targets: Element[]) => Flip.killFlipsOf(targets),
    from(state: object, vars?: Record<string, unknown>) {
      const flip = Flip.from(state as Flip.FlipState, vars);
      flips.push(flip);
      return flip;
    },
  };

  beforeAll(() => {
    gsap.registerPlugin(Flip);
  });

  beforeEach(() => {
    // Until its first tick GSAP postpones the first write of a tween. Whether
    // that tick has come when a test runs depends on the speed of the machine.
    gsap.ticker.tick();
    flips = [];
    measured = [];
    root = document.createElement('div');
    document.body.append(root);
  });

  afterEach(() => {
    root.remove();
    const left = gsap.globalTimeline.getChildren();
    // so that the next tests do not fail with this one
    left.forEach(animation => animation.kill());
    if (left.length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  /** Adds an element that Flip sees as visible, or as hidden */
  function addElement(style: string, isVisible = true): HTMLElement {
    const element = document.createElement('div');
    element.setAttribute('data-flip-id', 'card');
    element.setAttribute('style', style);
    if (isVisible) {
      element.getBoundingClientRect = () => new DOMRect(10, 10, 60, 40);
    }
    root.append(element);
    return element;
  }

  function connect(vars: Record<string, unknown> = {}) {
    const stub = createStubJumpEngine([root]);
    const flip = createFlipJumps({
      Flip: recordingFlip,
      vars: {duration: 1, ...vars},
    });
    const disconnect = flip.connect(stub.engine);
    return {...stub, disconnect, operations: flip.operations};
  }

  function jump(stub: ReturnType<typeof connect>, change?: () => void): void {
    const started = stub.start();
    change?.();
    stub.end(started);
    stub.frame();
  }

  const AUTHORED = {
    'an individual transform': 'translate: 20px 10px; rotate: 5deg;',
    'a transform': 'transform: rotate(10deg);',
    '!important values':
      'opacity: 0.5 !important; width: 70px !important; position: relative;',
  };

  test.each(Object.entries(AUTHORED))(
    'given %s, when the picture is taken, then the inline style is not changed',
    (_name, style) => {
      const element = addElement(style);
      const authored = element.style.cssText;
      const stub = connect();

      stub.end(stub.start(), false);

      expect(element.style.cssText).toBe(authored);
      stub.disconnect();
    }
  );

  test.each(
    Object.entries(AUTHORED).flatMap(([name, style]) => [
      [name, 'has ended', style] as const,
      [name, 'is finished early', style] as const,
    ])
  )(
    'given %s, when the flip %s, then the inline style is the authored one',
    (_name, end, style) => {
      const element = addElement(style);
      const authored = element.style.cssText;
      const stub = connect({absolute: true});
      jump(stub);
      flips[0].time(0.5);
      expect(element.style.cssText).not.toBe(authored);

      if (end === 'has ended') {
        flips[0].time(1);
      } else {
        stub.disconnect();
      }

      expect(element.style.cssText).toBe(authored);
      stub.disconnect();
    }
  );

  test('given an element with an individual transform, when the picture is taken, then GSAP has folded it before the measurement that counts', () => {
    const plain = addElement('');
    const moved = addElement('translate: 20px 10px');
    const stub = connect();

    stub.end(stub.start(), false);

    expect(measured).toEqual([
      {targets: [moved], translates: ['20px 10px']},
      {targets: [plain, moved], translates: ['', 'none']},
    ]);
    stub.disconnect();
  });

  test('given an element that replaces another while both are hidden, when the flip has ended, then its inline style is the authored one', () => {
    addElement('opacity: 0.8', false);
    const stub = connect({absolute: true, fade: true});
    let replacement!: HTMLElement;

    jump(stub, () => {
      root.innerHTML = '';
      replacement = addElement('opacity: 0.8', false);
    });
    flips[0].time(1);

    expect(replacement.style.cssText).toBe('opacity: 0.8;');
  });

  test('given other code that changes the opacity while the flip runs, when the flip has ended, then its last value stays', () => {
    // a tween operation, or a seek that moves it
    const element = addElement('opacity: 0.9; color: red');
    const stub = connect();
    jump(stub);
    flips[0].time(0.5);
    element.style.opacity = '0.4';
    element.style.removeProperty('color');

    flips[0].time(1);

    expect(element.style.cssText).toBe('opacity: 0.4;');
  });

  test('given other code that removes the opacity while the flip runs, when the flip is finished early, then it stays removed', () => {
    const element = addElement('opacity: 0.9');
    const stub = connect();
    jump(stub);
    element.style.removeProperty('opacity');

    stub.disconnect();

    expect(element.style.cssText).toBe('');
  });

  test.each([
    ['writes start values at once', '0', () => {}],
    // as before the first tick of GSAP on a page
    ['postpones start values', '', () => gsap.ticker.frame++],
  ] as const)(
    'given GSAP %s and onEnter fades an element in, when the flip has ended, then no opacity is left',
    (_name, startOpacity, prepare) => {
      prepare();
      const stub = connect({
        onEnter: (elements: Element[]) =>
          gsap.fromTo(elements, {opacity: 0}, {opacity: 1, duration: 1}),
      });
      const other = addElement('');
      other.setAttribute('data-flip-id', 'other');
      let entering!: HTMLElement;

      jump(stub, () => {
        entering = addElement('');
      });
      expect(entering.style.opacity).toBe(startOpacity);
      flips[0].time(1);

      expect(entering.style.cssText).toBe('');
    }
  );

  test('given a flip that has ended, when the style changes and the next jump starts, then the change stays', () => {
    const element = addElement('');
    const stub = connect();
    jump(stub);
    flips[0].time(1);

    element.style.width = '90px';
    stub.end(stub.start(), false);
    stub.disconnect();

    expect(element.style.cssText).toBe('width: 90px;');
  });

  test('given a flip of the operation pair that runs, when a jump takes a picture, then that flip is finished first and no style of it is left', () => {
    const element = addElement('opacity: 0.8');
    const stub = connect();
    const disposers: Array<() => void> = [];
    const scope = {
      services: {
        onDispose: (callback: () => void) => disposers.push(callback),
      },
    };
    const {captureFlipState, playFlip} = stub.operations;
    const data = captureFlipState.call(scope, {selectedElement: [root]});
    playFlip.call(scope, data);
    flips[0].time(0.5);
    expect(element.style.width).not.toBe('');

    stub.start();

    expect(flips[0].progress()).toBe(1);
    expect(element.style.cssText).toBe('opacity: 0.8;');
    stub.disconnect();
    disposers.forEach(dispose => dispose());
  });

  test('given an element with a running flip that joins the targets after the picture, when both flips have ended, then its inline style is the authored one', () => {
    // given: the card flips inside list B
    const listA = document.createElement('ul');
    const listB = document.createElement('ul');
    root.append(listA, listB);
    listA.append(addElement(''));
    const moved = addElement('opacity: 0.8');
    moved.setAttribute('data-flip-id', 'moved');
    listB.append(moved);
    const disposers: Array<() => void> = [];
    const scope = {
      services: {
        onDispose: (callback: () => void) => disposers.push(callback),
      },
    };
    const {captureFlipState, playFlip} = connect({absolute: true}).operations;
    const inB = captureFlipState.call(scope, {selectedElement: [listB]});
    playFlip.call(scope, inB);
    flips[0].time(0.5);
    expect(moved.style.width).not.toBe('');

    // when: the picture of list A does not hold the card, the flip does
    const inA = captureFlipState.call(scope, {selectedElement: [listA]});
    listA.append(moved);
    playFlip.call(scope, inA);
    expect(flips[0].progress()).toBe(1);
    flips[1].time(1);

    expect(moved.style.cssText).toBe('opacity: 0.8;');
    disposers.forEach(dispose => dispose());
  });

  describe('memory', () => {
    /** The flip GSAP keeps on an element, and with it the whole picture */
    function flipOf(element: Element): unknown {
      return Flip.getByTarget(element);
    }

    test.each(['has ended', 'is finished early'])(
      'given a flip, when it %s, then its targets do not refer to it any more',
      end => {
        const element = addElement('');
        const stub = connect();
        jump(stub);
        expect(flipOf(element)).toBe(flips[0]);

        if (end === 'has ended') {
          flips[0].time(1);
        } else {
          stub.disconnect();
        }

        expect(flipOf(element)).toBeUndefined();
        stub.disconnect();
      }
    );

    test('given a new flip by other code on a target, when the flip of the recipe ends, then the element still refers to the new one', () => {
      const element = addElement('');
      const stub = connect();
      jump(stub);
      const other = {};
      (element as {_flip?: unknown})._flip = other;

      flips[0].time(1);

      expect(flipOf(element)).toBe(other);
      stub.disconnect();
    });

    test('given jumps that each replace an element by one with the same id, when their flips have ended, then no removed element refers to a flip', () => {
      const stub = connect();
      let hero = addElement('');
      const removed: Element[] = [];

      for (let i = 1; i <= 3; i++) {
        jump(stub, () => {
          const id = hero.getAttribute('data-flip-id')!;
          hero.remove();
          removed.push(hero);
          hero = addElement('');
          hero.setAttribute('data-flip-id', id);
        });
        // GSAP refers to the flip from the replaced element too
        expect(flipOf(removed[i - 1])).toBe(flips[i - 1]);
        flips[i - 1].time(1);
      }

      expect([...removed, hero].map(flipOf)).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
      stub.disconnect();
    });

    test('given jumps that each replace an element by one with another id, when their flips have ended, then no removed element refers to a flip', () => {
      const stub = connect();
      let slide = addElement('');
      const removed: Element[] = [];

      for (let i = 1; i <= 3; i++) {
        jump(stub, () => {
          slide.remove();
          removed.push(slide);
          slide = addElement('');
          slide.setAttribute('data-flip-id', `slide-${i}`);
        });
        flips[i - 1].time(1);
      }

      expect([...removed, slide].map(flipOf)).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
      stub.disconnect();
    });
  });
});
