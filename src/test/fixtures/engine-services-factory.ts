import type {IAction} from '@action/types.ts';
import type {IResolvedRoute} from '@configuration/types.ts';
import {ParameterRegistry} from '@util/parameter-registry.ts';
import {vi} from 'vitest';
import type {IEngineServices} from '@/engine-services.ts';
import type {
  IFrameInfo,
  IFrameSubscriptionOptions,
  IParameterRegistry,
  TFrameHandler,
} from '@/types.ts';

export interface IMockServicesOptions {
  /** What `getAction` returns, by name; other names throw `Unknown action` */
  actions?: Record<string, IAction>;
  /**
   * What `getImport` returns, by name; other names throw. `createInstance`
   * constructs these with `new` (no arguments).
   */
  imports?: Record<string, unknown>;
  /** What `getEngineRoot` returns; without it, `getEngineRoot` throws */
  engineRoot?: JQuery<HTMLElement>;
  /**
   * The active timeline URI: the parameter registry records it for every
   * binding, and `emitFrame` uses it as the default `timelineUri`.
   * Defaults to `'timeline'`.
   */
  currentTimelineUri?: string;
  /** What `getRoutes` returns; defaults to an empty list */
  routes?: readonly IResolvedRoute[];
  /**
   * What `getCurrentRoute` returns; defaults to `undefined`. Change it in a
   * spec with `services.getCurrentRoute.mockReturnValue(route)`.
   */
  currentRoute?: IResolvedRoute;
  /**
   * The hash prefix `getRouteHref` puts before a route name; defaults to
   * `'#/'`.
   */
  routeHashPrefix?: string;
  /**
   * What `getPosition` returns until `emitFrame` delivers a frame, which
   * sets it to the position of that frame; defaults to 0.
   */
  position?: number;
  /** What `prefersReducedMotion` returns; defaults to `false` */
  reducedMotion?: boolean;
}

export type TMockServices = {
  [K in keyof IEngineServices]: IEngineServices[K] &
    ReturnType<typeof vi.fn<(...args: any[]) => any>>;
};

/**
 * Test helpers of {@link createMockServices} that are not part of
 * `IEngineServices`.
 */
export interface IMockServicesHelpers {
  /**
   * Delivers one frame to the handlers subscribed through `onFrame`: the
   * `update` handlers first, then `render`, then `overlay`, each in
   * subscription order. Like the engine, an `onlyOnChange` handler that
   * already received a frame skips a `frame` frame whose `positionDelta` is 0.
   *
   * Defaults: `time`, `position`, `deltaTime`, `positionDelta` and `duration`
   * 0, `playing` true, `cause` `'frame'`, `jump` false, `timelineUri` the
   * `currentTimelineUri` option (`'timeline'`), and a `progress` that returns
   * `undefined`. Before the handlers run, `getPosition` is set to the frame's
   * position, so a frame without one sets it to 0.
   *
   * @param partial - The frame values that differ from the defaults
   * @returns The delivered frame
   */
  emitFrame(partial?: Partial<IFrameInfo>): IFrameInfo;
  /**
   * Runs the callbacks registered through `onDispose`, as the engine's
   * services do when they are disposed: once, in registration order, and a
   * throwing one is logged with `console.error`. Unlike the real services, the
   * mock keeps answering afterwards.
   */
  dispose(): void;
}

interface IMockFrameSubscriber {
  handler: TFrameHandler;
  onlyOnChange: boolean;
  received: boolean;
  active: boolean;
}

/**
 * Creates engine services for specs. Every method is a `vi.fn`, answering
 * from `options` and throwing for anything it was not given, like the real
 * services do for unknown names. `onFrame` stores its handlers per phase for
 * {@link IMockServicesHelpers.emitFrame}; `requestFrame` only records calls.
 * `getParameterRegistry` returns one real `ParameterRegistry` (created on the
 * first call), subscribed through the `onFrame` mock, so `emitFrame` drives
 * its bindings. `getRoutes` returns the `routes` option and `getCurrentRoute`
 * the `currentRoute` option; `getRouteHref(name)` returns the
 * `routeHashPrefix` option (`'#/'`) plus the name; `navigateToRoute` only
 * records calls. Neither checks the name. `sendMessage` only records calls
 * too. `getPosition` returns the
 * `position` option, then the position of the last emitted frame; the
 * `onDispose` callbacks run in {@link IMockServicesHelpers.dispose}.
 *
 * @param options - The actions, imports, engine root, timeline URI, routes,
 * current route, route hash prefix and position to answer with
 * @returns Mock services
 */
export function createMockServices(
  options: IMockServicesOptions = {}
): TMockServices & IEngineServices & IMockServicesHelpers {
  const {
    actions = {},
    imports = {},
    engineRoot,
    currentTimelineUri = 'timeline',
    routes = [],
    currentRoute,
    routeHashPrefix = '#/',
    reducedMotion = false,
  } = options;
  let {position = 0} = options;

  const getImport = vi.fn((systemName: string): unknown => {
    if (Object.hasOwn(imports, systemName)) {
      return imports[systemName];
    }
    throw new Error(
      `Failed to import '${systemName}': module does not export '${systemName}'`
    );
  });

  const phases: Record<
    NonNullable<IFrameSubscriptionOptions['phase']>,
    IMockFrameSubscriber[]
  > = {update: [], render: [], overlay: []};

  const onFrame = vi.fn(
    (handler: TFrameHandler, frameOptions?: IFrameSubscriptionOptions) => {
      const list = phases[frameOptions?.phase ?? 'render'];
      const subscriber: IMockFrameSubscriber = {
        handler,
        onlyOnChange: frameOptions?.onlyOnChange ?? false,
        received: false,
        active: true,
      };
      list.push(subscriber);
      return () => {
        subscriber.active = false;
        const index = list.indexOf(subscriber);
        if (index >= 0) {
          list.splice(index, 1);
        }
      };
    }
  );

  const emitFrame = (partial: Partial<IFrameInfo> = {}): IFrameInfo => {
    const frame: IFrameInfo = {
      time: 0,
      position: 0,
      deltaTime: 0,
      positionDelta: 0,
      duration: 0,
      playing: true,
      cause: 'frame',
      jump: false,
      timelineUri: currentTimelineUri,
      progress: () => undefined,
      ...partial,
    };
    position = frame.position;
    const unchanged = frame.cause === 'frame' && frame.positionDelta === 0;
    for (const list of [phases.update, phases.render, phases.overlay]) {
      // a snapshot; a handler removed during this frame is skipped
      for (const subscriber of [...list]) {
        if (
          !subscriber.active ||
          (unchanged && subscriber.onlyOnChange && subscriber.received)
        ) {
          continue;
        }
        subscriber.received = true;
        subscriber.handler(frame);
      }
    }
    return frame;
  };

  const requestFrame = vi.fn();

  const disposeCallbacks = new Set<{callback: () => void}>();
  const onDispose = vi.fn((callback: () => void) => {
    const registration = {callback};
    disposeCallbacks.add(registration);
    return () => {
      disposeCallbacks.delete(registration);
    };
  });

  const dispose = (): void => {
    for (const registration of disposeCallbacks) {
      disposeCallbacks.delete(registration);
      try {
        registration.callback();
      } catch (error) {
        console.error(
          '[createMockServices] an onDispose callback failed',
          error
        );
      }
    }
  };

  let parameterRegistry: ParameterRegistry | undefined;
  const getParameterRegistry = vi.fn((): IParameterRegistry => {
    // through the mocks, so specs see the registry's subscription and requests
    parameterRegistry ??= new ParameterRegistry({
      onFrame: (handler, frameOptions) => onFrame(handler, frameOptions),
      requestFrame: () => requestFrame(),
      getTimelineUri: () => currentTimelineUri,
    });
    return parameterRegistry;
  });

  return {
    getAction: vi.fn((systemName: string): IAction => {
      if (Object.hasOwn(actions, systemName)) {
        return actions[systemName];
      }
      throw new Error(`Unknown action '${systemName}'.`);
    }),
    getImport,
    createInstance: vi.fn((systemName: string) => {
      const ctor = getImport(systemName) as new () => unknown;
      return new ctor();
    }),
    getEngineRoot: vi.fn((): JQuery<HTMLElement> => {
      if (!engineRoot) {
        throw new Error('createMockServices: no engineRoot given');
      }
      return engineRoot;
    }),
    onFrame,
    requestFrame,
    getParameterRegistry,
    getRoutes: vi.fn((): readonly IResolvedRoute[] => routes),
    getCurrentRoute: vi.fn((): IResolvedRoute | undefined => currentRoute),
    getRouteHref: vi.fn((name: string): string => routeHashPrefix + name),
    navigateToRoute: vi.fn(),
    getPosition: vi.fn((): number => position),
    onDispose,
    prefersReducedMotion: vi.fn((): boolean => reducedMotion),
    sendMessage: vi.fn(),
    emitFrame,
    dispose,
  } as TMockServices & IEngineServices & IMockServicesHelpers;
}
