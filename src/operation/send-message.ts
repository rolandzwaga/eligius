import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import {resolveEventArguments} from '@operation/helper/resolve-event-arguments.ts';
import type {TOperation} from '@operation/types.ts';

export interface ISendMessageOperationData {
  /**
   * The name of a message in the configuration's `messages.declarations`.
   *
   * @type=ParameterType:string
   * @required
   * @erased
   */
  messageName: string;
  /**
   * The arguments, as many and of the types that the message declares.
   *
   * @erased
   */
  messageArgs?: unknown[];
}

/**
 * This operation sends a message to the other presentations on the channel of
 * the configuration (`messages.channel`). There it is the eventbus event
 * `message`, with the name of the message as the topic. This presentation does
 * not get it.
 *
 * A seek only sends a message that is declared as `kept`: it runs actions that
 * may have run before, and the others would hear again of something that
 * happened once. Playback, a navigation, a timeline change and user input send
 * every message.
 *
 * Nothing waits for an answer, and there is no sign whether anyone received
 * it.
 *
 * @throws Error when no message with that name is declared (with a "did you
 * mean" hint), or when the arguments do not fit the declaration.
 *
 * @example
 * ```json
 * {"systemName": "sendMessage", "operationData": {"messageName": "vote", "messageArgs": ["A"]}}
 * ```
 *
 * @category Messages
 */
export const sendMessage: TOperation<
  ISendMessageOperationData,
  Omit<ISendMessageOperationData, 'messageName' | 'messageArgs'>
> = function (operationData: ISendMessageOperationData) {
  const {messageName, messageArgs} = operationData;
  const args = resolveEventArguments(operationData, this, messageArgs) ?? [];

  const result = removeProperties(operationData, 'messageName', 'messageArgs');

  this.services.sendMessage(messageName, args, {bySeek: this.bySeek ?? false});

  return result;
};
