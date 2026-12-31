import {ConfigurationFactory} from '@configuration/api/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {createMemoryChannels} from '@test/fixtures/message-transport-factory.ts';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryOptions, IEngineFactoryResult} from '@/types.ts';

/**
 * Presentations that exchange messages, end to end: factory-built engines on
 * one page, each in its own container, on a channel in memory.
 */
describe('messages (integration)', () => {
  let channels: ReturnType<typeof createMemoryChannels>;
  let results: IEngineFactoryResult[];
  let warn: ReturnType<typeof vi.spyOn>;

  /**
   * Shows the last vote and question in `<root>-vote` and `<root>-question`.
   * Its timeline sends the vote 'Chapter' and question 2 from 5 to 10 s, and
   * the vote 'Left' at the end of that.
   */
  function createConfiguration(root: string) {
    const factory = new ConfigurationFactory();
    factory
      .init('en-US')
      .setContainerSelector(`#${root}`)
      .setLayoutTemplate(
        `<div id="${root}-stage"></div><p id="${root}-vote"></p><p id="${root}-question"></p>`
      )
      .addTimeline('main', 'animation', 20, false, `#${root}-stage`)
      .editTimelineProviderSettings()
      .addProvider('animation')
      .setPositionSourceByName('RafPositionSource', {tickInterval: 100})
      .setContainer(`#${root}-stage`);
    factory
      .createTimelineAction('main', 'Chapter')
      .addDuration(5, 10)
      .addStartOperation('sendMessage', {
        messageName: 'vote',
        messageArgs: ['Chapter'],
      })
      .addStartOperation('sendMessage', {
        messageName: 'question',
        messageArgs: [2],
      })
      .addEndOperation('sendMessage', {
        messageName: 'vote',
        messageArgs: ['Left'],
      });
    const configuration = factory.getConfiguration();
    configuration.messages = {
      channel: 'quiz',
      declarations: [
        {name: 'vote', argumentTypes: ['string']},
        {name: 'question', argumentTypes: ['number'], kept: true},
      ],
    };
    configuration.routes = [
      {name: 'chapter', timelineUri: 'main', position: 5},
    ];
    configuration.eventActions = ['vote', 'question'].map(name => ({
      id: `on-${name}`,
      name: `On${name}`,
      eventName: 'message',
      eventTopic: name,
      startOperations: [
        {
          id: `${name}-args`,
          systemName: 'setOperationData',
          operationData: {properties: {text: '$operationdata.eventArgs[0]'}},
        },
        {
          id: `${name}-select`,
          systemName: 'selectElement',
          operationData: {selector: `#${root}-${name}`},
        },
        {id: `${name}-show`, systemName: 'setElementText'},
      ],
    })) as any;
    return configuration;
  }

  async function open(
    root: string,
    messages: IEngineFactoryOptions['messages'] = {
      transport: channels.transport,
    }
  ) {
    const container = document.createElement('div');
    container.id = root;
    document.body.append(container);
    const result = new EngineFactory(new EligiusResourceImporter(), window, {
      messages,
    }).createEngine(createConfiguration(root));
    results.push(result);
    await result.engine.init();
    await settle();
    return result;
  }

  const settle = () => new Promise(resolve => setTimeout(resolve));
  const shown = (root: string) =>
    ['vote', 'question'].map(
      name => document.getElementById(`${root}-${name}`)?.textContent
    );

  beforeEach(() => {
    document.body.innerHTML = '';
    channels = createMemoryChannels();
    results = [];
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await Promise.all(results.map(result => result.destroy()));
    vi.restoreAllMocks();
  });

  test('given two presentations, when one navigates into a chapter that sends, then the other shows it and itself does not', async () => {
    // given
    const a = await open('a');
    await open('b');

    // test
    await a.engine.navigate('chapter');
    await settle();

    // expect
    expect(shown('b')).toEqual(['Chapter', '2']);
    expect(shown('a')).toEqual(['', '']);
  });

  test('given a presentation that has sent, when another opens, then that one shows the kept message only', async () => {
    const a = await open('a');
    await a.engine.navigate('chapter');

    await open('late');

    expect(shown('late')).toEqual(['', '2']);
  });

  test('given two presentations, when one seeks through the chapter, then the other hears the kept message only', async () => {
    // given
    const a = await open('a');
    await open('b');

    // test
    await a.engine.seek(6);
    await a.engine.seek(12);
    await settle();

    // expect
    expect(shown('b')).toEqual(['', '2']);
  });

  test('given a message that does not fit, when it arrives, then the presentation stays as it is', async () => {
    // given
    await open('b');
    const stranger = channels.transport('quiz');

    // test
    stranger.send({eligius: 1, kind: 'message', name: 'vote', args: [{}]});
    await settle();

    // expect
    expect(shown('b')).toEqual(['', '']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('given a presentation inside the chapter, when it is destroyed, then its end operations send and its channel closes', async () => {
    // given
    const a = await open('a');
    await open('b');
    await a.engine.navigate('chapter');

    // test
    await a.destroy();
    await settle();

    // expect
    expect(shown('b')).toEqual(['Left', '2']);
    expect(channels.size('quiz')).toBe(1);
  });

  test("given 'messages: false', when the chapter sends, then nothing goes out and nothing fails", async () => {
    // given
    const a = await open('a', false);
    await open('b');
    const errors: unknown[] = [];
    a.engine.on('error', error => errors.push(error));

    // test
    await a.engine.navigate('chapter');
    await settle();

    // expect
    expect(shown('b')).toEqual(['', '']);
    expect(errors).toEqual([]);
  });

  test('given a configuration without messages, when an engine is created, then no channel is opened', () => {
    // given
    const configuration = createConfiguration('a');
    delete configuration.messages;
    const transport = vi.fn(channels.transport);
    document.body.innerHTML = '<div id="a"></div>';

    // test
    results.push(
      new EngineFactory(new EligiusResourceImporter(), window, {
        messages: {transport},
      }).createEngine(configuration)
    );

    // expect
    expect(transport).not.toHaveBeenCalled();
  });

  test('given messages of the wrong shape, when an engine is created, then it throws and opens no channel', () => {
    const configuration = createConfiguration('a');
    configuration.messages = {channel: 'quiz'} as any;

    expect(() =>
      new EngineFactory(new EligiusResourceImporter(), window, {
        messages: {transport: channels.transport},
      }).createEngine(configuration)
    ).toThrow('Invalid configuration at messages.declarations');
    expect(channels.size('quiz')).toBe(0);
  });
});
