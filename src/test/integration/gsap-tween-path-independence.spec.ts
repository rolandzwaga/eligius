import {Eventbus} from '@eventbus/index.ts';
import {
  createTweenConfiguration,
  createTweenEngineHarness,
  type ITweenActionSpec,
  type ITweenEngineHarness,
} from '@test/fixtures/tween-engine-factory.ts';
import {importGsap} from '@util/gsap/gsap-loader.ts';
import * as fc from 'fast-check';
import {gsap} from 'gsap';
import $ from 'jquery';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  type MockInstance,
  test,
  vi,
} from 'vitest';
import type {IEngineActionError} from '@/types.ts';

/**
 * Path independence of position-bound tweens: whatever a factory-built engine
 * went through (seeks, playback, pauses, stops, natural ends, loop wraps),
 * the inline styles of the tweened elements are those of a fresh engine that
 * was sent straight to the same position. Runs against the real gsap package.
 *
 * `GSAP_PATH_RUNS` sets the number of cases per seed (default 100).
 * `GSAP_PATH_SEED` pins the rotating seed; a failure report prints the seed
 * and the path to reproduce.
 */

const NUM_RUNS = Number(process.env.GSAP_PATH_RUNS ?? 100);
const FIXED_SEED = 20261223;
const ROTATING_SEED = Number(process.env.GSAP_PATH_SEED ?? Date.now());

const ROOT = 'tween-path-root';
const DURATION = 10;
// No authored inline transform: jsdom's computed transform is not a matrix
const LAYOUT =
  '<p class="a pair" style="opacity: 0.8"></p><p class="b pair" style="margin-left: 8px; background-color: rgb(200, 0, 0)"></p><p class="c" style="color: red; --p: 20"></p>';
const ELEMENTS = ['.a', '.b', '.c'];

type TStep =
  | {kind: 'seek'; position: number}
  | {kind: 'play'; ms: number}
  | {kind: 'wait'; ms: number}
  | {kind: 'pause'}
  | {kind: 'stop'};

interface IScenario {
  loop: boolean;
  actions: ITweenActionSpec[];
  path: TStep[];
}

/** Where the path left the engine: a position, or nothing active */
type TResting = number | 'idle';

type TStyles = Record<string, Record<string, string>>;

// --------------------------------------------------------------- generators

// A few elements and properties, so that actions often want the same one
const vars = fc.oneof(
  fc.record({opacity: fc.constantFrom(0, 0.25, 0.5, 1)}),
  fc.record({autoAlpha: fc.constantFrom(0, 0.5)}),
  fc.record({
    x: fc.oneof(
      fc.integer({min: -100, max: 100}),
      fc.constantFrom('+=50', '-=20')
    ),
  }),
  fc.record({y: fc.integer({min: -100, max: 100})}),
  fc.record({rotation: fc.constantFrom(-90, 45, 180)}),
  fc.record({scale: fc.constantFrom(0.5, 2)}),
  fc.record({
    x: fc.integer({min: -100, max: 100}),
    opacity: fc.constantFrom(0, 0.5),
  }),
  fc.record({width: fc.constantFrom(100, 250)}),
  // a shorthand and one of its longhands write the same property
  fc.oneof(
    fc.record({margin: fc.constantFrom(0, 100)}),
    fc.record({marginLeft: fc.constantFrom(20, 50)}),
    fc.record({borderRadius: fc.constantFrom(10, 40)}),
    fc.record({borderTopLeftRadius: fc.constantFrom(10, 40)}),
    fc.record({background: fc.constantFrom('rgb(0, 0, 0)', 'rgb(0, 90, 0)')}),
    fc.record({backgroundColor: fc.constantFrom('rgb(0, 0, 90)')})
  ),
  fc.record({'--p': fc.constantFrom(0, 100)})
);

const tweenAction = fc
  .record({
    // quarters of a second
    start: fc.integer({min: 0, max: 32}).map(quarters => quarters / 4),
    length: fc.option(
      fc.integer({min: 2, max: 24}).map(quarters => quarters / 4),
      {nil: undefined, freq: 6}
    ),
    selector: fc.constantFrom('.a', '.b', '.c', '.pair'),
    kind: fc.constantFrom('to', 'from', 'fromTo'),
    first: vars,
    second: vars,
    ease: fc.constantFrom('none', 'power2.out', 'sine.inOut'),
    duration: fc.option(fc.constantFrom(0.5, 1, 2), {nil: undefined}),
    delay: fc.option(fc.constant(0.25), {nil: undefined}),
    stagger: fc.boolean(),
  })
  .map(action => {
    const open = action.length === undefined;
    const timing: Record<string, unknown> = {ease: action.ease};
    // an action without an end needs a duration
    const duration = action.duration ?? (open ? 1 : undefined);
    if (duration !== undefined) {
      timing.duration = duration;
    }
    if (action.delay !== undefined) {
      timing.delay = action.delay;
    }
    if (action.stagger && action.selector === '.pair') {
      timing.stagger = 0.2;
    }
    return {
      start: action.start,
      end: open
        ? undefined
        : Math.min(action.start + (action.length ?? 0), DURATION),
      selector: action.selector,
      ...(action.kind === 'to' && {to: {...action.first, ...timing}}),
      ...(action.kind === 'from' && {from: {...action.first, ...timing}}),
      ...(action.kind === 'fromTo' && {
        from: action.first,
        to: {...action.second, ...timing},
      }),
    };
  });

const step: fc.Arbitrary<TStep> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('seek' as const),
      // twentieths of a second, the end of the timeline included
      position: fc.integer({min: 0, max: 200}).map(n => n / 20),
    }),
  },
  {
    // the last second, so that playback often reaches the end or wraps
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('seek' as const),
      position: fc.integer({min: 180, max: 200}).map(n => n / 20),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('play' as const),
      ms: fc.integer({min: 1, max: 75}).map(n => n * 20),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('wait' as const),
      ms: fc.integer({min: 1, max: 30}).map(n => n * 20),
    }),
  },
  {weight: 2, arbitrary: fc.constant<TStep>({kind: 'pause'})},
  {weight: 1, arbitrary: fc.constant<TStep>({kind: 'stop'})}
);

const scenario: fc.Arbitrary<IScenario> = fc.record({
  loop: fc.boolean(),
  actions: fc
    .array(tweenAction, {minLength: 2, maxLength: 6})
    .map(actions =>
      actions.map((action, index) => ({...action, name: `Action${index}`}))
    ),
  path: fc.array(step, {minLength: 1, maxLength: 10}),
});

// ----------------------------------------------------------------- property

/** Two tweens on one property are reported; that is no failure here */
function isConflictReport(value: unknown): boolean {
  return value instanceof Error && /both write/.test(value.message);
}

describe('GSAP tweens: path independence (integration)', () => {
  let harness: ITweenEngineHarness;
  let logged: MockInstance<typeof console.error>;

  beforeAll(async () => {
    await importGsap();
  });

  beforeEach(() => {
    harness = createTweenEngineHarness();
    // The eventbus logs every reported conflict
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  /** What was logged since the last call, without the conflict reports */
  function takeUnexpectedLogs(): unknown[][] {
    const calls = logged.mock.calls.filter(
      values => !values.some(value => isConflictReport(value))
    );
    logged.mockClear();
    return calls;
  }

  afterEach(async () => {
    await harness.cleanup();
    $(`#${ROOT}`).remove();
  });

  function createEngine({loop, actions}: IScenario) {
    $(`<div id="${ROOT}"></div>`).appendTo(document.body);
    const unexpected: unknown[] = [];
    const result = harness.createEngine(
      createTweenConfiguration({
        rootId: ROOT,
        layout: LAYOUT,
        duration: DURATION,
        loop,
        actions,
      }),
      {
        eventbus: new Eventbus({
          onHandlerError: error => {
            if (!isConflictReport(error)) {
              unexpected.push(error);
            }
          },
        }),
      }
    );
    result.engine.on('error', (error: IEngineActionError) => {
      unexpected.push(error);
    });
    return {...result, unexpected};
  }

  function readStyles(): TStyles {
    const styles: TStyles = {};
    for (const selector of ELEMENTS) {
      const {style} = document.querySelector<HTMLElement>(
        `#${ROOT} ${selector}`
      )!;
      const properties: Record<string, string> = {};
      for (let i = 0; i < style.length; i++) {
        properties[style.item(i)] = style.getPropertyValue(style.item(i));
      }
      styles[selector] = properties;
    }
    return styles;
  }

  async function destroyEngine(
    created: ReturnType<typeof createEngine>
  ): Promise<void> {
    await harness.destroy(created);
    $(`#${ROOT}`).remove();
    expect(created.unexpected).toEqual([]);
    expect(takeUnexpectedLogs()).toEqual([]);
    // nothing of this engine is left in GSAP
    expect(gsap.globalTimeline.getChildren()).toHaveLength(0);
  }

  /**
   * Advances the clock with a display frame at least every 100 ms. GSAP's own
   * clock ticks as well, which must not move a tween.
   */
  async function pass(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 100) {
      await harness.advance(Math.min(left, 100));
      gsap.ticker.tick();
      harness.flushFrame();
    }
  }

  /**
   * Walks the path and brings the engine to rest.
   *
   * @returns The styles, and the position a fresh engine has to be sent to
   */
  async function walk(
    walked: IScenario
  ): Promise<{styles: TStyles; resting: TResting}> {
    const created = createEngine(walked);
    const {engine} = created;
    // Nothing is active before the first seek or start and after a stop. A
    // timeline that reached its end shows that end, while the position of
    // its source is back at 0.
    let idle = true;
    let completed = false;
    engine.on('timelineComplete', () => {
      completed = !walked.loop;
    });
    await engine.init();

    for (const current of walked.path) {
      switch (current.kind) {
        case 'seek':
          idle = false;
          completed = false;
          await engine.seek(current.position);
          await harness.settle();
          harness.flushFrame();
          break;
        case 'play':
          idle = false;
          completed = false;
          await engine.start();
          await pass(current.ms);
          break;
        case 'wait':
          await pass(current.ms);
          break;
        case 'pause':
          engine.pause();
          await harness.settle();
          harness.flushFrame();
          break;
        case 'stop':
          await engine.stop();
          await harness.settle();
          harness.flushFrame();
          idle = true;
          completed = false;
          break;
      }
    }
    engine.pause();
    await harness.settle();
    harness.flushFrame();

    const resting: TResting = idle
      ? 'idle'
      : completed
        ? DURATION
        : engine.position;
    const styles = readStyles();
    await destroyEngine(created);
    return {styles, resting};
  }

  /** The styles of a fresh engine that is sent straight to `resting` */
  async function goStraight(
    fresh: IScenario,
    resting: TResting
  ): Promise<TStyles> {
    const created = createEngine(fresh);
    await created.engine.init();
    if (resting !== 'idle') {
      await created.engine.seek(resting);
      await harness.settle();
    }
    harness.flushFrame();
    const styles = readStyles();
    await destroyEngine(created);
    return styles;
  }

  async function isPathIndependent(generated: IScenario): Promise<void> {
    const {styles, resting} = await walk(generated);
    const expected = await goStraight(generated, resting);
    expect({resting, styles}).toEqual({resting, styles: expected});
  }

  test(`given any path of seeks, pauses and playback steps (${NUM_RUNS} cases, fixed seed), when it ends at a position, then every inline style equals that of a fresh engine at that position`, {
    timeout: 120_000,
  }, async () => {
    await fc.assert(fc.asyncProperty(scenario, isPathIndependent), {
      seed: FIXED_SEED,
      numRuns: NUM_RUNS,
    });
  });

  test(`given any path of seeks, pauses and playback steps (${NUM_RUNS} cases, rotating seed), when it ends at a position, then every inline style equals that of a fresh engine at that position`, {
    timeout: 120_000,
  }, async () => {
    console.log(`gsap tween path rotating seed: ${ROTATING_SEED}`);
    await fc.assert(fc.asyncProperty(scenario, isPathIndependent), {
      seed: ROTATING_SEED,
      numRuns: NUM_RUNS,
    });
  });
});
