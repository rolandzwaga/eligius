/**
 * Event: captions-change
 * Broadcast after the captions were switched on or off.
 * @param shown - Whether the captions show now
 * @category Timeline
 */
export interface CaptionsChangeEvent {
  name: 'captions-change';
  args: [shown: boolean];
}
