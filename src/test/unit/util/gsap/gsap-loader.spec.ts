import {getImportedGsap, importGsap} from '@util/gsap/gsap-loader.ts';
import type {IGsapContext, IGsapTimeline} from '@util/gsap/types.ts';
import {gsap} from 'gsap';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

// Runs against the real gsap package (a devDependency).
describe('gsap loader', () => {
  let context: IGsapContext | undefined;

  beforeEach(() => {
    document.body.innerHTML = '<div id="box" style="opacity: 0.8"></div>';
  });

  afterEach(() => {
    context?.revert();
    context = undefined;
  });

  test('given gsap is installed, when importGsap resolves, then getImportedGsap returns the same instance synchronously', async () => {
    const loaded = await importGsap();

    expect(loaded).toBe(gsap);
    expect(getImportedGsap()).toBe(loaded);
  });

  test('given two calls, when both resolve, then gsap was imported once', async () => {
    const first = importGsap();
    const second = importGsap();

    // One promise means one import(): counting module evaluations would prove
    // nothing, because the module cache hides a second import
    expect(second).toBe(first);
    expect(await first).toBe(gsap);
    expect(importGsap()).toBe(first);
  });

  test('given a paused timeline on a jsdom element inside the vmThreads pool, when totalTime is set forwards and backwards, then the inline style is exact without a ticker frame', async () => {
    await importGsap();
    const core = getImportedGsap()!;
    const box = document.querySelector<HTMLElement>('#box')!;
    let timeline: IGsapTimeline | undefined;
    const frame = gsap.ticker.frame;

    context = core.context(() => {
      timeline = core.timeline({paused: true});
      timeline.fromTo(
        box,
        {opacity: 0, x: 0},
        {
          opacity: 1,
          x: 100,
          duration: 2,
          ease: 'none',
          force3D: false,
          lazy: false,
        }
      );
    }, document.body);

    expect(timeline!.totalDuration()).toBe(2);
    for (const [time, opacity, x] of [
      [0.5, '0.25', 25],
      [2, '1', 100],
      [1, '0.5', 50],
      [1.5, '0.75', 75],
    ] as const) {
      timeline!.totalTime(time, true);
      expect(box.style.opacity).toBe(opacity);
      expect(box.style.transform).toBe(`translate(${x}px)`);
    }

    context.revert();
    expect(box.style.opacity).toBe('0.8');
    expect(box.style.transform).toBe('');
    expect(gsap.ticker.frame).toBe(frame);
  });

  test('given the loaded gsap, when parseEase gets a known and an unknown name, then only the known one gives a function', async () => {
    const core = await importGsap();

    expect(core.parseEase('none')?.(0.25)).toBe(0.25);
    expect(core.parseEase('nope')).toBeUndefined();
  });
});
