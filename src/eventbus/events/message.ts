import type {TMessageArgument} from '@configuration/types.ts';

/**
 * Event: message
 * Broadcast when a message of another presentation arrives, with the name of
 * the message as the topic. See `IEngineConfiguration.messages`.
 * @param args - The arguments of the message, as declared
 * @category Messages
 */
export interface PresentationMessageEvent {
  name: 'message';
  args: [...args: TMessageArgument[]];
}
