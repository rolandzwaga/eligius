import {TimelineAction} from '@action/index.ts';
import {EngineEventbusAdapter} from '@adapters/engine-eventbus-adapter.ts';
import type {IResolvedRoute} from '@configuration/types.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {
  createFrameRecorder,
  createManualFrameScheduler,
} from '@test/fixtures/frame-scheduler-factory.ts';
import {
  createManualPositionSource,
  type ManualSource,
} from '@test/fixtures/position-source-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {
  IEligiusEngineOptions,
  IJump,
  ITimelineProviderInfo,
} from '@/types.ts';

/**
 * The jump events: `jumpStart` directly before a seek, navigation or
 * timeline switch moves the position (the DOM is still as it was) and
 * `jumpEnd` once it has settled (`completed` true) or given up (`completed`
 * false). Every `jumpStart` is followed by exactly one `jumpEnd` with the
 * same jump, unless the engine is destroyed first.
 */

interface ITimelineSetup {
  uri: string;
  source: ManualSource;
  actions?: TimelineAction[];
  loop?: boolean;
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(settle => {
    resolve = settle;
  });
  return {promise, resolve};
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function route(
  name: string,
  timelineUri: string,
  position: number
): IResolvedRoute {
  return Object.freeze({name, timelineUri, position, menu: true});
}

/** An operation that appends `entry` to `log` and passes the data on */
function logOperation(log: string[], entry: string) {
  return {
    id: entry,
    systemName: entry,
    operationData: {},
    instance: (data: any) => {
      log.push(entry);
      return data;
    },
  };
}

/** A timeline action that logs `start <name>` and `end <name>` */
function loggingAction(
  log: string[],
  name: string,
  start: number,
  end: number
) {
  return new TimelineAction(
    name,
    [logOperation(log, `start ${name}`)],
    [logOperation(log, `end ${name}`)],
    {start, end},
    new Eventbus(),
    createMockServices()
  );
}

/**
 * A timeline action whose end operation logs `end <name>` when it begins and
 * only finishes when `release()` is called.
 */
function slowEndingAction(
  log: string[],
  name: string,
  start: number,
  end: number
) {
  let release = () => {};
  const action = new TimelineAction(
    name,
    [],
    [
      {
        id: `${name}-end`,
        systemName: `${name}-end`,
        operationData: {},
        instance: (data: any) =>
          new Promise(resolve => {
            log.push(`end ${name}`);
            release = () => resolve(data);
          }),
      },
    ],
    {start, end},
    new Eventbus(),
    createMockServices()
  );
  return {action, release: () => release()};
}

function createEngine(
  timelines: ITimelineSetup[],
  routes: IResolvedRoute[] = [],
  eventbus: Eventbus = new Eventbus(),
  options?: IEligiusEngineOptions
) {
  const configuration: any = {
    containerSelector: '.jump-root',
    layoutTemplate: '<div class="stage"></div>',
    initActions: [],
    timelines: timelines.map(timeline => ({
      type: 'animation',
      uri: timeline.uri,
      duration: 60,
      selector: '.stage',
      loop: timeline.loop ?? false,
      timelineActions: timeline.actions ?? [],
    })),
    routes,
  };
  const byUri: Record<string, ITimelineProviderInfo> = {};
  timelines.forEach(timeline => {
    byUri[timeline.uri] = {positionSource: timeline.source};
  });
  const localeManager = {destroy: vi.fn()} as unknown as ILocaleManager;
  return new EligiusEngine(
    configuration,
    eventbus,
    {animation: byUri[timelines[0].uri]} as any,
    localeManager,
    byUri,
    undefined,
    options
  );
}

interface IJumpRecord {
  /** The jump events and the transport events, in the order they fired */
  log: string[];
  /** Every jump a `jumpStart` carried, in order */
  started: IJump[];
  /** Every `jumpEnd`, in order */
  ended: Array<{jump: IJump; completed: boolean}>;
}

/**
 * Records the jump events together with the transport events in one ordered
 * log. Other entries (operations) can be pushed to the same log.
 */
function recordEvents(engine: EligiusEngine, log: string[] = []): IJumpRecord {
  const started: IJump[] = [];
  const ended: Array<{jump: IJump; completed: boolean}> = [];
  const name = (value: IResolvedRoute | undefined) => value?.name ?? '-';
  engine.on('jumpStart', jump => {
    started.push(jump);
    log.push(`jumpStart(${jump.id},${jump.kind})`);
  });
  engine.on('jumpEnd', (jump, completed) => {
    ended.push({jump, completed});
    log.push(`jumpEnd(${jump.id},${completed})`);
  });
  engine.on('routeChange', (current, previous, cause, history) => {
    log.push(
      `routeChange(${name(current)},${name(previous)},${cause},${history})`
    );
  });
  engine.on('time', position => log.push(`time(${position})`));
  engine.on('start', () => log.push('start'));
  engine.on('pause', () => log.push('pause'));
  engine.on('stop', () => log.push('stop'));
  engine.on('seekStart', position => log.push(`seekStart(${position})`));
  engine.on('seekComplete', position => log.push(`seekComplete(${position})`));
  engine.on('timelineChange', uri => log.push(`timelineChange(${uri})`));
  engine.on('destroyed', () => log.push('destroyed'));
  return {log, started, ended};
}

function jumpEntries(log: string[]) {
  return log.filter(entry => entry.startsWith('jump'));
}

/** How often each started jump ended, by jump id */
function endCounts(record: IJumpRecord): Record<number, number> {
  const counts: Record<number, number> = {};
  record.started.forEach(jump => {
    counts[jump.id] = record.ended.filter(end => end.jump === jump).length;
  });
  return counts;
}

/** Makes the next `source.seek` wait until the returned deferred resolves */
function holdNextSourceSeek(source: ManualSource) {
  const gate = deferred();
  const seekSource = vi.mocked(source.seek).getMockImplementation()!;
  vi.mocked(source.seek).mockImplementationOnce(async value => {
    await gate.promise;
    return seekSource(value);
  });
  return gate;
}

const intro = route('intro', 'main', 0);
const chapter2 = route('chapter-2', 'main', 20);
const chapter3 = route('chapter-3', 'main', 40);

describe('EligiusEngine jump events for seeks and same-timeline navigations', () => {
  beforeEach(() => {
    $('<div class="jump-root"/>').appendTo(document.body);
  });

  afterEach(() => {
    $('.jump-root').remove();
  });

  describe('a seek', () => {
    test('given a seek, when it settles, then the order is jumpStart, seekStart, routeChange, seekComplete, time, jumpEnd(true)', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      const record = recordEvents(engine);

      await engine.seek(25);

      expect(record.log).toEqual([
        'jumpStart(1,seek)',
        'seekStart(25)',
        'routeChange(chapter-2,intro,seek,replace)',
        'seekComplete(25)',
        'time(25)',
        'jumpEnd(1,true)',
      ]);
    });

    test('given a seek from 5 to 25, when it settles, then jumpStart and jumpEnd carry the same frozen jump with kind seek, both positions, the timeline and no routeName', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      await engine.start();
      source.report(5);
      const record = recordEvents(engine);

      await engine.seek(25);

      expect(record.started).toHaveLength(1);
      const [jump] = record.started;
      expect(jump).toEqual({
        id: 1,
        kind: 'seek',
        fromTimelineUri: 'main',
        fromPosition: 5,
        toTimelineUri: 'main',
        toPosition: 25,
      });
      expect('routeName' in jump).toBe(false);
      expect(Object.isFrozen(jump)).toBe(true);
      expect(record.ended).toEqual([{jump, completed: true}]);
      expect(record.ended[0].jump).toBe(jump);
    });

    test('given a jumpStart listener, when a seek leaves an active action, then the listener runs before the end operation of that action and jumpEnd(true) after the start of the action at the target', async () => {
      const source = createManualPositionSource(60);
      const log: string[] = [];
      const opening = loggingAction(log, 'Opening', 0, 10);
      const chapterTwo = loggingAction(log, 'ChapterTwo', 20, 40);
      const engine = createEngine([
        {uri: 'main', source, actions: [opening, chapterTwo]},
      ]);
      await engine.init();
      await engine.seek(5);
      expect(opening.active).toBe(true);
      log.length = 0;
      const seenAtStart: boolean[] = [];
      engine.on('jumpStart', () => seenAtStart.push(opening.active));
      recordEvents(engine, log);

      await engine.seek(25);

      expect(seenAtStart).toEqual([true]);
      expect(log).toEqual([
        'jumpStart(2,seek)',
        'seekStart(25)',
        'end Opening',
        'start ChapterTwo',
        'seekComplete(25)',
        'time(25)',
        'jumpEnd(2,true)',
      ]);
    });

    test('given two seeks one after the other, when both settle, then the jump ids count up', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const record = recordEvents(engine);

      await engine.seek(5);
      await engine.seek(2);

      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,seek)',
        'jumpEnd(1,true)',
        'jumpStart(2,seek)',
        'jumpEnd(2,true)',
      ]);
      expect(record.started[1]).toMatchObject({
        fromPosition: 5,
        toPosition: 2,
      });
    });
  });

  describe('a navigation on the current timeline', () => {
    test('given a navigation to another route, when it settles, then the order is jumpStart, seekStart, routeChange, seekComplete, time, jumpEnd(true) and the jump has kind navigate and the route name', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      const record = recordEvents(engine);

      await engine.navigate('chapter-2');

      expect(record.log).toEqual([
        'jumpStart(1,navigate)',
        'seekStart(20)',
        'routeChange(chapter-2,intro,navigate,push)',
        'seekComplete(20)',
        'time(20)',
        'jumpEnd(1,true)',
      ]);
      expect(record.started[0]).toEqual({
        id: 1,
        kind: 'navigate',
        fromTimelineUri: 'main',
        fromPosition: 0,
        toTimelineUri: 'main',
        toPosition: 20,
        routeName: 'chapter-2',
      });
      expect(Object.isFrozen(record.started[0])).toBe(true);
    });

    test('given a navigation to the current route, then jumpStart and jumpEnd(true) are emitted with kind navigate although no routeChange is', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      await engine.seek(25);
      expect(engine.currentRoute).toBe(chapter2);
      const record = recordEvents(engine);

      await engine.navigate('chapter-2');

      expect(record.log).toEqual([
        'jumpStart(2,navigate)',
        'seekStart(20)',
        'seekComplete(20)',
        'time(20)',
        'jumpEnd(2,true)',
      ]);
      expect(record.started[0]).toMatchObject({
        kind: 'navigate',
        routeName: 'chapter-2',
        fromPosition: 25,
        toPosition: 20,
      });
    });

    test('given a navigation with the play option on a stopped engine, when it settles, then jumpEnd(true) comes before start', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      const record = recordEvents(engine);

      await engine.navigate('chapter-2', {play: true});

      expect(record.log).toEqual([
        'jumpStart(1,navigate)',
        'seekStart(20)',
        'routeChange(chapter-2,intro,navigate,push)',
        'seekComplete(20)',
        'time(20)',
        'jumpEnd(1,true)',
        'start',
      ]);
    });

    test('given three navigations called in one tick, when all settle, then only the last one is a jump', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine(
        [{uri: 'main', source}],
        [intro, chapter2, chapter3]
      );
      await engine.init();
      const record = recordEvents(engine);

      await Promise.all([
        engine.navigate('chapter-2'),
        engine.navigate('chapter-3'),
        engine.navigate('chapter-2'),
      ]);

      // navigate() never runs inside the call, so the first two were
      // superseded before their tasks ran: they emit neither event
      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,navigate)',
        'jumpEnd(1,true)',
      ]);
      expect(record.started[0].routeName).toBe('chapter-2');
    });
  });

  describe('superseded and failed jumps', () => {
    test('given a second seek during slow end operations of the first, when both settle, then the first jump ends with false, the second with true, and each jumpStart has exactly one jumpEnd', async () => {
      const source = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine([
        {uri: 'main', source, actions: [slow.action]},
      ]);
      await engine.init();
      await engine.start();
      source.report(5);
      await flush();
      expect(slow.action.active).toBe(true);
      const record = recordEvents(engine, log);

      const first = engine.seek(25);
      await flush();
      expect(log).toContain('end Opening');
      const second = engine.seek(30);
      await flush();
      slow.release();
      await Promise.all([first, second]);
      await flush();

      expect(record.started.map(jump => jump.id)).toEqual([1, 2]);
      expect(record.ended).toEqual([
        {jump: record.started[0], completed: false},
        {jump: record.started[1], completed: true},
      ]);
      expect(endCounts(record)).toEqual({1: 1, 2: 1});
      // a superseding jump may start before the superseded one ends
      expect(jumpEntries(log)).toEqual([
        'jumpStart(1,seek)',
        'jumpStart(2,seek)',
        'jumpEnd(1,false)',
        'jumpEnd(2,true)',
      ]);
      expect(log.filter(entry => entry.startsWith('seekComplete'))).toEqual([
        'seekComplete(30)',
      ]);
    });

    test('given a second seek while the source of the first still seeks, when both settle, then the first jump ends with false before the second starts', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const record = recordEvents(engine);
      const gate = holdNextSourceSeek(source);

      const first = engine.seek(25);
      const second = engine.seek(30);
      gate.resolve();
      await Promise.all([first, second]);

      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,seek)',
        'jumpEnd(1,false)',
        'jumpStart(2,seek)',
        'jumpEnd(2,true)',
      ]);
      expect(endCounts(record)).toEqual({1: 1, 2: 1});
    });

    test('given a navigation during slow end operations of another navigation, when both settle, then the first jump ends with false and the second with true', async () => {
      const source = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine(
        [{uri: 'main', source, actions: [slow.action]}],
        [intro, chapter2, chapter3]
      );
      await engine.init();
      await engine.start();
      source.report(5);
      await flush();
      const record = recordEvents(engine, log);

      const first = engine.navigate('chapter-2');
      await flush();
      const second = engine.navigate('chapter-3');
      await flush();
      slow.release();
      await Promise.all([first, second]);
      await flush();

      expect(
        record.ended.map(end => [end.jump.routeName, end.completed])
      ).toEqual([
        ['chapter-2', false],
        ['chapter-3', true],
      ]);
      expect(endCounts(record)).toEqual({1: 1, 2: 1});
    });

    test('given stop() during a seek whose source still seeks, then that jump ends with false', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      await engine.start();
      source.report(5);
      const record = recordEvents(engine);
      const gate = holdNextSourceSeek(source);

      const seeking = engine.seek(25);
      const stopping = engine.stop();
      gate.resolve();
      await Promise.all([seeking, stopping]);

      expect(record.log).toEqual([
        'jumpStart(1,seek)',
        'seekStart(25)',
        'stop',
        'jumpEnd(1,false)',
      ]);
      expect(endCounts(record)).toEqual({1: 1});
    });

    test('given stop() during the slow end operations of a seek, then that jump ends with false', async () => {
      const source = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine([
        {uri: 'main', source, actions: [slow.action]},
      ]);
      await engine.init();
      await engine.start();
      source.report(5);
      await flush();
      const record = recordEvents(engine, log);

      const seeking = engine.seek(25);
      await flush();
      const stopping = engine.stop();
      await flush();
      slow.release();
      await Promise.all([seeking, stopping]);

      expect(jumpEntries(log)).toEqual([
        'jumpStart(1,seek)',
        'jumpEnd(1,false)',
      ]);
      expect(log).not.toContain('seekComplete(25)');
      expect(endCounts(record)).toEqual({1: 1});
    });

    test('given a source whose seek rejects, then jumpEnd reports false and seek() rejects as before', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const record = recordEvents(engine);
      vi.mocked(source.seek).mockRejectedValueOnce(new Error('seek failed'));

      await expect(engine.seek(25)).rejects.toThrow('seek failed');

      expect(record.log).toEqual([
        'jumpStart(1,seek)',
        'seekStart(25)',
        'jumpEnd(1,false)',
      ]);
      expect(endCounts(record)).toEqual({1: 1});

      // the engine still seeks afterwards
      await expect(engine.seek(10)).resolves.toBe(10);
      expect(jumpEntries(record.log).slice(2)).toEqual([
        'jumpStart(2,seek)',
        'jumpEnd(2,true)',
      ]);
    });

    test('given a source whose seek rejects during a navigation, then jumpEnd reports false and navigate() rejects', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      const record = recordEvents(engine);
      vi.mocked(source.seek).mockRejectedValueOnce(new Error('seek failed'));

      await expect(engine.navigate('chapter-2')).rejects.toThrow('seek failed');

      expect(record.log).toEqual([
        'jumpStart(1,navigate)',
        'seekStart(20)',
        'jumpEnd(1,false)',
      ]);
    });

    test('given a seek waiting behind a slow end, when switchTimeline replaces the timeline, then the jump of the seek ends once with false', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine([
        {uri: 'main', source: main, actions: [slow.action]},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      const record = recordEvents(engine, log);

      const seeking = engine.seek(25);
      const switching = engine.switchTimeline('other', 2);
      await flush();
      slow.release();
      await Promise.all([seeking, switching]);
      await flush();

      expect(engine.currentTimelineUri).toBe('other');
      const seekJumps = record.started.filter(jump => jump.kind === 'seek');
      expect(seekJumps).toHaveLength(1);
      expect(record.ended.filter(end => end.jump === seekJumps[0])).toEqual([
        {jump: seekJumps[0], completed: false},
      ]);
      expect(log).not.toContain('seekComplete(25)');
    });

    test('given a seek whose end operations are still running, when switchTimeline replaces the timeline, then the seek settles and the new timeline gets its frames', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const scheduler = createManualFrameScheduler();
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [slow.action]},
          {uri: 'other', source: other},
        ],
        [],
        undefined,
        {frameScheduler: scheduler.scheduler}
      );
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      const frames = createFrameRecorder();
      engine.onFrame(frames.handler);
      scheduler.flush(0);
      frames.frames.length = 0;
      const record = recordEvents(engine, log);

      const seeking = engine.seek(25);
      await flush();
      await engine.switchTimeline('other', 2);
      await seeking;
      scheduler.flush(16);
      other.report(3);
      scheduler.flush(32);

      expect(
        frames.frames.map(frame => [frame.timelineUri, frame.position])
      ).toEqual([
        ['other', 2],
        ['other', 3],
      ]);
      expect(
        record.ended.map(({jump, completed}) => [jump.kind, completed])
      ).toEqual([
        ['seek', false],
        ['switch', true],
      ]);
      expect(log).not.toContain('seekComplete(25)');

      // the end operation that finishes later changes nothing any more
      slow.release();
      await flush();
      expect(record.ended).toHaveLength(2);
    });

    /**
     * A playing engine at 5 s on `main`: `Leaving` (0-10) ends when a jump
     * goes to 25 s, `Covering` (0-40) only when the timeline is left, both
     * slowly, and `Target` covers 25 s.
     */
    async function createSwitchDuringJump() {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const leaving = slowEndingAction(log, 'Leaving', 0, 10);
      const covering = slowEndingAction(log, 'Covering', 0, 40);
      const target = loggingAction(log, 'Target', 20, 30);
      const engine = createEngine(
        [
          {
            uri: 'main',
            source: main,
            actions: [leaving.action, covering.action, target],
          },
          {uri: 'other', source: other},
        ],
        [intro, route('target', 'main', 25)]
      );
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      const record = recordEvents(engine, log);
      return {engine, log, leaving, covering, record};
    }

    test('given a seek and a switch that waits for its own slow end operation, when the ends of the seek finish first, then the jump of the seek ends with false and nothing of the seek is reported', async () => {
      const {engine, log, leaving, covering, record} =
        await createSwitchDuringJump();

      const seeking = engine.seek(25);
      await flush();
      const switching = engine.switchTimeline('other', 2);
      await flush();
      // the switch ends the seek at once, whatever its end operations do
      expect(log.slice(-3)).toEqual([
        'jumpStart(2,switch)',
        'end Covering',
        'jumpEnd(1,false)',
      ]);
      leaving.release();
      await seeking;
      covering.release();
      await switching;

      expect(log).toEqual([
        'jumpStart(1,seek)',
        'seekStart(25)',
        'routeChange(target,intro,seek,replace)',
        'end Leaving',
        'jumpStart(2,switch)',
        'end Covering',
        'jumpEnd(1,false)',
        'timelineChange(other)',
        'routeChange(-,target,switch,replace)',
        'jumpEnd(2,true)',
      ]);
      expect(endCounts(record)).toEqual({1: 1, 2: 1});
    });

    test('given a seek whose slow end operation outlives a switch away and back, when it finishes, then the jump of the seek ends with false', async () => {
      const {engine, log, leaving, covering, record} =
        await createSwitchDuringJump();

      const seeking = engine.seek(25);
      await flush();
      const away = engine.switchTimeline('other');
      await flush();
      covering.release();
      await away;
      await engine.switchTimeline('main', 50);
      leaving.release();
      await seeking;

      expect(engine.currentTimelineUri).toBe('main');
      expect(record.ended).toContainEqual({
        jump: record.started[0],
        completed: false,
      });
      expect(endCounts(record)).toEqual({1: 1, 2: 1, 3: 1});
      expect(log.filter(entry => entry.startsWith('seekComplete'))).toEqual([]);
    });
  });

  describe('what is not a jump', () => {
    test('given a seek beyond the duration or to NaN, then no jump event is emitted', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const record = recordEvents(engine);

      await engine.seek(61);
      await engine.seek(Number.NaN);
      await engine.seek(-1);
      await engine.seek(Number.POSITIVE_INFINITY);

      expect(record.log).toEqual([]);
    });

    test('given a seek that is superseded before its task runs, then it emits no jump event', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const record = recordEvents(engine);
      const gate = holdNextSourceSeek(source);

      const first = engine.seek(10);
      const second = engine.seek(20);
      const third = engine.seek(30);
      gate.resolve();
      await Promise.all([first, second, third]);

      // the second seek waited in the queue and was superseded there
      expect(record.started.map(jump => jump.toPosition)).toEqual([10, 30]);
      expect(endCounts(record)).toEqual({1: 1, 2: 1});
      expect(record.ended.map(end => end.completed)).toEqual([false, true]);
    });

    test('given a loop wrap, a pause and plain playback, then no jump event is emitted', async () => {
      const source = createManualPositionSource(60);
      const log: string[] = [];
      const opening = loggingAction(log, 'Opening', 0, 10);
      const engine = createEngine(
        [{uri: 'main', source, loop: true, actions: [opening]}],
        [intro, chapter2]
      );
      await engine.init();
      const record = recordEvents(engine, log);

      await engine.start();
      source.report(5);
      source.report(25);
      source.report(59.9);
      // the loop wrap: a backward position update, reconciled like a seek
      source.report(0);
      await flush();
      engine.pause();
      await engine.start();
      source.report(3);
      await engine.stop();

      expect(log).toContain('start');
      expect(log).toContain('pause');
      expect(log).toContain('stop');
      expect(log).toContain('routeChange(intro,chapter-2,playback,replace)');
      expect(jumpEntries(record.log)).toEqual([]);
    });

    test('given a navigation to an unknown route or before init, then no jump event is emitted', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      const record = recordEvents(engine);

      await expect(engine.navigate('chapter-2')).rejects.toThrow('init()');
      await engine.init();
      await expect(engine.navigate('nowhere')).rejects.toThrow('unknown route');

      expect(jumpEntries(record.log)).toEqual([]);
    });
  });

  describe('listeners that interfere', () => {
    test('given a jumpStart listener that destroys the engine, then nothing throws and nothing is emitted afterwards', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}], [intro, chapter2]);
      await engine.init();
      const record = recordEvents(engine);
      let destroying: Promise<void> | undefined;
      engine.on('jumpStart', () => {
        destroying = engine.destroy();
      });

      await expect(engine.seek(25)).resolves.toBeTypeOf('number');
      await destroying;
      await flush();

      expect(record.log).toEqual(['jumpStart(1,seek)', 'destroyed']);
      expect(source.seek).not.toHaveBeenCalled();
    });

    test('given destroy() during the slow end operations of a seek, then no jumpEnd is emitted afterwards', async () => {
      const source = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine([
        {uri: 'main', source, actions: [slow.action]},
      ]);
      await engine.init();
      await engine.start();
      source.report(5);
      await flush();
      const record = recordEvents(engine, log);

      const seeking = engine.seek(25);
      await flush();
      const destroying = engine.destroy();
      slow.release();
      await Promise.all([seeking, destroying]);
      await flush();

      expect(jumpEntries(log)).toEqual(['jumpStart(1,seek)']);
      expect(record.ended).toEqual([]);
    });

    test('given a jumpStart listener that throws, then the seek completes', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      engine.on('jumpStart', () => {
        throw new Error('listener failed');
      });
      const record = recordEvents(engine);

      await expect(engine.seek(25)).resolves.toBe(25);

      expect(consoleError).toHaveBeenCalled();
      expect(record.log).toEqual([
        'jumpStart(1,seek)',
        'seekStart(25)',
        'seekComplete(25)',
        'time(25)',
        'jumpEnd(1,true)',
      ]);
    });

    test('given a jumpEnd listener that throws, then seek() still resolves and later seeks emit their jump events', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      engine.on('jumpEnd', () => {
        throw new Error('listener failed');
      });
      const record = recordEvents(engine);

      await expect(engine.seek(25)).resolves.toBe(25);
      await expect(engine.seek(5)).resolves.toBe(5);

      expect(consoleError).toHaveBeenCalled();
      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,seek)',
        'jumpEnd(1,true)',
        'jumpStart(2,seek)',
        'jumpEnd(2,true)',
      ]);
    });

    test('given a jumpStart listener that seeks elsewhere, when everything settles, then the first jump ends with false without a seekStart or a source seek, and the second with true', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const record = recordEvents(engine);
      let redirected: Promise<number> | undefined;
      engine.on('jumpStart', jump => {
        if (jump.toPosition === 25) {
          redirected = engine.seek(40);
        }
      });

      await engine.seek(25);
      await redirected;

      expect(record.log).toEqual([
        'jumpStart(1,seek)',
        'jumpEnd(1,false)',
        'jumpStart(2,seek)',
        'seekStart(40)',
        'seekComplete(40)',
        'time(40)',
        'jumpEnd(2,true)',
      ]);
      expect(source.seek).toHaveBeenCalledTimes(1);
      expect(engine.position).toBe(40);
    });

    test('given a jumpStart listener that stops the engine, when the seek settles, then the jump ends with false and the source is not seeked', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      await engine.start();
      source.report(5);
      const record = recordEvents(engine);
      let stopping: Promise<void> | undefined;
      engine.on('jumpStart', () => {
        stopping = engine.stop();
      });

      await engine.seek(25);
      await stopping;

      expect(record.log).toEqual([
        'jumpStart(1,seek)',
        'stop',
        'jumpEnd(1,false)',
      ]);
      expect(source.seek).not.toHaveBeenCalled();
      expect(engine.playState).toBe('stopped');
      expect(engine.position).toBe(0);
    });

    test('given a jumpEnd listener that stops the engine after a completed seek, then that jump still ended once with true', async () => {
      const source = createManualPositionSource(60);
      const engine = createEngine([{uri: 'main', source}]);
      await engine.init();
      const record = recordEvents(engine);
      let stopping: Promise<void> | undefined;
      engine.on('jumpEnd', () => {
        stopping = engine.stop();
      });

      await engine.seek(25);
      await stopping;

      expect(record.ended).toEqual([
        {jump: record.started[0], completed: true},
      ]);
    });
  });

  test('given a connected EngineEventbusAdapter, when a seek settles, then the seek is broadcast and no jump event is', async () => {
    const source = createManualPositionSource(60);
    const eventbus = new Eventbus();
    const engine = createEngine([{uri: 'main', source}], [], eventbus);
    const adapter = new EngineEventbusAdapter(engine, eventbus);
    adapter.connect();
    const broadcast = vi.spyOn(eventbus, 'broadcast');
    await engine.init();
    const record = recordEvents(engine);

    await engine.seek(25);
    adapter.disconnect();

    expect(jumpEntries(record.log)).toHaveLength(2);
    const names = broadcast.mock.calls.map(call => String(call[0]));
    expect(names).toContain('timeline-seeked');
    expect(names.filter(name => /jump/i.test(name))).toEqual([]);
  });
});

const finale = route('finale', 'other', 25);
const prologue = route('prologue', 'other', 0);

describe('EligiusEngine jump events for timeline switches', () => {
  beforeEach(() => {
    $('<div class="jump-root"/>').appendTo(document.body);
  });

  afterEach(() => {
    $('.jump-root').remove();
  });

  describe('a navigation to a route on another timeline', () => {
    test("given a route on another timeline, when navigating, then jumpStart (kind navigate, with routeName) comes before the first end operation of the old timeline and jumpEnd(true) after the new timeline's starts have begun", async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const opening = loggingAction(log, 'Opening', 0, 10);
      const closing = loggingAction(log, 'Closing', 20, 40);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [opening]},
          {uri: 'other', source: other, actions: [closing]},
        ],
        [intro, finale]
      );
      await engine.init();
      await engine.seek(5);
      expect(opening.active).toBe(true);
      log.length = 0;
      const record = recordEvents(engine, log);

      await engine.navigate('finale');

      expect(log).toEqual([
        'jumpStart(2,navigate)',
        'end Opening',
        'timelineChange(other)',
        'routeChange(finale,intro,navigate,push)',
        'start Closing',
        'jumpEnd(2,true)',
      ]);
      expect(record.started[0]).toEqual({
        id: 2,
        kind: 'navigate',
        fromTimelineUri: 'main',
        fromPosition: 5,
        toTimelineUri: 'other',
        toPosition: 25,
        routeName: 'finale',
      });
      expect(Object.isFrozen(record.started[0])).toBe(true);
      expect(record.ended).toEqual([
        {jump: record.started[0], completed: true},
      ]);
      expect(record.ended[0].jump).toBe(record.started[0]);
    });

    test('given a playing engine, when a jumpStart listener looks at the engine, then the old timeline is still current, its source active at its position and its action active', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const opening = loggingAction(log, 'Opening', 0, 10);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [opening]},
          {uri: 'other', source: other},
        ],
        [intro, finale]
      );
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      const seen: unknown[] = [];
      engine.on('jumpStart', () => {
        seen.push({
          uri: engine.currentTimelineUri,
          position: engine.position,
          state: main.state,
          active: opening.active,
          route: engine.currentRoute?.name,
        });
      });

      await engine.navigate('finale');

      expect(seen).toEqual([
        {
          uri: 'main',
          position: 5,
          state: 'active',
          active: true,
          route: 'intro',
        },
      ]);
      expect(engine.currentTimelineUri).toBe('other');
    });

    test('given a playing engine, when navigating to a route on another timeline, then jumpEnd(true) comes before the new source is activated', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source: main},
          {uri: 'other', source: other},
        ],
        [intro, finale]
      );
      await engine.init();
      await engine.start();
      main.report(5);
      const seen: unknown[] = [];
      engine.on('jumpEnd', (_jump, completed) => {
        seen.push({
          completed,
          uri: engine.currentTimelineUri,
          position: engine.position,
          state: other.state,
          route: engine.currentRoute?.name,
        });
      });

      await engine.navigate('finale');

      expect(seen).toEqual([
        {
          completed: true,
          uri: 'other',
          position: 25,
          state: 'inactive',
          route: 'finale',
        },
      ]);
      expect(other.state).toBe('active');
    });

    test('given a navigation with the play option on a stopped engine, when it settles, then jumpEnd(true) comes before start', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source: main},
          {uri: 'other', source: other},
        ],
        [intro, finale]
      );
      await engine.init();
      const record = recordEvents(engine);

      await engine.navigate('finale', {play: true});

      expect(record.log).toEqual([
        'jumpStart(1,navigate)',
        'timelineChange(other)',
        'routeChange(finale,intro,navigate,push)',
        'jumpEnd(1,true)',
        'start',
      ]);
    });

    test('given a route at 0 on another timeline, when navigating, then the jump goes to position 0 of that timeline', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source: main},
          {uri: 'other', source: other},
        ],
        [intro, prologue]
      );
      await engine.init();
      const record = recordEvents(engine);

      await engine.navigate('prologue');

      expect(record.started).toEqual([
        {
          id: 1,
          kind: 'navigate',
          fromTimelineUri: 'main',
          fromPosition: 0,
          toTimelineUri: 'other',
          toPosition: 0,
          routeName: 'prologue',
        },
      ]);
      expect(record.ended).toEqual([
        {jump: record.started[0], completed: true},
      ]);
    });

    test('given slow end operations on the old timeline, when navigating to a route on another timeline, then jumpEnd(true) waits for them', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const closing = loggingAction(log, 'Closing', 20, 40);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [slow.action]},
          {uri: 'other', source: other, actions: [closing]},
        ],
        [intro, finale]
      );
      await engine.init();
      await engine.seek(5);
      log.length = 0;
      const record = recordEvents(engine, log);

      const navigating = engine.navigate('finale');
      await flush();
      expect(log).toEqual(['jumpStart(2,navigate)', 'end Opening']);
      expect(record.ended).toEqual([]);
      slow.release();
      await navigating;

      expect(log).toEqual([
        'jumpStart(2,navigate)',
        'end Opening',
        'timelineChange(other)',
        'routeChange(finale,intro,navigate,push)',
        'start Closing',
        'jumpEnd(2,true)',
      ]);
    });
  });

  describe('display frames', () => {
    test('given a frame subscriber, when a navigation switches the timeline behind slow end operations, then a frame at jumpStart still shows the old timeline, none runs while the switch moves, and the first frame after jumpEnd(true) shows the route', async () => {
      const manual = createManualFrameScheduler();
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [slow.action]},
          {uri: 'other', source: other},
        ],
        [intro, finale],
        new Eventbus(),
        {frameScheduler: manual.scheduler}
      );
      await engine.init();
      await engine.seek(5);
      const recorder = createFrameRecorder();
      engine.onFrame(recorder.handler);
      manual.flush(1000);
      recorder.frames.length = 0;
      const shown = () =>
        recorder.frames.map(
          frame => `${frame.cause} ${frame.timelineUri} ${frame.position}`
        );
      engine.on('jumpStart', () => {
        engine.requestFrame();
        manual.flush(1016);
      });
      let endedWith: boolean | undefined;
      engine.on('jumpEnd', (_jump, completed) => {
        endedWith = completed;
      });

      const navigating = engine.navigate('finale');
      await flush();
      // jumpStart ran: frames were not held yet, the old timeline is intact
      expect(shown()).toEqual(['invalidate main 5']);
      // the old timeline's end operation is running: frames are held
      engine.requestFrame();
      manual.flush(1032);
      expect(shown()).toEqual(['invalidate main 5']);
      slow.release();
      await navigating;
      expect(endedWith).toBe(true);
      manual.flush(1048);

      expect(shown()).toEqual(['invalidate main 5', 'switch other 25']);
    });
  });

  describe('switchTimeline', () => {
    test('given switchTimeline, then the kind is switch', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const opening = loggingAction(log, 'Opening', 0, 10);
      const closing = loggingAction(log, 'Closing', 0, 40);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [opening]},
          {uri: 'other', source: other, actions: [closing]},
        ],
        [intro, finale]
      );
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      log.length = 0;
      const record = recordEvents(engine, log);

      await engine.switchTimeline('other', 12);

      expect(log).toEqual([
        'jumpStart(1,switch)',
        'end Opening',
        'timelineChange(other)',
        'routeChange(-,intro,switch,replace)',
        'start Closing',
        'jumpEnd(1,true)',
      ]);
      expect(record.started[0]).toEqual({
        id: 1,
        kind: 'switch',
        fromTimelineUri: 'main',
        fromPosition: 5,
        toTimelineUri: 'other',
        toPosition: 12,
      });
      expect('routeName' in record.started[0]).toBe(false);
      expect(Object.isFrozen(record.started[0])).toBe(true);
      expect(record.ended).toEqual([
        {jump: record.started[0], completed: true},
      ]);
    });

    test('given switchTimeline without a position, then the jump goes to position 0 of the new timeline', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      const record = recordEvents(engine);

      await engine.switchTimeline('other');

      expect(record.started[0]).toMatchObject({
        kind: 'switch',
        toTimelineUri: 'other',
        toPosition: 0,
      });
      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,switch)',
        'jumpEnd(1,true)',
      ]);
    });

    test('given a seek, a switch and a navigation back, when all settle, then the jump ids count up over all kinds', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source: main},
          {uri: 'other', source: other},
        ],
        [intro, chapter2]
      );
      await engine.init();
      const record = recordEvents(engine);

      await engine.seek(5);
      await engine.switchTimeline('other');
      await engine.navigate('chapter-2');

      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,seek)',
        'jumpEnd(1,true)',
        'jumpStart(2,switch)',
        'jumpEnd(2,true)',
        'jumpStart(3,navigate)',
        'jumpEnd(3,true)',
      ]);
      expect(record.started[2]).toMatchObject({
        fromTimelineUri: 'other',
        toTimelineUri: 'main',
        toPosition: 20,
        routeName: 'chapter-2',
      });
      expect(endCounts(record)).toEqual({1: 1, 2: 1, 3: 1});
    });

    test('given the eventbus request for another timeline, when the switch settles, then it is a jump with kind switch', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const eventbus = new Eventbus();
      const engine = createEngine(
        [
          {uri: 'main', source: main},
          {uri: 'other', source: other},
        ],
        [],
        eventbus
      );
      const adapter = new EngineEventbusAdapter(engine, eventbus);
      adapter.connect();
      await engine.init();
      const record = recordEvents(engine);

      eventbus.broadcast('request-timeline-uri', ['other', 3]);
      await flush();
      adapter.disconnect();

      expect(engine.currentTimelineUri).toBe('other');
      expect(record.started[0]).toMatchObject({
        toTimelineUri: 'other',
        toPosition: 3,
      });
      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,switch)',
        'jumpEnd(1,true)',
      ]);
    });
  });

  describe('what is not a jump', () => {
    test('given an unreachable route or a source that fails to initialise, then no jump event is emitted and the old timeline keeps running', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const opening = loggingAction(log, 'Opening', 0, 10);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [opening]},
          {uri: 'other', source: other},
        ],
        [intro, finale, route('beyond', 'other', 100)]
      );
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      log.length = 0;
      const record = recordEvents(engine, log);
      vi.spyOn(console, 'error').mockImplementation(() => {});

      // the other timeline's source fails to initialise, twice
      vi.mocked(other.init).mockRejectedValueOnce(new Error('no media'));
      await expect(engine.switchTimeline('other')).rejects.toThrow('no media');
      vi.mocked(other.init).mockRejectedValueOnce(new Error('no media'));
      await expect(engine.navigate('finale')).rejects.toThrow('no media');
      // it initialises now, but the route lies beyond its duration
      await expect(engine.navigate('beyond')).rejects.toThrow(
        'beyond the timeline duration'
      );

      expect(other.init).toHaveBeenCalledTimes(3);
      expect(log).toEqual([]);
      expect(record.started).toEqual([]);
      expect(engine.currentTimelineUri).toBe('main');
      expect(main.state).toBe('active');
      expect(main.deactivate).not.toHaveBeenCalled();
      expect(opening.active).toBe(true);
      expect(engine.playState).toBe('playing');
    });

    test('given a switch to the current timeline, then no jump event is emitted', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      await engine.seek(5);
      const record = recordEvents(engine);

      await engine.switchTimeline('main', 20);

      expect(record.log).toEqual([]);
      expect(engine.position).toBe(5);
    });

    test('given switchTimeline with an unknown timeline or before init, then no jump event is emitted', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      const record = recordEvents(engine);

      await expect(engine.switchTimeline('other')).rejects.toThrow('init()');
      await engine.init();
      await expect(engine.switchTimeline('nowhere')).rejects.toThrow(
        'unknown timeline URI'
      );

      expect(jumpEntries(record.log)).toEqual([]);
    });
  });

  describe('switches that give up', () => {
    test('given a new source whose seek rejects, then jumpEnd reports false', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source: main},
          {uri: 'other', source: other},
        ],
        [intro, finale]
      );
      await engine.init();
      const record = recordEvents(engine);
      vi.mocked(other.seek).mockRejectedValueOnce(new Error('seek failed'));

      await expect(engine.navigate('finale')).rejects.toThrow('seek failed');

      expect(record.log).toEqual(['jumpStart(1,navigate)', 'jumpEnd(1,false)']);
      expect(record.ended).toEqual([
        {jump: record.started[0], completed: false},
      ]);
      expect(endCounts(record)).toEqual({1: 1});
    });

    test('given switchTimeline to a position and a new source whose seek rejects, then jumpEnd reports false and switchTimeline() rejects as before', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      const record = recordEvents(engine);
      vi.mocked(other.seek).mockRejectedValueOnce(new Error('seek failed'));

      await expect(engine.switchTimeline('other', 12)).rejects.toThrow(
        'seek failed'
      );

      expect(record.log).toEqual(['jumpStart(1,switch)', 'jumpEnd(1,false)']);
      expect(endCounts(record)).toEqual({1: 1});

      // the engine still jumps afterwards
      await engine.seek(10);
      expect(jumpEntries(record.log).slice(2)).toEqual([
        'jumpStart(2,seek)',
        'jumpEnd(2,true)',
      ]);
    });

    test('given stop() during the slow end operations of the old timeline, when the switch settles, then its jump ends once with false', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine([
        {uri: 'main', source: main, actions: [slow.action]},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      const record = recordEvents(engine, log);

      const switching = engine.switchTimeline('other');
      await flush();
      expect(log).toContain('end Opening');
      const stopping = engine.stop();
      await flush();
      // the end operation of the old timeline is still running
      expect(jumpEntries(log)).toEqual([
        'jumpStart(1,switch)',
        'jumpEnd(1,false)',
      ]);
      slow.release();
      await Promise.all([switching, stopping]);
      await flush();

      expect(jumpEntries(log)).toEqual([
        'jumpStart(1,switch)',
        'jumpEnd(1,false)',
      ]);
      expect(endCounts(record)).toEqual({1: 1});
    });

    test('given a navigation during the slow end operations of the old timeline, when everything settles, then the jump of the switch ends with false and the navigation is a jump of its own', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [slow.action]},
          {uri: 'other', source: other},
        ],
        [intro, chapter2]
      );
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      const record = recordEvents(engine, log);

      const switching = engine.switchTimeline('other');
      await flush();
      const navigating = engine.navigate('chapter-2');
      await flush();
      slow.release();
      await Promise.all([switching, navigating]);
      await flush();

      expect(jumpEntries(log)).toEqual([
        'jumpStart(1,switch)',
        'jumpEnd(1,false)',
        'jumpStart(2,navigate)',
        'jumpEnd(2,true)',
      ]);
      expect(endCounts(record)).toEqual({1: 1, 2: 1});
      expect(engine.currentTimelineUri).toBe('main');
      expect(engine.position).toBe(20);
    });

    test('given a navigation while the new source of a switch still seeks, when everything settles, then the jump of the switch ends with true and the navigation is a jump of its own', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine(
        [
          {uri: 'main', source: main},
          {uri: 'other', source: other},
        ],
        [intro, finale]
      );
      await engine.init();
      const record = recordEvents(engine);
      const gate = holdNextSourceSeek(other);

      const switching = engine.switchTimeline('other', 12);
      await flush();
      expect(jumpEntries(record.log)).toEqual(['jumpStart(1,switch)']);
      const navigating = engine.navigate('finale');
      gate.resolve();
      await Promise.all([switching, navigating]);

      expect(jumpEntries(record.log)).toEqual([
        'jumpStart(1,switch)',
        'jumpEnd(1,true)',
        'jumpStart(2,navigate)',
        'jumpEnd(2,true)',
      ]);
      expect(record.started[1]).toMatchObject({
        fromTimelineUri: 'other',
        fromPosition: 12,
        toTimelineUri: 'other',
        toPosition: 25,
      });
      expect(endCounts(record)).toEqual({1: 1, 2: 1});
    });
  });

  describe('listeners that interfere', () => {
    test('given destroy during a switch, then nothing is emitted afterwards', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const log: string[] = [];
      const slow = slowEndingAction(log, 'Opening', 0, 10);
      const engine = createEngine(
        [
          {uri: 'main', source: main, actions: [slow.action]},
          {uri: 'other', source: other},
        ],
        [intro, finale]
      );
      await engine.init();
      await engine.start();
      main.report(5);
      await flush();
      const record = recordEvents(engine, log);

      const navigating = engine.navigate('finale');
      await flush();
      expect(log).toContain('end Opening');
      const destroying = engine.destroy();
      slow.release();
      await Promise.all([navigating, destroying]);
      await flush();

      expect(jumpEntries(log)).toEqual(['jumpStart(1,navigate)']);
      expect(record.ended).toEqual([]);
      expect(log).not.toContain('timelineChange(other)');
      expect(log[log.length - 1]).toBe('destroyed');
    });

    test('given destroy while the new source of a switch still seeks, then nothing is emitted afterwards', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      const record = recordEvents(engine);
      const gate = holdNextSourceSeek(other);

      const switching = engine.switchTimeline('other', 12);
      await flush();
      const destroying = engine.destroy();
      gate.resolve();
      await Promise.all([switching, destroying]);
      await flush();

      expect(record.log).toEqual(['jumpStart(1,switch)', 'destroyed']);
      expect(record.ended).toEqual([]);
    });

    test('given a jumpStart listener that destroys the engine during a switch, then nothing throws, nothing is emitted afterwards and the new source is neither seeked nor activated', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      const record = recordEvents(engine);
      let destroying: Promise<void> | undefined;
      engine.on('jumpStart', () => {
        destroying = engine.destroy();
      });

      await expect(engine.switchTimeline('other', 12)).resolves.toBeUndefined();
      await destroying;
      await flush();

      expect(record.log).toEqual(['jumpStart(1,switch)', 'destroyed']);
      expect(other.seek).not.toHaveBeenCalled();
      expect(other.activate).not.toHaveBeenCalled();
    });

    test('given a jumpStart listener that throws, then the switch completes', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      engine.on('jumpStart', () => {
        throw new Error('listener failed');
      });
      const record = recordEvents(engine);

      await engine.switchTimeline('other', 12);

      expect(consoleError).toHaveBeenCalled();
      expect(record.log).toEqual([
        'jumpStart(1,switch)',
        'timelineChange(other)',
        'jumpEnd(1,true)',
      ]);
      expect(engine.position).toBe(12);
    });

    test('given a jumpEnd listener that throws, then the switch still plays the new timeline', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      await engine.start();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      engine.on('jumpEnd', () => {
        throw new Error('listener failed');
      });

      await engine.switchTimeline('other', 12);

      expect(engine.currentTimelineUri).toBe('other');
      expect(other.state).toBe('active');
      expect(engine.playState).toBe('playing');
    });

    test('given a jumpStart listener that stops the engine, when the switch settles, then the switch still completes with true and does not play', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      await engine.start();
      main.report(5);
      const record = recordEvents(engine);
      let stopping: Promise<void> | undefined;
      engine.on('jumpStart', () => {
        stopping = engine.stop();
      });

      await engine.switchTimeline('other', 12);
      await stopping;

      // a switch is not superseded by a later command, unlike a seek
      expect(record.log).toEqual([
        'jumpStart(1,switch)',
        'stop',
        'timelineChange(other)',
        'jumpEnd(1,true)',
      ]);
      expect(record.started[0].fromPosition).toBe(5);
      expect(engine.currentTimelineUri).toBe('other');
      expect(other.activate).not.toHaveBeenCalled();
      expect(engine.playState).toBe('stopped');
    });

    test('given a jumpEnd listener that pauses the engine, when a switch completes, then the new source is not activated', async () => {
      const main = createManualPositionSource(60);
      const other = createManualPositionSource(60);
      const engine = createEngine([
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ]);
      await engine.init();
      await engine.start();
      const record = recordEvents(engine);
      engine.on('jumpEnd', () => engine.pause());

      await engine.switchTimeline('other', 12);

      expect(record.ended).toEqual([
        {jump: record.started[0], completed: true},
      ]);
      expect(other.activate).not.toHaveBeenCalled();
    });
  });

  test('given a connected EngineEventbusAdapter, when a switch settles, then the timeline change is broadcast and no jump event is', async () => {
    const main = createManualPositionSource(60);
    const other = createManualPositionSource(60);
    const eventbus = new Eventbus();
    const engine = createEngine(
      [
        {uri: 'main', source: main},
        {uri: 'other', source: other},
      ],
      [],
      eventbus
    );
    const adapter = new EngineEventbusAdapter(engine, eventbus);
    adapter.connect();
    const broadcast = vi.spyOn(eventbus, 'broadcast');
    await engine.init();
    const record = recordEvents(engine);

    await engine.switchTimeline('other');
    adapter.disconnect();

    expect(jumpEntries(record.log)).toHaveLength(2);
    const names = broadcast.mock.calls.map(call => String(call[0]));
    expect(names).toContain('timeline-current-timeline-change');
    expect(names.filter(name => /jump/i.test(name))).toEqual([]);
  });
});
