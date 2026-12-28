import type {TPlaybackState} from '@controllers/helper/playback.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {vi} from 'vitest';

/**
 * What an engine tells the player controls, without an engine: a real
 * `Eventbus` that answers the play state, duration and translation requests
 * from the mutable `playback` object, services whose `getPosition` returns
 * `playback.position`, and a record of the commands that were broadcast.
 *
 * Change `playback` and then broadcast the event an engine would. After a
 * natural end an engine is at 0 with the state `'ended'`.
 *
 * @param initial - The first state; stopped at 0 of 100 seconds by default
 */
export function createPlayback(
  initial: Partial<{
    state: TPlaybackState;
    position: number;
    duration: number | undefined;
    /** Translations by key; `{{name}}` is replaced by the parameter */
    texts: Record<string, string>;
  }> = {}
) {
  const playback = {
    state: 'stopped' as TPlaybackState,
    position: 0,
    duration: 100 as number | undefined,
    texts: {} as Record<string, string>,
    ...initial,
  };
  const eventbus = new Eventbus();
  eventbus.onRequest('timeline-play-state-request', () => playback.state);
  eventbus.onRequest('timeline-duration-request', () => playback.duration);
  eventbus.onRequest(
    'request-translation',
    (key: string | string[], params?: Record<string, unknown>) =>
      (playback.texts[String(key)] ?? '').replace(
        /\{\{(\w+)\}\}/g,
        (_match, name: string) => String(params?.[name])
      )
  );
  const services = createMockServices();
  services.getPosition.mockImplementation(() => playback.position);

  /** The commands in the order they were broadcast, as `[name, ...args]` */
  const commands: unknown[][] = [];
  const names = [
    'timeline-play-request',
    'timeline-pause-request',
    'timeline-play-toggle-request',
    'timeline-seek-request',
  ] as const;
  for (const name of names) {
    eventbus.on(name, (...args: unknown[]) => {
      commands.push([name, ...args]);
    });
  }
  // The commands above are not listeners of the controller under test
  const on = vi.spyOn(eventbus, 'on');
  return {playback, eventbus, services, commands, on};
}
