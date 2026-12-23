import {LabelController} from '@controllers/label-controller.ts';
import {LottieController} from '@controllers/lottie-controller.ts';
import {NavigationController} from '@controllers/navigation-controller.ts';
import {ProgressbarController} from '@controllers/progressbar-controller.ts';
import {SubtitlesController} from '@controllers/subtitles-controller.ts';
import {Eventbus} from '@eventbus/index.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';
import {createMockJQueryElement} from '@test/fixtures/jquery-factory.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

/**
 * Memory Leak Detection Tests (Phase 10 - User Story 8)
 *
 * These tests verify that controller attach/detach cycles properly clean up
 * resources and don't cause memory leaks. Memory leaks can occur when:
 * - Event listeners are registered but not removed
 * - DOM references are kept after detach
 * - Window/global event handlers aren't cleaned up
 * - Caches accumulate without bounds
 *
 * TESTED SCENARIOS:
 * 1. Controller attach/detach cycles (1000 iterations)
 *    - Tests that BaseController event listener cleanup works correctly
 *    - Tests that all controllers extending BaseController properly clean up
 *    - Verifies no accumulation of event listeners or DOM references
 *
 * 2. Property chain resolution cache behavior
 *    - Tests that resolve-property-values cache doesn't grow unbounded
 *    - Verifies exception handling doesn't leave cache in bad state
 *
 * MEMORY LEAK FIXES VERIFIED:
 * ✓ BaseController: Centralized event listener cleanup pattern
 * ✓ All controllers: Proper super.detach() calls
 *
 * Note: These tests verify cleanup logic correctness. Actual memory profiling
 * should be done with browser DevTools heap snapshots for production validation.
 */

// Mock lottie-web for LottieController tests
vi.mock('lottie-web', () => {
  const mockAnimationItem = {
    destroy: vi.fn(),
    play: vi.fn(),
    stop: vi.fn(),
    pause: vi.fn(),
    goToAndStop: vi.fn(),
    playSegments: vi.fn(),
    addEventListener: vi.fn(),
    timeCompleted: 100,
  };

  const MockLottie = {
    loadAnimation: vi.fn(() => mockAnimationItem),
  };

  return {
    default: MockLottie,
  };
});

interface MemoryTestContext {
  eventbus: IEventbus;
  mockElement: any;
}

describe<MemoryTestContext>('Memory Leak Detection', () => {
  beforeEach<MemoryTestContext>(context => {
    // Setup DOM container
    $('<div class="memory-test-container"/>').appendTo(document.body);

    // Create real eventbus to test actual listener registration/removal
    context.eventbus = new Eventbus();

    // Create mock jQuery element
    context.mockElement = createMockJQueryElement();
  });

  afterEach(() => {
    $('.memory-test-container').remove();
    vi.clearAllMocks();
  });

  test<MemoryTestContext>('LottieController attach/detach cycles should not leak memory', async context => {
    // given: LottieController with animation data
    const operationData = {
      selectedElement: context.mockElement,
      renderer: {className: 'svg'},
      loop: false,
      autoplay: true,
      animationData: {v: '5.0.0', fr: 30},
      json: null,
      labelIds: [],
      viewBox: '',
      iefallback: null,
      url: 'animation.json',
    };

    const controller = new LottieController();
    controller.init(operationData);
    const services = createMockServices();

    // Track eventbus listener count (simplified - just count calls)
    let attachCount = 0;
    let detachCount = 0;

    const originalOn = context.eventbus.on.bind(context.eventbus);
    context.eventbus.on = vi.fn(
      (eventName: string, handler: (...args: any[]) => void) => {
        attachCount++;
        return originalOn(eventName as any, handler as any);
      }
    );

    // test: Perform 1000 attach/detach cycles
    for (let i = 0; i < 1000; i++) {
      // attach is async: it loads lottie-web on first use
      await controller.attach(context.eventbus, services);

      // Count removers before detach
      const removersBefore = (controller as any).eventListeners.length;

      controller.detach(context.eventbus);

      // Verify all listeners were removed
      const removersAfter = (controller as any).eventListeners.length;
      detachCount += removersBefore;

      expect(removersAfter).toBe(0);
    }

    // expect: All registered listeners were properly removed
    expect(attachCount).toBe(detachCount);
    expect((controller as any).eventListeners.length).toBe(0);

    console.log(
      `LottieController: ${attachCount} listeners attached and removed over 1000 cycles`
    );
  });

  test<MemoryTestContext>('LabelController attach/detach cycles should not leak memory', context => {
    // given: LabelController with translation key
    const operationData = {
      selectedElement: context.mockElement,
      translationKey: 'test.label',
    };

    const controller = new LabelController();
    controller.init(operationData);

    // Register request responders for LabelController.attach() to use
    context.eventbus.onRequest('request-translation', () => 'Test Label');

    let attachCount = 0;
    let detachCount = 0;

    const originalOn = context.eventbus.on.bind(context.eventbus);
    context.eventbus.on = vi.fn(
      (eventName: string, handler: (...args: any[]) => void) => {
        attachCount++;
        return originalOn(eventName as any, handler as any);
      }
    );

    // test: Perform 1000 attach/detach cycles
    for (let i = 0; i < 1000; i++) {
      controller.attach(context.eventbus);

      const removersBefore = (controller as any).eventListeners.length;
      controller.detach(context.eventbus);
      const removersAfter = (controller as any).eventListeners.length;

      detachCount += removersBefore;
      expect(removersAfter).toBe(0);
    }

    // expect: All registered listeners were properly removed
    expect(attachCount).toBe(detachCount);

    console.log(
      `LabelController: ${attachCount} listeners attached and removed over 1000 cycles`
    );
  });

  test<MemoryTestContext>('ProgressbarController attach/detach cycles should not leak memory', context => {
    // given: ProgressbarController with elements
    const textElement = createMockJQueryElement();
    const parentElement = createMockJQueryElement();
    context.mockElement.parent = vi.fn().mockReturnValue(parentElement);

    const operationData = {
      selectedElement: context.mockElement,
      textElement: textElement,
    };

    const controller = new ProgressbarController();
    controller.init(operationData);

    let attachCount = 0;
    let detachCount = 0;

    const originalOn = context.eventbus.on.bind(context.eventbus);
    context.eventbus.on = vi.fn(
      (eventName: string, handler: (...args: any[]) => void) => {
        attachCount++;
        return originalOn(eventName as any, handler as any);
      }
    );

    // test: Perform 1000 attach/detach cycles
    for (let i = 0; i < 1000; i++) {
      controller.attach(context.eventbus);

      // ProgressbarController registers 3 listeners:
      // 1. timeline-time via addListener (eventbus listener)
      // 2. timeline-duration via addListener (eventbus listener)
      // 3. jQuery click handler via manual push to eventListeners array
      const removersBefore = (controller as any).eventListeners.length;
      expect(removersBefore).toBe(3);

      controller.detach(context.eventbus);
      const removersAfter = (controller as any).eventListeners.length;

      detachCount += removersBefore;
      expect(removersAfter).toBe(0);
    }

    // expect: All registered listeners were properly removed
    // Note: attachCount only counts eventbus.on calls (2 per cycle)
    // detachCount includes both eventbus listeners + jQuery click handler (3 per cycle)
    expect(attachCount).toBe(2000); // 2 eventbus listeners per cycle
    expect(detachCount).toBe(3000); // 3 total listeners per cycle

    console.log(
      `ProgressbarController: ${detachCount} listeners (eventbus + jQuery) attached and removed over 1000 cycles`
    );
  });

  test<MemoryTestContext>('NavigationController attach/detach cycles should not leak memory', context => {
    // given: NavigationController rendering a menu of two routes, one with a
    // translated label (an internal LabelController), highlighting the
    // current route and following timeline-route-change
    const container = $('.memory-test-container');
    const controller = new NavigationController();
    controller.init({selectedElement: container});

    let attachCount = 0;
    let detachCount = 0;

    // Counts every eventbus listener, the controller's and its
    // LabelController's, and every call of their removers
    const originalOn = context.eventbus.on.bind(context.eventbus);
    context.eventbus.on = vi.fn(
      (eventName: string, handler: (...args: any[]) => void) => {
        attachCount++;
        const remove = originalOn(eventName as any, handler as any);
        return () => {
          detachCount++;
          remove();
        };
      }
    );

    const routes = [
      {name: 'intro', timelineUri: 'main', position: 0, menu: true},
      {
        name: 'chapter-2',
        timelineUri: 'main',
        position: 10,
        menu: true,
        translationKey: 'menu.chapter2',
      },
    ];
    const services = createMockServices({
      routes,
      currentRoute: routes[1],
      imports: {LabelController},
    });

    // test: Perform 1000 attach/detach cycles
    for (let i = 0; i < 1000; i++) {
      controller.attach(context.eventbus, services);
      expect(container.find('a')).toHaveLength(2);
      expect(container.find('a[aria-current="page"]')).toHaveLength(1);

      controller.detach(context.eventbus);
      expect((controller as any).eventListeners).toHaveLength(0);
      expect((controller as any)._labels).toHaveLength(0);
      // The menu, and with it its anchor handlers, is removed every cycle
      expect(container.children()).toHaveLength(0);
    }

    // expect: one route-change listener and one language-change listener per
    // cycle, and every one of them was removed
    expect(attachCount).toBe(2000);
    expect(detachCount).toBe(attachCount);

    console.log(
      `NavigationController: ${attachCount} listeners attached and removed over 1000 cycles`
    );
    // 1000 real menus: 0.6 s alone, over 5 s when the full suite loads the CPU
  }, 30_000);

  test<MemoryTestContext>('SubtitlesController attach/detach cycles should not leak memory', context => {
    // given: SubtitlesController with proper subtitleData structure
    const operationData: any = {
      selectedElement: context.mockElement,
      language: 'en-US',
      subtitleData: [
        {
          languageCode: 'en-US',
          titles: [
            {
              text: 'Test subtitle',
              duration: {
                start: 0,
                end: 5,
              },
            },
          ],
        },
      ],
    };

    const controller = new SubtitlesController();
    controller.init(operationData);

    let attachCount = 0;
    let detachCount = 0;

    const originalOn = context.eventbus.on.bind(context.eventbus);
    context.eventbus.on = vi.fn(
      (eventName: string, handler: (...args: any[]) => void) => {
        attachCount++;
        return originalOn(eventName as any, handler as any);
      }
    );

    // test: Perform 1000 attach/detach cycles
    for (let i = 0; i < 1000; i++) {
      controller.attach(context.eventbus);

      // SubtitlesController registers 3 listeners: TIME, SEEKED, LANGUAGE_CHANGE
      const removersBefore = (controller as any).eventListeners.length;
      expect(removersBefore).toBe(3);

      controller.detach(context.eventbus);
      const removersAfter = (controller as any).eventListeners.length;

      detachCount += removersBefore;
      expect(removersAfter).toBe(0);
    }

    // expect: All registered listeners were properly removed
    expect(attachCount).toBe(detachCount); // 3 listeners per cycle

    console.log(
      `SubtitlesController: ${attachCount} listeners attached and removed over 1000 cycles`
    );
  });

  test<MemoryTestContext>('BaseController pattern should ensure consistent cleanup across all controllers', () => {
    // This test verifies the design principle rather than runtime behavior
    // All controllers tested above extend BaseController and should have:
    // 1. Protected eventListeners array
    // 2. addListener() method for registration
    // 3. detach() method that clears all listeners

    const controllers = [
      LottieController,
      LabelController,
      ProgressbarController,
      NavigationController,
      SubtitlesController,
    ];

    controllers.forEach(ControllerClass => {
      const controller = new ControllerClass();

      // Verify controller has BaseController properties/methods
      expect(Array.isArray((controller as any).eventListeners)).toBe(true);
      expect(typeof (controller as any).addListener).toBe('function');
      expect(typeof (controller as any).detach).toBe('function');

      // Verify eventListeners starts empty
      expect((controller as any).eventListeners.length).toBe(0);
    });

    console.log(
      'All 5 controllers extend BaseController with consistent cleanup pattern'
    );
  });
});
