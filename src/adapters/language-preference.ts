import type {ILocaleManager, TLanguageCode} from '@locale/types.ts';
import type {ILanguagePreferenceOptions} from '@/types.ts';

/** The languages of a configuration */
export interface IConfiguredLanguages {
  /** The configured `language` */
  readonly configured: TLanguageCode;
  /** The keys of the configured `locales` */
  readonly available: readonly TLanguageCode[];
}

/** One engine per window reads and writes its language */
const owners = new WeakMap<Window, LanguagePreference>();

/**
 * The visitor's language, in the address (`?lang=nl`) and in local storage;
 * see `IEngineFactoryOptions.languagePreference`.
 *
 * `EngineFactory` asks for the first language before it creates the locale
 * manager, so the init actions already write the labels in that language, and
 * then lets this object follow the locale manager.
 *
 * Internal: not exported from any entry.
 */
export class LanguagePreference {
  private readonly _parameter: string | false;
  private readonly _storageKey: string | false;
  private _removers: Array<() => void> = [];
  private _warned = false;

  /**
   * @param _windowRef - The window whose address and storage are used
   * @param _languages - The languages of the configuration
   * @param options - Optional settings; see {@link ILanguagePreferenceOptions}
   * @throws Error when `parameter` or `storageKey` is not a name or `false`
   */
  constructor(
    private readonly _windowRef: Window,
    private readonly _languages: IConfiguredLanguages,
    options: ILanguagePreferenceOptions = {}
  ) {
    this._parameter = readName(options, 'parameter', 'lang');
    this._storageKey = readName(options, 'storageKey', 'language');
  }

  /**
   * Claims the window and picks the first language: that of the address, else
   * the stored one, else the configured one. A language the configuration
   * does not have is skipped. When another engine owns the window, it warns
   * and gives the configured language.
   *
   * @returns The language to start in
   */
  chooseFirst(): TLanguageCode {
    const owner = owners.get(this._windowRef);
    if (owner !== undefined && owner !== this) {
      console.warn(
        '[LanguagePreference] another engine already owns the language of this window; this engine starts in its configured language and does not remember a choice'
      );
      return this._languages.configured;
    }
    owners.set(this._windowRef, this);
    return (
      this._find(this._readAddress()) ??
      this._find(this._readStorage()) ??
      this._languages.configured
    );
  }

  /**
   * Writes every later change of the language to the address and to storage.
   * Does nothing when another engine owns the window.
   *
   * @param localeManager - The engine's locale manager
   */
  follow(localeManager: ILocaleManager): void {
    if (owners.get(this._windowRef) !== this) {
      return;
    }
    let changed = false;
    this._removers.push(
      localeManager.on('change', language => {
        changed = true;
        this._writeStorage(language);
        this._writeAddress(language);
      })
    );
    // An entry the visitor goes back to may still name an earlier language
    const onPopState = () => {
      if (changed) {
        this._writeAddress(localeManager.locale);
      }
    };
    this._windowRef.addEventListener('popstate', onPopState);
    this._removers.push(() =>
      this._windowRef.removeEventListener('popstate', onPopState)
    );
  }

  /**
   * Stops following and releases the window. The address and the storage stay
   * as they are. Calling it again does nothing.
   */
  disconnect(): void {
    this._removers.forEach(remove => remove());
    this._removers = [];
    if (owners.get(this._windowRef) === this) {
      owners.delete(this._windowRef);
    }
  }

  /**
   * The available language that `wanted` names, as a code (`nl-NL`) or as a
   * language (`nl`). When several regions fit, the configured one goes first.
   */
  private _find(wanted: string | null): TLanguageCode | undefined {
    if (!wanted) {
      return undefined;
    }
    const {configured, available} = this._languages;
    const name = wanted.toLowerCase();
    return (
      available.find(code => code.toLowerCase() === name) ??
      [configured, ...available].find(
        code => primaryLanguage(code) === name && available.includes(code)
      )
    );
  }

  /** `nl`, or `en-GB` when there are other kinds of English */
  private _shorten(language: TLanguageCode): string {
    const short = primaryLanguage(language);
    const same = this._languages.available.filter(
      code => primaryLanguage(code) === short
    );
    return same.length > 1 ? language : short;
  }

  private _readAddress(): string | null {
    return this._parameter === false
      ? null
      : new URLSearchParams(this._windowRef.location.search).get(
          this._parameter
        );
  }

  private _writeAddress(language: TLanguageCode): void {
    const parameter = this._parameter;
    if (parameter === false) {
      return;
    }
    const {location, history} = this._windowRef;
    // By hand: URLSearchParams would also rewrite the other parameters
    const parts = location.search
      .slice(1)
      .split('&')
      .filter(part => part !== '' && !new URLSearchParams(part).has(parameter));
    if (language !== this._languages.configured) {
      parts.push(
        new URLSearchParams([[parameter, this._shorten(language)]]).toString()
      );
    }
    const search = parts.length ? `?${parts.join('&')}` : '';
    if (search === location.search) {
      return;
    }
    const url = new URL(location.href);
    url.search = search;
    try {
      history.replaceState(history.state, '', url.href);
    } catch (error) {
      if (!this._warned) {
        this._warned = true;
        console.warn(
          '[LanguagePreference] The browser refused to change the address, so it does not show the language.',
          error
        );
      }
    }
  }

  private _readStorage(): string | null {
    if (this._storageKey === false) {
      return null;
    }
    try {
      return this._windowRef.localStorage.getItem(this._storageKey);
    } catch {
      // Storage is blocked
      return null;
    }
  }

  private _writeStorage(language: TLanguageCode): void {
    if (this._storageKey === false) {
      return;
    }
    try {
      this._windowRef.localStorage.setItem(
        this._storageKey,
        this._shorten(language)
      );
    } catch {
      // Blocked or full: the choice lasts as long as the page
    }
  }
}

function primaryLanguage(code: string): string {
  return code.split('-')[0].toLowerCase();
}

function readName(
  options: ILanguagePreferenceOptions,
  key: keyof ILanguagePreferenceOptions,
  fallback: string
): string | false {
  const value: unknown = options[key] ?? fallback;
  if (value !== false && (typeof value !== 'string' || value === '')) {
    throw new Error(
      `[LanguagePreference] ${key} must be a name, or false for none, got ${JSON.stringify(value)}`
    );
  }
  return value;
}
