import {ProgressbarController} from '@controllers/progressbar-controller.ts';
import {createPlayback} from '@test/fixtures/playback-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

type TPlayback = ReturnType<typeof createPlayback>;

describe('ProgressbarController', () => {
  let controller: ProgressbarController;
  let container: HTMLElement;
  let bar: HTMLElement;
  let label: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML =
      '<div id="container"><div id="bar"></div><span id="label"></span></div>';
    container = document.getElementById('container') as HTMLElement;
    bar = document.getElementById('bar') as HTMLElement;
    label = document.getElementById('label') as HTMLElement;
    container.getBoundingClientRect = () => ({left: 0, width: 500}) as DOMRect;
    controller = new ProgressbarController();
    controller.init({selectedElement: $(bar), textElement: $(label)});
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  function attach(initial: Parameters<typeof createPlayback>[0] = {}) {
    const engine = createPlayback(initial);
    controller.attach(engine.eventbus, engine.services);
    return engine;
  }

  /** Moves the timeline and tells it, as the engine does */
  function report({playback, eventbus}: TPlayback, position: number) {
    playback.position = position;
    eventbus.broadcast('timeline-time', [position]);
  }

  const click = (clientX: number, target: HTMLElement = container) =>
    target.dispatchEvent(new MouseEvent('click', {clientX, bubbles: true}));

  const shown = () => [bar.style.width, label.textContent];

  test('given init, then operationData holds the configured elements', () => {
    expect(controller.operationData?.selectedElement[0]).toBe(bar);
    expect(controller.operationData?.textElement[0]).toBe(label);
  });

  describe('the progress', () => {
    test('given a timeline of 100 s, when it reports a position, then the width and the text follow it', () => {
      const engine = attach();

      report(engine, 75.25);

      expect(shown()).toEqual(['75.3%', '75%']);
      expect(controller.duration).toBe(100);
    });

    test('given a paused timeline, when the controller is attached, then it shows the position', () => {
      attach({state: 'paused', position: 40});

      expect(shown()).toEqual(['40%', '40%']);
    });

    test('given progress, when the timeline is stopped, then it shows 0%', () => {
      const engine = attach({state: 'playing'});
      report(engine, 50);

      Object.assign(engine.playback, {state: 'stopped', position: 0});
      engine.eventbus.broadcast('timeline-stop', []);

      expect(shown()).toEqual(['0%', '0%']);
    });

    test('given progress, when another timeline becomes the current one, then it shows the position in that one', () => {
      const engine = attach({state: 'playing'});
      report(engine, 50);

      Object.assign(engine.playback, {position: 5, duration: 20});
      engine.eventbus.broadcast('timeline-current-timeline-change', ['other']);

      expect(shown()).toEqual(['25%', '25%']);
    });

    test('given progress, when the next timeline has no end, then it shows 0%', () => {
      const engine = attach({state: 'playing'});
      report(engine, 50);

      engine.playback.duration = Infinity;
      engine.eventbus.broadcast('timeline-current-timeline-change', ['live']);

      expect(shown()).toEqual(['0%', '0%']);
    });

    test('given a paused timeline, when it is seeked, then it shows the new position', () => {
      const engine = attach({state: 'paused'});

      engine.playback.position = 30;
      engine.eventbus.broadcast('timeline-seeked', [30, 100]);

      expect(shown()).toEqual(['30%', '30%']);
    });

    test('given a timeline that ended, when the engine has rewound it, then it stays at 100%', () => {
      const engine = attach({state: 'playing'});

      Object.assign(engine.playback, {state: 'ended', position: 0});
      engine.eventbus.broadcast('timeline-time', [100]);

      expect(shown()).toEqual(['100%', '100%']);
    });

    test('given an unknown duration, when positions are reported, then nothing is shown', () => {
      const engine = attach({duration: undefined});

      report(engine, 0);
      report(engine, 5);

      expect(shown()).toEqual(['', '']);
    });

    test('given a position past the duration, then the progress is 100%', () => {
      const engine = attach({duration: 60});

      report(engine, 90);

      expect(shown()).toEqual(['100%', '100%']);
    });

    test('given 10 of 100 s at 60 reports per second, then the text is written once per whole percent and the width once per 0.1%', () => {
      const selectedElement = $(bar);
      const textElement = $(label);
      const text = vi.spyOn(textElement, 'text');
      const css = vi.spyOn(selectedElement, 'css');
      controller.init({selectedElement, textElement});
      const engine = attach();

      for (let frame = 0; frame <= 600; frame++) {
        report(engine, frame / 60);
      }

      expect(text).toHaveBeenCalledTimes(11);
      expect(
        css.mock.calls.filter(args => String(args[0]) === 'width')
      ).toHaveLength(101);
      expect(shown()).toEqual(['10%', '10%']);
    });

    test('given the controller was detached, when it is attached again, then it writes the progress again', () => {
      const engine = attach({position: 50});
      controller.detach(engine.eventbus);
      label.textContent = '';

      controller.attach(engine.eventbus, engine.services);

      expect(shown()).toEqual(['50%', '50%']);
    });

    test('given the controller was detached, when a position is reported, then nothing is written', () => {
      const engine = attach();
      controller.detach(engine.eventbus);

      report(engine, 50);

      expect(shown()).toEqual(['0%', '0%']);
    });
  });

  describe('a click in the container', () => {
    test('then the timeline goes to that place, to a tenth of a second', () => {
      const {commands} = attach({duration: 5});

      click(123);

      expect(commands).toEqual([['timeline-seek-request', 1.2]]);
    });

    test('given it lands on the text, then the place is measured in the container', () => {
      label.getBoundingClientRect = () => ({left: 400, width: 40}) as DOMRect;
      const {commands} = attach();

      click(420, label);

      expect(commands).toEqual([['timeline-seek-request', 84]]);
    });

    test('given another timeline became the current one, then its duration counts', () => {
      const engine = attach();
      engine.playback.duration = 20;

      click(250);

      expect(engine.commands).toEqual([['timeline-seek-request', 10]]);
    });

    test('given an unknown duration, then nothing is requested', () => {
      const {commands} = attach({duration: undefined});

      click(250);

      expect(commands).toEqual([]);
    });

    test('given the controller was attached twice, then one seek is requested', () => {
      const engine = attach();
      controller.attach(engine.eventbus, engine.services);

      click(250);

      expect(engine.commands).toEqual([['timeline-seek-request', 50]]);
    });
  });

  test('given an inline pointer-events value, when the controller is detached, then it is restored', () => {
    bar.style.pointerEvents = 'auto';
    const {eventbus} = attach();
    expect(bar.style.pointerEvents).toBe('none');

    controller.detach(eventbus);

    expect(bar.style.pointerEvents).toBe('auto');
  });
});
