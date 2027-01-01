import {TimelineAction} from '@action/index.ts';
import type {IResolvedOperation, IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  createManualPositionSource,
  type ManualSource,
} from '@test/fixtures/position-source-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {ITimelineProviderInfo} from '@/types.ts';

/**
 * Commands that arrive while the end operations of an action still run: the
 * engine is stopping, leaves a timeline, or ends an action for the next one.
 */

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const route = (name: string, timelineUri: string, position: number) =>
  Object.freeze({name, timelineUri, position, menu: true}) as IResolvedRoute;

const ROUTES = [
  route('on-a', 'a', 3),
  route('on-b', 'b', 0),
  route('on-c', 'c', 0),
];

describe('EligiusEngine while end operations run', () => {
  let sources: Record<'a' | 'b' | 'c', ManualSource>;
  let engine: EligiusEngine;
  let eventbus: Eventbus;
  let shown: Set<string>;
  /** Lets the slow end operations that wait now finish */
  let finishEnds: () => void;

  const op = (instance: () => unknown) =>
    ({id: 'op', systemName: 'op', operationData: {}, instance}) as any;

  /** Shown from its start until its end operations have finished */
  function action(name: string, start: number, end: number, slow = false) {
    const ends: IResolvedOperation[] = [
      op(() => {
        shown.delete(name);
        return {};
      }),
    ];
    if (slow) {
      ends.unshift(
        op(
          () =>
            new Promise(resolve => {
              const earlier = finishEnds;
              finishEnds = () => {
                earlier();
                resolve({});
              };
            })
        )
      );
    }
    const starts = [
      op(() => {
        shown.add(name);
        return {};
      }),
    ];
    return new TimelineAction(
      name,
      starts,
      ends,
      {start, end},
      eventbus,
      createMockServices()
    );
  }

  async function create(
    timelines: Record<'a' | 'b' | 'c', TimelineAction[]>
  ): Promise<void> {
    const byUri: Record<string, ITimelineProviderInfo> = Object.fromEntries(
      Object.entries(sources).map(([uri, positionSource]) => [
        uri,
        {positionSource},
      ])
    );
    const configuration: any = {
      containerSelector: '.leaving-root',
      layoutTemplate: '<div class="stage"></div>',
      initActions: [],
      timelines: Object.entries(timelines).map(([uri, timelineActions]) => ({
        type: 'animation',
        uri,
        duration: 20,
        selector: '.stage',
        loop: false,
        timelineActions,
      })),
      routes: ROUTES,
    };
    engine = new EligiusEngine(
      configuration,
      eventbus,
      {animation: byUri.a} as any,
      {destroy: vi.fn()} as unknown as ILocaleManager,
      byUri
    );
    await engine.init();
  }

  beforeEach(() => {
    $('<div class="leaving-root"></div>').appendTo(document.body);
    sources = {
      a: createManualPositionSource(20),
      b: createManualPositionSource(20),
      c: createManualPositionSource(20),
    };
    eventbus = new Eventbus();
    shown = new Set();
    finishEnds = () => {};
  });

  afterEach(async () => {
    const destroyed = engine.destroy();
    await flush();
    finishEnds();
    await destroyed;
    $('.leaving-root').remove();
  });

  describe('an action that covers the position of a later command', () => {
    beforeEach(async () => {
      await create({
        a: [action('box', 0, 20), action('fader', 1, 20, true)],
        b: [action('b', 0, 20)],
        c: [],
      });
      await engine.start();
      await engine.seek(2);
    });

    test('given the position, then both actions are shown', () => {
      expect([...shown]).toEqual(['box', 'fader']);
    });

    test('given stop() is still ending actions, when the engine seeks, then the action stays', async () => {
      const stopped = engine.stop();
      await flush();

      const sought = engine.seek(3);
      await flush();
      finishEnds();
      await Promise.all([stopped, sought]);
      await flush();

      expect([...shown].sort()).toEqual(['box', 'fader']);
    });

    test('given a switch is still leaving the timeline, when a navigation comes back to it, then the action stays', async () => {
      const away = engine.navigate('on-b');
      await flush();

      const back = engine.navigate('on-a');
      await flush();
      finishEnds();
      await Promise.all([away, back]);
      await flush();

      expect(engine.currentTimelineUri).toBe('a');
      expect([...shown].sort()).toEqual(['box', 'fader']);
    });

    test('given stop() is still ending actions, when nothing follows, then they all end', async () => {
      const stopped = engine.stop();
      await flush();
      finishEnds();
      await stopped;

      expect([...shown]).toEqual([]);
    });

    test('given a switch is still leaving the timeline, when a navigation goes on to a third, then the actions of the first all end', async () => {
      const away = engine.navigate('on-b');
      await flush();

      const further = engine.navigate('on-c');
      await flush();
      finishEnds();
      await Promise.all([away, further]);
      await flush();

      expect([...shown]).toEqual([]);
    });
  });

  describe('a navigation while another one leaves its timeline', () => {
    beforeEach(() => create({a: [action('fader', 0, 20, true)], b: [], c: []}));

    async function leaveAndNavigate(between: () => void = () => {}) {
      const first = engine.navigate('on-b');
      await flush();
      between();
      const second = engine.navigate('on-c');
      finishEnds();
      await Promise.all([first, second]);
    }

    test('given a playing engine, then it plays on from the second route', async () => {
      await engine.start();

      await leaveAndNavigate();

      expect(engine.currentTimelineUri).toBe('c');
      expect(engine.playState).toBe('playing');
    });

    test('given a playing engine that is paused in between, then it does not play', async () => {
      await engine.start();

      await leaveAndNavigate(() => engine.pause());

      expect(engine.currentTimelineUri).toBe('c');
      expect(engine.playState).not.toBe('playing');
    });

    test('given a stopped engine, then it stays stopped', async () => {
      await engine.seek(1);

      await leaveAndNavigate();

      expect(engine.currentTimelineUri).toBe('c');
      expect(engine.playState).toBe('stopped');
    });
  });

  describe('stop() during a switch', () => {
    beforeEach(() =>
      create({
        a: [action('a', 0, 20, true)],
        b: [action('b', 0, 20), action('later', 5, 20)],
        c: [],
      })
    );

    test('then the new timeline is at its beginning, and start() starts its actions', async () => {
      await engine.start();
      const switched = engine.switchTimeline('b', 6);
      await flush();

      const stopped = engine.stop();
      finishEnds();
      await Promise.all([switched, stopped]);

      expect(engine.currentTimelineUri).toBe('b');
      expect(engine.playState).toBe('stopped');
      expect(engine.position).toBe(0);
      expect([...shown]).toEqual([]);

      await engine.start();
      expect([...shown]).toEqual(['b']);
    });
  });

  describe('a navigation that fails', () => {
    test('given a start that waits for an end, when the other timeline does not load, then the start still runs', async () => {
      await create({
        a: [action('x', 0, 1, true), action('y', 1, 20)],
        b: [],
        c: [],
      });
      sources.b.init = () => Promise.reject(new Error('does not load'));
      await engine.start();
      sources.a.report(1.1);

      await expect(engine.navigate('on-b')).rejects.toThrow('does not load');
      finishEnds();
      await flush();

      expect(engine.playState).toBe('playing');
      expect([...shown]).toEqual(['y']);
    });
  });
});
