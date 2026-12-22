import type {IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {
  createManualPositionSource,
  type ManualSource,
} from '@test/fixtures/position-source-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {ITimelineProviderInfo} from '@/types.ts';

/**
 * `engine.navigate(name, {play: true})`: plays from the route whatever the
 * play state was, unless a pause() or stop() came after the call.
 */

function route(
  name: string,
  timelineUri: string,
  position: number
): IResolvedRoute {
  return Object.freeze({name, timelineUri, position, menu: true});
}

const ROUTES = [
  route('intro', 'main', 0),
  route('chapter-2', 'main', 20),
  route('appendix', 'extra', 5),
];

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(settle => {
    resolve = settle;
  });
  return {promise, resolve};
}

describe('EligiusEngine.navigate with play', () => {
  let main: ManualSource;
  let extra: ManualSource;
  let engine: EligiusEngine;
  let starts: number;

  beforeEach(() => {
    $('<div class="navigate-play-root"></div>').appendTo(document.body);
    main = createManualPositionSource(60);
    extra = createManualPositionSource(60);
    const byUri: Record<string, ITimelineProviderInfo> = {
      main: {positionSource: main},
      extra: {positionSource: extra},
    };
    const configuration: any = {
      containerSelector: '.navigate-play-root',
      layoutTemplate: '<div class="stage"></div>',
      initActions: [],
      timelines: ['main', 'extra'].map(uri => ({
        type: 'animation',
        uri,
        duration: 60,
        selector: '.stage',
        loop: false,
        timelineActions: [],
      })),
      routes: ROUTES,
    };
    engine = new EligiusEngine(
      configuration,
      new Eventbus(),
      {animation: byUri.main} as any,
      {destroy: vi.fn()} as unknown as ILocaleManager,
      byUri
    );
    starts = 0;
    engine.on('start', () => {
      starts++;
    });
  });

  afterEach(async () => {
    await engine.destroy();
    $('.navigate-play-root').remove();
  });

  /** Brings the initialised engine on `main` into a play state */
  const states: [string, () => Promise<void>][] = [
    ['stopped', async () => {}],
    [
      'paused',
      async () => {
        await engine.start();
        main.report(3);
        engine.pause();
      },
    ],
    [
      'ended',
      async () => {
        await engine.start();
        main.report(60);
        main.deactivate();
      },
    ],
    ['playing', () => engine.start()],
  ];

  describe.each(states)('given a %s engine', (state, enter) => {
    test.each([
      ['the same timeline', 'chapter-2', 'main', 20],
      ['another timeline', 'appendix', 'extra', 5],
    ])(
      'when navigate with play to a route on %s resolves, then the engine plays from the route',
      async (_where, name, uri, position) => {
        // given
        await engine.init();
        await enter();
        starts = 0;

        // when
        await engine.navigate(name, {play: true});

        // then
        expect(engine.playState).toBe('playing');
        expect(engine.currentTimelineUri).toBe(uri);
        expect(engine.position).toBe(position);
        expect(starts).toBe(state === 'playing' ? 0 : 1);
      }
    );
  });

  test.each([
    ['play: false', {play: false}],
    ['no play option', undefined],
  ])(
    'given a stopped engine, when navigate with %s resolves, then it stays stopped on either timeline',
    async (_name, options) => {
      await engine.init();

      await engine.navigate('chapter-2', options);
      expect(engine.playState).toBe('stopped');

      await engine.navigate('appendix', options);
      expect(engine.playState).toBe('stopped');
      expect(starts).toBe(0);
    }
  );

  test('given play, when navigate resolves, then routeChange still reports the history mode of the options', async () => {
    // given
    await engine.init();
    const changes: unknown[] = [];
    engine.on('routeChange', (to, _from, cause, history) => {
      changes.push([to?.name, cause, history]);
    });

    // when
    await engine.navigate('appendix', {play: true});
    await engine.navigate('chapter-2', {play: true, history: 'replace'});

    // then
    expect(changes).toEqual([
      ['appendix', 'navigate', 'push'],
      ['chapter-2', 'navigate', 'replace'],
    ]);
  });

  describe.each(['chapter-2', 'appendix'])('navigate(%s)', name => {
    test.each([
      ['pause', () => engine.pause()],
      ['stop', () => void engine.stop()],
    ])(
      'given play, when %s() is called right after it, then the engine does not play',
      async (_command, halt) => {
        // given
        await engine.init();

        // when
        const navigated = engine.navigate(name, {play: true});
        halt();
        await navigated;

        // then
        expect(engine.playState).not.toBe('playing');
        expect(main.activate).not.toHaveBeenCalled();
        expect(extra.activate).not.toHaveBeenCalled();
        expect(starts).toBe(0);
      }
    );

    test.each([
      ['pause', () => engine.pause()],
      ['stop', () => void engine.stop()],
    ])(
      'given play during init, when %s() is called before the first timeline has a source, then the engine does not play',
      async (_command, halt) => {
        // given
        const ready = deferred();
        vi.mocked(main.init).mockReturnValue(ready.promise);
        const initialised = engine.init();
        const navigated = engine.navigate(name, {play: true});

        // when
        halt();
        ready.resolve();
        await initialised;
        await navigated;

        // then
        expect(engine.playState).toBe('stopped');
        expect(engine.currentRoute?.name).toBe(name);
      }
    );

    test('given activation blocked with NotAllowedError, when navigate with play settles, then it rejects with the route reached and announced, not playing', async () => {
      // given
      await engine.init();
      const blocked = new DOMException('blocked', 'NotAllowedError');
      const source = name === 'appendix' ? extra : main;
      vi.mocked(source.activate).mockRejectedValue(blocked);
      const routeChanges: (string | undefined)[] = [];
      engine.on('routeChange', to => {
        routeChanges.push(to?.name);
      });

      // when
      await expect(engine.navigate(name, {play: true})).rejects.toBe(blocked);

      // then
      expect(engine.currentRoute?.name).toBe(name);
      expect(routeChanges).toEqual([name]);
      expect(engine.playState).toBe('stopped');
      expect(starts).toBe(0);
    });
  });

  test('given a stop() during a timeline switch that navigate with play started, when it settles, then the new timeline does not play', async () => {
    // given
    await engine.init();
    const ready = deferred();
    vi.mocked(extra.init).mockReturnValue(ready.promise);
    const navigated = engine.navigate('appendix', {play: true});
    await vi.waitFor(() => expect(extra.init).toHaveBeenCalled());

    // when
    void engine.stop();
    ready.resolve();
    await navigated;

    // then
    expect(engine.currentTimelineUri).toBe('extra');
    expect(engine.playState).toBe('stopped');
  });

  test('given navigate with play that has not run, when a later navigate without play supersedes it, then the engine does not play', async () => {
    // given
    await engine.init();

    // when
    await Promise.all([
      engine.navigate('appendix', {play: true}),
      engine.navigate('chapter-2'),
    ]);

    // then
    expect(engine.currentRoute?.name).toBe('chapter-2');
    expect(engine.playState).toBe('stopped');
  });

  test('given start() queued before navigate with play, when both settle, then start is emitted once', async () => {
    // given
    await engine.init();

    // when
    await Promise.all([
      engine.start(),
      engine.navigate('chapter-2', {play: true}),
    ]);

    // then
    expect(engine.playState).toBe('playing');
    expect(starts).toBe(1);
  });
});
