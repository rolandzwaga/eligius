// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import {timelineRouteChange} from '@eventbus/events/metadata/index.ts';
import {Project} from 'ts-morph';
import {describe, expect, test} from 'vitest';
import {
  formatEventArgMetadata,
  getEventArgMetadata,
} from '@/tools/code-generator/event-arg-metadata.ts';

const project = new Project({useInMemoryFileSystem: true});
let fileIndex = 0;

function getInterface(source: string) {
  return project
    .createSourceFile(`event${fileIndex++}.ts`, source)
    .getInterfaceOrThrow('ITestEvent');
}

describe('getEventArgMetadata', () => {
  test('given the timeline-route-change event file, when metadata is generated, then its labelled args are extracted', () => {
    // given
    const source = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/eventbus/events/timeline-route-change.ts'
      ),
      'utf8'
    );
    const iface = project
      .createSourceFile(`event${fileIndex++}.ts`, source)
      .getInterfaceOrThrow('RouteChangeEvent');

    // test
    const args = getEventArgMetadata(iface);

    // expect
    expect(args.map(arg => arg.name)).toEqual([
      'routeName',
      'previousRouteName',
      'cause',
    ]);
    expect(args.map(arg => arg.type)).toEqual([
      'string | undefined',
      'string | undefined',
      "'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop'",
    ]);
    expect(args.every(arg => (arg.description ?? '').length > 0)).toBe(true);
    expect(args.some(arg => arg.optional)).toBe(false);
  });

  test('given labelled args with optional labels and @param docs, when read, then the optional args are flagged and every arg has its description', () => {
    // given
    const iface = getInterface(`
      /**
       * Event: test-seek-request
       * @param uri - The timeline URI
       * @param position - Optional position to seek to
       * @param fromUser - Optional flag indicating a user request
       */
      export interface ITestEvent {
        name: 'test-seek-request';
        args: [uri: string, position?: number, fromUser?: boolean];
      }`);

    // test
    const args = getEventArgMetadata(iface);

    // expect
    expect(args).toEqual([
      {
        name: 'uri',
        type: 'string',
        description: 'The timeline URI',
      },
      {
        name: 'position',
        type: 'number',
        description: 'Optional position to seek to',
        optional: true,
      },
      {
        name: 'fromUser',
        type: 'boolean',
        description: 'Optional flag indicating a user request',
        optional: true,
      },
    ]);
  });

  test('given unlabeled tuple elements, when read, then they are named by index and T? is optional', () => {
    // given
    const iface = getInterface(`
      export interface ITestEvent {
        name: 'x';
        args: [string, number?];
      }`);

    // test
    const args = getEventArgMetadata(iface);

    // expect
    expect(args).toEqual([
      {name: 'arg0', type: 'string'},
      {name: 'arg1', type: 'number', optional: true},
    ]);
  });

  test('given an empty args tuple, when read, then there are no args', () => {
    // given
    const iface = getInterface(`
      export interface ITestEvent {
        name: 'x';
        args: [];
      }`);

    // expect
    expect(getEventArgMetadata(iface)).toEqual([]);
  });
});

describe('formatEventArgMetadata', () => {
  test('given a type and a description with quotes and backslashes, when formatted, then the generated literal evaluates to the same strings', () => {
    // given
    const args = [
      {
        name: 'value',
        type: "'a' | 'b'",
        description: "It's a \\ path",
        optional: true,
      },
    ];

    // test
    const source = formatEventArgMetadata(args, true);
    const evaluated = new Function(`return [${source}];`)();

    // expect
    expect(evaluated).toEqual(args);
  });

  test('given an optional arg, when formatted without optional support, then the flag is left out', () => {
    // test
    const source = formatEventArgMetadata(
      [{name: 'a', type: 'number', optional: true}],
      false
    );

    // expect
    expect(new Function(`return [${source}];`)()).toEqual([
      {name: 'a', type: 'number'},
    ]);
  });
});

describe('generated event metadata', () => {
  test('given timeline-route-change declares @param docs, when its generated metadata is read, then every arg has a description', () => {
    // test
    const {args} = timelineRouteChange();

    // expect
    expect(args.map(arg => arg.name)).toEqual([
      'routeName',
      'previousRouteName',
      'cause',
    ]);
    expect(args.every(arg => (arg.description ?? '').length > 0)).toBe(true);
  });
});
