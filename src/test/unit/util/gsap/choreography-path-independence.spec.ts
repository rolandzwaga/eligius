import {createChoreographyLayer} from '@util/gsap/tween-layer.ts';
import type {ITweenLayer} from '@util/gsap/tween-registry.ts';
import * as fc from 'fast-check';
import {gsap} from 'gsap';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

/**
 * Path independence of choreographies: a time looks the same after playback,
 * after a jump and after a backward move, for timelines whose tweens do not
 * overlap in time on a property. Runs against the real gsap package.
 *
 * `GSAP_PATH_RUNS` sets the number of cases per seed (default 100).
 * `GSAP_PATH_SEED` pins the rotating seed; a failure report prints the seed
 * and the path to reproduce.
 */

const NUM_RUNS = Number(process.env.GSAP_PATH_RUNS ?? 100);
const FIXED_SEED = 20261223;
const ROTATING_SEED = Number(process.env.GSAP_PATH_SEED ?? Date.now());

const TARGETS = ['.one', '.two', 'p'];

type TVars = Record<string, unknown>;

interface IRepeats {
  repeat?: number;
  yoyo?: boolean;
  repeatDelay?: number;
}

interface IStep extends IRepeats {
  kind: 'to' | 'from' | 'fromTo' | 'keyframes';
  target: string;
  property: string;
  first: number;
  second: number;
  duration: number;
  stagger?: number | ({each: number} & IRepeats);
  yoyoEase?: string;
  gap: number;
}

interface ISequence extends IRepeats {
  steps: Array<IStep | ISequence>;
  timeScale: number;
}

/** Leaves out what is undefined, because GSAP looks at the keys */
function defined(vars: object): TVars {
  return Object.fromEntries(
    Object.entries(vars).filter(([, value]) => value !== undefined)
  );
}

function build(sequence: ISequence): gsap.core.Timeline {
  const {steps, repeat, yoyo, repeatDelay, timeScale} = sequence;
  const timeline = gsap.timeline({
    defaults: {ease: 'none'},
    ...defined({repeat, yoyo, repeatDelay}),
  });
  for (const step of steps) {
    if ('steps' in step) {
      timeline.add(build(step));
      continue;
    }
    const {kind, target, property, first, second, gap, ...timing} = step;
    const position = `+=${gap}`;
    const vars = defined(timing);
    const from = {[property]: first};
    const to = {[property]: second};
    if (kind === 'to') {
      timeline.to(target, {...to, ...vars}, position);
    } else if (kind === 'from') {
      timeline.from(target, {...from, ...vars}, position);
    } else if (kind === 'fromTo') {
      timeline.fromTo(target, from, {...to, ...vars}, position);
    } else {
      timeline.to(target, {keyframes: [from, to], ...vars}, position);
    }
  }
  return timeline.timeScale(timeScale);
}

/**
 * GSAP writes a translation in 3D while a tween runs and in 2D at its ends;
 * both look the same.
 */
function read(element: HTMLElement): string {
  return element.innerHTML.replace(
    /translate3d\((.+?), 0px, 0px\)/g,
    'translate($1)'
  );
}

// --------------------------------------------------------------- generators

const none = fc.constant(undefined);
const repeats = {
  repeat: fc.oneof(none, fc.integer({min: 1, max: 4})),
  yoyo: fc.oneof(none, fc.constant(true)),
  repeatDelay: fc.oneof(none, fc.constant(0.25)),
};

const step: fc.Arbitrary<IStep> = fc
  .record({
    kind: fc.constantFrom('to', 'from', 'fromTo', 'keyframes'),
    target: fc.constantFrom(...TARGETS),
    values: fc.oneof(
      fc.record({
        property: fc.constant('opacity'),
        first: fc.constantFrom(0, 0.25, 1),
        second: fc.constantFrom(0.5, 0.75, 1),
      }),
      fc.record({
        property: fc.constant('x'),
        first: fc.constantFrom(-100, 0, 40),
        second: fc.constantFrom(20, 100),
      })
    ),
    duration: fc.constantFrom(0.5, 1),
    stagger: fc.oneof(
      none,
      fc.constant(0.25),
      fc.record({each: fc.constant(0.25), ...repeats})
    ),
    yoyoEase: fc.oneof({weight: 4, arbitrary: none}, fc.constant('power2.in')),
    gap: fc.constantFrom(0, 0, 0.5),
    ...repeats,
  })
  .map(({values, ...rest}) => ({
    ...rest,
    ...values,
    ...(typeof rest.stagger === 'object' && {stagger: defined(rest.stagger)}),
  })) as fc.Arbitrary<IStep>;

const {sequence} = fc.letrec<{sequence: ISequence; item: IStep | ISequence}>(
  tie => ({
    item: fc.oneof(
      {maxDepth: 2, depthIdentifier: 'nesting'},
      {weight: 5, arbitrary: step},
      {weight: 1, arbitrary: tie('sequence')}
    ),
    sequence: fc.record({
      steps: fc.array(tie('item'), {
        minLength: 1,
        maxLength: 4,
        depthIdentifier: 'nesting',
      }),
      timeScale: fc.constantFrom(1, 1, 2),
      ...repeats,
    }),
  })
);

describe('choreography layer: path independence', () => {
  let layers: ITweenLayer[];

  beforeEach(() => {
    layers = [];
  });

  afterEach(() => {
    if (gsap.globalTimeline.getChildren().length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  function create(sequence: ISequence) {
    const element = document.createElement('div');
    element.innerHTML =
      '<p class="one" style="opacity: 0.8;"></p><p class="two"></p>';
    document.body.append(element);
    const layer = createChoreographyLayer(gsap, {
      choreography: {build: () => build(sequence)},
      name: 'Random',
      element,
      elements: [element],
      options: {},
      duration: 10,
      reducedMotion: false,
    });
    layers.push(layer);
    return {layer, element};
  }

  test.each([
    ['a fixed seed', FIXED_SEED],
    ['a rotating seed', ROTATING_SEED],
  ])(
    'given random steps in sequence with repeats and yoyos, when a time is reached by playback, by a jump and by a backward move, then the styles are equal (%s)',
    async (_name, seed) => {
      await fc.assert(
        fc.property(
          sequence,
          // off the borders of the steps, where one of two states is as good
          fc.integer({min: 0, max: 99}).map(n => n * 0.2 + 0.03),
          fc.constantFrom(0.1, 0.07, 0.3),
          (steps, time, frame) => {
            document.body.innerHTML = '';
            try {
              const [played, jumped, back] = [1, 2, 3].map(() => create(steps));

              for (let index = 0; index * frame < time; index++) {
                played.layer.render(index * frame);
              }
              played.layer.render(time);
              jumped.layer.render(time);
              back.layer.render(time * 0.4);
              back.layer.render(time + 3);
              back.layer.render(time);

              const expected = read(jumped.element);
              expect(read(played.element)).toBe(expected);
              expect(read(back.element)).toBe(expected);
            } finally {
              for (const layer of layers.splice(0).reverse()) {
                layer.revert();
              }
            }
          }
        ),
        {seed, numRuns: NUM_RUNS}
      );
    },
    // about 1.5 s alone, but over the default 5 s in a full run
    20_000
  );
});
