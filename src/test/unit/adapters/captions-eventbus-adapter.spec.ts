import {CaptionsEventbusAdapter} from '@adapters/captions-eventbus-adapter.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {LocaleManager} from '@locale/locale-manager.ts';
import {VideoPositionSource} from '@timelineproviders/position-sources/video-position-source.ts';
import type {IPositionSource} from '@timelineproviders/types.ts';
import {beforeEach, describe, expect, test, vi} from 'vitest';

describe('CaptionsEventbusAdapter', () => {
  const createVideo = (withTracks: boolean) =>
    new VideoPositionSource({
      selector: '#video',
      sources: [{src: 'a.mp4', type: 'video/mp4'}],
      ...(withTracks ? {tracks: [{src: 'en.vtt', srclang: 'en'}]} : {}),
    });

  let engine: {currentTimelineUri: string};
  let eventbus: Eventbus;
  let localeManager: LocaleManager;
  let first: VideoPositionSource;
  let second: VideoPositionSource;
  let adapter: CaptionsEventbusAdapter;
  let changes: boolean[];

  beforeEach(() => {
    engine = {currentTimelineUri: 'first'};
    eventbus = new Eventbus();
    localeManager = new LocaleManager({defaultLocale: 'en-US'});
    localeManager.loadLocale('en-US', {});
    localeManager.loadLocale('nl-NL', {});
    first = createVideo(true);
    second = createVideo(true);
    changes = [];
    eventbus.on('captions-change', shown => {
      changes.push(shown);
    });
    adapter = new CaptionsEventbusAdapter(engine, eventbus, localeManager, {
      first: {positionSource: first},
      again: {positionSource: first},
      second: {positionSource: second},
      silent: {positionSource: createVideo(false)},
      other: {positionSource: {} as IPositionSource},
    });
  });

  const state = () => eventbus.request('captions-state-request');
  const toggle = () => eventbus.broadcast('captions-toggle-request', []);

  test('given hidden captions, when they are toggled twice, then every source follows and each change is broadcast', () => {
    // given
    adapter.connect();
    const before = state();

    // test
    toggle();
    const states = [first.captionsState, second.captionsState, state()];
    toggle();

    // expect
    expect(before).toBe('hidden');
    expect(states).toEqual(['showing', 'showing', 'showing']);
    expect(state()).toBe('hidden');
    expect(changes).toEqual([true, false]);
  });

  test.each(['silent', 'other', 'unknown'])(
    "given the timeline '%s' without captions, when they are toggled, then nothing changes",
    uri => {
      // given
      adapter.connect();
      engine.currentTimelineUri = uri;

      // test
      toggle();

      // expect
      expect(state()).toBe('unavailable');
      expect(first.captionsState).toBe('hidden');
      expect(changes).toEqual([]);
    }
  );

  test('given a language, when connected and when it changes, then each source hears it once', () => {
    // given
    const setLanguage = vi.spyOn(first, 'setCaptionsLanguage');

    // test
    adapter.connect();
    adapter.connect();
    localeManager.setLocale('nl-NL');

    // expect
    expect(setLanguage.mock.calls.map(([language]) => language)).toEqual([
      'en-US',
      'nl-NL',
    ]);
  });

  test('given a connected adapter, when it is disconnected, then it answers and follows nothing', () => {
    // given
    adapter.connect();
    const setLanguage = vi.spyOn(first, 'setCaptionsLanguage');

    // test
    adapter.disconnect();
    toggle();
    localeManager.setLocale('nl-NL');

    // expect
    expect(state()).toBeUndefined();
    expect(first.captionsState).toBe('hidden');
    expect(setLanguage).not.toHaveBeenCalled();
  });
});
