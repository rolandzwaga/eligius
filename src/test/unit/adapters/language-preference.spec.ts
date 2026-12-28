import {LanguagePreference} from '@adapters/language-preference.ts';
import {LocaleManager} from '@locale/locale-manager.ts';
import type {TLanguageCode} from '@locale/types.ts';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import type {ILanguagePreferenceOptions} from '@/types.ts';

const LANGUAGES: TLanguageCode[] = ['en-GB', 'en-US', 'nl-NL', 'fr-FR'];

describe('LanguagePreference', () => {
  let created: LanguagePreference[];

  beforeEach(() => {
    created = [];
    localStorage.clear();
    history.replaceState(null, '', '/');
  });

  afterEach(() => {
    created.forEach(preference => preference.disconnect());
    localStorage.clear();
    history.replaceState(null, '', '/');
  });

  function create(options?: ILanguagePreferenceOptions, windowRef = window) {
    const preference = new LanguagePreference(
      windowRef,
      {configured: 'en-US', available: LANGUAGES},
      options
    );
    created.push(preference);
    return preference;
  }

  /** Starts as the engine factory does */
  function start(options?: ILanguagePreferenceOptions, windowRef = window) {
    const preference = create(options, windowRef);
    const locale = preference.chooseFirst();
    const manager = new LocaleManager({defaultLocale: 'en-US', locale});
    LANGUAGES.forEach(code => manager.loadLocale(code, {}));
    preference.follow(manager);
    return {preference, manager, locale};
  }

  const address = () => location.pathname + location.search + location.hash;
  const stored = () => localStorage.getItem('language');

  test.each([
    ['', null, 'en-US'],
    ['?lang=nl', null, 'nl-NL'],
    ['?lang=nl-NL', null, 'nl-NL'],
    ['?lang=NL-nl', null, 'nl-NL'],
    ['', 'fr', 'fr-FR'],
    ['?lang=nl', 'fr', 'nl-NL'],
    ['?lang=de', 'fr', 'fr-FR'],
    ['?lang=', null, 'en-US'],
    ['?lang=de', 'xx', 'en-US'],
    ['?lang=en', null, 'en-US'],
    ['?lang=en-gb', null, 'en-GB'],
  ])(
    'given the address %s and %s in storage, then the first language is %s, and neither is written',
    (search, inStorage, expected) => {
      history.replaceState(null, '', `/${search}`);
      if (inStorage) {
        localStorage.setItem('language', inStorage);
      }

      expect(start().locale).toBe(expected);
      expect(address()).toBe(`/${search}`);
      expect(stored()).toBe(inStorage);
    }
  );

  test('given an address with parameters, a hash and a history state, when the language changes, then only the language in it changes, without a history entry', () => {
    history.replaceState({mine: 1}, '', '/?debug&q=a%20b#/chapter-2');
    const {length} = history;
    const {manager} = start();

    manager.setLocale('nl-NL');
    expect(address()).toBe('/?debug&q=a%20b&lang=nl#/chapter-2');
    expect(stored()).toBe('nl');
    manager.setLocale('en-GB');
    expect(address()).toBe('/?debug&q=a%20b&lang=en-GB#/chapter-2');
    manager.setLocale('en-US');

    expect(address()).toBe('/?debug&q=a%20b#/chapter-2');
    expect(stored()).toBe('en-US');
    expect(history.state).toEqual({mine: 1});
    expect(history.length).toBe(length);
  });

  test('given a visitor who chose the configured language, when the page opens again, then it is used', () => {
    localStorage.setItem('language', 'nl');
    const first = start();
    first.manager.setLocale('en-US');
    first.preference.disconnect();

    expect(start().locale).toBe('en-US');
  });

  test('given a changed language, when the visitor goes back to an entry with an earlier one, then its address gets the current one', () => {
    const {manager} = start();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(address()).toBe('/');
    manager.setLocale('nl-NL');

    history.replaceState(null, '', '/?lang=fr#/intro');
    window.dispatchEvent(new PopStateEvent('popstate'));

    expect(address()).toBe('/?lang=nl#/intro');
  });

  test('given other names, then those are used', () => {
    history.replaceState(null, '', '/?lang=fr&language=nl');
    const {manager, locale} = start({
      parameter: 'language',
      storageKey: 'my-language',
    });
    expect(locale).toBe('nl-NL');

    manager.setLocale('fr-FR');

    expect(address()).toBe('/?lang=fr&language=fr');
    expect(localStorage.getItem('my-language')).toBe('fr');
    expect(stored()).toBeNull();
  });

  test('given false for both, then neither is read or written', () => {
    history.replaceState(null, '', '/?lang=fr');
    localStorage.setItem('language', 'fr');
    const {manager, locale} = start({parameter: false, storageKey: false});

    manager.setLocale('nl-NL');

    expect(locale).toBe('en-US');
    expect(address()).toBe('/?lang=fr');
    expect(stored()).toBe('fr');
  });

  test.each([
    {parameter: ''},
    {storageKey: 5 as unknown as string},
    {parameter: true as unknown as string},
  ])('given the options %o, then it throws', options => {
    expect(() => create(options)).toThrow(/must be a name, or false for none/);
  });

  test('given blocked storage and an address that cannot change, then the language still changes, with one warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const blocked = {
      get localStorage(): Storage {
        throw new DOMException('no', 'SecurityError');
      },
      location: {search: '', href: 'https://example.com/'},
      history: {
        state: null,
        replaceState: () => {
          throw new DOMException('no', 'SecurityError');
        },
      },
      addEventListener() {},
      removeEventListener() {},
    } as unknown as Window & typeof globalThis;
    const {manager, locale} = start({}, blocked);

    manager.setLocale('nl-NL');
    manager.setLocale('fr-FR');

    expect(locale).toBe('en-US');
    expect(manager.locale).toBe('fr-FR');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('given a second engine on the window, then it warns, starts in the configured language and writes nothing, until the first is gone', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    history.replaceState(null, '', '/?lang=nl');
    const first = start();
    const second = start();
    second.manager.setLocale('fr-FR');

    expect(first.locale).toBe('nl-NL');
    expect(second.locale).toBe('en-US');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(address()).toBe('/?lang=nl');
    second.preference.disconnect();
    first.preference.disconnect();
    expect(start().locale).toBe('nl-NL');
  });

  test('given a disconnected preference, when the language changes, then nothing is written', () => {
    const {preference, manager} = start();

    preference.disconnect();
    preference.disconnect();
    manager.setLocale('nl-NL');
    window.dispatchEvent(new PopStateEvent('popstate'));

    expect(address()).toBe('/');
    expect(stored()).toBeNull();
  });
});
