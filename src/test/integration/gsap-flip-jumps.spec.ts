import {ConfigurationFactory} from '@configuration/api/index.ts';
import type {IEngineConfiguration} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import type {TOperation} from '@operation/types.ts';
import {createFrameRecorder} from '@test/fixtures/frame-scheduler-factory.ts';
import {
  createFakeFlip,
  type IFakeFlip,
  type IFakeFlipElement,
} from '@test/fixtures/gsap-factory.ts';
import {
  createTweenConfiguration,
  createTweenEngineHarness,
  type ITweenEngineHarness,
  TWEEN_TICK,
} from '@test/fixtures/tween-engine-factory.ts';
import {importGsap} from '@util/gsap/gsap-loader.ts';
import type {IChoreographyContext} from '@util/gsap/types.ts';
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
import {
  createFlipJumps,
  type IJumpEngineLike,
  type TFlipOperations,
} from '@/recipes/gsap/flip-jumps.ts';
import type {IEngineFactoryResult} from '@/types.ts';

/**
 * The Flip recipe (`src/recipes/gsap/flip-jumps.ts`) end to end: factory-built
 * engines (real EngineFactory, importer, resolver and RafPositionSource) with
 * the manual frame scheduler, and a fake Flip that records what the DOM looked
 * like when the recipe called it. Whether a real flip looks right is for the
 * browser checklist (`specs/010-gsap-integration/browser-checklist.md`).
 *
 * The rows of the I5 semantics table (specs/010-gsap-integration/roadmap.md)
 * that jsdom can show are covered here.
 */

const ROOT = 'flip-root';
const LAYOUT =
  '<figure data-flip-id="photo" class="hero"></figure>' +
  '<p data-flip-id="title" class="title" style="opacity: 0.8"></p>' +
  '<p class="plain"></p>';

interface ILayoutAction {
  name: string;
  timeline: 'main' | 'other';
  start: number;
  end: number;
  /** Replace the photo with a new element that has the same `data-flip-id` */
  replace?: boolean;
  /** Tween the title to this opacity over the action, without easing */
  tweenOpacity?: number;
  /** Put the operation pair of the recipe around the change of the layout */
  flip?: boolean;
}

/**
 * `main`: Intro [0,4), Gallery [4,8), Finale [8,10). `other`: Appendix over
 * the whole timeline. Every action adds its name as a class to the photo
 * when it starts and removes it when it ends.
 */
const ACTIONS: ILayoutAction[] = [
  {name: 'Intro', timeline: 'main', start: 0, end: 4},
  {name: 'Gallery', timeline: 'main', start: 4, end: 8},
  {name: 'Finale', timeline: 'main', start: 8, end: 10},
  {name: 'Appendix', timeline: 'other', start: 0, end: 10},
];

const ROUTES = [
  {name: 'intro', timelineUri: 'main', position: 0},
  {name: 'gallery', timelineUri: 'main', position: 4},
  {name: 'finale', timelineUri: 'main', position: 8},
  {name: 'appendix', timelineUri: 'other', position: 2},
];

function createConfiguration(
  rootId: string,
  actions: ILayoutAction[]
): IEngineConfiguration {
  const stage = `#${rootId}-stage`;
  const factory = new ConfigurationFactory(undefined, {
    customOperations: [
      'enterLayout',
      'leaveLayout',
      'captureFlipState',
      'playFlip',
    ],
  });
  factory
    .init('en-US')
    .setContainerSelector(`#${rootId}`)
    .setLayoutTemplate(`<div id="${rootId}-stage">${LAYOUT}</div>`)
    .addTimeline('main', 'animation', 10, false, stage)
    .addTimeline('other', 'animation', 10, false, stage);
  factory
    .editTimelineProviderSettings()
    .addProvider('animation')
    .setPositionSourceByName('RafPositionSource', {tickInterval: TWEEN_TICK})
    .setContainer(stage);

  for (const action of actions) {
    const data = {layout: action.name, replace: action.replace === true};
    const editor = factory
      .createTimelineAction(action.timeline, action.name)
      .addDuration(action.start, action.end);
    // the names of host operations are not in the operation data types
    if (action.flip) {
      editor.addStartOperation('selectElement', {selector: stage});
      editor.addStartOperation('captureFlipState' as any, {} as any);
    }
    editor.addStartOperation('enterLayout' as any, data as any);
    if (action.flip) {
      editor.addStartOperation('playFlip' as any, {duration: 0.5} as any);
    }
    if (action.tweenOpacity !== undefined) {
      editor.addStartOperation('selectElement', {selector: '.title'});
      editor.addStartOperation('tween', {
        to: {opacity: action.tweenOpacity, ease: 'none'},
      });
    }
    editor.addEndOperation('leaveLayout' as any, data as any);
  }

  const configuration = factory.getConfiguration();
  configuration.routes = ROUTES;
  return configuration;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(settle => {
    resolve = settle;
  });
  return {promise, resolve};
}

/**
 * The subscriptions an engine still holds for whoever got `engine`: one
 * entry per `on()` and `onFrame()` call whose remover was not called yet.
 */
function trackSubscriptions(engine: IJumpEngineLike): {
  engine: IJumpEngineLike;
  open: Set<string>;
  framePhases: Array<string | undefined>;
} {
  const open = new Set<string>();
  const framePhases: Array<string | undefined> = [];
  let count = 0;
  const track = (name: string, remove: () => void) => {
    const key = `${name}#${count++}`;
    open.add(key);
    return () => {
      open.delete(key);
      remove();
    };
  };
  const on = ((event: any, handler: any) =>
    track(event, engine.on(event, handler))) as IJumpEngineLike['on'];
  return {
    open,
    framePhases,
    engine: {
      on,
      onFrame(handler, options) {
        framePhases.push(options?.phase);
        return track('frame', engine.onFrame(handler, options));
      },
      requestFrame: () => engine.requestFrame(),
      get engineRoot() {
        return engine.engineRoot;
      },
    },
  };
}

function names(open: Set<string>): string[] {
  return [...open].map(key => key.replace(/#\d+$/, '')).sort();
}

function classesOf(entries: readonly IFakeFlipElement[], flipId = 'photo') {
  return entries
    .filter(entry => entry.flipId === flipId)
    .map(entry => entry.className);
}

describe('Flip recipe across jumps (integration)', () => {
  let harness: ITweenEngineHarness;
  let fake: IFakeFlip;
  /** `enter <layout>` and `leave <layout>`, in the order they began */
  let log: string[];
  /** A layout in here finishes its `leaveLayout` only when resolved */
  let slowLeaves: Map<string, Promise<void>>;
  let errors: Error[];

  beforeAll(async () => {
    await importGsap();
  });

  beforeEach(() => {
    harness = createTweenEngineHarness();
    fake = createFakeFlip();
    log = [];
    slowLeaves = new Map();
    errors = [];
  });

  afterEach(async () => {
    slowLeaves.clear();
    await harness.cleanup();
    $('.flip-root').remove();
    if (gsap.globalTimeline.getChildren().length > 0) {
      throw new Error('the test left GSAP animations behind');
    }
  });

  function find(selector: string, rootId = ROOT): HTMLElement {
    return document.querySelector<HTMLElement>(`#${rootId} ${selector}`)!;
  }

  function photo(rootId = ROOT): HTMLElement {
    return find('[data-flip-id="photo"]', rootId);
  }

  function createOperations(rootId: string) {
    const enterLayout = vi.fn<TOperation<any>>(data => {
      log.push(`enter ${data.layout}`);
      if (data.replace) {
        const next = document.createElement('figure');
        next.setAttribute('data-flip-id', 'photo');
        next.className = 'hero replacement';
        photo(rootId).replaceWith(next);
      }
      photo(rootId).classList.add(data.layout);
      return data;
    });
    const leaveLayout = vi.fn<TOperation<any>>(data => {
      log.push(`leave ${data.layout}`);
      const leave = () => {
        photo(rootId).classList.remove(data.layout);
        return data;
      };
      const gate = slowLeaves.get(data.layout);
      return gate ? gate.then(leave) : leave();
    });
    return {enterLayout, leaveLayout};
  }

  /**
   * An initialised engine that rests at 1 s on `main`, inside Intro, with
   * the recipe not connected yet.
   */
  async function createEngineAt1(
    rootId = ROOT,
    actions: ILayoutAction[] = ACTIONS,
    recipeOperations: Partial<TFlipOperations> = {}
  ) {
    $(`<div id="${rootId}" class="flip-root"></div>`).appendTo(document.body);
    const operations = createOperations(rootId);
    const result = harness.createEngine(
      createConfiguration(rootId, actions),
      {
        eventbus: new Eventbus({
          onHandlerError: error => errors.push(error as Error),
        }),
      },
      new EligiusResourceImporter({
        operations: {...operations, ...recipeOperations},
      })
    );
    await result.engine.init();
    await result.engine.seek(1);
    await harness.settle();
    expect(photo(rootId).className).toBe('hero Intro');
    return {...result, operations};
  }

  /** Like {@link createEngineAt1}, with a recipe connected to the engine */
  async function createConnected(
    options: Partial<Parameters<typeof createFlipJumps>[0]> = {},
    actions: ILayoutAction[] = ACTIONS
  ) {
    const flip = createFlipJumps({Flip: fake, ...options});
    const result = await createEngineAt1(ROOT, actions, flip.operations);
    const tracked = trackSubscriptions(result.engine);
    const disconnect = flip.connect(tracked.engine);
    return {...result, tracked, disconnect};
  }

  async function destroy(result: IEngineFactoryResult): Promise<void> {
    await harness.destroy(result);
  }

  describe('a jump that completes', () => {
    test('given a same-timeline navigation, then getState saw the old DOM and Flip.from ran in the overlay phase of the first frame after the jump with newly queried targets', async () => {
      // given
      const {engine, tracked} = await createConnected({
        vars: {duration: 0.5, absolute: true},
      });
      const frames = createFrameRecorder();
      engine.onFrame(frames.handler, {phase: 'render'});
      harness.flushFrame();
      frames.frames.length = 0;
      const title = find('.title');
      const oldPhoto = photo();

      // when
      await engine.navigate('gallery');

      // then: one picture, of the layout before the jump, and no flip yet
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.states[0].elements.map(entry => entry.element)).toEqual([
        oldPhoto,
        title,
      ]);
      expect(classesOf(fake.states[0].elements)).toEqual(['hero Intro']);
      expect(photo().className).toBe('hero Gallery');
      expect(fake.from).not.toHaveBeenCalled();
      expect(tracked.framePhases).toEqual(['overlay']);

      // when: the first frame after the jump
      harness.flushFrame();

      // then: the flip started after the render phase of that frame
      expect(frames.frames).toHaveLength(1);
      expect(fake.from).toHaveBeenCalledTimes(1);
      const run = fake.runs[0];
      expect(run.state).toBe(fake.states[0]);
      expect(run.vars).toMatchObject({duration: 0.5, absolute: true});
      expect(run.vars.targets).toEqual([photo(), title]);
      expect(classesOf(run.targets)).toEqual(['hero Gallery']);
      expect(names(tracked.open)).toEqual([
        'destroyed',
        'jumpEnd',
        'jumpStart',
      ]);

      // and later frames start no other flip
      engine.requestFrame();
      harness.flushFrame();
      expect(frames.frames).toHaveLength(2);
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(run.animation.calls).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('given no other frame subscriber, when a navigation completes, then the flip still runs in the next frame and nothing stays scheduled', async () => {
      const {engine} = await createConnected();

      await engine.navigate('gallery');
      expect(harness.manual.pending()).toBe(1);
      harness.flushFrame();

      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(harness.manual.pending()).toBe(0);
    });

    test('given a navigation to the current route, then a flip runs', async () => {
      const {engine} = await createConnected();
      await engine.navigate('gallery');
      harness.flushFrame();
      expect(fake.from).toHaveBeenCalledTimes(1);

      await engine.navigate('gallery');
      harness.flushFrame();

      expect(fake.getState).toHaveBeenCalledTimes(2);
      expect(fake.from).toHaveBeenCalledTimes(2);
      expect(fake.runs[1].state).toBe(fake.states[1]);
      expect(classesOf(fake.runs[1].targets)).toEqual(['hero Gallery']);
    });

    test('given a route on another timeline, then the capture was made before the old end operations', async () => {
      // given
      const {engine, operations} = await createConnected();
      operations.leaveLayout.mockClear();

      // when
      await engine.navigate('appendix');

      // then
      expect(engine.currentTimelineUri).toBe('other');
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.states[0].elements)).toEqual(['hero Intro']);
      expect(operations.leaveLayout).toHaveBeenCalledTimes(1);
      expect(fake.getState.mock.invocationCallOrder[0]).toBeLessThan(
        operations.leaveLayout.mock.invocationCallOrder[0]
      );
      expect(fake.from).not.toHaveBeenCalled();

      // when
      harness.flushFrame();

      // then: the new timeline's starts were measured
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Appendix']);
      expect(log.slice(-2)).toEqual(['leave Intro', 'enter Appendix']);
    });

    test('given slow end operations on the old timeline, when navigating to a route on another timeline, then the flip waits for them and the new starts', async () => {
      const {engine} = await createConnected();
      const gate = deferred();
      slowLeaves.set('Intro', gate.promise);

      const navigation = engine.navigate('appendix');
      await harness.settle();
      harness.flushFrame();

      // the old timeline is still being left: one picture, no flip
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).not.toHaveBeenCalled();

      gate.resolve();
      await navigation;
      harness.flushFrame();

      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Appendix']);
    });

    test('given switchTimeline, then a flip runs with the default kinds', async () => {
      const {engine} = await createConnected();

      await engine.switchTimeline('other', 3);
      harness.flushFrame();

      expect(classesOf(fake.states[0].elements)).toEqual(['hero Intro']);
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Appendix']);
    });

    test("given a tween bound by the target route's action, when the flip frame runs, then the tween's value was already rendered", async () => {
      // given: Gallery fades the title from 0.8 to 0 over [4,8)
      const actions = ACTIONS.map(action =>
        action.name === 'Gallery' ? {...action, tweenOpacity: 0} : action
      );
      const {engine} = await createConnected({}, actions);
      const title = find('.title');
      const frames = createFrameRecorder();
      engine.onFrame(frames.handler, {phase: 'update'});
      await engine.start();
      harness.flushFrame();
      frames.frames.length = 0;

      // when: the engine plays on from the route, and the frame comes later
      await engine.navigate('gallery');
      await harness.advance(250);
      harness.flushFrame();

      // then: Flip measured the title as the tween left it in this frame
      const position = frames.frames.at(-1)!.position;
      expect(position).toBeGreaterThan(4.2);
      const expected = 0.8 * (1 - (position - 4) / 4);
      expect(Number(title.style.opacity)).toBeCloseTo(expected, 4);
      expect(fake.from).toHaveBeenCalledTimes(1);
      const measured = fake.runs[0].targets.find(
        entry => entry.element === title
      )!;
      expect(measured.style).toBe(title.getAttribute('style'));
      // the picture before the jump had the authored opacity
      expect(
        fake.states[0].elements.find(entry => entry.element === title)!.style
      ).toBe('opacity: 0.8');
      expect(errors).toEqual([]);
    });

    test('given a language change before the flip frame, when the frame runs, then the tweens are built again first and the flip starts once', async () => {
      const actions = ACTIONS.map(action =>
        action.name === 'Gallery' ? {...action, tweenOpacity: 0} : action
      );
      const {engine, eventbus} = await createConnected({}, actions);
      const title = find('.title');
      // the configuration has no locales, which the locale adapter mentions
      vi.spyOn(console, 'warn').mockImplementation(() => {});

      await engine.navigate('gallery');
      await engine.seek(6);
      eventbus.broadcast('language-change', ['en-US']);
      harness.flushFrame();

      expect(Number(title.style.opacity)).toBeCloseTo(0.4, 4);
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(
        fake.runs[0].targets.find(entry => entry.element === title)!.style
      ).toBe(title.getAttribute('style'));
      expect(errors).toEqual([]);
    });

    test('given a running flip that resizes a wrapper with a choreography inside, when the language changes and the host finishes the flips, then the choreography measures the final size', async () => {
      // given: a choreography that measures the wrapper of its element, and a
      // Flip that gives the wrapper an animated width
      const widths: string[] = [];
      class Measured {
        build({gsap: core, element}: IChoreographyContext<typeof gsap>) {
          const {width} = element.parentElement!.style;
          widths.push(width);
          return core.to(element, {x: 10, duration: 1});
        }
      }
      const from = fake.from.getMockImplementation()!;
      fake.from.mockImplementation((state, vars) => {
        for (const target of vars!.targets as HTMLElement[]) {
          target.style.width = '100px';
        }
        return from(state, vars);
      });
      $(`<div id="${ROOT}" class="flip-root"></div>`).appendTo(document.body);
      const {engine, eventbus} = harness.createEngine(
        createTweenConfiguration({
          rootId: ROOT,
          layout:
            '<div class="card" data-flip-id="card" style="width: 300px"><p class="name"></p></div>',
          actions: [
            {
              name: 'Name',
              start: 4,
              end: 8,
              selector: '.name',
              choreography: 'Measured',
            },
          ],
          routes: [{name: 'name', timelineUri: 'main', position: 5}],
        }),
        {},
        new EligiusResourceImporter({choreographies: {Measured}})
      );
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await engine.init();
      const flip = createFlipJumps({Flip: fake});
      flip.connect(engine);
      await engine.navigate('name');
      harness.flushFrame();
      expect(find('.card').style.width).toBe('100px');

      // when: the wiring the README shows
      eventbus.on('language-change', () => flip.finish());
      eventbus.broadcast('language-change', ['en-US']);
      harness.flushFrame();

      // then: built when the action started, and again after the change
      expect(widths).toEqual(['300px', '300px']);
      expect(fake.runs[0].animation.calls).toEqual(['progress(1)', 'kill()']);
    });

    test('given an element replaced by another with the same data-flip-id, then the new element is among the targets', async () => {
      // given
      const actions = ACTIONS.map(action =>
        action.name === 'Gallery' ? {...action, replace: true} : action
      );
      const {engine} = await createConnected({}, actions);
      const oldPhoto = photo();

      // when
      await engine.navigate('gallery');
      harness.flushFrame();

      // then
      const newPhoto = photo();
      expect(newPhoto).not.toBe(oldPhoto);
      expect(oldPhoto.isConnected).toBe(false);
      expect(fake.states[0].elements[0].element).toBe(oldPhoto);
      const targets = fake.runs[0].vars.targets as Element[];
      expect(targets).toContain(newPhoto);
      expect(targets).not.toContain(oldPhoto);
      expect(classesOf(fake.runs[0].targets)).toEqual([
        'hero replacement Gallery',
      ]);
    });
  });

  describe('the kinds option', () => {
    test('given a plain seek with the default kinds, then nothing is captured', async () => {
      const {engine, tracked} = await createConnected();

      await engine.seek(5);
      harness.flushFrame();

      expect(photo().className).toBe('hero Gallery');
      expect(fake.getState).not.toHaveBeenCalled();
      expect(fake.from).not.toHaveBeenCalled();
      expect(tracked.framePhases).toEqual([]);
    });

    test('given kinds including seek, when seeking, then a flip runs', async () => {
      const {engine} = await createConnected({
        kinds: ['seek', 'navigate', 'switch'],
      });

      await engine.seek(5);
      harness.flushFrame();

      expect(classesOf(fake.states[0].elements)).toEqual(['hero Intro']);
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Gallery']);
    });

    test('given kinds with only navigate, when switching the timeline, then nothing is captured', async () => {
      const {engine} = await createConnected({kinds: ['navigate']});

      await engine.switchTimeline('other');
      harness.flushFrame();

      expect(fake.getState).not.toHaveBeenCalled();
      expect(fake.from).not.toHaveBeenCalled();
    });
  });

  describe('several jumps', () => {
    test('given three quick navigations, then one flip runs from the first capture', async () => {
      // given
      const {engine} = await createConnected();

      // when: every navigation settles before a frame could run
      await engine.navigate('gallery');
      await engine.navigate('finale');
      await engine.navigate('intro');

      // then
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).not.toHaveBeenCalled();
      expect(harness.manual.pending()).toBe(1);

      harness.flushFrame();
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(fake.runs[0].state).toBe(fake.states[0]);
      expect(classesOf(fake.states[0].elements)).toEqual(['hero Intro']);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Intro']);
      expect(log.at(-1)).toBe('enter Intro');

      harness.flushFrame();
      expect(fake.from).toHaveBeenCalledTimes(1);
    });

    test('given a navigation that supersedes another behind a slow end operation, then one flip runs from the first capture', async () => {
      // given
      const {engine} = await createConnected();
      const gate = deferred();
      slowLeaves.set('Intro', gate.promise);
      const jumps: string[] = [];
      engine.on('jumpStart', jump => jumps.push(`start ${jump.routeName}`));
      engine.on('jumpEnd', (jump, completed) =>
        jumps.push(`end ${jump.routeName} ${completed}`)
      );

      // when: the second click comes while Intro is still leaving
      const first = engine.navigate('gallery');
      await harness.settle();
      const second = engine.navigate('finale');
      await Promise.all([first, second]);
      await harness.settle();

      // then: the first jump gave up before the second one started, and the
      // picture is still the one from before the first click
      expect(jumps).toEqual([
        'start gallery',
        'end gallery false',
        'start finale',
        'end finale true',
      ]);
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).not.toHaveBeenCalled();

      gate.resolve();
      await harness.settle();
      harness.flushFrame();
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(fake.runs[0].state).toBe(fake.states[0]);
      expect(classesOf(fake.states[0].elements)).toEqual(['hero Intro']);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Finale']);
      expect(harness.manual.pending()).toBe(0);
    });

    test('given a second seek that supersedes the first behind a slow end operation, then one flip runs from the first capture', async () => {
      const {engine} = await createConnected({kinds: ['seek']});
      const gate = deferred();
      slowLeaves.set('Intro', gate.promise);

      const first = engine.seek(5);
      await harness.settle();
      const second = engine.seek(9);
      await harness.settle();
      gate.resolve();
      await Promise.all([first, second]);
      harness.flushFrame();

      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Finale']);
    });

    test('given a jump during a running flip, then the old flip is finished before the new picture is taken', async () => {
      // given
      const {engine} = await createConnected();
      await engine.navigate('gallery');
      harness.flushFrame();
      const running = fake.runs[0].animation;
      expect(running.calls).toEqual([]);
      const finishedAtCapture: boolean[] = [];
      const getState = fake.getState.getMockImplementation()!;
      fake.getState.mockImplementationOnce((targets, vars) => {
        finishedAtCapture.push(running.finished && running.killed);
        return getState(targets, vars);
      });

      // when
      await engine.navigate('finale');

      // then
      expect(running.calls).toEqual(['progress(1)', 'kill()']);
      expect(finishedAtCapture).toEqual([true]);

      harness.flushFrame();
      expect(fake.from).toHaveBeenCalledTimes(2);
      // the finished flip is left alone from then on
      await engine.navigate('intro');
      expect(running.calls).toEqual(['progress(1)', 'kill()']);
    });
  });

  describe('a jump that does not complete', () => {
    test('given a jump that ends with completed false, then the capture is dropped and Flip.from is not called', async () => {
      // given
      const {engine, tracked} = await createConnected();
      const gate = deferred();
      slowLeaves.set('Intro', gate.promise);
      const ended: boolean[] = [];
      engine.on('jumpEnd', (_jump, completed) => ended.push(completed));

      // when: stop() supersedes the navigation
      const navigation = engine.navigate('gallery');
      await harness.settle();
      expect(fake.getState).toHaveBeenCalledTimes(1);
      const stopped = engine.stop();
      gate.resolve();
      await Promise.all([navigation, stopped]);
      await harness.settle();
      harness.flushFrame();
      harness.flushFrame();

      // then
      expect(ended).toEqual([false]);
      expect(fake.from).not.toHaveBeenCalled();
      expect(names(tracked.open)).toEqual([
        'destroyed',
        'jumpEnd',
        'jumpStart',
      ]);
      expect(harness.manual.pending()).toBe(0);

      // and the next navigation takes a new picture
      slowLeaves.clear();
      await engine.navigate('finale');
      harness.flushFrame();
      expect(fake.getState).toHaveBeenCalledTimes(2);
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(fake.runs[0].state).toBe(fake.states[1]);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Finale']);
    });

    test('given a navigation superseded by a plain seek, then no flip runs', async () => {
      const {engine} = await createConnected();
      const gate = deferred();
      slowLeaves.set('Intro', gate.promise);

      const navigation = engine.navigate('gallery');
      await harness.settle();
      const seek = engine.seek(9);
      await harness.settle();
      gate.resolve();
      await Promise.all([navigation, seek]);
      harness.flushFrame();
      harness.flushFrame();

      expect(photo().className).toBe('hero Finale');
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).not.toHaveBeenCalled();
    });
  });

  describe('nothing to flip', () => {
    test('given no matching elements, then Flip is not called', async () => {
      const {engine, tracked} = await createConnected({
        selector: '[data-missing]',
      });

      await engine.navigate('gallery');
      harness.flushFrame();

      expect(fake.getState).not.toHaveBeenCalled();
      expect(fake.from).not.toHaveBeenCalled();
      expect(tracked.framePhases).toEqual([]);
      expect(harness.manual.pending()).toBe(0);
    });

    test('given a selector option, then only its elements inside the engine root are captured', async () => {
      // given: an element outside the engine root also matches
      const outside = $('<p class="plain flip-root"></p>').appendTo(
        document.body
      );
      const {engine} = await createConnected({selector: '.plain'});

      // when
      await engine.navigate('gallery');
      harness.flushFrame();

      // then
      expect(fake.states[0].elements.map(entry => entry.element)).toEqual([
        find('.plain'),
      ]);
      expect(fake.runs[0].vars.targets).toEqual([find('.plain')]);
      expect(fake.runs[0].vars.targets).not.toContain(outside[0]);
    });

    test('given two engines with a recipe each, when one navigates, then only its own elements are captured', async () => {
      // given
      const first = await createEngineAt1('flip-first');
      const second = await createEngineAt1('flip-second');
      const otherFake = createFakeFlip();
      createFlipJumps({Flip: fake}).connect(first.engine);
      createFlipJumps({Flip: otherFake}).connect(second.engine);

      // when
      await first.engine.navigate('gallery');
      harness.flushFrame();

      // then
      expect(fake.runs[0].vars.targets).toEqual([
        photo('flip-first'),
        find('.title', 'flip-first'),
      ]);
      expect(otherFake.getState).not.toHaveBeenCalled();
      expect(otherFake.from).not.toHaveBeenCalled();
      expect(photo('flip-second').className).toBe('hero Intro');
    });
  });

  describe('the operation pair in a timeline action', () => {
    const actions = ACTIONS.map(action =>
      action.name === 'Gallery' ? {...action, flip: true} : action
    );

    test('given playback that enters the action, when its start operations run, then the pair flips and destroy finishes it', async () => {
      // given
      const result = await createConnected({}, actions);
      expect(fake.getState).not.toHaveBeenCalled();

      // when
      await result.engine.start();
      await harness.advance(3200);

      // then
      expect(photo().className).toBe('hero Gallery');
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.states[0].elements)).toEqual(['hero']);
      expect(classesOf(fake.runs[0].targets)).toEqual(['hero Gallery']);
      expect(fake.runs[0].vars).toMatchObject({duration: 0.5});

      await destroy(result);
      expect(fake.runs[0].animation.calls.slice(-2)).toEqual([
        'progress(1)',
        'kill()',
      ]);
      expect(errors).toEqual([]);
    });

    test('given a seek into the action with the default kinds, when its start operations run, then nothing flips', async () => {
      const {engine} = await createConnected({}, actions);

      await engine.seek(5);
      harness.flushFrame();

      expect(photo().className).toBe('hero Gallery');
      expect(fake.getState).not.toHaveBeenCalled();
      expect(fake.from).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    });

    test('given a navigation into the action, when its start operations run, then only the flip of the jump runs', async () => {
      const {engine} = await createConnected({}, actions);

      await engine.navigate('gallery');
      expect(fake.from).not.toHaveBeenCalled();
      harness.flushFrame();

      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(classesOf(fake.states[0].elements)).toEqual(['hero Intro']);
      expect(fake.from).toHaveBeenCalledTimes(1);
      expect(errors).toEqual([]);
    });
  });

  describe('disconnect and destroy', () => {
    test('given disconnect while a capture is held, then no listener, frame handler or state is left', async () => {
      // given
      const {engine, tracked, disconnect} = await createConnected();
      const gate = deferred();
      slowLeaves.set('Intro', gate.promise);
      const navigation = engine.navigate('gallery');
      await harness.settle();
      expect(fake.getState).toHaveBeenCalledTimes(1);

      // when
      disconnect();
      gate.resolve();
      await navigation;
      harness.flushFrame();

      // then
      expect(tracked.open.size).toBe(0);
      expect(fake.from).not.toHaveBeenCalled();
      expect(harness.manual.pending()).toBe(0);

      // and later jumps are ignored
      await engine.navigate('finale');
      harness.flushFrame();
      expect(fake.getState).toHaveBeenCalledTimes(1);
      expect(fake.from).not.toHaveBeenCalled();
      // calling it again does nothing
      expect(() => disconnect()).not.toThrow();
    });

    test('given disconnect while the flip frame is pending, then the frame handler is removed and no flip starts', async () => {
      const {engine, tracked, disconnect} = await createConnected();
      await engine.navigate('gallery');
      expect(names(tracked.open)).toContain('frame');

      disconnect();
      harness.flushFrame();

      expect(tracked.open.size).toBe(0);
      expect(fake.from).not.toHaveBeenCalled();
      expect(harness.manual.pending()).toBe(0);
    });

    test('given disconnect while a flip runs, then the flip is finished and nothing is left', async () => {
      const {engine, tracked, disconnect} = await createConnected();
      await engine.navigate('gallery');
      harness.flushFrame();
      const running = fake.runs[0].animation;

      disconnect();

      expect(running.calls).toEqual(['progress(1)', 'kill()']);
      expect(tracked.open.size).toBe(0);
      // a second disconnect does not finish it again
      disconnect();
      expect(running.calls).toEqual(['progress(1)', 'kill()']);
    });

    test('given destroy while a capture is held, then no listener, frame handler or state is left', async () => {
      // given
      const result = await createConnected();
      const gate = deferred();
      slowLeaves.set('Intro', gate.promise);
      const navigation = result.engine.navigate('gallery');
      await harness.settle();
      expect(fake.getState).toHaveBeenCalledTimes(1);

      // when
      const destroyed = destroy(result);
      gate.resolve();
      await Promise.all([navigation, destroyed]);
      harness.flushFrame();

      // then
      expect(result.tracked.open.size).toBe(0);
      expect(fake.from).not.toHaveBeenCalled();
      expect(harness.manual.pending()).toBe(0);
      expect(errors).toEqual([]);
    });

    test('given destroy while a flip runs, then the flip is finished and nothing is left', async () => {
      const result = await createConnected();
      await result.engine.navigate('gallery');
      harness.flushFrame();
      const running = fake.runs[0].animation;

      await destroy(result);

      expect(running.calls).toEqual(['progress(1)', 'kill()']);
      expect(result.tracked.open.size).toBe(0);
      // the returned function still works after the engine is gone
      expect(() => result.disconnect()).not.toThrow();
      expect(running.calls).toEqual(['progress(1)', 'kill()']);
    });
  });
});
