import type {IAdapter} from '@adapters/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {
  type ICaptionSource,
  type IPositionSource,
  isCaptionSource,
} from '@timelineproviders/types.ts';
import type {IEligiusEngine} from '@/types.ts';

/**
 * Bridges the captions of the position sources to the language and the
 * eventbus.
 *
 * This adapter:
 * - Passes the language, now and after every change, to all sources with
 *   captions
 * - Answers `captions-state-request` for the current timeline
 * - Switches the captions of all sources on `captions-toggle-request`, so the
 *   visitor's choice holds for the next timeline too, and broadcasts
 *   `captions-change`
 */
export class CaptionsEventbusAdapter implements IAdapter {
  private _removers: Array<() => void> = [];
  private readonly _captionSources: ICaptionSource[];

  /**
   * @param _engine - The engine: the current timeline
   * @param _eventbus - The engine's eventbus
   * @param _localeManager - The engine's locale manager: the language
   * @param _providersByUri - The position source of every timeline
   */
  constructor(
    private _engine: Pick<IEligiusEngine, 'currentTimelineUri'>,
    private _eventbus: IEventbus,
    private _localeManager: Pick<ILocaleManager, 'locale' | 'on'>,
    private _providersByUri: Readonly<
      Record<string, {positionSource: IPositionSource}>
    >
  ) {
    const sources = Object.values(_providersByUri).map(
      ({positionSource}) => positionSource
    );
    this._captionSources = [...new Set(sources)].filter(isCaptionSource);
  }

  /**
   * Connect adapter - start listening and forwarding. Calling it again while
   * connected does nothing.
   */
  connect(): void {
    if (this._removers.length) {
      return;
    }
    const setLanguage = (language: string) =>
      this._captionSources.forEach(source =>
        source.setCaptionsLanguage(language)
      );
    this._removers = [
      this._localeManager.on('change', setLanguage),
      this._eventbus.onRequest('captions-state-request', () =>
        this._getState()
      ),
      this._eventbus.on('captions-toggle-request', () => this._toggle()),
    ];
    setLanguage(this._localeManager.locale);
  }

  /**
   * Disconnect adapter - stop all listeners
   */
  disconnect(): void {
    this._removers.forEach(remove => remove());
    this._removers = [];
  }

  private _getState() {
    const source =
      this._providersByUri[this._engine.currentTimelineUri]?.positionSource;
    return source && isCaptionSource(source)
      ? source.captionsState
      : 'unavailable';
  }

  private _toggle() {
    const state = this._getState();
    if (state === 'unavailable') {
      return;
    }
    const shown = state === 'hidden';
    this._captionSources.forEach(source => source.setCaptionsShown(shown));
    this._eventbus.broadcast('captions-change', [shown]);
  }
}
