import {BaseController} from '@controllers/base-controller.ts';
import {restoreAttribute} from '@controllers/helper/restore-element.ts';
import type {IEventbus} from '@eventbus/types.ts';

export interface ICaptionsToggleControllerOperationData {
  /**
   * The button, or all the buttons, that switch the captions
   *
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * Translation key of the `aria-label`, for example "Captions". It names the
   * button, not its state: a screen reader adds "pressed" itself.
   *
   * @type=ParameterType:labelId
   */
  translationKey?: string;
}

/** Everything that can change what the buttons show */
const STATE_EVENTS = [
  'captions-change',
  'timeline-current-timeline-change',
  'language-change',
] as const;

/**
 * Makes the selected buttons switch the captions of the video on and off (the
 * `tracks` of `VideoPositionSource`). Use `<button type="button">` elements.
 *
 * - `aria-pressed` is `true` while the captions show, and `false` otherwise.
 * - `data-state` is `showing`, `hidden` or `unavailable`, for your CSS. A
 *   timeline without captions makes it `unavailable`; the button then has
 *   `aria-disabled="true"` and a click does nothing.
 * - `aria-label` is the translation of `translationKey`, when there is one; it
 *   follows `language-change`. Without a key, or when the translation is
 *   missing, the button keeps its own label.
 *
 * A click broadcasts `captions-toggle-request`. The choice holds for every
 * timeline of the engine.
 *
 * Detach gives the buttons back the attributes they had.
 *
 * @example
 * ```json
 * [
 *   {"systemName": "selectElement", "operationData": {"selector": "#captions"}},
 *   {"systemName": "getControllerInstance", "operationData": {"systemName": "CaptionsToggleController"}},
 *   {"systemName": "addControllerToElement", "operationData": {"translationKey": "player.captions"}}
 * ]
 * ```
 */
export class CaptionsToggleController extends BaseController<ICaptionsToggleControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'translationKey',
  ] as const satisfies readonly (keyof ICaptionsToggleControllerOperationData)[];

  name: string = 'CaptionsToggleController';

  init(operationData: ICaptionsToggleControllerOperationData) {
    this.operationData = {...operationData};
  }

  /**
   * Shows whether the captions are on and starts following it. Does nothing
   * without a selected element.
   *
   * @param eventbus - The engine's eventbus: captions and translations
   */
  attach(eventbus: IEventbus) {
    const {selectedElement, translationKey} = this.operationData ?? {};
    const elements = selectedElement?.toArray() ?? [];
    if (!elements.length) {
      return;
    }

    this.beginAttach(eventbus);
    const buttons = elements.map(element => ({
      element,
      restoreLabel: restoreAttribute(element, 'aria-label'),
      restoreDisabled: restoreAttribute(element, 'aria-disabled'),
    }));
    const show = () => {
      const state = eventbus.request('captions-state-request') ?? 'unavailable';
      const label =
        translationKey &&
        eventbus.request('request-translation', translationKey);
      for (const {element, restoreLabel, restoreDisabled} of buttons) {
        element.setAttribute('data-state', state);
        element.setAttribute('aria-pressed', String(state === 'showing'));
        if (state === 'unavailable') {
          element.setAttribute('aria-disabled', 'true');
        } else {
          restoreDisabled();
        }
        if (label) {
          element.setAttribute('aria-label', label);
        } else {
          restoreLabel();
        }
      }
    };
    const toggle = (event: Event) => {
      event.preventDefault();
      eventbus.broadcast('captions-toggle-request', []);
    };

    for (const {element, restoreLabel, restoreDisabled} of buttons) {
      element.addEventListener('click', toggle);
      this.eventListeners.push(
        () => element.removeEventListener('click', toggle),
        restoreLabel,
        restoreDisabled,
        restoreAttribute(element, 'data-state'),
        restoreAttribute(element, 'aria-pressed')
      );
    }
    for (const eventName of STATE_EVENTS) {
      this.addListener(eventbus, eventName, show);
    }
    show();
  }
}
