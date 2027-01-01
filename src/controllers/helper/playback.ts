import type {IEventbus, RequestMap} from '@eventbus/types.ts';
import type {IEngineServices} from '@/engine-services.ts';

/** The answer to `timeline-play-state-request` */
export type TPlaybackState =
  RequestMap['timeline-play-state-request']['returns'];

/** What the player controls show */
export interface IPlayback {
  readonly state: TPlaybackState;
  /** The position in seconds; the duration once the timeline has ended */
  readonly position: number;
  /** The duration in seconds; 0 while it is unknown or unbounded */
  readonly duration: number;
}

/** The events after which the position or the duration may be another one */
export const PLAYBACK_EVENTS = [
  'timeline-time',
  'timeline-seeked',
  'timeline-stop',
  'timeline-duration',
  'timeline-current-timeline-change',
] as const;

/**
 * Reads the play state, position and duration of the current timeline.
 *
 * Controllers read them again on every event instead of trusting the event:
 * a listener that ran first may have moved the engine on, and a controller
 * that is attached halfway has missed the earlier events.
 *
 * @param eventbus - The engine's eventbus
 * @param services - The engine's services
 * @returns The playback at this moment; stopped at 0 once the engine is gone
 */
export function readPlayback(
  eventbus: IEventbus,
  services: IEngineServices
): IPlayback {
  const state = eventbus.request('timeline-play-state-request') ?? 'stopped';
  const known = eventbus.request('timeline-duration-request');
  const duration =
    known !== undefined && Number.isFinite(known) && known > 0 ? known : 0;
  // The engine rewinds when a timeline ends, but the picture stays at the end
  const position = state === 'ended' ? duration : getPosition(services);
  return {state, position, duration};
}

/**
 * A control outside the engine root is not detached when the engine is
 * destroyed, and may still get a click: the services throw by then.
 */
function getPosition(services: IEngineServices): number {
  try {
    return services.getPosition();
  } catch {
    return 0;
  }
}
