import {ConfigurationFactory} from '@configuration/api/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {createManualFrameScheduler} from '@test/fixtures/frame-scheduler-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryResult} from '@/types.ts';

/**
 * PlayToggleController, ScrubberController, PositionTextController,
 * CssParameterController and LanguageController in factory-built engines (the
 * last one also in language-preference.spec.ts): real importer, resolver, eventbus, adapters, services, hotkeys and RafPositionSource.
 *
 * Ticks come from the real `animationInterval`, on fake timers and a mocked
 * `performance.now`. What needs a browser (the native drag, touch, the click
 * that follows a key) is in specs/011-player-controls/browser-checklist.md.
 */

const TICK = 100;
const LAYOUT = `<div id="stage"></div>
<button type="button" id="play">x</button>
<input type="range" id="bar">
<span id="text">-</span>
<nav id="languages"><button value="en-US">English</button><button value="nl-NL">Nederlands</button></nav>`;

type TAttachAt = 'init' | 'timeline';

/**
 * The timeline `main` (3 s) and `other` (20 s). The controls are added by an
 * init action, or by a timeline action that lasts from 1 to 2 s.
 */
function createConfiguration(attachAt: TAttachAt, loop: boolean) {
  const factory = new ConfigurationFactory();
  factory
    .init('en-US')
    .setContainerSelector('#player-root')
    .setLayoutTemplate(LAYOUT)
    .addTimeline('main', 'animation', 3, loop, '#stage')
    .addTimeline('other', 'animation', 20, false, '#stage')
    .editTimelineProviderSettings()
    .addProvider('animation')
    .setPositionSourceByName('RafPositionSource', {tickInterval: TICK})
    .setContainer('#stage');

  const action =
    attachAt === 'init'
      ? factory.createInitAction('Controls')
      : factory.createTimelineAction('main', 'Controls').addDuration(1, 2);
  const controls = [
    [
      '#play',
      'PlayToggleController',
      {
        playTranslationKey: 'play',
        pauseTranslationKey: 'pause',
        replayTranslationKey: 'again',
      },
    ],
    ['#bar', 'ScrubberController', {translationKey: 'at'}],
    ['#text', 'PositionTextController', {format: '{{tenths}}/{{total}}'}],
    ['#stage', 'CssParameterController', {target: 'race'}],
    ['#languages', 'LanguageController', {}],
  ] as const;
  for (const [selector, systemName, data] of controls) {
    action
      .addStartOperation('selectElement', {selector})
      .addStartOperation('getControllerInstance', {systemName})
      .addStartOperation('addControllerToElement', data as any)
      .addEndOperation('selectElement', {selector})
      .addEndOperation('removeControllerFromElement', {
        controllerName: systemName,
      });
  }
  factory
    .createTimelineAction('main', 'Run')
    .addDuration(1, 2)
    .addStartOperation('animateParameter', {
      target: 'race',
      parameter: 'hare',
      from: 0,
      to: 100,
    });

  const configuration = factory.getConfiguration();
  configuration.locales = {
    'en-US': {
      play: 'Play',
      pause: 'Pause',
      again: 'Again',
      at: '{{seconds}} of {{total}}',
    },
    'nl-NL': {
      play: 'Speel',
      pause: 'Pauze',
      again: 'Opnieuw',
      at: '{{seconds}} van {{total}}',
    },
  };
  return configuration;
}

describe('player controls (integration)', () => {
  let now: number;
  let result: IEngineFactoryResult | undefined;
  let factory: EngineFactory;
  let frames: ReturnType<typeof createManualFrameScheduler>;

  beforeEach(() => {
    vi.useFakeTimers();
    now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    Object.defineProperty(document, 'timeline', {
      value: undefined,
      configurable: true,
    });
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        callback(now);
        return 1;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    frames = createManualFrameScheduler();
    $('<div id="player-root"></div>').appendTo(document.body);
  });

  afterEach(async () => {
    await result?.destroy().catch(() => {});
    result = undefined;
    factory.destroy();
    $('#player-root').remove();
    Reflect.deleteProperty(document, 'timeline');
    vi.useRealTimers();
  });

  async function create(
    attachAt: TAttachAt = 'init',
    loop = false,
    addKey = false
  ) {
    factory = new EngineFactory(new EligiusResourceImporter(), window, {
      engineOptions: {frameScheduler: frames.scheduler},
    });
    const configuration = createConfiguration(attachAt, loop);
    if (addKey) {
      addSpaceKey(configuration);
    }
    result = factory.createEngine(configuration);
    await result.engine.init();
    return result;
  }

  /** What `on key "space" toggle` in an Eligian program becomes */
  function addSpaceKey(configuration: ReturnType<typeof createConfiguration>) {
    const operation = (systemName: any, operationData: any) => ({
      id: crypto.randomUUID(),
      systemName,
      operationData,
    });
    configuration.actions = [
      {
        id: 'toggle',
        name: 'Toggle',
        startOperations: [
          operation('broadcastEvent', {
            eventName: 'timeline-play-toggle-request',
          }),
        ],
        endOperations: [],
      },
    ] as any;
    configuration.initActions.push({
      id: 'space',
      name: 'Space',
      startOperations: [
        operation('selectElement', {selector: '#stage'}),
        operation('getControllerInstance', {systemName: 'KeyboardController'}),
        operation('addControllerToElement', {
          keys: 'space',
          actions: ['Toggle'],
        }),
      ],
      endOperations: [],
    } as any);
  }

  async function settle() {
    for (let i = 0; i < 30; i++) {
      await Promise.resolve();
    }
  }

  async function play(seconds: number) {
    for (let i = 0; i < Math.round((seconds * 1000) / TICK); i++) {
      now += TICK;
      await vi.advanceTimersByTimeAsync(TICK);
      await settle();
    }
  }

  const button = () => $('#play')[0] as HTMLButtonElement;
  const bar = () => $('#bar')[0] as HTMLInputElement;
  const shown = () => ({
    state: button().dataset.state,
    label: button().getAttribute('aria-label'),
    value: Number(bar().value),
    said: bar().getAttribute('aria-valuetext'),
    text: $('#text').text(),
  });

  async function click() {
    button().click();
    await settle();
  }

  function hold() {
    bar().dispatchEvent(
      new PointerEvent('pointerdown', {pointerId: 1, bubbles: true})
    );
  }
  async function drag(value: number) {
    bar().value = String(value);
    bar().dispatchEvent(new Event('input', {bubbles: true}));
    await settle();
  }
  async function release() {
    window.dispatchEvent(new PointerEvent('pointerup', {pointerId: 1}));
    await settle();
  }

  test('given controls from an init action, when the button is clicked, then the timeline plays and all three follow, and a second click pauses', async () => {
    const {engine} = await create();
    expect(shown()).toEqual({
      state: 'paused',
      label: 'Play',
      value: 0,
      said: '0 of 3',
      text: '0.0/3',
    });

    await click();
    await play(1.2);

    expect(engine.playState).toBe('playing');
    expect(shown()).toEqual({
      state: 'playing',
      label: 'Pause',
      value: 1.2,
      said: '1 of 3',
      text: '1.2/3',
    });
    await click();
    expect(engine.playState).toBe('paused');
    expect(shown().state).toBe('paused');
  });

  test('given controls that a timeline action adds during playback, then they show the right state at once, and the end of the action gives the elements back', async () => {
    const {engine} = await create('timeline');
    const before = $('#player-root').html();
    await engine.start();
    await play(1);

    expect(shown()).toMatchObject({
      state: 'playing',
      label: 'Pause',
      value: 1,
      text: '1.0/3',
    });
    await play(1);
    // the ramp of the same action wrote --hare until its last frame
    frames.flush(now);

    expect($('#player-root').html()).toBe(before);
    expect(() =>
      result!.services.getParameterRegistry().set('race', 'hare', 1)
    ).toThrow(/Unknown parameter target 'race'/);
  });

  test('given a language chosen before a timeline action adds the controls, then its button is marked during playback and a click on another one changes all controls', async () => {
    const {engine, eventbus} = await create('timeline');
    const before = $('#languages').html();
    eventbus.broadcast('language-change', ['nl-NL']);
    await engine.start();
    await play(1);
    const current = () => $('#languages [aria-current]').val();
    expect(current()).toBe('nl-NL');
    expect(shown().label).toBe('Pauze');

    $('#languages button').first().trigger('click');

    expect(current()).toBe('en-US');
    expect(shown()).toMatchObject({label: 'Pause', said: '1 of 3'});
    await play(1);
    expect($('#languages').html()).toBe(before);
    $('#languages button').last().trigger('click');
    expect(eventbus.request('request-current-language')).toBe('en-US');
  });

  test('given a timeline that plays to its end, then the controls show the end, also after a language change, and a click plays it again', async () => {
    const {engine, eventbus} = await create();
    await engine.start();
    await play(3);

    expect(engine.position).toBe(0);
    expect(shown()).toEqual({
      state: 'ended',
      label: 'Again',
      value: 3,
      said: '3 of 3',
      text: '3.0/3',
    });
    eventbus.broadcast('language-change', ['nl-NL']);
    expect(shown()).toMatchObject({
      label: 'Opnieuw',
      value: 3,
      said: '3 van 3',
    });

    await click();
    await play(0.5);
    expect(shown()).toMatchObject({state: 'playing', value: 0.5});
  });

  test('given a looping timeline, when it starts over, then the button still shows playing', async () => {
    const {engine} = await create('init', true);
    await engine.start();

    await play(3.2);

    expect(shown()).toMatchObject({state: 'playing', label: 'Pause'});
    expect(shown().value).toBeCloseTo(0.2, 9);
  });

  test('given a stop, then the controls are back at the start', async () => {
    const {engine} = await create();
    await engine.start();
    await play(1);

    await engine.stop();

    expect(shown()).toMatchObject({state: 'paused', value: 0, text: '0.0/3'});
  });

  test('given a playing timeline, when it switches to a longer one, then the controls show that one and that it plays', async () => {
    const {engine} = await create();
    await engine.start();
    await play(1);

    await engine.switchTimeline('other', 15);
    await settle();

    expect(engine.playState).toBe('playing');
    expect(bar().max).toBe('20');
    expect(shown()).toMatchObject({
      state: 'playing',
      value: 15,
      said: '15 of 20',
      text: '15.0/20',
    });
    await play(1);
    expect(shown().value).toBe(16);
  });

  test('given a playing timeline, when the handle is dragged, then it waits at every position and goes on from the last', async () => {
    const {engine} = await create();
    await engine.start();
    await play(0.5);

    hold();
    await drag(1);
    expect(engine.position).toBe(1);
    // two positions within one task: only the newest is sought
    void drag(1.2);
    await drag(1.5);
    await play(1);
    expect([engine.playState, engine.position]).toEqual(['paused', 1.5]);
    await release();
    expect(engine.playState).toBe('playing');
    await play(0.5);

    expect(shown()).toMatchObject({state: 'playing', value: 2});
  });

  test('given a handle that is released at the end, then the timeline ends', async () => {
    const {engine} = await create();
    await engine.start();
    hold();
    await drag(3);
    await release();

    await play(0.2);

    expect(shown()).toMatchObject({state: 'ended', value: 3});
  });

  test('given a paused timeline that is dragged to its end, when the button is clicked, then it plays from the start', async () => {
    const {engine} = await create();
    hold();
    await drag(3);
    await release();
    expect(shown()).toMatchObject({state: 'ended', label: 'Again', value: 3});

    await click();
    await play(0.4);

    expect(engine.playState).toBe('playing');
    expect(shown().value).toBe(0.4);
  });

  test('given a seek whose end operations never finish, when a key asks for another, then the slider gets there', async () => {
    const {engine} = await create('timeline');
    const {eventbus} = result!;
    await engine.seek(1.5);
    await settle();
    const action = (
      engine as any
    ).configuration.timelines[0].timelineActions.find(
      ({name}: {name: string}) => name === 'Controls'
    );
    let finish = () => {};
    const hangs = new Promise<void>(resolve => {
      finish = resolve;
    });
    vi.spyOn(action, 'end').mockReturnValue(hangs);
    const press = (key: string) =>
      bar().dispatchEvent(new KeyboardEvent('keydown', {key}));
    const seeked = vi.fn();
    eventbus.on('timeline-seeked', seeked);

    press('Home');
    press('ArrowRight');
    await settle();
    expect(engine.position).toBe(0);
    await vi.advanceTimersByTimeAsync(500);
    await settle();

    expect(engine.position).toBe(1);
    expect(shown().value).toBe(1);
    expect(seeked).toHaveBeenCalledTimes(1);
    // or destroy() waits for it
    finish();
  });

  test('given a seek that the source refuses, then the slider returns to the position and still works', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const {engine} = await create();
    const seek = vi
      .spyOn(
        (engine as any)._activePositionSource as {
          seek(position: number): Promise<number>;
        },
        'seek'
      )
      .mockRejectedValueOnce(new Error('no'));

    await drag(2);
    expect(shown().value).toBe(0);
    await drag(1);

    expect(seek).toHaveBeenCalledTimes(2);
    expect(shown().value).toBe(1);
  });

  test('given a program that binds the space key, when space is pressed on the focused button, then the timeline is toggled once', async () => {
    const {engine} = await create('init', false, true);
    button().focus();
    const events = ['keydown', 'keyup'].map(type => {
      const event = new KeyboardEvent(type, {
        key: ' ',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, 'keyCode', {value: 32});
      button().dispatchEvent(event);
      return event;
    });
    await settle();

    // jsdom does not click for a key; a browser does unless both are prevented
    expect(events.map(event => event.defaultPrevented)).toEqual([true, true]);
    expect(engine.playState).toBe('playing');
  });

  test.each([
    ['only the play toggle binds the space key', false],
    ['a program binds the space key as well', true],
  ])(
    'given %s, when space is pressed after a drag of the slider, then every press toggles once',
    async (_, addKey) => {
      const {engine, eventbus} = await create('init', false, addKey);
      const toggled = vi.fn();
      eventbus.on('timeline-play', toggled);
      eventbus.on('timeline-pause', toggled);
      bar().focus();
      hold();
      await drag(1);
      await release();
      const pressSpace = async () => {
        for (const type of ['keydown', 'keyup']) {
          const event = new KeyboardEvent(type, {
            key: ' ',
            bubbles: true,
            cancelable: true,
          });
          Object.defineProperty(event, 'keyCode', {value: 32});
          bar().dispatchEvent(event);
        }
        await settle();
      };

      await pressSpace();
      expect(engine.playState).toBe('playing');
      expect(toggled).toHaveBeenCalledTimes(1);

      await pressSpace();
      expect(engine.playState).toBe('paused');
      expect(toggled).toHaveBeenCalledTimes(2);
      expect(engine.position).toBe(1);
    }
  );

  test('given an animated parameter, when frames are drawn, then the CSS variable follows the timeline', async () => {
    const {engine} = await create();
    await engine.start();
    await play(1.5);

    frames.flush(now);

    const hare = $('#stage')[0].style.getPropertyValue('--hare');
    expect(Number(hare)).toBeCloseTo(50, 6);
  });
});
