import {ConfigurationFactory} from '@configuration/api/index.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {IEngineFactoryResult} from '@/types.ts';

/** What moves the focus and what does not, from the engine to the page. */
describe('focus and seeks (integration)', () => {
  let result: IEngineFactoryResult;

  /**
   * The timeline `main` moves the focus to the title of chapter 2 from 5 to
   * 10 s: directly, or through an action it starts. Leaving the chapter moves
   * it to the menu. `other` focuses its own title at its start.
   */
  function createConfiguration(through: 'directly' | 'startAction') {
    const factory = new ConfigurationFactory();
    factory
      .init('en-US')
      .setContainerSelector('#root')
      .setLayoutTemplate(
        `<div id="stage"></div>
<input type="range" id="bar">
<h2 id="title" tabindex="-1">Two</h2>
<h2 id="other-title" tabindex="-1">Other</h2>
<a id="menu" href="#menu">Menu</a>`
      )
      .addTimeline('main', 'animation', 20, false, '#stage')
      .addTimeline('other', 'animation', 20, false, '#stage')
      .editTimelineProviderSettings()
      .addProvider('animation')
      .setPositionSourceByName('RafPositionSource', {tickInterval: 100})
      .setContainer('#stage');
    factory
      .createAction('FocusTitle')
      .addStartOperation('selectElement', {selector: '#title'})
      .addStartOperation('setFocus', {} as any);
    const chapter = factory
      .createTimelineAction('main', 'Chapter')
      .addDuration(5, 10);
    if (through === 'directly') {
      chapter
        .addStartOperation('selectElement', {selector: '#title'})
        .addStartOperation('setFocus', {} as any);
    } else {
      chapter
        .addStartOperation('requestAction', {systemName: 'FocusTitle'})
        .addStartOperation('startAction', {} as any);
    }
    chapter
      .addEndOperation('selectElement', {selector: '#menu'})
      .addEndOperation('setFocus', {} as any);
    factory
      .createTimelineAction('other', 'Other')
      .addDuration(0, 10)
      .addStartOperation('selectElement', {selector: '#other-title'})
      .addStartOperation('setFocus', {} as any);
    const configuration = factory.getConfiguration();
    configuration.routes = [{name: 'two', timelineUri: 'main', position: 5}];
    return configuration;
  }

  async function start(through: 'directly' | 'startAction' = 'directly') {
    result = new EngineFactory(
      new EligiusResourceImporter(),
      window
    ).createEngine(createConfiguration(through));
    await result.engine.init();
    document.getElementById('bar')!.focus();
  }

  const focused = () => document.activeElement?.id;
  const settle = () => new Promise(resolve => setTimeout(resolve));

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
  });

  afterEach(async () => {
    await result.destroy();
  });

  test.each(['directly', 'startAction'] as const)(
    'given a chapter that sets the focus (%s), when a seek enters and leaves it, then the focus stays on the scrubber',
    async through => {
      // given
      await start(through);

      // test
      await result.engine.seek(6);
      await settle();
      const inside = focused();
      await result.engine.seek(12);
      await settle();

      // expect
      expect([inside, focused()]).toEqual(['bar', 'bar']);
    }
  );

  test.each(['directly', 'startAction'] as const)(
    'given a chapter that sets the focus (%s), when a navigation enters it, then the focus moves to its title',
    async through => {
      // given
      await start(through);

      // test
      await result.engine.navigate('two');
      await settle();

      // expect
      expect(focused()).toBe('title');
    }
  );

  test('given a chapter that was entered by a seek, when the viewer navigates to it after leaving it, then the focus moves', async () => {
    // given
    await start();
    await result.engine.seek(6);
    await result.engine.seek(0);

    // test
    await result.engine.navigate('two');
    await settle();

    // expect
    expect(focused()).toBe('title');
  });

  test('given a timeline that sets the focus at its start, when the timeline changes, then the focus moves', async () => {
    // given
    await start();

    // test
    await result.engine.switchTimeline('other');
    await settle();

    // expect
    expect(focused()).toBe('other-title');
  });

  test('given playback, when it reaches the chapter, then the focus moves', async () => {
    // given
    await start();
    await result.engine.seek(4.9);

    // test
    await result.engine.start();
    await new Promise(resolve => setTimeout(resolve, 500));

    // expect
    expect(focused()).toBe('title');
  });
});
