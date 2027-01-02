import {BaseController} from '@controllers/base-controller.ts';
import {readPlayback} from '@controllers/helper/playback.ts';
import {
  restoreAttribute,
  restoreStyleProperty,
} from '@controllers/helper/restore-element.ts';
import {formatTime, getTimeValues} from '@controllers/helper/time-text.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IEngineServices} from '@/engine-services.ts';

export interface IScrubberControllerOperationData {
  /**
   * The slider, an `<input type="range">`
   *
   * @dependency
   * @element=input[type="range" i]
   * @otherwise=throws
   */
  selectedElement: JQuery;
  /**
   * Translation key of the `aria-valuetext`, what a screen reader says for
   * the position. It may use the placeholders of `PositionTextController`,
   * for example `{{seconds}} of {{total}} seconds`. Without it, or when the
   * translation is missing, the text is `1:05 / 2:30`.
   *
   * @type=ParameterType:labelId
   */
  translationKey?: string;
  /**
   * How far an arrow key goes, in seconds. Defaults to 1.
   *
   * @unit=seconds
   * @above=0
   * @otherwise=throws
   */
  step?: number;
  /**
   * How far Page Up and Page Down go, in seconds. Defaults to 10.
   *
   * @unit=seconds
   * @above=0
   * @otherwise=throws
   */
  pageStep?: number;
}

const DEFAULT_STEP = 1;
const DEFAULT_PAGE_STEP = 10;
const DEFAULT_VALUE_TEXT = '{{position}} / {{duration}}';
/** From 0 to 1: how far the timeline is, for CSS */
const PROGRESS_PROPERTY = '--progress';

/**
 * How long the newest position waits for the seek before it, in
 * milliseconds. A seek can take longer (slow end operations, a video that
 * loads), or be ignored without an event.
 */
const SEEK_PATIENCE_MS = 500;

/**
 * Makes an `<input type="range">` show the position of the timeline and move
 * it. The browser brings the handle, the dragging and the touch screen.
 *
 * - The slider runs from 0 to the duration, in seconds, and follows both,
 *   also after a timeline switch. Its `step` becomes `any` unless the element
 *   has a `step` of its own.
 * - Dragging seeks. A playing timeline pauses while the handle is held and
 *   goes on when it is released.
 * - The arrow keys go `step` seconds, Page Up and Page Down `pageStep`
 *   seconds, Home and End to the start and the end. These keys do not reach
 *   key bindings of the program or of a keyboard timeline.
 * - While one seek runs, only the newest position waits, so the picture
 *   follows a drag. A seek that fails, is ignored, or is overtaken by another
 *   jump never blocks the slider.
 * - `aria-valuetext` holds the position as text, in the current language.
 *   Give the element its own label (`aria-label` or a `<label>`).
 * - The CSS variable `--progress` on the element is the position from 0 to 1,
 *   to colour the part of the track that has played.
 *
 * Detach gives the element back its attributes, value and inline style.
 *
 * @example
 * ```json
 * {
 *   "systemName": "addControllerToElement",
 *   "operationData": {"translationKey": "player.position", "step": 5}
 * }
 * ```
 */
export class ScrubberController extends BaseController<IScrubberControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'translationKey',
    'step',
    'pageStep',
  ] as const satisfies readonly (keyof IScrubberControllerOperationData)[];

  name: string = 'ScrubberController';
  private _slider: HTMLInputElement | null = null;
  private _eventbus: IEventbus | null = null;
  private _services: IEngineServices | null = null;
  /** Whether a pointer holds the handle: it shows the pointer then */
  private _held = false;
  /** Whether the timeline plays on when the handle is released */
  private _goesOn = false;
  /** The position of the seek the engine works on */
  private _running: number | null = null;
  /** The newest position asked for since; it waits for the running seek */
  private _wanted: number | null = null;
  private _patience: ReturnType<typeof setTimeout> | undefined;

  /**
   * @throws Error when `step` or `pageStep` is not a positive number
   */
  init(operationData: IScrubberControllerOperationData) {
    for (const key of ['step', 'pageStep'] as const) {
      const value: unknown = operationData[key];
      if (
        value !== undefined &&
        !(typeof value === 'number' && Number.isFinite(value) && value > 0)
      ) {
        throw new Error(
          `${this.name}: ${key} must be a number of seconds above 0, got ${JSON.stringify(value)}`
        );
      }
    }
    this.operationData = {...operationData};
  }

  /**
   * Shows the position and starts following it. Uses the first selected
   * element, and does nothing without one.
   *
   * @param eventbus - The engine's eventbus
   * @param services - The engine's services: the position
   * @throws Error when the element is not an `<input type="range">`; nothing
   * was changed then
   */
  attach(eventbus: IEventbus, services: IEngineServices) {
    const element = this.operationData?.selectedElement?.[0];
    if (!element) {
      return;
    }
    if (!isRangeInput(element)) {
      throw new Error(
        `${this.name}: the selected element must be an <input type="range">, got <${element.localName}>`
      );
    }

    this.beginAttach(eventbus);
    this._slider = element;
    this._eventbus = eventbus;
    this._services = services;
    this._rememberSlider(element);
    element.min = '0';
    if (!element.hasAttribute('step')) {
      element.step = 'any';
    }

    this._followEngine(eventbus);
    this._followPointer(element);
    this._listen(element, 'input', () => this._seek(Number(element.value)));
    this._listen(element, 'keydown', this._onKey);
    this._showPosition();
  }

  /**
   * Stops following the engine and the user, and restores the element. A
   * timeline that waits for the handle stays paused. Safe to call more than
   * once.
   *
   * @param eventbus - The engine's eventbus
   */
  detach(eventbus: IEventbus) {
    super.detach(eventbus);
    this._forgetSeeks();
    this._held = false;
    this._goesOn = false;
    this._slider = null;
    this._eventbus = null;
    this._services = null;
  }

  private _rememberSlider(slider: HTMLInputElement) {
    const {value} = slider;
    const undo = [
      ...['min', 'max', 'step', 'aria-valuetext'].map(name =>
        restoreAttribute(slider, name)
      ),
      restoreStyleProperty(slider, PROGRESS_PROPERTY),
      // Last: the browser keeps the value between min and max
      () => {
        slider.value = value;
      },
    ];
    this.eventListeners.push(() => undo.forEach(restore => restore()));
  }

  private _followEngine(eventbus: IEventbus) {
    const follow = () => {
      if (!this._held && this._running === null) {
        this._showPosition();
      }
    };
    this.addListener(eventbus, 'timeline-time', follow);
    this.addListener(eventbus, 'timeline-duration', follow);
    this.addListener(eventbus, 'language-change', () =>
      this._show(this._getHeading())
    );
    // Also after a seek of someone else that overtook the one that runs
    this.addListener(eventbus, 'timeline-seeked', this._onSettled);
    this.addListener(eventbus, 'engine-command-error', command => {
      if (command === 'seek' && this._running !== null) {
        this._onSettled();
      }
    });
    this.addListener(eventbus, 'timeline-stop', () => {
      this._goesOn = false;
      this._startOver();
    });
    this.addListener(
      eventbus,
      'timeline-current-timeline-change',
      this._startOver
    );
  }

  private _followPointer(slider: HTMLInputElement) {
    let pointerId: number | undefined;
    this._listen(slider, 'pointerdown', event => {
      if (event.button !== 0 || this._held) {
        return;
      }
      pointerId = event.pointerId;
      this._hold();
    });
    // On the window: the pointer may be anywhere when it is released
    const view = slider.ownerDocument.defaultView ?? window;
    const release = (event: PointerEvent) => {
      if (event.pointerId === pointerId) {
        this._release();
      }
    };
    this._listen(view, 'pointerup', release);
    this._listen(view, 'pointercancel', release);
    // The browser's own end of a drag, should the pointer event be missed
    this._listen(slider, 'change', () => this._release());
  }

  private _listen<K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void
  ) {
    const listener = handler.bind(this) as EventListener;
    // Capture, so a handler that stops the event does not hide a release
    target.addEventListener(type, listener, true);
    this.eventListeners.push(() =>
      target.removeEventListener(type, listener, true)
    );
  }

  private _hold() {
    this._held = true;
    this._goesOn = this._read()?.state === 'playing';
    if (this._goesOn) {
      this._eventbus?.broadcast('timeline-pause-request', []);
    }
  }

  private _release() {
    if (!this._held) {
      return;
    }
    this._held = false;
    if (this._wanted !== null) {
      // Do not wait any longer, so the timeline goes on from the last
      // position: the engine runs the commands in this order
      this._startSeek(this._wanted);
    }
    if (this._goesOn) {
      this._goesOn = false;
      this._eventbus?.broadcast('timeline-play-request', []);
    }
    if (this._running === null) {
      this._showPosition();
    }
  }

  private _onKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const target = this._getKeyTarget(event.key);
    if (target === undefined) {
      return;
    }
    // The slider's own step would come on top, and so would a key binding
    // for the same key
    event.preventDefault();
    event.stopPropagation();
    this._seek(target);
  }

  private _getKeyTarget(key: string): number | undefined {
    const {step = DEFAULT_STEP, pageStep = DEFAULT_PAGE_STEP} =
      this.operationData ?? {};
    const forward = this._isRightToLeft() ? -step : step;
    const from = this._getHeading();
    switch (key) {
      case 'ArrowRight':
        return from + forward;
      case 'ArrowLeft':
        return from - forward;
      case 'ArrowUp':
        return from + step;
      case 'ArrowDown':
        return from - step;
      case 'PageUp':
        return from + pageStep;
      case 'PageDown':
        return from - pageStep;
      case 'Home':
        return 0;
      case 'End':
        return this._read()?.duration;
      default:
        return undefined;
    }
  }

  private _isRightToLeft(): boolean {
    return (
      this._slider !== null &&
      getComputedStyle(this._slider).direction === 'rtl'
    );
  }

  /** Where the timeline is, or where the slider has sent it */
  private _getHeading(): number {
    return this._wanted ?? this._running ?? this._read()?.position ?? 0;
  }

  private _seek(position: number) {
    const duration = this._read()?.duration ?? 0;
    if (!(duration > 0)) {
      return;
    }
    const target = Math.min(Math.max(position, 0), duration);
    if (this._running === null) {
      this._startSeek(target);
    } else {
      this._wanted = target;
    }
    this._show(this._getHeading());
  }

  private _startSeek(target: number) {
    this._forgetSeeks();
    this._running = target;
    this._patience = setTimeout(() => this._onSettled(), SEEK_PATIENCE_MS);
    this._eventbus?.broadcast('timeline-seek-request', [target]);
  }

  /** The running seek is over, or has had its time: on to the newest one */
  private _onSettled() {
    const wanted = this._wanted;
    this._forgetSeeks();
    if (wanted !== null) {
      this._startSeek(wanted);
    } else if (!this._held) {
      this._showPosition();
    }
  }

  /** The engine went elsewhere: the positions asked for mean nothing there */
  private _startOver() {
    this._forgetSeeks();
    this._showPosition();
  }

  private _forgetSeeks() {
    clearTimeout(this._patience);
    this._patience = undefined;
    this._running = null;
    this._wanted = null;
  }

  private _read() {
    return this._eventbus && this._services
      ? readPlayback(this._eventbus, this._services)
      : undefined;
  }

  private _showPosition() {
    this._show(this._read()?.position ?? 0);
  }

  private _show(position: number) {
    const slider = this._slider;
    const eventbus = this._eventbus;
    if (!slider || !eventbus) {
      return;
    }
    const duration = this._read()?.duration ?? 0;
    // First the maximum: the browser keeps the value below it
    setIfChanged(slider, 'max', String(duration));
    if (Number(slider.value) !== position) {
      slider.value = String(position);
    }
    const progress = duration > 0 ? Math.min(position / duration, 1) : 0;
    slider.style.setProperty(PROGRESS_PROPERTY, String(+progress.toFixed(4)));

    const key = this.operationData?.translationKey;
    const values = getTimeValues(position, duration);
    const text =
      (key && eventbus.request('request-translation', key, values)) ||
      formatTime(DEFAULT_VALUE_TEXT, values);
    setIfChanged(slider, 'aria-valuetext', text);
  }
}

function isRangeInput(element: HTMLElement): element is HTMLInputElement {
  return (
    element.localName === 'input' &&
    (element as HTMLInputElement).type === 'range'
  );
}

function setIfChanged(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}
