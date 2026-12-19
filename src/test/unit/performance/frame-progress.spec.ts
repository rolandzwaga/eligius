import {TimelineAction} from '@action/index.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {ILocaleManager} from '@locale/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createManualFrameScheduler} from '@test/fixtures/frame-scheduler-factory.ts';
import type {
  IFramePositionSource,
  IPositionSource,
  TSourceState,
} from '@timelineproviders/types.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EligiusEngine} from '@/eligius-engine.ts';
import type {IFrameInfo, ITimelineProviderInfo} from '@/types.ts';

/**
 * `frame.progress(name)` runs inside every frame handler, so its name index
 * must be built once per timeline, not per lookup or per frame. These specs
 * count index builds, not timings.
 */

const DURATION = 100;

/**
 * A clocked source whose frame position follows the frame time, so frames
 * move without position updates (and without action dispatch).
 */
function createClockedSource(): IPositionSource & IFramePositionSource {
  let state: TSourceState = 'inactive';
  let position = 0;
  const activated: Array<() => void> = [];
  return {
    get state() {
      return state;
    },
    loop: false,
    init: vi.fn().mockResolvedValue(undefined),
    destroy: vi.fn(),
    activate: vi.fn(async () => {
      state = 'active';
      activated.forEach(callback => callback());
    }),
    suspend: vi.fn(() => {
      state = 'suspended';
    }),
    deactivate: vi.fn(() => {
      state = 'inactive';
      position = 0;
    }),
    getPosition: () => position,
    getDuration: () => DURATION,
    getFramePosition: (time: number) => (time / 1000) % DURATION,
    onPosition: vi.fn(() => () => {}),
    onBoundaryReached: vi.fn(() => () => {}),
    onActivated: vi.fn(callback => {
      activated.push(callback);
      return () => {};
    }),
  };
}

function createActions(count: number) {
  const actions: TimelineAction[] = [];
  for (let i = 0; i < count; i++) {
    const start = (i / count) * DURATION;
    actions.push(
      new TimelineAction(
        // ten actions share each name
        `Action-${i % (count / 10)}`,
        [],
        [],
        {start, end: start + 1},
        new Eventbus(),
        createMockServices()
      )
    );
  }
  return actions;
}

function createEngine(
  frameScheduler: ReturnType<typeof createManualFrameScheduler>['scheduler']
) {
  const uris = ['a', 'b'];
  const byUri: Record<string, ITimelineProviderInfo> = {};
  uris.forEach(uri => {
    byUri[uri] = {positionSource: createClockedSource()};
  });
  const configuration: any = {
    containerSelector: '.frame-progress-root',
    layoutTemplate: '<div class="stage"></div>',
    initActions: [],
    timelines: uris.map(uri => ({
      type: 'animation',
      uri,
      duration: DURATION,
      selector: '.stage',
      loop: false,
      timelineActions: createActions(1000),
    })),
  };
  return new EligiusEngine(
    configuration,
    new Eventbus(),
    {animation: byUri.a} as any,
    {destroy: vi.fn()} as unknown as ILocaleManager,
    byUri,
    undefined,
    {frameScheduler}
  );
}

describe('frame progress index', () => {
  beforeEach(() => {
    $('<div class="frame-progress-root"/>').appendTo(document.body);
  });

  afterEach(() => {
    $('.frame-progress-root').remove();
  });

  test('given 1000 actions and 10000 frames, then the name index is built once per timeline', async () => {
    // given
    const manual = createManualFrameScheduler();
    const engine = createEngine(manual.scheduler);
    await engine.init();
    const lookups = vi.spyOn(engine as any, '_getTimelineActionsForUri');
    let sum = 0;
    let missing = 0;
    engine.onFrame((frame: IFrameInfo) => {
      for (const name of ['Action-0', 'Action-50', 'Action-99']) {
        const progress = frame.progress(name);
        if (progress === undefined) {
          missing++;
        } else {
          sum += progress;
        }
      }
    });
    await engine.start();

    // when
    lookups.mockClear();
    for (let i = 0; i < 10000; i++) {
      manual.flush(1000 + i * 16);
    }

    // then
    expect(lookups.mock.calls).toEqual([['a']]);

    // when (the other timeline)
    await engine.switchTimeline('b');
    lookups.mockClear();
    for (let i = 0; i < 10000; i++) {
      manual.flush(200000 + i * 16);
    }

    // then
    expect(lookups.mock.calls).toEqual([['b']]);
    expect(missing).toBe(0);
    expect(sum).toBeGreaterThan(0);

    await engine.destroy();
  });
});
