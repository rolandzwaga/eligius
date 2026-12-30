import {EligiusResourceImporter} from '@importer/index.ts';
import {
  createTweenConfiguration,
  createTweenEngineHarness,
  type ITweenEngineHarness,
} from '@test/fixtures/tween-engine-factory.ts';
import {importGsap} from '@util/gsap/gsap-loader.ts';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {TMotion} from '@/types.ts';

/** The `motion` option, from the factory to a tween on the page. */
describe('motion option (integration)', () => {
  const ROOT = 'motion-root';
  let harness: ITweenEngineHarness;
  let setting: {matches: boolean};

  beforeAll(async () => {
    await importGsap();
  });

  beforeEach(() => {
    document.body.innerHTML = `<div id="${ROOT}"></div>`;
    setting = {matches: false};
    vi.stubGlobal(
      'matchMedia',
      vi.fn((media: string) =>
        media === '(prefers-reduced-motion: reduce)'
          ? setting
          : {matches: false}
      )
    );
    harness = createTweenEngineHarness();
  });

  afterEach(async () => {
    await harness.cleanup();
  });

  async function widthAt(
    motion: TMotion | undefined,
    positions: number[],
    keepMotion?: boolean
  ) {
    const configuration = createTweenConfiguration({
      rootId: ROOT,
      layout: '<p class="box" style="width: 0px"></p>',
      actions: [
        {
          name: 'Grow',
          start: 2,
          end: 6,
          selector: '.box',
          to: {width: '100px', ease: 'none'},
        },
      ],
    });
    if (keepMotion !== undefined) {
      const [action] = configuration.timelines[0].timelineActions;
      const {operationData} = action.startOperations.at(-1)!;
      Object.assign(operationData!, {keepMotion});
    }
    const result = harness.createEngine(configuration, {motion});
    const {engine, services} = result;
    void engine.init();
    await harness.settle();
    const widths: string[] = [];
    for (const position of positions) {
      void engine.seek(position);
      await harness.settle();
      widths.push(document.querySelector<HTMLElement>('.box')!.style.width);
    }
    return {widths, services, result};
  }

  test('given no option, when the visitor asks for reduced motion, then everything still moves', async () => {
    setting.matches = true;

    const {widths, services} = await widthAt(undefined, [4]);

    expect(widths).toEqual(['50px']);
    expect(services.prefersReducedMotion()).toBe(false);
  });

  test('given system and a visitor who asked for it, when sought into, out of and back into the action, then the end shows while it is active only', async () => {
    setting.matches = true;

    const {widths} = await widthAt('system', [1, 2, 4, 8, 3]);

    expect(widths).toEqual(['0px', '100px', '100px', '0px', '100px']);
  });

  test('given system, when the visitor changes the setting, then the services follow', async () => {
    const {widths, services} = await widthAt('system', [4]);

    expect(widths).toEqual(['50px']);
    expect(services.prefersReducedMotion()).toBe(false);
    setting.matches = true;
    expect(services.prefersReducedMotion()).toBe(true);
  });

  test('given reduced, then it holds whatever the visitor asked for', async () => {
    const {widths} = await widthAt('reduced', [4]);

    expect(widths).toEqual(['100px']);
  });

  test('given keepMotion, when motion is reduced, then the tween moves', async () => {
    const {widths} = await widthAt('reduced', [4], true);

    expect(widths).toEqual(['50px']);
  });

  test('given a destroyed engine, then the services answer false', async () => {
    const {services, result} = await widthAt('reduced', []);

    await harness.destroy(result);

    expect(services.prefersReducedMotion()).toBe(false);
  });

  test('given a window without matchMedia, then system is full motion', () => {
    vi.stubGlobal('matchMedia', undefined);

    expect(
      () =>
        new EngineFactory(new EligiusResourceImporter(), window, {
          motion: 'system',
        })
    ).not.toThrow();
  });

  test('given an unknown value, then the factory throws', () => {
    expect(
      () =>
        new EngineFactory(new EligiusResourceImporter(), window, {
          motion: 'reduce' as TMotion,
        })
    ).toThrow("unknown motion 'reduce'");
  });
});
