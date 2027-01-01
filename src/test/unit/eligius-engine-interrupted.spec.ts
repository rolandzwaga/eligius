import {TimelineAction} from '@action/index.ts';
import {DetachedDuringAttachError} from '@controllers/helper/detached-during-attach-error.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createManualPositionSource} from '@test/fixtures/position-source-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {IEngineActionError} from '@/types.ts';

/** What the engine does when something stops that it did not stop itself */
describe('EligiusEngine interruptions', () => {
  let engine: EligiusEngine;
  let interrupt: (error?: Error) => void;
  let fail: unknown;
  let errors: IEngineActionError[];
  let pauses: number;

  beforeEach(async () => {
    $('<div class="interrupted-root"></div>').appendTo(document.body);
    const source = Object.assign(createManualPositionSource(20), {
      onInterrupted: (callback: typeof interrupt) => {
        interrupt = callback;
        return () => {};
      },
    });
    const eventbus = new Eventbus();
    const failing = new TimelineAction(
      'failing',
      [
        {
          id: 'op',
          systemName: 'op',
          operationData: {},
          instance: () => Promise.reject(fail),
        } as any,
      ],
      [],
      {start: 5, end: 10},
      eventbus,
      createMockServices()
    );
    const configuration: any = {
      containerSelector: '.interrupted-root',
      layoutTemplate: '<div class="stage"></div>',
      initActions: [],
      timelines: [
        {
          type: 'mediaplayer',
          uri: 'intro',
          duration: 20,
          selector: '.stage',
          loop: false,
          timelineActions: [failing],
        },
      ],
    };
    const provider = {positionSource: source};
    engine = new EligiusEngine(
      configuration,
      eventbus,
      {mediaplayer: provider} as any,
      {destroy: vi.fn()} as unknown as ILocaleManager,
      {intro: provider}
    );
    errors = [];
    pauses = 0;
    engine.on('error', error => {
      errors.push(error);
    });
    engine.on('pause', () => {
      pauses++;
    });
    await engine.init();
    await engine.start();
  });

  afterEach(async () => {
    await engine.destroy();
    $('.interrupted-root').remove();
  });

  test('given playing media, when the browser pauses it, then the engine is paused, and start() plays on', async () => {
    interrupt();

    expect(engine.playState).toBe('paused');
    expect(pauses).toBe(1);
    expect(errors).toEqual([]);

    await engine.start();
    expect(engine.playState).toBe('playing');
  });

  test('given playing media, when it fails, then the engine is paused and reports the error', () => {
    const cause = new Error('connection lost');

    interrupt(cause);

    expect(engine.playState).toBe('paused');
    expect(errors).toMatchObject([
      {
        actionId: 'playback',
        actionName: "play('intro')",
        phase: 'start',
        cause,
        message: "Error in action start 'play('intro')': connection lost",
      },
    ]);
  });

  test('given the engine has paused, when the media fails, then it only reports the error', () => {
    engine.pause();

    interrupt(new Error('connection lost'));

    expect(pauses).toBe(1);
    expect(errors).toHaveLength(1);
  });

  test.each([
    ['a controller that was detached', new DetachedDuringAttachError('x'), 0],
    ['an operation that failed', new Error('x'), 1],
  ])(
    'given %s while an action starts, then %#: the engine reports it only when something is wrong',
    async (_what, cause, reported) => {
      fail = cause;

      await engine.seek(6);
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(errors).toHaveLength(reported);
    }
  );
});
