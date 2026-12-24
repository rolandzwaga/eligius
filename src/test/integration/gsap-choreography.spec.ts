import {Eventbus} from '@eventbus/index.ts';
import {createImporter, EligiusResourceImporter} from '@importer/index.ts';
import {
  loadGsap,
  runChoreography,
  selectElement,
  tween,
} from '@operation/index.ts';
import {createChoreographyConfiguration} from '@test/fixtures/gsap-example-configurations.ts';
import {
  createTweenConfiguration,
  createTweenEngineHarness,
  type ITweenActionSpec,
  type ITweenConfigurationSpec,
  type ITweenEngineHarness,
} from '@test/fixtures/tween-engine-factory.ts';
import {
  DomContainerProvider,
  RafPositionSource,
} from '@timelineproviders/index.ts';
import {getImportedGsap, importGsap} from '@util/gsap/gsap-loader.ts';
import {getTweenRegistry} from '@util/gsap/tween-registry.ts';
import type {
  IChoreography,
  IChoreographyContext,
  TChoreographyClass,
} from '@util/gsap/types.ts';
import {gsap} from 'gsap';
import $ from 'jquery';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest';
import type {
  IEngineActionError,
  IEngineFactoryResult,
  IResourceImporter,
} from '@/types.ts';

/**
 * Choreographies end to end: factory-built engines (real EngineFactory,
 * importers, resolver and RafPositionSource) run the `runChoreography`
 * operation against the real gsap package. The fake page clock and the manual
 * display frames come from `createTweenEngineHarness`.
 *
 * The rows of the I2 semantics table (specs/010-gsap-integration/roadmap.md)
 * are covered here. What a choreography shares with a tween (held frames, slow
 * end operations, a waiting navigation) is covered in gsap-tween.spec.ts.
 */

type TGsap = typeof gsap;
type TContext = IChoreographyContext<TGsap>;

const ROOT = 'choreography-root';
// Styles as the browser writes them, so a restored element has the same HTML
const LAYOUT =
  '<div class="chart" style="background-color: rgb(0, 0, 0);" data-kind="bars"><p class="bar a" style="opacity: 0.8; color: red;"></p><p class="bar b" title="b"></p><p class="bar c" style="--p: 20;"></p></div><p class="bar outside"></p>';

/** What GSAP told the callbacks of the choreographies, which must be nothing */
const callback = vi.fn();
/** The number of times a choreography was built */
let builds = 0;

/** One bar moves over the whole action */
class Move implements IChoreography<TGsap> {
  build({gsap, duration}: TContext) {
    builds++;
    return gsap.to('.a', {x: 100, duration, ease: 'none'});
  }
}

/** The selected element itself fades within half a second */
class Fade implements IChoreography<TGsap> {
  build({gsap, element}: TContext) {
    builds++;
    return gsap.from(element, {opacity: 0, duration: 0.5, ease: 'none'});
  }
}

/** Steps of 5 seconds in all, some staggered, with a gap before the last */
class ChartIntro implements IChoreography<TGsap> {
  build({gsap, element, options}: TContext) {
    builds++;
    gsap.set('.b', {'--q': 1, attr: {'data-ready': 1}});
    return gsap
      .timeline({
        defaults: {ease: 'none'},
        onComplete: callback,
        onUpdate: callback,
      })
      .from('.bar', {scaleY: 0, y: 30, duration: 0.5, stagger: 0.25})
      .to('.bar', {x: 100, '--p': 60, duration: 0.5, stagger: 0.25})
      .call(callback)
      .to('.a', {x: 20, opacity: 0.4, duration: 1})
      .to(element, {backgroundColor: String(options.color), duration: 1})
      .fromTo('.a', {opacity: 0}, {opacity: 1, duration: 0.5}, '+=0.5');
  }
}

/** Uses the text of bar b as if it were measured, and animates a part of it */
class Measured implements IChoreography<TGsap> {
  build({gsap, element, duration}: TContext) {
    builds++;
    const width = element.querySelector('.b')!.textContent.length * 10;
    return gsap
      .timeline({defaults: {duration, ease: 'none'}})
      .to('.a', {x: width}, 0)
      .to('.b strong', {opacity: 0}, 0);
  }
}

/** Fails after it changed something */
class Broken implements IChoreography<TGsap> {
  build({gsap}: TContext): never {
    gsap.set('.bar', {x: 10, '--p': 1});
    gsap.from('.a', {opacity: 0});
    throw new Error('no data');
  }
}

const choreographies: Record<string, TChoreographyClass> = {
  Move,
  Fade,
  ChartIntro,
  Measured,
  Broken,
};

const createFullImporter = () => new EligiusResourceImporter({choreographies});
const createMinimalImporter = () =>
  createImporter({
    operations: {selectElement, runChoreography, tween, loadGsap},
    providers: {RafPositionSource, DomContainerProvider},
    choreographies,
  });

/** Over [2,8): the steps take 5 seconds, so the end rests from 7 on */
const INTRO: ITweenActionSpec = {
  name: 'Intro',
  start: 2,
  end: 8,
  selector: '.chart',
  choreography: 'ChartIntro',
  options: {color: 'rgb(200, 100, 0)'},
};

/** Over [1,6): the x of bar a from 0 to 100 */
const MOVE: ITweenActionSpec = {
  name: 'Move',
  start: 1,
  end: 6,
  selector: '.chart',
  choreography: 'Move',
};

interface ICreated extends IEngineFactoryResult {
  rootId: string;
  /** What was reported to the eventbus */
  errors: Error[];
}

let harness: ITweenEngineHarness;
let created: ICreated[];

function setUp(): void {
  harness = createTweenEngineHarness();
  created = [];
  builds = 0;
}

async function tearDown(): Promise<void> {
  await harness.cleanup();
  $('.choreography-root').remove();
  if (gsap.globalTimeline.getChildren().length > 0) {
    throw new Error('the test left GSAP animations behind');
  }
}

/** Adds the container element and creates an engine that is not initialised */
function create(
  spec: Partial<ITweenConfigurationSpec> = {},
  importer: IResourceImporter = createFullImporter()
): ICreated {
  const rootId = spec.rootId ?? `${ROOT}-${created.length}`;
  $(`<div id="${rootId}" class="choreography-root"></div>`).appendTo(
    document.body
  );
  const errors: Error[] = [];
  const result = harness.createEngine(
    createTweenConfiguration({
      rootId,
      layout: LAYOUT,
      actions: [INTRO],
      ...spec,
    }),
    {
      eventbus: new Eventbus({
        onHandlerError: error => errors.push(error as Error),
      }),
    },
    importer
  );
  const engine = {...result, rootId, errors};
  created.push(engine);
  return engine;
}

/** Everything a choreography on `.chart` can change, as text */
function read({rootId}: ICreated): string {
  return document.querySelector(`#${rootId}-stage`)!.innerHTML;
}

function find({rootId}: ICreated, selector: string): HTMLElement {
  return document.querySelector<HTMLElement>(`#${rootId} ${selector}`)!;
}

/** The x of the inline transform of bar a, NaN without one */
function xOfBar(result: ICreated): number {
  const {transform} = find(result, '.a').style;
  const match = /translate(?:3d)?\((-?[\d.e-]+)px/.exec(transform);
  return match ? Number(match[1]) : Number.NaN;
}

/** The layers GSAP holds: one paused timeline each */
function layerCount(): number {
  return gsap.globalTimeline.getChildren(false).length;
}

/** Plays from the current position to a multiple of the tick */
async function playOn(result: ICreated, position: number): Promise<void> {
  await result.engine.start();
  while (result.engine.position < position - 0.05) {
    await harness.advanceTicks(1);
    harness.flushFrame();
  }
  result.engine.pause();
  await harness.settle();
  harness.flushFrame();
  expect(result.engine.position).toBeCloseTo(position, 9);
}

async function seek(result: ICreated, position: number): Promise<void> {
  await result.engine.seek(position);
  await harness.settle();
  harness.flushFrame();
}

/** The ways to a position that have to show the same picture */
const PATHS: Array<
  [name: string, walk: (result: ICreated, position: number) => Promise<void>]
> = [
  ['playback', playOn],
  ['a direct seek', seek],
  [
    'a backward seek',
    async (result, position) => {
      await seek(result, position + 1);
      await seek(result, position);
    },
  ],
  [
    'a seek back into the action after its end',
    async (result, position) => {
      await seek(result, 3);
      await seek(result, 9.5);
      await seek(result, position);
    },
  ],
];

/** The page of a new engine that was sent straight to a position */
async function readStraight(
  spec: Partial<ITweenConfigurationSpec>,
  position: number
): Promise<string> {
  const result = create(spec);
  await result.engine.init();
  await seek(result, position);
  const html = read(result);
  expect(result.errors).toEqual([]);
  await harness.destroy(result);
  return html;
}

describe('choreographies before GSAP is imported (integration)', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('given the documented example with loadGsap in initActions, when it is sent into the action right after init, then the choreography is shown before the first frame', async () => {
    // given: nothing imported GSAP yet, so only loadGsap makes it available
    expect(getImportedGsap()).toBeUndefined();
    $('<div id="app" class="choreography-root"></div>').appendTo(document.body);
    class ChartIntro implements IChoreography<TGsap> {
      build({gsap, element, options}: TContext) {
        return gsap
          .timeline()
          .from('.bar', {
            scaleY: 0,
            transformOrigin: 'bottom',
            stagger: 0.1,
            duration: 0.8,
          })
          .to(element, {backgroundColor: String(options.color), duration: 0.4});
      }
    }
    const {engine} = harness.createEngine(
      createChoreographyConfiguration(),
      {},
      new EligiusResourceImporter({choreographies: {ChartIntro}})
    );

    // when
    await engine.init();
    await engine.seek(4);

    // then: no frame ran yet
    const bar = document.querySelector<HTMLElement>('#chart .bar')!;
    expect(bar.style.transform).toContain('scale(1, 0)');

    // when: past the last step
    await engine.seek(9);
    harness.flushFrame();

    // then
    const chart = document.querySelector<HTMLElement>('#chart')!;
    expect(chart.style.backgroundColor).toBe('rgb(34, 68, 102)');
  });
});

describe('choreographies (integration)', () => {
  beforeAll(async () => {
    await importGsap();
  });
  beforeEach(() => {
    setUp();
    callback.mockClear();
  });
  afterEach(tearDown);

  test.each([
    ['EligiusResourceImporter({choreographies})', createFullImporter],
    ['createImporter({choreographies})', createMinimalImporter],
  ])(
    'given %s, when the action runs, then the choreography follows the position',
    async (_name, createWithChoreographies) => {
      // given: Move goes from 0 to 100 over [1,6)
      const result = create({actions: [MOVE]}, createWithChoreographies());
      const {engine, errors} = result;
      await engine.init();
      const authored = read(result);

      // when: playback, with frames between the ticks
      await engine.start();
      await harness.advanceTicks(9);
      harness.flushFrame();
      expect(read(result)).toBe(authored);
      await harness.advanceTicks(11);
      harness.flushFrame();
      expect(xOfBar(result)).toBeCloseTo(20, 3);
      await harness.advance(50);
      harness.flushFrame();

      // then
      expect(xOfBar(result)).toBeCloseTo(21, 3);

      // when: paused, while GSAP's own clock goes on
      engine.pause();
      harness.flushFrame();
      await harness.advance(500);
      gsap.ticker.tick();
      harness.flushFrame();

      // then
      expect(xOfBar(result)).toBeCloseTo(21, 3);

      // when: a seek forwards and one backwards
      await seek(result, 5);
      expect(xOfBar(result)).toBeCloseTo(80, 3);
      await seek(result, 1.5);
      expect(xOfBar(result)).toBeCloseTo(10, 3);
      expect(builds).toBe(1);
      expect(layerCount()).toBe(1);

      // when: playback crosses the end of the action
      await seek(result, 5.8);
      await playOn(result, 6);

      // then
      expect(read(result)).toBe(authored);
      expect(layerCount()).toBe(0);
      expect(errors).toEqual([]);
    }
  );

  test('given sequential and staggered steps, when a position is reached by playback, by a direct seek and by a backward seek, then the styles are equal', async () => {
    // inside each step, on their borders, in the gap and in the rest at the end
    const positions = [2, 2.4, 2.9, 3, 3.4, 4, 4.5, 5.5, 6, 6.3, 6.8, 7, 7.2];
    const pictures = new Set<string>();
    for (const position of positions) {
      const shown: Record<string, string> = {};
      for (const [name, walk] of PATHS) {
        const result = create();
        await result.engine.init();
        await walk(result, position);
        shown[name] = read(result);
        expect(result.errors).toEqual([]);
        await harness.destroy(result);
      }
      const direct = shown['a direct seek'];
      expect({position, shown}).toEqual({
        position,
        shown: Object.fromEntries(PATHS.map(([name]) => [name, direct])),
      });
      pictures.add(direct);
    }

    // the steps were really seen: only the gap (6 and 6.3) and the rest (7 and
    // 7.2) show the same twice
    expect(pictures.size).toBe(positions.length - 2);
    expect(callback).not.toHaveBeenCalled();
  });

  test('given a choreography that is shorter or longer than its action, when the action goes on, then the shorter one rests at its end and the longer one is cut off', async () => {
    // given: the steps take 5 seconds
    const short = create();
    const long = create({actions: [{...INTRO, end: 4.5}]});
    const authored = [];
    for (const result of [short, long]) {
      await result.engine.init();
      authored.push(read(result));
    }

    // when
    await seek(short, 7.5);
    await seek(long, 4.4);

    // then: the last step is over in the one and never starts in the other
    const resting = find(short, '.chart').style.backgroundColor;
    expect(resting).toBe('rgb(200, 100, 0)');
    expect(xOfBar(short)).toBeCloseTo(20, 3);
    expect(find(long, '.chart').style.backgroundColor).toBe('rgb(0, 0, 0)');

    // when
    await seek(short, 8);
    await seek(long, 4.5);

    // then
    expect([read(short), read(long)]).toEqual(authored);
  });

  describe('with a tween in an overlapping action on an element inside', () => {
    const fade = (start: number, end: number): ITweenActionSpec => ({
      name: 'Fade',
      start,
      end,
      selector: '.a',
      to: {opacity: 0, ease: 'none'},
    });

    test.each([
      [
        'choreography',
        {...INTRO, start: 1, end: 6},
        fade(3, 9),
        "tween: the choreography of action 'Intro' and the tween of action 'Fade'",
      ],
      [
        'tween',
        fade(1, 6),
        {...INTRO, start: 3, end: 9},
        "runChoreography: the tween of action 'Fade' and the choreography of action 'Intro'",
      ],
    ])(
      'given the %s starts first, then it is shown on every path until it ends, and the pair is reported once',
      async (_which, first, second, message) => {
        // given
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const position = 4.5;
        const firstAlone = await readStraight({actions: [first]}, position);
        const secondAlone = await readStraight({actions: [second]}, 7);
        expect(firstAlone).not.toBe(
          await readStraight({actions: [second]}, position)
        );

        for (const [name, walk] of PATHS.slice(0, 3)) {
          const result = create({actions: [first, second]});
          await result.engine.init();

          // when: both are active
          await walk(result, position);

          // then: nothing of the other one is on the page
          expect({name, html: read(result)}).toEqual({name, html: firstAlone});
          expect(layerCount()).toBe(1);
          expect(result.errors.map(({message}) => message)).toEqual([
            expect.stringContaining(message),
          ]);

          // when: the first action ends
          await walk(result, 7);

          // then: the other one is shown as if it had been alone
          expect({name, html: read(result)}).toEqual({name, html: secondAlone});
          expect(layerCount()).toBe(1);
          expect(result.errors).toHaveLength(1);
          await harness.destroy(result);
        }
      }
    );

    test('given only the later action is active, when a seek goes back to where both are, then the earlier one takes over', async () => {
      // given
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const first = fade(1, 6);
      const second = {...INTRO, start: 3, end: 9};
      const expected = await readStraight({actions: [first]}, 4.5);
      const result = create({actions: [first, second]});
      await result.engine.init();
      const authored = read(result);
      await seek(result, 8);
      expect(result.errors).toEqual([]);

      // when
      await seek(result, 4.5);

      // then
      expect(read(result)).toBe(expected);
      expect(layerCount()).toBe(1);
      expect(result.errors).toHaveLength(1);

      // and nothing is left of either
      await seek(result, 0.5);
      expect(read(result)).toBe(authored);
      expect(layerCount()).toBe(0);
    });

    test('given a tween on an element outside the selected one, when both are active, then both are shown', async () => {
      const result = create({
        actions: [INTRO, {...fade(1, 9), selector: '.outside'}],
      });
      await result.engine.init();

      await seek(result, 5);

      expect(Number(find(result, '.outside').style.opacity)).toBeCloseTo(0.5);
      expect(xOfBar(result)).toBeGreaterThan(0);
      expect(layerCount()).toBe(2);
      expect(result.errors).toEqual([]);
    });
  });

  test.each(['stop', 'switchTimeline', 'destroy'] as const)(
    'given %s during the action, then the element subtree is restored and no GSAP animation is left',
    async how => {
      // given
      const result = create({otherTimeline: true});
      const {engine, errors} = result;
      await engine.init();
      const chart = find(result, '.chart');
      const authored = chart.outerHTML;
      await engine.start();
      await harness.advanceTicks(45);
      harness.flushFrame();
      expect(chart.outerHTML).not.toBe(authored);
      expect(layerCount()).toBe(1);

      // when
      if (how === 'stop') {
        await engine.stop();
      } else if (how === 'switchTimeline') {
        await engine.switchTimeline('other');
      } else {
        await harness.destroy(result);
      }

      // then: without a frame
      expect(chart.outerHTML).toBe(authored);
      expect(gsap.globalTimeline.getChildren()).toEqual([]);
      harness.flushFrame();
      expect(chart.outerHTML).toBe(authored);
      expect(callback).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    }
  );

  test('given a looping timeline, when it wraps 20 times, then every wrap shows the start and no layer is left behind', async () => {
    // given: one action over the whole second and one without an end
    const result = create({
      duration: 1,
      loop: true,
      actions: [
        {...MOVE, start: 0, end: 1},
        {
          name: 'Open',
          start: 0,
          selector: '.outside',
          choreography: 'Fade',
        },
      ],
    });
    const {engine, services, errors} = result;
    await engine.init();
    await engine.start();

    // when
    const atWrap: Array<{x: number; open: string}> = [];
    let maxLayers = 0;
    for (let wrap = 0; wrap < 20; wrap++) {
      for (let tick = 0; tick < 10; tick++) {
        await harness.advanceTicks(1);
        harness.flushFrame();
        maxLayers = Math.max(maxLayers, layerCount());
      }
      atWrap.push({
        x: xOfBar(result),
        open: find(result, '.outside').style.opacity,
      });
    }

    // then: the covered action is built again, the open one is not
    expect(atWrap).toEqual(Array(20).fill({x: 0, open: '0'}));
    expect(maxLayers).toBe(2);
    expect(getTweenRegistry(services).bindingCount).toBe(2);
    expect(builds).toBe(22);
    expect(errors).toEqual([]);
  });

  test('given a build that throws, when its action starts, then the engine reports the operation and the choreography, the elements are restored and the timeline goes on', async () => {
    // given
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = create({
      actions: [
        {...INTRO, name: 'Fails', start: 1, end: 3, choreography: 'Broken'},
        {...MOVE, start: 4, end: 9},
      ],
    });
    const {engine} = result;
    const failures: IEngineActionError[] = [];
    engine.on('error', error => failures.push(error));
    await engine.init();
    const authored = read(result);

    // when
    await playOn(result, 2);

    // then
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({
      actionName: 'Fails',
      phase: 'start',
      operationSystemName: 'runChoreography',
      cause: expect.objectContaining({
        message:
          "runChoreography: choreography 'Broken' could not be built: no data",
      }),
    });
    expect(read(result)).toBe(authored);
    expect(gsap.globalTimeline.getChildren()).toEqual([]);

    // when
    await playOn(result, 6.5);

    // then
    expect(xOfBar(result)).toBeCloseTo(50, 3);
    expect(failures).toHaveLength(1);
  });

  test('given a misspelled choreography, when its action starts, then the engine reports the closest name', async () => {
    // given
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = create({
      actions: [{...INTRO, choreography: 'ChartIntor'}],
    });
    const failures: IEngineActionError[] = [];
    result.engine.on('error', error => failures.push(error));
    await result.engine.init();

    // when
    await seek(result, 3);

    // then
    expect(failures).toHaveLength(1);
    expect((failures[0].cause as Error).message).toMatch(
      /^runChoreography: .*'ChartIntor'.*'ChartIntro'/
    );
  });

  test.each([['paused'], ['playing']])(
    'given a %s engine, when the language changes and a label that listens later replaces its text, then the next frame shows the picture of a new engine with that text',
    async state => {
      // given
      const spec = {actions: [{...MOVE, choreography: 'Measured'}]};
      const short = '<strong>Sales</strong>';
      const long = '<strong>Sales per quarter</strong>';
      const translate = (result: ICreated, html: string) => {
        find(result, '.b').innerHTML = html;
      };
      const result = create(spec);
      await result.engine.init();
      translate(result, short);
      await playOn(result, 3.5);
      expect(xOfBar(result)).toBeCloseTo(25, 3);
      if (state === 'playing') {
        await result.engine.start();
      }
      // the listeners of a label run after those of the choreography here
      result.eventbus.on('language-change', () => translate(result, long));

      // when
      result.eventbus.broadcast('language-change', ['en-US']);
      harness.flushFrame();

      // then
      const fresh = create(spec);
      await fresh.engine.init();
      translate(fresh, long);
      await seek(fresh, 3.5);
      expect(xOfBar(result)).toBeCloseTo(85, 3);
      expect(read(result)).toBe(read(fresh));
      expect(find(result, 'strong').style.opacity).toBe('0.5');

      // when: the action ends
      await seek(result, 9);

      // then: only the text is new
      expect(find(result, '.b').innerHTML).toMatch(
        /^<strong( style="")?>Sales per quarter<\/strong>$/
      );
      expect(find(result, '.a').style.transform).toBe('');
      expect(result.errors).toEqual([]);
    }
  );

  test('given text and classes that change inside the element during the action, when the action ends, then those changes stay', async () => {
    // given
    const result = create();
    await result.engine.init();
    await seek(result, 3);
    const bar = find(result, '.a');

    // when
    bar.textContent = 'translated';
    bar.classList.add('active');
    await seek(result, 9);

    // then
    expect(bar.outerHTML).toBe(
      '<p class="bar a active" style="opacity: 0.8; color: red;">translated</p>'
    );
    expect(layerCount()).toBe(0);
  });
});
