import {MessageAdapter} from '@adapters/message-adapter.ts';
import type {IMessagesConfiguration} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {createMemoryChannels} from '@test/fixtures/message-transport-factory.ts';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import type {IMessageObserver} from '@/devtools-types.ts';
import type {IMessageTransport} from '@/types.ts';

const MESSAGES: IMessagesConfiguration = {
  channel: 'quiz',
  declarations: [
    {name: 'vote', argumentTypes: ['string']},
    {name: 'question', argumentTypes: ['number'], kept: true},
  ],
};

describe('MessageAdapter', () => {
  let channels: ReturnType<typeof createMemoryChannels>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    channels = createMemoryChannels();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /**
   * An adapter with its own eventbus; `received` has what it broadcasts,
   * `senders` the ids after the arguments
   */
  function createMember({
    transport = channels.transport as
      | ((channel: string) => IMessageTransport)
      | undefined,
    messages = MESSAGES,
    initialized = true,
    observer = undefined as IMessageObserver | undefined,
  } = {}) {
    const eventbus = new Eventbus();
    const received: unknown[][] = [];
    const senders: unknown[] = [];
    for (const {name, argumentTypes = []} of messages.declarations) {
      eventbus.on(
        'message',
        (...args) => {
          received.push([name, ...args.slice(0, argumentTypes.length)]);
          senders.push(args[argumentTypes.length]);
        },
        name
      );
    }
    let initialize = () => {};
    const engine = {
      on: vi.fn((_: string, handler: () => void) => {
        initialize = handler;
        return () => {
          initialize = () => {};
        };
      }),
    };
    const adapter = new MessageAdapter(
      engine as any,
      eventbus,
      messages,
      transport,
      () => observer
    );
    adapter.connect();
    if (initialized) {
      initialize();
    }
    return {
      adapter,
      eventbus,
      received,
      senders,
      initialize: () => initialize(),
    };
  }

  /** A transport whose other side is the test */
  function createStranger() {
    const transport = channels.transport('quiz');
    const answers: unknown[] = [];
    transport.onReceive(data => answers.push(data));
    return {...transport, answers};
  }

  test('given three members, when one sends, then the others get it and the sender does not', () => {
    // given
    const [a, b, c] = [createMember(), createMember(), createMember()];

    // test
    a.adapter.send('vote', ['A']);

    // expect
    expect(b.received).toEqual([['vote', 'A']]);
    expect(c.received).toEqual([['vote', 'A']]);
    expect(a.received).toEqual([]);
  });

  test('given another channel, when a message is sent, then it does not arrive there', () => {
    const a = createMember();
    const b = createMember({messages: {...MESSAGES, channel: 'other'}});

    a.adapter.send('vote', ['A']);

    expect(b.received).toEqual([]);
  });

  test('given a member that is not initialized, when messages arrive, then they wait, in order', () => {
    // given
    const a = createMember();
    const b = createMember({initialized: false});

    // test
    a.adapter.send('vote', ['A']);
    a.adapter.send('vote', ['B']);
    const before = [...b.received];
    b.initialize();

    // expect
    expect(before).toEqual([]);
    expect(b.received).toEqual([
      ['vote', 'A'],
      ['vote', 'B'],
    ]);
  });

  test('given messages that were sent, when a member connects later, then it gets the last kept one only', () => {
    // given
    const a = createMember();
    const present = createMember();
    a.adapter.send('vote', ['A']);
    a.adapter.send('question', [1]);
    a.adapter.send('question', [2]);
    present.received.length = 0;

    // test
    const late = createMember();

    // expect
    expect(late.received).toEqual([['question', 2]]);
    expect(present.received).toEqual([]);
  });

  test('given a kept message sent by one and then by another, when a member connects later, then it gets the last one', () => {
    const a = createMember();
    const b = createMember();
    a.adapter.send('question', [1]);
    b.adapter.send('question', [2]);

    expect(createMember().received).toEqual([['question', 2]]);
  });

  test('given a kept message that arrived, when an older answer comes after it, then the answer is ignored', () => {
    // given
    const stranger = createStranger();
    const a = createMember();
    const hello = stranger.answers[0] as {from: string};

    // test
    stranger.send({eligius: 1, kind: 'message', name: 'question', args: [2]});
    stranger.send({
      eligius: 1,
      kind: 'kept',
      to: hello.from,
      name: 'question',
      args: [1],
    });

    // expect
    expect(a.received).toEqual([['question', 2]]);
  });

  test('given a seek, when it sends, then only a kept message goes out', () => {
    const a = createMember();
    const b = createMember();

    a.adapter.send('vote', ['A'], {bySeek: true});
    a.adapter.send('question', [3], {bySeek: true});

    expect(b.received).toEqual([['question', 3]]);
  });

  test.each([
    ['vot', ['A'], "there is no message named 'vot'. Did you mean 'vote'?"],
    ['vote', [1], "message 'vote' takes a string as argument 1, got a number."],
    ['vote', [], "message 'vote' takes 1 argument, got 0."],
  ])(
    "given the message '%s' with %j, when sent, then it throws, also without a channel",
    (name, args, message) => {
      const online = createMember();
      const offline = createMember({transport: undefined});

      expect(() => online.adapter.send(name, args)).toThrow(message);
      expect(() => offline.adapter.send(name, args)).toThrow(message);
    }
  );

  test.each([
    ['a text', 'vote'],
    ['something else', {type: 'vote'}],
    ['another version', {eligius: 2, kind: 'message', name: 'vote', args: []}],
    ['an unknown kind', {eligius: 1, kind: 'shout', name: 'vote', args: ['A']}],
    ['an unknown name', {eligius: 1, kind: 'message', name: 'x', args: []}],
    ['no name', {eligius: 1, kind: 'message', args: []}],
    ['no arguments', {eligius: 1, kind: 'message', name: 'vote'}],
    ['a wrong type', {eligius: 1, kind: 'message', name: 'vote', args: [{}]}],
  ])(
    'given %s on the channel, when it arrives, then it is dropped with a warning',
    (_, data) => {
      const stranger = createStranger();
      const a = createMember();

      stranger.send(data);

      expect(a.received).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
    }
  );

  test('given nonsense without end, when it arrives, then the console gets ten lines', () => {
    const stranger = createStranger();
    createMember();

    for (let i = 0; i < 50; i++) {
      stranger.send(i);
    }

    expect(warn).toHaveBeenCalledTimes(10);
    expect(warn.mock.lastCall?.[0]).toContain('Further warnings are left out');
  });

  test("given two members that answer each other's messages, when one starts, then it stops, and works again the next second", () => {
    // given
    vi.useFakeTimers({toFake: ['Date']});
    const a = createMember();
    const b = createMember();
    const removers = [a, b].map(({adapter, eventbus}) =>
      eventbus.on('message', () => adapter.send('vote', ['again']), 'vote')
    );

    // test
    a.adapter.send('vote', ['A']);
    const sent = channels.log.filter(({kind}) => kind === 'message').length;
    removers.forEach(remove => remove());
    vi.advanceTimersByTime(1000);
    b.received.length = 0;
    a.adapter.send('vote', ['B']);

    // expect
    expect(sent).toBe(400);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(b.received).toEqual([['vote', 'B']]);
  });

  test('given a channel that cannot be opened, when connected, then there is one warning and sending does nothing', () => {
    const a = createMember({
      transport: () => {
        throw new Error('no channels here');
      },
    });

    a.adapter.send('vote', ['A']);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('given a transport that fails to send, when a message is sent, then the error is reported and not thrown', () => {
    // given
    const error = new Error('offline');
    const a = createMember({
      transport: () => ({
        send: () => {
          throw error;
        },
        onReceive: () => {},
        close: () => {},
      }),
    });
    const report = vi
      .spyOn(a.eventbus, 'reportError')
      .mockImplementation(() => {});

    // test
    a.adapter.send('vote', ['A']);

    // expect
    expect(report).toHaveBeenCalledWith(error, {
      source: 'MessageAdapter',
      eventName: 'message',
    });
  });

  test('given a member that stopped receiving, when it sends, then the others still get it, until it disconnects', () => {
    // given
    const a = createMember();
    const b = createMember();

    // test
    a.adapter.stopReceiving();
    b.adapter.send('vote', ['B']);
    a.adapter.send('vote', ['A']);
    a.adapter.disconnect();
    a.adapter.disconnect();
    a.adapter.send('vote', ['C']);

    // expect
    expect(a.received).toEqual([]);
    expect(b.received).toEqual([['vote', 'A']]);
    expect(channels.size('quiz')).toBe(1);
  });

  test('given two members, when they send, then a third can tell them apart', () => {
    const [a, b, c] = [createMember(), createMember(), createMember()];

    a.adapter.send('vote', ['A']);
    b.adapter.send('vote', ['A']);
    a.adapter.send('question', [1]);

    const [first, second, third] = c.senders;
    expect(first).toEqual(expect.any(String));
    expect(second).not.toBe(first);
    expect(third).toBe(first);
  });

  test('given a sender that does not say who it is, when it sends, then only the arguments arrive', () => {
    const {received, senders} = createMember();

    createStranger().send({
      eligius: 1,
      kind: 'message',
      name: 'vote',
      args: ['A'],
    });

    expect([received, senders]).toEqual([[['vote', 'A']], [undefined]]);
  });

  describe('the observer', () => {
    /** Notes what an observer is told: `sent vote A`, `send vote: <reason>` */
    function createObserver() {
      const reports: string[] = [];
      const observer: IMessageObserver = {
        messageSent: (name, args) =>
          reports.push(`sent ${name} ${args.join()}`),
        messageDropped: ({direction, name, reason}) =>
          reports.push(`${direction} ${name}: ${reason}`),
      };
      return {observer, reports};
    }

    test('given an observer, when messages are sent, then it hears which went out and which did not', () => {
      const {observer, reports} = createObserver();
      const {adapter} = createMember({observer});
      const alone = createMember({observer});
      alone.adapter.disconnect();

      adapter.send('vote', ['A']);
      adapter.send('vote', ['B'], {bySeek: true});
      adapter.send('question', [2], {bySeek: true});
      alone.adapter.send('vote', ['C']);

      expect(reports).toEqual([
        'sent vote A',
        'send vote: a seek only sends messages that are kept',
        'sent question 2',
        'send vote: this presentation is not connected to a channel',
      ]);
    });

    test('given an observer, when too many messages are sent, then it hears of each that is dropped', () => {
      vi.useFakeTimers();
      const {observer, reports} = createObserver();
      const {adapter} = createMember({observer});

      for (let i = 0; i < 202; i++) {
        adapter.send('vote', ['A']);
      }

      expect(reports.slice(199)).toEqual([
        'sent vote A',
        'send vote: more than 200 messages in a second',
        'send vote: more than 200 messages in a second',
      ]);
    });

    test('given an observer, when something arrives that does not fit, then it hears why', () => {
      const {observer, reports} = createObserver();
      const {received} = createMember({observer});
      const stranger = createStranger();

      stranger.send('hello?');
      stranger.send({eligius: 1, kind: 'message', name: 'vot', args: ['A']});
      stranger.send({eligius: 1, kind: 'message', name: 'vote', args: [1]});
      stranger.send({eligius: 1, kind: 'message', name: 'vote', args: ['A']});

      expect(reports).toEqual([
        'receive undefined: it is not a message of Eligius',
        'receive vot: it is not declared here',
        'receive vote: it takes a string as argument 1, got a number',
      ]);
      expect(received).toEqual([['vote', 'A']]);
    });

    test('given an observer that throws, when a message is sent, then it still goes out', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const {received} = createMember();
      const {adapter} = createMember({
        observer: {
          messageSent: () => {
            throw new Error('tool');
          },
        },
      });

      adapter.send('vote', ['A']);

      expect(received).toEqual([['vote', 'A']]);
      expect(error).toHaveBeenCalledOnce();
    });
  });
});
