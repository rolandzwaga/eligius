import {ConfigurationFactory} from '@configuration/api/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryOptions, IEngineFactoryResult} from '@/types.ts';

/**
 * The LanguageController and the `languagePreference` option in factory-built
 * engines: real importer, eventbus, adapters, locale manager and labels, on
 * the address and storage of the jsdom window.
 */
vi.mock('@util/animation-interval.ts', () => ({animationInterval: vi.fn()}));

function createConfiguration() {
  const factory = new ConfigurationFactory();
  factory
    .init('en-US')
    .setContainerSelector('#language-root')
    .setLayoutTemplate(
      '<div id="stage"></div><p id="label"></p><nav id="languages"><button value="en-US">English</button><button value="nl-NL">Nederlands</button></nav>'
    )
    .addTimeline('main', 'animation', 10, false, '#stage')
    .addTimeline('other', 'animation', 10, false, '#stage')
    .editTimelineProviderSettings()
    .addProvider('animation')
    .setPositionSourceByName('RafPositionSource', {tickInterval: 100})
    .setContainer('#stage');
  factory
    .createInitAction('Texts')
    .addStartOperation('selectElement', {selector: '#label'})
    .addStartOperation('getControllerInstance', {
      systemName: 'LabelController',
    })
    .addStartOperation('addControllerToElement', {
      translationKey: 'hello',
    } as any)
    .addStartOperation('selectElement', {selector: '#languages'})
    .addStartOperation('getControllerInstance', {
      systemName: 'LanguageController',
    })
    .addStartOperation('addControllerToElement', {} as any)
    .addEndOperation('selectElement', {selector: '#languages'})
    .addEndOperation('removeControllerFromElement', {
      controllerName: 'LanguageController',
    });
  const configuration = factory.getConfiguration();
  configuration.locales = {
    'en-US': {hello: 'Hello'},
    'nl-NL': {hello: 'Hallo'},
  };
  return configuration;
}

describe('language preference (integration)', () => {
  let results: IEngineFactoryResult[];

  beforeEach(() => {
    results = [];
    localStorage.clear();
    history.replaceState(null, '', '/');
    document.documentElement.lang = 'fr';
    $('<div id="language-root"></div>').appendTo(document.body);
  });

  afterEach(async () => {
    for (const {destroy} of results) {
      await destroy().catch(() => {});
    }
    $('#language-root').remove();
    document.documentElement.removeAttribute('lang');
    localStorage.clear();
    history.replaceState(null, '', '/');
  });

  function create(
    options: IEngineFactoryOptions = {languagePreference: true},
    configuration = createConfiguration()
  ) {
    const result = new EngineFactory(
      new EligiusResourceImporter(),
      window,
      options
    ).createEngine(configuration);
    results.push(result);
    return result;
  }

  const page = () => ({
    label: $('#label').text(),
    current: $('#languages [aria-current]').val(),
    root: $('#language-root').attr('lang'),
    html: document.documentElement.lang,
  });
  const choose = (code: string) =>
    ($(`#languages [value="${code}"]`)[0] as HTMLButtonElement).click();

  test('given a language in the address, when the engine initialises, then the first text is in that language, without a language-change', async () => {
    history.replaceState(null, '', '/?lang=nl');
    const {engine, eventbus} = create();
    const texts: string[] = [];
    const request = vi.spyOn(eventbus, 'request');
    const changed = vi.fn();
    eventbus.on('language-change', changed);

    await engine.init();

    for (const [index, [name]] of request.mock.calls.entries()) {
      if (name === 'request-translation') {
        texts.push(request.mock.results[index].value as string);
      }
    }
    expect(texts).toEqual(['Hallo']);
    expect(changed).not.toHaveBeenCalled();
    expect(page()).toEqual({
      label: 'Hallo',
      current: 'nl-NL',
      root: undefined,
      html: 'fr',
    });
  });

  test('given a click on a language, then the page, the address and the next visit use it, and the html element is left alone', async () => {
    const first = create();
    await first.engine.init();

    choose('nl-NL');

    expect(page()).toEqual({
      label: 'Hallo',
      current: 'nl-NL',
      root: 'nl',
      html: 'fr',
    });
    expect(location.search).toBe('?lang=nl');
    await first.destroy();
    history.replaceState(null, '', '/');
    await create().engine.init();
    expect(page().label).toBe('Hallo');
  });

  test('given a language from an external file, then it is the first one too', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({hello: 'Hoi'})))
    );
    history.replaceState(null, '', '/?lang=nl');
    const configuration = createConfiguration();
    configuration.locales!['nl-NL'] = {$ref: 'https://example.com/nl.json'};

    await create({languagePreference: true}, configuration).engine.init();

    expect(page().label).toBe('Hoi');
  });

  test('given no option, then the address and storage are neither read nor written, and the buttons still work', async () => {
    history.replaceState(null, '', '/?lang=nl');
    localStorage.setItem('language', 'nl');
    await create({}).engine.init();
    expect(page()).toMatchObject({
      label: 'Hello',
      current: 'en-US',
      root: undefined,
    });

    choose('nl-NL');
    choose('en-US');

    expect(page()).toMatchObject({label: 'Hello', root: 'en'});
    expect(location.search).toBe('?lang=nl');
    expect(localStorage.getItem('language')).toBe('nl');
  });

  test('given routes in the address, when the language and the route change, then each keeps the other', async () => {
    const configuration = createConfiguration();
    configuration.routes = [
      {name: 'intro', timelineUri: 'main', position: 0},
      {name: 'later', timelineUri: 'other', position: 5},
    ];
    history.replaceState(null, '', '/?lang=nl#/later');
    const {engine} = create(
      {languagePreference: true, routeHistory: true},
      configuration
    );
    await engine.init();
    await vi.waitFor(() => expect(engine.currentRoute?.name).toBe('later'));
    expect(page()).toMatchObject({label: 'Hallo', current: 'nl-NL'});

    choose('en-US');
    expect(location.search + location.hash).toBe('#/later');
    choose('nl-NL');
    await engine.navigate('intro');

    expect(location.search + location.hash).toBe('?lang=nl#/intro');
    // a timeline switch leaves the buttons and the language alone
    expect(page()).toMatchObject({label: 'Hallo', current: 'nl-NL'});
  });

  test('given an engine that is destroyed, or that could not be created, then the window is free for the next one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() =>
      create({languagePreference: true, routeHistory: {prefix: 'no-hash'}})
    ).toThrow();
    const {destroy, localeManager} = create();
    const destroyed = destroy();
    localeManager.setLocale('nl-NL');
    await destroyed;

    create();

    expect(warn).not.toHaveBeenCalled();
    expect(location.search).toBe('');
  });
});
