import {PositionTextController} from '@controllers/position-text-controller.ts';
import {createPlayback} from '@test/fixtures/playback-factory.ts';
import $ from 'jquery';
import {beforeEach, describe, expect, test} from 'vitest';

describe('PositionTextController', () => {
  let element: HTMLElement;
  let controller: PositionTextController;

  beforeEach(() => {
    element = document.createElement('span');
    element.innerHTML = '<b>0:00</b> of it';
    controller = new PositionTextController();
  });

  function attach(
    initial: Parameters<typeof createPlayback>[0],
    data: {format?: string; translationKey?: string} = {}
  ) {
    const setup = createPlayback(initial);
    controller.init({selectedElement: $(element), ...data});
    controller.attach(setup.eventbus, setup.services);
    return setup;
  }

  test.each([
    [0, '0:00'],
    [9.99, '0:09'],
    [65.2, '1:05'],
    [600, '10:00'],
    [3725, '1:02:05'],
    // the sum of ten steps of 0.1 and 2 is a little below 3
    [2.9999999999999996, '0:03'],
  ])(
    'given no format, when attached at %d, then it shows %s',
    (position, text) => {
      attach({position, duration: 7200});

      expect(element.textContent).toBe(text);
    }
  );

  test.each([
    ['{{position}} / {{duration}}', '1:05 / 2:30'],
    ['{{seconds}} of {{total}} s', '65 of 150 s'],
    ['{{ tenths }} s of {{totalTenths}}', '65.3 s of 150.5'],
    ['<i>{{seconds}}</i>', '<i>65</i>'],
  ])('given the format %s, then it shows %s as text', (format, text) => {
    attach({position: 65.38, duration: 150.5}, {format});

    expect(element.textContent).toBe(text);
  });

  test('given a format with an unknown placeholder, then init throws with a suggestion', () => {
    expect(() =>
      controller.init({selectedElement: $(element), format: '{{postion}}'})
    ).toThrow(/unknown placeholder '\{\{postion\}\}'.*'position'/);
  });

  test('given a translation key, when the language changes, then the text is translated again', () => {
    const {playback, eventbus} = attach(
      {position: 5, texts: {time: '{{seconds}} of {{total}} seconds'}},
      {translationKey: 'time'}
    );
    expect(element.textContent).toBe('5 of 100 seconds');

    playback.texts = {time: '{{seconds}} van {{total}} seconden'};
    eventbus.broadcast('language-change', ['nl-NL']);

    expect(element.textContent).toBe('5 van 100 seconden');
  });

  test('given a missing translation, then the format is shown', () => {
    attach({position: 5}, {translationKey: 'time', format: '{{seconds}} s'});

    expect(element.textContent).toBe('5 s');
  });

  test('given a timeline that plays, ends, is stopped and is switched, then the text follows', () => {
    const {playback, eventbus} = attach(
      {state: 'playing'},
      {format: '{{seconds}}/{{total}}'}
    );
    const seen: (string | null)[] = [];

    playback.position = 7;
    eventbus.broadcast('timeline-time', [7]);
    seen.push(element.textContent);
    // the engine is back at 0 when it has ended
    Object.assign(playback, {state: 'ended', position: 0});
    eventbus.broadcast('language-change', ['en-US']);
    seen.push(element.textContent);
    playback.state = 'stopped';
    eventbus.broadcast('timeline-stop', []);
    seen.push(element.textContent);
    Object.assign(playback, {position: 3, duration: 20});
    eventbus.broadcast('timeline-current-timeline-change', ['other']);
    seen.push(element.textContent);

    expect(seen).toEqual(['7/100', '100/100', '0/100', '3/20']);
  });

  test('given an unchanged text, then the DOM is not written', () => {
    const {playback, eventbus} = attach({position: 5});
    const node = element.firstChild;

    playback.position = 5.4;
    eventbus.broadcast('timeline-time', [5.4]);

    expect(element.firstChild).toBe(node);
  });

  test('given a detached controller, then the element has its own nodes back and no longer changes', () => {
    const bold = element.firstChild;
    const {playback, eventbus} = attach({position: 5});

    controller.detach(eventbus);
    controller.detach(eventbus);
    playback.position = 50;
    eventbus.broadcast('timeline-time', [50]);

    expect(element.innerHTML).toBe('<b>0:00</b> of it');
    expect(element.firstChild).toBe(bold);
  });
});
