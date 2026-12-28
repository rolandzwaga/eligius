import {BaseController} from '@controllers/base-controller.ts';
import {readPlayback} from '@controllers/helper/playback.ts';
import {
  assertTimeFormat,
  formatTime,
  getTimeValues,
} from '@controllers/helper/time-text.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IEngineServices} from '@/engine-services.ts';

export interface IPositionTextControllerOperationData {
  /**
   * The element that shows the position
   *
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * The text, with placeholders for the position (`{{position}}`,
   * `{{seconds}}`, `{{tenths}}`) and the duration (`{{duration}}`,
   * `{{total}}`, `{{totalTenths}}`). Defaults to `{{position}}`, which shows
   * `1:05`.
   */
  format?: string;
  /**
   * Translation key of the text, with the same placeholders. It wins over
   * `format`, which is only used when the translation is missing.
   *
   * @type=ParameterType:labelId
   */
  translationKey?: string;
}

const DEFAULT_FORMAT = '{{position}}';

const POSITION_EVENTS = [
  'timeline-time',
  'timeline-seeked',
  'timeline-stop',
  'timeline-duration',
  'timeline-current-timeline-change',
  'language-change',
] as const;

/**
 * Writes the position of the timeline in the selected element, as text, and
 * keeps it up to date while playing, after a seek, a stop and a timeline
 * switch, and in the current language. Once the timeline has ended it shows
 * the duration.
 *
 * A `format`, or the translation named by `translationKey`, may use these
 * placeholders, all rounded down:
 *
 * | Placeholder | Shows |
 * |---|---|
 * | `{{position}}`, `{{duration}}` | minutes and seconds: `1:05`, or `1:01:05` from an hour |
 * | `{{seconds}}`, `{{total}}` | the position and the duration in whole seconds: `65` |
 * | `{{tenths}}`, `{{totalTenths}}` | the same with one decimal: `65.3` |
 *
 * The text is plain text: markup in it is shown, not rendered. It is not an
 * `aria-live` region, or a screen reader would read every second aloud.
 * Detach gives the element its own content back.
 *
 * @example
 * ```json
 * {
 *   "systemName": "addControllerToElement",
 *   "operationData": {"format": "{{position}} / {{duration}}"}
 * }
 * ```
 */
export class PositionTextController extends BaseController<IPositionTextControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'format',
    'translationKey',
  ] as const satisfies readonly (keyof IPositionTextControllerOperationData)[];

  name: string = 'PositionTextController';
  private _elements: HTMLElement[] = [];
  /** The text written last, so an unchanged one is not written again */
  private _text: string | null = null;

  /**
   * @throws Error when `format` has an unknown placeholder
   */
  init(operationData: IPositionTextControllerOperationData) {
    if (operationData.format !== undefined) {
      assertTimeFormat(operationData.format, this.name);
    }
    this.operationData = {...operationData};
  }

  /**
   * Shows the position and starts following it. Does nothing without a
   * selected element.
   *
   * @param eventbus - The engine's eventbus: position, duration, translations
   * @param services - The engine's services: the position
   */
  attach(eventbus: IEventbus, services: IEngineServices) {
    const elements = this.operationData?.selectedElement?.toArray() ?? [];
    if (!elements.length) {
      return;
    }

    this.beginAttach(eventbus);
    this._elements = elements;
    for (const element of elements) {
      const nodes = [...element.childNodes];
      this.eventListeners.push(() => element.replaceChildren(...nodes));
    }
    const refresh = () => this._show(eventbus, services);
    for (const eventName of POSITION_EVENTS) {
      this.addListener(eventbus, eventName, refresh);
    }
    refresh();
  }

  /**
   * Stops following the position and restores the content of the element.
   * Safe to call more than once.
   *
   * @param eventbus - The engine's eventbus
   */
  detach(eventbus: IEventbus) {
    super.detach(eventbus);
    this._elements = [];
    this._text = null;
  }

  private _show(eventbus: IEventbus, services: IEngineServices) {
    const {format = DEFAULT_FORMAT, translationKey} = this.operationData ?? {};
    const {position, duration} = readPlayback(eventbus, services);
    const values = getTimeValues(position, duration);
    const text =
      (translationKey &&
        eventbus.request('request-translation', translationKey, values)) ||
      formatTime(format, values);
    if (text === this._text) {
      return;
    }
    this._text = text;
    for (const element of this._elements) {
      element.textContent = text;
    }
  }
}
