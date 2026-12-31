/**
 * `eligius/messages`: the rules for the messages between presentations, for a
 * server that passes them on. DOM-free, so it runs in plain Node.
 */
export type {
  IMessageDeclaration,
  IMessagesConfiguration,
  TMessageArgument,
  TMessageArgumentType,
} from '@configuration/types.ts';
export {
  type IRefusedEnvelope,
  MESSAGE_PROTOCOL,
  readMessageEnvelope,
  type TMessageEnvelope,
} from '@messages/message-envelope.ts';
