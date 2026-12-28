/**
 * Request: timeline-play-state-request
 * Answered through `eventbus.request('timeline-play-state-request')` by
 * EngineEventbusAdapter, so a listener that starts while the timeline already
 * plays can show the right state. `'ended'` means that the timeline played to
 * its end and nothing has moved or started it since: the engine's own
 * `playState` is `'stopped'` then, and its position is back at 0. While the
 * `timeline-complete` event is dispatched, the answer is still `'playing'`;
 * ask again in a microtask, which also tells a loop (`'playing'`) from an end.
 * @returns The play state of the current timeline
 * @category Timeline
 */
export interface PlayStateRequestEvent {
  name: 'timeline-play-state-request';
  args: [];
  returns: 'playing' | 'paused' | 'stopped' | 'ended';
}
