import {ConfigurationFactory} from '@configuration/api/index.ts';
import type {
  IEngineConfiguration,
  TRouteConfiguration,
} from '@configuration/types.ts';
import {EligiusResourceImporter} from '@importer/index.ts';
import {
  createManualFrameScheduler,
  type IManualFrameScheduler,
} from '@test/fixtures/frame-scheduler-factory.ts';
import {vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {
  IEngineFactoryOptions,
  IEngineFactoryResult,
  IResourceImporter,
} from '@/types.ts';

/** The tick interval in milliseconds to give `RafPositionSource` */
export const TWEEN_TICK = 100;

/** A timeline action that selects elements and animates them */
export interface ITweenActionSpec {
  name: string;
  /** The timeline of the action, `'main'` by default */
  timeline?: string;
  start: number;
  /** Left out for an action without an end */
  end?: number;
  /** Selects the elements to animate inside the engine root */
  selector: string;
  from?: Record<string, unknown>;
  to?: Record<string, unknown>;
  /** The choreography to run on the elements, instead of a tween */
  choreography?: string;
  /** The options of `choreography` */
  options?: Record<string, unknown>;
  /** Operations before the selection, as `[systemName, operationData]` */
  startOperations?: Array<[string, Record<string, unknown>]>;
  /** End operations as `[systemName, operationData]` */
  endOperations?: Array<[string, Record<string, unknown>]>;
}

/** What {@link createTweenConfiguration} builds */
export interface ITweenConfigurationSpec {
  /** The id of the container element, which the spec adds to the document */
  rootId: string;
  /** The HTML inside the stage element; ids must be unique in the document */
  layout: string;
  /** The duration of `main` in seconds, 10 by default */
  duration?: number;
  /** Whether `main` loops */
  loop?: boolean;
  actions: ITweenActionSpec[];
  /** Adds an init action that runs `loadGsap` */
  loadGsap?: boolean;
  /** Adds an empty timeline `other` of 10 seconds */
  otherTimeline?: boolean;
  routes?: TRouteConfiguration[];
  /** The names of the host operations used in `endOperations` */
  customOperations?: string[];
}

/**
 * Builds a configuration whose timelines run on `RafPositionSource` with a
 * tick of {@link TWEEN_TICK} ms. The stage element has the id
 * `<rootId>-stage`.
 *
 * @param spec - The layout, the timelines and the tween actions
 * @returns The configuration for {@link ITweenEngineHarness.createEngine}
 */
export function createTweenConfiguration(
  spec: ITweenConfigurationSpec
): IEngineConfiguration {
  const stage = `#${spec.rootId}-stage`;
  const factory = new ConfigurationFactory(undefined, {
    customOperations: spec.customOperations,
  });
  factory
    .init('en-US')
    .setContainerSelector(`#${spec.rootId}`)
    .setLayoutTemplate(`<div id="${spec.rootId}-stage">${spec.layout}</div>`)
    .addTimeline(
      'main',
      'animation',
      spec.duration ?? 10,
      spec.loop ?? false,
      stage
    );
  if (spec.otherTimeline) {
    factory.addTimeline('other', 'animation', 10, false, stage);
  }
  factory
    .editTimelineProviderSettings()
    .addProvider('animation')
    .setPositionSourceByName('RafPositionSource', {tickInterval: TWEEN_TICK})
    .setContainer(stage);

  if (spec.loadGsap) {
    factory.createInitAction('LoadGsap').addStartOperation('loadGsap', {});
  }
  for (const action of spec.actions) {
    const editor = factory
      .createTimelineAction(action.timeline ?? 'main', action.name)
      .addDuration(action.start, action.end);
    for (const [systemName, operationData] of action.startOperations ?? []) {
      editor.addStartOperation(systemName as any, operationData as any);
    }
    editor.addStartOperation('selectElement', {selector: action.selector});
    if (action.choreography !== undefined) {
      editor.addStartOperation('runChoreography', {
        choreography: action.choreography,
        ...(action.options && {options: action.options}),
      });
    } else {
      editor.addStartOperation('tween', {
        ...(action.from && {from: action.from}),
        ...(action.to && {to: action.to}),
      });
    }
    for (const [systemName, operationData] of action.endOperations ?? []) {
      // the names of host operations are not in the operation data types
      editor.addEndOperation(systemName as any, operationData as any);
    }
  }

  const configuration = factory.getConfiguration();
  if (spec.routes) {
    configuration.routes = spec.routes;
  }
  return configuration;
}

/**
 * A fake page clock with factory-built engines on it, see
 * {@link createTweenEngineHarness}.
 */
export interface ITweenEngineHarness {
  /** The display frames of every engine: they run when the spec flushes them */
  readonly manual: IManualFrameScheduler;
  /** The fake time in milliseconds */
  now(): number;
  /**
   * Creates an engine with `EngineFactory`. It is not initialised.
   *
   * @param configuration - Its position sources should be `RafPositionSource`
   * with `tickInterval` {@link TWEEN_TICK}
   * @param options - Factory options; `engineOptions.frameScheduler` is set
   * @param importer - The resources; the built-in ones by default
   */
  createEngine(
    configuration: IEngineConfiguration,
    options?: IEngineFactoryOptions,
    importer?: IResourceImporter
  ): IEngineFactoryResult;
  /** Lets the promise chains of dispatched actions finish */
  settle(): Promise<void>;
  /** Advances the fake clock; ticks that fall due run, then their actions */
  advance(ms: number): Promise<void>;
  /** Advances whole ticks, one at a time */
  advanceTicks(count: number): Promise<void>;
  /** Runs the pending display frames of every engine at the current time */
  flushFrame(): void;
  /** Destroys one engine before the others */
  destroy(result: IEngineFactoryResult): Promise<void>;
  /**
   * Destroys what is left and restores the timers. The stubbed globals are
   * restored by Vitest (`unstubGlobals`).
   */
  cleanup(): Promise<void>;
}

/**
 * Sets up what a factory-built engine on `RafPositionSource` needs to play
 * under jsdom, as `src/test/integration/frame-parameters.spec.ts` does: fake
 * timers, a mocked `performance.now`, a `requestAnimationFrame` stub that runs
 * a tick at once, and one manual frame scheduler for the display frames.
 *
 * GSAP's ticker asks for its next animation frame from inside its frame
 * callback, and it picks up the stub when it wakes during a spec. Such a
 * request is not run at once (that would never return): it runs in the next
 * {@link ITweenEngineHarness.advance}. A ticker that woke before the stub was
 * installed keeps its real animation frames; call `gsap.ticker.tick()` where
 * a spec needs GSAP's clock to move.
 *
 * Call it in `beforeEach` and {@link ITweenEngineHarness.cleanup} in
 * `afterEach`.
 *
 * @returns The harness
 */
export function createTweenEngineHarness(): ITweenEngineHarness {
  let now = 10_000; // the page has been open for 10 s
  let inFrame = false;
  let deferred: FrameRequestCallback[] = [];
  const manual = createManualFrameScheduler();
  const factories: EngineFactory[] = [];
  const results = new Set<IEngineFactoryResult>();

  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  // animationInterval anchors to document.timeline when there is one
  Object.defineProperty(document, 'timeline', {
    value: undefined,
    configurable: true,
  });
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      if (inFrame) {
        deferred.push(callback);
        return 1;
      }
      inFrame = true;
      try {
        callback(now);
      } finally {
        inFrame = false;
      }
      return 1;
    })
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());

  async function settle(): Promise<void> {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
  }

  function runDeferred(): void {
    const callbacks = deferred;
    deferred = [];
    inFrame = true;
    try {
      for (const callback of callbacks) {
        callback(now);
      }
    } finally {
      inFrame = false;
    }
  }

  async function advance(ms: number): Promise<void> {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
    runDeferred();
    await settle();
  }

  return {
    manual,
    now: () => now,
    createEngine(
      configuration,
      options = {},
      importer = new EligiusResourceImporter()
    ) {
      const factory = new EngineFactory(importer, window, {
        ...options,
        engineOptions: {
          ...options.engineOptions,
          frameScheduler: manual.scheduler,
        },
      });
      factories.push(factory);
      const result = factory.createEngine(configuration);
      results.add(result);
      return result;
    },
    settle,
    advance,
    async advanceTicks(count) {
      for (let i = 0; i < count; i++) {
        await advance(TWEEN_TICK);
      }
    },
    flushFrame() {
      manual.flush(now);
    },
    async destroy(result) {
      results.delete(result);
      await result.destroy();
    },
    async cleanup() {
      for (const result of results) {
        const destroying = result.destroy().catch(() => {});
        // a failed spec may have left an operation waiting for a timer
        await vi.advanceTimersByTimeAsync(5000);
        await destroying;
      }
      results.clear();
      for (const factory of factories) {
        factory.destroy();
      }
      factories.length = 0;
      deferred = [];
      Reflect.deleteProperty(document, 'timeline');
      vi.useRealTimers();
    },
  };
}
