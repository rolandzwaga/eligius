import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import type {TOperation} from '@operation/types.ts';
import {
  createTweenConfiguration,
  createTweenEngineHarness,
  type ITweenActionSpec,
  type ITweenConfigurationSpec,
  type ITweenEngineHarness,
} from '@test/fixtures/tween-engine-factory.ts';
import {RafPositionSource} from '@timelineproviders/position-sources/raf-position-source.ts';
import {getImportedGsap, importGsap} from '@util/gsap/gsap-loader.ts';
import {getTweenRegistry} from '@util/gsap/tween-registry.ts';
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
import type {IEngineFactoryOptions, IEngineFactoryResult} from '@/types.ts';

/**
 * Position-bound tweens end to end: factory-built engines (real
 * EngineFactory, importer, resolver and RafPositionSource) run the `tween`
 * operation against the real gsap package. The fake page clock and the manual
 * display frames come from `createTweenEngineHarness`.
 *
 * The rows of the I1 semantics table (specs/010-gsap-integration/roadmap.md)
 * that jsdom can show are covered here; the others are in the browser
 * checklist.
 */

const ROOT = 'tween-root';
const AUTHORED = 'opacity: 0.8;';
const LAYOUT =
  '<p class="box" style="opacity: 0.8"></p><p class="other"></p><p class="third"></p>';

/** Over [2,6): opacity from the authored 0.8 to 0 and x from 0 to 100 */
const SHOW: ITweenActionSpec = {
  name: 'Show',
  start: 2,
  end: 6,
  selector: '.box',
  to: {opacity: 0, x: 100, ease: 'none'},
};

function showOpacity(position: number): number {
  return 0.8 * (1 - (position - 2) / 4);
}

function showX(position: number): number {
  return (100 * (position - 2)) / 4;
}

function opacityOf(element: HTMLElement): number {
  return Number(element.style.opacity);
}

/** The x of the inline transform, NaN without one */
function xOf(element: HTMLElement): number {
  const match = /translate(?:3d)?\((-?[\d.e-]+)px/.exec(
    element.style.transform
  );
  return match ? Number(match[1]) : Number.NaN;
}

/** The inline style as a map, so the order of the properties does not count */
function styleOf(element: HTMLElement): Record<string, string> {
  const style: Record<string, string> = {};
  for (let i = 0; i < element.style.length; i++) {
    const name = element.style.item(i);
    style[name] = element.style.getPropertyValue(name);
  }
  return style;
}

/** The tween layers GSAP holds: one paused timeline each */
function layerCount(): number {
  return gsap.globalTimeline.getChildren(false).length;
}

let harness: ITweenEngineHarness;
/** What the tweens reported to the eventbus */
let errors: Error[];

function setUp(): void {
  harness = createTweenEngineHarness();
  errors = [];
}

async function tearDown(): Promise<void> {
  await harness.cleanup();
  $('.tween-root').remove();
  history.replaceState(null, '', '#');
  if (gsap.globalTimeline.getChildren().length > 0) {
    throw new Error('the test left GSAP animations behind');
  }
}

/** Adds the container element and creates an engine that is not initialised */
function create(
  spec: Partial<ITweenConfigurationSpec> = {},
  options: IEngineFactoryOptions = {},
  operations: Record<string, TOperation<any>> = {}
): IEngineFactoryResult {
  const rootId = spec.rootId ?? ROOT;
  $(`<div id="${rootId}" class="tween-root"></div>`).appendTo(document.body);
  return harness.createEngine(
    createTweenConfiguration({
      rootId,
      layout: LAYOUT,
      actions: [SHOW],
      ...spec,
    }),
    {
      eventbus: new Eventbus({
        onHandlerError: error => errors.push(error as Error),
      }),
      ...options,
    },
    new EligiusResourceImporter({operations})
  );
}

function find(selector: string, rootId = ROOT): HTMLElement {
  return document.querySelector<HTMLElement>(`#${rootId} ${selector}`)!;
}

function box(rootId = ROOT): HTMLElement {
  return find('.box', rootId);
}

describe('GSAP tweens before GSAP is imported (integration)', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('given loadGsap in initActions and a deep link, when init resolves and the navigation settles, then the tween state is right before the first frame', async () => {
    // given: nothing imported GSAP yet, so only loadGsap makes it available
    expect(getImportedGsap()).toBeUndefined();
    history.replaceState(null, '', '#/middle');
    const {engine} = create(
      {
        loadGsap: true,
        routes: [{name: 'middle', timelineUri: 'main', position: 3}],
      },
      {routeHistory: true}
    );

    // when: the deep link is the transport command right after init
    await engine.init();
    await harness.settle();

    // then: no frame ran yet
    expect(engine.position).toBe(3);
    expect(engine.currentRoute?.name).toBe('middle');
    expect(opacityOf(box())).toBeCloseTo(showOpacity(3), 4);
    expect(xOf(box())).toBeCloseTo(showX(3), 3);
    const beforeFrame = styleOf(box());

    harness.flushFrame();
    expect(styleOf(box())).toEqual(beforeFrame);
    expect(errors).toEqual([]);
  });
});

describe('GSAP tweens (integration)', () => {
  beforeAll(async () => {
    await importGsap();
  });
  beforeEach(setUp);
  afterEach(tearDown);

  /** A playing engine whose last tick and frame were at `position` */
  async function playTo(
    position: number,
    spec?: Partial<ITweenConfigurationSpec>
  ) {
    const result = create(spec);
    await result.engine.init();
    await result.engine.start();
    await harness.advanceTicks(Math.round(position * 10));
    harness.flushFrame();
    return result;
  }

  test('given playback to 3.2 s and a direct seek to 3.2 s, then the element has the same inline style', async () => {
    // given
    const played = create({rootId: 'played'});
    const sought = create({rootId: 'sought'});
    await played.engine.init();
    await sought.engine.init();
    // before the action: the authored style
    expect(box('played').style.cssText).toBe(AUTHORED);

    // when
    await played.engine.start();
    await harness.advanceTicks(32);
    harness.flushFrame();
    await sought.engine.seek(3.2);
    // a tween is right when it is bound, before any frame
    const beforeFrame = styleOf(box('sought'));
    harness.flushFrame();

    // then
    expect(played.engine.position).toBeCloseTo(3.2, 9);
    expect(sought.engine.position).toBe(3.2);
    expect(styleOf(box('played'))).toEqual(styleOf(box('sought')));
    expect(styleOf(box('sought'))).toEqual(beforeFrame);
    expect(opacityOf(box('played'))).toBeCloseTo(showOpacity(3.2), 4);
    expect(xOf(box('played'))).toBeCloseTo(showX(3.2), 3);
    expect(layerCount()).toBe(2);
    expect(errors).toEqual([]);
  });

  test('given a playing engine, when frames run between ticks, a pause and a resume, then every frame shows the exact position', async () => {
    // given
    const {engine} = await playTo(3);

    // when: five frames per tick
    const seen: number[] = [];
    for (let i = 1; i <= 5; i++) {
      await harness.advance(20);
      harness.flushFrame();
      seen.push(opacityOf(box()));
    }

    // then
    expect(seen).toEqual([
      expect.closeTo(showOpacity(3.02), 4),
      expect.closeTo(showOpacity(3.04), 4),
      expect.closeTo(showOpacity(3.06), 4),
      expect.closeTo(showOpacity(3.08), 4),
      expect.closeTo(showOpacity(3.1), 4),
    ]);

    // when: paused between two ticks
    await harness.advance(20);
    engine.pause();
    harness.flushFrame();

    // then: the exact paused position, also while time goes by
    expect(engine.position).toBeCloseTo(3.12, 9);
    expect(opacityOf(box())).toBeCloseTo(showOpacity(3.12), 4);
    expect(xOf(box())).toBeCloseTo(showX(3.12), 3);
    const paused = styleOf(box());
    const gsapFrame = gsap.ticker.frame;
    for (let i = 0; i < 3; i++) {
      await harness.advance(100);
      // GSAP's own clock goes on: it does not move a tween
      gsap.ticker.tick();
      harness.flushFrame();
    }
    expect(gsap.ticker.frame).toBeGreaterThan(gsapFrame);
    expect(styleOf(box())).toEqual(paused);

    // when: resumed
    await engine.start();
    await harness.advance(100);
    harness.flushFrame();

    // then
    expect(opacityOf(box())).toBeCloseTo(showOpacity(3.22), 4);
    expect(layerCount()).toBe(1);
    expect(errors).toEqual([]);
  });

  test('given a paused engine, when seeking backwards inside the action, then the style is that of the target position', async () => {
    // given
    const {engine} = await playTo(5);
    engine.pause();
    await harness.settle();
    harness.flushFrame();
    expect(opacityOf(box())).toBeCloseTo(showOpacity(5), 4);

    // when
    await engine.seek(3);
    harness.flushFrame();

    // then
    expect(engine.position).toBe(3);
    expect(opacityOf(box())).toBeCloseTo(showOpacity(3), 4);
    expect(xOf(box())).toBeCloseTo(showX(3), 3);
    expect(layerCount()).toBe(1);
    expect(errors).toEqual([]);
  });

  test.each([
    ['past its end', 7],
    ['before its start', 1],
  ])(
    'given a seek out of the action to %s, when seek() resolves, then the element has its authored style, also after the next frame',
    async (_where, target) => {
      // given
      const {engine} = await playTo(5);
      engine.pause();
      await harness.settle();
      harness.flushFrame();

      // when
      await engine.seek(target);

      // then: no frame was needed
      expect(box().style.cssText).toBe(AUTHORED);
      expect(layerCount()).toBe(0);
      harness.flushFrame();
      expect(box().style.cssText).toBe(AUTHORED);
      expect(errors).toEqual([]);
    }
  );

  test('given an action shorter than one tick, when playback passes it, then its end operations see the authored style and no tween is left', async () => {
    // given: 3.02 and 3.05 lie between the ticks at 3.0 and 3.1
    const seen: string[] = [];
    const {engine} = create(
      {
        actions: [
          {...SHOW, start: 3.02, end: 3.05, endOperations: [['look', {}]]},
        ],
        customOperations: ['look'],
      },
      {},
      {
        look: data => {
          seen.push(box().style.cssText);
          return data;
        },
      }
    );
    await engine.init();
    await engine.start();

    // when
    await harness.advanceTicks(35);

    // then
    expect(seen).toEqual([AUTHORED]);
    expect(box().style.cssText).toBe(AUTHORED);
    expect(layerCount()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('given a seek over the action, when seek() resolves, then the element has its authored style and no tween is left', async () => {
    // given
    const {engine} = create();
    await engine.init();
    await engine.seek(1);
    harness.flushFrame();

    // when
    await engine.seek(7);
    harness.flushFrame();

    // then
    expect(box().style.cssText).toBe(AUTHORED);
    expect(layerCount()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('given an action with end operations, when a seek leaves the action, then the end operations see the authored element', async () => {
    // given
    const seen: string[] = [];
    const recordStyle: TOperation<{selectedElement: JQuery}> = data => {
      seen.push(data.selectedElement[0].style.cssText);
      return data;
    };
    const {engine} = create(
      {
        actions: [
          {
            ...SHOW,
            endOperations: [
              ['selectElement', {selector: '.box'}],
              ['recordStyle', {}],
            ],
          },
        ],
        customOperations: ['recordStyle'],
      },
      {},
      {recordStyle}
    );
    await engine.init();
    await engine.seek(4);
    expect(opacityOf(box())).toBeCloseTo(showOpacity(4), 4);

    // when
    await engine.seek(8);

    // then
    expect(seen).toEqual([AUTHORED]);
  });

  test('given back-to-back actions on one element, when playback crosses from one to the other, then the second starts from the authored state', async () => {
    // given: both tween the opacity, which is 0.8 in the layout
    const {engine} = await playTo(1, {
      actions: [
        {
          name: 'First',
          start: 0,
          end: 2,
          selector: '.box',
          to: {opacity: 0.2, ease: 'none'},
        },
        {
          name: 'Second',
          start: 2,
          end: 4,
          selector: '.box',
          to: {opacity: 0, ease: 'none'},
        },
      ],
    });
    expect(opacityOf(box())).toBeCloseTo(0.5, 4);

    // when: the tick at 2 ends First and starts Second
    await harness.advanceTicks(10);
    const atStart = opacityOf(box());
    harness.flushFrame();

    // then: from 0.8, not from the 0.2 that First ended with
    expect(engine.position).toBeCloseTo(2, 9);
    expect(atStart).toBeCloseTo(0.8, 4);
    expect(opacityOf(box())).toBeCloseTo(0.8, 4);
    await harness.advanceTicks(10);
    harness.flushFrame();
    expect(opacityOf(box())).toBeCloseTo(0.4, 4);
    expect(layerCount()).toBe(1);
    // the two never were active together, so there is no conflict
    expect(errors).toEqual([]);
  });

  test('given a seek that is superseded while a slow end operation of the previous action runs, when the next action on the same element starts, then its tween is built from the authored state', async () => {
    // given
    const {engine, services} = create({
      actions: [
        {
          name: 'First',
          start: 0,
          end: 2,
          selector: '.box',
          to: {opacity: 0.2, ease: 'none'},
          endOperations: [['wait', {milliseconds: 500}]],
        },
        {
          name: 'Second',
          start: 4,
          end: 8,
          selector: '.box',
          to: {opacity: 0, ease: 'none'},
        },
      ],
    });
    await engine.init();
    await engine.seek(1);
    harness.flushFrame();
    expect(opacityOf(box())).toBeCloseTo(0.5, 4);

    // when: the seek to 5 waits for the end operations of First
    const superseded = engine.seek(5);
    await harness.settle();
    // First ended: its tween is gone before its end operations finished
    expect(box().style.cssText).toBe(AUTHORED);
    const winning = engine.seek(6);
    await harness.advance(600);
    await Promise.allSettled([superseded, winning]);
    await harness.settle();

    // then: Second at 6 is half-way from 0.8 to 0
    expect(engine.position).toBe(6);
    expect(opacityOf(box())).toBeCloseTo(0.4, 4);
    harness.flushFrame();
    expect(opacityOf(box())).toBeCloseTo(0.4, 4);
    expect(getTweenRegistry(services).bindingCount).toBe(1);
    expect(layerCount()).toBe(1);
    expect(errors).toEqual([]);
  });

  test('given a looping timeline, when it wraps 100 times, then gsap.globalTimeline never holds more than the active tweens', async () => {
    // given: one action over the whole 0.5 s, one inside it, one without end
    const {engine, services} = create({
      duration: 0.5,
      loop: true,
      actions: [
        {
          name: 'Whole',
          start: 0,
          end: 0.5,
          selector: '.box',
          to: {opacity: 0, ease: 'none'},
        },
        {
          name: 'Inner',
          start: 0.2,
          end: 0.4,
          selector: '.other',
          to: {x: 10, ease: 'none'},
        },
        {
          name: 'Open',
          start: 0,
          selector: '.third',
          to: {x: 50, duration: 0.5, ease: 'none'},
        },
      ],
    });
    await engine.init();
    await engine.start();
    await harness.settle();
    harness.flushFrame();
    const registry = getTweenRegistry(services);

    // when
    let maxLayers = layerCount();
    let mismatches = 0;
    const atWrap: Array<{opacity: number; open: number; inner: string}> = [];
    for (let wrap = 0; wrap < 100; wrap++) {
      for (let tick = 0; tick < 5; tick++) {
        await harness.advance(100);
        harness.flushFrame();
        maxLayers = Math.max(maxLayers, layerCount());
        if (layerCount() !== registry.bindingCount) {
          mismatches++;
        }
      }
      // the fifth tick wrapped
      atWrap.push({
        opacity: opacityOf(box()),
        open: xOf(find('.third')),
        inner: find('.other').style.transform,
      });
    }

    // then: every wrap shows the state at 0
    expect(maxLayers).toBe(3);
    expect(mismatches).toBe(0);
    expect(layerCount()).toBe(2);
    expect(atWrap).toHaveLength(100);
    expect(atWrap.every(state => state.opacity === 0.8)).toBe(true);
    expect(atWrap.every(state => state.open === 0)).toBe(true);
    expect(atWrap.every(state => state.inner === '')).toBe(true);
    expect(errors).toEqual([]);
  }, 60_000);

  test('given a timeline that reaches its end, then the tween of an action that ends there is reverted and that of an action without end rests', async () => {
    // given
    const {engine} = await playTo(3.5, {
      duration: 4,
      actions: [
        {...SHOW, end: 4},
        {
          name: 'Rest',
          start: 3,
          selector: '.other',
          to: {x: 50, duration: 2, ease: 'none'},
        },
      ],
    });
    expect(layerCount()).toBe(2);
    const completed = vi.fn();
    engine.on('timelineComplete', completed);

    // when
    await harness.advanceTicks(10);
    harness.flushFrame();

    // then: the 'complete' frame showed the end of the timeline
    expect(completed).toHaveBeenCalledTimes(1);
    expect(engine.playState).toBe('stopped');
    expect(box().style.cssText).toBe(AUTHORED);
    expect(xOf(find('.other'))).toBeCloseTo(25, 3);
    expect(layerCount()).toBe(1);
    expect(errors).toEqual([]);
  });

  test.each(['stop', 'switchTimeline', 'destroy'] as const)(
    'given %s during the action, then the element is restored and gsap.globalTimeline has no children',
    async how => {
      // given
      const result = await playTo(3, {otherTimeline: true});
      const element = box();
      expect(opacityOf(element)).toBeCloseTo(showOpacity(3), 4);
      expect(layerCount()).toBe(1);

      // when
      if (how === 'stop') {
        await result.engine.stop();
      } else if (how === 'switchTimeline') {
        await result.engine.switchTimeline('other');
      } else {
        await harness.destroy(result);
      }

      // then: without a frame
      expect(element.style.cssText).toBe(AUTHORED);
      expect(gsap.globalTimeline.getChildren()).toHaveLength(0);
      harness.flushFrame();
      expect(element.style.cssText).toBe(AUTHORED);
      expect(errors).toEqual([]);
    }
  );

  test('given a seek that waits for a slow end operation, when frames are due meanwhile, then a bound tween keeps its picture and shows the target once the seek settled', async () => {
    // given: Slow [2.5,3.5) ends when the seek leaves it, Show stays active
    const {engine} = create({
      actions: [
        SHOW,
        {
          name: 'Slow',
          start: 2.5,
          end: 3.5,
          selector: '.other',
          to: {x: 10, ease: 'none'},
          endOperations: [['wait', {milliseconds: 500}]],
        },
      ],
    });
    await engine.init();
    await engine.seek(3);
    harness.flushFrame();
    const before = styleOf(box());
    expect(layerCount()).toBe(2);

    // when
    const seeking = engine.seek(5);
    await harness.settle();
    harness.flushFrame();

    // then: the tween of Slow is gone at once, that of Show did not move
    expect(find('.other').style.cssText).toBe('');
    expect(styleOf(box())).toEqual(before);
    expect(layerCount()).toBe(1);

    // when
    await harness.advance(600);
    await seeking;
    harness.flushFrame();

    // then
    expect(engine.position).toBe(5);
    expect(opacityOf(box())).toBeCloseTo(showOpacity(5), 4);
    expect(errors).toEqual([]);
  });

  test('given stop() of a playing engine with slow end operations, when the first action has ended, then the tween of the action behind it shows its start until its turn', async () => {
    // given
    const slowEnd: ITweenActionSpec['endOperations'] = [
      ['wait', {milliseconds: 300}],
    ];
    const {engine} = await playTo(4, {
      actions: [
        {...SHOW, endOperations: slowEnd},
        {
          name: 'Other',
          start: 2,
          end: 6,
          selector: '.other',
          to: {x: 40, ease: 'none'},
          endOperations: slowEnd,
        },
      ],
    });
    expect(xOf(box())).toBeCloseTo(50, 3);
    expect(xOf(find('.other'))).toBeCloseTo(20, 3);

    // when: the position is 0 at once, and the actions end one after
    // another, each after 300 ms
    const stopping = engine.stop();
    await harness.settle();
    harness.flushFrame();

    // then: one is restored, the other one shows its state at 0
    expect(layerCount()).toBe(1);
    const [ended, waiting] =
      box().style.cssText === AUTHORED
        ? [box(), find('.other')]
        : [find('.other'), box()];
    expect(ended.style.transform).toBe('');
    expect(xOf(waiting)).toBe(0);

    // when
    await harness.advance(700);
    await stopping;
    harness.flushFrame();

    // then
    expect(box().style.cssText).toBe(AUTHORED);
    expect(find('.other').style.cssText).toBe('');
    expect(layerCount()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('given a navigation that waits for a slow source, when an action starts on the old timeline meanwhile, then its tween is rendered at the position of that moment and it keeps following the old timeline while the navigation waits', async () => {
    // given: a route on 'other', whose source only initialises when released
    const {engine} = create({
      otherTimeline: true,
      routes: [{name: 'elsewhere', timelineUri: 'other', position: 0}],
      // the tick at 2 starts it 0.05 s late
      actions: [{...SHOW, start: 1.95, end: 5.95}],
    });
    await engine.init();
    let releaseInit = () => {};
    const initGate = new Promise<void>(resolve => {
      releaseInit = resolve;
    });
    const originalInit = RafPositionSource.prototype.init;
    const init = vi
      .spyOn(RafPositionSource.prototype, 'init')
      .mockImplementation(async function (this: RafPositionSource) {
        await initGate;
        return originalInit.call(this);
      });
    await engine.start();
    await harness.advanceTicks(15);
    harness.flushFrame();
    expect(box().style.cssText).toBe(AUTHORED);

    // when: the navigation waits, and the tick at 2 starts the action
    const navigating = engine.navigate('elsewhere');
    await harness.settle();
    expect(init).toHaveBeenCalledTimes(1);
    await harness.advanceTicks(5);

    // then: rendered for 2, not for its start at 1.95, before any frame
    expect(engine.currentTimelineUri).toBe('main');
    expect(xOf(box())).toBeCloseTo((100 * 0.05) / 4, 3);

    // when: frames go on while the navigation waits
    const seen: number[] = [];
    for (let i = 1; i <= 10; i++) {
      await harness.advance(20);
      harness.flushFrame();
      seen.push(xOf(box()));
    }

    // then
    expect(engine.currentTimelineUri).toBe('main');
    for (let i = 0; i < seen.length; i++) {
      expect(seen[i]).toBeCloseTo((100 * (0.05 + 0.02 * (i + 1))) / 4, 3);
    }

    // when: the source initialises and the navigation switches
    releaseInit();
    await navigating;
    await harness.settle();
    harness.flushFrame();

    // then
    expect(engine.currentTimelineUri).toBe('other');
    expect(box().style.cssText).toBe(AUTHORED);
    expect(layerCount()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('given two actions that tween the same property of one element, then the earlier one is shown, the other one from the moment the first ends, and the conflict is reported once', async () => {
    // given
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const {engine} = create({
      actions: [
        {
          name: 'Early',
          start: 0,
          end: 4,
          selector: '.box',
          to: {opacity: 0.2, ease: 'none'},
        },
        {
          name: 'Late',
          start: 2,
          end: 6,
          selector: '.box',
          to: {opacity: 0, ease: 'none'},
        },
      ],
    });
    await engine.init();

    // when: both are active
    await engine.seek(3);
    harness.flushFrame();

    // then: Early at 3 of its 4 seconds
    expect(opacityOf(box())).toBeCloseTo(0.8 - 0.6 * 0.75, 4);
    expect(layerCount()).toBe(1);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain("'Early' and 'Late'");

    // when: playback ends Early
    await engine.start();
    await harness.advanceTicks(15);
    harness.flushFrame();

    // then: Late at 2.5 of its 4 seconds, from the authored 0.8
    expect(engine.position).toBeCloseTo(4.5, 9);
    expect(opacityOf(box())).toBeCloseTo(0.8 * (1 - 2.5 / 4), 4);
    expect(layerCount()).toBe(1);
    expect(errors).toHaveLength(1);
  });

  test('given a tween that is built after the natural end because of a slow operation, when the next frame runs, then it shows the end of the timeline', async () => {
    // given: Open keeps the registry subscribed, so Late asks for no frame by
    // subscribing
    const {engine} = await playTo(9.5, {
      actions: [
        {
          name: 'Open',
          start: 0,
          selector: '.other',
          to: {x: 50, duration: 1, ease: 'none'},
        },
        {
          name: 'Late',
          start: 9,
          startOperations: [['wait', {milliseconds: 1500}]],
          selector: '.third',
          from: {autoAlpha: 0, duration: 0.5},
        },
      ],
    });

    // when: the timeline ends at 10 and Late binds at 10.5
    await harness.advanceTicks(6);
    harness.flushFrame();
    expect(engine.playState).toBe('stopped');
    expect(layerCount()).toBe(1);
    await harness.advanceTicks(8);
    expect(layerCount()).toBe(2);
    harness.flushFrame();

    // then
    expect(opacityOf(find('.third'))).toBe(1);
    expect(find('.third').style.visibility).not.toBe('hidden');
    expect(errors).toEqual([]);
  });

  test('given a tween of a shorthand and one of its longhands on one element, when playback passes both or a seek skips them, then they are never shown together and nothing is left', async () => {
    // given
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const actions: ITweenActionSpec[] = [
      {
        name: 'Margin',
        start: 0,
        end: 5,
        selector: '.third',
        to: {margin: 100, ease: 'none'},
      },
      {
        name: 'MarginLeft',
        start: 3,
        end: 8,
        selector: '.third',
        to: {marginLeft: 50, ease: 'none'},
      },
    ];
    const played = await playTo(6, {actions});
    const sought = create({rootId: 'sought', actions});
    await sought.engine.init();
    await sought.engine.seek(6);
    harness.flushFrame();

    // then
    expect(played.engine.position).toBeCloseTo(6, 9);
    expect(styleOf(find('.third'))).toEqual(styleOf(find('.third', 'sought')));
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain("'marginLeft'");

    // when
    await harness.advanceTicks(25);
    harness.flushFrame();

    // then
    expect(find('.third').style.cssText).toBe('');
  });

  test('given a tween of a color that the parent animates as well, when it has both from and to, then playback and a seek show the same', async () => {
    // given: with only `to` it would start from the parent's color at the
    // moment it is built, see README "Limits"
    const spec: Partial<ITweenConfigurationSpec> = {
      layout: '<div class="parent"><p class="child"></p></div>',
      actions: [
        {
          name: 'Parent',
          start: 0,
          end: 10,
          selector: '.parent',
          to: {color: 'rgb(200, 0, 0)', ease: 'none'},
        },
        {
          name: 'Child',
          start: 3,
          end: 8,
          selector: '.child',
          from: {color: 'rgb(0, 0, 0)'},
          to: {color: 'rgb(0, 0, 200)', ease: 'none'},
        },
      ],
    };

    // when
    await playTo(6, spec);
    const sought = create({...spec, rootId: 'sought'});
    await sought.engine.init();
    await sought.engine.seek(6);
    harness.flushFrame();

    // then
    expect(find('.child').style.color).toBe('rgb(0, 0, 120)');
    expect(find('.child', 'sought').style.color).toBe('rgb(0, 0, 120)');
    expect(errors).toEqual([]);
  });

  test('given an element that is removed during its action, when frames go on and the action ends, then nothing fails and the tween is released', async () => {
    // given
    await playTo(3);
    const element = box();

    // when
    element.remove();
    await harness.advanceTicks(10);
    harness.flushFrame();

    // then: GSAP keeps writing to the detached element
    expect(opacityOf(element)).toBeCloseTo(showOpacity(4), 4);
    expect(layerCount()).toBe(1);

    // when: the action ends at 6
    await harness.advanceTicks(25);
    harness.flushFrame();

    // then
    expect(element.style.cssText).toBe(AUTHORED);
    expect(layerCount()).toBe(0);
    expect(errors).toEqual([]);
  });

  test("given two engines on one page, when one is destroyed, then the other's tween stays", async () => {
    // given
    const first = create({rootId: 'first'});
    const second = create({rootId: 'second'});
    await first.engine.init();
    await second.engine.init();
    await first.engine.seek(3);
    await second.engine.seek(4);
    harness.flushFrame();
    expect(opacityOf(box('first'))).toBeCloseTo(showOpacity(3), 4);
    expect(opacityOf(box('second'))).toBeCloseTo(showOpacity(4), 4);
    expect(layerCount()).toBe(2);
    const kept = styleOf(box('second'));

    // when
    await harness.destroy(first);
    harness.flushFrame();

    // then
    expect(layerCount()).toBe(1);
    expect(styleOf(box('second'))).toEqual(kept);

    // and it still follows its engine
    await second.engine.seek(5);
    harness.flushFrame();
    expect(opacityOf(box('second'))).toBeCloseTo(showOpacity(5), 4);
    expect(errors).toEqual([]);
  });
});
