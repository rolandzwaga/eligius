import {BaseController} from '@controllers/base-controller.ts';
import {readPlayback} from '@controllers/helper/playback.ts';
import {restoreAttribute} from '@controllers/helper/restore-element.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IEngineServices} from '@/engine-services.ts';

export interface IPlayToggleControllerOperationData {
  /**
   * The button, or all the buttons, that play and pause
   *
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * Translation key of the `aria-label` while a click plays the timeline,
   * for example "Play".
   *
   * @type=ParameterType:labelId
   */
  playTranslationKey?: string;
  /**
   * Translation key of the `aria-label` while the timeline plays, for
   * example "Pause".
   *
   * @type=ParameterType:labelId
   */
  pauseTranslationKey?: string;
  /**
   * Translation key of the `aria-label` once the timeline has ended, for
   * example "Play again". Defaults to `playTranslationKey`.
   *
   * @type=ParameterType:labelId
   */
  replayTranslationKey?: string;
}

/** What the buttons show in `data-state` */
type TButtonState = 'playing' | 'paused' | 'ended';

interface IToggleButton {
  readonly element: HTMLElement;
  readonly restoreState: () => void;
  readonly restoreLabel: () => void;
}

/** Everything that can change the play state or put the timeline at its end */
const STATE_EVENTS = [
  'timeline-play',
  'timeline-pause',
  'timeline-stop',
  'timeline-firstframe',
  'timeline-restart',
  'timeline-seeked',
  'timeline-current-timeline-change',
  'engine-command-error',
  'language-change',
] as const;

/**
 * Makes the selected buttons play and pause the timeline, and shows on them
 * what the engine does. Use `<button type="button">` elements; the icon is a
 * matter of CSS.
 *
 * - `data-state` is `playing`, `paused` or `ended`. A stopped timeline, and
 *   one that has not started yet, is `paused`. It follows the engine, so also
 *   the space key, a scrubber or an action that pauses, and it is right when
 *   the controller is attached while the timeline plays.
 * - `aria-label` names what a click does, when translation keys are given; it
 *   follows `language-change`. Without a key, or when the translation is
 *   missing, the button keeps its own label.
 *
 * A click broadcasts `timeline-play-toggle-request`. At the end of the
 * timeline it plays again from the start, also when the timeline was dragged
 * there.
 *
 * The space key on a focused button clicks it, as usual. When the program
 * binds the space key as well (`KeyboardController`), one press toggles once:
 * a key press whose default was prevented does not click the button.
 *
 * Detach gives the buttons back the attributes they had.
 *
 * @example
 * ```json
 * {
 *   "systemName": "addControllerToElement",
 *   "operationData": {
 *     "playTranslationKey": "player.play",
 *     "pauseTranslationKey": "player.pause",
 *     "replayTranslationKey": "player.again"
 *   }
 * }
 * ```
 */
export class PlayToggleController extends BaseController<IPlayToggleControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'playTranslationKey',
    'pauseTranslationKey',
    'replayTranslationKey',
  ] as const satisfies readonly (keyof IPlayToggleControllerOperationData)[];

  name: string = 'PlayToggleController';
  private _buttons: IToggleButton[] = [];

  init(operationData: IPlayToggleControllerOperationData) {
    this.operationData = {...operationData};
  }

  /**
   * Shows the play state and starts following it. Does nothing without a
   * selected element.
   *
   * @param eventbus - The engine's eventbus: play state and translations
   * @param services - The engine's services: the position
   */
  attach(eventbus: IEventbus, services: IEngineServices) {
    const elements = this.operationData?.selectedElement?.toArray() ?? [];
    if (!elements.length) {
      return;
    }

    this.beginAttach(eventbus);
    this._buttons = elements.map(element => ({
      element,
      restoreState: restoreAttribute(element, 'data-state'),
      restoreLabel: restoreAttribute(element, 'aria-label'),
    }));

    const refresh = () => this._show(eventbus, services);
    for (const eventName of STATE_EVENTS) {
      this.addListener(eventbus, eventName, refresh);
    }
    // The timeline is still active while it reports its end, and stays so
    // when it loops
    this.addListener(eventbus, 'timeline-complete', () =>
      queueMicrotask(() => {
        if (this.isAttached) {
          refresh();
        }
      })
    );
    for (const element of elements) {
      this._listen(element, () => toggle(eventbus, services));
    }
    refresh();
  }

  /**
   * Stops following the engine and restores the attributes. Safe to call more
   * than once.
   *
   * @param eventbus - The engine's eventbus
   */
  detach(eventbus: IEventbus) {
    super.detach(eventbus);
    for (const {restoreState, restoreLabel} of this._buttons) {
      restoreState();
      restoreLabel();
    }
    this._buttons = [];
  }

  private _show(eventbus: IEventbus, services: IEngineServices) {
    const state = getButtonState(eventbus, services);
    const label = this._getLabel(state, eventbus);
    for (const {element, restoreLabel} of this._buttons) {
      element.setAttribute('data-state', state);
      if (label) {
        element.setAttribute('aria-label', label);
      } else {
        restoreLabel();
      }
    }
  }

  private _getLabel(state: TButtonState, eventbus: IEventbus) {
    const {playTranslationKey, pauseTranslationKey, replayTranslationKey} =
      this.operationData ?? {};
    const key = {
      playing: pauseTranslationKey,
      paused: playTranslationKey,
      ended: replayTranslationKey ?? playTranslationKey,
    }[state];
    return key && eventbus.request('request-translation', key);
  }

  private _listen(element: HTMLElement, onClick: () => void) {
    let spaceDown: KeyboardEvent | null = null;
    const click = (event: Event) => {
      event.preventDefault();
      onClick();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === ' ') {
        spaceDown = event;
      }
    };
    // Whether another handler took the press is only known once the keydown
    // has bubbled. Chrome does not click then, Firefox does unless the keyup
    // is prevented too.
    const keyup = (event: KeyboardEvent) => {
      if (event.key === ' ') {
        if (spaceDown?.defaultPrevented) {
          event.preventDefault();
        }
        spaceDown = null;
      }
    };
    element.addEventListener('click', click);
    element.addEventListener('keydown', keydown);
    element.addEventListener('keyup', keyup);
    this.eventListeners.push(() => {
      element.removeEventListener('click', click);
      element.removeEventListener('keydown', keydown);
      element.removeEventListener('keyup', keyup);
    });
  }
}

function getButtonState(
  eventbus: IEventbus,
  services: IEngineServices
): TButtonState {
  const {state, position, duration} = readPlayback(eventbus, services);
  if (state === 'playing') {
    return 'playing';
  }
  // Paused at the very end (a scrubber dragged there): nothing is left to play
  return duration > 0 && position >= duration ? 'ended' : 'paused';
}

function toggle(eventbus: IEventbus, services: IEngineServices) {
  const {state, position, duration} = readPlayback(eventbus, services);
  const waitsAtEnd = state === 'paused' || state === 'stopped';
  if (waitsAtEnd && duration > 0 && position >= duration) {
    // Playing on from here would only end the timeline again
    eventbus.broadcast('timeline-seek-request', [0]);
  }
  eventbus.broadcast('timeline-play-toggle-request', []);
}
