import {ConfigurationPathError} from '@configuration/configuration-path-error.ts';
import type {
  IMessageDeclaration,
  TMessageArgument,
  TMessageArgumentType,
} from '@configuration/types.ts';
import {findClosestNames, formatDidYouMean} from '@util/find-closest-names.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';

/**
 * The rules for the messages of a configuration (`messages`). DOM-free: the
 * configuration resolver, the linter and the `MessageAdapter` share them.
 */

/** The longest text a message argument can hold, in UTF-16 code units */
export const MAX_MESSAGE_TEXT_LENGTH = 10_000;

const ARGUMENT_TYPES: readonly TMessageArgumentType[] = [
  'string',
  'number',
  'boolean',
];

/**
 * Checks the `messages` of a configuration. The names and types cannot be
 * placeholders, so they are checked as they are written.
 *
 * @param messages - The `messages` of the configuration, `undefined` when absent
 * @throws When a value has the wrong shape or two messages share a name. The
 * message names the JSON path.
 */
export function assertMessages(messages: unknown): void {
  if (messages === undefined) {
    return;
  }
  const fail = (path: string, expected: string): never => {
    throw new ConfigurationPathError(
      path,
      `Invalid configuration at ${path}: expected ${expected}.`
    );
  };
  if (!isPlainObject(messages)) {
    fail('messages', "an object with 'channel' and 'declarations'");
    return;
  }
  const {channel, declarations} = messages;
  if (typeof channel !== 'string' || channel === '') {
    fail('messages.channel', 'the name of the channel, a text');
  }
  if (!Array.isArray(declarations)) {
    fail('messages.declarations', 'an array of messages');
    return;
  }
  const indexes = new Map<string, number>();
  declarations.forEach((declaration: unknown, index) => {
    const path = `messages.declarations[${index}]`;
    if (!isPlainObject(declaration)) {
      return fail(path, "an object with a 'name'");
    }
    const {name, argumentTypes, kept} = declaration;
    if (typeof name !== 'string' || name === '') {
      return fail(`${path}.name`, 'the name of the message, a text');
    }
    const first = indexes.get(name);
    if (first !== undefined) {
      throw new ConfigurationPathError(
        `messages.declarations[${first}].name`,
        `Duplicate message name '${name}' at messages.declarations[${first}].name and ${path}.name. Message names must be unique, rename one of them.`
      );
    }
    indexes.set(name, index);
    if (argumentTypes !== undefined) {
      if (!Array.isArray(argumentTypes)) {
        return fail(`${path}.argumentTypes`, 'an array of types');
      }
      argumentTypes.forEach((type: unknown, typeIndex) => {
        if (!ARGUMENT_TYPES.includes(type as TMessageArgumentType)) {
          fail(
            `${path}.argumentTypes[${typeIndex}]`,
            "'string', 'number' or 'boolean'"
          );
        }
      });
    }
    if (kept !== undefined && typeof kept !== 'boolean') {
      fail(`${path}.kept`, 'true or false');
    }
  });
}

/**
 * Compares the arguments of a message with its declaration.
 *
 * @param declaration - The declaration of the message
 * @param args - The arguments, as given or as they arrived
 * @param isUnknown - Tells which arguments cannot be judged yet: the linter
 * passes a property chain, whose value is only known when the operation runs
 * @returns What is wrong, or `undefined`. It never repeats a value, which can
 * be user data
 */
export function findArgumentsProblem(
  {argumentTypes = []}: IMessageDeclaration,
  args: readonly unknown[],
  isUnknown: (arg: unknown) => boolean = () => false
): string | undefined {
  if (args.length !== argumentTypes.length) {
    return `takes ${argumentTypes.length} argument${argumentTypes.length === 1 ? '' : 's'}, got ${args.length}`;
  }
  for (const [index, type] of argumentTypes.entries()) {
    const arg = args[index];
    if (isUnknown(arg)) {
      continue;
    }
    if (typeof arg !== type) {
      return `takes a ${type} as argument ${index + 1}, got ${describeType(arg)}`;
    }
    if (typeof arg === 'number' && !Number.isFinite(arg)) {
      return `takes a finite number as argument ${index + 1}`;
    }
    if (typeof arg === 'string' && arg.length > MAX_MESSAGE_TEXT_LENGTH) {
      return `takes at most ${MAX_MESSAGE_TEXT_LENGTH} characters as argument ${index + 1}, got ${arg.length}`;
    }
  }
  return undefined;
}

/**
 * Whether the arguments fit the declaration, as a type guard for what comes
 * from outside.
 */
export function areMessageArguments(
  declaration: IMessageDeclaration,
  args: unknown
): args is TMessageArgument[] {
  return (
    Array.isArray(args) && findArgumentsProblem(declaration, args) === undefined
  );
}

/**
 * The text for a message that is not declared, with the closest names.
 */
export function unknownMessage(
  name: string,
  declarations: readonly IMessageDeclaration[] | undefined
): string {
  if (!declarations?.length) {
    return `there is no message named '${name}': the configuration declares no messages.`;
  }
  const names = declarations.map(declaration => declaration.name);
  return `there is no message named '${name}'. ${
    formatDidYouMean(findClosestNames(name, names)) ||
    'Message names come from messages.declarations[].name.'
  }`;
}

function describeType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'an array';
  }
  switch (typeof value) {
    case 'undefined':
      return 'undefined';
    case 'object':
      return 'an object';
    default:
      return `a ${typeof value}`;
  }
}
