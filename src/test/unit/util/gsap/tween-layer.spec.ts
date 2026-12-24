import {
  createTweenLayer,
  type ITweenLayerSettings,
} from '@util/gsap/tween-layer.ts';
import type {ITweenLayer} from '@util/gsap/tween-registry.ts';
import type {IGsapCore} from '@util/gsap/types.ts';
import {gsap} from 'gsap';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

// Runs against the real gsap package (a devDependency). No ticker is needed:
// a layer is only ever rendered by hand.
describe('tween layer', () => {
  let root: HTMLElement;
  let layers: ITweenLayer[];

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    root = document.querySelector<HTMLElement>('#root')!;
    layers = [];
  });

  afterEach(() => {
    for (const layer of layers.reverse()) {
      layer.revert();
    }
    if (gsap.globalTimeline.getChildren().length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  function addBoxes(count: number): HTMLElement[] {
    return Array.from({length: count}, () => {
      const box = document.createElement('div');
      root.append(box);
      return box;
    });
  }

  function create(settings: Partial<ITweenLayerSettings>): ITweenLayer {
    const layer = createTweenLayer(gsap, {
      targets: [],
      fillDuration: 4,
      scope: root,
      ...settings,
    });
    layers.push(layer);
    return layer;
  }

  const getStyles = (elements: HTMLElement[]) =>
    elements.map(element => element.style.cssText);

  /** The inline style without its order, which a revert may change */
  function getStyleMap({style}: HTMLElement): Record<string, string> {
    return Object.fromEntries(
      Array.from(style, name => [name, style.getPropertyValue(name)])
    );
  }

  function parseStyle(css: string): Record<string, string> {
    const element = document.createElement('div');
    element.style.cssText = css;
    return getStyleMap(element);
  }

  test('given a from tween, when the layer is created, then the start state is on the element before the call returns', () => {
    const [box] = addBoxes(1);

    create({targets: [box], from: {opacity: 0, x: 40, ease: 'none'}});

    expect(box.style.opacity).toBe('0');
    expect(box.style.transform).toContain('40px');
  });

  test('given a from tween with a delay, when the layer is created, then the start state shows during the delay', () => {
    const [box] = addBoxes(1);

    const layer = create({
      targets: [box],
      from: {opacity: 0, delay: 1, duration: 2, ease: 'none'},
    });

    expect(box.style.opacity).toBe('0');
    layer.render(0.5);
    expect(box.style.opacity).toBe('0');
    layer.render(2);
    expect(box.style.opacity).toBe('0.5');
  });

  test('given from and to, when rendered forwards and backwards, then the value lies between the two', () => {
    const [box] = addBoxes(1);
    const layer = create({
      targets: [box],
      from: {opacity: 0.2},
      to: {opacity: 0.6, duration: 2, ease: 'none'},
    });

    layer.render(2);
    expect(box.style.opacity).toBe('0.6');
    layer.render(1);
    expect(box.style.opacity).toBe('0.4');
    layer.render(0);
    expect(box.style.opacity).toBe('0.2');
  });

  test('given vars without a duration, when rendered, then the tween lasts fillDuration', () => {
    const [box] = addBoxes(1);
    const layer = create({
      targets: [box],
      from: {opacity: 0},
      to: {opacity: 1, ease: 'none'},
      fillDuration: 4,
    });

    layer.render(1);
    expect(box.style.opacity).toBe('0.25');
    layer.render(4);
    expect(box.style.opacity).toBe('1');
  });

  test('given delay 1 and repeat -1, when rendered at a time, then the value matches timeline seconds', () => {
    const [box] = addBoxes(1);
    const layer = create({
      targets: [box],
      from: {opacity: 0},
      to: {opacity: 1, delay: 1, duration: 2, repeat: -1, ease: 'none'},
    });

    for (const [time, opacity] of [
      [0.5, '0'],
      [2, '0.5'],
      [3.5, '0.25'],
      [2.5, '0.75'],
      [101.5, '0.25'],
    ] as const) {
      layer.render(time);
      expect(box.style.opacity).toBe(opacity);
    }
  });

  test('given a stagger with keyframes over three elements, when rendered by playback steps, directly and after a backward move, then the styles are equal', () => {
    const settings = {
      to: {
        keyframes: [
          {opacity: 0.2, x: 50},
          {opacity: 0.9, x: 10},
        ],
        duration: 2,
        stagger: 0.5,
        ease: 'none',
      },
    };
    const target = 1.7;
    const groups = [addBoxes(3), addBoxes(3), addBoxes(3)];
    const [played, direct, back] = groups.map(targets =>
      create({targets, ...settings})
    );

    for (let time = 0; time < target; time += 0.1) {
      played.render(time);
    }
    played.render(target);
    direct.render(target);
    back.render(3);
    back.render(target);

    const [playedStyles, directStyles, backStyles] = groups.map(getStyles);
    expect(new Set(directStyles).size).toBe(3);
    expect(playedStyles).toEqual(directStyles);
    expect(backStyles).toEqual(directStyles);
  });

  test('given the element changes between creation and the first render, when rendered, then the tween starts from the style at creation', () => {
    const [box] = addBoxes(1);
    box.style.opacity = '0.8';
    const layer = create({targets: [box], to: {opacity: 0, ease: 'none'}});
    box.style.opacity = '0.2';

    layer.render(2);

    expect(box.style.opacity).toBe('0.4');
  });

  test('given a stagger that yoyos and an element that changes after creation, when rendered, then the tween starts from the style at creation', () => {
    const boxes = addBoxes(2);
    const layer = create({
      targets: boxes,
      to: {
        opacity: 0,
        duration: 1,
        stagger: 1,
        repeat: 1,
        yoyo: true,
        ease: 'none',
      },
    });
    boxes[1].style.opacity = '0.2';

    layer.render(1.5);

    expect(boxes[1].style.opacity).toBe('0.5');
  });

  test('given a yoyoEase, when the way back is reached by playback steps and directly, then the styles are equal', () => {
    const settings = {
      to: {x: 100, duration: 1, repeat: 1, ease: 'none', yoyoEase: 'power2.in'},
    };
    const boxes = addBoxes(2);
    const [played, direct] = boxes.map(box =>
      create({targets: [box], ...settings})
    );

    for (let step = 0; step < 15; step++) {
      played.render(step * 0.1);
    }
    played.render(1.5);
    direct.render(1.5);

    expect(boxes[1].style.cssText).toBe(boxes[0].style.cssText);
  });

  test('given a to tween with a delay and an element that changes during the delay, when rendered past the delay, then the tween starts from the style at creation', () => {
    const [box] = addBoxes(1);
    box.style.opacity = '0.8';
    const layer = create({
      targets: [box],
      to: {opacity: 0, delay: 1, duration: 2, ease: 'none'},
    });
    layer.render(0.5);
    box.style.opacity = '0.2';

    layer.render(2);

    expect(box.style.opacity).toBe('0.4');
  });

  test.each([
    ['a delay', {x: 50, opacity: 0.5, delay: 1, duration: 2, ease: 'none'}],
    ['a stagger', {x: 50, opacity: 0.5, stagger: 1, duration: 2, ease: 'none'}],
    [
      'keyframes',
      {
        keyframes: [{x: 50, delay: 1}, {opacity: 0.5}],
        duration: 2,
        ease: 'none',
      },
    ],
  ])(
    'given a to tween with %s, when rendered past the start of every part and back before it, then the styles equal those of a layer that was only rendered there',
    (_what, to) => {
      const groups = [addBoxes(2), addBoxes(2), addBoxes(2)];
      const [back, direct] = groups.map(targets => create({targets, to}));

      back.render(3);
      back.render(0.5);
      direct.render(0.5);

      expect(getStyles(groups[0])).toEqual(getStyles(groups[1]));

      // and at 0 they equal those of a layer that was never rendered
      back.render(0);

      expect(getStyles(groups[0])).toEqual(getStyles(groups[2]));
    }
  );

  test('given a time that is not finite, when rendered, then nothing changes', () => {
    const [box] = addBoxes(1);
    const layer = create({
      targets: [box],
      from: {opacity: 0},
      to: {opacity: 1, ease: 'none'},
    });
    layer.render(2);

    layer.render(Number.NaN);
    layer.render(Number.POSITIVE_INFINITY);

    expect(box.style.opacity).toBe('0.5');
  });

  test('given a reverted layer, when render is called, then nothing is written and gsap.globalTimeline has no children', () => {
    const boxes = addBoxes(2);
    const layer = create({
      targets: boxes,
      from: {opacity: 0, x: 10},
      to: {opacity: 1, x: 20, stagger: 0.1},
    });
    layer.render(1);

    layer.revert();
    expect(getStyles(boxes)).toEqual(['', '']);
    layer.render(2);
    layer.revert();

    expect(getStyles(boxes)).toEqual(['', '']);
    expect(gsap.globalTimeline.getChildren()).toEqual([]);
  });

  test('given an element with an authored inline opacity, when the layer is reverted, then that value is back', () => {
    const [box] = addBoxes(1);
    box.style.opacity = '0.8';
    const layer = create({targets: [box], to: {opacity: 0, ease: 'none'}});
    layer.render(2);
    expect(box.style.opacity).toBe('0.4');

    layer.revert();

    expect(box.style.opacity).toBe('0.8');
  });

  // GSAP forgets the inline value of a CSS variable, and of the longhands of a
  // shorthand that the element does not set as a whole
  test.each([
    ['--p: 20; color: red;', 'a variable', '--p', '--p', '60', 100],
    [
      'background-color: rgb(200, 0, 0);',
      'a longhand',
      'background',
      'background-color',
      'rgb(100, 0, 0)',
      'rgb(0, 0, 0)',
    ],
  ])(
    'given an element with "%s", when %s is tweened twice by to, from and fromTo, then every layer starts from that value and gives it back',
    (authored, _what, key, name, halfway, value) => {
      const [box] = addBoxes(1);
      box.style.cssText = authored;
      const authoredValue = box.style.getPropertyValue(name);

      for (const settings of [
        {to: {[key]: value, ease: 'none'}},
        {from: {[key]: value, ease: 'none'}},
        {from: {[key]: authoredValue}, to: {[key]: value, ease: 'none'}},
      ]) {
        for (let run = 0; run < 2; run++) {
          const layer = create({targets: [box], ...settings});
          layer.render(2);
          expect(box.style.getPropertyValue(name)).toBe(halfway);
          layer.revert();
          expect(getStyleMap(box)).toEqual(parseStyle(authored));
        }
      }
    }
  );

  test('given an important inline value, when the layer is reverted, then it is important again', () => {
    const [box] = addBoxes(1);
    box.style.cssText = 'opacity: 0.8 !important; --p: 1 !important;';
    const layer = create({
      targets: [box],
      to: {opacity: 0, '--p': 3, ease: 'none'},
    });
    layer.render(2);

    layer.revert();

    expect(box.style.getPropertyPriority('opacity')).toBe('important');
    expect(box.style.getPropertyPriority('--p')).toBe('important');
  });

  test('given a from tween on an element with an inline variable, when it is built, then the style object of the element is left as it was', () => {
    const [box] = addBoxes(1);
    box.style.setProperty('--p', '20');

    const layer = create({targets: [box], from: {'--p': 100, ease: 'none'}});

    expect(Object.hasOwn(box.style, 'removeProperty')).toBe(false);
    box.style.removeProperty('--p');
    expect(box.style.getPropertyValue('--p')).toBe('');
    layer.revert();
  });

  test.each([
    ['y', {y: 50, ease: 'none'}],
    ['transform', {transform: 'matrix(1, 0, 0, 1, 0, 50)', ease: 'none'}],
  ])(
    'given an inline matrix that changes between two layers of one element, when %s is tweened, then the second layer starts from the new matrix',
    (_key, to) => {
      const [box, fresh] = addBoxes(2);
      box.style.transform = 'matrix(1, 0, 0, 1, 10, 0)';
      const first = create({targets: [box], to});
      first.render(2);
      expect(box.style.transform).toContain('25px');
      first.revert();

      box.style.transform = 'matrix(1, 0, 0, 1, 200, 0)';
      fresh.style.transform = 'matrix(1, 0, 0, 1, 200, 0)';
      create({targets: [box], to}).render(2);
      create({targets: [fresh], to}).render(2);

      expect(box.style.transform).toContain('25px');
      expect(box.style.transform).toBe(fresh.style.transform);
    }
  );

  // GSAP folds these three into the transform and leaves them at none
  test.each([
    'transform: matrix(1, 0, 0, 1, 30, 0);',
    'translate: 50px; color: red;',
    'translate: 50px !important; rotate: 10deg; scale: 2;',
  ])(
    'given an element with "%s", when a transform is tweened by to, from and fromTo, then the revert leaves exactly that style',
    authored => {
      const [box] = addBoxes(1);
      box.style.cssText = authored;
      const css = box.style.cssText;

      for (const settings of [
        {to: {y: 40, ease: 'none'}},
        {from: {y: 40, ease: 'none'}},
        {from: {y: 0}, to: {y: 40, ease: 'none'}},
      ]) {
        const layer = create({targets: [box], ...settings});
        layer.render(2);
        expect(box.style.translate).toBe('none');
        layer.revert();
        expect(getStyleMap(box)).toEqual(parseStyle(css));
        expect(box.style.getPropertyPriority('translate')).toBe(
          authored.includes('important') ? 'important' : ''
        );
      }
    }
  );

  test('given attributes that one of two elements has, when they are tweened and reverted, then that one has its values back and the other has no such attribute', () => {
    const [bare, authored] = addBoxes(2);
    authored.setAttribute('data-a', '10');
    authored.setAttribute('data-b', '');
    const layer = create({
      targets: [bare, authored],
      to: {
        keyframes: [{attr: {'data-a': 20}}, {attr: {'data-b': 1}}],
        ease: 'none',
      },
    });
    layer.render(4);
    expect(bare.getAttribute('data-a')).toBe('20');
    expect(authored.getAttribute('data-b')).toBe('1');

    layer.revert();

    expect(bare.getAttributeNames()).not.toContain('data-a');
    expect(bare.getAttributeNames()).not.toContain('data-b');
    expect(authored.getAttribute('data-a')).toBe('10');
    expect(authored.getAttribute('data-b')).toBe('');
  });

  test('given an inline matrix and a transform origin with a depth, when a transform is tweened twice, then the origin is given back and both layers use its depth', () => {
    const [box] = addBoxes(1);
    box.style.transform = 'matrix(1, 0, 0, 1, 10, 0)';
    box.style.transformOrigin = '10px 20px 30px';

    const shown: string[] = [];
    for (let run = 0; run < 2; run++) {
      const layer = create({
        targets: [box],
        to: {rotationY: 90, ease: 'none'},
      });
      layer.render(2);
      shown.push(box.style.transform);
      layer.revert();
      expect(box.style.transformOrigin).toBe('10px 20px 30px');
    }

    // 30 - 30 * cos(45deg): the depth of the origin is in the translation
    expect(shown[0]).toContain('8.7868px');
    expect(shown[1]).toBe(shown[0]);
  });

  test('given keyframes in a list that have durations, when rendered, then they last that long and are not stretched to fillDuration', () => {
    const [box] = addBoxes(1);
    const layer = create({
      targets: [box],
      to: {
        ease: 'none',
        keyframes: [
          {opacity: 0, duration: 0.5},
          // GSAP's default, 0.5 s
          {opacity: 1},
        ],
      },
      fillDuration: 10,
    });

    layer.render(0.25);
    expect(box.style.opacity).toBe('0.5');
    layer.render(0.5);
    expect(box.style.opacity).toBe('0');
    layer.render(0.75);
    expect(box.style.opacity).toBe('0.5');
    layer.render(1);
    expect(box.style.opacity).toBe('1');
    layer.render(10);
    expect(box.style.opacity).toBe('1');
  });

  test('given frozen vars, when two layers are built from them, then both work and the vars are unchanged', () => {
    const [box] = addBoxes(1);
    const to = Object.freeze({
      ease: 'none',
      keyframes: Object.freeze([
        Object.freeze({opacity: 0.5}),
        Object.freeze({opacity: 0}),
      ]),
    });
    const before = JSON.stringify(to);

    for (let build = 0; build < 2; build++) {
      const layer = create({targets: [box], to});
      layer.render(2);
      expect(box.style.opacity).toBe('0.5');
      layer.revert();
      expect(box.style.opacity).toBe('');
    }

    expect(JSON.stringify(to)).toBe(before);
  });

  test('given building the tween throws, when the layer is created, then the error is thrown, the element is restored and no gsap context stays open', () => {
    const [box] = addBoxes(1);
    const failing: IGsapCore = {
      timeline: vars => {
        const timeline = gsap.timeline(vars);
        const to = timeline.to.bind(timeline);
        vi.spyOn(timeline, 'to').mockImplementation((...args) => {
          to(...args);
          throw new Error('boom');
        });
        return timeline;
      },
      context: (func, scope) => gsap.context(func, scope),
      parseEase: ease => gsap.parseEase(ease),
    };

    expect(() =>
      createTweenLayer(failing, {
        targets: [box],
        to: {opacity: 0},
        fillDuration: 1,
        scope: root,
      })
    ).toThrow('boom');

    expect(box.style.cssText).toBe('');
    // the declaration leaves out that this is undefined outside a context
    expect(gsap.context()).toBeFalsy();
  });
});
