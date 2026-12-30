import type {TBoundary} from '@timelineproviders/types.ts';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  type Mock,
  type TestContext,
  test,
  vi,
} from 'vitest';

// Mock the animationInterval utility
vi.mock('@util/animation-interval.ts', () => ({
  animationInterval: vi.fn(),
}));

// Import after mock setup
import {RafPositionSource} from '@timelineproviders/position-sources/raf-position-source.ts';
import {animationInterval} from '@util/animation-interval.ts';

type RafPositionSourceTestContext = {
  source: RafPositionSource;
  positionCallback: Mock<(position: number) => void>;
  boundaryCallback: Mock<(boundary: TBoundary) => void>;
  activatedCallback: Mock<() => void>;
  mockAnimationInterval: ReturnType<typeof vi.fn>;
  capturedCallback: ((time: number) => void) | null;
  capturedSignal: AbortSignal | null;
} & TestContext;

describe('RafPositionSource', () => {
  beforeEach<RafPositionSourceTestContext>(context => {
    vi.useFakeTimers();

    context.capturedCallback = null;
    context.capturedSignal = null;

    // Capture the callback passed to animationInterval
    context.mockAnimationInterval = vi.mocked(animationInterval);
    context.mockAnimationInterval.mockImplementation(
      (ms: number, signal: AbortSignal, callback: (time: number) => void) => {
        context.capturedCallback = callback;
        context.capturedSignal = signal;
      }
    );

    context.source = new RafPositionSource({duration: 60}); // 60 seconds timeline
    context.positionCallback = vi.fn();
    context.boundaryCallback = vi.fn();
    context.activatedCallback = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  // ─────────────────────────────────────────────────────────────────────────
  // T007: State transitions tests
  // ─────────────────────────────────────────────────────────────────────────

  describe('state transitions (T007)', () => {
    describe('initial state', () => {
      test<RafPositionSourceTestContext>('should start in inactive state', ({
        source,
      }) => {
        expect(source.state).toBe('inactive');
      });

      test<RafPositionSourceTestContext>('should have position 0 initially', ({
        source,
      }) => {
        expect(source.getPosition()).toBe(0);
      });

      test<RafPositionSourceTestContext>('should return configured duration', ({
        source,
      }) => {
        expect(source.getDuration()).toBe(60);
      });
    });

    describe('activate()', () => {
      test<RafPositionSourceTestContext>('should transition to active state', async ({
        source,
      }) => {
        await source.init();
        await source.activate();
        expect(source.state).toBe('active');
      });

      test<RafPositionSourceTestContext>('should start animationInterval with the default 100ms tick (0.1s action precision)', async ({
        source,
        mockAnimationInterval,
      }) => {
        await source.init();
        await source.activate();
        expect(mockAnimationInterval).toHaveBeenCalledTimes(1);
        expect(mockAnimationInterval).toHaveBeenCalledWith(
          100, // default tick interval
          expect.any(AbortSignal),
          expect.any(Function)
        );
      });

      test<RafPositionSourceTestContext>('should emit position 0 immediately on activate', async ({
        source,
        positionCallback,
      }) => {
        source.onPosition(positionCallback);
        await source.init();
        await source.activate();
        expect(positionCallback).toHaveBeenCalledWith(0);
      });
    });

    describe('suspend()', () => {
      test<RafPositionSourceTestContext>('should transition to suspended state', async ({
        source,
      }) => {
        await source.init();
        await source.activate();
        source.suspend();
        expect(source.state).toBe('suspended');
      });

      test<RafPositionSourceTestContext>('should preserve position when suspended', async ({
        source,
        capturedCallback,
      }) => {
        await source.init();
        await source.activate();

        // Simulate ticks to advance position
        // Values are milliseconds since start: 1000ms = 1s, 2000ms = 2s, 3000ms = 3s
        capturedCallback?.(1000);
        capturedCallback?.(2000);
        capturedCallback?.(3000);

        const positionBeforeSuspend = source.getPosition();
        source.suspend();

        expect(source.getPosition()).toBe(positionBeforeSuspend);
      });

      test<RafPositionSourceTestContext>('should abort animationInterval signal on suspend', async context => {
        const {source} = context;
        await source.init();
        await source.activate();

        // Access capturedSignal AFTER activate() sets it
        expect(context.capturedSignal?.aborted).toBe(false);
        source.suspend();
        expect(context.capturedSignal?.aborted).toBe(true);
      });
    });

    describe('deactivate()', () => {
      test<RafPositionSourceTestContext>('should transition to inactive state', async ({
        source,
      }) => {
        await source.init();
        await source.activate();
        source.deactivate();
        expect(source.state).toBe('inactive');
      });

      test<RafPositionSourceTestContext>('should reset position to 0', async ({
        source,
        capturedCallback,
      }) => {
        await source.init();
        await source.activate();

        // Simulate ticks to advance position
        capturedCallback?.(1000);
        capturedCallback?.(2000);

        source.deactivate();
        expect(source.getPosition()).toBe(0);
      });

      test<RafPositionSourceTestContext>('should abort animationInterval signal on deactivate', async context => {
        const {source} = context;
        await source.init();
        await source.activate();

        // Access capturedSignal AFTER activate() sets it
        expect(context.capturedSignal?.aborted).toBe(false);
        source.deactivate();
        expect(context.capturedSignal?.aborted).toBe(true);
      });
    });

    describe('resume from suspended', () => {
      test<RafPositionSourceTestContext>('should resume from suspended position', async ({
        source,
        capturedCallback,
        mockAnimationInterval,
      }) => {
        await source.init();
        await source.activate();

        // Simulate ticks
        capturedCallback?.(1000);
        capturedCallback?.(2000);
        const positionBeforeSuspend = source.getPosition();

        source.suspend();
        mockAnimationInterval.mockClear();

        await source.activate();

        expect(source.getPosition()).toBe(positionBeforeSuspend);
        expect(source.state).toBe('active');
        expect(mockAnimationInterval).toHaveBeenCalledTimes(1);
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // T008: Position updates and onPosition callback tests
  // ─────────────────────────────────────────────────────────────────────────

  describe('position updates and onPosition callback (T008)', () => {
    test<RafPositionSourceTestContext>('should emit position updates on each tick', async context => {
      const {source, positionCallback} = context;
      source.onPosition(positionCallback);
      await source.init();
      await source.activate();

      // Initial position 0 emitted on activate
      expect(positionCallback).toHaveBeenCalledWith(0);

      // Simulate ticks (access capturedCallback AFTER activate() sets it)
      context.capturedCallback?.(1000);
      expect(positionCallback).toHaveBeenCalledWith(1);

      context.capturedCallback?.(2000);
      expect(positionCallback).toHaveBeenCalledWith(2);

      context.capturedCallback?.(3000);
      expect(positionCallback).toHaveBeenCalledWith(3);
    });

    test<RafPositionSourceTestContext>('should increment position by 1 per second', async context => {
      const {source} = context;
      await source.init();
      await source.activate();

      expect(source.getPosition()).toBe(0);

      // Access capturedCallback AFTER activate() sets it
      context.capturedCallback?.(1000);
      expect(source.getPosition()).toBe(1);

      context.capturedCallback?.(2000);
      expect(source.getPosition()).toBe(2);

      context.capturedCallback?.(3000);
      expect(source.getPosition()).toBe(3);
    });

    test<RafPositionSourceTestContext>('should support multiple position callbacks', async context => {
      const {source} = context;
      const callback1 = vi.fn();
      const callback2 = vi.fn();

      source.onPosition(callback1);
      source.onPosition(callback2);

      await source.init();
      await source.activate();

      // Access capturedCallback AFTER activate() sets it
      context.capturedCallback?.(1000);

      expect(callback1).toHaveBeenCalledWith(1);
      expect(callback2).toHaveBeenCalledWith(1);
    });

    test<RafPositionSourceTestContext>('should not emit position updates when suspended', async ({
      source,
      positionCallback,
      capturedCallback,
    }) => {
      source.onPosition(positionCallback);
      await source.init();
      await source.activate();

      positionCallback.mockClear?.();
      source.suspend();

      // If the callback were still running (it won't be due to abort), it shouldn't emit
      capturedCallback?.(4000);

      expect(positionCallback).not.toHaveBeenCalled();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // T009: Boundary events and looping tests
  // ─────────────────────────────────────────────────────────────────────────

  describe('boundary events and looping (T009)', () => {
    test<RafPositionSourceTestContext>('should emit end boundary when reaching duration', async ({
      boundaryCallback,
    }) => {
      const shortSource = new RafPositionSource({duration: 3});
      shortSource.onBoundaryReached(boundaryCallback);

      await shortSource.init();
      await shortSource.activate();

      // Get the captured callback for this source
      const shortCallback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      // Tick to duration
      shortCallback?.(1000); // position 1
      shortCallback?.(2000); // position 2
      shortCallback?.(3000); // position 3 (= duration)

      expect(boundaryCallback).toHaveBeenCalledWith('end');
    });

    test<RafPositionSourceTestContext>('should deactivate after end boundary when loop is false', async ({
      boundaryCallback,
    }) => {
      const shortSource = new RafPositionSource({duration: 3});
      shortSource.loop = false;
      shortSource.onBoundaryReached(boundaryCallback);

      await shortSource.init();
      await shortSource.activate();

      const shortCallback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      // Tick to duration
      shortCallback?.(1000);
      shortCallback?.(2000);
      shortCallback?.(3000);

      expect(shortSource.state).toBe('inactive');
    });

    test<RafPositionSourceTestContext>('should reset position and continue when loop is true', async ({
      boundaryCallback,
    }) => {
      const shortSource = new RafPositionSource({duration: 3});
      shortSource.loop = true;
      shortSource.onBoundaryReached(boundaryCallback);

      await shortSource.init();
      await shortSource.activate();

      const shortCallback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      // Tick to duration
      shortCallback?.(1000); // position 1
      shortCallback?.(2000); // position 2
      shortCallback?.(3000); // position 3, emit end, reset to 0

      expect(boundaryCallback).toHaveBeenCalledWith('end');
      expect(shortSource.getPosition()).toBe(0);
      expect(shortSource.state).toBe('active');
    });

    test<RafPositionSourceTestContext>('should continue ticking after loop reset', async ({
      positionCallback,
    }) => {
      const shortSource = new RafPositionSource({duration: 3});
      shortSource.loop = true;
      shortSource.onPosition(positionCallback);

      await shortSource.init();
      await shortSource.activate();

      const shortCallback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      positionCallback.mockClear?.();

      // Tick to duration and beyond
      shortCallback?.(1000); // position 1
      shortCallback?.(2000); // position 2
      shortCallback?.(3000); // position 3 -> loop -> position 0

      expect(positionCallback).toHaveBeenLastCalledWith(0);

      shortCallback?.(4000); // position 1 again
      expect(shortSource.getPosition()).toBe(1);
    });

    test<RafPositionSourceTestContext>('should emit start boundary on loop reset', async ({
      boundaryCallback,
    }) => {
      const shortSource = new RafPositionSource({duration: 3});
      shortSource.loop = true;
      shortSource.onBoundaryReached(boundaryCallback);

      await shortSource.init();
      await shortSource.activate();

      const shortCallback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      shortCallback?.(1000);
      shortCallback?.(2000);
      shortCallback?.(3000);

      // Should have emitted both 'end' and 'start' (in that order)
      expect(boundaryCallback).toHaveBeenCalledWith('end');
      // Check if 'start' was also called after 'end'
      const calls = boundaryCallback.mock?.calls || [];
      const endIndex = calls.findIndex((c: [TBoundary]) => c[0] === 'end');
      const startIndex = calls.findIndex((c: [TBoundary]) => c[0] === 'start');

      expect(startIndex).toBeGreaterThan(endIndex);
    });
  });

  describe('what a callback does at the end', () => {
    async function playToEnd(
      loop: boolean,
      atEnd: (source: RafPositionSource) => void
    ) {
      const source = new RafPositionSource({duration: 3});
      source.loop = loop;
      const boundaries: TBoundary[] = [];
      source.onBoundaryReached(boundary => {
        boundaries.push(boundary);
        if (boundary === 'end') {
          atEnd(source);
        }
      });
      await source.init();
      await source.activate();
      vi.mocked(animationInterval).mock.calls.at(-1)?.[2](3000);
      const tick = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];
      return {source, boundaries, tick};
    }

    test.each([true, false])(
      'given loop %s and a seek, then it plays on from there',
      async loop => {
        const {source, boundaries, tick} = await playToEnd(loop, active => {
          void active.seek(1);
        });

        expect(source.state).toBe('active');
        expect(source.getPosition()).toBe(1);
        expect(boundaries).toEqual(['end']);
        tick?.(500);
        expect(source.getPosition()).toBe(1.5);
      }
    );

    test('given loop and a pause, then it stays paused at the end', async () => {
      const {source, boundaries} = await playToEnd(true, active =>
        active.suspend()
      );

      expect(source.state).toBe('suspended');
      expect(source.getPosition()).toBe(3);
      expect(boundaries).toEqual(['end']);
    });

    test('given loop and a pause with a resume, then the new clock starts the next round at 0', async () => {
      const {source, tick} = await playToEnd(true, active => {
        active.suspend();
        void active.activate();
      });

      expect(source.getPosition()).toBe(0);
      tick?.(500);
      expect(source.getPosition()).toBe(0.5);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // T010: Seek functionality tests
  // ─────────────────────────────────────────────────────────────────────────

  describe('seek functionality (T010)', () => {
    test<RafPositionSourceTestContext>('should implement ISeekable interface', ({
      source,
    }) => {
      expect(typeof source.seek).toBe('function');
    });

    test<RafPositionSourceTestContext>('should seek to specified position', async ({
      source,
    }) => {
      await source.init();
      await source.activate();

      const result = await source.seek(30);

      expect(result).toBe(30);
      expect(source.getPosition()).toBe(30);
    });

    test<RafPositionSourceTestContext>('should clamp seek to 0 when negative', async ({
      source,
    }) => {
      await source.init();
      await source.activate();

      const result = await source.seek(-10);

      expect(result).toBe(0);
      expect(source.getPosition()).toBe(0);
    });

    test<RafPositionSourceTestContext>('should clamp seek to duration when exceeding', async ({
      source,
    }) => {
      await source.init();
      await source.activate();

      const result = await source.seek(100);

      expect(result).toBe(60); // duration is 60
      expect(source.getPosition()).toBe(60);
    });

    test<RafPositionSourceTestContext>('should emit position callback after seek', async ({
      source,
      positionCallback,
    }) => {
      source.onPosition(positionCallback);
      await source.init();
      await source.activate();

      positionCallback.mockClear?.();

      await source.seek(25);

      expect(positionCallback).toHaveBeenCalledWith(25);
    });

    test<RafPositionSourceTestContext>('should work when inactive', async ({
      source,
    }) => {
      await source.init();

      const result = await source.seek(15);

      expect(result).toBe(15);
      expect(source.getPosition()).toBe(15);
    });

    test<RafPositionSourceTestContext>('should work when suspended', async ({
      source,
      capturedCallback,
    }) => {
      await source.init();
      await source.activate();

      capturedCallback?.(1000);
      source.suspend();

      const result = await source.seek(40);

      expect(result).toBe(40);
      expect(source.getPosition()).toBe(40);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Additional tests
  // ─────────────────────────────────────────────────────────────────────────

  describe('configuration', () => {
    test('should accept tick interval in configuration', async () => {
      const source = new RafPositionSource({duration: 60, tickInterval: 500});
      await source.init();
      await source.activate();

      expect(animationInterval).toHaveBeenCalledWith(
        500,
        expect.any(AbortSignal),
        expect.any(Function)
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Fractional position support tests
  // ─────────────────────────────────────────────────────────────────────────

  describe('fractional position support', () => {
    test('should emit fractional positions when tickInterval is 100ms (0.1s precision)', async () => {
      const source = new RafPositionSource({duration: 60, tickInterval: 100});
      const positionCallback = vi.fn();
      source.onPosition(positionCallback);

      await source.init();
      await source.activate();

      const callback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      // Simulate ticks at 100ms intervals
      callback?.(100); // 0.1s
      expect(positionCallback).toHaveBeenCalledWith(0.1);

      callback?.(200); // 0.2s
      expect(positionCallback).toHaveBeenCalledWith(0.2);

      // Rounded to the nearest tick, the same way animationInterval aligns
      // its schedule, so position and scheduler always agree on the tick
      callback?.(350);
      expect(positionCallback).toHaveBeenCalledWith(0.4);
    });

    test('should emit position 1.5 after 1500ms with 100ms tickInterval', async () => {
      const source = new RafPositionSource({duration: 60, tickInterval: 100});
      const positionCallback = vi.fn();
      source.onPosition(positionCallback);

      await source.init();
      await source.activate();

      const callback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      callback?.(1500); // 1.5s
      expect(positionCallback).toHaveBeenCalledWith(1.5);
    });

    test('should emit position 5.7 after 5700ms with 100ms tickInterval', async () => {
      const source = new RafPositionSource({duration: 60, tickInterval: 100});
      const positionCallback = vi.fn();
      source.onPosition(positionCallback);

      await source.init();
      await source.activate();

      const callback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      callback?.(5700);
      expect(positionCallback).toHaveBeenCalledWith(5.7);
    });

    test('should support seek to fractional positions', async () => {
      const source = new RafPositionSource({duration: 60, tickInterval: 100});

      await source.init();
      await source.activate();

      const result = await source.seek(25.3);

      expect(result).toBe(25.3);
      expect(source.getPosition()).toBe(25.3);
    });

    test('should emit fractional position callback after seek', async () => {
      const source = new RafPositionSource({duration: 60, tickInterval: 100});
      const positionCallback = vi.fn();
      source.onPosition(positionCallback);

      await source.init();
      await source.activate();
      positionCallback.mockClear();

      await source.seek(12.7);

      expect(positionCallback).toHaveBeenCalledWith(12.7);
    });

    test('should handle fractional duration boundary', async () => {
      const source = new RafPositionSource({duration: 3.5, tickInterval: 100});
      const boundaryCallback = vi.fn();
      source.onBoundaryReached(boundaryCallback);

      await source.init();
      await source.activate();

      const callback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      // Tick to duration
      callback?.(3400); // 3.4s
      expect(boundaryCallback).not.toHaveBeenCalled();

      callback?.(3500); // 3.5s = duration
      expect(boundaryCallback).toHaveBeenCalledWith('end');
    });

    test('should clamp fractional seek to duration', async () => {
      const source = new RafPositionSource({duration: 10.5, tickInterval: 100});

      await source.init();
      await source.activate();

      const result = await source.seek(15.7);

      expect(result).toBe(10.5);
      expect(source.getPosition()).toBe(10.5);
    });

    test('should loop correctly with fractional positions', async () => {
      const source = new RafPositionSource({duration: 2.5, tickInterval: 100});
      source.loop = true;
      const boundaryCallback = vi.fn();
      const positionCallback = vi.fn();
      source.onBoundaryReached(boundaryCallback);
      source.onPosition(positionCallback);

      await source.init();
      await source.activate();

      const callback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      // Tick to duration
      callback?.(2500); // 2.5s = duration

      expect(boundaryCallback).toHaveBeenCalledWith('end');
      expect(boundaryCallback).toHaveBeenCalledWith('start');
      expect(source.getPosition()).toBe(0);
      expect(source.state).toBe('active');
    });

    test('should preserve fractional position across suspend/resume', async () => {
      const source = new RafPositionSource({duration: 60, tickInterval: 100});

      await source.init();
      await source.activate();

      const callback = vi.mocked(animationInterval).mock.calls.at(-1)?.[2];

      callback?.(1300); // 1.3s
      expect(source.getPosition()).toBe(1.3);

      source.suspend();
      expect(source.getPosition()).toBe(1.3);

      await source.activate();
      expect(source.getPosition()).toBe(1.3);
    });
  });

  describe('lifecycle', () => {
    test<RafPositionSourceTestContext>('destroy() should abort animation interval', async context => {
      const {source} = context;
      await source.init();
      await source.activate();

      // Access capturedSignal AFTER activate() sets it
      expect(context.capturedSignal?.aborted).toBe(false);
      source.destroy();
      expect(context.capturedSignal?.aborted).toBe(true);
    });

    test<RafPositionSourceTestContext>('destroy() should transition to inactive state', async ({
      source,
    }) => {
      await source.init();
      await source.activate();

      source.destroy();
      expect(source.state).toBe('inactive');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // onActivated callback tests
  // ─────────────────────────────────────────────────────────────────────────

  describe('onActivated callback', () => {
    test<RafPositionSourceTestContext>('should emit activated callback when transitioning to active state', async ({
      source,
      activatedCallback,
    }) => {
      source.onActivated(activatedCallback);
      await source.init();
      await source.activate();

      expect(activatedCallback).toHaveBeenCalledTimes(1);
    });

    test<RafPositionSourceTestContext>('should not emit activated callback when already active', async ({
      source,
      activatedCallback,
    }) => {
      source.onActivated(activatedCallback);
      await source.init();
      await source.activate();
      activatedCallback.mockClear();

      // Try to activate again
      await source.activate();

      expect(activatedCallback).not.toHaveBeenCalled();
    });

    test<RafPositionSourceTestContext>('should emit activated callback on each resume from suspended', async ({
      source,
      activatedCallback,
    }) => {
      source.onActivated(activatedCallback);
      await source.init();

      await source.activate();
      expect(activatedCallback).toHaveBeenCalledTimes(1);

      source.suspend();
      await source.activate();
      expect(activatedCallback).toHaveBeenCalledTimes(2);

      source.suspend();
      await source.activate();
      expect(activatedCallback).toHaveBeenCalledTimes(3);
    });

    test<RafPositionSourceTestContext>('should emit activated callback on resume from inactive', async ({
      source,
      activatedCallback,
    }) => {
      source.onActivated(activatedCallback);
      await source.init();

      await source.activate();
      expect(activatedCallback).toHaveBeenCalledTimes(1);

      source.deactivate();
      await source.activate();
      expect(activatedCallback).toHaveBeenCalledTimes(2);
    });

    test<RafPositionSourceTestContext>('should support multiple activated callbacks', async ({
      source,
    }) => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();

      source.onActivated(callback1);
      source.onActivated(callback2);

      await source.init();
      await source.activate();

      expect(callback1).toHaveBeenCalledTimes(1);
      expect(callback2).toHaveBeenCalledTimes(1);
    });

    test<RafPositionSourceTestContext>('should emit activated after startTicking is called', async ({
      source,
      mockAnimationInterval,
    }) => {
      let activatedEmitted = false;
      let tickingStarted = false;

      mockAnimationInterval.mockImplementation(() => {
        // Record that ticking was started before checking activated
        tickingStarted = true;
      });

      source.onActivated(() => {
        activatedEmitted = true;
        // At this point, ticking should already have started
        expect(tickingStarted).toBe(true);
      });

      await source.init();
      await source.activate();

      expect(activatedEmitted).toBe(true);
    });
  });
});

/**
 * Clock anchoring. animationInterval reports elapsed milliseconds since the
 * current ticking session started. The source must add that to the position
 * it had when the session started, so resume and seek do not jump.
 */
describe('RafPositionSource clock anchoring', () => {
  let source: RafPositionSource;
  let positions: number[];
  let boundaries: TBoundary[];
  let ticks: Array<(time: number) => void>;

  const latestTick = () => ticks[ticks.length - 1];

  beforeEach(() => {
    ticks = [];
    vi.mocked(animationInterval).mockImplementation(
      (_ms: number, _signal: AbortSignal, callback: (time: number) => void) => {
        ticks.push(callback);
        return undefined;
      }
    );
    source = new RafPositionSource({duration: 60});
    positions = [];
    boundaries = [];
    source.onPosition(p => positions.push(p));
    source.onBoundaryReached(b => boundaries.push(b));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('given source suspended at 2s, when resumed and 1000ms elapse in the new session, then position is 3', async () => {
    await source.init();
    await source.activate();
    latestTick()(1000);
    latestTick()(2000);
    source.suspend();

    await source.activate();
    latestTick()(1000);

    expect(source.getPosition()).toBe(3);
    expect(positions.at(-1)).toBe(3);
  });

  test('given active source at 2s, when seeking to 30 and 1000ms elapse, then position is 31', async () => {
    await source.init();
    await source.activate();
    latestTick()(1000);
    latestTick()(2000);

    await source.seek(30);
    latestTick()(1000);

    expect(source.getPosition()).toBe(31);
  });

  test('given suspended source, when seeking to 10 then resuming and 1000ms elapse, then position is 11', async () => {
    await source.init();
    await source.activate();
    latestTick()(1000);
    source.suspend();

    await source.seek(10);
    await source.activate();
    latestTick()(1000);

    expect(source.getPosition()).toBe(11);
  });

  test('given looping source, when the end is passed and 1000ms more elapse, then position restarts from 0', async () => {
    source.loop = true;
    await source.init();
    await source.activate();

    latestTick()(60_000);
    latestTick()(61_000);

    expect(boundaries).toEqual(['end', 'start']);
    expect(source.getPosition()).toBe(1);
  });

  test('given a 3s looping source, when a tick at 3000ms elapsed arrives, then position 3 is emitted before the end boundary', async () => {
    const events: string[] = [];
    const shortSource = new RafPositionSource({duration: 3});
    shortSource.loop = true;
    shortSource.onPosition(p => events.push(`position:${p}`));
    shortSource.onBoundaryReached(b => events.push(`boundary:${b}`));
    await shortSource.init();
    await shortSource.activate();
    events.length = 0;

    latestTick()(3000);

    expect(events).toEqual([
      'position:3',
      'boundary:end',
      'position:0',
      'boundary:start',
    ]);
  });

  test('given a 3s non-looping source, when a tick at 3000ms elapsed arrives, then position 3 is emitted before the end boundary', async () => {
    const events: string[] = [];
    const shortSource = new RafPositionSource({duration: 3});
    shortSource.onPosition(p => events.push(`position:${p}`));
    shortSource.onBoundaryReached(b => events.push(`boundary:${b}`));
    await shortSource.init();
    await shortSource.activate();
    events.length = 0;

    latestTick()(3000);

    expect(events).toEqual(['position:3', 'boundary:end']);
    expect(shortSource.state).toBe('inactive');
  });

  test('given source reactivated after deactivate, when 1000ms elapse, then position is 1', async () => {
    await source.init();
    await source.activate();
    latestTick()(5000);
    source.deactivate();

    await source.activate();
    latestTick()(1000);

    expect(source.getPosition()).toBe(1);
  });
});

/**
 * animationInterval aligns its schedule with Math.round, because a rAF
 * timestamp can land a little before the boundary it was scheduled for. The
 * source has to quantise elapsed time the same way, and a loop wrap has to
 * stay on the scheduler's tick grid, or ticks are skipped or repeated.
 */
describe('RafPositionSource tick quantisation', () => {
  let ticks: Array<(time: number) => void>;
  const latestTick = () => ticks[ticks.length - 1];

  beforeEach(() => {
    ticks = [];
    vi.mocked(animationInterval).mockImplementation(
      (_ms: number, _signal: AbortSignal, callback: (time: number) => void) => {
        ticks.push(callback);
        return undefined;
      }
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('given RafPositionSource with tickInterval 1000, when animationInterval reports elapsed 999.6 (rAF frame slightly before the 1 s boundary), then onPosition is called with 1', async () => {
    const source = new RafPositionSource({duration: 60, tickInterval: 1000});
    const positions: number[] = [];
    source.onPosition(p => positions.push(p));
    await source.init();
    await source.activate();

    latestTick()(999.6);
    latestTick()(1999.7);

    expect(positions).toEqual([0, 1, 2]);
  });

  test('given tickInterval 100, when a frame reports 99.5ms elapsed, then position 0.1 is emitted', async () => {
    const source = new RafPositionSource({duration: 60, tickInterval: 100});
    const positions: number[] = [];
    source.onPosition(p => positions.push(p));
    await source.init();
    await source.activate();

    latestTick()(99.5);

    expect(positions).toEqual([0, 0.1]);
  });

  test('given a 5s source, when a frame arrives just before the 5s boundary, then the end boundary is reached on that frame', async () => {
    const source = new RafPositionSource({duration: 5, tickInterval: 1000});
    const boundaries: TBoundary[] = [];
    source.onBoundaryReached(b => boundaries.push(b));
    await source.init();
    await source.activate();

    latestTick()(4999.6);

    expect(boundaries).toEqual(['end']);
    expect(source.state).toBe('inactive');
  });

  test('given a 60s looping RafPositionSource that wrapped on a jittered tick at 60_012ms, when the next tick arrives at 61_004ms, then position 1 is emitted', async () => {
    const source = new RafPositionSource({duration: 60, tickInterval: 1000});
    source.loop = true;
    const positions: number[] = [];
    const boundaries: TBoundary[] = [];
    source.onPosition(p => positions.push(p));
    source.onBoundaryReached(b => boundaries.push(b));
    await source.init();
    await source.activate();

    latestTick()(60_012);
    positions.length = 0;
    latestTick()(61_004);
    expect(positions).toEqual([1]);

    latestTick()(119_995);
    expect(boundaries).toEqual(['end', 'start', 'end', 'start']);
  });
});

/**
 * End-to-end clock behaviour with the real animationInterval, fake timers and
 * a requestAnimationFrame stub whose frame timestamps arrive a few
 * milliseconds early or late.
 */
describe('RafPositionSource with the real animationInterval and jittered frames', () => {
  // Frame timestamp offsets (ms) relative to the moment the frame was
  // requested. Negative values model a frame whose begin time precedes the
  // timer task that requested it.
  const JITTER = [-0.4, 3, -2.5, 6, -1, 0, 11, -0.3, 4, -4, 0.6, -3.2];

  beforeEach(async () => {
    vi.useFakeTimers({now: 0});
    const actual = await vi.importActual<
      typeof import('@util/animation-interval.ts')
    >('@util/animation-interval.ts');
    vi.mocked(animationInterval).mockImplementation(actual.animationInterval);
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());

    let frame = 0;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        const offset = JITTER[frame % JITTER.length];
        frame++;
        const timestamp = performance.now() + offset;
        return setTimeout(
          () => callback(timestamp),
          Math.max(0, offset)
        ) as unknown as number;
      })
    );
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn((id: number) => clearTimeout(id))
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  test('given tickInterval 1000, when 20 seconds of jittered frames elapse, then every whole second is reported exactly once', async () => {
    const source = new RafPositionSource({duration: 60, tickInterval: 1000});
    const positions: number[] = [];
    source.onPosition(p => positions.push(p));
    await source.init();
    await source.activate();

    vi.advanceTimersByTime(20_050);

    expect(positions).toEqual(Array.from({length: 21}, (_, i) => i));
    source.destroy();
  });

  test('given tickInterval 100, when 5 seconds of jittered frames elapse, then every 0.1s position is reported exactly once', async () => {
    const source = new RafPositionSource({duration: 60, tickInterval: 100});
    const positions: number[] = [];
    source.onPosition(p => positions.push(p));
    await source.init();
    await source.activate();

    vi.advanceTimersByTime(5_030);

    expect(positions).toEqual(
      Array.from({length: 51}, (_, i) => (i * 100) / 1000)
    );
    source.destroy();
  });

  test('given a 3s looping source, when four iterations of jittered frames elapse, then each iteration reports 1, 2, 3 once and wraps on the tick grid', async () => {
    const source = new RafPositionSource({duration: 3, tickInterval: 1000});
    source.loop = true;
    const events: string[] = [];
    source.onPosition(p => events.push(`${p}`));
    source.onBoundaryReached(b => events.push(b));
    await source.init();
    await source.activate();
    events.length = 0;

    vi.advanceTimersByTime(12_050);

    const iteration = ['1', '2', '3', 'end', '0', 'start'];
    expect(events).toEqual([
      ...iteration,
      ...iteration,
      ...iteration,
      ...iteration,
    ]);
    source.destroy();
  });

  test('given an active RafPositionSource driven by the real animationInterval with an onPosition callback that throws at the first tick, when further animation frames elapse, then getPosition() keeps advancing and the other registered position callbacks keep receiving updates', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const source = new RafPositionSource({duration: 60, tickInterval: 1000});
    const later: number[] = [];
    source.onPosition(p => {
      if (p === 1) {
        throw new Error('consumer failure');
      }
    });
    source.onPosition(p => later.push(p));
    await source.init();
    await source.activate();

    vi.advanceTimersByTime(3_050);

    expect(source.getPosition()).toBe(3);
    expect(later).toEqual([0, 1, 2, 3]);
    expect(source.state).toBe('active');
    source.destroy();
  });

  test('given a source paused inside the first emit of its activation, when it is resumed, then positions only move forward and no timers remain after destroy', async () => {
    const source = new RafPositionSource({duration: 60, tickInterval: 100});
    let pauseOnEmit = true;
    source.onPosition(() => {
      if (pauseOnEmit) {
        pauseOnEmit = false;
        source.suspend();
      }
    });
    await source.init();
    await source.activate();
    expect(source.state).toBe('suspended');
    expect(vi.getTimerCount()).toBe(0);
    const positions: number[] = [];
    source.onPosition(p => positions.push(p));

    vi.advanceTimersByTime(300);
    await source.activate();
    vi.advanceTimersByTime(1_030);

    for (let i = 1; i < positions.length; i++) {
      expect(positions[i]).toBeGreaterThanOrEqual(positions[i - 1]);
    }
    expect(positions.at(-1)).toBe(1);
    source.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('given an active source, when it is destroyed, then no timers remain', async () => {
    const source = new RafPositionSource({duration: 60, tickInterval: 1000});
    await source.init();
    await source.activate();
    vi.advanceTimersByTime(1_500);

    source.destroy();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('RafPositionSource duration that is not a multiple of the tick interval', () => {
  let ticks: Array<(time: number) => void>;
  const latestTick = () => ticks[ticks.length - 1];

  beforeEach(() => {
    ticks = [];
    vi.mocked(animationInterval).mockImplementation(
      (_ms: number, _signal: AbortSignal, callback: (time: number) => void) => {
        ticks.push(callback);
        return undefined;
      }
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('given a 2.5s source with tickInterval 1000, when ticks arrive at 1000, 2000 and 3000ms, then 2.5 is reported on the 3000ms tick before the end boundary and the source deactivates', async () => {
    const source = new RafPositionSource({duration: 2.5, tickInterval: 1000});
    const events: string[] = [];
    source.onPosition(p => events.push(`${p}`));
    source.onBoundaryReached(b => events.push(b));
    await source.init();
    await source.activate();

    latestTick()(1000);
    latestTick()(2000);
    expect(events).toEqual(['0', '1', '2']);
    expect(source.state).toBe('active');

    latestTick()(3000);

    expect(events).toEqual(['0', '1', '2', '2.5', 'end']);
    expect(source.state).toBe('inactive');
  });

  test('given a looping 2.5s source with tickInterval 1000, when it wraps on the 3000ms tick, then the next iteration is anchored to that tick', async () => {
    const source = new RafPositionSource({duration: 2.5, tickInterval: 1000});
    source.loop = true;
    const events: string[] = [];
    source.onPosition(p => events.push(`${p}`));
    source.onBoundaryReached(b => events.push(b));
    await source.init();
    await source.activate();

    latestTick()(1000);
    latestTick()(2000);
    latestTick()(3000);
    latestTick()(4000);
    latestTick()(5000);

    expect(events).toEqual([
      '0',
      '1',
      '2',
      '2.5',
      'end',
      '0',
      'start',
      '1',
      '2',
    ]);
    expect(source.state).toBe('active');
  });
});

describe('RafPositionSource seek after destroy', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  test('given a destroyed source, when seek(30) is awaited, then it resolves with position 0 and starts no ticking session', async () => {
    vi.mocked(animationInterval).mockImplementation(() => undefined);
    const source = new RafPositionSource({duration: 60});
    await source.init();
    await source.activate();
    vi.mocked(animationInterval).mockClear();
    source.destroy();

    const result = await source.seek(30);

    expect(result).toBe(0);
    expect(source.getPosition()).toBe(0);
    expect(source.state).toBe('inactive');
    expect(animationInterval).not.toHaveBeenCalled();
  });
});

/**
 * Continuous frame position. Between ticks the frame clock reads
 * getFramePosition(frameTime), which extrapolates from the session anchor
 * (the start timestamp animationInterval returns) instead of the 100 ms tick
 * grid. Ticks, dispatch and getPosition() are unchanged.
 */
describe('RafPositionSource frame position', () => {
  const T0 = 10_000;
  let source: RafPositionSource;
  let ticks: Array<(time: number) => void>;
  let anchors: number[];

  const latestTick = () => ticks[ticks.length - 1];

  beforeEach(() => {
    ticks = [];
    anchors = [T0];
    vi.mocked(animationInterval).mockImplementation(
      (_ms: number, _signal: AbortSignal, callback: (time: number) => void) => {
        ticks.push(callback);
        return anchors.shift();
      }
    );
    source = new RafPositionSource({duration: 60});
  });

  afterEach(() => {
    source.destroy();
    vi.clearAllMocks();
  });

  test('given an active source anchored at t0 with ticks up to 1.0 s, when getFramePosition(t0 + 1050), then it returns 1.05', async () => {
    await source.init();
    await source.activate();
    for (let elapsed = 100; elapsed <= 1000; elapsed += 100) {
      latestTick()(elapsed);
    }

    expect(source.getFramePosition(T0 + 1050)).toBeCloseTo(1.05, 10);
    expect(source.getPosition()).toBe(1);
  });

  test('given the last reported tick is 1.0 and the next tick is late, when getFramePosition(t0 + 1130), then it returns 1.13', async () => {
    await source.init();
    await source.activate();
    latestTick()(1000);

    expect(source.getFramePosition(T0 + 1130)).toBeCloseTo(1.13, 10);
  });

  test('given the last reported tick is 1.0, when getFramePosition is read for a time before that tick, then it returns the reported position', async () => {
    await source.init();
    await source.activate();
    latestTick()(1000);

    expect(source.getFramePosition(T0 + 900)).toBe(1);
  });

  test('given duration 60, when getFramePosition is read past 60 s, then it returns 60', async () => {
    await source.init();
    await source.activate();
    latestTick()(59_900);

    expect(source.getFramePosition(T0 + 61_000)).toBe(60);
  });

  test('given a looping source that wrapped at 60, when getFramePosition is read 50 ms after the wrap grid point, then it returns 0.05', async () => {
    source.loop = true;
    await source.init();
    await source.activate();
    latestTick()(60_000);

    expect(source.getPosition()).toBe(0);
    expect(source.getFramePosition(T0 + 60_050)).toBeCloseTo(0.05, 10);
  });

  test('given an active source, when seek(30) and getFramePosition(newAnchor + 20), then it returns 30.02', async () => {
    const newAnchor = 25_000;
    anchors.push(newAnchor);
    await source.init();
    await source.activate();
    latestTick()(2000);

    await source.seek(30);

    expect(source.getFramePosition(newAnchor + 20)).toBeCloseTo(30.02, 10);
  });

  test('given a suspended source, when getFramePosition is read, then it equals getPosition()', async () => {
    await source.init();
    await source.activate();
    latestTick()(2000);
    source.suspend();

    expect(source.getFramePosition(T0 + 5000)).toBe(source.getPosition());
  });

  test('given an inactive source, when getFramePosition is read, then it equals getPosition()', async () => {
    await source.init();

    expect(source.getFramePosition(T0 + 5000)).toBe(source.getPosition());
  });

  test('given animationInterval returns undefined, when the session starts, then the anchor is performance.now()', async () => {
    anchors.length = 0;
    vi.spyOn(performance, 'now').mockReturnValue(7000);
    await source.init();
    await source.activate();

    expect(source.getFramePosition(7250)).toBeCloseTo(0.25, 10);
  });
});

/**
 * Exact pause. suspend() latches the session clock position at
 * performance.now(), rounded to whole milliseconds and kept below the
 * duration, so engine.position after pause() is the paused time instead of
 * the last 100 ms tick. The latch is not emitted. deactivate() and destroy()
 * do not latch.
 */
describe('RafPositionSource exact pause', () => {
  const T0 = 10_000;
  let ticks: Array<(time: number) => void>;
  let anchors: number[];
  let now: number;

  const latestTick = () => ticks[ticks.length - 1];

  const createSource = (duration = 60) => {
    const source = new RafPositionSource({duration});
    const positions: number[] = [];
    source.onPosition(p => positions.push(p));
    return {source, positions};
  };

  beforeEach(() => {
    ticks = [];
    anchors = [T0];
    now = T0;
    vi.mocked(animationInterval).mockImplementation(
      (_ms: number, _signal: AbortSignal, callback: (time: number) => void) => {
        ticks.push(callback);
        return anchors.shift();
      }
    );
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('given an active source whose last tick was 2.0 and performance.now 40 ms later, when suspend(), then getPosition() is 2.04 and no position callback fires', async () => {
    const {source, positions} = createSource();
    await source.init();
    await source.activate();
    latestTick()(2000);
    const emitted = positions.length;
    now = T0 + 2040;

    source.suspend();

    expect(source.getPosition()).toBe(2.04);
    expect(positions.length).toBe(emitted);
  });

  test('given a source latched at 2.04, when activated again and 1000 ms elapse, then the reported position is 3.04', async () => {
    const {source, positions} = createSource();
    await source.init();
    await source.activate();
    latestTick()(2000);
    now = T0 + 2040;
    source.suspend();
    anchors.push(20_000);

    await source.activate();
    expect(positions.at(-1)).toBe(2.04);
    latestTick()(1000);

    expect(source.getPosition()).toBe(3.04);
    expect(positions.at(-1)).toBe(3.04);
  });

  test('given an active source, when deactivate(), then getPosition() is 0 and no position callback fires', async () => {
    const {source, positions} = createSource();
    await source.init();
    await source.activate();
    latestTick()(2000);
    const emitted = positions.length;
    now = T0 + 2040;

    source.deactivate();

    expect(source.getPosition()).toBe(0);
    expect(positions.length).toBe(emitted);
  });

  test('given an active source, when destroy(), then no position callback fires', async () => {
    const {source, positions} = createSource();
    await source.init();
    await source.activate();
    latestTick()(2000);
    const emitted = positions.length;
    now = T0 + 2040;

    source.destroy();

    expect(positions.length).toBe(emitted);
  });

  test('given no wall time passes between the last tick and suspend, when suspend(), then the position equals the last tick', async () => {
    const {source} = createSource();
    await source.init();
    await source.activate();
    latestTick()(2000);
    now = T0 + 2000;

    source.suspend();

    expect(source.getPosition()).toBe(2);
  });

  test('given duration 10 and a continuous position of 10.05, when suspend(), then getPosition() is 9.999', async () => {
    const {source} = createSource(10);
    await source.init();
    await source.activate();
    latestTick()(9900);
    now = T0 + 10_050;

    source.suspend();

    expect(source.getPosition()).toBe(9.999);
  });

  test('given an active source seeked to a sub-millisecond position, when suspend() with no wall time elapsed, then the position does not move backward', async () => {
    const {source} = createSource();
    anchors.push(T0);
    await source.init();
    await source.activate();
    await source.seek(1.2346);

    source.suspend();

    expect(source.getPosition()).toBe(1.2346);
  });

  test('given a position callback that suspends on the first emit of the first activation, when activate(), then getPosition() stays 0', async () => {
    const {source} = createSource();
    source.onPosition(() => source.suspend());
    await source.init();

    await source.activate();

    expect(source.state).toBe('suspended');
    expect(source.getPosition()).toBe(0);
  });

  test('given a source latched at 2.04, when a position callback suspends on the first emit of the resume, then getPosition() stays 2.04', async () => {
    const {source} = createSource();
    await source.init();
    await source.activate();
    latestTick()(2000);
    now = T0 + 2040;
    source.suspend();
    now = 20_000;
    anchors.push(20_000);
    source.onPosition(() => source.suspend());

    await source.activate();

    expect(source.state).toBe('suspended');
    expect(source.getPosition()).toBe(2.04);
  });

  test('given a position callback that suspends on the first emit of an activation, when the source is resumed, then exactly one ticking session is live', async () => {
    const signals: AbortSignal[] = [];
    vi.mocked(animationInterval).mockImplementation(
      (_ms: number, signal: AbortSignal, callback: (time: number) => void) => {
        signals.push(signal);
        ticks.push(callback);
        return now;
      }
    );
    const {source} = createSource();
    const unsubscribe = source.onPosition(() => source.suspend());
    await source.init();

    await source.activate();
    expect(signals.filter(signal => !signal.aborted)).toHaveLength(0);

    unsubscribe();
    await source.activate();
    expect(signals.filter(signal => !signal.aborted)).toHaveLength(1);

    source.destroy();
    expect(signals.filter(signal => !signal.aborted)).toHaveLength(0);
  });
});
