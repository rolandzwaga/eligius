import {CaptionsToggleController} from '@controllers/captions-toggle-controller.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test} from 'vitest';

describe('CaptionsToggleController', () => {
  let button: HTMLButtonElement;
  let eventbus: Eventbus;
  let state: 'showing' | 'hidden' | 'unavailable';
  let label: string | undefined;
  let controller: CaptionsToggleController;

  beforeEach(() => {
    button = document.createElement('button');
    button.setAttribute('aria-label', 'CC');
    state = 'hidden';
    label = 'Captions';
    eventbus = new Eventbus();
    eventbus.onRequest('captions-state-request', () => state);
    eventbus.onRequest('request-translation', () => label as string);
    eventbus.on('captions-toggle-request', () => {
      state = state === 'showing' ? 'hidden' : 'showing';
      eventbus.broadcast('captions-change', [state === 'showing']);
    });
    controller = new CaptionsToggleController();
  });

  function attach(translationKey?: string) {
    controller.init({selectedElement: $(button), translationKey});
    controller.attach(eventbus);
  }

  const shown = () =>
    ['data-state', 'aria-pressed', 'aria-disabled', 'aria-label'].map(name =>
      button.getAttribute(name)
    );

  test('given hidden captions, when the button is clicked twice, then it shows each state and keeps its name', () => {
    // given
    attach('player.captions');
    const before = shown();

    // test
    button.click();
    const on = shown();
    button.click();

    // expect
    expect(before).toEqual(['hidden', 'false', null, 'Captions']);
    expect(on).toEqual(['showing', 'true', null, 'Captions']);
    expect(shown()).toEqual(before);
  });

  test('given a timeline without captions, when the timeline changes to it and back, then the button is disabled in between', () => {
    // given
    attach();
    state = 'unavailable';

    // test
    eventbus.broadcast('timeline-current-timeline-change', ['silent']);
    const without = shown();
    state = 'showing';
    eventbus.broadcast('timeline-current-timeline-change', ['video']);

    // expect
    expect(without).toEqual(['unavailable', 'false', 'true', 'CC']);
    expect(shown()).toEqual(['showing', 'true', null, 'CC']);
  });

  test('given a translation key, when the language changes, then the name follows, and without a translation the own name is back', () => {
    // given
    attach('player.captions');

    // test
    label = 'Ondertiteling';
    eventbus.broadcast('language-change', ['nl-NL']);
    const translated = button.getAttribute('aria-label');
    label = undefined;
    eventbus.broadcast('language-change', ['fr-FR']);

    // expect
    expect(translated).toBe('Ondertiteling');
    expect(button.getAttribute('aria-label')).toBe('CC');
  });

  test('given an attached button, when detached, then its attributes are back and a click does nothing', () => {
    // given
    attach('player.captions');

    // test
    controller.detach(eventbus);
    button.click();

    // expect
    expect(shown()).toEqual([null, null, null, 'CC']);
    expect(state).toBe('hidden');
  });

  test('given an engine without a captions responder, when attached, then the button is unavailable', () => {
    // given
    eventbus = new Eventbus();

    // test
    attach();

    // expect
    expect(button.getAttribute('data-state')).toBe('unavailable');
  });

  test('given no selected element, when attached, then nothing happens', () => {
    controller.init({selectedElement: $()});

    expect(() => controller.attach(eventbus)).not.toThrow();
  });
});
