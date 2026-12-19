import type {IAction} from '@action/types.ts';
import {vi} from 'vitest';
import type {IEngineServices} from '@/engine-services.ts';
import type {
  IFrameInfo,
  IFrameSubscriptionOptions,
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
   * 0, `playing` true, `cause` `'frame'`, `jump` false, `timelineUri`
   * `'timeline'`, and a `progress` that returns `undefined`.
   *
   * @param partial - The frame values that differ from the defaults
   * @returns The delivered frame
   */
  emitFrame(partial?: Partial<IFrameInfo>): IFrameInfo;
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
 *
 * @param options - The actions, imports and engine root to answer with
 * @returns Mock services
 */
export function createMockServices(
  options: IMockServicesOptions = {}
): TMockServices & IEngineServices & IMockServicesHelpers {
  const {actions = {}, imports = {}, engineRoot} = options;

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
      timelineUri: 'timeline',
      progress: () => undefined,
      ...partial,
    };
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
    requestFrame: vi.fn(),
    emitFrame,
  } as TMockServices & IEngineServices & IMockServicesHelpers;
}
