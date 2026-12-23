// @vitest-environment node
import {ConfigurationResolver} from '@configuration/configuration-resolver.ts';
import {Eventbus} from '@eventbus/eventbus.ts';
import {lintConfiguration} from '@lint/lint-configuration.ts';
import {createLintImporter} from '@lint/lint-importer.ts';
import {
  createValidConfiguration,
  op,
  timelineAction,
  withTimelineAction,
} from '@test/fixtures/lint-configuration-factory.ts';
import {describe, expect, test, vi} from 'vitest';
import {createUnavailableServices} from '@/engine-services.ts';

// The linter runs in build tools without a DOM. It imports the real
// ConfigurationResolver and the action classes, whose import graph (action.ts,
// when.ts, for-each.ts, the chain and expression helpers, deep-copy, globals,
// the guards) contains no jquery, and the generated metadata, never the
// operation implementations. These factories make any import of the peer
// dependencies fail, so a jquery import that reaches the resolver's graph
// breaks this spec.
vi.mock('jquery', () => {
  throw new Error('eligius/lint must not import jquery');
});
vi.mock('lottie-web', () => {
  throw new Error('eligius/lint must not import lottie-web');
});
vi.mock('gsap', () => {
  throw new Error('eligius/lint must not import gsap');
});
vi.mock('gsap/Flip', () => {
  throw new Error('eligius/lint must not import gsap/Flip');
});
vi.mock('gsap/ScrollTrigger', () => {
  throw new Error('eligius/lint must not import gsap/ScrollTrigger');
});

describe('eligius/lint in a DOM-less Node environment', () => {
  test('given no DOM, when a valid configuration is linted, then there are no diagnostics and no window', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    expect(lintConfiguration(createValidConfiguration())).toEqual([]);
  });

  test('given gsap throws on import, when a valid configuration is linted, then the diagnostics are unchanged', async () => {
    await expect(import('gsap')).rejects.toThrow();
    expect(lintConfiguration(createValidConfiguration())).toEqual([]);
  });

  test('given no DOM, when a configuration with every kind of problem is linted, then the resolver and the rules both report', () => {
    const diagnostics = lintConfiguration(
      withTimelineAction([
        op('selectElemen', {selector: '#a'}),
        op('when', {expression: '$operationdata.a =='}),
        op('endForEach'),
      ])
    );
    expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual([
      'E001',
      'E101',
      'E130',
    ]);
  });

  test('given jquery and lottie-web that throw on import, when a configuration with routes is resolved, then it succeeds', () => {
    // given
    const configuration = createValidConfiguration();
    const chapter = timelineAction([], [], 'Chapter2');
    chapter.duration = {start: 4, end: 6};
    configuration.timelines[0].timelineActions = [chapter];
    configuration.routes = [
      {name: 'chapter-2', timelineUri: 'main', action: 'Chapter2'},
      {name: 'end', timelineUri: 'main', position: 9},
    ];
    const resolver = new ConfigurationResolver(
      createLintImporter({}, {templates: new Set(), json: new Set()}),
      new Eventbus(),
      createUnavailableServices('node-environment.spec')
    );

    // test
    const [, resolved] = resolver.process(structuredClone(configuration));

    // expect
    expect(resolved.routes).toEqual([
      {name: 'chapter-2', timelineUri: 'main', position: 4, menu: true},
      {name: 'end', timelineUri: 'main', position: 9, menu: true},
    ]);
    expect(lintConfiguration(configuration)).toEqual([]);
  });
});
