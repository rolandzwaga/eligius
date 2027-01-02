import {BaseController} from '@controllers/base-controller.ts';
import {restoreAttribute} from '@controllers/helper/restore-element.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {TLanguageCode} from '@/types.ts';

export interface ILanguageControllerOperationData {
  /**
   * The element that contains the buttons, one per language, each with the
   * language code as its `value`
   *
   * @dependency
   * @element=:has(button[value]:not([value=""]))
   * @otherwise=throws
   */
  selectedElement: JQuery;
}

const BUTTON_SELECTOR = 'button[value]:not([value=""])';

/**
 * Makes the buttons in the selected element choose the language. Every
 * `<button value="nl-NL">` in it names a language of the configuration's
 * `locales`; other elements are left alone.
 *
 * A click broadcasts `language-change`, so all labels follow. The button of
 * the current language has `aria-current="true"`, also when something else
 * changes the language. A click on that button does nothing.
 *
 * Give a button the `lang` of its own text, so a screen reader pronounces it
 * right: `<button type="button" value="nl-NL" lang="nl">Nederlands</button>`.
 *
 * The controller does not remember the choice. The engine factory option
 * `languagePreference` does, in the address and in local storage.
 *
 * Detach gives the buttons back the `aria-current` they had.
 *
 * @example
 * ```json
 * [
 *   {"systemName": "selectElement", "operationData": {"selector": "#languages"}},
 *   {"systemName": "getControllerInstance", "operationData": {"systemName": "LanguageController"}},
 *   {"systemName": "addControllerToElement", "operationData": {}}
 * ]
 * ```
 */
export class LanguageController extends BaseController<ILanguageControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys =
    [] as const satisfies readonly (keyof ILanguageControllerOperationData)[];

  name: string = 'LanguageController';

  init(operationData: ILanguageControllerOperationData) {
    this.operationData = {...operationData};
  }

  /**
   * Marks the button of the current language and starts following it. Does
   * nothing without a selected element.
   *
   * @param eventbus - The engine's eventbus: the language
   * @throws Error when the element contains no button with a `value`
   */
  attach(eventbus: IEventbus) {
    const container = this.operationData?.selectedElement;
    if (!container?.length) {
      return;
    }
    const buttons = container
      .find(BUTTON_SELECTOR)
      .toArray() as HTMLButtonElement[];
    if (!buttons.length) {
      throw new Error(
        `${this.name}: the selected element contains no language buttons. Give it one per language, such as <button value="nl-NL">.`
      );
    }

    this.beginAttach(eventbus);
    const getLanguage = () => eventbus.request('request-current-language');
    const show = () => {
      const language = getLanguage();
      for (const button of buttons) {
        if (button.value === language) {
          button.setAttribute('aria-current', 'true');
        } else {
          button.removeAttribute('aria-current');
        }
      }
    };
    for (const button of buttons) {
      const choose = (event: Event) => {
        event.preventDefault();
        if (button.value !== getLanguage()) {
          eventbus.broadcast('language-change', [
            button.value as TLanguageCode,
          ]);
        }
      };
      button.addEventListener('click', choose);
      this.eventListeners.push(
        () => button.removeEventListener('click', choose),
        restoreAttribute(button, 'aria-current')
      );
    }
    this.addListener(eventbus, 'language-change', show);
    show();
  }
}
