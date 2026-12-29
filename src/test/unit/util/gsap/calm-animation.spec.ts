import {hasMotion} from '@util/gsap/calm-animation.ts';
import {
  createChoreographyLayer,
  createTweenLayer,
  type ITweenLayerSettings,
} from '@util/gsap/tween-layer.ts';
import type {ITweenLayer} from '@util/gsap/tween-registry.ts';
import type {IGsapAnimation} from '@util/gsap/types.ts';
import {gsap} from 'gsap';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

// Runs against the real gsap package (a devDependency).
describe('reduced motion in GSAP layers', () => {
  let box: HTMLElement;
  let other: HTMLElement;
  let layers: ITweenLayer[];
  let reduced: boolean;

  beforeEach(() => {
    document.body.innerHTML =
      '<div id="root"><p id="box"></p><p id="other"></p></div>';
    box = document.querySelector<HTMLElement>('#box')!;
    other = document.querySelector<HTMLElement>('#other')!;
    layers = [];
    reduced = true;
  });

  afterEach(() => {
    for (const layer of layers.reverse()) {
      layer.revert();
    }
    if (gsap.globalTimeline.getChildren().length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  const isReduced = () => reduced;

  function create(settings: Partial<ITweenLayerSettings>): ITweenLayer {
    const layer = createTweenLayer(gsap, {
      targets: [box],
      fillDuration: 10,
      scope: document.querySelector('#root')!,
      isReduced,
      ...settings,
    });
    layers.push(layer);
    return layer;
  }

  function createChoreography(build: () => IGsapAnimation): ITweenLayer {
    const layer = createChoreographyLayer(gsap, {
      choreography: {build},
      name: 'Test',
      element: box,
      elements: [box, other],
      options: {},
      duration: 10,
      reducedMotion: true,
      isReduced,
    });
    layers.push(layer);
    return layer;
  }

  const width = (element: HTMLElement) => element.style.width;

  /** What every one of `times` shows, rendered in this order */
  const show = (
    layer: ITweenLayer,
    times: readonly number[],
    read: () => string
  ) =>
    times.map(time => {
      layer.render(time);
      return read();
    });

  test('given a to tween, when rendered at its very start, then it shows its end', () => {
    const layer = create({to: {width: '100px', ease: 'none'}});

    expect(show(layer, [0, 5, 10, 0], () => width(box))).toEqual(
      Array(4).fill('100px')
    );
  });

  test('given a from tween, when rendered at its very start, then it shows the authored style', () => {
    box.style.width = '80px';
    const layer = create({from: {width: '0px', opacity: 0}});

    layer.render(0);

    expect(width(box)).toBe('80px');
    expect(Number(box.style.opacity || 1)).toBe(1);
  });

  test('given an entrance and an exit in one tween, when rendered, then it fades in and out at the same times and does not grow', () => {
    const layer = create({
      to: {
        ease: 'none',
        keyframes: {
          '0%': {autoAlpha: 0, scale: 0.8},
          '10%': {autoAlpha: 1, scale: 1},
          '90%': {autoAlpha: 1, scale: 1},
          '100%': {autoAlpha: 0, scale: 0.8},
        },
      },
    });
    const read = () => {
      const scale = /scale\(([\d.]+)/.exec(box.style.transform)?.[1] ?? '1';
      return `opacity ${Number(box.style.opacity).toFixed(1)}, scale ${scale}`;
    };
    const forwards = show(layer, [0, 0.5, 5, 9.5, 10], read);

    expect(forwards).toEqual([
      'opacity 0.0, scale 1',
      'opacity 0.5, scale 1',
      'opacity 1.0, scale 1',
      'opacity 0.5, scale 0.8',
      'opacity 0.0, scale 0.8',
    ]);
    expect(show(layer, [10, 9.5, 5, 0.5, 0], read).reverse()).toEqual(forwards);
  });

  test('given a delay, when rendered back and forth, then nothing changes before the delay is over', () => {
    const layer = create({
      from: {width: '10px'},
      to: {width: '100px', delay: 2, duration: 3},
    });

    expect(show(layer, [0, 1.9, 2, 4, 1.9, 0], () => width(box))).toEqual([
      '10px',
      '10px',
      '100px',
      '100px',
      '10px',
      '10px',
    ]);
  });

  test('given a stagger, when rendered back and forth, then every element jumps at its own start', () => {
    const layer = create({
      targets: [box, other],
      from: {width: '10px'},
      to: {width: '100px', duration: 2, stagger: 3},
    });

    expect(
      show(layer, [1, 3, 1], () => `${width(box)} ${width(other)}`)
    ).toEqual(['100px 10px', '100px 100px', '100px 10px']);
  });

  test('given a tween that repeats without end, when rendered, then it rests', () => {
    const layer = create({
      from: {width: '10px'},
      to: {width: '100px', duration: 2, repeat: -1, yoyo: true},
    });

    expect(show(layer, [0, 1, 2.5, 3, 9], () => width(box))).toEqual(
      Array(5).fill('100px')
    );
  });

  test('given an ease for the way back, when rendered, then it rests on the way back too', () => {
    const layer = create({
      from: {width: '10px'},
      to: {
        width: '100px',
        duration: 2,
        repeat: 1,
        yoyo: true,
        yoyoEase: 'power2.in',
        delay: 1,
      },
    });
    const shown = ['10px', '100px', '100px', '100px', '10px'];

    expect(show(layer, [0.5, 2, 3.5, 4.5, 0.5], () => width(box))).toEqual(
      shown
    );
  });

  test('given a tween that only fades and changes colours, when rendered, then it plays as usual', () => {
    const layer = create({
      from: {opacity: 0},
      to: {opacity: 1, ease: 'none'},
    });

    layer.render(5);

    expect(Number(box.style.opacity)).toBeCloseTo(0.5, 2);
  });

  test('given the visitor changes the setting, when the next time is rendered, then it follows', () => {
    const layer = create({
      from: {width: '0px'},
      to: {width: '100px', ease: 'none'},
    });

    reduced = false;
    layer.render(5);
    expect(width(box)).toBe('50px');
    reduced = true;
    layer.render(6);
    expect(width(box)).toBe('100px');
  });

  test('given no isReduced, when rendered, then the tween moves', () => {
    const layer = create({
      from: {width: '0px'},
      to: {width: '100px', ease: 'none'},
      isReduced: undefined,
    });

    layer.render(5);

    expect(width(box)).toBe('50px');
  });

  test('given a choreography with steps, when rendered in any order, then each step jumps at its own start and a fade plays', () => {
    const layer = createChoreography(() =>
      gsap
        .timeline({defaults: {ease: 'none', duration: 2}})
        .fromTo(box, {width: '0px'}, {width: '100px'})
        .fromTo(other, {opacity: 0}, {opacity: 1})
        .to(box, {width: '50px'})
    );
    const read = () =>
      `${width(box)} ${Number(other.style.opacity).toFixed(1)}`;
    const forwards = show(layer, [0, 1, 3, 4, 6], read);

    expect(forwards).toEqual([
      '100px 0.0',
      '100px 0.0',
      '100px 0.5',
      '50px 1.0',
      '50px 1.0',
    ]);
    expect(show(layer, [6, 4, 3, 1, 0], read).reverse()).toEqual(forwards);
  });

  test.each([
    [{opacity: 0, autoAlpha: 1, duration: 2, ease: 'none'}, false],
    [{backgroundColor: 'red', borderTopColor: 'red', color: 'red'}, false],
    [{fill: 'red', stroke: 'red', stagger: 1, onStart: () => {}}, false],
    [{duration: 2}, false],
    [{opacity: 0, x: 10}, true],
    [{height: 'auto'}, true],
    [{attr: {cx: 10}}, true],
    [{'--turn': 1}, true],
    [{motionPath: '#path'}, true],
  ])('given the vars %o, then hasMotion is %s', (vars, expected) => {
    expect(hasMotion(vars)).toBe(expected);
  });
});
