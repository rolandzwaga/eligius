import {ScrubberController} from '@controllers/scrubber-controller.ts';
import {createPlayback} from '@test/fixtures/playback-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const PAUSE = ['timeline-pause-request'];
const PLAY = ['timeline-play-request'];
const seek = (position: number) => ['timeline-seek-request', position];

describe('ScrubberController', () => {
  let slider: HTMLInputElement;
  let controller: ScrubberController;

  beforeEach(() => {
    vi.useFakeTimers();
    slider = createSlider('');
    controller = new ScrubberController();
  });

  afterEach(() => {
    slider.remove();
    vi.useRealTimers();
  });

  function createSlider(attributes: string) {
    const host = document.createElement('div');
    host.innerHTML = `<input type="range" ${attributes}>`;
    const input = host.querySelector('input')!;
    document.body.append(input);
    return input;
  }

  function attach(
    initial: Parameters<typeof createPlayback>[0] = {},
    data: {translationKey?: string; step?: number; pageStep?: number} = {}
  ) {
    const setup = createPlayback(initial);
    controller.init({selectedElement: $(slider), ...data});
    controller.attach(setup.eventbus, setup.services);
    /** The engine reaches a position */
    const arrive = (position: number) => {
      setup.playback.position = position;
      setup.eventbus.broadcast('timeline-seeked', [position, 100]);
    };
    return {...setup, arrive};
  }

  function pointer(type: string, target: EventTarget = window, init = {}) {
    target.dispatchEvent(
      new PointerEvent(type, {pointerId: 1, button: 0, bubbles: true, ...init})
    );
  }

  /** What the browser does when the handle is moved */
  function drag(value: number) {
    slider.value = String(value);
    slider.dispatchEvent(new Event('input', {bubbles: true}));
  }

  function press(key: string, init = {}) {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    slider.dispatchEvent(event);
    return event;
  }

  const progress = () => slider.style.getPropertyValue('--progress');

  describe('showing the position', () => {
    test('given a timeline that plays halfway, when attached, then the slider shows the position and duration at once', () => {
      attach({state: 'playing', position: 25.5, duration: 102});

      expect([slider.min, slider.max, slider.step, slider.value]).toEqual([
        '0',
        '102',
        'any',
        '25.5',
      ]);
      expect(progress()).toBe('0.25');
      expect(slider.getAttribute('aria-valuetext')).toBe('0:25 / 1:42');
    });

    test('given an ended timeline, whose engine is back at 0, when attached, then the slider is at the end', () => {
      attach({state: 'ended', position: 0});

      expect(slider.value).toBe('100');
    });

    test('given an element with its own step, then it is kept', () => {
      slider.step = '0.5';
      attach({position: 3.2});

      expect(slider.step).toBe('0.5');
    });

    test('given a longer timeline after a switch, then the maximum and the position follow', () => {
      const {playback, eventbus} = attach({position: 90});

      Object.assign(playback, {position: 150, duration: 200});
      eventbus.broadcast('timeline-current-timeline-change', ['other']);

      expect([slider.max, slider.value, progress()]).toEqual([
        '200',
        '150',
        '0.75',
      ]);
    });

    test.each([undefined, Number.NaN, Number.POSITIVE_INFINITY, 0])(
      'given the duration %s, then the slider is empty and does not seek or pause',
      duration => {
        const {commands} = attach({duration, state: 'playing'});

        drag(0);
        press('ArrowRight');

        expect([slider.max, slider.value, progress()]).toEqual(['0', '0', '0']);
        expect(commands).toEqual([]);
      }
    );

    test('given a translation key, when the language changes, then the value text is translated again', () => {
      const {playback, eventbus} = attach(
        {position: 5, texts: {at: '{{seconds}} of {{total}}'}},
        {translationKey: 'at'}
      );
      expect(slider.getAttribute('aria-valuetext')).toBe('5 of 100');

      playback.texts = {at: '{{seconds}} van {{total}}'};
      eventbus.broadcast('language-change', ['nl-NL']);

      expect(slider.getAttribute('aria-valuetext')).toBe('5 van 100');
    });
  });

  describe('dragging', () => {
    test('given a playing timeline, when the handle is held and released, then it pauses and goes on', () => {
      const {commands, arrive} = attach({state: 'playing', position: 10});

      pointer('pointerdown', slider);
      drag(40);
      arrive(40);
      pointer('pointerup');

      expect(commands).toEqual([PAUSE, seek(40), PLAY]);
    });

    test('given a paused timeline, when dragged, then it stays paused', () => {
      const {commands, arrive} = attach({state: 'paused', position: 10});

      pointer('pointerdown', slider);
      drag(40);
      arrive(40);
      pointer('pointerup');

      expect(commands).toEqual([seek(40)]);
    });

    test.each(['pointercancel', 'change'])(
      'given a held handle, when only %s reports the end, then the timeline goes on once',
      type => {
        const {commands} = attach({state: 'playing'});
        pointer('pointerdown', slider);

        if (type === 'change') {
          slider.dispatchEvent(new Event(type));
        } else {
          pointer(type);
        }
        pointer('pointerup');

        expect(commands).toEqual([PAUSE, PLAY]);
      }
    );

    test('given another button or a second finger, then the drag neither starts nor ends', () => {
      const {commands} = attach({state: 'playing'});
      pointer('pointerdown', slider, {button: 2});
      expect(commands).toEqual([]);

      pointer('pointerdown', slider);
      pointer('pointerdown', slider, {pointerId: 2});
      pointer('pointerup', window, {pointerId: 2});

      expect(commands).toEqual([PAUSE]);
    });

    test('given a held handle, when the timeline reports positions, then the handle stays with the pointer', () => {
      const {playback, eventbus, arrive} = attach({position: 10});
      pointer('pointerdown', slider);
      drag(40);
      arrive(39.9);
      playback.position = 12;
      eventbus.broadcast('timeline-time', [12]);

      expect(slider.value).toBe('40');
      pointer('pointerup');
      expect(slider.value).toBe('12');
    });

    test('given a stop while the handle is held, then releasing it does not play', () => {
      const {playback, eventbus, commands} = attach({state: 'playing'});
      pointer('pointerdown', slider);

      playback.state = 'stopped';
      eventbus.broadcast('timeline-stop', []);
      pointer('pointerup');

      expect(commands).toEqual([PAUSE]);
    });
  });

  describe('one seek at a time', () => {
    test('given a seek that runs, when the handle moves on, then only the newest position follows it', () => {
      const {commands, arrive} = attach();
      pointer('pointerdown', slider);

      drag(10);
      drag(20);
      drag(30);
      expect(commands).toEqual([seek(10)]);
      arrive(10);
      expect(commands).toEqual([seek(10), seek(30)]);
      arrive(30);

      expect(commands).toEqual([seek(10), seek(30)]);
    });

    test('given a position that waits, when the handle is released, then it is sought before the timeline goes on', () => {
      const {commands} = attach({state: 'playing'});
      pointer('pointerdown', slider);
      drag(10);
      drag(30);

      pointer('pointerup');

      expect(commands).toEqual([PAUSE, seek(10), seek(30), PLAY]);
    });

    test('given a seek that fails, then the waiting position follows and afterwards the slider shows where the timeline is', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const {eventbus, commands} = attach({position: 5});
      press('End');
      press('Home');

      eventbus.broadcast('engine-command-error', ['seek', new Error('no')]);
      expect(commands).toEqual([seek(100), seek(0)]);
      eventbus.broadcast('engine-command-error', ['seek', new Error('no')]);

      expect(slider.value).toBe('5');
    });

    test('given an error of another command, then the seek still runs', () => {
      const {eventbus, commands} = attach();
      press('End');
      press('Home');

      eventbus.broadcast('engine-command-error', ['start', new Error('no')]);

      expect(commands).toEqual([seek(100)]);
    });

    test('given a seek without an answer, then the slider waits half a second and follows the timeline again', () => {
      const {playback, eventbus, commands} = attach({position: 5});
      press('End');
      press('Home');

      vi.advanceTimersByTime(499);
      expect(commands).toEqual([seek(100)]);
      vi.advanceTimersByTime(1);
      expect(commands).toEqual([seek(100), seek(0)]);
      vi.advanceTimersByTime(500);
      expect(slider.value).toBe('5');
      playback.position = 6;
      eventbus.broadcast('timeline-time', [6]);

      expect(slider.value).toBe('6');
    });

    test('given a jump of something else that overtakes the seek, then the slider shows that position', () => {
      const {arrive} = attach();
      press('End');

      arrive(42);

      expect(slider.value).toBe('42');
      expect(vi.getTimerCount()).toBe(0);
    });

    test('given a timeline switch, then a position that waits is dropped', () => {
      const {playback, eventbus, commands} = attach();
      press('End');
      press('PageDown');

      Object.assign(playback, {position: 0, duration: 20});
      eventbus.broadcast('timeline-current-timeline-change', ['other']);
      vi.advanceTimersByTime(1000);

      expect(commands).toEqual([seek(100)]);
      expect(slider.value).toBe('0');
    });
  });

  describe('keys', () => {
    test.each([
      ['ArrowRight', 51],
      ['ArrowUp', 51],
      ['ArrowLeft', 49],
      ['ArrowDown', 49],
      ['PageUp', 60],
      ['PageDown', 40],
      ['Home', 0],
      ['End', 100],
    ])('given %s at 50, then it seeks to %d', (key, position) => {
      const {commands} = attach({position: 50});

      const event = press(key);

      expect(commands).toEqual([seek(position)]);
      expect(slider.value).toBe(String(position));
      expect(event.defaultPrevented).toBe(true);
    });

    test('given a step and a page step, then the keys use them', () => {
      const {commands, arrive} = attach(
        {position: 50},
        {step: 5, pageStep: 25}
      );

      press('ArrowLeft');
      arrive(45);
      press('PageUp');

      expect(commands).toEqual([seek(45), seek(70)]);
    });

    test('given quick presses while a seek runs, then they add up', () => {
      const {commands, arrive} = attach({position: 50});

      press('ArrowRight');
      press('ArrowRight');
      press('ArrowRight');
      arrive(51);

      expect(commands).toEqual([seek(51), seek(53)]);
    });

    test('given a position near the end or the start, then the target stays inside', () => {
      const {commands, arrive} = attach({position: 99.5});

      press('ArrowRight');
      arrive(0.5);
      press('ArrowLeft');

      expect(commands).toEqual([seek(100), seek(0)]);
    });

    test('given right to left text, then the left arrow goes forward', () => {
      slider.style.direction = 'rtl';
      const {commands} = attach({position: 50});

      press('ArrowLeft');

      expect(commands).toEqual([seek(51)]);
    });

    test('given a key of the slider, then key bindings of the page do not get it, and other keys and shortcuts do', () => {
      const onKey = vi.fn((event: KeyboardEvent) => event.key);
      document.addEventListener('keydown', onKey);
      const {commands} = attach();

      press('ArrowRight');
      press('ArrowRight', {altKey: true});
      press('a');
      document.removeEventListener('keydown', onKey);

      expect(onKey.mock.results.map(({value}) => value)).toEqual([
        'ArrowRight',
        'a',
      ]);
      expect(commands).toEqual([seek(1)]);
    });
  });

  describe('init, attach and detach', () => {
    test.each([
      {step: 0},
      {step: -1},
      {pageStep: Number.NaN},
      {step: '2' as unknown as number},
    ])('given %o, then init throws', data => {
      expect(() =>
        controller.init({selectedElement: $(slider), ...data})
      ).toThrow(/must be a number of seconds above 0/);
    });

    test('given another element than a range input, then attach throws and changes nothing', () => {
      const {eventbus, services, on} = createPlayback();
      const text = $('<input type="text">');
      controller.init({selectedElement: text});

      expect(() => controller.attach(eventbus, services)).toThrow(
        /must be an <input type="range">, got <input>/
      );
      expect(text[0].outerHTML).toBe('<input type="text">');
      expect(on).not.toHaveBeenCalled();
    });

    test.each([
      '',
      'min="5" max="50" step="5" value="20" aria-valuetext="mine" style="color: red; --progress: 7;"',
    ])(
      'given the attributes [%s], when detached, then the element is as it was',
      attributes => {
        slider.remove();
        slider = createSlider(attributes);
        const before = [slider.outerHTML, slider.value];
        const {eventbus} = attach({position: 77});
        expect(slider.outerHTML).not.toBe(before[0]);

        controller.detach(eventbus);
        controller.detach(eventbus);

        expect([slider.outerHTML, slider.value]).toEqual(before);
      }
    );

    test('given a held handle and a seek that runs, when detached, then no timer, command or listener is left', () => {
      const {playback, eventbus, commands} = attach({state: 'playing'});
      pointer('pointerdown', slider);
      drag(10);
      drag(20);
      const value = '50';

      controller.detach(eventbus);
      commands.length = 0;
      pointer('pointerup');
      drag(Number(value));
      press('End');
      playback.position = 9;
      eventbus.broadcast('timeline-time', [9]);

      expect(vi.getTimerCount()).toBe(0);
      expect(commands).toEqual([]);
      expect(slider.value).toBe(value);
    });
  });
});
