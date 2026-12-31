import type {
  IMessageDeclaration,
  TMessageArgument,
} from '@configuration/types.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import {
  areMessageArguments,
  findArgumentsProblem,
} from './message-declarations.ts';

/**
 * What engines send each other over an `IMessageTransport`. DOM-free: a server
 * that passes messages on reads them with the same rules (`eligius/messages`).
 */

/** The version of the envelopes below */
export const MESSAGE_PROTOCOL = 1;

/** The longest `from` that is passed on */
const MAX_SENDER_LENGTH = 64;

interface IEnvelope {
  eligius: typeof MESSAGE_PROTOCOL;
  /**
   * Which engine it comes from. An engine makes up its own for as long as it
   * lives. A server can put one there that it knows to be true
   */
  from?: string;
}

/**
 * What travels over a transport: plain values only, so that it can also be
 * JSON.
 *
 * - `message`: a message for everyone
 * - `hello`: an engine that has just connected asks for the kept messages
 * - `kept`: the answer, for the engine that asked
 */
export type TMessageEnvelope = IEnvelope &
  (
    | {kind: 'message'; name: string; args: TMessageArgument[]}
    | {kind: 'hello'; from: string}
    | {kind: 'kept'; to: string; name: string; args: TMessageArgument[]}
  );

/** Why something that arrived is not accepted */
export interface IRefusedEnvelope {
  /** What is wrong, as in 'it is not declared here'; it never repeats a value */
  readonly refused: string;
  /** Whatever the other side named it: do not trust it */
  readonly name?: string;
  /** Whatever the other side put there: do not trust its shape */
  readonly args?: unknown;
}

/**
 * Reads what arrives on a channel and compares it with the declarations.
 * Anyone can be on the other side: an older version, another page, or someone
 * who means harm. The answer has only what an envelope has, nothing extra.
 *
 * @param data - What arrived
 * @param declarations - The messages that are known here
 */
export function readMessageEnvelope(
  data: unknown,
  declarations: readonly IMessageDeclaration[]
): TMessageEnvelope | IRefusedEnvelope {
  if (!isPlainObject(data) || data.eligius !== MESSAGE_PROTOCOL) {
    return {refused: 'it is not a message of Eligius'};
  }
  const {kind, name, args, to} = data;
  const from =
    typeof data.from === 'string' && data.from.length <= MAX_SENDER_LENGTH
      ? data.from
      : undefined;
  if (kind === 'hello') {
    return from === undefined
      ? {refused: 'it does not say who asks'}
      : {eligius: MESSAGE_PROTOCOL, kind, from};
  }
  if (kind !== 'message' && kind !== 'kept') {
    return {refused: 'its kind is not known here'};
  }
  const given = typeof name === 'string' ? {name, args} : {args};
  const declaration = declarations.find(known => known.name === name);
  if (declaration === undefined) {
    return {refused: 'it is not declared here', ...given};
  }
  if (!areMessageArguments(declaration, args)) {
    const problem = Array.isArray(args)
      ? findArgumentsProblem(declaration, args)
      : 'has no list of arguments';
    return {refused: `it ${problem}`, ...given};
  }
  const message = {
    eligius: MESSAGE_PROTOCOL as typeof MESSAGE_PROTOCOL,
    name: declaration.name,
    args: [...args],
    ...(from === undefined ? {} : {from}),
  };
  if (kind === 'message') {
    return {...message, kind};
  }
  return typeof to === 'string'
    ? {...message, kind, to}
    : {refused: 'it does not say whom it is for', ...given};
}
