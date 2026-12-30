/**
 * Request: captions-state-request
 * Answered through `eventbus.request('captions-state-request')` by
 * CaptionsEventbusAdapter.
 * @returns Whether the captions of the current timeline show, or
 * `'unavailable'` when it has none
 * @category Timeline
 */
export interface CaptionsStateRequestEvent {
  name: 'captions-state-request';
  args: [];
  returns: 'showing' | 'hidden' | 'unavailable';
}
