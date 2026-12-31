import type {
  IMessageDeclaration,
  IMessagesConfiguration,
  TMessageArgument,
} from '@configuration/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {
  areMessageArguments,
  findArgumentsProblem,
  unknownMessage,
} from '@messages/message-declarations.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import type {IDroppedMessage, IMessageObserver} from '../devtools-types.ts';
import type {
  IEligiusEngine,
  IMessageTransport,
  ISendMessageOptions,
} from '../types.ts';
import type {IAdapter} from './types.ts';

/** How many messages an engine sends per second; see `_mayKeepSending` */
const MAX_MESSAGES_PER_SECOND = 200;
/** How many messages wait for `init()`; the oldest go first */
const MAX_WAITING = 1000;
/** Anyone on the channel can send nonsense, so the console gets a few lines */
const MAX_WARNINGS = 10;

/** The version of the envelopes below */
const PROTOCOL = 1;

/**
 * What travels over a transport: plain values only, so that it can also be
 * JSON.
 *
 * - `message`: a message for everyone
 * - `hello`: an engine that has just connected asks for the kept messages
 * - `kept`: the answer, for the engine that asked
 */
type TEnvelope = {eligius: typeof PROTOCOL} & (
  | {kind: 'message'; name: string; args: TMessageArgument[]}
  | {kind: 'hello'; from: string}
  | {kind: 'kept'; to: string; name: string; args: TMessageArgument[]}
);

/**
 * Connects an engine to the other engines on its channel; see
 * `IEngineConfiguration.messages`.
 *
 * This adapter:
 * - Sends the messages of the `sendMessage` operation, after comparing them
 *   with their declaration
 * - Broadcasts a message that arrives as the eventbus event `message`, with
 *   the name of the message as the topic. One that does not fit its
 *   declaration is dropped with a warning: the other side can be an older
 *   version, or no presentation at all
 * - Holds messages that arrive before the engine is initialized until the
 *   layout and the init actions are there
 * - Asks for the kept messages when it connects, and answers other engines
 *   with the ones this engine was the last to send
 */
export class MessageAdapter implements IAdapter {
  private readonly _declarations: ReadonlyMap<string, IMessageDeclaration>;
  private readonly _id = Math.random().toString(36).slice(2);
  private _transport: IMessageTransport | undefined;
  private _removeInitialized: (() => void) | undefined;
  private _receiving = false;
  /** Messages that arrived before `initialized`, `undefined` after it */
  private _waiting: Array<() => void> | undefined = [];
  /** The kept messages this engine was the last to send */
  private readonly _kept = new Map<string, TMessageArgument[]>();
  /** The kept messages this engine has sent or received since it connected */
  private readonly _current = new Set<string>();
  private _secondStart = 0;
  private _sentThisSecond = 0;
  private _warnings = 0;

  /**
   * @param _engine - The engine whose initialization the messages wait for
   * @param _eventbus - The eventbus to broadcast `message` on
   * @param _messages - The `messages` of the configuration
   * @param _createTransport - Opens the channel. Without it the engine is on
   * its own: messages are still checked, but go nowhere
   * @param _observer - Gives the observer of the engine at that moment
   */
  constructor(
    private readonly _engine: Pick<IEligiusEngine, 'on'>,
    private readonly _eventbus: IEventbus,
    private readonly _messages: IMessagesConfiguration,
    private readonly _createTransport:
      | ((channel: string) => IMessageTransport)
      | undefined,
    private readonly _observer: () => IMessageObserver | undefined = () =>
      undefined
  ) {
    this._declarations = new Map(
      _messages.declarations.map(declaration => [declaration.name, declaration])
    );
  }

  /**
   * Opens the channel and asks for the kept messages. A channel that cannot be
   * opened is a warning: the presentation still works on its own. Calling it
   * again while connected does nothing.
   */
  connect(): void {
    if (this._transport !== undefined || this._createTransport === undefined) {
      return;
    }
    try {
      this._transport = this._createTransport(this._messages.channel);
    } catch (error) {
      console.warn(
        `[MessageAdapter] Could not open the channel '${this._messages.channel}', so this presentation sends and receives no messages.`,
        error
      );
      return;
    }
    this._receiving = true;
    this._removeInitialized = this._engine.on('initialized', () =>
      this._releaseWaiting()
    );
    this._transport.onReceive(data => this._receive(data));
    this._post({eligius: PROTOCOL, kind: 'hello', from: this._id});
  }

  /**
   * Stops receiving but can still send, for an engine whose end operations
   * are running because it is destroyed.
   */
  stopReceiving(): void {
    this._receiving = false;
    this._waiting = undefined;
    this._removeInitialized?.();
    this._removeInitialized = undefined;
  }

  /** Closes the channel. Calling it again does nothing. */
  disconnect(): void {
    this.stopReceiving();
    const transport = this._transport;
    this._transport = undefined;
    transport?.close();
  }

  /**
   * Sends a message to the other engines on the channel, not to this one.
   *
   * During a seek only a kept message is sent. The seek starts the actions
   * that the new position asks for, also when they ran before: a kept message
   * says how things are, which is right again, and any other one says that
   * something happened, which it did not.
   *
   * @param name - The name of a declared message
   * @param args - The arguments
   * @param options - Whether a seek sends it
   * @throws Error when the message is not declared or the arguments do not fit,
   * also without a channel
   */
  send(
    name: string,
    args: readonly unknown[],
    options: ISendMessageOptions = {}
  ): void {
    const declaration = this._declarations.get(name);
    if (declaration === undefined) {
      throw new Error(unknownMessage(name, this._messages.declarations));
    }
    if (!areMessageArguments(declaration, args)) {
      throw new Error(
        `message '${name}' ${findArgumentsProblem(declaration, args)}.`
      );
    }
    if (options.bySeek && !declaration.kept) {
      this._reportDropped({
        direction: 'send',
        name,
        args,
        reason: 'a seek only sends messages that are kept',
      });
      return;
    }
    if (declaration.kept) {
      this._kept.set(name, [...args]);
      this._current.add(name);
    }
    const reason =
      this._transport === undefined
        ? 'this presentation is not connected to a channel'
        : this._mayKeepSending()
          ? undefined
          : `more than ${MAX_MESSAGES_PER_SECOND} messages in a second`;
    if (reason !== undefined) {
      this._reportDropped({direction: 'send', name, args, reason});
      return;
    }
    this._post({eligius: PROTOCOL, kind: 'message', name, args: [...args]});
    this._report(observer => observer.messageSent?.(name, [...args]));
  }

  /**
   * Two presentations that answer each other's messages would do so for ever,
   * and take the browser with them. So an engine sends a limited number of
   * messages per second, more than anyone does on purpose.
   */
  private _mayKeepSending(): boolean {
    const now = Date.now();
    if (Math.abs(now - this._secondStart) >= 1000) {
      this._secondStart = now;
      this._sentThisSecond = 0;
    }
    this._sentThisSecond++;
    if (this._sentThisSecond === MAX_MESSAGES_PER_SECOND + 1) {
      this._warn(
        `more than ${MAX_MESSAGES_PER_SECOND} messages in a second, the rest of this second is dropped. Do two presentations answer each other's messages?`
      );
    }
    return this._sentThisSecond <= MAX_MESSAGES_PER_SECOND;
  }

  private _post(envelope: TEnvelope): void {
    try {
      this._transport?.send(envelope);
    } catch (error) {
      this._eventbus.reportError?.(error, {
        source: 'MessageAdapter',
        eventName: 'message',
      });
    }
  }

  private _receive(data: unknown): void {
    if (!this._receiving) {
      return;
    }
    if (!isPlainObject(data) || data.eligius !== PROTOCOL) {
      this._dropReceived('something that is not a message of Eligius');
      return;
    }
    switch (data.kind) {
      case 'hello':
        this._answer(data.from);
        break;
      case 'message':
        this._accept(data.name, data.args, false);
        break;
      case 'kept':
        if (data.to === this._id) {
          this._accept(data.name, data.args, true);
        }
        break;
      default:
        this._dropReceived('a message of a kind that is not known here');
    }
  }

  /** Gives an engine that has just connected the kept messages of this one */
  private _answer(to: unknown): void {
    if (typeof to !== 'string') {
      return;
    }
    for (const [name, args] of this._kept) {
      this._post({eligius: PROTOCOL, kind: 'kept', to, name, args});
    }
  }

  /**
   * @param isAnswer - Whether this is a kept message this engine asked for.
   * One it has sent or received in the meantime is newer
   */
  private _accept(name: unknown, args: unknown, isAnswer: boolean): void {
    const declaration =
      typeof name === 'string' ? this._declarations.get(name) : undefined;
    if (declaration === undefined) {
      this._dropReceived('a message that is not declared here', {
        name,
        args,
        reason: 'it is not declared here',
      });
      return;
    }
    if (!areMessageArguments(declaration, args)) {
      const problem = Array.isArray(args)
        ? findArgumentsProblem(declaration, args)
        : 'has no list of arguments';
      this._dropReceived(`message '${declaration.name}': it ${problem}`, {
        name,
        args,
        reason: `it ${problem}`,
      });
      return;
    }
    if (declaration.kept) {
      if (isAnswer && this._current.has(declaration.name)) {
        return;
      }
      this._current.add(declaration.name);
      // The other engine was the last to send it, so that one answers for it
      this._kept.delete(declaration.name);
    }
    this._deliver(() =>
      this._eventbus.broadcastForTopic('message', declaration.name, [...args])
    );
  }

  private _deliver(broadcast: () => void): void {
    if (this._waiting === undefined) {
      broadcast();
      return;
    }
    this._waiting.push(broadcast);
    if (this._waiting.length > MAX_WAITING) {
      this._waiting.shift();
      this._reportDropped({
        direction: 'receive',
        reason: 'too many messages arrived before the engine was initialized',
      });
    }
  }

  private _releaseWaiting(): void {
    const waiting = this._waiting ?? [];
    this._waiting = undefined;
    waiting.forEach(broadcast => broadcast());
  }

  /** Warns about something that arrived, and reports it */
  private _dropReceived(
    what: string,
    {
      name,
      args,
      reason = what,
    }: Partial<Record<'name' | 'args', unknown>> & {
      reason?: string;
    } = {}
  ): void {
    this._warn(`dropped ${what}.`);
    this._reportDropped({
      direction: 'receive',
      reason,
      name: typeof name === 'string' ? name : undefined,
      args,
    });
  }

  private _reportDropped(message: IDroppedMessage): void {
    this._report(observer => observer.messageDropped?.(message));
  }

  /** A failing developer tool does not stop the messages */
  private _report(report: (observer: IMessageObserver) => void): void {
    const observer = this._observer();
    if (observer === undefined) {
      return;
    }
    try {
      report(observer);
    } catch (error) {
      console.error('[MessageAdapter] the message observer failed', error);
    }
  }

  private _warn(text: string): void {
    this._warnings++;
    if (this._warnings <= MAX_WARNINGS) {
      console.warn(
        `[MessageAdapter] channel '${this._messages.channel}': ${text}${
          this._warnings === MAX_WARNINGS
            ? ' Further warnings are left out.'
            : ''
        }`
      );
    }
  }
}
