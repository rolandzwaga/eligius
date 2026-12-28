import {PlayToggleController} from '@controllers/play-toggle-controller.ts';
import {createPlayback} from '@test/fixtures/playback-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

const KEYS = {
  playTranslationKey: 'play',
  pauseTranslationKey: 'pause',
  replayTranslationKey: 'again',
};
const TEXTS = {play: 'Play', pause: 'Pause', again: 'Play again'};

type TPlayback = ReturnType<typeof createPlayback>;

describe('PlayToggleController', () => {
  let host: HTMLElement;
  let button: HTMLButtonElement;
  let controller: PlayToggleController;

  beforeEach(() => {
    host = document.createElement('div');
    host.innerHTML =
      '<button type="button" aria-label="Mine"></button><button type="button" data-state="x"></button>';
    document.body.append(host);
    button = host.querySelector('button')!;
    controller = new PlayToggleController();
  });

  afterEach(() => {
    host.remove();
  });

  function attach(
    initial: Parameters<typeof createPlayback>[0] = {},
    keys: Partial<typeof KEYS> = KEYS
  ): TPlayback {
    const setup = createPlayback({texts: TEXTS, ...initial});
    controller.init({selectedElement: $(button), ...keys});
    controller.attach(setup.eventbus, setup.services);
    return setup;
  }

  const shown = () => [button.dataset.state, button.getAttribute('aria-label')];

  function pressSpace(preventKeydown: boolean) {
    const init = {key: ' ', bubbles: true, cancelable: true};
    const handler = (event: Event) => event.preventDefault();
    if (preventKeydown) {
      document.addEventListener('keydown', handler);
    }
    button.dispatchEvent(new KeyboardEvent('keydown', init));
    document.removeEventListener('keydown', handler);
    const keyup = new KeyboardEvent('keyup', init);
    button.dispatchEvent(keyup);
    return keyup;
  }

  test.each([
    ['playing', 5, ['playing', 'Pause']],
    ['paused', 5, ['paused', 'Play']],
    ['stopped', 0, ['paused', 'Play']],
    ['ended', 0, ['ended', 'Play again']],
    ['paused', 100, ['ended', 'Play again']],
  ] as const)(
    'given a timeline that is %s at %d of 100, when attached, then the button shows it at once',
    (state, position, expected) => {
      attach({state, position});

      expect(shown()).toEqual(expected);
    }
  );

  test.each([
    'timeline-play',
    'timeline-firstframe',
    'timeline-restart',
  ] as const)(
    'given a stopped timeline, when %s reports that it plays, then the button shows playing',
    eventName => {
      const {playback, eventbus} = attach();

      playback.state = 'playing';
      eventbus.broadcast(eventName, []);

      expect(shown()).toEqual(['playing', 'Pause']);
    }
  );

  test('given a playing timeline, when it completes, then the button shows ended once the engine has stopped', async () => {
    const {playback, eventbus} = attach({state: 'playing', position: 100});

    eventbus.broadcast('timeline-complete', []);
    playback.state = 'ended';
    playback.position = 0;
    await Promise.resolve();

    expect(shown()).toEqual(['ended', 'Play again']);
  });

  test('given a looping timeline, when it completes and goes on, then the button never shows ended', async () => {
    const {playback, eventbus} = attach({state: 'playing', position: 100});

    eventbus.broadcast('timeline-complete', []);
    playback.position = 0;
    eventbus.broadcast('timeline-restart', []);
    await Promise.resolve();

    expect(shown()).toEqual(['playing', 'Pause']);
  });

  test('given an ended timeline, when it is sought back, then the button shows paused', () => {
    const {playback, eventbus} = attach({state: 'ended'});

    playback.state = 'stopped';
    playback.position = 40;
    eventbus.broadcast('timeline-seeked', [40, 100]);

    expect(shown()).toEqual(['paused', 'Play']);
  });

  test('given a language change, then the label is translated again', () => {
    const {playback, eventbus} = attach({state: 'playing'});

    playback.texts = {pause: 'Pauze'};
    eventbus.broadcast('language-change', ['nl-NL']);

    expect(shown()).toEqual(['playing', 'Pauze']);
  });

  test('given no translation keys, or a missing translation, then the button keeps its own label', () => {
    attach({state: 'playing'}, {});
    expect(shown()).toEqual(['playing', 'Mine']);
    controller = new PlayToggleController();
    attach({state: 'playing', texts: {}});
    expect(shown()).toEqual(['playing', 'Mine']);
  });

  test('given no replay key, when ended, then the play label is used', () => {
    attach(
      {state: 'ended'},
      {playTranslationKey: 'play', pauseTranslationKey: 'pause'}
    );

    expect(shown()).toEqual(['ended', 'Play']);
  });

  test('given a click, then playback is toggled once', () => {
    const {commands} = attach({state: 'playing', position: 5});

    button.click();

    expect(commands).toEqual([['timeline-play-toggle-request']]);
  });

  test('given a timeline that was dragged to its end, when clicked, then it plays again from the start', () => {
    const {commands} = attach({state: 'paused', position: 100});

    button.click();

    expect(commands).toEqual([
      ['timeline-seek-request', 0],
      ['timeline-play-toggle-request'],
    ]);
  });

  test('given a space press that another handler took, then the keyup is prevented, so the browser does not click as well', () => {
    attach();

    expect(pressSpace(true).defaultPrevented).toBe(true);
    // the next press, which nobody takes, clicks as usual
    expect(pressSpace(false).defaultPrevented).toBe(false);
  });

  test('given several buttons, then all show the state and detach restores each', () => {
    const buttons = $(host).find('button');
    const {eventbus, services} = createPlayback({
      state: 'playing',
      texts: TEXTS,
    });
    const before = host.innerHTML;
    controller.init({selectedElement: buttons, ...KEYS});
    controller.attach(eventbus, services);
    expect(buttons.toArray().map(b => b.dataset.state)).toEqual([
      'playing',
      'playing',
    ]);

    controller.detach(eventbus);

    expect(host.innerHTML).toBe(before);
  });

  test('given a detached controller, when events, clicks and a pending completion follow, then nothing happens', async () => {
    const {playback, eventbus, commands} = attach({state: 'playing'});
    eventbus.broadcast('timeline-complete', []);

    controller.detach(eventbus);
    controller.detach(eventbus);
    playback.state = 'ended';
    eventbus.broadcast('timeline-stop', []);
    button.click();
    await Promise.resolve();

    expect(shown()).toEqual([undefined, 'Mine']);
    expect(commands).toEqual([]);
  });

  test('given a controller that is attached twice, when clicked, then it toggles once and detach still restores the button', () => {
    const {eventbus, services, commands} = attach({state: 'playing'});
    controller.attach(eventbus, services);

    button.click();
    controller.detach(eventbus);

    expect(commands).toHaveLength(1);
    expect(shown()).toEqual([undefined, 'Mine']);
  });

  test('given an empty selection, when attached, then it does nothing', () => {
    const {eventbus, services, on} = createPlayback();
    controller.init({selectedElement: $()});

    controller.attach(eventbus, services);

    expect(on).not.toHaveBeenCalled();
  });
});
