/**
 * Event: captions-toggle-request
 * Shows the captions of the current timeline's video when they are hidden and
 * hides them when they show, for every video of the engine. Does nothing on a
 * timeline without captions.
 * @category Timeline
 */
export interface CaptionsToggleRequestEvent {
  name: 'captions-toggle-request';
  args: [];
}
